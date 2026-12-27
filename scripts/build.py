#!/usr/bin/env python3
"""
Byte Notes v2.2 — Standalone Single-File HTML Builder & Compact Simge.png Icon Pipeline
Decodes assets/simge_source.png.b64 via Pillow (CI) or PySide6.QtGui.QImage (local):
  - Windows multi-size desktop/Assets/ByteNotes.ico (16..256 PNG-in-ICO)
  - Web embedded <link rel="icon"> in index.html
  - Android mipmap-{mdpi..xxxhdpi}/ic_launcher.png & ic_launcher_round.png
  - Android drawable-nodpi/ic_launcher_simge.png (192px with ~18% #f6f0e4 safe-zone inset)
"""
import base64
import io
from pathlib import Path
import struct
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import csp

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
SIMGE_B64_PATH = ROOT / "assets" / "simge_source.png.b64"

CSS_FILES = [
    WEB_DIR / "css" / "theme.css",
    WEB_DIR / "css" / "layout.css",
    WEB_DIR / "css" / "editor.css",
    WEB_DIR / "css" / "modals.css",
    WEB_DIR / "css" / "compare.css",
    WEB_DIR / "css" / "typewriter.css",
]

JS_FILES = [
    WEB_DIR / "js" / "i18n.js",
    WEB_DIR / "js" / "icons.js",
    WEB_DIR / "js" / "bridge.js",
    WEB_DIR / "js" / "notelock.js",
    WEB_DIR / "js" / "storage.js",
    WEB_DIR / "js" / "parsers.js",
    WEB_DIR / "js" / "googleSync.js",
    WEB_DIR / "js" / "plugins.js",
    WEB_DIR / "js" / "search.js",
    WEB_DIR / "js" / "editor.js",
    WEB_DIR / "js" / "richtext.js",
    WEB_DIR / "js" / "compare.js",
    WEB_DIR / "js" / "calendar.js",
    WEB_DIR / "js" / "schedule.js",
    WEB_DIR / "js" / "office.js",
    WEB_DIR / "js" / "backgrounds.js",
    WEB_DIR / "js" / "widgets.js",
    WEB_DIR / "js" / "atlas.js",
    WEB_DIR / "js" / "typesounds.js",
    WEB_DIR / "js" / "typewriter.js",
    WEB_DIR / "js" / "app.js",
]

TARGETS = [
    ROOT / "index.html",
    ROOT / "desktop" / "Assets" / "index.html",
    ROOT / "android" / "app" / "src" / "main" / "assets" / "index.html",
]

ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

ANDROID_MIPMAPS = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def _render_icons_pillow(src_png: bytes) -> tuple[dict[int, bytes], dict[int, bytes], bytes]:
    from PIL import Image, ImageDraw

    base = Image.open(io.BytesIO(src_png)).convert("RGBA")
    squares: dict[int, bytes] = {}
    rounds: dict[int, bytes] = {}

    for s in sorted(set(ICO_SIZES + list(ANDROID_MIPMAPS.values()))):
        resized = base.resize((s, s), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        resized.save(buf, format="PNG", optimize=True)
        squares[s] = buf.getvalue()

    for s in ANDROID_MIPMAPS.values():
        resized = base.resize((s, s), Image.Resampling.LANCZOS)
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, s - 1, s - 1), fill=255)
        out = Image.new("RGBA", (s, s), (0, 0, 0, 0))
        out.paste(resized, (0, 0), mask)
        buf = io.BytesIO()
        out.save(buf, format="PNG", optimize=True)
        rounds[s] = buf.getvalue()

    # Adaptive foreground 192x192 with ~18% #f6f0e4 safe-zone inset
    fg_size = 192
    inset = int(round(fg_size * 0.18))
    inner = fg_size - 2 * inset
    fg = Image.new("RGBA", (fg_size, fg_size), (0xF6, 0xF0, 0xE4, 255))
    fg.paste(base.resize((inner, inner), Image.Resampling.LANCZOS), (inset, inset), base.resize((inner, inner), Image.Resampling.LANCZOS))
    fg_buf = io.BytesIO()
    fg.save(fg_buf, format="PNG", optimize=True)
    return squares, rounds, fg_buf.getvalue()


def _render_icons_pyside(src_png: bytes) -> tuple[dict[int, bytes], dict[int, bytes], bytes]:
    from PySide6.QtCore import QBuffer, QIODevice, Qt
    from PySide6.QtGui import QColor, QImage, QPainter, QPainterPath

    base = QImage.fromData(src_png, "PNG")
    if base.isNull():
        raise RuntimeError("Failed to decode simge_source.png.b64 with PySide6")

    def to_png(img: QImage) -> bytes:
        b = QBuffer()
        b.open(QIODevice.OpenModeFlag.WriteOnly)
        img.save(b, "PNG")
        data = bytes(b.data())
        b.close()
        return data

    squares: dict[int, bytes] = {}
    rounds: dict[int, bytes] = {}
    for s in sorted(set(ICO_SIZES + list(ANDROID_MIPMAPS.values()))):
        squares[s] = to_png(base.scaled(s, s, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))

    for s in ANDROID_MIPMAPS.values():
        scaled = base.scaled(s, s, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
        out = QImage(s, s, QImage.Format.Format_ARGB32)
        out.fill(Qt.GlobalColor.transparent)
        p = QPainter(out)
        p.setRenderHint(QPainter.RenderHint.Antialiasing, True)
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
        path = QPainterPath()
        path.addEllipse(0.0, 0.0, float(s), float(s))
        p.setClipPath(path)
        p.drawImage(0, 0, scaled)
        p.end()
        rounds[s] = to_png(out)

    # Adaptive foreground 192x192 with ~18% #f6f0e4 safe-zone inset
    fg_size = 192
    inset = int(round(fg_size * 0.18))
    inner = fg_size - 2 * inset
    fg = QImage(fg_size, fg_size, QImage.Format.Format_ARGB32)
    fg.fill(QColor(0xF6, 0xF0, 0xE4, 255))
    p = QPainter(fg)
    p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    p.drawImage(inset, inset, base.scaled(inner, inner, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation))
    p.end()
    return squares, rounds, to_png(fg)


def render_icons(src_png: bytes) -> tuple[dict[int, bytes], dict[int, bytes], bytes]:
    try:
        return _render_icons_pillow(src_png)
    except ImportError:
        return _render_icons_pyside(src_png)


def build_ico_bytes(squares: dict[int, bytes]) -> bytes:
    frames = [(s, squares[s]) for s in ICO_SIZES]
    count = len(frames)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + count * 16
    entries = bytearray()
    payload = bytearray()
    for s, png in frames:
        w = 0 if s >= 256 else s
        h = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(png), offset))
        payload.extend(png)
        offset += len(png)
    return header + bytes(entries) + bytes(payload)


def generate_platform_icons(squares: dict[int, bytes], rounds: dict[int, bytes], adaptive_fg: bytes) -> None:
    ico_path = ROOT / "desktop" / "Assets" / "ByteNotes.ico"
    ico_path.parent.mkdir(parents=True, exist_ok=True)
    ico_bytes = build_ico_bytes(squares)
    ico_path.write_bytes(ico_bytes)
    print(f"[build] wrote {ico_path} ({len(ico_bytes):,} bytes)")
    # 256 px copy for the README header
    (ROOT / "assets" / "icon.png").write_bytes(squares[256])

    res_dir = ROOT / "android" / "app" / "src" / "main" / "res"
    if res_dir.exists():
        for folder, px in ANDROID_MIPMAPS.items():
            out_dir = res_dir / folder
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / "ic_launcher.png").write_bytes(squares[px])
            (out_dir / "ic_launcher_round.png").write_bytes(rounds[px])
        nodpi = res_dir / "drawable-nodpi"
        nodpi.mkdir(parents=True, exist_ok=True)
        (nodpi / "ic_launcher_simge.png").write_bytes(adaptive_fg)
        print(f"[build] generated Android mipmap + adaptive inset PNG icons ({len(ANDROID_MIPMAPS)} densities)")


def app_version() -> str:
    """Single source of the app version: versionName in android/app/build.gradle (also the release tag vX.Y.Z)."""
    import re
    gradle = (ROOT / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    m = re.search(r'versionName\s+"([0-9]+\.[0-9]+(?:\.[0-9]+)?)"', gradle)
    if not m:
        raise RuntimeError("versionName not found in android/app/build.gradle")
    return m.group(1)


def build() -> None:
    if not SIMGE_B64_PATH.exists():
        raise FileNotFoundError(f"Missing compact icon source: {SIMGE_B64_PATH}")
    src_png = base64.b64decode(SIMGE_B64_PATH.read_text(encoding="utf-8").strip())
    squares, rounds, adaptive_fg = render_icons(src_png)

    template_path = WEB_DIR / "index.template.html"
    template = template_path.read_text(encoding="utf-8")

    font_dir = WEB_DIR / "css" / "fonts"
    font_files = sorted(font_dir.glob("*.css")) if font_dir.exists() else []
    css_chunks = [f"/* --- {p.name} --- */\n" + p.read_text(encoding="utf-8") for p in (font_files + CSS_FILES)]
    inlined_css = "<style>\n" + "\n\n".join(css_chunks) + "\n</style>"

    js_chunks = []
    for p in JS_FILES:
        content = p.read_text(encoding="utf-8").replace("</script>", "<\\/script>")
        js_chunks.append(f"// --- {p.name} ---\n" + content)
    inlined_js = "<script>\n" + "\n\n".join(js_chunks) + "\n</script>"

    favicon_b64 = base64.b64encode(squares[32]).decode("ascii")
    favicon_tag = f'<link rel="icon" type="image/png" href="data:image/png;base64,{favicon_b64}" />'

    compiled = (
        template
        .replace("<!-- INLINE_FAVICON -->", favicon_tag)
        .replace("<!-- INLINE_CSS -->", inlined_css)
        .replace("<!-- INLINE_JS -->", inlined_js)
        .replace("__BN_APP_VERSION__", app_version())
    )
    compiled = csp.apply(compiled)  # last: names the scripts by their final content

    for target in TARGETS:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(compiled, encoding="utf-8")
        print(f"[build] wrote {target} ({len(compiled):,} bytes)")

    generate_platform_icons(squares, rounds, adaptive_fg)


if __name__ == "__main__":
    try:
        build()
    except Exception as exc:
        print(f"::error title=BuildError::{exc}")
        print(f"[build] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
