// Multi-device Google Drive sync simulation: phone (Android), browser (web) and desktop each run their own
// copy of storage.js + googleSync.js against one shared fake Notes sheet. Covers moving notes between
// #Local and #GoogleDrive on every device, permanent deletes, stale re-uploads and conflicting edits.
// Usage: node tests/sync_devices_test.js <repoRoot>
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[2] || path.join(__dirname, '..');
const storageSrc = fs.readFileSync(path.join(root, 'web/js/storage.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(root, 'web/js/googleSync.js'), 'utf8');

let sheetRows = null; // shared cloud sheet (null until first write)
let modCounter = 0;
let sheetWrites = 0;
let groupsCell = '';   // Settings!B5 (groups_json)
let groupWrites = 0;

function makeDevice(name, flags) {
  const sb = {
    console, Date, Map, Set, JSON, Promise, URLSearchParams, setTimeout, clearTimeout,
    navigator: { language: 'en-US', languages: ['en-US'] },
    sessionStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    crypto: { randomUUID: () => name + '_' + Math.random().toString(36).slice(2, 10), getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 255) | 0; return a; } },
  };
  sb.window = sb;
  sb.BN_BRIDGE = Object.assign({
    isDesktop: false, isAndroid: false,
    loadPortableState: async () => ({ mode: 'sync', onboarded: true, google: { accessToken: 'tok', folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' }, notes: [], pendingRemoteDeletes: [] }),
    savePortableState: () => {},
    httpFetch: async (url, opts) => {
      const o = opts || {};
      if (url.includes('fields=modifiedTime')) return { ok: true, status: 200, body: JSON.stringify({ modifiedTime: 'm' + modCounter }) };
      if (url.includes('Notes!A1:U:clear')) { sheetRows = []; modCounter++; return { ok: true, status: 200, body: '{}' }; }
      if (url.includes('Notes!A1:U') && o.method === 'PUT') {
        // Like the Sheets API: blank cells are cleared and trailing empty rows are not returned on read
        const rows = JSON.parse(o.body).values;
        while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
        sheetRows = rows; modCounter++; sheetWrites++;
        return { ok: true, status: 200, body: '{}' };
      }
      if (url.includes('Notes!A1:U')) return { ok: true, status: 200, body: JSON.stringify({ values: sheetRows ? JSON.parse(JSON.stringify(sheetRows)) : [] }) };
      if (url.includes('Settings!A5:B5') && o.method === 'PUT') { groupsCell = JSON.parse(o.body).values[0][1]; modCounter++; groupWrites++; return { ok: true, status: 200, body: '{}' }; }
      if (url.includes('Settings!A1:B') && o.method !== 'PUT') return { ok: true, status: 200, body: JSON.stringify({ values: groupsCell ? [['key', 'value'], [], [], [], ['groups_json', groupsCell]] : [] }) };
      if (url.includes('Settings!A1:B')) return { ok: true, status: 200, body: JSON.stringify({ values: [] }) };
      return { ok: true, status: 200, body: '{}' };
    },
  }, flags);
  vm.createContext(sb);
  vm.runInContext(storageSrc, sb);
  vm.runInContext(syncSrc, sb);
  const S = sb.BN_STORAGE;
  const dev = {
    name, S,
    async init() { await S.init(); S.getState().notes = S.getState().notes.filter((n) => n.title !== '' || n.content !== ''); },
    sync: (o) => sb.BN_GOOGLE_SYNC.syncNow(Object.assign({ force: true }, o || {})),
    note: (id) => S.getNoteById(id),
    has: (id) => { const n = S.getNoteById(id); return !!(n && !n.deleted); },
    // Same steps as app.js commitTag + applyServiceTagBinding / the tag Ã— fallback
    toLocal(id) {
      const n = S.getNoteById(id);
      const st = S.getState();
      if (!n.isLocalOnly && !st.pendingRemoteDeletes.includes(id)) st.pendingRemoteDeletes.push(id);
      S.updateNote(id, { tags: (n.tags || []).filter((x) => x !== 'GoogleDrive' && x !== 'Local').concat(['Local']) });
      S.updateNote(id, { isLocalOnly: true, sourceProvider: '' });
    },
    toDrive(id) {
      const n = S.getNoteById(id);
      S.updateNote(id, { tags: (n.tags || []).filter((x) => x !== 'GoogleDrive' && x !== 'Local').concat(['GoogleDrive']) });
      S.updateNote(id, { isLocalOnly: false, sourceProvider: '' });
    },
    edit(id, content) { S.updateNote(id, { content }); },
  };
  return dev;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inSheet = (id) => !!(sheetRows && sheetRows.slice(1).some((r) => r[0] === id));
let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
  passed++;
  console.log('  ok  ' + msg);
}

(async () => {
  const phone = makeDevice('phone', { isAndroid: true });
  const web = makeDevice('web', {});
  const desk = makeDevice('desk', { isDesktop: true });
  for (const d of [phone, web, desk]) await d.init();
  const all = [phone, web, desk];
  const syncAll = async (order) => { for (const d of (order || all)) { await d.sync(); await sleep(3); } };

  console.log('1. Browser creates a Drive note -> phone & desktop receive it');
  const A = web.S.createNote({ title: 'test1', content: 'hello', tags: ['GoogleDrive'], select: true }).id;
  await sleep(3);
  await syncAll([web, phone, desk]);
  check(phone.has(A) && desk.has(A) && inSheet(A), 'A on all devices and in cloud');
  const B = web.S.createNote({ title: 'keep', content: 'other', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3);
  await syncAll([web, phone, desk]);

  console.log('2. Phone moves A to #Local -> leaves browser & desktop, stays on phone');
  phone.toLocal(A); await sleep(3);
  await syncAll([phone, web, desk]);
  check(!inSheet(A), 'A removed from cloud');
  check(!web.note(A) && !desk.note(A), 'A gone from browser and desktop');
  check(phone.has(A) && phone.note(A).isLocalOnly, 'A still on phone as Local');
  await syncAll([web, desk, phone]);
  check(!inSheet(A) && !web.note(A) && !desk.note(A), 'no device re-uploads A on later syncs');
  check(web.has(B) && desk.has(B) && phone.has(B) && inSheet(B), 'unrelated Drive note B untouched');

  console.log('3. Phone moves A back to #GoogleDrive -> browser & desktop get it again');
  phone.toDrive(A); await sleep(3);
  await syncAll([phone, web, desk]);
  check(inSheet(A) && web.has(A) && desk.has(A), 'A back on browser and desktop');
  check(!phone.note(A).isLocalOnly, 'A is a cloud note on phone');

  console.log('4. Browser moves A to #Local, then back to Drive (phone + desktop follow both steps)');
  web.toLocal(A); await sleep(3);
  await syncAll([web, phone, desk]);
  check(!inSheet(A) && !phone.note(A) && !desk.note(A) && web.has(A), 'A only on browser after Local');
  web.edit(A, 'edited while local in browser'); await sleep(3);
  web.toDrive(A); await sleep(3);
  await syncAll([web, phone, desk]);
  check(phone.has(A) && desk.has(A) && phone.note(A).content === 'edited while local in browser', 'phone & desktop got A with the local edit');

  console.log('5. Desktop moves A to #Local -> leaves phone & browser');
  desk.toLocal(A); await sleep(3);
  await syncAll([desk, phone, web]);
  check(!inSheet(A) && !phone.note(A) && !web.note(A) && desk.has(A), 'A only on desktop');

  console.log('6. Desktop creates a note: Local by default, not uploaded; adding #GoogleDrive shares it');
  const C = desk.S.createNote({ title: 'desk note', content: 'x', select: false });
  check(C.isLocalOnly && (C.tags || []).includes('Local'), 'desktop note starts Local');
  await sleep(3);
  await syncAll([desk, phone, web]);
  check(!inSheet(C.id) && !phone.note(C.id) && !web.note(C.id), 'Local desktop note never uploaded');
  desk.toDrive(C.id); await sleep(3);
  await syncAll([desk, phone, web]);
  check(inSheet(C.id) && phone.has(C.id) && web.has(C.id), 'desktop note shared after #GoogleDrive');

  console.log('7. Stale re-upload (device that missed the change, e.g. an old app version) is undone');
  phone.toLocal(C.id); await sleep(3);
  await phone.sync(); await sleep(3);
  check(!inSheet(C.id), 'C removed from cloud by phone');
  web.S.getState().google.syncedNoteStamps = null; // browser has no memory of the cloud -> re-uploads C
  await web.sync(); await sleep(3);
  check(inSheet(C.id), 'browser re-uploaded C (simulated stale device)');
  await phone.sync(); await sleep(3);
  check(!inSheet(C.id), 'phone (Local, newer) removed the stale cloud copy again');
  await syncAll([web, desk]);
  check(!web.note(C.id) && !desk.note(C.id) && phone.has(C.id), 'C converged: only on phone');

  console.log('8. Conflict: phone moves B to Local, desktop edits B later before syncing -> newest wins (cloud)');
  phone.toLocal(B); await sleep(5);
  desk.edit(B, 'desktop edit after phone went local'); await sleep(3);
  await syncAll([phone, desk, web, phone]);
  check(inSheet(B) && phone.has(B) && !phone.note(B).isLocalOnly, 'phone adopted the newer cloud B');
  check(phone.note(B).content === 'desktop edit after phone went local' && web.note(B).content === phone.note(B).content, 'all devices show the desktop edit');

  console.log('9. Conflict: desktop edits B, then phone moves it to Local, desktop syncs late -> Local wins');
  desk.edit(B, 'older desktop edit'); await sleep(5);
  phone.toLocal(B); await sleep(3);
  await syncAll([phone, desk, phone, web, desk]);
  check(!inSheet(B) && (sheetRows || []).length === 1, 'cloud sheet now empty (last cloud note left) and that still propagates');
  check(!inSheet(B) && phone.has(B) && phone.note(B).isLocalOnly, 'B is Local on phone, not in cloud');
  check(!web.note(B) && !desk.note(B), 'B gone from browser and desktop');

  console.log('10. Delete forever on one device removes the note everywhere');
  const D = web.S.createNote({ title: 'to delete', content: 'd', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3);
  await syncAll([web, phone, desk]);
  check(phone.has(D) && desk.has(D), 'D on all devices');
  desk.S.moveNoteToTrash(D); await sleep(3);
  await syncAll([desk, phone, web]);
  check(phone.note(D) && phone.note(D).deleted && web.note(D).deleted, 'trash state synced');
  desk.S.deleteNoteForever(D); await sleep(3);
  await syncAll([desk, phone, web, desk]);
  check(!inSheet(D) && !phone.note(D) && !web.note(D) && !desk.note(D), 'D removed everywhere, no resurrection');

  console.log('11. Safety: a sheet caught mid clear+write by an older app version never wipes notes');
  const E = web.S.createNote({ title: 'safe', content: 's', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3);
  await syncAll([web, phone, desk]);
  sheetRows = [];
  await phone.sync();
  check(phone.has(E), 'phone kept E when the sheet read back empty');
  check(inSheet(E), 'phone re-wrote E to the sheet');

  console.log('12. Steady state: nothing changes -> no sheet writes');
  await syncAll();
  const w0 = sheetWrites;
  await syncAll();
  check(sheetWrites === w0, 'no redundant sheet writes');

  console.log('13. Groups, subgroups and icons made on the desktop show up on phone and browser');
  const G1 = desk.S.createGroup('İş'); desk.S.setGroupIcon(G1.id, '💼');
  const G2 = desk.S.createGroup('Proje', G1.id); desk.S.setGroupIcon(G2.id, 'svg:folder');
  desk.S.moveNoteToGroup(E, G2.id); await sleep(3);
  await syncAll([desk, phone, web]);
  for (const d of [phone, web]) {
    const g1 = d.S.getGroupById(G1.id), g2 = d.S.getGroupById(G2.id);
    check(g1 && g1.name === 'İş' && g1.icon === '💼' && g2 && g2.parentId === G1.id && g2.icon === 'svg:folder', `${d.name}: groups + icons + nesting arrived`);
    check(d.note(E).groupId === G2.id, `${d.name}: note E sits in subgroup Proje`);
  }

  console.log('14. Phone renames a group and changes its icon; browser drags E back to Personal');
  phone.S.renameGroup(G1.id, 'Work'); phone.S.setGroupIcon(G1.id, '🏢'); await sleep(3);
  await syncAll([phone, desk, web]);
  check(desk.S.getGroupById(G1.id).name === 'Work' && desk.S.getGroupById(G1.id).icon === '🏢' && web.S.getGroupById(G1.id).name === 'Work', 'rename + icon reached desktop and browser');
  web.S.moveNoteToGroup(E, web.S.PERSONAL_GROUP_ID); await sleep(3);
  await syncAll([web, desk, phone]);
  check(desk.note(E).groupId === desk.S.PERSONAL_GROUP_ID && phone.note(E).groupId === phone.S.PERSONAL_GROUP_ID, 'move back to Personal synced');

  console.log('15. Desktop deletes the subgroup -> its notes fall back to the parent group everywhere');
  desk.S.moveNoteToGroup(E, G2.id); await sleep(3);
  await syncAll([desk, phone, web]);
  check(phone.note(E).groupId === G2.id, 'E in Proje on phone');
  desk.S.deleteGroup(G2.id); await sleep(3);
  await syncAll([desk, phone, web, desk]);
  check(!phone.S.getGroupById(G2.id) && !web.S.getGroupById(G2.id), 'Proje deleted on phone and browser');
  check(phone.note(E).groupId === G1.id && web.note(E).groupId === G1.id && desk.note(E).groupId === G1.id, 'E moved to parent Work on every device');

  console.log('16. A device on an old app version writes the default group back -> real group wins again');
  sheetRows = sheetRows.map((r, i) => (i && r[0] === E ? r.map((c, j) => (j === 17 ? 'grp_personal' : c)) : r));
  await syncAll([phone, desk, web]);
  check(phone.note(E).groupId === G1.id && desk.note(E).groupId === G1.id, 'E stays in Work');
  check(sheetRows.find((r) => r[0] === E)[17] === G1.id, 'sheet repaired to the real group');

  console.log('17. Steady state for groups: no further writes');
  await syncAll();
  const gw0 = groupWrites, sw0 = sheetWrites;
  await syncAll();
  check(groupWrites === gw0 && sheetWrites === sw0, 'no redundant group/sheet writes');
  check(phone.S.getState().groups.filter((g) => g.id === phone.S.PERSONAL_GROUP_ID).length === 1, 'Personal kept exactly once');

  console.log('18. Default group: unnamed by default, renamable on one device, rename syncs; legacy "Personal" stays default');
  check(desk.S.getGroupById(desk.S.PERSONAL_GROUP_ID).name === '', 'default group has no fixed name (localized label)');
  check(desk.S.renameGroup(desk.S.PERSONAL_GROUP_ID, 'Kişisel') && desk.S.getGroupById(desk.S.PERSONAL_GROUP_ID).name === 'Kişisel', 'default group can be renamed');
  await sleep(3); await syncAll([desk, phone, web]);
  check(phone.S.getGroupById(phone.S.PERSONAL_GROUP_ID).name === 'Kişisel' && web.S.getGroupById(web.S.PERSONAL_GROUP_ID).name === 'Kişisel', 'default group rename reached phone and browser');
  check(phone.S.deleteGroup(phone.S.PERSONAL_GROUP_ID) === false && !!phone.S.getGroupById(phone.S.PERSONAL_GROUP_ID), 'default group still cannot be deleted');
  phone.S.renameGroup(phone.S.PERSONAL_GROUP_ID, ''); await sleep(3); await syncAll([phone, desk, web]);
  check(desk.S.getGroupById(desk.S.PERSONAL_GROUP_ID).name === '', 'clearing the name returns to the default label everywhere');
  const legacy = JSON.parse(groupsCell); legacy.v = 1; legacy.groups.forEach((g) => { if (g.id === 'grp_personal') g.name = 'Personal'; });
  groupsCell = JSON.stringify(legacy); modCounter++;
  await syncAll([desk, phone]);
  check(desk.S.getGroupById(desk.S.PERSONAL_GROUP_ID).name === '' && phone.S.getGroupById(phone.S.PERSONAL_GROUP_ID).name === '', 'old app version writing "Personal" does not rename the default group');

  console.log(`[sync-devices] all ${passed} checks passed`);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });




