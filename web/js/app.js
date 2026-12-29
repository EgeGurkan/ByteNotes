/* ==========================================================================
   Byte Notes — Main Application Controller
   ========================================================================== */
(function (global) {
  'use strict';

  const EMOJI_FONT_TAIL = ", 'Apple Color Emoji', 'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji'";
  const FONT_PRESETS = [
    { label: 'Aptos', value: "'Aptos', 'Inter', 'Segoe UI', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" },
    { label: 'Caveat (El Yazısı)', value: "'Caveat', 'Segoe Script', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', cursive" },
    { label: 'Inter', value: "'Inter', 'Segoe UI', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" },
    { label: 'Plus Jakarta Sans', value: "'Plus Jakarta Sans', 'Segoe UI', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" },
    { label: 'JetBrains Mono', value: "'JetBrains Mono', 'Consolas', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', monospace" },
    { label: 'Newsreader (Serif)', value: "'Newsreader', 'Georgia', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', serif" },
    { label: 'System Sans', value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" }
  ];
  const SYNC_SERVICE_TAGS = [
    { tag: 'GoogleDrive', provider: 'google_drive' },
    { tag: 'Local', provider: 'local' },
    { tag: 'GoogleKeep', provider: 'google_keep' },
    { tag: 'OneNote', provider: 'onenote' },
    { tag: 'AppleNotes', provider: 'apple_notes' },
    { tag: 'Notion', provider: 'notion' },
    { tag: 'Obsidian', provider: 'obsidian' },
    { tag: 'Joplin', provider: 'joplin' },
    { tag: 'Evernote', provider: 'evernote' },
    // Co-edited notes; only an invite can add it (never offered as a suggestion / typed by hand)
    { tag: 'Shared', provider: 'shared' }
  ];
  const COLOR_PRESETS = ['auto', '#1b1f24', '#2a241d', '#e8edf4', '#63b3ff', '#4ade80', '#f59e0b', '#f472b6'];
  const BG_STYLES = ['paper', 'white', 'acrylic', 'black', 'seasonal', 'matrix', 'pixels', 'custom', 'color'];
  const isColorBg = (bg) => !!(global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isColorBg && global.BN_BACKGROUNDS.isColorBg(bg));
  const parseColorBg = (bg, fb) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.parseColorBg) ? global.BN_BACKGROUNDS.parseColorBg(bg, fb) : (fb || '#1e293b');
  const isLightHexColor = (hex) => !!(global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isLightHexColor && global.BN_BACKGROUNDS.isLightHexColor(hex));
  const OFFICE_EXTS = ['.docx', '.doc', '.odt', '.pptx', '.xlsx', '.xls', '.csv', '.tsv'];
  // Opened for viewing only: Byte Notes cannot write these formats back, so edits never overwrite the file
  const READ_ONLY_FILE_EXTS = ['.doc', '.xls', '.pptx'];
  const EMAIL_PROVIDERS = [
    { id: 'gmail', labelKey: 'emailProviderGmail', url: 'https://mail.google.com/mail/?view=cm&fs=1&to={to}&su={subject}&body={body}' },
    { id: 'outlook', labelKey: 'emailProviderOutlook', url: 'https://outlook.live.com/mail/0/deeplink/compose?to={to}&subject={subject}&body={body}' },
    { id: 'office365', labelKey: 'emailProviderOffice365', url: 'https://outlook.office.com/mail/deeplink/compose?to={to}&subject={subject}&body={body}' },
    { id: 'yahoo', labelKey: 'emailProviderYahoo', url: 'https://compose.mail.yahoo.com/?to={to}&subject={subject}&body={body}' },
    { id: 'yandex', labelKey: 'emailProviderYandex', url: 'https://mail.yandex.com/compose?to={to}&subject={subject}&body={body}' },
    { id: 'proton', labelKey: 'emailProviderProton', url: 'https://mail.proton.me/u/0/inbox#compose' },
    { id: 'mailto', labelKey: 'emailProviderMailto', url: 'mailto:{to}?subject={subject}&body={body}' },
    { id: 'custom', labelKey: 'emailProviderCustom', url: '' }
  ];
  // Row 1: text formats, Row 2: scripts (rendered as a 4-column grid)
  const DEFAULT_EDITOR_EXTS = ['.txt', '.json', '.xml', '.md', '.bat', '.cmd', '.ps1', '.reg', '.ini', '.inf', '.log', '.rtf', '.csv', '.css', '.ics', '.htm', '.html', '.js', '.mjs', '.php', '.odt', '.docx', '.xlsx', '.pptx'];
  const WEB_COOKIE_DISMISSED_KEY = 'bytenotes_web_cookie_dismissed';

  let searchQuery = '', editSyncTimer = null, localFileSaveTimer = null, periodicSyncTimer = null, popupTimer = null;
  let settingsTab = 'appearance', styleScope = 'global', customBgTargetScope = 'global', customBgTargetNoteId = null, noteBgPickerNoteId = null, pendingImportService = '', pendingOnboardingLocalImport = false, isSyncing = false, recordingHotkey = false;
  let dragPayload = null; // { kind: 'note'|'group', id: string }
  let touchDragActive = false; // long-press drag of a sidebar note/group on touch screens
  let suppressContextMenuUntil = 0;
  let sharedScopePromptShown = false;
  let topbarHovered = false, peekOpenTimer = null, peekCloseTimer = null, titleBoundsTimer = null;
  let lastFocusedNoteInput = null, activeEmojiCategory = 'faces', lastRichRange = null, emojiOpenedAt = 0, emojiInserter = null;
  const TITLE_CENTER_DELAY_MS = 1000;
  let webBannerDismissed = (function () { try { return localStorage.getItem(WEB_COOKIE_DISMISSED_KEY) === '1'; } catch (_) { return false; } })();
  const isPureWebMode = !global.BN_BRIDGE.isDesktop && !global.BN_BRIDGE.isAndroid;

  let lastUserTypeAt = 0;
  let bgSyncBackoffMs = 0;
  let bgSyncAuthPaused = false;
  let lastFocusSyncAt = 0;
  let launchedViaWidgetNote = false;
  let ptrBound = false;
  let swipeBound = false;

  let safeInsetsPx = { top: 0, bottom: 0, left: 0, right: 0 };
  let activeTouchDragCleanup = null;
  function clearAllTouchDragGhosts() {
    if (typeof activeTouchDragCleanup === 'function') {
      const fn = activeTouchDragCleanup;
      activeTouchDragCleanup = null;
      try { fn(); } catch (_) {}
    }
    document.querySelectorAll('.touch-drag-ghost').forEach((g) => { if (g.parentNode) g.parentNode.removeChild(g); });
    document.body.classList.remove('touch-dragging');
    touchDragActive = false;
  }

  window.addEventListener('blur', clearAllTouchDragGhosts);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearAllTouchDragGhosts(); });

  global.BN_SET_SAFE_INSETS = function (top, bottom, left, right) {
    const r = document.documentElement;
    if (!r) return;
    safeInsetsPx = {
      top: Math.max(0, Math.round(Number(top) || 0)),
      bottom: Math.max(0, Math.round(Number(bottom) || 0)),
      left: Math.max(0, Math.round(Number(left) || 0)),
      right: Math.max(0, Math.round(Number(right) || 0))
    };
    r.style.setProperty('--bn-safe-top', safeInsetsPx.top + 'px');
    r.style.setProperty('--bn-safe-bottom', safeInsetsPx.bottom + 'px');
    r.style.setProperty('--bn-safe-left', safeInsetsPx.left + 'px');
    r.style.setProperty('--bn-safe-right', safeInsetsPx.right + 'px');
    try { updateTopbarCompaction(); updateTopbarTitleBounds(); updateCanvasDatesCompact(); } catch (_) {}
  };

  function syncAndroidStatusBarPolarity() {
    if (!global.BN_BRIDGE || !global.BN_BRIDGE.isAndroid || !global.ByteNotesAndroid || typeof global.ByteNotesAndroid.setStatusBarTheme !== 'function') return;
    try {
      const state = global.BN_STORAGE.getState();
      const resolvedTheme = resolveTheme(state.settings.theme);
      const sidebarOpenMobile = !state.sidebarCollapsed && isPhoneLayout();
      if (sidebarOpenMobile) {
        global.ByteNotesAndroid.setStatusBarTheme(resolvedTheme !== 'light');
        return;
      }
      const eff = global.BN_STORAGE.getEffectiveStyle();
      const bg = eff.bgStyle || 'acrylic';
      const isDark = bg === 'black' || bg === 'matrix' || bg === 'pixels' || (bg === 'white' || bg === 'paper' ? false : resolvedTheme !== 'light');
      global.ByteNotesAndroid.setStatusBarTheme(isDark);
    } catch (_) {}
  }

  const $ = (id) => document.getElementById(id);
  const t = (key, vars) => global.BN_I18N.t(key, vars);
  // The default group shows a localized name (Default / Varsayılan) until the user gives it one
  // The default group shows a notes icon until the user picks one (display-only, nothing is written)
  const DEFAULT_GROUP_ICON = 'svg:doc';
  const groupLabel = (g) => (!g ? t('folderDefault') : (g.id === global.BN_STORAGE.ROOT_GROUP_ID ? t('notesUngrouped') : (g.name || (g.system ? t('folderDefault') : ''))));
  // Group header the user clicked last: "New Note" goes there (cleared when a note, the calendar or a compare is opened)
  let selectedGroupId = null;
  const FOLDER_PLUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.2h7.5A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/><line x1="12" y1="10.6" x2="12" y2="16.2"/><line x1="9.2" y1="13.4" x2="14.8" y2="13.4"/></svg>';
  const OPEN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><line x1="20" y1="4" x2="11" y2="13"/><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4"/></svg>';

  async function bootstrap() {
    await global.BN_STORAGE.init();
    let webOAuthErr = null;
    if (isPureWebMode && global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.consumeWebOAuthHashCallback === 'function') {
      try {
        const oauthRes = await global.BN_GOOGLE_SYNC.consumeWebOAuthHashCallback();
        if (oauthRes && oauthRes.isPopup) return;
      } catch (err) {
        webOAuthErr = err;
      }
    }
    const state = global.BN_STORAGE.getState();
    // Every start opens on an empty canvas: no note, calendar or comparison is selected
    global.BN_STORAGE.clearSelection();

    global.BN_I18N.setLanguage(state.settings.language || 'en');
    global.BN_EDITOR.init({
      onChange: handleContentEdit,
      onMediaAdded: handlePhotosAdded,
      onMediaUpdated: handleMediaUpdated,
      onOpenReminder: openReminderModal,
      onCreateGrid: createOrFocusGrid,
      onOpenEmoji: (anchorRect, inserter) => openEmojiPickerPopover(anchorRect, inserter),
      onFilesDropped: (cap) => handleExternalDrop(cap, 'editor'),
      onRunCommand: (cmd) => runNoteCommand(cmd),
      onOpenWeather: (insert) => openWeatherSearch(insert),
      onWeatherChip: (lat, lon) => weatherChip(lat, lon),
      onChipAction: (chip) => handleInlineChip(chip),
      onSearchState: (q) => ({ loading: aiSearchPending.has(String(q || '').trim().toLowerCase()) }),
      onRenderTimelineInline: (host, lineIdx, rawText, lineHeightPx) => renderInlineTimelineCard(host, lineIdx, rawText, lineHeightPx),
      onRenderTodoInline: (host, lineIdx, rawText, lineHeightPx) => renderInlineTodoCard(host, lineIdx, rawText, lineHeightPx),
      onPlaceGridInline: (mask, lineIdx, lineHeightPx) => placeGridInline(mask, lineIdx, lineHeightPx),
      onRenderBlockInline: (host, lineIdx, rawText, lineHeightPx) => renderInlineBlockCard(host, lineIdx, rawText, lineHeightPx),
      onPhoneAction: (phone, name) => openPhoneActions(phone, name),
      onGeoAction: (lat, lng, label) => openGeoLocation(lat, lng, label),
      onRenderVoiceNoteInline: (host, lineIdx, rawText, lineHeightPx) => renderInlineVoiceNoteCard(host, lineIdx, rawText, lineHeightPx),
      onRenderDrawInline: (host, lineIdx, rawText, lineHeightPx) => renderInlineDrawCard(host, lineIdx, rawText, lineHeightPx),
      onOpenVoiceNote: (insert) => openVoiceNoteModal(insert),
      onOpenSchedule: (insert) => global.BN_SCHED.openEditor(-1, insert),
      onOpenDraw: (insert) => openDrawModal(insert),
      onRenderLinkCard: (mask, url, lineIdx, lh, raw) => renderLinkCard(mask, url, lineIdx, lh, raw),
      onOpenLink: (url) => openLinkExternal(url),
      onLinkMenu: (ev, info) => openLinkMenu(ev, info)
    });
    if (global.BN_RICH) {
      global.BN_RICH.init({
        onChange: (plain, html) => handleContentEdit(plain, html),
        onImages: (files) => handlePhotosAdded(files),
        canFormat: () => {
          const n = global.BN_STORAGE.getActiveNote();
          if (!n || n.protectEdit || global.BN_EDITOR.isCodeMode()) return false;
          if (isNoteLocked(n)) {
            if ($('noteLockGate')) return false;
            if (!NL() || (!NL().getPlain(n) && !NL().hasSession(n.id))) return false;
          }
          return true;
        },
        getPasteMode: () => global.BN_STORAGE.getState().settings.pasteFormatMode || 'ask',
        askPasteMode: askPasteFormatMode,
        insertPlain: (txt) => global.BN_EDITOR.insertTextAtCursor(txt),
        onMakePlain: makeActiveNotePlain
      });
    }

    bindCoreEvents();
    bindHostEvents();
    initDesktopResizeGrips();
    initSidebarResizer();
    if (global.BN_BRIDGE.isAndroid && global.ByteNotesAndroid && typeof global.ByteNotesAndroid.getSafeInsets === 'function') {
      try {
        const ins = JSON.parse(global.ByteNotesAndroid.getSafeInsets() || '{}');
        global.BN_SET_SAFE_INSETS(ins.top || 0, ins.bottom || 0, ins.left || 0, ins.right || 0);
      } catch (_) {}
    }
    if (!global.BN_BRIDGE.isDesktop && isPhoneLayout() && !launchedViaWidgetNote) {
      state.sidebarCollapsed = false;
    }
    initSidebarHoverPeek();
    initPullToRefresh();
    initMobileEdgeSwipe();
    initTouchSliders();
    initTapHaptics();
    initFocusVisibilitySync();
    initUpdateCheck();
    // Google Client ID fields: a pasted link ("https://….apps.googleusercontent.com") becomes the bare ID at once
    document.addEventListener('input', (e) => {
      const el = e.target;
      if (!el || (el.id !== 'obGoogleClientIdInput' && el.id !== 'syncClientIdInput')) return;
      const v = String(el.value || '');
      const clean = v.trim().replace(/^(?:https?:)?\/\//i, '').replace(/\/+$/, '');
      if (clean !== v) el.value = clean;
    }, true);
    // The note's provider pill switches from "GoogleDrive"/"Notion"… to the short "Sync" label 30 s after launch
    // (swapped in place, so a focused tag/search input is never re-rendered). The sidebar shows icons instead.
    setTimeout(() => {
      try {
        const pill = document.querySelector('#noteTagBar .origin-pill');
        const active = global.BN_STORAGE.getActiveNote();
        if (pill && active && pill.firstChild && pill.firstChild.nodeType === 3) pill.firstChild.nodeValue = originBadge(active).label;
      } catch (_) {}
    }, SERVICE_LABEL_SHORTEN_MS + 50);
    if (!(Number(state.sidebarWidth) > 96)) state.sidebarWidth = 248; // old compact-tabs width
    applySidebarWidth(state.sidebarWidth);
    applyAllAppearance();
    applyDesktopPreferences();
    await verifyPersistedLocalFilesOnStartup();
    renderSidebar();
    loadActiveNoteIntoEditor(false);
    await restoreAfterUpdateIfNeeded();
    const finishBoot = () => document.documentElement.classList.remove('bn-booting');
    requestAnimationFrame(() => requestAnimationFrame(finishBoot));
    setTimeout(finishBoot, 120);
    restartPeriodicSync();
    updateSyncStatusUI();
    setInterval(() => updateSyncStatusUI(), 30000);
    startReminderScheduler();
    if (global.BN_TYPE) global.BN_TYPE.init();
    if (global.BN_CALENDAR) global.BN_CALENDAR.init({
      openModal, closeModal,
      onRendered: (host) => { global.BN_SEARCH.highlightRoot('calendar', host, searchQuery, -1); updateSearchNav(); },
      popup: (title, msg, alarm) => { showMiniPopup(title, msg, 'info'); if (alarm) startAlarm(title, msg); },
      toast: (msg) => showMiniPopup(t('calendarSection'), msg, 'info'),
      openNote: (id) => handleSelectNote(id),
      confirm: (title, body, onYes) => openConfirmDialog({ title, body, buttons: [{ label: t('cancel') }, { label: t('ctxDelete'), variant: 'danger', onClick: onYes }] }),
      noteTitle: (id) => { const n = global.BN_STORAGE.getNoteById(id); return n && !n.deleted ? (n.title || t('untitled')) : ''; },
      onChanged: () => { renderSidebar(); renderRemindersBar(); scheduleEditSync(); }
    });

    global.BN_SCHED.init({
      openModal, closeModal, plainView, editBlocked,
      toast: (title, msg) => showMiniPopup(title, msg, 'info'),
      isShared: isSharedOrigin,
      writeLine: (idx, line) => { markCardRefit(idx); updateTimelineLineInActiveNote(idx, line); }
    }).catch(() => {});
    if ($('btnPopout') && isPureWebMode) $('btnPopout').style.display = 'inline-flex';
    if (isPureWebMode) consumeJoinHash(!state.onboarded);
    // built-in "Sign in with Google" (only the client ID; known before the user reaches the sign-in screen)
    try { global.BN_GOOGLE_SYNC.loadBuiltinClientId().catch(() => {}); } catch (_) {}
    if (!state.onboarded) openOnboardingModal('choose');
    global.BN_BRIDGE.notifyWebReady();
    if (global.BN_WIDGETS) {
      global.BN_WIDGETS.init({
        t,
        resolveTheme,
        openNote: (id) => {
          launchedViaWidgetNote = true;
          if (global.BN_STORAGE.getNoteById(id)) handleSelectNote(id);
        },
        openPicker: openWidgetNotePicker,
        editNote: applyWidgetEdit,
        onInlineAssetChanged: (noteId) => {
          const active = global.BN_STORAGE.getActiveNote();
          if (active && active.id === noteId && global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) {
            global.BN_EDITOR.refreshCommandButtons();
          }
          scheduleEditSync();
        },
        renameNote: applyWidgetRename,
        // Every "/" command popup triggered from a desktop widget opens the exact same app modal,
        // then syncs back to the widget and closes/returns focus to the widget automatically.
        commandPopup: async (p) => {
          if (!p || !p.noteId || !global.BN_STORAGE.getNoteById(p.noteId)) {
            global.BN_BRIDGE.widgetPopupClosed().catch(() => {});
            return;
          }
          widgetPopupPending = true;
          try {
            await handleSelectNote(p.noteId);
            const kind = String(p.kind || '');
            const lineIdx = typeof p.lineIdx === 'number' ? p.lineIdx : -1;
            const extra = String(p.extra || '');
            if (kind === 'todo' && lineIdx >= 0) openTodoEditModal(lineIdx);
            else if (kind === 'timeline' && lineIdx >= 0) openTimelineEditModal(lineIdx);
            else if (kind === 'block' && lineIdx >= 0) openBlockEditModal(lineIdx);
            else if (kind === 'poll' && lineIdx >= 0) openPollModal(lineIdx);
            else if (kind === 'sched' && lineIdx >= 0) global.BN_SCHED.openEditor(lineIdx);
            else if (kind === 'schedule') global.BN_SCHED.openEditor(-1, (txt) => insertCardLineInActiveNote(txt, lineIdx));
            else if (kind === 'weather') openWeatherSearch((txt) => insertCardLineInActiveNote(txt + '\n\n', lineIdx));
            else if (kind === 'remind') openReminderModal(p.noteId);
            else if (kind === 'voicenote') openVoiceNoteModal((txt) => insertCardLineInActiveNote(txt, lineIdx));
            else if (kind === 'draw') {
              if (extra) openDrawModal(null, lineIdx >= 0 ? lineIdx : undefined, extra);
              else openDrawModal((txt) => insertCardLineInActiveNote(txt, lineIdx));
            } else if (kind === 'cmd' && extra) {
              try {
                const parsed = JSON.parse(extra);
                if (parsed && parsed.kind && parsed.command) runNoteCommand(parsed, !!parsed.mode);
              } catch (_) {}
            }
          } catch (_) {}
          if (!$('confirmModal') || !$('confirmModal').classList.contains('open')) {
            scheduleFinishWidgetPopup();
          }
        },
        searchNote: async (id, query) => {
          const n = global.BN_STORAGE.getNoteById(id);
          if (!n || !query) return;
          await handleSelectNote(id);
          const v = String(($('noteContentInput') || {}).value || '');
          const re = /^[ \t]*\/(?:search|ara)[ \t]+(.+?)[ \t]*$/gim;
          let end = v.length, m;
          while ((m = re.exec(v))) if (m[1].trim().toLowerCase() === query.trim().toLowerCase()) end = m.index + m[0].length;
          runAiSearch(query, end);
        },
        unlockForWidget: unlockNoteForWidget,
        getLockExpiresAtMs: (nid) => { const r = lockAutoRelockTimers.get(nid); return r ? r.expiresAt : 0; },
        isNoteRelocking: (nid) => lockRelockingIds.has(nid),
        relockWidget: (wid) => {
          const ws = widgetUnlockSessions.get(String(wid));
          widgetUnlockSessions.delete(String(wid));
          if (ws && ws.noteId && NL() && NL().hasSession(ws.noteId)) {
            playPixelBlurRelockAnimation(ws.noteId);
          }
        },
        onWidgetsSynced: (ids) => {
          if (!Array.isArray(ids) || !NL()) return;
          ids.forEach((id) => {
            const n = global.BN_STORAGE.getNoteById(id);
            if (n && !n.deleted && isNoteLocked(n) && NL().hasSession(id)) {
              syncUnlockedNoteToWidgets(id);
            }
          });
        },
        // Widget menu "New Note": a new empty note, opened in the app and shown by that widget
        newNote: () => {
          createAndOpenNewNote();
          return global.BN_STORAGE.getState().activeNoteId || '';
        }
      });
    }
    if (state.mode === 'sync' && state.google) {
      if (state.google.accessToken) {
        runFullSync(false, { force: true });
      } else if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.canSilentRefresh === 'function' && global.BN_GOOGLE_SYNC.canSilentRefresh()) {
        global.BN_GOOGLE_SYNC.refreshAccessToken().then((ok) => {
          if (ok) {
            bgSyncAuthPaused = false;
            updateSyncStatusUI();
            restartPeriodicSync();
            runFullSync(false, { force: true });
          }
        });
      }
    }
    if (webOAuthErr) {
      showMiniPopup(t('syncFailedTitle'), webOAuthErr.message || String(webOAuthErr), 'error');
    }
  }

  // ------------------------------------------------------------------------
  // Core UI Events
  // ------------------------------------------------------------------------
  function bindCoreEvents() {
    $('btnWinClose').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('close'); else toggleSidebar(); });
    $('btnWinMax').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('maximize'); else toggleSidebar(); });
    $('btnWinMin').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('minimize'); });

    $('sidebarDragArea').addEventListener('mousedown', (e) => { if (!e.target.closest('button') && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('drag'); });
    $('canvasTopbar').addEventListener('mousedown', (e) => { if (!e.target.closest('button') && !e.target.closest('.editor-search-bar') && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('drag'); });

    // Previous / next follow the order of the notes in the sidebar
    $('btnNavBack').addEventListener('click', () => goToAdjacentNote(-1));
    $('btnNavForward').addEventListener('click', () => goToAdjacentNote(1));
    $('btnSyncNow').addEventListener('click', () => {
      const st = global.BN_STORAGE.getState();
      const hasPlugin = Object.values(st.plugins || {}).some((p) => p && p.enabled && (p.token || p.folderPath));
      if (!st.google.accessToken && !hasPlugin) {
        showMiniPopup(t('appName'), t('syncSignInRequired'), 'info');
        return;
      }
      runFullSync(true);
    });
    if ($('btnPopout')) {
      $('btnPopout').addEventListener('click', () => {
        const pop = window.open(window.location.href, 'ByteNotesPopout', 'popup=yes,width=980,height=680,menubar=no,toolbar=no,location=no,status=no');
        if (!pop) showMiniPopup(t('appName'), t('popoutBlockedMsg'), 'error');
      });
    }
    $('btnSettings').addEventListener('click', () => openSettingsModal('appearance'));
    $('btnSidebarView').addEventListener('click', toggleSidebarView);
    if ($('btnSidebarAtlas')) $('btnSidebarAtlas').addEventListener('click', openSecondBrainAtlas);
    $('zenRevealBtn').addEventListener('click', toggleSidebar);
    $('btnToggleSidebar').addEventListener('click', toggleSidebar);
    if ($('btnSidebarCloseMobile')) $('btnSidebarCloseMobile').addEventListener('click', toggleSidebar);
    if ($('mobileSidebarScrim')) $('mobileSidebarScrim').addEventListener('click', () => {
      if (!global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
    });
    if ($('btnMobileActionsToggle')) {
      $('btnMobileActionsToggle').addEventListener('click', (ev) => {
        ev.stopPropagation();
        setMobileActionsOpen(!$('canvasTopbar').classList.contains('mobile-actions-open'));
      });
      // Any tap inside the opened bar restarts the 5 s auto-close countdown
      const actsEl = $('canvasActionButtons');
      if (actsEl) actsEl.addEventListener('pointerdown', () => { if ($('canvasTopbar').classList.contains('mobile-actions-open')) scheduleMobileActionsAutoClose(); });
    }
    initTopbarCompaction();

    // Canvas Topbar Note Actions
    $('btnNoteFolder').addEventListener('click', openGroupPickerDialog);
    $('btnNotePin').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote();
      if (!n) {
        if (!global.BN_STORAGE.isBlankCanvas()) return;
        const draft = global.BN_STORAGE.getBlankDraftStyle();
        global.BN_STORAGE.updateBlankDraftStyle({ pinned: !draft.pinned });
        updateCanvasChips();
        return;
      }
      global.BN_STORAGE.updateNote(n.id, { pinned: !n.pinned });
      renderSidebar(); updateCanvasChips(); scheduleEditSync();
    });
    $('btnNoteStyle').addEventListener('click', (ev) => { ev.stopPropagation(); toggleNoteStylePopover(); });
    if ($('btnInsertEmoji')) {
      $('btnInsertEmoji').addEventListener('click', (ev) => {
        ev.stopPropagation();
        toggleEmojiPickerPopover($('btnInsertEmoji').getBoundingClientRect());
      });
    }
    $('btnInsertPhoto').addEventListener('click', () => $('photoFileInput').click());
    if ($('btnInsertVoice')) $('btnInsertVoice').addEventListener('click', () => openVoiceNoteModal((txt) => insertCardLineInActiveNote(txt)));
    if ($('btnInsertDraw')) $('btnInsertDraw').addEventListener('click', () => openDrawModal((txt) => insertCardLineInActiveNote(txt)));
    // APK: camera / gallery / location / contact / document menu; elsewhere the file picker
    if ($('btnAttachFile')) $('btnAttachFile').addEventListener('click', () => { if (global.BN_BRIDGE.isAndroid) openAttachSourceMenu(); else $('attachmentFileInput').click(); });
    if ($('btnNoteGrid')) $('btnNoteGrid').addEventListener('click', () => createOrFocusGrid());
    $('btnNoteArchive').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      const updated = global.BN_STORAGE.toggleArchiveNote(n.id);
      renderSidebar(); loadActiveNoteIntoEditor(true);
      showMiniPopup(t('appName'), updated && updated.archived ? t('noteArchived') : t('noteUnarchived'), 'info');
      scheduleEditSync();
    });
    $('btnNoteIo').addEventListener('click', (ev) => { ev.stopPropagation(); toggleNoteIoMenu(); });
    $('btnNoteDelete').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote();
      if (!n) {
        if (global.BN_STORAGE.isBlankCanvas()) resetBlankCanvasDraft();
        return;
      }
      trashNoteByUser(n);
    });
    // A tap/click in the empty space below the note text puts the caret at the end of the note
    // (not at the top, where the browser leaves it when nothing under the finger can take focus)
    let editorScrollDown = null;
    $('editorScroll').addEventListener('pointerdown', (e) => {
      editorScrollDown = { x: e.clientX, y: e.clientY, target: e.target };
    });
    $('editorScroll').addEventListener('click', (e) => {
      const down = editorScrollDown;
      editorScrollDown = null;
      const tg = e.target;
      const isEmptyCanvasTarget = (el) => !!(el && (el.id === 'editorScroll' || el.id === 'editorBodyWrap' || el.id === 'editorStage' || (el.classList && el.classList.contains('editor-column'))));
      if (!isEmptyCanvasTarget(tg)) return;
      if (down && (!isEmptyCanvasTarget(down.target) || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6)) return;
      if (document.body.classList.contains('note-edit-protected') || $('editorScroll').classList.contains('note-locked')) return;
      if (!global.BN_STORAGE.getActiveNote()) return;
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed) return;
      const rich = global.BN_RICH && global.BN_RICH.isActive() ? global.BN_RICH.element : null;
      const ta = $('noteContentInput');
      if (!rich && ta && ta.selectionStart !== ta.selectionEnd) return;
      const box = (rich || ta).getBoundingClientRect();
      if (e.clientY < box.bottom) return; // only empty space below the note text, never left/right margins
      if (rich) { global.BN_RICH.focusEnd(); return; }
      const L = ta.value.length;
      ta.focus({ preventScroll: true }); ta.setSelectionRange(L, L);
      if (global.BN_EDITOR.keepCaretClearOfFooter) requestAnimationFrame(global.BN_EDITOR.keepCaretClearOfFooter);
    });
    // Edit-protected note: typing, pasting and dropping into the note do nothing (with a short hint)
    const inProtectedEditor = (e) => document.body.classList.contains('note-edit-protected') &&
      !!(e.target && e.target.closest && e.target.closest('#editorScroll')) &&
      !(e.target.closest('.note-tag-bar')) &&
      !(e.target.closest('#noteLockGate'));
    ['paste', 'drop', 'cut', 'beforeinput'].forEach((type) => document.addEventListener(type, (e) => {
      if (!inProtectedEditor(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      hintEditProtected();
    }, true));
    document.addEventListener('keydown', (e) => {
      const tg = e.target;
      if (tg && (tg.id === 'noteContentInput' || tg.id === 'noteTitleInput' || (tg.closest && tg.closest('#richEditor')))) {
        const actN = global.BN_STORAGE.getActiveNote();
        if (actN && isNoteLocked(actN) && NL() && NL().hasSession(actN.id) && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete')) {
          markLockNoteTyping(actN.id);
        }
      }
      if (!inProtectedEditor(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!(tg.id === 'noteContentInput' || tg.id === 'noteTitleInput' || (tg.closest && tg.closest('#richEditor')))) return;
      if (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') hintEditProtected();
    }, true);

    $('noteTitleInput').addEventListener('input', (e) => {
      lastUserTypeAt = Date.now();
      const actLock = global.BN_STORAGE.getActiveNote();
      if (actLock && isNoteLocked(actLock)) markLockNoteTyping(actLock.id);
      if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.markLocalDirty === 'function') global.BN_GOOGLE_SYNC.markLocalDirty();
      let n = editorTargetNote(null);
      if (!n) {
        if (editorSwitchTimer) return;
        if (!e.target.value) return;
        n = materializeBlankNote({ title: e.target.value, content: '' });
        scheduleEditSync();
        return;
      }
      if (e.target.value === (n.title || '')) return;
      if (editBlocked(n)) { e.target.value = n.title || ''; return; }
      global.BN_STORAGE.updateNote(n.id, { title: e.target.value });
      renderSidebar(); updateCanvasChips(); updateCanvasDates(); scheduleEditSync();
    });

    // Search
    const searchInput = $('sidebarSearchInput'), clearBtn = $('btnSearchClear');
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.classList.toggle('visible', !!searchQuery.trim());
      renderSidebar(); global.BN_EDITOR.setSearchHighlight(searchQuery); refreshViewSearchHighlights();
    });
    // ‹ › step through the search results; Enter / Shift+Enter in the box do the same
    const keepFocus = (e) => e.preventDefault(); // mouse: keep the caret in the search box
    ['btnSearchPrev', 'btnSearchNext'].forEach((id, n) => {
      const b = $(id); if (!b) return;
      b.addEventListener('mousedown', keepFocus);
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); stepSearch(n === 0 ? -1 : 1); });
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || !searchQuery.trim()) return;
      e.preventDefault();
      stepSearch(e.shiftKey ? -1 : 1);
    });
    // Format label (bottom right): click "UTF-8" to pick the text encoding the file is saved in
    const teleEl = $('canvasTelemetry');
    // Touching the label must not take the focus from the note: on phones that closed the keyboard and the
    // menu stayed where the label had been
    // (mouse: mousedown is cancelled; touch: the menu opens on pointerup and the follow-up mouse/click events are
    // cancelled, so neither takes the focus from the note — cancelling touchstart would drop the tap entirely)
    let encOpenedAt = 0;
    const onEnc = (ev) => ev.target && ev.target.closest && ev.target.closest('.tele-enc');
    if (teleEl) {
      teleEl.addEventListener('mousedown', (ev) => { if (onEnc(ev)) ev.preventDefault(); });
      teleEl.addEventListener('pointerup', (ev) => {
        if (!onEnc(ev) || ev.pointerType === 'mouse') return;
        ev.preventDefault();
        encOpenedAt = Date.now();
        openEncodingMenu(ev);
      });
      teleEl.addEventListener('click', (ev) => {
        if (!onEnc(ev)) return;
        ev.preventDefault(); ev.stopPropagation();
        if (Date.now() - encOpenedAt < 700) return; // already opened by the tap
        openEncodingMenu(ev);
      });
    }
    clearBtn.addEventListener('click', () => {
      searchInput.value = ''; searchQuery = ''; clearBtn.classList.remove('visible');
      renderSidebar(); global.BN_EDITOR.setSearchHighlight(''); refreshViewSearchHighlights();
    });

    // Multi-file service importer
    const finishOnboardingLocal = () => {
      const st = global.BN_STORAGE.getState();
      st.mode = 'local';
      st.onboarded = true;
      global.BN_STORAGE.persist(true);
      updateSyncStatusUI();
      closeModal('onboardingModal');
    };
    $('importFileInput').addEventListener('change', async (e) => {
      const files = e.target.files;
      const fromObLocal = pendingOnboardingLocalImport;
      pendingOnboardingLocalImport = false;
      if (!files || !files.length) {
        if (fromObLocal) finishOnboardingLocal();
        return;
      }
      try {
      const parsed = await global.BN_PARSERS.parseFiles(files, pendingImportService);
      const state = global.BN_STORAGE.getState();
      const existingGroupMap = new Map((state.groups || []).filter((g) => g && g.id).map((g) => [g.id, g]));
      const existingIds = new Set((state.notes || []).filter((n) => n && n.id).map((n) => n.id));
      const existingBodies = new Set((state.notes || []).filter((n) => n && !n.deleted).map((n) => String(n.title || '') + '\0' + String(n.content || '')));
      const existingCompareIds = new Set((state.compareJobs || []).filter((j) => j && j.id).map((j) => j.id));
      const noteTombstones = (state.deletedNoteTombstones && typeof state.deletedNoteTombstones === 'object') ? state.deletedNoteTombstones : {};
      let count = 0;
      let calendarRestored = false;
      let settingsRestored = false;
      let backupSettingsTs = '';
      let comparesRestored = false;
      parsed.forEach((item) => {
        if (item._bytenotesBackup && Array.isArray(item._backupGroups)) {
          item._backupGroups.forEach((g) => {
            if (!g || !g.id) return;
            const prevG = existingGroupMap.get(g.id);
            if (prevG) {
              if (g.name && !prevG.name) prevG.name = String(g.name);
              if (g.icon && !prevG.icon) prevG.icon = String(g.icon);
              if (g.color && !prevG.color) prevG.color = String(g.color);
              prevG._fromBackup = true;
              if (item._backupExportedAt && !prevG._backupExportedAt) prevG._backupExportedAt = item._backupExportedAt;
              return;
            }
            const nextG = {
              id: String(g.id),
              name: String(g.name || ''),
              parentId: g.parentId || null,
              order: Number(g.order) || state.groups.length,
              icon: String(g.icon || ''),
              color: String(g.color || ''),
              collapsed: false,
              updatedAt: typeof g.updatedAt === 'string' ? g.updatedAt : '',
              _fromBackup: true,
              _backupExportedAt: item._backupExportedAt || ''
            };
            existingGroupMap.set(nextG.id, nextG);
            state.groups.push(nextG);
          });
        }
        if (item._bytenotesBackup && (item._calendarContent || (Array.isArray(item._calendarReminders) && item._calendarReminders.length))) {
          const S = global.BN_STORAGE;
          const calRaw = item._calendarContent || (S.serializeCalendar ? S.serializeCalendar(item._calendarReminders) : '');
          if (calRaw && S.getCalendarNote && S.mergeCalendarContent) {
            const calNote = S.getCalendarNote(true);
            const mergedCal = S.mergeCalendarContent(calNote.content || '', calRaw);
            S.updateNote(calNote.id, { content: mergedCal, dirty: false }, { ignoreProtect: true });
            calendarRestored = true;
          }
        }
        if (item._bytenotesBackup && Array.isArray(item._backupCompareJobs)) {
          if (!Array.isArray(state.compareJobs)) state.compareJobs = [];
          item._backupCompareJobs.forEach((j) => {
            if (!j || !j.id || j.kind !== 'notes' || existingCompareIds.has(j.id)) return;
            existingCompareIds.add(j.id);
            const copy = JSON.parse(JSON.stringify(j));
            copy._fromBackup = true;
            state.compareJobs.push(copy);
            comparesRestored = true;
          });
        }
        if (item._bytenotesBackup && item._backupSettings && typeof item._backupSettings === 'object') {
          const bs = item._backupSettings;
          const cur = state.settings || (state.settings = {});
          ['language', 'theme', 'animationIntensity', 'showLineNumbers', 'showLineRules', 'lineRuleStyle', 'lineRuleOpacity',
            'wordWrap', 'pasteFormatMode', 'syncAfterEdit', 'syncDebounceSec', 'syncIntervalMin', 'androidBgSyncHours',
            'syncErrorPopupSec', 'scrollMemoryMin', 'cmdOpacity', 'typewriter', 'typeSound', 'typeSoundVolume', 'lampColor'].forEach((k) => {
            if (bs[k] !== undefined) cur[k] = bs[k];
          });
          if (typeof bs.versionsClearedAt === 'string' && (Date.parse(bs.versionsClearedAt) || 0) > (Date.parse(cur.versionsClearedAt || 0) || 0)) {
            cur.versionsClearedAt = bs.versionsClearedAt;
          }
          if (bs.email && typeof bs.email === 'object') cur.email = Object.assign({}, cur.email || {}, bs.email);
          if (bs.widget && typeof bs.widget === 'object') cur.widget = Object.assign({}, cur.widget || {}, bs.widget);
          if (bs.globalStyle && typeof bs.globalStyle === 'object') {
            const gs = Object.assign({}, cur.globalStyle || {}, bs.globalStyle);
            if (gs.customBgDataUrl) gs.customBgDriveId = '';
            cur.globalStyle = gs;
          }
          backupSettingsTs = bs.updatedAt || item._backupExportedAt || '';
          settingsRestored = true;
        }
        if (item._calendarOnly) return;
        const bodyKey = String(item.title || '') + '\0' + String(item.content || '');
        if (item._bytenotesBackup && ((item.origId && (existingIds.has(item.origId) || (noteTombstones[item.origId] && (Date.parse(noteTombstones[item.origId]) || 0) >= (Date.parse(item.updatedAt || 0) || 0)))) || existingBodies.has(bodyKey))) {
          return;
        }
        const tagList = item._bytenotesBackup
          ? (Array.isArray(item.tags) ? item.tags.filter((x) => !/^(local|shared)$/i.test(String(x))) : [])
          : (Array.isArray(item.tags) && item.tags.length ? item.tags.slice() : [item.tag || item.folder || 'Imported']);
        const created = global.BN_STORAGE.createNote({
          id: (item._bytenotesBackup && item.origId && !existingIds.has(item.origId)) ? item.origId : undefined,
          title: item.title,
          content: item.content,
          folder: item.folder || (item._bytenotesBackup ? 'Personal' : 'Imported'),
          groupId: (item._bytenotesBackup && item.groupId && existingGroupMap.has(item.groupId)) ? item.groupId : undefined,
          order: item._bytenotesBackup && typeof item.order === 'number' ? item.order : undefined,
          bgStyle: item._bytenotesBackup ? item.bgStyle : undefined,
          customBgDataUrl: item._bytenotesBackup ? item.customBgDataUrl : undefined,
          customBgDriveId: item._bytenotesBackup ? item.customBgDriveId : undefined,
          customBgMime: item._bytenotesBackup ? item.customBgMime : undefined,
          customBgOpacity: item._bytenotesBackup ? item.customBgOpacity : undefined,
          fontFamily: item._bytenotesBackup ? item.fontFamily : undefined,
          fontColor: item._bytenotesBackup ? item.fontColor : undefined,
          fontSize: item._bytenotesBackup ? item.fontSize : undefined,
          lineRuleStyle: item._bytenotesBackup ? item.lineRuleStyle : undefined,
          showLineNumbers: item._bytenotesBackup ? item.showLineNumbers : undefined,
          wordWrap: item._bytenotesBackup ? item.wordWrap : undefined,
          cmdOpacity: item._bytenotesBackup ? item.cmdOpacity : undefined,
          typewriter: item._bytenotesBackup ? item.typewriter : undefined,
          typeSound: item._bytenotesBackup ? item.typeSound : undefined,
          lampColor: item._bytenotesBackup ? item.lampColor : undefined,
          pinned: item._bytenotesBackup ? !!item.pinned : false,
          archived: item._bytenotesBackup ? !!item.archived : false,
          icon: item._bytenotesBackup ? item.icon : '',
          color: item._bytenotesBackup ? item.color : '',
          encoding: item._bytenotesBackup ? item.encoding : '',
          fileExt: item._bytenotesBackup ? item.fileExt : '',
          sourceProvider: item._bytenotesBackup ? item.sourceProvider : '',
          sourceExternalId: item._bytenotesBackup ? item.sourceExternalId : '',
          sourcePath: item._bytenotesBackup ? item.sourcePath : '',
          isLocalOnly: item._bytenotesBackup ? !!item.isLocalOnly : undefined,
          tags: tagList,
          media: item._bytenotesBackup && Array.isArray(item.media) ? item.media : undefined,
          attachments: item._bytenotesBackup && Array.isArray(item.attachments) ? item.attachments : undefined,
          reminders: Array.isArray(item.reminders) ? item.reminders.slice() : undefined,
          grid: item._bytenotesBackup && item.grid ? item.grid : undefined,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          select: count === 0
        });
        if (created) {
          existingIds.add(created.id);
          existingBodies.add(bodyKey);
        }
        if (item._bytenotesBackup && created) {
          created._fromBackup = true;
          if (item._backupExportedAt) created._backupExportedAt = item._backupExportedAt;
          if (item.orderAt) created.orderAt = item.orderAt;
          if (item.protectDelete) created.protectDelete = true;
          if (item.protectEdit) created.protectEdit = true;
          if (item.compareMirror) created.compareMirror = true;
          if (item.customBgSheetKey) created.customBgSheetKey = item.customBgSheetKey;
          if (Array.isArray(item.versions) && item.versions.length) created.versions = item.versions;
          if (item.richHtml) { created.richHtml = item.richHtml; created.richFor = item.richFor || ''; }
        }
        count++;
      });
      if (settingsRestored) {
        if (state.settings) state.settings.updatedAt = backupSettingsTs || '';
        if (global.BN_STORAGE && typeof global.BN_STORAGE.notifyCloudDirty === 'function') global.BN_STORAGE.notifyCloudDirty();
        if (state.settings && state.settings.language) global.BN_I18N.setLanguage(state.settings.language);
        applyAllAppearance();
        restartPeriodicSync();
      }
      global.BN_STORAGE.persist(true);
      if (fromObLocal) finishOnboardingLocal();
      renderSidebar();
      loadActiveNoteIntoEditor(true);
      if (calendarRestored && typeof syncAndroidReminders === 'function') syncAndroidReminders();
      if (count > 0 || calendarRestored || settingsRestored || comparesRestored) scheduleEditSync();
      showMiniPopup(t('appName'), t('obImportedCount', { count }), 'info');
      const statusEl = document.getElementById('obImportStatus'); if (statusEl) statusEl.textContent = t('obImportedCount', { count });
      } catch (err) {
        showMiniPopup(t('appName'), (err && err.message) || String(err), 'error');
        if (fromObLocal) finishOnboardingLocal();
      } finally {
        e.target.value = '';
      }
    });
    $('importFileInput').addEventListener('cancel', () => {
      if (!pendingOnboardingLocalImport) return;
      pendingOnboardingLocalImport = false;
      finishOnboardingLocal();
    });

    // Single-note file import (supports plain text, scripts, Word & Excel)
    $('singleNoteImportInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      if (editBlocked(n)) return;
      const ext = getFileExtLower(file.name);
      if (OFFICE_EXTS.includes(ext)) {
        const buf = await file.arrayBuffer();
        await openOfficeBufferAsNote(file.name, buf, '', true);
      } else {
        const text = await file.text();
        const baseTitle = file.name.replace(/\.[^.]+$/, '');
        global.BN_STORAGE.updateNote(n.id, { title: baseTitle || n.title, content: text });
        renderSidebar(); loadActiveNoteIntoEditor(false);
        showMiniPopup(t('appName'), t('ioImportedToast'), 'info');
        scheduleEditSync();
      }
      e.target.value = '';
    });

    // Dedicated Word / Excel open picker
    if ($('officeFileInput')) {
      $('officeFileInput').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0]; if (!file) return;
        const buf = await file.arrayBuffer();
        await openOfficeBufferAsNote(file.name, buf, '', false);
        e.target.value = '';
      });
    }

    // Custom Background image upload
    if ($('customBgFileInput')) {
      $('customBgFileInput').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0]; if (!file) return;
        e.target.value = '';
        const hasExt = /\.[a-z0-9]{1,8}$/i.test(String(file.name || '').trim());
        const ft = String(file.type || '').toLowerCase();
        // Android content:// URIs often omit both extension and MIME type; let the decoder inspect them
        if (hasExt && ft && ft !== 'application/octet-stream' && global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile && !global.BN_BACKGROUNDS.isSupportedImageFile(file)) {
          showMiniPopup(t('appName'), 'Unsupported image format.', 'error');
          return;
        }
        try {
          const maxDim = (global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) || document.body.classList.contains('compact-ui') ? 1280 : 1600;
          const dataUrl = await global.BN_BACKGROUNDS.compressImageFile(file, maxDim, 0.82, true);
          const mimeM = /^data:([^;]+);base64,/.exec(dataUrl);
          const bgMime = mimeM ? mimeM[1] : 'image/jpeg';
          const state = global.BN_STORAGE.getState();
          if (customBgTargetScope === 'note') {
            const target = (customBgTargetNoteId && customBgTargetNoteId !== '__blank__' && global.BN_STORAGE.getNoteById(customBgTargetNoteId)) || global.BN_STORAGE.getActiveNote();
            if (target) {
              if (target.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(target.customBgDriveId);
              global.BN_STORAGE.updateNote(target.id, { bgStyle: 'custom', customBgDataUrl: dataUrl, customBgDriveId: '', customBgMime: bgMime }, { forceChange: true });
              scheduleEditSync();
            } else if (global.BN_STORAGE.isBlankCanvas()) {
              global.BN_STORAGE.updateBlankDraftStyle({ bgStyle: 'custom', customBgDataUrl: dataUrl, customBgMime: bgMime });
            }
          } else {
            if (state.settings.globalStyle.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(state.settings.globalStyle.customBgDriveId);
            state.settings.globalStyle.customBgDataUrl = dataUrl;
            state.settings.globalStyle.customBgDriveId = '';
            state.settings.globalStyle.customBgMime = bgMime;
            state.settings.globalStyle.bgStyle = 'custom';
            state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty();
            scheduleEditSync();
          }
          global.BN_STORAGE.persist();
          applyCanvasStyle();
          if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(true);
          if ($('noteStylePopover') && $('noteStylePopover').classList.contains('open')) renderNoteStylePopover();
          if ($('noteBgPickerPopover') && $('noteBgPickerPopover').classList.contains('open')) renderNoteBgPickerPopover();
          if ($('settingsModal') && $('settingsModal').classList.contains('open') && settingsTab === 'appearance' && $('settingsTabBody')) {
            renderSettingsAppearance($('settingsTabBody'));
          }
        } catch (err) {
          showMiniPopup(t('appName'), err.message || String(err), 'error');
        }
      });
    }

    // Photo picker & General Attachment picker
    $('photoFileInput').addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) handlePhotosAdded(Array.from(e.target.files));
      e.target.value = '';
    });
    if ($('attachmentFileInput')) {
      $('attachmentFileInput').addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length) handleAttachmentsAdded(Array.from(e.target.files));
        e.target.value = '';
      });
    }
    ['attachCameraInput', 'attachGalleryInput'].forEach((id) => {
      if ($(id)) $(id).addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length) addCapturedFiles(Array.from(e.target.files));
        e.target.value = '';
      });
    });

    // Close context menu / note IO menu / popovers / mobile topbar actions on outside click
    document.addEventListener('focusin', (ev) => {
      const el = ev.target;
      if (el && (el.id === 'noteContentInput' || el.id === 'noteTitleInput' || el.id === 'richEditor' || (el.classList && el.classList.contains('bn-grid-cell-input')))) {
        lastFocusedNoteInput = el;
      }
    });
    // Formatted notes lose their cursor when the emoji search box takes focus: remember it
    document.addEventListener('selectionchange', () => {
      const rich = $('richEditor'); if (!rich) return;
      const sel = document.getSelection();
      if (sel && sel.rangeCount && rich.contains(sel.anchorNode)) lastRichRange = sel.getRangeAt(0).cloneRange();
    });
    document.addEventListener('click', (ev) => {
      closeContextMenu(); closeNoteIoMenu();
      if (!ev.target.closest('#noteStylePopover') && !ev.target.closest('#btnNoteStyle')) closeNoteStylePopover();
      if (!ev.target.closest('#noteBgPickerPopover') && !ev.target.closest('#contextMenu')) closeNoteBgPickerPopover();
      if (!ev.target.closest('#iconPickerPopover') && !ev.target.closest('#contextMenu')) closeIconPickerPopover();
      // The click that picked "/emoji" in the slash menu must not close the picker it just opened
      if (!ev.target.closest('#emojiPickerPopover') && !ev.target.closest('#btnInsertEmoji') && Date.now() - emojiOpenedAt > 400) closeEmojiPickerPopover();
      const tb = $('canvasTopbar');
      if (tb && tb.classList.contains('mobile-actions-open') && !ev.target.closest('#canvasTopbar')) {
        setMobileActionsOpen(false);
      }
    });
    $('btnSyncPopupClose').addEventListener('click', hideMiniPopup);
    // Mouse only: a tap on a phone must not hold the popup
    $('syncPopup').addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') holdMiniPopup(true); });
    $('syncPopup').addEventListener('pointerleave', () => holdMiniPopup(false));

    // Web / GitHub Pages Cookie & Data-Loss Warning Banner actions
    if ($('btnWebCookieSignIn')) {
      $('btnWebCookieSignIn').addEventListener('click', () => openSettingsModal('sync'));
    }
    if ($('btnWebCookieDismiss')) {
      $('btnWebCookieDismiss').addEventListener('click', () => {
        webBannerDismissed = true;
        try { localStorage.setItem(WEB_COOKIE_DISMISSED_KEY, '1'); } catch (_) {}
        updateWebCookieBanner();
      });
    }

    // Backdrop clicks close modals
    ['settingsModal', 'pluginsModal', 'confirmModal'].forEach((mid) => {
      // only a press that also STARTED on the backdrop closes it (a text selection dragged out must not)
      let downOnBackdrop = false;
      $(mid).addEventListener('pointerdown', (ev) => { downOnBackdrop = ev.target === $(mid); });
      $(mid).addEventListener('click', (ev) => {
        if (ev.target !== $(mid) || !downOnBackdrop) return;
        downOnBackdrop = false;
        // Invite / share dialogs only close with their own buttons (a stray click next to them lost the invite)
        if (mid === 'confirmModal' && $(mid).querySelector('#joinCodeInput, #shareEmailInput')) return;
        if (mid === 'settingsModal') recordingHotkey = false;
        closeModal(mid);
      });
    });

    window.addEventListener('keydown', handleGlobalKeyDown);
    // Note shortcuts (Alt+N, Alt+Del, Alt+arrows, and mouse button bindings): capture phase, before the editor sees them
    window.addEventListener('keydown', handleNoteShortcuts, true);
    window.addEventListener('mousedown', handleNoteMouseShortcuts, true);
    window.addEventListener('auxclick', handleNoteMouseSuppress, true);
    window.addEventListener('contextmenu', handleNoteMouseSuppress, true);
    document.addEventListener('pointerdown', (e) => {
      const el = e.target && e.target.closest ? e.target : null;
      if (!el) return;
      if (el.closest('#sidebar')) noteShortcutScope = true;
      else if (el.closest('#canvasPane')) noteShortcutScope = false;
    }, true);
    bindExternalDropAndPaste();
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (isSystemTheme()) { applyTheme(); applyCanvasStyle(); renderSidebar(); }
      });
    }
  }

  const pendingExitTasks = new Set(); // widget edits of locked notes that are still being encrypted
  function bindHostEvents() {
    global.BN_BRIDGE.onHostEvent('trayNewNote', () => createAndOpenNewNote());
    global.BN_BRIDGE.onHostEvent('unsupportedDrop', (p) => { showUnsupportedDropPopup(p && p.name ? [p.name] : []); });
    global.BN_BRIDGE.onHostEvent('zoomChanged', (p) => { if (p && typeof p.percent === 'number') showZoomHud(p.percent); });
    global.BN_BRIDGE.onHostEvent('traySyncNow', () => runFullSync(true));
    global.BN_BRIDGE.onHostEvent('trayOpenSettings', () => openSettingsModal('appearance'));
    global.BN_BRIDGE.onHostEvent('appMinimized', () => relockUntilClosedNotes());
    // Real app exit (Desktop): flush pending unsaved edits to Google Drive and disk before closing
    global.BN_TRACK_EXIT_TASK = (p) => {
      if (!p || typeof p.finally !== 'function') return p;
      pendingExitTasks.add(p);
      return p.finally(() => pendingExitTasks.delete(p));
    };
    global.BN_BRIDGE.onHostEvent('appExitFlush', async () => {
      try {
        if (pendingExitTasks.size > 0) {
          await Promise.race([Promise.allSettled(Array.from(pendingExitTasks)), new Promise((r) => setTimeout(r, 2500))]);
        }
        const st = global.BN_STORAGE.getState();
        const hadPending = !!editSyncTimer || !!(global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.hasLocalDirty === 'function' && global.BN_GOOGLE_SYNC.hasLocalDirty());
        if (editSyncTimer) { clearTimeout(editSyncTimer); editSyncTimer = null; }
        if (lockShownNoteId && NL() && NL().hasSession(lockShownNoteId)) {
          try { await sealLockedNow(lockShownNoteId); } catch (_) {}
        }
        try { flushLocalFileSave(); } catch (_) {}
        try { await global.BN_STORAGE.persist(true); } catch (_) {}
        if (hadPending && st.mode === 'sync' && st.google && st.google.accessToken) {
          await Promise.race([runFullSync(false, { force: true, waitForActive: true }), new Promise((r) => setTimeout(r, 6000))]);
          try { await global.BN_STORAGE.persist(true); } catch (_) {}
        }
      } catch (_) {}
      global.BN_BRIDGE.notifyExitFlushDone();
    });
    global.BN_BRIDGE.onHostEvent('releaseLocalFiles', () => { releaseAllLocalFiles(); });
    global.BN_STORAGE.onFileNoteReleased((note, opts) => { releaseLocalFile(note, opts); });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        handleSaveShortcut();
      }
    }, true);
    global.BN_BRIDGE.onHostEvent('openLocalFile', async (payload) => {
      if (!payload || !payload.path) return;
      global.BN_STORAGE.selectCompareJob(null);
      if (await rebindArchiveNote(payload)) return;
      const ext = getFileExtLower(payload.path);
      if (payload.isBinary && payload.contentBase64 && global.BN_OFFICE) {
        const bytes = global.BN_OFFICE.base64ToUint8(payload.contentBase64);
        await openOfficeBufferAsNote(payload.path.split(/[\\/]/).pop() || 'file', bytes.buffer, payload.path, false);
        tagArchiveNote(payload);
        return;
      }
      if ((ext === '.csv' || ext === '.tsv') && global.BN_OFFICE) {
        const grid = global.BN_OFFICE.parseCsvText(payload.content || '', ext === '.tsv' ? '\t' : undefined);
        global.BN_STORAGE.openOrCreateLocalFileNote(payload.path, '', { grid, fileExt: ext });
        tagArchiveNote(payload);
        renderSidebar(); renderActiveWorkspace(true);
        return;
      }
      // The note of this file already uses another code page (picked earlier): read the file again with it
      let content = payload.content || '', enc = payload.encoding || '';
      const prevNote = (global.BN_STORAGE.getState().notes || []).find((n) => !n.deleted && n.localFilePath && n.localFilePath.toLowerCase() === String(payload.path).toLowerCase());
      if (prevNote && prevNote.encoding && prevNote.encoding !== 'utf-8' && prevNote.encoding !== enc) {
        try { const r = await global.BN_BRIDGE.fileExistsAndRead(payload.path, prevNote.encoding); if (r && typeof r.content === 'string') { content = r.content; enc = r.encoding || prevNote.encoding; } } catch (_) {}
      }
      const opened = global.BN_STORAGE.openOrCreateLocalFileNote(payload.path, content);
      const openedNote = (opened && opened.id) ? opened : (global.BN_STORAGE.getState().notes || []).find((n) => !n.deleted && n.localFilePath && n.localFilePath.toLowerCase() === String(payload.path).toLowerCase());
      if (openedNote && enc && enc !== (openedNote.encoding || 'utf-8')) global.BN_STORAGE.updateNote(openedNote.id, { encoding: enc });
      tagArchiveNote(payload);
      renderSidebar(); renderActiveWorkspace(true);
    });
    global.BN_BRIDGE.onHostEvent('osDropFolder', async (payload) => {
      if (!payload || !payload.path) return;
      const state = global.BN_STORAGE.getState();
      let job = state.compareJobs.find((j) => j.id === payload.jobId) || global.BN_STORAGE.getActiveCompareJob();
      if (!job) job = global.BN_STORAGE.createCompareJob({ kind: 'folders', title: t('newCompare') });
      job.kind = 'folders';
      await global.BN_COMPARE.loadFolderSide(job, payload.side === 'right' ? 'right' : 'left', payload.path);
      renderSidebar(); renderActiveWorkspace(false);
    });
    global.BN_BRIDGE.onHostEvent('androidBack', () => {
      if (global.BN_ATLAS && global.BN_ATLAS.isOpen()) { global.BN_ATLAS.close(); return; }
      for (const id of ['confirmModal', 'pluginsModal', 'settingsModal', 'onboardingModal']) { if ($(id).classList.contains('open')) { closeModal(id); return; } }
      if ($('contextMenu') && $('contextMenu').classList.contains('open')) { closeContextMenu(); return; }
      if ($('noteIoMenu') && $('noteIoMenu').classList.contains('open')) { closeNoteIoMenu(); return; }
      if ($('noteStylePopover') && $('noteStylePopover').classList.contains('open')) { closeNoteStylePopover(); return; }
      if ($('noteBgPickerPopover') && $('noteBgPickerPopover').classList.contains('open')) { closeNoteBgPickerPopover(); return; }
      if ($('iconPickerPopover') && $('iconPickerPopover').classList.contains('open')) { closeIconPickerPopover(); return; }
      if ($('emojiPickerPopover') && $('emojiPickerPopover').classList.contains('open')) { closeEmojiPickerPopover(); return; }
      // Mobile back button/gesture: open sidebar when collapsed, toggle when on phone width
      const state = global.BN_STORAGE.getState();
      if (global.BN_BRIDGE.isAndroid || window.innerWidth <= 768) {
        if (state.sidebarCollapsed || window.innerWidth <= 768) toggleSidebar();
      }
    });
    global.BN_BRIDGE.onHostEvent('oauthCallback', async (payload) => {
      try {
        const rawUrl = (payload && payload.url) || '';
        const hashIdx = rawUrl.indexOf('#'), queryIdx = rawUrl.indexOf('?');
        const paramStr = hashIdx !== -1 ? rawUrl.slice(hashIdx + 1) : queryIdx !== -1 ? rawUrl.slice(queryIdx + 1) : '';
        const params = new URLSearchParams(paramStr);
        const returnedState = params.get('state') || '';
        if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.validateOAuthState === 'function' && !global.BN_GOOGLE_SYNC.validateOAuthState(returnedState)) {
          throw new Error('OAuth state mismatch (CSRF protection triggered).');
        }
        const token = params.get('access_token'), exp = Number(params.get('expires_in')) || 3500;
        if (token) {
          const state = global.BN_STORAGE.getState();
          state.google.accessToken = token; state.google.tokenExpiry = Date.now() + exp * 1000;
          state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true);
          bgSyncAuthPaused = false; bgSyncBackoffMs = 0;
          await global.BN_GOOGLE_SYNC.fetchUserProfile();
          closeModal('onboardingModal'); closeModal('settingsModal'); updateSyncStatusUI(); restartPeriodicSync(); runFullSync(true);
        }
      } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); }
    });
  }

  // Phone-sized UI (Android app, or web/desktop at phone width): compact date line like the APK
  function isCompactUi() { return !!global.BN_BRIDGE.isAndroid || window.innerWidth <= 768; }
  // Phone-width screen: the sidebar is an overlay that closes when a note opens. Tablets and wider
  // screens (the APK too) keep it docked next to the note, like the desktop app.
  function isPhoneLayout() { return window.innerWidth <= 768; }
  function syncCompactUiClass() {
    const on = isCompactUi();
    if (document.body.classList.contains('compact-ui') === on) return false;
    document.body.classList.toggle('compact-ui', on);
    return true;
  }
  // Desktop app and large-screen browsers: the in-sidebar toggle lives next to the back/forward arrows
  // (its original place). Phone browsers and the APK keep it on the floating button's spot.
  function placeSidebarToggle() {
    const tgl = $('btnSidebarCloseMobile'), bar = document.querySelector('.sidebar-topbar');
    const acts = bar && bar.querySelector('.topbar-actions');
    if (!tgl || !acts) return;
    const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
    // Next to the arrows everywhere except touch phones (APK, phone browsers): desktop app, wide
    // browsers and narrow mouse-driven browser windows ("small mode" on a computer)
    const wide = !global.BN_BRIDGE.isAndroid && (global.BN_BRIDGE.isDesktop ||
      !mm('(max-width: 768px)') || !mm('(hover: none), (pointer: coarse)'));
    document.body.classList.toggle('toggle-by-arrows', wide);
    if (wide) { if (tgl.parentNode !== acts) acts.insertBefore(tgl, acts.firstChild); }
    else if (tgl.parentNode !== bar) bar.insertBefore(tgl, bar.firstChild);
  }
  function initDesktopResizeGrips() {
    if (global.BN_BRIDGE.isAndroid) document.body.classList.add('is-android');
    syncCompactUiClass();
    window.addEventListener('resize', () => { if (syncCompactUiClass()) updateCanvasDates(); });
    placeSidebarToggle();
    if (!global.BN_BRIDGE.isAndroid && window.matchMedia) {
      ['(max-width: 768px)', '(hover: none), (pointer: coarse)'].forEach((q) => {
        const mq = window.matchMedia(q);
        if (mq.addEventListener) mq.addEventListener('change', placeSidebarToggle);
      });
    }
    if (!global.BN_BRIDGE.isDesktop) return;
    document.body.classList.add('is-desktop');
    ['resize-n', 'resize-s', 'resize-e', 'resize-w', 'resize-nw', 'resize-ne', 'resize-sw', 'resize-se'].forEach((dir) => {
      const el = document.createElement('div');
      el.className = 'desktop-resize-grip'; el.setAttribute('data-resize', dir);
      el.addEventListener('mousedown', (ev) => { ev.preventDefault(); global.BN_BRIDGE.windowAction(dir); });
      document.body.appendChild(el);
    });
  }

  // ------------------------------------------------------------------------
  // Resizable Sidebar -> Compact Tabs Mode (<= 96px)
  // ------------------------------------------------------------------------
  // The sidebar no longer turns into small tab boxes: dragging it narrower than SIDEBAR_HIDE_AT hides it
  // (like the sidebar button) and the note fills the window; it opens again at its last width.
  const SIDEBAR_MIN_W = 160, SIDEBAR_HIDE_AT = 120;
  function applySidebarWidth(width) {
    const w = Math.max(SIDEBAR_MIN_W, Math.min(420, Number(width) || 248));
    $('sidebar').classList.remove('tabs-mode');
    document.documentElement.style.setProperty('--sidebar-width', w + 'px');
    return false;
  }

  function initSidebarResizer() {
    const resizer = $('sidebarResizer');
    if (!resizer) return;
    resizer.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      document.body.classList.add('resizing-sidebar');
      const state = global.BN_STORAGE.getState();
      const startW = Math.max(SIDEBAR_MIN_W, Number(state.sidebarWidth) || 248);
      let hidden = false;

      const onMove = (mv) => {
        if (hidden) return;
        if (mv.clientX < SIDEBAR_HIDE_AT) {
          // Hide instead of shrinking further; keep the width it had before this drag
          hidden = true;
          state.sidebarWidth = startW;
          applySidebarWidth(startW);
          onUp();
          if (!state.sidebarCollapsed) toggleSidebar();
          return;
        }
        const nextW = Math.max(SIDEBAR_MIN_W, Math.min(420, mv.clientX));
        state.sidebarWidth = nextW;
        applySidebarWidth(nextW);
      };
      const onUp = () => {
        document.body.classList.remove('resizing-sidebar');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        global.BN_STORAGE.persist(true);
        global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  // ------------------------------------------------------------------------
  // Local-File Lifecycle Verification
  // ------------------------------------------------------------------------
  async function verifyPersistedLocalFilesOnStartup() {
    if (!global.BN_BRIDGE.isDesktop) return;
    const state = global.BN_STORAGE.getState();
    const toRemove = [];
    for (const n of state.notes) {
      if (!n.deleted && n.localFilePath) {
        try {
          const res = await global.BN_BRIDGE.fileExistsAndRead(n.localFilePath);
          if (!res || !res.exists) toRemove.push(n);
          else if (res.isBinary && res.contentBase64 && global.BN_OFFICE) {
            const bytes = global.BN_OFFICE.base64ToUint8(res.contentBase64);
            const ext = getFileExtLower(n.localFilePath);
            if (ext === '.xlsx') n.grid = await global.BN_OFFICE.parseXlsxBuffer(bytes.buffer);
            else if (ext === '.docx') { const d = await global.BN_OFFICE.parseDocxBuffer(bytes.buffer, n.title); n.content = d.content || ''; }
            else if (ext === '.odt') { const d = await global.BN_OFFICE.parseOdtBuffer(bytes.buffer, n.title); n.content = d.content || ''; }
            else if (ext === '.pptx') { const d = await global.BN_OFFICE.parsePptxBuffer(bytes.buffer, n.title, t('pptxSlide')); n.content = d.content || ''; }
          } else if (typeof res.content === 'string') {
            n.content = res.content;
            if (res.encoding && res.encoding !== (n.encoding || 'utf-8')) n.encoding = res.encoding;
          }
        } catch (_) {}
      }
    }
    if (toRemove.length) {
      toRemove.forEach((n) => global.BN_STORAGE.deleteNoteForever(n.id, { keepReminders: true })); // the user did not delete it
      showMiniPopup(t('appName'), t('localFileMissingToast', { name: toRemove.map((x) => x.title).join(', ') }), 'info');
    }
  }

  async function verifySingleLocalFile(note) {
    if (!global.BN_BRIDGE.isDesktop || !note || !note.localFilePath) return true;
    try {
      const res = await global.BN_BRIDGE.fileExistsAndRead(note.localFilePath);
      if (!res || !res.exists) {
        const name = note.title || note.localFilePath;
        global.BN_STORAGE.deleteNoteForever(note.id, { keepReminders: true });
        renderSidebar(); loadActiveNoteIntoEditor(false);
        showMiniPopup(t('appName'), t('localFileMissingToast', { name }), 'info');
        return false;
      }
      if (res.isBinary && res.contentBase64 && global.BN_OFFICE) {
        const bytes = global.BN_OFFICE.base64ToUint8(res.contentBase64);
        const ext = getFileExtLower(note.localFilePath);
        if (ext === '.xlsx') note.grid = await global.BN_OFFICE.parseXlsxBuffer(bytes.buffer);
        else if (ext === '.docx') { const d = await global.BN_OFFICE.parseDocxBuffer(bytes.buffer, note.title); note.content = d.content || ''; }
        else if (ext === '.odt') { const d = await global.BN_OFFICE.parseOdtBuffer(bytes.buffer, note.title); note.content = d.content || ''; }
        else if (ext === '.pptx') { const d = await global.BN_OFFICE.parsePptxBuffer(bytes.buffer, note.title, t('pptxSlide')); note.content = d.content || ''; }
      } else if (typeof res.content === 'string' && res.content !== note.content) {
        note.content = res.content;
      }
      if (res.encoding && typeof res.content === 'string' && res.encoding !== (note.encoding || 'utf-8')) note.encoding = res.encoding;
    } catch (_) {}
    return true;
  }

  function isSearchModeActive() {
    const si = $('sidebarSearchInput');
    return !!(searchQuery || (si && (si.value || document.activeElement === si)));
  }

  function exitSearchMode() {
    const si = $('sidebarSearchInput');
    const clearBtn = $('btnSearchClear');
    if (si) { si.value = ''; si.blur(); }
    if (clearBtn) clearBtn.classList.remove('visible');
    if (searchQuery) {
      searchQuery = '';
      renderSidebar();
      global.BN_EDITOR.setSearchHighlight('');
    } else if (global.BN_EDITOR && typeof global.BN_EDITOR.setSearchHighlight === 'function') {
      global.BN_EDITOR.setSearchHighlight('');
    }
    refreshViewSearchHighlights();
  }

  // Search box text marked inside the compare view and the calendar (whichever is on screen)
  function refreshViewSearchHighlights() {
    const body = document.querySelector('#compareView.active #compareBodyScroll');
    if (body) global.BN_SEARCH.highlightRoot('compare', body, searchQuery, -1);
    else global.BN_SEARCH.clearHighlight('compare');
    const cal = document.querySelector('#calendarView.active');
    if (cal) global.BN_SEARCH.highlightRoot('calendar', cal, searchQuery, -1);
    else global.BN_SEARCH.clearHighlight('calendar');
    updateSearchNav();
  }

  // ---- ‹ › in the sidebar search box: step through the matches, then on to the next matching note ----
  function searchViewKey() {
    if (document.querySelector('#compareView.active')) return 'compare';
    if (document.querySelector('#calendarView.active')) return 'calendar';
    return 'editor';
  }
  function matchingNoteIds() {
    const seen = new Set();
    return Array.from(document.querySelectorAll('#sidebar .note-item[data-note-id]')).map((e) => e.getAttribute('data-note-id')).filter((id) => id && !seen.has(id) && seen.add(id));
  }
  function updateSearchNav() {
    const prev = $('btnSearchPrev'), next = $('btnSearchNext');
    if (!prev || !next) return;
    let show = false;
    if (searchQuery.trim()) {
      const k = searchViewKey();
      const inView = k === 'editor' ? (global.BN_EDITOR.getMatchInfo ? global.BN_EDITOR.getMatchInfo().count : 0) : global.BN_SEARCH.rootCount(k);
      show = inView > 1 || (k === 'editor' && matchingNoteIds().length > 1);
    }
    prev.classList.toggle('visible', show);
    next.classList.toggle('visible', show);
  }
  function scrollRangeIntoView(range, scroller) {
    if (!range || !scroller) return;
    const rr = range.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
    if (!rr.height && !rr.width) return;
    scroller.scrollBy({ top: (rr.top + rr.height / 2) - (sr.top + sr.height / 2), behavior: document.body.classList.contains('anim-off') ? 'auto' : 'smooth' });
  }
  async function stepSearch(delta) {
    if (!searchQuery.trim()) return;
    const k = searchViewKey();
    if (k !== 'editor') {
      const r = global.BN_SEARCH.stepRoot(k, delta);
      if (r) scrollRangeIntoView(r.range, k === 'compare' ? $('compareBodyScroll') : $('calendarView'));
      return;
    }
    if (global.BN_EDITOR.stepMatch(delta)) return;
    const ids = matchingNoteIds();
    const cur = global.BN_STORAGE.getState().activeNoteId;
    let i = ids.indexOf(cur);
    if (!ids.length || (ids.length === 1 && i === 0)) { global.BN_EDITOR.setMatchIndex(delta > 0 ? 0 : -1); return; }
    i = i < 0 ? (delta > 0 ? 0 : ids.length - 1) : (i + delta + ids.length) % ids.length;
    // Going back lands on the last match of that note
    if (delta < 0) global.BN_EDITOR.selectLastMatchOnNextLoad();
    await handleSelectNote(ids[i]);
    setTimeout(updateSearchNav, 60);
  }

  function closeCompareJobWithConfirm(jobId) {
    const job = (global.BN_STORAGE.getState().compareJobs || []).find((j) => j.id === jobId);
    if (!job) return;
    const doClose = () => { global.BN_STORAGE.closeCompareJob(jobId); renderSidebar(); renderActiveWorkspace(false); };
    if (global.BN_COMPARE.hasUnsavedDrafts(job)) {
      openConfirmDialog({
        title: t('cmpUnsavedTitle'),
        body: t('cmpUnsavedBody', { name: job.title || t('newCompare') }),
        buttons: [
          { label: t('cancel') },
          { label: t('cmpUnsavedSave'), variant: 'primary', onClick: async () => { await global.BN_COMPARE.saveDrafts(job, compareCallbacks()); doClose(); } },
          { label: t('cmpDraftDiscard'), variant: 'danger', onClick: doClose }
        ]
      });
      return;
    }
    doClose();
  }

  function handleGlobalKeyDown(e) {
    if (recordingHotkey) return;
    if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSidebar(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); createAndOpenNewNote(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSettingsModal('appearance'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      if (isSearchModeActive()) { exitSearchMode(); return; }
      if (global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
      $('sidebarSearchInput').focus(); $('sidebarSearchInput').select();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
      if (anyModalOpen() || global.BN_STORAGE.getActiveCompareJob()) return;
      const active = global.BN_STORAGE.getActiveNote(); if (!active) return;
      e.preventDefault();
      printNote(active);
    } else if (e.key === 'Escape') {
      if (isSearchModeActive() && !anyModalOpen()) exitSearchMode();
      closeContextMenu(); closeNoteIoMenu(); closeNoteStylePopover(); closeNoteBgPickerPopover(); closeIconPickerPopover(); closeEmojiPickerPopover();
      ['confirmModal', 'pluginsModal', 'settingsModal'].forEach(closeModal);
    }
    // Backspace never archives or deletes a note by itself any more: only the shortcuts set in
    // Settings > General > Keyboard Shortcuts remove notes.
  }

  function isEditableTarget(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (el.isContentEditable) return true;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'textarea' || tag === 'select') return true;
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(type);
    }
    return false;
  }

  // ------------------------------------------------------------------------
  // Note shortcuts: Windows app and browsers only (not the Android app). They work while the
  // sidebar is "in use" (last click was in the sidebar), not while you are writing inside a note.
  // ------------------------------------------------------------------------
  const DEFAULT_NOTE_SHORTCUTS = {
    newNote: ['Alt+N'],
    deleteNote: ['Alt+Delete', 'Delete'],
    nextNote: ['Alt+ArrowRight', 'Alt+ArrowUp'],
    prevNote: ['Alt+ArrowLeft', 'Alt+ArrowDown']
  };
  const NOTE_SHORTCUT_ACTIONS = ['newNote', 'deleteNote', 'nextNote', 'prevNote'];
  let noteShortcutScope = true, recordingShortcut = null;
  function noteShortcutsSupported() { return !global.BN_BRIDGE.isAndroid; }
  function getNoteShortcuts() {
    const st = global.BN_STORAGE.getState().settings;
    const saved = st.shortcuts || {};
    // 3.6.1: plain Delete (until now hard-wired) became a removable second "delete note" binding;
    // keep it for people who had already saved their own shortcuts in 3.6.0
    if (!st.shortcutsV361) {
      st.shortcutsV361 = true;
      if (Array.isArray(saved.deleteNote) && !saved.deleteNote.includes('Delete')) saved.deleteNote.push('Delete');
      global.BN_STORAGE.persist();
    }
    const out = {};
    NOTE_SHORTCUT_ACTIONS.forEach((a) => {
      const v = Array.isArray(saved[a]) ? saved[a].filter((x) => typeof x === 'string' && x) : null;
      out[a] = v || DEFAULT_NOTE_SHORTCUTS[a].slice();
    });
    return out;
  }
  function comboFromEvent(e) {
    let key = e.key;
    if (/^Key[A-Z]$/.test(e.code || '')) key = e.code.slice(3);
    else if (/^Digit\d$/.test(e.code || '')) key = e.code.slice(5);
    else if (key === ' ') key = 'Space';
    else if (key && key.length === 1) key = key.toUpperCase();
    if (!key || ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'OS'].includes(key)) return '';
    return [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.metaKey ? 'Meta' : '', key].filter(Boolean).join('+');
  }
  function mouseComboFromEvent(e) {
    if (!e || typeof e.button !== 'number' || e.button < 0) return '';
    const btnNames = ['MouseLeft', 'MouseMiddle', 'MouseRight', 'Mouse4', 'Mouse5'];
    const btn = btnNames[e.button] || ('Mouse' + (e.button + 1));
    return [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', e.metaKey ? 'Meta' : '', btn].filter(Boolean).join('+');
  }
  function isMouseCombo(c) {
    return /(?:^|\+)Mouse(?:Left|Middle|Right|\d+)$/.test(String(c || ''));
  }
  function prettyCombo(c) {
    const map = {
      ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del', Backspace: '⌫', Escape: 'Esc',
      Meta: global.navigator && /Mac/.test(global.navigator.platform || '') ? '⌘' : 'Win',
      MouseLeft: t('scMouseLeft'), MouseMiddle: t('scMouseMiddle'), MouseRight: t('scMouseRight'),
      Mouse4: t('scMouse4'), Mouse5: t('scMouse5')
    };
    return String(c || '').split('+').map((p) => {
      if (map[p]) return map[p];
      const mm = /^Mouse(\d+)$/.exec(p);
      if (mm) return t('scMouseExtra', { n: mm[1] });
      return p;
    }).join(' + ');
  }
  function runNoteShortcutAction(action, e) {
    e.preventDefault(); e.stopPropagation();
    closeContextMenu();
    if (action === 'newNote') { noteShortcutScope = false; createAndOpenNewNote(); return; }
    if (action === 'nextNote') { goToAdjacentNote(1); return; }
    if (action === 'prevNote') { goToAdjacentNote(-1); return; }
    if (action === 'deleteNote') {
      const n = global.BN_STORAGE.getActiveNote();
      if (!n) {
        if (global.BN_STORAGE.isBlankCanvas()) resetBlankCanvasDraft();
        return;
      }
      if (n.protectDelete) { showMiniPopup(t('appName'), t('noteDeleteProtected'), 'info'); return; }
      const seq = sidebarNoteSequence(), i = seq.indexOf(n.id);
      const nextId = seq[i + 1] || seq[i - 1] || null;
      global.BN_STORAGE.moveNoteToTrash(n.id);
      if (nextId && global.BN_STORAGE.getNoteById(nextId)) global.BN_STORAGE.selectNote(nextId, false);
      renderSidebar(); loadActiveNoteIntoEditor(true); refreshCalendarView();
      if (document.activeElement && document.activeElement.blur && isEditableTarget(document.activeElement)) document.activeElement.blur();
      showMiniPopup(t('appName'), t('noteMovedTrash'), 'info');
      scheduleEditSync();
    }
  }
  let suppressMouseShortcutBtn = -1, suppressMouseShortcutUntil = 0;
  function handleNoteMouseSuppress(e) {
    if (Date.now() <= suppressMouseShortcutUntil && (suppressMouseShortcutBtn < 0 || e.button === suppressMouseShortcutBtn || e.type === 'contextmenu')) {
      e.preventDefault(); e.stopPropagation();
    }
  }
  function handleNoteMouseShortcuts(e) {
    if (recordingShortcut || recordingHotkey || !noteShortcutsSupported() || anyModalOpen()) return;
    const combo = mouseComboFromEvent(e);
    if (!combo) return;
    const sc = getNoteShortcuts();
    const action = NOTE_SHORTCUT_ACTIONS.find((a) => sc[a].includes(combo));
    if (!action) return;
    const hasModifier = !!(e.ctrlKey || e.altKey || e.shiftKey || e.metaKey);
    const tgt = e.target;
    // Safety: bare Left Click never hijacks interactive UI controls or text fields so the user can never lock themselves out
    if (e.button === 0 && !hasModifier) {
      if (isEditableTarget(tgt) || (tgt && tgt.closest && tgt.closest('button, a, input, textarea, select, label, [role="button"], .bn-btn, .icon-btn, .sidebar-item, .ctx-menu, .modal-dialog'))) return;
    } else if (e.button === 2 && !hasModifier) {
      if (isEditableTarget(tgt)) return;
    }
    const activeCmp = global.BN_STORAGE.getActiveCompareJob();
    if (activeCmp) {
      if (action === 'deleteNote') {
        suppressMouseShortcutBtn = e.button; suppressMouseShortcutUntil = Date.now() + 400;
        e.preventDefault(); e.stopPropagation();
        closeContextMenu();
        closeCompareJobWithConfirm(activeCmp.id);
      }
      return;
    }
    suppressMouseShortcutBtn = e.button; suppressMouseShortcutUntil = Date.now() + 400;
    runNoteShortcutAction(action, e);
  }
  function handleNoteShortcuts(e) {
    if (recordingShortcut || recordingHotkey || !noteShortcutsSupported() || (e.repeat && e.key.length === 1)) return;
    const combo = comboFromEvent(e);
    if (!combo) return;
    const sc = getNoteShortcuts();
    const action = NOTE_SHORTCUT_ACTIONS.find((a) => sc[a].includes(combo));
    const hasModifier = !!(e.ctrlKey || e.altKey || e.metaKey);
    const isCtrlW = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'w';
    const activeCmp = global.BN_STORAGE.getActiveCompareJob();
    // Allow deleteNote shortcut (e.g. Delete, Alt+Delete, Ctrl+W, or custom setting) to close active Compare job
    if (activeCmp) {
      if (anyModalOpen()) return;
      if (!hasModifier && isEditableTarget(e.target)) return;
      if (action === 'deleteNote' || isCtrlW) {
        e.preventDefault(); e.stopPropagation();
        closeContextMenu();
        closeCompareJobWithConfirm(activeCmp.id);
      }
      return;
    }
    if (!action) return;
    if (anyModalOpen()) return;
    const tgt = e.target;
    // Plain single-key shortcuts (e.g. Delete) never fire while editing a note or outside sidebar scope;
    // 2+ key modifier shortcuts (e.g. Ctrl+W, Ctrl+Delete, Alt+Delete) work even while editing a note.
    if (!hasModifier) {
      if (!noteShortcutScope || isEditableTarget(tgt)) return;
    } else if (isEditableTarget(tgt) && !(tgt && (tgt.id === 'noteContentInput' || tgt.id === 'noteTitleInput' || tgt.id === 'richEditor' || (tgt.closest && tgt.closest('#richEditor'))))) {
      return;
    }
    runNoteShortcutAction(action, e);
  }
  // Ctrl+Z while no text field is being typed in: undo the latest note delete (restores it from the trash)
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = String(e.key || '').toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    const tgt = document.activeElement;
    if (Array.from(document.querySelectorAll('.open')).some((m) => m.querySelector(':scope > .modal-dialog'))) return;
    // Compare view open: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) step through the compare's own edits, never the sidebar
    const cmpJob = global.BN_STORAGE.getActiveCompareJob ? global.BN_STORAGE.getActiveCompareJob() : null;
    const cmpView = $('compareView');
    if (cmpJob && cmpView && cmpView.classList.contains('active') && global.BN_COMPARE && global.BN_COMPARE.undoRedo) {
      const inCmp = tgt && cmpView.contains(tgt);
      if (tgt && tgt !== document.body && !inCmp && isEditableTarget(tgt)) return; // e.g. sidebar search box
      if (inCmp && /^(INPUT|TEXTAREA)$/.test(tgt.tagName)) return; // native undo in text inputs
      e.preventDefault(); e.stopPropagation();
      global.BN_COMPARE.undoRedo(cmpJob, compareCallbacks(), key === 'y' || e.shiftKey);
      return;
    }
    // Open note: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) step through the note's own history, which also holds the
    // changes made by cards (grid, timeline, to-do, weather, code/quote/spoiler, links) and their ✕ buttons.
    // Other text fields (title, tags, search, dialogs) keep their normal undo.
    const redo = key === 'y' || e.shiftKey;
    const inNoteText = !!(tgt && (tgt.id === 'noteContentInput' || (tgt.closest && tgt.closest('#richEditor'))));
    const otherField = tgt && tgt !== document.body && !inNoteText && isEditableTarget(tgt);
    const S = global.BN_STORAGE, st = S.getState();
    const noteView = !S.getActiveCompareJob() && st.activeView !== 'calendar';
    const active = noteView ? S.getActiveNote() : null;
    if (!otherField && active && !active.protectEdit && !isNoteLocked(active)) {
      const h = noteHistory.get(active.id);
      const canUndo = (!!noteHistoryTimer && noteHistoryTimerNoteId === active.id) || !!(h && h.idx > 0);
      const canRedo = !!(h && h.idx < h.stack.length - 1);
      const trashAt = S.peekUndoAt ? S.peekUndoAt() : 0;
      // Outside the text, a note delete newer than the last edit is undone first (restores that note)
      const preferTrash = !redo && !inNoteText && trashAt > noteHistoryLastAt;
      if (!preferTrash && (redo ? canRedo : canUndo)) {
        e.preventDefault(); e.stopPropagation();
        noteHistoryStep(redo ? 1 : -1);
        return;
      }
      if (inNoteText) { e.preventDefault(); return; } // nothing left: no half-working native undo inside the note
    }
    if (redo || key !== 'z') return;
    if (otherField) return;
    if (tgt && tgt !== document.body && isEditableTarget(tgt) && !inNoteText) return;
    const ids = global.BN_STORAGE.undoLastAction ? global.BN_STORAGE.undoLastAction() : [];
    if (!ids.length) return;
    e.preventDefault(); e.stopPropagation();
    const first = global.BN_STORAGE.getNoteById(ids[0]);
    if (first) global.BN_STORAGE.selectNote(first.id, false);
    renderSidebar(); loadActiveNoteIntoEditor(true); refreshCalendarView();
    showMiniPopup(t('appName'), t('noteRestoredUndo', { n: ids.length }), 'info');
    scheduleEditSync();
  }, true);
  // Notes in the order the sidebar shows them (groups, pinned first, drag order, search filter)
  function sidebarNoteSequence() {
    const list = $('sidebarNotesList'); if (!list) return [];
    const seen = new Set(), out = [];
    list.querySelectorAll('[data-note-id]').forEach((el) => { const id = el.getAttribute('data-note-id'); if (id && !seen.has(id)) { seen.add(id); out.push(id); } });
    return out;
  }
  function goToAdjacentNote(dir) {
    const seq = sidebarNoteSequence(); if (!seq.length) return;
    const cur = global.BN_STORAGE.getState().activeNoteId;
    const i = seq.indexOf(cur);
    const target = i < 0 ? seq[dir > 0 ? 0 : seq.length - 1] : seq[i + dir];
    if (!target || target === cur) return;
    const keepSidebar = isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed;
    handleSelectNote(target).then(() => {
      if (document.activeElement && isEditableTarget(document.activeElement) && noteShortcutScope) document.activeElement.blur();
      const row = $('sidebarNotesList') && $('sidebarNotesList').querySelector(`[data-note-id="${CSS.escape(target)}"]`);
      if (row && row.scrollIntoView && !keepSidebar) row.scrollIntoView({ block: 'nearest' });
    });
  }
  function updateNoteNavButtons() {
    const seq = sidebarNoteSequence(), cur = global.BN_STORAGE.getState().activeNoteId, i = seq.indexOf(cur);
    $('btnNavBack').disabled = !seq.length || i === 0 || (i < 0 && !seq.length);
    $('btnNavForward').disabled = !seq.length || (i >= 0 && i === seq.length - 1);
  }
  function renderShortcutSettingsCard() {
    if (!noteShortcutsSupported()) return '';
    const esc = global.BN_SEARCH.escapeHtml, sc = getNoteShortcuts();
    const rows = NOTE_SHORTCUT_ACTIONS.map((a) => {
      // Three bindings per action (Windows app and browsers; the Android app has no shortcut card)
      const slots = [0, 1, 2].map((i) => {
        const c = sc[a][i] || '';
        const rec = recordingShortcut && recordingShortcut.action === a && recordingShortcut.slot === i;
        return `<span class="sc-slot"><button type="button" class="bn-btn sm sc-key ${rec ? 'recording' : ''} ${c ? '' : 'empty'}" data-sc-rec="${a}:${i}"${c ? ' title="' + esc(prettyCombo(c)) + '"' : ''}>${esc(rec ? t('scPress') : (c ? prettyCombo(c) : t('scAdd')))}</button>${c && !rec ? `<button type="button" class="sc-clear" data-sc-clear="${a}:${i}" title="${esc(t('scClear'))}">×</button>` : '<span class="sc-clear sc-clear-ph" aria-hidden="true">×</span>'}</span>`;
      }).join('');
      return `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${esc(t('sc_' + a))}</div><div class="sc-slots">${slots}</div></div>`;
    }).join('');
    const s = global.BN_STORAGE.getState().settings;
    const hotkeyRow = global.BN_BRIDGE.isDesktop
      ? `<div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">${esc(t('hotkeyLabel'))}</div><div class="setting-desc">${esc(t('hotkeyDesc'))}</div></div><div class="sc-slots"><button type="button" id="btnHotkeyRecorder" class="bn-btn sm sc-key hotkey-recorder">${esc(prettyCombo(s.globalHotkey || 'Alt+Space'))}</button></div></div><div id="hotkeyStatusMsg" class="setting-desc"></div>`
      : '';
    return `<div class="setting-card" id="shortcutCard"><div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">⌨️ ${esc(t('scTitle'))}</div><div class="setting-desc">${esc(t('scDesc'))}</div></div><button type="button" class="bn-btn sm" id="btnScReset">${esc(t('scReset'))}</button></div>${hotkeyRow}${rows}<div class="setting-desc" id="scMsg"></div></div>`;
  }
  function bindShortcutSettingsCard(body, rerender) {
    const card = body.querySelector('#shortcutCard'); if (!card) return;
    const s = global.BN_STORAGE.getState().settings;
    const save = (sc) => { s.shortcuts = sc; s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); };
    card.querySelectorAll('[data-sc-rec]').forEach((b) => b.addEventListener('click', () => {
      const [action, slot] = b.getAttribute('data-sc-rec').split(':');
      recordingShortcut = { action, slot: Number(slot) };
      rerender();
      const applyRecorded = (combo) => {
        if (!combo) return;
        const sc = getNoteShortcuts();
        const clash = NOTE_SHORTCUT_ACTIONS.find((a) => sc[a].includes(combo) && !(a === action && sc[a][Number(slot)] === combo));
        if (clash) NOTE_SHORTCUT_ACTIONS.forEach((a) => { sc[a] = sc[a].filter((x) => x !== combo); });
        const list = sc[action].slice(0, 3);
        list[Number(slot)] = combo;
        sc[action] = list.filter(Boolean).filter((x, i, arr) => arr.indexOf(x) === i);
        save(sc);
        finish(clash && clash !== action ? t('scMoved', { key: prettyCombo(combo), action: t('sc_' + clash) }) : '');
      };
      // Settings closed another way (Android's back button, another tab): the recording ends, the key is a normal key
      const alive = () => body.isConnected && $('settingsModal').classList.contains('open');
      const onKey = (e) => {
        if (!alive()) { finish(); return; }
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') { finish(); return; }
        applyRecorded(comboFromEvent(e));
      };
      const onMouse = (e) => {
        if (!alive()) { finish(); return; }
        const tgt = e.target;
        const hasMod = !!(e.ctrlKey || e.altKey || e.shiftKey || e.metaKey);
        // Bare left-click on modal close or reset cancels recording cleanly instead of trapping the user
        if (e.button === 0 && !hasMod && tgt && tgt.closest && tgt.closest('#btnCloseSettings, #btnScReset, .modal-close')) {
          finish();
          return;
        }
        e.preventDefault(); e.stopPropagation();
        suppressMouseShortcutBtn = e.button; suppressMouseShortcutUntil = Date.now() + 400;
        applyRecorded(mouseComboFromEvent(e));
      };
      const onBlockMouse = (e) => { if (!alive()) return; e.preventDefault(); e.stopPropagation(); };
      const finish = (msg) => {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('mousedown', onMouse, true);
        window.removeEventListener('auxclick', onBlockMouse, true);
        window.removeEventListener('contextmenu', onBlockMouse, true);
        recordingShortcut = null;
        if (!alive()) return;
        rerender();
        const m = $('scMsg'); if (m && msg) m.textContent = msg;
      };
      window.addEventListener('keydown', onKey, true);
      setTimeout(() => {
        if (!recordingShortcut || recordingShortcut.action !== action || recordingShortcut.slot !== Number(slot)) return;
        window.addEventListener('mousedown', onMouse, true);
        window.addEventListener('auxclick', onBlockMouse, true);
        window.addEventListener('contextmenu', onBlockMouse, true);
      }, 0);
    }));
    card.querySelectorAll('[data-sc-clear]').forEach((b) => b.addEventListener('click', () => {
      const [action, slot] = b.getAttribute('data-sc-clear').split(':');
      const sc = getNoteShortcuts();
      sc[action] = sc[action].filter((_, i) => i !== Number(slot));
      save(sc); rerender();
    }));
    bindGlobalHotkeyRecorder(s);
    const reset = card.querySelector('#btnScReset');
    if (reset) reset.addEventListener('click', () => { save(JSON.parse(JSON.stringify(DEFAULT_NOTE_SHORTCUTS))); rerender(); });
  }

  function anyModalOpen() {
    return ['confirmModal', 'pluginsModal', 'settingsModal', 'onboardingModal'].some((id) => $(id) && $(id).classList.contains('open'));
  }

  // ---- F5 ----
  // Sidebar in use (mouse over it, or the last click was in it: a note, a group, "Notes"): F5 reloads the
  // whole interface as before; the app syncs again on start. Note area in use: only the open item is
  // refreshed: a note opened from a file is read again from disk (changed outside the app), a synced note
  // starts a sync, a local note is redrawn; compare / calendar re-read their files and sync.
  let f5Zone = 'note', sidebarHovered = false;
  (() => {
    const sb = $('sidebar');
    if (sb) {
      sb.addEventListener('mouseenter', () => { sidebarHovered = true; });
      sb.addEventListener('mouseleave', () => { sidebarHovered = false; });
    }
    document.addEventListener('pointerdown', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#sidebar')) f5Zone = 'sidebar';
      else if (t.closest('#canvasPane') || t.closest('.canvas-pane')) f5Zone = 'note';
    }, true);
  })();

  async function reloadLocalFileNote(note) {
    if (!note || !note.localFilePath || !global.BN_BRIDGE.isDesktop) return false;
    // The file on disk wins: a not-yet-written save of the old text is dropped
    if (localFileSaveTimer) { clearTimeout(localFileSaveTimer); localFileSaveTimer = null; localFileSavePending = null; }
    const before = note.content;
    const still = await verifySingleLocalFile(note);
    if (!still) return true;
    if (note.content !== before) { note.updatedAt = global.BN_STORAGE.laterThan(note.updatedAt); note.dirty = false; }
    global.BN_STORAGE.persist(true);
    return true;
  }

  async function refreshOpenItemF5() {
    const S = global.BN_STORAGE, st = S.getState();
    const syncOn = st.mode === 'sync' && st.google && st.google.accessToken;
    const cmp = S.getActiveCompareJob();
    if (cmp) {
      let needSync = false;
      for (const id of [cmp.leftNoteId, cmp.rightNoteId]) {
        const n = id ? S.getNoteById(id) : null;
        if (!n) continue;
        if (n.localFilePath) await reloadLocalFileNote(n);
        else if (!n.isLocalOnly) needSync = true;
      }
      if (needSync && syncOn) await runFullSync(true);
      renderSidebar(); renderActiveWorkspace(false);
      showMiniPopup(t('appName'), t('f5Refreshed'), 'info');
      return;
    }
    if (st.activeView === 'calendar') {
      if (syncOn) await runFullSync(true);
      renderSidebar(); renderActiveWorkspace(false);
      return;
    }
    const note = S.getActiveNote();
    if (!note) { if (syncOn) runFullSync(true); return; }
    if (note.localFilePath && global.BN_BRIDGE.isDesktop) {
      await reloadLocalFileNote(note);
      renderSidebar(); loadActiveNoteIntoEditor(false);
      showMiniPopup(t('appName'), t('f5FileReloaded'), 'info');
      return;
    }
    if (!note.isLocalOnly && syncOn) {
      await runFullSync(true);
      loadActiveNoteIntoEditor(false);
      return;
    }
    renderSidebar(); loadActiveNoteIntoEditor(false);
    showMiniPopup(t('appName'), t('f5Refreshed'), 'info');
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F5' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; // Ctrl+F5 / Shift+F5: full reload
    if (anyModalOpen()) return;
    if (sidebarHovered || f5Zone === 'sidebar') {
      // Whole interface: save everything first, then the normal reload (sync runs again on start)
      try { flushLocalFileSave(); global.BN_STORAGE.persist(true); } catch (_) {}
      return;
    }
    e.preventDefault();
    refreshOpenItemF5().catch((err) => console.warn('F5 refresh failed:', err));
  }, true);

  // ------------------------------------------------------------------------
  // External drag & drop (sidebar / anywhere) and paste-to-new-note
  // ------------------------------------------------------------------------
  function createNoteFromText(text) {
    const clean = String(text || '').replace(/\r\n/g, '\n').replace(/^(?:[ \t ​]*\n)+/, '');
    if (!clean.trim()) return null;
    const firstLine = (clean.split('\n').find((l) => l.trim()) || '').trim().slice(0, 80);
    global.BN_STORAGE.selectCompareJob(null);
    const note = global.BN_STORAGE.createNote({ title: firstLine, content: clean, groupId: global.BN_STORAGE.PERSONAL_GROUP_ID, select: true });
    renderSidebar(); renderActiveWorkspace(true); scheduleEditSync();
    showMiniPopup(t('appName'), t('noteCreatedFromDrop'), 'info');
    return note;
  }

  const TEXT_NOTE_EXTS = new Set([
    '.txt', '.md', '.markdown', '.json', '.jsonl', '.xml', '.html', '.htm', '.css', '.scss', '.less',
    '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.cs', '.java', '.kt', '.go', '.rs', '.c',
    '.cpp', '.h', '.hpp', '.php', '.rb', '.swift', '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
    '.reg', '.ini', '.cfg', '.conf', '.yaml', '.yml', '.toml', '.log', '.sql', '.env', '.gitignore',
    '.editorconfig', '.properties', '.gradle', '.cmake', '.tex', '.srt', '.vtt', '.svg', '.rtf', '.nfo', '.cue', '.inf', '.ics', '.csv'
  ]);
  const BINARY_UNSUPPORTED_EXTS = new Set([
    '.exe', '.dll', '.msi', '.com', '.sys', '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz',
    '.pdf', '.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma', '.mp4', '.mkv', '.avi', '.mov',
    '.webm', '.wmv', '.flv', '.iso', '.img', '.bin', '.dat', '.db', '.sqlite', '.sqlite3', '.psd',
    '.ai', '.fig', '.sketch', '.ttf', '.otf', '.woff', '.woff2', '.apk', '.ipa', '.jar', '.class',
    '.pyc', '.o', '.obj', '.lib', '.so', '.dylib', '.ico', '.bmp', '.jpg', '.jpeg', '.png', '.jxl',
    '.heic', '.heif', '.webp', '.gif', '.tif', '.tiff', '.avif', '.ppt', '.ods', '.odp', '.epub'
  ]);

  async function isSupportedNoteFile(file) {
    if (!file) return false;
    const ext = getFileExtLower(file.name);
    if (OFFICE_EXTS.includes(ext)) return true;
    if (TEXT_NOTE_EXTS.has(ext)) return true;
    if (ext && BINARY_UNSUPPORTED_EXTS.has(ext)) return false;
    if (file.size > 5 * 1024 * 1024) return false;
    try {
      const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
      if (head.length === 0) return true;
      // UTF-16 BOM is valid text
      if ((head[0] === 0xFF && head[1] === 0xFE) || (head[0] === 0xFE && head[1] === 0xFF)) return true;
      let bad = 0;
      for (let i = 0; i < head.length; i++) {
        const b = head[i];
        if (b === 0) return false; // NUL byte -> binary file
        if (b < 0x09 || (b > 0x0D && b < 0x20)) bad++;
      }
      return (bad / head.length) < 0.08;
    } catch (_) {
      return false;
    }
  }

  function showUnsupportedDropPopup(names) {
    const esc = global.BN_SEARCH.escapeHtml;
    const listHtml = Array.isArray(names) && names.length
      ? `<div style="margin-top:10px;padding:8px 10px;border-radius:8px;background:var(--bg-elevated,rgba(255,255,255,0.04));border:1px solid var(--border-subtle);font-family:var(--font-mono);font-size:12px;color:var(--text-secondary);word-break:break-all;">${names.map((n) => esc(n)).join('<br>')}</div>`
      : '';
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3>${esc(t('unsupportedDropTitle'))}</h3><button type="button" class="icon-btn" id="btnCloseUnsupDrop" aria-label="${esc(t('close'))}">✕</button></div><div class="modal-body"><p style="margin:0;line-height:1.5;color:var(--text-primary);">${esc(t('unsupportedDropMsg'))}</p>${listHtml}</div><div class="modal-footer"><button type="button" class="primary-btn" id="btnOkUnsupDrop">${esc(t('close'))}</button></div></div>`;
    const close = () => closeModal('confirmModal');
    $('btnCloseUnsupDrop').addEventListener('click', close);
    $('btnOkUnsupDrop').addEventListener('click', close);
    openModal('confirmModal');
  }

  async function handleExternalDrop(cap, where) {
    try {
      const BN_CMP = global.BN_COMPARE;
      if (!BN_CMP.hasDroppedFiles(cap)) {
        if (where === 'sidebar' && cap.text && !cap.noteId && !/^group:/.test(cap.text)) createNoteFromText(cap.text);
        return;
      }
      const cls = await BN_CMP.classifyDrop(cap);
      if (cls.folders.length) {
        // Two folders -> folder compare immediately (one folder -> new folder compare with left side filled)
        await BN_CMP.createFolderCompareFromDrop(cls.folders.slice(0, 2));
        renderSidebar(); renderActiveWorkspace(false);
        if (window.innerWidth <= 720 && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
        if (!cls.files.length) return;
      }
      const files = cls.files.filter((x) => x && x.file);
      if (!files.length) return;
      const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
      const images = files.filter((x) => isImg(x.file));
      if (where === 'editor') {
        const activeNote = global.BN_STORAGE.getActiveNote();
        if (activeNote && !activeNote.deleted && !global.BN_STORAGE.getActiveCompareJob()) {
          if (images.length === files.length) {
            handlePhotosAdded(images.map((x) => x.file));
            return;
          }
          // Non-image (or mixed) files dropped inside a note -> always attach to the active note
          handleAttachmentsAdded(files.map((x) => x.file));
          showMiniPopup(t('appName'), t('attachedToNote'), 'info');
          return;
        }
      }
      // Dropped on sidebar (or outside an active note): check supported note formats first so unsupported/binary files never freeze the app
      const supported = [], unsupported = [];
      for (const fi of files) {
        if (await isSupportedNoteFile(fi.file)) supported.push(fi);
        else unsupported.push(fi);
      }
      if (unsupported.length) {
        showUnsupportedDropPopup(unsupported.map((x) => (x.file && x.file.name) || 'file'));
      }
      if (!supported.length) return;
      if (supported.length === 2 && !unsupported.length) { await handleTwoFilesDropped(supported); return; }
      for (const fi of supported) await openDroppedFileAsNote(fi);
    } catch (err) {
      console.warn('Drop failed:', err);
    }
  }

  async function openDroppedFileAsNote(fi) {
    const file = fi.file;
    const ext = getFileExtLower(file && file.name);
    if (OFFICE_EXTS.includes(ext) && global.BN_OFFICE) {
      const buf = await file.arrayBuffer();
      await openOfficeBufferAsNote(file.name || 'document', buf, fi.path || '', false);
      return;
    }
    const text = await global.BN_COMPARE.decodeFileSmartText(file);
    global.BN_STORAGE.selectCompareJob(null);
    if (fi.path && global.BN_BRIDGE.isDesktop) {
      global.BN_STORAGE.openOrCreateLocalFileNote(fi.path, text);
    } else {
      const name = file.name || 'file.txt';
      const dot = name.lastIndexOf('.');
      const detected = global.BN_COMPARE.decodeFileSmartText.lastEncoding;
      global.BN_STORAGE.createNote({ title: name, content: text, groupId: global.BN_STORAGE.ROOT_GROUP_ID, isLocalOnly: true, fileExt: dot !== -1 ? name.slice(dot).toLowerCase() : '', dirty: false, select: true, encoding: detected && detected !== 'utf-8' ? detected : '' });
    }
    renderSidebar(); renderActiveWorkspace(true);
  }

  function bindExternalDropAndPaste() {
    const sidebar = document.querySelector('.sidebar') || $('sidebarList');
    const isInternalDrag = () => !!dragPayload;
    if (sidebar) {
      sidebar.addEventListener('dragover', (ev) => {
        if (isInternalDrag()) return;
        ev.preventDefault();
        sidebar.classList.add('external-drag-over');
      });
      sidebar.addEventListener('dragleave', (ev) => { if (!sidebar.contains(ev.relatedTarget)) sidebar.classList.remove('external-drag-over'); });
      sidebar.addEventListener('drop', (ev) => {
        sidebar.classList.remove('external-drag-over');
        if (isInternalDrag()) return;
        if (isEditableTarget(ev.target)) return; // e.g. dropping into the search box
        ev.preventDefault(); ev.stopPropagation();
        handleExternalDrop(global.BN_COMPARE.captureDrop(ev), 'sidebar');
      });
    }
    // Anywhere else: never let the browser / WebView open or navigate to dropped content
    document.addEventListener('dragover', (ev) => {
      if ((ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files')) || !isEditableTarget(ev.target)) ev.preventDefault();
    });
    document.addEventListener('drop', (ev) => {
      if (ev.defaultPrevented) return;
      if (isEditableTarget(ev.target) && !(ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length)) return;
      ev.preventDefault();
      if (isInternalDrag()) return;
      const cap = global.BN_COMPARE.captureDrop(ev);
      if (!global.BN_COMPARE.hasDroppedFiles(cap)) return;
      const inNoteArea = !!(ev.target && ev.target.closest && ev.target.closest('#canvasPane, .canvas-pane, #editorStage, #noteAttachmentsBar, #noteTitleInput, #richEditor'));
      handleExternalDrop(cap, inNoteArea ? 'editor' : 'sidebar');
    });
    // Paste while no note text field is focused -> new note
    document.addEventListener('paste', (ev) => {
      if (isEditableTarget(ev.target) || isEditableTarget(document.activeElement) || anyModalOpen()) return;
      const cd = ev.clipboardData; if (!cd) return;
      const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
      const imgs = Array.from(cd.items || []).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter((f) => isImg(f));
      const text = cd.getData('text/plain') || '';
      if (!text.trim() && !imgs.length) return;
      ev.preventDefault();
      if (text.trim()) createNoteFromText(text);
      else {
        global.BN_STORAGE.selectCompareJob(null);
        global.BN_STORAGE.createNote({ title: '', content: '', groupId: global.BN_STORAGE.ROOT_GROUP_ID, select: true });
        renderSidebar(); renderActiveWorkspace(false);
        handlePhotosAdded(imgs);
      }
    });
  }

  // ------------------------------------------------------------------------
  // Appearance, Theme & Locale
  // ------------------------------------------------------------------------
  function clampRuleOpacity(v) { const n = Number(v); return isFinite(n) && n > 0 ? Math.min(1, Math.max(0.05, n)) : 0.15; }
  function resolveTheme(pref) { const p = (!pref || pref === 'pixels') ? 'system' : pref; return p === 'system' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : p; }
  function isSystemTheme() { const p = global.BN_STORAGE.getState().settings.theme; return !p || p === 'pixels' || p === 'system'; }
  function applyTheme() {
    const resolved = resolveTheme(global.BN_STORAGE.getState().settings.theme);
    document.documentElement.setAttribute('data-theme', resolved);
    if (document.body) document.body.setAttribute('data-theme', resolved);
    global.BN_BRIDGE.setBackdrop(global.BN_STORAGE.getEffectiveStyle().bgStyle, resolved, isSystemTheme());
  }

  function applyCanvasStyle() {
    const state = global.BN_STORAGE.getState(), eff = global.BN_STORAGE.getEffectiveStyle(), pane = $('canvasPane'), root = document.documentElement;
    if (isColorBg(eff.bgStyle)) {
      const hex = parseColorBg(eff.bgStyle);
      pane.setAttribute('data-bg', 'color');
      pane.setAttribute('data-bg-tone', isLightHexColor(hex) ? 'light' : 'dark');
      pane.style.setProperty('--custom-bg-color', hex);
    } else {
      pane.setAttribute('data-bg', eff.bgStyle || 'white');
      pane.removeAttribute('data-bg-tone');
      pane.style.removeProperty('--custom-bg-color');
    }
    const fontWithEmoji = /emoji/i.test(eff.fontFamily || '') ? eff.fontFamily : `${eff.fontFamily || 'sans-serif'}${EMOJI_FONT_TAIL}`;
    // Typewriter mode writes with a typewriter font, unless the note has its own font
    const ownFont = (global.BN_STORAGE.getActiveNote() || (global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas() ? global.BN_STORAGE.getBlankDraftStyle() : null) || {}).fontFamily;
    root.style.setProperty('--canvas-font', eff.typewriter && !ownFont ? `'Courier Prime', 'Courier New', 'Cutive Mono', Courier, monospace${EMOJI_FONT_TAIL}` : fontWithEmoji); root.style.setProperty('--canvas-font-size', (eff.fontSize || 15) + 'px');
    root.style.setProperty('--canvas-line-height', String(eff.lineHeight || 1.5)); root.style.setProperty('--canvas-max-width', (eff.typewriter ? Math.min(eff.maxWidth || 2000, 760) : (eff.maxWidth || 2000)) + 'px');
    root.style.setProperty('--canvas-margin-x', (eff.marginX != null ? eff.marginX : 60) + 'px');
    root.style.setProperty('--card-gap', Math.max(0, Math.min(24, Number(eff.cardGap != null ? eff.cardGap : 5))) + 'px');
    root.style.setProperty('--cmd-op', Math.round(Math.min(1, Math.max(0, Number(eff.cmdOpacity != null ? eff.cmdOpacity : 1))) * 100) + '%');
    root.style.setProperty('--acrylic-blur', (eff.acrylicBlur != null ? eff.acrylicBlur : 30) + 'px'); root.style.setProperty('--acrylic-opacity', String(eff.acrylicOpacity != null ? eff.acrylicOpacity : 0.75));
    document.body.classList.toggle('show-line-numbers', !!eff.showLineNumbers);
    document.body.classList.toggle('no-word-wrap', eff.wordWrap === false);
    document.body.classList.toggle('show-line-rules', !!eff.showLineRules);
    document.body.classList.toggle('rules-dots', eff.lineRuleStyle === 'dots');
    root.style.setProperty('--rule-op', String(clampRuleOpacity(state.settings.lineRuleOpacity)));
    // Line metrics changed -> wrapped-line numbers and ruled lines must be re-measured
    requestAnimationFrame(() => { if (global.BN_EDITOR && global.BN_EDITOR.refreshLineMetrics) global.BN_EDITOR.refreshLineMetrics(); });
    // The ▶ buttons copy the canvas colour: repaint them once a background change has finished fading
    setTimeout(() => { if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons(); }, 700);
    // Custom text color applies ONLY to note text/title/grid cells — never topbar or UI buttons
    if (eff.fontColor && eff.fontColor !== 'auto') pane.style.setProperty('--note-text-color', eff.fontColor);
    else pane.style.removeProperty('--note-text-color');
    const resolvedTheme = resolveTheme(state.settings.theme);
    if (global.BN_BACKGROUNDS) {
      global.BN_BACKGROUNDS.apply({
        bgStyle: eff.bgStyle || 'acrylic',
        theme: resolvedTheme,
        customBgDataUrl: eff.customBgDataUrl || '',
        customBgOpacity: eff.customBgOpacity != null ? eff.customBgOpacity : 0.5,
        seasonalMode: eff.seasonalMode || 'auto',
        animIntensity: state.settings.animationIntensity || 'full'
      });
    }
    global.BN_BRIDGE.setBackdrop(eff.bgStyle || 'acrylic', resolvedTheme, isSystemTheme());
    syncAndroidStatusBarPolarity();
    global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition();
    if (global.BN_TYPE) global.BN_TYPE.apply();
    if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
    updateTopbarTitleBounds();
  }

  function applyAllAppearance() {
    const state = global.BN_STORAGE.getState();
    document.body.classList.remove('anim-full', 'anim-subtle', 'anim-off');
    document.body.classList.add('anim-' + (state.settings.animationIntensity || 'full'));
    $('appShell').classList.toggle('sidebar-collapsed', !!state.sidebarCollapsed);
    applyTheme(); applyCanvasStyle(); applyStaticLocale();
  }

  function updateWebCookieBanner() {
    const banner = $('webCookieBanner');
    if (!banner) return;
    const state = global.BN_STORAGE.getState();
    const shouldShow = isPureWebMode && !webBannerDismissed && !(state.mode === 'sync' && state.google.accessToken);
    banner.style.display = shouldShow ? 'flex' : 'none';
    if (shouldShow) {
      $('webCookieBannerMsg').textContent = t('webCookieBannerMsg');
      $('btnWebCookieSignIn').textContent = t('webCookieSignInCta');
    }
  }

  // One place for a language switch (first-launch window and Settings): saves it, redraws the sidebar and
  // the open note, and turns the untouched welcome note into the chosen language
  function applyLanguageChange(lang) {
    const S = global.BN_STORAGE, st = S.getState();
    const next = lang === 'tr' ? 'tr' : 'en';
    st.settings.language = next;
    st.settings.updatedAt = global.BN_STORAGE.laterThan(st.settings.updatedAt);
    global.BN_I18N.setLanguage(next);
    const title = next === 'tr' ? S.DEFAULT_WELCOME_TITLE_TR : S.DEFAULT_WELCOME_TITLE;
    const content = next === 'tr' ? S.DEFAULT_WELCOME_CONTENT_TR : S.DEFAULT_WELCOME_CONTENT;
    (st.notes || []).forEach((n) => {
      if (!n.deleted && S.isWelcomeText && S.isWelcomeText(n.title, n.content) && (n.title !== title || n.content !== content)) {
        // Same note, other language: no new version, no "modified" date change
        n.title = title; n.content = content; n.richHtml = null; n.richFor = '';
      }
    });
    S.notifyCloudDirty();
    S.persist(true);
    applyStaticLocale();
    renderSidebar();
    if (!S.getActiveCompareJob() && st.activeView !== 'calendar') loadActiveNoteIntoEditor(false);
    else renderActiveWorkspace(false);
  }

  function applyStaticLocale() {
    $('sidebarSearchInput').placeholder = t('searchPlaceholder');
    $('noteTitleInput').placeholder = t('untitled');
    $('noteContentInput').placeholder = t('editorPlaceholder');
    if (global.BN_RICH && global.BN_RICH.element) { global.BN_RICH.element.setAttribute('data-placeholder', t('editorPlaceholder')); global.BN_RICH.relabelBar(); }
    $('btnNavBack').title = t('tooltipBack');
    $('btnNavForward').title = t('tooltipForward');
    $('btnSyncNow').title = t('tooltipSync');
    $('btnSettings').title = t('tooltipSettings');
    if ($('btnSidebarAtlas')) { $('btnSidebarAtlas').title = t('atlasTitle'); $('btnSidebarAtlas').setAttribute('aria-label', t('atlasTitle')); }
    if ($('btnMobileActionsToggle')) { $('btnMobileActionsToggle').title = t('actionsMenu'); $('btnMobileActionsToggle').setAttribute('aria-label', t('actionsMenu')); }
    [['btnSidebarCloseMobile', 'a11yToggleSidebar', 1], ['sidebar', 'a11yNotesSidebar', 0], ['btnSearchClear', 'a11yClear', 0], ['sidebarResizer', 'a11yResizeSidebar', 1], ['btnMatchPrev', 'a11yPrevMatch', 1], ['btnMatchNext', 'a11yNextMatch', 1], ['btnSearchPrev', 'a11yPrevMatch', 1], ['btnSearchNext', 'a11yNextMatch', 1], ['btnMatchClose', 'a11yClearHighlight', 1], ['noteStylePopover', 'a11yStyleNote', 0], ['btnWebCookieDismiss', 'a11yDismiss', 0], ['iconPickerPopover', 'a11yChooseIcon', 0], ['noteBgPickerPopover', 'a11yChangeBg', 0], ['btnSyncPopupClose', 'a11yClose', 0], ['zenRevealBtn', 'a11yToggleSidebar', 0], ['emojiPickerPopover', 'emojiPickerTitle', 0]].forEach(([id, key, withTitle]) => {
      const el = $(id); if (!el) return;
      el.setAttribute('aria-label', t(key));
      if (withTitle || el.hasAttribute('title')) el.title = t(key);
    });
    $('zenRevealBtn').title = t('tooltipSidebar');
    $('btnToggleSidebar').title = t('tooltipSidebar');
    $('btnNoteStyle').title = t('tooltipNoteStyle');
    if ($('btnInsertEmoji')) $('btnInsertEmoji').title = t('tooltipInsertEmoji');
    $('btnInsertPhoto').title = t('tooltipInsertPhoto');
    if ($('btnInsertVoice')) { $('btnInsertVoice').title = t('tooltipVoiceNote'); $('btnInsertVoice').setAttribute('aria-label', t('tooltipVoiceNote')); }
    if ($('btnInsertDraw')) { $('btnInsertDraw').title = t('tooltipDraw'); $('btnInsertDraw').setAttribute('aria-label', t('tooltipDraw')); }
    if ($('btnAttachFile')) $('btnAttachFile').title = t('tooltipAttachFile');
    if ($('btnNoteGrid')) $('btnNoteGrid').title = t('tooltipNoteGrid');
    if ($('btnPopout')) $('btnPopout').title = t('tooltipPopout');
    $('btnNoteIo').title = t('tooltipNoteIo');
    $('btnNoteDelete').title = t('tooltipDelete');
    $('btnWinClose').title = t('winClose');
    $('btnWinMax').title = t('winMax');
    $('btnWinMin').title = t('winMin');
    updateSyncStatusUI(); updateCanvasChips(); updateCanvasDates(); updateWebCookieBanner(); renderInlineTagBar();
    global.BN_BRIDGE.updateTrayLocale({ showHide: t('trayShowHide'), newNote: t('trayNewNote'), syncNow: t('traySyncNow'), settings: t('traySettings'), exit: t('trayExit') });
  }

  function applyDesktopPreferences() {
    const s = global.BN_STORAGE.getState().settings;
    global.BN_BRIDGE.setDesktopBehaviors({
      closeBehavior: s.closeBehavior || 'tray',
      minimizeBehavior: s.minimizeBehavior || 'taskbar',
      launchOnStartup: !!s.launchOnStartup,
      startupMode: s.startupMode || 'normal'
    }).catch(() => {});
    global.BN_BRIDGE.setAlwaysOnTop(s.alwaysOnTop);
    if (s.globalHotkey) global.BN_BRIDGE.setGlobalHotkey(s.globalHotkey).catch(() => {});
  }

  function clearAllSelections() {
    try {
      const ae = document.activeElement;
      if (ae && ae !== document.body && (ae.id === 'noteContentInput' || ae.id === 'noteTitleInput' || ae.id === 'richEditor' || (ae.closest && ae.closest('#editorScroll')))) {
        ae.blur();
      }
      ['noteContentInput', 'noteTitleInput'].forEach((id) => {
        const el = $(id);
        if (el && typeof el.selectionStart === 'number' && el.selectionStart !== el.selectionEnd) {
          el.setSelectionRange(el.selectionEnd, el.selectionEnd);
        }
      });
    } catch (_) {}
    try {
      const sel = window.getSelection && window.getSelection();
      if (sel && sel.rangeCount) sel.removeAllRanges();
    } catch (_) {}
    if (global.BN_RICH && typeof global.BN_RICH.hideBar === 'function') global.BN_RICH.hideBar(true);
  }

  function toggleSidebar() {
    clearAllTouchDragGhosts();
    if (peekOpenTimer) { clearTimeout(peekOpenTimer); peekOpenTimer = null; }
    if (peekCloseTimer) { clearTimeout(peekCloseTimer); peekCloseTimer = null; }
    const shell = $('appShell');
    if (shell) shell.classList.remove('sidebar-peek');
    const state = global.BN_STORAGE.getState();
    state.sidebarCollapsed = !state.sidebarCollapsed;
    if (!state.sidebarCollapsed) clearAllSelections();
    shell.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    global.BN_STORAGE.persist(true);
    syncAndroidStatusBarPolarity();
    updateTopbarCompaction();
    updateTopbarTitleBounds();
    updateCanvasDatesCompact();
    setTimeout(() => { global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition(); updateTopbarCompaction(); updateTopbarTitleBounds(); updateCanvasDatesCompact(); }, 260);
  }

  function initSidebarHoverPeek() {
    const shell = $('appShell'), btn = $('zenRevealBtn'), sb = $('sidebar');
    if (!shell || !btn || !sb) return;
    const clearTimers = () => {
      if (peekOpenTimer) { clearTimeout(peekOpenTimer); peekOpenTimer = null; }
      if (peekCloseTimer) { clearTimeout(peekCloseTimer); peekCloseTimer = null; }
    };
    const isMenuOrDragActive = () =>
      ($('contextMenu') && $('contextMenu').classList.contains('open')) ||
      ($('iconPickerPopover') && $('iconPickerPopover').classList.contains('open')) ||
      !!dragPayload;
    const scheduleClose = () => {
      if (peekCloseTimer) clearTimeout(peekCloseTimer);
      peekCloseTimer = setTimeout(() => {
        peekCloseTimer = null;
        if (isMenuOrDragActive()) { scheduleClose(); return; }
        if (!btn.matches(':hover') && !sb.matches(':hover')) shell.classList.remove('sidebar-peek');
      }, 220);
    };
    btn.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType === 'touch' || !global.BN_STORAGE.getState().sidebarCollapsed) return;
      if (peekCloseTimer) { clearTimeout(peekCloseTimer); peekCloseTimer = null; }
      if (shell.classList.contains('sidebar-peek')) return;
      if (peekOpenTimer) clearTimeout(peekOpenTimer);
      peekOpenTimer = setTimeout(() => {
        peekOpenTimer = null;
        if (global.BN_STORAGE.getState().sidebarCollapsed && btn.matches(':hover')) {
          clearAllSelections();
          shell.classList.add('sidebar-peek');
        }
      }, 240);
    });
    btn.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType === 'touch') return;
      if (peekOpenTimer) { clearTimeout(peekOpenTimer); peekOpenTimer = null; }
      if (shell.classList.contains('sidebar-peek')) scheduleClose();
    });
    sb.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType === 'touch') return;
      if (peekCloseTimer) { clearTimeout(peekCloseTimer); peekCloseTimer = null; }
    });
    sb.addEventListener('pointerleave', (ev) => {
      if (ev.pointerType === 'touch') return;
      if (shell.classList.contains('sidebar-peek')) scheduleClose();
    });
    window.addEventListener('blur', () => { clearTimers(); shell.classList.remove('sidebar-peek'); });
  }

  // ------------------------------------------------------------------------
  // Sidebar Rendering (Compact Tabs Mode vs Hierarchical Nested Groups + DnD)
  // ------------------------------------------------------------------------
  // ------------------------------------------------------------------------
  // Note / group colors and the sidebar card view
  // ------------------------------------------------------------------------
  // Named colors plus any custom "#rrggbb" picked with the color wheel ("gray" is kept for older notes)
  const NOTE_COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
  const SWATCH_COLORS = NOTE_COLORS.filter((c) => c !== 'gray');
  const isHexColor = (c) => /^#[0-9a-f]{6}$/i.test(String(c || ''));
  const cleanColor = (c) => (NOTE_COLORS.includes(c) ? c : (isHexColor(c) ? String(c).toLowerCase() : ''));
  const colorAttr = (c) => { const v = cleanColor(c); if (!v) return ''; return isHexColor(v) ? ` data-color="custom" style="--tint:${v}"` : ` data-color="${v}"`; };
  function colorSwatchesHtml(current, attr) {
    const cur = cleanColor(current);
    const custom = cur && !SWATCH_COLORS.includes(cur);
    return `<div class="ctx-color-row" role="group" aria-label="${global.BN_SEARCH.escapeHtml(t('ctxColor'))}">` +
      `<button type="button" class="ctx-swatch none ${cur ? '' : 'sel'}" ${attr}="" title="${global.BN_SEARCH.escapeHtml(t('colorNone'))}"></button>` +
      SWATCH_COLORS.map((c) => `<button type="button" class="ctx-swatch ${cur === c ? 'sel' : ''}" data-color="${c}" ${attr}="${c}" title="${global.BN_SEARCH.escapeHtml(t('color' + c.charAt(0).toUpperCase() + c.slice(1)))}"></button>`).join('') +
      `<button type="button" class="ctx-swatch picker ${custom ? 'sel' : ''}" data-color-pick="${attr}"${custom && isHexColor(cur) ? ` style="--tint:${cur}"` : ''} title="${global.BN_SEARCH.escapeHtml(t('colorCustom'))}"></button>` +
      `</div>`;
  }
  // Opens the system color picker; the input lives outside the context menu so it survives the menu closing
  function openColorWheel(current, onPick) {
    let inp = $('bnColorWheelInput');
    if (!inp) {
      inp = document.createElement('input');
      inp.type = 'color'; inp.id = 'bnColorWheelInput'; inp.tabIndex = -1;
      inp.style.cssText = 'position:fixed;left:50%;top:40%;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;';
      document.body.appendChild(inp);
    }
    inp.value = isHexColor(current) ? current : ({ red: '#ef4444', orange: '#f97316', yellow: '#eab308', green: '#22c55e', teal: '#14b8a6', blue: '#3b82f6', purple: '#a855f7', pink: '#ec4899', gray: '#94a3b8' }[current] || '#3b82f6');
    inp.onchange = () => { if (isHexColor(inp.value)) onPick(inp.value.toLowerCase()); };
    try { if (typeof inp.showPicker === 'function') inp.showPicker(); else inp.click(); } catch (_) { inp.click(); }
  }
  function isCardsView() { return global.BN_STORAGE.getState().settings.sidebarView === 'cards'; }
  function applySidebarViewButton() {
    const btn = $('btnSidebarView'); if (!btn) return;
    const on = isCardsView();
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = t(on ? 'viewList' : 'viewCards');
  }
  function toggleSidebarView() {
    const state = global.BN_STORAGE.getState();
    state.settings.sidebarView = isCardsView() ? 'list' : 'cards';
    state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt);
    global.BN_STORAGE.notifyCloudDirty();
    global.BN_STORAGE.persist();
    renderSidebar();
    scheduleEditSync();
  }
  // Second Brain Atlas: all active notes as a star map (groups, tags, mentions); a tapped note opens
  function openSecondBrainAtlas() {
    if (!global.BN_ATLAS) return;
    const S = global.BN_STORAGE;
    global.BN_ATLAS.open({
      t,
      escape: global.BN_SEARCH.escapeHtml,
      theme: resolveTheme(S.getState().settings.theme),
      motion: (S.getState().settings.animationIntensity || 'full') !== 'off',
      getNotes: () => S.getActiveNotes(),
      getGroup: (id) => S.getGroupById(id),
      groupLabel: (g) => (!g ? t('folderDefault') : (g.id === S.ROOT_GROUP_ID ? t('notesUngrouped') : (g.name || (g.system ? t('folderDefault') : t('folderDefault'))))),
      isLocked: (n) => isNoteLocked(n),
      isServiceTag: (tag) => !!findServiceTag(tag),
      haptic: () => hapticFeedback('tick'),
      openNote: (id) => {
        handleSelectNote(id).then(() => { if (isPhoneLayout() && !S.getState().sidebarCollapsed) toggleSidebar(); });
      }
    });
  }
  // Card text: the note body (never for locked notes), checklists as boxes
  // Card lines (/todo, /timeline, /grid, /weather, /code, /quote, /spoiler) shown as a readable name in previews
  // instead of their raw command text such as  /todo ([ ] "Görev 1")
  const CARD_PREVIEW_RULES = [
    [/^\s*\/(?:todo|yapilacak|yapılacak|liste)\b.*$/i, () => t('cardPvTodo')],
    [/^\s*\/(?:timeline|zamançizelgesi|zamancizelgesi)\b.*$/i, () => t('cardPvTimeline')],
    [/^\s*\/(?:grid|table|tablo|excel)\s*$/i, () => t('cardPvGrid')],
    [/^\s*\/weather\s+(.+?)\s+@-?[\d.]+,\s*-?[\d.]+\s*$/i, (m) => t('cardPvWeather') + ' · ' + m[1].split(',')[0].trim()],
    [/^\s*\/code\s+(?:\{[^{}]*\}\s+)?".*$/i, (m) => blockPreviewName(m[0], 'cardPvCode')],
    [/^\s*\/quote\s+(".*")\s*$/i, (m) => { try { return '“' + JSON.parse(m[1]).split('\n')[0] + '”'; } catch (_) { return t('cardPvQuote'); } }],
    [/^\s*\/spoiler\s+(?:\{[^{}]*\}\s+)?".*$/i, (m) => blockPreviewName(m[0], 'cardPvSpoiler')],
    [/^\s*\/(?:voicenote|seslinot)\s+\{.*$/i, () => t('cardPvVoice')],
    [/^\s*\/(?:draw|çiz|ciz|çizim|cizim)\s+\{.*$/i, () => t('cardPvDraw')],
    [/^\s*\/(?:scheduledtasks?|zamanlanm[ıi][şs]g[öo]rev)\s+\{.*$/i, (m) => { const d = global.BN_SCHED.parse(m[0]); return '⏱ ' + ((d && d.t) || t('schedLabel')); }],
    [/^\s*\/(?:poll|anket|oylama)\s+(\{.*)$/i, (m) => { try { return '📊 ' + (String(JSON.parse(m[1]).q || '').trim() || t('pollLabel')); } catch (_) { return '📊 ' + t('pollLabel'); } }]
  ];
  function blockPreviewName(line, key) { const b = parseBlockLine(line); return t(key) + (b && b.meta.t ? ' • ' + b.meta.t : ''); }
  function hasCardLines(text) { return String(text || '').split('\n').some((ln) => CARD_PREVIEW_RULES.some(([re]) => re.test(ln))); }
  function friendlyCardLines(text) {
    return String(text || '').split('\n').map((ln) => {
      for (const [re, fn] of CARD_PREVIEW_RULES) { const m = re.exec(ln); if (m) return fn(m); }
      return ln;
    }).join('\n');
  }
  function cardPreviewText(note) {
    let text = String(note.content || '');
    if (!text.trim() && note.grid && global.BN_OFFICE) text = global.BN_OFFICE.gridToPlainText(note.grid);
    return friendlyCardLines(text.slice(0, 900))
      .replace(/^(\s*)[-*] \[[xX]\] /gm, '$1☑ ')
      .replace(/^(\s*)[-*] \[ \] /gm, '$1☐ ')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const CAL_REM_SVG = '<svg class="cal-svg-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>';
  // Card view: the note's active reminders (calendar reminders linked to it and its own reminders), soonest first
  function cardRemindersOf(note) {
    const out = [];
    try {
      (global.BN_STORAGE.getCalendarItems() || []).forEach((c) => {
        if (!c || c.noteId !== note.id || c.active === false) return;
        const ms = Date.parse(c.next || (c.date ? c.date + 'T' + (c.time || '09:00') : ''));
        if (!isNaN(ms)) out.push({ ms, icon: c.alarm ? '⏰' : CAL_REM_SVG, text: String(c.title || c.msg || '') });
      });
    } catch (_) {}
    (Array.isArray(note.reminders) ? note.reminders : []).forEach((r) => {
      if (!r || r.active === false) return;
      const ms = Date.parse(r.triggerAt || r.at || '');
      if (!isNaN(ms)) out.push({ ms, icon: r.alarm ? '⏰' : '🔔', text: String(r.message || r.text || '') });
    });
    return out.sort((a, b) => a.ms - b.ms);
  }
  function formatReminderChip(ms) {
    const d = new Date(ms), now = new Date();
    const lang = global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US';
    const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(d);
    const dayDiff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    if (dayDiff === 0) return (lang === 'tr-TR' ? 'Bugün' : 'Today') + ', ' + time;
    if (dayDiff === 1) return (lang === 'tr-TR' ? 'Yarın' : 'Tomorrow') + ', ' + time;
    return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).format(d) + ', ' + time;
  }

  function renderSidebar() {
    clearAllTouchDragGhosts();
    const state = global.BN_STORAGE.getState();
    const listEl = $('sidebarNotesList');
    const isTabs = $('sidebar').classList.contains('tabs-mode');
    applySidebarViewButton();
    listEl.classList.toggle('cards-view', !isTabs && isCardsView());
    const iconHtml = (id) => (global.BN_ICONS ? global.BN_ICONS.renderIconHtml(id) : '');

    if (isTabs) {
      const activeNotes = global.BN_STORAGE.getActiveNotes().slice().sort(global.BN_STORAGE.compareNotesForList);
      let html = activeNotes.map((n) => {
        const title = (n.title && n.title.trim()) || t('untitled');
        const active = n.id === state.activeNoteId;
        const badgeHtml = n.icon
          ? iconHtml(n.icon)
          : (() => {
              const leadEmoji = global.BN_ICONS ? global.BN_ICONS.extractLeadingEmoji(title) : '';
              if (leadEmoji) return global.BN_SEARCH.escapeHtml(leadEmoji);
              return global.BN_SEARCH.escapeHtml(title.replace(/[^A-Za-z0-9ğüşıöçĞÜŞİÖÇ]/g, '').slice(0, 2).toUpperCase() || 'BN');
            })();
        return `<button type="button" class="tab-pill ${active ? 'active' : ''}" data-note-id="${global.BN_SEARCH.escapeHtml(n.id)}"${colorAttr(n.color)} title="${global.BN_SEARCH.escapeHtml(title)}">${badgeHtml}<span class="tab-origin-dot"></span></button>`;
      }).join('');
      html += `<button type="button" id="btnSidebarNewNote" class="tab-pill new-tab-pill" title="${t('newNote')}">+</button>`;
      listEl.innerHTML = html;
      listEl.querySelectorAll('[data-note-id]').forEach((el) => {
        el.addEventListener('click', () => handleSelectNote(el.getAttribute('data-note-id')));
        el.addEventListener('contextmenu', (ev) => {
          if (touchDragActive || Date.now() < suppressContextMenuUntil) { ev.preventDefault(); return; }
          openNoteContextMenu(ev, el.getAttribute('data-note-id'));
        });
      });
      if ($('btnSidebarNewNote')) $('btnSidebarNewNote').addEventListener('click', () => createAndOpenNewNote());
      updateNoteNavButtons();
      return;
    }

    const activeNotes = global.BN_STORAGE.getActiveNotes();
    const results = global.BN_SEARCH.searchNotes(activeNotes, searchQuery);
    const resultByNoteId = new Map(results.map((r) => [r.note.id, r]));

    function renderGroupTree(parentId, depth) {
      const children = state.groups
        .filter((g) => (g.parentId || null) === (parentId || null))
        .sort(global.BN_STORAGE.compareGroupsForList);
      let out = '';
      children.forEach((grp) => {
        if (grp.id === global.BN_STORAGE.ROOT_GROUP_ID) return; // its notes sit right under "Notes"
        // The unnamed default group stays hidden until it has notes, sub-groups, a name or an icon
        if (grp.id === global.BN_STORAGE.PERSONAL_GROUP_ID && !grp.name && !grp.icon && !state.groups.some((x) => x.parentId === grp.id) && !activeNotes.some((n) => n.groupId === grp.id)) return;
        const grpNotes = activeNotes
          .filter((n) => n.groupId === grp.id && (!searchQuery.trim() || resultByNoteId.has(n.id)))
          .sort(global.BN_STORAGE.compareNotesForList);
        const subHtml = renderGroupTree(grp.id, depth + 1);
        if (searchQuery.trim() && grpNotes.length === 0 && !subHtml) return;

        const collapsed = !searchQuery.trim() && !!grp.collapsed;
        const canDragGrp = !grp.system;
        const touchPrimary = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) ||
          !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(hover: hover)').matches);
        out += `<div class="folder-group ${collapsed ? 'collapsed' : ''}" style="--depth:${depth}" data-group-id="${global.BN_SEARCH.escapeHtml(grp.id)}">`;
        out += `<div class="folder-header${grp.id === selectedGroupId ? ' group-selected' : ''}" data-can-drag="${canDragGrp ? '1' : '0'}" draggable="${canDragGrp && !touchPrimary}" data-group-header="${global.BN_SEARCH.escapeHtml(grp.id)}"${colorAttr(grp.color)}>`;
        out += `<div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>${iconHtml(grp.icon || (grp.system ? DEFAULT_GROUP_ICON : ''))}<span>${global.BN_SEARCH.escapeHtml(groupLabel(grp))}</span></div>`;
        out += `<span class="folder-count">${grpNotes.length}</span></div>`;
        out += `<div class="folder-children">`;
        grpNotes.forEach((note) => {
          const r = resultByNoteId.get(note.id) || { snippetHtml: '' };
          out += renderNoteListItem(note, r.snippetHtml, state.activeNoteId);
        });
        out += subHtml;
        out += `</div></div>`;
      });
      return out;
    }

    // Each section starts with its own add button(s) right under its header, so they never move down as items
    // are added: Notes (all groups) -> + New Note / + New Group, Calendar -> + New Reminder, Compare -> + New Compare
    const quickBtn = (id, label) => `<button id="${id}" class="sidebar-mini-btn" type="button" title="${global.BN_SEARCH.escapeHtml(label)}"><span class="sidebar-mini-plus">+</span><span class="sidebar-mini-label">${label}</span></button>`;
    // Small icon button inside a section header (left of the count)
    const hdrBtn = (id, title, svg) => `<button type="button" id="${id}" class="section-hdr-btn" title="${global.BN_SEARCH.escapeHtml(title)}" aria-label="${global.BN_SEARCH.escapeHtml(title)}">${svg}</button>`;
    const chevronSvg = '<svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>';
    const notesCollapsed = !searchQuery.trim() && !!state.notesCollapsed;
    const ROOT_GID = global.BN_STORAGE.ROOT_GROUP_ID;
    const rootNotes = activeNotes
      .filter((n) => n.groupId === ROOT_GID && (!searchQuery.trim() || resultByNoteId.has(n.id)))
      .sort(global.BN_STORAGE.compareNotesForList);
    // The "Notes" header is also the drop target that takes a note out of its group
    let html = `<div class="folder-group notes-section ${notesCollapsed ? 'collapsed' : ''}" style="--depth:0">` +
      `<div class="folder-header section-header" id="btnToggleNotesSection" data-group-header="${ROOT_GID}" draggable="false"><div class="folder-header-left">${chevronSvg}${iconHtml(state.notesIcon || 'svg:folder')}<span>${t('notesSection')}</span></div>${hdrBtn('btnSidebarNewGroup', t('newGroup'), FOLDER_PLUS_SVG)}<span class="folder-count">${activeNotes.length}</span></div>` +
      `<div class="folder-children notes-section-children">` +
      `<div class="sidebar-actions-row top">` + quickBtn('btnSidebarNewNote', t('newNote')) + `</div>` +
      // Notes without a group come first, right under "Notes" (above the group headers)
      rootNotes.map((note) => renderNoteListItem(note, (resultByNoteId.get(note.id) || { snippetHtml: '' }).snippetHtml, state.activeNoteId)).join('') +
      renderGroupTree(null, 0) +
      `</div></div>`;


    // Calendar (between the notes and Compare): reminders without a note
    if (global.BN_CALENDAR) {
      const calCollapsed = !searchQuery.trim() && !!state.calendarCollapsed;
      const qCal = searchQuery.trim().toLocaleLowerCase();
      // While searching: every reminder whose title / message matches (next date), instead of the next 3
      const up = qCal
        ? global.BN_STORAGE.getCalendarItems()
          .filter((it) => (String(it.title || '') + '\n' + String(it.msg || '')).toLocaleLowerCase().includes(qCal))
          .map((it) => ({ item: it, at: new Date(Date.parse(it.next || it.start) || Date.now()) }))
          .sort((a, b) => a.at - b.at)
        : global.BN_CALENDAR.upcoming(3);
      const fmtUp = (d) => new Intl.DateTimeFormat(global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
      const calActive = state.activeView === 'calendar';
      html += `<div class="archive-divider calendar-divider"><div class="folder-group ${calCollapsed ? 'collapsed' : ''}" style="--depth:0">` +
        `<div class="folder-header calendar-header ${calActive ? 'active' : ''}" id="btnToggleCalendarSection"><div class="folder-header-left">${chevronSvg}${iconHtml(state.calendarIcon || 'svg:calendar')}<span>${t('calendarSection')}</span></div>${hdrBtn('btnOpenCalendar', t('calOpenCalendar'), OPEN_SVG)}<span class="folder-count">${global.BN_STORAGE.getCalendarItems().filter((x) => x.active !== false).length}</span></div>` +
        `<div class="folder-children">` +
        `<div class="sidebar-actions-row section">` + quickBtn('btnSidebarNewReminder', t('calNewReminder')) + `</div>` +
        (up.length ? up.map((e) => `<div class="calendar-up-item" data-cal-day="${global.BN_CALENDAR.dayKey(e.at)}"><span class="calendar-up-title">${global.BN_SEARCH.highlightHtml(e.item.title || t('untitled'), searchQuery)}</span><span class="calendar-up-when">${global.BN_SEARCH.escapeHtml(fmtUp(e.at))}</span></div>`).join('') : '') +
        `</div></div></div>`;
    }

    // Dedicated Compare System Group (Local-Only Job Tabs)
    const qCmp = searchQuery.trim().toLocaleLowerCase();
    // While searching: compares whose name or either note (title / text) contains the query
    const cmpJobs = (state.compareJobs || []).filter((j) => {
      if (!qCmp) return true;
      if (String(j.title || '').toLocaleLowerCase().includes(qCmp)) return true;
      if (j.kind === 'folders') return String((j.leftFolderPath || '') + '\n' + (j.rightFolderPath || '')).toLocaleLowerCase().includes(qCmp);
      return [j.leftNoteId, j.rightNoteId].some((id) => {
        const n = id ? global.BN_STORAGE.getNoteById(id) : null;
        if (!n || (global.BN_NOTELOCK && global.BN_NOTELOCK.isLocked(n))) return false;
        return (String(n.title || '') + '\n' + String(n.content || '')).toLocaleLowerCase().includes(qCmp);
      });
    });
    const cmpCollapsed = !searchQuery.trim() && !!state.compareCollapsed;
    const cmpSectionIcon = iconHtml(state.compareIcon || 'svg:compare');
    html += `<div class="archive-divider"><div class="folder-group ${cmpCollapsed ? 'collapsed' : ''}" style="--depth:0">` +
      `<div class="folder-header" id="btnToggleCompareSection"><div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg>${cmpSectionIcon}<span>${t('compareGroup')}</span></div><span class="folder-count">${cmpJobs.length}</span></div>` +
      `<div class="folder-children">` +
      `<div class="sidebar-actions-row section">` + quickBtn('btnSidebarNewCompare', t('newCompare')) + `</div>` +
      cmpJobs.map((j) => {
        const jIcon = iconHtml(j.icon || (j.kind === 'folders' ? 'svg:folder' : 'svg:doc'));
        return `<div class="compare-job-item ${j.id === state.activeCompareId ? 'active' : ''}" data-cmp-id="${global.BN_SEARCH.escapeHtml(j.id)}"><span class="compare-job-title">${jIcon}<span>${global.BN_SEARCH.highlightHtml(j.title || t('newCompare'), searchQuery)}${global.BN_COMPARE.hasUnsavedDrafts(j) ? ' <span class="cmp-unsaved-dot" title="' + t('cmpDraftUnsaved') + '">●</span>' : ''}</span></span><button type="button" class="compare-job-close" data-cmp-close="${global.BN_SEARCH.escapeHtml(j.id)}" title="${t('close')}">×</button></div>`;
      }).join('') +
      `</div></div></div>`;

    // Collapsible Archive section
    const archived = global.BN_STORAGE.getArchivedNotes();
    if (archived.length > 0) {
      const archCollapsed = !searchQuery.trim() && !!state.archiveCollapsed;
      html += `<div class="archive-divider"><div class="folder-group ${archCollapsed ? 'collapsed' : ''}" style="--depth:0">` +
        `<div class="folder-header" id="btnToggleArchiveSection"><div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg><span>${t('archiveSection')}</span></div><span class="folder-count">${archived.length}</span></div>` +
        `<div class="folder-children">${archived.map((n) => renderNoteListItem(n, '', state.activeNoteId)).join('')}</div></div></div>`;
    }

    listEl.innerHTML = html;
    bindSidebarTreeEvents(listEl);

    updateNoteNavButtons();
  }

  // Sidebar status icons (one stroke weight, drawn on a 24px grid): synced, shared, has reminders.
  // Local notes show nothing; a shared note shows sync + share; with reminders a third icon follows.
  const NOTE_STATUS_SVG = (body, extra) => `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra || ''}>${body}</svg>`;
  const NOTE_STATUS_ICONS = {
    sync: NOTE_STATUS_SVG('<path d="M4 12a8 8 0 0 1 14.4-4.8"/><path d="M19 3.5v4h-4"/><path d="M20 12a8 8 0 0 1-14.4 4.8"/><path d="M5 20.5v-4h4"/>'),
    local: NOTE_STATUS_SVG('<path d="M5 3.5h11.3l4.2 4.2V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5z"/><path d="M8 3.5v3.8a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V3.5"/><path d="M13.2 5.2v1.2"/><path d="M7 20.5v-6.7a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v6.7"/><path d="M9.7 15.6h4.6"/><path d="M9.7 18.2h4.6"/>'),
    shared: NOTE_STATUS_SVG('<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1"/><path d="M8.2 13.2l7.6 4.1"/>'),
    // Bell with a small clock; the bell outline stops short of the clock instead of crossing it
    lock: NOTE_STATUS_SVG('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.6v2"/>'),
    unlocked: NOTE_STATUS_SVG('<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.75"/><path d="M12 14.6v2"/>'),
    reminder: NOTE_STATUS_SVG('<path d="M4.5 17V11.5a6.5 6.5 0 0 1 7.63-6.4"/><path d="M17.5 13.4V17l1.5 1.5H3L4.5 17"/><path d="M11 5V3.2"/>' +
      '<path d="M9.2 21a1.9 1.9 0 0 0 3.6 0"/><circle cx="17" cy="8" r="4.2"/><path d="M17 6.2v2l1.4 1"/>')
  };
  function noteStatusIconsHtml(note, withReminder) {
    const badge = originBadge(note);
    const isLocal = badge.cls.split(' ').indexOf('local') >= 0;
    const isShared = !!(badge.svc && badge.svc.provider === 'shared');
    const escB = global.BN_SEARCH.escapeHtml;
    const icon = (kind, title) => `<span class="note-status-ico ${kind}" title="${escB(title)}" aria-label="${escB(title)}">${NOTE_STATUS_ICONS[kind]}</span>`;
    let html = '';
    // Locked note: a closed padlock; opened in this session: an open padlock button that locks it again
    if (isNoteLocked(note)) {
      html += (NL() && NL().hasSession(note.id))
        ? `<button type="button" class="note-status-ico lock unlocked" data-relock-note="${escB(note.id)}" title="${escB(t('lockRelockNow'))}" aria-label="${escB(t('lockRelockNow'))}">${NOTE_STATUS_ICONS.unlocked}</button>`
        : icon('lock', t('lockedSnippet'));
    }
    // Right to left: sync or local (same slot), reminder, shared, lock
    if (isShared) html += icon('shared', t('sharedTagLabel'));
    if (withReminder && cardRemindersOf(note).length) html += icon('reminder', t('noteHasReminder'));
    html += isLocal ? icon('local', t('modeLocal')) : icon('sync', t('syncTagLabel'));
    return html;
  }
  function renderNoteListItem(note, snippetHtml, activeNoteId) {
    const active = note.id === activeNoteId;
    const titleHtml = global.BN_SEARCH.highlightHtml(note.title && note.title.trim() ? note.title : t('untitled'), searchQuery);
    const nIcon = global.BN_ICONS ? global.BN_ICONS.renderIconHtml(note.icon) : '';
    const escB = global.BN_SEARCH.escapeHtml;
    // Sync-service tags (#Local, #GoogleDrive, …) are shown by the status icons, never as text
    const customTags = (note.tags || []).filter((tg) => !findServiceTag(tg)).slice(0, 2).map((tg) => `<span class="tag-chip-sm">#${global.BN_SEARCH.escapeHtml(tg)}</span>`).join('');
    const locked = isNoteLocked(note);
    const cardsView = isCardsView() && !$('sidebar').classList.contains('tabs-mode');
    // The bell shows in both views; the card view also lists the reminder details at its bottom
    const statusHtml = noteStatusIconsHtml(note, true);
    const metaHtml = (note.pinned ? '<span class="pin-dot">★</span>' : '') + customTags + (statusHtml ? `<span class="note-status-icons">${statusHtml}</span>` : '');
    if (cardsView) {
      // Card view: title in bold with tags aligned on the right, body preview, and reminder/lock chips
      const hasTitle = !!(note.title && note.title.trim());
      const body = locked ? '' : cardPreviewText(note);
      // Rich notes keep their look in the card (text colours, bold, …); sizes are evened out by CSS
      // (a note with card lines uses the plain preview, so no raw "/todo …" text shows through the formatting)
      const richBody = (!locked && body && global.BN_RICH && note.richHtml && global.BN_RICH.isRichValid(note) && !hasCardLines(note.content)) ? global.BN_RICH.sanitize(note.richHtml) : '';
      // Up to 2 reminder rows (time + text; a locked note shows only the time); a 3rd one only peeks in (half its icon, fading out)
      const cardRems = cardRemindersOf(note);
      const remsHtml = cardRems.length ? `<div class="note-card-rems">` + cardRems.slice(0, 2).map((r) => {
        const txt = locked ? '' : (hasTitle && r.text === note.title ? '' : r.text);
        return `<div class="note-card-rem"><span class="note-card-rem-icon">${r.icon}</span><span class="note-card-rem-when">${escB(formatReminderChip(r.ms))}</span>` +
          (txt ? `<span class="note-card-rem-text">${escB(txt)}</span>` : '') + `</div>`;
      }).join('') + (cardRems.length > 2 ? `<div class="note-card-rem peek" aria-hidden="true"><span class="note-card-rem-icon">${cardRems[2].icon}</span></div>` : '') + `</div>` : '';
      const chips = locked ? `<span class="note-card-chip">${escB(t('lockedSnippet'))}</span>` : '';
      const showHead = hasTitle || !body || !!metaHtml;
      const touchPrimary = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) ||
        !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(hover: hover)').matches);
      return `<div class="note-item note-card ${active ? 'active' : ''}" draggable="${!touchPrimary}" data-note-id="${global.BN_SEARCH.escapeHtml(note.id)}"${colorAttr(note.color)}>` +
        (showHead ? `<div class="note-card-head">${(hasTitle || !body) ? `<span class="note-card-title-wrap">${nIcon}<span class="note-card-title">${titleHtml}</span></span>` : ''}${metaHtml ? `<span class="note-item-meta">${metaHtml}</span>` : ''}</div>` : '') +
        (snippetHtml ? `<div class="note-item-snippet">${snippetHtml}</div>` : (richBody ? `<div class="note-card-body rich">${richBody}</div>` : body ? `<div class="note-card-body">${escB(body)}</div>` : '')) +
        (chips ? `<div class="note-card-chips">${chips}</div>` : '') +
        // reminder rows always close the card, wherever the reminder was added in the note
        remsHtml +
        `</div>`;
    }
    const touchPrimaryList = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) ||
      !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(hover: hover)').matches);
    return `<div class="note-item ${active ? 'active' : ''}" draggable="${!touchPrimaryList}" data-note-id="${global.BN_SEARCH.escapeHtml(note.id)}"${colorAttr(note.color)}>` +
      `<div class="note-item-row"><span class="note-item-title-wrap">${nIcon}<span class="note-item-title">${titleHtml}</span></span>` +
      `${metaHtml ? `<span class="note-item-meta">${metaHtml}</span>` : ''}</div>` +
      `${snippetHtml ? `<div class="note-item-snippet">${snippetHtml}</div>` : ''}</div>`;
  }

  // Shared drop actions (mouse HTML5 drag & drop and touch long-press drag use the same rules)
  function finishSidebarDrop() {
    dragPayload = null;
    renderSidebar(); updateCanvasChips(); renderInlineTagBar();
  }
  function dropOnGroupHeader(gid, relY) {
    if (!dragPayload) return;
    if (dragPayload.kind === 'note') {
      const movedFromCloudToLocal = global.BN_STORAGE.moveNoteToGroup(dragPayload.id, gid);
      if (movedFromCloudToLocal) showMiniPopup(t('appName'), t('localFileMovedToast'), 'info');
      scheduleEditSync();
    } else if (dragPayload.kind === 'group' && dragPayload.id !== gid && gid !== global.BN_STORAGE.ROOT_GROUP_ID) {
      const pos = relY <= 0.25 ? 'above' : relY >= 0.75 ? 'below' : 'inside';
      global.BN_STORAGE.moveGroup(dragPayload.id, gid, pos);
      scheduleEditSync();
    }
    finishSidebarDrop();
  }
  function dropOnNoteItem(nid, pos) {
    if (!dragPayload || dragPayload.kind !== 'note' || dragPayload.id === nid) { dragPayload = null; return; }
    const movedToLocal = global.BN_STORAGE.reorderNote(dragPayload.id, nid, pos);
    if (movedToLocal) showMiniPopup(t('appName'), t('localFileMovedToast'), 'info');
    scheduleEditSync();
    finishSidebarDrop();
  }

  // Touch screens (APK, phones, tablets): press and hold a note or group ~0.4 s, then drag it.
  // Releasing without moving opens the usual context menu instead.
  const TOUCH_DRAG_HOLD_MS = 420;
  function bindTouchLongPressDrag(listEl, clearDropMarks) {
    listEl.querySelectorAll('[data-note-id], [data-group-header]').forEach((el) => {
      const isGroup = el.hasAttribute('data-group-header');
      if (isGroup && el.getAttribute('data-can-drag') !== '1') return;
      const id = isGroup ? el.getAttribute('data-group-header') : el.getAttribute('data-note-id');
      // On Android tablets, Chromium hijacks HTML5 draggable="true" on touch and fires touchcancel,
      // killing both touch drag and long-press menu. Enable HTML5 draggable only for mouse pointers.
      el.addEventListener('pointerdown', (pe) => {
        el.draggable = (pe.pointerType === 'mouse');
      }, { passive: true });
      let timer = 0, sx = 0, sy = 0, armed = false, moved = false, ghost = null, gx = 0, gy = 0, lastX = 0, lastY = 0, scrollRaf = 0;
      let target = null, targetPos = '';
      const scroller = () => $('sidebarTree') || listEl;
      const cleanup = () => {
        if (timer) { clearTimeout(timer); timer = 0; }
        if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = 0; }
        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
        ghost = null;
        el.classList.remove('dragging', 'touch-drag-source');
        document.body.classList.remove('touch-dragging');
        clearDropMarks();
        armed = false; target = null; targetPos = '';
        setTimeout(() => { touchDragActive = false; }, 60);
      };
      const markTarget = (x, y) => {
        clearDropMarks();
        target = null; targetPos = '';
        const under = document.elementFromPoint(x, y);
        const hit = under && under.closest ? under.closest('[data-note-id], [data-group-header]') : null;
        if (!hit || hit === el || !listEl.contains(hit)) return;
        const r = hit.getBoundingClientRect();
        const relY = (y - r.top) / Math.max(1, r.height);
        if (hit.hasAttribute('data-group-header')) {
          const pos = dragPayload.kind === 'note' || (relY > 0.25 && relY < 0.75) ? 'inside' : (relY <= 0.25 ? 'above' : 'below');
          hit.classList.add('drag-over-' + pos);
          target = hit; targetPos = String(relY);
        } else if (dragPayload.kind === 'note') {
          const pos = relY < 0.5 ? 'above' : 'below';
          hit.classList.add('drag-over-' + pos);
          target = hit; targetPos = pos;
        }
      };
      const autoScroll = () => {
        scrollRaf = 0;
        if (!armed) return;
        const sc = scroller(); const r = sc.getBoundingClientRect();
        let dy = 0;
        if (lastY < r.top + 48) dy = -10; else if (lastY > r.bottom - 48) dy = 10;
        if (dy) { sc.scrollTop += dy; markTarget(lastX, lastY); scrollRaf = requestAnimationFrame(autoScroll); }
      };
      el.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        el.draggable = false;
        // Suppress native WebView contextmenu BEFORE the hold timer fires so mobile never pops
        // the context menu simultaneously with dragging.
        suppressContextMenuUntil = Date.now() + 2500;
        sx = lastX = e.touches[0].clientX; sy = lastY = e.touches[0].clientY; moved = false; armed = false;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = 0;
          if (!el.isConnected || el.offsetParent === null) { cleanup(); return; }
          const r = el.getBoundingClientRect();
          if (r.width < 10 || r.height < 10) { cleanup(); return; }
          closeContextMenu();
          armed = true; touchDragActive = true;
          activeTouchDragCleanup = cleanup;
          suppressContextMenuUntil = Date.now() + 2500;
          dragPayload = { kind: isGroup ? 'group' : 'note', id };
          gx = sx - r.left; gy = sy - r.top;
          ghost = el.cloneNode(true);
          ghost.classList.add('touch-drag-ghost');
          ghost.removeAttribute('data-note-id'); ghost.removeAttribute('data-group-header');
          ghost.style.width = r.width + 'px';
          ghost.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
          document.body.appendChild(ghost);
          el.classList.add('dragging', 'touch-drag-source');
          document.body.classList.add('touch-dragging');
          hapticFeedback('grab');
        }, TOUCH_DRAG_HOLD_MS);
      }, { passive: true });
      el.addEventListener('touchmove', (e) => {
        if (!e.touches || !e.touches.length) return;
        const x = e.touches[0].clientX, y = e.touches[0].clientY;
        if (!armed) {
          if (timer && Math.hypot(x - sx, y - sy) > 10) { clearTimeout(timer); timer = 0; }
          return;
        }
        if (e.cancelable) e.preventDefault();
        suppressContextMenuUntil = Date.now() + 2500;
        closeContextMenu();
        lastX = x; lastY = y;
        if (Math.hypot(x - sx, y - sy) > 6) moved = true;
        if (ghost) ghost.style.transform = `translate(${Math.round(x - gx)}px, ${Math.round(y - gy)}px)`;
        markTarget(x, y);
        if (!scrollRaf) scrollRaf = requestAnimationFrame(autoScroll);
      }, { passive: false });
      el.addEventListener('touchend', (e) => {
        if (timer) { clearTimeout(timer); timer = 0; }
        if (!armed) return;
        if (e.cancelable) e.preventDefault(); // no click after a drag
        const dropTarget = target, dropPos = targetPos, wasMoved = moved;
        const ex = lastX, ey = lastY;
        cleanup();
        if (!wasMoved) {
          dragPayload = null;
          suppressContextMenuUntil = Date.now() + 600;
          const fakeEv = { clientX: ex, clientY: ey, preventDefault() {}, stopPropagation() {} };
          if (isGroup) openGroupContextMenu(fakeEv, id, true); else openNoteContextMenu(fakeEv, id, true);
          return;
        }
        suppressContextMenuUntil = Date.now() + 800;
        closeContextMenu();
        if (!dropTarget) { dragPayload = null; return; }
        if (dropTarget.hasAttribute('data-group-header')) dropOnGroupHeader(dropTarget.getAttribute('data-group-header'), Number(dropPos));
        else dropOnNoteItem(dropTarget.getAttribute('data-note-id'), dropPos);
      }, { passive: false });
      el.addEventListener('touchcancel', () => { if (armed) dragPayload = null; cleanup(); }, { passive: true });
    });
  }

  function bindSidebarTreeEvents(listEl) {
    const clearDropMarks = () => listEl.querySelectorAll('.drag-over-above,.drag-over-below,.drag-over-inside').forEach((x) => x.classList.remove('drag-over-above', 'drag-over-below', 'drag-over-inside'));

    // Group headers: click collapse, right-click context menu, drag & drop
    listEl.querySelectorAll('[data-group-header]').forEach((hdr) => {
      const gid = hdr.getAttribute('data-group-header');
      if (gid === global.BN_STORAGE.ROOT_GROUP_ID) {
        // "Notes" header: dropping a note here takes it out of its group
        hdr.addEventListener('dragover', (ev) => {
          if (!dragPayload || dragPayload.kind !== 'note') return;
          ev.preventDefault(); clearDropMarks(); hdr.classList.add('drag-over-inside');
        });
        hdr.addEventListener('dragleave', () => hdr.classList.remove('drag-over-inside'));
        hdr.addEventListener('drop', (ev) => {
          ev.preventDefault();
          if (dragPayload && dragPayload.kind === 'note') dropOnGroupHeader(gid, 0.5); else { dragPayload = null; clearDropMarks(); }
        });
        return;
      }
      hdr.addEventListener('click', () => { selectedGroupId = gid; global.BN_STORAGE.toggleGroupCollapsed(gid); renderSidebar(); });
      hdr.addEventListener('contextmenu', (ev) => {
        if (touchDragActive || Date.now() < suppressContextMenuUntil) { ev.preventDefault(); return; }
        openGroupContextMenu(ev, gid);
      });

      hdr.addEventListener('dragstart', (ev) => {
        dragPayload = { kind: 'group', id: gid };
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', 'group:' + gid);
      });
      hdr.addEventListener('dragend', () => { dragPayload = null; clearDropMarks(); });
      hdr.addEventListener('dragover', (ev) => {
        if (!dragPayload) return;
        ev.preventDefault(); clearDropMarks();
        const rect = hdr.getBoundingClientRect();
        const relY = (ev.clientY - rect.top) / rect.height;
        if (dragPayload.kind === 'note' || (relY > 0.25 && relY < 0.75)) hdr.classList.add('drag-over-inside');
        else if (relY <= 0.25) hdr.classList.add('drag-over-above');
        else hdr.classList.add('drag-over-below');
      });
      hdr.addEventListener('dragleave', () => hdr.classList.remove('drag-over-above', 'drag-over-below', 'drag-over-inside'));
      hdr.addEventListener('drop', (ev) => {
        ev.preventDefault();
        if (!dragPayload) return;
        const rect = hdr.getBoundingClientRect();
        dropOnGroupHeader(gid, (ev.clientY - rect.top) / rect.height);
      });
    });

    // Note items: select, context menu, drag & drop reordering
    listEl.querySelectorAll('[data-note-id]').forEach((item) => {
      const nid = item.getAttribute('data-note-id');
      item.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('[data-relock-note]')) {
          ev.stopPropagation();
          playPixelBlurRelockAnimation(nid);
          return;
        }
        handleSelectNote(nid);
      });
      item.addEventListener('contextmenu', (ev) => {
        if (touchDragActive || Date.now() < suppressContextMenuUntil) { ev.preventDefault(); return; }
        openNoteContextMenu(ev, nid);
      });

      item.addEventListener('dragstart', (ev) => {
        dragPayload = { kind: 'note', id: nid };
        item.classList.add('dragging');
        ev.dataTransfer.effectAllowed = 'move';
        ev.dataTransfer.setData('text/plain', 'note:' + nid);
      });
      item.addEventListener('dragend', () => { item.classList.remove('dragging'); dragPayload = null; clearDropMarks(); });
      item.addEventListener('dragover', (ev) => {
        if (!dragPayload || dragPayload.kind !== 'note' || dragPayload.id === nid) return;
        ev.preventDefault(); clearDropMarks();
        const rect = item.getBoundingClientRect();
        item.classList.add(ev.clientY < rect.top + rect.height / 2 ? 'drag-over-above' : 'drag-over-below');
      });
      item.addEventListener('dragleave', () => item.classList.remove('drag-over-above', 'drag-over-below'));
      item.addEventListener('drop', (ev) => {
        ev.preventDefault();
        if (!dragPayload || dragPayload.kind !== 'note' || dragPayload.id === nid) return;
        const rect = item.getBoundingClientRect();
        dropOnNoteItem(nid, ev.clientY < rect.top + rect.height / 2 ? 'above' : 'below');
      });
    });

    bindTouchLongPressDrag(listEl, clearDropMarks);

    if ($('btnSidebarNewNote')) $('btnSidebarNewNote').addEventListener('click', () => createAndOpenNewNote());
    if ($('btnToggleNotesSection')) {
      $('btnToggleNotesSection').addEventListener('click', () => {
        const st = global.BN_STORAGE.getState(); st.notesCollapsed = !st.notesCollapsed; global.BN_STORAGE.persist(); renderSidebar();
      });
      $('btnToggleNotesSection').addEventListener('contextmenu', (ev) => openSectionIconMenu(ev, 'notes'));
    }
    // Calendar header folds the section like Notes and Compare; the ↗ button in it opens the calendar
    if ($('btnToggleCalendarSection')) {
      $('btnToggleCalendarSection').addEventListener('click', () => {
        const st = global.BN_STORAGE.getState(); st.calendarCollapsed = !st.calendarCollapsed; global.BN_STORAGE.persist(); renderSidebar();
      });
      $('btnToggleCalendarSection').addEventListener('contextmenu', (ev) => openSectionIconMenu(ev, 'calendar'));
    }
    if ($('btnOpenCalendar')) $('btnOpenCalendar').addEventListener('click', (ev) => { ev.stopPropagation(); openCalendarView(); });
    listEl.querySelectorAll('[data-cal-day]').forEach((el) => el.addEventListener('click', () => openCalendarView(el.getAttribute('data-cal-day'))));
    if ($('btnSidebarNewReminder')) $('btnSidebarNewReminder').addEventListener('click', () => { openCalendarView(); global.BN_CALENDAR.openEditor(null); });
    if ($('btnSidebarNewGroup')) $('btnSidebarNewGroup').addEventListener('click', (ev) => { ev.stopPropagation(); openCreateGroupDialog(null); });
    if ($('btnToggleCompareSection')) {
      $('btnToggleCompareSection').addEventListener('click', () => {
        const state = global.BN_STORAGE.getState(); state.compareCollapsed = !state.compareCollapsed; global.BN_STORAGE.persist(); renderSidebar();
      });
      $('btnToggleCompareSection').addEventListener('contextmenu', (ev) => openSectionIconMenu(ev, 'compare'));
    }
    if ($('btnSidebarNewCompare')) $('btnSidebarNewCompare').addEventListener('click', (ev) => {
      ev.stopPropagation();
      global.BN_STORAGE.createCompareJob({ kind: 'notes', title: t('newCompare') });
      showActiveCompare();
    });
    listEl.querySelectorAll('[data-cmp-id]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-cmp-close]')) return;
        global.BN_STORAGE.selectCompareJob(el.getAttribute('data-cmp-id'));
        showActiveCompare();
      });
      el.addEventListener('contextmenu', (ev) => {
        if (ev.target.closest('[data-cmp-close]')) return;
        openCompareJobContextMenu(ev, el.getAttribute('data-cmp-id'));
      });
    });
    listEl.querySelectorAll('[data-cmp-close]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeCompareJobWithConfirm(btn.getAttribute('data-cmp-close'));
      });
    });
    if ($('btnToggleArchiveSection')) $('btnToggleArchiveSection').addEventListener('click', () => {
      const state = global.BN_STORAGE.getState(); state.archiveCollapsed = !state.archiveCollapsed; global.BN_STORAGE.persist(); renderSidebar();
    });
  }

  // A new or chosen comparison opens straight away, like a new note or the calendar: on phones the
  // sidebar closes so the comparison is on screen; the Compare section is expanded so its entry shows
  function showActiveCompare() {
    selectedGroupId = null;
    const st = global.BN_STORAGE.getState();
    if (st.compareCollapsed) { st.compareCollapsed = false; global.BN_STORAGE.persist(); }
    renderSidebar(); renderActiveWorkspace(false);
    if (isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
  }

  async function handleSelectNote(id) {
    // Clicking the note that is already open scrolls it back to the top
    const st0 = global.BN_STORAGE.getState();
    if (id && st0.activeNoteId === id && !global.BN_STORAGE.getActiveCompareJob() && st0.activeView !== 'calendar') {
      const sc = $('editorScroll');
      if (sc) { try { sc.scrollTo({ top: 0, behavior: document.body.classList.contains('anim-off') ? 'auto' : 'smooth' }); } catch (_) { sc.scrollTop = 0; } }
      if (isPhoneLayout() && !st0.sidebarCollapsed) toggleSidebar();
      return;
    }
    global.BN_STORAGE.selectCompareJob(null);
    const note = global.BN_STORAGE.selectNote(id, true);
    if (!note) return;
    selectedGroupId = null;
    let stillExists = false;
    selectingNote++;
    try { stillExists = await verifySingleLocalFile(note); } finally { selectingNote--; }
    if (!stillExists) return;
    renderSidebar(); renderActiveWorkspace(true);
    if (isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
  }

  // Where "New Note" goes: the group the user clicked, else the group of the open note, else right under
  // "Notes" (no group) — e.g. when the calendar or a comparison is open or nothing is selected
  function newNoteTargetGroup() {
    const S = global.BN_STORAGE, st = S.getState();
    if (selectedGroupId && S.getGroupById(selectedGroupId)) return selectedGroupId;
    const inNotes = !S.getActiveCompareJob() && st.activeView !== 'calendar';
    const cur = inNotes ? S.getActiveNote() : null;
    if (cur && !cur.archived && cur.groupId && cur.groupId !== S.LOCAL_GROUP_ID && S.getGroupById(cur.groupId)) return cur.groupId;
    return S.ROOT_GROUP_ID;
  }

  function createAndOpenNewNote(groupId) {
    const target = groupId || newNoteTargetGroup();
    global.BN_STORAGE.selectCompareJob(null);
    const grp = global.BN_STORAGE.getGroupById(target);
    if (grp && grp.collapsed && target !== global.BN_STORAGE.ROOT_GROUP_ID) global.BN_STORAGE.toggleGroupCollapsed(target);
    if (global.BN_STORAGE.getState().notesCollapsed) global.BN_STORAGE.getState().notesCollapsed = false;
    global.BN_STORAGE.createNote({ title: '', content: '', groupId: target, select: true });
    selectedGroupId = null;
    renderSidebar(); renderActiveWorkspace(true);
    // Mobile / narrow: the sidebar covers the canvas, so close it and drop the user straight into the new note
    if (isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
    $('noteTitleInput').focus();
    scheduleEditSync();
  }

  // Topbar: actions collapse into "⋯" when they no longer fit (or narrow windows <= 600px),
  // and the note title centers cleanly inside whatever horizontal space is actually visible.
  const TOPBAR_MIN_TITLE_PX = 165;
  function applyTopbarTitleBoundsNow() {
    const tb = $('canvasTopbar'); if (!tb) return;
    const state = global.BN_STORAGE.getState();
    const isCoarse = !!(window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches);
    const hasOpenPopup = tb.classList.contains('force-visible') || tb.classList.contains('mobile-actions-open') || tb.classList.contains('io-open') || tb.classList.contains('style-open') || tb.classList.contains('emoji-open');
    const buttonsHidden = !!state.sidebarCollapsed && !isCoarse && !topbarHovered && !hasOpenPopup && !tb.matches(':focus-within');
    if (buttonsHidden) {
      tb.style.setProperty('--topbar-title-left', '48px');
      tb.style.setProperty('--topbar-title-right', '48px');
      return;
    }
    const leftEl = tb.querySelector('.canvas-topbar-left');
    const rightEl = tb.querySelector('.canvas-topbar-right');
    const leftPad = state.sidebarCollapsed ? 48 : 8;
    const leftBound = Math.max(leftPad, (leftEl ? leftEl.offsetWidth : 0) + 16);
    const rightBound = Math.max(20, (rightEl ? rightEl.offsetWidth : 0) + 18);
    tb.style.setProperty('--topbar-title-left', leftBound + 'px');
    tb.style.setProperty('--topbar-title-right', rightBound + 'px');
  }
  function updateTopbarTitleBounds(immediate) {
    if (titleBoundsTimer) { clearTimeout(titleBoundsTimer); titleBoundsTimer = null; }
    if (immediate === true) { applyTopbarTitleBoundsNow(); return; }
    titleBoundsTimer = setTimeout(() => { titleBoundsTimer = null; applyTopbarTitleBoundsNow(); }, TITLE_CENTER_DELAY_MS);
  }
  function updateTopbarCompaction(immediate) {
    const tb = $('canvasTopbar'); if (!tb || tb.offsetParent === null) return;
    const state = global.BN_STORAGE.getState();
    const wasCompact = tb.classList.contains('actions-compact');
    const wasOpen = tb.classList.contains('mobile-actions-open');
    tb.classList.remove('actions-compact', 'mobile-actions-open');
    const cs = getComputedStyle(tb);
    const avail = tb.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const gap = parseFloat(cs.columnGap) || 0;
    const left = tb.querySelector('.canvas-topbar-left'), right = tb.querySelector('.canvas-topbar-right');
    const leftW = Math.max(left ? left.offsetWidth : 0, state.sidebarCollapsed ? 44 : 0);
    const needed = leftW + (right ? right.offsetWidth : 0) + TOPBAR_MIN_TITLE_PX + gap * 2;
    // Desktop app and wide (mouse) browsers: the actions always sit behind "⋯" (tap to open, tap
    // again to close, or they close by themselves after 5 s). Touch screens keep the measured layout.
    const finePointer = !(window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches);
    const compact = finePointer || !!global.BN_BRIDGE.isDesktop || needed > avail || avail <= 545;
    tb.classList.toggle('actions-compact', compact);
    if (compact && wasCompact && wasOpen) tb.classList.add('mobile-actions-open');
    else if (wasOpen) clearMobileActionsAutoClose();
    const tgl = $('btnMobileActionsToggle');
    if (tgl) tgl.textContent = tb.classList.contains('mobile-actions-open') ? '✕' : '⋯';
    fitOpenTopbarActions();
    updateTopbarTitleBounds(immediate);
    updateCanvasDatesCompact();
  }
  // Opened "⋯" bar: closes by itself after 5 s (countdown restarts on taps inside it,
  // and waits while one of its menus is open), and never runs past the right screen edge.
  const MOBILE_ACTIONS_AUTO_CLOSE_MS = 5000;
  let mobileActionsTimer = null;
  function clearMobileActionsAutoClose() { if (mobileActionsTimer) { clearTimeout(mobileActionsTimer); mobileActionsTimer = null; } }
  function scheduleMobileActionsAutoClose() {
    clearMobileActionsAutoClose();
    mobileActionsTimer = setTimeout(() => {
      mobileActionsTimer = null;
      const tb = $('canvasTopbar');
      if (!tb || !tb.classList.contains('mobile-actions-open')) return;
      const subMenuOpen = tb.classList.contains('io-open') || tb.classList.contains('style-open') || tb.classList.contains('emoji-open');
      if (subMenuOpen) { scheduleMobileActionsAutoClose(); return; }
      setMobileActionsOpen(false);
    }, MOBILE_ACTIONS_AUTO_CLOSE_MS);
  }
  function setMobileActionsOpen(open) {
    const tb = $('canvasTopbar'); if (!tb) return;
    tb.classList.toggle('mobile-actions-open', !!open);
    const tgl = $('btnMobileActionsToggle');
    if (tgl) tgl.textContent = open ? '✕' : '⋯';
    if (open) scheduleMobileActionsAutoClose(); else clearMobileActionsAutoClose();
    fitOpenTopbarActions();
    updateTopbarTitleBounds();
  }
  function fitOpenTopbarActions() {
    const tb = $('canvasTopbar'); if (!tb) return;
    const right = tb.querySelector('.canvas-topbar-right'); if (!right) return;
    tb.classList.remove('actions-shifted', 'actions-tight');
    right.style.removeProperty('right');
    if (!tb.classList.contains('mobile-actions-open')) return;
    const cs = getComputedStyle(tb);
    const padR = parseFloat(cs.paddingRight) || 12, padL = parseFloat(cs.paddingLeft) || 12;
    const tbRect = tb.getBoundingClientRect();
    const innerRight = tbRect.right - padR, innerLeft = tbRect.left + padL;
    const r = right.getBoundingClientRect();
    if (r.right <= innerRight + 0.5) return;            // already fits
    // Slide the whole group left so the last button keeps the normal right margin
    tb.classList.add('actions-shifted');
    right.style.right = padR + 'px';
    // Still wider than the bar? tighten button padding/gaps so every button stays on screen
    if (right.getBoundingClientRect().left < innerLeft - 0.5) tb.classList.add('actions-tight');
  }

  function initTopbarCompaction() {
    const tb = $('canvasTopbar'); if (!tb) return;
    tb.addEventListener('pointerenter', () => { topbarHovered = true; updateTopbarTitleBounds(); });
    tb.addEventListener('pointerleave', () => { topbarHovered = false; updateTopbarTitleBounds(); });
    tb.addEventListener('focusin', () => updateTopbarTitleBounds());
    tb.addEventListener('focusout', () => setTimeout(() => updateTopbarTitleBounds(), 20));
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => updateTopbarCompaction()).observe(tb);
    window.addEventListener('resize', () => updateTopbarCompaction());
    updateTopbarCompaction(true);
  }

  function openCalendarView(day) {
    selectedGroupId = null;
    global.BN_STORAGE.openCalendar();
    if (day) global.BN_CALENDAR.showDay(day);
    renderSidebar(); renderActiveWorkspace(false);
    if (isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
  }

  function renderActiveWorkspace(animate) {
    const cmpJob = global.BN_STORAGE.getActiveCompareJob();
    const cmpView = $('compareView'), edScroll = $('editorScroll'), topbar = $('canvasTopbar');
    const calView = $('calendarView');
    const calOn = !cmpJob && global.BN_STORAGE.getState().activeView === 'calendar' && calView && global.BN_CALENDAR;
    if (calView) calView.classList.toggle('active', !!calOn);
    if (calOn) {
      if (cmpView) cmpView.classList.remove('active');
      edScroll.style.display = 'none';
      topbar.style.display = 'none';
      if (global.BN_TYPE) global.BN_TYPE.apply();
      global.BN_CALENDAR.render();
      return;
    }
    if (cmpJob && cmpView) {
      edScroll.style.display = 'none';
      topbar.style.display = 'none';
      cmpView.classList.add('active');
      if (global.BN_TYPE) global.BN_TYPE.apply();
      global.BN_COMPARE.renderCompareView(cmpJob, compareCallbacks());
    } else {
      if (cmpView) cmpView.classList.remove('active');
      edScroll.style.display = 'flex';
      topbar.style.display = 'flex';
      loadActiveNoteIntoEditor(animate);
    }
    refreshViewSearchHighlights();
  }

  function compareCallbacks() {
    return {
      // Search box text is marked in the compare body too (headers/buttons skipped)
      onRendered: (container) => { global.BN_SEARCH.highlightRoot('compare', container.querySelector('#compareBodyScroll'), searchQuery, -1); updateSearchNav(); },
      onTitleChanged: renderSidebar,
      onNoteMutated: () => { renderSidebar(); scheduleEditSync(); },
      onToast: (fname) => showMiniPopup(t('appName'), t('fileSavedToast') + (fname ? ` (${fname})` : ''), 'info'),
      onEditProtected: (note) => editBlocked(note),
      onOpenInlineFileDiff: (relPath, leftText, rightText) => openInlineFileDiffModal(relPath, leftText, rightText),
      onSaveDraftAs: (note, content) => exportSingleNote(Object.assign({}, note, { content }), (note.fileExt || '.txt').replace(/^\./, '') || 'txt'),
      // Compare edits live in drafts; ask before a side with unsaved draft changes is replaced
      onConfirmUnsaved: ({ name, onSave, onSaveAs, onDiscard }) => {
        openConfirmDialog({
          title: t('cmpUnsavedTitle'),
          body: t('cmpUnsavedBody', { name }),
          buttons: [
            { label: t('cancel') },
            { label: t('cmpUnsavedSave'), variant: 'primary', onClick: () => { Promise.resolve(onSave()).then(() => renderSidebar()); } },
            { label: t('cmpUnsavedSaveAs'), onClick: () => { Promise.resolve(onSaveAs()).then(() => renderSidebar()); } },
            { label: t('cmpUnsavedDiscard'), variant: 'danger', onClick: () => { onDiscard(); renderSidebar(); } }
          ]
        });
      }
    };
  }

  function openInlineFileDiffModal(relPath, leftText, rightText) {
    const rows = global.BN_COMPARE.computeLineDiff(leftText, rightText, {});
    const esc = global.BN_SEARCH.escapeHtml;
    let bodyHtml;
    if (global.BN_COMPARE.isCsvExt && global.BN_COMPARE.isCsvExt(relPath)) {
      const delim = String(relPath || '').toLowerCase().endsWith('.tsv') ? '\t' : ',';
      bodyHtml = global.BN_COMPARE.renderCsvDiffTable(rows, -1, delim, '', '', false);
    } else {
      const trs = rows.map((r) => `<tr class="diff-row-${r.type}"><td class="diff-ln">${r.lIdx >= 0 ? r.lIdx + 1 : ''}</td><td class="diff-left">${esc(r.left)}</td><td class="diff-ln">${r.rIdx >= 0 ? r.rIdx + 1 : ''}</td><td class="diff-right">${esc(r.right)}</td></tr>`).join('');
      bodyHtml = `<table class="diff-table"><tbody>${trs}</tbody></table>`;
    }
    $('confirmModal').innerHTML = `<div class="modal-dialog wide"><div class="modal-header"><h3 class="modal-title" style="font-family:var(--font-mono);font-size:14px;">🔍 ${esc(relPath)}</h3><button type="button" class="icon-btn" id="btnCloseInlineDiff">✕</button></div><div class="modal-body" style="padding:0;"><div style="max-height:66vh;overflow:auto;">${bodyHtml}</div></div></div>`;
    $('btnCloseInlineDiff').addEventListener('click', () => closeModal('confirmModal'));
    openModal('confirmModal');
  }

  function getFileExtLower(name) {
    const s = String(name || '').trim();
    const dot = s.lastIndexOf('.');
    return dot !== -1 ? s.slice(dot).toLowerCase() : '';
  }

  function formatNoteDateTime(iso, canvasLine) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const pad = (n) => String(n).padStart(2, '0');
    // Phone-sized UI: no seconds, so dates + format info fit on one line
    const secs = (canvasLine && isCompactUi()) ? '' : `:${pad(d.getSeconds())}`;
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}${secs}`;
  }

  function updateCanvasDatesCompact() {
    const el = $('canvasDates'), pane = $('canvasPane'), tel = $('canvasTelemetry');
    if (!el || !pane) return;
    el.classList.remove('dates-compact', 'dates-stacked');
    if (!el.textContent) return;
    const paneW = pane.clientWidth || window.innerWidth;
    const telW = tel ? tel.offsetWidth : 190;
    // margins left/right + a visible gap between dates and format info (tighter on the phone app)
    const maxSameLineW = paneW - telW - (isCompactUi() ? 28 : 52);
    if (paneW <= 760 || el.scrollWidth > maxSameLineW) {
      el.classList.add('dates-compact');
    }
    if (el.scrollWidth > maxSameLineW) {
      el.classList.add('dates-stacked');
    }
  }

  function updateCanvasDates() {
    const el = $('canvasDates'); if (!el) return;
    const note = global.BN_STORAGE.getActiveNote();
    if (!note) { el.innerHTML = ''; return; }
    const esc = global.BN_SEARCH.escapeHtml;
    el.innerHTML =
      `<span class="canvas-date-part"><span class="canvas-date-lbl">${esc(t('noteCreatedLabel'))}: </span>${esc(formatNoteDateTime(note.createdAt, true))}</span>` +
      `<span class="canvas-date-sep"> / </span>` +
      `<span class="canvas-date-part"><span class="canvas-date-lbl">${esc(t('noteModifiedLabel'))}: </span>${esc(formatNoteDateTime(note.updatedAt, true))}</span>`;
    updateCanvasDatesCompact();
  }

  function renderNoteGrid() {
    const container = $('noteGridSection'), real = global.BN_STORAGE.getActiveNote();
    if (!container || !global.BN_OFFICE) return;
    // Edit-protected: the table is drawn from a copy (the grid code edits its note in place) and is read-only
    const locked = !!(real && real.protectEdit && real.grid);
    const note = locked ? Object.assign({}, real, { grid: JSON.parse(JSON.stringify(real.grid)) }) : real;
    global.BN_OFFICE.renderGrid(container, note, {
      t,
      onGridChanged: (grid, viewOnly) => {
        if (!note) return;
        if (locked) { if (!viewOnly) { editBlocked(real); renderNoteGrid(); } return; }
        if (viewOnly) {
          global.BN_STORAGE.persist();
          return;
        }
        global.BN_STORAGE.updateNote(note.id, { grid });
        updateCanvasDates();
        saveLocalFileSmart(note, true);
        scheduleEditSync();
        if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
        noteHistoryRecordSoon(note.id);
      },
      onExport: (fmt) => exportSingleNote(note, fmt),
      // The × on a table placed in the text: removes it right away, like the todo / timeline cards
      onRemoveGridNow: () => {
        if (!note || editBlocked(real)) return;
        global.BN_STORAGE.updateNote(note.id, { grid: null });
        removeGridAnchorLines(-1); // the "/grid" line and the empty lines it reserved
        renderNoteGrid(); updateCanvasDates(); scheduleEditSync();
        if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
        noteHistoryRecordSoon(note.id);
      },
      onRenameSheet: (sheetIdx, curName, done) => {
        if (!note || !note.grid || editBlocked(real)) return;
        const host = $('confirmModal');
        host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('gridRenameSheetPrompt')}</h3><button type="button" class="icon-btn" id="btnCloseRenSh">✕</button></div><div class="modal-body"><input id="renSheetInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(curName || '')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRenSh">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRenSh">${t('save')}</button></div></div>`;
        const commit = () => {
          const v = $('renSheetInput').value.trim();
          if (v && note.grid.sheets[sheetIdx]) {
            note.grid.sheets[sheetIdx].name = v;
            global.BN_STORAGE.updateNote(note.id, { grid: note.grid });
            updateCanvasDates(); scheduleEditSync(); done();
          }
          closeModal('confirmModal');
        };
        $('btnCloseRenSh').addEventListener('click', () => closeModal('confirmModal'));
        $('btnCancelRenSh').addEventListener('click', () => closeModal('confirmModal'));
        $('btnSaveRenSh').addEventListener('click', commit);
        $('renSheetInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
        openModal('confirmModal'); setTimeout(() => { $('renSheetInput').focus(); $('renSheetInput').select(); }, 40);
      }
    });
    container.classList.toggle('grid-protected', locked);
    // A table with a "/grid" line waits hidden until it is placed there (no flash above the text)
    container.style.visibility = (note && note.grid && gridAnchorLines().length && !container.classList.contains('grid-inline')) ? 'hidden' : '';
    if (locked) {
      container.querySelectorAll('.bn-grid-cell-input').forEach((inp) => { inp.readOnly = true; });
      ['btnGridAddRow', 'btnGridDelRow', 'btnGridAddCol', 'btnGridDelCol', 'btnGridAddSheet'].forEach((id) => { const b = container.querySelector('#' + id); if (b) b.disabled = true; });
      container.querySelectorAll('[data-sheet-del]').forEach((b) => { b.disabled = true; });
    }
  }

  function materializeBlankNote(opts) {
    const draft = global.BN_STORAGE.consumeBlankDraftStyle ? global.BN_STORAGE.consumeBlankDraftStyle() : {};
    const note = global.BN_STORAGE.createNote(Object.assign({}, draft, opts || {}, {
      groupId: (opts && opts.groupId) || newNoteTargetGroup(),
      select: true
    }));
    editorNoteId = editorShownId = note.id;
    renderSidebar(); updateCanvasChips(); updateCanvasDates();
    return note;
  }

  function resetBlankCanvasDraft() {
    const hadCustom = !!(global.BN_STORAGE.hasBlankDraftCustomizations && global.BN_STORAGE.hasBlankDraftCustomizations());
    if (global.BN_STORAGE.resetBlankDraftStyle) global.BN_STORAGE.resetBlankDraftStyle();
    closeNoteStylePopover();
    closeNoteBgPickerPopover();
    applyCanvasStyle();
    updateCanvasChips();
    if ($('noteStylePopover') && $('noteStylePopover').classList.contains('open')) renderNoteStylePopover();
    if (hadCustom) showMiniPopup(t('appName'), t('blankDraftResetToast'), 'info');
  }

  // ---- The table sits where "/grid" was written: that line is its anchor ----
  const GRID_ANCHOR_RE = /^[ \t]*\/(?:grid|table|tablo|excel)[ \t]*$/i;
  function gridAnchorLines() {
    const ta = $('noteContentInput');
    const out = [];
    String(ta ? ta.value : '').replace(/\r/g, '').split('\n').forEach((l, i) => { if (GRID_ANCHOR_RE.test(l)) out.push(i); });
    return out;
  }
  // Remove anchor lines (keepIdx stays; -1 removes all) together with the empty lines they reserved
  function removeGridAnchorLines(keepIdx) {
    const ta = $('noteContentInput');
    if (!ta || ta.readOnly) return;
    const idxs = gridAnchorLines().filter((i) => i !== keepIdx).sort((a, b) => b - a);
    idxs.forEach((i) => {
      const lines = String(ta.value || '').replace(/\r/g, '').split('\n');
      const blanks = countBlanksAfter(lines, i);
      const reserved = Math.min(blanks, gridFit.line === i ? gridFit.blanks : blanks);
      if (reserved > 0 && global.BN_EDITOR.spliceBlankLines) global.BN_EDITOR.spliceBlankLines(i + 1, reserved, 0);
      updateTimelineLineInActiveNote(i, null);
    });
    if (idxs.length) gridFit = { line: -1, h: 0, blanks: 0 };
  }
  let gridFit = { line: -1, h: 0, blanks: 0 }, gridHome = null, gridRo = null, gridPlaceRaf = 0, gridLast = null;
  function placeGridInline(mask, lineIdx, lineHeightPx) {
    const section = $('noteGridSection'), stage = $('editorStage'), layer = $('cmdRunLayer');
    if (!section || !stage) return;
    if (!gridHome) gridHome = { parent: section.parentNode, next: section.nextSibling };
    const note = global.BN_STORAGE.getActiveNote();
    if (!mask || !note || !note.grid) {
      // no anchor line: the table stays in its usual place above the text
      if (section.classList.contains('grid-inline')) {
        section.classList.remove('grid-inline');
        section.style.top = ''; section.style.left = ''; section.style.width = '';
        if (gridHome.parent) gridHome.parent.insertBefore(section, gridHome.next && gridHome.next.parentNode === gridHome.parent ? gridHome.next : $('editorBodyWrap'));
      }
      if (mask) mask.style.height = '0px';
      section.style.visibility = ''; // the editor found no usable anchor (e.g. inside a code block): show it above
      return;
    }
    if (section.parentNode !== stage) {
      const keepFocus = section.contains(document.activeElement) ? document.activeElement : null;
      stage.appendChild(section);
      if (keepFocus) keepFocus.focus();
    }
    section.classList.add('grid-inline');
    section.style.visibility = '';
    const top =(layer ? layer.offsetTop : 0) + (parseFloat(mask.style.top) || 0);
    section.style.top = Math.round(top) + 'px';
    section.style.left = (layer ? layer.offsetLeft : 0) + 'px';
    const lineMaxW = getNoteLineMaxWidth(stage.clientWidth);
    const savedW = note.grid.view && Number(note.grid.view.w);
    // While the corner is dragged the drag owns the width (re-placing here made it jump column by column)
    if (!section.classList.contains('resizing')) {
      let w = lineMaxW;
      if (!isCompactUi()) {
        if (savedW > 0) w = Math.max(240, Math.min(lineMaxW, Math.round(savedW)));
        else {
          // not resized yet: the box is as wide as its columns (a new 5-column table starts at that size)
          const tbl = section.querySelector('.bn-grid-table');
          const tw = tbl ? (parseFloat(tbl.style.width) || tbl.offsetWidth) : 0;
          if (tw > 0) w = Math.max(240, Math.min(lineMaxW, Math.ceil(tw + 20)));
        }
      }
      section.style.width = w + 'px';
    }
    initGridBoxInteractions(section);
    const h = section.offsetHeight;
    mask.style.height = Math.max(22, h) + 'px';
    gridLast = { mask, lineIdx, lh: lineHeightPx };
    if (!gridRo && typeof ResizeObserver === 'function') {
      // rows added / resized: re-place right away and reserve the right number of empty lines again
      gridRo = new ResizeObserver(() => {
        if (!section.classList.contains('grid-inline') || gridPlaceRaf) return;
        gridPlaceRaf = 1;
        Promise.resolve().then(() => {
          gridPlaceRaf = 0;
          if (gridLast && gridLast.mask && gridLast.mask.isConnected) placeGridInline(gridLast.mask, gridLast.lineIdx, gridLast.lh);
          else if (global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
        });
      });
      gridRo.observe(section);
    }
    if (h > 0 && (Math.abs(h - gridFit.h) > 2 || gridFit.line !== lineIdx)) {
      gridFit = { line: lineIdx, h, blanks: cardLinesNeeded(lineIdx, h + 6, lineHeightPx) };
      Promise.resolve().then(() => fitCardBlankLines(lineIdx, h + 6, lineHeightPx));
    }
  }

  // Move (drag the toolbar / ⠿ grip) and resize (bottom-right corner) the table like the todo / timeline cards.
  // Right-click on the toolbar brings it back to the full line width. Touch: a short hold on the toolbar picks it up.
  let gridBoxBound = false;
  function saveGridView(note, patch) {
    if (!note || !note.grid) return;
    const v = Object.assign({}, note.grid.view || {}, patch);
    Object.keys(v).forEach((k) => { if (v[k] == null) delete v[k]; });
    note.grid.view = Object.keys(v).length ? v : undefined;
    if (!note.grid.view) delete note.grid.view;
    global.BN_STORAGE.updateNote(note.id, { grid: note.grid });
    scheduleEditSync();
  }
  function initGridBoxInteractions(section) {
    if (gridBoxBound || !section) return;
    gridBoxBound = true;
    const isFree = (el) => !el.closest('button, input, select, textarea, .bn-grid-tab, .bn-grid-col-resize, .bn-grid-row-resize');
    section.addEventListener('contextmenu', (ev) => {
      if (!section.classList.contains('grid-inline') || !ev.target.closest('.bn-grid-toolbar') || !isFree(ev.target)) return;
      ev.preventDefault();
      const note = global.BN_STORAGE.getActiveNote();
      if (!note || !note.grid || editBlocked(note)) return;
      saveGridView(note, { w: 100000 }); // full line width
      // apply right away (no wait for the next redraw of the text layer)
      if (gridLast && gridLast.mask && gridLast.mask.isConnected) placeGridInline(gridLast.mask, gridLast.lineIdx, gridLast.lh);
      else if (global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });
    section.addEventListener('touchmove', (tv) => { if (section.__dragArmed && tv.cancelable) tv.preventDefault(); }, { passive: false });
    section.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || !section.classList.contains('grid-inline')) return;
      const note = global.BN_STORAGE.getActiveNote();
      if (!note || !note.grid) return;
      const sizeHandle = ev.target.closest('.bn-grid-size-handle');
      const onToolbar = !!ev.target.closest('.bn-grid-toolbar') && isFree(ev.target);
      if (!sizeHandle && !onToolbar) return;
      if (note.protectEdit) { editBlocked(note); return; }
      const lh = parseFloat(getComputedStyle($('noteContentInput')).lineHeight) || 25.5;
      const scroll = section.querySelector('.bn-grid-scroll');
      const startX = ev.clientX, startY = ev.clientY;
      if (sizeHandle) {
        ev.preventDefault(); ev.stopPropagation();
        const startW = section.offsetWidth, startH = scroll ? scroll.offsetHeight : 200;
        const maxW = getNoteLineMaxWidth(startW);
        let w = startW, h = startH;
        section.classList.add('resizing');
        const mv = (m) => {
          w = Math.max(240, Math.min(maxW, Math.round(startW + m.clientX - startX)));
          h = Math.max(80, Math.min(1400, Math.round(startH + m.clientY - startY)));
          if (!isCompactUi()) section.style.width = w + 'px';
          if (scroll) { scroll.style.height = h + 'px'; scroll.style.maxHeight = 'none'; }
        };
        const up = () => {
          window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
          section.classList.remove('resizing');
          // full line width is stored as a very large width, so it follows the window; a phone keeps its own width
          saveGridView(note, isCompactUi() ? { h } : { w: w >= maxW - 1 ? 100000 : w, h });
        };
        window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
        return;
      }
      // Move: same rules as the cards (lands right before the line under its top edge, keeps text uncovered)
      const touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
      if (!touch) ev.preventDefault();
      const layer = $('cmdRunLayer');
      const layerTop = layer ? layer.offsetTop : 0;
      const startTop = parseFloat(section.style.top) || 0;
      const fromIdx = gridFit.line >= 0 ? gridFit.line : (gridAnchorLines()[0] != null ? gridAnchorLines()[0] : -1);
      if (fromIdx < 0) return;
      let armed = !touch, dragging = false, target = fromIdx, dropLine = null, coords = null, armTimer = 0;
      if (touch) armTimer = setTimeout(() => { armTimer = 0; armed = true; section.__dragArmed = true; section.classList.add('drag-armed'); hapticFeedback('grab'); }, 320);
      const cleanup = () => {
        window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancel, true);
        if (armTimer) { clearTimeout(armTimer); armTimer = 0; }
        section.__dragArmed = false; section.classList.remove('drag-armed', 'dragging');
        if (dropLine && dropLine.parentNode) dropLine.parentNode.removeChild(dropLine);
        dropLine = null;
      };
      const mv = (m) => {
        const dx = m.clientX - startX, dy = m.clientY - startY;
        if (!armed) { if (Math.hypot(dx, dy) > 8) cleanup(); return; }
        if (!dragging) {
          if (Math.hypot(dx, dy) < 6) return;
          dragging = true;
          coords = global.BN_EDITOR.getLineCoords();
          section.classList.add('dragging');
          if (layer) { dropLine = document.createElement('div'); dropLine.className = 'bn-tl-drop-line'; layer.appendChild(dropLine); }
        }
        const cardTop = Math.max(0, startTop - layerTop + dy);
        section.style.top = Math.round(cardTop + layerTop) + 'px';
        if (coords && coords.length) {
          let best = coords[0], bestDist = Infinity;
          coords.forEach((c) => { const d = Math.abs(cardTop - c.y); if (d < bestDist) { bestDist = d; best = c; } });
          target = best.lineIdx;
          if (dropLine) dropLine.style.top = Math.max(0, Math.round(best.y)) + 'px';
        }
      };
      const up = () => {
        const was = dragging, dst = target;
        cleanup();
        if (!was) return;
        section.style.top = Math.round(startTop) + 'px';
        moveInlineCard(fromIdx, dst, { offsetHeight: section.offsetHeight + 6 }, lh);
      };
      const cancel = () => { cleanup(); section.style.top = Math.round(startTop) + 'px'; };
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', cancel, true);
    });
  }

  function createOrFocusGrid() {
    if (!global.BN_OFFICE) return;
    let note = global.BN_STORAGE.getActiveNote();
    if (!note) {
      if (!global.BN_STORAGE.isBlankCanvas()) return;
      note = materializeBlankNote({ title: '', content: '' });
    }
    if (!note.grid && editBlocked(note)) return;
    if (!note.grid) {
      global.BN_STORAGE.updateNote(note.id, { grid: global.BN_OFFICE.createDefaultGrid(t('gridSheetDefault') + '1') });
      renderNoteGrid();
      updateCanvasDates();
      scheduleEditSync();
    }
    // A note has one table: it moves to the "/grid" just written (the anchor nearest the caret); older anchors go
    const ta = $('noteContentInput');
    const anchors = gridAnchorLines();
    if (ta && anchors.length > 1) {
      const caretLine = String(ta.value || '').slice(0, ta.selectionStart || 0).split('\n').length - 1;
      let keep = anchors[0];
      anchors.forEach((i) => { if (Math.abs(i - caretLine) < Math.abs(keep - caretLine)) keep = i; });
      removeGridAnchorLines(keep);
    }
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    setTimeout(() => {
      const firstInput = $('noteGridSection') && $('noteGridSection').querySelector('.bn-grid-cell-input');
      if (firstInput) { firstInput.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); firstInput.focus(); }
    }, 160);
  }

  async function openOfficeBufferAsNote(filename, arrayBuffer, localPath, intoActiveNote) {
    if (!global.BN_OFFICE) return;
    const ext = getFileExtLower(filename);
    const baseTitle = String(filename || 'Document').replace(/\.[^.]+$/, '');
    let parsedTitle = filename || baseTitle;
    let content = '';
    let grid = null;
    let legacyWarn = false, viewOnlyNote = false;

    try {
      if (ext === '.docx') {
        const res = await global.BN_OFFICE.parseDocxBuffer(arrayBuffer, filename);
        parsedTitle = localPath ? filename : (res.title || baseTitle);
        content = res.content || '';
      } else if (ext === '.pptx') {
        const res = await global.BN_OFFICE.parsePptxBuffer(arrayBuffer, filename, t('pptxSlide'));
        parsedTitle = localPath ? filename : (res.title || baseTitle);
        content = res.content || '';
        viewOnlyNote = !!localPath;
      } else if (ext === '.odt') {
        const res = await global.BN_OFFICE.parseOdtBuffer(arrayBuffer, filename);
        parsedTitle = localPath ? filename : (res.title || baseTitle);
        content = res.content || '';
      } else if (ext === '.doc') {
        const res = global.BN_OFFICE.parseLegacyDocBuffer(arrayBuffer, filename);
        parsedTitle = localPath ? filename : (res.title || baseTitle);
        content = res.content || '';
        legacyWarn = !!res.legacyWarning;
      } else if (ext === '.xlsx') {
        grid = await global.BN_OFFICE.parseXlsxBuffer(arrayBuffer);
      } else if (ext === '.csv' || ext === '.tsv') {
        const txt = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
        grid = global.BN_OFFICE.parseCsvText(txt, ext === '.tsv' ? '\t' : undefined);
      } else if (ext === '.xls') {
        const txt = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
        if (/<table\b/i.test(txt)) {
          const doc = new DOMParser().parseFromString(txt, 'text/html');
          const rows = Array.from(doc.querySelectorAll('tr')).map((tr) =>
            Array.from(tr.querySelectorAll('th,td')).map((td) => (td.textContent || '').trim())
          );
          grid = { activeSheet: 0, sheets: [{ name: 'Sheet1', rows: rows.length ? rows : [['']] }] };
        } else {
          const res = global.BN_OFFICE.parseLegacyDocBuffer(arrayBuffer, filename);
          if (!res.content) throw new Error('Binary .xls requires .xlsx format.');
          content = res.content;
          legacyWarn = true;
        }
      }

      if (localPath && global.BN_BRIDGE.isDesktop) {
        global.BN_STORAGE.openOrCreateLocalFileNote(localPath, content, { grid, fileExt: ext });
      } else if (intoActiveNote) {
        const active = global.BN_STORAGE.getActiveNote();
        if (active && !editBlocked(active)) {
          global.BN_STORAGE.updateNote(active.id, { title: parsedTitle || active.title, content, grid, fileExt: ext });
        }
      } else {
        global.BN_STORAGE.selectCompareJob(null);
        global.BN_STORAGE.createNote({ title: parsedTitle, content, grid, groupId: global.BN_STORAGE.ROOT_GROUP_ID, isLocalOnly: true, fileExt: ext, dirty: false, select: true });
      }
      renderSidebar(); renderActiveWorkspace(true); scheduleEditSync();
      if (viewOnlyNote) showMiniPopup(t('appName'), t('officeViewOnlyNote'), 'info');
      else if (legacyWarn) showMiniPopup(t('appName'), t('officeLegacyDocNote'), 'info');
      else if (intoActiveNote) showMiniPopup(t('appName'), t('ioImportedToast'), 'info');
    } catch (err) {
      showMiniPopup(t('appName'), t('officeOpenError', { err: err.message || String(err) }), 'error');
    }
  }

  let localFileSavePending = null; // the not-yet-written save of the debounce timer
  const archiveHintShownFor = {};
  function saveLocalFileSmart(note, debounced) {
    if (!note || !note.localFilePath || !global.BN_BRIDGE.isDesktop) return Promise.resolve();
    if (note.archiveReleased) {
      // Opened from an archive and already handed back: the archiver removed its temp copy. Keep the edit in the
      // note; the next open of that file from the archiver brings it back into the file (see openLocalFile).
      if (!note.archivePending) { note.archivePending = true; global.BN_STORAGE.persist(true); }
      if (!archiveHintShownFor[note.id]) { archiveHintShownFor[note.id] = true; showMiniPopup(t('appName'), t('archiveReopenHint'), 'info'); }
      return Promise.resolve();
    }
    const run = () => {
      const ext = getFileExtLower(note.localFilePath);
      // Binary formats Byte Notes can only read: never write plain text over the original file
      if (READ_ONLY_FILE_EXTS.includes(ext)) {
        if (!archiveHintShownFor['ro_' + note.id]) { archiveHintShownFor['ro_' + note.id] = true; showMiniPopup(t('appName'), t('officeViewOnlyNote'), 'info'); }
        return Promise.resolve();
      }
      if (ext === '.xlsx' && note.grid && global.BN_OFFICE) {
        const b64 = global.BN_OFFICE.uint8ToBase64(global.BN_OFFICE.buildXlsxBytes(note.grid));
        return global.BN_BRIDGE.saveLocalFileBase64(note.localFilePath, b64).catch(() => {});
      } else if (ext === '.docx' && global.BN_OFFICE) {
        // Saving back into the opened file: no title line (it would stack up on every save and reopen)
        const b64 = global.BN_OFFICE.uint8ToBase64(global.BN_OFFICE.buildDocxBytes('', note.content, note.grid));
        return global.BN_BRIDGE.saveLocalFileBase64(note.localFilePath, b64).catch(() => {});
      } else if (ext === '.odt' && global.BN_OFFICE) {
        const b64 = global.BN_OFFICE.uint8ToBase64(global.BN_OFFICE.buildOdtBytes('', note.content));
        return global.BN_BRIDGE.saveLocalFileBase64(note.localFilePath, b64).catch(() => {});
      } else if ((ext === '.csv' || ext === '.tsv') && note.grid && global.BN_OFFICE) {
        return global.BN_BRIDGE.saveLocalFile(note.localFilePath, global.BN_OFFICE.buildCsvText(note.grid)).catch(() => {});
      }
      return global.BN_BRIDGE.saveLocalFile(note.localFilePath, note.content || '').catch(() => {});
    };
    if (debounced) {
      if (localFileSaveTimer) clearTimeout(localFileSaveTimer);
      localFileSavePending = run;
      localFileSaveTimer = setTimeout(() => { localFileSaveTimer = null; localFileSavePending = null; run(); }, 600);
      return Promise.resolve();
    }
    return run();
  }
  // Writes a still-waiting debounced save right away
  function flushLocalFileSave() {
    if (!localFileSavePending) return Promise.resolve();
    const run = localFileSavePending;
    localFileSavePending = null;
    if (localFileSaveTimer) { clearTimeout(localFileSaveTimer); localFileSaveTimer = null; }
    return run();
  }
  // The note of an opened file is done (Ctrl+S, deleted, archived, window closed): write pending edits first,
  // then tell the Windows app, so an archiver (7-Zip …) waiting on that file asks to update the archive now.
  async function releaseLocalFile(note, opts) {
    if (!note || !note.localFilePath || !global.BN_BRIDGE.isDesktop || !global.BN_BRIDGE.localFileDone) return;
    if (!(opts && opts.noSave)) await flushLocalFileSave();
    try { await global.BN_BRIDGE.localFileDone(note.localFilePath); } catch (_) {}
    markArchiveReleased(note);
  }
  // An archiver asks once per opened file (after its editor finishes) and then deletes its temp copy: later edits
  // wait in the note until the file is opened from the archive again
  function markArchiveReleased(note) {
    if (!note || !note.archiveKey || note.archiveReleased) return;
    note.archiveReleased = true;
    note.archivePending = false;
    delete archiveHintShownFor[note.id];
    global.BN_STORAGE.persist(true);
  }
  async function releaseAllLocalFiles() {
    await flushLocalFileSave();
    for (const n of global.BN_STORAGE.getState().notes) {
      if (n && n.localFilePath && !n.archiveReleased) {
        try { await global.BN_BRIDGE.localFileDone(n.localFilePath); } catch (_) {}
        markArchiveReleased(n);
      }
    }
  }
  // Opened from an archive (7-Zip …): every open extracts to a NEW temp folder. The same archive entry goes back to
  // its note; edits made after the last "update archive?" are written into the new file, so Ctrl+S asks again.
  async function rebindArchiveNote(payload) {
    const key = String(payload.archiveKey || '');
    if (!key) return false;
    const path = String(payload.path || '');
    const prev = global.BN_STORAGE.getState().notes.find((n) => !n.deleted && n.archiveKey === key && n.localFilePath && n.localFilePath.toLowerCase() !== path.toLowerCase());
    if (!prev) return false;
    if (!prev.archiveReleased) {
      // Its earlier session is still open: finish it first (the archiver may ask for that copy)
      await flushLocalFileSave();
      try { await global.BN_BRIDGE.localFileDone(prev.localFilePath); } catch (_) {}
    }
    const keepNote = !!prev.archivePending;
    prev.localFilePath = path;
    prev.archiveReleased = false;
    prev.archivePending = false;
    delete archiveHintShownFor[prev.id];
    if (!keepNote) return false; // the file content (current archive state) is loaded into the note below
    prev.deleted = false; prev.archived = false;
    global.BN_STORAGE.selectNote(prev.id, true);
    global.BN_STORAGE.persist(true);
    await saveLocalFileSmart(prev, false);
    renderSidebar(); renderActiveWorkspace(true);
    showMiniPopup(t('appName'), t('archiveReboundToast'), 'info');
    return true;
  }
  function tagArchiveNote(payload) {
    const key = String(payload.archiveKey || '');
    if (!key) return;
    const path = String(payload.path || '').toLowerCase();
    const note = global.BN_STORAGE.getState().notes.find((n) => !n.deleted && n.localFilePath && n.localFilePath.toLowerCase() === path);
    if (note && note.archiveKey !== key) { note.archiveKey = key; global.BN_STORAGE.persist(true); }
  }
  // Ctrl+S: notes save by themselves; on an opened file it writes the file now and ends the editing session
  async function handleSaveShortcut() {
    const cmpJob = global.BN_STORAGE.getActiveCompareJob();
    if (cmpJob && global.BN_COMPARE && global.BN_COMPARE.hasUnsavedDrafts(cmpJob)) {
      await global.BN_COMPARE.saveDrafts(cmpJob, compareCallbacks());
      renderSidebar(); renderActiveWorkspace(false);
      showMiniPopup(t('appName'), t('cmpDraftSavedToast'), 'info');
      return;
    }
    const note = global.BN_STORAGE.getActiveNote();
    if (note && isNoteLocked(note) && NL() && NL().hasSession(note.id)) {
      try { await sealLockedNow(note.id); } catch (_) {}
    }
    global.BN_STORAGE.persist(true);
    if (note && note.archiveReleased && global.BN_BRIDGE.isDesktop) {
      showMiniPopup(t('appName'), t('archiveReopenHint'), 'info');
    } else if (note && note.localFilePath && global.BN_BRIDGE.isDesktop) {
      await flushLocalFileSave();
      await saveLocalFileSmart(note, false);
      await releaseLocalFile(note, { noSave: true });
      showMiniPopup(t('appName'), t('fileSavedToast'), 'info');
    } else {
      showMiniPopup(t('appName'), t('noteSavedToast'), 'info');
    }
  }

  // ------------------------------------------------------------------------
  // Password-locked notes (BN_NOTELOCK): the stored body is an encrypted envelope.
  // The editor only ever sees plaintext after the password was entered on this device.
  // ------------------------------------------------------------------------
  const NL = () => global.BN_NOTELOCK;
  let lockShownNoteId = null, lockSealTimer = null, lockSealNoteId = null;
  const lockSealInFlight = new Set(), lockSealAgain = new Set(), recentSelfSealed = new Map();
  const lockAutoRelockTimers = new Map(); // noteId -> { expiresAt, timerId, tickId, waitingTyping }
  const lockNoteLastTypeAt = new Map(); // noteId -> timestamp of last active typing
  const widgetUnlockSessions = new Map(); // widgetId -> { noteId, creds, plain, expiresAt }
  const LOCK_TYPING_IDLE_MS = 4000;
  function markLockNoteTyping(noteId) {
    if (!noteId) return;
    lockNoteLastTypeAt.set(noteId, Date.now());
  }
  function isActivelyTypingLockedNote(noteId) {
    const active = global.BN_STORAGE.getActiveNote();
    if (!active || active.id !== noteId || $('noteLockGate')) return false;
    const last = lockNoteLastTypeAt.get(noteId) || 0;
    return (Date.now() - last) < LOCK_TYPING_IDLE_MS;
  }
  // Memory only: cleared when the window/app/tab is closed or reloaded
  const lockUnlockCount = new Map(), lockKeepSession = new Set(), lockRelockingIds = new Set();
  function isNoteLocked(note) { return !!(NL() && NL().isLocked(note)); }
  function plainView(note) {
    if (!isNoteLocked(note)) return note;
    const p = NL().getPlain(note);
    return p ? Object.assign({}, note, { content: p.c, richHtml: p.h, richFor: p.f || (p.h && global.BN_RICH ? global.BN_RICH.fingerprint(p.c) : '') }) : null;
  }
  function requirePlain(note) {
    const p = plainView(note);
    if (!p) showMiniPopup(t('appName'), t('lockOpenFirst'), 'info');
    return p;
  }
  function plainTextOf(note) { const p = plainView(note); return p ? (p.content || '') : ''; }
  function canLockNote(note) {
    return !!note && !note.localFilePath && !note.sourceProvider && !note.isCompare && note.id !== global.BN_STORAGE.CALENDAR_NOTE_ID;
  }
  async function sealLockedNow(noteId) {
    if (lockSealTimer && lockSealNoteId === noteId) { clearTimeout(lockSealTimer); lockSealTimer = null; }
    if (!NL() || !NL().hasSession(noteId)) return;
    if (lockSealInFlight.has(noteId)) { lockSealAgain.add(noteId); return; }
    lockSealInFlight.add(noteId);
    try {
      while (NL() && NL().hasSession(noteId)) {
        lockSealAgain.delete(noteId);
        const startGen = NL().getGen ? NL().getGen(noteId) : 0;
        const env = await NL().seal(noteId);
        const note = global.BN_STORAGE.getNoteById(noteId);
        // The password may have been removed meanwhile: never turn a plain note back into ciphertext
        if (!env || !note || !isNoteLocked(note)) break;
        const curGen = NL().getGen ? NL().getGen(noteId) : 0;
        if (curGen !== startGen) { lockSealAgain.add(noteId); continue; }
        NL().markSealed(noteId, env, startGen);
        recentSelfSealed.set(noteId, Date.now());
        global.BN_STORAGE.updateNote(noteId, { content: env, richHtml: null, richFor: '' }, { ignoreProtect: true });
        scheduleEditSync();
        if (!lockSealAgain.has(noteId)) break;
      }
    } finally {
      lockSealInFlight.delete(noteId);
    }
  }
  function scheduleLockedSeal(noteId) {
    if (lockSealTimer && lockSealNoteId !== noteId) { const prev = lockSealNoteId; clearTimeout(lockSealTimer); lockSealTimer = null; sealLockedNow(prev); }
    lockSealNoteId = noteId;
    if (lockSealTimer) clearTimeout(lockSealTimer);
    lockSealTimer = setTimeout(() => { lockSealTimer = null; sealLockedNow(noteId); }, 400);
  }
  function clearAutoRelockTimer(noteId) {
    const rec = lockAutoRelockTimers.get(noteId);
    if (rec) {
      if (rec.timerId) clearTimeout(rec.timerId);
      if (rec.tickId) clearInterval(rec.tickId);
      lockAutoRelockTimers.delete(noteId);
    }
    const pill = $('lockTimerPill');
    if (pill) pill.remove();
  }
  function renderLockCountdownPill(noteId) {
    const old = $('lockTimerPill');
    if (old) old.remove();
    const active = global.BN_STORAGE.getActiveNote();
    if (!active || active.id !== noteId || !isNoteLocked(active) || !NL() || !NL().hasSession(noteId)) return;
    const rec = lockAutoRelockTimers.get(noteId);
    if (!rec) return;
    const tagBar = $('noteTagBar');
    if (!tagBar) return;
    const pill = document.createElement('button');
    pill.id = 'lockTimerPill';
    pill.type = 'button';
    pill.className = 'lock-timer-pill';
    pill.title = t('lockRelockNow');
    const remSec = Math.max(0, Math.ceil((rec.expiresAt - Date.now()) / 1000));
    const m = Math.floor(remSec / 60), s = remSec % 60;
    pill.textContent = `🔓 ${m}:${String(s).padStart(2, '0')}`;
    if (remSec === 0 || rec.waitingTyping) pill.classList.add('expired');
    pill.addEventListener('click', () => playPixelBlurRelockAnimation(noteId));
    tagBar.appendChild(pill);
  }
  function startAutoRelockTimer(noteId, minutes, customExpiresAtMs) {
    clearAutoRelockTimer(noteId);
    const mins = Math.max(0, Number(minutes) || 0);
    if (!mins && !(customExpiresAtMs > Date.now())) return;
    const expiresAt = (customExpiresAtMs && customExpiresAtMs > Date.now()) ? customExpiresAtMs : (Date.now() + mins * 60000);
    const checkExpiry = () => {
      const rec = lockAutoRelockTimers.get(noteId);
      if (!rec) return;
      const now = Date.now();
      const pill = $('lockTimerPill');
      const active = global.BN_STORAGE.getActiveNote();
      const isShowing = !!(active && active.id === noteId && pill);
      if (now < rec.expiresAt) {
        if (isShowing) {
          const remSec = Math.max(0, Math.ceil((rec.expiresAt - now) / 1000));
          pill.textContent = `🔓 ${Math.floor(remSec / 60)}:${String(remSec % 60).padStart(2, '0')}`;
          pill.classList.remove('expired');
        }
        return;
      }
      if (isActivelyTypingLockedNote(noteId)) {
        rec.waitingTyping = true;
        if (isShowing) {
          pill.textContent = '🔓 0:00';
          pill.classList.add('expired');
        }
        return;
      }
      playPixelBlurRelockAnimation(noteId);
    };
    const delayMs = Math.max(250, expiresAt - Date.now());
    const timerId = setTimeout(checkExpiry, delayMs);
    const tickId = setInterval(checkExpiry, 1000);
    lockAutoRelockTimers.set(noteId, { expiresAt, timerId, tickId, waitingTyping: false });
  }
  function buildWidgetPlainUnlockPayload(note, plain, minutes, expiresAtMs) {
    const full = String((plain && plain.c) || '');
    let runs = [], styles = [];
    if (global.BN_RICH && plain && plain.h) {
      try { runs = global.BN_RICH.colorRuns(plain.h, full); } catch (_) { runs = []; }
      try { styles = global.BN_RICH.styleRuns ? global.BN_RICH.styleRuns(plain.h, full) : []; } catch (_) { styles = []; }
    }
    const g = (global.BN_STORAGE.getState().settings || {}).globalStyle || {};
    const eff = global.BN_STORAGE.getEffectiveStyle ? global.BN_STORAGE.getEffectiveStyle(note) : {};
    const families = String(eff.fontFamily || '').split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    const baseSize = Number(g.fontSize) || 15;
    const fontScale = note.fontSize ? Math.min(3, Math.max(0.5, Number(note.fontSize) / baseSize)) : 1;
    const mins = Math.max(0, Math.min(240, Math.round(Number(minutes) || 0)));
    return {
      noteId: note.id,
      minutes: mins,
      unlimited: mins === 0,
      expiresAtMs: mins > 0 ? (expiresAtMs || (Date.now() + mins * 60000)) : 0,
      title: note.title || '',
      content: full,
      readOnly: !!note.protectEdit,
      runs,
      styles,
      fontFamilies: families,
      fontScale: Math.round(fontScale * 1000) / 1000
    };
  }
  function syncUnlockedNoteToWidgets(noteId, minutes) {
    if (!global.BN_BRIDGE) return;
    if (global.BN_BRIDGE.isAndroid) {
      if (global.BN_WIDGETS && global.BN_WIDGETS.syncNow) global.BN_WIDGETS.syncNow(true);
      return;
    }
    if (!global.BN_BRIDGE.isDesktop || !global.BN_BRIDGE.widgetSyncUnlock) return;
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || note.deleted || !isNoteLocked(note) || !NL()) return;
    const plain = NL().getPlain(note) || (NL().getSessionPlain ? NL().getSessionPlain(noteId) : null);
    if (!plain) return;
    const rec = lockAutoRelockTimers.get(noteId);
    const mins = minutes !== undefined ? Math.max(0, Number(minutes) || 0) : (rec ? Math.max(1, Math.ceil((rec.expiresAt - Date.now()) / 60000)) : 0);
    const expiresAtMs = mins > 0 ? (rec ? rec.expiresAt : (Date.now() + mins * 60000)) : 0;
    const payload = buildWidgetPlainUnlockPayload(note, plain, mins, expiresAtMs);
    global.BN_BRIDGE.widgetSyncUnlock(payload).catch(() => {});
  }
  function syncRelockNoteToWidgets(noteId) {
    if (!global.BN_BRIDGE) return;
    if (global.BN_BRIDGE.isAndroid) {
      lockRelockingIds.add(noteId);
      if (global.BN_WIDGETS && global.BN_WIDGETS.syncNow) {
        Promise.resolve(global.BN_WIDGETS.syncNow(true)).finally(() => {
          if (!NL() || !NL().hasSession(noteId)) lockRelockingIds.delete(noteId);
        });
      }
      return;
    }
    if (!global.BN_BRIDGE.isDesktop || !global.BN_BRIDGE.widgetSyncRelock) return;
    for (const [wid, s] of widgetUnlockSessions.entries()) {
      if (s && s.noteId === noteId) widgetUnlockSessions.delete(wid);
    }
    global.BN_BRIDGE.widgetSyncRelock(noteId).catch(() => {});
  }
  async function playPixelBlurRelockAnimation(noteId) {
    clearAutoRelockTimer(noteId);
    lockKeepSession.delete(noteId);
    syncRelockNoteToWidgets(noteId);
    const active = global.BN_STORAGE.getActiveNote();
    const isVisible = !!(active && active.id === noteId && !$('noteLockGate'));
    if (lockSealTimer && lockSealNoteId === noteId) { clearTimeout(lockSealTimer); lockSealTimer = null; }
    try { await sealLockedNow(noteId); } catch (_) {}
    if (!isVisible) {
      if (NL()) NL().forget(noteId);
      if (lockShownNoteId === noteId) lockShownNoteId = null;
      renderSidebar();
      return;
    }
    const pane = $('canvasPane');
    if (pane && !document.body.classList.contains('anim-off')) {
      const ov = document.createElement('div');
      ov.className = 'bn-pixel-lock-overlay';
      ov.innerHTML = '<div class="bn-big-lock"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"></rect><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"></path><circle cx="12" cy="15.5" r="1.3" fill="currentColor"></circle></svg></div>';
      pane.appendChild(ov);
      document.body.classList.add('bn-pixel-locking');
      requestAnimationFrame(() => ov.classList.add('locking'));
      await new Promise((r) => setTimeout(r, 1300));
      ov.remove();
      document.body.classList.remove('bn-pixel-locking');
    }
    if (NL()) NL().forget(noteId);
    lockRelockingIds.delete(noteId);
    if (lockShownNoteId === noteId) lockShownNoteId = null;
    renderSidebar();
    const cur = global.BN_STORAGE.getActiveNote();
    if (cur && cur.id === noteId) loadActiveNoteIntoEditor(false);
  }
  // Leaving an unlocked note: keep timed & "Until Closed" notes unlocked; only seal pending edits
  function relockNote(noteId) {
    if (!noteId || !NL() || !NL().hasSession(noteId)) return;
    if (lockKeepSession.has(noteId) || lockAutoRelockTimers.has(noteId)) { sealLockedNow(noteId); return; }
    clearAutoRelockTimer(noteId);
    syncRelockNoteToWidgets(noteId);
    if (lockSealTimer && lockSealNoteId === noteId) {
      clearTimeout(lockSealTimer); lockSealTimer = null;
      sealLockedNow(noteId).finally(() => NL().forget(noteId));
    } else NL().forget(noteId);
  }
  // App minimized or hidden: relock all "Until Closed" (lockKeepSession) notes in both app and desktop widgets
  function relockUntilClosedNotes() {
    if (!NL() || !lockKeepSession.size) return;
    const ids = Array.from(lockKeepSession);
    ids.forEach((id) => {
      lockKeepSession.delete(id);
      syncRelockNoteToWidgets(id);
      if (lockSealTimer && lockSealNoteId === id) { clearTimeout(lockSealTimer); lockSealTimer = null; }
      const finish = () => {
        if (NL()) NL().forget(id);
        lockRelockingIds.delete(id);
        if (lockShownNoteId === id) lockShownNoteId = null;
        renderSidebar();
        const cur = global.BN_STORAGE.getActiveNote();
        if (cur && cur.id === id) loadActiveNoteIntoEditor(false);
      };
      if (NL().hasSession(id)) sealLockedNow(id).finally(finish);
      else finish();
    });
  }
  const PW_EYE_OFF_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94"></path><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"></path><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
  const PW_EYE_ON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';

  function setLockGate(note) {
    const scroll = $('editorScroll');
    let gate = $('noteLockGate');
    if (!note) { scroll.classList.remove('note-locked'); if (gate) gate.remove(); return; }
    scroll.classList.add('note-locked');
    if (gate && gate.dataset.noteId === note.id) return;
    if (gate) gate.remove();
    const esc = global.BN_SEARCH.escapeHtml;
    gate = document.createElement('div');
    gate.id = 'noteLockGate'; gate.className = 'note-lock-gate'; gate.dataset.noteId = note.id;
    gate.innerHTML = `<form class="lock-gate-card" autocomplete="off">` +
      `<div class="lock-gate-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"></rect><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"></path><circle cx="12" cy="15.5" r="1.2" fill="currentColor"></circle></svg></div>` +
      `<div class="lock-gate-title">${esc(t('lockedTitle'))}</div><div class="lock-gate-desc">${esc(t('lockedDesc'))}</div>` +
      `<div class="lock-gate-row"><div class="pw-input-wrap"><input id="lockGateInput" class="bn-input" type="password" autocomplete="current-password" placeholder="${esc(t('lockPw'))}" /><button type="button" class="pw-eye-btn" id="lockGateEye" aria-label="${esc(t('pwShow'))}" title="${esc(t('pwShow'))}" aria-pressed="false">${PW_EYE_OFF_SVG}</button></div><button type="submit" class="bn-btn primary" id="lockGateBtn">${esc(t('lockOpenBtn'))}</button></div>` +
      `<div class="lock-gate-dur-row"><label for="lockGateDuration">${esc(t('lockDurationLabel'))}</label><select id="lockGateDuration" class="bn-select"><option value="0">${esc(t('lockDurUnlimited'))}</option><option value="1">${esc(t('lockDurMin', { n: 1 }))}</option><option value="5">${esc(t('lockDurMin', { n: 5 }))}</option><option value="15">${esc(t('lockDurMin', { n: 15 }))}</option><option value="30">${esc(t('lockDurMin', { n: 30 }))}</option><option value="60">${esc(t('lockDurMin', { n: 60 }))}</option></select></div>` +
      `<div id="lockGateErr" class="lock-gate-err" aria-live="polite"></div></form>`;
    const anchor = $('editorBodyWrap');
    anchor.parentNode.insertBefore(gate, anchor);
    const form = gate.querySelector('form'), input = gate.querySelector('#lockGateInput'), err = gate.querySelector('#lockGateErr'), btn = gate.querySelector('#lockGateBtn'), eye = gate.querySelector('#lockGateEye');
    if (eye) {
      eye.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        eye.innerHTML = show ? PW_EYE_ON_SVG : PW_EYE_OFF_SVG;
        eye.setAttribute('aria-pressed', show ? 'true' : 'false');
        input.focus();
      });
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input.value) { input.focus(); return; }
      btn.disabled = true; err.textContent = t('lockWorking'); err.classList.remove('bad');
      let plain = null;
      const freshNote = global.BN_STORAGE.getNoteById(note.id) || note;
      try { plain = await NL().unlock(freshNote, input.value); } catch (_) { plain = null; }
      btn.disabled = false;
      if (!plain) {
        err.textContent = t('lockWrong'); err.classList.add('bad');
        form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
        input.select();
        return;
      }
      input.value = '';
      lockUnlockCount.set(note.id, (lockUnlockCount.get(note.id) || 0) + 1);
      const durSel = gate.querySelector('#lockGateDuration');
      const durMin = durSel ? Number(durSel.value) || 0 : 0;
      if (durMin === 0) {
        lockKeepSession.add(note.id);
        clearAutoRelockTimer(note.id);
      } else {
        lockKeepSession.delete(note.id);
        startAutoRelockTimer(note.id, durMin);
      }
      renderSidebar();
      const cur = global.BN_STORAGE.getActiveNote();
      if (cur && cur.id === note.id) loadActiveNoteIntoEditor(false);
      syncUnlockedNoteToWidgets(note.id, durMin);
    });
    setTimeout(() => { if (document.activeElement !== $('noteTitleInput')) input.focus(); }, 60);
  }
  function openLockNoteDialog(note) {
    if (!canLockNote(note)) { showMiniPopup(t('appName'), t('lockUnsupported'), 'info'); return; }
    if (!NL() || !NL().available()) { showMiniPopup(t('appName'), t('lockNoCrypto'), 'error'); return; }
    const esc = global.BN_SEARCH.escapeHtml;
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🔒 ${esc(t('lockSetTitle'))}</h3><button type="button" class="icon-btn" id="btnLockClose">✕</button></div>` +
      `<div class="modal-body"><p class="setting-desc" style="margin:0 0 10px;line-height:1.5;">${esc(t('lockSetDesc'))}</p>` +
      `<label class="setting-label" for="lockPw1">${esc(t('lockPw'))}</label><div class="pw-input-wrap"><input id="lockPw1" class="bn-input" type="password" autocomplete="new-password" /><button type="button" class="pw-eye-btn" id="btnLockPwEye" aria-label="${esc(t('pwShow'))}" title="${esc(t('pwShow'))}" aria-pressed="false">${PW_EYE_OFF_SVG}</button></div>` +
      `<div id="lockPw2Wrap" class="pw-confirm-wrap"><label class="setting-label" for="lockPw2">${esc(t('lockPw2'))}</label><input id="lockPw2" class="bn-input" type="password" autocomplete="new-password" /></div>` +
      `<div id="lockErr" class="setting-desc" style="color:var(--danger);min-height:1.3em;margin-top:6px;"></div></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnLockCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnLockSave">🔒 ${esc(t('lockSetBtn'))}</button></div></div>`;
    const close = () => closeModal('confirmModal');
    $('btnLockClose').addEventListener('click', close);
    $('btnLockCancel').addEventListener('click', close);
    let pwVisible = false;
    $('btnLockPwEye').addEventListener('click', () => {
      pwVisible = !pwVisible;
      const pw1 = $('lockPw1'), pw2 = $('lockPw2'), pw2Wrap = $('lockPw2Wrap'), eye = $('btnLockPwEye');
      pw1.type = pwVisible ? 'text' : 'password';
      eye.innerHTML = pwVisible ? PW_EYE_ON_SVG : PW_EYE_OFF_SVG;
      eye.setAttribute('aria-pressed', pwVisible ? 'true' : 'false');
      if (pw2Wrap) pw2Wrap.style.display = pwVisible ? 'none' : '';
      if (pw2) pw2.disabled = pwVisible;
      $('lockErr').textContent = '';
      pw1.focus();
    });
    const save = async () => {
      const p1 = $('lockPw1').value, p2 = $('lockPw2').value;
      if (p1.length < 4) { $('lockErr').textContent = t('lockTooShort'); $('lockPw1').focus(); return; }
      if (!pwVisible && p1 !== p2) { $('lockErr').textContent = t('lockMismatch'); $('lockPw2').focus(); return; }
      $('btnLockSave').disabled = true;
      const fresh = global.BN_STORAGE.getNoteById(note.id);
      if (!fresh || isNoteLocked(fresh)) { close(); return; }
      try {
        const env = await NL().lock(fresh.id, p1, { c: fresh.content || '', h: fresh.richHtml || null, f: fresh.richFor || '' });
        global.BN_STORAGE.updateNote(fresh.id, { content: env, richHtml: null, richFor: '' }, { ignoreProtect: true });
        NL().markSealed(fresh.id, env);
      } catch (err) {
        $('btnLockSave').disabled = false;
        $('lockErr').textContent = (err && err.message) || String(err);
        return;
      }
      const active = global.BN_STORAGE.getActiveNote();
      const isActive = !!(active && active.id === fresh.id && !global.BN_STORAGE.getActiveCompareJob());
      if (isActive) lockShownNoteId = fresh.id; else NL().forget(fresh.id);
      close();
      renderSidebar();
      if (isActive) loadActiveNoteIntoEditor(false);
      if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
      scheduleEditSync();
      showMiniPopup(t('appName'), t('lockSetDone'), 'info');
    };
    $('btnLockSave').addEventListener('click', save);
    $('lockPw2').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    $('lockPw1').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (pwVisible) save(); else $('lockPw2').focus(); } });
    openModal('confirmModal');
    setTimeout(() => { const el = $('lockPw1'); if (el) el.focus(); }, 40);
  }
  function removeNoteLock(note) {
    const p = NL() && NL().getPlain(note);
    if (!p) { showMiniPopup(t('appName'), t('lockOpenFirst'), 'info'); handleSelectNote(note.id); return; }
    if (lockSealTimer && lockSealNoteId === note.id) { clearTimeout(lockSealTimer); lockSealTimer = null; }
    clearAutoRelockTimer(note.id);
    global.BN_STORAGE.updateNote(note.id, { content: p.c, richHtml: p.h, richFor: p.f }, { ignoreProtect: true });
    NL().forget(note.id);
    lockKeepSession.delete(note.id); lockUnlockCount.delete(note.id);
    if (lockShownNoteId === note.id) lockShownNoteId = null;
    renderSidebar();
    const active = global.BN_STORAGE.getActiveNote();
    if (active && active.id === note.id) loadActiveNoteIntoEditor(false);
    if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
    scheduleEditSync();
    showMiniPopup(t('appName'), t('lockRemoveDone'), 'info');
  }

  // ------------------------------------------------------------------------
  // Command lines in notes (/cmd, /bat, /ps1, /run): ▶ runs them in a terminal (desktop app)
  // ------------------------------------------------------------------------
  const CMD_NOASK_KEY = 'bn_cmd_noask';
  function isSharedOrigin(note) { return !!(note && (() => { const b = originBadge(note); return b.svc && b.svc.provider === 'shared'; })()); }
  function runNoteCommand(cmd, alwaysAsk) {
    if (!cmd || !String(cmd.command || '').trim()) return;
    if (!global.BN_BRIDGE.isDesktop) { showMiniPopup(t('appName'), t('cmdDesktopOnly'), 'info'); return; }
    const go = () => global.BN_BRIDGE.runCommand(cmd.kind, cmd.command, cmd.mode)
      .catch((err) => {
        const why = (err && err.message) || String(err);
        showMiniPopup(t('appName'), why.includes('NO_LINUX_SHELL') ? t('codeNoLinux') : t('cmdFailed', { err: why }), 'error');
      });
    // A shared note can be written by someone else: its commands always ask first, whatever "don't ask" says
    const activeNote = global.BN_STORAGE.getActiveNote && global.BN_STORAGE.getActiveNote();
    const fromShared = isSharedOrigin(activeNote);
    let noAsk = false;
    try { noAsk = global.localStorage.getItem(CMD_NOASK_KEY) === '1'; } catch (_) {}
    if (noAsk && !fromShared && !alwaysAsk) { go(); return; }
    const esc = global.BN_SEARCH.escapeHtml;
    const where = cmd.kind === 'sh' ? BLOCK_SHELLS.sh : t(cmd.kind === 'ps1' ? 'cmdWherePs' : cmd.kind === 'run' ? 'cmdWhereRun' : cmd.kind === 'reg' ? 'cmdWhereReg' : 'cmdWhereCmd');
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">▶ ${esc(t('cmdConfirmTitle'))}</h3><button type="button" class="icon-btn" id="btnCmdClose">✕</button></div>` +
      `<div class="modal-body"><p style="margin:0 0 8px;font-size:13px;">${esc(t('cmdConfirmBody', { where }))}</p>` +
      (cmd.mode ? `<p class="bn-block-run-hint">${esc(t(cmd.mode === 'lines' ? 'codeAsCommandHint' : 'codeAsFileHint'))}</p>` : '') +
      `<pre class="cmd-preview">${esc(cmd.command)}</pre>` +
      (fromShared
        ? `<p class="cmd-shared-warn" style="margin:8px 0 0;font-size:12.5px;line-height:1.45;color:var(--danger,#e5484d);">⚠ ${esc(t('cmdSharedWarn'))}</p></div>`
        : `<label class="bn-check-row"><input type="checkbox" id="cmdNoAskChk" ${noAsk ? 'checked ' : ''}/> <span>${esc(t('cmdDontAsk'))}</span></label></div>`) +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnCmdCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnCmdRun">▶ ${esc(t('cmdRunBtn'))}</button></div></div>`;
    const close = () => closeModal('confirmModal');
    $('btnCmdClose').addEventListener('click', close);
    $('btnCmdCancel').addEventListener('click', close);
    $('btnCmdRun').addEventListener('click', () => {
      if ($('cmdNoAskChk')) { try { if ($('cmdNoAskChk').checked) global.localStorage.setItem(CMD_NOASK_KEY, '1'); else global.localStorage.removeItem(CMD_NOASK_KEY); } catch (_) {} }
      close();
      go();
    });
    openModal('confirmModal');
    setTimeout(() => { const b = $('btnCmdRun'); if (b) b.focus(); }, 40);
  }

  // ------------------------------------------------------------------------
  // Alarm: a reminder can ring (looping beeps) until Stop, for at most a minute
  // ------------------------------------------------------------------------
  let alarmCtx = null, alarmTimer = null, alarmEl = null, alarmStopAt = 0;
  function playAlarmBurst() {
    if (!alarmCtx) return;
    try {
      if (alarmCtx.state === 'suspended') alarmCtx.resume().catch(() => {});
      const t0 = alarmCtx.currentTime + 0.03;
      [0, 0.24, 0.48].forEach((off, i) => {
        const o = alarmCtx.createOscillator(), g = alarmCtx.createGain();
        o.type = 'square';
        o.frequency.value = i === 2 ? 1175 : 880;
        g.gain.setValueAtTime(0.0001, t0 + off);
        g.gain.exponentialRampToValueAtTime(0.16, t0 + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.19);
        o.connect(g); g.connect(alarmCtx.destination);
        o.start(t0 + off); o.stop(t0 + off + 0.21);
      });
    } catch (_) {}
  }
  function startAlarm(title, msg) {
    stopAlarm();
    try { const AC = global.AudioContext || global.webkitAudioContext; if (AC) alarmCtx = new AC(); } catch (_) { alarmCtx = null; }
    alarmStopAt = Date.now() + 60000;
    playAlarmBurst();
    alarmTimer = setInterval(() => { if (Date.now() > alarmStopAt) { stopAlarm(); return; } playAlarmBurst(); }, 1300);
    try { if (navigator.vibrate) navigator.vibrate([500, 250, 500, 250, 500]); } catch (_) {}
    const esc = global.BN_SEARCH.escapeHtml;
    alarmEl = document.createElement('div');
    alarmEl.className = 'alarm-banner';
    alarmEl.setAttribute('role', 'alertdialog');
    alarmEl.innerHTML = `<div class="alarm-bell" aria-hidden="true">⏰</div><div class="alarm-text"><div class="alarm-title">${esc(title || '')}</div>${msg ? `<div class="alarm-msg">${esc(msg)}</div>` : ''}</div><button type="button" class="bn-btn primary alarm-stop">${esc(t('alarmStop'))}</button>`;
    alarmEl.querySelector('.alarm-stop').addEventListener('click', stopAlarm);
    document.body.appendChild(alarmEl);
  }
  function stopAlarm() {
    if (alarmTimer) { clearInterval(alarmTimer); alarmTimer = null; }
    if (alarmCtx) { try { alarmCtx.close(); } catch (_) {} alarmCtx = null; }
    if (alarmEl) { alarmEl.remove(); alarmEl = null; }
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (_) {}
  }

  // ------------------------------------------------------------------------
  // Center Zoom HUD (Ctrl + scroll wheel / Ctrl + +/-/0)
  // ------------------------------------------------------------------------
  let zoomHudTimer = 0;
  let browserBaseDpr = window.devicePixelRatio || 1;
  function showZoomHud(percent) {
    const hud = $('zoomHud');
    if (!hud) return;
    const pct = Math.max(25, Math.min(500, Math.round(Number(percent) || 100)));
    hud.textContent = pct + '%';
    hud.classList.toggle('at-100', pct === 100);
    hud.classList.add('open');
    if (zoomHudTimer) clearTimeout(zoomHudTimer);
    zoomHudTimer = setTimeout(() => { hud.classList.remove('open'); zoomHudTimer = 0; }, 1150);
  }
  if (!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop)) {
    let lastBrowserPct = 100;
    const checkBrowserZoom = () => {
      const ratio = (window.devicePixelRatio || 1) / (browserBaseDpr || 1);
      const vvScale = (window.visualViewport && window.visualViewport.scale) ? window.visualViewport.scale : 1;
      const pct = Math.round(ratio * vvScale * 100);
      if (pct !== lastBrowserPct) { lastBrowserPct = pct; showZoomHud(pct); }
    };
    window.addEventListener('wheel', (e) => { if (e.ctrlKey) setTimeout(checkBrowserZoom, 60); }, { passive: true });
    window.addEventListener('resize', checkBrowserZoom);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', checkBrowserZoom);
  }

  // ------------------------------------------------------------------------
  // Inline chips: /calc result (click copies) and /weather live conditions (Open-Meteo, no key)
  // ------------------------------------------------------------------------
  const WEATHER_REFRESH_MS = 5 * 60000;
  const weatherCache = new Map(); // "lat,lon" -> { data, at, loading, error, stale }
  const WX_CODES = [[[0], '☀️', 'wxClear'], [[1], '🌤️', 'wxMainlyClear'], [[2], '⛅', 'wxPartly'], [[3], '☁️', 'wxOvercast'],
    [[45, 48], '🌫️', 'wxFog'], [[51, 53, 55], '🌦️', 'wxDrizzle'], [[56, 57, 66, 67], '🧊', 'wxFreezing'], [[61, 63, 65], '🌧️', 'wxRain'],
    [[71, 73, 75, 77], '🌨️', 'wxSnow'], [[80, 81, 82], '🌦️', 'wxShowers'], [[85, 86], '🌨️', 'wxSnowShowers'], [[95, 96, 99], '⛈️', 'wxThunder']];
  function wxInfo(code, isDay) {
    const c = Number(code);
    const row = WX_CODES.find((r) => r[0].indexOf(c) >= 0);
    let icon = row ? row[1] : '🌡️';
    if (!isDay && (c === 0 || c === 1)) icon = '🌙';
    return { icon, desc: row ? t(row[2]) : '' };
  }
  async function httpJson(url) {
    const res = await global.BN_BRIDGE.httpFetch(url, { headers: { Accept: 'application/json' } });
    if (!res || !res.ok) throw new Error('HTTP ' + (res && res.status));
    return JSON.parse(res.body);
  }
  function weatherKey(lat, lon) { return Number(lat).toFixed(4) + ',' + Number(lon).toFixed(4); }
  function fetchWeather(key, lat, lon) {
    const entry = weatherCache.get(key) || {};
    weatherCache.set(key, entry);
    if (entry.loading) return;
    entry.loading = true; entry.stale = false;
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon) +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,relative_humidity_2m,is_day&timezone=auto';
    httpJson(url).then((j) => {
      if (!j || !j.current) throw new Error('no data');
      entry.data = j.current; entry.error = false;
    }).catch(() => { entry.error = true; })
      .finally(() => { entry.loading = false; entry.at = Date.now(); global.BN_EDITOR.refreshCommandButtons(); });
  }
  function weatherChip(lat, lon) {
    const key = weatherKey(lat, lon);
    const e = weatherCache.get(key);
    if (!e || (!e.loading && (e.stale || Date.now() - (e.at || 0) > WEATHER_REFRESH_MS))) fetchWeather(key, lat, lon);
    const cur = weatherCache.get(key);
    if (!cur.data) {
      if (cur.error && !cur.loading) return { text: '⚠ ' + t('weatherError'), error: true, title: t('weatherRefreshHint') };
      return { text: '… ' + t('weatherLoading'), loading: true, title: t('weatherLoading') };
    }
    const d = cur.data, w = wxInfo(d.weather_code, d.is_day);
    const locale = global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US';
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(cur.at || Date.now()));
    return {
      text: w.icon + ' ' + Math.round(d.temperature_2m) + '°C' + (w.desc ? ' · ' + w.desc : ''),
      loading: !!cur.loading,
      title: t('weatherDetail', { feels: Math.round(d.apparent_temperature) + '°C', wind: Math.round(d.wind_speed_10m) + ' km/h', hum: d.relative_humidity_2m + '%', time }) + '\n' + t('weatherRefreshHint')
    };
  }
  // Entering a note refreshes its weather lines (cached values stay visible until the new data arrives)
  function markWeatherStale() { weatherCache.forEach((e) => { if (Date.now() - (e.at || 0) > 60000) e.stale = true; }); }
  // Auto-refresh /weather chips in the open note every 5 minutes
  setInterval(() => {
    const note = global.BN_STORAGE && global.BN_STORAGE.getActiveNote ? global.BN_STORAGE.getActiveNote() : null;
    if (!note || isNoteLocked(note)) return;
    const txt = String(note.content || '');
    const re = /^[ \t]*\/weather[ \t]+.+?[ \t]+@(-?\d{1,3}(?:\.\d+)?),[ \t]*(-?\d{1,3}(?:\.\d+)?)[ \t]*$/gim;
    let m, hit = false;
    while ((m = re.exec(txt)) !== null) {
      const lat = Number(m[1]), lon = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        fetchWeather(weatherKey(lat, lon), lat, lon);
        hit = true;
      }
    }
    if (hit && global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }, WEATHER_REFRESH_MS);

  // ------------------------------------------------------------------------
  // /timeline & /zamançizelgesi: live progress bars with day-by-day dot,
  // approaching-deadline reddening, and last-1-day gentle tremble
  // ------------------------------------------------------------------------
  const TIMELINE_LINE_RE = /^[ \t\u00A0]*\/(?:timeline|zamançizelgesi|zamancizelgesi)[ \t\u00A0]+(.+)$/i;
  const TIMELINE_ITEM_RE = /\(\s*["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s*\)/g;
  function parseTimelineDate(str) {
    const s = String(str || '').trim();
    let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
    if (m) {
      const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return new Date(y, mo - 1, d);
    }
    m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(s);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return new Date(y, mo - 1, d);
    }
    return null;
  }
  function parseTimelines(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const groups = [];
    let fence = false;
    for (let i = 0; i < lines.length && groups.length < 20; i++) {
      if (/^\s*(```|~~~)/.test(lines[i])) { fence = !fence; continue; }
      if (fence) continue;
      const lm = TIMELINE_LINE_RE.exec(lines[i]);
      if (!lm) continue;
      const cmdMatch = /^[ \t]*(\/(?:timeline|zamançizelgesi|zamancizelgesi))/i.exec(lines[i]);
      const cmd = cmdMatch ? cmdMatch[1] : '/timeline';
      const items = [];
      TIMELINE_ITEM_RE.lastIndex = 0;
      let im;
      while ((im = TIMELINE_ITEM_RE.exec(lm[1])) !== null && items.length < 20) {
        const start = parseTimelineDate(im[2]);
        const end = parseTimelineDate(im[3]);
        if (!start || !end) continue;
        items.push({ label: im[1].trim(), startStr: im[2].trim(), endStr: im[3].trim(), start, end });
      }
      if (items.length) groups.push({ lineIdx: i, cmd, items });
    }
    return groups;
  }
  function formatTimelineLine(cmd, items) {
    const prefix = cmd || '/timeline';
    return prefix + ' ' + items.map((it) => `("${String(it.label || '').replace(/"/g, "'")}" "${it.startStr}" "${it.endStr}")`).join(' ');
  }
  function dateToIso(d) {
    if (!d) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function isoToDotDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '').trim());
    return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '').trim();
  }
  function updateTimelineLineInActiveNote(lineIdx, nextLineOrNull) {
    if (editorSwitchTimer) return; // the line numbers belong to the note that is leaving
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || note.protectEdit) return;
    const isRich = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive());
    if (!isRich && global.BN_EDITOR && typeof global.BN_EDITOR.replaceLineText === 'function') {
      global.BN_EDITOR.replaceLineText(lineIdx, nextLineOrNull);
      return;
    }
    const pv = plainView(note);
    if (!pv) return;
    const lines = String(pv.content || '').replace(/\r/g, '').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    if (nextLineOrNull == null) lines.splice(lineIdx, 1);
    else lines[lineIdx] = nextLineOrNull;
    const nextContent = lines.join('\n');
    let nextRichHtml = undefined;
    if (isRich && global.BN_RICH && global.BN_RICH.element) {
      // Rebuild rich HTML cleanly when a timeline line changes in rich mode
      const tmp = document.createElement('div');
      tmp.innerHTML = global.BN_RICH.sanitize(global.BN_RICH.element.innerHTML);
      const oldLine = String(pv.content || '').replace(/\r/g, '').split('\n')[lineIdx] || '';
      if (oldLine) {
        const w = document.createTreeWalker(tmp, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) {
          if (n.nodeValue && n.nodeValue.indexOf(oldLine) >= 0) {
            n.nodeValue = n.nodeValue.replace(oldLine, nextLineOrNull == null ? '' : nextLineOrNull);
            break;
          }
        }
      }
      nextRichHtml = global.BN_RICH.sanitize(tmp.innerHTML);
      global.BN_RICH.show(nextRichHtml);
      const ta = $('noteContentInput');
      if (ta) ta.value = nextContent;
    }
    handleContentEdit(nextContent, nextRichHtml);
  }
  function deleteTimelineItem(lineIdx, itemIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!pv) return;
    const groups = parseTimelines(pv.content || '');
    const g = groups.find((x) => x.lineIdx === lineIdx);
    if (!g) return;
    const remaining = g.items.filter((_, idx) => idx !== itemIdx);
    if (remaining.length) markCardRefit(lineIdx); else { forgetCardSizeAt(lineIdx); dropCardReservedLines(lineIdx, `.bn-timeline-card[data-tl-card-line="${lineIdx}"]`); }
    updateTimelineLineInActiveNote(lineIdx, remaining.length ? formatTimelineLine(g.cmd, remaining) : null);
  }
  function openTimelineEditModal(lineIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || note.protectEdit) return;
    const pv = plainView(note);
    if (!pv) return;
    const groups = parseTimelines(pv.content || '');
    const g = groups.find((x) => x.lineIdx === lineIdx);
    if (!g) return;
    const esc = global.BN_SEARCH.escapeHtml;
    let draft = g.items.map((it) => ({
      label: it.label,
      startIso: dateToIso(it.start),
      endIso: dateToIso(it.end)
    }));
    const todayIso = dateToIso(new Date());
    const nextMonth = new Date(); nextMonth.setMonth(nextMonth.getMonth() + 1);
    const nextMonthIso = dateToIso(nextMonth);

    const renderModal = () => {
      const rowsHtml = draft.map((it, idx) =>
        `<div class="bn-tl-edit-item" data-row="${idx}">` +
        `<div class="bn-tl-edit-field"><label>${esc(t('tlItemLabel'))}</label><input type="text" class="bn-input tl-ed-label" value="${esc(it.label)}" /></div>` +
        `<button type="button" class="bn-tl-edit-remove" data-rm="${idx}" title="${esc(t('pillDelete'))}">×</button>` +
        `<div class="bn-tl-edit-dates">` +
        `<div class="bn-tl-edit-field"><label>${esc(t('tlStartDate'))}</label><input type="date" class="bn-input tl-ed-start" value="${esc(it.startIso)}" /></div>` +
        `<div class="bn-tl-edit-field"><label>${esc(t('tlEndDate'))}</label><input type="date" class="bn-input tl-ed-end" value="${esc(it.endIso)}" /></div>` +
        `</div></div>`
      ).join('');
      $('confirmModal').innerHTML =
        `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title">📅 ${esc(t('tlEditTitle'))}</h3><button type="button" class="icon-btn" id="btnTlClose">✕</button></div>` +
        `<div class="modal-body"><div class="bn-tl-edit-list" id="tlEditList">${rowsHtml}</div></div>` +
        `<div class="modal-footer bn-modal-3btn-footer">` +
        `<button type="button" class="bn-btn bn-btn-add" id="btnTlAddRow">${esc(t('tlAddRow'))}</button>` +
        `<button type="button" class="bn-btn" id="btnTlCancel">${esc(t('cancel'))}</button>` +
        `<button type="button" class="bn-btn primary" id="btnTlSave">${esc(t('save'))}</button>` +
        `</div></div>`;

      const syncFromDom = () => {
        draft = Array.from(document.querySelectorAll('#tlEditList .bn-tl-edit-item')).map((row) => ({
          label: (row.querySelector('.tl-ed-label').value || '').trim(),
          startIso: row.querySelector('.tl-ed-start').value || todayIso,
          endIso: row.querySelector('.tl-ed-end').value || nextMonthIso
        }));
      };
      $('btnTlClose').addEventListener('click', () => closeModal('confirmModal'));
      $('btnTlCancel').addEventListener('click', () => closeModal('confirmModal'));
      $('btnTlAddRow').addEventListener('click', () => {
        syncFromDom();
        draft.push({ label: (global.BN_I18N.getLanguage() === 'tr') ? 'Yeni iş' : 'New task', startIso: todayIso, endIso: nextMonthIso });
        renderModal();
      });
      document.querySelectorAll('#tlEditList [data-rm]').forEach((btn) => {
        btn.addEventListener('click', () => {
          syncFromDom();
          draft.splice(Number(btn.getAttribute('data-rm')), 1);
          if (!draft.length) {
            closeModal('confirmModal');
            forgetCardSizeAt(lineIdx);
            dropCardReservedLines(lineIdx, `.bn-timeline-card[data-tl-card-line="${lineIdx}"]`);
            updateTimelineLineInActiveNote(lineIdx, null);
          } else renderModal();
        });
      });
      $('btnTlSave').addEventListener('click', () => {
        syncFromDom();
        const valid = draft.filter((x) => x.label && x.startIso && x.endIso).map((x) => ({
          label: x.label,
          startStr: isoToDotDate(x.startIso),
          endStr: isoToDotDate(x.endIso)
        }));
        closeModal('confirmModal');
        if (valid.length) markCardRefit(lineIdx); else { forgetCardSizeAt(lineIdx); dropCardReservedLines(lineIdx, `.bn-timeline-card[data-tl-card-line="${lineIdx}"]`); }
        updateTimelineLineInActiveNote(lineIdx, valid.length ? formatTimelineLine(g.cmd, valid) : null);
      });
    };
    renderModal();
    openModal('confirmModal');
  }
  function renderInlineTimelineCard(host, lineIdx, text, lineHeightPx) {
    if (!host) return;
    const groups = parseTimelines(text || '');
    const g = groups.find((x) => x.lineIdx === lineIdx);
    if (!g) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const delLabel = esc(t('pillDelete') || 'Delete');
    const editHint = esc(t('cardEditHint'));
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const DAY_MS = 86400000;
    const rows = g.items.map((it, idx) => {
      const sMs = it.start.getTime(), eMs = it.end.getTime();
      const span = Math.max(DAY_MS, eMs - sMs);
      const pct = Math.max(0, Math.min(100, ((today - sMs) / span) * 100));
      const daysLeft = Math.ceil((eMs - today) / DAY_MS);
      const daysUntilStart = Math.ceil((sMs - today) / DAY_MS);
      let statusText;
      if (daysUntilStart > 0) statusText = t('tlUpcoming', { n: daysUntilStart });
      else if (daysLeft < 0) statusText = t('tlOverdue');
      else if (daysLeft === 0) statusText = t('tlToday');
      else if (daysLeft === 1) statusText = t('tlLastDay');
      else statusText = t('tlDaysLeft', { n: daysLeft });
      let color = 'var(--accent, #3b82f6)';
      let cls = 'bn-tl-row';
      let redBg = 0;
      if (daysLeft <= 1 && daysUntilStart <= 0) { color = '#ef4444'; cls += ' tl-urgent'; }
      else if (daysLeft <= 3 && daysUntilStart <= 0) { color = '#ef4444'; cls += ' tl-warn'; redBg = 13; }
      else if (daysLeft <= 7 && daysUntilStart <= 0) { color = '#f97316'; cls += ' tl-warn'; redBg = 8; }
      else if (pct >= 80 && daysLeft <= 14 && daysUntilStart <= 0) { color = '#f59e0b'; cls += ' tl-warn'; redBg = 5; }
      return `<div class="${cls}" data-tl-line="${g.lineIdx}" data-tl-item="${idx}" title="${editHint}" style="--tl-color:${color};--tl-red-bg:${redBg}%;">` +
        `<button type="button" class="pill-del-btn" data-tl-del-line="${g.lineIdx}" data-tl-del-item="${idx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
        `<div class="bn-tl-head"><span class="bn-tl-label">${esc(it.label)}</span><span class="bn-tl-status">${esc(statusText)}</span></div>` +
        `<div class="bn-tl-track-wrap"><div class="bn-tl-track"><div class="bn-tl-fill" style="width:${pct.toFixed(2)}%;"></div><div class="bn-tl-dot" style="left:${pct.toFixed(2)}%;"></div></div></div>` +
        `<div class="bn-tl-dates"><span>${esc(it.startStr)}</span><span>${esc(it.endStr)}</span></div>` +
        `</div>`;
    }).join('');
    const sizeKey = g.items.map((x) => x.label).join('|') || ('line_' + g.lineIdx);
    const activeNote = global.BN_STORAGE.getActiveNote();
    let savedSz = activeNote && activeNote.timelineSizes && activeNote.timelineSizes[sizeKey];
    if (!savedSz && activeNote && activeNote.timelineSizes) {
      const used = new Set(groups.filter((x) => x.lineIdx !== lineIdx).map((x) => x.items.map((y) => y.label).join('|')));
      savedSz = adoptCardSize(activeNote.timelineSizes, sizeKey, used);
    }
    const maxStageW = getNoteLineMaxWidth(parseFloat(host.style.width) || (host.parentElement && host.parentElement.clientWidth) || 600);
    if (savedSz && savedSz.w) {
      host.style.width = Math.max(180, Math.min(maxStageW, Math.round(savedSz.w))) + 'px';
    } else {
      host.style.width = maxStageW + 'px';
    }
    const resizeHint = esc(t('tlResizeHint') || (global.BN_I18N.getLanguage() === 'tr' ? 'Boyutlandır' : 'Resize'));
    host.innerHTML = `<div class="bn-timeline-card" data-tl-card-line="${g.lineIdx}">${rows}<div class="bn-tl-resize-handle" title="${resizeHint}" aria-label="${resizeHint}"></div></div>`;
    const card = host.querySelector('.bn-timeline-card');
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const defaultH = Math.max(44, Math.round(g.items.length * (lh * 2) - 4));
    if (card) {
      const targetH = (savedSz && savedSz.h) ? Math.max(44, Math.min(420, Math.round(savedSz.h))) : defaultH;
      card.style.height = targetH + 'px';
      refitCardIfPending(lineIdx, card, lh);
    }
    host.querySelectorAll('.pill-del-btn[data-tl-del-line]').forEach((btn) => {
      btn.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
      btn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        deleteTimelineItem(Number(btn.getAttribute('data-tl-del-line')), Number(btn.getAttribute('data-tl-del-item')));
      });
    });
    const resizeHandle = host.querySelector('.bn-tl-resize-handle');
    if (resizeHandle && card) {
      resizeHandle.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        const note = global.BN_STORAGE.getActiveNote();
        if (note && note.protectEdit) return;
        ev.preventDefault();
        ev.stopPropagation();
        const startX = ev.clientX, startY = ev.clientY;
        const startW = host.getBoundingClientRect().width || maxStageW;
        const startH = card.getBoundingClientRect().height || defaultH;
        const minH = Math.max(44, g.items.length * 42);
        const stageW = getNoteLineMaxWidth(maxStageW);
        let curW = startW, curH = startH;
        card.classList.add('resizing');
        const onMove = (mv) => {
          curW = Math.max(180, Math.min(stageW, Math.round(startW + (mv.clientX - startX))));
          curH = Math.max(minH, Math.min(420, Math.round(startH + (mv.clientY - startY))));
          host.style.width = curW + 'px';
          card.style.height = curH + 'px';
        };
        const onEnd = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onEnd, true);
          window.removeEventListener('pointercancel', onEnd, true);
          card.classList.remove('resizing');
          if (note) {
            if (!note.timelineSizes) note.timelineSizes = {};
            note.timelineSizes[sizeKey] = { w: curW, h: curH };
            global.BN_STORAGE.persist();
          }
          fitCardBlankLines(lineIdx, curH, lh);
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onEnd, true);
        window.addEventListener('pointercancel', onEnd, true);
      });
    }
    if (card) {
      card.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const note = global.BN_STORAGE.getActiveNote();
        if (note && note.protectEdit) return;
        const fullW = getNoteLineMaxWidth(maxStageW);
        host.style.width = fullW + 'px';
        if (note && note.timelineSizes && note.timelineSizes[sizeKey]) {
          delete note.timelineSizes[sizeKey].w;
          if (!note.timelineSizes[sizeKey].h) delete note.timelineSizes[sizeKey];
          global.BN_STORAGE.persist();
        }
      });
      card.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || ev.target.closest('.pill-del-btn, .bn-tl-resize-handle')) return;
        ev.preventDefault();
        ev.stopPropagation();
        const note = global.BN_STORAGE.getActiveNote();
        const canDrag = !!(note && !note.protectEdit && global.BN_EDITOR && global.BN_EDITOR.getLineCoords && global.BN_EDITOR.moveLineText);
        const startX = ev.clientX, startY = ev.clientY;
        const startTop = parseFloat(host.style.top) || 0;
        let dragging = false;
        let targetLine = lineIdx;
        let dropLine = null;
        let lineCoords = null;
        const cmdLayer = $('cmdRunLayer');
        const stage = $('editorStage');
        const cleanup = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onCancel, true);
          host.classList.remove('dragging');
          if (dropLine && dropLine.parentNode) dropLine.parentNode.removeChild(dropLine);
          dropLine = null;
        };
        const onMove = (mv) => {
          const dy = mv.clientY - startY;
          const dx = mv.clientX - startX;
          if (!dragging) {
            if (!canDrag || Math.hypot(dx, dy) < 6) return;
            dragging = true;
            lineCoords = global.BN_EDITOR.getLineCoords();
            host.classList.add('dragging');
            if (cmdLayer) {
              dropLine = document.createElement('div');
              dropLine.className = 'bn-tl-drop-line';
              cmdLayer.appendChild(dropLine);
            }
          }
          const cardTop = Math.max(0, startTop + dy);
          host.style.top = Math.round(cardTop) + 'px';
          if (lineCoords && lineCoords.length) {
            let best = lineCoords[0], bestDist = Infinity;
            for (let i = 0; i < lineCoords.length; i++) {
              const dist = Math.abs(cardTop - lineCoords[i].y);
              if (dist < bestDist) { bestDist = dist; best = lineCoords[i]; }
            }
            targetLine = best.lineIdx;
            if (dropLine) dropLine.style.top = Math.max(0, Math.round(best.y)) + 'px';
          }
        };
        const onUp = () => {
          const wasDrag = dragging;
          const dst = targetLine;
          cleanup();
          if (!wasDrag) {
            openTimelineEditModal(lineIdx);
          } else {
            host.style.top = Math.round(startTop) + 'px';
            moveInlineCard(lineIdx, dst, card, lh);
          }
        };
        const onCancel = () => {
          cleanup();
          host.style.top = Math.round(startTop) + 'px';
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
      });
    }
  }
  function getNoteLineMaxWidth(fallback) {
    try {
      const ed = (global.BN_RICH && global.BN_RICH.isActive() && global.BN_RICH.element) ? global.BN_RICH.element : $('noteContentInput');
      if (ed && ed.clientWidth > 0) {
        const cs = getComputedStyle(ed);
        const inner = ed.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        if (inner > 120) return Math.floor(inner);
      }
      const st = $('editorStage');
      if (st && st.clientWidth > 120) return Math.floor(st.clientWidth);
    } catch (_) {}
    return Math.max(180, Math.floor(fallback || 600));
  }
  // Keep exactly enough EMPTY lines under an inline card so it never covers text below.
  // Grows by inserting empty lines; shrinks only by removing empty lines. Lines with content are never touched.
  function cardLinesNeeded(lineIdx, cardH, lineHeightPx) {
    const ed = global.BN_EDITOR;
    let lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    let provided = lh;
    const coords = ed && ed.getLineCoords ? ed.getLineCoords() : null;
    if (coords && coords[lineIdx]) {
      const c = coords[lineIdx];
      // Blank lines below are as tall as the measured editor lines (the caret metrics can be smaller)
      const below = coords[lineIdx + 1];
      if (below && below.lh > 10) lh = below.lh;
      else if (c.lh > 10) lh = c.lh;
      provided = (coords[lineIdx + 1] ? coords[lineIdx + 1].y : c.y + c.lh) - c.y;
      // A line is never shorter than one line height (guards against a half-redrawn formatted editor)
      provided = Math.max(provided || 0, c.lh || lh, lh);
    }
    // Lines the card covers beyond its own line (a few px of overlap is tolerated)
    return Math.max(0, Math.ceil((cardH - provided - 3) / lh));
  }
  // A card whose content just changed (tasks added, items edited) re-reserves its empty lines once it is drawn
  // again at its new height. Only cards the user changed are refitted, so opening a note never edits it.
  const pendingCardRefit = new Set();
  function markCardRefit(lineIdx) {
    const n = global.BN_STORAGE.getActiveNote();
    if (n) pendingCardRefit.add(n.id + ':' + lineIdx);
  }
  function cardSelectorAt(lineIdx) {
    return `.bn-todo-card[data-todo-card-line="${lineIdx}"], .bn-timeline-card[data-tl-card-line="${lineIdx}"], .bn-block-card[data-block-line="${lineIdx}"], .bn-draw-card[data-draw-line="${lineIdx}"], .bn-voice-card[data-voice-line="${lineIdx}"]`;
  }
  function refitCardIfPending(lineIdx, card, lineHeightPx) {
    const n = global.BN_STORAGE.getActiveNote();
    const key = n ? n.id + ':' + lineIdx : '';
    if (!key || !pendingCardRefit.has(key)) return;
    pendingCardRefit.delete(key);
    const sel = cardSelectorAt(lineIdx);
    // Right after this draw (the layer adds the card to the page in the same task); one frame later as a backup
    const run = () => {
      // the layer may have been drawn again meanwhile: measure the card that is on screen now
      const cur = card.isConnected ? card : document.querySelector(sel);
      if (cur && cur.offsetHeight) { fitCardBlankLines(lineIdx, cur.offsetHeight, lineHeightPx); return true; }
      return false;
    };
    Promise.resolve().then(() => { if (!run()) requestAnimationFrame(run); });
  }
  function countBlanksAfter(lines, lineIdx) {
    let blanks = 0;
    while (lineIdx + 1 + blanks < lines.length && lines[lineIdx + 1 + blanks] === '') blanks++;
    return blanks;
  }
  // Keep exactly enough EMPTY lines under an inline card so it never covers text below.
  // Grows by inserting empty lines; shrinks only by removing empty lines. Lines with content are never touched.
  function fitCardBlankLines(lineIdx, cardH, lineHeightPx) {
    try {
      const ed = global.BN_EDITOR;
      const ta = $('noteContentInput');
      if (!ed || !ed.spliceBlankLines || !ta || ta.readOnly) return;
      const lines = String(ta.value || '').replace(/\r/g, '').split('\n');
      if (lineIdx < 0 || lineIdx >= lines.length) return;
      const needed = cardLinesNeeded(lineIdx, cardH, lineHeightPx);
      const blanks = countBlanksAfter(lines, lineIdx);
      const isLast = lineIdx + 1 + blanks >= lines.length;
      // At the end of the note keep one extra empty line so the next typed line / card starts cleanly below it
      const want = isLast ? needed + 1 : needed;
      if (want > blanks) {
        const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive() && global.BN_RICH.element);
        const editorFocused = richOn ? (document.activeElement === global.BN_RICH.element) : (document.activeElement === ta);
        let moveCaretToEnd = false;
        if (editorFocused && isLast) {
          const caretPos = (richOn && global.BN_RICH.caretTextOffset) ? global.BN_RICH.caretTextOffset() : (ta.selectionStart || 0);
          let lineStartOff = 0;
          for (let k = 0; k < lineIdx; k++) lineStartOff += lines[k].length + 1;
          if (caretPos >= lineStartOff) moveCaretToEnd = true;
        }
        ed.spliceBlankLines(lineIdx + 1 + blanks, 0, want - blanks);
        if (moveCaretToEnd) {
          const end = String(ta.value || '').replace(/\r/g, '').length;
          if (richOn && global.BN_RICH.placeCaretAtTextOffset) global.BN_RICH.placeCaretAtTextOffset(end);
          else if (!richOn) ta.setSelectionRange(end, end);
        }
      } else if (want < blanks) {
        ed.spliceBlankLines(lineIdx + 1 + want, blanks - want, 0);
      }
    } catch (_) {}
  }
  // Move a card line so it lands right before line `beforeIdx` (indices of the current note).
  // The empty lines the card reserved at its old place go away, then the new place gets exactly what it needs.
  function moveInlineCard(fromIdx, beforeIdx, cardEl, lineHeightPx) {
    const ed = global.BN_EDITOR;
    const ta = $('noteContentInput');
    if (!ed || !ta || ta.readOnly || !ed.moveLineText) return;
    // The card may have been drawn again during the drag (its old element is then gone and measures 0):
    // measure the card that is on screen now for this line
    let cardH = cardEl ? (cardEl.offsetHeight || 0) : 0;
    if (!cardH || (cardEl && cardEl.nodeType === 1 && !cardEl.isConnected)) {
      const live = document.querySelector(cardSelectorAt(fromIdx));
      if (live && live.offsetHeight) cardH = live.offsetHeight;
    }
    let lines = String(ta.value || '').replace(/\r/g, '').split('\n');
    if (fromIdx < 0 || fromIdx >= lines.length) return;
    let dst = Math.max(0, Math.min(lines.length, beforeIdx | 0));
    const owned = Math.min(cardLinesNeeded(fromIdx, cardH, lineHeightPx), countBlanksAfter(lines, fromIdx));
    // Dropping onto its own line or the empty lines it reserves: nothing moves
    if (dst >= fromIdx && dst <= fromIdx + 1 + owned) { fitCardBlankLines(fromIdx, cardH, lineHeightPx); return; }
    if (owned > 0 && ed.spliceBlankLines) {
      if (ed.spliceBlankLines(fromIdx + 1, owned, 0) && dst > fromIdx) dst -= owned;
    }
    // moveLineText puts the line AT index `to` after removing it, so shift when moving down
    const to = dst > fromIdx ? dst - 1 : dst;
    let finalIdx = fromIdx;
    if (to !== fromIdx && ed.moveLineText(fromIdx, to)) finalIdx = to;
    lines = String(ta.value || '').replace(/\r/g, '').split('\n');
    finalIdx = Math.max(0, Math.min(lines.length - 1, finalIdx));
    setTimeout(() => requestAnimationFrame(() => fitCardBlankLines(finalIdx, cardH, lineHeightPx)), 180);
  }
  // A card just added with "/" gets the empty lines its height needs so it never covers text below
  document.addEventListener('bn-card-inserted', (ev) => {
    try {
      const ta = $('noteContentInput');
      const want = ev && ev.detail && ev.detail.line;
      if (!ta || !want) return;
      // another note was opened meanwhile: its text is none of this card's business
      const noteId = (ev.detail && ev.detail.noteId) || editorShownId;
      const noOpen = !!(ev.detail && ev.detail.noOpen);
      const same = () => !editorSwitchTimer && editorShownId === noteId;
      if (!same()) return;
      const later = (open) => setTimeout(() => { if (same()) open(idx); }, 60);
      const lines = String(ta.value || '').replace(/\r/g, '').split('\n');
      const caretLine = String(ta.value || '').slice(0, ta.selectionStart || 0).split('\n').length - 1;
      let idx = -1, best = Infinity;
      lines.forEach((l, i) => { if (l === want && Math.abs(i - caretLine) < best) { best = Math.abs(i - caretLine); idx = i; } });
      if (idx < 0) return;
      // A brand-new card never reuses the size of an earlier card: drop its own key and every size left by
      // cards that are gone (otherwise the new card would adopt one of them), then fit once it is redrawn
      const pruned = pruneOrphanCardSizes();
      if ((forgetCardSizeAt(idx, want) || pruned) && !(ev.detail && ev.detail.again)) {
        if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
        setTimeout(() => document.dispatchEvent(new CustomEvent('bn-card-inserted', { detail: { line: want, again: true, noteId, noOpen } })), 120);
        return;
      }
      const card = document.querySelector(cardSelectorAt(idx));
      if (!card || !card.offsetHeight) {
        // a brand-new note draws its first card a moment later: look again for up to ~1.5 s
        const tries = (ev.detail && ev.detail.tries) || 0;
        if (tries < 10) setTimeout(() => document.dispatchEvent(new CustomEvent('bn-card-inserted', { detail: { line: want, again: true, tries: tries + 1, noteId, noOpen } })), 150);
        return;
      }
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 25.5;
      const cardH = card.offsetHeight; // measured now: fitting the card above redraws this one
      // If a card right above was saved with too few blank lines (e.g. an older note), fit it first so this card never overlaps it
      let prevIdx = idx - 1;
      while (prevIdx >= 0 && lines[prevIdx] === '') prevIdx--;
      if (prevIdx >= 0) {
        const prevCard = document.querySelector(cardSelectorAt(prevIdx));
        if (prevCard && prevCard.offsetHeight) {
          const prevNeed = cardLinesNeeded(prevIdx, prevCard.offsetHeight, lh);
          const prevBlanks = countBlanksAfter(lines, prevIdx);
          if (prevNeed > prevBlanks) {
            fitCardBlankLines(prevIdx, prevCard.offsetHeight, lh);
            idx += (prevNeed - prevBlanks);
          }
        }
      }
      // a new /code, /quote, /spoiler, /todo or /timeline opens its editor right away (like /weather)
      if (!noOpen) {
        if (parseBlockLine(want)) later(openBlockEditModal);
        else if (parsePollLine(want)) later(openPollModal);
        else if (parseTodoLine(want)) later(openTodoEditModal);
        else if (parseTimelines(want).length) later(openTimelineEditModal);
      }
      fitCardBlankLines(idx, cardH, lh);
    } catch (_) {}
  });

  // ---- /todo interactive checklist cards ----
  const TODO_LINE_RE = /^[ \t\u00A0]*(\/(?:todo|yapilacak|yapılacak|liste))[ \t\u00A0]+(.+)$/i;
  const TODO_ITEM_RE_G = /\[( |x|X)\]\s*["“”']([^"“”']+)["“”']/g;
  function parseTodoLine(lineText) {
    const m = TODO_LINE_RE.exec(String(lineText || ''));
    if (!m) return null;
    const prefix = m[1];
    const items = [];
    TODO_ITEM_RE_G.lastIndex = 0;
    let im;
    while ((im = TODO_ITEM_RE_G.exec(m[2]))) {
      const text = String(im[2] || '').trim();
      if (!text) continue;
      items.push({ done: im[1].toLowerCase() === 'x', text });
    }
    return items.length ? { prefix, items } : null;
  }
  function sortTodoItems(items) {
    const open = [], done = [];
    (items || []).forEach((it) => { if (it && it.text) (it.done ? done : open).push({ done: !!it.done, text: String(it.text).trim() }); });
    return open.concat(done);
  }
  function formatTodoLine(prefix, items) {
    const sorted = sortTodoItems(items);
    if (!sorted.length) return '';
    const escQ = (s) => String(s || '').replace(/["“”]/g, "'").replace(/[\r\n]+/g, ' ').trim();
    return (prefix || '/todo') + ' (' + sorted.map((it) => `[${it.done ? 'x' : ' '}] "${escQ(it.text)}"`).join(' ') + ')';
  }
  // Items changed outside this view (desktop widget, another device): find the saved size of the same card by
  // the items it shares with an old size key that no other card of this note uses, and move it to the new key.
  function adoptCardSize(sizes, newKey, usedKeys) {
    if (!sizes || !newKey || sizes[newKey]) return sizes ? sizes[newKey] : null;
    const want = new Set(newKey.split('|').filter(Boolean));
    if (!want.size) return null;
    let best = null, bestScore = 0;
    Object.keys(sizes).forEach((k) => {
      if (usedKeys.has(k)) return;
      const have = k.split('|').filter(Boolean);
      const common = have.filter((x) => want.has(x)).length;
      const score = common / Math.max(want.size, have.length);
      if (common > 0 && score > bestScore) { bestScore = score; best = k; }
    });
    if (!best || bestScore < 0.34) return null;
    sizes[newKey] = sizes[best];
    delete sizes[best];
    try { global.BN_STORAGE.persist(); } catch (_) {}
    return sizes[newKey];
  }
  function todoSizeKeyOf(items, lineIdx) {
    return (items || []).map((x) => x.text).sort().join('|') || ('todo_' + lineIdx);
  }
  function applyTodoLineUpdate(lineIdx, nextLineText) {
    // Keep a resized card's size when its tasks change (the size is keyed by the task texts)
    try {
      const note = global.BN_STORAGE.getActiveNote();
      const pv = note ? plainView(note) : null;
      if (note && pv && note.todoSizes && nextLineText) {
        const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
        const oldP = parseTodoLine(lines[lineIdx]);
        const newP = parseTodoLine(nextLineText);
        if (oldP && newP) {
          const oldKey = todoSizeKeyOf(oldP.items, lineIdx), newKey = todoSizeKeyOf(newP.items, lineIdx);
          if (oldKey !== newKey && note.todoSizes[oldKey]) {
            note.todoSizes[newKey] = Object.assign({}, note.todoSizes[oldKey]);
            delete note.todoSizes[oldKey];
          }
        }
      }
    } catch (_) {}
    updateTimelineLineInActiveNote(lineIdx, nextLineText ? nextLineText : null);
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    if (nextLineText) markCardRefit(lineIdx);

  }
  function toggleTodoItem(lineIdx, itemIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!pv) return;
    const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    const parsed = parseTodoLine(lines[lineIdx]);
    if (!parsed || itemIdx < 0 || itemIdx >= parsed.items.length) return;
    parsed.items[itemIdx].done = !parsed.items[itemIdx].done;
    applyTodoLineUpdate(lineIdx, formatTodoLine(parsed.prefix, parsed.items));
  }
  function deleteTodoList(lineIdx) {
    forgetCardSizeAt(lineIdx);
    dropCardReservedLines(lineIdx, `.bn-todo-card[data-todo-card-line="${lineIdx}"]`);
    applyTodoLineUpdate(lineIdx, '');
  }
  // A card that goes away also takes the empty lines it reserved for its height (never lines with text)
  function dropCardReservedLines(lineIdx, cardSelector) {
    try {
      const ta = $('noteContentInput');
      const card = document.querySelector(cardSelector);
      if (!ta || ta.readOnly || !card || !global.BN_EDITOR.spliceBlankLines) return;
      const lh = parseFloat(getComputedStyle(ta).lineHeight) || 25.5;
      const lines = String(ta.value || '').replace(/\r/g, '').split('\n');
      const blanks = countBlanksAfter(lines, lineIdx);
      const isLast = lineIdx + 1 + blanks >= lines.length;
      // at the end of the note one empty line stays for the caret
      const owned = Math.min(cardLinesNeeded(lineIdx, card.offsetHeight, lh), isLast ? Math.max(0, blanks - 1) : blanks);
      if (owned > 0) global.BN_EDITOR.spliceBlankLines(lineIdx + 1, owned, 0);
    } catch (_) {}
  }
  // Remove saved card sizes whose card no longer exists in the active note
  function pruneOrphanCardSizes() {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!note || !pv) return false;
    const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
    const todoKeys = new Set(), tlKeys = new Set();
    lines.forEach((l, i) => { const p = parseTodoLine(l); if (p) todoKeys.add(todoSizeKeyOf(p.items, i)); });
    parseTimelines(pv.content || '').forEach((g) => tlKeys.add(g.items.map((x) => x.label).join('|') || ('line_' + g.lineIdx)));
    let changed = false;
    const blockKeys = new Set();
    lines.forEach((l) => { const b = parseBlockLine(l); if (b) blockKeys.add(blockSizeKey(b.kind, b.text)); const pl = parsePollLine(l); if (pl) blockKeys.add(pollSizeKey(pl)); const sd = global.BN_SCHED.parse(l); if (sd) blockKeys.add(global.BN_SCHED.sizeKey(sd)); });
    [['todoSizes', todoKeys], ['timelineSizes', tlKeys], ['blockSizes', blockKeys]].forEach(([field, keep]) => {
      const m = note[field];
      if (!m) return;
      Object.keys(m).forEach((k) => { if (!keep.has(k)) { delete m[k]; changed = true; } });
    });
    if (changed) global.BN_STORAGE.persist();
    return changed;
  }
  // A deleted card forgets its size, so a new card with the same items starts at the default size
  function forgetCardSizeAt(lineIdx, lineText) {
    try {
      const note = global.BN_STORAGE.getActiveNote();
      if (!note) return false;
      let line = lineText;
      if (line == null) {
        const pv = plainView(note);
        line = pv ? String(pv.content || '').replace(/\r\n?/g, '\n').split('\n')[lineIdx] : '';
      }
      let changed = false;
      const todo = parseTodoLine(line);
      if (todo && note.todoSizes) {
        const k = todoSizeKeyOf(todo.items, lineIdx);
        if (note.todoSizes[k]) { delete note.todoSizes[k]; changed = true; }
      }
      const tl = parseTimelines(line || '')[0];
      if (tl && note.timelineSizes) {
        const k = tl.items.map((x) => x.label).join('|') || ('line_' + lineIdx);
        if (note.timelineSizes[k]) { delete note.timelineSizes[k]; changed = true; }
      }
      if (changed) global.BN_STORAGE.persist();
      return changed;
    } catch (_) { return false; }
  }
  // A pasted list -> tasks: one per line, list markers dropped ("- ", "* ", "• ", "1. ", "[ ] "); "[x]", "☑", "✓" mark a done task
  function todoItemsFromText(raw) {
    return String(raw || '').replace(/\r\n?/g, '\n').split('\n').map((line) => {
      let s = line.replace(/\t/g, ' ').trim();
      let done = false;
      s = s.replace(/^(?:[-*+•·▪◦‣–—]|\d{1,3}[.)]|[a-zA-Z][.)](?=\s))\s+/, '');
      const box = /^(?:\[([ xX✓✔]?)\]|([☐☑☒✓✔✅]))\s*/.exec(s);
      if (box) { done = /[xX✓✔]/.test(box[1] || '') || /[☑☒✓✔✅]/.test(box[2] || ''); s = s.slice(box[0].length); }
      s = s.trim();
      return s ? { done, text: s } : null;
    }).filter(Boolean);
  }
  const ROW_GRIP_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
  // Rows of a list reorder by dragging their .bn-row-grip (mouse, pen and touch). The other rows slide aside while
  // dragging, the list scrolls when the pointer nears its top or bottom edge, and onMove(from, to) gets the result.
  function bindRowReorder(list, rowSel, onMove) {
    const scroller = () => {
      for (let el = list; el && el !== document.body; el = el.parentElement) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el;
      }
      return null;
    };
    list.querySelectorAll(rowSel + ' .bn-row-grip').forEach((grip) => {
      grip.addEventListener('pointerdown', (ev) => {
        if (ev.button > 0) return;
        const row = grip.closest(rowSel);
        const rows = Array.from(list.querySelectorAll(rowSel));
        const from = rows.indexOf(row);
        if (!row || from < 0 || rows.length < 2) return;
        ev.preventDefault();
        if (document.activeElement && document.activeElement.blur && list.contains(document.activeElement)) document.activeElement.blur();
        const sc = scroller();
        const startY = ev.clientY, startScroll = sc ? sc.scrollTop : 0;
        const tops = rows.map((r) => r.offsetTop);
        const step = rows.length > 1 ? Math.max(8, tops[1] - tops[0]) : row.offsetHeight;
        let to = from, lastY = ev.clientY, raf = 0;
        row.classList.add('row-dragging');
        list.classList.add('rows-reordering');
        try { grip.setPointerCapture(ev.pointerId); } catch (_) {}
        const paint = () => {
          const dy = lastY - startY + ((sc ? sc.scrollTop : 0) - startScroll);
          row.style.transform = `translateY(${dy}px)`;
          to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / step)));
          rows.forEach((r, i) => {
            if (r === row) return;
            const shift = (from < to && i > from && i <= to) ? -step : (from > to && i < from && i >= to) ? step : 0;
            r.style.transform = shift ? `translateY(${shift}px)` : '';
          });
        };
        const autoScroll = () => {
          raf = 0;
          if (!sc) return;
          const b = sc.getBoundingClientRect();
          const edge = 36;
          const v = lastY < b.top + edge ? -Math.ceil((b.top + edge - lastY) / 4) : lastY > b.bottom - edge ? Math.ceil((lastY - (b.bottom - edge)) / 4) : 0;
          if (v) { sc.scrollTop += v; paint(); raf = requestAnimationFrame(autoScroll); }
        };
        const move = (e) => { lastY = e.clientY; paint(); if (!raf) raf = requestAnimationFrame(autoScroll); };
        const end = () => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', end);
          grip.removeEventListener('pointercancel', end);
          if (raf) cancelAnimationFrame(raf);
          rows.forEach((r) => { r.style.transform = ''; });
          row.classList.remove('row-dragging');
          list.classList.remove('rows-reordering');
          if (to !== from) { hapticFeedback('tick'); onMove(from, to); }
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', end);
        grip.addEventListener('pointercancel', end);
      });
    });
  }
  function openTodoEditModal(lineIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || note.protectEdit) return;
    const pv = plainView(note);
    if (!pv) return;
    const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    const parsed = parseTodoLine(lines[lineIdx]);
    if (!parsed) return;
    const items = parsed.items.map((x) => ({ done: !!x.done, text: x.text }));
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    if (!host) return;
    const renderRows = () => {
      const list = host.querySelector('#bnTodoEditList');
      if (!list) return;
      list.innerHTML = items.map((it, idx) =>
        `<div class="bn-todo-edit-item" data-idx="${idx}">` +
          `<span class="bn-row-grip" role="button" tabindex="-1" title="${esc(t('todoDragHint'))}" aria-label="${esc(t('todoDragHint'))}">${ROW_GRIP_SVG}</span>` +
          `<input type="text" class="bn-input bn-todo-edit-txt" value="${esc(it.text)}" placeholder="${esc(t('todoItemPlaceholder'))}" />` +
          `<button type="button" class="bn-tl-edit-remove" data-rm="${idx}" title="${esc(t('pillDelete'))}">×</button>` +
        `</div>`
      ).join('');
      list.querySelectorAll('.bn-todo-edit-item').forEach((row) => {
        const idx = Number(row.getAttribute('data-idx'));
        const txt = row.querySelector('.bn-todo-edit-txt');
        const rm = row.querySelector('.bn-tl-edit-remove');
        if (txt) {
          txt.addEventListener('input', () => { items[idx].text = txt.value; });
          // A list pasted into a task: every line becomes its own task
          txt.addEventListener('paste', (ev) => {
            const raw = ev.clipboardData ? ev.clipboardData.getData('text/plain') : '';
            if (!/\r|\n/.test(String(raw || '').trim())) return;
            const rawLines = String(raw).replace(/\r\n?/g, '\n').split('\n');
            // the first pasted line continues the task the caret is in; every further line is a new task
            const first = todoItemsFromText(rawLines[0])[0] || null;
            const rest = todoItemsFromText(rawLines.slice(1).join('\n'));
            if (!rest.length) return;
            ev.preventDefault();
            const s = txt.selectionStart != null ? txt.selectionStart : txt.value.length;
            const e2 = txt.selectionEnd != null ? txt.selectionEnd : s;
            const before = txt.value.slice(0, s), after = txt.value.slice(e2);
            if (!before.trim()) {
              // caret at the start of a task: the pasted tasks go above it, the task itself stays as it is
              const all = todoItemsFromText(raw).map((p) => ({ done: p.done, text: p.text }));
              if (after.trim()) items.splice(idx, 1, ...all, { done: !!items[idx].done, text: after.trim() });
              else items.splice(idx, 1, ...all);
              renderRows();
              const at = list.querySelector(`.bn-todo-edit-item[data-idx="${idx + all.length - 1}"] .bn-todo-edit-txt`);
              if (at) { at.focus(); at.setSelectionRange(at.value.length, at.value.length); }
              return;
            }
            const curText = before + (first ? first.text : '');
            const added = rest.map((p) => ({ done: p.done, text: p.text }));
            if (curText.trim()) added.unshift({ done: before.trim() ? !!items[idx].done : !!(first && first.done), text: curText });
            added[added.length - 1].text += after;
            items.splice(idx, 1, ...added);
            renderRows();
            const lastInp = list.querySelector(`.bn-todo-edit-item[data-idx="${idx + added.length - 1}"] .bn-todo-edit-txt`);
            if (lastInp) { lastInp.focus(); const p = lastInp.value.length - after.length; lastInp.setSelectionRange(p, p); }
          });
          txt.addEventListener('keydown', (ev) => {
            // Alt+↑ / Alt+↓ moves the task one place (same as dragging its grip)
            if (ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
              ev.preventDefault();
              const to = idx + (ev.key === 'ArrowUp' ? -1 : 1);
              if (to < 0 || to >= items.length) return;
              const caret = txt.selectionStart;
              items.splice(to, 0, items.splice(idx, 1)[0]);
              renderRows();
              const moved = list.querySelector(`.bn-todo-edit-item[data-idx="${to}"] .bn-todo-edit-txt`);
              if (moved) { moved.focus(); try { moved.setSelectionRange(caret, caret); } catch (_) {} }
              return;
            }
            if (ev.key === 'Enter') {
              ev.preventDefault();
              items.splice(idx + 1, 0, { done: false, text: '' });
              renderRows();
              const nextInp = list.querySelector(`.bn-todo-edit-item[data-idx="${idx + 1}"] .bn-todo-edit-txt`);
              if (nextInp) nextInp.focus();
            }
          });
        }
        if (rm) rm.addEventListener('click', () => { items.splice(idx, 1); renderRows(); });
      });
      bindRowReorder(list, '.bn-todo-edit-item', (from, to) => {
        items.splice(to, 0, items.splice(from, 1)[0]);
        renderRows();
      });
    };
    const copyIco = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
    const pasteIco = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1"></rect></svg>';
    host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title">☑ ${esc(t('todoEditTitle'))}</h3>` +
      `<div class="bn-todo-edit-tools"><button type="button" class="icon-btn" id="btnTodoCopyAll" title="${esc(t('todoCopyList'))}" aria-label="${esc(t('todoCopyList'))}">${copyIco}</button>` +
      `<button type="button" class="icon-btn" id="btnTodoPasteList" title="${esc(t('todoPasteList'))}" aria-label="${esc(t('todoPasteList'))}">${pasteIco}</button></div>` +
      `<button type="button" class="icon-btn" id="btnCloseTodoEdit">✕</button></div>` +
      `<div class="modal-body" style="display:flex;flex-direction:column;gap:10px;"><div id="bnTodoEditList" class="bn-tl-edit-list"></div></div>` +
      `<div class="modal-footer bn-modal-3btn-footer">` +
      `<button type="button" class="bn-btn bn-btn-add" id="btnTodoAddRow">${esc(t('todoAddRow'))}</button>` +
      `<button type="button" class="bn-btn" id="btnTodoCancel">${esc(t('cancel'))}</button>` +
      `<button type="button" class="bn-btn primary" id="btnTodoSave">${esc(t('save'))}</button>` +
      `</div></div>`;
    openModal('confirmModal');
    renderRows();
    const close = () => closeModal('confirmModal');
    $('btnCloseTodoEdit').addEventListener('click', close);
    $('btnTodoCancel').addEventListener('click', close);
    // Copy: the tasks one under another (pastes as a list anywhere, e.g. Notepad)
    const listText = () => items.map((x) => String(x.text || '').trim()).filter(Boolean).join('\r\n');
    const copyAll = async () => {
      const text = listText();
      if (!text) return;
      const ok = global.BN_BRIDGE && global.BN_BRIDGE.writeClipboardText ? await global.BN_BRIDGE.writeClipboardText(text) : false;
      showMiniPopup(t('appName'), ok ? t('todoListCopied') : t('todoClipboardFailed'), ok ? 'info' : 'error');
    };
    // Paste: every line of the clipboard becomes a task (empty tasks are replaced first)
    const appendFromText = (raw) => {
      const parts = todoItemsFromText(raw);
      if (!parts.length) { showMiniPopup(t('appName'), t('todoClipboardEmpty'), 'info'); return; }
      for (let k = items.length - 1; k >= 0; k--) if (!String(items[k].text || '').trim()) items.splice(k, 1);
      parts.forEach((p) => items.push({ done: p.done, text: p.text }));
      renderRows();
      const last = host.querySelector(`.bn-todo-edit-item[data-idx="${items.length - 1}"] .bn-todo-edit-txt`);
      if (last) { last.focus(); last.setSelectionRange(last.value.length, last.value.length); }
    };
    $('btnTodoCopyAll').addEventListener('click', copyAll);
    $('btnTodoPasteList').addEventListener('click', async () => {
      appendFromText(global.BN_BRIDGE && global.BN_BRIDGE.readClipboardText ? await global.BN_BRIDGE.readClipboardText() : '');
    });
    // Keyboard: Ctrl+C with no text selected in a task copies the whole list (a selection inside a task copies
    // only that, as usual); Ctrl+V outside a task adds the clipboard's lines as tasks (inside a task the paste
    // handler above splits a multi-line list)
    const dialog = host.querySelector('.modal-dialog');
    const isTaskInput = (x) => !!(x && x.classList && x.classList.contains('bn-todo-edit-txt'));
    dialog.addEventListener('copy', (ev) => {
      const a = document.activeElement;
      if (isTaskInput(a) && a.selectionStart !== a.selectionEnd) return;
      const sel = global.getSelection ? String(global.getSelection() || '') : '';
      if (!isTaskInput(a) && sel.trim()) return;
      const text = listText();
      if (!text || !ev.clipboardData) return;
      ev.preventDefault();
      ev.clipboardData.setData('text/plain', text);
      showMiniPopup(t('appName'), t('todoListCopied'), 'info');
    });
    dialog.addEventListener('paste', (ev) => {
      if (isTaskInput(ev.target) || isTaskInput(document.activeElement)) return;
      const raw = ev.clipboardData ? ev.clipboardData.getData('text/plain') : '';
      if (!raw) return;
      ev.preventDefault();
      appendFromText(raw);
    });
    // a button or the dialog itself has focus: copy / paste events only reach editable or focused targets in
    // some web views, so Ctrl+C / Ctrl+V are handled from the key too
    dialog.addEventListener('keydown', (ev) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.shiftKey) return;
      const k = String(ev.key || '').toLowerCase();
      if (isTaskInput(document.activeElement)) return;
      if (k === 'c' && !(global.getSelection && String(global.getSelection() || '').trim())) { ev.preventDefault(); copyAll(); }
      else if (k === 'v') {
        ev.preventDefault();
        (async () => appendFromText(global.BN_BRIDGE && global.BN_BRIDGE.readClipboardText ? await global.BN_BRIDGE.readClipboardText() : ''))();
      }
    });
    if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1');
    setTimeout(() => { if (!dialog.contains(document.activeElement)) { try { dialog.focus({ preventScroll: true }); } catch (_) {} } }, 40);
    $('btnTodoAddRow').addEventListener('click', () => {
      items.push({ done: false, text: '' });
      renderRows();
      const last = host.querySelector(`.bn-todo-edit-item[data-idx="${items.length - 1}"] .bn-todo-edit-txt`);
      if (last) last.focus();
    });
    $('btnTodoSave').addEventListener('click', () => {
      const valid = items.map((x) => ({ done: !!x.done, text: String(x.text || '').trim() })).filter((x) => x.text);
      close();
      applyTodoLineUpdate(lineIdx, formatTodoLine(parsed.prefix, valid));
    });
  }
  let hoveredTodoLine = null, todoCardCopyBound = false;
  function ensureTodoCardCopy() {
    if (todoCardCopyBound) return;
    todoCardCopyBound = true;
    document.addEventListener('copy', (ev) => {
      if (hoveredTodoLine == null || anyModalOpen()) return;
      const card = document.querySelector(`.bn-todo-card[data-todo-card-line="${hoveredTodoLine}"]`);
      if (!card || !card.matches(':hover')) { hoveredTodoLine = null; return; }
      // a selection the user made (note text, an input) is copied as usual
      const a = document.activeElement;
      if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT') && a.selectionStart !== a.selectionEnd) return;
      if (global.getSelection && String(global.getSelection() || '').trim() && !(a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT'))) return;
      const note = global.BN_STORAGE.getActiveNote();
      const pv = note ? plainView(note) : null;
      const parsed = pv ? parseTodoLine(String(pv.content || '').replace(/\r\n?/g, '\n').split('\n')[hoveredTodoLine]) : null;
      if (!parsed || !ev.clipboardData) return;
      ev.preventDefault();
      ev.clipboardData.setData('text/plain', parsed.items.map((x) => x.text).join('\r\n'));
      showMiniPopup(t('appName'), t('todoListCopied'), 'info');
    }, true);
  }
  const todoListScroll = new Map();
  function renderInlineTodoCard(host, lineIdx, rawText, lineHeightPx) {
    if (!host) return;
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    const parsed = parseTodoLine(lines[lineIdx]);
    if (!parsed || !parsed.items.length) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const editHint = esc(t('cardEditHint'));
    const delLabel = esc(t('pillDelete'));
    const resizeHint = esc(t('tlResizeHint') || (global.BN_I18N.getLanguage() === 'tr' ? 'Boyutlandır' : 'Resize'));
    const rows = parsed.items.map((it, idx) =>
      `<div class="bn-todo-row${it.done ? ' done' : ''}" data-todo-item="${idx}">` +
        `<button type="button" class="bn-todo-chk" data-todo-chk="${idx}" aria-pressed="${it.done ? 'true' : 'false'}">${it.done ? '✓' : ''}</button>` +
        `<span class="bn-todo-text">${esc(it.text)}</span>` +
      `</div>`
    ).join('');
    const sizeKey = todoSizeKeyOf(parsed.items, lineIdx);
    const activeNote = global.BN_STORAGE.getActiveNote();
    let savedSz = activeNote && activeNote.todoSizes && activeNote.todoSizes[sizeKey];
    if (!savedSz && activeNote && activeNote.todoSizes) {
      const used = new Set();
      lines.forEach((l, i) => { if (i !== lineIdx) { const p = parseTodoLine(l); if (p) used.add(todoSizeKeyOf(p.items, i)); } });
      savedSz = adoptCardSize(activeNote.todoSizes, sizeKey, used);
    }
    const maxLineW = getNoteLineMaxWidth(parseFloat(host.style.width) || (host.parentElement && host.parentElement.clientWidth) || 600);
    const mobileFull = isCompactUi();
    if (!mobileFull && savedSz && savedSz.w) {
      host.style.width = Math.max(180, Math.min(maxLineW, Math.round(savedSz.w))) + 'px';
    } else {
      host.style.width = maxLineW + 'px';
    }
    host.innerHTML = `<div class="bn-todo-card" data-todo-card-line="${lineIdx}" title="${editHint}">` +
      `<button type="button" class="pill-del-btn" data-todo-del-line="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      `<div class="bn-todo-list">${rows}</div><div class="bn-tl-resize-handle" title="${resizeHint}" aria-label="${resizeHint}"></div></div>`;
    const card = host.querySelector('.bn-todo-card');
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    // A resized card can be shorter than its list (down to ~3 tasks): the rest scrolls inside the card
    const fullH = Math.max(40, parsed.items.length * 28 + 16);
    const minH = Math.min(fullH, Math.max(40, Math.min(parsed.items.length, 3) * 28 + 16));
    const defaultH = Math.max(fullH, Math.round(parsed.items.length * lh + 16));
    if (card) {
      if (!mobileFull && savedSz && savedSz.h) {
        card.style.height = Math.max(minH, Math.min(520, Math.round(savedSz.h))) + 'px';
      } else {
        card.style.height = 'auto';
        card.style.minHeight = minH + 'px';
      }
    }
    if (card) refitCardIfPending(lineIdx, card, lh);
    const delBtn = host.querySelector('.pill-del-btn[data-todo-del-line]');
    if (delBtn) {
      delBtn.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
      delBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); deleteTodoList(lineIdx); });
    }
    host.querySelectorAll('.bn-todo-chk[data-todo-chk]').forEach((chk) => {
      chk.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
      chk.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        toggleTodoItem(lineIdx, Number(chk.getAttribute('data-todo-chk')));
      });
    });
    const resizeHandle = host.querySelector('.bn-tl-resize-handle');
    if (resizeHandle && card) {
      resizeHandle.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        const note = global.BN_STORAGE.getActiveNote();
        if (note && note.protectEdit) return;
        ev.preventDefault(); ev.stopPropagation();
        const startX = ev.clientX, startY = ev.clientY;
        const startW = host.getBoundingClientRect().width || maxLineW;
        const startH = card.getBoundingClientRect().height || defaultH;
        const lineW = getNoteLineMaxWidth(maxLineW);
        let curW = startW, curH = startH;
        card.classList.add('resizing');
        const onMove = (mv) => {
          curW = Math.max(180, Math.min(lineW, Math.round(startW + (mv.clientX - startX))));
          curH = Math.max(minH, Math.min(520, Math.round(startH + (mv.clientY - startY))));
          host.style.width = curW + 'px';
          card.style.height = curH + 'px';
        };
        const onEnd = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onEnd, true);
          window.removeEventListener('pointercancel', onEnd, true);
          card.classList.remove('resizing');
          if (note) {
            if (!note.todoSizes) note.todoSizes = {};
            note.todoSizes[sizeKey] = { w: curW, h: curH };
            global.BN_STORAGE.persist();
          }
          fitCardBlankLines(lineIdx, curH, lh);
        };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onEnd, true);
        window.addEventListener('pointercancel', onEnd, true);
      });
    }
    if (card) {
      // Ctrl+C while the mouse is over the card copies its tasks one under another
      card.addEventListener('mouseenter', () => { hoveredTodoLine = lineIdx; });
      card.addEventListener('mouseleave', () => { if (hoveredTodoLine === lineIdx) hoveredTodoLine = null; });
      ensureTodoCardCopy();
      // Once a hold picked the card up, the finger moves the card instead of scrolling the page
      card.addEventListener('touchmove', (tv) => { if (card.__dragArmed && tv.cancelable) tv.preventDefault(); }, { passive: false });
      // The list keeps its own scroll position when the card is drawn again (typing, sync, ticking a task)
      const list = card.querySelector('.bn-todo-list');
      const scrollKey = (activeNote ? activeNote.id : '') + ':' + lineIdx;
      if (list) {
        const keep = todoListScroll.get(scrollKey);
        if (keep) requestAnimationFrame(() => { list.scrollTop = keep; });
        list.addEventListener('scroll', () => { todoListScroll.set(scrollKey, list.scrollTop); }, { passive: true });
        list.addEventListener('wheel', (wv) => { if (list.scrollHeight > list.clientHeight + 1) wv.stopPropagation(); }, { passive: true });
      }
      card.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const note = global.BN_STORAGE.getActiveNote();
        if (note && note.protectEdit) return;
        const fullW = getNoteLineMaxWidth(maxLineW);
        host.style.width = fullW + 'px';
        if (note && note.todoSizes && note.todoSizes[sizeKey]) {
          delete note.todoSizes[sizeKey].w;
          if (!note.todoSizes[sizeKey].h) delete note.todoSizes[sizeKey];
          global.BN_STORAGE.persist();
        }
      });
      card.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 || ev.target.closest('.pill-del-btn, .bn-tl-resize-handle, .bn-todo-chk')) return;
        // Touch: a moving finger scrolls (the list or the note); a short still hold picks the card up
        const touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
        if (!touch) ev.preventDefault();
        ev.stopPropagation();
        const note = global.BN_STORAGE.getActiveNote();
        const canDrag = !!(note && !note.protectEdit && global.BN_EDITOR && global.BN_EDITOR.getLineCoords && global.BN_EDITOR.moveLineText);
        const startX = ev.clientX, startY = ev.clientY;
        const startTop = parseFloat(host.style.top) || 0;
        let dragging = false, targetLine = lineIdx, dropLine = null, lineCoords = null;
        let armed = !touch, scrolled = false, armTimer = 0;
        if (touch && canDrag) {
          armTimer = setTimeout(() => {
            armTimer = 0; armed = true; card.__dragArmed = true; card.classList.add('drag-armed');
            hapticFeedback('grab');
          }, 320);
        }
        const cmdLayer = $('cmdRunLayer');
        const cleanup = () => {
          window.removeEventListener('pointermove', onMove, true);
          window.removeEventListener('pointerup', onUp, true);
          window.removeEventListener('pointercancel', onCancel, true);
          if (armTimer) { clearTimeout(armTimer); armTimer = 0; }
          card.__dragArmed = false; card.classList.remove('drag-armed');
          host.classList.remove('dragging');
          if (dropLine && dropLine.parentNode) dropLine.parentNode.removeChild(dropLine);
          dropLine = null;
        };
        const onMove = (mv) => {
          const dy = mv.clientY - startY, dx = mv.clientX - startX;
          if (!armed) {
            // moved before the hold finished: this is a scroll, leave it to the browser
            if (Math.hypot(dx, dy) > 8) { scrolled = true; cleanup(); }
            return;
          }
          if (!dragging) {
            if (!canDrag || Math.hypot(dx, dy) < 6) return;
            dragging = true;
            lineCoords = global.BN_EDITOR.getLineCoords();
            host.classList.add('dragging');
            if (cmdLayer) {
              dropLine = document.createElement('div');
              dropLine.className = 'bn-tl-drop-line';
              cmdLayer.appendChild(dropLine);
            }
          }
          const cardTop = Math.max(0, startTop + dy);
          host.style.top = Math.round(cardTop) + 'px';
          if (lineCoords && lineCoords.length) {
            let best = lineCoords[0], bestDist = Infinity;
            for (let i = 0; i < lineCoords.length; i++) {
              const dist = Math.abs(cardTop - lineCoords[i].y);
              if (dist < bestDist) { bestDist = dist; best = lineCoords[i]; }
            }
            targetLine = best.lineIdx;
            if (dropLine) dropLine.style.top = Math.max(0, Math.round(best.y)) + 'px';
          }
        };
        const onUp = () => {
          const wasDrag = dragging, dst = targetLine;
          cleanup();
          if (scrolled) return;
          if (!wasDrag) openTodoEditModal(lineIdx);
          else { host.style.top = Math.round(startTop) + 'px'; moveInlineCard(lineIdx, dst, card, lh); }
        };
        const onCancel = () => { cleanup(); host.style.top = Math.round(startTop) + 'px'; };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
      });
    }
  }

  // ---- /code, /quote, /spoiler cards: same behavior as the todo / timeline cards ----
  function parseBlockLine(line) { return global.BN_EDITOR.parseBlockLine(line); }
  const formatBlockLine = (kind, text, meta) => global.BN_EDITOR.formatBlockLine(kind, text, meta);
  const BLOCK_SHELLS = { cmd: 'Command Prompt', ps1: 'PowerShell', sh: 'Linux Shell' };
  const BLOCK_RUN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
  // The title's own style (values are checked by the parser)
  const blockTitleClass = (m) => 'bn-block-title' + ['b', 'i', 'u', 's'].map((k) => (m[k] ? ' t-' + k : '')).join('') + (m.z ? ' z-' + m.z : '');
  function blockSizeKey(kind, text) {
    let h = 0; const s = String(text || '');
    for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
    return kind + ':' + (h >>> 0).toString(36) + ':' + s.length;
  }
  const blockListScroll = new Map();
  // Phones keep their own card width (wm) so a narrow phone width never shrinks the card on a desktop.
  function cardWidthPatch(w) { return isCompactUi() ? { wm: w } : { w }; }
  function savedCardWidth(sz) { return sz ? (isCompactUi() ? sz.wm : sz.w) : 0; }
  function setBlockSize(note, key, patch) {
    if (!note) return;
    if (!note.blockSizes) note.blockSizes = {};
    const v = Object.assign({}, note.blockSizes[key] || {}, patch);
    Object.keys(v).forEach((k) => { if (v[k] == null) delete v[k]; });
    if (Object.keys(v).length) note.blockSizes[key] = v; else delete note.blockSizes[key];
    global.BN_STORAGE.persist();
  }
  function updateBlockLine(lineIdx, nextText, nextMeta) {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!note || !pv) return;
    const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
    const old = parseBlockLine(lines[lineIdx]);
    if (!old) return;
    if (nextText == null) {
      if (note.blockSizes) { delete note.blockSizes[blockSizeKey(old.kind, old.text)]; global.BN_STORAGE.persist(); }
      dropCardReservedLines(lineIdx, `.bn-block-card[data-block-line="${lineIdx}"]`);
      updateTimelineLineInActiveNote(lineIdx, null);
    } else {
      // the size and open state move to the new text
      const ok = blockSizeKey(old.kind, old.text), nk = blockSizeKey(old.kind, nextText);
      if (note.blockSizes && note.blockSizes[ok] && ok !== nk) { note.blockSizes[nk] = note.blockSizes[ok]; delete note.blockSizes[ok]; }
      markCardRefit(lineIdx);
      updateTimelineLineInActiveNote(lineIdx, formatBlockLine(old.kind, nextText, nextMeta || old.meta));
    }
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  function openBlockEditModal(lineIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || editBlocked(note)) return;
    const pv = plainView(note);
    const lines = String((pv && pv.content) || '').replace(/\r\n?/g, '\n').split('\n');
    if (parsePollLine(lines[lineIdx])) { openPollModal(lineIdx); return; }
    const b = parseBlockLine(lines[lineIdx]);
    if (!b) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const icon = b.kind === 'code' ? '⌨' : b.kind === 'quote' ? '❝' : '🙈';
    const host = $('confirmModal');
    const meta = Object.assign({}, b.meta);
    if (b.kind === 'code' && !meta.sh) { meta.sh = 'cmd'; meta.m = 'file'; }
    const fmt = [['b', 'B', 'widgetBold'], ['i', 'I', 'widgetItalic'], ['u', 'U', 'widgetUnderline'], ['s', 'S', 'widgetStrike']];
    const titleRow = `<div class="bn-block-title-edit"><input type="text" id="blockEditTitle" class="bn-input" maxlength="200" autocomplete="off" placeholder="${esc(t('blockTitlePh'))}" aria-label="${esc(t('blockTitlePh'))}" value="${esc(meta.t || '')}" />` +
      `<div class="bn-block-title-tools">${fmt.map(([k, l, lk]) => `<button type="button" class="bn-btn t-${k}" data-title-fmt="${k}" title="${esc(t(lk))}" aria-label="${esc(t(lk))}">${l}</button>`).join('')}` +
      `<select id="blockTitleSize" class="bn-select" title="${esc(t('blockTitleSize'))}" aria-label="${esc(t('blockTitleSize'))}">${[['s', 'S'], ['', 'M'], ['l', 'L'], ['xl', 'XL']].map(([v, l]) => `<option value="${v}"${(meta.z || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>` +
      `<span class="bn-title-color"><button type="button" class="bn-btn" id="blockTitleWheel" title="${esc(t('fmtColorPick'))}" aria-label="${esc(t('fmtColorPick'))}"><span class="rfb-wheel"></span></button><input type="color" id="blockTitleColor" tabindex="-1" aria-hidden="true" value="${meta.c || '#ef4444'}" /></span>` +
      `<button type="button" class="bn-btn" id="blockTitleColorReset" title="${esc(t('widgetDefaultColor'))}" aria-label="${esc(t('widgetDefaultColor'))}">↺</button></div></div>`;
    const seg = (name, cur, opts) => `<div class="segmented" role="group" data-block-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${cur === v ? 'active' : ''}" aria-pressed="${cur === v}">${esc(l)}</button>`).join('')}</div>`;
    const runRow = `<div class="bn-block-run-opts">${seg('sh', meta.sh, Object.entries(BLOCK_SHELLS))}${seg('m', meta.m, [['file', t('codeAsFile')], ['lines', t('codeAsCommand')]])}</div><p class="bn-block-run-hint" id="blockRunHint"></p>`;
    host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title">${icon} ${esc(t('blockEditTitle_' + b.kind))}</h3><button type="button" class="icon-btn" id="btnBlockClose">✕</button></div>` +
      `<div class="modal-body">${b.kind === 'quote' ? '' : titleRow}${b.kind === 'code' ? runRow : ''}<textarea id="blockEditText" class="bn-input bn-block-edit-text${b.kind === 'code' ? ' mono' : ''}" spellcheck="${b.kind === 'code' ? 'false' : 'true'}" rows="10">${esc(b.text)}</textarea></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnBlockCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnBlockSave">${esc(t('save'))}</button></div></div>`;
    openModal('confirmModal');
    const ta = $('blockEditText');
    // the sample text of a new card is selected, so typing replaces it
    const sample = ['// kod', '// code', 'Gizli metin', 'Hidden text'].includes(b.text) && !b.meta.t && !b.meta.sh;
    setTimeout(() => { ta.focus(); ta.setSelectionRange(sample ? 0 : ta.value.length, ta.value.length); }, 40);
    const titleIn = $('blockEditTitle');
    if (titleIn) {
      const paint = () => {
        titleIn.className = 'bn-input ' + blockTitleClass(meta);
        titleIn.style.color = meta.c || '';
        host.querySelectorAll('[data-title-fmt]').forEach((x) => { const on = !!meta[x.dataset.titleFmt]; x.classList.toggle('active', on); x.setAttribute('aria-pressed', String(on)); });
        $('blockTitleColorReset').disabled = !meta.c;
      };
      host.querySelectorAll('[data-title-fmt]').forEach((x) => x.addEventListener('click', () => { const k = x.dataset.titleFmt; if (meta[k]) delete meta[k]; else meta[k] = 1; paint(); }));
      $('blockTitleSize').addEventListener('change', (ev) => { meta.z = ev.target.value; paint(); });
      const colorIn = $('blockTitleColor');
      ['input', 'change'].forEach((n) => colorIn.addEventListener(n, () => { meta.c = colorIn.value; paint(); }));
      $('blockTitleWheel').addEventListener('click', () => { try { if (typeof colorIn.showPicker === 'function') colorIn.showPicker(); else colorIn.click(); } catch (_) { colorIn.click(); } });
      $('blockTitleColorReset').addEventListener('click', () => { delete meta.c; paint(); });
      titleIn.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' || ev.isComposing) return;
        ev.preventDefault();
        if (ev.ctrlKey || ev.metaKey) $('btnBlockSave').click(); else ta.focus();
      });
      paint();
    }
    if (b.kind === 'code') {
      const hint = () => { $('blockRunHint').textContent = t(meta.m === 'lines' ? 'codeAsCommandHint' : 'codeAsFileHint'); };
      host.querySelectorAll('[data-block-seg] button').forEach((x) => x.addEventListener('click', () => {
        meta[x.parentElement.dataset.blockSeg] = x.dataset.v;
        x.parentElement.querySelectorAll('button').forEach((y) => { y.classList.toggle('active', y === x); y.setAttribute('aria-pressed', String(y === x)); });
        hint();
      }));
      hint();
    }
    // Tab inserts a tab in code; Ctrl+Enter saves
    ta.addEventListener('keydown', (ev) => {
      if (ev.key === 'Tab' && b.kind === 'code') { ev.preventDefault(); const s = ta.selectionStart; ta.setRangeText('\t', s, ta.selectionEnd, 'end'); }
      else if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); $('btnBlockSave').click(); }
    });
    const close = () => closeModal('confirmModal');
    $('btnBlockClose').addEventListener('click', close);
    $('btnBlockCancel').addEventListener('click', close);
    $('btnBlockSave').addEventListener('click', () => { const v = ta.value.replace(/\r\n?/g, '\n'); if (titleIn) meta.t = titleIn.value; close(); updateBlockLine(lineIdx, v, meta); });
  }
  function renderInlineBlockCard(host, lineIdx, rawText, lineHeightPx) {
    if (!host) return;
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    if (parsePollLine(lines[lineIdx])) { renderInlinePollCard(host, lineIdx, rawText, lineHeightPx); return; }
    const task = global.BN_SCHED.parse(lines[lineIdx]);
    if (task) { renderInlineSchedCard(host, lineIdx, task, lineHeightPx); return; }
    const b = parseBlockLine(lines[lineIdx]);
    if (!b) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const note = global.BN_STORAGE.getActiveNote();
    const key = blockSizeKey(b.kind, b.text);
    const sz = (note && note.blockSizes && note.blockSizes[key]) || {};
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const maxW = getNoteLineMaxWidth(parseFloat(host.style.width) || 600);
    const savedW = savedCardWidth(sz);
    host.style.width = (savedW ? Math.max(180, Math.min(maxW, Math.round(savedW))) : maxW) + 'px';
    const delLabel = esc(t('pillDelete')), sizeHint = esc(t('tlResizeHint'));
    const open = b.kind !== 'spoiler' || !!sz.open;
    let body = '';
    if (b.kind === 'code') body = `<pre class="bn-block-body bn-block-code"><code>${esc(b.text)}</code></pre>`;
    else if (b.kind === 'quote') body = `<div class="bn-block-body bn-block-quote">${esc(b.text).replace(/\n/g, '<br>')}</div>`;
    else body = open ? `<div class="bn-block-body bn-block-spoiler-text">${esc(b.text).replace(/\n/g, '<br>')}</div>` : '';
    const m = b.meta;
    const titleHtml = m.t ? `<span class="bn-block-dot" aria-hidden="true"></span><span class="${blockTitleClass(m)}"${m.c ? ` style="color:${m.c}"` : ''}>${esc(m.t)}</span>` : '';
    const runTip = esc(m.sh ? t('cmdRunTitle', { kind: BLOCK_SHELLS[m.sh] }) + ' · ' + t(m.m === 'lines' ? 'codeAsCommand' : 'codeAsFile') : t('codePickShell'));
    const head = b.kind === 'code'
      ? `<div class="bn-block-head"><span class="bn-block-head-main"><span class="bn-block-tag">⌨ ${esc(t('blockLabel_code'))}</span>${titleHtml}` +
        `<button type="button" class="cmd-run-btn bn-block-run${global.BN_BRIDGE.isDesktop ? '' : ' unavailable'}" title="${runTip}" aria-label="${runTip}">${BLOCK_RUN_SVG}<span>${m.sh || ''}</span></button></span><button type="button" class="bn-block-copy" title="${esc(t('blockCopy'))}">⧉ ${esc(t('blockCopy'))}</button></div>`
      : b.kind === 'spoiler'
        ? `<button type="button" class="bn-block-head bn-block-spoiler-toggle" aria-expanded="${open}"><span class="bn-block-chev">${open ? '▾' : '▸'}</span> <span class="bn-block-tag">${esc(t(open ? 'spoilerHide' : 'spoilerShow'))}</span>${titleHtml}</button>`
        : '';
    host.innerHTML = `<div class="bn-block-card bn-card-${b.kind}${open ? '' : ' collapsed'}" data-block-line="${lineIdx}" title="${esc(t('cardEditHint'))}">` +
      `<button type="button" class="pill-del-btn" data-block-del="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      head + body + (open ? `<div class="bn-tl-resize-handle" title="${sizeHint}" aria-label="${sizeHint}"></div>` : '') + `</div>`;
    const card = host.querySelector('.bn-block-card');
    if (open && sz.h) card.style.height = Math.max(44, Math.min(1400, Math.round(sz.h))) + 'px';
    else if (open) card.style.maxHeight = '360px'; // a long block starts at a comfortable height and scrolls inside
    refitCardIfPending(lineIdx, card, lh);
    const scroller = card.querySelector('.bn-block-body');
    const scrollKey = (note ? note.id : '') + ':b' + lineIdx;
    if (scroller) {
      const keep = blockListScroll.get(scrollKey);
      if (keep) requestAnimationFrame(() => { scroller.scrollTop = keep; });
      scroller.addEventListener('scroll', () => blockListScroll.set(scrollKey, scroller.scrollTop), { passive: true });
      scroller.addEventListener('wheel', (wv) => { if (scroller.scrollHeight > scroller.clientHeight + 1) wv.stopPropagation(); }, { passive: true });
    }
    card.querySelector('[data-block-del]').addEventListener('pointerdown', (ev) => ev.stopPropagation());
    card.querySelector('[data-block-del]').addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (!editBlocked(global.BN_STORAGE.getActiveNote())) updateBlockLine(lineIdx, null); });
    const runBtn = card.querySelector('.bn-block-run');
    if (runBtn) {
      runBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      runBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        // a block from an older version has no shell yet: pick one first
        if (!m.sh && global.BN_BRIDGE.isDesktop) openBlockEditModal(lineIdx);
        else runNoteCommand({ kind: m.sh || 'cmd', command: b.text, mode: m.m || 'file' });
      });
    }
    const copyBtn = card.querySelector('.bn-block-copy');
    if (copyBtn) {
      copyBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      copyBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const done = () => { copyBtn.textContent = '✓ ' + t('blockCopied'); setTimeout(() => { if (copyBtn.isConnected) copyBtn.textContent = '⧉ ' + t('blockCopy'); }, 1400); };
        try { navigator.clipboard.writeText(b.text).then(done, done); } catch (_) { done(); }
      });
    }
    const toggle = card.querySelector('.bn-block-spoiler-toggle');
    if (toggle) {
      toggle.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      toggle.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const n = global.BN_STORAGE.getActiveNote();
        setBlockSize(n, key, { open: open ? null : true });
        markCardRefit(lineIdx);
        if (global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
      });
    }
    attachCardMoveResize({
      host, card, lineIdx, lh, minH: 44,
      onTap: () => openBlockEditModal(lineIdx),
      onResized: (w, h, full) => setBlockSize(global.BN_STORAGE.getActiveNote(), key, Object.assign(cardWidthPatch(full ? null : w), { h })),
      onFullWidth: () => setBlockSize(global.BN_STORAGE.getActiveNote(), key, cardWidthPatch(null))
    });
  }
  // ---- /scheduledtasks cards (schedule.js holds the task itself) ----
  function renderInlineSchedCard(host, lineIdx, def, lineHeightPx) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note) return;
    const key = global.BN_SCHED.sizeKey(def), sz = (note.blockSizes && note.blockSizes[key]) || {};
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const maxW = getNoteLineMaxWidth(parseFloat(host.style.width) || 600), savedW = savedCardWidth(sz);
    host.style.width = (savedW ? Math.max(200, Math.min(maxW, Math.round(savedW))) : maxW) + 'px';
    host.innerHTML = global.BN_SCHED.cardHtml(def, note.id, lineIdx);
    const card = host.querySelector('.bn-sched-card');
    if (sz.h) card.style.height = Math.max(80, Math.min(1400, Math.round(sz.h))) + 'px'; else card.style.maxHeight = '360px';
    refitCardIfPending(lineIdx, card, lh);
    const press = (sel, fn) => { const b = card.querySelector(sel); b.addEventListener('pointerdown', (ev) => ev.stopPropagation()); b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); }); };
    press('[data-block-del]', () => {
      if (editBlocked(global.BN_STORAGE.getActiveNote())) return;
      dropCardReservedLines(lineIdx, `.bn-block-card[data-block-line="${lineIdx}"]`);
      updateTimelineLineInActiveNote(lineIdx, null);
      setTimeout(global.BN_SCHED.plan, 60);
      if (global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });
    press('.bn-block-run', () => global.BN_SCHED.runCard(def, note.id, lineIdx));
    attachCardMoveResize({
      host, card, lineIdx, lh, minH: 80,
      onTap: () => global.BN_SCHED.openEditor(lineIdx),
      onResized: (w, h, full) => setBlockSize(global.BN_STORAGE.getActiveNote(), key, Object.assign(cardWidthPatch(full ? null : w), { h })),
      onFullWidth: () => setBlockSize(global.BN_STORAGE.getActiveNote(), key, cardWidthPatch(null))
    });
  }
  // ---- /poll (/anket) vote cards ----
  // The whole poll lives on its line as JSON: q question, o options, m multiple choice, c vote can be changed,
  // p results shown before voting, x results only for the creator, e voting end (ISO), by creator, v votes
  // (voter -> chosen option numbers; [] = no vote, kept so a withdrawn vote never comes back in a merge).
  // Voters are hashed ids (Google account, else this device), never an e-mail address.
  const POLL_LINE_RE_APP = /^[ \t ]*\/(poll|anket|oylama)[ \t ]+(\{.*\})[ \t ]*$/i;
  function pollHash(s) {
    let h1 = 0x811c9dc5, h2 = 0x9747b28c;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
  }
  function pollDeviceId() {
    try {
      let id = global.localStorage.getItem('bn_poll_device');
      if (!id) { id = 'd' + pollHash(global.BN_STORAGE.uid() + Date.now() + Math.random()); global.localStorage.setItem('bn_poll_device', id); }
      return id;
    } catch (_) { return 'd0'; }
  }
  // This person's ids: the Google account (same on every device) first, then this device
  function pollIds() {
    const st = global.BN_STORAGE.getState();
    const email = String((st.google && st.google.email) || '').trim().toLowerCase();
    return email ? ['g' + pollHash(email), pollDeviceId()] : [pollDeviceId()];
  }
  global.BN_POLL_ME = () => pollIds()[0];
  function parsePollLine(line) {
    const m = POLL_LINE_RE_APP.exec(String(line || ''));
    if (!m) return null;
    let o = null;
    try { o = JSON.parse(m[2]); } catch (_) { return null; }
    if (!o || typeof o !== 'object' || !Array.isArray(o.o)) return null;
    const opts = o.o.slice(0, 30).map((x) => String(x == null ? '' : x).replace(/[\r\n]+/g, ' '));
    const votes = {};
    if (o.v && typeof o.v === 'object') {
      Object.keys(o.v).slice(0, 5000).forEach((k) => {
        const arr = Array.isArray(o.v[k]) ? o.v[k] : [];
        votes[String(k).slice(0, 48)] = [...new Set(arr.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < opts.length))];
      });
    }
    return { prefix: m[1].toLowerCase(), q: String(o.q || ''), o: opts, m: !!o.m, c: o.c == null ? true : !!o.c, p: !!o.p, x: !!o.x, e: typeof o.e === 'string' ? o.e : '', by: String(o.by || ''), v: votes };
  }
  function formatPollLine(p) {
    return '/' + (p.prefix || 'poll') + ' ' + JSON.stringify({ q: p.q, o: p.o, m: p.m ? 1 : 0, c: p.c ? 1 : 0, p: p.p ? 1 : 0, x: p.x ? 1 : 0, e: p.e || '', by: p.by || '', v: p.v || {} });
  }
  function pollState(p) {
    const ids = pollIds();
    const endMs = p.e ? Date.parse(p.e) : NaN;
    const hasEnd = isFinite(endMs);
    const ended = hasEnd && Date.now() >= endMs;
    // a poll without a creator (added from a desktop widget, not saved yet) is open to everyone
    const mine = !p.by || ids.includes(p.by);
    const myKey = ids.find((id) => p.v[id] && p.v[id].length) || ids[0];
    const myVotes = (p.v[myKey] || []).slice();
    const voted = myVotes.length > 0;
    const ballots = Object.keys(p.v).map((k) => p.v[k]).filter((a) => a && a.length);
    const counts = p.o.map((_, i) => ballots.filter((a) => a.includes(i)).length);
    const canSee = mine || (!p.x && (ended || p.p || (voted && !hasEnd)));
    const canVote = !ended && (!voted || p.c);
    return { ids, myVotes, voted, voters: ballots.length, counts, canSee, canVote, ended, endMs, hasEnd, mine };
  }
  function pollWhen(ms) {
    try { return new Intl.DateTimeFormat(global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms)); }
    catch (_) { return new Date(ms).toLocaleString(); }
  }
  // Status line under the poll (also used by the widgets)
  function pollStatusParts(p, s) {
    const parts = [t('pollVoterCount', { n: s.voters })];
    if (p.m) parts.push(t('pollMultiHint'));
    if (s.ended) parts.push(t('pollEnded'));
    else if (s.hasEnd) parts.push(t('pollEndsAt', { when: pollWhen(s.endMs) }));
    if (!s.canSee) parts.push(t(p.x ? 'pollOwnerOnly' : s.hasEnd ? 'pollResultsAtEnd' : 'pollVoteToSee'));
    else if (p.x && s.mine) parts.push(t('pollOnlyYouSee'));
    if (s.voted && !p.c && !s.ended) parts.push(t('pollVoteLocked'));
    return parts;
  }
  function pollPercents(counts, voters) { return counts.map((c) => (voters ? Math.round((c / voters) * 100) : 0)); }
  // Plain-text view of a poll for the home-screen and desktop widgets
  function pollSummaryText(line) {
    const p = parsePollLine(line);
    if (!p) return '';
    const s = pollState(p), pct = pollPercents(s.counts, s.voters);
    const rows = p.o.map((opt, i) => {
      const sel = s.myVotes.includes(i);
      const mark = p.m ? (sel ? '☑' : '☐') : (sel ? '◉' : '○');
      return `${mark} ${opt || '—'}` + (s.canSee ? `  ·  ${pct[i]}% (${s.counts[i]})` : '');
    });
    return ['📊 ' + (p.q || t('pollLabel'))].concat(rows, [pollStatusParts(p, s).join(' · ')]).join('\n');
  }
  global.BN_POLL = { parse: parsePollLine, summary: pollSummaryText };
  const pollSizeKey = (p) => blockSizeKey('poll', p.q + '\n' + p.o.join('\n'));
  function readPollAt(lineIdx) {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!pv) return null;
    const lines = String(pv.content || '').replace(/\r\n?/g, '\n').split('\n');
    const p = lineIdx >= 0 && lineIdx < lines.length ? parsePollLine(lines[lineIdx]) : null;
    return p ? { note, p } : null;
  }
  function writePollAt(lineIdx, p, oldKey) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note) return;
    const nk = pollSizeKey(p);
    if (oldKey && oldKey !== nk && note.blockSizes && note.blockSizes[oldKey]) { note.blockSizes[nk] = note.blockSizes[oldKey]; delete note.blockSizes[oldKey]; }
    if (oldKey !== nk) markCardRefit(lineIdx);
    updateTimelineLineInActiveNote(lineIdx, formatPollLine(p));
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  // My choice becomes `sel`; my other id (device id before signing in) is emptied, not deleted
  function setMyPollVotes(p, s, sel) {
    s.ids.forEach((id) => { if (p.v[id]) p.v[id] = []; });
    p.v[s.ids[0]] = sel.slice().sort((a, b) => a - b);
  }
  function castPollVote(lineIdx, optIdx) {
    const r = readPollAt(lineIdx);
    if (!r || editBlocked(r.note)) return;
    const { p } = r, s = pollState(p);
    if (!s.canVote) { showMiniPopup(t('pollLabel'), t(s.ended ? 'pollEnded' : 'pollVoteLocked'), 'info'); return; }
    let sel = s.myVotes.slice();
    if (p.m) sel = sel.includes(optIdx) ? sel.filter((x) => x !== optIdx) : sel.concat(optIdx);
    else sel = (sel.length === 1 && sel[0] === optIdx) ? (p.c ? [] : sel) : [optIdx];
    setMyPollVotes(p, s, sel);
    hapticFeedback('tick');
    writePollAt(lineIdx, p, pollSizeKey(p));
  }
  function deletePollAt(lineIdx) {
    const r = readPollAt(lineIdx);
    if (!r || editBlocked(r.note)) return;
    if (r.note.blockSizes) { delete r.note.blockSizes[pollSizeKey(r.p)]; global.BN_STORAGE.persist(); }
    dropCardReservedLines(lineIdx, `.bn-block-card[data-block-line="${lineIdx}"]`);
    updateTimelineLineInActiveNote(lineIdx, null);
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  // Redraw the cards when a poll's voting time ends while the note is open
  let pollEndTimer = 0;
  function schedulePollEnd(ms) {
    const wait = ms - Date.now();
    if (!(wait > 0) || wait > 2147483000) return;
    if (pollEndTimer && pollEndTimer.at <= ms) return;
    if (pollEndTimer) clearTimeout(pollEndTimer.id);
    pollEndTimer = { at: ms, id: setTimeout(() => {
      pollEndTimer = 0;
      if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
      if (global.BN_WIDGETS && global.BN_WIDGETS.syncNow) global.BN_WIDGETS.syncNow(true);
    }, wait + 400) };
  }
  function pollOptionsHtml(p, s, esc, attr) {
    const pct = pollPercents(s.counts, s.voters);
    return p.o.map((opt, i) => {
      const sel = s.myVotes.includes(i);
      return `<button type="button" class="bn-poll-opt${sel ? ' sel' : ''}${s.canVote ? '' : ' locked'}${s.canSee ? ' shown' : ''}" ${attr}="${i}" aria-pressed="${sel}"${s.canVote ? '' : ' aria-disabled="true"'}>` +
        (s.canSee ? `<span class="bn-poll-bar" style="width:${pct[i]}%"></span>` : '') +
        `<span class="bn-poll-mark ${p.m ? 'chk' : 'radio'}" aria-hidden="true"></span>` +
        `<span class="bn-poll-txt">${esc(opt || '—')}</span>` +
        (s.canSee ? `<span class="bn-poll-num">${pct[i]}% · ${s.counts[i]}</span>` : '') +
        `</button>`;
    }).join('');
  }
  function renderInlinePollCard(host, lineIdx, rawText, lineHeightPx) {
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    const p = parsePollLine(lines[lineIdx]);
    if (!p) return;
    const s = pollState(p);
    if (s.hasEnd && !s.ended) schedulePollEnd(s.endMs);
    const esc = global.BN_SEARCH.escapeHtml;
    const note = global.BN_STORAGE.getActiveNote();
    const key = pollSizeKey(p);
    const sz = (note && note.blockSizes && note.blockSizes[key]) || {};
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const maxW = getNoteLineMaxWidth(parseFloat(host.style.width) || 600);
    const savedW = savedCardWidth(sz);
    host.style.width = (savedW ? Math.max(200, Math.min(maxW, Math.round(savedW))) : maxW) + 'px';
    const delLabel = esc(t('pillDelete')), sizeHint = esc(t('tlResizeHint'));
    host.innerHTML = `<div class="bn-block-card bn-card-poll bn-poll-card${s.ended ? ' ended' : ''}" data-block-line="${lineIdx}" title="${esc(t('pollCardHint'))}">` +
      `<button type="button" class="pill-del-btn" data-block-del="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      `<div class="bn-poll-head"><span class="bn-block-tag">📊 ${esc(t('pollLabel'))}</span><span class="bn-poll-q">${esc(p.q || t('pollLabel'))}</span></div>` +
      `<div class="bn-block-body bn-poll-list">${pollOptionsHtml(p, s, esc, 'data-poll-opt')}</div>` +
      `<div class="bn-poll-foot">${esc(pollStatusParts(p, s).join(' · '))}</div>` +
      `<div class="bn-tl-resize-handle" title="${sizeHint}" aria-label="${sizeHint}"></div></div>`;
    const card = host.querySelector('.bn-poll-card');
    if (sz.h) card.style.height = Math.max(90, Math.min(1400, Math.round(sz.h))) + 'px';
    refitCardIfPending(lineIdx, card, lh);
    const scroller = card.querySelector('.bn-poll-list');
    const scrollKey = (note ? note.id : '') + ':p' + lineIdx;
    const keep = blockListScroll.get(scrollKey);
    if (keep) requestAnimationFrame(() => { scroller.scrollTop = keep; });
    scroller.addEventListener('scroll', () => blockListScroll.set(scrollKey, scroller.scrollTop), { passive: true });
    scroller.addEventListener('wheel', (wv) => { if (scroller.scrollHeight > scroller.clientHeight + 1) wv.stopPropagation(); }, { passive: true });
    const del = card.querySelector('[data-block-del]');
    del.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    del.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); deletePollAt(lineIdx); });
    card.querySelectorAll('[data-poll-opt]').forEach((b) => {
      b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); castPollVote(lineIdx, Number(b.getAttribute('data-poll-opt'))); });
    });
    attachCardMoveResize({
      host, card, lineIdx, lh, minH: 90,
      onTap: () => openPollModal(lineIdx),
      onResized: (w, h, full) => setBlockSize(global.BN_STORAGE.getActiveNote(), key, Object.assign(cardWidthPatch(full ? null : w), { h })),
      onFullWidth: () => setBlockSize(global.BN_STORAGE.getActiveNote(), key, cardWidthPatch(null))
    });
  }
  // The poll popup: vote (everyone) and, for the person who added it, the poll's settings
  function toLocalInputValue(ms) {
    const d = new Date(ms), pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function openPollModal(lineIdx) {
    const r = readPollAt(lineIdx);
    if (!r) return;
    const { p } = r;
    const s = pollState(p);
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    const oldKey = pollSizeKey(p);
    let sel = s.myVotes.slice();
    const rows = p.o.map((text, i) => ({ text, from: i }));
    const voteHtml = () => {
      const view = Object.assign({}, s, { myVotes: sel });
      return pollOptionsHtml(p, view, esc, 'data-poll-pick');
    };
    const settingsHtml = s.mine ? (
      `<div class="bn-poll-settings"><div class="bn-poll-sec-title">${esc(t('pollSettings'))}</div>` +
      `<label class="setting-label" for="pollQInput">${esc(t('pollQuestion'))}</label>` +
      `<input id="pollQInput" class="bn-input" type="text" maxlength="300" value="${esc(p.q)}" placeholder="${esc(t('pollQuestion'))}" />` +
      `<label class="setting-label" style="margin-top:10px;">${esc(t('pollOptions'))}</label>` +
      `<div id="pollOptList" class="bn-tl-edit-list"></div>` +
      `<button type="button" class="bn-btn bn-btn-add" id="btnPollAddOpt" style="align-self:flex-start;">${esc(t('pollAddOption'))}</button>` +
      [['pollM', 'pollAllowMulti', p.m], ['pollC', 'pollAllowChange', p.c], ['pollP', 'pollShowBefore', p.p], ['pollX', 'pollCreatorOnly', p.x]].map(([id, k, on]) =>
        `<label class="bn-check-row"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} /> <span>${esc(t(k))}</span></label>`).join('') +
      `<label class="bn-check-row"><input type="checkbox" id="pollE" ${s.hasEnd ? 'checked' : ''} /> <span>${esc(t('pollSetEnd'))}</span></label>` +
      `<input id="pollEndInput" class="bn-input" type="datetime-local" value="${s.hasEnd ? toLocalInputValue(s.endMs) : toLocalInputValue(Date.now() + 86400000)}" ${s.hasEnd ? '' : 'disabled'} />` +
      `</div>`) : '';
    host.innerHTML = `<div class="modal-dialog bn-poll-dialog"><div class="modal-header"><h3 class="modal-title">📊 ${esc(t('pollLabel'))}</h3><button type="button" class="icon-btn" id="btnPollClose" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}">✕</button></div>` +
      `<div class="modal-body" style="display:flex;flex-direction:column;gap:8px;">` +
      `<div class="bn-poll-q big">${esc(p.q || t('pollLabel'))}</div>` +
      `<div id="pollVoteList" class="bn-poll-list in-modal">${voteHtml()}</div>` +
      `<div class="bn-poll-foot">${esc(pollStatusParts(p, s).join(' · '))}</div>` +
      settingsHtml + `</div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnPollCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnPollSave">${esc(t('save'))}</button></div></div>`;
    openModal('confirmModal');
    const close = () => closeModal('confirmModal');
    $('btnPollClose').addEventListener('click', close);
    $('btnPollCancel').addEventListener('click', close);
    const bindVotes = () => {
      $('pollVoteList').querySelectorAll('[data-poll-pick]').forEach((b) => b.addEventListener('click', () => {
        if (!s.canVote) { showMiniPopup(t('pollLabel'), t(s.ended ? 'pollEnded' : 'pollVoteLocked'), 'info'); return; }
        const i = Number(b.getAttribute('data-poll-pick'));
        if (p.m) sel = sel.includes(i) ? sel.filter((x) => x !== i) : sel.concat(i);
        else sel = (sel.length === 1 && sel[0] === i && p.c) ? [] : [i];
        hapticFeedback('tick');
        $('pollVoteList').innerHTML = voteHtml();
        bindVotes();
      }));
    };
    bindVotes();
    if (s.mine) {
      const renderOpts = () => {
        const list = $('pollOptList');
        list.innerHTML = rows.map((o, i) => `<div class="bn-todo-edit-item" data-idx="${i}"><input type="text" class="bn-input bn-poll-opt-txt" maxlength="200" value="${esc(o.text)}" placeholder="${esc(t('pollOptionN', { n: i + 1 }))}" />` +
          `<button type="button" class="bn-tl-edit-remove" data-rm="${i}" title="${esc(t('pillDelete'))}" aria-label="${esc(t('pillDelete'))}">×</button></div>`).join('');
        list.querySelectorAll('.bn-todo-edit-item').forEach((row) => {
          const i = Number(row.getAttribute('data-idx'));
          const inp = row.querySelector('input');
          inp.addEventListener('input', () => { rows[i].text = inp.value; });
          inp.addEventListener('keydown', (ev) => {
            if (ev.key !== 'Enter') return;
            ev.preventDefault();
            rows.splice(i + 1, 0, { text: '', from: -1 });
            renderOpts();
            const next = list.querySelector(`.bn-todo-edit-item[data-idx="${i + 1}"] input`);
            if (next) next.focus();
          });
          row.querySelector('[data-rm]').addEventListener('click', () => { rows.splice(i, 1); renderOpts(); });
        });
      };
      renderOpts();
      $('btnPollAddOpt').addEventListener('click', () => {
        rows.push({ text: '', from: -1 });
        renderOpts();
        const last = $('pollOptList').querySelector(`.bn-todo-edit-item[data-idx="${rows.length - 1}"] input`);
        if (last) last.focus();
      });
      $('pollE').addEventListener('change', () => { $('pollEndInput').disabled = !$('pollE').checked; });
    }
    $('btnPollSave').addEventListener('click', () => {
      const cur = readPollAt(lineIdx);
      if (!cur || editBlocked(cur.note)) { close(); return; }
      // the line may have changed while the popup was open (sync, another voter): start from what is there now
      const np = cur.p;
      if (np.o.join('\n') !== p.o.join('\n')) { close(); showMiniPopup(t('pollLabel'), t('pollChangedMeanwhile'), 'info'); return; }
      const ns = pollState(np);
      let mine = sel.slice();
      if (s.mine) {
        const kept = rows.map((o) => ({ text: String(o.text || '').replace(/[\r\n]+/g, ' ').trim(), from: o.from })).filter((o) => o.text);
        if (kept.length < 2) { showMiniPopup(t('pollLabel'), t('pollNeedTwo'), 'error'); return; }
        const q = String($('pollQInput').value || '').replace(/[\r\n]+/g, ' ').trim();
        const multi = $('pollM').checked;
        let endIso = '';
        if ($('pollE').checked) {
          const ms = new Date($('pollEndInput').value).getTime();
          if (!isFinite(ms)) { showMiniPopup(t('pollLabel'), t('pollBadEnd'), 'error'); return; }
          endIso = new Date(ms).toISOString();
        }
        // votes follow their option when options are reordered, renamed or removed
        const map = new Map();
        kept.forEach((o, ni) => { if (o.from >= 0) map.set(o.from, ni); });
        const remap = (arr) => { let a = (arr || []).map((x) => map.get(x)).filter((x) => x != null); if (!multi && a.length > 1) a = a.slice(0, 1); return a; };
        Object.keys(np.v).forEach((k) => { np.v[k] = remap(np.v[k]); });
        mine = remap(mine);
        np.q = q || np.q || t('pollLabel');
        np.o = kept.map((o) => o.text);
        np.m = multi; np.c = $('pollC').checked; np.p = $('pollP').checked; np.x = $('pollX').checked; np.e = endIso;
        if (!np.by) np.by = ns.ids[0];
      }
      const before = ns.myVotes.slice().sort((a, b) => a - b).join(',');
      const after = mine.slice().sort((a, b) => a - b).join(',');
      if (before !== after) {
        const st2 = pollState(np);
        if (st2.canVote) setMyPollVotes(np, st2, mine);
      }
      close();
      writePollAt(lineIdx, np, oldKey);
    });
  }

  // Shared move / resize / right-click behavior for cards drawn on a text line
  function attachCardMoveResize(o) {
    const { host, card, lineIdx, lh } = o;
    const maxW = () => getNoteLineMaxWidth(parseFloat(host.style.width) || 600);
    const handle = card.querySelector('.bn-tl-resize-handle');
    if (handle) {
      handle.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0) return;
        const note = global.BN_STORAGE.getActiveNote();
        if (note && note.protectEdit) { editBlocked(note); return; }
        ev.preventDefault(); ev.stopPropagation();
        const sx = ev.clientX, sy = ev.clientY, sw = host.getBoundingClientRect().width, sh = card.getBoundingClientRect().height, mw = maxW();
        let w = sw, h = sh;
        card.classList.add('resizing');
        card.style.maxHeight = 'none';
        const mv = (m) => {
          w = Math.max(180, Math.min(mw, Math.round(sw + m.clientX - sx)));
          h = Math.max(o.minH || 44, Math.min(1400, Math.round(sh + m.clientY - sy)));
          host.style.width = w + 'px';
          card.style.height = h + 'px';
        };
        const up = () => {
          window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
          card.classList.remove('resizing');
          o.onResized(w, h, w >= mw - 1);
          fitCardBlankLines(lineIdx, h, lh);
        };
        window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
      });
    }
    card.addEventListener('contextmenu', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const note = global.BN_STORAGE.getActiveNote();
      if (note && note.protectEdit) return;
      host.style.width = maxW() + 'px';
      o.onFullWidth();
    });
    card.addEventListener('touchmove', (tv) => { if (card.__dragArmed && tv.cancelable) tv.preventDefault(); }, { passive: false });
    card.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 || ev.target.closest('.pill-del-btn, .bn-tl-resize-handle, .bn-vn-wave, button, a')) return;
      const touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
      if (!touch) ev.preventDefault();
      ev.stopPropagation();
      const note = global.BN_STORAGE.getActiveNote();
      const canDrag = !!(note && !note.protectEdit && global.BN_EDITOR && global.BN_EDITOR.moveLineText);
      const sx = ev.clientX, sy = ev.clientY, startTop = parseFloat(host.style.top) || 0;
      let dragging = false, target = lineIdx, dropLine = null, coords = null, armed = !touch, cancelled = false, armTimer = 0;
      if (touch && canDrag) armTimer = setTimeout(() => { armTimer = 0; armed = true; card.__dragArmed = true; card.classList.add('drag-armed'); hapticFeedback('grab'); }, 320);
      const layer = $('cmdRunLayer');
      const cleanup = () => {
        window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', cancel, true);
        if (armTimer) { clearTimeout(armTimer); armTimer = 0; }
        card.__dragArmed = false; card.classList.remove('drag-armed'); host.classList.remove('dragging');
        if (dropLine && dropLine.parentNode) dropLine.parentNode.removeChild(dropLine);
        dropLine = null;
      };
      const mv = (m) => {
        const dx = m.clientX - sx, dy = m.clientY - sy;
        if (!armed) { if (Math.hypot(dx, dy) > 8) { cancelled = true; cleanup(); } return; }
        if (!dragging) {
          if (!canDrag || Math.hypot(dx, dy) < 6) return;
          dragging = true; coords = global.BN_EDITOR.getLineCoords(); host.classList.add('dragging');
          if (layer) { dropLine = document.createElement('div'); dropLine.className = 'bn-tl-drop-line'; layer.appendChild(dropLine); }
        }
        const top = Math.max(0, startTop + dy);
        host.style.top = Math.round(top) + 'px';
        if (coords && coords.length) {
          let best = coords[0], bd = Infinity;
          coords.forEach((c) => { const d = Math.abs(top - c.y); if (d < bd) { bd = d; best = c; } });
          target = best.lineIdx;
          if (dropLine) dropLine.style.top = Math.max(0, Math.round(best.y)) + 'px';
        }
      };
      const up = () => {
        const was = dragging, dst = target;
        cleanup();
        if (cancelled) return;
        if (!was) { o.onTap(); return; }
        host.style.top = Math.round(startTop) + 'px';
        moveInlineCard(lineIdx, dst, card, lh);
      };
      const cancel = () => { cleanup(); host.style.top = Math.round(startTop) + 'px'; };
      window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', cancel, true);
    });
  }

  // ---- Inline asset helpers & /voicenote (/seslinot) + /draw (/çiz) cards ----
  const VOICENOTE_LINE_RE_APP = /^[ \t\u00A0]*\/(?:voicenote|seslinot)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;
  const DRAW_LINE_RE_APP = /^[ \t\u00A0]*\/(?:draw|çiz|ciz|çizim|cizim)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;

  function parseVoiceNoteLine(line) {
    const m = VOICENOTE_LINE_RE_APP.exec(String(line || ''));
    if (!m) return null;
    try {
      const o = JSON.parse(m[1]);
      if (!o || !o.id) return null;
      return {
        id: String(o.id),
        dur: Math.max(0, Number(o.dur) || 0),
        peaks: Array.isArray(o.peaks) && o.peaks.length ? o.peaks.map((v) => Math.max(8, Math.min(100, Math.round(Number(v) || 12)))) : Array(40).fill(22)
      };
    } catch (_) { return null; }
  }
  function parseDrawLine(line) {
    const m = DRAW_LINE_RE_APP.exec(String(line || ''));
    if (!m) return null;
    try {
      const o = JSON.parse(m[1]);
      return o && o.id ? { id: String(o.id) } : null;
    } catch (_) { return null; }
  }
  function getNoteInlineAsset(note, id) {
    if (!note || !Array.isArray(note.attachments) || !id) return null;
    return note.attachments.find((a) => a && a.id === id) || null;
  }
  function saveNoteInlineAsset(note, asset) {
    if (!note || !asset || !asset.id) return;
    if (!Array.isArray(note.attachments)) note.attachments = [];
    const idx = note.attachments.findIndex((a) => a && a.id === asset.id);
    const entry = Object.assign({}, asset, { inline: true });
    if (idx >= 0) {
      const prev = note.attachments[idx];
      if (prev && prev.driveFileId && prev.dataUrl !== entry.dataUrl) {
        const st = global.BN_STORAGE.getState();
        if (!Array.isArray(st.pendingRemoteDriveDeletes)) st.pendingRemoteDriveDeletes = [];
        if (!st.pendingRemoteDriveDeletes.includes(prev.driveFileId)) st.pendingRemoteDriveDeletes.push(prev.driveFileId);
        entry.driveFileId = '';
      }
      note.attachments[idx] = entry;
    } else {
      note.attachments.push(entry);
    }
    note.updatedAt = global.BN_STORAGE.laterThan(note.updatedAt);
    global.BN_STORAGE.notifyCloudDirty();
    global.BN_STORAGE.persist();
    scheduleEditSync();
  }
  function removeNoteInlineAsset(note, id) {
    if (!note || !Array.isArray(note.attachments) || !id) return;
    const idx = note.attachments.findIndex((a) => a && a.id === id);
    if (idx < 0) return;
    const [removed] = note.attachments.splice(idx, 1);
    if (removed && removed.driveFileId) {
      const st = global.BN_STORAGE.getState();
      if (!Array.isArray(st.pendingRemoteDriveDeletes)) st.pendingRemoteDriveDeletes = [];
      if (!st.pendingRemoteDriveDeletes.includes(removed.driveFileId)) st.pendingRemoteDriveDeletes.push(removed.driveFileId);
    }
    note.updatedAt = global.BN_STORAGE.laterThan(note.updatedAt);
    global.BN_STORAGE.notifyCloudDirty();
    global.BN_STORAGE.persist();
  }
  // atLine: the line a desktop widget's caret was on when the command was picked (the card goes there)
  function insertCardLineInActiveNote(lineText, atLine) {
    if (editorSwitchTimer) return;
    let note = global.BN_STORAGE.getActiveNote();
    // Nothing typed yet (empty page after start): the first location, contact, card … creates the note, like an attachment does
    if (!note && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas()) note = materializeBlankNote({ title: '', content: '' });
    if (!note || editBlocked(note)) return;
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive());
    const ta = $('noteContentInput');
    const cur = String(ta ? ta.value : (note.content || '')).replace(/\r/g, '');
    let linePos = -1;
    if (typeof atLine === 'number' && atLine >= 0) {
      const rows = cur.split('\n'), li = Math.min(atLine, rows.length - 1);
      linePos = rows.slice(0, li).reduce((n, r) => n + r.length + 1, 0) + rows[li].length;
    }
    if (richOn && global.BN_RICH.element) {
      global.BN_RICH.element.focus();
      // Only the new line is added: rebuilding the note from plain text would wipe its colours, bold and sizes
      const p = linePos >= 0 ? linePos : cur.length;
      global.BN_RICH.replaceSpan(p, p, ((p > 0 && cur[p - 1] !== '\n') ? '\n' : '') + lineText);
    } else if (ta) {
      let p = linePos >= 0 ? linePos : typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
      let txt = lineText;
      if (p > 0 && ta.value[p - 1] !== '\n') txt = '\n' + txt;
      ta.value = ta.value.slice(0, p) + txt + ta.value.slice(p);
      ta.focus();
      ta.setSelectionRange(p + txt.length, p + txt.length);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    const firstLine = String(lineText || '').replace(/^\r?\n+/, '').split(/\r?\n/)[0];
    if (firstLine && /^\/(?:todo|yapilacak|yapılacak|liste|timeline|zamançizelgesi|zamancizelgesi|code|quote|spoiler|poll|anket|oylama|draw|çiz|ciz|çizim|cizim|voicenote|seslinot)\b/i.test(firstLine)) {
      const nid = note.id;
      setTimeout(() => { try { document.dispatchEvent(new CustomEvent('bn-card-inserted', { detail: { line: firstLine, noteId: nid, noOpen: true } })); } catch (_) {} }, 220);
    }
  }
  function formatVoiceTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function encodePcmToWavDataUrl(chunks, srcRate) {
    const targetRate = 16000;
    let totalLen = 0;
    for (let i = 0; i < chunks.length; i++) totalLen += chunks[i].length;
    const merged = new Float32Array(totalLen);
    let off = 0;
    for (let i = 0; i < chunks.length; i++) { merged.set(chunks[i], off); off += chunks[i].length; }
    const ratio = (srcRate || 44100) / targetRate;
    const outLen = Math.max(1, Math.floor(merged.length / ratio));
    const samples = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const srcIdx = Math.min(merged.length - 1, Math.floor(i * ratio));
      const v = Math.max(-1, Math.min(1, merged[srcIdx] || 0));
      samples[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7FFF);
    }
    const barCount = 44;
    const step = Math.max(1, Math.floor(outLen / barCount));
    const rawPeaks = [];
    let maxPk = 0.02;
    for (let b = 0; b < barCount; b++) {
      const start = b * step, end = Math.min(outLen, start + step);
      let sumSq = 0;
      for (let j = start; j < end; j++) { const f = samples[j] / 32768; sumSq += f * f; }
      const rms = Math.sqrt(sumSq / Math.max(1, end - start));
      rawPeaks.push(rms);
      if (rms > maxPk) maxPk = rms;
    }
    const peaks = rawPeaks.map((r) => Math.max(10, Math.min(100, Math.round(10 + (r / maxPk) * 90))));
    const dataSize = samples.length * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const dv = new DataView(buf);
    const writeStr = (p, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(p + i, str.charCodeAt(i)); };
    writeStr(0, 'RIFF'); dv.setUint32(4, 36 + dataSize, true); writeStr(8, 'WAVE');
    writeStr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, targetRate, true); dv.setUint32(28, targetRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    writeStr(36, 'data'); dv.setUint32(40, dataSize, true);
    for (let i = 0; i < samples.length; i++) dv.setInt16(44 + i * 2, samples[i], true);
    const bytes = new Uint8Array(buf);
    let bin = '';
    const chunkSz = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSz) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSz));
    return {
      dataUrl: 'data:audio/wav;base64,' + btoa(bin),
      duration: Math.round((outLen / targetRate) * 10) / 10,
      peaks,
      size: bytes.length
    };
  }

  const voicePlayers = new Map();
  let activeVoiceId = null;

  function stopVoicePlayer(id) {
    const p = voicePlayers.get(id);
    if (!p) return;
    if (p.audio) { try { p.audio.pause(); } catch (_) {} }
    if (p.raf) { cancelAnimationFrame(p.raf); p.raf = 0; }
    p.playing = false;
    if (activeVoiceId === id) activeVoiceId = null;
  }

  function openVoiceNoteModal(onInsert) {
    let note = global.BN_STORAGE.getActiveNote();
    if (!note && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas()) {
      note = materializeBlankNote({ title: '', content: '' });
    }
    if (!note || editBlocked(note)) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><h3 class="modal-title">${esc(t('slashVoiceNote'))}</h3><button type="button" class="icon-btn" id="btnVnClose">✕</button></div>` +
      `<div class="modal-body bn-vn-rec-body">` +
      `<div class="bn-vn-rec-status"><span class="bn-vn-rec-dot idle" id="vnRecDot"></span><span id="vnRecState">${esc(t('vnRecord'))}</span></div>` +
      `<div class="bn-vn-rec-time" id="vnRecTime">0:00</div>` +
      `<canvas class="bn-vn-rec-canvas" id="vnRecCanvas" width="420" height="74"></canvas>` +
      `<div class="bn-vn-rec-err" id="vnRecErr" style="display:none;"></div>` +
      `<div class="bn-vn-rec-controls">` +
      `<button type="button" class="bn-vn-rec-circle" id="btnVnRecord" title="${esc(t('vnRecord'))}" aria-label="${esc(t('vnRecord'))}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"></rect><path d="M5 10a7 7 0 0 0 14 0"></path><line x1="12" y1="17" x2="12" y2="22"></line><line x1="8" y1="22" x2="16" y2="22"></line></svg></button>` +
      `<button type="button" class="bn-btn" id="btnVnPause" disabled>${esc(t('vnPause'))}</button>` +
      `<button type="button" class="bn-btn primary" id="btnVnStop" disabled>${esc(t('vnStop'))}</button>` +
      `</div></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnVnCancel">${esc(t('cancel'))}</button></div></div>`;
    openModal('confirmModal');

    const dot = $('vnRecDot'), stateLbl = $('vnRecState'), timeLbl = $('vnRecTime'), errEl = $('vnRecErr');
    const canvas = $('vnRecCanvas'), ctx = canvas.getContext('2d');
    const btnRecord = $('btnVnRecord'), btnPause = $('btnVnPause'), btnStop = $('btnVnStop'), btnCancel = $('btnVnCancel'), btnClose = $('btnVnClose');

    let stream = null, audioCtx = null, proc = null, analyser = null, srcNode = null, zeroGain = null;
    let chunks = [], paused = false, recording = false, elapsedMs = 0, lastTick = 0, rafId = 0, closed = false;
    const liveBars = new Array(52).fill(6);
    let lastBarAt = 0;

    const cleanupMedia = () => {
      if (activeModalCleanup === cleanupMedia) activeModalCleanup = null;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (proc) { try { proc.disconnect(); } catch (_) {} proc = null; }
      if (zeroGain) { try { zeroGain.disconnect(); } catch (_) {} zeroGain = null; }
      if (analyser) { try { analyser.disconnect(); } catch (_) {} analyser = null; }
      if (srcNode) { try { srcNode.disconnect(); } catch (_) {} srcNode = null; }
      if (stream) { try { stream.getTracks().forEach((tr) => tr.stop()); } catch (_) {} stream = null; }
      if (audioCtx) { try { audioCtx.close(); } catch (_) {} audioCtx = null; }
    };
    const closeAll = () => {
      if (closed) return;
      closed = true;
      cleanupMedia();
      closeModal('confirmModal');
    };
    const drawWave = () => {
      if (!ctx || !canvas) return;
      const w = canvas.width, h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#3b82f6';
      const barW = 4, gap = (w - 20 - liveBars.length * barW) / Math.max(1, liveBars.length - 1);
      ctx.fillStyle = paused ? 'rgba(148,163,184,0.55)' : accent;
      for (let i = 0; i < liveBars.length; i++) {
        const bh = Math.max(4, Math.min(h - 10, (liveBars[i] / 100) * (h - 12)));
        const x = 10 + i * (barW + gap), y = (h - bh) / 2;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, y, barW, bh, 2); else ctx.rect(x, y, barW, bh);
        ctx.fill();
      }
    };
    const tick = (now) => {
      if (closed) return;
      if (recording && !paused) {
        if (lastTick) elapsedMs += (now - lastTick);
        lastTick = now;
        timeLbl.textContent = formatVoiceTime(elapsedMs / 1000);
        if (analyser && now - lastBarAt >= 55) {
          lastBarAt = now;
          const td = new Uint8Array(analyser.fftSize);
          analyser.getByteTimeDomainData(td);
          let sum = 0;
          for (let i = 0; i < td.length; i++) { const d = (td[i] - 128) / 128; sum += d * d; }
          const rms = Math.sqrt(sum / td.length);
          const level = Math.max(8, Math.min(100, Math.round(rms * 320)));
          liveBars.shift();
          liveBars.push(level);
        }
      } else {
        lastTick = now;
      }
      drawWave();
      rafId = requestAnimationFrame(tick);
    };

    const startMic = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        errEl.textContent = t('vnNoMic'); errEl.style.display = 'block';
        dot.className = 'bn-vn-rec-dot idle'; stateLbl.textContent = t('vnNoMic');
        return;
      }
      try {
        try {
          stream = updateMic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        } catch (first) {
          // Some phones reject the audio processing options or need a second try right after the permission prompt
          if (first && (first.name === 'NotAllowedError' || first.name === 'PermissionDeniedError')) throw first;
          await new Promise((r) => setTimeout(r, 250));
          stream = updateMic = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
        if (closed) { cleanupMedia(); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
        if (audioCtx.state === 'suspended') { try { await audioCtx.resume(); } catch (_) {} }
        srcNode = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        proc = audioCtx.createScriptProcessor(4096, 1, 1);
        zeroGain = audioCtx.createGain();
        zeroGain.gain.value = 0;
        proc.onaudioprocess = (ev) => {
          if (!recording || paused) return;
          const inp = ev.inputBuffer.getChannelData(0);
          chunks.push(new Float32Array(inp));
        };
        srcNode.connect(analyser);
        analyser.connect(proc);
        proc.connect(zeroGain);
        zeroGain.connect(audioCtx.destination);
        recording = true; paused = false; lastTick = performance.now();
        dot.className = 'bn-vn-rec-dot';
        btnRecord.classList.remove('paused');
        btnRecord.classList.add('recording');
        stateLbl.textContent = t('vnRecording');
        btnPause.disabled = false; btnStop.disabled = false;
        rafId = requestAnimationFrame(tick);
      } catch (err) {
        if (stream) { try { stream.getTracks().forEach((tr) => tr.stop()); } catch (_) {} stream = null; }
        if (audioCtx) { try { audioCtx.close(); } catch (_) {} audioCtx = null; }
        recording = false;
        const name = err && err.name;
        const msg = (name === 'NotAllowedError' || name === 'PermissionDeniedError') ? t('vnMicDenied')
          : (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') ? t('vnMicBusy')
          : t('vnNoMic');
        errEl.textContent = msg; errEl.style.display = 'block';
        dot.className = 'bn-vn-rec-dot idle'; stateLbl.textContent = msg;
        btnRecord.classList.remove('recording', 'paused');
      }
    };

    btnRecord.addEventListener('click', () => {
      if (!recording) {
        errEl.style.display = 'none';
        startMic();
      } else if (paused) {
        paused = false;
        dot.className = 'bn-vn-rec-dot';
        btnRecord.classList.remove('paused');
        btnRecord.classList.add('recording');
        stateLbl.textContent = t('vnRecording');
        btnPause.textContent = t('vnPause');
        drawWave();
      }
    });

    btnPause.addEventListener('click', () => {
      if (!recording) return;
      paused = !paused;
      dot.className = paused ? 'bn-vn-rec-dot paused' : 'bn-vn-rec-dot';
      btnRecord.classList.toggle('paused', paused);
      btnRecord.classList.toggle('recording', !paused);
      stateLbl.textContent = paused ? t('vnPaused') : t('vnRecording');
      btnPause.textContent = paused ? t('vnResume') : t('vnPause');
      drawWave();
    });
    btnStop.addEventListener('click', () => {
      if (!recording) return;
      recording = false;
      const sampleRate = audioCtx ? audioCtx.sampleRate : 44100;
      cleanupMedia();
      if (!chunks.length) { closeAll(); return; }
      const encoded = encodePcmToWavDataUrl(chunks, sampleRate);
      const id = 'vn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const curNote = global.BN_STORAGE.getActiveNote();
      if (curNote) {
        saveNoteInlineAsset(curNote, {
          id,
          name: '_vn_' + id + '.wav',
          mimeType: 'audio/wav',
          size: encoded.size,
          dataUrl: encoded.dataUrl,
          inline: true,
          driveFileId: ''
        });
      }
      const line = '/voicenote ' + JSON.stringify({ id, dur: encoded.duration, peaks: encoded.peaks }) + '\n\n';
      closeAll();
      if (typeof onInsert === 'function') onInsert(line);
      if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });
    btnCancel.addEventListener('click', closeAll);
    btnClose.addEventListener('click', closeAll);
    const onEsc = (ev) => { if (ev.key === 'Escape') { window.removeEventListener('keydown', onEsc); closeAll(); } };
    window.addEventListener('keydown', onEsc);
    activeModalCleanup = cleanupMedia;
    drawWave();
  }

  function renderInlineVoiceNoteCard(host, lineIdx, rawText, lineHeightPx) {
    if (!host) return;
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    const vn = parseVoiceNoteLine(lines[lineIdx]);
    if (!vn) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const note = global.BN_STORAGE.getActiveNote();
    const asset = getNoteInlineAsset(note, vn.id);
    const key = 'vn:' + vn.id;
    const sz = (note && note.blockSizes && note.blockSizes[key]) || {};
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const maxW = getNoteLineMaxWidth(parseFloat(host.style.width) || 600);
    const savedW = savedCardWidth(sz);
    host.style.width = (savedW ? Math.max(180, Math.min(maxW, Math.round(savedW))) : Math.min(maxW, 420)) + 'px';

    let player = voicePlayers.get(vn.id);
    if (!player) {
      player = { audio: null, playing: false, speed: 1, progress: 0, dur: vn.dur, raf: 0 };
      voicePlayers.set(vn.id, player);
    }
    if (vn.dur && !player.dur) player.dur = vn.dur;

    const delLabel = esc(t('pillDelete')), sizeHint = esc(t('tlResizeHint'));
    const playSvg = '<svg viewBox="0 0 24 24"><polygon points="6,4 20,12 6,20"></polygon></svg>';
    const pauseSvg = '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4.5" height="16" rx="1"></rect><rect x="13.5" y="4" width="4.5" height="16" rx="1"></rect></svg>';
    const barsHtml = vn.peaks.map((pk, idx) =>
      `<span class="bn-vn-bar" data-bar-idx="${idx}" style="height:${Math.max(14, pk)}%"></span>`
    ).join('');

    host.innerHTML = `<div class="bn-voice-card" data-voice-line="${lineIdx}" data-voice-id="${esc(vn.id)}" title="${esc(t('cardWidthHint'))}">` +
      `<button type="button" class="pill-del-btn" data-vn-del="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      `<button type="button" class="bn-vn-play" title="${esc(player.playing ? t('vnPause') : t('vnPlay'))}" aria-label="${esc(player.playing ? t('vnPause') : t('vnPlay'))}">${player.playing ? pauseSvg : playSvg}</button>` +
      `<div class="bn-vn-center">` +
        `<div class="bn-vn-wave">${barsHtml}<span class="bn-vn-dot"></span></div>` +
        `<div class="bn-vn-meta"><span class="bn-vn-time">${esc(formatVoiceTime(player.playing || player.progress > 0 ? player.progress * (player.dur || vn.dur) : (player.dur || vn.dur)))}</span></div>` +
      `</div>` +
      `<button type="button" class="bn-vn-speed${player.speed > 1 ? ' fast' : ''}" data-vn-speed="1">x${player.speed}</button>` +
      `<div class="bn-tl-resize-handle" title="${sizeHint}" aria-label="${sizeHint}"></div>` +
      `</div>`;

    const card = host.querySelector('.bn-voice-card');
    if (sz.h) card.style.height = Math.max(58, Math.min(220, Math.round(sz.h))) + 'px';
    refitCardIfPending(lineIdx, card, lh);

    const playBtn = card.querySelector('.bn-vn-play');
    const waveEl = card.querySelector('.bn-vn-wave');
    const dotEl = card.querySelector('.bn-vn-dot');
    const timeEl = card.querySelector('.bn-vn-time');
    const speedBtn = card.querySelector('.bn-vn-speed');
    const barEls = Array.from(card.querySelectorAll('.bn-vn-bar'));

    const paintProgress = () => {
      if (!card.isConnected) return;
      const prog = Math.max(0, Math.min(1, player.progress || 0));
      const playedCount = Math.round(prog * barEls.length);
      for (let i = 0; i < barEls.length; i++) barEls[i].classList.toggle('played', i < playedCount);
      if (dotEl) dotEl.style.left = (prog * 100).toFixed(2) + '%';
      const total = (player.audio && isFinite(player.audio.duration) && player.audio.duration > 0) ? player.audio.duration : (player.dur || vn.dur);
      const curSec = (player.playing || prog > 0) ? prog * total : total;
      if (timeEl) timeEl.textContent = formatVoiceTime(curSec);
      if (playBtn) {
        playBtn.innerHTML = player.playing ? pauseSvg : playSvg;
        playBtn.title = player.playing ? t('vnPause') : t('vnPlay');
      }
      if (speedBtn) {
        speedBtn.textContent = 'x' + player.speed;
        speedBtn.classList.toggle('fast', player.speed > 1);
      }
    };
    player.paint = paintProgress;
    paintProgress();

    const ensureAudio = () => {
      if (player.audio) return player.audio;
      const curAsset = getNoteInlineAsset(global.BN_STORAGE.getActiveNote(), vn.id) || asset;
      if (!curAsset || !curAsset.dataUrl) return null;
      const au = new Audio(curAsset.dataUrl);
      au.playbackRate = player.speed;
      au.addEventListener('loadedmetadata', () => {
        if (isFinite(au.duration) && au.duration > 0) player.dur = au.duration;
        if (player.paint) player.paint();
      });
      au.addEventListener('ended', () => {
        player.playing = false;
        player.progress = 0;
        if (player.raf) { cancelAnimationFrame(player.raf); player.raf = 0; }
        if (activeVoiceId === vn.id) activeVoiceId = null;
        if (player.paint) player.paint();
      });
      player.audio = au;
      return au;
    };

    const runLoop = () => {
      if (!player.playing || !player.audio) { player.raf = 0; return; }
      const d = (isFinite(player.audio.duration) && player.audio.duration > 0) ? player.audio.duration : (player.dur || vn.dur || 1);
      player.progress = Math.max(0, Math.min(1, player.audio.currentTime / d));
      if (player.paint) player.paint();
      player.raf = requestAnimationFrame(runLoop);
    };

    if (player.playing && !player.raf) player.raf = requestAnimationFrame(runLoop);

    playBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    playBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const au = ensureAudio();
      if (!au) return;
      if (player.playing) {
        au.pause();
        player.playing = false;
        if (player.raf) { cancelAnimationFrame(player.raf); player.raf = 0; }
        if (activeVoiceId === vn.id) activeVoiceId = null;
        paintProgress();
      } else {
        if (activeVoiceId && activeVoiceId !== vn.id) {
          const other = voicePlayers.get(activeVoiceId);
          stopVoicePlayer(activeVoiceId);
          if (other && other.paint) other.paint();
        }
        au.playbackRate = player.speed;
        const d = (isFinite(au.duration) && au.duration > 0) ? au.duration : (player.dur || vn.dur || 1);
        if (player.progress > 0 && player.progress < 0.995) {
          try { au.currentTime = player.progress * d; } catch (_) {}
        }
        au.play().then(() => {
          player.playing = true;
          activeVoiceId = vn.id;
          paintProgress();
          if (!player.raf) player.raf = requestAnimationFrame(runLoop);
        }).catch(() => {});
      }
    });

    speedBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    speedBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      player.speed = player.speed >= 5 ? 1 : (player.speed + 1);
      if (player.audio) player.audio.playbackRate = player.speed;
      paintProgress();
    });

    const seekAtClientX = (clientX) => {
      const rect = waveEl.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      player.progress = ratio;
      const au = ensureAudio();
      if (au) {
        const d = (isFinite(au.duration) && au.duration > 0) ? au.duration : (player.dur || vn.dur || 0);
        if (d > 0) { try { au.currentTime = ratio * d; } catch (_) {} }
      }
      paintProgress();
    };
    waveEl.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      seekAtClientX(ev.clientX);
      const onMv = (m) => seekAtClientX(m.clientX);
      const onUp = () => {
        window.removeEventListener('pointermove', onMv, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
      };
      window.addEventListener('pointermove', onMv, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    });

    const delBtn = card.querySelector('[data-vn-del]');
    delBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    delBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const cur = global.BN_STORAGE.getActiveNote();
      if (!cur || editBlocked(cur)) return;
      stopVoicePlayer(vn.id);
      voicePlayers.delete(vn.id);
      if (cur.blockSizes) { delete cur.blockSizes[key]; }
      removeNoteInlineAsset(cur, vn.id);
      dropCardReservedLines(lineIdx, `.bn-voice-card[data-voice-line="${lineIdx}"]`);
      updateTimelineLineInActiveNote(lineIdx, null);
      if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });

    attachCardMoveResize({
      host, card, lineIdx, lh, minH: 58,
      onTap: () => {},
      onResized: (w, h, full) => setBlockSize(global.BN_STORAGE.getActiveNote(), key, Object.assign(cardWidthPatch(full ? null : w), { h })),
      onFullWidth: () => setBlockSize(global.BN_STORAGE.getActiveNote(), key, cardWidthPatch(null))
    });
  }

  const DRAW_SVG = (body) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const DRAW_ICONS = {
    pen: DRAW_SVG('<path d="M15.5 4.5l4 4L8 20H4v-4z"/><path d="M13.5 6.5l4 4"/>'),
    marker: DRAW_SVG('<path d="M14 4l6 6-7.5 7.5h-3l-3-3v-3z"/><path d="M6.5 14.5L4 20l5.5-2.5"/>'),
    highlighter: DRAW_SVG('<path d="M9 11l4-7 6 3.5-4 7z"/><path d="M9 11l-2 4 4 2.5 2.5-3"/><path d="M4 21h9"/>'),
    brush: DRAW_SVG('<path d="M20 4c-3.5 1.5-7.5 5.5-9.5 9l2.5 2.5c3.5-2 7.5-6 9-9.5z"/><path d="M10.5 13c-2.5 0-4 1.6-4 3.8 0 1.4-.9 2.4-2.5 2.7 1.3.9 3 1.5 4.6 1.5 2.8 0 4.4-2 4.4-5.5"/>'),
    eraser: DRAW_SVG('<path d="M7.5 20H20"/><path d="M4.6 15.4l9.8-9.8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L11 19H8.2l-3.6-3.6a1 1 0 0 1 0-1.4z"/><path d="M9.5 10.5l5 5"/>'),
    undo: DRAW_SVG('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    redo: DRAW_SVG('<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
    blank: DRAW_SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'),
    size: DRAW_SVG('<path d="M4 6h16" stroke-width="1.2"/><path d="M4 12h16" stroke-width="2.4"/><path d="M4 18.5h16" stroke-width="3.8"/>'),
    opacity: DRAW_SVG('<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/><path d="M12 20a6 6 0 0 0 6-6H6" fill="currentColor" stroke="none" opacity="0.45"/>')
  };
  function drawToolBtn(tool, label, icon, active) {
    const l = global.BN_SEARCH.escapeHtml(label);
    return `<button type="button" class="bn-draw-icon-btn${active ? ' active' : ''}" data-draw-tool="${tool}" title="${l}" aria-label="${l}">${icon}</button>`;
  }

  function openDrawModal(onInsert, editLineIdx, existingId) {
    let note = global.BN_STORAGE.getActiveNote();
    if (!note && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas()) {
      note = materializeBlankNote({ title: '', content: '' });
    }
    if (!note || editBlocked(note)) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const defaultColor = isDark ? '#f8fafc' : '#111827';
    const swatches = ['#111827', '#ffffff', '#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#a855f7', '#ec4899'];
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog bn-draw-dialog"><div class="modal-header"><h3 class="modal-title">${esc(t('slashDraw'))}</h3><button type="button" class="icon-btn" id="btnDrawClose">✕</button></div>` +
      `<div class="modal-body">` +
      `<div class="bn-draw-toolbar">` +
        `<div class="bn-draw-row bn-draw-row-tools">` +
          `<div class="bn-draw-group">` +
            drawToolBtn('pen', t('drawPen'), DRAW_ICONS.pen, true) +
            drawToolBtn('marker', t('drawMarker'), DRAW_ICONS.marker) +
            drawToolBtn('highlighter', t('drawHighlighter'), DRAW_ICONS.highlighter) +
            drawToolBtn('brush', t('drawBrush'), DRAW_ICONS.brush) +
            drawToolBtn('eraser', t('drawEraser'), DRAW_ICONS.eraser) +
            drawToolBtn('text', t('drawText'), '<span class="bn-draw-aa">Aa</span>') +
          `</div>` +
          // Colours sit right of the pens, centred between the pens and undo / redo
          `<div class="bn-draw-row-colors">` +
            swatches.map((c) => `<button type="button" class="bn-draw-swatch${c.toLowerCase() === defaultColor ? ' active' : ''}" data-draw-color="${c}" style="background:${c};" title="${esc(t('drawColor'))}"></button>`).join('') +
            `<label class="bn-draw-wheel-wrap" id="drawColorWheel" title="${esc(t('drawColor'))}" aria-label="${esc(t('drawColor'))}"><span class="bn-draw-wheel"></span><span class="bn-draw-wheel-dot" id="drawWheelDot"></span><input type="color" id="drawColorPicker" class="bn-draw-color-pick" value="${defaultColor}" /></label>` +
          `</div>` +
          `<div class="bn-draw-group bn-draw-actions">` +
            `<button type="button" class="bn-draw-icon-btn" id="btnDrawUndo" title="${esc(t('drawUndo'))}" aria-label="${esc(t('drawUndo'))}">${DRAW_ICONS.undo}</button>` +
            `<button type="button" class="bn-draw-icon-btn" id="btnDrawRedo" title="${esc(t('drawRedo'))}" aria-label="${esc(t('drawRedo'))}">${DRAW_ICONS.redo}</button>` +
            `<button type="button" class="bn-draw-icon-btn" id="btnDrawClear" title="${esc(t('drawClear'))}" aria-label="${esc(t('drawClear'))}">${DRAW_ICONS.blank}</button>` +
          `</div>` +
        `</div>` +
        `<div class="bn-draw-row bn-draw-row-sliders">` +
          `<label class="bn-draw-slider-wrap" title="${esc(t('drawThickness'))}"><span class="bn-draw-slider-ico" aria-label="${esc(t('drawThickness'))}">${DRAW_ICONS.size}</span><input type="range" id="drawSizeRange" min="1" max="50" value="4" aria-label="${esc(t('drawThickness'))}" /><span class="bn-draw-slider-val" id="drawSizeVal">4 px</span></label>` +
          `<label class="bn-draw-slider-wrap" title="${esc(t('drawOpacity'))}"><span class="bn-draw-slider-ico" aria-label="${esc(t('drawOpacity'))}">${DRAW_ICONS.opacity}</span><input type="range" id="drawOpacityRange" min="10" max="100" value="100" aria-label="${esc(t('drawOpacity'))}" /><span class="bn-draw-slider-val" id="drawOpacityVal">100%</span></label>` +
        `</div>` +
      `</div>` +
      `<div class="bn-draw-stage" id="drawStage"><canvas id="drawCanvas" class="bn-draw-canvas" width="960" height="540"></canvas></div>` +
      `</div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnDrawCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnDrawSave">${esc(t('save'))}</button></div></div>`;
    openModal('confirmModal');

    const canvas = $('drawCanvas'), stage = $('drawStage'), ctx = canvas.getContext('2d', { willReadFrequently: true });
    // Match the canvas to the stage shape so strokes never look stretched (phones have a tall stage)
    const stageRect = stage.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    if (stageRect.width > 20 && stageRect.height > 20) {
      canvas.width = Math.round(stageRect.width * dpr);
      canvas.height = Math.round(stageRect.height * dpr);
    }
    const k = canvas.width / Math.max(1, stageRect.width > 20 ? stageRect.width : canvas.width);
    // Default ink follows the real stage colour (the theme attribute can be "system"), so the first stroke is always visible
    let startColor = defaultColor;
    try {
      const bg = getComputedStyle(stage).backgroundColor || '';
      let m = /rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/.exec(bg);
      const cs = !m && /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(bg);
      if (cs) m = [0, cs[1] * 255, cs[2] * 255, cs[3] * 255];
      if (m) startColor = (0.299 * m[1] + 0.587 * m[2] + 0.114 * m[3]) > 140 ? '#111827' : '#ffffff';
    } catch (_) {}
    if (startColor !== defaultColor) {
      host.querySelectorAll('[data-draw-color]').forEach((s) => s.classList.toggle('active', s.getAttribute('data-draw-color') === startColor));
      const pick = $('drawColorPicker'); if (pick) pick.value = startColor;
    }
    let tool = 'pen', color = startColor, size = 4, opacity = 1;
    let drawing = false, lastPt = null, midPt = null, textOverlay = null;
    const undoStack = [], redoStack = [];
    const pushUndo = () => {
      try {
        undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
        if (undoStack.length > 25) undoStack.shift();
        redoStack.length = 0;
      } catch (_) {}
    };
    pushUndo();

    if (existingId) {
      const existing = getNoteInlineAsset(note, existingId);
      if (existing && existing.dataUrl) {
        const img = new Image();
        img.onload = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const fit = Math.min(canvas.width / Math.max(1, img.width), canvas.height / Math.max(1, img.height));
          const dw = img.width * fit, dh = img.height * fit;
          ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
          undoStack.length = 0;
          pushUndo();
        };
        img.src = existing.dataUrl;
      }
    }

    const toCanvasPt = (ev) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - r.left) / Math.max(1, r.width)) * canvas.width,
        y: ((ev.clientY - r.top) / Math.max(1, r.height)) * canvas.height
      };
    };

    const removeTextOverlay = () => {
      if (textOverlay && textOverlay.parentNode) textOverlay.parentNode.removeChild(textOverlay);
      textOverlay = null;
    };

    const applyStrokeStyle = () => {
      ctx.save();
      ctx.lineJoin = 'round';
      if (tool === 'eraser') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = Math.max(6, size * 2.2);
        ctx.lineCap = 'round';
      } else if (tool === 'marker') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(1, opacity * 0.9);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(4, size * 1.8);
        ctx.lineCap = 'square';
      } else if (tool === 'highlighter') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = Math.min(0.45, opacity * 0.4);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(12, size * 3.2);
        ctx.lineCap = 'butt';
      } else if (tool === 'brush') {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = opacity;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(3, size * 1.4);
        ctx.lineCap = 'round';
        ctx.shadowColor = color;
        ctx.shadowBlur = Math.max(4, size * 0.9);
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = opacity;
        ctx.strokeStyle = color;
        ctx.lineWidth = size;
        ctx.lineCap = 'round';
      }
      ctx.lineWidth *= k;
      ctx.shadowBlur *= k;
    };

    canvas.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      if (tool === 'text') {
        removeTextOverlay();
        const pt = toCanvasPt(ev);
        const r = stage.getBoundingClientRect();
        const lx = Math.max(6, Math.min(r.width - 170, ev.clientX - r.left));
        const ly = Math.max(6, Math.min(r.height - 42, ev.clientY - r.top));
        const ov = document.createElement('div');
        ov.className = 'bn-draw-text-overlay';
        ov.style.left = lx + 'px'; ov.style.top = ly + 'px';
        ov.innerHTML = `<input type="text" class="bn-draw-text-input" placeholder="${esc(t('drawTextPlaceholder'))}" /><button type="button" class="bn-draw-tool-btn active">✓</button>`;
        stage.appendChild(ov);
        textOverlay = ov;
        const inp = ov.querySelector('input'), ok = ov.querySelector('button');
        const commit = () => {
          const val = inp.value.trim();
          removeTextOverlay();
          if (!val) return;
          ctx.save();
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = opacity;
          ctx.fillStyle = color;
          ctx.font = `600 ${Math.round(Math.max(16, size * 4) * k)}px Inter, "Segoe UI", sans-serif`;
          ctx.textBaseline = 'middle';
          ctx.fillText(val, pt.x, pt.y);
          ctx.restore();
          pushUndo();
        };
        ok.addEventListener('click', commit);
        inp.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') { ke.preventDefault(); commit(); }
          else if (ke.key === 'Escape') { ke.preventDefault(); removeTextOverlay(); }
        });
        setTimeout(() => inp.focus(), 20);
        return;
      }
      removeTextOverlay();
      canvas.setPointerCapture(ev.pointerId);
      drawing = true;
      lastPt = toCanvasPt(ev);
      midPt = lastPt;
      applyStrokeStyle();
      ctx.beginPath();
      ctx.moveTo(lastPt.x, lastPt.y);
      ctx.lineTo(lastPt.x + 0.1, lastPt.y + 0.1);
      ctx.stroke();
      ctx.restore();
    });
    canvas.addEventListener('pointermove', (ev) => {
      if (!drawing) return;
      ev.preventDefault();
      const pt = toCanvasPt(ev);
      const nextMid = { x: (lastPt.x + pt.x) / 2, y: (lastPt.y + pt.y) / 2 };
      applyStrokeStyle();
      ctx.beginPath();
      ctx.moveTo(midPt.x, midPt.y);
      ctx.quadraticCurveTo(lastPt.x, lastPt.y, nextMid.x, nextMid.y);
      ctx.stroke();
      ctx.restore();
      lastPt = pt;
      midPt = nextMid;
    });
    const finishStroke = () => {
      if (!drawing) return;
      drawing = false;
      pushUndo();
    };
    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);

    host.querySelectorAll('[data-draw-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tool = btn.getAttribute('data-draw-tool');
        host.querySelectorAll('[data-draw-tool]').forEach((b) => b.classList.toggle('active', b === btn));
        canvas.classList.toggle('text-mode', tool === 'text');
        if (tool !== 'text') removeTextOverlay();
      });
    });
    const colorPicker = $('drawColorPicker'), colorWheel = $('drawColorWheel'), wheelDot = $('drawWheelDot');
    host.querySelectorAll('[data-draw-color]').forEach((sw) => {
      sw.addEventListener('click', () => {
        color = sw.getAttribute('data-draw-color');
        colorPicker.value = color;
        host.querySelectorAll('[data-draw-color]').forEach((s) => s.classList.toggle('active', s === sw));
        if (colorWheel) colorWheel.classList.remove('active');
      });
    });
    colorPicker.addEventListener('input', () => {
      color = colorPicker.value;
      host.querySelectorAll('[data-draw-color]').forEach((s) => s.classList.remove('active'));
      if (colorWheel) colorWheel.classList.add('active');
      if (wheelDot) wheelDot.style.background = color;
    });
    $('drawSizeRange').addEventListener('input', (e) => {
      size = Number(e.target.value) || 4;
      $('drawSizeVal').textContent = size + ' px';
    });
    $('drawOpacityRange').addEventListener('input', (e) => {
      const pct = Number(e.target.value) || 100;
      opacity = Math.max(0.1, Math.min(1, pct / 100));
      $('drawOpacityVal').textContent = pct + '%';
    });
    $('btnDrawUndo').addEventListener('click', () => {
      if (undoStack.length <= 1) return;
      redoStack.push(undoStack.pop());
      ctx.putImageData(undoStack[undoStack.length - 1], 0, 0);
    });
    $('btnDrawRedo').addEventListener('click', () => {
      if (!redoStack.length) return;
      const snap = redoStack.pop();
      undoStack.push(snap);
      ctx.putImageData(snap, 0, 0);
    });
    $('btnDrawClear').addEventListener('click', () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pushUndo();
    });

    const close = () => { removeTextOverlay(); closeModal('confirmModal'); };
    $('btnDrawClose').addEventListener('click', close);
    $('btnDrawCancel').addEventListener('click', close);
    $('btnDrawSave').addEventListener('click', () => {
      removeTextOverlay();
      const dataUrl = canvas.toDataURL('image/png');
      const id = existingId || ('dr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6));
      const curNote = global.BN_STORAGE.getActiveNote();
      if (curNote) {
        saveNoteInlineAsset(curNote, {
          id,
          name: '_dr_' + id + '.png',
          mimeType: 'image/png',
          size: Math.round(dataUrl.length * 0.75),
          dataUrl,
          inline: true,
          driveFileId: ''
        });
      }
      close();
      if (!existingId && typeof onInsert === 'function') {
        onInsert('/draw ' + JSON.stringify({ id }) + '\n\n');
      } else if (typeof editLineIdx === 'number') {
        markCardRefit(editLineIdx);
      }
      if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });
  }

  function renderInlineDrawCard(host, lineIdx, rawText, lineHeightPx) {
    if (!host) return;
    const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
    const dr = parseDrawLine(lines[lineIdx]);
    if (!dr) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const note = global.BN_STORAGE.getActiveNote();
    const asset = getNoteInlineAsset(note, dr.id);
    const key = 'dr:' + dr.id;
    const sz = (note && note.blockSizes && note.blockSizes[key]) || {};
    const lh = (lineHeightPx && isFinite(lineHeightPx) && lineHeightPx > 10) ? lineHeightPx : 25.5;
    const maxW = getNoteLineMaxWidth(parseFloat(host.style.width) || 600);
    const savedW = savedCardWidth(sz);
    host.style.width = (savedW ? Math.max(180, Math.min(maxW, Math.round(savedW))) : Math.min(maxW, 480)) + 'px';
    const delLabel = esc(t('pillDelete')), sizeHint = esc(t('tlResizeHint'));
    const imgHtml = (asset && asset.dataUrl)
      ? `<img class="bn-draw-img" src="${esc(asset.dataUrl)}" alt="${esc(t('slashDraw'))}" />`
      : `<div style="opacity:0.6;font-size:12px;padding:18px 8px;">${esc(t('slashDraw'))}</div>`;

    host.innerHTML = `<div class="bn-draw-card" data-draw-line="${lineIdx}" data-draw-id="${esc(dr.id)}" title="${esc(t('cardEditHint'))}">` +
      `<button type="button" class="pill-del-btn" data-dr-del="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      imgHtml +
      `<div class="bn-tl-resize-handle" title="${sizeHint}" aria-label="${sizeHint}"></div>` +
      `</div>`;

    const card = host.querySelector('.bn-draw-card');
    card.style.height = Math.max(110, Math.min(900, Math.round(sz.h || 240))) + 'px';
    refitCardIfPending(lineIdx, card, lh);

    const delBtn = card.querySelector('[data-dr-del]');
    delBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    delBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const cur = global.BN_STORAGE.getActiveNote();
      if (!cur || editBlocked(cur)) return;
      if (cur.blockSizes) { delete cur.blockSizes[key]; }
      removeNoteInlineAsset(cur, dr.id);
      dropCardReservedLines(lineIdx, `.bn-draw-card[data-draw-line="${lineIdx}"]`);
      updateTimelineLineInActiveNote(lineIdx, null);
      if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
    });

    attachCardMoveResize({
      host, card, lineIdx, lh, minH: 110,
      onTap: () => openDrawModal(null, lineIdx, dr.id),
      onResized: (w, h, full) => setBlockSize(global.BN_STORAGE.getActiveNote(), key, Object.assign(cardWidthPatch(full ? null : w), { h })),
      onFullWidth: () => setBlockSize(global.BN_STORAGE.getActiveNote(), key, cardWidthPatch(null))
    });
  }

  // ---- Links: clickable everywhere; a web address alone on its line shows a one-line preview card ----
  // Remove preview  -> the address is wrapped in < > (stays clickable).
  // Remove link     -> an invisible zero-width space after "://" makes it plain text (both kept in the text, so they sync).
  const LINK_META_KEY = 'bn_link_meta_v3'; // v3: brand-only titles ("Reddit") are looked up again
  let linkMeta = (() => { try { return JSON.parse(localStorage.getItem(LINK_META_KEY) || '{}') || {}; } catch (_) { return {}; } })();
  const linkMetaLoading = new Set();
  function saveLinkMeta() {
    const keys = Object.keys(linkMeta);
    if (keys.length > 300) keys.sort((a, b) => (linkMeta[a].at || 0) - (linkMeta[b].at || 0)).slice(0, keys.length - 300).forEach((k) => delete linkMeta[k]);
    try { localStorage.setItem(LINK_META_KEY, JSON.stringify(linkMeta)); } catch (_) {}
  }
  function decodeHtmlEntities(s) { const d = document.createElement('textarea'); d.innerHTML = String(s || ''); return d.value; }
  async function loadLinkMeta(url) {
    // a found title is kept for 7 days; a failed try is repeated after 10 minutes
    if (linkMetaLoading.has(url) || (linkMeta[url] && Date.now() - (linkMeta[url].at || 0) < (linkMeta[url].title ? 7 * 86400000 : 600000))) return;
    // A note can come from someone else: it must not make this device call its router or other local machines
    if (!global.BN_BRIDGE.isPublicHttpUrl(url)) { linkMeta[url] = { at: Date.now(), title: '', icon: '' }; return; }
    linkMetaLoading.add(url);
    let meta = { at: Date.now(), title: '', icon: '' };
    // The preview shows the page's own tab title (its <title>, e.g. "Video name - YouTube")
    const clean = (s) => decodeHtmlEntities(String(s || '')).replace(/\s+/g, ' ').trim();
    const generic = (s) => /^(before you continue|devam etmeden önce|youtube|just a moment|attention required|access denied|404|error)\b/i.test(s || '');
    try {
      if (global.BN_BRIDGE.isDesktop || global.BN_BRIDGE.isAndroid) {
        const get = (u, accept) => global.BN_BRIDGE.httpFetch(u, { method: 'GET', headers: { 'Accept': accept || 'text/html', 'Accept-Language': (global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR,tr;q=0.9,en;q=0.8' : 'en-US,en;q=0.9'), 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36' }, responseType: 'text', maxBytes: 400000, publicOnly: true });
        // YouTube shows a consent page to apps; its oEmbed answer has the real video title
        let host = '';
        try { host = new URL(url).hostname.replace(/^www\.|^m\./, ''); } catch (_) {}
        // Reddit answers apps with a page titled only "Reddit"; its oEmbed has the post title
        if (/(^|\.)reddit\.com$|^redd\.it$/i.test(host)) {
          try {
            const r = await get('https://www.reddit.com/oembed?url=' + encodeURIComponent(url), 'application/json');
            const j = JSON.parse((r && r.body) || '{}');
            const sub = /\/r\/([^/?#]+)/i.exec(url);
            if (j && j.title) meta.title = clean(j.title) + (sub ? ' : r/' + sub[1] : ' - Reddit');
          } catch (_) {}
          meta.icon = 'https://www.redditstatic.com/shreddit/assets/favicon/192x192.png';
        }
        if (/(^|\.)youtube\.com$|^youtu\.be$/i.test(host)) {
          try {
            const r = await get('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url), 'application/json');
            const j = JSON.parse((r && r.body) || '{}');
            if (j && j.title) meta.title = clean(j.title) + ' - YouTube';
          } catch (_) {}
          meta.icon = 'https://www.youtube.com/favicon.ico';
        }
        // Normal browser request first; when that gives only a generic title (single-page apps such as Spotify,
        // consent or bot-check pages), ask again as a link-preview crawler: such sites answer those with the
        // same title the browser tab shows (e.g. "Song - song and lyrics by Artist | Spotify")
        const readMeta = (html) => {
          const pick = (re) => { const m = re.exec(html); return m ? clean(m[1]) : ''; };
          const tab = pick(/<title[^>]*>([\s\S]{1,400}?)<\/title>/i);
          const og = pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)["']/i) || pick(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:title["']/i);
          const site = pick(/<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i) || pick(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:site_name["']/i);
          const ic = pick(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i) || pick(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*icon/i);
          const brand = String(host || '').split('.').slice(-2, -1)[0] || '';
          const tabKey = String(tab || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const brandOnly = !!brand && (tabKey === brand || /^(home|welcome to|the heart of the internet)/i.test(tab.replace(new RegExp('^' + brand + '\\s*[-–|:]\\s*', 'i'), '')));
          const weak = !tab || brandOnly || generic(tab) || /web player|güvenlik|security check|loading/i.test(tab) || (site && tab.toLowerCase() === site.toLowerCase()) || (og && tab.indexOf(og) < 0 && tab.length < 25);
          let title = tab;
          if (weak && og) title = site && og.indexOf(site) < 0 ? og + ' - ' + site : og;
          return { title, weak: weak && !og, icon: ic };
        };
        if (!meta.title) {
          const res = await get(url);
          let m1 = readMeta(String((res && res.body) || ''));
          for (const bot of ['facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)']) {
            if (!m1.weak) break;
            try {
              const r2 = await global.BN_BRIDGE.httpFetch(url, { method: 'GET', maxBytes: 400000, publicOnly: true, headers: { 'Accept': 'text/html', 'User-Agent': bot }, responseType: 'text' });
              const m2 = readMeta(String((r2 && r2.body) || ''));
              if (m2.title && !m2.weak) m1 = { title: m2.title, weak: false, icon: m1.icon || m2.icon };
            } catch (_) {}
          }
          meta.title = m1.weak ? '' : m1.title;
          if (!meta.icon && m1.icon) { try { meta.icon = new URL(m1.icon, url).href; } catch (_) {} }
        }
      } else {
        // Web version: browsers cannot read other sites, so the title comes from Microlink's preview service
        const r = await fetch('https://api.microlink.io/?url=' + encodeURIComponent(url), { headers: { Accept: 'application/json' } });
        const j = r.ok ? await r.json() : null;
        const d = j && j.status === 'success' ? (j.data || {}) : null;
        if (d && d.title && !generic(d.title)) meta.title = clean(d.title);
        if (d && d.logo && d.logo.url) meta.icon = String(d.logo.url);
      }
    } catch (_) {}
    linkMeta[url] = meta;
    linkMetaLoading.delete(url);
    saveLinkMeta();
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  function renderLinkCard(mask, url, lineIdx, lineHeightPx, raw) {
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (_) { host = url; }
    const meta = linkMeta[url];
    if (!meta) loadLinkMeta(url);
    const esc = global.BN_SEARCH.escapeHtml;
    let origin = '';
    try { origin = new URL(url).origin; } catch (_) {}
    const iconUrl = (meta && meta.icon) || (origin ? origin + '/favicon.ico' : '');
    const icon = global.BN_BRIDGE.isPublicHttpUrl(iconUrl) ? iconUrl : '';
    const title = (meta && meta.title) || host;
    const h = Math.max(20, Math.round(lineHeightPx || 22));
    const delLabel = esc(t('pillDelete'));
    mask.innerHTML = `<div class="link-card-wrap">` +
      `<a class="link-card" href="${esc(url)}" title="${esc(url)}" style="height:${h}px">` +
      `<span class="link-card-icon">${icon ? `<img src="${esc(icon)}" alt="" referrerpolicy="no-referrer" loading="lazy" />` : ''}<span class="link-card-fallback">🔗</span></span>` +
      `<span class="link-card-title">${esc(title)}</span>` + (title !== host ? `<span class="link-card-host">${esc(host)}</span>` : '') + `</a>` +
      `<button type="button" class="pill-del-btn" data-link-del="${lineIdx}" title="${delLabel}" aria-label="${delLabel}">×</button>` +
      `</div>`;
    const img = mask.querySelector('img');
    if (img) img.addEventListener('error', () => img.remove(), { once: true });
    const a = mask.querySelector('.link-card');
    a.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openLinkExternal(url); });
    a.addEventListener('contextmenu', (ev) => { ev.preventDefault(); ev.stopPropagation(); openLinkMenu(ev, { url, raw: raw || url, lineIdx, card: true }); });
    const delBtn = mask.querySelector('[data-link-del]');
    if (delBtn) {
      delBtn.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      delBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const note = global.BN_STORAGE.getActiveNote();
        if (!note || editBlocked(note)) return;
        updateTimelineLineInActiveNote(lineIdx, null);
        if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
      });
    }
  }
  function rewriteLine(lineIdx, fn) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || editBlocked(note)) return;
    const pv = plainView(note);
    const lines = String((pv && pv.content) || '').replace(/\r\n?/g, '\n').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return;
    const next = fn(lines[lineIdx]);
    if (next == null || next === lines[lineIdx]) return;
    updateTimelineLineInActiveNote(lineIdx, next);
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  function openEncodingMenu(ev) {
    const note = global.BN_STORAGE.getActiveNote ? global.BN_STORAGE.getActiveNote() : null;
    if (!note) return;
    closeNoteIoMenu();
    const menu = $('contextMenu');
    const esc = global.BN_SEARCH.escapeHtml;
    const labels = global.BN_EDITOR.ENCODING_LABELS;
    const cur = (note.encoding && labels[note.encoding]) ? note.encoding : 'utf-8';
    const order = ['utf-8', 'ansi', 'windows-1254', 'oem857'];
    menu.innerHTML = `<div class="ctx-title">${esc(t('encodingPick'))}</div>` + order.map((k) =>
      `<button type="button" data-enc="${k}" class="${k === cur ? 'ctx-checked' : ''}">${k === cur ? '✓ ' : '<span class="ctx-check-gap"></span>'}${esc(labels[k])}${k === 'utf-8' ? ' · ' + esc(t('encodingDefault')) : ''}</button>`).join('');
    menu.querySelectorAll('[data-enc]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeContextMenu();
      const enc = b.getAttribute('data-enc');
      const n = global.BN_STORAGE.getNoteById(note.id);
      if (!n || enc === ((n.encoding && labels[n.encoding]) ? n.encoding : 'utf-8')) return;
      if (n.protectEdit && n.localFilePath) { showMiniPopup(t('appName'), t('noteEditProtected'), 'info'); return; }
      global.BN_STORAGE.updateNote(n.id, { encoding: enc === 'utf-8' ? '' : enc });
      global.BN_EDITOR.setEncoding(enc);
      // A note opened from a file: write the file again right away in the new encoding
      const fresh = global.BN_STORAGE.getNoteById(n.id);
      if (fresh && fresh.localFilePath && global.BN_BRIDGE.isDesktop) saveLocalFileSmart(fresh, false);
      scheduleEditSync();
      showMiniPopup(t('appName'), t('encodingChanged', { name: labels[enc] }), 'info');
    }));
    // Sits right above the label and follows it when the keyboard opens / closes or the window changes size
    const place = () => {
      const lbl = document.querySelector('#canvasTelemetry .tele-enc');
      if (!menu.classList.contains('open') || !lbl) return;
      const r = lbl.getBoundingClientRect();
      positionContextMenu({ clientX: r.left, clientY: r.top });
      menu.style.top = Math.max(8, r.top - menu.offsetHeight - 6) + 'px';
    };
    menu.classList.add('open');
    place();
    const vv = window.visualViewport;
    const onMove = () => { if (!menu.classList.contains('open') || !menu.querySelector('[data-enc]')) { cleanup(); return; } place(); };
    // Opening the sidebar (button, hover peek, swipe, shortcut) closes the menu: it belongs to the note
    const shell = $('appShell');
    const sidebarOpen = () => (shell && (!shell.classList.contains('sidebar-collapsed') || shell.classList.contains('sidebar-peek'))) || document.body.classList.contains('sidebar-swiping');
    const wasOpen = sidebarOpen();
    const mo = new MutationObserver(() => {
      if (!menu.classList.contains('open') || !menu.querySelector('[data-enc]')) { cleanup(); return; }
      if (sidebarOpen() && (!wasOpen || document.body.classList.contains('sidebar-swiping'))) { closeContextMenu(); cleanup(); }
    });
    const cleanup = () => { window.removeEventListener('resize', onMove); if (vv) vv.removeEventListener('resize', onMove); mo.disconnect(); };
    window.addEventListener('resize', onMove);
    if (vv) vv.addEventListener('resize', onMove);
    if (shell) mo.observe(shell, { attributes: true, attributeFilter: ['class'] });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    mo.observe(menu, { attributes: true, attributeFilter: ['class'] });
  }

  function openLinkMenu(ev, info) {
    closeNoteIoMenu();
    const menu = $('contextMenu');
    const esc = global.BN_SEARCH.escapeHtml;
    menu.innerHTML = `<button type="button" data-lact="open">↗ ${esc(t('linkOpen'))}</button>` +
      `<button type="button" data-lact="copy">⧉ ${esc(t('linkCopy'))}</button>` +
      (info.card ? `<button type="button" data-lact="nopreview">🖼 ${esc(t('linkRemovePreview'))}</button>` : '') +
      (!info.card && info.angled ? `<button type="button" data-lact="preview">🖼 ${esc(t('linkShowPreview'))}</button>` : '') +
      `<div class="ctx-sep"></div><button type="button" class="danger" data-lact="unlink">⛓ ${esc(t('linkRemoveLink'))}</button>`;
    menu.querySelectorAll('[data-lact]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeContextMenu();
      const act = b.getAttribute('data-lact'), href = info.url, url = info.raw || info.url;
      if (act === 'open') { openLinkExternal(href); return; }
      if (act === 'copy') { try { navigator.clipboard.writeText(href); } catch (_) {} showMiniPopup(t('appName'), t('linkCopied'), 'info'); return; }
      // "Remove link": an invisible zero-width space breaks the address (after "://", or before each dot of a typed
      // domain such as google.com), so it stays as plain text and syncs as it is
      const breakUrl = (u) => (u.indexOf('://') >= 0 ? u.replace('://', ':​//')
        : u.replace(/^[^/?#]+/, (host) => host.replace(/\./g, '​.')));
      rewriteLine(info.lineIdx, (line) => {
        if (act === 'nopreview') return line.replace(url, '<' + url + '>');
        if (act === 'preview') return line.replace('<' + url + '>', url);
        if (act === 'unlink') {
          if (line.indexOf('<' + url + '>') >= 0) return line.replace('<' + url + '>', breakUrl(url));
          return line.replace(url, breakUrl(url));
        }
        return null;
      });
    }));
    positionContextMenu(ev);
  }

  function renderNoteTimelines() {
    // Timelines render inline at the exact line where /timeline was written (inside cmdLayer); keep top bar empty
    const bar = $('noteTimelinesBar');
    if (bar && (bar.childElementCount || bar.textContent)) bar.textContent = '';
    if (global.BN_EDITOR && global.BN_EDITOR.refreshCommandButtons) global.BN_EDITOR.refreshCommandButtons();
  }
  setInterval(() => { if ($('cmdRunLayer') && $('cmdRunLayer').querySelector('.bn-timeline-card')) renderNoteTimelines(); }, 60000);
  function handleInlineChip(chip) {
    if (!chip) return;
    if (chip.type === 'calc') {
      if (!chip.value) return;
      const done = () => showMiniPopup(t('appName'), t('calcCopied', { v: chip.value }), 'info');
      try { navigator.clipboard.writeText(chip.value).then(done, done); } catch (_) { done(); }
    } else if (chip.type === 'weather') {
      fetchWeather(weatherKey(chip.lat, chip.lon), chip.lat, chip.lon);
      global.BN_EDITOR.refreshCommandButtons();
    } else if (chip.type === 'search') {
      runAiSearch(chip.value, chip.lineEnd);
    }
  }

  // ------------------------------------------------------------------------
  // /search: AI summary of a web search (Gemini API + Google Search grounding,
  // with automatic free-tier fallback via live web snippets + Gemini without billing)
  // The key the user enters stays on this device only (never synced, never sent anywhere else).
  // ------------------------------------------------------------------------
  const AI_SEARCH_KEY = 'bn_ai_search_key', AI_SEARCH_MODEL = 'bn_ai_search_model', AI_SEARCH_DEFAULT_MODEL = 'gemini-flash-lite-latest';
  const AI_SEARCH_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3-flash-preview', 'gemini-flash-latest'];
  const aiSearchPending = new Set();
  let aiSearchGroundingBlockedKey = '';
  function aiSearchConfig() {
    let key = '', model = '';
    try { key = global.localStorage.getItem(AI_SEARCH_KEY) || ''; model = global.localStorage.getItem(AI_SEARCH_MODEL) || ''; } catch (_) {}
    return { key: key.trim(), model: (model.trim() || AI_SEARCH_DEFAULT_MODEL).replace(/^models\//, '') };
  }
  function aiCleanSnippet(s) {
    return String(s || '')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  async function aiFetchFreeWebContext(query, isTr, includeWikiLead) {
    const snippets = [], directBullets = [], seenSrc = new Set(), sources = [];
    let lead = '', wikiTopTitle = '';
    const addSource = (name) => {
      const clean = String(name || '').trim();
      if (clean && !seenSrc.has(clean.toLowerCase()) && sources.length < 5) {
        seenSrc.add(clean.toLowerCase());
        sources.push(clean);
      }
    };
    const qEnc = encodeURIComponent(query);
    const wikiHost = (isTr ? 'tr' : 'en') + '.wikipedia.org';
    const newsUrl = 'https://news.google.com/rss/search?q=' + qEnc + (isTr ? '&hl=tr&gl=TR&ceid=TR:tr' : '&hl=en-US&gl=US&ceid=US:en');
    const wikiUrl = 'https://' + wikiHost + '/w/api.php?action=query&list=search&srsearch=' + qEnc + '&utf8=&format=json&srlimit=3';
    const ddgUrl = 'https://api.duckduckgo.com/?q=' + qEnc + '&format=json&no_html=1&skip_disambig=1';
    const safeGet = (url, headers) => global.BN_BRIDGE.httpFetch(url, { method: 'GET', headers: headers || { Accept: '*/*' } }).catch(() => null);
    const [newsRes, wikiRes, ddgRes] = await Promise.all([
      safeGet(newsUrl, { Accept: 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'Mozilla/5.0' }),
      safeGet(wikiUrl, { Accept: 'application/json', 'User-Agent': 'ByteNotes/3.8' }),
      safeGet(ddgUrl, { Accept: 'application/json' })
    ]);
    if (ddgRes && ddgRes.ok && ddgRes.body) {
      try {
        const d = JSON.parse(ddgRes.body);
        if (d.AbstractText) {
          const abs = aiCleanSnippet(d.AbstractText).slice(0, 320);
          snippets.push('- [Summary] ' + abs);
          if (!lead) lead = abs;
          addSource(d.AbstractSource || 'DuckDuckGo');
        }
        if (Array.isArray(d.RelatedTopics)) {
          d.RelatedTopics.slice(0, 2).forEach((rt) => {
            if (rt && rt.Text) {
              const tClean = aiCleanSnippet(rt.Text).slice(0, 220);
              snippets.push('- ' + tClean);
              directBullets.push('- ' + tClean);
            }
          });
        }
      } catch (_) {}
    }
    if (wikiRes && wikiRes.ok && wikiRes.body) {
      try {
        const w = JSON.parse(wikiRes.body);
        const list = (w && w.query && Array.isArray(w.query.search)) ? w.query.search : [];
        if (list.length) addSource('Wikipedia');
        list.slice(0, 3).forEach((item, idx) => {
          const title = aiCleanSnippet(item.title), snip = aiCleanSnippet(item.snippet);
          if (idx === 0 && title) wikiTopTitle = title;
          if (title || snip) {
            snippets.push('- [Wikipedia] ' + title + (snip ? ': ' + snip.slice(0, 220) : ''));
            directBullets.push('- ' + title + (snip ? ': ' + snip.slice(0, 200) : ''));
          }
        });
      } catch (_) {}
    }
    if (includeWikiLead && !lead && wikiTopTitle) {
      const sumRes = await safeGet('https://' + wikiHost + '/api/rest_v1/page/summary/' + encodeURIComponent(wikiTopTitle.replace(/ /g, '_')), { Accept: 'application/json', 'User-Agent': 'ByteNotes/3.8' });
      if (sumRes && sumRes.ok && sumRes.body) {
        try {
          const s = JSON.parse(sumRes.body);
          if (s && s.extract) lead = aiCleanSnippet(s.extract).slice(0, 360);
        } catch (_) {}
      }
    }
    if (newsRes && newsRes.ok && newsRes.body) {
      const itemRe = /<item>([\s\S]*?)<\/item>/gi;
      let m, count = 0;
      while ((m = itemRe.exec(newsRes.body)) && count < 5) {
        const blk = m[1];
        const tM = blk.match(/<title>([\s\S]*?)<\/title>/i);
        const sM = blk.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
        const dM = blk.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
        const title = aiCleanSnippet(tM && tM[1]);
        const src = aiCleanSnippet(sM && sM[1]);
        const dt = aiCleanSnippet(dM && dM[1]).replace(/\s+\d{2}:\d{2}:\d{2}.*$/, '');
        if (title) {
          const line = title + (src && !title.endsWith(src) ? ' (' + src + ')' : '');
          snippets.push('- [News' + (dt ? ' ' + dt : '') + '] ' + line);
          directBullets.push('- ' + line);
          if (src) addSource(src);
          count++;
        }
      }
    }
    return { lead, directBullets, snippets, sources };
  }
  async function aiCallGemini(model, key, prompt, useGrounding) {
    const payload = { contents: [{ role: 'user', parts: [{ text: prompt }] }] };
    if (useGrounding) payload.tools = [{ google_search: {} }];
    const res = await global.BN_BRIDGE.httpFetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(payload)
    });
    let j = null;
    try { j = JSON.parse((res && res.body) || ''); } catch (_) {}
    const status = (res && res.status) || 0;
    const rawMsg = j && j.error && j.error.message;
    const message = rawMsg ? String(rawMsg).split('\n')[0].slice(0, 200) : 'HTTP ' + status;
    return { ok: !!(res && res.ok), status, json: j, message };
  }
  function aiExtractText(j) {
    const cand = j && j.candidates && j.candidates[0];
    return cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts.map((p) => p.text || '').join('') : '';
  }
  function aiIsKeyError(r) {
    return r.status === 401 || /api[\s_-]*key/i.test(r.message || '');
  }
  function openLinkExternal(url) {
    // Only web and mail links leave the app (no javascript:, data:, file: or custom protocols)
    url = String(url || '').trim();
    if (!/^(https?:\/\/|mailto:)/i.test(url)) {
      const hasScheme = /^[a-z][a-z0-9+-]*:/i.test(url) && !/^[^:/\s]+:\d/.test(url);
      if (hasScheme || !/^[^\s/]+[.:][^\s]+/.test(url)) return;
      url = 'https://' + url;
    }
    if (global.BN_BRIDGE.isDesktop) { global.BN_BRIDGE.openExternalUrl(url).catch(() => {}); return; }
    try { window.open(url, '_blank', 'noopener'); } catch (_) {}
  }
  // Gemini answers in Markdown; notes are plain text, so keep only bullets and line breaks
  function aiTextToNote(md) {
    return String(md || '').replace(/\r/g, '').split('\n').map((l) => l
      .replace(/^\s{0,3}#{1,6}\s*/, '')
      .replace(/^(\s*)[*+]\s+/, '$1- ')
      .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
      .replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, '$1$2')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\s*\[(\d+(?:,\s*\d+)*)\]/g, '')
      .replace(/\s+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function aiSearchRequest(query, cfg) {
    const isTr = global.BN_I18N.getLanguage() === 'tr';
    const lang = isTr ? 'Turkish' : 'English';
    // 0) No API key: return direct live web results without AI summary
    if (!cfg || !cfg.key) {
      const web = await aiFetchFreeWebContext(query, isTr, true);
      const parts = [];
      if (web.lead) parts.push(web.lead);
      if (web.directBullets.length) parts.push(web.directBullets.slice(0, 5).join('\n'));
      const text = parts.join('\n\n').trim();
      if (!text) throw new Error(t('searchEmpty'));
      return { text, sources: web.sources, summarized: false };
    }
    // 1) Try native Google Search grounding first (works when billing is enabled on the key)
    if (aiSearchGroundingBlockedKey !== cfg.key) {
      const groundingPrompt = 'Search Google for the query below and write a short "AI Overview" style answer in ' + lang +
        ': a 1-2 sentence direct answer first, then up to 5 short bullet points with the key facts. ' +
        'No preamble, no closing remarks, plain text with "- " bullets, at most 150 words.\n\nQuery: ' + query;
      const gRes = await aiCallGemini(cfg.model, cfg.key, groundingPrompt, true);
      if (gRes.ok) {
        const text = aiExtractText(gRes.json);
        if (!text.trim()) throw new Error(t('searchEmpty'));
        const cand = gRes.json && gRes.json.candidates && gRes.json.candidates[0];
        const gm = (cand && cand.groundingMetadata) || {};
        const seen = new Set(), sources = [];
        (gm.groundingChunks || []).forEach((c) => {
          const title = String((c.web && (c.web.title || c.web.domain)) || '').trim();
          if (title && !seen.has(title.toLowerCase()) && sources.length < 5) { seen.add(title.toLowerCase()); sources.push(title); }
        });
        return { text: aiTextToNote(text), sources, summarized: true };
      }
      if (aiIsKeyError(gRes)) throw new Error(gRes.message);
      if (gRes.status === 429) aiSearchGroundingBlockedKey = cfg.key;
    }
    // 2) Free-tier path: gather free live web snippets (News RSS + Wikipedia + DDG) and summarize with Gemini
    const web = await aiFetchFreeWebContext(query, isTr, false);
    const freePrompt = web.snippets.length
      ? 'Answer the query below in ' + lang + ' in a short "AI Overview" style: a 1-2 sentence direct answer first, then up to 5 short bullet points with the key facts. ' +
        'Use the live web snippets below when relevant (prefer them for recent events/dates) and your own knowledge to fill gaps. ' +
        'No preamble, no closing remarks, plain text with "- " bullets, at most 150 words.\n\nQuery: ' + query + '\n\nLive web snippets:\n' + web.snippets.slice(0, 8).join('\n')
      : 'Answer the query below in ' + lang + ' in a short "AI Overview" style: a 1-2 sentence direct answer first, then up to 5 short bullet points with the key facts. ' +
        'No preamble, no closing remarks, plain text with "- " bullets, at most 150 words.\n\nQuery: ' + query;
    const models = [cfg.model].concat(AI_SEARCH_FALLBACK_MODELS.filter((m) => m !== cfg.model));
    let lastErr = '';
    for (let i = 0; i < models.length; i++) {
      const r = await aiCallGemini(models[i], cfg.key, freePrompt, false);
      if (r.ok) {
        const text = aiExtractText(r.json);
        if (!text.trim()) throw new Error(t('searchEmpty'));
        return { text: aiTextToNote(text), sources: web.sources, summarized: true };
      }
      if (aiIsKeyError(r)) throw new Error(r.message);
      lastErr = r.message;
      if (r.status !== 0 && r.status !== 404 && r.status !== 429 && r.status < 500) break;
    }
    throw new Error(lastErr || t('searchEmpty'));
  }
  async function runAiSearch(query, lineEnd) {
    const q = String(query || '').trim();
    if (!q) return;
    const id = q.toLowerCase();
    if (aiSearchPending.has(id)) return;
    const cfg = aiSearchConfig();
    const noteId = (global.BN_STORAGE.getActiveNote() || {}).id;
    aiSearchPending.add(id); global.BN_EDITOR.refreshCommandButtons();
    try {
      const out = await aiSearchRequest(q, cfg);
      const active = global.BN_STORAGE.getActiveNote();
      if (!active || active.id !== noteId) { showMiniPopup(t('appName'), t('searchNoteChanged'), 'info'); return; }
      const ta = $('noteContentInput');
      const v = ta ? ta.value : '';
      // Find the "/search …" line again (the user may have kept typing): closest match to where it was
      const re = /^[ \t]*\/(?:search|ara)[ \t]+(.+?)[ \t]*$/gim;
      let best = -1, m;
      while ((m = re.exec(v))) {
        if (m[1].trim().toLowerCase() !== id) continue;
        const end = m.index + m[0].length;
        if (best < 0 || Math.abs(end - (lineEnd || 0)) < Math.abs(best - (lineEnd || 0))) best = end;
      }
      if (best < 0) best = v.length;
      const src = out.sources.length ? '\n' + t('searchSources') + ': ' + out.sources.join(' · ') : '';
      const prefix = out.summarized ? '\n✨ ' : '\n🔎 ';
      global.BN_EDITOR.insertTextAt(best, prefix + out.text + src + '\n');
    } catch (err) {
      showMiniPopup(t('searchFailedTitle'), (err && err.message) || String(err), 'error');
    } finally {
      aiSearchPending.delete(id); global.BN_EDITOR.refreshCommandButtons();
    }
  }
  function renderAiSearchSettingsCard() {
    const esc = global.BN_SEARCH.escapeHtml, cfg = aiSearchConfig();
    return `<div class="setting-card"><div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">🔎 ${esc(t('searchSettingsTitle'))}</div><div class="setting-desc">${esc(t('searchSettingsDesc'))}</div></div></div>` +
      `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${esc(t('searchKeyLabel'))}</div><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;"><input id="aiSearchKeyInput" class="bn-input" type="password" autocomplete="off" spellcheck="false" style="min-width:220px;" placeholder="AIza…" value="${esc(cfg.key)}" /><button type="button" class="bn-btn sm" id="btnAiSearchGetKey">${esc(t('searchGetKey'))}</button></div></div>` +
      `<div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">${esc(t('searchModelLabel'))}</div><div class="setting-desc">${esc(t('searchModelDesc'))}</div></div><input id="aiSearchModelInput" class="bn-input" type="text" autocomplete="off" spellcheck="false" style="min-width:220px;" placeholder="${AI_SEARCH_DEFAULT_MODEL}" value="${esc(cfg.model === AI_SEARCH_DEFAULT_MODEL ? '' : cfg.model)}" /></div></div>`;
  }
  function bindAiSearchSettingsCard() {
    const save = (k, v) => { try { if (v) global.localStorage.setItem(k, v); else global.localStorage.removeItem(k); } catch (_) {} };
    if ($('aiSearchKeyInput')) $('aiSearchKeyInput').addEventListener('change', (e) => { aiSearchGroundingBlockedKey = ''; save(AI_SEARCH_KEY, e.target.value.trim()); });
    if ($('aiSearchModelInput')) $('aiSearchModelInput').addEventListener('change', (e) => save(AI_SEARCH_MODEL, e.target.value.trim()));
    if ($('btnAiSearchGetKey')) $('btnAiSearchGetKey').addEventListener('click', () => openLinkExternal('https://aistudio.google.com/apikey'));
  }
  function openWeatherSearch(insert) {
    const esc = global.BN_SEARCH.escapeHtml;
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🌤️ ${esc(t('weatherSearchTitle'))}</h3><button type="button" class="icon-btn" id="btnWxClose">✕</button></div>` +
      `<div class="modal-body"><input id="wxQuery" class="bn-input" type="search" autocomplete="off" spellcheck="false" placeholder="${esc(t('weatherSearchPh'))}" />` +
      `<div id="wxResults" class="wx-results" role="listbox"></div><div class="setting-desc wx-source">${esc(t('weatherSource'))}</div></div></div>`;
    const close = () => closeModal('confirmModal');
    $('btnWxClose').addEventListener('click', close);
    const input = $('wxQuery'), list = $('wxResults');
    let timer = null, seq = 0, items = [], active = 0;
    const labelOf = (r) => {
      const parts = [];
      [r.name, r.admin2, r.admin1, r.country].forEach((p) => { if (p && parts.indexOf(p) < 0) parts.push(p); });
      return parts;
    };
    const pick = (r) => {
      if (!r) return;
      const label = labelOf(r).join(', ').replace(/[@\r\n]/g, ' ');
      close();
      if (typeof insert === 'function') insert('/weather ' + label + ' @' + Number(r.latitude).toFixed(4) + ',' + Number(r.longitude).toFixed(4));
    };
    const render = (msg) => {
      if (msg) { list.innerHTML = `<div class="wx-empty">${esc(msg)}</div>`; return; }
      list.innerHTML = items.map((r, i) => {
        const p = labelOf(r);
        return `<button type="button" class="wx-item${i === active ? ' active' : ''}" data-i="${i}" role="option"><span class="wx-name">${esc(p[0] || '')}</span><span class="wx-sub">${esc(p.slice(1).join(', '))}</span></button>`;
      }).join('');
      list.querySelectorAll('.wx-item').forEach((b) => b.addEventListener('click', () => pick(items[Number(b.dataset.i)])));
    };
    const search = async (q) => {
      const my = ++seq;
      if (q.length < 2) { items = []; render(t('weatherSearchHint')); return; }
      render(t('weatherSearching'));
      try {
        const lang = global.BN_I18N.getLanguage() === 'tr' ? 'tr' : 'en';
        // "Kadıköy, İstanbul" / "Paris, France": search the first part, narrow by the rest (province, country)
        const parts = q.split(',').map((s) => s.trim()).filter(Boolean);
        const name = parts[0] || q, filters = parts.slice(1).map((s) => s.toLocaleLowerCase('tr'));
        const j = await httpJson('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=' + (filters.length ? 30 : 10) + '&language=' + lang + '&format=json');
        if (my !== seq) return;
        items = (j && Array.isArray(j.results)) ? j.results.filter((r) => isFinite(r.latitude) && isFinite(r.longitude)) : [];
        if (filters.length) {
          items = items.filter((r) => {
            const hay = [r.admin1, r.admin2, r.admin3, r.admin4, r.country, r.country_code].filter(Boolean).join(' ').toLocaleLowerCase('tr');
            return filters.every((f) => hay.indexOf(f) >= 0);
          }).slice(0, 10);
        }
        active = 0;
        if (!items.length) render(t('weatherNoResults')); else render();
      } catch (_) { if (my === seq) { items = []; render(t('weatherError')); } }
    };
    input.addEventListener('input', () => { clearTimeout(timer); const q = input.value.trim(); timer = setTimeout(() => search(q), 320); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = (active + 1) % items.length; render(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items.length) pick(items[active]); else { clearTimeout(timer); search(input.value.trim()); } }
    });
    render(t('weatherSearchHint'));
    openModal('confirmModal');
    setTimeout(() => input.focus(), 40);
  }

  // Notes whose reminder is due within the hour: every 30 s a slow, calm red glow in the sidebar
  const NUDGE_WINDOW_MS = 60 * 60000;
  function nudgeUpcomingReminderNotes() {
    if (document.hidden) return;
    const now = Date.now();
    (global.BN_STORAGE.getState().notes || []).forEach((n) => {
      if (!n || n.deleted || !Array.isArray(n.reminders)) return;
      const soon = n.reminders.some((r) => {
        if (r.active === false) return false;
        const d = Date.parse(r.triggerAt);
        return !isNaN(d) && d - now <= NUDGE_WINDOW_MS && d - now > -60000;
      });
      if (!soon) return;
      document.querySelectorAll('#sidebarNotesList [data-note-id="' + String(n.id).replace(/["\\]/g, '') + '"]').forEach((el) => {
        el.classList.remove('rem-nudge'); void el.offsetWidth; el.classList.add('rem-nudge');
        setTimeout(() => el.classList.remove('rem-nudge'), 3200);
      });
    });
  }

  // Scroll position of recently left notes (kept in memory only), restored when coming back in time
  const noteScrollMemory = new Map();
  function loadActiveNoteIntoEditor(animate) {
    const note = global.BN_STORAGE.getActiveNote(), scroll = $('editorScroll');
    if (editorSwitchTimer) { clearTimeout(editorSwitchTimer); editorSwitchTimer = 0; if (scroll) scroll.classList.remove('note-switching'); }
    const prevNoteId = editorShownId;
    const switching = !!(note && prevNoteId !== note.id);
    if (prevNoteId && prevNoteId !== (note && note.id) && scroll) {
      const nowMs = Date.now();
      noteScrollMemory.set(prevNoteId, { top: scroll.scrollTop, at: nowMs });
      if (noteScrollMemory.size > 40) noteScrollMemory.forEach((v, k) => { if (nowMs - v.at > 15 * 60000) noteScrollMemory.delete(k); });
    }
    editorNoteId = note ? note.id : null;
    const restoreScroll = () => {
      if (!switching || !scroll) return;
      const mem = noteScrollMemory.get(note.id);
      const mins = Number(global.BN_STORAGE.getState().settings.scrollMemoryMin) || 5;
      if (!mem || mem.top < 4 || Date.now() - mem.at > mins * 60000) return;
      // One jump in the next frame; a single retry only if late layout (images, cards) cut it short
      requestAnimationFrame(() => {
        scroll.scrollTop = mem.top;
        if (Math.abs(scroll.scrollTop - mem.top) > 2) setTimeout(() => { if (editorNoteId === note.id) scroll.scrollTop = mem.top; }, 150);
      });
    };
    const apply = () => {
      editorShownId = note ? note.id : null;
      markWeatherStale();
      if (lockShownNoteId && (!note || note.id !== lockShownNoteId)) { relockNote(lockShownNoteId); lockShownNoteId = null; }
      const locked = isNoteLocked(note);
      const plain = locked ? NL().getPlain(note) : null;
      if (locked && !plain && NL().hasSession(note.id)) {
        // The stored envelope changed (synced from another device): decrypt it with the session key
        NL().refresh(note).then((ok) => { const cur = global.BN_STORAGE.getActiveNote(); if (ok && cur && cur.id === note.id) loadActiveNoteIntoEditor(false); });
      }
      $('noteTitleInput').value = note ? (note.title || '') : '';
      setLockGate(locked && !plain ? note : null);
      if (locked && plain) {
        lockShownNoteId = note.id;
        const rf = plain.f || (plain.h && global.BN_RICH ? global.BN_RICH.fingerprint(plain.c) : '');
        global.BN_EDITOR.loadValue(plain.c, searchQuery, note, { content: plain.c, richHtml: plain.h, richFor: rf });
      } else {
        global.BN_EDITOR.loadValue(note && !locked ? (note.content || '') : '', locked ? '' : searchQuery, note);
      }
      editorLoaded(note);
      applyCanvasStyle(); updateCanvasChips(); updateCanvasDates(); renderInlineTagBar(); if (locked && plain) renderLockCountdownPill(note.id); renderAttachmentsBar(); renderRemindersBar(); renderNoteTimelines(); renderNoteGrid();
      applyNoteProtectionUi(note);
      if (note && !noteHistoryApplying) {
        // Changes that came from outside the editor (desktop widget, sync, another device) become a step too,
        // so Ctrl+Z never jumps back past them to an older state
        if (noteHistory.has(note.id)) noteHistoryRecord(note.id, true); else noteHistoryBase(note);
        if (switching) updateUndoButtons(false);
      }
      restoreScroll();
    };
    if (animate && !document.body.classList.contains('anim-off')) {
      scroll.classList.add('note-switching');
      editorSwitchTimer = setTimeout(() => { editorSwitchTimer = 0; apply(); scroll.classList.remove('note-switching'); }, 110);
    } else apply();
  }

  // Right-click "Protect from deletion": the trash buttons, menu item and shortcut only explain why nothing happens
  // A note's reminders go to the trash and come back with it: an open calendar shows that at once
  function refreshCalendarView() { if (global.BN_CALENDAR && global.BN_CALENDAR.isVisible()) global.BN_CALENDAR.render(); }
  function trashNoteByUser(note) {
    if (!note) return false;
    if (note.protectDelete) { showMiniPopup(t('appName'), t('noteDeleteProtected'), 'info'); return false; }
    if (!global.BN_STORAGE.moveNoteToTrash(note.id)) return false;
    renderSidebar(); loadActiveNoteIntoEditor(true); refreshCalendarView();
    showMiniPopup(t('appName'), t('noteMovedTrash'), 'info');
    scheduleEditSync();
    return true;
  }

  // Right-click "Protect from editing": title, text, photos and files are read-only (the note can still be
  // pinned, coloured, moved, tagged or deleted)
  let editProtectHintAt = 0;
  const protectedMediaSnap = new Map(); // photo layout of edit-protected notes, put back if moved
  function applyNoteProtectionUi(note) {
    const ro = !!(note && note.protectEdit);
    if (ro) protectedMediaSnap.set(note.id, JSON.stringify(note.media || []));
    document.body.classList.toggle('note-edit-protected', ro);
    document.body.classList.toggle('note-delete-protected', !!(note && note.protectDelete));
    const ta = $('noteContentInput'), ti = $('noteTitleInput'), rich = $('richEditor');
    if (ta) ta.readOnly = ro;
    if (ti) ti.readOnly = ro;
    if (rich) rich.contentEditable = ro ? 'false' : 'true';
    const del = $('btnNoteDelete');
    if (del) del.classList.toggle('chip-disabled', !!(note && note.protectDelete));
    const sty = $('btnNoteStyle');
    if (sty) sty.classList.toggle('chip-disabled', !!(note && styleLockedNote(note)));
  }
  function hintEditProtected(target) {
    const n = target || global.BN_STORAGE.getActiveNote();
    if (!n || !n.protectEdit || Date.now() - editProtectHintAt < 4000) return;
    editProtectHintAt = Date.now();
    showMiniPopup(t('appName'), t('noteEditProtected'), 'info');
  }
  // Every path that changes a note's text, title, table, photos or attachments asks this first:
  // true = the note is protected from editing (a short hint is shown) and nothing may change
  function editBlocked(note) {
    const n = note && note.id ? (global.BN_STORAGE.getNoteById(note.id) || note) : note;
    if (!n || !n.protectEdit) return false;
    editProtectHintAt = 0;
    hintEditProtected(n);
    return true;
  }

  function updateCanvasChips() {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note) {
      if ($('btnNoteFolder')) { $('btnNoteFolder').textContent = ''; $('btnNoteFolder').title = ''; }
      const draft = global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas() ? global.BN_STORAGE.getBlankDraftStyle() : {};
      const pinBtn = $('btnNotePin');
      if (pinBtn) { pinBtn.classList.toggle('active', !!draft.pinned); pinBtn.title = draft.pinned ? t('tooltipUnpin') : t('tooltipPin'); }
      const archBtn = $('btnNoteArchive');
      if (archBtn) { archBtn.classList.remove('active'); archBtn.title = t('tooltipArchive'); }
      return;
    } // empty canvas
    const activeTitle = (note.title && note.title.trim()) || t('untitled');
    $('btnNoteFolder').textContent = activeTitle;
    $('btnNoteFolder').title = groupLabel(global.BN_STORAGE.getGroupById(note.groupId)) + ' — ' + t('folderModalTitle');
    const pinBtn = $('btnNotePin');
    pinBtn.classList.toggle('active', !!note.pinned);
    pinBtn.title = note.pinned ? t('tooltipUnpin') : t('tooltipPin');
    const archBtn = $('btnNoteArchive');
    archBtn.classList.toggle('active', !!note.archived);
    archBtn.title = note.archived ? t('tooltipUnarchive') : t('tooltipArchive');
  }

  // ------------------------------------------------------------------------
  // Inline Origin & Custom Tag Bar with Sync-Service Suggestions (#10)
  // ------------------------------------------------------------------------
  const LOCAL_SERVICE_TAG = 'Local';
  function findServiceTag(tagName) {
    const low = String(tagName || '').toLowerCase();
    return SYNC_SERVICE_TAGS.find((s) => s.tag.toLowerCase() === low) || null;
  }
  function noteServiceTag(note) {
    const tags = (note && Array.isArray(note.tags)) ? note.tags : [];
    for (const tg of tags) { const s = findServiceTag(tg); if (s) return s; }
    return null;
  }
  // Provider badges (#GoogleDrive, #Notion, …) show the provider name right after launch, then settle to a
  // short "Sync" 30 s later; #Local and the shared-note badge always keep their own name.
  const SERVICE_LABEL_SHORTEN_MS = 30000;
  const APP_STARTED_AT = Date.now();
  function serviceTagLabel(svc) {
    if (!svc) return '';
    if (svc.provider === 'local') return svc.tag;
    if (svc.provider === 'shared') return t('sharedTagLabel');
    return (Date.now() - APP_STARTED_AT >= SERVICE_LABEL_SHORTEN_MS) ? t('syncTagLabel') : svc.tag;
  }
  function originBadge(note) {
    const svc = noteServiceTag(note);
    if (svc) {
      const isLocal = svc.provider === 'local';
      const isShared = svc.provider === 'shared';
      const cls = isLocal ? 'local' : (isShared ? 'cloud shared' : 'cloud');
      return { label: serviceTagLabel(svc), title: isShared ? t('sharedTagLabel') : svc.tag, cls, svc };
    }
    // Notes without a service tag (e.g. cloud notes synced in from another device) show where they live;
    // provider names settle to "Sync" / "Senkron" after 30 s here too.
    const origin = global.BN_STORAGE.getOriginLabel(note);
    const isLocalOrigin = origin === 'Local';
    const label = (!isLocalOrigin && origin && Date.now() - APP_STARTED_AT >= SERVICE_LABEL_SHORTEN_MS) ? t('syncTagLabel') : origin;
    return { label, title: origin, cls: isLocalOrigin ? 'local' : origin === 'GoogleDrive' ? 'cloud' : '', svc: null };
  }
  function applyServiceTagBinding(note, tagName) {
    const match = findServiceTag(tagName);
    if (!match) return;
    if (match.provider === 'shared') return;
    if (match.provider === 'local') {
      const wasCloud = !note.isLocalOnly;
      const st = global.BN_STORAGE.getState();
      if (wasCloud && !st.pendingRemoteDeletes.includes(note.id)) st.pendingRemoteDeletes.push(note.id);
      global.BN_STORAGE.updateNote(note.id, { isLocalOnly: true, sourceProvider: '' });
    } else if (match.provider === 'google_drive') {
      global.BN_STORAGE.updateNote(note.id, { isLocalOnly: false, sourceProvider: '' });
    } else {
      global.BN_STORAGE.updateNote(note.id, { isLocalOnly: false, sourceProvider: match.provider });
    }
  }

  function renderInlineTagBar() {
    const bar = $('noteTagBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    if (!note) { bar.innerHTML = ''; return; }
    // One origin pill: when the note carries a sync-service tag (#Local, #GoogleDrive, …) the pill IS that tag
    // and gets the × to remove it; otherwise it just shows where the note lives.
    const badge = originBadge(note);
    const svcTag = badge.svc;
    const svcRaw = svcTag ? (note.tags || []).find((x) => findServiceTag(x) === svcTag) : '';
    const originCls = badge.cls.replace(/\blocal\b/, '').trim();
    const tags = (Array.isArray(note.tags) ? note.tags : []).filter((x) => !findServiceTag(x));
    const esc = global.BN_SEARCH.escapeHtml;

    bar.innerHTML =
      `<span class="note-tag-pill origin-pill ${originCls}" title="${esc(badge.title + (note.share && note.share.error ? ' — ' + note.share.error : ''))}">${esc(badge.label)}` +
        // Desktop: #Local is the fallback and cannot be removed (swap it by adding #GoogleDrive etc.), so no ×
        (svcTag && !(svcTag.provider === 'local' && global.BN_BRIDGE.isDesktop) ? `<button type="button" data-rm-tag="${esc(svcRaw)}" aria-label="${global.BN_SEARCH.escapeHtml(t('a11yRemove'))}">×</button>` : '') + `</span>` +
      (note.fileExt ? `<span class="note-tag-pill origin-pill">${global.BN_SEARCH.escapeHtml(note.fileExt)}</span>` : '') +
      (note.protectEdit ? `<button type="button" class="note-tag-pill protect-pill" id="protectEditPill" title="${esc(t('noteProtectEditOn'))}">🔏 ${esc(t('badgeProtectEdit'))}</button>` : '') +
      (note.protectDelete ? `<button type="button" class="note-tag-pill protect-pill protect-delete-pill" id="protectDeletePill" title="${esc(t('noteProtectDeleteOn'))}">🛡️ ${esc(t('badgeProtectDelete'))}</button>` : '') +
      tags.map((tg) => `<span class="note-tag-pill">#${global.BN_SEARCH.escapeHtml(tg)}<button type="button" data-rm-tag="${global.BN_SEARCH.escapeHtml(tg)}" aria-label="${global.BN_SEARCH.escapeHtml(t('a11yRemove'))}">×</button></span>`).join('') +
      `<span class="note-tag-add-wrap"><input id="inlineTagAddInput" class="note-tag-add-input" type="text" placeholder="${global.BN_SEARCH.escapeHtml(t('tagPlaceholder'))}" autocomplete="off" /><div id="tagSuggestMenu" class="tag-suggest-menu"></div></span>`;

    updateUndoButtons();
    const protPill = bar.querySelector('#protectEditPill');
    if (protPill) protPill.addEventListener('click', () => showMiniPopup(t('appName'), t('noteProtectEditOn'), 'info'));
    const protDelPill = bar.querySelector('#protectDeletePill');
    if (protDelPill) protDelPill.addEventListener('click', () => showMiniPopup(t('appName'), t('noteProtectDeleteOn'), 'info'));
    bar.querySelectorAll('[data-rm-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rm = btn.getAttribute('data-rm-tag');
        const rmService = findServiceTag(rm);
        if (rmService && rmService.provider === 'shared') { confirmDetachShared(note); return; }
        const rest = (note.tags || []).filter((x) => x !== rm);
        // Removing a sync-service tag (GoogleDrive, Notion, …) never leaves the note untagged or deletes it:
        // it falls back to #Local and keeps the note on this device. On desktop #Local itself always stays.
        const needsLocal = !rest.some((x) => findServiceTag(x)) &&
          ((rmService && rmService.provider !== 'local') || (rmService && rmService.provider === 'local' && global.BN_BRIDGE.isDesktop));
        global.BN_STORAGE.updateNote(note.id, { tags: needsLocal ? rest.concat([LOCAL_SERVICE_TAG]) : rest });
        if (needsLocal) applyServiceTagBinding(note, LOCAL_SERVICE_TAG);
        renderInlineTagBar(); renderSidebar(); scheduleEditSync();
      });
    });

    const inp = $('inlineTagAddInput');
    const sug = $('tagSuggestMenu');
    const st = global.BN_STORAGE.getState();

    const commitTag = (rawVal) => {
      const val = String(rawVal || '').replace(/^#/, '').trim();
      if (!val) return;
      const svc = findServiceTag(val);
      if (svc && svc.provider === 'shared') { inp.value = ''; showMiniPopup(t('appName'), t('sharedTagManual'), 'info'); return; }
      if (svc && isSharedNoteObj(note)) { inp.value = ''; confirmDetachShared(note, () => commitTag(val)); return; }
      if (svc) {
        // One sync-service tag per note: #GoogleDrive replaces #Local (and vice versa)
        const others = (note.tags || []).filter((x) => !findServiceTag(x));
        global.BN_STORAGE.updateNote(note.id, { tags: others.concat([svc.tag]) });
      } else if (!(note.tags || []).includes(val)) {
        global.BN_STORAGE.updateNote(note.id, { tags: (note.tags || []).concat([val]) });
      }
      applyServiceTagBinding(note, val);
      renderInlineTagBar(); renderSidebar(); scheduleEditSync();
      setTimeout(() => { const nInp = $('inlineTagAddInput'); if (nInp) nInp.focus(); }, 20);
    };

    const renderSuggestions = () => {
      const q = inp.value.replace(/^#/, '').trim().toLowerCase();
      const items = SYNC_SERVICE_TAGS.filter((s) => s.provider !== 'shared' && (!q || s.tag.toLowerCase().includes(q)));
      if (!items.length) { sug.classList.remove('open'); return; }
      sug.innerHTML = items.map((s) => {
        const conn = s.provider === 'google_drive' ? !!st.google.accessToken : s.provider === 'local' ? true : !!(st.plugins[s.provider] && st.plugins[s.provider].enabled);
        return `<button type="button" class="tag-suggest-item" data-sug-tag="${s.tag}"><span>#${s.tag}</span><span class="tag-suggest-badge">${conn ? '●' : '○'}</span></button>`;
      }).join('');
      sug.querySelectorAll('[data-sug-tag]').forEach((b) => {
        b.addEventListener('mousedown', (ev) => { ev.preventDefault(); commitTag(b.getAttribute('data-sug-tag')); });
      });
      sug.classList.add('open');
    };

    inp.addEventListener('focus', renderSuggestions);
    inp.addEventListener('input', renderSuggestions);
    inp.addEventListener('blur', () => setTimeout(() => sug.classList.remove('open'), 150));
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ',') {
        ev.preventDefault();
        commitTag(inp.value);
      } else if (ev.key === 'Escape') {
        sug.classList.remove('open');
      }
    });
  }

  // ------------------------------------------------------------------------
  // General File Attachments (#29) & Reminders (#35) & Multi-File Drop (#11)
  // ------------------------------------------------------------------------
  function handleAttachmentsAdded(files) {
    let note = global.BN_STORAGE.getActiveNote();
    if (!note) {
      if (!global.BN_STORAGE.isBlankCanvas()) return;
      note = materializeBlankNote({ title: '', content: '' });
    }
    if (editBlocked(note)) return;
    const noteId = note.id;
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const fresh = global.BN_STORAGE.getNoteById(noteId) || note;
        const cur = Array.isArray(fresh.attachments) ? fresh.attachments : [];
        const nextAtts = cur.concat([{
          id: global.BN_STORAGE.uid(),
          name: file.name || 'attachment',
          mimeType: file.type || 'application/octet-stream',
          size: file.size || 0,
          dataUrl: String(reader.result || ''),
          driveFileId: ''
        }]);
        global.BN_STORAGE.updateNote(noteId, { attachments: nextAtts });
        renderAttachmentsBar();
        scheduleEditSync();
      };
      reader.readAsDataURL(file);
    });
  }

  // ---- APK attachment menu: camera (photo / video), gallery, location, contact, document ----
  const CAPTURE_MAX_BYTES = 25 * 1024 * 1024; // camera / gallery files travel inside the note, so very large videos are refused
  function addCapturedFiles(files) {
    const ok = [], big = [];
    (files || []).forEach((f) => { (f && f.size > CAPTURE_MAX_BYTES ? big : ok).push(f); });
    if (big.length) showMiniPopup(t('appName'), t('attachTooLarge', { size: Math.round(big[0].size / 1048576), max: Math.round(CAPTURE_MAX_BYTES / 1048576) }), 'error');
    if (ok.length) handleAttachmentsAdded(ok);
  }
  // "📍 Place: lat, lng" (tapping the line opens Google Maps or another map app)
  function insertLocationLine(lat, lng, label) {
    const la = Number(lat).toFixed(6), ln = Number(lng).toFixed(6);
    const name = String(label || '').replace(/[\r\n:]+/g, ' ').replace(/\s+/g, ' ').trim() || t('locLabel');
    insertCardLineInActiveNote(`📍 ${name}: ${la}, ${ln}\n`);
  }
  // This device's position: the APK asks Android, elsewhere the browser's location service
  async function currentPosition() {
    if (global.BN_BRIDGE.isAndroid && global.BN_BRIDGE.requestLocation) return global.BN_BRIDGE.requestLocation();
    if (!navigator.geolocation) return { ok: false, error: 'unavailable' };
    return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
      (p) => resolve({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => resolve({ ok: false, error: e && e.code === 1 ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }));
  }
  const locErrorText = (r) => t(r && r.error === 'denied' ? 'locDenied' : r && r.error === 'off' ? 'locOff' : 'locFailed');
  async function insertLocationIntoNote() {
    showMiniPopup(t('appName'), t('locFinding'), 'info');
    const r = await currentPosition();
    if (!r || !r.ok || !isFinite(Number(r.lat)) || !isFinite(Number(r.lng))) { showMiniPopup(t('appName'), locErrorText(r), 'error'); return; }
    insertLocationLine(r.lat, r.lng, '');
  }
  function openOptionSheet(title, opts, onPick, extraClass) {
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact bn-attach-menu"><div class="modal-header"><h3 class="modal-title">${esc(title)}</h3><button type="button" class="icon-btn" id="btnOptSheetClose" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}">✕</button></div>` +
      `<div class="modal-body"><div class="bn-attach-grid${extraClass ? ' ' + extraClass : ''}">` +
      opts.map(([k, ico, lbl, desc]) => `<button type="button" class="bn-attach-opt" data-opt="${k}"><span class="bn-attach-ico" aria-hidden="true">${ico}</span><span class="bn-attach-lbl">${esc(t(lbl))}</span>${desc ? `<span class="bn-attach-desc">${esc(t(desc))}</span>` : ''}</button>`).join('') +
      `</div></div></div>`;
    openModal('confirmModal');
    const close = () => closeModal('confirmModal');
    $('btnOptSheetClose').addEventListener('click', close);
    host.querySelectorAll('[data-opt]').forEach((b) => b.addEventListener('click', () => { const k = b.getAttribute('data-opt'); close(); onPick(k); }));
  }
  function openLocationSourceMenu() {
    openOptionSheet('📍 ' + t('attachLocation'), [
      ['current', '📡', 'locCurrent', 'locCurrentDesc'],
      ['map', '🗺️', 'locPickMap', 'locPickMapDesc']
    ], (k) => { if (k === 'current') insertLocationIntoNote(); else openMapPicker(); }, 'two');
  }
  // Tapping a location line: Android opens Google Maps or the installed map app; elsewhere Google Maps in the browser
  function openGeoLocation(lat, lng, label) {
    if (!isFinite(lat) || !isFinite(lng)) return;
    if (global.BN_BRIDGE.isAndroid && global.BN_BRIDGE.openGeo) { global.BN_BRIDGE.openGeo(lat, lng, label || ''); return; }
    openLinkExternal(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`);
  }
  // Phone number in international digits (no +): "+90 555…" / "0090 555…" / "0555…" (Turkey) -> "90555…"
  function phoneDigits(phone) {
    const raw = String(phone || '').trim();
    let d = raw.replace(/[^\d]/g, '');
    if (!d) return '';
    if (raw.startsWith('+')) return d;
    if (d.startsWith('00')) return d.slice(2);
    const trLocale = global.BN_I18N.getLanguage() === 'tr' || /^tr/i.test(navigator.language || '');
    if (d.startsWith('0') && trLocale) return '90' + d.slice(1);
    return d;
  }
  // kind: call | sms | whatsapp | telegram | signal (the messengers only open the chat with this number)
  async function runPhoneAction(kind, phone) {
    const d = phoneDigits(phone);
    if (d.length < 5) return;
    const B = global.BN_BRIDGE;
    if ((B.isAndroid || B.isDesktop) && B.phoneAction) {
      let r = null;
      try { r = await B.phoneAction(kind, d); } catch (_) { r = null; }
      if (!r || r.ok === false) showMiniPopup(t('appName'), t('phoneAppMissing'), 'error');
      return;
    }
    // web: phone links for calls and SMS; the messengers' chat links
    if (kind === 'call' || kind === 'sms') { try { window.location.href = (kind === 'call' ? 'tel:+' : 'sms:+') + d; } catch (_) {} return; }
    const url = kind === 'whatsapp' ? 'https://wa.me/' + d : kind === 'telegram' ? 'https://t.me/+' + d : kind === 'signal' ? 'https://signal.me/#p/+' + d : '';
    if (url) openLinkExternal(url);
  }
  function openPhoneActions(phone, name) {
    const title = '📞 ' + (name ? name + ' · ' : '') + String(phone || '').trim();
    openOptionSheet(title, [
      ['call', '📞', 'phoneCall', ''],
      ['sms', '💬', 'phoneSms', ''],
      ['other', '💭', 'phoneOther', '']
    ], (k) => {
      if (k !== 'other') { runPhoneAction(k, phone); return; }
      // "Other": which messenger opens the chat
      setTimeout(() => openOptionSheet(t('phoneOtherTitle'), [
        ['whatsapp', '🟢', 'phoneWhatsApp', ''],
        ['telegram', '✈️', 'phoneTelegram', ''],
        ['signal', '🔵', 'phoneSignal', '']
      ], (m) => runPhoneAction(m, phone)), 60);
    });
  }
  global.BN_PHONE_ACTIONS = openPhoneActions;
  // ---- Location picker on a map (OpenStreetMap "Humanitarian" tiles; drag, zoom, search, "my location") ----
  function openMapPicker() {
    const esc = global.BN_SEARCH.escapeHtml;
    const tr = global.BN_I18N.getLanguage() === 'tr';
    let lat = tr ? 41.0082 : 48.8566, lng = tr ? 28.9784 : 2.3522, zoom = tr ? 11 : 4, placeName = '';
    try { const s = JSON.parse(global.localStorage.getItem('bn_map_last') || 'null'); if (s && isFinite(s.lat) && isFinite(s.lng)) { lat = s.lat; lng = s.lng; zoom = Math.max(3, Math.min(18, s.z || 13)); } } catch (_) {}
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog bn-map-dialog"><div class="modal-header"><h3 class="modal-title">🗺️ ${esc(t('locPickMap'))}</h3><button type="button" class="icon-btn" id="btnMapClose" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}">✕</button></div>` +
      `<div class="modal-body bn-map-body"><div class="bn-map-search"><input id="mapSearchInput" class="bn-input" type="search" autocomplete="off" placeholder="${esc(t('weatherSearchPh'))}" /><div id="mapSearchList" class="bn-map-results"></div></div>` +
      `<div class="bn-map" id="bnMap"><div class="bn-map-tiles" id="bnMapTiles"></div><div class="bn-map-pin" aria-hidden="true">📍</div>` +
      `<div class="bn-map-ctrls"><button type="button" class="bn-map-btn" data-zoom="1" title="${esc(t('mapZoomIn'))}" aria-label="${esc(t('mapZoomIn'))}">+</button><button type="button" class="bn-map-btn" data-zoom="-1" title="${esc(t('mapZoomOut'))}" aria-label="${esc(t('mapZoomOut'))}">−</button><button type="button" class="bn-map-btn" id="btnMapMyLoc" title="${esc(t('locCurrent'))}" aria-label="${esc(t('locCurrent'))}">◎</button></div>` +
      `<div class="bn-map-attr">© OpenStreetMap · HOT</div></div>` +
      `<div class="bn-map-coords" id="mapCoords"></div></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnMapCancel">${esc(t('cancel'))}</button><button type="button" class="bn-btn primary" id="btnMapUse">${esc(t('locUseThis'))}</button></div></div>`;
    openModal('confirmModal');
    const mapEl = $('bnMap'), layer = $('bnMapTiles'), coordsEl = $('mapCoords');
    const TS = 256, tiles = new Map();
   const ws = (z) => TS * Math.pow(2, z);
    const project = (la, ln, z) => { const s = Math.sin(Math.max(-85.05, Math.min(85.05, la)) * Math.PI / 180); return { x: (ln + 180) / 360 * ws(z), y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * ws(z) }; };
    const unproject = (x, y, z) => { const n = Math.PI - 2 * Math.PI * y / ws(z); return { lat: 180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng: x / ws(z) * 360 - 180 }; };
    const norm = () => { lat = Math.max(-85, Math.min(85, lat)); lng = ((lng + 180) % 360 + 360) % 360 - 180; };
    let raf = 0;
    const draw = () => {
      raf = 0;
      if (!mapEl.isConnected) return;
      const w = mapEl.clientWidth, h = mapEl.clientHeight, n = Math.pow(2, zoom);
      const c = project(lat, lng, zoom), x0 = c.x - w / 2, y0 = c.y - h / 2;
      const want = new Set();
      for (let ty = Math.max(0, Math.floor(y0 / TS)); ty <= Math.min(n - 1, Math.floor((y0 + h) / TS)); ty++) {
        for (let tx = Math.floor(x0 / TS); tx <= Math.floor((x0 + w) / TS); tx++) {
          const wx = ((tx % n) + n) % n, key = zoom + '/' + tx + '/' + ty;
          want.add(key);
          let img = tiles.get(key);
          if (!img) {
            img = new Image(); img.className = 'bn-map-tile'; img.alt = ''; img.draggable = false; img.decoding = 'async';
            // OpenStreetMap "Humanitarian" style (natural colours; works inside the APK, where the standard OSM servers
            // block apps); Esri's street map when a tile cannot be loaded
            img.src = `https://${'abc'[(wx + ty) % 3]}.tile.openstreetmap.fr/hot/${zoom}/${wx}/${ty}.png`;
            img.onerror = () => { if (!img.dataset.fb) { img.dataset.fb = '1'; img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zoom}/${ty}/${wx}`; } };
            tiles.set(key, img); layer.appendChild(img);
          }
          img.style.transform = `translate(${Math.round(tx * TS - x0)}px, ${Math.round(ty * TS - y0)}px)`;
        }
      }
      tiles.forEach((img, k) => { if (!want.has(k)) { img.remove(); tiles.delete(k); } });
      coordsEl.textContent = `${lat.toFixed(6)}, ${lng.toFixed(6)}` + (placeName ? ' · ' + placeName : '');
    };
    const render = () => { if (!raf) raf = requestAnimationFrame(draw); };
    const zoomBy = (d) => { const z = Math.max(2, Math.min(19, zoom + d)); if (z !== zoom) { zoom = z; render(); } };
    // drag to move; two fingers pinch to zoom
    const pts = new Map(); let pinch0 = 0;
    mapEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.bn-map-btn')) return;
      try { mapEl.setPointerCapture(e.pointerId); } catch (_) {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    mapEl.addEventListener('pointermove', (e) => {
      const prev = pts.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      pts.set(e.pointerId, cur);
      if (pts.size >= 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0 && d / pinch0 > 1.45) { zoomBy(1); pinch0 = d; } else if (pinch0 && d / pinch0 < 0.69) { zoomBy(-1); pinch0 = d; }
        return;
      }
      const c = project(lat, lng, zoom);
      const ll = unproject(c.x - (cur.x - prev.x), c.y - (cur.y - prev.y), zoom);
      lat = ll.lat; lng = ll.lng; norm(); placeName = ''; render();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; };
    mapEl.addEventListener('pointerup', up); mapEl.addEventListener('pointercancel', up);
    let wheelAt = 0;
    mapEl.addEventListener('wheel', (e) => { e.preventDefault(); if (Date.now() - wheelAt < 140) return; wheelAt = Date.now(); zoomBy(e.deltaY < 0 ? 1 : -1); }, { passive: false });
    mapEl.addEventListener('dblclick', (e) => { e.preventDefault(); zoomBy(1); });
    host.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => zoomBy(Number(b.getAttribute('data-zoom')))));
    $('btnMapMyLoc').addEventListener('click', async () => {
      showMiniPopup(t('appName'), t('locFinding'), 'info');
      const r = await currentPosition();
      if (!r || !r.ok || !isFinite(Number(r.lat))) { showMiniPopup(t('appName'), locErrorText(r), 'error'); return; }
      lat = Number(r.lat); lng = Number(r.lng); zoom = Math.max(zoom, 16); placeName = ''; render();
    });
    // place search (same service as the weather search)
    const input = $('mapSearchInput'), list = $('mapSearchList');
    let seq = 0, timer = 0;
    const search = async (q) => {
      const my = ++seq;
      if (q.length < 2) { list.innerHTML = ''; return; }
      try {
        // OpenStreetMap search (Photon), places near the map's centre first; the weather search's service as a fallback
        let items = [];
        try {
          const j = await httpJson('https://photon.komoot.io/api/?q=' + encodeURIComponent(q) + '&limit=8&lat=' + lat.toFixed(4) + '&lon=' + lng.toFixed(4));
          items = (j && Array.isArray(j.features) ? j.features : []).map((f) => {
            const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
            return { name: p.name || p.street || '', sub: [p.district, p.city, p.state, p.country].filter((x, k, a) => x && a.indexOf(x) === k && x !== p.name).join(', '), lat: Number(c[1]), lng: Number(c[0]) };
          }).filter((r) => r.name && isFinite(r.lat) && isFinite(r.lng))
            .filter((r, k, a) => a.findIndex((x) => x.name === r.name && x.sub === r.sub) === k); // one row per place name
        } catch (_) { items = []; }
        if (!items.length) {
          const j = await httpJson('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q.split(',')[0].trim()) + '&count=8&language=' + (tr ? 'tr' : 'en') + '&format=json');
          items = ((j && Array.isArray(j.results)) ? j.results : []).map((r) => ({ name: r.name || '', sub: [r.admin1, r.country].filter(Boolean).join(', '), lat: Number(r.latitude), lng: Number(r.longitude), pop: Number(r.population) || 0 }))
            .filter((r) => isFinite(r.lat) && isFinite(r.lng)).sort((a, b) => b.pop - a.pop);
        }
        if (my !== seq) return;
        list.innerHTML = items.length ? items.map((r, i) => `<button type="button" class="bn-map-result" data-i="${i}"><b>${esc(r.name)}</b> <span>${esc(r.sub)}</span></button>`).join('') : `<div class="bn-map-empty">${esc(t('weatherNoResults'))}</div>`;
        list.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
          const r = items[Number(b.getAttribute('data-i'))];
          lat = r.lat; lng = r.lng; zoom = 14; placeName = r.name;
          list.innerHTML = ''; input.value = placeName; render();
        }));
      } catch (_) { if (my === seq) list.innerHTML = `<div class="bn-map-empty">${esc(t('weatherError'))}</div>`; }
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => search(input.value.trim()), 350); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); search(input.value.trim()); } });
    const close = () => closeModal('confirmModal');
    $('btnMapClose').addEventListener('click', close);
    $('btnMapCancel').addEventListener('click', close);
    $('btnMapUse').addEventListener('click', () => {
      try { global.localStorage.setItem('bn_map_last', JSON.stringify({ lat, lng, z: zoom })); } catch (_) {}
      const la = lat, ln = lng, name = placeName;
      close();
      insertLocationLine(la, ln, name);
    });
    requestAnimationFrame(draw);
    global.addEventListener('resize', render);
  }
  async function insertContactIntoNote() {
    const r = await global.BN_BRIDGE.pickContact();
    if (!r || !r.ok) { if (r && r.error && r.error !== 'cancelled') showMiniPopup(t('appName'), t('contactFailed'), 'error'); return; }
    const name = String(r.name || '').replace(/[\r\n]+/g, ' ').trim();
    const phone = String(r.phone || '').replace(/[\r\n]+/g, ' ').trim();
    if (!name && !phone) { showMiniPopup(t('appName'), t('contactFailed'), 'error'); return; }
    insertCardLineInActiveNote(`👤 ${[name, phone].filter(Boolean).join(' · ')}\n`);
  }
  // Attachment menu > Voice recording: the same recorder as /voicenote, kept as an audio attachment instead of a card
  function recordVoiceAttachment() {
    openVoiceNoteModal((line) => {
      const m = /"id":"([^"]+)"/.exec(String(line || ''));
      const note = global.BN_STORAGE.getActiveNote();
      if (!m || !note || !Array.isArray(note.attachments)) return;
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}`;
      const next = note.attachments.map((a) => {
        if (!a || a.id !== m[1]) return a;
        const c = Object.assign({}, a, { name: `${t('attachVoiceName')} ${stamp}.wav` });
        delete c.inline;
        return c;
      });
      global.BN_STORAGE.updateNote(note.id, { attachments: next });
      renderAttachmentsBar();
      scheduleEditSync();
    });
  }
  function openAttachSourceMenu() {
    const note = global.BN_STORAGE.getActiveNote();
    if (note && editBlocked(note)) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const opts = [
      ['camera', '📷', 'attachCamera', 'attachCameraDesc'],
      ['gallery', '🖼️', 'attachGallery', 'attachGalleryDesc'],
      ['location', '📍', 'attachLocation', 'attachLocationDesc'],
      ['contact', '👤', 'attachContact', 'attachContactDesc'],
      ['voice', '🎙️', 'attachVoice', 'attachVoiceDesc'],
      ['document', '📄', 'attachDocument', 'attachDocumentDesc']
    ];
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact bn-attach-menu"><div class="modal-header"><h3 class="modal-title">📎 ${esc(t('attachMenuTitle'))}</h3><button type="button" class="icon-btn" id="btnAttachMenuClose" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}">✕</button></div>` +
      `<div class="modal-body"><div class="bn-attach-grid">` +
      opts.map(([k, ico, lbl, desc]) => `<button type="button" class="bn-attach-opt" data-attach-src="${k}"><span class="bn-attach-ico" aria-hidden="true">${ico}</span><span class="bn-attach-lbl">${esc(t(lbl))}</span><span class="bn-attach-desc">${esc(t(desc))}</span></button>`).join('') +
      `</div></div></div>`;
    openModal('confirmModal');
    const close = () => closeModal('confirmModal');
    $('btnAttachMenuClose').addEventListener('click', close);
    host.querySelectorAll('[data-attach-src]').forEach((b) => b.addEventListener('click', () => {
      const src = b.getAttribute('data-attach-src');
      close();
      if (src === 'camera') $('attachCameraInput').click();
      else if (src === 'gallery') $('attachGalleryInput').click();
      else if (src === 'document') $('attachmentFileInput').click();
      else if (src === 'location') openLocationSourceMenu();
      else if (src === 'contact') insertContactIntoNote();
      else if (src === 'voice') recordVoiceAttachment();
    }));
  }

  function renderAttachmentsBar() {
    const bar = $('noteAttachmentsBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    const atts = (note && Array.isArray(note.attachments)) ? note.attachments.filter((a) => a && !a.inline && !/^_(vn|dr)_/.test(String(a.name || ''))) : [];
    if (!atts.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.style.display = 'flex';
    const esc = global.BN_SEARCH.escapeHtml;
    bar.innerHTML = atts.map((a) =>
      `<span class="att-chip">📎 <span>${esc(a.name)}</span>` +
      `<button type="button" data-att-dl="${esc(a.id)}" title="${t('attachDownload')}">⬇</button>` +
      `<button type="button" class="del" data-att-rm="${esc(a.id)}" title="${t('attachRemove')}">×</button></span>`
    ).join('');
    bar.querySelectorAll('[data-att-dl]').forEach((b) => {
      b.addEventListener('click', () => {
        const att = atts.find((x) => x.id === b.getAttribute('data-att-dl'));
        if (!att || !att.dataUrl) return;
        const a = document.createElement('a'); a.href = att.dataUrl; a.download = att.name || 'file';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      });
    });
    bar.querySelectorAll('[data-att-rm]').forEach((b) => {
      b.addEventListener('click', () => {
        const rid = b.getAttribute('data-att-rm');
        if (editBlocked(note)) return;
        global.BN_STORAGE.updateNote(note.id, { attachments: note.attachments.filter((x) => x.id !== rid) });
        renderAttachmentsBar(); scheduleEditSync();
      });
    });
  }

  function renderRemindersBar() {
    const bar = $('noteRemindersBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    const rems = (note && Array.isArray(note.reminders)) ? note.reminders.filter((r) => r.active !== false) : [];
    // Reminders set on this note from its right-click menu live in the calendar (all repeat options)
    const calRems = (note && global.BN_CALENDAR) ? global.BN_STORAGE.getCalendarItems().filter((x) => x.noteId === note.id && x.active !== false) : [];
    if (!rems.length && !calRems.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.style.display = 'flex';
    const esc = global.BN_SEARCH.escapeHtml;
    const lang = global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US';
    const fmtWhen = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? String(iso || '') : new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d); };
    bar.innerHTML = calRems.map((c) =>
      `<span class="rem-chip cal-linked" data-cal-open="${esc(c.id)}" title="${esc(t('calEditReminder'))}">${c.alarm ? '⏰' : CAL_REM_SVG}<span>${esc(fmtWhen(c.next))} · ${esc(global.BN_CALENDAR.repeatLabel(c))}${c.title ? ' · ' + esc(c.title) : ''}</span><button type="button" class="del" data-cal-rm="${esc(c.id)}" title="${esc(t('ctxDelete'))}">×</button></span>`
    ).join('') + rems.map((r) => {
      const dt = new Date(r.triggerAt);
      const label = isNaN(dt.getTime()) ? r.triggerAt : dt.toLocaleString();
      return `<span class="rem-chip">${r.alarm ? '⏰' : '🔔'} <span>${esc(label)} (${esc(r.repeat || 'once')})${r.message ? ' · ' + esc(r.message) : ''}</span><button type="button" class="del" data-rem-rm="${esc(r.id)}">×</button></span>`;
    }).join('');
    bar.querySelectorAll('[data-cal-open]').forEach((chip) => chip.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-cal-rm]')) return;
      const it = global.BN_STORAGE.getCalendarItems().find((x) => x.id === chip.getAttribute('data-cal-open'));
      if (it) global.BN_CALENDAR.openEditor(it);
    }));
    bar.querySelectorAll('[data-cal-rm]').forEach((b) => b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const id = b.getAttribute('data-cal-rm');
      openConfirmDialog({ title: t('calDeleteTitle'), body: t('calDeleteConfirm'), buttons: [{ label: t('cancel') }, { label: t('ctxDelete'), variant: 'danger', onClick: () => {
        global.BN_STORAGE.deleteCalendarItem(id); renderRemindersBar(); renderSidebar(); scheduleEditSync(); syncAndroidReminders();
        if (global.BN_CALENDAR.isVisible()) global.BN_CALENDAR.render();
      } }] });
    }));
    bar.querySelectorAll('[data-rem-rm]').forEach((b) => {
      b.addEventListener('click', () => {
        if (editBlocked(note)) return;
        const rid = b.getAttribute('data-rem-rm');
        global.BN_STORAGE.updateNote(note.id, { reminders: (note.reminders || []).filter((x) => x.id !== rid) });
        renderRemindersBar(); renderSidebar(); scheduleEditSync(); syncAndroidReminders();
      });
    });
  }

  // Reminder on a note: the full calendar reminder editor (every repeat option), linked to the note
  function openReminderModal(noteId) {
    let note = (typeof noteId === 'string' && noteId) ? global.BN_STORAGE.getNoteById(noteId) : global.BN_STORAGE.getActiveNote();
    if (!note && !noteId && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas()) note = materializeBlankNote({ title: '', content: '' });
    if (!note) return;
    if (global.BN_CALENDAR) { global.BN_CALENDAR.openEditor(null, null, { noteId: note.id, title: note.title || '' }); return; }
    openLegacyReminderModal(note);
  }

  function openLegacyReminderModal(note) {
    const defDt = new Date(Date.now() + 5 * 60000);
    const localIso = new Date(defDt.getTime() - defDt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🔔 ${t('remindTitle')}</h3><button type="button" class="icon-btn" id="btnCloseRem">✕</button></div>` +
      `<div class="modal-body">` +
      `<label class="setting-label">${t('remindDateTime')}</label><input id="remDateTimeInput" class="bn-input" type="datetime-local" value="${localIso}" />` +
      `<label class="setting-label">${t('remindRepeat')}</label><select id="remRepeatSelect" class="bn-select"><option value="once">${t('remindOnce')}</option><option value="daily">${t('remindDaily')}</option><option value="weekly">${t('remindWeekly')}</option><option value="monthly">${t('remindMonthly')}</option></select>` +
      `<label class="setting-label">${t('remindMessage')}</label><input id="remMsgInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(note.title || '')}" />` +
      `<label class="bn-check-row" style="margin-top:10px;"><input type="checkbox" id="remAlarmChk" /> <span>⏰ ${global.BN_SEARCH.escapeHtml(t('remindAlarm'))}</span></label>` +
      `</div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRem">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRem">${t('remindSetBtn')}</button></div></div>`;
    $('btnCloseRem').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelRem').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveRem').addEventListener('click', () => {
      const val = $('remDateTimeInput').value;
      const dt = new Date(val);
      if (isNaN(dt.getTime())) return;
      // New array (not push): updateNote compares against the stored value and skips "unchanged" patches
      const nextReminders = (Array.isArray(note.reminders) ? note.reminders : []).concat([{
        id: global.BN_STORAGE.uid(),
        triggerAt: dt.toISOString(),
        repeat: $('remRepeatSelect').value || 'once',
        message: $('remMsgInput').value.trim() || note.title || t('appName'),
        active: true,
        alarm: !!$('remAlarmChk').checked
      }]);
      global.BN_STORAGE.updateNote(note.id, { reminders: nextReminders });
      global.BN_STORAGE.persist(true);
      if (global.BN_BRIDGE && typeof global.BN_BRIDGE.requestNotificationPermission === 'function') {
        try { global.BN_BRIDGE.requestNotificationPermission(); } catch (_) {}
      } else if (typeof global.Notification === 'function' && global.Notification.permission === 'default') {
        try { global.Notification.requestPermission(); } catch (_) {}
      }
      syncAndroidReminders();
      closeModal('confirmModal'); renderRemindersBar(); renderSidebar();
      showMiniPopup(t('appName'), t('remindSavedToast'), 'info');
    });
    openModal('confirmModal');
  }

  function simpleHash32(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function collectAndroidReminders() {
    const out = [];
    const state = global.BN_STORAGE.getState();
    const now = Date.now();
    const DAY_MS = 86400000;

    // 1. Calendar reminders (includes note-linked reminders)
    try {
      const calItems = global.BN_STORAGE.getCalendarItems();
      calItems.forEach((it) => {
        if (!it || it.active === false) return;
        const at = Date.parse(it.next);
        if (isNaN(at)) return;
        const repeat = it.repeat || 'once';
        if (at <= now && repeat === 'once') return;
        out.push({
          id: it.id,
          kind: 'cal',
          key: 'cal:' + it.id + ':' + at,
          triggerAt: at,
          title: '📅 ' + (it.title || t('calendarSection')),
          body: it.msg || (global.BN_CALENDAR ? global.BN_CALENDAR.describe(it, at) : ''),
          alarm: !!it.alarm,
          noteId: it.noteId || '',
          repeat,
          every: it.every || 1,
          u: Date.parse(it.u || '') || 0,
          start: Date.parse(it.start || '') || 0,
          skipShort: it.skipShort ? true : undefined,
          days: Array.isArray(it.days) ? it.days : undefined,
          until: it.until || undefined
        });
      });
    } catch (_) {}

    // 2. Legacy note reminders & 3. Timeline milestones
    (state.notes || []).forEach((note) => {
      if (!note || note.deleted) return;
      if (Array.isArray(note.reminders)) {
        note.reminders.forEach((rem) => {
          if (!rem || rem.active === false) return;
          const due = Date.parse(rem.triggerAt);
          if (isNaN(due)) return;
          const repeat = rem.repeat || 'once';
          if (due <= now && repeat === 'once') return;
          const nid = 'nrem_' + note.id + '_' + rem.id;
          out.push({
            id: nid,
            kind: 'note',
            key: 'note:' + nid + ':' + due,
            triggerAt: due,
            title: '🔔 ' + (note.title || t('appName')),
            body: rem.message || plainTextOf(note).slice(0, 120),
            alarm: !!rem.alarm,
            noteId: note.id,
            repeat,
            every: 1
          });
        });
      }
      const text = plainTextOf(note);
      if (text && /\/(?:timeline|zaman[cç]izelgesi)\b/i.test(text)) {
        const groups = parseTimelines(text);
        const notified = (note.timelineNotified && typeof note.timelineNotified === 'object') ? note.timelineNotified : {};
        groups.forEach((g) => {
          g.items.forEach((it) => {
            const sMs = it.start.getTime();
            const eMs = it.end.getTime();
            const span = Math.max(DAY_MS, eMs - sMs);
            const tlKey = `${it.label}|${it.startStr}|${it.endStr}`;
            const prev = Number(notified[tlKey] || 0);
            [25, 50, 75, 100].forEach((q) => {
              if (q <= prev) return;
              const at = Math.round(sMs + (span * q) / 100);
              if (at <= now) return;
              const id = 'tl_' + simpleHash32(note.id + '|' + tlKey + '|' + q);
              out.push({
                id,
                kind: 'timeline',
                key: 'tl:' + note.id + ':' + tlKey + ':' + q,
                triggerAt: at,
                title: '📊 ' + (note.title || t('appName')),
                body: t('tlMilestone' + q, { label: it.label }),
                alarm: false,
                noteId: note.id,
                repeat: 'once',
                every: 1
              });
            });
          });
        });
      }
    });
    return out;
  }

  function syncAndroidBackgroundConfig() {
    if (!global.BN_BRIDGE || !global.BN_BRIDGE.isAndroid || typeof global.BN_BRIDGE.configureAndroidBackgroundSync !== 'function') return;
    try {
      const st = global.BN_STORAGE.getState();
      const s = st && st.settings ? st.settings : {};
      const g = st && st.google ? st.google : {};
      const rawH = s.androidBgSyncHours;
      const hours = (rawH === undefined || rawH === null) ? 1 : Number(rawH);
      const validHours = [0, 1, 3, 6, 9, 12, 24].includes(hours) ? hours : 1;
      const enabled = st.mode === 'sync' && !!g.spreadsheetId && validHours > 0;
      global.BN_BRIDGE.configureAndroidBackgroundSync({
        enabled,
        intervalHours: validHours,
        spreadsheetId: g.spreadsheetId || '',
        lang: (global.BN_I18N && typeof global.BN_I18N.getLanguage === 'function') ? global.BN_I18N.getLanguage() : 'en'
      });
    } catch (_) {}
  }

  let androidRemSyncTimer = null;
  function syncAndroidReminders(force) {
    if (!global.BN_BRIDGE || !global.BN_BRIDGE.isAndroid || typeof global.BN_BRIDGE.syncAndroidReminders !== 'function') return;
    if (androidRemSyncTimer) { clearTimeout(androidRemSyncTimer); androidRemSyncTimer = null; }
    try {
      // before the phone's alarms are replaced: a date that rang elsewhere meanwhile is shown, not lost with its alarm
      if (global.BN_CALENDAR) global.BN_CALENDAR.checkRangElsewhere();
      global.BN_BRIDGE.syncAndroidReminders(collectAndroidReminders(), force === true);
      syncAndroidBackgroundConfig();
    } catch (_) {}
  }

  function scheduleSyncAndroidReminders(immediate) {
    if (!global.BN_BRIDGE || !global.BN_BRIDGE.isAndroid) return;
    if (androidRemSyncTimer) { clearTimeout(androidRemSyncTimer); androidRemSyncTimer = null; }
    if (immediate) { syncAndroidReminders(); return; }
    androidRemSyncTimer = setTimeout(syncAndroidReminders, 350);
  }
  global.BN_SYNC_ANDROID_REMINDERS = syncAndroidReminders;
  global.BN_SCHEDULE_SYNC_ANDROID_REMINDERS = scheduleSyncAndroidReminders;

  function checkTimelineMilestones() {
    const state = global.BN_STORAGE.getState();
    const nowMs = Date.now();
    const DAY_MS = 86400000;
    const firedMap = (global.BN_BRIDGE && typeof global.BN_BRIDGE.getFiredAndroidReminders === 'function')
      ? global.BN_BRIDGE.getFiredAndroidReminders() : {};
    let changed = false;
    (state.notes || []).forEach((note) => {
      if (note.deleted) return;
      const text = plainTextOf(note);
      if (!text || !/\/(?:timeline|zaman[cç]izelgesi)\b/i.test(text)) return;
      const groups = parseTimelines(text);
      if (!groups.length) return;
      if (!note.timelineNotified || typeof note.timelineNotified !== 'object') note.timelineNotified = {};
      groups.forEach((g) => {
        g.items.forEach((it) => {
          const sMs = it.start.getTime();
          const eMs = it.end.getTime();
          const span = Math.max(DAY_MS, eMs - sMs);
          const pct = ((nowMs - sMs) / span) * 100;
          const q = pct >= 100 ? 100 : pct >= 75 ? 75 : pct >= 50 ? 50 : pct >= 25 ? 25 : 0;
          if (!q) return;
          const key = `${it.label}|${it.startStr}|${it.endStr}`;
          const prev = Number(note.timelineNotified[key] || 0);
          if (q > prev) {
            note.timelineNotified[key] = q;
            changed = true;
            const title = '📊 ' + (note.title || t('appName'));
            const msg = t('tlMilestone' + q, { label: it.label });
            const firedAt = Number(firedMap['tl:' + note.id + ':' + key + ':' + q] || 0);
            if (!firedAt) {
              global.BN_BRIDGE.showNotification(title, msg, { noteId: note.id, at: nowMs });
              showMiniPopup(title, msg, 'info');
            } else if (nowMs - firedAt < 30000) {
              showMiniPopup(title, msg, 'info');
            }
          }
        });
      });
    });
    if (changed) global.BN_STORAGE.persist(true);
    return changed;
  }
  global.BN_CHECK_TIMELINE_MILESTONES = checkTimelineMilestones;

  function runNoteReminderCheck() {
    const state = global.BN_STORAGE.getState();
    const now = Date.now();
    const firedMap = (global.BN_BRIDGE && typeof global.BN_BRIDGE.getFiredAndroidReminders === 'function')
      ? global.BN_BRIDGE.getFiredAndroidReminders() : {};
    let changed = false;
    (state.notes || []).forEach((note) => {
      if (note.deleted || !Array.isArray(note.reminders)) return;
      note.reminders.forEach((rem) => {
        if (rem.active === false) return;
        const due = Date.parse(rem.triggerAt);
        if (!isNaN(due) && now >= due) {
          const title = '🔔 ' + (note.title || t('appName'));
          const msg = rem.message || plainTextOf(note).slice(0, 120);
          const nid = 'nrem_' + note.id + '_' + rem.id;
          const firedAt = Number(firedMap['note:' + nid + ':' + due] || 0);
          if (!firedAt) {
            global.BN_BRIDGE.showNotification(title, msg, { noteId: note.id, at: due });
            showMiniPopup(title, msg, 'info');
            if (rem.alarm) startAlarm(title, msg);
          } else if (now - firedAt < 30000) {
            showMiniPopup(title, msg, 'info');
            if (rem.alarm) startAlarm(title, msg);
          }
          const next = new Date(due);
          if (rem.repeat === 'daily' || rem.repeat === 'weekly' || rem.repeat === 'monthly') {
            const anchorDay = next.getDate();
            let guard = 0;
            while (next.getTime() <= now && guard++ < 5000) {
              if (rem.repeat === 'daily') next.setDate(next.getDate() + 1);
              else if (rem.repeat === 'weekly') next.setDate(next.getDate() + 7);
              else if (rem.repeat === 'monthly') {
                const targetMonth = next.getMonth() + 1;
                next.setDate(1);
                next.setMonth(targetMonth);
                const maxDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
                next.setDate(Math.min(anchorDay, maxDay));
              }
            }
            rem.triggerAt = next.toISOString();
          } else { rem.active = false; }
          note.updatedAt = global.BN_STORAGE.laterThan(note.updatedAt);
          changed = true;
        }
      });
    });
    if (changed) { global.BN_STORAGE.persist(true); renderRemindersBar(); if (isCardsView()) renderSidebar(); scheduleEditSync(); syncAndroidReminders(); }
    checkTimelineMilestones();
  }

  // A tapped reminder notification: its note (or its day in the calendar) with the whole reminder on top
  async function openReminderNotice(p) {
    const st = global.BN_STORAGE, id = String((p && p.id) || ''), at = Number(p && p.at) || 0;
    if (id && at && st.markReminders([{ id, at, state: 'done' }])) scheduleEditSync();
    const it = id ? st.getCalendarItems().find((x) => x.id === id) : null;
    const noteId = (it && it.noteId) || String((p && p.noteId) || '');
    const note = noteId ? st.getNoteById(noteId) : null;
    // never over an open window (it could hold unsaved input)
    if (document.querySelector('.modal-backdrop.open')) { if (it) showMiniPopup('📅 ' + (it.title || t('calendarSection')), global.BN_CALENDAR.describe(it, at || Date.parse(it.next)), 'info'); return; }
    stopAlarm();
    const when = at || (it ? Date.parse(it.firedU || it.next) : 0);
    if (note && !note.deleted) await handleSelectNote(noteId);
    else if (it) openCalendarView(global.BN_CALENDAR.dayKey(new Date(when)));
    if (!it) {
      // It came with the phone's background sync and the app has not synced yet: what the notification said
      if (p && p.title) openConfirmDialog({ title: String(p.title), body: String(p.body || ''), buttons: [{ label: t('close'), variant: 'primary', onClick: () => {} }] });
      return;
    }
    const lang = global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US';
    const date = new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(when));
    openConfirmDialog({
      title: '📅 ' + (it.title || t('calendarSection')),
      body: date + ' · ' + global.BN_CALENDAR.repeatLabel(it) + (it.msg ? '\n\n' + it.msg : ''),
      buttons: [{ label: t('calEditReminder'), onClick: () => global.BN_CALENDAR.openEditor(it) }, { label: t('close'), variant: 'primary', onClick: () => {} }]
    });
    const txt = document.querySelector('#confirmModal .modal-body p');
    if (txt) { txt.style.whiteSpace = 'pre-line'; txt.style.overflowWrap = 'anywhere'; }
  }

  function startReminderScheduler() {
    global.BN_BRIDGE.onHostEvent('openReminder', (p) => { openReminderNotice(p).catch(() => {}); });
    setInterval(runNoteReminderCheck, 15000);
    setTimeout(() => { checkTimelineMilestones(); syncAndroidReminders(); }, 3000);
    setInterval(nudgeUpcomingReminderNotes, 30000);
    setTimeout(nudgeUpcomingReminderNotes, 2500);
    if (global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
          syncAndroidReminders();
        } else {
          if (global.BN_CALENDAR && typeof global.BN_CALENDAR.tick === 'function') global.BN_CALENDAR.tick();
          runNoteReminderCheck();
          syncAndroidReminders(true); // the background sync may have changed the phone's alarms meanwhile
        }
      });
      global.addEventListener('pagehide', syncAndroidReminders);
    }
  }

  // fileInfos: [{ file: File, path: string }] (path is set on Desktop)
  async function handleTwoFilesDropped(fileInfos) {
    const [a, b] = fileInfos;
    const t1 = await global.BN_COMPARE.decodeFileSmartText(a.file);
    const t2 = await global.BN_COMPARE.decodeFileSmartText(b.file);
    openConfirmDialog({
      title: t('cmpDropTwoTitle'),
      body: t('cmpDropTwoBody'),
      buttons: [
        { label: t('cancel') },
        {
          label: t('cmpDropTwoOpenBoth'), onClick: async () => {
            await openDroppedFileAsNote(a);
            await openDroppedFileAsNote(b);
          }
        },
        {
          label: t('cmpDropTwoCompare'), variant: 'primary', onClick: () => {
            const n1 = global.BN_COMPARE.ensureNoteForDroppedFile(a, t1);
            const n2 = global.BN_COMPARE.ensureNoteForDroppedFile(b, t2);
            global.BN_STORAGE.createCompareJob({ kind: 'notes', leftNoteId: n1.id, rightNoteId: n2.id, title: `${a.file.name} vs ${b.file.name}` });
            showActiveCompare();
          }
        }
      ]
    });
  }

  // ------------------------------------------------------------------------
  // Free-Positioned Photos (Add / Update)
  // ------------------------------------------------------------------------
  function handlePhotosAdded(files, dropX, dropY) {
    let note = global.BN_STORAGE.getActiveNote();
    if (!note) {
      if (!global.BN_STORAGE.isBlankCanvas()) return;
      note = materializeBlankNote({ title: '', content: '' });
    }
    if (editBlocked(note)) return;
    const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
    let idx = 0;
    files.forEach((file) => {
      if (!isImg(file)) return;
      const reader = new FileReader();
      const offset = idx++ * 28;
      reader.onload = async () => {
        const rawDataUrl = String(reader.result || '');
        const resolved = (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.resolveDisplayableImage)
          ? await global.BN_BACKGROUNDS.resolveDisplayableImage(file, rawDataUrl)
          : { decoded: true, dataUrl: rawDataUrl, mimeType: file.type || 'image/png', width: 240, height: 180 };
        const maxW = 320;
        const ratio = resolved.width > 0 ? resolved.height / resolved.width : 0.75;
        const w = Math.min(maxW, resolved.width || 240);
        const h = Math.max(80, Math.round(w * ratio));
        const curMedia = Array.isArray(note.media) ? note.media : [];
        const maxZ = Math.max(1, ...curMedia.map((x) => x.zIndex || 1));
        const nextMedia = curMedia.concat([{
          id: global.BN_STORAGE.uid(),
          x: (typeof dropX === 'number' ? dropX : 40) + offset,
          y: (typeof dropY === 'number' ? dropY : 60) + offset,
          width: w, height: h, zIndex: maxZ + 1,
          name: file.name || ('photo_' + Date.now() + '.png'),
          mimeType: resolved.mimeType || file.type || 'image/png',
          dataUrl: resolved.dataUrl, driveFileId: ''
        }]);
        global.BN_STORAGE.updateNote(note.id, { media: nextMedia });
        global.BN_EDITOR.renderMedia(note);
        scheduleEditSync();
      };
      reader.readAsDataURL(file);
    });
  }

  function handleMediaUpdated() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    if (note.protectEdit) {
      // photos were moved/resized in place: put the saved layout back
      editBlocked(note);
      const saved = protectedMediaSnap.get(note.id);
      if (saved) { note.media = JSON.parse(saved); global.BN_EDITOR.renderMedia(note); }
      return;
    }
    global.BN_STORAGE.updateNote(note.id, { media: (note.media || []).map((m) => Object.assign({}, m)) }, { forceChange: true });
    scheduleEditSync();
  }

  async function unlockNoteForWidget(widgetId, noteId, password, minutes) {
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || note.deleted || !isNoteLocked(note) || !NL()) return { ok: false };
    const res = await NL().verifyAndDecrypt(note, password);
    if (!res || !res.plain) return { ok: false };
    const mins = minutes === 0 ? 0 : Math.max(1, Math.min(240, Math.round(Number(minutes) || 5)));
    const expiresAt = mins > 0 ? (Date.now() + mins * 60000) : 0;
    widgetUnlockSessions.set(String(widgetId), { noteId, creds: res, plain: res.plain, expiresAt });
    // Mirror the unlock & exact same duration into the main app (and any sibling widgets)
    try {
      await NL().unlock(note, password);
      lockUnlockCount.set(noteId, (lockUnlockCount.get(noteId) || 0) + 1);
      if (mins === 0) {
        lockKeepSession.add(noteId);
        clearAutoRelockTimer(noteId);
      } else {
        lockKeepSession.delete(noteId);
        startAutoRelockTimer(noteId, mins, expiresAt);
      }
      renderSidebar();
      const cur = global.BN_STORAGE.getActiveNote();
      if (cur && cur.id === noteId) loadActiveNoteIntoEditor(false);
      syncUnlockedNoteToWidgets(noteId, mins);
    } catch (_) {}
    return Object.assign({ ok: true, widgetId: String(widgetId) }, buildWidgetPlainUnlockPayload(note, res.plain, mins, expiresAt));
  }

  // Desktop widget edit -> note content (same save path as typing in the editor)
  function applyWidgetEdit(noteId, content, runs, styles, widgetId, baseText) {
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || note.deleted) return false;
    // Edit-protected: the widget is read-only; a stray edit puts the note's text back on the widget
    if (note.protectEdit) { if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(true); return false; }
    const hasRuns = (Array.isArray(runs) && runs.length > 0) || (Array.isArray(styles) && styles.length > 0);
    let nextRichHtml = null, nextRichFor = '';
    if (hasRuns && global.BN_RICH && typeof global.BN_RICH.fromRuns === 'function') {
      nextRichHtml = global.BN_RICH.fromRuns(content, runs, styles);
      if (nextRichHtml && global.BN_RICH.hasFormatting(nextRichHtml)) {
        nextRichFor = global.BN_RICH.fingerprint ? global.BN_RICH.fingerprint(content) : content;
      } else {
        nextRichHtml = null;
      }
    }
    if (isNoteLocked(note)) {
      const wSess = widgetId ? widgetUnlockSessions.get(String(widgetId)) : null;
      const appUnlocked = !!(NL() && NL().hasSession(noteId));
      if (!appUnlocked && (!wSess || wSess.noteId !== noteId || (wSess.expiresAt > 0 && Date.now() > wSess.expiresAt + 15000))) return false;
      const nextPlain = { c: content, h: nextRichHtml, f: nextRichFor };
      if (wSess) wSess.plain = nextPlain;
      if (appUnlocked) {
        NL().setPlain(noteId, nextPlain);
        scheduleLockedSeal(noteId);
        const active = global.BN_STORAGE.getActiveNote();
        if (active && active.id === noteId && !$('noteLockGate') && !global.BN_STORAGE.getActiveCompareJob()) {
          loadActiveNoteIntoEditor(false);
        }
      } else if (NL() && NL().encryptWithCredentials && wSess && wSess.creds) {
        const sealP = NL().encryptWithCredentials(wSess.creds, nextPlain).then((env) => {
          const curNote = global.BN_STORAGE.getNoteById(noteId);
          if (!env || !curNote || !isNoteLocked(curNote)) return;
          recentSelfSealed.set(noteId, Date.now());
          global.BN_STORAGE.updateNote(noteId, { content: env, richHtml: null, richFor: '' }, { ignoreProtect: true });
          global.BN_STORAGE.persist(true);
          scheduleEditSync();
        }).catch(() => {});
        if (typeof global.BN_TRACK_EXIT_TASK === 'function') global.BN_TRACK_EXIT_TASK(sealP);
      }
      return true;
    }
    const patch = { content };
    if (Array.isArray(runs) || Array.isArray(styles)) {
      patch.richHtml = nextRichHtml;
      patch.richFor = nextRichFor;
    }
    // The note changed (a sync, the app itself) while the widget still showed its older text: join both
    let joined = false;
    const curText = normText(note.content);
    if (baseText != null && !note.grid && normText(baseText) !== curText && normText(content) !== curText) {
      const text = global.BN_STORAGE.mergeNoteText(normText(baseText), normText(content), curText, false);
      if (text != null) {
        const theirs = noteHtmlOf(note);
        let html = '';
        if (nextRichHtml || theirs) { try { html = global.BN_RICH.mergeHtml(text, null, { text: normText(content), html: nextRichHtml || '' }, { text: curText, html: theirs }, true) || ''; } catch (_) {} }
        global.BN_STORAGE.addNoteVersion(note, global.BN_STORAGE.snapshotOfNote(note), true);
        content = text; joined = true;
        patch.content = text; patch.richHtml = html || null; patch.richFor = html ? global.BN_RICH.fingerprint(text) : '';
      }
    }
    // "/grid" written in the widget makes the table, the same as in the note (removing the line removes it: storage)
    if (!note.grid && /^[ \t]*\/(?:grid|table|tablo|excel)[ \t]*$/im.test(content) && global.BN_OFFICE) {
      patch.grid = global.BN_OFFICE.createDefaultGrid(t('gridSheetDefault') + '1');
    }
    if ((note.content || '') === content && (patch.richHtml === undefined || (note.richHtml || null) === (patch.richHtml || null))) return false;
    global.BN_STORAGE.updateNote(note.id, patch);
    global.BN_STORAGE.persist(true);
    if (note.localFilePath && global.BN_BRIDGE.isDesktop) saveLocalFileSmart(note, false);
    const active = global.BN_STORAGE.getActiveNote();
    if (active && active.id === note.id && !global.BN_STORAGE.getActiveCompareJob()) loadActiveNoteIntoEditor(false);
    renderSidebar();
    scheduleEditSync();
    return joined ? 'joined' : true;
  }

  function applyWidgetRename(noteId, title) {
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || note.deleted || note.protectEdit) return false;
    const clean = String(title || '').replace(/[\r\n]+/g, ' ').trim();
    if ((note.title || '') === clean) return false;
    global.BN_STORAGE.updateNote(note.id, { title: clean });
    const active = global.BN_STORAGE.getActiveNote();
    if (active && active.id === note.id && !global.BN_STORAGE.getActiveCompareJob()) {
      const inp = $('noteTitleInput');
      if (inp && document.activeElement !== inp) inp.value = clean;
      const btn = $('btnNoteFolder');
      if (btn) btn.textContent = clean || t('untitled');
    }
    renderSidebar();
    scheduleEditSync();
    return true;
  }

  // Paste Formatting = "ask": small Keep / Plain prompt with an optional "remember my choice"
  function askPasteFormatMode(done) {
    const esc = global.BN_SEARCH.escapeHtml;
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${esc(t('pastePromptTitle'))}</h3></div>` +
      `<div class="modal-body"><label class="setting-desc" style="display:flex;gap:8px;align-items:center;cursor:pointer;"><input type="checkbox" id="pasteRememberChk" /> ${esc(t('pasteRemember'))}</label></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnPastePlain">${esc(t('pastePlainBtn'))}</button><button type="button" class="bn-btn primary" id="btnPasteKeep">${esc(t('pasteKeepBtn'))}</button></div></div>`;
    let settled = false;
    const finish = (mode) => {
      if (settled) return; settled = true;
      if ($('pasteRememberChk') && $('pasteRememberChk').checked) {
        const st = global.BN_STORAGE.getState(); st.settings.pasteFormatMode = mode; global.BN_STORAGE.persist();
      }
      closeModal('confirmModal');
      done(mode);
    };
    $('btnPastePlain').addEventListener('click', () => finish('plain'));
    $('btnPasteKeep').addEventListener('click', () => finish('keep'));
    openModal('confirmModal');
    setTimeout(() => { const b = $('btnPasteKeep'); if (b) b.focus(); }, 30);
  }

  function makeActiveNotePlain() {
    const note = global.BN_STORAGE.getActiveNote();
    const pv = note ? plainView(note) : null;
    if (!note || !pv || !pv.richHtml) return;
    openConfirmDialog({
      title: t('fmtPlainConvert'), body: t('fmtPlainConfirm'),
      buttons: [
        { label: t('cancel') || 'Cancel' },
        { label: t('fmtPlainConvert'), variant: 'primary', onClick: () => {
          if (isNoteLocked(note)) {
            const cur = NL().getPlain(note);
            if (!cur) return;
            NL().setPlain(note.id, { c: cur.c, h: null, f: '' });
            scheduleLockedSeal(note.id);
          } else {
            global.BN_STORAGE.updateNote(note.id, { richHtml: null, richFor: '' });
          }
          if (global.BN_GOOGLE_SYNC && global.BN_GOOGLE_SYNC.markLocalDirty) global.BN_GOOGLE_SYNC.markLocalDirty();
          loadActiveNoteIntoEditor(false); scheduleEditSync();
        } }
      ]
    });
  }

  // ------------------------------------------------------------------------
  // Shared (co-edited) notes: invite -> new shared note; Shared tag removed -> local again
  // ------------------------------------------------------------------------
  function isSharedNoteObj(note) { return !!(note && note.share && note.share.sheetId); }

  function confirmDetachShared(note, after) {
    openConfirmDialog({
      title: t('sharedTagLabel'), body: t('sharedConfirmDetach'),
      buttons: [
        { label: t('cancel') },
        { label: t('confirm') || 'OK', variant: 'primary', onClick: () => {
          global.BN_GOOGLE_SYNC.detachSharedNote(note.id);
          renderInlineTagBar(); renderSidebar(); scheduleEditSync();
          showMiniPopup(t('appName'), t('sharedDetached'), 'info');
          if (typeof after === 'function') after();
        } }
      ]
    });
  }

  function shareReady() {
    const st = global.BN_STORAGE.getState();
    return st.mode === 'sync' && !!st.google.accessToken;
  }

  function openShareNoteModal(note) {
    if (!note) return;
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🤝 ${esc(t('shareTitle'))}</h3><button type="button" class="icon-btn" id="btnCloseShare">✕</button></div>` +
      `<div class="modal-body"><p class="setting-desc" style="margin:0 0 10px;line-height:1.5;">${esc(t('shareDesc'))}</p>` +
      (shareReady() ? `<input id="shareEmailInput" class="bn-input" type="email" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(t('shareEmailPh'))}" />`
        : `<div class="setting-desc" style="color:var(--danger);">${esc(t('shareNeedGoogle'))}</div>`) +
      `<div id="shareStatus" class="setting-desc" style="margin-top:8px;"></div></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnShareCancel">${esc(t('cancel'))}</button>` +
      (shareReady() ? `<button type="button" class="bn-btn primary" id="btnShareSend">${esc(t('shareSendBtn'))}</button>` : '') + `</div></div>`;
    const close = () => closeModal('confirmModal');
    $('btnCloseShare').addEventListener('click', close);
    $('btnShareCancel').addEventListener('click', close);
    const sendBtn = $('btnShareSend');
    if (sendBtn) {
      const inp = $('shareEmailInput');
      setTimeout(() => inp.focus(), 40);
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); sendBtn.click(); } });
      sendBtn.addEventListener('click', async () => {
        const status = $('shareStatus');
        sendBtn.disabled = true; status.style.color = ''; status.textContent = t('shareCreating');
        try {
          const res = await global.BN_GOOGLE_SYNC.createSharedNote(note, inp.value);
          global.BN_STORAGE.selectNote(res.note.id); // the original note is now in the trash
          renderSidebar(); loadActiveNoteIntoEditor(true); scheduleEditSync();
          const body = host.querySelector('.modal-body');
          body.innerHTML = `<p class="setting-desc" style="margin:0 0 8px;">${esc(t('shareDone'))}</p>` +
            `<div style="display:flex;gap:6px;align-items:center;"><input class="bn-input mono" readonly value="${esc(res.link)}" id="shareLinkOut" style="flex:1;min-width:0;cursor:pointer;" />` +
            `<button type="button" class="bn-btn" id="btnShareCopy" style="flex:0 0 auto;">${esc(t('shareCopyLink'))}</button></div>` +
            `<div style="display:flex;gap:6px;align-items:center;margin-top:8px;"><input class="bn-input mono" readonly value="${esc(res.sheetId)}" id="shareCodeOut" style="flex:1;min-width:0;cursor:pointer;" />` +
            `<button type="button" class="bn-btn" id="btnShareCopyCode" style="flex:0 0 auto;">${esc(t('shareCopyCode'))}</button></div>`;
          const foot = host.querySelector('.modal-footer');
          foot.innerHTML = `<button type="button" class="bn-btn primary" id="btnShareOk">${t('btnOk')}</button>`;
          const copyField = (inputId, btnId, value, label) => {
            const o = $(inputId), b = $(btnId);
            const doCopy = () => {
              o.focus(); o.select(); o.setSelectionRange(0, value.length);
              let ok = false; try { ok = document.execCommand('copy'); } catch (_) {}
              try { if (navigator.clipboard) navigator.clipboard.writeText(value).catch(() => {}); } catch (_) {}
              b.textContent = '✓ ' + t('shareCopied');
              clearTimeout(b._bnT); b._bnT = setTimeout(() => { b.textContent = label; }, 1400);
            };
            o.addEventListener('click', doCopy); b.addEventListener('click', doCopy);
          };
          copyField('shareLinkOut', 'btnShareCopy', res.link, t('shareCopyLink'));
          copyField('shareCodeOut', 'btnShareCopyCode', res.sheetId, t('shareCopyCode'));
          $('btnShareOk').addEventListener('click', close);
        } catch (err) {
          sendBtn.disabled = false; status.style.color = 'var(--danger)';
          const em = (err && err.message) || String(err);
          status.textContent = /\(401\)|invalid authentication|UNAUTHENTICATED/i.test(em) ? t('shareAuthExpired') : t('shareFailed', { err: em });
        }
      });
    }
    openModal('confirmModal');
  }

  // An invite code waiting for this device (from an opened #join= link, or typed before signing in).
  // It survives the Google sign-in redirect / a page reload and is consumed after a successful join.
  const PENDING_JOIN_KEY = 'bn_pending_join';
  let pendingJoinOffered = '';
  function readPendingJoin() { try { return localStorage.getItem(PENDING_JOIN_KEY) || ''; } catch (_) { return ''; } }
  function writePendingJoin(code) { try { if (code) localStorage.setItem(PENDING_JOIN_KEY, code); else localStorage.removeItem(PENDING_JOIN_KEY); } catch (_) {} }
  function resumePendingJoin() {
    const code = readPendingJoin();
    if (!code || pendingJoinOffered === code || !shareReady()) return;
    if (document.querySelector('.modal-backdrop.open')) return;
    pendingJoinOffered = code;
    openJoinSharedModal(code);
  }

  async function connectGoogleForJoin(code) {
    const st = global.BN_STORAGE.getState();
    writePendingJoin(global.BN_GOOGLE_SYNC.parseShareCode(code) || code || readPendingJoin());
    if (!st.google.clientId && !global.BN_BRIDGE.isDesktop && !global.BN_BRIDGE.isAndroid) {
      // No Google client on this browser yet: the normal sign-in screen; the invite resumes after it
      closeModal('confirmModal');
      openSettingsModal('sync');
      return false;
    }
    // One consent screen covers sign-in + the shared-sheet permission
    st.google.shareScopeGranted = true;
    global.BN_STORAGE.persist(true);
    try {
      await global.BN_GOOGLE_SYNC.signIn(st.google.clientId, '', st.google.clientSecret, 'consent');
    } catch (err) {
      st.google.shareScopeGranted = false; global.BN_STORAGE.persist(true);
      throw err;
    }
    bgSyncAuthPaused = false; bgSyncBackoffMs = 0; st.mode = 'sync'; st.onboarded = true;
    global.BN_STORAGE.persist(true); updateSyncStatusUI(); restartPeriodicSync();
    return true;
  }

  function openJoinSharedModal(prefill) {
    const esc = global.BN_SEARCH.escapeHtml;
    const host = $('confirmModal');
    const ready = shareReady();
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🔗 ${esc(t('joinTitle'))}</h3><button type="button" class="icon-btn" id="btnCloseJoin">✕</button></div>` +
      `<div class="modal-body"><p class="setting-desc" style="margin:0 0 10px;">${esc(t('joinDesc'))}</p>` +
      `<input id="joinCodeInput" class="bn-input mono" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${esc(t('joinPh'))}" value="${esc(prefill || '')}" />` +
      (ready ? '' : `<div class="setting-desc" style="margin-top:8px;">${esc(t('joinNeedSignIn'))}</div>`) +
      `<div id="joinStatus" class="setting-desc" style="margin-top:8px;"></div></div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnJoinCancel">${esc(t('cancel'))}</button>` +
      `<button type="button" class="bn-btn primary" id="btnJoinGo">${esc(ready ? t('joinBtn') : t('joinConnectBtn'))}</button></div></div>`;
    const close = () => closeModal('confirmModal');
    // Cancelling while connected drops the waiting invite; while signed out it is kept for after sign-in
    const cancel = () => { if (shareReady()) writePendingJoin(''); close(); };
    $('btnCloseJoin').addEventListener('click', cancel);
    $('btnJoinCancel').addEventListener('click', cancel);
    const go = $('btnJoinGo');
    const inp = $('joinCodeInput');
    setTimeout(() => inp.focus(), 40);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    go.addEventListener('click', async () => {
      const status = $('joinStatus');
      const code = global.BN_GOOGLE_SYNC.parseShareCode(inp.value);
      status.style.color = 'var(--danger)';
      if (!code) { status.textContent = t('joinFailed', { err: t('joinBadCode') }); return; }
      go.disabled = true; status.style.color = ''; status.textContent = '…';
      try {
        if (!shareReady()) {
          const connected = await connectGoogleForJoin(code);
          if (!connected) return;
        }
        const res = await global.BN_GOOGLE_SYNC.joinSharedNote(code);
        writePendingJoin('');
        global.BN_STORAGE.selectNote(res.note.id);
        renderSidebar(); loadActiveNoteIntoEditor(true); scheduleEditSync();
        close(); showMiniPopup(t('appName'), t('joinDone'), 'info');
      } catch (err) {
        writePendingJoin(code);
        go.disabled = false; go.textContent = shareReady() ? t('joinBtn') : t('joinConnectBtn');
        status.style.color = 'var(--danger)';
        status.textContent = t('joinFailed', { err: (err && err.message) || String(err) });
      }
    });
    openModal('confirmModal');
  }

  // Web: an invite link (…/ByteNotes/#join=<code>) is remembered, then the Join dialog opens.
  // A browser that is not signed in (new tab / other device) keeps the code through the Google sign-in.
  function consumeJoinHash(deferUntilOnboarded) {
    try {
      const h = String(window.location.hash || '');
      const m = h.match(/join=([A-Za-z0-9_-]{20,})/);
      if (!m) return;
      if (window.history && window.history.replaceState) window.history.replaceState(null, '', window.location.pathname + window.location.search);
      writePendingJoin(m[1]);
      if (deferUntilOnboarded) return;
      if (shareReady()) pendingJoinOffered = m[1]; // offered again after sign-in otherwise
      setTimeout(() => openJoinSharedModal(m[1]), 600);
    } catch (_) {}
  }

  // The note whose text is on screen. Typing is only ever saved into that note: if it was removed or the
  // selection moved underneath (a sync, another window), it is selected again or brought back with the same
  // id and what is on screen. It never falls through to "the first note in the list".
  let editorNoteId = null;
  // The note whose text is on the screen. While the editor fades over to another note (110 ms) that is still the old
  // one: whatever arrives in that moment (typing, a phone keyboard finishing its word, a card being fitted) is its text
  let editorShownId = null, editorSwitchTimer = 0, selectingNote = 0; // selectingNote: chosen, but its file is still being read

  // The note's text can change underneath the open editor: a sync brings another device's text while the user is
  // typing, so the screen still shows the older text. Saving the screen as it is would wipe what just arrived.
  // editorSeen = what the editor and the note last agreed on; editorFork = the two sides since they went apart:
  // every keystroke is merged into the arrived text, and the editor shows the result once typing pauses.
  let editorSeen = null, editorFork = null, editorRefreshTimer = 0;
  const normText = (v) => String(v || '').replace(/\r\n?/g, '\n');
  const noteHtmlOf = (n) => (n && global.BN_RICH && global.BN_RICH.isRichValid(n) ? n.richHtml : '');
  function editorLoaded(note, plain) {
    editorFork = null;
    editorSeen = note && !isNoteLocked(note) ? { id: note.id, content: note.content || '', html: note.richHtml || '', text: normText(note.content), rich: noteHtmlOf(note) } : null;
  }
  function mergeEditorEdit(note, text, html) {
    const seen = editorSeen;
    if (!seen || seen.id !== note.id || note.grid) return null;
    const cur = note.content || '', curHtml = note.richHtml || '';
    if (cur === seen.content && curHtml === seen.html) { if (!editorFork) return null; }
    else if (normText(cur) === normText(text)) { editorFork = null; return null; }
    else {
      editorFork = { base: seen.text, baseHtml: seen.rich, their: normText(cur), theirHtml: noteHtmlOf(note) };
      if (global.BN_STORAGE.addNoteVersion) global.BN_STORAGE.addNoteVersion(note, global.BN_STORAGE.snapshotOfNote(note), true);
    }
    const f = editorFork, mine = normText(text);
    const merged = global.BN_STORAGE.mergeNoteText(f.base, mine, f.their, false);
    if (merged == null) { editorFork = null; return null; }
    let h = '';
    if (global.BN_RICH && (html || f.theirHtml)) {
      try { h = global.BN_RICH.mergeHtml(merged, { text: f.base, html: f.baseHtml }, { text: mine, html: html || '' }, { text: f.their, html: f.theirHtml }, true) || ''; } catch (_) { h = ''; }
    }
    return { text: merged, html: h };
  }
  function editorSaved(note, text, html) {
    if (!note || isNoteLocked(note)) return;
    editorSeen = { id: note.id, content: note.content || '', html: note.richHtml || '', text: normText(text), rich: html || '' };
    if (editorFork) scheduleEditorRefresh();
  }
  // Shows the note's present text in the open editor as soon as the user pauses (never in the middle of a word)
  function scheduleEditorRefresh() {
    if (editorRefreshTimer) return;
    const forId = editorNoteId;
    const step = () => {
      editorRefreshTimer = 0;
      const cur = global.BN_STORAGE.getActiveNote();
      if (!cur || cur.id !== forId || editorNoteId !== forId || global.BN_STORAGE.getActiveCompareJob()) return;
      if (Date.now() - lastUserTypeAt < 1500 || editorComposing) { editorRefreshTimer = setTimeout(step, 400); return; }
      refreshOpenEditor();
    };
    editorRefreshTimer = setTimeout(step, 400);
  }
  let editorComposing = false;
  document.addEventListener('compositionstart', (e) => { if (e.target && (e.target.id === 'noteContentInput' || e.target.id === 'richEditor')) editorComposing = true; }, true);
  document.addEventListener('compositionend', () => { editorComposing = false; }, true);
  document.addEventListener('focusout', () => { editorComposing = false; }, true);
  // Reload the open note's text, keeping the scroll position and the caret on the line it was on
  function refreshOpenEditor() {
    const ta = $('noteContentInput'), sc = $('editorScroll'), R = global.BN_RICH;
    const top = sc ? sc.scrollTop : 0;
    const flat = (lines, k) => lines.slice(0, k).reduce((a, x) => a + x.length, 0);
    const oldLines = normText(ta.value).split('\n');
    const wasRich = !!(R && R.isActive()), focused = document.activeElement === ta || (wasRich && document.activeElement === R.element);
    let line = -1, col = 0;
    if (focused) {
      let off = wasRich ? R.caretTextOffset() : ta.selectionStart;
      if (off != null) for (line = 0; line < oldLines.length - 1; line++) {
        const len = oldLines[line].length + (wasRich ? 0 : 1);
        if (off < len || (wasRich && off === len && len > 0)) break;
        off -= len;
      }
      col = off || 0;
    }
    loadActiveNoteIntoEditor(false);
    if (line >= 0) {
      const next = normText(ta.value).split('\n');
      const map = global.BN_STORAGE.matchLines(oldLines, next) || [];
      let k = map[line] >= 0 ? map[line] : -1;
      if (k < 0) { // the caret's line itself changed: count from the nearest kept line above it
        let up = line - 1; while (up >= 0 && !(map[up] >= 0)) up--;
        k = Math.min(next.length - 1, (up >= 0 ? map[up] : -1) + (line - up));
      }
      const c = Math.min(col, next[k].length), nowRich = !!(R && R.isActive());
      if (nowRich) { R.element.focus({ preventScroll: true }); R.placeCaretAtTextOffset(flat(next, k) + c); }
      else { ta.focus({ preventScroll: true }); const p = flat(next, k) + k + c; ta.setSelectionRange(p, p); }
    }
    if (sc) sc.scrollTop = top;
  }

  function editorTargetNote(seed) {
    const S = global.BN_STORAGE;
    if (editorSwitchTimer || (selectingNote && editorShownId)) return editorShownId ? S.getNoteById(editorShownId) : null;
    const note = S.getActiveNote();
    if (!editorNoteId || (note && note.id === editorNoteId)) return note;
    const own = S.getNoteById(editorNoteId);
    if (own && !own.deleted) { S.selectNote(own.id, false); renderSidebar(); return own; }
    const titleEl = $('noteTitleInput'), ta = $('noteContentInput');
    const back = S.createNote({
      id: own ? undefined : editorNoteId, title: titleEl ? titleEl.value : '',
      content: seed != null ? seed : (ta ? ta.value : ''), groupId: S.ROOT_GROUP_ID, select: true
    });
    editorNoteId = editorShownId = back.id;
    renderSidebar(); updateCanvasChips();
    return back;
  }

  // ---- Undo / redo of the open note (text, formatting, cards and the table) ----
  // Steps are taken 0.7 s after the last change; the ↶ ↷ buttons sit at the right end of the tag row, show up after a
  // change and fade to 25 % after 5 s (full again on hover). Kept in memory for the notes visited in this session.
  const noteHistory = new Map(); // noteId -> { stack: [snap], idx }
  let noteHistoryTimer = 0, noteHistoryTimerNoteId = '', noteHistoryApplying = false, noteHistoryFadeTimer = 0, undoFaded = true, noteHistoryLastAt = 0;
  const NOTE_HISTORY_MAX = 100;
  function noteSnap(note) {
    return { content: note.content || '', richHtml: note.richHtml || null, richFor: note.richFor || '', grid: note.grid ? JSON.stringify(note.grid) : '' };
  }
  const sameSnap = (a, b) => !!a && !!b && a.content === b.content && a.richHtml === b.richHtml && a.grid === b.grid;
  function noteHistoryBase(note) {
    if (!note || isNoteLocked(note) || noteHistory.has(note.id)) return;
    noteHistory.set(note.id, { stack: [noteSnap(note)], idx: 0 });
  }
  function noteHistoryRecordSoon(noteId) {
    if (noteHistoryApplying || !noteId) return;
    noteHistoryLastAt = Date.now();
    if (noteHistoryTimer) {
      clearTimeout(noteHistoryTimer);
      if (noteHistoryTimerNoteId && noteHistoryTimerNoteId !== noteId) {
        noteHistoryRecord(noteHistoryTimerNoteId, true);
      }
    }
    noteHistoryTimerNoteId = noteId;
    noteHistoryTimer = setTimeout(() => { noteHistoryTimer = 0; noteHistoryTimerNoteId = ''; noteHistoryRecord(noteId); }, 700);
  }
  function noteHistoryRecord(noteId, quiet) {
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || isNoteLocked(note)) return;
    let h = noteHistory.get(noteId);
    // a note started from the blank canvas: its first step can be undone back to empty
    if (!h) { h = { stack: [{ content: '', richHtml: null, richFor: '', grid: '' }], idx: 0 }; noteHistory.set(noteId, h); }
    const s = noteSnap(note);
    if (sameSnap(h.stack[h.idx], s)) return;
    h.stack.splice(h.idx + 1);
    h.stack.push(s);
    if (h.stack.length > NOTE_HISTORY_MAX) h.stack.shift();
    h.idx = h.stack.length - 1;
    if (!quiet) updateUndoButtons(true);
  }
  function noteHistoryStep(dir) {
    const note = global.BN_STORAGE.getActiveNote();
    if (!note || editBlocked(note)) return;
    if (noteHistoryTimer) { clearTimeout(noteHistoryTimer); const tid = noteHistoryTimerNoteId || note.id; noteHistoryTimer = 0; noteHistoryTimerNoteId = ''; noteHistoryRecord(tid); }
    const h = noteHistory.get(note.id);
    if (!h) return;
    const next = h.idx + dir;
    if (next < 0 || next >= h.stack.length) return;
    h.idx = next;
    const s = h.stack[next];
    noteHistoryApplying = true;
    const sc = $('editorScroll'), keepTop = sc ? sc.scrollTop : 0;
    try {
      global.BN_STORAGE.updateNote(note.id, { content: s.content, richHtml: s.richHtml, richFor: s.richFor, grid: s.grid ? JSON.parse(s.grid) : null });
      loadActiveNoteIntoEditor(false);
      if (sc) requestAnimationFrame(() => { sc.scrollTop = keepTop; });
      saveLocalFileSmart(note, true);
      scheduleEditSync();
    } finally {
      setTimeout(() => { noteHistoryApplying = false; }, 0);
    }
    updateUndoButtons(true);
  }
  function updateUndoButtons(changed) {
    const bar = $('noteTagBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    let wrap = bar.querySelector('.note-undo-wrap');
    const h = note ? noteHistory.get(note.id) : null;
    const canUndo = !!(h && h.idx > 0), canRedo = !!(h && h.idx < h.stack.length - 1);
    if (!canUndo && !canRedo) { if (wrap) wrap.remove(); return; }
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'note-undo-wrap';
      wrap.innerHTML = `<button type="button" class="note-undo-btn" data-hist="-1" title="${global.BN_SEARCH.escapeHtml(t('noteUndo'))}" aria-label="${global.BN_SEARCH.escapeHtml(t('noteUndo'))}">↶</button>` +
        `<button type="button" class="note-undo-btn" data-hist="1" title="${global.BN_SEARCH.escapeHtml(t('noteRedo'))}" aria-label="${global.BN_SEARCH.escapeHtml(t('noteRedo'))}">↷</button>`;
      wrap.querySelectorAll('[data-hist]').forEach((b) => {
        b.addEventListener('mousedown', (ev) => ev.preventDefault()); // keep the caret where it is
        b.addEventListener('click', () => noteHistoryStep(Number(b.getAttribute('data-hist'))));
      });
      bar.appendChild(wrap);
    }
    wrap.querySelector('[data-hist="-1"]').disabled = !canUndo;
    wrap.querySelector('[data-hist="1"]').disabled = !canRedo;
    // changed: fully visible, fades after 5 s; false: shown faded (note just opened); undefined: keep as it was
    if (changed === true) {
      undoFaded = false;
      if (noteHistoryFadeTimer) clearTimeout(noteHistoryFadeTimer);
      noteHistoryFadeTimer = setTimeout(() => { undoFaded = true; const w = $('noteTagBar') && $('noteTagBar').querySelector('.note-undo-wrap'); if (w) w.classList.add('faded'); }, 5000);
    } else if (changed === false) {
      undoFaded = true;
    }
    wrap.classList.toggle('faded', undoFaded);
  }
  function handleContentEdit(newValue, richHtml) {
    lastUserTypeAt = Date.now();
    if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.markLocalDirty === 'function') global.BN_GOOGLE_SYNC.markLocalDirty();
    let note = editorTargetNote(newValue);
    if (!note) {
      if (editorSwitchTimer) return;
      if (!newValue) return;
      note = materializeBlankNote({ title: '', content: newValue });
      renderNoteTimelines(newValue);
      saveLocalFileSmart(note, true);
      scheduleEditSync();
      return;
    }
    if (isNoteLocked(note)) {
      markLockNoteTyping(note.id);
      // Locked note: keep the plaintext in memory and store only the re-encrypted envelope
      const cur = NL().getPlain(note) || (NL().getSessionPlain ? NL().getSessionPlain(note.id) : null);
      if (!cur) return; // password not entered: nothing here may reach the stored note
      const next = { c: newValue, h: cur.h, f: cur.f };
      if (richHtml !== undefined) {
        next.h = richHtml || null;
        next.f = richHtml ? global.BN_RICH.fingerprint(newValue) : '';
      }
      if (next.c === cur.c && next.h === cur.h && next.f === cur.f) return;
      NL().setPlain(note.id, next);
      updateCanvasDates();
      renderNoteTimelines(newValue);
      scheduleLockedSeal(note.id);
      syncUnlockedNoteToWidgets(note.id);
      return;
    }
    const patch = { content: newValue };
    if (richHtml !== undefined) {
      patch.richHtml = richHtml || null;
      patch.richFor = richHtml ? global.BN_RICH.fingerprint(newValue) : '';
    }
    const joined = note.protectEdit ? null : mergeEditorEdit(note, newValue, richHtml);
    if (joined) {
      patch.content = joined.text;
      patch.richHtml = joined.html || null;
      patch.richFor = joined.html ? global.BN_RICH.fingerprint(joined.text) : '';
    }
    if (patch.content === (note.content || '') && (patch.richHtml === undefined || (patch.richHtml === (note.richHtml || null) && patch.richFor === (note.richFor || '')))) { editorSaved(note, newValue, richHtml); return; }
    renderNoteTimelines(newValue);
    global.BN_STORAGE.updateNote(note.id, patch);
    editorSaved(note, newValue, richHtml);
    updateCanvasDates();
    saveLocalFileSmart(note, true);
    scheduleEditSync();
    noteHistoryRecordSoon(note.id);
    scheduleLivePreviews();
  }

  // Cards (text, colours) and widgets follow edits right away instead of on the next full refresh
  let livePreviewTimer = 0;
  function scheduleLivePreviews() {
    if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
    if (!isCardsView() || $('sidebar').classList.contains('tabs-mode')) return;
    if (livePreviewTimer) clearTimeout(livePreviewTimer);
    livePreviewTimer = setTimeout(() => {
      livePreviewTimer = 0;
      const sc = $('sidebarTree') || $('sidebarNotesList');
      const top = sc ? sc.scrollTop : 0;
      renderSidebar();
      if (sc) sc.scrollTop = top;
    }, 250);
  }

  // ------------------------------------------------------------------------
  // Mini Per-Note Style Popover (never jumps to Settings)
  // ------------------------------------------------------------------------
  // A password-locked note (not opened in this session) or an edit-protected note keeps its own style: the style
  // button, "Change Background" and the note scope in Settings change nothing. A note without its own style still
  // follows the general style (that is read at draw time, nothing is copied into the note).
  function styleLockedNote(note) {
    const n = note && note.id ? (global.BN_STORAGE.getNoteById(note.id) || note) : note;
    return !!n && (!!n.protectEdit || lockedWithoutPassword(n));
  }
  function styleBlocked(note) {
    if (!styleLockedNote(note)) return false;
    showMiniPopup(t('appName'), t(note.protectEdit ? 'noteEditProtected' : 'unlockNoteFirst'), 'info');
    return true;
  }
  function toggleNoteStylePopover() {
    const pop = $('noteStylePopover'); if (!pop) return;
    if (pop.classList.contains('open')) { closeNoteStylePopover(); return; }
    if (styleBlocked(global.BN_STORAGE.getActiveNote())) return;
    closeNoteIoMenu(); closeContextMenu(); closeNoteBgPickerPopover();
    renderNoteStylePopover();
    pop.classList.add('open');
    const tb = $('canvasTopbar');
    if (tb) { tb.classList.add('style-open'); updateTopbarTitleBounds(); }
    const btn = $('btnNoteStyle');
    if (btn) {
      const r = btn.getBoundingClientRect();
      const pw = pop.offsetWidth || 310;
      const ph = pop.offsetHeight || 290;
      const left = Math.max(10, Math.min(window.innerWidth - pw - 10, r.right - pw));
      const top = Math.max(10, Math.min(window.innerHeight - ph - 10, r.bottom + 8));
      pop.style.left = left + 'px';
      pop.style.top = top + 'px';
    }
  }

  function closeNoteStylePopover() {
    const pop = $('noteStylePopover'); if (pop) pop.classList.remove('open');
    const tb = $('canvasTopbar');
    if (tb && tb.classList.contains('style-open')) { tb.classList.remove('style-open'); updateTopbarTitleBounds(); }
  }

  // Light colours of the typewriter mode; in a note the first dot follows the general setting ('')
  function lampPalette(cur, forNote) {
    const T = global.BN_TYPE;
    if (!T) return '';
    const esc = global.BN_SEARCH.escapeHtml, names = t('lampNames').split(',');
    const dot = (v, cls, bg, name) => `<button type="button" class="color-dot${cls}${cur === v ? ' active' : ''}" data-lamp="${v}" title="${esc(name)}" aria-label="${esc(name)}" aria-pressed="${cur === v}"${bg ? ` style="background:${bg};"` : ''}></button>`;
    return `<div class="color-palette lamp-palette">` + (forNote ? dot('', '', 'conic-gradient(#1b1f24 0 50%, #f8fafc 50% 100%)', t('tsFollow')) : '') +
      T.LAMPS.map((v, i) => dot(v, v === 'warm' ? ' lamp-warm' : '', v === 'warm' ? '' : v, names[i] || v)).join('') +
      `<input class="lamp-custom" type="color" title="${esc(t('lampCustom'))}" aria-label="${esc(t('lampCustom'))}" value="${/^#[0-9a-f]{6}$/i.test(cur) ? cur : '#ffe7ae'}" /></div>`;
  }
  // live = still dragging in the colour window: shown at once, saved once it is chosen
  function bindLampPalette(host, onPick) {
    host.querySelectorAll('[data-lamp]').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); onPick(b.getAttribute('data-lamp'), false); }));
    const inp = host.querySelector('.lamp-custom');
    if (!inp) return;
    inp.addEventListener('input', () => onPick(inp.value.toLowerCase(), true));
    inp.addEventListener('change', () => onPick(inp.value.toLowerCase(), false));
  }

  // Choices of the typing sound list; a note can also follow the general setting ('')
  function typeSoundOptions(cur, forNote) {
    const T = global.BN_TYPE;
    if (!T) return '';
    const esc = global.BN_SEARCH.escapeHtml;
    const opt = (v, label) => `<option value="${v}"${cur === v ? ' selected' : ''}>${esc(label)}</option>`;
    const group = (key, ids) => `<optgroup label="${esc(t(key))}">${ids.map((id) => opt(id, t('ts_' + id.replace(/-/g, '_')))).join('')}</optgroup>`;
    return (forNote ? opt('', t('tsFollow')) : opt('auto', t('tsAuto'))) + opt('off', t('tsOff')) + group('tsGroupTw', T.TYPEWRITERS) + group('tsGroupKb', T.KEYBOARDS);
  }

  function renderNoteStylePopover() {
    const pop = $('noteStylePopover'), realNote = global.BN_STORAGE.getActiveNote();
    const isBlank = !realNote && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas();
    const note = realNote || (isBlank ? global.BN_STORAGE.getBlankDraftStyle() : null);
    if (!pop || !note) return;
    const state = global.BN_STORAGE.getState(), g = state.settings.globalStyle;
    const curBg = note.bgStyle || g.bgStyle;
    const curBgIsColor = isColorBg(curBg);
    const curBgHex = curBgIsColor ? parseColorBg(curBg) : (isColorBg(g.bgStyle) ? parseColorBg(g.bgStyle) : '#1e293b');
    const curFont = note.fontFamily || g.fontFamily;
    const curColor = note.fontColor || g.fontColor || 'auto';
    const curSize = note.fontSize || g.fontSize || 16;
    const globalLineRule = state.settings.showLineRules ? (state.settings.lineRuleStyle === 'dots' ? 'dots' : 'line') : 'none';
    const curLineRule = (note.lineRuleStyle === 'none' || note.lineRuleStyle === 'line' || note.lineRuleStyle === 'dots') ? note.lineRuleStyle : globalLineRule;
    const curLineNums = (typeof note.showLineNumbers === 'boolean') ? note.showLineNumbers : !!state.settings.showLineNumbers;
    const curWordWrap = (typeof note.wordWrap === 'boolean') ? note.wordWrap : (state.settings.wordWrap !== false);
    const curCmdOp = global.BN_STORAGE.getEffectiveStyle(realNote || undefined).cmdOpacity;
    const hasOverrides = !!(note.bgStyle || note.customBgDataUrl || note.customBgOpacity != null || note.fontFamily || note.fontColor || note.fontSize || note.lineRuleStyle != null || typeof note.showLineNumbers === 'boolean' || typeof note.wordWrap === 'boolean' || note.cmdOpacity != null || typeof note.typewriter === 'boolean' || note.typeSound || note.lampColor);
    const esc = global.BN_SEARCH.escapeHtml;
    const noteCustomImg = note.customBgDataUrl || g.customBgDataUrl || '';
    const noteCustomOp = note.customBgOpacity != null ? note.customBgOpacity : (g.customBgOpacity != null ? g.customBgOpacity : 0.5);
    const customThumb = noteCustomImg ? `background-image:url('${esc(noteCustomImg)}')` : '';

    pop.innerHTML =
      `<div class="nsp-head"><span class="nsp-title">🎨 ${t('noteStyleTitle')}</span>` +
      `<div class="nsp-head-actions">` +
      `<button type="button" class="bn-btn sm${hasOverrides ? '' : ' nsp-reset-hidden'}" id="nspResetBtn"${hasOverrides ? '' : ' tabindex="-1" aria-hidden="true"'}>${t('resetToGlobal')}</button>` +
      `<button type="button" class="icon-btn" id="nspCloseBtn">✕</button></div></div>` +
      `<div><div class="nsp-section-lbl">${t('bgLabel')}</div>` +
      `<div class="nsp-bg-grid">${BG_STYLES.map((bg) => {
        const active = bg === 'color' ? curBgIsColor : curBg === bg;
        const styleAttr = bg === 'custom' ? customThumb : (bg === 'color' && curBgIsColor ? `background:${curBgHex}` : '');
        const inner = bg === 'color' ? '<span class="bg-colorwheel-icon"></span>' : '';
        return `<button type="button" class="nsp-bg-btn ${active ? 'active' : ''}" data-nsp-bg="${bg}">` +
          `<span class="bg-preview ${bg}" style="${styleAttr}">${inner}</span>` +
          `<span>${t('bg' + bg[0].toUpperCase() + bg.slice(1))}</span></button>`;
      }).join('')}</div>` +
      `<input id="nspBgColorPicker" type="color" value="${curBgHex}" style="position:absolute;opacity:0;width:1px;height:1px;pointer-events:none;" />` +
      (curBg === 'custom' ? `<div style="display:flex;align-items:center;gap:6px;margin-top:6px;"><button type="button" class="bn-btn sm" id="nspPickCustomImg" style="flex:1;">${t('customBgPickBtn')}</button><input id="nspCustomOpRange" type="range" min="0.05" max="1" step="0.01" value="${noteCustomOp}" style="width:90px;" /><span id="nspCustomOpVal" class="mono" style="min-width:36px;text-align:right;font-size:12px;opacity:.85;">${Math.round(Number(noteCustomOp) * 100)}%</span></div>` : '') +
      `</div>` +
      `<div><div class="nsp-section-lbl">${t('fontFamilyLabel')}</div>` +
      `<select id="nspFontSelect" class="bn-select" style="width:100%;font-family:${esc(curFont)};">` +
      FONT_PRESETS.map((f) => `<option value="${esc(f.value)}" ${curFont === f.value ? 'selected' : ''}>${esc(f.label)}</option>`).join('') +
      `</select></div>` +
      `<div class="nsp-row"><span class="nsp-section-lbl" style="margin:0;">${t('fontSizeLabel')}</span>` +
      `<div class="nsp-size-stepper"><button type="button" class="bn-btn sm" id="nspSizeDown">−</button><span class="nsp-size-val" id="nspSizeVal">${curSize}px</span><button type="button" class="bn-btn sm" id="nspSizeUp">+</button></div></div>` +
      `<div><div class="nsp-section-lbl">${t('fontColorLabel')}</div>` +
      `<div class="color-palette">${COLOR_PRESETS.map((c) => `<button type="button" class="color-dot ${curColor === c ? 'active' : ''}" data-nsp-color="${c}" title="${c}" style="background:${c === 'auto' ? 'conic-gradient(#1b1f24 0 50%, #f8fafc 50% 100%)' : c};"></button>`).join('')}<input id="nspColorPicker" type="color" value="${isHexColor(curColor) ? curColor : '#63b3ff'}" style="width:26px;height:24px;border:none;background:transparent;cursor:pointer;" /></div></div>` +
      `<div><div class="nsp-section-lbl">${t('lineRulesLabel')}</div>` +
      `<div class="nsp-seg">` +
      `<button type="button" class="nsp-seg-btn ${curLineRule === 'none' ? 'active' : ''}" data-nsp-rule="none">${t('lineRuleOff')}</button>` +
      `<button type="button" class="nsp-seg-btn ${curLineRule === 'line' ? 'active' : ''}" data-nsp-rule="line">─ ${t('lineRuleLine')}</button>` +
      `<button type="button" class="nsp-seg-btn ${curLineRule === 'dots' ? 'active' : ''}" data-nsp-rule="dots">··· ${t('lineRuleDots')}</button>` +
      `</div></div>` +
      `<div class="nsp-row"><span class="nsp-section-lbl" style="margin:0;">${t('showLineNumbersLabel')}</span>` +
      `<label class="toggle"><input id="nspLineNumbers" type="checkbox" ${curLineNums ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div class="nsp-row"><span class="nsp-section-lbl" style="margin:0;">${t('wordWrapLabel')}</span>` +
      `<label class="toggle"><input id="nspWordWrap" type="checkbox" ${curWordWrap ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div class="nsp-row" title="${esc(t('twDesc'))}"><span class="nsp-section-lbl" style="margin:0;">${t('twLabel')}</span>` +
      `<label class="toggle"><input id="nspTypewriter" type="checkbox" ${global.BN_STORAGE.getEffectiveStyle(realNote || undefined).typewriter ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div title="${esc(t('lampDesc'))}"><div class="nsp-section-lbl">${t('lampLabel')}</div>${lampPalette(note.lampColor || '', true)}</div>` +
      `<div class="nsp-row" title="${esc(t('typeSoundDesc'))}"><span class="nsp-section-lbl" style="margin:0;">${t('typeSoundLabel')}</span>` +
      `<span class="type-sound-row"><select id="nspTypeSound" class="bn-select" aria-label="${esc(t('typeSoundLabel'))}">${typeSoundOptions(note.typeSound || '', true)}</select></span></div>` +
      `<div class="nsp-row nsp-cmdop-row" title="${esc(t('cmdOpacityDesc'))}"><span class="nsp-section-lbl" style="margin:0;">${t('cmdOpacityLabel')}</span>` +
      `<span class="nsp-cmdop"><input id="nspCmdOpRange" type="range" min="0" max="1" step="0.01" value="${curCmdOp}" aria-label="${esc(t('cmdOpacityLabel'))}" /><span id="nspCmdOpVal" class="mono">${Math.round(curCmdOp * 100)}%</span></span></div>`;

    const patchNoteStyle = (patch, rerender) => {
      if (realNote) {
        global.BN_STORAGE.updateNote(realNote.id, patch);
        applyCanvasStyle();
        updateCanvasDates();
        scheduleEditSync();
      } else {
        global.BN_STORAGE.updateBlankDraftStyle(patch);
        applyCanvasStyle();
      }
      if (rerender !== false) renderNoteStylePopover();
    };

    $('nspCloseBtn').addEventListener('click', (ev) => { ev.stopPropagation(); closeNoteStylePopover(); });
    if ($('nspResetBtn')) {
      $('nspResetBtn').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (realNote && realNote.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(realNote.customBgDriveId);
        patchNoteStyle({ bgStyle: null, customBgDataUrl: null, customBgOpacity: null, customBgDriveId: '', customBgMime: '', fontFamily: null, fontColor: null, fontSize: null, lineRuleStyle: null, showLineNumbers: null, wordWrap: null, cmdOpacity: null, typewriter: null, typeSound: null, lampColor: null });
      });
    }
    pop.querySelectorAll('[data-nsp-bg]').forEach((b) => {
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const bg = b.getAttribute('data-nsp-bg');
        if (bg === 'color') {
          const pk = $('nspBgColorPicker');
          if (pk) { try { if (typeof pk.showPicker === 'function') pk.showPicker(); else pk.click(); } catch (_) { pk.click(); } }
          return;
        }
        if (bg === 'custom' && !noteCustomImg) {
          customBgTargetScope = 'note';
          customBgTargetNoteId = realNote ? realNote.id : '__blank__';
          $('customBgFileInput').click();
          return;
        }
        patchNoteStyle({ bgStyle: bg });
      });
    });
    if ($('nspBgColorPicker')) {
      $('nspBgColorPicker').addEventListener('input', (ev) => {
        patchNoteStyle({ bgStyle: 'color:' + String(ev.target.value || '#1e293b').toLowerCase() }, false);
        pop.querySelectorAll('[data-nsp-bg]').forEach((x) => x.classList.toggle('active', x.getAttribute('data-nsp-bg') === 'color'));
        const prev = pop.querySelector('[data-nsp-bg="color"] .bg-preview.color');
        if (prev) prev.style.background = ev.target.value;
      });
      $('nspBgColorPicker').addEventListener('change', (ev) => {
        patchNoteStyle({ bgStyle: 'color:' + String(ev.target.value || '#1e293b').toLowerCase() }, true);
      });
    }
    if ($('nspPickCustomImg')) {
      $('nspPickCustomImg').addEventListener('click', (ev) => {
        ev.stopPropagation();
        customBgTargetScope = 'note';
        customBgTargetNoteId = realNote ? realNote.id : '__blank__';
        $('customBgFileInput').click();
      });
    }
    if ($('nspCustomOpRange')) {
      $('nspCustomOpRange').addEventListener('input', (ev) => {
        const op = Math.round(Number(ev.target.value) * 100) / 100;
        if ($('nspCustomOpVal')) $('nspCustomOpVal').textContent = Math.round(op * 100) + '%';
        if (realNote) {
          global.BN_STORAGE.updateNote(realNote.id, { customBgOpacity: op });
          applyCanvasStyle();
          if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false);
          scheduleEditSync();
        } else {
          global.BN_STORAGE.updateBlankDraftStyle({ customBgOpacity: op });
          applyCanvasStyle();
        }
      });
    }
    $('nspFontSelect').addEventListener('change', (ev) => { patchNoteStyle({ fontFamily: ev.target.value }); });
    $('nspSizeDown').addEventListener('click', (ev) => { ev.stopPropagation(); patchNoteStyle({ fontSize: Math.max(10, curSize - 1) }); });
    $('nspSizeUp').addEventListener('click', (ev) => { ev.stopPropagation(); patchNoteStyle({ fontSize: Math.min(26, curSize + 1) }); });
    pop.querySelectorAll('[data-nsp-color]').forEach((b) => {
      b.addEventListener('click', (ev) => { ev.stopPropagation(); patchNoteStyle({ fontColor: b.getAttribute('data-nsp-color') }); });
    });
    $('nspColorPicker').addEventListener('input', (ev) => {
      pop.querySelectorAll('[data-nsp-color]').forEach((d) => d.classList.remove('active'));
      patchNoteStyle({ fontColor: ev.target.value }, false);
    });
    pop.querySelectorAll('[data-nsp-rule]').forEach((b) => {
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        patchNoteStyle({ lineRuleStyle: b.getAttribute('data-nsp-rule') });
      });
    });
    if ($('nspLineNumbers')) {
      $('nspLineNumbers').addEventListener('change', (ev) => {
        ev.stopPropagation();
        patchNoteStyle({ showLineNumbers: !!ev.target.checked });
      });
    }
    if ($('nspWordWrap')) {
      $('nspWordWrap').addEventListener('change', (ev) => {
        ev.stopPropagation();
        patchNoteStyle({ wordWrap: !!ev.target.checked });
      });
    }
    if ($('nspTypewriter')) $('nspTypewriter').addEventListener('change', (ev) => { ev.stopPropagation(); patchNoteStyle({ typewriter: !!ev.target.checked }); });
    bindLampPalette(pop, (v, live) => patchNoteStyle({ lampColor: v || null }, !live));
    if ($('nspTypeSound')) $('nspTypeSound').addEventListener('change', (ev) => {
      ev.stopPropagation();
      patchNoteStyle({ typeSound: ev.target.value || null });
      if (global.BN_TYPE) global.BN_TYPE.preview(ev.target.value);
    });
    if ($('nspCmdOpRange')) {
      // live while dragging; the reset button shows up once the value is kept
      $('nspCmdOpRange').addEventListener('input', (ev) => {
        const op = Math.round(Number(ev.target.value) * 100) / 100;
        if ($('nspCmdOpVal')) $('nspCmdOpVal').textContent = Math.round(op * 100) + '%';
        patchNoteStyle({ cmdOpacity: op }, false);
      });
      $('nspCmdOpRange').addEventListener('change', () => { if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false); renderNoteStylePopover(); });
    }
  }

  // ------------------------------------------------------------------------
  // Compact Per-Note Background Picker Popover (from note right-click menu)
  // ------------------------------------------------------------------------
  function closeNoteBgPickerPopover() {
    const pop = $('noteBgPickerPopover');
    if (pop) pop.classList.remove('open');
    noteBgPickerNoteId = null;
    const tb = $('canvasTopbar');
    if (tb && tb.classList.contains('style-open') && !($('noteStylePopover') && $('noteStylePopover').classList.contains('open'))) {
      tb.classList.remove('style-open'); updateTopbarTitleBounds();
    }
  }

  function openNoteBgPickerPopover(anchorPos, noteId) {
    const pop = $('noteBgPickerPopover');
    const isBlank = noteId === '__blank__' && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas();
    const note = isBlank ? global.BN_STORAGE.getBlankDraftStyle() : global.BN_STORAGE.getNoteById(noteId);
    if (!pop || !note) return;
    closeNoteStylePopover(); closeNoteIoMenu(); closeIconPickerPopover();
    noteBgPickerNoteId = isBlank ? '__blank__' : note.id;
    renderNoteBgPickerPopover();
    pop.classList.add('open');
    const pw = pop.offsetWidth || 288;
    const ph = pop.offsetHeight || 190;
    const ax = (anchorPos && typeof anchorPos.clientX === 'number') ? anchorPos.clientX : Math.round(window.innerWidth / 2);
    const ay = (anchorPos && typeof anchorPos.clientY === 'number') ? anchorPos.clientY : Math.round(window.innerHeight / 2);
    const left = Math.max(10, Math.min(window.innerWidth - pw - 10, ax + 6));
    const top = Math.max(10, Math.min(window.innerHeight - ph - 10, ay + 6));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
  }

  function renderNoteBgPickerPopover() {
    const pop = $('noteBgPickerPopover');
    const isBlank = noteBgPickerNoteId === '__blank__' && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas();
    const realNote = !isBlank && noteBgPickerNoteId ? global.BN_STORAGE.getNoteById(noteBgPickerNoteId) : null;
    const note = realNote || (isBlank ? global.BN_STORAGE.getBlankDraftStyle() : null);
    if (!pop || !note) { closeNoteBgPickerPopover(); return; }
    const state = global.BN_STORAGE.getState(), g = state.settings.globalStyle;
    const curBg = note.bgStyle || g.bgStyle;
    const curBgIsColor = isColorBg(curBg);
    const curBgHex = curBgIsColor ? parseColorBg(curBg) : (isColorBg(g.bgStyle) ? parseColorBg(g.bgStyle) : '#1e293b');
    const hasBgOverride = !!(note.bgStyle || note.customBgDataUrl || note.customBgOpacity != null);
    const esc = global.BN_SEARCH.escapeHtml;
    const noteCustomImg = note.customBgDataUrl || g.customBgDataUrl || '';
    const noteCustomOp = note.customBgOpacity != null ? note.customBgOpacity : (g.customBgOpacity != null ? g.customBgOpacity : 0.5);
    const customThumb = noteCustomImg ? `background-image:url('${esc(noteCustomImg)}')` : '';

    pop.innerHTML =
      `<div class="nsp-head"><span class="nsp-title">🎨 ${t('noteBgPickerTitle')}</span>` +
      `<div class="nsp-head-actions">` +
      `<button type="button" class="bn-btn sm${hasBgOverride ? '' : ' nsp-reset-hidden'}" id="nbpResetBtn"${hasBgOverride ? '' : ' tabindex="-1" aria-hidden="true"'}>${t('resetToGlobal')}</button>` +
      `<button type="button" class="icon-btn" id="nbpCloseBtn">✕</button></div></div>` +
      `<div class="nsp-bg-grid">${BG_STYLES.map((bg) => {
        const active = bg === 'color' ? curBgIsColor : curBg === bg;
        const styleAttr = bg === 'custom' ? customThumb : (bg === 'color' && curBgIsColor ? `background:${curBgHex}` : '');
        const inner = bg === 'color' ? '<span class="bg-colorwheel-icon"></span>' : '';
        return `<button type="button" class="nsp-bg-btn ${active ? 'active' : ''}" data-nbp-bg="${bg}">` +
          `<span class="bg-preview ${bg}" style="${styleAttr}">${inner}</span>` +
          `<span>${t('bg' + bg[0].toUpperCase() + bg.slice(1))}</span></button>`;
      }).join('')}</div>` +
      `<input id="nbpBgColorPicker" type="color" value="${curBgHex}" style="position:absolute;opacity:0;width:1px;height:1px;pointer-events:none;" />` +
      (curBg === 'custom'
        ? `<div style="display:flex;align-items:center;gap:6px;margin-top:2px;">` +
          `<button type="button" class="bn-btn sm" id="nbpPickCustomImg" style="flex:1;">${t('customBgPickBtn')}</button>` +
          `<input id="nbpCustomOpRange" type="range" min="0.05" max="1" step="0.01" value="${noteCustomOp}" style="width:76px;" />` +
          `<span id="nbpCustomOpVal" class="mono" style="min-width:36px;text-align:right;font-size:12px;opacity:.85;">${Math.round(Number(noteCustomOp) * 100)}%</span>` +
          (note.customBgDataUrl ? `<button type="button" class="bn-btn sm" id="nbpClearCustomImg" title="${t('customBgClearBtn')}">✕</button>` : '') +
          `</div>`
        : '');

    const patchNoteBg = (patch, rerender) => {
      if (realNote) {
        global.BN_STORAGE.updateNote(realNote.id, patch);
        const active = global.BN_STORAGE.getActiveNote();
        if (active && active.id === realNote.id) {
          applyCanvasStyle();
          updateCanvasDates();
        }
        if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false);
        scheduleEditSync();
      } else {
        global.BN_STORAGE.updateBlankDraftStyle(patch);
        applyCanvasStyle();
      }
      if (rerender !== false) renderNoteBgPickerPopover();
    };

    $('nbpCloseBtn').addEventListener('click', (ev) => { ev.stopPropagation(); closeNoteBgPickerPopover(); });
    if ($('nbpResetBtn')) {
      $('nbpResetBtn').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (realNote && realNote.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(realNote.customBgDriveId);
        patchNoteBg({ bgStyle: null, customBgDataUrl: null, customBgOpacity: null, customBgDriveId: '', customBgMime: '' });
      });
    }
    pop.querySelectorAll('[data-nbp-bg]').forEach((b) => {
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const bg = b.getAttribute('data-nbp-bg');
        if (bg === 'color') {
          const pk = $('nbpBgColorPicker');
          if (pk) { try { if (typeof pk.showPicker === 'function') pk.showPicker(); else pk.click(); } catch (_) { pk.click(); } }
          return;
        }
        if (bg === 'custom' && !note.customBgDataUrl) {
          customBgTargetScope = 'note';
          customBgTargetNoteId = realNote ? realNote.id : '__blank__';
          $('customBgFileInput').click();
          return;
        }
        patchNoteBg({ bgStyle: bg });
      });
    });
    if ($('nbpBgColorPicker')) {
      $('nbpBgColorPicker').addEventListener('input', (ev) => {
        patchNoteBg({ bgStyle: 'color:' + String(ev.target.value || '#1e293b').toLowerCase() }, false);
        pop.querySelectorAll('[data-nbp-bg]').forEach((x) => x.classList.toggle('active', x.getAttribute('data-nbp-bg') === 'color'));
        const prev = pop.querySelector('[data-nbp-bg="color"] .bg-preview.color');
        if (prev) prev.style.background = ev.target.value;
      });
      $('nbpBgColorPicker').addEventListener('change', (ev) => {
        patchNoteBg({ bgStyle: 'color:' + String(ev.target.value || '#1e293b').toLowerCase() }, true);
      });
    }
    if ($('nbpPickCustomImg')) {
      $('nbpPickCustomImg').addEventListener('click', (ev) => {
        ev.stopPropagation();
        customBgTargetScope = 'note';
        customBgTargetNoteId = realNote ? realNote.id : '__blank__';
        $('customBgFileInput').click();
      });
    }
    if ($('nbpCustomOpRange')) {
      $('nbpCustomOpRange').addEventListener('input', (ev) => {
        const op = Math.round(Number(ev.target.value) * 100) / 100;
        if ($('nbpCustomOpVal')) $('nbpCustomOpVal').textContent = Math.round(op * 100) + '%';
        if (realNote) {
          global.BN_STORAGE.updateNote(realNote.id, { customBgOpacity: op });
          const active = global.BN_STORAGE.getActiveNote();
          if (active && active.id === realNote.id) applyCanvasStyle();
          if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false);
          scheduleEditSync();
        } else {
          global.BN_STORAGE.updateBlankDraftStyle({ customBgOpacity: op });
          applyCanvasStyle();
        }
      });
    }
    if ($('nbpClearCustomImg')) {
      $('nbpClearCustomImg').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (realNote && realNote.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(realNote.customBgDriveId);
        patchNoteBg({ customBgDataUrl: null, customBgOpacity: null, customBgDriveId: '', customBgMime: '', bgStyle: g.customBgDataUrl ? 'custom' : null });
      });
    }
  }

  // ------------------------------------------------------------------------
  // Per-Note Import / Export Dropdown
  // ------------------------------------------------------------------------
  function toggleNoteIoMenu() {
    const menu = $('noteIoMenu');
    if (menu.classList.contains('open')) { closeNoteIoMenu(); return; }
    closeContextMenu(); closeNoteStylePopover();
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    menu.innerHTML =
      `<button type="button" data-io="md">${t('ioExportMd')}</button>` +
      `<button type="button" data-io="txt">${t('ioExportTxt')}</button>` +
      `<button type="button" data-io="html">${t('ioExportHtml')}</button>` +
      `<button type="button" data-io="json">${t('ioExportJson')}</button>` +
      `<button type="button" data-io="xml">${t('ioExportXml')}</button>` +
      `<button type="button" data-io="docx">${t('ioExportDocx')}</button>` +
      `<button type="button" data-io="xlsx">${t('ioExportXlsx')}</button>` +
      `<button type="button" data-io="csv">${t('ioExportCsv')}</button>` +
      `<div class="io-sep"></div>` +
      `<button type="button" data-io="share">🤝 ${t('shareNote')}</button>` +
      `<button type="button" data-io="join">🔗 ${t('joinShared')}</button>` +
      `<button type="button" data-io="email">✉️ ${t('ioSendEmail')}</button>` +
      `<button type="button" data-io="print">🖨️ ${t('ctxPrint')}</button>` +
      `<button type="button" data-io="openOffice">${t('ioOpenOffice')}</button>` +
      `<button type="button" data-io="import">${t('ioImportIntoNote')}</button>`;
    menu.querySelectorAll('[data-io]').forEach((b) => {
      b.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const act = b.getAttribute('data-io');
        closeNoteIoMenu();
        if (act === 'import') { $('singleNoteImportInput').click(); return; }
        if (act === 'share') { openShareNoteModal(note); return; }
        if (act === 'join') { openJoinSharedModal(''); return; }
        if (act === 'openOffice') { if ($('officeFileInput')) $('officeFileInput').click(); return; }
        if (act === 'print') { printNote(note); return; }
        if (act === 'email') { await sendNoteViaEmail(note); return; }
        await exportSingleNote(note, act);
      });
    });
    menu.classList.add('open');
    const tb = $('canvasTopbar');
    if (tb) { tb.classList.add('io-open'); updateTopbarTitleBounds(); }
  }

  function closeNoteIoMenu() {
    const m = $('noteIoMenu'); if (m) m.classList.remove('open');
    const tb = $('canvasTopbar');
    if (tb && tb.classList.contains('io-open')) { tb.classList.remove('io-open'); updateTopbarTitleBounds(); }
  }

  function buildExportPayload(note, fmt) {
    // Locked notes export their text only while unlocked; otherwise just a lock mark (never ciphertext)
    note = plainView(note) || Object.assign({}, note, { content: '🔒', richHtml: null, richFor: '' });
    const safeName = (note.title || 'note').replace(/[\\/:*?"<>|]/g, '_');
    const gridText = (note.grid && global.BN_OFFICE) ? global.BN_OFFICE.gridToPlainText(note.grid) : '';
    const combinedText = [note.content || '', gridText].filter(Boolean).join('\n\n');

    if (fmt === 'docx' && global.BN_OFFICE) {
      const bytes = global.BN_OFFICE.buildDocxBytes(note.title || '', note.content || '', note.grid);
      return { filename: safeName + '.docx', binary: bytes, base64: global.BN_OFFICE.uint8ToBase64(bytes), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
    }
    if (fmt === 'xlsx' && global.BN_OFFICE) {
      const grid = note.grid || { activeSheet: 0, sheets: [{ name: 'Sheet1', rows: String(note.content || '').split('\n').map((l) => [l]) }] };
      const bytes = global.BN_OFFICE.buildXlsxBytes(grid);
      return { filename: safeName + '.xlsx', binary: bytes, base64: global.BN_OFFICE.uint8ToBase64(bytes), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    }
    if (fmt === 'csv' && global.BN_OFFICE) {
      const grid = note.grid || { activeSheet: 0, sheets: [{ name: 'Sheet1', rows: String(note.content || '').split('\n').map((l) => [l]) }] };
      return { filename: safeName + '.csv', content: global.BN_OFFICE.buildCsvText(grid), mime: 'text/csv;charset=utf-8' };
    }
    if (fmt === 'md') {
      return { filename: safeName + '.md', content: `# ${note.title || 'Untitled'}\n\n${combinedText}\n`, mime: 'text/markdown;charset=utf-8' };
    }
    if (fmt === 'html') {
      return {
        filename: safeName + '.html',
        content: `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${global.BN_SEARCH.escapeHtml(note.title || 'Untitled')}</title></head><body><h1>${global.BN_SEARCH.escapeHtml(note.title || 'Untitled')}</h1><pre style="white-space:pre-wrap;font-family:sans-serif;">${global.BN_SEARCH.escapeHtml(combinedText)}</pre></body></html>`,
        mime: 'text/html;charset=utf-8'
      };
    }
    if (fmt === 'json') {
      return { filename: safeName + '.json', content: JSON.stringify(note, null, 2), mime: 'application/json;charset=utf-8' };
    }
    if (fmt === 'xml') {
      return { filename: safeName + '.xml', content: combinedText, mime: 'application/xml;charset=utf-8' };
    }
    return { filename: safeName + '.txt', content: combinedText, mime: 'text/plain;charset=utf-8' };
  }

  async function exportSingleNote(note, fmt) {
    const payload = buildExportPayload(note, fmt);
    const androidApi = global.BN_BRIDGE.isAndroid && global.ByteNotesAndroid;
    const androidSave = (base64, mime) => {
      if (!androidApi || typeof androidApi.saveDownloadFileBase64 !== 'function') return false;
      try { if (androidApi.saveDownloadFileBase64(payload.filename, base64, mime)) { showMiniPopup(t('appName'), t('fileSavedToast') + ` (${payload.filename})`, 'info'); return true; } } catch (_) {}
      return false;
    };
    if (payload.binary) {
      if (global.BN_BRIDGE.isDesktop) {
        try { const res = await global.BN_BRIDGE.saveFileDialogBase64(payload.filename, payload.base64); if (res && res.saved) return; } catch (_) {}
      }
      if (androidSave(payload.base64, payload.mime)) return;
      downloadFile(payload.filename, payload.binary, payload.mime);
      return;
    }
    // Plain text exports keep the note's chosen encoding (ANSI / Windows-1254 / OEM 857) on desktop, Android and web
    const enc = (fmt === 'txt' || fmt === 'md' || !fmt) && note && note.encoding && note.encoding !== 'utf-8' ? note.encoding : undefined;
    if (global.BN_BRIDGE.isDesktop) {
      try { const res = await global.BN_BRIDGE.saveFileDialog(payload.filename, payload.content, enc); if (res && res.saved) return; } catch (_) {}
    }
    const E = global.BN_ENCODING;
    if (enc && E) {
      const bytes = E.encode(payload.content, enc);
      const mime = String(payload.mime || 'text/plain').split(';')[0];
      if (androidSave(E.toBase64(bytes), mime)) return;
      downloadFile(payload.filename, bytes, mime);
      return;
    }
    if (androidApi && E && androidSave(E.toBase64(E.encode(payload.content, 'utf-8')), String(payload.mime || 'text/plain').split(';')[0])) return;
    downloadFile(payload.filename, payload.content, payload.mime);
  }

  // ------------------------------------------------------------------------
  // Right-Click Context Menus, Icon Picker, Emoji Picker & Print Support
  // ------------------------------------------------------------------------
  function positionFixedPopover(el, left, top, fallbackW, fallbackH) {
    el.classList.add('open');
    const w = el.offsetWidth || fallbackW || 240;
    const h = el.offsetHeight || fallbackH || 240;
    const x = Math.max(8, Math.min(left, window.innerWidth - w - 10));
    const y = Math.max(8, Math.min(top, window.innerHeight - h - 10));
    el.style.left = x + 'px';
    el.style.top = y + 'px';
  }

  function closeIconPickerPopover() {
    const pop = $('iconPickerPopover');
    if (pop) pop.classList.remove('open');
  }

  function openIconPickerPopover(ev, currentIcon, onPick) {
    const pop = $('iconPickerPopover');
    if (!pop || !global.BN_ICONS) return;
    closeEmojiPickerPopover();
    const esc = global.BN_SEARCH.escapeHtml;
    const icons = global.BN_ICONS.SIMPLE_ICONS;
    const quickEmojis = global.BN_ICONS.QUICK_EMOJIS || [];

    pop.innerHTML =
      `<div class="picker-pop-head"><span class="picker-pop-title">${t('iconPickerTitle')}</span>` +
      `<div style="display:flex;gap:4px;align-items:center;">` +
      (currentIcon ? `<button type="button" class="bn-btn sm" id="iconPickerClearBtn">${t('iconRemove')}</button>` : '') +
      `<button type="button" class="icon-btn" id="iconPickerCloseBtn">✕</button></div></div>` +
      `<div class="icon-picker-grid">${icons.map((ic) => {
        const val = 'svg:' + ic.id;
        return `<button type="button" class="icon-pick-btn ${currentIcon === val ? 'active' : ''}" data-pick-icon="${val}" title="${esc(ic.label)}">${ic.svg}</button>`;
      }).join('')}</div>` +
      `<div class="picker-pop-sub">${t('iconQuickEmojis')}</div>` +
      `<div class="icon-picker-grid">${quickEmojis.map((em) =>
        `<button type="button" class="icon-pick-btn ${currentIcon === em ? 'active' : ''}" data-pick-icon="${esc(em)}">${esc(em)}</button>`
      ).join('')}</div>`;

    $('iconPickerCloseBtn').addEventListener('click', (e) => { e.stopPropagation(); closeIconPickerPopover(); });
    if ($('iconPickerClearBtn')) {
      $('iconPickerClearBtn').addEventListener('click', (e) => {
        e.stopPropagation(); closeIconPickerPopover(); onPick('');
      });
    }
    pop.querySelectorAll('[data-pick-icon]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const picked = b.getAttribute('data-pick-icon') || '';
        closeIconPickerPopover();
        onPick(picked);
      });
    });
    positionFixedPopover(pop, (ev && ev.clientX) || 120, (ev && ev.clientY) || 120, 256, 300);
  }

  function closeEmojiPickerPopover() {
    const pop = $('emojiPickerPopover');
    if (pop) pop.classList.remove('open');
    const tb = $('canvasTopbar');
    if (tb && tb.classList.contains('emoji-open')) { tb.classList.remove('emoji-open'); updateTopbarTitleBounds(); }
  }

  function toggleEmojiPickerPopover(anchorRect) {
    const pop = $('emojiPickerPopover');
    if (pop && pop.classList.contains('open')) { closeEmojiPickerPopover(); return; }
    openEmojiPickerPopover(anchorRect, null);
  }

  function insertEmojiIntoActiveTarget(emoji) {
    let target = (lastFocusedNoteInput && document.body.contains(lastFocusedNoteInput)) ? lastFocusedNoteInput : null;
    if (!target || target.offsetParent === null) target = $('richEditor') && $('richEditor').offsetParent !== null ? $('richEditor') : $('noteContentInput');
    if (!target) return;
    if (target.id === 'richEditor') {
      target.focus();
      const sel = document.getSelection();
      if (lastRichRange && target.contains(lastRichRange.startContainer)) { sel.removeAllRanges(); sel.addRange(lastRichRange); }
      document.execCommand('insertText', false, emoji);
      if (sel.rangeCount) lastRichRange = sel.getRangeAt(0).cloneRange();
      return;
    }
    if (target.id === 'noteContentInput' && global.BN_EDITOR && typeof global.BN_EDITOR.insertTextAtCursor === 'function') {
      global.BN_EDITOR.insertTextAtCursor(emoji);
      return;
    }
    const start = target.selectionStart != null ? target.selectionStart : target.value.length;
    const end = target.selectionEnd != null ? target.selectionEnd : start;
    target.value = target.value.slice(0, start) + emoji + target.value.slice(end);
    const nextPos = start + emoji.length;
    target.focus();
    try { target.setSelectionRange(nextPos, nextPos); } catch (_) {}
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function openEmojiPickerPopover(anchorRect, inserter) {
    const pop = $('emojiPickerPopover');
    if (!pop || !global.BN_ICONS) return;
    emojiOpenedAt = Date.now();
    // "/emoji" passes its own inserter, so the emoji lands where "/emoji" was typed (never in the title)
    emojiInserter = typeof inserter === 'function' ? inserter : null;
    closeContextMenu(); closeNoteIoMenu(); closeNoteStylePopover(); closeIconPickerPopover();
    const esc = global.BN_SEARCH.escapeHtml;
    const cats = global.BN_ICONS.EMOJI_CATEGORIES;

    pop.innerHTML =
      `<div class="picker-pop-head"><span class="picker-pop-title">😊 ${t('emojiPickerTitle')}</span><button type="button" class="icon-btn" id="emojiCloseBtn">✕</button></div>` +
      `<input id="emojiSearchInput" class="bn-input" placeholder="${esc(t('emojiSearchPh'))}" autocomplete="off" />` +
      `<div class="emoji-cat-tabs">${cats.map((c) => `<button type="button" class="emoji-cat-tab ${c.id === activeEmojiCategory ? 'active' : ''}" data-ecat="${c.id}">${c.icon}</button>`).join('')}</div>` +
      `<div id="emojiGridHost" class="emoji-grid"></div>`;

    const renderGrid = () => {
      const q = ($('emojiSearchInput') ? $('emojiSearchInput').value : '').trim().toLowerCase();
      let items;
      if (q) {
        items = [];
        cats.forEach((c) => c.items.forEach((it) => { if (it.k.includes(q) || it.ch.includes(q)) items.push(it); }));
      } else {
        const cur = cats.find((c) => c.id === activeEmojiCategory) || cats[0];
        items = cur.items;
      }
      const host = $('emojiGridHost');
      if (!host) return;
      host.innerHTML = items.map((it) => `<button type="button" class="emoji-btn" data-emoji-ch="${esc(it.ch)}">${esc(it.ch)}</button>`).join('');
      host.querySelectorAll('[data-emoji-ch]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          const ch = b.getAttribute('data-emoji-ch') || '';
          if (emojiInserter) emojiInserter(ch); else insertEmojiIntoActiveTarget(ch);
        });
      });
    };

    $('emojiCloseBtn').addEventListener('click', (e) => { e.stopPropagation(); closeEmojiPickerPopover(); });
    $('emojiSearchInput').addEventListener('input', renderGrid);
    pop.querySelectorAll('[data-ecat]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        activeEmojiCategory = b.getAttribute('data-ecat') || 'faces';
        pop.querySelectorAll('[data-ecat]').forEach((x) => x.classList.toggle('active', x === b));
        renderGrid();
      });
    });
    renderGrid();

    const tb = $('canvasTopbar');
    if (tb) { tb.classList.add('emoji-open'); updateTopbarTitleBounds(); }
    const rect = anchorRect || ($('btnInsertEmoji') ? $('btnInsertEmoji').getBoundingClientRect() : { left: window.innerWidth - 330, right: window.innerWidth - 20, top: 48, bottom: 52 });
    const left = (rect.right != null ? rect.right - 312 : rect.left);
    const top = (rect.bottom != null ? rect.bottom + 8 : rect.top + 8);
    positionFixedPopover(pop, left, top, 312, 320);
    setTimeout(() => { if ($('emojiSearchInput')) $('emojiSearchInput').focus(); }, 30);
  }

  function buildPrintSheetHtml(note) {
    const esc = global.BN_SEARCH.escapeHtml;
    const title = (note.title && note.title.trim()) || t('untitled');
    const iconHtml = (note.icon && !note.icon.startsWith('svg:')) ? esc(note.icon) + ' ' : '';
    const meta = `${t('noteCreatedLabel')}: ${formatNoteDateTime(note.createdAt)} · ${t('noteModifiedLabel')}: ${formatNoteDateTime(note.updatedAt)}`;
    const isCode = ['.bat', '.cmd', '.ps1', '.reg', '.json', '.xml'].includes((note.fileExt || '').toLowerCase());
    let gridsHtml = '';
    if (note.grid && Array.isArray(note.grid.sheets) && global.BN_OFFICE) {
      gridsHtml = note.grid.sheets.map((sh) => {
        const rows = sh.rows || [];
        let lastR = -1, lastC = -1;
        for (let r = 0; r < rows.length; r++) {
          for (let c = 0; c < (rows[r] || []).length; c++) {
            if (rows[r][c] !== '' && rows[r][c] != null) { if (r > lastR) lastR = r; if (c > lastC) lastC = c; }
          }
        }
        if (lastR < 0 || lastC < 0) return '';
        const trs = rows.slice(0, lastR + 1).map((row) =>
          `<tr>${row.slice(0, lastC + 1).map((cell) => `<td>${esc(global.BN_OFFICE.evalCellDisplay(cell, rows))}</td>`).join('')}</tr>`
        ).join('');
        return `<div class="print-grid-title">${esc(sh.name || 'Sheet')}</div><table class="print-grid"><tbody>${trs}</tbody></table>`;
      }).join('');
    }
    const mediaHtml = (note.media || []).filter((m) => m && m.dataUrl).map((m) => `<img src="${esc(m.dataUrl)}" alt="${esc(m.name || '')}" />`).join('');
    return `<h1 class="print-title">${iconHtml}${esc(title)}</h1>` +
      `<div class="print-meta">${esc(meta)}</div>` +
      (note.content ? `<div class="print-body ${isCode ? 'code' : ''}">${esc(note.content)}</div>` : '') +
      gridsHtml +
      (mediaHtml ? `<div class="print-media">${mediaHtml}</div>` : '');
  }

  function printNote(note) {
    if (!note) return;
    note = requirePlain(note);
    if (!note) return;
    const sheet = $('printSheet'); if (!sheet) return;
    sheet.innerHTML = buildPrintSheetHtml(note);
    const prevTitle = document.title;
    const cleanTitle = (note.title && note.title.trim()) || 'Byte Notes';
    document.title = cleanTitle;
    const cleanup = () => {
      document.title = prevTitle;
      sheet.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 60000);
    global.BN_BRIDGE.printCurrentDocument(cleanTitle);
  }

  function positionContextMenu(ev) {
    const menu = $('contextMenu');
    menu.classList.add('open');
    const st = safeInsetsPx.top || 0, sb = safeInsetsPx.bottom || 0, sl = safeInsetsPx.left || 0, sr = safeInsetsPx.right || 0;
    const availH = Math.max(120, window.innerHeight - st - sb - 20);
    menu.style.maxHeight = availH + 'px';
    const mw = menu.offsetWidth || 200, mh = Math.min(menu.offsetHeight || 220, availH);
    const x = Math.min(ev.clientX, window.innerWidth - sr - mw - 10);
    const y = Math.min(ev.clientY, window.innerHeight - sb - mh - 10);
    menu.style.left = Math.max(sl + 8, x) + 'px';
    menu.style.top = Math.max(st + 8, y) + 'px';
  }
  function closeContextMenu() { const m = $('contextMenu'); if (m) m.classList.remove('open'); }

  // Locked with a password that was not entered in this session (the note is not open)
  function lockedWithoutPassword(note) {
    if (!note || !isNoteLocked(note)) return false;
    const nl = NL();
    return !(nl && (nl.getPlain(note) || (nl.hasSession && nl.hasSession(note.id))));
  }
  function openNoteContextMenu(ev, noteId, fromTouchHold) {
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu(); closeIconPickerPopover(); closeNoteBgPickerPopover();
    if (!fromTouchHold && touchDragActive) return;
    const note = global.BN_STORAGE.getNoteById(noteId); if (!note) return;
    const ext = (note.fileExt || '').toLowerCase();
    const isScript = ['.bat', '.cmd', '.ps1'].includes(ext) && !!note.localFilePath;
    const isReg = ext === '.reg' && !!note.localFilePath;
    const anchorPos = { clientX: ev.clientX, clientY: ev.clientY };

    let html =
      `<button type="button" data-cact="pin">📌 ${note.pinned ? t('tooltipUnpin') : t('tooltipPin')}</button>` +
      `<button type="button" data-cact="ren">✏️ ${t('ctxRenameNote')}</button>` +
      `<button type="button" data-cact="icon">✨ ${note.icon ? t('ctxChangeIcon') : t('ctxSetIcon')}</button>` +
      `<button type="button" data-cact="bg"${styleLockedNote(note) ? ' class="ctx-disabled"' : ''}>🎨 ${t('ctxChangeBackground')}</button>` +
      `<button type="button" data-cact="cmp">⇄ ${t('ctxCompare')}</button>` +
      `<button type="button" data-cact="dup">📄 ${t('ctxDuplicate')}</button>` +
      `<button type="button" data-cact="ver">🕘 ${t('ctxVersions')}</button>` +
      `<button type="button" data-cact="arch">📦 ${note.archived ? t('ctxUnarchive') : t('ctxArchive')}</button>` +
      `<button type="button" data-cact="send">📤 ${t('ctxSend')}</button>` +
      `<button type="button" data-cact="share">🤝 ${t('shareNote')}</button>` +
      `<button type="button" data-cact="print">🖨️ ${t('ctxPrint')}</button>` +
      `<button type="button" data-cact="remind">⏰ ${t('ctxSetReminder')}</button>` +
      (global.BN_WIDGETS && global.BN_WIDGETS.isSupported()
        ? (() => {
            const hasW = !!(global.BN_WIDGETS.hasWidget && global.BN_WIDGETS.hasWidget(note.id));
            return `<button type="button" data-cact="widget">${hasW ? '🗑️ ' + t('widgetClose') : '🪟 ' + t('ctxAddWidget')}</button>`;
          })()
        : '') +
      (isNoteLocked(note) ? `<button type="button" data-cact="unlock">🔓 ${t('ctxUnlockRemove')}</button>`
        : (canLockNote(note) ? `<button type="button" data-cact="lock">🔒 ${t('ctxLockNote')}</button>` : '')) +
      `<div class="ctx-sep"></div>` +
      `<button type="button" data-cact="protdel" class="${note.protectDelete ? 'on' : ''}${note.protectDelete && lockedWithoutPassword(note) ? ' ctx-disabled' : ''}">${note.protectDelete ? '🔓 ' + t('ctxUnprotectDelete') : '🛡️ ' + t('ctxProtectDelete')}</button>` +
      `<button type="button" data-cact="protedit" class="${note.protectEdit ? 'on' : ''}${note.protectEdit && lockedWithoutPassword(note) ? ' ctx-disabled' : ''}">${note.protectEdit ? '✍️ ' + t('ctxUnprotectEdit') : '🔏 ' + t('ctxProtectEdit')}</button>` +
      colorSwatchesHtml(note.color, 'data-ncolor');

    if (isScript && global.BN_BRIDGE.isDesktop) {
      html += `<div class="ctx-sep"></div>` +
        `<button type="button" data-cact="ps1">⚡ ${t('ctxRunPs1')}</button>` +
        `<button type="button" data-cact="cmd">💻 ${t('ctxRunCmd')}</button>`;
    }
    if (isReg && global.BN_BRIDGE.isDesktop) {
      html += `<div class="ctx-sep"></div><button type="button" data-cact="reg">🛡 ${t('ctxRunReg')}</button>`;
    }
    if (note.localFilePath && global.BN_BRIDGE.isDesktop) {
      html += `<button type="button" data-cact="loc">📂 ${t('ctxOpenLocation')}</button>`;
    }
    html += `<div class="ctx-sep"></div><button type="button" class="danger${note.protectDelete ? ' ctx-disabled' : ''}" data-cact="del" title="${note.protectDelete ? global.BN_SEARCH.escapeHtml(t('noteDeleteProtected')) : ''}">🗑 ${t('ctxDelete')}</button>`;

    const menu = $('contextMenu');
    menu.innerHTML = html;
    menu.querySelectorAll('[data-ncolor]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeContextMenu();
        global.BN_STORAGE.updateNote(note.id, { color: cleanColor(b.getAttribute('data-ncolor')) });
        renderSidebar();
        scheduleEditSync();
        if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false);
      });
    });
    menu.querySelectorAll('[data-color-pick]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeContextMenu();
        openColorWheel(note.color, (hex) => { global.BN_STORAGE.updateNote(note.id, { color: hex }); renderSidebar(); scheduleEditSync(); if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false); });
      });
    });
    menu.querySelectorAll('[data-cact]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.getAttribute('data-cact');
        closeContextMenu();
        if (act === 'pin') {
          global.BN_STORAGE.updateNote(note.id, { pinned: !note.pinned });
          renderSidebar(); updateCanvasChips(); scheduleEditSync();
        }
        else if (act === 'ren') { if (!editBlocked(note)) openRenameNoteDialog(note); }
        else if (act === 'remind') { openReminderModal(note.id); }
        else if (act === 'icon') {
          openIconPickerPopover(anchorPos, note.icon || '', (picked) => {
            global.BN_STORAGE.updateNote(note.id, { icon: picked }, { silentTimestamp: true });
            renderSidebar();
            scheduleEditSync();
          });
        }
        else if (act === 'bg') {
          if (styleBlocked(note)) return;
          openNoteBgPickerPopover(anchorPos, note.id);
        }
        else if (act === 'cmp') {
          // Only the chosen note is placed on the left; the right side starts empty (no default notes)
          global.BN_STORAGE.createCompareJob({ kind: 'notes', leftNoteId: note.id, rightNoteId: '', title: `${note.title || t('untitled')} vs —` });
          showActiveCompare();
        }
        else if (act === 'dup') { global.BN_STORAGE.duplicateNote(note.id); renderSidebar(); loadActiveNoteIntoEditor(true); scheduleEditSync(); }
        else if (act === 'ver') openVersionsDialog(note.id);
        else if (act === 'arch') {
          const u = global.BN_STORAGE.toggleArchiveNote(note.id); renderSidebar(); loadActiveNoteIntoEditor(true);
          showMiniPopup(t('appName'), u && u.archived ? t('noteArchived') : t('noteUnarchived'), 'info'); scheduleEditSync();
        }
        else if (act === 'lock') openLockNoteDialog(note);
        else if (act === 'unlock') removeNoteLock(note);
        else if (act === 'send') openSendModal(note);
        else if (act === 'share') openShareNoteModal(note);
        else if (act === 'print') printNote(note);
        else if (act === 'widget') toggleNoteWidget(note.id);
        else if (act === 'ps1') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'powershell').catch((err) => showMiniPopup(t('appName'), err.message, 'error'));
        else if (act === 'cmd') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'cmd').catch((err) => showMiniPopup(t('appName'), err.message, 'error'));
        else if (act === 'reg') {
          openConfirmDialog({
            title: t('ctxConfirmRegTitle'), body: t('ctxConfirmRegBody', { name: note.title }),
            buttons: [{ label: t('cancel') }, { label: t('confirm'), variant: 'primary', onClick: () => global.BN_BRIDGE.runLocalScript(note.localFilePath, 'regedit').catch((err) => showMiniPopup(t('appName'), err.message, 'error')) }]
          });
        }
        else if (act === 'loc') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'reveal').catch(() => {});
        else if (act === 'protdel' || act === 'protedit') {
          const key = act === 'protdel' ? 'protectDelete' : 'protectEdit';
          const on = !note[key];
          // A locked note whose password was not entered this session: its protections cannot be turned off
          if (!on && lockedWithoutPassword(note)) { showMiniPopup(t('appName'), t('unlockNoteFirst'), 'info'); return; }
          // a normal (timestamped) update + own protection clock, so concurrent text edits cannot wipe it
          global.BN_STORAGE.updateNote(note.id, { [key]: on, protectAt: global.BN_STORAGE.laterThan(note.protectAt) });
          renderSidebar();
          const active = global.BN_STORAGE.getActiveNote();
          if (active && active.id === note.id) { applyNoteProtectionUi(active); renderInlineTagBar(); if (isNoteLocked(active) && NL() && NL().hasSession(active.id)) renderLockCountdownPill(active.id); if (key === 'protectEdit') renderNoteGrid(); }
          if (on) showMiniPopup(t('appName'), t(key === 'protectDelete' ? 'noteProtectDeleteOn' : 'noteProtectEditOn'), 'info');
          scheduleEditSync();
        }
        else if (act === 'del') { trashNoteByUser(note); }
      });
    });
    positionContextMenu(ev);
  }

  function openGroupContextMenu(ev, groupId, fromTouchHold) {
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu(); closeIconPickerPopover(); closeNoteBgPickerPopover();
    if (!fromTouchHold && touchDragActive) return;
    const grp = global.BN_STORAGE.getGroupById(groupId); if (!grp) return;
    const anchorPos = { clientX: ev.clientX, clientY: ev.clientY };
    let html =
      `<button type="button" data-gact="icon">✨ ${grp.icon ? t('ctxChangeIcon') : t('ctxSetIcon')}</button>` +
      `<button type="button" data-gact="sub">📁 ${t('ctxAddSubgroup')}</button>`;
    html += `<button type="button" data-gact="ren">✏️ ${t('ctxRenameGroup')}</button>`;
    html += colorSwatchesHtml(grp.color, 'data-gcolor');
    if (!grp.system) {
      html += `<div class="ctx-sep"></div><button type="button" class="danger" data-gact="del">🗑 ${t('ctxDeleteGroup')}</button>`;
    }
    const menu = $('contextMenu');
    menu.innerHTML = html;
    menu.querySelectorAll('[data-gcolor]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeContextMenu();
        global.BN_STORAGE.setGroupColor(groupId, cleanColor(b.getAttribute('data-gcolor')));
        renderSidebar();
        scheduleEditSync();
      });
    });
    menu.querySelectorAll('[data-color-pick]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeContextMenu();
        openColorWheel(grp.color, (hex) => { global.BN_STORAGE.setGroupColor(groupId, hex); renderSidebar(); scheduleEditSync(); });
      });
    });
    menu.querySelectorAll('[data-gact]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.getAttribute('data-gact');
        closeContextMenu();
        if (act === 'icon') {
          openIconPickerPopover(anchorPos, grp.icon || '', (picked) => {
            global.BN_STORAGE.setGroupIcon(groupId, picked);
            renderSidebar();
            scheduleEditSync();
          });
        }
        else if (act === 'sub') openCreateGroupDialog(groupId);
        else if (act === 'ren') openRenameGroupDialog(grp);
        else if (act === 'del') { global.BN_STORAGE.deleteGroup(groupId); renderSidebar(); updateCanvasChips(); scheduleEditSync(); }
      });
    });
    positionContextMenu(ev);
  }

  // Right-click on the Notes / Calendar / Compare section headers: change the section icon
  function openSectionIconMenu(ev, section) {
    if (Date.now() < suppressContextMenuUntil) { ev.preventDefault(); return; }
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu(); closeIconPickerPopover(); closeNoteBgPickerPopover();
    const anchorPos = { clientX: ev.clientX, clientY: ev.clientY };
    const menu = $('contextMenu');
    menu.innerHTML = `<button type="button" data-csact="icon">✨ ${t('ctxChangeIcon')}</button>`;
    menu.querySelector('[data-csact="icon"]').addEventListener('click', (e) => {
      e.stopPropagation();
      closeContextMenu();
      openIconPickerPopover(anchorPos, global.BN_STORAGE.getSectionIcon(section), (picked) => {
        global.BN_STORAGE.setSectionIcon(section, picked);
        renderSidebar();
      });
    });
    positionContextMenu(ev);
  }

  function openCompareJobContextMenu(ev, jobId) {
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu(); closeIconPickerPopover(); closeNoteBgPickerPopover();
    const job = (global.BN_STORAGE.getState().compareJobs || []).find((j) => j.id === jobId);
    if (!job) return;
    const anchorPos = { clientX: ev.clientX, clientY: ev.clientY };
    const menu = $('contextMenu');
    menu.innerHTML =
      `<button type="button" data-cjact="icon">✨ ${job.icon ? t('ctxChangeIcon') : t('ctxSetIcon')}</button>` +
      `<button type="button" data-cjact="ren">✏️ ${t('ctxRenameCompare')}</button>` +
      `<div class="ctx-sep"></div>` +
      `<button type="button" class="danger" data-cjact="close">✕ ${t('ctxCloseCompare')}</button>`;
    menu.querySelectorAll('[data-cjact]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.getAttribute('data-cjact');
        closeContextMenu();
        if (act === 'icon') {
          openIconPickerPopover(anchorPos, job.icon || '', (picked) => {
            global.BN_STORAGE.setCompareJobIcon(jobId, picked);
            renderSidebar();
          });
        } else if (act === 'ren') {
          openRenameCompareDialog(job);
        } else if (act === 'close') {
          global.BN_STORAGE.closeCompareJob(jobId);
          renderSidebar(); renderActiveWorkspace(false);
        }
      });
    });
    positionContextMenu(ev);
  }

  function openRenameCompareDialog(job) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('ctxRenameCompare')}</h3><button type="button" class="icon-btn" id="btnCloseRenCmp">✕</button></div><div class="modal-body"><input id="renCmpInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(job.title || '')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRenCmp">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRenCmp">${t('save')}</button></div></div>`;
    const commit = () => {
      const v = $('renCmpInput').value.trim();
      if (v) { global.BN_STORAGE.renameCompareJob(job.id, v); renderSidebar(); }
      closeModal('confirmModal');
    };
    $('btnCloseRenCmp').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelRenCmp').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveRenCmp').addEventListener('click', commit);
    $('renCmpInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
    openModal('confirmModal'); setTimeout(() => { $('renCmpInput').focus(); $('renCmpInput').select(); }, 40);
  }

  // ---- Version history (right-click > View Previous Version) ------------------------------------------
  function versionStamp(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso || '');
    const p = (x) => String(x).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function versionPreviewHtml(v) {
    const esc = global.BN_SEARCH.escapeHtml;
    if (typeof v.content === 'string' && v.content.startsWith('BNENC1:')) return `<div class="ver-locked">🔒 ${esc(t('verLocked'))}</div>`;
    let html = `<div class="ver-prev-title">${esc(v.title || t('untitled'))}</div>`;
    const mCount = Array.isArray(v.media) ? v.media.length : 0;
    const aCount = Array.isArray(v.attachments) ? v.attachments.length : 0;
    if (mCount || aCount) {
      const badges = [];
      if (mCount) badges.push(`🖼️ ${mCount}`);
      if (aCount) badges.push(`📎 ${aCount} (${v.attachments.map((a) => a.name).filter(Boolean).slice(0, 3).join(', ')})`);
      html += `<div class="ver-prev-meta" style="font-size:12px;opacity:0.78;margin-bottom:8px;">${esc(badges.join(' · '))}</div>`;
    }
    if (v.grid && Array.isArray(v.grid.sheets) && v.grid.sheets.length) {
      const sh = v.grid.sheets[Math.min(v.grid.activeSheet || 0, v.grid.sheets.length - 1)] || v.grid.sheets[0];
      const rows = (sh.rows || []).slice(0, 200);
      html += `<div class="ver-prev-grid"><table>${rows.map((r) => `<tr>${(r || []).slice(0, 30).map((c) => `<td>${esc(String(c == null ? '' : c))}</td>`).join('')}</tr>`).join('')}</table></div>`;
    }
    if (v.content) html += `<pre class="ver-prev-text">${esc(v.content)}</pre>`;
    return html;
  }
  function openVersionsDialog(noteId) {
    const S = global.BN_STORAGE, esc = global.BN_SEARCH.escapeHtml;
    const note = S.getNoteById(noteId);
    if (!note) return;
    const list = S.getNoteVersions(note.id);
    const host = $('confirmModal');
    const items = list.map((v, i) => {
      const size = v.grid ? t('verTableRows', { n: ((v.grid.sheets && v.grid.sheets[0] && v.grid.sheets[0].rows) || []).length }) : t('verChars', { n: (v.content || '').length });
      const first = String(v.content || '').startsWith('BNENC1:') ? '🔒' : (String(v.content || '').split('\n').find((l) => l.trim()) || v.title || '').slice(0, 60);
      return `<button type="button" class="ver-item${i === 0 ? ' active' : ''}" data-ver="${i}"><span class="ver-when">${esc(versionStamp(v.at))}</span><span class="ver-meta">${esc(size)}</span><span class="ver-first">${esc(first)}</span></button>`;
    }).join('');
    host.innerHTML = `<div class="modal-dialog versions-dialog"><div class="modal-header"><h3 class="modal-title">🕘 ${esc(t('verTitle'))} — ${esc(note.title || t('untitled'))}</h3><button type="button" class="icon-btn" id="btnCloseVer">✕</button></div>` +
      `<div class="modal-body">${list.length ? `<div class="ver-wrap"><div class="ver-list" id="verList">${items}</div><div class="ver-preview" id="verPreview"></div></div>` : `<p class="ver-empty">${esc(t('verEmpty'))}</p>`}</div>` +
      `<div class="modal-footer"><button type="button" class="bn-btn" id="btnVerClose">${esc(t('verClose'))}</button>${list.length ? `<button type="button" class="bn-btn primary" id="btnVerRestore">${esc(t('verRestore'))}</button>` : ''}</div></div>`;
    let sel = 0;
    const show = () => {
      const pv = $('verPreview'); if (pv) { pv.innerHTML = versionPreviewHtml(list[sel]); pv.scrollTop = 0; }
      host.querySelectorAll('.ver-item').forEach((b) => b.classList.toggle('active', Number(b.getAttribute('data-ver')) === sel));
    };
    host.querySelectorAll('.ver-item').forEach((b) => b.addEventListener('click', () => { sel = Number(b.getAttribute('data-ver')) || 0; show(); }));
    $('btnCloseVer').addEventListener('click', () => closeModal('confirmModal'));
    $('btnVerClose').addEventListener('click', () => closeModal('confirmModal'));
    if (list.length) {
      show();
      $('btnVerRestore').addEventListener('click', () => {
        const v = list[sel];
        closeModal('confirmModal');
        openConfirmDialog({
          title: t('verRestoreTitle'), body: t('verRestoreBody'),
          buttons: [
            { label: t('cancel'), onClick: () => openVersionsDialog(note.id) },
            { label: t('verCopy'), onClick: () => restoreVersionAs(note.id, v, 'copy') },
            { label: t('verOverwrite'), variant: 'primary', onClick: () => restoreVersionAs(note.id, v, 'overwrite') }
          ]
        });
      });
    }
    openModal('confirmModal');
  }
  function restoreVersionAs(noteId, v, mode) {
    const S = global.BN_STORAGE;
    const note = S.getNoteById(noteId);
    if (!note) return;
    if (mode === 'overwrite') {
      if (editBlocked(note)) return;
      const res = S.restoreNoteVersion(note.id, v.at, 'overwrite');
      if (!res) return;
      const active = S.getActiveNote();
      if (active && active.id === note.id) loadActiveNoteIntoEditor(true);
      renderSidebar(); updateCanvasChips(); scheduleEditSync();
      if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false);
      const needsDrive = (res.media || []).some((m) => m.driveFileId && !m.dataUrl) || (res.attachments || []).some((a) => a.driveFileId && !a.dataUrl);
      if (needsDrive) runFullSync(false, { background: true, force: true });
      showMiniPopup(t('appName'), t('verRestored'), 'info');
      return;
    }
    // "Note name - date time" (the time of the restored version)
    const copy = S.restoreNoteVersion(note.id, v.at, 'copy', `${(note.title || v.title || t('untitled')).trim()} - ${versionStamp(v.at)}`);
    if (!copy) return;
    renderSidebar(); loadActiveNoteIntoEditor(true); scheduleEditSync();
    const copyNeedsDrive = (copy.media || []).some((m) => m.driveFileId && !m.dataUrl) || (copy.attachments || []).some((a) => a.driveFileId && !a.dataUrl);
    if (copyNeedsDrive) runFullSync(false, { background: true, force: true });
    if (isPhoneLayout() && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
    showMiniPopup(t('appName'), t('verCopied'), 'info');
  }

  function openRenameNoteDialog(note) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('renameNoteTitle')}</h3><button type="button" class="icon-btn" id="btnCloseRenNote">✕</button></div><div class="modal-body"><input id="renNoteInput" class="bn-input" placeholder="${t('renameNotePlaceholder')}" value="${global.BN_SEARCH.escapeHtml(note.title || '')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRenNote">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRenNote">${t('save')}</button></div></div>`;
    const commit = () => {
      const v = $('renNoteInput').value.trim();
      if (editBlocked(note)) { closeModal('confirmModal'); return; }
      global.BN_STORAGE.updateNote(note.id, { title: v });
      const active = global.BN_STORAGE.getActiveNote();
      if (active && active.id === note.id) { $('noteTitleInput').value = v; updateCanvasChips(); updateCanvasDates(); }
      renderSidebar(); scheduleEditSync(); closeModal('confirmModal');
    };
    $('btnCloseRenNote').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelRenNote').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveRenNote').addEventListener('click', commit);
    $('renNoteInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
    openModal('confirmModal'); setTimeout(() => { $('renNoteInput').focus(); $('renNoteInput').select(); }, 40);
  }

  function openCreateGroupDialog(parentId) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${parentId ? t('ctxAddSubgroup') : t('newGroup')}</h3><button type="button" class="icon-btn" id="btnCloseGrpDlg">✕</button></div><div class="modal-body"><input id="grpNameInput" class="bn-input" placeholder="${t('groupNamePlaceholder')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelGrp">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveGrp">${t('save')}</button></div></div>`;
    const commit = () => { const v = $('grpNameInput').value.trim(); if (v) { global.BN_STORAGE.createGroup(v, parentId); renderSidebar(); scheduleEditSync(); } closeModal('confirmModal'); };
    $('btnCloseGrpDlg').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelGrp').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveGrp').addEventListener('click', commit);
    $('grpNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
    openModal('confirmModal'); setTimeout(() => $('grpNameInput').focus(), 40);
  }

  function openRenameGroupDialog(grp) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('ctxRenameGroup')}</h3><button type="button" class="icon-btn" id="btnCloseGrpDlg">✕</button></div><div class="modal-body"><input id="grpNameInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(groupLabel(grp))}" placeholder="${global.BN_SEARCH.escapeHtml(grp.system ? t('folderDefault') : '')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelGrp">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveGrp">${t('save')}</button></div></div>`;
    const commit = () => { let v = $('grpNameInput').value.trim(); if (grp.system && v === t('folderDefault') && !grp.name) v = ''; if (v || grp.system) { global.BN_STORAGE.renameGroup(grp.id, v); renderSidebar(); updateCanvasChips(); scheduleEditSync(); } closeModal('confirmModal'); };
    $('btnCloseGrpDlg').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelGrp').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveGrp').addEventListener('click', commit);
    $('grpNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
    openModal('confirmModal'); setTimeout(() => { $('grpNameInput').focus(); $('grpNameInput').select(); }, 40);
  }

  function openGroupPickerDialog() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    const groups = global.BN_STORAGE.getState().groups;
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('folderModalTitle')}</h3><button type="button" class="icon-btn" id="btnCloseFolderDlg">✕</button></div><div class="modal-body"><div style="display:flex;flex-wrap:wrap;gap:6px;">${groups.map((g) => `<button type="button" class="bn-btn sm ${note.groupId === g.id ? 'primary' : ''}" data-pick-grp="${global.BN_SEARCH.escapeHtml(g.id)}">${global.BN_SEARCH.escapeHtml(groupLabel(g))}</button>`).join('')}</div><div style="display:flex;gap:8px;margin-top:6px;"><input id="newFolderNameInput" class="bn-input" style="flex:1;" placeholder="${t('folderNamePlaceholder')}" /><button type="button" class="bn-btn primary sm" id="btnCreateFolder">${t('newFolder')}</button></div></div></div>`;
    const moveTo = (gid) => {
      const movedFromCloud = global.BN_STORAGE.moveNoteToGroup(note.id, gid);
      if (movedFromCloud) showMiniPopup(t('appName'), t('localFileMovedToast'), 'info');
      scheduleEditSync();
      renderSidebar(); updateCanvasChips(); renderInlineTagBar(); closeModal('confirmModal');
    };
    $('btnCloseFolderDlg').addEventListener('click', () => closeModal('confirmModal'));
    host.querySelectorAll('[data-pick-grp]').forEach((b) => b.addEventListener('click', () => moveTo(b.getAttribute('data-pick-grp'))));
    const createAndMove = () => { const v = $('newFolderNameInput').value.trim(); if (!v) return; const g = global.BN_STORAGE.createGroup(v, null); if (g) moveTo(g.id); };
    $('btnCreateFolder').addEventListener('click', createAndMove);
    $('newFolderNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') createAndMove(); });
    openModal('confirmModal'); setTimeout(() => $('newFolderNameInput').focus(), 40);
  }

  function buildEmailUrl(note, emailCfg) {
    const cfg = Object.assign({ provider: 'gmail', customUrl: '', mode: 'text', format: 'txt', defaultTo: '' }, emailCfg || {});
    const prov = EMAIL_PROVIDERS.find((p) => p.id === cfg.provider) || EMAIL_PROVIDERS[0];
    let tpl = prov.id === 'custom' ? String(cfg.customUrl || '').trim() : prov.url;
    if (!tpl) tpl = EMAIL_PROVIDERS[0].url;
    if (!/^(https?:|mailto:)/i.test(tpl)) tpl = 'https://' + tpl;

    const subject = note.title || 'Byte Notes';
    const gridText = (note.grid && global.BN_OFFICE) ? global.BN_OFFICE.gridToPlainText(note.grid) : '';
    const fullBody = [note.content || '', gridText].filter(Boolean).join('\n\n');
    const urlBody = cfg.mode === 'attachment' ? '' : fullBody.slice(0, 1600);
    const to = cfg.defaultTo || '';

    const url = tpl
      .replace(/\{to\}/g, encodeURIComponent(to))
      .replace(/\{subject\}/g, encodeURIComponent(subject))
      .replace(/\{body\}/g, encodeURIComponent(urlBody));
    return { url, subject, fullBody, providerLabel: prov.id === 'custom' ? (cfg.customUrl || 'Custom') : t(prov.labelKey) };
  }

  async function sendNoteViaEmail(note) {
    const state = global.BN_STORAGE.getState();
    const emailCfg = state.settings.email || { provider: 'gmail', customUrl: '', mode: 'text', format: 'txt', defaultTo: '' };
    const built = buildEmailUrl(note, emailCfg);

    if (emailCfg.mode === 'attachment') {
      const payload = buildExportPayload(note, emailCfg.format || 'txt');
      if (global.BN_BRIDGE.isDesktop) {
        try {
          await global.BN_BRIDGE.prepareEmailSend({
            url: built.url,
            mode: 'attachment',
            clipboardText: '',
            filename: payload.filename,
            fileContent: payload.content || '',
            fileBase64: payload.base64 || ''
          });
          showMiniPopup(t('appName'), t('emailOpenedAttachDesktopToast', { site: built.providerLabel, file: payload.filename }), 'info');
          return;
        } catch (_) {}
      }
      downloadFile(payload.filename, payload.binary || payload.content || '', payload.mime);
      if (built.url.startsWith('mailto:')) window.location.href = built.url;
      else window.open(built.url, '_blank', 'noopener');
      showMiniPopup(t('appName'), t('emailOpenedAttachWebToast', { site: built.providerLabel, file: payload.filename }), 'info');
      return;
    }

    // Mode: Paste as Text
    if (global.BN_BRIDGE.isDesktop) {
      try {
        await global.BN_BRIDGE.prepareEmailSend({
          url: built.url,
          mode: 'text',
          clipboardText: built.fullBody,
          filename: '',
          fileContent: '',
          fileBase64: ''
        });
        showMiniPopup(t('appName'), t('emailOpenedTextToast', { site: built.providerLabel }), 'info');
        return;
      } catch (_) {}
    }
    try { await navigator.clipboard.writeText(built.fullBody); } catch (_) {}
    if (built.url.startsWith('mailto:')) window.location.href = built.url;
    else window.open(built.url, '_blank', 'noopener');
    showMiniPopup(t('appName'), t('emailOpenedTextToast', { site: built.providerLabel }), 'info');
  }

  function openSendModal(note) {
    note = requirePlain(note);
    if (!note) return;
    const host = $('confirmModal');
    const canNativeShare = global.BN_BRIDGE.isAndroid || typeof navigator.share === 'function';
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">📤 ${t('sendTitle')}</h3><button type="button" class="icon-btn" id="btnCloseSend">✕</button></div><div class="modal-body"><div class="send-grid">` +
      (canNativeShare ? `<button type="button" class="bn-btn primary" id="btnSendNative">📱 ${t('sendShareNative')}</button>` : '') +
      `<button type="button" class="bn-btn" id="btnSendCopyText">📋 ${t('sendCopyText')}</button>` +
      `<button type="button" class="bn-btn" id="btnSendEmail">✉️ ${t('sendEmail')}</button>` +
      `<button type="button" class="bn-btn" id="btnSendSaveFile">💾 ${t('sendSaveFile')}</button>` +
      `</div><div style="display:flex;justify-content:flex-end;"><button type="button" class="bn-btn sm" id="btnConfigureEmailFromSend">⚙️ ${t('emailConfigureBtn')}</button></div></div></div>`;

    $('btnCloseSend').addEventListener('click', () => closeModal('confirmModal'));
    if ($('btnSendNative')) {
      $('btnSendNative').addEventListener('click', async () => {
        closeModal('confirmModal');
        if (global.BN_BRIDGE.shareNoteAndroid(note.title || 'Byte Notes', note.content || '')) return;
        if (typeof navigator.share === 'function') {
          try { await navigator.share({ title: note.title || 'Byte Notes', text: note.content || '' }); } catch (_) {}
        }
      });
    }
    $('btnSendCopyText').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText((note.title ? note.title + '\n\n' : '') + (note.content || '')); } catch (_) {}
      closeModal('confirmModal'); showMiniPopup(t('appName'), t('copiedToast'), 'info');
    });
    $('btnSendEmail').addEventListener('click', async () => {
      closeModal('confirmModal');
      await sendNoteViaEmail(note);
    });
    $('btnSendSaveFile').addEventListener('click', async () => { closeModal('confirmModal'); await exportSingleNote(note, 'md'); });
    $('btnConfigureEmailFromSend').addEventListener('click', () => { closeModal('confirmModal'); openSettingsModal('general'); });
    openModal('confirmModal');
  }

  // ------------------------------------------------------------------------
  // Sync Orchestration & Auto-Dismissing Mini Popup
  // ------------------------------------------------------------------------
  // Local / Sync status pill: visible for 1 minute after launch and after every sync, then fades out.
  // Errors stay visible until the next successful sync.
  const STATUS_PILL_VISIBLE_MS = 60 * 1000;
  let statusPillTimer = null, statusPillShownOnce = false;
  function revealSyncStatusPill(mode) {
    const pill = $('syncStatusPill'); if (!pill) return;
    pill.classList.remove('auto-hidden');
    if (statusPillTimer) { clearTimeout(statusPillTimer); statusPillTimer = null; }
    if (mode === 'syncing' || mode === 'error') return;
    statusPillTimer = setTimeout(() => { statusPillTimer = null; pill.classList.add('auto-hidden'); }, STATUS_PILL_VISIBLE_MS);
  }

  function updateSyncStatusUI(stateOverride) {
    const state = global.BN_STORAGE.getState();
    const isConnected = state.mode === 'sync' && !!state.google.accessToken;
    const mode = stateOverride || (isSyncing ? 'syncing' : isConnected ? 'synced' : 'local');
    $('syncStatusDot').className = 'status-dot ' + mode;
    if (stateOverride || !statusPillShownOnce) { statusPillShownOnce = true; revealSyncStatusPill(mode); }
    let label = t('modeLocal');
    if (mode === 'syncing') label = t('modeSyncing');
    else if (mode === 'error') label = t('modeSyncError');
    else if (mode === 'synced') {
      const ts = state.google.lastSyncAt ? Date.parse(state.google.lastSyncAt) : 0;
      if (ts) {
        const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
        label = mins < 1 ? t('lastSyncedJustNow') : t('lastSyncedMinsAgo', { mins });
      } else {
        label = t('modeSync');
      }
    }
    $('syncStatusLabel').textContent = label;
    updateWebCookieBanner();
  }

  // Touch sliders (all range inputs): the slider takes over only after a short hold, so a scroll that starts on it
  // never changes a value; each step ticks with a light vibration; moving the finger away above or below the slider
  // makes it finer (½, ¼, 1/10 of the normal speed). A quick tap still jumps to the tapped point.
  function hapticFeedback(kind) { try { if (global.BN_BRIDGE && global.BN_BRIDGE.haptic) global.BN_BRIDGE.haptic(kind); } catch (_) {} }
  // Touch screens: every tapped button, tab, chip, menu item or switch gives a very light tick
  // (only real finger taps: a scroll over a button or a mouse click gives none)
  function initTapHaptics() {
    const TAP_SEL = 'button, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], a[href], ' +
      'input[type="checkbox"], input[type="radio"], select, summary, label.switch, .note-item, .settings-nav-btn, .context-menu-item, .slash-item';
    let touchAt = 0;
    document.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') touchAt = Date.now(); }, true);
    document.addEventListener('click', (e) => {
      if (!touchAt || Date.now() - touchAt > 1200) return;
      const el = e.target && e.target.closest ? e.target.closest(TAP_SEL) : null;
      if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      hapticFeedback('tick');
    }, true);
  }

  function initTouchSliders() {
    const HOLD_MS = 140, SLOP = 9;
    let g = null, bubble = null, clearTimer = 0;
    const num = (v, d) => { const n = parseFloat(v); return isNaN(n) ? d : n; };
    const bounds = (el) => ({ min: num(el.min, 0), max: num(el.max, 100), step: el.step === 'any' ? 0 : num(el.step, 1) });
    const fineScale = (dist) => (dist < 48 ? 1 : dist < 110 ? 0.5 : dist < 180 ? 0.25 : 0.1);
    const FINE_LABEL = { 0.5: '½×', 0.25: '¼×', 0.1: '⅒×' };
    const setVal = (el, raw) => {
      const b = bounds(el);
      let c = Math.min(b.max, Math.max(b.min, raw));
      if (b.step > 0) c = Math.min(b.max, b.min + Math.round((c - b.min) / b.step) * b.step);
      const dec = b.step > 0 ? (String(el.step).split('.')[1] || '').length : 4;
      const s = String(Number(c.toFixed(dec)));
      if (Math.abs(num(el.value, NaN) - Number(s)) < 1e-9) return false;
      g.cur = s; g.own = true;
      el.value = s;
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } finally { if (g) g.own = false; }
      return true;
    };
    const fire = (el, type) => { if (!g) return; g.own = true; try { el.dispatchEvent(new Event(type, { bubbles: true })); } finally { if (g) g.own = false; } };
    const showBubble = (el, scale) => {
      if (scale >= 1) { if (bubble) bubble.classList.remove('show'); return; }
      if (!bubble) { bubble = document.createElement('div'); bubble.className = 'bn-range-fine'; document.body.appendChild(bubble); }
      const r = el.getBoundingClientRect(), b = bounds(el);
      const frac = b.max > b.min ? (num(el.value, b.min) - b.min) / (b.max - b.min) : 0;
      bubble.textContent = t('sliderFine', { x: FINE_LABEL[scale] || '' });
      bubble.style.left = Math.round(r.left + 9 + frac * Math.max(0, r.width - 18)) + 'px';
      bubble.style.top = Math.round(r.top - 8) + 'px';
      bubble.classList.add('show');
    };
    // Native slider moves during a gesture are undone: only the values set here count
    const guard = (e) => {
      if (!g || e.target !== g.el || g.own) return;
      e.stopImmediatePropagation();
      g.el.value = g.cur;
    };
    document.addEventListener('input', guard, true);
    document.addEventListener('change', guard, true);
    const activate = () => {
      if (!g || g.active || g.scroll) return;
      g.active = true; g.lastX = g.x; g.acc = num(g.cur, 0);
      g.el.classList.add('bn-range-active');
      hapticFeedback('grab');
    };
    const finish = (cancelled) => {
      if (!g || g.ended) return;
      const s = g; s.ended = true;
      clearTimeout(s.timer);
      if (!s.active && !s.scroll && !s.moved && !cancelled && Date.now() - s.t0 < 600) {
        // a plain tap: jump to the tapped point, like a normal slider
        const r = s.el.getBoundingClientRect(), b = bounds(s.el);
        const frac = Math.min(1, Math.max(0, (s.x - r.left - 9) / Math.max(1, r.width - 18)));
        if (setVal(s.el, b.min + frac * (b.max - b.min))) { hapticFeedback('tick'); fire(s.el, 'change'); }
      } else if (s.active) fire(s.el, 'change');
      s.el.classList.remove('bn-range-active');
      if (bubble) bubble.classList.remove('show');
      // the guard stays a moment longer: the browser's own late slider events after the finger lifts are undone too
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => { if (g === s) g = null; }, 350);
    };
    document.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) { if (g) finish(true); return; }
      const el = e.target && e.target.closest ? e.target.closest('input[type="range"]') : null;
      if (!el || el.disabled) return;
      clearTimeout(clearTimer);
      const pt = e.touches[0];
      g = { el, x0: pt.clientX, y0: pt.clientY, x: pt.clientX, y: pt.clientY, lastX: pt.clientX, cur: el.value, acc: num(el.value, 0), active: false, scroll: false, moved: false, own: false, ended: false, t0: Date.now() };
      g.timer = setTimeout(activate, HOLD_MS);
    }, { capture: true, passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!g || g.ended || !e.touches || e.touches.length !== 1) return;
      const pt = e.touches[0];
      g.x = pt.clientX; g.y = pt.clientY;
      const dx = pt.clientX - g.x0, dy = pt.clientY - g.y0;
      if (!g.active) {
        if (g.scroll) return;
        // mostly up/down before the hold ended: this is a page scroll, the slider stays where it was
        if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) { g.scroll = true; clearTimeout(g.timer); return; }
        if (Math.abs(dx) > SLOP) { g.moved = true; if (e.cancelable) e.preventDefault(); }
        return;
      }
      if (e.cancelable) e.preventDefault();
      const r = g.el.getBoundingClientRect(), b = bounds(g.el);
      const scale = fineScale(Math.abs(pt.clientY - (r.top + r.height / 2)));
      g.acc = Math.min(b.max, Math.max(b.min, g.acc + ((pt.clientX - g.lastX) / Math.max(40, r.width - 18)) * (b.max - b.min) * scale));
      g.lastX = pt.clientX;
      if (setVal(g.el, g.acc)) hapticFeedback('tick');
      showBubble(g.el, scale);
    }, { capture: true, passive: false });
    document.addEventListener('touchend', () => finish(false), { capture: true, passive: true });
    document.addEventListener('touchcancel', () => finish(true), { capture: true, passive: true });
  }

  function initPullToRefresh() {
    if (ptrBound) return;
    ptrBound = true;
    let ind = $('ptrIndicator');
    if (!ind) {
      ind = document.createElement('div');
      ind.id = 'ptrIndicator';
      ind.className = 'ptr-indicator';
      ind.setAttribute('aria-hidden', 'true');
      ind.innerHTML = '<span class="ptr-spinner"></span><span class="ptr-label"></span>';
      document.body.appendChild(ind);
    }
    const labelEl = ind.querySelector('.ptr-label');
    const THRESHOLD = 58;
    let pulling = false, startX = 0, startY = 0, damped = 0;

    const attach = (el, scrollResolver) => {
      if (!el) return;
      el.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) return;
        if (document.querySelector('.modal-backdrop.open')) return;
        const scroller = scrollResolver();
        if (scroller && scroller.scrollTop > 0) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        pulling = true;
        damped = 0;
      }, { passive: true });

      el.addEventListener('touchmove', (e) => {
        if (!pulling || !e.touches || e.touches.length !== 1) return;
        if (touchDragActive) { pulling = false; damped = 0; ind.classList.remove('visible', 'ready'); return; }
        const scroller = scrollResolver();
        if (scroller && scroller.scrollTop > 0) { pulling = false; return; }
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        if (dy <= 0 || dy <= Math.abs(dx) * 1.4) {
          if (damped > 0) { damped = 0; ind.classList.remove('visible', 'ready'); }
          return;
        }
        damped = Math.min(84, dy * 0.45);
        ind.classList.add('visible');
        ind.classList.remove('refreshing');
        ind.classList.toggle('ready', damped >= THRESHOLD);
        ind.style.transform = `translate(-50%, ${Math.round(damped - 28)}px)`;
        if (labelEl) labelEl.textContent = damped >= THRESHOLD ? t('ptrRelease') : t('ptrPull');
      }, { passive: true });

      const finish = async () => {
        if (!pulling) return;
        pulling = false;
        const shouldRefresh = damped >= THRESHOLD;
        damped = 0;
        if (!shouldRefresh) {
          ind.classList.remove('visible', 'ready', 'refreshing');
          ind.style.transform = 'translate(-50%, -28px)';
          return;
        }
        ind.classList.add('visible', 'refreshing');
        ind.classList.remove('ready');
        ind.style.transform = 'translate(-50%, 6px)';
        if (labelEl) labelEl.textContent = t('ptrRefreshing');
        try {
          const st = global.BN_STORAGE.getState();
          if (st.mode === 'sync' && st.google && st.google.accessToken) {
            await runFullSync(true, { force: true });
          } else {
            renderSidebar();
            loadActiveNoteIntoEditor(false);
            showMiniPopup(t('appName'), t('ptrRefreshedLocal'), 'info');
          }
        } finally {
          setTimeout(() => {
            ind.classList.remove('visible', 'ready', 'refreshing');
            ind.style.transform = 'translate(-50%, -28px)';
          }, 260);
        }
      };
      el.addEventListener('touchend', finish, { passive: true });
      el.addEventListener('touchcancel', finish, { passive: true });
    };

    attach($('editorScroll'), () => $('editorScroll'));
    attach($('sidebar'), () => $('sidebarTree') || $('sidebar'));
  }

  function initMobileEdgeSwipe() {
    if (swipeBound) return;
    swipeBound = true;
    // The very screen edge belongs to the phone's own "back" gesture (Android gesture navigation and mobile
    // Chrome swallow it), so a swipe to the right that starts anywhere in the left 45% of the screen opens the
    // sidebar, and a swipe to the left anywhere closes it.
    // On a phone (overlay sidebar) the sidebar follows the finger 1:1 and settles quickly on release, decided by
    // distance or flick speed, like the system back gesture. Once a sideways drag is recognised the page may
    // not scroll or cancel it any more (preventDefault), so it works over every row: notes, groups, sections.
    let tracking = false, startX = 0, startY = 0, startT = 0, wasCollapsed = false, edgeOnly = false;
    let mode = null; // null = undecided, 'drag' = sidebar follows the finger, 'none' = not ours
    let sbW = 276, lastX = 0, lastT = 0, velX = 0, settleTimer = 0, lastSwipeDoneAt = 0, lastRejectedAt = 0;
    let pendStartX = 0, pendY = 0, scrollEl = null, scrollTop0 = 0;
    const SWIPE_EXCLUDE = '#noteTitleInput, .note-title-input, .bn-voice-card, .bn-draw-card, .bn-draw-canvas, .bn-block-card, .link-card, .link-overlay, .grid-table-wrap, .note-grid-section, .bn-grid-scroll, .cmp-grid-wrap, .note-media-item, .rich-format-bar, input[type="range"], .context-menu, .bn-timeline-card, .bn-timeline-layer, .bn-tl-resize, .bn-tl-resize-handle, .bn-todo-card, .timeline-line-mask, .slash-menu, .cmd-pill-wrap, .weather-chip-wrap';
    const SWIPE_MS = 190, SWIPE_EASE = 'cubic-bezier(0.2, 0.9, 0.25, 1)';
    const overlayMode = () => window.innerWidth <= 768;
    const hiddenX = () => -(sbW + 20);
    const sidebarEl = () => $('sidebar');
    const scrimEl = () => $('mobileSidebarScrim');
    const selectionBlocks = () => {
      const ta = $('noteContentInput');
      if (ta && document.activeElement === ta && ta.selectionStart !== ta.selectionEnd) return true;
      const sel = document.getSelection && document.getSelection();
      return !!(sel && !sel.isCollapsed && String(sel).length);
    };
    const setPos = (x, animate) => {
      const sb = sidebarEl(), sc = scrimEl();
      if (!sb) return;
      const tr = animate ? `transform ${SWIPE_MS}ms ${SWIPE_EASE}` : 'none';
      sb.style.transition = tr;
      sb.style.transform = `translateX(${Math.round(x)}px)`;
      sb.style.opacity = '1'; sb.style.visibility = 'visible';
      if (sc) {
        sc.style.transition = animate ? `opacity ${SWIPE_MS}ms ${SWIPE_EASE}` : 'none';
        sc.style.opacity = String(Math.max(0, Math.min(1, 1 - x / hiddenX())));
      }
    };
    const clearInline = () => {
      const sb = sidebarEl(), sc = scrimEl();
      if (sb) { sb.style.transition = ''; sb.style.transform = ''; sb.style.opacity = ''; sb.style.visibility = ''; }
      if (sc) { sc.style.transition = ''; sc.style.opacity = ''; }
      document.body.classList.remove('sidebar-swiping');
    };
    const beginDrag = () => {
      if (settleTimer) { clearTimeout(settleTimer); settleTimer = 0; clearInline(); }
      const sb = sidebarEl();
      sbW = (sb && sb.offsetWidth) || 276;
      mode = 'drag';
      document.body.classList.add('sidebar-swiping');
      if (peekOpenTimer) { clearTimeout(peekOpenTimer); peekOpenTimer = null; }
    };
    const dragX = (dx) => wasCollapsed ? Math.min(0, Math.max(hiddenX(), hiddenX() + dx)) : Math.min(0, Math.max(hiddenX(), dx));
    const finishDrag = (dx) => {
      const x = dragX(dx);
      const progress = 1 - x / hiddenX(); // 0 = closed, 1 = open
      // past 40 % of the way it goes on; a quick flick decides on its own
      let open = wasCollapsed ? progress > 0.4 : progress > 0.6;
      if (Math.abs(velX) > 0.3) open = velX > 0;
      if (open) clearAllSelections();
      setPos(open ? 0 : hiddenX(), true);
      mode = null;
      lastSwipeDoneAt = Date.now();
      settleTimer = setTimeout(() => {
        settleTimer = 0;
        const st = global.BN_STORAGE.getState();
        if (open === !!st.sidebarCollapsed) toggleSidebar(); // state now matches where the sidebar already is
        // let the class-based position take over without a second animation
        const sb = sidebarEl(); if (sb) sb.style.transition = 'none';
        requestAnimationFrame(() => { clearInline(); });
      }, SWIPE_MS + 10);
    };

    // A window or a small picker is open: a sideways move belongs to it, not to the sidebar
    const SWIPE_BLOCKED = '.modal-backdrop.open, #emojiPickerPopover.open, #iconPickerPopover.open, #noteStylePopover.open, #noteIoMenu.open, #contextMenu.open';
    document.addEventListener('touchstart', (e) => {
      if (!isPhoneLayout()) return;
      if (!e.touches || e.touches.length !== 1) return;
      if (touchDragActive) return;
      if (document.querySelector(SWIPE_BLOCKED)) return;
      if (e.target && e.target.closest && e.target.closest(SWIPE_EXCLUDE)) return;
      const st = global.BN_STORAGE.getState();
      wasCollapsed = !!st.sidebarCollapsed;
      startX = lastX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startT = lastT = Date.now();
      velX = 0; mode = null; pendStartX = startX; pendY = startY;
      // Without word wrap the editor scrolls sideways itself: only the edge strip opens the sidebar there
      edgeOnly = document.body.classList.contains('no-word-wrap') && !!(e.target && e.target.closest && e.target.closest('#editorScroll'));
      if (wasCollapsed && edgeOnly && startX > 40) return;
      scrollEl = (e.target && e.target.closest && e.target.closest('.sidebar-scroll, #sidebarNotesList, #editorScroll, .compare-view, .calendar-view')) || null;
      scrollTop0 = scrollEl ? scrollEl.scrollTop : 0;
      tracking = true;
    }, { passive: true });
    const pageScrolled = () => !!scrollEl && Math.abs(scrollEl.scrollTop - scrollTop0) > 2;

    document.addEventListener('touchmove', (e) => {
      if (!tracking || !e.touches || e.touches.length !== 1) return;
      if (touchDragActive) { if (mode === 'drag') finishDrag(0); tracking = false; return; }
      const pt = e.touches[0];
      const dx = pt.clientX - startX, dy = pt.clientY - startY;
      const now = Date.now();
      if (now > lastT) velX = 0.6 * velX + 0.4 * ((pt.clientX - lastX) / (now - lastT));
      lastX = pt.clientX; lastT = now;
      if (mode === null || mode === 'pending') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // A thumb on a phone often starts a little downwards/upwards, or even the other way, before it moves
        // sideways. Measure from where the finger turned (furthest point the "wrong" way) and keep watching
        // while nothing has scrolled; only a real scroll or a long vertical move ends the watch.
        if (wasCollapsed ? pt.clientX < pendStartX : pt.clientX > pendStartX) { pendStartX = pt.clientX; pendY = pt.clientY; }
        const ddx = pt.clientX - pendStartX;
        // the vertical reference follows the finger until it starts moving sideways (a thumb that first pulls
        // down, e.g. the "pull to refresh" hint shows, and then swipes left is still a sideways swipe)
        if (Math.abs(ddx) < 8) pendY = pt.clientY;
        const ddy = pt.clientY - pendY;
        const sideways = Math.abs(ddx) > Math.abs(ddy) * 0.9 || (Math.abs(ddx) >= 36 && Math.abs(ddx) > Math.abs(ddy) * 0.6);
        const rightWay = wasCollapsed ? ddx > 0 : ddx < 0;
        const ready = mode === null ? Math.abs(ddx) >= 10 : Math.abs(ddx) >= 24;
        // Selecting text or a long vertical move: certainly not a sidebar swipe (the native backup is told so too).
        // The list scrolled a little (the thumb's first nudge was vertical): the page lets go, and the Android
        // app's native watcher decides from the whole gesture (it reports only a clearly sideways swipe).
        if (selectionBlocks() || (Math.abs(dy) > 240 && Math.abs(ddx) < 24)) { mode = 'none'; tracking = false; lastRejectedAt = Date.now(); return; }
        if (pageScrolled()) { mode = 'none'; tracking = false; return; }
        if (!sideways || !rightWay || !ready) { mode = 'pending'; return; }
        // the drag starts from where the finger turned, so the sidebar follows from its current place
        startX = pendStartX;
        if (!overlayMode()) {
          // Wide Android tablets: the sidebar is not an overlay, a plain toggle after a clear swipe
          if (Math.abs(dx) >= 56) { tracking = false; lastSwipeDoneAt = Date.now(); toggleSidebar(); }
          return;
        }
        beginDrag();
      }
      if (mode === 'drag') {
        if (e.cancelable) e.preventDefault();
        setPos(dragX(pt.clientX - startX), false);
      }
    }, { passive: false });

    const end = (e, cancelled) => {
      if (!tracking) return;
      tracking = false;
      if (mode !== 'drag') {
        // watched to the end without ever becoming a sideways swipe: the page decided (no native backup).
        // A touchcancel means the WebView took the rest of the gesture: the native backup decides then.
        if (mode === 'pending' && !cancelled) lastRejectedAt = Date.now();
        mode = null; return;
      }
      const pt = e && e.changedTouches && e.changedTouches.length ? e.changedTouches[0] : null;
      // touchcancel (WebView took the gesture): finish from the last known finger position
      finishDrag((pt && !cancelled ? pt.clientX : lastX) - startX);
    };
    document.addEventListener('touchend', (e) => end(e, false), { passive: true });
    document.addEventListener('touchcancel', (e) => end(e, true), { passive: true });

    // Android app: the native WebView also watches each finger gesture and reports a clear sideways swipe
    // shortly after the finger lifts (dir 1 = to the right, -1 = to the left; start point in CSS px).
    // Some Android WebViews hand a swipe over the sidebar's note rows to their own scrolling, so the page
    // sees no (or a cancelled) touch stream. When the page did not already handle this swipe, it is done here.
    global.BN_NATIVE_SWIPE = (dir, x, y) => {
      if (!isPhoneLayout() || touchDragActive) return false;
      if (mode === 'drag') { tracking = false; finishDrag(lastX - startX); return true; } // the touch end never arrived
      if (settleTimer || Date.now() - lastSwipeDoneAt < 900) return false;
      // the page saw this gesture and decided it was not a sidebar swipe (scrolling, selecting text)
      if (Date.now() - lastRejectedAt < 1500 && lastRejectedAt >= startT) return false;
      if (document.querySelector(SWIPE_BLOCKED)) return false;
      const el = document.elementFromPoint(Number(x) || 0, Number(y) || 0);
      if (el && el.closest && el.closest(SWIPE_EXCLUDE)) return false;
      if (selectionBlocks()) return false;
      const collapsed = !!global.BN_STORAGE.getState().sidebarCollapsed;
      if ((dir > 0) !== collapsed) return false; // right opens a closed sidebar, left closes an open one
      if (collapsed && document.body.classList.contains('no-word-wrap') && el && el.closest && el.closest('#editorScroll') && x > 40) return false;
      lastSwipeDoneAt = Date.now();
      toggleSidebar();
      return true;
    };
  }

  // ------------------------------------------------------------------------
  // Automatic update check: the newest GitHub release (tag vX.Y.Z) is compared with this build's version
  // (written in by scripts/build.py). A newer one shows a popup with a download button, once per version a day.
  // ------------------------------------------------------------------------
  const APP_VERSION = '__BN_APP_VERSION__';
  const UPDATE_REPO = 'EgeGurkan/ByteNotes';
  const UPDATE_SEEN_KEY = 'bn_update_prompted';
  function parseVersion(v) {
    const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
  }
  function isNewerVersion(remote, local) {
    const a = parseVersion(remote), b = parseVersion(local);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
    return false;
  }
  let updateCheckAt = 0;
  // Returns the newer version (prompt shown), '' when this is the newest, null when the check failed
  // Newest release, looked up at most once a minute and one request at a time. GitHub allows only 60 API
  // calls an hour without sign-in, so repeated clicks reuse the last answer; when the API refuses (limit hit)
  // the public release feed is read instead, and as a last resort the last known answer is used.
  const RELEASE_CACHE_KEY = 'bn_latest_release';
  const UPDATE_VERSION_URL = 'https://egegurkan.github.io/ByteNotes/version.json';
  let releaseInFlight = null;
  function readReleaseCache() { try { return JSON.parse(global.localStorage.getItem(RELEASE_CACHE_KEY) || 'null'); } catch (_) { return null; } }
  // Newest release, asked from two places at once; the higher version wins, so one place that is behind
  // (the web site's version file is published a few minutes after a release) never hides an update.
  // force (the check button): no cached answer at all.
  function fetchLatestRelease(force) {
    const cached = readReleaseCache();
    if (!force && cached && cached.tag && Date.now() - (Number(cached.at) || 0) < 10 * 60000) return Promise.resolve(cached);
    if (releaseInFlight && !force) return releaseInFlight;
    const native = !!(global.BN_BRIDGE.isDesktop || global.BN_BRIDGE.isAndroid);
    const dl = (name) => ({ name, url: 'https://github.com/' + UPDATE_REPO + '/releases/latest/download/' + name });
    const latestAssets = () => [dl('ByteNotes.apk'), dl('ByteNotes.exe'), dl('ByteNotes-Dotnet.exe')];
    // the web site's version file (no request limit)
    const fromPages = async () => {
      const res = await global.BN_BRIDGE.httpFetch(UPDATE_VERSION_URL + '?t=' + Date.now(), { headers: { Accept: 'application/json' }, responseType: 'text', maxBytes: 4000 });
      const v = res && res.ok ? String((JSON.parse(res.body || '{}') || {}).version || '') : '';
      return parseVersion(v) ? { tag: 'v' + v, html: 'https://github.com/' + UPDATE_REPO + '/releases/latest', assets: latestAssets() } : null;
    };
    // GitHub's releases feed (no request limit; the app reads it through its own connection)
    const fromFeed = async () => {
      const res = await global.BN_BRIDGE.httpFetch('https://github.com/' + UPDATE_REPO + '/releases.atom?t=' + Date.now(), { headers: { Accept: 'application/atom+xml' }, responseType: 'text', maxBytes: 200000 });
      const m = res && res.ok && /<entry>[\s\S]*?\/releases\/tag\/(v?[\d.]+)/i.exec(String(res.body || ''));
      return m ? { tag: m[1], html: 'https://github.com/' + UPDATE_REPO + '/releases/tag/' + m[1], assets: latestAssets() } : null;
    };
    // the GitHub API (60 requests an hour without sign-in)
    const fromApi = async () => {
      const res = await global.BN_BRIDGE.httpFetch('https://api.github.com/repos/' + UPDATE_REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } });
      if (!res || !res.ok) return null;
      const rel = JSON.parse(res.body || '{}');
      if (!rel || !rel.tag_name || rel.draft || rel.prerelease) return null;
      const assets = Array.isArray(rel.assets) ? rel.assets.map((a) => ({ name: a && a.name, url: a && a.browser_download_url })) : [];
      return { tag: String(rel.tag_name), html: rel.html_url || '', assets };
    };
    const safe = (fn) => fn().catch(() => null);
    const p = (async () => {
      const answers = (await Promise.all([safe(fromPages), native ? safe(fromFeed) : safe(fromApi)])).filter((x) => x && parseVersion(x.tag));
      if (!answers.length) { const more = native ? await safe(fromApi) : null; if (more && parseVersion(more.tag)) answers.push(more); }
      let found = null;
      answers.forEach((a) => { if (!found || isNewerVersion(a.tag, found.tag)) found = a; });
      if (found) {
        found.at = Date.now();
        try { global.localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(found)); } catch (_) {}
        return found;
      }
      return cached && cached.tag ? cached : null;
    })();
    releaseInFlight = p;
    p.then(() => { if (releaseInFlight === p) releaseInFlight = null; }, () => { if (releaseInFlight === p) releaseInFlight = null; });
    return p;
  }
  const UPDATE_RESTORE_KEY = 'bn_update_restore_v1';
  let autoUpdateInProgress = false;
  const UPDATE_IDLE_MS = 30000; // an update restarts the app: never within half a minute of its last use
  const UPDATE_RETRY_LATER_MS = 5 * 60000;
  const UPDATE_ASKED_KEY = 'bn_update_asked'; // Android: the version whose install screen was already shown
  const UPDATE_RETRY_WAITS = [5000, 15000, 30000];
  // The newer version found: { v, url, fallbackUrl, path, loading, auto, asked, nextTry }
  //   auto  = may start by itself; asked = the user pressed Update, so it goes on without waiting
  let updateOffer = null;
  let updateByUser = false; // the running update was started with the button
  let updateDismissed = ''; // the card of this version was closed (until the app starts again)
  let updateFromReady = false; // the APK was downloaded before and only its install screen opens, so no moving bar
  let updateMic = null; // voice note being recorded
  let updateInstallTimer = 0;
  let lastUseAt = Date.now();
  const noteAppUse = () => { lastUseAt = Date.now(); };

  function isAndroidBackgrounded() {
    if (!global.BN_BRIDGE || !global.BN_BRIDGE.isAndroid) return false;
    if (document.hidden) return true;
    if (typeof global.BN_BRIDGE.isAndroidForeground === 'function') {
      return !global.BN_BRIDGE.isAndroidForeground();
    }
    return false;
  }

  // Would a restart disturb? Used in the last half a minute, a window is open, or sound / a task is running
  function appInUse() {
    if (Date.now() - lastUseAt < UPDATE_IDLE_MS) return true;
    if (!document.hidden && document.querySelector('.modal-backdrop.open')) return true;
    if (updateMic && updateMic.getTracks().some((x) => x.readyState === 'live')) return true;
    if (document.querySelector('.bn-sched-card.is-running')) return true;
    return Array.from(document.querySelectorAll('audio, video')).some((m) => !m.paused && !m.ended);
  }
  const updateMustWait = () => isAndroidBackgrounded() || (!updateByUser && appInUse());

  // Small card in the corner: New Version / vX / Update / close
  function showUpdateCard() {
    const o = updateOffer;
    if (!o || autoUpdateInProgress || updateDismissed === o.v) return;
    let el = document.getElementById('bnUpdateCard');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bnUpdateCard'; el.className = 'bn-update-card'; el.setAttribute('role', 'status');
      el.innerHTML = '<div class="buc-text"><b></b><span></span></div><button type="button" class="buc-go"></button><button type="button" class="buc-x">✕</button>';
      el.querySelector('.buc-go').addEventListener('click', () => { if (updateOffer) runUpdate(updateOffer, true); });
      el.querySelector('.buc-x').addEventListener('click', () => { if (updateOffer) updateDismissed = updateOffer.v; hideUpdateCard(); });
      document.body.appendChild(el);
    }
    el.querySelector('b').textContent = t('updateCardTitle');
    el.querySelector('span').textContent = 'v' + o.v;
    el.querySelector('.buc-go').textContent = t('updateCardButton');
    const x = el.querySelector('.buc-x'); x.title = t('updateLater'); x.setAttribute('aria-label', t('updateLater'));
  }
  function hideUpdateCard() { const el = document.getElementById('bnUpdateCard'); if (el) el.remove(); }

  // Nothing is installed now: the card stays and the idle watch tries again
  function pauseUpdate() {
    hideUpdateProgressBar();
    autoUpdateInProgress = false;
    showUpdateCard();
  }

  // The new version as a verified file on the disk (downloaded once, also when button and idle watch both ask)
  function loadUpdateFile(o) {
    if (o.loading) return o.loading;
    const B = global.BN_BRIDGE;
    o.loading = (async () => {
      if (B.isAndroid) {
        if (o.path && !B.hasVerifiedAndroidUpdate(o.path)) o.path = '';
        // Downloaded before and its installation was cancelled: the same file again
        if (!o.path) o.path = B.findDownloadedAndroidUpdate(o.v) || '';
      }
      if (o.path) return o.path;
      const get = () => (B.isDesktop ? B.downloadDesktopUpdate(o.url) : B.downloadAndroidUpdate(o.url, o.v));
      let r = await get();
      // A dropped connection: a few quick retries while the app stays in front
      for (let i = 0; B.isAndroid && !o.asked && i < UPDATE_RETRY_WAITS.length && r && !r.ok && r.network && !isAndroidBackgrounded(); i++) {
        await new Promise((res) => setTimeout(res, UPDATE_RETRY_WAITS[i]));
        r = await get();
      }
      if (!r || !r.ok || !r.path) throw new Error((r && r.error) || 'Download failed');
      o.path = r.path;
      return o.path;
    })();
    const done = () => { o.loading = null; };
    o.loading.then(done, done);
    return o.loading;
  }

  // Download (when needed), sync, install. byUser = the button: starts at once and says what went wrong
  async function runUpdate(o, byUser) {
    if (autoUpdateInProgress) return false;
    autoUpdateInProgress = true;
    updateByUser = byUser;
    if (byUser) o.asked = true;
    hideUpdateCard();
    const B = global.BN_BRIDGE;
    try {
      if (B.isAndroid && !o.path) o.path = B.findDownloadedAndroidUpdate(o.v) || '';
      updateFromReady = !!(B.isAndroid && o.path && !B.androidUpdatesQuietly());
      showUpdateProgressBar(o.path ? 100 : 0);
      await loadUpdateFile(o);
    } catch (err) {
      updateFailed(o, err);
      return false;
    }
    if (updateMustWait()) { pauseUpdate(); return false; }
    await finalizeUpdateInstall(o, false);
    return true;
  }

  function updateFailed(o, err) {
    o.path = ''; o.asked = false;
    o.nextTry = Date.now() + UPDATE_RETRY_LATER_MS;
    pauseUpdate();
    if (!updateByUser || isAndroidBackgrounded()) return; // by itself: quietly again later
    openConfirmDialog({
      title: t('updateAutoFailedTitle'),
      body: t('updateAutoFailedBody', { v: o.v, err: (err && err.message) ? err.message : String(err || '') }),
      buttons: [
        { label: t('updateLater') },
        { label: t('updateDownload'), variant: 'primary', onClick: () => openLinkExternal(o.fallbackUrl) }
      ]
    });
  }

  // Back in the app after the user pressed Update and left meanwhile: goes on right away
  async function continueReadyAndroidUpdate() {
    noteAppUse();
    if (!updateOffer || !updateOffer.asked || autoUpdateInProgress || isAndroidBackgrounded()) return false;
    return runUpdate(updateOffer, true);
  }

  let updateTickBusy = false;
  async function updateIdleTick() {
    const o = updateOffer;
    if (!o || !o.auto || autoUpdateInProgress || updateTickBusy || Date.now() < (o.nextTry || 0)) return;
    if (isAndroidBackgrounded() || appInUse()) return;
    updateTickBusy = true;
    try {
      // Desktop widgets are used outside this page: Windows knows when that was
      const ms = await global.BN_BRIDGE.nativeIdleMs();
      if (ms < UPDATE_IDLE_MS) { lastUseAt = Math.max(lastUseAt, Date.now() - ms); return; }
    } catch (_) {} finally { updateTickBusy = false; }
    if (!appInUse()) runUpdate(o, false);
  }

  // One short text for the whole update (download, silent sync, install); only the bar moves
  function showUpdateProgressBar(pct) {
    let el = document.getElementById('bnUpdateProgressPill');
    if (!el) {
      el = document.createElement('div');
      el.id = 'bnUpdateProgressPill';
      el.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:99999;min-width:240px;max-width:340px;padding:10px 14px;border-radius:12px;background:var(--modal-bg,#1d232c);color:var(--modal-text,#eef2f7);border:1px solid var(--border,rgba(255,255,255,.14));box-shadow:0 10px 28px rgba(0,0,0,.35);font-size:12.5px;line-height:1.35;pointer-events:auto;';
      el.innerHTML = '<div id="bnUpdText" style="font-weight:600;margin-bottom:6px;white-space:nowrap;"></div><div style="height:5px;border-radius:99px;background:rgba(128,128,128,.22);overflow:hidden;"><div id="bnUpdFill" style="height:100%;width:0%;background:var(--accent,#5b8cff);transition:width .15s linear;"></div></div>';
      document.body.appendChild(el);
    }
    const txtEl = el.querySelector('#bnUpdText');
    const fillEl = el.querySelector('#bnUpdFill');
    if (txtEl) { txtEl.textContent = t(updateFromReady ? 'updateOpening' : 'updateRunning'); txtEl.style.marginBottom = updateFromReady ? '0' : '6px'; }
    if (fillEl) fillEl.parentElement.style.display = updateFromReady ? 'none' : '';
    if (fillEl) {
      const p = typeof pct === 'number' && pct >= 0 ? Math.min(100, Math.max(0, pct)) : 100;
      fillEl.style.width = p + '%';
      fillEl.style.opacity = (typeof pct === 'number' && pct < 0) ? '0.6' : '1';
    }
  }
  function hideUpdateProgressBar() {
    const el = document.getElementById('bnUpdateProgressPill');
    if (el) el.remove();
  }

  function saveUpdateRestoreSnapshot(targetVersion) {
    try {
      const st = global.BN_STORAGE.getState();
      const edScroll = $('editorScroll');
      const sbScroll = $('sidebarNotesList');
      const ta = $('noteContentInput');
      const snap = {
        version: String(targetVersion || ''),
        savedAt: Date.now(),
        activeNoteId: st.activeNoteId || null,
        activeCompareId: st.activeCompareId || null,
        calendarVisible: !!(global.BN_CALENDAR && typeof global.BN_CALENDAR.isVisible === 'function' && global.BN_CALENDAR.isVisible()),
        sidebarCollapsed: !!st.sidebarCollapsed,
        sidebarScrollTop: sbScroll ? sbScroll.scrollTop : 0,
        editorScrollTop: edScroll ? edScroll.scrollTop : 0,
        selectionStart: (ta && typeof ta.selectionStart === 'number') ? ta.selectionStart : null,
        selectionEnd: (ta && typeof ta.selectionEnd === 'number') ? ta.selectionEnd : null,
        searchQuery: String(searchQuery || '')
      };
      global.localStorage.setItem(UPDATE_RESTORE_KEY, JSON.stringify(snap));
    } catch (_) {}
  }

  async function restoreAfterUpdateIfNeeded() {
    let snap = null;
    try {
      const raw = global.localStorage.getItem(UPDATE_RESTORE_KEY);
      if (!raw) return;
      global.localStorage.removeItem(UPDATE_RESTORE_KEY);
      snap = JSON.parse(raw);
    } catch (_) { return; }
    if (!snap || typeof snap !== 'object') return;
    if (Date.now() - (Number(snap.savedAt) || 0) > 30 * 60000) return;

    const st = global.BN_STORAGE.getState();
    try {
      if (typeof snap.sidebarCollapsed === 'boolean' && !!st.sidebarCollapsed !== snap.sidebarCollapsed) {
        st.sidebarCollapsed = snap.sidebarCollapsed;
        const shell = $('appShell');
        if (shell) shell.classList.toggle('sidebar-collapsed', st.sidebarCollapsed);
      }
      if (snap.searchQuery) {
        searchQuery = String(snap.searchQuery);
        const inp = $('sidebarSearchInput');
        if (inp) inp.value = searchQuery;
        renderSidebar();
      }
      if (snap.calendarVisible && typeof openCalendarView === 'function') {
        openCalendarView();
      } else if (snap.activeCompareId && typeof global.BN_STORAGE.selectCompareJob === 'function') {
        const job = (st.compareJobs || []).find((j) => j && j.id === snap.activeCompareId);
        if (job) {
          global.BN_STORAGE.selectCompareJob(snap.activeCompareId);
          showActiveCompare();
        }
      } else if (snap.activeNoteId) {
        const note = global.BN_STORAGE.getNoteById(snap.activeNoteId);
        if (note && !note.deleted) {
          await handleSelectNote(snap.activeNoteId);
          const applyScrollAndCursor = () => {
            const edScroll = $('editorScroll');
            if (edScroll && typeof snap.editorScrollTop === 'number' && snap.editorScrollTop > 0) {
              edScroll.scrollTop = snap.editorScrollTop;
            }
            const ta = $('noteContentInput');
            if (ta && typeof snap.selectionStart === 'number' && typeof snap.selectionEnd === 'number' && snap.selectionStart >= 0) {
              try {
                const len = (ta.value || '').length;
                ta.setSelectionRange(Math.min(len, snap.selectionStart), Math.min(len, snap.selectionEnd));
              } catch (_) {}
            }
          };
          requestAnimationFrame(applyScrollAndCursor);
          setTimeout(applyScrollAndCursor, 120);
        }
      }
      const sbScroll = $('sidebarNotesList');
      if (sbScroll && typeof snap.sidebarScrollTop === 'number' && snap.sidebarScrollTop > 0) {
        requestAnimationFrame(() => { sbScroll.scrollTop = snap.sidebarScrollTop; });
      }
      if (global.BN_BRIDGE.isAndroid && typeof global.BN_BRIDGE.cleanupAndroidUpdateApks === 'function') {
        global.BN_BRIDGE.cleanupAndroidUpdateApks();
      }
      if (parseVersion(APP_VERSION) && snap.version && snap.version === APP_VERSION) {
        setTimeout(() => showMiniPopup(t('updateUpdatedToast'), t('updateUpdatedToast'), 'info'), 400);
      }
    } catch (_) {}
  }

  // The last typed characters wait a moment before they are saved (widget 0.7 s, locked note 0.4 s): save them now
  async function flushOpenEdits() {
    try { await global.BN_BRIDGE.flushWidgetEdits(); } catch (_) {}
    if (lockSealTimer && lockSealNoteId) { try { await sealLockedNow(lockSealNoteId); } catch (_) {} }
    const until = Date.now() + 2500;
    while ((pendingExitTasks.size > 0 || lockSealInFlight.size > 0) && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
    try { await flushLocalFileSave(); } catch (_) {}
    await global.BN_STORAGE.persist(true);
  }

  async function syncBeforeUpdate() {
    await flushOpenEdits();
    if (global.BN_STORAGE && typeof global.BN_STORAGE.commitNoteSessions === 'function') {
      global.BN_STORAGE.commitNoteSessions(null);
    }
    const st = global.BN_STORAGE.getState();
    const hasCloud = !!(st && st.mode === 'sync' && st.google && (st.google.accessToken || st.google.email || st.google.spreadsheetId));
    if (hasCloud) {
      const dirty = () => !!(global.BN_GOOGLE_SYNC.hasLocalDirty && global.BN_GOOGLE_SYNC.hasLocalDirty());
      // Text typed while the sync ran goes up with one more round
      for (let round = 0; round < 3; round++) {
        if (editSyncTimer) { clearTimeout(editSyncTimer); editSyncTimer = null; }
        try {
          await runFullSync(false, { force: true, waitForActive: true, background: true, throwOnError: true });
        } catch (err) { scheduleEditSync(); throw err; }
        await flushOpenEdits();
        if (!dirty()) break;
      }
    }
  }

  async function finalizeUpdateInstall(o, skipSync) {
    const B = global.BN_BRIDGE;
    try {
      if (!skipSync) {
        showUpdateProgressBar(100);
        try {
          await syncBeforeUpdate();
        } catch (syncErr) {
          o.nextTry = Date.now() + UPDATE_RETRY_LATER_MS;
          pauseUpdate();
          if (!updateByUser || isAndroidBackgrounded()) return; // by itself: quietly again later
          o.asked = false;
          const again = (skip) => () => { if (autoUpdateInProgress) return; hideUpdateCard(); autoUpdateInProgress = true; updateByUser = true; o.asked = true; finalizeUpdateInstall(o, skip); };
          openConfirmDialog({
            title: t('updateSyncFailedTitle'),
            body: t('updateSyncFailedBody', { err: (syncErr && syncErr.message) ? syncErr.message : String(syncErr || '') }),
            buttons: [
              { label: t('updateLater') },
              { label: t('updateInstallAnyway'), onClick: again(true) },
              { label: t('updateRetrySync'), variant: 'primary', onClick: again(false) }
            ]
          });
          return;
        }
      }
      // Somebody came back to the app while it synced, or it went to the background: later
      if (updateMustWait()) { pauseUpdate(); return; }

      saveUpdateRestoreSnapshot(o.v);
      await flushOpenEdits();
      if (updateMustWait()) { pauseUpdate(); return; }

      showUpdateProgressBar(100);
      if (B.isDesktop) {
        await B.applyDesktopUpdate(o.path);
      } else if (B.isAndroid) {
        const inst = await B.installAndroidUpdate(o.path);
        if (inst && inst.deferred) { pauseUpdate(); return; }
        if (!inst || !inst.ok) throw new Error((inst && inst.error) || 'Install launch failed');
        // From here Android decides; after a refusal only the button asks again
        o.auto = false; o.asked = false;
        try { global.localStorage.setItem(UPDATE_ASKED_KEY, String(o.v)); } catch (_) {}
        if (inst.quiet) {
          // Android checks and installs without a question, then ends this app
          clearTimeout(updateInstallTimer);
          updateInstallTimer = setTimeout(pauseUpdate, 2 * 60000);
          return;
        }
        pauseUpdate();
        if (inst.needsPermission) showMiniPopup(t('updateAvailableTitle'), t('updateAndroidPermToast'), 'info');
      }
    } catch (err) {
      updateFailed(o, err);
    }
  }

  // A newer version: its card appears and the file is fetched quietly. The button installs right away;
  // by itself it installs once nobody used the app for half a minute (updateIdleTick)
  async function startAutoUpdate(latest, rel, manual) {
    if (autoUpdateInProgress) return;
    const B = global.BN_BRIDGE;
    let o = updateOffer && updateOffer.v === latest ? updateOffer : null;
    if (!o) {
      let want = 'ByteNotes.apk';
      if (B.isDesktop) {
        want = 'ByteNotes.exe';
        try {
          const info = await B.getDesktopUpdateInfo();
          want = (info && info.assetName) || (info && info.isSelfContained ? 'ByteNotes-Dotnet.exe' : want);
        } catch (_) {}
      }
      const asset = (Array.isArray(rel && rel.assets) ? rel.assets : []).find((a) => a && a.name === want);
      let asked = '';
      try { asked = global.localStorage.getItem(UPDATE_ASKED_KEY) || ''; } catch (_) {}
      o = {
        v: latest,
        url: (asset && asset.browser_download_url) || ('https://github.com/' + UPDATE_REPO + '/releases/latest/download/' + want),
        fallbackUrl: (rel && rel.html_url) || ('https://github.com/' + UPDATE_REPO + '/releases/latest'),
        path: '', loading: null, auto: !(B.isAndroid && asked === latest), asked: false, nextTry: 0
      };
      updateOffer = o;
    }
    if (manual) { await runUpdate(o, true); return; }
    showUpdateCard();
    if (o.auto) loadUpdateFile(o).catch(() => { o.nextTry = Math.max(o.nextTry, Date.now() + UPDATE_RETRY_LATER_MS); });
  }

  const UPDATE_PERIODIC_MS = 30 * 60000;
  const UPDATE_RESUME_COOLDOWN_MS = 2 * 60000;
  const UPDATE_SEEN_RETRY_MS = 6 * 3600000;
  let updateCheckInFlight = false;

  if (global.BN_BRIDGE && typeof global.BN_BRIDGE.onHostEvent === 'function') {
    global.BN_BRIDGE.onHostEvent('updateProgress', (data) => {
      if (!autoUpdateInProgress || !data) return;
      if (isAndroidBackgrounded()) return;
      showUpdateProgressBar(typeof data.percent === 'number' ? data.percent : -1);
    });
    global.BN_BRIDGE.onHostEvent('hostUpdateCheck', (data) => {
      const reason = String((data && data.reason) || 'host');
      if (reason === 'android_resume') {
        continueReadyAndroidUpdate().then((installed) => {
          if (!installed && !document.querySelector('.modal-backdrop.open')) {
            checkForUpdate(false, { reason: 'resume' });
          }
        });
      } else if (reason === 'android_bg_timer') {
        if (isAndroidBackgrounded() || !document.querySelector('.modal-backdrop.open')) {
          checkForUpdate(false, { reason: 'timer', allowBackground: true });
        }
      } else {
        // Desktop native timer fires even when minimized or hidden in tray
        if (document.hidden || !document.querySelector('.modal-backdrop.open')) {
          checkForUpdate(false, { reason: 'timer', allowBackground: true });
        }
      }
    });
  }

  async function checkForUpdate(manual, opts) {
    if (!parseVersion(APP_VERSION)) return null; // unbuilt source: no version to compare
    if (opts && opts.silent) {
      // Settings opened: only refresh the version text, never pop a dialog
      const r = await fetchLatestRelease(!!(opts && opts.fresh));
      if (!r) return null;
      return isNewerVersion(r.tag, APP_VERSION) ? String(r.tag).replace(/^v/i, '') : '';
    }
    if (autoUpdateInProgress || updateCheckInFlight) return null;
    const isDesk = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
    const isAndr = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid);
    const reason = (opts && opts.reason) || (manual ? 'manual' : 'periodic');
    const allowBg = !!(opts && opts.allowBackground) || isDesk || isAndr;
    if (!manual && document.hidden && !allowBg) return null;
    if (!manual && !document.hidden && !isAndroidBackgrounded() && document.querySelector('.modal-backdrop.open')) return null;

    const now = Date.now();
    if (!manual) {
      // Mobile returning to foreground uses a short 2-min anti-spam cooldown so updates are never missed;
      // periodic & background checks honor the built-in 30-min interval (rate-limit-free Pages + Atom feed).
      const minGap = (reason === 'resume' && isAndr)
        ? UPDATE_RESUME_COOLDOWN_MS
        : (reason === 'startup' ? 0 : UPDATE_PERIODIC_MS);
      if (updateCheckAt > 0 && now - updateCheckAt < minGap) return null;
    }

    updateCheckInFlight = true;
    updateCheckAt = now;
    try {
      const freshFetch = !!manual || reason === 'startup' || reason === 'resume' || reason === 'timer' || reason === 'periodic';
      const relInfo = await fetchLatestRelease(freshFetch);
      if (!relInfo) return null;
      const rel = { tag_name: relInfo.tag, html_url: relInfo.html, assets: (relInfo.assets || []).map((a) => ({ name: a.name, browser_download_url: a.url })) };
      if (!isNewerVersion(rel.tag_name, APP_VERSION)) return '';
      const latest = String(rel.tag_name).replace(/^v/i, '');
      if (!isDesk && !isAndr) {
        let seen = {};
        try { seen = JSON.parse(global.localStorage.getItem(UPDATE_SEEN_KEY) || '{}') || {}; } catch (_) {}
        if (!manual && seen.v === latest && Date.now() - (Number(seen.at) || 0) < UPDATE_SEEN_RETRY_MS) return latest;
        try { global.localStorage.setItem(UPDATE_SEEN_KEY, JSON.stringify({ v: latest, at: Date.now() })); } catch (_) {}
      }
      if (!isDesk && !isAndr) {
        // Web: the page itself is the newest version after a reload
        openConfirmDialog({
          title: t('updateAvailableTitle'), body: t('updateAvailableBody', { latest, current: APP_VERSION }),
          buttons: [{ label: t('updateLater') }, { label: t('updateReload'), variant: 'primary', onClick: () => global.location.reload() }]
        });
        return latest;
      }
      // Desktop & Android: a card with the Update button; by itself once the app is not in use
      startAutoUpdate(latest, rel, !!manual);
      return latest;
    } finally {
      updateCheckInFlight = false;
    }
  }
  global.BN_CHECK_UPDATE = () => checkForUpdate(true);
  function initUpdateCheck() {
    if (!parseVersion(APP_VERSION)) return;
    const isDesk = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
    const isAndr = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid);
    const run = (reason) => {
      if (isDesk || isAndr) {
        if (document.hidden || isAndroidBackgrounded() || !document.querySelector('.modal-backdrop.open')) {
          checkForUpdate(false, { reason, allowBackground: true });
        }
      } else {
        if (!document.hidden && !document.querySelector('.modal-backdrop.open')) {
          checkForUpdate(false, { reason });
        }
      }
    };
    if (isDesk || isAndr) {
      ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input'].forEach((ev) => document.addEventListener(ev, noteAppUse, { capture: true, passive: true }));
      global.BN_BRIDGE.onHostEvent('androidUpdateInstallEnded', () => { clearTimeout(updateInstallTimer); pauseUpdate(); });
      setInterval(updateIdleTick, 2000);
      // Phone keyboard open: the card would cover the text being written
      let tallest = { w: 0, h: 0 };
      const fit = () => {
        if (tallest.w !== window.innerWidth) tallest = { w: window.innerWidth, h: 0 };
        tallest.h = Math.max(tallest.h, window.innerHeight);
        document.body.classList.toggle('bn-kb-open', isAndr && window.innerHeight < tallest.h - 140);
      };
      fit(); window.addEventListener('resize', fit);
    }
    setTimeout(() => run('startup'), isDesk ? 3000 : (isAndr ? 4000 : 8000));
    setInterval(() => run('periodic'), UPDATE_PERIODIC_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        if (isAndr) {
          continueReadyAndroidUpdate().then((installed) => {
            if (!installed) run('resume');
          });
        } else {
          run('resume');
        }
      }
    });
  }

  function initFocusVisibilitySync() {
    const trigger = () => {
      const isDesk = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
      if (document.hidden) {
        if (global.BN_STORAGE && global.BN_STORAGE.commitNoteSessions) global.BN_STORAGE.commitNoteSessions(null);
        if (!isDesk) {
          relockUntilClosedNotes();
          if (periodicSyncTimer) { clearTimeout(periodicSyncTimer); periodicSyncTimer = null; }
        } else {
          // Desktop stays alive in the tray: keep polling at the user's configured sync interval
          restartPeriodicSync();
        }
        return;
      }
      const st = global.BN_STORAGE.getState();
      // Session expired while the app was in the background: renew it silently (Windows / Android) and resume
      if (bgSyncAuthPaused && st.mode === 'sync' && global.BN_GOOGLE_SYNC && global.BN_GOOGLE_SYNC.canSilentRefresh && global.BN_GOOGLE_SYNC.canSilentRefresh()) {
        global.BN_GOOGLE_SYNC.refreshAccessToken().then((ok) => { if (ok) { bgSyncAuthPaused = false; restartPeriodicSync(); runFullSync(false, { background: true }); } });
        return;
      }
      restartPeriodicSync();
      if (st.mode !== 'sync' || !st.google || !st.google.accessToken) return;
      if (Number(st.settings.syncIntervalMin) === 0 || bgSyncAuthPaused) return;
      const now = Date.now();
      if (now - lastFocusSyncAt < 5000) return;
      lastFocusSyncAt = now;
      runFullSync(false, { background: true });
    };
    document.addEventListener('visibilitychange', trigger);
    window.addEventListener('focus', trigger);
    const commitOnLeave = () => { if (global.BN_STORAGE && global.BN_STORAGE.commitNoteSessions) global.BN_STORAGE.commitNoteSessions(null); };
    window.addEventListener('pagehide', commitOnLeave);
    window.addEventListener('beforeunload', commitOnLeave);
  }

  function scheduleEditSync() {
    if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.markLocalDirty === 'function') global.BN_GOOGLE_SYNC.markLocalDirty();
    const state = global.BN_STORAGE.getState(); if (!state.settings.syncAfterEdit) return;
    const note = global.BN_STORAGE.getActiveNote();
    const canGoogleSync = state.mode === 'sync' && !!(state.google && state.google.accessToken);
    if (!canGoogleSync && !(note && note.sourceProvider)) return;
    if (editSyncTimer) clearTimeout(editSyncTimer);
    editSyncTimer = setTimeout(() => runFullSync(false, { force: true }), Math.max(500, (Number(state.settings.syncDebounceSec) || 5) * 1000));
  }

  function restartPeriodicSync() {
    if (periodicSyncTimer) { clearTimeout(periodicSyncTimer); periodicSyncTimer = null; }
    const st = global.BN_STORAGE.getState();
    const mins = Number(st.settings.syncIntervalMin);
    const isDesk = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
    const canBgRefresh = !!(global.BN_GOOGLE_SYNC && global.BN_GOOGLE_SYNC.canSilentRefresh && global.BN_GOOGLE_SYNC.canSilentRefresh());
    if (mins === 0) return;
    if (document.hidden && !isDesk) return;
    if (bgSyncAuthPaused && !(isDesk && canBgRefresh)) return;
    const baseMs = document.hidden ? Math.max(1, mins || 5) * 60000 : 15000;
    const delayMs = bgSyncBackoffMs > 0 ? Math.max(bgSyncBackoffMs, document.hidden ? baseMs : 0) : baseMs;
    periodicSyncTimer = setTimeout(async () => {
      periodicSyncTimer = null;
      const cur = global.BN_STORAGE.getState();
      const stillDesk = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
      if ((!document.hidden || stillDesk) && cur.mode === 'sync' && cur.google && Number(cur.settings.syncIntervalMin) !== 0) {
        if (bgSyncAuthPaused && stillDesk && global.BN_GOOGLE_SYNC && global.BN_GOOGLE_SYNC.canSilentRefresh && global.BN_GOOGLE_SYNC.canSilentRefresh()) {
          try {
            const ok = await global.BN_GOOGLE_SYNC.refreshAccessToken();
            if (ok) bgSyncAuthPaused = false;
          } catch (_) {}
        }
        if (!bgSyncAuthPaused && cur.google.accessToken) {
          await runFullSync(false, { background: true });
        }
      }
      restartPeriodicSync();
    }, delayMs);
  }

  let pendingFollowupSync = false;
  let activeSyncPromise = null;
  async function runFullSync(manual, opts) {
    const o = opts || {};
    if (isSyncing) {
      if (o.waitForActive && activeSyncPromise) {
        try { await activeSyncPromise; } catch (_) {}
        return runFullSync(manual, o); // still waits when another sync was faster, never skips its own
      }
      if (manual || o.force || !o.background) pendingFollowupSync = true;
      return;
    }
    let resolveActiveSync;
    activeSyncPromise = new Promise((r) => { resolveActiveSync = r; });
    const state = global.BN_STORAGE.getState(); isSyncing = true;
    // Local notes are saved on this device first: pending file writes (opened files) and the local store
    flushLocalFileSave();
    global.BN_STORAGE.persist(true);
    const prevActive = global.BN_STORAGE.getActiveNote();
    const prevSnap = prevActive ? {
      id: prevActive.id,
      title: prevActive.title || '',
      content: prevActive.content || '',
      updatedAt: prevActive.updatedAt || '',
      deleted: !!prevActive.deleted,
      archived: !!prevActive.archived
    } : null;
    if (manual) bgSyncAuthPaused = false;
    if (!o.background) {
      $('syncPulseBar').classList.add('active');
      $('btnSyncNow').classList.add('spinning');
      updateSyncStatusUI('syncing');
    }
    try {
      if (prevActive && prevActive.sourceProvider && !prevActive.isLocalOnly) await global.BN_PLUGINS.pushExternalNote(prevActive);
      if (state.mode === 'sync') {
        const res = await global.BN_GOOGLE_SYNC.syncNow({ background: !!o.background, force: !!o.force || !!manual });
        bgSyncBackoffMs = 0;
        bgSyncAuthPaused = false;
        if (res && res.skippedUnchanged) {
          updateSyncStatusUI('synced');
          return;
        }
        if (res && res.settingsPulled) { global.BN_I18N.setLanguage(state.settings.language || 'en'); applyAllAppearance(); restartPeriodicSync(); }
        // Shared notes started on another of this user's devices: this device needs the Sheets permission once
        // Never on top of another open dialog: it replaced e.g. the invite (Join) dialog right after the
        // page opened, so the next click landed on this prompt's Cancel and the invite seemed to close itself
        if (res && res.sharedNeedsScope && !sharedScopePromptShown && !$('confirmModal').classList.contains('open')) {
          sharedScopePromptShown = true;
          openConfirmDialog({
            title: t('sharedTagLabel'), body: t('sharedScopeBody'),
            buttons: [{ label: t('cancel') }, { label: t('sharedScopeAllow'), variant: 'primary', onClick: async () => {
              try { await global.BN_GOOGLE_SYNC.enableSharing(); setTimeout(() => runFullSync(true, { force: true }), 50); }
              catch (err) { showMiniPopup(t('syncFailedTitle'), (err && err.message) || String(err), 'error'); }
            } }]
          });
        }
        if (global.BN_STORAGE.getActiveNotes().length === 0) {
          global.BN_STORAGE.createNote({ title: '', content: '', groupId: global.BN_STORAGE.ROOT_GROUP_ID, select: true });
        }
        const nextActive = global.BN_STORAGE.getActiveNote();
        renderSidebar();
        if (global.BN_CALENDAR && global.BN_CALENDAR.isVisible()) global.BN_CALENDAR.render();
        if (res && res.comparesChanged && global.BN_STORAGE.getActiveCompareJob()) renderActiveWorkspace(false);
        setTimeout(resumePendingJoin, 300);
        const activeIdChanged = !prevSnap || !nextActive || nextActive.id !== prevSnap.id;
        const selfSealedRecently = !!(nextActive && recentSelfSealed.has(nextActive.id) && (Date.now() - recentSelfSealed.get(nextActive.id)) < 3000);
        const activeUpdatedByRemote = !!(
          prevSnap && nextActive && (
            (res && Array.isArray(res.updatedNoteIds) && res.updatedNoteIds.includes(prevSnap.id)) ||
            !!nextActive.deleted !== prevSnap.deleted ||
            !!nextActive.archived !== prevSnap.archived
          )
        );
        if (activeIdChanged || (activeUpdatedByRemote && (manual || Date.now() - lastUserTypeAt > 1500))) {
          if (activeIdChanged || editorNoteId !== nextActive.id) loadActiveNoteIntoEditor(false);
          else refreshOpenEditor();
          if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
        } else {
          if (activeUpdatedByRemote && nextActive) scheduleEditorRefresh();
          global.BN_EDITOR.renderMedia(nextActive);
          renderAttachmentsBar();
        }
      }
      updateSyncStatusUI(state.mode === 'sync' ? 'synced' : 'local');
      if (manual && state.mode === 'sync') showMiniPopup(t('syncSuccessTitle'), t('syncSuccessMsg'), 'info');
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err);
      if (/\b(429|500|502|503|504)\b|rateLimitExceeded|userRateLimitExceeded|quota/i.test(msg)) {
        bgSyncBackoffMs = bgSyncBackoffMs === 0 ? 30000 : (bgSyncBackoffMs < 60000 ? 60000 : (bgSyncBackoffMs < 120000 ? 120000 : 300000));
        restartPeriodicSync();
      }
      if (o.background && (/\b401\b|Not signed in|Invalid Credentials|UNAUTHENTICATED/i.test(msg))) {
        bgSyncAuthPaused = true;
        if (periodicSyncTimer) { clearTimeout(periodicSyncTimer); periodicSyncTimer = null; }
      }
      if (state.mode === 'sync' && global.BN_STORAGE.getActiveNotes().length === 0) {
        global.BN_STORAGE.createNote({ title: '', content: '', groupId: global.BN_STORAGE.ROOT_GROUP_ID, select: true });
        renderSidebar();
        loadActiveNoteIntoEditor(false);
      }
      updateSyncStatusUI('error');
      if (manual || !o.background) showMiniPopup(t('syncFailedTitle'), msg, 'error');
      if (o.throwOnError) throw err;
    }
    finally {
      isSyncing = false;
      activeSyncPromise = null;
      if (resolveActiveSync) resolveActiveSync();
      $('syncPulseBar').classList.remove('active');
      $('btnSyncNow').classList.remove('spinning');
      if (pendingFollowupSync) {
        pendingFollowupSync = false;
        setTimeout(() => runFullSync(false, { background: true, force: true }), 180);
      }
    }
  }

  async function importOAuthJsonFile(file, opts) {
    if (!file) return;
    const state = global.BN_STORAGE.getState();
    const errEl = opts.errElId ? $(opts.errElId) : null;
    if (errEl) { errEl.textContent = ''; errEl.style.color = 'var(--danger)'; }
    try {
      const raw = await file.text();
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (_) {}
      if (!parsed || typeof parsed !== 'object' || (!parsed.installed && !parsed.web && !parsed.client_id)) {
        throw new Error(t('oauthImportInvalidJson'));
      }
      const prevClientId = (state.google.clientId || '').toLowerCase();
      const norm = global.BN_GOOGLE_SYNC.normalizeGoogleCredentials(raw, '');
      state.google.clientId = norm.clientId;
      const idEl = opts.clientIdInputId ? $(opts.clientIdInputId) : null;
      const secEl = opts.secretInputId ? $(opts.secretInputId) : null;
      if (norm.clientSecret) {
        state.google.clientSecret = norm.clientSecret;
        if (secEl) secEl.value = norm.clientSecret;
      } else if (norm.clientId !== prevClientId) {
        state.google.clientSecret = '';
        if (secEl) secEl.value = '';
      }
      global.BN_STORAGE.persist(true);
      if (idEl) idEl.value = norm.clientId;
      if (isPureWebMode && norm.clientType === 'installed') {
        const warn = t('oauthImportWarnInstalledOnWeb');
        if (errEl) { errEl.textContent = warn; errEl.style.color = 'var(--warning, #f59e0b)'; }
        showMiniPopup(t('appName'), warn, 'error');
      } else if (!isPureWebMode && norm.clientType === 'web') {
        const warn = t('oauthImportWarnWebOnNative');
        if (errEl) { errEl.textContent = warn; errEl.style.color = 'var(--warning, #f59e0b)'; }
        showMiniPopup(t('appName'), warn, 'info');
      } else {
        showMiniPopup(t('appName'), t('oauthImportSuccess'), 'info');
      }
    } catch (err) {
      const msg = err.message || String(err);
      if (errEl) { errEl.textContent = msg; errEl.style.color = 'var(--danger)'; }
      showMiniPopup(t('syncFailedTitle'), msg, 'error');
    }
  }

  function showMiniPopup(title, message, variant) {
    // Never show a box with only a title: a missing message used to leave an empty popup
    let msg = message == null ? '' : String(message).trim();
    if (!msg || msg === 'undefined' || msg === 'null') { try { console.warn('[Byte Notes] popup without message skipped:', title); } catch (_) {} return; }
    // A failed sync shows only "Sync Failed"; the technical reason goes to the console
    const syncFailed = title === t('syncFailedTitle');
    if (syncFailed) { try { console.warn('[Byte Notes] sync failed:', msg); } catch (_) {} }
    // The same text as title and message is shown once, on one line
    const titleOnly = syncFailed || msg === title;
    if (titleOnly) msg = '';
    const popup = $('syncPopup'), baseSecs = Math.max(1, Number(global.BN_STORAGE.getState().settings.syncErrorPopupSec) || 5);
    const secs = Math.max(0.8, baseSecs / 2);
    $('syncPopupTitle').textContent = String(title || t('appName')); $('syncPopupMsg').textContent = msg;
    $('syncPopupMsg').style.display = titleOnly ? 'none' : '';
    popup.classList.toggle('info', variant === 'info');
    centerPopupOnSidebar(popup);
    // Restart from hidden so the new text is painted in a fresh frame (Android WebView could keep the
    // old, blank frame of the box when a second popup arrived while the first one was still open)
    popup.classList.remove('visible'); void popup.offsetWidth; popup.classList.add('visible');
    popupTotalMs = popupLeftMs = secs * 1000;
    runMiniPopup();
  }
  // The popup's countdown: stands still while the mouse is over it, goes on from the same point afterwards
  let popupTotalMs = 1, popupLeftMs = 0, popupRunAt = 0, popupHeld = false;
  function runMiniPopup() {
    const prog = $('syncPopupProgress');
    if (popupTimer) { clearTimeout(popupTimer); popupTimer = null; }
    popupRunAt = 0;
    prog.style.transition = 'none'; prog.style.transform = `scaleX(${popupLeftMs / popupTotalMs})`;
    if (popupHeld) return;
    void prog.offsetWidth; // paint the start point first, so the bar shrinks from there
    prog.style.transition = `transform ${popupLeftMs}ms linear`; prog.style.transform = 'scaleX(0)';
    popupRunAt = performance.now();
    popupTimer = setTimeout(hideMiniPopup, popupLeftMs);
  }
  function holdMiniPopup(on) {
    if (popupHeld === on || !$('syncPopup').classList.contains('visible')) return;
    if (popupRunAt) popupLeftMs = Math.max(0, popupLeftMs - (performance.now() - popupRunAt));
    popupHeld = on;
    runMiniPopup();
  }

  // The popup sits centered under the sidebar as it is right now (its real width, also after the user resized it)
  function centerPopupOnSidebar(popup) {
    try {
      const sb = document.querySelector('.sidebar, #sidebar');
      const r = sb ? sb.getBoundingClientRect() : null;
      const shown = r && r.width >= 160 && r.right > 0 && getComputedStyle(sb).visibility !== 'hidden';
      if (!shown) { popup.style.left = ''; popup.style.width = ''; popup.style.minWidth = ''; return; }
      // Desktop / wide windows: the sidebar's visible strip runs up to the note page (the resizer and the gap
      // belong to it), so center between the sidebar's left edge and the page's left edge
      let left = r.left, right = r.right;
      const pane = $('canvasPane') || document.querySelector('.canvas-pane');
      const pr = pane ? pane.getBoundingClientRect() : null;
      const overlay = isPhoneLayout() || !!global.BN_STORAGE.getState().sidebarCollapsed;
      if (!overlay && pr && pr.left >= r.right - 2 && pr.left <= r.right + 40) right = pr.left;
      const span = right - left;
      const w = Math.max(140, Math.round(span - 20));
      popup.style.minWidth = '0';
      popup.style.boxSizing = 'border-box';
      popup.style.width = w + 'px';
      popup.style.left = Math.round(left + (span - w) / 2) + 'px';
    } catch (_) {}
  }
  // keep it centered while it is shown and the window or the sidebar changes size
  window.addEventListener('resize', () => { const p = $('syncPopup'); if (p && p.classList.contains('visible')) centerPopupOnSidebar(p); });
  function hideMiniPopup() { $('syncPopup').classList.remove('visible'); popupHeld = false; popupRunAt = 0; if (popupTimer) { clearTimeout(popupTimer); popupTimer = null; } }
  const modalPrevFocus = new Map();
  const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function modalFocusables(modal) {
    return Array.from(modal.querySelectorAll(FOCUSABLE_SEL)).filter((el) => {
      if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && el.getClientRects().length > 0;
    });
  }
  function topmostOpenModal() {
    const open = document.querySelectorAll('.modal-backdrop.open');
    return open.length ? open[open.length - 1] : null;
  }
  // Keep Tab / Shift+Tab inside the active modal dialog (never leak focus to the background screen)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const modal = topmostOpenModal();
    if (!modal) return;
    const list = modalFocusables(modal);
    if (!list.length) { e.preventDefault(); return; }
    const first = list[0], last = list[list.length - 1], cur = document.activeElement;
    if (!modal.contains(cur)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
      return;
    }
    if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); }
  }, true);

  function openModal(id) {
    const modal = $(id);
    if (!modal) return;
    const prev = document.activeElement;
    if (prev && prev !== document.body && !modal.contains(prev)) modalPrevFocus.set(id, prev);
    modal.classList.add('open');
    const dlg = modal.querySelector('.modal-dialog');
    if (dlg) {
      if (!dlg.hasAttribute('role')) dlg.setAttribute('role', 'dialog');
      dlg.setAttribute('aria-modal', 'true');
      if (!dlg.hasAttribute('tabindex')) dlg.setAttribute('tabindex', '-1');
      if (!modal.contains(document.activeElement)) {
        const list = modalFocusables(modal);
        // First-launch window: the dialog itself takes focus, so the EN/TR switch shows no focus ring
        (id === 'onboardingModal' ? dlg : (list[0] || dlg)).focus({ preventScroll: true });
      }
    }
  }
  let widgetPopupPending = false, widgetPopupCloseTimer = 0, activeModalCleanup = null;
  function scheduleFinishWidgetPopup() {
    if (!widgetPopupPending) return;
    if (widgetPopupCloseTimer) clearTimeout(widgetPopupCloseTimer);
    widgetPopupCloseTimer = setTimeout(async () => {
      widgetPopupCloseTimer = 0;
      if (!widgetPopupPending) return;
      if ($('confirmModal') && $('confirmModal').classList.contains('open')) return;
      widgetPopupPending = false;
      try { if (global.BN_WIDGETS && global.BN_WIDGETS.syncNow) await global.BN_WIDGETS.syncNow(true); } catch (_) {}
      try { if (global.BN_BRIDGE && global.BN_BRIDGE.widgetPopupClosed) await global.BN_BRIDGE.widgetPopupClosed(); } catch (_) {}
    }, 55);
  }
  function closeModal(id) {
    const modal = $(id);
    if (!modal) return;
    if (id === 'confirmModal' && typeof activeModalCleanup === 'function') {
      const fn = activeModalCleanup; activeModalCleanup = null;
      try { fn(); } catch (_) {}
    }
    modal.classList.remove('open');
    const prev = modalPrevFocus.get(id);
    modalPrevFocus.delete(id);
    // Only return focus to keyboard-focused or input triggers, or blur so mouse-clicked buttons don't keep a ring
    if (document.activeElement && modal.contains(document.activeElement)) {
      if (prev && prev.isConnected && !topmostOpenModal() && (prev.tagName === 'INPUT' || prev.tagName === 'TEXTAREA' || prev.isContentEditable)) {
        prev.focus({ preventScroll: true });
      } else {
        document.activeElement.blur();
      }
    }
    if (id === 'confirmModal' && widgetPopupPending) scheduleFinishWidgetPopup();
  }

  function openConfirmDialog({ title, body, buttons }) {
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${global.BN_SEARCH.escapeHtml(title)}</h3></div><div class="modal-body"><p style="margin:0;line-height:1.5;font-size:13.5px;">${global.BN_SEARCH.escapeHtml(body)}</p></div><div class="modal-footer" id="confirmBtns"></div></div>`;
    const btnHost = $('confirmBtns');
    let mainBtn = null;
    buttons.forEach((b) => {
      const el = document.createElement('button'); el.type = 'button'; el.className = 'bn-btn ' + (b.variant || ''); el.textContent = b.label;
      el.addEventListener('click', () => { closeModal('confirmModal'); if (b.onClick) b.onClick(); });
      btnHost.appendChild(el);
      if (b.onClick && (b.variant === 'danger' || b.variant === 'primary')) mainBtn = el; // the last main action
    });
    openModal('confirmModal');
    // Enter = the dialog's main action (e.g. "Delete"), Escape keeps closing it as before
    if (mainBtn) {
      // the main action has focus when the dialog opens (Tab still reaches Cancel)
      try { mainBtn.focus({ preventScroll: true, focusVisible: false }); } catch (_) { try { mainBtn.focus(); } catch (__) {} }
      const onKey = (ev) => {
        if (!mainBtn.isConnected || !$('confirmModal').classList.contains('open')) { document.removeEventListener('keydown', onKey, true); return; }
        if (ev.key !== 'Enter' || ev.repeat || ev.isComposing || ev.shiftKey || ev.ctrlKey || ev.altKey || ev.metaKey) return;
        const a = document.activeElement;
        if (a && a !== mainBtn && $('confirmModal').contains(a) && a.tagName === 'BUTTON') return; // another focused button: Enter presses that one
        ev.preventDefault(); ev.stopPropagation();
        document.removeEventListener('keydown', onKey, true);
        mainBtn.click();
      };
      document.addEventListener('keydown', onKey, true);
    }
  }

  // ------------------------------------------------------------------------
  // Onboarding Modal (with equal top/bottom margins on One-Time Import card)
  // ------------------------------------------------------------------------
  function openOnboardingModal(step) {
    const state = global.BN_STORAGE.getState(), host = $('onboardingModal');
    if (step === 'choose') {
      const webWarnHtml = isPureWebMode ? `<div class="ob-web-warn">⚠ ${global.BN_SEARCH.escapeHtml(t('obWebCookieWarn'))}</div>` : '';
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obTitle')}</h2><p class="modal-subtitle">${t('obSubtitle')}</p></div><div class="segmented"><button type="button" class="${state.settings.language === 'en' ? 'active' : ''}" data-ob-lang="en">EN</button><button type="button" class="${state.settings.language === 'tr' ? 'active' : ''}" data-ob-lang="tr">TR</button></div></div><div class="modal-body">${webWarnHtml}<div class="mode-cards"><button type="button" class="mode-card" id="obPickLocal"><div class="mode-card-title">💾 ${t('obLocalTitle')}</div><div class="mode-card-desc">${t('obLocalDesc')}</div></button><button type="button" class="mode-card" id="obPickSync"><div class="mode-card-title">☁️ ${t('obSyncTitle')}</div><div class="mode-card-desc">${t('obSyncDesc')}</div></button></div></div></div>`;
      host.querySelectorAll('[data-ob-lang]').forEach((b) => b.addEventListener('click', () => { applyLanguageChange(b.getAttribute('data-ob-lang')); openOnboardingModal('choose'); }));
      $('obPickLocal').addEventListener('click', () => {
        pendingOnboardingLocalImport = true;
        pendingImportService = '';
        const inp = $('importFileInput');
        inp.accept = '.md,.txt,.json,.html,.htm,.mht,.rtf,.csv,.jex,.enex';
        inp.value = '';
        inp.click();
      });
      $('obPickSync').addEventListener('click', () => openOnboardingModal('google_sync'));
      openModal('onboardingModal'); return;
    }
    if (step === 'local_import') {
      const pills = global.BN_PLUGINS.PROVIDERS.map((p) => `<button type="button" class="bn-btn sm" data-ob-import="${p.id}">${p.name}</button>`).join('');
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obImportTitle')}</h2><p class="modal-subtitle">${t('obImportDesc')}</p></div></div><div class="modal-body"><div class="setting-card import-card"><div class="import-service-pills">${pills}</div><div id="obImportStatus" class="setting-desc"></div></div></div><div class="modal-footer"><button type="button" class="bn-btn" id="obBackBtn">${t('obBack')}</button><button type="button" class="bn-btn primary" id="obFinishLocalBtn">${t('obStartLocal')}</button></div></div>`;
      host.querySelectorAll('[data-ob-import]').forEach((b) => b.addEventListener('click', () => { const id = b.getAttribute('data-ob-import'), meta = global.BN_PLUGINS.getProviderMeta(id); pendingImportService = id; $('importFileInput').accept = (meta && meta.accept) || '*'; $('importFileInput').click(); }));
      $('obBackBtn').addEventListener('click', () => openOnboardingModal('choose'));
      $('obFinishLocalBtn').addEventListener('click', () => { state.mode = 'local'; state.onboarded = true; global.BN_STORAGE.persist(true); updateSyncStatusUI(); closeModal('onboardingModal'); });
      return;
    }
    if (step === 'google_sync') {
      const obBi = global.BN_GOOGLE_SYNC.getBuiltinClientId ? global.BN_GOOGLE_SYNC.getBuiltinClientId() : '';
      const hintText = obBi ? t('googleBuiltinDesc') : (isPureWebMode ? t('obGoogleHintWeb') : t('obGoogleHintNative'));
      const liveUri = getLiveRedirectUri();
      const webOrigin = (isPureWebMode && window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obGoogleConnect')}</h2><p class="modal-subtitle">${hintText}</p></div></div><div class="modal-body">${obBi ? `<div class="setting-card"><button type="button" class="bn-btn primary" id="obGoogleBuiltinBtn" style="width:100%;">${t('googleBuiltinBtn')}</button></div><details${state.google.clientId && state.google.clientId !== obBi ? ' open' : ''}><summary class="setting-desc" style="cursor:pointer;margin:8px 0;">${t('googleCustomClient')}</summary>` : ''}<div class="setting-card"><div class="setting-row" style="margin-bottom:6px;"><label class="setting-label" style="margin:0;">${t('obGoogleClientId')}</label><button type="button" class="bn-btn sm" id="btnObImportOAuthJson">${t('oauthImportJsonBtn')}</button><input id="obOAuthJsonFileInput" type="file" accept=".json,application/json" style="display:none;" /></div><input id="obGoogleClientIdInput" class="bn-input mono" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" value="${global.BN_SEARCH.escapeHtml(state.google.clientId && state.google.clientId !== obBi ? state.google.clientId : '')}" placeholder="xxxx.apps.googleusercontent.com" />${isPureWebMode ? '' : `<label class="setting-label" style="margin-top:6px;">${t('obGoogleClientSecret')}</label><input id="obGoogleSecretInput" class="bn-input mono" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" value="${global.BN_SEARCH.escapeHtml(state.google.clientSecret || '')}" placeholder="GOCSPX-..." />`}${webOrigin ? `<div class="setting-desc" style="margin-top:6px;">Origin: <code>${global.BN_SEARCH.escapeHtml(webOrigin)}</code></div>` : ''}<div class="setting-desc" style="margin-top:4px;">Redirect URI: <code>${global.BN_SEARCH.escapeHtml(liveUri)}</code></div><label class="setting-label" style="margin-top:6px;">${t('obAccessToken')}</label><input id="obGoogleTokenInput" class="bn-input mono" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="ya29...." /><div id="obGoogleErr" class="setting-desc" style="color:var(--danger);"></div></div>${obBi ? '</details>' : ''}</div><div class="modal-footer"><button type="button" class="bn-btn" id="obBackBtn">${t('obBack')}</button><button type="button" class="bn-btn" id="obSkipSyncBtn">${t('obSkip')}</button><button type="button" class="bn-btn primary" id="obConnectSyncBtn">${t('obContinueSync')}</button></div></div>`;
      $('btnObImportOAuthJson').addEventListener('click', () => { $('obOAuthJsonFileInput').value = ''; $('obOAuthJsonFileInput').click(); });
      $('obOAuthJsonFileInput').addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) importOAuthJsonFile(f, { clientIdInputId: 'obGoogleClientIdInput', secretInputId: 'obGoogleSecretInput', errElId: 'obGoogleErr' });
      });
      $('obBackBtn').addEventListener('click', () => openOnboardingModal('choose'));
      if ($('obGoogleBuiltinBtn')) $('obGoogleBuiltinBtn').addEventListener('click', async () => {
        try {
          await global.BN_GOOGLE_SYNC.signInBuiltin();
          bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true); closeModal('onboardingModal'); restartPeriodicSync(); runFullSync(true);
        } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); }
      });
      $('obSkipSyncBtn').addEventListener('click', () => { state.mode = 'local'; state.onboarded = true; global.BN_STORAGE.persist(true); updateSyncStatusUI(); closeModal('onboardingModal'); });
      $('obConnectSyncBtn').addEventListener('click', async () => {
        $('obGoogleErr').textContent = '';
        $('obGoogleErr').style.color = 'var(--danger)';
        try {
          const secEl = $('obGoogleSecretInput');
          await global.BN_GOOGLE_SYNC.signIn($('obGoogleClientIdInput').value, $('obGoogleTokenInput').value, secEl ? secEl.value : '');
          bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true); closeModal('onboardingModal'); restartPeriodicSync(); runFullSync(true);
        } catch (err) { $('obGoogleErr').textContent = err.message || String(err); }
      });
    }
  }

  // ------------------------------------------------------------------------
  // Settings Modal (5 Tabs, Zero Snapshots / Zero 0x00 Gutter)
  // ------------------------------------------------------------------------
  function openSettingsModal(tab) { if (tab) settingsTab = tab; renderSettingsModal(true); openModal('settingsModal'); }

  function renderSettingsModal(forceRebuild) {
    const host = $('settingsModal');
    const isDesk = !!global.BN_BRIDGE.isDesktop;
    if (!isDesk && settingsTab === 'desktop') settingsTab = 'appearance';
    const existingDialog = host.querySelector('.modal-dialog.settings-fixed');
    const existingBody = $('settingsTabBody');
    if (!forceRebuild && existingDialog && existingBody) {
      host.querySelectorAll('[data-stab]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-stab') === settingsTab);
      });
      existingBody.scrollTop = 0;
      if (settingsTab === 'appearance') renderSettingsAppearance(existingBody);
      else if (settingsTab === 'general') renderSettingsGeneral(existingBody);
      else if (settingsTab === 'desktop') renderSettingsDesktop(existingBody);
      else if (settingsTab === 'sync') renderSettingsSync(existingBody);
      else if (settingsTab === 'data') renderSettingsData(existingBody);
      return;
    }
    const tabs = [
      { id: 'appearance', label: '🎨 ' + t('tabAppearance') },
      { id: 'general', label: '✨ ' + t('tabGeneral') },
      ...(isDesk ? [{ id: 'desktop', label: '⌨️ ' + t('tabDesktop') }] : []),
      { id: 'sync', label: '☁️ ' + t('tabSync') },
      { id: 'data', label: '📦 ' + t('tabData') }
    ];
    const noAnimClass = host.classList.contains('open') ? ' no-enter-anim' : '';
    // Version + refresh sit next to the "Settings" title; opening the settings checks for an update right away
    host.innerHTML = `<div class="modal-dialog settings-fixed${noAnimClass}"><div class="modal-header"><div class="settings-title-wrap"><h2 class="modal-title">${t('settingsTitle')}</h2><div class="settings-version"><span class="settings-version-num">v${global.BN_SEARCH.escapeHtml(parseVersion(APP_VERSION) ? APP_VERSION : 'dev')}</span><button type="button" class="settings-version-btn" id="btnCheckUpdate" title="${global.BN_SEARCH.escapeHtml(t('updateCheckNow'))}" aria-label="${global.BN_SEARCH.escapeHtml(t('updateCheckNow'))}"><svg class="ver-spin-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v4.5h-4.5"/></svg></button><span id="settingsVersionText"></span></div></div><button type="button" class="icon-btn" id="btnCloseSettings">✕</button></div><div class="settings-layout"><nav class="settings-nav">${tabs.map((tb) => `<button type="button" class="settings-nav-btn ${tb.id === settingsTab ? 'active' : ''}" data-stab="${tb.id}">${tb.label}</button>`).join('')}</nav><div class="settings-content" id="settingsTabBody"></div></div></div>`;
    $('btnCloseSettings').addEventListener('click', () => { recordingHotkey = false; closeModal('settingsModal'); });
    const runVersionCheck = async (silent) => {
      const btn = $('btnCheckUpdate'), txt = $('settingsVersionText');
      if (!btn || btn.disabled) return;
      btn.classList.add('spinning'); btn.disabled = true;
      if (txt) txt.textContent = t('updateChecking');
      let latest = null;
      // The icon keeps turning at least 0.8 s, so a quick (cached) answer still shows that a check happened
      const minSpin = new Promise((r) => setTimeout(r, 800));
      try { latest = await checkForUpdate(true, { keepOpen: true, silent: silent === true, fresh: true }); } catch (_) { latest = null; }
      await minSpin;
      if (!btn.isConnected) return;
      btn.classList.remove('spinning'); btn.disabled = false;
      if (txt && latest !== null) txt.textContent = latest ? t('updateNewVersion', { v: latest }) : t('updateUpToDate');
      else if (txt) txt.textContent = t('updateCheckFailed');
      // "New vX" opens the download prompt
      if (txt) {
        const has = !!latest;
        txt.classList.toggle('has-update', has);
        if (has) { txt.setAttribute('role', 'button'); txt.tabIndex = 0; txt.title = t('updateDownload'); }
        else { txt.removeAttribute('role'); txt.removeAttribute('tabindex'); txt.removeAttribute('title'); }
      }
    };
    const openUpdatePrompt = () => { const txt = $('settingsVersionText'); if (txt && txt.classList.contains('has-update')) checkForUpdate(true, { keepOpen: true }); };
    $('settingsVersionText').addEventListener('click', openUpdatePrompt);
    $('settingsVersionText').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openUpdatePrompt(); } });
    $('btnCheckUpdate').addEventListener('click', () => runVersionCheck(false));
    if (!noAnimClass) setTimeout(() => runVersionCheck(true), 250);
    host.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => { recordingHotkey = false; settingsTab = b.getAttribute('data-stab'); renderSettingsModal(false); }));
    const body = $('settingsTabBody');
    if (settingsTab === 'appearance') renderSettingsAppearance(body);
    else if (settingsTab === 'general') renderSettingsGeneral(body);
    else if (settingsTab === 'desktop') renderSettingsDesktop(body);
    else if (settingsTab === 'sync') renderSettingsSync(body);
    else if (settingsTab === 'data') renderSettingsData(body);
  }

  function renderSettingsAppearance(body) {
    const state = global.BN_STORAGE.getState(), realNote = global.BN_STORAGE.getActiveNote();
    const isBlank = !realNote && global.BN_STORAGE.isBlankCanvas && global.BN_STORAGE.isBlankCanvas();
    const note = realNote || (isBlank ? global.BN_STORAGE.getBlankDraftStyle() : null);
    if (styleScope === 'note' && realNote && styleLockedNote(realNote)) styleScope = 'global'; // locked / protected: only the general style
    const isNote = styleScope === 'note' && !!note, g = state.settings.globalStyle;
    const curBg = isNote ? (note.bgStyle || g.bgStyle) : g.bgStyle, curFont = isNote ? (note.fontFamily || g.fontFamily) : g.fontFamily;
    const curBgIsColor = isColorBg(curBg);
    const curBgHex = curBgIsColor ? parseColorBg(curBg) : (isColorBg(g.bgStyle) ? parseColorBg(g.bgStyle) : '#1e293b');
    const curColor = isNote ? (note.fontColor || g.fontColor) : g.fontColor, curSize = isNote ? (note.fontSize || g.fontSize) : g.fontSize;
    const curMargin = g.marginX != null ? g.marginX : 60;
    const curCardGap = g.cardGap != null ? g.cardGap : 5;
    const curCmdOp = isNote ? global.BN_STORAGE.getEffectiveStyle(realNote || undefined).cmdOpacity : (g.cmdOpacity != null ? Number(g.cmdOpacity) : 1);
    const wCfg = state.settings.widget || (state.settings.widget = { theme: 'app', opacity: 0.75, fontSize: 15, showTitle: true });
    const curWidgetOp = Math.min(1, Math.max(0.15, Number(wCfg.opacity) || 0.75));
    const curCustomOp = g.customBgOpacity != null ? g.customBgOpacity : 0.5;
    const curSeason = g.seasonalMode || 'auto';
    const curPreset = FONT_PRESETS.find((f) => f.value === curFont) || { label: curFont.split(',')[0].replace(/['"]/g, ''), value: curFont };
    const esc = global.BN_SEARCH.escapeHtml;
    const customThumb = g.customBgDataUrl ? `background-image:url('${esc(g.customBgDataUrl)}')` : '';

    const updateTargetStyle = (key, val, rerender) => {
      if (isNote) {
        if (realNote) { global.BN_STORAGE.updateNote(realNote.id, { [key]: val }); updateCanvasDates(); scheduleEditSync(); }
        else { global.BN_STORAGE.updateBlankDraftStyle({ [key]: val }); }
      } else { state.settings.globalStyle[key] = val; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); }
      applyCanvasStyle(); if (rerender !== false) renderSettingsAppearance(body);
    };

    const customBgCardHtml = `<div class="setting-card">` +
      `<div class="setting-row"><div><div class="setting-label">${t('customBgTitle')}</div><div class="setting-desc">${t('customBgHint')}</div></div>` +
      `<div style="display:flex;align-items:center;gap:8px;">` +
      (g.customBgDataUrl ? `<div class="custom-bg-preview-thumb" style="${customThumb}"></div>` : '') +
      `<button type="button" class="bn-btn sm" id="btnPickCustomBg">${t('customBgPickBtn')}</button>` +
      (g.customBgDataUrl ? `<button type="button" class="bn-btn danger sm" id="btnClearCustomBg">${t('customBgClearBtn')}</button>` : '') +
      `</div></div>` +
      `<div class="setting-row slider-row"><div class="setting-label">${t('customBgOpacityLabel')} (<span id="customBgOpVal">${Math.round(curCustomOp * 100)}%</span>)</div><input id="customBgOpRange" type="range" min="0.05" max="1" step="0.01" value="${curCustomOp}" /></div>` +
      (curBg === 'seasonal' ? `<div class="setting-row"><div class="setting-label">${t('seasonModeLabel')}</div><div class="segmented">${['auto', 'spring', 'summer', 'autumn', 'winter'].map((sm) => `<button type="button" class="${curSeason === sm ? 'active' : ''}" data-season-pick="${sm}">${t('season' + sm[0].toUpperCase() + sm.slice(1))}</button>`).join('')}</div></div>` : '') +
      `</div>`;

    body.innerHTML = `<div class="setting-card"><div class="setting-row scope-row"><div class="setting-label">${t('scopeLabel')}</div><div style="display:flex;gap:8px;align-items:center;"><div class="segmented"><button type="button" class="${!isNote ? 'active' : ''}" id="scopeGlobalBtn">${t('scopeGlobal')}</button><button type="button" class="${isNote ? 'active' : ''}" id="scopeNoteBtn">${t('scopeNote')}</button></div>${isNote ? `<button type="button" class="bn-btn sm" id="resetNoteStyleBtn">${t('resetToGlobal')}</button>` : ''}</div></div></div>
      <div class="setting-card"><div class="setting-label">${t('bgLabel')}</div><div class="bg-grid">${BG_STYLES.map((bg) => {
        const active = bg === 'color' ? curBgIsColor : curBg === bg;
        const styleAttr = bg === 'custom' ? customThumb : (bg === 'color' && curBgIsColor ? `background:${curBgHex}` : '');
        const inner = bg === 'color' ? '<span class="bg-colorwheel-icon"></span>' : '';
        return `<button type="button" class="bg-swatch ${active ? 'active' : ''}" data-bg-pick="${bg}"><span class="bg-preview ${bg}" style="${styleAttr}">${inner}</span><span>${t('bg' + bg[0].toUpperCase() + bg.slice(1))}</span></button>`;
      }).join('')}</div><input id="settingsBgColorPicker" type="color" value="${curBgHex}" style="position:absolute;opacity:0;width:1px;height:1px;pointer-events:none;" /></div>
      ${customBgCardHtml}
      <div class="setting-card"><div class="setting-row font-family-row"><div class="setting-label">${t('fontFamilyLabel')}</div><div class="font-picker-wrap"><button type="button" id="fontPickerTrigger" class="font-picker-trigger" style="font-family:${esc(curFont)};"><span>${esc(curPreset.label)}</span><span>▾</span></button><div id="fontPickerMenu" class="font-picker-menu">${FONT_PRESETS.map((f) => `<button type="button" class="font-picker-opt ${curFont === f.value ? 'active' : ''}" data-font-val="${esc(f.value)}" style="font-family:${esc(f.value)};"><span>${esc(f.label)}</span><span style="font-size:11px;opacity:0.65;">ğüşıöç</span></button>`).join('')}</div></div></div><div class="setting-row font-custom-row"><input id="customFontInput" class="bn-input" style="flex:1;" placeholder="${t('customFontPlaceholder')}" value="${esc(curFont)}" /><button type="button" class="bn-btn sm" id="applyCustomFontBtn">${t('save')}</button></div><div class="setting-row"><div class="setting-label">${t('fontColorLabel')}</div><div class="color-palette">${COLOR_PRESETS.map((c) => `<button type="button" class="color-dot ${curColor === c ? 'active' : ''}" data-color-pick="${c}" title="${c}" style="background:${c === 'auto' ? 'conic-gradient(#1b1f24 0 50%, #f8fafc 50% 100%)' : c};"></button>`).join('')}<input id="customColorPicker" type="color" value="${isHexColor(curColor) ? curColor : '#63b3ff'}" style="width:28px;height:26px;border:none;background:transparent;cursor:pointer;" /></div></div></div>
      <div class="setting-card"><div class="setting-row slider-row"><div class="setting-label">${t('fontSizeLabel')} (<span id="fontSizeVal">${curSize}px</span>)</div><input id="fontSizeRange" type="range" min="10" max="26" value="${curSize}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('lineHeightLabel')} (<span id="lineHeightVal">${g.lineHeight}</span>)</div><input id="lineHeightRange" type="range" min="1" max="3" step="0.05" value="${g.lineHeight}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('marginXLabel')} (<span id="marginXVal">${curMargin}px</span>)</div><input id="marginXRange" type="range" min="0" max="600" step="1" value="${curMargin}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('cardGapLabel')} (<span id="cardGapVal">${curCardGap}px</span>)</div><input id="cardGapRange" type="range" min="0" max="24" step="1" value="${curCardGap}" /></div><div class="setting-row slider-row" title="${t('cmdOpacityDesc')}"><div class="setting-label">${t('cmdOpacityLabel')} (<span id="cmdOpVal">${Math.round(curCmdOp * 100)}%</span>)</div><input id="cmdOpRange" type="range" min="0" max="1" step="0.01" value="${curCmdOp}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('widgetMenuOpacity')} (<span id="widgetOpVal">${Math.round(curWidgetOp * 100)}%</span>)</div><input id="widgetOpRange" type="range" min="0.15" max="1" step="0.01" value="${curWidgetOp}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('maxWidthLabel')} (<span id="maxWidthVal">${g.maxWidth}px</span>)</div><input id="maxWidthRange" type="range" min="540" max="2500" step="20" value="${g.maxWidth}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('acrylicBlurLabel')} (<span id="acrylicBlurVal">${g.acrylicBlur}px</span>)</div><input id="acrylicBlurRange" type="range" min="8" max="48" value="${g.acrylicBlur}" /></div><div class="setting-row slider-row"><div class="setting-label">${t('acrylicOpacityLabel')} (<span id="acrylicOpacityVal">${Math.round(g.acrylicOpacity * 100)}%</span>)</div><input id="acrylicOpacityRange" type="range" min="0.05" max="0.95" step="0.01" value="${g.acrylicOpacity}" /></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('showLineNumbersLabel')}</div><div class="setting-desc">${t('showLineNumbersDesc')}</div></div><label class="toggle"><input id="chkLineNumbers" type="checkbox" ${(isNote ? ((typeof note.showLineNumbers === 'boolean') ? note.showLineNumbers : !!state.settings.showLineNumbers) : !!state.settings.showLineNumbers) ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row setting-row-word-wrap"><div><div class="setting-label">${t('wordWrapLabel')}</div><div class="setting-desc">${t('wordWrapDesc')}</div></div><label class="toggle"><input id="chkWordWrap" type="checkbox" ${(isNote ? ((typeof note.wordWrap === 'boolean') ? note.wordWrap : (state.settings.wordWrap !== false)) : (state.settings.wordWrap === true)) ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div><div class="setting-label">${t('lineRulesLabel')}</div><div class="setting-desc">${t('lineRulesDesc')}</div></div><label class="toggle"><input id="chkLineRules" type="checkbox" ${state.settings.showLineRules ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row line-rule-row${state.settings.showLineRules ? '' : ' is-off'}" id="lineRuleRow"><div class="segmented" id="segLineRuleStyle">${['line', 'dots'].map((m) => `<button type="button" data-rule-style="${m}" class="${(state.settings.lineRuleStyle === 'dots' ? 'dots' : 'line') === m ? 'active' : ''}"><span class="rule-swatch rule-swatch-${m}"></span>${t(m === 'dots' ? 'lineRuleDots' : 'lineRuleLine')}</button>`).join('')}</div><label class="line-rule-op"><span>${t('lineRuleOpacity')}</span><input id="lineRuleOpRange" type="range" min="0.05" max="1" step="0.01" value="${clampRuleOpacity(state.settings.lineRuleOpacity)}" /><span id="lineRuleOpVal" class="mono">${Math.round(clampRuleOpacity(state.settings.lineRuleOpacity) * 100)}%</span></label></div><div class="setting-row"><div><div class="setting-label">${t('pasteFormatLabel')}</div><div class="setting-desc">${t('pasteFormatDesc')}</div></div><div class="segmented" id="segPasteFormat">${['ask', 'keep', 'plain'].map((m) => `<button type="button" data-paste-mode="${m}" class="${(state.settings.pasteFormatMode || 'ask') === m ? 'active' : ''}">${t('pasteMode_' + m)}</button>`).join('')}</div></div></div>`;

    $('scopeGlobalBtn').addEventListener('click', () => { styleScope = 'global'; renderSettingsAppearance(body); });
    $('scopeNoteBtn').addEventListener('click', () => { if (realNote && styleBlocked(realNote)) return; styleScope = 'note'; renderSettingsAppearance(body); });
    if ($('resetNoteStyleBtn')) $('resetNoteStyleBtn').addEventListener('click', () => {
      if (realNote) { global.BN_STORAGE.updateNote(realNote.id, { bgStyle: null, fontFamily: null, fontColor: null, fontSize: null, lineRuleStyle: null, showLineNumbers: null, wordWrap: null, cmdOpacity: null, typewriter: null, typeSound: null, lampColor: null }); updateCanvasDates(); scheduleEditSync(); }
      else { global.BN_STORAGE.resetBlankDraftStyle(); }
      applyCanvasStyle(); renderSettingsAppearance(body);
    });
    body.querySelectorAll('[data-bg-pick]').forEach((b) => b.addEventListener('click', () => {
      const bg = b.getAttribute('data-bg-pick');
      if (bg === 'color') {
        const pk = $('settingsBgColorPicker');
        if (pk) { try { if (typeof pk.showPicker === 'function') pk.showPicker(); else pk.click(); } catch (_) { pk.click(); } }
        return;
      }
      if (bg === 'custom' && !g.customBgDataUrl) {
        customBgTargetScope = isNote ? 'note' : 'global';
        $('customBgFileInput').click();
        return;
      }
      updateTargetStyle('bgStyle', bg);
    }));
    if ($('settingsBgColorPicker')) {
      $('settingsBgColorPicker').addEventListener('input', (e) => {
        const hex = String(e.target.value || '#1e293b').toLowerCase();
        updateTargetStyle('bgStyle', 'color:' + hex, false);
        body.querySelectorAll('[data-bg-pick]').forEach((x) => x.classList.toggle('active', x.getAttribute('data-bg-pick') === 'color'));
        const prev = body.querySelector('[data-bg-pick="color"] .bg-preview.color');
        if (prev) prev.style.background = hex;
      });
      $('settingsBgColorPicker').addEventListener('change', (e) => {
        updateTargetStyle('bgStyle', 'color:' + String(e.target.value || '#1e293b').toLowerCase(), true);
      });
    }
    $('btnPickCustomBg').addEventListener('click', () => {
      customBgTargetScope = isNote ? 'note' : 'global';
      $('customBgFileInput').click();
    });
    if ($('btnClearCustomBg')) {
      $('btnClearCustomBg').addEventListener('click', () => {
        if (g.customBgDriveId) global.BN_STORAGE.queueRemoteDriveDelete(g.customBgDriveId);
        g.customBgDataUrl = '';
        g.customBgDriveId = '';
        g.customBgMime = '';
        if (g.bgStyle === 'custom') g.bgStyle = 'acrylic';
        state.notes.forEach((n) => { if (n.bgStyle === 'custom' && !n.customBgDataUrl) n.bgStyle = null; });
        state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty();
        global.BN_STORAGE.persist();
        applyCanvasStyle();
        if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(true);
        renderSettingsAppearance(body);
      });
    }
    $('customBgOpRange').addEventListener('input', (e) => {
      g.customBgOpacity = Math.round(Number(e.target.value) * 100) / 100;
      $('customBgOpVal').textContent = Math.round(g.customBgOpacity * 100) + '%';
      state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty();
      global.BN_STORAGE.persist();
      applyCanvasStyle();
      if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(true);
    });
    body.querySelectorAll('[data-season-pick]').forEach((b) => b.addEventListener('click', () => {
      g.seasonalMode = b.getAttribute('data-season-pick');
      state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty();
      global.BN_STORAGE.persist();
      applyCanvasStyle();
      renderSettingsAppearance(body);
    }));
    $('fontPickerTrigger').addEventListener('click', (ev) => { ev.stopPropagation(); $('fontPickerMenu').classList.toggle('open'); });
    body.querySelectorAll('[data-font-val]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('fontFamily', b.getAttribute('data-font-val'))));
    $('applyCustomFontBtn').addEventListener('click', () => { const v = $('customFontInput').value.trim(); if (v) updateTargetStyle('fontFamily', v); });
    body.querySelectorAll('[data-color-pick]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('fontColor', b.getAttribute('data-color-pick'))));
    $('customColorPicker').addEventListener('input', (e) => { body.querySelectorAll('[data-color-pick]').forEach((d) => d.classList.remove('active')); updateTargetStyle('fontColor', e.target.value, false); });
    $('fontSizeRange').addEventListener('input', (e) => { const v = Number(e.target.value); $('fontSizeVal').textContent = v + 'px'; updateTargetStyle('fontSize', v, false); });
    $('lineHeightRange').addEventListener('input', (e) => { g.lineHeight = Math.round(Number(e.target.value) * 100) / 100; $('lineHeightVal').textContent = String(g.lineHeight); state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('marginXRange').addEventListener('input', (e) => { g.marginX = Number(e.target.value); $('marginXVal').textContent = g.marginX + 'px'; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('cmdOpRange').addEventListener('input', (e) => {
      const op = Math.round(Number(e.target.value) * 100) / 100;
      $('cmdOpVal').textContent = Math.round(op * 100) + '%';
      updateTargetStyle('cmdOpacity', op, false);
    });
    $('cmdOpRange').addEventListener('change', () => { if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false); });
    $('widgetOpRange').addEventListener('input', (e) => {
      const op = Math.round(Number(e.target.value) * 100) / 100;
      wCfg.opacity = op;
      $('widgetOpVal').textContent = Math.round(op * 100) + '%';
      state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt);
      global.BN_STORAGE.notifyCloudDirty();
      global.BN_STORAGE.persist();
      if (global.BN_WIDGETS) global.BN_WIDGETS.scheduleSync();
    });
    $('widgetOpRange').addEventListener('change', () => { if (global.BN_WIDGETS) global.BN_WIDGETS.syncNow(false); });
    $('cardGapRange').addEventListener('input', (e) => { g.cardGap = Number(e.target.value); $('cardGapVal').textContent = g.cardGap + 'px'; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('maxWidthRange').addEventListener('input', (e) => { g.maxWidth = Number(e.target.value); $('maxWidthVal').textContent = g.maxWidth + 'px'; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicBlurRange').addEventListener('input', (e) => { g.acrylicBlur = Number(e.target.value); $('acrylicBlurVal').textContent = g.acrylicBlur + 'px'; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicOpacityRange').addEventListener('input', (e) => { g.acrylicOpacity = Number(e.target.value); $('acrylicOpacityVal').textContent = Math.round(g.acrylicOpacity * 100) + '%'; state.settings.updatedAt = global.BN_STORAGE.laterThan(state.settings.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('chkLineNumbers').addEventListener('change', (e) => {
      if (isNote) updateTargetStyle('showLineNumbers', !!e.target.checked);
      else { state.settings.showLineNumbers = e.target.checked; global.BN_STORAGE.persist(); applyCanvasStyle(); }
    });
    if ($('chkWordWrap')) $('chkWordWrap').addEventListener('change', (e) => {
      if (isNote) updateTargetStyle('wordWrap', !!e.target.checked);
      else { state.settings.wordWrap = e.target.checked; global.BN_STORAGE.persist(); applyCanvasStyle(); }
    });
    $('chkLineRules').addEventListener('change', (e) => { state.settings.showLineRules = e.target.checked; $('lineRuleRow').classList.toggle('is-off', !e.target.checked); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    body.querySelectorAll('[data-rule-style]').forEach((b) => b.addEventListener('click', () => {
      state.settings.lineRuleStyle = b.getAttribute('data-rule-style');
      if (!state.settings.showLineRules) { state.settings.showLineRules = true; $('chkLineRules').checked = true; $('lineRuleRow').classList.remove('is-off'); }
      body.querySelectorAll('[data-rule-style]').forEach((x) => x.classList.toggle('active', x === b));
      global.BN_STORAGE.persist(); applyCanvasStyle();
    }));
    $('lineRuleOpRange').addEventListener('input', (e) => {
      state.settings.lineRuleOpacity = clampRuleOpacity(e.target.value);
      $('lineRuleOpVal').textContent = Math.round(state.settings.lineRuleOpacity * 100) + '%';
      document.documentElement.style.setProperty('--rule-op', String(state.settings.lineRuleOpacity));
    });
    $('lineRuleOpRange').addEventListener('change', () => { global.BN_STORAGE.persist(); applyCanvasStyle(); });
    body.querySelectorAll('[data-paste-mode]').forEach((b) => b.addEventListener('click', () => {
      state.settings.pasteFormatMode = b.getAttribute('data-paste-mode');
      body.querySelectorAll('[data-paste-mode]').forEach((x) => x.classList.toggle('active', x === b));
      global.BN_STORAGE.persist();
    }));
  }

  // ------------------------------------------------------------------------
  // Note widgets: note picker + settings card
  // ------------------------------------------------------------------------
  function openWidgetNotePicker(onPick, showStatus) {
    const esc = global.BN_SEARCH.escapeHtml;
    const notes = global.BN_STORAGE.getActiveNotes();
    const hasW = (nid) => !!(showStatus && global.BN_WIDGETS && global.BN_WIDGETS.hasWidget && global.BN_WIDGETS.hasWidget(nid));
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🪟 ${t('widgetPickTitle')}</h3><button type="button" class="icon-btn" id="btnCloseWidgetPick">✕</button></div>` +
      `<div class="modal-body"><input id="widgetPickSearch" class="bn-input" placeholder="${t('searchPlaceholder')}" style="width:100%;margin-bottom:8px;" />` +
      `<div id="widgetPickList" class="widget-pick-list">${notes.map((n) => `<button type="button" class="widget-pick-item" data-wpick="${esc(n.id)}"><span class="widget-pick-title">${esc(n.title || t('untitled'))}${hasW(n.id) ? ` <span style="opacity:.7;font-size:11px;">(${esc(t('widgetClose'))})</span>` : ''}</span><span class="widget-pick-snippet">${isNoteLocked(n) ? '🔒' : esc(String(n.content || '').split('\n').find((l) => l.trim()) || '').slice(0, 80)}</span></button>`).join('')}</div></div></div>`;
    $('btnCloseWidgetPick').addEventListener('click', () => closeModal('confirmModal'));
    $('widgetPickSearch').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $('widgetPickList').querySelectorAll('[data-wpick]').forEach((b) => { b.style.display = !q || b.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    });
    $('widgetPickList').querySelectorAll('[data-wpick]').forEach((b) => b.addEventListener('click', () => {
      closeModal('confirmModal');
      onPick(b.getAttribute('data-wpick'));
      if (!showStatus) showMiniPopup(t('appName'), t('widgetAssignedToast'), 'info');
    }));
    openModal('confirmModal');
    setTimeout(() => { if ($('widgetPickSearch')) $('widgetPickSearch').focus(); }, 60);
  }

  async function addActiveNoteAsWidget(noteId) {
    const id = noteId || (global.BN_STORAGE.getActiveNote() || {}).id;
    if (!id || !global.BN_WIDGETS || !global.BN_WIDGETS.isSupported()) return;
    if (global.BN_WIDGETS.hasWidget && global.BN_WIDGETS.hasWidget(id)) return;
    const ok = await global.BN_WIDGETS.addWidgetForNote(id);
    showMiniPopup(t('appName'), ok ? (global.BN_BRIDGE.isDesktop ? t('widgetAddedDesktopToast') : t('widgetAddedAndroidToast')) : t('widgetAddManualAndroid'), 'info');
  }

  async function toggleNoteWidget(noteId) {
    const id = noteId || (global.BN_STORAGE.getActiveNote() || {}).id;
    if (!id || !global.BN_WIDGETS || !global.BN_WIDGETS.isSupported()) return;
    if (global.BN_WIDGETS.hasWidget && global.BN_WIDGETS.hasWidget(id)) {
      const removed = await global.BN_WIDGETS.removeWidgetForNote(id);
      if (removed) showMiniPopup(t('appName'), t('widgetRemovedToast'), 'info');
      return;
    }
    await addActiveNoteAsWidget(id);
  }

  function renderWidgetSettingsCard() {
    if (!global.BN_WIDGETS || !global.BN_WIDGETS.isSupported()) return '';
    const w = global.BN_WIDGETS.getSettings();
    return `<div class="setting-card"><div class="setting-label">🪟 ${t('widgetSettingsTitle')}</div><div class="setting-desc" style="margin-bottom:8px;">${global.BN_BRIDGE.isDesktop ? t('widgetSettingsDescDesktop') : t('widgetSettingsDescAndroid')}</div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetOpacityLabel')} (<span id="widgetOpacityVal">${Math.round(w.opacity * 100)}%</span>)</div><input id="widgetOpacityRange" type="range" min="0.5" max="1" step="0.01" value="${w.opacity}" /></div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetFontSizeLabel')} (<span id="widgetFontVal">${w.fontSize}px</span>)</div><input id="widgetFontRange" type="range" min="10" max="22" step="1" value="${w.fontSize}" /></div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetShowTitleLabel')}</div><label class="toggle"><input id="chkWidgetTitle" type="checkbox" ${w.showTitle !== false ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div class="setting-row"><div class="setting-desc">${t('widgetAddHint')}</div><button type="button" class="bn-btn sm primary" id="btnAddWidget">＋ ${t('widgetAddBtn')}</button></div></div>`;
  }

  function bindWidgetSettingsCard(body, rerender) {
    if (!$('btnAddWidget')) return;
    const s = global.BN_STORAGE.getState().settings;
    const w = global.BN_WIDGETS.getSettings();
    const save = () => { s.widget = w; s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); global.BN_WIDGETS.syncNow(true); };
    $('widgetOpacityRange').addEventListener('input', (e) => { w.opacity = Math.round(Number(e.target.value) * 100) / 100; $('widgetOpacityVal').textContent = Math.round(w.opacity * 100) + '%'; save(); });
    $('widgetFontRange').addEventListener('input', (e) => { w.fontSize = Number(e.target.value); $('widgetFontVal').textContent = w.fontSize + 'px'; save(); });
    $('chkWidgetTitle').addEventListener('change', (e) => { w.showTitle = e.target.checked; save(); });
    $('btnAddWidget').addEventListener('click', () => openWidgetNotePicker((noteId) => toggleNoteWidget(noteId), true));
  }

  function renderEmailSettingsCard(s) {
    s.email = Object.assign({ provider: 'gmail', customUrl: '', mode: 'text', format: 'txt', defaultTo: '' }, s.email || {});
    const em = s.email, esc = global.BN_SEARCH.escapeHtml;
    const formats = ['txt', 'md', 'html', 'docx', 'xlsx', 'json', 'xml'];
    return `<div class="setting-card">` +
      `<div><div class="setting-label">✉️ ${t('emailSettingsTitle')}</div><div class="setting-desc">${t('emailSettingsDesc')}</div></div>` +
      `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('emailProviderLabel')}</div>` +
      `<select id="emailProviderSelect" class="bn-select">${EMAIL_PROVIDERS.map((p) => `<option value="${p.id}" ${em.provider === p.id ? 'selected' : ''}>${esc(t(p.labelKey))}</option>`).join('')}</select></div>` +
      (em.provider === 'custom' ? `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('emailCustomUrlLabel')}</div><input id="emailCustomUrlInput" class="bn-input mono" style="flex:1;" placeholder="${esc(t('emailCustomUrlPh'))}" value="${esc(em.customUrl || '')}" /></div>` : '') +
      `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('emailDefaultToLabel')}</div><input id="emailDefaultToInput" class="bn-input" style="max-width:260px;flex:1;" placeholder="name@example.com" value="${esc(em.defaultTo || '')}" /></div>` +
      `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('emailModeLabel')}</div><div class="segmented"><button type="button" class="${em.mode !== 'attachment' ? 'active' : ''}" data-email-mode="text">${t('emailModeText')}</button><button type="button" class="${em.mode === 'attachment' ? 'active' : ''}" data-email-mode="attachment">${t('emailModeAttachment')}</button></div></div>` +
      (em.mode === 'attachment' ? `<div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('emailFormatLabel')}</div><select id="emailFormatSelect" class="bn-select">${formats.map((f) => `<option value="${f}" ${(em.format || 'txt') === f ? 'selected' : ''}>.${f}</option>`).join('')}</select></div>` : '') +
      `</div>`;
  }

  function renderSettingsGeneral(body) {
    const s = global.BN_STORAGE.getState().settings;
    const isDesk = !!global.BN_BRIDGE.isDesktop;
    const typeVol = Math.min(1, Math.max(0.05, Number(s.typeSoundVolume) || 0.6));
    body.innerHTML = `<div class="setting-card"><div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('themeLabel')}</div><div class="segmented">${['system', 'light', 'dark', 'oled'].map((th) => `<button type="button" class="${s.theme === th ? 'active' : ''}" data-theme-pick="${th}">${t('theme' + th[0].toUpperCase() + th.slice(1))}</button>`).join('')}</div></div><div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('languageLabel')}</div><div class="segmented"><button type="button" class="${s.language === 'en' ? 'active' : ''}" data-lang-pick="en">English (EN)</button><button type="button" class="${s.language === 'tr' ? 'active' : ''}" data-lang-pick="tr">Türkçe (TR)</button></div></div><div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('animLabel')}</div><div class="segmented">${['full', 'subtle', 'off'].map((a) => `<button type="button" class="${s.animationIntensity === a ? 'active' : ''}" data-anim-pick="${a}">${t('anim' + a[0].toUpperCase() + a.slice(1))}</button>`).join('')}</div></div></div>` +
      (isDesk ? `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('alwaysOnTopLabel')}</div><div class="setting-desc">${t('alwaysOnTopDesc')}</div></div><label class="toggle"><input id="chkAlwaysTop" type="checkbox" ${s.alwaysOnTop ? 'checked' : ''} /><span class="toggle-track"></span></label></div></div>` : '') +
      `<div class="setting-card" id="typeSettingsCard"><div class="setting-row"><div><div class="setting-label">${t('twLabel')}</div><div class="setting-desc">${t('twDesc')}</div></div><label class="toggle"><input id="chkTypewriter" type="checkbox" ${s.typewriter === true ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">${t('lampLabel')}</div><div class="setting-desc">${t('lampDesc')}</div></div>${lampPalette(s.lampColor || 'warm', false)}</div>` +
      `<div class="setting-row setting-row-stack-mobile"><div><div class="setting-label">${t('typeSoundLabel')}</div><div class="setting-desc">${t('typeSoundDesc')}</div></div><div class="type-sound-row"><select id="selTypeSound" class="bn-select" aria-label="${t('typeSoundLabel')}">${typeSoundOptions(s.typeSound || 'auto', false)}</select><button type="button" class="bn-btn sm" id="btnTypeSoundTest">${t('typeSoundTest')}</button></div></div>` +
      `<div class="setting-row slider-row"><div class="setting-label">${t('typeSoundVolume')} (<span id="typeSoundVolVal">${Math.round(typeVol * 100)}%</span>)</div><input id="typeSoundVolRange" type="range" min="0.05" max="1" step="0.05" value="${typeVol}" /></div>` +
      `<div class="setting-desc">${t('typeCredits')}</div></div>` +
      renderEmailSettingsCard(s) +
      renderShortcutSettingsCard() +
      renderAiSearchSettingsCard() +
      renderWidgetSettingsCard();
    bindWidgetSettingsCard(body, () => renderSettingsGeneral(body));
    bindShortcutSettingsCard(body, () => { const y = body.scrollTop; renderSettingsGeneral(body); body.scrollTop = y; });
    bindAiSearchSettingsCard();
    body.querySelectorAll('[data-theme-pick]').forEach((b) => b.addEventListener('click', () => { s.theme = b.getAttribute('data-theme-pick'); s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyTheme(); applyCanvasStyle(); renderSettingsGeneral(body); }));
    body.querySelectorAll('[data-lang-pick]').forEach((b) => b.addEventListener('click', () => { applyLanguageChange(b.getAttribute('data-lang-pick')); renderInlineTagBar(); renderSettingsModal(true); }));
    body.querySelectorAll('[data-anim-pick]').forEach((b) => b.addEventListener('click', () => { s.animationIntensity = b.getAttribute('data-anim-pick'); s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); applyAllAppearance(); renderSettingsGeneral(body); }));
    const saveTypeSetting = () => { s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); };
    const testSound = () => { if (global.BN_TYPE) global.BN_TYPE.preview(global.BN_TYPE.isPack(s.typeSound) ? s.typeSound : 'tw-soft'); };
    $('chkTypewriter').addEventListener('change', (e) => { s.typewriter = !!e.target.checked; saveTypeSetting(); applyCanvasStyle(); });
    bindLampPalette($('typeSettingsCard'), (v, live) => {
      s.lampColor = v; applyCanvasStyle();
      if (live) return;
      saveTypeSetting();
      $('typeSettingsCard').querySelectorAll('[data-lamp]').forEach((b) => { const on = b.getAttribute('data-lamp') === v; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    });
    $('selTypeSound').addEventListener('change', (e) => { s.typeSound = e.target.value; saveTypeSetting(); if (global.BN_TYPE && global.BN_TYPE.isPack(s.typeSound)) testSound(); });
    $('btnTypeSoundTest').addEventListener('click', testSound);
    $('typeSoundVolRange').addEventListener('input', (e) => { s.typeSoundVolume = Number(e.target.value); $('typeSoundVolVal').textContent = Math.round(s.typeSoundVolume * 100) + '%'; });
    $('typeSoundVolRange').addEventListener('change', () => { saveTypeSetting(); testSound(); });
    if ($('chkAlwaysTop')) $('chkAlwaysTop').addEventListener('change', (e) => { s.alwaysOnTop = e.target.checked; global.BN_STORAGE.persist(); global.BN_BRIDGE.setAlwaysOnTop(s.alwaysOnTop); });
    if ($('emailProviderSelect')) $('emailProviderSelect').addEventListener('change', (e) => { s.email.provider = e.target.value; s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); renderSettingsGeneral(body); });
    if ($('emailCustomUrlInput')) $('emailCustomUrlInput').addEventListener('input', (e) => { s.email.customUrl = e.target.value.trim(); s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); });
    if ($('emailDefaultToInput')) $('emailDefaultToInput').addEventListener('input', (e) => { s.email.defaultTo = e.target.value.trim(); s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); });
    body.querySelectorAll('[data-email-mode]').forEach((b) => b.addEventListener('click', () => { s.email.mode = b.getAttribute('data-email-mode'); s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); renderSettingsGeneral(body); }));
    if ($('emailFormatSelect')) $('emailFormatSelect').addEventListener('change', (e) => { s.email.format = e.target.value; s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(); });
  }

  // Windows-wide show/hide hotkey (Alt+Space): shown in Settings > General > Keyboard Shortcuts
  function bindGlobalHotkeyRecorder(s) {
    if (!$('btnHotkeyRecorder')) return;
    const recBtn = $('btnHotkeyRecorder');
    recBtn.addEventListener('click', () => {
      recordingHotkey = true; recBtn.classList.add('recording'); recBtn.textContent = t('hotkeyRecord');
      const onKey = async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (['Control', 'Alt', 'Shift', 'Meta'].includes(ev.key)) return;
        const parts = []; if (ev.ctrlKey) parts.push('Ctrl'); if (ev.altKey) parts.push('Alt'); if (ev.shiftKey) parts.push('Shift');
        const keyName = ev.key === ' ' ? 'Space' : ev.key.length === 1 ? ev.key.toUpperCase() : ev.key;
        if (!parts.length) parts.push('Alt'); parts.push(keyName);
        const combo = parts.join('+');
        window.removeEventListener('keydown', onKey, true); recordingHotkey = false; recBtn.classList.remove('recording'); recBtn.textContent = combo;
        s.globalHotkey = combo; global.BN_STORAGE.persist();
        try { const res = await global.BN_BRIDGE.setGlobalHotkey(combo); $('hotkeyStatusMsg').textContent = res && res.desktopOnly ? t('hotkeyDesktopOnly') : res && res.registered ? t('hotkeySaved', { key: combo }) : t('hotkeyConflict', { key: combo }); }
        catch (_) { $('hotkeyStatusMsg').textContent = t('hotkeyConflict', { key: combo }); }
      };
      window.addEventListener('keydown', onKey, true);
    });
  }

  async function renderSettingsDesktop(body) {
    const s = global.BN_STORAGE.getState().settings;
    let regExts = [];
    try { const st = await global.BN_BRIDGE.getDefaultEditorStatus(); regExts = (st && st.registered) || []; } catch (_) {}

    body.innerHTML = `<div class="setting-card">
        <div class="setting-row"><div><div class="setting-label">${t('closeBehaviorLabel')}</div><div class="setting-desc">${t('closeBehaviorDesc')}</div></div><div class="segmented"><button type="button" class="${(s.closeBehavior || 'tray') === 'tray' ? 'active' : ''}" data-close-beh="tray">${t('closeToTray')}</button><button type="button" class="${s.closeBehavior === 'exit' ? 'active' : ''}" data-close-beh="exit">${t('closeExitApp')}</button></div></div>
        <div class="setting-row"><div><div class="setting-label">${t('minBehaviorLabel')}</div><div class="setting-desc">${t('minBehaviorDesc')}</div></div><div class="segmented"><button type="button" class="${(s.minimizeBehavior || 'taskbar') === 'taskbar' ? 'active' : ''}" data-min-beh="taskbar">${t('minToTaskbar')}</button><button type="button" class="${s.minimizeBehavior === 'tray' ? 'active' : ''}" data-min-beh="tray">${t('minToTray')}</button></div></div>
        <div class="setting-row"><div><div class="setting-label">${t('startupLaunchLabel')}</div><div class="setting-desc">${t('startupLaunchDesc')}</div></div><label class="toggle"><input id="chkStartupLaunch" type="checkbox" ${s.launchOnStartup ? 'checked' : ''} /><span class="toggle-track"></span></label></div>
        <div class="setting-row"><div><div class="setting-label">${t('startupModeLabel')}</div></div><div class="segmented"><button type="button" class="${(s.startupMode || 'normal') === 'normal' ? 'active' : ''}" data-start-mode="normal">${t('startupNormal')}</button><button type="button" class="${s.startupMode === 'minimized' ? 'active' : ''}" data-start-mode="minimized">${t('startupMinimized')}</button><button type="button" class="${s.startupMode === 'tray' ? 'active' : ''}" data-start-mode="tray">${t('startupTray')}</button></div></div>
        <div class="setting-row"><div><div class="setting-label">${t('newNoteTagLabel')}</div><div class="setting-desc">${t('newNoteTagDesc')}</div></div><div class="segmented"><button type="button" class="${s.desktopNewNoteTag !== 'sync' ? 'active' : ''}" data-new-note-tag="local">${t('newNoteTagLocal')}</button><button type="button" class="${s.desktopNewNoteTag === 'sync' ? 'active' : ''}" data-new-note-tag="sync">${t('newNoteTagSync')}</button></div></div>
      </div>
      <div class="setting-card"><div><div class="setting-label">${t('defaultEditorTitle')}</div><div class="setting-desc">${t('defaultEditorDesc')}</div></div>
        <div class="ext-grid">${DEFAULT_EDITOR_EXTS.map((ext) => `<label class="ext-pill"><input type="checkbox" data-def-ext="${ext}" ${regExts.includes(ext) ? 'checked' : ''} /><span>${ext}</span></label>`).join('')}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="bn-btn primary sm" id="btnRegDefEditor">${t('defaultEditorApply')}</button>
          <button type="button" class="bn-btn danger sm" id="btnUnregDefEditor">${t('defaultEditorRemove')}</button>
          <button type="button" class="bn-btn sm" id="btnOpenWinDefApps">${t('defaultEditorOpenWin')}</button>
        </div>
        <div id="defEditorStatus" class="setting-desc"></div>
      </div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('localFilePersistLabel')}</div><div class="setting-desc">${t('localFilePersistDesc')}</div></div><div class="segmented"><button type="button" class="${s.localFilePersistence !== 'session' ? 'active' : ''}" data-persist-mode="persist">${t('persistModeKeep')}</button><button type="button" class="${s.localFilePersistence === 'session' ? 'active' : ''}" data-persist-mode="session">${t('persistModeSession')}</button></div></div></div>`;

    const syncDesktopBeh = () => { global.BN_STORAGE.persist(true); applyDesktopPreferences(); renderSettingsDesktop(body); };
    body.querySelectorAll('[data-close-beh]').forEach((b) => b.addEventListener('click', () => { s.closeBehavior = b.getAttribute('data-close-beh'); syncDesktopBeh(); }));
    body.querySelectorAll('[data-min-beh]').forEach((b) => b.addEventListener('click', () => { s.minimizeBehavior = b.getAttribute('data-min-beh'); syncDesktopBeh(); }));
    $('chkStartupLaunch').addEventListener('change', (e) => { s.launchOnStartup = e.target.checked; syncDesktopBeh(); });
    body.querySelectorAll('[data-start-mode]').forEach((b) => b.addEventListener('click', () => { s.startupMode = b.getAttribute('data-start-mode'); syncDesktopBeh(); }));
    body.querySelectorAll('[data-new-note-tag]').forEach((b) => b.addEventListener('click', () => { s.desktopNewNoteTag = b.getAttribute('data-new-note-tag'); global.BN_STORAGE.persist(); renderSettingsDesktop(body); }));

    const selectedExts = () => Array.from(body.querySelectorAll('[data-def-ext]:checked')).map((el) => el.getAttribute('data-def-ext'));
    $('btnRegDefEditor').addEventListener('click', async () => {
      try { await global.BN_BRIDGE.registerDefaultEditor(selectedExts()); $('defEditorStatus').textContent = t('defaultEditorSaved'); }
      catch (err) { $('defEditorStatus').textContent = err.message || String(err); }
    });
    $('btnUnregDefEditor').addEventListener('click', async () => {
      try { await global.BN_BRIDGE.unregisterDefaultEditor(DEFAULT_EDITOR_EXTS); body.querySelectorAll('[data-def-ext]').forEach((c) => { c.checked = false; }); $('defEditorStatus').textContent = t('defaultEditorSaved'); }
      catch (err) { $('defEditorStatus').textContent = err.message || String(err); }
    });
    $('btnOpenWinDefApps').addEventListener('click', () => global.BN_BRIDGE.openDefaultAppsSettings().catch(() => {}));
    body.querySelectorAll('[data-persist-mode]').forEach((b) => b.addEventListener('click', () => {
      s.localFilePersistence = b.getAttribute('data-persist-mode'); global.BN_STORAGE.persist(); renderSettingsDesktop(body);
    }));
  }

  function getLiveRedirectUri() {
    if (global.BN_BRIDGE.isDesktop || global.BN_BRIDGE.isAndroid) return 'http://127.0.0.1:51823/callback';
    if (global.BN_GOOGLE_SYNC && typeof global.BN_GOOGLE_SYNC.getCanonicalWebRedirectUri === 'function') {
      const webUri = global.BN_GOOGLE_SYNC.getCanonicalWebRedirectUri();
      if (webUri) return webUri;
    }
    return 'https://egegurkan.github.io/ByteNotes/';
  }

  function renderSettingsSync(body) {
    const state = global.BN_STORAGE.getState(), s = state.settings, isSync = state.mode === 'sync', connected = !!state.google.accessToken;
    const lp = state.localProfile || { name: '', email: '' };
    const liveUri = getLiveRedirectUri();
    const webOrigin = (isPureWebMode && window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
    const g = state.google;
    const bi = global.BN_GOOGLE_SYNC.getBuiltinClientId ? global.BN_GOOGLE_SYNC.getBuiltinClientId() : '';
    const displayName = g.name || lp.name || 'Google Account';
    const initials = displayName.slice(0, 2).toUpperCase();
    const safePicture = (typeof g.picture === 'string' && g.picture.startsWith('https://')) ? g.picture : '';
    const avatarHtml = safePicture
      ? `<img class="profile-avatar" src="${global.BN_SEARCH.escapeHtml(safePicture)}" alt="" referrerpolicy="no-referrer" />`
      : `<div class="profile-avatar">${global.BN_SEARCH.escapeHtml(initials)}</div>`;

    const profileBlock = connected
      ? `<div class="profile-card">
          <div class="profile-card-left">${avatarHtml}<div><div class="profile-name">${global.BN_SEARCH.escapeHtml(displayName)}</div>${g.email ? `<div class="profile-email">${global.BN_SEARCH.escapeHtml(g.email)}</div>` : ''}</div></div>
          <div class="profile-actions">
            ${g.spreadsheetId ? `<a class="bn-btn sm" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(g.spreadsheetId)}" data-wide="1" target="_blank" rel="noopener">${t('accountOpenSheetBtn')}</a>` : ''}
            <button type="button" class="bn-btn sm" id="btnGoogleSwitch">${t('accountSwitchBtn')}</button>
            <button type="button" class="bn-btn danger sm" id="btnGoogleSignOut">${t('googleSignOut')}</button>
          </div>
        </div>`
      : `<div style="display:flex;flex-direction:column;gap:8px;">
          ${bi ? `<div class="setting-row" style="justify-content:flex-start;flex-wrap:wrap;gap:8px;"><button type="button" class="bn-btn primary" id="btnGoogleBuiltin">${t('googleBuiltinBtn')}</button></div><div class="setting-desc">${t('googleBuiltinDesc')}</div><details class="bn-adv-client"${g.clientId && g.clientId !== bi ? ' open' : ''}><summary class="setting-desc" style="cursor:pointer;">${t('googleCustomClient')}</summary><div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">` : ''}
          <div class="setting-desc">${isPureWebMode ? t('obGoogleHintWeb') : t('obGoogleHintNative')}</div>
          <input id="syncClientIdInput" class="bn-input mono" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="${t('obGoogleClientId')}" value="${global.BN_SEARCH.escapeHtml(g.clientId && g.clientId !== bi ? g.clientId : '')}" />
          ${isPureWebMode ? '' : `<input id="syncClientSecretInput" class="bn-input mono" type="password" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="${t('obGoogleClientSecret')}" value="${global.BN_SEARCH.escapeHtml(g.clientSecret || '')}" />`}
          <div class="setting-row" style="justify-content:flex-start;flex-wrap:wrap;gap:8px;"><button type="button" class="bn-btn sm" id="btnSyncImportOAuthJson">${t('oauthImportJsonBtn')}</button><input id="syncOAuthJsonFileInput" type="file" accept=".json,application/json" style="display:none;" /><button type="button" class="bn-btn primary sm" id="btnGoogleSignIn">${t('accountGoogleCta')}</button></div>
          <div id="syncOAuthWarn" class="setting-desc" style="color:var(--danger);"></div>
          ${webOrigin ? `<div><div class="setting-desc" style="margin-bottom:4px;">${t('accountOriginLabel')}</div><div class="uri-copy-row"><input id="liveOriginUriInput" class="bn-input mono" readonly value="${global.BN_SEARCH.escapeHtml(webOrigin)}" /><button type="button" class="bn-btn sm" id="btnCopyOriginUri">${t('accountCopyUri')}</button></div></div>` : ''}
          <div><div class="setting-desc" style="margin-bottom:4px;">${t('accountRedirectLabel')}</div><div class="uri-copy-row"><input id="liveRedirectUriInput" class="bn-input mono" readonly value="${global.BN_SEARCH.escapeHtml(liveUri)}" /><button type="button" class="bn-btn sm" id="btnCopyRedirectUri">${t('accountCopyUri')}</button></div></div>
          ${bi ? '</div></details>' : ''}
        </div>`;

    body.innerHTML = `<div class="setting-card">
        <div class="setting-row account-head-row"><div><div class="setting-label">${isSync ? t('accountSyncActive') : t('accountLocalActive')}</div>${connected ? '' : `<div class="setting-desc">${t('googleDisconnected')}</div>`}</div><button type="button" class="bn-btn" id="btnSwitchMode">${isSync ? t('switchToLocal') : t('switchToSync')}</button></div>
        ${profileBlock}
      </div>
      ${!connected ? `<div class="setting-card"><div><div class="setting-label">${t('accountLocalProfileTitle')}</div><div class="setting-desc">${t('accountLocalProfileDesc')}</div></div><div class="setting-row"><input id="localProfName" class="bn-input" style="flex:1;" placeholder="${t('accountLocalNamePh')}" value="${global.BN_SEARCH.escapeHtml(lp.name || '')}" /><input id="localProfEmail" class="bn-input" style="flex:1;" placeholder="${t('accountLocalEmailPh')}" value="${global.BN_SEARCH.escapeHtml(lp.email || '')}" /><button type="button" class="bn-btn sm" id="btnSaveLocalProf">${t('accountLocalSaveBtn')}</button></div></div>` : ''}
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('syncAfterEditLabel')}</div><div class="setting-desc">${t('syncAfterEditDesc')}</div></div><label class="toggle"><input id="chkSyncAfterEdit" type="checkbox" ${s.syncAfterEdit ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div class="setting-label">${t('debounceLabel')}</div><input id="numDebounce" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncDebounceSec}" /></div><div class="setting-row"><div><div class="setting-label">${t('periodicSyncLabel')}</div><div class="setting-desc">${t('periodicSyncDesc')}</div></div><input id="numInterval" class="bn-input mono" type="number" min="0" max="60" style="width:82px;" value="${s.syncIntervalMin}" /></div>${global.BN_BRIDGE && global.BN_BRIDGE.isAndroid ? (() => { const curH = (s.androidBgSyncHours === undefined || s.androidBgSyncHours === null) ? 1 : Number(s.androidBgSyncHours); const opts = [0, 1, 3, 6, 9, 12, 24].map((h) => `<option value="${h}" ${curH === h ? 'selected' : ''}>${h === 0 ? t('androidBgSyncOff') : t('androidBgSyncHours', { n: h })}</option>`).join(''); return `<div class="setting-row"><div><div class="setting-label">${t('androidBgSyncLabel')}</div><div class="setting-desc">${t('androidBgSyncDesc')}</div></div><select id="selAndroidBgSyncHours" class="bn-select" style="width:auto;min-width:130px;">${opts}</select></div>`; })() : ''}${(() => { const cur = Number(s.scrollMemoryMin) || 5; const opts = [1, 5, 10, 15].map((m) => `<option value="${m}" ${cur === m ? 'selected' : ''}>${t('scrollMemoryMin', { n: m })}</option>`).join(''); return `<div class="setting-row"><div><div class="setting-label">${t('scrollMemoryLabel')}</div><div class="setting-desc">${t('scrollMemoryDesc')}</div></div><select id="selScrollMemoryMin" class="bn-select" style="width:auto;min-width:130px;">${opts}</select></div>`; })()}<div class="setting-row"><div><div class="setting-label">${t('popupDurationLabel')}</div><div class="setting-desc">${t('popupDurationDesc')}</div></div><input id="numPopupSec" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncErrorPopupSec}" /></div><div class="setting-row" style="justify-content:flex-end;"><button type="button" class="bn-btn primary sm" id="btnManualSyncNow">${t('tooltipSync')}</button></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">🔗 ${t('joinTitle')}</div><div class="setting-desc">${t('joinSettingsDesc')}</div></div><button type="button" class="bn-btn sm" id="btnJoinSharedSettings">${t('joinShortBtn')}</button></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">🧩 ${t('pluginsTitle')}</div><div class="setting-desc">${t('pluginsSettingsDesc')}</div></div><button type="button" class="bn-btn sm" id="btnOpenPluginsFromSettings">${t('pluginsOpenBtn')}</button></div></div>`;

    $('btnSwitchMode').addEventListener('click', () => {
      if (isSync) {
        openConfirmDialog({
          title: t('switchLocalTitle'), body: t('switchLocalBody'),
          buttons: [
            { label: t('cancel') },
            { label: t('switchLocalNoSave'), variant: 'danger', onClick: () => { state.mode = 'local'; state.google.joinPending = true; state.notes = state.notes.filter((n) => n.isLocalOnly || n.localFilePath); if (!state.notes.length) global.BN_STORAGE.createNote({ title: '', content: '', select: true }); global.BN_BRIDGE.clearSyncTempCache(); global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSidebar(); loadActiveNoteIntoEditor(true); renderSettingsSync(body); } },
            { label: t('switchLocalSave'), variant: 'primary', onClick: () => { state.mode = 'local'; state.google.joinPending = true; global.BN_BRIDGE.clearSyncTempCache(); global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSidebar(); renderInlineTagBar(); renderSettingsSync(body); } }
          ]
        });
      } else {
        if (!state.google.accessToken) { closeModal('settingsModal'); openOnboardingModal('google_sync'); }
        else { bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); restartPeriodicSync(); runFullSync(true); }
      }
    });
    if ($('btnSyncImportOAuthJson')) $('btnSyncImportOAuthJson').addEventListener('click', () => { $('syncOAuthJsonFileInput').value = ''; $('syncOAuthJsonFileInput').click(); });
    if ($('syncOAuthJsonFileInput')) $('syncOAuthJsonFileInput').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) importOAuthJsonFile(f, { clientIdInputId: 'syncClientIdInput', secretInputId: 'syncClientSecretInput', errElId: 'syncOAuthWarn' });
    });
    if ($('btnGoogleSignIn')) $('btnGoogleSignIn').addEventListener('click', async () => { try { const secEl = $('syncClientSecretInput'); await global.BN_GOOGLE_SYNC.signIn($('syncClientIdInput').value, '', secEl ? secEl.value : ''); bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); restartPeriodicSync(); runFullSync(true); } catch (err) { if ($('syncOAuthWarn')) { $('syncOAuthWarn').style.color = 'var(--danger)'; $('syncOAuthWarn').textContent = err.message || String(err); } showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleBuiltin')) $('btnGoogleBuiltin').addEventListener('click', async () => { try { await global.BN_GOOGLE_SYNC.signInBuiltin(); bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); restartPeriodicSync(); runFullSync(true); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleSwitch')) $('btnGoogleSwitch').addEventListener('click', async () => { try { await global.BN_GOOGLE_SYNC.signIn(g.clientId, '', g.clientSecret, 'select_account consent'); bgSyncAuthPaused = false; bgSyncBackoffMs = 0; state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); restartPeriodicSync(); runFullSync(true); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleSignOut')) $('btnGoogleSignOut').addEventListener('click', () => {
      if (editSyncTimer) { clearTimeout(editSyncTimer); editSyncTimer = null; }
      if (periodicSyncTimer) { clearTimeout(periodicSyncTimer); periodicSyncTimer = null; }
      bgSyncAuthPaused = false; bgSyncBackoffMs = 0;
      global.BN_GOOGLE_SYNC.signOut();
      syncAndroidBackgroundConfig();
      updateSyncStatusUI();
      updateWebCookieBanner();
      renderSidebar();
      renderSettingsSync(body);
    });
    if ($('btnCopyOriginUri')) $('btnCopyOriginUri').addEventListener('click', async () => { try { await navigator.clipboard.writeText(webOrigin); showMiniPopup(t('appName'), t('copiedToast'), 'info'); } catch (_) {} });
    if ($('btnCopyRedirectUri')) $('btnCopyRedirectUri').addEventListener('click', async () => { try { await navigator.clipboard.writeText(liveUri); showMiniPopup(t('appName'), t('copiedToast'), 'info'); } catch (_) {} });
    if ($('btnSaveLocalProf')) $('btnSaveLocalProf').addEventListener('click', () => { state.localProfile = { name: $('localProfName').value.trim(), email: $('localProfEmail').value.trim() }; global.BN_STORAGE.persist(true); showMiniPopup(t('appName'), t('accountLocalSavedToast'), 'info'); });
    const touchSyncSetting = (immediate) => { s.updatedAt = global.BN_STORAGE.laterThan(s.updatedAt); global.BN_STORAGE.notifyCloudDirty(); global.BN_STORAGE.persist(!!immediate); };
    $('chkSyncAfterEdit').addEventListener('change', (e) => { s.syncAfterEdit = e.target.checked; touchSyncSetting(false); });
    $('numDebounce').addEventListener('change', (e) => { s.syncDebounceSec = Math.max(1, Number(e.target.value) || 5); touchSyncSetting(false); });
    $('numInterval').addEventListener('change', (e) => { s.syncIntervalMin = Math.max(0, Number(e.target.value) || 0); touchSyncSetting(false); restartPeriodicSync(); });
    if ($('selAndroidBgSyncHours')) $('selAndroidBgSyncHours').addEventListener('change', (e) => { const v = Number(e.target.value); s.androidBgSyncHours = [0, 1, 3, 6, 9, 12, 24].includes(v) ? v : 1; touchSyncSetting(true); syncAndroidBackgroundConfig(); });
    if ($('selScrollMemoryMin')) $('selScrollMemoryMin').addEventListener('change', (e) => { s.scrollMemoryMin = Number(e.target.value) || 5; touchSyncSetting(false); });
    $('numPopupSec').addEventListener('change', (e) => { s.syncErrorPopupSec = Math.max(1, Number(e.target.value) || 5); touchSyncSetting(false); });
    $('btnManualSyncNow').addEventListener('click', () => runFullSync(true));
    $('btnOpenPluginsFromSettings').addEventListener('click', () => { closeModal('settingsModal'); openPluginsModal(); });
    $('btnJoinSharedSettings').addEventListener('click', () => { closeModal('settingsModal'); openJoinSharedModal(readPendingJoin()); });
  }

  function renderSettingsData(body) {
    const trash = global.BN_STORAGE.getTrashNotes(), calTrash = global.BN_STORAGE.getTrashCalendarItems();
    const trashCount = trash.length + calTrash.length;
    const verCount = global.BN_STORAGE.countPreviousVersions();
    body.innerHTML = `<div class="setting-card"><div class="setting-label">${t('exportTitle')}</div><div class="settings-btn-grid"><button type="button" class="bn-btn sm" data-export="json">${t('exportJson')}</button><button type="button" class="bn-btn sm" data-export="md">${t('exportMd')}</button><button type="button" class="bn-btn sm" data-export="csv">${t('exportCsv')}</button><button type="button" class="bn-btn sm" id="btnDataImport">${t('importNowBtn')}</button></div></div>
      <div class="setting-card"><div class="setting-row setting-row-stack-mobile"><div class="setting-label">${t('trashTitle')} (${trashCount})</div><div style="display:flex;gap:6px;flex-wrap:wrap;">${trashCount ? `<button type="button" class="bn-btn danger sm" id="btnEmptyTrash">${t('emptyTrash')}</button>` : ''}<button type="button" class="bn-btn danger sm" id="btnClearVersions"${verCount ? '' : ' disabled style="opacity:0.5;cursor:default;"'}>${t('clearVersionsBtn')}${verCount ? ` (${verCount})` : ''}</button></div></div>${trashCount === 0 ? `<div class="setting-desc">${t('trashEmpty')}</div>` : trash.map((tn) => `<div class="setting-row trash-item-row"><span class="trash-item-title">${global.BN_SEARCH.escapeHtml(tn.title || t('untitled'))}</span><div class="trash-item-actions" style="display:flex;gap:6px;"><button type="button" class="bn-btn sm" data-restore-trash="${global.BN_SEARCH.escapeHtml(tn.id)}">${t('restoreNote')}</button><button type="button" class="bn-btn danger sm" data-del-trash="${global.BN_SEARCH.escapeHtml(tn.id)}">${t('deleteForever')}</button></div></div>`).join('')}${calTrash.map((c) => `<div class="setting-row trash-item-row"><span class="trash-item-title" title="${global.BN_SEARCH.escapeHtml(t('calTrashItem'))}">📅 ${global.BN_SEARCH.escapeHtml(c.item.title || t('untitled'))} · ${global.BN_SEARCH.escapeHtml(new Intl.DateTimeFormat(global.BN_I18N.getLanguage() === 'tr' ? 'tr-TR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(c.item.next)))}</span><div class="trash-item-actions" style="display:flex;gap:6px;"><button type="button" class="bn-btn sm" data-restore-cal="${global.BN_SEARCH.escapeHtml(c.id)}">${t('restoreNote')}</button><button type="button" class="bn-btn danger sm" data-del-cal="${global.BN_SEARCH.escapeHtml(c.id)}">${t('deleteForever')}</button></div></div>`).join('')}</div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('resetAppTitle')}</div><div class="setting-desc">${t('resetAppDesc')}</div></div><button type="button" class="bn-btn danger sm" id="btnResetAllData">${t('resetAppBtn')}</button></div></div>`;
    body.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => { const exp = global.BN_STORAGE.exportAll(b.getAttribute('data-export')); downloadFile(exp.filename, exp.content, exp.mime); }));
    $('btnDataImport').addEventListener('click', () => { pendingImportService = ''; const inp = $('importFileInput'); inp.value = ''; inp.accept = '.json,.md,.txt,.html,.htm,.mht,.rtf,.csv,.jex,.enex'; inp.click(); });
    body.querySelectorAll('[data-restore-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.restoreNote(b.getAttribute('data-restore-trash')); renderSidebar(); renderRemindersBar(); refreshCalendarView(); renderSettingsData(body); scheduleEditSync(); }));
    body.querySelectorAll('[data-del-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.deleteNoteForever(b.getAttribute('data-del-trash')); renderSettingsData(body); scheduleEditSync(); }));
    const calTrashChanged = () => { renderSidebar(); renderRemindersBar(); renderSettingsData(body); scheduleEditSync(); syncAndroidReminders(); if (global.BN_CALENDAR && global.BN_CALENDAR.isVisible()) global.BN_CALENDAR.render(); };
    body.querySelectorAll('[data-restore-cal]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.restoreCalendarItem(b.getAttribute('data-restore-cal')); calTrashChanged(); }));
    body.querySelectorAll('[data-del-cal]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.purgeCalendarTrash(b.getAttribute('data-del-cal')); calTrashChanged(); }));
    if ($('btnEmptyTrash')) $('btnEmptyTrash').addEventListener('click', () => { global.BN_STORAGE.emptyTrash(); renderSettingsData(body); scheduleEditSync(); });
    if ($('btnClearVersions') && verCount > 0) {
      $('btnClearVersions').addEventListener('click', () => {
        openConfirmDialog({
          title: t('clearVersionsConfirmTitle'),
          body: t('clearVersionsConfirmBody', { n: verCount }),
          buttons: [
            { label: t('cancel') },
            {
              label: t('clearVersionsBtn'), variant: 'danger', onClick: () => {
                const res = global.BN_STORAGE.clearAllPreviousVersions();
                renderSettingsData(body);
                scheduleEditSync();
                showMiniPopup(t('appName'), t('clearVersionsDone', { n: res.cleared }), 'info');
              }
            }
          ]
        });
      });
    }
    if ($('btnResetAllData')) {
      $('btnResetAllData').addEventListener('click', () => {
        openConfirmDialog({
          title: t('resetAppConfirmTitle'),
          body: t('resetAppConfirmBody'),
          buttons: [
            { label: t('cancel') },
            {
              label: t('resetAppBtn'), variant: 'danger', onClick: async () => {
                await global.BN_BRIDGE.resetAllData();
                window.location.reload();
              }
            }
          ]
        });
      });
    }
  }

  function downloadFile(filename, content, mime) {
    const cleanMime = String(mime || 'text/plain').split(';')[0].trim() || 'text/plain';
    const androidApi = global.BN_BRIDGE && global.BN_BRIDGE.isAndroid && global.ByteNotesAndroid;
    if (androidApi) {
      let saved = false;
      try {
        if (typeof content === 'string' && typeof androidApi.saveDownloadFile === 'function') {
          saved = !!androidApi.saveDownloadFile(filename, content, cleanMime);
        } else if (typeof androidApi.saveDownloadFileBase64 === 'function') {
          const E = global.BN_ENCODING;
          let b64 = '';
          if (typeof content === 'string' && E && typeof E.encode === 'function' && typeof E.toBase64 === 'function') {
            b64 = E.toBase64(E.encode(content, 'utf-8'));
          } else if (content instanceof Uint8Array && E && typeof E.toBase64 === 'function') {
            b64 = E.toBase64(content);
          } else if (content instanceof ArrayBuffer && E && typeof E.toBase64 === 'function') {
            b64 = E.toBase64(new Uint8Array(content));
          }
          if (b64) saved = !!androidApi.saveDownloadFileBase64(filename, b64, cleanMime);
        }
      } catch (_) { saved = false; }
      if (saved) {
        showMiniPopup(t('appName'), t('fileSavedToast') + ` (${filename})`, 'info');
        return;
      }
    }
    if (global.BN_BRIDGE && global.BN_BRIDGE.isDesktop && typeof content === 'string' && typeof global.BN_BRIDGE.saveFileDialog === 'function') {
      global.BN_BRIDGE.saveFileDialog(filename, content).catch(() => {});
      return;
    }
    const url = URL.createObjectURL(new Blob([content], { type: mime || 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function openPluginsModal() { renderPluginsModal(); openModal('pluginsModal'); }

  function renderPluginsModal() {
    const state = global.BN_STORAGE.getState(), lang = state.settings.language, host = $('pluginsModal');
    const cards = global.BN_PLUGINS.PROVIDERS.map((p) => {
      const cfg = state.plugins[p.id] || {}, connected = !!(cfg.enabled && (cfg.token || cfg.folderPath));
      const pName = (lang === 'tr' ? p.nameTr : p.nameEn) || p.name;
      return `<div class="plugin-card" data-plugin="${p.id}"><div class="plugin-head"><div class="plugin-name"><span class="origin-badge">${p.badge}</span><span>${pName}</span></div><span class="plugin-status ${connected ? 'connected' : ''}">${connected ? t('pluginConnected') : t('pluginIdle')}</span></div><div class="setting-desc">${lang === 'tr' ? p.descTr : p.descEn}</div>${p.fields.includes('endpoint') ? `<input class="bn-input mono" data-pfield="endpoint" placeholder="${t('pluginEndpointLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.endpoint || '')}" />` : ''}${p.fields.includes('token') ? `<input class="bn-input mono" type="password" data-pfield="token" placeholder="${t('pluginTokenLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.token || '')}" />` : ''}${p.fields.includes('folderPath') ? `<div style="display:flex;gap:6px;"><input class="bn-input mono" style="flex:1;" data-pfield="folderPath" placeholder="${t('pluginFolderLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.folderPath || '')}" /><button type="button" class="bn-btn sm" data-paction="pickFolder">${t('pluginPickFolder')}</button></div>` : ''}<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">${p.id === 'google_keep' ? `<button type="button" class="bn-btn primary sm" data-paction="googleSignIn">🔑 ${t('keepGoogleSignInBtn')}</button>` : ''}<button type="button" class="bn-btn sm" data-paction="save">${t('pluginSaveConfig')}</button><button type="button" class="bn-btn primary sm" data-paction="sync">${t('pluginSyncNow')}</button><button type="button" class="bn-btn sm" data-paction="import">${t('pluginImportFiles')}</button></div></div>`;
    }).join('');
    host.innerHTML = `<div class="modal-dialog wide"><div class="modal-header"><div><h2 class="modal-title">🧩 ${t('pluginsTitle')}</h2><p class="modal-subtitle">${t('pluginsSubtitle')}</p></div><button type="button" class="icon-btn" id="btnClosePlugins">✕</button></div><div class="modal-body"><div class="setting-desc" style="padding:8px 12px;border-radius:8px;background:var(--accent-soft);color:var(--modal-text);">${t('pluginRuleNote')}</div><div class="plugin-grid">${cards}</div></div></div>`;
    $('btnClosePlugins').addEventListener('click', () => closeModal('pluginsModal'));
    host.querySelectorAll('.plugin-card').forEach((card) => {
      const pid = card.getAttribute('data-plugin'), cfg = state.plugins[pid], meta = global.BN_PLUGINS.getProviderMeta(pid);
      const readFields = () => { card.querySelectorAll('[data-pfield]').forEach((inp) => { cfg[inp.getAttribute('data-pfield')] = inp.value.trim(); }); cfg.enabled = !!(cfg.token || cfg.folderPath); global.BN_STORAGE.persist(); };
      const pickBtn = card.querySelector('[data-paction="pickFolder"]');
      if (pickBtn) pickBtn.addEventListener('click', async () => { try { await global.BN_PLUGINS.pickProviderFolder(pid); renderPluginsModal(); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
      card.querySelector('[data-paction="save"]').addEventListener('click', () => { readFields(); renderPluginsModal(); });
      const gBtn = card.querySelector('[data-paction="googleSignIn"]');
      if (gBtn) gBtn.addEventListener('click', () => { closeModal('pluginsModal'); openSettingsModal('sync'); });
      card.querySelector('[data-paction="sync"]').addEventListener('click', async () => { readFields(); try { const count = await global.BN_PLUGINS.syncProvider(pid); renderSidebar(); renderPluginsModal(); showMiniPopup(meta.name, t('pluginSyncedToast', { name: meta.name, count }), 'info'); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
      card.querySelector('[data-paction="import"]').addEventListener('click', () => { pendingImportService = pid; $('importFileInput').accept = meta.accept || '*'; $('importFileInput').click(); });
    });
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
