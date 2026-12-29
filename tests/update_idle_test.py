#!/usr/bin/env python3
"""
Byte Notes - the update card and the update by itself (Chromium, Playwright; stand-in Windows host, fake Google).

A newer version shows a card with an Update button. Without a click it is installed only after 30 seconds without
use, never while somebody types (also in a widget), a window is open or the sync failed.

Usage: python tests/update_idle_test.py [path to index.html]
"""
import json
import sys

from playwright.sync_api import sync_playwright

import security_test as base
import update_sync_test as upd

check = base.check
HOST = r"""
(() => {
  const real = Date.now.bind(Date); window.__skew = 0; Date.now = () => real() + window.__skew;
  window.__newVersion = '99.0.0'; window.__widgetIdle = 1e9; window.__downloads = 0;
  const wv = window.chrome.webview, old = wv.postMessage, ls = [], add = wv.addEventListener;
  wv.addEventListener = (t, f) => { ls.push(f); add(t, f); };
  wv.postMessage = (raw) => {
    const m = JSON.parse(raw);
    if (m.action === 'getIdleMs') return setTimeout(() => ls.forEach((f) => f({ data: { id: m.id, ok: true, data: { ms: window.__widgetIdle } } })), 0);
    if (m.action === 'downloadDesktopUpdate') window.__downloads++;
    old(raw);
  };
})();
"""
STATE = "() => ({ card: !!document.getElementById('bnUpdateCard'), text: (document.getElementById('bnUpdateCard') || {}).innerText || '', apply: window.__atApply || null, dl: window.__downloads, dialog: !!document.querySelector('#confirmModal.open'), bar: !!document.getElementById('bnUpdateProgressPill') })"
IDLE = "() => { window.__skew += 31000; }"
NAMES = ("idle", "typing", "widget", "modal", "button", "close", "back", "syncfail", "newest")


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pages = {}
        for n in NAMES:
            pg = b.new_context(viewport={"width": 1280, "height": 800}).new_page()
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script(base.HOST + upd.SETUP + HOST + ("window.__newVersion='0.0.1';" if n == "newest" else "") + f"window.__state={json.dumps(base.STATE)};window.__evilRows=[];")
            pg.goto(url)
            pages[n] = pg
        for pg in pages.values():
            pg.wait_for_function("() => window.BN_STORAGE && window.BN_CALENDAR && BN_STORAGE.getState() && document.getElementById('richFormatBar')", timeout=60000)
        pages["idle"].wait_for_timeout(4500)  # startup check: 3 s
        for pg in pages.values():
            pg.evaluate("() => { " + upd.NOTE + " window.__n = n.id; }")
        st = {n: pg.evaluate(STATE) for n, pg in pages.items()}
        first = [st[n] for n in NAMES if n != "newest"]
        check(all(s["card"] and "99.0.0" in s["text"] and not s["apply"] for s in first), f"a newer version shows the card and does not install at once {first[0]}")
        check(all(s["dl"] == 1 and not s["bar"] for s in first), "the file is fetched once, quietly")
        check(not st["newest"]["card"], "no card on the newest version")

        pages["widget"].evaluate("() => { window.__widgetIdle = 4000; }")
        pages["modal"].evaluate("() => document.querySelector('#confirmModal').classList.add('open')")
        pages["back"].evaluate("() => { window.__onWrite = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); }")
        pages["syncfail"].evaluate("() => { window.__failSync = true; BN_GOOGLE_SYNC.markLocalDirty(); }")
        pages["close"].locator(".buc-x").click()
        closed = not pages["close"].evaluate(STATE)["card"]
        pages["button"].locator(".buc-go").click()
        for n in ("idle", "widget", "modal", "back", "syncfail", "newest"):
            pages[n].evaluate(IDLE)
        pages["typing"].evaluate(IDLE)
        pages["typing"].keyboard.press("Shift")
        pages["idle"].wait_for_timeout(7000)
        st = {n: pg.evaluate(STATE) for n, pg in pages.items()}
        check(bool(st["idle"]["apply"]) and "first" in st["idle"]["apply"]["sheet"], "30 s without use: synced and installed by itself")
        check(not st["typing"]["apply"] and st["typing"]["card"], "a key press starts the 30 s again")
        check(not st["widget"]["apply"] and st["widget"]["card"], "typing in a desktop widget counts as use")
        check(not st["modal"]["apply"], "not while a window is open")
        check(bool(st["button"]["apply"]) and st["button"]["dl"] == 1, "the button installs right away, without a second download")
        check(not st["back"]["apply"] and st["back"]["card"] and not st["back"]["bar"], f"use during the sync stops it, the card comes back {st['back']}")
        check(not st["syncfail"]["apply"] and st["syncfail"]["card"] and not st["syncfail"]["dialog"] and not st["syncfail"]["bar"], f"failed sync by itself: nothing installed, no dialog {st['syncfail']}")
        check(closed and not st["close"]["card"] and not st["close"]["apply"], "x closes the card")
        pages["widget"].evaluate("() => { window.__widgetIdle = 60000; }")
        pages["widget"].evaluate(IDLE)
        pages["modal"].evaluate("() => { document.querySelector('#confirmModal').classList.remove('open'); }")
        pages["syncfail"].evaluate("() => { window.__failSync = false; window.__skew += 6 * 60000; }")
        pages["back"].evaluate(IDLE)
        pages["idle"].wait_for_timeout(7000)
        for n, what in (("widget", "the widget is idle too"), ("modal", "the window was closed"), ("syncfail", "the sync works again"), ("back", "it is idle again")):
            check(bool(pages[n].evaluate(STATE)["apply"]), f"installs by itself once {what}")
        check(not errors, f"no page errors {errors[:3]}")
        b.close()
    srv.shutdown()
    print(f"[update_idle_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()