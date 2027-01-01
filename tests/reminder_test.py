#!/usr/bin/env python3
"""
Byte Notes - reminders ring once on every device and a tapped notification opens its reminder
(Chromium, Playwright; two stand-in Windows hosts that exchange their calendar).

Usage: python tests/reminder_test.py [path to index.html]
"""
import json
import sys

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
HOST = r"""
(() => {
  window.__shown = [];
  const wv = window.chrome.webview, old = wv.postMessage;
  wv.postMessage = (raw) => { const m = JSON.parse(raw); if (m.action === 'showNotification') window.__shown.push(m.payload);
    if (m.action === 'reminderToasts') { window.__live = m.payload.live; const r = window.__toasts || {}; window.__toasts = null; return setTimeout(() => window.__reply(m.id, { closed: r.closed || [], open: r.open || [] }), 0); }
    old(raw); };
  const ls = [], add = wv.addEventListener; wv.addEventListener = (t, f) => { ls.push(f); add(t, f); };
  window.__reply = (id, data) => ls.forEach((f) => f({ data: { id, ok: true, data } }));
  // The page's own 15 s timer would mix into the steps below: only the test calls tick()
  const si = window.setInterval; window.setInterval = (f, ms, ...a) => (ms === 15000 ? 0 : si(f, ms, ...a));
})();
"""
ADD = """([title, msg, repeat, agoMs, withNote]) => {
  const S = BN_STORAGE, at = new Date(Math.floor((Date.now() - agoMs) / 60000) * 60000);
  const note = withNote ? S.createNote({ title: 'Linked note', content: 'text', select: false }) : null;
  const n = S.getCalendarNote(true), items = S.parseCalendar(n.content), id = 'cal_' + title;
  items.push({ id, title, msg, start: at.toISOString(), next: at.toISOString(), repeat, every: 1, active: true, u: new Date(Date.now() - 9e8).toISOString(), noteId: note ? note.id : undefined });
  S.updateNote(n.id, { content: S.serializeCalendar(items) });
  return { id, at: at.getTime(), noteId: note ? note.id : '' };
}"""
CAL = "() => BN_STORAGE.getCalendarNote(true).content"
MERGE = "(c) => { const n = BN_STORAGE.getCalendarNote(true); BN_STORAGE.updateNote(n.id, { content: BN_STORAGE.mergeCalendarContent(n.content, c) }); }"
TICK = "() => { const k = window.__shown.length; BN_CALENDAR.tick(); return window.__shown.slice(k); }"
DAY = 86400000


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()

        def device():
            pg = b.new_context(viewport={"width": 1200, "height": 800}, locale="en-US").new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script(base.HOST + HOST + f"window.__state={json.dumps(base.STATE)};window.__evilRows=[];")
            pg.goto(url)
            return pg
        A, B, C = device(), device(), device()
        for d in (A, B, C):
            d.wait_for_function("() => window.BN_STORAGE && window.BN_CALENDAR && BN_STORAGE.getState() && document.getElementById('richFormatBar')", timeout=60000)
        A.wait_for_timeout(2500)
        # A and B have kept their list of shown dates for ten days, C is new
        old = "() => localStorage.setItem('bn_rem_seen', JSON.stringify({ since: Date.now() - 10 * 86400000, k: {} }))"
        for d in (A, B):
            d.evaluate(old)
            d.reload()
        for d in (A, B):
            d.wait_for_function("() => window.BN_STORAGE && window.BN_CALENDAR && BN_STORAGE.getState() && document.getElementById('richFormatBar')", timeout=60000)
        A.wait_for_timeout(2500)

        m = A.evaluate(ADD, ["Monthly", "", "monthly", 60000, True])
        B.evaluate(MERGE, A.evaluate(CAL))
        r = A.evaluate(TICK)
        check(len(r) == 1 and r[0]["id"] == m["id"] and r[0]["noteId"] == m["noteId"] and r[0]["at"] == m["at"], f"the first device rings {r}")
        check(bool(r) and "Monthly" in r[0]["body"] and ":" in r[0]["body"] and "Linked note" in r[0]["body"], "without a message: date, repeat and note as description")
        check(A.evaluate(TICK) == [], "it rings once there")
        # B was asleep: it only gets the calendar in which the date has already moved on a month
        B.evaluate(MERGE, A.evaluate(CAL))
        nxt = B.evaluate("(id) => Date.parse(BN_STORAGE.getCalendarItems().find((x) => x.id === id).next)", m["id"])
        r = B.evaluate(TICK)
        check(nxt > m["at"] + 20 * DAY and len(r) == 1 and r[0]["at"] == m["at"], f"the second device still shows it after the sync {r}")
        check(B.evaluate(TICK) == [], "and only once")
        C.evaluate(MERGE, A.evaluate(CAL))
        check(C.evaluate(TICK) == [], "a new device does not bring up older dates")

        o = A.evaluate(ADD, ["Once", "Take the pills", "once", 120000, False])
        ra = A.evaluate(TICK)
        B.evaluate(MERGE, A.evaluate(CAL))
        rb = B.evaluate(TICK)
        check([len(ra), len(rb)] == [1, 1] and "Take the pills" in ra[0]["body"] and "Take the pills" in rb[0]["body"], f"one-time reminder with its message on both {rb}")

        # both ring on their own, then sync: nobody rings again
        A.evaluate(ADD, ["Both", "x", "daily", 60000, False])
        B.evaluate(MERGE, A.evaluate(CAL))
        n = [len(A.evaluate(TICK)), len(B.evaluate(TICK))]
        A.evaluate(MERGE, B.evaluate(CAL))
        B.evaluate(MERGE, A.evaluate(CAL))
        check(n == [1, 1] and A.evaluate(TICK) == [] and B.evaluate(TICK) == [], f"both rang by themselves: no second time after the sync {n}")

        # A was off for three days of a daily reminder: one notification for the newest date
        d = A.evaluate(ADD, ["Daily", "y", "daily", 3 * DAY + 60000, False])
        B.evaluate(MERGE, A.evaluate(CAL))
        ra = A.evaluate(TICK)
        B.evaluate(MERGE, A.evaluate(CAL))
        rb = B.evaluate(TICK)
        check(len(ra) == 1 and abs(ra[0]["at"] - (d["at"] + 3 * DAY)) < 2 * 3600000 and len(rb) == 1 and rb[0]["at"] == ra[0]["at"], f"after days off: one notification, the newest date {ra} {rb}")

        # seen on A (Notification Center opened): B does not bring it again; closed on A: B hears about it
        ITEM = "(id) => { const x = BN_STORAGE.getCalendarItems().find((y) => y.id === id); return [Date.parse(x.seen || '') || 0, Date.parse(x.done || '') || 0]; }"
        s1 = A.evaluate(ADD, ["Seen", "s", "daily", 60000, False])
        B.evaluate("(c) => { window.__before = c; }", A.evaluate(CAL))
        A.evaluate(TICK)
        A.evaluate("(r) => { window.__toasts = { open: [r] }; window.__emit('reminderCenterOpened', {}); }", {"id": s1["id"], "at": s1["at"]})
        A.wait_for_timeout(200)
        got = A.evaluate(ITEM, s1["id"])
        B.evaluate(MERGE, A.evaluate(CAL))
        check(got == [s1["at"], 0] and B.evaluate(TICK) == [], f"seen in the Notification Center: the other device does not bring it again {got}")
        c1 = A.evaluate(ADD, ["Closed", "c", "daily", 60000, False])
        A.evaluate(TICK)
        A.evaluate("(r) => { window.__toasts = { closed: [r] }; BN_CALENDAR.tick(); }", {"id": c1["id"], "at": c1["at"]})
        A.wait_for_timeout(200)
        got = A.evaluate(ITEM, c1["id"])
        B.evaluate(MERGE, A.evaluate(CAL))
        r = B.evaluate(TICK)
        B.wait_for_timeout(100)
        check(got == [c1["at"], c1["at"]] and r == [] and B.evaluate("(id) => window.__live[id]", c1["id"]) == [c1["at"]] * 3, f"closed: neither shown again nor kept open on the other device {got}")
        # a copy without the mark (edited elsewhere at the same time) does not bring it back
        B.evaluate(MERGE, B.evaluate("() => window.__before"))
        check(B.evaluate(ITEM, c1["id"])[1] == c1["at"], "the mark survives a merge with an older copy")
        # the next date rings again
        nx = B.evaluate("(id) => { const n = BN_STORAGE.getCalendarNote(true), i = BN_STORAGE.parseCalendar(n.content), x = i.find((y) => y.id === id); x.next = new Date(Date.now() - 1000).toISOString(); BN_STORAGE.updateNote(n.id, { content: BN_STORAGE.serializeCalendar(i) }); return Date.parse(x.next); }", c1["id"])
        r = B.evaluate(TICK)
        check(len(r) == 1 and r[0]["at"] == nx and B.evaluate(ITEM, c1["id"]) == [0, 0], f"its next date rings normally {r}")

        A.evaluate("([id]) => BN_STORAGE.deleteCalendarItem(id)", [o["id"]])
        for pg in (A, B):
            pg.evaluate("() => { document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open')); }")
        DLG = "() => ({ open: document.querySelector('#confirmModal').classList.contains('open'), text: document.querySelector('#confirmModal').innerText, note: BN_STORAGE.getState().activeNoteId, cal: BN_CALENDAR.isVisible() })"
        A.evaluate("(p) => window.__emit('openReminder', p)", {"id": m["id"], "noteId": m["noteId"], "at": m["at"]})
        A.wait_for_timeout(600)
        g = A.evaluate(DLG)
        check(A.evaluate(ITEM, m["id"])[1] == m["at"], "a tap counts as closed on every device")
        check(g["open"] and "Monthly" in g["text"] and g["note"] == m["noteId"], f"tapped notification: its note with the reminder on top {g}")
        B.evaluate("(p) => window.__emit('openReminder', p)", {"id": o["id"], "noteId": "", "at": o["at"]})
        B.wait_for_timeout(600)
        g = B.evaluate(DLG)
        check(g["open"] and "Take the pills" in g["text"] and g["cal"], f"tapped notification without a note: the calendar with the reminder on top {g}")
        C.evaluate("() => document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'))")
        C.evaluate("(p) => window.__emit('openReminder', p)", {"id": "cal_unknown", "noteId": "", "at": 5, "title": "Not here <b>yet</b>", "body": "Text of the notification"})
        C.wait_for_timeout(400)
        g = C.evaluate(DLG)
        check(g["open"] and "Not here <b>yet</b>" in g["text"] and "Text of the notification" in g["text"], f"a reminder the app has not synced yet: shown from the notification {g['text']!r}")
        A.evaluate("(p) => window.__emit('openReminder', p)", {"id": o["id"], "noteId": "", "at": 1})

        # Recurring reminders open in the editor with their next upcoming date, not the past start date
        ed = A.evaluate("""() => {
          const S = BN_STORAGE, C = BN_CALENDAR;
          const pad = (n) => String(n).padStart(2, '0');
          const dk = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
          const now = new Date();
          const past = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0, 0, 0);
          past.setDate(past.getDate() - 1); // guaranteed in the past
          const n = S.getCalendarNote(true);
          const items = S.parseCalendar(n.content);
          const add = (id, title, repeat, every, startDate, nextDate) => {
            items.push({ id, title, msg: '', start: startDate.toISOString(), next: (nextDate || startDate).toISOString(), repeat, every, active: true, u: new Date(Date.now() - 9e8).toISOString() });
          };
          add('cal_6m', 'MTV 6M', 'monthly', 6, past);
          add('cal_1y', 'Yearly 1Y', 'yearly', 1, past);
          add('cal_1m', 'Monthly 1M', 'monthly', 1, past);
          // 31st-of-month reminder currently scheduled on Feb 28 of a future non-leap year (2031)
          const jan31 = new Date(2031, 0, 31, 10, 0, 0, 0);
          const feb28 = new Date(2031, 1, 28, 10, 0, 0, 0);
          add('cal_31', 'Day31', 'monthly', 1, jan31, feb28);
          S.updateNote(n.id, { content: S.serializeCalendar(items) });

          // Capture a stale snapshot of cal_6m before tick() advances it
          const stale6m = S.getCalendarItems().find((x) => x.id === 'cal_6m');
          C.tick();

          const readEditor = (it) => {
            C.openEditor(it);
            const v = { date: document.getElementById('calFDate').value, time: document.getElementById('calFTime').value };
            document.getElementById('calDlgClose').click();
            return v;
          };
          const it6m = S.getCalendarItems().find((x) => x.id === 'cal_6m');
          const it1y = S.getCalendarItems().find((x) => x.id === 'cal_1y');
          const it1m = S.getCalendarItems().find((x) => x.id === 'cal_1m');
          const it31 = S.getCalendarItems().find((x) => x.id === 'cal_31');

          const ed6m = readEditor(it6m);
          const edStale6m = readEditor(stale6m);
          const ed1y = readEditor(it1y);
          const ed1m = readEditor(it1m);

          // Edit title only on 6m reminder: start (history) and next stay intact
          C.openEditor(it6m);
          document.getElementById('calFTitle').value = 'MTV 6M Edited';
          document.getElementById('calDlgSave').click();
          const afterTitleEdit = S.getCalendarItems().find((x) => x.id === 'cal_6m');

          // Edit title only on 31st-of-month reminder while next is Feb 28: start stays Jan 31 so March is 31st
          C.openEditor(it31);
          const ed31Date = document.getElementById('calFDate').value;
          document.getElementById('calFTitle').value = 'Day31 Edited';
          document.getElementById('calDlgSave').click();
          const after31Edit = S.getCalendarItems().find((x) => x.id === 'cal_31');
          const occ31 = S.calendarOccurrences(after31Edit, new Date(2031, 2, 1).getTime(), new Date(2031, 2, 31, 23, 59).getTime()).map(dk);

          // Change repeat to 'once' without changing the date input: uses the displayed future next date, stays active
          C.openEditor(afterTitleEdit);
          document.getElementById('calFRepeat').value = 'once';
          document.getElementById('calFRepeat').dispatchEvent(new Event('change'));
          document.getElementById('calDlgSave').click();
          const afterOnceEdit = S.getCalendarItems().find((x) => x.id === 'cal_6m');

          return {
            pastDay: dk(past),
            exp6m: dk(new Date(it6m.next)), ed6m: ed6m.date, edStale6m: edStale6m.date,
            exp1y: dk(new Date(it1y.next)), ed1y: ed1y.date,
            exp1m: dk(new Date(it1m.next)), ed1m: ed1m.date,
            startPreserved: afterTitleEdit.start === it6m.start && afterTitleEdit.next === it6m.next && afterTitleEdit.title === 'MTV 6M Edited',
            ed31Date,
            anchor31Preserved: dk(new Date(after31Edit.start)) === '2031-01-31' && dk(new Date(after31Edit.next)) === '2031-02-28' && occ31[0] === '2031-03-31',
            onceUsesDisplayedFutureDate: afterOnceEdit.repeat === 'once' && afterOnceEdit.active === true && dk(new Date(afterOnceEdit.next)) === dk(new Date(it6m.next)) && dk(new Date(afterOnceEdit.start)) === dk(new Date(it6m.next))
          };
        }""")
        check(ed["ed6m"] == ed["exp6m"] and ed["ed6m"] != ed["pastDay"], f"6-month recurring editor shows next date {ed}")
        check(ed["edStale6m"] == ed["exp6m"], f"stale snapshot still opens with next date {ed}")
        check(ed["ed1y"] == ed["exp1y"] and ed["ed1m"] == ed["exp1m"], f"yearly and monthly editors show next date {ed}")
        check(ed["startPreserved"], f"non-schedule edit preserves start history and next {ed}")
        check(ed["ed31Date"] == "2031-02-28" and ed["anchor31Preserved"], f"31st-of-month anchor preserved on title edit {ed}")
        check(ed["onceUsesDisplayedFutureDate"], f"changing repeat to once uses displayed future date {ed}")

        check(not errors, f"no page errors {errors[:3]}")
        b.close()
    srv.shutdown()
    print(f"[reminder_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()