/* ==========================================================================
   Byte Notes v2.1 — Google OAuth 2.0 (PKCE) + Drive v3 (ByteNotes\Media) + Sheets v4
   Strictly Private Drive storage (NO public permissions ever).
   - Native cloud notes -> Notes!A1:R (including tags_json, media_json, archived, group_id)
   - External service notes -> style metadata + reference only (content strictly "")
   - Local-only notes (isLocalOnly) -> NEVER uploaded; pendingRemoteDeletes removed from Sheet
   ========================================================================== */
(function (global) {
  'use strict';

  const SCOPES = [
    'openid',
    'email',
    'profile',
    'https://www.googleapis.com/auth/drive.file'
  ].join(' ');
  const OAUTH_STATE_KEY = 'bytenotes_oauth_state';
  let pendingOAuthState = '';

  function generateOAuthState() {
    const bytes = new Uint8Array(16);
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      global.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function storeExpectedOAuthState(st) {
    pendingOAuthState = st || '';
    try {
      if (st) sessionStorage.setItem(OAUTH_STATE_KEY, st);
      else sessionStorage.removeItem(OAUTH_STATE_KEY);
    } catch (_) {}
  }

  function validateOAuthState(returnedState) {
    let expected = pendingOAuthState;
    if (!expected) {
      try { expected = sessionStorage.getItem(OAUTH_STATE_KEY) || ''; } catch (_) {}
    }
    storeExpectedOAuthState('');
    if (!expected) return false;
    return typeof returnedState === 'string' && returnedState.length >= 16 && returnedState === expected;
  }
  const NOTES_HEADERS = [
    'id', 'title', 'content', 'folder',
    'bg_style', 'font_family', 'font_color', 'font_size',
    'pinned', 'source_provider', 'source_external_id',
    'created_at', 'updated_at', 'deleted',
    'tags_json', 'media_json', 'archived', 'group_id', 'attachments_json', 'icon'
  ];

  const apiHost = () => (global.BN_GOOGLE_API_BASE ? global.BN_GOOGLE_API_BASE.replace(/\/$/, '') : 'https://www.googleapis.com');
  const sheetsHost = () => (global.BN_GOOGLE_API_BASE ? global.BN_GOOGLE_API_BASE.replace(/\/$/, '') : 'https://sheets.googleapis.com');

  async function apiRequest(url, options) {
    const state = global.BN_STORAGE.getState();
    const token = state.google.accessToken;
    if (!token) throw new Error('Not signed in to Google.');
    const opts = options || {};
    const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.bodyBase64 ? {} : { 'Content-Type': 'application/json' }, opts.headers || {});
    const res = await global.BN_BRIDGE.httpFetch(url, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : null,
      bodyBase64: opts.bodyBase64 || null,
      responseType: opts.responseType || 'text'
    });
    if (!res.ok) {
      let detail = res.body || ('HTTP ' + res.status);
      try { const parsed = JSON.parse(res.body); if (parsed.error && parsed.error.message) detail = parsed.error.message; } catch (_) {}
      throw new Error('Google API (' + res.status + '): ' + detail);
    }
    if (opts.responseType === 'base64') return res.body || '';
    return res.body ? JSON.parse(res.body) : {};
  }

  async function fetchUserProfile() {
    const state = global.BN_STORAGE.getState();
    if (!state.google.accessToken) return null;
    try {
      const info = await apiRequest(apiHost() + '/oauth2/v3/userinfo');
      if (info && typeof info === 'object') {
        state.google.name = info.name || info.given_name || state.google.name || '';
        state.google.email = info.email || state.google.email || '';
        state.google.picture = info.picture || state.google.picture || '';
        global.BN_STORAGE.persist(true);
        return info;
      }
    } catch (err) {
      console.warn('Google userinfo fetch skipped:', err);
    }
    return null;
  }

  function getCanonicalWebRedirectUri() {
    if (!global.location || global.location.protocol === 'file:' || !global.location.origin || global.location.origin === 'null') {
      return '';
    }
    const rawPath = global.location.pathname || '/';
    const cleanPath = rawPath.replace(/\/index\.html$/i, '/');
    return global.location.origin + (cleanPath || '/');
  }

  async function consumeWebOAuthHashCallback() {
    if ((global.BN_BRIDGE && (global.BN_BRIDGE.isDesktop || global.BN_BRIDGE.isAndroid)) || !global.location) {
      return { handled: false };
    }
    const h = global.location.hash || '';
    if (!h || (!h.includes('access_token=') && !h.includes('error='))) {
      return { handled: false };
    }
    if (global.opener && global.opener !== global) {
      try {
        global.opener.postMessage({ type: 'bn_oauth_callback', hash: h }, global.location.origin);
        global.close();
        return { handled: true, isPopup: true };
      } catch (_) {}
    }
    const params = new URLSearchParams(h.slice(1));
    try {
      if (global.history && typeof global.history.replaceState === 'function') {
        global.history.replaceState(null, '', (global.location.pathname || '/') + (global.location.search || ''));
      } else {
        global.location.hash = '';
      }
    } catch (_) {}
    if (params.get('error')) {
      storeExpectedOAuthState('');
      throw new Error('Google OAuth error: ' + params.get('error'));
    }
    const returnedState = params.get('state') || '';
    if (!validateOAuthState(returnedState)) {
      throw new Error('OAuth state mismatch (CSRF protection triggered).');
    }
    const token = params.get('access_token');
    if (!token) throw new Error('Google sign-in did not return an access token.');
    const state = global.BN_STORAGE.getState();
    state.google.accessToken = token;
    state.google.tokenExpiry = Date.now() + (Number(params.get('expires_in')) || 3500) * 1000;
    state.mode = 'sync';
    state.onboarded = true;
    global.BN_STORAGE.persist(true);
    await fetchUserProfile();
    return { handled: true, ok: true };
  }

  async function signIn(clientId, directToken, clientSecret, promptMode) {
    const state = global.BN_STORAGE.getState();
    if (clientId) state.google.clientId = clientId.trim();
    if (typeof clientSecret === 'string') state.google.clientSecret = clientSecret.trim();

    if (directToken && directToken.trim()) {
      state.google.accessToken = directToken.trim();
      state.google.tokenExpiry = Date.now() + 3500 * 1000;
      global.BN_STORAGE.persist(true);
      await fetchUserProfile();
      return { ok: true };
    }
    if (!state.google.clientId) throw new Error('Please enter a Google OAuth Client ID or a direct Access Token.');
    if (global.BN_BRIDGE.isDesktop) {
      const res = await global.BN_BRIDGE.startGoogleOAuthDesktop(state.google.clientId, SCOPES, state.google.clientSecret || '');
      if (!res || !res.access_token) throw new Error('Google sign-in did not return an access token.');
      state.google.accessToken = res.access_token;
      state.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000;
      global.BN_STORAGE.persist(true);
      await fetchUserProfile();
      return { ok: true };
    }
    if (global.BN_BRIDGE.isAndroid) {
      const res = await global.BN_BRIDGE.startGoogleOAuthAndroid(state.google.clientId, SCOPES, state.google.clientSecret || '');
      if (!res || !res.access_token) throw new Error('Google sign-in did not return an access token.');
      state.google.accessToken = res.access_token;
      state.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000;
      global.BN_STORAGE.persist(true);
      await fetchUserProfile();
      return { ok: true };
    }
    const redirectUri = getCanonicalWebRedirectUri();
    if (!redirectUri) {
      throw new Error('Google sign-in requires http:// or https:// (cannot run from file://). Open https://egegurkan.github.io/ByteNotes/ or use the Desktop/Android app.');
    }
    global.BN_STORAGE.persist(true);
    const promptParam = promptMode || 'select_account consent';
    const expectedState = generateOAuthState();
    storeExpectedOAuthState(expectedState);
    const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(state.google.clientId) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&response_type=token&scope=' + encodeURIComponent(SCOPES) + '&state=' + encodeURIComponent(expectedState) + '&prompt=' + encodeURIComponent(promptParam);
    const isMobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test((global.navigator && global.navigator.userAgent) || '');
    const popup = isMobileBrowser ? null : global.open(authUrl, 'bytenotes_google_oauth', 'width=520,height=640');
    if (!popup) {
      global.location.assign(authUrl);
      return new Promise(() => {});
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = 0;
      function cleanup() {
        if (timer) clearInterval(timer);
        global.removeEventListener('message', onMsg);
      }
      async function finishHash(hashStr) {
        if (settled) return;
        settled = true;
        cleanup();
        try { popup.close(); } catch (_) {}
        const params = new URLSearchParams((hashStr || '').replace(/^#/, ''));
        if (params.get('error')) {
          storeExpectedOAuthState('');
          reject(new Error('Google OAuth error: ' + params.get('error')));
          return;
        }
        const returnedState = params.get('state') || '';
        if (!returnedState || returnedState !== expectedState) {
          storeExpectedOAuthState('');
          reject(new Error('OAuth state mismatch (CSRF protection triggered).'));
          return;
        }
        storeExpectedOAuthState('');
        state.google.accessToken = params.get('access_token');
        state.google.tokenExpiry = Date.now() + (Number(params.get('expires_in')) || 3500) * 1000;
        global.BN_STORAGE.persist(true);
        await fetchUserProfile();
        resolve({ ok: true });
      }
      function onMsg(ev) {
        if (ev.origin !== global.location.origin) return;
        if (!ev.data || ev.data.type !== 'bn_oauth_callback' || typeof ev.data.hash !== 'string') return;
        finishHash(ev.data.hash);
      }
      global.addEventListener('message', onMsg);
      timer = setInterval(() => {
        try {
          if (popup.closed) {
            if (!settled) { settled = true; cleanup(); storeExpectedOAuthState(''); reject(new Error('Google sign-in popup was closed.')); }
            return;
          }
          if (popup.location.hash && (popup.location.hash.includes('access_token=') || popup.location.hash.includes('error='))) {
            finishHash(popup.location.hash);
          }
        } catch (_) {}
      }, 350);
    });
  }

  function signOut() {
    const state = global.BN_STORAGE.getState();
    state.google.accessToken = ''; state.google.tokenExpiry = 0;
    state.google.name = ''; state.google.email = ''; state.google.picture = '';
    state.google.folderId = ''; state.google.mediaFolderId = ''; state.google.attachmentsFolderId = ''; state.google.spreadsheetId = '';
    storeExpectedOAuthState('');
    if (global.BN_BRIDGE && typeof global.BN_BRIDGE.clearSessionTokens === 'function') {
      global.BN_BRIDGE.clearSessionTokens();
    }
    if (global.BN_BRIDGE && typeof global.BN_BRIDGE.clearSyncTempCache === 'function') {
      global.BN_BRIDGE.clearSyncTempCache();
    }
    global.BN_STORAGE.persist(true);
  }

  async function ensureByteNotesFolder() {
    const state = global.BN_STORAGE.getState();
    if (state.google.folderId) return state.google.folderId;
    const q = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.folderId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.folderId; }
    const created = await apiRequest(`${apiHost()}/drive/v3/files`, { method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.folder' } });
    state.google.folderId = created.id; global.BN_STORAGE.persist(); return state.google.folderId;
  }

  async function ensureMediaFolder(parentFolderId) {
    const state = global.BN_STORAGE.getState();
    if (state.google.mediaFolderId) return state.google.mediaFolderId;
    const q = encodeURIComponent(`name='Media' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.mediaFolderId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.mediaFolderId; }
    const created = await apiRequest(`${apiHost()}/drive/v3/files`, {
      method: 'POST', body: { name: 'Media', mimeType: 'application/vnd.google-apps.folder', parents: [parentFolderId] }
    });
    state.google.mediaFolderId = created.id; global.BN_STORAGE.persist(); return state.google.mediaFolderId;
  }

  async function ensureAttachmentsFolder(parentFolderId) {
    const state = global.BN_STORAGE.getState();
    if (state.google.attachmentsFolderId) return state.google.attachmentsFolderId;
    const q = encodeURIComponent(`name='Attachments' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.attachmentsFolderId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.attachmentsFolderId; }
    const created = await apiRequest(`${apiHost()}/drive/v3/files`, {
      method: 'POST', body: { name: 'Attachments', mimeType: 'application/vnd.google-apps.folder', parents: [parentFolderId] }
    });
    state.google.attachmentsFolderId = created.id; global.BN_STORAGE.persist(); return state.google.attachmentsFolderId;
  }

  async function ensureByteNotesSpreadsheet(folderId) {
    const state = global.BN_STORAGE.getState();
    if (state.google.spreadsheetId) return state.google.spreadsheetId;
    const q = encodeURIComponent(`name='ByteNotes' and '${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
    const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name)`);
    if (list.files && list.files.length > 0) { state.google.spreadsheetId = list.files[0].id; global.BN_STORAGE.persist(); return state.google.spreadsheetId; }
    const createdFile = await apiRequest(`${apiHost()}/drive/v3/files?fields=id`, {
      method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] }
    });
    const sheetId = createdFile.id;
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}:batchUpdate`, {
      method: 'POST',
      body: { requests: [{ updateSheetProperties: { properties: { sheetId: 0, title: 'Notes' }, fields: 'title' } }, { addSheet: { properties: { title: 'Settings' } } }] }
    });
    state.google.spreadsheetId = sheetId; global.BN_STORAGE.persist(); return sheetId;
  }

  function concatUint8Arrays(chunks) {
    const total = chunks.reduce((s, a) => s + a.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    chunks.forEach((a) => { out.set(a, off); off += a.length; });
    return out;
  }

  function uint8ToBase64(u8) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function uploadMediaItemToDrive(mediaItem, mediaFolderId) {
    if (mediaItem.driveFileId || !mediaItem.dataUrl) return mediaItem.driveFileId || '';
    const comma = mediaItem.dataUrl.indexOf(',');
    if (comma === -1) return '';
    const rawB64 = mediaItem.dataUrl.slice(comma + 1);
    const binStr = atob(rawB64);
    const imgBytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) imgBytes[i] = binStr.charCodeAt(i);

    const boundary = 'bn_media_' + Date.now().toString(36);
    const enc = new TextEncoder();
    const metaJson = JSON.stringify({
      name: mediaItem.name || (mediaItem.id + '.png'),
      mimeType: mediaItem.mimeType || 'image/png',
      parents: [mediaFolderId]
    });
    const part1 = enc.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n` +
      `--${boundary}\r\nContent-Type: ${mediaItem.mimeType || 'image/png'}\r\n\r\n`
    );
    const part2 = enc.encode(`\r\n--${boundary}--`);
    const bodyBytes = concatUint8Arrays([part1, imgBytes, part2]);

    const uploaded = await apiRequest(`${apiHost()}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      bodyBase64: uint8ToBase64(bodyBytes)
    });
    mediaItem.driveFileId = uploaded.id || '';
    return mediaItem.driveFileId;
  }

  async function downloadMissingMedia(note) {
    if (!note) return;
    if (Array.isArray(note.media)) {
      for (const m of note.media) {
        if (m.driveFileId && !m.dataUrl) {
          try {
            const b64 = await apiRequest(
              `${apiHost()}/drive/v3/files/${encodeURIComponent(m.driveFileId)}?alt=media`,
              { responseType: 'base64' }
            );
            if (b64) m.dataUrl = `data:${m.mimeType || 'image/png'};base64,${b64}`;
          } catch (err) {
            console.warn('Media download failed for', m.driveFileId, err);
          }
        }
      }
    }
    if (Array.isArray(note.attachments)) {
      for (const a of note.attachments) {
        if (a.driveFileId && !a.dataUrl) {
          try {
            const b64 = await apiRequest(
              `${apiHost()}/drive/v3/files/${encodeURIComponent(a.driveFileId)}?alt=media`,
              { responseType: 'base64' }
            );
            if (b64) a.dataUrl = `data:${a.mimeType || 'application/octet-stream'};base64,${b64}`;
          } catch (err) {
            console.warn('Attachment download failed for', a.driveFileId, err);
          }
        }
      }
    }
  }

  function serializeNoteToSheetRow(note) {
    const isExternal = !!(note.sourceProvider && note.sourceProvider.trim());
    const mediaMeta = (note.media || []).map((m) => ({
      id: m.id, x: m.x, y: m.y, width: m.width, height: m.height, zIndex: m.zIndex || 1,
      name: m.name || '', mimeType: m.mimeType || 'image/png', driveFileId: m.driveFileId || ''
    }));
    const attMeta = (note.attachments || []).map((a) => ({
      id: a.id, name: a.name || '', mimeType: a.mimeType || 'application/octet-stream', size: a.size || 0, driveFileId: a.driveFileId || ''
    }));
    // Group titles stay strictly local-only (#4); tags sync with cloud!
    return [
      note.id || '', note.title || '', isExternal ? '' : (note.content || ''),
      'Personal',
      note.bgStyle || '', note.fontFamily || '', note.fontColor || '', note.fontSize != null ? String(note.fontSize) : '',
      note.pinned ? 'true' : 'false', note.sourceProvider || '', note.sourceExternalId || '',
      note.createdAt || '', note.updatedAt || '', note.deleted ? 'true' : 'false',
      JSON.stringify(note.tags || []),
      isExternal ? '[]' : JSON.stringify(mediaMeta),
      note.archived ? 'true' : 'false',
      global.BN_STORAGE.PERSONAL_GROUP_ID,
      isExternal ? '[]' : JSON.stringify(attMeta),
      note.icon || ''
    ];
  }

  function deserializeRowToNote(row) {
    let tags = [], media = [], attachments = [];
    try { if (row[14]) tags = JSON.parse(row[14]); } catch (_) {}
    try { if (row[15]) media = JSON.parse(row[15]); } catch (_) {}
    try { if (row[18]) attachments = JSON.parse(row[18]); } catch (_) {}
    return {
      id: row[0] || global.BN_STORAGE.uid(), title: row[1] || '', content: row[2] || '', folder: 'Personal',
      bgStyle: row[4] || null, fontFamily: row[5] || null, fontColor: row[6] || null, fontSize: row[7] ? Number(row[7]) : null,
      pinned: row[8] === 'true', sourceProvider: row[9] || '', sourceExternalId: row[10] || '',
      createdAt: row[11] || new Date().toISOString(), updatedAt: row[12] || new Date().toISOString(), deleted: row[13] === 'true',
      icon: row[19] || '',
      tags: Array.isArray(tags) ? tags : [],
      media: Array.isArray(media) ? media : [],
      attachments: Array.isArray(attachments) ? attachments : [],
      reminders: [],
      archived: row[16] === 'true',
      groupId: global.BN_STORAGE.PERSONAL_GROUP_ID,
      isLocalOnly: false, localFilePath: '', fileExt: '', isSessionEphemeral: false
    };
  }

  async function syncNow() {
    const state = global.BN_STORAGE.getState();
    if (state.mode !== 'sync') return { skipped: true };
    if (!state.google.accessToken) throw new Error('Google account not connected.');

    const folderId = await ensureByteNotesFolder();
    const mediaFolderId = await ensureMediaFolder(folderId);
    const attachmentsFolderId = await ensureAttachmentsFolder(folderId);
    const spreadsheetId = await ensureByteNotesSpreadsheet(folderId);

    const pendingDeleteSet = new Set(state.pendingRemoteDeletes || []);

    // 1. Pull remote rows from Notes!A1:T
    const remote = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:T`);
    const remoteMap = new Map();
    (remote.values || []).slice(1).forEach((r) => {
      if (r && r[0] && !pendingDeleteSet.has(r[0])) remoteMap.set(r[0], deserializeRowToNote(r));
    });

    const localMap = new Map();
    state.notes.forEach((n) => localMap.set(n.id, n));

    // 2. Merge remote notes (skipping any note moved to Local via pendingRemoteDeletes)
    for (const [id, rNote] of remoteMap.entries()) {
      const lNote = localMap.get(id);
      if (!lNote) {
        await downloadMissingMedia(rNote);
        state.notes.push(rNote);
      } else if (!lNote.isLocalOnly && (Date.parse(rNote.updatedAt || 0) || 0) > (Date.parse(lNote.updatedAt || 0) || 0)) {
        const isExternal = !!(rNote.sourceProvider || lNote.sourceProvider);
        lNote.title = rNote.title;
        if (!isExternal) lNote.content = rNote.content;
        lNote.bgStyle = rNote.bgStyle; lNote.fontFamily = rNote.fontFamily;
        lNote.fontColor = rNote.fontColor; lNote.fontSize = rNote.fontSize;
        lNote.pinned = rNote.pinned; lNote.archived = rNote.archived;
        lNote.icon = rNote.icon || '';
        lNote.tags = rNote.tags;
        const prevDataById = new Map((lNote.media || []).map((x) => [x.id, x.dataUrl]));
        lNote.media = (rNote.media || []).map((m) => Object.assign({}, m, { dataUrl: m.dataUrl || prevDataById.get(m.id) || '' }));
        const prevAttById = new Map((lNote.attachments || []).map((x) => [x.id, x.dataUrl]));
        lNote.attachments = (rNote.attachments || []).map((a) => Object.assign({}, a, { dataUrl: a.dataUrl || prevAttById.get(a.id) || '' }));
        await downloadMissingMedia(lNote);
        lNote.sourceProvider = rNote.sourceProvider || lNote.sourceProvider;
        lNote.sourceExternalId = rNote.sourceExternalId || lNote.sourceExternalId;
        if (!lNote.createdAt && rNote.createdAt) lNote.createdAt = rNote.createdAt;
        lNote.updatedAt = rNote.updatedAt; lNote.deleted = rNote.deleted;
      }
    }

    // 3. Upload missing photo binaries (ByteNotes/Media) & attachments (ByteNotes/Attachments)
    const cloudNotes = state.notes.filter((n) => !n.isLocalOnly && !n.isCompare && !(n.tags || []).includes('Local') && !pendingDeleteSet.has(n.id));
    for (const n of cloudNotes) {
      if (!n.sourceProvider && Array.isArray(n.media) && n.media.length) {
        for (const m of n.media) {
          if (!m.driveFileId && m.dataUrl) {
            await uploadMediaItemToDrive(m, mediaFolderId);
          }
        }
      }
      if (!n.sourceProvider && Array.isArray(n.attachments) && n.attachments.length) {
        for (const a of n.attachments) {
          if (!a.driveFileId && a.dataUrl) {
            await uploadMediaItemToDrive(a, attachmentsFolderId);
          }
        }
      }
    }

    // 4. Clear old sheet rows and write fresh Notes!A1:T
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:T:clear`, { method: 'POST', body: {} });
    const values = [NOTES_HEADERS].concat(cloudNotes.map(serializeNoteToSheetRow));
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:T?valueInputOption=RAW`, {
      method: 'PUT', body: { range: 'Notes!A1:T', majorDimension: 'ROWS', values }
    });
    state.pendingRemoteDeletes = [];

    // 5. Pull/Push Settings tab (including groups hierarchy)
    let settingsPulled = false;
    try {
      const remoteSettingsRes = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:B5`);
      let remoteSettingsJson = '', remoteUpdatedAt = '';
      (remoteSettingsRes.values || []).forEach((r) => {
        if (r && r[0] === 'settings_json' && r[1]) remoteSettingsJson = r[1];
        if (r && r[0] === 'updated_at' && r[1]) remoteUpdatedAt = r[1];
      });
      if (remoteSettingsJson && (Date.parse(remoteUpdatedAt || 0) || 0) > (Date.parse(state.settings.updatedAt || state.google.lastSyncAt || 0) || 0)) {
        const parsed = JSON.parse(remoteSettingsJson);
        if (parsed && typeof parsed === 'object') {
          const prevCustomBg = state.settings.globalStyle && state.settings.globalStyle.customBgDataUrl;
          state.settings = Object.assign({}, state.settings, parsed);
          if (parsed.globalStyle) state.settings.globalStyle = Object.assign({}, state.settings.globalStyle, parsed.globalStyle);
          if (prevCustomBg && (!state.settings.globalStyle || !state.settings.globalStyle.customBgDataUrl)) {
            state.settings.globalStyle.customBgDataUrl = prevCustomBg;
          }
          state.settings.updatedAt = remoteUpdatedAt;
          settingsPulled = true;
        }
      }
    } catch (_) {}

    if (!settingsPulled) {
      const nowIso = new Date().toISOString();
      state.settings.updatedAt = nowIso;
      const syncSafeSettings = JSON.parse(JSON.stringify(state.settings));
      if (syncSafeSettings.globalStyle) syncSafeSettings.globalStyle.customBgDataUrl = '';
      await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:B3?valueInputOption=RAW`, {
        method: 'PUT', body: { range: 'Settings!A1:B3', majorDimension: 'ROWS', values: [['key', 'value'], ['settings_json', JSON.stringify(syncSafeSettings)], ['updated_at', nowIso]] }
      });
    }

    state.google.lastSyncAt = new Date().toISOString();
    global.BN_STORAGE.persist(true);
    return { ok: true, count: cloudNotes.length, settingsPulled };
  }

  global.BN_GOOGLE_SYNC = { SCOPES, NOTES_HEADERS, generateOAuthState, validateOAuthState, getCanonicalWebRedirectUri, consumeWebOAuthHashCallback, fetchUserProfile, signIn, signOut, syncNow, serializeNoteToSheetRow, deserializeRowToNote };
})(window);
