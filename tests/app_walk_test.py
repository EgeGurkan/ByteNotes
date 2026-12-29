#!/usr/bin/env python3
"""
Byte Notes - walk through the whole app (Chromium, Playwright): every slash command, settings tab, menu, view and every
visible button in them, on a computer, a tablet and a phone screen. Looks for script errors, windows that do not fit the
screen, menus that stay stuck, and notes that change or vanish although nobody edited them.

Usage: python tests/app_walk_test.py [path to index.html|-] [desktop|tablet|phone] [en|tr]
"""
import sys

ONLY = sys.argv[2] if len(sys.argv) > 2 else ""
LANG = sys.argv[3] if len(sys.argv) > 3 else "en"
sys.argv = sys.argv[:2] if len(sys.argv) > 1 and sys.argv[1] != "-" else sys.argv[:1]

from playwright.sync_api import sync_playwright

import security_test as base

check = base.check
SCREENS = {"desktop": (1280, 800, False), "tablet": (820, 1180, True), "phone": (392, 800, True)}
CMDS = "emoji remind scheduledtasks grid code todo h1 h2 quote spoiler poll hr date time cmd ps1 bat run reg timeline calc weather search voicenote draw".split()
RICH = "<b>Bold</b> plain <i>italic</i><br><span style=\"font-size: 1.5em;\">big</span> <u>line</u><br>end"
SEED = r"""([rich, lang]) => {
  const S = BN_STORAGE, mk = (o) => S.createNote(Object.assign({ select: false, isLocalOnly: true, tags: ['Local'] }, o)).id;
  BN_STORAGE.getState().onboarded = true;
  const text = rich.replace(/<br>/g, '\n').replace(/<[^>]+>/g, '');
  const r = mk({ title: 'Canary rich', content: text }); S.updateNote(r, { richHtml: BN_RICH.sanitize(rich), richFor: BN_RICH.fingerprint(text) });
  const p = mk({ title: 'Canary plain', content: 'first line\nsecond line\nüç ğşı 123' });
  const w = mk({ title: 'Work note', content: 'work text\n- item\nhttps://example.com' });
  S.upsertCalendarItem({ title: 'Canary reminder', msg: 'm', start: new Date(Date.now() + 9e8).toISOString(), repeat: 'monthly', active: true });
  window.__ids = { r, p, w }; return S.persist(true);
}"""
CANARY = """() => { const g = (id) => BN_STORAGE.getNoteById(id), r = g(__ids.r), p = g(__ids.p);
  return { rich: r ? r.richHtml + '|' + r.content + '|' + !!r.deleted : 'GONE', plain: p ? p.content + '|' + p.title + '|' + !!p.deleted : 'GONE', cal: BN_STORAGE.getCalendarItems().filter((x) => /^Canary/.test(x.title)).map((x) => x.title + x.repeat).join() }; }"""
# Everything one can press inside `scope`; each gets a stable description so that it is pressed once
LIST = r"""(scope) => { const root = document.querySelector(scope); if (!root) return [];
  const skip = /delete|sil\b|empty|bo[sş]alt|reset|s[ıi]f[ıi]rla|sign|giri[sş]|oturum|google|export|d[ıi][sş]a|import|i[cç]e aktar|download|indir|share|payla[sş]|print|yazd[ıi]r|connect|ba[gğ]la|clear|temizle|purge|erase|uninstall|backup|yedek/i;
  const out = []; const seen = {};
  root.querySelectorAll('button, [role=button], [role=tab], [role=menuitem], .context-menu-item, input[type=checkbox], select, .settings-nav-btn, summary').forEach((e) => {
    const b = e.getBoundingClientRect(), cs = getComputedStyle(e); if (!b.width || !b.height || cs.visibility === 'hidden' || cs.pointerEvents === 'none' || e.disabled) return;
    const name = (e.id + ' ' + (e.title || e.getAttribute('aria-label') || '') + ' ' + (e.innerText || '').slice(0, 40)).replace(/\s+/g, ' ').trim();
    if (skip.test(name) || skip.test(e.id)) return;
    const key = e.tagName + '|' + e.id + '|' + e.className + '|' + (e.innerText || '').slice(0, 20); if (seen[key]) return; seen[key] = 1;
    out.push({ key, name });
  }); return out; }"""
PRESS = r"""([scope, key]) => { const root = document.querySelector(scope); if (!root) return 'closed';
  const e = Array.from(root.querySelectorAll('button, [role=button], [role=tab], [role=menuitem], .context-menu-item, input[type=checkbox], select, .settings-nav-btn, summary')).find((x) => x.tagName + '|' + x.id + '|' + x.className + '|' + (x.innerText || '').slice(0, 20) === key && x.getBoundingClientRect().width);
  if (!e) return 'gone';
  if (e.tagName === 'SELECT') { const o = e.selectedIndex; e.selectedIndex = (o + 1) % e.options.length; e.dispatchEvent(new Event('change', { bubbles: true })); return 'select'; }
  e.click(); return 'ok'; }"""
OPEN = r"""() => { const o = Array.from(document.querySelectorAll('.modal-backdrop.open .modal-dialog')).map((d) => { const r = d.getBoundingClientRect(); return { t: (d.querySelector('.modal-title') || d).innerText.slice(0, 30), bad: r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1, r: [r.left, r.top, r.right, r.bottom].map(Math.round) }; });
  return o; }"""
CLOSE = "() => { const atlas = document.querySelector('.bn-atlas-canvas'); if (atlas) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open')); document.querySelectorAll('.context-menu').forEach((m) => { m.classList.remove('open', 'visible'); }); }"


SIDEBAR = "() => { BN_STORAGE.getState().sidebarCollapsed = false; document.getElementById('appShell').classList.remove('sidebar-collapsed'); }"


def walk(p, name):
    w, h, touch = SCREENS[name]
    b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
    ctx = b.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, locale="tr-TR" if LANG == "tr" else "en-US")
    pg = ctx.new_page()
    errors, bad, where, pressed = [], [], ["start"], 0
    pg.on("pageerror", lambda e: errors.append(f"[{where[0]}] {e} {(e.stack or '').split(chr(10), 1)[-1][:260]}"))
    pg.on("console", lambda m: errors.append(f"[{where[0]}] console: {m.text[:200]}") if m.type == "error" and not any(x in m.text for x in ("Failed to load resource", "net::", "CORS", "fetch")) else None)
    pg.on("dialog", lambda d: d.dismiss())
    srv = base.serve()
    url = f"http://127.0.0.1:{srv.server_port}/"
    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith((url, "data:", "blob:")) else r.abort())
    pg.add_init_script("window.open = () => null; window.print = () => {}; HTMLInputElement.prototype.showPicker = function () {}; const _c = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file' || this.type === 'color') return; return _c.call(this); };")
    ready = "() => window.BN_STORAGE && window.BN_CALENDAR && BN_STORAGE.getState() && document.getElementById('richFormatBar')"
    pg.goto(url)
    pg.wait_for_function(ready, timeout=60000)
    pg.wait_for_timeout(900)
    pg.evaluate(SEED, [RICH, LANG])
    pg.evaluate("(l) => { BN_STORAGE.getState().settings.language = l; return BN_STORAGE.persist(true); }", LANG)
    pg.reload()
    pg.wait_for_function(ready, timeout=60000)
    pg.wait_for_timeout(900)
    ids = pg.evaluate("() => { const n = (t) => BN_STORAGE.getState().notes.find((x) => x.title === t).id; return window.__ids = { r: n('Canary rich'), p: n('Canary plain'), w: n('Work note') }; }")
    canary = pg.evaluate(CANARY)
    check(canary["rich"] != "GONE" and "<b>" in canary["rich"], f"{name}: notes are still there after a restart")

    def settle(what):
        for o in pg.evaluate(OPEN):
            if o["bad"]:
                bad.append((what, o))

    def note(which="w"):
        pg.evaluate(CLOSE)
        # a button pressed before may have folded the sidebar or closed its list
        pg.evaluate("() => { const s = document.getElementById('appShell'); if (BN_STORAGE.getState().sidebarCollapsed) { BN_STORAGE.getState().sidebarCollapsed = false; s.classList.remove('sidebar-collapsed'); } }")
        pg.evaluate("(id) => { document.querySelector('#btnSidebarView')?.click(); const e = document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`); if (e) e.click(); }", ids[which])
        pg.wait_for_timeout(60)

    # 1. slash commands, typed as a user does, in a plain and in a formatted note
    for kind in ("plain", "rich"):
        for c in CMDS:
            where[0] = f"/{c} in a {kind} note"
            pg.evaluate(CLOSE)
            nid = pg.evaluate("""([k]) => { const S = BN_STORAGE, n = S.createNote({ title: 'cmd', content: 'line one', select: false, isLocalOnly: true, tags: ['Local'] });
              if (k === 'rich') S.updateNote(n.id, { richHtml: BN_RICH.sanitize('<b>line</b> one'), richFor: BN_RICH.fingerprint('line one') });
              document.querySelector('#btnSidebarView')?.click(); document.querySelector(`#sidebarNotesList [data-note-id="${n.id}"]`)?.click(); return n.id; }""", [kind])
            shown = False
            for _ in range(40):
                shown = pg.evaluate("([id, k]) => BN_STORAGE.getState().activeNoteId === id && BN_RICH.isActive() === (k === 'rich') && document.getElementById('noteContentInput').value === 'line one'", [nid, kind])
                if shown:
                    break
                pg.wait_for_timeout(50)
            if not shown:
                bad.append((where[0], "the new note did not open: " + str(pg.evaluate("(id) => [BN_STORAGE.getState().activeNoteId === id, BN_RICH.isActive(), document.getElementById('noteContentInput').value.slice(0, 40), document.querySelectorAll('.modal-backdrop.open').length]", nid))))
                continue
            pg.wait_for_timeout(60)
            on = pg.evaluate("""() => { const r = BN_RICH.isActive() ? BN_RICH.element : document.getElementById('noteContentInput'); if (BN_RICH.isActive()) BN_RICH.focusEnd(); else { r.focus(); r.setSelectionRange(r.value.length, r.value.length); } return document.activeElement === r; }""")
            if not on:
                bad.append((where[0], "the note cannot be written in"))
                continue
            pg.keyboard.press("Enter")
            pg.keyboard.type("/" + c)
            for _ in range(12):
                pg.wait_for_timeout(50)
                menu = pg.evaluate("() => { const m = document.querySelector('.slash-menu.visible, #slashMenu.visible'); if (!m) return null; const r = m.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; }")
                if menu:
                    break
            if not menu or menu[0] < -1 or menu[1] > menu[2] + 1:
                bad.append((where[0], f"menu {menu}"))
            pg.keyboard.press("Enter")
            pg.wait_for_timeout(160)
            settle(where[0])
            txt = pg.evaluate("(id) => (BN_STORAGE.getNoteById(id) || {}).content || ''", nid)
            if not txt.startswith("line one"):
                bad.append((where[0], "the text before it changed: " + txt[:60]))
            pg.keyboard.press("Escape")
            pg.evaluate("(id) => { document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open')); BN_STORAGE.permanentlyDeleteNote ? BN_STORAGE.permanentlyDeleteNote(id) : BN_STORAGE.deleteNote && BN_STORAGE.deleteNote(id); }", nid)

    # 2. every window and view, and every harmless button in it
    def scene(title, open_js, scope, limit=60):
        nonlocal pressed
        where[0] = title
        note()
        pg.evaluate(open_js)
        pg.wait_for_timeout(350)
        settle(title)
        items = pg.evaluate(LIST, scope)
        if not items and title != 'settings data':  # (that tab only has buttons that export, import or delete)
            bad.append((title, "did not open"))
        for it in items[:limit]:
            where[0] = f"{title} > {it['name'][:50]}"
            if pg.evaluate("(s) => { const e = document.querySelector(s); return !e || !e.getBoundingClientRect().width; }", scope):
                note()
                pg.evaluate(open_js)
                pg.wait_for_timeout(200)
            if pg.evaluate(PRESS, [scope, it["key"]]) in ("ok", "select"):
                pressed += 1
            pg.wait_for_timeout(70)
            settle(where[0])
            if "modal" not in scope.lower():
                pg.evaluate(CLOSE)

    note()
    tabs = pg.evaluate("() => { document.querySelector('#btnSettings, #btnOpenSettings, [data-act=settings]')?.click(); return Array.from(document.querySelectorAll('[data-stab]')).map((x) => x.getAttribute('data-stab')); }")
    pg.evaluate(CLOSE)
    opener = pg.evaluate("() => (document.querySelector('#btnSettings, #btnOpenSettings, [data-act=settings]') || {}).id || ''")
    if not tabs:
        bad.append(("settings", "did not open"))
    for tb in tabs:
        scene(f"settings {tb}", f"() => {{ document.getElementById('{opener}').click(); setTimeout(() => document.querySelector('[data-stab=\"{tb}\"]').click(), 60); }}", "#settingsTabBody", 80)
    scene("note", "() => {}", "#canvasPane", 50)
    scene("sidebar", SIDEBAR, "#sidebar", 50)
    scene("calendar", "() => { document.querySelector('#btnOpenCalendar, #btnToggleCalendarSection')?.click(); BN_STORAGE.openCalendar(); BN_CALENDAR.render(); document.getElementById('calendarView').classList.add('active'); }", "#calendarView", 40)
    scene("reminder editor", "() => { BN_CALENDAR.openEditor(null); }", "#confirmModal", 40)

    # 3. right-click menu of a note, each entry on its own
    where[0] = "note menu"
    note()
    menu_js = "(id) => { const e = document.querySelector(`#sidebarNotesList [data-note-id=\"${id}\"]`); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.max(10, r.left + 20), clientY: Math.max(60, Math.min(r.top + 5, innerHeight - 40)) })); }"
    pg.evaluate(SIDEBAR)
    pg.wait_for_timeout(350)
    if touch:
        pg.evaluate(menu_js, ids["w"])
    else:
        pg.click(f'#sidebarNotesList [data-note-id="{ids["w"]}"]', button="right")
    pg.wait_for_timeout(400)
    fit = pg.evaluate("() => Array.from(document.querySelectorAll('#contextMenu, .context-menu')).filter((m) => m.getBoundingClientRect().height > 30 && getComputedStyle(m).visibility !== 'hidden').map((m) => { const r = m.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight].map(Math.round); })")
    if not fit or any(f[0] < -1 or f[1] < -1 or f[2] > f[4] + 1 or f[3] > f[5] + 1 for f in fit):
        bad.append(("note menu", fit))
    pg.evaluate(CLOSE)

    # 4. search, undo, and the untouched notes
    where[0] = "search"
    note("p")
    pg.evaluate("() => { const i = document.getElementById('sidebarSearchInput'); i.value = 'second'; i.dispatchEvent(new Event('input', { bubbles: true })); }")
    pg.wait_for_timeout(400)
    found = pg.evaluate("() => document.querySelectorAll('#sidebarNotesList [data-note-id]').length")
    pg.evaluate("() => { const i = document.getElementById('sidebarSearchInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }")
    check(found >= 1, f"{name}: search finds a note")
    pg.evaluate("(i) => { window.__ids = i; }", ids)
    after = pg.evaluate(CANARY)
    check(after == canary, f"{name}: notes nobody edited are unchanged {'' if after == canary else (canary, after)}")
    pg.evaluate("() => BN_STORAGE.persist(true)")
    pg.reload()
    pg.wait_for_function(ready, timeout=60000)
    pg.wait_for_timeout(700)
    pg.evaluate("(i) => { window.__ids = i; }", ids)
    check(pg.evaluate(CANARY) == canary, f"{name}: and after another restart")
    uniq = list(dict.fromkeys(errors))
    check(not uniq, f"{name}: no script errors ({len(CMDS) * 2} commands, {pressed} buttons) {uniq[:8]}")
    check(not bad, f"{name}: everything opens and fits the screen {bad[:10]}")
    b.close()
    srv.shutdown()


with sync_playwright() as pw:
    for screen in SCREENS:
        if not ONLY or ONLY == screen:
            walk(pw, screen)
print(f"[app_walk_test] {'FAILED: ' + str(len(base.failures)) if base.failures else 'ALL PASSED'}")
sys.exit(1 if base.failures else 0)