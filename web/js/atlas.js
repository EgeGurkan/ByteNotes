/* ==========================================================================
   Byte Notes — Second Brain Atlas: every note as a star, linked by its group,
   its tags and the notes it mentions ([[Title]], or a title of two or more
   words written as a whole phrase). Locked notes are never read and never linked to other notes.
   ========================================================================== */
(function (global) {
  'use strict';

  const PALETTE = ['#7aa2f7', '#9ece6a', '#e0af68', '#f7768e', '#bb9af7', '#7dcfff', '#ff9e64', '#73daca', '#a9b1d6', '#f0c674'];
  const NAMED = { red: '#f87171', orange: '#fb923c', yellow: '#facc15', green: '#4ade80', teal: '#2dd4bf', blue: '#60a5fa', purple: '#c084fc', pink: '#f472b6', gray: '#94a3b8' };
  const colorOf = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? c : (NAMED[c] || '');
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a))})`; };
  // Above this many stars the layout is computed more lightly (fewer pair checks per frame)
  const LIGHT_MODE_FROM = 250;
  const THEMES = {
    dark: { bg0: '#141821', bg1: '#07080c', dust: '210,222,245', edge: '170,185,215', label: '#e2e8f0', labelBg: 'rgba(7,8,12,0.62)', hub: '#f1f5f9', muted: '#8391a7', grid: '120,160,220', glowA: 0.42 },
    light: { bg0: '#fbfcfe', bg1: '#e4e9f1', dust: '70,90,130', edge: '80,95,125', label: '#1e293b', labelBg: 'rgba(255,255,255,0.78)', hub: '#ffffff', muted: '#64748b', grid: '60,90,150', glowA: 0.3 }
  };

  let root = null, ctx = null, opts = null, raf = 0, open = false, pal = THEMES.dark;
  let nodes = [], edges = [], byId = new Map(), adj = new Map(), dust = [];
  let cam = { x: 0, y: 0, z: 1 }, W = 0, H = 0, dpr = 1;
  let alpha = 1, hover = null, focus = null, dragNode = null, matches = null;
  let showTags = true, showNames = true, motion = true, startAt = 0, lastFrame = 0;

  // whole-word search ("market" is not found inside "marketing"); letters of every alphabet count as word letters
  const WORD_CH = /[\p{L}\p{N}_]/u;
  function hasWord(text, word) {
    let i = text.indexOf(word);
    while (i >= 0) {
      const before = i > 0 ? text[i - 1] : '', after = text[i + word.length] || '';
      if (!(before && WORD_CH.test(before)) && !(after && WORD_CH.test(after))) return true;
      i = text.indexOf(word, i + 1);
    }
    return false;
  }

  // ---------------- graph ----------------
  function build() {
    const o = opts;
    nodes = []; edges = []; byId = new Map(); adj = new Map();
    const notes = o.getNotes();
    const groups = new Map(), tagMap = new Map();
    const add = (n) => { nodes.push(n); byId.set(n.id, n); adj.set(n.id, new Set()); return n; };
    const link = (a, b, kind) => {
      if (!a || !b || a === b || adj.get(a.id).has(b.id)) return;
      edges.push({ a, b, kind, ph: Math.random(), packet: kind === 'mention' || Math.random() < 0.35 });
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
      const locked = o.isLocked(n);
      const nn = add({ id: 'n:' + n.id, noteId: n.id, kind: 'note', label: (n.title || '').trim() || o.t('untitled'), color: colorOf(n.color) || g.color, locked, group: g });
      link(nn, g, 'group');
      if (locked) return; // a locked note shows only where it lives
      (Array.isArray(n.tags) ? n.tags : []).forEach((tag) => {
        if (!tag || o.isServiceTag(tag)) return;
        const key = String(tag).toLowerCase();
        if (!tagMap.has(key)) tagMap.set(key, add({ id: 't:' + key, kind: 'tag', label: '#' + tag, color: '#94a3b8', count: 0 }));
        const tn = tagMap.get(key); tn.count++;
        link(nn, tn, 'tag');
      });
    });
    // mentions, locked notes on neither side:
    //  - [[Title]] always links
    //  - a title of 2+ words ("İş Bankası") links when it is written as a whole phrase
    //  - a one-word title ("Market", "Info") is an everyday word, so it links only through [[Market]]
    const readable = notes.filter((n) => !o.isLocked(n));
    const untitled = o.t('untitled').toLocaleLowerCase();
    const titled = readable.map((n) => { const t = (n.title || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase(); return { n, t, multi: t.includes(' ') }; })
      .filter((x) => x.t.length >= 4 && x.t !== untitled);
    let budget = 4000;
    for (const a of readable) {
      if (budget <= 0) break;
      const text = String(a.content || '').slice(0, 20000).replace(/[ \t\u00a0]+/g, ' ').toLocaleLowerCase();
      if (!text) continue;
      for (const b of titled) {
        if (b.n === a) continue;
        if (b.multi ? hasWord(text, b.t) : text.includes('[[' + b.t + ']]')) { link(byId.get('n:' + a.id), byId.get('n:' + b.n.id), 'mention'); if (--budget <= 0) break; }
      }
    }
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
      // gentle drift: every star floats on its own small orbit
      n.ph = Math.random() * Math.PI * 2; n.sp = 0.35 + Math.random() * 0.45; n.amp = n.kind === 'group' ? 1.6 : 2.4 + Math.random() * 2.2;
      n.dx = 0; n.dy = 0;
    });
    dust = [];
    const span = R + 700;
    for (let i = 0; i < 460; i++) dust.push({ x: (Math.random() - 0.5) * span * 2, y: (Math.random() - 0.5) * span * 2, a: 0.05 + Math.random() * 0.25, s: Math.random() < 0.1 ? 1.5 : 0.8, ph: Math.random() * 6.28 });
    alpha = 1;
  }

  const visible = (n) => showTags || n.kind !== 'tag';
  const light = () => nodes.length > LIGHT_MODE_FROM;

  function tick() {
    const list = nodes.filter(visible), n = list.length;
    if (!n) return;
    const k = alpha;
    // repulsion; large graphs check half of the pairs per frame, alternating
    const step = light() ? 2 : 1, off = step === 2 ? (tick.f = (tick.f || 0) ^ 1) : 0;
    const cutoff = light() ? 90000 : 160000;
    for (let i = off; i < n; i += step) {
      const a = list[i];
      for (let j = i + 1; j < n; j++) {
        const b = list[j];
        let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy;
        if (d2 > cutoff) continue;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        const f = (a.kind === 'group' || b.kind === 'group' ? 2600 : 900) * k * step / d2;
        const d = Math.sqrt(d2), fx = dx / d * f, fy = dy / d * f;
        a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;
      }
    }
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
  const px = (n) => toScreen(n.x + n.dx, n.y + n.dy);
  const rOf = (n) => Math.max(1.2, n.r * Math.min(1.8, Math.max(0.55, cam.z)));

  function lit(n) {
    if (matches) return matches.has(n.id);
    const f = hover || focus;
    if (!f) return true;
    return n === f || adj.get(f.id).has(n.id);
  }

  function draw(time) {
    const c = ctx, t = time / 1000;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    // background + faint HUD grid
    const bg = c.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * 0.75);
    bg.addColorStop(0, pal.bg0); bg.addColorStop(1, pal.bg1);
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    const gs = 64 * cam.z;
    if (gs > 18) {
      c.strokeStyle = `rgba(${pal.grid},0.045)`; c.lineWidth = 1;
      const ox = ((W / 2 - cam.x * cam.z) % gs + gs) % gs, oy = ((H / 2 - cam.y * cam.z) % gs + gs) % gs;
      c.beginPath();
      for (let x = ox; x < W; x += gs) { c.moveTo(x, 0); c.lineTo(x, H); }
      for (let y = oy; y < H; y += gs) { c.moveTo(0, y); c.lineTo(W, y); }
      c.stroke();
    }
    // slow scan line
    if (motion) {
      const sy = ((t * 38) % (H + 220)) - 110;
      const sg = c.createLinearGradient(0, sy - 90, 0, sy + 90);
      sg.addColorStop(0, `rgba(${pal.grid},0)`); sg.addColorStop(0.5, `rgba(${pal.grid},0.035)`); sg.addColorStop(1, `rgba(${pal.grid},0)`);
      c.fillStyle = sg; c.fillRect(0, sy - 90, W, 180);
    }
    // twinkling dust (slow parallax)
    dust.forEach((d) => {
      const sx = (d.x - cam.x * 0.6) * Math.sqrt(cam.z) + W / 2, sy = (d.y - cam.y * 0.6) * Math.sqrt(cam.z) + H / 2;
      if (sx < -2 || sy < -2 || sx > W + 2 || sy > H + 2) return;
      const a = motion ? d.a * (0.55 + 0.45 * Math.sin(t * 0.9 + d.ph)) : d.a;
      c.fillStyle = `rgba(${pal.dust},${a})`; c.fillRect(sx, sy, d.s, d.s);
    });
    const f = hover || focus;
    const dim = !!(f || matches);
    // edges + travelling light along them
    edges.forEach((e) => {
      if (!visible(e.a) || !visible(e.b)) return;
      const [x1, y1] = px(e.a), [x2, y2] = px(e.b);
      if ((x1 < 0 && x2 < 0) || (y1 < 0 && y2 < 0) || (x1 > W && x2 > W) || (y1 > H && y2 > H)) return;
      const on = dim && lit(e.a) && lit(e.b) && (!f || e.a === f || e.b === f);
      const col = e.a.kind === 'note' ? e.a.color : e.b.color;
      c.strokeStyle = on ? rgba(col, 0.8) : `rgba(${pal.edge},${dim ? 0.05 : e.kind === 'mention' ? 0.3 : 0.14})`;
      c.lineWidth = on ? 1.4 : (e.kind === 'mention' ? 1 : 0.7);
      c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      if (motion && e.packet && (!dim || on)) {
        const p = (t * (e.kind === 'mention' ? 0.22 : 0.14) + e.ph) % 1;
        const qx = x1 + (x2 - x1) * p, qy = y1 + (y2 - y1) * p;
        const g = c.createRadialGradient(qx, qy, 0, qx, qy, 5);
        g.addColorStop(0, rgba(col, on ? 0.95 : 0.7)); g.addColorStop(1, rgba(col, 0));
        c.fillStyle = g; c.beginPath(); c.arc(qx, qy, 5, 0, Math.PI * 2); c.fill();
      }
    });
    // stars
    const order = nodes.filter(visible).sort((a, b) => (a.kind === 'group') - (b.kind === 'group'));
    order.forEach((n) => {
      const [x, y] = px(n);
      if (x < -60 || y < -60 || x > W + 60 || y > H + 60) return;
      const r = rOf(n), on = !dim || lit(n), a = on ? 1 : 0.12;
      const pulse = motion ? 1 + 0.12 * Math.sin(t * 1.6 + n.ph) : 1;
      if (n.kind === 'group' || (on && dim) || n === hover) {
        const gr = r * (n.kind === 'group' ? 4.6 : 3.6) * pulse;
        const g = c.createRadialGradient(x, y, 0, x, y, gr);
        g.addColorStop(0, rgba(n.color, pal.glowA * a)); g.addColorStop(1, rgba(n.color, 0));
        c.fillStyle = g; c.beginPath(); c.arc(x, y, gr, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = n.kind === 'group' ? rgba(pal.hub, 0.97 * a) : rgba(n.color, (n.kind === 'tag' ? 0.6 : 0.95) * a);
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      if (n.kind === 'group') {
        c.strokeStyle = rgba(n.color, 0.95 * a); c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, r + 3, 0, Math.PI * 2); c.stroke();
        // rotating HUD ring: three arcs turning slowly around the group
        const rot = motion ? t * 0.5 + n.ph : n.ph;
        c.strokeStyle = rgba(n.color, 0.55 * a); c.lineWidth = 1.2;
        for (let s = 0; s < 3; s++) { const a0 = rot + s * (Math.PI * 2 / 3); c.beginPath(); c.arc(x, y, r + 9, a0, a0 + 1.2); c.stroke(); }
        c.strokeStyle = rgba(n.color, 0.25 * a); c.lineWidth = 1;
        const rot2 = -rot * 0.7;
        for (let s = 0; s < 6; s++) { const a0 = rot2 + s * (Math.PI / 3); c.beginPath(); c.arc(x, y, r + 15, a0, a0 + 0.35); c.stroke(); }
      } else if (n === hover || (f && n === f)) {
        // target brackets around the hovered star
        const b = r + 7, L = 4;
        c.strokeStyle = rgba(n.color, 0.9); c.lineWidth = 1.3; c.beginPath();
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => { c.moveTo(x + sx * b, y + sy * (b - L)); c.lineTo(x + sx * b, y + sy * b); c.lineTo(x + sx * (b - L), y + sy * b); });
        c.stroke();
      }
      if (n.locked) { c.strokeStyle = rgba(pal.label, 0.55 * a); c.lineWidth = 1; c.setLineDash([2, 2]); c.beginPath(); c.arc(x, y, r + 2.5, 0, Math.PI * 2); c.stroke(); c.setLineDash([]); }
    });
    // labels
    const notesVisible = order.filter((n) => n.kind === 'note');
    const topDeg = notesVisible.map((n) => n.deg).sort((a, b) => b - a)[Math.min(10, Math.max(0, notesVisible.length - 1))] || 99;
    const allNames = notesVisible.length <= 120;
    c.textBaseline = 'middle';
    order.forEach((n) => {
      const [x, y] = px(n);
      if (x < -200 || y < -40 || x > W + 40 || y > H + 40) return;
      const on = !dim || lit(n), r = rOf(n);
      if (n.kind === 'group') {
        c.font = '700 12px ui-monospace, SFMono-Regular, Consolas, monospace';
        c.fillStyle = rgba(pal.label, on ? 0.95 : 0.2);
        c.fillText(String(n.label || '').toLocaleUpperCase(), x + r + 20, y - 6);
        c.font = '500 10px ui-monospace, SFMono-Regular, Consolas, monospace';
        c.fillStyle = rgba(pal.muted, on ? 0.95 : 0.2);
        c.fillText(opts.t('atlasGroupCount', { n: n.count }), x + r + 20, y + 8);
        return;
      }
      const forced = n === hover || (matches && matches.has(n.id)) || (dim && on && f);
      const show = forced || (showNames && (allNames || cam.z > 1.6 || (n.kind === 'note' && n.deg >= topDeg && n.deg > 1 && cam.z > 0.7)));
      if (!show) return;
      c.font = `${n === hover ? 600 : 500} ${n.kind === 'tag' ? 11 : 12}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const text = n.label.length > 42 ? n.label.slice(0, 40) + '…' : n.label;
      const tw = c.measureText(text).width;
      c.globalAlpha = on ? 1 : 0.3;
      c.fillStyle = pal.labelBg; c.fillRect(x + r + 4, y - 8, tw + 8, 16);
      c.fillStyle = n.kind === 'tag' ? pal.muted : pal.label;
      c.fillText(text, x + r + 8, y);
      c.globalAlpha = 1;
    });
  }

  function loop(time) {
    raf = 0;
    if (!open) return;
    if (document.hidden) { raf = requestAnimationFrame(loop); return; }
    // the layout settles; afterwards only the gentle motion runs (about 30 frames a second on big maps)
    if (alpha > 0.02 || dragNode) tick();
    const minGap = light() ? 33 : 16;
    if (time - lastFrame >= minGap) {
      lastFrame = time;
      const t = (time - startAt) / 1000;
      if (motion) nodes.forEach((n) => { if (n === dragNode) { n.dx = 0; n.dy = 0; return; } n.dx = Math.cos(t * n.sp + n.ph) * n.amp; n.dy = Math.sin(t * n.sp * 0.8 + n.ph * 1.3) * n.amp; });
      draw(time - startAt);
    }
    raf = requestAnimationFrame(loop);
  }

  function fit() {
    const list = nodes.filter(visible);
    if (!list.length) { cam = { x: 0, y: 0, z: 1 }; return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach((n) => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); });
    cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2;
    cam.z = Math.max(0.15, Math.min(2.2, Math.min((W - 80) / Math.max(1, x1 - x0), (H - 160) / Math.max(1, y1 - y0))));
  }
  function flyTo(n, z) { cam.x = n.x; cam.y = n.y; if (z) cam.z = Math.max(cam.z, z); }

  function hit(sx, sy) {
    let best = null, bd = Infinity;
    nodes.forEach((n) => {
      if (!visible(n)) return;
      const [x, y] = px(n);
      const d = Math.hypot(x - sx, y - sy);
      const r = Math.max(10, rOf(n) + 7);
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
  }

  function setQuery(q) {
    const s = String(q || '').trim().toLocaleLowerCase();
    matches = s ? new Set(nodes.filter((n) => n.label.toLocaleLowerCase().indexOf(s) >= 0).map((n) => n.id)) : null;
  }

  function legend() {
    const box = root.querySelector('.bn-atlas-legend');
    const esc = opts.escape;
    const gs = nodes.filter((n) => n.kind === 'group').sort((a, b) => b.count - a.count).slice(0, 12);
    box.innerHTML = gs.map((g) => `<button type="button" class="bn-atlas-leg" data-g="${esc(g.id)}"><span style="background:${g.color};color:${g.color}"></span>${esc(g.label)} <em>${g.count}</em></button>`).join('');
    box.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
      const g = byId.get(b.getAttribute('data-g'));
      focus = focus === g ? null : g;
      if (focus) flyTo(g, 1.1);
    }));
  }

  function stats() {
    const notes = nodes.filter((n) => n.kind === 'note').length;
    const links = edges.filter((e) => e.kind === 'mention').length;
    root.querySelector('.bn-atlas-stats').textContent = opts.t('atlasStats', { n: notes, l: links });
  }

  function openAtlas(o) {
    if (open) return;
    opts = o; open = true;
    pal = o.theme === 'light' ? THEMES.light : THEMES.dark;
    motion = o.motion !== false;
    const t = o.t, esc = o.escape;
    root = document.createElement('div');
    root.className = 'bn-atlas' + (o.theme === 'light' ? ' light' : '');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', t('atlasTitle'));
    root.innerHTML =
      `<canvas class="bn-atlas-canvas"></canvas>` +
      `<div class="bn-atlas-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>` +
      `<div class="bn-atlas-top"><div class="bn-atlas-head"><div class="bn-atlas-title" lang="en">${esc(t('atlasTitle'))}</div><div class="bn-atlas-stats"></div></div>` +
      `<input type="search" class="bn-atlas-search" placeholder="${esc(t('atlasSearchPh'))}" aria-label="${esc(t('atlasSearchPh'))}" autocomplete="off" />` +
      `<div class="bn-atlas-tools">` +
      `<button type="button" class="bn-atlas-btn" data-act="names" aria-pressed="true" title="${esc(t('atlasNames'))}" aria-label="${esc(t('atlasNames'))}">Aa</button>` +
      `<button type="button" class="bn-atlas-btn" data-act="tags" aria-pressed="true" title="${esc(t('atlasTags'))}" aria-label="${esc(t('atlasTags'))}">#</button>` +
      `<button type="button" class="bn-atlas-btn" data-act="fit" title="${esc(t('atlasFit'))}" aria-label="${esc(t('atlasFit'))}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>` +
      `<button type="button" class="bn-atlas-btn" data-act="close" title="${esc(t('a11yClose'))}" aria-label="${esc(t('a11yClose'))}"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></div>` +
      `<div class="bn-atlas-legend"></div>` +
      `<div class="bn-atlas-hint">${esc(t('atlasHint'))}</div>` +
      `<div class="bn-atlas-empty" hidden>${esc(t('atlasEmpty'))}</div>`;
    document.body.appendChild(root);
    ctx = root.querySelector('canvas').getContext('2d');
    build();
    root.querySelector('.bn-atlas-empty').hidden = nodes.some((n) => n.kind === 'note');
    // the # button only matters when notes have tags
    root.querySelector('[data-act="tags"]').hidden = !nodes.some((n) => n.kind === 'tag');
    resize();
    legend(); stats();
    for (let i = 0; i < (light() ? 90 : 160); i++) tick();
    fit();
    requestAnimationFrame(() => root && root.classList.add('shown'));
    bind();
    startAt = performance.now(); lastFrame = 0;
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
    if (!open || e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    const s = root.querySelector('.bn-atlas-search');
    if (s.value) { s.value = ''; setQuery(''); } else if (focus) focus = null; else closeAtlas();
  }

  function bind() {
    const cv = root.querySelector('canvas');
    global.addEventListener('resize', resize);
    global.addEventListener('keydown', onKey, true);
    root.querySelector('[data-act="close"]').addEventListener('click', closeAtlas);
    root.querySelector('[data-act="fit"]').addEventListener('click', () => { focus = null; fit(); });
    const namesBtn = root.querySelector('[data-act="names"]');
    namesBtn.addEventListener('click', () => { showNames = !showNames; namesBtn.setAttribute('aria-pressed', String(showNames)); });
    namesBtn.setAttribute('aria-pressed', String(showNames));
    // hiding #tags never shakes the map: the other stars stay where they are
    const tagBtn = root.querySelector('[data-act="tags"]');
    tagBtn.addEventListener('click', () => { showTags = !showTags; tagBtn.setAttribute('aria-pressed', String(showTags)); if (hover && !visible(hover)) hover = null; if (focus && !visible(focus)) focus = null; });
    tagBtn.setAttribute('aria-pressed', String(showTags));
    const search = root.querySelector('.bn-atlas-search');
    search.addEventListener('input', () => setQuery(search.value));
    search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !matches || !matches.size) return;
      e.preventDefault();
      const first = nodes.find((n) => matches.has(n.id) && n.kind === 'note') || byId.get([...matches][0]);
      if (first) { hover = first; flyTo(first, 1.4); }
    });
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
      if (n) dragNode = n;
    });
    cv.addEventListener('pointermove', (e) => {
      const r = cv.getBoundingClientRect();
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [a, b] = [...pts.values()];
        cam.z = Math.max(0.12, Math.min(6, pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, pinch.d)));
        return;
      }
      if (down) {
        const dx = e.clientX - down.x, dy = e.clientY - down.y;
        if (!down.moved && Math.hypot(dx, dy) > 5) { down.moved = true; if (dragNode) alpha = Math.max(alpha, 0.3); }
        if (down.moved) {
          if (dragNode) { const [wx, wy] = toWorld(e.clientX - r.left, e.clientY - r.top); dragNode.x = wx; dragNode.y = wy; alpha = Math.max(alpha, 0.25); }
          else { cam.x = down.cx - dx / cam.z; cam.y = down.cy - dy / cam.z; }
        }
        return;
      }
      if (e.pointerType === 'mouse') {
        const n = hit(e.clientX - r.left, e.clientY - r.top);
        if (n !== hover) { hover = n; cv.style.cursor = n ? 'pointer' : 'grab'; }
      }
    });
    const up = (e) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = null;
      if (!down) { dragNode = null; return; }
      const d = down; down = null;
      const wasNode = dragNode; dragNode = null;
      if (d.moved || Date.now() - d.at > 600) return;
      if (wasNode && wasNode.kind === 'note') {
        if (opts.haptic) opts.haptic();
        const id = wasNode.noteId;
        closeAtlas();
        opts.openNote(id);
      } else if (wasNode) {
        focus = focus === wasNode ? null : wasNode;
        if (focus) flyTo(wasNode, 1.1);
      } else if (e.pointerType !== 'mouse') {
        hover = null; focus = null;
      }
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !down) hover = null; });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const [wx, wy] = toWorld(sx, sy);
      cam.z = Math.max(0.12, Math.min(6, cam.z * Math.exp(-e.deltaY * 0.0015)));
      cam.x = wx - (sx - W / 2) / cam.z; cam.y = wy - (sy - H / 2) / cam.z;
    }, { passive: false });
  }

  global.BN_ATLAS = { open: openAtlas, close: closeAtlas, isOpen: () => open, _hasWord: hasWord };
})(window);
