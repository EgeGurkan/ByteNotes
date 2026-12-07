#!/usr/bin/env python3
"""
Generate compact modular offline WOFF2 font CSS files under web/css/fonts/*.css.
Subsets Aptos.ttf (local Windows font) and Google Fonts WOFF2s to Latin + Turkish
(U+0020-00FF, U+0100-017F, U+2000-206F, U+20AC) with ZERO external CDN links.
"""
import base64
import io
from pathlib import Path
import re
import textwrap
import urllib.request

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = ROOT / "web" / "css" / "fonts"
TURKISH_UNICODES = (
    list(range(0x0020, 0x0100))
    + list(range(0x0100, 0x0180))
    + list(range(0x2000, 0x2070))
    + [0x20AC]
)


def subset_to_woff2(font_bytes: bytes) -> bytes:
    font = TTFont(io.BytesIO(font_bytes))
    opts = Options()
    opts.flavor = "woff2"
    opts.hinting = False
    opts.layout_features = ["kern", "liga"]
    opts.desubroutinize = False
    subsetter = Subsetter(options=opts)
    subsetter.populate(unicodes=TURKISH_UNICODES)
    subsetter.subset(font)
    out = io.BytesIO()
    font.save(out)
    return out.getvalue()


def write_font_css(filename: str, family: str, woff2_bytes: bytes) -> None:
    b64 = base64.b64encode(woff2_bytes).decode("ascii")
    # Declare the face's real weight. These are static single-weight instances; a
    # "100 900" range makes the browser believe a bold face exists, so it never
    # synthesizes bold and <b>/<strong> render identical to regular text.
    probe = TTFont(io.BytesIO(woff2_bytes))
    if "fvar" in probe:
        axis = next((a for a in probe["fvar"].axes if a.axisTag == "wght"), None)
        weight = f"{int(axis.minValue)} {int(axis.maxValue)}" if axis else "400"
    else:
        weight = str(probe["OS/2"].usWeightClass or 400)
    css = (
        f"/* Bundled offline font: {family} (Latin + Turkish WOFF2, {len(woff2_bytes):,} B) */\n"
        f"@font-face {{\n"
        f"  font-family: '{family}';\n"
        f"  font-style: normal;\n"
        f"  font-weight: {weight};\n"
        f"  font-display: swap;\n"
        f"  src: url('data:font/woff2;base64,{b64}') format('woff2');\n"
        f"}}\n"
    )
    assert "http://" not in css and "https://" not in css
    out_path = FONTS_DIR / filename
    out_path.write_text(css, encoding="utf-8")
    print(f"[fonts] {filename}: raw_woff2={len(woff2_bytes):,} B, css={len(css):,} chars")


def main() -> None:
    FONTS_DIR.mkdir(parents=True, exist_ok=True)
    # Remove legacy monolithic fonts.css if present
    legacy = ROOT / "web" / "css" / "fonts.css"
    if legacy.exists():
        legacy.unlink()

    # 1. Aptos from local Windows Fonts (or Plus Jakarta Sans metric-compatible fallback on Linux CI)
    aptos_written = False
    for candidate in [
        Path(r"C:\Users\Ege\AppData\Local\Microsoft\Windows\Fonts\Aptos.ttf"),
        Path(r"C:\Windows\Fonts\Aptos.ttf"),
    ]:
        if candidate.exists():
            write_font_css("01-aptos.css", "Aptos", subset_to_woff2(candidate.read_bytes()))
            aptos_written = True
            break

    # 2. Fetch full TTFs from Google Fonts and subset to single compact Latin+Turkish WOFF2 each
    families = [
        ("02-caveat.css", "Caveat", "Caveat:wght@500"),
        ("03-inter.css", "Inter", "Inter:wght@400"),
        ("04-jakarta.css", "Plus Jakarta Sans", "Plus+Jakarta+Sans:wght@400"),
        ("05-jetbrains.css", "JetBrains Mono", "JetBrains+Mono:wght@400"),
        ("06-newsreader.css", "Newsreader", "Newsreader:wght@400"),
    ]
    for fname, fam, query in families:
        req = urllib.request.Request(
            f"https://fonts.googleapis.com/css2?family={query}",
            headers={"User-Agent": "Python-urllib/3.10"},
        )
        css = urllib.request.urlopen(req, timeout=20).read().decode("utf-8")
        m = re.search(r"url\((https://[^)]+\.(?:ttf|otf))\)", css)
        if not m:
            raise RuntimeError(f"Could not find TTF URL for {fam}")
        ttf_bytes = urllib.request.urlopen(m.group(1), timeout=20).read()
        woff2 = subset_to_woff2(ttf_bytes)
        write_font_css(fname, fam, woff2)
        if not aptos_written and fam == "Plus Jakarta Sans":
            write_font_css("01-aptos.css", "Aptos", woff2)
            aptos_written = True


if __name__ == "__main__":
    main()
