/* ==========================================================================
   Byte Notes — Google OAuth 2.0 + Drive v3 + Sheets v4 Sync Engine
   Folder: Drive / ByteNotes  ->  Spreadsheet: ByteNotes (Notes + Settings)
   CRITICAL RULE: External service notes store ONLY style metadata + reference
   in the ByteNotes Sheet, with `content` strictly empty ("").
   ========================================================================== */
(function (global) {
  'use strict';

  const SCOPES = ['https://www.googleapis.com/auth/drive.file', 'https://www.googleapis.com/auth/spreadsheets'].join(' ');
  const NOTES_HEADERS = ['id', 'title', 'content', 'folder', 'bg_style', 'font_family', 'font_color', 'font_size', 'pinned', 'source_provider', 'source_external_id', 'created_at', 'updated_at', 'deleted'];

  async function apiRequest(url, options) {
    const state = global.BN_STORAGE.getState();
    const token = state.google.accessToken;
    if (!token) throw new Error('Not signed in to Google.');
    const opts = options || {};
    const headers = Object.assign({ Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, opts.headers || {});
    const res = await global.BN_BRIDGE.httpFetch(url, { method: opts.method || 'GET', headers, body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : null });
    if (!res.ok) {
      let detail = res.body || ('HTTP ' + res.status);
      try { const parsed = JSON.parse(res.body); if (parsed.error && parsed.error.message) detail = parsed.error.message; } catch (_) {}
      throw new Error('Google API (' + res.status + '): ' + detail);
    }
    return res.body ? JSON.parse(res.body) : {};
  }

  async function signIn(clientId, directToken) {
    const state = global.BN_STORAGE.getState();
    if (clientId) state.google.clientId = clientId.trim();
    if (directToken && directToken.trim()) { state.google.accessToken = directToken.trim(); state.google.tokenExpiry = Date.now() + 3500 * 1000; global.BN_STORAGE.persist(true); return { ok: true }; }
    if (!state.google.clientId) throw new Error('Please enter a Google OAuth Client ID or a direct Access Token.');
    if (global.BN_BRIDGE.isDesktop) {
      const res = await global.BN_BRIDGE.startGoogleOAuthDesktop(state.google.clientId, SCOPES);
      if (!res || !res.access_token) throw new Error('Google sign-in did not return an access token.');
      state.google.accessToken = res.access_token; state.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000; global.BN_STORAGE.persist(true); return { ok: true };
    }
    const redirectUri = global.location.origin + global.location.pathname;
    const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(state.google.clientId) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&response_type=token&scope=' + encodeURIComponent(SCOPES) + '&prompt=consent';
    return new Promise((resolve, reject) => {
      const popup = global.open(authUrl, 'bytenotes_google_oauth', 'width=520,height=640');
      if (!popup) { reject(new Error('Popup blocked. Allow popups or paste a direct Access Token.')); return; }
      const timer = setInterval(() => {
        try {
          if (popup.closed) { clearInterval(timer); reject(new Error('Google sign-in popup was closed.')); return; }
          if (popup.location.hash && popup.location.hash.includes('access_token=')) {
            const params = new URLSearchParams(popup.location.hash.slice(1));
            clearInterval(timer); popup.close();
            state.google.accessToken = params.get('access_token'); state.google.tokenExpiry = Date.now() + (Number(params.get('expires_in')) || 3500) * 1000; global.BN_STORAGE.persist(true); resolve({ ok: true });
          }
        } catch (_) {}
      }, 350);
    });
  }

  function signOut() {
    const state = global.BN_STORAGE.getState();
    state.google.accessToken = ''; state.google.tokenExpiry = 0; state.google.folderId = ''; state.google.spreadsheetId = '';
    global.BN_STORAGE.persist(true);
  }

  async function ensureByteNotesFolder() {
    const state = global.BN_STORAGE.getState();
    if (state.google.folderId) return state.google.folderId;
    const q = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const list = await apiRequest(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.folderId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.folderId; }
    const created = await apiRequest('https://www.googleapis.com/drive/v3/files', { method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.folder' } });
    state.google.folderId = created.id; global.BN_STORAGE.persist(); return state.google.folderId;
  }

  async function ensureByteNotesSpreadsheet(folderId) {
    const state = global.BN_STORAGE.getState();
    if (state.google.spreadsheetId) return state.google.spreadsheetId;
    const q = encodeURIComponent(`name='ByteNotes' and '${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
    const list = await apiRequest(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.spreadsheetId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.spreadsheetId; }
    const createdFile = await apiRequest('https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] }
    });
    const sheetId = createdFile.id;
    await apiRequest(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`, {
      method: 'POST',
      body: { requests: [{ updateSheetProperties: { properties: { sheetId: 0, title: 'Notes' }, fields: 'title' } }, { addSheet: { properties: { title: 'Settings' } } }] }
    });
    state.google.spreadsheetId = sheetId; global.BN_STORAGE.persist(); return sheetId;
  }

  function serializeNoteToSheetRow(note) {
    const isExternal = !!(note.sourceProvider && note.sourceProvider.trim());
    return [
      note.id || '', note.title || '', isExternal ? '' : (note.content || ''), note.folder || 'Personal',
      note.bgStyle || '', note.fontFamily || '', note.fontColor || '', note.fontSize != null ? String(note.fontSize) : '',
      note.pinned ? 'true' : 'false', note.sourceProvider || '', note.sourceExternalId || '', note.createdAt || '', note.updatedAt || '', note.deleted ? 'true' : 'false'
    ];
  }

  function deserializeRowToNote(row) {
    return {
      id: row[0] || global.BN_STORAGE.uid(), title: row[1] || '', content: row[2] || '', folder: row[3] || 'Personal',
      bgStyle: row[4] || null, fontFamily: row[5] || null, fontColor: row[6] || null, fontSize: row[7] ? Number(row[7]) : null,
      pinned: row[8] === 'true', sourceProvider: row[9] || '', sourceExternalId: row[10] || '',
      createdAt: row[11] || new Date().toISOString(), updatedAt: row[12] || new Date().toISOString(), deleted: row[13] === 'true', snapshots: []
    };
  }

  async function syncNow() {
    const state = global.BN_STORAGE.getState();
    if (state.mode !== 'sync') return { skipped: true };
    if (!state.google.accessToken) throw new Error('Google account not connected.');
    const folderId = await ensureByteNotesFolder();
    const spreadsheetId = await ensureByteNotesSpreadsheet(folderId);
    const remote = await apiRequest(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:N`);
    const remoteMap = new Map();
    (remote.values || []).slice(1).forEach((r) => { if (r && r[0]) remoteMap.set(r[0], deserializeRowToNote(r)); });
    const localMap = new Map();
    state.notes.forEach((n) => localMap.set(n.id, n));
    remoteMap.forEach((rNote, id) => {
      const lNote = localMap.get(id);
      if (!lNote) state.notes.push(rNote);
      else if ((Date.parse(rNote.updatedAt || 0) || 0) > (Date.parse(lNote.updatedAt || 0) || 0)) {
        const isExternal = !!(rNote.sourceProvider || lNote.sourceProvider);
        lNote.title = rNote.title;
        if (!isExternal) lNote.content = rNote.content;
        lNote.folder = rNote.folder; lNote.bgStyle = rNote.bgStyle; lNote.fontFamily = rNote.fontFamily;
        lNote.fontColor = rNote.fontColor; lNote.fontSize = rNote.fontSize; lNote.pinned = rNote.pinned;
        lNote.sourceProvider = rNote.sourceProvider || lNote.sourceProvider;
        lNote.sourceExternalId = rNote.sourceExternalId || lNote.sourceExternalId;
        lNote.updatedAt = rNote.updatedAt; lNote.deleted = rNote.deleted;
      }
    });
    const values = [NOTES_HEADERS].concat(state.notes.map(serializeNoteToSheetRow));
    await apiRequest(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:N?valueInputOption=RAW`, { method: 'PUT', body: { range: 'Notes!A1:N', majorDimension: 'ROWS', values } });

    let settingsPulled = false;
    try {
      const remoteSettingsRes = await apiRequest(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:B5`);
      let remoteSettingsJson = '', remoteUpdatedAt = '';
      (remoteSettingsRes.values || []).forEach((r) => {
        if (r && r[0] === 'settings_json' && r[1]) remoteSettingsJson = r[1];
        if (r && r[0] === 'updated_at' && r[1]) remoteUpdatedAt = r[1];
      });
      if (remoteSettingsJson && (Date.parse(remoteUpdatedAt || 0) || 0) > (Date.parse(state.settings.updatedAt || state.google.lastSyncAt || 0) || 0)) {
        const parsed = JSON.parse(remoteSettingsJson);
        if (parsed && typeof parsed === 'object') {
          state.settings = Object.assign({}, state.settings, parsed);
          if (parsed.globalStyle) state.settings.globalStyle = Object.assign({}, state.settings.globalStyle, parsed.globalStyle);
          state.settings.updatedAt = remoteUpdatedAt;
          settingsPulled = true;
        }
      }
    } catch (_) {}

    if (!settingsPulled) {
      const nowIso = new Date().toISOString();
      state.settings.updatedAt = nowIso;
      await apiRequest(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:B3?valueInputOption=RAW`, {
        method: 'PUT', body: { range: 'Settings!A1:B3', majorDimension: 'ROWS', values: [['key', 'value'], ['settings_json', JSON.stringify(state.settings)], ['updated_at', nowIso]] }
      });
    }

    state.google.lastSyncAt = new Date().toISOString();
    global.BN_STORAGE.persist(true);
    return { ok: true, count: state.notes.length, settingsPulled };
  }

  global.BN_GOOGLE_SYNC = { SCOPES, NOTES_HEADERS, signIn, signOut, syncNow, serializeNoteToSheetRow, deserializeRowToNote };
})(window);
