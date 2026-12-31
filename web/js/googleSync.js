/* ==========================================================================
   Byte Notes — Google OAuth 2.0 (PKCE) + Drive v3 (ByteNotes\Media) + Sheets v4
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
  let lastKnownRemoteModifiedTime = '';
  let hasLocalUnsyncedChanges = false;
  let localDirtySeq = 0;

  function markLocalDirty() {
    hasLocalUnsyncedChanges = true;
    localDirtySeq++;
  }

  let ensureFolderPromise = null;
  let ensureSheetPromise = null;
  let syncInFlightPromise = null;
  let syncEpoch = 0;
  const ensureSubfolderPromises = Object.create(null);

  function resetRemoteSyncCache() {
    lastKnownRemoteModifiedTime = '';
    hasLocalUnsyncedChanges = false;
  }

  function purgeAccountCloudData(state) {
    const st = state || global.BN_STORAGE.getState();
    if (!st) return;
    const calId = global.BN_STORAGE && global.BN_STORAGE.CALENDAR_NOTE_ID;
    const isKeepLocal = (n) => !!(n && !n.compareMirror && !(n.share && n.share.sheetId) && n.id !== calId && (n.isLocalOnly || n.localFilePath));
    st.notes = (st.notes || []).filter(isKeepLocal);
    const usedGroupIds = new Set(st.notes.map((n) => n && n.groupId).filter(Boolean));
    if (Array.isArray(st.groups)) {
      st.groups = st.groups.filter((g) => g && (g.system || usedGroupIds.has(g.id)));
    }
    if (Array.isArray(st.compareJobs)) {
      st.compareJobs = st.compareJobs.filter((j) => j && j.kind === 'folders');
    }
    if (st.activeCompareId && !(st.compareJobs || []).some((j) => j.id === st.activeCompareId)) {
      st.activeCompareId = null;
    }
    if (st.activeNoteId && !st.notes.some((n) => n && n.id === st.activeNoteId && !n.deleted)) {
      const next = st.notes.find((n) => n && !n.deleted && !n.archived);
      st.activeNoteId = next ? next.id : null;
    }
  }

  function clearDriveCache(state, opts) {
    const st = state || global.BN_STORAGE.getState();
    const keepPending = !!(opts && opts.keepPendingDeletes);
    if (st && st.google) {
      st.google.folderId = '';
      st.google.mediaFolderId = '';
      st.google.attachmentsFolderId = '';
      st.google.customizationFolderId = '';
      st.google.spreadsheetId = '';
      if (!keepPending) {
        st.google.lastSyncAt = '';
        st.google.syncedNoteStamps = null;
        st.google.syncedNoteBases = null;
        st.google.syncedNoteRich = null;
        st.google.groupsBase = null;
        st.google.recentPushes = null;
        st.google.comparesBase = null;
        st.google.sharedDetached = {};
        st.google.shareScopeGranted = false;
      }
    }
    if (st && !keepPending) {
      st.pendingRemoteDeletes = [];
      st.pendingRemoteDriveDeletes = [];
      st.deletedNoteTombstones = {};
      st.deletedGroupTombstones = {};
    }
    ensureFolderPromise = null;
    ensureSheetPromise = null;
    Object.keys(ensureSubfolderPromises).forEach((k) => { delete ensureSubfolderPromises[k]; });
    resetRemoteSyncCache();
  }

  function onAfterSignIn(prevClientId, prevEmail) {
    syncEpoch++;
    const st = global.BN_STORAGE.getState();
    const curEmail = String((st.google && st.google.email) || '').trim().toLowerCase();
    const prevE = String(prevEmail || '').trim().toLowerCase();
    const clientChanged = !!(prevClientId && st.google.clientId && prevClientId !== st.google.clientId);
    const emailChanged = !!(prevE && curEmail && prevE !== curEmail);
    if (clientChanged || emailChanged) {
      purgeAccountCloudData(st);
      clearDriveCache(st);
      st.google.joinPending = true;
      global.BN_STORAGE.persist(true);
    }
  }

  // Row order does not matter (devices keep notes in different orders); header first, then the same rows
  function sheetRowsEqual(a, b) {
    const arrA = Array.isArray(a) ? a : [];
    const arrB = Array.isArray(b) ? b : [];
    if (arrA.length !== arrB.length) return false;
    const norm = (r) => {
      const row = (Array.isArray(r) ? r : []).map((c) => String(c == null ? '' : c));
      while (row.length && row[row.length - 1] === '') row.pop();
      return JSON.stringify(row);
    };
    if (arrA.length && norm(arrA[0]) !== norm(arrB[0])) return false;
    const restA = arrA.slice(1).map(norm).sort(), restB = arrB.slice(1).map(norm).sort();
    for (let i = 0; i < restA.length; i++) if (restA[i] !== restB[i]) return false;
    return true;
  }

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
  // ---- Group sync -------------------------------------------------------------------------------
  const GROUPS_ROW = 'Settings!A5:B5';
  const DELETED_NOTES_ROW = 'Settings!C2:D2';
  const TOMBSTONE_TTL_MS = 90 * 86400000;
  // Date.parse(0) is the year 2000, not 0: "no date" must stay 0 where it decides whether a delete mark exists
  const timeOr0 = (v) => (v ? Date.parse(v) || 0 : 0);
  const PERSONAL_GID = () => global.BN_STORAGE.PERSONAL_GROUP_ID;
  const groupRecord = (g) => ({ name: String(g.name || ''), parentId: g.parentId || null, order: Number(g.order) || 0, icon: String(g.icon || ''), color: String(g.color || '') });
  const sameRecord = (a, b) => (!a && !b) || (!!a && !!b && a.name === b.name && a.parentId === b.parentId && a.order === b.order && a.icon === b.icon && (a.color || '') === (b.color || ''));
  function pruneTombstoneMap(map, maxEntries) {
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    const pairs = Object.entries(map || {})
      .filter(([id, ts]) => id && typeof ts === 'string' && (Date.parse(ts) || 0) >= cutoff)
      .sort((a, b) => (Date.parse(b[1]) || 0) - (Date.parse(a[1]) || 0))
      .slice(0, maxEntries || 500);
    const out = {};
    pairs.sort((a, b) => a[0].localeCompare(b[0])).forEach(([id, ts]) => { out[id] = ts; });
    return out;
  }
  function parseGroupsPayload(raw) {
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      const out = {};
      const updated = {};
      const legacy = !obj || obj.v !== 2;
      (Array.isArray(obj && obj.groups) ? obj.groups : []).forEach((g) => {
        if (!g || typeof g.id !== 'string' || !g.id) return;
        const rec = groupRecord(g);
        // Pre-3.4.5 devices wrote the default group as 'Personal'; it is now unnamed (localized label)
        if (legacy && g.id === PERSONAL_GID() && rec.name === 'Personal') rec.name = '';
        out[g.id] = rec;
        if (typeof g.updatedAt === 'string' && g.updatedAt) updated[g.id] = g.updatedAt;
      });
      const deleted = (obj && obj.deleted && typeof obj.deleted === 'object' && !Array.isArray(obj.deleted)) ? pruneTombstoneMap(obj.deleted, 250) : {};
      return { groups: out, updated, deleted };
    } catch (_) { return null; }
  }
  // base = groups as this device last saw them in the cloud. Per group: unchanged here -> take the cloud
  // version (incl. deletion); changed here -> keep ours. When joining a sheet with no prior base (e.g. a
  // new device that loaded an older backup), remote changes and group tombstones win over stale backup data.
  function mergeGroups(state, raw, sheetId, justAdded) {
    const parsedRemote = parseGroupsPayload(raw);
    const remote = parsedRemote ? parsedRemote.groups : null;
    const remoteUpdated = parsedRemote ? parsedRemote.updated : {};
    const remoteDeleted = parsedRemote ? parsedRemote.deleted : {};
    const baseBox = state.google.groupsBase;
    const hasBase = !!(baseBox && baseBox.sheet === sheetId && baseBox.groups && typeof baseBox.groups === 'object');
    const base = hasBase ? baseBox.groups : {};
    const localDeleted = (state.deletedGroupTombstones && typeof state.deletedGroupTombstones === 'object') ? state.deletedGroupTombstones : {};
    const mergedDeleted = {};
    new Set([...Object.keys(localDeleted), ...Object.keys(remoteDeleted)]).forEach((id) => {
      const lt = timeOr0(localDeleted[id]);
      const rt = timeOr0(remoteDeleted[id]);
      if (lt || rt) mergedDeleted[id] = lt >= rt ? localDeleted[id] : remoteDeleted[id];
    });
    const local = {};
    const localById = new Map();
    (state.groups || []).forEach((g) => { if (g && g.id) { local[g.id] = groupRecord(g); localById.set(g.id, g); } });
    const merged = {};
    const mergedUpdated = {};
    if (remote) {
      const ids = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)]);
      ids.forEach((id) => {
        const l = local[id], r = remote[id], b = base[id];
        const lg = localById.get(id);
        const delTs = timeOr0(mergedDeleted[id]);
        const lTs = Date.parse((lg && (lg.updatedAt || lg._backupExportedAt)) || 0) || 0;
        const rTs = Date.parse(remoteUpdated[id] || 0) || 0;
        const untouchedSystem = !b && !!r && !!(lg && lg.system) && !!l && !l.name && !l.icon && !l.color && !l.parentId;
        let pick;
        if (!hasBase) {
          // Joining device (no prior sync base): never resurrect groups deleted remotely after backup,
          // and prefer remote over stale backup-restored definitions on ID conflict.
          if (l && !r && !(lg && lg.system) && delTs > 0 && (delTs >= lTs || (lg && lg._fromBackup))) {
            pick = undefined;
          } else if (l && r) {
            pick = (untouchedSystem || (lg && lg._fromBackup) || (rTs >= lTs && !(lTs > rTs))) ? r : l;
          } else {
            pick = r || l;
          }
        } else {
          pick = (sameRecord(l, b) || untouchedSystem) ? r : l;
          // Added here moments ago and gone without a delete mark: another device wrote its older list over it
          if (!pick && l && !delTs && justAdded && justAdded[id]) pick = l;
        }
        if (!pick && lg && lg.system) pick = l;
        if (pick) {
          merged[id] = pick;
          const ts = pick === r ? (remoteUpdated[id] || (lg && lg.updatedAt) || '') : ((lg && lg.updatedAt) || remoteUpdated[id] || '');
          if (ts) mergedUpdated[id] = ts;
          if (delTs > 0 && (Date.parse(ts || 0) || 0) > delTs) delete mergedDeleted[id];
        }
      });
    } else Object.assign(merged, local);
    // Parent must exist and must not create a cycle
    Object.keys(merged).forEach((id) => {
      let p = merged[id].parentId, guard = 0;
      while (p && guard++ < 40) { if (p === id || !merged[p]) { merged[id] = Object.assign({}, merged[id], { parentId: null }); break; } p = merged[p].parentId; }
    });
    const cleanDeleted = pruneTombstoneMap(mergedDeleted, 250);
    state.deletedGroupTombstones = cleanDeleted;
    let localChanged = false;
    const nextGroups = [];
    Object.keys(merged).forEach((id) => {
      const rec = merged[id];
      const prev = localById.get(id);
      if (!prev || !sameRecord(local[id], rec)) localChanged = true;
      const nextObj = Object.assign({}, prev || { collapsed: false }, { id }, rec);
      if (mergedUpdated[id]) nextObj.updatedAt = mergedUpdated[id];
      delete nextObj._fromBackup;
      delete nextObj._backupExportedAt;
      nextGroups.push(nextObj);
    });
    if (nextGroups.length !== localById.size) localChanged = true;
    if (localChanged) {
      state.groups = nextGroups.sort((a, b) => (a.order || 0) - (b.order || 0));
    } else {
      (state.groups || []).forEach((g) => { if (g) { delete g._fromBackup; delete g._backupExportedAt; } });
    }
    const list = state.groups.map((g) => Object.assign({ id: g.id }, groupRecord(g), g.system ? { system: g.system } : {}, g.updatedAt ? { updatedAt: g.updatedAt } : {}));
    const payload = Object.keys(cleanDeleted).length ? { v: 2, groups: list, deleted: cleanDeleted } : { v: 2, groups: list };
    const nextRaw = JSON.stringify(payload);
    const nextMap = {};
    list.forEach((g) => { nextMap[g.id] = groupRecord(g); });
    let push = !remote;
    if (remote) {
      const rk = Object.keys(remote), nk = Object.keys(nextMap);
      const delChanged = JSON.stringify(remoteDeleted) !== JSON.stringify(cleanDeleted);
      push = delChanged || rk.length !== nk.length || nk.some((id) => !sameRecord(remote[id], nextMap[id]));
    }
    // hint: where vanished groups used to hang (for re-homing their notes under the nearest surviving parent)
    const hint = Object.assign({}, local, remote || {}, base);
    return { localChanged, push, raw: nextRaw, base: nextMap, hint };
  }

  // ---- File compare sync ------------------------------------------------------------------------
  // Only file/note compares sync (folder compares point at paths on one computer and stay there).
  // Settings rows 6+: ['compare', id, record_json, left_copy_json, right_copy_json]. A side that is a local
  // (not-in-Drive) file note travels as a copy, so the other devices can show the same comparison.
  const COMPARE_RANGE = 'Settings!A6:E200';
  const COMPARE_COPY_MAX = 45000; // Sheets cell limit is 50k characters
  const isLocalishNote = (n) => !!(n && (n.isLocalOnly || n.localFilePath || (Array.isArray(n.tags) && n.tags.includes('Local'))));
  function compareSideCopy(state, id) {
    const n = id ? (state.notes || []).find((x) => x.id === id) : null;
    if (!n || n.deleted || !isLocalishNote(n)) return '';
    const content = String(n.content || '');
    const big = content.length > COMPARE_COPY_MAX;
    return JSON.stringify({ t: String(n.title || ''), x: String(n.fileExt || ''), c: big ? '' : content, big: big || undefined });
  }
  function compareRecord(state, j) {
    return [JSON.stringify({ title: String(j.title || ''), icon: String(j.icon || ''), l: j.leftNoteId || '', r: j.rightNoteId || '',
      ws: !!j.ignoreWhitespace, ic: !!j.ignoreCase, f: j.filter || 'all' }), compareSideCopy(state, j.leftNoteId), compareSideCopy(state, j.rightNoteId)];
  }
  const sameCmp = (a, b) => (!a && !b) || (!!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]);
  function parseCompareRows(rows) {
    const out = {};
    (rows || []).forEach((r) => { if (r && r[0] === 'compare' && r[1]) out[r[1]] = [String(r[2] || ''), String(r[3] || ''), String(r[4] || '')]; });
    return out;
  }
  function applyCompareSide(state, id, copyRaw, fromRemote) {
    if (!id || !copyRaw) return;
    let cp = null; try { cp = JSON.parse(copyRaw); } catch (_) { return; }
    if (!cp) return;
    const S = global.BN_STORAGE;
    const n = S.getNoteById(id);
    if (!n) {
      const made = S.createNote({ id, title: cp.t || '', content: cp.c || '', fileExt: cp.x || '', isLocalOnly: true, select: false, tags: [] });
      made.compareMirror = true; made.dirty = false;
    } else if (fromRemote && isLocalishNote(n) && !cp.big && ((n.content || '') !== (cp.c || '') || (n.title || '') !== (cp.t || ''))) {
      S.updateNote(id, { content: cp.c || '', title: cp.t || n.title, dirty: false }, { ignoreProtect: true });
    }
  }
  function mergeCompares(state, rows, sheetId, haveRows) {
    const remote = haveRows ? parseCompareRows(rows) : null;
    const baseBox = state.google.comparesBase;
    const hasBase = !!(baseBox && baseBox.sheet === sheetId && baseBox.jobs && typeof baseBox.jobs === 'object');
    const base = hasBase ? baseBox.jobs : {};
    const jobs = state.compareJobs || (state.compareJobs = []);
    const local = {};
    const localJobById = new Map();
    jobs.forEach((j) => { if (j && j.kind === 'notes' && j.id) { local[j.id] = compareRecord(state, j); localJobById.set(j.id, j); } });
    let localChanged = false;
    if (remote) {
      const ids = new Set([...Object.keys(local), ...Object.keys(remote), ...Object.keys(base)]);
      ids.forEach((id) => {
        const l = local[id], r = remote[id], b = base[id];
        const lJob = localJobById.get(id);
        const backupYieldsToRemote = !hasBase && !!r && !!(lJob && lJob._fromBackup);
        if ((!sameCmp(l, b) && !backupYieldsToRemote) || sameCmp(l, r)) return; // changed here (keep ours) or already equal
        localChanged = true;
        if (!r) { // removed on another device
          state.compareJobs = state.compareJobs.filter((j) => j.id !== id);
          if (state.activeCompareId === id) state.activeCompareId = null;
          return;
        }
        let rec = {}; try { rec = JSON.parse(r[0]) || {}; } catch (_) {}
        let job = state.compareJobs.find((j) => j.id === id);
        if (!job) {
          job = { id, kind: 'notes', title: '', leftNoteId: '', rightNoteId: '', leftFolderPath: '', rightFolderPath: '', filter: 'all',
            ignoreWhitespace: false, ignoreCase: false, folderSearch: '', icon: '', isCompare: true, isLocalOnly: true };
          state.compareJobs.push(job);
        }
        job.title = String(rec.title || ''); job.icon = String(rec.icon || '');
        job.leftNoteId = rec.l || ''; job.rightNoteId = rec.r || '';
        job.ignoreWhitespace = !!rec.ws; job.ignoreCase = !!rec.ic; job.filter = rec.f || 'all';
        delete job._fromBackup;
        applyCompareSide(state, job.leftNoteId, r[1], true);
        applyCompareSide(state, job.rightNoteId, r[2], true);
      });
      (state.compareJobs || []).forEach((j) => { if (j) delete j._fromBackup; });
      // Mirror notes that no compare uses any more (job removed elsewhere) are cleaned up
      const used = new Set();
      state.compareJobs.forEach((j) => { if (j.kind === 'notes') { used.add(j.leftNoteId); used.add(j.rightNoteId); } });
      state.notes = state.notes.filter((n) => !(n.compareMirror && !used.has(n.id)));
    }
    const finalMap = {};
    (state.compareJobs || []).forEach((j) => { if (j && j.kind === 'notes' && j.id) finalMap[j.id] = compareRecord(state, j); });
    let push = !remote ? Object.keys(finalMap).length > 0 : false;
    if (remote) {
      const rk = Object.keys(remote), fk = Object.keys(finalMap);
      push = rk.length !== fk.length || fk.some((id) => !sameCmp(remote[id], finalMap[id]));
    }
    const ids = Object.keys(finalMap).sort();
    const values = ids.map((id) => ['compare', id].concat(finalMap[id]));
    return { localChanged, push, values, prevRowCount: (rows || []).length, base: finalMap };
  }
  // Notes pointing at a group this device does not have (deleted elsewhere / never synced) -> parent or Personal
  function fixNoteGroups(state, hint) {
    const h = hint || {};
    const known = new Set((state.groups || []).map((g) => g.id));
    const fallbackFor = (gid) => {
      let p = h[gid] && h[gid].parentId, guard = 0;
      while (p && !known.has(p) && guard++ < 40) p = h[p] && h[p].parentId;
      return p && known.has(p) ? p : PERSONAL_GID();
    };
    (state.notes || []).forEach((n) => {
      if (!n || n.isCompare || n.groupId === global.BN_STORAGE.LOCAL_GROUP_ID) return;
      if (!n.groupId || !known.has(n.groupId)) n.groupId = fallbackFor(n.groupId);
      const g = state.groups.find((x) => x.id === n.groupId);
      if (g) n.folder = g.name;
    });
  }

  const NOTES_HEADERS = [
    'id', 'title', 'content', 'folder',
    'bg_style', 'font_family', 'font_color', 'font_size',
    'pinned', 'source_provider', 'source_external_id',
    'created_at', 'updated_at', 'deleted',
    'tags_json', 'media_json', 'archived', 'group_id', 'attachments_json', 'icon', 'rich_json', 'meta_json', 'versions_json', 'custom_bg_json'
  ];
  const VERSIONS_CELL_MAX = 48000; // one Sheets cell; the newest versions that fit are kept in the cloud
  const RICH_CELL_MAX = 48000; // Sheets cell limit is 50k chars; bigger formatting just stays on this device

  const apiHost = () => (global.BN_GOOGLE_API_BASE ? global.BN_GOOGLE_API_BASE.replace(/\/$/, '') : 'https://www.googleapis.com');
  const sheetsHost = () => (global.BN_GOOGLE_API_BASE ? global.BN_GOOGLE_API_BASE.replace(/\/$/, '') : 'https://sheets.googleapis.com');

  // Google access tokens live 1 hour. The Windows and Android apps sign in with offline access and keep the
  // refresh token natively, so a token that is about to expire (or a 401) is renewed silently and the
  // request is repeated: the session (and every shared-note link, which uses the same token) stays connected.
  let refreshInFlight = null;
  let refreshDeadUntil = 0; // after a refused refresh (revoked / expired refresh token) do not retry for a while
  const TOKEN_EARLY_MS = 5 * 60000;
  function canSilentRefresh() {
    const st = global.BN_STORAGE.getState();
    return !!(st.google && st.google.clientId && global.BN_BRIDGE && typeof global.BN_BRIDGE.canRefreshGoogleToken === 'function' &&
      global.BN_BRIDGE.canRefreshGoogleToken() && Date.now() >= refreshDeadUntil);
  }
  function refreshAccessToken() {
    if (!canSilentRefresh()) return Promise.resolve(false);
    if (refreshInFlight) return refreshInFlight;
    const st = global.BN_STORAGE.getState();
    refreshInFlight = global.BN_BRIDGE.refreshGoogleToken(st.google.clientId, st.google.clientSecret || '')
      .then((res) => {
        if (!res || !res.access_token) return false;
        st.google.accessToken = res.access_token;
        st.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000;
        global.BN_STORAGE.persist(true);
        try { global.dispatchEvent(new CustomEvent('bn-google-token-refreshed')); } catch (_) {}
        return true;
      })
      .catch((err) => {
        const m = (err && err.message) || String(err);
        // invalid_grant = refresh token revoked / expired (e.g. OAuth app still in "Testing": 7 days): sign in again
        refreshDeadUntil = Date.now() + (/invalid_grant|no_refresh_token|unauthorized_client|invalid_client/i.test(m) ? 30 * 60000 : 60000);
        console.warn('Google token refresh failed:', m);
        return false;
      })
      .finally(() => { refreshInFlight = null; });
    return refreshInFlight;
  }
  function tokenNeedsRefresh() {
    const st = global.BN_STORAGE.getState();
    const exp = Number(st.google && st.google.tokenExpiry) || 0;
    return !!exp && exp - Date.now() < TOKEN_EARLY_MS;
  }

  async function apiRequest(url, options) {
    const state = global.BN_STORAGE.getState();
    if ((!state.google.accessToken || tokenNeedsRefresh()) && canSilentRefresh()) await refreshAccessToken();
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
    if (res.status === 401 && !opts._retried && await refreshAccessToken()) {
      return apiRequest(url, Object.assign({}, opts, { _retried: true }));
    }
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
    const prevClientId = state.google.clientId || '';
    const prevEmail = state.google.email || '';
    state.google.accessToken = token;
    state.google.tokenExpiry = Date.now() + (Number(params.get('expires_in')) || 3500) * 1000;
    refreshDeadUntil = 0;
    state.mode = 'sync';
    state.onboarded = true;
    global.BN_STORAGE.persist(true);
    await fetchUserProfile();
    onAfterSignIn(prevClientId, prevEmail);
    return { handled: true, ok: true };
  }

  function stripCredentialNoise(val) {
    let s = String(val == null ? '' : val);
    // Remove zero-width characters, BOM, and all whitespace (spaces, tabs, CR, LF)
    s = s.replace(/[\u200B-\u200D\uFEFF\u2060\s]+/g, '');
    // Strip surrounding straight or smart quotes
    s = s.replace(/^['"\u201C\u201D\u2018\u2019]+|['"\u201C\u201D\u2018\u2019]+$/g, '');
    // Phones often paste a Client ID as a link ("https://\u2026.apps.googleusercontent.com/"): keep only the ID
    s = s.replace(/^(?:https?:)?\/\//i, '').replace(/\/+$/, '');
    return s;
  }

  function trMsg(key, fallback) {
    try {
      if (global.BN_I18N && typeof global.BN_I18N.t === 'function') {
        const res = global.BN_I18N.t(key);
        if (res && res !== key) return res;
      }
    } catch (_) {}
    return fallback;
  }

  function normalizeGoogleCredentials(rawClientId, rawClientSecret) {
    let cidInput = String(rawClientId == null ? '' : rawClientId);
    let secInput = String(rawClientSecret == null ? '' : rawClientSecret);
    let clientType = '';

    // Support pasting full Google OAuth JSON ({ installed: {...} } or { web: {...} })
    const tryParseOAuthJson = (raw) => {
      const trimmed = String(raw || '').trim();
      if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') {
          if (parsed.installed && typeof parsed.installed === 'object') {
            return { type: 'installed', id: parsed.installed.client_id || '', secret: parsed.installed.client_secret || '' };
          }
          if (parsed.web && typeof parsed.web === 'object') {
            return { type: 'web', id: parsed.web.client_id || '', secret: parsed.web.client_secret || '' };
          }
          if (parsed.client_id) {
            return { type: '', id: parsed.client_id || '', secret: parsed.client_secret || '' };
          }
        }
      } catch (_) {}
      return null;
    };

    const parsedJson = tryParseOAuthJson(cidInput) || tryParseOAuthJson(secInput);
    if (parsedJson) {
      clientType = parsedJson.type;
      cidInput = parsedJson.id;
      if (parsedJson.secret) secInput = parsedJson.secret;
    }

    const clientId = stripCredentialNoise(cidInput).toLowerCase();
    const clientSecret = stripCredentialNoise(secInput);

    if (clientId.startsWith('gocspx-') || clientSecret.toLowerCase().endsWith('.apps.googleusercontent.com')) {
      throw new Error(trMsg(
        'oauthErrSwapped',
        'Client ID and Client Secret appear to be swapped. Client ID must end with .apps.googleusercontent.com and Client Secret starts with GOCSPX-.'
      ));
    }

    if (!clientId) {
      throw new Error(trMsg(
        'oauthErrMissingClientId',
        'Please enter a Google OAuth Client ID or import your OAuth JSON file.'
      ));
    }

    if (!/^[a-z0-9][a-z0-9._-]*\.apps\.googleusercontent\.com$/.test(clientId)) {
      throw new Error(trMsg(
        'oauthErrInvalidClientId',
        'Invalid Google OAuth Client ID format. It must end with .apps.googleusercontent.com (without spaces or extra text).'
      ));
    }

    return { clientId, clientSecret, clientType };
  }

  // ---- Built-in Google sign-in ("Sign in with Google", no Client ID / Secret to type)
  // Web: the Pages deploy puts the web Client ID in place of the marker below (scripts/inject_web_client.py).
  // Desktop / Android: the release build carries it natively (repository secrets); the secret never reaches the page.
  const BUILTIN_WEB_CLIENT_ID = '%%BN_GOOGLE_WEB_CLIENT_ID%%';
  const CLIENT_ID_RE = /^[a-z0-9][a-z0-9._-]*\.apps\.googleusercontent\.com$/;
  let builtinClientId = null;
  async function loadBuiltinClientId() {
    if (builtinClientId !== null) return builtinClientId;
    let id = '';
    const B = global.BN_BRIDGE;
    if (B && (B.isDesktop || B.isAndroid)) id = typeof B.getBuiltinGoogleClientId === 'function' ? await B.getBuiltinGoogleClientId() : '';
    else id = BUILTIN_WEB_CLIENT_ID;
    id = String(id || '').trim().toLowerCase();
    builtinClientId = CLIENT_ID_RE.test(id) ? id : '';
    return builtinClientId;
  }
  function getBuiltinClientId() { return builtinClientId || ''; }
  function usesBuiltinClient() {
    const st = global.BN_STORAGE.getState();
    return !!builtinClientId && !!st.google && st.google.clientId === builtinClientId;
  }
  // Same Google account -> same Drive folder, notes, settings and shared notes as before
  // (as long as the built-in client belongs to the same Google Cloud project as the one used so far).
  async function signInBuiltin(promptMode) {
    const id = await loadBuiltinClientId();
    if (!id) throw new Error(trMsg('googleBuiltinMissing', 'This build has no built-in Google sign-in. Enter your own Client ID below.'));
    // (an old client's saved renewal stays until this sign-in succeeds; the native side then replaces it)
    const st = global.BN_STORAGE.getState();
    const prev = { id: st.google.clientId || '', secret: st.google.clientSecret || '' };
    try {
      return await signIn(id, '', '', promptMode || 'select_account consent');
    } catch (err) {
      // cancelled / failed: keep the Client ID / Secret the user had typed before
      st.google.clientId = prev.id; st.google.clientSecret = prev.secret;
      global.BN_STORAGE.persist(true);
      throw err;
    }
  }

  // Base sign-in is drive.file only; the Sheets scope is added only after the user shares or joins a co-edited note.
  function activeScopes() {
    const st = global.BN_STORAGE.getState();
    return (st.google && st.google.shareScopeGranted) ? SCOPES + ' ' + SHARE_SCOPE_EXTRA : SCOPES;
  }

  async function signIn(clientId, directToken, clientSecret, promptMode) {
    const state = global.BN_STORAGE.getState();
    const prevClientId = state.google.clientId || '';
    const prevEmail = state.google.email || '';

    if (directToken && String(directToken).trim()) {
      state.google.accessToken = stripCredentialNoise(directToken);
      state.google.tokenExpiry = Date.now() + 3500 * 1000;
      refreshDeadUntil = 0;
      global.BN_STORAGE.persist(true);
      await fetchUserProfile();
      onAfterSignIn(prevClientId, prevEmail);
      return { ok: true };
    }

    const rawId = (clientId !== undefined && clientId !== null && String(clientId).trim()) ? clientId : (state.google.clientId || '');
    const rawSecret = (typeof clientSecret === 'string') ? clientSecret : (state.google.clientSecret || '');
    const norm = normalizeGoogleCredentials(rawId, rawSecret);
    state.google.clientId = norm.clientId;
    if (typeof clientSecret === 'string' || norm.clientSecret) {
      state.google.clientSecret = norm.clientSecret;
    }
    global.BN_STORAGE.persist(true);
    if (global.BN_BRIDGE.isDesktop) {
      const res = await global.BN_BRIDGE.startGoogleOAuthDesktop(state.google.clientId, activeScopes(), state.google.clientSecret || '');
      if (!res || !res.access_token) throw new Error('Google sign-in did not return an access token.');
      state.google.accessToken = res.access_token;
      state.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000;
      refreshDeadUntil = 0;
      global.BN_STORAGE.persist(true);
      if (typeof global.BN_BRIDGE.showNotification === 'function') {
        const isTr = global.BN_I18N && typeof global.BN_I18N.getLanguage === 'function' && global.BN_I18N.getLanguage() === 'tr';
        global.BN_BRIDGE.showNotification('Byte Notes', isTr ? 'Giriş başarılı' : 'Sign-in successful');
      }
      await fetchUserProfile();
      onAfterSignIn(prevClientId, prevEmail);
      return { ok: true };
    }
    if (global.BN_BRIDGE.isAndroid) {
      const res = await global.BN_BRIDGE.startGoogleOAuthAndroid(state.google.clientId, activeScopes(), state.google.clientSecret || '');
      if (!res || !res.access_token) throw new Error('Google sign-in did not return an access token.');
      state.google.accessToken = res.access_token;
      state.google.tokenExpiry = Date.now() + (Number(res.expires_in) || 3500) * 1000;
      refreshDeadUntil = 0;
      global.BN_STORAGE.persist(true);
      await fetchUserProfile();
      onAfterSignIn(prevClientId, prevEmail);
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
    const authUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(state.google.clientId) + '&redirect_uri=' + encodeURIComponent(redirectUri) + '&response_type=token&scope=' + encodeURIComponent(activeScopes()) + '&include_granted_scopes=true&state=' + encodeURIComponent(expectedState) + '&prompt=' + encodeURIComponent(promptParam);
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
        const returnedToken = params.get('access_token');
        if (!returnedToken) {
          reject(new Error('Google sign-in did not return an access token.'));
          return;
        }
        state.google.accessToken = returnedToken;
        state.google.tokenExpiry = Date.now() + (Number(params.get('expires_in')) || 3500) * 1000;
        refreshDeadUntil = 0;
        global.BN_STORAGE.persist(true);
        await fetchUserProfile();
        onAfterSignIn(prevClientId, prevEmail);
        resolve({ ok: true });
      }
      function onMsg(ev) {
        if (ev.origin !== global.location.origin) return;
        if (!ev.data || ev.data.type !== 'bn_oauth_callback' || typeof ev.data.hash !== 'string') return;
        finishHash(ev.data.hash);
      }
      global.addEventListener('message', onMsg);
      const popupStartMs = Date.now();
      timer = setInterval(() => {
        try {
          if (Date.now() - popupStartMs > 300000) {
            if (!settled) { settled = true; cleanup(); storeExpectedOAuthState(''); try { popup.close(); } catch (_) {} reject(new Error('Google sign-in timed out.')); }
            return;
          }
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
    syncEpoch++;
    const state = global.BN_STORAGE.getState();
    state.google.accessToken = ''; state.google.tokenExpiry = 0;
    state.google.name = ''; state.google.email = ''; state.google.picture = '';
    state.google.hasSignedInBefore = true;
    state.google.signedOutAt = new Date().toISOString();
    purgeAccountCloudData(state);
    clearDriveCache(state);
    state.mode = 'local';
    state.google.joinPending = true; // the next sign-in joins this device's notes to the account again
    storeExpectedOAuthState('');
    if (global.BN_BRIDGE && typeof global.BN_BRIDGE.clearSessionTokens === 'function') {
      global.BN_BRIDGE.clearSessionTokens();
    }
    if (global.BN_BRIDGE && typeof global.BN_BRIDGE.clearSyncTempCache === 'function') {
      global.BN_BRIDGE.clearSyncTempCache();
    }
    global.BN_STORAGE.persist(true);
  }

  function sortFilesByOldest(files) {
    return (Array.isArray(files) ? files.slice() : []).sort((a, b) => {
      const ta = Date.parse((a && a.createdTime) || 0) || 0;
      const tb = Date.parse((b && b.createdTime) || 0) || 0;
      if (ta && tb && ta !== tb) return ta - tb;
      return String((a && a.id) || '').localeCompare(String((b && b.id) || ''));
    });
  }

  async function countSheetNoteRows(sheetId) {
    try {
      const res = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/Notes!A:A`);
      const vals = Array.isArray(res && res.values) ? res.values : [];
      return vals.slice(1).filter((r) => r && String(r[0] || '').trim()).length;
    } catch (_) {
      return -1;
    }
  }

  async function pickBestSheet(candidates) {
    const list = sortFilesByOldest(candidates);
    if (list.length <= 1) return list[0] || null;
    const scored = [];
    for (const s of list) {
      const rows = await countSheetNoteRows(s.id);
      const modTs = Date.parse(s.modifiedTime || 0) || 0;
      const creTs = Date.parse(s.createdTime || 0) || 0;
      scored.push({ file: s, rows, modTs, creTs });
    }
    scored.sort((a, b) => {
      if (b.rows !== a.rows) return b.rows - a.rows;
      if (b.modTs !== a.modTs) return b.modTs - a.modTs;
      if (a.creTs && b.creTs && a.creTs !== b.creTs) return a.creTs - b.creTs;
      return String(a.file.id || '').localeCompare(String(b.file.id || ''));
    });
    return scored[0].file;
  }

  async function findPopulatedAlternateWorkspace(currentSpreadsheetId) {
    try {
      const fq = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.folder' and trashed=false");
      const sq = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
      const [fList, sList] = await Promise.all([
        apiRequest(`${apiHost()}/drive/v3/files?q=${fq}&fields=files(id,name,parents,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=50`),
        apiRequest(`${apiHost()}/drive/v3/files?q=${sq}&fields=files(id,name,parents,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=50`)
      ]);
      const folders = sortFilesByOldest(fList && fList.files);
      const folderIds = new Set(folders.map((f) => f.id));
      const sheets = (sList && Array.isArray(sList.files) ? sList.files : []).filter((s) =>
        s && s.id && s.id !== currentSpreadsheetId &&
        Array.isArray(s.parents) && s.parents.some((p) => folderIds.has(p))
      );
      if (!sheets.length) return null;
      const best = await pickBestSheet(sheets);
      if (!best) return null;
      const rows = await countSheetNoteRows(best.id);
      if (rows <= 0) return null;
      const parentId = best.parents.find((p) => folderIds.has(p)) || '';
      return parentId ? { folderId: parentId, spreadsheetId: best.id } : null;
    } catch (_) {
      return null;
    }
  }

  async function ensureByteNotesFolder() {
    const state = global.BN_STORAGE.getState();
    if (state.google.folderId) return state.google.folderId;
    if (ensureFolderPromise) return ensureFolderPromise;
    ensureFolderPromise = (async () => {
      const q = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.folder' and trashed=false");
      const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name,parents,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=50`);
      const folders = sortFilesByOldest(list && list.files);
      if (folders.length === 1) {
        state.google.folderId = folders[0].id;
        global.BN_STORAGE.persist();
        return state.google.folderId;
      }
      if (folders.length > 1) {
        // Multiple ByteNotes folders exist: always prefer the one that already holds the ByteNotes spreadsheet with notes
        const folderIds = new Set(folders.map((f) => f.id));
        try {
          const sq = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
          const sList = await apiRequest(`${apiHost()}/drive/v3/files?q=${sq}&fields=files(id,name,parents,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=50`);
          const matchingSheets = (sList && Array.isArray(sList.files) ? sList.files : []).filter((s) =>
            s && s.id && Array.isArray(s.parents) && s.parents.some((p) => folderIds.has(p))
          );
          if (matchingSheets.length > 0) {
            const best = await pickBestSheet(matchingSheets);
            if (best) {
              const parentId = best.parents.find((p) => folderIds.has(p));
              if (parentId) {
                state.google.folderId = parentId;
                state.google.spreadsheetId = best.id;
                global.BN_STORAGE.persist();
                return state.google.folderId;
              }
            }
          }
        } catch (_) {}
        state.google.folderId = folders[0].id;
        global.BN_STORAGE.persist();
        return state.google.folderId;
      }
      // No ByteNotes folder returned: check if an existing ByteNotes spreadsheet already has a reachable parent folder
      try {
        const sq = encodeURIComponent("name='ByteNotes' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
        const sList = await apiRequest(`${apiHost()}/drive/v3/files?q=${sq}&fields=files(id,name,parents,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=50`);
        const sheetsWithParent = (sList && Array.isArray(sList.files) ? sList.files : []).filter((s) => s && s.id && Array.isArray(s.parents) && s.parents[0]);
        if (sheetsWithParent.length > 0) {
          const best = await pickBestSheet(sheetsWithParent);
          if (best && best.parents && best.parents[0]) {
            state.google.folderId = best.parents[0];
            state.google.spreadsheetId = best.id;
            global.BN_STORAGE.persist();
            return state.google.folderId;
          }
        }
      } catch (_) {}
      const created = await apiRequest(`${apiHost()}/drive/v3/files`, { method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.folder' } });
      state.google.folderId = created.id;
      global.BN_STORAGE.persist();
      return state.google.folderId;
    })().finally(() => { ensureFolderPromise = null; });
    return ensureFolderPromise;
  }

  async function ensureSubfolder(parentFolderId, name, stateKey) {
    const state = global.BN_STORAGE.getState();
    if (state.google[stateKey]) return state.google[stateKey];
    const lockKey = `${parentFolderId}:${stateKey}`;
    if (ensureSubfolderPromises[lockKey]) return ensureSubfolderPromises[lockKey];
    ensureSubfolderPromises[lockKey] = (async () => {
      const q = encodeURIComponent(`name='${name}' and '${parentFolderId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
      const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name,createdTime)&orderBy=createdTime%20asc&pageSize=20`);
      const folders = sortFilesByOldest(list && list.files);
      if (folders.length > 0) { state.google[stateKey] = folders[0].id; global.BN_STORAGE.persist(); return state.google[stateKey]; }
      const created = await apiRequest(`${apiHost()}/drive/v3/files`, {
        method: 'POST', body: { name, mimeType: 'application/vnd.google-apps.folder', parents: [parentFolderId] }
      });
      state.google[stateKey] = created.id; global.BN_STORAGE.persist(); return state.google[stateKey];
    })().finally(() => { delete ensureSubfolderPromises[lockKey]; });
    return ensureSubfolderPromises[lockKey];
  }

  async function ensureMediaFolder(parentFolderId) {
    return ensureSubfolder(parentFolderId, 'Media', 'mediaFolderId');
  }

  async function ensureAttachmentsFolder(parentFolderId) {
    return ensureSubfolder(parentFolderId, 'Attachments', 'attachmentsFolderId');
  }

  async function ensureCustomizationFolder(parentFolderId) {
    return ensureSubfolder(parentFolderId, 'Customization', 'customizationFolderId');
  }

  async function ensureByteNotesSpreadsheet(folderId) {
    const state = global.BN_STORAGE.getState();
    if (state.google.spreadsheetId) return state.google.spreadsheetId;
    if (ensureSheetPromise) return ensureSheetPromise;
    ensureSheetPromise = (async () => {
      const q = encodeURIComponent(`name='ByteNotes' and '${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
      const list = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,name,createdTime,modifiedTime)&orderBy=createdTime%20asc&pageSize=20`);
      const sheets = sortFilesByOldest(list && list.files);
      if (sheets.length > 0) {
        const best = sheets.length === 1 ? sheets[0] : await pickBestSheet(sheets);
        state.google.spreadsheetId = (best || sheets[0]).id;
        global.BN_STORAGE.persist();
        return state.google.spreadsheetId;
      }
      const createdFile = await apiRequest(`${apiHost()}/drive/v3/files?fields=id`, {
        method: 'POST', body: { name: 'ByteNotes', mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] }
      });
      const sheetId = createdFile.id;
      await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}:batchUpdate`, {
        method: 'POST',
        body: { requests: [{ updateSheetProperties: { properties: { sheetId: 0, title: 'Notes' }, fields: 'title' } }, { addSheet: { properties: { title: 'Settings' } } }] }
      });
      state.google.spreadsheetId = sheetId; global.BN_STORAGE.persist(); return sheetId;
    })().finally(() => { ensureSheetPromise = null; });
    return ensureSheetPromise;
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

  async function ensureRequiredTabs(sheetId) {
    const meta = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=sheets(properties(sheetId,title))`);
    const sheets = Array.isArray(meta && meta.sheets) ? meta.sheets : [];
    const hasNotes = sheets.some((s) => s && s.properties && s.properties.title === 'Notes');
    const hasSettings = sheets.some((s) => s && s.properties && s.properties.title === 'Settings');
    const requests = [];
    if (!hasNotes) {
      if (sheets.length > 0 && sheets[0].properties && sheets[0].properties.title === 'Sheet1') {
        requests.push({ updateSheetProperties: { properties: { sheetId: sheets[0].properties.sheetId, title: 'Notes' }, fields: 'title' } });
      } else {
        requests.push({ addSheet: { properties: { title: 'Notes' } } });
      }
    }
    if (!hasSettings) {
      requests.push({ addSheet: { properties: { title: 'Settings' } } });
    }
    if (requests.length) {
      await apiRequest(`${sheetsHost()}/v4/spreadsheets/${encodeURIComponent(sheetId)}:batchUpdate`, {
        method: 'POST', body: { requests }
      });
    }
  }

  async function uploadTextOverflowToDrive(text, fileName, folderId) {
    const bytes = new TextEncoder().encode(String(text || ''));
    const rand = Math.random().toString(36).slice(2, 10);
    const boundary = 'bn_txt_' + Date.now().toString(36) + '_' + rand;
    const enc = new TextEncoder();
    const metaJson = JSON.stringify({ name: fileName, mimeType: 'text/plain', parents: [folderId] });
    const part1 = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n`);
    const part2 = enc.encode(`\r\n--${boundary}--`);
    const bodyBytes = concatUint8Arrays([part1, bytes, part2]);
    const uploaded = await apiRequest(`${apiHost()}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      bodyBase64: uint8ToBase64(bodyBytes)
    });
    return (uploaded && uploaded.id) || '';
  }

  async function downloadTextOverflowFromDrive(driveFileId) {
    const b64 = await apiRequest(`${apiHost()}/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`, { responseType: 'base64' });
    if (!b64) return '';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  const CONTENT_CELL_MAX = 48000;
  const PUSH_SETTLE_MS = 120000; // a row this device wrote counts as settled when it is still in the cloud after this
  // Written lines of note b that note a does not have
  function lacksLines(a, b) {
    const have = new Set(String((a && a.content) || '').split('\n').map((x) => x.trim()));
    return String((b && b.content) || '').split('\n').some((x) => x.trim() && !have.has(x.trim()));
  }
  const OVERFLOW_PREFIX = 'BNDRV1:';

  async function uploadMediaItemToDrive(mediaItem, mediaFolderId) {
    if (mediaItem.driveFileId || !mediaItem.dataUrl) return mediaItem.driveFileId || '';
    const comma = mediaItem.dataUrl.indexOf(',');
    if (comma === -1) return '';
    const head = mediaItem.dataUrl.slice(0, comma);
    const payload = mediaItem.dataUrl.slice(comma + 1);
    let imgBytes;
    if (/;base64$/i.test(head)) {
      const binStr = atob(payload.replace(/\s+/g, ''));
      imgBytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) imgBytes[i] = binStr.charCodeAt(i);
    } else {
      imgBytes = new TextEncoder().encode(decodeURIComponent(payload));
    }

    const boundary = 'bn_media_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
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
    if (typeof note.content === 'string' && note.content.startsWith(OVERFLOW_PREFIX)) {
      const fid = note.content.slice(OVERFLOW_PREFIX.length).trim();
      if (fid) {
        try {
          const full = await downloadTextOverflowFromDrive(fid);
          // (not when the note was written to while the text was on its way)
          if (full && note.content === OVERFLOW_PREFIX + fid) { note.content = full; note.contentDriveId = fid; }
        } catch (err) {
          console.warn('Overflow content download failed for', fid, err);
        }
      }
    }
    if (note.gridDriveId && !note.grid) {
      try {
        const rawGrid = await downloadTextOverflowFromDrive(note.gridDriveId);
        if (rawGrid) {
          const parsed = JSON.parse(rawGrid);
          if (soundGrid(parsed)) note.grid = soundGrid(parsed);
        }
      } catch (err) {
        console.warn('Overflow grid download failed for', note.gridDriveId, err);
      }
    }
    if (Array.isArray(note.media)) {
      for (const m of note.media) {
        if (m && m.driveFileId && !m.dataUrl && !m.driveMissing) {
          try {
            const b64 = await apiRequest(
              `${apiHost()}/drive/v3/files/${encodeURIComponent(m.driveFileId)}?alt=media`,
              { responseType: 'base64' }
            );
            if (b64) m.dataUrl = `data:${m.mimeType || 'image/png'};base64,${b64}`;
          } catch (err) {
            if (/\(404\)/.test(String((err && err.message) || err || ''))) m.driveMissing = true;
            console.warn('Media download failed for', m.driveFileId, err);
          }
        }
      }
    }
    if (Array.isArray(note.attachments)) {
      for (const a of note.attachments) {
        if (a && a.driveFileId && !a.dataUrl && !a.driveMissing) {
          try {
            const b64 = await apiRequest(
              `${apiHost()}/drive/v3/files/${encodeURIComponent(a.driveFileId)}?alt=media`,
              { responseType: 'base64' }
            );
            if (b64) a.dataUrl = `data:${a.mimeType || 'application/octet-stream'};base64,${b64}`;
          } catch (err) {
            if (/\(404\)/.test(String((err && err.message) || err || ''))) a.driveMissing = true;
            console.warn('Attachment download failed for', a.driveFileId, err);
          }
        }
      }
    }
    if (note.customBgDriveId && !note.customBgDataUrl && !note.customBgDriveMissing) {
      try {
        const b64 = await apiRequest(
          `${apiHost()}/drive/v3/files/${encodeURIComponent(note.customBgDriveId)}?alt=media`,
          { responseType: 'base64' }
        );
        if (b64) note.customBgDataUrl = `data:${note.customBgMime || 'image/jpeg'};base64,${b64}`;
      } catch (err) {
        if (/\(404\)/.test(String((err && err.message) || err || ''))) note.customBgDriveMissing = true;
        console.warn('Custom background download failed for', note.customBgDriveId, err);
      }
    }
  }

  function customBgCell(note, isExternal) {
    if (isExternal) return '';
    const hasId = !!(note.customBgDriveId && String(note.customBgDriveId).trim());
    const hasOp = note.customBgOpacity != null && isFinite(Number(note.customBgOpacity));
    const hasKey = !!note.customBgSheetKey;
    if (!hasId && !hasOp && !hasKey) return '';
    const o = { id: note.id || '' };
    if (hasId) o.driveFileId = String(note.customBgDriveId).trim();
    if (hasKey) o.sheetKey = String(note.customBgSheetKey);
    if (hasOp) o.opacity = Math.min(1, Math.max(0.05, Number(note.customBgOpacity)));
    if (note.customBgMime) o.mimeType = String(note.customBgMime);
    return JSON.stringify(o);
  }

  function parseCustomBgCell(raw, id) {
    if (!raw) return { customBgDriveId: '', customBgOpacity: null, customBgMime: '', customBgSheetKey: '' };
    try {
      const o = JSON.parse(raw);
      if (o && o.id === id) {
        return {
          customBgDriveId: typeof o.driveFileId === 'string' ? o.driveFileId : '',
          customBgOpacity: o.opacity != null && isFinite(Number(o.opacity)) ? Math.min(1, Math.max(0.05, Number(o.opacity))) : null,
          customBgMime: typeof o.mimeType === 'string' ? o.mimeType : '',
          customBgSheetKey: typeof o.sheetKey === 'string' ? o.sheetKey : ''
        };
      }
    } catch (_) {}
    return { customBgDriveId: '', customBgOpacity: null, customBgMime: '', customBgSheetKey: '' };
  }

  // rich_json carries the note id, so a row shifted by an older app version (that only writes A:T)
  // can never attach formatting to the wrong note.
  function richCell(note, isExternal) {
    if (isExternal || !note.richHtml || !note.richFor) return '';
    const cell = JSON.stringify({ id: note.id || '', h: note.richFor, html: note.richHtml });
    return cell.length > RICH_CELL_MAX ? '' : cell;
  }
  function parseRichCell(raw, id) {
    if (!raw) return { richHtml: null, richFor: '' };
    try {
      const o = JSON.parse(raw);
      if (o && o.id === id && typeof o.html === 'string' && typeof o.h === 'string') return { richHtml: o.html, richFor: o.h };
    } catch (_) {}
    return { richHtml: null, richFor: '' };
  }

  // meta_json (column V) also carries the note id: older app versions only write A:U, so a row they
  // reorder can never give its color to another note. Locked notes need no column: the content
  // itself is the self-describing "BNENC1:" envelope.
  // Position inside its group ("o") travels only after a manual reorder ("oa" = when), so untouched
  // rows stay byte-identical to what older versions write.
  // JSON with sorted keys: app versions list their settings in a different order, which is not a change
  // (two devices with different versions would otherwise rewrite the settings again and again)
  function stableJson(v) {
    return JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, q) => { o[q] = x[q]; return o; }, {}) : x));
  }
  // Table data from the cloud (a shared note's row can hold anything): only sheets with rows of text cells get
  // through, one broken value would stop the whole note from being drawn. A sound table is returned as it is.
  function soundGrid(g) {
    if (!g || typeof g !== 'object' || !Array.isArray(g.sheets)) return null;
    const okRows = (rows) => Array.isArray(rows) && rows.every((x) => Array.isArray(x) && x.every((c) => typeof c === 'string'));
    if (g.sheets.every((s) => s && typeof s === 'object' && okRows(s.rows))) return g;
    return Object.assign({}, g, { sheets: g.sheets.filter((s) => s && typeof s === 'object').map((s) => (okRows(s.rows) ? s : Object.assign({}, s, {
      rows: (Array.isArray(s.rows) ? s.rows : []).map((x) => (Array.isArray(x) ? x : []).map((c) => (c == null || typeof c === 'object' ? '' : String(c))))
    }))) });
  }
  function normCmdOpacity(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 100) / 100)) : null;
  }
  function metaCell(note) {
    const hasOrder = !!note.orderAt && typeof note.order === 'number' && isFinite(note.order);
    const hasProtectAt = !!(note.protectAt && typeof note.protectAt === 'string');
    // "pd" / "pe": protected against deletion / editing (right-click menu), only written when on
    // "en": text encoding picked on the format label (ANSI / Windows-1254 / OEM 857); UTF-8 is not written
    const enc = note.encoding && note.encoding !== 'utf-8' ? String(note.encoding) : '';
    // "lr" / "ln" / "ww": the note's own line style, line numbers, word wrap (missing = follows the general setting)
    const lr = (note.lineRuleStyle === 'none' || note.lineRuleStyle === 'line' || note.lineRuleStyle === 'dots') ? note.lineRuleStyle : '';
    const ln = typeof note.showLineNumbers === 'boolean', ww = typeof note.wordWrap === 'boolean';
    // "co": the note's own command-card opacity (missing = follows the general setting)
    const co = normCmdOpacity(note.cmdOpacity);
    // "tw" / "ts" / "lc": the note's own typewriter mode, typing sound and light colour
    const ty = global.BN_STORAGE.ownTypeFields(note), hasTw = typeof ty.typewriter === 'boolean';
    // "g" / "gd": /grid spreadsheet data (stored inline when <= 44k chars, else Drive overflow file ID)
    const hasGrid = !!(note.grid && typeof note.grid === 'object' && Array.isArray(note.grid.sheets));
    const hasGridDrive = !!(note.gridDriveId && String(note.gridDriveId).trim());
    if (!note.color && !hasOrder && !hasProtectAt && !note.protectDelete && !note.protectEdit && !enc && !lr && !ln && !ww && co == null && !hasTw && !ty.typeSound && !ty.lampColor && !hasGrid && !hasGridDrive) return '';
    const o = { id: note.id || '' };
    if (note.color) o.c = String(note.color);
    if (hasOrder) { o.o = note.order; o.oa = String(note.orderAt); }
    if (note.protectDelete) o.pd = 1;
    if (note.protectEdit) o.pe = 1;
    if (hasProtectAt) o.pa = String(note.protectAt);
    if (enc) o.en = enc;
    if (lr) o.lr = lr;
    if (ln) o.ln = note.showLineNumbers ? 1 : 0;
    if (ww) o.ww = note.wordWrap ? 1 : 0;
    if (co != null) o.co = co;
    if (hasTw) o.tw = ty.typewriter ? 1 : 0;
    if (ty.typeSound) o.ts = ty.typeSound;
    if (ty.lampColor) o.lc = ty.lampColor;
    if (hasGrid) {
      const candidate = Object.assign({}, o, { g: note.grid });
      if (JSON.stringify(candidate).length <= 46000) o.g = note.grid;
      else if (hasGridDrive) o.gd = String(note.gridDriveId).trim();
    } else if (hasGridDrive) {
      o.gd = String(note.gridDriveId).trim();
    }
    return JSON.stringify(o);
  }
  function parseMetaCell(raw, id) {
    if (!raw) return { color: undefined };
    try {
      const o = JSON.parse(raw);
      if (o && o.id === id) {
        const res = { color: typeof o.c === 'string' ? o.c : '', protectDelete: !!o.pd, protectEdit: !!o.pe, encoding: typeof o.en === 'string' ? o.en : '',
          lineRuleStyle: (o.lr === 'none' || o.lr === 'line' || o.lr === 'dots') ? o.lr : null,
          showLineNumbers: (o.ln === 0 || o.ln === 1) ? !!o.ln : null,
          wordWrap: (o.ww === 0 || o.ww === 1) ? !!o.ww : null,
          cmdOpacity: normCmdOpacity(o.co),
          type: global.BN_STORAGE.ownTypeFields({ typewriter: (o.tw === 0 || o.tw === 1) ? !!o.tw : null, typeSound: o.ts, lampColor: o.lc }),
          grid: soundGrid(o.g),
          gridDriveId: typeof o.gd === 'string' ? o.gd : '' };
        if (typeof o.o === 'number' && isFinite(o.o) && typeof o.oa === 'string' && o.oa) { res.order = o.o; res.orderAt = o.oa; }
        if (typeof o.pa === 'string' && o.pa) res.protectAt = o.pa;
        return res;
      }
    } catch (_) {}
    return { color: undefined };
  }

  // versions_json (column W, 3.7.2): the note's earlier versions, newest first, with the note id (a row an
  // older app version moved can never give its history to another note). Fits one cell: a version that
  // does not fit is sent without its table/formatting, and the rest is kept only on the devices.
  function versionsCell(note, isExternal) {
    const list = (!isExternal && Array.isArray(note.versions)) ? note.versions : [];
    if (!list.length) return '';
    const out = { id: note.id || '', v: [] };
    let size = JSON.stringify(out).length;
    for (const v of list) {
      let item = { at: v.at, t: v.title || '', c: v.content || '' };
      if (v.grid) item.g = v.grid;
      if (v.richHtml) { item.h = v.richHtml; item.hf = v.richFor || ''; }
      if (Array.isArray(v.media) && v.media.length) {
        item.m = v.media.map((m) => ({
          id: m.id, x: m.x, y: m.y, width: m.width, height: m.height, zIndex: m.zIndex || 1,
          name: m.name || '', mimeType: m.mimeType || 'image/png', driveFileId: m.driveFileId || '',
          ...(m.behind ? { behind: true } : {}), ...(m.locked ? { locked: true } : {})
        }));
      }
      if (Array.isArray(v.attachments) && v.attachments.length) {
        item.a = v.attachments.map((a) => ({
          id: a.id, name: a.name || '', mimeType: a.mimeType || 'application/octet-stream', size: a.size || 0, driveFileId: a.driveFileId || ''
        }));
      }
      let len = JSON.stringify(item).length + 1;
      if (size + len > VERSIONS_CELL_MAX) { item = { at: v.at, t: v.title || '', c: v.content || '', ...(item.m ? { m: item.m } : {}), ...(item.a ? { a: item.a } : {}) }; len = JSON.stringify(item).length + 1; }
      if (size + len > VERSIONS_CELL_MAX) { item = { at: v.at, t: v.title || '', c: v.content || '' }; len = JSON.stringify(item).length + 1; }
      if (size + len > VERSIONS_CELL_MAX) break;
      out.v.push(item); size += len;
    }
    return out.v.length ? JSON.stringify(out) : '';
  }
  function parseVersionsCell(raw, id) {
    if (!raw) return [];
    try {
      const o = JSON.parse(raw);
      if (o && o.id === id && Array.isArray(o.v)) {
        return o.v.map((x) => {
          const v = { at: x.at, title: x.t || '', content: x.c || '' };
          const g = soundGrid(x.g);
          if (g) v.grid = g;
          if (x.h) { v.richHtml = x.h; v.richFor = x.hf || ''; }
          if (Array.isArray(x.m) && x.m.length) v.media = x.m;
          if (Array.isArray(x.a) && x.a.length) v.attachments = x.a;
          return v;
        });
      }
    } catch (_) {}
    return [];
  }

  function serializeNoteToSheetRow(note) {
    const isExternal = !!(note.sourceProvider && note.sourceProvider.trim());
    const mediaMeta = (note.media || []).map((m) => ({
      id: m.id, x: m.x, y: m.y, width: m.width, height: m.height, zIndex: m.zIndex || 1,
      name: m.name || '', mimeType: m.mimeType || 'image/png', driveFileId: m.driveFileId || '',
      ...(m.behind ? { behind: true } : {}),
      ...(m.locked ? { locked: true } : {})
    }));
    const attMeta = (note.attachments || []).map((a) => ({
      id: a.id, name: a.name || '', mimeType: a.mimeType || 'application/octet-stream', size: a.size || 0, driveFileId: a.driveFileId || '',
      ...(a.inline ? { inline: true } : {})
    }));
    // Group membership syncs (group definitions + icons live in Settings!A5:B5 groups_json); tags sync too.
    const rawContent = isExternal ? '' : (note.content || '');
    const contentCell = (!isExternal && rawContent.length > CONTENT_CELL_MAX && note.contentDriveId)
      ? (OVERFLOW_PREFIX + note.contentDriveId)
      : rawContent.slice(0, 49900);
    return [
      note.id || '', note.title || '', contentCell,
      'Personal',
      note.bgStyle || '', note.fontFamily || '', note.fontColor || '', note.fontSize != null ? String(note.fontSize) : '',
      note.pinned ? 'true' : 'false', note.sourceProvider || '', note.sourceExternalId || '',
      note.createdAt || '', note.updatedAt || '', note.deleted ? 'true' : 'false',
      JSON.stringify(note.tags || []),
      isExternal ? '[]' : JSON.stringify(mediaMeta),
      note.archived ? 'true' : 'false',
      (note.groupId && note.groupId !== global.BN_STORAGE.LOCAL_GROUP_ID) ? note.groupId : global.BN_STORAGE.PERSONAL_GROUP_ID,
      isExternal ? '[]' : JSON.stringify(attMeta),
      note.icon || '',
      richCell(note, isExternal),
      metaCell(note),
      versionsCell(note, isExternal),
      customBgCell(note, isExternal)
    ];
  }

  // Look of a note as read from a sheet: only values the app itself writes (they end up in style attributes)
  const okFont = (v) => (/^[\w\s,'".-]{1,200}$/.test(v || '') ? v : null);
  const okColor = (v) => (/^(auto|#[0-9a-f]{3,8})$/i.test(v || '') ? v : null);
  const okBg = (v) => (/^[\w#:.-]{1,60}$/.test(v || '') ? v : null);
  const okSize = (v) => { const n = Number(v); return v && isFinite(n) && n > 0 && n <= 200 ? n : null; };
  const okFiles = (list) => (Array.isArray(list) ? list : []).filter((m) => m && typeof m === 'object')
    .map((m) => (m.dataUrl && !global.BN_STORAGE.dataUrlOrEmpty(m.dataUrl) ? Object.assign({}, m, { dataUrl: '' }) : m));

  function deserializeRowToNote(row) {
    let tags = [], media = [], attachments = [];
    try { if (row[14]) tags = JSON.parse(row[14]); } catch (_) {}
    try { if (row[15]) media = JSON.parse(row[15]); } catch (_) {}
    try { if (row[18]) attachments = JSON.parse(row[18]); } catch (_) {}
    const rich = parseRichCell(row[20], row[0] || '');
    // No (matching) meta cell -> color undefined, so the merge keeps this device's color
    // (syncNow turns an empty cell into "no color" when the sheet has the 3.5.5 meta_json header).
    const meta = parseMetaCell(row[21], row[0] || '');
    const cbg = parseCustomBgCell(row[23], row[0] || '');
    return {
      id: row[0] || global.BN_STORAGE.uid(), title: row[1] || '', content: row[2] || '', folder: 'Personal',
      bgStyle: okBg(row[4]), customBgDataUrl: null, customBgOpacity: cbg.customBgOpacity, customBgDriveId: cbg.customBgDriveId, customBgMime: cbg.customBgMime, customBgSheetKey: cbg.customBgSheetKey,
      fontFamily: okFont(row[5]), fontColor: okColor(row[6]), fontSize: okSize(row[7]),
      pinned: row[8] === 'true', sourceProvider: row[9] || '', sourceExternalId: row[10] || '',
      createdAt: row[11] || '', updatedAt: row[12] || '', deleted: row[13] === 'true',
      icon: row[19] || '',
      richHtml: rich.richHtml, richFor: rich.richFor,
      color: meta.color,
      protectDelete: meta.protectDelete, protectEdit: meta.protectEdit, ...(meta.protectAt ? { protectAt: meta.protectAt } : {}),
      encoding: meta.encoding,
      lineRuleStyle: meta.lineRuleStyle, showLineNumbers: meta.showLineNumbers, wordWrap: meta.wordWrap, ...(meta.cmdOpacity != null ? { cmdOpacity: meta.cmdOpacity } : {}), ...(meta.type || {}),
      grid: meta.grid !== undefined ? meta.grid : null,
      gridDriveId: meta.gridDriveId || '',
      order: meta.order, orderAt: meta.orderAt,
      versions: global.BN_STORAGE.cleanVersions ? global.BN_STORAGE.cleanVersions(parseVersionsCell(row[22], row[0] || '')) : [],
      tags: Array.isArray(tags) ? tags : [],
      media: okFiles(media),
      attachments: okFiles(attachments),
      reminders: [],
      archived: row[16] === 'true',
      groupId: String(row[17] || '').trim() || global.BN_STORAGE.PERSONAL_GROUP_ID,
      isLocalOnly: false, localFilePath: '', fileExt: '', isSessionEphemeral: false
    };
  }

  function syncNow(opts) {
    if (syncInFlightPromise) return syncInFlightPromise;
    syncInFlightPromise = runSyncNow(opts).finally(() => { syncInFlightPromise = null; });
    return syncInFlightPromise;
  }

  async function runSyncNow(opts) {
    const o = opts || {};
    const epoch = syncEpoch;
    const state = global.BN_STORAGE.getState();
    if (state.mode !== 'sync') return { skipped: true, updatedNoteIds: [] };
    if (!state.google.accessToken) throw new Error('Google account not connected.');
    const syncStartDirtySeq = localDirtySeq;

    const pendingDeleteSet = new Set(state.pendingRemoteDeletes || []);
    // A note moved to Local here leaves a mark like a deleted one, so the other devices can tell "taken out of the
    // cloud on purpose" from "its row was overwritten by a device that synced at the same moment"
    pendingDeleteSet.forEach((id) => {
      const n = state.notes.find((x) => x && x.id === id);
      if (!n || !n.isLocalOnly || !n.updatedAt) return;
      if (!state.deletedNoteTombstones || typeof state.deletedNoteTombstones !== 'object') state.deletedNoteTombstones = {};
      if (!state.deletedNoteTombstones[id]) state.deletedNoteTombstones[id] = n.updatedAt;
    });
    let checkedModifiedTime = '';

    // Drive-safe background poll: 1 lightweight metadata call when no local edits/deletes are pending
    if (o.background && !o.force && !hasLocalUnsyncedChanges && state.google.spreadsheetId && pendingDeleteSet.size === 0) {
      let meta = null;
      try {
        meta = await apiRequest(`${apiHost()}/drive/v3/files/${state.google.spreadsheetId}?fields=modifiedTime,headRevisionId,trashed`);
      } catch (metaErr) {
        if (/\(404\)/.test(String((metaErr && metaErr.message) || metaErr || ''))) {
          clearDriveCache(state, { keepPendingDeletes: true });
          global.BN_STORAGE.persist(true);
        } else {
          throw metaErr;
        }
      }
      if (epoch !== syncEpoch) return { skipped: true, updatedNoteIds: [] };
      if (meta && meta.trashed) {
        clearDriveCache(state, { keepPendingDeletes: true });
        global.BN_STORAGE.persist(true);
      } else if (meta) {
        checkedModifiedTime = (typeof meta.modifiedTime === 'string') ? meta.modifiedTime : '';
        if (checkedModifiedTime && lastKnownRemoteModifiedTime && checkedModifiedTime === lastKnownRemoteModifiedTime) {
          let sharedUpdated = [];
          if (state.notes.some(isSharedNote)) { try { sharedUpdated = (await syncSharedNotes(undefined, '')).updated; } catch (_) {} }
          state.google.lastSyncAt = new Date().toISOString();
          global.BN_STORAGE.persist(false);
          return { ok: true, skippedUnchanged: sharedUpdated.length === 0, updatedNoteIds: sharedUpdated };
        }
      }
    }

    const folderId = await ensureByteNotesFolder();
    const mediaFolderId = await ensureMediaFolder(folderId);
    const attachmentsFolderId = await ensureAttachmentsFolder(folderId);
    const spreadsheetId = await ensureByteNotesSpreadsheet(folderId);

    const welcomeTitle = (global.BN_STORAGE && global.BN_STORAGE.DEFAULT_WELCOME_TITLE) || 'Welcome to Byte Notes';
    const welcomeContent = (global.BN_STORAGE && global.BN_STORAGE.DEFAULT_WELCOME_CONTENT) || (
      'A calm, keyboard-first writing canvas.\n\n' +
      'Tips:\n' +
      '- Press Enter for a smooth spring newline glide.\n' +
      '- Type / anywhere for code blocks, headings, or to-dos.\n' +
      '- Drag the sidebar edge narrow to switch into compact vertical Tabs.\n' +
      '- Right-click any note or group for quick actions, nesting, Archive, and Send.\n' +
      '- Drop or paste photos directly onto the canvas to position them freely.'
    );

    const hasNoExtras = (n) => (
      !n.sourceProvider &&
      (!Array.isArray(n.media) || n.media.length === 0) &&
      (!Array.isArray(n.attachments) || n.attachments.length === 0) &&
      (!Array.isArray(n.tags) || n.tags.length === 0) &&
      !n.grid
    );
    const isUnmodifiedDefaultWelcome = (n) => !!(
      n && !n.isLocalOnly && hasNoExtras(n) &&
      ((n.title === welcomeTitle && n.content === welcomeContent) || (global.BN_STORAGE.isWelcomeText && global.BN_STORAGE.isWelcomeText(n.title, n.content)))
    );
    const isUntouchedStartupNote = (n) => !!(
      n && !n.isLocalOnly && hasNoExtras(n) && (
        n.isDefaultWelcome === true ||
        isUnmodifiedDefaultWelcome(n) ||
        (!n.deleted && !n.archived && !String(n.title || '').trim() && !String(n.content || '').trim())
      )
    );
    const dedupeNotesById = (arr) => {
      const map = new Map();
      for (const n of (arr || [])) {
        if (!n || !n.id) continue;
        const prev = map.get(n.id);
        if (!prev) {
          map.set(n.id, n);
        } else {
          const prevTs = Date.parse(prev.updatedAt || 0) || 0;
          const nextTs = Date.parse(n.updatedAt || 0) || 0;
          if (nextTs > prevTs || (nextTs === prevTs && n.deleted && !prev.deleted)) {
            map.set(n.id, n);
          }
        }
      }
      return Array.from(map.values());
    };

    // Deduplicate local state.notes by id before merge
    state.notes = dedupeNotesById(state.notes);

    // 1. Pull remote rows from Notes!A1:X (deduplicating duplicate sheet rows by id)
    let remote;
    try {
      remote = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:X`);
    } catch (readErr) {
      const readMsg = String((readErr && readErr.message) || readErr || '');
      if (!o._recoveredCache && /\(404\)/.test(readMsg)) {
        clearDriveCache(state, { keepPendingDeletes: true });
        global.BN_STORAGE.persist(true);
        return runSyncNow(Object.assign({}, o, { _recoveredCache: true, force: true }));
      }
      if (!o._ensuredTabs && (/\(400\)/.test(readMsg) || /Unable to parse range/i.test(readMsg))) {
        await ensureRequiredTabs(spreadsheetId);
        return runSyncNow(Object.assign({}, o, { _ensuredTabs: true, force: true }));
      }
      throw readErr;
    }
    if (epoch !== syncEpoch) return { skipped: true, updatedNoteIds: [] };
    const remoteDataRowCount = (remote.values || []).slice(1).filter((r) => r && String(r[0] || '').trim()).length;
    if (remoteDataRowCount === 0 && !o._checkedAlternate) {
      const alt = await findPopulatedAlternateWorkspace(spreadsheetId);
      if (alt && alt.folderId && alt.spreadsheetId && alt.spreadsheetId !== spreadsheetId) {
        clearDriveCache(state, { keepPendingDeletes: true });
        state.google.folderId = alt.folderId;
        state.google.spreadsheetId = alt.spreadsheetId;
        state.google.joinPending = true;
        global.BN_STORAGE.persist(true);
        return runSyncNow(Object.assign({}, o, { _checkedAlternate: true, force: true }));
      }
    }
    const remoteMap = new Map();
    const metaHeader = !!((remote.values || [])[0] && remote.values[0][21] === 'meta_json');
    (remote.values || []).slice(1).forEach((r) => {
      if (r && r[0] && !pendingDeleteSet.has(r[0])) {
        const parsed = deserializeRowToNote(r);
        if (metaHeader && parsed.color === undefined && !r[21]) { parsed.color = ''; parsed.protectDelete = false; parsed.protectEdit = false; parsed.lineRuleStyle = null; parsed.showLineNumbers = null; parsed.wordWrap = null; }
        const existing = remoteMap.get(parsed.id);
        if (!existing) {
          remoteMap.set(parsed.id, parsed);
        } else {
          const prevTs = Date.parse(existing.updatedAt || 0) || 0;
          const nextTs = Date.parse(parsed.updatedAt || 0) || 0;
          // A phone adds a second calendar row when a notification is removed while the app is closed
          if (parsed.id === global.BN_STORAGE.CALENDAR_NOTE_ID && !parsed.deleted && !existing.deleted) {
            const both = global.BN_STORAGE.mergeCalendarContent(existing.content, parsed.content);
            const win = nextTs > prevTs ? parsed : existing;
            win.content = both;
            remoteMap.set(parsed.id, win);
          } else if (nextTs > prevTs || (nextTs === prevTs && parsed.deleted && !existing.deleted)) {
            remoteMap.set(parsed.id, parsed);
          }
        }
      }
    });

    // The cloud as read now: the common state for the next merge when this round has to start over (see step 4)
    const seenStamps = {}, seenBases = {}, seenRich = {};
    remoteMap.forEach((n, id) => {
      seenStamps[id] = n.updatedAt || '';
      if (!textMergeable(n)) return;
      seenBases[id] = n.content || '';
      const h = validHtml(n); if (h) seenRich[id] = h;
    });
    // Rows / groups this device wrote in its last syncs, until they are seen in the cloud again
    const pushBox = state.google.recentPushes;
    const recent = (pushBox && pushBox.sheet === spreadsheetId && pushBox.ids && typeof pushBox.ids === 'object') ? Object.assign({}, pushBox.ids) : {};
    const recentGroups = (pushBox && pushBox.sheet === spreadsheetId && pushBox.groups && typeof pushBox.groups === 'object') ? Object.assign({}, pushBox.groups) : {};
    Object.keys(recent).forEach((id) => { if (remoteMap.has(id) && Date.now() - (Number(recent[id].at) || 0) > PUSH_SETTLE_MS) delete recent[id]; });

    // 3.6.3: first sync after this device was used without sync (a new sign-in, another account, or sync
    // turned back on). A blank note made here (the empty starter note, also when it only carries the automatic
    // #Local / #GoogleDrive tag) is not brought into an account that already has notes, and filled notes the
    // desktop app made #Local by default while sync was off are added to the account instead of staying behind.
    const joinStamps = state.google.syncedNoteStamps;
    const joiningAccount = !!state.google.joinPending || !(joinStamps && joinStamps.sheet === spreadsheetId);
    if (joiningAccount) {
      const calId0 = global.BN_STORAGE.CALENDAR_NOTE_ID;
      const autoTag = (x) => /^(local|googledrive)$/i.test(String(x));
      const plainNote = (n) => !!(n && !n.deleted && !n.isCompare && n.id !== calId0 && !isSharedNote(n) &&
        !n.localFilePath && !n.fileExt && !n.sourceProvider && !n.isSessionEphemeral);
      const richEmpty = (h) => !/<img|<video|<iframe/i.test(String(h || '')) &&
        !String(h || '').replace(/<[^>]*>|&nbsp;|&#160;|\s/gi, '');
      const isBlankNote = (n) => plainNote(n) && !n.archived && !n.pinned &&
        !String(n.title || '').trim() && !String(n.content || '').trim() && richEmpty(n.richHtml) &&
        (!Array.isArray(n.media) || !n.media.length) && (!Array.isArray(n.attachments) || !n.attachments.length) &&
        !n.grid && (n.tags || []).every(autoTag);
      const remoteHasNotes = Array.from(remoteMap.values()).some((r) => !r.deleted && r.id !== calId0);
      if (remoteHasNotes) state.notes = state.notes.filter((n) => remoteMap.has(n.id) || n.id === state.activeNoteId || !isBlankNote(n));
      const desktopLocalDefault = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop) &&
        !(state.settings && state.settings.desktopNewNoteTag === 'sync');
      if (desktopLocalDefault) {
        const since = Date.parse(state.google.lastSyncAt || state.google.signedOutAt || 0) || 0;
        const skipOldLocal = !!(state.google.hasSignedInBefore && !since);
        if (!skipOldLocal) state.notes.forEach((n) => {
          if (!plainNote(n) || !n.isLocalOnly || remoteMap.has(n.id) || isBlankNote(n)) return;
          if (!(n.tags || []).some((x) => /^local$/i.test(String(x)))) return;
          if ((Date.parse(n.createdAt || 0) || 0) < since) return; // made while sync was on: kept #Local on purpose
          n.isLocalOnly = false;
          n.tags = (n.tags || []).filter((x) => !autoTag(x)).concat(['GoogleDrive']);
          pendingDeleteSet.delete(n.id);
          state.pendingRemoteDeletes = (state.pendingRemoteDeletes || []).filter((x) => x !== n.id);
        });
      }
    }

    // Drop untouched startup starter notes not present remotely when remote already has notes.
    // Never the note that is open, and never a blank note made after the last sync (a "New note" the user is
    // about to write into): dropping it made the open editor fall through to another note and overwrite it.
    if (remoteMap.size > 0) {
      const lastSyncTs = Date.parse(state.google.lastSyncAt || 0) || 0;
      const keepFresh = (n) => n.id === state.activeNoteId || (lastSyncTs && (Date.parse(n.createdAt || 0) || 0) >= lastSyncTs - 60000);
      state.notes = state.notes.filter((n) => remoteMap.has(n.id) || keepFresh(n) || !isUntouchedStartupNote(n));
    }

    const localMap = new Map();
    state.notes.forEach((n) => localMap.set(n.id, n));

    const tsOf = (n) => Date.parse((n && n.updatedAt) || 0) || 0;
    const isLocalNote = (n) => !!(n && (n.isLocalOnly || n.localFilePath || (Array.isArray(n.tags) && n.tags.includes('Local'))));
    // What this device last saw/wrote in the cloud sheet (id -> updatedAt), used to tell
    // "another device removed this note from the cloud" apart from "this device has a new note to upload".
    const stampsBox = state.google.syncedNoteStamps;
    const syncedStamps = (stampsBox && stampsBox.sheet === spreadsheetId && stampsBox.ids && typeof stampsBox.ids === 'object') ? stampsBox.ids : {};

    // 1b. Settings tab (settings, shared registry, groups, deleted note tombstones).
    let remoteSettingsJson = '', remoteUpdatedAt = '', sharedRegistryRaw = '', groupsRaw = null, deletedNotesRaw = '', settingsReadOk = false, compareRows = [];
    const readSettingsTab = async () => {
      const remoteSettingsRes = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:E200`);
      settingsReadOk = true;
      compareRows = (remoteSettingsRes.values || []).filter((r) => r && r[0] === 'compare');
      (remoteSettingsRes.values || []).forEach((r) => {
        if (r && r[0] === 'settings_json' && r[1]) remoteSettingsJson = r[1];
        if (r && r[0] === 'updated_at' && r[1]) remoteUpdatedAt = r[1];
        if (r && r[0] === 'shared_notes_json' && r[1]) sharedRegistryRaw = r[1];
        if (r && r[0] === 'groups_json' && r[1]) groupsRaw = r[1];
        if (r && r[2] === 'deleted_notes_json' && r[3]) deletedNotesRaw = r[3];
      });
    };
    try {
      await readSettingsTab();
    } catch (setErr) {
      const setMsg = String((setErr && setErr.message) || setErr || '');
      if (/\(400\)/.test(setMsg) || /Unable to parse range/i.test(setMsg)) {
        try { await ensureRequiredTabs(spreadsheetId); await readSettingsTab(); } catch (_) {}
      }
    }
    if (epoch !== syncEpoch) return { skipped: true, updatedNoteIds: [] };

    // Merge permanently-deleted note tombstones across devices so an older backup never resurrects deleted notes
    const mergedNoteTombstones = {};
    let remoteNoteTombstones = {};
    if (deletedNotesRaw) {
      try {
        const parsedT = JSON.parse(deletedNotesRaw);
        if (parsedT && typeof parsedT === 'object' && !Array.isArray(parsedT)) remoteNoteTombstones = parsedT;
      } catch (_) {}
    }
    const localNoteTombstones = (state.deletedNoteTombstones && typeof state.deletedNoteTombstones === 'object' && !Array.isArray(state.deletedNoteTombstones)) ? state.deletedNoteTombstones : {};
    new Set([...Object.keys(localNoteTombstones), ...Object.keys(remoteNoteTombstones)]).forEach((id) => {
      const lt = timeOr0(localNoteTombstones[id]);
      const rt = timeOr0(remoteNoteTombstones[id]);
      if (lt || rt) mergedNoteTombstones[id] = lt >= rt ? localNoteTombstones[id] : remoteNoteTombstones[id];
    });
    for (const [id, rNote] of Array.from(remoteMap.entries())) {
      const tombTs = timeOr0(mergedNoteTombstones[id]);
      if (!tombTs) continue;
      if (tsOf(rNote) > tombTs) delete mergedNoteTombstones[id];
      else { pendingDeleteSet.add(id); remoteMap.delete(id); }
    }

    // 1c. Pre-process shared-note removals/detaches before Step 2/4:
    //     - removed: true (permanently deleted elsewhere) -> drop locally without ever converting to #GoogleDrive
    //     - detached: true (moved back to personal Drive sheet elsewhere) -> detach locally only when present in remoteMap
    if (settingsReadOk && sharedRegistryRaw) {
      try {
        const reg = JSON.parse(sharedRegistryRaw);
        if (Array.isArray(reg)) {
          for (const e of reg) {
            if (!e || !e.detached || !e.sheetId) continue;
            const localShared = state.notes.find((n) => isSharedNote(n) && n.share.sheetId === e.sheetId);
            if (localShared) {
              const eTs = Date.parse(e.at || 0) || 0;
              const sTs = Date.parse((localShared.share && localShared.share.since) || 0) || 0;
              if (eTs < sTs) continue;
              if (e.removed) {
                state.notes = state.notes.filter((x) => x.id !== localShared.id);
                localMap.delete(localShared.id);
                if (state.activeNoteId === localShared.id) state.activeNoteId = null;
              } else if (remoteMap.has(localShared.id)) {
                detachSharedNote(localShared.id, e.at);
              }
            }
          }
        }
      } catch (_) {}
    }
    let gres = null;
    if (settingsReadOk) { try { gres = mergeGroups(state, groupsRaw, spreadsheetId, recentGroups); } catch (_) { gres = null; } }
    const knownGroupIds = new Set((state.groups || []).map((g) => g.id));

    // Propagate "Clear Previous Versions" watermark before merging notes so cleared cloud versions never resurrect
    try {
      let remoteClearedAt = '';
      if (remoteSettingsJson) {
        const rSet = JSON.parse(remoteSettingsJson);
        if (rSet && typeof rSet.versionsClearedAt === 'string') remoteClearedAt = rSet.versionsClearedAt;
      }
      const localClearedAt = (state.settings && typeof state.settings.versionsClearedAt === 'string') ? state.settings.versionsClearedAt : '';
      const rCut = Date.parse(remoteClearedAt || 0) || 0;
      const lCut = Date.parse(localClearedAt || 0) || 0;
      const effectiveCut = Math.max(rCut, lCut);
      if (rCut > lCut) state.settings.versionsClearedAt = remoteClearedAt;
      if (effectiveCut > 0 && global.BN_STORAGE.pruneSyncedVersionsBefore) {
        global.BN_STORAGE.pruneSyncedVersionsBefore(new Date(effectiveCut).toISOString());
      }
    } catch (_) {}

    // 2a. A note that is Local on this device but still/again in the cloud:
    //     cloud copy newer -> it was moved back to a sync service elsewhere, so adopt it here too;
    //     local copy newer -> the cloud row is a stale re-upload, remove it from the sheet again.
    for (const [id, rNote] of Array.from(remoteMap.entries())) {
      const lNote = localMap.get(id);
      if (!lNote || lNote.isCompare || isSharedNote(lNote) || !isLocalNote(lNote)) continue;
      if (!lNote.localFilePath && tsOf(rNote) > tsOf(lNote)) {
        lNote.isLocalOnly = false;
        lNote.tags = (lNote.tags || []).filter((x) => x !== 'Local');
      } else {
        pendingDeleteSet.add(id);
        remoteMap.delete(id);
      }
    }

    // 2-cal. The calendar note: when both sides changed it, merge per reminder instead of last-writer-wins
    const updatedNoteIdsPre = [];
    const CAL_ID = global.BN_STORAGE.CALENDAR_NOTE_ID;
    const rCal = remoteMap.get(CAL_ID), lCal = localMap.get(CAL_ID);
    if (rCal && lCal && !isLocalNote(lCal) && (rCal.content || '') !== (lCal.content || '')) {
      const mergedCal = global.BN_STORAGE.mergeCalendarContent(lCal.content, rCal.content);
      lCal.content = mergedCal; lCal.deleted = false; rCal.deleted = false;
      lCal.updatedAt = mergedCal === (rCal.content || '') ? rCal.updatedAt
        : new Date(Math.max(Date.now(), tsOf(rCal) + 1, tsOf(lCal) + 1)).toISOString();
      rCal.content = mergedCal; rCal.updatedAt = lCal.updatedAt;
      if (!updatedNoteIdsPre.includes(CAL_ID)) updatedNoteIdsPre.push(CAL_ID);
    }

    // 2. Merge remote notes (skipping any note moved to Local via pendingRemoteDeletes)
    //    Version history: both sides' versions are merged; the copy that loses (this device's text replaced by a
    //    newer cloud text, or a cloud text changed on another device that this device's newer edit replaces)
    //    is kept as a version, so nothing a sync overwrites is lost.
    const S_ = global.BN_STORAGE;
    const sameText = (a, b) => (a.title || '') === (b.title || '') && (a.content || '') === (b.content || '');
    const updatedNoteIds = updatedNoteIdsPre;
    const basesBox = state.google.syncedNoteBases;
    const syncedBases = (basesBox && basesBox.sheet === spreadsheetId && basesBox.ids && typeof basesBox.ids === 'object') ? basesBox.ids : {};
    const richBox = state.google.syncedNoteRich;
    const syncedRich = (richBox && richBox.sheet === spreadsheetId && richBox.ids && typeof richBox.ids === 'object') ? richBox.ids : null;
    const adoptedOrMergedRemote = new Set();
    for (const [id, rNote] of remoteMap.entries()) {
      const lNote = localMap.get(id);
      // Everything that waits for the network comes first: the user can type meanwhile, and the decisions below
      // must see that text (taken before the wait, they put an older text over it)
      // A cached copy whose photo / file / overflow bytes were left out gets them again from Drive
      if (lNote && !isLocalNote(lNote) && (
        [].concat(lNote.media || [], lNote.attachments || []).some((x) => x && x.driveFileId && !x.dataUrl && !x.driveMissing) ||
        (typeof lNote.content === 'string' && lNote.content.startsWith(OVERFLOW_PREFIX)) ||
        (lNote.gridDriveId && !lNote.grid)
      )) {
        await downloadMissingMedia(lNote);
      }
      if (lNote && !isLocalNote(lNote) && tsOf(rNote) !== tsOf(lNote)) {
        const have = new Map([].concat(lNote.media || [], lNote.attachments || []).filter((x) => x && x.id && x.dataUrl).map((x) => [x.id, x.dataUrl]));
        [].concat(rNote.media || [], rNote.attachments || []).forEach((x) => { if (x && !x.dataUrl && have.has(x.id)) x.dataUrl = have.get(x.id); });
        if (rNote.customBgDriveId && rNote.customBgDriveId === lNote.customBgDriveId && lNote.customBgDataUrl) rNote.customBgDataUrl = lNote.customBgDataUrl;
        if (rNote.gridDriveId && rNote.gridDriveId === lNote.gridDriveId && lNote.grid) rNote.grid = lNote.grid;
        await downloadMissingMedia(rNote);
      }
      // Both devices changed the text since their last common sync (e.g. one of them offline): merge the lines
      // instead of letting the newer copy overwrite the other one's additions.
      // Only merge when BOTH copies are strictly newer than the last synced base; an older stale remote row
      // (e.g. written by a concurrent full-table PUT from another device) is an ancestor of the base, not a
      // newer branch, so 3-way merging it against a newer base would resurrect lines that were deleted.
      let merged = null;
      const baseTs = Date.parse(syncedStamps[id] || 0) || 0;
      if (lNote && !isLocalNote(lNote) && id !== CAL_ID && baseTs > 0 && typeof syncedBases[id] === 'string' &&
        tsOf(lNote) > baseTs && tsOf(rNote) > baseTs &&
        textMergeable(lNote) && textMergeable(rNote)) {
        merged = mergeCopies(syncedBases[id], syncedRich ? (syncedRich[id] || '') : undefined, lNote, rNote);
      }
      if (merged && recent[id] && lacksLines({ content: merged.text }, lNote) && S_.addNoteVersion) S_.addNoteVersion(lNote, S_.snapshotOfNote(lNote), true);
      let needBytes = false;
      // Written on two devices in the same millisecond: every device picks the same copy (the other one is kept as a
      // version), otherwise each would keep its own text for good
      const tie = !!(lNote && !merged && !isLocalNote(lNote) && tsOf(rNote) === tsOf(lNote) && !!rNote.deleted === !!lNote.deleted &&
        textMergeable(lNote) && textMergeable(rNote) && lNote.content.length <= CONTENT_CELL_MAX && !sameText(lNote, rNote));
      const tieRemote = tie && ((rNote.title || '') + '\n' + (rNote.content || '')) > ((lNote.title || '') + '\n' + (lNote.content || ''));
      if (tie && S_.addNoteVersion) S_.addNoteVersion(lNote, S_.snapshotOfNote(tieRemote ? lNote : rNote), true);
      if (lNote && !isLocalNote(lNote) && S_.mergeNoteVersions) {
        S_.mergeNoteVersions(lNote, rNote.versions);
        const rTs = tsOf(rNote), lTs = tsOf(lNote);
        if (!sameText(lNote, rNote) && !rNote.sourceProvider && !lNote.sourceProvider) {
          // (only when this device changed the note since its last sync: an unchanged copy is a state the
          //  other device already had, and that device keeps its own versions)
          //  A text this device sent moments ago and the newer copy lacks is kept too: both wrote at the same time.
          if (rTs > lTs && (syncedStamps[id] !== (lNote.updatedAt || '') || (recent[id] && lacksLines(rNote, lNote)))) S_.addNoteVersion(lNote, S_.snapshotOfNote(lNote), true);
          else if (lTs > rTs && syncedStamps[id] && syncedStamps[id] !== (rNote.updatedAt || '')) S_.addNoteVersion(lNote, S_.snapshotOfNote(rNote), true);
        }
      }
      if (!lNote) {
        if (S_.mergeNoteVersions) S_.mergeNoteVersions(rNote, []);
        await downloadMissingMedia(rNote);
        if (typeof rNote.order !== 'number') {
          // No synced position yet: show it on top of its group, like a note created here
          const inGroup = state.notes.filter((n) => !n.deleted && n.groupId === rNote.groupId && typeof n.order === 'number');
          rNote.order = inGroup.length ? Math.min(...inGroup.map((n) => n.order)) - 1 : 0;
          delete rNote.orderAt;
        }
        state.notes.push(rNote);
        localMap.set(id, rNote);
        adoptedOrMergedRemote.add(id);
        updatedNoteIds.push(id);
      } else if (!isLocalNote(lNote) && (
        (Date.parse(rNote.updatedAt || 0) || 0) > (Date.parse(lNote.updatedAt || 0) || 0) ||
        ((Date.parse(rNote.updatedAt || 0) || 0) === (Date.parse(lNote.updatedAt || 0) || 0) && rNote.deleted && !lNote.deleted) || tieRemote
      )) {
        adoptedOrMergedRemote.add(id);
        const isExternal = !!(rNote.sourceProvider || lNote.sourceProvider);
        const wasSameText = sameText(lNote, rNote);
        updatedNoteIds.push(id);
        lNote.title = rNote.title;
        if (!isExternal) {
          lNote.content = rNote.content;
          lNote.contentDriveId = rNote.contentDriveId || '';
          lNote.richHtml = rNote.richHtml || null;
          lNote.richFor = rNote.richFor || '';
          lNote.grid = rNote.grid !== undefined ? rNote.grid : null;
          lNote.gridDriveId = rNote.gridDriveId || '';
        }
        lNote.bgStyle = rNote.bgStyle; lNote.fontFamily = rNote.fontFamily;
        lNote.fontColor = rNote.fontColor; lNote.fontSize = rNote.fontSize;
        if ((rNote.customBgDriveId || '') !== (lNote.customBgDriveId || '')) {
          lNote.customBgDriveId = rNote.customBgDriveId || '';
          lNote.customBgMime = rNote.customBgMime || '';
          lNote.customBgDataUrl = rNote.customBgDataUrl || null;
        }
        lNote.customBgOpacity = rNote.customBgOpacity != null ? rNote.customBgOpacity : null;
        lNote.pinned = rNote.pinned; lNote.archived = rNote.archived;
        lNote.icon = rNote.icon || '';
        if (rNote.color !== undefined) lNote.color = rNote.color || '';
        mergeProtections(lNote, rNote, wasSameText);
        if (rNote.encoding !== undefined) lNote.encoding = rNote.encoding || '';
        if (rNote.lineRuleStyle !== undefined) { lNote.lineRuleStyle = rNote.lineRuleStyle; lNote.showLineNumbers = rNote.showLineNumbers; lNote.wordWrap = rNote.wordWrap; if (rNote.cmdOpacity != null) lNote.cmdOpacity = rNote.cmdOpacity; else delete lNote.cmdOpacity; global.BN_STORAGE.takeTypeFields(lNote, rNote); }
        lNote.tags = rNote.tags;
        if (rNote.groupId) lNote.groupId = rNote.groupId;
        const prevDataById = new Map((lNote.media || []).map((x) => [x.id, x.dataUrl]));
        lNote.media = (rNote.media || []).map((m) => Object.assign({}, m, { dataUrl: m.dataUrl || prevDataById.get(m.id) || '' }));
        const prevAttById = new Map((lNote.attachments || []).map((x) => [x.id, x.dataUrl]));
        lNote.attachments = (rNote.attachments || []).map((a) => Object.assign({}, a, { dataUrl: a.dataUrl || prevAttById.get(a.id) || '' }));
        needBytes = true;
        lNote.sourceProvider = rNote.sourceProvider || lNote.sourceProvider;
        lNote.sourceExternalId = rNote.sourceExternalId || lNote.sourceExternalId;
        if (!lNote.createdAt && rNote.createdAt) lNote.createdAt = rNote.createdAt;
        lNote.updatedAt = rNote.updatedAt; lNote.deleted = rNote.deleted;
        lNote.isDefaultWelcome = false;
        if (S_.mergeNoteVersions) S_.mergeNoteVersions(lNote, []); // locked elsewhere -> readable versions go
      } else if (!isLocalNote(lNote) && tsOf(rNote) === tsOf(lNote)) {
        adoptedOrMergedRemote.add(id);
        // Equal timestamp: converge groupId and adopt any remote media/attachments missing locally
        // (heals notes uploaded by older versions that mutated media/attachments without bumping updatedAt).
        if (rNote.groupId && rNote.groupId !== lNote.groupId &&
          knownGroupIds.has(rNote.groupId) && (!knownGroupIds.has(lNote.groupId) || lNote.groupId === PERSONAL_GID() ||
          (rNote.groupId !== PERSONAL_GID() && rNote.groupId > lNote.groupId))) {
          lNote.groupId = rNote.groupId;
        }
        const isExternal = !!(rNote.sourceProvider || lNote.sourceProvider);
        if (!isExternal) {
          let mediaOrAttAdded = false;
          const localMediaIds = new Set((lNote.media || []).map((m) => m && m.id).filter(Boolean));
          for (const rm of (rNote.media || [])) {
            if (!rm || !rm.id) continue;
            if (!localMediaIds.has(rm.id)) {
              if (!Array.isArray(lNote.media)) lNote.media = [];
              lNote.media.push(Object.assign({}, rm, { dataUrl: rm.dataUrl || '' }));
              localMediaIds.add(rm.id);
              mediaOrAttAdded = true;
            } else if (rm.driveFileId) {
              const lm = (lNote.media || []).find((x) => x && x.id === rm.id);
              if (lm && !lm.driveFileId) { lm.driveFileId = rm.driveFileId; mediaOrAttAdded = true; }
            }
          }
          const localAttIds = new Set((lNote.attachments || []).map((a) => a && a.id).filter(Boolean));
          for (const ra of (rNote.attachments || [])) {
            if (!ra || !ra.id) continue;
            if (!localAttIds.has(ra.id)) {
              if (!Array.isArray(lNote.attachments)) lNote.attachments = [];
              lNote.attachments.push(Object.assign({}, ra, { dataUrl: ra.dataUrl || '' }));
              localAttIds.add(ra.id);
              mediaOrAttAdded = true;
            } else if (ra.driveFileId) {
              const la = (lNote.attachments || []).find((x) => x && x.id === ra.id);
              if (la && !la.driveFileId) { la.driveFileId = ra.driveFileId; mediaOrAttAdded = true; }
            }
          }
          if (rNote.customBgDriveId && (!lNote.customBgDriveId || !lNote.customBgDataUrl)) {
            lNote.customBgDriveId = rNote.customBgDriveId;
            if (rNote.customBgMime) lNote.customBgMime = rNote.customBgMime;
            if (rNote.customBgOpacity != null) lNote.customBgOpacity = rNote.customBgOpacity;
            mediaOrAttAdded = true;
          }
          if (mediaOrAttAdded) {
            needBytes = true;
            if (!updatedNoteIds.includes(id)) updatedNoteIds.push(id);
          }
        }
      }
      if (merged && lNote && !lNote.deleted) {
        adoptedOrMergedRemote.add(id);
        applyMerged(lNote, merged, Math.max(Date.now(), tsOf(rNote) + 1, tsOf(lNote) + 1));
        if (!updatedNoteIds.includes(id)) updatedNoteIds.push(id);
      }
      if (needBytes) await downloadMissingMedia(lNote);
    }

    // 2-order. Position inside the group merges on its own clock: the later manual reorder wins
    for (const [id, rNote] of remoteMap.entries()) {
      const lNote = localMap.get(id);
      if (!lNote || lNote === rNote || isLocalNote(lNote) || typeof rNote.order !== 'number' || !rNote.orderAt) continue;
      if (String(rNote.orderAt) > String(lNote.orderAt || '')) { lNote.order = rNote.order; lNote.orderAt = rNote.orderAt; }
    }

    state.notes = dedupeNotesById(state.notes);

    // 2b. Cloud notes that vanished from the sheet since this device's last sync (another device moved them
    //     to Local or deleted them forever) and were not edited here since: drop them instead of re-uploading.
    //     Guard: a sheet without even its header row (read between an older app version's clear+write)
    //     never removes anything.
    const removedNoteIds = [];
    if ((remote.values || []).length >= 1) {
      state.notes = state.notes.filter((n) => {
        if (!n || isLocalNote(n) || n.isCompare || remoteMap.has(n.id) || pendingDeleteSet.has(n.id)) return true;
        const tombTs = timeOr0(mergedNoteTombstones[n.id]);
        if (tombTs > 0) {
          if (tombTs >= tsOf(n) || n._fromBackup) { removedNoteIds.push(n.id); return false; }
          delete mergedNoteTombstones[n.id];
        }
        const stamp = syncedStamps[n.id];
        if (stamp && stamp === (n.updatedAt || '')) {
          // Written by this device moments ago and gone without a delete mark: another device that had read the sheet
          // before wrote its copy over the row. Send it again (a few times at most, then the cloud is believed).
          const p = recent[n.id];
          if (p && (Number(p.c) || 0) < 5) { recent[n.id] = Object.assign({}, p, { c: (Number(p.c) || 0) + 1 }); return true; }
          removedNoteIds.push(n.id); return false;
        }
        return true;
      });
    }
    state.notes.forEach((n) => { if (n) { delete n._fromBackup; delete n._backupExportedAt; } });
    const cleanNoteTombstones = pruneTombstoneMap(mergedNoteTombstones, 500);
    state.deletedNoteTombstones = cleanNoteTombstones;

    // Safely heal cluttered sheets: if multiple active unmodified default Welcome notes exist,
    // soft-delete redundant copies beyond the oldest 1 copy (never touching user-modified notes).
    const activeDefaultWelcomes = state.notes.filter((n) =>
      !n.deleted && !n.archived && !n.isCompare && !pendingDeleteSet.has(n.id) && isUnmodifiedDefaultWelcome(n)
    );
    if (activeDefaultWelcomes.length > 1) {
      activeDefaultWelcomes.sort((a, b) => (Date.parse(a.createdAt || a.updatedAt || 0) || 0) - (Date.parse(b.createdAt || b.updatedAt || 0) || 0));
      for (let i = 1; i < activeDefaultWelcomes.length; i++) {
        activeDefaultWelcomes[i].deleted = true;
        activeDefaultWelcomes[i].updatedAt = global.BN_STORAGE.laterThan(activeDefaultWelcomes[i].updatedAt);
      }
    }

    // 3. Upload missing photo binaries (ByteNotes/Media), attachments (ByteNotes/Attachments),
    //    and custom backgrounds (ByteNotes/Customization)
    const cloudNotes = dedupeNotesById(state.notes.filter((n) => !isLocalNote(n) && !n.isCompare && !pendingDeleteSet.has(n.id)));
    let curMediaFolderId = mediaFolderId;
    let curAttFolderId = attachmentsFolderId;
    let customizationFolderId = '';
    const needCustomFolder = () => customizationFolderId
      ? Promise.resolve(customizationFolderId)
      : ensureCustomizationFolder(folderId).then((cid) => { customizationFolderId = cid; return cid; });
    const uploadWithSubfolderRecovery = async (item, getFid, resetAndEnsure) => {
      try {
        return await uploadMediaItemToDrive(item, await getFid());
      } catch (upErr) {
        if (/\(404\)/.test(String((upErr && upErr.message) || upErr || ''))) {
          const freshId = await resetAndEnsure();
          return await uploadMediaItemToDrive(item, freshId);
        }
        throw upErr;
      }
    };
    const resetMediaSub = async () => { state.google.mediaFolderId = ''; curMediaFolderId = await ensureMediaFolder(folderId); return curMediaFolderId; };
    const resetAttSub = async () => { state.google.attachmentsFolderId = ''; curAttFolderId = await ensureAttachmentsFolder(folderId); return curAttFolderId; };
    const resetCustSub = async () => { state.google.customizationFolderId = ''; customizationFolderId = ''; customizationFolderId = await ensureCustomizationFolder(folderId); return customizationFolderId; };
    for (const n of cloudNotes) {
      if (!n.sourceProvider && Array.isArray(n.media) && n.media.length) {
        for (const m of n.media) {
          if (!m.driveFileId && m.dataUrl) {
            await uploadWithSubfolderRecovery(m, () => curMediaFolderId, resetMediaSub);
          }
        }
      }
      if (!n.sourceProvider && Array.isArray(n.attachments) && n.attachments.length) {
        for (const a of n.attachments) {
          if (!a.driveFileId && a.dataUrl) {
            await uploadWithSubfolderRecovery(a, () => curAttFolderId, resetAttSub);
          }
        }
      }
      if (!n.sourceProvider && !n.deleted && typeof n.content === 'string' && n.content.length > CONTENT_CELL_MAX && !n.contentDriveId) {
        try {
          const fid = await uploadTextOverflowToDrive(n.content, 'note_' + n.id + '.txt', curAttFolderId);
          if (fid) n.contentDriveId = fid;
        } catch (ovErr) {
          if (/\(404\)/.test(String((ovErr && ovErr.message) || ovErr || ''))) {
            const freshAtt = await resetAttSub();
            const fid = await uploadTextOverflowToDrive(n.content, 'note_' + n.id + '.txt', freshAtt);
            if (fid) n.contentDriveId = fid;
          } else { console.warn('Overflow content upload failed for', n.id, ovErr); }
        }
      }
      if (!n.sourceProvider && !n.deleted && n.grid && typeof n.grid === 'object' && Array.isArray(n.grid.sheets) && !n.gridDriveId) {
        const inlineLen = JSON.stringify({ id: n.id || '', g: n.grid }).length;
        if (inlineLen > 45000) {
          try {
            const fid = await uploadTextOverflowToDrive(JSON.stringify(n.grid), 'grid_' + n.id + '.json', curAttFolderId);
            if (fid) n.gridDriveId = fid;
          } catch (gvErr) {
            if (/\(404\)/.test(String((gvErr && gvErr.message) || gvErr || ''))) {
              const freshAtt = await resetAttSub();
              const fid = await uploadTextOverflowToDrive(JSON.stringify(n.grid), 'grid_' + n.id + '.json', freshAtt);
              if (fid) n.gridDriveId = fid;
            } else { console.warn('Overflow grid upload failed for', n.id, gvErr); }
          }
        }
      }
      if (!n.sourceProvider && n.customBgDataUrl && !n.customBgDriveId) {
        const mimeM = /^data:([^;]+);base64,/.exec(n.customBgDataUrl);
        const mime = n.customBgMime || (mimeM ? mimeM[1] : 'image/jpeg');
        const ext = mime.includes('png') ? 'png' : 'jpg';
        const item = { id: 'bg_' + n.id, name: `bg_${n.id}.${ext}`, mimeType: mime, dataUrl: n.customBgDataUrl, driveFileId: '' };
        const fid = await uploadWithSubfolderRecovery(item, needCustomFolder, resetCustSub);
        if (fid) { n.customBgDriveId = fid; n.customBgMime = mime; }
      }
    }
    if (state.settings.globalStyle && state.settings.globalStyle.customBgDataUrl && !state.settings.globalStyle.customBgDriveId) {
      const g = state.settings.globalStyle;
      const mimeM = /^data:([^;]+);base64,/.exec(g.customBgDataUrl);
      const mime = g.customBgMime || (mimeM ? mimeM[1] : 'image/jpeg');
      const ext = mime.includes('png') ? 'png' : 'jpg';
      const item = { id: 'bg_global', name: `bg_global.${ext}`, mimeType: mime, dataUrl: g.customBgDataUrl, driveFileId: '' };
      const fid = await uploadWithSubfolderRecovery(item, needCustomFolder, resetCustSub);
      if (fid) { g.customBgDriveId = fid; g.customBgMime = mime; }
    }

    fixNoteGroups(state, gres && gres.hint);

    // 4. Conditionally write Notes!A1:X ONLY if rows actually changed or pendingRemoteDeletes exist
    const remoteRawRows = remote.values || [];
    // A text / table too big for a cell whose upload failed: the cut text never goes into the sheet. The row stays
    // as it was (a new note waits) and the next sync tries again.
    const notReady = new Set(cloudNotes.filter((n) => !n.sourceProvider && !n.deleted && (
      (typeof n.content === 'string' && n.content.length > CONTENT_CELL_MAX && !n.contentDriveId) ||
      (n.grid && Array.isArray(n.grid.sheets) && !n.gridDriveId && JSON.stringify({ id: n.id || '', g: n.grid }).length > 45000)
    )).map((n) => n.id));
    const values = [NOTES_HEADERS];
    cloudNotes.forEach((n) => {
      if (!notReady.has(n.id)) { values.push(serializeNoteToSheetRow(n)); return; }
      const old = remoteRawRows.slice(1).find((r) => r && r[0] === n.id);
      if (old) values.push(NOTES_HEADERS.map((_, i) => (old[i] == null ? '' : old[i])));
    });
    // What this sync writes, noted down now: text typed while the upload is on its way is not in the cloud yet
    const nextStamps = {}, nextBases = {}, nextRich = {};
    cloudNotes.forEach((n) => {
      if (notReady.has(n.id)) {
        if (syncedStamps[n.id]) nextStamps[n.id] = syncedStamps[n.id];
        if (typeof syncedBases[n.id] === 'string') nextBases[n.id] = syncedBases[n.id];
        if (syncedRich && syncedRich[n.id]) nextRich[n.id] = syncedRich[n.id];
        return;
      }
      nextStamps[n.id] = n.updatedAt || '';
      if (!textMergeable(n)) return;
      nextBases[n.id] = n.content || '';
      const h = validHtml(n); if (h && h.length <= RICH_CELL_MAX) nextRich[n.id] = h;
    });
    // 3b. Permanently-deleted note marks (Settings!C2:D2), written before the rows go: a device that reads in
    //     between finds the reason first, never a row that is missing without one
    let marksWritten = false;
    const writeMarks = async () => {
      if (settingsReadOk) {
        const nextTombRaw = JSON.stringify(cleanNoteTombstones);
        const prevTombRaw = JSON.stringify(pruneTombstoneMap(remoteNoteTombstones, 500));
        if (nextTombRaw !== prevTombRaw && (Object.keys(cleanNoteTombstones).length > 0 || deletedNotesRaw)) {
          try {
            await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/${DELETED_NOTES_ROW}?valueInputOption=RAW`, {
              method: 'PUT', body: { range: DELETED_NOTES_ROW, majorDimension: 'ROWS', values: [['deleted_notes_json', nextTombRaw]] }
            });
            marksWritten = true;
          } catch (_) {}
        }
      }
    };
    let sheetWritten = false;
    if (pendingDeleteSet.size > 0 || !sheetRowsEqual(remoteRawRows, values)) {
      // The write replaces the whole table. Uploads and downloads since the read can take long, so look again right
      // before it: when another device wrote meanwhile, start over from its rows instead of putting ours over them.
      if ((o._again || 0) < 3) {
        const fresh = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:X`);
        if (epoch !== syncEpoch) return { skipped: true, updatedNoteIds: [] };
        if (!sheetRowsEqual(fresh.values || [], remoteRawRows)) {
          // Only advance the 3-way merge base to Pass 1's remote rows for notes that actually adopted
          // or merged Pass 1's remote row; otherwise keep their prior base so Pass 2 never merges
          // against a remote snapshot that local never incorporated.
          const retryStamps = Object.assign({}, syncedStamps);
          const retryBases = Object.assign({}, syncedBases);
          const retryRich = Object.assign({}, syncedRich || {});
          adoptedOrMergedRemote.forEach((id) => {
            if (id in seenStamps) retryStamps[id] = seenStamps[id];
            if (id in seenBases) retryBases[id] = seenBases[id];
            if (id in seenRich) retryRich[id] = seenRich[id];
            else delete retryRich[id];
          });
          state.google.syncedNoteStamps = { sheet: spreadsheetId, ids: retryStamps };
          state.google.syncedNoteBases = { sheet: spreadsheetId, ids: retryBases };
          state.google.syncedNoteRich = { sheet: spreadsheetId, ids: retryRich };
          state.google.recentPushes = { sheet: spreadsheetId, ids: recent, groups: recentGroups };
          const seenGroups = gres ? parseGroupsPayload(groupsRaw) : null;
          if (seenGroups) state.google.groupsBase = { sheet: spreadsheetId, groups: seenGroups.groups };
          const res = await runSyncNow(Object.assign({}, o, { _again: (o._again || 0) + 1, force: true }));
          if (res && !res.skipped) {
            res.updatedNoteIds = Array.from(new Set(updatedNoteIds.concat(res.updatedNoteIds || [])));
            res.removedNoteIds = Array.from(new Set(removedNoteIds.concat(res.removedNoteIds || [])));
            res.groupsChanged = !!(res.groupsChanged || (gres && gres.localChanged));
          }
          return res;
        }
      }
      await writeMarks();
      // Noted before the request: its answer can get lost although the rows arrived
      cloudNotes.forEach((n) => {
        if (notReady.has(n.id) || nextStamps[n.id] === seenStamps[n.id]) return;
        recent[n.id] = { at: Date.now(), c: (recent[n.id] && recent[n.id].c) || 0 };
      });
      state.google.recentPushes = { sheet: spreadsheetId, ids: recent, groups: recentGroups };
      // One atomic overwrite (no clear-then-write): leftover old rows are blanked in the same request, so
      // other devices never read a transiently empty sheet.
      const padded = values.slice();
      while (padded.length < remoteRawRows.length) padded.push(NOTES_HEADERS.map(() => ''));
      await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Notes!A1:X?valueInputOption=RAW`, {
        method: 'PUT', body: { range: 'Notes!A1:X', majorDimension: 'ROWS', values: padded }
      });
      sheetWritten = true;
    }
    state.pendingRemoteDeletes = (state.pendingRemoteDeletes || []).filter((id) => !pendingDeleteSet.has(id));
    if (!sheetWritten) await writeMarks();
    state.google.syncedNoteStamps = { sheet: spreadsheetId, ids: nextStamps };
    state.google.syncedNoteBases = { sheet: spreadsheetId, ids: nextBases };
    state.google.syncedNoteRich = { sheet: spreadsheetId, ids: nextRich };

    // 4b. Delete orphaned custom backgrounds / cleared-version media & attachments from Google Drive
    const collectStillUsedDriveIds = () => {
      const stillUsed = new Set();
      const mark = (id) => { const s = String(id || '').trim(); if (s) stillUsed.add(s); };
      state.notes.forEach((n) => {
        if (!n) return;
        mark(n.customBgDriveId);
        mark(n.contentDriveId);
        mark(n.gridDriveId);
        mark(n.share && n.share.sheetId);
        if (Array.isArray(n.media)) n.media.forEach((m) => mark(m && m.driveFileId));
        if (Array.isArray(n.attachments)) n.attachments.forEach((a) => mark(a && a.driveFileId));
        if (Array.isArray(n.versions)) n.versions.forEach((v) => {
          if (v && Array.isArray(v.media)) v.media.forEach((m) => mark(m && m.driveFileId));
          if (v && Array.isArray(v.attachments)) v.attachments.forEach((a) => mark(a && a.driveFileId));
        });
      });
      const gId = state.settings && state.settings.globalStyle && state.settings.globalStyle.customBgDriveId;
      mark(gId);
      return stillUsed;
    };
    if (Array.isArray(state.pendingRemoteDriveDeletes) && state.pendingRemoteDriveDeletes.length > 0) {
      const stillUsed = collectStillUsedDriveIds();
      const driveDelBatch = state.pendingRemoteDriveDeletes.slice();
      const processedDriveDels = new Set(driveDelBatch.map((x) => String(x || '').trim()));
      const remaining = [];
      for (const fid of driveDelBatch) {
        const cleanId = String(fid || '').trim();
        if (!cleanId || stillUsed.has(cleanId)) continue;
        try {
          await apiRequest(`${apiHost()}/drive/v3/files/${encodeURIComponent(cleanId)}`, { method: 'DELETE' });
        } catch (delErr) {
          const msg = String((delErr && delErr.message) || delErr || '');
          // 404 means already deleted on Drive; keep only transient errors for retry
          if (!/\b404\b|not\s*found/i.test(msg)) remaining.push(cleanId);
        }
      }
      const newlyQueuedDriveDels = (state.pendingRemoteDriveDeletes || []).filter((x) => !processedDriveDels.has(String(x || '').trim()));
      state.pendingRemoteDriveDeletes = Array.from(new Set(remaining.concat(newlyQueuedDriveDels)));
    }
    // 4c. Periodic Drive orphan sweep (manual sync or once per 24h): remove unreferenced files older than 1h
    //     from Media / Attachments / Customization so Drive never accumulates leftovers from older versions.
    const SWEEP_INTERVAL_MS = 24 * 3600 * 1000;
    const ORPHAN_GRACE_MS = 3600 * 1000;
    if (settingsReadOk && !o.background && (o.force || (Date.now() - (Number(state.google.lastDriveSweepAt) || 0) > SWEEP_INTERVAL_MS))) {
      try {
        const stillUsed = collectStillUsedDriveIds();
        const foldersToSweep = [curMediaFolderId, curAttFolderId, state.google.customizationFolderId].filter(Boolean);
        const nowMs = Date.now();
        for (const fid of foldersToSweep) {
          const q = encodeURIComponent(`'${fid}' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'`);
          const res = await apiRequest(`${apiHost()}/drive/v3/files?q=${q}&fields=files(id,modifiedTime)&pageSize=200`);
          const list = Array.isArray(res && res.files) ? res.files : [];
          for (const f of list) {
            if (!f || !f.id || stillUsed.has(f.id)) continue;
            const modTs = Date.parse(f.modifiedTime || 0) || 0;
            if (!modTs || (nowMs - modTs) < ORPHAN_GRACE_MS) continue;
            try { await apiRequest(`${apiHost()}/drive/v3/files/${encodeURIComponent(f.id)}`, { method: 'DELETE' }); } catch (_) {}
          }
        }
        state.google.lastDriveSweepAt = nowMs;
      } catch (_) {}
    }

    // 5. Pull/Push Settings tab (skip Settings PUT when unchanged or older)
    let settingsPulled = false;
    try {
      if (remoteSettingsJson && (Date.parse(remoteUpdatedAt || 0) || 0) > (Date.parse(state.settings.updatedAt || state.google.lastSyncAt || 0) || 0)) {
        const parsed = JSON.parse(remoteSettingsJson);
        if (parsed && typeof parsed === 'object') {
          const prevCustomBg = state.settings.globalStyle && state.settings.globalStyle.customBgDataUrl;
          const prevCustomBgDriveId = state.settings.globalStyle && state.settings.globalStyle.customBgDriveId;
          const prevWidget = state.settings.widget ? Object.assign({}, state.settings.widget) : null;
          const prevVersionsClearedAt = state.settings.versionsClearedAt || '';
          state.settings = Object.assign({}, state.settings, parsed);
          if ((Date.parse(prevVersionsClearedAt) || 0) > (Date.parse(state.settings.versionsClearedAt || 0) || 0)) {
            state.settings.versionsClearedAt = prevVersionsClearedAt;
          }
          if (prevWidget) state.settings.widget = prevWidget;
          if (parsed.globalStyle) state.settings.globalStyle = Object.assign({}, state.settings.globalStyle, parsed.globalStyle);
          const nextG = state.settings.globalStyle;
          if (nextG && nextG.customBgDriveId) {
            if (prevCustomBg && nextG.customBgDriveId === prevCustomBgDriveId) {
              nextG.customBgDataUrl = prevCustomBg;
            } else {
              try {
                const b64 = await apiRequest(
                  `${apiHost()}/drive/v3/files/${encodeURIComponent(nextG.customBgDriveId)}?alt=media`,
                  { responseType: 'base64' }
                );
                if (b64) nextG.customBgDataUrl = `data:${nextG.customBgMime || 'image/jpeg'};base64,${b64}`;
              } catch (_) {}
            }
          } else if (nextG) {
            nextG.customBgDataUrl = '';
          }
          state.settings.updatedAt = remoteUpdatedAt;
          settingsPulled = true;
        }
      }
    } catch (_) {}

    let settingsWritten = marksWritten;
    if (!settingsPulled) {
      const localSettingsTs = Date.parse(state.settings.updatedAt || 0) || 0;
      const remoteSettingsTs = Date.parse(remoteUpdatedAt || 0) || 0;
      const compareLocal = JSON.parse(JSON.stringify(state.settings));
      if (compareLocal.globalStyle) compareLocal.globalStyle.customBgDataUrl = '';
      delete compareLocal.widget;
      let remoteComparable = '';
      if (remoteSettingsJson) {
        try {
          const rObj = JSON.parse(remoteSettingsJson);
          if (rObj && typeof rObj === 'object') {
            delete rObj.updatedAt;
            delete rObj.widget;
            remoteComparable = stableJson(rObj);
          }
        } catch (_) {}
      }
      const localComparableObj = JSON.parse(JSON.stringify(compareLocal));
      delete localComparableObj.updatedAt;
      const localComparable = stableJson(localComparableObj);
      const shouldPushSettings = !remoteSettingsJson || (localComparable !== remoteComparable && localSettingsTs >= remoteSettingsTs);
      if (shouldPushSettings) {
        const nowIso = global.BN_STORAGE.laterThan(localSettingsTs > remoteSettingsTs ? state.settings.updatedAt : remoteUpdatedAt);
        state.settings.updatedAt = nowIso;
        compareLocal.updatedAt = nowIso;
        await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/Settings!A1:B3?valueInputOption=RAW`, {
          method: 'PUT', body: { range: 'Settings!A1:B3', majorDimension: 'ROWS', values: [['key', 'value'], ['settings_json', JSON.stringify(compareLocal)], ['updated_at', nowIso]] }
        });
        settingsWritten = true;
      }
    }

    // 5a. File compares (folder compares stay on their computer)
    let comparesChanged = false;
    if (settingsReadOk) {
      try {
        const cres = mergeCompares(state, compareRows, spreadsheetId, true);
        comparesChanged = cres.localChanged;
        if (cres.push) {
          const rows = cres.values.slice();
          while (rows.length < cres.prevRowCount) rows.push(['', '', '', '', '']);
          if (rows.length) {
            await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/${COMPARE_RANGE}?valueInputOption=RAW`, {
              method: 'PUT', body: { range: COMPARE_RANGE, majorDimension: 'ROWS', values: rows }
            });
            settingsWritten = true;
          }
        }
        state.google.comparesBase = { sheet: spreadsheetId, jobs: cres.base };
      } catch (_) {}
    }

    // 5b. Groups, subgroups and their icons (3-way merge against what this device last synced)
    let groupsChanged = false;
    if (gres) {
      try {
        groupsChanged = gres.localChanged;
        if (gres.push) {
          // The same second look for the group list
          const again = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/${GROUPS_ROW}`);
          const row = (again.values || []).find((x) => x && x[0] === 'groups_json');
          const seenG = parseGroupsPayload(groupsRaw);
          if (row && row[1] && row[1] !== (groupsRaw || '')) {
            if (seenG) state.google.groupsBase = { sheet: spreadsheetId, groups: seenG.groups };
            groupsRaw = row[1];
            gres = mergeGroups(state, groupsRaw, spreadsheetId, recentGroups);
            groupsChanged = groupsChanged || gres.localChanged;
          }
        }
        const cloudG = parseGroupsPayload(groupsRaw), cloudIds = (cloudG && cloudG.groups) || {};
        Object.keys(recentGroups).forEach((id) => { if ((cloudIds[id] && Date.now() - recentGroups[id] > PUSH_SETTLE_MS) || !gres.base[id]) delete recentGroups[id]; });
        if (gres.push) {
          Object.keys(gres.base).forEach((id) => { if (!cloudIds[id]) recentGroups[id] = Date.now(); });
          await apiRequest(`${sheetsHost()}/v4/spreadsheets/${spreadsheetId}/values/${GROUPS_ROW}?valueInputOption=RAW`, {
            method: 'PUT', body: { range: GROUPS_ROW, majorDimension: 'ROWS', values: [['groups_json', gres.raw]] }
          });
          settingsWritten = true;
        }
        state.google.groupsBase = { sheet: spreadsheetId, groups: gres.base };
      } catch (_) {}
    }
    state.google.recentPushes = { sheet: spreadsheetId, ids: recent, groups: recentGroups };

    // 6. Shared (co-edited) notes: registry across own devices + one row per shared spreadsheet
    let sharedErrors = [], sharedNeedsScope = false;
    if (state.google.shareScopeGranted || state.notes.some(isSharedNote) || sharedRegistryRaw || Object.keys(state.google.sharedDetached || {}).length) {
      try {
        const sres = await syncSharedNotes(settingsReadOk ? sharedRegistryRaw : undefined, settingsReadOk ? spreadsheetId : '');
        sres.updated.forEach((id) => { if (!updatedNoteIds.includes(id)) updatedNoteIds.push(id); });
        sharedErrors = sres.errors;
        sharedNeedsScope = !!sres.needsScope;
        if (sres.registryWritten) settingsWritten = true;
      } catch (err) { sharedErrors.push(err.message || String(err)); }
    }

    hasLocalUnsyncedChanges = (localDirtySeq !== syncStartDirtySeq) || notReady.size > 0;
    if (sheetWritten || settingsWritten || !checkedModifiedTime) {
      try {
        const postMeta = await apiRequest(`${apiHost()}/drive/v3/files/${spreadsheetId}?fields=modifiedTime`);
        if (postMeta && typeof postMeta.modifiedTime === 'string' && postMeta.modifiedTime) {
          lastKnownRemoteModifiedTime = postMeta.modifiedTime;
        }
      } catch (_) {}
    } else if (checkedModifiedTime) {
      lastKnownRemoteModifiedTime = checkedModifiedTime;
    }

    if (epoch !== syncEpoch) return { skipped: true, updatedNoteIds: [] };
    state.google.lastSyncAt = new Date().toISOString();
    state.google.hasSignedInBefore = true;
    state.google.joinPending = false;
    global.BN_STORAGE.persist(true);
    return { ok: true, count: cloudNotes.length, settingsPulled, updatedNoteIds, removedNoteIds, sheetWritten, settingsWritten, sharedErrors, sharedNeedsScope, groupsChanged: groupsChanged || comparesChanged, comparesChanged };
  }

  // ------------------------------------------------------------------------
  // Shared (co-edited) notes
  // A shared note lives in its own small spreadsheet ("ByteNotes Shared - <title>") in the
  // owner's ByteNotes folder, shared as writer with the invited Google account. Both sides read
  // and write that single row; the newer updatedAt wins (same rule as the personal sheet).
  // Opening a sheet someone else created needs the Sheets scope, which is only requested when
  // the user actually shares or joins a note (the base sign-in stays drive.file only).
  // Each user's personal Settings tab keeps a small registry (shared_notes_json) so all of their
  // own devices pick up / drop the same shared notes.
  // ------------------------------------------------------------------------
  const SHARED_TAG = 'Shared';
  const SHARE_SCOPE_EXTRA = 'https://www.googleapis.com/auth/spreadsheets';
  const SHARED_REGISTRY_ROW = 'Settings!A4:B4';
  const SHARE_LINK_BASE = 'https://egegurkan.github.io/ByteNotes/';

  function isSharedNote(n) { return !!(n && n.share && n.share.sheetId); }

  function parseShareCode(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    let m = s.match(/[#?&]join=([A-Za-z0-9_-]{20,})/);
    if (m) return m[1];
    m = s.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/);
    if (m) return m[1];
    m = s.match(/^([A-Za-z0-9_-]{20,})$/);
    return m ? m[1] : '';
  }
  function shareLinkFor(sheetId) { return SHARE_LINK_BASE + '#join=' + sheetId; }

  async function ensureShareScope() {
    const state = global.BN_STORAGE.getState();
    if (!state.google.accessToken) throw new Error(trMsg('shareNeedGoogle', 'Sign in with Google Drive first.'));
    if (state.google.shareScopeGranted) return;
    state.google.shareScopeGranted = true;
    global.BN_STORAGE.persist(true);
    try {
      await signIn(undefined, undefined, undefined, 'consent');
    } catch (err) {
      state.google.shareScopeGranted = false;
      global.BN_STORAGE.persist(true);
      throw err;
    }
  }

  // Google access tokens live about one hour. Before sharing or joining, renew the token silently
  // (Windows / Android keep a refresh token); only when that is impossible, sign in again.
  const isAuthError = (err) => /\(401\)|Invalid Credentials|UNAUTHENTICATED|invalid authentication/i.test((err && err.message) || String(err));
  async function ensureFreshAuth() {
    const state = global.BN_STORAGE.getState();
    if (state.google.accessToken && tokenNeedsRefresh()) await refreshAccessToken();
    let ok = !!state.google.accessToken && (!state.google.tokenExpiry || state.google.tokenExpiry - Date.now() > 5 * 60000);
    if (ok) {
      try { await apiRequest(apiHost() + '/oauth2/v3/userinfo'); } catch (err) { if (isAuthError(err)) ok = false; }
    }
    if (!ok) await signIn();
  }

  // Notes whose text can be merged line by line when two devices changed it between syncs
  // (not: password-locked, tables, files on disk, external sources, the calendar, very large texts)
  function textMergeable(n) {
    const c = String((n && n.content) || '');
    return !!n && !n.deleted && !n.isCompare && !n.grid && !n.sourceProvider && !n.localFilePath &&
      n.id !== global.BN_STORAGE.CALENDAR_NOTE_ID && !c.startsWith('BNENC1:') && !c.startsWith(OVERFLOW_PREFIX) && c.length <= 200000;
  }
  function validHtml(n) {
    if (!n || !n.richHtml || !n.richFor) return '';
    return !global.BN_RICH || !global.BN_RICH.isRichValid || global.BN_RICH.isRichValid(n) ? n.richHtml : '';
  }
  // Two copies of a note that both changed since their common state (baseText / baseHtml; baseHtml undefined =
  // not known): text and formatting merged line by line. null when the newer copy already holds everything.
  function mergeCopies(baseText, baseHtml, l, r) {
    const S_ = global.BN_STORAGE, R_ = global.BN_RICH;
    const ts = (n) => Date.parse((n && n.updatedAt) || 0) || 0;
    const win = ts(r) > ts(l) ? r : l;
    const lt = l.content || '', rt = r.content || '', wt = win.content || '';
    const text = lt === rt ? lt : (S_.mergeNoteText ? S_.mergeNoteText(baseText, lt, rt, ts(l) <= ts(r)) : null);
    if (text == null) return null;
    const lh = validHtml(l), rh = validHtml(r), wh = validHtml(win);
    let html = text === wt ? wh : '';
    if ((lh || rh) && R_ && R_.mergeHtml && lh.length + rh.length < 400000) {
      try {
        const base = baseHtml === undefined ? null : { text: baseText, html: baseHtml };
        const L = { text: lt, html: lh }, R = { text: rt, html: rh }, W = { text: wt, html: wh };
        const m = R_.mergeHtml(text, base, L, R, win === l) || '';
        const same = text === wt && m === (R_.mergeHtml(wt, null, W, W, true) || '');
        html = same ? wh : m;
      } catch (_) {}
    }
    return text === wt && html === wh ? null : { text, html };
  }
  function applyMerged(note, merged, tsMs) {
    const S_ = global.BN_STORAGE;
    if (note.richHtml && (note.content || '') !== merged.text && S_.addNoteVersion && S_.snapshotOfNote) S_.addNoteVersion(note, S_.snapshotOfNote(note), true);
    note.content = merged.text;
    note.richHtml = merged.html || null;
    note.richFor = merged.html ? (global.BN_RICH && global.BN_RICH.fingerprint ? global.BN_RICH.fingerprint(merged.text) : note.richFor) : '';
    note.updatedAt = new Date(tsMs).toISOString();
  }
  function sharedRowFor(note) {
    const copy = Object.assign({}, note, {
      tags: (note.tags || []).filter((x) => x !== SHARED_TAG && String(x).toLowerCase() !== 'local'),
      media: [], attachments: [], sourceProvider: '', sourceExternalId: '',
      // the picture travels in the shared sheet's own Background tab: a Drive file of one account is not
      // readable by the others (only the shared sheet is)
      customBgDriveId: ''
    });
    return serializeNoteToSheetRow(copy);
  }

  // ---- Background picture of a shared note: stored in a hidden "Background" tab of the shared sheet
  //      (A1 = key, A2.. = the data URL in 45k-character pieces; a cell holds at most 50k characters)
  const SHARED_BG_TAB = 'Background';
  const SHARED_BG_MAX = 9000000;
  function sharedBgKey(dataUrl) {
    let h = 0x811c9dc5;
    for (let i = 0; i < dataUrl.length; i++) { h ^= dataUrl.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16) + '-' + dataUrl.length.toString(36);
  }
  async function writeSharedBg(sheetId, key, dataUrl) {
    if (!dataUrl || dataUrl.length > SHARED_BG_MAX) return false;
    try {
      await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}:batchUpdate`, {
        method: 'POST', body: { requests: [{ addSheet: { properties: { title: SHARED_BG_TAB, hidden: true } } }] }
      });
    } catch (err) { if (!/already exists|duplicate/i.test((err && err.message) || String(err))) throw err; }
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}/values/${SHARED_BG_TAB}!A:A:clear`, { method: 'POST', body: {} });
    const rows = [[key]];
    for (let i = 0; i < dataUrl.length; i += 45000) rows.push([dataUrl.slice(i, i + 45000)]);
    const range = `${SHARED_BG_TAB}!A1:A${rows.length}`;
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}/values/${range}?valueInputOption=RAW`, {
      method: 'PUT', body: { range, majorDimension: 'ROWS', values: rows }
    });
    return true;
  }
  async function readSharedBg(sheetId, key) {
    let res;
    try { res = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}/values/${SHARED_BG_TAB}!A:A`); }
    catch (err) { if (/parse range|\(400\)/i.test((err && err.message) || String(err))) return ''; throw err; }
    const v = (res.values || []).map((r) => (r && r[0]) || '');
    if (v[0] !== key) return '';
    const d = v.slice(1).join('');
    return /^data:image\/[\w.+-]+;base64,/.test(d) ? d : '';
  }
  // Local picture new / changed -> publish it; removed here -> drop the key. Returns true when the row must be written.
  async function pushSharedBg(n) {
    const data = n.customBgDataUrl || '';
    if (data) {
      const k = sharedBgKey(data);
      if (n.share.bgHave === k && n.customBgSheetKey === k) return false;
      if (!(await writeSharedBg(n.share.sheetId, k, data))) return false;
      n.customBgSheetKey = k; n.share.bgHave = k;
      return true;
    }
    if (n.share.bgHave && n.customBgSheetKey === n.share.bgHave) { n.customBgSheetKey = ''; n.share.bgHave = ''; return true; }
    return false;
  }
  // The row names a picture this device does not have yet -> fetch it from the shared sheet
  async function pullSharedBg(n) {
    const k = n.customBgSheetKey || '';
    if (!k || (n.customBgDataUrl && n.share.bgHave === k)) return false;
    const d = await readSharedBg(n.share.sheetId, k);
    if (!d) return false;
    n.customBgDataUrl = d;
    const m = /^data:([^;]+);/.exec(d); n.customBgMime = m ? m[1] : (n.customBgMime || 'image/jpeg');
    n.share.bgHave = k;
    return true;
  }

  async function writeSharedRow(sheetId, note) {
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}/values/Notes!A1:X?valueInputOption=RAW`, {
      method: 'PUT', body: { range: 'Notes!A1:X', majorDimension: 'ROWS', values: [NOTES_HEADERS, sharedRowFor(note)] }
    });
  }
  async function readSharedRow(sheetId) {
    const res = await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}/values/Notes!A1:X`);
    const rows = (res.values || []).slice(1).filter((r) => r && r[0]);
    if (!rows.length) return null;
    const n = deserializeRowToNote(rows[0]);
    // the shared row always has the meta_json header: an empty cell means "no color / no own line style"
    if (n.color === undefined && !rows[0][21] && (res.values[0] || [])[21] === 'meta_json') {
      n.color = ''; n.protectDelete = false; n.protectEdit = false; n.encoding = ''; n.lineRuleStyle = null; n.showLineNumbers = null; n.wordWrap = null; delete n.cmdOpacity;
    }
    return n;
  }

  // Merge delete/edit protections on their own clock (protectAt) so a concurrent text edit from another
  // device or an older app version cannot wipe a newer protection toggle. Returns true when local kept a
  // newer protection that differs from remote (caller should write it back).
  function mergeProtections(local, remote, textUnchanged) {
    if (remote.protectDelete === undefined && remote.protectEdit === undefined) return false;
    const lpa = String(local.protectAt || ''), rpa = String(remote.protectAt || '');
    if (rpa && (!lpa || rpa >= lpa)) {
      local.protectDelete = !!remote.protectDelete;
      local.protectEdit = !!remote.protectEdit;
      local.protectAt = rpa;
      return false;
    }
    if (lpa && !rpa) {
      const rTs = Date.parse(remote.updatedAt || 0) || 0, lPaTs = Date.parse(lpa) || 0;
      if (textUnchanged && rTs > lPaTs) {
        if (remote.protectDelete !== undefined) local.protectDelete = !!remote.protectDelete;
        if (remote.protectEdit !== undefined) local.protectEdit = !!remote.protectEdit;
        delete local.protectAt;
        return false;
      }
      return (remote.protectDelete !== undefined && !!remote.protectDelete !== !!local.protectDelete) ||
        (remote.protectEdit !== undefined && !!remote.protectEdit !== !!local.protectEdit);
    }
    if (lpa && rpa && lpa > rpa) {
      return (remote.protectDelete !== undefined && !!remote.protectDelete !== !!local.protectDelete) ||
        (remote.protectEdit !== undefined && !!remote.protectEdit !== !!local.protectEdit);
    }
    if (remote.protectDelete !== undefined) local.protectDelete = !!remote.protectDelete;
    if (remote.protectEdit !== undefined) local.protectEdit = !!remote.protectEdit;
    return false;
  }

  function adoptSharedFields(local, remote) {
    const wasSameText = (local.title || '') === (remote.title || '') && (local.content || '') === (remote.content || '');
    local.title = remote.title; local.content = remote.content;
    local.richHtml = remote.richHtml || null; local.richFor = remote.richFor || '';
    if (remote.grid !== undefined) local.grid = remote.grid;
    local.icon = remote.icon || local.icon || '';
    if (remote.color !== undefined) local.color = remote.color || '';
    const keptLocalProtect = mergeProtections(local, remote, wasSameText);
    if (remote.encoding !== undefined) local.encoding = remote.encoding || '';
    if (remote.lineRuleStyle !== undefined) { local.lineRuleStyle = remote.lineRuleStyle; local.showLineNumbers = remote.showLineNumbers; local.wordWrap = remote.wordWrap; if (remote.cmdOpacity != null) local.cmdOpacity = remote.cmdOpacity; else delete local.cmdOpacity; global.BN_STORAGE.takeTypeFields(local, remote); }
    local.bgStyle = remote.bgStyle; local.fontFamily = remote.fontFamily; local.fontColor = remote.fontColor; local.fontSize = remote.fontSize;
    if (remote.customBgSheetKey || !remote.customBgDriveId) {
      // picture kept in the shared sheet (all accounts can read it)
      const rk = remote.customBgSheetKey || '';
      if (rk !== (local.customBgSheetKey || '')) {
        local.customBgSheetKey = rk;
        local.customBgDataUrl = null;
        local.customBgDriveId = '';
        if (local.share) local.share.bgHave = '';
      }
    } else if ((remote.customBgDriveId || '') !== (local.customBgDriveId || '')) {
      // row written by an older app version (Drive file of the owner)
      local.customBgDriveId = remote.customBgDriveId || '';
      local.customBgMime = remote.customBgMime || '';
      local.customBgDataUrl = null;
    }
    local.customBgOpacity = remote.customBgOpacity != null ? remote.customBgOpacity : null;
    local.tags = (remote.tags || []).filter((x) => x !== SHARED_TAG && String(x).toLowerCase() !== 'local').concat([SHARED_TAG]);
    local.deleted = !!remote.deleted; local.archived = !!remote.archived;
    local.updatedAt = remote.updatedAt;
    return keptLocalProtect;
  }

  // Invite: always starts a NEW shared note (copy of the given note) in its own spreadsheet.
  async function createSharedNote(srcNote, email) {
    const addr = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) throw new Error('Invalid e-mail address.');
    await ensureShareScope();
    await ensureFreshAuth();
    const state = global.BN_STORAGE.getState();
    const folderId = await ensureByteNotesFolder();
    const title = String((srcNote && srcNote.title) || '').trim() || 'Untitled';
    const created = await apiRequest(`${apiHost()}/drive/v3/files?fields=id`, {
      method: 'POST', body: { name: 'ByteNotes Shared - ' + title.slice(0, 80), mimeType: 'application/vnd.google-apps.spreadsheet', parents: [folderId] }
    });
    const sheetId = created.id;
    await apiRequest(`${sheetsHost()}/v4/spreadsheets/${sheetId}:batchUpdate`, {
      method: 'POST', body: { requests: [{ updateSheetProperties: { properties: { sheetId: 0, title: 'Notes' }, fields: 'title' } }] }
    });
    const now = new Date().toISOString();
    const note = global.BN_STORAGE.createNote({
      title, content: (srcNote && srcNote.content) || '', groupId: srcNote ? srcNote.groupId : undefined,
      tags: ((srcNote && srcNote.tags) || []).filter((x) => !/^(local|googledrive|shared)$/i.test(String(x))).concat([SHARED_TAG]),
      icon: (srcNote && srcNote.icon) || '', grid: (srcNote && srcNote.grid) ? JSON.parse(JSON.stringify(srcNote.grid)) : null, isLocalOnly: true, select: true
    });
    note.richHtml = srcNote && srcNote.richHtml ? srcNote.richHtml : null;
    note.richFor = srcNote && srcNote.richHtml ? (srcNote.richFor || '') : '';
    // The note's look and protections go along: background (also a custom picture), font, color, encoding, delete/edit protection
    if (srcNote) {
      ['bgStyle', 'customBgDataUrl', 'customBgOpacity', 'customBgMime', 'fontFamily', 'fontColor', 'fontSize',
        'lineRuleStyle', 'showLineNumbers', 'wordWrap', 'cmdOpacity', 'typewriter', 'typeSound', 'lampColor', 'color', 'encoding'].forEach((k) => {
        if (srcNote[k] !== undefined && srcNote[k] !== null && srcNote[k] !== '') note[k] = srcNote[k];
      });
      if (srcNote.pinned) note.pinned = true;
      if (srcNote.protectDelete) note.protectDelete = true;
      if (srcNote.protectEdit) note.protectEdit = true;
      if (srcNote.protectAt) note.protectAt = String(srcNote.protectAt);
      if (Array.isArray(srcNote.versions) && srcNote.versions.length) note.versions = JSON.parse(JSON.stringify(srcNote.versions));
      note.customBgDriveId = '';
    }
    if (srcNote && srcNote.id && global.BN_STORAGE.getCalendarItems && global.BN_STORAGE.upsertCalendarItem) {
      global.BN_STORAGE.getCalendarItems(false).forEach((ci) => {
        if (ci && ci.noteId === srcNote.id) global.BN_STORAGE.upsertCalendarItem(Object.assign({}, ci, { noteId: note.id }));
      });
    }
    note.share = { sheetId, role: 'owner', owner: state.google.email || '', invited: [addr], since: now };
    note.updatedAt = now;
    global.BN_STORAGE.persist(true);
    if (note.customBgDataUrl) { try { await pushSharedBg(note); } catch (err) { console.warn('Shared background upload failed', err); } }
    await writeSharedRow(sheetId, note);
    const link = shareLinkFor(sheetId);
    const msg = (trMsg('shareMailBody', 'I shared a Byte Notes note with you. Open this link (or paste the code in Byte Notes > Join a shared note):') + '\n' + link + '\n\nCode: ' + sheetId);
    await apiRequest(`${apiHost()}/drive/v3/files/${sheetId}/permissions?sendNotificationEmail=true&emailMessage=${encodeURIComponent(msg)}`, {
      method: 'POST', body: { role: 'writer', type: 'user', emailAddress: addr }
    });
    // The shared note replaces the original: the old copy goes to the trash (restorable), so the note
    // does not exist twice (once shared, once private).
    if (srcNote && srcNote.id && srcNote.id !== note.id && !srcNote.deleted) global.BN_STORAGE.moveNoteToTrash(srcNote.id, { ignoreProtect: true });
    global.BN_STORAGE.selectNote(note.id);
    markLocalDirty();
    return { note, sheetId, link };
  }

  async function joinSharedNote(codeOrLink, opts) {
    const sheetId = parseShareCode(codeOrLink);
    if (!sheetId) throw new Error('Invalid invite link or code.');
    await ensureShareScope();
    await ensureFreshAuth();
    const state = global.BN_STORAGE.getState();
    const existing = state.notes.find((n) => isSharedNote(n) && n.share.sheetId === sheetId);
    if (existing) { if (existing.deleted) { existing.deleted = false; global.BN_STORAGE.restoreNoteReminders(existing.id); global.BN_STORAGE.persist(true); } return { note: existing, sheetId, already: true }; }
    const remote = await readSharedRow(sheetId);
    if (!remote) throw new Error('The shared note is empty or was removed.');
    const idTaken = !global.BN_STORAGE.isSafeForeignId(remote.id) || state.notes.some((n) => n.id === remote.id);
    const note = global.BN_STORAGE.createNote({ id: idTaken ? undefined : remote.id, title: remote.title, content: remote.content, isLocalOnly: true, select: !(opts && opts.noSelect) });
    adoptSharedFields(note, remote);
    note.share = { sheetId, role: (opts && opts.role) || 'guest', since: (opts && opts.since) || new Date().toISOString() };
    try { await pullSharedBg(note); } catch (_) {}
    if (state.google.sharedDetached && state.google.sharedDetached[sheetId]) delete state.google.sharedDetached[sheetId];
    global.BN_STORAGE.persist(true);
    markLocalDirty();
    return { note, sheetId, already: false };
  }

  // Removing the Shared tag ends co-editing; it can only be shared again by a new invite. With Google sync on,
  // the note moves back into the personal Drive sheet as a normal #GoogleDrive note (same group); without
  // a Google connection it stays on this device as a #Local note.
  function detachSharedNote(noteId, at) {
    const state = global.BN_STORAGE.getState();
    const note = state.notes.find((n) => n.id === noteId);
    if (!isSharedNote(note)) return null;
    const sheetId = note.share.sheetId;
    const toDrive = state.mode === 'sync';
    note.share = null;
    note.customBgSheetKey = '';
    note.isLocalOnly = !toDrive;
    note.sourceProvider = '';
    note.tags = (note.tags || []).filter((x) => x !== SHARED_TAG && !/^(local|googledrive)$/i.test(String(x))).concat([toDrive ? 'GoogleDrive' : 'Local']);
    if (toDrive) state.pendingRemoteDeletes = (state.pendingRemoteDeletes || []).filter((x) => x !== note.id);
    note.updatedAt = at || global.BN_STORAGE.laterThan(note.updatedAt);
    const det = (state.google.sharedDetached && typeof state.google.sharedDetached === 'object' && !Array.isArray(state.google.sharedDetached)) ? state.google.sharedDetached : {};
    det[sheetId] = at || note.updatedAt;
    state.google.sharedDetached = det;
    global.BN_STORAGE.persist(true);
    markLocalDirty();
    return note;
  }

  async function syncSharedNotes(registryRaw, personalSheetId) {
    const state = global.BN_STORAGE.getState();
    const updated = [], errors = [];
    let needsScope = false;
    let registryWritten = false;
    // 1. Registry (only during a full sync, when the personal Settings tab was read).
    //    Every entry carries the time of its last join/detach; the newest event wins on all devices.
    if (registryRaw !== undefined && personalSheetId) {
      let reg = [];
      try { const p = JSON.parse(registryRaw || '[]'); if (Array.isArray(p)) reg = p.filter((e) => e && e.sheetId); } catch (_) {}
      const tsOf = (v) => Date.parse(v || 0) || 0;
      // pl = where this user keeps the shared note in the sidebar (group, order, pin). Shared notes live
      // outside the personal sheet, so without this every other device put them in the default group.
      const cleanPl = (p) => (p && typeof p === 'object' && typeof p.g === 'string') ? { g: p.g, o: Number(p.o) || 0, p: !!p.p } : null;
      const byId = new Map(reg.map((e) => [e.sheetId, { sheetId: e.sheetId, role: e.role || 'guest', detached: !!e.detached, removed: !!e.removed, at: e.at || '', pl: cleanPl(e.pl) }]));
      const consider = (ev) => {
        const cur = byId.get(ev.sheetId);
        if (!cur || tsOf(ev.at) > tsOf(cur.at) || (tsOf(ev.at) === tsOf(cur.at) && ((ev.detached && !cur.detached) || (ev.removed && !cur.removed)))) {
          byId.set(ev.sheetId, Object.assign({ pl: cur ? cur.pl : null }, ev));
        }
      };
      state.notes.filter(isSharedNote).forEach((n) => consider({ sheetId: n.share.sheetId, role: n.share.role || 'guest', detached: false, removed: false, at: n.share.since || '' }));
      const detMap = state.google.sharedDetached || {};
      Object.keys(detMap).forEach((id) => {
        const raw = detMap[id];
        const at = (raw && typeof raw === 'object') ? (raw.at || '') : String(raw || '');
        const removed = !!(raw && typeof raw === 'object' && raw.removed);
        consider({ sheetId: id, role: (byId.get(id) || {}).role || 'guest', detached: true, removed, at });
      });
      for (const e of byId.values()) {
        const local = state.notes.find((n) => isSharedNote(n) && n.share.sheetId === e.sheetId);
        if (e.detached && local) {
          if (e.removed) {
            state.notes = state.notes.filter((x) => x.id !== local.id);
            if (state.activeNoteId === local.id) state.activeNoteId = null;
          } else {
            detachSharedNote(local.id, e.at);
          }
          updated.push(local.id);
        }
        else if (!e.detached && !local && !state.google.shareScopeGranted) needsScope = true;
        else if (!e.detached && !local) {
          try { const j = await joinSharedNote(e.sheetId, { noSelect: true, role: e.role, since: e.at }); updated.push(j.note.id); } catch (err) { errors.push(err.message || String(err)); }
        }
      }
      // Placement: changed on this device since the last sync -> publish it; otherwise take the registry's
      const samePl = (a, b) => !!a && !!b && a.g === b.g && a.o === b.o && a.p === b.p;
      const groupIds = new Set((state.groups || []).map((g) => g.id));
      for (const e of byId.values()) {
        if (e.detached) continue;
        const n = state.notes.find((x) => isSharedNote(x) && x.share.sheetId === e.sheetId);
        if (!n) continue;
        const cur = { g: n.groupId || '', o: Number(n.order) || 0, p: !!n.pinned };
        const base = cleanPl(n.share.place);
        if (base && !samePl(cur, base)) e.pl = cur;
        else if (e.pl && !samePl(e.pl, cur)) {
          if (!groupIds.has(e.pl.g)) continue; // its group has not arrived yet: try again next sync
          n.groupId = e.pl.g; n.folder = global.BN_STORAGE.getGroupName ? global.BN_STORAGE.getGroupName(e.pl.g) : n.folder;
          n.order = e.pl.o; n.pinned = e.pl.p;
          updated.push(n.id);
        } else if (!e.pl) e.pl = cur;
        n.share.place = Object.assign({}, e.pl);
      }
      const nextReg = Array.from(byId.values()).map((e) => Object.assign({ sheetId: e.sheetId, role: e.role || 'guest', detached: !!e.detached, at: e.at || '' }, e.removed ? { removed: true } : {}, e.pl && !e.detached ? { pl: e.pl } : {}));
      nextReg.sort((a, b) => a.sheetId.localeCompare(b.sheetId));
      const nextRaw = JSON.stringify(nextReg);
      if (nextReg.length && nextRaw !== (registryRaw || '')) {
        await apiRequest(`${sheetsHost()}/v4/spreadsheets/${personalSheetId}/values/${SHARED_REGISTRY_ROW}?valueInputOption=RAW`, {
          method: 'PUT', body: { range: SHARED_REGISTRY_ROW, majorDimension: 'ROWS', values: [['shared_notes_json', nextRaw]] }
        });
        registryWritten = true;
      }
      state.google.sharedDetached = {};
    }    // 2. Each shared note: newer side wins
    if (!state.google.shareScopeGranted) return { updated, errors, needsScope, registryWritten };
    for (const n of state.notes.filter(isSharedNote)) {
      try {
        // A custom background set / changed / removed on this device: published into the shared sheet itself,
        // which every invited account can read (a Drive file of one account is not visible to the others)
        const bgUploaded = await pushSharedBg(n);
        const remote = await readSharedRow(n.share.sheetId);
        // The row names a picture this device has not taken, although the note's text is not newer: the owner's
        // device moved an older app version's picture (a Drive file only that account can read) into the shared
        // sheet without changing the note's time. Take the key first, so the picture is fetched below and this
        // device's next write of the row cannot drop it.
        if (remote && !bgUploaded && remote.customBgSheetKey && remote.customBgSheetKey !== (n.customBgSheetKey || '')) {
          n.customBgSheetKey = remote.customBgSheetKey; n.customBgDataUrl = null; n.customBgDriveId = ''; n.share.bgHave = '';
          if (remote.customBgOpacity != null) n.customBgOpacity = remote.customBgOpacity;
          if (!n.bgStyle && remote.bgStyle) n.bgStyle = remote.bgStyle;
        }
        // the state both sides have after this round; taken before each write, so later typing counts as unsynced
        let agreed = null;
        const agree = () => { agreed = { u: n.updatedAt || '', c: n.content || '', h: validHtml(n), ok: textMergeable(n) }; };
        agree();
        const lt = Date.parse(n.updatedAt || 0) || 0;
        const rt = remote ? (Date.parse(remote.updatedAt || 0) || 0) : -1;
        // Version history travels in the shared row too; the side a sync replaces is kept as a version
        const S_ = global.BN_STORAGE;
        let versionsChanged = false;
        if (remote && S_.mergeNoteVersions) {
          S_.mergeNoteVersions(n, remote.versions);
          const differs = (n.title || '') !== (remote.title || '') || (n.content || '') !== (remote.content || '');
          if (differs && rt > lt && (n.share.seen !== (n.updatedAt || '') || (Date.now() - (Number(n.share.sentAt) || 0) < PUSH_SETTLE_MS && lacksLines(remote, n)))) S_.addNoteVersion(n, S_.snapshotOfNote(n), true);
          else if (differs && lt > rt && n.share.seen && n.share.seen !== (remote.updatedAt || '')) S_.addNoteVersion(n, S_.snapshotOfNote(remote), true);
          versionsChanged = JSON.stringify(S_.cleanVersions(remote.versions)) !== JSON.stringify(n.versions || []);
        }
        // Both accounts / devices changed the text since this device last saw the row: merge the lines
        // (only when both sides are strictly newer than the last seen base, never against an older stale row)
        let merged = null;
        const seenTs = Date.parse((n.share && n.share.seen) || 0) || 0;
        if (remote && seenTs > 0 && typeof n.share.base === 'string' && lt > seenTs && rt > seenTs &&
          textMergeable(n) && textMergeable(remote)) {
          merged = mergeCopies(n.share.base, n.share.baseHtml, n, remote);
        }
        if (remote && rt > lt) {
          const mine = (bgUploaded && n.customBgDataUrl) ? { key: n.customBgSheetKey, mime: n.customBgMime, data: n.customBgDataUrl, bg: n.bgStyle } : null;
          const keptLocalProtect = adoptSharedFields(n, remote); agree(); if (S_.mergeNoteVersions) S_.mergeNoteVersions(n, []); updated.push(n.id);
          // the newer row has no picture yet, or local kept a newer protection toggle: write it back into the row
          if (mine && !remote.customBgSheetKey && !remote.customBgDriveId) {
            n.customBgSheetKey = mine.key; n.share.bgHave = mine.key; n.customBgMime = mine.mime; n.customBgDataUrl = mine.data;
            if (!n.bgStyle) n.bgStyle = mine.bg || 'custom';
            agree(); await writeSharedRow(n.share.sheetId, n);
          } else if (keptLocalProtect && !merged) {
            n.updatedAt = new Date(Math.max(Date.now(), rt + 1)).toISOString();
            agree(); await writeSharedRow(n.share.sheetId, n);
          }
        }
        else if (!merged && (!remote || lt > rt || bgUploaded)) { agree(); await writeSharedRow(n.share.sheetId, n); }
        if (merged && !n.deleted) {
          applyMerged(n, merged, Math.max(Date.now(), rt + 1, lt + 1));
          agree(); await writeSharedRow(n.share.sheetId, n);
          if (!updated.includes(n.id)) updated.push(n.id);
        }
        // The picture itself: from the shared sheet (also after joining / on a fresh start / another account)
        if (await pullSharedBg(n)) { if (!updated.includes(n.id)) updated.push(n.id); }
        else if (n.customBgDriveId && !n.customBgDataUrl) {
          // older rows: the owner's Drive file (readable only by the owner's own devices)
          await downloadMissingMedia(n);
          if (n.customBgDataUrl && !updated.includes(n.id)) updated.push(n.id);
        }
        // Same text on both sides, but this device has versions the shared row lacks (only once: the cell keeps what fits)
        const cellBody = (x) => { const c = versionsCell(x, false); return c ? JSON.stringify(JSON.parse(c).v) : ''; };
        if (remote && rt >= lt && versionsChanged && cellBody(n) !== cellBody(remote) && agreed.u === (n.updatedAt || '')) await writeSharedRow(n.share.sheetId, n);
        if (agreed.u !== n.share.seen && (!remote || agreed.u !== (remote.updatedAt || ''))) n.share.sentAt = Date.now();
        n.share.seen = agreed.u;
        // the text both sides now share: the base of the next merge
        if (agreed.ok) { n.share.base = agreed.c; n.share.baseHtml = agreed.h; } else { delete n.share.base; delete n.share.baseHtml; }
        if (n.share.error) delete n.share.error;
      } catch (err) {
        // The owner deleted the shared note for good: a copy that was in the trash goes too, any other copy stays
        // with this user as a note of their own
        if (n.share.role === 'guest' && /\(404\)/.test((err && err.message) || String(err))) {
          if (n.deleted) {
            state.google.sharedDetached = Object.assign({}, state.google.sharedDetached, { [n.share.sheetId]: { at: new Date().toISOString(), removed: true } });
            state.notes = state.notes.filter((x) => x !== n);
          } else detachSharedNote(n.id);
          updated.push(n.id);
          continue;
        }
        n.share.error = err.message || String(err);
        errors.push(n.share.error);
      }
    }
    global.BN_STORAGE.persist(true);
    return { updated, errors, needsScope, registryWritten };
  }
  global.BN_GOOGLE_SYNC = { SCOPES, SHARE_SCOPE_EXTRA, SHARED_TAG, isSharedNote, parseShareCode, shareLinkFor, createSharedNote, joinSharedNote, detachSharedNote, syncSharedNotes, enableSharing: ensureShareScope, ensureCustomizationFolder, NOTES_HEADERS, generateOAuthState, validateOAuthState, getCanonicalWebRedirectUri, consumeWebOAuthHashCallback, normalizeGoogleCredentials, loadBuiltinClientId, getBuiltinClientId, usesBuiltinClient, signInBuiltin, markLocalDirty, hasLocalDirty: () => hasLocalUnsyncedChanges, resetRemoteSyncCache, fetchUserProfile, signIn, signOut, syncNow, refreshAccessToken, canSilentRefresh, serializeNoteToSheetRow, deserializeRowToNote };
})(window);
