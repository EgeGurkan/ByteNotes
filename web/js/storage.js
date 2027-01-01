/* ==========================================================================
   Byte Notes — Hierarchical Groups, Notes, Archive, Tags, Media & Lifecycle
   ========================================================================== */
(function (global) {
  'use strict';

  const PERSONAL_GROUP_ID = 'grp_personal';
  const LOCAL_GROUP_ID = 'grp_local';
  // Hidden group for notes that sit right under "Notes" (no group). It is never shown as a group header.
  const ROOT_GROUP_ID = 'grp_root';
  const DEFAULT_WELCOME_TITLE = 'Welcome to Byte Notes';
  const DEFAULT_WELCOME_CONTENT =
    'A calm, keyboard-first writing canvas.\n\n' +
    'Tips:\n' +
    '- Press Enter for a smooth spring newline glide.\n' +
    '- Type / anywhere for code blocks, headings, or to-dos.\n' +
    '- Drag the sidebar edge narrow to switch into compact vertical Tabs.\n' +
    '- Right-click any note or group for quick actions, nesting, Archive, and Send.\n' +
    '- Drop or paste photos directly onto the canvas to position them freely.';

  // Turkish first-launch welcome note (same tips)
  const DEFAULT_WELCOME_TITLE_TR = 'Byte Notes\'a Hoş Geldin';
  const DEFAULT_WELCOME_CONTENT_TR =
    'Sakin, klavye odaklı bir yazı alanı.\n\n' +
    'İpuçları:\n' +
    '- Yumuşak bir yeni satır geçişi için Enter\'a bas.\n' +
    '- Kod bloğu, başlık, yapılacaklar listesi ve daha fazlası için herhangi bir yere / yaz.\n' +
    '- Kenar çubuğunun kenarını daraltarak dikey sekmelere geç.\n' +
    '- Hızlı işlemler, iç içe gruplar, arşiv ve gönderme için bir not ya da gruba sağ tıkla.\n' +
    '- Fotoğrafları serbestçe yerleştirmek için doğrudan sayfaya sürükle ya da yapıştır.';
  const isWelcomeText = (title, content) => (title === DEFAULT_WELCOME_TITLE && content === DEFAULT_WELCOME_CONTENT) || (title === DEFAULT_WELCOME_TITLE_TR && content === DEFAULT_WELCOME_CONTENT_TR);

  // An id written by someone else (shared note) is only taken over when it is a plain one: never markup, a name the
  // app uses itself (the calendar's hidden note) or a JavaScript object's own property name
  function isSafeForeignId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(id) && id !== 'bn_calendar' && !(id in Object.prototype);
  }
  // Photos and files of a note are always data: URLs (anything else would load from, or run as, an outside address)
  function dataUrlOrEmpty(v) { return typeof v === 'string' && /^data:/i.test(v) ? v : ''; }

  function uid() {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') return global.crypto.randomUUID();
    if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
      const b = new Uint8Array(16);
      global.crypto.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    }
    return (Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)).slice(0, 24);
  }

  function defaultGroups() {
    return [
      { id: PERSONAL_GROUP_ID, name: '', parentId: null, order: 0, collapsed: false, icon: '', system: 'personal' },
      { id: ROOT_GROUP_ID, name: '', parentId: null, order: -1, collapsed: false, icon: '', system: 'root' }
    ];
  }

  // First launch only: Turkish system language -> 'tr', every other language -> 'en'.
  // After that the saved setting always wins.
  function detectDefaultLanguage() {
    try {
      const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || '']);
      const primary = String(langs[0] || '').toLowerCase();
      return primary === 'tr' || primary.startsWith('tr-') ? 'tr' : 'en';
    } catch (_) { return 'en'; }
  }

  // Default side margin of the note page: 20px on phones, 60px on desktop
  function defaultMarginX() {
    try {
      const ua = String((global.navigator && global.navigator.userAgent) || '');
      if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return 20;
      if (global.matchMedia && global.matchMedia('(pointer: coarse)').matches && (global.innerWidth || 1000) < 820) return 20;
    } catch (_) {}
    return 60;
  }

  function defaultState() {
    const now = new Date().toISOString();
    const welcomeId = uid();
    return {
      schemaVersion: 2,
      onboarded: false,
      mode: 'local',
      activeNoteId: welcomeId,
      sidebarCollapsed: false,
      sidebarWidth: 248,
      archiveCollapsed: true,
      compareCollapsed: false,
      compareIcon: 'svg:compare',
      notesIcon: 'svg:folder',
      calendarIcon: 'svg:calendar',
      activeCompareId: null,
      activeView: '',
      calendarCollapsed: false,
      notesCollapsed: false,
      compareJobs: [],
      pendingRemoteDeletes: [],
      pendingRemoteDriveDeletes: [],
      deletedNoteTombstones: {},
      deletedGroupTombstones: {},
      groups: defaultGroups(),
      settings: {
        language: detectDefaultLanguage(),
        theme: 'system',
        animationIntensity: 'full',
        alwaysOnTop: false,
        systemTray: true,
        closeBehavior: 'tray',       // 'tray' | 'exit'
        minimizeBehavior: 'taskbar', // 'taskbar' | 'tray'
        launchOnStartup: false,
        startupMode: 'normal',       // 'normal' | 'minimized' | 'tray'
        globalHotkey: 'Alt+Space',
        localFilePersistence: 'persist', // 'persist' | 'session'
      desktopNewNoteTag: 'local',      // desktop app: 'local' (#Local) | 'sync' (#GoogleDrive) for new notes
        showLineNumbers: false,
        showLineRules: false,
        lineRuleStyle: 'line', // 'line' | 'dots'
        lineRuleOpacity: 0.15, // 0.05 .. 1 (share of the note text color)
        wordWrap: true,
        wordWrapDefaultV2: true,
        pasteFormatMode: 'ask', // 'ask' | 'keep' | 'plain'
        typewriter: false,       // typewriter mode (a note can have its own value)
        typeSound: 'auto',       // 'auto' (typewriter mode only) | 'off' | sound pack id (typewriter.js)
        typeSoundVolume: 0.6,
        lampColor: 'warm',       // light of the typewriter mode: 'warm' | '#rrggbb'
        syncAfterEdit: true,
        syncDebounceSec: 5,
        syncIntervalMin: 1,
        androidBgSyncHours: 1,
        syncErrorPopupSec: 5,
        scrollMemoryMin: 5, // a note opened again within this many minutes returns to where it was scrolled
        email: { provider: 'gmail', customUrl: '', mode: 'text', format: 'txt', defaultTo: '' },
        widget: { theme: 'app', opacity: 0.75, fontSize: 15, showTitle: true }, // 'app' follows the app theme
        globalStyle: {
          bgStyle: 'white',
          fontFamily: "'Aptos', 'Inter', 'Segoe UI', sans-serif",
          fontColor: 'auto',
          fontSize: 15,
          lineHeight: 1.5,
          maxWidth: 2000,
          marginX: defaultMarginX(),
          cardGap: 5,
          acrylicBlur: 30,
          acrylicOpacity: 0.75,
          customBgDataUrl: '',
          customBgDriveId: '',
          customBgMime: '',
          customBgOpacity: 0.5,
          seasonalMode: 'auto'
        }
      },
      google: { clientId: '', clientSecret: '', accessToken: '', tokenExpiry: 0, name: '', email: '', picture: '', folderId: '', mediaFolderId: '', attachmentsFolderId: '', spreadsheetId: '', lastSyncAt: '' },
      localProfile: { name: '', email: '' },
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
          title: detectDefaultLanguage() === 'tr' ? DEFAULT_WELCOME_TITLE_TR : DEFAULT_WELCOME_TITLE,
          content: detectDefaultLanguage() === 'tr' ? DEFAULT_WELCOME_CONTENT_TR : DEFAULT_WELCOME_CONTENT,
          isDefaultWelcome: true,
          groupId: ROOT_GROUP_ID,
          folder: 'Personal',
          order: 0,
          bgStyle: null, customBgDataUrl: null, customBgOpacity: null, customBgDriveId: '', customBgMime: '', fontFamily: null, fontColor: null, fontSize: null,
          pinned: false, archived: false, deleted: false,
          icon: '',
          tags: [],
          media: [],
          attachments: [],
          reminders: [],
          grid: null,
          dirty: false,
          isLocalOnly: false,
          localFilePath: '',
          fileExt: '',
          isSessionEphemeral: false,
          sourceProvider: '', sourceExternalId: '', sourcePath: '',
          createdAt: now, updatedAt: now
        }
      ]
    };
  }

  let state = defaultState();
  const undoStack = [];
  const navHistory = [];
  let navIndex = -1;
  let saveTimer = null;

  function ensureSystemGroups(groups) {
    const arr = Array.isArray(groups) ? groups.filter((g) => g && g.id !== LOCAL_GROUP_ID) : [];
    if (!arr.some((g) => g.id === PERSONAL_GROUP_ID)) {
      arr.unshift({ id: PERSONAL_GROUP_ID, name: '', parentId: null, order: 0, collapsed: false, icon: '', system: 'personal' });
    }
    const root = arr.find((g) => g.id === ROOT_GROUP_ID);
    if (!root) arr.push({ id: ROOT_GROUP_ID, name: '', parentId: null, order: -1, collapsed: false, icon: '', system: 'root' });
    else { root.system = 'root'; root.parentId = null; }
    arr.forEach((g) => { if (typeof g.icon !== 'string') g.icon = ''; if (typeof g.name !== 'string') g.name = ''; if (typeof g.color !== 'string') g.color = ''; });
    return arr;
  }

  function findOrCreateGroupByName(name) {
    const clean = (name || '').trim();
    // Legacy / unnamed default group names map to the default group (unless a group is really called that)
    if (!clean || ((clean === 'Personal' || clean === 'Default') && !state.groups.some((g) => g.name === clean))) return PERSONAL_GROUP_ID;
    const existing = state.groups.find((g) => g.name.toLowerCase() === clean.toLowerCase());
    if (existing) return existing.id;
    const g = { id: 'grp_' + uid().slice(0, 8), name: clean, parentId: null, order: state.groups.length, collapsed: false };
    state.groups.push(g);
    return g.id;
  }

  function mergeDefaults(loaded) {
    const base = defaultState();
    if (!loaded || typeof loaded !== 'object') return base;
    const merged = Object.assign({}, base, loaded);
    merged.settings = Object.assign({}, base.settings, loaded.settings || {});
    if (merged.settings.language !== 'en' && merged.settings.language !== 'tr') merged.settings.language = base.settings.language;
    // 3.4: word wrap is on by default on every platform; existing installs are switched on once
    if (!(loaded.settings && loaded.settings.wordWrapDefaultV2)) {
      merged.settings.wordWrap = true;
      merged.settings.wordWrapDefaultV2 = true;
    }
    merged.settings.globalStyle = Object.assign({}, base.settings.globalStyle, (loaded.settings && loaded.settings.globalStyle) || {});
    merged.settings.email = Object.assign({}, base.settings.email, (loaded.settings && loaded.settings.email) || {});
    merged.settings.widget = Object.assign({}, base.settings.widget, (loaded.settings && loaded.settings.widget) || {});
    // 3.5.8: new defaults. Existing installs take a new default only where the old default was never changed.
    if (!merged.settings.defaultsV358) {
      const s = merged.settings, gs = s.globalStyle, w = s.widget;
      const swap = (obj, key, oldV, newV) => { if (obj[key] === oldV || obj[key] == null) obj[key] = newV; };
      swap(s, 'theme', 'dark', 'system');
      swap(s, 'lineRuleOpacity', 0.14, 0.15);
      swap(gs, 'bgStyle', 'acrylic', 'white');
      swap(gs, 'fontSize', 16, 15);
      swap(gs, 'lineHeight', 1.72, 1.7);
      swap(gs, 'marginX', 16, 15);
      swap(gs, 'acrylicBlur', 28, 30);
      swap(gs, 'acrylicOpacity', 0.62, 0.75);
      swap(gs, 'customBgOpacity', 0.45, 0.5);
      swap(w, 'opacity', 0.96, 0.85);
      swap(w, 'fontSize', 14, 15);
      s.defaultsV358 = true;
    }
    // 3.7.41: wider editor, platform-specific side margin, 1.5 line spacing (only where the old default was kept)
    if (!merged.settings.defaultsV3741) {
      const gs = merged.settings.globalStyle;
      const swap = (key, oldV, newV) => { if (gs[key] === oldV || gs[key] == null) gs[key] = newV; };
      swap('marginX', 15, defaultMarginX());
      swap('maxWidth', 1120, 2000);
      swap('lineHeight', 1.7, 1.5);
      swap('fontSize', 15, 15);
      merged.settings.defaultsV3741 = true;
    }
    if (merged.settings.theme === 'pixels') merged.settings.theme = 'system';
    merged.google = Object.assign({}, base.google, loaded.google || {});
    merged.plugins = Object.assign({}, base.plugins, loaded.plugins || {});
    Object.keys(base.plugins).forEach((k) => {
      merged.plugins[k] = Object.assign({}, base.plugins[k], (loaded.plugins && loaded.plugins[k]) || {});
    });
    merged.groups = ensureSystemGroups(loaded.groups);
    // 3.4.5: the default group has no fixed name (shown as Default / Varsayılan until the user renames it)
    if (!merged.settings.defaultGroupNameV1) {
      const pg = merged.groups.find((g) => g.id === PERSONAL_GROUP_ID);
      if (pg && pg.name === 'Personal') pg.name = '';
      merged.settings.defaultGroupNameV1 = true;
    }
    merged.pendingRemoteDeletes = Array.isArray(loaded.pendingRemoteDeletes) ? loaded.pendingRemoteDeletes : [];
    merged.pendingRemoteDriveDeletes = Array.isArray(loaded.pendingRemoteDriveDeletes) ? loaded.pendingRemoteDriveDeletes : [];
    merged.deletedNoteTombstones = (loaded.deletedNoteTombstones && typeof loaded.deletedNoteTombstones === 'object' && !Array.isArray(loaded.deletedNoteTombstones)) ? Object.assign({}, loaded.deletedNoteTombstones) : {};
    merged.deletedGroupTombstones = (loaded.deletedGroupTombstones && typeof loaded.deletedGroupTombstones === 'object' && !Array.isArray(loaded.deletedGroupTombstones)) ? Object.assign({}, loaded.deletedGroupTombstones) : {};
    merged.compareJobs = Array.isArray(loaded.compareJobs) ? loaded.compareJobs : [];
    if (!merged.compareIcon || typeof merged.compareIcon !== 'string') merged.compareIcon = 'svg:compare';
    if (!merged.notesIcon || typeof merged.notesIcon !== 'string') merged.notesIcon = 'svg:folder';
    if (!merged.calendarIcon || typeof merged.calendarIcon !== 'string') merged.calendarIcon = 'svg:calendar';
    merged.compareJobs.forEach((j) => { if (j && typeof j.icon !== 'string') j.icon = ''; });
    const isSyncLinked = loaded.mode === 'sync' && !!(loaded.google && (loaded.google.accessToken || loaded.google.spreadsheetId || loaded.google.lastSyncAt || loaded.google.clientId));
    if (!Array.isArray(merged.notes) || merged.notes.length === 0) {
      merged.notes = isSyncLinked ? [] : base.notes;
      if (isSyncLinked && !loaded.activeNoteId) merged.activeNoteId = null;
    } else {
      // Deduplicate notes by id (keeping newest updatedAt, preserving delete tombstones on tie)
      const dedup = new Map();
      for (const n of merged.notes) {
        if (!n || !n.id) continue;
        const prev = dedup.get(n.id);
        if (!prev) {
          dedup.set(n.id, n);
        } else {
          const prevTs = Date.parse(prev.updatedAt || 0) || 0;
          const nextTs = Date.parse(n.updatedAt || 0) || 0;
          if (nextTs > prevTs || (nextTs === prevTs && n.deleted && !prev.deleted)) {
            dedup.set(n.id, n);
          }
        }
      }
      merged.notes = Array.from(dedup.values());
    }

    // Migrate legacy notes seamlessly
    state = merged;
    const baseNow = new Date().toISOString();
    merged.notes.forEach((n, idx) => {
      if (!n.groupId || !merged.groups.some((g) => g.id === n.groupId)) {
        n.groupId = PERSONAL_GROUP_ID;
      }
      if (typeof n.order !== 'number') n.order = idx;
      if (typeof n.archived !== 'boolean') n.archived = false;
      if (typeof n.icon !== 'string') n.icon = '';
      if (!Array.isArray(n.tags)) n.tags = [];
      if (!Array.isArray(n.media)) n.media = [];
      if (!Array.isArray(n.attachments)) n.attachments = [];
      if (!Array.isArray(n.reminders)) n.reminders = [];
      if (n.grid === undefined) n.grid = null;
      if (!n.createdAt) n.createdAt = n.updatedAt || baseNow;
      if (!n.updatedAt) n.updatedAt = n.createdAt;
      if (typeof n.dirty !== 'boolean') n.dirty = false;
      if (typeof n.isLocalOnly !== 'boolean') n.isLocalOnly = false;
      if (typeof n.localFilePath !== 'string') n.localFilePath = '';
      if (typeof n.fileExt !== 'string') n.fileExt = '';
      if (typeof n.isSessionEphemeral !== 'boolean') n.isSessionEphemeral = false;
      if (typeof n.isDefaultWelcome !== 'boolean') n.isDefaultWelcome = false;
      n.versions = cleanVersions(n.versions);
    });
    return merged;
  }

  // Time stamp for a change made on this device: now, but always later than the state it changes. Devices' clocks
  // differ; with a plain "now", a change made here right after receiving a note from a phone whose clock runs ahead
  // looked older than that note, and the next sync put the note's previous state back.
  function laterThan(prevIso) { return new Date(Math.max(Date.now(), (Date.parse(prevIso || 0) || 0) + 1)).toISOString(); }

  // ---- Version history (3.7.2) ------------------------------------------------------------------------
  // Each note keeps its last VERSION_MAX earlier states (title, text, table, formatting), newest first.
  // A version is taken when the user leaves a note they changed (another note / view opened, app hidden or
  // closed): the state the note had when that visit's editing began is kept. Typing and the periodic
  // background sync never add versions. Also kept: the state before a restore, and this device's copy when
  // a sync replaces it with another device's text. Kept on the device and in the cloud row (merged both sides).
  const VERSION_MAX = 10;
  const sessionBase = new Map(); // noteId -> snapshot of the note when this visit's editing started
  function isEnvelopeText(t) { return typeof t === 'string' && t.startsWith('BNENC1:'); }
  function cloneVersionMedia(list) {
    if (!Array.isArray(list) || !list.length) return [];
    return list.filter((m) => m && typeof m === 'object' && (m.id || m.dataUrl || m.driveFileId)).map((m) => {
      const o = {
        id: String(m.id || uid('med')),
        x: Number(m.x) || 24, y: Number(m.y) || 24,
        width: Number(m.width) || 240, height: Number(m.height) || 180,
        zIndex: Number(m.zIndex) || 1,
        name: String(m.name || ''), mimeType: String(m.mimeType || 'image/png'),
        driveFileId: String(m.driveFileId || '')
      };
      if (m.behind) o.behind = true;
      if (m.locked) o.locked = true;
      if (dataUrlOrEmpty(m.dataUrl)) o.dataUrl = m.dataUrl;
      return o;
    });
  }
  function cloneVersionAttachments(list) {
    if (!Array.isArray(list) || !list.length) return [];
    return list.filter((a) => a && typeof a === 'object' && (a.id || a.name || a.driveFileId)).map((a) => {
      const o = {
        id: String(a.id || uid('att')),
        name: String(a.name || 'file'),
        mimeType: String(a.mimeType || 'application/octet-stream'),
        size: Number(a.size) || 0,
        driveFileId: String(a.driveFileId || '')
      };
      if (dataUrlOrEmpty(a.dataUrl)) o.dataUrl = a.dataUrl;
      return o;
    });
  }
  function cleanVersion(v) {
    if (!v || typeof v !== 'object') return null;
    const at = isNaN(Date.parse(v.at)) ? '' : String(v.at);
    if (!at) return null;
    const out = { at, title: String(v.title || ''), content: String(v.content || '') };
    if (v.grid && typeof v.grid === 'object' && Array.isArray(v.grid.sheets)) out.grid = v.grid;
    if (typeof v.richHtml === 'string' && v.richHtml && typeof v.richFor === 'string') { out.richHtml = v.richHtml; out.richFor = v.richFor; }
    const media = cloneVersionMedia(v.media);
    if (media.length) out.media = media;
    const attachments = cloneVersionAttachments(v.attachments);
    if (attachments.length) out.attachments = attachments;
    return out;
  }
  function versionSig(v) {
    const mSig = Array.isArray(v.media) && v.media.length ? v.media.map((m) => `${m.id}:${m.driveFileId || ''}:${m.x},${m.y},${m.width},${m.height}`).join(',') : '';
    const aSig = Array.isArray(v.attachments) && v.attachments.length ? v.attachments.map((a) => `${a.id}:${a.name}:${a.driveFileId || ''}:${a.size || 0}`).join(',') : '';
    return (v.title || '') + '\u0001' + (v.content || '') + '\u0001' + (v.grid ? JSON.stringify(v.grid) : '') + '\u0001' + mSig + '\u0001' + aSig;
  }
  // Newest first, one entry per distinct state, at most VERSION_MAX; same input -> same order on every device
  function cleanVersions(list) {
    const seen = new Set();
    const out = [];
    (Array.isArray(list) ? list : []).map(cleanVersion).filter(Boolean)
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : (versionSig(a) < versionSig(b) ? -1 : 1)))
      .forEach((v) => { const s = versionSig(v); if (!seen.has(s)) { seen.add(s); out.push(v); } });
    return out.slice(0, VERSION_MAX);
  }
  function snapshotOfNote(note, at) {
    const v = { at: at || note.updatedAt || note.createdAt || new Date().toISOString(), title: note.title || '', content: note.content || '' };
    if (note.grid) v.grid = JSON.parse(JSON.stringify(note.grid));
    if (note.richHtml && note.richFor && note.richHtml.length < 200000) { v.richHtml = note.richHtml; v.richFor = note.richFor; }
    const media = cloneVersionMedia(note.media);
    if (media.length) v.media = media;
    const attachments = cloneVersionAttachments(note.attachments);
    if (attachments.length) v.attachments = attachments;
    return v;
  }
  function versionable(note) { return !!(note && !note.isCompare && !isCalendarNote(note)); }
  // Adds a version (e.g. the state a sync is about to replace). Empty states and states already kept are skipped.
  function addNoteVersion(note, version, keepOld) {
    if (!versionable(note)) return false;
    const v = cleanVersion(version);
    if (!v || (!v.title.trim() && !v.content.trim() && !v.grid && !(v.media && v.media.length) && !(v.attachments && v.attachments.length))) return false;
    // A password-locked note never keeps readable text in its history
    if (isEnvelopeText(note.content) && !isEnvelopeText(v.content)) return false;
    const sig = versionSig(v);
    const list = Array.isArray(note.versions) ? note.versions : [];
    if (list.some((x) => versionSig(x) === sig)) return false;
    // A state from before "Clear previous versions" that is kept now, by an edit made after it, counts from now:
    // under its own older time the next sync would drop it together with the cleared ones
    const clearedTs = (syncedNote(note) && state.settings && state.settings.versionsClearedAt) ? (Date.parse(state.settings.versionsClearedAt) || 0) : 0;
    if (clearedTs && (Date.parse(v.at) || 0) <= clearedTs) v.at = new Date(Math.max(Date.now(), clearedTs + 1)).toISOString();
    while (list.some((x) => x.at === v.at)) {
      v.at = new Date((Date.parse(v.at) || Date.now()) + 1).toISOString();
    }
    note.versions = cleanVersions(list.concat([v]));
    // The copy a sync replaces can be older than ten newer versions: it is kept under the present time then,
    // otherwise the only copy of that text would be gone at once
    if (keepOld && !note.versions.some((x) => versionSig(x) === sig)) {
      v.at = new Date(Math.max(Date.now(), (Date.parse(list[0] && list[0].at) || 0) + 1)).toISOString();
      note.versions = cleanVersions(list.concat([v]));
    }
    return note.versions.some((x) => versionSig(x) === sig);
  }
  function syncedNote(n) { return !!n && ((n.share && n.share.sheetId) || (!n.isLocalOnly && !n.localFilePath)); }
  function mergeNoteVersions(note, otherList) {
    if (!versionable(note)) return false;
    const before = JSON.stringify(note.versions || []);
    let merged = cleanVersions((note.versions || []).concat(Array.isArray(otherList) ? otherList : []));
    // Shared notes carry isLocalOnly but travel through their shared sheet: the clear applies to them too
    const clearedTs = (syncedNote(note) && state.settings && state.settings.versionsClearedAt)
      ? (Date.parse(state.settings.versionsClearedAt) || 0) : 0;
    if (clearedTs > 0) merged = merged.filter((x) => (Date.parse((x && x.at) || 0) || 0) > clearedTs);
    if (isEnvelopeText(note.content)) merged = merged.filter((x) => isEnvelopeText(x.content));
    note.versions = merged;
    return JSON.stringify(merged) !== before;
  }
  function pruneSyncedVersionsBefore(isoTs) {
    const cut = Date.parse(isoTs || 0) || 0;
    if (!cut) return 0;
    let pruned = 0;
    (state.notes || []).forEach((n) => {
      if (!n || !syncedNote(n) || !Array.isArray(n.versions) || !n.versions.length) return;
      const next = n.versions.filter((v) => (Date.parse((v && v.at) || 0) || 0) > cut);
      if (next.length !== n.versions.length) {
        pruned += n.versions.length - next.length;
        n.versions = next;
      }
    });
    return pruned;
  }
  function getNoteVersions(id) {
    const n = getNoteById(id);
    if (!n) return [];
    const cur = versionSig(snapshotOfNote(n));
    return (n.versions || []).filter((v) => versionSig(v) !== cur);
  }
  // Called by updateNote before a text / title / table change is applied: remembers the state at the start
  // of this visit's editing (no version yet)
  function maybeSnapshotBeforeEdit(note) {
    if (!versionable(note) || sessionBase.has(note.id)) return;
    sessionBase.set(note.id, snapshotOfNote(note));
  }
  // The user left the note(s): a changed note keeps its pre-edit state as a version. keepId = the note still open.
  function commitNoteSessions(keepId) {
    let added = false, cloud = false;
    Array.from(sessionBase.keys()).forEach((id) => {
      if (id === keepId) return;
      const base = sessionBase.get(id); sessionBase.delete(id);
      const n = getNoteById(id);
      if (!n || !base || versionSig(base) === versionSig(snapshotOfNote(n))) return;
      if (addNoteVersion(n, base)) { added = true; if (!n.isLocalOnly && !n.localFilePath) cloud = true; }
    });
    if (added) { persist(); if (cloud) notifyCloudDirty(); }
    return added;
  }
  // Restore a version: overwrite the note (its current state is kept as a version first) or make a new note
  function restoreNoteVersion(id, at, mode, newTitle) {
    const n = getNoteById(id);
    const v = n && (n.versions || []).find((x) => x.at === at);
    if (!n || !v) return null;
    if (mode === 'copy') {
      const copy = createNote({
        title: newTitle || v.title, content: v.content, grid: v.grid || null, groupId: n.groupId === LOCAL_GROUP_ID ? undefined : n.groupId,
        isLocalOnly: !!(n.isLocalOnly || n.localFilePath || n.share),
        tags: (n.tags || []).filter((x) => /^(local|googledrive)$/i.test(String(x))),
        icon: n.icon || '', color: n.color || '', select: true
      });
      if (copy) {
        if (v.richHtml) { copy.richHtml = v.richHtml; copy.richFor = v.richFor || ''; }
        if (v.media && v.media.length) copy.media = cloneVersionMedia(v.media);
        if (v.attachments && v.attachments.length) copy.attachments = cloneVersionAttachments(v.attachments);
        persist();
      }
      return copy;
    }
    if (n.protectEdit) return null;
    addNoteVersion(n, snapshotOfNote(n, new Date().toISOString()));
    sessionBase.delete(n.id);
    updateNote(n.id, {
      title: v.title,
      content: v.content,
      grid: v.grid ? JSON.parse(JSON.stringify(v.grid)) : null,
      richHtml: v.richHtml || null,
      richFor: v.richFor || '',
      media: cloneVersionMedia(v.media),
      attachments: cloneVersionAttachments(v.attachments)
    }, { noVersion: true });
    if (!n.isLocalOnly) notifyCloudDirty();
    return n;
  }

  async function init() {
    const loaded = await global.BN_BRIDGE.loadPortableState();
    state = mergeDefaults(loaded);

    // Prune session-ephemeral opened local files on startup
    if (state.settings.localFilePersistence === 'session') {
      state.notes = state.notes.filter((n) => !n.isSessionEphemeral);
    }
    if (state.mode !== 'sync' && getActiveNotes().length === 0) {
      createNote({ title: '', content: '', groupId: ROOT_GROUP_ID, select: true });
    }
    const active = getActiveNote();
    if (active) { navHistory.length = 0; navHistory.push(active.id); navIndex = 0; }
    if (!loaded) persist(true);
    return state;
  }


  // ---- Calendar ---------------------------------------------------------------------------------
  // The calendar is a hidden note with a fixed id (so it syncs like any Drive note); its content is JSON:
  // { v: 1, items: [{ id, title, msg, start, next, repeat, every, active, u, del }] }
  //   start  = first occurrence (ISO), next = next due time (ISO), repeat = once|daily|weekly|monthly|yearly,
  //   every  = interval (every N days/weeks/...), u = last change (ISO, per-item merge), del = deleted:
  //   with was = in the trash (can be restored), without = gone for good (tombstone only).
  const CALENDAR_NOTE_ID = 'bn_calendar';
  // 'weekdays' = Mon–Fri, 'weekend' = Sat–Sun, 'days' = the week days listed in item.days (0 = Sunday … 6 = Saturday)
  const CAL_REPEATS = ['once', 'daily', 'weekdays', 'weekend', 'days', 'weekly', 'monthly', 'monthnth', 'yearly'];
  // 'monthnth': the nth (every = 1..4) week day (days[0], 0 = Sunday) of every month
  function nthWeekdayOf(y, m, nth, wd) {
    if (nth >= 5) { const last = new Date(y, m + 1, 0); return new Date(y, m, last.getDate() - ((last.getDay() - wd + 7) % 7)); }
    const first = new Date(y, m, 1);
    return new Date(y, m, 1 + ((wd - first.getDay() + 7) % 7) + (nth - 1) * 7);
  }
  function calDaySet(repeat, days) {
    if (repeat === 'weekdays') return [1, 2, 3, 4, 5];
    if (repeat === 'weekend') return [0, 6];
    if (repeat === 'days') return Array.isArray(days) && days.length ? days : null;
    return null;
  }
  const CAL_TOMBSTONE_DAYS = 90;
  const CAL_DONE_KEEP_MS = 365 * 86400000; // completed reminders stay in the calendar for a year
  function isCalendarNote(n) { return !!n && n.id === CALENDAR_NOTE_ID; }
  function cleanCalItem(x) {
    if (!x || typeof x.id !== 'string' || !x.id) return null;
    if (x.del) {
      // In the trash the reminder keeps its data ("was") until it is restored or the trash is emptied
      const was = x.was && typeof x.was === 'object' && !x.was.del ? cleanCalItem(Object.assign({}, x.was, { id: x.id })) : null;
      // wn = went to the trash together with its note (comes back together with it)
      return Object.assign({ id: x.id, del: true, u: String(x.u || '') }, was ? { was } : {}, was && x.wn ? { wn: true } : {});
    }
    const repeat = CAL_REPEATS.includes(x.repeat) ? x.repeat : 'once';
    let every = Math.max(1, Math.min(999, parseInt(x.every, 10) || 1));
    if (repeat === 'monthnth') every = Math.min(4, every);
    const start = isNaN(Date.parse(x.start)) ? new Date().toISOString() : new Date(x.start).toISOString();
    const next = isNaN(Date.parse(x.next)) ? start : new Date(x.next).toISOString();
    const out = { id: x.id, title: String(x.title || '').slice(0, 300), msg: String(x.msg || '').slice(0, 2000), start, next, repeat, every, active: x.active !== false, u: String(x.u || '') };
    if (x.firedU && !isNaN(Date.parse(x.firedU))) out.firedU = new Date(x.firedU).toISOString();
    // seen / done = the date whose notification was seen / closed (clicked, removed) on some device. Only kept while it
    // is about the date that rang last.
    ['seen', 'done'].forEach((k) => {
      const at = Date.parse(x[k] || '');
      if (at && at >= (Date.parse(out.firedU || '') || 0)) out[k] = new Date(at).toISOString();
    });
    if (x.alarm) out.alarm = true;
    if (x.skipShort && repeat === 'monthly') out.skipShort = true;
    if (typeof x.noteId === 'string' && x.noteId) out.noteId = x.noteId.slice(0, 120); // reminder set on a note
    if (repeat === 'monthnth') {
      const wd = parseInt(Array.isArray(x.days) ? x.days[0] : NaN, 10);
      out.days = [wd >= 0 && wd <= 6 ? wd : new Date(start).getDay()];
    }
    if (repeat === 'days') {
      const days = Array.from(new Set((Array.isArray(x.days) ? x.days : []).map((v) => parseInt(v, 10)).filter((v) => v >= 0 && v <= 6))).sort();
      if (days.length) out.days = days; else out.repeat = 'once';
      // Non-recurring "Specific days": fires on the chosen days of the first week only
      if (days.length && x.until && !isNaN(Date.parse(x.until))) out.until = new Date(x.until).toISOString();
    }
    return out;
  }
  function parseCalendar(raw) {
    let items = [];
    try { const o = JSON.parse(raw || ''); if (o && Array.isArray(o.items)) items = o.items.map(cleanCalItem).filter(Boolean); } catch (_) {}
    return items;
  }
  function serializeCalendar(items) {
    const cutoff = Date.now() - CAL_TOMBSTONE_DAYS * 86400000;
    const list = (items || []).map(cleanCalItem).filter((x) => x && !(x.del && !x.was && (Date.parse(x.u) || 0) < cutoff));
    list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return JSON.stringify({ v: 1, items: list });
  }
  // Per-item merge of two calendar contents (used when two devices changed the calendar between syncs):
  // the newer user edit/delete (u) wins, a delete wins a tie, and for equal user revisions the later
  // automatic fire state (firedU / next / deactivated) wins so auto-firing can never resurrect a delete.
  function mergeCalendarContent(aRaw, bRaw) {
    const out = new Map();
    const pick = (x) => {
      const old = out.get(x.id);
      choose(x);
      const win = out.get(x.id);
      if (!old || win.del) return;
      // "Seen" / "closed" from either copy stays, whichever copy wins
      const add = {};
      ['seen', 'done'].forEach((k) => { const v = Math.max(Date.parse(x[k] || '') || 0, Date.parse(old[k] || '') || 0); if (v) add[k] = new Date(v).toISOString(); });
      if (Object.keys(add).length) out.set(x.id, Object.assign({}, win, add));
    };
    const choose = (x) => {
      const cur = out.get(x.id);
      if (!cur) { out.set(x.id, x); return; }
      const tx = Date.parse(x.u) || 0, tc = Date.parse(cur.u) || 0;
      if (tx > tc) { out.set(x.id, x); return; }
      if (tx < tc) return;
      if (x.del && !cur.del) { out.set(x.id, x); return; }
      if (!x.del && cur.del) return;
      // Same delete, but an older app version dropped the data for the trash: keep the copy that has it
      if (x.del && cur.del && !!x.was !== !!cur.was) { if (x.was) out.set(x.id, x); return; }
      if (x.del && cur.del && !!x.wn !== !!cur.wn) { if (x.wn) out.set(x.id, x); return; }
      if (!x.del && !cur.del) {
        const fx = Date.parse(x.firedU || 0) || 0, fc = Date.parse(cur.firedU || 0) || 0;
        if (fx !== fc) { if (fx > fc) out.set(x.id, x); return; }
        const nx = Date.parse(x.next || 0) || 0, nc = Date.parse(cur.next || 0) || 0;
        if (x.active !== cur.active) { if (!x.active) out.set(x.id, x); return; }
        if (nx !== nc) { if (nx > nc) out.set(x.id, x); return; }
      }
      if (JSON.stringify(x) > JSON.stringify(cur)) out.set(x.id, x);
    };
    parseCalendar(aRaw).forEach(pick);
    parseCalendar(bRaw).forEach(pick);
    return serializeCalendar(Array.from(out.values()));
  }
  // A /poll line changed on two devices (two people voting at once): merge it field by field and voter by
  // voter against the common base, so no vote is lost; a real clash on one field keeps the newer side.
  const POLL_MERGE_RE = /^([ \t ]*\/(?:poll|anket|oylama)[ \t ]+)(\{.*\})[ \t ]*$/i;
  function mergePollLine(baseLine, aLine, bLine, aIsOlder) {
    const parse = (l) => { const m = POLL_MERGE_RE.exec(String(l || '')); if (!m) return null; try { const o = JSON.parse(m[2]); return o && typeof o === 'object' && Array.isArray(o.o) ? { head: m[1], o } : null; } catch (_) { return null; } };
    const A = parse(aLine), R = parse(bLine);
    if (!A || !R) return null;
    const B = parse(baseLine) || { o: {} };
    const win = aIsOlder ? R : A;
    const js = (v) => JSON.stringify(v === undefined ? null : v);
    const pick = (bv, av, rv, wv) => (js(av) === js(bv) ? rv : js(rv) === js(bv) ? av : wv);
    const out = {};
    ['q', 'o', 'm', 'c', 'p', 'x', 'e', 'by'].forEach((k) => {
      const v = pick(B.o[k], A.o[k], R.o[k], win.o[k]);
      if (v !== undefined) out[k] = v;
    });
    const bv = B.o.v || {}, av = A.o.v || {}, rv = R.o.v || {}, wv = win.o.v || {};
    const votes = {};
    new Set([...Object.keys(av), ...Object.keys(rv)]).forEach((k) => {
      const v = pick(bv[k], av[k], rv[k], wv[k] !== undefined ? wv[k] : (av[k] !== undefined ? av[k] : rv[k]));
      if (Array.isArray(v)) votes[k] = v;
    });
    out.v = votes;
    return win.head + JSON.stringify(out);
  }
  function lcsMatch(x, y) {
    const m = new Array(x.length).fill(-1);
    let s = 0, ex = x.length, ey = y.length;
    while (s < ex && s < ey && x[s] === y[s]) { m[s] = s; s++; }
    while (ex > s && ey > s && x[ex - 1] === y[ey - 1]) { ex--; ey--; m[ex] = ey; }
    const n1 = ex - s, n2 = ey - s;
    if (!n1 || !n2) return m;
    if (n1 * n2 > 4000000) return null;
    const w = n2 + 1, dp = new Uint32Array((n1 + 1) * w);
    for (let i = n1 - 1; i >= 0; i--) {
      for (let j = n2 - 1; j >= 0; j--) {
        dp[i * w + j] = x[s + i] === y[s + j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < n1 && j < n2) {
      if (x[s + i] === y[s + j]) { m[s + i] = s + j; i++; j++; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++;
      else j++;
    }
    return m;
  }
  // One spot of the merge that both copies changed (B = the common lines, A / R = the two copies' lines): what each
  // copy added, removed or rewrote is told apart line by line, so an edit on one device never removes the lines
  // the other one added next to it.
  function mergeSpot(B, A, R, aIsOlder, joinBoth) {
    const n = B.length;
    const like = (x, y) => {
      const max = Math.max(x.length, y.length), min = Math.min(x.length, y.length);
      if (!max) return 1;
      let p = 0, q = 0;
      while (p < min && x[p] === y[p]) p++;
      while (q < min - p && x[x.length - 1 - q] === y[y.length - 1 - q]) q++;
      return (p + q) / max;
    };
    const read = (X) => {
      const m = lcsMatch(B, X);
      if (!m) return null;
      const lines = new Array(n).fill(null), add = Array.from({ length: n + 1 }, () => []);
      let k = 0, px = 0;
      while (k <= n) {
        let e = k; while (e < n && m[e] < 0) e++;
        const ins = X.slice(px, e < n ? m[e] : X.length), run = e - k;
        if (!run) add[k].push(...ins);
        else {
          // rewritten lines are paired with the ones they look like, the rest is new (or removed)
          const small = Math.min(run, ins.length), span = Math.max(run, ins.length) - small;
          let best = 0, score = -1;
          for (let o = 0; o <= span; o++) {
            let sc = 0;
            for (let z = 0; z < small; z++) sc += ins.length >= run ? like(B[k + z], ins[o + z]) : like(B[k + o + z], ins[z]);
            if (sc > score + 1e-9) { score = sc; best = o; }
          }
          if (ins.length >= run) {
            add[k].push(...ins.slice(0, best));
            for (let z = 0; z < run; z++) lines[k + z] = ins[best + z];
            add[e].push(...ins.slice(best + run));
          } else for (let z = 0; z < small; z++) lines[k + best + z] = ins[z];
        }
        if (e < n) { lines[e] = B[e]; px = m[e] + 1; }
        k = e + 1;
        if (e >= n) break;
      }
      return { lines, add };
    };
    const a = read(A), r = read(R);
    if (!a || !r) return aIsOlder ? R : A;
    const out = [];
    for (let k = 0; k <= n; k++) {
      out.push(...joinBoth(a.add[k], r.add[k]));
      if (k === n) break;
      const x = B[k], la = a.lines[k], lr = r.lines[k];
      if (la === lr) { if (la !== null) out.push(la); }
      else if (la === x) { if (lr !== null) out.push(lr); }
      else if (lr === x) { if (la !== null) out.push(la); }
      else if (la === null || lr === null) out.push(la === null ? lr : la); // removed on one, rewritten on the other: the text stays
      else if (!x.trim()) out.push(...(aIsOlder ? [la, lr] : [lr, la]));
      else out.push(mergePollLine(x, la, lr, aIsOlder) || (aIsOlder ? lr : la));
    }
    return out;
  }
  // Line-based 3-way merge of a note's text that two devices changed since their common synced text (base).
  // Lines added on both sides at the same place (e.g. both typed into the same empty line, one of them
  // offline) are all kept: the older side's lines first, the newer side's lines moved below them. A line both
  // sides rewrote differently takes the newer text (the other copy stays in the version history).
  // Returns null when the texts are too large to compare.
  function mergeNoteText(baseRaw, aRaw, bRaw, aIsOlder) {
    const base = String(baseRaw || '').split('\n'), a = String(aRaw || '').split('\n'), b = String(bRaw || '').split('\n');
    const mA = lcsMatch(base, a), mB = lcsMatch(base, b);
    if (!mA || !mB) return null;
    const same = (x, y) => x.length === y.length && x.every((v, k) => v === y[k]);
    const isSubseq = (small, big) => { let k = 0; for (const v of big) { if (k < small.length && small[k] === v) k++; } return k === small.length; };
    const joinBoth = (A, R) => {
      if (!A.length || !R.length) return A.length ? A : R;
      const first = aIsOlder ? A : R, second = aIsOlder ? R : A;
      if (isSubseq(first, second)) return second;
      if (isSubseq(second, first)) return first;
      // blank lines left at the end of the spot go once, after both texts
      const trim = (x) => { const c = x.slice(), t = []; while (c.length && !c[c.length - 1].trim()) t.unshift(c.pop()); return [c, t]; };
      const [f, ft] = trim(first), [sc, st] = trim(second);
      return [...f, ...sc, ...(ft.length >= st.length ? ft : st)];
    };
    const out = [];
    let pb = 0, pa = 0, pr = 0;
    while (pb <= base.length) {
      let i = pb;
      while (i < base.length && !(mA[i] >= pa && mB[i] >= pr)) i++;
      const ea = i < base.length ? mA[i] : a.length, eb = i < base.length ? mB[i] : b.length;
      const B = base.slice(pb, i), A = a.slice(pa, ea), R = b.slice(pr, eb);
      if (same(A, B)) out.push(...R);
      else if (same(R, B) || same(A, R)) out.push(...A);
      else if (B.every((x) => !x.trim())) {
        // both sides wrote into the same (empty) place: keep everything, nothing is overwritten
        out.push(...joinBoth(A, R));
      } else out.push(...mergeSpot(B, A, R, aIsOlder, joinBoth));
      if (i >= base.length) break;
      out.push(base[i]);
      pb = i + 1; pa = ea + 1; pr = eb + 1;
    }
    return out.join('\n');
  }
  function stepCal(d, repeat, every, days, anchorDay, anchorH, anchorM, skipShort, untilIso) {
    const r = stepCalRaw(d, repeat, every, days, anchorDay, anchorH, anchorM, skipShort);
    const lim = untilIso ? Date.parse(untilIso) : NaN;
    return r && !isNaN(lim) && r.getTime() > lim ? null : r;
  }
  function stepCalRaw(d, repeat, every, days, anchorDay, anchorH, anchorM, skipShort) {
    const n = new Date(d.getTime());
    const set = calDaySet(repeat, days);
    const keepTime = () => { if (typeof anchorH === 'number' && typeof anchorM === 'number') n.setHours(anchorH, anchorM, 0, 0); };
    if (set) { for (let i = 0; i < 7; i++) { n.setDate(n.getDate() + 1); if (set.includes(n.getDay())) { keepTime(); return n; } } return null; }
    if (repeat === 'monthnth') {
      const wd = Array.isArray(days) && days.length ? days[0] : n.getDay();
      const h = typeof anchorH === 'number' ? anchorH : n.getHours(), mi = typeof anchorM === 'number' ? anchorM : n.getMinutes();
      for (let k = 0; k < 3; k++) {
        const c = nthWeekdayOf(n.getFullYear(), n.getMonth() + k, every, wd);
        c.setHours(h, mi, 0, 0);
        if (c.getTime() > d.getTime()) return c;
      }
      return null;
    }
    if (repeat === 'daily') { n.setDate(n.getDate() + every); keepTime(); }
    else if (repeat === 'weekly') { n.setDate(n.getDate() + 7 * every); keepTime(); }
    else if (repeat === 'monthly' || repeat === 'yearly') {
      const wantDay = anchorDay || n.getDate();
      const stepMonths = repeat === 'monthly' ? every : 12 * every;
      let targetMonth = n.getMonth() + stepMonths;
      let tries = 0;
      while (tries++ < 48) {
        n.setDate(1);
        n.setMonth(targetMonth);
        const maxDay = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
        if (skipShort && repeat === 'monthly' && wantDay > maxDay) {
          targetMonth = n.getMonth() + stepMonths;
          continue;
        }
        n.setDate(Math.min(wantDay, maxDay));
        keepTime();
        return n;
      }
      return null;
    } else return null;
    return n;
  }
  // First occurrence: for week-day repeats, the start day itself only counts if it is one of the chosen days
  function firstCal(it) {
    const d = new Date(it.start);
    if (it.repeat === 'monthnth') {
      const c = nthWeekdayOf(d.getFullYear(), d.getMonth(), it.every, (it.days || [d.getDay()])[0]);
      c.setHours(d.getHours(), d.getMinutes(), 0, 0);
      return c.getTime() >= d.getTime() ? c : stepCal(d, it.repeat, it.every, it.days, d.getDate(), d.getHours(), d.getMinutes());
    }
    const set = calDaySet(it.repeat, it.days);
    return set && !set.includes(d.getDay()) ? stepCal(d, it.repeat, it.every, it.days, d.getDate(), d.getHours(), d.getMinutes()) : d;
  }
  // Display date for editing: the next upcoming occurrence of an active repeating reminder (or its start date if one-time/past).
  function nextCalendarDate(item, nowMs) {
    const it = cleanCalItem(item);
    if (!it) return null;
    if (it.active === false || it.repeat === 'once') return new Date(it.start);
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    const startDate = new Date(it.start);
    let d = new Date(it.next);
    if (isNaN(d.getTime())) d = new Date(it.start);
    let guard = 0;
    while (d && d.getTime() <= now && guard++ < 5000) {
      d = stepCal(d, it.repeat, it.every, it.days, startDate.getDate(), startDate.getHours(), startDate.getMinutes(), !!it.skipShort, it.until);
    }
    return d || new Date(it.next || it.start);
  }
  // Occurrences of an item between fromMs and toMs (for drawing the month grid)
  function calendarOccurrences(item, fromMs, toMs) {
    const it = cleanCalItem(item);
    if (!it || it.del) return [];
    const out = [];
    const startDate = new Date(it.start);
    const anchorDay = startDate.getDate();
    const anchorH = startDate.getHours();
    const anchorM = startDate.getMinutes();
    let d = firstCal(it);
    // Fast-forward long-running repeating schedules directly to just before fromMs so old daily reminders never vanish
    if (d && d.getTime() < fromMs && it.repeat !== 'once') {
      const targetStart = new Date(fromMs);
      if (it.repeat === 'daily' || it.repeat === 'weekly') {
        const stepDays = it.repeat === 'daily' ? it.every : 7 * it.every;
        const diffDays = Math.floor((fromMs - d.getTime()) / 86400000);
        const skips = Math.max(0, Math.floor(diffDays / stepDays) - 1);
        if (skips > 0) { d = new Date(d.getTime()); d.setDate(d.getDate() + skips * stepDays); d.setHours(anchorH, anchorM, 0, 0); }
      } else if (calDaySet(it.repeat, it.days)) {
        const diffDays = Math.floor((fromMs - d.getTime()) / 86400000);
        if (diffDays > 14) {
          d = new Date(d.getTime());
          d.setDate(d.getDate() + (diffDays - 8));
          d.setHours(anchorH, anchorM, 0, 0);
        }
      } else if (it.repeat === 'monthly' || it.repeat === 'yearly') {
        const stepMonths = it.repeat === 'monthly' ? it.every : 12 * it.every;
        const monthDiff = (targetStart.getFullYear() - d.getFullYear()) * 12 + (targetStart.getMonth() - d.getMonth());
        const skips = Math.max(0, Math.floor(monthDiff / stepMonths) - 1);
        if (skips > 0) {
          d = new Date(d.getTime());
          const targetMonth = d.getMonth() + skips * stepMonths;
          d.setDate(1);
          d.setMonth(targetMonth);
          const maxDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
          if (it.skipShort && it.repeat === 'monthly' && anchorDay > maxDay) {
            d.setHours(anchorH, anchorM, 0, 0);
            d = stepCal(d, it.repeat, it.every, it.days, anchorDay, anchorH, anchorM, true, it.until);
          } else {
            d.setDate(Math.min(anchorDay, maxDay));
            d.setHours(anchorH, anchorM, 0, 0);
          }
        }
      }
    }
    let guard = 0;
    while (d && d.getTime() <= toMs && guard++ < 2000) {
      if (d.getTime() >= fromMs) out.push(new Date(d.getTime()));
      d = stepCal(d, it.repeat, it.every, it.days, anchorDay, anchorH, anchorM, !!it.skipShort, it.until);
    }
    return out;
  }
  function getCalendarNote(create) {
    let n = state.notes.find(isCalendarNote) || null;
    if (!n && create) {
      n = createNote({ id: CALENDAR_NOTE_ID, title: 'Calendar', content: serializeCalendar([]), groupId: PERSONAL_GROUP_ID, isLocalOnly: false, select: false, tags: [] });
    }
    if (n && n.deleted) n.deleted = false;
    return n;
  }
  function getCalendarItems(includeDeleted) {
    const n = getCalendarNote(false);
    const items = n ? parseCalendar(n.content) : [];
    // A reminder set on a note that is in the trash is not shown and does not ring
    return includeDeleted ? items : items.filter((x) => !x.del && !(x.noteId && isNoteInTrash(x.noteId)));
  }
  function isNoteInTrash(noteId) { const n = getNoteById(noteId); return !!(n && n.deleted); }
  function saveCalendarItems(items) {
    const n = getCalendarNote(true);
    updateNote(n.id, { content: serializeCalendar(items), dirty: false });
    if (!n.isLocalOnly) notifyCloudDirty();
    return n;
  }
  function upsertCalendarItem(item) {
    const items = getCalendarItems(true);
    const known = item && item.id ? items.find((x) => x.id === item.id) : null;
    const it = cleanCalItem(Object.assign({ id: 'cal_' + uid().slice(0, 10) }, item, { u: laterThan(known && known.u) }));
    if (!it) return null;
    const idx = items.findIndex((x) => x.id === it.id);
    const prev = idx >= 0 ? items[idx] : null;
    const sameSchedule = !!(prev && !prev.del && prev.start === it.start && prev.repeat === it.repeat && prev.every === it.every && !!prev.skipShort === !!it.skipShort && JSON.stringify(prev.days || []) === JSON.stringify(it.days || []));
    if (sameSchedule) {
      it.next = prev.next;
      it.active = (item && typeof item.active === 'boolean' && prev.active !== false) ? item.active : prev.active;
      if (prev.firedU) it.firedU = prev.firedU;
      if (prev.seen) it.seen = prev.seen;
      if (prev.done) it.done = prev.done;
    } else {
      // A changed start date/time or repeat resets the next due time to the first occurrence after now
      const startDate = new Date(it.start);
      const anchorDay = startDate.getDate();
      const anchorH = startDate.getHours();
      const anchorM = startDate.getMinutes();
      let next = firstCal(it) || new Date(it.start);
      let guard = 0;
      while (next && next.getTime() < Date.now() - 60000 && it.repeat !== 'once' && guard++ < 5000) next = stepCal(next, it.repeat, it.every, it.days, anchorDay, anchorH, anchorM, !!it.skipShort, it.until);
      it.next = (next || new Date(it.start)).toISOString();
      it.active = it.repeat !== 'once' || Date.parse(it.start) > Date.now() - 60000 ? (item.active !== false) : false;
    }
    if (idx >= 0) items[idx] = it; else items.push(it);
    saveCalendarItems(items);
    return it;
  }
  // A deleted reminder goes to the trash (also a past one); it is erased when the trash is emptied
  function deleteCalendarItem(id) {
    const items = getCalendarItems(true).map((x) => (x.id === id && !x.del ? { id, del: true, u: laterThan(x.u), was: x } : x));
    saveCalendarItems(items);
  }
  // Newest delete first; at = when it was deleted
  function getTrashCalendarItems() {
    // (reminders that went with their note are not listed on their own while that note is in the trash)
    return getCalendarItems(true).filter((x) => x.del && x.was && !(x.wn && isNoteInTrash(x.was.noteId))).map((x) => ({ id: x.id, at: x.u, item: x.was }))
      .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  }
  function restoreCalendarItem(id) {
    const cur = getCalendarItems(true).find((x) => x.id === id && x.del && x.was);
    if (!cur) return null;
    const it = skipMissedDates(Object.assign({}, cur.was, { u: laterThan(cur.u) }));
    saveCalendarItems(getCalendarItems(true).map((x) => (x.id === id ? it : x)));
    return it;
  }
  function skipMissedDates(it) {
    // Dates that went by in the trash are skipped silently: a repeating reminder goes on with its next date,
    // a one-time reminder whose time has passed comes back as a past one
    const now = Date.now(), start = new Date(it.start);
    let d = new Date(it.next), guard = 0;
    while (it.active !== false && d && d.getTime() <= now && guard++ < 5000) d = stepCal(d, it.repeat, it.every, it.days, start.getDate(), start.getHours(), start.getMinutes(), !!it.skipShort, it.until);
    if (it.active !== false) { if (d) it.next = d.toISOString(); else it.active = false; }
    return it;
  }
  // Reminders set on a note follow it: to the trash, back from it, and away for good
  function mapNoteReminders(noteId, fn) {
    if (!noteId || !getCalendarNote(false)) return 0;
    let n = 0;
    const items = getCalendarItems(true).map((x) => { const y = fn(x); if (y !== x) n++; return y; });
    if (n) saveCalendarItems(items);
    return n;
  }
  function trashNoteReminders(noteId) {
    return mapNoteReminders(noteId, (x) => (!x.del && x.noteId === noteId ? { id: x.id, del: true, u: laterThan(x.u), was: x, wn: true } : x));
  }
  function restoreNoteReminders(noteId) {
    return mapNoteReminders(noteId, (x) => {
      if (x.del) return x.wn && x.was && x.was.noteId === noteId ? skipMissedDates(Object.assign({}, x.was, { u: laterThan(x.u) })) : x;
      // note trashed by an older app version: its reminder was only hidden
      if (x.noteId !== noteId || x.active === false || Date.parse(x.next) > Date.now()) return x;
      return skipMissedDates(Object.assign({}, x, { u: laterThan(x.u) }));
    });
  }
  function purgeNoteReminders(noteId) {
    return mapNoteReminders(noteId, (x) => ((x.del ? x.wn && x.was && x.was.noteId === noteId : x.noteId === noteId) ? { id: x.id, del: true, u: laterThan(x.u) } : x));
  }
  // Completed reminders are erased a year after they rang (or after their last edit, if that was later)
  function expireDoneCalendarItems(nowMs) {
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    if (!getCalendarNote(false)) return 0;
    let n = 0;
    const items = getCalendarItems(true).map((x) => {
      if (x.del || x.active !== false) return x;
      const doneAt = Math.max(Date.parse(x.next) || 0, Date.parse(x.firedU || 0) || 0, Date.parse(x.u || 0) || 0);
      if (!doneAt || now - doneAt < CAL_DONE_KEEP_MS) return x;
      n++;
      return { id: x.id, del: true, u: laterThan(x.u) };
    });
    if (n) saveCalendarItems(items);
    return n;
  }
  // Erases deleted reminders for good (one, or the whole trash): only the id stays, so other devices erase them too
  function purgeCalendarTrash(id) {
    if (!getCalendarItems(true).some((x) => x.del && x.was && (!id || x.id === id))) return 0;
    let n = 0;
    const items = getCalendarItems(true).map((x) => {
      if (!x.del || !x.was || (id && x.id !== id)) return x;
      n++;
      return { id: x.id, del: true, u: laterThan(x.u) };
    });
    saveCalendarItems(items);
    return n;
  }
  // Returns the items due now and moves each to its next occurrence (or deactivates a one-time item).
  function takeDueCalendarItems(nowMs) {
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    const items = getCalendarItems(true);
    const due = [];
    items.forEach((x) => {
      if (x.del || x.active === false || (x.noteId && isNoteInTrash(x.noteId))) return;
      const at = Date.parse(x.next);
      if (isNaN(at) || at > now) return;
      const copy = Object.assign({}, x);
      due.push(copy);
      const startDate = new Date(x.start || at);
      const anchorDay = startDate.getDate();
      const anchorH = startDate.getHours();
      const anchorM = startDate.getMinutes();
      let d = new Date(at), last = at, guard = 0;
      while (d && d.getTime() <= now && guard++ < 5000) { last = d.getTime(); d = stepCal(d, x.repeat, x.every, x.days, anchorDay, anchorH, anchorM, !!x.skipShort, x.until); }
      if (d) x.next = d.toISOString(); else x.active = false;
      // Fire stamp = the date that rang last. Separate from user edit/delete `u`, so auto-firing never resurrects a
      // deleted item; the other devices see from it that a date rang, also when `next` has already moved on.
      x.firedU = new Date(Math.max((Date.parse(x.firedU || 0) || 0) + 1, last)).toISOString();
      copy.firedU = x.firedU; copy.rangAt = last;
    });
    if (due.length) saveCalendarItems(items);
    return due;
  }
  // A reminder's notification of the date `at` was seen ('seen') or clicked / removed ('done') here. Synced, so the
  // other devices do not bring it again. list = [{ id, at, state }]; returns how many reminders changed.
  function markReminders(list) {
    const items = getCalendarItems(true);
    let n = 0;
    (list || []).forEach((m) => {
      const it = items.find((x) => x.id === m.id), at = Number(m.at) || 0;
      if (!it || it.del || !at) return;
      let changed = false;
      (m.state === 'done' ? ['seen', 'done'] : ['seen']).forEach((k) => {
        if (at > (Date.parse(it[k] || '') || 0) && at >= (Date.parse(it.firedU || '') || 0)) { it[k] = new Date(at).toISOString(); changed = true; }
      });
      if (changed) n++;
    });
    if (n) saveCalendarItems(items);
    return n;
  }
  function openCalendar() {
    commitNoteSessions(null);
    state.activeCompareId = null;
    state.activeView = 'calendar';
    persist();
  }

  function getState() { return state; }
  function notifyCloudDirty() {
    if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.markLocalDirty === 'function') {
      global.BN_GOOGLE_SYNC.markLocalDirty();
    }
  }

  function persist(immediate) {
    if (saveTimer) clearTimeout(saveTimer);
    if (typeof global.BN_SCHEDULE_SYNC_ANDROID_REMINDERS === 'function') {
      global.BN_SCHEDULE_SYNC_ANDROID_REMINDERS(!!immediate);
    }
    if (immediate) return Promise.resolve(global.BN_BRIDGE.savePortableState(state));
    saveTimer = setTimeout(() => global.BN_BRIDGE.savePortableState(state), 180);
    return Promise.resolve();
  }

  // The calendar note is never listed as a note (it is shown as the Calendar section instead)
  function getActiveNotes() { return state.notes.filter((n) => !n.deleted && !n.archived && !isCalendarNote(n)); }
  function getArchivedNotes() { return state.notes.filter((n) => !n.deleted && n.archived && !isCalendarNote(n)); }
  function getTrashNotes() { return state.notes.filter((n) => n.deleted && !isCalendarNote(n)); }
  function getNoteById(id) { return state.notes.find((n) => n.id === id) || null; }

  // Empty canvas (app start): no note is open until the user picks or creates one.
  // Local-only draft customizations live in localStorage until content/media starts a real note.
  const BLANK_DRAFT_KEY = 'bytenotes_blank_draft_style_v1';
  const BLANK_DRAFT_KEYS = ['bgStyle', 'customBgDataUrl', 'customBgOpacity', 'customBgMime', 'fontFamily', 'fontColor', 'fontSize', 'lineRuleStyle', 'showLineNumbers', 'wordWrap', 'cmdOpacity', 'typewriter', 'typeSound', 'lampColor', 'pinned'];
  let blankDraftStyle = {};
  (function loadBlankDraftStyle() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(BLANK_DRAFT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          BLANK_DRAFT_KEYS.forEach((k) => {
            if (parsed[k] !== undefined && parsed[k] !== null && parsed[k] !== '') blankDraftStyle[k] = parsed[k];
          });
        }
      }
    } catch (_) { blankDraftStyle = {}; }
  })();

  function saveBlankDraftStyle() {
    try {
      if (!global.localStorage) return;
      if (Object.keys(blankDraftStyle).length) global.localStorage.setItem(BLANK_DRAFT_KEY, JSON.stringify(blankDraftStyle));
      else global.localStorage.removeItem(BLANK_DRAFT_KEY);
    } catch (_) {}
  }

  let blankCanvas = false;
  function isBlankCanvas() { return !!(blankCanvas && !state.activeNoteId); }
  function getBlankDraftStyle() { return Object.assign({}, blankDraftStyle); }
  function hasBlankDraftCustomizations() {
    return BLANK_DRAFT_KEYS.some((k) => {
      const v = blankDraftStyle[k];
      if (k === 'pinned') return v === true;
      if (k === 'showLineNumbers' || k === 'wordWrap' || k === 'typewriter') return typeof v === 'boolean';
      return v !== undefined && v !== null && v !== '';
    });
  }
  function updateBlankDraftStyle(patch) {
    if (!patch || typeof patch !== 'object') return getBlankDraftStyle();
    BLANK_DRAFT_KEYS.forEach((k) => {
      if (!Object.prototype.hasOwnProperty.call(patch, k)) return;
      const v = patch[k];
      if (v === null || v === undefined || v === '' || (k === 'pinned' && !v)) delete blankDraftStyle[k];
      else blankDraftStyle[k] = v;
    });
    saveBlankDraftStyle();
    return getBlankDraftStyle();
  }
  function resetBlankDraftStyle() {
    blankDraftStyle = {};
    saveBlankDraftStyle();
  }
  function consumeBlankDraftStyle() {
    const copy = getBlankDraftStyle();
    resetBlankDraftStyle();
    return copy;
  }

  function clearSelection() {
    commitNoteSessions(null);
    blankCanvas = true;
    state.activeNoteId = null;
    state.activeCompareId = null;
    if (state.activeView === 'calendar') state.activeView = '';
  }

  function getActiveNote() {
    if (blankCanvas && !state.activeNoteId) return null;
    let note = state.notes.find((n) => n.id === state.activeNoteId && !n.deleted && !isCalendarNote(n));
    if (!note) {
      note = state.notes.find((n) => !n.deleted && !n.archived && !isCalendarNote(n)) || state.notes.find((n) => !n.deleted && !isCalendarNote(n));
      if (note) state.activeNoteId = note.id;
    }
    return note || null;
  }

  function selectNote(id, pushHistory) {
    const note = state.notes.find((n) => n.id === id && !n.deleted && !isCalendarNote(n));
    if (!note) return null;
    blankCanvas = false;
    commitNoteSessions(note.id);
    state.activeNoteId = note.id;
    state.activeView = '';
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

  // Group helpers
  function getGroupById(id) { return state.groups.find((g) => g.id === id) || null; }
  function getGroupName(id) { const g = getGroupById(id); return g ? (g.name || 'Default') : 'Default'; }

  function createGroup(name, parentId) {
    const clean = (name || '').trim();
    if (!clean) return null;
    const siblings = state.groups.filter((g) => (g.parentId || null) === (parentId || null));
    const grp = { id: 'grp_' + uid().slice(0, 8), name: clean, parentId: parentId || null, order: siblings.length, collapsed: false, icon: '', updatedAt: new Date().toISOString() };
    state.groups.push(grp);
    if (state.deletedGroupTombstones && state.deletedGroupTombstones[grp.id]) delete state.deletedGroupTombstones[grp.id];
    notifyCloudDirty();
    persist();
    return grp;
  }

  function renameGroup(id, newName) {
    const g = getGroupById(id);
    const clean = (newName || '').trim();
    // The default group can be renamed (empty = back to the localized default name); it can never be deleted
    if (!g || (!clean && !g.system)) return null;
    g.name = clean;
    g.updatedAt = laterThan(g.updatedAt);
    state.notes.forEach((n) => { if (n.groupId === id) n.folder = getGroupName(id); });
    notifyCloudDirty();
    persist();
    return g;
  }

  function isDescendantGroup(potentialChildId, ancestorId) {
    let cur = getGroupById(potentialChildId);
    let guard = 0;
    while (cur && guard++ < 32) {
      if (cur.id === ancestorId) return true;
      cur = cur.parentId ? getGroupById(cur.parentId) : null;
    }
    return false;
  }

  function moveGroup(dragId, targetId, position) {
    const drag = getGroupById(dragId);
    const target = getGroupById(targetId);
    if (!drag || !target || dragId === targetId) return false;
    if (position === 'inside') {
      if (isDescendantGroup(targetId, dragId)) return false; // prevent cycles
      drag.parentId = target.id;
      drag.order = state.groups.filter((g) => g.parentId === target.id && g.id !== dragId).length;
    } else {
      const newParent = target.parentId || null;
      if (newParent && isDescendantGroup(newParent, dragId)) return false;
      drag.parentId = newParent;
      const siblings = state.groups
        .filter((g) => (g.parentId || null) === newParent && g.id !== dragId)
        .sort((a, b) => a.order - b.order);
      const tIdx = siblings.findIndex((g) => g.id === targetId);
      const insertAt = position === 'above' ? Math.max(0, tIdx) : tIdx + 1;
      siblings.splice(insertAt, 0, drag);
      siblings.forEach((g, idx) => { g.order = idx; });
    }
    drag.updatedAt = laterThan(drag.updatedAt);
    notifyCloudDirty();
    persist();
    return true;
  }

  function deleteGroup(id) {
    const g = getGroupById(id);
    if (!g || g.system) return false;
    const fallbackParent = g.parentId || PERSONAL_GROUP_ID;
    const delAt = laterThan(g.updatedAt);
    if (!state.deletedGroupTombstones || typeof state.deletedGroupTombstones !== 'object') state.deletedGroupTombstones = {};
    state.deletedGroupTombstones[id] = delAt;
    state.groups.forEach((child) => { if (child.parentId === id) { child.parentId = g.parentId || null; child.updatedAt = laterThan(child.updatedAt); } });
    state.notes.forEach((n) => { if (n.groupId === id) { n.groupId = fallbackParent; n.folder = getGroupName(fallbackParent); } });
    state.groups = state.groups.filter((x) => x.id !== id);
    notifyCloudDirty();
    persist();
    return true;
  }

  function toggleGroupCollapsed(id) {
    const g = getGroupById(id);
    if (!g) return;
    g.collapsed = !g.collapsed;
    persist();
  }

  function createNote(opts) {
    const now = new Date().toISOString();
    const o = opts || {};
    const groupId = o.groupId && getGroupById(o.groupId) ? o.groupId : (o.folder && o.folder !== 'Local' ? findOrCreateGroupByName(o.folder) : PERSONAL_GROUP_ID);
    const inGroup = state.notes.filter((n) => n.groupId === groupId && !n.deleted);
    const minOrder = inGroup.length ? Math.min(...inGroup.map((n) => n.order || 0)) - 1 : 0;
    let noteId = o.id || uid();
    if (state.notes.some((n) => n && n.id === noteId)) noteId = uid();
    const note = {
      id: noteId,
      title: o.title || '',
      content: o.content || '',
      groupId,
      folder: getGroupName(groupId),
      order: typeof o.order === 'number' ? o.order : minOrder,
      bgStyle: o.bgStyle || null, customBgDataUrl: o.customBgDataUrl || null, customBgOpacity: o.customBgOpacity != null ? Number(o.customBgOpacity) : null, customBgDriveId: o.customBgDriveId || '', customBgMime: o.customBgMime || '', fontFamily: o.fontFamily || null, fontColor: o.fontColor || null, fontSize: o.fontSize || null,
      lineRuleStyle: (o.lineRuleStyle === 'none' || o.lineRuleStyle === 'line' || o.lineRuleStyle === 'dots') ? o.lineRuleStyle : null,
      showLineNumbers: typeof o.showLineNumbers === 'boolean' ? o.showLineNumbers : null,
      wordWrap: typeof o.wordWrap === 'boolean' ? o.wordWrap : null,
      // written only when the note has its own value (no empty field on every note)
      ...(cmdOpacityOrNull(o.cmdOpacity) != null ? { cmdOpacity: cmdOpacityOrNull(o.cmdOpacity) } : {}),
      ...ownTypeFields(o),
      pinned: !!o.pinned,
      archived: !!o.archived,
      deleted: false,
      icon: typeof o.icon === 'string' ? o.icon : '',
      color: typeof o.color === 'string' ? o.color : '',
      tags: Array.isArray(o.tags) ? o.tags.slice() : [],
      media: Array.isArray(o.media) ? o.media.slice() : [],
      attachments: Array.isArray(o.attachments) ? o.attachments.slice() : [],
      reminders: Array.isArray(o.reminders) ? o.reminders.slice() : [],
      grid: o.grid ? JSON.parse(JSON.stringify(o.grid)) : null,
      dirty: !!o.dirty,
      // Desktop app: new notes start Local (no GoogleDrive/sync tag, never auto-synced) until the
      // user adds a sync-service tag such as #GoogleDrive. Callers can still pass isLocalOnly explicitly.
      isLocalOnly: typeof o.isLocalOnly === 'boolean' ? o.isLocalOnly : desktopNewNotesLocal(),
      localFilePath: o.localFilePath || '',
      fileExt: o.fileExt || '',
      encoding: typeof o.encoding === 'string' ? o.encoding : '',
      isSessionEphemeral: !!o.isSessionEphemeral,
      sourceProvider: o.sourceProvider || '',
      sourceExternalId: o.sourceExternalId || '',
      sourcePath: o.sourcePath || '',
      createdAt: o.createdAt || now,
      updatedAt: o.updatedAt || now
    };
    // Desktop default-local notes are created with the #Local tag (the sync-service tag the user can swap later)
    // (Settings > Desktop > "Default tag for new notes" = Sync creates them as #GoogleDrive notes instead)
    const desktopDefault = typeof o.isLocalOnly !== 'boolean' && !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
    if (desktopDefault && !note.tags.some((x) => /^(local|googledrive)$/i.test(String(x)))) note.tags.push(note.isLocalOnly ? 'Local' : 'GoogleDrive');
    state.notes.unshift(note);
    if (o.select !== false) selectNote(note.id, true);
    if (!note.isLocalOnly && !note.isCompare) notifyCloudDirty();
    persist();
    return note;
  }

  function valuesEqual(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a === 'object' && typeof b === 'object') {
      try { return JSON.stringify(a) === JSON.stringify(b); } catch (_) { return false; }
    }
    return false;
  }

  const PROTECTED_EDIT_KEYS = ['title', 'content', 'richHtml', 'richFor', 'media', 'attachments', 'grid'];
  const GRID_ANCHOR_RE = /^[ \t]*\/(?:grid|table|tablo|excel)[ \t]*$/im;
  function updateNote(id, patch, opts) {
    const note = getNoteById(id);
    if (!note || !patch || typeof patch !== 'object') return note || null;
    const cleanPatch = Object.assign({}, patch);
    // createdAt is immutable once set
    if (note.createdAt) delete cleanPatch.createdAt;
    // "Protect from editing": the text, title, photos, files and table stay as they are
    // (pin, colour, group, tags, protection flags… can still change)
    if (note.protectEdit && !(opts && opts.ignoreProtect)) {
      PROTECTED_EDIT_KEYS.forEach((k) => { delete cleanPatch[k]; });
      if (!Object.keys(cleanPatch).length) return note;
    }
    // The "/grid" line IS the table card: when an edit removes it (in the editor, a desktop / Android widget or
    // another device) the table goes with it, like the card's ×. Before, the table jumped to the top of the note.
    if (note.grid && typeof cleanPatch.content === 'string' && !Object.prototype.hasOwnProperty.call(cleanPatch, 'grid') &&
        GRID_ANCHOR_RE.test(String(note.content || '')) && !GRID_ANCHOR_RE.test(cleanPatch.content)) {
      cleanPatch.grid = null;
    }
    let changed = !!(opts && opts.forceChange);
    if (!changed) {
      for (const k of Object.keys(cleanPatch)) {
        if (!valuesEqual(note[k], cleanPatch[k])) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return note;
    const has = (k) => Object.prototype.hasOwnProperty.call(cleanPatch, k);
    const textChange = (has('title') && cleanPatch.title !== note.title) || (has('content') && cleanPatch.content !== note.content) ||
      (has('grid') && !valuesEqual(cleanPatch.grid, note.grid)) ||
      (has('media') && ((opts && opts.forceChange) || !valuesEqual(cleanPatch.media, note.media))) ||
      (has('attachments') && ((opts && opts.forceChange) || !valuesEqual(cleanPatch.attachments, note.attachments)));
    if (textChange && !(opts && opts.noVersion)) maybeSnapshotBeforeEdit(note);
    // Locking a note with a password: its earlier readable versions are removed
    if (has('content') && isEnvelopeText(cleanPatch.content) && !isEnvelopeText(note.content)) note.versions = [];
    if ((has('title') && cleanPatch.title !== note.title) || (has('content') && cleanPatch.content !== note.content)) {
      note.isDefaultWelcome = false;
    }
    if (Object.prototype.hasOwnProperty.call(cleanPatch, 'content') && cleanPatch.content !== note.content) {
      if (cleanPatch.dirty === undefined) note.dirty = true;
      if (note.contentDriveId && !Object.prototype.hasOwnProperty.call(cleanPatch, 'contentDriveId')) {
        if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
        if (!state.pendingRemoteDriveDeletes.includes(note.contentDriveId)) state.pendingRemoteDriveDeletes.push(note.contentDriveId);
        note.contentDriveId = '';
      }
    }
    if (Object.prototype.hasOwnProperty.call(cleanPatch, 'grid') && !valuesEqual(cleanPatch.grid, note.grid)) {
      if (cleanPatch.dirty === undefined) note.dirty = true;
      if (note.gridDriveId && !Object.prototype.hasOwnProperty.call(cleanPatch, 'gridDriveId')) {
        if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
        if (!state.pendingRemoteDriveDeletes.includes(note.gridDriveId)) state.pendingRemoteDriveDeletes.push(note.gridDriveId);
        note.gridDriveId = '';
      }
    }
    Object.assign(note, cleanPatch);
    if (!(opts && opts.silentTimestamp)) {
      note.updatedAt = laterThan(note.updatedAt);
    }
    if (cleanPatch.groupId) note.folder = getGroupName(cleanPatch.groupId);
    // Any cloud/shared note update or compared local file edit must mark cloud sync dirty
    if ((!note.isLocalOnly && !note.isCompare && !note.localFilePath) || (note.share && note.share.sheetId) ||
      (state.compareJobs || []).some((j) => j && j.kind === 'notes' && (j.leftNoteId === id || j.rightNoteId === id))) {
      notifyCloudDirty();
    }
    persist();
    return note;
  }

  function duplicateNote(id) {
    const src = getNoteById(id);
    if (!src) return null;
    const dup = createNote({
      title: (src.title || 'Untitled') + ' (Copy)',
      content: src.content,
      groupId: src.groupId,
      bgStyle: src.bgStyle,
      customBgDataUrl: src.customBgDataUrl || null,
      customBgOpacity: src.customBgOpacity != null ? src.customBgOpacity : null,
      customBgDriveId: src.customBgDataUrl ? '' : (src.customBgDriveId || ''),
      customBgMime: src.customBgMime || '',
      ...(cmdOpacityOrNull(src.cmdOpacity) != null ? { cmdOpacity: cmdOpacityOrNull(src.cmdOpacity) } : {}),
      ...ownTypeFields(src),
      fontFamily: src.fontFamily,
      fontColor: src.fontColor,
      fontSize: src.fontSize,
      lineRuleStyle: src.lineRuleStyle,
      showLineNumbers: src.showLineNumbers,
      wordWrap: src.wordWrap,
      icon: src.icon || '',
      color: src.color || '',
      tags: src.tags.slice(),
      media: (src.media || []).map((m) => Object.assign({}, m, { id: uid(), driveFileId: m.dataUrl ? '' : (m.driveFileId || '') })),
      attachments: (src.attachments || []).map((a) => Object.assign({}, a, { id: uid(), driveFileId: a.dataUrl ? '' : (a.driveFileId || '') })),
      grid: src.grid ? JSON.parse(JSON.stringify(src.grid)) : null,
      isLocalOnly: src.isLocalOnly,
      select: true
    });
    if (dup && src.richHtml) { dup.richHtml = src.richHtml; dup.richFor = src.richFor || ''; persist(); }
    return dup;
  }

  function moveNoteToLocalGroup(noteId) {
    const note = getNoteById(noteId);
    if (!note) return false;
    const wasCloud = !note.isLocalOnly;
    note.isLocalOnly = true;
    if (!note.groupId || note.groupId === LOCAL_GROUP_ID || !getGroupById(note.groupId)) {
      note.groupId = PERSONAL_GROUP_ID;
    }
    note.folder = getGroupName(note.groupId);
    note.tags = (note.tags || []).filter((x) => !/^(local|googledrive)$/i.test(String(x))).concat(['Local']);
    note.sourceProvider = '';
    note.archived = false;
    note.updatedAt = laterThan(note.updatedAt);
    if (wasCloud) {
      if (!Array.isArray(state.pendingRemoteDeletes)) state.pendingRemoteDeletes = [];
      if (!state.pendingRemoteDeletes.includes(note.id)) state.pendingRemoteDeletes.push(note.id);
      notifyCloudDirty();
    }
    persist(true);
    return wasCloud;
  }

  function moveNoteToGroup(noteId, groupId) {
    if (groupId === LOCAL_GROUP_ID) return moveNoteToLocalGroup(noteId);
    const note = getNoteById(noteId);
    if (!note) return false;
    note.groupId = groupId;
    note.folder = getGroupName(groupId);
    note.archived = false;
    note.updatedAt = laterThan(note.updatedAt);
    notifyCloudDirty();
    persist();
    return false;
  }

  // Sidebar order: pinned first, then the manual order; notes with the same order number (never
  // reordered) fall back to newest-first and then the id, so every device shows the same list
  // (the order of the notes array itself differs between devices).
  function compareNotesForList(a, b) {
    return ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) ||
      ((a.order || 0) - (b.order || 0)) ||
      ((Date.parse(b.createdAt || 0) || 0) - (Date.parse(a.createdAt || 0) || 0)) ||
      String(a.id || '').localeCompare(String(b.id || ''));
  }
  function compareGroupsForList(a, b) {
    return ((a.order || 0) - (b.order || 0)) || String(a.id || '').localeCompare(String(b.id || ''));
  }

  // Desktop app: new notes are #Local unless Settings > Desktop sets the default tag to Sync (#GoogleDrive)
  function desktopNewNotesLocal() {
    if (!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop)) return false;
    return !(state.settings && state.settings.desktopNewNoteTag === 'sync');
  }

  function reorderNote(dragId, targetNoteId, position) {
    const drag = getNoteById(dragId);
    const target = getNoteById(targetNoteId);
    if (!drag || !target || dragId === targetNoteId) return false;
    const movedToLocal = target.groupId === LOCAL_GROUP_ID && !drag.isLocalOnly;
    if (movedToLocal) moveNoteToLocalGroup(dragId);
    else {
      if (drag.groupId !== target.groupId) { drag.updatedAt = laterThan(drag.updatedAt); notifyCloudDirty(); }
      drag.groupId = target.groupId;
      drag.folder = getGroupName(target.groupId);
      drag.archived = target.archived;
    }
    const siblings = state.notes
      .filter((n) => !n.deleted && n.groupId === drag.groupId && n.archived === drag.archived && n.id !== dragId)
      .sort(compareNotesForList);
    const tIdx = siblings.findIndex((n) => n.id === targetNoteId);
    const insertAt = position === 'above' ? Math.max(0, tIdx) : tIdx + 1;
    siblings.splice(insertAt, 0, drag);
    // The whole group's order is stamped so every device converges on the same list (synced via meta_json)
    const orderAt = laterThan(siblings.reduce((a, n) => (String(n.orderAt || '') > a ? String(n.orderAt) : a), ''));
    siblings.forEach((n, idx) => { n.order = idx; n.orderAt = orderAt; });
    if (!movedToLocal) notifyCloudDirty();
    persist();
    return movedToLocal;
  }

  function toggleArchiveNote(id) {
    const note = getNoteById(id);
    if (!note) return null;
    note.archived = !note.archived;
    if (note.archived) fileNoteReleased(note);
    note.updatedAt = laterThan(note.updatedAt);
    if (note.archived && state.activeNoteId === id) {
      const next = getActiveNotes()[0];
      if (next) state.activeNoteId = next.id;
    }
    if (!note.isLocalOnly && !note.isCompare) notifyCloudDirty();
    persist();
    return note;
  }

  // Notes of opened files (desktop): told when the note is trashed / archived / removed, so the app can hand the
  // file back to the program that opened it (e.g. 7-Zip asks to update the archive)
  let fileNoteHook = null;
  function onFileNoteReleased(fn) { fileNoteHook = typeof fn === 'function' ? fn : null; }
  function fileNoteReleased(note, opts) {
    if (fileNoteHook && note && note.localFilePath) { try { fileNoteHook(note, opts || {}); } catch (_) {} }
  }

  function moveNoteToTrash(id, opts) {
    const note = getNoteById(id);
    if (!note) return false;
    // "Protect from deletion" (right-click menu): the note cannot be moved to the trash
    if (note.protectDelete && !(opts && opts.ignoreProtect)) return false;
    fileNoteReleased(note);
    note.deleted = true;
    note.updatedAt = laterThan(note.updatedAt);
    trashNoteReminders(id);
    // Ctrl+Z outside the editor brings back what the user just deleted (several notes deleted together undo together)
    if (!(opts && (opts.ignoreProtect || opts.noUndo))) {
      const nowMs = Date.now(), last = undoStack[undoStack.length - 1];
      if (last && last.type === 'trash' && nowMs - last.at < 400) { last.ids.push(id); last.at = nowMs; }
      else undoStack.push({ type: 'trash', ids: [id], at: nowMs });
      if (undoStack.length > 50) undoStack.shift();
    }
    if (state.activeNoteId === id) {
      const next = getActiveNotes()[0];
      state.activeNoteId = next ? next.id : createNote({ title: '', content: '' }).id;
    }
    if (!note.isLocalOnly && !note.isCompare) notifyCloudDirty();
    persist();
    return true;
  }

  // Undo the latest delete: returns the restored note ids ([] when there is nothing to undo)
  // When the newest still-undoable note delete happened (0 = none): Ctrl+Z picks the newer of this and a note edit
  function peekUndoAt() {
    for (let i = undoStack.length - 1; i >= 0; i--) {
      const op = undoStack[i];
      if (op.type === 'trash' && op.ids.some((x) => { const n = getNoteById(x); return n && n.deleted; })) return op.at || 0;
    }
    return 0;
  }

  function undoLastAction() {
    while (undoStack.length) {
      const op = undoStack.pop();
      if (op.type !== 'trash') continue;
      const ids = op.ids.filter((x) => { const n = getNoteById(x); return n && n.deleted; });
      if (!ids.length) continue;
      ids.forEach((x) => restoreNote(x));
      return ids;
    }
    return [];
  }
  function restoreNote(id) {
    const n = getNoteById(id);
    if (n) {
      n.deleted = false;
      n.updatedAt = laterThan(n.updatedAt);
      restoreNoteReminders(id);
      if (!n.isLocalOnly && !n.isCompare) notifyCloudDirty();
      persist();
    }
  }
  function queueRemoteDriveDelete(driveFileId) {
    const fid = String(driveFileId || '').trim();
    if (!fid) return;
    if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
    if (!state.pendingRemoteDriveDeletes.includes(fid)) {
      state.pendingRemoteDriveDeletes.push(fid);
      notifyCloudDirty();
      persist();
    }
  }
  function countPreviousVersions() {
    let total = 0;
    (state.notes || []).forEach((n) => { if (n && Array.isArray(n.versions)) total += n.versions.length; });
    return total;
  }
  function clearAllPreviousVersions() {
    if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
    const candidateIds = new Set();
    let cleared = 0, newestAt = (state.settings && state.settings.versionsClearedAt) || '';
    (state.notes || []).forEach((n) => {
      if (!n || !Array.isArray(n.versions) || !n.versions.length) return;
      n.versions.forEach((v) => {
        cleared++;
        if (v && String(v.at) > newestAt) newestAt = String(v.at);
        if (v && Array.isArray(v.media)) v.media.forEach((m) => { if (m && m.driveFileId) candidateIds.add(String(m.driveFileId).trim()); });
        if (v && Array.isArray(v.attachments)) v.attachments.forEach((a) => { if (a && a.driveFileId) candidateIds.add(String(a.driveFileId).trim()); });
      });
      n.versions = [];
    });
    const stillUsed = new Set();
    (state.notes || []).forEach((n) => {
      if (!n) return;
      if (n.customBgDriveId) stillUsed.add(String(n.customBgDriveId).trim());
      if (Array.isArray(n.media)) n.media.forEach((m) => { if (m && m.driveFileId) stillUsed.add(String(m.driveFileId).trim()); });
      if (Array.isArray(n.attachments)) n.attachments.forEach((a) => { if (a && a.driveFileId) stillUsed.add(String(a.driveFileId).trim()); });
    });
    const gId = state.settings && state.settings.globalStyle && state.settings.globalStyle.customBgDriveId;
    if (gId) stillUsed.add(String(gId).trim());
    let queuedFiles = 0;
    candidateIds.forEach((fid) => {
      if (fid && !stillUsed.has(fid) && !state.pendingRemoteDriveDeletes.includes(fid)) {
        state.pendingRemoteDriveDeletes.push(fid);
        queuedFiles++;
      }
    });
    if (cleared > 0 || queuedFiles > 0) {
      const clearedAt = laterThan(newestAt);
      state.settings.versionsClearedAt = clearedAt;
      state.settings.updatedAt = clearedAt;
      notifyCloudDirty();
      persist();
    }
    return { cleared, queuedFiles };
  }
  function queueNoteDriveFilesForDelete(n) {
    if (!n || n.isLocalOnly || n.isCompare) return;
    if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
    const push = (id) => { const s = String(id || '').trim(); if (s && !state.pendingRemoteDriveDeletes.includes(s)) state.pendingRemoteDriveDeletes.push(s); };
    push(n.customBgDriveId);
    push(n.contentDriveId);
    push(n.gridDriveId);
    if (Array.isArray(n.media)) n.media.forEach((m) => push(m && m.driveFileId));
    if (Array.isArray(n.attachments)) n.attachments.forEach((a) => push(a && a.driveFileId));
    if (Array.isArray(n.versions)) n.versions.forEach((v) => {
      if (v && Array.isArray(v.media)) v.media.forEach((m) => push(m && m.driveFileId));
      if (v && Array.isArray(v.attachments)) v.attachments.forEach((a) => push(a && a.driveFileId));
    });
  }
  function markSharedNoteDetached(n) {
    if (!n || !n.share || !n.share.sheetId || !state.google) return false;
    if (!state.google.sharedDetached || typeof state.google.sharedDetached !== 'object' || Array.isArray(state.google.sharedDetached)) {
      state.google.sharedDetached = {};
    }
    state.google.sharedDetached[n.share.sheetId] = { at: new Date().toISOString(), removed: true };
    // The owner's delete is final: the note's own spreadsheet leaves Google Drive too (it stayed there before)
    if (n.share.role === 'owner') {
      if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
      if (!state.pendingRemoteDriveDeletes.includes(n.share.sheetId)) state.pendingRemoteDriveDeletes.push(n.share.sheetId);
    }
    return true;
  }
  function deleteNoteForever(id, opts) {
    const n = getNoteById(id);
    if (n && n.protectDelete && !(opts && opts.ignoreProtect)) return false;
    if (n && !n.deleted) fileNoteReleased(n, { noSave: true });
    sessionBase.delete(id);
    if (n && !(opts && opts.keepReminders)) purgeNoteReminders(id);
    if (markSharedNoteDetached(n)) {
      notifyCloudDirty();
    } else if (n && !n.isLocalOnly && !n.isCompare) {
      if (!Array.isArray(state.pendingRemoteDeletes)) state.pendingRemoteDeletes = [];
      if (!state.pendingRemoteDeletes.includes(n.id)) state.pendingRemoteDeletes.push(n.id);
      if (!state.deletedNoteTombstones || typeof state.deletedNoteTombstones !== 'object') state.deletedNoteTombstones = {};
      state.deletedNoteTombstones[n.id] = laterThan(n.updatedAt);
      queueNoteDriveFilesForDelete(n);
      notifyCloudDirty();
    }
    state.notes = state.notes.filter((x) => x.id !== id);
    persist();
    return true;
  }
  function emptyTrash() {
    state.notes.filter((n) => n && n.deleted && !isCalendarNote(n)).forEach((n) => trashNoteReminders(n.id));
    purgeCalendarTrash();
    if (!Array.isArray(state.pendingRemoteDeletes)) state.pendingRemoteDeletes = [];
    if (!state.deletedNoteTombstones || typeof state.deletedNoteTombstones !== 'object') state.deletedNoteTombstones = {};
    if (!Array.isArray(state.pendingRemoteDriveDeletes)) state.pendingRemoteDriveDeletes = [];
    let hadCloud = false;
    state.notes.forEach((n) => {
      if (!n || !n.deleted) return;
      sessionBase.delete(n.id);
      if (markSharedNoteDetached(n)) {
        hadCloud = true;
      } else if (!n.isLocalOnly && !n.isCompare) {
        if (!state.pendingRemoteDeletes.includes(n.id)) state.pendingRemoteDeletes.push(n.id);
        state.deletedNoteTombstones[n.id] = laterThan(n.updatedAt);
        queueNoteDriveFilesForDelete(n);
        hadCloud = true;
      }
    });
    if (hadCloud) notifyCloudDirty();
    state.notes = state.notes.filter((n) => !n.deleted);
    persist();
  }

  function getOriginLabel(note) {
    if (!note) return 'Local';
    if (note.isLocalOnly || note.localFilePath || note.groupId === LOCAL_GROUP_ID) return 'Local';
    const map = {
      google_keep: 'GoogleKeep',
      onenote: 'OneNote',
      apple_notes: 'AppleNotes',
      notion: 'Notion',
      obsidian: 'Obsidian',
      joplin: 'Joplin',
      evernote: 'Evernote'
    };
    if (note.sourceProvider && map[note.sourceProvider]) return map[note.sourceProvider];
    if (state.mode === 'sync') return 'GoogleDrive';
    return 'Local';
  }

  // Typewriter mode / typing sound chosen on the note itself (missing = follows the general setting)
  const cleanTypeSound = (v) => (typeof v === 'string' && /^[a-z][a-z0-9-]{1,23}$/.test(v) && v !== 'auto' ? v : '');
  const cleanLamp = (v) => (typeof v === 'string' && /^(warm|#[0-9a-f]{6})$/i.test(v) ? v.toLowerCase() : '');
  function ownTypeFields(n) {
    const out = {};
    if (n && typeof n.typewriter === 'boolean') out.typewriter = n.typewriter;
    if (n && cleanTypeSound(n.typeSound)) out.typeSound = n.typeSound;
    if (n && cleanLamp(n.lampColor)) out.lampColor = cleanLamp(n.lampColor);
    return out;
  }
  function takeTypeFields(dst, src) {
    delete dst.typewriter; delete dst.typeSound; delete dst.lampColor;
    return Object.assign(dst, ownTypeFields(src));
  }
  function cmdOpacityOrNull(v) {
    if (v == null || v === '') return null;
    const x = Number(v);
    return isFinite(x) ? Math.min(1, Math.max(0, Math.round(x * 100) / 100)) : null;
  }
  function getEffectiveStyle(note) {
    const g = state.settings.globalStyle;
    const n = note || getActiveNote() || (isBlankCanvas() ? blankDraftStyle : null);
    const globalLineRule = state.settings.showLineRules ? (state.settings.lineRuleStyle === 'dots' ? 'dots' : 'line') : 'none';
    const lineRuleStyle = (n && (n.lineRuleStyle === 'none' || n.lineRuleStyle === 'line' || n.lineRuleStyle === 'dots')) ? n.lineRuleStyle : globalLineRule;
    const showLineNumbers = (n && typeof n.showLineNumbers === 'boolean') ? n.showLineNumbers : !!state.settings.showLineNumbers;
    const wordWrap = (n && typeof n.wordWrap === 'boolean') ? n.wordWrap : (state.settings.wordWrap !== false);
    return {
      bgStyle: (n && n.bgStyle) || g.bgStyle,
      fontFamily: (n && n.fontFamily) || g.fontFamily,
      fontColor: (n && n.fontColor) || g.fontColor,
      fontSize: (n && n.fontSize) || g.fontSize,
      lineRuleStyle,
      showLineRules: lineRuleStyle !== 'none',
      showLineNumbers,
      wordWrap,
      typewriter: (n && typeof n.typewriter === 'boolean') ? n.typewriter : state.settings.typewriter === true,
      typeSound: (n && cleanTypeSound(n.typeSound)) || cleanTypeSound(state.settings.typeSound) || 'auto',
      lampColor: cleanLamp(n && n.lampColor) || cleanLamp(state.settings.lampColor) || 'warm',
      // /todo, /timeline, /poll, /code... cards: background opacity, the note's own value first
      cmdOpacity: cmdOpacityOrNull(n && n.cmdOpacity) != null ? cmdOpacityOrNull(n.cmdOpacity) : (cmdOpacityOrNull(g.cmdOpacity) != null ? cmdOpacityOrNull(g.cmdOpacity) : 1),
      lineHeight: g.lineHeight,
      maxWidth: g.maxWidth,
      marginX: g.marginX != null ? g.marginX : defaultMarginX(),
      cardGap: g.cardGap != null ? g.cardGap : 5,
      acrylicBlur: g.acrylicBlur,
      acrylicOpacity: g.acrylicOpacity,
      customBgDataUrl: (n && n.customBgDataUrl) ? n.customBgDataUrl : (g.customBgDataUrl || ''),
      customBgOpacity: (n && n.customBgOpacity != null) ? Number(n.customBgOpacity) : (g.customBgOpacity != null ? g.customBgOpacity : 0.5),
      seasonalMode: g.seasonalMode || 'auto'
    };
  }

  function upsertExternalNote(ext) {
    let existing = state.notes.find((n) => n.sourceProvider === ext.sourceProvider && n.sourceExternalId === ext.sourceExternalId);
    if (existing) {
      existing.title = ext.title || existing.title;
      if (typeof ext.content === 'string') existing.content = ext.content;
      if (ext.sourcePath) existing.sourcePath = ext.sourcePath;
      if (existing.deleted) { existing.deleted = false; restoreNoteReminders(existing.id); }
      existing.updatedAt = ext.updatedAt || new Date().toISOString();
      if (!existing.isLocalOnly) notifyCloudDirty();
      persist();
      return existing;
    }
    return createNote({
      title: ext.title || 'Untitled', content: ext.content || '',
      groupId: findOrCreateGroupByName(ext.folder || 'Imported'),
      sourceProvider: ext.sourceProvider, sourceExternalId: ext.sourceExternalId, sourcePath: ext.sourcePath || '',
      createdAt: ext.createdAt, updatedAt: ext.updatedAt, select: false
    });
  }

  function openOrCreateLocalFileNote(filePath, content, extraOpts) {
    const norm = String(filePath || '').trim();
    if (!norm) return null;
    const opts = extraOpts || {};
    const existing = state.notes.find((n) => !n.deleted && n.localFilePath && n.localFilePath.toLowerCase() === norm.toLowerCase());
    const name = norm.split(/[\\/]/).pop() || 'file.txt';
    const dot = name.lastIndexOf('.');
    const ext = opts.fileExt || (dot !== -1 ? name.slice(dot).toLowerCase() : '');
    const ephemeral = state.settings.localFilePersistence === 'session';
    const nextContent = content || '';
    if (existing) {
      const contentChanged = nextContent !== (existing.content || '');
      const gridChanged = opts.grid !== undefined && !valuesEqual(opts.grid, existing.grid);
      existing.title = name;
      existing.content = nextContent;
      if (opts.grid !== undefined) existing.grid = opts.grid ? JSON.parse(JSON.stringify(opts.grid)) : null;
      existing.isLocalOnly = true;
      existing.groupId = existing.groupId && getGroupById(existing.groupId) ? existing.groupId : ROOT_GROUP_ID;
      existing.folder = getGroupName(existing.groupId);
      existing.fileExt = ext;
      existing.dirty = false;
      existing.isSessionEphemeral = ephemeral;
      existing.archived = false;
      if (contentChanged || gridChanged) existing.updatedAt = laterThan(existing.updatedAt);
      selectNote(existing.id, true);
      persist(true);
      return existing;
    }
    return createNote({
      title: name,
      content: nextContent,
      grid: opts.grid || null,
      groupId: ROOT_GROUP_ID,
      isLocalOnly: true,
      localFilePath: norm,
      fileExt: ext,
      dirty: false,
      isSessionEphemeral: ephemeral,
      select: true
    });
  }

  function exportAll(format) {
    const isShared = (n) => !!(n && n.share && n.share.sheetId);
    if (format === 'json') {
      const notes = state.notes
        .filter((n) => !n.deleted && !isCalendarNote(n) && !n.isCompare && !isShared(n))
        .map((n) => JSON.parse(JSON.stringify(n)));
      const sharedNotes = state.notes
        .filter((n) => !n.deleted && isShared(n))
        .map((n) => ({ id: n.id, title: n.title || '', share: JSON.parse(JSON.stringify(n.share)) }));
      const calNote = getCalendarNote(false);
      const calendarReminders = getCalendarItems(false);
      const compareJobs = Array.isArray(state.compareJobs)
        ? state.compareJobs.filter((j) => j && j.kind === 'notes').map((j) => JSON.parse(JSON.stringify(j)))
        : [];
      const settingsCopy = state.settings ? JSON.parse(JSON.stringify(state.settings)) : {};
      return {
        filename: 'bytenotes-export.json',
        mime: 'application/json',
        content: JSON.stringify({
          exportedAt: new Date().toISOString(),
          groups: JSON.parse(JSON.stringify(state.groups || [])),
          notes,
          sharedNotes,
          // like deleted notes, reminders in the trash are not part of a backup
          calendarContent: calNote ? serializeCalendar(parseCalendar(calNote.content).map((x) => (x.del ? { id: x.id, del: true, u: x.u } : x))) : '',
          calendarReminders,
          compareJobs,
          settings: settingsCopy
        }, null, 2)
      };
    }
    const notes = getActiveNotes();
    if (format === 'csv') {
      const esc = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
      const header = 'id,title,group,origin,tags,created_at,updated_at,content';
      const rows = notes.map((n) => [n.id, n.title, getGroupName(n.groupId), getOriginLabel(n), (n.tags || []).join(';'), n.createdAt, n.updatedAt, n.content].map(esc).join(','));
      return { filename: 'bytenotes-export.csv', mime: 'text/csv', content: [header].concat(rows).join('\n') };
    }
    const md = notes.map((n) => `# ${n.title || 'Untitled'}\n\n${n.content || ''}\n`).join('\n---\n\n');
    return { filename: 'bytenotes-export.md', mime: 'text/markdown', content: md };
  }

  function createCompareJob(opts) {
    const o = opts || {};
    const job = {
      id: 'cmp_' + uid().slice(0, 8),
      kind: o.kind || 'notes', // 'notes' | 'folders'
      title: o.title || 'Compare',
      leftNoteId: o.leftNoteId || '',
      rightNoteId: o.rightNoteId || '',
      leftFolderPath: o.leftFolderPath || '',
      rightFolderPath: o.rightFolderPath || '',
      filter: 'all',
      ignoreWhitespace: false,
      ignoreCase: false,
      folderSearch: '',
      icon: typeof o.icon === 'string' ? o.icon : '',
      isCompare: true,
      isLocalOnly: true
    };
    state.compareJobs.push(job);
    commitNoteSessions(null);
    state.activeCompareId = job.id;
    state.activeView = '';
    if (job.kind === 'notes') notifyCloudDirty();
    persist();
    return job;
  }

  function setGroupIcon(id, icon) {
    const g = getGroupById(id);
    if (!g) return null;
    g.icon = String(icon || '');
    g.updatedAt = laterThan(g.updatedAt);
    notifyCloudDirty();
    persist();
    return g;
  }

  function setGroupColor(id, color) {
    const g = getGroupById(id);
    if (!g) return null;
    g.color = String(color || '');
    g.updatedAt = laterThan(g.updatedAt);
    notifyCloudDirty();
    persist();
    return g;
  }

  function setCompareJobIcon(id, icon) {
    const j = state.compareJobs.find((x) => x.id === id);
    if (!j) return null;
    j.icon = String(icon || '');
    if (j.kind === 'notes') notifyCloudDirty();
    persist();
    return j;
  }

  function renameCompareJob(id, title) {
    const j = state.compareJobs.find((x) => x.id === id);
    const clean = String(title || '').trim();
    if (!j || !clean) return null;
    j.title = clean;
    if (j.kind === 'notes') notifyCloudDirty();
    persist();
    return j;
  }

  function setCompareSectionIcon(icon) {
    state.compareIcon = String(icon || 'svg:compare');
    persist();
    return state.compareIcon;
  }

  // Icons of the sidebar sections (Notes, Calendar, Compare)
  const SECTION_ICONS = { notes: ['notesIcon', 'svg:folder'], calendar: ['calendarIcon', 'svg:calendar'], compare: ['compareIcon', 'svg:compare'] };
  function setSectionIcon(section, icon) {
    const def = SECTION_ICONS[section]; if (!def) return '';
    state[def[0]] = String(icon || def[1]);
    persist();
    return state[def[0]];
  }
  function getSectionIcon(section) {
    const def = SECTION_ICONS[section]; if (!def) return '';
    return state[def[0]] || def[1];
  }

  function getActiveCompareJob() {
    if (!state.activeCompareId) return null;
    return state.compareJobs.find((j) => j.id === state.activeCompareId) || null;
  }

  function selectCompareJob(id) {
    const job = state.compareJobs.find((j) => j.id === id) || null;
    if (job) commitNoteSessions(null);
    state.activeCompareId = job ? job.id : null;
    state.activeView = '';
    persist();
    return job;
  }

  function closeCompareJob(id) {
    const closing = state.compareJobs.find((j) => j.id === id);
    if (closing && closing.kind === 'notes') notifyCloudDirty();
    state.compareJobs = state.compareJobs.filter((j) => j.id !== id);
    if (state.activeCompareId === id) {
      state.activeCompareId = state.compareJobs.length ? state.compareJobs[state.compareJobs.length - 1].id : null;
    }
    persist();
  }

  global.BN_STORAGE = {
    PERSONAL_GROUP_ID, LOCAL_GROUP_ID, ROOT_GROUP_ID, clearSelection, isBlankCanvas, getBlankDraftStyle, hasBlankDraftCustomizations, updateBlankDraftStyle, resetBlankDraftStyle, consumeBlankDraftStyle, setSectionIcon, getSectionIcon, DEFAULT_WELCOME_TITLE, DEFAULT_WELCOME_CONTENT, DEFAULT_WELCOME_TITLE_TR, DEFAULT_WELCOME_CONTENT_TR, isWelcomeText, uid, isSafeForeignId, dataUrlOrEmpty, init, mergeDefaults, laterThan, getState, persist, notifyCloudDirty,
    getActiveNotes, getArchivedNotes, getTrashNotes, getNoteById, getActiveNote,
    selectNote, canGoBack, canGoForward, goBack, goForward,
    getGroupById, getGroupName, findOrCreateGroupByName, createGroup, renameGroup, moveGroup, deleteGroup, toggleGroupCollapsed, setGroupIcon, setGroupColor,
    createNote, updateNote, duplicateNote, VERSION_MAX, addNoteVersion, commitNoteSessions, matchLines: lcsMatch, mergeNoteVersions, getNoteVersions, restoreNoteVersion, snapshotOfNote, cleanVersions,
moveNoteToLocalGroup, moveNoteToGroup, reorderNote, compareNotesForList, compareGroupsForList,
    toggleArchiveNote, moveNoteToTrash, restoreNote, undoLastAction, peekUndoAt,deleteNoteForever, emptyTrash, queueRemoteDriveDelete, countPreviousVersions, clearAllPreviousVersions, pruneSyncedVersionsBefore, onFileNoteReleased,
    createCompareJob, getActiveCompareJob, selectCompareJob, closeCompareJob, setCompareJobIcon, renameCompareJob, setCompareSectionIcon,
    getOriginLabel, getEffectiveStyle, upsertExternalNote, openOrCreateLocalFileNote, exportAll,
    CALENDAR_NOTE_ID, isCalendarNote, parseCalendar, serializeCalendar, mergeCalendarContent, mergeNoteText, calendarOccurrences, nextCalendarDate,
    getCalendarNote, getCalendarItems, upsertCalendarItem, deleteCalendarItem, getTrashCalendarItems, restoreCalendarItem, purgeCalendarTrash, restoreNoteReminders, expireDoneCalendarItems, markReminders, CAL_DONE_KEEP_MS, ownTypeFields, takeTypeFields, takeDueCalendarItems, openCalendar
  };
})(window);
