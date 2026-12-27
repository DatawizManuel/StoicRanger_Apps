/* Stoic Ranger web app (iPhone, iPad, any browser) — stands in for the Android shell (MainActivity.java).
   The app code in app/src/main/assets/www runs unchanged: sr/hub.js talks to window.SRNative exactly as on
   Android, and this file answers.

   Storage: IndexedDB "stoic-ranger" (one store "files"; keys "sr/db.json", "sr/db.bak.json", "sr/backups/…", and
   since 1.0.1 "sr/thoughts.json", "sr/thoughts.bak.json", "sr/backups-thoughts/…" for Daily Thoughts),
   plus a localStorage mirror of each file when it fits, so a save that iOS cuts short still leaves a copy. The
   bridge is synchronous (loadDb, saveDb …), so boot() loads the files into memory first, then loads the page's
   scripts and fires DOMContentLoaded for them. Each page (home, gun/, training/, drills/) boots the same way. */
'use strict';
(() => {
const CFG = window.SR_WEB;                       // written by tools/build-web.mjs: {version, code, root, scripts, lock}
const APP = 'sr';
const IDB_NAME = 'stoic-ranger', STORE = 'files';
const LS_MIRROR = 'sr.db', LS_MIRROR_MAX = 2000000;
const DATA = ['thoughts', 'xlsxbase'];            // files of their own next to db.json (1.0.1; xlsxbase 1.1.0), see loadData()
const mem = new Map();                           // key -> string, the synchronous view of the stored files

/* ---------- IndexedDB ---------- */
let idbP = null;
const idb = () => idbP || (idbP = new Promise((res, rej) => {
  const r = indexedDB.open(IDB_NAME, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
const idbGet = keys => idb().then(d => new Promise(res => {
  const out = {}, t = d.transaction(STORE, 'readonly'), s = t.objectStore(STORE);
  keys.forEach(k => { const q = s.get(k); q.onsuccess = () => { if (typeof q.result === 'string') out[k] = q.result; }; });
  t.oncomplete = () => res(out); t.onerror = t.onabort = () => res(out);
})).catch(() => ({}));
const idbKeys = prefix => idb().then(d => new Promise(res => {
  const q = d.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys(IDBKeyRange.bound(prefix, prefix + '￿'));
  q.onsuccess = () => res(q.result || []); q.onerror = () => res([]);
})).catch(() => []);
/** Writes run one after another in call order; each is one transaction (all keys or none). */
let queue = Promise.resolve();
const idbPut = (puts, dels = []) => (queue = queue.then(() => idb().then(d => new Promise(res => {
  const t = d.transaction(STORE, 'readwrite'), s = t.objectStore(STORE);
  Object.keys(puts).forEach(k => s.put(puts[k], k));
  dels.forEach(k => s.delete(k));
  t.oncomplete = () => res(true);
  t.onerror = t.onabort = () => { console.error('Stoic Ranger: storage write failed', t.error); warnSave(); res(false); };
})).catch(e => { console.error(e); warnSave(); return false; })));
const warnSave = () => { try { const t = document.getElementById('toast'); if (t) { t.textContent = 'Could not save data on this device. Save a backup (Data › Backup).'; t.classList.add('on', 'err'); } } catch (e) { } };

const k = (name, app = APP) => app + '/' + name;
const read = (name, app) => mem.get(k(name, app)) || '';
const updatedOf = txt => { try { return String(JSON.parse(txt).updated || ''); } catch (e) { return null; } };

/* ---------- boot: load into memory, then start the app ---------- */
async function load() {
  const keys = ['db', ...DATA].flatMap(n => [k(n + '.json'), k(n + '.bak.json')]);
  const got = await idbGet(keys);
  keys.forEach(key => { if (got[key] != null) mem.set(key, got[key]); });
}
const lsKey = n => n === 'db' ? LS_MIRROR : 'sr.' + n;
/** One file: keep the previous version as .bak, mirror into localStorage when it fits, write to IndexedDB. */
function writeFile(n, json) {
  const f = n + '.json', b = n + '.bak.json', prev = read(f), puts = { [k(f)]: json };
  if (prev) { puts[k(b)] = prev; mem.set(k(b), prev); }
  mem.set(k(f), json);
  try { if (json.length <= LS_MIRROR_MAX) localStorage.setItem(lsKey(n), json); else localStorage.removeItem(lsKey(n)); }
  catch (e) { try { localStorage.removeItem(lsKey(n)); } catch (e2) { } }
  idbPut(puts);
  return true;
}
/** Copy of a file under <app>/<dir>/ (newest 10 kept). */
function backupFile(n, dir, name) {
  const src = read(n + '.json');
  if (!src || !name || /[\/]|\.\./.test(name)) return false;
  idbPut({ [k(dir + '/' + name)]: src });
  idbKeys(k(dir + '/')).then(all => { if (all.length > 10) idbGet(all).then(got => {
    const sorted = all.sort((a, b) => (updatedOf(got[b]) || '').localeCompare(updatedOf(got[a]) || '') || b.localeCompare(a));
    idbPut({}, sorted.slice(10));
  }); });
  return true;
}

/* ---------- one-time password (Manuel 2026-10-28): asked once per device, then remembered ----------
   Only a PBKDF2 hash is in the code (CFG.lock, from tools/build-web.mjs). The unlock is kept in localStorage and
   IndexedDB under the hash, so a new password asks again. It keeps strangers out of the app, not a hacker out of the code. */
const UNLOCK_KEY = 'sr.unlock';
async function derive(pw) {
  const L = CFG.lock, enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(L.salt.match(/../g).map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: L.iterations }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function unlocked() {
  if (!CFG.lock) return true;
  try { if (localStorage.getItem(UNLOCK_KEY) === CFG.lock.hash) return true; } catch (e) { }
  const got = await idbGet([UNLOCK_KEY]);
  if (got[UNLOCK_KEY] === CFG.lock.hash) { try { localStorage.setItem(UNLOCK_KEY, CFG.lock.hash); } catch (e) { } return true; }
  return false;
}
function lockScreen() {
  const d = document.createElement('div');
  d.id = 'srLock';
  d.style.cssText = 'position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--bg,#f4f2ec);color:var(--fg,#1b1b18);font:16px/1.45 var(--f-body,system-ui)';
  d.innerHTML = `<form style="width:100%;max-width:360px;text-align:center" autocomplete="off">
    <img src="${CFG.root || ''}icon-180.png" alt="" width="96" height="96" style="border-radius:20px">
    <h2 style="margin:14px 0 4px;padding:0;border:0;font:700 22px var(--f-disp,system-ui);letter-spacing:.03em;text-transform:uppercase">${document.title.replace(/[<>&]/g, '')}</h2>
    <p style="margin:0 0 18px;color:var(--muted,#5d5b52)">Enter the password once to use the app on this device.</p>
    <input type="password" name="pw" placeholder="Password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go"
      style="width:100%;box-sizing:border-box;padding:12px;font:inherit;font-size:17px;border:1px solid var(--hair,#ccc);background:var(--card,#fff);color:inherit;border-radius:0">
    <button class="btn pri" style="width:100%;margin-top:10px">Unlock</button>
    <p data-msg role="alert" style="min-height:1.4em;margin:12px 0 0;color:var(--bad,#b3261e)"></p></form>`;
  document.body.appendChild(d);
  const f = d.querySelector('form'), msg = d.querySelector('[data-msg]'), btn = d.querySelector('button');
  return new Promise(res => {
    f.onsubmit = async e => {
      e.preventDefault();
      btn.disabled = true; msg.textContent = '';
      let h = '';
      try { h = await derive(f.pw.value); } catch (err) { msg.textContent = 'This browser cannot check the password (open the app via https).'; btn.disabled = false; return; }
      if (h !== CFG.lock.hash) { msg.textContent = 'Wrong password.'; f.pw.value = ''; f.pw.focus(); btn.disabled = false; return; }
      try { localStorage.setItem(UNLOCK_KEY, h); } catch (err) { }
      await idbPut({ [UNLOCK_KEY]: h });
      d.remove(); res();
    };
    setTimeout(() => f.pw.focus(), 50);
  });
}

async function boot() {
  if (navigator.serviceWorker && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register((CFG.root || '') + 'sw.js', { scope: CFG.root || './' }).catch(() => { });
  if (!(await unlocked())) await lockScreen();
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { }
  await load();
  await lockBoot();
  // The localStorage mirror wins only if it is newer (a save whose IndexedDB write did not finish) or IndexedDB holds a damaged copy.
  ['db', ...DATA].forEach(n => {
    let ls = ''; try { ls = localStorage.getItem(lsKey(n)) || ''; } catch (e) { }
    const own = read(n + '.json');
    if (ls && ls !== own) {
      const a = updatedOf(ls), b = own ? updatedOf(own) : '';
      if (a && (b === null || (b && a > b))) { mem.set(k(n + '.json'), ls); if (own) mem.set(k(n + '.bak.json'), own); idbPut({ [k(n + '.json')]: ls }); }
    }
  });
  for (const src of CFG.scripts) await new Promise(res => {
    const s = document.createElement('script'); s.src = src; s.async = false;
    s.onload = s.onerror = res; document.body.appendChild(s);
  });
  document.dispatchEvent(new Event('DOMContentLoaded'));
}

/* ---------- back from the background: the Android onResume ---------- */
const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
const dark = () => !!(mq && mq.matches);
const resume = () => { try { window.SR && SR.onResume && SR.onResume(); } catch (e) { console.error(e); } };
document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
if (mq && mq.addEventListener) mq.addEventListener('change', resume);

/* ---------- files: save, share, open ---------- */
const bytesOf = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
const callback = (cb, ok, msg, data) => { const f = window.SRNativeCallback; f && f(cb, data == null ? { ok, msg } : { ok, msg, data }); };
const download = (file) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
/** iOS only lets the share sheet open right after a tap. When the file took longer to make, ask for one more tap. */
function tapToShare(label, go) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;inset:0;z-index:99;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center';
  d.innerHTML = `<div style="background:var(--card,#fff);color:var(--fg,#111);width:100%;max-width:560px;padding:18px 16px calc(18px + env(safe-area-inset-bottom,0px));font:16px/1.4 var(--f-body,system-ui)">
    <p style="margin:0 0 14px">${label.replace(/[<>&]/g, '')}</p>
    <div style="display:flex;gap:10px"><button data-a="go" style="flex:1;padding:12px;font:inherit;font-weight:600;border:0;background:var(--accent,#333);color:#fff">Save / share</button>
    <button data-a="no" style="flex:1;padding:12px;font:inherit;border:1px solid var(--hair,#ccc);background:none;color:inherit">Cancel</button></div></div>`;
  document.body.appendChild(d);
  return new Promise(res => {
    d.querySelector('[data-a=go]').onclick = () => { d.remove(); res(go()); };
    d.querySelector('[data-a=no]').onclick = () => { d.remove(); res({ ok: false, msg: 'cancelled' }); };
  });
}
async function shareOrSave(name, mime, b64, text) {
  const file = new File([bytesOf(b64)], name, { type: mime || 'application/octet-stream' });
  const data = { files: [file] }; if (text) data.text = text;
  const canShare = navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch (e) { return false; } })();
  if (!canShare) { download(file); return { ok: true, msg: name }; }
  const share = () => navigator.share(data).then(() => ({ ok: true, msg: name }),
    e => e && e.name === 'AbortError' ? { ok: false, msg: 'cancelled' } : (download(file), { ok: true, msg: name }));
  try { await navigator.share(data); return { ok: true, msg: name }; }
  catch (e) {
    if (e && e.name === 'AbortError') return { ok: false, msg: 'cancelled' };
    if (e && e.name === 'NotAllowedError') return tapToShare(`${name} is ready.`, share);
    download(file); return { ok: true, msg: name };
  }
}

/* ---------- printing: A4 (or A5/A6 dope cards) through the browser's print dialog ---------- */
function print(html, job, size) {
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  const page = `<style>@page{size:${size || 'A4'} portrait;margin:0}</style>`;
  f.srcdoc = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, page + '</head>') : page + html;
  f.onload = () => setTimeout(() => {
    try { f.contentWindow.document.title = job || document.title; f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { console.error(e); }
    setTimeout(() => f.remove(), 60000);
  }, 400);
  document.body.appendChild(f);
}

/* ---------- the bridge ---------- */
/* ---------- app lock (1.7.0, remark #30): the same lock as on Android (Lock.java / LockCore.java) ----------
   Optional, off by default, set in Settings › App lock (sr/lock.js shows the screens). A master key K (32 random
   bytes) is kept twice, each copy AES-256-GCM encrypted: under PBKDF2-HMAC-SHA256 (600,000 rounds) of the passcode
   and under HMAC-SHA256 of the recovery key; same blob format as Android. 3 wrong passcodes in a row: only the
   recovery key opens. Opt-in "00" + passcode emergency wipe: this app's data in this browser only.
   It keeps the app closed; it does not encrypt the data (decided 2026-12-27). There is no fingerprint here.
   The one-time site password above is a separate, first gate (asked once per device); the app lock comes after it,
   on every start and after the chosen time away from the app.
   State: localStorage "sr.lock" (mirrored in IndexedDB). While open, K is kept in sessionStorage, so moving between
   the app's pages does not ask again; a new start of the app (new session) always starts locked. */
const LK = 'sr.lock', LK_IDB = 'sr/lock.json', LK_K = 'sr.lock.k', LK_AWAY = 'sr.lock.away', LK_SEEN = 'sr.lock.seen';
const LK_ITER = 600000, LK_MAX = 3, LK_RKINFO = 'SR Shooting app lock recovery v1';
const ss = { get: n => { try { return sessionStorage.getItem(n); } catch (e) { return null; } }, set: (n, v) => { try { sessionStorage.setItem(n, v); } catch (e) { } }, del: n => { try { sessionStorage.removeItem(n); } catch (e) { } } };
const lkState = () => { try { return JSON.parse(localStorage.getItem(LK) || 'null'); } catch (e) { return null; } };
const lkSave = st => { const j = st ? JSON.stringify(st) : ''; try { if (j) localStorage.setItem(LK, j); else localStorage.removeItem(LK); } catch (e) { } if (j) idbPut({ [LK_IDB]: j }); else idbPut({}, [LK_IDB]); };
const u8 = b => b instanceof Uint8Array ? b : new Uint8Array(b);
const tob64 = b => { let s = ''; u8(b).forEach(x => { s += String.fromCharCode(x); }); return btoa(s); };
const fromb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function lkPbkdf2(pc, salt, it) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pc), 'PBKDF2', false, ['deriveBits']);
  return u8(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, key, 256));
}
async function lkHmac(key, data) {
  const k2 = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return u8(await crypto.subtle.sign('HMAC', k2, new TextEncoder().encode(data)));
}
async function lkGcm(enc, kek, data) {
  const key = await crypto.subtle.importKey('raw', kek, 'AES-GCM', false, [enc ? 'encrypt' : 'decrypt']);
  if (enc) { const iv = rnd(12), ct = u8(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data)), out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out; }
  if (data.length < 28) throw new Error('short');
  return u8(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)));
}
async function lkWrapPc(k, pc) { const salt = rnd(16); return JSON.stringify({ v: 1, s: tob64(salt), i: LK_ITER, w: tob64(await lkGcm(true, await lkPbkdf2(pc, salt, LK_ITER), k)) }); }
async function lkUnwrapPc(blob, pc) {
  try { const b = JSON.parse(blob); if (!b.s || !b.w || !(b.i >= 100000)) return null; return await lkGcm(false, await lkPbkdf2(pc, fromb64(b.s), b.i), fromb64(b.w)); } catch (e) { return null; }
}
const rkBytes = t => { const c = String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 24 ? new TextEncoder().encode(c) : null; };
async function lkWrapRk(k, rk) { return JSON.stringify({ v: 1, w: tob64(await lkGcm(true, await lkHmac(rk, LK_RKINFO), k)) }); }
async function lkUnwrapRk(blob, rk) { try { return await lkGcm(false, await lkHmac(rk, LK_RKINFO), fromb64(JSON.parse(blob).w)); } catch (e) { return null; } }
const pcBad = pc => !pc || pc.length < 6 ? 'The passcode needs at least 6 characters.' : pc.startsWith('00') ? "The passcode can't start with 00 (that is kept for the emergency wipe)." : pc.length > 64 ? 'The passcode is too long (at most 64 characters).' : '';
const lkKey = () => { const v = ss.get(LK_K); try { return v ? fromb64(v) : null; } catch (e) { return null; } };
const lkOpen = k => { ss.set(LK_K, tob64(k)); ss.del(LK_AWAY); ss.set(LK_SEEN, String(Date.now())); };
const lkClose = () => { ss.del(LK_K); };
const lkFails = st => st.newpc ? LK_MAX : (st.fails || 0);
const lkAfter = st => (st && st.after != null ? st.after : 30);
/** Locked = set and not open. Also locks when the app was away (another app, the home screen) for the chosen time,
    and on a new start (no open key in this session, or the last sign of life is older than the chosen time). */
function lkCheckAway() {
  const st = lkState(); if (!st || !lkKey()) return;
  const now = Date.now(), away = +ss.get(LK_AWAY) || 0, seen = +ss.get(LK_SEEN) || 0, after = lkAfter(st) * 1000;
  if (away ? now - away >= after : (!seen || now - seen >= Math.max(after, 10000))) lkClose();
}
const lkRes = (ok, msg) => JSON.stringify({ ok, msg: msg || '' });
const lockLocked = () => !!lkState() && !lkKey();
let lkLeaving = false;
addEventListener('pagehide', () => { lkLeaving = true; if (lkKey()) ss.set(LK_SEEN, String(Date.now())); });
document.addEventListener('visibilitychange', () => {
  if (!lkState() || !lkKey()) return;
  if (document.hidden) { if (!lkLeaving) ss.set(LK_AWAY, String(Date.now())); return; }
  lkCheckAway(); ss.del(LK_AWAY);
  if (lkKey()) ss.set(LK_SEEN, String(Date.now()));
  else try { window.SR && SR.locked && SR.locked(); } catch (e) { }
});
setInterval(() => { if (!document.hidden && lkKey()) ss.set(LK_SEEN, String(Date.now())); }, 5000);
/** "00" + passcode: wipe this app's data in this browser (IndexedDB "stoic-ranger" and the sr.* keys), then start
    again like a first visit. Never Nextcloud, never a database.xlsx file, never the other Stoic Ranger web apps. */
async function lkWipe() {
  lkClose();
  try { document.body.innerHTML = ''; } catch (e) { }
  try { Object.keys(localStorage).filter(n => n.startsWith('sr.')).forEach(n => localStorage.removeItem(n)); } catch (e) { }
  try { sessionStorage.clear(); } catch (e) { }
  mem.clear();
  try { const d = await idb(); d.close(); } catch (e) { }
  await new Promise(res => { try { const r = indexedDB.deleteDatabase(IDB_NAME); r.onsuccess = r.onerror = r.onblocked = () => res(); } catch (e) { res(); } setTimeout(res, 3000); });
  location.replace((CFG.root || '') + 'index.html');
}
const LOCK_API = {
  lockInfo() {
    const st = lkState(), f = st ? lkFails(st) : 0;
    return JSON.stringify({ set: !!st, open: !!(st && lkKey()), locked: lockLocked(), fails: f, blocked: f >= LK_MAX, max: LK_MAX,
      wipe: !!(st && st.wipe), newpc: !!(st && st.newpc), after: lkAfter(st), bioAvail: false, bioOn: false, bioNow: false });
  },
  lockNow() { if (lkState()) { lkClose(); try { window.SR && SR.locked && SR.locked(); } catch (e) { } } },
  lockSetup(cb, pc, rkT) {
    (async () => {
      const bad = pcBad(pc), rk = rkBytes(rkT);
      if (bad) return lkRes(false, bad);
      if (!rk) return lkRes(false, 'The recovery key is not valid.');
      const st0 = lkState(); if (st0 && !lkKey()) return lkRes(false, 'Locked.');
      const k = lkKey() || rnd(32);
      const st = { pc: await lkWrapPc(k, pc), rk: await lkWrapRk(k, rk), fails: 0, wipe: !!(st0 && st0.wipe), newpc: false, after: lkAfter(st0) };
      lkSave(st); lkOpen(k); return lkRes(true);
    })().then(r => callback(cb, JSON.parse(r).ok, r), e => callback(cb, false, lkRes(false, String(e && e.message || e))));
  },
  lockTry(cb, input, wipe) {
    (async () => {
      const st = lkState(); if (!st) return { ok: false, msg: 'nopc' };
      let f = lkFails(st);
      if (f >= LK_MAX) return { ok: false, wipe: false, fails: f, blocked: true, max: LK_MAX };
      st.fails = ++f; lkSave(st);                                    // counted first
      input = String(input || '');
      if (wipe == 1 && st.wipe && input.length > 2 && input.startsWith('00') && await lkUnwrapPc(st.pc, input.slice(2))) return { wipe: true };
      const k = await lkUnwrapPc(st.pc, input);
      if (k) { st.fails = 0; lkSave(st); lkOpen(k); return { ok: true, wipe: false, fails: 0, blocked: false, max: LK_MAX }; }
      if (f >= LK_MAX) lkClose();
      return { ok: false, wipe: false, fails: f, blocked: f >= LK_MAX, max: LK_MAX };
    })().then(r => {
      if (r.wipe) { lkWipe(); return; }
      if (!r.ok && r.blocked) try { window.SR && SR.locked && SR.locked(); } catch (e) { }
      callback(cb, true, JSON.stringify(r));
    });
  },
  lockRecover(cb, rkT) {
    (async () => {
      const st = lkState(), rk = rkBytes(rkT);
      if (!st) return lkRes(false, 'nopc');
      if (!rk) return lkRes(false, 'That is not a recovery key (24 letters and digits).');
      const k = await lkUnwrapRk(st.rk, rk);
      if (!k) return lkRes(false, 'This recovery key does not fit.');
      st.newpc = true; lkSave(st); lkOpen(k); return lkRes(true);
    })().then(r => callback(cb, JSON.parse(r).ok, r));
  },
  lockChange(cb, pc) {
    (async () => {
      const st = lkState(), k = lkKey();
      if (!st || !k) return lkRes(false, 'Locked.');
      const bad = pcBad(pc); if (bad) return lkRes(false, bad);
      st.pc = await lkWrapPc(k, pc); st.fails = 0; st.newpc = false; lkSave(st); return lkRes(true);
    })().then(r => callback(cb, JSON.parse(r).ok, r));
  },
  lockNewRecovery(cb, rkT) {
    (async () => {
      const st = lkState(), k = lkKey(), rk = rkBytes(rkT);
      if (!st || !k) return lkRes(false, 'Locked.');
      if (!rk) return lkRes(false, 'The recovery key is not valid.');
      st.rk = await lkWrapRk(k, rk); lkSave(st); return lkRes(true);
    })().then(r => callback(cb, JSON.parse(r).ok, r));
  },
  lockSetRecovery: () => lkRes(false, 'Use lockNewRecovery.'),
  lockWipeArm(on) { const st = lkState(); if (st && lkKey()) { st.wipe = !!on; lkSave(st); } },
  lockAfter(sec) { const st = lkState(); if (st && lkKey()) { sec = +sec || 0; st.after = sec <= 0 ? 0 : sec <= 30 ? 30 : sec <= 60 ? 60 : 300; lkSave(st); } },
  lockOff() { if (lkState() && lkKey()) { lkSave(null); lkClose(); ss.del(LK_AWAY); ss.del(LK_SEEN); } },
  lockBioOn: cb => callback(cb, false, 'Fingerprint unlock is only in the Android app.'),
  lockBioOff() { },
  lockBioUnlock: cb => callback(cb, false, 'off'),
};
/** At start: the lock survives a cleared localStorage through its IndexedDB copy; a new session starts locked. */
async function lockBoot() {
  if (!lkState()) { const got = await idbGet([LK_IDB]); if (got[LK_IDB]) try { localStorage.setItem(LK, got[LK_IDB]); } catch (e) { } }
  lkCheckAway();
  if (lkKey()) ss.set(LK_SEEN, String(Date.now()));
}

const N = {
  loadDb: () => read('db.json') || read('db.bak.json'),
  saveDb: json => writeFile('db', json),
  /** Copy of db.json under <app>/backups/ before a schema migration (or of a damaged file); keeps the newest 10. */
  backupDb: name => backupFile('db', 'backups', name),
  loadDbBackup: () => read('db.bak.json'),
  // files of their own (Daily Thoughts: "thoughts"), same rules as db.json; MainActivity.java has the same four
  loadData: n => DATA.includes(n) ? read(n + '.json') || read(n + '.bak.json') : '',
  saveData: (n, json) => DATA.includes(n) && writeFile(n, json),
  backupData: (n, name) => DATA.includes(n) && backupFile(n, 'backups-' + n, name),
  loadDataBackup: n => DATA.includes(n) ? read(n + '.bak.json') : '',
  isNight: dark,
  getSecret: key => { try { return localStorage.getItem('sr.secret.' + key) || ''; } catch (e) { return ''; } },
  setSecret: (key, v) => { try { localStorage.setItem('sr.secret.' + key, v); } catch (e) { } },
  appInfo: () => JSON.stringify({ version: CFG.version, code: CFG.code, android: 'web app', sdk: 0,
    device: (navigator.standalone || (matchMedia && matchMedia('(display-mode: standalone)').matches) ? 'Home Screen · ' : 'Browser · ') + navigator.userAgent.slice(0, 80) }),
  saveFile: (name, mime, b64, cb) => { shareOrSave(name, mime, b64).then(r => callback(cb, r.ok, r.msg)); },
  shareFile: (name, mime, b64, text) => { shareOrSave(name, mime, b64, text); },
  openFile(mimes, cb) {
    const i = document.createElement('input'); i.type = 'file';
    // iOS greys out files whose type it does not know: only pass the list when it is a plain mime list
    if (mimes && !/\*/.test(mimes)) i.accept = mimes + ',' + mimes.split(',').map(m => ({ 'application/json': '.json', 'text/csv': '.csv',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx' })[m.trim()] || '').filter(Boolean).join(',');
    let done = false;
    const finish = (ok, msg, data) => { if (done) return; done = true; callback(cb, ok, msg, data); };
    i.onchange = () => {
      const f = i.files && i.files[0];
      if (!f) return finish(false, 'cancelled');
      const r = new FileReader();
      r.onload = () => finish(true, f.name, String(r.result).replace(/^data:[^,]*,/, ''));
      r.onerror = () => finish(false, 'could not read the file');
      r.readAsDataURL(f);
    };
    i.addEventListener('cancel', () => finish(false, 'cancelled'));
    i.style.display = 'none'; document.body.appendChild(i); i.click(); setTimeout(() => i.remove(), 60000);
  },
  print: (html, job) => print(html, job, 'A4'),
  printSized: (html, job, size) => print(html, job, /^A[456]$/.test(size) ? size : 'A4'),
};
Object.assign(N, LOCK_API);
window.SRNative = N;
window.SR_WEB.ready = boot();
})();
