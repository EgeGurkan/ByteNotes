#!/usr/bin/env python3
"""
Byte Notes - an update saves and syncs first (Chromium, Playwright; stand-in Windows host, fake Google).

The last typed characters of a widget and of a locked note, and text typed while the sync runs, must be
in the cloud before the app asks Windows to install the update. A failed sync must stop the installation.

Usage: python tests/update_sync_test.py [path to index.html]
"""
import json
import sys

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
SETUP = r"""
(() => {
  window.__order = []; window.__sheet = ''; window.__failSync = false; window.__onWrite = null; window.__widget = null;
  const wv = window.chrome.webview, old = wv.postMessage, ls = [], add = wv.addEventListener;
  wv.addEventListener = (t, f) => { ls.push(f); add(t, f); };
  const reply = (id, ok, data, ms) => setTimeout(() => ls.forEach((f) => f({ data: { id, ok, data, error: ok ? null : 'x' } })), ms || 0);
  wv.postMessage = (raw) => {
    const m = JSON.parse(raw), u = (m.payload && m.payload.url) || '';
    if (m.action === 'widgetFlushEdits' && window.__widget) { const w = window.__widget; window.__widget = null; ls.forEach((f) => f({ data: { event: 'widgetEditNote', data: w } })); }
    if (m.action === 'getUpdateInfo') return reply(m.id, true, { assetName: 'ByteNotes.exe', isSelfContained: false });
    if (m.action === 'downloadDesktopUpdate') return reply(m.id, true, { ok: true, path: 'C:/x.update.tmp' });
    if (m.action === 'applyDesktopUpdate') { window.__order.push('apply'); window.__atApply = { sheet: window.__sheet, saved: window.__saved || '', locked: null }; if (window.__locked) { const c = BN_STORAGE.getNoteById(window.__locked).content; window.__atApply.locked = [BN_NOTELOCK.isDirty(window.__locked), BN_NOTELOCK.isEnvelope(c), window.__sheet.includes(JSON.stringify(c).slice(1, -1))]; } return reply(m.id, true, { ok: true }); }
    if (m.action === 'httpFetch') {
      if (/version\.json/.test(u)) return reply(m.id, true, { status: 200, ok: true, body: '{"version":"' + (window.__newVersion || '0.0.1') + '"}' });
      if (/releases\.atom|api\.github/.test(u)) return reply(m.id, true, { status: 404, ok: false, body: '' });
      if (/googleapis/.test(u)) {
        if (window.__failSync) return reply(m.id, true, { status: 500, ok: false, body: '{"error":{"code":500,"message":"boom"}}' });
        if (m.payload.method && m.payload.method !== 'GET' && /values/.test(u)) {
          window.__order.push('write'); window.__sheet += String(m.payload.body || '');
          if (window.__onWrite) { const f = window.__onWrite; window.__onWrite = null; f(); }
        }
      }
    }
    old(raw);
  };
})();
"""


def run(browser, url, prepare, fail=False):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(base.HOST + SETUP + f"window.__state={json.dumps(base.STATE)};window.__evilRows=[];")
    page.goto(url)
    page.wait_for_timeout(4200)  # the startup check (3 s) finds no newer version
    page.evaluate(prepare)
    page.evaluate("(f) => { window.__failSync = f; window.__newVersion = '99.0.0'; window.BN_CHECK_UPDATE(); }", fail)
    try:
        page.wait_for_function("() => window.__atApply || document.querySelector('#confirmModal.open')", timeout=20000)
    except Exception:
        pass
    got = page.evaluate("() => ({ apply: window.__atApply || null, order: window.__order, dialog: !!document.querySelector('#confirmModal.open') })")
    ctx.close()
    return got, errors


NOTE = "const n = BN_STORAGE.createNote({ title: 'w', content: 'first', select: true }); n.isLocalOnly = false; n.tags = [];"


def main():
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    with sync_playwright() as p:
        b = p.chromium.launch()
        got, err = run(b, url, "() => { " + NOTE + " }")
        check(bool(got["apply"]) and "first" in got["apply"]["sheet"], "update: notes are in the cloud before the installation")

        got, err2 = run(b, url, "() => { " + NOTE + " window.__widget = { noteId: n.id, widgetId: 'w1', content: 'WIDGETLAST', runs: [], styles: [], baseText: 'first' }; }")
        check(bool(got["apply"]) and "WIDGETLAST" in got["apply"]["sheet"], "update: the last typing of a widget is synced")

        got, err3 = run(b, url, "() => { " + NOTE + " window.__onWrite = () => { BN_STORAGE.updateNote(n.id, { content: 'TYPEDMEANWHILE' }); BN_GOOGLE_SYNC.markLocalDirty(); }; }")
        check(bool(got["apply"]) and "TYPEDMEANWHILE" in got["apply"]["sheet"], "update: text typed while the sync runs is synced too")

        got, err5 = run(b, url, "async () => { " + NOTE + """ const L = BN_NOTELOCK, env = await L.lock(n.id, 'pass1234', { c: 'first', h: null, f: '' });
          BN_STORAGE.updateNote(n.id, { content: env, richHtml: null, richFor: '' }, { ignoreProtect: true }); L.markSealed(n.id, env); window.__locked = n.id;
          window.__emit('widgetEditNote', { noteId: n.id, widgetId: 'w1', content: 'LOCKEDLAST', runs: [], styles: [], baseText: 'first' }); }""")
        check(bool(got["apply"]) and got["apply"]["locked"] == [False, True, True], f"update: the last typing of a locked note is encrypted and synced {got['apply'] and got['apply']['locked']}")

        got, err4 = run(b, url, "() => { " + NOTE + " }", True)
        check(got["apply"] is None and got["dialog"], "update: a failed sync asks first and installs nothing")
        check(not (err + err2 + err3 + err4 + err5), f"no page errors {err + err2 + err3 + err4 + err5}")
        b.close()
    srv.shutdown()
    print(f"[update_sync_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
    sys.exit(1 if base.failures else 0)


if __name__ == "__main__":
    main()
