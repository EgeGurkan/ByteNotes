#!/usr/bin/env python3
"""
Byte Notes — Generate Base64 Icon Bundle from Simge.png using PySide6.QtGui.QImage
Writes plain-text JSON to assets/icons_b64.json so CI and GitHub need zero binary PNGs or Pillow.
"""
import base64
import json
from pathlib import Path
import sys
from PySide6.QtCore import QBuffer, QIODevice, Qt
from PySide6.QtGui import QImage, QPainter, QPainterPath

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = Path(r"C:\Users\Ege\OpenBot\Shared\Transfers\f15b2728-4d59-4eb1-bdff-e8f008e310b1\Simge.png")
OUT_JSON = ROOT / "assets" / "icons_b64.json"

SQUARE_SIZES = [16, 24, 32, 48, 64, 72, 96, 128, 144, 192, 256]
ROUND_SIZES = [48, 72, 96, 144, 192]


def qimage_to_png_b64(img: QImage) -> str:
    buf = QBuffer()
    buf.open(QIODevice.OpenModeFlag.WriteOnly)
    img.save(buf, "PNG")
    data = bytes(buf.data())
    buf.close()
    return base64.b64encode(data).decode("ascii")


def make_round_icon(src: QImage, size: int) -> QImage:
    scaled = src.scaled(size, size, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
    out = QImage(size, size, QImage.Format.Format_ARGB32)
    out.fill(Qt.GlobalColor.transparent)
    painter = QPainter(out)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing, True)
    painter.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform, True)
    path = QPainterPath()
    path.addEllipse(0.0, 0.0, float(size), float(size))
    painter.setClipPath(path)
    painter.drawImage(0, 0, scaled)
    painter.end()
    return out


def main() -> None:
    src_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SRC
    if not src_path.exists():
        raise FileNotFoundError(f"Missing source icon: {src_path}")

    img = QImage(str(src_path))
    if img.isNull():
        raise RuntimeError(f"Failed to load image: {src_path}")

    bundle = {"source": src_path.name, "square": {}, "round": {}}
    for s in SQUARE_SIZES:
        resized = img.scaled(s, s, Qt.AspectRatioMode.KeepAspectRatio, Qt.TransformationMode.SmoothTransformation)
        bundle["square"][str(s)] = qimage_to_png_b64(resized)

    for s in ROUND_SIZES:
        bundle["round"][str(s)] = qimage_to_png_b64(make_round_icon(img, s))

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")
    print(f"[icons] wrote {OUT_JSON} ({OUT_JSON.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
