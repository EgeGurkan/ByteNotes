/* ==========================================================================
   Byte Notes — Real-Time Search & Highlight Engine
   ========================================================================== */
(function (global) {
  'use strict';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightHtml(text, query) {
    const source = String(text || '');
    const q = (query || '').trim();
    if (!q) return escapeHtml(source);
    const rx = new RegExp(escapeRegex(q), 'gi');
    let last = 0, out = '', m;
    while ((m = rx.exec(source)) !== null) {
      out += escapeHtml(source.slice(last, m.index)) + '<mark>' + escapeHtml(m[0]) + '</mark>';
      last = m.index + m[0].length;
      if (!m[0].length) rx.lastIndex++;
    }
    return out + escapeHtml(source.slice(last));
  }

  function getContentSnippet(content, query) {
    if (!content || !query || !query.trim()) return '';
    const q = query.trim().toLowerCase();
    const idx = content.toLowerCase().indexOf(q);
    if (idx === -1) return '';
    const start = Math.max(0, idx - 22);
    const end = Math.min(content.length, idx + q.length + 36);
    const raw = (start > 0 ? '…' : '') + content.slice(start, end).replace(/\s+/g, ' ') + (end < content.length ? '…' : '');
    return highlightHtml(raw, query);
  }

  function extractGridText(grid) {
    if (!grid || !Array.isArray(grid.sheets)) return '';
    return grid.sheets.map((s) => (Array.isArray(s.rows) ? s.rows.map((r) => (Array.isArray(r) ? r.join(' ') : '')).join('\n') : '')).join('\n');
  }

  function searchNotes(notes, query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) {
      return notes.map((note) => ({ note, titleMatch: false, contentMatch: false, snippetHtml: '' }));
    }
    const results = [];
    for (const note of notes) {
      const title = (note.title || '').toLowerCase();
      // Locked notes: only the title is searchable (the stored body is ciphertext)
      const locked = !!(global.BN_NOTELOCK && global.BN_NOTELOCK.isLocked(note));
      const bodyCombined = locked ? '' : (note.content || '') + (note.grid ? '\n' + extractGridText(note.grid) : '');
      const content = bodyCombined.toLowerCase();
      const titleMatch = title.includes(q);
      const contentMatch = content.includes(q);
      if (titleMatch || contentMatch) {
        results.push({
          note,
          titleMatch,
          contentMatch,
          snippetHtml: contentMatch ? getContentSnippet(bodyCombined, query) : ''
        });
      }
    }
    return results;
  }

  function buildEditorHighlightHtml(text, query, activeIdx) {
    const source = String(text || '');
    if (!query || !query.trim()) {
      return { html: escapeHtml(source) + '\n', count: 0 };
    }
    const rx = new RegExp(escapeRegex(query.trim()), 'gi');
    let last = 0;
    let count = 0;
    let out = '';
    let m;
    while ((m = rx.exec(source)) !== null) {
      out += escapeHtml(source.slice(last, m.index));
      const cls = count === activeIdx ? 'bn-hl active' : 'bn-hl';
      out += `<mark class="${cls}" data-idx="${count}">${escapeHtml(m[0])}</mark>`;
      count++;
      last = m.index + m[0].length;
      if (m[0].length === 0) rx.lastIndex++;
    }
    out += escapeHtml(source.slice(last)) + '\n';
    return { html: out, count };
  }

  // ------------------------------------------------------------------------
  // Live DOM highlights (formatted notes, compare view, calendar) via the CSS Custom Highlight API:
  // nothing in the DOM is changed, so contenteditable content, carets and event handlers stay intact.
  // ------------------------------------------------------------------------
  const hlRegistry = new Map(); // key -> { ranges, active }
  const HL_SUPPORTED = () => !!(global.CSS && global.CSS.highlights && typeof global.Highlight === 'function');
  const HL_BLOCK = /^(DIV|P|BR|TR|TD|TH|LI|UL|OL|H1|H2|H3|H4|H5|H6|PRE|BLOCKQUOTE|SECTION|TABLE|TBODY)$/;
  const HL_SKIP = /^(SCRIPT|STYLE|TEXTAREA|INPUT|SELECT|OPTION|SVG|NOSCRIPT)$/;

  function applyHighlights() {
    if (!HL_SUPPORTED()) return;
    const all = [], act = [];
    hlRegistry.forEach((v) => { all.push(...v.ranges); if (v.active) act.push(v.active); });
    if (all.length) global.CSS.highlights.set('bn-search', new global.Highlight(...all)); else global.CSS.highlights.delete('bn-search');
    if (act.length) global.CSS.highlights.set('bn-search-active', new global.Highlight(...act)); else global.CSS.highlights.delete('bn-search-active');
  }

  function findTextRanges(root, query, skipSelector) {
    const q = String(query || '').trim();
    if (!root || !q) return [];
    const segs = []; // { node, start }
    let text = '';
    const walk = (node) => {
      for (let c = node.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { segs.push({ node: c, start: text.length }); text += c.nodeValue || ''; }
        else if (c.nodeType === 1) {
          if (HL_SKIP.test(c.tagName.toUpperCase())) continue;
          if (skipSelector && c.matches && c.matches(skipSelector)) continue;
          const block = HL_BLOCK.test(c.tagName.toUpperCase());
          if (block) text += '\u0000';
          walk(c);
          if (block) text += '\u0000';
        }
      }
    };
    walk(root);
    const rx = new RegExp(escapeRegex(q), 'gi');
    const ranges = [];
    let si = 0, m;
    const locate = (pos, isEnd) => {
      while (si + 1 < segs.length && segs[si + 1].start <= pos && !(isEnd && segs[si + 1].start === pos)) si++;
      const s = segs[si];
      return { node: s.node, off: Math.min(pos - s.start, (s.node.nodeValue || '').length) };
    };
    while ((m = rx.exec(text)) !== null) {
      if (!m[0].length) { rx.lastIndex++; continue; }
      if (ranges.length >= 2000) break;
      try {
        const a = locate(m.index, false);
        const b = locate(m.index + m[0].length, true);
        const r = document.createRange();
        r.setStart(a.node, Math.max(0, a.off)); r.setEnd(b.node, Math.max(0, b.off));
        if (!r.collapsed) ranges.push(r);
      } catch (_) {}
    }
    return ranges;
  }

  // key: owner of the highlights ('editor', 'compare', 'calendar'); activeIdx < 0 = no "current" match
  function highlightRoot(key, root, query, activeIdx, skipSelector) {
    if (!root || !query || !String(query).trim()) { clearHighlight(key); return { count: 0, active: null }; }
    const ranges = findTextRanges(root, query, skipSelector);
    let active = null;
    if (ranges.length && activeIdx != null && activeIdx >= 0) active = ranges[((activeIdx % ranges.length) + ranges.length) % ranges.length];
    hlRegistry.set(key, { ranges, active });
    applyHighlights();
    return { count: ranges.length, active };
  }

  // Arrow buttons in compare / calendar: move the "current" match; wraps around
  function stepRoot(key, delta) {
    const v = hlRegistry.get(key);
    if (!v || !v.ranges.length) return null;
    let idx = v.active ? v.ranges.indexOf(v.active) : -1;
    idx = idx < 0 ? (delta > 0 ? 0 : v.ranges.length - 1) : (idx + delta + v.ranges.length) % v.ranges.length;
    v.active = v.ranges[idx];
    applyHighlights();
    return { range: v.active, idx, count: v.ranges.length };
  }
  function rootCount(key) { const v = hlRegistry.get(key); return v ? v.ranges.length : 0; }

  function clearHighlight(key) {
    if (!hlRegistry.has(key)) return;
    hlRegistry.delete(key);
    applyHighlights();
  }

  global.BN_SEARCH = {
    escapeHtml,
    highlightHtml,
    getContentSnippet,
    searchNotes,
    buildEditorHighlightHtml,
    highlightRoot,
    clearHighlight,
    stepRoot,
    rootCount,
    highlightSupported: HL_SUPPORTED
  };
})(window);
