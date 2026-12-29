/* ==========================================================================
   Byte Notes — Hybrid Editor Engine & Free-Positioned Photo Layer
   Smooth Enter-key spring glide, luminous caret, pixel-exact search highlight
   mirror, slash commands, and free-positioned draggable/resizable photos.
   ========================================================================== */
(function (global) {
  'use strict';

  const trText = (tr, en) => ((global.BN_I18N && global.BN_I18N.getLanguage && global.BN_I18N.getLanguage() === 'tr') ? tr : en);
  const SLASH_COMMANDS = [
    { id: 'emoji', trigger: '/emoji', aliases: ['/ifade'], labelKey: 'slashEmoji', action: 'emoji' },
    { id: 'remind', trigger: '/remind', aliases: ['/hatirlat', '/hatırlat', '/hatırlatıcı', '/hatirlatici'], labelKey: 'slashRemind', action: 'remind' },
    // /scheduledtasks: a task that runs at a time in the Windows app; it can be written on every device
    { id: 'schedule', trigger: '/scheduledtasks', aliases: ['/scheduledtask', '/zamanlanmisgorev', '/zamanlanmışgörev', '/zamanla'], labelKey: 'slashSchedule', action: 'schedule' },
    { id: 'grid', trigger: '/grid', aliases: ['/table', '/tablo', '/excel'], labelKey: 'slashGrid', insert: '/grid\n\n', cursorOffset: 0, block: true },
    // /code, /quote and /spoiler are cards (like /todo): the text is kept as one JSON string on the line
    { id: 'code', trigger: '/code', aliases: ['/kod'], labelKey: 'slashCode', insert: () => '/code ' + JSON.stringify(trText('// kod', '// code')) + '\n\n', cursorOffset: 0, block: true },
    { id: 'todo', trigger: '/todo', aliases: ['/yapilacak', '/yapılacak', '/gorev', '/görev', '/liste'], labelKey: 'slashTodo', insert: () => {
      const tr = global.BN_I18N && global.BN_I18N.getLanguage && global.BN_I18N.getLanguage() === 'tr';
      const a = tr ? 'Görev 1' : 'Task 1';
      return `/todo ([ ] "${a}")\n\n`;
    }, cursorOffset: 0, block: true },
    { id: 'h1', trigger: '/h1', aliases: ['/baslik1', '/başlık1'], labelKey: 'slashH1', insert: '# ', cursorOffset: 0 },
    { id: 'h2', trigger: '/h2', aliases: ['/baslik2', '/başlık2'], labelKey: 'slashH2', insert: '## ', cursorOffset: 0 },
    { id: 'quote', trigger: '/quote', aliases: ['/alinti', '/alıntı'], labelKey: 'slashQuote', insert: () => '/quote ' + JSON.stringify(trText('Alıntı', 'Quote')) + '\n\n', cursorOffset: 0, block: true },
    { id: 'spoiler', trigger: '/spoiler', aliases: ['/gizli', '/spoyler'], labelKey: 'slashSpoiler', insert: () => '/spoiler ' + JSON.stringify(trText('Gizli metin', 'Hidden text')) + '\n\n', cursorOffset: 0, block: true },
    // /poll (/anket): a vote card; question, options, settings and votes are one JSON object on the line
    { id: 'poll', trigger: '/poll', aliases: ['/anket', '/oylama'], labelKey: 'slashPoll', insert: () => '/poll ' + JSON.stringify({
      q: trText('Ne düşünüyorsun?', 'What do you think?'), o: [trText('Seçenek 1', 'Option 1'), trText('Seçenek 2', 'Option 2')],
      m: 0, c: 1, p: 0, x: 0, e: '', by: (global.BN_POLL_ME ? global.BN_POLL_ME() : ''), v: {}
    }) + '\n\n', cursorOffset: 0, block: true },
    { id: 'hr', trigger: '/hr', aliases: ['/cizgi', '/çizgi', '/ayirici', '/ayırıcı'], labelKey: 'slashHr', insert: '\n---\n', cursorOffset: 0 },
    // Local date / time of this device (toISOString was UTC: around midnight it wrote yesterday's date)
    { id: 'date', trigger: '/date', aliases: ['/tarih'], labelKey: 'slashDate', insert: () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }, cursorOffset: 0 },
    { id: 'time', trigger: '/time', aliases: ['/saat'], labelKey: 'slashTime', insert: () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }, cursorOffset: 0 },
    // Command lines: the prefix stays in the note; a ▶ button next to the line runs it (desktop app)
    { id: 'cmd', trigger: '/cmd', labelKey: 'slashCmd', insert: '/cmd ', cursorOffset: 0 },
    { id: 'ps1', trigger: '/ps1', aliases: ['/powershell'], labelKey: 'slashPs1', insert: '/ps1 ', cursorOffset: 0 },
    { id: 'bat', trigger: '/bat', labelKey: 'slashBat', insert: '/bat ', cursorOffset: 0 },
    { id: 'run', trigger: '/run', aliases: ['/calistir', '/çalıştır'], labelKey: 'slashRun', insert: '/run ', cursorOffset: 0 },
    { id: 'reg', trigger: '/reg', aliases: ['/registry'], labelKey: 'slashReg', insert: '/reg ', cursorOffset: 0 },
    { id: 'timeline', trigger: '/timeline', aliases: ['/zamançizelgesi', '/zamancizelgesi'], labelKey: 'slashTimeline', insert: () => {
      const fmt = (d) => String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + d.getFullYear();
      const now = new Date();
      const end = new Date(now.getFullYear(), now.getMonth() + 1, now.getDate());
      const lbl = (global.BN_I18N && global.BN_I18N.getLanguage && global.BN_I18N.getLanguage() === 'tr') ? 'İş' : 'Task';
      return `/timeline ("${lbl}" "${fmt(now)}" "${fmt(end)}")\n\n`;
    }, cursorOffset: 0, block: true },
    // Live chips: "/calc 12*(3+4)" shows "= 42"; "/weather Place @lat,lon" shows the current weather
    { id: 'calc', trigger: '/calc', aliases: ['/hesap'], labelKey: 'slashCalc', insert: '/calc ', cursorOffset: 0 },
    { id: 'weather', trigger: '/weather', aliases: ['/hava'], labelKey: 'slashWeather', action: 'weather' },
    // "/search question" + Enter (or the 🔎 chip): an AI summary of a Google search is written under the line
    { id: 'search', trigger: '/search', aliases: ['/ara'], labelKey: 'slashSearch', insert: '/search ', cursorOffset: 0 },
    { id: 'voicenote', trigger: '/voicenote', aliases: ['/seslinot', '/ses', '/seskaydi', '/seskaydı'], labelKey: 'slashVoiceNote', action: 'voicenote' },
    { id: 'draw', trigger: '/draw', aliases: ['/ciz', '/çiz', '/cizim', '/çizim'], labelKey: 'slashDraw', action: 'draw' }
  ];
  const CMD_LINE_RE = /^[ \t\u00A0]*\/(cmd|bat|ps1|run|reg|registry)(?:[ \t\u00A0]+(.*))?$/i;
  const CALC_LINE_RE = /^[ \t\u00A0]*\/(?:calc|hesap)[ \t\u00A0]+(.+?)[ \t\u00A0]*$/i;
  const SEARCH_LINE_RE = /^[ \t\u00A0]*\/(?:search|ara)[ \t\u00A0]+(.+?)[ \t\u00A0]*$/i;
  const WEATHER_LINE_RE = /^[ \t\u00A0]*\/weather[ \t\u00A0]+(.+?)[ \t\u00A0]+@(-?\d{1,3}(?:\.\d+)?),[ \t\u00A0]*(-?\d{1,3}(?:\.\d+)?)[ \t\u00A0]*$/i;
  const TIMELINE_LINE_RE = /^[ \t\u00A0]*\/(?:timeline|zamançizelgesi|zamancizelgesi)[ \t\u00A0]+(.+)$/i;
  const TIMELINE_ITEM_RE = /\(\s*["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s+["“”']([^"“”']+)["“”']\s*\)/;
  const TODO_LINE_RE = /^[ \t\u00A0]*\/(?:todo|yapilacak|yapılacak|liste)[ \t\u00A0]+(.+)$/i;
  const TODO_ITEM_RE = /\[( |x|X)\]\s*["“”']([^"“”']+)["“”']/;
  const GRID_LINE_RE = /^[ \t]*\/(?:grid|table|tablo|excel)[ \t]*$/i;
  // Optional settings stand before the text: /code {"t":"Title","b":1,"sh":"ps1","m":"file"} "text"
  // t title, b i u s its style, c colour, z size; code: sh shell (cmd | ps1 | sh), m how ▶ runs it (file | lines)
  const BLOCK_LINE_RE = /^[ \t]*\/(code|quote|spoiler)[ \t]+(?:(\{[^{}]*\})[ \t]+)?(".*")[ \t]*$/i;
  function cleanBlockMeta(kind, o) {
    const m = {};
    if (!o || typeof o !== 'object' || kind === 'quote') return m;
    const title = typeof o.t === 'string' ? o.t.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, 200) : '';
    if (title) {
      m.t = title;
      ['b', 'i', 'u', 's'].forEach((k) => { if (o[k]) m[k] = 1; });
      if (/^#[0-9a-f]{6}$/i.test(o.c || '')) m.c = o.c.toLowerCase();
      if (['s', 'l', 'xl'].includes(o.z)) m.z = o.z;
    }
    if (kind === 'code' && ['cmd', 'ps1', 'sh'].includes(o.sh)) { m.sh = o.sh; m.m = o.m === 'lines' ? 'lines' : 'file'; }
    return m;
  }
  function parseBlockLine(line) {
    const m = BLOCK_LINE_RE.exec(String(line || ''));
    if (!m) return null;
    try {
      const kind = m[1].toLowerCase(), text = JSON.parse(m[3]);
      return typeof text === 'string' ? { kind, text, meta: cleanBlockMeta(kind, m[2] ? JSON.parse(m[2]) : null) } : null;
    } catch (_) { return null; }
  }
  function formatBlockLine(kind, text, meta) {
    const m = cleanBlockMeta(kind, meta);
    const head = Object.keys(m).length ? '{' + JSON.stringify(m).slice(1, -1).replace(/[{}]/g, (c) => (c === '{' ? '\\u007b' : '\\u007d')) + '} ' : '';
    return '/' + kind + ' ' + head + JSON.stringify(String(text || ''));
  }
  // A contact line ("👤 Name · +90 555 …") and a location line ("📍 Place: 41.0, 28.9") added from the attachment menu:
  // the number / place is clickable (call, message, WhatsApp, Signal / open in a map app)
  const PHONE_LINE_RE = /^([ \t\u00A0]*👤[ \t\u00A0]*(?:.*?[ \t\u00A0]·[ \t\u00A0]*)?)(\+?\d[\d \t().\-]{4,}\d)[ \t\u00A0]*$/u;
  const GEO_LINE_RE = /^([ \t\u00A0]*📍[ \t\u00A0]*)((.*?):[ \t\u00A0]*(-?\d{1,2}(?:\.\d+)?),[ \t\u00A0]*(-?\d{1,3}(?:\.\d+)?))[ \t\u00A0]*$/u;
  const POLL_LINE_RE = /^[ \t\u00A0]*\/(?:poll|anket|oylama)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;
  const VOICENOTE_LINE_RE = /^[ \t\u00A0]*\/(?:voicenote|seslinot)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;
  const DRAW_LINE_RE = /^[ \t\u00A0]*\/(?:draw|çiz|ciz|çizim|cizim)[ \t\u00A0]+(\{.*\})[ \t\u00A0]*$/i;
  // Web addresses are found when they start with http(s)://, with www., or when they simply end in a known
  // domain ending (google.com, site.com.tr/page). File names such as app.js or readme.md are not addresses.
  // (endings that are also common file types or code words, such as .sh, .so, .cc, .top, .host, .email, are left out)
  const LINK_TLDS = ('com|net|org|store|shop|online|tech|dev|app|co|io|ai|website|blog|me|in|tr|de|es|fr|us|ca|uk|eu|info|biz|' +
    'xyz|site|club|live|tv|gg|nl|it|ru|pl|be|ch|at|se|no|dk|fi|pt|gr|cz|ro|hu|ie|jp|cn|kr|au|nz|br|mx|ar|cl|za|ua|az|' +
    'kz|il|ae|sa|qa|eg|ma|sg|hk|tw|vn|th|ph|pk|bd|lk|space|cloud|studio|design|agency|digital|news|edu|gov|mil|' +
    'academy|software|solutions|services|company|global|ly|fm|gl|ms|xn--[a-z0-9-]+')
    .split('|').filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => b.length - a.length).join('|');
  const LINK_HOST_SRC = `(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+(?:${LINK_TLDS})(?::\\d{2,5})?(?![\\w-])`;
  const LINK_PATH_SRC = `(?:[/?#][^\\s<>"']*[^\\s<>"'.,;:!?)\\]}])?`;
  const LINK_URL_SRC = `https?:\\/\\/[^\\s<>"']*[^\\s<>"'.,;:!?)\\]}]|(?<![\\w@.\\/:\\\\\\-\\u200b])(?:www\\.)?${LINK_HOST_SRC}${LINK_PATH_SRC}`;
  const LINK_LINE_RE = new RegExp(`^[ \\t]*(${LINK_URL_SRC})\\/?[ \\t]*$`, 'i');
  // <, url, > (the brackets mean: no preview card)
  const LINK_RE_G = new RegExp(`(<)?(${LINK_URL_SRC})(>)?`, 'gi');
  const LINK_HINT_RE = new RegExp(`https?:\\/\\/|\\.(?:${LINK_TLDS})(?![\\w-])`, 'i');
  // What the address opens: one typed without http(s):// opens as https://
  function linkHref(raw) { return /^https?:\/\//i.test(raw) ? raw : 'https://' + raw; }
  let typedLinkEnd = -1; // caret position right after an address that is still being typed (see handleInput)

  // Calculator: + - * / (also x × ÷ :), % (remainder), ^ (power), parentheses, unary minus, "," or "." decimals.
  // The desktop widget follows the same rules (NoteWidgets.cs EvalCalc)
  function evalCalc(expr) {
    const src = String(expr || '').replace(/\s+/g, '').replace(/[x×]/gi, '*').replace(/[÷:]/g, '/').replace(/=+$/, '');
    if (!src || src.length > 300) return null;
    let i = 0;
    const peek = () => src[i];
    function number() {
      const m = /^\d+(?:[.,]\d+)?|^[.,]\d+/.exec(src.slice(i));
      if (!m) throw new Error('num');
      i += m[0].length;
      return parseFloat(m[0].replace(',', '.'));
    }
    function factor() {
      if (peek() === '-') { i++; return -factor(); }
      if (peek() === '+') { i++; return factor(); }
      return power();
    }
    function power() {
      let v;
      if (peek() === '(') { i++; v = sum(); if (peek() !== ')') throw new Error('paren'); i++; }
      else v = number();
      if (peek() === '^') { i++; v = Math.pow(v, factor()); }
      return v;
    }
    function product() {
      let v = factor();
      while (peek() === '*' || peek() === '/' || peek() === '%') {
        const op = src[i++]; const r = factor();
        v = op === '*' ? v * r : op === '/' ? v / r : v % r;
      }
      return v;
    }
    function sum() {
      let v = product();
      while (peek() === '+' || peek() === '-') { const op = src[i++]; const r = product(); v = op === '+' ? v + r : v - r; }
      return v;
    }
    try {
      const v = sum();
      if (i !== src.length || !isFinite(v)) return null;
      return Math.round(v * 1e10) / 1e10;
    } catch (_) { return null; }
  }
  function formatCalc(v) {
    const lang = (global.BN_I18N && global.BN_I18N.getLanguage() === 'tr') ? 'tr-TR' : 'en-US';
    return new Intl.NumberFormat(lang, { maximumFractionDigits: 10 }).format(v);
  }

  let textarea, mirror, caretEl, fxLayer, telemetryEl, slashMenu, searchBar, searchCountEl, mediaLayer, editorStage, lineGutter, cmdLayer;
  let onPhoneAction = null, onGeoAction = null;
  let onRunCommand = null, cmdRaf = 0, onOpenWeather = null, onWeatherChip = null, onChipAction = null, onSearchState = null, onRenderTimelineInline = null, onRenderTodoInline = null, onPlaceGridInline = null, onRenderBlockInline = null, onRenderVoiceNoteInline = null, onRenderDrawInline = null, onOpenVoiceNote = null, onOpenSchedule = null, onOpenDraw = null, onRenderLinkCard = null, onOpenLink = null, onLinkMenu = null;
  let slashHost = 'ta', slashRich = null; // where the "/query" is typed: textarea or the formatted (rich) editor
  let currentQuery = '', matchCount = 0, activeMatchIdx = 0, typingTimer = null, activeCodeLang = '';
  // Text encoding of the open note (file save format); picked on the format label at the bottom right
  let activeEncoding = 'utf-8';
  const ENCODING_LABELS = { 'utf-8': 'UTF-8', ansi: 'ANSI', 'windows-1254': 'Windows-1254', oem857: 'OEM 857' };
  let slashOpen = false, slashStartPos = -1, slashEndPos = -1, slashSelectedIdx = 0, filteredSlash = [], slashLastQuery = '';
  let slashDismissed = null; // { node, start } of the "/query" closed with Escape: it stays closed until the text changes
  let slashInteracting = false, slashTouchX = 0, slashTouchY = 0, slashTouchScrollTop = 0, slashMoved = false, slashInteractTimer = 0;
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

  const LARGE_TEXT_LIMIT = 200000;
  const LARGE_CARET_LIMIT = 60000;

  function highlightJsonLine(line, esc) {
    const n = line.length;
    let out = '', i = 0;
    while (i < n) {
      const ch = line.charCodeAt(i);
      if (ch === 34) { // '"'
        let j = i + 1;
        while (j < n) {
          const c = line.charCodeAt(j);
          if (c === 92) { j += 2; continue; } // '\\'
          if (c === 34) { j++; break; }
          j++;
        }
        const tok = line.slice(i, j);
        let k = j;
        while (k < n && (line.charCodeAt(k) === 32 || line.charCodeAt(k) === 9)) k++;
        const isKey = k < n && line.charCodeAt(k) === 58; // ':'
        out += `<span class="${isKey ? 'syn-var' : 'syn-str'}">${esc(tok)}</span>`;
        i = j;
        continue;
      }
      if ((ch >= 48 && ch <= 57) || (ch === 45 && i + 1 < n && line.charCodeAt(i + 1) >= 48 && line.charCodeAt(i + 1) <= 57)) {
        const prev = i > 0 ? line.charCodeAt(i - 1) : 0;
        const afterDelim = i === 0 || prev === 58 || prev === 44 || prev === 91 || prev === 32 || prev === 9;
        if (afterDelim) {
          let j = i + 1;
          while (j < n) {
            const c = line.charCodeAt(j);
            if ((c >= 48 && c <= 57) || c === 46 || c === 101 || c === 69 || c === 43 || c === 45) j++;
            else break;
          }
          out += `<span class="syn-num">${esc(line.slice(i, j))}</span>`;
          i = j;
          continue;
        }
      }
      if (ch === 116 || ch === 102 || ch === 110) { // t, f, n
        const kw = line.startsWith('true', i) ? 'true' : (line.startsWith('false', i) ? 'false' : (line.startsWith('null', i) ? 'null' : ''));
        if (kw) {
          const prev = i > 0 ? line.charCodeAt(i - 1) : 0;
          const next = i + kw.length < n ? line.charCodeAt(i + kw.length) : 0;
          const isWord = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
          if (!isWord(prev) && !isWord(next)) {
            out += `<span class="syn-kw">${kw}</span>`;
            i += kw.length;
            continue;
          }
        }
      }
      let j = i + 1;
      while (j < n) {
        const c = line.charCodeAt(j);
        if (c === 34 || c === 45 || (c >= 48 && c <= 57) || c === 116 || c === 102 || c === 110) break;
        j++;
      }
      out += esc(line.slice(i, j));
      i = j;
    }
    return out;
  }

  function highlightXmlLine(line, esc) {
    const n = line.length;
    let out = '', i = 0;
    while (i < n) {
      const lt = line.indexOf('<', i);
      if (lt < 0) { out += esc(line.slice(i)); break; }
      if (lt > i) out += esc(line.slice(i, lt));
      if (line.startsWith('<!--', lt)) {
        const end = line.indexOf('-->', lt + 4);
        const stop = end < 0 ? n : end + 3;
        out += `<span class="syn-com">${esc(line.slice(lt, stop))}</span>`;
        i = stop;
        continue;
      }
      if (line.startsWith('<?', lt)) {
        const end = line.indexOf('?>', lt + 2);
        const stop = end < 0 ? n : end + 2;
        out += `<span class="syn-sec">${esc(line.slice(lt, stop))}</span>`;
        i = stop;
        continue;
      }
      const gt = line.indexOf('>', lt + 1);
      if (gt < 0) { out += esc(line.slice(lt)); break; }
      const rawTag = line.slice(lt, gt + 1);
      const m = /^(\<\/?[A-Za-z_][A-Za-z0-9_.:-]*)([\s\S]*?)(\/?>)$/.exec(rawTag);
      if (m) {
        const styledAttrs = esc(m[2]).replace(/(\s+[A-Za-z_][A-Za-z0-9_.:-]*)(=)(&quot;[^&]*&quot;|&#39;[^&]*&#39;)/g, '<span class="syn-var">$1</span>$2<span class="syn-str">$3</span>');
        out += `<span class="syn-kw">${esc(m[1])}</span>${styledAttrs}<span class="syn-kw">${esc(m[3])}</span>`;
      } else {
        out += esc(rawTag);
      }
      i = gt + 1;
    }
    return out;
  }

  function highlightCodeHtml(text, lang) {
    const esc = global.BN_SEARCH.escapeHtml;
    const raw = String(text || '');
    if (raw.length > LARGE_TEXT_LIMIT) return '';
    const lines = raw.split('\n');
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
        return highlightJsonLine(line, esc);
      }
      if (lang === 'xml') {
        return highlightXmlLine(line, esc);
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
    onRunCommand = callbacks && callbacks.onRunCommand;
    onOpenWeather = callbacks && callbacks.onOpenWeather;
    onWeatherChip = callbacks && callbacks.onWeatherChip;
    onChipAction = callbacks && callbacks.onChipAction;
    onSearchState = callbacks && callbacks.onSearchState;
    onRenderTimelineInline = callbacks && callbacks.onRenderTimelineInline;
    onRenderTodoInline = callbacks && callbacks.onRenderTodoInline;
    onPlaceGridInline = callbacks && callbacks.onPlaceGridInline;
    onRenderBlockInline = callbacks && callbacks.onRenderBlockInline;
    onPhoneAction = callbacks && callbacks.onPhoneAction;
    onGeoAction = callbacks && callbacks.onGeoAction;
    onRenderVoiceNoteInline = callbacks && callbacks.onRenderVoiceNoteInline;
    onRenderDrawInline = callbacks && callbacks.onRenderDrawInline;
    onOpenVoiceNote = callbacks && callbacks.onOpenVoiceNote;
    onOpenSchedule = callbacks && callbacks.onOpenSchedule;
    onOpenDraw = callbacks && callbacks.onOpenDraw;
    onRenderLinkCard = callbacks && callbacks.onRenderLinkCard;
    onOpenLink = callbacks && callbacks.onOpenLink;
    onLinkMenu = callbacks && callbacks.onLinkMenu;

    textarea = document.getElementById('noteContentInput');
    mirror = document.getElementById('editorMirror');
    caretEl = document.getElementById('bnCaret');
    fxLayer = document.getElementById('newlineFxLayer');
    telemetryEl = document.getElementById('canvasTelemetry');
    slashMenu = document.getElementById('slashMenu');
    if (slashMenu) {
      slashMenu.addEventListener('mousedown', (e) => { e.preventDefault(); });
      slashMenu.addEventListener('touchstart', (e) => {
        if (slashInteractTimer) { clearTimeout(slashInteractTimer); slashInteractTimer = 0; }
        slashInteracting = true;
        slashMoved = false;
        const t = e.touches && e.touches[0];
        if (t) { slashTouchX = t.clientX; slashTouchY = t.clientY; }
        slashTouchScrollTop = slashMenu.scrollTop;
      }, { passive: true });
      slashMenu.addEventListener('touchmove', (e) => {
        const t = e.touches && e.touches[0];
        if (!t) return;
        if (Math.abs(t.clientY - slashTouchY) > 6 || Math.abs(t.clientX - slashTouchX) > 6 || Math.abs(slashMenu.scrollTop - slashTouchScrollTop) > 2) {
          slashMoved = true;
        }
      }, { passive: true });
      const endSlashTouch = () => {
        if (slashInteractTimer) clearTimeout(slashInteractTimer);
        slashInteractTimer = setTimeout(() => { slashInteracting = false; slashInteractTimer = 0; }, 220);
      };
      slashMenu.addEventListener('touchend', endSlashTouch, { passive: true });
      slashMenu.addEventListener('touchcancel', endSlashTouch, { passive: true });
    }
    searchBar = document.getElementById('editorSearchBar');
    searchCountEl = document.getElementById('editorSearchCount');
    mediaLayer = document.getElementById('noteMediaLayer');
    editorStage = document.getElementById('editorStage');
    // Formatted notes: keep search highlights in step while typing in the rich layer
    let richHlRaf = 0;
    editorStage.addEventListener('input', (e) => {
      if (!currentQuery || !e.target || e.target.id !== 'richEditor') return;
      cancelAnimationFrame(richHlRaf);
      richHlRaf = requestAnimationFrame(() => {
        renderMirror();
        if (searchCountEl) searchCountEl.textContent = matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0/0';
      });
    });
    lineGutter = document.getElementById('lineNumberGutter');
    cmdLayer = document.createElement('div');
    cmdLayer.id = 'cmdRunLayer'; cmdLayer.className = 'cmd-run-layer'; cmdLayer.setAttribute('aria-hidden', 'false');
    editorStage.appendChild(cmdLayer);
    cmdLayer.addEventListener('mousedown', (e) => { if (e.target.closest('.cmd-run-btn, .inline-chip, .pill-del-btn, .bn-tl-row, .bn-todo-card, .bn-todo-row, .bn-todo-chk, .bn-block-card, .link-overlay, .link-card')) e.preventDefault(); });
    // Slash commands & live pills inside formatted (rich) notes: the rich editor is created later, so listen on the stage
    editorStage.addEventListener('input', (e) => { if (e.target && e.target.id === 'richEditor') { slashDismissed = null; checkSlashTriggerRich(); scheduleCommandButtons(); } });
    editorStage.addEventListener('keyup', (e) => { if (e.target && e.target.id === 'richEditor' && /^(Arrow|Home|End)/.test(e.key) && !slashOpen) checkSlashTriggerRich(); });
    // Capture phase: runs before the rich editor's own Enter/Tab handling
    editorStage.addEventListener('keydown', (e) => {
      if (!(e.target && e.target.id === 'richEditor' && slashOpen && slashHost === 'rich')) return;
      if (/^(ArrowDown|ArrowUp|Enter|Tab|Escape)$/.test(e.key)) { handleKeyDown(e); e.stopPropagation(); }
    }, true);
    editorStage.addEventListener('focusout', (e) => { if (e.target && e.target.id === 'richEditor') setTimeout(() => { if (!slashInteracting) closeSlashMenu(); }, 160); });
    cmdLayer.addEventListener('click', (e) => {
      const del = e.target.closest('.pill-del-btn');
      if (del) {
        e.preventDefault(); e.stopPropagation();
        const ds = Number(del.dataset.delStart), de = Number(del.dataset.delEnd);
        if (isFinite(ds) && isFinite(de) && de >= ds) deleteTextSpan(ds, de);
        return;
      }
      const chip = e.target.closest('.inline-chip');
      if (chip) {
        e.preventDefault(); e.stopPropagation();
        if (typeof onChipAction === 'function') onChipAction({ type: chip.dataset.type, value: chip.dataset.value || '', lat: chip.dataset.lat, lon: chip.dataset.lon, lineEnd: chip.dataset.lineEnd != null ? Number(chip.dataset.lineEnd) : null });
        return;
      }
      const btn = e.target.closest('.cmd-run-btn');
      if (!btn) return;
      e.preventDefault(); e.stopPropagation();
      const blocks = parseCommandBlocks(textarea.value);
      const b = blocks[Number(btn.dataset.idx)];
      if (b && typeof onRunCommand === 'function') onRunCommand({ kind: b.kind, command: b.command, multiline: b.multiline });
    });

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
    // Drag-selecting and releasing outside the textarea: re-sync custom/native caret once the browser finishes collapsing/updating selection
    document.addEventListener('mouseup', () => {
      if (document.activeElement === textarea) requestAnimationFrame(updateCaretPosition);
    });
    document.addEventListener('pointerdown', (e) => {
      if (mediaLayer && !e.target.closest('.note-media-item, .media-toolbar, .media-resize-handle')) {
        mediaLayer.querySelectorAll('.note-media-item.selected').forEach((el) => el.classList.remove('selected'));
      }
    });
    document.addEventListener('pointerup', () => {
      if (document.activeElement === textarea) requestAnimationFrame(updateCaretPosition);
    });
    textarea.addEventListener('focus', () => { updateCaretPosition(); });
    textarea.addEventListener('blur', () => {
      setTimeout(releaseTypedLink, 0);
      textarea.classList.remove('custom-caret-active');
      caretEl.classList.remove('visible');
      setTimeout(() => { if (!slashInteracting && slashHost !== 'rich') closeSlashMenu(); }, 160); // (a formatted note opened meanwhile has its own menu)
    });

    // Paste images directly onto canvas
    textarea.addEventListener('paste', (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const imageFiles = [];
      for (const item of Array.from(items)) {
        const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
        const f = item.kind === 'file' ? item.getAsFile() : null;
        if (f && isImg(f)) {
          imageFiles.push(f);
        }
      }
      if (imageFiles.length && typeof onMediaAdded === 'function') {
        e.preventDefault();
        onMediaAdded(imageFiles);
        return;
      }
      // Formatted clipboard (bold, sizes…): keep / plain / ask, per the Paste Formatting setting
      if (global.BN_RICH && global.BN_RICH.handleTextareaPaste(e)) return;
      // Plain paste: empty lines at the top of the pasted text are dropped (it starts with its first line)
      const text = e.clipboardData && e.clipboardData.getData('text/plain');
      const trimmed = text ? text.replace(/^(?:[ \t ​]*\r?\n)+/, '') : text;
      if (text && trimmed !== text) {
        e.preventDefault();
        // insertText keeps the browser's undo history and fires the normal input event
        if (!document.execCommand('insertText', false, trimmed)) {
          const s = textarea.selectionStart, en = textarea.selectionEnd;
          textarea.setRangeText(trimmed, s, en, 'end');
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        }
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
      const isImg = (f) => (global.BN_BACKGROUNDS && global.BN_BACKGROUNDS.isSupportedImageFile) ? global.BN_BACKGROUNDS.isSupportedImageFile(f) : !!(f && f.type && f.type.startsWith('image/'));
      const imgs = arr.filter((f) => isImg(f));
      if (imgs.length === arr.length && typeof onMediaAdded === 'function') {
        e.preventDefault(); e.stopPropagation();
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
    window.addEventListener('resize', () => { autoResize(); updateCaretPosition(); refreshLineMetrics(); setTimeout(keepCaretClearOfFooter, 60); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => setTimeout(keepCaretClearOfFooter, 60));
  }

  function autoResize() {
    if ((textarea.value || '').length > LARGE_TEXT_LIMIT) {
      const vpH = Math.max(Math.round(window.innerHeight * 0.78), 520);
      textarea.style.overflowY = 'auto';
      textarea.style.height = vpH + 'px';
      if (mirror) mirror.style.height = vpH + 'px';
      return;
    }
    textarea.style.overflowY = '';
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

  // Line numbers: one number per *logical* line. With word wrap on, a long line occupies several
  // visual rows, so each number gets the measured height of its whole logical line (the old
  // "one number per row of text" gutter drifted out of sync as soon as a line wrapped).
  // Everything else that changes how wide text is (weight, ligatures, kerning…): probes must wrap exactly like the textarea
  function textMetricsCss(cs) {
    return `font-weight:${cs.fontWeight};font-style:${cs.fontStyle};font-stretch:${cs.fontStretch};font-variant:${cs.fontVariant};font-feature-settings:${cs.fontFeatureSettings};font-kerning:${cs.fontKerning};text-transform:${cs.textTransform};text-rendering:${cs.textRendering};text-indent:${cs.textIndent};-webkit-text-size-adjust:100%;`;
  }
  // Hidden measuring copy of the textarea: copies EVERY computed style (word-break, hyphens, line-break,
  // ligatures, locale-dependent wrapping, Android WebView defaults...) so it wraps text exactly like the
  // textarea on every platform. Its content box is the textarea's real text area (clientWidth minus padding).
  let probeCssCache = { key: '', css: '' };
  function textareaProbeCss() {
    const cs = getComputedStyle(textarea);
    const key = [textarea.clientWidth, cs.cssText || '', cs.fontSize, cs.fontFamily, cs.lineHeight, cs.letterSpacing, cs.padding, cs.wordBreak, cs.overflowWrap, cs.whiteSpace, cs.hyphens, document.documentElement.className, document.body.className].join('|');
    if (probeCssCache.key === key) return probeCssCache.css;
    const parts = [];
    for (let i = 0; i < cs.length; i++) {
      const p = cs[i];
      if (/^(position|left|top|right|bottom|inset|width|height|min-|max-|margin|border|overflow|visibility|pointer-events|transform|translate|scale|rotate|transition|animation|display|z-index|opacity|filter|backdrop|resize|cursor|caret|color|background|box-shadow|outline|contain|content-visibility|will-change|scroll|overscroll|appearance|-webkit-appearance|grid|flex|align|justify|order|float|clear|zoom|perspective|clip|mask)/.test(p)) continue;
      const v = cs.getPropertyValue(p);
      if (v) parts.push(p + ':' + v);
    }
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
    parts.push('position:absolute', 'left:0', 'top:0', 'visibility:hidden', 'pointer-events:none', 'display:block', 'margin:0', 'border:0 none', 'overflow:visible', 'height:auto', 'min-height:0', 'max-height:none', 'transform:none', 'transition:none', 'animation:none', 'box-sizing:content-box', 'zoom:1',
      'width:' + Math.max(0, textarea.clientWidth - pl - pr) + 'px', '-webkit-text-size-adjust:100%', 'text-size-adjust:100%');
    probeCssCache = { key, css: parts.join(';') + ';' };
    return probeCssCache.css;
  }
  function makeTextareaProbe() {
    const probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = textareaProbeCss();
    const lang = textarea.closest('[lang]');
    if (lang) probe.setAttribute('lang', lang.getAttribute('lang'));
    return probe;
  }

  let lineProbe = null;
  function measureLogicalLineHeights(lines) {
    const cs = getComputedStyle(textarea);
    if (!lineProbe) { lineProbe = document.createElement('div'); lineProbe.setAttribute('aria-hidden', 'true'); }
    lineProbe.style.cssText = textareaProbeCss() + 'left:-99999px;';
    const frag = document.createDocumentFragment();
    for (const ln of lines) { const d = document.createElement('div'); d.textContent = ln.length ? ln : '​'; frag.appendChild(d); }
    lineProbe.textContent = ''; lineProbe.appendChild(frag);
    (editorStage || document.body).appendChild(lineProbe);
    const heights = Array.from(lineProbe.children, (d) => d.getBoundingClientRect().height);
    lineProbe.remove();
    return heights;
  }
  function updateLineNumbers() {
    if (!lineGutter) return;
    if (!document.body.classList.contains('show-line-numbers')) { if (lineGutter.childElementCount || lineGutter.textContent) lineGutter.textContent = ''; return; }
    // Formatted (rich) notes hide the textarea, so measure the rich editor's own lines instead
    if (global.BN_RICH && global.BN_RICH.isActive()) {
      const rich = global.BN_RICH.lineHeights();
      if (rich && rich.length) { renderGutterHeights(rich); return; }
    }
    const val = textarea.value || '';
    if (val.length > LARGE_TEXT_LIMIT) {
      if (lineGutter.childElementCount || lineGutter.textContent) lineGutter.textContent = '';
      lineGutter.classList.remove('wrapped');
      return;
    }
    const lines = val.split('\n');
    const wrapOn = !document.body.classList.contains('no-word-wrap');
    if (!wrapOn || !textarea.clientWidth || lines.length > 1500) {
      lineGutter.classList.remove('wrapped');
      lineGutter.textContent = lines.length <= 25000 ? lines.map((_, i) => String(i + 1)).join('\n') : '';
      return;
    }
    renderGutterHeights(measureLogicalLineHeights(lines));
  }
  function renderGutterHeights(heights) {
    const frag = document.createDocumentFragment();
    heights.forEach((h, i) => { const d = document.createElement('div'); d.className = 'ln'; d.style.height = h + 'px'; d.textContent = String(i + 1); frag.appendChild(d); });
    lineGutter.classList.add('wrapped');
    lineGutter.textContent = ''; lineGutter.appendChild(frag);
  }
  let lineMetricsRaf = 0;
  function refreshLineMetrics() {
    if (!textarea) return;
    if (lineMetricsRaf) cancelAnimationFrame(lineMetricsRaf);
    lineMetricsRaf = requestAnimationFrame(() => { lineMetricsRaf = 0; autoResize(); updateRulePitch(); updateLineNumbers(); updateCaretPosition(); renderCommandButtons(); });
  }
  // Line rules use the measured height of one real text row (not font size × line height from the
  // settings), so the lines / dots stay under the text whatever the device does to the font.
  let rulePitch = '';
  function updateRulePitch() {
    if (!textarea) return;
    const h = measureLogicalLineHeights(['x'])[0]; // one short row: measurable even while a formatted note hides the textarea
    if (!(h > 4)) return;
    const v = h.toFixed(3) + 'px';
    if (v !== rulePitch) { rulePitch = v; document.documentElement.style.setProperty('--rule-pitch', v); }
  }

  // ------------------------------------------------------------------------
  // Command lines: "/cmd dir", "/bat …", "/ps1 Get-Date", "/run notepad".
  // A prefix alone on its line takes the following lines (up to a blank line) as a script.
  // ------------------------------------------------------------------------
  function parseCommandBlocks(text) {
    const raw = String(text || '');
    if (raw.length > LARGE_TEXT_LIMIT) return [];
    const lines = raw.split('\n');
    const out = [];
    let offset = 0, fence = false;
    const starts = lines.map((l) => { const s = offset; offset += l.length + 1; return s; });
    for (let i = 0; i < lines.length && out.length < 40; i++) {
      if (/^\s*(```|~~~)/.test(lines[i])) { fence = !fence; continue; }
      if (fence) continue;
      const m = CMD_LINE_RE.exec(lines[i]);
      if (!m) continue;
      const rawKind = m[1].toLowerCase();
      const kind = rawKind === 'registry' ? 'reg' : rawKind;
      const rest = (m[2] || '').trim();
      let command = rest, multiline = false, blockEnd = starts[i] + lines[i].length;
      if (!rest) {
        let j = i + 1;
        while (j < lines.length && lines[j].trim() !== '' && !CMD_LINE_RE.test(lines[j])) j++;
        command = lines.slice(i + 1, j).join('\n');
        multiline = true;
        if (!command.trim()) continue;
        blockEnd = starts[j - 1] + lines[j - 1].length;
      }
      out.push({ kind, rawLen: 1 + rawKind.length, command, multiline, lineStart: starts[i], blockEnd, pos: starts[i] + lines[i].length, slash: starts[i] + lines[i].indexOf('/') });
    }
    return out;
  }

  function parseInlineChips(text) {
    const raw = String(text || '');
    if (raw.length > LARGE_TEXT_LIMIT) return [];
    const t = global.BN_I18N.t;
    const lines = raw.split('\n');
    const out = [];
    let offset = 0, fence = false, gridSeen = false, linkCount = 0;
    for (let i = 0; i < lines.length && out.length < 240; i++) {
      const line = lines[i];
      const end = offset + line.length;
      offset += line.length + 1;
      if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
      if (fence) continue;
      // /voicenote & /draw inline cards
      let m = VOICENOTE_LINE_RE.exec(line);
      if (m) {
        try {
          const obj = JSON.parse(m[1]);
          if (obj && obj.id) { out.push({ type: 'voicenote', lineStart: end - line.length, pos: end, lineIdx: i }); continue; }
        } catch (_) {}
      }
      m = DRAW_LINE_RE.exec(line);
      if (m) {
        try {
          const obj = JSON.parse(m[1]);
          if (obj && obj.id) { out.push({ type: 'draw', lineStart: end - line.length, pos: end, lineIdx: i }); continue; }
        } catch (_) {}
      }
      m = PHONE_LINE_RE.exec(line);
      if (m) {
        const ls = end - line.length, st = ls + m[1].length;
        const name = m[1].replace(/^[ \t\u00A0]*👤[ \t\u00A0]*/u, '').replace(/[ \t\u00A0]*·[ \t\u00A0]*$/u, '').trim();
        out.push({ type: 'phone', phone: m[2].trim(), name, start: st, end: st + m[2].length, lineIdx: i, lineStart: ls });
        continue;
      }
      m = GEO_LINE_RE.exec(line);
      if (m && Math.abs(Number(m[4])) <= 90 && Math.abs(Number(m[5])) <= 180) {
        const ls = end - line.length, st = ls + m[1].length;
        out.push({ type: 'geo', lat: Number(m[4]), lng: Number(m[5]), label: m[3].trim(), start: st, end: st + m[2].length, lineIdx: i, lineStart: ls });
        continue;
      }
      // /poll cards are drawn like the /code, /quote, /spoiler cards
      m = POLL_LINE_RE.exec(line);
      if (m) {
        let o = null;
        try { o = JSON.parse(m[1]); } catch (_) { o = null; }
        if (o && typeof o === 'object' && Array.isArray(o.o)) { out.push({ type: 'block', kind: 'poll', lineStart: end - line.length, pos: end, lineIdx: i }); continue; }
      }
      if (global.BN_SCHED && global.BN_SCHED.parse(line)) { out.push({ type: 'block', kind: 'sched', lineStart: end - line.length, pos: end, lineIdx: i }); continue; }
      // /code, /quote, /spoiler cards: the text is one JSON string on the line
      const block = parseBlockLine(line);
      if (block) { out.push({ type: 'block', kind: block.kind, lineStart: end - line.length, pos: end, lineIdx: i }); continue; }
      // A web address alone on its line: a one-line preview card (inside < > it stays a plain clickable link)
      const typingHere = typedLinkEnd >= 0 && document.activeElement === textarea && textarea.selectionStart === typedLinkEnd && textarea.selectionEnd === typedLinkEnd;
      m = LINK_LINE_RE.exec(line);
      if (m && linkCount < 200 && !(typingHere && typedLinkEnd === end)) {
        linkCount++;
        out.push({ type: 'linkcard', url: linkHref(m[1]), raw: m[1], lineStart: end - line.length, pos: end, lineIdx: i });
        continue;
      }
      if (linkCount < 200 && LINK_HINT_RE.test(line) && !/^\s*\//.test(line)) {
        LINK_RE_G.lastIndex = 0;
        let lm;
        while ((lm = LINK_RE_G.exec(line)) && linkCount < 200) {
          const ls = end - line.length;
          const angled = !!(lm[1] && lm[3]);
          const uStart = ls + lm.index + (lm[1] ? 1 : 0);
          if (typingHere && typedLinkEnd === uStart + lm[2].length) continue;
          out.push({ type: 'link', url: linkHref(lm[2]), raw: lm[2], start: uStart, end: uStart + lm[2].length, angled, lineIdx: i, lineStart: ls });
          linkCount++;
        }
      }
      m = CALC_LINE_RE.exec(line);
      if (m) {
        const v = evalCalc(m[1]);
        out.push(v == null
          ? { type: 'calc', pos: end, text: '= ?', bad: true, title: t('calcInvalid') }
          : { type: 'calc', pos: end, text: '= ' + formatCalc(v), value: String(v), title: t('calcCopyHint') });
        continue;
      }
      m = SEARCH_LINE_RE.exec(line);
      if (m) {
        const st = typeof onSearchState === 'function' ? onSearchState(m[1]) : null;
        out.push({ type: 'search', pos: end, value: m[1], lineEnd: end, text: st && st.loading ? t('searchLoading') : t('searchChip'), loading: !!(st && st.loading), title: t('searchChipHint') });
        continue;
      }
      m = WEATHER_LINE_RE.exec(line);
      if (m) {
        const place = m[1].trim();
        const lat = Number(m[2]), lon = Number(m[3]);
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        const w = typeof onWeatherChip === 'function' ? onWeatherChip(lat, lon) : null;
        const lineStart = end - line.length;
        const slashStart = lineStart + Math.max(0, line.indexOf('/'));
        out.push({ type: 'weather', lineStart, slashStart, pos: end, place, lat, lon, text: (w && w.text) || '…', loading: !w || !!w.loading, bad: !!(w && w.error), title: (w && w.title) || t('weatherRefreshHint') });
        continue;
      }
      m = TIMELINE_LINE_RE.exec(line);
      if (m && TIMELINE_ITEM_RE.test(m[1])) {
        const lineStart = end - line.length;
        out.push({ type: 'timeline', lineStart, pos: end, lineIdx: i });
        continue;
      }
      m = TODO_LINE_RE.exec(line);
      if (m && TODO_ITEM_RE.test(m[1])) {
        const lineStart = end - line.length;
        out.push({ type: 'todo', lineStart, pos: end, lineIdx: i });
        continue;
      }
      // "/grid" alone on its line marks where the note's table sits (only the first one counts)
      if (!gridSeen && GRID_LINE_RE.test(line)) {
        gridSeen = true;
        out.push({ type: 'gridanchor', lineStart: end - line.length, pos: end, lineIdx: i });
      }
    }
    return out;
  }

  function buildRichTextMap(richEl) {
    const segs = [];
    const parts = [];
    let cur = 0;
    let hasOutput = false;
    const isBlock = (tag) => /^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(tag);
    const isTrailingPlaceholderBr = (br, parent) => {
      if (!parent || parent === richEl || !isBlock(parent.tagName)) return false;
      for (let s = br.nextSibling; s; s = s.nextSibling) {
        if (s.nodeType === 3 && (s.nodeValue || '').length > 0) return false;
        if (s.nodeType === 1) return false;
      }
      return true;
    };
    function emitNewline() {
      parts.push('\n');
      cur += 1;
      hasOutput = true;
    }
    function walk(node, isRoot) {
      if (node.nodeType === 3) {
        const val = node.nodeValue || '';
        const len = val.length;
        if (len > 0) {
          segs.push({ node, start: cur, end: cur + len });
          parts.push(val.replace(/\u00A0/g, ' '));
          cur += len;
          hasOutput = true;
        }
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.tagName === 'BR') {
        if (!isTrailingPlaceholderBr(node, node.parentNode)) emitNewline();
        return;
      }
      const children = node.childNodes;
      for (let i = 0; i < children.length; i++) {
        const ch = children[i];
        const chIsBlock = ch.nodeType === 1 && isBlock(ch.tagName);
        if (chIsBlock && hasOutput) {
          const lastPart = parts.length ? parts[parts.length - 1] : '';
          const prevEl = children[i - 1];
          const prevWasBr = prevEl && prevEl.nodeType === 1 && prevEl.tagName === 'BR';
          if (!prevWasBr && !(lastPart === '\n' && prevEl && prevEl.nodeType === 1 && prevEl.tagName === 'BR')) {
            emitNewline();
          }
        }
        const beforeCur = cur;
        walk(ch, false);
        if (chIsBlock) {
          hasOutput = true;
          // If a block is followed by an inline node (e.g. <div>foo</div>bar), emit a line break after the block
          const next = children[i + 1];
          if (next && !(next.nodeType === 1 && isBlock(next.tagName)) && !(next.nodeType === 3 && !(next.nodeValue || ''))) {
            if (cur > beforeCur || ch.querySelector('br')) emitNewline();
          }
        }
      }
    }
    walk(richEl, true);
    return { segs, flat: parts.join('') };
  }

  function resolveRichSpan(map, rawText, start, end) {
    if (!map || !map.flat) return { start, end };
    const flat = map.flat;
    const expected = String(rawText || '').slice(start, end).replace(/\u00A0/g, ' ');
    if (!expected) return { start, end };
    // Formatted notes can hold zero-width spaces (e.g. "Remove Link" breaks an address with them) that the
    // plain text lacks: map plain offsets onto the formatted text while skipping them, so spans never drift
    if (flat.indexOf('\u200b') !== -1 && expected.indexOf('\u200b') === -1) {
      const idx = [];
      let p = 0;
      for (let i = 0; i < flat.length; i++) if (flat.charCodeAt(i) !== 0x200b) idx[p++] = i;
      idx[p] = flat.length;
      const stripped = flat.replace(/\u200b/g, '');
      let s = -1;
      if (stripped.slice(start, end) === expected) s = start;
      else {
        const fwd = stripped.indexOf(expected, Math.max(0, start - 48));
        const bwd = stripped.lastIndexOf(expected, Math.min(stripped.length, start + 48));
        if (fwd !== -1 && bwd !== -1) s = (Math.abs(fwd - start) <= Math.abs(bwd - start)) ? fwd : bwd;
        else s = fwd !== -1 ? fwd : bwd;
      }
      if (s !== -1) {
        const fs = idx[s], fe = idx[s + expected.length - 1] + 1;
        return { start: fs, end: fe, zw: flat.slice(fs, fe).indexOf('\u200b') !== -1 };
      }
    }
    if (flat.slice(start, end) === expected) return { start, end };
    // Drift-proof fallback: snap to the closest exact match of the expected command/chip slice
    const winStart = Math.max(0, start - 48);
    const fwd = flat.indexOf(expected, winStart);
    const bwd = flat.lastIndexOf(expected, Math.min(flat.length, start + 48));
    let best = -1;
    if (fwd !== -1 && bwd !== -1) best = (Math.abs(fwd - start) <= Math.abs(bwd - start)) ? fwd : bwd;
    else if (fwd !== -1) best = fwd;
    else if (bwd !== -1) best = bwd;
    if (best !== -1) return { start: best, end: best + expected.length };
    return { start, end };
  }

  function measureRichOffsetFromMap(rich, map, targetOffset) {
    if (!rich || !editorStage) return { x: 0, y: 0, lh: 24 };
    const sr = editorStage.getBoundingClientRect();
    const cs = getComputedStyle(rich);
    const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 15) * 1.55;
    const segs = (map && map.segs) || [];
    for (let i = 0; i < segs.length; i++) {
      const sg = segs[i];
      if (targetOffset >= sg.start && targetOffset <= sg.end) {
        const off = targetOffset - sg.start;
        const len = (sg.node.nodeValue || '').length;
        try {
          const r = document.createRange();
          if (len > 0 && off >= len) {
            r.setStart(sg.node, len - 1);
            r.setEnd(sg.node, len);
            const rect = r.getClientRects()[0] || r.getBoundingClientRect();
            if (rect && (rect.width || rect.height)) return { x: rect.right - sr.left, y: rect.top - sr.top, lh: rect.height || lh };
          }
          r.setStart(sg.node, Math.min(off, len));
          r.setEnd(sg.node, Math.min(len, off + (len > off ? 1 : 0)));
          const rect = r.getClientRects()[0] || r.getBoundingClientRect();
          if (rect && (rect.width || rect.height || rect.top !== 0)) return { x: rect.left - sr.left, y: rect.top - sr.top, lh: rect.height || lh };
        } catch (_) {}
      }
    }
    const rr = rich.getBoundingClientRect();
    return { x: rr.left - sr.left, y: rr.top - sr.top, lh };
  }

  function collectHiddenPillSpans(rawText, blocks, chips) {
    const spans = [];
    const len = (rawText || '').length;
    (blocks || []).forEach((b) => {
      if (b.slash != null) {
        const s = Math.max(0, b.slash);
        const e = Math.min(len, b.slash + (b.rawLen || (1 + b.kind.length)));
        if (e > s) spans.push({ start: s, end: e });
      }
    });
    (chips || []).forEach((ch) => {
      if (ch.type === 'weather' && ch.lineStart != null) {
        const s = Math.max(0, ch.slashStart != null ? ch.slashStart : ch.lineStart);
        const e = Math.min(len, ch.pos);
        if (e > s) spans.push({ start: s, end: e });
      } else if (ch.type === 'link' && ch.angled) {
        // only the < > around a link without preview are hidden; the address stays visible
        if (ch.start - 1 >= 0) spans.push({ start: ch.start - 1, end: ch.start });
        if (ch.end + 1 <= len) spans.push({ start: ch.end, end: ch.end + 1 });
      } else if ((ch.type === 'timeline' || ch.type === 'todo' || ch.type === 'gridanchor' || ch.type === 'block' || ch.type === 'linkcard' || ch.type === 'voicenote' || ch.type === 'draw') && ch.lineStart != null) {
        const s = Math.max(0, ch.lineStart);
        const e = Math.min(len, ch.pos);
        if (e > s) spans.push({ start: s, end: e });
      }
    });
    if (spans.length <= 1) return spans;
    spans.sort((a, b) => a.start - b.start || a.end - b.end);
    const merged = [spans[0]];
    for (let i = 1; i < spans.length; i++) {
      const prev = merged[merged.length - 1];
      if (spans[i].start <= prev.end) prev.end = Math.max(prev.end, spans[i].end);
      else merged.push(spans[i]);
    }
    return merged;
  }

  function buildMaskedMirrorHtml(text, spans) {
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let html = '', cur = 0;
    for (let i = 0; i < spans.length; i++) {
      const sp = spans[i];
      if (sp.start > cur) html += esc(text.slice(cur, sp.start));
      html += '<span class="bn-pill-hide">' + esc(text.slice(sp.start, sp.end)) + '</span>';
      cur = sp.end;
    }
    if (cur < text.length) html += esc(text.slice(cur));
    return html + '\n';
  }

  function applyRichPillHideHighlight(richEl, map, rawText, spans) {
    if (typeof CSS === 'undefined' || !CSS.highlights || typeof Highlight !== 'function') return false;
    if (!richEl || !spans || !spans.length) {
      try { CSS.highlights.delete('bn-pill-hide'); } catch (_) {}
      return true;
    }
    const richMap = map || buildRichTextMap(richEl);
    const segs = richMap.segs;
    const ranges = [];
    for (let i = 0; i < spans.length; i++) {
      const sp = resolveRichSpan(richMap, rawText, spans[i].start, spans[i].end);
      for (let j = 0; j < segs.length; j++) {
        const sg = segs[j];
        if (sg.end <= sp.start) continue;
        if (sg.start >= sp.end) break;
        const rs = Math.max(0, sp.start - sg.start);
        const re = Math.min(sg.end - sg.start, sp.end - sg.start);
        if (re > rs) {
          try {
            const r = document.createRange();
            r.setStart(sg.node, rs);
            r.setEnd(sg.node, re);
            ranges.push(r);
          } catch (_) {}
        }
      }
    }
    try {
      if (ranges.length) CSS.highlights.set('bn-pill-hide', new Highlight(...ranges));
      else CSS.highlights.delete('bn-pill-hide');
      return true;
    } catch (_) {
      return false;
    }
  }

  function renderCommandButtons() {
    if (!cmdLayer || !textarea) return;
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive());
    const richEl = richOn ? global.BN_RICH.element : null;
    const rawText = richOn ? String(textarea.value || '').replace(/\r/g, '') : String(textarea.value || '');
    const blocks = activeCodeLang ? [] : parseCommandBlocks(rawText);
    const chips = activeCodeLang ? [] : parseInlineChips(rawText);
    const hideSpans = collectHiddenPillSpans(rawText, blocks, chips);
    const richMap = (richOn && richEl) ? buildRichTextMap(richEl) : null;
    const richHid = (richOn && richEl) ? applyRichPillHideHighlight(richEl, richMap, rawText, hideSpans) : (applyRichPillHideHighlight(null, null, '', []), false);
    // Keep plain-text mirror mask strictly in sync whenever command pills render (prevents "/" peeking after line edits)
    if (!richOn && !activeCodeLang && !(currentQuery && currentQuery.trim()) && editorStage && mirror) {
      if (hideSpans.length) {
        editorStage.classList.add('pill-mask-active');
        mirror.innerHTML = buildMaskedMirrorHtml(rawText, hideSpans);
      } else if (editorStage.classList.contains('pill-mask-active')) {
        editorStage.classList.remove('pill-mask-active');
        mirror.innerHTML = '';
      }
    }
    const useFallbackMask = richOn ? !richHid : !!(currentQuery && currentQuery.trim());
    if (!chips.some((c) => c.type === 'gridanchor') && typeof onPlaceGridInline === 'function') onPlaceGridInline(null);
    if (!blocks.length && !chips.length) { if (cmdLayer.firstChild) cmdLayer.textContent = ''; return; }
    const measureSpan = (start, end) => {
      if (richOn && richEl && richMap) {
        const sp = resolveRichSpan(richMap, rawText, start, end);
        return { a: measureRichOffsetFromMap(richEl, richMap, sp.start), z: measureRichOffsetFromMap(richEl, richMap, sp.end) };
      }
      return { a: measureCaretCoords(start), z: measureCaretCoords(end) };
    };
    // One overlay box per visual row, covering only the text (plain notes: exact browser row boxes)
    const spanRowPieces = (start, end, a, z) => {
      if (!richOn) {
        const nat = measureTextRowRectsNative(start, end); if (nat.length) return nat;
        const rows = measureTextRowRects(start, end); if (rows.length) return rows;
      }
      else if (richEl && richMap && editorStage) {
        // Formatted notes: exact row boxes from a DOM Range over the link's text nodes
        try {
          const sp = resolveRichSpan(richMap, rawText, start, end);
          // The address was broken on purpose ("Remove Link"): it is plain text, draw no link
          if (sp.zw) return [];
          const segs = richMap.segs || [];
          const find = (off, isEnd) => segs.find((sg) => isEnd ? (off > sg.start && off <= sg.end) : (off >= sg.start && off < sg.end));
          const s0 = find(sp.start, false), s1 = find(sp.end, true);
          if (s0 && s1) {
            const r = document.createRange();
            r.setStart(s0.node, sp.start - s0.start);
            r.setEnd(s1.node, sp.end - s1.start);
            const sr = editorStage.getBoundingClientRect();
            const rows = [];
            Array.from(r.getClientRects()).forEach((q) => {
              if (q.width < 1 || q.height < 1) return;
              const x = q.left - sr.left, y = q.top - sr.top, cy = y + q.height / 2;
              const row = rows.find((o) => Math.abs(o.cy - cy) < q.height / 2);
              if (row) { const right = Math.max(row.x + row.w, x + q.width); row.x = Math.min(row.x, x); row.w = right - row.x; row.y = Math.min(row.y, y); row.h = Math.max(row.h, q.height); }
              else rows.push({ x, y, w: q.width, h: q.height, cy });
            });
            if (rows.length) return rows;
          }
        } catch (_) {}
      }
      const pieces = [];
      if (Math.abs(a.y - z.y) < 2) pieces.push({ x: a.x, y: a.y, w: z.x - a.x, h: a.lh });
      else {
        pieces.push({ x: a.x, y: a.y, w: Math.max(8, width - a.x), h: a.lh });
        for (let yy = a.y + a.lh; yy < z.y - 1; yy += a.lh) pieces.push({ x: 0, y: yy, w: width, h: a.lh });
        pieces.push({ x: 0, y: z.y, w: z.x, h: z.lh || a.lh });
      }
      return pieces;
    };
    const measureAt = (pos) => (richOn && richEl && richMap) ? measureRichOffsetFromMap(richEl, richMap, pos) : measureCaretCoords(pos);
    const t = global.BN_I18N.t;
    const desktop = !!(global.BN_BRIDGE && global.BN_BRIDGE.isDesktop);
    const width = (richOn && richEl ? richEl.clientWidth : textarea.clientWidth) || 0;
    const frag = document.createDocumentFragment();
    const placed = [];
    if (blocks.length || chips.length) {
      cmdLayer.style.setProperty('--cmd-cover', opaqueBackdrop());
      // Under .pill-mask-active the plain textarea has color:transparent; read ink from richEl or mirror instead
      const inkSrc = (richOn && richEl) ? richEl : (mirror || textarea);
      let inkCol = getComputedStyle(inkSrc).color;
      if (!inkCol || inkCol === 'transparent' || inkCol === 'rgba(0, 0, 0, 0)') {
        const pane = document.getElementById('canvasPane');
        inkCol = (pane && getComputedStyle(pane).getPropertyValue('--note-text-color').trim()) ||
                 (pane && getComputedStyle(pane).getPropertyValue('--canvas-text').trim()) || '#1b1f24';
      }
      cmdLayer.style.setProperty('--cmd-ink', inkCol);
    }
    const delTitle = t('pillDelete') || 'Delete';
    blocks.forEach((b, idx) => {
      // The button covers the "/cmd" prefix itself, so the command text follows it on the same row
      const { a, z } = measureSpan(b.slash, b.slash + (b.rawLen || (1 + b.kind.length)));
      const wrap = document.createElement('div');
      wrap.className = 'cmd-pill-wrap';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cmd-run-btn on-prefix' + (desktop ? '' : ' unavailable');
      btn.dataset.idx = String(idx);
      btn.dataset.kind = b.kind;
      btn.title = t('cmdRunTitle', { kind: b.kind.toUpperCase() });
      btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg><span>' + b.kind + '</span>';
      const h = Math.round(Math.min(21, Math.max(17, a.lh * 0.72)));
      btn.style.height = h + 'px';
      const sameRow = Math.abs(z.y - a.y) < 2 && z.x > a.x;
      const pw = Math.round(sameRow ? Math.max(28, z.x - a.x + 3) : 40);
      btn.style.width = pw + 'px';
      if (pw < 36) btn.classList.add('tight'); // narrow prefixes (/run, small fonts): smaller label
      wrap.style.top = Math.round(a.y + Math.max(0, (a.lh - h) / 2) - 2) + 'px';
      wrap.style.height = h + 'px';
      wrap.style.width = pw + 'px';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'pill-del-btn';
      del.dataset.delStart = String(b.lineStart);
      del.dataset.delEnd = String(b.blockEnd);
      del.title = delTitle;
      del.setAttribute('aria-label', delTitle);
      del.textContent = '×';
      wrap.appendChild(btn);
      wrap.appendChild(del);
      placed.push({ btn: wrap, left: Math.max(0, Math.round(a.x - 1)) });
      frag.appendChild(wrap);
    });
    chips.forEach((ch) => {
      if (ch.type === 'timeline' && ch.lineStart != null) {
        const { a, z: c } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'timeline-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.minHeight = Math.max(22, Math.round((c.y - a.y) + c.lh)) + 'px';
        if (typeof onRenderTimelineInline === 'function') {
          onRenderTimelineInline(mask, ch.lineIdx, rawText, a.lh);
        }
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'voicenote' && ch.lineStart != null) {
        const { a } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'timeline-line-mask voice-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.minHeight = Math.max(22, Math.round(a.lh)) + 'px';
        if (typeof onRenderVoiceNoteInline === 'function') onRenderVoiceNoteInline(mask, ch.lineIdx, rawText, a.lh);
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'draw' && ch.lineStart != null) {
        const { a } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'timeline-line-mask draw-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.minHeight = Math.max(22, Math.round(a.lh)) + 'px';
        if (typeof onRenderDrawInline === 'function') onRenderDrawInline(mask, ch.lineIdx, rawText, a.lh);
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'block' && ch.lineStart != null) {
        const { a } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'timeline-line-mask block-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.minHeight = Math.max(22, Math.round(a.lh)) + 'px';
        if (typeof onRenderBlockInline === 'function') onRenderBlockInline(mask, ch.lineIdx, rawText, a.lh);
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'linkcard' && ch.lineStart != null) {
        const { a } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'link-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.height = Math.max(20, Math.round(a.lh)) + 'px';
        if (typeof onRenderLinkCard === 'function') onRenderLinkCard(mask, ch.url, ch.lineIdx, a.lh, ch.raw);
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'phone' || ch.type === 'geo') {
        // the number / place stays as text; a clickable overlay over it asks what to do (phone) or opens a map (geo)
        const { a, z } = measureSpan(ch.start, ch.end);
        const pieces = spanRowPieces(ch.start, ch.end, a, z);
        pieces.forEach((pc) => {
          if (pc.w < 2) return;
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'link-overlay act-overlay act-' + ch.type;
          el.title = global.BN_I18N.t(ch.type === 'phone' ? 'phoneActionHint' : 'geoOpenHint');
          el.setAttribute('aria-label', el.title);
          el.style.left = Math.round(pc.x) + 'px';
          el.style.top = Math.round(pc.y) + 'px';
          el.style.width = Math.ceil(pc.w) + 'px';
          el.style.height = Math.max(14, Math.round(pc.h)) + 'px';
          el.addEventListener('click', (ev) => {
            ev.preventDefault(); ev.stopPropagation();
            if (ch.type === 'phone') { if (typeof onPhoneAction === 'function') onPhoneAction(ch.phone, ch.name); }
            else if (typeof onGeoAction === 'function') onGeoAction(ch.lat, ch.lng, ch.label);
          });
          frag.appendChild(el);
        });
        return;
      }
      if (ch.type === 'link') {
        // clickable overlay over the address (one piece per visual row when it wraps)
        const { a, z } = measureSpan(ch.start, ch.end);
        const pieces = spanRowPieces(ch.start, ch.end, a, z);
        pieces.forEach((p) => {
          if (p.w < 2) return;
          const el = document.createElement('a');
          el.className = 'link-overlay';
          el.href = ch.url;
          el.title = ch.url;
          el.setAttribute('data-url', ch.url);
          el.style.left = Math.round(p.x) + 'px';
          el.style.top = Math.round(p.y) + 'px';
          el.style.width = Math.ceil(p.w) + 'px';
          el.style.height = Math.max(14, Math.round(p.h)) + 'px';
          el.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (typeof onOpenLink === 'function') onOpenLink(ch.url); });
          el.addEventListener('contextmenu', (ev) => { if (typeof onLinkMenu === 'function') { ev.preventDefault(); ev.stopPropagation(); onLinkMenu(ev, { url: ch.url, raw: ch.raw, lineIdx: ch.lineIdx, start: ch.start, end: ch.end, angled: ch.angled, card: false }); } });
          frag.appendChild(el);
        });
        return;
      }
      if (ch.type === 'gridanchor' && ch.lineStart != null) {
        const { a } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'grid-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.height = Math.max(22, Math.round(a.lh)) + 'px';
        frag.appendChild(mask);
        if (typeof onPlaceGridInline === 'function') onPlaceGridInline(mask, ch.lineIdx, a.lh);
        return;
      }
      if (ch.type === 'todo' && ch.lineStart != null) {
        const { a, z: c } = measureSpan(ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'timeline-line-mask todo-line-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = '0px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.width = Math.max(200, width) + 'px';
        mask.style.minHeight = Math.max(22, Math.round((c.y - a.y) + c.lh)) + 'px';
        if (typeof onRenderTodoInline === 'function') {
          onRenderTodoInline(mask, ch.lineIdx, rawText, a.lh);
        }
        frag.appendChild(mask);
        return;
      }
      if (ch.type === 'weather' && ch.lineStart != null) {
        const { a, z: c } = measureSpan(ch.slashStart != null ? ch.slashStart : ch.lineStart, ch.pos);
        const mask = document.createElement('div');
        mask.className = 'weather-chip-mask';
        if (useFallbackMask) mask.dataset.fallbackMask = '1';
        mask.style.left = Math.max(0, Math.round(a.x)) + 'px';
        mask.style.top = Math.round(a.y) + 'px';
        mask.style.height = Math.max(22, Math.round((c.y - a.y) + c.lh + 2)) + 'px';
        mask.style.alignItems = 'flex-start';
        if (useFallbackMask) {
          const spanW = (Math.abs(c.y - a.y) < 4 && c.x > a.x) ? Math.round(c.x - a.x + 14) : Math.max(160, width - Math.round(a.x));
          mask.style.minWidth = Math.min(width, Math.max(120, spanW)) + 'px';
        }
        const wrap = document.createElement('div');
        wrap.className = 'weather-chip-wrap';
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'inline-chip weather-chip on-line' + (ch.bad ? ' bad' : '') + (ch.loading ? ' loading' : '');
        el.dataset.type = 'weather';
        el.dataset.lat = ch.lat; el.dataset.lon = ch.lon;
        el.title = ch.title || '';
        const shortPlace = ch.place ? ch.place.split(',')[0].trim() : '';
        el.textContent = shortPlace ? (shortPlace + ' · ' + ch.text) : ch.text;
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'pill-del-btn';
        del.dataset.delStart = String(ch.lineStart);
        del.dataset.delEnd = String(ch.pos);
        del.title = delTitle;
        del.setAttribute('aria-label', delTitle);
        del.textContent = '×';
        wrap.appendChild(el);
        wrap.appendChild(del);
        mask.appendChild(wrap);
        frag.appendChild(mask);
        return;
      }
      const c = measureAt(ch.pos);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'inline-chip ' + ch.type + '-chip' + (ch.bad ? ' bad' : '') + (ch.loading ? ' loading' : '');
      el.dataset.type = ch.type;
      el.dataset.value = ch.value || '';
      if (ch.lat != null) { el.dataset.lat = ch.lat; el.dataset.lon = ch.lon; }
      if (ch.lineEnd != null) el.dataset.lineEnd = String(ch.lineEnd);
      el.title = ch.title || '';
      el.textContent = ch.text;
      el.style.top = Math.round(c.y + Math.max(0, (c.lh - 22) / 2)) + 'px';
      placed.push({ btn: el, x: c.x });
      frag.appendChild(el);
    });
    cmdLayer.textContent = '';
    cmdLayer.appendChild(frag);
    placed.forEach(({ btn, x, left }) => {
      if (left != null) { btn.style.left = left + 'px'; return; }
      const w = btn.offsetWidth || 48;
      btn.style.left = Math.round(Math.max(0, Math.min(x + 10, width - w))) + 'px';
    });
  }
  // First (nearly) opaque background behind the editor, so ▶ / /weather masks match the real canvas surface
  function opaqueBackdrop() {
    const pane = document.getElementById('canvasPane') || (editorStage && editorStage.closest('.canvas-pane'));
    const bgAttr = pane ? String(pane.getAttribute('data-bg') || '').toLowerCase() : '';
    if (bgAttr === 'black') return '#000000';
    if (bgAttr === 'white') return '#ffffff';
    if (bgAttr === 'paper') return '#f6f0e4';
    if (bgAttr === 'matrix') return '#050d08';
    if (bgAttr === 'pixels') return '#090b14';
    const inkM = textarea ? /rgba?\(([^)]+)\)/.exec(getComputedStyle(textarea).color || '') : null;
    const inkParts = inkM ? inkM[1].split(/[,\s/]+/).filter(Boolean).map(Number) : null;
    const inkIsLight = !!(inkParts && inkParts.length >= 3 && (0.299 * inkParts[0] + 0.587 * inkParts[1] + 0.114 * inkParts[2]) > 140);
    for (let el = editorStage; el && el !== document.documentElement; el = el.parentElement) {
      const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor || '');
      if (!m) continue;
      const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      if (p.length >= 3 && (p.length < 4 || p[3] >= 0.85)) {
        const bgIsLight = (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) > 140;
        if (bgIsLight !== inkIsLight) return `rgb(${p[0]}, ${p[1]}, ${p[2]})`;
      }
    }
    return inkIsLight ? '#0d1117' : '#ffffff';
  }
  function scheduleCommandButtons() {
    if (cmdRaf) cancelAnimationFrame(cmdRaf);
    cmdRaf = requestAnimationFrame(() => { cmdRaf = 0; renderCommandButtons(); });
  }

  function countTelemetryFast(val, singleByte) {
    let bytes = 0, lines = 1, words = 0, inWord = false;
    const n = val.length;
    for (let i = 0; i < n; i++) {
      const c = val.charCodeAt(i);
      if (c === 10) { lines++; inWord = false; }
      else if (c === 32 || c === 9 || c === 13 || c === 160) { inWord = false; }
      else if (!inWord) { words++; inWord = true; }
      if (!singleByte) {
        if (c < 0x80) bytes += 1;
        else if (c < 0x800) bytes += 2;
        else if (c >= 0xd800 && c <= 0xdbff) { bytes += 4; i++; }
        else bytes += 3;
      }
    }
    return { bytes: singleByte ? n : bytes, lines: n ? lines : 1, words };
  }
  let telemetryTimer = 0;
  function updateTelemetry(deferIfLarge) {
    const val = textarea.value || '';
    if (deferIfLarge && val.length > 100000) {
      if (telemetryTimer) clearTimeout(telemetryTimer);
      telemetryTimer = setTimeout(() => { telemetryTimer = 0; updateTelemetry(false); }, 250);
      return;
    }
    const singleByte = !!(activeEncoding && activeEncoding !== 'utf-8');
    const st = countTelemetryFast(val, singleByte);
    const size = st.bytes;
    const langTag = activeCodeLang ? ` · ${activeCodeLang.toUpperCase()}` : '';
    const encLabel = ENCODING_LABELS[activeEncoding] || 'UTF-8';
    const sizeStr = size >= 1048576 ? (size / 1048576).toFixed(2) + ' MB' : (size >= 1024 ? (size / 1024).toFixed(1) + ' KB' : size + ' B');
    telemetryEl.innerHTML = `<span class="tele-enc" role="button" tabindex="-1" title="${global.BN_I18N ? global.BN_SEARCH.escapeHtml(global.BN_I18N.t('encodingPick')) : ''}">${encLabel}</span>` +
      global.BN_SEARCH.escapeHtml(`${langTag} · ${sizeStr} · ${st.lines} ln · ${st.words} w`);
    refreshLineMetrics();
  }

  function renderMirror() {
    const val = String(textarea.value || '');
    const largeText = val.length > LARGE_TEXT_LIMIT;
    if (currentQuery && currentQuery.trim()) {
      editorStage.classList.remove('syntax-active');
      editorStage.classList.remove('pill-mask-active');
      const richEl = global.BN_RICH && global.BN_RICH.isActive() ? document.getElementById('richEditor') : null;
      if (richEl && global.BN_SEARCH.highlightSupported()) {
        // Formatted note: the rich layer covers the mirror, so mark the matches inside it directly
        mirror.innerHTML = '';
        const hr = global.BN_SEARCH.highlightRoot('editor', richEl, currentQuery, activeMatchIdx);
        matchCount = hr.count;
        if (matchCount && activeMatchIdx >= matchCount) activeMatchIdx = 0;
      } else if (val.length > 500000) {
        // Huge files: count matches without building a multi-MB mirror DOM; jumpMatch selects directly in textarea
        global.BN_SEARCH.clearHighlight('editor');
        mirror.innerHTML = '';
        const qLow = currentQuery.trim().toLowerCase();
        const vLow = val.toLowerCase();
        let cnt = 0, pos = 0;
        while ((pos = vLow.indexOf(qLow, pos)) !== -1) { cnt++; pos += qLow.length; if (cnt >= 50000) break; }
        matchCount = cnt;
      } else {
        global.BN_SEARCH.clearHighlight('editor');
        const res = global.BN_SEARCH.buildEditorHighlightHtml(val, currentQuery, activeMatchIdx);
        mirror.innerHTML = res.html;
        matchCount = res.count;
      }
      searchBar.classList.add('visible');
      document.getElementById('canvasTopbar').classList.add('force-visible');
      searchCountEl.textContent = matchCount > 0 ? `${activeMatchIdx + 1}/${matchCount}` : '0/0';
    } else {
      matchCount = 0;
      global.BN_SEARCH.clearHighlight('editor');
      searchBar.classList.remove('visible');
      document.getElementById('canvasTopbar').classList.remove('force-visible');
      if (largeText) {
        editorStage.classList.remove('syntax-active');
        editorStage.classList.remove('pill-mask-active');
        if (mirror.innerHTML) mirror.innerHTML = '';
      } else if (activeCodeLang) {
        editorStage.classList.add('syntax-active');
        editorStage.classList.remove('pill-mask-active');
        mirror.innerHTML = highlightCodeHtml(val, activeCodeLang);
      } else {
        editorStage.classList.remove('syntax-active');
        const spans = collectHiddenPillSpans(val, parseCommandBlocks(val), parseInlineChips(val));
        if (spans.length) {
          editorStage.classList.add('pill-mask-active');
          mirror.innerHTML = buildMaskedMirrorHtml(val, spans);
        } else {
          editorStage.classList.remove('pill-mask-active');
          mirror.innerHTML = '';
        }
      }
    }
  }

  function setSearchHighlight(query) { currentQuery = query || ''; activeMatchIdx = 0; renderMirror(); if (currentQuery && matchCount > 0) scrollToActiveMatch(); }
  function jumpMatch(delta) { if (matchCount <= 0) return; activeMatchIdx = (activeMatchIdx + delta + matchCount) % matchCount; renderMirror(); scrollToActiveMatch(); }
  // Sidebar search arrows: one step inside this note; false at the first/last match (caller moves to the next note)
  function stepMatch(delta) {
    if (!currentQuery || matchCount <= 0) return false;
    const next = activeMatchIdx + delta;
    if (next < 0 || next >= matchCount) return false;
    activeMatchIdx = next; renderMirror(); scrollToActiveMatch();
    if (searchCountEl) searchCountEl.textContent = `${activeMatchIdx + 1}/${matchCount}`;
    return true;
  }
  function setMatchIndex(i) {
    if (!currentQuery || matchCount <= 0) return;
    activeMatchIdx = i < 0 ? matchCount - 1 : Math.min(i, matchCount - 1);
    renderMirror(); scrollToActiveMatch();
    if (searchCountEl) searchCountEl.textContent = `${activeMatchIdx + 1}/${matchCount}`;
  }
  function getMatchInfo() { return { idx: activeMatchIdx, count: currentQuery ? matchCount : 0 }; }
  let lastMatchOnLoad = false;
  function selectLastMatchOnNextLoad() { lastMatchOnLoad = true; }
  function scrollToActiveMatch() {
    const m = mirror.querySelector('mark.bn-hl.active');
    if (m) { m.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (textarea && currentQuery && (textarea.value || '').length > 500000) {
      const qLow = currentQuery.trim().toLowerCase();
      const vLow = textarea.value.toLowerCase();
      let idx = 0, pos = 0;
      while ((pos = vLow.indexOf(qLow, pos)) !== -1) {
        if (idx === activeMatchIdx) { textarea.focus(); textarea.setSelectionRange(pos, pos + qLow.length); return; }
        idx++; pos += qLow.length;
      }
      return;
    }
    const richEl = global.BN_RICH && global.BN_RICH.isActive() ? document.getElementById('richEditor') : null;
    if (!richEl || !currentQuery) return;
    const hr = global.BN_SEARCH.highlightRoot('editor', richEl, currentQuery, activeMatchIdx);
    const sc = document.getElementById('editorScroll');
    if (!hr.active || !sc) return;
    const rr = hr.active.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    sc.scrollBy({ top: (rr.top + rr.height / 2) - (sr.top + sr.height / 2), behavior: 'smooth' });
  }

  function shouldUseNativeCaret() {
    if (!textarea) return true;
    const isCoarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    const isMobileLike = isCoarse || (global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) || window.innerWidth <= 768;
    const noWrap = document.body.classList.contains('no-word-wrap');
    const syntaxOn = !!(editorStage && editorStage.classList.contains('syntax-active'));
    const hasSelection = textarea.selectionStart !== textarea.selectionEnd;
    const animOff = document.body.classList.contains('anim-off');
    const largeText = (textarea.value || '').length > LARGE_CARET_LIMIT;
    return isMobileLike || noWrap || syntaxOn || hasSelection || animOff || largeText;
  }

  function measureCaretCoords(pos) {
    const cs = getComputedStyle(textarea);
    const probe = makeTextareaProbe();
    // Measure with the text after the caret too, so soft-wrapping matches the textarea exactly.
    // At the start of a wrapped word the caret must sit on the next visual row, not at the end of the row above.
    const val = textarea.value;
    probe.appendChild(document.createTextNode(val.slice(0, pos)));
    const marker = document.createElement('span');
    const nextCh = val.charAt(pos);
    const markerHoldsChar = !!nextCh && nextCh !== '\n' && nextCh !== '\r' && !/\s/.test(nextCh);
    marker.textContent = markerHoldsChar ? nextCh : '\u200b';
    probe.appendChild(marker);
    const restStart = markerHoldsChar ? pos + 1 : pos;
    const lineEnd = val.indexOf('\n', restStart);
    probe.appendChild(document.createTextNode(val.slice(restStart, lineEnd === -1 ? val.length : lineEnd)));
    fxLayer.appendChild(probe);
    const coords = {
      x: marker.offsetLeft - (textarea.scrollLeft || 0),
      y: marker.offsetTop - (textarea.scrollTop || 0),
      lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.65
    };
    fxLayer.removeChild(probe);
    return coords;
  }

  // Exact per-visual-row boxes of text [start,end) in the plain textarea (wrapped links/phones/places)
  function measureTextRowRects(start, end) {
    const cs = getComputedStyle(textarea);
    const probe = makeTextareaProbe();
    const val = textarea.value;
    const lineEnd = val.indexOf('\n', end);
    probe.appendChild(document.createTextNode(val.slice(0, start)));
    const sp = document.createElement('span');
    sp.textContent = val.slice(start, end);
    probe.appendChild(sp);
    probe.appendChild(document.createTextNode(val.slice(end, lineEnd === -1 ? val.length : lineEnd)));
    fxLayer.appendChild(probe);
    const pr = probe.getBoundingClientRect();
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.65;
    const rows = [];
    Array.from(sp.getClientRects()).forEach((r) => {
      if (r.width < 1) return;
      const y = r.top - pr.top, x = r.left - pr.left;
      const row = rows.find((q) => Math.abs(q.cy - (y + r.height / 2)) < lh / 2);
      if (row) { const r2 = Math.max(row.x + row.w, x + r.width); row.x = Math.min(row.x, x); row.w = r2 - row.x; }
      else rows.push({ x, y, w: r.width, h: r.height, cy: y + r.height / 2 });
    });
    fxLayer.removeChild(probe);
    // Same top reference as measureCaretCoords (inline box top), so overlays line up with the text
    return rows.map((r) => ({ x: r.x - (textarea.scrollLeft || 0), y: r.y - (textarea.scrollTop || 0), w: r.w, h: lh }));
  }

  // Row boxes measured with hidden <textarea> clones, i.e. the SAME text engine that draws the note
  // (a <div> copy can wrap/measure differently, e.g. in Android WebView). Rows come from scrollHeight,
  // x positions from the scrollWidth of a one-row clone, so the overlay follows the visible text exactly.
  let taRowClone = null, taWidthClone = null;
  function measureTextRowRectsNative(start, end) {
    const cs = getComputedStyle(textarea);
    const base = textareaProbeCss();
    if (!taRowClone) { taRowClone = document.createElement('textarea'); taRowClone.setAttribute('aria-hidden', 'true'); taRowClone.tabIndex = -1; }
    if (!taWidthClone) { taWidthClone = document.createElement('textarea'); taWidthClone.setAttribute('aria-hidden', 'true'); taWidthClone.tabIndex = -1; }
    const padT = parseFloat(cs.paddingTop) || 0, padB = parseFloat(cs.paddingBottom) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    taRowClone.style.cssText = base + 'height:0;min-height:0;overflow:hidden;resize:none;';
    taWidthClone.style.cssText = base + 'width:0;height:0;min-height:0;padding:0;white-space:pre;overflow:hidden;resize:none;';
    const host = textarea.parentNode || document.body;
    host.appendChild(taRowClone); host.appendChild(taWidthClone);
    try {
      const rowsOf = (s) => { taRowClone.value = s; return taRowClone.scrollHeight - padT - padB; };
      const lh = parseFloat(cs.lineHeight) || rowsOf('x') || 24;
      const rowCount = (s) => Math.max(1, Math.round(rowsOf(s) / lh));
      const widthOf = (s) => { if (!s) return 0; taWidthClone.value = s; return taWidthClone.scrollWidth; };
      const val = textarea.value;
      const ls = val.lastIndexOf('\n', start - 1) + 1;
      let le = val.indexOf('\n', end); if (le === -1) le = val.length;
      const line = val.slice(ls, le);
      // Top of the link's line: total height of everything above it (no per-row rounding drift)
      const lineTop = ls > 0 ? Math.max(0, rowsOf(val.slice(0, ls) + 'x') - lh) : 0;
      // Break segments ("words"): a segment ends after a whitespace run or after a hyphen
      const segs = [];
      for (let s = 0, k = 1; k <= line.length; k++) {
        const prev = line[k - 1], next = line[k];
        const brk = k === line.length || (/\s/.test(prev) && !/\s/.test(next)) || (prev === '-' && next && !/\s/.test(next));
        if (brk) { segs.push([s, k]); s = k; }
      }
      const segAt = new Array(line.length);
      segs.forEach((sg, n) => { for (let i = sg[0]; i < sg[1]; i++) segAt[i] = n; });
      const cache = new Map();
      const rc = (k) => { if (!cache.has(k)) cache.set(k, rowCount(line.slice(0, k))); return cache.get(k); };
      const fits = new Map();
      const rowOf = (i) => {
        // A segment that fits in one row moves as a whole; a longer one is broken per character (overflow-wrap)
        const n = segAt[i], sg = segs[n];
        if (!fits.has(n)) fits.set(n, rowCount(line.slice(sg[0], sg[1]).replace(/\s+$/, '')) === 1);
        return (fits.get(n) ? rc(sg[1]) : rc(i + 1)) - 1;
      };
      const rowStartIdx = new Map();
      for (let i = 0; i < line.length && i < (end - ls); i++) { const r = rowOf(i); if (!rowStartIdx.has(r)) rowStartIdx.set(r, i); }
      const groups = new Map();
      for (let i = start - ls; i < end - ls; i++) {
        const r = rowOf(i);
        const g = groups.get(r) || { a: i, z: i };
        g.z = i; groups.set(r, g); if (i < g.a) g.a = i;
      }
      // Inline-box top offset inside a row, same reference as measureCaretCoords
      const yOff = (measureCaretCoords(0).y + (textarea.scrollTop || 0)) - padT;
      const out = [];
      groups.forEach((g, r) => {
        const rs = rowStartIdx.has(r) ? rowStartIdx.get(r) : g.a;
        const x0 = widthOf(line.slice(rs, g.a)), x1 = widthOf(line.slice(rs, g.z + 1));
        out.push({ x: padL + x0 - (textarea.scrollLeft || 0), y: padT + yOff + lineTop + r * lh - (textarea.scrollTop || 0), w: Math.max(2, x1 - x0), h: lh });
      });
      void padR;
      return out;
    } catch (_) { return []; }
    finally { taRowClone.remove(); taWidthClone.remove(); }
  }

  function updateCaretPosition() {
    if (!textarea || !caretEl) return;
    if (shouldUseNativeCaret() || document.activeElement !== textarea) {
      textarea.classList.remove('custom-caret-active');
      caretEl.classList.remove('visible');
      return;
    }
    const coords = measureCaretCoords(textarea.selectionEnd || 0);
    if (!isFinite(coords.x) || !isFinite(coords.y) || !isFinite(coords.lh)) {
      textarea.classList.remove('custom-caret-active');
      caretEl.classList.remove('visible');
      return;
    }
    textarea.classList.add('custom-caret-active');
    const fontSize = parseFloat(getComputedStyle(textarea).fontSize) || 16;
    const h = Math.round(fontSize * 1.32);
    caretEl.style.height = h + 'px';
    caretEl.style.transform = `translate3d(${Math.round(coords.x)}px, ${Math.round(coords.y + Math.max(0, (coords.lh - h) / 2))}px, 0)`;
    caretEl.classList.add('visible');
  }

  // Phone layouts: the date + format footer floats over the bottom of the canvas. Keep the line
  // being edited scrolled above it, so the caret and the footer text never sit on top of each other.
  // Bottom of the caret line (viewport px), for the plain textarea and for formatted (rich) notes
  function caretLineBottom() { const r = caretRect(); return r ? r.bottom : null; }
  // Caret line (viewport px): left = place of the caret, top / bottom = its line; null when nothing is edited
  function caretRect() {
    const ae = document.activeElement;
    if (textarea && ae === textarea) {
      const c = measureCaretCoords(textarea.selectionEnd || 0), box = textarea.getBoundingClientRect();
      return { left: box.left + c.x, top: box.top + c.y, bottom: box.top + c.y + c.lh };
    }
    const rich = document.getElementById('richEditor');
    if (!rich || !ae || (ae !== rich && !rich.contains(ae))) return null;
    const sel = document.getSelection && document.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0).cloneRange();
    r.collapse(false);
    if (!rich.contains(r.endContainer)) return null;
    const rects = r.getClientRects();
    let rect = rects.length ? rects[rects.length - 1] : r.getBoundingClientRect();
    if (!rect || (!rect.height && !rect.bottom)) {
      // Empty line (<div><br></div>) or caret between blocks: use the line's own box
      let n = r.endContainer;
      if (n && n.nodeType === 1 && n.childNodes[r.endOffset]) n = n.childNodes[r.endOffset];
      if (n && n.nodeType !== 1) n = n.parentNode;
      if (!n || !n.getBoundingClientRect) return null;
      rect = n.getBoundingClientRect();
      if (n === rich) {
        const lh = parseFloat(getComputedStyle(rich).lineHeight) || 24;
        return { left: rect.left, top: rect.top, bottom: Math.min(rect.bottom, rect.top + lh) };
      }
    }
    return { left: rect.left, top: rect.top, bottom: rect.bottom };
  }
  // Height of the bottom fade-out (CSS mask) of the editor, resolved to px
  let fadeProbe = null;
  function bottomFadePx(scroller) {
    if (!fadeProbe) {
      fadeProbe = document.createElement('div');
      fadeProbe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:1px;left:0;top:0;height:var(--fade-b-to, 44px);';
    }
    if (fadeProbe.parentNode !== scroller) scroller.appendChild(fadeProbe);
    return fadeProbe.offsetHeight || 44;
  }

  function keepCaretClearOfFooter() {
    // Typewriter mode keeps the written line on its rail (always above the footer)
    if (global.BN_TYPE && global.BN_TYPE.isModeOn()) { global.BN_TYPE.follow(true); return; }
    // The bottom of the note fades out (CSS mask) above the dates line: keep the caret line above that fade
    const scroller = document.getElementById('editorScroll');
    if (!scroller) return;
    const caretBottom = caretLineBottom();
    if (caretBottom == null) return;
    let footerTop = Infinity;
    ['canvasDates', 'canvasTelemetry'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el || !el.offsetParent || !el.textContent.trim()) return;
      const r = el.getBoundingClientRect();
      if (r.height > 0) footerTop = Math.min(footerTop, r.top);
    });
    const vv = window.visualViewport;
    if (vv) footerTop = Math.min(footerTop, vv.offsetTop + vv.height - 4);
    const sr = scroller.getBoundingClientRect();
    // Fully visible area ends where the bottom fade starts (or where the visible viewport ends)
    const visBottom = Math.min(sr.bottom, vv ? vv.offsetTop + vv.height : sr.bottom);
    let limit = Math.min(footerTop - 14, visBottom - bottomFadePx(scroller) - 6);
    if (!isFinite(limit)) return;
    // Never push the caret line above the top fade on a very short (keyboard-squeezed) screen
    limit = Math.max(limit, sr.top + 90);
    const overlap = caretBottom - limit;
    if (overlap > 0) scroller.scrollTop += Math.ceil(overlap);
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
      if (e.key === 'ArrowDown') { e.preventDefault(); slashSelectedIdx = (slashSelectedIdx + 1) % filteredSlash.length; renderSlashMenu(); scrollSlashActiveIntoView(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); slashSelectedIdx = (slashSelectedIdx - 1 + filteredSlash.length) % filteredSlash.length; renderSlashMenu(); scrollSlashActiveIntoView(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applySlashCommand(filteredSlash[slashSelectedIdx]); return; }
      if (e.key === 'Escape') {
        e.preventDefault();
        slashDismissed = slashHost === 'rich' && slashRich ? { node: slashRich.node, start: slashRich.start } : { node: textarea, start: slashStartPos };
        closeSlashMenu(); return;
      }
    }
    // The newline glide itself is started from the input event (see handleInput): on Android the IME
    // inserts the line break after keydown, so a keydown-timed effect landed on the line above.
  }

  function tryExpandShortcode() {
    if (!global.BN_ICONS || !global.BN_ICONS.EMOJI_SHORTCODES) return;
    const pos = textarea.selectionStart;
    if (pos !== textarea.selectionEnd || pos < 3) return;
    const before = textarea.value.slice(Math.max(0, pos - 40), pos);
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

  let lastValueLength = 0;
  function isLineBreakInput(e) {
    const v = textarea.value; const pos = textarea.selectionEnd || 0;
    const grewByOne = v.length === lastValueLength + 1;
    if (e && e.inputType === 'insertLineBreak') return true;
    if (e && e.inputType === 'insertParagraph') return true;
    return grewByOne && pos > 0 && v.charAt(pos - 1) === '\n' && textarea.selectionStart === pos;
  }
  function handleInput(e) {
    // While an address is being typed letter by letter it stays plain text (so "google.co" does not turn into a
    // card before the "m"); it becomes a link as soon as the caret leaves it (Enter, space, click, arrows) or on paste
    const it = (e && e.inputType) || '';
    typedLinkEnd = ((it === 'insertText' || it.indexOf('delete') === 0) && textarea.selectionStart === textarea.selectionEnd) ? textarea.selectionStart : -1;
    const newline = isLineBreakInput(e);
    tryExpandShortcode();
    autoResize(); renderMirror(); updateTelemetry(true);
    lastValueLength = textarea.value.length;
    if (newline) requestAnimationFrame(() => { updateCaretPosition(); triggerNewlineAnimation(); });
    if (newline) maybeRunSearchLine();
    if (!shouldUseNativeCaret()) {
      caretEl.classList.add('typing');
      if (typingTimer) clearTimeout(typingTimer);
      typingTimer = setTimeout(() => caretEl.classList.remove('typing'), 420);
    } else {
      caretEl.classList.remove('typing', 'visible');
    }
    slashDismissed = null;
    updateCaretPosition(); checkSlashTrigger();
    requestAnimationFrame(keepCaretClearOfFooter);
    if (typeof onContentChanged === 'function') onContentChanged(textarea.value);
  }

  // Enter at the end of a "/search …" line starts the search; the answer goes under that line
  function maybeRunSearchLine() {
    if (typeof onChipAction !== 'function' || activeCodeLang) return;
    const pos = textarea.selectionStart;
    if (pos !== textarea.selectionEnd || pos < 2 || textarea.value[pos - 1] !== '\n') return;
    const v = textarea.value;
    const lineEnd = pos - 1, lineStart = v.lastIndexOf('\n', lineEnd - 1) + 1;
    const rest = v.slice(pos, (v.indexOf('\n', pos) + 1 || v.length + 1) - 1);
    if (rest.trim()) return;
    const m = SEARCH_LINE_RE.exec(v.slice(lineStart, lineEnd));
    if (m) onChipAction({ type: 'search', value: m[1], lineEnd });
  }

  // Inserts text at a position without moving the caret the user is typing at
  function insertTextAt(pos, str) {
    if (!textarea || str == null) return;
    const v = textarea.value, p = Math.max(0, Math.min(v.length, Number(pos) || 0)), s = String(str);
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive() && typeof global.BN_RICH.replaceSpan === 'function');
    if (richOn) {
      global.BN_RICH.replaceSpan(p, p, s);
      scheduleCommandButtons();
      return;
    }
    const a = textarea.selectionStart, b = textarea.selectionEnd, focused = document.activeElement === textarea;
    textarea.value = v.slice(0, p) + s + v.slice(p);
    const shift = (x) => (x >= p ? x + s.length : x);
    if (focused) textarea.setSelectionRange(shift(a), shift(b));
    handleInput();
  }

  function releaseTypedLink() {
    if (typedLinkEnd < 0) return;
    if (document.activeElement === textarea && textarea.selectionStart === typedLinkEnd && textarea.selectionEnd === typedLinkEnd) return;
    typedLinkEnd = -1;
    scheduleCommandButtons();
  }
  function handleCaretMove() { releaseTypedLink(); updateCaretPosition(); checkSlashTrigger(); requestAnimationFrame(keepCaretClearOfFooter); }

  function foldTr(s) {
    return String(s || '')
      .replace(/İ/g, 'i').replace(/I/g, 'i').replace(/ı/g, 'i')
      .replace(/Ğ/g, 'g').replace(/ğ/g, 'g')
      .replace(/Ü/g, 'u').replace(/ü/g, 'u')
      .replace(/Ş/g, 's').replace(/ş/g, 's')
      .replace(/Ö/g, 'o').replace(/ö/g, 'o')
      .replace(/Ç/g, 'c').replace(/ç/g, 'c')
      .toLowerCase();
  }

  function checkSlashTrigger() {
    const pos = textarea.selectionStart;
    if ((textarea.value || '').length > LARGE_TEXT_LIMIT) { closeSlashMenu(); return; }
    const match = textarea.value.slice(Math.max(0, pos - 64), pos).match(/(?:^|\s)(\/[a-z0-9ğüşıöçĞÜŞİÖÇ]*)$/i);
    if (!match) { slashDismissed = null; closeSlashMenu(); return; }
    if (slashDismissed && slashDismissed.node === textarea && slashDismissed.start === pos - match[1].length) { closeSlashMenu(); return; }
    slashStartPos = pos - match[1].length;
    slashEndPos = pos;
    slashHost = 'ta'; slashRich = null;
    const c = measureCaretCoords(pos);
    const tr = textarea.getBoundingClientRect(), sr = editorStage.getBoundingClientRect();
    openSlashMenu(foldTr(match[1]), { x: c.x + tr.left - sr.left, y: c.y + tr.top - sr.top, lh: c.lh });
  }

  // Same menu for formatted notes: the "/query" sits in a text node of the rich editor
  function checkSlashTriggerRich() {
    const rich = global.BN_RICH && global.BN_RICH.element;
    const sel = document.getSelection();
    if (!rich || !sel || !sel.rangeCount || !sel.isCollapsed) { if (slashHost === 'rich') closeSlashMenu(); return; }
    const r = sel.getRangeAt(0);
    const node = r.startContainer;
    if (node.nodeType !== 3 || !rich.contains(node)) { if (slashHost === 'rich') closeSlashMenu(); return; }
    const before = (node.nodeValue || '').slice(0, r.startOffset).replace(/ /g, ' ');
    const match = before.match(/(?:^|\s)(\/[a-z0-9ğüşıöçĞÜŞİÖÇ]*)$/i);
    if (!match) { slashDismissed = null; if (slashHost === 'rich') closeSlashMenu(); return; }
    if (slashDismissed && slashDismissed.node === node && slashDismissed.start === r.startOffset - match[1].length) { if (slashHost === 'rich') closeSlashMenu(); return; }
    slashHost = 'rich';
    slashRich = { node, start: r.startOffset - match[1].length, end: r.startOffset };
    const rect = r.getClientRects()[0] || r.getBoundingClientRect();
    const sr = editorStage.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(rich).lineHeight) || 24;
    openSlashMenu(foldTr(match[1]), { x: rect.left - sr.left, y: (rect.top || sr.top) - sr.top, lh: rect.height || lh });
  }

  // Coords are relative to the editor stage. The menu opens below the line, or above it when the
  // window / phone keyboard leaves too little room below; long lists scroll inside the menu.
  function openSlashMenu(q, coords) {
    const fq = foldTr(q);
    const t = global.BN_I18N && global.BN_I18N.t ? global.BN_I18N.t : ((k) => k);
    const matchesLabel = (c) => {
      if (fq.length <= 1) return false;
      const lbl = foldTr(t(c.labelKey)).replace(/^[^a-z0-9]+/, '');
      return ('/' + lbl).startsWith(fq);
    };
    // Commands whose own name matches come first (e.g. "/ca" → /calc before /run's alias /calistir)
    filteredSlash = SLASH_COMMANDS.filter((c) =>
      foldTr(c.trigger).startsWith(fq) ||
      (c.aliases && c.aliases.some((a) => foldTr(a).startsWith(fq))) ||
      matchesLabel(c)
    ).sort((a, b) => (foldTr(b.trigger).startsWith(fq) ? 1 : 0) - (foldTr(a.trigger).startsWith(fq) ? 1 : 0));
    if (!filteredSlash.length) { closeSlashMenu(); return; }
    // A new menu or a new query starts at the first command (Enter must never pick a row left over from before)
    if (!slashOpen || slashLastQuery !== fq) slashSelectedIdx = 0;
    slashLastQuery = fq;
    slashOpen = true;
    slashSelectedIdx = Math.min(slashSelectedIdx, filteredSlash.length - 1);
    renderSlashMenu();
    const sr = editorStage.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv ? vv.offsetTop : 0;
    const viewBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const lineTop = sr.top + coords.y, lineBottom = lineTop + coords.lh;
    const below = viewBottom - lineBottom - 12, above = lineTop - viewTop - 60;
    const placeAbove = below < 200 && above > below;
    slashMenu.style.maxHeight = Math.max(120, Math.min(340, placeAbove ? above : below)) + 'px';
    slashMenu.style.left = Math.max(0, Math.min(coords.x, editorStage.clientWidth - 230)) + 'px';
    slashMenu.classList.add('visible');
    const h = slashMenu.offsetHeight || 200;
    slashMenu.style.top = (placeAbove ? coords.y - h - 6 : coords.y + coords.lh + 6) + 'px';
    scrollSlashActiveIntoView();
  }
  function scrollSlashActiveIntoView() {
    const a = slashMenu.querySelector('.slash-item.active');
    if (!a) return;
    if (a.offsetTop < slashMenu.scrollTop) slashMenu.scrollTop = a.offsetTop - 4;
    else if (a.offsetTop + a.offsetHeight > slashMenu.scrollTop + slashMenu.clientHeight) slashMenu.scrollTop = a.offsetTop + a.offsetHeight - slashMenu.clientHeight + 4;
  }

  function renderSlashMenu() {
    const t = global.BN_I18N.t;
    slashMenu.innerHTML = filteredSlash.map((cmd, idx) => `<button type="button" class="slash-item ${idx === slashSelectedIdx ? 'active' : ''}" data-idx="${idx}"><span>${t(cmd.labelKey)}</span><code>${cmd.trigger}</code></button>`).join('');
    slashMenu.querySelectorAll('.slash-item').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => { if (ev.button === 0) { ev.preventDefault(); ev.stopPropagation(); } });
      btn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (slashMoved) { slashMoved = false; return; }
        slashInteracting = false;
        applySlashCommand(filteredSlash[Number(btn.getAttribute('data-idx'))]);
      });
    });
  }

  const LINE_START_CMDS = new Set(['grid', 'calc', 'search', 'spoiler', 'todo', 'timeline', 'cmd', 'ps1', 'bat', 'run', 'reg', 'h1', 'h2', 'quote', 'code', 'poll']);
  // True when the rich-editor line holding (node, offset) has visible text before that point
  function richHasTextBefore(rich, node, offset) {
    if (String(node.nodeValue || '').slice(0, offset).replace(/[\s ​]/g, '')) return true;
    const BLOCK = /^(DIV|P|H1|H2|H3|BLOCKQUOTE|LI|PRE)$/;
    let cur = node;
    while (cur && cur !== rich) {
      let prev = cur.previousSibling;
      while (prev) {
        if (prev.nodeName === 'BR' || (prev.nodeType === 1 && BLOCK.test(prev.nodeName))) return false;
        if (String(prev.textContent || '').replace(/[\s ​]/g, '')) {
          // A <br> inside an inline sibling ends the line before our node
          if (prev.nodeType === 1 && prev.querySelector && prev.querySelector('br')) {
            const parts = prev.innerHTML.split(/<br\s*\/?>/i);
            const tmp = document.createElement('div'); tmp.innerHTML = parts[parts.length - 1];
            return !!tmp.textContent.replace(/[\s ​]/g, '');
          }
          return true;
        }
        prev = prev.previousSibling;
      }
      cur = cur.parentNode;
      if (cur && cur.nodeType === 1 && BLOCK.test(cur.nodeName)) return false;
    }
    return false;
  }
  // Formatted note: replace the "/query" in its text node, then run the command
  function applySlashCommandRich(cmd) {
    const rich = global.BN_RICH && global.BN_RICH.element;
    const s = slashRich;
    closeSlashMenu();
    if (!rich || !s || !s.node.isConnected) return;
    rich.focus();
    const sel = document.getSelection();
    const r = document.createRange();
    r.setStart(s.node, Math.min(s.start, s.node.nodeValue.length));
    r.setEnd(s.node, Math.min(s.end, s.node.nodeValue.length));
    sel.removeAllRanges(); sel.addRange(r);
    let insertion = cmd.action ? '' : (typeof cmd.insert === 'function' ? cmd.insert() : cmd.insert);
    if (insertion && LINE_START_CMDS.has(cmd.id) && richHasTextBefore(rich, s.node, s.start)) insertion = '\n' + insertion;
    if (insertion) document.execCommand('insertText', false, insertion);
    else document.execCommand('delete');
    rich.dispatchEvent(new Event('input', { bubbles: true }));
    if (cmd.id === 'grid' && typeof onCreateGrid === 'function') onCreateGrid();
    else if (cmd.block && insertion) notifyCardInserted(insertion);
    const caretRect =(sel.rangeCount && sel.getRangeAt(0).getBoundingClientRect()) || rich.getBoundingClientRect();
    if (cmd.action === 'emoji' && typeof onOpenEmoji === 'function') {
      let saved = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      onOpenEmoji({ left: caretRect.left, top: caretRect.top, bottom: caretRect.bottom }, (txt) => {
        rich.focus();
        const ss = document.getSelection();
        if (saved && rich.contains(saved.startContainer)) { ss.removeAllRanges(); ss.addRange(saved); }
        document.execCommand('insertText', false, txt);
        saved = ss.rangeCount ? ss.getRangeAt(0).cloneRange() : saved;
      });
    }
    else if (cmd.action === 'remind' && typeof onOpenReminder === 'function') onOpenReminder();
    else if ((cmd.action === 'weather' && typeof onOpenWeather === 'function')
      || (cmd.action === 'voicenote' && typeof onOpenVoiceNote === 'function')
      || (cmd.action === 'schedule' && typeof onOpenSchedule === 'function')
      || (cmd.action === 'draw' && typeof onOpenDraw === 'function')) {
      const opener = cmd.action === 'weather' ? onOpenWeather : cmd.action === 'schedule' ? onOpenSchedule : (cmd.action === 'voicenote' ? onOpenVoiceNote : onOpenDraw);
      // Drop a DOM anchor at the exact caret so mobile IME/modal focus loss never moves insertion to top of note
      rich.querySelectorAll('[data-bn-wx-anchor]').forEach((n) => n.remove());
      const anchor = document.createElement('span');
      anchor.setAttribute('data-bn-wx-anchor', '1');
      if (sel.rangeCount) {
        const curR = sel.getRangeAt(0);
        curR.collapse(true);
        curR.insertNode(anchor);
      } else {
        rich.appendChild(anchor);
      }
      opener((text) => {
        const mark = rich.querySelector('[data-bn-wx-anchor]');
        rich.focus();
        let textBefore = false;
        if (mark && mark.parentNode) {
          const probe = document.createTextNode('');
          mark.parentNode.insertBefore(probe, mark);
          textBefore = richHasTextBefore(rich, probe, 0);
          probe.remove();
        }
        if (mark && mark.parentNode && textBefore) {
          // text before the anchor on its line: put the command line on a new line
          const nr = document.createRange(); nr.setStartBefore(mark); nr.collapse(true);
          const ss = document.getSelection(); ss.removeAllRanges(); ss.addRange(nr);
          mark.remove();
          document.execCommand('insertText', false, '\n' + text);
        } else if (mark && mark.parentNode) {
          const tn = document.createTextNode(text);
          mark.parentNode.replaceChild(tn, mark);
          const nr = document.createRange();
          nr.setStart(tn, tn.nodeValue.length);
          nr.collapse(true);
          const ss = document.getSelection();
          ss.removeAllRanges(); ss.addRange(nr);
        } else {
          document.execCommand('insertText', false, text);
        }
        rich.dispatchEvent(new Event('input', { bubbles: true }));
        scheduleCommandButtons();
        if (cmd.action === 'draw' || cmd.action === 'voicenote') notifyCardInserted(text, true);
      });
    }
    scheduleCommandButtons();
  }

  function applySlashCommand(cmd) {
    if (!cmd) return;
    if (slashHost === 'rich') { applySlashCommandRich(cmd); return; }
    const start = Math.max(0, Math.min(slashStartPos >= 0 ? slashStartPos : textarea.selectionStart, textarea.value.length));
    const pos = Math.max(start, Math.min(slashEndPos >= start ? slashEndPos : textarea.selectionStart, textarea.value.length));
    if (cmd.action === 'weather' || cmd.action === 'schedule' || cmd.action === 'voicenote' || cmd.action === 'draw') {
      const opener = cmd.action === 'weather' ? onOpenWeather : cmd.action === 'schedule' ? onOpenSchedule : (cmd.action === 'voicenote' ? onOpenVoiceNote : onOpenDraw);
      const before = textarea.value.slice(0, start);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      closeSlashMenu(); handleInput();
      const at = before.length;
      if (typeof opener === 'function') {
        opener((text0) => {
          let p = Math.min(at, textarea.value.length);
          // Line commands only work at the start of a line: after text it goes to a new line
          let text = text0;
          if (p > 0 && textarea.value[p - 1] !== '\n') {
            const head = textarea.value.slice(0, p).replace(/[ \t]+$/, '');
            textarea.value = head + textarea.value.slice(p); p = head.length;
            if (p > 0 && textarea.value[p - 1] !== '\n') text = '\n' + text;
          }
          textarea.value = textarea.value.slice(0, p) + text + textarea.value.slice(p);
          textarea.focus();
          textarea.setSelectionRange(p + text.length, p + text.length);
          handleInput();
          if (cmd.action === 'draw' || cmd.action === 'voicenote') notifyCardInserted(text, true);
        });
      }
      return;
    }
    if (cmd.action === 'emoji') {
      const before = textarea.value.slice(0, start);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      const coords = measureCaretCoords(before.length);
      const rect = textarea.getBoundingClientRect();
      closeSlashMenu(); handleInput();
      if (typeof onOpenEmoji === 'function') {
        // Each picked emoji goes where "/emoji" was typed, one after the other
        let at = before.length;
        onOpenEmoji({ left: rect.left + coords.x, top: rect.top + coords.y, bottom: rect.top + coords.y + coords.lh }, (txt) => {
          const p = Math.min(at, textarea.value.length);
          textarea.value = textarea.value.slice(0, p) + txt + textarea.value.slice(p);
          at = p + txt.length;
          textarea.focus();
          textarea.setSelectionRange(at, at);
          handleInput();
        });
      }
      return;
    }
    if (cmd.action === 'remind') {
      const before = textarea.value.slice(0, start);
      textarea.value = before + textarea.value.slice(pos);
      textarea.setSelectionRange(before.length, before.length);
      closeSlashMenu(); handleInput();
      if (typeof onOpenReminder === 'function') onOpenReminder();
      return;
    }
    let insertion = typeof cmd.insert === 'function' ? cmd.insert() : cmd.insert;
    let before = textarea.value.slice(0, start);
    // Line commands only work at the start of a line: written after text, they go to a new line
    if (LINE_START_CMDS.has(cmd.id) && /[^\n]$/.test(before)) {
      before = before.replace(/[ \t ]+$/, '');
      if (/[^\n]$/.test(before)) insertion = '\n' + insertion;
    }
    textarea.value = before + insertion + textarea.value.slice(pos);
    const nextPos = before.length + insertion.length + (cmd.cursorOffset || 0);
    closeSlashMenu();
    textarea.focus();
    textarea.setSelectionRange(nextPos, nextPos);
    handleInput();
    if (cmd.id === 'grid' && typeof onCreateGrid === 'function') onCreateGrid();
    else if (cmd.block) notifyCardInserted(insertion);
  }
  function notifyCardInserted(insertion, noOpen) {
    const first = String(insertion || '').replace(/^\n+/, '').split('\n')[0];
    if (!first) return;
    const noteId = loadedNoteId; // (null: the first text of an empty page)
    setTimeout(() => { try { if (loadedNoteId === noteId) document.dispatchEvent(new CustomEvent('bn-card-inserted', { detail: { line: first, noteId, noOpen: !!noOpen } })); } catch (_) {} }, 220);
  }

  function closeSlashMenu() { slashOpen = false; slashMenu.classList.remove('visible'); if (slashHost === 'rich') { slashHost = 'ta'; slashRich = null; } }

  // ------------------------------------------------------------------------
  // Free-Positioned Photo Renderer & Drag/Resize Interaction
  // ------------------------------------------------------------------------
  let mediaRepositionFns = [];
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      if (mediaRepositionFns.length) mediaRepositionFns.forEach((fn) => { try { fn(); } catch (_) {} });
    });
  }

  function renderMedia(note) {
    if (!mediaLayer) return;
    mediaLayer.innerHTML = '';
    mediaRepositionFns = [];
    const items = (note && Array.isArray(note.media)) ? note.media : [];
    const t = global.BN_I18N.t;
    const escA = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const changed = () => { if (typeof onMediaUpdated === 'function') onMediaUpdated(); };
    // Layer order from the bottom: photos behind the text, the text itself, photos above the text.
    // "One back" / "one forward" swap a photo with its neighbour in this order: it passes the other photos
    // one at a time and only goes behind the text once it is the lowest photo above it (and back again).
    const TEXT = { isText: true };
    const byZ = (a, b) => (a.zIndex || 1) - (b.zIndex || 1);
    const layers = () => items.filter((x) => x.behind).sort(byZ).concat([TEXT], items.filter((x) => !x.behind).sort(byZ));
    const moveLayer = (m, dir) => {
      const order = layers();
      const i = order.indexOf(m), j = i + dir;
      if (i < 0 || j < 0 || j >= order.length) return;
      order[i] = order[j]; order[j] = m;
      const ti = order.indexOf(TEXT);
      order.forEach((x, k) => { if (x !== TEXT) { x.zIndex = k + 1; x.behind = k < ti; } });
      renderMedia(note);
      changed();
    };
    const order = layers();
    const lastPos = order.length - 1;
    let mobileSnapCount = 0;

    // Paint order = layer order (photos behind the text share one z-index, so the DOM order stacks them)
    order.forEach((m, pos) => {
      if (m === TEXT) return;
      const behind = !!m.behind, locked = !!m.locked;
      const box = document.createElement('div');
      box.className = 'note-media-item' + (behind ? ' behind-text' : '') + (locked ? ' locked' : '');
      box.dataset.mediaId = m.id;
      // Photos above the text sit at 10+; photos behind the text sit at 0 (the text is 2)
      box.style.zIndex = String(behind ? 0 : 10 + pos);

      const img = document.createElement('img');
      img.src = m.dataUrl || '';
      img.alt = m.name || 'photo';
      let retryTried = false;
      const showFallbackCard = () => {
        if (box.querySelector('.media-fallback-card')) return;
        img.style.display = 'none';
        const ext = String((m.name || '').split('.').pop() || 'IMG').toUpperCase().slice(0, 6);
        const fb = document.createElement('div');
        fb.className = 'media-fallback-card';
        fb.style.cssText = 'width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:12px;box-sizing:border-box;background:var(--bg-elevated,rgba(30,34,41,0.85));color:var(--text-primary,#e8edf3);text-align:center;font-size:12px;';
        fb.innerHTML = `<span style="padding:3px 8px;border-radius:6px;background:var(--accent-soft,rgba(99,179,255,0.2));color:var(--accent,#63b3ff);font-weight:700;letter-spacing:0.06em;">${escA(ext)}</span><span style="max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:0.85;">${escA(m.name || 'image')}</span>`;
        box.insertBefore(fb, box.firstChild);
      };
      img.onerror = async () => {
        if (!retryTried && m.dataUrl && m.dataUrl.indexOf(',') !== -1) {
          retryTried = true;
          try {
            if (global.BN_BACKGROUNDS && typeof global.BN_BACKGROUNDS.resolveDisplayableImage === 'function') {
              const fakeFile = { name: m.name || 'image.png', type: m.mimeType || '' };
              const res = await global.BN_BACKGROUNDS.resolveDisplayableImage(fakeFile, m.dataUrl);
              if (res && res.decoded && res.dataUrl && res.dataUrl !== m.dataUrl) {
                m.dataUrl = res.dataUrl;
                m.mimeType = res.mimeType || 'image/png';
                img.src = res.dataUrl;
                changed();
                return;
              }
            }
          } catch (_) {}
        }
        showFallbackCard();
      };
      box.appendChild(img);

      // The same buttons for every photo. A photo behind the text cannot be hovered (the text is on top),
      // so its buttons float above the text, with a ✥ grip to drag it and a corner grip to resize it.
      const bar = document.createElement('div');
      bar.className = 'media-toolbar' + (behind ? ' media-float' : '');
      const btn = (act, label, title, disabled, cls) => `<button type="button" data-mact="${act}"${cls ? ` class="${cls}"` : ''} title="${escA(title)}" aria-label="${escA(title)}"${disabled ? ' disabled' : ''}>${label}</button>`;
      bar.innerHTML =
        btn('move', '✥', t('mediaMove'), locked, 'grip') +
        btn('lock', locked ? '🔒' : '🔓', t(locked ? 'mediaUnlock' : 'mediaLock'), false, locked ? 'on' : '') +
        btn('front', '↑', t('mediaBringFront'), locked || pos === lastPos) +
        btn('back', '↓', t('mediaSendBack'), locked || pos === 0) +
        btn('download', '⬇', t('mediaDownload'), false) +
        btn('remove', '✕', t('mediaRemove'), false, 'del');

      let handle = null;
      if (!locked) {
        handle = document.createElement('div');
        handle.className = 'media-resize-handle' + (behind ? ' media-float-grip' : '');
      }

      let interacting = false;
      let snapIdx = -1;
      const computeRect = () => {
        let rawX = Math.round(m.x != null ? m.x : 24);
        let rawY = Math.round(m.y != null ? m.y : 24);
        let w = Math.round(m.width || 240);
        let h = Math.round(m.height || 180);
        const isMobileView = !!(global.BN_BRIDGE && global.BN_BRIDGE.isAndroid) || window.innerWidth <= 768;
        const availW = (mediaLayer && mediaLayer.clientWidth) || Math.max(0, window.innerWidth - 24);
        if (!interacting && isMobileView && availW > 60) {
          const maxW = Math.max(80, availW - 16);
          if (w > maxW) {
            h = Math.max(60, Math.round(h * (maxW / Math.max(1, w))));
            w = maxW;
          }
          // Desktop photo placed too far right for mobile screen: bring to top-left so it stays reachable
          if (rawX + w > availW + 8 || rawX >= availW - 40) {
            if (snapIdx < 0) snapIdx = mobileSnapCount++;
            const step = Math.min(snapIdx, 5) * 12;
            rawX = 8 + step;
            rawY = 8 + step;
          }
        }
        return { x: Math.max(0, rawX), y: Math.max(0, rawY), w, h };
      };

      let curRect = { x: 24, y: 24, w: 240, h: 180 };
      const place = () => {
        curRect = computeRect();
        const { x, y, w, h } = curRect;
        box.style.left = x + 'px'; box.style.top = y + 'px';
        box.style.width = w + 'px'; box.style.height = h + 'px';
        if (behind) {
          bar.style.left = (x + w - 6) + 'px'; bar.style.top = (y + 6) + 'px';
          if (handle) { handle.style.left = (x + w - 12) + 'px'; handle.style.top = (y + h - 12) + 'px'; }
        }
      };
      place();
      mediaRepositionFns.push(place);

      const selectBox = () => {
        mediaLayer.querySelectorAll('.note-media-item.selected').forEach((el) => { if (el !== box) el.classList.remove('selected'); });
        box.classList.add('selected');
      };

      const startDrag = (ev) => {
        if (locked) return;
        if (ev.button != null && ev.button !== 0) return;
        ev.preventDefault(); ev.stopPropagation();
        selectBox();
        interacting = true;
        const pid = ev.pointerId;
        const startX = ev.clientX, startY = ev.clientY;
        const origX = curRect.x, origY = curRect.y;
        box.classList.add('dragging');
        const capTarget = ev.currentTarget && ev.currentTarget.setPointerCapture ? ev.currentTarget : box;
        if (pid != null && capTarget.setPointerCapture) { try { capTarget.setPointerCapture(pid); } catch (_) {} }
        const onMove = (mv) => {
          if (pid != null && mv.pointerId != null && mv.pointerId !== pid) return;
          mv.preventDefault();
          m.x = Math.max(0, Math.round(origX + (mv.clientX - startX)));
          m.y = Math.max(0, Math.round(origY + (mv.clientY - startY)));
          place();
        };
        const onUp = (up) => {
          if (pid != null && up && up.pointerId != null && up.pointerId !== pid) return;
          interacting = false;
          box.classList.remove('dragging');
          if (pid != null && capTarget.releasePointerCapture) { try { capTarget.releasePointerCapture(pid); } catch (_) {} }
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          autoResize();
          changed();
        };
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      };

      bar.querySelectorAll('[data-mact]').forEach((b) => {
        const act = b.getAttribute('data-mact');
        b.addEventListener('pointerdown', (ev) => {
          if (act === 'move') { startDrag(ev); return; }
          ev.stopPropagation();
          if (behind) ev.preventDefault(); // keep the caret in the text
        });
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (act === 'lock') {
            if (locked) delete m.locked; else m.locked = true;
            renderMedia(note); changed();
          } else if (act === 'front') moveLayer(m, 1);
          else if (act === 'back') moveLayer(m, -1);
          else if (act === 'download') {
            if (!m.dataUrl) return;
            const a = document.createElement('a');
            a.href = m.dataUrl; a.download = m.name || 'photo.png';
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
          } else if (act === 'remove') {
            note.media = note.media.filter((x) => x.id !== m.id);
            renderMedia(note); changed();
          }
        });
      });

      // Drag to move (photos above the text: anywhere on the photo; behind it: the ✥ grip)
      box.addEventListener('pointerdown', (ev) => {
        if (ev.target.closest('.media-toolbar') || (handle && ev.target === handle)) return;
        selectBox();
        if (locked) return;
        startDrag(ev);
      });

      // Drag handle to resize (mouse + touch via Pointer Events)
      if (handle) handle.addEventListener('pointerdown', (ev) => {
        if (ev.button != null && ev.button !== 0) return;
        ev.preventDefault(); ev.stopPropagation();
        selectBox();
        interacting = true;
        const pid = ev.pointerId;
        const startX = ev.clientX, startY = ev.clientY;
        const origW = curRect.w, origH = curRect.h;
        box.classList.add('dragging');
        if (pid != null && handle.setPointerCapture) { try { handle.setPointerCapture(pid); } catch (_) {} }
        const onMove = (mv) => {
          if (pid != null && mv.pointerId != null && mv.pointerId !== pid) return;
          mv.preventDefault();
          m.width = Math.max(80, Math.round(origW + (mv.clientX - startX)));
          m.height = Math.max(60, Math.round(origH + (mv.clientY - startY)));
          place();
        };
        const onUp = (up) => {
          if (pid != null && up && up.pointerId != null && up.pointerId !== pid) return;
          interacting = false;
          box.classList.remove('dragging');
          if (pid != null && handle.releasePointerCapture) { try { handle.releasePointerCapture(pid); } catch (_) {} }
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          autoResize();
          changed();
        };
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });

      if (behind) {
        mediaLayer.appendChild(box);
        mediaLayer.appendChild(bar);
        if (handle) mediaLayer.appendChild(handle);
      } else {
        box.appendChild(bar);
        if (handle) box.appendChild(handle);
        mediaLayer.appendChild(box);
      }
    });
    autoResize();
  }

  // richSrc: optional {content, richHtml, richFor} (a decrypted locked note); defaults to the note itself
  let loadedNoteId = null;
  function loadValue(content, query, note, richSrc) {
    // Reloading the note the user is typing in (background sync): keep the caret, never jump to the top
    const sameNote = !!(note && note.id === loadedNoteId);
    loadedNoteId = note ? note.id : null;
    const keepSel = sameNote && document.activeElement === textarea;
    const selA = textarea.selectionStart, selB = textarea.selectionEnd;
    const nextVal = content || '';
    if (textarea.value !== nextVal) {
      typedLinkEnd = -1;
      textarea.value = nextVal;
      if (keepSel) { const L = nextVal.length; textarea.setSelectionRange(Math.min(selA, L), Math.min(selB, L)); }
    }
    currentQuery = query || ''; activeMatchIdx = 0; lastValueLength = textarea.value.length;
    activeCodeLang = detectCodeLang(note, content);
    activeEncoding = (note && ENCODING_LABELS[note.encoding]) ? note.encoding : 'utf-8';
    const rs = richSrc || note;
    if (global.BN_RICH) {
      if (rs && !activeCodeLang && global.BN_RICH.isRichValid(rs)) global.BN_RICH.show(rs.richHtml);
      else global.BN_RICH.hide();
    }
    renderMedia(note);
    autoResize(); renderMirror(); updateTelemetry(true); updateCaretPosition();
    // Search ‹ arrow moved back into this note: start on its last match
    if (lastMatchOnLoad && currentQuery && matchCount > 0) { activeMatchIdx = matchCount - 1; renderMirror(); }
    lastMatchOnLoad = false;
    if (currentQuery && matchCount > 0) setTimeout(scrollToActiveMatch, 60);
  }

  // Delete a line/block span cleanly (also consuming one trailing or leading newline)
  function deleteTextSpan(start, end) {
    if (!textarea || textarea.readOnly) return;
    const v = String(textarea.value || '').replace(/\r/g, '');
    let s = Math.max(0, Math.min(v.length, Number(start) || 0));
    let e = Math.max(s, Math.min(v.length, Number(end) || s));
    if (e < v.length && v[e] === '\n') e++;
    else if (s > 0 && v[s - 1] === '\n') s--;
    const next = v.slice(0, s) + v.slice(e);
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive() && global.BN_RICH.element);
    if (richOn) {
      if (typeof global.BN_RICH.replaceSpan === 'function') {
        global.BN_RICH.replaceSpan(s, e, '');
      } else {
        textarea.value = next;
        global.BN_RICH.show(global.BN_RICH.plainToHtml(next));
        global.BN_RICH.emit();
      }
    } else {
      textarea.value = next;
      textarea.setSelectionRange(s, s);
      handleInput();
    }
    renderCommandButtons();
  }

  // Return Y-coordinates of each logical line in the editor (for inline drag-and-drop)
  function getLineCoords() {
    if (!textarea) return [];
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive());
    const richEl = richOn ? global.BN_RICH.element : null;
    const raw = String(textarea.value || '').replace(/\r/g, '');
    const lines = raw.split('\n');
    const out = [];

    if (richOn && richEl && editorStage) {
      const sr = editorStage.getBoundingClientRect();
      const rr = richEl.getBoundingClientRect();
      const cs = getComputedStyle(richEl);
      const baseTop = (rr.top - sr.top) + (parseFloat(cs.paddingTop) || 0);
      const defaultLh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 15) * 1.55;
      const rhs = typeof global.BN_RICH.lineHeights === 'function' ? global.BN_RICH.lineHeights() : null;
      if (rhs && rhs.length === lines.length) {
        let y = baseTop;
        for (let i = 0; i < lines.length; i++) {
          const lh = Math.max(12, rhs[i] || defaultLh);
          out.push({ lineIdx: i, y, lh });
          y += lh;
        }
        return out;
      }
      const map = buildRichTextMap(richEl);
      let off = 0;
      for (let i = 0; i < lines.length; i++) {
        let y = i === 0 ? baseTop : (out[i - 1].y + out[i - 1].lh);
        let lh = defaultLh;
        if (lines[i].length > 0) {
          const m = measureRichOffsetFromMap(richEl, map, off);
          if (m && (i === 0 || m.y > out[i - 1].y + 2)) {
            y = m.y;
            lh = m.lh || defaultLh;
          }
        }
        out.push({ lineIdx: i, y, lh });
        off += lines[i].length + 1;
      }
      return out;
    }

    let off = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = measureCaretCoords(off);
      const lh = (m && m.lh) || 22;
      let y = m ? m.y : (i === 0 ? 0 : out[i - 1].y + out[i - 1].lh);
      if (i > 0 && y <= out[i - 1].y + 1) y = out[i - 1].y + out[i - 1].lh;
      out.push({ lineIdx: i, y, lh });
      off += lines[i].length + 1;
    }
    return out;
  }

  // Move a logical line (such as a /timeline command) to another line index
  function moveLineText(fromIdx, toIdx) {
    if (!textarea || textarea.readOnly) return false;
    const lines = String(textarea.value || '').replace(/\r/g, '').split('\n');
    if (fromIdx < 0 || fromIdx >= lines.length) return false;
    const clampedTo = Math.max(0, Math.min(lines.length - 1, Number(toIdx) || 0));
    if (clampedTo === fromIdx) return false;
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive() && global.BN_RICH.element);
    if (richOn && typeof global.BN_RICH.moveLine === 'function') {
      if (global.BN_RICH.moveLine(fromIdx, clampedTo)) {
        renderCommandButtons();
        return true;
      }
    }
    const [moved] = lines.splice(fromIdx, 1);
    lines.splice(clampedTo, 0, moved);
    const next = lines.join('\n');
    textarea.value = next;
    if (richOn) {
      global.BN_RICH.show(global.BN_RICH.plainToHtml(next));
      global.BN_RICH.emit();
    } else {
      handleInput();
    }
    renderCommandButtons();
    return true;
  }

  // Insert/remove ONLY empty lines starting at atIdx. Refuses if any line to remove has content.
  function spliceBlankLines(atIdx, removeCount, insertCount) {
    if (!textarea || textarea.readOnly) return false;
    removeCount = Math.max(0, removeCount | 0); insertCount = Math.max(0, insertCount | 0);
    if (!removeCount && !insertCount) return false;
    const lines = String(textarea.value || '').replace(/\r/g, '').split('\n');
    if (atIdx < 0 || atIdx > lines.length || atIdx + removeCount > lines.length) return false;
    for (let k = atIdx; k < atIdx + removeCount; k++) if (String(lines[k]) !== '') return false;
    const richOn = !!(global.BN_RICH && global.BN_RICH.isActive && global.BN_RICH.isActive() && global.BN_RICH.element);
    if (richOn && typeof global.BN_RICH.spliceBlankLines === 'function') {
      if (global.BN_RICH.spliceBlankLines(atIdx, removeCount, insertCount)) { renderCommandButtons(); return true; }
      return false;
    }
    const add = []; for (let k = 0; k < insertCount; k++) add.push('');
    lines.splice(atIdx, removeCount, ...add);
    textarea.value = lines.join('\n');
    handleInput();
    renderCommandButtons();
    return true;
  }

  // Replace or remove a logical line (works in plain mode and keeps rich mode in sync via caller)
  function replaceLineText(lineIdx, replacement) {
    if (!textarea || textarea.readOnly) return false;
    const lines = String(textarea.value || '').replace(/\r/g, '').split('\n');
    if (lineIdx < 0 || lineIdx >= lines.length) return false;
    if (replacement == null) lines.splice(lineIdx, 1);
    else lines[lineIdx] = String(replacement);
    const next = lines.join('\n');
    textarea.value = next;
    handleInput();
    return true;
  }

  function getTextareaSelectionRect() {
    if (!textarea) return null;
    const a = measureCaretCoords(textarea.selectionStart || 0), b = measureCaretCoords(textarea.selectionEnd || 0);
    const tr = textarea.getBoundingClientRect();
    return { top: tr.top + a.y, bottom: tr.top + b.y + b.lh, left: tr.left + Math.min(a.x, b.x), right: tr.left + Math.max(a.x, b.x) + (a.y === b.y ? 0 : 40), first: a.lh, last: b.lh };
  }
  function isCodeMode() { return !!activeCodeLang; }

  function setEncoding(enc) { activeEncoding = ENCODING_LABELS[enc] ? enc : 'utf-8'; updateTelemetry(); }
  function getEncoding() { return activeEncoding; }

  global.BN_EDITOR = { init, calcText: (x) => { const v = evalCalc(x); return v == null ? '' : formatCalc(v); }, loadValue, setEncoding, getEncoding, ENCODING_LABELS, stepMatch, setMatchIndex, getMatchInfo, selectLastMatchOnNextLoad, renderMedia, setSearchHighlight, autoResize, updateCaretPosition, insertTextAtCursor, insertTextAt, deleteTextSpan, replaceLineText, moveLineText, spliceBlankLines, getLineCoords, refreshLineMetrics, getTextareaSelectionRect, keepCaretClearOfFooter, caretRect, isCodeMode, parseCommandBlocks, parseBlockLine, formatBlockLine, refreshCommandButtons: scheduleCommandButtons, evalCalc };
})(window);
