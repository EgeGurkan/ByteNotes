#!/usr/bin/env python3
"""
Byte Notes - opening another note never mixes the texts of two notes (Chromium, Playwright, real clicks and keys).

The editor fades from one note to the next. Typing, a phone keyboard finishing a word and cards that are still being set
up in that moment belong to the note that is leaving. Tried at many moments, in plain and formatted notes.

Usage: python tests/note_switch_test.py [path to index.html]
"""
import sys

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
MAKE = """(k) => { const S = BN_STORAGE; S.getState().onboarded = true; document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
  const mk = (t, c, html) => { const n = S.createNote({ title: t, content: c, select: false }); if (html && k === 'formatted') S.updateNote(n.id, { richHtml: BN_RICH.sanitize(html), richFor: BN_RICH.fingerprint(c) }); return n.id; };
  const c = mk('THIRD', 'third text'), o = mk('OTHER', 'other text', '<i>other</i> text'), a = mk('FIRST', 'line one', '<b>line</b> one');
  document.querySelector('#btnSidebarView').click(); return { a, o, c }; }"""
END = "() => { if (BN_RICH.isActive()) BN_RICH.focusEnd(); else { const r = document.getElementById('noteContentInput'); r.focus(); r.setSelectionRange(r.value.length, r.value.length); } }"
BOX = "(id) => { const r = document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`).getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; }"
READ = "(i) => ({ a: BN_STORAGE.getNoteById(i.a).content, o: BN_STORAGE.getNoteById(i.o).content, c: BN_STORAGE.getNoteById(i.c).content, oh: BN_STORAGE.getNoteById(i.o).richHtml || '', at: BN_STORAGE.getNoteById(i.a).title, ot: BN_STORAGE.getNoteById(i.o).title, act: BN_STORAGE.getState().activeNoteId, ed: document.getElementById('noteContentInput').value, tt: document.getElementById('noteTitleInput').value })"


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    errors, bad, tried = [], {}, {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={"width": 1280, "height": 800})
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url, "data:", "blob:")) else r.abort())
        pg.goto(url)
        pg.wait_for_function("() => window.BN_STORAGE && BN_STORAGE.getState() && document.getElementById('richFormatBar')", timeout=60000)
        pg.wait_for_timeout(800)

        def start(kind):
            ids = pg.evaluate(MAKE, kind)
            pg.click(f'#sidebarNotesList [data-note-id="{ids["a"]}"]')
            pg.wait_for_timeout(170)
            pg.evaluate(END)
            return ids

        def verdict(name, ids, first_ok, last="o"):
            s = pg.evaluate(READ, ids)
            tried[name] = tried.get(name, 0) + 1
            shown = s["act"] == ids[last] and s["ed"] == ("other text" if last == "o" else "third text") and s["tt"] == ("OTHER" if last == "o" else "THIRD")
            if s["o"] != "other text" or s["c"] != "third text" or s["ot"] != "OTHER" or ("<i>" not in s["oh"] and kind == "formatted") or not first_ok(s) or not shown:
                bad.setdefault(name, []).append(s)

        for kind in ("formatted", "plain"):
            # a card with its own window, then another note at once
            for cmd in ("todo", "quote", "timeline", "spoiler", "code"):
                for d in (0, 70, 130, 170, 210, 260, 330):
                    ids = start(kind)
                    pg.keyboard.press("Enter")
                    pg.keyboard.type("/" + cmd)
                    pg.wait_for_timeout(50)
                    pg.keyboard.press("Enter")
                    pg.wait_for_timeout(d)
                    pg.evaluate("() => { window.__hit = ''; document.addEventListener('click', (e) => { window.__hit = e.target.closest('.modal-backdrop') ? 'window' : 'list'; }, { capture: true, once: true }); }")
                    pg.mouse.click(*pg.evaluate(BOX, ids["o"]))
                    pg.wait_for_timeout(420)
                    if pg.evaluate("() => window.__hit") == "window":  # the card's window was open already: the click only closed it
                        s = pg.evaluate(READ, ids)
                        if s["o"] != "other text" or not s["a"].startswith("line one\n/" + cmd):
                            bad.setdefault(f"/{cmd} in a {kind} note, then another note", []).append(s)
                        continue
                    verdict(f"/{cmd} in a {kind} note, then another note", ids, lambda s, c=cmd: s["a"].startswith("line one\n/" + c))
            # typing goes on while the other note opens
            for d in (0, 15, 40, 70, 100):
                ids = start(kind)
                pg.keyboard.type(" abc")
                xy = pg.evaluate(BOX, ids["o"])
                # what a phone keyboard does: the word ends after the tap
                pg.evaluate("([id, ms]) => { document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`).click(); setTimeout(() => { const r = BN_RICH.isActive() ? BN_RICH.element : document.getElementById('noteContentInput'); if (BN_RICH.isActive()) { r.lastChild.nodeValue !== null ? (r.lastChild.nodeValue += 'Z') : r.append('Z'); } else r.value += 'Z'; r.dispatchEvent(new Event('input', { bubbles: true })); }, ms); }", [ids["o"], d])
                pg.wait_for_timeout(420)
                verdict(f"typing in a {kind} note while another one opens", ids, lambda s: s["a"] == "line one abcZ")
            # three notes in a row
            for d in (0, 30, 60, 90, 120):
                ids = start(kind)
                pg.keyboard.type("!")
                pg.evaluate("([o, c, ms]) => { const k = (id) => document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`).click(); k(o); setTimeout(() => k(c), ms); setTimeout(() => { const r = BN_RICH.isActive() ? BN_RICH.element : document.getElementById('noteContentInput'); window.__at = document.getElementById('noteTitleInput').value; r.dispatchEvent(new Event('input', { bubbles: true })); }, ms + 50); }", [ids["o"], ids["c"], d])
                pg.wait_for_timeout(450)
                verdict(f"{kind}: three notes in a row", ids, lambda s: s["a"] == "line one!", "c")
            # the title field
            ids = start(kind)
            pg.evaluate("(id) => { document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`).click(); const t = document.getElementById('noteTitleInput'); t.value = 'FIRST renamed'; t.dispatchEvent(new Event('input', { bubbles: true })); }", ids["o"])
            pg.wait_for_timeout(420)
            verdict(f"title of a {kind} note while another one opens", ids, lambda s: s["at"] == "FIRST renamed" and s["a"] == "line one")
        for name, n in tried.items():
            check(name not in bad, f"{name} ({n} moments) {str(bad.get(name, [''])[0])[:300]}")
        check(not errors, f"no page errors {errors[:3]}")
        b.close()
    srv.shutdown()
    print(f"[note_switch_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()