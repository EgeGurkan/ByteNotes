/* ==========================================================================
   Byte Notes — /scheduledtasks (/zamanlanmışgörev): cards that do something at a time.
   Every device can write and edit them; only the Windows app runs them.
   The card's line holds the whole task as JSON. A line alone never runs: only a task that was saved in the popup
   ON THIS COMPUTER is armed, with a copy of its exact text. When the line changes any other way (sync, a shared
   note, another device) the copy no longer matches and the task waits until it is saved here again.
   ========================================================================== */
(function (global) {
  'use strict';

  const S = () => global.BN_STORAGE;
  const B = () => global.BN_BRIDGE;
  const t = (k, v) => global.BN_I18N.t(k, v);
  const esc = (s) => global.BN_SEARCH.escapeHtml(String(s == null ? '' : s));
  const LINE_RE = /^[ \t\u00A0]*\/(?:scheduledtasks?|zamanlanm[ıi][şs]g[öo]rev)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;
  const REPEATS = ['once', 'daily', 'weekdays', 'weekend', 'weekly', 'days', 'monthly', 'yearly'];
  const REPEAT_KEYS = { once: 'remindOnce', daily: 'remindDaily', weekdays: 'calWeekdays', weekend: 'calWeekend', weekly: 'remindWeekly', days: 'calSomeDays', monthly: 'remindMonthly', yearly: 'remindYearly' };
  const UNITS = { daily: 'calUnitDays', weekly: 'calUnitWeeks', monthly: 'calUnitMonths', yearly: 'calUnitYears' };
  const KINDS = ['cmd', 'open', 'url', 'mail', 'del', 'ren', 'move', 'copy', 'wait'];
  const ICONS = { cmd: '⌨', open: '▶', url: '🌐', mail: '✉️', del: '🗑', ren: '✏️', move: '📦', copy: '📄', wait: '⏳' };
  const SHELLS = { cmd: 'Command Prompt', ps1: 'PowerShell', sh: 'Linux Shell' };
  const LATE_MS = 90000, KEEP_GONE_MS = 30 * 86400000;
  let cb = {};
  let armed = null;          // id -> { def, note, on, since, last, res, gone }
  let planSig = '', running = new Set(), runNow = new Map();

  // ---- the line ----
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);
  const one = (v, max) => str(v, max).replace(/[\r\n\t]+/g, ' ').trim();
  function cleanStep(s) {
    if (!s || !KINDS.includes(s.k)) return null;
    if (s.k === 'cmd') return { k: 'cmd', sh: SHELLS[s.sh] ? s.sh : 'cmd', m: s.m === 'lines' ? 'lines' : 'file', c: str(s.c, 20000).replace(/\r\n?/g, '\n') };
    if (s.k === 'open') return { k: 'open', p: one(s.p, 1000), g: one(s.g, 1000) };
    if (s.k === 'url') return { k: 'url', u: one(s.u, 2000) };
    if (s.k === 'mail') return { k: 'mail', to: one(s.to, 1000), s: one(s.s, 500), b: str(s.b, 50000).replace(/\r\n?/g, '\n'), f: (Array.isArray(s.f) ? s.f : []).map((x) => one(x, 1000)).filter(Boolean).slice(0, 20) };
    if (s.k === 'del') return { k: 'del', p: one(s.p, 1000) };
    if (s.k === 'ren') return { k: 'ren', p: one(s.p, 1000), n: one(s.n, 255) };
    if (s.k === 'wait') return { k: 'wait', s: Math.min(3600, Math.max(1, Math.round(Number(s.s) || 5))) };
    return { k: s.k, p: one(s.p, 1000), d: one(s.d, 1000) };
  }
  function clean(o) {
    if (!o || typeof o !== 'object' || !Array.isArray(o.a) || !/^[a-z0-9_-]{4,40}$/i.test(o.id || '') || isNaN(Date.parse(o.at))) return null;
    const r = REPEATS.includes(o.r) ? o.r : 'once';
    const out = { id: String(o.id), t: one(o.t, 200), at: new Date(o.at).toISOString(), r };
    if (UNITS[r]) out.n = Math.min(99, Math.max(1, Math.round(Number(o.n) || 1)));
    if (r === 'days') {
      out.d = [...new Set((Array.isArray(o.d) ? o.d : []).map(Number).filter((x) => x >= 0 && x <= 6 && Number.isInteger(x)))].sort();
      if (!out.d.length) out.d = [new Date(out.at).getDay()];
    }
    out.a = o.a.slice(0, 30).map(cleanStep).filter(Boolean);
    return out;
  }
  function parse(line) {
    const m = LINE_RE.exec(String(line || ''));
    if (!m) return null;
    try { return clean(JSON.parse(m[1])); } catch (_) { return null; }
  }
  const text = (def) => JSON.stringify(def);
  const format = (def) => '/scheduledtasks ' + text(def);
  const linesOf = (content) => String(content || '').replace(/\r\n?/g, '\n').split('\n');
  const newId = () => 'st_' + S().uid().replace(/[^a-z0-9]/gi, '').slice(0, 16);

  // ---- words ----
  function stepLabel(s) {
    const first = (x) => { const l = String(x || '').split('\n').filter((y) => y.trim()); return (l[0] || '').trim().slice(0, 80) + (l.length > 1 ? ' …' : ''); };
    const v = { cmd: () => SHELLS[s.sh] + ': ' + first(s.c), open: () => s.p + (s.g ? ' ' + s.g : ''), url: () => s.u, mail: () => s.to + (s.s ? ' · ' + s.s : '') + (s.f.length ? ' · 📎 ' + s.f.length : ''),
      del: () => s.p, ren: () => s.p + ' → ' + s.n, move: () => s.p + ' → ' + s.d, copy: () => s.p + ' → ' + s.d, wait: () => t('schedSeconds', { n: s.s }) }[s.k]();
    return ICONS[s.k] + ' ' + t('schedKind_' + s.k) + ': ' + v;
  }
  const titleOf = (def) => def.t || t('schedLabel');
  const when = (ms) => new Intl.DateTimeFormat(global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  const repeatText = (def) => global.BN_CALENDAR.repeatLabel({ repeat: def.r, every: def.n || 1, days: def.d, until: def.r === 'days' ? 'x' : undefined });
  function errorText(e) {
    const code = (/[A-Z]{2,}(?:_[A-Z]+)+|PROTECTED|EXISTS/.exec(String(e || '')) || [])[0];
    if (code === 'NO_LINUX_SHELL') return t('codeNoLinux');
    const key = 'schedErr_' + code, v = code ? t(key) : key;
    return v && v !== key ? v : String(e || '');
  }

  // ---- times ----
  function nextAt(def, a) {
    const now = Date.now(), start = Date.parse(def.at);
    const lo = Math.max(a.since || 0, (a.last || 0) + 1);
    if (def.r === 'once') return start >= lo ? start : 0;
    const from = Math.max(lo, now - LATE_MS);
    const span = { yearly: 366, monthly: 31, weekly: 7, daily: 1 }[def.r] || 7;
    const list = S().calendarOccurrences({ id: def.id, title: 'x', start: def.at, next: def.at, repeat: def.r, every: def.n || 1, days: def.d }, from, Math.max(now, start) + (span * (def.n || 1) * 2 + 9) * 86400000);
    return list.length ? list[0].getTime() : 0;
  }
  // inactive: not saved on this computer (or changed since) | off | waiting | done | failed | missed | cancelled | running
  function stateOf(def, noteId) {
    const a = armed && armed[def.id];
    if (!B().isDesktop) return { s: 'phone' };
    if (!a || a.def !== text(def) || a.note !== noteId) return { s: 'inactive' };
    if (running.has(def.id)) return { s: 'running', a };
    if (!a.on) return { s: 'off', a };
    const at = nextAt(def, a);
    return at ? { s: 'waiting', at, a } : { s: a.res ? a.res.s : 'missed', a };
  }
  function stateText(st) {
    const last = st.a && st.a.res ? st.a.res : null;
    if (st.s === 'waiting') return '⏰ ' + t('schedNext', { when: when(st.at) }) + (last && last.s === 'failed' ? ' · ⚠ ' + t('schedLastFailed', { err: errorText(last.err) }) : '');
    if (st.s === 'failed') return '⚠ ' + t('schedLastFailed', { err: errorText(last.err) });
    return t('schedState_' + st.s) + (last && last.at && ['done', 'missed', 'cancelled'].includes(st.s) ? ' · ' + when(last.at) : '');
  }
  const whenLine = (def) => when(Date.parse(def.at)) + ' · ' + repeatText(def);
  function summary(line, noteId) {
    const def = parse(line);
    return def ? ['⏱ ' + titleOf(def), whenLine(def)].concat(def.a.map(stepLabel), [stateText(stateOf(def, noteId))]).join('\n') : '';
  }

  // ---- this computer's list ----
  let saveChain = Promise.resolve();
  function saveArmed() {
    const json = JSON.stringify(armed);
    saveChain = saveChain.then(() => B().sched('schedSave', { json })).catch(() => {});
    return saveChain;
  }
  function lineIndex(content, id) { return linesOf(content).findIndex((l) => { const d = parse(l); return !!d && d.id === id; }); }
  function plan() {
    if (!armed || !B().isDesktop) return;
    const now = Date.now(), tasks = [];
    let dirty = false;
    Object.keys(armed).forEach((id) => {
      const a = armed[id], note = S().getNoteById(a.note);
      let def = null;
      try { def = clean(JSON.parse(a.def)); } catch (_) {}
      if (!def) { delete armed[id]; dirty = true; return; }
      let here = !!note && !note.deleted;
      if (here) {
        const pv = cb.plainView(note); // a locked note that is closed cannot be read: its task stays as confirmed
        if (pv) here = linesOf(pv.content).some((l) => { const d = parse(l); return !!d && d.id === id && text(d) === a.def; });
      }
      if (!here) {
        if (!a.gone) { a.gone = now; dirty = true; } else if (now - a.gone > KEEP_GONE_MS) { delete armed[id]; dirty = true; }
        return;
      }
      if (a.gone) { delete a.gone; dirty = true; }
      const steps = def.a.map((s) => Object.assign({}, s, { label: stepLabel(s) }));
      if (runNow.has(id)) tasks.push({ id: id + '#now', at: runNow.get(id), title: titleOf(def), steps });
      if (!a.on || running.has(id)) return;
      const at = nextAt(def, a);
      if (!at) return;
      if (at < now - LATE_MS) { // Byte Notes was closed at that time: never run late, say it once
        a.last = at; a.res = { s: 'missed', at }; dirty = true;
        B().showNotification('⏱ ' + titleOf(def), t('schedMissedMsg', { when: when(at) }));
        return;
      }
      tasks.push({ id, at, title: titleOf(def), steps });
    });
    if (dirty) { saveArmed(); redraw(); }
    const payload = { tasks, labels: { startsIn: t('schedStartsIn'), cancel: t('cancel') } };
    const sig = JSON.stringify(payload);
    if (sig === planSig) return;
    planSig = sig;
    B().sched('schedArm', payload).catch(() => { planSig = ''; });
  }
  function redraw() {
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    if (global.BN_WIDGETS && global.BN_WIDGETS.syncNow) global.BN_WIDGETS.syncNow(true);
  }
  function onStart(p) {
    const id = String(p.id).replace(/#now$/, ''), a = armed && armed[id];
    if (!a) return;
    running.add(id); runNow.delete(id);
    if (id === p.id) a.last = p.at;
    saveArmed(); redraw();
  }
  function onDone(p) {
    const id = String(p.id).replace(/#now$/, ''), a = armed && armed[id];
    if (!a) return;
    running.delete(id); runNow.delete(id);
    if (id === p.id) a.last = p.at;
    a.res = { s: p.missed ? 'missed' : p.cancelled ? 'cancelled' : p.ok ? 'done' : 'failed', at: Date.now() };
    let name = t('schedLabel');
    try { name = titleOf(clean(JSON.parse(a.def))); } catch (_) {}
    if (a.res.s === 'failed') {
      a.res.err = String(p.error || '').slice(0, 300);
      B().showNotification('⚠ ' + name, t('schedStepFailed', { n: p.step, err: errorText(p.error) }));
    } else if (a.res.s === 'missed') B().showNotification('⏱ ' + name, t('schedMissedMsg', { when: when(p.at) }));
    else cb.toast('⏱ ' + name, t('schedState_' + a.res.s));
    saveArmed(); plan(); redraw();
  }
  function arm(def, noteId, on) {
    if (!armed) { redraw(); return; }
    armed[def.id] = { def: text(def), note: noteId, on: !!on, since: Date.now() };
    runNow.delete(def.id);
    saveArmed(); plan(); redraw();
  }

  // ---- card in the note ----
  const sizeKey = (def) => 'sched:' + def.id;
  function cardHtml(def, noteId, lineIdx) {
    const st = stateOf(def, noteId), del = esc(t('pillDelete')), size = esc(t('tlResizeHint'));
    const run = esc(t('schedRunNow'));
    return `<div class="bn-block-card bn-sched-card is-${st.s}" data-block-line="${lineIdx}" title="${esc(t('cardEditHint'))}">` +
      `<button type="button" class="pill-del-btn" data-block-del="${lineIdx}" title="${del}" aria-label="${del}">×</button>` +
      `<div class="bn-block-head"><span class="bn-block-head-main"><span class="bn-block-title t-b">⏱ ${esc(titleOf(def))}</span>` +
      `<button type="button" class="cmd-run-btn bn-block-run${B().isDesktop ? '' : ' unavailable'}" title="${run}" aria-label="${run}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg></button></span>` +
      `<span class="bn-sched-when">${esc(whenLine(def))}</span></div>` +
      `<div class="bn-block-body bn-sched-steps">${def.a.map((s) => `<div>${esc(stepLabel(s))}</div>`).join('')}</div>` +
      `<div class="bn-sched-state">${esc(stateText(st))}</div><div class="bn-tl-resize-handle" title="${size}" aria-label="${size}"></div></div>`;
  }
  function runCard(def, noteId, lineIdx) {
    if (!B().isDesktop) { cb.toast(t('appName'), t('schedDesktopOnly')); return; }
    const st = stateOf(def, noteId);
    if (st.s === 'running') return;
    if (st.s === 'inactive') { openEditor(lineIdx); return; } // look at it and save it here first
    runNow.set(def.id, Date.now() + 5000);
    plan();
  }

  // ---- popup ----
  const pad = (n) => String(n).padStart(2, '0');
  const MAIL_HOSTS = [[/^(gmail|googlemail)\.com$/, 'smtp.gmail.com'], [/^yandex\./, 'smtp.yandex.com'], [/^(yahoo\.|ymail\.com$)/, 'smtp.mail.yahoo.com'], [/^(icloud|me|mac)\.com$/, 'smtp.mail.me.com']];
  function mailHost(address) {
    const d = (String(address).split('@')[1] || '').trim().toLowerCase();
    const hit = MAIL_HOSTS.find(([re]) => re.test(d));
    return hit ? hit[1] : d ? 'smtp.' + d : '';
  }
  // insert: (lineText) => void for a new card; else the card on line lineIdx is edited
  function openEditor(lineIdx, insert) {
    const pc = B().isDesktop; // elsewhere: no file pickers, no sender account, nothing is armed
    if (pc && !armed) return; // (still loading)
    const note = S().getActiveNote();
    let old = null;
    if (!insert) {
      if (!note || cb.editBlocked(note)) return;
      const pv = cb.plainView(note);
      old = pv ? parse(linesOf(pv.content)[lineIdx]) : null;
      if (!old) return;
    }
    const oldState = old ? stateOf(old, note.id) : null;
    const d0 = old ? new Date(old.at) : new Date(Date.now() + 10 * 60000);
    const steps = (old ? old.a : [cleanStep({ k: 'cmd' })]).map((s) => JSON.parse(JSON.stringify(s)));
    let rep = old ? old.r : 'once', days = old && old.d ? old.d.slice() : [d0.getDay()];
    const host = document.getElementById('confirmModal');
    const warn = oldState && oldState.s === 'inactive' ? `<p class="bn-sched-warn">⚠ ${esc(t(cb.isShared(note) ? 'schedSharedWarn' : 'schedInactiveWarn'))}</p>` : '';
    host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title">⏱ ${esc(t(old ? 'schedEditTitle' : 'schedNewTitle'))}</h3><button type="button" class="icon-btn" id="schedClose">✕</button></div>` +
      `<div class="modal-body cal-form">${warn}<label class="cal-lbl" for="schedTitle">${esc(t('calTitleLabel'))}:</label><input id="schedTitle" class="bn-input cal-in-wide" maxlength="200" value="${esc(old ? old.t : '')}" placeholder="${esc(t('schedTitlePh'))}" />` +
      `<div class="cal-fields"><div class="cal-field"><label class="cal-lbl" for="schedDate">${esc(t('calDateLabel'))}:</label><input id="schedDate" class="bn-input cal-in" type="date" value="${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}" /></div>` +
      `<div class="cal-field"><label class="cal-lbl" for="schedTime">${esc(t('calTimeLabel'))}:</label><input id="schedTime" class="bn-input cal-in" type="time" value="${pad(d0.getHours())}:${pad(d0.getMinutes())}" /></div>` +
      `<div class="cal-field"><label class="cal-lbl" for="schedRepeat">${esc(t('remindRepeat'))}:</label><select id="schedRepeat" class="bn-select cal-in">${REPEATS.map((r) => `<option value="${r}"${r === rep ? ' selected' : ''}>${esc(t(REPEAT_KEYS[r]))}</option>`).join('')}</select></div>` +
      `<div class="cal-field" id="schedEveryWrap"><label class="cal-lbl" for="schedEvery">${esc(t('calEveryLabel'))}:</label><input id="schedEvery" class="bn-input cal-in cal-in-num" type="number" min="1" max="99" value="${old && old.n ? old.n : 1}" /><span id="schedUnit" class="cal-unit"></span></div></div>` +
      `<div class="cal-days" id="schedDays">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="cal-day-chip" data-day="${d}">${esc(t('calDayShort').split(',')[d] || '')}</button>`).join('')}</div>` +
      `<label class="cal-lbl">${esc(t('schedSteps'))}:</label><div id="schedSteps" class="bn-sched-edit"></div><button type="button" class="bn-btn bn-btn-add" id="schedAdd" style="align-self:flex-start;">${esc(t('schedAddStep'))}</button><div id="schedMail"></div>` +
      (pc ? `<label class="bn-check-row"><input type="checkbox" id="schedOn" ${oldState && oldState.s === 'off' ? '' : 'checked'} /> <span>${esc(t('schedOn'))}</span></label>` : '') +
      `<p class="bn-block-run-hint" style="margin:0">${esc(t(pc ? 'schedHint' : 'schedPhoneHint'))}</p><p class="bn-sched-err" id="schedErr" role="alert"></p></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="schedCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="schedSave">${esc(t('save'))}</button></div></div>`;
    const q = (s) => host.querySelector(s);
    const showErr = (m) => { const e = q('#schedErr'); if (e) { e.textContent = m || ''; if (m) e.scrollIntoView({ block: 'nearest' }); } };

    const syncRepeat = () => {
      rep = q('#schedRepeat').value;
      q('#schedEveryWrap').style.display = UNITS[rep] ? '' : 'none';
      q('#schedUnit').textContent = UNITS[rep] ? t(UNITS[rep]) : '';
      q('#schedDays').style.display = rep === 'days' ? '' : 'none';
      host.querySelectorAll('#schedDays [data-day]').forEach((b) => { const on = days.includes(Number(b.dataset.day)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    };
    q('#schedRepeat').addEventListener('change', syncRepeat);
    q('#schedDays').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-day]'); if (!b) return;
      const d = Number(b.dataset.day);
      days = days.includes(d) ? days.filter((x) => x !== d) : days.concat(d);
      syncRepeat();
    });

    // steps
    const inp = (i, f, v, ph, extra) => `<input class="bn-input" data-i="${i}" data-f="${f}" value="${esc(v)}" placeholder="${esc(t(ph))}" aria-label="${esc(t(ph))}" ${extra || ''}/>`;
    const pick = (i, f, kind, label) => `<button type="button" class="bn-btn sm" data-pick="${kind}" data-i="${i}" data-pf="${f}">${esc(t(label))}</button>`;
    const sel = (i, f, v, opts) => `<select class="bn-select" data-i="${i}" data-f="${f}">${opts.map(([k, l]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const pathRow = (i, s, f, ph, folderOnly) => `<div class="bn-sched-row">${inp(i, f, s[f], ph)}${!pc || folderOnly ? '' : pick(i, f, 'file', 'schedPickFile')}${pc ? pick(i, f, 'folder', 'schedPickFolder') : ''}</div>`;
    const fields = (s, i) => {
      if (s.k === 'cmd') return `<div class="bn-sched-row">${sel(i, 'sh', s.sh, Object.entries(SHELLS))}${sel(i, 'm', s.m, [['file', t('codeAsFile')], ['lines', t('codeAsCommand')]])}</div><textarea class="bn-input bn-sched-code" data-i="${i}" data-f="c" rows="3" spellcheck="false" placeholder="${esc(t('schedCmdPh'))}" aria-label="${esc(t('schedCmdPh'))}">${esc(s.c)}</textarea>`;
      if (s.k === 'open') return pathRow(i, s, 'p', 'schedOpenPh') + inp(i, 'g', s.g, 'schedArgsPh');
      if (s.k === 'url') return inp(i, 'u', s.u, 'schedUrlPh', 'inputmode="url" ');
      if (s.k === 'del') return pathRow(i, s, 'p', 'schedPathPh') + `<p class="bn-block-run-hint" style="margin:0">${esc(t('schedDelHint'))}</p>`;
      if (s.k === 'ren') return pathRow(i, s, 'p', 'schedPathPh') + inp(i, 'n', s.n, 'schedNewNamePh');
      if (s.k === 'move' || s.k === 'copy') return pathRow(i, s, 'p', 'schedPathPh') + pathRow(i, s, 'd', 'schedTargetPh', true);
      if (s.k === 'wait') return `<div class="bn-sched-row">${inp(i, 's', s.s, 'schedWaitPh', 'type="number" min="1" max="3600" ')}</div>`;
      return inp(i, 'to', s.to, 'schedToPh') + inp(i, 's', s.s, 'schedSubjectPh') + `<textarea class="bn-input" data-i="${i}" data-f="b" rows="4" placeholder="${esc(t('schedBodyPh'))}" aria-label="${esc(t('schedBodyPh'))}">${esc(s.b)}</textarea>` +
        s.f.map((p, j) => `<div class="bn-sched-att">📎 <span>${esc(p)}</span><button type="button" class="icon-btn" data-att-del="${j}" data-i="${i}" title="${esc(t('attachRemove'))}" aria-label="${esc(t('attachRemove'))}">×</button></div>`).join('') +
        (pc ? `<div>${pick(i, 'f', 'files', 'schedAddFile')}</div>`
          : `<div class="bn-sched-row"><input class="bn-input" data-att-path="${i}" placeholder="${esc(t('schedAttPathPh'))}" aria-label="${esc(t('schedAttPathPh'))}" /><button type="button" class="bn-btn sm" data-att-add="${i}">${esc(t('schedAttAdd'))}</button></div>`);
    };
    const drawSteps = () => {
      q('#schedSteps').innerHTML = steps.map((s, i) => `<div class="bn-sched-step"><div class="bn-sched-row"><b>${i + 1}.</b>${sel(i, 'k', s.k, KINDS.map((k) => [k, ICONS[k] + ' ' + t('schedKind_' + k)]))}` +
        `<button type="button" class="icon-btn" data-up="${i}" ${i ? '' : 'disabled'} title="${esc(t('schedMoveUp'))}" aria-label="${esc(t('schedMoveUp'))}">↑</button><button type="button" class="icon-btn" data-rm="${i}" ${steps.length > 1 ? '' : 'disabled'} title="${esc(t('ctxDelete'))}" aria-label="${esc(t('ctxDelete'))}">🗑</button></div>${fields(s, i)}</div>`).join('');
      drawMail();
    };
    q('#schedSteps').addEventListener('input', (ev) => { const e = ev.target, f = e.dataset.f; if (f && f !== 'k') steps[e.dataset.i][f] = e.value; showErr(''); });
    q('#schedSteps').addEventListener('change', (ev) => { const e = ev.target; if (e.dataset.f === 'k') { steps[e.dataset.i] = cleanStep({ k: e.value, p: steps[e.dataset.i].p }); drawSteps(); } });
    q('#schedSteps').addEventListener('click', async (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      const i = Number(b.dataset.i);
      if (b.dataset.up) { const n = Number(b.dataset.up); steps.splice(n - 1, 0, steps.splice(n, 1)[0]); drawSteps(); }
      else if (b.dataset.rm) { steps.splice(Number(b.dataset.rm), 1); drawSteps(); }
      else if (b.dataset.attDel) { steps[i].f.splice(Number(b.dataset.attDel), 1); drawSteps(); }
      else if (b.dataset.attAdd) {
        const n = Number(b.dataset.attAdd), box = q(`[data-att-path="${n}"]`), v = one(box.value, 1000);
        if (v) { steps[n].f = steps[n].f.concat(v).slice(0, 20); drawSteps(); }
      } else if (b.dataset.pick) {
        const s = steps[i];
        let r = null;
        try { r = await B().sched('schedPick', { kind: b.dataset.pick }, 0); } catch (_) {}
        if (!r || !r.paths || !r.paths.length || !steps.includes(s)) return;
        if (b.dataset.pf === 'f') s.f = s.f.concat(r.paths).slice(0, 20); else s[b.dataset.pf] = r.paths[0];
        drawSteps();
      }
    });
    q('#schedAdd').addEventListener('click', () => { if (steps.length < 30) { steps.push(cleanStep({ k: 'open' })); drawSteps(); } });

    // sender of the e-mails: kept only on this computer
    let mail = null, mailOpen = false;
    const drawMail = () => {
      const box = q('#schedMail');
      if (!pc || !steps.some((s) => s.k === 'mail')) { box.innerHTML = ''; return; }
      if (!mail) { B().sched('schedMailGet', {}).then((m) => { mail = m || { address: '', host: '', port: 587 }; mailOpen = !mail.address; if (box.isConnected) drawMail(); }).catch(() => {}); return; }
      box.innerHTML = `<div class="bn-sched-step"><div class="bn-sched-row"><b>✉️ ${esc(t('schedSender'))}:</b> <span class="bn-sched-grow">${esc(mail.address || t('schedNoSender'))}</span><button type="button" class="bn-btn sm" id="schedMailToggle" aria-expanded="${mailOpen}">${esc(t('schedMailSettings'))}</button></div>` +
        (mailOpen ? `<input id="smAddr" class="bn-input" type="email" autocomplete="off" value="${esc(mail.address)}" placeholder="${esc(t('schedMailAddr'))}" aria-label="${esc(t('schedMailAddr'))}" />` +
          `<input id="smPass" class="bn-input" type="password" autocomplete="new-password" placeholder="${esc(t(mail.address ? 'schedMailPassKeep' : 'schedMailPass'))}" aria-label="${esc(t('schedMailPass'))}" />` +
          `<div class="bn-sched-row"><input id="smHost" class="bn-input" value="${esc(mail.host)}" placeholder="${esc(t('schedMailHost'))}" aria-label="${esc(t('schedMailHost'))}" /><input id="smPort" class="bn-input bn-sched-port" type="number" min="1" max="65535" value="${mail.port || 587}" aria-label="Port" /></div>` +
          `<p class="bn-block-run-hint" style="margin:0">${esc(t('schedMailHint'))}</p><div class="bn-sched-row"><button type="button" class="bn-btn sm primary" id="smSave">${esc(t('schedMailSave'))}</button><span id="smMsg" class="bn-block-run-hint" style="margin:0" role="status"></span></div>` : '') + `</div>`;
      q('#schedMailToggle').addEventListener('click', () => { mailOpen = !mailOpen; drawMail(); });
      if (!mailOpen) return;
      q('#smAddr').addEventListener('input', () => { q('#smHost').value = mailHost(q('#smAddr').value); });
      q('#smSave').addEventListener('click', async () => {
        const msg = q('#smMsg'), btn = q('#smSave');
        btn.disabled = true; msg.textContent = t('schedMailTesting');
        try {
          const m = { address: q('#smAddr').value.trim(), host: q('#smHost').value.trim(), port: Number(q('#smPort').value) || 587 };
          await B().sched('schedMailSet', Object.assign({ password: q('#smPass').value }, m));
          mail = m;
          if (m.address) await B().sched('schedMailTest', { subject: t('schedMailTestSubject'), body: t('schedMailTestBody') }, 200000);
          if (box.isConnected) { mailOpen = false; drawMail(); cb.toast(t('appName'), t(m.address ? 'schedMailOk' : 'schedNoSender')); }
        } catch (e) { if (msg.isConnected) { msg.textContent = '⚠ ' + errorText(e && e.message); btn.disabled = false; } }
      });
    };

    const close = () => cb.closeModal('confirmModal');
    q('#schedClose').addEventListener('click', close);
    q('#schedCancel').addEventListener('click', close);
    q('#schedSave').addEventListener('click', async () => {
      const [y, m, dd] = q('#schedDate').value.split('-').map(Number), [hh, mi] = q('#schedTime').value.split(':').map(Number);
      if (!y || !m || !dd || !Number.isFinite(hh) || !Number.isFinite(mi)) { showErr(t('schedErr_NO_TIME')); return; }
      if (rep === 'days' && !days.length) { showErr(t('calPickDays')); return; }
      const on = pc ? q('#schedOn').checked : true, at = new Date(y, m - 1, dd, hh, mi, 0, 0);
      host.querySelectorAll('[data-att-path]').forEach((x) => { const v = one(x.value, 1000); if (v) { steps[x.dataset.attPath].f.push(v); x.value = ''; } }); // typed but not added yet
      steps.forEach((s) => { if (s.k === 'url' && s.u.trim() && !/^[a-z][a-z0-9+.-]*:/i.test(s.u.trim())) s.u = 'https://' + s.u.trim(); });
      const def = clean({ id: old ? old.id : newId(), t: q('#schedTitle').value, at: at.toISOString(), r: rep, n: q('#schedEvery').value, d: days, a: steps });
      if (!def) return;
      if (on && rep === 'once' && at.getTime() <= Date.now()) { showErr(t('schedErr_PAST')); return; }
      const empty = def.a.findIndex((s) => (s.k === 'cmd' && !s.c.trim()) || (s.k === 'mail' && !s.to) || (s.k === 'url' && !s.u) || ('p' in s && !s.p) || ('n' in s && !s.n) || ('d' in s && !s.d));
      if (empty >= 0) { showErr(t('schedStepProblem', { n: empty + 1, err: t('schedErr_EMPTY') })); return; }
      if (pc && def.a.some((s) => s.k === 'mail') && !(mail && mail.address)) { showErr(t('schedErr_NO_MAIL_ACCOUNT')); return; }
      if (pc) try {
        const r = await B().sched('schedCheck', { steps: def.a });
        const bad = (r.problems || []).findIndex(Boolean);
        if (bad >= 0) { showErr(t('schedStepProblem', { n: bad + 1, err: errorText(r.problems[bad]) })); return; }
      } catch (e) { showErr(errorText(e && e.message)); return; }
      if (!host.classList.contains('open') || !q('#schedSave')) return; // closed meanwhile
      if (old) {
        const cur = S().getActiveNote(), pv = cur && cur.id === note.id ? cb.plainView(cur) : null;
        const idx = pv ? (parse(linesOf(pv.content)[lineIdx]) || {}).id === old.id ? lineIdx : lineIndex(pv.content, old.id) : -1;
        if (idx < 0) { close(); return; } // the card was deleted meanwhile
        // a copied note carries the same id: the copy becomes a task of its own
        const a = armed && armed[def.id];
        if (a && a.note !== note.id && S().getNoteById(a.note)) def.id = newId();
        else if (linesOf(pv.content).some((l, i) => i !== idx && (parse(l) || {}).id === def.id)) def.id = newId();
        cb.writeLine(idx, format(def));
        arm(def, note.id, on);
        close();
      } else {
        close();
        insert(format(def) + '\n\n');
        const cur = S().getActiveNote(); // an empty page becomes a note with its first card
        if (cur) arm(def, cur.id, on);
        setTimeout(() => document.dispatchEvent(new CustomEvent('bn-card-inserted', { detail: { line: format(def) } })), 220);
      }
    });
    syncRepeat();
    drawSteps();
    cb.openModal('confirmModal');
    setTimeout(() => { const e = q('#schedTitle'); if (e) e.focus(); }, 40);
  }

  async function init(callbacks) {
    cb = callbacks || {};
    if (!B().isDesktop) return;
    B().onHostEvent('schedStart', (p) => { if (p) onStart(p); });
    B().onHostEvent('schedDone', (p) => { if (p) onDone(p); });
    let store = {};
    try { const r = await B().sched('schedLoad', {}); const o = r && r.json ? JSON.parse(r.json) : {}; if (o && typeof o === 'object' && !Array.isArray(o)) store = o; } catch (_) {}
    armed = store;
    plan(); redraw();
    setInterval(plan, 15000);
  }

  global.BN_SCHED = { init, parse, format, summary, sizeKey, cardHtml, runCard, openEditor, plan, stateOf };
})(window);
