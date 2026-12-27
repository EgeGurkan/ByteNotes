"""Content-Security-Policy of the single-file app.

The page may run only its own inline scripts (named by their SHA-256) and the pinned JPEG XL decoder: markup that
gets into the page from a note can never run as code. Everything that edits the built page (scripts/build.py,
scripts/inject_web_client.py) must call apply() last, because a changed script has a new hash.
"""
import base64
import hashlib
import re

MARK = "<!-- INLINE_CSP -->"
JXL_BASE = "https://cdn.jsdelivr.net/npm/@jsquash/jxl@1.2.0/"
_META = re.compile(r'<meta http-equiv="Content-Security-Policy" content="[^"]*" />')
_SCRIPT = re.compile(r"<script(?:\s[^>]*)?>(.*?)</script>", re.S | re.I)


def script_hashes(html: str) -> list[str]:
    # The HTML parser turns CRLF into LF before a script is hashed
    text = html.replace("\r\n", "\n").replace("\r", "\n")
    return ["'sha256-" + base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode("ascii") + "'"
            for s in _SCRIPT.findall(text)]


def policy(html: str) -> str:
    return "; ".join([
        "default-src 'none'",
        "script-src " + " ".join(script_hashes(html) + ["'wasm-unsafe-eval'", JXL_BASE]),
        "style-src 'unsafe-inline'",
        "img-src 'self' data: blob: https: http:",
        "font-src data:",
        "media-src data: blob:",
        "connect-src 'self' data: blob: https: http://127.0.0.1:* http://localhost:*",
        "base-uri 'none'",
        "form-action 'none'",
    ])


def apply(html: str) -> str:
    meta = f'<meta http-equiv="Content-Security-Policy" content="{policy(html)}" />'
    if MARK in html:
        return html.replace(MARK, meta, 1)
    if len(_META.findall(html)) != 1:
        raise RuntimeError("Content-Security-Policy tag not found exactly once")
    return _META.sub(lambda _: meta, html, count=1)
