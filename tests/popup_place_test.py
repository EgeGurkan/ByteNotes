#!/usr/bin/env python3
"""
Byte Notes - place of the formatting bar and of the phone's Cut / Copy / Paste menu (Chromium, Playwright).

For many selections, scroll positions and screen heights the two must never cover each other, never go under the
status bar / top bar and never leave the screen. Using the bar must keep the formatting that is already there.

Usage: python tests/popup_place_test.py [path to index.html]
"""
import json
import sys

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
SAFE = 38
HTML = "".join(f"<b>Line {i}</b> <i>words</i> to select here<br>" if i % 3 == 0 else f"Line {i} plain words to select here<br>" for i in range(40)) + "end"

PREP = r"""
async ([html, plain]) => {
  document.documentElement.style.setProperty('--bn-safe-top', '%dpx');
  window.__menu = null;
  if (!window.ByteNotesAndroid) window.ByteNotesAndroid = {};
  window.ByteNotesAndroid.setTextMenuAnchor = (l, t, r) => { window.__menu = t === -2 ? 'hidden' : t < 0 ? null : t / devicePixelRatio; };
  const text = html.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '');
  const n = BN_STORAGE.createNote({ title: 'Popup', content: text, select: false });
  if (!plain) BN_STORAGE.updateNote(n.id, { richHtml: BN_RICH.sanitize(html), richFor: BN_RICH.fingerprint(text) });
  window.__nid = n.id; document.querySelector('#btnSidebarView').click(); document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`)?.click();
}
""" % SAFE

SELECT = r"""
async ([from, to, scroll]) => {
  const ta = document.getElementById('noteContentInput'), rich = BN_RICH.isActive() ? BN_RICH.element : null;
  const text = ta.value, at = (i, end) => { const L = text.split('\n'); let p = 0; for (let k = 0; k < i; k++) p += L[k].length + 1; return p + (end ? L[i].length : 0); };
  if (rich) {
    rich.focus({ preventScroll: true });
    // lines are separated by <br>
    const br = Array.from(rich.querySelectorAll('br')), r = document.createRange();
    if (from) r.setStartAfter(br[from - 1]); else r.setStart(rich, 0);
    if (br[to]) r.setEndBefore(br[to]); else r.setEnd(rich, rich.childNodes.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  } else { ta.focus({ preventScroll: true }); ta.setSelectionRange(at(from), at(to, true)); }
  await new Promise((r) => setTimeout(r, 20));
  document.getElementById('editorScroll').scrollTop = scroll;
  await new Promise((r) => setTimeout(r, 40));
  const bar = document.getElementById('richFormatBar'), b = bar.getBoundingClientRect(), tb = document.querySelector('.canvas-topbar').getBoundingClientRect();
  return { open: bar.classList.contains('open'), away: bar.classList.contains('away'), top: b.top, bottom: b.bottom, left: b.left, right: b.right, menu: window.__menu, tb: tb.bottom, h: innerHeight, w: innerWidth, rich: !!rich };
}
"""


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()

        def page_for(w, h, touch):
            ctx = b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, device_scale_factor=3 if touch else 1)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(url)
            pg.wait_for_function("() => window.BN_STORAGE && BN_STORAGE.getState && document.getElementById('richFormatBar')")
            pg.wait_for_timeout(1500)
            pg.evaluate("() => document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'))")
            return ctx, pg

        for plain in (False, True):
            kind = "plain" if plain else "formatted"
            bad, seen, away = [], 0, 0
            ctx, pg = page_for(392, 588, True)
            pg.evaluate(PREP, [HTML, plain])
            pg.wait_for_timeout(300)
            for h in (588, 850, 400):
                pg.set_viewport_size({"width": 392, "height": h})
                pg.wait_for_timeout(120)
                for a, z in ((0, 0), (0, 3), (2, 2), (5, 7), (3, 14), (0, 39), (10, 39), (20, 22), (38, 39)):
                    for sc in (0, 120, 300, 600, 5000):
                        g = pg.evaluate(SELECT, [a, z, sc])
                        if g["away"]:
                            away += 1
                            if g["menu"] != "hidden":
                                bad.append(("menu left behind", h, a, z, sc, g))
                            continue
                        seen += 1
                        m = g["menu"]
                        ok = g["open"] and g["rich"] != plain and g["top"] >= max(SAFE, g["tb"]) - 0.5 and g["bottom"] <= g["h"] and g["left"] >= 0 and g["right"] <= g["w"]
                        ok = ok and m is not None and m - 76 >= g["tb"] - 0.5 and m <= g["h"] and (g["bottom"] <= m - 76 + 0.6 or g["top"] >= m - 0.6)
                        if not ok:
                            bad.append((h, a, z, sc, g))
            check(not bad and seen > 60 and away > 5, f"phone, {kind} note: {seen} places without overlap, {away} scrolled away {bad[:2]}")

            # keyboard opens / closes with a selection: the bar stays with it
            pg.set_viewport_size({"width": 392, "height": 850}); pg.wait_for_timeout(150)
            pg.evaluate(SELECT, [12, 13, 200])
            pg.set_viewport_size({"width": 392, "height": 500}); pg.wait_for_timeout(300)
            g = pg.evaluate("() => { const e = document.getElementById('richFormatBar'), r = e.getBoundingClientRect(); return [e.classList.contains('open'), e.classList.contains('away') || (r.bottom <= innerHeight && r.top > 38)]; }")
            check(g == [True, True], f"phone, {kind} note: the bar survives the keyboard {g}")

            # the bar still formats, only the selected text, and keeps the rest
            pg.set_viewport_size({"width": 392, "height": 588}); pg.wait_for_timeout(120)
            before = pg.evaluate("() => { const h = BN_STORAGE.getNoteById(__nid).richHtml || ''; return [(h.match(/<b>/g) || []).length, (h.match(/<i>/g) || []).length]; }")
            pg.evaluate(SELECT, [4, 4, 0])
            pg.locator('#richFormatBar [data-fmt="bold"]').tap()
            pg.wait_for_timeout(800)
            pg.locator('#richFormatBar [data-fmt="sizepick"]').tap()
            pg.wait_for_timeout(150)
            pop = pg.evaluate("() => { const r = document.querySelector('.rfb-size-pop').getBoundingClientRect(); return r.height > 20 && r.top >= 0 && r.bottom <= innerHeight; }")
            pg.locator('[data-rfb-sz="24"]').tap()
            pg.wait_for_timeout(500)
            after = pg.evaluate("() => { const n = BN_STORAGE.getNoteById(__nid), h = n.richHtml || ''; return { b: (h.match(/<b>/g) || []).length, i: (h.match(/<i>/g) || []).length, size: /font-size/.test(h), text: n.content, valid: BN_RICH.isRichValid(n) }; }")
            text = HTML.replace("<br>", "\n")
            for tag in ("<b>", "</b>", "<i>", "</i>"):
                text = text.replace(tag, "")
            check(pop and after["b"] == before[0] + 1 and after["i"] == before[1] and after["size"] and after["text"] == text and after["valid"],
                  f"phone, {kind} note: bold and size work, other formatting and the text stay {pop} {before} {({k: v for k, v in after.items() if k != 'text'})} {after['text'] == text}")
            ctx.close()

        # computers: bar on the screen for a selection taller than the window, and not over the right-click menu
        ctx, pg = page_for(1200, 500, False)
        pg.evaluate(PREP, [HTML, False]); pg.wait_for_timeout(300)
        pg.evaluate("() => { delete window.ByteNotesAndroid; }")
        bad = []
        for a, z in ((0, 0), (0, 39), (5, 39), (10, 12)):
            for sc in (0, 150, 400, 5000):
                g = pg.evaluate(SELECT, [a, z, sc])
                if not g["away"] and not (g["open"] and g["top"] >= 0 and g["bottom"] <= g["h"]):
                    bad.append((a, z, sc, g))
        check(not bad, f"computer: the bar is always on the screen {bad[:2]}")
        pg.evaluate(SELECT, [2, 3, 0])
        OPEN = "() => document.getElementById('richFormatBar').classList.contains('open')"
        shown = pg.evaluate(OPEN)
        box = pg.evaluate("() => { const r = getSelection().getRangeAt(0).getClientRects()[0]; return [r.left + 20, r.top + r.height / 2]; }")
        pg.mouse.move(*box)
        pg.mouse.click(*box, button="right"); pg.wait_for_timeout(150)
        hidden = not pg.evaluate(OPEN)
        pg.wait_for_timeout(200); pg.mouse.move(box[0] + 30, box[1] + 60); pg.wait_for_timeout(100)
        check(shown and hidden and pg.evaluate(OPEN), f"computer: the bar steps aside for the right-click menu {shown} {hidden}")
        ctx.close()
        check(not errors, f"no page errors {errors[:3]}")
        b.close()
    srv.shutdown()
    print(f"[popup_place_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()