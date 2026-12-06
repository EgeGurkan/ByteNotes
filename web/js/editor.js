/* ==========================================================================
   Byte Notes — Hybrid Editor Engine
   Smooth Enter-key spring glide, luminous caret, pixel-exact search highlight
   mirror, 0x00 hex gutter, hover telemetry, and slash commands.
   ========================================================================== */
(function (global) {
  'use strict';

  const SLASH_COMMANDS = [
    { id: 'code', trigger: '/code', labelKey: 'slashCode', insert: '```\n\n```', cursorOffset: -4 },
    { id: 'todo', trigger: '/todo', labelKey: 'slashTodo', insert: '- [ ] ', cursorOffset: 0 },
    { id: 'h1', trigger: '/h1', labelKey: 'slashH1', insert: '# ', cursorOffset: 0 },
    { id: 'h2', trigger: '/h2', labelKey: 'slashH2', insert: '## ', cursorOffset: 0 },
    { id: 'quote', trigger: '/quote', labelKey: 'slashQuote', insert: '> ', cursorOffset: 0 },
    { id: 'hr', trigger: '/hr', labelKey: 'slashHr', insert: '\n---\n', cursorOffset: 0 },
    { id: 'date', trigger: '/date', labelKey: 'slashDate', insert: () => new Date().toISOString().slice(0, 10), cursorOffset: 0 }
  ];

  let textarea, mirror, caretEl, fxLayer, hexGutter, bodyWrap, telemetryEl, slashMenu, searchBar, searchCountEl;
  let currentQuery = '', matchCount = 0, activeMatchIdx = 0, typingTimer = null;
  let slashOpen = false, slashStartPos = -1, slashSelectedIdx = 0, filteredSlash = [], onContentChanged = null;

  function init(callbacks) {
    onContentChanged = callbacks && callbacks.onChange;
    textarea = document.getElementById('noteContentInput');
    mirror = document.getElementById('editorMirror');
    caretEl = document.getElementById('bnCaret');
    fxLayer = document.getElementById('newlineFxLayer');
    hexGutter = document.getElementById('hexGutter');
    bodyWrap = document.getElementById('editorBodyWrap');
    telemetryEl = document.getElementById('canvasTelemetry');
    slashMenu = document.getElementById('slashMenu');
    searchBar = document.getElementById('editorSearchBar');
    searchCountEl = document.getElementById('editorSearchCount');

    textarea.addEventListener('input', handleInput);
    textarea.addEventListener('keydown', handleKeyDown);
    textarea.addEventListener('keyup', handleCaretMove);
    textarea.addEventListener('click', handleCaretMove);
    textarea.addEventListener('focus', () => { textarea.classList.add('custom-caret-active'); updateCaretPosition(); caretEl.classList.add('visible'); });
    textarea.addEventListener('blur', () => { caretEl.classList.remove('visible'); setTimeout(closeSlashMenu, 140); });

    document.getElementById('btnMatchPrev').addEventListener('click', () => jumpMatch(-1));
    document.getElementById('btnMatchNext').addEventListener('click', () => jumpMatch(1));
    document.getElementById('btnMatchClose').addEventListener('click', () => {
      setSearchHighlight('');
      const sidebarInput = document.getElementById('sidebarSearchInput');
      if (sidebarInput && sidebarInput.value) { sidebarInput.value = ''; sidebarInput.dispatchEvent(new Event('input')); }
    });
    window.addEventListener('resize', () => { autoResize(); updateCaretPosition(); });
  }

  function autoResize() {
    textarea.style.height = 'auto';
    const nextH = Math.max(textarea.scrollHeight, window.innerHeight * 0.62);
    textarea.style.height = nextH + 'px';
    mirror.style.height = nextH + 'px';
  }

  function updateHexGutter() {
    const lines = (textarea.value || '').split('\n').length;
    const html = [];
    for (let i = 0; i < lines; i++) html.push('<span>0x' + i.toString(16).toUpperCase().padStart(2, '0') + '</span>');
    hexGutter.innerHTML = html.join('');
  }

  function setHexGutterVisible(show) { bodyWrap.classList.toggle('show-gutter', !!show); if (show) updateHexGutter(); }

  function updateTelemetry() {
    const val = textarea.value || '';
    const bytes = new TextEncoder().encode(val).length;
    const lines = val ? val.split('\n').length : 1;
    const words = val.trim() ? val.trim().split(/\s+/).length : 0;
    telemetryEl.textContent = `UTF-8 · ${bytes >= 1024 ? (bytes / 1024).toFixed(1) + ' KB' : bytes + ' B'} · ${lines} ln · ${words} w`;
  }

  function renderMirror() {
    const res = global.BN_SEARCH.buildEditorHighlightHtml(textarea.value, currentQuery, activeMatchIdx);
    mirror.innerHTML = res.html;
    matchCount = res.count;
    if (currentQuery && currentQuery.trim()) {
      searchBar.classList.add('visible');
      document.getElementById('canvasTopbar').classList.add('force-visible');
      searchCountEl.textContent = matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0/0';
    } else {
      searchBar.classList.remove('visible');
      document.getElementById('canvasTopbar').classList.remove('force-visible');
    }
  }

  function setSearchHighlight(query) { currentQuery = query || ''; activeMatchIdx = 0; renderMirror(); if (currentQuery && matchCount > 0) scrollToActiveMatch(); }
  function jumpMatch(delta) { if (matchCount <= 0) return; activeMatchIdx = (activeMatchIdx + delta + matchCount) % matchCount; renderMirror(); scrollToActiveMatch(); }
  function scrollToActiveMatch() { const m = mirror.querySelector('mark.bn-hl.active'); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'center' }); }

  function measureCaretCoords(pos) {
    const probe = document.createElement('div');
    const cs = getComputedStyle(textarea);
    probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:break-word;width:${textarea.clientWidth}px;font-family:${cs.fontFamily};font-size:${cs.fontSize};line-height:${cs.lineHeight};letter-spacing:${cs.letterSpacing};tab-size:${cs.tabSize};`;
    probe.textContent = textarea.value.slice(0, pos);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    probe.appendChild(marker);
    fxLayer.appendChild(probe);
    const coords = { x: marker.offsetLeft, y: marker.offsetTop, lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.65 };
    fxLayer.removeChild(probe);
    return coords;
  }

  function updateCaretPosition() {
    if (document.body.classList.contains('anim-off')) return;
    const coords = measureCaretCoords(textarea.selectionEnd || 0);
    const fontSize = parseFloat(getComputedStyle(textarea).fontSize) || 16;
    const h = Math.round(fontSize * 1.32);
    caretEl.style.height = h + 'px';
    caretEl.style.transform = `translate3d(${Math.round(coords.x)}px, ${Math.round(coords.y + Math.max(0, (coords.lh - h) / 2))}px, 0)`;
  }

  function triggerNewlineAnimation() {
    if (document.body.classList.contains('anim-off')) return;
    const coords = measureCaretCoords(textarea.selectionEnd || 0);
    const wave = document.createElement('div'); wave.className = 'newline-glide-wave'; wave.style.top = Math.round(coords.y + coords.lh - 2) + 'px'; fxLayer.appendChild(wave);
    const glow = document.createElement('div'); glow.className = 'newline-soft-glow'; glow.style.top = Math.round(coords.y) + 'px'; glow.style.height = Math.round(coords.lh) + 'px'; fxLayer.appendChild(glow);
    setTimeout(() => { if (wave.parentNode) wave.parentNode.removeChild(wave); if (glow.parentNode) glow.parentNode.removeChild(glow); }, 560);
  }

  function handleKeyDown(e) {
    if (slashOpen) {
      if (e.key === 'ArrowDown') { e.preventDefault(); slashSelectedIdx = (slashSelectedIdx + 1) % filteredSlash.length; renderSlashMenu(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); slashSelectedIdx = (slashSelectedIdx - 1 + filteredSlash.length) % filteredSlash.length; renderSlashMenu(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applySlashCommand(filteredSlash[slashSelectedIdx]); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeSlashMenu(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      requestAnimationFrame(() => { autoResize(); updateCaretPosition(); triggerNewlineAnimation(); });
    }
  }

  function handleInput() {
    autoResize(); renderMirror(); updateTelemetry();
    if (bodyWrap.classList.contains('show-gutter')) updateHexGutter();
    caretEl.classList.add('typing');
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(() => caretEl.classList.remove('typing'), 420);
    updateCaretPosition(); checkSlashTrigger();
    if (typeof onContentChanged === 'function') onContentChanged(textarea.value);
  }

  function handleCaretMove() { updateCaretPosition(); checkSlashTrigger(); }

  function checkSlashTrigger() {
    const pos = textarea.selectionStart;
    const match = textarea.value.slice(0, pos).match(/(?:^|\s)(\/[a-z0-9]*)$/i);
    if (!match) { closeSlashMenu(); return; }
    slashStartPos = pos - match[1].length;
    filteredSlash = SLASH_COMMANDS.filter((c) => c.trigger.startsWith(match[1].toLowerCase()));
    if (!filteredSlash.length) { closeSlashMenu(); return; }
    slashOpen = true;
    slashSelectedIdx = Math.min(slashSelectedIdx, filteredSlash.length - 1);
    const coords = measureCaretCoords(pos);
    slashMenu.style.left = Math.min(coords.x, Math.max(0, textarea.clientWidth - 220)) + 'px';
    slashMenu.style.top = (coords.y + coords.lh + 6) + 'px';
    renderSlashMenu();
    slashMenu.classList.add('visible');
  }

  function renderSlashMenu() {
    const t = global.BN_I18N.t;
    slashMenu.innerHTML = filteredSlash.map((cmd, idx) => `<button type="button" class="slash-item ${idx === slashSelectedIdx ? 'active' : ''}" data-idx="${idx}"><span>${t(cmd.labelKey)}</span><code>${cmd.trigger}</code></button>`).join('');
    slashMenu.querySelectorAll('.slash-item').forEach((btn) => btn.addEventListener('mousedown', (ev) => { ev.preventDefault(); applySlashCommand(filteredSlash[Number(btn.getAttribute('data-idx'))]); }));
  }

  function applySlashCommand(cmd) {
    if (!cmd) return;
    const pos = textarea.selectionStart;
    const insertion = typeof cmd.insert === 'function' ? cmd.insert() : cmd.insert;
    const before = textarea.value.slice(0, slashStartPos);
    textarea.value = before + insertion + textarea.value.slice(pos);
    const nextPos = before.length + insertion.length + (cmd.cursorOffset || 0);
    textarea.setSelectionRange(nextPos, nextPos);
    closeSlashMenu(); handleInput(); textarea.focus();
  }

  function closeSlashMenu() { slashOpen = false; slashMenu.classList.remove('visible'); }

  function loadValue(content, query) {
    textarea.value = content || ''; currentQuery = query || ''; activeMatchIdx = 0;
    autoResize(); renderMirror(); updateTelemetry();
    if (bodyWrap.classList.contains('show-gutter')) updateHexGutter();
    updateCaretPosition();
    if (currentQuery && matchCount > 0) setTimeout(scrollToActiveMatch, 60);
  }

  global.BN_EDITOR = { init, loadValue, setSearchHighlight, setHexGutterVisible, autoResize, updateCaretPosition };
})(window);
