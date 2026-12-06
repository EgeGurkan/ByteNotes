/* ==========================================================================
   Byte Notes v2.2 — Split-View Note & Folder Compare Engine
   LCS line diff, intra-line word diff, L<->R transfers, Undo, Export .diff,
   Two-Folder SHA-256 (crypto.subtle + pure-JS fallback) + Size comparison.
   Strictly Local-Only (never synced to Cloud).
   ========================================================================== */
(function (global) {
  'use strict';

  // ------------------------------------------------------------------------
  // Pure-JS SHA-256 fallback (works on file:// where crypto.subtle may be absent)
  // ------------------------------------------------------------------------
  const K256 = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);

  function sha256Pure(bytes) {
    const len = bytes.length;
    const bitLen = len * 8;
    const paddedLen = (((len + 9 + 63) >> 6) << 6);
    const buf = new Uint8Array(paddedLen);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(uint8) {
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === 'function') {
      try {
        const digest = await global.crypto.subtle.digest('SHA-256', uint8);
        return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {}
    }
    return sha256Pure(uint8);
  }

  // ------------------------------------------------------------------------
  // LCS Line-by-Line Diff + Intra-Line Word Diff
  // ------------------------------------------------------------------------
  function normLine(line, opts) {
    let s = String(line || '');
    if (opts && opts.ignoreWhitespace) s = s.replace(/\s+/g, ' ').trim();
    if (opts && opts.ignoreCase) s = s.toLowerCase();
    return s;
  }

  function computeLineDiff(leftText, rightText, opts) {
    const L = String(leftText || '').split(/\r?\n/);
    const R = String(rightText || '').split(/\r?\n/);
    const n = L.length, m = R.length;
    const normL = L.map((x) => normLine(x, opts));
    const normR = R.map((x) => normLine(x, opts));

    // Cap DP matrix for extremely large files (> 2000 lines) with linear fallback
    if (n * m > 2500000) {
      const maxLen = Math.max(n, m);
      const rows = [];
      for (let i = 0; i < maxLen; i++) {
        const hasL = i < n, hasR = i < m;
        const type = hasL && hasR ? (normL[i] === normR[i] ? 'same' : 'mod') : hasL ? 'rem' : 'add';
        rows.push({ type, lIdx: hasL ? i : -1, rIdx: hasR ? i : -1, left: hasL ? L[i] : '', right: hasR ? R[i] : '' });
      }
      return rows;
    }

    const dp = new Uint32Array((n + 1) * (m + 1));
    const stride = m + 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (normL[i] === normR[j]) dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        else dp[i * stride + j] = Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)]);
      }
    }

    const raw = [];
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (normL[i] === normR[j]) {
        raw.push({ type: 'same', lIdx: i, rIdx: j, left: L[i], right: R[j] });
        i++; j++;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        raw.push({ type: 'rem', lIdx: i, rIdx: -1, left: L[i], right: '' });
        i++;
      } else {
        raw.push({ type: 'add', lIdx: -1, rIdx: j, left: '', right: R[j] });
        j++;
      }
    }
    while (i < n) { raw.push({ type: 'rem', lIdx: i, rIdx: -1, left: L[i], right: '' }); i++; }
    while (j < m) { raw.push({ type: 'add', lIdx: -1, rIdx: j, left: '', right: R[j] }); j++; }

    // Pair adjacent rem+add blocks into 'mod' rows for cleaner side-by-side UX
    const rows = [];
    for (let k = 0; k < raw.length; k++) {
      if (raw[k].type === 'rem' && k + 1 < raw.length && raw[k + 1].type === 'add') {
        rows.push({ type: 'mod', lIdx: raw[k].lIdx, rIdx: raw[k + 1].rIdx, left: raw[k].left, right: raw[k + 1].right });
        k++;
      } else {
        rows.push(raw[k]);
      }
    }
    return rows;
  }

  function computeWordDiffHtml(a, b) {
    const esc = global.BN_SEARCH.escapeHtml;
    const tokA = String(a || '').split(/(\s+)/);
    const tokB = String(b || '').split(/(\s+)/);
    const n = tokA.length, m = tokB.length;
    if (n * m > 40000) return { leftHtml: esc(a), rightHtml: esc(b) };
    const dp = new Uint16Array((n + 1) * (m + 1));
    const st = m + 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * st + j] = tokA[i] === tokB[j] ? dp[(i + 1) * st + (j + 1)] + 1 : Math.max(dp[(i + 1) * st + j], dp[i * st + (j + 1)]);
      }
    }
    let i = 0, j = 0, lOut = '', rOut = '';
    while (i < n && j < m) {
      if (tokA[i] === tokB[j]) { lOut += esc(tokA[i]); rOut += esc(tokB[j]); i++; j++; }
      else if (dp[(i + 1) * st + j] >= dp[i * st + (j + 1)]) { lOut += `<span class="cd-del">${esc(tokA[i])}</span>`; i++; }
      else { rOut += `<span class="cd-ins">${esc(tokB[j])}</span>`; j++; }
    }
    while (i < n) { lOut += `<span class="cd-del">${esc(tokA[i++])}</span>`; }
    while (j < m) { rOut += `<span class="cd-ins">${esc(tokB[j++])}</span>`; }
    return { leftHtml: lOut, rightHtml: rOut };
  }

  function formatBytes(b) {
    if (b == null || isNaN(b)) return '—';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function isTextExt(name) {
    return /\.(txt|md|json|js|ts|css|html|htm|xml|csv|yaml|yml|ini|cfg|bat|cmd|ps1|reg|py|cs|java|gradle|sh|log|sql)$/i.test(name || '');
  }

  // Runtime folder data cache (non-persisted handles/files)
  const folderRuntime = new Map(); // jobId -> { leftFiles: Map, rightFiles: Map, leftHandle, rightHandle }

  function getRuntime(jobId) {
    if (!folderRuntime.has(jobId)) folderRuntime.set(jobId, { leftFiles: new Map(), rightFiles: new Map(), leftHandle: null, rightHandle: null, undoStack: [], activeDiffPos: -1 });
    return folderRuntime.get(jobId);
  }

  async function scanWebDirectoryHandle(dirHandle, prefix, outMap) {
    for await (const [name, entry] of dirHandle.entries()) {
      const rel = prefix ? prefix + '/' + name : name;
      if (entry.kind === 'directory') {
        await scanWebDirectoryHandle(entry, rel, outMap);
      } else if (entry.kind === 'file') {
        const file = await entry.getFile();
        const buf = new Uint8Array(await file.arrayBuffer());
        const hash = await sha256Hex(buf);
        outMap.set(rel, { relPath: rel, size: file.size, sha256: hash, isText: isTextExt(name), file, handle: entry });
      }
    }
  }

  async function scanFileList(fileList) {
    const outMap = new Map();
    for (const file of Array.from(fileList || [])) {
      const rawRel = file.webkitRelativePath || file.name;
      const parts = rawRel.split('/');
      const rel = parts.length > 1 ? parts.slice(1).join('/') : rawRel;
      const buf = new Uint8Array(await file.arrayBuffer());
      const hash = await sha256Hex(buf);
      outMap.set(rel, { relPath: rel, size: file.size, sha256: hash, isText: isTextExt(file.name), file });
    }
    return outMap;
  }

  async function loadFolderSide(job, side, folderPath) {
    const rt = getRuntime(job.id);
    if (global.BN_BRIDGE.isDesktop && folderPath) {
      const res = await global.BN_BRIDGE.scanFolderWithSha256(folderPath);
      const map = new Map();
      (res.files || []).forEach((f) => map.set(f.relPath, f));
      if (side === 'left') { job.leftFolderPath = folderPath; rt.leftFiles = map; }
      else { job.rightFolderPath = folderPath; rt.rightFiles = map; }
      job.title = `${(job.leftFolderPath || 'Left').split(/[\\/]/).pop()} vs ${(job.rightFolderPath || 'Right').split(/[\\/]/).pop()}`;
      global.BN_STORAGE.persist();
      return true;
    }
    return false;
  }

  function buildFolderDiffRows(rt, query) {
    const allPaths = Array.from(new Set([...rt.leftFiles.keys(), ...rt.rightFiles.keys()])).sort();
    const q = (query || '').trim().toLowerCase();
    const rows = [];
    allPaths.forEach((rel) => {
      if (q && !rel.toLowerCase().includes(q)) return;
      const l = rt.leftFiles.get(rel) || null;
      const r = rt.rightFiles.get(rel) || null;
      let status = 'same';
      if (l && !r) status = 'rem';
      else if (!l && r) status = 'add';
      else if (l.size !== r.size || l.sha256 !== r.sha256) status = 'mod';
      rows.push({ relPath: rel, left: l, right: r, status });
    });
    return rows;
  }

  // ------------------------------------------------------------------------
  // Main Compare View Renderer
  // ------------------------------------------------------------------------
  function renderCompareView(job, callbacks) {
    const container = document.getElementById('compareView');
    if (!container || !job) return;
    const t = global.BN_I18N.t;
    const esc = global.BN_SEARCH.escapeHtml;
    const rt = getRuntime(job.id);
    const notes = global.BN_STORAGE.getActiveNotes();

    if (job.kind === 'notes') {
      if (!job.leftNoteId && notes[0]) job.leftNoteId = notes[0].id;
      if (!job.rightNoteId && notes[1]) job.rightNoteId = notes[1].id;
      else if (!job.rightNoteId && notes[0]) job.rightNoteId = notes[0].id;
    }

    const leftNote = job.kind === 'notes' ? global.BN_STORAGE.getNoteById(job.leftNoteId) : null;
    const rightNote = job.kind === 'notes' ? global.BN_STORAGE.getNoteById(job.rightNoteId) : null;

    let diffRows = [];
    let stats = { same: 0, mod: 0, add: 0, rem: 0 };

    if (job.kind === 'notes') {
      diffRows = computeLineDiff(leftNote ? leftNote.content : '', rightNote ? rightNote.content : '', {
        ignoreWhitespace: !!job.ignoreWhitespace,
        ignoreCase: !!job.ignoreCase
      });
      diffRows.forEach((r) => { stats[r.type] = (stats[r.type] || 0) + 1; });
    } else {
      diffRows = buildFolderDiffRows(rt, job.folderSearch || '');
      diffRows.forEach((r) => { stats[r.status] = (stats[r.status] || 0) + 1; });
    }

    const filter = job.filter || 'all';
    const visibleRows = diffRows.filter((r) => {
      const k = job.kind === 'notes' ? r.type : r.status;
      if (filter === 'diff') return k !== 'same';
      if (filter === 'same') return k === 'same';
      return true;
    });

    const noteOptsHtml = (selId) =>
      notes.map((n) => `<option value="${n.id}" ${n.id === selId ? 'selected' : ''}>${esc(n.title || t('untitled'))}</option>`).join('');

    container.innerHTML = `
      <div class="compare-header">
        <div class="compare-row">
          <div class="compare-group">
            <div class="segmented">
              <button type="button" class="${job.kind === 'notes' ? 'active' : ''}" data-cmode="notes">📄 ${t('cmpModeNotes')}</button>
              <button type="button" class="${job.kind === 'folders' ? 'active' : ''}" data-cmode="folders">📁 ${t('cmpModeFolders')}</button>
            </div>
            <div class="segmented">
              <button type="button" class="${filter === 'all' ? 'active' : ''}" data-cfilter="all">${t('cmpFilterAll')}</button>
              <button type="button" class="${filter === 'diff' ? 'active' : ''}" data-cfilter="diff">${t('cmpFilterDiff')}</button>
              <button type="button" class="${filter === 'same' ? 'active' : ''}" data-cfilter="same">${t('cmpFilterSame')}</button>
            </div>
          </div>
          <div class="compare-group">
            ${job.kind === 'notes' ? `
              <label class="compare-toggle-lbl"><input type="checkbox" id="cmpIgnoreWs" ${job.ignoreWhitespace ? 'checked' : ''} />${t('cmpIgnoreWs')}</label>
              <label class="compare-toggle-lbl"><input type="checkbox" id="cmpIgnoreCase" ${job.ignoreCase ? 'checked' : ''} />${t('cmpIgnoreCase')}</label>
              <button type="button" class="canvas-chip-btn" id="btnCmpPrev" title="Prev Diff">▲</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpNext" title="Next Diff">▼</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpCopyAllLR" title="${t('cmpCopyAllLR')}">All →</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpCopyAllRL" title="${t('cmpCopyAllRL')}">← All</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpUndo" ${rt.undoStack.length ? '' : 'disabled'} title="${t('cmpUndo')}">↶</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpExportDiff">.diff</button>
            ` : `
              <input id="cmpFolderSearch" class="bn-input" style="height:27px;width:160px;" placeholder="${t('searchPlaceholder')}" value="${esc(job.folderSearch || '')}" />
              <button type="button" class="canvas-chip-btn" id="btnCmpFolderAllLR">All →</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpFolderAllRL">← All</button>
            `}
          </div>
        </div>

        ${job.kind === 'notes' ? `
          <div class="compare-selectors">
            <select id="cmpLeftNoteSel" class="compare-select">${noteOptsHtml(job.leftNoteId)}</select>
            <button type="button" class="canvas-chip-btn" id="btnCmpSwap" title="${t('cmpSwap')}">⇄</button>
            <select id="cmpRightNoteSel" class="compare-select">${noteOptsHtml(job.rightNoteId)}</select>
          </div>
        ` : `
          <div class="folder-drop-grid">
            <div class="folder-drop-zone" id="cmpDropLeft" data-side="left">
              <div class="folder-drop-title">📂 ${t('cmpLeftFolder')}</div>
              <div class="folder-drop-path">${esc(job.leftFolderPath || t('cmpDropHint'))}</div>
            </div>
            <div class="folder-drop-zone" id="cmpDropRight" data-side="right">
              <div class="folder-drop-title">📂 ${t('cmpRightFolder')}</div>
              <div class="folder-drop-path">${esc(job.rightFolderPath || t('cmpDropHint'))}</div>
            </div>
          </div>
        `}

        <div class="compare-stats">
          <span class="cstat same">${t('cmpStatSame')}: ${stats.same}</span>
          <span class="cstat mod">${t('cmpStatMod')}: ${stats.mod}</span>
          <span class="cstat add">${t('cmpStatAdd')}: ${stats.add}</span>
          <span class="cstat rem">${t('cmpStatRem')}: ${stats.rem}</span>
        </div>
      </div>

      <div class="compare-body" id="compareBodyScroll">
        ${job.kind === 'notes' ? renderNotesDiffTable(visibleRows, rt.activeDiffPos) : renderFolderDiffTable(visibleRows, t, esc)}
      </div>
    `;

    bindCompareEvents(container, job, diffRows, visibleRows, leftNote, rightNote, callbacks);
  }

  function renderNotesDiffTable(rows, activeDiffPos) {
    const esc = global.BN_SEARCH.escapeHtml;
    if (!rows.length) return `<div style="padding:28px;text-align:center;opacity:0.6;">No matching lines.</div>`;
    let diffCounter = 0;
    const trs = rows.map((r, idx) => {
      const isDiff = r.type !== 'same';
      const isActive = isDiff && diffCounter === activeDiffPos;
      if (isDiff) diffCounter++;
      let leftHtml = esc(r.left), rightHtml = esc(r.right);
      if (r.type === 'mod') {
        const wd = computeWordDiffHtml(r.left, r.right);
        leftHtml = wd.leftHtml; rightHtml = wd.rightHtml;
      }
      const midBtns = isDiff
        ? `<button type="button" class="diff-xfer-btn" data-xfer="lr" data-ridx="${idx}" title="Left → Right">→</button>` +
          `<button type="button" class="diff-xfer-btn" data-xfer="rl" data-ridx="${idx}" title="Right → Left">←</button>`
        : '·';
      return `<tr class="diff-row-${r.type} ${isActive ? 'diff-row-active' : ''}" data-diff-row="${isDiff ? '1' : '0'}">` +
        `<td class="diff-ln">${r.lIdx >= 0 ? r.lIdx + 1 : ''}</td>` +
        `<td class="diff-left">${leftHtml}</td>` +
        `<td class="diff-mid">${midBtns}</td>` +
        `<td class="diff-ln">${r.rIdx >= 0 ? r.rIdx + 1 : ''}</td>` +
        `<td class="diff-right">${rightHtml}</td></tr>`;
    }).join('');
    return `<table class="diff-table"><tbody>${trs}</tbody></table>`;
  }

  function renderFolderDiffTable(rows, t, esc) {
    if (!rows.length) return `<div style="padding:28px;text-align:center;opacity:0.6;">${t('cmpFolderEmpty')}</div>`;
    const labelMap = { same: t('cmpStatusSame'), mod: t('cmpStatusMod'), rem: t('cmpStatusLeftOnly'), add: t('cmpStatusRightOnly') };
    const trs = rows.map((r, idx) => {
      const canDiffText = r.status === 'mod' && r.left && r.right && (r.left.isText || r.right.isText);
      const pathCell = canDiffText
        ? `<button type="button" class="fdiff-path-btn" data-fdiff-open="${idx}">🔍 ${esc(r.relPath)}</button>`
        : `<span style="font-family:var(--font-mono);font-size:12px;">${esc(r.relPath)}</span>`;
      const xfer = r.status !== 'same'
        ? `${r.left ? `<button type="button" class="diff-xfer-btn" data-fxfer="lr" data-fidx="${idx}" title="Copy Left → Right">→</button>` : ''}` +
          `${r.right ? `<button type="button" class="diff-xfer-btn" data-fxfer="rl" data-fidx="${idx}" title="Copy Right → Left">←</button>` : ''}`
        : '✓';
      return `<tr>` +
        `<td>${pathCell}</td>` +
        `<td><span class="cstat ${r.status}">${labelMap[r.status] || r.status}</span></td>` +
        `<td class="fdiff-hash" title="${r.left ? r.left.sha256 : ''}">${r.left ? formatBytes(r.left.size) + ' · ' + r.left.sha256.slice(0, 12) : '—'}</td>` +
        `<td style="text-align:center;">${xfer}</td>` +
        `<td class="fdiff-hash" title="${r.right ? r.right.sha256 : ''}">${r.right ? formatBytes(r.right.size) + ' · ' + r.right.sha256.slice(0, 12) : '—'}</td></tr>`;
    }).join('');
    return `<table class="fdiff-table"><thead><tr><th>Path</th><th>Status</th><th>Left (Size · SHA-256)</th><th>Transfer</th><th>Right (Size · SHA-256)</th></tr></thead><tbody>${trs}</tbody></table>`;
  }

  function applyNoteTransfer(job, leftNote, rightNote, row, dir, callbacks) {
    if (!leftNote || !rightNote) return;
    const rt = getRuntime(job.id);
    rt.undoStack.push({ leftContent: leftNote.content, rightContent: rightNote.content });
    if (rt.undoStack.length > 30) rt.undoStack.shift();

    const L = String(leftNote.content || '').split(/\r?\n/);
    const R = String(rightNote.content || '').split(/\r?\n/);
    if (dir === 'lr') {
      if (row.type === 'mod') R[row.rIdx] = row.left;
      else if (row.type === 'rem') R.splice(Math.min(row.lIdx, R.length), 0, row.left);
      else if (row.type === 'add') R.splice(row.rIdx, 1);
      const next = R.join('\n');
      global.BN_STORAGE.updateNote(rightNote.id, { content: next });
      if (rightNote.localFilePath && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.saveLocalFile(rightNote.localFilePath, next).catch(() => {});
    } else {
      if (row.type === 'mod') L[row.lIdx] = row.right;
      else if (row.type === 'add') L.splice(Math.min(row.rIdx, L.length), 0, row.right);
      else if (row.type === 'rem') L.splice(row.lIdx, 1);
      const next = L.join('\n');
      global.BN_STORAGE.updateNote(leftNote.id, { content: next });
      if (leftNote.localFilePath && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.saveLocalFile(leftNote.localFilePath, next).catch(() => {});
    }
    if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
    renderCompareView(job, callbacks);
  }

  async function copyFolderFile(job, row, dir, callbacks) {
    const rt = getRuntime(job.id);
    const srcEntry = dir === 'lr' ? row.left : row.right;
    if (!srcEntry) return;
    if (global.BN_BRIDGE.isDesktop && job.leftFolderPath && job.rightFolderPath) {
      const destBase = dir === 'lr' ? job.rightFolderPath : job.leftFolderPath;
      const srcBase = dir === 'lr' ? job.leftFolderPath : job.rightFolderPath;
      const sep = destBase.includes('\\') ? '\\' : '/';
      const srcPath = srcEntry.fullPath || (srcBase.replace(/[\\/]+$/, '') + sep + row.relPath.replace(/\//g, sep));
      const destPath = destBase.replace(/[\\/]+$/, '') + sep + row.relPath.replace(/\//g, sep);
      await global.BN_BRIDGE.copyFileBridge(srcPath, destPath);
      await loadFolderSide(job, dir === 'lr' ? 'right' : 'left', destBase);
      renderCompareView(job, callbacks);
      return;
    }
    // Web File System Access write or download fallback
    const targetHandle = dir === 'lr' ? rt.rightHandle : rt.leftHandle;
    if (targetHandle && srcEntry.file) {
      const parts = row.relPath.split('/');
      let curDir = targetHandle;
      for (let i = 0; i < parts.length - 1; i++) curDir = await curDir.getDirectoryHandle(parts[i], { create: true });
      const fh = await curDir.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(await srcEntry.file.arrayBuffer());
      await w.close();
      const map = new Map();
      await scanWebDirectoryHandle(targetHandle, '', map);
      if (dir === 'lr') rt.rightFiles = map; else rt.leftFiles = map;
      renderCompareView(job, callbacks);
      return;
    }
    if (srcEntry.file) {
      const url = URL.createObjectURL(srcEntry.file);
      const a = document.createElement('a'); a.href = url; a.download = srcEntry.file.name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function decodeFileSmartText(file) {
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) {
      return new TextDecoder('utf-16le').decode(u8.subarray(2));
    }
    if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) {
      return new TextDecoder('utf-16be').decode(u8.subarray(2));
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(u8);
  }

  function bindCompareEvents(container, job, diffRows, visibleRows, leftNote, rightNote, callbacks) {
    const rt = getRuntime(job.id);
    container.querySelectorAll('[data-cmode]').forEach((b) => b.addEventListener('click', () => {
      job.kind = b.getAttribute('data-cmode'); global.BN_STORAGE.persist(); renderCompareView(job, callbacks);
    }));
    container.querySelectorAll('[data-cfilter]').forEach((b) => b.addEventListener('click', () => {
      job.filter = b.getAttribute('data-cfilter'); global.BN_STORAGE.persist(); renderCompareView(job, callbacks);
    }));

    if (job.kind === 'notes') {
      const lSel = container.querySelector('#cmpLeftNoteSel'), rSel = container.querySelector('#cmpRightNoteSel');
      const updateTitle = () => {
        const ln = global.BN_STORAGE.getNoteById(job.leftNoteId), rn = global.BN_STORAGE.getNoteById(job.rightNoteId);
        job.title = `${(ln && ln.title) || 'Note A'} vs ${(rn && rn.title) || 'Note B'}`;
        global.BN_STORAGE.persist();
        if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
      };
      lSel.addEventListener('change', () => { job.leftNoteId = lSel.value; updateTitle(); renderCompareView(job, callbacks); });
      rSel.addEventListener('change', () => { job.rightNoteId = rSel.value; updateTitle(); renderCompareView(job, callbacks); });
      container.querySelector('#btnCmpSwap').addEventListener('click', () => { const tmp = job.leftNoteId; job.leftNoteId = job.rightNoteId; job.rightNoteId = tmp; updateTitle(); renderCompareView(job, callbacks); });
      container.querySelector('#cmpIgnoreWs').addEventListener('change', (e) => { job.ignoreWhitespace = e.target.checked; renderCompareView(job, callbacks); });
      container.querySelector('#cmpIgnoreCase').addEventListener('change', (e) => { job.ignoreCase = e.target.checked; renderCompareView(job, callbacks); });

      const jumpDiff = (delta) => {
        const els = Array.from(container.querySelectorAll('tr[data-diff-row="1"]'));
        if (!els.length) return;
        rt.activeDiffPos = (rt.activeDiffPos + delta + els.length) % els.length;
        renderCompareView(job, callbacks);
        const activeEl = container.querySelector('tr.diff-row-active');
        if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      container.querySelector('#btnCmpPrev').addEventListener('click', () => jumpDiff(-1));
      container.querySelector('#btnCmpNext').addEventListener('click', () => jumpDiff(1));

      container.querySelector('#btnCmpCopyAllLR').addEventListener('click', () => {
        if (!leftNote || !rightNote) return;
        rt.undoStack.push({ leftContent: leftNote.content, rightContent: rightNote.content });
        global.BN_STORAGE.updateNote(rightNote.id, { content: leftNote.content });
        if (rightNote.localFilePath && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.saveLocalFile(rightNote.localFilePath, leftNote.content).catch(() => {});
        if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
        renderCompareView(job, callbacks);
      });
      container.querySelector('#btnCmpCopyAllRL').addEventListener('click', () => {
        if (!leftNote || !rightNote) return;
        rt.undoStack.push({ leftContent: leftNote.content, rightContent: rightNote.content });
        global.BN_STORAGE.updateNote(leftNote.id, { content: rightNote.content });
        if (leftNote.localFilePath && global.BN_BRIDGE.isDesktop) global.BN_BRIDGE.saveLocalFile(leftNote.localFilePath, rightNote.content).catch(() => {});
        if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
        renderCompareView(job, callbacks);
      });
      container.querySelector('#btnCmpUndo').addEventListener('click', () => {
        const snap = rt.undoStack.pop(); if (!snap || !leftNote || !rightNote) return;
        global.BN_STORAGE.updateNote(leftNote.id, { content: snap.leftContent });
        global.BN_STORAGE.updateNote(rightNote.id, { content: snap.rightContent });
        if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
        renderCompareView(job, callbacks);
      });
      container.querySelector('#btnCmpExportDiff').addEventListener('click', () => {
        const lines = diffRows.map((r) => (r.type === 'same' ? '  ' + r.left : r.type === 'rem' ? '- ' + r.left : r.type === 'add' ? '+ ' + r.right : `- ${r.left}\n+ ${r.right}`));
        const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = (job.title || 'compare').replace(/[\\/:*?"<>|]/g, '_') + '.diff';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      container.querySelectorAll('[data-xfer]').forEach((b) => {
        b.addEventListener('click', () => applyNoteTransfer(job, leftNote, rightNote, visibleRows[Number(b.getAttribute('data-ridx'))], b.getAttribute('data-xfer'), callbacks));
      });

      // #9 & #15: Side-specific Drag & Drop onto Compare Left or Right pane (NEVER opens as separate note!)
      const bodyScroll = container.querySelector('#compareBodyScroll');
      if (bodyScroll) {
        const t = global.BN_I18N.t;
        const detectSide = (ev) => {
          const rect = bodyScroll.getBoundingClientRect();
          return (ev.clientX < rect.left + rect.width / 2) ? 'left' : 'right';
        };
        const clearDragSide = () => {
          bodyScroll.classList.remove('drag-side-left', 'drag-side-right');
          bodyScroll.removeAttribute('data-drop-label');
        };
        bodyScroll.addEventListener('dragover', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          const side = detectSide(ev);
          bodyScroll.classList.toggle('drag-side-left', side === 'left');
          bodyScroll.classList.toggle('drag-side-right', side === 'right');
          bodyScroll.setAttribute('data-drop-label', side === 'left' ? t('cmpDropLeftHint') : t('cmpDropRightHint'));
        });
        bodyScroll.addEventListener('dragleave', (ev) => {
          if (!bodyScroll.contains(ev.relatedTarget)) clearDragSide();
        });
        bodyScroll.addEventListener('drop', async (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          const side = detectSide(ev);
          clearDragSide();

          const currentSideNote = side === 'left' ? leftNote : rightNote;
          const loadIntoSide = async (newNoteId) => {
            if (side === 'left') job.leftNoteId = newNoteId;
            else job.rightNoteId = newNoteId;
            updateTitle();
            renderCompareView(job, callbacks);
          };

          const performReplace = async () => {
            const plain = ev.dataTransfer && ev.dataTransfer.getData ? ev.dataTransfer.getData('text/plain') : '';
            if (plain && plain.startsWith('note:')) {
              const draggedId = plain.slice(5);
              if (global.BN_STORAGE.getNoteById(draggedId)) {
                await loadIntoSide(draggedId);
                return;
              }
            }
            const files = ev.dataTransfer && ev.dataTransfer.files;
            if (files && files.length) {
              const f = files[0];
              const text = await decodeFileSmartText(f);
              const dot = f.name.lastIndexOf('.');
              const ext = dot !== -1 ? f.name.slice(dot).toLowerCase() : '';
              const tempNote = global.BN_STORAGE.createNote({
                title: f.name, content: text, isLocalOnly: true, fileExt: ext, dirty: false, select: false
              });
              if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
              await loadIntoSide(tempNote.id);
            }
          };

          if (currentSideNote && currentSideNote.dirty && callbacks && typeof callbacks.onConfirmReplaceUnsaved === 'function') {
            callbacks.onConfirmReplaceUnsaved(currentSideNote, performReplace);
          } else {
            await performReplace();
          }
        });
      }
    } else {
      const fSearch = container.querySelector('#cmpFolderSearch');
      fSearch.addEventListener('input', () => { job.folderSearch = fSearch.value; renderCompareView(job, callbacks); });

      const pickSideFolder = async (side) => {
        if (global.BN_BRIDGE.isDesktop) {
          try { const res = await global.BN_BRIDGE.pickFolder(); if (res && res.path) { await loadFolderSide(job, side, res.path); if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged(); renderCompareView(job, callbacks); } } catch (_) {}
          return;
        }
        if (typeof global.showDirectoryPicker === 'function') {
          try {
            const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
            const map = new Map();
            await scanWebDirectoryHandle(handle, '', map);
            if (side === 'left') { job.leftFolderPath = handle.name; rt.leftHandle = handle; rt.leftFiles = map; }
            else { job.rightFolderPath = handle.name; rt.rightHandle = handle; rt.rightFiles = map; }
            job.title = `${job.leftFolderPath || 'Left'} vs ${job.rightFolderPath || 'Right'}`;
            global.BN_STORAGE.persist();
            if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
            renderCompareView(job, callbacks);
            return;
          } catch (_) {}
        }
        // Mobile / Android fallback via webkitdirectory input
        const inp = document.createElement('input');
        inp.type = 'file'; inp.multiple = true; inp.setAttribute('webkitdirectory', '');
        inp.addEventListener('change', async () => {
          if (!inp.files || !inp.files.length) return;
          const map = await scanFileList(inp.files);
          const rootName = (inp.files[0].webkitRelativePath || 'Folder').split('/')[0];
          if (side === 'left') { job.leftFolderPath = rootName; rt.leftFiles = map; }
          else { job.rightFolderPath = rootName; rt.rightFiles = map; }
          job.title = `${job.leftFolderPath || 'Left'} vs ${job.rightFolderPath || 'Right'}`;
          global.BN_STORAGE.persist();
          if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
          renderCompareView(job, callbacks);
        });
        inp.click();
      };

      ['cmpDropLeft', 'cmpDropRight'].forEach((id) => {
        const zone = container.querySelector('#' + id);
        const side = zone.getAttribute('data-side');
        zone.addEventListener('click', () => pickSideFolder(side));
        zone.addEventListener('dragover', (ev) => { ev.preventDefault(); zone.classList.add('drag-over'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
        zone.addEventListener('drop', async (ev) => {
          ev.preventDefault(); zone.classList.remove('drag-over');
          // Desktop WebView2 real OS drop path via postMessageWithAdditionalObjects
          if (global.BN_BRIDGE.isDesktop && global.chrome && global.chrome.webview && typeof global.chrome.webview.postMessageWithAdditionalObjects === 'function' && ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
            global.chrome.webview.postMessageWithAdditionalObjects(JSON.stringify({ action: 'osDrop', target: 'compare-' + side, jobId: job.id }), ev.dataTransfer.files);
            return;
          }
          if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) {
            const map = await scanFileList(ev.dataTransfer.files);
            if (side === 'left') { job.leftFolderPath = 'Dropped (' + map.size + ')'; rt.leftFiles = map; }
            else { job.rightFolderPath = 'Dropped (' + map.size + ')'; rt.rightFiles = map; }
            renderCompareView(job, callbacks);
          }
        });
      });

      container.querySelectorAll('[data-fxfer]').forEach((b) => {
        b.addEventListener('click', () => copyFolderFile(job, visibleRows[Number(b.getAttribute('data-fidx'))], b.getAttribute('data-fxfer'), callbacks));
      });
      container.querySelector('#btnCmpFolderAllLR').addEventListener('click', async () => {
        for (const r of visibleRows) if (r.status === 'rem' || r.status === 'mod') await copyFolderFile(job, r, 'lr', callbacks);
      });
      container.querySelector('#btnCmpFolderAllRL').addEventListener('click', async () => {
        for (const r of visibleRows) if (r.status === 'add' || r.status === 'mod') await copyFolderFile(job, r, 'rl', callbacks);
      });
      container.querySelectorAll('[data-fdiff-open]').forEach((b) => {
        b.addEventListener('click', async () => {
          const row = visibleRows[Number(b.getAttribute('data-fdiff-open'))];
          if (!row || !row.left || !row.right) return;
          let lText = '', rText = '';
          if (global.BN_BRIDGE.isDesktop && row.left.fullPath && row.right.fullPath) {
            const lr = await global.BN_BRIDGE.readTextFileBridge(row.left.fullPath);
            const rr = await global.BN_BRIDGE.readTextFileBridge(row.right.fullPath);
            lText = (lr && lr.content) || ''; rText = (rr && rr.content) || '';
          } else if (row.left.file && row.right.file) {
            lText = await row.left.file.text(); rText = await row.right.file.text();
          }
          if (callbacks && callbacks.onOpenInlineFileDiff) callbacks.onOpenInlineFileDiff(row.relPath, lText, rText);
        });
      });
    }
  }

  global.BN_COMPARE = {
    sha256Hex,
    decodeFileSmartText,
    computeLineDiff,
    computeWordDiffHtml,
    loadFolderSide,
    renderCompareView
  };
})(window);