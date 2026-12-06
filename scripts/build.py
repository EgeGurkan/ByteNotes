#!/usr/bin/env python3
"""
Byte Notes — Standalone Single-File HTML Builder
Inlines modular web/css/* and web/js/* into a zero-external-dependency index.html
and copies it to:
  - <repo>/index.html
  - <repo>/desktop/Assets/index.html
  - <repo>/android/app/src/main/assets/index.html
"""
from pathlib import Path
import shutil
import sys

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"

CSS_FILES = [
    WEB_DIR / "css" / "theme.css",
    WEB_DIR / "css" / "layout.css",
    WEB_DIR / "css" / "editor.css",
    WEB_DIR / "css" / "modals.css",
]

JS_FILES = [
    WEB_DIR / "js" / "i18n.js",
    WEB_DIR / "js" / "bridge.js",
    WEB_DIR / "js" / "storage.js",
    WEB_DIR / "js" / "parsers.js",
    WEB_DIR / "js" / "googleSync.js",
    WEB_DIR / "js" / "plugins.js",
    WEB_DIR / "js" / "search.js",
    WEB_DIR / "js" / "editor.js",
    WEB_DIR / "js" / "app.js",
]

TARGETS = [
    ROOT / "index.html",
    ROOT / "desktop" / "Assets" / "index.html",
    ROOT / "android" / "app" / "src" / "main" / "assets" / "index.html",
]


def build() -> None:
    template_path = WEB_DIR / "index.template.html"
    if not template_path.exists():
        raise FileNotFoundError(f"Missing template: {template_path}")

    template = template_path.read_text(encoding="utf-8")

    css_chunks = []
    for p in CSS_FILES:
        css_chunks.append(f"/* --- {p.name} --- */\n" + p.read_text(encoding="utf-8"))
    inlined_css = "<style>\n" + "\n\n".join(css_chunks) + "\n</style>"

    js_chunks = []
    for p in JS_FILES:
        content = p.read_text(encoding="utf-8").replace("</script>", "<\\/script>")
        js_chunks.append(f"// --- {p.name} ---\n" + content)
    inlined_js = "<script>\n" + "\n\n".join(js_chunks) + "\n</script>"

    if "<!-- INLINE_CSS -->" not in template or "<!-- INLINE_JS -->" not in template:
        raise ValueError("Template missing <!-- INLINE_CSS --> or <!-- INLINE_JS --> markers.")

    compiled = template.replace("<!-- INLINE_CSS -->", inlined_css).replace("<!-- INLINE_JS -->", inlined_js)

    for target in TARGETS:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(compiled, encoding="utf-8")
        print(f"[build] wrote {target} ({len(compiled):,} bytes)")


if __name__ == "__main__":
    try:
        build()
    except Exception as exc:
        print(f"[build] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
