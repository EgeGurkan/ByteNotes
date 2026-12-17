<p align="center">
  <img src="assets/icon.png" alt="Byte Notes icon" width="112" height="112"><br>
  <strong style="font-size:2em">Byte Notes</strong><br>
  A calm, keyboard-first, privacy-first note workspace for <b>Web</b>, <b>Windows</b> and <b>Android</b>.
</p>

<p align="center">
  <a href="https://egegurkan.github.io/ByteNotes/"><b>Open the Web App</b></a> ·
  <a href="https://github.com/EgeGurkan/ByteNotes/releases/latest"><b>Download</b></a> ·
  <a href="#license"><b>License</b></a> ·
  <a href="#türkçe-özet"><b>Türkçe</b></a>
</p>

<p align="center">
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-Web%20%7C%20Windows%20%7C%20Android-4c8bf5">
  <img alt="Android" src="https://img.shields.io/badge/Android-7.0%2B-3ddc84">
  <img alt=".NET" src="https://img.shields.io/badge/.NET-10-512bd4">
  <img alt="Languages" src="https://img.shields.io/badge/UI-English%20%7C%20T%C3%BCrk%C3%A7e-orange">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-green">
</p>

---

Byte Notes is a single-file note app. The whole web app (HTML, CSS, JavaScript, icons and fonts) is bundled into one `index.html`. The same file runs in the browser, inside a WebView2 window on Windows and inside a WebView on Android. Your notes stay on your device. If you want sync, they go only to **your own Google Drive**. There is no Byte Notes server.

<!-- Screenshots -->
<img width="1078" height="718" alt="1" src="https://github.com/user-attachments/assets/36e57416-e408-41c3-aaa1-461a9f95f1a4" />
<img width="1078" height="718" alt="2" src="https://github.com/user-attachments/assets/0b3b4357-7876-4108-b200-8c6c9b6a7159" />
<img width="1078" height="718" alt="3" src="https://github.com/user-attachments/assets/3d7f016f-0f45-403c-8be0-2f21b38fb357" />

## Contents

- [Downloads](#downloads)
- [Features](#features)
  - [Writing & editing](#writing--editing)
  - [Organizing notes](#organizing-notes)
  - [Second Brain Atlas](#second-brain-atlas)
  - [Polls](#polls)
  - [Attachments, location & contacts](#attachments-location--contacts)
  - [Files, Office documents & spreadsheets](#files-office-documents--spreadsheets)
  - [Compare](#compare)
  - [Look & feel](#look--feel)
  - [Widgets](#widgets)
  - [Sync & backup](#sync--backup)
  - [Import, export & sharing](#import-export--sharing)
  - [Windows desktop app](#windows-desktop-app)
  - [Android app](#android-app)
- [Privacy & security](#privacy--security)
- [Where your data is stored](#where-your-data-is-stored)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Google Sync setup](#google-sync-setup)
- [Build from source](#build-from-source)
- [Project structure](#project-structure)
- [License](#license)
- [Third-party notices](#third-party-notices)
- [Türkçe özet](#türkçe-özet)

## Downloads

All builds are attached to the [**latest release**](https://github.com/EgeGurkan/ByteNotes/releases/latest), tagged with the app version (for example `v3.8.11`). Only the newest release is kept. The Windows and Android apps check for updates on their own and show a popup with a download button when a newer version is out; the web app offers a reload. The **Check For Updates** button in Settings always asks GitHub directly, skipping any cache, and clicking the **New: vX** label opens the download popup.

| Platform | File | Notes |
|---|---|---|
| Web | [egegurkan.github.io/ByteNotes](https://egegurkan.github.io/ByteNotes/) | Nothing to install. Works offline after the first load. |
| Windows x64 (.NET 10) | `ByteNotes.exe` | Small file (~3 MB). Needs the [.NET 10 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0). |
| Windows x64 (standalone) | `ByteNotes-Dotnet.exe` | Larger file (~50 MB) with .NET included. No runtime install needed. |
| Android 7.0+ | `ByteNotes.apk` | Allow "Install unknown apps" for your browser or file manager. Newer APKs install over older ones. |

Both Windows builds are portable single-file executables. They need the Microsoft Edge WebView2 Runtime, which is already part of Windows 10 and 11.

## Features

### Writing & editing

- **Distraction-free canvas.** The title is centered in the top bar, and the page scrolls together with the text.
- **Slash commands.** Type `/` to insert a code block, to-do item, Heading 1/2, quote, divider, current date, emoji, spreadsheet grid or reminder. The menu opens above or below the cursor, whichever has room, and also works in formatted notes. A command typed after text on the same line moves to a new line by itself.
- **Cards inside the text.** `/todo` (to-do list), `/timeline`, `/poll` (see *Polls*), `/grid` (spreadsheet), `/code`, `/quote` and `/spoiler` (text that opens and closes) are cards that sit on their own line in the note. Each one can be moved by dragging, resized smoothly from its corner (right-click the corner for full width), scrolls inside itself and is removed with its ✕. Moving or resizing a card never touches the lines with text, and no extra blank lines pile up. On phones, press and hold to move. A new card always starts at the default size; a 5 × 5 grid starts where you typed `/grid`.
- **Links.** Web addresses in a note are clickable and show a small preview with the page's real title and icon (YouTube, Spotify, Reddit posts and most other sites). When a site only answers with its own name, Byte Notes asks again the way link-preview bots do, and shows the address instead of a vague title if that fails too. Previews are cached for 7 days. Right-click a link for *Open*, *Copy*, *Remove Preview* (the link stays clickable) or *Remove Link* (back to plain text).
- **Undo / redo buttons** appear at the right end of the tag row after a change and fade out after 5 seconds; hover to bring them back. **Ctrl+Z** outside the text (no text field in use) restores the last deleted note from the trash.
- **Scroll memory.** A note you come back to within 5 minutes opens where you left it (1, 5, 10 or 15 minutes in Settings).
- **Command lines** (Windows app). A line that starts with `/cmd`, `/bat`, `/ps1` or `/run` gets a small ▶ button over its prefix. `/cmd` and `/bat` run in CMD, `/ps1` in PowerShell, and `/run` works like the Win+R box: `/run notepad`, `/run https://…`, `/run ms-settings:` or a full path to a program, with or without quotes and with arguments, for example `/run C:\Program Files\App\app.exe --flag`. Byte Notes asks before running a command (you can turn the question off).
- **`/calc`** (TR: `/hesap`): `/calc 12*(3+4)` shows `= 84` at the end of the line. Four operations and parentheses; click the result to copy it.
- **`/weather`** (TR: `/hava`): pick a place and the line shows the current weather (temperature, sky, wind, humidity). Data comes live from [Open-Meteo](https://open-meteo.com/) (free, no account) and refreshes when you open the note.
- **`/search`** (TR: `/ara`): type `/search your question` and press Enter (or click 🔎). Google Search results are summarised by Google Gemini and the short answer, with its sources, is written under the line. It needs your own free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey), entered in *Settings › General › AI Search*. The key stays on that device and is never synced.
- **Password-locked notes.** Lock a note with a password: its text is encrypted (AES-GCM) on the device before it is saved or synced. From the second unlock you can choose *Don't ask again this session*.
- **Syntax highlighting** for `.json`, `.xml`, `.md` (Markdown), `.bat`, `.cmd`, `.ps1` and `.reg`. Coloring never moves the text cursor.
- **Rich text.** Select text and a small toolbar appears: **bold**, *italic*, underline, overline, strikethrough, larger / smaller text and clear formatting. A note stays plain text until you format it, and *Make plain text* turns it back.
- **Paste formatting.** When the clipboard holds formatted text, Byte Notes asks whether to keep the formatting or paste plain text (or always keep / always plain, in Settings). Pasted HTML is cleaned to a small safe subset.
- **Line numbers, line rules (ruled paper), word wrap and horizontal margin**, each one a separate setting. Line numbers follow wrapped lines, and word wrap is on by default.
- **Line spacing** from 1.0 to 3.0 in Settings › Appearance. Ruled lines and dots always follow the text rows, on every platform.
- **Photos anywhere.** Paste or drag images onto the canvas and place them freely. Bring to front, send to back, download or remove them.
- **File attachments** of any type, stored with the note.
- **Reminders and calendar.** Use `/remind` (TR: `/hatirlat`) for one-time, daily, weekly or monthly notifications. The **Calendar** section in the sidebar shows upcoming reminders and lets you add your own with a repeat interval (every N days, weeks, months or years, weekdays, weekends or specific days of the week) and an optional alarm. Reminders sync with your notes.
- **Created / Modified dates** in the bottom-left corner. Created never changes. Modified updates only on real edits. On the right side, live telemetry shows encoding, size, lines and words. The note text fades out before it reaches this line (also in Compare).
- **Text encoding per note.** Click **UTF-8** at the bottom right to choose **UTF-8** (default), **ANSI**, **Windows-1254** or **OEM 857**. A note opened from a file is written again in that encoding right away and every later save keeps it; `.txt` / `.md` exports on Windows, Android and the web use it too. The choice is kept with the note and syncs. Files that are not valid UTF-8 (old Turkish ANSI files) open readable as ANSI instead of showing � marks.
- **Turkish-safe saving of script files** (UTF-8 notes). `.reg` is saved as UTF-16 LE with BOM, `.ps1` as UTF-8 with BOM, and `.bat`/`.cmd` as UTF-8 with `chcp 65001`.

### Organizing notes

- **Sidebar with nested groups**, pinned notes, archive and trash (restore, delete forever, empty trash). The order you drag notes and groups into syncs to your other devices.
- **Colors** for notes and groups (right-click › Color), shown in the sidebar list, card view and note widgets.
- **Text colors.** Select text in a note and pick red, black or any color from the color wheel in the format bar. The two swatches change to the last colors you used.
- **Photos behind or above the text.** A photo's ⤓ button sends it behind the text, ⤒ brings it back on top.
- **Card view.** Switch the workspace to a grid of note cards with a short preview of each note.
- **Tags** with suggestions. Tags sync to the cloud. Sync-service badges show the provider name (GoogleDrive, Notion…) after launch and settle to a short **Sync** label 30 seconds later.
- **Compact tabs mode.** Drag the sidebar edge narrow to turn it into vertical tabs. Hover the left edge to peek at the collapsed sidebar.
- **Back / forward history** between notes.
- **Right-click menu** to rename, duplicate, archive, move, compare, send, delete or add a note as a widget.
- **Protect from deletion / Protect from editing** (right-click). A delete-protected note cannot be moved to the trash but can still be edited; an edit-protected note is read-only (title, text, photos, files, table) but can still be deleted, pinned, coloured or moved. Both settings sync with the note. On a password-locked note, the protection can only be turned off after the note is unlocked.
- **Search** across titles and content. Matches are highlighted in the open note (formatted notes too), in Compare and in the Calendar; while searching, the sidebar also lists matching reminders and compares. With more than one match, **‹ ›** next to the clear button (or **Enter** / **Shift+Enter**) step through the matches and on to the next matching note.
- **First launch** opens a welcome note right under *Notes*, with no empty group.
- **Local-only notes and groups** that never leave the device, even in Sync mode.
- **Status icons** at the right of each note in the sidebar, from right to left: sync (or a floppy disk for a local-only note), reminder, shared and lock.
- **Tablets** keep the sidebar docked next to the open note, like the desktop app. Phones and tablets can be used in portrait or landscape (following the device's auto-rotate setting).

### Second Brain Atlas

A graph view of your notes, opened with the constellation button right of the card-view button in the sidebar.

- Every note is a star, linked to its group hub, its tags and the notes it mentions.
- **Mentions:** `[[Title]]` always links two notes. A title of two or more words (for example *Bank Account*) also links when it is written as a whole phrase in another note. A one-word title (*Market*, *Info*) is an everyday word, so it links only through `[[Market]]`.
- **Locked notes are never read.** They show only inside their group and are never linked to other notes.
- Search, show or hide note names (**Aa**) and tags (**#**), fit to screen, drag to pan, scroll or pinch to zoom. Tap a note to open it, tap a group to focus it.
- Light motion in a sci-fi HUD style, in light and dark themes. Above 250 notes the layout is computed more lightly to stay smooth; the motion follows the animation setting.

### Polls

`/poll` (TR: `/anket`, `/oylama`) inserts a poll card that works like the other cards: it can be moved, resized and shown in widgets.

- Single or multiple choice, and voters can change their vote.
- Results can be shown before voting, only after voting, or **only to the person who created the poll**.
- Optional **voting end date**; when it passes, voting closes and the results are shown.
- Everyone votes in the same popup; only the creator sees the poll settings. Votes made on two devices at the same time are merged voter by voter. A voter is stored as a short hash, never as an e-mail address.

### Attachments, location & contacts

- **Attachment menu** (Android): Camera (photo or video), Gallery, Location, Contact, Voice recording and Document. On tablets the menu is three icons wide. Everything added from here is stored as a note attachment (up to 25 MB per file).
- **Location:** use the current location or **pick a place on a map** (OpenStreetMap Humanitarian style, with place search). The note gets a `📍 Name: latitude, longitude` line; tapping it opens Google Maps or another installed map app. This also works in a brand-new note before anything is typed.
- **Contacts:** tapping a phone number in a note or a widget offers **Call**, **SMS** and **Other**, which opens a chat in WhatsApp, Telegram or Signal.

### Files, Office documents & spreadsheets

- **Open common formats:** `.txt`, `.md`, `.json`, `.xml`, `.html`, `.htm`, `.css`, `.js`, `.mjs`, `.php`, `.ini`, `.inf`, `.log`, `.rtf`, `.csv`, `.ics`, `.bat`, `.cmd`, `.ps1`, `.reg`.
- **Office documents:** `.docx`, `.odt`, `.doc` (best-effort text), `.xlsx`, `.xls`, `.csv`, `.tsv` and `.pptx` (slides as text, view-only). Excel column widths and row heights are kept, and grid columns and rows can be resized (also on phones).
- **Files changed outside the app.** Press **F5** while the note area is in use to read a note opened from a file again from disk (see *Keyboard shortcuts*).
- **Spreadsheet grid in any note.** It supports multiple sheets, adding and removing rows and columns, renaming sheets, and the formulas `SUM`, `AVERAGE`/`AVG`, `MIN`, `MAX` and `COUNT`.
- **Per-note export** to `.txt`, `.md`, `.html`, `.json`, `.xml`, `.docx`, `.xlsx` and `.csv`.
- **Drag & drop.** Drop files on the window to open them as notes. Drop two files at once to choose between comparing them and opening both.

### Compare

A built-in, local-only diff workspace.

- **Note / file compare** with a line diff that lines up edited lines side by side. Words count by how rare they are in the two files, so in any kind of text (XML, INI, CSV, JSON, code, logs, notes) a line whose value changed (`enabled="yes"` → `"no"`, a GUID, a version number, `Width=1024` → `1280`) sits next to its original, while a different item (another name in a list) is shown on its own. Inside a changed line only the changed word is marked.
- **Placeholders.** A line that exists on one side only gets a hatched, non-clickable placeholder on the other side; it disappears by itself when the sides line up again.
- **Reorder suggestion.** When the same lines are on both sides in another order, Compare offers *Order Right Like Left* / *Order Left Like Right*. Only the order changes: no line is added, removed or edited (checked again before it is applied).
- **Edit in place.** Type, delete, press Enter to split a line, Backspace / Delete at a line edge to join lines, paste several lines. **Ctrl+Z / Ctrl+Y** (and the ↶ ↷ buttons) undo and redo the compare's own edits, never sidebar actions.
- **Filters:** all, differences only, similarities only. Options to ignore whitespace and ignore case.
- **Transfers.** Copy changes left-to-right or right-to-left line by line or all at once, with undo and swap sides.
- **Safe drafts.** The original notes are untouched until you save (**Ctrl+S**).
- **Big files** (thousands of lines) stay fast: equal lines at both ends are skipped and the middle is split at lines that occur once on each side.
- **Folder compare** by size and SHA-256 hash, showing identical, modified, left-only and right-only files.
- Drop files or folders onto the left or right half to load each side, then export the result as a `.diff` file.

### Look & feel

- **App themes:** System, Light, Dark, OLED.
- **Canvas backgrounds:** Paper, White, Acrylic (adjustable blur and opacity), Black, a custom image with opacity control, animated **Seasons** (auto, spring, summer, autumn, winter) and a coding **Matrix** background.
- **Per-note style window.** Change the color, font and background of a single note without opening Settings. Note text color is separate from the UI button colors.
- **Six offline fonts** shown live in the picker (Aptos, Caveat, Inter, Plus Jakarta Sans, JetBrains Mono, Newsreader), plus any installed font by name. No font CDN calls.
- Adjustable font size, line height, horizontal margin and editor width (up to 2500 px), and three levels of animation intensity (full, subtle, off).
- **Defaults on a fresh install:** System theme, White background, font size 15, line spacing 1.5, horizontal margin 60 px on desktop and 20 px on phones, editor width 2000 px, acrylic blur 30 and opacity 75 %, custom background opacity 50 %, line/dot opacity 15 %, widget opacity 85 % and widget text size 15.
- **Themed popups** that fit the screen on phones; notifications are centred over the sidebar.
- **Tidy top bar.** In the Windows app and in wide browser windows the note buttons sit behind `⋯` at the top right: click to open, click again to close (it also closes by itself after 5 seconds). On phones they collapse into `⋯` when they do not fit.
- **Sidebar sections.** A *Notes* section holds every group, with + New Note / + New Group right under its header; + New Reminder sits right under *Calendar* and + New Compare right under *Compare*, so the buttons never move down as items are added.
- **Files from archives (7-Zip, WinRAR…).** When Byte Notes is the archiver's editor, it asks to update the archive as soon as you press **Ctrl+S**, delete or archive that note, or close the window — not only when Byte Notes quits. Edits are written to the file automatically; Ctrl+S also works on any note. An archiver asks only once per opened file (Notepad works the same way), so to save again later open the file from the archive again: it goes back to the same note, your newer edits are written into it, and Ctrl+S asks again.
- **Widgets look like the note.** Desktop and Android widgets show the note's colours, bold, italic, underline, strike-through, text sizes and font. Right-click a desktop widget for Open Note, Change Note, New Note, Always on Top and Remove Widget.
- **Sidebar.** The folder+ icon next to **Notes** makes a new group, the ↗ icon next to **Calendar** opens the calendar; right-click either header to change its icon. **New Note** goes into the group you clicked or the group of the open note, otherwise right under Notes with no group (drop a note on the Notes header to take it out of its group). The app starts with no note open.
- **Narrow sidebar.** Dragging the sidebar edge far to the left hides the sidebar and the note fills the window; the sidebar button (or hovering the left edge) brings it back at its last width.
- **Photos in a note.** ↑ / ↓ move a photo one layer at a time, past the other photos and then behind the text. Every photo has a ✥ grip to move it and a corner grip to resize it, also behind the text. 🔒 locks a photo (no moving, resizing or layer changes) until you unlock it.
- **Reminders on a note.** Right-click a note → **Set Reminder** opens the calendar's reminder editor (every repeat option); the reminder shows on the note and in the calendar with Open Note.
- **Adding sync later.** Signing in (or turning sync back on) does not bring this device's blank starter note into the account; notes written while sync was off are added to the account and never deleted.
- **Default tag for new notes (Windows app).** *Settings › Desktop* chooses whether new notes start as `#Local` or as `#GoogleDrive` (synced).
- **Bilingual UI** in English and Turkish. On first launch the language follows the system language.

### Widgets

- **Windows desktop widgets.** Right-click a note and choose *Add as Widget* to show it in a small floating window. You can edit the text directly (it saves in about 1 second), keep the widget always on top, adjust opacity from 50 to 100 %, and double-click the title to open the note.
- **Android home-screen widgets.** Pick any note for the widget. Tap it to open the note.
- Poll cards show their options stacked with result bars (resizable on the desktop), and phone numbers and locations in a widget are tappable, just like in the note.
- Widget theme (follow app, light, dark), text size and title visibility can be changed. The custom background image also applies to widgets.

### Sync & backup

- **Two storage modes,** chosen at first launch and switchable later:
  - **Local mode:** fast and private. Notes stay on this device.
  - **Google Sync mode:** notes are saved to a `ByteNotes` Google Sheet in **your own** Google Drive, with media in `Drive/ByteNotes/Media`.
- **Automatic sync.** Changes are sent 5 seconds after you stop typing (adjustable). While the app is visible it also checks for remote changes every 15 seconds.
- **Light on your Google quota.** A background check costs a single metadata request when nothing changed, and the Sheet is written only when data really changed. On rate-limit or server errors, retries back off from 30 s up to 5 min. Polling pauses when your session expires.
- **Live updates.** A note edited on another device refreshes in the open editor and keeps your scroll position.
- **Stays signed in.** Google access tokens last one hour. The Windows and Android apps sign in with offline access and renew the token silently (before it expires, or after a 401), so sync and shared notes keep working. The refresh token stays in the native app (DPAPI on Windows, app-private storage on Android) and is never given to the web layer. The browser version cannot renew tokens without a server, so it asks you to sign in again after an hour.
- **Pull to refresh** on mobile, a manual *Sync Now* button, and a status label that shows Local / Synced.
- Deletes and trash actions sync too, so deleted notes do not come back.
- **Plugins & external sync** (Settings › Sync › Manage Plugins) for Google Keep, OneNote, Apple Notes, Notion, Obsidian, Joplin (`.jex`) and Evernote (`.enex`).

### Import, export & sharing

- One-time import from the 7 services above, during first launch or at any time later.
- Export all notes as **JSON**, **Markdown** or **CSV**.
- **Co-edit a note with someone else.** *Share & co-edit…* (right-click or the ⋯ menu) invites a Google account by e-mail. It starts a **new** shared note, kept in its own small spreadsheet in your ByteNotes Drive folder and shared only with that one person. Both of you edit the same note; the newer edit wins. The note carries the **Shared** tag. Removing that tag turns it back into a local note, and it can only be shared again with a new invite. The other person opens the link (…/ByteNotes/#join=<code>) or pastes the code in *Join a shared note…*. Shared notes need one extra Google permission (Sheets), asked only the first time you share or join. Photos and attachments are not shared.
- **Send a note** with system share, copy content, save to file, or **email**. Email opens Gmail, Outlook.com, Outlook 365, Yahoo, Yandex, Proton or the system `mailto:` handler in your default browser, either with the text pasted in or with the note as an attachment.
- **Popout mode** on the web opens the app in a frameless standalone window.

### Windows desktop app

- **Native frameless window** with modern rounded corners and an always-on-top option.
- **System tray** with a custom menu (open, new note, sync, settings, exit). Close and minimize can each go to the tray.
- **Launch on Windows startup** in a normal, minimized or tray-hidden window.
- **Global hotkey** to show or hide Byte Notes from anywhere.
- **Default editor role.** Register Byte Notes per user (no admin needed) for `.txt`, `.json`, `.xml`, `.md`, `.bat`, `.cmd`, `.ps1` and `.reg`. Files opened from Explorer can stay in the Local group or show only for the session.
- **Command lines in notes** (`/cmd`, `/bat`, `/ps1`, `/run`) run from their ▶ button; see *Writing & editing*.
- **Run scripts** from the right-click menu: `.ps1` in PowerShell, `.bat`/`.cmd` in CMD, and `.reg` into the Registry Editor after a confirmation. *Open File Location* is also available.
- Notes are stored in a real **OpenXML workbook** (`Notes.xlsx`) that you can open in Excel.
- **Reset App** wipes all local data and sign-ins in one click.

### Android app

- Edge-to-edge layout for Android 15. The status bar area takes the active note's background, and status bar icon colors adapt automatically.
- The editor resizes cleanly around the on-screen keyboard.
- **Gestures:** swipe right from the left half of the screen to open the sidebar, swipe left to close it, pull down to refresh. **Press and hold** a note or group in the sidebar to drag it to a new place (a short press without moving opens its menu). The same works in mobile browsers.
- Creating a note closes the sidebar and opens the new note. The date / format line never covers the line you are typing.
- The sidebar is open on first launch. Opening from a widget goes straight to its note.
- Compact phone layout: settings rows stack vertically, the top bar menu shifts to fit the screen, and the date and telemetry lines use a smaller font so both fit on one line.

## Privacy & security

[Privacy Policy](https://egegurkan.github.io/ByteNotes/privacy.html) · [Terms of Service](https://egegurkan.github.io/ByteNotes/terms.html)

- **No Byte Notes server.** The app talks to Google APIs only when you turn on Google Sync. Some optional features make their own requests, only when you use them:
  - `/weather` asks Open-Meteo for the chosen coordinates, and `/search` sends the query to the Google Gemini API with your own key.
  - The map picker loads map tiles from OpenStreetMap (Humanitarian style, with Esri as a fallback) and sends place searches to Photon (komoot) or Open-Meteo geocoding.
  - Link previews fetch the linked page itself (Reddit posts through Reddit's oEmbed). In the web version, where the browser cannot read other sites, the address is sent to microlink.io instead.
- **Location and contacts** are read only when you choose them in the attachment menu, and are written only into the note you are editing. The Android app asks for location permission the first time; contacts come from the system picker, so no contacts permission is needed.
- **Least-privilege Google scopes:** `openid`, `email`, `profile` and `drive.file`. Byte Notes can see only the files it created, so your `ByteNotes` folder and Sheet stay private to your account. The Drive permissions API is used only by *Share & co-edit*, and only to give **one named Google account** edit access to that one shared note's spreadsheet; nothing is ever made public or link-shared. The Sheets scope (`spreadsheets`) is requested only after you share or join a co-edited note, because opening a sheet someone else created needs it.
- **Synced notes are not stored on the device for good.** Google Drive notes (shared notes included) live only for the session (desktop: a Temp cache deleted on exit; browser: the tab's session storage) and come back from Drive on the next sync. Without a connection, a freshly started app shows only local notes.
- **OAuth 2.0 with PKCE and a random 128-bit `state` value** checked on web, desktop loopback and Android callbacks to block CSRF.
- **Protected tokens.** The web app keeps tokens only in `sessionStorage`, never in `localStorage`. The Windows app encrypts them with Windows DPAPI (CurrentUser).
- **Synced notes are a display cache on desktop.** They are never written to `Notes.xlsx` or `Settings.json`.
- **No external CDNs.** Fonts, icons and scripts are bundled, so the app works offline.
- **Web storage warning.** In Local mode, browser notes are lost if you clear site data. The app warns about this and offers Google Sync.

## Where your data is stored

| Platform | Location |
|---|---|
| Web | Browser storage for this site (`localStorage`) |
| Windows | `%LOCALAPPDATA%\ByteNotes\`: `Settings.json`, `Notes\Notes.xlsx`, `Notes\Media`, `Notes\Attachments`, `Temp`. Nothing is written next to the `.exe`. |
| Android | The app's private storage. It is removed when you uninstall the app. |
| Google Sync | Your Google Drive: `ByteNotes` Sheet and `ByteNotes/Media` |

## Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl` + `,` | Open Settings |
| `Ctrl` + `\` | Show / hide sidebar |
| `/` | Slash command menu |
| `Alt` + `N` | New note |
| `Alt` + `Del` or `Del` | Move the selected note to trash |
| `Alt` + `→` or `Alt` + `↑` | Next note in sidebar order |
| `Alt` + `←` or `Alt` + `↓` | Previous note in sidebar order |
| `Alt` + `Space` (changeable) | Show / hide the Windows app from anywhere |
| `Ctrl` + `F` | Search (press again to leave search) |
| `Enter` / `Shift` + `Enter` in search | Next / previous match |
| `Ctrl` + `S` | Save (also writes an opened file and saves Compare drafts), then sync |
| `Ctrl` + `Z` outside the text | Restore the last deleted note |
| `Ctrl` + `Z` / `Ctrl` + `Y` in Compare | Undo / redo Compare edits |
| `F5` in the note area | Refresh the open item: a note opened from a file is read again from disk (changes made outside the app); a synced note starts a sync; Compare and Calendar re-read their files and sync |
| `F5` in the sidebar | Reload the whole interface and sync, as before (sidebar in use = mouse over it, or your last click was in it, on a note, a group or *Notes*) |
| `Ctrl` + `F5` | Always reload the whole interface |

The note shortcuts work in the Windows app and in browsers while the sidebar is in use (your last click was in the sidebar, not inside the note). Change or remove them, and the Windows show/hide hotkey, in *Settings › General › Keyboard Shortcuts*. Remove the `Del` binding there if the Delete key should not move notes to the trash. The ← → buttons at the top of the sidebar also follow the sidebar order, and clicking the open note in the sidebar again scrolls it back to the top.

## Google Sync setup

Google Sync uses your own Google Cloud OAuth client:

1. In [Google Cloud Console](https://console.cloud.google.com/), enable the **Google Drive API** and **Google Sheets API**.
2. Create an OAuth client:
   - **Web:** type *Web application*. Add the Origin and Redirect URI shown in *Settings › Sync*.
   - **Windows / Android:** type *Desktop app*, or a *Web application* client that allows `http://127.0.0.1:51823/callback`.
3. In Byte Notes, open *Settings › Sync* and paste the Client ID, or choose **Import OAuth JSON**. Then select *Sign in with Google*.
4. In *Google Auth Platform › Audience* set the publishing status to **In production**. While the app is in *Testing*, Google ends every refresh token after 7 days and you have to sign in again.

## Build from source

Requirements: Python 3.10+ with `pillow`, `fonttools` and `brotli`. The Windows app needs the .NET 10 SDK. The Android app needs JDK 17 and Gradle 8.11 (Android SDK 35).

```bash
pip install pillow fonttools brotli

# 1. Bundle offline fonts and build the single-file index.html
#    (also copied to desktop/Assets and android/app/src/main/assets)
python scripts/bundle_fonts.py
python scripts/build.py

# 2. Run the checks
python tests/verify_app.py
python tests/e2e_google_drive.py

# 3a. Windows, framework-dependent (.NET 10 runtime required)
dotnet publish desktop/ByteNotes.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true

# 3b. Windows, standalone (no runtime required)
dotnet publish desktop/ByteNotes.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:EnableCompressionInSingleFile=true

# 4. Android
cd android && gradle assembleRelease
```

GitHub Actions does all of this on every push to `main`:
- `build-apk.yml` builds the APK and both EXEs, publishes them as release `vX.Y.Z` (the `versionName` in `android/app/build.gradle`), then removes older releases, finished workflow runs, artifacts and old caches.
- `deploy-pages.yml` publishes the web app to GitHub Pages.

## Project structure

```
web/                 Source of the web app
  index.template.html  Page template
  css/                 Layout, editor, modal, compare and theme styles
  js/                  app, editor, storage, googleSync, compare, office,
                       backgrounds, widgets, atlas, plugins, parsers, search, i18n, bridge
desktop/             Windows app (.NET 10 WinForms + WebView2): window, tray, widgets, XLSX storage
android/             Android app (Java WebView + home-screen widget)
assets/              App icon source (simge_source.png.b64) and icon.png; build.py makes every icon from it
scripts/             build.py (single-file app + all icons), bundle_fonts.py
tests/               verify_app.py, e2e_google_drive.py, sync and shared-note tests
index.html           Built single-file app (made by build.py, not kept in git; CI builds it for Pages)
```

## License

Byte Notes is released under the **MIT License**. See [`LICENSE`](LICENSE).

In short, you may use, copy, modify, merge, publish, distribute, sublicense and sell copies of the software, provided the copyright notice and license text are included. The software is provided **"as is", without warranty of any kind**.

## Third-party notices

Byte Notes bundles or depends on the following components. They are covered by their own licenses, not by the MIT License above.

| Component | Used for | License |
|---|---|---|
| [Inter](https://github.com/rsms/inter) | UI / editor font | SIL Open Font License 1.1 |
| [Plus Jakarta Sans](https://github.com/tokotype/PlusJakartaSans) | Editor font | SIL Open Font License 1.1 |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) | Code font | SIL Open Font License 1.1 |
| [Newsreader](https://github.com/productiontype/Newsreader) | Serif font | SIL Open Font License 1.1 |
| [Caveat](https://github.com/googlefonts/caveat) | Handwriting font | SIL Open Font License 1.1 |
| Aptos | Default font | Microsoft font, © Microsoft Corporation. It is embedded only when the build machine has it installed. Otherwise Plus Jakarta Sans is used under the Aptos name. |
| [Microsoft Edge WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2) | Windows app web host | Microsoft WebView2 SDK license |
| [.NET](https://github.com/dotnet/runtime) | Windows app runtime | MIT |
| [AndroidX](https://developer.android.com/jetpack/androidx) (appcompat, activity, core) | Android app | Apache License 2.0 |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) map data, [Humanitarian OSM Team](https://www.hotosm.org/) tile style | Map picker (loaded online, not bundled) | Data © OpenStreetMap contributors, ODbL 1.0 |

Google, Google Drive, Google Sheets, Google Keep, Microsoft, OneNote, Outlook, Apple Notes, Notion, Obsidian, Joplin, Evernote, Yahoo, Yandex and Proton are trademarks of their respective owners. Byte Notes is not affiliated with or endorsed by them.

---

## Türkçe özet

**Byte Notes**, Web, Windows ve Android'de çalışan, gizliliğe önem veren, sade bir not uygulamasıdır. Uygulamanın tamamı tek bir `index.html` dosyasıdır. Notlarınız cihazınızda kalır. Senkron açarsanız yalnızca **kendi Google Drive'ınıza** gider. Byte Notes'un bir sunucusu yoktur.

**İndir:**
- [ByteNotes sürümü](https://github.com/EgeGurkan/ByteNotes/releases/latest):
  - `ByteNotes.exe`: .NET 10 gerekir, küçük dosya.
  - `ByteNotes-Dotnet.exe`: kurulum gerektirmez, büyük dosya.
  - `ByteNotes.apk`: Android 7.0 ve üstü.
- [Web sürümü](https://egegurkan.github.io/ByteNotes/)

**Öne çıkanlar:**
- **Yazma:** `/` komutları (kod, yapılacak, başlık, tarih, emoji, tablo, `/hatirlat` hatırlatıcı), `.json` `.xml` `.md` `.bat` `.cmd` `.ps1` `.reg` için renklendirme, satır numarası, fotoğraf ve dosya ekleme.
- **Kartlar:** `/todo`, `/timeline`, `/anket`, `/grid`, `/code`, `/quote` ve `/spoiler` metnin içinde kart olarak durur; sürüklenir, köşesinden yeniden boyutlandırılır, kendi içinde kayar, ✕ ile silinir. Kartlar yazılı satırlara dokunmaz, boş satır biriktirmez.
- **Anket:** `/anket` (`/poll`, `/oylama`) tek veya çok seçimli anket ekler; oy değiştirilebilir. Sonuçlar oy vermeden önce, oy verdikten sonra ya da **yalnızca anketi ekleyene** gösterilebilir. İsteğe bağlı bitiş tarihi geçince oylama kapanır ve sonuçlar açılır. Widget'larda da çalışır. Oy veren kişi e-posta olarak değil, kısa bir özet kodla saklanır.
- **İkinci Beyin Atlas:** kenar çubuğunda kart görünümü butonunun sağındaki butonla açılan grafik görünümü. Her not bir yıldızdır; grubuna, etiketlerine ve andığı notlara bağlanır. `[[Başlık]]` her zaman bağlar; iki veya daha fazla kelimelik bir başlık (ör. *İş Bankası*) başka notta bütün olarak geçince de bağlanır. Tek kelimelik başlıklar (*Market*, *Info*) yalnızca `[[Market]]` ile bağlanır. **Kilitli notlar hiç okunmaz ve hiçbir nota bağlanmaz.** Arama, not isimlerini ve etiketleri gösterme/gizleme, ekrana sığdırma ve yakınlaştırma vardır; açık ve koyu temada hafif hareketli bir HUD görünümü kullanır, 250 notun üzerinde hesaplamayı hafifletir.
- **Ek menüsü (Android):** Kamera (fotoğraf veya video), Galeri, Konum, Kişi, Ses Kaydı ve Belge; tablette 3 sütun. Eklenen her şey nota ek olarak kaydedilir (dosya başına en fazla 25 MB).
- **Konum:** mevcut konum ya da **haritadan seçilen yer** (OpenStreetMap Humanitarian görünümü, yer aramalı). Notta `📍 Ad: enlem, boylam` satırı oluşur; dokununca Google Maps veya yüklü harita uygulaması açılır. Henüz hiçbir şey yazılmamış yeni sayfada da çalışır.
- **Kişiler:** nottaki veya widget'taki telefon numarasına dokununca **Ara**, **SMS** ve **Diğer** seçenekleri çıkar; *Diğer* WhatsApp, Telegram veya Signal'de sohbeti açar.
- **Bağlantılar:** tıklanabilir, sayfanın gerçek başlığı ve simgesiyle önizleme gösterir (Reddit gönderileri dahil); sağ tıkla önizleme veya köprü kaldırılır.
- **Durum simgeleri:** kenar çubuğunda notun sağında, sağdan sola: senkron (yerel notta disket), hatırlatıcı, paylaşılan, kilit.
- **Tablet ve döndürme:** tablette kenar çubuğu not açıkken de masaüstündeki gibi açık kalır. Telefon ve tablet dikey veya yatay kullanılabilir (cihazın otomatik döndürme ayarına göre).
- **Kodlama:** sağ alttaki **UTF-8** yazısına tıklayıp UTF-8, ANSI, Windows-1254 veya OEM 857 seçilir; dosya o kodlamayla kaydedilir, seçim notla birlikte eşitlenir.
- **Arama:** biçimli notlarda, Karşılaştırma'da ve Takvim'de de vurgular; birden fazla sonuçta ‹ › okları (veya Enter / Shift+Enter) sonuçlar ve notlar arasında gezer.
- **F5:** not alanındayken açık notu yeniler (dosyadan açılmışsa diskten yeniden okur, eşitlenen notta senkron başlatır); kenar çubuğundayken tüm arayüzü yeniler ve senkronlar.
- **Komutlar:** `/cmd`, `/bat`, `/ps1` ve `/run` satırları Windows uygulamasında ▶ ile çalışır. `/run` Win+R gibidir ve tam yol verilen bir `.exe`'yi de açar (ör. `/run C:\Program Files\Uygulama\app.exe`). `/hesap` dört işlem yapar, `/hava` anlık hava durumunu gösterir (Open-Meteo). `/ara` (`/search`) Google Arama sonuçlarının Gemini ile hazırlanan kısa özetini satırın altına yazar; *Ayarlar › Genel › Yapay Zekâ Arama* bölümüne ücretsiz bir Gemini API anahtarı girilmesi gerekir, anahtar yalnızca o cihazda kalır.
- **Kilit:** not metni parolayla şifrelenir (AES-GCM). İkinci açılıştan itibaren "Bu oturumda tekrar sorma" seçilebilir.
- **Koruma:** sağ tık › *Silinmeye Karşı Koru* (not silinemez, düzenlenebilir) ve *Düzenlemeye Karşı Koru* (not salt okunur olur, silinebilir).
- **Oturum:** Windows ve Android uygulaması Google erişim anahtarını süresi dolmadan sessizce yeniler; 1 saat sonra 401 hatasıyla oturum düşmez, paylaşılan notlar da bağlı kalır. Google Cloud'da uygulamanın yayın durumu **In production** olmalı (Testing'de Google 7 günde bir yeniden giriş ister).
- **Güncelleme:** uygulama yeni sürümü kendisi kontrol eder; yeni sürüm varsa indirme düğmeli bir bildirim açılır. Ayarlardaki **Güncellemeleri Kontrol Et** butonu önbelleği atlayıp doğrudan GitHub'a sorar, **Yeni: vX** yazısına tıklamak indirme penceresini açar.
- **Düzen:** iç içe gruplar, sabitleme, renkler, etiket, arşiv, çöp kutusu, kart görünümü, sekme görünümü, arama ve takvim. Sürükleyerek verilen sıra diğer cihazlara da eşitlenir.
- **Office:** `.docx`, `.odt`, `.doc`, `.xlsx`, `.xls`, `.csv`, `.tsv` ve `.pptx` (salt okunur) açma; ayrıca `.ini`, `.inf`, `.log`, `.rtf`, `.css`, `.ics`, `.htm`, `.html`, `.js`, `.mjs`, `.php`. Çok sayfalı tablo (`SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`). `.docx`, `.xlsx` ve `.csv` olarak dışa aktarma.
- **Karşılaştır:** not, dosya ve klasör karşılaştırma (SHA-256). Düzenlenen satırlar yan yana gelir, yalnızca değişen kelime işaretlenir, tek tarafta olan satırın karşısında tıklanamayan boşluk görünür. Aynı satırlar farklı sıradaysa yalnızca sırayı değiştiren yeniden sıralama önerilir. Hücrelerde doğrudan yazılır; Ctrl+Z / Ctrl+Y karşılaştırmanın kendi geçmişinde çalışır.
- **Görünüm:** Sistem, Açık, Koyu ve OLED temalar. Kâğıt, Akrilik, özel resim, animasyonlu mevsimler ve Matrix arka planları. Nota özel stil ve 6 çevrimdışı yazı tipi.
- **Widget'lar:** Windows masaüstü widget'ları (doğrudan düzenlenir) ve Android ana ekran widget'ları.
- **Senkron:** Google Drive'daki `ByteNotes` tablosuna senkron. Yazmayı bıraktıktan 5 sn sonra gönderir, 15 sn'de bir değişiklik kontrol eder. Kota dostudur. Açık not başka cihazdan değişince anında yenilenir.
- **Windows:** sistem tepsisi, başlangıçta açılma, genel kısayol tuşu, varsayılan düzenleyici olma ve script çalıştırma. Veriler `%LOCALAPPDATA%\ByteNotes\` altında tutulur.
- **Android:** Android 15 tam ekran uyumu, klavyeye göre yeniden boyutlanma, kaydırma hareketleri ve aşağı çekip yenileme.
- **Gizlilik:** en az yetkili Google izinleri (`drive.file`), PKCE ve CSRF koruması, tarayıcıda yalnızca `sessionStorage`, Windows'ta DPAPI şifreleme. Harici CDN kullanılmaz. İsteğe bağlı özellikler yalnızca kullanıldığında dışarıya istek yapar: harita (OpenStreetMap, Photon / Open-Meteo yer arama), `/hava` (Open-Meteo), `/ara` (Gemini) ve bağlantı önizlemesi (web sürümünde microlink.io). Konum ve kişi yalnızca ek menüsünden seçilince okunur; kişi izni gerekmez.

**Lisans:** MIT, ayrıntılar [`LICENSE`](LICENSE) dosyasında. Paketlenen yazı tipleri ve kütüphaneler kendi lisanslarına tabidir; yukarıdaki *Third-party notices* bölümüne bakın.
