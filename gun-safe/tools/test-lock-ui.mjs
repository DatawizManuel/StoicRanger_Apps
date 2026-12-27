// SR GunSafe 0.3.0 app lock (remark #12, #14 fingerprint default; same design as SR Field Kit): lock screen and Settings › App lock, with a
// fake Android bridge. The real passcode check (PBKDF2, counter, "00" wipe) is Java (LockCore), tested by
// tools/test-lock.sh. Run: node gun-safe/tools/test-lock-ui.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const WWW = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const srv = createServer(async (q, r) => { try { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const b = await readFile(join(WWW, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, ok));
const URL0 = `http://127.0.0.1:${srv.address().port}/index.html`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// Fake bridge: same answers as MainActivity / Lock.java
const BRIDGE = (init) => {
  const L = window.__L = Object.assign({ set: false, pc: '', rk: '', fails: 0, wipe: false, newpc: false, after: 30, open: false, locked: false, bioAvail: true, bioOn: false, bioNow: false, bioAsked: false, calls: [], wiped: 0, bioAsks: 0, bioAnswer: { ok: true, msg: '' } }, init);
  const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cb = (id, ok, msg) => setTimeout(() => GSNativeCallback(id, { ok, msg }), 5);
  const res = (ok, msg) => JSON.stringify({ ok, msg: msg || '' });
  let db = '';
  window.GSNative = {
    loadDb: () => db, loadDbBackup: () => '', saveDb: t => { db = t; return true; }, backupDb: () => true, loadAux: () => '', saveAux: () => true,
    isNight: () => false, appInfo: () => '{"version":"0.2.0","code":5}', backLog: () => 'fake',
    srStatus: () => '{"installed":false}', srCall: () => '{"error":"no-provider"}',
    storageGet: () => JSON.stringify({ mode: 'local', folder: '/Stoic Ranger/' }), storageSet: j => j, storagePush: () => true, storagePull: () => JSON.stringify({ mode: 'local' }),
    lockInfo: () => JSON.stringify({ set: L.set, open: L.open, locked: L.locked, fails: L.newpc ? 3 : L.fails, blocked: L.newpc || L.fails >= 3, max: 3, wipe: L.wipe, newpc: L.newpc, after: L.after, bioAvail: L.bioAvail, bioOn: L.bioOn, bioNow: L.bioNow && L.fails < 3, bioAsked: L.bioAsked }),
    lockNow: () => { L.calls.push('lockNow'); if (L.set) { L.locked = true; L.open = false; setTimeout(() => GS.locked(), 5); } },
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
    lockOff: () => { L.set = false; L.open = false; L.pc = ''; L.wipe = false; L.bioOn = false; L.bioAsked = false; },
    lockBioOn: id => { L.bioOns = (L.bioOns || 0) + 1; const a = L.enrollAnswer || { ok: true, msg: '' }; if (a.ok) { L.bioOn = true; L.bioAsked = true; } cb(id, a.ok, a.msg); }, lockBioOff: () => { L.bioOn = false; L.bioAsked = true; }, lockBioNo: () => { L.bioAsked = true; },
    lockBioUnlock: id => { L.bioAsks++; const a = L.bioAnswer; if (a.ok) { L.open = true; L.locked = false; L.fails = 0; } cb(id, a.ok, a.msg); },
  };
};

const browser = await chromium.launch();
async function page(init) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  if (init) await p.addInitScript(BRIDGE, init);
  await p.goto(URL0); await p.waitForTimeout(300);
  return p;
}
const vis = (p, sel) => p.$eval(sel, e => !e.hidden && getComputedStyle(e).display !== 'none').catch(() => false);

// 1. off by default; turning it on
{
  const p = await page({});
  ok(!(await vis(p, '#lockScr')) && !(await vis(p, '#hLock')), 'lock off: no lock screen, no lock button');
  await p.click('#menuBtn'); await p.waitForTimeout(50);
  ok(await p.$eval('#lockBox', e => /Off\./.test(e.textContent)), 'Settings › App lock shows Off');
  await p.click('#lkOn');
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
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __L.set && __L.pc === '246810' && __L.rk.length === 24), 'lock set up with passcode and recovery key');
  ok(await vis(p, '#hLock') && await p.$eval('#lockBox', e => /On\./.test(e.textContent)), 'settings show On, lock button in the header');
  await p.selectOption('#lkAfter', '300');
  ok(await p.evaluate(() => __L.after === 300), 'lock time "After 5 minutes" saved');
  // emergency wipe needs a warning and the passcode
  await p.click('#lkWipeSw');
  ok(await p.evaluate(() => GS.back()) === true && !(await p.$('.lkov')) && /settings/.test(await p.evaluate(() => location.hash)), 'Back closes the lock dialog first, stays in Settings');
  await p.click('#lkWipeSw');
  ok(await p.evaluate(() => !__L.wipe) && /gone for good/.test(await p.textContent('.lkov')), 'emergency wipe: warning first, not on yet');
  await p.fill('#lkOld', '111111');
  await p.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));      // Settings drawn again
  ok(await p.$eval('#lkOld', e => e.value) === '111111', 'a re-drawn Settings page keeps the open dialog and what was typed');
  await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.wipe) && /2 tries left/.test(await p.textContent('#lkShMsg')), 'wrong passcode: wipe stays off');
  await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __L.wipe && __L.calls.includes('try:0')), 'emergency wipe on after the passcode (checked without wipe)');
  // lock now
  await p.click('#lkNowB'); await p.waitForTimeout(80);
  ok(await vis(p, '#lockScr') && await p.$eval('#screen', e => getComputedStyle(e).visibility === 'hidden'), 'Lock now: lock screen shown, app hidden behind it');
  // Back on the lock screen: double Back closes
  ok(await p.evaluate(() => GS.back()) === true && /Press back again/.test(await p.textContent('#toast')), 'Back on the lock screen: "Press back again to close"');
  ok(await p.evaluate(() => GS.back()) === false, 'second Back closes the app');
  // wrong, then right
  await p.fill('#lkPc', '135791'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(/2 tries left/.test(await p.textContent('#lkMsg')), 'wrong passcode: "2 tries left"');
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(!(await vis(p, '#lockScr')), 'right passcode opens the app');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 2. app start locked: nothing drawn before the lock screen; 3 wrong → recovery key → new passcode
{
  const p = await page({ set: true, pc: '246810', rk: 'ABCDEFGHJKLMNPQRSTUVWXYZ', locked: true });
  ok(await p.evaluate(() => document.documentElement.classList.contains('gslocked')) && await p.$eval('#screen', e => getComputedStyle(e).visibility === 'hidden'), 'start: the app is hidden behind the lock (set in <head>)');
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
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => __L.pc === '135791' && !document.documentElement.classList.contains('gslocked')), 'new passcode saved, app open');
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
  // turn off needs the passcode
  await p.click('#menuBtn'); await p.waitForTimeout(50); await p.click('#lkOffB'); await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.set) && /Off\./.test(await p.textContent('#lockBox')) && !(await vis(p, '#hLock')), 'Turn off (with passcode): lock off');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 5. 0.3.0 (remark #14): fingerprint is the default unlock
const unlockPc = async (p, pc) => { await p.evaluate(() => { __L.locked = true; __L.open = false; GS.locked(); }); await p.waitForTimeout(30); await p.fill('#lkPc', pc); await p.click('#lkGo'); await p.waitForTimeout(450); };
{
  // a) turning the lock on: fingerprint box pre-ticked, one fingerprint confirmation in the same step
  const p = await page({});
  await p.click('#menuBtn'); await p.waitForTimeout(50); await p.click('#lkOn');
  await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  ok(await p.$eval('#lkBioDef', e => e.checked), 'setup: "Unlock with fingerprint" is ticked by default');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => __L.set && __L.bioOn && __L.bioOns === 1), 'setup: lock on and fingerprint on with one confirmation');
  ok(await p.$eval('#lkBioSw', e => e.checked), 'settings show fingerprint on');
  await unlockPc(p, '246810');
  ok(!(await p.$('.lkov')), 'fingerprint already on: nothing offered after a passcode unlock');
  // f) switched off by the user stays off
  await p.evaluate(() => { location.hash = '#settings'; }); await p.waitForTimeout(80);
  await p.click('#lkBioSw'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.bioOn && __L.bioAsked), 'fingerprint switched off in the settings');
  await unlockPc(p, '246810');
  ok(!(await p.$('.lkov')), 'switched off: not offered again after an unlock');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  // b) unticked at setup: passcode only, never asked again
  const p = await page({});
  await p.click('#menuBtn'); await p.waitForTimeout(50); await p.click('#lkOn');
  await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  await p.uncheck('#lkBioDef'); await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => __L.set && !__L.bioOn && !__L.bioOns && __L.bioAsked), 'unticked at setup: passcode only, no fingerprint prompt');
  await unlockPc(p, '246810');
  ok(!(await p.$('.lkov')), 'unticked at setup: not offered after an unlock');
  await p.context().close();
}
{
  // c) fingerprint prompt cancelled at setup: lock on, fingerprint off, not offered again
  const p = await page({ enrollAnswer: { ok: false, msg: 'cancelled' } });
  await p.click('#menuBtn'); await p.waitForTimeout(50); await p.click('#lkOn');
  await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => __L.set && !__L.bioOn && __L.bioAsked) && /Turn it on above/.test(await p.textContent('#lockBox')), 'fingerprint cancelled at setup: lock on, hint shown, kept as "no"');
  await p.context().close();
}
{
  // d) a lock from 0.2.x without fingerprint: offered once after the next passcode unlock
  const p = await page({ set: true, pc: '246810', rk: 'X', locked: true });
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(450);
  ok(/Use your fingerprint from now on/.test(await p.textContent('.lkov')), 'old lock without fingerprint: offered once after the unlock');
  ok(await p.evaluate(() => GS.back()) === true && !(await p.$('.lkov')) && await p.evaluate(() => __L.bioAsked && !__L.bioOn), 'Back on the offer = "Not now", kept');
  await unlockPc(p, '246810');
  ok(!(await p.$('.lkov')), '"Not now": not offered again');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  // e) offer accepted
  const p = await page({ set: true, pc: '246810', rk: 'X', locked: true });
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(450);
  await p.click('#lkBioYes'); await p.waitForTimeout(60);
  ok(await p.evaluate(() => __L.bioOn) && !(await p.$('.lkov')), 'offer accepted: fingerprint on');
  await p.context().close();
}
{
  // g) phone without a fingerprint: no box, no offer
  const p = await page({ bioAvail: false });
  await p.click('#menuBtn'); await p.waitForTimeout(50); await p.click('#lkOn');
  await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  ok(await p.$('#lkBioDef') === null, 'no fingerprint on the phone: no fingerprint box');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(60);
  await unlockPc(p, '246810');
  ok(!(await p.$('.lkov')) && await p.evaluate(() => !__L.bioOns), 'no fingerprint on the phone: nothing offered');
  await p.context().close();
}

// 4. in a browser (no lock bridge) the section says it is for Android
{
  const p = await page(null);
  await p.click('#menuBtn'); await p.waitForTimeout(50);
  ok(/Android app/.test(await p.textContent('#lockBox')) && !(await vis(p, '#lockScr')), 'browser: "works in the Android app", no lock screen');
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
