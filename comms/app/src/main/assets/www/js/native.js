/* SR_Comms — the page's view of the phone (window.N).
   On Android the Java shell gives `SRNative` (see MainActivity.java). In a browser (tests, desktop preview) the same
   calls are answered by a small stand-in: state in localStorage, no push, no fingerprint. The page never holds the
   Nextcloud password: Nextcloud requests go through the Java side, which keeps it encrypted with an Android Keystore key.
   0.3.0: own passcode (Lock.java / LockCore.java). The stand-in below follows the same rules and formats (PBKDF2 600,000,
   AES-GCM, 3 attempts, "00" wipe), so the end-to-end test can run the passcode, recovery and wipe flows in Chromium. */
'use strict';
(function () {
  const A = window.SRNative || null;
  let seq = 0; const waiting = {};
  /** Java answers async calls with SRCallback(id, json). */
  window.SRCallback = function (id, res) { const w = waiting[id]; if (!w) return; delete waiting[id]; w(typeof res === 'string' ? JSON.parse(res) : res); };
  function call(fn) { return new Promise(res => { const id = 'c' + (++seq); waiting[id] = res; fn(id); }); }
  const ls = window.localStorage;
  const SECRET = ['session', 'storeKey', 'levels', 'seenTx', 'ssss', 'mesh', 'drafts'];
  const B64 = {
    enc(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
    dec(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },
  };
  /* ---- browser stand-in for Store + Lock (Java on the phone). Same rules as LockCore.java. ---- */
  const W = (function () {
    if (A) return null;
    const te = new TextEncoder(), td = new TextDecoder(), ITER = 600000, MAX = 3;
    const cache = {};                      // secret values, readable only while open
    let K = null;
    const lg = n => { try { return JSON.parse(ls.getItem('src-lock-' + n)); } catch (e) { return null; } };
    const lsx = (n, v) => { if (v == null) ls.removeItem('src-lock-' + n); else ls.setItem('src-lock-' + n, JSON.stringify(v)); };
    const imp = (k, u) => crypto.subtle.importKey('raw', k, u === 'hmac' ? { name: 'HMAC', hash: 'SHA-256' } : 'AES-GCM', false, u === 'hmac' ? ['sign'] : ['encrypt', 'decrypt']);
    async function gcm(enc, key, data) {
      const k = await imp(key);
      if (enc) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, data)); const o = new Uint8Array(12 + ct.length); o.set(iv); o.set(ct, 12); return o; }
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, k, data.subarray(12)));
    }
    async function pbkdf2(pc, salt, it) { const b = await crypto.subtle.importKey('raw', te.encode(pc), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, b, 256)); }
    async function rkKek(rk) { return new Uint8Array(await crypto.subtle.sign('HMAC', await imp(rk, 'hmac'), te.encode('SR_Comms recovery unlock v1'))); }
    async function wrapPc(k, pc) { const salt = crypto.getRandomValues(new Uint8Array(16)); return { v: 1, s: B64.enc(salt), i: ITER, w: B64.enc(await gcm(true, await pbkdf2(pc, salt, ITER), k)) }; }
    async function unwrapPc(b, pc) { try { return await gcm(false, await pbkdf2(pc, B64.dec(b.s), b.i), B64.dec(b.w)); } catch (e) { return null; } }
    function checkNew(pc) {
      if (!pc || pc.length < 6) return 'Der Code braucht mindestens 6 Zeichen.';
      if (pc.startsWith('00')) return 'Der Code darf nicht mit 00 beginnen (00 ist für die Notlöschung reserviert).';
      if (pc.length > 64) return 'Der Code ist zu lang (höchstens 64 Zeichen).';
      return null;
    }
    const isSet = () => !!lg('pc');
    const fails = () => lg('newpc') ? MAX : (lg('fails') || 0);
    async function seal(name, v) { ls.setItem('src-' + name, 'k1:' + B64.enc(await gcm(true, K, te.encode(v)))); }
    async function openAll() {
      for (const n of SECRET) { const v = ls.getItem('src-' + n); if (v && v.startsWith('k1:')) { try { cache[n] = td.decode(await gcm(false, K, B64.dec(v.slice(3)))); } catch (e) { } } }
    }
    const w = {
      locked: false,
      isSet,
      get(name) { if (!SECRET.includes(name)) return ls.getItem('src-' + name); if (name in cache) return cache[name]; const v = ls.getItem('src-' + name); return v && v.startsWith('k1:') ? null : v; },
      set(name, v) {
        if (!SECRET.includes(name)) { if (v == null) ls.removeItem('src-' + name); else ls.setItem('src-' + name, v); return true; }
        if (v == null) { delete cache[name]; ls.removeItem('src-' + name); return true; }
        if (K) { cache[name] = v; seal(name, v); return true; }
        if (isSet()) return false;
        ls.setItem('src-' + name, v); return true;
      },
      info() { const f = fails(); return { set: isSet(), open: !!K, locked: w.locked, fails: f, blocked: f >= MAX, max: MAX, wipe: !!lg('wipe'), newpc: !!lg('newpc'), bioAvail: false, bioOn: false, bioNow: false, pending: !!ls.getItem('src-wipe-pending') }; },
      async setup(pc, rk) {
        const bad = checkNew(pc); if (bad) return { ok: false, msg: bad };
        const r = B64.dec(rk); if (r.length !== 32) return { ok: false, msg: 'Wiederherstellungsschlüssel ungültig.' };
        if (isSet() && !K) return { ok: false, msg: 'Gesperrt.' };
        const k = K || crypto.getRandomValues(new Uint8Array(32));
        lsx('pc', await wrapPc(k, pc)); lsx('rk', { v: 1, w: B64.enc(await gcm(true, await rkKek(r), k)) });
        K = k; lsx('fails', 0); lsx('newpc', null); w.locked = false;
        for (const n of SECRET) { const v = ls.getItem('src-' + n); if (v && !v.startsWith('k1:')) { cache[n] = v; await seal(n, v); } }
        return { ok: true, msg: '' };
      },
      async attempt(input, allowWipe) {
        if (!isSet()) return { ok: false, msg: 'nopc' };
        let f = fails(); if (f >= MAX) return { ok: false, blocked: true, fails: f, max: MAX };
        lsx('fails', ++f);
        input = input || '';
        if (allowWipe && lg('wipe') && input.length > 2 && input.startsWith('00')) { const wk = await unwrapPc(lg('pc'), input.slice(2)); if (wk) { K = wk; await openAll(); await w.wipe(); return { ok: false, wipe: true }; } }
        const k = await unwrapPc(lg('pc'), input);
        if (k) { K = k; lsx('fails', 0); await openAll(); if (allowWipe) { w.locked = false; window.SRC && SRC.unlocked && SRC.unlocked(); } return { ok: true, fails: 0, max: MAX }; }
        if (f >= MAX) { w.locked = true; window.SRC && SRC.locked && SRC.locked(); }
        return { ok: false, fails: f, blocked: f >= MAX, max: MAX };
      },
      async recover(rk) {
        try {
          const b = lg('rk'); const k = await gcm(false, await rkKek(B64.dec(rk)), B64.dec(b.w));
          K = k; lsx('newpc', true); await openAll(); w.locked = false; window.SRC && SRC.unlocked && SRC.unlocked();
          return { ok: true, msg: '' };
        } catch (e) { return { ok: false, msg: 'Dieser Wiederherstellungsschlüssel passt nicht.' }; }
      },
      async change(pc) { if (!K) return { ok: false, msg: 'Gesperrt.' }; const bad = checkNew(pc); if (bad) return { ok: false, msg: bad }; lsx('pc', await wrapPc(K, pc)); lsx('fails', 0); lsx('newpc', null); return { ok: true, msg: '' }; },
      async setRecovery(rk) { if (!K) return { ok: false, msg: 'Gesperrt.' }; lsx('rk', { v: 1, w: B64.enc(await gcm(true, await rkKek(B64.dec(rk)), K)) }); return { ok: true, msg: '' }; },
      armWipe(on) { if (K) lsx('wipe', on || null); },
      reset() { for (const n of ['pc', 'rk', 'fails', 'wipe', 'newpc']) lsx(n, null); K = null; w.locked = false; },
      /** Same steps as Lock.wipe: marker for the server logout, then everything of SR_Comms goes (maps stay). */
      async wipe() {
        let s = null; try { s = JSON.parse(cache.session || 'null'); } catch (e) { }
        K = null; for (const n in cache) delete cache[n];
        const keep = Object.keys(ls).filter(n => /^src-map/.test(n));
        const kept = keep.map(n => [n, ls.getItem(n)]);
        ls.clear(); kept.forEach(([n, v]) => ls.setItem(n, v));
        if (s && s.server && s.token) ls.setItem('src-wipe-pending', JSON.stringify({ server: s.server, token: s.token }));
        ls.setItem('src-wipe-idb', '1');
        location.reload();
        await new Promise(() => { });
      },
    };
    w.locked = isSet();
    // after a wipe: delete the crypto store, finish the server logout
    (async function () {
      if (ls.getItem('src-wipe-idb')) { try { for (const d of await indexedDB.databases()) if (/^srcomms-/.test(d.name)) indexedDB.deleteDatabase(d.name); } catch (e) { } ls.removeItem('src-wipe-idb'); }
      const m = ls.getItem('src-wipe-pending'); if (!m) return;
      try { const j = JSON.parse(m); const r = await fetch(j.server.replace(/\/+$/, '') + '/_matrix/client/v3/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + j.token, 'Content-Type': 'application/json' }, body: '{}' }); if (r.status === 200 || r.status === 401) ls.removeItem('src-wipe-pending'); } catch (e) { }
    })();
    return w;
  })();

  /* ---- browser stand-in for the Meshtastic radio (0.4.0): a simulated node per page. Pages of the same browser hear
     each other through a BroadcastChannel, but only when their radios are set to the same channel key (like LoRa).
     window.SRMeshSim: {off: radio switched off, loss: share of lost packets, snr: reported SNR, sent: packets sent} ---- */
  const SIM = (function () {
    if (A) return null;
    const ctl = window.SRMeshSim = { off: false, loss: 0, snr: 6.25, sent: 0, batt: 87, fw: '2.6.11.sim' };
    const node = (crypto.getRandomValues(new Uint32Array(1))[0] | 0x1000) >>> 0;
    const hex = ('00000000' + node.toString(16)).slice(-8);
    let st = 'off', ch = { psk: new Uint8Array([1]), name: '' }, owner = { long: 'Meshtastic ' + hex.slice(-4), short: hex.slice(-4) };
    const bc = 'BroadcastChannel' in window ? new BroadcastChannel('sr-mesh-sim') : null;
    const P = () => window.SRMesh.PB;
    const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    const emit = (u8) => setTimeout(() => { if (st === 'ready' && window.SRMeshIn) window.SRMeshIn(B64.enc(u8)); }, 5);
    const state = (s) => { st = s; setTimeout(() => window.SRMeshState && window.SRMeshState(JSON.stringify({ state: s, addr: 'SIM:' + hex, name: owner.long, error: '' })), 0); };
    const hear = (m) => {
      if (st !== 'ready' || ctl.off || m.from === node || !eq(new Uint8Array(m.psk), ch.psk) || Math.random() < (ctl.loss || 0)) return;
      const w = P().w;
      const data = w().uint(1, m.port).bytes(2, new Uint8Array(m.payload));
      const f32 = new DataView(new ArrayBuffer(4)); f32.setFloat32(0, ctl.snr, true);
      const mp = w().fixed32(1, m.from).fixed32(2, 0xffffffff).msg(4, data).fixed32(6, m.id).fixed32(8, f32.getUint32(0, true)).uint(9, 3).uint(15, 3);
      emit(w().uint(1, 1).msg(2, mp).done());
    };
    if (bc) bc.onmessage = (e) => hear(e.data);
    const out = (m) => { if (window.SRMeshSimOut) window.SRMeshSimOut(m); else if (bc) bc.postMessage(m); };   // tests relay between browser profiles
    function config(id) {
      const w = P().w;
      emit(w().msg(3, w().uint(1, node)).done());
      emit(w().msg(4, w().uint(1, node).msg(2, w().str(2, owner.long).str(3, owner.short)).msg(6, w().uint(1, ctl.batt))).done());
      emit(w().msg(13, w().str(1, ctl.fw)).done());
      emit(w().msg(10, w().uint(1, 0).msg(2, w().bytes(2, ch.psk).str(3, ch.name)).uint(3, 1)).done());
      emit(w().uint(7, id).done());
    }
    return {
      scan() { return new Promise(res => setTimeout(() => res(ctl.off ? { ok: true, list: [] } : { ok: true, list: [{ addr: 'SIM:' + hex, name: owner.long, rssi: -48 }] }), 300)); },
      connect() { if (ctl.off) return; state('connecting'); setTimeout(() => state('ready'), 150); },
      disconnect() { state('off'); },
      info() { return { state: st, addr: 'SIM:' + hex, name: owner.long, error: '' }; },
      send(b64) {
        if (st !== 'ready' || ctl.off) return;
        const R = P().r, f = R(B64.dec(b64));
        if (f[3]) return config(f[3][0]);
        if (!f[1]) return;
        const mp = window.SRMesh.meshPacket(f[1][0]);
        if (mp.port === 6) {                                   // admin to the own node
          const a = R(mp.payload);
          if (a[32]) { const u = R(a[32][0]); owner = { long: new TextDecoder().decode(u[2][0]), short: new TextDecoder().decode(u[3][0]) }; }
          if (a[33]) { const c = R(a[33][0]); const s = R(c[2][0]); ch = { psk: Uint8Array.from(s[2][0]), name: s[3] ? new TextDecoder().decode(s[3][0]) : '' }; }
          if (a[65]) emit(P().w().uint(8, 1).done());           // the radio reboots after commit
          return;
        }
        if (mp.port !== 256) return;
        ctl.sent++;
        out({ from: node, psk: Array.from(ch.psk), id: mp.id, port: mp.port, payload: Array.from(mp.payload) });
      },
      inject: hear, _ch: () => ch, _node: () => node,
    };
  })();
  const BT_MSG = { bluetooth: 'Bluetooth ist aus.', permission: 'Ohne Bluetooth-Erlaubnis geht das nicht.' };

  /* Browser stand-in for the SR Recon link (0.5.0, tests): window.SRLinkSim {recon, asked, installed, sighting, mapSource}. */
  const LSIM = window.SRLinkSim = Object.assign({ recon: false, asked: false, installed: true, sighting: null, mapSource: 'missing' }, window.SRLinkSim || {});
  const N = {
    android: !!A,
    B64,
    info() { return A ? JSON.parse(A.appInfo()) : { version: 'web', versionCode: 0, sdk: 0, device: 'Browser' }; },
    /** Small encrypted state (access token, crypto store key, trust levels, settings). Android: Keystore AES-GCM. */
    stateGet(name) { const v = A ? A.stateGet(name) : W.get(name); return v == null || v === '' ? null : v; },
    stateSet(name, value) { if (A) return A.stateSet(name, value == null ? '' : String(value)); return W.set(name, value == null ? null : String(value)); },
    /** 32 random bytes, made once per install and kept encrypted by the Keystore: the key of the local crypto store. */
    storeKey() {
      let k = N.stateGet('storeKey');
      if (!k) { const u = crypto.getRandomValues(new Uint8Array(32)); k = B64.enc(u); N.stateSet('storeKey', k); }
      return B64.dec(k);
    },
    /** The only web address the page may reach (besides its own files): the group's Matrix server. */
    setServer(url) { if (A) A.setServer(url); },
    /** Own passcode (0.3.0, #29-#32). → {set, open, locked, fails, blocked, max, wipe, newpc, bioAvail, bioOn, bioNow, pending} */
    lockInfo() { return A ? JSON.parse(A.lockInfo()) : W.info(); },
    isLocked() { return A ? A.isLocked() : W.locked; },
    lockNow() { if (A) A.lockNow(); else if (W.isSet()) { W.locked = true; window.SRC && SRC.locked && SRC.locked(); } },
    /** First passcode + recovery key (32 bytes, base64). → {ok, msg} */
    lockSetup(pc, rk) { return A ? Promise.resolve(JSON.parse(A.lockSetup(pc, rk))) : W.setup(pc, rk); },
    /** wipe true: "00" + passcode wipes (if switched on); false: only check (change passcode). → {ok, wipe, fails, blocked, max} */
    lockTry(input, wipe) { return A ? call(id => A.lockTry(id, input, wipe ? 1 : 0)) : W.attempt(input, !!wipe); },
    lockRecover(rk) { return A ? call(id => A.lockRecover(id, rk)) : W.recover(rk); },
    lockChange(pc) { return A ? call(id => A.lockChange(id, pc)) : W.change(pc); },
    lockSetRecovery(rk) { return A ? Promise.resolve(JSON.parse(A.lockSetRecovery(rk))) : W.setRecovery(rk); },
    lockWipeArm(on) { if (A) A.lockWipeArm(!!on); else W.armWipe(!!on); },
    lockReset() { if (A) A.lockReset(); else W.reset(); },
    bioOn() { return A ? call(id => A.bioOn(id)) : Promise.resolve({ ok: false, msg: 'Kein Fingerabdruck im Browser' }); },
    bioOff() { if (A) A.bioOff(); },
    bioUnlock() { return A ? call(id => A.bioUnlock(id)) : Promise.resolve({ ok: false, msg: 'off' }); },
    setIncognitoKeyboard(on) { if (A) A.setIncognitoKeyboard(!!on); },
    /** Copies text marked as sensitive (no preview on Android 13+) and clears the clipboard after 60 s. */
    copySensitive(text) { if (A) return A.copySensitive(text); try { navigator.clipboard.writeText(text); } catch (e) { } return true; },
    openGeo(lat, lon, label) { if (A) A.openGeo(lat, lon, label || ''); else window.open('geo:' + lat + ',' + lon); },
    openUrl(u) { if (A) A.openUrl(u); else window.open(u, '_blank', 'noopener'); },
    vibrate(ms) { if (A) A.vibrate(ms || 30); },
    /** Notification for a new message (no content). */
    notify(title, text, tag) { if (A) A.notify(title, text || '', tag || ''); },
    hasCamera() { return A ? A.hasCamera() : true; },
    askCamera() { return A ? call(id => A.askCamera(id)) : Promise.resolve({ ok: true }); },
    askLocation() { return A ? call(id => A.askLocation(id)) : Promise.resolve({ ok: true }); },
    /** Pick a file: → {ok, name, type, size}; then readPicked() gives the bytes. */
    pickFile(max) { return A ? call(id => A.pickFile(id, max || 0)) : new Promise(res => {
      const i = document.createElement('input'); i.type = 'file';
      i.onchange = async () => { const f = i.files[0]; if (!f) return res({ ok: false }); N._picked = new Uint8Array(await f.arrayBuffer()); res({ ok: true, name: f.name, type: f.type || 'application/octet-stream', size: f.size }); };
      i.click(); }); },
    async readPicked() {
      if (!A) { const b = N._picked; N._picked = null; return b; }
      const size = A.pickedSize(); const out = new Uint8Array(size); const CH = 1 << 20;
      for (let o = 0; o < size; o += CH) out.set(B64.dec(A.pickedRead(o, Math.min(CH, size - o))), o);
      A.pickedClear(); return out;
    },
    /** Save bytes as a file the user picks (Android: system "save as"). */
    saveFile(name, type, u8) {
      if (!A) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type })); a.download = name; a.click(); return Promise.resolve({ ok: true }); }
      A.blobStart(); const CH = 1 << 19; for (let o = 0; o < u8.length; o += CH) A.blobAppend(B64.enc(u8.subarray(o, o + CH)));
      return call(id => A.saveBlob(id, name, type));
    },
    /** Open bytes with another app (temporary copy, wiped on lock and start). */
    openWith(name, type, u8) {
      if (!A) return N.saveFile(name, type, u8);
      A.blobStart(); const CH = 1 << 19; for (let o = 0; o < u8.length; o += CH) A.blobAppend(B64.enc(u8.subarray(o, o + CH)));
      return call(id => A.openBlob(id, name, type));
    },
    /** Nextcloud (Vault packages): settings live on the Java side; the page gets {url, user, folder, set} without the password. */
    ncGet() { return A ? JSON.parse(A.ncGet()) : JSON.parse(ls.getItem('src-nc') || '{"set":false}'); },
    ncSet(cfg, password) { if (A) return A.ncSet(JSON.stringify(cfg), password == null ? null : password); ls.setItem('src-nc', JSON.stringify(Object.assign({}, cfg, { set: !!cfg.url }))); return true; },
    ncFromFieldKit() { return A ? JSON.parse(A.ncFromFieldKit()) : { ok: false, reason: 'web' }; },
    /** WebDAV / OCS request with the saved login. body: Uint8Array|null → {status, body(Uint8Array), etag, error} */
    async nc(method, path, body, headers) {
      if (!A) return { status: 0, error: 'Nextcloud geht nur in der Android-App' };
      if (body) { A.blobStart(); const CH = 1 << 19; for (let o = 0; o < body.length; o += CH) A.blobAppend(B64.enc(body.subarray(o, o + CH))); }
      const r = await call(id => A.ncRequest(id, method, path, body ? 1 : 0, JSON.stringify(headers || {})));
      return N._withBody(r);
    },
    /** Download a public Nextcloud share (no login needed). */
    async ncPublic(url, token) {
      if (!A) { try { const r = await fetch(url, token ? { headers: { Authorization: 'Basic ' + btoa(token + ':') } } : {}); return { status: r.status, body: new Uint8Array(await r.arrayBuffer()) }; } catch (e) { return { status: 0, error: String(e) }; } }
      return N._withBody(await call(id => A.ncPublic(id, url, token || '')));
    },
    _withBody(r) {
      if (r && r.bodySize > 0 && r.rx) { const out = new Uint8Array(r.bodySize); const CH = 1 << 20; for (let o = 0; o < r.bodySize; o += CH) out.set(B64.dec(A.blobRead(r.rx, o, Math.min(CH, r.bodySize - o))), o); r.body = out; A.blobClear(r.rx); }
      else r.body = new Uint8Array(0);
      return r;
    },
    /** Push through UnifiedPush (ntfy app). → endpoint arrives later by SRC.pushEndpoint(url). */
    pushRegister() { if (A) A.pushRegister(); },
    pushUnregister() { if (A) A.pushUnregister(); },
    pushState() { return A ? JSON.parse(A.pushState()) : { distributor: null, endpoint: null }; },
    openNtfy() { if (A) A.openNtfy(); },
    /** An invite link (srcomms://invite?s=&c=) that opened the app: {server, code} or null. */
    takeInvite() { const s = A ? A.takeInvite() : ''; return s ? JSON.parse(s) : null; },
    /** Offline maps (Field Kit format): own files, or Field Kit's when it shares them. */
    mapList() { return A ? JSON.parse(A.mapList()) : []; },
    mapRead(name, off, len) { return A ? A.mapRead(name, off, len) : null; },
    mapDelete(name) { return A ? A.mapDelete(name) : false; },
    /** job in the SR Field Kit download format: {id, wifi, meta, files:[{key, name, sha256, bytes, pieces:[{path, bytes, sha256}]}]} */
    mapDownload(job) { return A ? JSON.parse(A.mapDownload(JSON.stringify(job))) : { ok: false, msg: 'nur in der Android-App' }; },
    mapJob() { return A ? JSON.parse(A.mapJob()) : null; },
    mapJobCancel() { if (A) A.mapJobCancel(); },
    fieldKitMaps() { return A ? JSON.parse(A.fieldKitMaps()) : { ok: false }; },
    /** Shared maps (0.5.0): 'ok' = SR Recon shares its maps (read from there, no own downloads), 'no-consent', 'missing', 'error'. */
    mapSource() { return A ? A.mapSource() : LSIM.mapSource; },
    openReconMaps() { return A ? A.openReconMaps() : (LSIM.opened = (LSIM.opened || 0) + 1, true); },
    /** Deletes own map copies that SR Recon has too (same size and SHA-256 checked in Java). → {ok, removed, kept} */
    mapDedupe() { return A ? call(id => A.mapDedupe(id)) : Promise.resolve({ ok: LSIM.mapSource === 'ok', removed: [], kept: [] }); },
    /** SR Recon link (0.5.0, #40): {recon: allowed, asked: Recon asked without consent, installed} */
    linkInfo() { return A ? JSON.parse(A.linkInfo()) : { recon: LSIM.recon, asked: LSIM.asked, installed: LSIM.installed, whileLocked: LSIM.whileLocked !== false }; },
    /** 0.6.0 (#44): Teams for SR Recon also while SR_Comms is locked (default on). */
    linkSetWhileLocked(on) { if (A) A.linkSetWhileLocked(!!on); else LSIM.whileLocked = !!on; },
    /** Group list (ids, names, member counts) for SR Recon while nothing is decrypted yet (Keystore-encrypted, no content). */
    linkCacheGroups(json) { if (A) A.linkCacheGroups(json); else LSIM.groups = json; },
    /** Share stops SR Recon asked for while SR_Comms was not running: [roomId]. */
    linkTakeStops() { if (A) return JSON.parse(A.linkTakeStops() || '[]'); const s = LSIM.stops || []; LSIM.stops = []; return s; },
    linkSet(on) { if (A) A.linkSet(!!on); else { LSIM.recon = !!on; LSIM.asked = false; } },
    linkAskSeen() { if (A) A.linkAskSeen(); else LSIM.asked = false; },
    /** A sighting card from SR Recon that opened the app: {card, text} or null. */
    takeSighting() { if (A) { const s = A.takeSighting(); return s ? JSON.parse(s) : null; } const v = LSIM.sighting; LSIM.sighting = null; return v; },
    /** Meshtastic radio over Bluetooth LE (0.4.0). State and frames come back by SRMeshState(json) / SRMeshIn(b64). */
    meshInfo() { return A ? JSON.parse(A.meshInfo()) : SIM.info(); },
    meshPerms() { return A ? call(id => A.meshPerms(id)).then(r => r.ok ? r : Object.assign(r, { msg: BT_MSG.permission })) : Promise.resolve({ ok: true }); },
    meshScan() { return A ? call(id => A.meshScan(id)).then(r => r.ok ? r : Object.assign(r, { msg: BT_MSG[r.msg] || r.msg })) : SIM.scan(); },
    meshConnect(addr) { if (A) A.meshConnect(addr); else SIM.connect(addr); },
    meshDisconnect() { if (A) A.meshDisconnect(); else SIM.disconnect(); },
    meshSend(u8) { const b = B64.enc(u8); if (A) A.meshSend(b); else SIM.send(b); },
    _sim: SIM,
    exitApp() { if (A) A.exitApp(); },
  };
  window.N = N;
})();
