/* Stoic Ranger Dashboard — app lock, the part without Electron (0.3.0, remark #11). Same design as SR_Comms 0.3.0 and
   SR Field Kit 0.10.0 (LockCore.java there), so all apps behave the same. Plain Node, so tools/test-lock.mjs checks it.

   A master key K (32 random bytes) is kept twice, each copy encrypted with AES-256-GCM:
    - with a key from the passcode: PBKDF2-HMAC-SHA256, 600,000 rounds, random salt;
    - with a key from the recovery key: HMAC-SHA256(recovery key, "SR Dashboard app lock recovery v1") (24 random
      characters from a 32-letter alphabet = 120 bits, so no slow derivation is needed).
   On the PC both copies are additionally sealed with the system's key store where there is one (Windows: DPAPI of the
   user account; Linux: the keyring), see main.js. Like Field Kit 0.10.0 the lock only guards the app: K encrypts
   nothing yet (the dashboard keeps no data of its own; database.xlsx stays plain Excel, rule 10).

   Attempts: counted before the check (closing the app in the middle does not help), reset by a correct unlock;
   after 3 wrong passcodes in a row only the recovery key opens the app.
   Emergency wipe: when switched on, "00" + the correct passcode wipes instead of opening. New passcodes may not
   start with "00", so "00..." is never a passcode of its own. */
'use strict';
const crypto = require('crypto');

const ITER = 600000, MAX_FAILS = 3, MIN_LEN = 6;
const RK_INFO = Buffer.from('SR Dashboard app lock recovery v1', 'utf8');
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const OK = 'ok', WRONG = 'wrong', BLOCKED = 'blocked', WIPE = 'wipe';

/** null = fine, else the reason (shown as is). */
function checkNewPasscode(pc) {
  if (typeof pc !== 'string' || pc.length < MIN_LEN) return `The passcode needs at least ${MIN_LEN} characters.`;
  if (pc.startsWith('00')) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
  if (pc.length > 64) return 'The passcode is too long (at most 64 characters).';
  return null;
}
/** The recovery key as typed: letters and digits only, upper case (dashes and spaces ignored); null if not 24 long. */
function recoveryBytes(typed) {
  const t = String(typed || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return t.length === 24 ? Buffer.from(t, 'utf8') : null;
}
function newRecoveryKey() {
  const r = crypto.randomBytes(24); let s = '';
  for (let i = 0; i < 24; i++) { s += ABC[r[i] % 32]; if (i % 4 === 3 && i < 23) s += '-'; }
  return s;
}

function gcm(enc, key, data) {
  if (enc) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([iv, ct, c.getAuthTag()]);
  }
  if (data.length < 28) throw new Error('short');
  const d = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]);
}
const pbkdf2 = (pc, salt, it) => new Promise((res, rej) => crypto.pbkdf2(Buffer.from(pc, 'utf8'), salt, it, 32, 'sha256', (e, k) => e ? rej(e) : res(k)));
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

async function wrapPasscode(k, pc) {
  const salt = crypto.randomBytes(16), kek = await pbkdf2(pc, salt, ITER);
  try { return JSON.stringify({ v: 1, s: salt.toString('base64'), i: ITER, w: gcm(true, kek, k).toString('base64') }); } finally { kek.fill(0); }
}
/** K, or null when the passcode is wrong. */
async function unwrapPasscode(blob, pc) {
  try {
    const o = JSON.parse(blob); if (!o.s || !o.w || !(o.i >= 100000)) return null;
    const kek = await pbkdf2(String(pc), Buffer.from(o.s, 'base64'), o.i);
    try { return gcm(false, kek, Buffer.from(o.w, 'base64')); } finally { kek.fill(0); }
  } catch (e) { return null; }
}
function wrapRecovery(k, rk) { const kek = hmac(rk, RK_INFO); try { return JSON.stringify({ v: 1, w: gcm(true, kek, k).toString('base64') }); } finally { kek.fill(0); } }
function unwrapRecovery(blob, rk) {
  try { const o = JSON.parse(blob); if (!o.w || !rk || rk.length < 16) return null; const kek = hmac(rk, RK_INFO); try { return gcm(false, kek, Buffer.from(o.w, 'base64')); } finally { kek.fill(0); } }
  catch (e) { return null; }
}

/** One unlock attempt. store: { fails(), setFails(n) (must be saved before it returns), wipeArmed(), pcBlob() }.
    allowWipe = false for confirmations inside Settings (there "00…" is just a wrong passcode). */
async function attempt(store, input, allowWipe) {
  let f = store.fails();
  if (f >= MAX_FAILS) return { code: BLOCKED, fails: f };
  store.setFails(++f);                                    // counted first
  input = typeof input === 'string' ? input : '';
  if (allowWipe && store.wipeArmed() && input.length > 2 && input.startsWith('00')) {
    const k = await unwrapPasscode(store.pcBlob(), input.slice(2));
    if (k) return { code: WIPE, fails: f, key: k };
  }
  const k = await unwrapPasscode(store.pcBlob(), input);
  if (k) { store.setFails(0); return { code: OK, fails: 0, key: k }; }
  return { code: f >= MAX_FAILS ? BLOCKED : WRONG, fails: f };
}

module.exports = { ITER, MAX_FAILS, MIN_LEN, OK, WRONG, BLOCKED, WIPE, checkNewPasscode, recoveryBytes, newRecoveryKey,
  wrapPasscode, unwrapPasscode, wrapRecovery, unwrapRecovery, attempt, newKey: () => crypto.randomBytes(32) };
