/* SR_Comms 0.5.0 — secure group messenger for a closed Stoic Ranger group.
   Matrix (matrix-js-sdk + Rust crypto, always end-to-end encrypted) against the group's own Synapse on the Pi,
   reached through Tailscale. Trust levels: green = verified in person by QR, orange = verified in a live call by
   comparing 7 symbols, grey = not verified (gets no keys). Everything the page keeps is in memory or in the encrypted
   crypto store (IndexedDB, key from the Android Keystore); small state goes through N.stateGet/N.stateSet.
   0.3.0: own passcode for the whole app (#31) with the recovery key (Matrix secret storage + key backup on the Pi,
   encrypted with that key), 3 wrong passcodes → recovery key (#29), optional "00" emergency wipe (#30), fingerprint
   switchable (#32), vault folder selectable and moved vaults followed (#28).
   0.4.0: Meshtastic radio as second channel (#37, js/radio.js + js/mesh.js): fallback or first choice, quick tiles,
   SOS over server and radio, radio silence, team key over the encrypted room or by QR, range test; live location
   15 min / 1 h / 8 h / permanent, only in the chat where it was switched on, team map (#36, Comms part).
   0.5.0: link for SR Recon (#40, js/link.js: green groups, positions, share, sighting cards with own picker), report
   templates 9-Liner MEDEVAC and Lagemeldung (#35, js/reports.js), maps read from SR Recon's store when it shares them
   (one copy on the phone for all apps). */
import { sdk, cryptoApi, jsQR, qrcode } from '../lib/mx.js';
import { makeRadio, PERM } from './radio.js';
import { makeLink, KEY_SIGHT } from './link.js';
import { makeReports, KEY_REPORT } from './reports.js';

const VERSION = '0.6.0';
const T = sdk.EventType || {};
const NS = 'at.stoicranger.comms';
const EV_GREEN_ONLY = NS + '.green_only';          // room state {enabled: bool}
const EV_VAULT = NS + '.vault';                    // message content key for Vault packages
const KEY_EXPIRES = NS + '.expires';               // ms timestamp after which a message disappears
const KEY_LIVE = NS + '.live_until';               // live location: ms timestamp
const CONTACT_PREFIX = 'SRCOMMS1:';
const TIMERS = [['immer', 0], ['1 Std', 3600e3], ['1 Tag', 86400e3], ['1 Woche', 7 * 86400e3]];
const RETENTION = [['7 Tagen', 7 * 86400e3], ['30 Tagen', 30 * 86400e3], ['90 Tagen', 90 * 86400e3], ['nie', 0]];
const VAULT_MAX = 100 * 1024 * 1024, ATTACH_MAX = 20 * 1024 * 1024;

/* ---------------------------------------------------------------- helpers */
const SCREENS = {}, MOUNT = {};
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ICON = {
  back: '<path d="M15 5l-7 7 7 7"/>', lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  clip: '<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>', send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  tiles: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  radio: '<rect x="7" y="7" width="10" height="15" rx="2"/><path d="M10 7V2M10 12h4M10 16h4"/>', map: '<path d="M9 4l-6 2v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>',
  group: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M21 20a6 6 0 0 0-4-5.7"/>',
};
const icon = (n, cls) => `<svg viewBox="0 0 24 24" aria-hidden="true"${cls ? ` class="${cls}"` : ''}>${ICON[n]}</svg>`;
const initials = n => { const p = String(n || '?').replace(/^@/, '').split(/[\s._:-]+/).filter(Boolean); return ((p[0] || '?')[0] + (p.length > 1 ? p[1][0] : (p[0] || '')[1] || '')).toUpperCase(); };
const two = n => String(n).padStart(2, '0');
function fmtTime(ts) {
  const d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return two(d.getHours()) + ':' + two(d.getMinutes());
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'gestern';
  if (now - d < 6 * 86400e3) return ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()];
  return two(d.getDate()) + '.' + two(d.getMonth() + 1) + '.';
}
function fmtLeft(ms) { if (ms <= 0) return 'abgelaufen'; const m = Math.round(ms / 60000); if (m < 60) return m + ' Min'; const h = Math.round(m / 60); return h < 48 ? h + ' Std' : Math.round(h / 24) + ' Tagen'; }
function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function toast(msg, ms) {
  $('toastText').textContent = msg; $('toast').classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => $('toast').classList.add('hidden'), ms || 4500);
}
$('toastOk').onclick = () => $('toast').classList.add('hidden');
function busy(on, text) { $('busyText').textContent = text || 'Bitte warten…'; $('busy').classList.toggle('hidden', !on); }
const B64 = N.B64;
const b64u = u8 => B64.enc(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64np = u8 => B64.enc(u8).replace(/=+$/, '');
const unb64any = s => B64.dec(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

/* ---------------------------------------------------------------- stored state (encrypted on Android) */
const S = {
  get(k, d) { try { const v = N.stateGet(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { N.stateSet(k, v == null ? null : JSON.stringify(v)); },
};
let prefs = Object.assign({ keyboard: true, receipts: false, retention: 1, mapsWifi: true,
  meshPrim: 'lte', meshAuto: true, meshPad: false, silence: false, radioTeam: '', radioAddr: '', posIv: 5 }, S.get('prefs', {}));
let levels = {};                                  // userId → 'green' | 'orange' | 'grey' (manual downgrade); loaded after unlock
const savePrefs = () => S.set('prefs', prefs);
const saveLevels = () => { S.set('levels', levels); backupLevels(); };
/** The secret part of the state can only be read once the passcode has opened the app (0.3.0). */
function loadSecrets() {
  session = S.get('session', null); levels = S.get('levels', {}) || {};
  seenTx.clear(); for (const t of S.get('seenTx', []) || []) seenTx.add(t);
  const k = S.get('ssss', null); ssss = k && k.id && k.key ? { id: k.id, key: unb64any(k.key) } : null;
  radio.load();
}

/* ---------------------------------------------------------------- navigation and the Back button */
// One step per press: close the open sheet/dialog → previous page → home → "again to close" (Stoic Ranger standard 8.1).
const nav = { stack: [], closers: [] };
let lastBackHome = 0;
window.SRC = window.SRC || {};
SRC.back = function () {
  if (!$('lock').classList.contains('hidden')) return true;
  if (GATES.includes(top().name) && !nav.closers.length) { if (Date.now() - lastBackHome < 2000) return false; lastBackHome = Date.now(); toast('Zum Schließen noch einmal Zurück drücken', 2000); return true; }
  if (nav.closers.length) { const c = nav.closers.pop(); try { c(); } catch (e) { } return true; }
  if (nav.stack.length > 1) { nav.stack.pop(); render(); return true; }
  if (!client) return false;
  if (nav.stack[0] && nav.stack[0].name !== 'list') { nav.stack = [{ name: 'list' }]; render(); return true; }
  if (Date.now() - lastBackHome < 2000) return false;
  lastBackHome = Date.now(); toast('Zum Schließen noch einmal Zurück drücken', 2000); return true;
};
function go(name, args) { nav.stack.push(Object.assign({ name }, args || {})); render(); }
function home() { nav.stack = [{ name: 'list' }]; render(); }
function top() { return nav.stack[nav.stack.length - 1] || { name: 'list' }; }

/** A bottom sheet. Returns close(). Registered with the Back button while open. */
function sheet(html, onMount) {
  const v = document.createElement('div'); v.className = 'veil'; v.innerHTML = `<div class="sheet">${html}</div>`;
  document.body.appendChild(v);
  let open = true;
  const close = () => { if (!open) return; open = false; v.remove(); const i = nav.closers.indexOf(close); if (i >= 0) nav.closers.splice(i, 1); if (close.onClose) close.onClose(); };
  v.addEventListener('click', e => { if (e.target === v) close(); });
  nav.closers.push(close);
  if (onMount) onMount(v.firstChild, close);
  return close;
}
function confirmSheet(title, text, okLabel, danger) {
  return new Promise(res => {
    const c = sheet(`<h2>${esc(title)}</h2><div class="note" style="padding:0 4px 8px">${esc(text)}</div>
      <div class="btns"><button class="btn line" data-a="no">Abbrechen</button><button class="btn ${danger ? 'red' : ''}" data-a="yes">${esc(okLabel || 'OK')}</button></div>`,
      (el, close) => { el.querySelector('[data-a=no]').onclick = () => { close(); res(false); }; el.querySelector('[data-a=yes]').onclick = () => { close.onClose = null; close(); res(true); }; });
    c.onClose = () => res(false);
  });
}

/* ---------------------------------------------------------------- Matrix client */
let client = null, session = null, syncState = 'STOPPED', isAdmin = false, syncedAt = 0, lastSyncOk = 0;
let ssss = null;            // {id, key}: the recovery key = default secret storage key of the account (0.3.0)
const seenTx = new Set();
function rememberTx(id) { seenTx.add(id); S.set('seenTx', [...seenTx].slice(-300)); }
const verifs = new Map();   // requests in progress, by other user id

async function startClient(pw) {
  const s = session;
  N.setServer(s.server);
  client = sdk.createClient({ baseUrl: s.server, userId: s.userId, accessToken: s.token, deviceId: s.deviceId,
    verificationMethods: ['m.sas.v1', 'm.qr_code.show.v1', 'm.qr_code.scan.v1', 'm.reciprocate.v1'], timelineSupport: false,
    cryptoCallbacks: {
      getSecretStorageKey: async ({ keys }) => (ssss && keys[ssss.id] ? [ssss.id, ssss.key] : null),
      cacheSecretStorageKey: (id, info, key) => { ssss = { id, key: new Uint8Array(key) }; },
    } });
  await client.initRustCrypto({ useIndexedDB: true, cryptoDatabasePrefix: 'srcomms-' + s.deviceId, storageKey: N.storeKey() });
  const cr = client.getCrypto();
  cr.globalBlacklistUnverifiedDevices = true;            // keys only for devices of verified people (#8)
  client.on(sdk.ClientEvent.Sync, (st) => { syncState = st; if (st === 'SYNCING' || st === 'PREPARED') lastSyncOk = Date.now(); if (st === 'PREPARED' || st === 'SYNCING' || st === 'ERROR') scheduleRender(); });
  client.on(sdk.RoomEvent.Timeline, onTimeline);
  client.on(sdk.MatrixEventEvent.Decrypted, (ev) => { const r = client.getRoom(ev.getRoomId()); if (r) { radio.onMatrixEvent(ev, r); reports.onEvent(ev, r); } });
  client.on(sdk.RoomEvent.MyMembership, (room, m) => { scheduleRender(); });
  client.on(sdk.RoomStateEvent.Events, () => scheduleRender());
  client.on(sdk.MatrixEventEvent.Decrypted, () => scheduleRender());
  client.on(cryptoApi.CryptoEvent.VerificationRequestReceived, onVerificationRequest);
  client.on(cryptoApi.CryptoEvent.UserTrustStatusChanged, (userId, st) => { if (st && st.isCrossSigningVerified) trustCache.set(userId, st.isCrossSigningVerified()); else trustCache.delete(userId); scheduleRender(); });
  client.on(sdk.HttpApiEvent.SessionLoggedOut, () => { toast('Vom Server abgemeldet.'); logoutLocal(); });
  await client.startClient({ initialSyncLimit: 30, lazyLoadMembers: false });
  syncedAt = 0;
  await new Promise(res => { if (client.isInitialSyncComplete()) return res(); const f = st => { if (st === 'PREPARED' || st === 'ERROR') { client.off(sdk.ClientEvent.Sync, f); res(); } }; client.on(sdk.ClientEvent.Sync, f); });
  syncedAt = Date.now();
  for (const r of client.getRooms()) for (const ev of r.getLiveTimeline().getEvents()) if (!ev.isEncrypted() || ev.getClearContent()) radio.onMatrixEvent(ev, r);
  // Cross-signing (without it nobody can verify us) and, since 0.3.0, the recovery key and the own passcode.
  if (N.lockInfo().set) {
    if (!(await cr.isCrossSigningReady())) { try { await cr.bootstrapCrossSigning({ authUploadDeviceSigningKeys: authWith(pw) }); } catch (e) { console.warn('cross-signing', e); } }
  } else await setupLock(pw);
  try { const r = await client.http.authedRequest('GET', '/users/' + encodeURIComponent(s.userId) + '/admin', undefined, undefined, { prefix: '/_synapse/admin/v1' }); isAdmin = !!(r && r.admin); } catch (e) { isAdmin = false; }
  N.setIncognitoKeyboard(prefs.keyboard);
  setupPush();
  expiryLoop();
  home();
  radio.start(); resumeLives();
}
function askPassword(text) {
  return new Promise(res => {
    const c = sheet(`<h2>Passwort</h2><div class="note" style="padding:0 4px">${esc(text)}</div>
      <label class="f">Passwort<input type="password" id="apw" autocomplete="current-password"></label>
      <div class="btns"><button class="btn line" data-a="no">Später</button><button class="btn" data-a="yes">Weiter</button></div>`,
      (el, close) => { el.querySelector('[data-a=no]').onclick = () => { close(); }; el.querySelector('[data-a=yes]').onclick = () => { const v = el.querySelector('#apw').value; close.onClose = null; close(); res(v); }; });
    c.onClose = () => res(null);
  });
}

async function logoutLocal() {
  try { client && client.stopClient(); } catch (e) { }
  try { client && await client.clearStores(); } catch (e) { }
  client = null; session = null; S.set('session', null); S.set('levels', null); levels = {};
  for (const n of ['storeKey', 'seenTx', 'ssss']) S.set(n, null);
  ssss = null; seenTx.clear(); N.lockReset();
  N.pushUnregister(); nav.stack = []; render();
}

/* ---------------------------------------------------------------- recovery key and own passcode (0.3.0, #29-#32) */
/** Password for the account's key upload, asked only when the server wants it. */
function authWith(pw) {
  return async (req) => {
    const password = pw || await askPassword('Einmal das Passwort eingeben, um die Schlüssel dieses Kontos einzurichten.');
    if (!password) throw new Error('Ohne Passwort können die Schlüssel nicht eingerichtet werden.');
    pw = password;
    return req({ type: 'm.login.password', identifier: { type: 'm.id.user', user: session.userId }, password });
  };
}
const GATES = ['rkshow', 'rkenter', 'pcset'];
let gateDone = null;
/** Full screens the setup must pass (recovery key, passcode). Resolves with what the screen returns. */
function gate(name, args) { return new Promise(res => { gateDone = res; busy(false); nav.closers.splice(0).forEach(c => { try { c(); } catch (e) { } }); nav.stack = [Object.assign({ name }, args || {})]; app.dataset.screen = ''; render(); }); }
function passGate(v) { const f = gateDone; gateDone = null; if (f) f(v); }

/** After login (or the update from 0.2.0): recovery key (new, or the account's existing one), then the passcode. */
async function setupLock(pw) {
  const cr = client.getCrypto(), auth = authWith(pw);
  if (await client.secretStorage.hasKey()) {
    for (;;) {
      const r = await gate('rkenter');
      if (r.reset) {
        busy(true, 'Neue Schlüssel werden erstellt…');
        try { await cr.bootstrapCrossSigning({ setupNewCrossSigning: true, authUploadDeviceSigningKeys: auth }); } finally { busy(false); }
        await newRecovery();
        break;
      }
      busy(true, 'Schlüssel wird geprüft…');
      let ok = false; try { ok = await useRecoveryKey(r.text, auth); } catch (e) { console.warn(e); toast(errMsg(e)); } finally { busy(false); }
      if (ok) break;
      toast('Dieser Wiederherstellungsschlüssel passt nicht.');
    }
  } else {
    if (!(await cr.isCrossSigningReady())) { busy(true, 'Schlüssel werden eingerichtet…'); try { await cr.bootstrapCrossSigning({ authUploadDeviceSigningKeys: auth }); } finally { busy(false); } }
    await newRecovery();
  }
  for (;;) {
    const p = await gate('pcset', { mode: 'first' });
    busy(true, 'Code wird gespeichert…');
    const r = await N.lockSetup(p.pc, B64.enc(ssss.key)); busy(false);
    if (!r.ok) { toast(r.msg || 'Nicht gespeichert.'); continue; }
    S.set('ssss', { id: ssss.id, key: B64.enc(ssss.key) });
    prefs.bioAsked = true; savePrefs();
    if (p.bio) { const b = await N.bioOn(); if (!b.ok && b.msg !== 'cancelled') toast(b.msg); }
    break;
  }
}
/** A recovery key typed in: checked against the account, then cross-signing, message keys and trust levels come back. */
async function useRecoveryKey(text, auth) {
  let key; try { key = cryptoApi.decodeRecoveryKey(String(text || '').trim()); } catch (e) { return false; }
  const id = await client.secretStorage.getDefaultKeyId(); const ki = id && await client.secretStorage.getKey(id);
  if (!ki || !(await client.secretStorage.checkKey(key, ki[1]))) return false;
  ssss = { id, key };
  const cr = client.getCrypto();
  if (!(await cr.isCrossSigningReady())) await cr.bootstrapCrossSigning({ authUploadDeviceSigningKeys: auth });
  try {
    await cr.loadSessionBackupPrivateKeyFromSecretStorage(); await cr.checkKeyBackupAndEnable();
    cr.restoreKeyBackup().then(() => scheduleRender()).catch(e => console.warn('restore backup', e));
  } catch (e) { console.warn('backup', e); }
  try { const t = await client.secretStorage.get(NS + '.levels'); if (t) { levels = Object.assign({}, JSON.parse(t), levels); S.set('levels', levels); trustCache.clear(); } } catch (e) { console.warn('levels', e); }
  return true;
}
/** New recovery key: shown once, then secret storage (cross-signing keys, trust levels) and a new key backup on the Pi. */
async function newRecovery() {
  const cr = client.getCrypto();
  const gen = await cr.createRecoveryKeyFromPassphrase();
  await gate('rkshow', { key: gen.encodedPrivateKey });
  busy(true, 'Wiederherstellung wird eingerichtet…');
  try { await cr.bootstrapSecretStorage({ createSecretStorageKey: async () => gen, setupNewSecretStorage: true, setupNewKeyBackup: true }); }
  finally { busy(false); }
  if (!ssss || !ssss.key) ssss = { id: await client.secretStorage.getDefaultKeyId(), key: gen.privateKey };
  backupLevels(true);
}
let lvTimer = null;
/** Trust levels also live in secret storage (encrypted with the recovery key), so they come back after a wipe. */
function backupLevels(now) {
  clearTimeout(lvTimer);
  const go = () => { if (client && ssss) client.secretStorage.store(NS + '.levels', JSON.stringify(levels)).catch(e => console.warn('levels backup', e)); };
  if (now) go(); else lvTimer = setTimeout(go, 1500);
}
const pcRule = pc => !pc || pc.length < 6 ? 'Der Code braucht mindestens 6 Zeichen.' : pc.startsWith('00') ? 'Der Code darf nicht mit 00 beginnen (00 ist für die Notlöschung reserviert).' : pc.length > 64 ? 'Der Code ist zu lang.' : '';
const groupKey = k => esc(k).replace(/ /g, '&#8203; ');

SCREENS.rkshow = (t) => `<div class="screen"><div class="scroll"><div class="pad stack" style="max-width:520px;margin:0 auto">
  <h2 style="font-family:Cinzel,serif;margin:16px 0 0;font-size:22px;overflow-wrap:anywhere;hyphens:auto">Wiederherstellungsschlüssel</h2>
  <div class="note">Schreib diesen Schlüssel auf Papier ab und bewahre ihn sicher auf, nicht im Handy und nicht in einer Cloud. Du brauchst ihn nach 3 falschen Codes, nach der Notlöschung „00“, nach dem Abmelden und auf einem neuen Handy. Damit kommen deine Bestätigungen (Grün/Orange) und alte Nachrichten zurück.</div>
  <div class="rkey mono" id="rkKey">${groupKey(t.key)}</div>
  <button class="btn line" id="rkCopy">Kopieren (wird nach 60 s gelöscht)</button>
  <label class="f">Zur Kontrolle die letzten 4 Zeichen eingeben<input id="rkLast" autocapitalize="off" autocorrect="off" autocomplete="off" maxlength="8"></label>
  <div class="err" id="rkErr"></div>
  <button class="btn wide" id="rkGo">Aufgeschrieben, weiter</button>
</div></div></div>`;
MOUNT.rkshow = (t) => {
  $('rkCopy').onclick = () => { N.copySensitive(t.key); toast('Kopiert. Die Zwischenablage wird nach 60 s gelöscht.'); };
  $('rkGo').onclick = () => {
    const last = t.key.replace(/\s+/g, '').slice(-4);
    if ($('rkLast').value.replace(/\s+/g, '') !== last) { $('rkErr').textContent = 'Die letzten 4 Zeichen stimmen nicht. Bitte den Schlüssel genau abschreiben.'; return; }
    passGate(true);
  };
};
SCREENS.rkenter = () => `<div class="screen"><div class="scroll"><div class="pad stack" style="max-width:520px;margin:0 auto">
  <h2 style="font-family:Cinzel,serif;margin:16px 0 0;font-size:22px;overflow-wrap:anywhere;hyphens:auto">Wiederherstellungsschlüssel eingeben</h2>
  <div class="note">Dieses Konto hat schon einen Wiederherstellungsschlüssel (von früher, vor dem Abmelden oder der Notlöschung, oder von einem anderen Handy). Gib ihn ein: Dann bist du für die anderen weiter bestätigt, und deine Bestätigungen und alten Nachrichten kommen zurück.</div>
  <label class="f">Wiederherstellungsschlüssel<textarea id="rkIn" rows="3" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" class="mono"></textarea></label>
  <button class="btn wide" id="rkGo">Weiter</button>
  <button class="btn line" id="rkLost">Schlüssel verloren</button>
</div></div></div>`;
MOUNT.rkenter = () => {
  $('rkGo').onclick = () => passGate({ text: $('rkIn').value });
  $('rkLost').onclick = async () => {
    if (await confirmSheet('Neu anfangen?', 'Ohne den alten Schlüssel bekommst du neue Konto-Schlüssel und einen neuen Wiederherstellungsschlüssel. Alle anderen sehen dich dann als Grau und müssen dich neu bestätigen (QR oder Anruf); alte Nachrichten kannst du nicht mehr lesen. Dein Konto-Passwort wird gebraucht.', 'Neu anfangen', true)) passGate({ reset: true });
  };
};
SCREENS.pcset = (t) => {
  const li = N.lockInfo();
  return `<div class="screen"><div class="scroll"><div class="pad stack" style="max-width:520px;margin:0 auto">
  <h2 style="font-family:Cinzel,serif;margin:16px 0 0;font-size:22px;overflow-wrap:anywhere;hyphens:auto">Code für SR_Comms</h2>
  <div class="note">Dieser Code öffnet SR_Comms: beim Start und nach 30 Sekunden im Hintergrund. Er gilt nur für SR_Comms auf diesem Handy, nicht für das Handy selbst. Mindestens 6 Zeichen, nicht mit 00 am Anfang. Nach 3 falschen Codes hintereinander öffnet nur noch der Wiederherstellungsschlüssel.</div>
  <label class="f">Code<input id="pc1" type="password" inputmode="numeric" autocomplete="new-password"></label>
  <label class="f">Code wiederholen<input id="pc2" type="password" inputmode="numeric" autocomplete="new-password"></label>
  <button class="btn line" id="pcAbc" style="align-self:flex-start;min-height:36px">Buchstaben-Tastatur</button>
  ${li.bioAvail ? `<label class="chk"><input type="checkbox" id="pcBio" checked> <span class="grow">Auch mit Fingerabdruck entsperren (in den Einstellungen abschaltbar)</span></label>` : ''}
  <div class="err" id="pcErr"></div>
  <button class="btn wide" id="pcGo">Code festlegen</button>
</div></div></div>`;
};
MOUNT.pcset = () => {
  $('pcAbc').onclick = () => { for (const i of [$('pc1'), $('pc2')]) i.inputMode = i.inputMode === 'numeric' ? 'text' : 'numeric'; $('pc1').focus(); };
  $('pcGo').onclick = () => {
    const a = $('pc1').value, b = $('pc2').value, bad = pcRule(a);
    if (bad) { $('pcErr').textContent = bad; return; }
    if (a !== b) { $('pcErr').textContent = 'Die beiden Codes sind nicht gleich.'; return; }
    passGate({ pc: a, bio: !!($('pcBio') && $('pcBio').checked) });
  };
};

/* ---------------------------------------------------------------- trust levels */
const LV_NAME = { green: 'Grün · persönlich bestätigt', orange: 'Orange · per Anruf bestätigt', grey: 'Grau · unbestätigt' };
const LV_TEXT = {
  green: 'Ihr habt euch persönlich per QR bestätigt. Volle Rechte: alle Gruppen, Vault-Pakete, Standort.',
  orange: 'Vorläufig über einen Live-Anruf bestätigt. Darf schreiben, aber nicht in Gruppen „Nur Grün“ und bekommt keine Vault-Pakete und Standorte. Bleibt Orange, bis ihr euch persönlich trefft.',
  grey: 'Nicht bestätigt. Dieses Gerät bekommt keine Schlüssel und kann nichts lesen. Schreiben ist erst nach der Bestätigung möglich.',
};
const trustCache = new Map();
function level(userId) {
  if (!client || userId === client.getUserId()) return 'green';
  if (levels[userId] === 'grey') return 'grey';
  const v = trustCache.get(userId);
  if (v === undefined) { refreshTrust(userId); return levels[userId] || 'grey'; }
  if (!v) return 'grey';
  return levels[userId] === 'green' ? 'green' : 'orange';
}
async function refreshTrust(userId) {
  try { const st = await client.getCrypto().getUserVerificationStatus(userId); const v = st.isCrossSigningVerified(); if (trustCache.get(userId) !== v) { trustCache.set(userId, v); scheduleRender(); } }
  catch (e) { trustCache.set(userId, false); }
}
function setLevel(userId, lv) { levels[userId] = lv; saveLevels(); trustCache.delete(userId); refreshTrust(userId); scheduleRender(); }

/* ---------------------------------------------------------------- rooms */
function rooms() {
  if (!client) return [];
  return client.getRooms().filter(r => ['join', 'invite'].includes(r.getMyMembership()));
}
function isDM(room) { const d = room.currentState.getStateEvents(NS + '.dm', ''); if (d) return true; return room.getJoinedMemberCount() + room.getInvitedMemberCount() <= 2 && !room.currentState.getStateEvents('m.room.name', ''); }
function dmPartner(room) {
  const me = client.getUserId();
  const m = room.getMembers().find(x => x.userId !== me && ['join', 'invite'].includes(x.membership));
  if (m) return m.userId;
  const inv = room.getMember(me); const s = inv && inv.events && inv.events.member && inv.events.member.getSender();
  return s && s !== me ? s : null;
}
function roomName(room) { if (isDM(room)) { const p = dmPartner(room); return p ? displayName(p, room) : 'Chat'; } return room.name || 'Gruppe'; }
function displayName(userId, room) { const m = room && room.getMember(userId); const u = client.getUser(userId); return (m && m.name && m.name !== userId ? m.name : u && u.displayName) || userId.replace(/^@/, '').split(':')[0]; }
function greenOnly(room) { const e = room.currentState.getStateEvents(EV_GREEN_ONLY, ''); return !!(e && e.getContent().enabled); }
function members(room) { return room.getMembers().filter(m => ['join', 'invite'].includes(m.membership)); }
function others(room) { const me = client.getUserId(); return members(room).filter(m => m.userId !== me); }
function dmWith(userId) { return rooms().find(r => r.getMyMembership() === 'join' && isDM(r) && dmPartner(r) === userId); }
function contacts() {
  const set = new Map();
  for (const r of rooms()) if (r.getMyMembership() === 'join' && isDM(r)) { const p = dmPartner(r); if (p) set.set(p, displayName(p, r)); }
  return [...set.entries()].map(([id, name]) => ({ id, name, lv: level(id) }));
}
/** May I send in this room? → {ok, why, blockers} */
function sendRule(room) {
  const os = others(room);
  const grey = os.filter(m => level(m.userId) === 'grey');
  if (grey.length) return { ok: false, why: isDM(room) ? 'Unbestätigt (Grau). Schreiben ist erst nach der Bestätigung möglich.' : grey.map(m => displayName(m.userId, room)).join(', ') + ' ist Grau. Senden ist gesperrt, bis bestätigt oder entfernt.' };
  if (greenOnly(room)) { const nog = os.filter(m => level(m.userId) !== 'green'); if (nog.length) return { ok: false, why: 'Gruppe „Nur Grün“: ' + nog.map(m => displayName(m.userId, room)).join(', ') + ' ist nicht Grün. Senden gesperrt.' }; }
  return { ok: true };
}
/** Vault packages and locations: only to green, in groups only "Nur Grün". */
function richRule(room) {
  if (isDM(room)) { const p = dmPartner(room); return level(p) === 'green' ? { ok: true } : { ok: false, why: 'Nur an Grün möglich' }; }
  return greenOnly(room) ? { ok: true } : { ok: false, why: 'Nur in Gruppen „Nur Grün“' };
}

/* ---------------------------------------------------------------- events and messages */
const hidden = new Set();   // event ids hidden after their time ran out
function onTimeline(ev, room, toStart) {
  if (toStart || !room) return;
  if (!ev.isEncrypted()) { radio.onMatrixEvent(ev, room); reports.onEvent(ev, room); }
  const me = client.getUserId();
  if (ev.getSender() !== me && ev.getType() === 'm.room.encrypted' || ev.getType() === 'm.room.message') {
    const t = top();
    if (ev.getSender() !== me && !(t.name === 'chat' && t.roomId === room.roomId && document.visibilityState === 'visible') && syncState === 'SYNCING' && Date.now() - ev.getTs() < 120e3) N.notify('SR_Comms', 'Neue Nachricht', room.roomId);
  }
  scheduleRender();
}
function content(ev) { return ev.isRedacted() ? null : ev.getContent(); }
function visibleEvents(room) {
  const now = Date.now();
  return room.getLiveTimeline().getEvents().filter(ev => {
    const t = ev.getType();
    if (t === 'm.room.encrypted' && !ev.isDecryptionFailure()) return false;   // still decrypting
    if (!['m.room.message', 'm.room.encrypted', 'm.room.member', 'm.room.name', EV_GREEN_ONLY].includes(t)) return false;
    if (ev.isRedacted() || hidden.has(ev.getId())) return false;
    const c = ev.getContent();
    if (c[KEY_EXPIRES] && c[KEY_EXPIRES] < now) return false;
    if (c['m.relates_to'] && c['m.relates_to'].rel_type === 'm.replace') return false;
    if (reports.isAck(c)) return false;                                  // receipts show on the report card
    return true;
  });
}
function lastText(room) {
  const evs = visibleEvents(room).filter(e => e.getType() !== 'm.room.member');
  const ev = evs[evs.length - 1];
  if (!ev) return { text: room.getMyMembership() === 'invite' ? 'Einladung' : '', ts: 0 };
  const c = latestContent(room, ev);
  const who = isDM(room) || ev.getSender() === client.getUserId() ? (ev.getSender() === client.getUserId() ? 'Du: ' : '') : displayName(ev.getSender(), room) + ': ';
  return { text: who + preview(ev, c), ts: ev.getTs() };
}
function preview(ev, c) {
  if (ev.isDecryptionFailure()) return 'Nicht lesbar (fehlender Schlüssel)';
  if (!c) return '';
  if (c[EV_VAULT]) return 'Vault-Paket: ' + (c[EV_VAULT].name || 'Datei');
  if (c[KEY_REPORT]) return reports.preview(c);
  if (c[KEY_SIGHT]) return 'Sichtung' + (c[KEY_SIGHT].n != null ? ' #' + c[KEY_SIGHT].n : '');
  if (c.msgtype === 'm.key.verification.request') return 'Bestätigung angefragt';
  if (c.msgtype === 'm.location') return c[KEY_LIVE] ? 'Live-Standort' : 'Standort';
  if (c.msgtype === 'm.file' || c.msgtype === 'm.image') return 'Datei: ' + (c.body || '');
  return c.body || '';
}
/** Time of the newest edit of an event (a live location's last update). */
function latestTs(room, ev) {
  const id = ev.getId(); let ts = ev.getTs();
  for (const e of room.getLiveTimeline().getEvents()) { const rel = e.getContent() && e.getContent()['m.relates_to']; if (rel && rel.rel_type === 'm.replace' && rel.event_id === id && e.getSender() === ev.getSender() && e.getTs() > ts) ts = e.getTs(); }
  return ts;
}
/** The newest edit of an event (live location updates are edits). */
function latestContent(room, ev) {
  const id = ev.getId(); let best = null;
  for (const e of room.getLiveTimeline().getEvents()) {
    const c = e.getContent(); const rel = c && c['m.relates_to'];
    if (rel && rel.rel_type === 'm.replace' && rel.event_id === id && e.getSender() === ev.getSender() && c['m.new_content']) if (!best || e.getTs() > best.ts) best = { ts: e.getTs(), c: c['m.new_content'] };
  }
  return best ? best.c : ev.getContent();
}
async function sendContent(room, c, timerMs) {
  const r = sendRule(room); if (!r.ok) { toast(r.why); return null; }
  if (prefs.silence && !c[radio.KEY_SOS]) { toast('Funkstille ist an: nichts wird gesendet.'); return null; }
  if (timerMs) c[KEY_EXPIRES] = Date.now() + timerMs;
  try { return await client.sendEvent(room.roomId, 'm.room.message', c); }
  catch (e) { toast('Nicht gesendet: ' + errText(e)); return null; }
}
function errText(e) {
  const m = (e && (e.data && e.data.error || e.message)) || String(e);
  if (/unverified|not verified|blacklist/i.test(m)) return 'nicht alle Geräte sind bestätigt';
  return m;
}
/* Self-destruct (#12): receivers hide a message when its time is over, the sender also deletes it on the server. */
async function expiryLoop() {
  if (!client) return;
  const now = Date.now(), me = client.getUserId();
  for (const room of rooms()) for (const ev of room.getLiveTimeline().getEvents()) {
    const c = ev.getContent(); if (!c || !c[KEY_EXPIRES] || ev.isRedacted()) continue;
    if (c[KEY_EXPIRES] <= now && !hidden.has(ev.getId())) { hidden.add(ev.getId()); scheduleRender(); if (ev.getSender() === me && ev.getId() && !ev.getId().startsWith('~')) client.redactEvent(room.roomId, ev.getId(), undefined, { reason: 'abgelaufen' }).catch(() => { }); }
  }
  clearTimeout(expiryLoop.t); expiryLoop.t = setTimeout(expiryLoop, 20000);
}

/* ---------------------------------------------------------------- render */
let renderQueued = false;
function scheduleRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }
const app = $('app');
function render() {
  if (!session) { if (!nav.stack.length || !['setup'].includes(top().name)) nav.stack = [{ name: 'setup' }]; }
  else if (!client) { app.innerHTML = `<div class="screen"><div class="empty">Verbinde…</div></div>`; return; }
  const t = top();
  const keepScroll = app.querySelector('#msgs'); const atBottom = keepScroll ? keepScroll.scrollHeight - keepScroll.scrollTop - keepScroll.clientHeight < 60 : true;
  const sc = app.querySelector('.scroll'); const scrollTop = sc && app.dataset.screen === t.name + (t.roomId || '') ? sc.scrollTop : 0;
  const draft = $('draft') ? $('draft').value : null;
  const fn = SCREENS[t.name] || SCREENS.list;
  if (t.name === 'chat' && app.dataset.screen === 'chat' + t.roomId && $('msgs')) { updateChat(t, atBottom); return; }
  if (t.name === 'mchat' && app.dataset.screen === 'mchat' + t.roomId && $('msgs')) { radio.mchatUpdate(t); return; }
  if ((t.name === 'map' || t.name === 'tmap') && app.dataset.screen === t.name + (t.roomId || t.key || '')) { if (t.name === 'tmap') drawTeamPoints(t); return; }
  if (GATES.includes(t.name) && app.dataset.screen === t.name) return;   // setup screens: keep what was typed
  if (['report', 'pickpos', 'rview'].includes(t.name) && app.dataset.screen === t.name + (t.roomId || t.key || '') + (t.i || '')) return;   // forms and maps: keep what was typed
  app.dataset.screen = t.name + (t.roomId || t.key || '') + (t.name === 'rview' ? (t.i || '') : '');
  app.innerHTML = fn(t);
  const ns = app.querySelector('.scroll'); if (ns && scrollTop) ns.scrollTop = scrollTop;
  if (draft != null && $('draft')) $('draft').value = draft;
  (MOUNT[t.name] || (() => { }))(t);
}

/* Field Kit link: what each refusal really means (0.2.0) */
const FK_REASONS = {
  missing: 'SR Field Kit ist auf diesem Handy nicht installiert. Bitte unten von Hand eintragen.',
  nolink: 'Keine Verknüpfung mit SR Field Kit: Field Kit ist mit einem anderen Schlüssel signiert oder wurde nach SR_Comms installiert. Bitte unten von Hand eintragen (Nextcloud-App-Passwort).',
  fkold: 'Dieses SR Field Kit ist zu alt für die Verknüpfung (ab 0.8.0). Bitte unten von Hand eintragen.',
  nonc: 'In SR Field Kit ist keine Nextcloud eingerichtet. Bitte unten von Hand eintragen.',
  fkerror: 'SR Field Kit hat die Anfrage nicht beantwortet. Bitte unten von Hand eintragen.',
};

/* ---------------- setup: server, invite code or login */
let setupMode = 'invite', pendingInvite = null;
SCREENS.setup = () => `<div class="screen"><div class="scroll"><div class="pad stack" style="max-width:520px;margin:0 auto">
  <div style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:24px 0 8px">
    <img src="img/emblem.svg" alt="" style="width:120px;height:120px;border-radius:60px;background:#4B5320">
    <div style="font-family:Cinzel,serif;font-weight:700;font-size:26px;letter-spacing:1px">SR_Comms</div>
    <div class="note" style="text-align:center">Verschlüsselte Nachrichten für die Gruppe. Läuft nur über deinen Server und Tailscale.</div>
  </div>
  <div class="btns"><button class="btn ${setupMode === 'invite' ? '' : 'line'}" id="mInvite">Einladung</button><button class="btn ${setupMode === 'login' ? '' : 'line'}" id="mLogin">Anmelden</button></div>
  <label class="f">Server-Adresse<input id="sServer" inputmode="url" autocapitalize="off" autocorrect="off" placeholder="https://name.tailnet.ts.net" value="${esc((pendingInvite && pendingInvite.server) || S.get('lastServer', ''))}"></label>
  ${setupMode === 'invite' ? `<label class="f">Einladungscode<input id="sCode" autocapitalize="off" autocorrect="off" value="${esc((pendingInvite && pendingInvite.code) || '')}"></label>
  <label class="f">Benutzername (nur Kleinbuchstaben, Ziffern, . _ -)<input id="sUser" autocapitalize="off" autocorrect="off" placeholder="z. B. anna"></label>
  <label class="f">Anzeigename<input id="sName" placeholder="z. B. Anna Berger"></label>
  <label class="f">Passwort (mind. 12 Zeichen)<input id="sPw" type="password" autocomplete="new-password"></label>
  <label class="f">Passwort wiederholen<input id="sPw2" type="password" autocomplete="new-password"></label>`
  : `<label class="f">Benutzername oder @name:server<input id="sUser" autocapitalize="off" autocorrect="off"></label>
  <label class="f">Passwort<input id="sPw" type="password" autocomplete="current-password"></label>`}
  <div class="err" id="sErr"></div>
  <button class="btn wide" id="sGo">${setupMode === 'invite' ? 'Konto anlegen' : 'Anmelden'}</button>
  <div class="note">Neue Konten starten als <b>Grau</b>: Sie sehen nichts, bis sie persönlich (QR) oder per Anruf bestätigt sind. Die Server-Adresse bekommst du mit der Einladung. Tailscale muss dafür eingeschaltet sein.</div>
  <div class="note t-muted" style="text-align:center">Version ${VERSION}</div>
</div></div></div>`;
MOUNT.setup = () => {
  $('mInvite').onclick = () => { setupMode = 'invite'; render(); };
  $('mLogin').onclick = () => { setupMode = 'login'; render(); };
  $('sGo').onclick = () => (setupMode === 'invite' ? doRegister() : doLogin()).catch(e => { busy(false); $('sErr').textContent = errMsg(e); });
};
function errMsg(e) {
  const code = e && (e.errcode || (e.data && e.data.errcode));
  const map = { M_FORBIDDEN: 'Benutzername oder Passwort falsch.', M_USER_IN_USE: 'Dieser Benutzername ist schon vergeben.', M_INVALID_USERNAME: 'Ungültiger Benutzername.', M_WEAK_PASSWORD: 'Passwort zu schwach.', M_LIMIT_EXCEEDED: 'Zu viele Versuche, bitte kurz warten.' };
  if (map[code]) return map[code];
  if (/Failed to fetch|NetworkError|ConnectionError/i.test(String(e && (e.message || e.name)))) return 'Server nicht erreichbar. Ist Tailscale eingeschaltet und die Adresse richtig?';
  return (e && (e.data && e.data.error || e.message)) || String(e);
}
function normServer(s) { s = String(s || '').trim().replace(/\/+$/, ''); if (!s) throw new Error('Bitte die Server-Adresse eingeben.'); if (!/^https?:\/\//.test(s)) s = 'https://' + s; if (/^http:\/\//.test(s) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(s)) throw new Error('Die Adresse muss mit https:// beginnen.'); return s; }
async function doRegister() {
  const server = normServer($('sServer').value), code = $('sCode').value.trim(), user = $('sUser').value.trim().toLowerCase(), name = $('sName').value.trim(), pw = $('sPw').value;
  if (!code) throw new Error('Bitte den Einladungscode eingeben.');
  if (!/^[a-z0-9._=-]{2,32}$/.test(user)) throw new Error('Benutzername: 2–32 Zeichen, nur a–z, 0–9, . _ = -');
  if (pw.length < 12) throw new Error('Das Passwort braucht mindestens 12 Zeichen.');
  if (pw !== $('sPw2').value) throw new Error('Die Passwörter stimmen nicht überein.');
  busy(true, 'Konto wird angelegt…');
  N.setServer(server);
  const c = sdk.createClient({ baseUrl: server });
  const body = { username: user, password: pw, initial_device_display_name: deviceName(), inhibit_login: false };
  let r, sess;
  try { r = await c.registerRequest(body); } catch (e) { if (!e.data || !e.data.session) throw e; sess = e.data.session; }
  for (let i = 0; !r && i < 4; i++) {
    try {
      const done = (sess && (await peekStages(c, body, sess))) || [];
      const stage = done.includes('m.login.registration_token') ? 'm.login.dummy' : 'm.login.registration_token';
      r = await c.registerRequest(Object.assign({}, body, { auth: stage === 'm.login.dummy' ? { type: stage, session: sess } : { type: stage, token: code, session: sess } }));
    } catch (e) { if (e.data && e.data.session && e.httpStatus === 401 && !e.data.errcode) { sess = e.data.session; continue; } if (e.data && (e.data.errcode === 'M_FORBIDDEN' || /registration token/i.test(e.data.error || ''))) throw new Error('Der Einladungscode ist ungültig oder schon verbraucht.'); throw e; }
  }
  if (!r || !r.access_token) throw new Error('Registrierung nicht abgeschlossen.');
  session = { server, userId: r.user_id, deviceId: r.device_id, token: r.access_token };
  S.set('session', session); S.set('lastServer', server);
  const cl = sdk.createClient({ baseUrl: server, accessToken: r.access_token, userId: r.user_id });
  if (name) await cl.setDisplayName(name).catch(() => { });
  pendingInvite = null;
  busy(true, 'Schlüssel werden eingerichtet…');
  await startClient(pw); busy(false);
  toast('Konto angelegt. Lass dich jetzt persönlich per QR bestätigen.');
}
const deviceName = () => ('SR_Comms ' + (N.info().device || 'Android')).slice(0, 60);
async function peekStages(c, body, sess) { try { await c.registerRequest(Object.assign({}, body, { auth: { session: sess } })); return null; } catch (e) { return (e.data && e.data.completed) || []; } }
async function doLogin() {
  const server = normServer($('sServer').value); let user = $('sUser').value.trim(); const pw = $('sPw').value;
  if (!user || !pw) throw new Error('Bitte Benutzername und Passwort eingeben.');
  busy(true, 'Anmelden…');
  N.setServer(server);
  const c = sdk.createClient({ baseUrl: server });
  const r = await c.loginRequest({ type: 'm.login.password', identifier: { type: 'm.id.user', user }, password: pw, initial_device_display_name: deviceName() });
  session = { server, userId: r.user_id, deviceId: r.device_id, token: r.access_token };
  S.set('session', session); S.set('lastServer', server);
  busy(true, 'Schlüssel werden geladen…');
  await startClient(pw); busy(false);
}
/** srcomms://invite?s=<server>&c=<code> (from the invite link) */
SRC.invite = function (server, code) { if (session) { toast('Du bist schon angemeldet.'); return; } pendingInvite = { server, code }; setupMode = 'invite'; nav.stack = [{ name: 'setup' }]; render(); };

/* ---------------- chat list */
SCREENS.list = () => {
  const list = rooms().map(r => ({ r, l: lastText(r) })).sort((a, b) => (b.r.getMyMembership() === 'invite') - (a.r.getMyMembership() === 'invite') || b.l.ts - a.l.ts);
  const st = syncState === 'SYNCING' || syncState === 'PREPARED' ? ['on', 'Verbunden · geschlossener Server'] : syncState === 'RECONNECTING' || syncState === 'ERROR' ? ['off', 'Keine Verbindung zum Server (Tailscale an?)'] : ['', 'Verbinde…'];
  if (radio.isReady()) st[1] += radio.channelOk() ? ' · Funk bereit' : ' · Funkgerät verbunden';
  return `<div class="screen">
  <div class="bar"><div class="brand"><img src="img/emblem.svg" alt=""><div style="min-width:0"><div class="name">SR_Comms</div><div class="sub"><span class="dot ${st[0]}"></span>${esc(st[1])}</div></div></div>
    <button class="ib" id="bLock" aria-label="App sperren">${icon('lock')}</button><button class="ib" id="bSet" aria-label="Einstellungen">${icon('gear')}</button></div>
  <div class="legend"><span><i class="lg" style="background:var(--green)"></i>Grün: persönlich</span><span><i class="lg" style="background:var(--orange)"></i>Orange: per Anruf</span><span><i class="lg" style="background:var(--grey)"></i>Grau: offen</span></div>
  ${radio.listTop()}
  <div class="scroll" style="padding-bottom:90px">${radio.listRows()}${list.length ? list.map(({ r, l }) => {
    const dm = isDM(r), inv = r.getMyMembership() === 'invite', p = dm ? dmPartner(r) : null, lv = dm && p ? level(p) : null;
    const unread = r.getUnreadNotificationCount ? r.getUnreadNotificationCount('total') : 0;
    return `<button class="row" data-room="${esc(r.roomId)}"><div class="av ${dm ? 'lv-' + lv : 'lv-group'}">${esc(initials(roomName(r)))}</div>
      <div class="grow"><div class="ttl">${esc(roomName(r))}${greenOnly(r) ? '<span class="tag">Nur Grün</span>' : ''}</div><div class="sub2">${inv ? '<span class="t-bronze">Einladung – tippen zum Annehmen</span>' : esc(l.text)}</div></div>
      <div class="meta"><span>${l.ts ? fmtTime(l.ts) : ''}</span>${unread > 0 ? `<span class="badge">${unread}</span>` : ''}</div></button>`;
  }).join('') : `<div class="empty">Noch keine Chats.<br>Tippe auf „Person hinzufügen“ und zeigt euch gegenseitig den QR-Code.</div>`}</div>
  <button class="fab" id="bAdd">${icon('plus')}Person hinzufügen</button></div>`;
};
MOUNT.list = () => {
  $('bLock').onclick = () => lockNow();
  $('bSet').onclick = () => go('settings');
  $('bAdd').onclick = () => addSheet();
  app.querySelectorAll('[data-room]').forEach(b => b.onclick = () => openRoom(b.dataset.room));
  app.querySelectorAll('[data-mroom]').forEach(b => b.onclick = () => go('mchat', { roomId: b.dataset.mroom }));
  radio.mountSos(app);
};
async function openRoom(roomId) {
  const r = client.getRoom(roomId); if (!r) return;
  if (r.getMyMembership() === 'invite') {
    const from = dmPartner(r) || 'jemand';
    const ok = await confirmSheet('Einladung', `${isDM(r) ? 'Chat' : 'Gruppe „' + r.name + '“'} von ${from}. Annehmen?`, 'Annehmen');
    if (!ok) { const del = await confirmSheet('Ablehnen?', 'Die Einladung wird abgelehnt.', 'Ablehnen', true); if (del) client.leave(roomId).catch(() => { }); return; }
    busy(true, 'Trete bei…'); try { await client.joinRoom(roomId); } catch (e) { busy(false); toast(errText(e)); return; } busy(false);
  }
  go('chat', { roomId });
}
function addSheet() {
  sheet(`<h2>Person hinzufügen</h2>
    <button class="choice primary" data-a="show"><b>Meinen Code zeigen</b><small>Die andere Person scannt ihn (unter 4 Augen)</small></button>
    <button class="choice" data-a="scan"><b>Code scannen</b><small>Kamera öffnen und den Code der anderen Person scannen</small></button>
    <button class="choice" data-a="id"><b>Benutzer-ID eingeben</b><small>Für die Bestätigung per Anruf (Orange)</small></button>
    <button class="choice" data-a="group"><b>Neue Gruppe</b><small>Mit bestätigten Personen</small></button>
    ${isAdmin ? `<button class="choice edge-bronze" data-a="invite"><b>Einladung erstellen (Admin)</b><small>Einmal-Code, 7 Tage gültig</small></button>` : ''}`,
    (el, close) => {
      el.querySelector('[data-a=show]').onclick = () => { close(); showMyCode(); };
      el.querySelector('[data-a=scan]').onclick = () => { close(); scanContact(); };
      el.querySelector('[data-a=id]').onclick = () => { close(); enterId(); };
      el.querySelector('[data-a=group]').onclick = () => { close(); newGroup(); };
      const inv = el.querySelector('[data-a=invite]'); if (inv) inv.onclick = () => { close(); makeInvite(); };
    });
}

/* ---------------- QR helpers */
function qrSvg(data, isBytes) {
  const q = qrcode(0, 'M');
  if (isBytes) { q.addData(Array.from(data).map(b => String.fromCharCode(b)).join(''), 'Byte'); } else q.addData(data, 'Byte');
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}
function utf8Bytes(s) { return new TextEncoder().encode(s); }
/** Opens the camera, returns the first QR code as {text, bytes} or null. */
async function scanQr(title, hint) {
  const perm = await N.askCamera(); if (!perm.ok) { toast('Ohne Kamera geht das Scannen nicht.'); return null; }
  return new Promise(res => {
    let stream = null, stop = false;
    const close = sheet(`<h2>${esc(title)}</h2><div class="cam"><video id="qv" playsinline muted></video><div class="frame"></div></div><div class="note">${esc(hint || '')}</div><button class="btn line" data-a="x">Abbrechen</button>`, async (el, close) => {
      el.querySelector('[data-a=x]').onclick = () => close();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        const v = el.querySelector('#qv'); v.srcObject = stream; await v.play();
        const cv = document.createElement('canvas'); const ctx = cv.getContext('2d', { willReadFrequently: true });
        const tick = () => {
          if (stop) return;
          if (v.videoWidth) {
            cv.width = v.videoWidth; cv.height = v.videoHeight; ctx.drawImage(v, 0, 0);
            const r = jsQR(ctx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
            if (r) { N.vibrate(40); close.onClose = null; close(); cleanup(); res({ text: r.data, bytes: new Uint8ClampedArray(r.binaryData) }); return; }
          }
          setTimeout(tick, 150);
        };
        tick();
      } catch (e) { toast('Kamera nicht verfügbar: ' + (e.message || e)); close(); }
    });
    const cleanup = () => { stop = true; if (stream) stream.getTracks().forEach(t => t.stop()); };
    close.onClose = () => { cleanup(); res(null); };
  });
}

/* ---------------- adding people and verification */
function showMyCode() {
  const me = client.getUserId();
  sheet(`<h2>Mein Code</h2><div class="qrbox">${qrSvg(CONTACT_PREFIX + me)}</div>
    <div class="note" style="text-align:center"><span class="mono">${esc(me)}</span><br>Die andere Person scannt diesen Code. Danach fragt SR_Comms hier nach der Bestätigung.</div>
    <button class="btn line" data-a="x">Schließen</button>`, (el, close) => { el.querySelector('[data-a=x]').onclick = close; });
}
async function scanContact() {
  const r = await scanQr('Code scannen', 'Den Code der anderen Person in den Rahmen halten.');
  if (!r) return;
  const t = String(r.text || '');
  if (!t.startsWith(CONTACT_PREFIX)) { toast('Das ist kein SR_Comms-Code.'); return; }
  await startContact(t.slice(CONTACT_PREFIX.length).trim(), 'qr');
}
function enterId() {
  sheet(`<h2>Benutzer-ID</h2><label class="f">z. B. @anna:stoicranger<input id="eid" autocapitalize="off" autocorrect="off"></label>
    <div class="note">Danach ruft ihr euch an (Signal, Threema oder Telefon), erkennt euch an der Stimme und vergleicht 7 Symbole. Ergibt Orange.</div>
    <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Weiter</button></div>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=ok]').onclick = () => { let v = el.querySelector('#eid').value.trim(); if (!v) return; if (!v.startsWith('@')) v = '@' + v; if (!v.includes(':')) v += ':' + client.getDomain(); close(); startContact(v, 'sas'); };
  });
}
/** Opens (or makes) the 1:1 chat with userId and starts a verification request in it. */
async function startContact(userId, method) {
  if (userId === client.getUserId()) { toast('Das bist du selbst.'); return; }
  busy(true, 'Verbinde mit ' + userId + '…');
  try {
    let room = dmWith(userId);
    if (!room) {
      const r = await client.createRoom({ preset: 'trusted_private_chat', is_direct: true, invite: [userId],
        initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } }, { type: NS + '.dm', state_key: '', content: { v: 1 } }].concat(retentionState()) });
      room = await waitRoom(r.room_id);
    }
    busy(false);
    nav.stack = [{ name: 'list' }, { name: 'chat', roomId: room.roomId }]; render();
    await waitJoin(room, userId, 120e3);
    const req = await client.getCrypto().requestVerificationDM(userId, room.roomId);
    trackVerification(req, method);
  } catch (e) { busy(false); toast(errText(e)); }
}
async function waitRoom(roomId) { for (let i = 0; i < 50; i++) { const r = client.getRoom(roomId); if (r) return r; await sleep(200); } throw new Error('Raum nicht gefunden'); }
async function waitJoin(room, userId, ms) {
  const t0 = Date.now(); let told = false;
  while (Date.now() - t0 < ms) { const m = room.getMember(userId); if (m && m.membership === 'join') return; if (!told) { toast('Warte, bis ' + userId + ' die Einladung annimmt…', 6000); told = true; } await sleep(700); }
  throw new Error(userId + ' hat die Einladung noch nicht angenommen. Später im Chat auf das Schild tippen.');
}
function onVerificationRequest(req) {
  if (req.isSelfVerification || req.initiatedByMe) return;   // our own requests are tracked where they were made
  // The first sync (and every restart) replays requests from the chat history, even finished ones, as "requested".
  // So: each request is taken only once (its transaction id is remembered), and in the first 5 s after the sync a
  // request is looked at again after the 5 s instead of being dropped (0.2.0: a live request right after a new
  // member's first sync was lost).
  if (req.phase !== cryptoApi.VerificationPhase.Requested) return;
  const wait = !syncedAt ? 5000 : 5000 - (Date.now() - syncedAt);
  if (wait > 0) { setTimeout(() => onVerificationRequest(req), wait); return; }
  if (typeof req.timeout === 'number' && req.timeout <= 0) return;                 // expired (requests live 10 min)
  try { const room = req.roomId && client.getRoom(req.roomId); const ev = room && req.transactionId && room.findEventById(req.transactionId); if (ev && Date.now() - ev.getTs() > 10 * 60e3) return; } catch (e) { }   // replayed from the history (e.g. after a wipe)
  if (GATES.includes(top().name)) { setTimeout(() => onVerificationRequest(req), 3000); return; }   // first the setup (0.3.0)
  if (req.transactionId) { if (seenTx.has(req.transactionId)) return; rememberTx(req.transactionId); }
  const from = req.otherUserId;
  const v = verifs.get(from); if (v && (v.req === req || (v.req.transactionId && v.req.transactionId === req.transactionId))) return;
  trackVerification(req, null);
}
const SAS_DE = { Dog: 'Hund', Cat: 'Katze', Lion: 'Löwe', Horse: 'Pferd', Unicorn: 'Einhorn', Pig: 'Schwein', Elephant: 'Elefant', Rabbit: 'Hase', Panda: 'Panda', Rooster: 'Hahn', Penguin: 'Pinguin', Turtle: 'Schildkröte', Fish: 'Fisch', Octopus: 'Tintenfisch', Butterfly: 'Schmetterling', Flower: 'Blume', Tree: 'Baum', Cactus: 'Kaktus', Mushroom: 'Pilz', Globe: 'Globus', Moon: 'Mond', Cloud: 'Wolke', Fire: 'Feuer', Banana: 'Banane', Apple: 'Apfel', Strawberry: 'Erdbeere', Corn: 'Mais', Pizza: 'Pizza', Cake: 'Kuchen', Heart: 'Herz', Smiley: 'Smiley', Robot: 'Roboter', Hat: 'Hut', Glasses: 'Brille', Spanner: 'Schraubenschlüssel', Santa: 'Weihnachtsmann', 'Thumbs Up': 'Daumen hoch', Umbrella: 'Regenschirm', Hourglass: 'Sanduhr', Clock: 'Uhr', Gift: 'Geschenk', 'Light Bulb': 'Glühbirne', Book: 'Buch', Pencil: 'Bleistift', Paperclip: 'Büroklammer', Scissors: 'Schere', Lock: 'Schloss', Key: 'Schlüssel', Hammer: 'Hammer', Telephone: 'Telefon', Flag: 'Flagge', Train: 'Zug', Bicycle: 'Fahrrad', Aeroplane: 'Flugzeug', Rocket: 'Rakete', Trophy: 'Pokal', Ball: 'Ball', Guitar: 'Gitarre', Trumpet: 'Trompete', Bell: 'Glocke', Anchor: 'Anker', Headphones: 'Kopfhörer', Folder: 'Ordner', Pin: 'Stecknadel' };
/** One verification with one person: shows the right sheet for each phase. method: 'qr' | 'sas' | null (incoming). */
function trackVerification(req, method) {
  const who = req.otherUserId;
  const old = verifs.get(who); if (old) { old.done = true; if (old.close) { old.close.onClose = null; old.close(); } if (old.req !== req && old.req.phase < cryptoApi.VerificationPhase.Done) old.req.cancel().catch(() => { }); }
  const st = { req, method, close: null, done: false, shown: '' };
  verifs.set(who, st);
  const show = (key, html, mount) => { if (st.shown === key) return; st.shown = key; if (st.close) { st.close.onClose = null; st.close(); } st.close = sheet(html, mount); st.close.onClose = () => { st.close = null; if (!st.done && req.phase < cryptoApi.VerificationPhase.Done) req.cancel().catch(() => { }); }; };
  const P = cryptoApi.VerificationPhase;
  const step = async () => {
    if (st.done) return;
    const ph = req.phase;
    if (ph === P.Requested && !req.initiatedByMe) {
      show('incoming', `<h2>Bestätigung</h2><div class="note">${esc(who)} möchte sich mit dir bestätigen.</div>
        <button class="choice primary" data-a="qr"><b>Persönlich per QR</b><small>Ihr steht nebeneinander · ergibt Grün</small></button>
        <button class="choice edge-orange" data-a="sas"><b>Per Anruf mit Symbolen</b><small>Ihr telefoniert gerade · ergibt Orange</small></button>
        <button class="btn line" data-a="x">Ablehnen</button>`, (el, close) => {
        el.querySelector('[data-a=qr]').onclick = () => { st.method = 'qr'; req.accept().catch(e => toast(errText(e))); };
        el.querySelector('[data-a=sas]').onclick = () => { st.method = 'sas'; req.accept().catch(e => toast(errText(e))); };
        el.querySelector('[data-a=x]').onclick = () => close();
      });
    } else if (ph === P.Requested && req.initiatedByMe) {
      show('wait', `<h2>Bestätigung</h2><div class="note">Warte auf ${esc(who)}… Die andere Person muss die Anfrage in SR_Comms annehmen.</div><button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => { el.querySelector('[data-a=x]').onclick = () => close(); });
    } else if (ph === P.Ready) {
      if (!st.method) st.method = 'qr';
      if (st.method === 'sas') {
        if (req.initiatedByMe) { try { const v = await req.startVerification('m.sas.v1'); runVerifier(v); } catch (e) { toast(errText(e)); } }
        else show('waitsas', `<h2>Per Anruf bestätigen</h2><div class="note">Warte auf die Symbole…</div><button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => { el.querySelector('[data-a=x]').onclick = () => close(); });
        return;
      }
      // QR in person: the one who received the request shows the code, the other scans it
      // generate the QR only once per request: a second call makes a new one and cancels the first
      if (!st.qr) st.qr = req.generateQRCode().catch(() => null);
      const qr = await st.qr;
      show('qr', `<h2>Persönlich bestätigen</h2>
        ${qr ? `<div class="qrbox">${qrSvg(qr, true)}</div><div class="note" style="text-align:center">${esc(who)} scannt diesen Code – oder du scannst den Code am anderen Handy.</div>` : `<div class="note">Scanne den Code am Handy von ${esc(who)}.</div>`}
        <button class="btn" data-a="scan">Code am anderen Handy scannen</button>
        <button class="btn line" data-a="sas">Stattdessen per Anruf (Orange)</button>
        <button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
        el.querySelector('[data-a=scan]').onclick = async () => {
          const r = await scanQr('Code scannen', 'Den Bestätigungscode am Handy von ' + who + ' scannen.');
          if (!r) return;
          try { const v = await req.scanQRCode(r.bytes); runVerifier(v); } catch (e) { toast('Code passt nicht: ' + errText(e)); }
        };
        el.querySelector('[data-a=sas]').onclick = async () => { st.method = 'sas'; try { const v = await req.startVerification('m.sas.v1'); runVerifier(v); } catch (e) { toast(errText(e)); } };
        el.querySelector('[data-a=x]').onclick = () => close();
      });
    } else if (ph === P.Started) {
      if (req.verifier) runVerifier(req.verifier);
    } else if (ph === P.Done) {
      st.done = true;
      const lv = (req.chosenMethod === 'm.sas.v1' || st.method === 'sas') ? 'orange' : 'green';
      if (st.close) { st.close.onClose = null; st.close(); st.close = null; }
      setLevel(who, lv); setTimeout(() => { trustCache.delete(who); refreshTrust(who); }, 1500);
      toast(lv === 'green' ? 'Bestätigt: Grün. Volle Rechte.' : 'Vorläufig bestätigt: Orange. Später persönlich per QR auf Grün.', 6000);
      verifs.delete(who);
    } else if (ph === P.Cancelled) {
      st.done = true; if (st.close) { st.close.onClose = null; st.close(); st.close = null; }
      const c = req.cancellationCode; if (c && c !== 'm.user') toast('Bestätigung abgebrochen (' + c + ').');
      verifs.delete(who);
    }
  };
  const runVerifier = (v) => {
    if (st.verifier === v) return; st.verifier = v;
    v.on(cryptoApi.VerifierEvent.ShowSas, (sas) => {
      const em = (sas.sas.emoji || []).map(([e, n]) => `<div><b>${esc(e)}</b><span>${esc(SAS_DE[n] || n)}</span></div>`).join('');
      show('sas', `<h2>Symbole vergleichen</h2><div class="note">Erkennst du ${esc(who)} an Stimme oder Gesicht? Dann lest euch diese 7 Symbole vor. Sie müssen auf beiden Handys gleich sein.</div>
        <div class="sas">${em}</div>
        <div class="btns"><button class="btn red" data-a="no">Stimmt nicht</button><button class="btn orange" data-a="yes">Stimmt</button></div>`, (el) => {
        el.querySelector('[data-a=yes]').onclick = () => { st.method = 'sas'; sas.confirm().catch(e => toast(errText(e))); show('confirming', `<h2>Bestätigung</h2><div class="note">Warte auf die andere Seite…</div>`); };
        el.querySelector('[data-a=no]').onclick = () => { sas.mismatch(); toast('Abgebrochen: Symbole stimmen nicht. Möglicher Angriff – nicht weiter schreiben.'); };
      });
    });
    v.on(cryptoApi.VerifierEvent.ShowReciprocateQr, (qr) => {
      show('recip', `<h2>Code gescannt?</h2><div class="note">Hat ${esc(who)} deinen Code gerade gescannt?</div>
        <div class="btns"><button class="btn red" data-a="no">Nein</button><button class="btn green" data-a="yes">Ja</button></div>`, (el) => {
        el.querySelector('[data-a=yes]').onclick = () => { st.method = 'qr'; qr.confirm(); };
        el.querySelector('[data-a=no]').onclick = () => qr.cancel();
      });
    });
    v.verify().catch(e => { if (!st.done) toast('Bestätigung fehlgeschlagen: ' + errText(e)); });
  };
  // one step at a time: Change events can come faster than a step finishes
  let queue = Promise.resolve();
  const next = () => { queue = queue.then(step).catch(e => console.warn('verification', e)); };
  req.on(cryptoApi.VerificationRequestEvent.Change, next);
  next();
}

/* ---------------- groups */
function retentionState() { const ms = RETENTION[prefs.retention] ? RETENTION[prefs.retention][1] : 0; return isAdmin && ms ? [{ type: 'm.room.retention', state_key: '', content: { max_lifetime: ms } }] : []; }
function newGroup() {
  const cs = contacts().filter(c => c.lv !== 'grey');
  sheet(`<h2>Neue Gruppe</h2><label class="f">Name<input id="gName" placeholder="z. B. Team Einsatz"></label>
    <label class="chk"><input type="checkbox" id="gGreen" checked> <span>Nur Grün<br><small class="t-muted">Nur persönlich bestätigte Personen</small></span></label>
    <div class="sec" style="padding:8px 4px 0">Mitglieder</div>
    ${cs.length ? cs.map(c => `<label class="chk"><input type="checkbox" data-u="${esc(c.id)}" data-lv="${c.lv}"> <span class="av sm lv-${c.lv}">${esc(initials(c.name))}</span><span class="grow">${esc(c.name)}<br><small class="t-${c.lv}">${c.lv === 'green' ? 'Grün' : 'Orange'}</small></span></label>`).join('') : '<div class="note">Noch keine bestätigten Kontakte.</div>'}
    <div class="err" id="gErr"></div>
    <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Erstellen</button></div>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=ok]').onclick = async () => {
      const name = el.querySelector('#gName').value.trim(), gOnly = el.querySelector('#gGreen').checked;
      const sel = [...el.querySelectorAll('[data-u]')].filter(i => i.checked);
      if (!name) { el.querySelector('#gErr').textContent = 'Bitte einen Namen eingeben.'; return; }
      if (gOnly && sel.some(i => i.dataset.lv !== 'green')) { el.querySelector('#gErr').textContent = 'In „Nur Grün“ nur grüne Personen.'; return; }
      close(); busy(true, 'Gruppe wird erstellt…');
      try {
        const r = await client.createRoom({ name, preset: 'private_chat', invite: sel.map(i => i.dataset.u),
          initial_state: [{ type: 'm.room.encryption', state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2', rotation_period_ms: 86400e3, rotation_period_msgs: 100 } },
            { type: EV_GREEN_ONLY, state_key: '', content: { enabled: gOnly } }, { type: 'm.room.history_visibility', state_key: '', content: { history_visibility: 'joined' } }].concat(retentionState()),
          power_level_content_override: { events: { [EV_GREEN_ONLY]: 100, 'm.room.encryption': 100 } } });
        await waitRoom(r.room_id); busy(false); go('chat', { roomId: r.room_id });
      } catch (e) { busy(false); toast(errText(e)); }
    };
  });
}
async function makeInvite() {
  busy(true, 'Einladung wird erstellt…');
  try {
    const r = await client.http.authedRequest('POST', '/registration_tokens/new', undefined, { uses_allowed: 1, expiry_time: Date.now() + 7 * 86400e3 }, { prefix: '/_synapse/admin/v1' });
    busy(false);
    const link = 'srcomms://invite?s=' + encodeURIComponent(session.server) + '&c=' + encodeURIComponent(r.token);
    sheet(`<h2>Einladung</h2><div class="note">Einmal gültig, 7 Tage. Zuerst Tailscale freigeben, dann diesen Link schicken. Neue Konten starten als Grau.</div>
      <div class="kv"><div><span>Server</span><span class="mono">${esc(session.server)}</span></div><div><span>Code</span><span class="mono">${esc(r.token)}</span></div></div>
      <div class="qrbox">${qrSvg(link)}</div>
      <button class="btn" data-a="copy">Link kopieren</button><button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
      el.querySelector('[data-a=copy]').onclick = () => { N.copySensitive(link); toast('Link kopiert (wird nach 60 s aus der Zwischenablage gelöscht).'); };
      el.querySelector('[data-a=x]').onclick = close;
    });
  } catch (e) { busy(false); toast('Nur für Admins: ' + errText(e)); }
}

/* ---------------- chat */
let msgTimer = 0;
SCREENS.chat = (t) => {
  const room = client.getRoom(t.roomId); if (!room) return SCREENS.list();
  const dm = isDM(room), p = dm ? dmPartner(room) : null, lv = dm && p ? level(p) : null;
  const sub = dm ? (p ? LV_NAME[lv] : '') : members(room).length + ' Mitglieder' + (greenOnly(room) ? ' · Nur Grün' : '');
  return `<div class="screen">
  <div class="bar"><button class="ib flat" id="cBack" aria-label="Zurück">${icon('back')}</button>
    <button class="grow" id="cInfo" style="border:0;background:transparent;display:flex;align-items:center;gap:10px;text-align:left;padding:0;min-height:44px">
      <span class="av sm ${dm ? 'lv-' + lv : 'lv-group'}">${esc(initials(roomName(room)))}</span>
      <span style="min-width:0"><span class="ttl" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(roomName(room))}</span><span class="sub2 ${dm ? 't-' + lv : ''}" style="display:block">${esc(sub)}</span></span></button>
    <button class="ib sosb" id="cSos" aria-label="SOS">SOS</button>
    <button class="ib flat bronze" id="cShield" aria-label="Sicherheit und Mitglieder">${icon(dm ? 'shield' : 'group')}</button></div>
  <div id="cBanner"></div>
  <div id="msgs"></div>
  <div class="composer">
    <button class="ib flat" id="cAttach" aria-label="Anhängen">${icon('clip')}</button>
    <button class="ib flat" id="cTiles" aria-label="Schnellnachricht">${icon('tiles')}</button>
    <button class="timer" id="cCh" aria-label="Weg"></button>
    <button class="timer" id="cTimer" aria-label="Sichtbarkeit"></button>
    <textarea id="draft" rows="1" placeholder="Nachricht"></textarea>
    <button class="ib send" id="cSend" aria-label="Senden">${icon('send')}</button>
  </div></div>`;
};
MOUNT.chat = (t) => {
  const room = client.getRoom(t.roomId); if (!room) return;
  $('cBack').onclick = () => SRC.back();
  $('cInfo').onclick = $('cShield').onclick = () => go('info', { roomId: t.roomId });
  $('cAttach').onclick = () => attachSheet(room);
  $('cTimer').onclick = () => { msgTimer = (msgTimer + 1) % TIMERS.length; drawTimer(); };
  msgCh = 'auto';
  $('cCh').onclick = () => { msgCh = { auto: 'mesh', mesh: 'lte', lte: 'auto' }[msgCh]; drawTimer(); };
  $('cTiles').onclick = () => radio.tilesSheet(room, msgCh);
  $('cSos').onclick = () => radio.sos(room);
  const d = $('draft');
  d.oninput = () => { d.style.height = 'auto'; d.style.height = Math.min(140, d.scrollHeight) + 'px'; };
  $('cSend').onclick = async () => {
    const text = d.value.trim(); if (!text) return;
    const ms = TIMERS[msgTimer][1];
    d.value = ''; d.style.height = 'auto';
    const r = await radio.sendText(room, text, msgCh, { timerMs: ms });
    if (!r) d.value = text;
    msgTimer = 0; drawTimer();
  };
  drawTimer();
  updateChat(t, true);
};
function drawTimer() {
  const b = $('cTimer'); if (!b) return; b.innerHTML = `<small>sichtbar</small>${TIMERS[msgTimer][0]}`; b.classList.toggle('set', msgTimer > 0);
  const c = $('cCh'); if (!c) return; const room = client.getRoom(top().roomId);
  const now = room ? radio.pick(room, msgCh) : 'lte';
  c.innerHTML = `<small>${msgCh === 'auto' ? 'Weg: Auto' : 'Weg'}</small>${{ lte: 'Server', mesh: 'Funk', none: 'keiner', silence: 'Stille' }[now]}`;
  c.classList.toggle('set', msgCh !== 'auto'); c.classList.toggle('mesh', now === 'mesh');
}
let msgCh = 'auto';                     // 'auto' | 'mesh' | 'lte' for the next messages in this chat
function updateChat(t, toBottom) {
  const room = client.getRoom(t.roomId); if (!room) return;
  const rule = sendRule(room);
  const L = lives.get(room.roomId);
  $('cBanner').innerHTML = radio.chatBanner(room) + (L ? `<div class="banner livebar">Du teilst deinen Standort in diesem Chat · ${L.until >= PERM ? 'dauerhaft, bis du stoppst' : 'noch ' + fmtLeft(L.until - Date.now())}${L.by === 'recon' ? ' · von SR Recon eingeschaltet' : ''}<button class="btn red" id="cLiveStop">Stopp</button></div>` : '') +
    (rule.ok ? (isDM(room) && level(dmPartner(room)) === 'orange' ? `<div class="banner t-orange">Vorläufig (Orange). Für Grün bei nächster Gelegenheit persönlich per QR bestätigen.</div>` : '') : `<div class="banner t-red">${esc(rule.why)}</div>`);
  radio.mountSos($('cBanner'));
  if ($('cLiveStop')) $('cLiveStop').onclick = () => stopLiveRoom(room.roomId);
  ['draft', 'cSend', 'cAttach', 'cTimer', 'cTiles', 'cCh'].forEach(id => { const e = $(id); if (e) e.disabled = !rule.ok; });
  drawTimer();
  if ($('draft')) $('draft').placeholder = rule.ok ? 'Nachricht' : 'Erst bestätigen';
  const evs = visibleEvents(room); const me = client.getUserId(); const dm = isDM(room);
  const box = $('msgs');
  const meshIds = new Set(); for (const ev of evs) { const c = ev.getContent(); if (c && c[radio.KEY_MESH] && c[radio.KEY_MESH].id) meshIds.add(c[radio.KEY_MESH].id); }
  const items = evs.map(ev => ({ ts: ev.getTs(), html: msgHtml(room, ev, me, dm) })).concat(radio.chatItems(room.roomId, meshIds).map(m => ({ ts: m.ts, html: radio.msgHtml(m, room) })));
  items.sort((a, b) => a.ts - b.ts);
  box.innerHTML = `<div class="pill">Ende-zu-Ende-verschlüsselt · Gruppenschlüssel wechselt täglich</div>` + items.map(i => i.html).join('');
  box.querySelectorAll('[data-act]').forEach(b => b.onclick = () => msgAction(room, b.dataset.act, b.dataset.ev));
  if (toBottom) box.scrollTop = box.scrollHeight;
  const last = evs[evs.length - 1];
  if (last && last.getSender() !== me && document.visibilityState === 'visible') {
    const key = room.roomId + last.getId(); if (updateChat.read !== key) { updateChat.read = key; client.sendReadReceipt(last, prefs.receipts ? 'm.read' : 'm.read.private').catch(() => { }); }
  }
}
function msgHtml(room, ev, me, dm) {
  const t = ev.getType(), mine = ev.getSender() === me;
  if (t === 'm.room.member') { const c = ev.getContent(), n = displayName(ev.getStateKey(), room); const what = { join: 'ist beigetreten', invite: 'wurde eingeladen', leave: 'hat verlassen', ban: 'wurde ausgeschlossen' }[c.membership]; return what ? `<div class="sys">${esc(n)} ${what}</div>` : ''; }
  if (t === EV_GREEN_ONLY) return `<div class="sys">„Nur Grün“ ${ev.getContent().enabled ? 'eingeschaltet' : 'ausgeschaltet'}</div>`;
  if (t === 'm.room.name') return `<div class="sys">Gruppe heißt jetzt „${esc(ev.getContent().name)}“</div>`;
  const c = latestContent(room, ev); const orig = ev.getContent();
  if (c.msgtype === 'm.key.verification.request') return `<div class="sys">${esc(displayName(ev.getSender(), room))} hat eine Bestätigung angefragt</div>`;
  const who = !mine && !dm ? `<div class="who">${esc(displayName(ev.getSender(), room))}</div>` : '';
  const exp = orig[KEY_EXPIRES] ? ' · verschwindet in ' + fmtLeft(orig[KEY_EXPIRES] - Date.now()) : '';
  const tm = `<div class="tm">${fmtTime(ev.getTs())}${exp}${mine && ev.status ? ' · …' : ''}</div>`;
  const id = esc(ev.getId());
  if (ev.isDecryptionFailure()) return `<div class="m ${mine ? 'me' : ''}"><div class="bub" style="opacity:.7">${who}<i>Nicht lesbar: Dieses Gerät hat den Schlüssel nicht bekommen (war es beim Senden schon bestätigt?).</i>${tm}</div></div>`;
  if (c[KEY_REPORT] && typeof c[KEY_REPORT] === 'object') return reports.cardHtml(room, ev, c, mine, who, tm);
  if (c[KEY_SIGHT] && typeof c[KEY_SIGHT] === 'object') return `<div class="m ${mine ? 'me' : ''}">${link.cardHtml(c[KEY_SIGHT], who, tm, ev.getId())}</div>`;
  if (c[EV_VAULT]) {
    const v = c[EV_VAULT];
    return `<div class="m ${mine ? 'me' : ''}"><div class="card vault">${who}<div class="kind">Vault-Paket</div><div class="fn">${esc(v.name)}</div>
      <div class="sub2">${fmtSize(v.size || 0)} · liegt verschlüsselt auf Nextcloud${v.exp ? ' · Link bis ' + new Date(v.exp).toLocaleDateString('de-AT') : ''}</div>
      <button class="btn" data-act="vault" data-ev="${id}">Entschlüsseln und öffnen</button>${tm}</div></div>`;
  }
  if (c.msgtype === 'm.location') {
    const g = parseGeo(c.geo_uri); const live = c[KEY_LIVE]; const left = live ? live - Date.now() : 0; const perm = live >= PERM;
    return `<div class="m ${mine ? 'me' : ''}"><div class="card">
      <div class="minimap" data-act="map" data-ev="${id}"><div class="grid"></div><div class="pin" style="background:${live && left > 0 ? 'var(--bronze)' : 'var(--green)'}"></div><div class="info">Karte öffnen</div></div>
      <div class="body">${who}<div class="kind" style="color:${live && left > 0 ? 'var(--bronze)' : 'var(--green)'}">${live ? (left > 0 ? (perm ? 'Live-Standort · dauerhaft' : 'Live-Standort · noch ' + fmtLeft(left)) : 'Live-Standort beendet') : 'Standort'}</div>
      <div class="coords">${g ? g.lat.toFixed(5) + ', ' + g.lon.toFixed(5) + (g.acc ? ' · ±' + Math.round(g.acc) + ' m' : '') : '?'}</div>
      <div class="btns" style="margin-top:6px"><button class="btn line" data-act="copy" data-ev="${id}" style="min-height:36px;font-size:13px">Position kopieren</button><button class="btn line" data-act="geo" data-ev="${id}" style="min-height:36px;font-size:13px">In Karten-App</button></div>
      ${mine && live && left > 0 ? `<button class="btn red" data-act="stoplive" data-ev="${id}" style="min-height:36px;margin-top:6px">Teilen beenden</button>` : ''}${tm}</div></div></div>`;
  }
  if (c.msgtype === 'm.file' || c.msgtype === 'm.image') {
    return `<div class="m ${mine ? 'me' : ''}"><div class="card vault" style="border-color:var(--line2)">${who}<div class="kind" style="color:var(--muted)">Datei</div><div class="fn">${esc(c.body)}</div><div class="sub2">${fmtSize((c.info && c.info.size) || 0)}</div>
      <div class="btns"><button class="btn line" data-act="fopen" data-ev="${id}">Öffnen</button><button class="btn line" data-act="fsave" data-ev="${id}">Speichern</button></div>${tm}</div></div>`;
  }
  if (c[radio.KEY_SOS]) return `<div class="m ${mine ? 'me' : ''}"><div class="bub sosmsg">${who}${esc(c.body || '')}${tm}</div></div>`;
  const via = c[radio.KEY_MESH] ? `<div class="tm"><span class="mtag mesh">Funk</span> gesendet ${fmtTime(c[radio.KEY_MESH].ts || ev.getTs())}</div>` : '';
  return `<div class="m ${mine ? 'me' : ''}"><div class="bub ${c[radio.KEY_TILE] != null ? 'tilemsg' : ''}">${who}${esc(c.body || '')}${via}${tm}</div></div>`;
}
async function msgAction(room, act, evId) {
  const ev = room.findEventById(evId); if (!ev) return;
  const c = latestContent(room, ev);
  if (['rack', 'rview', 'rmap', 'rcopy'].includes(act)) return reports.action(room, act, ev);
  if (act === 'smap' || act === 'scopy') {
    const o = c[KEY_SIGHT] && c[KEY_SIGHT].obj; if (!o || !isFinite(o.lat) || !isFinite(o.lon)) return;
    if (act === 'scopy') return copyPosition({ lat: +o.lat, lon: +o.lon });
    return go('map', { key: evId, roomId: room.roomId, lat: +o.lat, lon: +o.lon, label: 'Sichtung' + (c[KEY_SIGHT].n != null ? ' #' + c[KEY_SIGHT].n : '') });
  }
  if (act === 'copy' || act === 'geo' || act === 'map') {
    const g = parseGeo(c.geo_uri); if (!g) return;
    if (act === 'copy') return copyPosition(g);
    if (act === 'geo') return N.openGeo(g.lat, g.lon, displayName(ev.getSender(), room));
    return go('map', { key: evId, roomId: room.roomId, lat: g.lat, lon: g.lon, label: displayName(ev.getSender(), room) });
  }
  if (act === 'stoplive') { const L = lives.get(room.roomId); if (L && L.eventId === evId) return stopLiveRoom(room.roomId); return stopLive(room, ev); }
  if (act === 'vault') return openVault(c[EV_VAULT]);
  if (act === 'fopen' || act === 'fsave') {
    busy(true, 'Datei wird geladen…');
    try { const u8 = await downloadAttachment(c); busy(false); const type = (c.info && c.info.mimetype) || 'application/octet-stream'; if (act === 'fopen') N.openWith(c.body || 'datei', type, u8); else N.saveFile(c.body || 'datei', type, u8); }
    catch (e) { busy(false); toast('Datei nicht lesbar: ' + (e.message || e)); }
  }
}

/* ---------------- attachments: small files go encrypted through the Pi (Matrix v2 attachments) */
function attachSheet(room) {
  const rich = richRule(room);
  sheet(`<h2>Anhängen</h2>
    <button class="choice" data-a="file"><b>Foto oder kleine Datei</b><small>Bis 20 MB, verschlüsselt direkt im Chat</small></button>
    <button class="choice edge-bronze" data-a="vault" ${rich.ok ? '' : 'disabled'}><b>Als Vault-Paket senden</b><small>${rich.ok ? 'Große Dateien bis 100 MB: verschlüsselt auf Nextcloud, Schlüssel geht im Chat mit' : esc(rich.why)}</small></button>
    <button class="choice" data-a="loc" ${rich.ok ? '' : 'disabled'}><b>Standort</b><small>${rich.ok ? 'Einmalig oder live für eine feste Zeit' : esc(rich.why)}</small></button>
    <button class="choice" data-a="rep" ${rich.ok ? '' : 'disabled'}><b>Meldung</b><small>${rich.ok ? '9-Liner MEDEVAC oder Lagemeldung, mit Position' : esc(rich.why)}</small></button>
    <button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=rep]').onclick = () => { close(); reports.chooseSheet(room); };
    el.querySelector('[data-a=file]').onclick = () => { close(); sendFile(room); };
    el.querySelector('[data-a=vault]').onclick = () => { close(); sendVault(room); };
    el.querySelector('[data-a=loc]').onclick = () => { close(); locationSheet(room); };
  });
}
async function encryptAttachment(u8) {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32)); const iv = new Uint8Array(16); crypto.getRandomValues(iv.subarray(0, 8));
  const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-CTR', true, ['encrypt', 'decrypt']);
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter: iv, length: 64 }, key, u8));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc));
  return { data: enc, info: { v: 'v2', key: { kty: 'oct', alg: 'A256CTR', ext: true, key_ops: ['encrypt', 'decrypt'], k: b64u(keyBytes) }, iv: b64np(iv), hashes: { sha256: b64np(hash) } } };
}
async function decryptAttachment(enc, info) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc));
  if (b64np(hash) !== String(info.hashes.sha256).replace(/=+$/, '')) throw new Error('Prüfsumme falsch');
  const key = await crypto.subtle.importKey('jwk', info.key, 'AES-CTR', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CTR', counter: unb64any(info.iv), length: 64 }, key, enc));
}
async function sendFile(room) {
  const p = await N.pickFile(ATTACH_MAX); if (!p || !p.ok) { if (p && p.msg && p.msg !== 'cancelled') toast(p.msg); return; }
  if (p.size > ATTACH_MAX) { toast('Größer als 20 MB: bitte als Vault-Paket senden.'); return; }
  busy(true, 'Wird verschlüsselt und gesendet…');
  try {
    const u8 = await N.readPicked(); const e = await encryptAttachment(u8);
    const up = await client.uploadContent(new Blob([e.data], { type: 'application/octet-stream' }), { type: 'application/octet-stream', includeFilename: false });
    e.info.url = up.content_uri;
    const isImg = /^image\//.test(p.type);
    await sendContent(room, { msgtype: isImg ? 'm.image' : 'm.file', body: p.name, file: e.info, info: { mimetype: p.type, size: u8.length } }, TIMERS[msgTimer][1]);
  } catch (err) { toast('Nicht gesendet: ' + errText(err)); }
  busy(false);
}
async function downloadAttachment(c) {
  const f = c.file; if (!f || !f.url) throw new Error('keine Datei');
  const m = /^mxc:\/\/([^/]+)\/(.+)$/.exec(f.url); if (!m) throw new Error('ungültige Adresse');
  const r = await fetch(session.server + '/_matrix/client/v1/media/download/' + encodeURIComponent(m[1]) + '/' + encodeURIComponent(m[2]), { headers: { Authorization: 'Bearer ' + session.token } });
  if (!r.ok) throw new Error('Server: ' + r.status);
  return decryptAttachment(new Uint8Array(await r.arrayBuffer()), f);
}

/* ---------------- Vault packages (#2, #16): same crypto as SR Field Kit's vault (AES-256-GCM), file on Nextcloud,
   public read-only link that expires; link + key go inside the end-to-end encrypted message, so no password is needed. */
async function sendVault(room) {
  const nc = N.ncGet(); if (!nc.set) { toast('Zuerst Nextcloud in den Einstellungen einrichten.'); go('settings'); return; }
  const p = await N.pickFile(VAULT_MAX); if (!p || !p.ok) { if (p && p.msg && p.msg !== 'cancelled') toast(p.msg); return; }
  if (p.size > VAULT_MAX) { toast('Größer als 100 MB.'); return; }
  const days = await new Promise(res => { const c = sheet(`<h2>Link gültig für</h2><div class="grid3"><button class="btn line" data-d="1">1 Tag</button><button class="btn line" data-d="7">7 Tage</button><button class="btn line" data-d="30">30 Tage</button></div>`, (el, close) => el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { close.onClose = null; close(); res(+b.dataset.d); })); c.onClose = () => res(0); });
  if (!days) return;
  busy(true, 'Wird verschlüsselt…');
  try {
    const u8 = await N.readPicked();
    const keyBytes = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
    const head = new TextEncoder().encode('SRC1');
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, u8));
    const blob = new Uint8Array(4 + 12 + ct.length); blob.set(head, 0); blob.set(iv, 4); blob.set(ct, 16);
    busy(true, 'Vault-Ordner wird geprüft…');
    const folder = (await vaultFolder()) + 'comms/';
    const name = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('') + '.bin';
    busy(true, 'Wird hochgeladen…');
    await ncMkdirs(folder);
    const up = await N.nc('PUT', folder + name, blob); if (!(up.status >= 200 && up.status < 300)) throw new Error('Upload: ' + (up.error || up.status));
    const exp = new Date(Date.now() + days * 86400e3); const expStr = exp.toISOString().slice(0, 10);
    const sh = await N.nc('OCS-SHARE', folder + name, null, { expireDate: expStr });
    if (!(sh.status >= 200 && sh.status < 300)) throw new Error('Link: ' + (sh.error || sh.status));
    const j = JSON.parse(new TextDecoder().decode(sh.body)); const token = j.ocs && j.ocs.data && j.ocs.data.token; if (!token) throw new Error('Kein Link bekommen');
    const host = nc.url.replace(/\/+$/, '');
    await sendContent(room, { msgtype: 'm.text', body: 'Vault-Paket: ' + p.name + ' (SR_Comms nötig)', [EV_VAULT]: { v: 1, name: p.name, type: p.type, size: u8.length, host, token, key: b64u(keyBytes), exp: exp.getTime() } }, TIMERS[msgTimer][1]);
  } catch (e) { toast('Vault-Paket nicht gesendet: ' + (e.message || e)); }
  busy(false);
}
/* Vault folder (0.3.0, #28): chosen in the settings or taken over from SR Field Kit. A vault moved in Field Kit leaves
   moved.json {movedTo} in its old folder; SR_Comms follows it (several moves in a row too) and keeps the new folder. */
const VAULT_DEFAULT = '/Stoic Ranger/vault/';
function normFolder(f) { f = String(f || '').trim().replace(/\\/g, '/'); if (!f) return ''; if (!f.startsWith('/')) f = '/' + f; if (!f.endsWith('/')) f += '/'; return /(^|\/)\.\.?(\/|$)/.test(f) ? '' : f.replace(/\/{2,}/g, '/'); }
/** get(path) → {status, body: Uint8Array}. Returns {folder, moved}. */
async function followMoved(start, get) {
  let f = normFolder(start) || VAULT_DEFAULT; const seen = new Set([f]); let moved = false;
  for (let i = 0; i < 5; i++) {
    let r; try { r = await get(f + 'moved.json'); } catch (e) { break; }
    if (!r || r.status !== 200) break;
    let to = ''; try { to = normFolder(JSON.parse(new TextDecoder().decode(r.body)).movedTo); } catch (e) { break; }
    if (!to || seen.has(to)) break;
    seen.add(to); f = to; moved = true;
  }
  return { folder: f, moved };
}
async function vaultFolder() {
  const nc = N.ncGet();
  const r = await followMoved(nc.folder || VAULT_DEFAULT, path => N.nc('GET', path, null));
  if (r.moved) { N.ncSet({ url: nc.url, user: nc.user, folder: r.folder }, null); toast('Der Vault ist umgezogen: SR_Comms nutzt jetzt ' + r.folder); }
  return r.folder;
}
async function ncMkdirs(folder) { let p = ''; for (const seg of folder.split('/').filter(Boolean)) { p += '/' + seg; await N.nc('MKCOL', p + '/', null); } }
async function openVault(v) {
  if (!v || !v.token) return;
  if (v.exp && v.exp < Date.now()) { toast('Der Link ist abgelaufen.'); return; }
  busy(true, 'Wird geladen…');
  try {
    let r = await N.ncPublic(v.host + '/public.php/dav/files/' + encodeURIComponent(v.token));
    if (r.status === 404 || r.status === 405 || r.status === 401) r = await N.ncPublic(v.host + '/public.php/webdav', v.token);
    if (r.status === 404) throw new Error('Der Link gilt nicht mehr.');
    if (!(r.status >= 200 && r.status < 300)) throw new Error(r.error || ('Server ' + r.status));
    const b = r.body; if (new TextDecoder().decode(b.subarray(0, 4)) !== 'SRC1') throw new Error('Kein SR_Comms-Paket');
    const key = await crypto.subtle.importKey('raw', unb64any(v.key), 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(4, 16) }, key, b.subarray(16)));
    busy(false);
    sheet(`<h2>${esc(v.name)}</h2><div class="note">${fmtSize(plain.length)} · entschlüsselt. Kein Passwort nötig, der Schlüssel kam verschlüsselt im Chat.</div>
      <button class="btn" data-a="open">Öffnen mit…</button><button class="btn line" data-a="save">Speichern</button><button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
      el.querySelector('[data-a=open]').onclick = () => { N.openWith(v.name, v.type || 'application/octet-stream', plain); close(); };
      el.querySelector('[data-a=save]').onclick = () => { N.saveFile(v.name, v.type || 'application/octet-stream', plain); close(); };
      el.querySelector('[data-a=x]').onclick = close;
    });
  } catch (e) { busy(false); toast('Vault-Paket: ' + (e.message || e)); }
}

/* ---------------- location (#18, #20) */
function parseGeo(u) { const m = /^geo:(-?[\d.]+),(-?[\d.]+)(?:[^;]*)?(?:;u=([\d.]+))?/.exec(u || ''); return m ? { lat: +m[1], lon: +m[2], acc: m[3] ? +m[3] : 0 } : null; }
function copyPosition(g) {
  const dec = g.lat.toFixed(5) + ', ' + g.lon.toFixed(5);
  sheet(`<h2>Position kopieren</h2><div class="note">Für jeden Kartendienst. Die Zwischenablage wird nach 60 s gelöscht.</div>
    <button class="choice primary" data-a="dec"><b class="mono">${esc(dec)}</b><small>Breite, Länge (Dezimalgrad)</small></button>
    <button class="choice" data-a="mgrs"><b class="mono" id="mgrsTxt">MGRS…</b><small>Militärisches Gitter</small></button>
    <button class="btn line" data-a="x">Schließen</button>`, async (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=dec]').onclick = () => { N.copySensitive(dec); toast('Position kopiert.'); close(); };
    let mgrs = null;
    try { await loadScript('map/mgrs.js'); mgrs = window.FKCoord ? window.FKCoord.toMgrs(g.lat, g.lon) : null; } catch (e) { }
    el.querySelector('#mgrsTxt').textContent = mgrs || 'nicht verfügbar';
    el.querySelector('[data-a=mgrs]').onclick = () => { if (!mgrs) return; N.copySensitive(mgrs); toast('MGRS kopiert.'); close(); };
  });
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
function locationSheet(room) {
  sheet(`<h2>Standort teilen</h2><div class="note">Ende-zu-Ende-verschlüsselt. Die Karte kommt offline vom Handy, kein fremder Kartendienst sieht deinen Ort.</div>
    <button class="choice" data-a="now"><b>Aktuellen Standort senden</b><small>Einmalig</small></button>
    <div class="sec" style="padding:8px 4px 0">Live teilen für</div>
    <div class="grid4"><button class="btn line" data-m="15">15 Min</button><button class="btn line" data-m="60">1 Std</button><button class="btn line" data-m="480">8 Std</button><button class="btn line" data-m="-1">Dauerhaft</button></div>
    <div class="note">Live gilt nur in diesem Chat. „Dauerhaft“ läuft, bis du „Stopp“ tippst, auch nach einem Neustart von SR_Comms. Über den Server jede Minute, über Funk höchstens alle ${prefs.posIv || 5} Min und nur nach mehr als 50 m Bewegung. Nur solange SR_Comms läuft.</div>
    <button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=now]').onclick = () => { close(); shareLocation(room, 0); };
    el.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { close(); shareLocation(room, +b.dataset.m < 0 ? -1 : +b.dataset.m * 60e3); });
  });
}
async function getPos() {
  const p = await N.askLocation(); if (!p.ok) throw new Error('Ohne Standort-Erlaubnis geht das nicht.');
  return new Promise((res, rej) => navigator.geolocation.getCurrentPosition(x => res({ lat: x.coords.latitude, lon: x.coords.longitude, acc: x.coords.accuracy, alt: x.coords.altitude || 0 }), e => rej(new Error(e.message || 'kein GPS')), { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }));
}
const geoUri = g => `geo:${g.lat.toFixed(6)},${g.lon.toFixed(6)};u=${Math.round(g.acc || 0)}`;
const locContent = (g, until) => { const c = { msgtype: 'm.location', body: (until ? 'Live-Standort' : 'Standort') + ' ' + g.lat.toFixed(5) + ', ' + g.lon.toFixed(5), geo_uri: geoUri(g), 'org.matrix.msc3488.location': { uri: geoUri(g) }, 'org.matrix.msc3488.ts': Date.now() }; if (until) c[KEY_LIVE] = until; return c; };
/** Live shares, one per chat: roomId → {eventId (Matrix event, null while only on the radio), until, t, g}. Kept in the
    encrypted 'mesh' state, so "permanent" survives a restart. */
const lives = new Map();
function saveLives() { const M = radio.M; if (!M) return; M.lives = {}; for (const [k, v] of lives) M.lives[k] = { eventId: v.eventId, until: v.until, iv: v.iv, by: v.by }; radio.save(); }
/** ms: 0 once, > 0 live for ms, -1 live until switched off; iv: update interval over the server (default 1 min, SR Recon
    may ask for 30 s / 2 min / 10 min); by: 'recon' when SR Recon switched it on (0.5.0). → true when it runs */
async function shareLocation(room, ms, iv, by) {
  if (prefs.silence) { toast('Funkstille ist an: kein Standort wird gesendet.'); return; }
  busy(true, 'Standort wird bestimmt…');
  try {
    const g = await getPos(); busy(false);
    const until = ms < 0 ? PERM : ms ? Date.now() + ms : 0;
    if (until && lives.has(room.roomId)) await stopLiveRoom(room.roomId);
    let eventId = null;
    if (radio.pick(room, 'auto') === 'mesh') {
      if (!radio.sendPos(room, g)) { toast('Über Funk nicht möglich.'); return false; }
      toast(until ? 'Live-Standort läuft über Funk.' : 'Standort über Funk gesendet.');
    } else {
      const r = await sendContent(room, locContent(g, until), until >= PERM ? 0 : TIMERS[msgTimer][1]);
      if (!r) return false;
      eventId = r.event_id;
      if (until && radio.meshOk(room) && prefs.meshPrim === 'mesh') radio.livePos(room, g);
    }
    if (until) startLive(room.roomId, eventId, until, g, iv, by);
    return true;
  } catch (e) { busy(false); toast(e.message || String(e)); return false; }
}
function startLive(roomId, eventId, until, g, iv, by) {
  const L = { eventId, until, t: 0, g: g || null, iv: iv || 60e3, by: by || '' }; lives.set(roomId, L); saveLives(); scheduleRender();
  const tick = async () => {
    if (lives.get(roomId) !== L) return;
    if (Date.now() > L.until) { lives.delete(roomId); saveLives(); scheduleRender(); return; }
    const room = client && client.getRoom(roomId);
    if (!prefs.silence && room) {
      try {
        const g2 = await getPos(); L.g = g2;
        if (radio.lteUp()) {
          if (L.eventId) await editLocation(room, L.eventId, g2, L.until);
          else { const r = await sendContent(room, locContent(g2, L.until), 0); if (r) { L.eventId = r.event_id; saveLives(); } }
        }
        if (radio.meshOk(room) && (prefs.meshPrim === 'mesh' || !radio.lteUp())) radio.livePos(room, g2);
      } catch (e) { }
    }
    if (lives.get(roomId) === L) L.t = setTimeout(tick, L.iv);
  };
  L.t = setTimeout(tick, L.iv);
}
function resumeLives() {
  const M = radio.M; if (!M || !M.lives) return;
  const stops = link.takeStops();                       // SR Recon stopped them while SR_Comms was not running (#44)
  if (stops.length) { for (const r of stops) delete M.lives[r]; radio.save(); }
  for (const [roomId, l] of Object.entries(M.lives)) if (l.until > Date.now() && !lives.has(roomId) && client.getRoom(roomId)) startLive(roomId, l.eventId, l.until, null, l.iv, l.by);
}
async function editLocation(room, eventId, g, until) {
  const nc = { msgtype: 'm.location', body: 'Live-Standort ' + g.lat.toFixed(5) + ', ' + g.lon.toFixed(5), geo_uri: geoUri(g), [KEY_LIVE]: until, 'org.matrix.msc3488.location': { uri: geoUri(g) } };
  await client.sendEvent(room.roomId, 'm.room.message', { msgtype: 'm.location', body: '* ' + nc.body, geo_uri: nc.geo_uri, 'm.new_content': nc, 'm.relates_to': { rel_type: 'm.replace', event_id: eventId } });
}
async function stopLiveRoom(roomId) {
  const L = lives.get(roomId); if (!L) return;
  clearTimeout(L.t); lives.delete(roomId); saveLives(); scheduleRender();
  const room = client.getRoom(roomId);
  if (L.eventId && room) {
    const ev = room.findEventById(L.eventId); const g = L.g || (ev && parseGeo(latestContent(room, ev).geo_uri)) || { lat: 0, lon: 0 };
    try { await editLocation(room, L.eventId, g, Date.now() - 1); } catch (e) { toast(errText(e)); }
  }
  toast('Standort teilen beendet.');
}
async function stopLive(room, ev) {
  const c = latestContent(room, ev); const g = parseGeo(c.geo_uri) || { lat: 0, lon: 0 };
  try { await editLocation(room, ev.getId(), g, Date.now() - 1); } catch (e) { toast(errText(e)); }
}

/* ---------------- map (Field Kit format, offline) */
/** Regions to draw: SR Recon's shared maps and own ones, without own copies of maps Recon has too (0.5.0). */
function mapRegions() { return N.mapList().filter(m => !m.dupe); }
/** An offline map in el, or null (no map on the phone: a note is shown instead). */
async function openMap(el, center) {
  const maps = mapRegions();
  if (!maps.length) { el.innerHTML = `<div class="empty">Keine Offline-Karte auf diesem Handy (Einstellungen › Karten).</div>`; return null; }
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'map/lib/maplibre-gl.css'; document.head.appendChild(css);
  for (const sc of ['map/lib/maplibre-gl.js', 'map/lib/pmtiles.js', 'map/lib/protomaps-basemaps.js', 'map/lib/maplibre-contour.js', 'map/fkmap.js']) await loadScript(sc);
  const reader = file => (o, l) => { const b = N.mapRead(file, o, l); if (b == null) return Promise.reject(new Error('read')); return Promise.resolve(B64.dec(b).buffer); };
  await FKMap.setRegions(maps.map(m => ({ key: m.id, name: m.name, base: m.base ? reader(m.base) : null, dem: m.terrain ? reader(m.terrain) : null })));
  let c = center; if (!c) { try { c = await getPos(); } catch (e) { } }
  return FKMap.create(el, { dark: true, center: c ? [c.lon, c.lat] : undefined, zoom: c ? 14 : undefined });
}
SCREENS.map = (t) => `<div class="screen"><div class="bar"><button class="ib flat" id="mBack" aria-label="Zurück">${icon('back')}</button><h1>${esc(t.label || 'Standort')}</h1></div>
  <div id="mapInfo" class="banner coords">${t.lat.toFixed(5)}, ${t.lon.toFixed(5)}</div><div id="map"></div>
  <div class="composer" style="justify-content:space-between"><button class="btn line" id="mCopy">Position kopieren</button><button class="btn line" id="mGeo">In Karten-App</button></div></div>`;
MOUNT.map = async (t) => {
  $('mBack').onclick = () => SRC.back();
  $('mCopy').onclick = () => copyPosition(t);
  $('mGeo').onclick = () => N.openGeo(t.lat, t.lon, t.label);
  const maps = mapRegions();
  const info = $('mapInfo');
  let me = null; try { const p = await getPos(); me = p; } catch (e) { }
  if (me) { await loadScript('map/fkmap.js').catch(() => { }); const G = window.FKMap && FKMap.geo; if (G) info.textContent = `${t.lat.toFixed(5)}, ${t.lon.toFixed(5)} · ${G.fmtDist(G.dist(me, t))} Richtung ${dirName(G.bearing(me, t))} (${Math.round(G.bearing(me, t))}°)`; }
  if (!maps.length) { $('map').innerHTML = `<div class="empty">Keine Offline-Karte auf diesem Handy.<br>Einstellungen › Karten: aus Nextcloud laden.<br><br>Oder „Position kopieren“ / „In Karten-App“.</div>`; return; }
  try {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'map/lib/maplibre-gl.css'; document.head.appendChild(css);
    for (const s of ['map/lib/maplibre-gl.js', 'map/lib/pmtiles.js', 'map/lib/protomaps-basemaps.js', 'map/lib/maplibre-contour.js', 'map/fkmap.js']) await loadScript(s);
    const reader = file => (o, l) => { const b = N.mapRead(file, o, l); if (b == null) return Promise.reject(new Error('read')); return Promise.resolve(B64.dec(b).buffer); };
    await FKMap.setRegions(maps.map(m => ({ key: m.id, name: m.name, base: m.base ? reader(m.base) : null, dem: m.terrain ? reader(m.terrain) : null })));
    const map = FKMap.create($('map'), { dark: true, center: [t.lon, t.lat], zoom: 14 });
    FKMap.setPoints(map, [{ lat: t.lat, lon: t.lon, name: t.label || '' }]);
    if (me) FKMap.setMe(map, me);
  } catch (e) { $('map').innerHTML = `<div class="empty">Karte nicht ladbar: ${esc(e.message || e)}</div>`; }
};
/* team map (#36): live locations from the server + positions over the radio + SOS, on the offline map */
SCREENS.tmap = (t) => `<div class="screen"><div class="bar"><button class="ib flat" id="mBack" aria-label="Zurück">${icon('back')}</button><h1>Team-Karte</h1></div>
  <div id="mapInfo" class="banner">Positionen der letzten 24 Std</div><div id="map"></div><div id="tList" class="tlist"></div></div>`;
let tmapState = null;
MOUNT.tmap = async (t) => {
  $('mBack').onclick = () => SRC.back();
  tmapState = { t, map: null, me: null };
  drawTeamPoints(t);
  try { tmapState.me = await getPos(); } catch (e) { }
  drawTeamPoints(t);
  const maps = mapRegions(); if (!$('map') || tmapState.t !== t) return;
  if (!maps.length) { $('map').innerHTML = `<div class="empty">Keine Offline-Karte auf diesem Handy (Einstellungen › Karten). Die Liste unten zeigt Entfernung und Richtung.</div>`; return; }
  try {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'map/lib/maplibre-gl.css'; document.head.appendChild(css);
    for (const sc of ['map/lib/maplibre-gl.js', 'map/lib/pmtiles.js', 'map/lib/protomaps-basemaps.js', 'map/lib/maplibre-contour.js', 'map/fkmap.js']) await loadScript(sc);
    const reader = file => (o, l) => { const b = N.mapRead(file, o, l); if (b == null) return Promise.reject(new Error('read')); return Promise.resolve(B64.dec(b).buffer); };
    await FKMap.setRegions(maps.map(m => ({ key: m.id, name: m.name, base: m.base ? reader(m.base) : null, dem: m.terrain ? reader(m.terrain) : null })));
    const pts = radio.teamPoints(t.roomId), c0 = pts[0] || tmapState.me || { lat: 47.26, lon: 11.39 };
    if (!$('map') || tmapState.t !== t) return;
    tmapState.map = FKMap.create($('map'), { dark: true, center: [c0.lon, c0.lat], zoom: 13 });
    drawTeamPoints(t);
  } catch (e) { if ($('map')) $('map').innerHTML = `<div class="empty">Karte nicht ladbar: ${esc(e.message || e)}</div>`; }
};
function drawTeamPoints(t) {
  if (!tmapState || tmapState.t.roomId !== t.roomId) return;
  const pts = radio.teamPoints(t.roomId), me = tmapState.me, G = window.FKMap && FKMap.geo;
  if (tmapState.map) { try { FKMap.setPoints(tmapState.map, pts.map(p => ({ lat: p.lat, lon: p.lon, name: (p.sos ? 'SOS ' : '') + p.name }))); if (me) FKMap.setMe(tmapState.map, me); } catch (e) { } }
  const el = $('tList'); if (!el) return;
  el.innerHTML = pts.length ? pts.map(p => `<div class="chk ${p.sos ? 'sosrow' : ''}"><span class="grow"><b>${esc(p.name)}</b><br><small class="coords">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</small></span><small class="t-muted">${esc(p.via)} · ${fmtTime(p.ts)}${p.batt != null ? ' · Akku ' + p.batt + ' %' : ''}${me && G ? '<br>' + G.fmtDist(G.dist(me, p)) + ' ' + dirName(G.bearing(me, p)) : ''}</small></div>`).join('') : '<div class="note pad">Noch keine Positionen. Live teilen: im Chat › Anhängen › Standort.</div>';
}
const dirName = b => ['Nord', 'Nordost', 'Ost', 'Südost', 'Süd', 'Südwest', 'West', 'Nordwest'][Math.round(b / 45) % 8];

/* ---------------- room info: contact trust or group */
SCREENS.info = (t) => {
  const room = client.getRoom(t.roomId); if (!room) return SCREENS.list();
  const dm = isDM(room);
  if (dm) {
    const p = dmPartner(room), lv = level(p);
    return `<div class="screen"><div class="bar"><button class="ib flat" id="iBack" aria-label="Zurück">${icon('back')}</button><h1>Kontakt und Vertrauen</h1></div><div class="scroll"><div class="pad stack">
      <div style="display:flex;align-items:center;gap:14px"><div class="av lg2 lv-${lv}">${esc(initials(roomName(room)))}</div><div><div class="ttl" style="font-size:19px">${esc(roomName(room))}</div><div class="mono t-muted" style="font-size:12px">${esc(p)}</div><div class="t-${lv}" style="font-weight:600">${LV_NAME[lv]}</div></div></div>
      <div class="note">${LV_TEXT[lv]}</div>
      <button class="choice primary" id="iQr"><b>Persönlich per QR bestätigen</b><small>Unter 4 Augen · ergibt Grün</small></button>
      <button class="choice edge-orange" id="iSas"><b>Per Anruf bestätigen</b><small>Live-Anruf, Symbole vergleichen · ergibt Orange</small></button>
      <button class="btn red" id="iGrey" ${lv === 'grey' ? 'disabled' : ''}>Auf Grau zurückstufen</button>
      <div class="note">Zurückstufen geht nur von Hand. Danach bekommt dieses Gerät keine neuen Nachrichten von dir, bis ihr euch neu bestätigt.</div>
      ${radio.infoHtml(room)}
      <button class="btn line" id="iLeave">Chat löschen</button></div></div></div>`;
  }
  const g = greenOnly(room), mine = room.currentState.maySendStateEvent(EV_GREEN_ONLY, client.getUserId());
  const ms = members(room);
  return `<div class="screen"><div class="bar"><button class="ib flat" id="iBack" aria-label="Zurück">${icon('back')}</button><h1>${esc(room.name || 'Gruppe')}</h1></div><div class="scroll"><div class="pad stack">
    <button class="set" id="iGreen" style="border-radius:12px" ${mine ? '' : 'disabled'}><div class="grow"><div class="l">Nur Grün</div><div class="h">Nur persönlich bestätigte Personen können mitlesen</div></div><div class="sw g ${g ? 'on' : ''}"></div></button>
    <div class="sec" style="padding:6px 0 0">Mitglieder (${ms.length})</div>
    ${ms.map(m => { const lv = level(m.userId), me = m.userId === client.getUserId(); const blocked = g && lv !== 'green' && !me; return `<div class="chk"><span class="av sm lv-${lv}">${esc(initials(m.name))}</span><span class="grow">${esc(m.name)}${me ? ' (du)' : ''}<br><small class="t-muted mono">${esc(m.userId)}</small></span><small class="t-${blocked ? 'red' : lv}">${m.membership === 'invite' ? 'eingeladen' : blocked ? 'kein Zugang' : lv === 'green' ? 'Grün' : lv === 'orange' ? 'Orange' : 'Grau'}</small></div>`; }).join('')}
    <button class="btn line" id="iInvite">Person einladen</button>
    <div class="note">Der Gruppenschlüssel wird täglich, alle 100 Nachrichten und bei jedem Austritt neu erzeugt.</div>
    ${radio.infoHtml(room)}
    <button class="btn red" id="iLeave">Gruppe verlassen</button></div></div></div>`;
};
MOUNT.info = (t) => {
  const room = client.getRoom(t.roomId); if (!room) return;
  $('iBack').onclick = () => SRC.back();
  radio.infoMount(room);
  $('iLeave').onclick = async () => { if (await confirmSheet(isDM(room) ? 'Chat löschen?' : 'Gruppe verlassen?', 'Du verlässt den Raum. Nachrichten darin sind dann weg.', 'Verlassen', true)) { try { await client.leave(room.roomId); await client.forget(room.roomId).catch(() => { }); } catch (e) { toast(errText(e)); } home(); } };
  if (isDM(room)) {
    const p = dmPartner(room);
    $('iQr').onclick = async () => { try { const req = await client.getCrypto().requestVerificationDM(p, room.roomId); trackVerification(req, 'qr'); } catch (e) { toast(errText(e)); } };
    $('iSas').onclick = async () => { try { const req = await client.getCrypto().requestVerificationDM(p, room.roomId); trackVerification(req, 'sas'); } catch (e) { toast(errText(e)); } };
    $('iGrey').onclick = async () => { if (await confirmSheet('Auf Grau zurückstufen?', 'Du schickst dieser Person nichts mehr, bis ihr euch neu bestätigt.', 'Zurückstufen', true)) { setLevel(p, 'grey'); toast('Auf Grau zurückgestuft.'); render(); } };
  } else {
    $('iGreen').onclick = async () => {
      const g = !greenOnly(room);
      if (g && others(room).some(m => level(m.userId) !== 'green')) { if (!await confirmSheet('„Nur Grün“ einschalten?', 'Mitglieder ohne Grün können dann nicht mehr mitlesen, und Senden ist gesperrt, bis sie Grün sind oder entfernt wurden.', 'Einschalten')) return; }
      try { await client.sendStateEvent(room.roomId, EV_GREEN_ONLY, { enabled: g }, ''); } catch (e) { toast(errText(e)); }
    };
    $('iInvite').onclick = () => {
      const inRoom = new Set(members(room).map(m => m.userId));
      const cs = contacts().filter(c => !inRoom.has(c.id) && c.lv !== 'grey' && (!greenOnly(room) || c.lv === 'green'));
      sheet(`<h2>Person einladen</h2>${cs.length ? cs.map(c => `<button class="choice" data-u="${esc(c.id)}"><b>${esc(c.name)}</b><small class="t-${c.lv}">${c.lv === 'green' ? 'Grün' : 'Orange'}</small></button>`).join('') : '<div class="note">Keine passenden bestätigten Kontakte.</div>'}<button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
        el.querySelector('[data-a=x]').onclick = close;
        el.querySelectorAll('[data-u]').forEach(b => b.onclick = async () => { close(); try { await client.invite(room.roomId, b.dataset.u); toast('Eingeladen.'); } catch (e) { toast(errText(e)); } });
      });
    };
  }
};

/* ---------------- settings */
SCREENS.settings = () => {
  const nc = N.ncGet(); const push = N.pushState(); const maps = N.mapList(); const li = N.lockInfo();
  const sw = (id, on, l, h) => `<button class="set" id="${id}"><div class="grow"><div class="l">${l}</div><div class="h">${h}</div></div><div class="sw ${on ? 'on' : ''}"></div></button>`;
  const fixed = (l, h) => `<div class="set">${icon('lock', 'lock-ic')}<div class="grow"><div class="l">${l}</div><div class="h">${h}</div></div></div>`;
  return `<div class="screen"><div class="bar"><button class="ib flat" id="sBack" aria-label="Zurück">${icon('back')}</button><h1>Einstellungen</h1></div><div class="scroll" style="padding-bottom:24px">
  <div class="sec">Immer aktiv</div>
  ${fixed('Ende-zu-Ende-Verschlüsselung', 'Matrix (Olm/Megolm), nicht abschaltbar')}
  ${fixed('Schlüssel nur an bestätigte Geräte', 'Graue Geräte bekommen nichts')}
  ${fixed('Gruppenschlüssel-Wechsel', 'Täglich, alle 100 Nachrichten, bei jedem Austritt')}
  ${fixed('Eigener Code', 'Beim Öffnen und nach 30 s im Hintergrund; nach 3 falschen Codes nur mit dem Wiederherstellungsschlüssel')}
  ${fixed('Lokale Daten verschlüsselt', 'Mit deinem Code und dem Android Keystore, kein Android-Backup, Verlauf nur im Speicher')}
  ${fixed('Bildschirmschutz', 'Keine Screenshots, Inhalt in der App-Übersicht verborgen')}
  ${fixed('Funk Ende-zu-Ende-verschlüsselt', 'Eigene Verschlüsselung über dem Meshtastic-Kanal, SOS und Direktnachrichten unterschrieben')}
  ${fixed('Push ohne Inhalt', 'Über ntfy auf dem Pi, nur „Neue Nachricht“, kein Google')}
  <div class="sec">Einstellbar</div>
  ${sw('pKey', prefs.keyboard, 'Inkognito-Tastatur', 'Tastatur lernt keine Wörter')}
  ${sw('pRec', prefs.receipts, 'Lesebestätigungen', 'Andere sehen, wann du gelesen hast')}
  ${isAdmin ? `<button class="set" id="pRet"><div class="grow"><div class="l">Server löscht Nachrichten nach</div><div class="h">Admin: gilt für Räume, die du verwaltest</div></div><div class="v">${RETENTION[prefs.retention][0]}</div></button>` : ''}
  <div class="sec">Kanäle</div>
  <button class="set" id="pCh"><div class="grow"><div class="l">Server und Funk (Meshtastic)</div><div class="h">${esc(radio.stateText()[1])}${prefs.silence ? ' · Funkstille an' : ''}</div></div><div class="v">öffnen</div></button>
  <div class="sec">Sperre und Notfall</div>
  <button class="set" id="pPc"><div class="grow"><div class="l">Code ändern</div><div class="h">Neuer Code für SR_Comms auf diesem Handy</div></div><div class="v">ändern</div></button>
  ${li.bioAvail || li.bioOn ? sw('pBio', li.bioOn, 'Mit Fingerabdruck entsperren', li.bioOn ? 'Aus: nur der Code öffnet SR_Comms, niemand kann mit deinem Finger entsperren' : 'Aus: nur der Code öffnet SR_Comms') : `<div class="set"><div class="grow"><div class="l">Mit Fingerabdruck entsperren</div><div class="h">Nicht verfügbar (Android 9+ mit Fingerabdruck und Displaysperre nötig). Nur der Code öffnet SR_Comms.</div></div></div>`}
  ${sw('pWipe', li.wipe, 'Notlöschung mit „00“', li.wipe ? '„00“ vor deinem Code löscht SR_Comms auf diesem Handy und meldet es am Server ab' : 'Aus')}
  <button class="set" id="pRk"><div class="grow"><div class="l">Neuer Wiederherstellungsschlüssel</div><div class="h">Wenn der alte verloren ist oder jemand ihn gesehen hat</div></div><div class="v">erstellen</div></button>
  <div class="sec">Benachrichtigungen</div>
  <button class="set" id="pPush"><div class="grow"><div class="l">Push über ntfy</div><div class="h">${push.endpoint ? 'Aktiv' + (push.distributor ? ' · ' + esc(push.distributor) : '') : push.distributor ? 'Wird eingerichtet…' : 'ntfy-App fehlt: installieren und dort den Server ' + esc(ntfyUrl()) + ' eintragen'}</div></div><div class="v">${push.endpoint ? 'an' : 'aus'}</div></button>
  <div class="sec">Vault (Nextcloud)</div>
  <button class="set" id="pNc"><div class="grow"><div class="l">${nc.set ? esc(nc.url) : 'Nicht eingerichtet'}</div><div class="h">${nc.set ? esc(nc.user) + ' · Vault-Ordner ' + esc(nc.folder || VAULT_DEFAULT) : 'Für Vault-Pakete: eigene Nextcloud mit App-Passwort'}</div></div><div class="v">${nc.set ? 'ändern' : 'einrichten'}</div></button>
  <div class="sec">Karten</div>
  <button class="set" id="pMaps"><div class="grow"><div class="l">${maps.filter(m => !m.dupe).length ? maps.filter(m => !m.dupe).length + ' Karte(n)' : 'Keine Offline-Karte'}</div><div class="h">${N.mapSource() === 'ok' ? 'Aus SR Recon: eine Kopie für alle Apps' : 'Field-Kit-Format (StoicRanger_Maps auf Nextcloud)'}</div></div><div class="v">verwalten</div></button>
  ${link.settingsHtml(sw)}
  <div class="sec">Server und Konto</div>
  <div class="kv"><div><span>Server</span><span>${esc(session.server)}</span></div><div><span>Konto</span><span class="mono">${esc(session.userId)}${isAdmin ? ' · Admin' : ''}</span></div><div><span>Gerät</span><span class="mono">${esc(session.deviceId)}</span></div><div><span>Telefonnummer</span><span>nicht nötig</span></div><div><span>Version</span><span>${VERSION}</span></div></div>
  <div class="pad stack"><button class="btn line" id="pMy">Meinen Code zeigen</button><button class="btn red" id="pOut">Abmelden und Daten löschen</button></div>
  </div></div>`;
};
MOUNT.settings = () => {
  $('sBack').onclick = () => SRC.back();
  $('pPc').onclick = () => changePasscodeSheet();
  $('pCh').onclick = () => go('channels');
  if ($('pBio')) $('pBio').onclick = async () => {
    prefs.bioAsked = true; savePrefs();                                   // an explicit choice: never asked again (#43)
    if (N.lockInfo().bioOn) { N.bioOff(); toast('Fingerabdruck aus: nur der Code öffnet SR_Comms.'); render(); return; }
    const r = await N.bioOn(); if (r.ok) toast('Fingerabdruck an.'); else if (r.msg !== 'cancelled') toast(r.msg); render();
  };
  $('pWipe').onclick = async () => {
    if (N.lockInfo().wipe) { N.lockWipeArm(false); toast('Notlöschung aus.'); render(); return; }
    if (await confirmSheet('Notlöschung einschalten?', 'Wer „00“ vor deinen Code tippt (Code 246810 → 00246810), löscht SR_Comms auf diesem Handy, statt es zu öffnen: Sitzung, Schlüssel, verschlüsselte Daten, Nextcloud-Zugang, Einstellungen, temporäre Dateien. Das Gerät wird am Server abgemeldet. Danach geht es nur mit Konto-Passwort und Wiederherstellungsschlüssel weiter. Das lässt sich nicht rückgängig machen. Nur mit dem richtigen Code nach „00“ wird gelöscht.', 'Einschalten', true)) { N.lockWipeArm(true); toast('Notlöschung an.'); render(); }
  };
  $('pRk').onclick = async () => {
    if (!(await confirmSheet('Neuer Wiederherstellungsschlüssel?', 'Der alte Schlüssel gilt danach nicht mehr, auf keinem Handy. Schreib den neuen gleich auf Papier ab.', 'Erstellen'))) return;
    try {
      await newRecovery();
      const r = await N.lockSetRecovery(B64.enc(ssss.key));
      if (!r.ok) throw new Error(r.msg);
      S.set('ssss', { id: ssss.id, key: B64.enc(ssss.key) });
      toast('Neuer Wiederherstellungsschlüssel gilt.');
    } catch (e) { busy(false); toast('Nicht erstellt: ' + errMsg(e)); }
    home(); go('settings');
  };
  $('pKey').onclick = () => { prefs.keyboard = !prefs.keyboard; savePrefs(); N.setIncognitoKeyboard(prefs.keyboard); render(); };
  $('pRec').onclick = () => { prefs.receipts = !prefs.receipts; savePrefs(); render(); };
  if ($('pRet')) $('pRet').onclick = async () => {
    prefs.retention = (prefs.retention + 1) % RETENTION.length; savePrefs(); render();
    const ms = RETENTION[prefs.retention][1];
    for (const r of rooms()) if (r.getMyMembership() === 'join' && r.currentState.maySendStateEvent('m.room.retention', client.getUserId())) client.sendStateEvent(r.roomId, 'm.room.retention', ms ? { max_lifetime: ms } : {}, '').catch(() => { });
    toast('Gilt für deine Räume. Server-Standard: ./set-retention.sh am Pi.');
  };
  $('pPush').onclick = () => { N.pushRegister(); toast('Push wird über die ntfy-App eingerichtet…'); setTimeout(render, 3000); };
  $('pNc').onclick = () => ncSheet();
  $('pMaps').onclick = () => mapsSheet();
  $('pLink').onclick = () => link.settingsToggle();
  if ($('pLinkLk')) $('pLinkLk').onclick = () => link.settingsWhileLocked();
  $('pMy').onclick = () => showMyCode();
  $('pOut').onclick = async () => { if (await confirmSheet('Abmelden?', 'Dieses Gerät wird abgemeldet, alle Schlüssel und Chats darauf werden gelöscht. Ohne anderes Gerät sind alte Nachrichten dann weg.', 'Abmelden', true)) { busy(true, 'Abmelden…'); try { await client.logout(true); } catch (e) { } busy(false); logoutLocal(); } };
};
function changePasscodeSheet() {
  sheet(`<h2>Code ändern</h2>
    <label class="f">Jetziger Code<input id="cpOld" type="password" inputmode="numeric" autocomplete="off"></label>
    <label class="f">Neuer Code<input id="cp1" type="password" inputmode="numeric" autocomplete="new-password"></label>
    <label class="f">Neuer Code wiederholen<input id="cp2" type="password" inputmode="numeric" autocomplete="new-password"></label>
    <div class="note">Mindestens 6 Zeichen, nicht mit 00 am Anfang. Falsche Eingaben beim jetzigen Code zählen zu den 3 Versuchen.</div>
    <div class="err" id="cpErr"></div>
    <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Ändern</button></div>`, (el, close) => {
    const err = t => { el.querySelector('#cpErr').textContent = t; };
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=ok]').onclick = async () => {
      const old = el.querySelector('#cpOld').value, a = el.querySelector('#cp1').value, b = el.querySelector('#cp2').value;
      const bad = pcRule(a); if (bad) return err(bad);
      if (a !== b) return err('Die beiden neuen Codes sind nicht gleich.');
      busy(true, 'Code wird geprüft…');
      const r = await N.lockTry(old, false);
      if (!r.ok) { busy(false); if (r.blocked) { close(); return; } return err('Der jetzige Code ist falsch. Noch ' + (r.max - r.fails) + ' Versuch(e).'); }
      const c = await N.lockChange(a); busy(false);
      if (!c.ok) return err(c.msg || 'Nicht geändert.');
      close(); toast('Neuer Code gilt.');
    };
  });
}
function ncSheet() {
  const nc = N.ncGet();
  sheet(`<h2>Nextcloud für Vault-Pakete</h2>
    <button class="choice edge-bronze" data-a="fk"><b>Von SR Field Kit übernehmen</b><small>Gleiche Nextcloud wie Field Kit (nur wenn Field Kit installiert ist)</small></button>
    <label class="f">Adresse<input id="nUrl" inputmode="url" autocapitalize="off" value="${esc(nc.url || '')}" placeholder="https://cloud.stoic-ranger.com"></label>
    <label class="f">Benutzer<input id="nUser" autocapitalize="off" value="${esc(nc.user || '')}"></label>
    <label class="f">App-Passwort (nicht das Hauptpasswort)<input id="nPw" type="password" placeholder="${nc.set ? 'unverändert lassen' : ''}"></label>
    <label class="f">Vault-Ordner auf Nextcloud<input id="nFolder" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(nc.folder || VAULT_DEFAULT)}"></label>
    <div class="note">Gleicher Ordner wie der Vault in SR Field Kit (dort: Vault › Ordner). SR_Comms legt seine Pakete im Unterordner comms/ ab. Zieht der Vault in Field Kit um, folgt SR_Comms automatisch.</div>
    <div class="err" id="nErr"></div>
    <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Speichern</button></div>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelector('[data-a=fk]').onclick = () => { const r = N.ncFromFieldKit(); if (r.ok) { toast('Von Field Kit übernommen.'); close(); render(); vaultFolder().then(() => render()).catch(() => { }); } else el.querySelector('#nErr').textContent = FK_REASONS[r.reason] || ('Nicht möglich (' + (r.reason || 'unbekannt') + '). Bitte unten von Hand eintragen.'); };
    el.querySelector('[data-a=ok]').onclick = () => {
      const url = el.querySelector('#nUrl').value.trim().replace(/\/+$/, ''), user = el.querySelector('#nUser').value.trim(), pw = el.querySelector('#nPw').value, folder = normFolder(el.querySelector('#nFolder').value) || VAULT_DEFAULT;
      if (!/^https:\/\//.test(url)) { el.querySelector('#nErr').textContent = 'Die Adresse muss mit https:// beginnen.'; return; }
      if (!user || (!pw && !nc.set)) { el.querySelector('#nErr').textContent = 'Benutzer und App-Passwort eingeben.'; return; }
      N.ncSet({ url, user, folder }, pw || null); close(); render(); toast('Nextcloud gespeichert.');
      vaultFolder().then(() => render()).catch(() => { });
    };
  });
}
function mapsSheet() {
  const maps = N.mapList(); const job = N.mapJob(); const src = N.mapSource();
  const own = maps.filter(m => m.source !== 'recon'), dupes = own.filter(m => m.dupe);
  if (src === 'ok' && !prefs.reconMaps) { prefs.reconMaps = true; savePrefs(); }
  const gone = src === 'missing' && prefs.reconMaps;                 // SR Recon was removed: its maps went with it
  if (gone && own.length) { prefs.reconMaps = false; savePrefs(); }
  const row = m => `<div class="chk"><span class="grow">${esc(m.name || m.id)}<br><small class="t-muted">${fmtSize(m.bytes || 0)}${m.source === 'recon' ? ' · von SR Recon' : m.dupe ? ' · eigene Kopie, SR Recon hat sie auch' : ' · eigene Kopie'}</small></span>${m.source === 'recon' ? '' : `<button class="btn red" data-del="${esc(m.id)}" style="min-height:36px">Löschen</button>`}</div>`;
  const note = src === 'ok' ? 'Karten kommen aus SR Recon: jede Karte liegt nur einmal auf dem Handy. Neue Karten lädst du in SR Recon.'
    : src === 'no-consent' ? 'SR Recon ist installiert, teilt seine Karten aber noch nicht. In SR Recon › Einstellungen › Verknüpfte Apps „Karten mit SR_Comms teilen“ einschalten, dann liegt jede Karte nur einmal auf dem Handy.'
      : gone && !own.length ? 'SR Recon ist nicht mehr installiert, seine Karten sind mit ihm gelöscht worden. Karten neu aus Nextcloud laden (oder SR Recon wieder installieren).'
      : 'Gleiches Format wie SR Field Kit (Map Manager am PC legt sie in Nextcloud /StoicRanger_Maps/ ab).' + (src === 'missing' ? ' Mit SR Recon liegt jede Karte nur einmal auf dem Handy, für alle Apps.' : '');
  sheet(`<h2>Offline-Karten</h2><div class="note">${esc(note)}</div>
    ${maps.map(row).join('') || '<div class="note">Noch keine Karte.</div>'}
    ${job && ['run', 'checking'].includes(job.state) ? `<div class="note">Download läuft: ${esc((job.meta && job.meta.name) || '')} ${job.total ? Math.round(100 * job.done / job.total) + ' %' : ''} ${esc(job.wait || '')}</div>` : job && job.state === 'error' ? `<div class="err">${esc(job.msg || 'Download fehlgeschlagen')}</div>` : ''}
    ${dupes.length ? `<button class="btn line" data-a="dedupe">Eigene Kopien löschen, die SR Recon hat (${dupes.length})</button>` : ''}
    ${src === 'ok' ? '<button class="btn" data-a="recon">Karten in SR Recon laden</button>' : '<button class="btn" data-a="nc">Karten aus Nextcloud laden</button>'}<button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
    el.querySelector('[data-a=x]').onclick = close;
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { N.mapDelete(b.dataset.del); close(); mapsSheet(); });
    if (el.querySelector('[data-a=recon]')) el.querySelector('[data-a=recon]').onclick = () => { close(); if (!N.openReconMaps()) toast('SR Recon lässt sich nicht öffnen.'); };
    if (el.querySelector('[data-a=dedupe]')) el.querySelector('[data-a=dedupe]').onclick = async () => {
      if (!(await confirmSheet('Eigene Kopien löschen?', 'Nur Karten, die SR Recon gleich hat: gleiche Größe und gleiche Prüfsumme (SHA-256), Byte für Byte geprüft. Alle anderen bleiben. Das Prüfen dauert bei großen Karten etwas.', 'Prüfen und löschen'))) return;
      busy(true, 'Karten werden verglichen…'); const r = await N.mapDedupe(); busy(false);
      toast(r.ok ? (r.removed.length ? r.removed.length + ' Datei(en) gelöscht' : 'Nichts gelöscht') + (r.kept && r.kept.length ? ', ' + r.kept.length + ' behalten (nicht gleich)' : '') : 'SR Recon nicht erreichbar, nichts gelöscht.');
      mapsSheet();
    };
    if (el.querySelector('[data-a=nc]')) el.querySelector('[data-a=nc]').onclick = async () => {
      if (!N.ncGet().set) { toast('Zuerst Nextcloud einrichten.'); return; }
      busy(true, 'Kartenliste wird geladen…');
      const r = await N.nc('GET', '/StoicRanger_Maps/maps.json', null); busy(false);
      if (r.status !== 200) { toast('Keine maps.json in /StoicRanger_Maps/ gefunden.'); return; }
      let cat; try { cat = JSON.parse(new TextDecoder().decode(r.body)); } catch (e) { toast('maps.json ist beschädigt.'); return; }
      if (!['FK-1', 'FK-2'].includes(cat.format)) { toast('Unbekanntes Kartenformat ' + cat.format + '. Bitte SR_Comms aktualisieren.'); return; }
      close();
      sheet(`<h2>Karte laden</h2>${(cat.maps || []).map((m, i) => `<button class="choice" data-i="${i}"><b>${esc(m.name)}</b><small>${fmtSize(((m.base && m.base.bytes) || 0) + ((m.terrain && m.terrain.bytes) || 0))}</small></button>`).join('')}<button class="btn line" data-a="x">Abbrechen</button>`, (el2, close2) => {
        el2.querySelector('[data-a=x]').onclick = close2;
        el2.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { const r2 = N.mapDownload(mapJobFor(cat.maps[+b.dataset.i], '/StoicRanger_Maps/', prefs.mapsWifi)); close2(); toast(r2.ok ? 'Download gestartet: läuft im Hintergrund weiter, Fortschritt in der Benachrichtigungsleiste.' : 'Nicht gestartet: ' + (r2.msg || '')); });
      });
    };
  });
}

/** One region of a Field Kit maps.json (FK-1, or FK-2 with files split into parts) as a download job for MapDl. */
function mapJobFor(c, folder, wifi) {
  const files = [['base', c.base], ['terrain', c.terrain]].filter(x => x[1] && x[1].file);
  return { id: 'dl-' + Date.now().toString(36), wifi: !!wifi, meta: { id: c.id, name: c.name, bbox: c.bbox, date: c.date },
    files: files.map(([key, f]) => ({ key, name: f.file, sha256: f.sha256 || '', bytes: f.bytes || 0,
      pieces: Array.isArray(f.parts) && f.parts.length ? f.parts.map(p => ({ path: folder + String(p.file), bytes: +p.bytes || 0, sha256: String(p.sha256 || '') })) : [{ path: folder + f.file, bytes: f.bytes || 0, sha256: '' }] })) };
}
SRC._test_mapJobFor = mapJobFor;

/* ---------------- push (UnifiedPush via ntfy) */
/** The Pi's push server: same name as the Matrix server, port 9444 (setup.sh: Matrix 9443, ntfy 9444). */
function ntfyUrl() { const u = session.server.replace(/\/+$/, ''); return /:9443$/.test(u) ? u.replace(/:9443$/, ':9444') : u.replace(/:\d+$/, '') + ':9444'; }
function setupPush() { N.pushRegister(); const st = N.pushState(); if (st.endpoint) SRC.pushEndpoint(st.endpoint); }
SRC.pushEndpoint = async function (endpoint) {
  if (!client || !endpoint) return;
  try {
    await client.setPusher({ kind: 'http', app_id: 'at.stoicranger.comms', pushkey: endpoint, app_display_name: 'SR_Comms', device_display_name: session.deviceId, lang: 'de',
      data: { url: 'http://ntfy/_matrix/push/v1/notify', format: 'event_id_only' }, append: false });
  } catch (e) { console.warn('pusher', e); }
};
SRC.pushRemoved = async function (endpoint) { if (!client || !endpoint) return; try { await client.setPusher({ kind: null, app_id: 'at.stoicranger.comms', pushkey: endpoint }); } catch (e) { } };

/* ---------------- own passcode lock (0.3.0, #29-#32): the page shows the lock screen, Java checks the passcode */
let unlockWait = null, bioAsked = false;
function lockNow() { if (!N.lockInfo().set) { toast('Noch kein Code festgelegt.'); return; } N.lockNow(); }
function renderLock(msg) {
  const li = N.lockInfo(), L = $('lock');
  const head = `<img src="img/emblem.svg" alt="Stoic Ranger"><div class="name">SR_Comms gesperrt</div>${radio.lockHint()}`;
  if (li.newpc && li.open) {
    L.innerHTML = head + `<div class="note">Wiederherstellungsschlüssel angenommen. Leg jetzt einen neuen Code fest (mindestens 6 Zeichen, nicht mit 00 am Anfang).</div>
      <input id="lkN1" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Neuer Code"><input id="lkN2" type="password" inputmode="numeric" autocomplete="new-password" placeholder="Neuer Code wiederholen">
      <div class="err" id="lkMsg">${esc(msg || '')}</div><button class="btn" id="lkNew">Code festlegen</button>`;
    $('lkNew').onclick = async () => {
      const a = $('lkN1').value, bad = pcRule(a);
      if (bad) return renderLock(bad); if (a !== $('lkN2').value) return renderLock('Die beiden Codes sind nicht gleich.');
      $('lkNew').disabled = true; const r = await N.lockChange(a);
      if (!r.ok) return renderLock(r.msg); SRC.unlocked();
    };
    return;
  }
  if (li.blocked || renderLock.rk) {
    L.innerHTML = head + `<div class="note">${li.blocked ? li.max + ' falsche Codes hintereinander. SR_Comms öffnet sich jetzt nur noch mit dem Wiederherstellungsschlüssel.' : 'Mit dem Wiederherstellungsschlüssel öffnen und danach einen neuen Code festlegen.'}</div>
      <textarea id="lkRk" rows="3" class="mono" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="Wiederherstellungsschlüssel"></textarea>
      <div class="err" id="lkMsg">${esc(msg || '')}</div><button class="btn" id="lkRkGo">Mit Schlüssel öffnen</button>
      ${li.blocked ? '' : '<button class="btn line" id="lkBack">Zurück zum Code</button>'}`;
    $('lkRkGo').onclick = async () => {
      let key; try { key = cryptoApi.decodeRecoveryKey($('lkRk').value.trim()); } catch (e) { return renderLock('Das ist kein gültiger Wiederherstellungsschlüssel.'); }
      $('lkRkGo').disabled = true; const r = await N.lockRecover(B64.enc(key));
      if (!r.ok) return renderLock(r.msg || 'Dieser Wiederherstellungsschlüssel passt nicht.');
      renderLock.rk = false; renderLock();
    };
    if ($('lkBack')) $('lkBack').onclick = () => { renderLock.rk = false; renderLock(); };
    return;
  }
  L.innerHTML = head + `<input id="lkIn" type="password" inputmode="numeric" autocomplete="off" placeholder="Code" aria-label="Code">
    <div class="err" id="lkMsg">${esc(msg || '')}</div>
    <button class="btn" id="lkGo">Entsperren</button>
    ${li.bioNow ? '<button class="btn line" id="lkBio">Fingerabdruck</button>' : ''}
    <button class="ib flat lklink" id="lkAbc">Buchstaben-Tastatur</button>
    <button class="ib flat lklink" id="lkForgot">Code vergessen? Wiederherstellungsschlüssel</button>`;
  const go = async () => {
    const v = $('lkIn').value; if (!v) return;
    $('lkGo').disabled = true; $('lkGo').textContent = 'Wird geprüft…';
    const r = await N.lockTry(v, true);
    if (r.wipe) return;                                  // the app starts again from scratch
    if (r.ok) return;                                    // SRC.unlocked() follows
    renderLock(r.blocked ? '' : 'Falscher Code. Noch ' + (r.max - r.fails) + ' Versuch' + (r.max - r.fails === 1 ? '' : 'e') + '.');
  };
  $('lkGo').onclick = go;
  $('lkIn').onkeydown = e => { if (e.key === 'Enter') go(); };
  $('lkAbc').onclick = () => { $('lkIn').inputMode = $('lkIn').inputMode === 'numeric' ? 'text' : 'numeric'; $('lkIn').blur(); $('lkIn').focus(); };
  $('lkForgot').onclick = () => { renderLock.rk = true; renderLock(); };
  if ($('lkBio')) $('lkBio').onclick = () => askBio();
}
async function askBio() { const r = await N.bioUnlock(); if (!r.ok && r.msg && !['cancelled', 'off', 'busy'].includes(r.msg)) renderLock(r.msg === 'changed' ? 'Am Handy wurde ein Fingerabdruck geändert: Fingerabdruck-Entsperren ist aus. Bitte den Code eingeben.' : r.msg === 'blocked' ? '' : r.msg); }
function showLock() {
  nav.closers.slice().forEach(c => { try { c(); } catch (e) { } });
  $('lock').classList.remove('hidden'); renderLock.rk = false; renderLock();
  if (!bioAsked && N.lockInfo().bioNow) { bioAsked = true; askBio(); }
}
SRC.locked = function () { bioAsked = false; showLock(); };
SRC.unlocked = function () {
  const li = N.lockInfo();
  if (li.newpc) { $('lock').classList.remove('hidden'); renderLock(); return; }
  $('lock').classList.add('hidden'); $('lock').innerHTML = '';
  if (unlockWait) { const f = unlockWait; unlockWait = null; f(); }
  if (client) { scheduleRender(); setTimeout(() => { link.take(); link.askIfPending(); askBioDefault(); }, 300); }
};
/** #43 (Manuel 2026-12-27: fingerprint is the default unlock unless switched off): a passcode set without fingerprint
    asks once "Fingerabdruck ab jetzt verwenden?"; an explicit "Aus" in the settings is never overridden. */
async function askBioDefault() {
  const li = N.lockInfo();
  if (!li.set || li.bioOn || !li.bioAvail || prefs.bioAsked || nav.closers.length) return;
  prefs.bioAsked = true; savePrefs();
  if (!(await confirmSheet('Fingerabdruck ab jetzt verwenden?', 'SR_Comms öffnet sich dann mit deinem Fingerabdruck; der Code bleibt der Ersatz (und ist nach einem Neustart des Handys einmal nötig). Abschaltbar in Einstellungen › Sperre und Notfall.', 'Verwenden'))) return;
  const r = await N.bioOn(); if (r.ok) toast('Fingerabdruck an.'); else if (r.msg !== 'cancelled') toast(r.msg);
}
SRC.resume = function () { if (client) { expiryLoop(); scheduleRender(); } };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleRender(); });

/* ---------------- radio (0.4.0) */
const radio = makeRadio({ NS, S, prefs: () => prefs, savePrefs, client: () => client, syncState: () => syncState, sleep, esc, icon, toast, sheet, confirmSheet, busy, go, top,
  render, scheduleRender, renderLock: () => renderLock(), level, displayName, isDM, dmPartner, members, rooms, dmWith, richRule, fmtTime, getPos, sendContent,
  qrSvg, scanQr, errText, latestContent, latestTs, parseGeo, KEY_LIVE });
SCREENS.channels = () => radio.channelsScreen();
MOUNT.channels = () => radio.channelsMount();
SCREENS.mchat = (t) => radio.mchatScreen(t) || SCREENS.list();
MOUNT.mchat = (t) => { if (radio.M && radio.M.teams[t.roomId]) radio.mchatMount(t); else MOUNT.list(); };

/* ---------------- report templates (0.5.0, #35) and the SR Recon link (0.5.0, #40) */
const reports = makeReports({ S, esc, toast, sheet, confirmSheet, icon, go, back: () => SRC.back(), render, prefs: () => prefs, savePrefs, client: () => client,
  richRule, radio, sendContent, timerMs: () => (TIMERS[msgTimer] || TIMERS[0])[1], displayName, roomName, fmtTime, getPos, loadScript, copyPosition,
  mapsAvailable: () => mapRegions().length > 0, openMap });
SCREENS.report = (t) => reports.screen(t) || SCREENS.list();
MOUNT.report = (t) => { if (client.getRoom(t.roomId)) reports.mount(t); else MOUNT.list(); };
SCREENS.pickpos = () => reports.pickScreen();
MOUNT.pickpos = (t) => reports.pickMount(t);
SCREENS.rview = (t) => reports.viewScreen(t) || SCREENS.list();
MOUNT.rview = (t) => { if (reports.viewScreen(t)) reports.viewMount(t); else MOUNT.list(); };
const link = makeLink({ esc, toast, sheet, confirmSheet, go, render, scheduleRender, client: () => client, ready: () => !!client && syncState !== 'STOPPED',
  rooms, isDM, greenOnly, members, others, level, roomName, richRule, sendRule, radio, lives, PERM, prefs: () => prefs,
  shareLocation, stopLiveRoom, sendContent, lastSync: () => lastSyncOk });
SRC.link = (method, arg, unlocked) => link.handle(method, arg, unlocked);
SRC.linkAsk = () => link.ask();
SRC.takeSighting = () => link.take();

/* ---------------- start */
SRC.version = VERSION;
SRC.toast = (m) => toast(m);
SRC.takeInvite = function () { const i = N.takeInvite(); if (i && i.server && i.code) SRC.invite(i.server, i.code); };
SRC._debug = () => ({ client, levels, prefs, session, rooms: rooms().map(r => r.roomId) });
SRC._test = { askBioDefault, followMoved, setLevel, sendRule, richRule, level, trackVerification, startContact, parseGeo, encryptAttachment, decryptAttachment, openRoom, sdk, radio, lives, stopLiveRoom, link, reports, shareLocation };
(async function boot() {
  const li = N.lockInfo();
  if (li.set && (li.locked || !li.open || li.newpc)) await new Promise(res => { unlockWait = res; SRC.locked(); });
  loadSecrets();
  if (!session) SRC.takeInvite();
  if (session) {
    render();
    try { await startClient(null); link.take(); link.askIfPending(); link.cacheGroups(); }
    catch (e) { console.error(e); app.innerHTML = `<div class="screen"><div class="pad stack"><div class="err">Start fehlgeschlagen: ${esc(errMsg(e))}</div><button class="btn" id="retry">Nochmal</button><button class="btn red" id="reset">Abmelden</button></div></div>`; $('retry').onclick = () => location.reload(); $('reset').onclick = () => logoutLocal(); }
  } else render();
  window.SRC_READY = true;
})();
