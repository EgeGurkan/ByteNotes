"""Puts the built-in web Google Client ID (repository secret BN_GOOGLE_WEB_CLIENT_ID) into the page that
GitHub Pages serves. Runs only in the Pages deploy on the copied _site/index.html, so the repository's own
index.html keeps the placeholder. A client ID is not a secret (Google shows it in every sign-in address);
web sign-in uses no client secret at all."""
import os, re, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import csp

path = sys.argv[1]
cid = os.environ.get("BN_GOOGLE_WEB_CLIENT_ID", "").strip().lower()
if not cid:
    print("no built-in web client id: manual sign-in only")
    sys.exit(0)
if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*\.apps\.googleusercontent\.com", cid):
    sys.exit("BN_GOOGLE_WEB_CLIENT_ID does not look like a Google OAuth client id")
html = open(path, encoding="utf-8").read()
mark = "%%BN_GOOGLE_WEB_CLIENT_ID%%"
if html.count(mark) != 1:
    sys.exit("placeholder not found exactly once")
open(path, "w", encoding="utf-8").write(csp.apply(html.replace(mark, cid)))
print("built-in web client id injected")
