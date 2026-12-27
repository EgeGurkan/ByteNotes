/* ==========================================================================
   Byte Notes — Split-View Note & Folder Compare Engine
   LCS line diff, intra-line word diff, L<->R transfers, Undo, Export .diff,
   Two-Folder SHA-256 (crypto.subtle + pure-JS fallback) + Size comparison.
   Strictly Local-Only (never synced to Cloud).
   ========================================================================== */
(function (global) {
  'use strict';

  // ------------------------------------------------------------------------
  // Pure-JS SHA-256 fallback (works on file:// where crypto.subtle may be absent)
  // ------------------------------------------------------------------------
  const K256 = new Uint32Array([
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ]);

  function sha256Pure(bytes) {
    const len = bytes.length;
    const bitLen = len * 8;
    const paddedLen = (((len + 9 + 63) >> 6) << 6);
    const buf = new Uint8Array(paddedLen);
    buf.set(bytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let off = 0; off < paddedLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(uint8) {
    if (global.crypto && global.crypto.subtle && typeof global.crypto.subtle.digest === 'function') {
      try {
        const digest = await global.crypto.subtle.digest('SHA-256', uint8);
        return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {}
    }
    return sha256Pure(uint8);
  }

  // ------------------------------------------------------------------------
  // LCS Line-by-Line Diff + Intra-Line Word Diff
  // ------------------------------------------------------------------------
  function normLine(line, opts) {
    let s = String(line || '');
    if (opts && opts.ignoreWhitespace) s = s.replace(/\s+/g, ' ').trim();
    if (opts && opts.ignoreCase) s = s.toLowerCase();
    return s;
  }

  function computeLineDiff(leftText, rightText, opts) {
    const L = String(leftText || '').split(/\r?\n/);
    const R = String(rightText || '').split(/\r?\n/);
    const n = L.length, m = R.length;
    const normL = L.map((x) => normLine(x, opts));
    const normR = R.map((x) => normLine(x, opts));

    const raw = [];
    const emit = {
      same: (i, j) => raw.push({ type: 'same', lIdx: i, rIdx: j, left: L[i], right: R[j] }),
      rem: (i) => raw.push({ type: 'rem', lIdx: i, rIdx: -1, left: L[i], right: '' }),
      add: (j) => raw.push({ type: 'add', lIdx: -1, rIdx: j, left: '', right: R[j] })
    };
    diffRange(normL, normR, 0, n, 0, m, emit, 0);

    // Each run of changed lines (removed + added) is aligned by similarity, so the changed version of a
    // line sits right next to its original (e.g. "Battle.net yes" | "Battle.net no") instead of being
    // shifted; lines with no counterpart get an empty (placeholder) cell on the other side.
    let stats = null;
    const rows = [];
    let k = 0;
    while (k < raw.length) {
      if (raw[k].type === 'same') { rows.push(raw[k]); k++; continue; }
      const rems = [], adds = [];
      while (k < raw.length && raw[k].type !== 'same') { (raw[k].type === 'rem' ? rems : adds).push(raw[k]); k++; }
      if (rems.length && adds.length && !stats) stats = buildWordStats(normL, normR);
      alignChangedBlock(rems, adds, opts, stats).forEach((r) => rows.push(r));
    }
    return rows;
  }

  // Line diff of a[aLo..aHi) vs b[bLo..bHi): equal start/end lines first; a small middle by exact LCS;
  // a big middle is cut at lines that occur exactly once on both sides (patience anchors) and each
  // piece is diffed again; a big piece without anchors goes to Myers (or stays one-sided if too costly).
  function diffRange(a, b, aLo, aHi, bLo, bHi, emit, depth) {
    while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) { emit.same(aLo, bLo); aLo++; bLo++; }
    let tail = 0;
    while (aHi - tail > aLo && bHi - tail > bLo && a[aHi - 1 - tail] === b[bHi - 1 - tail]) tail++;
    const aEnd = aHi - tail, bEnd = bHi - tail;
    const n = aEnd - aLo, m = bEnd - bLo;
    if (!n || !m) {
      for (let i = aLo; i < aEnd; i++) emit.rem(i);
      for (let j = bLo; j < bEnd; j++) emit.add(j);
    } else if (n * m <= 4000000) {
      const stride = m + 1;
      const dp = new Uint32Array((n + 1) * stride);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          if (a[aLo + i] === b[bLo + j]) dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
          else dp[i * stride + j] = Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)]);
        }
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (a[aLo + i] === b[bLo + j]) { emit.same(aLo + i, bLo + j); i++; j++; }
        else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) { emit.rem(aLo + i); i++; }
        else { emit.add(bLo + j); j++; }
      }
      while (i < n) emit.rem(aLo + i++);
      while (j < m) emit.add(bLo + j++);
    } else {
      const anchors = depth < 60 ? uniqueAnchors(a, b, aLo, aEnd, bLo, bEnd) : [];
      if (anchors.length) {
        let pa = aLo, pb = bLo;
        anchors.forEach(([i, j]) => { diffRange(a, b, pa, i, pb, j, emit, depth + 1); emit.same(i, j); pa = i + 1; pb = j + 1; });
        diffRange(a, b, pa, aEnd, pb, bEnd, emit, depth + 1);
      } else {
        const ops = myersOps(a.slice(aLo, aEnd), b.slice(bLo, bEnd));
        if (ops) ops.forEach((op) => { if (op[0] === 0) emit.same(aLo + op[1], bLo + op[2]); else if (op[0] < 0) emit.rem(aLo + op[1]); else emit.add(bLo + op[2]); });
        else { for (let i = aLo; i < aEnd; i++) emit.rem(i); for (let j = bLo; j < bEnd; j++) emit.add(j); }
      }
    }
    for (let q = tail; q > 0; q--) emit.same(aHi - q, bHi - q);
  }

  // Lines found exactly once on each side, as [i, j] pairs in an order that both sides agree on
  // (longest increasing run of j by patience sorting)
  function uniqueAnchors(a, b, aLo, aHi, bLo, bHi) {
    const seen = new Map();
    for (let i = aLo; i < aHi; i++) { const e = seen.get(a[i]); if (e) e.ca++; else seen.set(a[i], { ca: 1, ia: i, cb: 0, ib: -1 }); }
    for (let j = bLo; j < bHi; j++) { const e = seen.get(b[j]); if (e) { e.cb++; e.ib = j; } }
    const cand = [];
    seen.forEach((e) => { if (e.ca === 1 && e.cb === 1) cand.push([e.ia, e.ib]); });
    if (!cand.length) return [];
    cand.sort((x, y) => x[0] - y[0]);
    const tails = [], prev = new Int32Array(cand.length).fill(-1), tailIdx = [];
    cand.forEach((c, k) => {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < c[1]) lo = mid + 1; else hi = mid; }
      tails[lo] = c[1]; tailIdx[lo] = k;
      prev[k] = lo > 0 ? tailIdx[lo - 1] : -1;
    });
    const out = [];
    for (let k = tailIdx[tails.length - 1]; k >= 0; k = prev[k]) out.push(cand[k]);
    return out.reverse();
  }

  // Myers shortest edit script. Returns [[0,i,j] same | [-1,i] removed | [1,,j] added] in order,
  // or null when the files differ too much to finish quickly (the caller then lists them one-sided).
  function myersOps(a, b) {
    const N = a.length, M = b.length, MAX = N + M;
    const DMAX = Math.min(MAX, 3000); // ~36 MB of trace at most
    const off = MAX + 1;
    const V = new Int32Array(2 * MAX + 3);
    const trace = [];
    let found = -1;
    for (let d = 0; d <= DMAX && found < 0; d++) {
      trace.push(V.slice(off - d - 1, off + d + 2)); // V before step d, for k in [-d-1, d+1]
      for (let k = -d; k <= d; k += 2) {
        let x = (k === -d || (k !== d && V[off + k - 1] < V[off + k + 1])) ? V[off + k + 1] : V[off + k - 1] + 1;
        let y = x - k;
        while (x < N && y < M && a[x] === b[y]) { x++; y++; }
        V[off + k] = x;
        if (x >= N && y >= M) { found = d; break; }
      }
    }
    if (found < 0) return null;
    const ops = [];
    let x = N, y = M;
    for (let d = found; d >= 0; d--) {
      const v = trace[d];
      const at = (kk) => v[kk + d + 1];
      const k = x - y;
      const prevK = (k === -d || (k !== d && at(k - 1) < at(k + 1))) ? k + 1 : k - 1;
      const prevX = d === 0 ? 0 : at(prevK), prevY = prevX - prevK;
      while (x > prevX && y > prevY) { ops.push([0, x - 1, y - 1]); x--; y--; }
      if (d > 0) { if (x === prevX) ops.push([1, -1, prevY]); else ops.push([-1, prevX, -1]); }
      x = prevX; y = prevY;
    }
    return ops.reverse();
  }

  // ---- Line similarity (works for any text: XML, INI, CSV, JSON, code, prose) ----
  // Words are letter/digit runs, joined by . - ~ (so "Battle.net", "10.0.26300.9807", a GUID or
  // "Printing-Foundation-Client" is one word). Each word counts by how RARE it is in the two texts:
  // words found on many lines ("Feature", "name", "true", "<c>") are the file's skeleton and count
  // little; rare words ("Battle.net", "GUID", "LegacyComponents") say what the line is about. So
  //   enabled="yes">Battle.net  ->  enabled="no">Battle.net     pair (the rare word stays)
  //   <GUID>{AAA…}</GUID>       ->  <GUID>{BBB…}</GUID>          pair (the rare tag stays)
  //   name="LegacyComponents"   ->  name="Printing-Foundation…"  apart (only the skeleton stays)
  // Words a little earlier in the line count a bit more (keys usually come first: Width=1024 -> 1280 pairs,
  // Width=1024 -> Height=1024 does not). A changed word that is almost the same (letter pairs, e.g.
  // Notepad -> NotePad2, 0.0.11.0 -> 0.0.12.0, elma -> elmas) still counts as shared.
  const WORD_RE = /[\p{L}\p{N}_]+(?:[.\-~]+[\p{L}\p{N}_]+)*/gu;
  function lineWords(s) { return s.match(WORD_RE) || []; }

  function bigramDice(p, q) {
    if (p === q) return 1;
    if (p.length < 2 || q.length < 2) return 0;
    const grams = new Map();
    for (let i = 0; i < p.length - 1; i++) { const g = p.substr(i, 2); grams.set(g, (grams.get(g) || 0) + 1); }
    let hit = 0;
    for (let i = 0; i < q.length - 1; i++) { const g = q.substr(i, 2); const c = grams.get(g); if (c) { hit++; grams.set(g, c - 1); } }
    return (2 * hit) / (p.length - 1 + q.length - 1);
  }

  // A line's skeleton: the line with every word replaced by a marker (<Version>$</Version>, $=$, …)
  function lineSkeleton(norm) { return norm.trim().replace(WORD_RE, '\u0001'); }

  // Word statistics of both texts: on how many lines of each side a word appears, and how often each
  // line skeleton occurs (a skeleton on many lines = a list; on one or two lines = a single field)
  // Pattern of a line with its word at position q left open: "<Version>*</Version>", "Width=*"
  function wildKey(skel, words, q) { return skel + '\u0002' + q + '\u0002' + words.map((w, i) => (i === q ? '*' : w)).join('\u0003'); }

  function buildWordStats(normL, normR) {
    const withPatterns = normL.length + normR.length <= 20000;
    const count = (lines) => {
      const df = new Map(), wild = new Map();
      lines.forEach((ln) => {
        const words = lineWords(ln);
        new Set(words).forEach((w) => df.set(w, (df.get(w) || 0) + 1));
        if (withPatterns && words.length >= 2 && words.length <= 16) {
          const s = lineSkeleton(ln);
          for (let q = 1; q < words.length; q++) { const k = wildKey(s, words, q); wild.set(k, (wild.get(k) || 0) + 1); }
        }
      });
      return { df, wild };
    };
    const l = count(normL), r = count(normR);
    return { dfL: l.df, dfR: r.df, wildL: withPatterns ? l.wild : null, wildR: withPatterns ? r.wild : null };
  }

  function lineProfile(text, opts, stats) {
    const norm = normLine(text, opts).trim();
    const words = lineWords(norm);
    const k = words.length;
    const toks = words.map((w, pos) => {
      const df = stats ? Math.max(stats.dfL.get(w) || 0, stats.dfR.get(w) || 0, 1) : 1;
      const posBoost = 1 + 0.25 * (k > 1 ? 1 - pos / (k - 1) : 1);
      return { w, weight: posBoost / df };
    });
    return { norm, words, toks, skel: lineSkeleton(norm), stats, total: toks.reduce((s, t) => s + t.weight, 0) };
  }

  function profileSimilarity(A, B) {
    if (A.norm === B.norm) return 1;
    // A single field with exactly one value changed (not the first word, which is usually the key):
    // <Version>2026.10.12552</Version> -> 12447, "Toplam: 150 TL" -> "175 TL", Width=1024 -> 1280.
    // It is a field when that pattern (the line with this word left open) is on at most 2 lines per side;
    // on more lines it is a list (60 × <Feature name="*">false</Feature>), where one changed word is
    // usually another item, so lists go by the word weights below.
    let fieldScore = 0;
    const st = A.stats;
    if (st && st.wildL && A.skel === B.skel && A.words.length >= 2 && A.words.length === B.words.length && A.words.length <= 16) {
      let diff = 0, q = -1;
      for (let i = 0; i < A.words.length && diff < 2; i++) if (A.words[i] !== B.words[i]) { diff++; q = i; }
      if (diff === 1 && q >= 1) {
        const key = wildKey(A.skel, A.words, q);
        if (Math.max(st.wildL.get(key) || 0, st.wildR.get(key) || 0) <= 2) fieldScore = 0.75;
      }
    }
    if (!A.toks.length || !B.toks.length) {
      // Lines without words ("}", "};", "-->"): characters decide
      if (A.toks.length || B.toks.length || !A.norm || !B.norm) return 0;
      let pre = 0; while (pre < A.norm.length && pre < B.norm.length && A.norm[pre] === B.norm[pre]) pre++;
      return pre / Math.max(A.norm.length, B.norm.length);
    }
    const pool = new Map();
    A.toks.forEach((t, i) => { if (!pool.has(t.w)) pool.set(t.w, []); pool.get(t.w).push(i); });
    const usedA = new Uint8Array(A.toks.length);
    const restB = [];
    let common = 0;
    B.toks.forEach((t) => {
      const q = pool.get(t.w);
      if (q && q.length) { const i = q.shift(); usedA[i] = 1; common += (A.toks[i].weight + t.weight) / 2; }
      else restB.push(t);
    });
    // Changed words that are nearly the same still count (scaled by how alike they are)
    const restA = A.toks.filter((_, i) => !usedA[i]).slice(0, 12);
    const takenB = new Uint8Array(restB.length);
    restA.forEach((ta) => {
      let best = -1, bestD = 0;
      for (let j = 0; j < restB.length && j < 12; j++) {
        if (takenB[j]) continue;
        const d = bigramDice(ta.w, restB[j].w);
        if (d > bestD) { bestD = d; best = j; }
      }
      if (best >= 0 && bestD >= 0.8) { takenB[best] = 1; common += bestD * (ta.weight + restB[best].weight) / 2; }
    });
    let score = (2 * common) / (A.total + B.total);
    // One- or two-word lines (a word fixed or swapped): letter pairs of the whole line
    if (A.toks.length <= 2 && B.toks.length <= 2) {
      score = Math.max(score, bigramDice(A.toks.map((t) => t.w).join(' '), B.toks.map((t) => t.w).join(' ')));
    }
    return Math.max(score, fieldScore);
  }

  // Kept for callers that compare two single lines without file context
  function lineSimilarity(a, b, opts) {
    return profileSimilarity(lineProfile(a, opts, null), lineProfile(b, opts, null));
  }

  // Order-keeping alignment of removed vs added lines: pairs lines that are similar enough (max total
  // similarity), the rest stay one-sided. Same output for every device (pure function of the texts).
  function alignChangedBlock(rems, adds, opts, stats) {
    const n = rems.length, m = adds.length;
    const mod = (a, b) => ({ type: 'mod', lIdx: a.lIdx, rIdx: b.rIdx, left: a.left, right: b.right });
    if (!n || !m) return rems.concat(adds);
    if (n * m > 4000000) return rems.concat(adds); // gigantic block: no pairing (never pair blindly)
    const TH = 0.5;
    const pa = rems.map((r) => lineProfile(r.left, opts, stats));
    const pb = adds.map((r) => lineProfile(r.right, opts, stats));
    // Big blocks: compare each line only with lines at a similar position (a band), the rest count as 0
    const band = n * m > 250000 ? 150 : Infinity;
    const S = new Float32Array(n * m);
    for (let i = 0; i < n; i++) {
      const center = m > 1 && n > 1 ? Math.round(i * (m - 1) / (n - 1)) : 0;
      for (let j = 0; j < m; j++) if (Math.abs(j - center) <= band) S[i * m + j] = profileSimilarity(pa[i], pb[j]);
    }
    // dp[i][j] = best score for rems[i..] vs adds[j..]
    const W = m + 1;
    const dp = new Float32Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        let best = Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
        const s = S[i * m + j];
        if (s >= TH) best = Math.max(best, dp[(i + 1) * W + j + 1] + s);
        dp[i * W + j] = best;
      }
    }
    const out = [];
    let i = 0, j = 0;
    const EPS = 1e-6;
    while (i < n && j < m) {
      const s = S[i * m + j];
      if (s >= TH && Math.abs(dp[i * W + j] - (dp[(i + 1) * W + j + 1] + s)) < EPS) { out.push(mod(rems[i], adds[j])); i++; j++; }
      else if (Math.abs(dp[i * W + j] - dp[(i + 1) * W + j]) < EPS) { out.push(rems[i]); i++; }
      else { out.push(adds[j]); j++; }
    }
    while (i < n) out.push(rems[i++]);
    while (j < m) out.push(adds[j++]);
    // Lines that are not similar stay apart: removed one with a placeholder on the right, added one with a placeholder on the left
    return out;
  }

  // ------------------------------------------------------------------------
  // Reorder suggestion: lines that exist on both sides but in another order. The proposal is a pure
  // permutation of the target side (same lines, same count, only the order changes).
  // ------------------------------------------------------------------------
  function proposeReorder(sourceText, targetText, opts) {
    const src = String(sourceText || '').replace(/\r\n/g, '\n').split('\n');
    const tgt = String(targetText || '').replace(/\r\n/g, '\n').split('\n');
    const key = (s) => normLine(s, opts);
    // Multiset match: each target line is matched to one source line with the same text
    const pool = new Map();
    src.forEach((s, i) => { const k = key(s); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(i); });
    const matched = []; // { tIdx, sIdx }
    tgt.forEach((s, t) => { const q = pool.get(key(s)); if (q && q.length) matched.push({ tIdx: t, sIdx: q.shift() }); });
    if (matched.length < 2) return null;
    // Slots held by matched lines are refilled in the source order; unmatched target lines stay put
    const slots = matched.map((x) => x.tIdx);
    const ordered = matched.slice().sort((a, b) => a.sIdx - b.sIdx);
    const next = tgt.slice();
    let moved = 0;
    slots.forEach((slot, n) => { const line = tgt[ordered[n].tIdx]; if (next[slot] !== line) moved++; next[slot] = line; });
    if (!moved) return null;
    // Safety: the result must hold exactly the same lines as before
    const sig = (arr) => arr.slice().sort().join('\u0000');
    if (sig(next) !== sig(tgt)) return null;
    const diffCount = (a, b) => computeLineDiff(a, b, opts).filter((r) => r.type !== 'same').length;
    const srcJoined = src.join('\n');
    const before = diffCount(srcJoined, tgt.join('\n'));
    const after = diffCount(srcJoined, next.join('\n'));
    if (after >= before) return null;
    return { text: next.join('\n'), moved, before, after };
  }

  function computeWordDiffHtml(a, b) {
    const esc = global.BN_SEARCH.escapeHtml;
    // Tokens: runs of letters/digits, runs of spaces, and single punctuation marks, so in
    // enabled="yes">Battle.net only "yes" vs "no" is marked, not the whole attribute
    const TOK = /[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu;
    const tokA = String(a || '').match(TOK) || [];
    const tokB = String(b || '').match(TOK) || [];
    const n = tokA.length, m = tokB.length;
    if (n * m > 250000) return { leftHtml: `<span class="cd-del">${esc(a)}</span>`, rightHtml: `<span class="cd-ins">${esc(b)}</span>` };
    const dp = new Uint16Array((n + 1) * (m + 1));
    const st = m + 1;
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * st + j] = tokA[i] === tokB[j] ? dp[(i + 1) * st + (j + 1)] + 1 : Math.max(dp[(i + 1) * st + j], dp[i * st + (j + 1)]);
      }
    }
    // Collect per-token flags, then merge neighbouring changed tokens into one mark
    const lParts = [], rParts = []; // [text, changed]
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (tokA[i] === tokB[j]) { lParts.push([tokA[i++], false]); rParts.push([tokB[j++], false]); }
      else if (dp[(i + 1) * st + j] >= dp[i * st + (j + 1)]) lParts.push([tokA[i++], true]);
      else rParts.push([tokB[j++], true]);
    }
    while (i < n) lParts.push([tokA[i++], true]);
    while (j < m) rParts.push([tokB[j++], true]);
    const build = (parts, cls) => {
      let out = '', run = '';
      const flush = () => { if (run) { out += `<span class="${cls}">${esc(run)}</span>`; run = ''; } };
      parts.forEach(([s, ch]) => { if (ch) run += s; else { flush(); out += esc(s); } });
      flush();
      return out;
    };
    return { leftHtml: build(lParts, 'cd-del'), rightHtml: build(rParts, 'cd-ins') };
  }

  function formatBytes(b) {
    if (b == null || isNaN(b)) return '—';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' KB';
    return (b / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function isTextExt(name) {
    return /\.(txt|md|json|js|ts|css|html|htm|xml|csv|tsv|yaml|yml|ini|cfg|bat|cmd|ps1|reg|py|cs|java|gradle|sh|log|sql)$/i.test(name || '');
  }

  function isCsvExt(nameOrExt) {
    return /\.(csv|tsv)$/i.test(String(nameOrExt || '').trim());
  }

  function isCsvNote(note) {
    if (!note) return false;
    return isCsvExt(note.fileExt) || isCsvExt(note.title) || isCsvExt(note.localFilePath);
  }

  function getNoteDelim(note, fallbackText) {
    if (note) {
      const ext = String(note.fileExt || '').toLowerCase();
      const title = String(note.title || '').toLowerCase();
      if (ext === '.tsv' || title.endsWith('.tsv')) return '\t';
    }
    if (global.BN_OFFICE && typeof global.BN_OFFICE.detectCsvDelimiter === 'function') {
      return global.BN_OFFICE.detectCsvDelimiter(fallbackText || '');
    }
    return ',';
  }

  function getNoteComparableText(note) {
    if (!note) return '';
    const hasContent = !!(note.content && String(note.content).trim());
    if (note.grid && !hasContent && global.BN_OFFICE && typeof global.BN_OFFICE.buildDelimitedText === 'function') {
      return global.BN_OFFICE.buildDelimitedText(note.grid, getNoteDelim(note, ''), true);
    }
    return String(note.content || '').replace(/^\uFEFF/, '');
  }

  // ------------------------------------------------------------------------
  // Runtime (non-persisted) data per compare job:
  //   folder maps/handles, note drafts (working copies), undo stack, collapsed dirs
  // ------------------------------------------------------------------------
  const jobRuntime = new Map();

  function getRuntime(jobId) {
    if (!jobRuntime.has(jobId)) {
      jobRuntime.set(jobId, {
        leftFiles: new Map(), rightFiles: new Map(), leftHandle: null, rightHandle: null,
        undoStack: [], activeDiffPos: -1,
        drafts: { left: null, right: null },
        collapsedDirs: new Set(),
        autoScan: { left: false, right: false }
      });
    }
    return jobRuntime.get(jobId);
  }

  async function scanWebDirectoryHandle(dirHandle, prefix, outMap) {
    for await (const [name, entry] of dirHandle.entries()) {
      const rel = prefix ? prefix + '/' + name : name;
      if (entry.kind === 'directory') {
        await scanWebDirectoryHandle(entry, rel, outMap);
      } else if (entry.kind === 'file') {
        const file = await entry.getFile();
        const buf = new Uint8Array(await file.arrayBuffer());
        const hash = await sha256Hex(buf);
        outMap.set(rel, { relPath: rel, size: file.size, sha256: hash, isText: isTextExt(name), file, handle: entry });
      }
    }
  }

  // Legacy FileSystemEntry API (drag & drop of folders in every Chromium/WebView)
  function readAllDirEntries(dirEntry) {
    return new Promise((resolve) => {
      const reader = dirEntry.createReader();
      const all = [];
      const next = () => reader.readEntries((batch) => {
        if (!batch.length) resolve(all);
        else { all.push(...batch); next(); }
      }, () => resolve(all));
      next();
    });
  }
  function entryToFile(entry) { return new Promise((resolve) => entry.file(resolve, () => resolve(null))); }

  async function scanWebDirectoryEntry(dirEntry, prefix, outMap) {
    const entries = await readAllDirEntries(dirEntry);
    for (const entry of entries) {
      const rel = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory) {
        await scanWebDirectoryEntry(entry, rel, outMap);
      } else if (entry.isFile) {
        const file = await entryToFile(entry);
        if (!file) continue;
        const buf = new Uint8Array(await file.arrayBuffer());
        const hash = await sha256Hex(buf);
        outMap.set(rel, { relPath: rel, size: file.size, sha256: hash, isText: isTextExt(entry.name), file });
      }
    }
  }

  async function scanFileList(fileList) {
    const outMap = new Map();
    for (const file of Array.from(fileList || [])) {
      const rawRel = file.webkitRelativePath || file.name;
      const parts = rawRel.split('/');
      const rel = parts.length > 1 ? parts.slice(1).join('/') : rawRel;
      const buf = new Uint8Array(await file.arrayBuffer());
      const hash = await sha256Hex(buf);
      outMap.set(rel, { relPath: rel, size: file.size, sha256: hash, isText: isTextExt(file.name), file });
    }
    return outMap;
  }

  function baseName(p) { return String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || ''); }

  function updateFolderTitle(job) {
    job.title = `${baseName(job.leftFolderPath) || global.BN_I18N.t('cmpLeft')} vs ${baseName(job.rightFolderPath) || global.BN_I18N.t('cmpRight')}`;
  }

  async function loadFolderSide(job, side, folderPath) {
    const rt = getRuntime(job.id);
    if (global.BN_BRIDGE.isDesktop && folderPath) {
      const res = await global.BN_BRIDGE.scanFolderWithSha256(folderPath);
      const map = new Map();
      (res.files || []).forEach((f) => map.set(f.relPath, f));
      if (side === 'left') { job.leftFolderPath = folderPath; rt.leftFiles = map; rt.leftHandle = null; }
      else { job.rightFolderPath = folderPath; rt.rightFiles = map; rt.rightHandle = null; }
      rt.autoScan[side] = true;
      updateFolderTitle(job);
      global.BN_STORAGE.persist();
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------------
  // Drag & Drop capture / classification
  // DataTransfer contents vanish once the drop event returns, so everything
  // (text, File objects, folder entries, FS handles) is captured synchronously.
  // ------------------------------------------------------------------------
  function captureDrop(ev) {
    const dt = ev && ev.dataTransfer;
    const out = { text: '', html: '', noteId: '', files: [], entries: [], handles: [] };
    if (!dt) return out;
    try { out.text = dt.getData('text/plain') || ''; } catch (_) {}
    if (!out.text) { try { out.text = dt.getData('text/uri-list') || ''; } catch (_) {} }
    if (out.text.startsWith('note:')) out.noteId = out.text.slice(5);
    const items = dt.items ? Array.from(dt.items) : [];
    items.forEach((it) => {
      if (it.kind !== 'file') return;
      let entry = null, handleP = null, file = null;
      try { entry = typeof it.webkitGetAsEntry === 'function' ? it.webkitGetAsEntry() : null; } catch (_) {}
      try { handleP = typeof it.getAsFileSystemHandle === 'function' ? it.getAsFileSystemHandle().catch(() => null) : null; } catch (_) {}
      try { file = it.getAsFile(); } catch (_) {}
      out.files.push(file); out.entries.push(entry); out.handles.push(handleP);
    });
    if (!out.files.length && dt.files && dt.files.length) {
      out.files = Array.from(dt.files); out.entries = out.files.map(() => null); out.handles = out.files.map(() => null);
    }
    return out;
  }

  function hasDroppedFiles(cap) { return !!(cap && (cap.files.some(Boolean) || cap.entries.some(Boolean))); }

  // -> { folders: [{name, path?|entry?, handleP?}], files: [{file, path}], text, noteId }
  async function classifyDrop(cap) {
    const res = { folders: [], files: [], text: cap.text || '', noteId: cap.noteId || '' };
    const n = Math.max(cap.files.length, cap.entries.length);
    if (!n) return res;
    if (global.BN_BRIDGE.isDesktop && typeof global.BN_BRIDGE.resolveDroppedFiles === 'function') {
      const realFiles = cap.files.filter(Boolean);
      const r = await global.BN_BRIDGE.resolveDroppedFiles(realFiles);
      const items = (r && r.items) || [];
      if (items.length) {
        realFiles.forEach((f, i) => {
          const it = items.length === realFiles.length ? items[i] : items.find((x) => baseName(x.path) === f.name);
          if (it && it.isDir) res.folders.push({ name: f.name || baseName(it.path), path: it.path });
          else res.files.push({ file: f, path: it && it.isFile ? it.path : '' });
        });
        return res;
      }
    }
    for (let i = 0; i < n; i++) {
      const entry = cap.entries[i], f = cap.files[i];
      if (entry && entry.isDirectory) res.folders.push({ name: entry.name, entry, handleP: cap.handles[i] });
      else if (f) res.files.push({ file: f, path: '' });
    }
    return res;
  }

  async function loadDroppedFolder(job, side, info) {
    const rt = getRuntime(job.id);
    if (info.path && global.BN_BRIDGE.isDesktop) return loadFolderSide(job, side, info.path);
    let handle = null;
    try { handle = info.handleP ? await info.handleP : null; } catch (_) { handle = null; }
    const map = new Map();
    if (handle && handle.kind === 'directory') {
      try { await scanWebDirectoryHandle(handle, '', map); } catch (_) { handle = null; }
    }
    if (!handle && info.entry) await scanWebDirectoryEntry(info.entry, '', map);
    if (side === 'left') { job.leftFolderPath = info.name; rt.leftFiles = map; rt.leftHandle = handle; }
    else { job.rightFolderPath = info.name; rt.rightFiles = map; rt.rightHandle = handle; }
    rt.autoScan[side] = true;
    updateFolderTitle(job);
    global.BN_STORAGE.persist();
    return true;
  }

  // Two (or more) folders dropped anywhere -> a brand-new folder compare job
  async function createFolderCompareFromDrop(folders) {
    const job = global.BN_STORAGE.createCompareJob({ kind: 'folders', title: global.BN_I18N.t('newCompare') });
    await loadDroppedFolder(job, 'left', folders[0]);
    if (folders[1]) await loadDroppedFolder(job, 'right', folders[1]);
    global.BN_STORAGE.persist();
    return job;
  }

  // Reuses an existing local-file note for the same path, otherwise creates a hidden-from-focus local note
  function ensureNoteForDroppedFile(fileInfo, content) {
    const f = fileInfo.file;
    const name = (f && f.name) || baseName(fileInfo.path) || 'file.txt';
    const dot = name.lastIndexOf('.');
    const ext = dot !== -1 ? name.slice(dot).toLowerCase() : '';
    const isCsv = isCsvExt(ext) && global.BN_OFFICE && typeof global.BN_OFFICE.parseCsvText === 'function';
    const parsedGrid = isCsv ? global.BN_OFFICE.parseCsvText(content, ext === '.tsv' ? '\t' : undefined) : null;
    if (fileInfo.path) {
      const st = global.BN_STORAGE.getState();
      const existing = (st.notes || []).find((n) => !n.deleted && n.localFilePath && n.localFilePath.toLowerCase() === fileInfo.path.toLowerCase());
      if (existing) {
        if (!existing.dirty) {
          if (parsedGrid) global.BN_STORAGE.updateNote(existing.id, { content: '', grid: parsedGrid, fileExt: ext, dirty: false });
          else global.BN_STORAGE.updateNote(existing.id, { content, dirty: false });
        }
        return existing;
      }
    }
    return global.BN_STORAGE.createNote({
      title: name,
      content: parsedGrid ? '' : content,
      grid: parsedGrid,
      groupId: global.BN_STORAGE.ROOT_GROUP_ID,
      isLocalOnly: true,
      fileExt: ext,
      dirty: false,
      select: false,
      localFilePath: fileInfo.path || ''
    });
  }

  // ------------------------------------------------------------------------
  // Note drafts: compare edits never touch the real note until saved
  // ------------------------------------------------------------------------
  function syncDraft(rt, side, note) {
    if (!note) { rt.drafts[side] = null; return null; }
    let d = rt.drafts[side];
    const baseText = getNoteComparableText(note);
    if (!d || d.noteId !== note.id) d = rt.drafts[side] = { noteId: note.id, content: baseText, dirty: false };
    else if (!d.dirty) d.content = baseText;
    return d;
  }

  function refreshDirty(d) {
    if (!d) return;
    const n = global.BN_STORAGE.getNoteById(d.noteId);
    const normEol = (s) => String(s || '').replace(/\r\n/g, '\n');
    d.dirty = !!n && normEol(d.content) !== normEol(getNoteComparableText(n));
  }

  function dirtySides(job) {
    const rt = job && jobRuntime.get(job.id);
    if (!rt) return [];
    return ['left', 'right'].filter((s) => rt.drafts[s] && rt.drafts[s].dirty);
  }

  function hasUnsavedDrafts(job) { return dirtySides(job).length > 0; }

  async function saveDraftSide(job, side, callbacks) {
    const rt = getRuntime(job.id);
    const d = rt.drafts[side];
    if (!d || !d.dirty) return;
    const note = global.BN_STORAGE.getNoteById(d.noteId);
    if (!note) { d.dirty = false; return; }
    // Edit-protected note: nothing is written (not the note, not its file on disk); the draft is dropped
    if (note.protectEdit) {
      d.dirty = false;
      d.content = getNoteComparableText(note);
      if (callbacks && callbacks.onEditProtected) callbacks.onEditProtected(note);
      if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
      return;
    }
    const isGridBacked = !!note.grid && !(note.content && String(note.content).trim());
    if (isGridBacked && global.BN_OFFICE && typeof global.BN_OFFICE.parseCsvText === 'function') {
      const delim = getNoteDelim(note, d.content);
      const parsedGrid = global.BN_OFFICE.parseCsvText(d.content, delim);
      const clonedGrid = JSON.parse(JSON.stringify(note.grid));
      const activeIdx = Math.min(Math.max(0, Number(clonedGrid.activeSheet) || 0), Math.max(0, (clonedGrid.sheets || []).length - 1));
      if (!Array.isArray(clonedGrid.sheets) || !clonedGrid.sheets.length) {
        clonedGrid.sheets = parsedGrid.sheets;
      } else if (parsedGrid.sheets && parsedGrid.sheets[0]) {
        clonedGrid.sheets[activeIdx].rows = parsedGrid.sheets[0].rows;
      }
      global.BN_STORAGE.updateNote(note.id, { grid: clonedGrid });
      if (note.localFilePath && global.BN_BRIDGE.isDesktop) {
        try {
          await global.BN_BRIDGE.saveLocalFile(note.localFilePath, global.BN_OFFICE.buildDelimitedText(clonedGrid, delim, false));
          global.BN_STORAGE.updateNote(note.id, { dirty: false });
        } catch (_) {}
      }
    } else {
      global.BN_STORAGE.updateNote(note.id, { content: d.content });
      if (note.localFilePath && global.BN_BRIDGE.isDesktop) {
        try { await global.BN_BRIDGE.saveLocalFile(note.localFilePath, d.content); global.BN_STORAGE.updateNote(note.id, { dirty: false }); } catch (_) {}
      }
    }
    d.dirty = false;
    const other = rt.drafts[side === 'left' ? 'right' : 'left'];
    if (other && other.noteId === note.id && !other.dirty) other.content = getNoteComparableText(note);
    if (callbacks && callbacks.onNoteMutated) callbacks.onNoteMutated();
  }

  async function saveDrafts(job, callbacks) {
    if (!job) return false;
    const sides = dirtySides(job);
    for (const s of sides) await saveDraftSide(job, s, callbacks);
    return sides.length > 0;
  }

  function discardDrafts(job, sides) {
    const rt = getRuntime(job.id);
    (sides || ['left', 'right']).forEach((s) => { rt.drafts[s] = null; });
    rt.undoStack = []; rt.redoStack = [];
  }

  // Ask before a side with unsaved draft changes gets replaced
  function guardReplace(job, sides, proceed, callbacks) {
    const rt = getRuntime(job.id);
    const dirty = Array.from(new Set(sides)).filter((s) => rt.drafts[s] && rt.drafts[s].dirty);
    if (!dirty.length || !callbacks || typeof callbacks.onConfirmUnsaved !== 'function') {
      dirty.forEach((s) => { rt.drafts[s] = null; });
      proceed();
      return;
    }
    const names = dirty.map((s) => { const n = global.BN_STORAGE.getNoteById(rt.drafts[s].noteId); return (n && n.title) || global.BN_I18N.t('untitled'); });
    callbacks.onConfirmUnsaved({
      name: names.join(', '),
      onSave: async () => { for (const s of dirty) await saveDraftSide(job, s, callbacks); dirty.forEach((s) => { rt.drafts[s] = null; }); proceed(); },
      onSaveAs: async () => {
        for (const s of dirty) {
          const d = rt.drafts[s]; const n = global.BN_STORAGE.getNoteById(d.noteId);
          if (n && callbacks.onSaveDraftAs) await callbacks.onSaveDraftAs(n, d.content);
          rt.drafts[s] = null;
        }
        proceed();
      },
      onDiscard: () => { dirty.forEach((s) => { rt.drafts[s] = null; }); proceed(); }
    });
  }

  // ------------------------------------------------------------------------
  // Folder rows: full left & right index (tree order, directories first)
  // ------------------------------------------------------------------------
  function comparePaths(a, b) {
    const pa = a.split('/'), pb = b.split('/');
    const n = Math.min(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      if (pa[i] === pb[i]) continue;
      const aDir = i < pa.length - 1, bDir = i < pb.length - 1;
      if (aDir !== bDir) return aDir ? -1 : 1;
      return pa[i].localeCompare(pb[i], undefined, { sensitivity: 'base', numeric: true });
    }
    return pa.length - pb.length;
  }

  function buildFolderDiffRows(rt, query) {
    const allPaths = Array.from(new Set([...rt.leftFiles.keys(), ...rt.rightFiles.keys()])).sort(comparePaths);
    const q = (query || '').trim().toLowerCase();
    const rows = [];
    allPaths.forEach((rel) => {
      if (q && !rel.toLowerCase().includes(q)) return;
      const l = rt.leftFiles.get(rel) || null;
      const r = rt.rightFiles.get(rel) || null;
      let status = 'same';
      if (l && !r) status = 'rem';
      else if (!l && r) status = 'add';
      else if (l.size !== r.size || l.sha256 !== r.sha256) status = 'mod';
      rows.push({ relPath: rel, left: l, right: r, status });
    });
    return rows;
  }

  function buildFolderIndexRows(fileRows, rt) {
    const leftDirs = new Set(), rightDirs = new Set(), dirStatus = new Map();
    const addDirs = (keys, set) => { for (const k of keys) { const p = k.split('/'); for (let i = 1; i < p.length; i++) set.add(p.slice(0, i).join('/')); } };
    addDirs(rt.leftFiles.keys(), leftDirs); addDirs(rt.rightFiles.keys(), rightDirs);
    fileRows.forEach((r) => {
      const p = r.relPath.split('/');
      for (let i = 1; i < p.length; i++) {
        const d = p.slice(0, i).join('/');
        if (!dirStatus.has(d)) dirStatus.set(d, new Set());
        dirStatus.get(d).add(r.status);
      }
    });
    const out = [];
    let prev = [];
    fileRows.forEach((r, fileIdx) => {
      const parts = r.relPath.split('/');
      const dirs = parts.slice(0, -1);
      let c = 0;
      while (c < dirs.length && c < prev.length && dirs[c] === prev[c]) c++;
      for (let d = c; d < dirs.length; d++) {
        const dp = dirs.slice(0, d + 1).join('/');
        const hasLeft = leftDirs.has(dp), hasRight = rightDirs.has(dp);
        const st = dirStatus.get(dp) || new Set();
        let status = st.size === 1 ? Array.from(st)[0] : st.size > 1 ? 'mod' : 'same';
        if (!hasRight) status = 'rem'; else if (!hasLeft) status = 'add';
        out.push({ isDir: true, relPath: dp, name: dirs[d], depth: d, hasLeft, hasRight, status });
      }
      out.push({ isDir: false, relPath: r.relPath, fileIdx, row: r, name: parts[parts.length - 1], depth: dirs.length, hasLeft: !!r.left, hasRight: !!r.right, status: r.status });
      prev = dirs;
    });
    return out;
  }

  // ------------------------------------------------------------------------
  // Main Compare View Renderer
  // ------------------------------------------------------------------------
  function renderCompareView(job, callbacks) {
    const container = document.getElementById('compareView');
    if (!container || !job) return;
    const t = global.BN_I18N.t;
    const esc = global.BN_SEARCH.escapeHtml;
    const rt = getRuntime(job.id);
    const notes = global.BN_STORAGE.getActiveNotes();
    if (!rt.redoStack) rt.redoStack = [];
    if (rt.renderTimer) { clearTimeout(rt.renderTimer); rt.renderTimer = null; }
    // Keep the caret of a cell being edited across re-renders (typing pause, sync, sidebar refresh)
    if (!rt.caret) {
      const a = document.activeElement;
      if (a && container.contains(a) && a.hasAttribute && a.hasAttribute('data-cside')) {
        const ln = Number(a.getAttribute('data-cline'));
        if (ln >= 0) rt.caret = { side: a.getAttribute('data-cside'), line: ln, off: caretOffsets(a).start };
      }
    }

    // Preserve scroll position when re-rendering the same compare view (e.g. arrow copy, undo, save)
    const prevScroll = container.querySelector('#compareBodyScroll');
    const keepScroll = !!(rt.lastRenderedJobId === job.id && rt.lastRenderedKind === job.kind && prevScroll);
    const savedScrollTop = keepScroll ? prevScroll.scrollTop : 0;
    const savedScrollLeft = keepScroll ? prevScroll.scrollLeft : 0;

    const leftNote = job.kind === 'notes' && job.leftNoteId ? global.BN_STORAGE.getNoteById(job.leftNoteId) : null;
    const rightNote = job.kind === 'notes' && job.rightNoteId ? global.BN_STORAGE.getNoteById(job.rightNoteId) : null;
    const dL = job.kind === 'notes' ? syncDraft(rt, 'left', leftNote) : rt.drafts.left;
    const dR = job.kind === 'notes' ? syncDraft(rt, 'right', rightNote) : rt.drafts.right;

    // Desktop: re-scan persisted folder paths after an app restart
    if (job.kind === 'folders' && global.BN_BRIDGE.isDesktop) {
      ['left', 'right'].forEach((side) => {
        const p = side === 'left' ? job.leftFolderPath : job.rightFolderPath;
        const map = side === 'left' ? rt.leftFiles : rt.rightFiles;
        if (p && !map.size && !rt.autoScan[side] && /^([a-zA-Z]:[\\/]|\\\\)/.test(p)) {
          rt.autoScan[side] = true;
          loadFolderSide(job, side, p).then(() => renderCompareView(job, callbacks)).catch(() => {});
        }
      });
    }

    let diffRows = [];
    let fileRows = [];
    const stats = { same: 0, mod: 0, add: 0, rem: 0 };
    const filter = job.filter || 'all';
    const passFilter = (k) => (filter === 'diff' ? k !== 'same' : filter === 'same' ? k === 'same' : true);

    if (job.kind === 'notes') {
      if (dL || dR) {
        diffRows = computeLineDiff(dL ? dL.content : '', dR ? dR.content : '', {
          ignoreWhitespace: !!job.ignoreWhitespace,
          ignoreCase: !!job.ignoreCase
        });
        diffRows.forEach((r) => { stats[r.type] = (stats[r.type] || 0) + 1; });
        // Where a line typed into an empty (one-sided) cell gets inserted on that side
        let lastL = -1, lastR = -1;
        diffRows.forEach((r) => {
          if (r.lIdx >= 0) lastL = r.lIdx; else r.insL = lastL + 1;
          if (r.rIdx >= 0) lastR = r.rIdx; else r.insR = lastR + 1;
        });
      }
    } else {
      fileRows = buildFolderDiffRows(rt, job.folderSearch || '');
      fileRows.forEach((r) => { stats[r.status] = (stats[r.status] || 0) + 1; });
    }
    const visibleRows = job.kind === 'notes' ? diffRows.filter((r) => passFilter(r.type)) : fileRows.filter((r) => passFilter(r.status));

    const noteOptsHtml = (selId) => {
      const list = notes.slice();
      const sel = selId ? global.BN_STORAGE.getNoteById(selId) : null;
      if (sel && !list.some((n) => n.id === sel.id)) list.unshift(sel);
      return `<option value="" ${!sel ? 'selected' : ''}>— ${t('cmpPickNote')} —</option>` +
        list.map((n) => `<option value="${esc(n.id)}" ${sel && n.id === sel.id ? 'selected' : ''}>${esc(n.title || t('untitled'))}</option>`).join('');
    };
    const unsaved = dirtySides(job);
    // Same lines in another order? Offer to reorder one side (content stays identical, only the order changes)
    let reorder = null;
    if (job.kind === 'notes' && dL && dR && (stats.add + stats.rem + stats.mod) > 0) {
      const dOpts = { ignoreWhitespace: !!job.ignoreWhitespace, ignoreCase: !!job.ignoreCase };
      const rKey = dL.content + '\u0001' + dR.content + '\u0001' + JSON.stringify(dOpts);
      if (!rt.reorderCache || rt.reorderCache.key !== rKey) {
        let right = null, left = null;
        try { right = !(rightNote && rightNote.protectEdit) ? proposeReorder(dL.content, dR.content, dOpts) : null; } catch (_) {}
        try { left = !(leftNote && leftNote.protectEdit) ? proposeReorder(dR.content, dL.content, dOpts) : null; } catch (_) {}
        rt.reorderCache = { key: rKey, right, left };
      }
      if (rt.reorderDismissed !== rKey && (rt.reorderCache.right || rt.reorderCache.left)) reorder = rt.reorderCache;
    }
    const isCsvCompare = job.kind === 'notes' && (isCsvNote(leftNote) || isCsvNote(rightNote));
    const csvMode = isCsvCompare ? (job.csvViewMode || 'table') : 'raw';
    const csvDelim = isCsvCompare ? getNoteDelim(leftNote || rightNote, (dL && dL.content) || (dR && dR.content) || '') : ',';

    container.innerHTML = `
      <div class="compare-header">
        <div class="compare-row">
          <div class="compare-group">
            <div class="segmented">
              <button type="button" class="${job.kind === 'notes' ? 'active' : ''}" data-cmode="notes">📄 ${t('cmpModeNotes')}</button>
              <button type="button" class="${job.kind === 'folders' ? 'active' : ''}" data-cmode="folders">📁 ${t('cmpModeFolders')}</button>
            </div>
            <div class="segmented">
              <button type="button" class="${filter === 'all' ? 'active' : ''}" data-cfilter="all">${t('cmpFilterAll')}</button>
              <button type="button" class="${filter === 'diff' ? 'active' : ''}" data-cfilter="diff">${t('cmpFilterDiff')}</button>
              <button type="button" class="${filter === 'same' ? 'active' : ''}" data-cfilter="same">${t('cmpFilterSame')}</button>
            </div>
            ${isCsvCompare ? `
              <div class="segmented">
                <button type="button" class="${csvMode === 'table' ? 'active' : ''}" data-csvmode="table">📊 ${t('cmpViewTable')}</button>
                <button type="button" class="${csvMode === 'raw' ? 'active' : ''}" data-csvmode="raw">${t('cmpViewRaw')}</button>
              </div>` : ''}
          </div>
          <div class="compare-group">
            ${job.kind === 'notes' ? `
              <label class="compare-toggle-lbl"><input type="checkbox" id="cmpIgnoreWs" ${job.ignoreWhitespace ? 'checked' : ''} />${t('cmpIgnoreWs')}</label>
              <label class="compare-toggle-lbl"><input type="checkbox" id="cmpIgnoreCase" ${job.ignoreCase ? 'checked' : ''} />${t('cmpIgnoreCase')}</label>
              <button type="button" class="canvas-chip-btn" id="btnCmpPrev" title="${global.BN_I18N.t('cmpPrevDiff')}">▲</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpNext" title="${global.BN_I18N.t('cmpNextDiff')}">▼</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpCopyAllLR" title="${t('cmpCopyAllLR')}">${t('cmpAllShort')} →</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpCopyAllRL" title="${t('cmpCopyAllRL')}">← ${t('cmpAllShort')}</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpUndo" ${rt.undoStack.length ? '' : 'disabled'} title="${t('cmpUndo')} (Ctrl+Z)">↶</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpRedo" ${rt.redoStack.length ? '' : 'disabled'} title="${t('noteRedo')} (Ctrl+Y)">↷</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpExportDiff" title="${t('cmpExportDiff')}">.diff</button>
            ` : `
              <input id="cmpFolderSearch" class="bn-input" style="height:27px;width:160px;" placeholder="${t('searchPlaceholder')}" value="${esc(job.folderSearch || '')}" />
              <button type="button" class="canvas-chip-btn" id="btnCmpFolderAllLR" title="${t('cmpCopyAllLR')}">${t('cmpAllShort')} →</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpFolderAllRL" title="${t('cmpCopyAllRL')}">← ${t('cmpAllShort')}</button>
            `}
          </div>
        </div>

        ${job.kind === 'notes' ? `
          <div class="compare-selectors">
            <div class="compare-side-picker">
              <select id="cmpLeftNoteSel" class="compare-select ${unsaved.includes('left') ? 'dirty' : ''}">${noteOptsHtml(job.leftNoteId)}</select>
              <button type="button" class="canvas-chip-btn cmp-pick-file-btn" id="btnCmpPickLeftFile" title="${esc(t('cmpPickFile'))}">📂</button>
            </div>
            <button type="button" class="canvas-chip-btn" id="btnCmpSwap" title="${t('cmpSwap')}">⇄</button>
            <div class="compare-side-picker">
              <select id="cmpRightNoteSel" class="compare-select ${unsaved.includes('right') ? 'dirty' : ''}">${noteOptsHtml(job.rightNoteId)}</select>
              <button type="button" class="canvas-chip-btn cmp-pick-file-btn" id="btnCmpPickRightFile" title="${esc(t('cmpPickFile'))}">📂</button>
            </div>
            <input type="file" id="cmpSideFileInput" style="display:none;" />
          </div>
          ${unsaved.length ? `
            <div class="compare-unsaved-bar">
              <span class="compare-unsaved-text">● ${t('cmpDraftUnsaved')}</span>
              <button type="button" class="canvas-chip-btn primary" id="btnCmpSaveDrafts">💾 ${t('cmpDraftSave')}</button>
              <button type="button" class="canvas-chip-btn" id="btnCmpDiscardDrafts">${t('cmpDraftDiscard')}</button>
            </div>` : ''}
          ${reorder ? `
            <div class="compare-reorder-bar">
              <span class="compare-reorder-text">⇅ ${esc(t('cmpReorderHint', { n: Math.min(...[reorder.right, reorder.left].filter(Boolean).map((p) => p.moved)) }))}</span>
              ${reorder.right ? `<button type="button" class="canvas-chip-btn primary" id="btnCmpReorderRight" title="${esc(t('cmpReorderSafe'))}">${esc(t('cmpReorderRight'))}</button>` : ''}
              ${reorder.left ? `<button type="button" class="canvas-chip-btn" id="btnCmpReorderLeft" title="${esc(t('cmpReorderSafe'))}">${esc(t('cmpReorderLeft'))}</button>` : ''}
              <button type="button" class="canvas-chip-btn" id="btnCmpReorderDismiss" title="${esc(t('close'))}">×</button>
            </div>` : ''}
        ` : `
          <div class="folder-drop-grid">
            <div class="folder-drop-zone" id="cmpDropLeft" data-side="left">
              <div class="folder-drop-title">📂 ${t('cmpLeftFolder')}</div>
              <div class="folder-drop-path">${esc(job.leftFolderPath || t('cmpDropHint'))}</div>
            </div>
            <div class="folder-drop-zone" id="cmpDropRight" data-side="right">
              <div class="folder-drop-title">📂 ${t('cmpRightFolder')}</div>
              <div class="folder-drop-path">${esc(job.rightFolderPath || t('cmpDropHint'))}</div>
            </div>
          </div>
        `}

        <div class="compare-stats">
          <span class="cstat same">${t('cmpStatSame')}: ${stats.same}</span>
          <span class="cstat mod">${t('cmpStatMod')}: ${stats.mod}</span>
          <span class="cstat add">${t('cmpStatAdd')}: ${stats.add}</span>
          <span class="cstat rem">${t('cmpStatRem')}: ${stats.rem}</span>
        </div>
      </div>

      <div class="compare-body" id="compareBodyScroll">
        ${job.kind === 'notes'
          ? (dL || dR
              ? (csvMode === 'table'
                  ? renderCsvDiffTable(visibleRows, rt.activeDiffPos, csvDelim, leftNote && leftNote.title, rightNote && rightNote.title, true)
                  : renderNotesDiffTable(visibleRows, rt.activeDiffPos, { left: !!dL && !(leftNote && leftNote.protectEdit), right: !!dR && !(rightNote && rightNote.protectEdit) }))
              : `<div class="compare-empty-hint">${t('cmpEmptyNotesHint')}</div>`)
          : renderFolderIndexTable(job, buildFolderIndexRows(visibleRows, rt), rt, t, esc)}
      </div>
    `;

    bindCompareEvents(container, job, diffRows, visibleRows, callbacks);
    if (job.kind === 'notes') bindInlineEditing(container, job, callbacks);
    if (rt.caret) {
      const c = rt.caret; rt.caret = null;
      const cell = container.querySelector(`[data-cside="${c.side}"][data-cline="${c.line}"]`);
      if (cell) placeCaret(cell, c.off);
    }

    rt.lastRenderedJobId = job.id;
    rt.lastRenderedKind = job.kind;
    if (keepScroll) {
      const nextScroll = container.querySelector('#compareBodyScroll');
      if (nextScroll) {
        nextScroll.scrollTop = savedScrollTop;
        nextScroll.scrollLeft = savedScrollLeft;
      }
    }

    if (callbacks && callbacks.onRendered) callbacks.onRendered(container);

    // Keep the sidebar's unsaved (●) marker in sync with the draft state
    const dirtyKey = unsaved.join(',');
    if (rt.lastDirtyKey !== undefined && rt.lastDirtyKey !== dirtyKey && callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
    rt.lastDirtyKey = dirtyKey;
  }

  function renderCsvDiffTable(rows, activeDiffPos, delim, leftLabel, rightLabel, withTransfers) {
    const esc = global.BN_SEARCH.escapeHtml;
    const parseLine = global.BN_OFFICE && global.BN_OFFICE.parseCsvLine
      ? (s) => global.BN_OFFICE.parseCsvLine(s, delim || ',')
      : (s) => String(s || '').split(delim || ',');
    const colLbl = global.BN_OFFICE && global.BN_OFFICE.colLetter
      ? global.BN_OFFICE.colLetter
      : (idx) => String.fromCharCode(65 + (idx % 26));
    if (!rows.length) return `<div style="padding:28px;text-align:center;opacity:0.6;">${global.BN_I18N.t('cmpNoMatches')}</div>`;

    const parsed = rows.map((r) => ({
      row: r,
      lCells: r.type === 'add' ? [] : parseLine(r.left),
      rCells: r.type === 'rem' ? [] : parseLine(r.right)
    }));
    let maxCols = 1;
    parsed.forEach((p) => { maxCols = Math.max(maxCols, p.lCells.length, p.rCells.length); });
    maxCols = Math.min(24, maxCols);

    let colHdrsL = '<th class="diff-ln">#</th>';
    let colHdrsR = '<th class="diff-ln">#</th>';
    for (let c = 0; c < maxCols; c++) {
      const ch = colLbl(c);
      colHdrsL += `<th>${ch}</th>`;
      colHdrsR += `<th>${ch}</th>`;
    }
    const banner = (leftLabel || rightLabel)
      ? `<tr><th class="csv-side-banner" colspan="${maxCols + 1}">${esc(leftLabel || global.BN_I18N.t('cmpLeft'))}</th>` +
        (withTransfers ? `<th class="diff-mid"></th>` : '') +
        `<th class="csv-side-banner" colspan="${maxCols + 1}">${esc(rightLabel || global.BN_I18N.t('cmpRight'))}</th></tr>`
      : '';

    let diffCounter = 0;
    const trs = parsed.map((p, idx) => {
      const r = p.row;
      const isDiff = r.type !== 'same';
      const isActive = isDiff && diffCounter === activeDiffPos;
      if (isDiff) diffCounter++;
      let lTds = '', rTds = '';
      for (let c = 0; c < maxCols; c++) {
        const lv = c < p.lCells.length ? p.lCells[c] : '';
        const rv = c < p.rCells.length ? p.rCells[c] : '';
        const diffCell = r.type === 'mod' && lv !== rv;
        const lCls = r.type === 'rem' ? 'csv-cell-rem' : diffCell ? 'csv-cell-del' : '';
        const rCls = r.type === 'add' ? 'csv-cell-add' : diffCell ? 'csv-cell-ins' : '';
        lTds += `<td class="${lCls}" title="${esc(lv)}">${esc(lv)}</td>`;
        rTds += `<td class="${rCls}" title="${esc(rv)}">${esc(rv)}</td>`;
      }
      const midCell = withTransfers
        ? `<td class="diff-mid">${isDiff
            ? `<button type="button" class="diff-xfer-btn" data-xfer="lr" data-ridx="${idx}" title="${global.BN_I18N.t('cmpXferLR')}">→</button>` +
              `<button type="button" class="diff-xfer-btn" data-xfer="rl" data-ridx="${idx}" title="${global.BN_I18N.t('cmpXferRL')}">←</button>`
            : '·'}</td>`
        : '';
      return `<tr class="diff-row-${r.type} ${isActive ? 'diff-row-active' : ''}" data-diff-row="${isDiff ? '1' : '0'}">` +
        `<td class="diff-ln">${r.lIdx >= 0 ? r.lIdx + 1 : ''}</td>${lTds}` +
        midCell +
        `<td class="diff-ln">${r.rIdx >= 0 ? r.rIdx + 1 : ''}</td>${rTds}</tr>`;
    }).join('');

    return `<table class="csv-diff-table"><thead>${banner}<tr>${colHdrsL}${withTransfers ? '<th class="diff-mid">↔</th>' : ''}${colHdrsR}</tr></thead><tbody>${trs}</tbody></table>`;
  }

  function renderNotesDiffTable(rows, activeDiffPos, editable) {
    const esc = global.BN_SEARCH.escapeHtml;
    if (!rows.length) return `<div style="padding:28px;text-align:center;opacity:0.6;">${global.BN_I18N.t('cmpNoMatches')}</div>`;
    const ed = editable || {};
    // Each text cell is directly editable; data-cline = line index on that side (-1 = no line yet,
    // typing there inserts a new line at data-cins)
    // A side with no line here (the line exists only on the other side) shows a non-clickable placeholder;
    // it disappears by itself once both sides line up again
    const editAttrs = (side, idx) => (idx < 0
      ? ` data-ph="1" aria-hidden="true"`
      : ed[side] ? ` contenteditable="plaintext-only" spellcheck="false" data-cside="${side}" data-cline="${idx}" data-cins="${idx}"` : '');
    let diffCounter = 0;
    const trs = rows.map((r, idx) => {
      const isDiff = r.type !== 'same';
      const isActive = isDiff && diffCounter === activeDiffPos;
      if (isDiff) diffCounter++;
      let leftHtml = esc(r.left), rightHtml = esc(r.right);
      if (r.type === 'mod') {
        const wd = computeWordDiffHtml(r.left, r.right);
        leftHtml = wd.leftHtml; rightHtml = wd.rightHtml;
      }
      const midBtns = isDiff
        ? `<button type="button" class="diff-xfer-btn" data-xfer="lr" data-ridx="${idx}" title="${global.BN_I18N.t('cmpXferLR')}">→</button>` +
          `<button type="button" class="diff-xfer-btn" data-xfer="rl" data-ridx="${idx}" title="${global.BN_I18N.t('cmpXferRL')}">←</button>`
        : '·';
      return `<tr class="diff-row-${r.type} ${isActive ? 'diff-row-active' : ''}" data-diff-row="${isDiff ? '1' : '0'}">` +
        `<td class="diff-ln">${r.lIdx >= 0 ? r.lIdx + 1 : ''}</td>` +
        `<td class="diff-left${r.lIdx < 0 ? ' diff-ph' : ''}"${editAttrs('left', r.lIdx)}>${leftHtml}</td>` +
        `<td class="diff-mid">${midBtns}</td>` +
        `<td class="diff-ln">${r.rIdx >= 0 ? r.rIdx + 1 : ''}</td>` +
        `<td class="diff-right${r.rIdx < 0 ? ' diff-ph' : ''}"${editAttrs('right', r.rIdx)}>${rightHtml}</td></tr>`;
    }).join('');
    return `<table class="diff-table"><tbody>${trs}</tbody></table>`;
  }

  function renderFolderIndexTable(job, items, rt, t, esc) {
    if (!rt.leftFiles.size && !rt.rightFiles.size) return `<div class="compare-empty-hint">${t('cmpFolderEmpty')}</div>`;
    if (!items.length) return `<div class="compare-empty-hint">${t('cmpFolderNoMatch')}</div>`;
    const statusIcon = { same: '✓', mod: '≠', add: '+', rem: '−' };
    const statusLbl = { same: t('cmpStatusSame'), mod: t('cmpStatusMod'), rem: t('cmpStatusLeftOnly'), add: t('cmpStatusRightOnly') };
    const trs = [];
    let hideUnder = null;
    items.forEach((it) => {
      if (hideUnder && it.relPath.startsWith(hideUnder + '/')) return;
      hideUnder = null;
      const indent = `style="padding-left:${8 + it.depth * 16}px"`;
      if (it.isDir) {
        const collapsed = rt.collapsedDirs.has(it.relPath);
        if (collapsed) hideUnder = it.relPath;
        const cell = (present) => present
          ? `<span class="fidx-chev">${collapsed ? '▸' : '▾'}</span>📁 <span class="fidx-name">${esc(it.name)}</span>`
          : '';
        trs.push(`<tr class="fidx-row fidx-dir diff-row-${it.status}" data-fdir="${esc(it.relPath)}" title="${esc(it.relPath)}">` +
          `<td class="fidx-cell fidx-left ${it.hasLeft ? '' : 'fidx-missing'}" ${indent}>${cell(it.hasLeft)}</td>` +
          `<td class="fidx-size"></td>` +
          `<td class="diff-mid"><span class="fidx-status ${it.status}" title="${statusLbl[it.status] || ''}">${statusIcon[it.status] || ''}</span></td>` +
          `<td class="fidx-cell fidx-right ${it.hasRight ? '' : 'fidx-missing'}" ${indent}>${cell(it.hasRight)}</td>` +
          `<td class="fidx-size"></td></tr>`);
        return;
      }
      const r = it.row;
      const canDiffText = r.status === 'mod' && r.left && r.right && (r.left.isText || r.right.isText);
      const fileCell = (entry) => {
        if (!entry) return '';
        const nm = canDiffText
          ? `<button type="button" class="fdiff-path-btn" data-fdiff-open="${it.fileIdx}" title="${esc(r.relPath)}">🔍 ${esc(it.name)}</button>`
          : `<span class="fidx-name">📄 ${esc(it.name)}</span>`;
        return nm;
      };
      const xfer = r.status !== 'same'
        ? `${r.left ? `<button type="button" class="diff-xfer-btn" data-fxfer="lr" data-fidx="${it.fileIdx}" title="${global.BN_I18N.t('cmpCopyLR')}">→</button>` : ''}` +
          `${r.right ? `<button type="button" class="diff-xfer-btn" data-fxfer="rl" data-fidx="${it.fileIdx}" title="${global.BN_I18N.t('cmpCopyRL')}">←</button>` : ''}`
        : `<span class="fidx-status same" title="${statusLbl.same}">✓</span>`;
      trs.push(`<tr class="fidx-row diff-row-${r.status}">` +
        `<td class="fidx-cell fidx-left ${r.left ? '' : 'fidx-missing'}" ${indent} title="${r.left ? esc(r.relPath) + ' · SHA-256 ' + r.left.sha256 : ''}">${fileCell(r.left)}</td>` +
        `<td class="fidx-size">${r.left ? formatBytes(r.left.size) : ''}</td>` +
        `<td class="diff-mid">${xfer}</td>` +
        `<td class="fidx-cell fidx-right ${r.right ? '' : 'fidx-missing'}" ${indent} title="${r.right ? esc(r.relPath) + ' · SHA-256 ' + r.right.sha256 : ''}">${fileCell(r.right)}</td>` +
        `<td class="fidx-size">${r.right ? formatBytes(r.right.size) : ''}</td></tr>`);
    });
    return `<table class="fidx-table"><thead><tr>` +
      `<th>${esc(baseName(job.leftFolderPath) || t('cmpLeftFolder'))}</th><th class="fidx-size">${t('cmpSize')}</th><th></th>` +
      `<th>${esc(baseName(job.rightFolderPath) || t('cmpRightFolder'))}</th><th class="fidx-size">${t('cmpSize')}</th>` +
      `</tr></thead><tbody>${trs.join('')}</tbody></table>`;
  }

  function snapDrafts(rt) {
    return {
      left: rt.drafts.left ? { noteId: rt.drafts.left.noteId, content: rt.drafts.left.content } : null,
      right: rt.drafts.right ? { noteId: rt.drafts.right.noteId, content: rt.drafts.right.content } : null
    };
  }

  function pushUndo(rt) {
    rt.undoStack.push(snapDrafts(rt));
    if (rt.undoStack.length > 100) rt.undoStack.shift();
    rt.redoStack = [];
  }

  // Ctrl+Z / Ctrl+Y inside the compare view: steps through the compare's own edit history
  function undoRedo(job, callbacks, redo) {
    if (!job || job.kind !== 'notes') return false;
    const rt = getRuntime(job.id);
    if (!rt.redoStack) rt.redoStack = [];
    const from = redo ? rt.redoStack : rt.undoStack;
    const to = redo ? rt.undoStack : rt.redoStack;
    const snap = from.pop();
    if (!snap) return false;
    to.push(snapDrafts(rt));
    ['left', 'right'].forEach((s) => {
      const d = rt.drafts[s], sv = snap[s];
      if (d && sv && d.noteId === sv.noteId) { d.content = sv.content; refreshDirty(d); }
    });
    rt.typing = null;
    renderCompareView(job, callbacks);
    return true;
  }

  // ---- Inline editing helpers (caret as plain-text offsets inside a cell) ----
  function caretOffsets(cell) {
    const len = (cell.textContent || '').length;
    const sel = global.getSelection ? global.getSelection() : null;
    if (!sel || !sel.rangeCount) return { start: len, end: len };
    const r = sel.getRangeAt(0);
    if (!cell.contains(r.startContainer) || !cell.contains(r.endContainer)) return { start: len, end: len };
    const pre = document.createRange();
    pre.selectNodeContents(cell);
    pre.setEnd(r.startContainer, r.startOffset);
    const start = pre.toString().length;
    pre.setEnd(r.endContainer, r.endOffset);
    return { start, end: Math.max(start, pre.toString().length) };
  }

  function placeCaret(cell, off) {
    try {
      cell.focus({ preventScroll: true });
      const sel = global.getSelection();
      const range = document.createRange();
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      let left = Math.max(0, off), node = walker.nextNode(), placed = false;
      while (node) {
        const l = node.nodeValue.length;
        if (left <= l) { range.setStart(node, left); placed = true; break; }
        left -= l;
        const nx = walker.nextNode();
        if (!nx) { range.setStart(node, l); placed = true; break; }
        node = nx;
      }
      if (!placed) range.setStart(cell, 0);
      range.collapse(true);
      sel.removeAllRanges(); sel.addRange(range);
    } catch (_) {}
  }

  function draftLines(d) { return String((d && d.content) || '').replace(/\r\n/g, '\n').split('\n'); }

  // Writes `newText` (may contain \n -> several lines) into the cell's line and re-renders with the caret at `caretOff`
  function commitCellText(job, cell, newText, caretOff, callbacks, opts) {
    const rt = getRuntime(job.id);
    const side = cell.getAttribute('data-cside');
    const d = rt.drafts[side];
    if (!d) return;
    const line = Number(cell.getAttribute('data-cline'));
    const ins = Number(cell.getAttribute('data-cins')) || 0;
    const key = side + ':' + (line >= 0 ? line : ins);
    const now = Date.now();
    if ((opts && opts.forceUndo) || !rt.typing || rt.typing.key !== key || now - rt.typing.at > 1500) pushUndo(rt);
    const lines = draftLines(d);
    const parts = String(newText).replace(/\r\n?/g, '\n').split('\n');
    const at = line >= 0 ? Math.min(line, lines.length) : Math.min(ins, lines.length);
    lines.splice(at, line >= 0 ? 1 : 0, ...parts);
    d.content = lines.join('\n');
    refreshDirty(d);
    // Caret line/offset after the split
    let rem = Math.max(0, caretOff), k = 0;
    while (k < parts.length - 1 && rem > parts[k].length) { rem -= parts[k].length + 1; k++; }
    const structural = parts.length > 1 || line < 0;
    rt.typing = { key: side + ':' + (at + k), at: now };
    if (structural || (opts && opts.now)) {
      rt.caret = { side, line: at + k, off: rem };
      renderCompareView(job, callbacks);
    } else {
      scheduleEditRender(job, callbacks);
    }
  }

  function joinLines(job, cell, withPrev, callbacks) {
    const rt = getRuntime(job.id);
    const side = cell.getAttribute('data-cside');
    const d = rt.drafts[side];
    const line = Number(cell.getAttribute('data-cline'));
    if (!d || line < 0) return;
    const lines = draftLines(d);
    lines[line] = cell.textContent || '';
    const a = withPrev ? line - 1 : line;
    if (a < 0 || a + 1 >= lines.length) return;
    pushUndo(rt);
    const caret = lines[a].length;
    lines.splice(a, 2, lines[a] + lines[a + 1]);
    d.content = lines.join('\n');
    refreshDirty(d);
    rt.typing = null;
    rt.caret = { side, line: a, off: caret };
    renderCompareView(job, callbacks);
  }

  function scheduleEditRender(job, callbacks) {
    const rt = getRuntime(job.id);
    clearTimeout(rt.renderTimer);
    rt.renderTimer = setTimeout(function tick() {
      const a = document.activeElement;
      // Never rebuild under an IME composition or while an empty "new line" cell is focused (it has no line to restore to)
      if (rt.composing || (a && a.getAttribute && a.getAttribute('data-cline') === '-1')) { rt.renderTimer = setTimeout(tick, 400); return; }
      rt.renderTimer = null;
      renderCompareView(job, callbacks);
    }, 900);
  }

  function bindInlineEditing(container, job, callbacks) {
    const rt = getRuntime(job.id);
    container.querySelectorAll('[data-cside]').forEach((cell) => {
      cell.addEventListener('compositionstart', () => { rt.composing = true; });
      cell.addEventListener('compositionend', () => { rt.composing = false; });
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing) {
          e.preventDefault();
          const s = caretOffsets(cell), txt = cell.textContent || '';
          commitCellText(job, cell, txt.slice(0, s.start) + '\n' + txt.slice(s.end), s.start + 1, callbacks, { forceUndo: true });
        }
      });
      cell.addEventListener('beforeinput', (e) => {
        const it = e.inputType || '';
        const s = caretOffsets(cell), txt = cell.textContent || '';
        if (it === 'historyUndo' || it === 'historyRedo') { e.preventDefault(); undoRedo(job, callbacks, it === 'historyRedo'); return; }
        if (it === 'insertParagraph' || it === 'insertLineBreak') {
          e.preventDefault();
          commitCellText(job, cell, txt.slice(0, s.start) + '\n' + txt.slice(s.end), s.start + 1, callbacks, { forceUndo: true });
          return;
        }
        if (it === 'deleteContentBackward' && s.start === 0 && s.end === 0) { e.preventDefault(); joinLines(job, cell, true, callbacks); return; }
        if (it === 'deleteContentForward' && s.start === txt.length && s.end === txt.length) { e.preventDefault(); joinLines(job, cell, false, callbacks); return; }
        if (it === 'insertFromPaste' || it === 'insertFromDrop' || it === 'insertReplacementText' || it === 'insertText') {
          let data = e.data;
          if (data == null && e.dataTransfer) { try { data = e.dataTransfer.getData('text/plain'); } catch (_) { data = ''; } }
          if (data != null && /[\r\n]/.test(data)) {
            e.preventDefault();
            const clean = String(data).replace(/\r\n?/g, '\n');
            commitCellText(job, cell, txt.slice(0, s.start) + clean + txt.slice(s.end), s.start + clean.length, callbacks, { forceUndo: true });
          }
        }
      });
      cell.addEventListener('input', () => {
        const txt = cell.textContent || '';
        commitCellText(job, cell, txt, caretOffsets(cell).start, callbacks);
      });
      cell.addEventListener('focusout', (e) => {
        if (!rt.renderTimer) return;
        clearTimeout(rt.renderTimer); rt.renderTimer = null;
        const flush = () => { if (getRuntime(job.id).lastRenderedJobId === job.id && document.body.contains(container)) renderCompareView(job, callbacks); };
        const next = e.relatedTarget;
        if (next && next.hasAttribute && next.hasAttribute('data-cside')) { scheduleEditRender(job, callbacks); return; }
        // Focus went to a button/select/etc.: refresh only after that click has run, so it is never lost
        let done = false;
        const once = () => { if (done) return; done = true; document.removeEventListener('click', once, true); setTimeout(flush, 0); };
        document.addEventListener('click', once, true);
        setTimeout(once, 1500);
      });
    });
  }

  function applyNoteTransfer(job, row, dir, callbacks) {
    const rt = getRuntime(job.id);
    const dL = rt.drafts.left, dR = rt.drafts.right;
    if (!dL || !dR || !row) return;
    pushUndo(rt);
    const L = String(dL.content || '').split(/\r?\n/);
    const R = String(dR.content || '').split(/\r?\n/);
    if (dir === 'lr') {
      if (row.type === 'mod') R[row.rIdx] = row.left;
      else if (row.type === 'rem') {
        // insert after the right line that precedes this row
        R.splice(Math.min(insertIndexFor(job, row, 'right'), R.length), 0, row.left);
      } else if (row.type === 'add') R.splice(row.rIdx, 1);
      dR.content = R.join('\n'); refreshDirty(dR);
    } else {
      if (row.type === 'mod') L[row.lIdx] = row.right;
      else if (row.type === 'add') L.splice(Math.min(insertIndexFor(job, row, 'left'), L.length), 0, row.right);
      else if (row.type === 'rem') L.splice(row.lIdx, 1);
      dL.content = L.join('\n'); refreshDirty(dL);
    }
    renderCompareView(job, callbacks);
  }

  // Position on the target side where a one-sided line should be inserted
  function insertIndexFor(job, row, targetSide) {
    const rt = getRuntime(job.id);
    const rows = computeLineDiff(rt.drafts.left ? rt.drafts.left.content : '', rt.drafts.right ? rt.drafts.right.content : '', { ignoreWhitespace: !!job.ignoreWhitespace, ignoreCase: !!job.ignoreCase });
    const key = targetSide === 'right' ? 'rIdx' : 'lIdx';
    const srcKey = targetSide === 'right' ? 'lIdx' : 'rIdx';
    let pos = 0;
    for (const r of rows) {
      if (r[srcKey] === row[srcKey] && r.type === row.type) break;
      if (r[key] >= 0) pos = r[key] + 1;
    }
    return pos;
  }

  async function copyFolderFile(job, row, dir, callbacks, skipRender) {
    const rt = getRuntime(job.id);
    const srcEntry = dir === 'lr' ? row.left : row.right;
    if (!srcEntry) return;
    if (global.BN_BRIDGE.isDesktop && job.leftFolderPath && job.rightFolderPath && /^([a-zA-Z]:[\\/]|\\\\)/.test(job.leftFolderPath) && /^([a-zA-Z]:[\\/]|\\\\)/.test(job.rightFolderPath)) {
      const destBase = dir === 'lr' ? job.rightFolderPath : job.leftFolderPath;
      const srcBase = dir === 'lr' ? job.leftFolderPath : job.rightFolderPath;
      const sep = destBase.includes('\\') ? '\\' : '/';
      const srcPath = srcEntry.fullPath || (srcBase.replace(/[\\/]+$/, '') + sep + row.relPath.replace(/\//g, sep));
      const destPath = destBase.replace(/[\\/]+$/, '') + sep + row.relPath.replace(/\//g, sep);
      await global.BN_BRIDGE.copyFileBridge(srcPath, destPath);
      if (!skipRender) {
        await loadFolderSide(job, dir === 'lr' ? 'right' : 'left', destBase);
        renderCompareView(job, callbacks);
      }
      return;
    }
    // Web File System Access write or download fallback
    const targetHandle = dir === 'lr' ? rt.rightHandle : rt.leftHandle;
    if (targetHandle && srcEntry.file) {
      const parts = row.relPath.split('/');
      let curDir = targetHandle;
      for (let i = 0; i < parts.length - 1; i++) curDir = await curDir.getDirectoryHandle(parts[i], { create: true });
      const fh = await curDir.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(await srcEntry.file.arrayBuffer());
      await w.close();
      if (!skipRender) {
        const map = new Map();
        await scanWebDirectoryHandle(targetHandle, '', map);
        if (dir === 'lr') rt.rightFiles = map; else rt.leftFiles = map;
        renderCompareView(job, callbacks);
      }
      return;
    }
    if (srcEntry.file) {
      const url = URL.createObjectURL(srcEntry.file);
      const a = document.createElement('a'); a.href = url; a.download = srcEntry.file.name;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  async function rescanAfterBulkCopy(job, dir, callbacks) {
    const rt = getRuntime(job.id);
    const side = dir === 'lr' ? 'right' : 'left';
    const path = side === 'left' ? job.leftFolderPath : job.rightFolderPath;
    if (global.BN_BRIDGE.isDesktop && /^([a-zA-Z]:[\\/]|\\\\)/.test(path || '')) await loadFolderSide(job, side, path);
    else {
      const handle = side === 'left' ? rt.leftHandle : rt.rightHandle;
      if (handle) { const map = new Map(); await scanWebDirectoryHandle(handle, '', map); if (side === 'left') rt.leftFiles = map; else rt.rightFiles = map; }
    }
    renderCompareView(job, callbacks);
  }

  async function decodeFileSmartText(file) {
    const buf = await file.arrayBuffer();
    const u8 = new Uint8Array(buf);
    if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) {
      return new TextDecoder('utf-16le').decode(u8.subarray(2)).replace(/^\uFEFF/, '');
    }
    if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) {
      return new TextDecoder('utf-16be').decode(u8.subarray(2)).replace(/^\uFEFF/, '');
    }
    // Not valid UTF-8 (old Turkish ANSI / Windows-1254 file): read with the ANSI page instead of showing \uFFFD marks
    if (global.BN_ENCODING) {
      const r = global.BN_ENCODING.decode(u8);
      decodeFileSmartText.lastEncoding = r.encoding;
      return r.text.replace(/^\uFEFF/, '');
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(u8).replace(/^\uFEFF/, '');
  }

  function updateNotesTitle(job, callbacks) {
    const ln = job.leftNoteId ? global.BN_STORAGE.getNoteById(job.leftNoteId) : null;
    const rn = job.rightNoteId ? global.BN_STORAGE.getNoteById(job.rightNoteId) : null;
    job.title = ln || rn ? `${(ln && ln.title) || '—'} vs ${(rn && rn.title) || '—'}` : global.BN_I18N.t('newCompare');
    global.BN_STORAGE.persist();
    global.BN_STORAGE.notifyCloudDirty(); // file compares sync (folder compares never leave this computer)
    if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
  }

  // Unified drop handler for the compare body and folder drop zones.
  // `cap` MUST come from captureDrop() inside the event (fixes: dropped file lost after "Save" dialog).
  async function handleCompareDrop(job, side, cap, callbacks) {
    const rt = getRuntime(job.id);
    const cls = await classifyDrop(cap);

    if (cls.folders.length) {
      job.kind = 'folders';
      if (cls.folders.length >= 2) {
        await loadDroppedFolder(job, 'left', cls.folders[0]);
        await loadDroppedFolder(job, 'right', cls.folders[1]);
      } else {
        await loadDroppedFolder(job, side, cls.folders[0]);
      }
      global.BN_STORAGE.persist();
      if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
      renderCompareView(job, callbacks);
      return;
    }

    const assignments = [];
    if (cls.files.length >= 2) {
      assignments.push({ side: 'left', file: cls.files[0] }, { side: 'right', file: cls.files[1] });
    } else if (cls.files.length === 1) {
      assignments.push({ side, file: cls.files[0] });
    } else if (cls.noteId && global.BN_STORAGE.getNoteById(cls.noteId)) {
      assignments.push({ side, noteId: cls.noteId });
    } else if (cls.text && cls.text.trim()) {
      assignments.push({ side, text: cls.text });
    }
    if (!assignments.length) return;
    // Read file contents right away so nothing depends on the DataTransfer after a confirm dialog
    for (const a of assignments) if (a.file) a.content = await decodeFileSmartText(a.file.file);

    const apply = () => {
      job.kind = 'notes';
      for (const a of assignments) {
        let id = a.noteId;
        if (a.file) id = ensureNoteForDroppedFile(a.file, a.content).id;
        else if (!id && a.text != null) {
          const firstLine = (a.text.split(/\r?\n/).find((l) => l.trim()) || '').trim().slice(0, 60);
          id = global.BN_STORAGE.createNote({ title: firstLine, content: a.text, select: false }).id;
        }
        if (!id) continue;
        if (a.side === 'left') job.leftNoteId = id; else job.rightNoteId = id;
        rt.drafts[a.side] = null;
      }
      rt.undoStack = []; rt.redoStack = []; rt.activeDiffPos = -1;
      updateNotesTitle(job, callbacks);
      renderCompareView(job, callbacks);
    };
    if (job.kind === 'notes') guardReplace(job, assignments.map((a) => a.side), apply, callbacks);
    else apply();
  }

  function bindCompareEvents(container, job, diffRows, visibleRows, callbacks) {
    const rt = getRuntime(job.id);
    const t = global.BN_I18N.t;
    container.querySelectorAll('[data-cmode]').forEach((b) => b.addEventListener('click', () => {
      const nextKind = b.getAttribute('data-cmode');
      if (nextKind === job.kind) return;
      guardReplace(job, ['left', 'right'], () => {
        job.kind = nextKind;
        global.BN_STORAGE.persist();
        global.BN_STORAGE.notifyCloudDirty();
        renderCompareView(job, callbacks);
      }, callbacks);
    }));
    container.querySelectorAll('[data-cfilter]').forEach((b) => b.addEventListener('click', () => {
      job.filter = b.getAttribute('data-cfilter'); global.BN_STORAGE.persist(); if (job.kind === 'notes') global.BN_STORAGE.notifyCloudDirty(); renderCompareView(job, callbacks);
    }));
    container.querySelectorAll('[data-csvmode]').forEach((b) => b.addEventListener('click', () => {
      job.csvViewMode = b.getAttribute('data-csvmode'); global.BN_STORAGE.persist(); renderCompareView(job, callbacks);
    }));

    // Drag & drop onto the compare body (left / right half). Folders switch to folder mode automatically.
    const bodyScroll = container.querySelector('#compareBodyScroll');
    if (bodyScroll) {
      const detectSide = (ev) => {
        const rect = bodyScroll.getBoundingClientRect();
        return (ev.clientX < rect.left + rect.width / 2) ? 'left' : 'right';
      };
      const clearDragSide = () => {
        bodyScroll.classList.remove('drag-side-left', 'drag-side-right');
        bodyScroll.removeAttribute('data-drop-label');
      };
      bodyScroll.addEventListener('dragover', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const side = detectSide(ev);
        bodyScroll.classList.toggle('drag-side-left', side === 'left');
        bodyScroll.classList.toggle('drag-side-right', side === 'right');
        bodyScroll.setAttribute('data-drop-label', side === 'left' ? t('cmpDropLeftHint') : t('cmpDropRightHint'));
      });
      bodyScroll.addEventListener('dragleave', (ev) => {
        if (!bodyScroll.contains(ev.relatedTarget)) clearDragSide();
      });
      bodyScroll.addEventListener('drop', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const side = detectSide(ev);
        clearDragSide();
        const cap = captureDrop(ev);
        handleCompareDrop(job, side, cap, callbacks).catch((err) => console.warn('Compare drop failed:', err));
      });
    }

    if (job.kind === 'notes') {
      const lSel = container.querySelector('#cmpLeftNoteSel'), rSel = container.querySelector('#cmpRightNoteSel');
      const rerender = () => renderCompareView(job, callbacks);
      lSel.addEventListener('change', () => {
        const val = lSel.value;
        guardReplace(job, ['left'], () => { job.leftNoteId = val; rt.undoStack = []; rt.redoStack = []; updateNotesTitle(job, callbacks); rerender(); }, callbacks);
        lSel.value = job.leftNoteId || '';
      });
      rSel.addEventListener('change', () => {
        const val = rSel.value;
        guardReplace(job, ['right'], () => { job.rightNoteId = val; rt.undoStack = []; rt.redoStack = []; updateNotesTitle(job, callbacks); rerender(); }, callbacks);
        rSel.value = job.rightNoteId || '';
      });
      const sideFileInput = container.querySelector('#cmpSideFileInput');
      let pendingPickSide = 'left';
      const triggerPickSide = (side) => {
        if (!sideFileInput) return;
        pendingPickSide = side;
        sideFileInput.value = '';
        sideFileInput.click();
      };
      const btnPickL = container.querySelector('#btnCmpPickLeftFile');
      const btnPickR = container.querySelector('#btnCmpPickRightFile');
      if (btnPickL) btnPickL.addEventListener('click', () => triggerPickSide('left'));
      if (btnPickR) btnPickR.addEventListener('click', () => triggerPickSide('right'));
      if (sideFileInput) sideFileInput.addEventListener('change', async () => {
        const file = sideFileInput.files && sideFileInput.files[0];
        if (!file) return;
        const side = pendingPickSide;
        let content = '';
        const ext = (file.name && file.name.lastIndexOf('.') !== -1) ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
        if (global.BN_OFFICE && (ext === '.docx' || ext === '.doc' || ext === '.xlsx' || ext === '.xls')) {
          try {
            const buf = await file.arrayBuffer();
            if (ext === '.docx') content = (await global.BN_OFFICE.parseDocxBuffer(buf, file.name)).content || '';
            else if (ext === '.doc') content = (await global.BN_OFFICE.parseLegacyDocBuffer(buf, file.name)).content || '';
            else if (ext === '.xlsx') {
              const g = await global.BN_OFFICE.parseXlsxBuffer(buf);
              content = global.BN_OFFICE.buildDelimitedText(g, ',', false);
            } else {
              content = await decodeFileSmartText(file);
            }
          } catch (_) {
            content = await decodeFileSmartText(file);
          }
        } else {
          content = await decodeFileSmartText(file);
        }
        const applyPicked = () => {
          const note = ensureNoteForDroppedFile({ file, path: file.path || '' }, content);
          if (!note) return;
          if (side === 'left') job.leftNoteId = note.id; else job.rightNoteId = note.id;
          rt.drafts[side] = null;
          rt.undoStack = []; rt.redoStack = [];
          rt.activeDiffPos = -1;
          updateNotesTitle(job, callbacks);
          rerender();
        };
        guardReplace(job, [side], applyPicked, callbacks);
      });
      container.querySelector('#btnCmpSwap').addEventListener('click', () => {
        const tmp = job.leftNoteId; job.leftNoteId = job.rightNoteId; job.rightNoteId = tmp;
        const d = rt.drafts.left; rt.drafts.left = rt.drafts.right; rt.drafts.right = d;
        rt.undoStack = []; rt.redoStack = [];
        updateNotesTitle(job, callbacks); rerender();
      });
      container.querySelector('#cmpIgnoreWs').addEventListener('change', (e) => { job.ignoreWhitespace = e.target.checked; global.BN_STORAGE.persist(); if (job.kind === 'notes') global.BN_STORAGE.notifyCloudDirty(); rerender(); });
      container.querySelector('#cmpIgnoreCase').addEventListener('change', (e) => { job.ignoreCase = e.target.checked; global.BN_STORAGE.persist(); if (job.kind === 'notes') global.BN_STORAGE.notifyCloudDirty(); rerender(); });

      const jumpDiff = (delta) => {
        const els = Array.from(container.querySelectorAll('tr[data-diff-row="1"]'));
        if (!els.length) return;
        rt.activeDiffPos = (rt.activeDiffPos + delta + els.length) % els.length;
        rerender();
        const activeEl = container.querySelector('tr.diff-row-active');
        if (activeEl) activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      container.querySelector('#btnCmpPrev').addEventListener('click', () => jumpDiff(-1));
      container.querySelector('#btnCmpNext').addEventListener('click', () => jumpDiff(1));

      container.querySelector('#btnCmpCopyAllLR').addEventListener('click', () => {
        const dL = rt.drafts.left, dR = rt.drafts.right; if (!dL || !dR) return;
        pushUndo(rt); dR.content = dL.content; refreshDirty(dR); rerender();
      });
      container.querySelector('#btnCmpCopyAllRL').addEventListener('click', () => {
        const dL = rt.drafts.left, dR = rt.drafts.right; if (!dL || !dR) return;
        pushUndo(rt); dL.content = dR.content; refreshDirty(dL); rerender();
      });
      container.querySelector('#btnCmpUndo').addEventListener('click', () => { undoRedo(job, callbacks, false); });
      const redoBtn = container.querySelector('#btnCmpRedo');
      if (redoBtn) redoBtn.addEventListener('click', () => { undoRedo(job, callbacks, true); });
      container.querySelector('#btnCmpExportDiff').addEventListener('click', () => {
        const lines = diffRows.map((r) => (r.type === 'same' ? '  ' + r.left : r.type === 'rem' ? '- ' + r.left : r.type === 'add' ? '+ ' + r.right : `- ${r.left}\n+ ${r.right}`));
        const diffText = lines.join('\n');
        const fname = (job.title || 'compare').replace(/[\\/:*?"<>|]/g, '_') + '.diff';
        if (global.BN_BRIDGE && global.BN_BRIDGE.isAndroid && global.ByteNotesAndroid) {
          if (typeof global.ByteNotesAndroid.saveDownloadFile === 'function') {
            try {
              const ok = global.ByteNotesAndroid.saveDownloadFile(fname, diffText, 'text/plain');
              if (ok && callbacks && callbacks.onToast) callbacks.onToast(fname);
              if (ok) return;
            } catch (_) {}
          }
          if (typeof global.ByteNotesAndroid.shareNote === 'function') {
            try { global.ByteNotesAndroid.shareNote(fname, diffText); return; } catch (_) {}
          }
        }
        const blob = new Blob([diffText], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = fname;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
      container.querySelectorAll('[data-xfer]').forEach((b) => {
        b.addEventListener('click', () => applyNoteTransfer(job, visibleRows[Number(b.getAttribute('data-ridx'))], b.getAttribute('data-xfer'), callbacks));
      });
      const saveBtn = container.querySelector('#btnCmpSaveDrafts');
      if (saveBtn) saveBtn.addEventListener('click', async () => { await saveDrafts(job, callbacks); rerender(); });
      // Reorder one side to the other's line order: a pure permutation (checked again before writing)
      const applyReorder = (side) => {
        const cache = rt.reorderCache; const p = cache && cache[side];
        const d = rt.drafts[side];
        if (!p || !d) return;
        const sig = (s) => String(s || '').replace(/\r\n/g, '\n').split('\n').sort().join('\u0000');
        if (sig(p.text) !== sig(d.content)) return; // never changes the data, only the order
        pushUndo(rt);
        d.content = p.text; refreshDirty(d);
        rt.typing = null;
        rerender();
      };
      const reR = container.querySelector('#btnCmpReorderRight');
      if (reR) reR.addEventListener('click', () => applyReorder('right'));
      const reL = container.querySelector('#btnCmpReorderLeft');
      if (reL) reL.addEventListener('click', () => applyReorder('left'));
      const reX = container.querySelector('#btnCmpReorderDismiss');
      if (reX) reX.addEventListener('click', () => { rt.reorderDismissed = rt.reorderCache && rt.reorderCache.key; rerender(); });
      const discardBtn = container.querySelector('#btnCmpDiscardDrafts');
      if (discardBtn) discardBtn.addEventListener('click', () => { discardDrafts(job); rerender(); });
    } else {
      const fSearch = container.querySelector('#cmpFolderSearch');
      fSearch.addEventListener('input', () => {
        job.folderSearch = fSearch.value;
        const pos = fSearch.selectionStart;
        renderCompareView(job, callbacks);
        const again = document.getElementById('cmpFolderSearch');
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) {} }
      });

      const pickSideFolder = async (side) => {
        if (global.BN_BRIDGE.isDesktop) {
          try { const res = await global.BN_BRIDGE.pickFolder(); if (res && res.path) { await loadFolderSide(job, side, res.path); if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged(); renderCompareView(job, callbacks); } } catch (_) {}
          return;
        }
        if (typeof global.showDirectoryPicker === 'function') {
          try {
            const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
            const map = new Map();
            await scanWebDirectoryHandle(handle, '', map);
            if (side === 'left') { job.leftFolderPath = handle.name; rt.leftHandle = handle; rt.leftFiles = map; }
            else { job.rightFolderPath = handle.name; rt.rightHandle = handle; rt.rightFiles = map; }
            updateFolderTitle(job);
            global.BN_STORAGE.persist();
            if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
            renderCompareView(job, callbacks);
            return;
          } catch (_) {}
        }
        // Mobile / Android fallback via webkitdirectory input
        const inp = document.createElement('input');
        inp.type = 'file'; inp.multiple = true; inp.setAttribute('webkitdirectory', '');
        inp.addEventListener('change', async () => {
          if (!inp.files || !inp.files.length) return;
          const map = await scanFileList(inp.files);
          const rootName = (inp.files[0].webkitRelativePath || 'Folder').split('/')[0];
          if (side === 'left') { job.leftFolderPath = rootName; rt.leftFiles = map; }
          else { job.rightFolderPath = rootName; rt.rightFiles = map; }
          updateFolderTitle(job);
          global.BN_STORAGE.persist();
          if (callbacks && callbacks.onTitleChanged) callbacks.onTitleChanged();
          renderCompareView(job, callbacks);
        });
        inp.click();
      };

      ['cmpDropLeft', 'cmpDropRight'].forEach((id) => {
        const zone = container.querySelector('#' + id);
        const side = zone.getAttribute('data-side');
        zone.addEventListener('click', () => pickSideFolder(side));
        zone.addEventListener('dragover', (ev) => { ev.preventDefault(); ev.stopPropagation(); zone.classList.add('drag-over'); });
        zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
        zone.addEventListener('drop', (ev) => {
          ev.preventDefault(); ev.stopPropagation(); zone.classList.remove('drag-over');
          const cap = captureDrop(ev);
          handleCompareDrop(job, side, cap, callbacks).catch((err) => console.warn('Compare drop failed:', err));
        });
      });

      container.querySelectorAll('[data-fdir]').forEach((tr) => {
        tr.addEventListener('click', (ev) => {
          if (ev.target.closest('button')) return;
          const p = tr.getAttribute('data-fdir');
          if (rt.collapsedDirs.has(p)) rt.collapsedDirs.delete(p); else rt.collapsedDirs.add(p);
          renderCompareView(job, callbacks);
        });
      });
      container.querySelectorAll('[data-fxfer]').forEach((b) => {
        b.addEventListener('click', () => copyFolderFile(job, visibleRows[Number(b.getAttribute('data-fidx'))], b.getAttribute('data-fxfer'), callbacks));
      });
      container.querySelector('#btnCmpFolderAllLR').addEventListener('click', async () => {
        for (const r of visibleRows) if (r.status === 'rem' || r.status === 'mod') await copyFolderFile(job, r, 'lr', callbacks, true);
        await rescanAfterBulkCopy(job, 'lr', callbacks);
      });
      container.querySelector('#btnCmpFolderAllRL').addEventListener('click', async () => {
        for (const r of visibleRows) if (r.status === 'add' || r.status === 'mod') await copyFolderFile(job, r, 'rl', callbacks, true);
        await rescanAfterBulkCopy(job, 'rl', callbacks);
      });
      container.querySelectorAll('[data-fdiff-open]').forEach((b) => {
        b.addEventListener('click', async () => {
          const row = visibleRows[Number(b.getAttribute('data-fdiff-open'))];
          if (!row || !row.left || !row.right) return;
          let lText = '', rText = '';
          if (global.BN_BRIDGE.isDesktop && row.left.fullPath && row.right.fullPath) {
            const lr = await global.BN_BRIDGE.readTextFileBridge(row.left.fullPath);
            const rr = await global.BN_BRIDGE.readTextFileBridge(row.right.fullPath);
            lText = (lr && lr.content) || ''; rText = (rr && rr.content) || '';
          } else if (row.left.file && row.right.file) {
            lText = await row.left.file.text(); rText = await row.right.file.text();
          }
          if (callbacks && callbacks.onOpenInlineFileDiff) callbacks.onOpenInlineFileDiff(row.relPath, lText, rText);
        });
      });
    }
  }

  global.BN_COMPARE = {
    sha256Hex,
    decodeFileSmartText,
    computeLineDiff,
    computeWordDiffHtml,
    lineSimilarity,
    loadFolderSide,
    renderCompareView,
    undoRedo,
    captureDrop,
    hasDroppedFiles,
    classifyDrop,
    createFolderCompareFromDrop,
    ensureNoteForDroppedFile,
    hasUnsavedDrafts,
    saveDrafts,
    isCsvExt,
    renderCsvDiffTable
  };
})(window);
