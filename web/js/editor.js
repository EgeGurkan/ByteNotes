/* ==========================================================================
   Byte Notes v2.1 — Hybrid Editor Engine & Free-Positioned Photo Layer
   Smooth Enter-key spring glide, luminous caret, pixel-exact search highlight
   mirror, slash commands, and free-positioned draggable/resizable photos.
   ========================================================================== */
(function (global) {
  'use strict';

  const SLASH_COMMANDS = [
    { id: 'emoji', trigger: '/emoji', aliases: ['/ifade'], labelKey: 'slashEmoji', action: 'emoji' },
    { id: 'remind', trigger: '/remind', aliases: ['/hatirlat'], labelKey: 'slashRemind', action: 'remind' },
    { id: 'grid', trigger: '/grid', aliases: ['/table', '/tablo', '/excel'], labelKey: 'slashGrid', action: 'grid' },
    { id: 'code', trigger: '/code', labelKey: 'slashCode', insert: '```\n\n```', cursorOffset: -4 },
    { id: 'todo', trigger: '/todo', labelKey: 'slashTodo', insert: '- [ ] ', cursorOffset: 0 },
    { id: 'h1', trigger: '/h1', labelKey: 'slashH1', insert: '# ', cursorOffset: 0 },
    { id: 'h2', trigger: '/h2', labelKey: 'slashH2', insert: '## ', cursorOffset: 0 },
    { id: 'quote', trigger: '/quote', labelKey: 'slashQuote', insert: '> ', cursorOffset: 0 },
    { id: 'hr', trigger: '/hr', labelKey: 'slashHr', insert: '\n---\n', cursorOffset: 0 },
    { id: 'date', trigger: '/date', labelKey: 'slashDate', insert: () => new Date().toISOString().slice(0, 10), cursorOffset: 0 }
  ];

  let textarea, mirror, caretEl, fxLayer, telemetryEl, slashMenu, searchBar, searchCountEl, mediaLayer, editorStage, lineGutter;
  let currentQuery = '', matchCount = 0, activeMatchIdx = 0, typingTimer = null, activeCodeLang = '';
  let slashOpen = false, slashStartPos = -1, slashSelectedIdx = 0, filteredSlash = [];
  let onContentChanged = null, onMediaAdded = null, onMediaUpdated = null, onOpenReminder = null, onCreateGrid = null, onOpenEmoji = null, onFilesDropped = null;

  function detectCodeLang(note, text) {
    const ext = ((note && note.fileExt) || '').toLowerCase();
    const title = ((note && note.title) || '').toLowerCase();
    if (ext === '.bat' || ext === '.cmd' || title.endsWith('.bat') || title.endsWith('.cmd')) return 'bat';
    if (ext === '.ps1' || title.endsWith('.ps1')) return 'ps1';
    if (ext === '.reg' || title.endsWith('.reg')) return 'reg';
    if (ext === '.json' || title.endsWith('.json')) return 'json';
    if (ext === '.xml' || title.endsWith('.xml')) return 'xml';
    if (ext === '.md' || ext === '.markdown' || title.endsWith('.md') || title.endsWith('.markdown')) return 'md';
    const head = String(text || '').trimStart().slice(0, 120);
    if (/^<\?xml\b/i.test(head)) return 'xml';
    if (/^Windows Registry Editor Version/i.test(head)) return 'reg';
    if (/^@?echo\s+off/i.test(head)) return 'bat';
    return '';
  }

  function highlightCodeHtml(text, lang) {
    const esc = global.BN_SEARCH.escapeHtml;
    const lines = String(text || '').split('\n');
    let mdFence = false;
    return lines.map((line) => {
      if (lang === 'bat') {
        if (/^\s*(rem\b|::)/i.test(line)) return `<span class="syn-com">${esc(line)}</span>`;
        if (/^\s*:[A-Za-z0-9_.-]+/.test(line)) return `<span class="syn-sec">${esc(line)}</span>`;
        let h = esc(line);
        h = h.replace(/(&quot;.*?&quot;)/g, '<span class="syn-str">$1</span>');
        h = h.replace(/(%[A-Za-z0-9_~]+%|![A-Za-z0-9_]+!)/g, '<span class="syn-var">$1</span>');
        h = h.replace(/\b(echo|off|on|set|setlocal|endlocal|if|else|for|in|do|goto|call|exit|chcp|pause|cls|cd|dir|copy|xcopy|robocopy|del|mkdir|rmdir|start|title|color)\b/gi, '<span class="syn-kw">$1</span>');
        return h;
      }
      if (lang === 'ps1') {
        if (/^\s*#/.test(line)) return `<span class="syn-com">${esc(line)}</span>`;
        let h = esc(line);
        h = h.replace(/(&quot;.*?&quot;|&#39;.*?&#39;)/g, '<span class="syn-str">$1</span>');
        h = h.replace(/(\$[A-Za-z0-9_:]+)/g, '<span class="syn-var">$1</span>');
        h = h.replace(/\b(function|param|if|else|elseif|foreach|for|while|switch|try|catch|finally|return|break|continue|Write-Host|Write-Output|Get-Item|Set-Item|Get-ChildItem|New-Item|Remove-Item|Start-Process|Invoke-RestMethod)\b/gi, '<span class="syn-kw">$1</span>');
        return h;
      }
      if (lang === 'reg') {
        if (/^\s*;/.test(line)) return `<span class="syn-com">${esc(line)}</span>`;
        if (/^\s*\[.*\]\s*$/.test(line)) return `<span class="syn-sec">${esc(line)}</span>`;
        let h = esc(line);
        h = h.replace(/(&quot;.*?&quot;)/g, '<span class="syn-str">$1</span>');
        h = h.replace(/\b(dword|qword|hex|hex\([0-9a-f]+\)):/gi, '<span class="syn-kw">$1:</span>');
        return h;
      }
      if (lang === 'json') {
        let h = esc(line);
        h = h.replace(/(&quot;(?:\\.|[^&])*?&quot;)(\s*:)/g, '<span class="syn-var">$1</span>$2');
        h = h.replace(/(:\s*)(&quot;(?:\\.|[^&])*?&quot;)/g, '$1<span class="syn-str">$2</span>');
        h = h.replace(/\b(true|false|null)\b/g, '<span class="syn-kw">$1</span>');
        h = h.replace(/(:\s*)(-?\d+(?:\.\d+)?)/g, '$1<span class="syn-num">$2</span>');
        return h;
      }
      if (lang === 'xml') {
        let h = esc(line);
        if (/^\s*&lt;!--/.test(h)) return `<span class="syn-com">${h}</span>`;
        h = h.replace(/(&lt;!--.*?--&gt;)/g, '<span class="syn-com">$1</span>');
        h = h.replace(/(&lt;\?[\s\S]*?\?&gt;)/g, '<span class="syn-sec">$1</span>');
        h = h.replace(/(&lt;\/?[A-Za-z_][A-Za-z0-9_.:-]*)([\s\S]*?)(\/?&gt;)/g, (_, openTag, attrs, closeTag) => {
          const styledAttrs = attrs.replace(/(\s+[A-Za-z_][A-Za-z0-9_.:-]*)(=)(&quot;[^&]*&quot;|&#39;[^&]*&#39;)/g, '<span class="syn-var">$1</span>$2<span class="syn-str">$3</span>');
          return `<span class="syn-kw">${openTag}</span>${styledAttrs}<span class="syn-kw">${closeTag}</span>`;
        });
        return h;
      }
      if (lang === 'md') {
        // Color-only spans (no weight/style changes) so the mirror stays glyph-aligned with the textarea
        if (/^\s*(```|~~~)/.test(line)) { mdFence = !mdFence; return `<span class="syn-md-code">${esc(line)}</span>`; }
        if (mdFence) return `<span class="syn-md-code">${esc(line)}</span>`;
        if (/^\s{0,3}#{1,6}\s/.test(line)) return `<span class="syn-md-h">${esc(line)}</span>`;
        if (/^\s{0,3}>/.test(line)) return `<span class="syn-md-quote">${esc(line)}</span>`;
        if (/^\s{0,3}([-*_]\s*){3,}$/.test(line)) return `<span class="syn-md-mark">${esc(line)}</span>`;
        let h = esc(line);
        h = h.replace(/^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s+)?/, (_, a, m, b, task) => `${a}<span class="syn-md-mark">${m}</span>${b}${task ? `<span class="syn-md-mark">${task}</span>` : ''}`);
        h = h.replace(/(`[^`]+`)/g, '<span class="syn-md-code">$1</span>');
        h = h.replace(/(\*\*[^*]+\*\*|__[^_]+__)/g, '<span class="syn-md-strong">$1</span>');
        h = h.replace(/(!?\[[^\]]*\]\([^)\s]*\))/g, '<span class="syn-md-link">$1</span>');
        return h;
      }
      return esc(line);
    }).join('\n') + '\n';
  }

  function init(callbacks) {
    onContentChanged = callbacks && callbacks.onChange;
    onMediaAdded = callbacks && callbacks.onMediaAdded;
    onMediaUpdated = callbacks && callbacks.onMediaUpdated;
    onOpenReminder = callbacks && callbacks.onOpenReminder;
    onCreateGrid = callbacks && callbacks.onCreateGrid;
    onOpenEmoji = callbacks && callbacks.onOpenEmoji;
    onFilesDropped = callbacks && callbacks.onFilesDropped;

    textarea = document.getElementById('noteContentInput');
    mirror = document.getElementById('editorMirror');
    caretEl = document.getElementById('bnCaret');
    fxLayer = document.getElementById('newlineFxLayer');
    telemetryEl = document.getElementById('canvasTelemetry');
    slashMenu = document.getElementById('slashMenu');
    searchBar = document.getElementById('editorSearchBar');
    searchCountEl = document.getElementById('editorSearchCount');
    mediaLayer = document.getElementById('noteMediaLayer');
    editorStage = document.getElementById('editorStage');
    lineGutter = document.getElementById('lineNumberGutter');

    textarea.addEventListener('input', handleInput);
    textarea.addEventListener('keydown', handleKeyDown);
    textarea.addEventListener('keyup', handleCaretMove);
    textarea.addEventListener('click', handleCaretMove);
    textarea.addEventListener('mouseup', handleCaretMove);
    textarea.addEventListener('scroll', () => {
      if (mirror) { mirror.scrollLeft = textarea.scrollLeft; mirror.scrollTop = textarea.scrollTop; }
      updateCaretPosition();
    });
    document.addEventListener('selectionchange', () => {
      if (document.activeElement === textarea) updateCaretPosition();
    });
    textarea.addEventListener('focus', () => { updateCaretPosition(); });
    textarea.addEventListener('blur', () => {
      textarea.classList.remove('custom-caret-active');
      caretEl.classList.remove('visible');
      setTimeout(closeSlashMenu, 140);
    });

    // Paste images directly onto canvas
    textarea.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const imageFiles = [];
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length && typeof onMediaAdded === 'function') {
        e.preventDefault();
        onMediaAdded(imageFiles);
      }
    });

    // Drag & drop image files onto editor stage
    editorStage.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
        e.preventDefault();
      }
    });
    editorStage.addEventListener('drop', (e) => {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) return;
      const arr = Array.from(files);
      const imgs = arr.filter((f) => f.type && f.type.startsWith('image/'));
      if (imgs.length === arr.length && typeof onMediaAdded === 'function') {
        e.preventDefault();
        const rect = editorStage.getBoundingClientRect();
        const dropX = Math.max(12, Math.round(e.clientX - rect.left - 110));
        const dropY = Math.max(12, Math.round(e.clientY - rect.top - 70));
        onMediaAdded(imgs, dropX, dropY);
        return;
      }
      // Files / folders: captured synchronously, classified by the app (2 folders -> folder compare,
      // 2 files -> compare prompt, otherwise open as notes). Never lets the browser open them.
      e.preventDefault(); e.stopPropagation();
      if (typeof onFilesDropped === 'function' && global.BN_COMPARE) onFilesDropped(global.BN_COMPARE.captureDrop(e));
    });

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
    let minH = Math.max(textarea.scrollHeight, window.innerHeight * 0.62);
    // Ensure editor stage grows tall enough to contain all free-positioned photos
    if (mediaLayer) {
      mediaLayer.querySelectorAll('.note-media-item').forEach((el) => {
        const bottom = (parseFloat(el.style.top) || 0) + (parseFloat(el.style.height) || 180) + 40;
        if (bottom > minH) minH = bottom;
      });
    }
    textarea.style.height = minH + 'px';
    mirror.style.height = minH + 'px';
  }

  function updateLineNumbers() {
    if (!lineGutter) return;
    const count = (textarea.value || '').split('\n').length;
    const nums = [];
    for (let i = 1; i <= count; i++) nums.push(String(i));
    lineGutter.textContent = nums.join('\n');
  }

  function updateTelemetry() {
    const val = textarea.value || '';
    const bytes = new TextEncoder().encode(val).length;
    const lines = val ? val.split('\n').length : 1;
    const words = val.trim() ? val.trim().split(/\s+/).length : 0;
    const langTag = activeCodeLang ? ` · ${activeCodeLang.toUpperCase()}` : '';
    telemetryEl.textContent = `UTF-8${langTag} · ${bytes >= 1024 ? (bytes / 1024).toFixed(1) + ' KB' : bytes + ' B'} · ${lines} ln · ${words} w`;
    updateLineNumbers();
  }

  function renderMirror() {
    if (currentQuery && currentQuery.trim()) {
      editorStage.classList.remove('syntax-active');
      const res = global.BN_SEARCH.buildEditorHighlightHtml(textarea.value, currentQuery, activeMatchIdx);
      mirror.innerHTML = res.html;
      matchCount = res.count;
      searchBar.classList.add('visible');
      document.getElementById('canvasTopbar').classList.add('force-visible');
      searchCountEl.textContent = matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0/0';
    } else {
      matchCount = 0;
      searchBar.classList.remove('visible');
      document.getElementById('canvasTopbar').classList.remove('force-visible');
      if (activeCodeLang) {
        editorStage.classList.add('syntax-active');
        mirror.innerHTML = highlightCodeHtml(textarea.value, activeCodeLang);
      } else {
        editorStage.classList.remove('syntax-active');
        mirror.innerHTML = '';
      }
    }
  }

  function setSearchHighlight(query) { currentQuery = query || ''; activeMatchIdx = 0; renderMirror(); if (currentQuery && matchCount > 0) scrollToActiveMatch(); }
  function jumpMatch(delta) { if (matchCount <= 0) return; activeMatchIdx = (activeMatchIdx + delta + matchCount) % matchCount; renderMirror(); scrollToActiveMatch(); }
  function scrollToActiveMatch() { const m = mirror.querySelector('mark.bn-hl.active'); if (m) m.scrollIntoView({ behavior: 'smooth', block: 'center' }); }

  function shouldUseNativeCaret() {
    if (!textarea) return true;
    const isCoarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const isMobileLike = isCoarse || (global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) || window.innerWidth <= 768;
    const noWrap = document.body.classList.contains('no-word-wrap');
    const syntaxOn = !!(editorStage && editorStage.classList.contains('syntax-active'));
    const hasSelection = textarea.selectionStart !== textarea.selectionEnd;
    const animOff = document.body.classList.contains('anim-off');
    return isMobileLike || noWrap || syntaxOn || hasSelection || animOff;
  }

  function measureCaretCoords(pos) {
    const probe = document.createElement('div');
    const cs = getComputedStyle(textarea);
    probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;white-space:${cs.whiteSpace};word-wrap:${cs.wordWrap};overflow-wrap:${cs.overflowWrap};box-sizing:${cs.boxSizing};padding:${cs.padding};width:${textarea.clientWidth}px;font-family:${cs.fontFamily};font-size:${cs.fontSize};line-height:${cs.lineHeight};letter-spacing:${cs.letterSpacing};tab-size:${cs.tabSize};`;
    probe.textContent = textarea.value.slice(0, pos);
    const marker = document.createElement('span');
    marker.textContent = '\u200b';
    probe.appendChild(marker);
    fxLayer.appendChild(probe);
    const coords = {
      x: marker.offsetLeft - (textarea.scrollLeft || 0),
      y: marker.offsetTop - (textarea.scrollTop || 0),
      lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.65
    };
    fxLayer.removeChild(probe);
    return coords;
  }

  function updateCaretPosition() {
    if (!textarea || !caretEl) return;
    if (shouldUseNativeCaret() || document.activeElement !== textarea) {
      textarea.classList.remove('custom-caret-active');
      caretEl.classList.remove('visible');
      return;
    }
    textarea.classList.add('custom-caret-active');
    const coords = measureCaretCoords(textarea.selectionEnd || 0);
    const fontSize = parseFloat(getComputedStyle(textarea).fontSize) || 16;
    const h = Math.round(fontSize * 1.32);
    caretEl.style.height = h + 'px';
    caretEl.style.transform = `translate3d(${Math.round(coords.x)}px, ${Math.round(coords.y + Math.max(0, (coords.lh - h) / 2))}px, 0)`;
    caretEl.classList.add('visible');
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

  function tryExpandShortcode() {
    if (!global.BN_ICONS || !global.BN_ICONS.EMOJI_SHORTCODES) return;
    const pos = textarea.selectionStart;
    if (pos !== textarea.selectionEnd || pos < 3) return;
    const before = textarea.value.slice(0, pos);
    const m = before.match(/(?:^|\s)(:[a-z0-9_+]+:)$/i);
    if (!m) return;
    const code = m[1].toLowerCase();
    const emoji = global.BN_ICONS.EMOJI_SHORTCODES[code];
    if (!emoji) return;
    const start = pos - code.length;
    textarea.value = textarea.value.slice(0, start) + emoji + textarea.value.slice(pos);
    const nextPos = start + emoji.length;
    textarea.setSelectionRange(nextPos, nextPos);
  }

  function insertTextAtCursor(str) {
    if (!textarea || str == null) return;
    const s = String(str);
    const start = textarea.selectionStart != null ? textarea.selectionStart : textarea.value.length;
    const end = textarea.selectionEnd != null ? textarea.selectionEnd : start;
    textarea.value = textarea.value.slice(0, start) + s + textarea.value.slice(end);
    const nextPos = start + s.length;
    textarea.focus();
    textarea.setSelectionRange(nextPos, nextPos);
    handleInput();
  }

  function handleInput() {
    tryExpandShortcode();
    autoResize(); renderMirror(); updateTelemetry();
    caretEl.classList.add('typing');
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(() => caretEl.classList.remove('typing'), 420);
    updateCaretPosition(); checkSlashTrigger();
    if (typeof onContentChanged === 'function') onContentChanged(textarea.value);
  }

  function handleCaretMove() { updateCaretPosition(); checkSlashTrigger(); }

  function checkSlashTrigger() {
    const pos = textarea.selectionStart;
    const match = textarea.value.slice(0, pos).match(/(?:^|\s)(\/[a-z0-9ğüşıöç]*)$/i);
    if (!match) { closeSlashMenu(); return; }
    slashStartPos = pos - match[1].length;
    const q = match[1].toLowerCase();
    filteredSlash = SLASH_COMMANDS.filter((c) => c.trigger.startsWith(q) || (c.aliases && c.aliases.some((a) => a.startsWith(q))));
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
    if (cmd.action === 'emoji') {
      const before = textarea.value.slice(0, slashStartPos);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      const coords = measureCaretCoords(before.length);
      const rect = textarea.getBoundingClientRect();
      closeSlashMenu(); handleInput();
      if (typeof onOpenEmoji === 'function') {
        onOpenEmoji({ left: rect.left + coords.x, top: rect.top + coords.y, bottom: rect.top + coords.y + coords.lh });
      }
      return;
    }
    if (cmd.action === 'remind') {
      const before = textarea.value.slice(0, slashStartPos);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      closeSlashMenu(); handleInput();
      if (typeof onOpenReminder === 'function') onOpenReminder();
      return;
    }
    if (cmd.action === 'grid') {
      const before = textarea.value.slice(0, slashStartPos);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      closeSlashMenu(); handleInput();
      if (typeof onCreateGrid === 'function') onCreateGrid();
      return;
    }
    const insertion = typeof cmd.insert === 'function' ? cmd.insert() : cmd.insert;
    const before = textarea.value.slice(0, slashStartPos);
    textarea.value = before + insertion + textarea.value.slice(pos);
    const nextPos = before.length + insertion.length + (cmd.cursorOffset || 0);
    textarea.setSelectionRange(nextPos, nextPos);
    closeSlashMenu(); handleInput(); textarea.focus();
  }

  function closeSlashMenu() { slashOpen = false; slashMenu.classList.remove('visible'); }

  // ------------------------------------------------------------------------
  // Free-Positioned Photo Renderer & Drag/Resize Interaction
  // ------------------------------------------------------------------------
  function renderMedia(note) {
    if (!mediaLayer) return;
    mediaLayer.innerHTML = '';
    const items = (note && Array.isArray(note.media)) ? note.media : [];
    const t = global.BN_I18N.t;

    items.forEach((m) => {
      const box = document.createElement('div');
      box.className = 'note-media-item';
      box.dataset.mediaId = m.id;
      box.style.left = Math.round(m.x || 24) + 'px';
      box.style.top = Math.round(m.y || 24) + 'px';
      box.style.width = Math.round(m.width || 240) + 'px';
      box.style.height = Math.round(m.height || 180) + 'px';
      box.style.zIndex = String(m.zIndex || 1);

      const img = document.createElement('img');
      img.src = m.dataUrl || '';
      img.alt = m.name || 'photo';
      box.appendChild(img);

      const bar = document.createElement('div');
      bar.className = 'media-toolbar';
      bar.innerHTML =
        `<button type="button" data-mact="front" title="${t('mediaBringFront')}">⤒</button>` +
        `<button type="button" data-mact="back" title="${t('mediaSendBack')}">⤓</button>` +
        `<button type="button" data-mact="download" title="${t('mediaDownload')}">⬇</button>` +
        `<button type="button" class="del" data-mact="remove" title="${t('mediaRemove')}">✕</button>`;
      box.appendChild(bar);

      const handle = document.createElement('div');
      handle.className = 'media-resize-handle';
      box.appendChild(handle);

      // Toolbar actions
      bar.querySelector('[data-mact="front"]').addEventListener('click', (ev) => {
        ev.stopPropagation();
        const maxZ = Math.max(1, ...items.map((x) => x.zIndex || 1));
        m.zIndex = maxZ + 1;
        box.style.zIndex = String(m.zIndex);
        if (typeof onMediaUpdated === 'function') onMediaUpdated();
      });
      bar.querySelector('[data-mact="back"]').addEventListener('click', (ev) => {
        ev.stopPropagation();
        const minZ = Math.min(...items.map((x) => x.zIndex || 1));
        if (minZ <= 1) {
          items.forEach((x) => { if (x.id !== m.id) x.zIndex = (x.zIndex || 1) + 1; });
          m.zIndex = 1;
        } else {
          m.zIndex = minZ - 1;
        }
        renderMedia(note);
        if (typeof onMediaUpdated === 'function') onMediaUpdated();
      });
      bar.querySelector('[data-mact="download"]').addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (!m.dataUrl) return;
        const a = document.createElement('a');
        a.href = m.dataUrl; a.download = m.name || 'photo.png';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      });
      bar.querySelector('[data-mact="remove"]').addEventListener('click', (ev) => {
        ev.stopPropagation();
        note.media = note.media.filter((x) => x.id !== m.id);
        renderMedia(note);
        if (typeof onMediaUpdated === 'function') onMediaUpdated();
      });

      // Drag to move
      box.addEventListener('mousedown', (ev) => {
        if (ev.target.closest('.media-toolbar') || ev.target === handle) return;
        ev.preventDefault(); ev.stopPropagation();
        const startX = ev.clientX, startY = ev.clientY;
        const origX = m.x || 0, origY = m.y || 0;
        box.classList.add('dragging');
        const onMove = (mv) => {
          m.x = Math.max(0, Math.round(origX + (mv.clientX - startX)));
          m.y = Math.max(0, Math.round(origY + (mv.clientY - startY)));
          box.style.left = m.x + 'px';
          box.style.top = m.y + 'px';
        };
        const onUp = () => {
          box.classList.remove('dragging');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          autoResize();
          if (typeof onMediaUpdated === 'function') onMediaUpdated();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      // Drag handle to resize
      handle.addEventListener('mousedown', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const startX = ev.clientX, startY = ev.clientY;
        const origW = m.width || 240, origH = m.height || 180;
        const onMove = (mv) => {
          m.width = Math.max(80, Math.round(origW + (mv.clientX - startX)));
          m.height = Math.max(60, Math.round(origH + (mv.clientY - startY)));
          box.style.width = m.width + 'px';
          box.style.height = m.height + 'px';
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          autoResize();
          if (typeof onMediaUpdated === 'function') onMediaUpdated();
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      mediaLayer.appendChild(box);
    });
    autoResize();
  }

  function loadValue(content, query, note) {
    textarea.value = content || ''; currentQuery = query || ''; activeMatchIdx = 0;
    activeCodeLang = detectCodeLang(note, content);
    renderMedia(note);
    autoResize(); renderMirror(); updateTelemetry(); updateCaretPosition();
    if (currentQuery && matchCount > 0) setTimeout(scrollToActiveMatch, 60);
  }

  global.BN_EDITOR = { init, loadValue, renderMedia, setSearchHighlight, autoResize, updateCaretPosition, insertTextAtCursor };
})(window);
