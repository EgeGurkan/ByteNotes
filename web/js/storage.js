/* ==========================================================================
   Byte Notes — Data Model, Persistence, History, Folders, Trash & Export
   ========================================================================== */
(function (global) {
  'use strict';

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    return 'bn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function defaultState() {
    const now = new Date().toISOString();
    const welcomeId = uid();
    return {
      schemaVersion: 1,
      onboarded: false,
      mode: 'local',
      activeNoteId: welcomeId,
      collapsedFolders: {},
      sidebarCollapsed: false,
      settings: {
        language: 'en',
        theme: 'dark',
        animationIntensity: 'full',
        hexGutter: false,
        alwaysOnTop: false,
        systemTray: true,
        globalHotkey: 'Alt+Space',
        syncAfterEdit: true,
        syncDebounceSec: 2,
        syncIntervalMin: 1,
        syncErrorPopupSec: 5,
        globalStyle: {
          bgStyle: 'white',
          fontFamily: "'Inter', 'Segoe UI Variable Text', 'Segoe UI', sans-serif",
          fontColor: 'auto',
          fontSize: 16,
          lineHeight: 1.72,
          maxWidth: 780,
          acrylicBlur: 28,
          acrylicOpacity: 0.62
        }
      },
      google: { clientId: '', accessToken: '', tokenExpiry: 0, email: '', folderId: '', spreadsheetId: '', lastSyncAt: '' },
      plugins: {
        google_keep: { enabled: false, token: '', folderPath: '', lastSyncAt: '' },
        onenote: { enabled: false, token: '', lastSyncAt: '' },
        apple_notes: { enabled: false, folderPath: '', lastSyncAt: '' },
        notion: { enabled: false, token: '', lastSyncAt: '' },
        obsidian: { enabled: false, folderPath: '', lastSyncAt: '' },
        joplin: { enabled: false, token: '', endpoint: 'http://127.0.0.1:41184', lastSyncAt: '' },
        evernote: { enabled: false, token: '', folderPath: '', lastSyncAt: '' }
      },
      notes: [
        {
          id: welcomeId,
          title: 'Welcome to Byte Notes',
          content:
            'A calm, keyboard-first writing canvas with a subtle byte-craft soul.\n\n' +
            'Tips:\n' +
            '- Press Enter to feel the gentle spring newline glide.\n' +
            '- Type / anywhere to insert code blocks, headings, or to-dos.\n' +
            '- Press Ctrl+\\ for pure Zen canvas mode.\n' +
            '- Press Ctrl+K to open the Command Palette.\n' +
            '- Open Settings (⚙) to customize background (Paper, White, Acrylic, Black), fonts, language (EN/TR), System Tray, and Alt+Space hotkey.',
          folder: 'Personal',
          bgStyle: null, fontFamily: null, fontColor: null, fontSize: null,
          pinned: false, sourceProvider: '', sourceExternalId: '', sourcePath: '',
          createdAt: now, updatedAt: now, deleted: false, snapshots: []
        }
      ]
    };
  }

  let state = defaultState();
  const navHistory = [];
  let navIndex = -1;
  let saveTimer = null;

  function mergeDefaults(loaded) {
    const base = defaultState();
    if (!loaded || typeof loaded !== 'object') return base;
    const merged = Object.assign({}, base, loaded);
    merged.settings = Object.assign({}, base.settings, loaded.settings || {});
    merged.settings.globalStyle = Object.assign({}, base.settings.globalStyle, (loaded.settings && loaded.settings.globalStyle) || {});
    merged.google = Object.assign({}, base.google, loaded.google || {});
    merged.plugins = Object.assign({}, base.plugins, loaded.plugins || {});
    Object.keys(base.plugins).forEach((k) => {
      merged.plugins[k] = Object.assign({}, base.plugins[k], (loaded.plugins && loaded.plugins[k]) || {});
    });
    if (!Array.isArray(merged.notes) || merged.notes.length === 0) merged.notes = base.notes;
    return merged;
  }

  async function init() {
    const loaded = await global.BN_BRIDGE.loadPortableState();
    state = mergeDefaults(loaded);
    const active = getActiveNote();
    if (active) { navHistory.length = 0; navHistory.push(active.id); navIndex = 0; }
    return state;
  }

  function getState() { return state; }
  function persist(immediate) {
    if (saveTimer) clearTimeout(saveTimer);
    if (immediate) global.BN_BRIDGE.savePortableState(state);
    else saveTimer = setTimeout(() => global.BN_BRIDGE.savePortableState(state), 180);
  }

  function getActiveNotes() { return state.notes.filter((n) => !n.deleted); }
  function getTrashNotes() { return state.notes.filter((n) => n.deleted); }
  function getNoteById(id) { return state.notes.find((n) => n.id === id) || null; }

  function getActiveNote() {
    let note = state.notes.find((n) => n.id === state.activeNoteId && !n.deleted);
    if (!note) { note = state.notes.find((n) => !n.deleted); if (note) state.activeNoteId = note.id; }
    return note || null;
  }

  function selectNote(id, pushHistory) {
    const note = state.notes.find((n) => n.id === id && !n.deleted);
    if (!note) return null;
    state.activeNoteId = note.id;
    if (pushHistory !== false && navHistory[navIndex] !== note.id) {
      navHistory.splice(navIndex + 1);
      navHistory.push(note.id);
      navIndex = navHistory.length - 1;
    }
    persist();
    return note;
  }

  function canGoBack() { return navIndex > 0; }
  function canGoForward() { return navIndex >= 0 && navIndex < navHistory.length - 1; }
  function goBack() { if (!canGoBack()) return null; navIndex--; return selectNote(navHistory[navIndex], false); }
  function goForward() { if (!canGoForward()) return null; navIndex++; return selectNote(navHistory[navIndex], false); }

  function createNote(opts) {
    const now = new Date().toISOString();
    const o = opts || {};
    const note = {
      id: o.id || uid(), title: o.title || '', content: o.content || '', folder: o.folder || 'Personal',
      bgStyle: o.bgStyle || null, fontFamily: o.fontFamily || null, fontColor: o.fontColor || null, fontSize: o.fontSize || null,
      pinned: !!o.pinned, sourceProvider: o.sourceProvider || '', sourceExternalId: o.sourceExternalId || '', sourcePath: o.sourcePath || '',
      createdAt: o.createdAt || now, updatedAt: o.updatedAt || now, deleted: false, snapshots: []
    };
    state.notes.unshift(note);
    if (o.select !== false) selectNote(note.id, true);
    persist();
    return note;
  }

  function updateNote(id, patch) {
    const note = getNoteById(id);
    if (!note) return null;
    Object.assign(note, patch, { updatedAt: new Date().toISOString() });
    persist();
    return note;
  }

  function moveNoteToTrash(id) {
    const note = getNoteById(id);
    if (!note) return;
    note.deleted = true;
    note.updatedAt = new Date().toISOString();
    if (state.activeNoteId === id) {
      const next = getActiveNotes()[0];
      state.activeNoteId = next ? next.id : createNote({ title: '', content: '' }).id;
    }
    persist();
  }

  function restoreNote(id) { const n = getNoteById(id); if (n) { n.deleted = false; n.updatedAt = new Date().toISOString(); persist(); } }
  function deleteNoteForever(id) { state.notes = state.notes.filter((n) => n.id !== id); persist(); }
  function emptyTrash() { state.notes = state.notes.filter((n) => !n.deleted); persist(); }

  function saveSnapshot(id) {
    const note = getNoteById(id);
    if (!note) return null;
    if (!Array.isArray(note.snapshots)) note.snapshots = [];
    const snap = { id: uid(), timestamp: new Date().toISOString(), title: note.title, content: note.content };
    note.snapshots.unshift(snap);
    if (note.snapshots.length > 20) note.snapshots.length = 20;
    persist();
    return snap;
  }

  function restoreSnapshot(noteId, snapId) {
    const note = getNoteById(noteId);
    if (!note || !Array.isArray(note.snapshots)) return null;
    const snap = note.snapshots.find((s) => s.id === snapId);
    if (!snap) return null;
    note.title = snap.title; note.content = snap.content; note.updatedAt = new Date().toISOString();
    persist();
    return note;
  }

  function getEffectiveStyle(note) {
    const g = state.settings.globalStyle;
    const n = note || getActiveNote();
    return {
      bgStyle: (n && n.bgStyle) || g.bgStyle,
      fontFamily: (n && n.fontFamily) || g.fontFamily,
      fontColor: (n && n.fontColor) || g.fontColor,
      fontSize: (n && n.fontSize) || g.fontSize,
      lineHeight: g.lineHeight, maxWidth: g.maxWidth, acrylicBlur: g.acrylicBlur, acrylicOpacity: g.acrylicOpacity
    };
  }

  function getFolders() {
    const set = new Set(['Personal']);
    getActiveNotes().forEach((n) => { if (n.folder && n.folder.trim()) set.add(n.folder.trim()); });
    return Array.from(set);
  }

  function upsertExternalNote(ext) {
    let existing = state.notes.find((n) => n.sourceProvider === ext.sourceProvider && n.sourceExternalId === ext.sourceExternalId);
    if (existing) {
      existing.title = ext.title || existing.title;
      if (typeof ext.content === 'string') existing.content = ext.content;
      if (ext.sourcePath) existing.sourcePath = ext.sourcePath;
      if (ext.folder) existing.folder = ext.folder;
      existing.deleted = false;
      existing.updatedAt = ext.updatedAt || new Date().toISOString();
      persist();
      return existing;
    }
    return createNote({
      title: ext.title || 'Untitled', content: ext.content || '', folder: ext.folder || 'Imported',
      sourceProvider: ext.sourceProvider, sourceExternalId: ext.sourceExternalId, sourcePath: ext.sourcePath || '',
      createdAt: ext.createdAt, updatedAt: ext.updatedAt, select: false
    });
  }

  function exportAll(format) {
    const notes = getActiveNotes();
    if (format === 'json') return { filename: 'bytenotes-export.json', mime: 'application/json', content: JSON.stringify({ exportedAt: new Date().toISOString(), notes }, null, 2) };
    if (format === 'csv') {
      const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
      const header = 'id,title,folder,source_provider,created_at,updated_at,content';
      const rows = notes.map((n) => [n.id, n.title, n.folder, n.sourceProvider, n.createdAt, n.updatedAt, n.content].map(esc).join(','));
      return { filename: 'bytenotes-export.csv', mime: 'text/csv', content: [header].concat(rows).join('\n') };
    }
    const md = notes.map((n) => `# ${n.title || 'Untitled'}\n\n${n.content || ''}\n`).join('\n---\n\n');
    return { filename: 'bytenotes-export.md', mime: 'text/markdown', content: md };
  }

  global.BN_STORAGE = {
    uid, init, getState, persist, getActiveNotes, getTrashNotes, getNoteById, getActiveNote,
    selectNote, canGoBack, canGoForward, goBack, goForward, createNote, updateNote,
    moveNoteToTrash, restoreNote, deleteNoteForever, emptyTrash, saveSnapshot, restoreSnapshot,
    getEffectiveStyle, getFolders, upsertExternalNote, exportAll
  };
})(window);
