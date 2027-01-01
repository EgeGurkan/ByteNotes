/* ==========================================================================
   Byte Notes — Calendar: month view + reminders without a note
   The data lives in a hidden note (BN_STORAGE calendar helpers), so it syncs like any Drive note.
   ========================================================================== */
(function (global) {
  'use strict';

  const S = () => global.BN_STORAGE;
  const t = (k, v) => global.BN_I18N.t(k, v);
  const esc = (s) => global.BN_SEARCH.escapeHtml(String(s == null ? '' : s));
  let cb = {};
  let viewYear = null, viewMonth = null; // month shown in the view
  let selectedDay = null;                 // 'YYYY-MM-DD'
  let timer = null;

  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseLocalDate = (s) => {
    const p = String(s || '').split('-').map(Number);
    return p.length === 3 && p[0] && p[1] && p[2] ? new Date(p[0], p[1] - 1, p[2], 12, 0) : new Date();
  };
  const CAL_SVG = '<svg class="cal-svg-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>';
  const locale = () => (global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US');
  const timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

  function repeatLabel(it) {
    const every = it.every || 1;
    if (it.repeat === 'once') return t('remindOnce');
    if (it.repeat === 'weekdays') return t('calWeekdays');
    if (it.repeat === 'weekend') return t('calWeekend');
    if (it.repeat === 'monthnth') {
      const nth = t('calNthList').split(',')[Math.min(4, every) - 1] || '';
      const day = t('calDayPoss').split(',')[(Array.isArray(it.days) ? it.days[0] : 0)] || '';
      return t('calMonthNthN', { nth, day });
    }
    if (it.repeat === 'daily' && every > 1) return t('calEveryXDaysN', { n: every });
    if (it.repeat === 'days') {
      const names = t('calDayShort').split(',');
      const lbl = (Array.isArray(it.days) ? it.days.slice() : []).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => names[d] || '').join(', ') || t('calSomeDays');
      return it.until ? lbl : `${lbl} · ${t('calRecurring')}`;
    }
    if (every === 1) return t({ daily: 'remindDaily', weekly: 'remindWeekly', monthly: 'remindMonthly', yearly: 'remindYearly' }[it.repeat] || 'remindOnce');
    const unit = t({ daily: 'calUnitDays', weekly: 'calUnitWeeks', monthly: 'calUnitMonths', yearly: 'calUnitYears' }[it.repeat]);
    return t('calEveryN', { n: every, unit });
  }

  // All entries (calendar reminders + note reminders) that fall between two dates
  function entriesBetween(from, to) {
    const out = [];
    const fromMs = from.getTime(), toMs = to.getTime();
    // The past dates of a repeating reminder are shown for a year too, like completed reminders
    const oldest = Date.now() - S().CAL_DONE_KEEP_MS;
    S().getCalendarItems().forEach((it) => {
      S().calendarOccurrences(it, it.active === false ? fromMs : Math.max(fromMs, oldest), toMs).forEach((d) => {
        out.push({ kind: 'cal', item: it, at: d, past: it.active === false || d.getTime() < Date.parse(it.next) - 1000 });
      });
    });
    S().getActiveNotes().forEach((n) => {
      (Array.isArray(n.reminders) ? n.reminders : []).forEach((r) => {
        if (!r || r.active === false) return;
        const rep = ['daily', 'weekly', 'monthly'].includes(r.repeat) ? r.repeat : 'once';
        S().calendarOccurrences({ id: 'n_' + r.id, start: r.triggerAt, next: r.triggerAt, repeat: rep, every: 1 }, fromMs, toMs).forEach((d) => {
          out.push({ kind: 'note', note: n, rem: r, at: d, past: false, item: { title: r.message || n.title || t('untitled'), repeat: rep, every: 1 } });
        });
      });
    });
    out.sort((a, b) => a.at - b.at);
    return out;
  }

  function upcoming(limit) {
    const now = new Date();
    const to = new Date(now.getTime() + 400 * 86400000);
    const seen = new Set(); // next occurrence of each reminder only
    return entriesBetween(now, to).filter((e) => e.kind === 'cal' && !e.past && !seen.has(e.item.id) && seen.add(e.item.id)).slice(0, limit || 3);
  }

  function ensureView() {
    const now = new Date();
    if (viewYear == null) { viewYear = now.getFullYear(); viewMonth = now.getMonth(); }
    if (!selectedDay) selectedDay = dayKey(now);
  }

  function render() {
    const host = document.getElementById('calendarView');
    if (!host) return;
    ensureView();
    const first = new Date(viewYear, viewMonth, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const gridStart = new Date(viewYear, viewMonth, 1 - lead);
    const gridEnd = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 42);
    const entries = entriesBetween(gridStart, new Date(gridEnd.getTime() - 1));
    const byDay = new Map();
    entries.forEach((e) => { const k = dayKey(e.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); });
    const todayKey = dayKey(new Date());
    const monthName = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(first);
    const wdFmt = new Intl.DateTimeFormat(locale(), { weekday: 'short' });
    let head = '';
    for (let i = 0; i < 7; i++) head += `<div class="cal-wd">${esc(wdFmt.format(new Date(2024, 0, 1 + i)))}</div>`;
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const k = dayKey(d);
      const list = byDay.get(k) || [];
      const chips = list.slice(0, 2).map((e) => `<span class="cal-chip ${e.kind === 'note' ? 'is-note' : ''} ${e.past ? 'is-past' : ''}">${esc(timeOf(e.at))} ${esc(e.item.title || t('untitled'))}</span>`).join('');
      const more = list.length > 2 ? `<span class="cal-more">+${list.length - 2}</span>` : '';
      cells += `<button type="button" class="cal-cell ${d.getMonth() !== viewMonth ? 'other' : ''} ${k === todayKey ? 'today' : ''} ${k === selectedDay ? 'selected' : ''} ${list.length ? 'has' : ''}" data-day="${k}">` +
        `<span class="cal-num">${d.getDate()}</span><span class="cal-chips">${chips}${more}</span><span class="cal-dot"></span></button>`;
    }
    const [sy, sm, sd] = selectedDay.split('-').map(Number);
    const selDate = new Date(sy, sm - 1, sd);
    const dayEntries = entriesBetween(selDate, new Date(sy, sm - 1, sd, 23, 59, 59, 999));
    const dayTitle = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(selDate);
    const dayList = dayEntries.length ? dayEntries.map((e) => {
      const msg = e.kind === 'cal' ? e.item.msg : '';
      // A reminder set on a note (right-click → Set Reminder) can also open that note
      const linkedTitle = e.kind === 'cal' && e.item.noteId && cb.noteTitle ? cb.noteTitle(e.item.noteId) : '';
      const actions = e.kind === 'cal'
        ? (linkedTitle ? `<button type="button" class="bn-btn sm" data-cal-note="${esc(e.item.noteId)}">${esc(t('calOpenNote'))}</button>` : '') +
          `<button type="button" class="icon-btn cal-act" data-cal-edit="${esc(e.item.id)}" title="${esc(t('calEditReminder'))}">✏️</button><button type="button" class="icon-btn cal-act" data-cal-del="${esc(e.item.id)}" title="${esc(t('ctxDelete'))}">🗑</button>`
        : `<button type="button" class="bn-btn sm" data-cal-note="${esc(e.note.id)}">${esc(t('calOpenNote'))}</button>`;
      return `<div class="cal-item ${e.past ? 'is-past' : ''} ${e.kind === 'note' || linkedTitle ? 'is-note' : ''}"><span class="cal-item-time">${esc(timeOf(e.at))}</span>` +
        `<span class="cal-item-main"><span class="cal-item-title">${e.kind === 'note' || linkedTitle ? '📝 ' : ''}${esc(e.item.title || t('untitled'))}</span>` +
        `<span class="cal-item-sub">${esc(e.kind === 'note' ? t('calFromNote') : repeatLabel(e.item))}${linkedTitle ? ' · ' + esc(linkedTitle) : ''}${e.past ? ' · ' + esc(t('calPast')) : ''}${msg ? ' · ' + esc(msg) : ''}</span></span>` +
        `<span class="cal-item-actions">${actions}</span></div>`;
    }).join('') : `<div class="cal-empty">${esc(t('calNoItems'))}</div>`;

    host.innerHTML = `<div class="cal-wrap">` +
      `<div class="cal-head"><button type="button" class="icon-btn" id="calPrev" aria-label="‹">‹</button><h2 class="cal-month">${esc(monthName)}</h2><button type="button" class="icon-btn" id="calNext" aria-label="›">›</button>` +
      `<button type="button" class="bn-btn sm" id="calToday">${esc(t('calToday'))}</button><span class="cal-spacer"></span>` +
      `<button type="button" class="bn-btn primary sm" id="calAdd">+ ${esc(t('calNewReminder'))}</button></div>` +
      `<div class="cal-grid">${head}${cells}</div>` +
      `<div class="cal-day"><div class="cal-day-head"><span>${esc(dayTitle)}</span></div>${dayList}</div>` +
      `</div>`;

    host.querySelector('#calPrev').addEventListener('click', () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } render(); });
    host.querySelector('#calNext').addEventListener('click', () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } render(); });
    host.querySelector('#calToday').addEventListener('click', () => { const n = new Date(); viewYear = n.getFullYear(); viewMonth = n.getMonth(); selectedDay = dayKey(n); render(); });
    host.querySelector('#calAdd').addEventListener('click', () => openEditor(null, selectedDay));
    host.querySelectorAll('[data-day]').forEach((el) => {
      el.addEventListener('click', () => {
        const k = el.getAttribute('data-day');
        const [y, m] = k.split('-').map(Number);
        selectedDay = k;
        if (m - 1 !== viewMonth) { viewYear = y; viewMonth = m - 1; }
        render();
      });
      el.addEventListener('dblclick', () => openEditor(null, el.getAttribute('data-day')));
    });
    host.querySelectorAll('[data-cal-edit]').forEach((b) => b.addEventListener('click', () => {
      const it = S().getCalendarItems().find((x) => x.id === b.getAttribute('data-cal-edit'));
      if (it) openEditor(it);
    }));
    host.querySelectorAll('[data-cal-del]').forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-cal-del');
      const doDelete = () => {
        S().deleteCalendarItem(id);
        if (typeof global.BN_SYNC_ANDROID_REMINDERS === 'function') {
          try { global.BN_SYNC_ANDROID_REMINDERS(); } catch (_) {}
        }
        changed();
      };
      // The app's own dialog (like every other popup), not the browser's confirm box
      if (cb.confirm) cb.confirm(t('calDeleteTitle'), t('calDeleteConfirm'), doDelete);
      else doDelete();
    }));
    host.querySelectorAll('[data-cal-note]').forEach((b) => b.addEventListener('click', () => { if (cb.openNote) cb.openNote(b.getAttribute('data-cal-note')); }));
    if (cb.onRendered) cb.onRendered(host);
  }

  function changed() {
    render();
    if (cb.onChanged) cb.onChanged();
  }

  // link = { noteId, title } for a reminder set on a note (right-click → Set Reminder)
  function openEditor(item, day, link) {
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    if (item && item.id) item = S().getCalendarItems().find((x) => x.id === item.id) || item;
    const noteId = item ? (item.noteId || '') : (link && link.noteId) || '';
    const noteName = noteId && cb.noteTitle ? cb.noteTitle(noteId) : '';
    const now = new Date();
    let date = day || dayKey(now), time = timeOf(new Date(now.getTime() + 10 * 60000));
    let origDate = '', origTime = '';
    if (item) {
      const d = (typeof S().nextCalendarDate === 'function' ? S().nextCalendarDate(item) : null) || new Date(item.active !== false && item.repeat !== 'once' && item.next ? item.next : item.start);
      date = origDate = dayKey(d);
      time = origTime = timeOf(d);
    }
    else if (day && day !== dayKey(now)) time = '09:00';
    let rep = item ? (item.repeat === 'daily' && item.every > 1 ? 'xdays' : item.repeat) : 'once';
    // Legacy "weekdays"/"weekend" items open as recurring "Specific days"
    const legacyDays = rep === 'weekdays' ? [1, 2, 3, 4, 5] : rep === 'weekend' ? [6, 0] : null;
    if (legacyDays) rep = 'days';
    let recurOn = item ? (item.repeat === 'days' ? !item.until : !!legacyDays) : true;
    const dateObj = parseLocalDate(date || dayKey(now));
    const nthSel = item && item.repeat === 'monthnth' ? Math.min(4, item.every) : 1;
    const wdSel = item && item.repeat === 'monthnth' && Array.isArray(item.days) ? item.days[0] : 1;
    const opt = (v, k) => `<option value="${v}" ${rep === v ? 'selected' : ''}>${esc(t(k))}</option>`;
    // Chosen week days for "Specific days" (0 = Sunday … 6 = Saturday); a new entry starts with today / chosen date's day
    const daySel = legacyDays ? legacyDays.slice() : item && Array.isArray(item.days) ? item.days.slice() : [dateObj.getDay()];
    modal.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title cal-modal-title">${CAL_SVG}<span>${esc(t(item ? 'calEditReminder' : 'calNewReminder'))}</span></h3><button type="button" class="icon-btn" id="calDlgClose">✕</button></div>` +
      `<div class="modal-body cal-form">` +
      (noteName ? `<div class="cal-linked-note">📝 ${esc(noteName)}</div>` : '') +
      `<label class="cal-lbl" for="calFTitle">${esc(t('calTitleLabel'))}:</label><input id="calFTitle" class="bn-input cal-in-wide" maxlength="300" placeholder="${esc(t('calTitlePh'))}" value="${esc(item ? item.title : (link && link.title) || '')}" />` +
      `<div class="cal-fields">` +
      `<div class="cal-field"><label class="cal-lbl" for="calFDate">${esc(t('calDateLabel'))}:</label><input id="calFDate" class="bn-input cal-in" type="date" value="${date}" /></div>` +
      `<div class="cal-field"><label class="cal-lbl" for="calFTime">${esc(t('calTimeLabel'))}:</label><input id="calFTime" class="bn-input cal-in" type="time" value="${time}" /></div>` +
      `<div class="cal-rep-row" id="calFRepRow"><div class="cal-field cal-field-rep"><label class="cal-lbl" for="calFRepeat">${esc(t('remindRepeat'))}:</label><select id="calFRepeat" class="bn-select cal-in">${opt('once', 'remindOnce')}${opt('daily', 'remindDaily')}${opt('weekly', 'remindWeekly')}${opt('monthly', 'remindMonthly')}${opt('yearly', 'remindYearly')}${opt('xdays', 'calEveryXDays')}${opt('days', 'calSomeDays')}${opt('monthnth', 'calMonthNth')}</select></div>` +
      `<button type="button" class="bn-btn sm cal-recur" id="calFRecur" aria-pressed="false">🔁 ${esc(t('calRecurring'))}</button>` +
      `<div class="cal-field" id="calFEveryWrap"><label class="cal-lbl" for="calFEvery">${esc(t('calEveryLabel'))}:</label><input id="calFEvery" class="bn-input cal-in cal-in-num" type="number" min="1" max="999" value="${item ? item.every : 1}" /><span id="calFUnit" class="cal-unit"></span></div>` +
      `<div class="cal-field cal-nth-pair" id="calFNthWrap"><select id="calFNth" class="bn-select cal-in" aria-label="${esc(t('calMonthNth'))}">${t('calNthList').split(',').map((x, i) => `<option value="${i + 1}" ${nthSel === i + 1 ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>` +
      `<select id="calFWday" class="bn-select cal-in" aria-label="${esc(t('calMonthNth'))}">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${wdSel === d ? 'selected' : ''}>${esc(t('calDayPoss').split(',')[d] || '')}</option>`).join('')}</select></div></div></div>` +
      `<div class="cal-days" id="calFDays">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="cal-day-chip${daySel.includes(d) ? ' on' : ''}" data-day="${d}" aria-pressed="${daySel.includes(d)}">${esc(t('calDayShort').split(',')[d] || '')}</button>`).join('')}</div>` +
      `<div class="cal-short-warn" id="calFShortWarn" style="display:none"><div class="cal-short-warn-text" id="calFShortWarnText"></div><div class="cal-short-actions"><button type="button" class="bn-btn sm" id="calShortSet28">${esc(t('calShortSet28'))}</button><button type="button" class="bn-btn sm" id="calShortSet25">${esc(t('calShortSet25'))}</button><button type="button" class="bn-btn sm" id="calShortSkip" aria-pressed="false">${esc(t('calShortSkip'))}</button></div></div>` +
      `<label class="cal-lbl" for="calFMsg">${esc(t('calNoteLabel'))}:</label><textarea id="calFMsg" class="bn-input cal-in-wide" rows="2" maxlength="2000">${esc(item ? item.msg : '')}</textarea>` +
      `<label class="bn-check-row"><input type="checkbox" id="calFAlarm" ${item && item.alarm ? 'checked' : ''} /> <span>⏰ ${esc(t('remindAlarm'))}</span></label>` +
      `</div><div class="modal-footer"><button type="button" class="bn-btn" id="calDlgCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="calDlgSave">${esc(t('remindSetBtn'))}</button></div></div>`;
    const close = () => cb.closeModal && cb.closeModal('confirmModal');
    let skipShortMonths = !!(item && item.skipShort);
    const updateShortMonthWarn = () => {
      const warn = modal.querySelector('#calFShortWarn');
      if (!warn) return;
      const repVal = modal.querySelector('#calFRepeat').value;
      const dateVal = modal.querySelector('#calFDate').value || '';
      const dayNum = parseInt(String(dateVal).split('-')[2], 10) || 0;
      const show = repVal === 'monthly' && dayNum >= 29;
      warn.style.display = show ? '' : 'none';
      if (show) {
        const txt = modal.querySelector('#calFShortWarnText');
        if (txt) txt.textContent = t('calShortMonthWarn').replace('{day}', String(dayNum));
        const skipBtn = modal.querySelector('#calShortSkip');
        if (skipBtn) {
          skipBtn.classList.toggle('primary', skipShortMonths);
          skipBtn.setAttribute('aria-pressed', String(skipShortMonths));
        }
      } else {
        skipShortMonths = false;
      }
    };
    const setDateDay = (targetDay) => {
      const inp = modal.querySelector('#calFDate');
      const parts = String(inp && inp.value || '').split('-');
      if (parts.length === 3) {
        inp.value = `${parts[0]}-${parts[1]}-${String(targetDay).padStart(2, '0')}`;
        skipShortMonths = false;
        updateShortMonthWarn();
      }
    };
    const syncUnit = () => {
      const v = modal.querySelector('#calFRepeat').value;
      const weekDays = v === 'weekdays' || v === 'weekend' || v === 'days';
      modal.querySelector('#calFEveryWrap').style.display = v === 'once' || v === 'daily' || v === 'monthnth' || weekDays ? 'none' : '';
      modal.querySelector('#calFNthWrap').style.display = v === 'monthnth' ? '' : 'none';
      modal.querySelector('#calFRepRow').classList.toggle('nth-on', v === 'monthnth');
      modal.querySelector('#calFRepRow').classList.toggle('recur-on', v === 'days');
      const recBtn = modal.querySelector('#calFRecur');
      recBtn.style.display = v === 'days' ? '' : 'none';
      recBtn.classList.toggle('primary', recurOn);
      recBtn.setAttribute('aria-pressed', String(recurOn));
      if (v === 'xdays' && (parseInt(modal.querySelector('#calFEvery').value, 10) || 0) < 1) modal.querySelector('#calFEvery').value = 1;
      modal.querySelector('#calFDays').style.display = v === 'days' ? '' : 'none';
      modal.querySelector('#calFUnit').textContent = t({ xdays: 'calUnitDays', weekly: 'calUnitWeeks', monthly: 'calUnitMonths', yearly: 'calUnitYears' }[v] || 'calUnitDays');
      updateShortMonthWarn();
    };
    let daysTouched = false;
    const syncDefaultDayFromDate = () => {
      if (item || daysTouched) return;
      const dVal = modal.querySelector('#calFDate').value;
      const wd = parseLocalDate(dVal).getDay();
      modal.querySelectorAll('.cal-day-chip').forEach((b) => {
        const on = parseInt(b.getAttribute('data-day'), 10) === wd;
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
      });
    };
    syncUnit();
    modal.querySelector('#calFRecur').addEventListener('click', () => { recurOn = !recurOn; syncUnit(); });
    modal.querySelector('#calFRepeat').addEventListener('change', syncUnit);
    modal.querySelector('#calFDate').addEventListener('change', () => { updateShortMonthWarn(); syncDefaultDayFromDate(); });
    modal.querySelector('#calFDate').addEventListener('input', () => { updateShortMonthWarn(); syncDefaultDayFromDate(); });
    const btn28 = modal.querySelector('#calShortSet28');
    if (btn28) btn28.addEventListener('click', () => setDateDay(28));
    const btn25 = modal.querySelector('#calShortSet25');
    if (btn25) btn25.addEventListener('click', () => setDateDay(25));
    const btnSkip = modal.querySelector('#calShortSkip');
    if (btnSkip) btnSkip.addEventListener('click', () => { skipShortMonths = !skipShortMonths; updateShortMonthWarn(); });
    modal.querySelectorAll('.cal-day-chip').forEach((b) => b.addEventListener('click', () => {
      daysTouched = true;
      const on = !b.classList.contains('on');
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    }));
    modal.querySelector('#calDlgClose').addEventListener('click', close);
    modal.querySelector('#calDlgCancel').addEventListener('click', close);
    modal.querySelector('#calDlgSave').addEventListener('click', () => {
      const d = modal.querySelector('#calFDate').value, tm = modal.querySelector('#calFTime').value || '09:00';
      const [y, m, dd] = String(d).split('-').map(Number);
      const [hh, mi] = String(tm).split(':').map(Number);
      if (!y || !m || !dd) { modal.querySelector('#calFDate').focus(); return; }
      const start = new Date(y, m - 1, dd, hh || 0, mi || 0, 0, 0);
      const title = modal.querySelector('#calFTitle').value.trim() || t('calNewReminder');
      const repSel = modal.querySelector('#calFRepeat').value;
      const repeat = repSel === 'xdays' ? 'daily' : repSel;
      let every = parseInt(modal.querySelector('#calFEvery').value, 10) || 1;
      if (repSel === 'daily' || repSel === 'once') every = 1;
      if (repSel === 'monthnth') every = parseInt(modal.querySelector('#calFNth').value, 10) || 1;
      const days = repSel === 'monthnth' ? [parseInt(modal.querySelector('#calFWday').value, 10) || 0] : Array.from(modal.querySelectorAll('.cal-day-chip.on')).map((b) => parseInt(b.getAttribute('data-day'), 10));
      if (repeat === 'days' && !days.length) { if (cb.toast) cb.toast(t('calPickDays')); return; }
      const normDays = (arr) => Array.from(new Set((Array.isArray(arr) ? arr : []).map((v) => parseInt(v, 10)).filter((v) => v >= 0 && v <= 6))).sort((a, b) => a - b);
      const newSkipShort = repeat === 'monthly' && dd >= 29 ? !!skipShortMonths : false;
      const scheduleUnchanged = !!(item && d === origDate && tm === origTime && item.repeat === repeat && item.every === every && !!item.skipShort === newSkipShort &&
        JSON.stringify(normDays(item.days)) === JSON.stringify(repeat === 'days' || repeat === 'monthnth' ? normDays(days) : []) &&
        (repeat !== 'days' || !!item.until === !recurOn));
      S().upsertCalendarItem(Object.assign(item ? { id: item.id } : {}, noteId ? { noteId } : {}, {
        title, msg: modal.querySelector('#calFMsg').value.trim(),
        start: scheduleUnchanged ? item.start : start.toISOString(),
        repeat, days: repeat === 'days' || repeat === 'monthnth' ? days : undefined,
        every, active: true,
        until: scheduleUnchanged ? item.until : (repeat === 'days' && !recurOn ? new Date(start.getTime() + 7 * 86400000 - 60000).toISOString() : undefined),
        skipShort: scheduleUnchanged ? !!item.skipShort : newSkipShort,
        alarm: !!modal.querySelector('#calFAlarm').checked
      }));
      selectedDay = dayKey(start); viewYear = start.getFullYear(); viewMonth = start.getMonth();
      if (global.BN_BRIDGE && typeof global.BN_BRIDGE.requestNotificationPermission === 'function') {
        try { global.BN_BRIDGE.requestNotificationPermission(); } catch (_) {}
      } else if (typeof global.Notification === 'function' && global.Notification.permission === 'default') {
        try { global.Notification.requestPermission(); } catch (_) {}
      }
      if (typeof global.BN_SYNC_ANDROID_REMINDERS === 'function') {
        try { global.BN_SYNC_ANDROID_REMINDERS(); } catch (_) {}
      }
      close();
      changed();
      if (cb.toast) cb.toast(t('remindSavedToast'));
    });
    if (cb.openModal) cb.openModal('confirmModal');
    setTimeout(() => { const el = modal.querySelector('#calFTitle'); if (el) el.focus(); }, 40);
  }

  let expireAt = 0;
  function tick() {
    if (Date.now() >= expireAt) { // hourly: completed reminders older than a year leave the calendar
      expireAt = Date.now() + 3600000;
      let gone = 0;
      try { gone = S().expireDoneCalendarItems(); } catch (_) {}
      if (gone) { if (isVisible()) render(); if (cb.onChanged) cb.onChanged(); }
    }
    syncAcks(false);
    checkRangElsewhere();
    let due = [];
    try { due = S().takeDueCalendarItems(Date.now()); } catch (_) { due = []; }
    if (!due.length) return;
    due.forEach((it) => ring(it, it.rangAt || Date.parse(it.next), false));
    if (isVisible()) render();
    if (cb.onChanged) cb.onChanged();
    if (typeof global.BN_SYNC_ANDROID_REMINDERS === 'function') {
      try { global.BN_SYNC_ANDROID_REMINDERS(); } catch (_) {}
    }
  }

  const whenLabel = (ms) => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  // Text under the title: the reminder's own message; without one the date, the repeat and the note it is set on
  function describe(it, at) {
    if (it.msg) return Date.now() - at > 5 * 60000 ? `${whenLabel(at)} · ${it.msg}` : it.msg;
    const note = it.noteId && cb.noteTitle ? cb.noteTitle(it.noteId) : '';
    return [whenLabel(at), repeatLabel(it), note && note !== it.title ? note : ''].filter(Boolean).join(' · ');
  }
  // One date of a reminder on this device: notification + in-app popup, once
  function ring(it, at, late) {
    const key = 'cal:' + it.id + ':' + at;
    const title = '📅 ' + (it.title || t('calendarSection')), msg = describe(it, at);
    if ((Date.parse(it.seen || '') || 0) >= at) return; // seen on another device: not brought again
    let show = false;
    try { show = global.BN_BRIDGE.claimReminder(key, at, late); } catch (_) {}
    if (show) {
      try { global.BN_BRIDGE.showNotification(title, msg, { id: it.id, noteId: it.noteId, at }); } catch (_) {}
      if (cb.popup) cb.popup(title, msg, !!it.alarm);
    } else if (!late) {
      // Android's own alarm showed it seconds ago while the app is open: only the in-app popup / alarm sound
      const fired = Number((global.BN_BRIDGE.getFiredAndroidReminders ? global.BN_BRIDGE.getFiredAndroidReminders() : {})[key] || 0);
      if (fired && Date.now() - fired < 30000 && cb.popup) cb.popup(title, msg, !!it.alarm);
    }
  }
  // What happened to the notifications of this device goes into the calendar (and so to the other devices), and the
  // other way round: closed elsewhere = closed here. centerOpened: the user looks at Windows' Notification Center.
  let acksBusy = false;
  async function syncAcks(centerOpened) {
    const B = global.BN_BRIDGE;
    const mark = (list) => { if (list.length && S().markReminders(list) && cb.onChanged) cb.onChanged(); };
    if (B.isAndroid) { const a = B.getAndroidReminderAcks(); mark(Object.keys(a).map((id) => ({ id, at: a[id], state: 'done' }))); return; }
    if (!B.isDesktop || (acksBusy && !centerOpened)) return;
    acksBusy = true;
    try {
      const live = {};
      S().getCalendarItems().forEach((it) => { live[it.id] = [Date.parse(it.seen || '') || 0, Date.parse(it.done || '') || 0, Date.parse(it.firedU || '') || 0]; });
      const r = await B.syncReminderToasts(live);
      mark((r.closed || []).map((x) => ({ id: x.id, at: x.at, state: 'done' })).concat(centerOpened ? (r.open || []).map((x) => ({ id: x.id, at: x.at, state: 'seen' })) : []));
    } catch (_) {} finally { acksBusy = false; }
  }
  // Another device rang first and moved the reminder on to its next date: that date is still shown here
  const checkedStamps = new Set();
  function checkRangElsewhere() {
    let items = [];
    try { items = S().getCalendarItems(); } catch (_) {}
    items.forEach((it) => {
      const done = Date.parse(it.done || '');
      if (done && !checkedStamps.has('d' + it.id + ':' + done)) { // clicked / removed elsewhere: it leaves this phone too
        checkedStamps.add('d' + it.id + ':' + done);
        global.BN_BRIDGE.closeAndroidReminder(it.id, done);
      }
      const at = Date.parse(it.firedU || '');
      if (!at || checkedStamps.has(it.id + ':' + at)) return;
      checkedStamps.add(it.id + ':' + at);
      ring(it, at, true);
    });
  }

  function isVisible() {
    const el = document.getElementById('calendarView');
    return !!(el && el.classList.contains('active'));
  }

  function init(callbacks) {
    cb = callbacks || {};
    try { global.BN_BRIDGE.claimReminder('', 0, true); } catch (_) {} // the list of shown dates starts now, not at the first reminder
    if (timer) clearInterval(timer);
    timer = setInterval(tick, 15000);
    if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.onHostEvent('reminderCenterOpened', () => { syncAcks(true); });
    setTimeout(tick, 2000);
  }

  function showDay(k) {
    if (k) { selectedDay = k; const [y, m] = k.split('-').map(Number); viewYear = y; viewMonth = m - 1; }
  }

  global.BN_CALENDAR = { init, render, openEditor, upcoming, repeatLabel, showDay, dayKey, isVisible, tick, describe, checkRangElsewhere, syncAcks };
})(window);
