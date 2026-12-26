// 3.7.2 cache-first: synced and shared notes are kept on the device (browser / Android localStorage) and shown
// at start; the next sync takes the newer side of each note. Runs bridge.js + storage.js + googleSync.js.
// Usage: node tests/sync_cache_test.js <repoRoot>
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[2] || path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(root, 'web/js', f), 'utf8');
let passed = 0;
function check(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('  ok  ' + msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeStorage(limit0) {
  const d = {};
  let limit = limit0;
  return {
    _d: d,
    setLimit: (n) => { limit = n; },
    used: () => Object.keys(d).reduce((a, x) => a + d[x].length, 0),
    getItem: (k) => (Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null),
    setItem: (k, v) => {
      const s = String(v);
      const total = Object.keys(d).filter((x) => x !== k).reduce((a, x) => a + d[x].length, 0) + s.length;
      if (limit && total > limit) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      d[k] = s;
    },
    removeItem: (k) => { delete d[k]; },
    clear: () => { Object.keys(d).forEach((k) => delete d[k]); }
  };
}

// The cloud sheet shared by the "devices" below
let sheetRows = null, mod = 0, marks = '';
function httpFetch(url, opts) {
  const o = opts || {};
  if (url.includes('fields=modifiedTime')) return Promise.resolve({ ok: true, status: 200, body: JSON.stringify({ modifiedTime: 'm' + mod }) });
  if (url.includes('Notes!A1:X') && o.method === 'PUT') {
    const rows = JSON.parse(o.body).values; while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
    sheetRows = rows; mod++; return Promise.resolve({ ok: true, status: 200, body: '{}' });
  }
  if (url.includes('Notes!A1:X')) return Promise.resolve({ ok: true, status: 200, body: JSON.stringify({ values: sheetRows ? JSON.parse(JSON.stringify(sheetRows)) : [] }) });
  if (url.includes('Settings!C2:D2') && o.method === 'PUT') { marks = JSON.parse(o.body).values[0][1]; mod++; return Promise.resolve({ ok: true, status: 200, body: '{}' }); }
  if (url.includes('Settings!A1:E200') && marks) return Promise.resolve({ ok: true, status: 200, body: JSON.stringify({ values: [['key', 'value'], ['', '', 'deleted_notes_json', marks]] }) });
  return Promise.resolve({ ok: true, status: 200, body: JSON.stringify({ values: [] }) });
}

// One app start on one device: a fresh JS context over the device's persistent localStorage
function boot(device) {
  const sb = {
    console, Date, Map, Set, JSON, Promise, URLSearchParams, setTimeout, clearTimeout,
    navigator: { language: 'en-US', languages: ['en-US'] },
    localStorage: device.ls, sessionStorage: makeStorage(0),
    crypto: { randomUUID: () => device.name + '_' + Math.random().toString(36).slice(2, 10), getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 255) | 0; return a; } },
    location: { origin: 'https://example.test', href: 'https://example.test/' },
    addEventListener() {}, removeEventListener() {},
  };
  sb.window = sb;
  if (device.android) {
    sb.ByteNotesAndroid = {
      loadOAuthSession: () => JSON.stringify({ accessToken: 'tok', tokenExpiry: Date.now() + 3600e3 }),
      saveOAuthSession() {}, saveOAuthSecret() {}
    };
  }
  vm.createContext(sb);
  vm.runInContext(src('bridge.js'), sb);
  sb.BN_BRIDGE.httpFetch = httpFetch;
  vm.runInContext(src('storage.js'), sb);
  vm.runInContext(src('googleSync.js'), sb);
  return sb;
}

(async () => {
  console.log('1. Browser / Android: synced notes are cached on the device and shown on the next start');
  for (const kind of ['web', 'android']) {
    const dev = { name: kind, ls: makeStorage(0), android: kind === 'android' };
    dev.ls.setItem('bytenotes_state_v1', JSON.stringify({ mode: 'sync', onboarded: true, google: { folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [] }));
    let app = boot(dev);
    await app.BN_STORAGE.init();
    const st = app.BN_STORAGE.getState();
    st.google.accessToken = 'tok'; st.google.tokenExpiry = Date.now() + 3600e3;
    const cloud = app.BN_STORAGE.createNote({ title: 'cloud ' + kind, content: 'synced text', isLocalOnly: false, select: false });
    const local = app.BN_STORAGE.createNote({ title: 'local ' + kind, content: 'local text', isLocalOnly: true, select: false });
    const shared = app.BN_STORAGE.createNote({ title: 'shared ' + kind, content: 'shared text', isLocalOnly: true, select: false });
    shared.share = { sheetId: 'sh_' + kind, role: 'owner' };
    await app.BN_BRIDGE.savePortableState(st);
    const main = JSON.parse(dev.ls.getItem('bytenotes_state_v1'));
    const cache = JSON.parse(dev.ls.getItem('bytenotes_sync_cache_v1'));
    check(main.notes.every((n) => n.id !== cloud.id && n.id !== shared.id) && main.notes.some((n) => n.id === local.id), `[${kind}] the main state holds only this device's own notes`);
    check(cache.some((n) => n.id === cloud.id) && cache.some((n) => n.id === shared.id) && !cache.some((n) => n.id === local.id), `[${kind}] synced and shared notes are in the cache`);
    check(!dev.ls.getItem('bytenotes_state_v1').includes('"accessToken":"tok"'), `[${kind}] no access token in localStorage`);
    // restart: everything is there before any sync
    app = boot(dev);
    await app.BN_STORAGE.init();
    const ids = app.BN_STORAGE.getState().notes.map((n) => n.id);
    check(ids.includes(cloud.id) && ids.includes(shared.id) && ids.includes(local.id), `[${kind}] after a restart all notes show at once (before the sync)`);
    app.BN_BRIDGE.clearSyncTempCache();
    check(dev.ls.getItem('bytenotes_sync_cache_v1') === null, `[${kind}] sign-out / switch to local clears the cache`);
  }

  console.log('2. Full browser storage: this device\'s own notes are saved first; the cache drops Drive photo bytes, then gives way');
  {
    const dev = { name: 'full', ls: makeStorage(0) };
    dev.ls.setItem('bytenotes_state_v1', JSON.stringify({ mode: 'sync', onboarded: true, google: { spreadsheetId: 's1' }, notes: [] }));
    const app = boot(dev);
    await app.BN_STORAGE.init();
    const st = app.BN_STORAGE.getState();
    await app.BN_BRIDGE.savePortableState(st);
    const m0 = dev.ls.used();
    dev.ls.setLimit(m0 + 20000);
    const big = 'data:image/png;base64,' + 'A'.repeat(25000);
    app.BN_STORAGE.createNote({ title: 'pic', content: 'x', isLocalOnly: false, media: [{ id: 'm1', dataUrl: big, driveFileId: 'drv1' }], select: false });
    await app.BN_BRIDGE.savePortableState(st);
    const cache = JSON.parse(dev.ls.getItem('bytenotes_sync_cache_v1') || '[]');
    check(cache.length === 1 && cache[0].media[0].dataUrl === '' && cache[0].media[0].driveFileId === 'drv1', 'photo bytes already in Drive are left out of a full cache (downloaded again on sync)');
    app.BN_STORAGE.createNote({ title: 'own', content: 'L'.repeat(19300), isLocalOnly: true, select: false });
    await app.BN_BRIDGE.savePortableState(st);
    const main = JSON.parse(dev.ls.getItem('bytenotes_state_v1'));
    check(main.notes.some((n) => n.title === 'own'), 'a big local note is still saved (the cache made room)');
  }

  console.log('3. Restart + sync: offline edits in the cache upload, newer cloud edits win, notes deleted elsewhere go');
  {
    const a = { name: 'A', ls: makeStorage(0) }, b = { name: 'B', ls: makeStorage(0) };
    const seed = JSON.stringify({ mode: 'sync', onboarded: true, google: { folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [] });
    a.ls.setItem('bytenotes_state_v1', seed); b.ls.setItem('bytenotes_state_v1', seed);
    const start = async (dev) => {
      const app = boot(dev); await app.BN_STORAGE.init();
      const st = app.BN_STORAGE.getState(); st.google.accessToken = 'tok'; st.google.tokenExpiry = Date.now() + 3600e3;
      return app;
    };
    const sync = (app) => app.BN_GOOGLE_SYNC.syncNow({ force: true });
    const save = (app) => app.BN_BRIDGE.savePortableState(app.BN_STORAGE.getState());
    let A = await start(a), B = await start(b);
    const n1 = A.BN_STORAGE.createNote({ title: 'one', content: 'one v1', isLocalOnly: false, select: false }).id;
    const n2 = A.BN_STORAGE.createNote({ title: 'two', content: 'two v1', isLocalOnly: false, select: false }).id;
    const n3 = A.BN_STORAGE.createNote({ title: 'three', content: 'three v1', isLocalOnly: false, select: false }).id;
    await sleep(3); await sync(A); await sync(B); await save(A); await save(B);
    // A closes. Offline on A: edit "one". Meanwhile B edits "two" and deletes "three" for good.
    A = await start(a);
    A.BN_STORAGE.updateNote(n1, { content: 'one offline edit on A' }); await save(A);
    await sleep(5);
    B.BN_STORAGE.updateNote(n2, { content: 'two newer on B' });
    B.BN_STORAGE.deleteNoteForever(n3);
    await sync(B); await save(B);
    // A restarts: cached notes show before the sync, including the offline edit
    A = await start(a);
    const pre = A.BN_STORAGE;
    check(pre.getNoteById(n1) && pre.getNoteById(n1).content === 'one offline edit on A' && pre.getNoteById(n2).content === 'two v1', 'cached notes (with the offline edit) are shown before the sync');
    await sync(A);
    check(A.BN_STORAGE.getNoteById(n2).content === 'two newer on B', 'the newer cloud edit wins after the sync');
    check(!A.BN_STORAGE.getNoteById(n3), 'a note deleted on another device is removed, not uploaded again');
    const row1 = sheetRows.find((r) => r[0] === n1);
    check(row1 && row1[2] === 'one offline edit on A', 'the offline edit on A (newer) updated the cloud');
    await sync(B);
    check(B.BN_STORAGE.getNoteById(n1).content === 'one offline edit on A', 'the other device received it');
  }

  console.log(`[sync-cache] all ${passed} checks passed`);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
