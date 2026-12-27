/* ==========================================================================
   Byte Notes — Pure-JS Office (.docx / .xlsx / .csv) & Interactive Grid Engine
   Zero external dependencies; works offline in Web, Desktop WebView2 & Android.
   ========================================================================== */
(function (global) {
  'use strict';

  const CRC_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      tbl[i] = c >>> 0;
    }
    return tbl;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function uint8ToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToUint8(b64) {
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // A small file can unpack to gigabytes ("zip bomb"): unpacking stops at this size for the whole document
  const UNZIP_MAX_BYTES = 256 * 1024 * 1024;
  async function inflateRaw(bytes, limit) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Deflate decompression is unavailable in this environment.');
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader(), parts = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) { reader.cancel().catch(() => {}); throw new Error('The document is too large to open.'); }
      parts.push(value);
    }
    const out = new Uint8Array(total);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  async function unzipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocdOff = -1;
    const minOff = Math.max(0, bytes.length - 65558);
    for (let i = bytes.length - 22; i >= minOff; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocdOff = i; break; }
    }
    if (eocdOff < 0) throw new Error('Invalid ZIP/Office archive (EOCD not found).');

    const cdTotal = dv.getUint16(eocdOff + 10, true);
    const cdOffset = dv.getUint32(eocdOff + 16, true);
    const decoder = new TextDecoder('utf-8');
    const entries = new Map();
    let ptr = cdOffset, unpacked = 0;

    for (let idx = 0; idx < cdTotal && ptr + 46 <= bytes.length; idx++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localHdrOff = dv.getUint32(ptr + 42, true);
      const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/\\/g, '/');
      ptr += 46 + nameLen + extraLen + commentLen;

      if (!name || name.endsWith('/')) continue;
      if (localHdrOff + 30 > bytes.length || dv.getUint32(localHdrOff, true) !== 0x04034b50) continue;
      const lfNameLen = dv.getUint16(localHdrOff + 26, true);
      const lfExtraLen = dv.getUint16(localHdrOff + 28, true);
      const dataStart = localHdrOff + 30 + lfNameLen + lfExtraLen;
      const dataEnd = Math.min(bytes.length, dataStart + compSize);
      const rawSlice = bytes.subarray(dataStart, dataEnd);

      if (method === 0) {
        entries.set(name, new Uint8Array(rawSlice));
      } else if (method === 8) {
        entries.set(name, await inflateRaw(rawSlice, UNZIP_MAX_BYTES - unpacked));
      } else continue;
      unpacked += entries.get(name).length;
      if (unpacked > UNZIP_MAX_BYTES) throw new Error('The document is too large to open.');
    }
    return entries;
  }

  function buildZipBytes(fileEntries) {
    const enc = new TextEncoder();
    const localParts = [];
    const cdParts = [];
    let offset = 0;

    for (const item of fileEntries) {
      const nameBytes = enc.encode(item.name);
      const data = item.data instanceof Uint8Array ? item.data : enc.encode(String(item.data || ''));
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      ldv.setUint16(8, 0, true);      // Stored
      ldv.setUint16(10, 0, true);
      ldv.setUint16(12, 0, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(cd.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, 0, true);
      cdv.setUint16(14, 0, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);

      cdParts.push(cd);
      offset += lh.length + data.length;
    }

    const cdSize = cdParts.reduce((s, a) => s + a.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, fileEntries.length, true);
    edv.setUint16(10, fileEntries.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    const totalLen = offset + cdSize + eocd.length;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const p of localParts) { out.set(p, pos); pos += p.length; }
    for (const p of cdParts) { out.set(p, pos); pos += p.length; }
    out.set(eocd, pos);
    return out;
  }

  function escXml(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function colLetter(idx) {
    let s = '', n = idx;
    while (n >= 0) {
      s = String.fromCharCode(65 + (n % 26)) + s;
      n = Math.floor(n / 26) - 1;
    }
    return s;
  }

  function parseCellRef(ref) {
    const m = String(ref || '').trim().toUpperCase().match(/^\$?([A-Z]+)\$?(\d+)$/);
    if (!m) return null;
    let col = 0;
    for (let i = 0; i < m[1].length; i++) col = col * 26 + (m[1].charCodeAt(i) - 64);
    return { col: col - 1, row: parseInt(m[2], 10) - 1 };
  }

  function childByLocal(el, name) {
    if (!el) return null;
    for (let i = 0; i < el.children.length; i++) {
      if (el.children[i].localName === name) return el.children[i];
    }
    return null;
  }

  function childrenByLocal(el, name) {
    const out = [];
    if (!el) return out;
    for (let i = 0; i < el.children.length; i++) {
      if (el.children[i].localName === name) out.push(el.children[i]);
    }
    return out;
  }

  function collectParagraphText(pEl) {
    let out = '';
    const walk = (node) => {
      if (!node || node.nodeType !== 1) return;
      const ln = node.localName;
      if (ln === 't' || ln === 'delText') { out += node.textContent || ''; return; }
      if (ln === 'tab') { out += '\t'; return; }
      if (ln === 'br' || ln === 'cr') { out += '\n'; return; }
      for (let i = 0; i < node.children.length; i++) walk(node.children[i]);
    };
    walk(pEl);
    return out;
  }

  async function parseDocxBuffer(arrayBuffer, filename) {
    const entries = await unzipEntries(arrayBuffer);
    const docBytes = entries.get('word/document.xml');
    if (!docBytes) throw new Error('Missing word/document.xml');
    const xmlStr = new TextDecoder('utf-8').decode(docBytes);
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const body = doc.getElementsByTagName('*');
    let bodyEl = null;
    for (let i = 0; i < body.length; i++) {
      if (body[i].localName === 'body') { bodyEl = body[i]; break; }
    }
    if (!bodyEl) return { title: (filename || 'document').replace(/\.docx?$/i, ''), content: '' };

    const lines = [];
    for (let i = 0; i < bodyEl.children.length; i++) {
      const ch = bodyEl.children[i];
      if (ch.localName === 'p') {
        const pPr = childByLocal(ch, 'pPr');
        const pStyle = childByLocal(pPr, 'pStyle');
        const styleVal = (pStyle && (pStyle.getAttribute('w:val') || pStyle.getAttribute('val'))) || '';
        const hasNum = !!childByLocal(pPr, 'numPr');
        let txt = collectParagraphText(ch);
        const hMatch = styleVal.match(/^(?:Heading|Başlık)\s*([1-6])$/i) || styleVal.match(/^h([1-6])$/i);
        if (hMatch && txt.trim()) txt = '#'.repeat(Number(hMatch[1])) + ' ' + txt.trim();
        else if (hasNum && txt.trim()) txt = '- ' + txt.trim();
        lines.push(txt);
      } else if (ch.localName === 'tbl') {
        const trs = childrenByLocal(ch, 'tr');
        const tableRows = trs.map((tr) => {
          const tcs = childrenByLocal(tr, 'tc');
          return tcs.map((tc) => childrenByLocal(tc, 'p').map(collectParagraphText).join(' ').replace(/\|/g, '\\|').trim());
        });
        if (tableRows.length) {
          lines.push('| ' + tableRows[0].join(' | ') + ' |');
          lines.push('| ' + tableRows[0].map(() => '---').join(' | ') + ' |');
          for (let r = 1; r < tableRows.length; r++) lines.push('| ' + tableRows[r].join(' | ') + ' |');
        }
      }
    }
    const baseTitle = String(filename || 'Document').replace(/\.[^.]+$/, '');
    return { title: baseTitle, content: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  // OpenDocument Text (.odt): paragraphs and headings of content.xml become note lines
  async function parseOdtBuffer(arrayBuffer, filename) {
    const entries = await unzipEntries(arrayBuffer);
    const xmlBytes = entries.get('content.xml');
    const baseTitle = String(filename || 'Document').replace(/\.[^.]+$/, '');
    if (!xmlBytes) throw new Error('Missing content.xml');
    const doc = new DOMParser().parseFromString(new TextDecoder('utf-8').decode(xmlBytes), 'application/xml');
    const all = doc.getElementsByTagName('*');
    let textEl = null;
    for (let i = 0; i < all.length; i++) { if (all[i].localName === 'text' && all[i].parentNode && all[i].parentNode.localName === 'body') { textEl = all[i]; break; } }
    if (!textEl) return { title: baseTitle, content: '' };
    const inline = (node) => {
      let out = '';
      node.childNodes.forEach((c) => {
        if (c.nodeType === 3) { out += c.nodeValue; return; }
        if (c.nodeType !== 1) return;
        const ln = c.localName;
        if (ln === 's') out += ' '.repeat(Math.min(1000, Math.max(1, Number(c.getAttribute('text:c') || c.getAttribute('c')) || 1)));
        else if (ln === 'tab') out += '\t';
        else if (ln === 'line-break') out += '\n';
        else if (ln === 'note' || ln === 'annotation') return;
        else out += inline(c);
      });
      return out;
    };
    const lines = [];
    const walk = (el, listDepth) => {
      for (let i = 0; i < el.children.length; i++) {
        const ch = el.children[i], ln = ch.localName;
        if (ln === 'p') lines.push((listDepth > 0 ? '- ' : '') + inline(ch));
        else if (ln === 'h') {
          const lvl = Math.max(1, Math.min(6, Number(ch.getAttribute('text:outline-level') || ch.getAttribute('outline-level')) || 1));
          lines.push('#'.repeat(lvl) + ' ' + inline(ch).trim());
        } else if (ln === 'list') walk(ch, listDepth + 1);
        else if (ln === 'list-item' || ln === 'section' || ln === 'list-header') walk(ch, listDepth);
        else if (ln === 'table') {
          const rows = [];
          const collectRows = (t) => { for (let k = 0; k < t.children.length; k++) { const r = t.children[k]; if (r.localName === 'table-row') rows.push(r); else if (/^table-(header-)?rows$/.test(r.localName)) collectRows(r); } };
          collectRows(ch);
          const cells = rows.map((r) => Array.from(r.children).filter((c) => c.localName === 'table-cell').map((c) => Array.from(c.children).map(inline).join(' ').replace(/\|/g, '\\|').trim()));
          if (cells.length) {
            lines.push('| ' + cells[0].join(' | ') + ' |');
            lines.push('| ' + cells[0].map(() => '---').join(' | ') + ' |');
            for (let r = 1; r < cells.length; r++) lines.push('| ' + cells[r].join(' | ') + ' |');
          }
        }
      }
    };
    walk(textEl, 0);
    return { title: baseTitle, content: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  // PowerPoint (.pptx), view only: the text of every slide in slide order ("## Slide N" headings)
  async function parsePptxBuffer(arrayBuffer, filename, slideLabel) {
    const entries = await unzipEntries(arrayBuffer);
    const baseTitle = String(filename || 'Presentation').replace(/\.[^.]+$/, '');
    const dec = new TextDecoder('utf-8');
    // Slide order comes from presentation.xml (sldIdLst -> rels); fall back to the file numbers
    let order = [];
    try {
      const pres = entries.get('ppt/presentation.xml'), rels = entries.get('ppt/_rels/presentation.xml.rels');
      if (pres && rels) {
        const relDoc = new DOMParser().parseFromString(dec.decode(rels), 'application/xml');
        const target = {};
        Array.from(relDoc.getElementsByTagName('*')).forEach((r) => { if (r.localName === 'Relationship') target[r.getAttribute('Id')] = r.getAttribute('Target'); });
        const presDoc = new DOMParser().parseFromString(dec.decode(pres), 'application/xml');
        Array.from(presDoc.getElementsByTagName('*')).forEach((el) => {
          if (el.localName !== 'sldId') return;
          const rid = el.getAttribute('r:id') || el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
          const tg = rid && target[rid];
          if (tg) order.push('ppt/' + tg.replace(/^\/?ppt\//, '').replace(/^\.\.\//, ''));
        });
      }
    } catch (_) { order = []; }
    if (!order.length) {
      order = Array.from(entries.keys()).filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
        .sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
    }
    const label = slideLabel || 'Slide';
    const out = [];
    order.forEach((path, idx) => {
      const bytes = entries.get(path);
      if (!bytes) return;
      const doc = new DOMParser().parseFromString(dec.decode(bytes), 'application/xml');
      const paras = [];
      Array.from(doc.getElementsByTagName('*')).forEach((p) => {
        if (p.localName !== 'p' || !p.namespaceURI || p.namespaceURI.indexOf('drawingml') < 0) return;
        let txt = '';
        const walk = (n) => {
          for (let i = 0; i < n.children.length; i++) {
            const c = n.children[i];
            if (c.localName === 't') txt += c.textContent || '';
            else if (c.localName === 'br') txt += '\n';
            else if (c.localName !== 'p') walk(c);
          }
        };
        walk(p);
        const lvl = (() => { const pPr = childByLocal(p, 'pPr'); return pPr ? Number(pPr.getAttribute('lvl')) || 0 : 0; })();
        if (txt.trim()) paras.push((lvl > 0 ? '  '.repeat(lvl) + '- ' : '') + txt.trim());
      });
      out.push('## ' + label + ' ' + (idx + 1));
      out.push(paras.length ? paras.join('\n') : '');
      out.push('');
    });
    return { title: baseTitle, content: out.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
  }

  function buildOdtBytes(title, content) {
    const paras = String(content || '').replace(/\r\n?/g, '\n').split('\n').map((line) => {
      const h = /^(#{1,6})\s+(.*)$/.exec(line);
      const body = (s) => escXml(s).replace(/\t/g, '<text:tab/>').replace(/ {2,}/g, (m) => ' <text:s text:c="' + (m.length - 1) + '"/>');
      if (h) return `<text:h text:outline-level="${h[1].length}">${body(h[2])}</text:h>`;
      return `<text:p>${body(line)}</text:p>`;
    }).join('');
    const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2"';
    const contentXml = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ns}><office:body><office:text>${paras}</office:text></office:body></office:document-content>`;
    const manifest = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">' +
      '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>' +
      '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>';
    // "mimetype" must be the first entry and stored uncompressed (buildZipBytes always stores)
    return buildZipBytes([
      { name: 'mimetype', data: 'application/vnd.oasis.opendocument.text' },
      { name: 'content.xml', data: contentXml },
      { name: 'META-INF/manifest.xml', data: manifest }
    ]);
  }

  function parseLegacyDocBuffer(arrayBuffer, filename) {
    const bytes = new Uint8Array(arrayBuffer);
    const runs = [];
    // Scan UTF-16LE printable blocks (common in Word 97-2003 OLE streams)
    let cur = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = bytes[i] | (bytes[i + 1] << 8);
      const ok = code === 10 || code === 13 || code === 9 || (code >= 32 && code < 127) ||
        (code >= 0x00a0 && code <= 0x024f) || (code >= 0x0370 && code <= 0x04ff);
      if (ok) cur += code === 13 ? '\n' : String.fromCharCode(code);
      else {
        if (cur.trim().length >= 8) runs.push(cur.trim());
        cur = '';
      }
    }
    if (cur.trim().length >= 8) runs.push(cur.trim());
    let text = runs.filter((r) => /[A-Za-z0-9ğüşıöçĞÜŞİÖÇ]{3,}/.test(r) && !/^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|1Table|0Table)$/i.test(r)).join('\n\n');
    if (!text) {
      // Fallback ASCII scan
      const dec = new TextDecoder('latin1').decode(bytes);
      const matches = dec.match(/[A-Za-z0-9ğüşıöçĞÜŞİÖÇ ,.;:!?'"()\-\n\r]{12,}/g) || [];
      text = matches.map((s) => s.trim()).filter(Boolean).join('\n');
    }
    return { title: String(filename || 'Document').replace(/\.[^.]+$/, ''), content: text.trim(), legacyWarning: true };
  }

  function normalizeSheetRows(rows, minR, minC) {
    const minRows = typeof minR === 'number' ? minR : 5, minCols = typeof minC === 'number' ? minC : 5; // a new table is 5 x 5
    const rCount = Math.max(minRows, Math.min(5000, rows.length));
    let cCount = minCols;
    for (let r = 0; r < rows.length; r++) {
      if (Array.isArray(rows[r]) && rows[r].length > cCount) cCount = Math.min(100, rows[r].length);
    }
    const out = [];
    for (let r = 0; r < rCount; r++) {
      const src = Array.isArray(rows[r]) ? rows[r] : [];
      const row = new Array(cCount);
      for (let c = 0; c < cCount; c++) row[c] = src[c] != null ? String(src[c]) : '';
      out.push(row);
    }
    return out;
  }

  function createDefaultGrid(sheetName) {
    return {
      activeSheet: 0,
      sheets: [{ name: sheetName || 'Sheet1', rows: normalizeSheetRows([]) }]
    };
  }

  // Excel column width (characters of the default font, Calibri 11: 7 px per char + 5 px padding) <-> pixels
  function excelWidthToPx(w) { return Math.max(1, Math.round(Number(w) * 7 + 5)); }
  function pxToExcelWidth(px) { return Math.max(0.5, Math.round(((Number(px) - 5) / 7) * 100) / 100); }

  async function parseXlsxBuffer(arrayBuffer) {
    const entries = await unzipEntries(arrayBuffer);
    const dec = new TextDecoder('utf-8');
    const parser = new DOMParser();

    // Shared strings
    const shared = [];
    const ssBytes = entries.get('xl/sharedStrings.xml');
    if (ssBytes) {
      const ssDoc = parser.parseFromString(dec.decode(ssBytes), 'application/xml');
      const all = ssDoc.getElementsByTagName('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].localName === 'si') {
          let s = '';
          const ts = all[i].getElementsByTagName('*');
          for (let j = 0; j < ts.length; j++) if (ts[j].localName === 't') s += ts[j].textContent || '';
          shared.push(s);
        }
      }
    }

    // Workbook relationships & sheet ordering
    const relTargets = new Map();
    const relsBytes = entries.get('xl/_rels/workbook.xml.rels');
    if (relsBytes) {
      const rDoc = parser.parseFromString(dec.decode(relsBytes), 'application/xml');
      const els = rDoc.getElementsByTagName('*');
      for (let i = 0; i < els.length; i++) {
        if (els[i].localName === 'Relationship') {
          const rid = els[i].getAttribute('Id') || '';
          let target = (els[i].getAttribute('Target') || '').replace(/^\//, '');
          if (target && !target.startsWith('xl/')) target = 'xl/' + target;
          if (rid && target) relTargets.set(rid, target);
        }
      }
    }

    const sheetSpecs = [];
    const wbBytes = entries.get('xl/workbook.xml');
    if (wbBytes) {
      const wbDoc = parser.parseFromString(dec.decode(wbBytes), 'application/xml');
      const els = wbDoc.getElementsByTagName('*');
      for (let i = 0; i < els.length; i++) {
        if (els[i].localName === 'sheet') {
          const name = els[i].getAttribute('name') || `Sheet${sheetSpecs.length + 1}`;
          const rid = els[i].getAttribute('r:id') || els[i].getAttribute('id') || '';
          const path = relTargets.get(rid) || `xl/worksheets/sheet${sheetSpecs.length + 1}.xml`;
          sheetSpecs.push({ name, path });
        }
      }
    }
    if (!sheetSpecs.length) {
      for (const k of Array.from(entries.keys()).sort()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) sheetSpecs.push({ name: `Sheet${sheetSpecs.length + 1}`, path: k });
      }
    }
    if (!sheetSpecs.length) throw new Error('No worksheets found in .xlsx file.');

    const sheets = [];
    for (const spec of sheetSpecs) {
      const sBytes = entries.get(spec.path);
      if (!sBytes) continue;
      const sDoc = parser.parseFromString(dec.decode(sBytes), 'application/xml');
      const rawRows = [];
      let maxCol = 0;
      const all = sDoc.getElementsByTagName('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].localName !== 'row') continue;
        const rAttr = all[i].getAttribute('r');
        let rIdx = rAttr ? Math.max(0, parseInt(rAttr, 10) - 1) : rawRows.length;
        if (rIdx >= 5000) continue;
        if (!rawRows[rIdx]) rawRows[rIdx] = [];
        const cells = childrenByLocal(all[i], 'c');
        let autoCol = 0;
        for (const cEl of cells) {
          const ref = parseCellRef(cEl.getAttribute('r'));
          const cIdx = ref ? ref.col : autoCol;
          autoCol = cIdx + 1;
          if (ref && ref.row < 5000) rIdx = ref.row;
          if (cIdx >= 100) continue;
          if (!rawRows[rIdx]) rawRows[rIdx] = [];
          if (cIdx + 1 > maxCol) maxCol = cIdx + 1;

          const fEl = childByLocal(cEl, 'f');
          const vEl = childByLocal(cEl, 'v');
          const isEl = childByLocal(cEl, 'is');
          const type = cEl.getAttribute('t') || '';
          let val = '';
          if (fEl && fEl.textContent) {
            val = '=' + fEl.textContent;
          } else if (type === 's' && vEl) {
            const idx = parseInt(vEl.textContent || '0', 10);
            val = shared[idx] != null ? shared[idx] : '';
          } else if (type === 'inlineStr' && isEl) {
            const ts = isEl.getElementsByTagName('*');
            for (let k = 0; k < ts.length; k++) if (ts[k].localName === 't') val += ts[k].textContent || '';
          } else if (type === 'b' && vEl) {
            val = vEl.textContent === '1' ? 'TRUE' : 'FALSE';
          } else if (vEl) {
            val = vEl.textContent || '';
          }
          rawRows[rIdx][cIdx] = val;
        }
      }
      const rows = normalizeSheetRows(rawRows);
      const sheetObj = { name: spec.name, rows };
      // Sizes exactly as in the file: <cols><col min max width> (characters) and <row ht> (points),
      // with <sheetFormatPr> defaults for the rest (Excel's own default: 8.43 chars = 64 px, 15 pt = 20 px)
      try {
        let defColPx = 64, defRowPx = 20;
        const colPx = [], rowPx = [];
        for (let i = 0; i < all.length; i++) {
          const el = all[i];
          if (el.localName === 'sheetFormatPr') {
            const dcw = parseFloat(el.getAttribute('defaultColWidth'));
            const bcw = parseFloat(el.getAttribute('baseColWidth'));
            if (dcw > 0) defColPx = excelWidthToPx(dcw);
            else if (bcw > 0) defColPx = excelWidthToPx(bcw + 0.71);
            const drh = parseFloat(el.getAttribute('defaultRowHeight'));
            if (drh > 0) defRowPx = Math.round(drh * 96 / 72);
          } else if (el.localName === 'col') {
            const min = Math.max(1, parseInt(el.getAttribute('min'), 10) || 1);
            const max = Math.min(100, parseInt(el.getAttribute('max'), 10) || min);
            const hidden = el.getAttribute('hidden') === '1' || el.getAttribute('hidden') === 'true';
            const w = parseFloat(el.getAttribute('width'));
            for (let c = min; c <= max; c++) if (w > 0 || hidden) colPx[c - 1] = hidden ? 28 : excelWidthToPx(w);
          } else if (el.localName === 'row') {
            const r = parseInt(el.getAttribute('r'), 10);
            const ht = parseFloat(el.getAttribute('ht'));
            if (r > 0 && r <= 5000 && ht > 0) rowPx[r - 1] = Math.round(ht * 96 / 72);
          }
        }
        const colCount = rows[0] ? rows[0].length : 0;
        const cw = [], rh = [];
        for (let c = 0; c < colCount; c++) cw.push(colPx[c] || defColPx);
        for (let r = 0; r < rows.length; r++) rh.push(rowPx[r] || defRowPx);
        sheetObj.colWidths = cw;
        sheetObj.rowHeights = rh;
      } catch (_) {}
      sheets.push(sheetObj);
    }
    return { activeSheet: 0, sheets: sheets.length ? sheets : createDefaultGrid().sheets };
  }

  function detectCsvDelimiter(text, forcedDelim) {
    if (forcedDelim) return forcedDelim;
    const src = String(text || '').replace(/^\uFEFF/, '');
    const sepMatch = src.match(/^sep=([^\r\n])\r?\n/i);
    if (sepMatch) return sepMatch[1];
    const firstLine = src.split(/\r?\n/)[0] || '';
    const semis = (firstLine.match(/;/g) || []).length;
    const commas = (firstLine.match(/,/g) || []).length;
    const tabs = (firstLine.match(/\t/g) || []).length;
    if (tabs > commas && tabs >= semis) return '\t';
    if (semis > commas) return ';';
    return ',';
  }

  function parseCsvLine(line, delim) {
    const d = delim || ',';
    const s = String(line == null ? '' : line);
    const row = [];
    let cell = '', inQuotes = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQuotes) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === d) { row.push(cell); cell = ''; }
        else cell += ch;
      }
    }
    row.push(cell);
    return row;
  }

  function parseCsvText(text, forcedDelim) {
    let src = String(text || '').replace(/^\uFEFF/, '');
    const delim = detectCsvDelimiter(src, forcedDelim);
    const sepMatch = !forcedDelim ? src.match(/^sep=([^\r\n])\r?\n/i) : null;
    if (sepMatch) src = src.slice(sepMatch[0].length);
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === delim) { row.push(cell); cell = ''; }
        else if (ch === '\r' && src[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
        else if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; }
        else cell += ch;
      }
    }
    if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
    return { activeSheet: 0, sheets: [{ name: 'Sheet1', rows: normalizeSheetRows(rows) }] };
  }

  function trimTrailingEmpty(rows) {
    let lastR = -1, lastC = -1;
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '' && row[c] != null) {
          if (r > lastR) lastR = r;
          if (c > lastC) lastC = c;
        }
      }
    }
    if (lastR < 0 || lastC < 0) return [['']];
    return rows.slice(0, lastR + 1).map((r) => r.slice(0, lastC + 1));
  }

  function buildXlsxBytes(grid) {
    const sheets = (grid && Array.isArray(grid.sheets) && grid.sheets.length)
      ? grid.sheets
      : [{ name: 'Sheet1', rows: [['']] }];

    const ctOverrides = sheets.map((_, i) =>
      `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ).join('');
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      ctOverrides + `</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`;

    const wbSheetsXml = sheets.map((sh, i) =>
      `<sheet name="${escXml((sh.name || `Sheet${i + 1}`).slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    ).join('');
    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheetsXml}</sheets></workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `</Relationships>`;

    const entries = [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'xl/workbook.xml', data: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', data: wbRelsXml }
    ];

    sheets.forEach((sh, i) => {
      const trimmed = trimTrailingEmpty(sh.rows || []);
      let rowsXml = '';
      for (let r = 0; r < trimmed.length; r++) {
        let cellsXml = '';
        for (let c = 0; c < trimmed[r].length; c++) {
          const val = trimmed[r][c] == null ? '' : String(trimmed[r][c]);
          if (val === '') continue;
          const ref = colLetter(c) + (r + 1);
          if (val.startsWith('=') && val.length > 1) {
            const evaled = evalCellDisplay(val, sh.rows || []);
            const num = Number(evaled);
            const vTag = (!isNaN(num) && evaled !== '') ? `<v>${num}</v>` : '';
            cellsXml += `<c r="${ref}"><f>${escXml(val.slice(1))}</f>${vTag}</c>`;
          } else if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(val)) {
            cellsXml += `<c r="${ref}"><v>${val}</v></c>`;
          } else {
            cellsXml += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escXml(val)}</t></is></c>`;
          }
        }
        const rh = Array.isArray(sh.rowHeights) ? Number(sh.rowHeights[r]) : 0;
        const htAttr = rh > 0 ? ` ht="${Math.round(rh * 72 / 96 * 100) / 100}" customHeight="1"` : '';
        if (cellsXml || htAttr) rowsXml += `<row r="${r + 1}"${htAttr}>${cellsXml}</row>`;
      }
      // Rows past the last filled one that still have their own height
      if (Array.isArray(sh.rowHeights)) {
        for (let r = trimmed.length; r < Math.min(sh.rowHeights.length, 5000); r++) {
          const rh = Number(sh.rowHeights[r]);
          if (rh > 0 && rh !== 20) rowsXml += `<row r="${r + 1}" ht="${Math.round(rh * 72 / 96 * 100) / 100}" customHeight="1"/>`;
        }
      }
      let colsXml = '';
      if (Array.isArray(sh.colWidths)) {
        sh.colWidths.forEach((px, c) => {
          if (Number(px) > 0) colsXml += `<col min="${c + 1}" max="${c + 1}" width="${pxToExcelWidth(px)}" customWidth="1"/>`;
        });
      }
      const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
        `<sheetFormatPr defaultRowHeight="15"/>${colsXml ? `<cols>${colsXml}</cols>` : ''}<sheetData>${rowsXml}</sheetData></worksheet>`;
      entries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: wsXml });
    });

    return buildZipBytes(entries);
  }

  function buildDelimitedText(grid, delim, noBom) {
    const d = delim || ',';
    const sheets = (grid && Array.isArray(grid.sheets) && grid.sheets.length) ? grid.sheets : [{ rows: [['']] }];
    const idx = Math.min(sheets.length - 1, Math.max(0, Number(grid && grid.activeSheet) || 0));
    const trimmed = trimTrailingEmpty(sheets[idx].rows || []);
    const escCsv = (v) => {
      const s = String(v == null ? '' : v);
      return (s.includes(d) || /[",\r\n]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const body = trimmed.map((r) => r.map(escCsv).join(d)).join('\r\n');
    return noBom ? body : ('\uFEFF' + body);
  }

  function buildCsvText(grid) {
    return buildDelimitedText(grid, ',', false);
  }

  function buildDocxBytes(title, content, grid) {
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
      `</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
      `</Relationships>`;

    const paras = [];
    if (title && String(title).trim()) {
      paras.push(`<w:p><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${escXml(title)}</w:t></w:r></w:p>`);
    }
    const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
    for (const line of lines) {
      paras.push(`<w:p><w:r><w:t xml:space="preserve">${escXml(line)}</w:t></w:r></w:p>`);
    }
    if (grid && Array.isArray(grid.sheets) && grid.sheets.length) {
      const sh = grid.sheets[Math.min(grid.sheets.length - 1, Math.max(0, Number(grid.activeSheet) || 0))];
      const trimmed = trimTrailingEmpty(sh.rows || []);
      if (trimmed.length && trimmed.some((row) => row.some((x) => x !== ''))) {
        const tblRows = trimmed.map((row) =>
          `<w:tr>${row.map((cell) => `<w:tc><w:p><w:r><w:t xml:space="preserve">${escXml(evalCellDisplay(cell, sh.rows || []))}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`
        ).join('');
        paras.push(`<w:tbl><w:tblPr><w:tblBorders>` +
          `<w:top w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `<w:left w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `<w:right w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>` +
          `</w:tblBorders></w:tblPr>${tblRows}</w:tbl>`);
      }
    }

    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras.join('')}<w:sectPr/></w:body></w:document>`;

    return buildZipBytes([
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'word/document.xml', data: docXml }
    ]);
  }

  function gridToPlainText(grid) {
    if (!grid || !Array.isArray(grid.sheets) || !grid.sheets.length) return '';
    return grid.sheets.map((sh) => {
      const trimmed = trimTrailingEmpty(sh.rows || []);
      const lines = trimmed
        .filter((r) => r.some((x) => String(x || '').trim() !== ''))
        .map((r) => r.map((c) => evalCellDisplay(c, sh.rows || [])).join('\t'));
      if (!lines.length) return '';
      return (grid.sheets.length > 1 ? `[${sh.name}]\n` : '') + lines.join('\n');
    }).filter(Boolean).join('\n\n');
  }

  // ------------------------------------------------------------------------
  // Safe Spreadsheet Formula Evaluator (no eval)
  // ------------------------------------------------------------------------
  function collectRangeValues(rangeStr, rows, visited) {
    const parts = String(rangeStr || '').split(':');
    if (parts.length !== 2) return [];
    const a = parseCellRef(parts[0]), b = parseCellRef(parts[1]);
    if (!a || !b) return [];
    const r1 = Math.min(a.row, b.row), r2 = Math.max(a.row, b.row);
    const c1 = Math.min(a.col, b.col), c2 = Math.max(a.col, b.col);
    const nums = [];
    for (let r = r1; r <= r2 && r < rows.length; r++) {
      for (let c = c1; c <= c2 && c < (rows[r] || []).length; c++) {
        const val = evalCellAt(r, c, rows, visited);
        if (val === null) continue;
        const num = Number(val);
        if (val !== '' && !isNaN(num)) nums.push(num);
      }
    }
    return nums;
  }

  function evalArgsNumbers(argText, rows, visited) {
    const out = [];
    String(argText || '').split(',').map((s) => s.trim()).filter(Boolean).forEach((part) => {
      if (part.includes(':')) {
        out.push(...collectRangeValues(part, rows, visited));
      } else {
        const val = evalFormulaExpr(part, rows, visited);
        const n = Number(val);
        if (!isNaN(n) && val !== '') out.push(n);
      }
    });
    return out;
  }

  function evalFormulaExpr(expr, rows, visited) {
    let s = String(expr || '').trim();
    // Resolve aggregate functions first
    s = s.replace(/\b(SUM|AVG|AVERAGE|MIN|MAX|COUNT)\s*\(([^()]*)\)/gi, (_, fn, args) => {
      const nums = evalArgsNumbers(args, rows, visited);
      const u = fn.toUpperCase();
      if (u === 'SUM') return String(nums.reduce((a, b) => a + b, 0));
      if (u === 'AVG' || u === 'AVERAGE') return String(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0);
      if (u === 'MIN') return String(nums.length ? Math.min(...nums) : 0);
      if (u === 'MAX') return String(nums.length ? Math.max(...nums) : 0);
      if (u === 'COUNT') return String(nums.length);
      return '0';
    });

    // Replace cell references with their evaluated numeric value
    s = s.replace(/\$?[A-Z]{1,3}\$?\d+/gi, (tok) => {
      const ref = parseCellRef(tok);
      if (!ref || ref.row >= rows.length || ref.col >= (rows[ref.row] || []).length) return '0';
      const v = evalCellAt(ref.row, ref.col, rows, visited);
      if (v === null) return '0';
      const n = Number(v);
      return (!isNaN(n) && v !== '') ? String(n) : '0';
    });

    // Recursive descent parser for arithmetic expressions
    let pos = 0;
    const skipWs = () => { while (pos < s.length && /\s/.test(s[pos])) pos++; };
    const parseExpr = () => {
      let left = parseTerm();
      while (true) {
        skipWs();
        if (s[pos] === '+') { pos++; left += parseTerm(); }
        else if (s[pos] === '-') { pos++; left -= parseTerm(); }
        else break;
      }
      return left;
    };
    const parseTerm = () => {
      let left = parseFactor();
      while (true) {
        skipWs();
        if (s[pos] === '*') { pos++; left *= parseFactor(); }
        else if (s[pos] === '/') { pos++; const d = parseFactor(); left = d === 0 ? NaN : left / d; }
        else break;
      }
      return left;
    };
    const parseFactor = () => {
      skipWs();
      if (s[pos] === '+') { pos++; return parseFactor(); }
      if (s[pos] === '-') { pos++; return -parseFactor(); }
      if (s[pos] === '(') {
        pos++;
        const v = parseExpr();
        skipWs();
        if (s[pos] === ')') pos++;
        return v;
      }
      const m = s.slice(pos).match(/^\d+(?:\.\d+)?/);
      if (m) { pos += m[0].length; return Number(m[0]); }
      throw new Error('Syntax');
    };
    const res = parseExpr();
    skipWs();
    if (pos !== s.length || isNaN(res)) return '#ERR';
    return Number.isInteger(res) ? String(res) : String(Math.round(res * 1e6) / 1e6);
  }

  // Value of another cell; null when it is part of the formula itself (a circle). Every cell is worked out once per
  // formula: "=B1+B1", "=C1+C1", … in a chain would otherwise double the work at each step and freeze the app.
  const EVAL_MAX_CELLS = 200000;
  function evalCellAt(r, c, rows, visited) {
    const raw = (rows[r] || [])[c] || '';
    if (++visited.steps > EVAL_MAX_CELLS) throw new Error('Too large');
    if (!String(raw).startsWith('=')) return String(raw);
    const key = r + ',' + c;
    if (visited.has(key)) return null;
    if (visited.done.has(key)) return visited.done.get(key);
    visited.add(key);
    const v = evalCellInternal(raw, rows, visited);
    visited.delete(key);
    visited.done.set(key, v);
    return v;
  }

  function evalCellInternal(raw, rows, visited) {
    const str = String(raw == null ? '' : raw);
    if (!str.startsWith('=') || str.length < 2) return str;
    try { return evalFormulaExpr(str.slice(1), rows, visited); }
    catch (_) { return '#ERR'; }
  }

  function evalCellDisplay(raw, rows) {
    return evalCellInternal(raw, rows, Object.assign(new Set(), { steps: 0, done: new Map() }));
  }

  // ------------------------------------------------------------------------
  // Interactive Spreadsheet Grid Renderer
  // ------------------------------------------------------------------------
  const GRID_DEFAULT_COL_W = 96, GRID_DEFAULT_ROW_H = 28, GRID_HDR_W = 38;
  function clampSize(v, fallback, min, max) {
    const n = Number(v);
    if (!isFinite(n) || n <= 0) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
  }
  // null = back to the default size
  function setSheetSize(sheet, kind, idx, px) {
    const key = kind === 'col' ? 'colWidths' : 'rowHeights';
    if (!Array.isArray(sheet[key])) sheet[key] = [];
    const arr = sheet[key];
    while (arr.length <= idx) arr.push(null);
    arr[idx] = px == null ? null : Math.round(px);
    while (arr.length && arr[arr.length - 1] == null) arr.pop();
    if (!arr.length) delete sheet[key];
  }
  function renderGrid(container, note, callbacks) {
    if (!container) return;
    if (!note || !note.grid || !Array.isArray(note.grid.sheets) || !note.grid.sheets.length) {
      container.style.display = 'none';
      container.innerHTML = '';
      return;
    }
    container.style.display = 'flex';
    const t = callbacks.t;
    const esc = global.BN_SEARCH.escapeHtml;
    const grid = note.grid;
    const activeIdx = Math.min(grid.sheets.length - 1, Math.max(0, Number(grid.activeSheet) || 0));
    grid.activeSheet = activeIdx;
    const sheet = grid.sheets[activeIdx];
    const hasRows = Array.isArray(sheet.rows) && sheet.rows.length > 0;
    sheet.rows = normalizeSheetRows(sheet.rows || [], hasRows ? 1 : 5, hasRows ? 1 : 5);
    const rowCount = sheet.rows.length;
    const colCount = sheet.rows[0].length;

    // Column widths / row heights (px) live on the sheet; missing entries use the default size
    const colW = (c) => clampSize(sheet.colWidths && sheet.colWidths[c], GRID_DEFAULT_COL_W, 28, 900);
    const rowH = (r) => clampSize(sheet.rowHeights && sheet.rowHeights[r], GRID_DEFAULT_ROW_H, 18, 400);
    const rsTitle = esc(t('gridResizeHint') || 'Drag to resize, double-click to reset');
    let colgroup = `<col style="width:${GRID_HDR_W}px">`;
    let tableW = GRID_HDR_W;
    let colHdrs = '<th class="bn-grid-corner">#</th>';
    for (let c = 0; c < colCount; c++) {
      colgroup += `<col data-col="${c}" style="width:${colW(c)}px">`;
      tableW += colW(c);
      colHdrs += `<th class="bn-grid-col-hdr">${colLetter(c)}<span class="bn-grid-col-resize" data-col-rs="${c}" title="${rsTitle}"></span></th>`;
    }

    const GRID_PAGE_SIZE = 200;
    const totalPages = rowCount > 250 ? Math.ceil(rowCount / GRID_PAGE_SIZE) : 1;
    const page = totalPages > 1 ? Math.min(totalPages - 1, Math.max(0, Number(sheet._page) || 0)) : 0;
    sheet._page = page;
    const rowStart = page * GRID_PAGE_SIZE;
    const rowEnd = totalPages > 1 ? Math.min(rowCount, rowStart + GRID_PAGE_SIZE) : rowCount;

    let bodyHtml = '';
    for (let r = rowStart; r < rowEnd; r++) {
      const h = rowH(r), hs = h !== GRID_DEFAULT_ROW_H ? ` style="height:${h}px"` : '';
      let tds = `<th class="bn-grid-row-hdr"${hs}>${r + 1}<span class="bn-grid-row-resize" data-row-rs="${r}" title="${rsTitle}"></span></th>`;
      for (let c = 0; c < colCount; c++) {
        const raw = sheet.rows[r][c] || '';
        const disp = raw.startsWith('=') ? evalCellDisplay(raw, sheet.rows) : raw;
        tds += `<td><input type="text" class="bn-grid-cell-input" data-r="${r}" data-c="${c}" value="${esc(disp)}"${hs} /></td>`;
      }
      bodyHtml += `<tr data-row="${r}">${tds}</tr>`;
    }
    const pagerHtml = totalPages > 1
      ? `<div class="bn-grid-toolbar-group"><button type="button" class="bn-grid-btn" id="btnGridPrevPage"${page <= 0 ? ' disabled' : ''}>‹</button><span class="bn-grid-page-info">${rowStart + 1}–${rowEnd} / ${rowCount}</span><button type="button" class="bn-grid-btn" id="btnGridNextPage"${page >= totalPages - 1 ? ' disabled' : ''}>›</button></div>`
      : '';

    const tabsHtml = grid.sheets.map((sh, i) =>
      `<div class="bn-grid-tab ${i === activeIdx ? 'active' : ''}" data-sheet-idx="${i}">` +
      `<span>${esc(sh.name || `Sheet${i + 1}`)}</span>` +
      (grid.sheets.length > 1 ? `<button type="button" class="bn-grid-tab-close" data-sheet-del="${i}" title="${esc(t('close'))}">×</button>` : '') +
      `</div>`
    ).join('') + `<button type="button" class="bn-grid-btn" id="btnGridAddSheet">${esc(t('gridAddSheet'))}</button>`;

    const moveHint = esc(t('gridMoveHint') || 'Drag to move');
    const sizeHint = esc(t('tlResizeHint') || 'Resize');
    container.innerHTML =
      `<div class="bn-grid-toolbar">` +
      `<span class="bn-grid-grip" title="${moveHint}" aria-label="${moveHint}">⠿</span>` +
      `<div class="bn-grid-toolbar-group">` +
      `<button type="button" class="bn-grid-btn" id="btnGridAddRow">${esc(t('gridAddRow'))}</button>` +
      `<button type="button" class="bn-grid-btn" id="btnGridDelRow">${esc(t('gridDelRow'))}</button>` +
      `<button type="button" class="bn-grid-btn" id="btnGridAddCol">${esc(t('gridAddCol'))}</button>` +
      `<button type="button" class="bn-grid-btn" id="btnGridDelCol">${esc(t('gridDelCol'))}</button>` +
      `</div>` +
      pagerHtml +
      `<div class="bn-grid-toolbar-group">` +
      `<button type="button" class="bn-grid-btn" id="btnGridExportXlsx">${esc(t('ioExportXlsx'))}</button>` +
      `<button type="button" class="bn-grid-btn" id="btnGridExportCsv">${esc(t('ioExportCsv'))}</button>` +
      `</div></div>` +
      `<div class="bn-grid-scroll"><table class="bn-grid-table" style="width:${tableW}px"><colgroup>${colgroup}</colgroup><thead><tr>${colHdrs}</tr></thead><tbody>${bodyHtml}</tbody></table></div>` +
      `<div class="bn-grid-tabs">${tabsHtml}</div>` +
      `<div class="bn-tl-resize-handle bn-grid-size-handle" title="${sizeHint}" aria-label="${sizeHint}"></div>` +
      `<button type="button" class="pill-del-btn bn-grid-del-x" title="${esc(t('pillDelete') || 'Delete')}" aria-label="${esc(t('pillDelete') || 'Delete')}">×</button>`;
    const delX = container.querySelector('.bn-grid-del-x');
    if (delX) {
      delX.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); });
      delX.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (callbacks.onRemoveGridNow) callbacks.onRemoveGridNow(); });
    }
    // Saved size of the table box (width / height of its scroll area), like the todo / timeline cards
    const view = grid.view || {};
    const scrollEl = container.querySelector('.bn-grid-scroll');
    if (scrollEl && Number(view.h) > 0) { scrollEl.style.height = Math.round(view.h) + 'px'; scrollEl.style.maxHeight = 'none'; }

    const focusCell = (r, c) => {
      const inp = container.querySelector(`.bn-grid-cell-input[data-r="${r}"][data-c="${c}"]`);
      if (inp) { inp.focus(); inp.select(); }
    };

    const refreshFormulaDisplays = (skipEl) => {
      container.querySelectorAll('.bn-grid-cell-input').forEach((inp) => {
        if (inp === skipEl || document.activeElement === inp) return;
        const rr = Number(inp.getAttribute('data-r')), cc = Number(inp.getAttribute('data-c'));
        const rawVal = (sheet.rows[rr] && sheet.rows[rr][cc]) || '';
        if (rawVal.startsWith('=')) inp.value = evalCellDisplay(rawVal, sheet.rows);
      });
    };

    container.querySelectorAll('.bn-grid-cell-input').forEach((inp) => {
      const r = Number(inp.getAttribute('data-r'));
      const c = Number(inp.getAttribute('data-c'));
      inp.addEventListener('focus', () => {
        const raw = (sheet.rows[r] && sheet.rows[r][c]) || '';
        if (raw.startsWith('=')) inp.value = raw;
      });
      inp.addEventListener('input', () => {
        sheet.rows[r][c] = inp.value;
        refreshFormulaDisplays(inp);
        callbacks.onGridChanged(grid);
      });
      inp.addEventListener('blur', () => {
        const raw = (sheet.rows[r] && sheet.rows[r][c]) || '';
        if (raw.startsWith('=')) inp.value = evalCellDisplay(raw, sheet.rows);
      });
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && !ev.shiftKey) {
          ev.preventDefault();
          if (r + 1 >= sheet.rows.length) {
            sheet.rows.push(new Array(colCount).fill(''));
            callbacks.onGridChanged(grid);
            renderGrid(container, note, callbacks);
          }
          focusCell(r + 1, c);
        } else if (ev.key === 'Tab') {
          ev.preventDefault();
          const nextC = ev.shiftKey ? c - 1 : c + 1;
          if (!ev.shiftKey && nextC >= colCount) {
            sheet.rows.forEach((row) => row.push(''));
            callbacks.onGridChanged(grid);
            renderGrid(container, note, callbacks);
            focusCell(r, nextC);
          } else if (nextC >= 0 && nextC < colCount) {
            focusCell(r, nextC);
          }
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (r + 1 < sheet.rows.length) focusCell(r + 1, c);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (r > 0) focusCell(r - 1, c);
        }
      });
      inp.addEventListener('paste', (ev) => {
        const txt = ev.clipboardData && ev.clipboardData.getData('text/plain');
        if (!txt || (!txt.includes('\t') && !txt.includes('\n'))) return;
        ev.preventDefault();
        const block = txt.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
        const needRows = r + block.length;
        const needCols = c + Math.max(...block.map((x) => x.length));
        while (sheet.rows.length < needRows) sheet.rows.push(new Array(colCount).fill(''));
        if (needCols > sheet.rows[0].length) {
          const add = needCols - sheet.rows[0].length;
          sheet.rows.forEach((row) => { for (let k = 0; k < add; k++) row.push(''); });
        }
        for (let dr = 0; dr < block.length; dr++) {
          for (let dc = 0; dc < block[dr].length; dc++) sheet.rows[r + dr][c + dc] = block[dr][dc];
        }
        callbacks.onGridChanged(grid);
        renderGrid(container, note, callbacks);
        focusCell(r, c);
      });
    });

    // Drag a header edge to resize a column / row; double-click it to go back to the default size
    const tableEl = container.querySelector('.bn-grid-table');
    const startResize = (ev, kind, idx) => {
      if (ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      const start = kind === 'col' ? ev.clientX : ev.clientY;
      const base = kind === 'col' ? colW(idx) : rowH(idx);
      const colEl = kind === 'col' ? container.querySelector(`col[data-col="${idx}"]`) : null;
      const rowEls = kind === 'row' ? Array.from(container.querySelectorAll(`tr[data-row="${idx}"] th, tr[data-row="${idx}"] .bn-grid-cell-input`)) : [];
      const baseTableW = tableEl ? tableEl.offsetWidth : 0;
      let cur = base;
      document.body.classList.add(kind === 'col' ? 'bn-grid-resizing-col' : 'bn-grid-resizing-row');
      const onMove = (mv) => {
        const d = (kind === 'col' ? mv.clientX : mv.clientY) - start;
        cur = kind === 'col' ? clampSize(base + d, base, 28, 900) : clampSize(base + d, base, 18, 400);
        if (colEl) { colEl.style.width = cur + 'px'; if (tableEl) tableEl.style.width = (baseTableW + cur - base) + 'px'; }
        rowEls.forEach((el) => { el.style.height = cur + 'px'; });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        document.body.classList.remove('bn-grid-resizing-col', 'bn-grid-resizing-row');
        if (cur === base) return;
        setSheetSize(sheet, kind, idx, cur);
        callbacks.onGridChanged(grid);
      };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    };
    container.querySelectorAll('[data-col-rs]').forEach((h) => {
      const c = Number(h.getAttribute('data-col-rs'));
      h.addEventListener('pointerdown', (ev) => startResize(ev, 'col', c));
      h.addEventListener('dblclick', (ev) => { ev.preventDefault(); setSheetSize(sheet, 'col', c, null); callbacks.onGridChanged(grid); renderGrid(container, note, callbacks); });
    });
    // Touch screens: the thin edge is hard to hit, so dragging anywhere on a column / row header resizes it
    const coarse = !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);
    if (coarse) {
      container.querySelectorAll('.bn-grid-col-hdr').forEach((th) => {
        const h = th.querySelector('[data-col-rs]');
        if (h) th.addEventListener('pointerdown', (ev) => { if (ev.target === th) startResize(ev, 'col', Number(h.getAttribute('data-col-rs'))); });
      });
      container.querySelectorAll('.bn-grid-row-hdr').forEach((th) => {
        const h = th.querySelector('[data-row-rs]');
        if (h) th.addEventListener('pointerdown', (ev) => { if (ev.target === th) startResize(ev, 'row', Number(h.getAttribute('data-row-rs'))); });
      });
    }
    container.querySelectorAll('[data-row-rs]').forEach((h) => {
      const r = Number(h.getAttribute('data-row-rs'));
      h.addEventListener('pointerdown', (ev) => startResize(ev, 'row', r));
      h.addEventListener('dblclick', (ev) => { ev.preventDefault(); setSheetSize(sheet, 'row', r, null); callbacks.onGridChanged(grid); renderGrid(container, note, callbacks); });
    });

    const q = (id) => container.querySelector('#' + id);
    q('btnGridAddRow').addEventListener('click', () => {
      sheet.rows.push(new Array(colCount).fill(''));
      if (sheet.rows.length > 250) sheet._page = Math.ceil(sheet.rows.length / GRID_PAGE_SIZE) - 1;
      callbacks.onGridChanged(grid); renderGrid(container, note, callbacks);
    });
    if (q('btnGridPrevPage')) q('btnGridPrevPage').addEventListener('click', () => { sheet._page = Math.max(0, page - 1); renderGrid(container, note, callbacks); });
    if (q('btnGridNextPage')) q('btnGridNextPage').addEventListener('click', () => { sheet._page = Math.min(totalPages - 1, page + 1); renderGrid(container, note, callbacks); });
    q('btnGridDelRow').addEventListener('click', () => {
      if (sheet.rows.length <= 1) return;
      sheet.rows.pop();
      if (Array.isArray(sheet.rowHeights) && sheet.rowHeights.length > sheet.rows.length) sheet.rowHeights.length = sheet.rows.length;
      callbacks.onGridChanged(grid); renderGrid(container, note, callbacks);
    });
    q('btnGridAddCol').addEventListener('click', () => {
      sheet.rows.forEach((r) => r.push(''));
      callbacks.onGridChanged(grid); renderGrid(container, note, callbacks);
    });
    q('btnGridDelCol').addEventListener('click', () => {
      if (colCount <= 1) return;
      sheet.rows.forEach((r) => r.pop());
      if (Array.isArray(sheet.colWidths) && sheet.colWidths.length > colCount - 1) sheet.colWidths.length = colCount - 1;
      callbacks.onGridChanged(grid); renderGrid(container, note, callbacks);
    });
    q('btnGridExportXlsx').addEventListener('click', () => callbacks.onExport('xlsx'));
    q('btnGridExportCsv').addEventListener('click', () => callbacks.onExport('csv'));

    q('btnGridAddSheet').addEventListener('click', () => {
      grid.sheets.push({ name: `${t('gridSheetDefault')}${grid.sheets.length + 1}`, rows: normalizeSheetRows([]) });
      grid.activeSheet = grid.sheets.length - 1;
      callbacks.onGridChanged(grid); renderGrid(container, note, callbacks);
    });
    container.querySelectorAll('[data-sheet-idx]').forEach((tab) => {
      const idx = Number(tab.getAttribute('data-sheet-idx'));
      tab.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-sheet-del]')) return;
        grid.activeSheet = idx;
        callbacks.onGridChanged(grid, true);
        renderGrid(container, note, callbacks);
      });
      tab.addEventListener('dblclick', (ev) => {
        if (ev.target.closest('[data-sheet-del]')) return;
        if (typeof callbacks.onRenameSheet === 'function') {
          callbacks.onRenameSheet(idx, sheet.name, () => renderGrid(container, note, callbacks));
        }
      });
    });
    container.querySelectorAll('[data-sheet-del]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (grid.sheets.length <= 1) return;
        const idx = Number(btn.getAttribute('data-sheet-del'));
        grid.sheets.splice(idx, 1);
        grid.activeSheet = Math.min(grid.activeSheet, grid.sheets.length - 1);
        callbacks.onGridChanged(grid);
        renderGrid(container, note, callbacks);
      });
    });
  }

  global.BN_OFFICE = {
    uint8ToBase64,
    base64ToUint8,
    unzipEntries,
    buildZipBytes,
    parseDocxBuffer,
    parseOdtBuffer,
    parsePptxBuffer,
    buildOdtBytes,
    parseLegacyDocBuffer,
    parseXlsxBuffer,
    detectCsvDelimiter,
    parseCsvLine,
    parseCsvText,
    buildDelimitedText,
    buildXlsxBytes,
    buildCsvText,
    colLetter,
    buildDocxBytes,
    gridToPlainText,
    createDefaultGrid,
    evalCellDisplay,
    renderGrid
  };
})(window);
