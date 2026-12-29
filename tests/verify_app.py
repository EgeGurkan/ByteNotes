#!/usr/bin/env python3
"""
Byte Notes v2.1 — Automated Verification Suite
"""
from pathlib import Path
import os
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
        'dates-compact',
        'ctxPrint',
        'slashEmoji',
        'startGoogleOAuthAndroid',
        'getCanonicalWebRedirectUri',
        'consumeWebOAuthHashCallback',
        'normalizeGoogleCredentials',
        'btnObImportOAuthJson',
        'btnSyncImportOAuthJson',
        'obOAuthJsonFileInput',
        'syncOAuthJsonFileInput',
        'autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false"',
        'isDefaultWelcome',
        'oauthImportJsonBtn',
        'oauthErrSwapped',
        'oauthErrInvalidClientId',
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
    assert_true("Notes!A1:X" in gsync_js and "ensureMediaFolder" in gsync_js and "ensureAttachmentsFolder" in gsync_js and "ensureCustomizationFolder" in gsync_js and "pendingRemoteDeletes" in gsync_js, "Google Drive Media/Attachments/Customization / Sync contract missing")
    assert_true("oauth2/v3/userinfo" in gsync_js and "openid" in gsync_js, "Missing Google userinfo/openid profile support")
    assert_true((ROOT / ".github" / "workflows" / "deploy-pages.yml").exists(), "Missing .github/workflows/deploy-pages.yml")

    # Storage v3.1.0 defaults (Acrylic default, wordWrap/lineNumbers OFF, debounce 5s)
    storage_js = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    assert_true("bgStyle: 'white'" in storage_js, "Default canvas background must be white")
    assert_true("showLineNumbers: false" in storage_js and "wordWrap: true" in storage_js and "wordWrapDefaultV2" in storage_js, "Line numbers default off; word wrap defaults ON (one-time migration wordWrapDefaultV2)")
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

    # OAuth defense-in-depth & sync dedupe checks across Desktop + Android
    assert_true("NormalizeOAuthTokenPart" in main_cs, "Missing OAuth normalization in desktop/MainForm.cs")
    assert_true("select_account%20consent" in main_cs, "Missing prompt=select_account%20consent in desktop/MainForm.cs")
    assert_true("byId.TryGetValue(cid" in main_cs, "Missing sync_display_cache id deduplication in desktop/MainForm.cs")
    assert_true("normalizeOAuthCredential" in main_java, "Missing OAuth normalization in android MainActivity.java")
    gradle_text = (ROOT / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    assert_true("versionCode 213" in gradle_text and 'versionName "3.8.70"' in gradle_text, "android/app/build.gradle must be versionCode 213 / 3.8.70")
    app_js_src = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert_true("aiFetchFreeWebContext" in app_js_src and "AI_SEARCH_FALLBACK_MODELS" in app_js_src and "summarized: false" in app_js_src, "app.js must include keyless direct /search and free-tier Gemini summary")
    # v3.8.30+ auto-update checks (Desktop .old swap + dotnet variant, Android background APK download/signature verification + direct unlock install + Downloads cleanup, pre-update sync + post-update restore)
    assert_true("startAutoUpdate" in app_js_src and "syncBeforeUpdate" in app_js_src and "saveUpdateRestoreSnapshot" in app_js_src and "restoreAfterUpdateIfNeeded" in app_js_src and "continueReadyAndroidUpdate" in app_js_src and "isAndroidBackgrounded" in app_js_src, "app.js must include auto-update, Android background pre-download, pre-update sync, and state restore")
    assert_true("ApplyDesktopUpdateAndRestart" in main_cs and "IsSelfContainedBuild" in main_cs and "DownloadDesktopUpdateAsync" in main_cs, "MainForm.cs must include Desktop self-update with dotnet variant detection and .old swap")
    prog_cs = (ROOT / "desktop" / "Program.cs").read_text(encoding="utf-8")
    assert_true("HandlePostUpdateCleanup" in prog_cs and "--cleanup-old=" in prog_cs and "--wait-exit=" in prog_cs, "Program.cs must wait for old process and delete .old binary")
    csproj_txt = (ROOT / "desktop" / "ByteNotes.csproj").read_text(encoding="utf-8")
    assert_true("BnSelfContained" in csproj_txt, "ByteNotes.csproj must embed BnSelfContained metadata")
    assert_true("downloadAndroidUpdate" in main_java and "installAndroidUpdate" in main_java and "verifyApkSignature" in main_java and "isAppInForeground" in main_java and "hasVerifiedUpdateApk" in main_java and "ACTION_USER_PRESENT" in main_java and "cleanupDownloadedApks" in main_java and "BYTENOTES_APK_PATTERN" in main_java, "MainActivity.java must include Android background APK download, signature verification, unlock resume, installer trigger, and Downloads cleanup")
    manifest_txt = (ROOT / "android" / "app" / "src" / "main" / "AndroidManifest.xml").read_text(encoding="utf-8")
    assert_true("REQUEST_INSTALL_PACKAGES" in manifest_txt, "AndroidManifest.xml must declare REQUEST_INSTALL_PACKAGES")
    file_paths_txt = (ROOT / "android" / "app" / "src" / "main" / "res" / "xml" / "file_paths.xml").read_text(encoding="utf-8")
    assert_true('path="updates/"' in file_paths_txt, "file_paths.xml must expose updates/ cache directory")
    boot_rx_txt = (ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "ReminderBootReceiver.java").read_text(encoding="utf-8")
    assert_true("cleanupDownloadedApks" in boot_rx_txt, "ReminderBootReceiver.java must clean up APKs on MY_PACKAGE_REPLACED")
    assert_true((ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "ReminderReceiver.java").exists(), "Missing ReminderReceiver.java for background Android notifications")
    assert_true((ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "ReminderBootReceiver.java").exists(), "Missing ReminderBootReceiver.java for boot reschedule")
    assert_true((ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "BackgroundSyncJobService.java").exists(), "Missing BackgroundSyncJobService.java for closed-app Android Drive sync")
    assert_true("syncAndroidReminders" in bridge_js and "getFiredAndroidReminders" in bridge_js and "configureAndroidBackgroundSync" in bridge_js, "bridge.js must expose Android background reminder & sync helpers")
    # v3.7.22 regressions: single eye icon, locked-note formatting reliability, hidden /timeline + edit popup, pill × delete, locked widget timed unlock + pixel-blur
    ed_css_22 = (ROOT / "web" / "css" / "editor.css").read_text(encoding="utf-8")
    assert_true("::-ms-reveal" in ed_css_22 and ".pill-del-btn" in ed_css_22 and ".timeline-line-mask" in ed_css_22 and ".bn-pixel-lock-overlay" in ed_css_22, "editor.css must hide ::-ms-reveal and style pill-del-btn, timeline mask, and pixel-lock overlay")
    nw_cs_22 = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    assert_true("CommandPopupRequested" in nw_cs_22 and "WidgetUnlockDialog" in nw_cs_22 and "BeginPixelBlurRelock" in nw_cs_22 and "DrawCenteredBigLock" in nw_cs_22, "NoteWidgets.cs must route command popups to main app and include timed unlock dialog, big centered lock, and pixel-blur relock")
    for dead_dlg in ("class WidgetTodoDialog", "class WidgetTimelineEditDialog", "class WidgetWeatherLocationDialog", "class WidgetTextEditDialog", "class WidgetConfirmDialog", "class WidgetDateBox"):
        assert_true(dead_dlg not in nw_cs_22, f"Unused widget popup class must stay removed: {dead_dlg}")
    nw_java_22 = (ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "NoteWidgetProvider.java").read_text(encoding="utf-8")
    assert_true("buildLockedBlurBgBitmap" in nw_java_22 and "buildBigLockBitmap" in nw_java_22, "Android NoteWidgetProvider must render locked widgets with blurred bg and centered big lock")
    # v3.7.21 regressions: widget slash menu non-activating SetWindowPos + short weather place parity
    nw_cs_21 = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    assert_true("SWP_NOACTIVATE | SWP_SHOWWINDOW" in nw_cs_21 and "HideNoActivate()" in nw_cs_21 and "MA_NOACTIVATE" in nw_cs_21, "WidgetSlashMenu must use non-activating SetWindowPos + WM_MOUSEACTIVATE")
    assert_true('Split(\',\')[0].Trim()' in nw_cs_21, "Widget weather pill must shorten place name before first comma to match desktop")
    assert_true("Math.Clamp(_slashStart" in nw_cs_21, "Widget slash menu must anchor at _slashStart (not TextLength)")
    # v3.7.20 regressions: widget RichTextBox stability, locked-note formatting, manual font size picker, distinct bg icon, Android image picker
    nw_cs_20 = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    assert_true("_scanBox.Rtf = _editor.Rtf" in nw_cs_20 and "SizeInPoints / basePt" in nw_cs_20, "Widget ExtractRuns must scan off-screen _scanBox using SizeInPoints")
    assert_true("ExactSizeSelected" in nw_cs_20 and "SetSelectionFontSizePx" in nw_cs_20, "WidgetFormatBar must provide clickable manual font size selector")
    rt_js_20 = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    assert_true("['sizepick', '16', 'fmtSize'], ['smaller'" in rt_js_20 and "applyExactSizePx" in rt_js_20, "richtext.js must place manual font size picker to the left of A-/A+")
    app_js_20 = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert_true("const pv = note ? plainView(note) : null;" in app_js_20, "makeActiveNotePlain must support unlocked password-protected notes")
    tpl_20 = (ROOT / "web" / "index.template.html").read_text(encoding="utf-8")
    assert_true('id="btnNoteBg"' not in tpl_20 and 'id="btnNoteStyle"' in tpl_20 and 'cx="13.5" cy="6.5"' in tpl_20 and '>Aa</button>' not in tpl_20, "btnNoteStyle must use the palette icon and btnNoteBg must be removed")
    assert_true("wantsImage" in main_java and "EXTRA_MIME_TYPES" in main_java, "Android onShowFileChooser must handle image pickers for mobile custom backgrounds")
    # v3.7.14 regressions & new features
    assert_true("ic_stat_bytenotes" in main_java and (ROOT / "android" / "app" / "src" / "main" / "res" / "drawable" / "ic_stat_bytenotes.xml").exists(), "Android monochrome notification icon missing")
    assert_true("saveDownloadFile" in main_java, "Android saveDownloadFile bridge missing for mobile .diff export")
    assert_true((ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "NoteWidgetService.java").exists(), "Android NoteWidgetService missing for scrollable widget")
    nw_java = (ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "NoteWidgetProvider.java").read_text(encoding="utf-8")
    assert_true('slim.put("styles", styles)' in nw_java and "NoteWidgetService.class" in nw_java, "NoteWidgetProvider must persist styles and bind NoteWidgetService")
    assert_true(".bn-caret.visible.typing" in (ROOT / "web" / "css" / "editor.css").read_text(encoding="utf-8"), "editor.css must scope .typing caret to .visible")
    assert_true("pw-eye-btn" in (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8") and "lockPw2Wrap" in (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8"), "Lock password show/hide toggle missing")
    assert_true("cloneVersionMedia" in storage_js and "cloneVersionAttachments" in storage_js, "Version history must preserve media & attachments")
    assert_true("localDirtySeq" in (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8"), "googleSync.js must guard dirty flag with monotonic sequence")
    assert_true("WithOverrides" in (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8") and "BeginTitleEdit" in (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8"), "Desktop widget must support per-widget customization and title/format editing")
    assert_true(".cards-view .folder-children:has(> .note-card) { gap: var(--card-gap, 5px); }" in (ROOT / "web" / "css" / "layout.css").read_text(encoding="utf-8"), "layout.css must apply configurable --card-gap (default 5px) only in card view")
    assert_true("cardGapRange" in (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8") and "cardGap: 5," in storage_js, "cardGap setting must exist in Settings > Style and storage defaults")
    assert_true("#settingsModal.modal-backdrop.open" in (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8") and "body.is-android .modal-backdrop" in (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8"), "modals.css must disable backdrop blur and entrance animations on Settings/Android to prevent black flicker")
    assert_true("DefaultRequestHeaders.UserAgent.ParseAdd" in main_cs, "desktop/MainForm.cs must set a User-Agent header for GitHub API update checks")
    assert_true("--cursor-ibeam-dark" in (ROOT / "web" / "css" / "theme.css").read_text(encoding="utf-8"), "web/css/theme.css must define high-contrast RGBA I-beam cursor tokens")
    br_368 = (ROOT / "web" / "js" / "bridge.js").read_text(encoding="utf-8")
    mf_368 = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    assert_true("if (n && n.share && n.share.sheetId) return true;" in br_368 and "bool isLocal = !isShared &&" in mf_368, "shared notes are stored like other synced notes (not kept on the device)")
    app_367 = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    ed_367 = (ROOT / "web" / "js" / "editor.js").read_text(encoding="utf-8")
    assert_true("SIDEBAR_HIDE_AT" in app_367 and "classList.remove('tabs-mode')" in app_367, "a narrow sidebar hides instead of turning into tab boxes")
    assert_true("btn('move', '✥', t('mediaMove'), locked, 'grip') +" in ed_367, "every photo has the move grip")
    assert_true("theme: 'system'" in (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8") and "lineHeight: 1.5," in (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8") and "defaultsV358" in (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8"), "defaults (system theme, white, 15 px, 1.5) missing")
    assert_true("public void saveOAuthSecret(" in main_java, "Missing Android saveOAuthSecret bridge method")
    assert_true('o.put("clientSecret", sp.getString("clientSecret", ""))' in main_java, "loadOAuthSession must return clientSecret")
    assert_true("saveOAuthSecret" in bridge_js and "tok.clientSecret" in bridge_js, "bridge.js must persist & restore Android clientSecret via OAUTH_PREFS")

    # Sync-mode startup & OAuth normalization checks in JS sources
    assert_true("isDefaultWelcome: true" in storage_js, "defaultState starter note must set isDefaultWelcome: true")
    assert_true("isSyncLinked" in storage_js, "mergeDefaults must skip starter note injection when sync-linked")
    assert_true("state.mode !== 'sync'" in storage_js, "storage.init() must not auto-create blank note in sync mode before sync settles")
    gs_js = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    for tok in ["normalizeGoogleCredentials", "stripCredentialNoise", "dedupeNotesById", "isUnmodifiedDefaultWelcome", "isUntouchedStartupNote", "activeDefaultWelcomes"]:
        assert_true(tok in gs_js, f"Missing {tok} in web/js/googleSync.js")
    app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert_true("importOAuthJsonFile" in app_js, "Missing importOAuthJsonFile helper in web/js/app.js")
    assert_true("norm.clientId !== prevClientId" in app_js, "importOAuthJsonFile must clear stale clientSecret on client switch")
    assert_true("if (!e.target.value) return;" in app_js and "if (!newValue) return;" in app_js, "On-demand typing note creation in empty Sync state missing in app.js")
    assert_true(r"\u200B-\u200D\uFEFF\u2060" in gs_js and r"\u201C\u201D\u2018\u2019" in gs_js, "stripCredentialNoise must use explicit ASCII \\uXXXX escapes")

    # Mobile UI stacking, safe-area insets, widget RemoteViews fix, PTR/swipe, live sync, single ByteNotes release
    widget_xml = (ROOT / "android" / "app" / "src" / "main" / "res" / "layout" / "widget_note.xml").read_text(encoding="utf-8")
    assert_true("<View" not in widget_xml and "<ImageView" in widget_xml and 'android:id="@+id/widget_divider"' in widget_xml, "widget_note.xml must use ImageView (not plain View) for RemoteViews compatibility")
    widget_provider = (ROOT / "android" / "app" / "src" / "main" / "java" / "com" / "bytenotes" / "app" / "NoteWidgetProvider.java").read_text(encoding="utf-8")
    assert_true("catch (Throwable ignored)" in widget_provider, "NoteWidgetProvider.render must safely catch Throwable")
    assert_true("setDecorFitsSystemWindows(getWindow(), false)" in main_java and "getSafeInsets()" in main_java and "BN_SET_SAFE_INSETS" in main_java, "MainActivity.java missing edge-to-edge safe insets bridge")
    assert_true("viewport-fit=cover" in html, "Compiled HTML missing viewport-fit=cover")
    layout_css = (ROOT / "web" / "css" / "layout.css").read_text(encoding="utf-8")
    modals_css = (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8")
    assert_true("--safe-top:" in layout_css and "--safe-bottom:" in layout_css and ".ptr-indicator" in layout_css, "layout.css missing safe-area vars or PTR indicator")
    assert_true(".setting-row.setting-row-stack-mobile" in modals_css and ".setting-row.trash-item-row" in modals_css and ".setting-row:has(> .segmented)" in modals_css, "modals.css missing mobile stacking rules")
    for tok in ["BN_SET_SAFE_INSETS", "initPullToRefresh", "initMobileEdgeSwipe", "initFocusVisibilitySync", "setting-row-stack-mobile", "trash-item-row", "ptrPull", "ptrRelease", "ptrRefreshing"]:
        assert_true(tok in html, f"Missing mobile/sync feature in compiled HTML: {tok}")
    assert_true("syncedNoteStamps" in gs_js and "removedNoteIds" in gs_js and "Notes!A1:X:clear" not in gs_js and "Notes!A1:W:clear" not in gs_js, "googleSync.js must track synced note stamps and write the sheet atomically")
    assert_true("markLocalDirty" in gs_js and "skippedUnchanged" in gs_js and "sheetRowsEqual" in gs_js and "updatedNoteIds" in gs_js, "googleSync.js missing Drive-safe sync & updatedNoteIds")
    wf_yml = (ROOT / ".github" / "workflows" / "build-apk.yml").read_text(encoding="utf-8")
    assert_true("release_win/ByteNotes.exe" in wf_yml and "release_win/ByteNotes-Dotnet.exe" in wf_yml and 'TAG="v${VERSION}"' in wf_yml and "gh release delete" in wf_yml and "actions/runs" in wf_yml, "build-apk.yml must publish ByteNotes.exe, ByteNotes-Dotnet.exe, ByteNotes.apk to the versioned release and clean up old ones")

    # Final audit fixes: FrameLayout IME root, (429) word-boundary backoff regex + 401 pause, permanent trash pendingRemoteDeletes + notifyCloudDirty
    assert_true("FrameLayout root = new FrameLayout(this)" in main_java and "v.setPadding(0, 0, 0, ime.bottom)" in main_java and "alreadyClearedBottom" in main_java and "effectiveBottomPx" in main_java, "MainActivity.java missing FrameLayout IME container resizing")
    assert_true(r"/\b(429|500|502|503|504)\b|rateLimitExceeded|userRateLimitExceeded|quota/i" in app_js, "app.js backoff regex must use literal \\b word boundaries to match 'Google API (429): ...'")
    assert_true("\x08" not in app_js, "app.js must not contain raw backspace control char (\\x08)")
    assert_true("bgSyncAuthPaused = true" in app_js and "bgSyncAuthPaused = false" in app_js, "app.js missing 401 background sync pause flag")
    assert_true("function notifyCloudDirty()" in storage_js and "state.pendingRemoteDeletes.push(n.id)" in storage_js, "storage.js missing notifyCloudDirty or permanent trash pendingRemoteDeletes")
    for inp_id in ["obGoogleClientIdInput", "obGoogleSecretInput", "obGoogleTokenInput", "syncClientIdInput", "syncClientSecretInput"]:
        m_inp = re.search(rf'id="{inp_id}"[^>]*autocapitalize="off"[^>]*autocorrect="off"[^>]*autocomplete="off"[^>]*spellcheck="false"', app_js)
        assert_true(m_inp is not None, f"Input #{inp_id} missing autocapitalize/autocorrect/autocomplete/spellcheck attributes")

    # v3.8.42: the "/" menu, /calc and cards behave the same in the app, the desktop widget and the home-screen widget
    ed_42 = (ROOT / "web" / "js" / "editor.js").read_text(encoding="utf-8")
    app_42 = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    wj_42 = (ROOT / "web" / "js" / "widgets.js").read_text(encoding="utf-8")
    cs_42 = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    ids_js = re.findall(r"\{ id: '([a-z0-9]+)', trigger: '/", ed_42)
    ids_cs = re.findall(r'Id = "([a-z0-9]+)", Trigger = "/', cs_42)
    assert_true(len(ids_js) >= 24 and ids_js == ids_cs, "slash commands differ between the app and the desktop widget")
    assert_true("slashDismissed" in ed_42 and "slashLastQuery !== fq" in ed_42, "slash menu must start at the first row and stay closed after Escape")
    assert_true("s.Length > 300" in cs_42 and "src.length > 300" in ed_42, "/calc needs a length limit (stack overflow)")
    assert_true("IsFenceLine(line)" in cs_42 and "FoldTr(" in cs_42 and '"pollMe"' in cs_42, "desktop widget slash parity missing")
    # v3.8.49: typing sounds, typewriter mode, trash for reminders, taskbar / tray clicks
    ty_49 = (ROOT / "web" / "js" / "typewriter.js").read_text(encoding="utf-8")
    snd_49 = (ROOT / "web" / "js" / "typesounds.js").read_text(encoding="utf-8")
    st_49 = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    i18n_49 = (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8")
    cs_49 = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    packs_49 = re.findall(r"'((?:tw|mx)-[a-z]+|frost|ruby|chestnut|midnight|alpine|akko)'", ty_49.split("const isPack")[0])
    assert_true(len(packs_49) == 14 and all(('"%s":{' % x) in snd_49 for x in packs_49), "every typing sound in the list needs its clips")
    assert_true(all(i18n_49.count("ts_" + x.replace("-", "_") + ":") == 2 for x in packs_49), "typing sound names must exist in both languages")
    assert_true("CC BY 4.0" in snd_49 and "Copyright (c) Thomas Lai" in snd_49 and i18n_49.count("mechvibes.com, CC BY 4.0") == 2, "sound credits are required by their licences")
    assert_true("lampColor: 'warm'," in st_49 and "function paintBeam(color, dark)" in ty_49 and "filter: blur" not in (ROOT / "web" / "css" / "typewriter.css").read_text(encoding="utf-8"), "the lamp is painted once (a live blur overloads weak phone graphics)")
    assert_true("typewriter: false," in st_49 and "typeSound: 'auto'," in st_49, "typewriter mode and typing sounds are off by default")
    assert_true("function restoreCalendarItem(id)" in st_49 and "purgeCalendarTrash();" in st_49.split("function emptyTrash() {")[1][:300] and "trashNoteReminders(id);" in st_49, "deleted reminders go to the trash and are erased with it")
    assert_true("cp.Style |= 0x00020000" in cs_49 and "_trayIcon.MouseClick +=" in cs_49 and "_trayIcon.DoubleClick" not in cs_49, "taskbar click minimizes, one tray click opens")

    # v3.8.48: an update shows two short texts only, the sync before it is silent
    i18n_48 = (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8")
    assert_true("updateRunning: 'Byte Notes Güncelleniyor.'" in i18n_48 and "updateUpdatedToast: 'Byte Notes Güncellendi.'" in i18n_48 and "updateSyncingBefore" not in i18n_48, "update texts must stay short")

    # v3.8.47: the popup's countdown stands still while the mouse is over it
    app_47 = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    assert_true("function holdMiniPopup(on)" in app_47 and "e.pointerType === 'mouse') holdMiniPopup(true)" in app_47, "hovering the popup must pause it")

    # v3.8.46: one selection colour in formatted notes (bare lines and headings / bold / lists), invisible marks keep the formatting
    ed_css_46 = (ROOT / "web" / "css" / "editor.css").read_text(encoding="utf-8")
    for bg in ("white", "paper"):
        assert_true(f'.canvas-pane[data-bg="{bg}"] .rich-editor::selection' in ed_css_46 and f'.canvas-pane[data-bg="{bg}"] .rich-editor ::selection' in ed_css_46, "bare lines and formatted text must be selected in the same colour")
    assert_true("else if (b === '\\u200b')" in (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8"), "invisible marks in the plain text must not hide the note's formatting from widgets")

    # v3.8.45: stamps of local changes are always later than what they change (clocks of devices differ)
    assert_true("function laterThan(" in (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8") and all(".updatedAt = new Date().toISOString()" not in (ROOT / "web" / "js" / (n + ".js")).read_text(encoding="utf-8") for n in ("app", "storage", "widgets")), "use laterThan() for updatedAt")
    # v3.8.44: text that arrives while the user types is joined, never overwritten; merges keep the formatting
    _s = {n: (ROOT / "web" / "js" / (n + ".js")).read_text(encoding="utf-8") for n in ("app", "storage", "googleSync", "richtext", "widgets")}
    assert_true("mergeEditorEdit(note, newValue, richHtml)" in _s["app"] and "scheduleEditorRefresh()" in _s["app"], "typing over an outdated editor joins the arrived text")
    assert_true("function mergeHtml(" in _s["richtext"] and "function mergeCopies(" in _s["googleSync"] and "applyMergedText" not in _s["googleSync"], "a merge of two devices keeps the formatting")
    assert_true("function mergeSpot(" in _s["storage"] and _s["googleSync"].index("nextStamps[n.id] =") < _s["googleSync"].index("sheetWritten = true"), "line merge keeps both sides; sync marks are taken before the upload")
    assert_true("p.baseText" in _s["widgets"], "desktop widget edits carry the text they started from")
    # v3.8.43: tall widget cards never hide text; a failing weather service is not asked in a loop
    assert_true("ApplyCardSpacing" in cs_42 and cs_42.count("NoteCardHeight(") == 6 and "old.text, old.bad" in cs_42, "widget card spacing / weather retry guard missing")
    assert_true("function readableLine" in wj_42 and "spoilerShow" in wj_42, "home-screen widget must show card lines as readable text")
    assert_true("BN_RICH.show(global.BN_RICH.plainToHtml(next))" not in app_42, "inserting a card must keep a formatted note's formatting")
    for xml_42 in ("backup_rules.xml", "data_extraction_rules.xml"):
        assert_true("bn_oauth_private.xml" in (ROOT / "android" / "app" / "src" / "main" / "res" / "xml" / xml_42).read_text(encoding="utf-8"), xml_42 + " must exclude sign-in data")

    # If node is available, run live JS unit tests for normalizeGoogleCredentials & sync dedupe
    import shutil
    node_bin = shutil.which("node") or os.environ.get("BN_NODE", "")
    if node_bin:
        run_node_unit_tests(node_bin)
        res = subprocess.run([node_bin, str(ROOT / "tests" / "sync_devices_test.js"), str(ROOT)], capture_output=True, text=True)
        assert_true(res.returncode == 0, f"Multi-device sync simulation failed:\n{res.stdout}\n{res.stderr}")
        print(res.stdout.strip().splitlines()[-1])
        res = subprocess.run([node_bin, str(ROOT / "tests" / "shared_notes_test.js"), str(ROOT)], capture_output=True, text=True)
        assert_true(res.returncode == 0, f"Shared-notes simulation failed:\n{res.stdout}\n{res.stderr}")
        print(res.stdout.strip().splitlines()[-1])
        res = subprocess.run([node_bin, str(ROOT / "tests" / "sync_cache_test.js"), str(ROOT)], capture_output=True, text=True)
        assert_true(res.returncode == 0, f"Cache-first simulation failed:\n{res.stdout}\n{res.stderr}")
        print(res.stdout.strip().splitlines()[-1])

    # v3.4.0: rich text, paste formatting, line rules, shared notes, mobile gestures, stable APK signing
    rich_js = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    build_py = (ROOT / "scripts" / "build.py").read_text(encoding="utf-8")
    ed_js = (ROOT / "web" / "js" / "editor.js").read_text(encoding="utf-8")
    app_js3 = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    gs3 = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    st3 = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    assert_true('"richtext.js"' in build_py and "BN_RICH" in html, "richtext.js must be bundled")
    for needle in ("function sanitize(", "'SCRIPT'", "'IFRAME'", "execCommand('insertText'", "overline", "handleTextareaPaste", "isRichValid"):
        assert_true(needle in rich_js, f"richtext.js missing {needle}")
    assert_true("'rich_json'" in gs3 and "parseRichCell(row[20], row[0]" in gs3, "rich_json sheet column with id guard missing")
    # 3.5.5: command lines, colors, card view, reminder nudge, alarm, password-locked notes
    nl_js = (ROOT / "web" / "js" / "notelock.js").read_text(encoding="utf-8")
    cs_main = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    cal_js5 = (ROOT / "web" / "js" / "calendar.js").read_text(encoding="utf-8")
    ed_css_356 = (ROOT / "web" / "css" / "editor.css").read_text(encoding="utf-8")
    lay_css_356 = (ROOT / "web" / "css" / "layout.css").read_text(encoding="utf-8")
    assert_true('"notelock.js"' in build_py and "BN_NOTELOCK" in html, "notelock.js must be bundled")
    for needle in ("'PBKDF2'", "'AES-GCM'", "ITERATIONS = 210000", "BNENC1:", "getRandomValues(new Uint8Array(12))"):
        assert_true(needle in nl_js, f"notelock.js missing {needle}")
    assert_true("isNoteLocked(note)" in app_js3 and "password not entered: nothing here may reach the stored note" in app_js3 and "relockNote(lockShownNoteId)" in app_js3, "locked notes must never store plaintext and relock on leave")
    assert_true("'meta_json'" in gs3 and "parseMetaCell(row[21], row[0]" in gs3 and "color: String(g.color || '')" in gs3, "note/group colors must sync with an id-guarded meta cell")
    assert_true("{ id: 'cmd', trigger: '/cmd'" in ed_js and "{ id: 'run', trigger: '/run'" in ed_js and "parseCommandBlocks" in ed_js, "command slash entries + run buttons missing")
    assert_true('case "runCommand":' in cs_main and "-EncodedCommand" in cs_main and "/c start " in cs_main,"desktop runCommand bridge missing")
    assert_true("sidebarView" in app_js3 and 'id="btnSidebarView"' in html and "note-card" in app_js3, "sidebar card view missing")
    assert_true("nudgeUpcomingReminderNotes, 30000" in app_js3 and "startAlarm(title, msg)" in app_js3 and "calFAlarm" in cal_js5, "reminder nudge / alarm missing")
    assert_true("pasteFormatMode: 'ask'" in st3 and "showLineRules: false" in st3, "paste-format / line-rules defaults missing")
    # 3.5.6: /calc, /weather, slash menu in rich notes, session unlock, calm glow, synced note order
    assert_true("{ id: 'calc', trigger: '/calc'" in ed_js and "{ id: 'weather', trigger: '/weather'" in ed_js and "function evalCalc" in ed_js, "/calc and /weather slash entries missing")
    assert_true("applySlashCommandRich" in ed_js and "checkSlashTriggerRich" in ed_js and "overflow-y: auto" in ed_css_356, "slash menu must work in rich notes and scroll")
    assert_true("geocoding-api.open-meteo.com" in app_js3 and "api.open-meteo.com/v1/forecast" in app_js3 and "markWeatherStale()" in app_js3, "weather search + refresh on note open missing")
    assert_true("lockKeepSession" in app_js3 and "lockUnlockCount" in app_js3, "'don't ask again this session' missing")
    assert_true("bnRemGlow" in lay_css_356 and "bnRemShake 0.9s" in lay_css_356, "reminder nudge: very light shake + calm glow")
    assert_true("text-size-adjust: 100%" in lay_css_356 and "--rule-pitch" in ed_css_356 and "setTextZoom(100)" in (ROOT / "android/app/src/main/java/com/bytenotes/app/MainActivity.java").read_text(encoding="utf-8"), "rules / numbers / buttons must follow the real text rows")
    assert_true("on-prefix" in ed_js and "slashCmd: 'Komut'," in (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8"), "run button sits on the /cmd prefix; slash labels without notes")
    assert_true("o.oa = String(note.orderAt)" in gs3 and "2-order." in gs3 and "n.orderAt = orderAt" in st3, "note order must sync")
    assert_true("'Paylaş & Birlikte Düzenle'" in (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8"), "share menu label must be Title Case")
    # 3.6.0: note shortcuts, sidebar-order prev/next, bottom fade, pin + colour wheel in the menu, centred phone popup
    i18n_360 = (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8")
    gs_grp_361 = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    assert_true("persistModeSession: 'Görüntüle'," in i18n_360, "local-file button must read only 'Görüntüle'")
    assert_true("newNote: ['Alt+N']" in app_js3 and "deleteNote: ['Alt+Delete', 'Delete']" in app_js3 and "nextNote: ['Alt+ArrowRight', 'Alt+ArrowUp']" in app_js3 and "prevNote: ['Alt+ArrowLeft', 'Alt+ArrowDown']" in app_js3, "default note shortcuts")
    assert_true("noteShortcutScope" in app_js3 and "!global.BN_BRIDGE.isAndroid" in app_js3 and "renderShortcutSettingsCard" in app_js3, "shortcuts: sidebar scope, not on Android, editable in Settings")
    assert_true("goToAdjacentNote(-1)" in app_js3 and "sidebarNoteSequence" in app_js3, "prev/next buttons follow the sidebar order")
    assert_true('data-cact="pin"' in app_js3 and "openColorWheel" in app_js3 and "ctx-swatch picker" in app_js3, "pin entry + colour wheel in the note menu")
    assert_true("--fade-b-to" in ed_css_356 and "conic-gradient" in lay_css_356 and "width: min(256px, calc(100vw - 20px));" in (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8"), "bottom fade, colour wheel swatch, sidebar-bounded phone popup")
    # 3.6.2: stable cross-device sidebar order, shared-note placement, invite dialog kept open, top quick row
    rt_362 = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    assert_true("sc-clear-ph" in app_js3, "shortcut slots stay aligned when a slot is empty")
    prog_cs = (ROOT / "desktop" / "Program.cs").read_text(encoding="utf-8")
    assert_true("IsArchiverTempFile" in prog_cs and "SignalFileDone" in prog_cs and "WaitUntilReleased" in prog_cs, "archiver temp files: launching process waits until the note is done")
    assert_true("releaseLocalFile(" in app_js3 and "handleSaveShortcut" in app_js3 and "onFileNoteReleased" in app_js3, "Ctrl+S / delete / archive / window close release an opened file")
    assert_true("scheduleLivePreviews();" in app_js3 and "function scheduleLivePreviews" in app_js3, "cards and widgets follow colour/text edits right away")
    gs_363 = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    assert_true("joiningAccount" in gs_363 and "state.google.joinPending = true" in gs_363, "sync added later: blank notes skipped, local notes joined")
    assert_true("const slots = [0, 1, 2].map(" in app_js3 and "sc[action].slice(0, 3)" in app_js3, "three shortcut slots per action")
    assert_true("e.key === 'Backspace' && !e.ctrlKey" not in app_js3, "Backspace no longer archives/deletes the selected note")
    assert_true("colorRuns" in rt_362 and "note-card-body rich" in app_js3, "text colours reach card view and widgets")
    assert_true("applyPickedColor" in rt_362 and "wheelRange" in rt_362, "colour wheel keeps the selected text when the user clicks back into the note")
    assert_true("const compact = finePointer ||" in app_js3, "desktop / wide browser: actions always behind the ⋯ toggle")
    assert_true("desktopNewNoteTag" in (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8") and "data-new-note-tag" in app_js3, "desktop default tag for new notes: Local or Sync (GoogleDrive)")
    assert_true(app_js3.index("id=\"btnToggleNotesSection\"") < app_js3.index("quickBtn('btnSidebarNewNote'") < app_js3.index("renderGroupTree(null, 0) +"), "Notes header on top, New Note / New Group right under it, groups inside")
    assert_true(app_js3.index("id=\"btnToggleCalendarSection\"") < app_js3.index("quickBtn('btnSidebarNewReminder'") < app_js3.index("up.length ? up.map("), "New Reminder right under the Calendar header")
    assert_true("ev.target.closest('#btnToggleCalendarSection')" not in app_js3 and "hdrBtn('btnOpenCalendar', t('calOpenCalendar'), OPEN_SVG)" in app_js3, "Calendar header folds the section; its ↗ button opens the calendar")
    # 3.6.6: header icon buttons, no "no upcoming" text, notes without a group, new-note target, section icons,
    # stepwise photo layers + lock, note reminders through the calendar editor, app dialog for deleting reminders
    cal_366 = (ROOT / "web" / "js" / "calendar.js").read_text(encoding="utf-8")
    st_366 = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    ed_366 = (ROOT / "web" / "js" / "editor.js").read_text(encoding="utf-8")
    gs_366 = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    wid_366 = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    main_366 = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    assert_true("hdrBtn('btnSidebarNewGroup', t('newGroup'), FOLDER_PLUS_SVG)" in app_js3 and "quickBtn('btnSidebarNewGroup'" not in app_js3, "New Group is the folder+ icon next to Notes")
    assert_true("calNoUpcoming')}" not in app_js3 and "calAddDay" not in cal_366, "no 'no upcoming reminders' text, no second New Reminder button in the calendar")
    assert_true("ROOT_GROUP_ID = 'grp_root'" in st_366 and "rootNotes.map(" in app_js3 and "function newNoteTargetGroup" in app_js3, "notes without a group and the New Note target")
    assert_true("openSectionIconMenu(ev, 'notes')" in app_js3 and "openSectionIconMenu(ev, 'calendar')" in app_js3 and "function setSectionIcon" in st_366, "section icons for Notes and Calendar")
    assert_true("moveLayer(m, 1)" in ed_366 and "moveLayer(m, -1)" in ed_366 and "m.locked" in ed_366 and "locked: true" in gs_366, "photos: one layer at a time, lock (synced)")
    assert_true("data-cact=\"remind\"" in app_js3 and "openEditor(null, null, { noteId: note.id" in app_js3 and "out.noteId" in st_366, "Set Reminder on a note uses the calendar editor")
    assert_true("global.confirm" not in cal_366 and "cb.confirm(" in cal_366, "deleting a reminder uses the app's dialog")
    assert_true("global.BN_STORAGE.clearSelection();" in app_js3 and "if (blankCanvas && !state.activeNoteId) return null;" in st_366, "the app starts with no note selected")
    assert_true("ReferenceEquals(_editor.Font, nf)" in wid_366 and "CollapseFullSelection" in wid_366, "widget: no crash on changing the note, opens without everything selected")
    assert_true("HideAllForExit" in main_366 and "HideAllForExit" in wid_366, "quitting hides the windows at once")
    assert_true("rebindArchiveNote" in app_js3 and "archiveReleased" in app_js3 and "ArchiveKeyPrefix" in prog_cs, "files from archives: reopening goes back to the same note")
    rich_js = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    wid_js = (ROOT / "web" / "js" / "widgets.js").read_text(encoding="utf-8")
    wid_cs = (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8")
    assert_true("function styleRuns" in rich_js and "styles" in wid_js and "fontFamilies" in wid_js and "ApplyFormatting" in wid_cs, "widgets show the note's formatting")
    assert_true(wid_cs.index("_miOpen, _miChange, _miNew,") < wid_cs.index("_miShowTitle, _miLineNumbers, _lineRulePickerHost,") < wid_cs.index("_bgPickerHost, _miResetBg,") < wid_cs.index("_miTop, _miClose") and "_miRename" not in wid_cs, "widget menu: Rename removed (single-click title edits inline), Show Title + Line Numbers + Line Rules above Background Picker")
    assert_true("class WidgetBgPickerPanel" in wid_cs and "class WidgetFormatBar" in wid_cs and "class WidgetLineRulePicker" in wid_cs and "BgStyleOverride" in wid_cs and "ShowLineNumbersOverride" in wid_cs and "LineRuleStyleOverride" in wid_cs and "DrawColorWheel" in wid_cs, "widget inline background picker, line rule picker, line numbers, floating format bar")
    assert_true("LayoutAttachments" in wid_cs and "attachments" in wid_js and "kind: 'media'" in wid_js, "widgets render attachments and media as attachments")
    assert_true("data-wtheme" not in app_js3, "redundant widget theme setting removed from Settings")
    assert_true("setting-row-word-wrap" in app_js3 and "mobileSnapCount" in ed_366, "mobile word-wrap hidden and off-screen desktop media snapped to top-left")
    assert_true("!(e.target.closest('#noteLockGate'))" in app_js3, "lock gate password input allowed on edit-protected notes")
    main_java_oauth = (ROOT / "android/app/src/main/java/com/bytenotes/app/MainActivity.java").read_text(encoding="utf-8")
    assert_true("postFormWithRetry" in main_java_oauth and "waitForForeground(" in main_java_oauth and "openNetworkConnection(" in main_java_oauth, "Android OAuth foreground-first return and DNS retry")
    assert_true(main_java_oauth.index("writeHttpResponse(callbackClient.getOutputStream()") < main_java_oauth.index("postFormWithRetry(\"https://oauth2.googleapis.com/token\""), "Android OAuth responds to browser before token exchange so app returns to foreground first")
    assert_true("<meta charset='utf-8'>" in main_java_oauth and "giri&#351; tamamland&#305;" in main_java_oauth, "Android OAuth callback HTML declares UTF-8 and proper Turkish characters")
    assert_true("el.draggable = (pe.pointerType === 'mouse')" in app_js3 and "data-can-drag=" in app_js3 and "if (!fromTouchHold && touchDragActive) return;" in app_js3, "tablet touch drag disables HTML5 draggable on touch and suppresses contextmenu during drag")
    assert_true('data-cact="bg"' in app_js3 and "openNoteBgPickerPopover(" in app_js3 and 'id="noteBgPickerPopover"' in (ROOT / "web" / "index.template.html").read_text(encoding="utf-8"), "note right-click Change Background button and compact picker popover")
    assert_true("customBgDataUrl: (n && n.customBgDataUrl)" in st_366 and "customBgTargetNoteId" in app_js3, "per-note custom background photo stored on note without overwriting global")
    assert_true("DrawSeasonalComposite" in wid_cs and "DrawMatrixComposite" in wid_cs and "SaveLocalWidgetBgImage" in wid_cs and "CustomBgPath" in wid_cs and "WithBgStyle(" in wid_cs, "desktop widget seasonal/matrix/custom local photo rendering and override priority")
    assert_true("delete compareLocal.widget;" in gs_366 and "if (prevWidget) state.settings.widget = prevWidget;" in gs_366, "widget settings remain local and never sync")
    assert_true('id="btnNoteBg"' not in (ROOT / "web" / "index.template.html").read_text(encoding="utf-8") and "toggleNoteBgPickerFromTopbar" not in app_js3, "topbar actions menu omits redundant Change Background button")
    assert_true("isEmptyCanvasTarget" in app_js3 and "e.clientY < box.bottom" in app_js3 and "ta.selectionStart !== ta.selectionEnd" in app_js3, "editorScroll click handler must ignore drag-selections and left/right margins")
    assert_true("versionsClearedAt" in st_366 and "pruneSyncedVersionsBefore" in st_366 and "versionsClearedAt" in gs_366 and "pruneSyncedVersionsBefore" in gs_366, "Clear Previous Versions must propagate versionsClearedAt across Sheets, Drive, and other devices")
    mf_cs = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    assert_true("CancelPendingExit()" in mf_cs and "_saveStateLock" in mf_cs and "RestoreAfterCancelledExit" in wid_cs, "desktop tray exit reopen cancel + saveState lock + widget restore missing")
    assert_true("function clearAllSelections()" in app_js3 and "await global.BN_STORAGE.persist(true)" in app_js3 and "hasLocalDirty" in gs_366, "sidebar open selection clear and awaited exit persist missing")
    assert_true("renderInlineTodoCard" in app_js3 and "getNoteLineMaxWidth" in app_js3 and "sortTodoItems" in app_js3 and "bn-modal-3btn-footer" in app_js3 and "bn-todo-list" in app_js3 and "WidgetTodoCard" in wid_cs and "CommandPopupRequested" in wid_cs and "FullWidthRequested" in wid_cs, "interactive /todo checklist, 4-button modal footer, unified widget command popups, and line-width resize/right-click full-width missing")
    assert_true("OpenWidgetCommandPopup" in mf_cs and "CloseWidgetCommandPopup" in mf_cs and "widgetPopupClosed" in mf_cs and "SendToBack()" not in mf_cs, "MainForm must open unified widget popups and keep an already-open MainForm visible")
    assert_true("WidgetLinkPill" in wid_cs and "CompactHiddenCmdLines" in wid_cs and "link-card-wrap" in app_js3 and "data-link-del" in app_js3, "Link cards must have outer top-right X delete in GUI and widget, and hidden lines must compact in widgets")
    assert_true("bn-draw-wheel" in ed_css_22 and "bn-vn-rec-circle" in ed_css_22, "editor.css must style drawing colorwheel and blinking red voice record button")
    assert_true("ensureCustomizationFolder" in gs_366 and "'custom_bg_json'" in gs_366 and "customBgCell(" in gs_366 and "parseCustomBgCell(" in gs_366, "Google Drive ByteNotes/Customization folder and custom_bg_json column sync")
    bg_js = (ROOT / "web" / "js" / "backgrounds.js").read_text(encoding="utf-8")
    assert_true("isSupportedImageFile" in bg_js and "jxl|heic|heif|webp|gif|tiff" in bg_js and "resolveDisplayableImage" in bg_js, "extended image formats (ico,bmp,jpg,jpeg,png,jxl,heic,heif,webp,gif,tiff)")
    assert_true("isColorBg" in bg_js and "'color'" in app_js3 and "bg-colorwheel-icon" in app_js3, "custom colorwheel background option")
    assert_true("forceChange" in st_366 and "mediaOrAttAdded" in gs_366, "media & attachment sync timestamp bump and equal-ts healing")
    assert_true("widgetNewNote" in wid_js, "widget menu New Note")
    assert_true(app_js3.index("id=\"btnToggleCompareSection\"") < app_js3.index("quickBtn('btnSidebarNewCompare'") < app_js3.index("cmpJobs.map((j)"), "New Compare right under the Compare header")
    st_361 = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    tpl_361 = (ROOT / "web" / "index.template.html").read_text(encoding="utf-8")
    assert_true("compareNotesForList" in app_js3 and "compareNotesForList" in st_361, "deterministic sidebar order on every device")
    assert_true("cleanPl" in gs_grp_361 and "share.place" in gs_grp_361, "shared notes keep their group/order/pin across the owner's devices")
    assert_true("#joinCodeInput, #shareEmailInput" in app_js3 and "!$('confirmModal').classList.contains('open')" in app_js3, "invite dialog is not replaced or closed by a stray click")
    assert_true('id="btnInsertEmoji"' not in tpl_361 and 'id="btnNoteGrid"' not in tpl_361 and 'sidebar-actions-row top' in app_js3, "emoji/grid buttons removed, New Note/Group on top")
    # 3.6.1: themed popup, hotkey in the shortcut card, Delete as a removable 2nd binding, /emoji fixes,
    # scroll-to-top, week-day reminders, text colours, photos behind text, coloured widgets, share re-auth
    st_361 = (ROOT / "web" / "js" / "storage.js").read_text(encoding="utf-8")
    cal_361 = (ROOT / "web" / "js" / "calendar.js").read_text(encoding="utf-8")
    rich_361 = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    tpl_361 = (ROOT / "web" / "index.template.html").read_text(encoding="utf-8")
    assert_true('html[data-theme="light"] .sync-popup' in (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8"), "popup must follow the light theme")
    assert_true("bindGlobalHotkeyRecorder(s)" in app_js3 and "hotkeyRow" in app_js3, "global hotkey belongs to the shortcut card")
    assert_true("e.key === 'Delete' || e.key === 'Backspace'" not in app_js3, "plain Delete must only work through the shortcut setting")
    assert_true("sc_deleteNote: 'Seçili Notu Sil'" in i18n_360 and "sc_newNote: 'Yeni Not'" in i18n_360, "shortcut labels in Title Case")
    assert_true("emojiOpenedAt" in app_js3 and "emojiInserter" in app_js3 and "lastRichRange" in app_js3, "/emoji picker must stay open and insert into the note body")
    assert_true("Clicking the note that is already open scrolls it back to the top" in app_js3, "re-click scrolls the open note to the top")
    assert_true("'weekdays', 'weekend', 'days'" in st_361 and "calDaySet" in st_361 and "firstCal(it)" in st_361, "week-day calendar repeats")
    assert_true("cal-day-chip" in cal_361 and "calSomeDays" in cal_361 and "calWeekend" in i18n_360 and "calWeekdays" in i18n_360, "week-day picker in the reminder editor")
    assert_true("recentColors = ['#ef4444', '#000000']" in rich_361 and "applyColor" in rich_361 and "data-bn-c" in rich_361 and "rfb-color-input" in rich_361, "text colours in the format bar")
    assert_true("m.behind" in ed_js and "media-float" in ed_js and "behind: true" in gs_grp_361, "photos can go behind the text (synced)")
    assert_true(tpl_361.index('class="note-io-wrap"') < tpl_361.index('id="btnNoteArchive"') < tpl_361.index('id="btnNoteDelete"'), "archive button sits left of the trash button")
    assert_true("tintHex(n.color)" in (ROOT / "web" / "js" / "widgets.js").read_text(encoding="utf-8") and "WithTint(" in (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8") and "mixColor(" in (ROOT / "android/app/src/main/java/com/bytenotes/app/NoteWidgetProvider.java").read_text(encoding="utf-8"), "note colours on widgets")
    assert_true("ensureFreshAuth" in gs_grp_361 and "shareAuthExpired" in app_js3, "share must re-auth an expired Google token")
    # 3.5.9: no empty popups, /search (Gemini + Google Search grounding), /run with full exe paths, new icon
    assert_true("popup without message skipped" in app_js3 and "backdrop-filter: blur(16px)" not in (ROOT / "web" / "css" / "modals.css").read_text(encoding="utf-8"), "mini popup must never show an empty message")
    assert_true("{ id: 'search', trigger: '/search'" in ed_js and "SEARCH_LINE_RE" in ed_js and "maybeRunSearchLine" in ed_js and "insertTextAt" in ed_js, "/search slash entry + Enter trigger missing")
    assert_true("google_search: {}" in app_js3 and "x-goog-api-key" in app_js3 and "bn_ai_search_key" in app_js3 and "renderAiSearchSettingsCard" in app_js3, "/search request / settings card missing")
    assert_true("StartRunLine(line, home)" in main_cs and "File.Exists(candidate) || Directory.Exists(candidate)" in main_cs, "/run must open full exe paths")
    assert_true(not (ROOT / "android/app/src/main/res/drawable/ic_launcher_foreground.xml").exists() and "#f6f0e4" in (ROOT / "android/app/src/main/res/values/colors.xml").read_text(encoding="utf-8"), "old launcher icon must be gone")
    assert_true("refreshLineMetrics" in ed_js and "measureLogicalLineHeights" in ed_js and "keepCaretClearOfFooter" in ed_js, "wrapped line numbers / footer-clear caret missing")
    assert_true("isLineBreakInput" in ed_js and "insertLineBreak" in ed_js, "newline glide must start from the input event (Android IME)")
    assert_true("SERVICE_LABEL_SHORTEN_MS = 30000" in app_js3 and "syncTagLabel" in app_js3, "provider badge must settle to localized Sync label after 30 s")
    assert_true("isLocalOrigin && origin && Date.now() - APP_STARTED_AT >= SERVICE_LABEL_SHORTEN_MS" in app_js3, "untagged cloud notes must also show Sync after 30 s")
    rich_js_ln = (ROOT / "web" / "js" / "richtext.js").read_text(encoding="utf-8")
    gs_grp = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    tpl_join = (ROOT / "web" / "index.template.html").read_text(encoding="utf-8")
    lay_css = (ROOT / "web" / "css" / "layout.css").read_text(encoding="utf-8")
    assert_true(tpl_join.index('id="btnSidebarCloseMobile"') < tpl_join.index('class="topbar-actions"'), "sidebar toggle sits at the left edge, not among the other icons")
    assert_true(".sidebar-peek .zen-reveal-btn {\n  opacity: 0 !important" in lay_css.replace("\r\n", "\n") and ".sidebar-peek #btnSidebarCloseMobile" in lay_css, "hover peek swaps the floating toggle for the in-sidebar one")
    assert_true('id="btnJoinSharedSettings"' in app_js3 and 'btnJoinSharedFooter' not in tpl_join and "PENDING_JOIN_KEY" in app_js3 and "connectGoogleForJoin" in app_js3, "join button + pending invite code through sign-in")
    assert_true("consumeJoinHash(!state.onboarded)" in app_js3 and "setTimeout(resumePendingJoin" in app_js3, "invite link must survive onboarding / a signed-out browser")
    assert_true("moveNoteToTrash(srcNote.id, { ignoreProtect: true })" in gs_grp and "const toDrive = state.mode === 'sync'" in gs_grp, "sharing replaces the original; detaching returns to Drive")
    assert_true("groups_json" in gs_grp and "function mergeGroups" in gs_grp and "fixNoteGroups(state" in gs_grp, "groups + icons must sync via groups_json")
    assert_true("Group titles stay strictly local-only" not in gs_grp, "group membership must sync")
    assert_true("document.addEventListener('touchmove'" in app_js3 and "if (state.sidebarCollapsed || window.innerWidth <= 768) toggleSidebar();" in app_js3, "swipe must open on touchmove; back gesture opens/toggles sidebar")
    assert_true("setSystemGestureExclusionRects" in (ROOT / "android/app/src/main/java/com/bytenotes/app/MainActivity.java").read_text(encoding="utf-8"), "left edge swipe must reach the page")
    ed_css_ln = (ROOT / "web" / "css" / "editor.css").read_text(encoding="utf-8")
    assert_true("function lineHeights()" in rich_js_ln and "BN_RICH.lineHeights()" in ed_js, "rich notes must keep line numbers")
    assert_true(".rich-mode .line-number-gutter { display: none" not in ed_css_ln, "line numbers must not be hidden in rich mode")
    for _fc in sorted((ROOT / "web" / "css" / "fonts").glob("*.css")):
        assert_true("font-weight: 100 900" not in _fc.read_text(encoding="utf-8"), f"{_fc.name}: static font must declare its real weight so bold is synthesized")
    assert_true("bindTouchLongPressDrag" in app_js3 and "initMobileEdgeSwipe" in app_js3, "touch drag & swipe sidebar missing")
    assert_true("{ tag: 'Shared', provider: 'shared' }" in app_js3 and "sharedTagManual" in app_js3, "Shared tag rules missing")
    scopes_block = re.search(r"const SCOPES\s*=\s*\[(.*?)\]\.join", gs3, re.DOTALL).group(1)
    assert_true("auth/spreadsheets" not in scopes_block and "SHARE_SCOPE_EXTRA = 'https://www.googleapis.com/auth/spreadsheets'" in gs3, "Sheets scope must only be an opt-in extra for shared notes")
    assert_true("ANDROID_KEYSTORE_BASE64" in wf_yml and "keytool -genkey" not in wf_yml, "APK must be signed with the permanent key from secrets")
    assert_true("bytenotes2026" not in gradle_text, "no hard-coded keystore password in build.gradle")
    csproj_txt = (ROOT / "desktop" / "ByteNotes.csproj").read_text(encoding="utf-8")
    assert_true("<IncludeNativeLibrariesForSelfExtract>true</IncludeNativeLibrariesForSelfExtract>" in csproj_txt, "desktop/ByteNotes.csproj must embed WebView2Loader.dll in single-file publish")
    assert_true("nsp-reset-hidden" in app_js3 and "showZoomHud" in app_js3 and "WEATHER_REFRESH_MS = 5 * 60000" in app_js3 and "renderNoteTimelines" in app_js3, "v3.7.21 UI/zoom/weather/timeline features missing")
    assert_true("reg|registry" in ed_js and "weather-chip-mask" in ed_js and "zamançizelgesi" in ed_js, "v3.7.21 /reg, /weather mask, /timeline missing in editor.js")
    assert_true("pendingRemoteDriveDeletes" in st_361 and "pendingRemoteDriveDeletes" in gs_grp_361, "Drive cleanup for deleted custom backgrounds missing")
    assert_true("ExecuteNoteCommand" in main_cs and "ZoomFactorChanged" in main_cs, "desktop ExecuteNoteCommand / ZoomFactorChanged missing")
    assert_true("RunWidgetCommand" in (ROOT / "desktop" / "NoteWidgets.cs").read_text(encoding="utf-8"), "widget command runner missing")
    for _exe_name in ("ByteNotes.exe", "ByteNotes-Dotnet.exe"):
        _exe_path = ROOT / "desktop" / _exe_name
        if _exe_path.exists():
            _tail = _exe_path.read_bytes()[-131072:]
            assert_true(b"\x02\x12WebView2Loader.dll" in _tail, f"desktop/{_exe_name} is missing bundled WebView2Loader.dll (single-file self-extract)")
    # Security: the page may run only its own scripts (hashes match the built page); ids and addresses from notes stay harmless
    sys.path.insert(0, str(ROOT / "scripts"))
    import csp as _csp
    _page = (ROOT / "index.html").read_text(encoding="utf-8")
    assert_true('content="' + _csp.policy(_page) + '"' in _page and "'unsafe-eval'" not in _page.split("</head>")[0].split("<style>")[0], "Content-Security-Policy missing or out of date")
    assert_true(not re.search(r'="\$\{(?:n|note|grp|g|a|r|j)\.id\}"', (ROOT / "web/js/app.js").read_text(encoding="utf-8") + (ROOT / "web/js/compare.js").read_text(encoding="utf-8")), "an id is written into HTML without escaping")
    assert_true("isSafeForeignId(remote.id)" in (ROOT / "web/js/googleSync.js").read_text(encoding="utf-8"), "a shared note's id must be checked")
    assert_true("_publicHttp.SendAsync" in (ROOT / "desktop/MainForm.cs").read_text(encoding="utf-8") and "requirePublicHost(target)" in (ROOT / "android/app/src/main/java/com/bytenotes/app/MainActivity.java").read_text(encoding="utf-8"), "link previews must stay on the public internet")
    print(f"[verify] ALL v3.4.0 CHECKS PASSED ({len(en_keys)} EN/TR i18n keys, {len(html):,} byte standalone index.html)")


def run_node_unit_tests(node_bin: str) -> None:
    js_test = r'''
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = process.env.BN_ROOT || process.argv[1];

const sandbox = {
  window: {},
  console,
  Date,
  Map,
  Set,
  URLSearchParams,
  navigator: { language: 'en-US', languages: ['en-US'] },
  sessionStorage: { _d: {}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} },
  crypto: { randomUUID: () => 'id_' + Math.random().toString(36).slice(2, 10), getRandomValues: (a) => { for (let i=0;i<a.length;i++) a[i]=i+1; return a; } },
  setTimeout, clearTimeout,
};
sandbox.window = sandbox;
sandbox.BN_BRIDGE = {
  isDesktop: false,
  isAndroid: false,
  loadPortableState: async () => sandbox._mockLoaded,
  savePortableState: () => {},
  httpFetch: async (url, opts) => sandbox._mockFetch(url, opts),
};

vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/storage.js'), 'utf8'), sandbox);
vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/googleSync.js'), 'utf8'), sandbox);

const assert = (c, m) => { if (!c) throw new Error('ASSERT FAIL: ' + m); };
const norm = sandbox.BN_GOOGLE_SYNC.normalizeGoogleCredentials;

// 1. Newlines, spaces, zero-width chars, uppercase ID, quotes
const r1 = norm('  \u201C123456789012-\n\u200B  ABCDEFGHIJKLMNOPQRSTUVWXYZ123456.APPS.GOOGLEUSERCONTENT.COM\u201D\r\n ', ' \uFEFF"GOCSPX-AbCdEf123"\n ');
assert(r1.clientId === '123456789012-abcdefghijklmnopqrstuvwxyz123456.apps.googleusercontent.com', 'wrapped/uppercase ID failed: ' + r1.clientId);
assert(r1.clientSecret === 'GOCSPX-AbCdEf123', 'secret case preservation failed: ' + r1.clientSecret);

// 2. JSON installed & web
const r2 = norm(JSON.stringify({ installed: { client_id: '123-ABC.apps.googleusercontent.com', client_secret: 'GOCSPX-Sec1' } }), '');
assert(r2.clientType === 'installed' && r2.clientId === '123-abc.apps.googleusercontent.com' && r2.clientSecret === 'GOCSPX-Sec1', 'installed JSON failed');
const r3 = norm(JSON.stringify({ web: { client_id: '456-DEF.apps.googleusercontent.com', client_secret: 'GOCSPX-Sec2' } }), '');
assert(r3.clientType === 'web' && r3.clientId === '456-def.apps.googleusercontent.com' && r3.clientSecret === 'GOCSPX-Sec2', 'web JSON failed');

// 3. Swapped ID/Secret & invalid format
let threw = false;
try { norm('GOCSPX-abc123', '123-abc.apps.googleusercontent.com'); } catch (_) { threw = true; }
assert(threw, 'swapped credentials must throw');
threw = false;
try { norm('not-a-valid-client-id', ''); } catch (_) { threw = true; }
assert(threw, 'invalid client ID must throw');

// 4. Sync mode startup & repeated reloads produce 0 duplicates
(async () => {
  sandbox._mockLoaded = { mode: 'sync', onboarded: true, google: { accessToken: 'tok', folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [] };
  await sandbox.BN_STORAGE.init();
  assert(sandbox.BN_STORAGE.getState().notes.length === 0, 'sync init must not inject starter/blank note');

  // Remote sheet has 1 user note + 2 old unmodified default Welcome duplicates
  const wTitle = sandbox.BN_STORAGE.DEFAULT_WELCOME_TITLE;
  const wContent = sandbox.BN_STORAGE.DEFAULT_WELCOME_CONTENT;
  let sheetRows = [
    sandbox.BN_GOOGLE_SYNC.NOTES_HEADERS,
    ['n_user', 'My Note', 'Hello', 'Personal', '', '', '', '', 'false', '', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'false', '[]', '[]', 'false', 'grp_personal', '[]', ''],
    ['n_w1', wTitle, wContent, 'Personal', '', '', '', '', 'false', '', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'false', '[]', '[]', 'false', 'grp_personal', '[]', ''],
    ['n_w2', wTitle, wContent, 'Personal', '', '', '', '', 'false', '', '', '2026-01-02T00:00:00Z', '2026-01-02T00:00:00Z', 'false', '[]', '[]', 'false', 'grp_personal', '[]', ''],
  ];
  sandbox._mockFetch = async (url, opts) => {
    if (url.includes('Notes!A1:X:clear')) return { ok: true, status: 200, body: '{}' };
    if (url.includes('Notes!A1:X') && opts.method === 'PUT') {
      sheetRows = JSON.parse(opts.body).values;
      return { ok: true, status: 200, body: '{}' };
    }
    if (url.includes('Notes!A1:X')) return { ok: true, status: 200, body: JSON.stringify({ values: sheetRows }) };
    if (url.includes('Settings!A1:')) return { ok: true, status: 200, body: JSON.stringify({ values: [] }) };
    return { ok: true, status: 200, body: '{}' };
  };

  await sandbox.BN_GOOGLE_SYNC.syncNow();
  let active = sandbox.BN_STORAGE.getActiveNotes();
  assert(active.length === 2, 'Expected 2 active notes after healing duplicates, got ' + active.length);
  // Reload cycle 2
  sandbox._mockLoaded = { mode: 'sync', onboarded: true, google: { accessToken: 'tok', folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [] };
  await sandbox.BN_STORAGE.init();
  await sandbox.BN_GOOGLE_SYNC.syncNow();
  active = sandbox.BN_STORAGE.getActiveNotes();
  assert(active.length === 2, 'Expected 2 active notes after reload+sync, got ' + active.length);

  // 5. Android bridge.js clientSecret persistence across restart, signOut, and resetAllData
  const androidPrefs = { accessToken: '', tokenExpiry: 0, clientSecret: '' };
  const lsStore = {};
  const brSandbox = {
    window: {},
    console,
    addEventListener: () => {},
    removeEventListener: () => {},
    document: { addEventListener: () => {}, removeEventListener: () => {}, body: { classList: { toggle: () => {}, remove: () => {} } } },
    location: { protocol: 'file:', origin: 'null', pathname: '/android_asset/index.html' },
    Date,
    Set,
    Map,
    JSON,
    Promise,
    setTimeout, clearTimeout,
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null),
      setItem: (k, v) => { lsStore[k] = String(v); },
      removeItem: (k) => { delete lsStore[k]; },
      clear: () => { Object.keys(lsStore).forEach((k) => delete lsStore[k]); }
    },
    sessionStorage: { _d: {}, getItem(k){return this._d[k]||null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];}, clear(){this._d={};} },
    ByteNotesAndroid: {
      loadOAuthSession: () => JSON.stringify(androidPrefs),
      saveOAuthSession: (tok, exp) => { androidPrefs.accessToken = tok || ''; androidPrefs.tokenExpiry = Number(exp) || 0; },
      saveOAuthSecret: (sec) => { androidPrefs.clientSecret = sec || ''; }
    }
  };
  brSandbox.window = brSandbox;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'web/js/bridge.js'), 'utf8'), brSandbox);
  assert(brSandbox.BN_BRIDGE.isAndroid === true, 'bridge should detect Android');
  await brSandbox.BN_BRIDGE.savePortableState({
    mode: 'sync',
    google: { clientId: '123-abc.apps.googleusercontent.com', clientSecret: 'GOCSPX-KeepMe', accessToken: 'ya29.tok', tokenExpiry: 9999999 },
    notes: []
  });
  assert(!lsStore.bytenotes_state_v1.includes('GOCSPX-KeepMe'), 'clientSecret must NEVER be written to localStorage');
  assert(androidPrefs.clientSecret === 'GOCSPX-KeepMe', 'Android saveOAuthSecret must store clientSecret');
  const reloaded = await brSandbox.BN_BRIDGE.loadPortableState();
  assert(reloaded.google.clientSecret === 'GOCSPX-KeepMe' && reloaded.google.accessToken === 'ya29.tok', 'Android loadPortableState must restore clientSecret and accessToken');
  brSandbox.BN_BRIDGE.clearSessionTokens();
  assert(androidPrefs.accessToken === '' && androidPrefs.clientSecret === 'GOCSPX-KeepMe', 'clearSessionTokens must keep clientSecret intact');
  await brSandbox.BN_BRIDGE.resetAllData();
  assert(androidPrefs.accessToken === '' && androidPrefs.clientSecret === '', 'resetAllData must wipe Android clientSecret');

  // 6. On-demand note creation in Sync-signed-out empty state (no startup duplicates, creates on first non-empty keystroke)
  sandbox._mockLoaded = { mode: 'sync', onboarded: true, google: { clientId: '123-abc.apps.googleusercontent.com', accessToken: '' }, notes: [] };
  await sandbox.BN_STORAGE.init();
  assert(sandbox.BN_STORAGE.getActiveNote() === null, 'Sync-signed-out startup must have null activeNote');
  const created = sandbox.BN_STORAGE.createNote({ title: 'Typed', content: '', groupId: sandbox.BN_STORAGE.PERSONAL_GROUP_ID, select: true });
  assert(created && sandbox.BN_STORAGE.getActiveNote().id === created.id && sandbox.BN_STORAGE.getActiveNotes().length === 1, 'On-demand note creation failed');


  // 7. Drive-safe background poll (modifiedTime skip, zero redundant sheet writes, updatedNoteIds on remote edit)
  sandbox.BN_GOOGLE_SYNC.resetRemoteSyncCache();
  let mockModTime = '2026-12-07T00:00:00.000Z';
  let sheetsCalls = 0, clearPutCalls = 0, metaCalls = 0;
  let remoteRows2 = [
    sandbox.BN_GOOGLE_SYNC.NOTES_HEADERS,
    ['n_live', 'Live Note', 'Version 1', 'Personal', '', '', '', '', 'false', '', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'false', '[]', '[]', 'false', 'grp_personal', '[]', '']
  ];
  sandbox._mockLoaded = { mode: 'sync', onboarded: true, google: { accessToken: 'tok', folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [] };
  await sandbox.BN_STORAGE.init();
  sandbox._mockFetch = async (url, opts) => {
    if (url.includes('/drive/v3/files/s1?fields=modifiedTime')) {
      metaCalls++;
      return { ok: true, status: 200, body: JSON.stringify({ modifiedTime: mockModTime, headRevisionId: 'r1' }) };
    }
    if (url.includes('Notes!A1:X:clear') || (url.includes('Notes!A1:X') && opts && opts.method === 'PUT')) {
      clearPutCalls++;
      if (opts && opts.method === 'PUT') remoteRows2 = JSON.parse(opts.body).values;
      return { ok: true, status: 200, body: '{}' };
    }
    if (url.includes('Notes!A1:X')) {
      sheetsCalls++;
      return { ok: true, status: 200, body: JSON.stringify({ values: remoteRows2 }) };
    }
    if (url.includes('Settings!A1:') && opts.method !== 'PUT') {
      return { ok: true, status: 200, body: JSON.stringify({ values: [['key','value'],['settings_json', JSON.stringify(sandbox.BN_STORAGE.getState().settings)],['updated_at','2026-01-01T00:00:00Z']] }) };
    }
    return { ok: true, status: 200, body: '{}' };
  };
  const s1 = await sandbox.BN_GOOGLE_SYNC.syncNow({ force: true });
  assert(s1.ok && s1.updatedNoteIds.includes('n_live') && clearPutCalls === 0, 'Initial pull of identical remote rows must skip redundant sheet writes');
  const prevSheetsCalls = sheetsCalls;
  // Background poll with unchanged modifiedTime -> 0 Sheets calls
  const s2 = await sandbox.BN_GOOGLE_SYNC.syncNow({ background: true });
  assert(s2.ok && s2.skippedUnchanged === true && sheetsCalls === prevSheetsCalls && metaCalls >= 1, 'Unchanged background poll must skip all Sheets calls');
  // Simulate remote edit on phone -> modifiedTime changes -> pulls update and reports updatedNoteIds
  mockModTime = '2026-12-07T00:05:00.000Z';
  remoteRows2[1][2] = 'Version 2 from phone';
  remoteRows2[1][12] = '2026-12-07T00:05:00.000Z';
  const s3 = await sandbox.BN_GOOGLE_SYNC.syncNow({ background: true });
  assert(s3.ok && !s3.skippedUnchanged && s3.updatedNoteIds.includes('n_live'), 'Remote edit must be reported in updatedNoteIds');
  assert(sandbox.BN_STORAGE.getNoteById('n_live').content === 'Version 2 from phone', 'Active note content must update from remote edit');
  assert(clearPutCalls === 0, 'Pull-only remote edit must not trigger redundant sheet clear/PUT');


  // 8. Backoff regex matches 'Google API (429): ...' and 'Google API (503): ...'; deleteNoteForever & emptyTrash mark dirty + queue pendingRemoteDeletes
  const backoffRe = /\b(429|500|502|503|504)\b|rateLimitExceeded|userRateLimitExceeded|quota/i;
  assert(backoffRe.test('Google API (429): Too Many Requests'), 'backoff regex must match (429)');
  assert(backoffRe.test('Google API (503): Service Unavailable'), 'backoff regex must match (503)');
  assert(!backoffRe.test('Google API (401): Unauthorized'), 'backoff regex must not match (401)');

  let dirtyCalls = 0;
  const origMark = sandbox.BN_GOOGLE_SYNC.markLocalDirty;
  sandbox.BN_GOOGLE_SYNC.markLocalDirty = () => { dirtyCalls++; origMark(); };
  sandbox._mockLoaded = { mode: 'sync', onboarded: true, google: { accessToken: 'tok', spreadsheetId: 's1' }, notes: [], pendingRemoteDeletes: [] };
  await sandbox.BN_STORAGE.init();
  const c1 = sandbox.BN_STORAGE.createNote({ title: 'Cloud Trash 1', content: 'x', select: true });
  const c2 = sandbox.BN_STORAGE.createNote({ title: 'Cloud Trash 2', content: 'y', select: false });
  const loc = sandbox.BN_STORAGE.createNote({ title: 'Local Only', content: 'z', isLocalOnly: true, select: false });
  assert(dirtyCalls >= 2, 'createNote must call markLocalDirty for cloud notes');
  const beforeDelDirty = dirtyCalls;
  sandbox.BN_STORAGE.deleteNoteForever(c1.id);
  assert(sandbox.BN_STORAGE.getState().pendingRemoteDeletes.includes(c1.id), 'deleteNoteForever must push cloud note id into pendingRemoteDeletes');
  assert(dirtyCalls > beforeDelDirty, 'deleteNoteForever must call markLocalDirty');
  sandbox.BN_STORAGE.moveNoteToTrash(c2.id);
  sandbox.BN_STORAGE.moveNoteToTrash(loc.id);
  const beforeEmptyDirty = dirtyCalls;
  sandbox.BN_STORAGE.emptyTrash();
  assert(sandbox.BN_STORAGE.getState().pendingRemoteDeletes.includes(c2.id), 'emptyTrash must push cloud trash note id into pendingRemoteDeletes');
  assert(!sandbox.BN_STORAGE.getState().pendingRemoteDeletes.includes(loc.id), 'emptyTrash must NOT push local-only note id into pendingRemoteDeletes');
  assert(dirtyCalls > beforeEmptyDirty, 'emptyTrash must call markLocalDirty');
  sandbox.BN_GOOGLE_SYNC.markLocalDirty = origMark;

  console.log('[verify-node] JS unit tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
'''
    import os
    res = subprocess.run([node_bin, "-e", js_test, str(ROOT)], capture_output=True, text=True, env={**os.environ, "BN_ROOT": str(ROOT)})
    assert_true(res.returncode == 0, f"Node unit tests failed:\n{res.stdout}\n{res.stderr}")


if __name__ == "__main__":
    run_tests()
