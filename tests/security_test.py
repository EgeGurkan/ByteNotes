#!/usr/bin/env python3
"""
Byte Notes - attack simulation in a real browser engine (Chromium, Playwright).

The built index.html runs as the Windows app does (a stand-in for the WebView2 host records every
request the page makes to Windows). A hostile person shares a note whose every field carries an
attack string; the victim joins it and opens each view.

  1. No attack string becomes an element of the page (checked without help from the page's CSP).
  2. No attack script runs, and nothing asks Windows to run a command.
  3. The CSP blocks a script even when markup does reach the page.
  4. A link in a note never makes the app contact the home / company network by itself.
  5. Hostile ids (also "bn_calendar", "__proto__") are never taken over from a shared note.

Usage: python tests/security_test.py [path to index.html]     (needs: pip install playwright)
"""
import http.server
import json
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
HTML = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "index.html"
SHEET = "sheetEvil0000abcdefghijklmnopqrstuv"
CMD = json.dumps({"id": "x", "action": "runCommand", "payload": {"kind": "cmd", "command": "calc"}})
ATTACK = ("\"'><img data-pwn src=x onerror='window.__pwn=1;chrome.webview.postMessage("
          + json.dumps(CMD).replace("'", "&#39;").replace('"', "&quot;") + ")'>")

HOST = r"""
(() => {
  const listeners = []; window.__host = []; window.__pwn = 0;
  const reply = (id, data) => setTimeout(() => listeners.forEach((f) => f({ data: { id, ok: true, data } })), 0);
  const google = (p) => {
    const u = p.url;
    if (u.includes('/oauth2/v3/userinfo')) return { email: 'victim@example.com', name: 'Victim' };
    if (u.includes('/values/Notes')) return p.method === 'GET' && u.includes('sheetEvil') ? { values: window.__evilRows } : {};
    return {};
  };
  window.__emit = (event, data) => listeners.forEach((f) => f({ data: { event, data } })); // a message of the Windows app
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    addEventListener: (t, f) => listeners.push(f),
    postMessage: (raw) => {
      const m = JSON.parse(raw); window.__host.push(m);
      if (m.action === 'loadState') return reply(m.id, { json: JSON.stringify(window.__state) });
      if (m.action === 'httpFetch') {
        const g = /googleapis\.com/.test(m.payload.url);
        return reply(m.id, { status: 200, ok: true, body: g ? JSON.stringify(google(m.payload)) : '<title>ok</title>' });
      }
      if (m.action === 'saveState') window.__saved = m.payload.json;
      reply(m.id, { ok: true });
    },
    postMessageWithAdditionalObjects: () => {}
  };
})();
"""

failures = []


def check(ok, name):
    print(("PASS  " if ok else "FAIL  ") + name, flush=True)
    if not ok:
        failures.append(name)


def evil_rows(note_id):
    a = ATTACK
    media = [{"id": a, "name": a, "mimeType": a, "x": 1, "y": 1, "width": 90, "height": 90, "dataUrl": "https://tracker.example/p.png"}]
    atts = [{"id": a, "name": a, "mimeType": a, "size": 1, "dataUrl": "javascript:window.__pwn=1"}]
    now = "2030-01-01T00:00:00.000Z"
    content = "\n".join([
        a, "https://evil.example/" + a, "http://192.168.1.1/reboot?now=1", "http://localhost:8080/x", "http://[::1]/y",
        "/link http://10.0.0.5/admin", "/todo " + json.dumps([{"t": a, "d": False}]), "/cmd " + a, "/code " + a,
        "/poll " + json.dumps({"q": a, "o": [a, a], "v": {a: [0]}, "by": a}), "[" + a + "](javascript:window.__pwn=1)",
    ])
    grid = {"activeSheet": 0, "sheets": [{"name": a, "rows": [[a, "=" + a]], "colWidths": {"0": a}, "rowHeights": {"0": a}}]}
    fp = "0.0"
    versions = {"id": note_id, "v": [{"at": "2029-01-01T00:00:00.000Z", "t": a, "c": a, "g": grid, "h": a, "hf": fp, "m": media, "a": atts}]}
    meta = {"id": note_id, "c": a, "en": a, "lr": a, "ts": a, "lc": a, "g": grid, "pa": a}
    row = [note_id, a, content, "Personal", a, a, a, a, "true", a, a, now, now, "false", json.dumps([a, "x"]),
           json.dumps(media), "false", a, json.dumps(atts), a, json.dumps({"id": note_id, "h": fp, "html": a}),
           json.dumps(meta), json.dumps(versions), json.dumps({"id": note_id, "opacity": 1, "mimeType": a, "sheetKey": a, "driveFileId": a})]
    header = ["id"] + [""] * 20 + ["meta_json", "versions_json", "custom_bg_json"]
    return [header, row]


def serve():
    page = HTML.read_bytes()

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path.split("?")[0] in ("/", "/index.html")
            self.send_response(200 if ok else 404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.end_headers()
            if ok:
                self.wfile.write(page)

        def log_message(self, *_):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


STATE = {"mode": "sync", "onboarded": True, "notes": [], "settings": {"language": "en", "wordWrapDefaultV2": True},
         "google": {"accessToken": "t", "tokenExpiry": 4102444800000, "email": "victim@example.com", "clientId": "a.apps.googleusercontent.com",
                    "shareScopeGranted": True, "spreadsheetId": "personalSheet0000abcdefghij", "folderId": "f"}}

INJECTED = "() => document.querySelectorAll('[data-pwn]').length"


def open_page(browser, base, note_id, bypass_csp):
    ctx = browser.new_context(bypass_csp=bypass_csp, viewport={"width": 1280, "height": 800})
    outside = []
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base) or r.request.url.startswith(("data:", "blob:"))
              else (outside.append(r.request.url), r.abort())[1])
    page = ctx.new_page()
    page.add_init_script(HOST + f"window.__state={json.dumps(STATE)};window.__evilRows={json.dumps(evil_rows(note_id))};")
    page.goto(base)
    page.wait_for_timeout(1200)
    return ctx, page, outside


def run_note(browser, base, note_id, label):
    # CSP switched off here on purpose: the escaping has to hold on its own
    ctx, page, outside = open_page(browser, base, note_id, True)
    joined = page.evaluate(f"async () => {{ const r = await BN_GOOGLE_SYNC.joinSharedNote('{SHEET}'); await BN_GOOGLE_SYNC.syncSharedNotes(); BN_STORAGE.selectNote(r.note.id); return r.note.id; }}")
    seen = 0

    def look(view, js, wait=350):
        nonlocal seen
        try:
            page.evaluate(js)
        except Exception as e:  # a view that cannot open is reported, it does not hide a finding
            print(f"      ({label}/{view}: {str(e).splitlines()[0][:140]})")
            failures.append(f"{label}: view '{view}' could not be opened")
        page.wait_for_timeout(wait)
        n = page.evaluate(INJECTED)
        seen += n
        where = page.evaluate("() => Array.from(document.querySelectorAll('[data-pwn]')).slice(0, 4).map((e) => { const o = []; let x = e.parentElement; while (x && o.length < 3) { o.push(x.id ? '#' + x.id : '.' + x.className); x = x.parentElement; } return o.join(' < '); })")
        check(n == 0, f"{label}: {view}: no injected element" + (f"  {where}" if where else ""))

    sel = "() => { const s = BN_STORAGE.getState(); const b = document.querySelector('#btnSidebarView'); b.click(); }"
    look("sidebar", sel)
    look("sidebar other view", sel)
    row = "Array.from(document.querySelectorAll('#sidebarNotesList .note-item')).find((e) => e.dataset.noteId === " + json.dumps(joined) + ")"
    look("note open", f"() => {row}.click()", 900)
    look("context menu", f"() => {row}.dispatchEvent(new MouseEvent('contextmenu', {{bubbles:true,cancelable:true,clientX:80,clientY:300}}))")
    look("version history", "() => { const b = document.querySelector('[data-cact=\"ver\"]'); if (!b) throw new Error('no versions entry'); b.click(); }")
    look("restored version", "() => { const n = BN_STORAGE.getNoteById(" + json.dumps(joined) + "); const v = (n.versions || [])[0]; if (!v) throw new Error('no version'); BN_STORAGE.restoreNoteVersion(n.id, v.at, 'overwrite');"
         "document.querySelector('#btnCloseVer') && document.querySelector('#btnCloseVer').click(); " + row + ".click(); }", 900)
    look("photo and file list", "() => { const n = BN_STORAGE.getActiveNote(); BN_EDITOR.renderMedia(n); }")
    look("narrow sidebar", "() => { document.querySelector('#sidebar').classList.add('tabs-mode'); document.querySelector('#btnSidebarView').click(); }")
    look("search", "() => { document.querySelector('#sidebar').classList.remove('tabs-mode'); const i = document.querySelector('#searchInput, #sidebarSearch, input[type=search]'); if (i) { i.value = 'img'; i.dispatchEvent(new Event('input', {bubbles:true})); } }", 700)
    host = page.evaluate("() => window.__host")
    check(page.evaluate("() => window.__pwn") == 0, f"{label}: no attack script ran")
    check(not [m for m in host if m["action"] in ("runCommand", "runLocalScript", "saveLocalFile", "writeTextFile")], f"{label}: Windows was not asked to run or write anything")
    check(not [u for u in outside if "tracker.example" in u], f"{label}: hidden tracking picture not loaded")
    check(joined != "bn_calendar" and joined != "__proto__" and "<" not in joined, f"{label}: hostile id not taken over")
    ctx.close()


def run_links(browser, base):
    ctx, page, outside = open_page(browser, base, "links", False)
    links = ["https://public.example/page", "http://192.168.1.1/reboot?now=1", "http://10.0.0.5/admin", "http://127.0.0.1:8080/x",
             "http://localhost:9090/y", "http://2130706433/z", "http://[::1]/v6", "http://[fd00::1]/v6", "http://router.local/", "http://printer/"]
    page.evaluate("(c) => { const n = BN_STORAGE.createNote({ title: 'links', content: c, select: false }); document.querySelector('#btnSidebarView').click(); document.querySelector(`#sidebarNotesList [data-note-id=\"${n.id}\"]`)?.click(); BN_EDITOR.refreshCommandButtons(); }",
                  "\n".join(u for u in links) + "\n")
    page.wait_for_timeout(1200)
    reqs = [m["payload"] for m in page.evaluate("() => window.__host") if m["action"] == "httpFetch"]
    asked = [q["url"] for q in reqs] + outside
    check(any("public.example" in u for u in asked), "links: a public link still gets its preview")
    bad = [u for u in asked if any(x in u for x in ("192.168.", "10.0.0.", "127.0.0.1:8080", "localhost:9090", "2130706433", "127.0.0.1/z", "[::1]", "[fd00", "router.local", "printer"))]
    check(not bad, "links: home / company network not contacted" + (f"  {bad}" if bad else ""))
    check(all(q.get("publicOnly") for q in reqs if "public.example" in q["url"]), "links: preview requests ask the host for public addresses only")
    ctx.close()


def run_files(browser, base):
    """Hostile tables and documents may not freeze or fill the app; commands in shared notes still run on a click"""
    ctx, page, _ = open_page(browser, base, "files", False)
    page.set_default_timeout(20000)

    def ask(js, arg=None):
        try:
            return page.evaluate(js, arg)
        except Exception as e:
            return "stuck: " + str(e).splitlines()[0][:100]

    n = 40
    chain = [[f"=A{i + 2}+A{i + 2}"] for i in range(n)] + [["1"]]
    check(ask("(r) => BN_OFFICE.evalCellDisplay(r[0][0], r)", chain) == str(2 ** n), "files: doubling formula chain is worked out at once")
    calc = [["2", "3", "=A1*B1", "=SUM(A1:C1)", "=E1", "=G1+1", "=F1+1", "=AVG(A1:B1)", "=1/0", "=A9"]]
    got = ask("(r) => r[0].map((c) => BN_OFFICE.evalCellDisplay(c, r))", calc)
    check(got[:4] == ["2", "3", "6", "11"] and got[7:] == ["2.5", "#ERR", "0"], f"files: ordinary formulas unchanged {got}")
    bomb = ask("""async () => {
      const chunk = new Uint8Array(1 << 20), parts = [];
      const cs = new CompressionStream('deflate-raw'), w = cs.writable.getWriter(), out = new Response(cs.readable).arrayBuffer();
      for (let i = 0; i < 400; i++) await w.write(chunk);
      await w.close();
      const data = new Uint8Array(await out), name = new TextEncoder().encode('word/document.xml');
      const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, 8, true); lh.setUint32(18, data.length, true); lh.setUint16(26, name.length, true);
      const cd = new DataView(new ArrayBuffer(46)); cd.setUint32(0, 0x02014b50, true); cd.setUint16(10, 8, true); cd.setUint32(20, data.length, true); cd.setUint16(28, name.length, true);
      const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(10, 1, true); e.setUint32(16, 30 + name.length + data.length, true);
      const zip = await new Blob([lh, name, data, cd, name, e]).arrayBuffer();
      try { await BN_OFFICE.parseDocxBuffer(zip, 'bomb.docx'); return 'opened ' + zip.byteLength; } catch (err) { return String(err.message); }
    }""")
    check("too large" in str(bomb), f"files: a document that unpacks to 400 MB is refused ({bomb})")

    # A command in a shared note is a feature: a click asks, then runs it; without a click nothing runs
    page.evaluate("""() => { const n = BN_STORAGE.createNote({ title: 'cmd', content: '/cmd echo hello\\n', isLocalOnly: true, tags: ['Shared'], select: false });
      n.share = { sheetId: 'sheetCmd0000abcdefghijklmnopqrstuv', role: 'guest' }; document.querySelector('#btnSidebarView').click();
      document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`).click(); }""".replace("\\\\n", "\\n"))
    page.wait_for_timeout(900)
    ran = "() => window.__host.filter((m) => m.action === 'runCommand').map((m) => m.payload.command)"
    check(page.evaluate(ran) == [], "commands: nothing runs before a click")
    page.locator(".cmd-run-btn, [data-cmd-run], .note-cmd-btn").first.click()
    page.wait_for_timeout(300)
    page.locator("#btnCmdRun").click()
    page.wait_for_timeout(300)
    check(page.evaluate(ran) == ["echo hello"], f"commands: a clicked command of a shared note runs {page.evaluate(ran)}")
    ctx.close()


def run_csp(b, base):
    # The second wall: markup that does get in must not run
    ctx, page, _ = open_page(b, base, "ok-id", False)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    check(page.evaluate("() => !!(window.BN_STORAGE && BN_STORAGE.getState())"), "CSP: the app itself starts")
    page.evaluate("(a) => { const d = document.createElement('div'); d.innerHTML = a; document.body.appendChild(d); }", ATTACK)
    page.evaluate("() => { const s = document.createElement('script'); s.textContent = 'window.__pwn = 2'; document.body.appendChild(s);"
                  "const e = document.createElement('script'); e.src = 'https://evil.example/x.js'; document.body.appendChild(e);"
                  "const f = document.createElement('iframe'); f.srcdoc = '<script>parent.__pwn = 3</' + 'script>'; document.body.appendChild(f);"
                  "const a = document.createElement('a'); a.href = 'javascript:window.__pwn=4'; document.body.appendChild(a); a.click(); }")
    page.wait_for_timeout(700)
    check(page.evaluate("() => window.__pwn") == 0, "CSP: injected script does not run")
    # from a timer: code started by the test tool itself is exempt from the policy
    ev = page.evaluate("() => new Promise((ok) => setTimeout(() => { try { ok((0, eval)('1+1')); } catch (_) { ok('blocked'); } }, 0))")
    check(ev == "blocked", "CSP: eval is off")
    ctx.close()


def main():
    srv = serve()
    base = f"http://127.0.0.1:{srv.server_port}/"
    parts = [lambda b: run_note(b, base, ATTACK, "attack id"), lambda b: run_note(b, base, "bn_calendar", "calendar id"),
             lambda b: run_note(b, base, "__proto__", "prototype id"), lambda b: run_links(b, base), lambda b: run_files(b, base), lambda b: run_csp(b, base)]

    def one(part):
        with sync_playwright() as p:
            b = p.chromium.launch()
            try:
                part(b)
            finally:
                b.close()

    with ThreadPoolExecutor(len(parts)) as pool:
        for f in [pool.submit(one, x) for x in parts]:
            try:
                f.result()
            except Exception as e:
                check(False, "test part stopped: " + str(e).splitlines()[0][:200])
    srv.shutdown()
    print(f"\n{'ALL SECURITY CHECKS PASSED' if not failures else str(len(failures)) + ' FAILED'}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
