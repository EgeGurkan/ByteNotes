#!/usr/bin/env python3
"""
Byte Notes - /code and /spoiler cards: title, title style, shell, run mode and the run button (Chromium, Playwright).

Usage: python tests/code_card_test.py [path to index.html] [folder for screenshots]
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

import security_test as base

SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
check = base.check
RAN = "() => window.__host.filter((m) => m.action === 'runCommand').map((m) => m.payload)"
SCHED = "/scheduledtasks " + json.dumps({"id": "hover1", "t": "Task", "at": "2099-01-01T10:00:00+00:00", "r": "once", "a": [{"k": "cmd", "sh": "cmd", "m": "file", "c": "echo hi"}]})
LINE = "(i) => BN_STORAGE.getActiveNote().content.split('\\n')[i]"


def open_note(page, content, extra=""):
    page.evaluate("""([c, extra]) => { const n = BN_STORAGE.createNote({ title: 'cards', content: c, select: false }); if (extra) Object.assign(n, JSON.parse(extra));
      document.querySelector('#btnSidebarView').click(); document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`).click(); }""", [content, extra])
    page.wait_for_timeout(900)


def shot(page, name):
    if SHOTS:
        page.screenshot(path=str(SHOTS / f"{name}.png"))


def edit(page, i):
    page.locator(f'.bn-block-card[data-block-line="{i}"] .bn-block-body').click()
    page.wait_for_selector("#blockEditText")
    page.wait_for_timeout(120)


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx, page, _ = base.open_page(b, url, "x", False)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # text <-> line
        got = page.evaluate("""() => { const P = BN_EDITOR.parseBlockLine, F = BN_EDITOR.formatBlockLine;
          const t = 'a } "b" { \\\\ <i>'; const x = P(F('code', 'l1\\n"l2" {', { t, b: 1, c: '#FF0000', z: 'xl', sh: 'sh', m: 'lines' }));
          return { same: x.text === 'l1\\n"l2" {' && x.meta.t === t && x.meta.c === '#ff0000' && x.meta.sh === 'sh' && x.meta.m === 'lines',
            old: P('/code "x"').text === 'x', plain: F('code', 'x', {}), quote: F('quote', 'x', { t: 'no' }),
            bad: P('/code {"t":"a","c":"red;background:url(x)","z":"9","sh":"calc","m":"zz"} "x"').meta, broken: P('/code {bad} "x"') }; }""")
        check(got["same"], "line: title with quotes and braces comes back unchanged")
        check(got["old"] and got["plain"] == '/code "x"' and got["quote"] == '/quote "x"', "line: cards without settings keep the old form")
        check(got["bad"] == {"t": "a"} and got["broken"] is None, f"line: bad settings are dropped {got['bad']}")

        # code card: popup -> note -> run
        open_note(page, '/code "echo one\\necho two"\n\n\n\n\n/spoiler "secret"\n\n\n\nend\n')
        page.locator('[data-block-line="0"] .bn-block-run').click()
        page.wait_for_timeout(200)
        check(page.locator("#blockEditTitle").count() == 1 and page.evaluate(RAN) == [], "code: an old block asks for its shell first")
        page.fill("#blockEditTitle", 'My <b>"title"</b>')
        page.click('[data-title-fmt="b"]')
        page.click('[data-title-fmt="u"]')
        page.select_option("#blockTitleSize", "l")
        page.evaluate("() => { const c = document.querySelector('#blockTitleColor'); c.value = '#22c55e'; c.dispatchEvent(new Event('input', { bubbles: true })); }")
        page.click('[data-block-seg="sh"] [data-v="ps1"]')
        page.click('[data-block-seg="m"] [data-v="lines"]')
        wheel = page.evaluate("""() => { const w = document.querySelector('#blockTitleWheel'), i = document.querySelector('#blockTitleColor'); let opened = 0; i.showPicker = () => { opened++; }; w.click();
          return { opened, round: getComputedStyle(w.firstElementChild).borderRadius, bg: getComputedStyle(w.firstElementChild).backgroundImage.startsWith('conic-gradient'), hidden: getComputedStyle(i).opacity }; }""")
        check(wheel == {"opened": 1, "round": "50%", "bg": True, "hidden": "0"}, f"code: the colour wheel of the format bar opens the picker {wheel}")
        shot(page, "popup_code")
        page.click("#btnBlockSave")
        page.wait_for_timeout(500)
        line = page.evaluate(LINE, 0)
        check('"sh":"ps1"' in line and '"m":"lines"' in line and '"b":1' in line, f"code: settings are kept in the note  {line}")
        el = page.evaluate("""() => { const e = document.querySelector('[data-block-line="0"] .bn-block-title'); const s = getComputedStyle(e);
          return { text: e.textContent, kids: e.children.length, w: s.fontWeight, u: s.textDecorationLine, c: s.color, z: s.fontSize }; }""")
        check(el == {"text": 'My <b>"title"</b>', "kids": 0, "w": "750", "u": "underline", "c": "rgb(34, 197, 94)", "z": "16px"}, f"code: title is shown with its style {el}")
        order = page.evaluate("() => [...document.querySelectorAll('[data-block-line=\"0\"] .bn-block-head-main > *')].map((e) => e.className.split(' ')[0])")
        check(order == ["bn-block-tag", "bn-block-dot", "bn-block-title", "cmd-run-btn"], f"code: label, dot, title, run button {order}")
        gap = page.evaluate("""() => { const a = document.querySelector('[data-block-line="0"] .bn-block-title').getBoundingClientRect(), r = document.querySelector('[data-block-line="0"] .bn-block-run').getBoundingClientRect(); return [r.left - a.right, Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2)]; }""")
        check(0 < gap[0] < 20 and gap[1] < 3, f"code: run button stands beside the title {gap}")
        page.locator('[data-block-line="0"] .bn-block-run').click()
        page.wait_for_timeout(200)
        shot(page, "confirm")
        check(page.evaluate(RAN) == [], "code: nothing runs before the confirmation")
        page.click("#btnCmdRun")
        page.wait_for_timeout(200)
        check(page.evaluate(RAN) == [{"kind": "ps1", "command": "echo one\necho two", "mode": "lines"}], f"code: runs line by line in the chosen shell {page.evaluate(RAN)}")
        for sh in ("cmd", "sh"):
            edit(page, 0)
            check(page.input_value("#blockEditTitle") == 'My <b>"title"</b>', f"code: popup shows the saved title ({sh})")
            page.click(f'[data-block-seg="sh"] [data-v="{sh}"]')
            page.click('[data-block-seg="m"] [data-v="file"]')
            page.click("#btnBlockSave")
            page.wait_for_timeout(400)
            page.locator('[data-block-line="0"] .bn-block-run').click()
            page.wait_for_timeout(200)
            page.click("#btnCmdRun")
            page.wait_for_timeout(200)
            last = page.evaluate(RAN)[-1]
            check(last == {"kind": sh, "command": "echo one\necho two", "mode": "file"}, f"code: runs as a file in {sh}")

        # spoiler card
        head = '[data-block-line="5"] .bn-block-spoiler-toggle'
        idx = page.evaluate("() => +[...document.querySelectorAll('.bn-card-spoiler')][0].dataset.blockLine")
        head = head.replace('"5"', f'"{idx}"')
        page.click(head)
        page.wait_for_timeout(400)
        edit(page, idx)
        check(page.locator("[data-block-seg]").count() == 0, "spoiler: no shell choice")
        page.fill("#blockEditTitle", "Gift list")
        page.click('[data-title-fmt="i"]')
        page.keyboard.press("Tab")
        shot(page, "popup_spoiler")
        page.click("#btnBlockSave")
        page.wait_for_timeout(500)
        check("Gift list" in page.inner_text(head) and "Spoiler" in page.inner_text(head) and page.locator(head + " .bn-block-dot").count() == 1, "spoiler: label, dot and title are shown on its header")
        page.click(head)
        page.wait_for_timeout(400)
        check(page.locator(".bn-block-spoiler-text").count() == 0 and "Gift list" in page.inner_text(head), "spoiler: closed, the title stays and the text is hidden")
        shot(page, "note")

        # read-only note: runs, does not open the editor
        n0 = len(page.evaluate(RAN))
        open_note(page, '/code {"t":"T","sh":"cmd","m":"file"} "dir"\n\n\n\n', json.dumps({"protectEdit": True}))
        page.locator('[data-block-line="0"] .bn-block-run').click()
        page.wait_for_timeout(200)
        page.click("#btnCmdRun")
        page.wait_for_timeout(200)
        check(len(page.evaluate(RAN)) == n0 + 1, "code: runs in a note protected against edits")

        # new card from the "/" menu
        open_note(page, "")
        page.click("#noteContentInput")
        page.keyboard.type("/code")
        page.wait_for_timeout(300)
        page.keyboard.press("Enter")
        page.wait_for_selector("#blockEditText", timeout=5000)
        page.wait_for_timeout(200)
        page.keyboard.type("whoami")
        page.click("#btnBlockSave")
        page.wait_for_timeout(500)
        check(page.evaluate(LINE, 0) == '/code {"sh":"cmd","m":"file"} "whoami"', f"new card: typed text replaces the sample  {page.evaluate(LINE, 0)}")

        # mouse over the cards: a system cursor (the browser's own "grab" hand is white and gets lost on a light note), and the card keeps its colour
        open_note(page, '/code {"t":"T","sh":"cmd","m":"file"} "dir"\n\n\n\n\n/spoiler "secret"\n\n\n\n\n' + SCHED + '\n\n\n\n\nend\n')
        for theme in ("light", "dark", "oled"):
            page.evaluate("(v) => document.documentElement.setAttribute('data-theme', v)", theme)
            page.mouse.move(2, 2)
            page.wait_for_timeout(400)
            cards = page.locator(".bn-block-card")
            look = "(e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.backgroundImage, s.color, s.opacity, s.filter]; }"
            before = [cards.nth(i).evaluate(look) for i in range(cards.count())]
            res = []
            for i in range(cards.count()):
                box = cards.nth(i).bounding_box()
                page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] - 5)
                page.wait_for_timeout(250)
                cur = page.evaluate("([x, y]) => getComputedStyle(document.elementFromPoint(x, y)).cursor", [box["x"] + box["width"] / 2, box["y"] + box["height"] - 5])
                res.append((cur, cards.nth(i).evaluate(look) == before[i]))
                shot(page, f"hover_{theme}_{i}")
            check(res == [("pointer", True)] * 3, f"hover: clear cursor and unchanged card colour ({theme}) {res}")
        own = page.evaluate("() => [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => /^(-webkit-)?grab/.test((r.style && r.style.cursor) || '')).map((r) => r.selectorText)")
        check(own == [], f"hover: no white hand cursor left in the styles {own}")

        # narrow phone: popup fits
        page.set_viewport_size({"width": 360, "height": 740})
        page.wait_for_timeout(500)
        page.evaluate("() => document.querySelector('.app-shell').classList.add('sidebar-collapsed')")
        page.wait_for_timeout(400)
        page.locator('[data-block-line="0"] .bn-block-body').dispatch_event("pointerdown", {"button": 0, "pointerType": "mouse", "clientX": 60, "clientY": 200})
        page.evaluate("() => window.dispatchEvent(new PointerEvent('pointerup', { button: 0, clientX: 60, clientY: 200 }))")
        page.wait_for_selector("#blockEditText")
        page.wait_for_timeout(400)
        over = page.evaluate("() => { const d = document.querySelector('#confirmModal .modal-dialog').getBoundingClientRect(); return [...document.querySelectorAll('#confirmModal button, #confirmModal input, #confirmModal select')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > d.right + 1 || r.left < d.left - 1; }).map((e) => e.id || e.textContent); }")
        check(not over, f"phone: every control of the popup fits {over}")
        shot(page, "phone")
        check(not errors, f"no script errors {errors}")
        b.close()
    srv.shutdown()
    print(f"\n{'ALL CARD CHECKS PASSED' if not base.failures else str(len(base.failures)) + ' FAILED'}")
    return 1 if base.failures else 0


if __name__ == "__main__":
    sys.exit(main())
