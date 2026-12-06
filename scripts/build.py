#!/usr/bin/env python3
"""
Byte Notes — Standalone Single-File HTML Builder & Android Mipmap PNG Generator
Inlines modular web/css/* and web/js/* into a zero-external-dependency index.html,
copies it to desktop + android assets, and generates valid PNG launcher icons for
Android API 24+ (mdpi..xxxhdpi) using pure Python stdlib (zlib + struct).
"""
from pathlib import Path
import struct
import sys
import zlib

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

ANDROID_MIPMAPS = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _render_icon_png(size: int, round_mask: bool) -> bytes:
    """Render a crisp Byte Notes RGBA PNG icon (dark slate + accent card + lines)."""
    bg = (24, 32, 43, 255)
    accent = (99, 179, 255, 255)
    line_col = (20, 25, 32, 255)
    trans = (0, 0, 0, 0)

    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    radius = size * 0.48
    card_l = int(size * 0.24)
    card_r = int(size * 0.76)
    card_t = int(size * 0.24)
    card_b = int(size * 0.76)
    l1_y0, l1_y1 = int(size * 0.36), int(size * 0.42)
    l2_y0, l2_y1 = int(size * 0.48), int(size * 0.54)
    l3_y0, l3_y1 = int(size * 0.60), int(size * 0.66)
    lx0 = int(size * 0.32)

    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            if round_mask and ((x - cx) ** 2 + (y - cy) ** 2) > (radius ** 2):
                px = trans
            elif card_l <= x <= card_r and card_t <= y <= card_b:
                if (l1_y0 <= y <= l1_y1 and lx0 <= x <= int(size * 0.68)) or \
                   (l2_y0 <= y <= l2_y1 and lx0 <= x <= int(size * 0.62)) or \
                   (l3_y0 <= y <= l3_y1 and lx0 <= x <= int(size * 0.52)):
                    px = line_col
                else:
                    px = accent
            else:
                px = bg
            raw.extend(px)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def generate_android_icons() -> None:
    res_dir = ROOT / "android" / "app" / "src" / "main" / "res"
    if not res_dir.exists():
        return
    for folder, px in ANDROID_MIPMAPS.items():
        out_dir = res_dir / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "ic_launcher.png").write_bytes(_render_icon_png(px, round_mask=False))
        (out_dir / "ic_launcher_round.png").write_bytes(_render_icon_png(px, round_mask=True))
    print(f"[build] generated Android mipmap PNG icons ({len(ANDROID_MIPMAPS)} densities)")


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

    generate_android_icons()


if __name__ == "__main__":
    try:
        build()
    except Exception as exc:
        print(f"[build] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
