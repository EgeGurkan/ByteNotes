/* ==========================================================================
   Byte Notes — Custom Backgrounds, Seasonal Art Landscapes & Coding Matrix
   ========================================================================== */
(function (global) {
  'use strict';

  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const MATRIX_CHARS = '01{}[]()=>/<>;:+-*λ$#アイウエオカキクケコサシスセソタチツテトナニヌネノ';

  let canvasEl = null;
  let customImgEl = null;
  let ctx = null;
  let rafId = 0;
  let resizeObserver = null;
  let activeConfig = null;
  let particles = [];
  let matrixCols = [];
  let lastFrameTs = 0;
  let width = 0;
  let height = 0;
  let dpr = 1;

  // Cached widget-sized custom backgrounds (max 560px) keyed by dataUrl so per-note photos never thrash
  const widgetCacheMap = new Map();
  const widgetCacheLoadingSet = new Set();

  function getAutoSeason() {
    const m = new Date().getMonth(); // 0..11
    if (m >= 2 && m <= 4) return 'spring';
    if (m >= 5 && m <= 7) return 'summer';
    if (m >= 8 && m <= 10) return 'autumn';
    return 'winter';
  }

  function resolveSeason(pref) {
    if (SEASONS.includes(pref)) return pref;
    return getAutoSeason();
  }

  function stripDataUrlPrefix(dataUrl) {
    const s = String(dataUrl || '');
    const idx = s.indexOf(',');
    return idx >= 0 ? s.slice(idx + 1) : '';
  }

  const IMAGE_EXT_RE = /\.(ico|bmp|jpe?g|png|jxl|heic|heif|webp|gif|tiff?)$/i;
  const IMAGE_MIME_MAP = {
    ico: 'image/x-icon', bmp: 'image/bmp', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    png: 'image/png', jxl: 'image/jxl', heic: 'image/heic', heif: 'image/heif',
    webp: 'image/webp', gif: 'image/gif', tif: 'image/tiff', tiff: 'image/tiff'
  };

  function isSupportedImageFile(file) {
    if (!file) return false;
    const t = String(file.type || '').toLowerCase();
    if (t.startsWith('image/')) return true;
    const name = String(file.name || '').trim();
    return IMAGE_EXT_RE.test(name);
  }

  function inferImageMime(file) {
    if (!file) return 'image/png';
    const t = String(file.type || '').toLowerCase();
    if (t.startsWith('image/')) return t;
    const m = String(file.name || '').toLowerCase().match(IMAGE_EXT_RE);
    return (m && IMAGE_MIME_MAP[m[1]]) || 'image/png';
  }

  function loadHtmlImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 || img.width > 0) resolve({ ok: true, img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height });
        else resolve({ ok: false });
      };
      img.onerror = () => resolve({ ok: false });
      img.src = src;
    });
  }

  // JPEG XL decoder: loaded only when such a photo is opened. Fixed version; the browser checks every file against
  // its fingerprint (scripts: "integrity" import map in index.template.html, wasm: here), so a changed file is refused.
  const JXL_BASE = 'https://cdn.jsdelivr.net/npm/@jsquash/jxl@1.2.0/';
  const JXL_WASM_SRI = 'sha384-nJrefhoZ7HToq7VA6kbP3TG/g8+eD4UjhgDkyl0D6a6JtkP/2kj3MlygJWP6k/Ex';
  async function loadJxlDecoder() {
    const mod = await import(JXL_BASE + 'decode.js');
    const res = await fetch(JXL_BASE + 'codec/dec/jxl_dec.wasm', { integrity: JXL_WASM_SRI });
    if (!res.ok) throw new Error('JPEG XL decoder unavailable');
    await mod.init(await WebAssembly.compile(await res.arrayBuffer()));
    return mod;
  }
  let jxlDecoderPromise = null;
  function dataUrlToArrayBuffer(dataUrl) {
    try {
      const comma = String(dataUrl || '').indexOf(',');
      if (comma === -1) return null;
      const bin = atob(dataUrl.slice(comma + 1));
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out.buffer;
    } catch (_) { return null; }
  }
  async function decodeJxlToPngDataUrl(file, dataUrl) {
    try {
      const buf = file && typeof file.arrayBuffer === 'function' ? await file.arrayBuffer() : dataUrlToArrayBuffer(dataUrl);
      if (!buf || buf.byteLength < 8) return null;
      if (!jxlDecoderPromise) {
        jxlDecoderPromise = loadJxlDecoder().catch((e) => {
          jxlDecoderPromise = null;
          throw e;
        });
      }
      const mod = await jxlDecoderPromise;
      const fn = mod && (mod.default || mod.decode);
      if (typeof fn !== 'function') return null;
      const imgData = await fn(buf);
      if (!imgData || !imgData.width || !imgData.height) return null;
      const c = document.createElement('canvas');
      c.width = imgData.width;
      c.height = imgData.height;
      c.getContext('2d').putImageData(imgData, 0, 0);
      return { dataUrl: c.toDataURL('image/png'), width: imgData.width, height: imgData.height };
    } catch (_) {
      return null;
    }
  }

  async function resolveDisplayableImage(file, rawDataUrl) {
    const mime = inferImageMime(file);
    let dataUrl = rawDataUrl;
    if (dataUrl && dataUrl.startsWith('data:application/octet-stream;base64,')) {
      dataUrl = `data:${mime};base64,${dataUrl.slice('data:application/octet-stream;base64,'.length)}`;
    } else if (dataUrl && dataUrl.startsWith('data:;base64,')) {
      dataUrl = `data:${mime};base64,${dataUrl.slice('data:;base64,'.length)}`;
    }
    const direct = await loadHtmlImage(dataUrl);
    if (direct.ok) return { decoded: true, dataUrl, mimeType: mime, width: direct.width, height: direct.height, img: direct.img };

    // Try native platform decoder (Windows WIC / Android ImageDecoder) for JXL, HEIC, HEIF, TIFF, ICO, BMP
    const comma = dataUrl.indexOf(',');
    const extM = String((file && file.name) || '').toLowerCase().match(IMAGE_EXT_RE);
    const ext = extM ? extM[1] : '';
    if (comma !== -1 && global.BN_BRIDGE && typeof global.BN_BRIDGE.decodeImageToPng === 'function') {
      try {
        const res = await global.BN_BRIDGE.decodeImageToPng(dataUrl.slice(comma + 1), ext);
        if (res && res.ok && res.base64) {
          const pngUrl = 'data:image/png;base64,' + res.base64;
          const loaded = await loadHtmlImage(pngUrl);
          if (loaded.ok) return { decoded: true, dataUrl: pngUrl, mimeType: 'image/png', width: loaded.width, height: loaded.height, img: loaded.img };
        }
      } catch (_) {}
    }

    // Try WASM JXL decoder when native WIC / browser codecs are missing (works on Windows, Web & Android)
    const isJxl = ext === 'jxl' || mime === 'image/jxl' || /^data:image\/jxl/i.test(dataUrl || '');
    if (isJxl) {
      const dec = await decodeJxlToPngDataUrl(file, dataUrl);
      if (dec && dec.dataUrl) {
        const loaded = await loadHtmlImage(dec.dataUrl);
        if (loaded.ok) return { decoded: true, dataUrl: dec.dataUrl, mimeType: 'image/png', width: loaded.width, height: loaded.height, img: loaded.img };
      }
    }

    // Try browser createImageBitmap fallback
    if (typeof createImageBitmap === 'function' && file) {
      try {
        const bmp = await createImageBitmap(file);
        const c = document.createElement('canvas');
        c.width = bmp.width || 240; c.height = bmp.height || 180;
        c.getContext('2d').drawImage(bmp, 0, 0);
        if (typeof bmp.close === 'function') bmp.close();
        const pngUrl = c.toDataURL('image/png');
        const loaded = await loadHtmlImage(pngUrl);
        if (loaded.ok) return { decoded: true, dataUrl: pngUrl, mimeType: 'image/png', width: loaded.width, height: loaded.height, img: loaded.img };
      } catch (_) {}
    }

    return { decoded: false, dataUrl, mimeType: mime, width: 240, height: 180, img: null };
  }

  function compressImageFile(file, maxDim, quality, forceJpeg) {
    return new Promise((resolve, reject) => {
      if (!file) { reject(new Error('No image file selected.')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.onload = async () => {
        const rawUrl = String(reader.result || '');
        const resolved = await resolveDisplayableImage(file, rawUrl);
        if (!resolved.decoded || !resolved.img) { reject(new Error('Invalid image format.')); return; }
        const img = resolved.img;
        const cap = maxDim || 1920;
        const ratio = Math.min(1, cap / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 800) * ratio));
        const h = Math.max(1, Math.round((img.height || 600) * ratio));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const cx = c.getContext('2d');
        cx.drawImage(img, 0, 0, w, h);
        const isPng = !forceJpeg && (resolved.mimeType || '').toLowerCase() === 'image/png';
        const outUrl = isPng ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', quality || 0.84);
        resolve(outUrl);
      };
      reader.readAsDataURL(file);
    });
  }

  function getCachedWidgetCustomBg(dataUrl, onReady) {
    if (!dataUrl) return '';
    if (widgetCacheMap.has(dataUrl)) return widgetCacheMap.get(dataUrl);
    if (!widgetCacheLoadingSet.has(dataUrl)) {
      widgetCacheLoadingSet.add(dataUrl);
      const srcSnapshot = dataUrl;
      const img = new Image();
      img.onload = () => {
        try {
          const cap = 560;
          const ratio = Math.min(1, cap / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || 400) * ratio));
          const h = Math.max(1, Math.round((img.height || 300) * ratio));
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          if (widgetCacheMap.size >= 10) {
            const firstKey = widgetCacheMap.keys().next().value;
            if (firstKey !== undefined) widgetCacheMap.delete(firstKey);
          }
          widgetCacheMap.set(srcSnapshot, stripDataUrlPrefix(c.toDataURL('image/jpeg', 0.82)));
        } catch (_) {
          widgetCacheMap.set(srcSnapshot, stripDataUrlPrefix(srcSnapshot));
        } finally {
          widgetCacheLoadingSet.delete(srcSnapshot);
          if (typeof onReady === 'function') onReady();
        }
      };
      img.onerror = () => { widgetCacheLoadingSet.delete(srcSnapshot); };
      img.src = dataUrl;
    }
    return stripDataUrlPrefix(dataUrl);
  }

  function resizeCanvas() {
    if (!canvasEl) return false;
    const rect = canvasEl.parentElement ? canvasEl.parentElement.getBoundingClientRect() : canvasEl.getBoundingClientRect();
    const nw = Math.max(1, Math.round(rect.width));
    const nh = Math.max(1, Math.round(rect.height));
    const ndpr = Math.min(2, window.devicePixelRatio || 1);
    if (nw === width && nh === height && ndpr === dpr) return false;
    width = nw; height = nh; dpr = ndpr;
    canvasEl.width = Math.round(width * dpr);
    canvasEl.height = Math.round(height * dpr);
    ctx = canvasEl.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  let pixelsNodes = [];
  let pxPointerX = -9999, pxPointerY = -9999;
  document.addEventListener('pointermove', (ev) => {
    if (!canvasEl || !activeConfig || activeConfig.bgStyle !== 'pixels') return;
    const r = canvasEl.getBoundingClientRect();
    pxPointerX = ev.clientX - r.left;
    pxPointerY = ev.clientY - r.top;
  }, { passive: true });
  document.addEventListener('pointerleave', () => { pxPointerX = -9999; pxPointerY = -9999; }, { passive: true });

  function initParticles(cfg) {
    const subtle = cfg.animIntensity === 'subtle';
    if (cfg.bgStyle === 'pixels') {
      const count = subtle ? 42 : 84;
      pixelsNodes = [];
      for (let i = 0; i < count; i++) {
        const warm = i % 5 === 0;
        pixelsNodes.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * (subtle ? 9 : 18),
          vy: (Math.random() - 0.5) * (subtle ? 9 : 18),
          size: (i % 7 === 0) ? 4 : ((i % 3 === 0) ? 3 : 2),
          phase: Math.random() * Math.PI * 2,
          warm,
          alpha: 0.25 + Math.random() * 0.65
        });
      }
      return;
    }
    if (cfg.bgStyle === 'matrix') {
      const colW = 20;
      const count = Math.max(8, Math.floor(width / colW));
      matrixCols = [];
      for (let i = 0; i < count; i++) {
        // Keep a sparse cadence so text remains calm and easy to read
        if (Math.random() < 0.32) continue;
        matrixCols.push({
          x: i * colW + 4,
          y: Math.random() * height,
          speed: (subtle ? 22 : 40) + Math.random() * (subtle ? 20 : 38),
          len: 8 + Math.floor(Math.random() * 11),
          chars: Array.from({ length: 18 }, () => MATRIX_CHARS[Math.floor(Math.random() * MATRIX_CHARS.length)]),
          tick: 0
        });
      }
      return;
    }

    const season = resolveSeason(cfg.seasonalMode);
    const baseCount = season === 'winter' ? 30 : season === 'summer' ? 18 : 16;
    const count = subtle ? Math.max(6, Math.round(baseCount * 0.55)) : baseCount;
    particles = [];
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        r: season === 'winter' ? (1.4 + Math.random() * 2.4) : (3.5 + Math.random() * 4.5),
        vx: (Math.random() - 0.35) * (season === 'winter' ? 10 : 16),
        vy: season === 'summer' ? -(4 + Math.random() * 8) : (10 + Math.random() * 14),
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.8,
        alpha: 0.35 + Math.random() * 0.45
      });
    }
  }

  // ------------------------------------------------------------------------
  // Seasonal Painterly Landscapes (Light & Dark aware)
  // ------------------------------------------------------------------------
  function drawMountainLayer(points, color) {
    if (!ctx || !points.length) return;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawSpring(tSec, isLight) {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    if (isLight) {
      sky.addColorStop(0, '#dbeafe');
      sky.addColorStop(0.55, '#fce7f3');
      sky.addColorStop(1, '#ede9fe');
    } else {
      sky.addColorStop(0, '#182238');
      sky.addColorStop(0.55, '#332944');
      sky.addColorStop(1, '#261f33');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Soft sun / moon halo
    const sunGrad = ctx.createRadialGradient(width * 0.78, height * 0.24, 10, width * 0.78, height * 0.24, Math.max(width, height) * 0.36);
    sunGrad.addColorStop(0, isLight ? 'rgba(255, 236, 210, 0.75)' : 'rgba(249, 168, 212, 0.22)');
    sunGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, width, height);

    // Layered misty mountain silhouettes
    const m1 = [], m2 = [];
    for (let i = 0; i <= 10; i++) {
      const x = (width * i) / 10;
      m1.push([x, height * 0.68 - Math.sin(i * 0.7 + 0.5) * height * 0.09]);
      m2.push([x, height * 0.80 - Math.cos(i * 0.9) * height * 0.06]);
    }
    drawMountainLayer(m1, isLight ? 'rgba(139, 92, 146, 0.20)' : 'rgba(56, 48, 84, 0.65)');
    drawMountainLayer(m2, isLight ? 'rgba(109, 72, 128, 0.26)' : 'rgba(34, 28, 56, 0.82)');

    // Delicate corner cherry branch
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(75, 50, 62, 0.32)' : 'rgba(24, 18, 30, 0.68)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, height * 0.18);
    ctx.quadraticCurveTo(width * 0.14, height * 0.14, width * 0.26, height * 0.23);
    ctx.moveTo(width * 0.10, height * 0.16);
    ctx.quadraticCurveTo(width * 0.16, height * 0.09, width * 0.23, height * 0.11);
    ctx.stroke();
    const blossoms = [[0.08, 0.15], [0.15, 0.12], [0.22, 0.11], [0.19, 0.19], [0.26, 0.23]];
    blossoms.forEach(([bx, by]) => {
      ctx.fillStyle = isLight ? 'rgba(244, 114, 182, 0.42)' : 'rgba(249, 168, 212, 0.35)';
      ctx.beginPath();
      ctx.arc(width * bx, height * by, 9, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // Gentle drifting sakura petals
    particles.forEach((p) => {
      ctx.save();
      const sway = Math.sin(tSec * 0.9 + p.phase) * 0.35;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + sway);
      ctx.fillStyle = isLight ? `rgba(236, 72, 153, ${p.alpha * 0.48})` : `rgba(251, 207, 232, ${p.alpha * 0.52})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, p.r * 0.9, p.r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawSummer(tSec, isLight) {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    if (isLight) {
      sky.addColorStop(0, '#bae6fd');
      sky.addColorStop(0.55, '#fef3c7');
      sky.addColorStop(1, '#fde68a');
    } else {
      sky.addColorStop(0, '#0f2036');
      sky.addColorStop(0.54, '#29374f');
      sky.addColorStop(0.80, '#5a3d3b');
      sky.addColorStop(1, '#1a2736');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const sunX = width * 0.68, sunY = height * 0.64;
    const glow = ctx.createRadialGradient(sunX, sunY, 6, sunX, sunY, Math.max(width, height) * 0.42);
    glow.addColorStop(0, isLight ? 'rgba(251, 191, 36, 0.68)' : 'rgba(251, 146, 60, 0.40)');
    glow.addColorStop(0.4, isLight ? 'rgba(253, 224, 71, 0.24)' : 'rgba(245, 158, 11, 0.14)');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    // Calm coastal horizon + shimmering water reflection bands
    const seaY = height * 0.72;
    ctx.fillStyle = isLight ? 'rgba(56, 132, 178, 0.25)' : 'rgba(13, 27, 42, 0.85)';
    ctx.fillRect(0, seaY, width, height - seaY);
    for (let i = 0; i < 9; i++) {
      const ry = seaY + 8 + i * ((height - seaY) / 10);
      const rw = Math.max(24, (110 - i * 8) + Math.sin(tSec * 0.8 + i) * 14);
      ctx.fillStyle = isLight ? 'rgba(255, 251, 235, 0.40)' : 'rgba(251, 191, 36, 0.16)';
      ctx.fillRect(sunX - rw / 2, ry, rw, 2.2);
    }
    drawMountainLayer([[0, seaY + 2], [width * 0.22, seaY - 36], [width * 0.48, seaY + 2]], isLight ? 'rgba(30, 58, 95, 0.24)' : 'rgba(10, 18, 28, 0.75)');

    // Breathing golden fireflies / light motes
    particles.forEach((p) => {
      const pulse = 0.45 + 0.55 * Math.sin(tSec * 1.4 + p.phase);
      const rad = p.r * 0.65;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 3);
      g.addColorStop(0, isLight ? `rgba(245, 158, 11, ${pulse * 0.45})` : `rgba(253, 224, 71, ${pulse * 0.65})`);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawAutumn(tSec, isLight) {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    if (isLight) {
      sky.addColorStop(0, '#fed7aa');
      sky.addColorStop(0.55, '#fde68a');
      sky.addColorStop(1, '#fecaca');
    } else {
      sky.addColorStop(0, '#1f1628');
      sky.addColorStop(0.52, '#452432');
      sky.addColorStop(1, '#2a1816');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    const haze = ctx.createRadialGradient(width * 0.30, height * 0.42, 10, width * 0.30, height * 0.42, Math.max(width, height) * 0.5);
    haze.addColorStop(0, isLight ? 'rgba(251, 146, 60, 0.38)' : 'rgba(234, 88, 12, 0.22)');
    haze.addColorStop(1, 'transparent');
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, width, height);

    const h1 = [], h2 = [];
    for (let i = 0; i <= 10; i++) {
      const x = (width * i) / 10;
      h1.push([x, height * 0.72 - Math.sin(i * 0.65) * height * 0.08]);
      h2.push([x, height * 0.84 - Math.cos(i * 0.8 + 1) * height * 0.05]);
    }
    drawMountainLayer(h1, isLight ? 'rgba(154, 52, 18, 0.22)' : 'rgba(58, 28, 24, 0.72)');
    drawMountainLayer(h2, isLight ? 'rgba(124, 45, 18, 0.30)' : 'rgba(32, 16, 16, 0.86)');

    particles.forEach((p, idx) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot + Math.sin(tSec * 0.7 + p.phase) * 0.4);
      const colors = isLight
        ? ['rgba(217, 119, 6, 0.52)', 'rgba(194, 65, 12, 0.48)', 'rgba(180, 83, 9, 0.46)']
        : ['rgba(251, 146, 60, 0.48)', 'rgba(245, 158, 11, 0.44)', 'rgba(248, 113, 113, 0.40)'];
      ctx.fillStyle = colors[idx % colors.length];
      ctx.beginPath();
      ctx.moveTo(0, -p.r);
      ctx.quadraticCurveTo(p.r * 0.85, 0, 0, p.r);
      ctx.quadraticCurveTo(-p.r * 0.85, 0, 0, -p.r);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawWinter(tSec, isLight) {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    if (isLight) {
      sky.addColorStop(0, '#dbeafe');
      sky.addColorStop(0.55, '#e0f2fe');
      sky.addColorStop(1, '#f1f5f9');
    } else {
      sky.addColorStop(0, '#09111f');
      sky.addColorStop(0.55, '#122238');
      sky.addColorStop(1, '#1a2f4a');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Subtle breathing aurora ribbon
    ctx.save();
    const aurGrad = ctx.createLinearGradient(0, height * 0.10, width, height * 0.46);
    if (isLight) {
      aurGrad.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
      aurGrad.addColorStop(0.5, 'rgba(99, 102, 241, 0.14)');
      aurGrad.addColorStop(1, 'rgba(45, 212, 191, 0.14)');
    } else {
      aurGrad.addColorStop(0, 'rgba(45, 212, 191, 0.18)');
      aurGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.16)');
      aurGrad.addColorStop(1, 'rgba(167, 139, 250, 0.15)');
    }
    ctx.fillStyle = aurGrad;
    ctx.beginPath();
    ctx.moveTo(0, height * 0.28);
    for (let x = 0; x <= width; x += Math.max(24, width / 16)) {
      const wave = Math.sin(x * 0.005 + tSec * 0.35) * 26 + Math.cos(x * 0.009 - tSec * 0.22) * 14;
      ctx.lineTo(x, height * 0.24 + wave);
    }
    ctx.lineTo(width, height * 0.44);
    ctx.lineTo(0, height * 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Moon glow
    const moonG = ctx.createRadialGradient(width * 0.82, height * 0.18, 4, width * 0.82, height * 0.18, 70);
    moonG.addColorStop(0, isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(226, 232, 240, 0.42)');
    moonG.addColorStop(1, 'transparent');
    ctx.fillStyle = moonG;
    ctx.fillRect(0, 0, width, height);

    // Snow hills
    drawMountainLayer([[0, height * 0.78], [width * 0.25, height * 0.69], [width * 0.55, height * 0.77], [width * 0.82, height * 0.67], [width, height * 0.75]], isLight ? 'rgba(148, 163, 184, 0.26)' : 'rgba(25, 42, 66, 0.72)');
    drawMountainLayer([[0, height * 0.86], [width * 0.35, height * 0.81], [width * 0.72, height * 0.87], [width, height * 0.82]], isLight ? 'rgba(226, 232, 240, 0.72)' : 'rgba(15, 26, 42, 0.88)');

    // Gentle snow particles
    particles.forEach((p) => {
      ctx.fillStyle = isLight ? `rgba(255, 255, 255, ${Math.min(0.95, p.alpha + 0.25)})` : `rgba(226, 242, 255, ${p.alpha * 0.72})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function drawMatrix(dt, subtle) {
    ctx.fillStyle = '#040a07';
    ctx.fillRect(0, 0, width, height);

    const amb = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.45, Math.max(width, height) * 0.65);
    amb.addColorStop(0, 'rgba(16, 185, 129, 0.06)');
    amb.addColorStop(1, 'rgba(2, 6, 4, 0.15)');
    ctx.fillStyle = amb;
    ctx.fillRect(0, 0, width, height);

    ctx.font = '13px "JetBrains Mono", Consolas, monospace';
    ctx.textBaseline = 'top';
    const stepY = 17;

    for (let i = 0; i < matrixCols.length; i++) {
      const col = matrixCols[i];
      col.y += col.speed * dt;
      col.tick += dt;
      if (col.tick > (subtle ? 0.24 : 0.14)) {
        col.tick = 0;
        const swapIdx = Math.floor(Math.random() * col.chars.length);
        col.chars[swapIdx] = MATRIX_CHARS[Math.floor(Math.random() * MATRIX_CHARS.length)];
      }
      if (col.y - col.len * stepY > height) {
        col.y = -Math.random() * 140;
      }

      for (let k = 0; k < col.len; k++) {
        const cy = col.y - k * stepY;
        if (cy < -stepY || cy > height + stepY) continue;
        const ch = col.chars[(k + i) % col.chars.length];
        if (k === 0) {
          ctx.fillStyle = 'rgba(187, 247, 208, 0.48)';
        } else {
          const fade = Math.max(0.03, (1 - k / col.len) * (subtle ? 0.18 : 0.25));
          ctx.fillStyle = `rgba(34, 197, 94, ${fade.toFixed(3)})`;
        }
        ctx.fillText(ch, col.x, cy);
      }
    }
  }

  function drawPixels(tSec, dt, subtle) {
    // Deep matte obsidian base with subtle breathing periwinkle & warm amber ambient halos (pixels.mp4)
    const base = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.78);
    base.addColorStop(0, '#0d101c');
    base.addColorStop(0.55, '#080910');
    base.addColorStop(1, '#040508');
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    const pulse = 0.5 + 0.5 * Math.sin(tSec * 0.55);
    const coolHalo = ctx.createRadialGradient(width * 0.22, height * 0.76, 8, width * 0.22, height * 0.76, Math.max(width, height) * 0.42);
    coolHalo.addColorStop(0, `rgba(129, 140, 248, ${(subtle ? 0.08 : 0.14) + pulse * 0.04})`);
    coolHalo.addColorStop(1, 'rgba(129, 140, 248, 0)');
    ctx.fillStyle = coolHalo;
    ctx.fillRect(0, 0, width, height);

    const warmHalo = ctx.createRadialGradient(width * 0.80, height * 0.24, 8, width * 0.80, height * 0.24, Math.max(width, height) * 0.36);
    warmHalo.addColorStop(0, `rgba(251, 191, 36, ${(subtle ? 0.05 : 0.10) + (1 - pulse) * 0.03})`);
    warmHalo.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = warmHalo;
    ctx.fillRect(0, 0, width, height);

    // Subtle square pixel lattice
    const cell = 16;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.028)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += cell) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, height); }
    for (let y = 0; y <= height; y += cell) { ctx.moveTo(0, y + 0.5); ctx.lineTo(width, y + 0.5); }
    ctx.stroke();

    // Pointer luminous pixel glow
    if (pxPointerX >= 0 && pxPointerY >= 0 && pxPointerX <= width && pxPointerY <= height) {
      const pg = ctx.createRadialGradient(pxPointerX, pxPointerY, 2, pxPointerX, pxPointerY, 130);
      pg.addColorStop(0, 'rgba(165, 180, 252, 0.16)');
      pg.addColorStop(0.55, 'rgba(129, 140, 248, 0.05)');
      pg.addColorStop(1, 'rgba(129, 140, 248, 0)');
      ctx.fillStyle = pg;
      ctx.fillRect(pxPointerX - 130, pxPointerY - 130, 260, 260);
    }

    // Drifting & pointer-reactive crisp square pixels
    const speedMul = subtle ? 0.55 : 1;
    for (let i = 0; i < pixelsNodes.length; i++) {
      const p = pixelsNodes[i];
      p.x += p.vx * dt * speedMul;
      p.y += p.vy * dt * speedMul;
      if (pxPointerX >= 0 && pxPointerY >= 0) {
        const dx = p.x - pxPointerX, dy = p.y - pxPointerY;
        const d2 = dx * dx + dy * dy;
        if (d2 > 1 && d2 < 12000) {
          const push = (1 - Math.sqrt(d2) / 110) * 58 * dt;
          const inv = 1 / Math.sqrt(d2);
          p.x += dx * inv * push;
          p.y += dy * inv * push;
        }
      }
      if (p.x < -8) p.x = width + 6;
      if (p.x > width + 8) p.x = -6;
      if (p.y < -8) p.y = height + 6;
      if (p.y > height + 8) p.y = -6;

      const tw = 0.45 + 0.55 * Math.sin(tSec * 2.1 + p.phase);
      const a = Math.min(0.95, p.alpha * tw);
      const gx = Math.round(p.x / 2) * 2;
      const gy = Math.round(p.y / 2) * 2;
      if (p.warm) {
        ctx.fillStyle = `rgba(251, 191, 36, ${a.toFixed(3)})`;
      } else if (i % 4 === 0) {
        ctx.fillStyle = `rgba(241, 245, 255, ${a.toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(148, 163, 255, ${a.toFixed(3)})`;
      }
      ctx.fillRect(gx, gy, p.size, p.size);
    }
  }

  function drawCurrentFrame(ts, dt) {
    if (!ctx || !activeConfig) return;
    const tSec = ts / 1000;
    const subtle = activeConfig.animIntensity === 'subtle';
    const speedMul = subtle ? 0.55 : 1;

    if (activeConfig.bgStyle === 'matrix') {
      drawMatrix(dt, subtle);
    } else if (activeConfig.bgStyle === 'pixels') {
      drawPixels(tSec, dt, subtle);
    } else {
      const season = resolveSeason(activeConfig.seasonalMode);
      if (dt > 0) {
        particles.forEach((p) => {
          p.x += (p.vx + Math.sin(tSec * 0.6 + p.phase) * 6) * dt * speedMul;
          p.y += p.vy * dt * speedMul;
          p.rot += p.vrot * dt * speedMul;
          if (p.y > height + 16) { p.y = -14; p.x = Math.random() * width; }
          if (p.y < -18) { p.y = height + 12; p.x = Math.random() * width; }
          if (p.x > width + 18) p.x = -14;
          if (p.x < -18) p.x = width + 14;
        });
      }
      const isLight = activeConfig.theme === 'light';
      if (season === 'spring') drawSpring(tSec, isLight);
      else if (season === 'summer') drawSummer(tSec, isLight);
      else if (season === 'autumn') drawAutumn(tSec, isLight);
      else drawWinter(tSec, isLight);
    }
  }

  function stepFrame(ts) {
    if (!activeConfig || (activeConfig.bgStyle !== 'seasonal' && activeConfig.bgStyle !== 'matrix' && activeConfig.bgStyle !== 'pixels')) {
      rafId = 0;
      return;
    }
    if (document.hidden) {
      rafId = requestAnimationFrame(stepFrame);
      return;
    }
    const resized = resizeCanvas();
    if (resized) initParticles(activeConfig);
    // Cap to ~30fps so background stays silky and light on battery/CPU (never skip right after resize)
    if (!resized && lastFrameTs && ts - lastFrameTs < 32) {
      rafId = requestAnimationFrame(stepFrame);
      return;
    }
    const dt = lastFrameTs ? Math.min(0.08, (ts - lastFrameTs) / 1000) : 0.033;
    lastFrameTs = ts;

    if (!ctx) { rafId = requestAnimationFrame(stepFrame); return; }
    drawCurrentFrame(ts, dt);

    if (activeConfig.animIntensity !== 'off') {
      rafId = requestAnimationFrame(stepFrame);
    } else {
      rafId = 0;
    }
  }

  function stopAnim() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    lastFrameTs = 0;
  }

  function apply(cfg) {
    canvasEl = canvasEl || document.getElementById('canvasAnimBg');
    customImgEl = customImgEl || document.getElementById('canvasCustomBgImg');
    if (!canvasEl || !customImgEl) return;

    const prev = activeConfig;
    activeConfig = Object.assign({ bgStyle: 'acrylic', theme: 'dark', customBgDataUrl: '', customBgOpacity: 0.45, seasonalMode: 'auto', animIntensity: 'full' }, cfg || {});

    if (activeConfig.bgStyle === 'custom') {
      stopAnim();
      if (activeConfig.customBgDataUrl) {
        customImgEl.style.backgroundImage = `url("${activeConfig.customBgDataUrl.replace(/"/g, '')}")`;
      } else {
        customImgEl.style.backgroundImage = 'none';
      }
      const op = Math.min(1, Math.max(0.05, Number(activeConfig.customBgOpacity != null ? activeConfig.customBgOpacity : 0.5)));
      document.documentElement.style.setProperty('--custom-bg-opacity', String(op));
      return;
    }

    customImgEl.style.backgroundImage = 'none';
    if (activeConfig.bgStyle === 'seasonal' || activeConfig.bgStyle === 'matrix' || activeConfig.bgStyle === 'pixels') {
      if (!resizeObserver && typeof ResizeObserver === 'function' && canvasEl.parentElement) {
        resizeObserver = new ResizeObserver(() => {
          if (activeConfig && (activeConfig.bgStyle === 'seasonal' || activeConfig.bgStyle === 'matrix' || activeConfig.bgStyle === 'pixels')) {
            if (resizeCanvas()) {
              initParticles(activeConfig);
              drawCurrentFrame(performance.now(), 0);
            }
          }
        });
        resizeObserver.observe(canvasEl.parentElement);
      }
      const sameAnim = prev &&
        prev.bgStyle === activeConfig.bgStyle &&
        prev.theme === activeConfig.theme &&
        prev.seasonalMode === activeConfig.seasonalMode &&
        prev.animIntensity === activeConfig.animIntensity;
      if (sameAnim && (rafId || activeConfig.animIntensity === 'off')) {
        if (resizeCanvas()) {
          initParticles(activeConfig);
          drawCurrentFrame(performance.now(), 0);
        }
        return;
      }
      resizeCanvas();
      initParticles(activeConfig);
      stopAnim();
      drawCurrentFrame(performance.now(), 0);
      if (activeConfig.animIntensity !== 'off') {
        rafId = requestAnimationFrame(stepFrame);
      }
      return;
    }

    stopAnim();
  }

  function isColorBg(bgStyle) {
    return typeof bgStyle === 'string' && /^color:#[0-9a-f]{6}$/i.test(bgStyle.trim());
  }
  function parseColorBg(bgStyle, fallback) {
    return isColorBg(bgStyle) ? bgStyle.trim().slice(6).toLowerCase() : (fallback || '#1e293b');
  }
  function isLightHexColor(hex) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || '').trim());
    if (!m) return false;
    const r = parseInt(m[1], 16), g = parseInt(m[2], 16), b = parseInt(m[3], 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.56;
  }

  function getWidgetPaletteOverride(bgStyle, seasonalMode, appTheme) {
    if (isColorBg(bgStyle)) {
      const hex = parseColorBg(bgStyle);
      const light = isLightHexColor(hex);
      return {
        dark: !light,
        bg: hex,
        fg: light ? '#111827' : '#F3F6FB',
        muted: light ? '#4B5563' : '#9AA4B2',
        border: light ? '#CBD5E1' : '#3B4252',
        accent: light ? '#2563EB' : '#63B3FF'
      };
    }
    if (bgStyle === 'paper') {
      return { dark: false, bg: '#FAF6EE', fg: '#2A241D', muted: '#7A6E5D', border: '#E4DAC8', accent: '#B45309' };
    }
    if (bgStyle === 'white') {
      return { dark: false, bg: '#FFFFFF', fg: '#1B1F24', muted: '#5B6470', border: '#D9DDE3', accent: '#2563EB' };
    }
    if (bgStyle === 'black') {
      return { dark: true, bg: '#050608', fg: '#F1F5F9', muted: '#94A3B8', border: '#262A31', accent: '#63B3FF' };
    }
    if (bgStyle === 'matrix') {
      return { dark: true, bg: '#06100A', fg: '#D8F8E6', muted: '#7BC89C', border: '#1B3B28', accent: '#4ADE80' };
    }
    if (bgStyle === 'pixels') {
      return { dark: true, bg: '#090B12', fg: '#F1F5FF', muted: '#94A3C8', border: '#272D45', accent: '#818CF8' };
    }
    if (bgStyle === 'seasonal') {
      const season = resolveSeason(seasonalMode);
      const isLight = appTheme === 'light';
      if (isLight) {
        const map = {
          spring: { dark: false, bg: '#F7EFF5', fg: '#23192D', muted: '#6D597A', border: '#E4CFE0', accent: '#DB2777' },
          summer: { dark: false, bg: '#FCF6E8', fg: '#1F2937', muted: '#785A3A', border: '#EAD8B1', accent: '#D97706' },
          autumn: { dark: false, bg: '#FDF1E6', fg: '#2C1810', muted: '#7C4A36', border: '#E8CBB8', accent: '#C2410C' },
          winter: { dark: false, bg: '#EEF5FC', fg: '#14202E', muted: '#52657A', border: '#CFDCEB', accent: '#2563EB' }
        };
        return map[season] || map.winter;
      }
      const map = {
        spring: { dark: true, bg: '#221E33', fg: '#F5ECF4', muted: '#B8A6C9', border: '#3E3659', accent: '#F472B6' },
        summer: { dark: true, bg: '#1D293B', fg: '#F8F4EA', muted: '#C4B39A', border: '#38485E', accent: '#FBBF24' },
        autumn: { dark: true, bg: '#2B1B1F', fg: '#F8ECE6', muted: '#C7A295', border: '#4A3134', accent: '#FB923C' },
        winter: { dark: true, bg: '#111E30', fg: '#EDF4FC', muted: '#8FA8C8', border: '#243A57', accent: '#60A5FA' }
      };
      return map[season] || map.winter;
    }
    return null;
  }

  global.BN_BACKGROUNDS = {
    SEASONS,
    getAutoSeason,
    resolveSeason,
    compressImageFile,
    isSupportedImageFile,
    inferImageMime,
    resolveDisplayableImage,
    getCachedWidgetCustomBg,
    apply,
    isColorBg,
    parseColorBg,
    isLightHexColor,
    getWidgetPaletteOverride
  };
})(window);
