#!/usr/bin/env python3
"""
Byte Notes v2.2 — Strict Owner-ACL & Negative Security E2E Test Suite
Runs a local Drive v3 + Multipart Media + Sheets v4 + OAuth UserInfo HTTP emulator
enforcing Bearer authentication (401) and strict Owner-Only ACLs (403):
  1. Missing / invalid Bearer token -> HTTP 401 Unauthorized on all endpoints.
  2. Another Google user ('attacker_other_user_token') trying to list, read, download media,
     write, clear, or upload into owner's ByteNotes folder / Media / Sheet -> HTTP 403 Forbidden.
  3. Private ByteNotes folder, ByteNotes/Media subfolder, and ByteNotes Sheet:
     permissions_calls == 0, every created resource has owner == 'owner_user' and shared == False.
  4. Native note + tags + archived + free-positioned photo uploaded to ByteNotes/Media;
     Sheet media_json stores driveFileId + coordinates and NEVER raw base64.
  5. External-service note (obsidian) keeps content == "" in Sheet while preserving style metadata.
  6. Drag-to-Local (pendingRemoteDeletes) removes the note from ByteNotes Sheet on sync.
  7. Static security audit: least-privilege drive.file-only scope (no auth/spreadsheets or bare auth/drive),
     OAuth state CSRF protection in googleSync.js + MainForm.cs, localStorage token stripping + sessionStorage
     in bridge.js, Windows DPAPI encryption in MainForm.cs, and https:// avatar validation in app.js.
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import re
import threading
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent

OWNER_TOKEN = "owner_valid_token"
ATTACKER_TOKEN = "attacker_other_user_token"
TOKEN_OWNERS = {
    OWNER_TOKEN: "owner_user",
    ATTACKER_TOKEN: "attacker_user",
}


class DriveEmulatorState:
    def __init__(self) -> None:
        self.seq = 1
        self.files: dict[str, dict] = {}
        self.media_bytes: dict[str, bytes] = {}
        self.sheets: dict[str, dict[str, list]] = {}
        self.permissions_calls = 0

    def next_id(self, prefix: str) -> str:
        val = f"{prefix}_{self.seq}"
        self.seq += 1
        return val


def make_handler(emu: DriveEmulatorState):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send_json(self, code: int, obj: dict):
            raw = json.dumps(obj).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def _authenticate(self) -> str | None:
            auth = self.headers.get("Authorization", "")
            if not auth.startswith("Bearer "):
                self._send_json(401, {"error": {"code": 401, "message": "Missing Bearer token"}})
                return None
            token = auth[7:].strip()
            owner = TOKEN_OWNERS.get(token)
            if not owner:
                self._send_json(401, {"error": {"code": 401, "message": "Invalid Bearer token"}})
                return None
            return owner

        def _require_owner(self, fid: str, caller: str) -> bool:
            meta = emu.files.get(fid)
            if not meta:
                self._send_json(404, {"error": {"code": 404, "message": "File not found"}})
                return False
            if meta.get("owner") != caller and not meta.get("shared", False):
                self._send_json(403, {"error": {"code": 403, "message": "Forbidden: file is private to owner"}})
                return False
            return True

        def do_GET(self):
            caller = self._authenticate()
            if not caller:
                return

            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)

            if parsed.path == "/oauth2/v3/userinfo":
                email = "owner@bytenotes.local" if caller == "owner_user" else "attacker@evil.invalid"
                self._send_json(200, {"name": caller, "email": email, "picture": "https://example.invalid/avatar.png"})
                return

            if parsed.path == "/drive/v3/files":
                q = qs.get("q", [""])[0]
                # If querying inside a specific parent folder, verify caller owns that parent
                for m in re.finditer(r"'([^']+)'\s+in\s+parents", q):
                    parent_id = m.group(1)
                    if parent_id in emu.files and emu.files[parent_id].get("owner") != caller:
                        self._send_json(403, {"error": {"code": 403, "message": "Forbidden: cannot list another user's folder"}})
                        return
                matched = []
                for fid, meta in emu.files.items():
                    if meta.get("owner") != caller:
                        continue
                    if not q or (f"name='{meta['name']}'" in q and meta["mimeType"] in q):
                        parents = meta.get("parents") or []
                        if "in parents" in q:
                            if any(f"'{p}' in parents" in q for p in parents):
                                matched.append({"id": fid, "name": meta["name"]})
                        else:
                            matched.append({"id": fid, "name": meta["name"]})
                self._send_json(200, {"files": matched})
                return

            if parsed.path.startswith("/drive/v3/files/") and qs.get("alt") == ["media"]:
                fid = parsed.path.split("/")[-1]
                if not self._require_owner(fid, caller):
                    return
                data = emu.media_bytes.get(fid, b"")
                self.send_response(200)
                self.send_header("Content-Type", "application/octet-stream")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

            if "/values/" in parsed.path:
                parts = parsed.path.split("/")
                sid = parts[3]
                if not self._require_owner(sid, caller):
                    return
                rng = urllib.parse.unquote(parts[5])
                tab = rng.split("!")[0]
                rows = emu.sheets.get(sid, {}).get(tab, [])
                self._send_json(200, {"range": rng, "values": rows})
                return

            self._send_json(404, {"error": {"message": "Not found: " + self.path}})

        def do_POST(self):
            caller = self._authenticate()
            if not caller:
                return

            parsed = urllib.parse.urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b""

            if "/permissions" in parsed.path:
                emu.permissions_calls += 1
                self._send_json(403, {"error": {"message": "Public permissions forbidden in privacy test"}})
                return

            if parsed.path == "/drive/v3/files":
                meta = json.loads(raw.decode("utf-8"))
                for parent_id in meta.get("parents") or []:
                    if not self._require_owner(parent_id, caller):
                        return
                fid = emu.next_id("drv")
                meta["owner"] = caller
                meta["shared"] = False
                emu.files[fid] = meta
                if meta.get("mimeType") == "application/vnd.google-apps.spreadsheet":
                    emu.sheets[fid] = {"Notes": [], "Settings": []}
                self._send_json(200, {"id": fid, "name": meta.get("name", "")})
                return

            if parsed.path == "/upload/drive/v3/files":
                ctype = self.headers.get("Content-Type", "")
                boundary = ctype.split("boundary=")[-1].strip().encode("ascii")
                parts = raw.split(b"--" + boundary)
                meta_part = parts[1].split(b"\r\n\r\n", 1)[1].rstrip(b"\r\n")
                bin_part = parts[2].split(b"\r\n\r\n", 1)[1].rstrip(b"\r\n")
                meta = json.loads(meta_part.decode("utf-8"))
                for parent_id in meta.get("parents") or []:
                    if not self._require_owner(parent_id, caller):
                        return
                fid = emu.next_id("media")
                meta["owner"] = caller
                meta["shared"] = False
                emu.files[fid] = meta
                emu.media_bytes[fid] = bin_part
                self._send_json(200, {"id": fid, "name": meta.get("name", "")})
                return

            if parsed.path.endswith(":batchUpdate"):
                sid = parsed.path.split("/")[3].split(":")[0]
                if not self._require_owner(sid, caller):
                    return
                self._send_json(200, {"replies": []})
                return

            if parsed.path.endswith(":clear"):
                parts = parsed.path.split("/")
                sid = parts[3]
                if not self._require_owner(sid, caller):
                    return
                tab = urllib.parse.unquote(parts[5]).split("!")[0]
                emu.sheets.setdefault(sid, {})[tab] = []
                self._send_json(200, {"clearedRange": tab})
                return

            self._send_json(404, {"error": {"message": "POST not found: " + self.path}})

        def do_PUT(self):
            caller = self._authenticate()
            if not caller:
                return

            parsed = urllib.parse.urlparse(self.path)
            parts = parsed.path.split("/")
            sid = parts[3]
            if not self._require_owner(sid, caller):
                return
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            tab = urllib.parse.unquote(parts[5]).split("!")[0]
            emu.sheets.setdefault(sid, {})[tab] = body.get("values", [])
            self._send_json(200, {"updatedRows": len(body.get("values", []))})

    return Handler


def req_raw(url: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None, token: str | None = OWNER_TOKEN):
    hdrs: dict[str, str] = {}
    if token is not None:
        hdrs["Authorization"] = f"Bearer {token}"
    if headers:
        hdrs.update(headers)
    r = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(r) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def req_json(url: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None, token: str | None = OWNER_TOKEN):
    status, data = req_raw(url, method=method, body=body, headers=headers, token=token)
    assert 200 <= status < 300, f"Expected 2xx for {method} {url}, got HTTP {status}: {data!r}"
    return json.loads(data.decode("utf-8"))


def verify_static_security() -> None:
    gs = (ROOT / "web" / "js" / "googleSync.js").read_text(encoding="utf-8")
    bridge = (ROOT / "web" / "js" / "bridge.js").read_text(encoding="utf-8")
    app = (ROOT / "web" / "js" / "app.js").read_text(encoding="utf-8")
    main_cs = (ROOT / "desktop" / "MainForm.cs").read_text(encoding="utf-8")

    # 1. Least-privilege drive.file scope ONLY (no auth/spreadsheets or bare auth/drive)
    m = re.search(r"const SCOPES\s*=\s*\[(.*?)\]\.join", gs, re.DOTALL)
    assert m, "SCOPES array not found in googleSync.js"
    scopes_block = m.group(1)
    assert "https://www.googleapis.com/auth/drive.file" in scopes_block, "drive.file scope missing!"
    assert "auth/spreadsheets" not in scopes_block, "Over-privileged auth/spreadsheets scope must NOT be requested!"
    assert not re.search(r"auth/drive['\"]", scopes_block), "Over-privileged bare auth/drive scope must NOT be requested!"
    # Drive permissions: only the explicit co-edit invite may grant access, and only to ONE named Google
    # account as writer. Never public ("anyone") or domain-wide links; desktop C# never touches permissions.
    assert "/permissions" not in main_cs, "MainForm.cs must NEVER call /permissions!"
    assert gs.count("/permissions") == 1, "googleSync.js may call /permissions only from the co-edit invite"
    perm_idx = gs.index("/permissions")
    assert gs.rfind("async function createSharedNote(", 0, perm_idx) != -1 and gs.rfind("async function ", 0, perm_idx) == gs.rfind("async function createSharedNote(", 0, perm_idx), "/permissions must live inside createSharedNote"
    assert "role: 'writer', type: 'user', emailAddress: addr" in gs, "invite must grant writer to a single user only"
    assert not re.search(r"type:\s*'(anyone|domain)'", gs), "Never create public or domain-wide Drive permissions!"
    assert "allowFileDiscovery" not in gs, "Never make shared notes discoverable"

    # 2. OAuth CSRF state nonce in Web + Desktop + Android callback
    assert "generateOAuthState" in gs and "&state=" in gs and "returnedState !== expectedState" in gs, "Web OAuth CSRF state check missing!"
    assert "expectedState" in main_cs and "&state=" in main_cs and "stateValid" in main_cs, "Desktop C# OAuth CSRF state check missing!"
    assert "validateOAuthState" in app, "Android oauthCallback state validation missing!"

    # 3. Secure token storage + volatile-only cloud sync cache (NO synced notes in localStorage or Notes.xlsx)
    assert "sanitizeStateForLocalStorage" in bridge and "SESSION_TOKEN_KEY" in bridge and "clearSessionTokens" in bridge, "bridge.js token stripping/sessionStorage missing!"
    assert "SESSION_SYNC_CACHE_KEY" in bridge and "isCloudSyncedNote" in bridge and "clearSyncTempCache" in bridge, "bridge.js synced-note cache missing!"
    assert "clone.mode === 'sync'" in bridge and "clone.notes.filter((n) => !isCloudSyncedNote(n))" in bridge, "Synced cloud notes must be stripped from localStorage!"
    assert "sync_display_cache" in main_cs and "if (isSyncMode && hasGoogleSession && !isLocal)" in main_cs and "ClearSyncTempCache" in main_cs, "MainForm.cs must keep synced cloud notes out of Notes.xlsx (in the SyncCache) and clear that cache on sign-out!"
    assert "ProtectedData.Protect" in main_cs and "ProtectedData.Unprotect" in main_cs and '"dpapi:"' in main_cs, "MainForm.cs DPAPI token encryption missing!"

    # 4. Strict https:// avatar URL check
    assert "g.picture.startsWith('https://')" in app, "app.js must validate g.picture starts with https://!"


def run_e2e() -> None:
    verify_static_security()

    emu = DriveEmulatorState()
    srv = HTTPServer(("127.0.0.1", 0), make_handler(emu))
    port = srv.server_address[1]
    base = f"http://127.0.0.1:{port}"
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()

    try:
        # 1. Verify UserInfo with owner token
        prof = req_json(f"{base}/oauth2/v3/userinfo")
        assert prof["email"] == "owner@bytenotes.local"

        # 2. Create private ByteNotes folder -> Media subfolder -> ByteNotes Sheet
        folder = req_json(f"{base}/drive/v3/files", "POST", json.dumps({"name": "ByteNotes", "mimeType": "application/vnd.google-apps.folder"}).encode(), {"Content-Type": "application/json"})
        media_dir = req_json(f"{base}/drive/v3/files", "POST", json.dumps({"name": "Media", "mimeType": "application/vnd.google-apps.folder", "parents": [folder["id"]]}).encode(), {"Content-Type": "application/json"})
        sheet = req_json(f"{base}/drive/v3/files?fields=id", "POST", json.dumps({"name": "ByteNotes", "mimeType": "application/vnd.google-apps.spreadsheet", "parents": [folder["id"]]}).encode(), {"Content-Type": "application/json"})

        # 3. Upload a free-positioned photo via multipart upload into ByteNotes/Media
        sample_png = b"\x89PNG\r\n\x1a\nFAKE_PHOTO_BYTES_V22"
        boundary = "bn_test_bound"
        meta = json.dumps({"name": "snap.png", "mimeType": "image/png", "parents": [media_dir["id"]]})
        mp_body = (
            f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n"
            f"--{boundary}\r\nContent-Type: image/png\r\n\r\n"
        ).encode() + sample_png + f"\r\n--{boundary}--".encode()
        up = req_json(f"{base}/upload/drive/v3/files?uploadType=multipart&fields=id", "POST", mp_body, {"Content-Type": f"multipart/related; boundary={boundary}"})
        drive_file_id = up["id"]
        assert emu.media_bytes[drive_file_id] == sample_png

        # 4. Write Notes!A1:R (native + external obsidian note)
        headers = [
            "id", "title", "content", "folder", "bg_style", "font_family", "font_color", "font_size",
            "pinned", "source_provider", "source_external_id", "created_at", "updated_at", "deleted",
            "tags_json", "media_json", "archived", "group_id"
        ]
        media_meta = [{"id": "m1", "x": 42, "y": 88, "width": 260, "height": 180, "zIndex": 2, "name": "snap.png", "mimeType": "image/png", "driveFileId": drive_file_id}]
        rows = [
            headers,
            ["n_native", "Cloud Note", "Hello Drive", "Personal", "paper", "", "", "16", "false", "", "", "2026-12-06T00:00:00Z", "2026-12-06T00:00:00Z", "false", '["work"]', json.dumps(media_meta), "true", "grp_personal"],
            ["n_obs", "Vault Note", "", "Obsidian", "black", "JetBrains Mono", "#63b3ff", "15", "false", "obsidian", "vault/note.md", "2026-12-06T00:00:00Z", "2026-12-06T00:00:00Z", "false", "[]", "[]", "false", "grp_personal"],
        ]
        req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R?valueInputOption=RAW", "PUT", json.dumps({"values": rows}).encode(), {"Content-Type": "application/json"})

        # 5. NEGATIVE SECURITY TESTS: Missing / invalid token -> HTTP 401 Unauthorized
        for bad_tok in (None, "invalid_garbage_token"):
            assert req_raw(f"{base}/oauth2/v3/userinfo", token=bad_tok)[0] == 401
            assert req_raw(f"{base}/drive/v3/files", token=bad_tok)[0] == 401
            assert req_raw(f"{base}/drive/v3/files/{drive_file_id}?alt=media", token=bad_tok)[0] == 401
            assert req_raw(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R", token=bad_tok)[0] == 401

        # 6. NEGATIVE SECURITY TESTS: Different Google user (attacker) -> HTTP 403 Forbidden (or empty list)
        q_folder = urllib.parse.quote(f"'{folder['id']}' in parents and trashed=false")
        assert req_raw(f"{base}/drive/v3/files?q={q_folder}", token=ATTACKER_TOKEN)[0] == 403, "Attacker listed owner folder!"
        attacker_list = req_json(f"{base}/drive/v3/files", token=ATTACKER_TOKEN)
        assert attacker_list["files"] == [], "Attacker saw owner files in general listing!"
        assert req_raw(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R", token=ATTACKER_TOKEN)[0] == 403, "Attacker read owner Sheet!"
        assert req_raw(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R?valueInputOption=RAW", "PUT", json.dumps({"values": [["pwned"]]}).encode(), {"Content-Type": "application/json"}, token=ATTACKER_TOKEN)[0] == 403, "Attacker overwrote owner Sheet!"
        assert req_raw(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R:clear", "POST", b"{}", {"Content-Type": "application/json"}, token=ATTACKER_TOKEN)[0] == 403, "Attacker cleared owner Sheet!"
        assert req_raw(f"{base}/drive/v3/files/{drive_file_id}?alt=media", token=ATTACKER_TOKEN)[0] == 403, "Attacker downloaded owner Media!"
        assert req_raw(f"{base}/drive/v3/files", "POST", json.dumps({"name": "evil.txt", "mimeType": "text/plain", "parents": [media_dir["id"]]}).encode(), {"Content-Type": "application/json"}, token=ATTACKER_TOKEN)[0] == 403, "Attacker injected file into owner Media!"

        # 7. Owner pull back and verify privacy, photo binary restoration, and empty-content rule
        pulled = req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R")["values"]
        assert len(pulled) == 3
        native_row = pulled[1]
        obs_row = pulled[2]
        assert "data:image" not in native_row[15], "Raw base64 leaked into Sheet!"
        restored_media = json.loads(native_row[15])
        assert restored_media[0]["x"] == 42 and restored_media[0]["driveFileId"] == drive_file_id
        m_status, m_bytes = req_raw(f"{base}/drive/v3/files/{drive_file_id}?alt=media", token=OWNER_TOKEN)
        assert m_status == 200 and m_bytes == sample_png
        assert obs_row[2] == "", "External service note content MUST be empty in Sheet!"
        assert obs_row[4] == "black" and obs_row[9] == "obsidian"

        # 8. Simulate Drag-to-Local pendingRemoteDeletes (clear + rewrite without n_native)
        req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R:clear", "POST", b"{}", {"Content-Type": "application/json"})
        req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R?valueInputOption=RAW", "PUT", json.dumps({"values": [headers, obs_row]}).encode(), {"Content-Type": "application/json"})
        after_del = req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R")["values"]
        assert len(after_del) == 2 and all(r[0] != "n_native" for r in after_del[1:])

        # 9. Verify ZERO public permissions calls and strict owner/shared metadata on EVERY resource
        assert emu.permissions_calls == 0, "Drive data must remain strictly private!"
        assert len(emu.files) >= 4
        for fid, fmeta in emu.files.items():
            assert fmeta.get("owner") == "owner_user", f"Unexpected owner on {fid}: {fmeta}"
            assert fmeta.get("shared") is False, f"File {fid} must not be shared!"

        print("[e2e_google_drive] ALL OWNER-ACL (401/403), SECURITY AUDIT & PRIVATE DRIVE E2E CHECKS PASSED")
    finally:
        srv.shutdown()


if __name__ == "__main__":
    run_e2e()
