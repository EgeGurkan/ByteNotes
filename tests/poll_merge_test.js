// /poll lines changed on two devices at once (two people voting, the creator editing settings):
// the 3-way note merge in storage.js must keep every vote and only fall back to "newer wins" on a real clash.
// Usage: node tests/poll_merge_test.js <repoRoot>
const fs = require('fs');
const path = require('path');

const root = process.argv[2] || path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'web/js/storage.js'), 'utf8');
const start = src.indexOf('  const POLL_MERGE_RE');
const end = src.indexOf('  function stepCal');
if (start < 0 || end < 0) throw new Error('FAIL: merge functions not found in storage.js');
const { mergeNoteText } = new Function(src.slice(start, end) + '\nreturn { mergeNoteText };')();

let passed = 0;
function check(cond, msg) { if (!cond) throw new Error('FAIL: ' + msg); passed++; console.log('  ok  ' + msg); }
const poll = (v, extra) => '/poll ' + JSON.stringify(Object.assign({ q: 'Lunch?', o: ['Pizza', 'Soup', 'Salad'], m: 0, c: 1, p: 0, x: 0, e: '', by: 'gOwner', v }, extra || {}));
const pollOf = (text) => { const l = text.split('\n').find((x) => x.startsWith('/poll ')); return l ? JSON.parse(l.slice(6)) : null; };
const doc = (line) => ['Team note', line, '', 'end'].join('\n');

// 1. two people vote at the same time on two devices
let m = mergeNoteText(doc(poll({})), doc(poll({ gA: [0] })), doc(poll({ gB: [1] })), false);
let p = pollOf(m);
check(p && JSON.stringify(p.v.gA) === '[0]' && JSON.stringify(p.v.gB) === '[1]', 'two votes cast at once are both kept');
check(m.split('\n').length === 4 && m.startsWith('Team note') && m.endsWith('end'), 'the rest of the note is untouched');

// 2. one person changes their vote while another person votes
m = mergeNoteText(doc(poll({ gA: [0] })), doc(poll({ gA: [2] })), doc(poll({ gA: [0], gC: [1] })), true);
p = pollOf(m);
check(JSON.stringify(p.v.gA) === '[2]' && JSON.stringify(p.v.gC) === '[1]', 'a changed vote and a new vote merge');

// 3. a withdrawn vote stays withdrawn (it is kept as []), even when the other side is newer
m = mergeNoteText(doc(poll({ gA: [0] })), doc(poll({ gA: [] })), doc(poll({ gA: [0], gB: [1] })), true);
p = pollOf(m);
check(Array.isArray(p.v.gA) && p.v.gA.length === 0 && JSON.stringify(p.v.gB) === '[1]', 'a withdrawn vote does not come back');

// 4. the creator edits the settings while someone votes
m = mergeNoteText(doc(poll({ gA: [0] })), doc(poll({ gA: [0] }, { m: 1, e: '2030-01-01T10:00:00.000Z' })), doc(poll({ gA: [0], gB: [2] })), false);
p = pollOf(m);
check(p.m === 1 && p.e === '2030-01-01T10:00:00.000Z' && JSON.stringify(p.v.gB) === '[2]', 'settings and a new vote merge');

// 5. a real clash on one field: the newer side wins
m = mergeNoteText(doc(poll({})), doc(poll({}, { q: 'Dinner?' })), doc(poll({}, { q: 'Breakfast?' })), true);
check(pollOf(m).q === 'Breakfast?', 'question changed on both sides: newer (B) wins');
m = mergeNoteText(doc(poll({})), doc(poll({}, { q: 'Dinner?' })), doc(poll({}, { q: 'Breakfast?' })), false);
check(pollOf(m).q === 'Dinner?', 'question changed on both sides: newer (A) wins');

// 6. the same voter voted differently on both devices: the newer side wins for that voter only
m = mergeNoteText(doc(poll({})), doc(poll({ gA: [0], gB: [1] })), doc(poll({ gA: [2] })), true);
p = pollOf(m);
check(JSON.stringify(p.v.gA) === '[2]' && JSON.stringify(p.v.gB) === '[1]', 'same voter on both sides: newer wins, other voters kept');

// 7. the Turkish alias line merges the same way and keeps its own prefix
const anket = (v) => '/anket ' + JSON.stringify({ q: 'Öğle?', o: ['Pizza', 'Çorba'], m: 0, c: 1, p: 0, x: 0, e: '', by: '', v });
m = mergeNoteText(doc(anket({})), doc(anket({ gA: [0] })), doc(anket({ gB: [1] })), false);
check(m.includes('/anket {') && m.includes('"gA":[0]') && m.includes('"gB":[1]'), '/anket lines merge votes too');

// 8. ordinary lines keep the old rule (newer wins), poll merging never touches them
m = mergeNoteText('a\nb\nc', 'a\nX\nc', 'a\nY\nc', true);
check(m === 'a\nY\nc', 'plain lines: newer side wins as before');

// 9. a broken poll line falls back to the old rule
m = mergeNoteText(doc('/poll {"q":'), doc('/poll {"q":1'), doc('/poll {"q":2'), false);
check(m.split('\n')[1] === '/poll {"q":1', 'invalid JSON: newer side wins, no crash');

console.log(`[poll-merge] all ${passed} checks passed`);
