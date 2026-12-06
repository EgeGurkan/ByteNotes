#!/usr/bin/env python3
"""
Byte Notes v2.1 — Automated Verification Suite
"""
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent


def assert_true(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


def extract_i18n_keys(js_text: str, lang: str) -> set[str]:
    m = re.search(rf"\b{lang}:\s*\{{(.*?)\n\s*\}}", js_text, re.DOTALL)
    assert_true(m is not None, f"Could not find i18n block for '{lang}'")
    block = m.group(1)
    return set(re.findall(r"(?:^|[,{\n])\s*([a-zA-Z0-9_]+)\s*:\s*(?:'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\")", block))


def run_tests() -> None:
    res = subprocess.run([sys.executable, str(ROOT / "scripts" / "build.py")], capture_output=True, text=True)
    assert_true(res.returncode == 0, f"build.py failed: {res.stderr}")

    root_html = ROOT / "index.html"
    desktop_html = ROOT / "desktop" / "Assets" / "index.html"
    android_html = ROOT / "android" / "app" / "src" / "main" / "assets" / "index.html"
    for p in (root_html, desktop_html, android_html):
        assert_true(p.exists(), f"Missing built artifact: {p}")

    html = root_html.read_text(encoding="utf-8")
    assert_true(html == desktop_html.read_text(encoding="utf-8"), "desktop/Assets/index.html out of sync")
    assert_true(html == android_html.read_text(encoding="utf-8"), "android assets/index.html out of sync")
    assert_true("<!-- INLINE_CSS -->" not in html and "<!-- INLINE_JS -->" not in html and "<!-- INLINE_FAVICON -->" not in html, "Unreplaced template markers")
    assert_true("<script src=" not in html and '<link rel="stylesheet"' not in html, "External script/css links found")
    assert_true('rel="icon" type="image/png" href="data:image/png;base64,' in html, "Missing embedded Simge.png favicon")

    # Confirm v2.1 + v3.1 removals are strictly gone
    for removed in ['id="commandModal"', 'id="byteBadge"', 'id="hexGutter"', 'id="btnNoteSnapshot"', 'id="btnTestSyncErr"', 'id="btnSendCopyMd"', 'id="btnSendReveal"']:
        assert_true(removed not in html, f"Removed UI element still present: {removed}")

    # Confirm v2.1 + Web/GitHub Pages + v3.1 + v3.2 + v3.3 features present in compiled HTML
    for required in [
        'id="sidebarResizer"',
        'id="btnNoteArchive"',
        'id="btnNoteIo"',
        'id="btnInsertPhoto"',
        'id="btnAttachFile"',
        'id="btnPopout"',
        'id="noteTagBar"',
        'id="noteAttachmentsBar"',
        'id="noteRemindersBar"',
        'id="lineNumberGutter"',
        'id="noteMediaLayer"',
        'id="contextMenu"',
        'id="webCookieBanner"',
        'id="btnWebCookieSignIn"',
        'id="compareView"',
        'BN_COMPARE',
        'settings-fixed',
        "font-family: 'Aptos'",
        "font-family: 'Caveat'",
        "bgStyle: 'acrylic'",
        'highlightCodeHtml',
        '/hatirlat',
        'drag-side-left',
        'cmpUnsavedTitle',
        'btnResetAllData',
        'setDesktopBehaviors',
        'btnMobileActionsToggle',
        'btnSidebarCloseMobile',
        'mobileSidebarScrim',
        'shouldUseNativeCaret',
        'mediaSendBack',
        'bytenotes_web_cookie_dismissed',
        'SESSION_SYNC_CACHE_KEY',
        'Ücretli Workspace API Gerektirir',
        'Requires Paid Workspace API',
        'ioExportXml',
        'id="canvasDates"',
        'id="noteStylePopover"',
        'id="noteGridSection"',
        'id="btnNoteGrid"',
        'BN_OFFICE',
        'BN_BACKGROUNDS',
        'sidebar-peek',
        '--note-text-color',
        'customBgDataUrl',
        'noteCreatedLabel',
        'noteModifiedLabel',
        'BN_ICONS',
        'id="printSheet"',
        'id="iconPickerPopover"',
        'id="emojiPickerPopover"',
        'id="btnInsertEmoji"',
        'dates-compact',
        'ctxPrint',
        'slashEmoji',
        'startGoogleOAuthAndroid',
        'getCanonicalWebRedirectUri',
        'consumeWebOAuthHashCallback',
    ]:
        assert_true(required in html, f"Missing UI element/feature: {required}")
    assert_true("https://fonts.googleapis.com" not in html and "https://fonts.gstatic.com" not in html, "External font CDN links must not exist in standalone index.html")
    assert_true("if (!expected) return false;" in (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8"), "Strict validateOAuthState check missing")

    # i18n EN/TR key parity
    i18n_js = (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8")
    en_keys = extract_i18n_keys(i18n_js, "en")
    tr_keys = extract_i18n_keys(i18n_js, "tr")
    assert_true(en_keys == tr_keys, f"i18n mismatch: TR-only={sorted(tr_keys - en_keys)} EN-only={sorted(en_keys - tr_keys)}")
    assert_true(len(en_keys) >= 150, f"Expected >= 150 i18n keys, found {len(en_keys)}")

    # 7-service parsers & plugins
    parsers_js = (ROOT / "web" / "js" / "parsers.js").read_text(encoding="utf-8")
    for fn in ["parseGoogleKeep", "parseOneNote", "parseAppleNotes", "parseNotion", "parseObsidian", "parseJoplinJexBuffer", "parseEvernoteEnex"]:
        assert_true(fn in parsers_js, f"Missing parser: {fn}")
    plugins_js = (ROOT / "web" / "js" / "plugins.js").read_text(encoding="utf-8")
    for pid in ["google_keep", "onenote", "apple_notes", "notion", "obsidian", "joplin", "evernote"]:
        assert_true(f"id: '{pid}'" in plugins_js, f"Missing plugin: {pid}")

    # Google Drive Media + Attachments + External empty-content rule + pendingRemoteDeletes + userinfo
    gsync_js = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    assert_true("isExternal ? '' : (note.content || '')" in gsync_js, "External service empty-content rule missing")
    assert_true("Notes!A1:T" in gsync_js and "ensureMediaFolder" in gsync_js and "ensureAttachmentsFolder" in gsync_js and "pendingRemoteDeletes" in gsync_js, "Google Drive Media/Attachments / v3.1 Sync contract missing")
    assert_true("oauth2/v3/userinfo" in gsync_js and "openid" in gsync_js, "Missing Google userinfo/openid profile support")
    assert_true((ROOT / ".github" / "workflows" / "deploy-pages.yml").exists(), "Missing .github/workflows/deploy-pages.yml")

    # Storage v3.1.0 defaults (Acrylic default, wordWrap/lineNumbers OFF, debounce 5s)
    storage_js = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    assert_true("bgStyle: 'acrylic'" in storage_js, "Default canvas background must be acrylic")
    assert_true("showLineNumbers: false" in storage_js and "wordWrap: false" in storage_js, "Line numbers & Word wrap must default to false")
    assert_true("syncDebounceSec: 5" in storage_js, "Default edit debounce must be 5s")
    assert_true("attachments: []" in storage_js and "reminders: []" in storage_js, "Attachments/reminders schema missing")

    # Theme contrast & volatile sync cache checks
    theme_css = (ROOT / "web" / "css" / "theme.css").read_text(encoding="utf-8")
    assert_true('[data-theme="light"] body.native-acrylic .app-shell' in theme_css, "Light native acrylic shell selector missing")
    bridge_js = (ROOT / "web" / "js" / "bridge.js").read_text(encoding="utf-8")
    assert_true("isCloudSyncedNote" in bridge_js and "clearSyncTempCache" in bridge_js, "Volatile cloud sync cache logic missing in bridge.js")

    # Unified Simge.png icons
    ico_path = ROOT / "desktop" / "Assets" / "ByteNotes.ico"
    assert_true(ico_path.exists() and ico_path.read_bytes()[:4] == b"\x00\x00\x01\x00", "Invalid Windows ByteNotes.ico")
    for density in ["mipmap-mdpi", "mipmap-hdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi"]:
        for icon_name in ["ic_launcher.png", "ic_launcher_round.png"]:
            icon_path = ROOT / "android" / "app" / "src" / "main" / "res" / density / icon_name
            assert_true(icon_path.exists() and icon_path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n", f"Invalid PNG: {icon_path}")
    adaptive_png = ROOT / "android" / "app" / "src" / "main" / "res" / "drawable-nodpi" / "ic_launcher_simge.png"
    assert_true(adaptive_png.exists() and adaptive_png.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n", "Missing Android adaptive Simge PNG")

    # Desktop & Android native hooks
    main_cs = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    for hook in ["ByteNotes.Assets.ByteNotes.ico", "appassets.bytenotes.local", "registerDefaultEditor", "runLocalScript", "RunLoopbackGoogleOAuthPkceAsync", "bodyBase64", "WriteTurkishSafeFileAsync", "showNotification", "chcp 65001", "XlsxWorkbook.WriteNotes", "resetAllData", "setDesktopBehaviors", "LocalApplicationData", "sync_display_cache", "clearSyncTempCache", '".xml"', "appExitFlush", "exitFlushDone", "prepareEmailSend", "openExternalUrl", "saveLocalFileBase64", "saveFileDialogBase64", "grid_json", "IsBinaryOfficeExt", "showPrintDialog"]:
        assert_true(hook in main_cs, f"Missing desktop hook in MainForm.cs: {hook}")
    widgets_cs = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    for hook in ["CustomBgBase64", "CustomBgOpacity", "useCustomBg"]:
        assert_true(hook in widgets_cs, f"Missing widget custom bg hook in NoteWidgets.cs: {hook}")
    xlsx_path = ROOT / "desktop" / "XlsxWorkbook.cs"
    assert_true(xlsx_path.exists(), "Missing desktop/XlsxWorkbook.cs")
    assert_true("IsHighSurrogate" in xlsx_path.read_text(encoding="utf-8"), "Surrogate-pair emoji sanitizer missing in XlsxWorkbook.cs")
    csproj = (ROOT / "desktop" / "ByteNotes.csproj").read_text(encoding="utf-8")
    assert_true("<SatelliteResourceLanguages>en;tr</SatelliteResourceLanguages>" in csproj, "Missing SatelliteResourceLanguages en;tr in ByteNotes.csproj")
    prog_cs = (ROOT / "desktop" / "Program.cs").read_text(encoding="utf-8")
    assert_true("ByteNotes_SingleInstance_V2" in prog_cs, "Missing single-instance named pipe in Program.cs")
    main_java = (ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "MainActivity.java").read_text(encoding="utf-8")
    assert_true("public void shareNote(" in main_java and "public void showNotification(" in main_java and "public void printNote(" in main_java and "public void startGoogleOAuth(" in main_java and "public void httpFetch(" in main_java, "Missing Android shareNote/showNotification/printNote/startGoogleOAuth/httpFetch bridge")
    manifest_xml = (ROOT / "android" / "app" / "src" / "main" / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert_true('android:launchMode="singleTask"' in manifest_xml, "AndroidManifest must use singleTask for clean OAuth deep-link return")
    # Confirm bridge.js has zero accidental references to stateObj outside state serialization
    for fn_name in ("clearSyncTempCache", "loadPortableState", "setBackdrop", "resetAllData", "printCurrentDocument", "showNotification", "httpFetch"):
        m_fn = re.search(rf"function {fn_name}\([^)]*\)\s*\{{(.*?)\n  \}}", bridge_js, re.DOTALL)
        assert_true(m_fn is not None and "stateObj" not in m_fn.group(1), f"Stray stateObj reference inside bridge.js:{fn_name}")

    print(f"[verify] ALL v3.3.0 CHECKS PASSED ({len(en_keys)} EN/TR i18n keys, {len(html):,} byte standalone index.html)")


if __name__ == "__main__":
    run_tests()
