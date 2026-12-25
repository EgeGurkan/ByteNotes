/* ==========================================================================
   Byte Notes — Real Client-Side Importers for 7 Note Services
   Google Keep, OneNote, Apple Notes, Notion, Obsidian, Joplin (.jex TAR), Evernote (.enex)
   ========================================================================== */
(function (global) {
  'use strict';

  function stripHtml(html) {
    if (!html) return '';
    const withNewlines = html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ');
    const doc = new DOMParser().parseFromString(withNewlines, 'text/html');
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  function stripRtf(rtf) {
    if (!rtf) return '';
    // Strip RTF header/destination groups ({\*\...}, {\fonttbl...}, {\colortbl...}, {\stylesheet...}, {\info...})
    const skipRx = /^\\(?:\*|fonttbl|colortbl|stylesheet|info|pict|object|header|footer|listtable|listoverridetable)\b/;
    let cleaned = '', i = 0;
    while (i < rtf.length) {
      if (rtf[i] === '{' && skipRx.test(rtf.slice(i + 1, i + 32))) {
        let depth = 1; i++;
        while (i < rtf.length && depth > 0) {
          if (rtf[i] === '\\' && i + 1 < rtf.length) { i += 2; continue; }
          if (rtf[i] === '{') depth++;
          else if (rtf[i] === '}') depth--;
          i++;
        }
        continue;
      }
      cleaned += rtf[i++];
    }
    return cleaned
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\line\b/g, '\n')
      .replace(/\\tab\b/g, '\t')
      .replace(/\\u(-?\d+)\??/g, (_, n) => { const c = parseInt(n, 10); return String.fromCharCode(c < 0 ? c + 65536 : c); })
      .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\[a-z]+-?\d* ?/g, '')
      .replace(/[{}]/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function cleanNotionTitle(filename) {
    const base = filename.replace(/\.[^.]+$/, '');
    // Strip Notion's trailing 32-char hex ID
    return base.replace(/\s+[0-9a-fA-F]{32}$/, '').trim() || 'Untitled';
  }

  function baseTitle(filename) {
    return filename.replace(/\.[^.]+$/, '').trim() || 'Untitled';
  }

  // 1. Google Keep (.json / .html Takeout)
  function parseGoogleKeep(filename, text) {
    if (filename.toLowerCase().endsWith('.json')) {
      const data = JSON.parse(text);
      let body = data.textContent || '';
      if (Array.isArray(data.listContent) && data.listContent.length) {
        const items = data.listContent.map((i) => `${i.isChecked ? '- [x]' : '- [ ]'} ${i.text || ''}`);
        body = (body ? body + '\n' : '') + items.join('\n');
      }
      const created = data.createdTimestampUsec ? new Date(data.createdTimestampUsec / 1000).toISOString() : undefined;
      const updated = data.userEditedTimestampUsec ? new Date(data.userEditedTimestampUsec / 1000).toISOString() : undefined;
      return [{
        title: data.title || baseTitle(filename),
        content: body.trim(),
        folder: 'Google Keep',
        createdAt: created,
        updatedAt: updated
      }];
    }
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const titleEl = doc.querySelector('.title') || doc.querySelector('title');
    const contentEl = doc.querySelector('.content') || doc.body;
    return [{
      title: (titleEl && titleEl.textContent.trim()) || baseTitle(filename),
      content: stripHtml(contentEl ? contentEl.innerHTML : text),
      folder: 'Google Keep'
    }];
  }

  // 2. OneNote (.html / .mht)
  function parseOneNote(filename, text) {
    let html = text;
    if (filename.toLowerCase().endsWith('.mht') || text.includes('MIME-Version:')) {
      // Extract HTML part from MHT using MIME boundary and decode quoted-printable as UTF-8
      const bMatch = text.match(/boundary=["']?([^"'\s;]+)["']?/i);
      const endRe = bMatch ? `(?:\\r?\\n--${bMatch[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|$)` : '(?:\\r?\\n--|$)';
      const htmlMatch = text.match(new RegExp('Content-Type:\\s*text\\/html[\\s\\S]*?\\r?\\n\\r?\\n([\\s\\S]*?)' + endRe, 'i'));
      if (htmlMatch) {
        const unfolded = htmlMatch[1].replace(/=\r?\n/g, '');
        const bytes = [];
        for (let i = 0; i < unfolded.length; i++) {
          if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
            bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
            i += 2;
          } else {
            bytes.push(unfolded.charCodeAt(i) & 0xff);
          }
        }
        try {
          html = new TextDecoder('utf-8').decode(new Uint8Array(bytes));
        } catch (_) {
          html = bytes.map((b) => String.fromCharCode(b)).join('');
        }
      }
    }
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const titleEl = doc.querySelector('title') || doc.querySelector('h1');
    return [{
      title: (titleEl && titleEl.textContent.trim()) || baseTitle(filename),
      content: stripHtml(doc.body ? doc.body.innerHTML : html),
      folder: 'OneNote'
    }];
  }

  // 3. Apple Notes (.html / .md / .txt / .rtf)
  function parseAppleNotes(filename, text) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.rtf')) {
      const content = stripRtf(text);
      const firstLine = content.split('\n')[0] || baseTitle(filename);
      return [{ title: firstLine.slice(0, 80), content, folder: 'Apple Notes' }];
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const h1 = doc.querySelector('h1') || doc.querySelector('title');
      return [{
        title: (h1 && h1.textContent.trim()) || baseTitle(filename),
        content: stripHtml(doc.body ? doc.body.innerHTML : text),
        folder: 'Apple Notes'
      }];
    }
    return [{
      title: baseTitle(filename),
      content: text.trim(),
      folder: 'Apple Notes'
    }];
  }

  function parseCsvRows(src) {
    const rows = [];
    let row = [], cell = '', inQ = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQ) {
        if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cell += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        row.push(cell); cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
      } else {
        cell += ch;
      }
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push(row);
    }
    return rows;
  }

  // 4. Notion (.md / .csv / .html)
  function parseNotion(filename, text) {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.csv')) {
      const rows = parseCsvRows(text);
      if (rows.length <= 1) return [];
      const headers = rows[0].map((h) => h.trim());
      const lowerHeaders = headers.map((h) => h.toLowerCase());
      const isByteNotesCsv = lowerHeaders.includes('title') && lowerHeaders.includes('content') && lowerHeaders.includes('created_at');
      return rows.slice(1).map((cols, idx) => {
        if (isByteNotesCsv) {
          const getCol = (name) => { const ci = lowerHeaders.indexOf(name); return ci >= 0 ? (cols[ci] || '') : ''; };
          const tagsRaw = getCol('tags');
          const tags = tagsRaw ? tagsRaw.split(';').map((t) => t.trim()).filter(Boolean) : [];
          return {
            title: getCol('title') || `${cleanNotionTitle(filename)} #${idx + 1}`,
            content: getCol('content'),
            folder: getCol('group') || 'Personal',
            tags,
            createdAt: getCol('created_at') || undefined,
            updatedAt: getCol('updated_at') || undefined
          };
        }
        const title = (cols[0] || '').trim() || `${cleanNotionTitle(filename)} #${idx + 1}`;
        const body = headers.map((h, i) => `${h}: ${(cols[i] || '').trim()}`).join('\n');
        return { title, content: body, folder: 'Notion' };
      });
    }
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      const doc = new DOMParser().parseFromString(text, 'text/html');
      const h1 = doc.querySelector('h1.page-title') || doc.querySelector('title');
      return [{
        title: (h1 && h1.textContent.trim()) || cleanNotionTitle(filename),
        content: stripHtml(doc.body ? doc.body.innerHTML : text),
        folder: 'Notion'
      }];
    }
    // Markdown
    const cleanedTitle = cleanNotionTitle(filename);
    return [{
      title: cleanedTitle,
      content: text.replace(/^#\s+.+\r?\n/, '').trim(),
      folder: 'Notion'
    }];
  }

  // 5. Obsidian (.md)
  function parseObsidian(filename, text) {
    let body = text;
    // Strip optional YAML frontmatter cleanly
    if (body.startsWith('---')) {
      const endIdx = body.indexOf('\n---', 3);
      if (endIdx !== -1) {
        body = body.slice(endIdx + 4).trimStart();
      }
    }
    return [{
      title: baseTitle(filename),
      content: body.trim(),
      folder: 'Obsidian'
    }];
  }

  // 6. Joplin (.md & .jex POSIX TAR archive)
  function parseJoplinMd(filename, text) {
    const lines = text.split(/\r?\n/);
    const title = (lines[0] && lines[0].trim()) || baseTitle(filename);
    // Strip Joplin metadata footer (id: ..., parent_id: ..., type_: 1)
    const metaStart = lines.findIndex((l) => /^id:\s*[0-9a-f]{32}$/i.test(l.trim()));
    const bodyLines = metaStart > 0 ? lines.slice(1, metaStart) : lines.slice(1);
    return {
      title,
      content: bodyLines.join('\n').trim(),
      folder: 'Joplin'
    };
  }

  function parseJoplinJexBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const decoder = new TextDecoder('utf-8');
    const results = [];
    let offset = 0;

    while (offset + 512 <= bytes.length) {
      // Check for empty 512-byte zero block (end of tar)
      let allZero = true;
      for (let i = 0; i < 512; i++) {
        if (bytes[offset + i] !== 0) { allZero = false; break; }
      }
      if (allZero) break;

      const name = decoder.decode(bytes.subarray(offset, offset + 100)).replace(/\0.*$/, '').trim();
      const sizeStr = decoder.decode(bytes.subarray(offset + 124, offset + 136)).replace(/\0.*$/, '').trim();
      const size = parseInt(sizeStr, 8) || 0;
      const contentStart = offset + 512;
      const contentEnd = contentStart + size;

      if (name.endsWith('.md') && size > 0 && contentEnd <= bytes.length) {
        const text = decoder.decode(bytes.subarray(contentStart, contentEnd));
        // Only import type_: 1 (notes), skip folders/tags if metadata present
        if (!/type_:\s*(?!1\b)\d+/.test(text)) {
          results.push(parseJoplinMd(name, text));
        }
      }
      offset = contentStart + Math.ceil(size / 512) * 512;
    }
    return results;
  }

  // 7. Evernote (.enex XML)
  function parseEvernoteEnex(filename, text) {
    const parser = new DOMParser();
    const xml = parser.parseFromString(text, 'application/xml');
    const noteNodes = Array.from(xml.querySelectorAll('note'));
    if (!noteNodes.length) {
      return [{ title: baseTitle(filename), content: stripHtml(text), folder: 'Evernote' }];
    }
    return noteNodes.map((node) => {
      const title = (node.querySelector('title') && node.querySelector('title').textContent.trim()) || 'Untitled';
      const rawContent = (node.querySelector('content') && node.querySelector('content').textContent) || '';
      return {
        title,
        content: stripHtml(rawContent),
        folder: 'Evernote'
      };
    });
  }

  function parseByteNotesJson(filename, text) {
    let data = null;
    try { data = JSON.parse(text); } catch (_) { return null; }
    if (!data || typeof data !== 'object') return null;
    const isSharedNoteData = (n) => !!(n && ((n.share && n.share.sheetId) || (Array.isArray(n.tags) && n.tags.some((t) => /^shared$/i.test(String(t))))));
    const stripDriveIds = (arr) => (Array.isArray(arr) ? arr.map((x) => {
      if (!x || typeof x !== 'object') return x;
      const c = Object.assign({}, x);
      if (c.dataUrl) c.driveFileId = '';
      return c;
    }) : []);
    const stripVersionDriveIds = (vers) => (Array.isArray(vers) ? vers.map((v) => {
      if (!v || typeof v !== 'object') return v;
      const c = Object.assign({}, v);
      if (Array.isArray(c.media)) c.media = stripDriveIds(c.media);
      if (Array.isArray(c.attachments)) c.attachments = stripDriveIds(c.attachments);
      return c;
    }) : []);
    const toItem = (n, meta) => ({
      _bytenotesBackup: true,
      _backupExportedAt: meta && typeof meta.exportedAt === 'string' ? meta.exportedAt : '',
      _backupGroups: meta && Array.isArray(meta.groups) ? meta.groups : null,
      _calendarContent: meta && typeof meta.calendarContent === 'string' ? meta.calendarContent : '',
      _calendarReminders: meta && Array.isArray(meta.calendarReminders) ? meta.calendarReminders : null,
      _backupCompareJobs: meta && Array.isArray(meta.compareJobs) ? meta.compareJobs : null,
      _backupSettings: meta && meta.settings && typeof meta.settings === 'object' ? meta.settings : null,
      _backupSharedNotes: meta && Array.isArray(meta.sharedNotes) ? meta.sharedNotes : null,
      origId: typeof n.id === 'string' ? n.id : '',
      title: String(n.title || ''),
      content: String(n.content || ''),
      folder: String(n.folder || 'Personal'),
      groupId: typeof n.groupId === 'string' ? n.groupId : '',
      order: typeof n.order === 'number' && isFinite(n.order) ? n.order : undefined,
      orderAt: typeof n.orderAt === 'string' ? n.orderAt : '',
      tags: Array.isArray(n.tags) ? n.tags.filter((x) => typeof x === 'string' && x.trim()) : [],
      reminders: Array.isArray(n.reminders) ? JSON.parse(JSON.stringify(n.reminders)) : [],
      grid: n.grid ? JSON.parse(JSON.stringify(n.grid)) : null,
      versions: stripVersionDriveIds(n.versions),
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
      bgStyle: n.bgStyle || null,
      fontFamily: n.fontFamily || null,
      fontColor: n.fontColor || null,
      fontSize: n.fontSize != null ? Number(n.fontSize) : null,
      lineRuleStyle: (n.lineRuleStyle === 'none' || n.lineRuleStyle === 'line' || n.lineRuleStyle === 'dots') ? n.lineRuleStyle : null,
      showLineNumbers: typeof n.showLineNumbers === 'boolean' ? n.showLineNumbers : null,
      wordWrap: typeof n.wordWrap === 'boolean' ? n.wordWrap : null,
      cmdOpacity: n.cmdOpacity != null ? Number(n.cmdOpacity) : null,
      typewriter: typeof n.typewriter === 'boolean' ? n.typewriter : null,
      typeSound: typeof n.typeSound === 'string' ? n.typeSound : null,
      lampColor: typeof n.lampColor === 'string' ? n.lampColor : null,
      pinned: !!n.pinned,
      archived: !!n.archived,
      protectDelete: !!n.protectDelete,
      protectEdit: !!n.protectEdit,
      encoding: typeof n.encoding === 'string' ? n.encoding : '',
      icon: typeof n.icon === 'string' ? n.icon : '',
      color: typeof n.color === 'string' ? n.color : '',
      media: stripDriveIds(n.media),
      attachments: stripDriveIds(n.attachments),
      richHtml: typeof n.richHtml === 'string' ? n.richHtml : null,
      richFor: typeof n.richFor === 'string' ? n.richFor : '',
      customBgDataUrl: typeof n.customBgDataUrl === 'string' ? n.customBgDataUrl : null,
      customBgDriveId: (typeof n.customBgDriveId === 'string' && !n.customBgDataUrl) ? n.customBgDriveId : '',
      customBgMime: typeof n.customBgMime === 'string' ? n.customBgMime : '',
      customBgOpacity: n.customBgOpacity != null ? Number(n.customBgOpacity) : null,
      customBgSheetKey: typeof n.customBgSheetKey === 'string' ? n.customBgSheetKey : '',
      isLocalOnly: !!n.isLocalOnly,
      compareMirror: !!n.compareMirror,
      fileExt: typeof n.fileExt === 'string' ? n.fileExt : '',
      sourceProvider: typeof n.sourceProvider === 'string' ? n.sourceProvider : '',
      sourceExternalId: typeof n.sourceExternalId === 'string' ? n.sourceExternalId : '',
      sourcePath: typeof n.sourcePath === 'string' ? n.sourcePath : ''
    });
    if (Array.isArray(data.notes)) {
      const groups = Array.isArray(data.groups) ? data.groups : null;
      const embeddedCal = data.notes.find((n) => n && n.id === 'bn_calendar');
      const calendarContent = typeof data.calendarContent === 'string' && data.calendarContent.trim()
        ? data.calendarContent
        : (embeddedCal && typeof embeddedCal.content === 'string' ? embeddedCal.content : '');
      const calendarReminders = Array.isArray(data.calendarReminders) ? data.calendarReminders : null;
      const compareJobs = Array.isArray(data.compareJobs) ? data.compareJobs : null;
      const settings = (data.settings && typeof data.settings === 'object') ? data.settings : null;
      const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt : '';
      const sharedNotes = Array.isArray(data.sharedNotes) ? data.sharedNotes : null;
      const meta = { exportedAt, groups, calendarContent, calendarReminders, compareJobs, settings, sharedNotes };
      const items = data.notes
        .filter((n) => n && typeof n === 'object' && !n.deleted && !n.isCompare && n.id !== 'bn_calendar' && !isSharedNoteData(n))
        .map((n, idx) => toItem(n, idx === 0 ? meta : null));
      if (!items.length && ((groups && groups.length) || calendarContent || (calendarReminders && calendarReminders.length) || (compareJobs && compareJobs.length) || settings || (sharedNotes && sharedNotes.length))) {
        items.push({
          _bytenotesBackup: true,
          _calendarOnly: true,
          _backupExportedAt: exportedAt,
          _backupGroups: groups,
          _calendarContent: calendarContent,
          _calendarReminders: calendarReminders,
          _backupCompareJobs: compareJobs,
          _backupSettings: settings,
          _backupSharedNotes: sharedNotes
        });
      }
      return items;
    }
    if (!('textContent' in data) && !('listContent' in data) && typeof data.content === 'string' && (typeof data.title === 'string' || typeof data.id === 'string')) {
      if (isSharedNoteData(data)) return [];
      return [toItem(data, null)];
    }
    return null;
  }

  async function parseFiles(files, serviceHint) {
    const imported = [];
    const pushTagged = (items, fallbackTag) => {
      for (const it of items || []) {
        if (!it) continue;
        const tag = it.tag || it.folder || fallbackTag || 'Imported';
        it.tag = tag;
        if (!Array.isArray(it.tags) || !it.tags.length) it.tags = [tag];
        imported.push(it);
      }
    };
    for (const file of Array.from(files || [])) {
      const name = file.name || 'note.txt';
      const lower = name.toLowerCase();
      try {
        if (lower.endsWith('.jex')) {
          const buf = await file.arrayBuffer();
          pushTagged(parseJoplinJexBuffer(buf), 'Joplin');
          continue;
        }
        const text = await file.text();
        const bnItems = (!serviceHint && lower.endsWith('.json')) ? parseByteNotesJson(name, text) : null;
        if (Array.isArray(bnItems)) {
          for (const it of bnItems) imported.push(it);
        } else if (serviceHint === 'google_keep' || (lower.endsWith('.json') && (text.includes('textContent') || text.includes('listContent')))) {
          pushTagged(parseGoogleKeep(name, text), 'Google Keep');
        } else if (serviceHint === 'evernote' || lower.endsWith('.enex')) {
          pushTagged(parseEvernoteEnex(name, text), 'Evernote');
        } else if (serviceHint === 'onenote' || lower.endsWith('.mht')) {
          pushTagged(parseOneNote(name, text), 'OneNote');
        } else if (serviceHint === 'notion' || lower.endsWith('.csv') || /\s+[0-9a-fA-F]{32}\.[^.]+$/.test(name)) {
          pushTagged(parseNotion(name, text), 'Notion');
        } else if (serviceHint === 'joplin' || (lower.endsWith('.md') && /^id:\s*[0-9a-f]{32}$/im.test(text))) {
          pushTagged([parseJoplinMd(name, text)], 'Joplin');
        } else if (serviceHint === 'obsidian' || lower.endsWith('.md')) {
          pushTagged(parseObsidian(name, text), 'Obsidian');
        } else if (serviceHint === 'apple_notes' || lower.endsWith('.rtf')) {
          pushTagged(parseAppleNotes(name, text), 'Apple Notes');
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          if (/onenote|urn:schemas-microsoft-com:office:office/i.test(text)) {
            pushTagged(parseOneNote(name, text), 'OneNote');
          } else if (/keep\.google\.com|class=["'][^"']*\bnote\b[^"']*["'][\s\S]*?class=["'][^"']*\bcontent\b/i.test(text)) {
            pushTagged(parseGoogleKeep(name, text), 'Google Keep');
          } else if (/class=["'][^"']*\bpage-title\b/i.test(text)) {
            pushTagged(parseNotion(name, text), 'Notion');
          } else {
            pushTagged(parseAppleNotes(name, text), 'Apple Notes');
          }
        } else if (lower.endsWith('.json')) {
          pushTagged([{ title: baseTitle(name), content: text.trim(), folder: 'JSON', tag: 'JSON' }], 'JSON');
        } else if (lower.endsWith('.txt')) {
          pushTagged([{ title: baseTitle(name), content: text.trim(), folder: 'Text', tag: 'Text' }], 'Text');
        } else {
          const extTag = (lower.match(/\.([a-z0-9]+)$/) ? lower.match(/\.([a-z0-9]+)$/)[1].toUpperCase() : 'Imported');
          pushTagged([{ title: baseTitle(name), content: text.trim(), folder: extTag, tag: extTag }], extTag);
        }
      } catch (err) {
        console.warn('Import parse error for ' + name + ':', err);
      }
    }
    return imported;
  }

  global.BN_PARSERS = {
    parseGoogleKeep,
    parseOneNote,
    parseAppleNotes,
    parseNotion,
    parseObsidian,
    parseJoplinMd,
    parseJoplinJexBuffer,
    parseEvernoteEnex,
    parseFiles
  };
})(window);
