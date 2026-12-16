/* ==========================================================================
   Byte Notes — Second Brain Atlas: every note as a star, linked by its group,
   its tags and the notes it mentions ([[Title]] or the other note's title)
   ========================================================================== */
(function (global) {
  'use strict';

  const PALETTE = ['#7aa2f7', '#9ece6a', '#e0af68', '#f7768e', '#bb9af7', '#7dcfff', '#ff9e64', '#73daca', '#c0caf5', '#f0c674'];
  const NAMED = { red: '#f87171', orange: '#fb923c', yellow: '#facc15', green: '#4ade80', teal: '#2dd4bf', blue: '#60a5fa', purple: '#c084fc', pink: '#f472b6', gray: '#cbd5e1' };
  const colorOf = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? c : (NAMED[c] || '');
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

  let root = null, ctx = null, opts = null, raf = 0, open = false;
  let nodes = [], edges = [], byId = new Map(), adj = new Map(), dust = [];
  let cam = { x: 0, y: 0, z: 1 }, W = 0, H = 0, dpr = 1;
  let alpha = 1, hover = null, focus = null, dragNode = null, query = '', matches = null, showTags = true;
  let needDraw = true;

  // ---------------- graph ----------------
  function build() {
    const o = opts;
    nodes = []; edges = []; byId = new Map(); adj = new Map();
    const notes = o.getNotes();
    const groups = new Map();
    const tagMap = new Map();
    const add = (n) => { nodes.push(n); byId.set(n.id, n); adj.set(n.id, new Set()); return n; };
    const link = (a, b, kind) => {
      if (!a || !b || a === b || adj.get(a.id).has(b.id)) return;
      edges.push({ a, b, kind });
      adj.get(a.id).add(b.id); adj.get(b.id).add(a.id);
    };
    let gi = 0;
    notes.forEach((n) => {
      const gid = n.groupId || '_';
      if (!groups.has(gid)) {
        const g = o.getGroup(gid);
        groups.set(gid, add({ id: 'g:' + gid, kind: 'group', label: o.groupLabel(g), color: colorOf(g && g.color) || PALETTE[gi++ % PALETTE.length], count: 0 }));
      }
    });
    notes.forEach((n) => {
      const g = groups.get(n.groupId || '_');
      g.count++;
      const nn = add({ id: 'n:' + n.id, noteId: n.id, kind: 'note', label: (n.title || '').trim() || o.t('untitled'), color: colorOf(n.color) || g.color, locked: o.isLocked(n), group: g });
      link(nn, g, 'group');
      (Array.isArray(n.tags) ? n.tags : []).forEach((tag) => {
        if (!tag || o.isServiceTag(tag)) return;
        const key = String(tag).toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, add({ id: 't:' + key, kind: 'tag', label: '#' + tag, color: '#94a3b8', count: 0 }));
        const tn = tagMap.get(key); tn.count++;
        link(nn, tn, 'tag');
      });
    });
    // mentions: [[Title]] or another note's title (4+ letters) in the text; locked notes are never read
    const titled = notes.map((n) => ({ n, t: (n.title || '').trim().toLowerCase() })).filter((x) => x.t.length >= 4 && x.t !== o.t('untitled').toLowerCase());
    let budget = 4000;
    for (const a of notes) {
      if (budget <= 0) break;
      if (o.isLocked(a)) continue;
      const text = String(a.content || '').slice(0, 20000).toLowerCase();
      if (!text) continue;
      for (const b of titled) {
        if (b.n === a) continue;
        if (text.indexOf(b.t) >= 0) { link(byId.get('n:' + a.id), byId.get('n:' + b.n.id), 'mention'); if (--budget <= 0) break; }
      }
    }
    // degree-based size; groups placed on a ring, their notes around them
    const gList = nodes.filter((x) => x.kind === 'group');
    const R = 140 + gList.length * 55;
    gList.forEach((g, i) => { const a = (i / Math.max(1, gList.length)) * Math.PI * 2; g.x = Math.cos(a) * R; g.y = Math.sin(a) * R; });
    nodes.forEach((n) => {
      const deg = adj.get(n.id).size;
      n.deg = deg;
      n.r = n.kind === 'group' ? 7 + Math.min(10, Math.sqrt(n.count) * 1.6) : n.kind === 'tag' ? 3.2 + Math.min(4, Math.sqrt(n.count)) : 2.6 + Math.min(6, Math.sqrt(deg) * 1.1);
      if (n.x == null) {
        const anchor = n.group || gList[0] || { x: 0, y: 0 };
        const a = Math.random() * Math.PI * 2, d = 30 + Math.random() * 90;
        n.x = anchor.x + Math.cos(a) * d; n.y = anchor.y + Math.sin(a) * d;
      }
      n.vx = 0; n.vy = 0;
    });
    // faint star dust behind the graph
    dust = [];
    const span = R + 600;
    for (let i = 0; i < 420; i++) dust.push({ x: (Math.random() - 0.5) * span * 2, y: (Math.random() - 0.5) * span * 2, a: 0.05 + Math.random() * 0.22, s: Math.random() < 0.1 ? 1.4 : 0.8 });
    alpha = 1;
  }

  function visible(n) { return showTags || n.kind !== 'tag'; }

  function tick() {
    const list = nodes.filter(visible), n = list.length;
    if (!n) return;
    const k = alpha;
    // repulsion (every pair; large graphs alternate halves per frame)
    const step = n > 900 ? 2 : 1, off = step === 2 ? (tick.f = (tick.f || 0) ^ 1) : 0;
    for (let i = off; i < n; i += step) {
      const a = list[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const f = (a.kind === 'group' || b.kind === 'group' ? 2600 : 900) * k * step / d2;
        const d = Math.sqrt(d2), fx = dx / d * f, fy = dy / d * f;
        a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
      }
    }
    // springs
    edges.forEach((e) => {
      if (!visible(e.a) || !visible(e.b)) return;
      const rest = e.kind === 'group' ? 70 : e.kind === 'tag' ? 95 : 120;
      const s = e.kind === 'mention' ? 0.02 : 0.045;
      const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - rest) * s * k, fx = dx / d * f, fy = dy / d * f;
      e.a.vx += fx; e.a.vy += fy; e.b.vx -= fx; e.b.vy -= fy;
    });
    list.forEach((p) => {
      p.vx -= p.x * 0.0025 * k; p.vy -= p.y * 0.0025 * k;
      if (p === dragNode) { p.vx = 0; p.vy = 0; return; }
      p.vx *= 0.82; p.vy *= 0.82;
      const v = Math.hypot(p.vx, p.vy); if (v > 24) { p.vx *= 24 / v; p.vy *= 24 / v; }
      p.x += p.vx; p.y += p.vy;
    });
    alpha = Math.max(0, alpha * 0.985 - 0.0005);
  }

  // ---------------- drawing ----------------
  const toScreen = (x, y) => [(x - cam.x) * cam.z + W / 2, (y - cam.y) * cam.z + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.z + cam.x, (sy - H / 2) / cam.z + cam.y];

  function lit(n) {
    if (matches) return matches.has(n.id);
    const f = hover || focus;
    if (!f) return true;
    return n === f || adj.get(f.id).has(n.id);
  }

  function draw() {
    const c = ctx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
    bg.addColorStop(0, '#15171f'); bg.addColorStop(1, '#08090d');
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    // dust (slow parallax)
    dust.forEach((d) => {
      const sx = (d.x - cam.x * 0.6) * Math.sqrt(cam.z) + W / 2, sy = (d.y - cam.y * 0.6) * Math.sqrt(cam.z) + H / 2;
      if (sx < -2 || sy < -2 || sx > W + 2 || sy > H + 2) return;
      c.fillStyle = `rgba(210,220,240,${d.a})`; c.fillRect(sx, sy, d.s, d.s);
    });
    const dim = !!(hover || focus || matches);
    // edges
    c.lineWidth = 1;
    edges.forEach((e) => {
      if (!visible(e.a) || !visible(e.b)) return;
      const [x1, y1] = toScreen(e.a.x, e.a.y), [x2, y2] = toScreen(e.b.x, e.b.y);
      if ((x1 < 0 && x2 < 0) || (y1 < 0 && y2 < 0) || (x1 > W && x2 > W) || (y1 > H && y2 > H)) return;
      const on = dim && lit(e.a) && lit(e.b) && (!(hover || focus) || e.a === (hover || focus) || e.b === (hover || focus));
      c.strokeStyle = on ? rgba(e.a.kind === 'note' ? e.a.color : e.b.color, 0.75) : `rgba(190,200,220,${dim ? 0.04 : e.kind === 'mention' ? 0.22 : 0.11})`;
      c.lineWidth = on ? 1.4 : (e.kind === 'mention' ? 0.9 : 0.7);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
    });
    // nodes
    const order = nodes.filter(visible).sort((a, b) => (a.kind === 'group') - (b.kind === 'group'));
    order.forEach((n) => {
      const [x, y] = toScreen(n.x, n.y);
      const r = Math.max(1.2, n.r * Math.min(1.8, Math.max(0.55, cam.z)));
      if (x < -40 || y < -40 || x > W + 40 || y > H + 40) return;
      const on = !dim || lit(n);
      const a = on ? 1 : 0.12;
      if (n.kind === 'group' || (on && dim) || n === hover) {
        const g = c.createRadialGradient(x, y, 0, x, y, r * 4.2);
        g.addColorStop(0, rgba(n.color, 0.42 * a)); g.addColorStop(1, rgba(n.color, 0));
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 4.2, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = n.kind === 'group' ? rgba('#f1f5f9', 0.95 * a) : rgba(n.color, (n.kind === 'tag' ? 0.55 : 0.92) * a);
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      if (n.kind === 'group') { c.strokeStyle = rgba(n.color, 0.9 * a); c.lineWidth = 2; c.beginPath(); c.arc(x, y, r + 3, 0, Math.PI * 2); c.stroke(); }
      if (n.locked) { c.strokeStyle = `rgba(241,245,249,${0.6 * a})`; c.lineWidth = 1; c.beginPath(); c.arc(x, y, r + 2, 0, Math.PI * 2); c.stroke(); }
    });
    // labels: groups always; notes when zoomed in, well linked, hovered or found
    const topDeg = order.filter((n) => n.kind === 'note').map((n) => n.deg).sort((a, b) => b - a)[Math.min(10, Math.max(0, order.length - 1))] || 99;
    c.textBaseline = 'middle';
    order.forEach((n) => {
      const [x, y] = toScreen(n.x, n.y);
      if (x < -200 || y < -40 || x > W + 40 || y > H + 40) return;
      const on = !dim || lit(n);
      const r = Math.max(1.2, n.r * Math.min(1.8, Math.max(0.55, cam.z)));
      if (n.kind === 'group') {
        c.font = '700 12px ui-monospace, SFMono-Regular, Consolas, monospace';
        c.fillStyle = `rgba(241,245,249,${on ? 0.95 : 0.2})`;
        const label = String(n.label || '').toLocaleUpperCase();
        c.fillText(label, x + r + 8, y - 6);
        c.font = '500 10px ui-monospace, SFMono-Regular, Consolas, monospace';
        c.fillStyle = `rgba(148,163,184,${on ? 0.9 : 0.15})`;
        c.fillText(opts.t('atlasGroupCount', { n: n.count }), x + r + 8, y + 8);
        return;
      }
      const show = n === hover || (matches && matches.has(n.id)) || (dim && on && (hover || focus)) || cam.z > 1.6 || (n.kind === 'note' && n.deg >= topDeg && n.deg > 1 && cam.z > 0.7);
      if (!show) return;
      c.font = `${n === hover ? 600 : 500} ${n.kind === 'tag' ? 11 : 12}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const text = n.label.length > 42 ? n.label.slice(0, 40) + '…' : n.label;
      const tw = c.measureText(text).width;
      c.fillStyle = `rgba(8,9,13,${on ? 0.62 : 0.2})`;
      c.fillRect(x + r + 4, y - 8, tw + 8, 16);
      c.fillStyle = n.kind === 'tag' ? `rgba(148,163,184,${on ? 0.95 : 0.3})` : `rgba(226,232,240,${on ? 0.96 : 0.3})`;
      c.fillText(text, x + r + 8, y);
    });
  }

  function loop() {
    raf = 0;
    if (!open) return;
    const moving = alpha > 0.02 || dragNode;
    if (moving) tick();
    if (moving || needDraw) { draw(); needDraw = false; }
    raf = requestAnimationFrame(loop);
  }
  const redraw = () => { needDraw = true; };

  function fit() {
    const list = nodes.filter(visible);
    if (!list.length) { cam = { x: 0, y: 0, z: 1 }; redraw(); return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
    cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2;
    cam.z = Math.max(0.15, Math.min(2.2, Math.min((W - 80) / Math.max(1, x1 - x0), (H - 140) / Math.max(1, y1 - y0))));
    redraw();
  }
  function flyTo(n, z) { cam.x = n.x; cam.y = n.y; if (z) cam.z = Math.max(cam.z, z); redraw(); }

  function hit(sx, sy) {
    const [wx, wy] = toWorld(sx, sy);
    let best = null, bd = Infinity;
    nodes.forEach((n) => {
      if (!visible(n)) return;
      const d = Math.hypot(n.x - wx, n.y - wy) * cam.z;
      const r = Math.max(9, n.r * Math.min(1.8, Math.max(0.55, cam.z)) + 6);
      if (d < r && d < bd) { bd = d; best = n; }
    });
    return best;
  }

  // ---------------- UI ----------------
  function resize() {
    if (!root) return;
    const cv = root.querySelector('canvas');
    dpr = Math.min(2, global.devicePixelRatio || 1);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    redraw();
  }

  function setQuery(q) {
    query = String(q || '').trim().toLocaleLowerCase();
    if (!query) { matches = null; redraw(); return; }
    matches = new Set(nodes.filter((n) => n.label.toLocaleLowerCase().indexOf(query) >= 0).map((n) => n.id));
    redraw();
  }

  function legend() {
    const box = root.querySelector('.bn-atlas-legend');
    const esc = opts.escape;
    const gs = nodes.filter((n) => n.kind === 'group').sort((a, b) => b.count - a.count).slice(0, 12);
    box.innerHTML = gs.map((g) => `<button type="button" class="bn-atlas-leg" data-g="${esc(g.id)}"><span style="background:${g.color}"></span>${esc(g.label)} <em>${g.count}</em></button>`).join('');
    box.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
      const g = byId.get(b.getAttribute('data-g'));
      focus = focus === g ? null : g;
      if (focus) flyTo(g, 1.1);
      redraw();
    }));
  }

  function stats() {
    const notes = nodes.filter((n) => n.kind === 'note').length;
    const links = edges.filter((e) => e.kind === 'mention').length;
    root.querySelector('.bn-atlas-stats').textContent = opts.t('atlasStats', { n: notes, l: links });
  }

  function openAtlas(o) {
    opts = o;
    if (open) return;
    open = true;
    const t = o.t, esc = o.escape;
    root = document.createElement('div');
    root.className = 'bn-atlas';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', t('atlasTitle'));
    root.innerHTML =
      `<canvas class="bn-atlas-canvas"></canvas>` +
      `<div class="bn-atlas-top"><div class="bn-atlas-head"><div class="bn-atlas-title">${esc(t('atlasTitle'))}</div><div class="bn-atlas-stats"></div></div>` +
      `<input type="search" class="bn-atlas-search" placeholder="${esc(t('atlasSearchPh'))}" aria-label="${esc(t('atlasSearchPh'))}" autocomplete="off" />` +
      `<div class="bn-atlas-tools">` +
      `<button type="button" class="bn-atlas-btn" data-act="tags" aria-pressed="true" title="${esc(t('atlasTags'))}" aria-label="${esc(t('atlasTags'))}">#</button>` +
      `<button type="button" class="bn-atlas-btn" data-act="fit" title="${esc(t('atlasFit'))}" aria-label="${esc(t('atlasFit'))}">⤢</button>` +
      `<button type="button" class="bn-atlas-btn" data-act="close" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}">✕</button></div></div>` +
      `<div class="bn-atlas-legend"></div>` +
      `<div class="bn-atlas-hint">${esc(t('atlasHint'))}</div>` +
      `<div class="bn-atlas-empty" hidden>${esc(t('atlasEmpty'))}</div>`;
    document.body.appendChild(root);
    ctx = root.querySelector('canvas').getContext('2d');
    build();
    root.querySelector('.bn-atlas-empty').hidden = nodes.some((n) => n.kind === 'note');
    resize();
    legend(); stats();
    // settle the layout a little before the first frame, then fit
    for (let i = 0; i < 160; i++) tick();
    fit();
    requestAnimationFrame(() => root && root.classList.add('shown'));
    bind();
    raf = requestAnimationFrame(loop);
  }

  function closeAtlas() {
    if (!open) return;
    open = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    global.removeEventListener('resize', resize);
    global.removeEventListener('keydown', onKey, true);
    const r = root; root = null;
    if (r) { r.classList.remove('shown'); setTimeout(() => r.remove(), 180); }
    nodes = []; edges = []; byId = new Map(); adj = new Map(); hover = null; focus = null; matches = null; dragNode = null;
  }

  function onKey(e) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      const s = root.querySelector('.bn-atlas-search');
      if (s.value) { s.value = ''; setQuery(''); } else if (focus) { focus = null; redraw(); } else closeAtlas();
    }
  }

  function bind() {
    const cv = root.querySelector('canvas');
    global.addEventListener('resize', resize);
    global.addEventListener('keydown', onKey, true);
    root.querySelector('[data-act="close"]').addEventListener('click', closeAtlas);
    root.querySelector('[data-act="fit"]').addEventListener('click', () => { focus = null; fit(); });
    const tagBtn = root.querySelector('[data-act="tags"]');
    tagBtn.addEventListener('click', () => { showTags = !showTags; tagBtn.setAttribute('aria-pressed', String(showTags)); alpha = Math.max(alpha, 0.4); redraw(); });
    tagBtn.setAttribute('aria-pressed', String(showTags));
    const search = root.querySelector('.bn-atlas-search');
    search.addEventListener('input', () => setQuery(search.value));
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !matches || !matches.size) return;
      e.preventDefault();
      const first = nodes.find((n) => matches.has(n.id) && n.kind === 'note') || byId.get([...matches][0]);
      if (first) { hover = first; flyTo(first, 1.4); }
    });
    // pointer: drag a star, pan the sky, pinch / wheel to zoom, tap a note to open it
    const pts = new Map();
    let down = null, pinch = null;
    cv.addEventListener('pointerdown', (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z };
        dragNode = null; down = null; return;
      }
      const r = cv.getBoundingClientRect();
      const n = hit(e.clientX - r.left, e.clientY - r.top);
      down = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, node: n, moved: false, at: Date.now() };
      if (n) { dragNode = n; alpha = Math.max(alpha, 0.3); }
    });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        cam.z = Math.max(0.12, Math.min(6, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)));
        redraw(); return;
      }
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 5) down.moved = true;
        if (down.moved) {
          if (dragNode) { const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top); dragNode.x = wx; dragNode.y = wy; alpha = Math.max(alpha, 0.25); }
          else { cam.x = down.cx - dx / cam.z; cam.y = down.cy - dy / cam.z; }
          redraw();
        }
        return;
      }
      if (e.pointerType === 'mouse') {
        const n = hit(e.clientX - r.left, e.clientY - r.top);
        if (n !== hover) { hover = n; cv.style.cursor = n ? 'pointer' : 'grab'; redraw(); }
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!down) { dragNode = null; return; }
      const d = down; down = null;
      const wasNode = dragNode; dragNode = null;
      if (d.moved || Date.now() - d.at > 600) return;
      // a tap
      if (wasNode && wasNode.kind === 'note') {
        if (opts.haptic) opts.haptic();
        const id = wasNode.noteId;
        closeAtlas();
        opts.openNote(id);
      } else if (wasNode) {
        focus = focus === wasNode ? null : wasNode;
        if (focus) flyTo(wasNode, 1.1);
        redraw();
      } else if (e.pointerType !== 'mouse') {
        hover = null; focus = null; redraw();
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !down) { hover = null; redraw(); } });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const [wx, wy] = toWorld(sx, sy);
      cam.z = Math.max(0.12, Math.min(6, cam.z * Math.exp(-e.deltaY * 0.0015)));
      cam.x = wx - (sx - W / 2) / cam.z; cam.y = wy - (sy - H / 2) / cam.z;
      redraw();
    }, { passive: false });
  }

  global.BN_ATLAS = { open: openAtlas, close: closeAtlas, isOpen: () => open };
})(window);
