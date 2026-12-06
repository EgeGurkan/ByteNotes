/* ==========================================================================
   Byte Notes — Real Client-Side Importers for 7 Note Services
   Google Keep, OneNote, Apple Notes, Notion, Obsidian, Joplin (.jex TAR), Evernote (.enex)
   ========================================================================== */
(function (global) {
  'use strict';

  function stripHtml(html) {
    if (!html) return '';
    const withNewlines = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n').replace(/<li[^>]*>/gi, '- ');
    const doc = new DOMParser().parseFromString(withNewlines, 'text/html');
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function stripRtf(rtf) {
    if (!rtf) return '';
    return rtf.replace(/\\par[d]?/g, '\n').replace(/\\tab/g, '\t')
      .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\[a-z]+-?\d* ?/g, '').replace(/[{}]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function cleanNotionTitle(filename) { return filename.replace(/\.[^.]+$/, '').replace(/\s+[0-9a-fA-F]{32}$/, '').trim() || 'Untitled'; }
  function baseTitle(filename) { return filename.replace(/\.[^.]+$/, '').trim() || 'Untitled'; }

  function parseGoogleKeep(filename, text) {
    if (filename.toLowerCase().endsWith('.json')) {
      const data = JSON.parse(text);
      let body = data.textContent || '';
      if (Array.isArray(data.listContent) && data.listContent.length) {
        const items = data.listContent.map((i) => `${i.isChecked ? '- [x]' : '- [ ]'} ${i.text || ''}`);
        body = (body ? body + '\n' : '') + items.join('\n');
      }
      return [{
        title: data.title || baseTitle(filename), content: body.trim(), folder: 'Google Keep',
        createdAt: data.createdTimestampUsec ? new Date(data.createdTimestampUsec / 1000).toISOString() : undefined,
        updatedAt: data.userEditedTimestampUsec ? new Date(data.userEditedTimestampUsec / 1000).toISOString() : undefined
      }];
    }
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const titleEl = doc.querySelector('.title') || doc.querySelector('title');
    const contentEl = doc.querySelector('.content') || doc.body;
    return [{ title: (titleEl && titleEl.textContent.trim()) || baseTitle(filename), content: stripHtml(contentEl ? contentEl.innerHTML : text), folder: 'Google Keep' }];
  }

  function parseOneNote(filename, text) {
    let html = text;
    if (filename.toLowerCase().endsWith('.mht') || text.includes('MIME-Version:')) {
      const htmlMatch = text.match(/Content-Type:\s*text\/html[\s\S]*?\r?\n\r?\n([\s\S]*?)(?:\r?\n--|$)/i);
      if (htmlMatch) html = htmlMatch[1].replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const titleEl = doc.querySelector('title') || doc.querySelector('h1');
    return [{ title: (titleEl && titleEl.textContent.trim()) || baseTitle(filename), content: stripHtml(doc.body ? doc.body.innerHTML : html), folder: 'OneNote' }];
  }

  function parseAppleNotes(filename, text) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.rtf')) {
      const content = stripRtf(text);
      return [{ title: (content.split('\n')[0] || baseTitle(filename)).slice(0, 80), content, folder: 'Apple Notes' }];
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const h1 = doc.querySelector('h1') || doc.querySelector('title');
      return [{ title: (h1 && h1.textContent.trim()) || baseTitle(filename), content: stripHtml(doc.body ? doc.body.innerHTML : text), folder: 'Apple Notes' }];
    }
    return [{ title: baseTitle(filename), content: text.trim(), folder: 'Apple Notes' }];
  }

  function parseNotion(filename, text) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.csv')) {
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length <= 1) return [];
      const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
      return lines.slice(1).map((line, idx) => {
        const cols = line.match(/("([^"]|"")*"|[^,]+)/g) || [];
        const clean = cols.map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"').trim());
        return { title: clean[0] || `${cleanNotionTitle(filename)} #${idx + 1}`, content: headers.map((h, i) => `${h}: ${clean[i] || ''}`).join('\n'), folder: 'Notion' };
      });
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const h1 = doc.querySelector('h1.page-title') || doc.querySelector('title');
      return [{ title: (h1 && h1.textContent.trim()) || cleanNotionTitle(filename), content: stripHtml(doc.body ? doc.body.innerHTML : text), folder: 'Notion' }];
    }
    return [{ title: cleanNotionTitle(filename), content: text.replace(/^#\s+.+\r?\n/, '').trim(), folder: 'Notion' }];
  }

  function parseObsidian(filename, text) {
    let body = text;
    if (body.startsWith('---')) {
      const endIdx = body.indexOf('\n---', 3);
      if (endIdx !== -1) body = body.slice(endIdx + 4).trimStart();
    }
    return [{ title: baseTitle(filename), content: body.trim(), folder: 'Obsidian' }];
  }

  function parseJoplinMd(filename, text) {
    const lines = text.split(/\r?\n/);
    const title = (lines[0] && lines[0].trim()) || baseTitle(filename);
    const metaStart = lines.findIndex((l) => /^id:\s*[0-9a-f]{32}$/i.test(l.trim()));
    const bodyLines = metaStart > 0 ? lines.slice(1, metaStart) : lines.slice(1);
    return { title, content: bodyLines.join('\n').trim(), folder: 'Joplin' };
  }

  function parseJoplinJexBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder('utf-8');
    const results = [];
    let offset = 0;
    while (offset + 512 <= bytes.length) {
      let allZero = true;
      for (let i = 0; i < 512; i++) { if (bytes[offset + i] !== 0) { allZero = false; break; } }
      if (allZero) break;
      const name = decoder.decode(bytes.subarray(offset, offset + 100)).replace(/\0.*$/, '').trim();
      const sizeStr = decoder.decode(bytes.subarray(offset + 124, offset + 136)).replace(/\0.*$/, '').trim();
      const size = parseInt(sizeStr, 8) || 0;
      const contentStart = offset + 512;
      const contentEnd = contentStart + size;
      if (name.endsWith('.md') && size > 0 && contentEnd <= bytes.length) {
        const text = decoder.decode(bytes.subarray(contentStart, contentEnd));
        if (!/type_:\s*(?!1\b)\d+/.test(text)) results.push(parseJoplinMd(name, text));
      }
      offset = contentStart + Math.ceil(size / 512) * 512;
    }
    return results;
  }

  function parseEvernoteEnex(filename, text) {
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    const noteNodes = Array.from(xml.querySelectorAll('note'));
    if (!noteNodes.length) return [{ title: baseTitle(filename), content: stripHtml(text), folder: 'Evernote' }];
    return noteNodes.map((node) => ({
      title: (node.querySelector('title') && node.querySelector('title').textContent.trim()) || 'Untitled',
      content: stripHtml((node.querySelector('content') && node.querySelector('content').textContent) || ''),
      folder: 'Evernote'
    }));
  }

  async function parseFiles(files, serviceHint) {
    const imported = [];
    for (const file of Array.from(files || [])) {
      const name = file.name || 'note.txt';
      const lower = name.toLowerCase();
      try {
        if (lower.endsWith('.jex')) { imported.push(...parseJoplinJexBuffer(await file.arrayBuffer())); continue; }
        const text = await file.text();
        if (serviceHint === 'google_keep' || (lower.endsWith('.json') && text.includes('textContent'))) imported.push(...parseGoogleKeep(name, text));
        else if (serviceHint === 'evernote' || lower.endsWith('.enex')) imported.push(...parseEvernoteEnex(name, text));
        else if (serviceHint === 'onenote' || lower.endsWith('.mht')) imported.push(...parseOneNote(name, text));
        else if (serviceHint === 'notion' || lower.endsWith('.csv') || /\s+[0-9a-fA-F]{32}\.[^.]+$/.test(name)) imported.push(...parseNotion(name, text));
        else if (serviceHint === 'obsidian') imported.push(...parseObsidian(name, text));
        else if (serviceHint === 'joplin') imported.push(parseJoplinMd(name, text));
        else if (serviceHint === 'apple_notes' || lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')) imported.push(...parseAppleNotes(name, text));
        else imported.push(...parseObsidian(name, text));
      } catch (err) { console.warn('Import parse error for ' + name + ':', err); }
    }
    return imported;
  }

  global.BN_PARSERS = {
    parseGoogleKeep, parseOneNote, parseAppleNotes, parseNotion,
    parseObsidian, parseJoplinMd, parseJoplinJexBuffer, parseEvernoteEnex, parseFiles
  };
})(window);
