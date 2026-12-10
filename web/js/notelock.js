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
      return { salt: unb64(p[0]), iter, iv: unb64(p[2]), ct: unb64(p[3]) };
    } catch (_) { return null; }
  }

  async function deriveKey(password, salt, iter) {
    const base = await global.crypto.subtle.importKey('raw', te.encode(String(password)), 'PBKDF2', false, ['deriveKey']);
    return global.crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function encryptWith(key, salt, iter, plain) {
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const payload = te.encode(JSON.stringify({ c: String(plain.c || ''), h: plain.h || null, f: plain.f || '' }));
    const ct = await global.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
    return PREFIX + [b64(salt), iter, b64(iv), b64(ct)].join(':');
  }

  async function decryptWith(key, parsed) {
    const pt = await global.crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv }, key, parsed.ct);
    const o = JSON.parse(td.decode(pt));
    return { c: String((o && o.c) || ''), h: (o && typeof o.h === 'string') ? o.h : null, f: (o && typeof o.f === 'string') ? o.f : '' };
  }

  // New lock (or new password): returns the envelope; the note stays unlocked in this session
  async function lock(noteId, password, plain) {
    if (!available()) throw new Error('WebCrypto unavailable');
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveKey(password, salt, ITERATIONS);
    const env = await encryptWith(key, salt, ITERATIONS, plain);
    sessions.set(noteId, { key, salt, iter: ITERATIONS, cipher: env, plain: { c: String(plain.c || ''), h: plain.h || null, f: plain.f || '' } });
    return env;
  }

  // Returns the plaintext, or null for a wrong password
  async function unlock(note, password) {
    const parsed = parse(note && note.content);
    if (!parsed || !available()) return null;
    const key = await deriveKey(password, parsed.salt, parsed.iter);
    let plain;
    try { plain = await decryptWith(key, parsed); } catch (_) { return null; }
    sessions.set(note.id, { key, salt: parsed.salt, iter: parsed.iter, cipher: note.content, plain });
    return plain;
  }

  // Plaintext of an unlocked note whose stored envelope is the one we decrypted/wrote; else null
  function getPlain(note) {
    const s = note && sessions.get(note.id);
    if (!s || s.cipher !== note.content) return null;
    return s.plain;
  }
  function hasSession(noteId) { return sessions.has(noteId); }

  // The stored envelope changed (sync from another device): decrypt it with the session key.
  // Different salt (password changed elsewhere) or a failure -> the note locks again.
  async function refresh(note) {
    const s = note && sessions.get(note.id);
    if (!s) return false;
    if (s.cipher === note.content) return true;
    const parsed = parse(note.content);
    if (!parsed || b64(parsed.salt) !== b64(s.salt) || parsed.iter !== s.iter) { sessions.delete(note.id); return false; }
    try { s.plain = await decryptWith(s.key, parsed); s.cipher = note.content; return true; } catch (_) { sessions.delete(note.id); return false; }
  }

  // Store new plaintext for an unlocked note; returns the new envelope
  function setPlain(noteId, plain) {
    const s = sessions.get(noteId);
    if (!s) return false;
    s.plain = { c: String(plain.c || ''), h: plain.h || null, f: plain.f || '' };
    return true;
  }
  async function seal(noteId) {
    const s = sessions.get(noteId);
    if (!s) return null;
    const snap = { c: s.plain.c, h: s.plain.h, f: s.plain.f };
    return await encryptWith(s.key, s.salt, s.iter, snap);
  }
  function markSealed(noteId, env) { const s = sessions.get(noteId); if (s) s.cipher = env; }

  function forget(noteId) { sessions.delete(noteId); }
  function forgetAll() { sessions.clear(); }

  global.BN_NOTELOCK = { PREFIX, available, isEnvelope, isLocked, lock, unlock, getPlain, hasSession, refresh, setPlain, seal, markSealed, forget, forgetAll };
})(window);
