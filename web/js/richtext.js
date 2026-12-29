/* ==========================================================================
   Byte Notes — Rich text (bold / italic / underline / overline / strike / size)
   - Plain notes keep the fast <textarea> editor. A note becomes "rich" the first time a
     selection is formatted, or when formatted text is pasted with "keep formatting".
   - Rich notes are edited in a sanitized contenteditable (#richEditor). note.content always
     stays the plain text (search, sync to older versions, local files); note.richHtml holds the
     sanitized HTML and note.richFor a fingerprint of the plain text it belongs to, so a copy
     whose text was changed elsewhere (older app version) silently falls back to plain text.
   ========================================================================== */
(function (global) {
  'use strict';

  const TAG_MAP = {
    B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', INS: 'u', S: 's', STRIKE: 's', DEL: 's',
    BR: 'br', DIV: 'div', P: 'div', SPAN: 'span', FONT: 'span',
    UL: 'ul', OL: 'ol', LI: 'li', H1: 'h1', H2: 'h2', H3: 'h3', BLOCKQUOTE: 'blockquote'
  };
  const BLOCKISH = new Set(['SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'H4', 'H5', 'H6', 'PRE', 'TABLE', 'TR', 'DL', 'DT', 'DD', 'FIGURE', 'FIGCAPTION', 'ADDRESS', 'CENTER']);
  const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'HEAD', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'IMG', 'PICTURE', 'VIDEO', 'AUDIO', 'CANVAS', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA', 'FORM', 'XML']);
  const FONT_TAG_EM = { 1: 0.63, 2: 0.82, 3: 1, 4: 1.13, 5: 1.5, 6: 2, 7: 3 };
  const KEYWORD_EM = { 'xx-small': 0.6, 'x-small': 0.63, small: 0.82, medium: 1, large: 1.13, 'x-large': 1.5, 'xx-large': 2, 'xxx-large': 3, smaller: 0.83, larger: 1.2 };
  const MIN_EM = 0.6, MAX_EM = 3;

  const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const clampEm = (v) => Math.max(MIN_EM, Math.min(MAX_EM, v));

  function parseFontSizeEm(raw) {
    const v = String(raw || '').trim().toLowerCase();
    if (!v) return 0;
    if (KEYWORD_EM[v]) return KEYWORD_EM[v];
    const m = v.match(/^([\d.]+)(px|pt|em|rem|%)$/);
    if (!m) return 0;
    const n = parseFloat(m[1]); if (!isFinite(n) || n <= 0) return 0;
    const em = m[2] === 'px' ? n / 16 : m[2] === 'pt' ? n / 12 : m[2] === '%' ? n / 100 : n;
    return Math.abs(em - 1) < 0.04 ? 0 : clampEm(em);
  }

  // Sanitize any HTML (pasted from the web/Word/Docs, or stored) down to a tiny safe subset.
  function sanitize(html) {
    const doc = new DOMParser().parseFromString('<body>' + String(html || '') + '</body>', 'text/html');
    const out = document.createElement('div');
    const walk = (src, dst, inh) => {
      src.childNodes.forEach((node) => {
        if (node.nodeType === 3) { dst.appendChild(document.createTextNode(node.nodeValue)); return; }
        if (node.nodeType !== 1) return;
        const tag = node.tagName.toUpperCase();
        if (DROP.has(tag) || tag.includes(':')) {
          if (tag.includes(':') && !DROP.has(tag)) walk(node, dst, inh); // Word's <o:p> etc.: keep the text
          return;
        }
        const st = node.style || {};
        let mapped = TAG_MAP[tag] || (BLOCKISH.has(tag) ? 'div' : (tag === 'TD' || tag === 'TH' ? 'span' : ''));
        // Google Docs wraps everything in <b style="font-weight:normal">
        if (mapped === 'b' && /^(normal|[1-5]00)$/.test(String(st.fontWeight || '').trim())) mapped = 'span';
        // Avoid redundant nested <b><b>, <i><i>, <u><u>, <s><s> from pasted HTML
        if ((mapped === 'b' && inh.b) || (mapped === 'i' && inh.i) || (mapped === 'u' && inh.u) || (mapped === 's' && inh.s)) mapped = 'span';
        let el = mapped ? document.createElement(mapped) : null;
        let inner = el || dst;
        if (el) dst.appendChild(el);
        // Inline styles -> semantic wrappers / a minimal span style
        const fw = String(st.fontWeight || '').trim();
        const wantBold = !inh.b && mapped !== 'b' && (fw === 'bold' || fw === 'bolder' || (/^\d+$/.test(fw) && Number(fw) >= 600));
        const wantItalic = !inh.i && mapped !== 'i' && /italic|oblique/.test(String(st.fontStyle || ''));
        const deco = String(st.textDecorationLine || st.textDecoration || '');
        const wantU = !inh.u && mapped !== 'u' && /underline/.test(deco);
        const wantS = !inh.s && mapped !== 's' && /line-through/.test(deco);
        const wantO = /overline/.test(deco);
        let em = parseFontSizeEm(st.fontSize);
        if (tag === 'FONT' && node.getAttribute('size')) { const fs = FONT_TAG_EM[Number(node.getAttribute('size'))]; if (fs && fs !== 1) em = fs; }
        // Text colour is kept only when it was set with the format bar (data-bn-c): colours pasted
        // from web pages would often be unreadable on the dark themes.
        const col = node.hasAttribute && node.hasAttribute('data-bn-c') ? toHexColor(st.color) : '';
        if (em || wantO || col) {
          const sp = (mapped === 'span' && el) ? el : document.createElement('span');
          if (em) sp.style.fontSize = em.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') + 'em';
          if (wantO) sp.style.textDecorationLine = 'overline';
          if (col) { sp.style.color = col; sp.setAttribute('data-bn-c', '1'); }
          if (sp !== el) { inner.appendChild(sp); inner = sp; }
        }
        [[wantBold, 'b'], [wantItalic, 'i'], [wantU, 'u'], [wantS, 's']].forEach(([on, t]) => {
          if (!on) return; const w = document.createElement(t); inner.appendChild(w); inner = w;
        });
        const nextInh = { b: inh.b || mapped === 'b' || wantBold, i: inh.i || mapped === 'i' || wantItalic, u: inh.u || mapped === 'u' || wantU, s: inh.s || mapped === 's' || wantS };
        if (mapped !== 'br') walk(node, inner, nextInh);
      });
    };
    walk(doc.body, out, { b: false, i: false, u: false, s: false });
    // Unwrap style-less spans, drop empty inline wrappers
    out.querySelectorAll('span').forEach((sp) => { if (!sp.getAttribute('style')) sp.replaceWith(...Array.from(sp.childNodes)); });
    out.querySelectorAll('b,i,u,s,span').forEach((x) => { if (!x.textContent && !x.querySelector('br')) x.remove(); });
    return out.innerHTML;
  }

  function normalizeInlineTags(root) {
    if (!root) return;
    // Normalize <strong> -> <b>, <em> -> <i>, <strike>/<del> -> <s> and unwrap nested duplicates (<b><b>)
    const map = { STRONG: 'b', EM: 'i', STRIKE: 's', DEL: 's' };
    Object.keys(map).forEach((oldTag) => {
      root.querySelectorAll(oldTag.toLowerCase()).forEach((el) => {
        const rep = document.createElement(map[oldTag]);
        while (el.firstChild) rep.appendChild(el.firstChild);
        el.replaceWith(rep);
      });
    });
    ['b', 'i', 'u', 's'].forEach((tag) => {
      let changed = true, guard = 0;
      while (changed && guard++ < 8) {
        changed = false;
        root.querySelectorAll(tag + ' ' + tag).forEach((inner) => {
          inner.replaceWith(...Array.from(inner.childNodes));
          changed = true;
        });
      }
    });
    // Also strip inline font-weight:bold/700 on spans already inside <b>
    root.querySelectorAll('b span[style*="font-weight"]').forEach((sp) => {
      sp.style.fontWeight = '';
      if (!sp.getAttribute('style')) sp.replaceWith(...Array.from(sp.childNodes));
    });
  }

  function isSelectionEntirelyInTag(range, tagUpper) {
    if (!range || range.collapsed || !el) return false;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let sawText = false;
    let n;
    while ((n = w.nextNode())) {
      if (!range.intersectsNode(n)) continue;
      let start = 0, end = n.nodeValue.length;
      if (n === range.startContainer) start = range.startOffset;
      if (n === range.endContainer) end = range.endOffset;
      const slice = n.nodeValue.slice(start, end);
      if (!slice || !slice.trim()) continue;
      sawText = true;
      let p = n.parentNode, has = false;
      while (p && p !== el) {
        if (p.nodeType === 1) {
          const tn = p.nodeName.toUpperCase();
          if (tn === tagUpper || (tagUpper === 'B' && tn === 'STRONG') || (tagUpper === 'I' && tn === 'EM') || (tagUpper === 'S' && (tn === 'STRIKE' || tn === 'DEL'))) { has = true; break; }
          if (tagUpper === 'B' && p.style && (p.style.fontWeight === 'bold' || p.style.fontWeight === 'bolder' || Number(p.style.fontWeight) >= 600)) { has = true; break; }
        }
        p = p.parentNode;
      }
      if (!has) return false;
    }
    return sawText;
  }

  // Pasted text never starts with empty lines: the paste begins with its first written line
  function trimLeadText(t) { return String(t || '').replace(/^(?:[ \t\u00a0\u200b]*\r?\n)+/, ''); }
  function trimLeadHtml(html) {
    const box = document.createElement('div');
    box.innerHTML = String(html || '');
    const blank = (n) => n.nodeType === 8 || (n.nodeType === 3 && !n.textContent.replace(/[\s\u00a0\u200b]/g, '')) ||
      (n.nodeType === 1 && (n.nodeName === 'BR' || (!/^(IMG|HR|TABLE|VIDEO|IFRAME|INPUT)$/.test(n.nodeName) &&
        !n.querySelector('img,hr,table,video,iframe,input') && !n.textContent.replace(/[\s\u00a0\u200b]/g, ''))));
    const strip = (node, depth) => {
      let guard = 0;
      while (node.firstChild && guard++ < 500) {
        const f = node.firstChild;
        if (blank(f)) { f.remove(); continue; }
        if (f.nodeType === 3) { f.textContent = trimLeadText(f.textContent); if (!f.textContent) { f.remove(); continue; } }
        else if (f.nodeType === 1 && depth < 12) strip(f, depth + 1);
        break;
      }
    };
    strip(box, 0);
    return box.innerHTML;
  }

  // True only when the pasted text really looks different from plain text: bold / italic / underline /
  // strike / headings / lists / colour, or text in more than one size. One size for the whole text (the
  // source page's normal font, e.g. 14px from a web page or a code editor) is not formatting.
  function hasFormatting(html) {
    const clean = sanitize(html);
    return /<(b|i|u|s|h1|h2|h3|ul|ol|blockquote)\b|font-size|text-decoration|data-bn-c/i.test(clean);
  }
  function pasteHasFormatting(html) {
    const clean = sanitize(html);
    if (!/<(b|i|u|s|h1|h2|h3|ul|ol|blockquote)\b|font-size|text-decoration|data-bn-c/i.test(clean)) return false;
    const box = document.createElement('div');
    box.innerHTML = clean;
    const visible = (n) => !!String(n.textContent || '').replace(/[\s ​]/g, '');
    if (Array.from(box.querySelectorAll('b,i,u,s,h1,h2,h3,ul,ol,blockquote,[data-bn-c],[style*="text-decoration"]')).some(visible)) return true;
    const sizes = new Set();
    const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (!visible(n)) continue;
      let em = 1, p = n.parentNode;
      while (p && p !== box) { const v = parseFloat((p.style && p.style.fontSize) || ''); if (v > 0) em *= v; p = p.parentNode; }
      sizes.add(em.toFixed(2));
      if (sizes.size > 1) return true;
    }
    return false;
  }

  // '#abc', '#aabbcc' or 'rgb(r, g, b)' -> '#aabbcc' ('' when it is not a plain colour)
  function toHexColor(v) {
    const s = String(v || '').trim().toLowerCase();
    let m = s.match(/^#([0-9a-f]{3})$/);
    if (m) return '#' + m[1].split('').map((c) => c + c).join('');
    if (/^#[0-9a-f]{6}$/.test(s)) return s;
    m = s.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/);
    if (!m || (m[4] !== undefined && parseFloat(m[4]) < 0.5)) return '';
    return '#' + [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  }

  function segmentHtml(text) { return escHtml(text).replace(/\r\n?/g, '\n').replace(/\n/g, '<br>'); }
  function plainToHtml(text) {
    const t = String(text || '');
    return segmentHtml(t) + (/\n$/.test(t) ? '<br>' : '');
  }

  // Short fingerprint of the plain text a richHtml belongs to (FNV-1a + length)
  function fingerprint(text) {
    const s = String(text || '').replace(/\r\n?/g, '\n');
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return s.length.toString(36) + '.' + h.toString(36);
  }
  function isRichValid(note) {
    return !!(note && note.richHtml && note.richFor && note.richFor === fingerprint(note.content || ''));
  }

  // Text-colour runs of a rich note mapped onto its plain text: [[start, length, '#rrggbb'], …].
  // Used by the native widgets, which only get the plain text. [] when the two cannot be aligned.
  // Per-character formatting of a rich note mapped onto its plain text: [{ c: '#rrggbb'|'', f: flags, em }]
  // (flags: 1 bold, 2 italic, 4 underline, 8 strike-through). null when the two cannot be aligned.
  const HEAD_EM = { H1: 1.6, H2: 1.35, H3: 1.15 };
  function charMarks(html, plain) {
    const root = document.createElement('div');
    root.innerHTML = sanitize(html);
    let txt = ''; const marks = [];
    const BLOCK = /^(DIV|P|LI|UL|OL|H1|H2|H3|BLOCKQUOTE)$/;
    const PLAIN = { c: '', f: 0, em: 1 };
    const nl = () => { txt += '\n'; marks.push(PLAIN); };
    const walk = (node, st) => {
      node.childNodes.forEach((ch) => {
        if (ch.nodeType === 3) {
          const s = String(ch.nodeValue || '').replace(/​/g, '');
          for (let i = 0; i < s.length; i++) { txt += s[i]; marks.push(st); }
        } else if (ch.nodeType === 1) {
          const tag = ch.tagName;
          if (tag === 'BR') { nl(); return; }
          const block = BLOCK.test(tag);
          if (block && txt && !txt.endsWith('\n')) nl();
          let f = st.f, em = st.em, c = st.c;
          if (tag === 'B' || HEAD_EM[tag]) f |= 1;
          if (tag === 'I') f |= 2;
          if (tag === 'U') f |= 4;
          if (tag === 'S') f |= 8;
          if (ch.style && /overline/.test(ch.style.textDecorationLine || ch.style.textDecoration || '')) f |= 16;
          if (HEAD_EM[tag]) em = em * HEAD_EM[tag];
          const ownEm = ch.style && ch.style.fontSize ? parseFontSizeEm(ch.style.fontSize) : 0;
          if (ownEm) em = em * ownEm;
          if (ch.hasAttribute('data-bn-c')) c = toHexColor(ch.style.color) || c;
          walk(ch, (f === st.f && em === st.em && c === st.c) ? st : { c, f, em: Math.round(em * 1000) / 1000 });
          if (block && txt && !txt.endsWith('\n')) nl();
        }
      });
    };
    walk(root, PLAIN);
    const p = String(plain || '');
    const out = new Array(p.length).fill(PLAIN);
    let i = 0, j = 0;
    while (i < txt.length && j < p.length) {
      const a = txt[i], b = p[j];
      if (a === b || (a === ' ' && b === ' ')) { out[j] = marks[i]; i++; j++; }
      else if (a === '\n') i++;
      else if (b === '\n' || b === '\r') j++;
      // Invisible marks (left by "Remove link") are not in txt: they take the look of the character before them
      else if (b === '\u200b') { out[j] = marks[i ? i - 1 : 0]; j++; }
      else return null;
    }
    return out;
  }
  function runsOf(out, keyOf, rowOf) {
    const runs = [];
    if (!out) return runs;
    for (let k = 0; k < out.length;) {
      const key = keyOf(out[k]);
      if (!key) { k++; continue; }
      let e = k; while (e < out.length && keyOf(out[e]) === key) e++;
      runs.push(rowOf(k, e - k, out[k])); k = e;
    }
    return runs;
  }
  // Text-colour runs of a rich note mapped onto its plain text: [[start, length, '#rrggbb'], …].
  // Used by the native widgets, which only get the plain text. [] when the two cannot be aligned.
  function colorRuns(html, plain) {
    return runsOf(charMarks(html, plain), (m) => m.c, (s, l, m) => [s, l, m.c]);
  }
  // Bold / italic / underline / strike-through / size runs for the native widgets: [[start, length, flags, em], …]
  function styleRuns(html, plain) {
    return runsOf(charMarks(html, plain), (m) => (m.f || m.em !== 1) ? m.f + '|' + m.em : '', (s, l, m) => [s, l, m.f, m.em]);
  }

  // ------------------------------------------------------------------------
  // Controller
  // ------------------------------------------------------------------------
  let el = null, stage = null, bodyWrap = null, textarea = null, bar = null, cb = {};
  let active = false, savedRange = null, savedTaSel = null, barHideTimer = 0, barInteractingUntil = 0, textMenuAt = 0, lastEmitHtml = '';
  // The two colour swatches: red and black at start, then the last two colours used.
  // Kept in memory only, so every new session starts with red and black again.
  let recentColors = ['#ef4444', '#000000'];

  function init(opts) {
    cb = opts || {};
    stage = document.getElementById('editorStage');
    bodyWrap = document.getElementById('editorBodyWrap');
    textarea = document.getElementById('noteContentInput');
    el = document.createElement('div');
    el.id = 'richEditor'; el.className = 'rich-editor'; el.contentEditable = 'true'; el.spellcheck = false;
    el.setAttribute('role', 'textbox'); el.setAttribute('aria-multiline', 'true');
    stage.insertBefore(el, textarea.nextSibling);
    el.addEventListener('input', emit);
    // Keep the line being typed above the bottom fade / date line (same as plain notes)
    const keepClear = () => requestAnimationFrame(() => { if (global.BN_EDITOR && global.BN_EDITOR.keepCaretClearOfFooter) global.BN_EDITOR.keepCaretClearOfFooter(); });
    el.addEventListener('input', keepClear);
    el.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key.startsWith('Arrow') || e.key === 'PageDown' || e.key === 'End') keepClear(); });
    el.addEventListener('focus', () => setTimeout(keepClear, 250));
    el.addEventListener('paste', onRichPaste);
    el.addEventListener('copy', onRichCopy);
    el.addEventListener('cut', onRichCopy);
    watchClipboardRtf();
    el.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'b' || k === 'i' || k === 'u') { e.preventDefault(); apply(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline'); }
      }
    });
    if (textarea) {
      textarea.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !active) {
          const k = e.key.toLowerCase();
          if (k === 'b' || k === 'i' || k === 'u') {
            if (typeof cb.canFormat === 'function' && !cb.canFormat()) return;
            e.preventDefault();
            apply(k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline');
          }
        }
      });
      textarea.addEventListener('select', () => onSelectionChange());
      textarea.addEventListener('mouseup', () => setTimeout(onSelectionChange, 12));
      textarea.addEventListener('dblclick', () => setTimeout(onSelectionChange, 15));
      textarea.addEventListener('keyup', () => setTimeout(onSelectionChange, 12));
      textarea.addEventListener('touchend', () => setTimeout(onSelectionChange, 30));
    }
    el.addEventListener('mouseup', () => setTimeout(onSelectionChange, 12));
    el.addEventListener('dblclick', () => setTimeout(onSelectionChange, 15));
    el.addEventListener('keyup', () => setTimeout(onSelectionChange, 12));
    el.addEventListener('touchend', () => setTimeout(onSelectionChange, 30));
    // Catch drag-selections released outside the textarea/richEditor (e.g. dragged past left margin)
    document.addEventListener('mouseup', () => setTimeout(onSelectionChange, 15));
    document.addEventListener('pointerup', () => setTimeout(onSelectionChange, 15));
    buildBar();
    document.addEventListener('selectionchange', onSelectionChange);
    // Keyboard opened / closed, window resized: the bar follows the selection
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      if (!bar.classList.contains('open')) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (bar.classList.contains('open')) positionBar(); }, 60);
    });
    // Right-click menu of the text (computers): the bar steps aside until that menu is closed
    const onTextMenu = (e) => {
      if (e.pointerType === 'touch' || global.ByteNotesAndroid) return;
      textMenuAt = Date.now(); hideBar(true);
    };
    el.addEventListener('contextmenu', onTextMenu);
    if (textarea) textarea.addEventListener('contextmenu', onTextMenu);
    document.addEventListener('pointerdown', () => { textMenuAt = 0; }, true);
    document.addEventListener('keydown', () => { textMenuAt = 0; }, true);
    document.addEventListener('mousemove', () => { if (textMenuAt && Date.now() - textMenuAt > 250) { textMenuAt = 0; onSelectionChange(); } }, { passive: true });
    const sc = document.getElementById('editorScroll');
    if (sc) sc.addEventListener('scroll', () => { if (bar.classList.contains('open')) positionBar(); }, { passive: true });
  }

  function isActive() { return active; }

  function refreshGutter() {
    if (global.BN_EDITOR && typeof global.BN_EDITOR.refreshLineMetrics === 'function') global.BN_EDITOR.refreshLineMetrics();
  }

  // Height (px) of every visual paragraph ("line" for the gutter) of the rich editor, wrapped rows
  // included. Works on an off-screen clone: an empty marker span is placed at each line start
  // (start, after <br>/"\n" that is followed by more content, at block starts), then measured.
  const LINE_BLOCKS = /^(DIV|P|H1|H2|H3|H4|H5|H6|LI|UL|OL|BLOCKQUOTE|PRE)$/;
  function lineHeights() {
    if (!active || !el || !el.isConnected) return null;
    const w = el.offsetWidth;
    if (!w) return null;
    const clone = el.cloneNode(true);
    clone.removeAttribute('id'); clone.removeAttribute('contenteditable');
    clone.setAttribute('aria-hidden', 'true');
    clone.style.cssText = (el.style.cssText ? el.style.cssText + ';' : '') + `display:block;position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none;min-height:0;box-sizing:border-box;width:${w}px;`;
    const inserts = []; // {kind:'el', parent, ref} | {kind:'txt', node, offset}
    let pending = null, dirty = false;
    const commit = () => { if (pending) { inserts.push(pending); pending = null; } };
    const walk = (parent) => {
      for (const node of Array.from(parent.childNodes)) {
        if (node.nodeType === 3) {
          const s = node.nodeValue || '';
          for (let i = 0; i < s.length; i++) {
            if (s[i] === '\n') { commit(); pending = { kind: 'txt', node, offset: i + 1 }; dirty = false; }
            else if (s[i] !== '​') { commit(); dirty = true; }
          }
        } else if (node.nodeType === 1) {
          if (node.tagName === 'BR') { commit(); pending = { kind: 'el', parent: node.parentNode, ref: node.nextSibling }; dirty = false; }
          else if (LINE_BLOCKS.test(node.tagName)) {
            if (pending || dirty) { pending = null; inserts.push({ kind: 'el', parent: node, ref: node.firstChild }); }
            dirty = false;
            walk(node);
            // A trailing <br> / newline inside a block does not open a new row, but whatever follows
            // the block (even after an empty <div><br></div>) starts one.
            pending = { kind: 'el', parent: node.parentNode, ref: node.nextSibling }; dirty = false;
          } else walk(node);
        }
      }
    };
    walk(clone);
    const markers = [];
    const mk = () => { const s = document.createElement('span'); markers.push(s); return s; };
    // Insert back-to-front so text offsets recorded earlier stay valid
    for (let i = inserts.length - 1; i >= 0; i--) {
      const p = inserts[i];
      if (p.kind === 'txt') {
        const rest = p.offset < p.node.nodeValue.length ? p.node.splitText(p.offset) : p.node.nextSibling;
        p.node.parentNode.insertBefore(mk(), rest);
      } else p.parent.insertBefore(mk(), p.ref && p.ref.parentNode === p.parent ? p.ref : null);
    }
    markers.reverse();
    clone.insertBefore(mk(), clone.firstChild);
    markers.unshift(markers.pop());
    (stage || document.body).appendChild(clone);
    const box = clone.getBoundingClientRect();
    const raw = markers.map((m) => m.getBoundingClientRect().top);
    clone.remove();
    const off = raw[0] - box.top;
    const tops = raw.map((t, i) => (i === 0 ? box.top : t - off));
    for (let i = 1; i < tops.length; i++) if (tops[i] < tops[i - 1]) tops[i] = tops[i - 1];
    const lineH = parseFloat(getComputedStyle(el).lineHeight) || 24;
    const bottom = Math.max(box.bottom, tops[tops.length - 1] + lineH);
    return tops.map((t, i) => Math.max(0, (i + 1 < tops.length ? tops[i + 1] : bottom) - t));
  }

  // Caret as a character offset in the editor text (survives an innerHTML reload)
  function caretTextOffset() {
    const r = selectionInRich(); if (!r) return null;
    const pre = document.createRange(); pre.selectNodeContents(el); pre.setEnd(r.endContainer, r.endOffset);
    return pre.toString().length;
  }
  function placeCaretAtTextOffset(off) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, left = off, last = null;
    while ((n = w.nextNode())) {
      last = n;
      if (left <= n.nodeValue.length) { const r = document.createRange(); r.setStart(n, left); r.collapse(true); const s = document.getSelection(); s.removeAllRanges(); s.addRange(r); return; }
      left -= n.nodeValue.length;
    }
    const r = document.createRange();
    if (last) r.setStart(last, last.nodeValue.length); else r.selectNodeContents(el);
    r.collapse(false); const s = document.getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  function show(html) {
    const clean = sanitize(html);
    const focused = active && document.activeElement === el;
    // Same text re-shown (e.g. after a background sync) while the user is in it: keep the caret where it is
    if (focused && clean === el.innerHTML) { lastEmitHtml = clean; return; }
    const caretOff = focused ? caretTextOffset() : null;
    active = true;
    el.innerHTML = clean;
    lastEmitHtml = el.innerHTML;
    if (caretOff != null) placeCaretAtTextOffset(caretOff);
    stage.classList.add('rich-mode'); if (bodyWrap) bodyWrap.classList.add('rich-mode');
    refreshGutter();
  }
  function hide() {
    active = false;
    el.innerHTML = ''; lastEmitHtml = '';
    stage.classList.remove('rich-mode'); if (bodyWrap) bodyWrap.classList.remove('rich-mode');
    hideBar(true);
    refreshGutter();
  }

  function plainFromEditor() {
    let txt = el.innerText || '';
    txt = txt.replace(/ /g, ' ').replace(/​/g, '');
    if (txt.endsWith('\n') && !el.innerHTML.match(/<br>\s*<br>\s*$|<div><br><\/div>\s*$/)) txt = txt.slice(0, -1);
    return txt;
  }

  function emit() {
    if (!active) return;
    const html = sanitize(el.innerHTML);
    const plain = plainFromEditor();
    lastEmitHtml = html;
    if (textarea) textarea.value = plain; // keeps search counts / telemetry / word count in step
    if (typeof cb.onChange === 'function') cb.onChange(plain, html);
    refreshGutter();
  }

  // ---- selection helpers ----
  function selectionInRich() {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount || !el) return null;
    const r = sel.getRangeAt(0);
    if (el.contains(r.commonAncestorContainer)) return r;
    if (el.contains(r.startContainer) || el.contains(r.endContainer)) return r;
    return null;
  }
  function restoreRange() {
    if (!savedRange) return false;
    el.focus({ preventScroll: true });
    const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(savedRange);
    return true;
  }
  function selectNodeContents(node) {
    const r = document.createRange(); r.selectNodeContents(node);
    const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    savedRange = r.cloneRange();
  }

  // Turn the plain textarea note into a rich note, keeping the current textarea selection selected.
  function convertFromTextarea(insertHtml) {
    const v = textarea.value || '';
    const s = textarea.selectionStart || 0, e = textarea.selectionEnd || 0;
    let html;
    if (insertHtml != null) {
      html = segmentHtml(v.slice(0, s)) + insertHtml + '<span data-bn-mark="caret"></span>' + segmentHtml(v.slice(e)) + (/\n$/.test(v.slice(e)) ? '<br>' : '');
    } else {
      html = segmentHtml(v.slice(0, s)) + '<span data-bn-mark="sel">' + segmentHtml(v.slice(s, e)) + '</span>' + segmentHtml(v.slice(e)) + (/\n$/.test(v) ? '<br>' : '');
    }
    active = true;
    el.innerHTML = html;
    stage.classList.add('rich-mode'); if (bodyWrap) bodyWrap.classList.add('rich-mode');
    el.focus({ preventScroll: true });
    refreshGutter();
    const mark = el.querySelector('[data-bn-mark]');
    if (mark && mark.getAttribute('data-bn-mark') === 'sel') {
      const first = mark.firstChild, last = mark.lastChild;
      mark.replaceWith(...Array.from(mark.childNodes));
      if (first && last) {
        const r = document.createRange(); r.setStartBefore(first); r.setEndAfter(last);
        const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r); savedRange = r.cloneRange();
      }
    } else if (mark) {
      const r = document.createRange(); r.setStartBefore(mark); r.collapse(true);
      mark.remove();
      const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r); savedRange = r.cloneRange();
    }
  }

  function computedEm(node) {
    const base = parseFloat(getComputedStyle(el).fontSize) || 16;
    const n = node && node.nodeType === 3 ? node.parentElement : node;
    const px = parseFloat(getComputedStyle(n && el.contains(n) ? n : el).fontSize) || base;
    return px / base;
  }

  function wrapSelection(styleFn) {
    const sel = document.getSelection();
    if (!sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    if (range.collapsed || !el.contains(range.commonAncestorContainer)) return null;
    const parentEl = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
    const frag = range.extractContents();
    const BLOCK_SEL = 'div,p,h1,h2,h3,h4,h5,h6,li,blockquote,pre';
    if (frag.querySelector && frag.querySelector(BLOCK_SEL)) {
      const spans = [];
      const wrapTextNodes = (root) => {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const texts = [];
        let tn;
        while ((tn = walker.nextNode())) { if (tn.nodeValue) texts.push(tn); }
        texts.forEach((tNode) => {
          const sp = document.createElement('span');
          tNode.parentNode.insertBefore(sp, tNode);
          sp.appendChild(tNode);
          spans.push(sp);
        });
      };
      wrapTextNodes(frag);
      const firstChild = frag.firstChild;
      const lastChild = frag.lastChild;
      range.insertNode(frag);
      spans.forEach((sp) => styleFn(sp, sp.parentElement || parentEl));
      if (firstChild && lastChild) {
        const r2 = document.createRange();
        r2.setStartBefore(firstChild);
        r2.setEndAfter(lastChild);
        sel.removeAllRanges();
        sel.addRange(r2);
        savedRange = r2.cloneRange();
      }
      return spans[0] || null;
    }
    const span = document.createElement('span');
    span.appendChild(frag);
    range.insertNode(span);
    styleFn(span, parentEl);
    selectNodeContents(span);
    return span;
  }

  function baseEditorPx() {
    const src = (active && el) ? el : (textarea || el);
    return (src && parseFloat(getComputedStyle(src).fontSize)) || 16;
  }

  function currentSelectionPx() {
    const base = baseEditorPx();
    if (!active) return Math.round(base);
    const r = selectionInRich();
    if (!r) return Math.round(base);
    return Math.round(computedEm(r.startContainer) * base);
  }

  function applyExactSizePx(px) {
    const targetPx = Math.max(8, Math.min(72, Math.round(Number(px) || 0)));
    if (!targetPx) return;
    const base = baseEditorPx();
    const target = clampEm(Math.round((targetPx / base) * 1000) / 1000);
    const r = selectionInRich(); if (!r) return;
    wrapSelection((span) => {
      span.querySelectorAll('span').forEach((x) => { x.style.fontSize = ''; if (!x.getAttribute('style')) x.replaceWith(...Array.from(x.childNodes)); });
      const parentPx = parseFloat(getComputedStyle(span.parentElement).fontSize) || base;
      const em = (target * base) / parentPx;
      if (Math.abs(target - 1) < 0.04 && Math.abs(em - 1) < 0.04) span.style.fontSize = '';
      else span.style.fontSize = em.toFixed(3) + 'em';
    });
  }

  function stepSize(dir) {
    const r = selectionInRich(); if (!r) return;
    const cur = computedEm(r.startContainer);
    const target = clampEm(Math.round((dir > 0 ? cur * 1.2 : cur / 1.2) * 100) / 100);
    wrapSelection((span) => {
      span.querySelectorAll('span').forEach((x) => { x.style.fontSize = ''; if (!x.getAttribute('style')) x.replaceWith(...Array.from(x.childNodes)); });
      const base = parseFloat(getComputedStyle(el).fontSize) || 16;
      const parentPx = parseFloat(getComputedStyle(span.parentElement).fontSize) || base;
      const em = (target * base) / parentPx;
      if (Math.abs(target - 1) < 0.04 && Math.abs(em - 1) < 0.04) span.style.fontSize = '';
      else span.style.fontSize = em.toFixed(3) + 'em';
    });
  }

  function hasOverline(node) {
    let n = node && node.nodeType === 3 ? node.parentElement : node;
    while (n && n !== el) { if (/overline/.test(n.style && n.style.textDecorationLine || '')) return n; n = n.parentElement; }
    return null;
  }
  function toggleOverline() {
    const r = selectionInRich(); if (!r) return;
    const owner = hasOverline(r.startContainer);
    if (owner) {
      owner.style.textDecorationLine = String(owner.style.textDecorationLine).replace('overline', '').trim();
      const kids = Array.from(owner.childNodes);
      if (!owner.getAttribute('style') || !owner.style.cssText.trim()) owner.replaceWith(...kids);
      const r2 = document.createRange(); if (kids.length) { r2.setStartBefore(kids[0]); r2.setEndAfter(kids[kids.length - 1]); const s = document.getSelection(); s.removeAllRanges(); s.addRange(r2); savedRange = r2.cloneRange(); }
      return;
    }
    wrapSelection((span) => {
      span.querySelectorAll('span').forEach((x) => { if (/overline/.test(x.style.textDecorationLine)) { x.style.textDecorationLine = ''; if (!x.style.cssText.trim()) x.replaceWith(...Array.from(x.childNodes)); } });
      span.style.textDecorationLine = 'overline';
    });
  }

  function applyColor(color, noRecent) {
    const c = toHexColor(color); if (!c) return;
    const span = wrapSelection((sp) => {
      sp.querySelectorAll('[data-bn-c]').forEach((x) => { x.style.color = ''; x.removeAttribute('data-bn-c'); if (x.tagName === 'SPAN' && !x.style.cssText.trim()) x.replaceWith(...Array.from(x.childNodes)); });
      sp.style.color = c; sp.setAttribute('data-bn-c', '1');
    });
    if (!span) return;
    if (noRecent) return;
    recentColors = [c].concat(recentColors.filter((x) => x !== c)).slice(0, 2);
    renderSwatches();
  }

  // Colour wheel: the system colour dialog closes when the user clicks back into the note, and that
  // click moves the selection before the colour arrives. So the text selected when the wheel was
  // opened is kept (wheelRange) and the colour always goes there: live while picking ('input'),
  // final on 'change'.
  let wheelRange = null;
  function applyPickedColor(value, final) {
    if (!wheelRange || !active) return;
    if (typeof cb.canFormat === 'function' && !cb.canFormat()) return;
    // The previous live pick already wrapped this text: recolour that span instead of nesting a new one
    const wr = wheelRange, box = wr.startContainer;
    const c = toHexColor(value);
    if (c && box === wr.endContainer && box.nodeType === 1 && box.hasAttribute && box.hasAttribute('data-bn-c') &&
        wr.startOffset === 0 && wr.endOffset === box.childNodes.length && el.contains(box)) {
      box.style.color = c;
      el.focus({ preventScroll: true });
      selectNodeContents(box);
      if (final) { recentColors = [c].concat(recentColors.filter((x) => x !== c)).slice(0, 2); renderSwatches(); }
    } else {
      savedRange = wr;
      restoreRange();
      applyColor(value, !final);
    }
    const r = selectionInRich();
    wheelRange = final ? null : (r ? r.cloneRange() : null);
    if (r) savedRange = r.cloneRange();
    emit();
    refreshBarState();
  }

  function clearFormatting() {
    const r = selectionInRich(); if (!r || r.collapsed) return;
    document.execCommand('removeFormat');
    const r2 = selectionInRich(); if (!r2 || r2.collapsed) return;
    const frag = r2.extractContents();
    const box = document.createElement('div');
    box.appendChild(frag);
    box.querySelectorAll('span,b,i,u,s,strike,font').forEach((x) => {
      x.replaceWith(...Array.from(x.childNodes));
    });
    const cleanFrag = document.createDocumentFragment();
    const kids = Array.from(box.childNodes);
    kids.forEach((k) => cleanFrag.appendChild(k));
    r2.insertNode(cleanFrag);
    if (kids.length) {
      const r3 = document.createRange();
      r3.setStartBefore(kids[0]);
      r3.setEndAfter(kids[kids.length - 1]);
      const sel = document.getSelection();
      sel.removeAllRanges();
      sel.addRange(r3);
      savedRange = r3.cloneRange();
    }
  }

  function apply(cmd, arg) {
    if (typeof cb.canFormat === 'function' && !cb.canFormat()) return;
    if (!active) {
      if (!textarea) return;
      if (textarea.selectionStart === textarea.selectionEnd && savedTaSel && savedTaSel.end > savedTaSel.start && savedTaSel.end <= (textarea.value || '').length) {
        textarea.focus({ preventScroll: true });
        textarea.setSelectionRange(savedTaSel.start, savedTaSel.end);
      }
      const hasSel = textarea.selectionStart !== textarea.selectionEnd;
      if (!hasSel && !(cmd === 'bold' || cmd === 'italic' || cmd === 'underline')) return;
      savedTaSel = null;
      convertFromTextarea(hasSel ? null : '');
    } else {
      const curR = selectionInRich();
      if (!curR || curR.collapsed) restoreRange();
    }
    try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
    if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline' || cmd === 'strikeThrough') {
      const tagMap = { bold: 'B', italic: 'I', underline: 'U', strikeThrough: 'S' };
      const tagUpper = tagMap[cmd];
      const preRange = selectionInRich();
      const wasAllOn = preRange ? isSelectionEntirelyInTag(preRange, tagUpper) : false;
      document.execCommand(cmd);
      // If pasted bold/italic/etc. had a leading/trailing non-bold whitespace or wrapper that made the first
      // execCommand unify it to ON instead of turning it OFF, toggle once more BEFORE DOM normalization.
      const midRange = selectionInRich();
      if (wasAllOn && midRange && isSelectionEntirelyInTag(midRange, tagUpper)) {
        document.execCommand(cmd);
      }
      normalizeInlineTags(el);
    }
    else if (cmd === 'overline') toggleOverline();
    else if (cmd === 'larger') stepSize(1);
    else if (cmd === 'smaller') stepSize(-1);
    else if (cmd === 'fontsize') applyExactSizePx(arg);
    else if (cmd === 'clear') clearFormatting();
    else if (cmd === 'color') applyColor(arg);
    const r = selectionInRich(); if (r) savedRange = r.cloneRange();
    emit();
    refreshBarState();
    positionBar();
  }

  // ---- RTF <-> HTML (Windows Notepad / WordPad put formatted text on the clipboard only as RTF) ----
  const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'listtable', 'listoverridetable', 'listtext',
    'fldinst', 'generator', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'xmlnstbl', 'rsidtbl', 'mmathPr',
    'pgdsctbl', 'header', 'footer', 'headerl', 'headerr', 'footerl', 'footerr', 'object', 'nonshppict', 'filetbl', 'revtbl',
    'pntext', 'pntxta', 'pntxtb', 'bkmkstart', 'bkmkend', 'xe', 'tc', 'footnote', 'annotation', 'atnid', 'atnauthor', 'listpicture']);
  const RTF_CHARS = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', tab: '\t', line: '\n', par: '\n', sect: '\n', page: '\n', row: '\n', cell: '\t' };
  function rtfToHtml(rtf) {
    const src = String(rtf || '');
    if (!/^\s*\{\\rtf/.test(src)) return '';
    let cp = 1252;
    const m = /\\ansicpg(\d+)/.exec(src.slice(0, 400)); if (m) cp = Number(m[1]) || 1252;
    let dec = null; try { dec = new TextDecoder('windows-' + cp); } catch (_) { try { dec = new TextDecoder('windows-1252'); } catch (_) {} }
    const runs = []; // { t, b, i, u, s, fs }
    let st = { b: false, i: false, u: false, s: false, fs: 0, skip: false, uc: 1 };
    const stack = [];
    let pendingSkip = 0; // fallback characters to drop after \uN
    const put = (ch) => {
      if (st.skip) return;
      if (pendingSkip > 0) { pendingSkip--; return; }
      const last = runs[runs.length - 1];
      if (last && last.b === st.b && last.i === st.i && last.u === st.u && last.s === st.s && last.fs === st.fs) last.t += ch;
      else runs.push({ t: ch, b: st.b, i: st.i, u: st.u, s: st.s, fs: st.fs });
    };
    let i = 0, groupStart = false;
    while (i < src.length) {
      const c = src[i];
      if (c === '{') { stack.push(Object.assign({}, st)); groupStart = true; i++; continue; }
      if (c === '}') { st = stack.pop() || st; groupStart = false; pendingSkip = 0; i++; continue; }
      if (c === '\r' || c === '\n') { i++; continue; }
      if (c !== '\\') { put(c); groupStart = false; i++; continue; }
      const n = src[i + 1];
      if (n === '\\' || n === '{' || n === '}') { put(n); i += 2; groupStart = false; continue; }
      if (n === '*') { st.skip = true; i += 2; continue; }
      if (n === '~') { put(' '); i += 2; continue; }
      if (n === '_') { put('-'); i += 2; continue; }
      if (n === '-') { i += 2; continue; }
      if (n === '\r' || n === '\n') { put('\n'); i += 2; continue; }
      if (n === "'") {
        const hex = src.substr(i + 2, 2); i += 4;
        if (pendingSkip > 0) { pendingSkip--; continue; }
        const byte = parseInt(hex, 16);
        if (!isNaN(byte)) put(dec ? dec.decode(new Uint8Array([byte])) : String.fromCharCode(byte));
        continue;
      }
      const w = /^([a-zA-Z]+)(-?\d+)? ?/.exec(src.slice(i + 1, i + 40));
      if (!w) { i += 2; continue; }
      i += 1 + w[0].length;
      const word = w[1], hasP = w[2] !== undefined, p = hasP ? Number(w[2]) : 0;
      const wasStart = groupStart; groupStart = false;
      if (RTF_SKIP.has(word) && wasStart) { st.skip = true; continue; }
      switch (word) {
        case 'b': st.b = !hasP || p !== 0; break;
        case 'i': st.i = !hasP || p !== 0; break;
        case 'ul': case 'uld': case 'uldb': case 'ulw': st.u = !hasP || p !== 0; break;
        case 'ulnone': st.u = false; break;
        case 'strike': case 'striked': st.s = !hasP || p !== 0; break;
        case 'fs': st.fs = hasP ? p : 24; break;
        case 'plain': st.b = st.i = st.u = st.s = false; st.fs = 0; break;
        case 'uc': st.uc = hasP ? p : 1; break;
        case 'u': { const code = p < 0 ? p + 65536 : p; put(String.fromCharCode(code)); pendingSkip = st.uc; break; }
        default: if (RTF_CHARS[word] !== undefined) put(RTF_CHARS[word]);
      }
    }
    // the most used size is the normal text size; only other sizes become formatting
    const bySize = new Map();
    runs.forEach((r) => bySize.set(r.fs, (bySize.get(r.fs) || 0) + r.t.replace(/\s/g, '').length));
    let base = 0, best = -1; bySize.forEach((v, k) => { if (v > best) { best = v; base = k; } });
    let html = runs.map((r) => {
      let h = escHtml(r.t).replace(/\n/g, '<br>');
      if (!r.t.trim()) return h;
      if (r.s) h = '<s>' + h + '</s>';
      if (r.u) h = '<u>' + h + '</u>';
      if (r.i) h = '<i>' + h + '</i>';
      if (r.b) h = '<b>' + h + '</b>';
      if (base && r.fs && Math.abs(r.fs / base - 1) > 0.04) h = `<span style="font-size:${(r.fs / base).toFixed(3)}em">` + h + '</span>';
      return h;
    }).join('');
    return html.replace(/(<br>)+$/, '');
  }

  // Selected rich text -> RTF that Notepad / WordPad / Word read (bold, italic, underline, strike, sizes, lines)
  function htmlToRtf(root) {
    let out = '', atLineStart = true;
    const esc = (t) => {
      let s = '';
      for (const ch of String(t)) {
        for (let k = 0; k < ch.length; k++) {
          const code = ch.charCodeAt(k);
          if (ch[k] === '\\' || ch[k] === '{' || ch[k] === '}') s += '\\' + ch[k];
          else if (ch[k] === '\n') s += '\\line ';
          else if (ch[k] === '\t') s += '\\tab ';
          else if (code === 0xa0) s += '\\~';
          else if (code < 128) s += ch[k];
          else s += '\\u' + (code > 32767 ? code - 65536 : code) + '?';
        }
      }
      return s;
    };
    const newline = () => { out += '\\par '; atLineStart = true; };
    const walk = (node) => {
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) { const t = n.nodeValue.replace(/\r/g, ''); if (t) { out += esc(t); atLineStart = /\n$/.test(t); } return; }
        if (n.nodeType !== 1) return;
        const tag = n.nodeName.toUpperCase();
        if (tag === 'BR') { newline(); return; }
        const block = /^(DIV|P|LI|H1|H2|H3|BLOCKQUOTE|UL|OL)$/.test(tag);
        if (block && !atLineStart) newline();
        const st = n.style || {};
        let open = '';
        if (tag === 'B' || tag === 'STRONG' || /^(bold|bolder|[6-9]00)$/.test(String(st.fontWeight || ''))) open += '\\b';
        if (tag === 'I' || tag === 'EM' || /italic/.test(String(st.fontStyle || ''))) open += '\\i';
        const deco = String(st.textDecorationLine || st.textDecoration || '');
        if (tag === 'U' || /underline/.test(deco)) open += '\\ul';
        if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || /line-through/.test(deco)) open += '\\strike';
        let em = /em$/.test(String(st.fontSize || '')) ? parseFloat(st.fontSize) : 0;
        if (tag === 'H1') em = em || 2; else if (tag === 'H2') em = em || 1.5; else if (tag === 'H3') em = em || 1.17;
        if (/^H[1-3]$/.test(tag)) open += '\\b';
        if (em > 0 && Math.abs(em - 1) > 0.04) open += '\\fs' + Math.max(8, Math.min(144, Math.round(22 * em)));
        if (tag === 'LI') { out += '\\u8226? '; atLineStart = false; }
        if (open) out += '{' + open + ' ';
        walk(n);
        if (open) out += '}';
        if (block && !atLineStart && tag !== 'UL' && tag !== 'OL') newline();
      });
    };
    walk(root);
    out = out.replace(/(\\par )+$/, '');
    return '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fnil Segoe UI;}}\\uc1\\pard\\f0\\fs22 ' + out + '}';
  }

  // Selected rich text -> the Markdown that Windows Notepad keeps on its own clipboard format
  // (Notepad pastes formatting only from that: bold, italic, strike, headings, lists; one paragraph per line)
  function htmlToNotepadMd(root) {
    const lines = [{ runs: [], li: false, h: 0 }];
    const cur = () => lines[lines.length - 1];
    const nl = () => { lines.push({ runs: [], li: false, h: 0 }); };
    const blockBreak = () => { if (cur().runs.length) nl(); };
    const walk = (node, f) => {
      node.childNodes.forEach((n) => {
        if (n.nodeType === 3) {
          String(n.nodeValue || '').replace(/\r/g, '').split('\n').forEach((part, k) => {
            if (k > 0) nl();
            if (part) cur().runs.push({ t: part, b: f.b, i: f.i, s: f.s, em: f.em });
          });
          return;
        }
        if (n.nodeType !== 1) return;
        const tag = n.nodeName.toUpperCase();
        if (tag === 'BR') { nl(); return; }
        const block = /^(DIV|P|LI|H1|H2|H3|BLOCKQUOTE|UL|OL)$/.test(tag);
        if (block) blockBreak();
        const st = n.style || {};
        const deco = String(st.textDecorationLine || st.textDecoration || '');
        const em = /em$/.test(String(st.fontSize || '')) ? parseFloat(st.fontSize) * f.em : f.em;
        const g = {
          b: f.b || tag === 'B' || tag === 'STRONG' || /^(bold|bolder|[6-9]00)$/.test(String(st.fontWeight || '')),
          i: f.i || tag === 'I' || tag === 'EM' || /italic/.test(String(st.fontStyle || '')),
          s: f.s || tag === 'S' || tag === 'STRIKE' || tag === 'DEL' || /line-through/.test(deco),
          em
        };
        if (tag === 'LI') cur().li = true;
        if (/^H[1-3]$/.test(tag)) cur().h = Number(tag[1]);
        walk(n, g);
        if (block) blockBreak();
      });
    };
    walk(root, { b: false, i: false, s: false, em: 1 });
    const escMd = (t) => t.replace(/([\\`*_~\[\]#<>|])/g, '\\$1');
    const out = [];
    lines.forEach((ln) => {
      const runs = ln.runs.filter((r) => r.t);
      if (!runs.some((r) => r.t.trim())) return;
      let h = ln.h;
      const ems = runs.filter((r) => r.t.trim()).map((r) => r.em);
      if (!h && !ln.li) { const minEm = Math.min(...ems); h = minEm >= 1.8 ? 1 : minEm >= 1.4 ? 2 : minEm >= 1.15 ? 3 : 0; }
      // merge neighbours with the same look, then put the markers around the text (spaces stay outside)
      const merged = [];
      runs.forEach((r) => { const l = merged[merged.length - 1]; if (l && l.b === r.b && l.i === r.i && l.s === r.s) l.t += r.t; else merged.push(Object.assign({}, r)); });
      let text = merged.map((r) => {
        const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.t);
        if (!m[2]) return r.t;
        let core = escMd(m[2]);
        if (r.s) core = '~~' + core + '~~';
        if (r.i) core = '*' + core + '*';
        if (r.b && !h) core = '**' + core + '**';
        return m[1] + core + m[3];
      }).join('');
      if (h) text = '#'.repeat(h) + ' ' + text.trim();
      else if (ln.li) text = '* ' + text.trim();
      out.push({ text, li: ln.li && !h });
    });
    let md = '';
    out.forEach((o, k) => { if (k) md += (o.li && out[k - 1].li) ? '\r' : '\r\r'; md += o.text; });
    return md ? md + '\r\r' : '';
  }

  // Last formatted clipboard content that came only as RTF (the desktop app reports each clipboard change)
  let clipRich = { text: '', rtf: '' };
  const squashWs = (s) => String(s || '').replace(/\s+/g, '');
  function watchClipboardRtf() {
    const B = global.BN_BRIDGE;
    if (!B || !B.isDesktop) return;
    const take = (d) => { clipRich = { text: String((d && d.text) || ''), rtf: String((d && d.rtf) || '') }; };
    try { if (typeof B.onHostEvent === 'function') B.onHostEvent('clipboardRich', take); } catch (_) {}
    try { if (typeof B.getClipboardRich === 'function') B.getClipboardRich().then(take).catch(() => {}); } catch (_) {}
  }
  // The pasted HTML: the clipboard's own HTML, else the RTF the desktop app read for this same text
  function clipboardHtml(cd) {
    const html = cd.getData('text/html');
    if (html) return html;
    if (!clipRich.rtf) return '';
    const text = cd.getData('text/plain');
    if (!text || squashWs(text) !== squashWs(clipRich.text)) return '';
    try { return rtfToHtml(clipRich.rtf); } catch (_) { return ''; }
  }
  // Copy / cut in a formatted note: the clipboard also gets RTF (Windows Notepad reads only that)
  function onRichCopy() {
    const B = global.BN_BRIDGE;
    if (!B || !B.isDesktop || typeof B.addClipboardRtf !== 'function') return;
    try {
      const sel = global.getSelection(); if (!sel || !sel.rangeCount || sel.isCollapsed) return;
      const range = sel.getRangeAt(0); if (!el.contains(range.commonAncestorContainer)) return;
      // keep the formatting of the elements the selection sits inside (a word inside <b> is copied bold)
      let frag = document.createElement('div'); frag.appendChild(range.cloneContents());
      for (let p = range.commonAncestorContainer; p && p !== el; p = p.parentNode) {
        if (p.nodeType !== 1 || !/^(B|STRONG|I|EM|U|S|STRIKE|DEL|SPAN|H1|H2|H3)$/.test(p.nodeName)) continue;
        const w = p.cloneNode(false); while (frag.firstChild) w.appendChild(frag.firstChild);
        const box = document.createElement('div'); box.appendChild(w); frag = box;
      }
      if (!/<(b|strong|i|em|u|s|strike|del|h1|h2|h3)\b|font-size|text-decoration|font-weight|font-style/i.test(frag.innerHTML)) return;
      B.addClipboardRtf(sel.toString(), htmlToRtf(frag), htmlToNotepadMd(frag)).catch(() => {});
    } catch (_) {}
  }

  // ---- paste ----
  function currentPasteMode() { return (typeof cb.getPasteMode === 'function' && cb.getPasteMode()) || 'ask'; }
  function choosePasteMode(done) {
    const mode = currentPasteMode();
    if (mode === 'keep' || mode === 'plain') { done(mode); return; }
    if (typeof cb.askPasteMode === 'function') cb.askPasteMode(done); else done('keep');
  }

  function onRichPaste(e) {
    const cd = e.clipboardData; if (!cd) return;
    const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
    const files = Array.from(cd.items || []).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter((f) => isImg(f));
    if (files.length && typeof cb.onImages === 'function') { e.preventDefault(); cb.onImages(files); return; }
    const html = clipboardHtml(cd), text = cd.getData('text/plain');
    e.preventDefault();
    const r = selectionInRich(); savedRange = r ? r.cloneRange() : savedRange;
    const insertPlain = () => { restoreRange(); document.execCommand('insertText', false, trimLeadText(text)); emit(); };
    if (!html || !pasteHasFormatting(html)) { insertPlain(); return; }
    choosePasteMode((mode) => {
      if (mode === 'plain') { insertPlain(); return; }
      restoreRange(); document.execCommand('insertHTML', false, trimLeadHtml(sanitize(html))); normalizeInlineTags(el); emit();
    });
  }

  // Called by the plain-textarea paste handler. Returns true when it took over the paste.
  function handleTextareaPaste(e) {
    const cd = e.clipboardData; if (!cd || active) return false;
    if (typeof cb.canFormat === 'function' && !cb.canFormat()) return false;
    const html = clipboardHtml(cd);
    if (!html || !pasteHasFormatting(html)) return false;
    const mode = currentPasteMode();
    if (mode === 'plain') return false; // native plain paste
    e.preventDefault();
    const text = cd.getData('text/plain');
    const s = textarea.selectionStart, en = textarea.selectionEnd;
    choosePasteMode((m) => {
      textarea.focus(); textarea.setSelectionRange(s, en);
      if (m === 'plain') { if (typeof cb.insertPlain === 'function') cb.insertPlain(trimLeadText(text)); return; }
      convertFromTextarea(trimLeadHtml(sanitize(html)));
      normalizeInlineTags(el);
      emit();
    });
    return true;
  }

  // ---- floating format bar ----
  const SIZE_PRESETS = [10, 12, 14, 15, 16, 18, 20, 24, 28, 32, 36, 48];
  let sizePop = null, sizeRange = null;

  function closeSizePop() {
    if (sizePop) sizePop.classList.remove('open');
    sizeRange = null;
  }

  function applySizeFromPop(pxVal) {
    const n = Math.max(8, Math.min(72, Math.round(Number(pxVal) || 0)));
    closeSizePop();
    if (!n) return;
    if (sizeRange) {
      savedRange = sizeRange;
      restoreRange();
    }
    apply('fontsize', n);
  }

  function buildBar() {
    bar = document.createElement('div');
    bar.id = 'richFormatBar'; bar.className = 'rich-format-bar'; bar.setAttribute('role', 'toolbar');
    const T = (k, fb) => (global.BN_I18N && global.BN_I18N.t ? global.BN_I18N.t(k) : fb);
    const btns = [
      ['bold', '<b>B</b>', 'fmtBold'], ['italic', '<i>I</i>', 'fmtItalic'], ['underline', '<u>U</u>', 'fmtUnderline'],
      ['overline', '<span style="text-decoration:overline">O</span>', 'fmtOverline'], ['strikeThrough', '<s>S</s>', 'fmtStrike'],
      ['sep'], ['sizepick', '16', 'fmtSize'], ['smaller', 'A<small>−</small>', 'fmtSizeSmaller'], ['larger', 'A<sup>+</sup>', 'fmtSizeLarger'],
      ['sep'], ['swatches'], ['wheel', '<span class="rfb-wheel"></span>', 'fmtColorPick'],
      ['sep'], ['clear', '⌀', 'fmtClear'], ['plain', '¶', 'fmtPlainConvert']
    ];
    bar.innerHTML = btns.map((b) => b[0] === 'sep' ? '<span class="rfb-sep"></span>'
      : b[0] === 'swatches' ? '<span class="rfb-swatches"></span>'
      : `<button type="button" data-fmt="${b[0]}" class="${b[0] === 'sizepick' ? 'rfb-size-btn' : ''}" data-i18n-title="${b[2]}" title="${escHtml(T(b[2], b[0]))}" tabindex="-1">${b[1]}</button>`).join('') +
      '<input type="color" class="rfb-color-input" tabindex="-1" aria-hidden="true" value="#ef4444" />' +
      `<div class="rfb-size-pop" role="menu"><div class="rfb-size-manual"><input type="number" class="rfb-size-input" min="8" max="72" step="1" value="16" aria-label="${(global.BN_I18N && global.BN_I18N.t) ? global.BN_I18N.t('a11yFontSize') : 'Font Size'}" /><button type="button" class="rfb-size-ok">✓</button></div>` +
      `<div class="rfb-size-grid">${SIZE_PRESETS.map((sz) => `<button type="button" data-rfb-sz="${sz}">${sz}</button>`).join('')}</div></div>`;
    renderSwatches();
    sizePop = bar.querySelector('.rfb-size-pop');
    const sizeInput = bar.querySelector('.rfb-size-input');
    const sizeOk = bar.querySelector('.rfb-size-ok');
    const picker = bar.querySelector('.rfb-color-input');
    picker.addEventListener('input', () => applyPickedColor(picker.value, false));
    picker.addEventListener('change', () => applyPickedColor(picker.value, true));
    // Keep the text selection: never let the toolbar take focus (except when typing a manual font size)
    const snapshotSelectionForBar = () => {
      barInteractingUntil = Date.now() + 650;
      if (active) {
        const r = selectionInRich();
        if (r && !r.collapsed) savedRange = r.cloneRange();
      } else if (textarea && textarea.selectionStart !== textarea.selectionEnd) {
        savedTaSel = { start: textarea.selectionStart, end: textarea.selectionEnd };
      }
    };
    const guardBarDown = (e) => {
      if (!e.target.closest('.rfb-size-input')) {
        snapshotSelectionForBar();
        e.preventDefault();
      }
    };
    bar.addEventListener('mousedown', guardBarDown);
    bar.addEventListener('pointerdown', guardBarDown);
    // Do NOT call preventDefault() on touchstart: on Android WebView that suppresses the synthesized click event!
    bar.addEventListener('touchstart', (e) => {
      if (!e.target.closest('.rfb-size-input')) snapshotSelectionForBar();
    }, { passive: true });
    sizeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); applySizeFromPop(sizeInput.value); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeSizePop(); restoreRange(); }
    });
    sizeOk.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); applySizeFromPop(sizeInput.value); });
    sizePop.addEventListener('click', (e) => {
      const sb = e.target.closest('[data-rfb-sz]');
      if (!sb) return;
      e.preventDefault(); e.stopPropagation();
      applySizeFromPop(sb.getAttribute('data-rfb-sz'));
    });
    bar.addEventListener('click', (e) => {
      if (e.target.closest('.rfb-size-pop')) return;
      const b = e.target.closest('[data-fmt]'); if (!b) return;
      e.preventDefault();
      const cmd = b.getAttribute('data-fmt');
      if (cmd === 'sizepick') {
        if (typeof cb.canFormat === 'function' && !cb.canFormat()) return;
        if (sizePop.classList.contains('open')) { closeSizePop(); return; }
        if (!active && textarea) {
          if (textarea.selectionStart === textarea.selectionEnd && savedTaSel && savedTaSel.end > savedTaSel.start && savedTaSel.end <= (textarea.value || '').length) {
            textarea.focus({ preventScroll: true });
            textarea.setSelectionRange(savedTaSel.start, savedTaSel.end);
          }
          if (textarea.selectionStart !== textarea.selectionEnd) convertFromTextarea(null);
        }
        const r = selectionInRich();
        if (r && !r.collapsed) savedRange = r.cloneRange();
        sizeRange = (r && !r.collapsed) ? r.cloneRange() : (savedRange ? savedRange.cloneRange() : null);
        const curPx = currentSelectionPx();
        sizeInput.value = String(curPx);
        sizePop.querySelectorAll('[data-rfb-sz]').forEach((x) => x.classList.toggle('on', Number(x.getAttribute('data-rfb-sz')) === curPx));
        sizePop.classList.add('open');
        positionBar();
        setTimeout(() => { sizeInput.focus(); sizeInput.select(); }, 10);
        return;
      }
      closeSizePop();
      if (cmd === 'plain') { if (typeof cb.onMakePlain === 'function') cb.onMakePlain(); hideBar(true); return; }
      if (cmd === 'color') { apply('color', b.getAttribute('data-color')); return; }
      if (cmd === 'wheel') {
        if (typeof cb.canFormat === 'function' && !cb.canFormat()) return;
        // A plain note becomes rich first, so the selection is a DOM range that survives the dialog
        if (!active && textarea) {
          if (textarea.selectionStart === textarea.selectionEnd && savedTaSel && savedTaSel.end > savedTaSel.start && savedTaSel.end <= (textarea.value || '').length) {
            textarea.focus({ preventScroll: true });
            textarea.setSelectionRange(savedTaSel.start, savedTaSel.end);
          }
          if (textarea.selectionStart !== textarea.selectionEnd) convertFromTextarea(null);
        }
        const r = selectionInRich();
        if (r && !r.collapsed) savedRange = r.cloneRange();
        wheelRange = (r && !r.collapsed) ? r.cloneRange() : (savedRange ? savedRange.cloneRange() : null);
        picker.value = recentColors[0] || '#ef4444';
        try { if (typeof picker.showPicker === 'function') picker.showPicker(); else picker.click(); } catch (_) { picker.click(); }
        return;
      }
      apply(cmd);
    });
    document.body.appendChild(bar);
  }

  function renderSwatches() {
    const box = bar && bar.querySelector('.rfb-swatches'); if (!box) return;
    const T = (k, fb) => (global.BN_I18N && global.BN_I18N.t ? global.BN_I18N.t(k) : fb);
    box.innerHTML = recentColors.map((c) => `<button type="button" data-fmt="color" data-color="${c}" data-i18n-title="fmtColor" title="${escHtml(T('fmtColor', 'Colour'))}" tabindex="-1"><span class="rfb-swatch" style="background:${c}"></span></button>`).join('');
  }

  function relabelBar() {
    if (!bar || !global.BN_I18N) return;
    bar.querySelectorAll('[data-i18n-title]').forEach((b) => { b.title = global.BN_I18N.t(b.getAttribute('data-i18n-title')); });
    const sizeIn = bar.querySelector('.rfb-size-input');
    if (sizeIn) sizeIn.setAttribute('aria-label', global.BN_I18N.t('a11yFontSize'));
  }

  function rangeRect(r) {
    const rects = r.getClientRects();
    if (!rects.length) { const q = r.getBoundingClientRect(); return { top: q.top, bottom: q.bottom, left: q.left, right: q.right, first: q.height, last: q.height }; }
    const a = rects[0], z = rects[rects.length - 1];
    return { top: a.top, bottom: z.bottom, left: Math.min(a.left, z.left), right: Math.max(a.right, z.right), first: a.height, last: z.height };
  }
  function currentSelectionRect() {
    if (active) {
      const r = selectionInRich(); if (!r || r.collapsed) return null;
      return rangeRect(r);
    }
    if (!textarea || document.activeElement !== textarea || textarea.selectionStart === textarea.selectionEnd) return null;
    return (global.BN_EDITOR && global.BN_EDITOR.getTextareaSelectionRect) ? global.BN_EDITOR.getTextareaSelectionRect() : null;
  }

  const sizeTyping = () => !!(sizePop && sizePop.classList.contains('open') && document.activeElement && sizePop.contains(document.activeElement));

  // Part of the screen where the bar can be tapped: under the status bar and the note's top bar, above the
  // keyboard / navigation bar
  let safeProbe = null;
  function barZone() {
    if (!safeProbe) {
      safeProbe = document.createElement('div');
      safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;width:0;left:0;top:0;height:0;box-sizing:content-box;padding:var(--safe-top,0px) 0 var(--safe-bottom,0px) 0;';
      document.body.appendChild(safeProbe);
    }
    const cs = getComputedStyle(safeProbe), vv = window.visualViewport;
    const vTop = vv ? (vv.offsetTop || 0) : 0, vBottom = vTop + (vv ? vv.height : window.innerHeight);
    const top = Math.max(vTop, parseFloat(cs.paddingTop) || 0) + 8;
    const bottom = Math.min(vBottom, window.innerHeight - (parseFloat(cs.paddingBottom) || 0)) - 8;
    const tb = document.querySelector('.canvas-topbar'), tr = tb && tb.getBoundingClientRect();
    const sc = document.getElementById('editorScroll'), sr = sc && sc.getBoundingClientRect();
    const textTop = Math.max(top - 8, tr && tr.height ? tr.bottom : 0, sr ? sr.top : 0);
    return { top, bottom, textTop, textBottom: Math.min(vBottom, sr && sr.height ? sr.bottom : vBottom) };
  }

  // Height the phone's own Cut / Copy / Paste menu needs above the point it is attached to (its margins included)
  const PHONE_MENU_H = 76;
  // Tells Android where its Cut / Copy / Paste menu belongs (it opens right above y); null = Android decides,
  // 'hide' = the selected text is scrolled out of view, so no menu
  let lastMenuAt = '';
  function placePhoneMenu(y, left, right) {
    const host = global.ByteNotesAndroid;
    if (!host || typeof host.setTextMenuAnchor !== 'function') return;
    const k = window.devicePixelRatio || 1;
    const v = y == null ? [-1, -1, -1] : y === 'hide' ? [-2, -2, -2] : [Math.max(0, Math.round(left * k)), Math.round(y * k), Math.round(right * k)];
    if (v.join() === lastMenuAt) return;
    lastMenuAt = v.join();
    try { host.setTextMenuAnchor(v[0], v[1], v[2]); } catch (_) {}
  }

  // Touch screens show their own copy / paste menu too. Both get their place here, so they never cover each other,
  // the top bar or the end of the selection. Returns { bar, menu }: top of the bar, and the line the menu sits on.
  function touchPlaces(rect, bh, z) {
    const M = PHONE_MENU_H, HANDLE = 30;
    const startSeen = rect.top >= z.textTop, endSeen = rect.bottom <= z.textBottom;
    const lineA = Math.min(rect.first || 24, 60), lineZ = Math.min(rect.last || 24, 60);
    const zt = Math.max(z.top, z.textTop), under = rect.bottom + HANDLE;
    const menuAbove = startSeen && rect.top - M >= zt, barBelow = endSeen && under + bh <= z.bottom;
    if (menuAbove && barBelow) return { bar: under, menu: rect.top };
    if (startSeen && rect.top - 10 - bh - M >= zt) return { bar: rect.top - 10 - bh, menu: rect.top - 10 - bh };
    if (endSeen && under + bh + M <= z.bottom) return { bar: under, menu: under + bh + M };
    // Little room: over the selected text, beside the end of the selection that is on the screen
    if (barBelow && rect.bottom - lineZ - M >= zt) return { bar: under, menu: rect.bottom - lineZ };
    const underStart = rect.top + lineA + HANDLE;
    if (menuAbove && underStart + bh <= Math.min(z.bottom, endSeen ? rect.bottom - lineZ : z.bottom)) return { bar: underStart, menu: rect.top };
    const pair = M + bh;
    let top = endSeen ? rect.bottom - lineZ - 10 - pair : startSeen ? underStart : (zt + z.bottom - pair) / 2;
    top = Math.max(zt, Math.min(z.bottom - pair, top));
    return { bar: Math.min(top + M, z.bottom - bh), menu: top + M };
  }

  function positionBar() {
    let rect = currentSelectionRect();
    if (!rect && sizeTyping()) rect = sizeRange && sizeRange.startContainer.isConnected ? rangeRect(sizeRange) : null;
    if (!rect) { if (!sizeTyping()) hideBar(); return; }
    const bw = bar.offsetWidth || 300, bh = bar.offsetHeight || 40;
    const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || document.body.classList.contains('compact-ui');
    const z = barZone();
    // Selection scrolled out of view: the bar waits invisibly and comes back with the text
    const away = !sizeTyping() && (rect.bottom <= z.textTop || rect.top >= z.textBottom);
    bar.classList.toggle('away', away);
    if (away) { placePhoneMenu('hide'); return; }
    let top;
    if (touch) {
      const p = touchPlaces(rect, bh, z);
      top = p.bar;
      placePhoneMenu(sizeTyping() ? null : p.menu, rect.left, rect.right);
    } else {
      top = rect.top - bh - 10;
      if (top < z.top) top = rect.bottom + 10;
      if (top + bh > z.bottom) top = z.textTop + 8; // the selection fills the window: over the text, at its top
    }
    let left = (rect.left + rect.right) / 2 - bw / 2;
    left = Math.max(8, Math.min(window.innerWidth - bw - 8, left));
    bar.style.left = Math.round(left) + 'px';
    top = Math.round(Math.max(z.top, Math.min(z.bottom - bh, top)));
    bar.style.top = top + 'px';
    if (sizePop) {
      const ph = sizePop.offsetHeight || 150;
      sizePop.classList.toggle('up', top + bh + 6 + ph > z.bottom && top - 6 - ph >= z.top);
    }
  }

  function refreshBarState() {
    if (!bar) return;
    const q = (c) => { try { return document.queryCommandState(c); } catch (_) { return false; } };
    const inRich = active && !!selectionInRich();
    ['bold', 'italic', 'underline', 'strikeThrough'].forEach((c) => { const b = bar.querySelector(`[data-fmt="${c}"]`); if (b) b.classList.toggle('on', inRich && q(c)); });
    const ob = bar.querySelector('[data-fmt="overline"]');
    if (ob) { const r = selectionInRich(); ob.classList.toggle('on', !!(inRich && r && hasOverline(r.startContainer))); }
    const szBtn = bar.querySelector('[data-fmt="sizepick"]');
    if (szBtn) szBtn.textContent = String(currentSelectionPx());
    const pb = bar.querySelector('[data-fmt="plain"]'); if (pb) pb.style.display = active ? '' : 'none';
    const cl = bar.querySelector('[data-fmt="clear"]'); if (cl) cl.style.display = active ? '' : 'none';
  }

  function showBar() {
    if (barHideTimer) { clearTimeout(barHideTimer); barHideTimer = 0; }
    refreshBarState();
    bar.classList.add('open');
    positionBar();
  }
  function hideBar(now) {
    if (!bar) return;
    if (barHideTimer) clearTimeout(barHideTimer);
    const done = () => { closeSizePop(); bar.classList.remove('open'); barHideTimer = 0; savedTaSel = null; placePhoneMenu(null); };
    if (now) { done(); return; }
    barHideTimer = setTimeout(done, 120);
  }

  function onSelectionChange() {
    if (!bar) return;
    // Keep the bar open while typing a manual font size in its numeric input or tapping a toolbar button
    if (sizePop && sizePop.classList.contains('open') && document.activeElement && sizePop.contains(document.activeElement)) return;
    if (Date.now() < barInteractingUntil || textMenuAt) return;
    if (typeof cb.canFormat === 'function' && !cb.canFormat()) { hideBar(); return; }
    if (active) {
      const r = selectionInRich();
      if (r && !r.collapsed) { savedRange = r.cloneRange(); showBar(); return; }
      hideBar(); return;
    }
    if (textarea && document.activeElement === textarea && textarea.selectionStart !== textarea.selectionEnd) {
      savedTaSel = { start: textarea.selectionStart, end: textarea.selectionEnd };
      showBar(); return;
    }
    hideBar();
  }

  function focusEnd() {
    if (!active) return;
    el.focus();
    const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    const sel = document.getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }

  // Rebuild sanitized richHtml from plain text + color runs ([start, len, "#rrggbb"]) + style runs ([start, len, flags, em])
  function fromRuns(plainText, runs, styles) {
    const text = String(plainText || '').replace(/\r\n?/g, '\n');
    const cRuns = Array.isArray(runs) ? runs : [];
    const sRuns = Array.isArray(styles) ? styles : [];
    if (!cRuns.length && !sRuns.length) return null;
    const len = text.length;
    if (!len) return null;
    const pts = new Set([0, len]);
    cRuns.forEach((r) => {
      if (!Array.isArray(r) || r.length < 3) return;
      const s = Math.max(0, Math.min(len, Number(r[0]) || 0));
      const e = Math.max(s, Math.min(len, s + (Number(r[1]) || 0)));
      if (e > s) { pts.add(s); pts.add(e); }
    });
    sRuns.forEach((r) => {
      if (!Array.isArray(r) || r.length < 4) return;
      const s = Math.max(0, Math.min(len, Number(r[0]) || 0));
      const e = Math.max(s, Math.min(len, s + (Number(r[1]) || 0)));
      if (e > s) { pts.add(s); pts.add(e); }
    });
    const sorted = Array.from(pts).sort((a, b) => a - b);
    let html = '';
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i], b = sorted[i + 1];
      if (b <= a) continue;
      let flags = 0, em = 1, color = '';
      for (const r of sRuns) {
        if (!Array.isArray(r) || r.length < 4) continue;
        const rs = Number(r[0]) || 0, re = rs + (Number(r[1]) || 0);
        if (rs <= a && re >= b) { flags |= (Number(r[2]) || 0); const rem = Number(r[3]) || 1; if (Math.abs(rem - 1) > 0.01) em = rem; }
      }
      for (const r of cRuns) {
        if (!Array.isArray(r) || r.length < 3) continue;
        const rs = Number(r[0]) || 0, re = rs + (Number(r[1]) || 0);
        if (rs <= a && re >= b && /^#[0-9a-f]{6}$/i.test(String(r[2] || ''))) color = String(r[2]).toLowerCase();
      }
      let seg = escHtml(text.slice(a, b)).replace(/\n/g, '<br>');
      if (flags & 8) seg = `<s>${seg}</s>`;
      if (flags & 4) seg = `<u>${seg}</u>`;
      if (flags & 2) seg = `<i>${seg}</i>`;
      if (flags & 1) seg = `<b>${seg}</b>`;
      const styleParts = [];
      if (color) styleParts.push(`color:${color}`);
      if (flags & 16) styleParts.push('text-decoration-line:overline');
      if (Math.abs(em - 1) > 0.01) styleParts.push(`font-size:${Math.round(Math.max(0.6, Math.min(3, em)) * 100) / 100}em`);
      if (styleParts.length) seg = `<span${color ? ` data-bn-c="${color}"` : ''} style="${styleParts.join(';')}">${seg}</span>`;
      html += seg;
    }
    return sanitize(html);
  }

  // Move a logical line inside the rich editor while preserving all formatting on every line.
  function moveLine(fromIdx, toIdx) {
    if (!active || !el) return false;
    const oldLines = String(textarea ? textarea.value : '').replace(/\r\n?/g, '\n').split('\n');
    if (fromIdx < 0 || fromIdx >= oldLines.length) return false;
    const clampedTo = Math.max(0, Math.min(oldLines.length - 1, Number(toIdx) || 0));
    if (clampedTo === fromIdx) return false;
    return rebuildLines((arr) => { const [m] = arr.splice(fromIdx, 1); arr.splice(clampedTo, 0, m); return true; });
  }

  // Insert or remove ONLY empty lines at atIdx, preserving formatting on every other line.
  function spliceBlankLines(atIdx, removeCount, insertCount) {
    if (!active || !el) return false;
    const lines = String(textarea ? textarea.value : '').replace(/\r\n?/g, '\n').split('\n');
    removeCount = Math.max(0, removeCount | 0); insertCount = Math.max(0, insertCount | 0);
    if (atIdx < 0 || atIdx > lines.length || atIdx + removeCount > lines.length) return false;
    for (let k = atIdx; k < atIdx + removeCount; k++) if (String(lines[k]) !== '') return false;
    return rebuildLines((arr, blank) => {
      const add = []; for (let k = 0; k < insertCount; k++) add.push(blank());
      arr.splice(atIdx, removeCount, ...add);
      return true;
    });
  }

  // The rich HTML cut into its lines ({ tag, frag, hasContent }) and put together again
  function htmlToLines(html) {
    const BLOCK_TAGS = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'BLOCKQUOTE', 'LI']);
    const KEEP_BLOCK_TAG = new Set(['H1', 'H2', 'H3', 'BLOCKQUOTE']);

    const root = document.createElement('div');
    root.innerHTML = sanitize(html);

    const domLines = [];
    let curLine = { tag: 'div', frag: document.createDocumentFragment(), hasContent: false };
    let started = false;
    let endedBlock = false;
    const pushLine = (nextTag) => {
      domLines.push(curLine);
      curLine = { tag: nextTag || 'div', frag: document.createDocumentFragment(), hasContent: false };
      endedBlock = false;
    };
    const appendWrapped = (ancestors, node) => {
      let wrapped = node;
      for (let i = ancestors.length - 1; i >= 0; i--) {
        const clone = ancestors[i].cloneNode(false);
        clone.appendChild(wrapped);
        wrapped = clone;
      }
      curLine.frag.appendChild(wrapped);
      curLine.hasContent = true;
      started = true;
    };
    const walk = (node, ancestors, curBlockTag) => {
      for (let i = 0; i < node.childNodes.length; i++) {
        const ch = node.childNodes[i];
        if (ch.nodeType === 3) {
          const val = ch.nodeValue || '';
          if (!val) continue;
          if (endedBlock) pushLine('div');
          const parts = val.split('\n');
          for (let k = 0; k < parts.length; k++) {
            if (k > 0) pushLine(curBlockTag || 'div');
            if (parts[k].length > 0) appendWrapped(ancestors, document.createTextNode(parts[k]));
          }
        } else if (ch.nodeType === 1) {
          const tag = ch.tagName.toUpperCase();
          if (tag === 'BR') {
            if (endedBlock) pushLine('div');
            pushLine(curBlockTag || 'div');
            started = true;
          } else if (tag === 'UL' || tag === 'OL') {
            walk(ch, ancestors, curBlockTag);
          } else if (BLOCK_TAGS.has(tag)) {
            const nextTag = KEEP_BLOCK_TAG.has(tag) ? tag.toLowerCase() : 'div';
            if (started || endedBlock) pushLine(nextTag);
            else curLine.tag = nextTag;
            started = true;
            walk(ch, ancestors, nextTag);
            endedBlock = true;
          } else {
            if (endedBlock) pushLine('div');
            walk(ch, ancestors.concat([ch]), curBlockTag);
          }
        }
      }
    };
    walk(root, [], 'div');
    domLines.push(curLine);
    return domLines;
  }
  function linesToHtml(domLines) {
    const out = document.createElement('div');
    domLines.forEach((ln, idx) => {
      if (ln.tag && ln.tag !== 'div') {
        const box = document.createElement(ln.tag);
        if (ln.hasContent && ln.frag.childNodes.length) box.appendChild(ln.frag);
        else box.appendChild(document.createElement('br'));
        out.appendChild(box);
      } else {
        if (idx > 0 && (!domLines[idx - 1].tag || domLines[idx - 1].tag === 'div')) {
          out.appendChild(document.createElement('br'));
        }
        if (ln.hasContent && ln.frag.childNodes.length) {
          out.appendChild(ln.frag);
        }
      }
    });
    if (domLines.length && !domLines[domLines.length - 1].hasContent && (!domLines[domLines.length - 1].tag || domLines[domLines.length - 1].tag === 'div')) {
      out.appendChild(document.createElement('br'));
    }
    return sanitize(out.innerHTML);
  }

  // Formatting for a text merged from two copies of a note (two devices, or a sync that arrived while typing).
  // Every line takes the formatting of the copy it came from. A line both copies have takes the one that changed
  // against the common base; without a base, the formatted one. null when no line is formatted.
  // base / a / b: { text, html } (html empty = plain text); preferA decides real clashes.
  function mergeHtml(mergedText, base, a, b, preferA) {
    const norm = (v) => String(v || '').replace(/\r\n?/g, '\n');
    const side = (x) => {
      const lines = norm(x && x.text).split('\n');
      if (!x || !x.html) return { lines, dom: null, sig: lines.map(() => '') };
      let dom = htmlToLines(x.html);
      if (dom.length === lines.length + 1 && !dom[dom.length - 1].hasContent) dom.pop();
      const textOf = (l) => String(l.frag.textContent || '').replace(/[\u00a0]/g, ' ').replace(/\u200b/g, '');
      if (dom.length !== lines.length || dom.some((l, i) => textOf(l) !== lines[i].replace(/[\u00a0]/g, ' ').replace(/\u200b/g, ''))) {
        const flat = fromMarks(norm(x.text), charMarks(x.html, norm(x.text)));
        dom = flat ? htmlToLines(flat) : null;
        if (dom && dom.length === lines.length + 1 && !dom[dom.length - 1].hasContent) dom.pop();
        if (!dom || dom.length !== lines.length) return { lines, dom: null, sig: lines.map(() => '') };
      }
      const sig = dom.map((l) => {
        const d = document.createElement('div'); d.appendChild(l.frag.cloneNode(true));
        return (l.tag !== 'div' || d.querySelector('*')) ? l.tag + '|' + d.innerHTML : '';
      });
      return { lines, dom, sig };
    };
    const A = side(a), B = side(b), hasBase = !!base, O = hasBase ? side(base) : null;
    if (!A.dom && !B.dom) return null;
    const lines = norm(mergedText).split('\n');
    const mapTo = (x) => (global.BN_STORAGE && global.BN_STORAGE.matchLines ? global.BN_STORAGE.matchLines(lines, x) : null) || lines.map(() => -1);
    const mA = mapTo(A.lines), mB = mapTo(B.lines), mO = O ? mapTo(O.lines) : null;
    const plainLine = (t) => { const frag = document.createDocumentFragment(); if (t) frag.appendChild(document.createTextNode(t)); return { tag: 'div', frag, hasContent: !!t }; };
    let any = false;
    const out = lines.map((t, i) => {
      const ia = mA[i], ib = mB[i], io = mO ? mO[i] : -1;
      let from = null, k = -1;
      if (ia >= 0 && ib >= 0) {
        const sa = A.sig[ia], sb = B.sig[ib], so = io >= 0 ? O.sig[io] : null;
        let useA = preferA;
        if (sa === sb) useA = true;
        else if (so !== null) useA = sb === so ? true : sa === so ? false : preferA;
        else if (!sa || !sb) useA = !!sa;
        from = useA ? A : B; k = useA ? ia : ib;
      } else if (ia >= 0) { from = A; k = ia; } else if (ib >= 0) { from = B; k = ib; }
      if (!from || !from.dom || !from.sig[k]) return plainLine(t);
      any = true;
      const l = from.dom[k];
      return { tag: l.tag, frag: l.frag.cloneNode(true), hasContent: l.hasContent };
    });
    return any ? linesToHtml(out) : null;
  }
  function fromMarks(text, marks) {
    if (!marks) return null;
    return fromRuns(text, runsOf(marks, (m) => m.c, (s, l, m) => [s, l, m.c]),
      runsOf(marks, (m) => (m.f || m.em !== 1) ? m.f + '|' + m.em : '', (s, l, m) => [s, l, m.f, m.em]));
  }

  function rebuildLines(op) {
    const oldPlain = String(textarea ? textarea.value : '').replace(/\r\n?/g, '\n');
    const oldLines = oldPlain.split('\n');

    const domLines = htmlToLines(el.innerHTML);

    // Strip a lone trailing placeholder line caused by a final <br> if it exceeds plain line count by 1
    if (domLines.length === oldLines.length + 1 && !domLines[domLines.length - 1].hasContent) {
      domLines.pop();
    }

    let nextHtml = null;
    if (domLines.length === oldLines.length) {
      if (!op(domLines, () => ({ tag: 'div', frag: document.createDocumentFragment(), hasContent: false }))) return false;
      nextHtml = linesToHtml(domLines);
    } else {
      // Fallback: remap per-character color & style marks by line index so formatting still survives
      const marks = charMarks(el.innerHTML, oldPlain);
      const lineSlices = [];
      let off = 0;
      for (let i = 0; i < oldLines.length; i++) {
        const l = oldLines[i].length;
        lineSlices.push({ text: oldLines[i], marks: marks ? marks.slice(off, off + l) : null });
        off += l + 1;
      }
      if (!op(lineSlices, () => ({ text: '', marks: [] }))) return false;
      const nextPlain = lineSlices.map((s) => s.text).join('\n');
      if (marks) {
        const PLAIN = { c: '', f: 0, em: 1 };
        const newMarks = [];
        lineSlices.forEach((s, idx) => {
          if (idx > 0) newMarks.push(PLAIN);
          if (s.marks) for (let k = 0; k < s.marks.length; k++) newMarks.push(s.marks[k]);
        });
        const cRuns = runsOf(newMarks, (m) => m.c, (s, l, m) => [s, l, m.c]);
        const sRuns = runsOf(newMarks, (m) => (m.f || m.em !== 1) ? m.f + '|' + m.em : '', (s, l, m) => [s, l, m.f, m.em]);
        nextHtml = fromRuns(nextPlain, cRuns, sRuns) || plainToHtml(nextPlain);
      } else {
        nextHtml = plainToHtml(nextPlain);
      }
    }

    show(nextHtml);
    emit();
    return true;
  }

  // Replace [start, end) in plain-text coordinates while preserving surrounding rich formatting
  function replaceSpan(start, end, replacement) {
    if (!active || !el) return false;
    const oldPlain = (textarea ? String(textarea.value || '') : htmlToPlain(el.innerHTML)).replace(/\r/g, '');
    const s = Math.max(0, Math.min(oldPlain.length, Number(start) || 0));
    const e = Math.max(s, Math.min(oldPlain.length, Number(end) || s));
    const rep = String(replacement == null ? '' : replacement).replace(/\r/g, '');
    const nextPlain = oldPlain.slice(0, s) + rep + oldPlain.slice(e);
    const marks = charMarks(el.innerHTML, oldPlain);
    let nextHtml;
    if (marks && marks.length === oldPlain.length) {
      const PLAIN = { c: '', f: 0, em: 1 };
      const repMarks = new Array(rep.length).fill(PLAIN);
      const newMarks = marks.slice(0, s).concat(repMarks, marks.slice(e));
      const cRuns = runsOf(newMarks, (m) => m.c, (st, l, m) => [st, l, m.c]);
      const sRuns = runsOf(newMarks, (m) => (m.f || m.em !== 1) ? m.f + '|' + m.em : '', (st, l, m) => [st, l, m.f, m.em]);
      nextHtml = fromRuns(nextPlain, cRuns, sRuns) || plainToHtml(nextPlain);
    } else {
      nextHtml = plainToHtml(nextPlain);
    }
    show(nextHtml);
    emit();
    return true;
  }

  global.BN_RICH = {
    init, show, hide, hideBar, isActive, apply, sanitize, hasFormatting, pasteHasFormatting, rtfToHtml, htmlToRtf, htmlToNotepadMd, plainToHtml, fingerprint, isRichValid, colorRuns, styleRuns, fromRuns, mergeHtml, caretTextOffset, placeCaretAtTextOffset, moveLine, spliceBlankLines, replaceSpan,
    handleTextareaPaste, trimLeadText, trimLeadHtml, relabelBar, focusEnd, emit, hideBar, lineHeights,
    get element() { return el; }
  };
})(window);
