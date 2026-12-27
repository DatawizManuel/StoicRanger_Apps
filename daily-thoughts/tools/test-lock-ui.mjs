// SR Daily Thoughts 0.4.0 app lock (remark #3): lock screen and More › App lock, with a fake Android lock bridge.
// Same test as SR Field Kit 0.10.0. The real passcode check (PBKDF2, counter, "00" wipe) is Java (LockCore) and
// tested by tools/test-lock.sh. Also: the iPhone web app keeps its own password and shows no app lock.
// Run: node daily-thoughts/tools/test-lock-ui.mjs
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
  const cb = (id, ok, msg) => setTimeout(() => DTNativeCallback(id, { ok, msg }), 5);
  const res = (ok, msg) => JSON.stringify({ ok, msg: msg || '' });
  const db = JSON.stringify({ app: 'sr-daily-thoughts', schema: 1, favs: [{ id: 'q-seneca-01', at: '2026-12-01T10:00:00Z' }], tomb: {}, settings: { theme: 'auto' }, history: [] });
  window.DTNative = {
    loadDb: () => db, loadDbBackup: () => '', saveDb: () => true, backupDb: () => true, isNight: () => false, appInfo: () => '{"version":"0.4.0","code":7}',
    storageGet: () => JSON.stringify({ mode: 'local', url: '', user: '', folder: '/Stoic Ranger/', file: 'dailythoughts.xlsx', changed: '', hasPassword: false, peers: [] }),
    storageSet: () => '{}', storageRefresh: () => false, linkSet: () => '{}', saveFile: () => {}, openFile: () => {}, shareFile: () => {}, shareText: () => {}, print: () => {},
    lockInfo: () => JSON.stringify({ set: L.set, open: L.open, locked: L.locked, fails: L.newpc ? 3 : L.fails, blocked: L.newpc || L.fails >= 3, max: 3, wipe: L.wipe, newpc: L.newpc, after: L.after, bioAvail: L.bioAvail, bioOn: L.bioOn, bioNow: L.bioNow && L.fails < 3, bioAsked: L.bioAsked }),
    lockNow: () => { L.calls.push('lockNow'); if (L.set) { L.locked = true; L.open = false; setTimeout(() => DT.locked(), 5); } },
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
    lockBioOn: id => { L.calls.push('bioOn'); L.bioAsked = true; const a = L.enrollAnswer || { ok: true, msg: '' }; if (a.ok) L.bioOn = true; cb(id, a.ok, a.msg); }, lockBioOff: () => { L.bioOn = false; L.bioAsked = true; }, lockBioAsked: () => { L.bioAsked = true; },
    lockBioUnlock: id => { L.bioAsks++; const a = L.bioAnswer; if (a.ok) { L.open = true; L.locked = false; L.fails = 0; } cb(id, a.ok, a.msg); },
  };
};

const browser = await chromium.launch();
async function page(init) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  if (init) await p.addInitScript(BRIDGE, init);
  else await p.addInitScript(() => { try { localStorage.setItem('dt.unlocked', '2026-12-27'); } catch (e) { } });
  await p.goto(URL0); await p.waitForTimeout(300);
  return p;
}
const vis = (p, sel) => p.$eval(sel, e => !e.hidden && getComputedStyle(e).display !== 'none').catch(() => false);

// 1. off by default; turning it on
{
  const p = await page({});
  ok(!(await vis(p, '#lockScr')) && !(await vis(p, '#hLock')), 'lock off: no lock screen, no lock button');
  await p.evaluate(() => { location.hash = '#/more'; }); await p.waitForTimeout(100);
  ok(await p.$eval('#lkBox', e => /Off\./.test(e.textContent)), 'More › App lock shows Off');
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
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => __L.set && __L.pc === '246810' && __L.rk.length === 24), 'lock set up with passcode and recovery key');
  ok(await p.evaluate(() => __L.bioOn && __L.calls.includes('bioOn')), 'fingerprint is on by default (box was pre-ticked, one touch to confirm)');
  ok(await vis(p, '#hLock') && await p.$eval('#lkBox', e => /On\./.test(e.textContent)), 'settings show On, lock button in the header');
  await p.click('#lkAfter [data-after="300"]');
  ok(await p.evaluate(() => __L.after === 300) && await p.$eval('#lkAfter [data-after="300"]', e => e.classList.contains('on')), 'lock time "5 min" saved');
  // emergency wipe needs a warning and the passcode
  await p.click('#lkWipeSw');
  ok(await p.evaluate(() => !__L.wipe) && /gone for good/.test(await p.textContent('#lkSheet')), 'emergency wipe: warning first, not on yet');
  await p.fill('#lkOld', '111111'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.wipe) && /2 tries left/.test(await p.textContent('#lkShMsg')), 'wrong passcode: wipe stays off');
  await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __L.wipe && __L.calls.includes('try:0')), 'emergency wipe on after the passcode (checked without wipe)');
  // lock now
  await p.click('#lkNowB'); await p.waitForTimeout(80);
  ok(await vis(p, '#lockScr') && await p.$eval('#view', e => getComputedStyle(e).visibility === 'hidden'), 'Lock now: lock screen shown, the app behind it hidden');
  // Back on the lock screen: double Back closes
  ok(await p.evaluate(() => DT.back()) === true && /Press back again/.test(await p.textContent('#toast')), 'Back on the lock screen: "Press back again to close"');
  ok(await p.evaluate(() => DT.back()) === false, 'second Back closes the app');
  // wrong, then right
  await p.fill('#lkPc', '135791'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(/2 tries left/.test(await p.textContent('#lkMsg')), 'wrong passcode: "2 tries left"');
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(50);
  ok(!(await vis(p, '#lockScr')) && await p.$eval('#view', e => getComputedStyle(e).visibility === 'visible'), 'right passcode opens the app');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 2. app start locked: nothing drawn before the lock screen; 3 wrong → recovery key → new passcode
{
  const p = await page({ set: true, pc: '246810', rk: 'ABCDEFGHJKLMNPQRSTUVWXYZ', locked: true });
  ok(await p.evaluate(() => document.documentElement.classList.contains('dtlocked')) && await p.$eval('#view', e => getComputedStyle(e).visibility === 'hidden') && await p.$eval('#nav', e => getComputedStyle(e).visibility === 'hidden'), 'start: the app is hidden behind the lock (set in <head>)');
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
  ok(!(await vis(p, '#lockScr')) && await p.evaluate(() => __L.pc === '135791' && !document.documentElement.classList.contains('dtlocked')), 'new passcode saved, app open');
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
  await p.evaluate(() => { location.hash = '#/more'; }); await p.waitForTimeout(100); await p.click('#lkOffB'); await p.fill('#lkOld', '246810'); await p.click('#lkDo'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => !__L.set) && /Off\./.test(await p.textContent('#lkBox')) && !(await vis(p, '#hLock')), 'Turn off (with passcode): lock off');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}

// 6. fingerprint default (remark #4): unticked at setup stays off; 0.4.0 lock without it asks once after unlock
{
  let p = await page({});
  await p.evaluate(() => { location.hash = '#/more'; }); await p.waitForTimeout(100);
  await p.click('#lkOn');
  ok(await p.$eval('#lkBioSet', e => e.checked), 'setup: "Unlock with fingerprint" pre-ticked');
  await p.uncheck('#lkBioSet'); await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => __L.set && !__L.bioOn && __L.bioAsked && !__L.calls.includes('bioOn')), 'unticked: passcode only, choice kept');
  await p.click('#lkNowB'); await p.waitForTimeout(60);
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(80);
  ok(!(await p.$('#lkOfferYes')), 'explicit no: never asked again after unlock');
  await p.context().close();
  // a lock from 0.4.0 without fingerprint (never asked)
  p = await page({ set: true, pc: '246810', locked: true });
  ok(await p.$('#lkBio') === null && await p.evaluate(() => __L.bioAsks) === 0, 'no fingerprint yet: lock screen asks for the passcode');
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(80);
  ok(await p.$('#lkOfferYes') !== null, 'after the passcode: asked once "Use fingerprint"');
  await p.click('#lkOfferYes'); await p.waitForTimeout(60);
  ok(await p.evaluate(() => __L.bioOn && __L.bioAsked), 'yes: fingerprint on');
  await p.context().close();
  p = await page({ set: true, pc: '246810', locked: true });
  await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(80);
  await p.click('#lkOfferNo'); await p.waitForTimeout(40);
  ok(await p.evaluate(() => !__L.bioOn && __L.bioAsked), 'not now: stays off and is remembered');
  await p.context().close();
  // fingerprint on: lock screen asks for it straight away, passcode is the fallback
  p = await page({ set: true, pc: '246810', locked: true, bioOn: true, bioNow: true, bioAsked: true, bioAnswer: { ok: false, msg: 'cancelled' } });
  await p.waitForTimeout(400);
  ok(await p.evaluate(() => __L.bioAsks) === 1 && await p.$('#lkPc') !== null, 'fingerprint on: asked straight away, passcode field as fallback');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
// 4. iPhone / iPad web app (no lock bridge): the section says the app lock is Android's, its own password stays
{
  const p = await page(null);
  await p.evaluate(() => { location.hash = '#/more'; }); await p.waitForTimeout(100);
  ok(/Android app/.test(await p.textContent('#lkBox')) && /own password/.test(await p.textContent('#lkBox')) && !(await vis(p, '#lockScr')) && !(await vis(p, '#hLock')), 'web app: app lock is Android only, web password named, no lock screen');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
  const q = await (await browser.newContext()).newPage();
  await q.goto(URL0); await q.waitForTimeout(300);
  ok(await q.$('#lPass') !== null && !(await vis(q, '#lockScr')), 'web app without the password: its own password screen, not the app lock');
  await q.context().close();
}
// 5. Back with the lock off still walks back and warns on Today (Back standard)
{
  const p = await page({});
  await p.evaluate(() => { location.hash = '#/more'; }); await p.waitForTimeout(100);
  ok(await p.evaluate(() => DT.back()) === true, 'lock off: Back on More goes back');
  await p.waitForTimeout(100);
  ok(await p.evaluate(() => DT.back()) === true && /Press back again/.test(await p.textContent('#toast')), 'on Today: first Back warns');
  ok(await p.evaluate(() => DT.back()) === false, 'second Back closes');
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
