# Byte Notes

Minimalist, keyboard-first note-taking canvas with an Arc-inspired frosted acrylic sidebar, gentle spring animations, and a subtle byte-craft coding vibe. Available as a standalone zero-dependency web app (`index.html`), a portable Windows desktop executable (`ByteNotes.exe`), and a GitHub Actions-compiled Android APK.

## Highlights

- **Minimal Zen Canvas & Arc Frosted Sidebar**: Collapse the sidebar (`Ctrl+\`) for a pure floating canvas, or open it for quick navigation, folders, search, plugins, and settings.
- **Byte Craft & Smooth Animations**: Spring-eased Enter-key newline glide & underline shimmer, luminous spring caret, optional `0x00` hex line gutter, whisper-quiet UTF-8 byte/line/word telemetry, and configurable Animation Intensity (`Full / Subtle / Off`).
- **Global & Per-Note Styling**: Switch between `Paper`, `White`, `Acrylic` (true Windows 11 DWM Acrylic on desktop), and `Black` backgrounds, plus custom font families, font colors, sizes, line height, and editor width.
- **Themes & Localization**: `System`, `Light`, `Dark`, and `OLED` themes; instant live `EN / TR` language toggle.
- **Local & Google Sync Modes**:
  - **Local Mode**: Portable storage with optional one-time import from 7 services (`Google Keep`, `OneNote`, `Apple Notes`, `Notion`, `Obsidian`, `Joplin`, `Evernote`).
  - **Sync Mode**: Google OAuth 2.0 + Google Drive (`ByteNotes` folder) & Google Sheets (`ByteNotes` spreadsheet). External-service notes save their content back to their connected service and store only style metadata + reference in the `ByteNotes` Sheet (`content` strictly empty).
  - Switching from Sync to Local prompts whether to save synced notes locally first.
- **7-Service Plugins Modal**: Configure and sync `Obsidian`, `Notion`, `Joplin`, `Google Keep`, `OneNote`, `Apple Notes`, and `Evernote`.
- **Search with Highlighting**: Real-time search across titles & content with highlighted sidebar snippets and in-editor match navigation (`▲ ▼ ✕`).
- **Windows Portable Desktop**: `.NET 10` WinForms + WebView2 single-file `.exe`, System Tray toggle, customizable global hotkey (default `Alt+Space`), Always-on-Top, portable `data/` folder, and CORS-free native bridge.

## Building Locally

```bash
# 1. Build standalone index.html and sync desktop + android assets
python scripts/build.py

# 2. Run automated verification tests
python tests/verify_app.py

# 3. Publish portable single-file Windows executable
dotnet publish desktop/ByteNotes.csproj -c Release -r win-x64 --self-contained true \
  -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true \
  -p:EnableCompressionInSingleFile=true -o dist/windows
```

## Android APK

Every push to `main` runs `.github/workflows/build-apk.yml` to compile a signed Android APK (`ByteNotes-android.apk`) and attach it to both workflow artifacts and the `v1.0.0` GitHub Release.
