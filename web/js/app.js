/* ==========================================================================
   Byte Notes v2.1 — Main Application Controller
   ========================================================================== */
(function (global) {
  'use strict';

  const FONT_PRESETS = [
    { label: 'Aptos', value: "'Aptos', 'Inter', 'Segoe UI', sans-serif" },
    { label: 'Caveat (El Yazısı)', value: "'Caveat', 'Segoe Script', cursive" },
    { label: 'Inter', value: "'Inter', 'Segoe UI', sans-serif" },
    { label: 'Plus Jakarta Sans', value: "'Plus Jakarta Sans', 'Segoe UI', sans-serif" },
    { label: 'JetBrains Mono', value: "'JetBrains Mono', 'Consolas', monospace" },
    { label: 'Newsreader (Serif)', value: "'Newsreader', 'Georgia', serif" },
    { label: 'System Sans', value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }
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
    { tag: 'Evernote', provider: 'evernote' }
  ];
  const COLOR_PRESETS = ['auto', '#1b1f24', '#2a241d', '#e8edf4', '#63b3ff', '#4ade80', '#f59e0b', '#f472b6'];
  // Row 1: text formats, Row 2: scripts (rendered as a 4-column grid)
  const DEFAULT_EDITOR_EXTS = ['.txt', '.json', '.xml', '.md', '.bat', '.cmd', '.ps1', '.reg'];
  const WEB_COOKIE_DISMISSED_KEY = 'bytenotes_web_cookie_dismissed';

  let searchQuery = '', editSyncTimer = null, localFileSaveTimer = null, periodicSyncTimer = null, popupTimer = null;
  let settingsTab = 'appearance', styleScope = 'global', pendingImportService = '', isSyncing = false, recordingHotkey = false;
  let dragPayload = null; // { kind: 'note'|'group', id: string }
  let webBannerDismissed = (function () { try { return localStorage.getItem(WEB_COOKIE_DISMISSED_KEY) === '1'; } catch (_) { return false; } })();
  const isPureWebMode = !global.BN_BRIDGE.isDesktop && !global.BN_BRIDGE.isAndroid;

  const $ = (id) => document.getElementById(id);
  const t = (key, vars) => global.BN_I18N.t(key, vars);

  async function bootstrap() {
    await global.BN_STORAGE.init();
    const state = global.BN_STORAGE.getState();

    global.BN_I18N.setLanguage(state.settings.language || 'en');
    global.BN_EDITOR.init({
      onChange: handleContentEdit,
      onMediaAdded: handlePhotosAdded,
      onMediaUpdated: handleMediaUpdated,
      onOpenReminder: openReminderModal,
      onFilesDropped: (cap) => handleExternalDrop(cap, 'editor')
    });

    bindCoreEvents();
    bindHostEvents();
    initDesktopResizeGrips();
    initSidebarResizer();
    applySidebarWidth(state.sidebarWidth || 248);
    applyAllAppearance();
    applyDesktopPreferences();
    await verifyPersistedLocalFilesOnStartup();
    renderSidebar();
    loadActiveNoteIntoEditor(false);
    restartPeriodicSync();
    updateSyncStatusUI();
    setInterval(() => updateSyncStatusUI(), 30000);
    startReminderScheduler();

    if ($('btnPopout') && isPureWebMode) $('btnPopout').style.display = 'inline-flex';
    if (!state.onboarded) openOnboardingModal('choose');
    global.BN_BRIDGE.notifyWebReady();
    if (global.BN_WIDGETS) {
      global.BN_WIDGETS.init({
        t,
        resolveTheme,
        openNote: (id) => { if (global.BN_STORAGE.getNoteById(id)) handleSelectNote(id); },
        openPicker: openWidgetNotePicker,
        editNote: applyWidgetEdit
      });
    }
    if (state.mode === 'sync' && state.google && state.google.accessToken) {
      runFullSync(false);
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

    $('btnNavBack').addEventListener('click', () => { if (global.BN_STORAGE.goBack()) { renderSidebar(); loadActiveNoteIntoEditor(true); } });
    $('btnNavForward').addEventListener('click', () => { if (global.BN_STORAGE.goForward()) { renderSidebar(); loadActiveNoteIntoEditor(true); } });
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
    $('zenRevealBtn').addEventListener('click', toggleSidebar);
    $('btnToggleSidebar').addEventListener('click', toggleSidebar);
    if ($('btnSidebarCloseMobile')) $('btnSidebarCloseMobile').addEventListener('click', toggleSidebar);
    if ($('mobileSidebarScrim')) $('mobileSidebarScrim').addEventListener('click', () => {
      if (!global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
    });
    if ($('btnMobileActionsToggle')) {
      $('btnMobileActionsToggle').addEventListener('click', (ev) => {
        ev.stopPropagation();
        const tb = $('canvasTopbar');
        const open = tb.classList.toggle('mobile-actions-open');
        $('btnMobileActionsToggle').textContent = open ? '✕' : '⋯';
      });
    }
    initTopbarCompaction();

    // Canvas Topbar Note Actions
    $('btnNoteFolder').addEventListener('click', openGroupPickerDialog);
    $('btnNotePin').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      global.BN_STORAGE.updateNote(n.id, { pinned: !n.pinned });
      renderSidebar(); updateCanvasChips(); scheduleEditSync();
    });
    $('btnNoteStyle').addEventListener('click', () => { styleScope = 'note'; openSettingsModal('appearance'); });
    $('btnInsertPhoto').addEventListener('click', () => $('photoFileInput').click());
    if ($('btnAttachFile')) $('btnAttachFile').addEventListener('click', () => $('attachmentFileInput').click());
    $('btnNoteArchive').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      const updated = global.BN_STORAGE.toggleArchiveNote(n.id);
      renderSidebar(); loadActiveNoteIntoEditor(true);
      showMiniPopup(t('appName'), updated && updated.archived ? t('noteArchived') : t('noteUnarchived'), 'info');
      scheduleEditSync();
    });
    $('btnNoteIo').addEventListener('click', (ev) => { ev.stopPropagation(); toggleNoteIoMenu(); });
    $('btnNoteDelete').addEventListener('click', () => {
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      global.BN_STORAGE.moveNoteToTrash(n.id);
      renderSidebar(); loadActiveNoteIntoEditor(true);
      showMiniPopup(t('appName'), t('noteMovedTrash'), 'info');
      scheduleEditSync();
    });

    $('noteTitleInput').addEventListener('input', (e) => {
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      global.BN_STORAGE.updateNote(n.id, { title: e.target.value });
      renderSidebar(); updateCanvasChips(); scheduleEditSync();
    });

    // Search
    const searchInput = $('sidebarSearchInput'), clearBtn = $('btnSearchClear');
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      clearBtn.classList.toggle('visible', !!searchQuery.trim());
      renderSidebar(); global.BN_EDITOR.setSearchHighlight(searchQuery);
    });
    clearBtn.addEventListener('click', () => {
      searchInput.value = ''; searchQuery = ''; clearBtn.classList.remove('visible');
      renderSidebar(); global.BN_EDITOR.setSearchHighlight('');
    });

    // Multi-file service importer
    $('importFileInput').addEventListener('change', async (e) => {
      const files = e.target.files; if (!files || !files.length) return;
      const parsed = await global.BN_PARSERS.parseFiles(files, pendingImportService);
      let count = 0;
      parsed.forEach((item) => {
        global.BN_STORAGE.createNote({ title: item.title, content: item.content, folder: item.folder || 'Imported', createdAt: item.createdAt, updatedAt: item.updatedAt, select: count === 0 });
        count++;
      });
      e.target.value = ''; renderSidebar(); loadActiveNoteIntoEditor(true);
      showMiniPopup(t('appName'), t('obImportedCount', { count }), 'info');
      const statusEl = document.getElementById('obImportStatus'); if (statusEl) statusEl.textContent = t('obImportedCount', { count });
    });

    // Single-note file import
    $('singleNoteImportInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0]; if (!file) return;
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      const text = await file.text();
      const baseTitle = file.name.replace(/\.[^.]+$/, '');
      global.BN_STORAGE.updateNote(n.id, { title: baseTitle || n.title, content: text });
      e.target.value = '';
      renderSidebar(); loadActiveNoteIntoEditor(false);
      showMiniPopup(t('appName'), t('ioImportedToast'), 'info');
      scheduleEditSync();
    });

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

    // Close context menu / note IO menu / mobile topbar actions on outside click
    document.addEventListener('click', (ev) => {
      closeContextMenu(); closeNoteIoMenu();
      const tb = $('canvasTopbar');
      if (tb && tb.classList.contains('mobile-actions-open') && !ev.target.closest('#canvasTopbar')) {
        tb.classList.remove('mobile-actions-open');
        if ($('btnMobileActionsToggle')) $('btnMobileActionsToggle').textContent = '⋯';
      }
    });
    $('btnSyncPopupClose').addEventListener('click', hideMiniPopup);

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
      $(mid).addEventListener('click', (ev) => {
        if (ev.target === $(mid)) { if (mid === 'settingsModal') recordingHotkey = false; closeModal(mid); }
      });
    });

    window.addEventListener('keydown', handleGlobalKeyDown);
    bindExternalDropAndPaste();
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (global.BN_STORAGE.getState().settings.theme === 'system') applyTheme();
      });
    }
  }

  function bindHostEvents() {
    global.BN_BRIDGE.onHostEvent('trayNewNote', () => createAndOpenNewNote());
    global.BN_BRIDGE.onHostEvent('traySyncNow', () => runFullSync(true));
    global.BN_BRIDGE.onHostEvent('trayOpenSettings', () => openSettingsModal('appearance'));
    // Real app exit (Desktop): flush pending unsaved edits to Google Drive before the host deletes the volatile sync cache
    global.BN_BRIDGE.onHostEvent('appExitFlush', async () => {
      try {
        const st = global.BN_STORAGE.getState();
        const hadPending = !!editSyncTimer;
        if (editSyncTimer) { clearTimeout(editSyncTimer); editSyncTimer = null; }
        global.BN_STORAGE.persist(true);
        if (hadPending && st.mode === 'sync' && st.google && st.google.accessToken) {
          await Promise.race([runFullSync(false), new Promise((r) => setTimeout(r, 6000))]);
        }
      } catch (_) {}
      global.BN_BRIDGE.notifyExitFlushDone();
    });
    global.BN_BRIDGE.onHostEvent('openLocalFile', (payload) => {
      if (!payload || !payload.path) return;
      global.BN_STORAGE.selectCompareJob(null);
      global.BN_STORAGE.openOrCreateLocalFileNote(payload.path, payload.content || '');
      renderSidebar(); loadActiveNoteIntoEditor(true);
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
      for (const id of ['confirmModal', 'pluginsModal', 'settingsModal', 'onboardingModal']) { if ($(id).classList.contains('open')) { closeModal(id); return; } }
      if (!global.BN_STORAGE.getState().sidebarCollapsed && window.innerWidth <= 720) toggleSidebar();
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
          await global.BN_GOOGLE_SYNC.fetchUserProfile();
          closeModal('onboardingModal'); closeModal('settingsModal'); updateSyncStatusUI(); runFullSync(true);
        }
      } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); }
    });
  }

  function initDesktopResizeGrips() {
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
  function applySidebarWidth(width) {
    const w = Math.max(58, Math.min(420, Number(width) || 248));
    const sidebar = $('sidebar');
    const isTabs = w <= 96;
    sidebar.classList.toggle('tabs-mode', isTabs);
    document.documentElement.style.setProperty('--sidebar-width', (isTabs ? 64 : w) + 'px');
    return isTabs;
  }

  function initSidebarResizer() {
    const resizer = $('sidebarResizer');
    if (!resizer) return;
    resizer.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      document.body.classList.add('resizing-sidebar');
      const state = global.BN_STORAGE.getState();
      let prevTabs = $('sidebar').classList.contains('tabs-mode');

      const onMove = (mv) => {
        const nextW = Math.max(58, Math.min(420, mv.clientX));
        state.sidebarWidth = nextW;
        const nowTabs = applySidebarWidth(nextW);
        if (nowTabs !== prevTabs) { prevTabs = nowTabs; renderSidebar(); }
      };
      const onUp = () => {
        document.body.classList.remove('resizing-sidebar');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        global.BN_STORAGE.persist();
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
          else if (typeof res.content === 'string') n.content = res.content;
        } catch (_) {}
      }
    }
    if (toRemove.length) {
      toRemove.forEach((n) => global.BN_STORAGE.deleteNoteForever(n.id));
      showMiniPopup(t('appName'), t('localFileMissingToast', { name: toRemove.map((x) => x.title).join(', ') }), 'info');
    }
  }

  async function verifySingleLocalFile(note) {
    if (!global.BN_BRIDGE.isDesktop || !note || !note.localFilePath) return true;
    try {
      const res = await global.BN_BRIDGE.fileExistsAndRead(note.localFilePath);
      if (!res || !res.exists) {
        const name = note.title || note.localFilePath;
        global.BN_STORAGE.deleteNoteForever(note.id);
        renderSidebar(); loadActiveNoteIntoEditor(false);
        showMiniPopup(t('appName'), t('localFileMissingToast', { name }), 'info');
        return false;
      }
      if (typeof res.content === 'string' && res.content !== note.content) {
        note.content = res.content;
      }
    } catch (_) {}
    return true;
  }

  function handleGlobalKeyDown(e) {
    if (recordingHotkey) return;
    if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSidebar(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); createAndOpenNewNote(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSettingsModal('appearance'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      if (global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
      $('sidebarSearchInput').focus(); $('sidebarSearchInput').select();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      const cmpJob = global.BN_STORAGE.getActiveCompareJob();
      if (cmpJob && global.BN_COMPARE.hasUnsavedDrafts(cmpJob)) {
        global.BN_COMPARE.saveDrafts(cmpJob, compareCallbacks()).then(() => { renderSidebar(); renderActiveWorkspace(false); showMiniPopup(t('appName'), t('cmpDraftSavedToast'), 'info'); });
        return;
      }
      global.BN_STORAGE.persist(true);
      const active = global.BN_STORAGE.getActiveNote();
      if (active && active.localFilePath && global.BN_BRIDGE.isDesktop) {
        global.BN_BRIDGE.saveLocalFile(active.localFilePath, active.content || '').catch(() => {});
      }
      runFullSync(true);
    } else if (e.key === 'Escape') {
      closeContextMenu(); closeNoteIoMenu();
      ['confirmModal', 'pluginsModal', 'settingsModal'].forEach(closeModal);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      // Note selected but not being edited: Delete -> Trash, Backspace -> Archive
      if (isEditableTarget(e.target) || anyModalOpen() || global.BN_STORAGE.getActiveCompareJob()) return;
      const n = global.BN_STORAGE.getActiveNote(); if (!n) return;
      e.preventDefault();
      if (e.key === 'Delete') {
        global.BN_STORAGE.moveNoteToTrash(n.id);
        renderSidebar(); loadActiveNoteIntoEditor(true);
        showMiniPopup(t('appName'), t('noteMovedTrash'), 'info');
      } else {
        if (n.archived) return;
        global.BN_STORAGE.toggleArchiveNote(n.id);
        renderSidebar(); loadActiveNoteIntoEditor(true);
        showMiniPopup(t('appName'), t('noteArchived'), 'info');
      }
      scheduleEditSync();
    }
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

  function anyModalOpen() {
    return ['confirmModal', 'pluginsModal', 'settingsModal', 'onboardingModal'].some((id) => $(id) && $(id).classList.contains('open'));
  }

  // ------------------------------------------------------------------------
  // External drag & drop (sidebar / anywhere) and paste-to-new-note
  // ------------------------------------------------------------------------
  function createNoteFromText(text) {
    const clean = String(text || '').replace(/\r\n/g, '\n');
    if (!clean.trim()) return null;
    const firstLine = (clean.split('\n').find((l) => l.trim()) || '').trim().slice(0, 80);
    global.BN_STORAGE.selectCompareJob(null);
    const note = global.BN_STORAGE.createNote({ title: firstLine, content: clean, groupId: global.BN_STORAGE.PERSONAL_GROUP_ID, select: true });
    renderSidebar(); renderActiveWorkspace(true); scheduleEditSync();
    showMiniPopup(t('appName'), t('noteCreatedFromDrop'), 'info');
    return note;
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
      const images = files.filter((x) => x.file.type && x.file.type.startsWith('image/'));
      if (images.length === files.length && where === 'editor') { handlePhotosAdded(images.map((x) => x.file)); return; }
      if (files.length === 2) { await handleTwoFilesDropped(files); return; }
      for (const fi of files) await openDroppedFileAsNote(fi);
    } catch (err) {
      console.warn('Drop failed:', err);
    }
  }

  async function openDroppedFileAsNote(fi) {
    const text = await global.BN_COMPARE.decodeFileSmartText(fi.file);
    global.BN_STORAGE.selectCompareJob(null);
    if (fi.path && global.BN_BRIDGE.isDesktop) {
      global.BN_STORAGE.openOrCreateLocalFileNote(fi.path, text);
    } else {
      const name = fi.file.name || 'file.txt';
      const dot = name.lastIndexOf('.');
      global.BN_STORAGE.createNote({ title: name, content: text, isLocalOnly: true, fileExt: dot !== -1 ? name.slice(dot).toLowerCase() : '', dirty: false, select: true });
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
    document.addEventListener('dragover', (ev) => { if (!isEditableTarget(ev.target)) ev.preventDefault(); });
    document.addEventListener('drop', (ev) => {
      if (isEditableTarget(ev.target) && !(ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length)) return;
      ev.preventDefault();
      if (isInternalDrag()) return;
      const cap = global.BN_COMPARE.captureDrop(ev);
      if (global.BN_COMPARE.hasDroppedFiles(cap)) handleExternalDrop(cap, 'document');
    });
    // Paste while no note text field is focused -> new note
    document.addEventListener('paste', (ev) => {
      if (isEditableTarget(ev.target) || isEditableTarget(document.activeElement) || anyModalOpen()) return;
      const cd = ev.clipboardData; if (!cd) return;
      const imgs = Array.from(cd.items || []).filter((it) => it.kind === 'file' && it.type && it.type.startsWith('image/')).map((it) => it.getAsFile()).filter(Boolean);
      const text = cd.getData('text/plain') || '';
      if (!text.trim() && !imgs.length) return;
      ev.preventDefault();
      if (text.trim()) createNoteFromText(text);
      else {
        global.BN_STORAGE.selectCompareJob(null);
        global.BN_STORAGE.createNote({ title: '', content: '', groupId: global.BN_STORAGE.PERSONAL_GROUP_ID, select: true });
        renderSidebar(); renderActiveWorkspace(false);
        handlePhotosAdded(imgs);
      }
    });
  }

  // ------------------------------------------------------------------------
  // Appearance, Theme & Locale
  // ------------------------------------------------------------------------
  function resolveTheme(pref) { return pref === 'system' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : (pref || 'dark'); }
  function applyTheme() {
    const resolved = resolveTheme(global.BN_STORAGE.getState().settings.theme);
    document.documentElement.setAttribute('data-theme', resolved);
    if (document.body) document.body.setAttribute('data-theme', resolved);
    global.BN_BRIDGE.setBackdrop(global.BN_STORAGE.getEffectiveStyle().bgStyle, resolved);
  }

  function applyCanvasStyle() {
    const state = global.BN_STORAGE.getState(), eff = global.BN_STORAGE.getEffectiveStyle(), pane = $('canvasPane'), root = document.documentElement;
    pane.setAttribute('data-bg', eff.bgStyle || 'acrylic');
    root.style.setProperty('--canvas-font', eff.fontFamily); root.style.setProperty('--canvas-font-size', (eff.fontSize || 16) + 'px');
    root.style.setProperty('--canvas-line-height', String(eff.lineHeight || 1.72)); root.style.setProperty('--canvas-max-width', (eff.maxWidth || 1120) + 'px');
    root.style.setProperty('--canvas-margin-x', (eff.marginX != null ? eff.marginX : 16) + 'px');
    root.style.setProperty('--acrylic-blur', (eff.acrylicBlur != null ? eff.acrylicBlur : 28) + 'px'); root.style.setProperty('--acrylic-opacity', String(eff.acrylicOpacity != null ? eff.acrylicOpacity : 0.62));
    document.body.classList.toggle('show-line-numbers', !!state.settings.showLineNumbers);
    document.body.classList.toggle('no-word-wrap', state.settings.wordWrap !== true);
    if (eff.fontColor && eff.fontColor !== 'auto') pane.style.setProperty('--canvas-text', eff.fontColor); else pane.style.removeProperty('--canvas-text');
    global.BN_BRIDGE.setBackdrop(eff.bgStyle || 'acrylic', resolveTheme(state.settings.theme));
    global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition();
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

  function applyStaticLocale() {
    $('sidebarSearchInput').placeholder = t('searchPlaceholder');
    $('noteTitleInput').placeholder = t('untitled');
    $('noteContentInput').placeholder = t('editorPlaceholder');
    $('btnNavBack').title = t('tooltipBack');
    $('btnNavForward').title = t('tooltipForward');
    $('btnSyncNow').title = t('tooltipSync');
    $('btnSettings').title = t('tooltipSettings');
    $('zenRevealBtn').title = t('tooltipSidebar');
    $('btnToggleSidebar').title = t('tooltipSidebar');
    $('btnNoteStyle').title = t('tooltipNoteStyle');
    $('btnInsertPhoto').title = t('tooltipInsertPhoto');
    if ($('btnAttachFile')) $('btnAttachFile').title = t('tooltipAttachFile');
    if ($('btnPopout')) $('btnPopout').title = t('tooltipPopout');
    $('btnNoteIo').title = t('tooltipNoteIo');
    $('btnNoteDelete').title = t('tooltipDelete');
    $('btnWinClose').title = t('winClose');
    $('btnWinMax').title = t('winMax');
    $('btnWinMin').title = t('winMin');
    updateSyncStatusUI(); updateCanvasChips(); updateWebCookieBanner();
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

  function toggleSidebar() {
    const state = global.BN_STORAGE.getState();
    state.sidebarCollapsed = !state.sidebarCollapsed;
    $('appShell').classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
    global.BN_STORAGE.persist();
    setTimeout(() => { global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition(); }, 260);
  }

  // ------------------------------------------------------------------------
  // Sidebar Rendering (Compact Tabs Mode vs Hierarchical Nested Groups + DnD)
  // ------------------------------------------------------------------------
  function renderSidebar() {
    const state = global.BN_STORAGE.getState();
    const listEl = $('sidebarNotesList');
    const isTabs = $('sidebar').classList.contains('tabs-mode');

    if (isTabs) {
      const activeNotes = global.BN_STORAGE.getActiveNotes();
      let html = activeNotes.map((n) => {
        const title = (n.title && n.title.trim()) || t('untitled');
        const mono = title.replace(/[^A-Za-z0-9ğüşıöçĞÜŞİÖÇ]/g, '').slice(0, 2).toUpperCase() || 'BN';
        const active = n.id === state.activeNoteId;
        return `<button type="button" class="tab-pill ${active ? 'active' : ''}" data-note-id="${n.id}" title="${global.BN_SEARCH.escapeHtml(title)}">${global.BN_SEARCH.escapeHtml(mono)}<span class="tab-origin-dot"></span></button>`;
      }).join('');
      html += `<button type="button" id="btnSidebarNewNote" class="tab-pill new-tab-pill" title="${t('newNote')}">+</button>`;
      listEl.innerHTML = html;
      listEl.querySelectorAll('[data-note-id]').forEach((el) => {
        el.addEventListener('click', () => handleSelectNote(el.getAttribute('data-note-id')));
        el.addEventListener('contextmenu', (ev) => openNoteContextMenu(ev, el.getAttribute('data-note-id')));
      });
      if ($('btnSidebarNewNote')) $('btnSidebarNewNote').addEventListener('click', () => createAndOpenNewNote());
      return;
    }

    const activeNotes = global.BN_STORAGE.getActiveNotes();
    const results = global.BN_SEARCH.searchNotes(activeNotes, searchQuery);
    const resultByNoteId = new Map(results.map((r) => [r.note.id, r]));

    function renderGroupTree(parentId, depth) {
      const children = state.groups
        .filter((g) => (g.parentId || null) === (parentId || null))
        .sort((a, b) => (a.order || 0) - (b.order || 0));
      let out = '';
      children.forEach((grp) => {
        const grpNotes = activeNotes
          .filter((n) => n.groupId === grp.id && (!searchQuery.trim() || resultByNoteId.has(n.id)))
          .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.order || 0) - (b.order || 0));
        const subHtml = renderGroupTree(grp.id, depth + 1);
        if (searchQuery.trim() && grpNotes.length === 0 && !subHtml) return;

        const collapsed = !searchQuery.trim() && !!grp.collapsed;
        out += `<div class="folder-group ${collapsed ? 'collapsed' : ''}" style="--depth:${depth}" data-group-id="${grp.id}">`;
        out += `<div class="folder-header" draggable="${!grp.system}" data-group-header="${grp.id}">`;
        out += `<div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg><span>${global.BN_SEARCH.escapeHtml(grp.name)}</span></div>`;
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

    let html = renderGroupTree(null, 0);

    // Quick row: + New Note & + New Group
    html += `<div class="sidebar-actions-row">` +
      `<button id="btnSidebarNewNote" class="sidebar-mini-btn" type="button"><span>+</span><span>${t('newNote')}</span></button>` +
      `<button id="btnSidebarNewGroup" class="sidebar-mini-btn" type="button"><span>+</span><span>${t('newGroup')}</span></button>` +
      `</div>`;

    // Dedicated Compare System Group (Local-Only Job Tabs)
    const cmpJobs = state.compareJobs || [];
    const cmpCollapsed = !searchQuery.trim() && !!state.compareCollapsed;
    html += `<div class="archive-divider"><div class="folder-group ${cmpCollapsed ? 'collapsed' : ''}" style="--depth:0">` +
      `<div class="folder-header" id="btnToggleCompareSection"><div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg><span>⇄ ${t('compareGroup')}</span></div><span class="folder-count">${cmpJobs.length}</span></div>` +
      `<div class="folder-children">` +
      cmpJobs.map((j) => `<div class="compare-job-item ${j.id === state.activeCompareId ? 'active' : ''}" data-cmp-id="${j.id}"><span class="compare-job-title">${j.kind === 'folders' ? '📁 ' : '📄 '}${global.BN_SEARCH.escapeHtml(j.title || t('newCompare'))}${global.BN_COMPARE.hasUnsavedDrafts(j) ? ' <span class="cmp-unsaved-dot" title="' + t('cmpDraftUnsaved') + '">●</span>' : ''}</span><button type="button" class="compare-job-close" data-cmp-close="${j.id}" title="${t('close')}">×</button></div>`).join('') +
      `<button id="btnSidebarNewCompare" class="sidebar-mini-btn" type="button"><span>+</span><span>${t('newCompare')}</span></button>` +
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

    $('btnNavBack').disabled = !global.BN_STORAGE.canGoBack();
    $('btnNavForward').disabled = !global.BN_STORAGE.canGoForward();
  }

  function renderNoteListItem(note, snippetHtml, activeNoteId) {
    const active = note.id === activeNoteId;
    const titleHtml = global.BN_SEARCH.highlightHtml(note.title && note.title.trim() ? note.title : t('untitled'), searchQuery);
    const origin = global.BN_STORAGE.getOriginLabel(note);
    const originCls = origin === 'Local' ? 'local' : origin === 'GoogleDrive' ? 'cloud' : '';
    const customTags = (note.tags || []).slice(0, 2).map((tg) => `<span class="tag-chip-sm">#${global.BN_SEARCH.escapeHtml(tg)}</span>`).join('');
    return `<div class="note-item ${active ? 'active' : ''}" draggable="true" data-note-id="${note.id}">` +
      `<div class="note-item-row"><span class="note-item-title">${titleHtml}</span>` +
      `<span class="note-item-meta">${note.pinned ? '<span class="pin-dot">★</span>' : ''}<span class="origin-badge ${originCls}">${origin}</span>${customTags}</span></div>` +
      `${snippetHtml ? `<div class="note-item-snippet">${snippetHtml}</div>` : ''}</div>`;
  }

  function bindSidebarTreeEvents(listEl) {
    const clearDropMarks = () => listEl.querySelectorAll('.drag-over-above,.drag-over-below,.drag-over-inside').forEach((x) => x.classList.remove('drag-over-above', 'drag-over-below', 'drag-over-inside'));

    // Group headers: click collapse, right-click context menu, drag & drop
    listEl.querySelectorAll('[data-group-header]').forEach((hdr) => {
      const gid = hdr.getAttribute('data-group-header');
      hdr.addEventListener('click', () => { global.BN_STORAGE.toggleGroupCollapsed(gid); renderSidebar(); });
      hdr.addEventListener('contextmenu', (ev) => openGroupContextMenu(ev, gid));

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
        const relY = (ev.clientY - rect.top) / rect.height;
        if (dragPayload.kind === 'note') {
          const movedFromCloudToLocal = global.BN_STORAGE.moveNoteToGroup(dragPayload.id, gid);
          if (movedFromCloudToLocal) {
            showMiniPopup(t('appName'), t('localFileMovedToast'), 'info');
            scheduleEditSync();
          }
        } else if (dragPayload.kind === 'group') {
          const pos = relY <= 0.25 ? 'above' : relY >= 0.75 ? 'below' : 'inside';
          global.BN_STORAGE.moveGroup(dragPayload.id, gid, pos);
        }
        dragPayload = null; clearDropMarks(); renderSidebar(); updateCanvasChips(); renderInlineTagBar();
      });
    });

    // Note items: select, context menu, drag & drop reordering
    listEl.querySelectorAll('[data-note-id]').forEach((item) => {
      const nid = item.getAttribute('data-note-id');
      item.addEventListener('click', () => handleSelectNote(nid));
      item.addEventListener('contextmenu', (ev) => openNoteContextMenu(ev, nid));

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
        const pos = ev.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
        const movedToLocal = global.BN_STORAGE.reorderNote(dragPayload.id, nid, pos);
        if (movedToLocal) { showMiniPopup(t('appName'), t('localFileMovedToast'), 'info'); scheduleEditSync(); }
        dragPayload = null; clearDropMarks(); renderSidebar(); updateCanvasChips(); renderInlineTagBar();
      });
    });

    if ($('btnSidebarNewNote')) $('btnSidebarNewNote').addEventListener('click', () => createAndOpenNewNote());
    if ($('btnSidebarNewGroup')) $('btnSidebarNewGroup').addEventListener('click', () => openCreateGroupDialog(null));
    if ($('btnToggleCompareSection')) $('btnToggleCompareSection').addEventListener('click', () => {
      const state = global.BN_STORAGE.getState(); state.compareCollapsed = !state.compareCollapsed; global.BN_STORAGE.persist(); renderSidebar();
    });
    if ($('btnSidebarNewCompare')) $('btnSidebarNewCompare').addEventListener('click', () => {
      global.BN_STORAGE.createCompareJob({ kind: 'notes', title: t('newCompare') });
      renderSidebar(); renderActiveWorkspace(false);
    });
    listEl.querySelectorAll('[data-cmp-id]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-cmp-close]')) return;
        global.BN_STORAGE.selectCompareJob(el.getAttribute('data-cmp-id'));
        renderSidebar(); renderActiveWorkspace(false);
      });
    });
    listEl.querySelectorAll('[data-cmp-close]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const jobId = btn.getAttribute('data-cmp-close');
        const job = (global.BN_STORAGE.getState().compareJobs || []).find((j) => j.id === jobId);
        const doClose = () => { global.BN_STORAGE.closeCompareJob(jobId); renderSidebar(); renderActiveWorkspace(false); };
        if (job && global.BN_COMPARE.hasUnsavedDrafts(job)) {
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
      });
    });
    if ($('btnToggleArchiveSection')) $('btnToggleArchiveSection').addEventListener('click', () => {
      const state = global.BN_STORAGE.getState(); state.archiveCollapsed = !state.archiveCollapsed; global.BN_STORAGE.persist(); renderSidebar();
    });
  }

  async function handleSelectNote(id) {
    global.BN_STORAGE.selectCompareJob(null);
    const note = global.BN_STORAGE.selectNote(id, true);
    if (!note) return;
    const stillExists = await verifySingleLocalFile(note);
    if (!stillExists) return;
    renderSidebar(); renderActiveWorkspace(true);
    if (window.innerWidth <= 720 && !global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar();
  }

  function createAndOpenNewNote(groupId) {
    global.BN_STORAGE.selectCompareJob(null);
    global.BN_STORAGE.createNote({ title: '', content: '', groupId: groupId || global.BN_STORAGE.PERSONAL_GROUP_ID, select: true });
    renderSidebar(); renderActiveWorkspace(true); $('noteTitleInput').focus(); scheduleEditSync();
  }

  // Topbar: the action buttons collapse into "⋯" only when they no longer fit next to a readable title.
  const TOPBAR_MIN_TITLE_PX = 150;
  function updateTopbarCompaction() {
    const tb = $('canvasTopbar'); if (!tb || tb.offsetParent === null) return;
    const wasCompact = tb.classList.contains('actions-compact');
    const wasOpen = tb.classList.contains('mobile-actions-open');
    tb.classList.remove('actions-compact', 'mobile-actions-open');
    const cs = getComputedStyle(tb);
    const avail = tb.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const gap = parseFloat(cs.columnGap) || 0;
    const left = tb.querySelector('.canvas-topbar-left'), right = tb.querySelector('.canvas-topbar-right');
    const needed = (left ? left.offsetWidth : 0) + (right ? right.offsetWidth : 0) + TOPBAR_MIN_TITLE_PX + gap * 2;
    const compact = needed > avail;
    tb.classList.toggle('actions-compact', compact);
    if (compact && wasCompact && wasOpen) tb.classList.add('mobile-actions-open');
    const tgl = $('btnMobileActionsToggle');
    if (tgl) tgl.textContent = tb.classList.contains('mobile-actions-open') ? '✕' : '⋯';
  }
  function initTopbarCompaction() {
    const tb = $('canvasTopbar'); if (!tb) return;
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => updateTopbarCompaction()).observe(tb);
    window.addEventListener('resize', updateTopbarCompaction);
    updateTopbarCompaction();
  }

  function renderActiveWorkspace(animate) {
    const cmpJob = global.BN_STORAGE.getActiveCompareJob();
    const cmpView = $('compareView'), edScroll = $('editorScroll'), topbar = $('canvasTopbar');
    if (cmpJob && cmpView) {
      edScroll.style.display = 'none';
      topbar.style.display = 'none';
      cmpView.classList.add('active');
      global.BN_COMPARE.renderCompareView(cmpJob, compareCallbacks());
    } else {
      if (cmpView) cmpView.classList.remove('active');
      edScroll.style.display = 'flex';
      topbar.style.display = 'flex';
      loadActiveNoteIntoEditor(animate);
    }
  }

  function compareCallbacks() {
    return {
      onTitleChanged: renderSidebar,
      onNoteMutated: () => { renderSidebar(); scheduleEditSync(); },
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
    const trs = rows.map((r) => `<tr class="diff-row-${r.type}"><td class="diff-ln">${r.lIdx >= 0 ? r.lIdx + 1 : ''}</td><td class="diff-left">${esc(r.left)}</td><td class="diff-ln">${r.rIdx >= 0 ? r.rIdx + 1 : ''}</td><td class="diff-right">${esc(r.right)}</td></tr>`).join('');
    $('confirmModal').innerHTML = `<div class="modal-dialog wide"><div class="modal-header"><h3 class="modal-title" style="font-family:var(--font-mono);font-size:14px;">🔍 ${esc(relPath)}</h3><button type="button" class="icon-btn" id="btnCloseInlineDiff">✕</button></div><div class="modal-body" style="padding:0;"><div style="max-height:66vh;overflow:auto;"><table class="diff-table"><tbody>${trs}</tbody></table></div></div></div>`;
    $('btnCloseInlineDiff').addEventListener('click', () => closeModal('confirmModal'));
    openModal('confirmModal');
  }

  function loadActiveNoteIntoEditor(animate) {
    const note = global.BN_STORAGE.getActiveNote(), scroll = $('editorScroll');
    const apply = () => {
      $('noteTitleInput').value = note ? (note.title || '') : '';
      global.BN_EDITOR.loadValue(note ? (note.content || '') : '', searchQuery, note);
      applyCanvasStyle(); updateCanvasChips(); renderInlineTagBar(); renderAttachmentsBar(); renderRemindersBar();
    };
    if (animate && !document.body.classList.contains('anim-off')) {
      scroll.classList.add('note-switching');
      setTimeout(() => { apply(); scroll.classList.remove('note-switching'); }, 110);
    } else apply();
  }

  function updateCanvasChips() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    const activeTitle = (note.title && note.title.trim()) || t('untitled');
    $('btnNoteFolder').textContent = activeTitle;
    $('btnNoteFolder').title = global.BN_STORAGE.getGroupName(note.groupId) + ' — ' + t('folderModalTitle');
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
  function applyServiceTagBinding(note, tagName) {
    const match = SYNC_SERVICE_TAGS.find((s) => s.tag.toLowerCase() === tagName.toLowerCase());
    if (!match) return;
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
    if (!bar || !note) return;
    const origin = global.BN_STORAGE.getOriginLabel(note);
    const originCls = origin === 'GoogleDrive' ? 'cloud' : '';
    const tags = Array.isArray(note.tags) ? note.tags : [];

    bar.innerHTML =
      `<span class="note-tag-pill origin-pill ${originCls}">${global.BN_SEARCH.escapeHtml(origin)}</span>` +
      (note.fileExt ? `<span class="note-tag-pill origin-pill">${global.BN_SEARCH.escapeHtml(note.fileExt)}</span>` : '') +
      tags.map((tg) => `<span class="note-tag-pill">#${global.BN_SEARCH.escapeHtml(tg)}<button type="button" data-rm-tag="${global.BN_SEARCH.escapeHtml(tg)}" aria-label="Remove">×</button></span>`).join('') +
      `<span class="note-tag-add-wrap"><input id="inlineTagAddInput" class="note-tag-add-input" type="text" placeholder="${global.BN_SEARCH.escapeHtml(t('tagPlaceholder'))}" autocomplete="off" /><div id="tagSuggestMenu" class="tag-suggest-menu"></div></span>`;

    bar.querySelectorAll('[data-rm-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rm = btn.getAttribute('data-rm-tag');
        global.BN_STORAGE.updateNote(note.id, { tags: (note.tags || []).filter((x) => x !== rm) });
        renderInlineTagBar(); renderSidebar(); scheduleEditSync();
      });
    });

    const inp = $('inlineTagAddInput');
    const sug = $('tagSuggestMenu');
    const st = global.BN_STORAGE.getState();

    const commitTag = (rawVal) => {
      const val = String(rawVal || '').replace(/^#/, '').trim();
      if (!val) return;
      if (!(note.tags || []).includes(val)) {
        global.BN_STORAGE.updateNote(note.id, { tags: (note.tags || []).concat([val]) });
      }
      applyServiceTagBinding(note, val);
      renderInlineTagBar(); renderSidebar(); scheduleEditSync();
      setTimeout(() => { const nInp = $('inlineTagAddInput'); if (nInp) nInp.focus(); }, 20);
    };

    const renderSuggestions = () => {
      const q = inp.value.replace(/^#/, '').trim().toLowerCase();
      const items = SYNC_SERVICE_TAGS.filter((s) => !q || s.tag.toLowerCase().includes(q));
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
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    if (!Array.isArray(note.attachments)) note.attachments = [];
    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        note.attachments.push({
          id: global.BN_STORAGE.uid(),
          name: file.name || 'attachment',
          mimeType: file.type || 'application/octet-stream',
          size: file.size || 0,
          dataUrl: String(reader.result || ''),
          driveFileId: ''
        });
        global.BN_STORAGE.updateNote(note.id, { attachments: note.attachments });
        renderAttachmentsBar();
        scheduleEditSync();
      };
      reader.readAsDataURL(file);
    });
  }

  function renderAttachmentsBar() {
    const bar = $('noteAttachmentsBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    const atts = (note && Array.isArray(note.attachments)) ? note.attachments : [];
    if (!atts.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.style.display = 'flex';
    const esc = global.BN_SEARCH.escapeHtml;
    bar.innerHTML = atts.map((a) =>
      `<span class="att-chip">📎 <span>${esc(a.name)}</span>` +
      `<button type="button" data-att-dl="${a.id}" title="${t('attachDownload')}">⬇</button>` +
      `<button type="button" class="del" data-att-rm="${a.id}" title="${t('attachRemove')}">×</button></span>`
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
        global.BN_STORAGE.updateNote(note.id, { attachments: note.attachments.filter((x) => x.id !== rid) });
        renderAttachmentsBar(); scheduleEditSync();
      });
    });
  }

  function renderRemindersBar() {
    const bar = $('noteRemindersBar'), note = global.BN_STORAGE.getActiveNote();
    if (!bar) return;
    const rems = (note && Array.isArray(note.reminders)) ? note.reminders.filter((r) => r.active !== false) : [];
    if (!rems.length) { bar.style.display = 'none'; bar.innerHTML = ''; return; }
    bar.style.display = 'flex';
    const esc = global.BN_SEARCH.escapeHtml;
    bar.innerHTML = rems.map((r) => {
      const dt = new Date(r.triggerAt);
      const label = isNaN(dt.getTime()) ? r.triggerAt : dt.toLocaleString();
      return `<span class="rem-chip">🔔 <span>${esc(label)} (${esc(r.repeat || 'once')})${r.message ? ' · ' + esc(r.message) : ''}</span><button type="button" class="del" data-rem-rm="${r.id}">×</button></span>`;
    }).join('');
    bar.querySelectorAll('[data-rem-rm]').forEach((b) => {
      b.addEventListener('click', () => {
        const rid = b.getAttribute('data-rem-rm');
        global.BN_STORAGE.updateNote(note.id, { reminders: (note.reminders || []).filter((x) => x.id !== rid) });
        renderRemindersBar();
      });
    });
  }

  function openReminderModal() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    const defDt = new Date(Date.now() + 5 * 60000);
    const localIso = new Date(defDt.getTime() - defDt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🔔 ${t('remindTitle')}</h3><button type="button" class="icon-btn" id="btnCloseRem">✕</button></div>` +
      `<div class="modal-body">` +
      `<label class="setting-label">${t('remindDateTime')}</label><input id="remDateTimeInput" class="bn-input" type="datetime-local" value="${localIso}" />` +
      `<label class="setting-label">${t('remindRepeat')}</label><select id="remRepeatSelect" class="bn-select"><option value="once">${t('remindOnce')}</option><option value="daily">${t('remindDaily')}</option><option value="weekly">${t('remindWeekly')}</option><option value="monthly">${t('remindMonthly')}</option></select>` +
      `<label class="setting-label">${t('remindMessage')}</label><input id="remMsgInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(note.title || '')}" />` +
      `</div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRem">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRem">${t('remindSetBtn')}</button></div></div>`;
    $('btnCloseRem').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelRem').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveRem').addEventListener('click', () => {
      const val = $('remDateTimeInput').value;
      const dt = new Date(val);
      if (isNaN(dt.getTime())) return;
      if (!Array.isArray(note.reminders)) note.reminders = [];
      note.reminders.push({
        id: global.BN_STORAGE.uid(),
        triggerAt: dt.toISOString(),
        repeat: $('remRepeatSelect').value || 'once',
        message: $('remMsgInput').value.trim() || note.title || t('appName'),
        active: true
      });
      global.BN_STORAGE.updateNote(note.id, { reminders: note.reminders });
      if (typeof global.Notification === 'function' && global.Notification.permission === 'default') {
        try { global.Notification.requestPermission(); } catch (_) {}
      }
      closeModal('confirmModal'); renderRemindersBar();
      showMiniPopup(t('appName'), t('remindSavedToast'), 'info');
    });
    openModal('confirmModal');
  }

  function startReminderScheduler() {
    setInterval(() => {
      const state = global.BN_STORAGE.getState();
      const now = Date.now();
      let changed = false;
      (state.notes || []).forEach((note) => {
        if (note.deleted || !Array.isArray(note.reminders)) return;
        note.reminders.forEach((rem) => {
          if (rem.active === false) return;
          const due = Date.parse(rem.triggerAt);
          if (!isNaN(due) && now >= due) {
            const title = '🔔 ' + (note.title || t('appName'));
            const msg = rem.message || (note.content || '').slice(0, 120);
            global.BN_BRIDGE.showNotification(title, msg);
            showMiniPopup(title, msg, 'info');
            const next = new Date(due);
            if (rem.repeat === 'daily') { next.setDate(next.getDate() + 1); rem.triggerAt = next.toISOString(); }
            else if (rem.repeat === 'weekly') { next.setDate(next.getDate() + 7); rem.triggerAt = next.toISOString(); }
            else if (rem.repeat === 'monthly') { next.setMonth(next.getMonth() + 1); rem.triggerAt = next.toISOString(); }
            else { rem.active = false; }
            changed = true;
          }
        });
      });
      if (changed) { global.BN_STORAGE.persist(true); renderRemindersBar(); }
    }, 15000);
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
            renderSidebar(); renderActiveWorkspace(false);
          }
        }
      ]
    });
  }

  // ------------------------------------------------------------------------
  // Free-Positioned Photos (Add / Update)
  // ------------------------------------------------------------------------
  function handlePhotosAdded(files, dropX, dropY) {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    if (!Array.isArray(note.media)) note.media = [];
    let idx = 0;
    files.forEach((file) => {
      if (!file.type || !file.type.startsWith('image/')) return;
      const reader = new FileReader();
      const offset = idx++ * 28;
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const img = new Image();
        img.onload = () => {
          const maxW = 320;
          const ratio = img.width > 0 ? img.height / img.width : 0.75;
          const w = Math.min(maxW, img.width || 240);
          const h = Math.max(80, Math.round(w * ratio));
          const maxZ = Math.max(1, ...note.media.map((x) => x.zIndex || 1));
          note.media.push({
            id: global.BN_STORAGE.uid(),
            x: (typeof dropX === 'number' ? dropX : 40) + offset,
            y: (typeof dropY === 'number' ? dropY : 60) + offset,
            width: w, height: h, zIndex: maxZ + 1,
            name: file.name || ('photo_' + Date.now() + '.png'),
            mimeType: file.type || 'image/png',
            dataUrl, driveFileId: ''
          });
          global.BN_STORAGE.updateNote(note.id, { media: note.media });
          global.BN_EDITOR.renderMedia(note);
          scheduleEditSync();
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  function handleMediaUpdated() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    global.BN_STORAGE.updateNote(note.id, { media: note.media });
    scheduleEditSync();
  }

  // Desktop widget edit -> note content (same save path as typing in the editor)
  function applyWidgetEdit(noteId, content) {
    const note = global.BN_STORAGE.getNoteById(noteId);
    if (!note || note.deleted || (note.content || '') === content) return false;
    global.BN_STORAGE.updateNote(note.id, { content });
    if (note.localFilePath && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.saveLocalFile(note.localFilePath, content).catch(() => {});
    const active = global.BN_STORAGE.getActiveNote();
    if (active && active.id === note.id && !global.BN_STORAGE.getActiveCompareJob()) loadActiveNoteIntoEditor(false);
    renderSidebar();
    scheduleEditSync();
    return true;
  }

  function handleContentEdit(newValue) {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    global.BN_STORAGE.updateNote(note.id, { content: newValue });
    if (note.localFilePath && global.BN_BRIDGE.isDesktop) {
      if (localFileSaveTimer) clearTimeout(localFileSaveTimer);
      localFileSaveTimer = setTimeout(() => {
        global.BN_BRIDGE.saveLocalFile(note.localFilePath, newValue).catch(() => {});
      }, 600);
    }
    scheduleEditSync();
  }

  // ------------------------------------------------------------------------
  // Per-Note Import / Export Dropdown
  // ------------------------------------------------------------------------
  function toggleNoteIoMenu() {
    const menu = $('noteIoMenu');
    if (menu.classList.contains('open')) { closeNoteIoMenu(); return; }
    closeContextMenu();
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    menu.innerHTML =
      `<button type="button" data-io="md">${t('ioExportMd')}</button>` +
      `<button type="button" data-io="txt">${t('ioExportTxt')}</button>` +
      `<button type="button" data-io="html">${t('ioExportHtml')}</button>` +
      `<button type="button" data-io="json">${t('ioExportJson')}</button>` +
      `<button type="button" data-io="xml">${t('ioExportXml')}</button>` +
      `<div class="io-sep"></div>` +
      `<button type="button" data-io="import">${t('ioImportIntoNote')}</button>`;
    menu.querySelectorAll('[data-io]').forEach((b) => {
      b.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const act = b.getAttribute('data-io');
        closeNoteIoMenu();
        if (act === 'import') { $('singleNoteImportInput').click(); return; }
        await exportSingleNote(note, act);
      });
    });
    menu.classList.add('open');
  }

  function closeNoteIoMenu() { const m = $('noteIoMenu'); if (m) m.classList.remove('open'); }

  async function exportSingleNote(note, fmt) {
    const safeName = (note.title || 'note').replace(/[\\/:*?"<>|]/g, '_');
    let filename = safeName + '.' + fmt, content = note.content || '', mime = 'text/plain;charset=utf-8';
    if (fmt === 'md') { content = `# ${note.title || 'Untitled'}\n\n${note.content || ''}\n`; mime = 'text/markdown;charset=utf-8'; }
    else if (fmt === 'html') {
      content = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${global.BN_SEARCH.escapeHtml(note.title || 'Untitled')}</title></head><body><h1>${global.BN_SEARCH.escapeHtml(note.title || 'Untitled')}</h1><pre style="white-space:pre-wrap;font-family:sans-serif;">${global.BN_SEARCH.escapeHtml(note.content || '')}</pre></body></html>`;
      mime = 'text/html;charset=utf-8';
    } else if (fmt === 'json') {
      content = JSON.stringify(note, null, 2); mime = 'application/json;charset=utf-8';
    } else if (fmt === 'xml') {
      mime = 'application/xml;charset=utf-8';
    }
    if (global.BN_BRIDGE.isDesktop) {
      try { const res = await global.BN_BRIDGE.saveFileDialog(filename, content); if (res && res.saved) return; } catch (_) {}
    }
    downloadFile(filename, content, mime);
  }

  // ------------------------------------------------------------------------
  // Right-Click Context Menus (Notes & Groups) + Functional Send Sheet
  // ------------------------------------------------------------------------
  function positionContextMenu(ev) {
    const menu = $('contextMenu');
    menu.classList.add('open');
    const mw = menu.offsetWidth || 200, mh = menu.offsetHeight || 220;
    const x = Math.min(ev.clientX, window.innerWidth - mw - 10);
    const y = Math.min(ev.clientY, window.innerHeight - mh - 10);
    menu.style.left = Math.max(8, x) + 'px';
    menu.style.top = Math.max(8, y) + 'px';
  }
  function closeContextMenu() { const m = $('contextMenu'); if (m) m.classList.remove('open'); }

  function openNoteContextMenu(ev, noteId) {
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu();
    const note = global.BN_STORAGE.getNoteById(noteId); if (!note) return;
    const ext = (note.fileExt || '').toLowerCase();
    const isScript = ['.bat', '.cmd', '.ps1'].includes(ext) && !!note.localFilePath;
    const isReg = ext === '.reg' && !!note.localFilePath;

    let html =
      `<button type="button" data-cact="ren">✏️ ${t('ctxRenameNote')}</button>` +
      `<button type="button" data-cact="cmp">⇄ ${t('ctxCompare')}</button>` +
      `<button type="button" data-cact="dup">📄 ${t('ctxDuplicate')}</button>` +
      `<button type="button" data-cact="arch">📦 ${note.archived ? t('ctxUnarchive') : t('ctxArchive')}</button>` +
      `<button type="button" data-cact="send">📤 ${t('ctxSend')}</button>` +
      (global.BN_WIDGETS && global.BN_WIDGETS.isSupported() ? `<button type="button" data-cact="widget">🪟 ${t('ctxAddWidget')}</button>` : '');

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
    html += `<div class="ctx-sep"></div><button type="button" class="danger" data-cact="del">🗑 ${t('ctxDelete')}</button>`;

    const menu = $('contextMenu');
    menu.innerHTML = html;
    menu.querySelectorAll('[data-cact]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.getAttribute('data-cact');
        closeContextMenu();
        if (act === 'ren') { openRenameNoteDialog(note); }
        else if (act === 'cmp') {
          // Only the chosen note is placed on the left; the right side starts empty (no default notes)
          global.BN_STORAGE.createCompareJob({ kind: 'notes', leftNoteId: note.id, rightNoteId: '', title: `${note.title || t('untitled')} vs —` });
          renderSidebar(); renderActiveWorkspace(false);
        }
        else if (act === 'dup') { global.BN_STORAGE.duplicateNote(note.id); renderSidebar(); loadActiveNoteIntoEditor(true); scheduleEditSync(); }
        else if (act === 'arch') {
          const u = global.BN_STORAGE.toggleArchiveNote(note.id); renderSidebar(); loadActiveNoteIntoEditor(true);
          showMiniPopup(t('appName'), u && u.archived ? t('noteArchived') : t('noteUnarchived'), 'info'); scheduleEditSync();
        }
        else if (act === 'send') openSendModal(note);
        else if (act === 'widget') addActiveNoteAsWidget(note.id);
        else if (act === 'ps1') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'powershell').catch((err) => showMiniPopup(t('appName'), err.message, 'error'));
        else if (act === 'cmd') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'cmd').catch((err) => showMiniPopup(t('appName'), err.message, 'error'));
        else if (act === 'reg') {
          openConfirmDialog({
            title: t('ctxConfirmRegTitle'), body: t('ctxConfirmRegBody', { name: note.title }),
            buttons: [{ label: t('cancel') }, { label: t('confirm'), variant: 'primary', onClick: () => global.BN_BRIDGE.runLocalScript(note.localFilePath, 'regedit').catch((err) => showMiniPopup(t('appName'), err.message, 'error')) }]
          });
        }
        else if (act === 'loc') global.BN_BRIDGE.runLocalScript(note.localFilePath, 'reveal').catch(() => {});
        else if (act === 'del') { global.BN_STORAGE.moveNoteToTrash(note.id); renderSidebar(); loadActiveNoteIntoEditor(true); showMiniPopup(t('appName'), t('noteMovedTrash'), 'info'); scheduleEditSync(); }
      });
    });
    positionContextMenu(ev);
  }

  function openGroupContextMenu(ev, groupId) {
    ev.preventDefault(); ev.stopPropagation(); closeNoteIoMenu();
    const grp = global.BN_STORAGE.getGroupById(groupId); if (!grp) return;
    let html = `<button type="button" data-gact="sub">📁 ${t('ctxAddSubgroup')}</button>`;
    if (!grp.system) {
      html += `<button type="button" data-gact="ren">✏️ ${t('ctxRenameGroup')}</button>` +
        `<div class="ctx-sep"></div><button type="button" class="danger" data-gact="del">🗑 ${t('ctxDeleteGroup')}</button>`;
    }
    const menu = $('contextMenu');
    menu.innerHTML = html;
    menu.querySelectorAll('[data-gact]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = b.getAttribute('data-gact');
        closeContextMenu();
        if (act === 'sub') openCreateGroupDialog(groupId);
        else if (act === 'ren') openRenameGroupDialog(grp);
        else if (act === 'del') { global.BN_STORAGE.deleteGroup(groupId); renderSidebar(); updateCanvasChips(); }
      });
    });
    positionContextMenu(ev);
  }

  function openRenameNoteDialog(note) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('renameNoteTitle')}</h3><button type="button" class="icon-btn" id="btnCloseRenNote">✕</button></div><div class="modal-body"><input id="renNoteInput" class="bn-input" placeholder="${t('renameNotePlaceholder')}" value="${global.BN_SEARCH.escapeHtml(note.title || '')}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelRenNote">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveRenNote">${t('save')}</button></div></div>`;
    const commit = () => {
      const v = $('renNoteInput').value.trim();
      global.BN_STORAGE.updateNote(note.id, { title: v });
      const active = global.BN_STORAGE.getActiveNote();
      if (active && active.id === note.id) { $('noteTitleInput').value = v; updateCanvasChips(); }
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
    const commit = () => { const v = $('grpNameInput').value.trim(); if (v) { global.BN_STORAGE.createGroup(v, parentId); renderSidebar(); } closeModal('confirmModal'); };
    $('btnCloseGrpDlg').addEventListener('click', () => closeModal('confirmModal'));
    $('btnCancelGrp').addEventListener('click', () => closeModal('confirmModal'));
    $('btnSaveGrp').addEventListener('click', commit);
    $('grpNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') commit(); });
    openModal('confirmModal'); setTimeout(() => $('grpNameInput').focus(), 40);
  }

  function openRenameGroupDialog(grp) {
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('ctxRenameGroup')}</h3><button type="button" class="icon-btn" id="btnCloseGrpDlg">✕</button></div><div class="modal-body"><input id="grpNameInput" class="bn-input" value="${global.BN_SEARCH.escapeHtml(grp.name)}" /></div><div class="modal-footer"><button type="button" class="bn-btn" id="btnCancelGrp">${t('cancel')}</button><button type="button" class="bn-btn primary" id="btnSaveGrp">${t('save')}</button></div></div>`;
    const commit = () => { const v = $('grpNameInput').value.trim(); if (v) { global.BN_STORAGE.renameGroup(grp.id, v); renderSidebar(); updateCanvasChips(); } closeModal('confirmModal'); };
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
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${t('folderModalTitle')}</h3><button type="button" class="icon-btn" id="btnCloseFolderDlg">✕</button></div><div class="modal-body"><div style="display:flex;flex-wrap:wrap;gap:6px;">${groups.map((g) => `<button type="button" class="bn-btn sm ${note.groupId === g.id ? 'primary' : ''}" data-pick-grp="${g.id}">${global.BN_SEARCH.escapeHtml(g.name)}</button>`).join('')}</div><div style="display:flex;gap:8px;margin-top:6px;"><input id="newFolderNameInput" class="bn-input" style="flex:1;" placeholder="${t('folderNamePlaceholder')}" /><button type="button" class="bn-btn primary sm" id="btnCreateFolder">${t('newFolder')}</button></div></div></div>`;
    const moveTo = (gid) => {
      const movedFromCloud = global.BN_STORAGE.moveNoteToGroup(note.id, gid);
      if (movedFromCloud) { showMiniPopup(t('appName'), t('localFileMovedToast'), 'info'); scheduleEditSync(); }
      renderSidebar(); updateCanvasChips(); renderInlineTagBar(); closeModal('confirmModal');
    };
    $('btnCloseFolderDlg').addEventListener('click', () => closeModal('confirmModal'));
    host.querySelectorAll('[data-pick-grp]').forEach((b) => b.addEventListener('click', () => moveTo(b.getAttribute('data-pick-grp'))));
    const createAndMove = () => { const v = $('newFolderNameInput').value.trim(); if (!v) return; const g = global.BN_STORAGE.createGroup(v, null); if (g) moveTo(g.id); };
    $('btnCreateFolder').addEventListener('click', createAndMove);
    $('newFolderNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') createAndMove(); });
    openModal('confirmModal'); setTimeout(() => $('newFolderNameInput').focus(), 40);
  }

  function openSendModal(note) {
    const host = $('confirmModal');
    const canNativeShare = global.BN_BRIDGE.isAndroid || typeof navigator.share === 'function';
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">📤 ${t('sendTitle')}</h3><button type="button" class="icon-btn" id="btnCloseSend">✕</button></div><div class="modal-body"><div class="send-grid">` +
      (canNativeShare ? `<button type="button" class="bn-btn primary" id="btnSendNative">📱 ${t('sendShareNative')}</button>` : '') +
      `<button type="button" class="bn-btn" id="btnSendCopyText">📋 ${t('sendCopyText')}</button>` +
      `<button type="button" class="bn-btn" id="btnSendEmail">✉️ ${t('sendEmail')}</button>` +
      `<button type="button" class="bn-btn" id="btnSendSaveFile">💾 ${t('sendSaveFile')}</button>` +
      `</div></div></div>`;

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
    $('btnSendEmail').addEventListener('click', () => {
      closeModal('confirmModal');
      window.location.href = `mailto:?subject=${encodeURIComponent(note.title || 'Byte Notes')}&body=${encodeURIComponent(note.content || '')}`;
    });
    $('btnSendSaveFile').addEventListener('click', async () => { closeModal('confirmModal'); await exportSingleNote(note, 'md'); });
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

  function scheduleEditSync() {
    const state = global.BN_STORAGE.getState(); if (!state.settings.syncAfterEdit) return;
    const note = global.BN_STORAGE.getActiveNote();
    const hasPendingDeletes = (state.pendingRemoteDeletes || []).length > 0;
    if (state.mode !== 'sync' && !(note && note.sourceProvider) && !hasPendingDeletes) return;
    if (editSyncTimer) clearTimeout(editSyncTimer);
    editSyncTimer = setTimeout(() => runFullSync(false), Math.max(500, (Number(state.settings.syncDebounceSec) || 5) * 1000));
  }

  function restartPeriodicSync() {
    if (periodicSyncTimer) clearInterval(periodicSyncTimer);
    const mins = Number(global.BN_STORAGE.getState().settings.syncIntervalMin);
    if (mins > 0) periodicSyncTimer = setInterval(() => { if (global.BN_STORAGE.getState().mode === 'sync') runFullSync(false); }, mins * 60 * 1000);
  }

  async function runFullSync(manual) {
    if (isSyncing) return;
    const state = global.BN_STORAGE.getState(); isSyncing = true;
    $('syncPulseBar').classList.add('active'); $('btnSyncNow').classList.add('spinning'); updateSyncStatusUI('syncing');
    try {
      const active = global.BN_STORAGE.getActiveNote();
      if (active && active.sourceProvider && !active.isLocalOnly) await global.BN_PLUGINS.pushExternalNote(active);
      if (state.mode === 'sync') {
        const res = await global.BN_GOOGLE_SYNC.syncNow();
        if (res && res.settingsPulled) { global.BN_I18N.setLanguage(state.settings.language || 'en'); applyAllAppearance(); restartPeriodicSync(); }
        renderSidebar();
        global.BN_EDITOR.renderMedia(global.BN_STORAGE.getActiveNote());
      }
      updateSyncStatusUI(state.mode === 'sync' ? 'synced' : 'local');
      if (manual && state.mode === 'sync') showMiniPopup(t('syncSuccessTitle'), t('syncSuccessMsg'), 'info');
    } catch (err) { updateSyncStatusUI('error'); showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); }
    finally { isSyncing = false; $('syncPulseBar').classList.remove('active'); $('btnSyncNow').classList.remove('spinning'); }
  }

  function showMiniPopup(title, message, variant) {
    const popup = $('syncPopup'), prog = $('syncPopupProgress'), secs = Math.max(1, Number(global.BN_STORAGE.getState().settings.syncErrorPopupSec) || 5);
    $('syncPopupTitle').textContent = title; $('syncPopupMsg').textContent = message;
    popup.classList.toggle('info', variant === 'info'); popup.classList.add('visible');
    prog.style.transition = 'none'; prog.style.transform = 'scaleX(1)';
    requestAnimationFrame(() => { prog.style.transition = `transform ${secs}s linear`; prog.style.transform = 'scaleX(0)'; });
    if (popupTimer) clearTimeout(popupTimer); popupTimer = setTimeout(hideMiniPopup, secs * 1000);
  }

  function hideMiniPopup() { $('syncPopup').classList.remove('visible'); if (popupTimer) clearTimeout(popupTimer); }
  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  function openConfirmDialog({ title, body, buttons }) {
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${global.BN_SEARCH.escapeHtml(title)}</h3></div><div class="modal-body"><p style="margin:0;line-height:1.5;font-size:13.5px;">${global.BN_SEARCH.escapeHtml(body)}</p></div><div class="modal-footer" id="confirmBtns"></div></div>`;
    const btnHost = $('confirmBtns');
    buttons.forEach((b) => { const el = document.createElement('button'); el.type = 'button'; el.className = 'bn-btn ' + (b.variant || ''); el.textContent = b.label; el.addEventListener('click', () => { closeModal('confirmModal'); if (b.onClick) b.onClick(); }); btnHost.appendChild(el); });
    openModal('confirmModal');
  }

  // ------------------------------------------------------------------------
  // Onboarding Modal (with equal top/bottom margins on One-Time Import card)
  // ------------------------------------------------------------------------
  function openOnboardingModal(step) {
    const state = global.BN_STORAGE.getState(), host = $('onboardingModal');
    if (step === 'choose') {
      const webWarnHtml = isPureWebMode ? `<div class="ob-web-warn">⚠ ${global.BN_SEARCH.escapeHtml(t('obWebCookieWarn'))}</div>` : '';
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obTitle')}</h2><p class="modal-subtitle">${t('obSubtitle')}</p></div><div class="segmented"><button type="button" class="${state.settings.language === 'en' ? 'active' : ''}" data-ob-lang="en">EN</button><button type="button" class="${state.settings.language === 'tr' ? 'active' : ''}" data-ob-lang="tr">TR</button></div></div><div class="modal-body">${webWarnHtml}<div class="mode-cards"><button type="button" class="mode-card" id="obPickLocal"><div class="mode-card-title">💾 ${t('obLocalTitle')}</div><div class="mode-card-desc">${t('obLocalDesc')}</div></button><button type="button" class="mode-card" id="obPickSync"><div class="mode-card-title">☁️ ${t('obSyncTitle')}</div><div class="mode-card-desc">${t('obSyncDesc')}</div></button></div></div></div>`;
      host.querySelectorAll('[data-ob-lang]').forEach((b) => b.addEventListener('click', () => { state.settings.language = b.getAttribute('data-ob-lang'); global.BN_I18N.setLanguage(state.settings.language); applyStaticLocale(); openOnboardingModal('choose'); }));
      $('obPickLocal').addEventListener('click', () => openOnboardingModal('local_import'));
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
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obGoogleConnect')}</h2><p class="modal-subtitle">${t('obGoogleClientHint')}</p></div></div><div class="modal-body"><div class="setting-card"><label class="setting-label">${t('obGoogleClientId')}</label><input id="obGoogleClientIdInput" class="bn-input mono" value="${global.BN_SEARCH.escapeHtml(state.google.clientId || '')}" placeholder="xxxx.apps.googleusercontent.com" /><label class="setting-label" style="margin-top:6px;">${t('obGoogleClientSecret')}</label><input id="obGoogleSecretInput" class="bn-input mono" type="password" value="${global.BN_SEARCH.escapeHtml(state.google.clientSecret || '')}" placeholder="GOCSPX-..." /><label class="setting-label" style="margin-top:6px;">${t('obAccessToken')}</label><input id="obGoogleTokenInput" class="bn-input mono" type="password" placeholder="ya29...." /><div id="obGoogleErr" class="setting-desc" style="color:var(--danger);"></div></div></div><div class="modal-footer"><button type="button" class="bn-btn" id="obBackBtn">${t('obBack')}</button><button type="button" class="bn-btn" id="obSkipSyncBtn">${t('obSkip')}</button><button type="button" class="bn-btn primary" id="obConnectSyncBtn">${t('obContinueSync')}</button></div></div>`;
      $('obBackBtn').addEventListener('click', () => openOnboardingModal('choose'));
      $('obSkipSyncBtn').addEventListener('click', () => { state.mode = 'local'; state.onboarded = true; global.BN_STORAGE.persist(true); updateSyncStatusUI(); closeModal('onboardingModal'); });
      $('obConnectSyncBtn').addEventListener('click', async () => {
        $('obGoogleErr').textContent = '';
        try {
          await global.BN_GOOGLE_SYNC.signIn($('obGoogleClientIdInput').value.trim(), $('obGoogleTokenInput').value.trim(), $('obGoogleSecretInput').value.trim());
          state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true); closeModal('onboardingModal'); runFullSync(true);
        } catch (err) { $('obGoogleErr').textContent = err.message || String(err); }
      });
    }
  }

  // ------------------------------------------------------------------------
  // Settings Modal (5 Tabs, Zero Snapshots / Zero 0x00 Gutter)
  // ------------------------------------------------------------------------
  function openSettingsModal(tab) { if (tab) settingsTab = tab; renderSettingsModal(); openModal('settingsModal'); }

  function renderSettingsModal() {
    const host = $('settingsModal');
    const isDesk = !!global.BN_BRIDGE.isDesktop;
    if (!isDesk && settingsTab === 'desktop') settingsTab = 'appearance';
    const tabs = [
      { id: 'appearance', label: '🎨 ' + t('tabAppearance') },
      { id: 'general', label: '✨ ' + t('tabGeneral') },
      ...(isDesk ? [{ id: 'desktop', label: '⌨️ ' + t('tabDesktop') }] : []),
      { id: 'sync', label: '☁️ ' + t('tabSync') },
      { id: 'data', label: '📦 ' + t('tabData') }
    ];
    host.innerHTML = `<div class="modal-dialog settings-fixed"><div class="modal-header"><h2 class="modal-title">${t('settingsTitle')}</h2><button type="button" class="icon-btn" id="btnCloseSettings">✕</button></div><div class="settings-layout"><nav class="settings-nav">${tabs.map((tb) => `<button type="button" class="settings-nav-btn ${tb.id === settingsTab ? 'active' : ''}" data-stab="${tb.id}">${tb.label}</button>`).join('')}</nav><div class="settings-content" id="settingsTabBody"></div></div></div>`;
    $('btnCloseSettings').addEventListener('click', () => { recordingHotkey = false; closeModal('settingsModal'); });
    host.querySelectorAll('[data-stab]').forEach((b) => b.addEventListener('click', () => { recordingHotkey = false; settingsTab = b.getAttribute('data-stab'); renderSettingsModal(); }));
    const body = $('settingsTabBody');
    if (settingsTab === 'appearance') renderSettingsAppearance(body);
    else if (settingsTab === 'general') renderSettingsGeneral(body);
    else if (settingsTab === 'desktop') renderSettingsDesktop(body);
    else if (settingsTab === 'sync') renderSettingsSync(body);
    else if (settingsTab === 'data') renderSettingsData(body);
  }

  function renderSettingsAppearance(body) {
    const state = global.BN_STORAGE.getState(), note = global.BN_STORAGE.getActiveNote(), isNote = styleScope === 'note' && !!note, g = state.settings.globalStyle;
    const curBg = isNote ? (note.bgStyle || g.bgStyle) : g.bgStyle, curFont = isNote ? (note.fontFamily || g.fontFamily) : g.fontFamily;
    const curColor = isNote ? (note.fontColor || g.fontColor) : g.fontColor, curSize = isNote ? (note.fontSize || g.fontSize) : g.fontSize;
    const curMargin = g.marginX != null ? g.marginX : 16;
    const curPreset = FONT_PRESETS.find((f) => f.value === curFont) || { label: curFont.split(',')[0].replace(/['"]/g, ''), value: curFont };
    const updateTargetStyle = (key, val, rerender) => {
      if (isNote) { global.BN_STORAGE.updateNote(note.id, { [key]: val }); scheduleEditSync(); }
      else { state.settings.globalStyle[key] = val; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); }
      applyCanvasStyle(); if (rerender !== false) renderSettingsAppearance(body);
    };
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('scopeLabel')}</div><div class="setting-desc">${isNote ? (note.title || t('untitled')) : t('scopeGlobal')}</div></div><div style="display:flex;gap:8px;align-items:center;"><div class="segmented"><button type="button" class="${!isNote ? 'active' : ''}" id="scopeGlobalBtn">${t('scopeGlobal')}</button><button type="button" class="${isNote ? 'active' : ''}" id="scopeNoteBtn">${t('scopeNote')}</button></div>${isNote ? `<button type="button" class="bn-btn sm" id="resetNoteStyleBtn">${t('resetToGlobal')}</button>` : ''}</div></div></div>
      <div class="setting-card"><div class="setting-label">${t('bgLabel')}</div><div class="bg-grid">${['paper', 'white', 'acrylic', 'black'].map((bg) => `<button type="button" class="bg-swatch ${curBg === bg ? 'active' : ''}" data-bg-pick="${bg}"><span class="bg-preview ${bg}"></span><span>${t('bg' + bg[0].toUpperCase() + bg.slice(1))}</span></button>`).join('')}</div></div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('fontFamilyLabel')}</div><div class="font-picker-wrap"><button type="button" id="fontPickerTrigger" class="font-picker-trigger" style="font-family:${global.BN_SEARCH.escapeHtml(curFont)};"><span>${global.BN_SEARCH.escapeHtml(curPreset.label)}</span><span>▾</span></button><div id="fontPickerMenu" class="font-picker-menu">${FONT_PRESETS.map((f) => `<button type="button" class="font-picker-opt ${curFont === f.value ? 'active' : ''}" data-font-val="${global.BN_SEARCH.escapeHtml(f.value)}" style="font-family:${global.BN_SEARCH.escapeHtml(f.value)};"><span>${global.BN_SEARCH.escapeHtml(f.label)}</span><span style="font-size:11px;opacity:0.65;">ğüşıöç</span></button>`).join('')}</div></div></div><div class="setting-row"><input id="customFontInput" class="bn-input" style="flex:1;" placeholder="${t('customFontPlaceholder')}" value="${global.BN_SEARCH.escapeHtml(curFont)}" /><button type="button" class="bn-btn sm" id="applyCustomFontBtn">${t('save')}</button></div><div class="setting-row"><div class="setting-label">${t('fontColorLabel')}</div><div class="color-palette">${COLOR_PRESETS.map((c) => `<button type="button" class="color-dot ${curColor === c ? 'active' : ''}" data-color-pick="${c}" title="${c}" style="background:${c === 'auto' ? 'conic-gradient(#1b1f24 0 50%, #f8fafc 50% 100%)' : c};"></button>`).join('')}<input id="customColorPicker" type="color" value="${curColor && curColor.startsWith('#') ? curColor : '#63b3ff'}" style="width:28px;height:26px;border:none;background:transparent;cursor:pointer;" /></div></div></div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('fontSizeLabel')} (<span id="fontSizeVal">${curSize}px</span>)</div><input id="fontSizeRange" type="range" min="12" max="26" value="${curSize}" /></div><div class="setting-row"><div class="setting-label">${t('lineHeightLabel')} (<span id="lineHeightVal">${g.lineHeight}</span>)</div><input id="lineHeightRange" type="range" min="1.3" max="2.2" step="0.06" value="${g.lineHeight}" /></div><div class="setting-row"><div class="setting-label">${t('marginXLabel')} (<span id="marginXVal">${curMargin}px</span>)</div><input id="marginXRange" type="range" min="8" max="120" step="4" value="${curMargin}" /></div><div class="setting-row"><div class="setting-label">${t('maxWidthLabel')} (<span id="maxWidthVal">${g.maxWidth}px</span>)</div><input id="maxWidthRange" type="range" min="540" max="1600" step="20" value="${g.maxWidth}" /></div><div class="setting-row"><div class="setting-label">${t('acrylicBlurLabel')} (<span id="acrylicBlurVal">${g.acrylicBlur}px</span>)</div><input id="acrylicBlurRange" type="range" min="8" max="48" value="${g.acrylicBlur}" /></div><div class="setting-row"><div class="setting-label">${t('acrylicOpacityLabel')} (<span id="acrylicOpacityVal">${Math.round(g.acrylicOpacity * 100)}%</span>)</div><input id="acrylicOpacityRange" type="range" min="0.2" max="0.92" step="0.04" value="${g.acrylicOpacity}" /></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('showLineNumbersLabel')}</div><div class="setting-desc">${t('showLineNumbersDesc')}</div></div><label class="toggle"><input id="chkLineNumbers" type="checkbox" ${state.settings.showLineNumbers ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div><div class="setting-label">${t('wordWrapLabel')}</div><div class="setting-desc">${t('wordWrapDesc')}</div></div><label class="toggle"><input id="chkWordWrap" type="checkbox" ${state.settings.wordWrap === true ? 'checked' : ''} /><span class="toggle-track"></span></label></div></div>`;
    $('scopeGlobalBtn').addEventListener('click', () => { styleScope = 'global'; renderSettingsAppearance(body); });
    $('scopeNoteBtn').addEventListener('click', () => { styleScope = 'note'; renderSettingsAppearance(body); });
    if ($('resetNoteStyleBtn')) $('resetNoteStyleBtn').addEventListener('click', () => { global.BN_STORAGE.updateNote(note.id, { bgStyle: null, fontFamily: null, fontColor: null, fontSize: null }); applyCanvasStyle(); scheduleEditSync(); renderSettingsAppearance(body); });
    body.querySelectorAll('[data-bg-pick]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('bgStyle', b.getAttribute('data-bg-pick'))));
    $('fontPickerTrigger').addEventListener('click', (ev) => { ev.stopPropagation(); $('fontPickerMenu').classList.toggle('open'); });
    body.querySelectorAll('[data-font-val]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('fontFamily', b.getAttribute('data-font-val'))));
    $('applyCustomFontBtn').addEventListener('click', () => { const v = $('customFontInput').value.trim(); if (v) updateTargetStyle('fontFamily', v); });
    body.querySelectorAll('[data-color-pick]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('fontColor', b.getAttribute('data-color-pick'))));
    $('customColorPicker').addEventListener('input', (e) => { body.querySelectorAll('[data-color-pick]').forEach((d) => d.classList.remove('active')); updateTargetStyle('fontColor', e.target.value, false); });
    $('fontSizeRange').addEventListener('input', (e) => { const v = Number(e.target.value); $('fontSizeVal').textContent = v + 'px'; updateTargetStyle('fontSize', v, false); });
    $('lineHeightRange').addEventListener('input', (e) => { g.lineHeight = Number(e.target.value); $('lineHeightVal').textContent = String(g.lineHeight); state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('marginXRange').addEventListener('input', (e) => { g.marginX = Number(e.target.value); $('marginXVal').textContent = g.marginX + 'px'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('maxWidthRange').addEventListener('input', (e) => { g.maxWidth = Number(e.target.value); $('maxWidthVal').textContent = g.maxWidth + 'px'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicBlurRange').addEventListener('input', (e) => { g.acrylicBlur = Number(e.target.value); $('acrylicBlurVal').textContent = g.acrylicBlur + 'px'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicOpacityRange').addEventListener('input', (e) => { g.acrylicOpacity = Number(e.target.value); $('acrylicOpacityVal').textContent = Math.round(g.acrylicOpacity * 100) + '%'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('chkLineNumbers').addEventListener('change', (e) => { state.settings.showLineNumbers = e.target.checked; global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('chkWordWrap').addEventListener('change', (e) => { state.settings.wordWrap = e.target.checked; global.BN_STORAGE.persist(); applyCanvasStyle(); });
  }

  // ------------------------------------------------------------------------
  // Note widgets: note picker + settings card
  // ------------------------------------------------------------------------
  function openWidgetNotePicker(onPick) {
    const esc = global.BN_SEARCH.escapeHtml;
    const notes = global.BN_STORAGE.getActiveNotes();
    $('confirmModal').innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">🪟 ${t('widgetPickTitle')}</h3><button type="button" class="icon-btn" id="btnCloseWidgetPick">✕</button></div>` +
      `<div class="modal-body"><input id="widgetPickSearch" class="bn-input" placeholder="${t('searchPlaceholder')}" style="width:100%;margin-bottom:8px;" />` +
      `<div id="widgetPickList" class="widget-pick-list">${notes.map((n) => `<button type="button" class="widget-pick-item" data-wpick="${n.id}"><span class="widget-pick-title">${esc(n.title || t('untitled'))}</span><span class="widget-pick-snippet">${esc(String(n.content || '').split('\n').find((l) => l.trim()) || '').slice(0, 80)}</span></button>`).join('')}</div></div></div>`;
    $('btnCloseWidgetPick').addEventListener('click', () => closeModal('confirmModal'));
    $('widgetPickSearch').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      $('widgetPickList').querySelectorAll('[data-wpick]').forEach((b) => { b.style.display = !q || b.textContent.toLowerCase().includes(q) ? '' : 'none'; });
    });
    $('widgetPickList').querySelectorAll('[data-wpick]').forEach((b) => b.addEventListener('click', () => {
      closeModal('confirmModal');
      onPick(b.getAttribute('data-wpick'));
      showMiniPopup(t('appName'), t('widgetAssignedToast'), 'info');
    }));
    openModal('confirmModal');
    setTimeout(() => { if ($('widgetPickSearch')) $('widgetPickSearch').focus(); }, 60);
  }

  async function addActiveNoteAsWidget(noteId) {
    const id = noteId || (global.BN_STORAGE.getActiveNote() || {}).id;
    if (!id || !global.BN_WIDGETS || !global.BN_WIDGETS.isSupported()) return;
    const ok = await global.BN_WIDGETS.addWidgetForNote(id);
    showMiniPopup(t('appName'), ok ? (global.BN_BRIDGE.isDesktop ? t('widgetAddedDesktopToast') : t('widgetAddedAndroidToast')) : t('widgetAddManualAndroid'), 'info');
  }

  function renderWidgetSettingsCard() {
    if (!global.BN_WIDGETS || !global.BN_WIDGETS.isSupported()) return '';
    const w = global.BN_WIDGETS.getSettings();
    return `<div class="setting-card"><div class="setting-label">🪟 ${t('widgetSettingsTitle')}</div><div class="setting-desc" style="margin-bottom:8px;">${global.BN_BRIDGE.isDesktop ? t('widgetSettingsDescDesktop') : t('widgetSettingsDescAndroid')}</div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetThemeLabel')}</div><div class="segmented">${['app', 'light', 'dark'].map((th) => `<button type="button" class="${w.theme === th ? 'active' : ''}" data-wtheme="${th}">${t('widgetTheme' + th[0].toUpperCase() + th.slice(1))}</button>`).join('')}</div></div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetOpacityLabel')} (<span id="widgetOpacityVal">${Math.round(w.opacity * 100)}%</span>)</div><input id="widgetOpacityRange" type="range" min="0.5" max="1" step="0.02" value="${w.opacity}" /></div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetFontSizeLabel')} (<span id="widgetFontVal">${w.fontSize}px</span>)</div><input id="widgetFontRange" type="range" min="11" max="22" step="1" value="${w.fontSize}" /></div>` +
      `<div class="setting-row"><div class="setting-label">${t('widgetShowTitleLabel')}</div><label class="toggle"><input id="chkWidgetTitle" type="checkbox" ${w.showTitle !== false ? 'checked' : ''} /><span class="toggle-track"></span></label></div>` +
      `<div class="setting-row"><div class="setting-desc">${t('widgetAddHint')}</div><button type="button" class="bn-btn sm primary" id="btnAddWidget">＋ ${t('widgetAddBtn')}</button></div></div>`;
  }

  function bindWidgetSettingsCard(body, rerender) {
    if (!$('btnAddWidget')) return;
    const s = global.BN_STORAGE.getState().settings;
    const w = global.BN_WIDGETS.getSettings();
    const save = () => { s.widget = w; s.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); global.BN_WIDGETS.syncNow(true); };
    body.querySelectorAll('[data-wtheme]').forEach((b) => b.addEventListener('click', () => { w.theme = b.getAttribute('data-wtheme'); save(); rerender(); }));
    $('widgetOpacityRange').addEventListener('input', (e) => { w.opacity = Number(e.target.value); $('widgetOpacityVal').textContent = Math.round(w.opacity * 100) + '%'; save(); });
    $('widgetFontRange').addEventListener('input', (e) => { w.fontSize = Number(e.target.value); $('widgetFontVal').textContent = w.fontSize + 'px'; save(); });
    $('chkWidgetTitle').addEventListener('change', (e) => { w.showTitle = e.target.checked; save(); });
    $('btnAddWidget').addEventListener('click', () => openWidgetNotePicker((noteId) => addActiveNoteAsWidget(noteId)));
  }

  function renderSettingsGeneral(body) {
    const s = global.BN_STORAGE.getState().settings;
    const isDesk = !!global.BN_BRIDGE.isDesktop;
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div class="setting-label">${t('themeLabel')}</div><div class="segmented">${['system', 'light', 'dark', 'oled'].map((th) => `<button type="button" class="${s.theme === th ? 'active' : ''}" data-theme-pick="${th}">${t('theme' + th[0].toUpperCase() + th.slice(1))}</button>`).join('')}</div></div><div class="setting-row"><div class="setting-label">${t('languageLabel')}</div><div class="segmented"><button type="button" class="${s.language === 'en' ? 'active' : ''}" data-lang-pick="en">English (EN)</button><button type="button" class="${s.language === 'tr' ? 'active' : ''}" data-lang-pick="tr">Türkçe (TR)</button></div></div><div class="setting-row"><div class="setting-label">${t('animLabel')}</div><div class="segmented">${['full', 'subtle', 'off'].map((a) => `<button type="button" class="${s.animationIntensity === a ? 'active' : ''}" data-anim-pick="${a}">${t('anim' + a[0].toUpperCase() + a.slice(1))}</button>`).join('')}</div></div></div>` +
      (isDesk ? `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('alwaysOnTopLabel')}</div><div class="setting-desc">${t('alwaysOnTopDesc')}</div></div><label class="toggle"><input id="chkAlwaysTop" type="checkbox" ${s.alwaysOnTop ? 'checked' : ''} /><span class="toggle-track"></span></label></div></div>` : '') +
      renderWidgetSettingsCard();
    bindWidgetSettingsCard(body, () => renderSettingsGeneral(body));
    body.querySelectorAll('[data-theme-pick]').forEach((b) => b.addEventListener('click', () => { s.theme = b.getAttribute('data-theme-pick'); s.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyTheme(); renderSettingsGeneral(body); }));
    body.querySelectorAll('[data-lang-pick]').forEach((b) => b.addEventListener('click', () => { s.language = b.getAttribute('data-lang-pick'); s.updatedAt = new Date().toISOString(); global.BN_I18N.setLanguage(s.language); global.BN_STORAGE.persist(); applyStaticLocale(); renderSidebar(); renderInlineTagBar(); renderSettingsModal(); }));
    body.querySelectorAll('[data-anim-pick]').forEach((b) => b.addEventListener('click', () => { s.animationIntensity = b.getAttribute('data-anim-pick'); s.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyAllAppearance(); renderSettingsGeneral(body); }));
    if ($('chkAlwaysTop')) $('chkAlwaysTop').addEventListener('change', (e) => { s.alwaysOnTop = e.target.checked; global.BN_STORAGE.persist(); global.BN_BRIDGE.setAlwaysOnTop(s.alwaysOnTop); });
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
      </div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('hotkeyLabel')}</div><div class="setting-desc">${t('hotkeyDesc')}</div></div><button type="button" id="btnHotkeyRecorder" class="hotkey-recorder">${global.BN_SEARCH.escapeHtml(s.globalHotkey || 'Alt+Space')}</button></div><div id="hotkeyStatusMsg" class="setting-desc">${global.BN_BRIDGE.isDesktop ? '' : t('hotkeyDesktopOnly')}</div></div>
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
    if (global.BN_BRIDGE.isDesktop) return 'http://127.0.0.1 (Loopback PKCE)';
    if (global.BN_BRIDGE.isAndroid) return 'bytenotes://oauth/callback';
    return (window.location.origin && window.location.origin !== 'null')
      ? (window.location.origin + window.location.pathname)
      : 'https://egegurkan.github.io/ByteNotes/';
  }

  function renderSettingsSync(body) {
    const state = global.BN_STORAGE.getState(), s = state.settings, isSync = state.mode === 'sync', connected = !!state.google.accessToken;
    const lp = state.localProfile || { name: '', email: '' };
    const liveUri = getLiveRedirectUri();
    const g = state.google;
    const displayName = g.name || lp.name || 'Google Account';
    const initials = displayName.slice(0, 2).toUpperCase();
    const safePicture = (typeof g.picture === 'string' && g.picture.startsWith('https://')) ? g.picture : '';
    const avatarHtml = safePicture
      ? `<img class="profile-avatar" src="${global.BN_SEARCH.escapeHtml(safePicture)}" alt="" referrerpolicy="no-referrer" />`
      : `<div class="profile-avatar">${global.BN_SEARCH.escapeHtml(initials)}</div>`;

    const profileBlock = connected
      ? `<div class="profile-card">
          <div class="profile-card-left">${avatarHtml}<div><div class="profile-name">${global.BN_SEARCH.escapeHtml(displayName)}</div><div class="profile-email">${global.BN_SEARCH.escapeHtml(g.email || t('googleConnected'))}</div><div class="setting-desc">${t('accountPrivateStorage')}</div></div></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${g.spreadsheetId ? `<a class="bn-btn sm" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(g.spreadsheetId)}" target="_blank" rel="noopener">${t('accountOpenSheetBtn')}</a>` : ''}
            <button type="button" class="bn-btn sm" id="btnGoogleSwitch">${t('accountSwitchBtn')}</button>
            <button type="button" class="bn-btn danger sm" id="btnGoogleSignOut">${t('googleSignOut')}</button>
          </div>
        </div>`
      : `<div style="display:flex;flex-direction:column;gap:8px;">
          <div class="setting-row"><input id="syncClientIdInput" class="bn-input mono" style="flex:1;" placeholder="${t('obGoogleClientId')}" value="${global.BN_SEARCH.escapeHtml(g.clientId || '')}" /><button type="button" class="bn-btn primary sm" id="btnGoogleSignIn">${t('accountGoogleCta')}</button></div>
          <input id="syncClientSecretInput" class="bn-input mono" type="password" placeholder="${t('obGoogleClientSecret')}" value="${global.BN_SEARCH.escapeHtml(g.clientSecret || '')}" />
          <div><div class="setting-desc" style="margin-bottom:4px;">${t('accountRedirectLabel')}</div><div class="uri-copy-row"><input id="liveRedirectUriInput" class="bn-input mono" readonly value="${global.BN_SEARCH.escapeHtml(liveUri)}" /><button type="button" class="bn-btn sm" id="btnCopyRedirectUri">${t('accountCopyUri')}</button></div></div>
        </div>`;

    body.innerHTML = `<div class="setting-card">
        <div class="setting-row"><div><div class="setting-label">${t('accountSectionTitle')} · <strong>${isSync ? t('modeSync') : t('modeLocal')}</strong></div><div class="setting-desc">${connected ? t('googleConnected') : t('googleDisconnected')}</div></div><button type="button" class="bn-btn" id="btnSwitchMode">${isSync ? t('switchToLocal') : t('switchToSync')}</button></div>
        ${profileBlock}
      </div>
      ${!connected ? `<div class="setting-card"><div><div class="setting-label">${t('accountLocalProfileTitle')}</div><div class="setting-desc">${t('accountLocalProfileDesc')}</div></div><div class="setting-row"><input id="localProfName" class="bn-input" style="flex:1;" placeholder="${t('accountLocalNamePh')}" value="${global.BN_SEARCH.escapeHtml(lp.name || '')}" /><input id="localProfEmail" class="bn-input" style="flex:1;" placeholder="${t('accountLocalEmailPh')}" value="${global.BN_SEARCH.escapeHtml(lp.email || '')}" /><button type="button" class="bn-btn sm" id="btnSaveLocalProf">${t('accountLocalSaveBtn')}</button></div></div>` : ''}
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('syncAfterEditLabel')}</div><div class="setting-desc">${t('syncAfterEditDesc')}</div></div><label class="toggle"><input id="chkSyncAfterEdit" type="checkbox" ${s.syncAfterEdit ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div class="setting-label">${t('debounceLabel')}</div><input id="numDebounce" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncDebounceSec}" /></div><div class="setting-row"><div><div class="setting-label">${t('periodicSyncLabel')}</div><div class="setting-desc">${t('periodicSyncDesc')}</div></div><input id="numInterval" class="bn-input mono" type="number" min="0" max="60" style="width:82px;" value="${s.syncIntervalMin}" /></div><div class="setting-row"><div><div class="setting-label">${t('popupDurationLabel')}</div><div class="setting-desc">${t('popupDurationDesc')}</div></div><input id="numPopupSec" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncErrorPopupSec}" /></div><div class="setting-row" style="justify-content:flex-end;"><button type="button" class="bn-btn primary sm" id="btnManualSyncNow">${t('tooltipSync')}</button></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">🧩 ${t('pluginsTitle')}</div><div class="setting-desc">${t('pluginsSettingsDesc')}</div></div><button type="button" class="bn-btn sm" id="btnOpenPluginsFromSettings">${t('pluginsOpenBtn')}</button></div></div>`;

    $('btnSwitchMode').addEventListener('click', () => {
      if (isSync) {
        openConfirmDialog({
          title: t('switchLocalTitle'), body: t('switchLocalBody'),
          buttons: [
            { label: t('cancel') },
            { label: t('switchLocalNoSave'), variant: 'danger', onClick: () => { state.mode = 'local'; state.notes = state.notes.filter((n) => n.isLocalOnly || n.localFilePath); if (!state.notes.length) global.BN_STORAGE.createNote({ title: '', content: '', select: true }); global.BN_BRIDGE.clearSyncTempCache(); global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSidebar(); loadActiveNoteIntoEditor(true); renderSettingsSync(body); } },
            { label: t('switchLocalSave'), variant: 'primary', onClick: () => { state.mode = 'local'; global.BN_BRIDGE.clearSyncTempCache(); global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSidebar(); renderInlineTagBar(); renderSettingsSync(body); } }
          ]
        });
      } else {
        if (!state.google.accessToken) { closeModal('settingsModal'); openOnboardingModal('google_sync'); }
        else { state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); runFullSync(true); }
      }
    });
    if ($('btnGoogleSignIn')) $('btnGoogleSignIn').addEventListener('click', async () => { try { await global.BN_GOOGLE_SYNC.signIn($('syncClientIdInput').value.trim(), '', $('syncClientSecretInput').value.trim()); state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); runFullSync(true); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleSwitch')) $('btnGoogleSwitch').addEventListener('click', async () => { try { await global.BN_GOOGLE_SYNC.signIn(g.clientId, '', g.clientSecret, 'select_account consent'); state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); runFullSync(true); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleSignOut')) $('btnGoogleSignOut').addEventListener('click', () => { global.BN_GOOGLE_SYNC.signOut(); updateSyncStatusUI(); renderSettingsSync(body); });
    if ($('btnCopyRedirectUri')) $('btnCopyRedirectUri').addEventListener('click', async () => { try { await navigator.clipboard.writeText(liveUri); showMiniPopup(t('appName'), t('copiedToast'), 'info'); } catch (_) {} });
    if ($('btnSaveLocalProf')) $('btnSaveLocalProf').addEventListener('click', () => { state.localProfile = { name: $('localProfName').value.trim(), email: $('localProfEmail').value.trim() }; global.BN_STORAGE.persist(true); showMiniPopup(t('appName'), t('accountLocalSavedToast'), 'info'); });
    $('chkSyncAfterEdit').addEventListener('change', (e) => { s.syncAfterEdit = e.target.checked; global.BN_STORAGE.persist(); });
    $('numDebounce').addEventListener('change', (e) => { s.syncDebounceSec = Math.max(1, Number(e.target.value) || 5); global.BN_STORAGE.persist(); });
    $('numInterval').addEventListener('change', (e) => { s.syncIntervalMin = Math.max(0, Number(e.target.value) || 0); global.BN_STORAGE.persist(); restartPeriodicSync(); });
    $('numPopupSec').addEventListener('change', (e) => { s.syncErrorPopupSec = Math.max(1, Number(e.target.value) || 5); global.BN_STORAGE.persist(); });
    $('btnManualSyncNow').addEventListener('click', () => runFullSync(true));
    $('btnOpenPluginsFromSettings').addEventListener('click', () => { closeModal('settingsModal'); openPluginsModal(); });
  }

  function renderSettingsData(body) {
    const trash = global.BN_STORAGE.getTrashNotes();
    body.innerHTML = `<div class="setting-card"><div class="setting-label">${t('exportTitle')}</div><div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="bn-btn sm" data-export="json">${t('exportJson')}</button><button type="button" class="bn-btn sm" data-export="md">${t('exportMd')}</button><button type="button" class="bn-btn sm" data-export="csv">${t('exportCsv')}</button><button type="button" class="bn-btn sm" id="btnDataImport">${t('importNowBtn')}</button></div></div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('trashTitle')} (${trash.length})</div>${trash.length ? `<button type="button" class="bn-btn danger sm" id="btnEmptyTrash">${t('emptyTrash')}</button>` : ''}</div>${trash.length === 0 ? `<div class="setting-desc">${t('trashEmpty')}</div>` : trash.map((tn) => `<div class="setting-row"><span>${global.BN_SEARCH.escapeHtml(tn.title || t('untitled'))}</span><div style="display:flex;gap:6px;"><button type="button" class="bn-btn sm" data-restore-trash="${tn.id}">${t('restoreNote')}</button><button type="button" class="bn-btn danger sm" data-del-trash="${tn.id}">${t('deleteForever')}</button></div></div>`).join('')}</div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('resetAppTitle')}</div><div class="setting-desc">${t('resetAppDesc')}</div></div><button type="button" class="bn-btn danger sm" id="btnResetAllData">${t('resetAppBtn')}</button></div></div>`;
    body.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => { const exp = global.BN_STORAGE.exportAll(b.getAttribute('data-export')); downloadFile(exp.filename, exp.content, exp.mime); }));
    $('btnDataImport').addEventListener('click', () => { pendingImportService = ''; $('importFileInput').accept = '.md,.txt,.json,.html,.htm,.mht,.rtf,.csv,.jex,.enex'; $('importFileInput').click(); });
    body.querySelectorAll('[data-restore-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.restoreNote(b.getAttribute('data-restore-trash')); renderSidebar(); renderSettingsData(body); }));
    body.querySelectorAll('[data-del-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.deleteNoteForever(b.getAttribute('data-del-trash')); renderSettingsData(body); }));
    if ($('btnEmptyTrash')) $('btnEmptyTrash').addEventListener('click', () => { global.BN_STORAGE.emptyTrash(); renderSettingsData(body); });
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
