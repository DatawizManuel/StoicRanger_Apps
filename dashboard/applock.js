/* Stoic Ranger Dashboard — app lock, the Electron side (0.3.0, remark #11). Same design as SR_Comms 0.3.0 and
   SR Field Kit 0.10.0: optional, off by default (Settings › App lock).
    - Own passcode (at least 6 characters, not starting with 00) opens the dashboard: on every start, after the chosen
      time without use (1, 5, 15 or 30 minutes), when the PC's screen locks or the PC goes to sleep, and with Lock now.
    - Windows Hello (Windows) or the fingerprint reader (Linux, fprintd) for everyday unlocking, can be switched off.
    - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
      opens the dashboard, then a new passcode.
    - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes the dashboard's own settings
      (config.json with the file path and display choices), the lock and the page's browser data and cache. Never
      database.xlsx, never Nextcloud: the dashboard only ever reads that file.
   The lock guards the app; it does not encrypt anything (the dashboard keeps no data of its own, and database.xlsx
   stays plain Excel for the other apps and for Excel, rule 10). Whoever can use the PC account can still open
   database.xlsx in Excel; the lock only stops the dashboard from showing it.
   While locked the page gets no file, no settings except the theme, and can't open or choose the file.
   Locking reloads the page, so nothing read before stays in the window. */
'use strict';
const { app, ipcMain, safeStorage, powerMonitor, session } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const C = require('./lockcore');

const LINUX = process.platform === 'linux', WIN = process.platform === 'win32';
const AFTER = [1, 5, 15, 30];
const FILE = () => path.join(app.getPath('userData'), 'lock.json');
let st = null;            // lock.json, or null when the lock is off
let locked = false, newpc = false, recK = null, pendingRec = '', bioAvail = null, bioBusy = false, hooks = null;

/* ---------- lock.json ---------- */
function load() {
  try { const o = JSON.parse(fs.readFileSync(FILE(), 'utf8')); st = o && o.pc ? o : null; } catch (e) { st = null; }
  // 0.3.1 (#12): Windows Hello / fingerprint is the default unlock; only a switch-off by the user (bioOff) turns it off.
  // A 0.3.0 lock.json has no bioOff: it gets the new default (0.3.0 had it off only because that was its default).
  if (st && !('bioOff' in st)) { st.bioOff = false; delete st.bio; try { save(); } catch (e) { } }
}
function save() {
  if (!st) { try { fs.rmSync(FILE(), { force: true }); } catch (e) { } return; }
  fs.mkdirSync(path.dirname(FILE()), { recursive: true });
  const t = FILE() + '.tmp'; fs.writeFileSync(t, JSON.stringify(st, null, 1)); fs.renameSync(t, FILE());
}
/** Second layer: the system's key store for this user account (DPAPI on Windows, the keyring on Linux), when there is one. */
const keyStore = () => { try { return safeStorage.isEncryptionAvailable() && (!LINUX || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())); } catch (e) { return false; } };
const seal = s => keyStore() ? 'ss:' + safeStorage.encryptString(s).toString('base64') : 'pl:' + s;
const unseal = s => { try { return s.startsWith('ss:') ? safeStorage.decryptString(Buffer.from(s.slice(3), 'base64')) : s.startsWith('pl:') ? s.slice(3) : null; } catch (e) { return null; } };
const store = { fails: () => st.fails || 0, setFails: n => { st.fails = n; save(); }, wipeArmed: () => !!st.wipe, pcBlob: () => unseal(st.pc) };

/* ---------- Windows Hello / fingerprint ---------- */
const PS_HEAD = "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Runtime.WindowsRuntime;"
  + "$at=([System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0];"
  + "function W($op,[Type]$t){$x=$at.MakeGenericMethod($t).Invoke($null,@($op));$x.Wait(-1)|Out-Null;$x.Result};"
  + "$V=[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime];";
const run = (cmd, args, ms) => new Promise(res => execFile(cmd, args, { timeout: ms, windowsHide: true }, (e, out) => res({ code: e ? (e.code || 1) : 0, out: String(out || '') })));
const ps = (script, ms) => run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_HEAD + script], ms);
async function bioCheck() {
  if (WIN) { const r = await ps("W ($V::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])", 20000); return /Available/.test(r.out) && !/NotAvailable|NotConfigured|Disabled/.test(r.out); }
  if (LINUX) { const r = await run('fprintd-list', [os.userInfo().username], 10000); return r.code === 0 && /#\d+:/.test(r.out); }
  return false;
}
async function bioVerify() {
  if (WIN) { const r = await ps("W ($V::RequestVerificationAsync('Unlock Stoic Ranger Dashboard')) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])", 120000); return /Verified/.test(r.out) ? 'ok' : /Canceled/.test(r.out) ? 'cancelled' : 'Windows Hello did not confirm it is you.'; }
  if (LINUX) { const r = await run('fprintd-verify', [], 60000); return r.code === 0 && /verify-match/.test(r.out) ? 'ok' : /verify-no-match/.test(r.out) ? 'The fingerprint did not match.' : 'The fingerprint reader did not answer.'; }
  return 'off';
}
const bioName = () => WIN ? 'Windows Hello' : 'fingerprint';

/* ---------- state ---------- */
function info() {
  return { set: !!st, locked, newpc, blocked: !!st && (st.fails || 0) >= C.MAX_FAILS, fails: st ? st.fails || 0 : 0, max: C.MAX_FAILS,
    after: st ? st.after || 5 : 5, wipe: !!(st && st.wipe), bioOn: !!(st && !st.bioOff && bioAvail), bioOff: !!(st && st.bioOff), bioAvail: !!bioAvail, bioChecked: bioAvail !== null, bioName: bioName(),
    keyStore: keyStore(), platform: LINUX ? 'linux' : 'windows' };
}
function lockNow() {
  if (!st || locked) return false;
  locked = true; newpc = false; if (recK) { recK.fill(0); recK = null; }
  if (hooks) hooks.locked();
  return true;
}
function open() { locked = false; newpc = false; if (recK) { recK.fill(0); recK = null; } if (hooks) hooks.unlocked(); }
async function wipe() {
  st = null; locked = false; newpc = false; recK = null; save();
  try { await session.defaultSession.clearStorageData(); await session.defaultSession.clearCache(); } catch (e) { }
  if (hooks) hooks.wiped();
}
const res = (ok, msg, more) => Object.assign({ ok, msg: msg || '' }, more || {});
/** Confirmation of the passcode inside Settings (no wipe there); a 3rd wrong one locks the dashboard. */
async function confirm(pc) {
  if (!st) return res(false, 'The app lock is off.');
  const r = await C.attempt(store, pc, false);
  if (r.code === C.OK) return null;
  if (r.code === C.BLOCKED) { lockNow(); return res(false, 'blocked', { blocked: true }); }
  const left = C.MAX_FAILS - r.fails;
  return res(false, `Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left, then only the recovery key opens the dashboard.`, { fails: r.fails });
}

const CALLS = {
  info: () => info(),
  bioCheck: async () => { bioAvail = await bioCheck(); return info(); },
  newRecovery: () => { pendingRec = C.newRecoveryKey(); return pendingRec; },
  setup: async pc => {
    if (st) return res(false, 'The app lock is already on.');
    const bad = C.checkNewPasscode(pc); if (bad) return res(false, bad);
    const rk = C.recoveryBytes(pendingRec); if (!rk) return res(false, 'No recovery key was made. Start again.');
    const k = C.newKey();
    st = { v: 1, pc: seal(await C.wrapPasscode(k, pc)), rk: seal(C.wrapRecovery(k, rk)), fails: 0, wipe: false, after: 5, bioOff: false };   // Hello / fingerprint on by default where the PC has it (#12)
    k.fill(0); pendingRec = ''; save();
    return res(true);
  },
  try: async (pc, allowWipe) => {
    if (!st) return res(true);
    if (!locked && allowWipe) return res(true);
    const r = await C.attempt(store, pc, !!allowWipe && locked);
    if (r.code === C.OK) { if (locked) open(); return res(true); }
    if (r.code === C.WIPE) { await wipe(); return res(true, 'wiped'); }
    if (r.code === C.BLOCKED) return res(false, 'blocked', { blocked: true, fails: r.fails });
    return res(false, 'wrong', { fails: r.fails, max: C.MAX_FAILS });
  },
  recover: async typed => {
    if (!st) return res(false, 'The app lock is off.');
    const rk = C.recoveryBytes(typed); if (!rk) return res(false, 'A recovery key has 24 letters and digits.');
    const blob = unseal(st.rk); const k = blob && C.unwrapRecovery(blob, rk);
    if (!k) return res(false, 'This recovery key does not fit.');
    st.fails = 0; save(); newpc = true; if (recK) recK.fill(0); recK = k;   // kept until the new passcode is saved
    return res(true);
  },
  /** New passcode: after the recovery key (newpc), or with the current passcode in Settings. K stays the same. */
  change: async (oldPc, pc) => {
    if (!st) return res(false, 'The app lock is off.');
    const bad = C.checkNewPasscode(pc); if (bad) return res(false, bad);
    let k;
    if (newpc && recK) k = recK;
    else {
      if (locked) return res(false, 'Locked.');
      const e = await confirm(oldPc); if (e) return e;
      k = await C.unwrapPasscode(unseal(st.pc), oldPc);
    }
    if (!k) return res(false, 'Could not save the passcode.');
    st.pc = seal(await C.wrapPasscode(k, pc)); st.fails = 0; k.fill(0); recK = null; save();
    if (newpc) open();
    return res(true);
  },
  setRecovery: async pc => {
    if (!st || locked) return res(false, 'Locked.');
    const e = await confirm(pc); if (e) return e;
    const rk = C.recoveryBytes(pendingRec); if (!rk) return res(false, 'No new recovery key was made. Start again.');
    const k = await C.unwrapPasscode(unseal(st.pc), pc); if (!k) return res(false, 'Could not save the recovery key.');
    st.rk = seal(C.wrapRecovery(k, rk)); k.fill(0); pendingRec = ''; save();
    return res(true);
  },
  after: m => { if (st && !locked && AFTER.includes(+m)) { st.after = +m; save(); } return info(); },
  bioOn: async () => {
    if (!st || locked) return res(false, 'Locked.');
    if (!bioAvail) bioAvail = await bioCheck();
    if (!bioAvail) return res(false, WIN ? 'Windows Hello is not set up on this PC (Windows Settings › Accounts › Sign-in options).' : 'No fingerprint is enrolled for this user (fprintd-enroll).');
    if (bioBusy) return res(false, 'cancelled'); bioBusy = true;
    try { const v = await bioVerify(); hooks && hooks.focus(); if (v !== 'ok') return res(false, v); } finally { bioBusy = false; }
    st.bioOff = false; save(); return res(true);
  },
  bioOff: () => { if (st && !locked) { st.bioOff = true; save(); } return info(); },
  bioUnlock: async () => {
    if (!st || !locked) return res(true);
    if (st.bioOff) return res(false, 'off');
    if (bioAvail === null) bioAvail = await bioCheck();
    if (!bioAvail) return res(false, 'off');
    if ((st.fails || 0) >= C.MAX_FAILS) return res(false, 'blocked');
    if (bioBusy) return res(false, 'cancelled'); bioBusy = true;
    try { const v = await bioVerify(); hooks && hooks.focus(); if (v !== 'ok') return res(false, v); } finally { bioBusy = false; }
    st.fails = 0; save(); open(); return res(true);
  },
  wipeArm: async (on, pc) => {
    if (!st || locked) return res(false, 'Locked.');
    if (on) { const e = await confirm(pc); if (e) return e; }
    st.wipe = !!on; save(); return res(true);
  },
  off: async pc => {
    if (!st || locked) return res(false, 'Locked.');
    const e = await confirm(pc); if (e) return e;
    st = null; save(); return res(true);
  },
  now: () => res(lockNow()),
};

/** hooks: { locked(), unlocked(), wiped(), focus() } from main.js. */
function init(h) {
  hooks = h; load();
  locked = !!st;
  ipcMain.handle('srd:lock', async (e, m, a) => { try { return CALLS[m] ? await CALLS[m](...(a || [])) : null; } catch (err) { return res(false, String(err && err.message || err)); } });
  ipcMain.on('srd:lockInfo', e => { e.returnValue = info(); });
  // without use for the chosen time (keyboard and mouse anywhere on the PC), screen lock, sleep
  setInterval(() => { if (st && !locked) { try { if (powerMonitor.getSystemIdleTime() >= (st.after || 5) * 60) lockNow(); } catch (e) { } } }, 10000);
  for (const ev of ['lock-screen', 'suspend']) try { powerMonitor.on(ev, () => lockNow()); } catch (e) { }
  if (st) bioCheck().then(v => { bioAvail = v; }).catch(() => { bioAvail = false; });   // else checked when the lock is turned on
}

module.exports = { init, isLocked: () => locked, lockNow, isSet: () => !!st };
