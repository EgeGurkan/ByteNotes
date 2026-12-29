// Race test for the synced "seen / closed" state of reminder notifications.
// Two apps (storage.js + googleSync.js) and two phones whose app is closed (the steps of BackgroundSyncJobService.java)
// work on one fake sheet at the same time. Every request waits a random moment before it reaches the sheet and before
// its answer arrives, so reads and writes overlap in ever new orders. "Rough" rounds add wrong clocks, failing
// requests, answers that get lost, devices that are offline for a while, apps that are killed and started again in the
// middle of a sync, a new date that rings meanwhile and a reminder that is deleted meanwhile.
// Usage: node tests/reminder_race_test.js <repoRoot> [rounds] [seed]
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = process.argv[2] || path.join(__dirname, '..');
const ROUNDS = Number(process.argv[3]) || 120, SEED = Number(process.argv[4]) || 1;
const src = ['storage.js', 'googleSync.js'].map((f) => fs.readFileSync(path.join(root, 'web/js', f), 'utf8'));
let rnd = 1;
const rand = () => { rnd = (rnd * 1103515245 + 12345) & 0x7fffffff; return rnd / 0x7fffffff; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lag = () => sleep(Math.floor(rand() * 7));
const CAL = 'bn_calendar', DAY = 86400000;
let rows = null, mod = 0, rough = false;
const chance = (x) => rough && rand() < x;

function clock(skew) {
  return class extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + skew); } static now() { return Date.now() + skew; } };
}
function app(name, skew, saved) {
  let dead = false, state = saved || null, offline = false;
  const sb = { console: { log() {}, warn() {}, error() {}, info() {} }, Date: skew ? clock(skew) : Date, Map, Set, JSON, Promise, URLSearchParams, setTimeout, clearTimeout, navigator: { language: 'en-US', languages: ['en-US'] },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => name + '_' + Math.random().toString(36).slice(2, 12), getRandomValues: (a) => a.map(() => (Math.random() * 255) | 0) } };
  sb.window = sb;
  sb.BN_BRIDGE = { isDesktop: name === 'desk', isAndroid: false, savePortableState(st) { if (!dead) state = JSON.stringify(st); },
    loadPortableState: async () => (saved ? JSON.parse(saved) : { mode: 'sync', onboarded: true, google: { accessToken: 't', folderId: 'f', mediaFolderId: 'm', attachmentsFolderId: 'a', spreadsheetId: 's' }, notes: [], pendingRemoteDeletes: [] }),
    httpFetch: async (url, o) => {
      o = o || {}; await lag();
      if (dead) return new Promise(() => {}); // the app was killed
      if (offline) throw new Error('Failed to fetch');
      if (chance(0.05)) return { ok: false, status: 503, body: '{"error":{"code":503,"message":"busy"}}' };
      let out = {};
      if (url.includes('fields=modifiedTime')) out = { modifiedTime: 'm' + mod };
      else if (url.includes('Notes!A1:X') && o.method === 'PUT') {
        // Like the Sheets API: only the rows of the request change, rows below them stay
        const v = JSON.parse(o.body).values;
        rows = v.concat((rows || []).slice(v.length));
        while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
        mod++;
      } else if (url.includes('Notes!A1:X')) out = { values: JSON.parse(JSON.stringify(rows || [])) };
      else if (url.includes('Settings!')) out = { values: [] };
      await lag();
      if (dead) return new Promise(() => {});
      if (chance(0.04)) throw new Error('Failed to fetch'); // it arrived, only the answer got lost
      return { ok: true, status: 200, body: JSON.stringify(out) };
    } };
  vm.createContext(sb); src.forEach((s) => vm.runInContext(s, sb));
  const S = sb.BN_STORAGE;
  return { name, S, init: () => S.init(), sync: () => sb.BN_GOOGLE_SYNC.syncNow({ force: true }).catch((e) => { if (!rough) throw new Error(name + ': ' + e.message); }),
    offline(v) { offline = v; }, kill() { S.persist(true); dead = true; return state; }, mark: (id, at, state) => S.markReminders([{ id, at, state }]), items: () => S.getCalendarItems() };
}

// The closed app of a phone, step by step like BackgroundSyncJobService.performSync / ReminderReceiver.
// The Java file says whether it still trusts its own append or checks the cloud again before it forgets a mark.
const java = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/bytenotes/app/BackgroundSyncJobService.java'), 'utf8');
const CONFIRMS = java.includes('confirmSoon('), UNITES = java.includes('uniteCalendars(');
const ms = (v) => Date.parse(v || '') || 0;
function unite(list) {
  const out = new Map();
  list.forEach((raw) => (JSON.parse(raw).items || []).forEach((x) => {
    const c = out.get(x.id);
    if (!c) { out.set(x.id, Object.assign({}, x)); return; }
    const newer = ms(x.u) !== ms(c.u) ? ms(x.u) > ms(c.u) : !!x.del !== !!c.del ? !!x.del : ms(x.firedU) > ms(c.firedU);
    const win = Object.assign({}, newer ? x : c);
    ['seen', 'done'].forEach((k) => { const v = Math.max(ms(x[k]), ms(c[k])); if (v && !win.del) win[k] = new Date(v).toISOString(); });
    out.set(x.id, win);
  }));
  return { v: 1, items: Array.from(out.values()) };
}
function phone(name, skew) {
  const now = () => Date.now() + (skew || 0);
  const p = { name, acks: {}, last: null, close(id, at) { p.acks[id] = Math.max(at, p.acks[id] || 0); },
    async job() {
      const sent = Object.assign({}, p.acks);
      if (chance(0.08)) return; // no connection
      await lag(); const got = JSON.parse(JSON.stringify(rows || [])); await lag();
      const cal = got.filter((r) => r[0] === CAL && String(r[13]) !== 'true');
      if (!cal.length) return;
      const best = cal.reduce((a, r) => (ms(r[12]) > ms(a[12]) ? r : a));
      const o = UNITES ? unite(cal.map((r) => r[2])) : JSON.parse(best[2]);
      p.last = o.items;
      let changed = false;
      o.items.forEach((it) => { const at = sent[it.id]; if (it.del || !at || at < ms(it.firedU) || at <= ms(it.done)) return; it.seen = it.done = new Date(at).toISOString(); changed = true; });
      if (changed) {
        const r = best.slice(); r[2] = JSON.stringify(o); r[12] = new Date(Math.max(now(), ms(best[12]) + 1)).toISOString();
        await lag(); rows.push(r); mod++; await lag();
        if (chance(0.1)) return; // Android stopped the job
        if (CONFIRMS) return;
      }
      Object.keys(sent).forEach((id) => { if (p.acks[id] <= sent[id]) delete p.acks[id]; });
    } };
  return p;
}

async function round(n) {
  rough = false; rnd = SEED * 7919 + n * 104729; rows = null; mod = 0;
  const hard = n % 3 !== 0, skew = () => (hard ? Math.round((rand() - 0.5) * (n % 5 === 0 ? 2 * DAY : 240000)) : 0); // clocks up to a day wrong
  const apps = [app('desk', skew()), app('web', skew()), app('mobile', skew())];
  const phones = [phone('phone', skew()), phone('tablet', skew())]; // 'mobile' is the open app of the same phone as phones[0]
  for (const d of apps) await d.init();
  const at = Math.floor(Date.now() / 1000) * 1000 - 300000, at2 = at + 60000, iso = (x) => new Date(x).toISOString();
  const N = 8, ids = Array.from({ length: N }, (_, i) => 'r' + i);
  const cal = apps[0].S.getCalendarNote(true);
  // r6: its next date is due during the round. r7: gets deleted
  apps[0].S.updateNote(cal.id, { content: apps[0].S.serializeCalendar(ids.map((id) => ({ id, title: id, msg: '', start: iso(at), next: iso(id === 'r6' ? at2 : at + DAY), repeat: 'daily', every: 1, active: true, u: iso(at - DAY), firedU: iso(at) }))) });
  await apps[0].sync(); for (const d of apps) { await d.sync(); await d.sync(); }
  rough = hard;
  const want = {}, notes = [], jobs = [], added = [];
  const step = async (f) => { await sleep(Math.floor(rand() * 45)); await f(); };
  const close = async (who, id, when, state) => {
    if (who < 3) { apps[who].mark(id, when, state); await apps[who].sync(); } else { phones[who - 3].close(id, when); await phones[who - 3].job(); }
  };
  const readAcks = () => Object.keys(phones[0].acks).forEach((id) => apps[2].mark(id, phones[0].acks[id], 'done'));
  if (hard && rand() < 0.4) { const d = apps[Math.floor(rand() * 3)]; d.offline(true); jobs.push(sleep(60 + Math.floor(rand() * 40)).then(() => { d.offline(false); })); }
  ids.slice(0, 6).forEach((id) => {
    if (rand() < 0.15) return; // nobody touches this one
    const who = Math.floor(rand() * 5), state = who < 3 && rand() < 0.35 ? 'seen' : 'done';
    want[id] = state;
    jobs.push(step(() => close(who, id, at, state)));
    if (rand() < 0.35) { const w2 = Math.floor(rand() * 5); jobs.push(step(async () => { want[id] = 'done'; await close(w2, id, at, 'done'); })); }
  });
  // the old date of r6 is closed while its new date rings (on two devices), sometimes the new one is closed too
  jobs.push(step(() => close(Math.floor(rand() * 5), 'r6', at, 'done')));
  [0, 2].forEach((k) => jobs.push(step(async () => { apps[k].S.takeDueCalendarItems(at2 + 1000); await apps[k].sync(); })));
  const closeNew = rand() < 0.5;
  if (closeNew) jobs.push(sleep(50).then(async () => { apps[0].S.takeDueCalendarItems(at2 + 1000); await close(rand() < 0.5 ? 0 : 3, 'r6', at2, 'done'); }));
  // r7 is deleted on one device while another one closes its notification
  jobs.push(step(async () => { apps[1].S.deleteCalendarItem('r7'); await apps[1].sync(); }));
  jobs.push(step(() => close(rand() < 0.5 ? 0 : 4, 'r7', at, 'done')));
  jobs.push(step(async () => { readAcks(); await apps[2].sync(); }));
  apps.forEach((d, k) => {
    if (rand() < 0.6) jobs.push(step(async () => { const x = apps[k].S.createNote({ title: d.name + ' note', content: 'x', tags: ['GoogleDrive'], isLocalOnly: false, select: false }); notes.push(x.id); await apps[k].sync(); }));
    if (rand() < 0.35) jobs.push(step(async () => { added.push(apps[k].S.upsertCalendarItem({ title: 'new ' + d.name, start: iso(Date.now() + 5 * DAY), repeat: 'once' }).id); await apps[k].sync(); }));
    if (rand() < 0.35) jobs.push(step(async () => { const it = apps[k].items().find((x) => x.id === ids[Math.floor(rand() * 6)]); if (it) apps[k].S.upsertCalendarItem(Object.assign({}, it, { title: it.id + ' edited' })); await apps[k].sync(); }));
    jobs.push(step(() => apps[k].sync()));
  });
  // killed in the middle of whatever it does, started again from what it had saved
  if (hard && rand() < 0.5) jobs.push(step(async () => {
    const k = Math.floor(rand() * 3), fresh = app(apps[k].name, skew(), apps[k].kill());
    await fresh.init(); apps[k] = fresh; await fresh.sync();
  }));
  // a killed app never answers its caller
  await Promise.race([Promise.all(jobs), sleep(hard ? 900 : 5000)]);
  const bad = [];
  // Before the apps tidy the sheet up: a third phone must already see every mark that is in it
  rough = false;
  const third = phone('third'); await third.job();
  unite(rows.filter((r) => r[0] === CAL).map((r) => r[2])).items.forEach((x) => { const y = (third.last || []).find((z) => z.id === x.id); if (!y || ms(y.done) < ms(x.done)) bad.push('third phone misses ' + x.id); });
  // Quiet again: everybody is online and syncs a few times
  apps.forEach((d) => d.offline(false));
  for (let k = 0; k < 4; k++) { for (const p of phones) await p.job(); readAcks(); for (const d of apps) { d.S.takeDueCalendarItems(at2 + 1000); await d.sync(); } }
  const contents = new Set();
  for (const d of apps) {
    const its = d.items(), say = (id, exp, when) => {
      const it = its.find((x) => x.id === id);
      if (!it) { bad.push(d.name + ': reminder ' + id + ' lost'); return; }
      const st = ms(it.done) >= when ? 'done' : ms(it.seen) >= when ? 'seen' : 'open';
      if (st !== exp) bad.push(`${d.name}: ${id} should be ${exp} but is ${st}`);
    };
    ids.slice(0, 6).forEach((id) => say(id, want[id] || 'open', at));
    say('r6', closeNew ? 'done' : 'open', at2);
    const r6 = its.find((x) => x.id === 'r6'); if (r6 && ms(r6.firedU) !== at2) bad.push(d.name + ': the new date of r6 did not ring');
    if (its.some((x) => x.id === 'r7')) bad.push(d.name + ': a deleted reminder came back');
    added.forEach((id) => { if (!its.some((x) => x.id === id)) bad.push(d.name + ': new reminder lost'); });
    notes.forEach((id) => { if (!d.S.getNoteById(id)) bad.push(d.name + ': note lost'); });
    contents.add(d.S.getCalendarNote(false).content);
  }
  if (contents.size !== 1) bad.push('the devices do not agree');
  if (rows.filter((r) => r[0] === CAL).length !== 1) bad.push('more than one calendar row stays');
  if (phones.some((p) => Object.keys(p.acks).length)) bad.push('a phone never forgets its marks');
  return bad;
}

// Two phones close different reminders in the very same moment, both see their mark in the cloud and forget it, and only
// then an app tidies the two rows up
async function twoRows() {
  rough = false; rows = null; mod = 0;
  const d = app('desk'), A = phone('phone'), T = phone('tablet'), at = Date.now() - 60000, iso = (x) => new Date(x).toISOString();
  await d.init();
  const c = d.S.getCalendarNote(true);
  d.S.updateNote(c.id, { content: d.S.serializeCalendar(['a', 'b', 'c'].map((id) => ({ id, title: id, msg: '', start: iso(at), next: iso(at + DAY), repeat: 'daily', every: 1, active: true, u: iso(at - DAY), firedU: iso(at) }))) });
  await d.sync(); await d.sync();
  const base = JSON.stringify(rows);
  A.close('a', at); await A.job(); const rowA = rows[rows.length - 1];
  rows = JSON.parse(base); await sleep(5); T.close('b', at); await T.job();
  rows.splice(rows.length - 1, 0, rowA); mod++; // both had read the table before the other one wrote
  await A.job(); await T.job();
  const forgot = !Object.keys(A.acks).length && !Object.keys(T.acks).length;
  await d.sync(); await d.sync();
  const st = d.items().map((x) => (ms(x.done) ? 1 : 0)).join('');
  return forgot && st === '110' && rows.filter((r) => r[0] === CAL).length === 1 ? [] : ['two phones at once: ' + st + ' ' + forgot];
}

(async () => {
  const failed = [], kinds = {};
  (await twoRows()).forEach((b) => { failed.push('two rows'); kinds[b] = 1; });
  for (let i = 0; i < ROUNDS; i++) {
    const bad = await round(i);
    if (bad.length) { failed.push(i); bad.forEach((b) => { const k = b.replace(/r\d/g, 'rN'); kinds[k] = (kinds[k] || 0) + 1; }); if (process.env.BN_VERBOSE) console.log(i, bad); }
  }
  console.log(`rounds ${ROUNDS}, failed ${failed.length}`, failed.length ? kinds : '');
  console.log(failed.length ? '[reminder-race] FAILED' : '[reminder-race] all rounds passed');
  process.exit(failed.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });