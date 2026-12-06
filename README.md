# Byte Notes

**Live:** [https://egegurkan.github.io/ByteNotes/](https://egegurkan.github.io/ByteNotes/)

A fast, privacy-first, cross-platform note-taking workspace for **Web**, **Windows Desktop**, and **Android** with an Arc-inspired Acrylic UI, offline bundled typography, split-view file & folder comparison, and strictly private Google Drive sync.

## Features

- **Calm Acrylic Canvas & Bundled Offline Fonts**: Starts in Acrylic mode with 6 offline bundled fonts (Aptos, Caveat handwriting with Turkish support, Inter, Plus Jakarta Sans, JetBrains Mono, Newsreader) rendered live in the font picker — zero external CDN calls.
- **Resizable Sidebar & Hierarchical Groups**: Drag the sidebar narrow to switch into compact vertical Tabs mode, organize notes into local nested groups, archive notes, pin favorites, and tag with sync-service suggestions.
- **Split-View Note & Folder Compare**: Strictly local-only Compare workspace with LCS line + intra-line word diff, bidirectional `→` / `←` transfers, undo, `.diff` export, and two-folder size + SHA-256 comparison with drag-and-drop side highlighting.
- **Code & Script Support**: Syntax highlighting for `.bat`, `.cmd`, `.ps1`, `.reg`, and `.json`, plus Turkish-safe encodings (UTF-16 LE BOM for `.reg`, UTF-8 BOM for `.ps1`, UTF-8 + `chcp 65001` for `.bat`/`.cmd`), optional decimal line numbers, word wrap, and adjustable horizontal margin.
- **Free-Positioned Photos, Attachments & Reminders**: Paste or drag photos anywhere on the canvas, attach any file type (`ByteNotes/Attachments`), and schedule one-time, daily, weekly, or monthly notifications via `/remind` (`/hatirlat`).
- **Windows Desktop Integration**: Portable single-file `.exe` storing all data cleanly in `%LOCALAPPDATA%\ByteNotes\` (`Settings.json`, `Notes\Notes.xlsx` OpenXML workbook, `Notes\Media`, `Notes\Attachments`, `Temp`), system tray & startup behaviors, global hotkey, and default editor registration.
- **Browser Popout Mode**: Launch the web app in a frameless standalone popup window on any machine without installing.
- **7-Service Import & Plugins**: Import or connect Google Keep, OneNote, Apple Notes, Notion, Obsidian, Joplin (`.jex`), and Evernote (`.enex`).

## Platforms & Downloads

Download the latest binaries from [GitHub Releases](https://github.com/EgeGurkan/ByteNotes/releases):

- **Web**: Open directly at [https://egegurkan.github.io/ByteNotes/](https://egegurkan.github.io/ByteNotes/)
- **Windows x64 (Standalone — no .NET required)**: `ByteNotes-win-x64-standalone.exe`
- **Windows x64 (.NET 10 Runtime)**: `ByteNotes-win-x64-dotnet10.exe`
- **Android**: `ByteNotes.apk`

## Privacy & Security

- **Owner-Only Google Drive Storage**: Uses least-privilege `https://www.googleapis.com/auth/drive.file` scope with zero `/permissions` calls — `ByteNotes`, `Media`, `Attachments`, and the `ByteNotes` Sheet stay strictly private to your account.
- **OAuth 2.0 PKCE + CSRF `state`**: Cryptographic 128-bit `state` nonce verification on Web, Desktop loopback, and Android callbacks.
- **Protected Tokens**: Web mode never writes OAuth tokens to `localStorage` (`sessionStorage` only); Windows Desktop encrypts tokens in `Settings.json` with Windows DPAPI (`CurrentUser`).
- **Full Local Reset**: One-click *Reset App & Delete All Data* wipes all local notes, attachments, settings, and sessions.

## Build From Source

```bash
# Build standalone index.html + platform icons
python scripts/build.py

# Run verification & Owner-ACL security tests
python tests/verify_app.py
python tests/e2e_google_drive.py

# Publish Windows x64 single-file standalone executable
dotnet publish desktop/ByteNotes.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true
```

## License

MIT
