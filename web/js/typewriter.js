/* ==========================================================================
   Byte Notes — Typing sounds and typewriter mode
   Sounds: every key pressed in a note plays a short clip of the chosen pack (typesounds.js).
   Typewriter mode: the line being written stays on a fixed rail in the lower part of the page and the paper
   moves up; a small carriage follows the caret and lights the page above it.
   Both are off by default (Settings > General); a note can have its own choice (Style This Note).
   ========================================================================== */
(function (global) {
  'use strict';

  const S = () => global.BN_STORAGE;
  const $ = (id) => document.getElementById(id);

  // ---- Typing sounds ------------------------------------------------------------------------------
  // typeSound values: 'auto' (only typewriter mode has a sound), 'off', or a pack id
  const TYPEWRITERS = ['tw-soft', 'tw-classic', 'tw-remington', 'tw-electric'];
  const KEYBOARDS = ['mx-black', 'mx-blue', 'mx-brown', 'mx-red', 'frost', 'ruby', 'chestnut', 'midnight', 'alpine', 'akko'];
  const isPack = (id) => TYPEWRITERS.includes(id) || KEYBOARDS.includes(id);
  const MODE_PACK = 'tw-soft';
  const IDLE_MS = 20000;

  let ctx = null, idleTimer = 0, lastPick = -1, voices = 0;
  const decoded = {}; // pack id -> Promise of { k: [{ buf, at }], s, e, b, r }

  function audio() {
    if (!ctx) {
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (_) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (ctx && ctx.state === 'running' && !voices) ctx.suspend().catch(() => {}); }, IDLE_MS);
    return ctx;
  }
  function decodeClip(c, b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Promise((ok, no) => { const p = c.decodeAudioData(bytes.buffer, ok, no); if (p && p.catch) p.catch(no); }).then((buf) => {
      // MP3 adds a short silence in front: skip it, so the sound comes with the key and not after it
      const d = buf.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; }
      let i = 0;
      while (i < d.length && Math.abs(d[i]) < peak * 0.04) i++;
      return { buf, at: Math.max(0, i / buf.sampleRate - 0.001) };
    });
  }
  function loadPack(id) {
    const src = global.BN_TYPE_SOUNDS && global.BN_TYPE_SOUNDS[id], c = audio();
    if (!src || !c) return Promise.resolve(null);
    if (!decoded[id]) {
      decoded[id] = Promise.all(Object.keys(src).map((k) => Promise.all(src[k].map((x) => decodeClip(c, x))).then((list) => [k, list])))
        .then((all) => { const o = {}; all.forEach(([k, list]) => { o[k] = list; }); decoded[id].ready = o; return o; })
        .catch(() => { delete decoded[id]; return null; });
    }
    return decoded[id];
  }
  function fire(set, kind, level) {
    if (!set || !ctx || voices > 24) return;
    const list = set[kind] || (kind === 'r' ? null : set.k);
    if (!list || !list.length) return;
    let i = Math.floor(Math.random() * list.length);
    if (kind === 'k' && list.length > 1 && i === lastPick) i = (i + 1) % list.length;
    if (kind === 'k') lastPick = i;
    const vol = Math.min(1, Math.max(0, Number(S().getState().settings.typeSoundVolume)));
    const n = ctx.createBufferSource(), g = ctx.createGain();
    n.buffer = list[i].buf;
    n.playbackRate.value = 0.97 + Math.random() * 0.06;
    g.gain.value = (isFinite(vol) ? vol : 0.6) * (level || 1) * (0.88 + Math.random() * 0.12);
    n.connect(g); g.connect(ctx.destination);
    voices++;
    n.onended = () => { voices--; n.disconnect(); g.disconnect(); };
    n.start(0, list[i].at);
  }
  function play(id, kind, level) {
    if (!isPack(id)) return;
    const c = audio();
    if (!c) return;
    const p = loadPack(id), at = performance.now();
    if (p.ready && c.state === 'running') { fire(p.ready, kind, level); return; }
    // First key after a pause: the clips are read / the sound output wakes up; a late sound is dropped
    Promise.all([p, c.state === 'running' ? null : c.resume().catch(() => {})]).then(([set]) => { if (performance.now() - at < 350) fire(set, kind, level); });
  }
  // The pack of the open note: its own choice, else the general one
  function currentPack() {
    const eff = S().getEffectiveStyle();
    if (isPack(eff.typeSound)) return eff.typeSound;
    return eff.typeSound !== 'off' && eff.typewriter ? MODE_PACK : '';
  }

  // ---- Keys ----------------------------------------------------------------------------------------
  let lastKeyAt = -1e9, lastSoftAt = -1e9;
  const held = new Set(); // keys that made a sound on the way down
  const SILENT = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|Fn|FnLock|Escape|Dead|Process|Unidentified|ContextMenu|PrintScreen|Pause|F\d+|Audio.*|Media.*|Launch.*|Browser.*)$/;
  function writingIn(el) {
    if (!el || !el.closest || !el.closest('#editorScroll')) return false;
    if (document.body.classList.contains('note-edit-protected')) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.disabled;
    return el.tagName === 'INPUT' && !el.readOnly && !el.disabled && !/^(checkbox|radio|range|color|file|button|submit)$/i.test(el.type);
  }
  function stroke(kind, level) {
    const pack = currentPack();
    if (pack) play(pack, kind, level);
    if (modeOn) strike(kind);
  }
  function onKeyDown(e) {
    if (!e.isTrusted && !global.__BN_TYPE_TEST) return;
    if (e.isComposing || e.keyCode === 229 || !e.key || SILENT.test(e.key) || !writingIn(e.target)) return;
    const altGr = e.getModifierState && e.getModifierState('AltGraph');
    if ((e.ctrlKey || e.metaKey || e.altKey) && !(altGr && e.key.length === 1)) return;
    lastKeyAt = performance.now();
    held.add(e.code || e.key);
    if (e.key === 'Enter') stroke('e');
    else if (e.key === ' ') stroke('s');
    else if (e.key === 'Backspace' || e.key === 'Delete') stroke('b');
    else if (e.key.length === 1) stroke('k');
    else stroke('k', 0.6); // arrows, Tab, Home …
  }
  function onKeyUp(e) {
    if (!held.delete(e.code || e.key) || performance.now() - lastKeyAt > 1500 || !writingIn(e.target)) return;
    const pack = currentPack();
    if (pack && KEYBOARDS.includes(pack)) play(pack, 'r');
  }
  // Phone keyboards send no usable key events: the text change itself is the key press
  function onInput(e) {
    const now = performance.now();
    if (now - lastKeyAt < 90 || now - lastSoftAt < 25 || !writingIn(e.target)) return;
    const it = String(e.inputType || '');
    let kind = '';
    if (it === 'insertText' || it === 'insertCompositionText') kind = /\s$/.test(String(e.data || '')) ? 's' : 'k';
    else if (it === 'insertParagraph' || it === 'insertLineBreak') kind = 'e';
    else if (/^deleteContent(Backward|Forward)$/.test(it)) kind = 'b';
    if (!kind) return;
    lastSoftAt = now;
    stroke(kind);
  }

  // ---- Typewriter mode -----------------------------------------------------------------------------
  let modeOn = false, layer = null, machine = null, carriage = null, beam = null, bar = null;
  let railY = 0, carX = 0, padTop = 0, alignedTop = -1, animRaf = 0, animating = false, pointerDown = false, mousePick = false, lastUserAt = -1e9, followRaf = 0, glideUntil = 0;
  const GAP = 9; // px between the bottom of the written line and the rail
  const still = () => document.body.classList.contains('anim-off');

  function ensureLayer() {
    if (layer) return;
    const pane = $('canvasPane');
    layer = document.createElement('div');
    layer.className = 'tw-light'; layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '<div class="tw-dim"></div><div class="tw-beam"><canvas width="560" height="260"></canvas></div>';
    machine = document.createElement('div');
    machine.className = 'tw-machine'; machine.setAttribute('aria-hidden', 'true');
    machine.innerHTML = '<div class="tw-bed"></div><div class="tw-rail"></div><div class="tw-carriage"><i class="tw-bar"></i><span class="tw-body"><b></b><b></b><b></b></span></div>';
    const sc = $('editorScroll');
    pane.insertBefore(layer, sc);
    pane.insertBefore(machine, sc.nextSibling);
    beam = layer.querySelector('.tw-beam'); carriage = machine.querySelector('.tw-carriage'); bar = machine.querySelector('.tw-bar');
  }
  // ---- The light -----------------------------------------------------------------------------------
  // lampColor: 'warm' (default) or '#rrggbb'. A fan from the carriage up and to the left. It is painted once per
  // colour: sharp at the lamp, softer the farther it gets, with a round end; fine noise keeps it free of rings.
  const LAMPS = ['warm', '#ffb060', '#fff6ea', '#d9e8ff', '#8cc4ff', '#9aefbd', '#ffb0cd', '#cbb2ff'];
  let beamTone = '';
  function paintBeam(color, dark) {
    const tone = color + (dark ? '|dark' : '|light');
    if (!beam || beamTone === tone) return;
    const cv = beam.querySelector('canvas'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
    if (!g) return;
    beamTone = tone;
    const warm = color === 'warm', hex = warm ? (dark ? 'ffcf8a' : 'ffe7ae') : color.slice(1);
    const base = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const mix = (c, to, k) => c.map((v, i) => v + (to[i] - v) * k);
    const near = warm ? (dark ? [255, 224, 164] : [255, 246, 200]) : mix(base, [255, 255, 255], 0.38);
    const far = warm ? (dark ? [255, 196, 140] : [255, 226, 204]) : mix(base, [255, 255, 255], 0.16);
    $('canvasPane').style.setProperty('--tw-lamp', 'rgb(' + base.join(',') + ')');
    const soft = (v) => { const k = Math.min(1, Math.max(0, v)); return k * k * k * (k * (k * 6 - 15) + 10); };
    const top = dark ? 0.40 : 0.97;
    const img = g.createImageData(W, H), px = img.data;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = ((i + 0.5) / W - 0.5) * 2, y = 1 - (j + 0.5) / H, d = Math.sqrt(x * x + y * y);
        if (d >= 1) continue;
        const deg = Math.atan2(x * 1.08, y) * 180 / Math.PI, wl = 3 + 13 * d, wr = 3 + 21 * d;
        const cone = soft((deg + 80 + wl) / (2 * wl)) * soft((42 + wr - deg) / (2 * wr));
        const alpha = cone * (1 - soft(Math.pow(d, dark ? 1 : 1.45))) * top * 255 + Math.random() - 0.5;
        if (alpha <= 0.5) continue;
        const o = (j * W + i) * 4, k = soft(d * 1.15);
        for (let c = 0; c < 3; c++) px[o + c] = near[c] + (k < 0.5 ? (base[c] - near[c]) * k * 2 : (base[c] - near[c]) + (far[c] - base[c]) * (k * 2 - 1));
        px[o + 3] = alpha;
      }
    }
    g.putImageData(img, 0, 0);
  }
  // Large notes scroll inside the text box itself (not the page): no rail there
  const tooLarge = () => { const ta = $('noteContentInput'); return !!(ta && ta.offsetParent && ta.style.overflowY === 'auto'); };

  // Called whenever the look of the canvas or the open note changes
  function apply() {
    const pane = $('canvasPane'), sc = $('editorScroll');
    if (!pane || !sc) return;
    const want = !!S().getEffectiveStyle().typewriter && !!sc.offsetParent && !tooLarge();
    if (!want) {
      if (!modeOn) return;
      modeOn = false;
      cancelAnimationFrame(animRaf); animating = false;
      const top = sc.scrollTop, had = padTop;
      pane.classList.remove('typewriter-on', 'tw-away', 'tw-dark');
      padTop = 0;
      sc.scrollTop = Math.max(0, top - had);
      return;
    }
    const fresh = !modeOn;
    ensureLayer();
    modeOn = true;
    pane.classList.add('typewriter-on');
    const m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(getComputedStyle($('noteTitleInput')).color) || [];
    const ink = getComputedStyle(pane).getPropertyValue('--canvas-text').trim();
    const probe = m.length ? (Number(m[1]) * 3 + Number(m[2]) * 6 + Number(m[3])) / 10 : 0;
    pane.classList.toggle('tw-dark', /^#[c-f]/i.test(ink) || /^rgba?\(2[0-5]\d/.test(ink) || (!ink && probe > 150));
    paintBeam(S().getEffectiveStyle().lampColor, pane.classList.contains('tw-dark'));
    layout(fresh);
  }

  function layout(fresh) {
    if (!modeOn) return;
    const pane = $('canvasPane'), sc = $('editorScroll'), stage = $('editorStage');
    const pr = pane.getBoundingClientRect(), sr = sc.getBoundingClientRect(), vv = window.visualViewport;
    if (!pr.height) return;
    const visBottom = Math.min(pr.bottom, vv ? vv.offsetTop + vv.height : pr.bottom), h = visBottom - pr.top;
    const y = Math.round(Math.max(150, Math.min(h * 0.66, h - 84)));
    railY = y;
    pane.style.setProperty('--tw-rail', y + 'px');
    pane.style.setProperty('--tw-reach', Math.round(Math.max(170, Math.min(680, y * 1.04))) + 'px');
    // Room above the first line and below the last one, so that both can stand on the rail
    const lh = parseFloat(getComputedStyle($('noteContentInput')).lineHeight) || 24;
    const first = stage.getBoundingClientRect().top - sr.top + sc.scrollTop - padTop;
    const railInScroll = y - (sr.top - pr.top);
    const next = Math.max(0, Math.round(railInScroll - GAP - first - lh));
    pane.style.setProperty('--tw-pad-top', next + 'px');
    pane.style.setProperty('--tw-pad-bottom', Math.max(64, Math.round(sr.height - railInScroll + GAP)) + 'px');
    pane.style.setProperty('--tw-rail-s', Math.round(railInScroll) + 'px');
    const delta = next - padTop;
    padTop = next;
    if (!fresh && delta && sc.scrollTop > 0) sc.scrollTop += delta;
    if (fresh) {
      if (!carX) carX = stage.getBoundingClientRect().left - pr.left;
      alignedTop = -1;
    }
    // Nothing is being edited: the carriage waits at the beginning of the line
    const left = stage.getBoundingClientRect().left - pr.left;
    carX = Math.min(Math.max(carX, left), Math.max(left, pr.width - 14));
    place(false);
    follow(true);
  }

  function place(glide) {
    if (!carriage) return;
    const slow = glide && !still();
    const tr = still() ? 'none' : slow ? 'transform 240ms cubic-bezier(.3,.1,.2,1)' : 'transform 70ms linear';
    if (slow) glideUntil = performance.now() + 240;
    if (slow || performance.now() > glideUntil) { carriage.style.transition = tr; beam.style.transition = still() ? 'none' : slow ? 'transform 420ms cubic-bezier(.22,.8,.3,1)' : 'transform 220ms cubic-bezier(.22,.8,.3,1)'; }
    carriage.style.transform = `translate3d(${Math.round(carX)}px,0,0)`;
    beam.style.transform = `translate3d(${Math.round(carX)}px,0,0)`;
  }

  function hasSelection() {
    const ta = $('noteContentInput');
    if (document.activeElement === ta) return ta.selectionStart !== ta.selectionEnd;
    const sel = document.getSelection && document.getSelection();
    return !!(sel && !sel.isCollapsed);
  }

  // Brings the line with the caret to the rail and the carriage under the caret
  function follow(now) {
    if (!modeOn) return;
    if (!now) { if (!followRaf) followRaf = requestAnimationFrame(() => { followRaf = 0; follow(true); }); return; }
    const r = global.BN_EDITOR.caretRect ? global.BN_EDITOR.caretRect() : null;
    if (!r) return;
    const pane = $('canvasPane'), sc = $('editorScroll'), pr = pane.getBoundingClientRect();
    const x = Math.min(Math.max(r.left - pr.left, 8), pr.width - 14);
    const back = Math.abs(x - carX) > 60;
    carX = x;
    place(back);
    if (pointerDown || (mousePick && hasSelection())) return; // text being chosen with the mouse stays where it is
    const target = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, Math.round(sc.scrollTop + r.bottom - (pr.top + railY - GAP))));
    scrollPaper(sc, target);
  }

  function scrollPaper(sc, target) {
    alignedTop = target;
    $('canvasPane').classList.remove('tw-away');
    const from = sc.scrollTop, dist = target - from;
    cancelAnimationFrame(animRaf); animating = false;
    if (Math.abs(dist) < 2) return;
    if (still()) { sc.scrollTop = target; return; }
    const ms = Math.abs(dist) > 120 ? 260 : 150, t0 = performance.now();
    animating = true;
    const step = (t) => {
      const k = Math.min(1, Math.max(0, (t - t0) / ms)), e = 1 - Math.pow(1 - k, 3);
      sc.scrollTop = k < 1 ? from + dist * e : target;
      if (k < 1) animRaf = requestAnimationFrame(step); else { animating = false; clearTimeout(checkTimer); checkTimer = setTimeout(recheck, 140); }
    };
    animRaf = requestAnimationFrame(step);
  }

  // Something above the line (a picture, a card, wrapped tags) may get its size only after the paper has moved
  let checkTimer = 0;
  function recheck() {
    const sc = $('editorScroll');
    if (modeOn && !animating && Math.abs(sc.scrollTop - alignedTop) <= 2) follow(true);
  }

  // The type bar hits the paper
  function strike(kind) {
    if (!bar || still() || !bar.animate) return;
    if (kind === 'k' || kind === 'b') bar.animate([{ transform: 'translateY(5px)' }, { transform: 'translateY(-4px)', offset: 0.35 }, { transform: 'none' }], { duration: 95, easing: 'ease-out' });
    const body = machine.querySelector('.tw-body');
    if (body && body.animate) body.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(1.5px)' }, { transform: 'translateY(0)' }], { duration: 90 });
  }

  function init() {
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('input', onInput, true);
    const sc = $('editorScroll');
    if (!sc) return;
    // Reading somewhere else in the note: the machine steps back until writing goes on
    const letGo = () => { if (modeOn && animating) { cancelAnimationFrame(animRaf); animating = false; } };
    sc.addEventListener('wheel', letGo, { passive: true });
    sc.addEventListener('touchmove', letGo, { passive: true });
    sc.addEventListener('scroll', () => {
      if (!modeOn || animating || alignedTop < 0) return;
      $('canvasPane').classList.toggle('tw-away', Math.abs(sc.scrollTop - alignedTop) > 24);
    }, { passive: true });
    sc.addEventListener('pointerdown', (e) => { lastUserAt = performance.now(); if (e.pointerType !== 'touch') { pointerDown = true; mousePick = true; } }, true);
    window.addEventListener('keydown', () => { mousePick = false; lastUserAt = performance.now(); }, true);
    // Any move of the caret by the user (keys, click, tap); a sync that redraws the note does not move the paper
    document.addEventListener('selectionchange', () => { if (modeOn && performance.now() - lastUserAt < 700) follow(false); });
    ['pointerup', 'pointercancel'].forEach((n) => window.addEventListener(n, () => {
      if (!pointerDown) return;
      pointerDown = false;
      lastUserAt = performance.now();
      if (modeOn && !hasSelection()) follow(false);
    }, true));
    let rz = 0;
    const relayout = () => { if (!modeOn) return; cancelAnimationFrame(rz); rz = requestAnimationFrame(() => layout(false)); };
    window.addEventListener('resize', relayout);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', relayout);
    if (global.ResizeObserver) new ResizeObserver(relayout).observe($('canvasPane'));
    // Tags, reminders, timelines above the text change its first line
    if (global.ResizeObserver) ['noteTagBar', 'noteAttachmentsBar', 'noteRemindersBar', 'noteTimelinesBar', 'noteGridSection', 'webCookieBanner'].forEach((id) => { if ($(id)) new ResizeObserver(relayout).observe($(id)); });
  }

  global.BN_TYPE = {
    init, apply, follow, LAMPS, TYPEWRITERS, KEYBOARDS, isPack, currentPack,
    isModeOn: () => modeOn,
    preview: (id) => { if (!isPack(id)) return; ['k', 'k', 'k', 's', 'k', 'k', 'e'].forEach((k, i) => setTimeout(() => play(id, k), 60 + i * 135)); },
    // for tests
    _state: () => ({ modeOn, railY, carX, padTop, animating, voices, ctx: ctx ? ctx.state : '', loaded: Object.keys(decoded) })
  };
})(window);
