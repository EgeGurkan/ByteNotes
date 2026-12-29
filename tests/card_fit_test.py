#!/usr/bin/env python3
"""
Byte Notes - cards added one after another at the end of a note never cover each other, and the overline format
survives the trip to the desktop widget and back (Chromium, Playwright, real keys).

Usage: python tests/card_fit_test.py [path to index.html]
"""
import sys

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
SCREENS = {"desktop": (1280, 800), "phone": (400, 860)}
NEW = """(k) => { const S = BN_STORAGE; S.getState().onboarded = true; document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
  const n = S.createNote({ title: 'CARDS', content: 'first line', select: false });
  if (k === 'formatted') S.updateNote(n.id, { richHtml: BN_RICH.sanitize('<b>first</b> line'), richFor: BN_RICH.fingerprint('first line') });
  document.querySelector('#btnSidebarView').click(); return n.id; }"""
OPEN = "(id) => document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`).click()"
END = "() => { if (BN_RICH.isActive()) BN_RICH.focusEnd(); else { const r = document.getElementById('noteContentInput'); r.focus(); r.setSelectionRange(r.value.length, r.value.length); } }"
RECTS = """() => { const q = '.bn-todo-card, .bn-timeline-card, .bn-block-card, .bn-draw-card, .bn-voice-card';
  const r = [...document.querySelectorAll(q)].filter((e) => e.offsetHeight).map((e) => { const b = e.getBoundingClientRect(); return { c: e.className, t: b.top, b: b.bottom }; }).sort((x, y) => x.t - y.t);
  const bad = []; for (let i = 1; i < r.length; i++) if (r[i].t < r[i - 1].b - 4) bad.push([r[i - 1], r[i]]); return { n: r.length, bad }; }"""
CLOSE = "() => document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'))"


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        for screen, (w, h) in SCREENS.items():
            pg = b.new_page(viewport={"width": w, "height": h})
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url, "data:", "blob:")) else r.abort())
            pg.goto(url)
            pg.wait_for_function("() => window.BN_STORAGE && BN_STORAGE.getState() && document.getElementById('richFormatBar')", timeout=60000)
            pg.wait_for_timeout(800)
            for kind in ("plain", "formatted"):
                name = f"{screen}, {kind} note"
                pg.evaluate(OPEN, pg.evaluate(NEW, kind))
                pg.wait_for_timeout(400)
                for cmd in ("todo", "poll", "code", "quote", "timeline", "todo"):
                    pg.evaluate(END)
                    pg.keyboard.press("Enter")
                    pg.keyboard.type("/" + cmd)
                    pg.wait_for_timeout(60)
                    pg.keyboard.press("Enter")
                    pg.wait_for_timeout(900)
                    pg.evaluate(CLOSE)
                    pg.wait_for_timeout(150)
                s = pg.evaluate(RECTS)
                check(s["n"] == 6 and not s["bad"], f"{name}: 6 cards in a row do not overlap {s if s['n'] != 6 or s['bad'] else ''}")
                pg.evaluate(END)
                pg.keyboard.type("after the cards")
                pg.wait_for_timeout(300)
                v = pg.evaluate("() => { const v = document.getElementById('noteContentInput').value; return { v, h: (BN_STORAGE.getActiveNote() || {}).richHtml || '' }; }")
                check(v["v"].startswith("first line\n/todo") and v["v"].endswith("\nafter the cards"), f"{name}: typing goes on under the last card {v['v'][-120:]!r}")
                check(kind == "plain" or "<b>first</b>" in v["h"], f"{name}: the bold word stays")
                s = pg.evaluate(RECTS)
                check(s["n"] == 6 and not s["bad"], f"{name}: still no overlap after typing")
            r = pg.evaluate("""() => { const h = BN_RICH.sanitize('<b>a</b><span style="text-decoration-line:overline">over</span> x <u><span style="text-decoration-line:overline;color:#ff0000">both</span></u>');
              const runs = BN_RICH.styleRuns(h, 'aover x both'), back = BN_RICH.fromRuns('aover x both', BN_RICH.colorRuns(h, 'aover x both'), runs); return { runs, back, n: (h.match(/overline/g) || []).length }; }""")
            check(r["n"] == 2 and "16" in str(r["runs"]) and "20" in str(r["runs"]) and r["back"].count("overline") == 2, f"{screen}: overline goes to the widget and back {r}")
            if screen == "phone":
                # a sideways swipe over an open picker never moves the sidebar
                for pop in ("emojiPickerPopover", "iconPickerPopover", "noteStylePopover", "noteIoMenu", "contextMenu"):
                    r = pg.evaluate("""(i) => { const st = BN_STORAGE.getState(), e = document.getElementById(i); if (!e) return 'missing'; const a = !!st.sidebarCollapsed; e.classList.add('open');
                      const done = BN_NATIVE_SWIPE(a ? 1 : -1, 200, 600); e.classList.remove('open'); return done || a !== !!st.sidebarCollapsed ? 'moved' : 'ok'; }""", pop)
                    check(r == "ok", f"phone: swipe while {pop} is open ({r})")
                # the steps of a scheduled task keep their height in a small window
                pg.evaluate(END)
                pg.keyboard.press("Enter")
                pg.keyboard.type("/scheduledtasks")
                pg.wait_for_timeout(80)
                pg.keyboard.press("Enter")
                pg.wait_for_selector("#schedAdd", timeout=5000)
                for _ in range(4):
                    pg.evaluate("() => document.getElementById('schedAdd').click()")
                    pg.wait_for_timeout(60)
                r = pg.evaluate("""() => { const st = [...document.querySelectorAll('#schedSteps > *')], a = document.getElementById('schedAdd').getBoundingClientRect(); const rs = st.map((e) => e.getBoundingClientRect());
                  return { n: st.length, cut: st.filter((e) => e.scrollHeight > e.clientHeight + 2).length, over: rs.filter((q, i) => q.bottom > (rs[i + 1] || a).top + 1).length }; }""")
                check(r["n"] >= 4 and not r["cut"] and not r["over"], f"phone: steps of a scheduled task are fully visible {r}")
            pg.close()
        check(not errors, f"no page errors {errors[:3]}")
        b.close()
    srv.shutdown()
    print(f"[card_fit_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()