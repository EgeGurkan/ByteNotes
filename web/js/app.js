/* ==========================================================================
   Byte Notes — Main Application Controller
   ========================================================================== */
(function (global) {
  'use strict';

  const FONT_PRESETS = [
    { label: 'Inter / UI Sans', value: "'Inter', 'Segoe UI Variable Text', 'Segoe UI', sans-serif" },
    { label: 'JetBrains Mono', value: "'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace" },
    { label: 'Cascadia Code', value: "'Cascadia Code', 'Fira Code', monospace" },
    { label: 'Newsreader / Serif', value: "'Newsreader', 'Georgia', serif" },
    { label: 'System Sans', value: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }
  ];
  const COLOR_PRESETS = ['auto', '#1b1f24', '#2a241d', '#e8edf4', '#63b3ff', '#4ade80', '#f59e0b', '#f472b6'];

  let searchQuery = '', editSyncTimer = null, periodicSyncTimer = null, popupTimer = null;
  let settingsTab = 'appearance', styleScope = 'global', pendingImportService = '', isSyncing = false, recordingHotkey = false;

  const $ = (id) => document.getElementById(id);
  const t = (key, vars) => global.BN_I18N.t(key, vars);

  async function bootstrap() {
    await global.BN_STORAGE.init();
    const state = global.BN_STORAGE.getState();
    global.BN_I18N.setLanguage(state.settings.language || 'en');
    global.BN_EDITOR.init({ onChange: handleContentEdit });
    bindCoreEvents();
    bindHostEvents();
    initDesktopResizeGrips();
    applyAllAppearance();
    applyDesktopPreferences();
    renderSidebar();
    loadActiveNoteIntoEditor(false);
    restartPeriodicSync();
    if (!state.onboarded) openOnboardingModal('choose');
  }

  function bindCoreEvents() {
    $('btnWinClose').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('close'); else toggleSidebar(); });
    $('btnWinMin').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('minimize'); });
    $('btnWinMax').addEventListener('click', () => { if (global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('maximize'); else toggleSidebar(); });
    $('sidebarDragArea').addEventListener('mousedown', (e) => { if (!e.target.closest('button') && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('drag'); });
    $('canvasTopbar').addEventListener('mousedown', (e) => { if (!e.target.closest('button') && !e.target.closest('.editor-search-bar') && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.windowAction('drag'); });

    $('btnPlugins').addEventListener('click', openPluginsModal);
    $('btnNavBack').addEventListener('click', () => { if (global.BN_STORAGE.goBack()) { renderSidebar(); loadActiveNoteIntoEditor(true); } });
    $('btnNavForward').addEventListener('click', () => { if (global.BN_STORAGE.goForward()) { renderSidebar(); loadActiveNoteIntoEditor(true); } });
    $('btnSyncNow').addEventListener('click', () => runFullSync(true));
    $('btnSettings').addEventListener('click', () => openSettingsModal('appearance'));
    $('syncStatusPill').addEventListener('click', () => openSettingsModal('sync'));
    $('byteBadge').addEventListener('click', openCommandPalette);
    $('zenRevealBtn').addEventListener('click', toggleSidebar);
    $('btnToggleSidebar').addEventListener('click', toggleSidebar);

    $('btnNotePin').addEventListener('click', () => { const n = global.BN_STORAGE.getActiveNote(); if (!n) return; global.BN_STORAGE.updateNote(n.id, { pinned: !n.pinned }); renderSidebar(); updateCanvasChips(); scheduleEditSync(); });
    $('btnNoteStyle').addEventListener('click', () => { styleScope = 'note'; openSettingsModal('appearance'); });
    $('btnNoteSnapshot').addEventListener('click', () => { const n = global.BN_STORAGE.getActiveNote(); if (!n) return; global.BN_STORAGE.saveSnapshot(n.id); showMiniPopup(t('appName'), t('snapshotSaved'), 'info'); });
    $('btnNoteDelete').addEventListener('click', () => { const n = global.BN_STORAGE.getActiveNote(); if (!n) return; global.BN_STORAGE.moveNoteToTrash(n.id); renderSidebar(); loadActiveNoteIntoEditor(true); showMiniPopup(t('appName'), t('noteMovedTrash'), 'info'); scheduleEditSync(); });
    $('btnNoteFolder').addEventListener('click', () => openFolderPickerDialog());

    $('noteTitleInput').addEventListener('input', (e) => { const n = global.BN_STORAGE.getActiveNote(); if (!n) return; global.BN_STORAGE.updateNote(n.id, { title: e.target.value }); renderSidebar(); scheduleEditSync(); });

    const searchInput = $('sidebarSearchInput'), clearBtn = $('btnSearchClear');
    searchInput.addEventListener('input', () => { searchQuery = searchInput.value; clearBtn.classList.toggle('visible', !!searchQuery.trim()); renderSidebar(); global.BN_EDITOR.setSearchHighlight(searchQuery); });
    clearBtn.addEventListener('click', () => { searchInput.value = ''; searchQuery = ''; clearBtn.classList.remove('visible'); renderSidebar(); global.BN_EDITOR.setSearchHighlight(''); });

    $('importFileInput').addEventListener('change', async (e) => {
      const files = e.target.files; if (!files || !files.length) return;
      const parsed = await global.BN_PARSERS.parseFiles(files, pendingImportService);
      let count = 0;
      parsed.forEach((item) => { global.BN_STORAGE.createNote({ title: item.title, content: item.content, folder: item.folder || 'Imported', createdAt: item.createdAt, updatedAt: item.updatedAt, select: count === 0 }); count++; });
      e.target.value = ''; renderSidebar(); loadActiveNoteIntoEditor(true);
      showMiniPopup(t('appName'), t('obImportedCount', { count }), 'info');
      const statusEl = document.getElementById('obImportStatus'); if (statusEl) statusEl.textContent = t('obImportedCount', { count });
    });

    $('btnSyncPopupClose').addEventListener('click', hideMiniPopup);
    ['settingsModal', 'pluginsModal', 'confirmModal'].forEach((mid) => {
      $(mid).addEventListener('click', (ev) => { if (ev.target === $(mid)) { if (mid === 'settingsModal') recordingHotkey = false; closeModal(mid); } });
    });

    window.addEventListener('keydown', handleGlobalKeyDown);
    if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (global.BN_STORAGE.getState().settings.theme === 'system') applyTheme(); });
  }

  function bindHostEvents() {
    global.BN_BRIDGE.onHostEvent('trayNewNote', () => createAndOpenNewNote());
    global.BN_BRIDGE.onHostEvent('traySyncNow', () => runFullSync(true));
    global.BN_BRIDGE.onHostEvent('trayOpenSettings', () => openSettingsModal('appearance'));
    global.BN_BRIDGE.onHostEvent('androidBack', () => {
      for (const id of ['confirmModal', 'commandModal', 'pluginsModal', 'settingsModal', 'onboardingModal']) { if ($(id).classList.contains('open')) { closeModal(id); return; } }
      if (!global.BN_STORAGE.getState().sidebarCollapsed && window.innerWidth <= 720) toggleSidebar();
    });
    global.BN_BRIDGE.onHostEvent('oauthCallback', (payload) => {
      try {
        const rawUrl = (payload && payload.url) || '';
        const hashIdx = rawUrl.indexOf('#'), queryIdx = rawUrl.indexOf('?');
        const paramStr = hashIdx !== -1 ? rawUrl.slice(hashIdx + 1) : queryIdx !== -1 ? rawUrl.slice(queryIdx + 1) : '';
        const params = new URLSearchParams(paramStr);
        const token = params.get('access_token'), exp = Number(params.get('expires_in')) || 3500;
        if (token) {
          const state = global.BN_STORAGE.getState();
          state.google.accessToken = token; state.google.tokenExpiry = Date.now() + exp * 1000;
          state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true);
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

  function openFolderPickerDialog() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    const folders = Array.from(new Set(['Personal', 'Work', 'Code'].concat(global.BN_STORAGE.getFolders())));
    const host = $('confirmModal');
    host.innerHTML = `<div class="modal-dialog compact"><div class="modal-header"><h3 class="modal-title">${global.BN_SEARCH.escapeHtml(t('folderModalTitle'))}</h3><button type="button" class="icon-btn" id="btnCloseFolderDlg">✕</button></div><div class="modal-body"><div style="display:flex;flex-wrap:wrap;gap:6px;">${folders.map((f) => `<button type="button" class="bn-btn sm ${note.folder === f ? 'primary' : ''}" data-pick-folder="${global.BN_SEARCH.escapeHtml(f)}">${global.BN_SEARCH.escapeHtml(f)}</button>`).join('')}</div><div style="display:flex;gap:8px;margin-top:6px;"><input id="newFolderNameInput" class="bn-input" style="flex:1;" placeholder="${global.BN_SEARCH.escapeHtml(t('folderNamePlaceholder'))}" /><button type="button" class="bn-btn primary sm" id="btnCreateFolder">${global.BN_SEARCH.escapeHtml(t('newFolder'))}</button></div></div></div>`;
    const moveTo = (name) => { const clean = (name || '').trim(); if (!clean) return; global.BN_STORAGE.updateNote(note.id, { folder: clean }); renderSidebar(); updateCanvasChips(); scheduleEditSync(); closeModal('confirmModal'); };
    $('btnCloseFolderDlg').addEventListener('click', () => closeModal('confirmModal'));
    host.querySelectorAll('[data-pick-folder]').forEach((b) => b.addEventListener('click', () => moveTo(b.getAttribute('data-pick-folder'))));
    $('btnCreateFolder').addEventListener('click', () => moveTo($('newFolderNameInput').value));
    $('newFolderNameInput').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') moveTo($('newFolderNameInput').value); });
    openModal('confirmModal'); setTimeout(() => $('newFolderNameInput').focus(), 40);
  }

  function handleGlobalKeyDown(e) {
    if (recordingHotkey) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCommandPalette(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); toggleSidebar(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); createAndOpenNewNote(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); openSettingsModal('appearance'); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); if (global.BN_STORAGE.getState().sidebarCollapsed) toggleSidebar(); $('sidebarSearchInput').focus(); $('sidebarSearchInput').select(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); global.BN_STORAGE.persist(true); runFullSync(true); }
    else if (e.key === 'Escape') ['confirmModal', 'commandModal', 'pluginsModal', 'settingsModal'].forEach(closeModal);
  }

  function resolveTheme(pref) { return pref === 'system' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : (pref || 'dark'); }
  function applyTheme() { const resolved = resolveTheme(global.BN_STORAGE.getState().settings.theme); document.documentElement.setAttribute('data-theme', resolved); global.BN_BRIDGE.setBackdrop(global.BN_STORAGE.getEffectiveStyle().bgStyle, resolved); }

  function applyCanvasStyle() {
    const state = global.BN_STORAGE.getState(), eff = global.BN_STORAGE.getEffectiveStyle(), pane = $('canvasPane'), root = document.documentElement;
    pane.setAttribute('data-bg', eff.bgStyle || 'white');
    root.style.setProperty('--canvas-font', eff.fontFamily); root.style.setProperty('--canvas-font-size', (eff.fontSize || 16) + 'px');
    root.style.setProperty('--canvas-line-height', String(eff.lineHeight || 1.72)); root.style.setProperty('--canvas-max-width', (eff.maxWidth || 780) + 'px');
    root.style.setProperty('--acrylic-blur', (eff.acrylicBlur != null ? eff.acrylicBlur : 28) + 'px'); root.style.setProperty('--acrylic-opacity', String(eff.acrylicOpacity != null ? eff.acrylicOpacity : 0.62));
    if (eff.fontColor && eff.fontColor !== 'auto') pane.style.setProperty('--canvas-text', eff.fontColor); else pane.style.removeProperty('--canvas-text');
    global.BN_BRIDGE.setBackdrop(eff.bgStyle || 'white', resolveTheme(state.settings.theme));
    global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition();
  }

  function applyAllAppearance() {
    const state = global.BN_STORAGE.getState();
    document.body.classList.remove('anim-full', 'anim-subtle', 'anim-off'); document.body.classList.add('anim-' + (state.settings.animationIntensity || 'full'));
    $('appShell').classList.toggle('sidebar-collapsed', !!state.sidebarCollapsed);
    global.BN_EDITOR.setHexGutterVisible(!!state.settings.hexGutter);
    applyTheme(); applyCanvasStyle(); applyStaticLocale();
  }

  function applyStaticLocale() {
    $('sidebarSearchInput').placeholder = t('searchPlaceholder'); $('noteTitleInput').placeholder = t('untitled'); $('noteContentInput').placeholder = t('editorPlaceholder');
    $('btnPlugins').title = t('tooltipPlugins'); $('btnNavBack').title = t('tooltipBack'); $('btnNavForward').title = t('tooltipForward');
    $('btnSyncNow').title = t('tooltipSync'); $('btnSettings').title = t('tooltipSettings'); $('zenRevealBtn').title = t('tooltipSidebar');
    $('btnToggleSidebar').title = t('tooltipSidebar'); $('btnNoteStyle').title = t('tooltipNoteStyle'); $('btnNoteSnapshot').title = t('tooltipSnapshot');
    $('btnNoteDelete').title = t('tooltipDelete'); $('byteBadge').title = t('tooltipCommand');
    $('btnWinClose').title = t('winClose'); $('btnWinMin').title = t('winMin'); $('btnWinMax').title = t('winMax');
    updateSyncStatusUI(); updateCanvasChips();
    global.BN_BRIDGE.updateTrayLocale({ showHide: t('trayShowHide'), newNote: t('trayNewNote'), syncNow: t('traySyncNow'), settings: t('traySettings'), exit: t('trayExit') });
  }

  function applyDesktopPreferences() {
    const s = global.BN_STORAGE.getState().settings;
    global.BN_BRIDGE.setTrayEnabled(s.systemTray); global.BN_BRIDGE.setAlwaysOnTop(s.alwaysOnTop);
    if (s.globalHotkey) global.BN_BRIDGE.setGlobalHotkey(s.globalHotkey).catch(() => {});
  }

  function toggleSidebar() {
    const state = global.BN_STORAGE.getState(); state.sidebarCollapsed = !state.sidebarCollapsed;
    $('appShell').classList.toggle('sidebar-collapsed', state.sidebarCollapsed); global.BN_STORAGE.persist();
    setTimeout(() => { global.BN_EDITOR.autoResize(); global.BN_EDITOR.updateCaretPosition(); }, 260);
  }

  function renderSidebar() {
    const state = global.BN_STORAGE.getState(), listEl = $('sidebarNotesList');
    const results = global.BN_SEARCH.searchNotes(global.BN_STORAGE.getActiveNotes(), searchQuery);
    const grouped = new Map();
    if (!searchQuery.trim()) global.BN_STORAGE.getFolders().forEach((f) => grouped.set(f, []));
    results.forEach((r) => { const f = r.note.folder || 'Personal'; if (!grouped.has(f)) grouped.set(f, []); grouped.get(f).push(r); });
    let html = '';
    grouped.forEach((items, folder) => {
      items.sort((a, b) => (b.note.pinned ? 1 : 0) - (a.note.pinned ? 1 : 0) || (Date.parse(b.note.updatedAt) || 0) - (Date.parse(a.note.updatedAt) || 0));
      const collapsed = !searchQuery.trim() && !!state.collapsedFolders[folder];
      html += `<div class="folder-group ${collapsed ? 'collapsed' : ''}" data-folder="${global.BN_SEARCH.escapeHtml(folder)}"><div class="folder-header" data-toggle-folder="${global.BN_SEARCH.escapeHtml(folder)}"><div class="folder-header-left"><svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg><span>${global.BN_SEARCH.escapeHtml(folder)}</span></div><span class="folder-count">${items.length}</span></div><div class="folder-notes">`;
      items.forEach(({ note, snippetHtml }) => {
        const active = note.id === state.activeNoteId;
        const titleHtml = global.BN_SEARCH.highlightHtml(note.title && note.title.trim() ? note.title : t('untitled'), searchQuery);
        const prov = note.sourceProvider ? global.BN_PLUGINS.getProviderMeta(note.sourceProvider) : null;
        html += `<div class="note-item ${active ? 'active' : ''}" data-note-id="${note.id}"><div class="note-item-row"><span class="note-item-title">${titleHtml}</span><span class="note-item-meta">${note.pinned ? '<span class="pin-dot">★</span>' : ''}${prov ? `<span class="provider-badge">${prov.badge}</span>` : ''}</span></div>${snippetHtml ? `<div class="note-item-snippet">${snippetHtml}</div>` : ''}</div>`;
      });
      html += `</div></div>`;
    });
    html += `<button id="btnSidebarNewNote" class="new-note-btn" type="button"><span>+</span><span>${t('newNote')}</span></button>`;
    listEl.innerHTML = html;
    listEl.querySelectorAll('[data-toggle-folder]').forEach((el) => el.addEventListener('click', () => { const f = el.getAttribute('data-toggle-folder'); state.collapsedFolders[f] = !state.collapsedFolders[f]; global.BN_STORAGE.persist(); renderSidebar(); }));
    listEl.querySelectorAll('[data-note-id]').forEach((el) => el.addEventListener('click', () => { global.BN_STORAGE.selectNote(el.getAttribute('data-note-id'), true); renderSidebar(); loadActiveNoteIntoEditor(true); if (window.innerWidth <= 720 && !state.sidebarCollapsed) toggleSidebar(); }));
    if ($('btnSidebarNewNote')) $('btnSidebarNewNote').addEventListener('click', createAndOpenNewNote);
    $('btnNavBack').disabled = !global.BN_STORAGE.canGoBack(); $('btnNavForward').disabled = !global.BN_STORAGE.canGoForward();
  }

  function createAndOpenNewNote() { global.BN_STORAGE.createNote({ title: '', content: '', folder: 'Personal', select: true }); renderSidebar(); loadActiveNoteIntoEditor(true); $('noteTitleInput').focus(); scheduleEditSync(); }

  function loadActiveNoteIntoEditor(animate) {
    const note = global.BN_STORAGE.getActiveNote(), scroll = $('editorScroll');
    const apply = () => { $('noteTitleInput').value = note ? (note.title || '') : ''; global.BN_EDITOR.loadValue(note ? (note.content || '') : '', searchQuery); applyCanvasStyle(); updateCanvasChips(); };
    if (animate && !document.body.classList.contains('anim-off')) { scroll.classList.add('note-switching'); setTimeout(() => { apply(); scroll.classList.remove('note-switching'); }, 110); } else apply();
  }

  function updateCanvasChips() {
    const note = global.BN_STORAGE.getActiveNote(); if (!note) return;
    $('btnNoteFolder').textContent = note.folder || 'Personal';
    const pinBtn = $('btnNotePin'); pinBtn.textContent = note.pinned ? '★' : '☆'; pinBtn.classList.toggle('active', !!note.pinned); pinBtn.title = note.pinned ? t('tooltipUnpin') : t('tooltipPin');
    const provChip = $('activeProviderChip');
    if (note.sourceProvider) { const meta = global.BN_PLUGINS.getProviderMeta(note.sourceProvider); provChip.textContent = meta ? meta.name : note.sourceProvider; provChip.style.display = 'inline-flex'; } else provChip.style.display = 'none';
  }

  function handleContentEdit(newValue) { const n = global.BN_STORAGE.getActiveNote(); if (!n) return; global.BN_STORAGE.updateNote(n.id, { content: newValue }); scheduleEditSync(); }

  function updateSyncStatusUI(stateOverride) {
    const state = global.BN_STORAGE.getState(), mode = stateOverride || (isSyncing ? 'syncing' : state.mode === 'sync' ? 'synced' : 'local');
    $('syncStatusDot').className = 'status-dot ' + mode;
    $('syncStatusLabel').textContent = mode === 'syncing' ? t('modeSyncing') : mode === 'error' ? t('modeSyncError') : mode === 'synced' ? t('modeSync') : t('modeLocal');
  }

  function scheduleEditSync() {
    const state = global.BN_STORAGE.getState(); if (!state.settings.syncAfterEdit) return;
    const note = global.BN_STORAGE.getActiveNote(); if (state.mode !== 'sync' && !(note && note.sourceProvider)) return;
    if (editSyncTimer) clearTimeout(editSyncTimer);
    editSyncTimer = setTimeout(() => runFullSync(false), Math.max(500, (Number(state.settings.syncDebounceSec) || 2) * 1000));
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
      if (active && active.sourceProvider) await global.BN_PLUGINS.pushExternalNote(active);
      if (state.mode === 'sync') {
        const res = await global.BN_GOOGLE_SYNC.syncNow();
        if (res && res.settingsPulled) { global.BN_I18N.setLanguage(state.settings.language || 'en'); applyAllAppearance(); restartPeriodicSync(); }
        renderSidebar();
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

  function openOnboardingModal(step) {
    const state = global.BN_STORAGE.getState(), host = $('onboardingModal');
    if (step === 'choose') {
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obTitle')}</h2><p class="modal-subtitle">${t('obSubtitle')}</p></div><div class="segmented"><button type="button" class="${state.settings.language === 'en' ? 'active' : ''}" data-ob-lang="en">EN</button><button type="button" class="${state.settings.language === 'tr' ? 'active' : ''}" data-ob-lang="tr">TR</button></div></div><div class="modal-body"><div class="mode-cards"><button type="button" class="mode-card" id="obPickLocal"><div class="mode-card-title">💾 ${t('obLocalTitle')}</div><div class="mode-card-desc">${t('obLocalDesc')}</div></button><button type="button" class="mode-card" id="obPickSync"><div class="mode-card-title">☁️ ${t('obSyncTitle')}</div><div class="mode-card-desc">${t('obSyncDesc')}</div></button></div></div></div>`;
      host.querySelectorAll('[data-ob-lang]').forEach((b) => b.addEventListener('click', () => { state.settings.language = b.getAttribute('data-ob-lang'); global.BN_I18N.setLanguage(state.settings.language); applyStaticLocale(); openOnboardingModal('choose'); }));
      $('obPickLocal').addEventListener('click', () => openOnboardingModal('local_import'));
      $('obPickSync').addEventListener('click', () => openOnboardingModal('google_sync'));
      openModal('onboardingModal'); return;
    }
    if (step === 'local_import') {
      const pills = global.BN_PLUGINS.PROVIDERS.map((p) => `<button type="button" class="bn-btn sm" data-ob-import="${p.id}">${p.name}</button>`).join('');
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obImportTitle')}</h2><p class="modal-subtitle">${t('obImportDesc')}</p></div></div><div class="modal-body"><div class="setting-card"><div class="import-service-pills">${pills}</div><div id="obImportStatus" class="setting-desc"></div></div></div><div class="modal-footer"><button type="button" class="bn-btn" id="obBackBtn">${t('obBack')}</button><button type="button" class="bn-btn primary" id="obFinishLocalBtn">${t('obStartLocal')}</button></div></div>`;
      host.querySelectorAll('[data-ob-import]').forEach((b) => b.addEventListener('click', () => { const id = b.getAttribute('data-ob-import'), meta = global.BN_PLUGINS.getProviderMeta(id); pendingImportService = id; $('importFileInput').accept = (meta && meta.accept) || '*'; $('importFileInput').click(); }));
      $('obBackBtn').addEventListener('click', () => openOnboardingModal('choose'));
      $('obFinishLocalBtn').addEventListener('click', () => { state.mode = 'local'; state.onboarded = true; global.BN_STORAGE.persist(true); updateSyncStatusUI(); closeModal('onboardingModal'); });
      return;
    }
    if (step === 'google_sync') {
      host.innerHTML = `<div class="modal-dialog"><div class="modal-header"><div><h2 class="modal-title">${t('obGoogleConnect')}</h2><p class="modal-subtitle">${t('obGoogleClientHint')}</p></div></div><div class="modal-body"><div class="setting-card"><label class="setting-label">${t('obGoogleClientId')}</label><input id="obGoogleClientIdInput" class="bn-input mono" value="${global.BN_SEARCH.escapeHtml(state.google.clientId || '')}" placeholder="xxxx.apps.googleusercontent.com" /><label class="setting-label" style="margin-top:6px;">${t('obAccessToken')}</label><input id="obGoogleTokenInput" class="bn-input mono" type="password" placeholder="ya29...." /><div id="obGoogleErr" class="setting-desc" style="color:var(--danger);"></div></div></div><div class="modal-footer"><button type="button" class="bn-btn" id="obBackBtn">${t('obBack')}</button><button type="button" class="bn-btn" id="obSkipSyncBtn">${t('obSkip')}</button><button type="button" class="bn-btn primary" id="obConnectSyncBtn">${t('obContinueSync')}</button></div></div>`;
      $('obBackBtn').addEventListener('click', () => openOnboardingModal('choose'));
      $('obSkipSyncBtn').addEventListener('click', () => { state.mode = 'local'; state.onboarded = true; global.BN_STORAGE.persist(true); updateSyncStatusUI(); closeModal('onboardingModal'); });
      $('obConnectSyncBtn').addEventListener('click', async () => {
        $('obGoogleErr').textContent = '';
        try { await global.BN_GOOGLE_SYNC.signIn($('obGoogleClientIdInput').value.trim(), $('obGoogleTokenInput').value.trim()); state.mode = 'sync'; state.onboarded = true; global.BN_STORAGE.persist(true); closeModal('onboardingModal'); runFullSync(true); }
        catch (err) { $('obGoogleErr').textContent = err.message || String(err); }
      });
    }
  }

  function openSettingsModal(tab) { if (tab) settingsTab = tab; renderSettingsModal(); openModal('settingsModal'); }

  function renderSettingsModal() {
    const host = $('settingsModal');
    const tabs = [{ id: 'appearance', label: '🎨 ' + t('tabAppearance') }, { id: 'general', label: '✨ ' + t('tabGeneral') }, { id: 'desktop', label: '⌨️ ' + t('tabDesktop') }, { id: 'sync', label: '☁️ ' + t('tabSync') }, { id: 'data', label: '📦 ' + t('tabData') }];
    host.innerHTML = `<div class="modal-dialog wide"><div class="modal-header"><h2 class="modal-title">${t('settingsTitle')}</h2><button type="button" class="icon-btn" id="btnCloseSettings">✕</button></div><div class="settings-layout"><nav class="settings-nav">${tabs.map((tb) => `<button type="button" class="settings-nav-btn ${tb.id === settingsTab ? 'active' : ''}" data-stab="${tb.id}">${tb.label}</button>`).join('')}</nav><div class="settings-content" id="settingsTabBody"></div></div></div>`;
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
    const updateTargetStyle = (key, val, rerender) => {
      if (isNote) { global.BN_STORAGE.updateNote(note.id, { [key]: val }); scheduleEditSync(); }
      else { state.settings.globalStyle[key] = val; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); }
      applyCanvasStyle(); if (rerender !== false) renderSettingsAppearance(body);
    };
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('scopeLabel')}</div><div class="setting-desc">${isNote ? (note.title || t('untitled')) : t('scopeGlobal')}</div></div><div style="display:flex;gap:8px;align-items:center;"><div class="segmented"><button type="button" class="${!isNote ? 'active' : ''}" id="scopeGlobalBtn">${t('scopeGlobal')}</button><button type="button" class="${isNote ? 'active' : ''}" id="scopeNoteBtn">${t('scopeNote')}</button></div>${isNote ? `<button type="button" class="bn-btn sm" id="resetNoteStyleBtn">${t('resetToGlobal')}</button>` : ''}</div></div></div>
      <div class="setting-card"><div class="setting-label">${t('bgLabel')}</div><div class="bg-grid">${['paper', 'white', 'acrylic', 'black'].map((bg) => `<button type="button" class="bg-swatch ${curBg === bg ? 'active' : ''}" data-bg-pick="${bg}"><span class="bg-preview ${bg}"></span><span>${t('bg' + bg[0].toUpperCase() + bg.slice(1))}</span></button>`).join('')}</div></div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('fontFamilyLabel')}</div><select id="fontPresetSelect" class="bn-select">${FONT_PRESETS.map((f) => `<option value="${global.BN_SEARCH.escapeHtml(f.value)}" ${curFont === f.value ? 'selected' : ''}>${f.label}</option>`).join('')}</select></div><div class="setting-row"><input id="customFontInput" class="bn-input" style="flex:1;" placeholder="${t('customFontPlaceholder')}" value="${global.BN_SEARCH.escapeHtml(curFont)}" /><button type="button" class="bn-btn sm" id="applyCustomFontBtn">${t('save')}</button></div><div class="setting-row"><div class="setting-label">${t('fontColorLabel')}</div><div class="color-palette">${COLOR_PRESETS.map((c) => `<button type="button" class="color-dot ${curColor === c ? 'active' : ''}" data-color-pick="${c}" title="${c}" style="background:${c === 'auto' ? 'conic-gradient(#1b1f24 0 50%, #f8fafc 50% 100%)' : c};"></button>`).join('')}<input id="customColorPicker" type="color" value="${curColor && curColor.startsWith('#') ? curColor : '#63b3ff'}" style="width:28px;height:26px;border:none;background:transparent;cursor:pointer;" /></div></div></div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('fontSizeLabel')} (<span id="fontSizeVal">${curSize}px</span>)</div><input id="fontSizeRange" type="range" min="12" max="26" value="${curSize}" /></div><div class="setting-row"><div class="setting-label">${t('lineHeightLabel')} (<span id="lineHeightVal">${g.lineHeight}</span>)</div><input id="lineHeightRange" type="range" min="1.3" max="2.2" step="0.06" value="${g.lineHeight}" /></div><div class="setting-row"><div class="setting-label">${t('maxWidthLabel')} (<span id="maxWidthVal">${g.maxWidth}px</span>)</div><input id="maxWidthRange" type="range" min="540" max="1120" step="20" value="${g.maxWidth}" /></div><div class="setting-row"><div class="setting-label">${t('acrylicBlurLabel')} (<span id="acrylicBlurVal">${g.acrylicBlur}px</span>)</div><input id="acrylicBlurRange" type="range" min="8" max="48" value="${g.acrylicBlur}" /></div><div class="setting-row"><div class="setting-label">${t('acrylicOpacityLabel')} (<span id="acrylicOpacityVal">${Math.round(g.acrylicOpacity * 100)}%</span>)</div><input id="acrylicOpacityRange" type="range" min="0.2" max="0.92" step="0.04" value="${g.acrylicOpacity}" /></div></div>`;
    $('scopeGlobalBtn').addEventListener('click', () => { styleScope = 'global'; renderSettingsAppearance(body); });
    $('scopeNoteBtn').addEventListener('click', () => { styleScope = 'note'; renderSettingsAppearance(body); });
    if ($('resetNoteStyleBtn')) $('resetNoteStyleBtn').addEventListener('click', () => { global.BN_STORAGE.updateNote(note.id, { bgStyle: null, fontFamily: null, fontColor: null, fontSize: null }); applyCanvasStyle(); scheduleEditSync(); renderSettingsAppearance(body); });
    body.querySelectorAll('[data-bg-pick]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('bgStyle', b.getAttribute('data-bg-pick'))));
    $('fontPresetSelect').addEventListener('change', (e) => updateTargetStyle('fontFamily', e.target.value));
    $('applyCustomFontBtn').addEventListener('click', () => { const v = $('customFontInput').value.trim(); if (v) updateTargetStyle('fontFamily', v); });
    body.querySelectorAll('[data-color-pick]').forEach((b) => b.addEventListener('click', () => updateTargetStyle('fontColor', b.getAttribute('data-color-pick'))));
    $('customColorPicker').addEventListener('input', (e) => { body.querySelectorAll('[data-color-pick]').forEach((d) => d.classList.remove('active')); updateTargetStyle('fontColor', e.target.value, false); });
    $('fontSizeRange').addEventListener('input', (e) => { const v = Number(e.target.value); $('fontSizeVal').textContent = v + 'px'; updateTargetStyle('fontSize', v, false); });
    $('lineHeightRange').addEventListener('input', (e) => { g.lineHeight = Number(e.target.value); $('lineHeightVal').textContent = String(g.lineHeight); state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('maxWidthRange').addEventListener('input', (e) => { g.maxWidth = Number(e.target.value); $('maxWidthVal').textContent = g.maxWidth + 'px'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicBlurRange').addEventListener('input', (e) => { g.acrylicBlur = Number(e.target.value); $('acrylicBlurVal').textContent = g.acrylicBlur + 'px'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
    $('acrylicOpacityRange').addEventListener('input', (e) => { g.acrylicOpacity = Number(e.target.value); $('acrylicOpacityVal').textContent = Math.round(g.acrylicOpacity * 100) + '%'; state.settings.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyCanvasStyle(); });
  }

  function renderSettingsGeneral(body) {
    const s = global.BN_STORAGE.getState().settings;
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div class="setting-label">${t('themeLabel')}</div><div class="segmented">${['system', 'light', 'dark', 'oled'].map((th) => `<button type="button" class="${s.theme === th ? 'active' : ''}" data-theme-pick="${th}">${t('theme' + th[0].toUpperCase() + th.slice(1))}</button>`).join('')}</div></div><div class="setting-row"><div class="setting-label">${t('languageLabel')}</div><div class="segmented"><button type="button" class="${s.language === 'en' ? 'active' : ''}" data-lang-pick="en">English (EN)</button><button type="button" class="${s.language === 'tr' ? 'active' : ''}" data-lang-pick="tr">Türkçe (TR)</button></div></div><div class="setting-row"><div class="setting-label">${t('animLabel')}</div><div class="segmented">${['full', 'subtle', 'off'].map((a) => `<button type="button" class="${s.animationIntensity === a ? 'active' : ''}" data-anim-pick="${a}">${t('anim' + a[0].toUpperCase() + a.slice(1))}</button>`).join('')}</div></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('hexGutterLabel')}</div><div class="setting-desc">${t('hexGutterDesc')}</div></div><label class="toggle"><input id="chkHexGutter" type="checkbox" ${s.hexGutter ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div><div class="setting-label">${t('alwaysOnTopLabel')}</div><div class="setting-desc">${t('alwaysOnTopDesc')}</div></div><label class="toggle"><input id="chkAlwaysTop" type="checkbox" ${s.alwaysOnTop ? 'checked' : ''} /><span class="toggle-track"></span></label></div></div>`;
    body.querySelectorAll('[data-theme-pick]').forEach((b) => b.addEventListener('click', () => { s.theme = b.getAttribute('data-theme-pick'); s.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyTheme(); renderSettingsGeneral(body); }));
    body.querySelectorAll('[data-lang-pick]').forEach((b) => b.addEventListener('click', () => { s.language = b.getAttribute('data-lang-pick'); s.updatedAt = new Date().toISOString(); global.BN_I18N.setLanguage(s.language); global.BN_STORAGE.persist(); applyStaticLocale(); renderSidebar(); renderSettingsModal(); }));
    body.querySelectorAll('[data-anim-pick]').forEach((b) => b.addEventListener('click', () => { s.animationIntensity = b.getAttribute('data-anim-pick'); s.updatedAt = new Date().toISOString(); global.BN_STORAGE.persist(); applyAllAppearance(); renderSettingsGeneral(body); }));
    $('chkHexGutter').addEventListener('change', (e) => { s.hexGutter = e.target.checked; global.BN_STORAGE.persist(); global.BN_EDITOR.setHexGutterVisible(s.hexGutter); });
    $('chkAlwaysTop').addEventListener('change', (e) => { s.alwaysOnTop = e.target.checked; global.BN_STORAGE.persist(); global.BN_BRIDGE.setAlwaysOnTop(s.alwaysOnTop); });
  }

  function renderSettingsDesktop(body) {
    const s = global.BN_STORAGE.getState().settings;
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('trayLabel')}</div><div class="setting-desc">${t('trayDesc')}</div></div><label class="toggle"><input id="chkTray" type="checkbox" ${s.systemTray ? 'checked' : ''} /><span class="toggle-track"></span></label></div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('hotkeyLabel')}</div><div class="setting-desc">${t('hotkeyDesc')}</div></div><button type="button" id="btnHotkeyRecorder" class="hotkey-recorder">${global.BN_SEARCH.escapeHtml(s.globalHotkey || 'Alt+Space')}</button></div><div id="hotkeyStatusMsg" class="setting-desc">${global.BN_BRIDGE.isDesktop ? '' : t('hotkeyDesktopOnly')}</div></div>`;
    $('chkTray').addEventListener('change', (e) => { s.systemTray = e.target.checked; global.BN_STORAGE.persist(); global.BN_BRIDGE.setTrayEnabled(s.systemTray); });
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

  function renderSettingsSync(body) {
    const state = global.BN_STORAGE.getState(), s = state.settings, isSync = state.mode === 'sync', connected = !!state.google.accessToken;
    body.innerHTML = `<div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('storageModeLabel')}: <strong>${isSync ? t('modeSync') : t('modeLocal')}</strong></div><div class="setting-desc">${connected ? t('googleConnected') : t('googleDisconnected')}</div></div><button type="button" class="bn-btn primary" id="btnSwitchMode">${isSync ? t('switchToLocal') : t('switchToSync')}</button></div><div class="setting-row"><input id="syncClientIdInput" class="bn-input mono" style="flex:1;" placeholder="${t('obGoogleClientId')}" value="${global.BN_SEARCH.escapeHtml(state.google.clientId || '')}" />${connected ? `<button type="button" class="bn-btn danger sm" id="btnGoogleSignOut">${t('googleSignOut')}</button>` : `<button type="button" class="bn-btn sm" id="btnGoogleSignIn">${t('googleSignIn')}</button>`}</div></div>
      <div class="setting-card"><div class="setting-row"><div><div class="setting-label">${t('syncAfterEditLabel')}</div><div class="setting-desc">${t('syncAfterEditDesc')}</div></div><label class="toggle"><input id="chkSyncAfterEdit" type="checkbox" ${s.syncAfterEdit ? 'checked' : ''} /><span class="toggle-track"></span></label></div><div class="setting-row"><div class="setting-label">${t('debounceLabel')}</div><input id="numDebounce" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncDebounceSec}" /></div><div class="setting-row"><div><div class="setting-label">${t('periodicSyncLabel')}</div><div class="setting-desc">${t('periodicSyncDesc')}</div></div><input id="numInterval" class="bn-input mono" type="number" min="0" max="60" style="width:82px;" value="${s.syncIntervalMin}" /></div><div class="setting-row"><div><div class="setting-label">${t('popupDurationLabel')}</div><div class="setting-desc">${t('popupDurationDesc')}</div></div><input id="numPopupSec" class="bn-input mono" type="number" min="1" max="30" style="width:82px;" value="${s.syncErrorPopupSec}" /></div><div class="setting-row"><button type="button" class="bn-btn sm" id="btnTestSyncErr">${t('testSyncErrorBtn')}</button><button type="button" class="bn-btn primary sm" id="btnManualSyncNow">${t('tooltipSync')}</button></div></div>`;
    $('btnSwitchMode').addEventListener('click', () => {
      if (isSync) {
        openConfirmDialog({
          title: t('switchLocalTitle'), body: t('switchLocalBody'),
          buttons: [
            { label: t('cancel') },
            { label: t('switchLocalNoSave'), variant: 'danger', onClick: () => { state.mode = 'local'; state.notes = []; global.BN_STORAGE.createNote({ title: '', content: '', folder: 'Personal', select: true }); global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSidebar(); loadActiveNoteIntoEditor(true); renderSettingsSync(body); } },
            { label: t('switchLocalSave'), variant: 'primary', onClick: () => { state.mode = 'local'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); } }
          ]
        });
      } else {
        if (!state.google.accessToken) { closeModal('settingsModal'); openOnboardingModal('google_sync'); }
        else { state.mode = 'sync'; global.BN_STORAGE.persist(true); updateSyncStatusUI(); renderSettingsSync(body); runFullSync(true); }
      }
    });
    if ($('btnGoogleSignIn')) $('btnGoogleSignIn').addEventListener('click', async () => { try { await global.BN_GOOGLE_SYNC.signIn($('syncClientIdInput').value.trim(), ''); state.mode = 'sync'; global.BN_STORAGE.persist(true); renderSettingsSync(body); runFullSync(true); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
    if ($('btnGoogleSignOut')) $('btnGoogleSignOut').addEventListener('click', () => { global.BN_GOOGLE_SYNC.signOut(); renderSettingsSync(body); });
    $('chkSyncAfterEdit').addEventListener('change', (e) => { s.syncAfterEdit = e.target.checked; global.BN_STORAGE.persist(); });
    $('numDebounce').addEventListener('change', (e) => { s.syncDebounceSec = Math.max(1, Number(e.target.value) || 2); global.BN_STORAGE.persist(); });
    $('numInterval').addEventListener('change', (e) => { s.syncIntervalMin = Math.max(0, Number(e.target.value) || 0); global.BN_STORAGE.persist(); restartPeriodicSync(); });
    $('numPopupSec').addEventListener('change', (e) => { s.syncErrorPopupSec = Math.max(1, Number(e.target.value) || 5); global.BN_STORAGE.persist(); });
    $('btnTestSyncErr').addEventListener('click', () => showMiniPopup(t('syncFailedTitle'), t('testSyncErrorMsg'), 'error'));
    $('btnManualSyncNow').addEventListener('click', () => runFullSync(true));
  }

  function renderSettingsData(body) {
    const note = global.BN_STORAGE.getActiveNote(), snaps = (note && note.snapshots) || [], trash = global.BN_STORAGE.getTrashNotes();
    body.innerHTML = `<div class="setting-card"><div class="setting-label">${t('exportTitle')}</div><div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="bn-btn sm" data-export="json">${t('exportJson')}</button><button type="button" class="bn-btn sm" data-export="md">${t('exportMd')}</button><button type="button" class="bn-btn sm" data-export="csv">${t('exportCsv')}</button><button type="button" class="bn-btn sm" id="btnDataImport">${t('importNowBtn')}</button></div></div>
      <div class="setting-card"><div class="setting-label">${t('snapshotsTitle')} (${note ? (note.title || t('untitled')) : ''})</div>${snaps.length === 0 ? `<div class="setting-desc">${t('snapshotsEmpty')}</div>` : snaps.map((sp) => `<div class="setting-row"><span class="setting-desc mono">${new Date(sp.timestamp).toLocaleString()}</span><button type="button" class="bn-btn sm" data-restore-snap="${sp.id}">${t('restoreSnapshot')}</button></div>`).join('')}</div>
      <div class="setting-card"><div class="setting-row"><div class="setting-label">${t('trashTitle')} (${trash.length})</div>${trash.length ? `<button type="button" class="bn-btn danger sm" id="btnEmptyTrash">${t('emptyTrash')}</button>` : ''}</div>${trash.length === 0 ? `<div class="setting-desc">${t('trashEmpty')}</div>` : trash.map((tn) => `<div class="setting-row"><span>${global.BN_SEARCH.escapeHtml(tn.title || t('untitled'))}</span><div style="display:flex;gap:6px;"><button type="button" class="bn-btn sm" data-restore-trash="${tn.id}">${t('restoreNote')}</button><button type="button" class="bn-btn danger sm" data-del-trash="${tn.id}">${t('deleteForever')}</button></div></div>`).join('')}</div>`;
    body.querySelectorAll('[data-export]').forEach((b) => b.addEventListener('click', () => { const exp = global.BN_STORAGE.exportAll(b.getAttribute('data-export')); downloadFile(exp.filename, exp.content, exp.mime); }));
    $('btnDataImport').addEventListener('click', () => { pendingImportService = ''; $('importFileInput').accept = '.md,.txt,.json,.html,.htm,.mht,.rtf,.csv,.jex,.enex'; $('importFileInput').click(); });
    body.querySelectorAll('[data-restore-snap]').forEach((b) => b.addEventListener('click', () => { if (note && global.BN_STORAGE.restoreSnapshot(note.id, b.getAttribute('data-restore-snap'))) { loadActiveNoteIntoEditor(true); renderSidebar(); closeModal('settingsModal'); } }));
    body.querySelectorAll('[data-restore-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.restoreNote(b.getAttribute('data-restore-trash')); renderSidebar(); renderSettingsData(body); }));
    body.querySelectorAll('[data-del-trash]').forEach((b) => b.addEventListener('click', () => { global.BN_STORAGE.deleteNoteForever(b.getAttribute('data-del-trash')); renderSettingsData(body); }));
    if ($('btnEmptyTrash')) $('btnEmptyTrash').addEventListener('click', () => { global.BN_STORAGE.emptyTrash(); renderSettingsData(body); });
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
      return `<div class="plugin-card" data-plugin="${p.id}"><div class="plugin-head"><div class="plugin-name"><span class="provider-badge">${p.badge}</span><span>${p.name}</span></div><span class="plugin-status ${connected ? 'connected' : ''}">${connected ? t('pluginConnected') : t('pluginIdle')}</span></div><div class="setting-desc">${lang === 'tr' ? p.descTr : p.descEn}</div>${p.fields.includes('endpoint') ? `<input class="bn-input mono" data-pfield="endpoint" placeholder="${t('pluginEndpointLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.endpoint || '')}" />` : ''}${p.fields.includes('token') ? `<input class="bn-input mono" type="password" data-pfield="token" placeholder="${t('pluginTokenLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.token || '')}" />` : ''}${p.fields.includes('folderPath') ? `<div style="display:flex;gap:6px;"><input class="bn-input mono" style="flex:1;" data-pfield="folderPath" placeholder="${t('pluginFolderLabel')}" value="${global.BN_SEARCH.escapeHtml(cfg.folderPath || '')}" /><button type="button" class="bn-btn sm" data-paction="pickFolder">${t('pluginPickFolder')}</button></div>` : ''}<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;"><button type="button" class="bn-btn sm" data-paction="save">${t('pluginSaveConfig')}</button><button type="button" class="bn-btn primary sm" data-paction="sync">${t('pluginSyncNow')}</button><button type="button" class="bn-btn sm" data-paction="import">${t('pluginImportFiles')}</button></div></div>`;
    }).join('');
    host.innerHTML = `<div class="modal-dialog wide"><div class="modal-header"><div><h2 class="modal-title">🧩 ${t('pluginsTitle')}</h2><p class="modal-subtitle">${t('pluginsSubtitle')}</p></div><button type="button" class="icon-btn" id="btnClosePlugins">✕</button></div><div class="modal-body"><div class="setting-desc" style="padding:8px 12px;border-radius:8px;background:var(--accent-soft);color:var(--modal-text);">${t('pluginRuleNote')}</div><div class="plugin-grid">${cards}</div></div></div>`;
    $('btnClosePlugins').addEventListener('click', () => closeModal('pluginsModal'));
    host.querySelectorAll('.plugin-card').forEach((card) => {
      const pid = card.getAttribute('data-plugin'), cfg = state.plugins[pid], meta = global.BN_PLUGINS.getProviderMeta(pid);
      const readFields = () => { card.querySelectorAll('[data-pfield]').forEach((inp) => { cfg[inp.getAttribute('data-pfield')] = inp.value.trim(); }); cfg.enabled = !!(cfg.token || cfg.folderPath); global.BN_STORAGE.persist(); };
      const pickBtn = card.querySelector('[data-paction="pickFolder"]');
      if (pickBtn) pickBtn.addEventListener('click', async () => { try { await global.BN_PLUGINS.pickProviderFolder(pid); renderPluginsModal(); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
      card.querySelector('[data-paction="save"]').addEventListener('click', () => { readFields(); renderPluginsModal(); });
      card.querySelector('[data-paction="sync"]').addEventListener('click', async () => { readFields(); try { const count = await global.BN_PLUGINS.syncProvider(pid); renderSidebar(); renderPluginsModal(); showMiniPopup(meta.name, t('pluginSyncedToast', { name: meta.name, count }), 'info'); } catch (err) { showMiniPopup(t('syncFailedTitle'), err.message || String(err), 'error'); } });
      card.querySelector('[data-paction="import"]').addEventListener('click', () => { pendingImportService = pid; $('importFileInput').accept = meta.accept || '*'; $('importFileInput').click(); });
    });
  }

  function openCommandPalette() {
    const host = $('commandModal');
    const commands = [
      { label: t('cmdNewNote'), kbd: 'Ctrl+N', run: createAndOpenNewNote },
      { label: t('cmdToggleZen'), kbd: 'Ctrl+\\', run: toggleSidebar },
      { label: t('cmdOpenSettings'), kbd: 'Ctrl+,', run: () => openSettingsModal('appearance') },
      { label: t('cmdOpenPlugins'), kbd: '', run: openPluginsModal },
      { label: t('cmdSyncNow'), kbd: 'Ctrl+S', run: () => runFullSync(true) },
      { label: t('cmdToggleGutter'), kbd: '0x00', run: () => { const s = global.BN_STORAGE.getState().settings; s.hexGutter = !s.hexGutter; global.BN_STORAGE.persist(); global.BN_EDITOR.setHexGutterVisible(s.hexGutter); } },
      { label: t('cmdSnapshot'), kbd: '', run: () => { const n = global.BN_STORAGE.getActiveNote(); if (n) { global.BN_STORAGE.saveSnapshot(n.id); showMiniPopup(t('appName'), t('snapshotSaved'), 'info'); } } },
      { label: t('cmdExportMd'), kbd: '.md', run: () => { const n = global.BN_STORAGE.getActiveNote(); if (n) downloadFile((n.title || 'note') + '.md', `# ${n.title || 'Untitled'}\n\n${n.content || ''}`, 'text/markdown'); } },
      { label: t('cmdSwitchLang'), kbd: 'EN/TR', run: () => { const s = global.BN_STORAGE.getState().settings; s.language = s.language === 'tr' ? 'en' : 'tr'; global.BN_I18N.setLanguage(s.language); global.BN_STORAGE.persist(); applyStaticLocale(); renderSidebar(); } }
    ];
    host.innerHTML = `<div class="modal-dialog cmd-dialog"><input id="cmdPaletteInput" class="cmd-input" placeholder="${t('cmdPlaceholder')}" autocomplete="off" /><div id="cmdPaletteList" class="cmd-list"></div></div>`;
    const input = $('cmdPaletteInput'), list = $('cmdPaletteList');
    let filtered = commands.slice(), activeIdx = 0;
    const renderList = (q) => {
      const ql = (q || '').trim().toLowerCase();
      filtered = commands.filter((c) => !ql || c.label.toLowerCase().includes(ql));
      if (activeIdx >= filtered.length) activeIdx = 0;
      list.innerHTML = filtered.map((c, idx) => `<button type="button" class="cmd-item ${idx === activeIdx ? 'active' : ''}" data-cidx="${idx}"><span>${global.BN_SEARCH.escapeHtml(c.label)}</span><span class="cmd-kbd">${c.kbd}</span></button>`).join('');
      list.querySelectorAll('[data-cidx]').forEach((b) => b.addEventListener('click', () => { closeModal('commandModal'); filtered[Number(b.getAttribute('data-cidx'))].run(); }));
    };
    input.addEventListener('input', () => { activeIdx = 0; renderList(input.value); });
    input.addEventListener('keydown', (ev) => {
      if (!filtered.length) return;
      if (ev.key === 'ArrowDown') { ev.preventDefault(); activeIdx = (activeIdx + 1) % filtered.length; renderList(input.value); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); activeIdx = (activeIdx - 1 + filtered.length) % filtered.length; renderList(input.value); }
      else if (ev.key === 'Enter') { ev.preventDefault(); const chosen = filtered[activeIdx]; if (chosen) { closeModal('commandModal'); chosen.run(); } }
    });
    host.onclick = (e) => { if (e.target === host) closeModal('commandModal'); };
    renderList(''); openModal('commandModal'); setTimeout(() => input.focus(), 30);
  }

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
