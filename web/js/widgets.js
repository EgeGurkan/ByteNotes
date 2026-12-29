/* ==========================================================================
   Byte Notes — Note Widgets (Windows desktop widget windows + Android home-screen widgets)
   The web layer owns note content and theme; hosts only render what they receive.
   Widget theme follows the app theme by default and can be customized in Settings.
   ========================================================================== */
(function (global) {
  'use strict';

  const DEFAULTS = { opacity: 0.75, fontSize: 15, showTitle: true };
  const WIDGET_EDIT_LIMIT = 200000;
  let ctx = null;          // { t, openNote(id), resolveTheme(pref), openPicker(cb) }
  let lastSig = '';
  let timer = null;

  const isDesktop = () => !!global.BN_BRIDGE.isDesktop;
  const isAndroid = () => !!(global.BN_BRIDGE.isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.updateWidgets === 'function');
  function isSupported() { return isDesktop() || isAndroid(); }

  function getSettings() {
    const s = global.BN_STORAGE.getState().settings;
    s.widget = Object.assign({}, DEFAULTS, s.widget || {});
    return s.widget;
  }

  // Resolved colors + optional custom background handed to the native hosts
  function resolveWidgetTheme(ids) {
    const state = global.BN_STORAGE.getState();
    const s = state.settings;
    const g = s.globalStyle || {};
    const w = getSettings();
    const mode = ctx.resolveTheme(s.theme); // 'light' | 'dark' | 'oled'
    const palettes = {
      // Same palette as the app: light #ffffff / #37352f, dark #191919 / #d4d4d4
      light: { bg: '#FFFFFF', fg: '#37352F', muted: '#91918E', border: '#E9E9E7', accent: '#2563EB' },
      dark: { bg: '#191919', fg: '#D4D4D4', muted: '#9B9B9B', border: '#2F2F2F', accent: '#63B3FF' },
      oled: { bg: '#000000', fg: '#F1F5F9', muted: '#94A3B8', border: '#262A31', accent: '#63B3FF' },
      pixels: { bg: '#090B12', fg: '#F1F5FF', muted: '#94A3C8', border: '#272D45', accent: '#818CF8' }
    };
    let p = palettes[mode] || palettes.dark;
    if (global.BN_BACKGROUNDS) {
      const ov = global.BN_BACKGROUNDS.getWidgetPaletteOverride(g.bgStyle, g.seasonalMode, mode);
      if (ov) p = Object.assign({}, p, ov);
    }
    const needCustomBg = !!g.customBgDataUrl && (
      isDesktop() ||
      g.bgStyle === 'custom' ||
      (Array.isArray(ids) && ids.some((id) => {
        const n = global.BN_STORAGE.getNoteById(id);
        return n && n.bgStyle === 'custom';
      }))
    );
    const customBgBase64 = (needCustomBg && global.BN_BACKGROUNDS)
      ? global.BN_BACKGROUNDS.getCachedWidgetCustomBg(g.customBgDataUrl, () => syncNow(true))
      : '';
    const customBgOpacity = Math.min(1, Math.max(0.05, Number(g.customBgOpacity != null ? g.customBgOpacity : 0.5)));
    const seasonalPal = global.BN_BACKGROUNDS ? global.BN_BACKGROUNDS.getWidgetPaletteOverride('seasonal', g.seasonalMode, mode) : null;
    const season = global.BN_BACKGROUNDS ? global.BN_BACKGROUNDS.resolveSeason(g.seasonalMode) : 'winter';
    return Object.assign({
      mode,
      appDark: mode !== 'light',
      dark: p.dark !== undefined ? p.dark : mode !== 'light',
      opacity: Math.min(1, Math.max(0.15, Number(w.opacity) || 0.75)),
      fontSize: Math.min(24, Math.max(10, Number(w.fontSize) || 14)),
      showTitle: w.showTitle !== false,
      showLineNumbers: !!s.showLineNumbers,
      lineRuleStyle: s.showLineRules ? (s.lineRuleStyle === 'dots' ? 'dots' : 'line') : 'none',
      lineRuleOpacity: Math.min(1, Math.max(0.05, Number(s.lineRuleOpacity != null ? s.lineRuleOpacity : 0.25))),
      cmdOpacity: Math.min(1, Math.max(0, isFinite(Number(g.cmdOpacity)) && g.cmdOpacity != null ? Number(g.cmdOpacity) : 1)),
      bgStyle: g.bgStyle || 'acrylic',
      season,
      customBgBase64,
      customBgOpacity,
      seasonal: seasonalPal || null
    }, p);
  }

  function labels() {
    const t = ctx.t;
    return {
      open: t('widgetOpenNote'), change: t('widgetChangeNote'), newNote: t('widgetNewNote'), onTop: t('widgetAlwaysOnTop'),
      close: t('widgetClose'), missing: t('widgetNoteMissing'), pick: t('widgetTapToPick'), untitled: t('untitled'),
      rename: t('widgetRename'), format: t('widgetFormat'), customize: t('widgetCustomize'),
      followTheme: t('widgetFollowTheme'), light: t('widgetThemeLight'), dark: t('widgetThemeDark'), oled: t('widgetThemeOled'),
      opacity: t('widgetOpacity'), fontSize: t('widgetFontSize'), showTitle: t('widgetShowTitle'),
      clearFormat: t('widgetClearFormat'), resetCustomize: t('widgetResetCustomize'), widgetCmdOpacity: t('widgetCmdOpacity'), widgetMenuOpacity: t('widgetMenuOpacity'),
      bold: t('widgetBold'), italic: t('widgetItalic'), underline: t('widgetUnderline'), strike: t('widgetStrike'),
      color: t('widgetColor'), defaultColor: t('widgetDefaultColor'),
      bgPaper: t('bgPaper'), bgWhite: t('bgWhite'), bgAcrylic: t('bgAcrylic'), bgBlack: t('bgBlack'),
      bgSeasonal: t('bgSeasonal'), bgMatrix: t('bgMatrix'), bgPixels: t('bgPixels'), bgCustom: t('bgCustom'), bgColor: t('bgColor'),
      lineNumbers: t('showLineNumbersLabel'), lineRuleOff: t('lineRuleOff'), lineRuleLine: t('lineRuleLine'), lineRuleDots: t('lineRuleDots'),
      cmdRunTitle: t('cmdRunTitle'), cmdRunBtn: t('cmdRunBtn'), cancel: t('cancel'),
      tlDaysLeft: t('tlDaysLeft'), tlLastDay: t('tlLastDay'), tlToday: t('tlToday'), tlOverdue: t('tlOverdue'), tlUpcoming: t('tlUpcoming'),
      tlEditTitle: t('tlEditTitle'), tlItemLabel: t('tlItemLabel'), tlStartDate: t('tlStartDate'), tlEndDate: t('tlEndDate'),
      tlAddRow: t('tlAddRow'), tlDeleteAll: t('tlDeleteAll'), pillDelete: t('pillDelete'), save: t('save'),
      widgetUnlockTitle: t('widgetUnlockTitle'), widgetUnlockDesc: t('widgetUnlockDesc'),
      lockPw: t('lockPw'), lockOpenBtn: t('lockOpenBtn'), lockWrong: t('lockWrong'),
      lockDurationLabel: t('lockDurationLabel'), lockDurUnlimited: t('lockDurUnlimited'), lockRelockNow: t('lockRelockNow'),
      // Hover hints on the widget's cards: the same words as on the note's cards
      cardEditHint: t('cardEditHint'), cardWidthHint: t('cardWidthHint'),
      // "/" menu and cards: the same words as in the note
      slashEmoji: t('slashEmoji'), slashRemind: t('slashRemind'), slashGrid: t('slashGrid'), slashCode: t('slashCode'), slashTodo: t('slashTodo'),
      slashH1: t('slashH1'), slashH2: t('slashH2'), slashQuote: t('slashQuote'), slashSpoiler: t('slashSpoiler'), slashHr: t('slashHr'),
      slashDate: t('slashDate'), slashTime: t('slashTime'), slashCmd: t('slashCmd'), slashPs1: t('slashPs1'), slashBat: t('slashBat'),
      slashRun: t('slashRun'), slashReg: t('slashReg'), slashTimeline: t('slashTimeline'), slashCalc: t('slashCalc'),
      slashWeather: t('slashWeather'), slashSearch: t('slashSearch'), slashSchedule: t('slashSchedule'), slashPoll: t('slashPoll'), pollCardHint: t('pollCardHint'),
      phoneActionHint: t('phoneActionHint'), geoOpenHint: t('geoOpenHint'), phoneCall: t('phoneCall'), phoneSms: t('phoneSms'),
      phoneOther: t('phoneOther'), phoneWhatsApp: t('phoneWhatsApp'), phoneTelegram: t('phoneTelegram'), phoneSignal: t('phoneSignal'),
      phoneAppMissing: t('phoneAppMissing'),
      blockEditTitle_code: t('blockEditTitle_code'), blockEditTitle_quote: t('blockEditTitle_quote'), blockEditTitle_spoiler: t('blockEditTitle_spoiler'),
      blockLabel_code: t('blockLabel_code'), spoilerShow: t('spoilerShow'), spoilerHide: t('spoilerHide'),
      // Creator id for a poll written in a desktop widget (without it the poll would belong to nobody)
      pollMe: (isDesktop() && global.BN_POLL_ME) ? global.BN_POLL_ME() : '',
      lang: (global.BN_I18N && global.BN_I18N.getLanguage) ? global.BN_I18N.getLanguage() : 'en'
    };
  }

  // Home-screen widget (text only): a card line of the "/" menu as readable text instead of its stored form.
  // null = the line stays as it is. A spoiler's text is never sent to the home screen.
  const VIEW_HINT_RE = /^[ \t\u00A0]*\/[a-zçğıöşü]/i;
  function readableLine(ln, n, st) {
    if (!VIEW_HINT_RE.test(ln)) return null;
    const t = ctx.t;
    if (global.BN_POLL && global.BN_POLL.parse(ln)) return global.BN_POLL.summary(ln);
    if (global.BN_SCHED && global.BN_SCHED.parse(ln)) return global.BN_SCHED.summary(ln, n && n.id);
    const b = global.BN_EDITOR && global.BN_EDITOR.parseBlockLine ? global.BN_EDITOR.parseBlockLine(ln) : null;
    if (b) {
      if (b.kind === 'spoiler') return '🙈 ' + t('spoilerShow') + (b.meta.t ? ' • ' + b.meta.t : '');
      return b.kind === 'quote' ? b.text.split('\n').map((x) => '▎ ' + x).join('\n') : (b.meta.t ? '⌨ ' + t('blockLabel_code') + ' • ' + b.meta.t + '\n' : '') + b.text;
    }
    let m = /^[ \t\u00A0]*\/(?:todo|yapilacak|yapılacak|liste)[ \t\u00A0]+(.+)$/i.exec(ln);
    if (m) {
      const rows = Array.from(m[1].matchAll(/\[( |x|X)\]\s*["“”']([^"“”']+)["“”']/g)).map((r) => (r[1] === ' ' ? '☐ ' : '☑ ') + r[2].trim());
      return rows.length ? rows.join('\n') : null;
    }
    m = /^[ \t\u00A0]*\/(?:timeline|zamançizelgesi|zamancizelgesi)[ \t\u00A0]+(.+)$/i.exec(ln);
    if (m) {
      const rows = Array.from(m[1].matchAll(/\(\s*["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s*\)/g)).map((r) => '📅 ' + r[1].trim() + ' · ' + r[2].trim() + ' → ' + r[3].trim());
      return rows.length ? rows.join('\n') : null;
    }
    m = /^[ \t\u00A0]*\/weather[ \t\u00A0]+(.+?)[ \t\u00A0]+@-?\d{1,3}(?:\.\d+)?,[ \t\u00A0]*-?\d{1,3}(?:\.\d+)?[ \t\u00A0]*$/i.exec(ln);
    if (m) return '🌤️ ' + m[1].split(',')[0].trim();
    m = /^[ \t\u00A0]*\/(voicenote|seslinot|draw|çiz|ciz|çizim|cizim)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i.exec(ln);
    if (m) {
      let o = null;
      try { o = JSON.parse(m[2]); } catch (_) {}
      if (!o || !o.id) return null;
      if (!/^(voicenote|seslinot)$/i.test(m[1])) return '✏️ ' + t('slashDraw');
      const sec = Math.max(0, Math.round(Number(o.dur) || 0));
      return '🎙️ ' + t('slashVoiceNote') + ' · ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    }
    m = /^[ \t\u00A0]*\/(?:calc|hesap)[ \t\u00A0]+(.+?)[ \t\u00A0]*$/i.exec(ln);
    if (m) {
      const res = global.BN_EDITOR && global.BN_EDITOR.calcText ? global.BN_EDITOR.calcText(m[1]) : '';
      return res ? m[1].replace(/=+$/, '').trim() + ' = ' + res : null;
    }
    m = /^[ \t\u00A0]*\/(?:search|ara)[ \t\u00A0]+(.+?)[ \t\u00A0]*$/i.exec(ln);
    if (m) return '🔎 ' + m[1];
    if (!st.grid && /^[ \t]*\/(?:grid|table|tablo|excel)[ \t]*$/i.test(ln)) {
      st.grid = true;
      const rows = (gridRowsOf(n, false) || []).filter((r) => r.some((c) => c.trim()));
      return rows.length ? rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim()).join(' │ ').replace(/[ │]+$/, '')).join('\n') : '▦ ' + t('slashGrid');
    }
    return null;
  }

  // First sheet of a note's /grid table for the widget's table card (at most 12 rows × 8 columns)
  function gridRowsOf(n, gridOnly) {
    if (gridOnly || !n || !n.grid || !Array.isArray(n.grid.sheets) || !n.grid.sheets.length) return null;
    const sh = n.grid.sheets[Math.min(Number(n.grid.activeSheet) || 0, n.grid.sheets.length - 1)] || n.grid.sheets[0];
    const rows = Array.isArray(sh.rows) ? sh.rows : [];
    return rows.slice(0, 12).map((r) => (Array.isArray(r) ? r : []).slice(0, 8).map((c) => String(c == null ? '' : c)));
  }

  function boundNoteIds() {
    try {
      if (isDesktop()) return Promise.resolve(lastDesktopIds);
      if (isAndroid()) return Promise.resolve(JSON.parse(global.ByteNotesAndroid.getWidgetNoteIds() || '[]'));
    } catch (_) {}
    return Promise.resolve([]);
  }

  let lastDesktopIds = [];
  let lastAndroidIds = [];

  function hasWidget(noteId) {
    if (!noteId || !isSupported()) return false;
    if (isDesktop()) return lastDesktopIds.includes(noteId);
    if (isAndroid()) {
      try {
        const ids = JSON.parse(global.ByteNotesAndroid.getWidgetNoteIds() || '[]');
        if (Array.isArray(ids)) { lastAndroidIds = ids; return ids.includes(noteId); }
      } catch (_) {}
      return lastAndroidIds.includes(noteId);
    }
    return false;
  }

  // Note colour (named or '#rrggbb') -> '#rrggbb' for the native widget hosts ('' = no colour)
  const NAMED_TINTS = { red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e', teal: '#14b8a6', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899', gray: '#94a3b8' };
  function tintHex(c) {
    const s = String(c || '').trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    return NAMED_TINTS[s] || '';
  }

  function buildPayload(ids) {
    const g = (global.BN_STORAGE.getState().settings || {}).globalStyle || {};
    const notes = ids.map((id) => {
      const n = global.BN_STORAGE.getNoteById(id);
      if (!n || n.deleted) return { id, missing: true, title: '', content: '', useCustomBg: false };
      // Password-locked notes: desktop uses widgetSyncUnlock; Android shows plaintext while unlocked in-app and auto-relocks at unlockExpiresAtMs
      let unlockedPlain = null;
      let unlockExpiresAtMs = 0;
      if (global.BN_NOTELOCK && global.BN_NOTELOCK.isLocked(n)) {
        const relocking = !!(ctx && typeof ctx.isNoteRelocking === 'function' && ctx.isNoteRelocking(n.id));
        const androidOpen = isAndroid() && !relocking && global.BN_NOTELOCK.hasSession && global.BN_NOTELOCK.hasSession(n.id);
        if (androidOpen) {
          unlockedPlain = global.BN_NOTELOCK.getPlain(n);
          unlockExpiresAtMs = (ctx && typeof ctx.getLockExpiresAtMs === 'function') ? (Number(ctx.getLockExpiresAtMs(n.id)) || 0) : 0;
        }
        if (!unlockedPlain) {
          const noteCustomBgB64 = (n.customBgDataUrl && global.BN_BACKGROUNDS)
            ? global.BN_BACKGROUNDS.getCachedWidgetCustomBg(n.customBgDataUrl, () => syncNow(true))
            : '';
          const noteCustomBgOp = n.customBgOpacity != null ? Math.min(1, Math.max(0.05, Number(n.customBgOpacity))) : null;
          return {
            id, missing: false, locked: true, readOnly: true,
            title: '', content: '', updatedAt: n.updatedAt || '',
            bgStyle: n.bgStyle || '',
            useCustomBg: (n.bgStyle || g.bgStyle) === 'custom',
            customBgBase64: noteCustomBgB64,
            customBgOpacity: noteCustomBgOp,
            color: tintHex(n.color),
            unlockExpiresAtMs: 0
          };
        }
      }
      let full = unlockedPlain ? String(unlockedPlain.c || '') : String(n.content || '');
      let gridOnly = false;
      if (!full.trim() && !unlockedPlain && n.grid && global.BN_OFFICE) {
        full = global.BN_OFFICE.gridToPlainText(n.grid);
        gridOnly = true;
      }
      // Desktop widgets are editable, so they get the whole text; very large notes are shown read-only and truncated
      // (Android: whole lines are read up to a larger limit first, so a long card line is never cut in the middle)
      const limit = isDesktop() ? WIDGET_EDIT_LIMIT : 60000;
      const truncated = full.length > limit;
      // Text colours from the format bar travel as [start, length, '#rrggbb'] runs on the plain text
      let runs = [], styles = [];
      const richSrc = unlockedPlain ? { content: full, richHtml: unlockedPlain.h, richFor: unlockedPlain.f } : n;
      if (!gridOnly && global.BN_RICH && richSrc.richHtml && global.BN_RICH.isRichValid(richSrc)) {
        if (/data-bn-c/.test(richSrc.richHtml)) {
          try { runs = global.BN_RICH.colorRuns(richSrc.richHtml, full).filter((r) => r[0] < limit); } catch (_) { runs = []; }
        }
        // Bold, italic, underline, strike-through and text sizes from the format bar
        if (global.BN_RICH.styleRuns) {
          try { styles = global.BN_RICH.styleRuns(richSrc.richHtml, full).filter((r) => r[0] < limit); } catch (_) { styles = []; }
        }
      }
      // The note's own font (family + size relative to the app's default size)
      const eff = global.BN_STORAGE.getEffectiveStyle ? global.BN_STORAGE.getEffectiveStyle(n) : {};
      const families = String(eff.fontFamily || '').split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
      const baseSize = Number(g.fontSize) || 15;
      const fontScale = n.fontSize ? Math.min(3, Math.max(0.5, Number(n.fontSize) / baseSize)) : 1;
      // Attachments and media items (media shown as attachments in widgets too; inline voice/draw assets travel separately)
      const attachments = [];
      const inlineAssets = {};
      if (Array.isArray(n.attachments)) {
        n.attachments.forEach((a) => {
          if (!a) return;
          if (a.inline || /^_(vn|dr)_/.test(String(a.name || ''))) {
            if (isDesktop() && a.id && a.dataUrl) inlineAssets[String(a.id)] = String(a.dataUrl);
            return;
          }
          attachments.push({ name: String(a.name || 'file'), kind: 'file' });
        });
      }
      if (Array.isArray(n.media)) {
        n.media.forEach((m) => {
          if (!m) return;
          attachments.push({ name: String(m.name || 'image'), kind: 'media' });
        });
      }
      // Active reminders (both calendar reminders linked to this note and note-local /remind, matching app.js renderRemindersBar)
      const reminders = [];
      const langCode = (global.BN_I18N && global.BN_I18N.getLanguage && global.BN_I18N.getLanguage() === 'tr') ? 'tr-TR' : 'en-US';
      const nowMs = Date.now();
      const fmtWhen = (iso) => {
        const d = new Date(iso);
        if (isNaN(d.getTime())) return String(iso || '');
        try { return new Intl.DateTimeFormat(langCode, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d); }
        catch (_) { return d.toLocaleString(); }
      };
      if (global.BN_STORAGE && typeof global.BN_STORAGE.getCalendarItems === 'function') {
        const calItems = global.BN_STORAGE.getCalendarItems().filter((x) => x && x.noteId === n.id && x.active !== false);
        calItems.forEach((c) => {
          const iso = c.next || (c.date ? (c.date + 'T' + (c.time || '09:00')) : '');
          const ms = iso ? new Date(iso).getTime() : NaN;
          const urgent = !isNaN(ms) && (ms - nowMs) <= 86400000;
          const whenStr = iso ? fmtWhen(iso) : '';
          const rep = (global.BN_CALENDAR && typeof global.BN_CALENDAR.repeatLabel === 'function') ? global.BN_CALENDAR.repeatLabel(c) : '';
          const parts = [];
          if (rep) parts.push(rep);
          if (c.title) parts.push(String(c.title));
          reminders.push({ icon: c.alarm ? '⏰' : '📅', text: parts.join(' · '), when: whenStr, urgent });
        });
      }
      if (Array.isArray(n.reminders)) {
        n.reminders.forEach((r) => {
          if (!r || r.active === false) return;
          const iso = r.triggerAt || r.at || '';
          const ms = iso ? new Date(iso).getTime() : NaN;
          const urgent = !isNaN(ms) && (ms - nowMs) <= 86400000;
          const msg = String(r.message || r.text || '');
          const parts = [];
          if (r.repeat) parts.push(String(r.repeat));
          if (msg) parts.push(msg);
          reminders.push({ icon: r.alarm ? '⏰' : '🔔', text: parts.join(' · '), when: iso ? fmtWhen(iso) : '', urgent });
        });
      }
      const noteCustomBgB64 = (n.customBgDataUrl && global.BN_BACKGROUNDS)
        ? global.BN_BACKGROUNDS.getCachedWidgetCustomBg(n.customBgDataUrl, () => syncNow(true))
        : '';
      const noteCustomBgOp = n.customBgOpacity != null ? Math.min(1, Math.max(0.05, Number(n.customBgOpacity))) : null;
      // /poll lines: the desktop widget draws a card from a readable summary (its text stays editable as it is);
      // the Android widget only shows text, so there every card line becomes readable text and the runs move with it
      let outText = truncated ? full.slice(0, limit) : full;
      let pollViews = null;
      if (isDesktop()) {
        if (global.BN_POLL && /\/(?:poll|anket|oylama|scheduledtasks?|zamanlanm[ıi][şs]g[öo]rev)[ \t\u00A0]+\{/i.test(outText)) {
          pollViews = {};
          outText.split('\n').forEach((ln) => {
            if (global.BN_POLL.parse(ln)) pollViews[ln.trim()] = global.BN_POLL.summary(ln);
            else if (global.BN_SCHED.parse(ln)) pollViews[ln.trim()] = global.BN_SCHED.summary(ln, n.id);
          });
        }
      } else {
        if (!gridOnly) {
          const moves = [], st = { grid: false };
          let pos = 0, fence = false;
          outText = outText.split('\n').map((ln) => {
            const start = pos;
            pos += ln.length + 1;
            if (/^\s*(```|~~~)/.test(ln)) { fence = !fence; return ln; }
            const sum = fence ? null : readableLine(ln, n, st);
            if (sum == null) return ln;
            moves.push({ start, end: start + ln.length, delta: sum.length - ln.length });
            return sum;
          }).join('\n');
          const fix = (arr) => arr.filter((r) => !moves.some((m) => r[0] < m.end && r[0] + r[1] > m.start))
            .map((r) => { const c = r.slice(); c[0] += moves.filter((m) => m.end <= r[0]).reduce((a, m) => a + m.delta, 0); return c; });
          if (moves.length) { runs = fix(runs); styles = fix(styles); }
        }
        if (outText.length > 6000) outText = outText.slice(0, 6000);
        runs = runs.filter((r) => r[0] < 6000); styles = styles.filter((r) => r[0] < 6000);
      }
      return Object.assign({
        id,
        missing: false,
        // Notes protected from editing cannot be typed into from a desktop widget either
        readOnly: truncated || gridOnly || !!n.protectEdit,
        title: n.title || '',
        content: outText,
        updatedAt: n.updatedAt || '',
        bgStyle: n.bgStyle || '',
        useCustomBg: (n.bgStyle || g.bgStyle) === 'custom',
        customBgBase64: noteCustomBgB64,
        customBgOpacity: noteCustomBgOp,
        cmdOpacity: n.cmdOpacity != null && isFinite(Number(n.cmdOpacity)) ? Math.min(1, Math.max(0, Number(n.cmdOpacity))) : null,
        color: tintHex(n.color),
        fontFamilies: families,
        fontScale: Math.round(fontScale * 1000) / 1000,
        showLineNumbers: typeof n.showLineNumbers === 'boolean' ? n.showLineNumbers : null,
        lineRuleStyle: (n.lineRuleStyle === 'none' || n.lineRuleStyle === 'line' || n.lineRuleStyle === 'dots') ? n.lineRuleStyle : '',
        unlockExpiresAtMs: unlockedPlain ? unlockExpiresAtMs : 0
      }, runs.length ? { runs } : {}, styles.length ? { styles } : {}, attachments.length ? { attachments } : {}, Object.keys(inlineAssets).length ? { inlineAssets } : {}, reminders.length ? { reminders } : {},
      gridRowsOf(n, gridOnly) ? { grid: gridRowsOf(n, gridOnly) } : {}, pollViews && Object.keys(pollViews).length ? { pollViews } : {});
    });
    return { theme: resolveWidgetTheme(ids), labels: labels(), notes };
  }

  async function syncNow(force) {
    if (!ctx || !isSupported()) return;
    const ids = Array.from(new Set((await boundNoteIds()).filter(Boolean)));
    const payload = buildPayload(ids);
    // Pictures and recordings (data URLs) count by length and ends: this runs every 2 seconds and must stay cheap
    const sig = JSON.stringify(payload, (k, v) => (typeof v === 'string' && v.length > 4096 && k !== 'content' && (k === 'customBgBase64' || v.startsWith('data:')))
      ? v.length + ':' + v.slice(0, 48) + v.slice(v.length >> 1, (v.length >> 1) + 48) + v.slice(-48) : v);
    if (!force && sig === lastSig) return;
    lastSig = sig;
    try {
      if (isDesktop()) await global.BN_BRIDGE.widgetSync(payload);
      else if (isAndroid()) global.ByteNotesAndroid.updateWidgets(JSON.stringify(payload));
    } catch (_) {}
  }

  function scheduleSync() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => syncNow(false), 200);
  }

  // Add a widget for a note (desktop: new widget window, Android: pin to home screen)
  async function addWidgetForNote(noteId) {
    if (!noteId) return false;
    if (hasWidget(noteId)) return false;
    if (isDesktop()) {
      await global.BN_BRIDGE.widgetAdd(noteId);
      lastDesktopIds = Array.from(new Set(lastDesktopIds.concat([noteId])));
      await syncNow(true);
      if (ctx && ctx.onWidgetsSynced) ctx.onWidgetsSynced([noteId]);
      return true;
    }
    if (isAndroid()) {
      const ok = !!global.ByteNotesAndroid.requestPinWidget(noteId);
      if (ok) lastAndroidIds = Array.from(new Set(lastAndroidIds.concat([noteId])));
      await syncNow(true);
      return ok;
    }
    return false;
  }

  async function removeWidgetForNote(noteId) {
    if (!noteId || !isSupported()) return false;
    if (isDesktop()) {
      await global.BN_BRIDGE.widgetRemove(noteId);
      lastDesktopIds = lastDesktopIds.filter((x) => x !== noteId);
      await syncNow(true);
      if (ctx && ctx.onWidgetsSynced) ctx.onWidgetsSynced(lastDesktopIds);
      return true;
    }
    if (isAndroid()) {
      let ok = false;
      try {
        if (typeof global.ByteNotesAndroid.removeWidgetForNote === 'function') {
          ok = !!global.ByteNotesAndroid.removeWidgetForNote(noteId);
        }
      } catch (_) {}
      lastAndroidIds = lastAndroidIds.filter((x) => x !== noteId);
      await syncNow(true);
      return ok;
    }
    return false;
  }

  function assignWidget(widgetId, noteId) {
    if (isDesktop()) {
      global.BN_BRIDGE.widgetSetNote(widgetId, noteId).catch(() => {});
      lastDesktopIds = Array.from(new Set(lastDesktopIds.concat([noteId])));
    } else if (isAndroid()) {
      global.ByteNotesAndroid.setWidgetNote(Number(widgetId), noteId);
    }
    syncNow(true);
  }

  function init(context) {
    ctx = context;
    if (!isSupported()) return;
    if (isDesktop()) {
      global.BN_BRIDGE.onHostEvent('widgetsRequestSync', (p) => {
        lastDesktopIds = (p && Array.isArray(p.noteIds)) ? p.noteIds : [];
        syncNow(true).then(() => { if (ctx && ctx.onWidgetsSynced) ctx.onWidgetsSynced(lastDesktopIds); });
      });
      global.BN_BRIDGE.onHostEvent('widgetOpenNote', (p) => { if (p && p.noteId) ctx.openNote(p.noteId); });
      global.BN_BRIDGE.onHostEvent('widgetPickNote', (p) => { if (p && p.widgetId != null) ctx.openPicker((noteId) => assignWidget(p.widgetId, noteId)); });
      global.BN_BRIDGE.onHostEvent('widgetNewNote', (p) => {
        if (!p || p.widgetId == null || !ctx.newNote) return;
        const id = ctx.newNote();
        if (id) assignWidget(p.widgetId, id);
      });
      // Text and formatting edited in a desktop widget are saved into the note (and synced like any other edit)
      global.BN_BRIDGE.onHostEvent('widgetEditNote', (p) => {
        if (!p || !p.noteId || typeof p.content !== 'string' || !ctx.editNote) return;
        const saved = ctx.editNote(p.noteId, p.content, p.runs, p.styles, p.widgetId, typeof p.baseText === 'string' ? p.baseText : null);
        // Joined with text that had arrived meanwhile: the widget shows the result now, or once its typing pauses
        if (saved === 'joined') { syncNow(true); setTimeout(() => syncNow(true), 3600); }
        else if (saved) syncNow(false);
      });
      global.BN_BRIDGE.onHostEvent('widgetInlineAsset', (p) => {
        if (!p || !p.noteId || !p.id) return;
        const note = global.BN_STORAGE.getNoteById(p.noteId);
        if (!note || note.protectEdit) return;
        if (!Array.isArray(note.attachments)) note.attachments = [];
        if (p.action === 'delete') {
          const idx = note.attachments.findIndex((a) => a && a.id === p.id);
          if (idx >= 0) {
            const [rem] = note.attachments.splice(idx, 1);
            if (rem && rem.driveFileId) {
              const st = global.BN_STORAGE.getState();
              if (!Array.isArray(st.pendingRemoteDriveDeletes)) st.pendingRemoteDriveDeletes = [];
              if (!st.pendingRemoteDriveDeletes.includes(rem.driveFileId)) st.pendingRemoteDriveDeletes.push(rem.driveFileId);
            }
          }
        } else if (p.action === 'save' && p.dataUrl) {
          const entry = {
            id: String(p.id),
            name: String(p.name || ('_asset_' + p.id)),
            mimeType: String(p.mimeType || 'application/octet-stream'),
            size: Math.round(String(p.dataUrl).length * 0.75),
            dataUrl: String(p.dataUrl),
            inline: true,
            driveFileId: ''
          };
          const idx = note.attachments.findIndex((a) => a && a.id === p.id);
          if (idx >= 0) note.attachments[idx] = entry; else note.attachments.push(entry);
        }
        note.updatedAt = global.BN_STORAGE.laterThan(note.updatedAt);
        global.BN_STORAGE.notifyCloudDirty();
        global.BN_STORAGE.persist();
        if (ctx && ctx.onInlineAssetChanged) ctx.onInlineAssetChanged(p.noteId);
        syncNow(false);
      });
      global.BN_BRIDGE.onHostEvent('widgetCommandPopup', (p) => { if (p && p.noteId && ctx.commandPopup) ctx.commandPopup(p); });
      global.BN_BRIDGE.onHostEvent('widgetSearchNote', (p) => { if (p && p.noteId && ctx.searchNote) ctx.searchNote(p.noteId, String(p.query || '')); });
      global.BN_BRIDGE.onHostEvent('widgetRenameNote', (p) => {
        if (!p || !p.noteId || typeof p.title !== 'string' || !ctx.renameNote) return;
        if (ctx.renameNote(p.noteId, p.title)) syncNow(false);
      });
      global.BN_BRIDGE.onHostEvent('widgetUnlockRequest', async (p) => {
        if (!p || !p.widgetId || !p.noteId) return;
        let result = { widgetId: String(p.widgetId), noteId: String(p.noteId), ok: false };
        try {
          if (ctx.unlockForWidget) {
            const res = await ctx.unlockForWidget(String(p.widgetId), String(p.noteId), String(p.password || ''), p.minutes != null ? Number(p.minutes) : 5);
            if (res && res.ok) result = Object.assign(result, res);
          }
        } catch (_) {}
        global.BN_BRIDGE.widgetUnlockResult(result).catch(() => {});
      });
      global.BN_BRIDGE.onHostEvent('widgetRelocked', (p) => {
        if (p && p.widgetId && ctx.relockWidget) ctx.relockWidget(String(p.widgetId));
      });
      global.BN_BRIDGE.widgetHello().catch(() => {});
    } else {
      // Android: actions arriving while the app is open, plus one queued action from a cold start
      global.BN_BRIDGE.onHostEvent('widgetOpenNote', (p) => { if (p && p.noteId) ctx.openNote(p.noteId); });
      global.BN_BRIDGE.onHostEvent('widgetPickNote', (p) => { if (p && p.widgetId != null) ctx.openPicker((noteId) => assignWidget(p.widgetId, noteId)); });
      // a contact number tapped in the home-screen widget: call / SMS / WhatsApp / Signal choice
      const phoneSheet = (p) => { if (p && p.phone && global.BN_PHONE_ACTIONS) global.BN_PHONE_ACTIONS(String(p.phone), String(p.name || '')); };
      global.BN_BRIDGE.onHostEvent('widgetPhoneAction', phoneSheet);
      try {
        const pending = JSON.parse(global.ByteNotesAndroid.takePendingWidgetAction() || 'null');
        if (pending && pending.type === 'reminder') setTimeout(() => global.BN_BRIDGE_DISPATCH('openReminder', pending), 400);
        if (pending && pending.type === 'phone') setTimeout(() => phoneSheet(pending), 400);
        if (pending && pending.type === 'open' && pending.noteId) setTimeout(() => ctx.openNote(pending.noteId), 250);
        if (pending && pending.type === 'pick' && pending.widgetId != null) setTimeout(() => ctx.openPicker((noteId) => assignWidget(pending.widgetId, noteId)), 400);
      } catch (_) {}
    }
    // Cheap change detection: widgets follow edits, renames, deletes, theme & settings changes
    setInterval(() => syncNow(false), 2000);
    syncNow(true);
  }

  global.BN_WIDGETS = { init, isSupported, getSettings, resolveWidgetTheme, addWidgetForNote, removeWidgetForNote, hasWidget, scheduleSync, syncNow };
})(window);
