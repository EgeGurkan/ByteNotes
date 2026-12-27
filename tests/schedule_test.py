#!/usr/bin/env python3
"""
Byte Notes - /scheduledtasks cards (Chromium, Playwright; the Windows app is played by a stand-in).

Checks what is sent to the Windows app and when: next times of repeating tasks, tasks that were changed elsewhere
or came with a shared note (never sent), missed times, switched off and deleted cards, commands from a widget.

Usage: python tests/schedule_test.py [path to index.html] [folder for screenshots]
"""
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

import security_test as base

SHOTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
check = base.check
ARMED = "() => { const m = window.__host.filter((x) => x.action === 'schedArm').pop(); return m ? m.payload.tasks : []; }"


def note(page, content, extra=None):
    nid = page.evaluate("""([c, x]) => { const n = BN_STORAGE.createNote({ title: 'plan', content: c, select: false }); Object.assign(n, x || {});
      document.querySelector('#btnSidebarView').click(); document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`).click(); return n.id; }""", [content, extra])
    page.wait_for_timeout(700)
    return nid


def task(tid, at, repeat="once", steps=None, **more):
    return "/scheduledtasks " + json.dumps({"id": tid, "t": "T " + tid, "at": at.astimezone().isoformat(), "r": repeat, **more, "a": steps or [{"k": "cmd", "sh": "cmd", "m": "file", "c": "echo hi"}]})


def confirm(page, line=0):
    """Opens the card and saves it: this makes it active on this computer"""
    page.evaluate("(i) => BN_SCHED.openEditor(i)", line)
    page.wait_for_selector("#schedSave")
    page.click("#schedSave")
    page.wait_for_timeout(350)


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    now = datetime.now().replace(second=0, microsecond=0)
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx, page, _ = base.open_page(b, url, "x", False)
        page.set_default_timeout(8000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # a line alone is never sent to Windows; saving it in the popup sends it
        soon = now + timedelta(hours=2)
        nid = note(page, task("st_aaaa1111", soon) + "\n\n\n\n\n\nend")
        page.evaluate("() => BN_SCHED.plan()")
        check(page.evaluate(ARMED) == [] and page.locator(".bn-sched-card.is-inactive").count() == 1, "a task that only stands in a note is not active")
        confirm(page)
        got = page.evaluate(ARMED)
        check(len(got) == 1 and got[0]["at"] == int(soon.timestamp() * 1000) and got[0]["steps"][0]["c"] == "echo hi", "saving it makes it active at its time")
        if SHOTS:
            page.screenshot(path=str(SHOTS / "sched_web_card.png"))

        # any change that did not come from the popup switches it off; undoing the change brings it back
        change = "([id, a, c]) => { const n = BN_STORAGE.getNoteById(id); BN_STORAGE.updateNote(id, { content: n.content.replace(a, c) }); BN_SCHED.plan(); }"
        page.evaluate(change, [nid, "echo hi", "echo evil"])
        check(page.evaluate(ARMED) == [], "a step changed by sync does not run")
        page.evaluate(change, [nid, "echo evil", "echo hi"])
        check(len(page.evaluate(ARMED)) == 1, "the confirmed text is active again")
        page.evaluate("(id) => { BN_STORAGE.getNoteById(id).deleted = true; BN_SCHED.plan(); }", nid)
        check(page.evaluate(ARMED) == [], "a note in the trash runs nothing")
        page.evaluate("(id) => { BN_STORAGE.getNoteById(id).deleted = false; BN_SCHED.plan(); }", nid)

        # switched off
        page.evaluate("() => BN_SCHED.openEditor(0)")
        page.uncheck("#schedOn")
        page.click("#schedSave")
        page.wait_for_timeout(300)
        check(page.evaluate(ARMED) == [] and page.locator(".bn-sched-card.is-off").count() == 1, "switched off: nothing is sent")

        # a copied note is not active, and saving the copy makes a task of its own
        copy = note(page, page.evaluate("(id) => BN_STORAGE.getNoteById(id).content", nid))
        confirm(page)
        a, c = (page.evaluate("(id) => BN_SCHED.parse(BN_STORAGE.getNoteById(id).content.split('\\n')[0]).id", x) for x in (nid, copy))
        check(a != c and [x["id"] for x in page.evaluate(ARMED)] == [c], "a copied card becomes a separate task")

        # repeats: the next time after now
        start = now - timedelta(days=40) + timedelta(hours=1)
        def next_day(ok):
            d = now + timedelta(hours=1)
            while not ok(d):
                d += timedelta(days=1)
            return d
        wd = lambda d: (d.weekday() + 1) % 7  # 0 = Sunday
        cases = [("daily", {}, next_day(lambda d: True)), ("daily", {"n": 3}, next_day(lambda d: (d.date() - start.date()).days % 3 == 0)),
                 ("weekly", {}, next_day(lambda d: (d.date() - start.date()).days % 7 == 0)), ("weekdays", {}, next_day(lambda d: d.weekday() < 5)),
                 ("weekend", {}, next_day(lambda d: d.weekday() >= 5)), ("days", {"d": [wd(now + timedelta(days=2))]}, next_day(lambda d: wd(d) == wd(now + timedelta(days=2))))]
        for i, (rep, more, want) in enumerate(cases):
            note(page, task(f"st_rep{i}0000", start, rep, **more) + "\n\n\n\n")
            confirm(page)
            got = [x for x in page.evaluate(ARMED) if x["id"] == f"st_rep{i}0000"]
            ok = len(got) == 1 and abs(got[0]["at"] / 1000 - want.timestamp()) < 3700  # (an hour: clocks may change in between)
            check(ok, f"repeat {rep} {more}: next {want:%d.%m %H:%M}" + ("" if ok else f" got {got}"))
        tid = "st_rep00000"
        first = [x for x in page.evaluate(ARMED) if x["id"] == tid][0]["at"]
        page.evaluate("([id, at]) => { __emit('schedStart', { id, at }); __emit('schedDone', { id, at, ok: true, step: 1 }); }", [tid, first])
        page.wait_for_timeout(200)
        nxt = [x for x in page.evaluate(ARMED) if x["id"] == tid]
        check(len(nxt) == 1 and 22 * 3600e3 < nxt[0]["at"] - first < 26 * 3600e3, "after a run the next day is planned")

        # Byte Notes was closed at the time: said once, never run late
        page.evaluate("""() => { const real = Date.now; window.__back = real; Date.now = () => real() - 3 * 3600e3; }""")
        note(page, task("st_missed00", now - timedelta(hours=1)) + "\n\n\n\n")
        confirm(page)
        check(any(x["id"] == "st_missed00" for x in page.evaluate(ARMED)), "(task set for an hour ago, seen from three hours ago)")
        page.evaluate("() => { Date.now = window.__back; BN_SCHED.plan(); BN_SCHED.plan(); }")
        page.wait_for_timeout(300)
        said = page.evaluate("() => window.__host.filter((m) => m.action === 'showNotification').length")
        check(not any(x["id"] == "st_missed00" for x in page.evaluate(ARMED)) and said == 1 and page.locator(".bn-sched-card.is-missed").count() == 1, "a missed task is reported once and not run")

        # shared note: hostile text stays text, nothing is sent, the popup warns
        n0 = len(page.evaluate(ARMED))
        evil = base.ATTACK
        note(page, task("st_evil0000", soon, steps=[{"k": "del", "p": evil}, {"k": "mail", "to": evil, "s": evil, "b": evil, "f": [evil]}, {"k": "cmd", "sh": evil, "m": evil, "c": evil}]).replace("T st_evil0000", json.dumps(evil)[1:-1]) + "\n\n\n\n",
             {"isLocalOnly": True, "tags": ["Shared"], "share": {"sheetId": "sheetCmd0000abcdefghijklmnopqrstuv", "role": "guest"}})
        page.evaluate("() => BN_SCHED.plan()")
        page.locator(".bn-sched-card .bn-block-run").click()
        page.wait_for_timeout(400)
        check(page.evaluate(base.INJECTED) == 0 and page.evaluate("() => window.__pwn") == 0, "shared: hostile task stays plain text in card and popup")
        check(len(page.evaluate(ARMED)) == n0 and page.locator(".bn-sched-warn").count() == 1, "shared: a task from someone else is not active and the popup warns")
        if SHOTS:
            page.screenshot(path=str(SHOTS / "sched_web_warn.png"))
        page.click("#schedCancel")

        # /code started from a widget shows the popup even after "do not ask again"
        cid = note(page, '/code {"sh":"cmd","m":"file"} "dir"\n\n\n')
        page.evaluate("(id) => { localStorage.setItem('bn_cmd_noask', '1'); __emit('widgetCommandPopup', { widgetId: 'w', noteId: id, kind: 'cmd', lineIdx: -1, extra: JSON.stringify({ kind: 'cmd', command: 'dir', mode: 'file' }) }); }", cid)
        page.wait_for_timeout(600)
        ran = "() => window.__host.filter((m) => m.action === 'runCommand').length"
        check(page.evaluate(ran) == 0 and page.locator("#btnCmdRun").count() == 1, "widget: the run button of a code card opens the popup")
        page.click("#btnCmdRun")
        page.wait_for_timeout(400)
        check(page.evaluate(ran) == 1 and page.evaluate("() => window.__host.some((m) => m.action === 'widgetPopupClosed')"), "widget: it runs and the window goes back")
        page.evaluate("(id) => __emit('widgetCommandPopup', { widgetId: 'w', noteId: id, kind: 'schedule', lineIdx: 1, extra: '' })", cid)
        page.wait_for_selector("#schedSave")
        page.fill('[data-i="0"][data-f="c"]', "ver")
        page.click("#schedSave")
        page.wait_for_timeout(700)
        check("/scheduledtasks" in page.evaluate("(id) => BN_STORAGE.getNoteById(id).content", cid) and any(x["steps"][0].get("c") == "ver" for x in page.evaluate(ARMED)), "widget: a new task is added from the popup")
        summary = page.evaluate("(id) => { const l = BN_STORAGE.getNoteById(id).content.split('\\n').find((x) => x.startsWith('/sched')); return BN_SCHED.summary(l, id); }", cid)
        check(summary.count("\n") == 3 and "ver" in summary, "widget: the card text lists what it does")

        # narrow window: the popup fits
        page.set_viewport_size({"width": 360, "height": 740})
        page.evaluate("() => BN_SCHED.openEditor(BN_STORAGE.getActiveNote().content.split('\\n').findIndex((x) => x.startsWith('/sched')))")
        for k in ("mail", "move", "cmd"):
            page.click("#schedAdd")
            page.locator('[data-f="k"]').last.select_option(k)
        page.wait_for_timeout(300)
        over = page.evaluate("() => { const d = document.querySelector('#confirmModal .modal-dialog').getBoundingClientRect(); return [...document.querySelectorAll('#confirmModal button, #confirmModal input, #confirmModal select, #confirmModal textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > d.right + 1 || r.left < d.left - 1); }).map((e) => e.id || e.dataset.f || e.textContent); }")
        check(not over, f"narrow: every control of the popup fits {over}")
        if SHOTS:
            page.screenshot(path=str(SHOTS / "sched_narrow.png"))
        check(not errors, f"no script errors {errors}")
        ctx.close()

        # web / phone: the task can be seen, created and edited; it is never started there
        web = b.new_context(viewport={"width": 390, "height": 800}, has_touch=True)
        page = web.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(url)
        page.wait_for_timeout(900)
        page.evaluate("() => { BN_STORAGE.getState().onboarded = true; BN_STORAGE.persist(true); }")
        page.wait_for_timeout(500)
        page.reload()
        page.wait_for_timeout(900)
        page.evaluate("""() => { const n = BN_STORAGE.createNote({ title: 'w', content: '', select: false }); window.__nid = n.id;
          document.querySelector('#btnSidebarView').click(); document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`).click(); }""")
        page.wait_for_timeout(1000)
        line = "() => BN_STORAGE.getNoteById(__nid).content.split('\\n').find((l) => l.startsWith('/scheduledtasks')) || ''"
        page.evaluate("() => document.querySelector('#noteContentInput').focus()")
        page.keyboard.type("/sched")
        page.wait_for_timeout(300)
        check("/scheduledtasks" in page.evaluate("() => [...document.querySelectorAll('.slash-item code')].map((e) => e.textContent)"), "phone: the command is in the menu")
        page.keyboard.press("Enter")
        page.wait_for_selector("#schedSave")
        check(page.locator("[data-pick], #schedOn, #schedMail input").count() == 0, "phone: no file pickers or sender account")
        page.fill("#schedTitle", "From the phone")
        page.fill("#schedDate", f"{now + timedelta(days=1):%Y-%m-%d}")
        page.click("#schedSave")
        check("Step 1" in page.inner_text("#schedErr"), "phone: an empty step is pointed out")
        page.select_option('[data-i="0"][data-f="k"]', "mail")
        page.fill('[data-i="0"][data-f="to"]', "a@example.com")
        page.fill("[data-att-path]", "C:\\Files\\one.pdf")
        page.click("[data-att-add]")
        page.fill("[data-att-path]", "C:\\Files\\two.pdf")
        if SHOTS:
            page.screenshot(path=str(SHOTS / "sched_phone_popup.png"))
        page.click("#schedSave")
        page.wait_for_timeout(700)
        got = page.evaluate("(l) => BN_SCHED.parse(l)", page.evaluate(line))
        check(got and got["t"] == "From the phone" and got["a"][0]["f"] == ["C:\\Files\\one.pdf", "C:\\Files\\two.pdf"] and page.locator(".bn-sched-card.is-phone").count() == 1, f"phone: the new task is in the note {got}")
        if SHOTS:
            page.screenshot(path=str(SHOTS / "sched_phone_card.png"))
        page.locator(".bn-sched-card .bn-sched-steps").tap()
        page.wait_for_selector("#schedSave")
        page.fill("#schedTitle", "Edited")
        page.select_option("#schedRepeat", "daily")
        page.click("#schedSave")
        page.wait_for_timeout(500)
        ed = page.evaluate("(l) => BN_SCHED.parse(l)", page.evaluate(line))
        check(ed["t"] == "Edited" and ed["r"] == "daily" and ed["id"] == got["id"] and ed["a"] == got["a"], "phone: a tap opens it and the edit is saved")
        page.evaluate("() => document.querySelector('.bn-sched-card .bn-block-run').click()")
        page.wait_for_timeout(200)
        check(page.locator("#schedSave:visible").count() == 0, "phone: it cannot be started there")
        # the same line on the computer waits for a save there
        ctx, page2, _ = base.open_page(b, url, "x", False)
        note(page2, page.evaluate(line) + "\n\n\n\n")
        page2.evaluate("() => BN_SCHED.plan()")
        first = page2.evaluate(ARMED)
        page2.evaluate("() => BN_SCHED.openEditor(0)")
        page2.wait_for_selector("#schedSave")
        check(first == [] and page2.locator(".bn-sched-warn").count() == 1, "phone task on the computer: active only after a save there")
        ctx.close()
        check(not errors, f"phone: no script errors {errors}")
        web.close()
        b.close()
    srv.shutdown()
    print(f"\n{'ALL SCHEDULE CHECKS PASSED' if not base.failures else str(len(base.failures)) + ' FAILED'}")
    return 1 if base.failures else 0


if __name__ == "__main__":
    sys.exit(main())
