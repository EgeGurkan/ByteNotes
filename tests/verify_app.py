#!/usr/bin/env python3
"""
Byte Notes — Automated Verification Suite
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
    assert_true("<!-- INLINE_CSS -->" not in html and "<!-- INLINE_JS -->" not in html, "Unreplaced template markers")
    assert_true("<script src=" not in html and '<link rel="stylesheet"' not in html, "External script/css links found")

    i18n_js = (ROOT / "web" / "js" / "i18n.js").read_text(encoding="utf-8")
    en_keys = extract_i18n_keys(i18n_js, "en")
    tr_keys = extract_i18n_keys(i18n_js, "tr")
    missing_in_tr = en_keys - tr_keys
    missing_in_en = tr_keys - en_keys
    assert_true(not missing_in_tr, f"Missing TR i18n keys: {sorted(missing_in_tr)}")
    assert_true(not missing_in_en, f"Missing EN i18n keys: {sorted(missing_in_en)}")
    assert_true(len(en_keys) >= 100, f"Expected >= 100 i18n keys, found {len(en_keys)}")

    parsers_js = (ROOT / "web" / "js" / "parsers.js").read_text(encoding="utf-8")
    for fn in [
        "parseGoogleKeep",
        "parseOneNote",
        "parseAppleNotes",
        "parseNotion",
        "parseObsidian",
        "parseJoplinJexBuffer",
        "parseEvernoteEnex",
    ]:
        assert_true(fn in parsers_js, f"Missing parser function: {fn}")

    plugins_js = (ROOT / "web" / "js" / "plugins.js").read_text(encoding="utf-8")
    for pid in ["google_keep", "onenote", "apple_notes", "notion", "obsidian", "joplin", "evernote"]:
        assert_true(f"id: '{pid}'" in plugins_js, f"Missing plugin provider: {pid}")

    gsync_js = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    assert_true("isExternal ? '' : (note.content || '')" in gsync_js, "External service empty-content rule missing")
    assert_true("ByteNotes" in gsync_js and "Notes!A1:N" in gsync_js, "ByteNotes Drive/Sheet contract missing")

    app_js = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    for needle in [
        "switchLocalBody",
        "testSyncErrorBtn",
        "Alt+Space",
        "btnHotkeyRecorder",
        "chkTray",
        "resetNoteStyleBtn",
        "oauthCallback",
        "initDesktopResizeGrips",
        "openFolderPickerDialog",
        "fontSizeVal",
    ]:
        assert_true(needle in app_js, f"Missing feature hook in app.js: {needle}")

    for density in ["mipmap-mdpi", "mipmap-hdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi"]:
        for icon_name in ["ic_launcher.png", "ic_launcher_round.png"]:
            icon_path = ROOT / "android" / "app" / "src" / "main" / "res" / density / icon_name
            assert_true(icon_path.exists() and icon_path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n", f"Invalid PNG: {icon_path}")

    main_cs = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")
    assert_true("appassets.bytenotes.local" in main_cs and "SetVirtualHostNameToFolderMapping" in main_cs, "Missing WebView2 virtual host mapping")
    assert_true("resize-se" in main_cs and "TimeSpan.FromMinutes(3)" in main_cs, "Missing resize grips or OAuth timeout")
    assert_true("/content" in plugins_js and "onenote" in plugins_js, "Missing OneNote PATCH push")

    for rel in [
        "desktop/ByteNotes.csproj",
        "desktop/MainForm.cs",
        "desktop/NativeMethods.cs",
        "desktop/Program.cs",
        "android/settings.gradle",
        "android/build.gradle",
        "android/app/build.gradle",
        "android/app/src/main/AndroidManifest.xml",
        "android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml",
        "android/app/src/main/java/com/bytenotes/app/MainActivity.java",
        ".github/workflows/build-apk.yml",
    ]:
        assert_true((ROOT / rel).exists(), f"Missing project file: {rel}")

    print(f"[verify] ALL CHECKS PASSED ({len(en_keys)} EN/TR i18n keys, {len(html):,} byte standalone index.html)")


if __name__ == "__main__":
    run_tests()
