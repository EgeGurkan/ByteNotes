/* ==========================================================================
   Byte Notes v2.1 — Unified Platform Bridge (Windows WebView2 / Android / Web)
   ========================================================================== */
(function (global) {
  'use strict';

  const isDesktop = !!(global.chrome && global.chrome.webview);
  const isAndroid = !!global.ByteNotesAndroid;
  const pending = new Map();
  let reqSeq = 1;
  const eventListeners = new Map();

  function emitHostEvent(type, payload) {
    const list = eventListeners.get(type);
    if (list) list.forEach((fn) => fn(payload));
  }

  function onHostEvent(type, fn) {
    if (!eventListeners.has(type)) eventListeners.set(type, []);
    eventListeners.get(type).push(fn);
  }

  if (isDesktop) {
    global.chrome.webview.addEventListener('message', (ev) => {
      try {
        const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
        if (!msg) return;
        if (msg.id && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          if (msg.ok) resolve(msg.data);
          else reject(new Error(msg.error || 'Host error'));
        } else if (msg.event) {
          emitHostEvent(msg.event, msg.data);
        }
      } catch (e) { console.error('Bridge parse error:', e); }
    });
  }

  global.BN_BRIDGE_DISPATCH = function (event, data) { emitHostEvent(event, data); };

  function invokeDesktop(action, payload) {
    return new Promise((resolve, reject) => {
      if (!isDesktop) { reject(new Error('Desktop bridge unavailable')); return; }
      const id = 'req_' + (reqSeq++);
      const timer = setTimeout(() => {
        if (pending.has(id)) { pending.delete(id); reject(new Error('Host request timeout: ' + action)); }
      }, 45000);
      pending.set(id, {
        resolve: (val) => { clearTimeout(timer); resolve(val); },
        reject: (err) => { clearTimeout(timer); reject(err); }
      });
      global.chrome.webview.postMessage(JSON.stringify({ id, action, payload: payload || {} }));
    });
  }

  async function loadPortableState() {
    if (isDesktop) {
      try {
        const data = await invokeDesktop('loadState', {});
        if (data && data.json) return JSON.parse(data.json);
      } catch (e) { console.warn('Desktop loadState fallback:', e); }
    }
    try {
      const raw = localStorage.getItem('bytenotes_state_v1');
      return raw ? JSON.parse(raw) : null;
    } catch (_) { return null; }
  }

  async function savePortableState(stateObj) {
    const json = JSON.stringify(stateObj);
    try { localStorage.setItem('bytenotes_state_v1', json); } catch (_) {}
    if (isDesktop) {
      try { await invokeDesktop('saveState', { json }); } catch (e) { console.warn('Desktop saveState error:', e); }
    }
  }

  function windowAction(cmd) { if (isDesktop) invokeDesktop('windowAction', { cmd }).catch(() => {}); }

  function setBackdrop(bgStyle, theme) {
    if (isDesktop) {
      document.body.classList.toggle('native-acrylic', bgStyle === 'acrylic');
      invokeDesktop('setBackdrop', { bgStyle, theme }).catch(() => {});
    } else {
      document.body.classList.remove('native-acrylic');
    }
    if (isAndroid && typeof global.ByteNotesAndroid.setStatusBarTheme === 'function') {
      const isDark = theme === 'dark' || theme === 'oled' || bgStyle === 'black' || bgStyle === 'acrylic';
      try { global.ByteNotesAndroid.setStatusBarTheme(isDark); } catch (_) {}
    }
  }

  function setAlwaysOnTop(enabled) { return isDesktop ? invokeDesktop('setAlwaysOnTop', { enabled: !!enabled }) : Promise.resolve({ ok: true }); }
  function setTrayEnabled(enabled) { return isDesktop ? invokeDesktop('setTray', { enabled: !!enabled }) : Promise.resolve({ ok: true }); }
  function updateTrayLocale(labels) { return isDesktop ? invokeDesktop('updateTrayLocale', labels) : Promise.resolve({ ok: true }); }
  function setGlobalHotkey(shortcut) { return isDesktop ? invokeDesktop('setHotkey', { shortcut }) : Promise.resolve({ registered: false, desktopOnly: true }); }

  // Default Editor & Local-File Bridge
  function getDefaultEditorStatus() { return isDesktop ? invokeDesktop('getDefaultEditorStatus', {}) : Promise.resolve({ registered: [], desktopOnly: true }); }
  function registerDefaultEditor(extensions) { return isDesktop ? invokeDesktop('registerDefaultEditor', { extensions }) : Promise.resolve({ ok: false }); }
  function unregisterDefaultEditor(extensions) { return isDesktop ? invokeDesktop('unregisterDefaultEditor', { extensions }) : Promise.resolve({ ok: false }); }
  function openDefaultAppsSettings() { return isDesktop ? invokeDesktop('openDefaultAppsSettings', {}) : Promise.resolve({ ok: false }); }
  function fileExistsAndRead(path) { return isDesktop ? invokeDesktop('fileExistsAndRead', { path }) : Promise.resolve({ exists: false }); }
  function saveLocalFile(path, content) { return isDesktop ? invokeDesktop('saveLocalFile', { path, content }) : Promise.resolve({ ok: false }); }
  function runLocalScript(path, mode) { return isDesktop ? invokeDesktop('runLocalScript', { path, mode }) : Promise.resolve({ ok: false }); }
  function saveFileDialog(filename, content) { return isDesktop ? invokeDesktop('saveFileDialog', { filename, content }) : Promise.resolve({ saved: false }); }
  function scanFolderWithSha256(path) { return isDesktop ? invokeDesktop('scanFolderWithSha256', { path }) : Promise.resolve({ files: [] }); }
  function copyFileBridge(srcPath, destPath) { return isDesktop ? invokeDesktop('copyFileBridge', { srcPath, destPath }) : Promise.resolve({ ok: false }); }
  function readTextFileBridge(path) { return isDesktop ? invokeDesktop('readTextFileBridge', { path }) : Promise.resolve({ content: '' }); }
  function notifyWebReady() { if (isDesktop) invokeDesktop('webReady', {}).catch(() => {}); }

  function shareNoteAndroid(title, content) {
    if (isAndroid && typeof global.ByteNotesAndroid.shareNote === 'function') {
      global.ByteNotesAndroid.shareNote(String(title || 'Byte Notes'), String(content || ''));
      return true;
    }
    return false;
  }

  async function pickFolder() {
    if (isDesktop) return invokeDesktop('pickFolder', {});
    if (typeof global.showDirectoryPicker === 'function') {
      const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
      return { path: handle.name, handle };
    }
    throw new Error('Folder picker requires Windows Desktop app or a Chromium browser with File System Access API.');
  }

  async function readFolderFiles(folderPath, extensions) {
    if (isDesktop) return invokeDesktop('readFolderFiles', { path: folderPath, extensions: extensions || ['.md', '.txt', '.html', '.json', '.enex'] });
    throw new Error('Direct folder path read requires Windows Desktop app.');
  }

  async function writeTextFile(filePath, content) {
    if (isDesktop) return invokeDesktop('writeTextFile', { path: filePath, content });
    throw new Error('Direct file write requires Windows Desktop app.');
  }

  async function httpFetch(url, options) {
    const opts = options || {};
    if (isDesktop) {
      return invokeDesktop('httpFetch', {
        url,
        method: opts.method || 'GET',
        headers: opts.headers || {},
        body: opts.body || null,
        bodyBase64: opts.bodyBase64 || null,
        responseType: opts.responseType || 'text'
      });
    }
    let fetchBody = opts.body || undefined;
    if (opts.bodyBase64) {
      const bin = atob(opts.bodyBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      fetchBody = arr;
    }
    const resp = await fetch(url, { method: opts.method || 'GET', headers: opts.headers || {}, body: fetchBody });
    if (opts.responseType === 'base64') {
      const buf = new Uint8Array(await resp.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      return { status: resp.status, ok: resp.ok, body: btoa(bin) };
    }
    return { status: resp.status, ok: resp.ok, body: await resp.text() };
  }

  async function startGoogleOAuthDesktop(clientId, scopes, clientSecret) {
    if (!isDesktop) throw new Error('Desktop OAuth requires Windows Desktop app.');
    return invokeDesktop('startGoogleOAuth', { clientId, scopes, clientSecret: clientSecret || '' });
  }

  global.BN_BRIDGE = {
    isDesktop, isAndroid, onHostEvent, loadPortableState, savePortableState,
    windowAction, setBackdrop, setAlwaysOnTop, setTrayEnabled, updateTrayLocale,
    setGlobalHotkey, getDefaultEditorStatus, registerDefaultEditor, unregisterDefaultEditor,
    openDefaultAppsSettings, fileExistsAndRead, saveLocalFile, runLocalScript, saveFileDialog,
    scanFolderWithSha256, copyFileBridge, readTextFileBridge,
    notifyWebReady, shareNoteAndroid, pickFolder, readFolderFiles, writeTextFile, httpFetch,
    startGoogleOAuthDesktop
  };
})(window);