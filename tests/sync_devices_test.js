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
let marksCell = '';    // Settings!D2 (deleted_notes_json)
let compareRowsCloud = []; // Settings!A6:E (compares)
let compareWrites = 0;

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
      if (sb.__hold && sb.__hold.test((o.method || 'GET') + ' ' + url)) { sb.__hold = null; await new Promise((go) => { sb.__go = go; sb.__held(); }); }
      if (url.includes('fields=modifiedTime')) return { ok: true, status: 200, body: JSON.stringify({ modifiedTime: 'm' + modCounter }) };
      if (url.includes('Notes!A1:X:clear')) { sheetRows = []; modCounter++; return { ok: true, status: 200, body: '{}' }; }
      if (url.includes('Notes!A1:X') && o.method === 'PUT') {
        // Like the Sheets API: blank cells are cleared and trailing empty rows are not returned on read
        const rows = JSON.parse(o.body).values;
        while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
        sheetRows = rows; modCounter++; sheetWrites++;
        return { ok: true, status: 200, body: '{}' };
      }
      if (url.includes('Notes!A1:X')) return { ok: true, status: 200, body: JSON.stringify({ values: sheetRows ? JSON.parse(JSON.stringify(sheetRows)) : [] }) };
      if (url.includes('Settings!A5:B5') && o.method === 'PUT') { groupsCell = JSON.parse(o.body).values[0][1]; modCounter++; groupWrites++; return { ok: true, status: 200, body: '{}' }; }
      if (url.includes('Settings!C2:D2') && o.method === 'PUT') { marksCell = JSON.parse(o.body).values[0][1]; modCounter++; return { ok: true, status: 200, body: '{}' }; }
      if (url.includes('Settings!A6:E200') && o.method === 'PUT') {
        const rows = JSON.parse(o.body).values; while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
        compareRowsCloud = rows; modCounter++; compareWrites++; return { ok: true, status: 200, body: '{}' };
      }
      if (url.includes('Settings!A1:') && o.method !== 'PUT') {
        const head = groupsCell ? [['key', 'value'], [], [], [], ['groups_json', groupsCell]] : (compareRowsCloud.length || marksCell ? [['key', 'value'], [], [], [], []] : []);
        if (marksCell) head[1] = ['', '', 'deleted_notes_json', marksCell];
        return { ok: true, status: 200, body: JSON.stringify({ values: head.concat(JSON.parse(JSON.stringify(compareRowsCloud))) }) };
      }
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
    // Start a sync and stop it right before the request that matches; the returned function lets it go on
    async holdSync(rx) {
      const at = new Promise((ok) => { sb.__held = ok; });
      sb.__hold = rx;
      const run = sb.BN_GOOGLE_SYNC.syncNow({ force: true });
      await at;
      return async () => { sb.__go(); await run; };
    },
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
  const rowC = sheetRows.find((r) => r[0] === C.id).slice();
  phone.toLocal(C.id); await sleep(3);
  await phone.sync(); await sleep(3);
  check(!inSheet(C.id), 'C removed from cloud by phone');
  web.S.getState().google.syncedNoteStamps = null; // no memory of the cloud: the mark still tells it that C left on purpose
  await web.sync(); await sleep(3);
  check(!inSheet(C.id), 'a device without memory of the cloud does not send C again');
  sheetRows.push(rowC); modCounter++; // an old app version that knows no marks puts it back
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

  console.log('19. Calendar: reminders without a note live in a hidden note and sync to every device');
  const day = (h) => { const d = new Date(Date.now() + 2 * 86400000); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  const c1 = desk.S.upsertCalendarItem({ title: 'Dentist', start: day(9), repeat: 'once' });
  await sleep(3); await syncAll([desk, phone, web]);
  check(phone.S.getCalendarItems().some((x) => x.id === c1.id && x.title === 'Dentist') && web.S.getCalendarItems().length === 1, 'desktop reminder reached phone and browser');
  check(!phone.S.getActiveNotes().some((n) => n.id === phone.S.CALENDAR_NOTE_ID), 'calendar note is hidden from the note list');
  check(inSheet(desk.S.CALENDAR_NOTE_ID), 'calendar travels as a Drive note row');

  console.log('20. Calendar: two devices add reminders before syncing -> both kept (per-reminder merge)');
  const c2 = phone.S.upsertCalendarItem({ title: 'Gym', start: day(18), repeat: 'weekly', every: 2 });
  await sleep(5);
  const c3 = web.S.upsertCalendarItem({ title: 'Call mom', start: day(20), repeat: 'daily' });
  await sleep(3); await syncAll([phone, web, desk, phone, web]);
  for (const d of [phone, web, desk]) {
    const ids = d.S.getCalendarItems().map((x) => x.id).sort().join(',');
    check(ids === [c1.id, c2.id, c3.id].sort().join(','), `${d.name}: has all three reminders`);
  }
  check(desk.S.getCalendarItems().find((x) => x.id === c2.id).every === 2, 'repeat interval synced');

  console.log('21. Calendar: delete on one device + edit on another -> delete/edit merge per reminder');
  phone.S.deleteCalendarItem(c1.id); await sleep(5);
  desk.S.upsertCalendarItem(Object.assign({}, desk.S.getCalendarItems().find((x) => x.id === c3.id), { title: 'Call mom & dad' }));
  await sleep(3); await syncAll([phone, desk, web, phone]);
  for (const d of [phone, web, desk]) {
    const items = d.S.getCalendarItems();
    check(!items.some((x) => x.id === c1.id) && items.find((x) => x.id === c3.id).title === 'Call mom & dad', `${d.name}: delete and edit both applied`);
  }

  console.log('22. Calendar: due reminder fires once per device and moves to its next occurrence');
  const past = new Date(Date.now() - 60000).toISOString();
  const c4 = web.S.upsertCalendarItem({ title: 'Standup', start: past, repeat: 'daily' });
  // upsert moved next into the future; force it due for the test
  const st = web.S.getState(); const cal = web.S.getCalendarNote(false);
  const items = web.S.parseCalendar(cal.content).map((x) => (x.id === c4.id ? Object.assign(x, { next: past }) : x));
  cal.content = web.S.serializeCalendar(items);
  const fired = web.S.takeDueCalendarItems(Date.now());
  check(fired.length === 1 && fired[0].id === c4.id, 'due reminder fired');
  check(web.S.takeDueCalendarItems(Date.now()).length === 0, 'it does not fire twice');
  check(Date.parse(web.S.getCalendarItems().find((x) => x.id === c4.id).next) > Date.now(), 'next occurrence is in the future');
  void st;

  console.log('23. File compares sync (local file notes travel as copies); folder compares stay on their computer');
  const fl = desk.S.createNote({ title: 'a.txt', content: 'one\ntwo', isLocalOnly: true, fileExt: '.txt', select: false });
  const fr = desk.S.createNote({ title: 'b.txt', content: 'one\nthree', isLocalOnly: true, fileExt: '.txt', select: false });
  const job = desk.S.createCompareJob({ kind: 'notes', leftNoteId: fl.id, rightNoteId: fr.id, title: 'a.txt vs b.txt' });
  desk.S.createCompareJob({ kind: 'folders', title: 'C:\\x vs C:\\y' });
  await sleep(3); await syncAll([desk, phone, web]);
  for (const d of [phone, web]) {
    const j = (d.S.getState().compareJobs || []).find((x) => x.id === job.id);
    check(j && j.kind === 'notes' && j.title === 'a.txt vs b.txt', `${d.name}: file compare arrived`);
    check(d.note(fl.id) && d.note(fl.id).content === 'one\ntwo' && d.note(fr.id).content === 'one\nthree' && d.note(fl.id).isLocalOnly, `${d.name}: both file sides arrived as local copies`);
    check(!(d.S.getState().compareJobs || []).some((x) => x.kind === 'folders'), `${d.name}: folder compare did not sync`);
  }
  check(!inSheet(fl.id) && !inSheet(fr.id), 'file copies are not added to the Notes sheet');
  desk.edit(fl.id, 'one\ntwo\nfour'); await sleep(3); await syncAll([desk, phone]);
  check(phone.note(fl.id).content === 'one\ntwo\nfour', 'edit of a compared file reached the other device');
  phone.S.renameCompareJob(job.id, 'Diff'); await sleep(3); await syncAll([phone, desk, web]);
  check(desk.S.getState().compareJobs.find((x) => x.id === job.id).title === 'Diff' && web.S.getState().compareJobs.find((x) => x.id === job.id).title === 'Diff', 'rename synced back');
  web.S.closeCompareJob(job.id); await sleep(3); await syncAll([web, desk, phone]);
  check(!desk.S.getState().compareJobs.some((x) => x.id === job.id) && !phone.S.getState().compareJobs.some((x) => x.id === job.id), 'closing the compare removes it everywhere');
  check(!phone.note(fl.id) && desk.note(fl.id), 'copies are cleaned up; the original file note stays on the desktop');
  check(desk.S.getState().compareJobs.some((x) => x.kind === 'folders'), 'desktop keeps its folder compare');
  await syncAll(); const cw0 = compareWrites, gw1 = groupWrites, sw1 = sheetWrites; await syncAll();
  check(compareWrites === cw0 && groupWrites === gw1 && sheetWrites === sw1, 'steady state: no redundant compare/calendar writes');

  console.log('24. Note + group colors sync; a locked note travels as its encrypted envelope; old A:U writers cannot misplace colors');
  const C1 = web.S.createNote({ title: 'colored', content: 'x', tags: ['GoogleDrive'], select: false }).id;
  const C2 = web.S.createNote({ title: 'plain', content: 'y', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  web.S.updateNote(C1, { color: 'green' });
  const cg = web.S.createGroup('Tinted');
  web.S.setGroupColor(cg.id || cg, 'purple');
  const env = 'BNENC1:c2FsdA==:210000:aXY=:Y3Q=';
  web.S.updateNote(C2, { content: env });
  await sleep(3); await syncAll([web, phone, desk]);
  const cgid = cg.id || cg;
  check(phone.note(C1).color === 'green' && desk.note(C1).color === 'green', 'note color reached phone and desktop');
  check(phone.S.getGroupById(cgid) && phone.S.getGroupById(cgid).color === 'purple' && desk.S.getGroupById(cgid).color === 'purple', 'group color synced');
  check(phone.note(C2).content === env && desk.note(C2).content === env && !phone.note(C2).color, 'locked envelope synced unchanged, no stray color');
  const rowC1 = sheetRows.find((r) => r[0] === C1);
  check(rowC1.length === 24 && JSON.parse(rowC1[21]).id === C1, 'meta_json cell carries the note id');
  // An older app version rewrites A:U in another order (leaves V as it was): ids no longer match V
  const idxC1 = sheetRows.findIndex((r) => r[0] === C1), idxC2 = sheetRows.findIndex((r) => r[0] === C2);
  const a = sheetRows[idxC1].slice(0, 21), b = sheetRows[idxC2].slice(0, 21);
  sheetRows[idxC1] = b.concat([sheetRows[idxC1][21] || '']);
  sheetRows[idxC2] = a.concat([sheetRows[idxC2][21] || '']);
  modCounter++;
  await syncAll([phone]);
  check(phone.note(C1).color === 'green' && !phone.note(C2).color, 'shifted meta cells are ignored (id guard)');
  desk.S.updateNote(C1, { color: '' }); await sleep(3); await syncAll([desk, web, phone]);
  check(web.note(C1).color === '' && phone.note(C1).color === '', 'clearing a color syncs too');

  console.log('25. Manual note order inside a group syncs (later reorder wins) without redundant writes');
  const og = web.S.createGroup('Ordered'); const ogid = og.id || og;
  const O = ['o1', 'o2', 'o3'].map((tt) => web.S.createNote({ title: tt, content: tt, tags: ['GoogleDrive'], groupId: ogid, select: false }).id);
  await sleep(3); await syncAll([web, phone, desk]);
  const orderOf = (d) => d.S.getState().notes.filter((n) => !n.deleted && n.groupId === ogid).sort((x, y) => (x.order || 0) - (y.order || 0)).map((n) => n.title).join(',');
  web.S.reorderNote(O[0], O[2], 'below'); // o1 to the end
  const wantA = orderOf(web);
  await sleep(3); await syncAll([web, phone, desk]);
  check(orderOf(phone) === wantA && orderOf(desk) === wantA, `order reached phone and desktop (${wantA})`);
  check(web.note(O[0]).updatedAt === phone.note(O[0]).updatedAt, 'reordering does not count as a content edit');
  await sleep(3);
  const idOf = (tt) => O[['o1', 'o2', 'o3'].indexOf(tt)];
  const curP = orderOf(phone).split(',');
  phone.S.reorderNote(idOf(curP[2]), idOf(curP[0]), 'above'); // last note to the top
  const wantB = orderOf(phone);
  await sleep(3); await syncAll([phone, web, desk]);
  check(wantB !== wantA && orderOf(web) === wantB && orderOf(desk) === wantB, `later reorder won everywhere (${wantB})`);
  await syncAll(); const sw2 = sheetWrites; await syncAll(); await syncAll();
  check(sheetWrites === sw2, 'steady state: no redundant sheet writes after reorders');

  console.log('26. Custom tags added on the desktop reach the other devices and stay');
  const T1 = O[1];
  desk.S.updateNote(T1, { tags: (desk.note(T1).tags || []).concat(['iş']) });
  await sleep(3); await syncAll([desk, web, phone]); await syncAll();
  check((web.note(T1).tags || []).includes('iş') && (phone.note(T1).tags || []).includes('iş') && (desk.note(T1).tags || []).includes('iş'), 'custom tag on every device');

  console.log('27. Sync added later: blank starter notes stay out, filled local notes join the account');
  const fresh = makeDevice('fresh', { isDesktop: true, loadPortableState: async () => null });
  await fresh.S.init();
  const fst = fresh.S.getState();
  fst.notes = fst.notes.filter((n) => !n.isDefaultWelcome);
  if (!fresh.S.getActiveNotes().length) fresh.S.createNote({ title: '', content: '', select: true });
  const blank = fresh.S.getActiveNotes()[0];
  check(blank && blank.isLocalOnly && !blank.title && !blank.content, 'fresh desktop starts with a blank #Local note');
  const filled = fresh.S.createNote({ title: 'offline', content: 'written before sync', select: true });
  check(filled.isLocalOnly && filled.tags.includes('Local'), 'note written before sync is #Local');
  const cloudBefore = sheetRows.slice(1).filter((r) => r[13] !== 'true').length;
  Object.assign(fst.google, { accessToken: 'tok', folderId: 'f1', mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: 's1' });
  fst.mode = 'sync';
  await fresh.sync(); await sleep(3);
  check(!fresh.note(blank.id) && !inSheet(blank.id), 'blank starter note neither kept nor uploaded');
  check(fresh.has(filled.id) && !fresh.note(filled.id).isLocalOnly && fresh.note(filled.id).tags.includes('GoogleDrive') && !fresh.note(filled.id).tags.includes('Local'), 'filled note now a #GoogleDrive note');
  check(inSheet(filled.id) && fresh.has(T1), 'filled note added to the account and the account notes arrived');
  check(sheetRows.slice(1).filter((r) => r[13] !== 'true').length === cloudBefore + 1, 'no other cloud note removed or added');
  await syncAll([web, phone]);
  check(web.has(filled.id) && phone.has(filled.id), 'other devices received the note written before sync');
  await sleep(3);
  const keptLocal = fresh.S.createNote({ title: 'kept local', content: 'local on purpose', select: true });
  await sleep(3); await fresh.sync();
  check(!inSheet(keptLocal.id) && fresh.note(keptLocal.id).isLocalOnly, 'a #Local note made while sync is on stays local');
  fst.mode = 'local'; fst.google.joinPending = true; // Settings: switch to local (keep notes)
  await sleep(3);
  const offline2 = fresh.S.createNote({ title: 'offline 2', content: 'while sync was off', select: true });
  fst.mode = 'sync'; await sleep(3); await fresh.sync();
  check(inSheet(offline2.id) && !fresh.note(offline2.id).isLocalOnly, 'note made while sync was off joins when sync is back');
  check(!inSheet(keptLocal.id) && fresh.note(keptLocal.id).isLocalOnly, 'earlier #Local note still local');
  check(!fst.google.joinPending, 'join flag cleared after the sync');

  console.log('13. New blank note + a sync before typing: the note survives and nothing else changes (3.7.2 data-loss fix)');
  await syncAll([web]);
  const otherBefore = JSON.stringify(web.note(B));
  const blankNew = web.S.createNote({ title: '', content: '', select: true }) // exactly what 'New note' makes: no title, no tags;
  await sleep(3);
  await web.sync(); await sleep(3); // e.g. opening and closing the sidebar or switching apps triggers a sync
  check(web.has(blankNew.id), 'the just-created blank note is still there after the sync');
  check(web.S.getState().activeNoteId === blankNew.id, 'it is still the open note');
  { const act = web.S.getActiveNote(); web.edit(act.id, 'typed after the sync'); } await sleep(3); // the editor writes into the active note
  check(web.note(blankNew.id).content === 'typed after the sync' && JSON.stringify(web.note(B)) === otherBefore, 'typing lands in the new note; the other note is untouched');
  const blank2 = web.S.createNote({ title: '', content: '', select: false });
  web.S.selectNote(B, false); await sleep(3); await web.sync(); await sleep(3);
  check(web.has(blank2.id), 'a blank note made after the last sync is kept even when not open');

  console.log('14. Version history: saved on leaving a changed note (not while typing/syncing), synced in column W, conflicts keep the losing text, restore, limits');
  await syncAll([web, phone, desk]);
  const V = web.S.createNote({ title: 'versioned', content: 'v1 text', select: true }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  web.edit(V, 'v2 text'); await sleep(3);
  await web.sync(); // periodic 5s sync while still editing must NOT add a version
  check((web.note(V).versions || []).length === 0, 'editing and syncing while still in the note does not add a version yet');
  web.edit(V, 'v2 text more'); await sleep(3);
  check((web.note(V).versions || []).length === 0, 'continuous typing does not add a version per keystroke');
  // Leaving the note saves its pre-edit state ('v1 text') as a version
  web.S.openCalendar();
  check((web.note(V).versions || []).some((v) => v.content === 'v1 text'), 'leaving a changed note saves the pre-edit text as a version');
  check(web.note(V).versions.filter((v) => v.content.startsWith('v2')).length === 0, 'intermediate keystrokes are not saved as versions');
  await syncAll([web, phone, desk]);
  const rowV = sheetRows.find((r) => r[0] === V);
  check(rowV.length === 24 && JSON.parse(rowV[22]).id === V && JSON.parse(rowV[22]).v.some((x) => x.c === 'v1 text'), 'versions_json (column W) carries the note id and the version');
  check(phone.note(V).versions.some((v) => v.content === 'v1 text') && desk.note(V).versions.some((v) => v.content === 'v1 text'), 'phone and desktop received the version');
  // Conflict: phone and desktop edit offline, desktop later; the phone text is kept as a version everywhere
  phone.edit(V, 'phone text'); await sleep(5); desk.edit(V, 'desk text'); await sleep(3);
  await phone.sync(); await desk.sync(); await phone.sync(); await web.sync();
  check(phone.note(V).content === 'desk text' && web.note(V).content === 'desk text', 'newer edit wins on every device');
  check(['phone', 'web', 'desk'].every((nm) => ({ phone, web, desk })[nm].note(V).versions.some((v) => v.content === 'phone text')), 'the losing phone text is a version on every device');
  // Remote wins over an older unsynced edit on this device: the local text is kept as a version
  web.edit(V, 'web unsynced'); web.note(V).updatedAt = new Date(Date.now() - 30000).toISOString();
  desk.edit(V, 'desk again'); await sleep(3); await desk.sync(); await web.sync();
  check(web.note(V).content === 'desk again' && web.note(V).versions.some((v) => v.content === 'web unsynced'), 'a sync that replaces unsynced text here keeps it as a version');
  // Restore: overwrite (current text kept) and as a separate note "Name - date time"
  const old = web.S.getNoteVersions(V).find((v) => v.content === 'v1 text');
  web.S.restoreNoteVersion(V, old.at, 'copy', 'versioned - 08.12.2026 10:00');
  const copyNote = web.S.getState().notes.find((n) => n.title === 'versioned - 08.12.2026 10:00');
  check(copyNote && copyNote.content === 'v1 text' && copyNote.id !== V && web.note(V).content === 'desk again', 'restore as a separate note keeps the original');
  web.S.restoreNoteVersion(V, old.at, 'overwrite');
  check(web.note(V).content === 'v1 text' && web.note(V).versions.some((v) => v.content === 'desk again'), 'restore by overwrite keeps the replaced text as a version');
  await syncAll([web, phone, desk]);
  check(phone.note(V).content === 'v1 text' && desk.note(V).content === 'v1 text', 'the restored text synced');
  // At most 10, newest first
  for (let i = 0; i < 14; i++) web.S.addNoteVersion(web.note(V), { at: new Date(Date.now() - (20 - i) * 60000).toISOString(), title: 'versioned', content: 'bulk ' + i });
  const vs = web.note(V).versions;
  check(vs.length === 10 && vs.every((v, i) => i === 0 || vs[i - 1].at >= v.at), 'at most 10 versions, newest first');
  await syncAll([web, phone, desk]);
  check(phone.note(V).versions.length === 10 && JSON.stringify(phone.note(V).versions.map((v) => v.at)) === JSON.stringify(web.note(V).versions.map((v) => v.at)), 'every device converges on the same 10 versions');
  const writesBefore = sheetWrites; await syncAll([web, phone, desk]);
  check(sheetWrites === writesBefore, 'versions do not cause repeated sheet writes');
  // Locking a note with a password removes its readable versions
  web.edit(V, 'BNENC1:c2FsdA==:210000:aXY=:Y3Q='); await sleep(3);
  check((web.note(V).versions || []).length === 0, 'a password-locked note keeps no readable versions');
  await syncAll([web, phone, desk]);
  check((phone.note(V).versions || []).every((v) => v.content.startsWith('BNENC1:')), 'other devices drop the readable versions too');

  console.log('15. Offline + online edits on the same empty line: both kept, the newer one moved below');
  await syncAll([web, phone, desk]);
  const M = web.S.createNote({ title: 'market', content: 'Market:\n- süt\n', select: false }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  phone.edit(M, 'Market:\n- süt\n- ekmek'); await sleep(5);        // phone offline, written first
  desk.edit(M, 'Market:\n- süt\n- yumurta'); await sleep(3);        // desktop online, written later
  await desk.sync(); await sleep(3); await phone.sync(); await sleep(3); await syncAll([desk, web, phone]);
  const want = 'Market:\n- süt\n- ekmek\n- yumurta';
  check([phone, web, desk].every((d) => d.note(M).content === want), 'both lines kept on every device, older first');
  // the same again, but the newer edit is the offline one; plus an Enter after the line on one side
  phone.edit(M, want + '\n- peynir\n'); await sleep(5);
  web.edit(M, want + '\n- çay'); await sleep(3);
  await phone.sync(); await sleep(3); await web.sync(); await sleep(3); await syncAll([desk, phone, web]);
  check([phone, web, desk].every((d) => d.note(M).content === want + '\n- peynir\n- çay\n'), 'an extra Enter does not leave a blank line between the two additions');
  // edits on different lines merge without conflict
  desk.edit(M, 'MARKET:\n- süt\n- ekmek\n- yumurta\n- peynir\n- çay\n'); await sleep(5);
  phone.edit(M, 'Market:\n- süt\n- ekmek\n- yumurta\n- peynir\n- çay\n- su'); await sleep(3);
  await desk.sync(); await sleep(3); await phone.sync(); await sleep(3); await syncAll([desk, web, phone]);
  check([phone, web, desk].every((d) => d.note(M).content === 'MARKET:\n- süt\n- ekmek\n- yumurta\n- peynir\n- çay\n- su'), 'a title change on one device and a new line on the other both survive');
  // the same line added on both: only once
  desk.edit(M, desk.note(M).content + '\n- tuz'); await sleep(5);
  phone.edit(M, phone.note(M).content + '\n- tuz'); await sleep(3);
  await desk.sync(); await sleep(3); await phone.sync(); await sleep(3); await syncAll([desk, web, phone]);
  check((phone.note(M).content.match(/- tuz/g) || []).length === 1 && desk.note(M).content === phone.note(M).content, 'the same line written on both devices appears once');
  const writes0 = sheetWrites; await syncAll([web, phone, desk]);
  check(sheetWrites === writes0, 'a merged note does not cause repeated sheet writes');
  // direct checks of the merge
  const MT = web.S.mergeNoteText;
  check(MT('', 'a', 'b', true) === 'a\nb' && MT('', 'a', 'b', false) === 'b\na', 'an empty note filled on both devices keeps both texts');
  check(MT('x\ny', 'x2\ny', 'x\ny2', true) === 'x2\ny2', 'changes on different lines merge');
  check(MT('x', 'old edit', 'new edit', true) === 'new edit', 'the same non-empty line rewritten on both: the newer text wins (the other is a version)');
  check(MT('a\n\nb', 'a\nfirst\nb', 'a\nsecond\nb', true) === 'a\nfirst\nsecond\nb', 'an empty line in the middle filled on both devices keeps both');

  check(MT('last', 'last word', 'last\nadded 1\nadded 2', false) === 'last word\nadded 1\nadded 2', 'a line edited on one device never removes the lines another device added below it');
  check(MT('a\nb\nc', 'a\nc', 'a\nb\nnew\nc', false) === 'a\nnew\nc' && MT('a\nb\nc', 'a\nc', 'a\nb\nnew\nc', true) === 'a\nnew\nc', 'a line removed on one device does not take the other device\'s new line with it');
  check(MT('p\nq', 'top\np2\nq', 'p\nq2\nend', false) === 'top\np2\nq2\nend', 'edits and additions on both sides all survive');

  console.log('3.8.44: the first change after "Clear previous versions" keeps its earlier state on every device');
  const CV = web.S.createNote({ title: 'cv', content: 'old text', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  web.edit(CV, 'x1'); web.S.commitNoteSessions(null); await sleep(3);
  web.S.clearAllPreviousVersions(); await sleep(3);
  web.edit(CV, 'x2'); web.S.commitNoteSessions(null); await sleep(3); await syncAll([web, phone, desk]); await syncAll([web, phone, desk]);
  check(web.note(CV).versions.length === 1 && web.note(CV).versions[0].content === 'x1', 'the state before the first new edit is kept, the cleared ones stay away');

  check(MT('p\nq\nz', 'p\nq2\nz', 'q\nnew\nz', false) === 'q2\nnew\nz', 'one device removes a line and adds another, the other rewrites the line between: nothing typed is lost');

  console.log('3.8.45: a phone whose clock runs ahead never undoes what is written or deleted later on another device');
  const SK = web.S.createNote({ title: 'skew', content: 'a', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  const ahead = (d) => { d.note(SK).updatedAt = new Date(Date.now() + 40000).toISOString(); };
  phone.edit(SK, 'a\nphone'); ahead(phone); await phone.sync(); await desk.sync();
  desk.edit(SK, 'a\nphone\ndesk'); await desk.sync(); await phone.sync(); await web.sync();
  check([phone, web, desk].every((d) => d.note(SK).content === 'a\nphone\ndesk'), 'text written later on the desktop stays');
  desk.S.moveNoteToTrash(SK); await desk.sync(); await phone.sync(); await web.sync();
  check([phone, web, desk].every((d) => d.note(SK).deleted), 'moving to the trash stays');
  desk.S.emptyTrash(); await desk.sync(); await phone.sync(); await web.sync(); await syncAll([phone, web, desk]);
  check([phone, web, desk].every((d) => !d.note(SK)) && !inSheet(SK), 'emptying the trash is final on every device');

  console.log('Command-card opacity: the note\'s own value syncs, clearing it goes back to the general setting');
  const CO = web.S.createNote({ title: 'cards', content: '/todo ([ ] "a")', tags: ['GoogleDrive'], select: false }).id;
  await sleep(3); await syncAll([web, phone, desk]);
  check([phone, desk].every((d) => d.note(CO).cmdOpacity === undefined) && desk.S.getEffectiveStyle(desk.note(CO)).cmdOpacity === 1, 'a note without its own value follows the general setting (100%)');
  web.S.updateNote(CO, { cmdOpacity: 0.35 }); await sleep(3);
  await syncAll([web, phone, desk]);
  check([phone, desk].every((d) => d.note(CO).cmdOpacity === 0.35 && d.S.getEffectiveStyle(d.note(CO)).cmdOpacity === 0.35), 'the note\'s 35% reaches the phone and the desktop');
  desk.S.getState().settings.globalStyle.cmdOpacity = 0.8;
  check(desk.S.getEffectiveStyle(desk.note(CO)).cmdOpacity === 0.35 && desk.S.getEffectiveStyle(desk.note(B) || {}).cmdOpacity === 0.8, 'the note\'s own value wins over the general one; other notes use the general one');
  phone.S.updateNote(CO, { cmdOpacity: null }); await sleep(3);
  await syncAll([phone, web, desk]);
  check([web, desk].every((d) => d.note(CO).cmdOpacity == null) && web.S.getEffectiveStyle(web.note(CO)).cmdOpacity === 1, 'clearing it on the phone clears it everywhere');

  console.log('3.8.56: reminders set on a note follow it to the trash, back and away for good; completed ones leave after a year');
  const DAY = 86400000, iso = (off) => new Date(Date.now() + off).toISOString();
  const live = (d, id) => d.S.getCalendarItems().find((x) => x.id === id);
  const raw = (d, id) => d.S.getCalendarItems(true).find((x) => x.id === id);
  const RN = web.S.createNote({ title: 'with reminder', content: 'r', tags: ['GoogleDrive'], select: false }).id;
  const addR = (d, o) => d.S.upsertCalendarItem(Object.assign({ title: 'R', start: iso(DAY), repeat: 'once', every: 1, active: true }, o)).id;
  const r1 = addR(web, { noteId: RN }), r2 = addR(web, { noteId: RN, repeat: 'daily', start: iso(-3 * DAY) });
  const own = addR(web, { noteId: RN, title: 'removed before' }), free = addR(web, { title: 'free' });
  web.S.deleteCalendarItem(own); await sleep(3); await syncAll([web, phone, desk]);
  check(all.every((d) => live(d, r1) && live(d, r2) && live(d, free)), 'reminders on every device');
  desk.S.moveNoteToTrash(RN); await sleep(3); await syncAll([desk, web, phone]);
  check(all.every((d) => !live(d, r1) && !live(d, r2) && live(d, free) && raw(d, r1).del), 'trashing the note removes its reminders from every calendar, others stay');
  check(all.every((d) => !d.S.getTrashCalendarItems().some((x) => x.id === r1) && d.S.getTrashCalendarItems().some((x) => x.id === own)), 'they are not listed on their own next to the trashed note');
  check(all.every((d) => !d.S.takeDueCalendarItems(Date.now() + 5 * DAY).some((x) => x.id === r1 || x.id === r2)), 'and never ring');
  phone.S.restoreNote(RN); await sleep(3); await syncAll([phone, web, desk]); await syncAll([phone, web, desk]);
  check(all.every((d) => live(d, r1) && live(d, r2) && Date.parse(live(d, r2).next) > Date.now() && !live(d, own)), 'restoring the note brings them back (not the one removed before)');
  // trashed by an older app version: the reminder is still live in the calendar
  web.note(RN).deleted = true;
  check(!live(web, r1) && !web.S.takeDueCalendarItems(Date.now() + 5 * DAY).some((x) => x.noteId === RN), 'a note already in the trash does not ring either');
  web.note(RN).deleted = false;
  desk.S.moveNoteToTrash(RN); desk.S.emptyTrash(); await sleep(3); await syncAll([desk, web, phone]); await syncAll([web, phone, desk]);
  check(all.every((d) => !d.note(RN) && raw(d, r1).del && !raw(d, r1).was && !raw(d, r2).was && live(d, free)), 'emptying the trash erases them everywhere');
  // a note that only leaves a device (moved to Local elsewhere) keeps its reminder
  const LN = phone.S.createNote({ title: 'to local', content: 'l', tags: ['GoogleDrive'], select: false }).id;
  const r3 = addR(phone, { noteId: LN }); await sleep(3); await syncAll([phone, web, desk]);
  phone.toLocal(LN); await sleep(3); await syncAll([phone, web, desk]);
  check(!web.note(LN) && all.every((d) => live(d, r3)), 'moving a note to Local does not delete its reminder');
  phone.S.deleteNoteForever(LN); await sleep(3); await syncAll([phone, web, desk]);
  check(all.every((d) => !live(d, r3)), 'deleting it for good does');
  // a year
  const setDone = (d, id, at) => { const n = d.S.getCalendarNote(true); const o = JSON.parse(n.content); o.items.push({ id, title: id, start: at, next: at, repeat: 'once', every: 1, active: false, u: at }); d.S.updateNote(n.id, { content: JSON.stringify(o) }); };
  setDone(web, 'old', iso(-366 * DAY)); setDone(web, 'recent', iso(-364 * DAY)); await sleep(3); await syncAll([web, phone, desk]);
  check(live(phone, 'old') && phone.S.expireDoneCalendarItems() === 1 && phone.S.expireDoneCalendarItems() === 0, 'one completed reminder is older than a year');
  await sleep(3); await syncAll([phone, web, desk]); await syncAll([web, desk, phone]);
  check(all.every((d) => !live(d, 'old') && !raw(d, 'old').was && live(d, 'recent') && live(d, free)), 'it is gone on every device; newer and waiting ones stay');

  console.log('Simultaneous syncs: nothing written by one device is lost under another');
  {
    const PUT = /^PUT .*Notes!A1:X/, READ = /^GET .*Settings!A1:E200/;
    const text = (d, id) => (d.note(id) || {}).content;
    const mk = (d, title, content) => d.S.createNote({ title, content: content || title, tags: ['GoogleDrive'], isLocalOnly: false, select: false }).id;
    for (const [rx, where] of [[READ, 'after reading'], [PUT, 'right before writing']]) {
      const p = mk(phone, 'sim phone'), w = mk(web, 'sim web'); await sleep(3);
      const go = await web.holdSync(rx); await phone.sync(); await go(); await sleep(3);
      await syncAll([phone, web, desk]); await syncAll([phone, web, desk]);
      check(all.every((d) => d.has(p) && d.has(w)) && inSheet(p) && inSheet(w), 'new notes of two devices survive (other device paused ' + where + ')');
    }
    const n = mk(phone, 'sim', 'base'); await sleep(3); await syncAll();
    phone.edit(n, 'base\nfrom phone'); web.edit(n, 'base\nfrom web'); await sleep(3);
    let go = await web.holdSync(READ); await phone.sync(); await go(); await sleep(3); await syncAll(); await syncAll();
    check(all.every((d) => /from phone/.test(text(d, n)) && /from web/.test(text(d, n))), 'both additions to one note are merged');
    phone.edit(n, text(phone, n) + '\nphone again'); web.edit(n, text(web, n) + '\nweb again'); await sleep(3);
    go = await web.holdSync(PUT); await phone.sync(); await go(); await sleep(3); await syncAll(); await syncAll();
    check(/web again/.test(text(phone, n)) && (/phone again/.test(text(phone, n)) || (phone.note(n).versions || []).some((v) => /phone again/.test(v.content))), 'writes in the very same moment: the replaced text is kept as an earlier version');
    const g1 = phone.S.createGroup('SimG1').id, g2 = web.S.createGroup('SimG2').id;
    go = await web.holdSync(/^PUT .*Settings!A5:B5/); await phone.sync(); await go(); await syncAll(); await syncAll();
    check(all.every((d) => d.S.getGroupById(g1) && d.S.getGroupById(g2)), 'groups made on two devices at once both stay');
    const old = mk(phone, 'from an old backup'); phone.note(old)._fromBackup = true; phone.note(old).updatedAt = '2024-01-02T03:04:05.000Z';
    await syncAll();
    check(all.every((d) => d.has(old)), 'a note restored from a backup that is not in the cloud is uploaded, not removed');
  }

  {
    console.log('3.8.69: a phone adds a second calendar row (reminder closed while the app is not running) -> merged into one');
    const at = new Date(Date.now() - 60000).toISOString(), now = new Date().toISOString();
    const n0 = web.S.getCalendarNote(true), its = web.S.parseCalendar(n0.content);
    its.push({ id: 'ack1', title: 'Ack', msg: 'm', start: at, next: new Date(Date.now() + 864e5).toISOString(), repeat: 'daily', every: 1, active: true, u: at, firedU: at });
    web.S.updateNote(n0.id, { content: web.S.serializeCalendar(its) });
    await sleep(5); await syncAll([web, phone, desk]); await syncAll([web, phone, desk]);
    const row = sheetRows.find((r) => r[0] === 'bn_calendar').slice(), o = JSON.parse(row[2]);
    o.items.find((x) => x.id === 'ack1').seen = at; o.items.find((x) => x.id === 'ack1').done = at;
    row[2] = JSON.stringify(o); row[12] = new Date(Date.now() + 5).toISOString();
    // at the same moment the desktop adds a reminder of its own to the first row
    desk.S.upsertCalendarItem({ title: 'Meanwhile', start: new Date(Date.now() + 9e8).toISOString(), repeat: 'once' });
    await desk.sync(); sheetRows.push(row); modCounter++;
    await sleep(8); await syncAll([web, phone, desk]); await syncAll([web, phone, desk]);
    const cals = [web, phone, desk].map((d) => d.S.getCalendarItems());
    check(cals.every((c) => c.find((x) => x.id === 'ack1').done === at), 'closed on every device');
    check(cals.every((c) => c.some((x) => x.title === 'Meanwhile')), 'a reminder added at the same moment is kept');
    check(sheetRows.filter((r) => r[0] === 'bn_calendar').length === 1, 'one calendar row again');
    const calRow = () => JSON.stringify(sheetRows.filter((r) => r[0] === 'bn_calendar')), c0 = calRow(); await syncAll([web, phone, desk]); await syncAll([web, phone, desk]);
    check(calRow() === c0, 'the calendar row stays as it is afterwards');
  }

  {
    console.log('3.8.72: stale older cloud row or _again retry never resurrects deleted lines');
    const DL = desk.S.createNote({
      title: 'Kişisel',
      content: 'To Do\nAlmanca\nFaturayı İste\nNova Player\nGTA Kur\nTV adb',
      tags: ['GoogleDrive'],
      isLocalOnly: false,
      select: false
    }).id;
    await sleep(5); await syncAll([desk, phone, web]);
    // Save the old cloud row (v2: with Nova Player, GTA Kur, TV adb)
    const staleRow = sheetRows.find((r) => r[0] === DL).slice();

    // Step 1 on PC: delete Nova Player and TV adb -> sync (syncedNoteBases now lacks TV adb)
    desk.edit(DL, 'To Do\nAlmanca\nFaturayı İste\nGTA Kur');
    await sleep(5); await desk.sync();
    // Step 2 on PC: delete GTA Kur too (all 3 deleted)
    desk.edit(DL, 'To Do\nAlmanca\nFaturayı İste');
    await sleep(5);
    // Simulate a racing device overwriting the sheet with the older stale row before PC pushes Step 2
    sheetRows = sheetRows.map((r) => (r[0] === DL ? staleRow.slice() : r));
    modCounter++;
    await desk.sync(); await sleep(5); await syncAll([phone, web, desk]);
    const wantClean = 'To Do\nAlmanca\nFaturayı İste';
    check(all.every((d) => d.note(DL).content === wantClean), 'stale older cloud row does not trigger backwards 3-way merge or resurrect TV adb / Nova Player');

    // Step 3: _again retry when a device without syncedStamps races against two successive deletes on PC
    // Before the fix, Pass 1 overwrote syncedNoteBases with Pass 1's remote row (DelA without DelB),
    // causing Pass 2 to treat DelB as a new local addition and resurrect DelB even though PC deleted both!
    const DR = desk.S.createNote({
      title: 'RetryDel',
      content: 'Header\nKeep\nDelA\nDelB',
      tags: ['GoogleDrive'],
      isLocalOnly: false,
      select: false
    }).id;
    await sleep(5); await syncAll([desk, phone, web]);
    // PC deletes DelB and syncs (Pass 1 remote for phone will see Header\nKeep\nDelA)
    desk.edit(DR, 'Header\nKeep\nDelA');
    await sleep(5); await desk.sync();
    // Phone has no syncedStamps/syncedBases and a copy with DelB that is newer than Pass 1's remote
    phone.S.getState().google.syncedNoteStamps = null;
    phone.S.getState().google.syncedNoteBases = null;
    phone.edit(DR, 'Header\nKeep\nDelA\nDelB');
    await sleep(5);
    // Pause phone after Step 1 GET (which saw Header\nKeep\nDelA), then PC deletes DelA too (newest!)
    const goPhone = await phone.holdSync(/^GET .*Settings!A1:E200/);
    desk.edit(DR, 'Header\nKeep');
    await sleep(5); await desk.sync();
    await goPhone();
    await sleep(5); await syncAll([desk, phone, web]);
    check(all.every((d) => d.note(DR).content === 'Header\nKeep'), '_again retry without prior base does not fabricate a fake base or resurrect DelB');

    // Step 4: _again retry when phone DOES have a prior base and edits Header while PC deletes DelB then DelA
    const DR2 = desk.S.createNote({
      title: 'RetryDel2',
      content: 'Header\nKeep\nDelA\nDelB',
      tags: ['GoogleDrive'],
      isLocalOnly: false,
      select: false
    }).id;
    await sleep(5); await syncAll([desk, phone, web]);
    desk.edit(DR2, 'Header\nKeep\nDelA');
    await sleep(5); await desk.sync();
    phone.edit(DR2, 'Header2\nKeep\nDelA\nDelB');
    await sleep(5);
    const resumePhone = await phone.holdSync(/^GET .*Settings!A1:E200/);
    desk.edit(DR2, 'Header\nKeep');
    await sleep(5); await desk.sync();
    await resumePhone();
    await sleep(5); await syncAll([desk, phone, web]);
    check(all.every((d) => d.note(DR2).content === 'Header2\nKeep'), '_again retry keeps true common base and never resurrects DelB when DelA is also deleted');
  }

  console.log(`[sync-devices] all ${passed} checks passed`);
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });




