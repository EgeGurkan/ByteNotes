/* ==========================================================================
   Byte Notes — Plugins & 7 External Service Bidirectional Sync Adapters
   Google Keep, OneNote, Apple Notes, Notion, Obsidian, Joplin, Evernote
   ========================================================================== */
(function (global) {
  'use strict';

  const PROVIDERS = [
    {
      id: 'obsidian',
      name: 'Obsidian',
      badge: 'OBS',
      fields: ['folderPath'],
      accept: '.md',
      descEn: 'Bidirectional Markdown Vault folder sync.',
      descTr: 'Çift yönlü Markdown Vault klasör eşitleme.'
    },
    {
      id: 'notion',
      name: 'Notion',
      badge: 'NTN',
      fields: ['token'],
      accept: '.md,.csv,.html',
      descEn: 'Notion REST API v1 integration token sync.',
      descTr: 'Notion REST API v1 entegrasyon anahtarı ile eşitleme.'
    },
    {
      id: 'joplin',
      name: 'Joplin',
      badge: 'JOP',
      fields: ['endpoint', 'token'],
      accept: '.md,.jex',
      descEn: 'Joplin Web Clipper / Data API (localhost:41184).',
      descTr: 'Joplin Web Clipper / Data API (localhost:41184).'
    },
    {
      id: 'google_keep',
      name: 'Google Keep',
      nameEn: 'Google Keep (Requires Paid Workspace API)',
      nameTr: 'Google Keep (Ücretli Workspace API Gerektirir)',
      badge: 'KEEP',
      fields: ['token', 'folderPath'],
      accept: '.json,.html',
      descEn: 'Google Keep API v1 or local Takeout folder sync.',
      descTr: 'Google Keep API v1 veya yerel Takeout klasör eşitleme.'
    },
    {
      id: 'onenote',
      name: 'OneNote',
      badge: 'ONE',
      fields: ['token'],
      accept: '.html,.mht',
      descEn: 'Microsoft Graph API OneNote pages sync.',
      descTr: 'Microsoft Graph API OneNote sayfaları eşitleme.'
    },
    {
      id: 'apple_notes',
      name: 'Apple Notes',
      badge: 'APL',
      fields: ['folderPath'],
      accept: '.html,.md,.txt,.rtf',
      descEn: 'Local / iCloud exported folder bridge.',
      descTr: 'Yerel / iCloud dışa aktarılmış klasör köprüsü.'
    },
    {
      id: 'evernote',
      name: 'Evernote',
      badge: 'EVR',
      fields: ['token', 'folderPath'],
      accept: '.enex,.html',
      descEn: 'Evernote ENEX / folder bridge & developer token.',
      descTr: 'Evernote ENEX / klasör köprüsü ve geliştirici anahtarı.'
    }
  ];

  // Runtime directory handles for Web File System Access API
  const webFolderHandles = new Map();

  function getProviderMeta(id) {
    return PROVIDERS.find((p) => p.id === id) || null;
  }

  async function pickProviderFolder(providerId) {
    const res = await global.BN_BRIDGE.pickFolder();
    const state = global.BN_STORAGE.getState();
    if (res.handle) webFolderHandles.set(providerId, res.handle);
    if (res.path) {
      state.plugins[providerId].folderPath = res.path;
      state.plugins[providerId].enabled = true;
      global.BN_STORAGE.persist();
    }
    return res.path;
  }

  async function syncFolderProvider(providerId, folderName, extensions) {
    const state = global.BN_STORAGE.getState();
    const cfg = state.plugins[providerId];
    let count = 0;

    if (global.BN_BRIDGE.isDesktop && cfg.folderPath) {
      const files = await global.BN_BRIDGE.readFolderFiles(cfg.folderPath, extensions);
      for (const f of files || []) {
        const title = f.name.replace(/\.[^.]+$/, '');
        global.BN_STORAGE.upsertExternalNote({
          sourceProvider: providerId,
          sourceExternalId: f.path,
          sourcePath: f.path,
          title,
          content: f.content || '',
          folder: folderName,
          updatedAt: f.updatedAt
        });
        count++;
      }
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return count;
    }

    const handle = webFolderHandles.get(providerId);
    if (handle) {
      for await (const [name, entry] of handle.entries()) {
        if (entry.kind === 'file' && extensions.some((ext) => name.toLowerCase().endsWith(ext))) {
          const file = await entry.getFile();
          const text = await file.text();
          global.BN_STORAGE.upsertExternalNote({
            sourceProvider: providerId,
            sourceExternalId: name,
            sourcePath: name,
            title: name.replace(/\.[^.]+$/, ''),
            content: text,
            folder: folderName
          });
          count++;
        }
      }
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return count;
    }

    throw new Error('Please select a sync folder first.');
  }

  async function syncProvider(providerId) {
    const state = global.BN_STORAGE.getState();
    const cfg = state.plugins[providerId];
    if (!cfg) throw new Error('Unknown provider: ' + providerId);

    if (providerId === 'obsidian') {
      return syncFolderProvider('obsidian', 'Obsidian', ['.md']);
    }

    if (providerId === 'apple_notes') {
      return syncFolderProvider('apple_notes', 'Apple Notes', ['.md', '.txt', '.html']);
    }

    if (providerId === 'evernote') {
      return syncFolderProvider('evernote', 'Evernote', ['.enex', '.md', '.txt', '.html']);
    }

    if (providerId === 'joplin') {
      if (!cfg.token) throw new Error('Enter Joplin Web Clipper API token.');
      const base = (cfg.endpoint || 'http://127.0.0.1:41184').replace(/\/$/, '');
      const res = await global.BN_BRIDGE.httpFetch(
        `${base}/notes?fields=id,title,body,updated_time&token=${encodeURIComponent(cfg.token)}`
      );
      if (!res.ok) throw new Error('Joplin API error (' + res.status + ')');
      const data = JSON.parse(res.body);
      const items = data.items || [];
      items.forEach((n) => {
        global.BN_STORAGE.upsertExternalNote({
          sourceProvider: 'joplin',
          sourceExternalId: n.id,
          title: n.title || 'Untitled',
          content: n.body || '',
          folder: 'Joplin',
          updatedAt: n.updated_time ? new Date(n.updated_time).toISOString() : undefined
        });
      });
      cfg.enabled = true;
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return items.length;
    }

    if (providerId === 'notion') {
      if (!cfg.token) throw new Error('Enter Notion integration token.');
      const res = await global.BN_BRIDGE.httpFetch('https://api.notion.com/v1/search', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + cfg.token,
          'Notion-Version': '2022-06-28',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ filter: { value: 'page', property: 'object' }, page_size: 25 })
      });
      if (!res.ok) throw new Error('Notion API error (' + res.status + ')');
      const data = JSON.parse(res.body);
      const pages = data.results || [];
      for (const page of pages) {
        let title = 'Untitled';
        if (page.properties) {
          for (const prop of Object.values(page.properties)) {
            if (prop && prop.type === 'title' && Array.isArray(prop.title) && prop.title.length) {
              title = prop.title.map((t) => t.plain_text).join('');
              break;
            }
          }
        }
        // Fetch block children text
        let body = '';
        try {
          const bRes = await global.BN_BRIDGE.httpFetch(
            `https://api.notion.com/v1/blocks/${page.id}/children?page_size=50`,
            { headers: { Authorization: 'Bearer ' + cfg.token, 'Notion-Version': '2022-06-28' } }
          );
          if (bRes.ok) {
            const bData = JSON.parse(bRes.body);
            body = (bData.results || [])
              .map((blk) => {
                const rich = blk[blk.type] && blk[blk.type].rich_text;
                return Array.isArray(rich) ? rich.map((r) => r.plain_text).join('') : '';
              })
              .filter(Boolean)
              .join('\n');
          }
        } catch (_) {}
        global.BN_STORAGE.upsertExternalNote({
          sourceProvider: 'notion',
          sourceExternalId: page.id,
          title,
          content: body,
          folder: 'Notion',
          updatedAt: page.last_edited_time
        });
      }
      cfg.enabled = true;
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return pages.length;
    }

    if (providerId === 'onenote') {
      if (!cfg.token) throw new Error('Enter Microsoft Graph access token.');
      const res = await global.BN_BRIDGE.httpFetch(
        'https://graph.microsoft.com/v1.0/me/onenote/pages?$top=25',
        { headers: { Authorization: 'Bearer ' + cfg.token } }
      );
      if (!res.ok) throw new Error('OneNote Graph API error (' + res.status + ')');
      const data = JSON.parse(res.body);
      const pages = data.value || [];
      for (const page of pages) {
        let body = '';
        if (page.contentUrl) {
          try {
            const cRes = await global.BN_BRIDGE.httpFetch(page.contentUrl, {
              headers: { Authorization: 'Bearer ' + cfg.token }
            });
            if (cRes.ok) {
              const doc = new DOMParser().parseFromString(cRes.body, 'text/html');
              body = (doc.body && doc.body.textContent || '').trim();
            }
          } catch (_) {}
        }
        global.BN_STORAGE.upsertExternalNote({
          sourceProvider: 'onenote',
          sourceExternalId: page.id,
          title: page.title || 'Untitled',
          content: body,
          folder: 'OneNote',
          updatedAt: page.lastModifiedDateTime
        });
      }
      cfg.enabled = true;
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return pages.length;
    }

    if (providerId === 'google_keep') {
      if (cfg.folderPath || webFolderHandles.has('google_keep')) {
        return syncFolderProvider('google_keep', 'Google Keep', ['.json', '.html', '.txt']);
      }
      if (!cfg.token) throw new Error('Enter Google Keep API token or pick a local Takeout folder.');
      const res = await global.BN_BRIDGE.httpFetch('https://keep.googleapis.com/v1/notes', {
        headers: { Authorization: 'Bearer ' + cfg.token }
      });
      if (!res.ok) throw new Error('Google Keep API error (' + res.status + ')');
      const data = JSON.parse(res.body);
      const notes = data.notes || [];
      notes.forEach((n) => {
        const text = (n.body && n.body.text && n.body.text.text) || '';
        global.BN_STORAGE.upsertExternalNote({
          sourceProvider: 'google_keep',
          sourceExternalId: n.name,
          title: n.title || 'Untitled',
          content: text,
          folder: 'Google Keep',
          updatedAt: n.updateTime
        });
      });
      cfg.enabled = true;
      cfg.lastSyncAt = new Date().toISOString();
      global.BN_STORAGE.persist();
      return notes.length;
    }

    return 0;
  }

  // Push edited external note body back to its connected external service
  async function pushExternalNote(note) {
    if (!note || !note.sourceProvider) return false;
    const state = global.BN_STORAGE.getState();
    const cfg = state.plugins[note.sourceProvider];
    if (!cfg || !cfg.enabled) return false;

    if (
      (note.sourceProvider === 'obsidian' ||
        note.sourceProvider === 'apple_notes' ||
        note.sourceProvider === 'evernote' ||
        note.sourceProvider === 'google_keep') &&
      note.sourcePath
    ) {
      if (global.BN_BRIDGE.isDesktop) {
        await global.BN_BRIDGE.writeTextFile(note.sourcePath, note.content || '');
        return true;
      }
      const handle = webFolderHandles.get(note.sourceProvider);
      if (handle) {
        const fileHandle = await handle.getFileHandle(note.sourcePath, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(note.content || '');
        await writable.close();
        return true;
      }
    }

    if (note.sourceProvider === 'joplin' && cfg.token && note.sourceExternalId) {
      const base = (cfg.endpoint || 'http://127.0.0.1:41184').replace(/\/$/, '');
      const res = await global.BN_BRIDGE.httpFetch(
        `${base}/notes/${encodeURIComponent(note.sourceExternalId)}?token=${encodeURIComponent(cfg.token)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: note.title, body: note.content })
        }
      );
      if (!res.ok) throw new Error('Joplin save error (' + res.status + ')');
      return true;
    }

    if (note.sourceProvider === 'notion' && cfg.token && note.sourceExternalId) {
      const res = await global.BN_BRIDGE.httpFetch(
        `https://api.notion.com/v1/blocks/${encodeURIComponent(note.sourceExternalId)}/children`,
        {
          method: 'PATCH',
          headers: {
            Authorization: 'Bearer ' + cfg.token,
            'Notion-Version': '2022-06-28',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            children: [
              {
                object: 'block',
                type: 'paragraph',
                paragraph: { rich_text: [{ type: 'text', text: { content: (note.content || '').slice(0, 1900) } }] }
              }
            ]
          })
        }
      );
      if (!res.ok) throw new Error('Notion update error (' + res.status + ')');
      return true;
    }

    if (note.sourceProvider === 'onenote' && cfg.token && note.sourceExternalId) {
      const safeHtml = String(note.content || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br/>');
      const res = await global.BN_BRIDGE.httpFetch(
        `https://graph.microsoft.com/v1.0/me/onenote/pages/${encodeURIComponent(note.sourceExternalId)}/content`,
        {
          method: 'PATCH',
          headers: {
            Authorization: 'Bearer ' + cfg.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify([
            {
              target: 'body',
              action: 'replace',
              content: `<p>${safeHtml}</p>`
            }
          ])
        }
      );
      if (!res.ok) throw new Error('OneNote update error (' + res.status + ')');
      return true;
    }

    return false;
  }

  global.BN_PLUGINS = {
    PROVIDERS,
    getProviderMeta,
    pickProviderFolder,
    syncProvider,
    pushExternalNote
  };
})(window);
