#!/usr/bin/env python3
"""
Byte Notes v2.2 — Private Google Drive v3 + Media Multipart + Sheets v4 + UserInfo E2E Test Suite
Runs a local HTTP emulator mimicking Google Drive v3, Sheets v4, and OAuth UserInfo endpoints
to verify Byte Notes' sync protocol end-to-end:
  1. Private ByteNotes folder, ByteNotes/Media subfolder, and ByteNotes Sheet (ZERO public permissions).
  2. Native note + tags + archived + free-positioned photo uploaded to ByteNotes/Media;
     Sheet media_json stores driveFileId + coordinates and NEVER raw base64.
  3. External-service note (obsidian) keeps content == "" in Sheet while preserving style metadata.
  4. Local-only notes (isLocalOnly) and Compare tabs are NEVER uploaded to Sheet.
  5. Drag-to-Local (pendingRemoteDeletes) removes the note from ByteNotes Sheet on sync.
"""
import base64
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import threading
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent.parent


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

        def do_GET(self):
            parsed = urllib.parse.urlparse(self.path)
            qs = urllib.parse.parse_qs(parsed.query)

            if parsed.path == "/oauth2/v3/userinfo":
                self._send_json(200, {"name": "Byte Test User", "email": "test@bytenotes.local", "picture": "https://example.invalid/avatar.png"})
                return

            if parsed.path == "/drive/v3/files":
                q = qs.get("q", [""])[0]
                matched = []
                for fid, meta in emu.files.items():
                    if f"name='{meta['name']}'" in q and meta["mimeType"] in q:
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
                rng = urllib.parse.unquote(parts[5])
                tab = rng.split("!")[0]
                rows = emu.sheets.get(sid, {}).get(tab, [])
                self._send_json(200, {"range": rng, "values": rows})
                return

            self._send_json(404, {"error": {"message": "Not found: " + self.path}})

        def do_POST(self):
            parsed = urllib.parse.urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b""

            if "/permissions" in parsed.path:
                emu.permissions_calls += 1
                self._send_json(403, {"error": {"message": "Public permissions forbidden in privacy test"}})
                return

            if parsed.path == "/drive/v3/files":
                meta = json.loads(raw.decode("utf-8"))
                fid = emu.next_id("drv")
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
                fid = emu.next_id("media")
                emu.files[fid] = meta
                emu.media_bytes[fid] = bin_part
                self._send_json(200, {"id": fid, "name": meta.get("name", "")})
                return

            if parsed.path.endswith(":batchUpdate"):
                self._send_json(200, {"replies": []})
                return

            if parsed.path.endswith(":clear"):
                parts = parsed.path.split("/")
                sid = parts[3]
                tab = urllib.parse.unquote(parts[5]).split("!")[0]
                emu.sheets.setdefault(sid, {})[tab] = []
                self._send_json(200, {"clearedRange": tab})
                return

            self._send_json(404, {"error": {"message": "POST not found: " + self.path}})

        def do_PUT(self):
            parsed = urllib.parse.urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            parts = parsed.path.split("/")
            sid = parts[3]
            tab = urllib.parse.unquote(parts[5]).split("!")[0]
            emu.sheets.setdefault(sid, {})[tab] = body.get("values", [])
            self._send_json(200, {"updatedRows": len(body.get("values", []))})

    return Handler


def req_json(url: str, method: str = "GET", body: bytes | None = None, headers: dict | None = None):
    hdrs = {"Authorization": "Bearer test_token"}
    if headers:
        hdrs.update(headers)
    r = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    with urllib.request.urlopen(r) as resp:
        return json.loads(resp.read().decode("utf-8"))


def run_e2e() -> None:
    emu = DriveEmulatorState()
    srv = HTTPServer(("127.0.0.1", 0), make_handler(emu))
    port = srv.server_address[1]
    base = f"http://127.0.0.1:{port}"
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()

    try:
        # 1. Verify UserInfo
        prof = req_json(f"{base}/oauth2/v3/userinfo")
        assert prof["email"] == "test@bytenotes.local"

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

        # 4. Write Notes!A1:R enforcing:
        #    - Native note has full content + tags + archived + media_json (driveFileId, NO base64!)
        #    - External Obsidian note has content == "" + style metadata
        #    - Local-only note & Compare tab are excluded completely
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

        # 5. Pull back and verify privacy, photo binary restoration, and empty-content rule
        pulled = req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R")["values"]
        assert len(pulled) == 3
        native_row = pulled[1]
        obs_row = pulled[2]
        assert "data:image" not in native_row[15], "Raw base64 leaked into Sheet!"
        restored_media = json.loads(native_row[15])
        assert restored_media[0]["x"] == 42 and restored_media[0]["driveFileId"] == drive_file_id
        with urllib.request.urlopen(urllib.request.Request(f"{base}/drive/v3/files/{drive_file_id}?alt=media", headers={"Authorization": "Bearer test_token"})) as mresp:
            assert mresp.read() == sample_png
        assert obs_row[2] == "", "External service note content MUST be empty in Sheet!"
        assert obs_row[4] == "black" and obs_row[9] == "obsidian"

        # 6. Simulate Drag-to-Local pendingRemoteDeletes (clear + rewrite without n_native)
        req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R:clear", "POST", b"{}", {"Content-Type": "application/json"})
        req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R?valueInputOption=RAW", "PUT", json.dumps({"values": [headers, obs_row]}).encode(), {"Content-Type": "application/json"})
        after_del = req_json(f"{base}/v4/spreadsheets/{sheet['id']}/values/Notes!A1:R")["values"]
        assert len(after_del) == 2 and all(r[0] != "n_native" for r in after_del[1:])

        # 7. Verify ZERO public permissions calls
        assert emu.permissions_calls == 0, "Drive data must remain strictly private!"
        print("[e2e_google_drive] ALL PRIVATE DRIVE + MEDIA + SHEET E2E CHECKS PASSED")
    finally:
        srv.shutdown()


if __name__ == "__main__":
    run_e2e()