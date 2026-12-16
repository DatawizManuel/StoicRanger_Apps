/* SR_Comms — the page's view of the phone (window.N).
   On Android the Java shell gives `SRNative` (see MainActivity.java). In a browser (tests, desktop preview) the same
   calls are answered by a small stand-in: state in localStorage, no lock, no push. The page never holds the Nextcloud
   password: Nextcloud requests go through the Java side, which keeps it encrypted with an Android Keystore key. */
'use strict';
(function () {
  const A = window.SRNative || null;
  let seq = 0; const waiting = {};
  /** Java answers async calls with SRCallback(id, json). */
  window.SRCallback = function (id, res) { const w = waiting[id]; if (!w) return; delete waiting[id]; w(typeof res === 'string' ? JSON.parse(res) : res); };
  function call(fn) { return new Promise(res => { const id = 'c' + (++seq); waiting[id] = res; fn(id); }); }
  const ls = window.localStorage;
  const B64 = {
    enc(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
    dec(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },
  };
  const N = {
    android: !!A,
    B64,
    info() { return A ? JSON.parse(A.appInfo()) : { version: 'web', versionCode: 0, sdk: 0, device: 'Browser' }; },
    /** Small encrypted state (access token, crypto store key, trust levels, settings). Android: Keystore AES-GCM. */
    stateGet(name) { const v = A ? A.stateGet(name) : ls.getItem('src-' + name); return v == null || v === '' ? null : v; },
    stateSet(name, value) { if (A) return A.stateSet(name, value == null ? '' : String(value)); if (value == null) ls.removeItem('src-' + name); else ls.setItem('src-' + name, String(value)); return true; },
    /** 32 random bytes, made once per install and kept encrypted by the Keystore: the key of the local crypto store. */
    storeKey() {
      let k = N.stateGet('storeKey');
      if (!k) { const u = crypto.getRandomValues(new Uint8Array(32)); k = B64.enc(u); N.stateSet('storeKey', k); }
      return B64.dec(k);
    },
    /** The only web address the page may reach (besides its own files): the group's Matrix server. */
    setServer(url) { if (A) A.setServer(url); },
    setLock(on) { if (A) A.setLock(!!on); },
    isLocked() { return A ? A.isLocked() : false; },
    deviceLock() { return A ? A.deviceLock() : true; },
    lockNow() { if (A) A.lockNow(); },
    unlock() { if (A) A.unlock(); else window.SRC && SRC.unlocked && SRC.unlocked(); },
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
    exitApp() { if (A) A.exitApp(); },
  };
  window.N = N;
})();
