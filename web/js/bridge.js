/* ==========================================================================
   Byte Notes — Unified Platform Bridge (Windows WebView2 / Android / Web)
   ========================================================================== */
(function (global) {
  'use strict';

  const isDesktop = !!(global.chrome && global.chrome.webview);
  const isAndroid = !!global.ByteNotesAndroid;
  const pending = new Map();
  let reqSeq = 1;
  const eventListeners = new Map();

  function emitHostEvent(type, payload) {
    const list = eventListeners.get(type);
    if (list) list.slice().forEach((fn) => { try { fn(payload); } catch (e) { console.error('Bridge event listener error:', e); } });
  }

  function onHostEvent(type, fn) {
    if (!eventListeners.has(type)) eventListeners.set(type, []);
    eventListeners.get(type).push(fn);
  }

  if (isDesktop) {
    global.chrome.webview.addEventListener('message', (ev) => {
      try {
        const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (!msg) return;
        if (msg.id && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.ok) resolve(msg.data);
          else reject(new Error(msg.error || 'Host error'));
        } else if (msg.event) {
          emitHostEvent(msg.event, msg.data);
        }
      } catch (e) { console.error('Bridge parse error:', e); }
    });
  }

  global.BN_BRIDGE_DISPATCH = function (event, data) { emitHostEvent(event, data); };

  function invokeDesktop(action, payload, timeoutMs) {
    const limit = timeoutMs === undefined ? 45000 : timeoutMs;
    return new Promise((resolve, reject) => {
      if (!isDesktop) { reject(new Error('Desktop bridge unavailable')); return; }
      const id = 'req_' + (reqSeq++);
      const timer = limit > 0 ? setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error('Host request timeout: ' + action)); }
      }, limit) : null;
      pending.set(id, {
        resolve: (val) => { if (timer) clearTimeout(timer); resolve(val); },
        reject: (err) => { if (timer) clearTimeout(timer); reject(err); }
      });
      try {
        global.chrome.webview.postMessage(JSON.stringify({ id, action, payload: payload || {} }));
      } catch (err) {
        if (timer) clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  const SESSION_TOKEN_KEY = 'bytenotes_session_google_tokens';
  const SESSION_SYNC_CACHE_KEY = 'bytenotes_session_sync_cache'; // before 3.7.2 (read once, then removed)
  // 3.7.2: synced and shared notes are cached on the device (browser / Android: localStorage; Windows:
  // SyncCache\cache.json) and shown at once on start; the sync then takes the newer side of each note.
  // Removed on sign-out, "switch to local without keeping the notes" and reset.
  const SYNC_CACHE_KEY = 'bytenotes_sync_cache_v1';

  // Shared notes carry isLocalOnly (they stay out of the personal sheet) but they are cloud notes too:
  // they live in the synced-note cache, not in the main state.
  function isCloudSyncedNote(n) {
    if (n && n.share && n.share.sheetId) return true;
    return !!(n && !n.isLocalOnly && !n.isCompare && !n.localFilePath);
  }

  function hasGoogleSession(st) {
    const g = st && st.google;
    return !!(g && (g.accessToken || g.email || g.spreadsheetId));
  }

  function clearSessionTokens() {
    lastBgSyncConfigKey = null;
    try { sessionStorage.removeItem(SESSION_TOKEN_KEY); } catch (_) {}
    clearGoogleRefresh();
    if (isAndroid && global.ByteNotesAndroid) {
      if (typeof global.ByteNotesAndroid.clearOAuthSession === 'function') {
        try { global.ByteNotesAndroid.clearOAuthSession(); } catch (_) {}
      } else if (typeof global.ByteNotesAndroid.saveOAuthSession === 'function') {
        try { global.ByteNotesAndroid.saveOAuthSession('', 0); } catch (_) {}
      }
    }
  }

  function clearSyncTempCache() {
    try { sessionStorage.removeItem(SESSION_SYNC_CACHE_KEY); } catch (_) {}
    try { localStorage.removeItem(SYNC_CACHE_KEY); } catch (_) {}
    if (isDesktop) {
      return invokeDesktop('clearSyncTempCache', {}).catch(() => ({ cleared: false }));
    }
    return Promise.resolve({ cleared: true });
  }

  function sanitizeStateForLocalStorage(stateObj) {
    try {
      const clone = JSON.parse(JSON.stringify(stateObj));
      if (clone && clone.google && typeof clone.google === 'object') {
        clone.google.accessToken = '';
        clone.google.tokenExpiry = 0;
        clone.google.clientSecret = '';
      }
      // Synced cloud notes are kept apart in the synced-note cache (SYNC_CACHE_KEY), not in the main state,
      // ONLY when a Google session is active; otherwise keep them in main state so signed-out edits are never lost.
      if (clone && clone.mode === 'sync' && hasGoogleSession(clone) && Array.isArray(clone.notes)) {
        clone.notes = clone.notes.filter((n) => !isCloudSyncedNote(n));
      }
      return JSON.stringify(clone);
    } catch (_) {
      return null;
    }
  }

  function readSyncCache() {
    let list = [];
    try { const p = JSON.parse(localStorage.getItem(SYNC_CACHE_KEY) || '[]'); if (Array.isArray(p)) list = p; } catch (_) {}
    try {
      const old = JSON.parse(sessionStorage.getItem(SESSION_SYNC_CACHE_KEY) || '[]');
      if (Array.isArray(old) && old.length) list = mergeCachedNotes(list, old);
    } catch (_) {}
    return list;
  }
  // Same id on both sides: the newer copy wins (a delete wins a tie)
  function mergeCachedNotes(base, extra) {
    const out = Array.isArray(base) ? base.slice() : [];
    const idx = new Map(out.map((n, i) => [n && n.id, i]));
    (Array.isArray(extra) ? extra : []).forEach((n) => {
      if (!n || !n.id) return;
      if (!idx.has(n.id)) { idx.set(n.id, out.length); out.push(n); return; }
      const cur = out[idx.get(n.id)];
      const a = Date.parse((cur && cur.updatedAt) || 0) || 0, b = Date.parse(n.updatedAt || 0) || 0;
      if (b > a || (b === a && n.deleted && !(cur && cur.deleted))) out[idx.get(n.id)] = n;
    });
    return out;
  }
  // Writes the synced-note cache; when the browser storage is full it keeps the notes without the photo /
  // file bytes already in Drive (downloaded again on sync) and, last, without their cloud-kept versions.
  function writeSyncCache(cloudNotes) {
    const attempts = [
      (n) => n,
      (n) => Object.assign({}, n, {
        media: (n.media || []).map((m) => (m && m.driveFileId ? Object.assign({}, m, { dataUrl: '' }) : m)),
        attachments: (n.attachments || []).map((a) => (a && a.driveFileId ? Object.assign({}, a, { dataUrl: '' }) : a))
      }),
      (n) => Object.assign({}, n, {
        media: (n.media || []).map((m) => (m && m.driveFileId ? Object.assign({}, m, { dataUrl: '' }) : m)),
        attachments: (n.attachments || []).map((a) => (a && a.driveFileId ? Object.assign({}, a, { dataUrl: '' }) : a)),
        customBgDataUrl: n.customBgDriveId ? '' : n.customBgDataUrl,
        versions: n.share ? n.versions : []
      }),
      (n) => Object.assign({}, n, {
        media: (n.media || []).map((m) => (m && m.driveFileId ? Object.assign({}, m, { dataUrl: '' }) : m)),
        attachments: (n.attachments || []).map((a) => (a && a.driveFileId ? Object.assign({}, a, { dataUrl: '' }) : a)),
        customBgDataUrl: n.customBgDriveId ? '' : n.customBgDataUrl,
        richHtml: null,
        richFor: '',
        versions: []
      })
    ];
    for (const map of attempts) {
      try { localStorage.setItem(SYNC_CACHE_KEY, JSON.stringify(cloudNotes.map(map))); return true; } catch (_) {}
    }
    try { global.dispatchEvent && global.dispatchEvent(new CustomEvent('bn-storage-quota', { detail: { area: 'syncCache' } })); } catch (_) {}
    return false;
  }

  async function loadPortableState() {
    if (isDesktop) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const data = await invokeDesktop('loadState', {});
          if (data && data.json) return JSON.parse(data.json);
          break;
        } catch (e) {
          console.warn('Desktop loadState attempt ' + (attempt + 1) + ' failed:', e);
          if (attempt === 0) await new Promise((r) => setTimeout(r, 350));
        }
      }
    }
    try {
      const raw = localStorage.getItem('bytenotes_state_v1');
      let parsed = raw ? JSON.parse(raw) : null;
      if (parsed && !isDesktop && !isAndroid) {
        try {
          const tokRaw = sessionStorage.getItem(SESSION_TOKEN_KEY);
          if (tokRaw) {
            const tok = JSON.parse(tokRaw);
            parsed.google = parsed.google || {};
            if (tok && typeof tok.accessToken === 'string') parsed.google.accessToken = tok.accessToken;
            if (tok && typeof tok.tokenExpiry === 'number') parsed.google.tokenExpiry = tok.tokenExpiry;
          }
        } catch (_) {}
      }
      if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.loadOAuthSession === 'function') {
        try {
          const tokRaw = global.ByteNotesAndroid.loadOAuthSession();
          if (tokRaw) {
            const tok = JSON.parse(tokRaw);
            const hasNativeAuth = !!(tok && (tok.accessToken || tok.hasRefreshToken));
            if (!parsed && hasNativeAuth) {
              parsed = { mode: 'sync', onboarded: true, google: {} };
            }
            if (parsed && tok) {
              parsed.google = parsed.google || {};
              if (typeof tok.accessToken === 'string' && tok.accessToken) parsed.google.accessToken = tok.accessToken;
              if (typeof tok.tokenExpiry === 'number' && tok.tokenExpiry) parsed.google.tokenExpiry = tok.tokenExpiry;
              if (typeof tok.clientSecret === 'string' && tok.clientSecret) parsed.google.clientSecret = tok.clientSecret;
              if (typeof tok.clientId === 'string' && tok.clientId && !parsed.google.clientId) parsed.google.clientId = tok.clientId;
              if (typeof tok.name === 'string' && tok.name && !parsed.google.name) parsed.google.name = tok.name;
              if (typeof tok.email === 'string' && tok.email && !parsed.google.email) parsed.google.email = tok.email;
              if (typeof tok.picture === 'string' && tok.picture && !parsed.google.picture) parsed.google.picture = tok.picture;
              if (typeof tok.spreadsheetId === 'string' && tok.spreadsheetId && !parsed.google.spreadsheetId) parsed.google.spreadsheetId = tok.spreadsheetId;
              if (typeof tok.folderId === 'string' && tok.folderId && !parsed.google.folderId) parsed.google.folderId = tok.folderId;
            }
          }
        } catch (_) {}
      }
      if (parsed && !isDesktop && parsed.mode === 'sync' && hasGoogleSession(parsed)) parsed.notes = mergeCachedNotes(parsed.notes, readSyncCache());
      return parsed;
    } catch (_) { return null; }
  }

  async function savePortableState(stateObj) {
    // Never write raw OAuth accessToken, tokenExpiry, clientSecret, or synced cloud notes to localStorage
    const sanitizedJson = sanitizeStateForLocalStorage(stateObj);
    let mainSaved = false;
    if (sanitizedJson !== null) {
      try { localStorage.setItem('bytenotes_state_v1', sanitizedJson); mainSaved = true; } catch (_) {}
      if (!mainSaved) {
        // Storage full: this device's own notes come first, the synced-note cache can be rebuilt from Drive
        try { localStorage.removeItem(SYNC_CACHE_KEY); localStorage.setItem('bytenotes_state_v1', sanitizedJson); mainSaved = true; } catch (_) {}
      }
    }
    if (!isDesktop) {
      if (stateObj && stateObj.mode === 'sync' && hasGoogleSession(stateObj) && Array.isArray(stateObj.notes)) {
        if (mainSaved) writeSyncCache(stateObj.notes.filter((n) => isCloudSyncedNote(n)));
      } else {
        try { localStorage.removeItem(SYNC_CACHE_KEY); } catch (_) {}
      }
    }
    if (!isDesktop && !isAndroid) {
      try {
        const g = stateObj && stateObj.google;
        if (g && g.accessToken) {
          sessionStorage.setItem(SESSION_TOKEN_KEY, JSON.stringify({
            accessToken: g.accessToken,
            tokenExpiry: Number(g.tokenExpiry) || 0
          }));
        } else {
          sessionStorage.removeItem(SESSION_TOKEN_KEY);
        }
        sessionStorage.removeItem(SESSION_SYNC_CACHE_KEY);
      } catch (_) {}
    }
    if (isAndroid && global.ByteNotesAndroid) {
      const g = stateObj && stateObj.google;
      if (g && g.accessToken && typeof global.ByteNotesAndroid.saveOAuthSession === 'function') {
        try {
          global.ByteNotesAndroid.saveOAuthSession(String(g.accessToken), Number(g.tokenExpiry) || 0);
        } catch (_) {}
      }
      if (g && typeof global.ByteNotesAndroid.saveOAuthSecret === 'function') {
        try {
          global.ByteNotesAndroid.saveOAuthSecret(String(g.clientSecret || ''));
        } catch (_) {}
      }
      if (typeof global.ByteNotesAndroid.saveOAuthMeta === 'function') {
        try {
          global.ByteNotesAndroid.saveOAuthMeta(JSON.stringify({
            clientId: (g && g.clientId) || '',
            name: (g && g.name) || '',
            email: (g && g.email) || '',
            picture: (g && g.picture) || '',
            spreadsheetId: (g && g.spreadsheetId) || '',
            folderId: (g && g.folderId) || '',
            lang: (stateObj && stateObj.settings && stateObj.settings.language) || ''
          }));
        } catch (_) {}
      }
    }
    if (isDesktop) {
      // Desktop host encrypts google.accessToken & google.clientSecret via Windows DPAPI
      // and keeps synced cloud notes ONLY in volatile Temp\sync_display_cache (never Notes.xlsx)
      const fullJson = JSON.stringify(stateObj);
      try { await invokeDesktop('saveState', { json: fullJson }); } catch (e) { console.warn('Desktop saveState error:', e); }
    }
  }

  function windowAction(cmd) { if (isDesktop) invokeDesktop('windowAction', { cmd }).catch(() => {}); }

  // followSystem: the "System" theme is chosen, so the window must keep following Windows (never be pinned
  // to the theme it showed a moment ago, or it would stay light after Windows turns dark)
  function setBackdrop(bgStyle, theme, followSystem) {
    if (isDesktop) {
      document.body.classList.toggle('native-acrylic', bgStyle === 'acrylic');
      invokeDesktop('setBackdrop', { bgStyle, theme, system: !!followSystem }).catch(() => {});
    } else {
      document.body.classList.remove('native-acrylic');
    }
    if (isAndroid && typeof global.ByteNotesAndroid.setStatusBarTheme === 'function') {
      const isDark = theme === 'dark' || theme === 'oled' || bgStyle === 'black' || bgStyle === 'acrylic' || bgStyle === 'matrix' || (bgStyle === 'seasonal' && theme !== 'light');
      try { global.ByteNotesAndroid.setStatusBarTheme(isDark); } catch (_) {}
    }
  }

  function setAlwaysOnTop(enabled) { return isDesktop ? invokeDesktop('setAlwaysOnTop', { enabled: !!enabled }) : Promise.resolve({ ok: true }); }
  function setTrayEnabled(enabled) { return isDesktop ? invokeDesktop('setTray', { enabled: !!enabled }) : Promise.resolve({ ok: true }); }
  function setDesktopBehaviors(opts) { return isDesktop ? invokeDesktop('setDesktopBehaviors', opts || {}) : Promise.resolve({ ok: true }); }
  async function resetAllData() {
    try { localStorage.clear(); } catch (_) {}
    try { sessionStorage.clear(); } catch (_) {}
    clearGoogleRefresh();
    if (isAndroid && global.ByteNotesAndroid) {
      if (typeof global.ByteNotesAndroid.clearOAuthSession === 'function') {
        try { global.ByteNotesAndroid.clearOAuthSession(); } catch (_) {}
      } else if (typeof global.ByteNotesAndroid.saveOAuthSession === 'function') {
        try { global.ByteNotesAndroid.saveOAuthSession('', 0); } catch (_) {}
      }
      if (typeof global.ByteNotesAndroid.saveOAuthSecret === 'function') {
        try { global.ByteNotesAndroid.saveOAuthSecret(''); } catch (_) {}
      }
      if (typeof global.ByteNotesAndroid.saveOAuthMeta === 'function') {
        try { global.ByteNotesAndroid.saveOAuthMeta(JSON.stringify({ clientId: '', name: '', email: '', picture: '', spreadsheetId: '', folderId: '' })); } catch (_) {}
      }
      if (typeof global.ByteNotesAndroid.syncReminders === 'function') {
        try { global.ByteNotesAndroid.syncReminders('[]'); } catch (_) {}
      }
      if (typeof global.ByteNotesAndroid.configureBackgroundSync === 'function') {
        try { global.ByteNotesAndroid.configureBackgroundSync(false, 0, '', 'en'); } catch (_) {}
      }
      lastSyncedRemindersJson = null;
      lastBgSyncConfigKey = null;
    }
    if (isDesktop) {
      try { await invokeDesktop('resetAllData', {}); } catch (_) {}
    }
    return { reset: true };
  }
  function updateTrayLocale(labels) { return isDesktop ? invokeDesktop('updateTrayLocale', labels) : Promise.resolve({ ok: true }); }
  function setGlobalHotkey(shortcut) { return isDesktop ? invokeDesktop('setHotkey', { shortcut }) : Promise.resolve({ registered: false, desktopOnly: true }); }

  // Default Editor & Local-File Bridge
  function getDefaultEditorStatus() { return isDesktop ? invokeDesktop('getDefaultEditorStatus', {}) : Promise.resolve({ registered: [], desktopOnly: true }); }
  function registerDefaultEditor(extensions) { return isDesktop ? invokeDesktop('registerDefaultEditor', { extensions }) : Promise.resolve({ ok: false }); }
  function unregisterDefaultEditor(extensions) { return isDesktop ? invokeDesktop('unregisterDefaultEditor', { extensions }) : Promise.resolve({ ok: false }); }
  function openDefaultAppsSettings() { return isDesktop ? invokeDesktop('openDefaultAppsSettings', {}) : Promise.resolve({ ok: false }); }
  function fileExistsAndRead(path, encoding) { return isDesktop ? invokeDesktop('fileExistsAndRead', { path, encoding: encoding || noteEncodingForPath(path) }) : Promise.resolve({ exists: false }); }
  function decodeImageToPng(base64, ext) {
    if (!base64) return Promise.resolve({ ok: false });
    if (isDesktop) return invokeDesktop('decodeImageToPng', { base64: String(base64), ext: String(ext || '') }).catch(() => ({ ok: false }));
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.decodeImageToPng === 'function') {
      try {
        const out = global.ByteNotesAndroid.decodeImageToPng(String(base64), String(ext || ''));
        if (out) return Promise.resolve({ ok: true, base64: String(out) });
      } catch (_) {}
    }
    return Promise.resolve({ ok: false });
  }
  // The note opened from this file picked a code page on its format label (UTF-8 = default, not sent)
  function noteEncodingForPath(path) {
    try {
      const p = String(path || '').toLowerCase();
      const st = global.BN_STORAGE && global.BN_STORAGE.getState ? global.BN_STORAGE.getState() : null;
      const n = st && (st.notes || []).find((x) => !x.deleted && x.localFilePath && x.localFilePath.toLowerCase() === p);
      const enc = n && n.encoding ? String(n.encoding) : '';
      return enc && enc !== 'utf-8' ? enc : undefined;
    } catch (_) { return undefined; }
  }
  function saveLocalFile(path, content, encoding) { return isDesktop ? invokeDesktop('saveLocalFile', { path, content, encoding: encoding || noteEncodingForPath(path) }) : Promise.resolve({ ok: false }); }
  // Desktop: the note of an opened file is saved / closed / deleted -> an archiver (7-Zip …) waiting on it may update the archive
  function localFileDone(path) { return isDesktop ? invokeDesktop('localFileDone', { path }) : Promise.resolve({ ok: false }); }
  function saveLocalFileBase64(path, base64) { return isDesktop ? invokeDesktop('saveLocalFileBase64', { path, base64 }) : Promise.resolve({ ok: false }); }
  function runLocalScript(path, mode) { return isDesktop ? invokeDesktop('runLocalScript', { path, mode }) : Promise.resolve({ ok: false }); }
  // /scheduledtasks: every request of schedule.js to the Windows app
  function sched(action, payload, timeout) { return isDesktop ? invokeDesktop(action, payload || {}, timeout) : Promise.reject(new Error('unsupported')); }
  // /code cards: kind = cmd | ps1 | sh with mode = file | lines.
  // Note command lines: kind = cmd | bat | ps1 | run; opens a terminal (or Win+R style start) on the desktop app
  function runCommand(kind, command, mode) { return isDesktop ? invokeDesktop('runCommand', mode ? { kind, command, mode } : { kind, command }) : Promise.resolve({ ok: false, unsupported: true }); }
  function saveFileDialog(filename, content, encoding) { return isDesktop ? invokeDesktop('saveFileDialog', { filename, content, encoding }, 0) : Promise.resolve({ saved: false }); }
  function saveFileDialogBase64(filename, base64) { return isDesktop ? invokeDesktop('saveFileDialogBase64', { filename, base64 }, 0) : Promise.resolve({ saved: false }); }
  function openExternalUrl(url) { return isDesktop ? invokeDesktop('openExternalUrl', { url }) : Promise.resolve({ ok: false }); }
  // Windows clipboard RTF (formatted text from Notepad / WordPad, which offer no HTML)
  function getClipboardRich() { return isDesktop ? invokeDesktop('getClipboardRich', {}) : Promise.resolve({ text: '', rtf: '' }); }
  function addClipboardRtf(text, rtf, notepadMd) { return isDesktop ? invokeDesktop('addClipboardRtf', { text, rtf, notepadMd: notepadMd || '' }) : Promise.resolve({ ok: false }); }
  // Plain clipboard text for buttons (the web clipboard API cannot read in the app's web views)
  async function readClipboardText() {
    if (isAndroid && typeof global.ByteNotesAndroid.readClipboardText === 'function') {
      try { return String(global.ByteNotesAndroid.readClipboardText() || ''); } catch (_) {}
    }
    if (isDesktop) { try { const r = await invokeDesktop('getClipboardText', {}); return String((r && r.text) || ''); } catch (_) {} }
    try { return await navigator.clipboard.readText(); } catch (_) { return ''; }
  }
  // Very light touch feedback ("tick" for buttons and slider steps, "grab" when something is picked up).
  // The Android app uses the phone's own light haptic tick; phone browsers get the shortest possible vibration.
  let lastHapticAt = 0;
  function haptic(kind) {
    const now = Date.now();
    if (now - lastHapticAt < 30) return;
    lastHapticAt = now;
    try {
      if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.haptic === 'function') { global.ByteNotesAndroid.haptic(kind === 'grab' ? 'grab' : 'tick'); return; }
      if (navigator.vibrate) navigator.vibrate(kind === 'grab' ? 3 : 1);
    } catch (_) {}
  }
  async function writeClipboardText(text) {
    const s = String(text || '');
    if (isAndroid && typeof global.ByteNotesAndroid.writeClipboardText === 'function') {
      try { global.ByteNotesAndroid.writeClipboardText(s); return true; } catch (_) {}
    }
    if (isDesktop) { try { const r = await invokeDesktop('setClipboardText', { text: s }); if (r && r.ok) return true; } catch (_) {} }
    try { await navigator.clipboard.writeText(s); return true; } catch (_) {}
    try {
      const ta = document.createElement('textarea'); ta.value = s; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (_) { return false; }
  }
  function prepareEmailSend(opts) { return isDesktop ? invokeDesktop('prepareEmailSend', opts || {}) : Promise.resolve({ ok: false }); }
  function printCurrentDocument(title) {
    if (isAndroid && typeof global.ByteNotesAndroid.printNote === 'function') {
      try { global.ByteNotesAndroid.printNote(String(title || 'Byte Notes')); return true; } catch (_) {}
    }
    try { global.print(); return true; }
    catch (_) {
      if (isDesktop) { invokeDesktop('showPrintDialog', {}).catch(() => {}); return true; }
      return false;
    }
  }
  function scanFolderWithSha256(path) { return isDesktop ? invokeDesktop('scanFolderWithSha256', { path }) : Promise.resolve({ files: [] }); }
  function copyFileBridge(srcPath, destPath) { return isDesktop ? invokeDesktop('copyFileBridge', { srcPath, destPath }) : Promise.resolve({ ok: false }); }
  function readTextFileBridge(path) { return isDesktop ? invokeDesktop('readTextFileBridge', { path }) : Promise.resolve({ content: '' }); }
  // Resolves OS paths (and folder/file kind) of dropped File objects via WebView2 postMessageWithAdditionalObjects.
  // `files` must be an Array of File captured synchronously inside the drop event.
  function resolveDroppedFiles(files) {
    return new Promise((resolve) => {
      const list = Array.from(files || []);
      if (!isDesktop || !list.length || typeof global.chrome.webview.postMessageWithAdditionalObjects !== 'function') { resolve({ items: [] }); return; }
      const id = 'req_' + (reqSeq++);
      const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); resolve({ items: [] }); } }, 15000);
      pending.set(id, {
        resolve: (val) => { clearTimeout(timer); resolve(val && Array.isArray(val.items) ? val : { items: [] }); },
        reject: () => { clearTimeout(timer); resolve({ items: [] }); }
      });
      try {
        global.chrome.webview.postMessageWithAdditionalObjects(JSON.stringify({ id, action: 'resolveDropPaths', payload: {} }), list);
      } catch (_) {
        pending.delete(id); clearTimeout(timer); resolve({ items: [] });
      }
    });
  }

  // Desktop note widgets
  function widgetHello() { return isDesktop ? invokeDesktop('widgetHello', {}) : Promise.resolve({}); }
  function widgetSync(payload) { return isDesktop ? invokeDesktop('widgetSync', payload || {}) : Promise.resolve({}); }
  function widgetAdd(noteId) { return isDesktop ? invokeDesktop('widgetAdd', { noteId }) : Promise.resolve({}); }
  function widgetRemove(noteId) { return isDesktop ? invokeDesktop('widgetRemove', { noteId }) : Promise.resolve({ ok: false }); }
  function widgetSetNote(widgetId, noteId) { return isDesktop ? invokeDesktop('widgetSetNote', { widgetId: String(widgetId), noteId }) : Promise.resolve({}); }
  function widgetUnlockResult(payload) { return isDesktop ? invokeDesktop('widgetUnlockResult', payload || {}) : Promise.resolve({}); }
  function widgetSyncUnlock(payload) { return isDesktop ? invokeDesktop('widgetSyncUnlock', payload || {}) : Promise.resolve({}); }
  function widgetSyncRelock(noteId) { return isDesktop ? invokeDesktop('widgetSyncRelock', { noteId: String(noteId || '') }) : Promise.resolve({}); }
  function flushWidgetEdits() { return isDesktop ? invokeDesktop('widgetFlushEdits', {}, 3000) : Promise.resolve({}); }
  function widgetPopupClosed() { return isDesktop ? invokeDesktop('widgetPopupClosed', {}) : Promise.resolve({}); }

  function notifyWebReady() { if (isDesktop) invokeDesktop('webReady', {}).catch(() => {}); }
  function notifyExitFlushDone() { if (isDesktop) invokeDesktop('exitFlushDone', {}).catch(() => {}); }

  function shareNoteAndroid(title, content) {
    if (isAndroid && typeof global.ByteNotesAndroid.shareNote === 'function') {
      global.ByteNotesAndroid.shareNote(String(title || 'Byte Notes'), String(content || ''));
      return true;
    }
    return false;
  }

  let lastSyncedRemindersJson = null;
  let lastBgSyncConfigKey = null;

  function configureAndroidBackgroundSync(cfg) {
    if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.configureBackgroundSync !== 'function') return false;
    try {
      const enabled = !!(cfg && cfg.enabled);
      const hours = Number(cfg && cfg.intervalHours != null ? cfg.intervalHours : 1) || 0;
      const sheetId = String((cfg && cfg.spreadsheetId) || '');
      const lang = String((cfg && cfg.lang) || 'en');
      const key = `${enabled}|${hours}|${sheetId}|${lang}`;
      if (key === lastBgSyncConfigKey) return true;
      global.ByteNotesAndroid.configureBackgroundSync(enabled, hours, sheetId, lang);
      lastBgSyncConfigKey = key;
      return true;
    } catch (_) {
      return false;
    }
  }

  function syncAndroidReminders(items, force) {
    if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.syncReminders !== 'function') return false;
    try {
      const json = JSON.stringify(Array.isArray(items) ? items : []);
      if (!force && json === lastSyncedRemindersJson) return true;
      global.ByteNotesAndroid.syncReminders(json);
      lastSyncedRemindersJson = json;
      return true;
    } catch (_) {
      return false;
    }
  }

  function getFiredAndroidReminders() {
    if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.getFiredReminders !== 'function') return {};
    try {
      const raw = global.ByteNotesAndroid.getFiredReminders();
      const parsed = raw ? JSON.parse(raw) : {};
      return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  // Every device shows each date of a reminder once, whichever device rang first. This device remembers what it has
  // shown: true = show it now (and it is remembered). late = another device already moved the reminder on; only
  // dates of the last week count, and none from before this device kept this list.
  const REM_SEEN_KEY = 'bn_rem_seen', REM_LATE_MS = 7 * 86400000;
  let remSeen = null;
  function claimReminder(key, at, late) {
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.claimReminder === 'function') {
      try { return !!global.ByteNotesAndroid.claimReminder(String(key), String(Math.round(at) || 0), !!late); } catch (_) { return false; }
    }
    const now = Date.now();
    if (!remSeen) { try { remSeen = JSON.parse(global.localStorage.getItem(REM_SEEN_KEY) || 'null'); } catch (_) {} }
    let fresh = false;
    if (!remSeen || typeof remSeen.k !== 'object' || !remSeen.k) { remSeen = { since: now, k: {} }; fresh = true; }
    const ok = !!key && !remSeen.k[key] && !(late && (at <= remSeen.since || now - at > REM_LATE_MS));
    if (ok) {
      remSeen.k[key] = now;
      Object.keys(remSeen.k).forEach((x) => { if (now - remSeen.k[x] > 40 * 86400000) delete remSeen.k[x]; });
    }
    if (ok || fresh) { try { global.localStorage.setItem(REM_SEEN_KEY, JSON.stringify(remSeen)); } catch (_) {} }
    return ok;
  }

  // Windows: the reminder notifications that are still open. live = { id: [seen, closed, last ring] } of all reminders.
  // Closes / renews them as needed and returns { closed: [{id, at}], open: [{id, at}] }
  function syncReminderToasts(live) { return isDesktop ? invokeDesktop('reminderToasts', { live: live || {} }, 8000) : Promise.resolve({ closed: [], open: [] }); }
  // Android: notifications the user removed or tapped, { id: date }
  function getAndroidReminderAcks() {
    try { return JSON.parse((isAndroid && typeof global.ByteNotesAndroid.getReminderAcks === 'function' && global.ByteNotesAndroid.getReminderAcks()) || '{}') || {}; } catch (_) { return {}; }
  }
  function closeAndroidReminder(id, at) {
    try { if (isAndroid && typeof global.ByteNotesAndroid.closeReminder === 'function') global.ByteNotesAndroid.closeReminder(String(id), String(Math.round(at) || 0)); } catch (_) {}
  }

  function requestNotificationPermission() {
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.requestNotificationPermission === 'function') {
      try { global.ByteNotesAndroid.requestNotificationPermission(); return true; } catch (_) {}
    }
    if (typeof global.Notification === 'function' && global.Notification.permission === 'default') {
      try { global.Notification.requestPermission(); return true; } catch (_) {}
    }
    return false;
  }

  // meta = { id, noteId, at }: the reminder a tap on the notification opens
  async function showNotification(title, body, meta) {
    const m = { id: String((meta && meta.id) || ''), noteId: String((meta && meta.noteId) || ''), at: Math.round(Number(meta && meta.at) || 0) };
    const t = String(title || 'Byte Notes');
    const b = String(body || '');
    if (isDesktop) {
      try { await invokeDesktop('showNotification', { title: t, body: b, id: m.id, noteId: m.noteId, at: m.at }); return true; } catch (_) {}
    }
    if (isAndroid && (m.id || m.noteId) && typeof global.ByteNotesAndroid.showReminder === 'function') {
      try { global.ByteNotesAndroid.showReminder(t, b, JSON.stringify(m)); return true; } catch (_) {}
    }
    if (isAndroid && typeof global.ByteNotesAndroid.showNotification === 'function') {
      try { global.ByteNotesAndroid.showNotification(t, b); return true; } catch (_) {}
    }
    if (typeof global.Notification === 'function') {
      const show = () => {
        const n = new global.Notification(t, { body: b });
        n.onclick = () => { try { global.focus(); n.close(); } catch (_) {} if (m.id || m.noteId) emitHostEvent('openReminder', m); };
      };
      try {
        if (global.Notification.permission === 'granted') { show(); return true; }
        if (global.Notification.permission !== 'denied') {
          const perm = await global.Notification.requestPermission();
          if (perm === 'granted') { show(); return true; }
        }
      } catch (_) {}
    }
    return false;
  }

  async function pickFolder() {
    if (isDesktop) return invokeDesktop('pickFolder', {}, 0);
    if (typeof global.showDirectoryPicker === 'function') {
      const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
      return { path: handle.name, handle };
    }
    throw new Error('Folder picker requires Windows Desktop app or a Chromium browser with File System Access API.');
  }

  async function readFolderFiles(folderPath, extensions) {
    if (isDesktop) return invokeDesktop('readFolderFiles', { path: folderPath, extensions: extensions || ['.md', '.txt', '.html', '.json', '.enex'] });
    throw new Error('Direct folder path read requires Windows Desktop app.');
  }

  async function writeTextFile(filePath, content) {
    if (isDesktop) return invokeDesktop('writeTextFile', { path: filePath, content });
    throw new Error('Direct file write requires Windows Desktop app.');
  }

  function invokeAndroidHttp(payload) {
    return new Promise((resolve, reject) => {
      if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.httpFetch !== 'function') {
        reject(new Error('Android HTTP bridge unavailable.'));
        return;
      }
      const id = 'ahttp_' + (reqSeq++);
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error('Android HTTP request timeout.'));
        }
      }, 60000);
      pending.set(id, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); }
      });
      try {
        global.ByteNotesAndroid.httpFetch(id, JSON.stringify(payload || {}));
      } catch (err) {
        if (pending.has(id)) {
          pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      }
    });
  }

  onHostEvent('androidHttpResult', (data) => {
    if (!data || !data.reqId || !pending.has(data.reqId)) return;
    const { resolve } = pending.get(data.reqId);
    pending.delete(data.reqId);
    resolve({
      status: Number(data.status) || 0,
      ok: !!data.ok,
      body: typeof data.body === 'string' ? data.body : String(data.error || '')
    });
  });

  // Android pickers (attachment menu > location / contact): the answer comes back as a host event with the request id
  const nativePending = new Map();
  function invokeAndroidNative(method, timeoutMs, ...args) {
    return new Promise((resolve) => {
      if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid[method] !== 'function') { resolve({ ok: false, error: 'unsupported' }); return; }
      const id = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      const timer = setTimeout(() => { if (nativePending.delete(id)) resolve({ ok: false, error: 'timeout' }); }, timeoutMs);
      nativePending.set(id, (val) => { clearTimeout(timer); resolve(val || { ok: false }); });
      try { global.ByteNotesAndroid[method](id, ...args); }
      catch (err) { if (nativePending.delete(id)) { clearTimeout(timer); resolve({ ok: false, error: String((err && err.message) || err) }); } }
    });
  }
  // Contact number: call, SMS, WhatsApp / Signal message or call (number = international digits, no +)
  function phoneAction(kind, number) {
    if (isAndroid) return invokeAndroidNative('phoneAction', 120000, String(kind || ''), String(number || ''));
    if (isDesktop) return invokeDesktop('phoneAction', { kind: String(kind || ''), number: String(number || '') });
    return Promise.resolve({ ok: false, error: 'unsupported' });
  }
  // Location line: the map app chosen on the phone (geo: link)
  function openGeo(lat, lng, label) {
    try { if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.openGeo === 'function') { global.ByteNotesAndroid.openGeo(Number(lat), Number(lng), String(label || '')); return true; } } catch (_) {}
    return false;
  }
  ['androidLocation', 'androidContact', 'androidPhoneResult', 'androidUpdateDownloadResult', 'androidUpdateInstallResult'].forEach((evt) => onHostEvent(evt, (data) => {
    const fn = data && data.reqId ? nativePending.get(data.reqId) : null;
    if (!fn) return;
    nativePending.delete(data.reqId);
    fn(data);
  }));
  function requestLocation() { return invokeAndroidNative('requestLocation', 60000); }
  function pickContact() { return invokeAndroidNative('pickContact', 600000); }
  function getDesktopUpdateInfo() { return isDesktop ? invokeDesktop('getUpdateInfo', {}) : Promise.resolve({ isSelfContained: false, assetName: '' }); }
  function downloadDesktopUpdate(url) { return isDesktop ? invokeDesktop('downloadDesktopUpdate', { url: String(url || '') }, 600000) : Promise.reject(new Error('Desktop only')); }
  function applyDesktopUpdate(path) { return isDesktop ? invokeDesktop('applyDesktopUpdate', { path: String(path || '') }, 30000) : Promise.reject(new Error('Desktop only')); }
  function downloadAndroidUpdate(url, version) { return isAndroid ? invokeAndroidNative('downloadAndroidUpdate', 600000, String(url || ''), String(version || '')) : Promise.resolve({ ok: false, error: 'unsupported' }); }
  // Milliseconds since a desktop widget was last clicked, scrolled or typed in (Infinity elsewhere)
  async function nativeIdleMs() {
    if (!isDesktop) return Infinity;
    const r = await invokeDesktop('getIdleMs', {}, 5000);
    return r && Number.isFinite(Number(r.ms)) ? Number(r.ms) : Infinity;
  }
  // Android installs our update without its question screen (Android 12+, not on every maker's phone)
  function androidUpdatesQuietly() {
    try { return !!(isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.updatesQuietly === 'function' && global.ByteNotesAndroid.updatesQuietly()); } catch (_) { return false; }
  }
  function installAndroidUpdate(apkPath) { return isAndroid ? invokeAndroidNative('installAndroidUpdate', 30000, String(apkPath || '')) : Promise.resolve({ ok: false, error: 'unsupported' }); }
  function isAndroidForeground() {
    if (!isAndroid) return !document.hidden;
    if (global.ByteNotesAndroid && typeof global.ByteNotesAndroid.isAppInForeground === 'function') {
      try { return !!global.ByteNotesAndroid.isAppInForeground(); } catch (_) {}
    }
    return !document.hidden;
  }
  function hasVerifiedAndroidUpdate(apkPath) {
    if (!isAndroid || !apkPath || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.hasVerifiedUpdateApk !== 'function') return false;
    try { return !!global.ByteNotesAndroid.hasVerifiedUpdateApk(String(apkPath)); } catch (_) { return false; }
  }
  function findDownloadedAndroidUpdate(version) {
    if (!isAndroid || !version || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.findDownloadedUpdate !== 'function') return '';
    try { return String(global.ByteNotesAndroid.findDownloadedUpdate(String(version)) || ''); } catch (_) { return ''; }
  }
  function cleanupAndroidUpdateApks() {
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.cleanupUpdateApks === 'function') {
      try { global.ByteNotesAndroid.cleanupUpdateApks(); } catch (_) {}
    }
  }

  // http(s) address on the open internet: not this device, not the home / company network. Names are checked here,
  // what a name (or a redirect) really points to is checked natively (publicOnly).
  function isPublicHttpUrl(raw) {
    let u;
    try { u = new URL(String(raw || '')); } catch (_) { return false; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    if (h.startsWith('[')) return /^\[[23][0-9a-f]{3}:/.test(h); // only global IPv6
    const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
    if (ip) {
      const a = Number(ip[1]), b = Number(ip[2]);
      return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)));
    }
    return h.includes('.') && !/\.(local|localhost|lan|home|internal|intranet|corp|home\.arpa)$/.test(h);
  }

  async function httpFetch(url, options) {
    const opts = options || {};
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.httpFetch === 'function') {
      return invokeAndroidHttp({
        url,
        method: opts.method || 'GET',
        headers: opts.headers || {},
        body: opts.body || null,
        bodyBase64: opts.bodyBase64 || null,
        responseType: opts.responseType || 'text',
        maxBytes: opts.maxBytes || 0,
        publicOnly: !!opts.publicOnly
      });
    }
    if (isDesktop) {
      return invokeDesktop('httpFetch', {
        url,
        method: opts.method || 'GET',
        headers: opts.headers || {},
        body: opts.body || null,
        bodyBase64: opts.bodyBase64 || null,
        responseType: opts.responseType || 'text',
        maxBytes: opts.maxBytes || 0,
        publicOnly: !!opts.publicOnly
      });
    }
    let fetchBody = opts.body || undefined;
    if (opts.bodyBase64) {
      const bin = atob(opts.bodyBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      fetchBody = arr;
    }
    const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 45000;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = (ctrl && timeoutMs > 0) ? setTimeout(() => { try { ctrl.abort(); } catch (_) {} }, timeoutMs) : null;
    let resp;
    try {
      resp = await fetch(url, { method: opts.method || 'GET', headers: opts.headers || {}, body: fetchBody, signal: ctrl ? ctrl.signal : undefined });
    } catch (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('Network request timed out.');
      throw err;
    }
    try {
      if (opts.responseType === 'base64' && resp.ok) {
        const buf = new Uint8Array(await resp.arrayBuffer());
        let bin = '';
        const chunk = 0x8000;
        for (let i = 0; i < buf.length; i += chunk) {
          bin += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
        }
        return { status: resp.status, ok: resp.ok, body: btoa(bin) };
      }
      return { status: resp.status, ok: resp.ok, body: await resp.text() };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Built-in Google sign-in: the app build may carry a Google Client ID (from the repository secrets, never the source).
  // Only the ID comes to the page; the native side fills in the secret itself.
  async function getBuiltinGoogleClientId() {
    try {
      if (isDesktop) { const r = await invokeDesktop('getBuiltinGoogle', {}); return (r && r.clientId) || ''; }
      if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.getBuiltinGoogleClientId === 'function') return String(global.ByteNotesAndroid.getBuiltinGoogleClientId() || '');
    } catch (_) {}
    return '';
  }

  async function startGoogleOAuthDesktop(clientId, scopes, clientSecret) {
    if (!isDesktop) throw new Error('Desktop OAuth requires Windows Desktop app.');
    return invokeDesktop('startGoogleOAuth', { clientId, scopes, clientSecret: clientSecret || '' }, 210000);
  }

  function startGoogleOAuthAndroid(clientId, scopes, clientSecret) {
    return new Promise((resolve, reject) => {
      if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.startGoogleOAuth !== 'function') {
        reject(new Error('Android OAuth bridge unavailable.'));
        return;
      }
      const id = 'aoauth_' + (reqSeq++);
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          reject(new Error('Google sign-in timed out.'));
        }
      }, 210000);
      pending.set(id, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); }
      });
      try {
        global.ByteNotesAndroid.startGoogleOAuth(id, clientId, scopes, clientSecret || '');
      } catch (err) {
        if (pending.has(id)) {
          pending.delete(id);
          clearTimeout(timer);
          reject(err);
        }
      }
    });
  }

  // Silent access-token renewal with the refresh token the native app kept from sign-in (offline access).
  // The refresh token never reaches the web layer: Windows keeps it DPAPI-encrypted, Android in app-private storage.
  function refreshGoogleToken(clientId, clientSecret) {
    if (isDesktop) return invokeDesktop('refreshGoogleToken', { clientId: clientId || '', clientSecret: clientSecret || '' });
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.refreshGoogleToken === 'function') {
      return new Promise((resolve, reject) => {
        const id = 'arefresh_' + (reqSeq++);
        const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('Token refresh timed out.')); } }, 30000);
        pending.set(id, {
          resolve: (val) => { clearTimeout(timer); resolve(val); },
          reject: (err) => { clearTimeout(timer); reject(err); }
        });
        try { global.ByteNotesAndroid.refreshGoogleToken(id, clientId || '', clientSecret || ''); }
        catch (err) { if (pending.has(id)) { pending.delete(id); clearTimeout(timer); reject(err); } }
      });
    }
    return Promise.reject(new Error('no_refresh_token'));
  }
  function canRefreshGoogleToken() {
    return isDesktop || !!(isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.refreshGoogleToken === 'function');
  }
  function clearGoogleRefresh() {
    if (isDesktop) return invokeDesktop('clearGoogleRefresh', {}).catch(() => ({}));
    if (isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.clearGoogleRefresh === 'function') {
      try { global.ByteNotesAndroid.clearGoogleRefresh(); } catch (_) {}
    }
    return Promise.resolve({});
  }

  onHostEvent('androidOAuthResult', (data) => {
    if (!data || !data.reqId || !pending.has(data.reqId)) return;
    const { resolve, reject } = pending.get(data.reqId);
    pending.delete(data.reqId);
    if (data.ok && data.access_token) {
      lastBgSyncConfigKey = null;
      resolve({ access_token: data.access_token, expires_in: data.expires_in || 3500 });
    } else reject(new Error(data.error || 'Google OAuth failed.'));
  });

  function checkPendingAndroidOAuthResult() {
    if (!isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.consumePendingOAuthResult !== 'function') return;
    try {
      const raw = global.ByteNotesAndroid.consumePendingOAuthResult();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.reqId) emitHostEvent('androidOAuthResult', parsed);
      }
    } catch (_) {}
  }

  if (isAndroid) {
    global.addEventListener('focus', checkPendingAndroidOAuthResult);
    if (global.document) {
      global.document.addEventListener('visibilitychange', () => {
        if (!global.document.hidden) checkPendingAndroidOAuthResult();
      });
    }
  }

  global.BN_BRIDGE = {
    isDesktop, isAndroid, haptic, onHostEvent, loadPortableState, savePortableState, clearSessionTokens, clearSyncTempCache, sanitizeStateForLocalStorage,
    windowAction, setBackdrop, setAlwaysOnTop, setTrayEnabled, setDesktopBehaviors, resetAllData, updateTrayLocale,
    setGlobalHotkey, getDefaultEditorStatus, registerDefaultEditor, unregisterDefaultEditor,
    openDefaultAppsSettings, fileExistsAndRead, decodeImageToPng, saveLocalFile, saveLocalFileBase64, localFileDone, runLocalScript, runCommand, sched, saveFileDialog, saveFileDialogBase64,
    requestLocation, pickContact, phoneAction, openGeo,
    getDesktopUpdateInfo, downloadDesktopUpdate, applyDesktopUpdate, downloadAndroidUpdate, installAndroidUpdate, nativeIdleMs, androidUpdatesQuietly, isAndroidForeground, hasVerifiedAndroidUpdate, findDownloadedAndroidUpdate, cleanupAndroidUpdateApks,
    openExternalUrl, prepareEmailSend, printCurrentDocument, getClipboardRich, addClipboardRtf, readClipboardText, writeClipboardText,
    scanFolderWithSha256, copyFileBridge, readTextFileBridge, resolveDroppedFiles,
    widgetHello, widgetSync, widgetAdd, widgetRemove, widgetSetNote, widgetUnlockResult, widgetSyncUnlock, widgetSyncRelock, flushWidgetEdits, widgetPopupClosed,
    notifyWebReady, notifyExitFlushDone, shareNoteAndroid, showNotification, syncAndroidReminders, getFiredAndroidReminders, claimReminder, syncReminderToasts, getAndroidReminderAcks, closeAndroidReminder, requestNotificationPermission, configureAndroidBackgroundSync, pickFolder, readFolderFiles, writeTextFile, httpFetch, isPublicHttpUrl,
    startGoogleOAuthDesktop, startGoogleOAuthAndroid, refreshGoogleToken, canRefreshGoogleToken, clearGoogleRefresh, getBuiltinGoogleClientId
  };
})(window);

/* Text encodings for saved / exported files: UTF-8 (default), ANSI, Windows-1254, OEM 857.
   Single-byte tables (bytes 0x80-0xFF) generated from .NET code pages, so web, Android and desktop write the same bytes. */
(function (global) {
  'use strict';
  const HIGH = {
    1254: '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u008e\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u009e\u0178\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u011e\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u0130\u015e\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u011f\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u0131\u015f\u00ff',
    1252: '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178\u00a0\u00a1\u00a2\u00a3\u00a4\u00a5\u00a6\u00a7\u00a8\u00a9\u00aa\u00ab\u00ac\u00ad\u00ae\u00af\u00b0\u00b1\u00b2\u00b3\u00b4\u00b5\u00b6\u00b7\u00b8\u00b9\u00ba\u00bb\u00bc\u00bd\u00be\u00bf\u00c0\u00c1\u00c2\u00c3\u00c4\u00c5\u00c6\u00c7\u00c8\u00c9\u00ca\u00cb\u00cc\u00cd\u00ce\u00cf\u00d0\u00d1\u00d2\u00d3\u00d4\u00d5\u00d6\u00d7\u00d8\u00d9\u00da\u00db\u00dc\u00dd\u00de\u00df\u00e0\u00e1\u00e2\u00e3\u00e4\u00e5\u00e6\u00e7\u00e8\u00e9\u00ea\u00eb\u00ec\u00ed\u00ee\u00ef\u00f0\u00f1\u00f2\u00f3\u00f4\u00f5\u00f6\u00f7\u00f8\u00f9\u00fa\u00fb\u00fc\u00fd\u00fe\u00ff',
    857: '\u00c7\u00fc\u00e9\u00e2\u00e4\u00e0\u00e5\u00e7\u00ea\u00eb\u00e8\u00ef\u00ee\u0131\u00c4\u00c5\u00c9\u00e6\u00c6\u00f4\u00f6\u00f2\u00fb\u00f9\u0130\u00d6\u00dc\u00f8\u00a3\u00d8\u015e\u015f\u00e1\u00ed\u00f3\u00fa\u00f1\u00d1\u011e\u011f\u00bf\u00ae\u00ac\u00bd\u00bc\u00a1\u00ab\u00bb\u2591\u2592\u2593\u2502\u2524\u00c1\u00c2\u00c0\u00a9\u2563\u2551\u2557\u255d\u00a2\u00a5\u2510\u2514\u2534\u252c\u251c\u2500\u253c\u00e3\u00c3\u255a\u2554\u2569\u2566\u2560\u2550\u256c\u00a4\u00ba\u00aa\u00ca\u00cb\u00c8\uf8bb\u00cd\u00ce\u00cf\u2518\u250c\u2588\u2584\u00a6\u00cc\u2580\u00d3\u00df\u00d4\u00d2\u00f5\u00d5\u00b5\uf8bc\u00d7\u00da\u00db\u00d9\u00ec\u00ff\u00af\u00b4\u00ad\u00b1\uf8bd\u00be\u00b6\u00a7\u00f7\u00b8\u00b0\u00a8\u00b7\u00b9\u00b3\u00b2\u25a0\u00a0'
  };
  const cache = {};
  function ansiPage() {
    const lang = String((global.navigator && (global.navigator.language || '')) || '').toLowerCase();
    return lang.startsWith('tr') || (global.BN_I18N && global.BN_I18N.getLanguage && global.BN_I18N.getLanguage() === 'tr') ? 1254 : 1252;
  }
  function pageOf(enc) {
    const e = String(enc || '').toLowerCase();
    if (e === 'windows-1254') return 1254;
    if (e === 'oem857') return 857;
    if (e === 'ansi') return ansiPage();
    return 0; // UTF-8
  }
  function tables(cp) {
    if (cache[cp]) return cache[cp];
    const high = HIGH[cp];
    const dec = new Array(256), enc = new Map();
    for (let i = 0; i < 128; i++) { dec[i] = String.fromCharCode(i); enc.set(i, i); }
    for (let i = 0; i < 128; i++) { const ch = high.charCodeAt(i); dec[128 + i] = String.fromCharCode(ch); if (!enc.has(ch)) enc.set(ch, 128 + i); }
    return (cache[cp] = { dec, enc });
  }
  // String -> bytes in the chosen encoding (characters the code page lacks become '?')
  function encode(text, enc) {
    const s = String(text == null ? '' : text);
    const cp = pageOf(enc);
    if (!cp) return new TextEncoder().encode(s);
    const map = tables(cp).enc;
    const out = new Uint8Array(s.length);
    let n = 0;
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) i++; // astral char (emoji): not representable
      const b = map.get(c);
      out[n++] = b === undefined ? 63 : b;
    }
    return out.subarray(0, n);
  }
  // Bytes -> string; without a page: BOM / strict UTF-8, else ANSI (old Turkish files open readable)
  function decode(bytes, enc) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    let cp = pageOf(enc), used = enc || 'utf-8';
    if (!cp) {
      if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) return { text: new TextDecoder('utf-8').decode(u8.subarray(3)), encoding: 'utf-8' };
      if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(u8.subarray(2)), encoding: 'utf-8' };
      if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(u8.subarray(2)), encoding: 'utf-8' };
      try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), encoding: 'utf-8' }; } catch (_) { cp = ansiPage(); used = 'ansi'; }
    }
    const dec = tables(cp).dec;
    let s = '';
    for (let i = 0; i < u8.length; i += 8192) {
      const part = u8.subarray(i, i + 8192);
      let chunk = '';
      for (let j = 0; j < part.length; j++) chunk += dec[part[j]];
      s += chunk;
    }
    return { text: s, encoding: used };
  }
  function toBase64(u8) {
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  global.BN_ENCODING = { encode, decode, toBase64, isUtf8: (enc) => !pageOf(enc) };
})(window);
