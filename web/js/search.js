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
      .replace(/"/g, '&quot;');
  }

  function escapeRegex(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlightHtml(text, query) {
    const safe = escapeHtml(text);
    if (!query || !query.trim()) return safe;
    const rx = new RegExp(escapeRegex(query.trim()), 'gi');
    return safe.replace(rx, (m) => '<mark>' + m + '</mark>');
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

  global.BN_SEARCH = {
    escapeHtml,
    highlightHtml,
    getContentSnippet,
    searchNotes,
    buildEditorHighlightHtml
  };
})(window);
