// Shared (co-edited) notes + rich text sync simulation.
// Two Google accounts (owner with desktop + phone, friend with a browser) and a stranger run their own
// copy of storage.js + googleSync.js against one fake Google Drive/Sheets backend with per-file ACLs.
// Usage: node tests/shared_notes_test.js <repoRoot>
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[2] || path.join(__dirname, '..');
const storageSrc = fs.readFileSync(path.join(root, 'web/js/storage.js'), 'utf8');
const syncSrc = fs.readFileSync(path.join(root, 'web/js/googleSync.js'), 'utf8');

// ---------------- fake Google backend ----------------
const USERS = { tok_owner: 'owner@example.com', tok_friend: 'friend@example.com', tok_stranger: 'stranger@example.com' };
const files = new Map(); // id -> { owner, acl:Set(email), notes: rows|null, settings: rows[] }
let fileSeq = 0;
const mails = [];
function newFile(owner, extra) {
  const id = 'sheet' + String(++fileSeq).padStart(4, '0') + 'abcdefghijklmnopqrstuv';
  files.set(id, Object.assign({ owner, acl: new Set([owner]), notes: null, settings: [] }, extra || {}));
  return id;
}
const personal = { owner: newFile('owner@example.com'), friend: newFile('friend@example.com'), stranger: newFile('stranger@example.com') };

const res = (status, obj) => ({ ok: status >= 200 && status < 300, status, body: typeof obj === 'string' ? obj : JSON.stringify(obj || {}) });
function backend(url, opts) {
  const o = opts || {};
  const tok = String((o.headers && o.headers.Authorization) || '').replace('Bearer ', '');
  const who = USERS[tok];
  if (!who) return res(401, { error: { message: 'bad token' } });
  let m;
  if (url.includes('/oauth2/v3/userinfo')) return res(200, { email: who, name: who });
  if ((m = url.match(/\/drive\/v3\/files\/([^/?]+)\/permissions/)) && o.method === 'POST') {
    const f = files.get(m[1]); if (!f) return res(404, { error: { message: 'not found' } });
    if (f.owner !== who) return res(403, { error: { message: 'forbidden' } });
    const body = JSON.parse(o.body);
    f.acl.add(body.emailAddress);
    const em = new URL(url).searchParams.get('emailMessage') || '';
    mails.push({ to: body.emailAddress, role: body.role, msg: em, notify: url.includes('sendNotificationEmail=true') });
    return res(200, { id: 'perm1' });
  }
  if (url.includes('/drive/v3/files?fields=id') && o.method === 'POST') {
    const body = JSON.parse(o.body);
    if (body.mimeType !== 'application/vnd.google-apps.spreadsheet') return res(400, {});
    return res(200, { id: newFile(who, { name: body.name }) });
  }
  if ((m = url.match(/\/drive\/v3\/files\/([^/?]+)$/)) && o.method === 'DELETE') {
    const f = files.get(m[1]); if (!f) return res(404, { error: { message: 'not found' } });
    if (f.owner !== who) return res(403, { error: { message: 'forbidden' } });
    files.delete(m[1]); return res(204, '');
  }
  if ((m = url.match(/\/drive\/v3\/files\/([^/?]+)\?fields=modifiedTime/))) return res(200, { modifiedTime: 'm' + Date.now() + Math.random() });
  if ((m = url.match(/\/v4\/spreadsheets\/([^/:]+):batchUpdate/))) {
    const f = files.get(m[1]); if (!f || !f.acl.has(who)) return res(403, { error: { message: 'forbidden' } });
    return res(200, {});
  }
  if ((m = url.match(/\/v4\/spreadsheets\/([^/]+)\/values\/([^?]+)/))) {
    const f = files.get(m[1]);
    if (!f) return res(404, { error: { message: 'Requested entity was not found.' } });
    if (!f.acl.has(who)) return res(403, { error: { message: 'The caller does not have permission' } });
    const range = decodeURIComponent(m[2]);
    if (range.startsWith('Notes!')) {
      if (o.method === 'PUT') {
        const rows = JSON.parse(o.body).values;
        while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
        f.notes = rows; return res(200, {});
      }
      return res(200, { values: f.notes ? JSON.parse(JSON.stringify(f.notes)) : [] });
    }
    if (range.startsWith('Settings!')) {
      if (o.method === 'PUT') {
        const vals = JSON.parse(o.body).values;
        const start = Number((range.match(/A(\d+)/) || [0, 1])[1]) - 1;
        vals.forEach((r, i) => { f.settings[start + i] = r; });
        return res(200, {});
      }
      return res(200, { values: f.settings.filter(Boolean) });
    }
  }
  return res(200, {});
}

let lastScopes = '';
function makeDevice(name, token, personalId, flags) {
  const sb = {
    console, Date, Map, Set, JSON, Promise, URLSearchParams, URL, setTimeout, clearTimeout,
    navigator: { language: 'en-US', languages: ['en-US'] },
    sessionStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    crypto: { randomUUID: () => name + '_' + Math.random().toString(36).slice(2, 10), getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 255) | 0; return a; } },
  };
  sb.window = sb;
  sb.BN_BRIDGE = Object.assign({
    isDesktop: false, isAndroid: false,
    loadPortableState: async () => ({ mode: 'sync', onboarded: true, google: { accessToken: token, clientId: 'x.apps.googleusercontent.com', folderId: 'f_' + name, mediaFolderId: 'm1', attachmentsFolderId: 'a1', spreadsheetId: personalId }, notes: [], pendingRemoteDeletes: [] }),
    savePortableState: () => {},
    startGoogleOAuthDesktop: async (cid, scopes) => { lastScopes = scopes; return { access_token: token, expires_in: 3600 }; },
    startGoogleOAuthAndroid: async (cid, scopes) => { lastScopes = scopes; return { access_token: token, expires_in: 3600 }; },
    httpFetch: async (url, opts) => backend(url, opts),
  }, flags);
  vm.createContext(sb);
  vm.runInContext(storageSrc, sb);
  vm.runInContext(syncSrc, sb);
  const S = sb.BN_STORAGE, G = sb.BN_GOOGLE_SYNC;
  return {
    name, S, G,
    async init() { await S.init(); S.getState().notes = S.getState().notes.filter((n) => n.title !== '' || n.content !== ''); },
    sync: () => G.syncNow({ force: true }),
    shared: () => S.getState().notes.filter((n) => n.share && n.share.sheetId && !n.deleted),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
function check(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('  ok  ' + msg); }

(async () => {
  const desk = makeDevice('desk', 'tok_owner', personal.owner, { isDesktop: true });
  const phone = makeDevice('phone', 'tok_owner', personal.owner, { isAndroid: true });
  const friend = makeDevice('friend', 'tok_friend', personal.friend, { isAndroid: true });
  const stranger = makeDevice('stranger', 'tok_stranger', personal.stranger, { isAndroid: true });
  for (const d of [desk, phone, friend, stranger]) await d.init();

  console.log('0. Base sign-in stays drive.file only');
  check(!desk.G.SCOPES.includes('auth/spreadsheets'), 'base SCOPES do not include the Sheets scope');

  console.log('1. Owner invites a friend: a NEW shared note in its own spreadsheet');
  const src = desk.S.createNote({ title: 'Trip plan', content: 'day 1: museum', tags: ['travel', 'Local'], isLocalOnly: true });
  const before = desk.S.getState().notes.length;
  const inv = await desk.G.createSharedNote(src, 'friend@example.com');
  check(/auth\/spreadsheets/.test(lastScopes) && /drive\.file/.test(lastScopes), 'sharing asked once for the extra Sheets scope (plus drive.file)');
  check(desk.S.getState().notes.length === before + 1 && inv.note.id !== src.id, 'invite created a separate new note');
  check(!src.share && src.deleted === true, 'original note moved to the trash (no duplicate)');
  check(desk.S.getState().activeNoteId === inv.note.id, 'the new shared note is the open note');
  check(inv.note.tags.includes('Shared') && inv.note.tags.includes('travel') && !inv.note.tags.includes('Local'), 'new note carries #Shared and the custom tags');
  check(inv.note.share.role === 'owner' && inv.note.isLocalOnly === true, 'shared note is owner-side and kept out of the personal sheet');
  check(files.get(inv.sheetId).acl.has('friend@example.com'), 'friend got writer access to the shared spreadsheet');
  check(mails.length === 1 && mails[0].notify && mails[0].msg.includes('#join=' + inv.sheetId), 'invite e-mail carries the join link');
  check(inv.link === 'https://egegurkan.github.io/ByteNotes/#join=' + inv.sheetId, 'join link format');
  await desk.sync();
  check(!(files.get(personal.owner).notes || []).slice(1).some((r) => r[0] === inv.note.id), 'shared note is not written into the personal Notes sheet');
  check(String((files.get(personal.owner).settings[3] || [])[1] || '').includes(inv.sheetId), 'personal Settings registry lists the shared sheet');

  console.log('2. Stranger cannot open it; friend joins with the link');
  let strangerErr = '';
  try { await stranger.G.joinSharedNote(inv.link); } catch (e) { strangerErr = e.message; }
  check(/403|permission/i.test(strangerErr), 'stranger without access is refused');
  check(friend.G.parseShareCode('Code: ' + inv.sheetId) === '' && friend.G.parseShareCode(inv.sheetId) === inv.sheetId, 'bare code accepted, junk rejected');
  const joined = await friend.G.joinSharedNote(inv.link);
  check(joined.note.content === 'day 1: museum' && joined.note.title === 'Trip plan', 'friend sees the shared text');
  check(joined.note.tags.includes('Shared') && joined.note.share.role === 'guest', 'friend copy is tagged Shared (guest)');
  const again = await friend.G.joinSharedNote(inv.sheetId);
  check(again.already && friend.shared().length === 1, 'joining twice does not duplicate the note');

  console.log('3. Co-editing both ways (newer edit wins)');
  await sleep(5);
  friend.S.updateNote(joined.note.id, { content: 'day 1: museum\nday 2: beach' });
  await friend.sync(); await desk.sync();
  check(desk.S.getNoteById(inv.note.id).content.includes('day 2: beach'), 'owner receives the friend edit');
  await sleep(5);
  desk.S.updateNote(inv.note.id, { content: 'day 1: museum\nday 2: beach\nday 3: hike', richHtml: 'day 1: <b>museum</b><br>day 2: beach<br>day 3: hike', richFor: 'x' });
  await desk.sync(); await friend.sync();
  const fn = friend.S.getNoteById(joined.note.id);
  check(fn.content.endsWith('day 3: hike'), 'friend receives the owner edit');
  check(fn.richHtml && fn.richHtml.includes('<b>museum</b>'), 'formatting (rich text) travels with the shared note');
  check(fn.tags.includes('Shared') && !fn.tags.includes('Local'), 'friend copy keeps exactly one service tag (#Shared)');

  // Both accounts write into the empty line at the end before syncing: both lines stay, nothing is overwritten
  await sleep(5);
  const baseTxt = fn.content;
  friend.S.updateNote(joined.note.id, { content: baseTxt + '\nday 4: friend idea' }); await sleep(5);
  desk.S.updateNote(inv.note.id, { content: baseTxt + '\nday 4: owner idea' }); await sleep(3);
  await desk.sync(); await friend.sync(); await desk.sync();
  const mergedWant = baseTxt + '\nday 4: friend idea\nday 4: owner idea';
  check(friend.S.getNoteById(joined.note.id).content === mergedWant && desk.S.getNoteById(inv.note.id).content === mergedWant, 'shared note: both accounts keep their line in the same spot, the newer one below');

  const shg = desk.S.createGroup('Paylaşılan'); const shgId = shg.id || shg;
  desk.S.moveNoteToGroup(inv.note.id, shgId);
  await sleep(3); await desk.sync();
  console.log('4. Owner’s second device picks the shared note up from the registry');
  const first = await phone.sync();
  check(first.sharedNeedsScope === true && phone.shared().length === 0, 'second device asks for the Sheets permission before opening shared notes');
  await phone.G.enableSharing();
  await phone.sync();
  const pn = phone.shared();
  check(pn.length === 1 && pn[0].share.sheetId === inv.sheetId && pn[0].content === mergedWant, 'phone auto-joined the shared note');
  check(pn[0].groupId === shgId, 'phone puts the shared note into the same group as the desktop');
  phone.S.updateNote(pn[0].id, { pinned: true });
  await sleep(3); await phone.sync(); await desk.sync();
  check(desk.S.getNoteById(inv.note.id).pinned === true && desk.S.getNoteById(inv.note.id).groupId === shgId, 'pin on the phone reaches the desktop copy');

  console.log('5. Friend removes #Shared: local again, no longer synced, cannot silently rejoin');
  friend.G.detachSharedNote(joined.note.id);
  const fd = friend.S.getNoteById(joined.note.id);
  check(!fd.share && fd.tags.includes('GoogleDrive') && !fd.tags.includes('Shared') && !fd.tags.includes('Local') && !fd.isLocalOnly, 'detached note is a normal Drive note again');
  await friend.sync();
  check((files.get(personal.friend).notes || []).slice(1).some((r) => r[0] === joined.note.id), 'detached note moved into the friend personal Drive sheet');
  await sleep(5);
  friend.S.updateNote(joined.note.id, { content: 'private change' });
  await friend.sync(); await desk.sync();
  check(!desk.S.getNoteById(inv.note.id).content.includes('private change'), 'edits after detaching stay private');
  check(friend.shared().length === 0, 'friend registry does not re-add the detached note');
  const reg = JSON.parse((files.get(personal.friend).settings[3] || [])[1] || '[]');
  check(reg.some((e) => e.sheetId === inv.sheetId && e.detached), 'friend registry keeps a detached tombstone');
  const rejoin = await friend.G.joinSharedNote(inv.link);
  check(!rejoin.already && rejoin.note.id !== joined.note.id && rejoin.note.share.sheetId === inv.sheetId, 'a new invite/link joins as a fresh shared note');
  await friend.sync(); await friend.sync();
  check(friend.shared().length === 1, 'the fresh join is not undone by the old tombstone on the next syncs');

  console.log('6. Owner detaches on the phone -> desktop follows');
  phone.G.detachSharedNote(pn[0].id);
  await phone.sync(); await desk.sync();
  check(desk.shared().length === 0 && desk.S.getNoteById(inv.note.id).tags.includes('GoogleDrive'), 'desktop dropped sharing too (registry tombstone)');
  await desk.sync(); await phone.sync();
  const ownerRows = (files.get(personal.owner).notes || []).slice(1).filter((r) => r[0] === inv.note.id);
  check(ownerRows.length === 1 && ownerRows[0][13] === 'false', 'owner note is back in the personal Drive sheet exactly once');
  check(!phone.S.getNoteById(inv.note.id).isLocalOnly && !desk.S.getNoteById(inv.note.id).isLocalOnly, 'both owner devices keep it as a Drive note');

  console.log('6b. Deleting a shared note forever on one device removes it on the other without turning it into a personal Drive note');
  const tmpNote = desk.S.createNote({ title: 'DeleteMeShared', content: 'shared secret', isLocalOnly: false });
  const inv2 = await desk.G.createSharedNote(tmpNote, 'friend@example.com');
  await desk.sync(); await phone.sync();
  const phoneCopy2 = phone.shared().find((x) => x.share.sheetId === inv2.sheetId);
  check(!!phoneCopy2, 'phone auto-joined second shared note');
  await sleep(5);
  phone.S.deleteNoteForever(phoneCopy2.id, { ignoreProtect: true });
  await phone.sync(); await desk.sync(); await phone.sync();
  check(!desk.S.getNoteById(inv2.note.id) && !phone.S.getNoteById(phoneCopy2.id), 'permanently deleted shared note is gone on both devices');
  const leakedRows = (files.get(personal.owner).notes || []).slice(1).filter((r) => r[0] === inv2.note.id || r[0] === phoneCopy2.id);
  check(leakedRows.length === 0, 'permanently deleted shared note was never converted into a personal Drive note');

  check(!files.has(inv2.sheetId), 'the spreadsheet of a shared note its owner deleted forever left Google Drive too');
  check(files.has(inv.sheetId), 'no other shared spreadsheet was deleted');

  console.log('6c. The owner deletes a shared note forever: a guest copy in the trash goes, a copy in use stays as an own note');
  const own3 = desk.S.createNote({ title: 'G3', content: 'both', isLocalOnly: false });
  const inv3 = await desk.G.createSharedNote(own3, 'friend@example.com');
  const g3 = (await friend.G.joinSharedNote(inv3.link)).note;
  await friend.sync(); await sleep(5);
  desk.S.moveNoteToTrash(inv3.note.id); await desk.sync(); await friend.sync();
  check(friend.S.getNoteById(g3.id).deleted === true, 'trashing it reaches the guest');
  desk.S.emptyTrash(); await desk.sync(); await friend.sync(); await friend.sync();
  check(!files.has(inv3.sheetId) && !friend.S.getNoteById(g3.id), 'after emptying the trash the spreadsheet and the guest copy are gone');
  const own4 = desk.S.createNote({ title: 'G4', content: 'keep me', isLocalOnly: false });
  const inv4 = await desk.G.createSharedNote(own4, 'friend@example.com');
  const g4 = (await friend.G.joinSharedNote(inv4.link)).note;
  await friend.sync(); await sleep(5);
  desk.S.deleteNoteForever(inv4.note.id, { ignoreProtect: true }); await desk.sync(); await friend.sync(); await friend.sync();
  const kept4 = friend.S.getNoteById(g4.id);
  check(kept4 && !kept4.deleted && !kept4.share && kept4.content === 'keep me', 'a guest who still uses the note keeps it as their own');
  friend.G.detachSharedNote(rejoin.note.id); await friend.sync();
  check(files.has(inv.sheetId), 'a guest never deletes the owner\'s spreadsheet');

  console.log('6d. Sharing a protected note preserves protections, pin, versions, calendar links, and survives concurrent text edits');
  const protSrc = desk.S.createNote({ title: 'ProtectedShared', content: 'keep safe', isLocalOnly: false });
  desk.S.addNoteVersion(protSrc, desk.S.snapshotOfNote(protSrc), true);
  desk.S.updateNote(protSrc.id, { content: 'keep safe v2', pinned: true, protectDelete: true, protectEdit: true, protectAt: desk.S.laterThan() });
  const linkedCal = desk.S.upsertCalendarItem({ title: 'LinkedReminder', start: new Date(Date.now() + 86400000).toISOString(), repeat: 'once', every: 1, active: true, noteId: protSrc.id });
  const invProt = await desk.G.createSharedNote(protSrc, 'friend@example.com');
  check(invProt.note.protectDelete === true && invProt.note.protectEdit === true && invProt.note.pinned === true, 'createSharedNote copies protectDelete, protectEdit and pinned');
  check(Array.isArray(invProt.note.versions) && invProt.note.versions.length >= 1, 'createSharedNote preserves previous versions');
  check(desk.S.getCalendarItems(false).find((x) => x.id === linkedCal.id).noteId === invProt.note.id, 'createSharedNote re-links calendar reminders to the new shared note id');
  const friendProt = (await friend.G.joinSharedNote(invProt.link)).note;
  check(friendProt.protectDelete === true && friendProt.protectEdit === true, 'joined shared note receives protectDelete and protectEdit');
  // Concurrent text edit from a collaborator with stale protectDelete=false must NOT wipe owner's newer protectAt
  await sleep(5);
  const fNote = friend.S.getNoteById(friendProt.id);
  fNote.protectDelete = false; delete fNote.protectAt;
  friend.S.updateNote(friendProt.id, { content: 'keep safe v2\nfriend line' }, { ignoreProtect: true });
  await friend.sync(); await desk.sync(); await friend.sync();
  check(desk.S.getNoteById(invProt.note.id).protectDelete === true && friend.S.getNoteById(friendProt.id).protectDelete === true, 'concurrent text edit from stale collaborator does not wipe protectDelete');
  check(desk.S.getNoteById(invProt.note.id).content.includes('friend line'), 'concurrent text edit still arrives while protection stays intact');
  // Explicit toggle off with newer protectAt DOES propagate
  await sleep(5);
  desk.S.updateNote(invProt.note.id, { protectDelete: false, protectAt: desk.S.laterThan(desk.S.getNoteById(invProt.note.id).protectAt) }, { ignoreProtect: true });
  await desk.sync(); await friend.sync();
  check(friend.S.getNoteById(friendProt.id).protectDelete === false, 'explicit protection toggle off with newer protectAt syncs to collaborator');
  desk.G.detachSharedNote(invProt.note.id);
  check(desk.S.getNoteById(invProt.note.id).protectEdit === true, 'detached shared note keeps remaining protections');

  console.log('6e. Shared note: stale older sheet row never resurrects deleted lines');
  const staleSrc = desk.S.createNote({ title: 'StaleShared', content: 'A\nB\nC\nD', isLocalOnly: false });
  const invStale = await desk.G.createSharedNote(staleSrc, 'friend@example.com');
  await desk.sync();
  const staleSnap = JSON.parse(JSON.stringify(files.get(invStale.sheetId).notes));
  await sleep(5);
  desk.S.updateNote(invStale.note.id, { content: 'A\nC' });
  await desk.sync(); // n.share.seen/base now lacks B and D
  await sleep(5);
  desk.S.updateNote(invStale.note.id, { content: 'A' });
  // Overwrite shared sheet with older staleSnap (which still had B, C, D)
  files.get(invStale.sheetId).notes = staleSnap;
  await desk.sync();
  check(desk.S.getNoteById(invStale.note.id).content === 'A', 'stale older shared row does not resurrect deleted lines B / D');

  console.log('7. rich_json column: safe against shifted rows');
  const row = desk.G.serializeNoteToSheetRow({ id: 'n1', title: 't', content: 'a', tags: [], media: [], attachments: [], richHtml: '<b>a</b>', richFor: 'k' });
  check(desk.G.NOTES_HEADERS[20] === 'rich_json' && row.length === 24 && desk.G.NOTES_HEADERS[21] === 'meta_json' && desk.G.NOTES_HEADERS[22] === 'versions_json' && desk.G.NOTES_HEADERS[23] === 'custom_bg_json', 'row has 24 columns: rich_json, meta_json, versions_json, custom_bg_json');
  check(desk.G.deserializeRowToNote(row).richHtml === '<b>a</b>', 'rich text round-trips through the sheet');
  const shifted = row.slice(); shifted[0] = 'other';
  check(desk.G.deserializeRowToNote(shifted).richHtml === null, 'formatting is ignored when it belongs to another note id');
  const vrow = desk.G.serializeNoteToSheetRow({ id: 'n2', title: 't', content: 'now', tags: [], media: [], attachments: [], versions: [{ at: '2026-12-01T10:00:00.000Z', title: 't', content: 'before' }] });
  check(desk.G.deserializeRowToNote(vrow).versions[0].content === 'before', 'versions round-trip through the sheet (shared rows too)');
  const vshift = vrow.slice(); vshift[0] = 'other';
  check(desk.G.deserializeRowToNote(vshift).versions.length === 0, 'versions are ignored when they belong to another note id');
  const huge = Array.from({ length: 10 }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 1, 10, 59 - i)).toISOString(), title: 't', content: String(i).repeat(9000) }));
  const hcell = desk.G.serializeNoteToSheetRow({ id: 'n3', title: 't', content: 'x', tags: [], media: [], attachments: [], versions: huge })[22];
  check(hcell.length <= 48000 && JSON.parse(hcell).v.length >= 4 && JSON.parse(hcell).v[0].at === huge[0].at, 'big versions: the newest that fit one Sheets cell are kept in the cloud');

  console.log(`[shared-notes] all ${passed} checks passed`);
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
