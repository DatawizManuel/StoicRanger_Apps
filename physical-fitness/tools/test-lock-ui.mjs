// SR Physical Fitness 0.7.0 app lock (remark #7): lock screen and Settings › App lock, with a fake Android lock bridge.
// Same scenarios as SR Field Kit 0.10.0 tools/test-lock-ui.mjs. The real passcode check (PBKDF2, counter, "00" wipe)
// is Java (LockCore) and tested by tools/test-lock.sh. Run: node physical-fitness/tools/test-lock-ui.mjs
import { createRequire } from 'node:module'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL0 = 'file://' + path.join(root, 'app/src/main/assets/www/index.html');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// Fake bridge: same answers as MainActivity / Lock.java
const BRIDGE = (init) => {
  const L = window.__L = Object.assign({ set: false, pc: '', rk: '', fails: 0, wipe: false, newpc: false, after: 30, open: false, locked: false, bioAvail: true, bioOn: false, bioNow: false, calls: [], wiped: 0, bioAsks: 0, bioAnswer: { ok: true, msg: '' } }, init);
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cb = (id, ok, msg) => setTimeout(() => PFNativeCallback(id, { ok, msg }), 5);
  const res = (ok, msg) => JSON.stringify({ ok, msg: msg || '' });
  window.PFNative = {
    loadDb: () => '', loadDbBackup: () => '', saveDb: () => true, backupDb: () => true, isNight: () => false, appInfo: () => JSON.stringify({ version: '0.7.0', android: '14', device: 'test' }),
    keepScreenOn: v => { L.awake = v; }, saveFile: () => {}, openFile: () => {}, shareFile: () => {}, shareText: () => {}, print: () => {},
    lockInfo: () => JSON.stringify({ set: L.set, open: L.open, locked: L.locked, fails: L.newpc ? 3 : L.fails, blocked: L.newpc || L.fails >= 3, max: 3, wipe: L.wipe, newpc: L.newpc, after: L.after, bioAvail: L.bioAvail, bioOn: L.bioOn, bioNow: L.bioNow && L.fails < 3, bioAsked: !!L.bioAsked }),
    lockNow: () => { L.calls.push('lockNow'); if (L.set) { L.locked = true; L.open = false; setTimeout(() => PF.locked(), 5); } },
    lockSetup: (id, pc, rk) => { L.calls.push('setup'); L.set = true; L.pc = pc; L.rk = norm(rk); L.open = true; L.locked = false; cb(id, true, res(true)); },
    lockTry: (id, input, wipe) => {
      L.calls.push('try:' + wipe);
      if (L.fails >= 3 || L.newpc) return cb(id, true, JSON.stringify({ ok: false, blocked: true, fails: 3, max: 3 }));
      L.fails++;
      if (wipe === 1 && L.wipe && input === '00' + L.pc) { L.wiped++; return; }          // the app restarts, no answer
      if (input === L.pc) { L.fails = 0; L.open = true; if (wipe === 1) L.locked = false; return cb(id, true, JSON.stringify({ ok: true, fails: 0, max: 3 })); }
      if (L.fails >= 3) { L.locked = true; L.open = false; }
      cb(id, true, JSON.stringify({ ok: false, fails: L.fails, blocked: L.fails >= 3, max: 3 }));
    },
    lockRecover: (id, rk) => { if (norm(rk) !== L.rk) return cb(id, false, res(false, 'This recovery key does not fit.')); L.open = true; L.newpc = true; cb(id, true, res(true)); },
    lockChange: (id, pc) => { if (!L.open) return cb(id, false, res(false, 'Locked.')); L.pc = pc; L.fails = 0; L.newpc = false; L.locked = false; cb(id, true, res(true)); },
    lockSetRecovery: rk => { L.rk = norm(rk); return res(true); },
    lockWipeArm: on => { L.wipe = !!on; }, lockAfter: s => { L.after = s; },
    lockOff: () => { L.set = false; L.open = false; L.pc = ''; L.wipe = false; L.bioOn = false; },
    lockBioOn: id => { L.bioOns = (L.bioOns || 0) + 1; const a = L.bioOnAnswer || { ok: true, msg: '' }; if (a.ok) L.bioOn = true; cb(id, a.ok, a.msg); }, lockBioOff: () => { L.bioOn = false; L.bioAsked = true; },
    lockBioAsked: v => { L.bioAsked = !!v; },
    lockBioUnlock: id => { L.bioAsks++; const a = L.bioAnswer; if (a.ok) { L.open = true; L.locked = false; L.fails = 0; } cb(id, a.ok, a.msg); },
  };
};

const browser = await chromium.launch();
async function page(init, hash = '#today') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  if (init) await p.addInitScript(BRIDGE, init);
  await p.goto(URL0 + hash); await p.waitForTimeout(300);
  return p;
}
const vis = (p, sel) => p.$eval(sel, e => !e.hidden && getComputedStyle(e).display !== 'none').catch(() => false);
const setup = async p => { await p.evaluate(() => { location.hash = '#setup'; }); await p.waitForTimeout(120); };

// 1. off by default; turning it on
{
  const p = await page({});
  ok(!(await vis(p, '#lockScr')), 'lock off: no lock screen');
  await setup(p);
  ok(await p.$eval('#lockBox', e => /Off\./.test(e.textContent)), 'Settings › App lock shows Off');
  await p.click('#lkOn');
  ok(await p.evaluate(() => typeof PF._sheet === 'function'), 'open sheet registers with Back');
  await p.fill('#lkA', '12345'); await p.fill('#lkB', '12345'); await p.click('#lkNext');
  ok(/at least 6/.test(await p.textContent('#lkShMsg')), 'too short passcode refused');
  await p.fill('#lkA', '0012345'); await p.fill('#lkB', '0012345'); await p.click('#lkNext');
  ok(/00/.test(await p.textContent('#lkShMsg')), 'passcode starting with 00 refused');
  await p.fill('#lkA', '246810'); await p.fill('#lkB', '246811'); await p.click('#lkNext');
  ok(/not the same/.test(await p.textContent('#lkShMsg')), 'different passcodes refused');
  await p.fill('#lkB', '246810'); await p.click('#lkNext');
  const rec = await p.textContent('#lkRec');
  ok(/^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/.test(rec), 'recovery key shown: 24 characters in 6 groups (' + rec + ')');
  ok(await p.$eval('#lkDo', e => e.disabled), '"Turn on" waits for "I wrote the key down"');
  ok(await p.$eval('#lkBioDef', e => e.checked), 'fingerprint unlock is ticked by default (remark #8)');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __L.set && __L.pc === '246810' && __L.rk.length === 24), 'lock set up with passcode and recovery key');
  ok(await p.evaluate(() => __L.bioOn && __L.bioAsked && __L.bioOns === 1), 'fingerprint confirmed and on right away (one prompt)');
  ok(await p.$eval('#lockBox', e => /On\./.test(e.textContent)), 'settings show On');
  await p.selectOption('#lkAfter', '300');
  ok(await p.evaluate(() => __L.after === 300), 'lock time "After 5 minutes" saved');
  await p.click('#lkWipeSw');
  ok(await p.evaluate(() => !__L.wipe) && /gone for good/.test(await p.textContent('#lkSheet')), 'emergency wipe: warning first, not on yet');
  ok(await p.evaluate(() => PF.back()) === true && await p.$eval('#lkSheet', e => e.textContent === ''), 'Back closes the warning sheet');
  await p.click('#lkWipeSw');
  await p.fill('#lkOld', '111111'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.wipe) && /2 tries left/.test(await p.textContent('#lkShMsg')), 'wrong passcode: wipe stays off');
  await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __L.wipe && __L.calls.includes('try:0')), 'emergency wipe on after the passcode (checked without wipe)');
  // a running timer pauses when the app locks
  await p.evaluate(() => { location.hash = '#today'; }); await p.waitForTimeout(100);
  await p.click('[data-timer="free"]'); await p.waitForTimeout(100); await p.click('#timer .tm-mid'); await p.waitForTimeout(150);
  ok(await p.evaluate(() => PF.timer.state().phase === 'work' && !PF.timer.state().paused), 'timer running');
  await p.evaluate(() => PFNative.lockNow()); await p.waitForTimeout(80);
  ok(await vis(p, '#lockScr') && await p.evaluate(() => PF.timer.state().paused && document.documentElement.classList.contains('pflocked')), 'Lock now: lock screen over everything, the timer paused');
  ok(await p.$eval('.app', e => getComputedStyle(e).visibility === 'hidden') && await p.$eval('#timer', e => getComputedStyle(e).visibility === 'hidden'), 'app and timer hidden behind the lock');
  ok(await p.evaluate(() => PF.back()) === true && /Press back again/.test(await p.textContent('#toast')), 'Back on the lock screen: "Press back again to close"');
  ok(await p.evaluate(() => PF.back()) === false, 'second Back closes the app');
  await p.fill('#lkPc', '135791'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(/2 tries left/.test(await p.textContent('#lkMsg')), 'wrong passcode: "2 tries left"');
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => !!document.getElementById('timer') && PF.timer.state().paused), 'right passcode opens the app, the paused timer is still there');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 2. app start locked: nothing drawn before the lock screen; 3 wrong → recovery key → new passcode
{
  const p = await page({ set: true, pc: '246810', rk: 'ABCDEFGHJKLMNPQRSTUVWXYZ', locked: true });
  ok(await p.evaluate(() => document.documentElement.classList.contains('pflocked')) && await p.$eval('.app', e => getComputedStyle(e).visibility === 'hidden'), 'start: the app is hidden behind the lock (set in <head>)');
  ok(await vis(p, '#lockScr'), 'start: lock screen shown');
  for (const v of ['1', '2', '3']) { await p.fill('#lkPc', v + '00000'); await p.click('#lkGo'); await p.waitForTimeout(40); }
  ok(await p.$('#lkPc') === null && await p.$('#lkRk') !== null && !(await p.$('#lkBack')), '3 wrong passcodes: only the recovery key is offered');
  await p.fill('#lkRk', 'ABCD-EFGH-JKLM-NPQR-STUV-WXYA'); await p.click('#lkRkGo'); await p.waitForTimeout(40);
  ok(/does not fit/.test(await p.textContent('#lkMsg')), 'wrong recovery key refused');
  await p.fill('#lkRk', 'abcd efgh jklm npqr stuv wxyz'); await p.click('#lkRkGo'); await p.waitForTimeout(40);
  ok(await p.$('#lkN1') !== null, 'recovery key (any spacing/case) accepted: new passcode asked');
  await p.fill('#lkN1', '13579'); await p.fill('#lkN2', '13579'); await p.click('#lkNew');
  ok(/at least 6/.test(await p.textContent('#lkMsg')), 'new passcode checked');
  await p.fill('#lkN1', '135791'); await p.fill('#lkN2', '135791'); await p.click('#lkNew'); await p.waitForTimeout(40);
  ok(await p.$('#lkBioYes') !== null && await p.$('#lkBioNo') !== null, 'older lock without fingerprint: asked once "Use your fingerprint?"');
  await p.click('#lkBioNo'); await p.waitForTimeout(40);
  ok(await p.evaluate(() => __L.bioAsked && !__L.bioOn), '"Passcode only" is remembered, fingerprint stays off');
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => __L.pc === '135791' && !document.documentElement.classList.contains('pflocked')), 'new passcode saved, app open');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 3. "00" + passcode on the lock screen wipes (when switched on); fingerprint asks by itself
{
  const p = await page({ set: true, pc: '246810', rk: 'X', locked: true, wipe: true, bioOn: true, bioNow: true, bioAnswer: { ok: false, msg: 'cancelled' } });
  await p.waitForTimeout(400);
  ok(await p.evaluate(() => __L.bioAsks) === 1, 'fingerprint prompt comes up by itself once');
  ok(await p.$('#lkBio') !== null, '"Use fingerprint" button offered');
  await p.fill('#lkPc', '00246810'); await p.click('#lkGo'); await p.waitForTimeout(60);
  ok(await p.evaluate(() => __L.wiped === 1 && __L.calls.includes('try:1')), '"00" + passcode goes to the wipe');
  await p.evaluate(() => { __L.bioAnswer = { ok: true, msg: '' }; }); await p.click('#lkBio'); await p.waitForTimeout(40);
  ok(!(await vis(p, '#lockScr')), 'fingerprint opens the app');
  await setup(p);
  await p.click('#lkOffB'); await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.set) && /Off\./.test(await p.textContent('#lockBox')), 'Turn off (with passcode): lock off');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 4. in a browser / the iPhone web app (no lock bridge) the section says it is for Android
{
  const p = await page(null, '#setup');
  ok(/Android app/.test(await p.textContent('#lockBox')) && !(await vis(p, '#lockScr')), 'browser: "works in the Android app", no lock screen');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 5. remark #8: an older lock (no fingerprint, never asked) → yes after the passcode; switched off stays off
{
  const p = await page({ set: true, pc: '246810', rk: 'X', locked: true });
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(await vis(p, '#lockScr') && await p.$('#lkBioYes') !== null, 'after the passcode: "Use your fingerprint?" asked once');
  await p.click('#lkBioYes'); await p.waitForTimeout(50);
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => __L.bioOn && __L.bioAsked), '"Use fingerprint": on, app open');
  await setup(p);
  await p.click('#lkBioSw'); await p.waitForTimeout(30);
  ok(await p.evaluate(() => !__L.bioOn && __L.bioAsked), 'switched off in Settings: off and remembered');
  await p.evaluate(() => PFNative.lockNow()); await p.waitForTimeout(60);
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => !__L.bioOn), 'next unlock: not asked again, passcode only');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
// 6. fingerprint cancelled while turning the lock on: asked once more after the next unlock
{
  const p = await page({ bioOnAnswer: { ok: false, msg: 'cancelled' } }, '#setup');
  await p.click('#lkOn'); await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(60);
  ok(await p.evaluate(() => __L.set && !__L.bioOn && !__L.bioAsked) && /asked once more/.test(await p.textContent('#lkSetMsg')), 'cancelled: lock on, fingerprint off, will ask again');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
