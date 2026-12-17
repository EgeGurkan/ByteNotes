/* ==========================================================================
   Byte Notes — Password-locked notes
   The note body is encrypted on this device (PBKDF2-SHA256 -> AES-GCM-256) and only the
   envelope "BNENC1:<salt>:<iterations>:<iv>:<ciphertext>" is stored and synced. The password
   and the key never leave the device; an unlocked note keeps its key in memory only until it
   is closed. Title, photos and attachments are not encrypted.
   ========================================================================== */
(function (global) {
  'use strict';

  const PREFIX = 'BNENC1:';
  const ITERATIONS = 210000;
  const sessions = new Map(); // noteId -> { key, salt, iter, cipher, plain: { c, h, f } }
  const te = new TextEncoder(), td = new TextDecoder();

  function b64(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function unb64(s) { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }

  function available() { return !!(global.crypto && global.crypto.subtle && global.crypto.getRandomValues); }
  function isEnvelope(text) { return typeof text === 'string' && text.startsWith(PREFIX); }
  function isLocked(note) { return !!(note && isEnvelope(note.content)); }

  function parse(env) {
    if (!isEnvelope(env)) return null;
    const p = env.slice(PREFIX.length).split(':');
    if (p.length !== 4) return null;
    try {
      const iter = parseInt(p[1], 10);
      if (!(iter >= 1000 && iter <= 5000000)) return null;
      const salt = unb64(p[0]);
      const iv = unb64(p[2]);
      const ct = unb64(p[3]);
      if (salt.length < 16 || iv.length !== 12 || ct.length < 16) return null;
      return { salt, iter, iv, ct };
    } catch (_) { return null; }
  }

  async function deriveKey(password, salt, iter) {
    const base = await global.crypto.subtle.importKey('raw', te.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    return global.crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encryptWith(key, salt, iter, plain) {
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const normC = String((plain && plain.c) || '').replace(/\r\n?/g, '\n');
    const payload = te.encode(JSON.stringify({ c: normC, h: (plain && plain.h) || null, f: (plain && plain.f) || '' }));
    const ct = await global.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
    return PREFIX + [b64(salt), iter, b64(iv), b64(ct)].join(':');
  }

  async function decryptWith(key, parsed) {
    const pt = await global.crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv }, key, parsed.ct);
    const o = JSON.parse(td.decode(pt));
    const normC = String((o && o.c) || '').replace(/\r\n?/g, '\n');
    return { c: normC, h: (o && typeof o.h === 'string' && o.h) ? o.h : null, f: (o && typeof o.f === 'string') ? o.f : '' };
  }

  // New lock (or new password): returns the envelope; the note stays unlocked in this session
  async function lock(noteId, password, plain) {
    if (!available()) throw new Error('WebCrypto unavailable');
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(password, salt, ITERATIONS);
    const normC = String((plain && plain.c) || '').replace(/\r\n?/g, '\n');
    const cleanPlain = { c: normC, h: (plain && plain.h) || null, f: (plain && plain.f) || '' };
    const env = await encryptWith(key, salt, ITERATIONS, cleanPlain);
    sessions.set(noteId, { key, salt, iter: ITERATIONS, cipher: env, plain: cleanPlain, gen: 1, dirty: false });
    return env;
  }

  // Returns the plaintext, or null for a wrong password
  async function unlock(note, password) {
    const parsed = parse(note && note.content);
    if (!parsed || !available()) return null;
    const key = await deriveKey(password, parsed.salt, parsed.iter);
    let plain;
    try { plain = await decryptWith(key, parsed); } catch (_) { return null; }
    sessions.set(note.id, { key, salt: parsed.salt, iter: parsed.iter, cipher: note.content, plain, gen: 1, dirty: false });
    return plain;
  }

  // Reuse already-derived credentials (avoids redundant 210k PBKDF2 when unlocking from widget)
  function adoptCredentials(noteId, creds, cipher) {
    if (!noteId || !creds || !creds.key || !creds.salt || !creds.plain) return false;
    sessions.set(noteId, {
      key: creds.key,
      salt: creds.salt,
      iter: creds.iter || ITERATIONS,
      cipher: String(cipher || ''),
      plain: { c: String(creds.plain.c || ''), h: creds.plain.h || null, f: creds.plain.f || '' },
      gen: 1,
      dirty: false
    });
    return true;
  }

  // Verify password and decrypt without altering the main app's unlocked session (used by timed widget unlock)
  async function verifyAndDecrypt(note, password) {
    const parsed = parse(note && note.content);
    if (!parsed || !available()) return null;
    const key = await deriveKey(password, parsed.salt, parsed.iter);
    let plain;
    try { plain = await decryptWith(key, parsed); } catch (_) { return null; }
    return { plain, key, salt: parsed.salt, iter: parsed.iter };
  }

  async function encryptWithCredentials(creds, plain) {
    if (!creds || !creds.key || !creds.salt || !available()) return null;
    return await encryptWith(creds.key, creds.salt, creds.iter || ITERATIONS, plain);
  }

  // Plaintext of an unlocked note whose stored envelope is the one we decrypted/wrote; else null
  function getPlain(note) {
    const s = note && sessions.get(note.id);
    if (!s || (!s.dirty && s.cipher !== note.content)) return null;
    return s.plain;
  }
  function getSessionPlain(noteId) {
    const s = noteId && sessions.get(noteId);
    return s ? s.plain : null;
  }
  function hasSession(noteId) { return sessions.has(noteId); }
  function sessionIds() { return Array.from(sessions.keys()); }
  function isDirty(noteId) { const s = noteId && sessions.get(noteId); return !!(s && s.dirty); }

  // The stored envelope changed (sync from another device): decrypt it with the session key.
  // Different salt (password changed elsewhere) or a failure -> the note locks again.
  // Never clobber unsealed local edits while s.dirty is true.
  async function refresh(note) {
    const s = note && sessions.get(note.id);
    if (!s) return false;
    if (s.dirty) return true;
    if (s.cipher === note.content) return true;
    const parsed = parse(note.content);
    if (!parsed || b64(parsed.salt) !== b64(s.salt) || parsed.iter !== s.iter) { sessions.delete(note.id); return false; }
    try { s.plain = await decryptWith(s.key, parsed); s.cipher = note.content; s.dirty = false; return true; } catch (_) { sessions.delete(note.id); return false; }
  }

  // Store new plaintext for an unlocked note; returns the new envelope
  function setPlain(noteId, plain) {
    const s = sessions.get(noteId);
    if (!s) return false;
    const normC = String((plain && plain.c) || '').replace(/\r\n?/g, '\n');
    s.plain = { c: normC, h: (plain && plain.h) || null, f: (plain && plain.f) || '' };
    s.gen = (s.gen || 0) + 1;
    s.dirty = true;
    return true;
  }
  function getGen(noteId) { const s = sessions.get(noteId); return s ? (s.gen || 0) : 0; }
  async function seal(noteId) {
    const s = sessions.get(noteId);
    if (!s) return null;
    const snap = { c: s.plain.c, h: s.plain.h, f: s.plain.f };
    return await encryptWith(s.key, s.salt, s.iter, snap);
  }
  function markSealed(noteId, env, sealedGen) {
    const s = sessions.get(noteId);
    if (!s) return;
    s.cipher = env;
    if (sealedGen === undefined || sealedGen === s.gen) s.dirty = false;
  }

  function forget(noteId) { sessions.delete(noteId); }
  function forgetAll() { sessions.clear(); }

  global.BN_NOTELOCK = { PREFIX, available, isEnvelope, isLocked, lock, unlock, adoptCredentials, verifyAndDecrypt, encryptWithCredentials, getPlain, getSessionPlain, getGen, hasSession, sessionIds, isDirty, refresh, setPlain, seal, markSealed, forget, forgetAll };
})(window);
