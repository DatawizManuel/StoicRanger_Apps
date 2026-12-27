#!/usr/bin/env node
/* Runs the dashboard under a virtual display and checks the app lock (0.3.0, remark #11) end to end:
   turn on in Settings (recovery key shown once), Lock now hides everything and the page gets no file and no settings,
   wrong / right passcode, locked again after a restart, 3 wrong = recovery key only, then a new passcode,
   "00" emergency wipe (only the dashboard's own settings; database.xlsx unchanged), turn off with the passcode.
   Windows Hello / fingerprint can't be checked here (no reader): only that the switch is greyed out without one.
   Usage: xvfb-run -a node dashboard/tools/test-lock-ui.mjs */
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/node22/lib/node_modules/playwright'); }
const HERE = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TOOLS = process.env.TOOLS || '/home/user/tools/winapp';
const ELECTRON = require(path.join(TOOLS, 'node_modules/electron'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'srdlock-')), STAGE = path.join(T, 'app'), CONF = path.join(T, 'config'), DATA = path.join(T, 'data');
fs.mkdirSync(STAGE); fs.mkdirSync(DATA);
for (const f of ['main.js', 'preload.js', 'applock.js', 'lockcore.js', 'package.json']) fs.copyFileSync(path.join(HERE, f), path.join(STAGE, f));
for (const d of ['res', 'www']) fs.cpSync(path.join(HERE, d), path.join(STAGE, d), { recursive: true });
const USERDATA = path.join(CONF, 'Stoic Ranger Dashboard'), XF = path.join(DATA, 'database.xlsx'), LOCK = path.join(USERDATA, 'lock.json'), CFGF = path.join(USERDATA, 'config.json');
execFileSync('node', [path.join(HERE, 'tools/make-example.mjs'), XF]);
fs.mkdirSync(USERDATA, { recursive: true });
fs.writeFileSync(CFGF, JSON.stringify({ xlsx: XF, units: 'imperial', start: 'overview' }));
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const H0 = sha(XF), PC = '246810', PC2 = 'stoic-77';

const launch = async (extra) => {
  const app = await pw._electron.launch({ executablePath: ELECTRON, args: [STAGE, '--no-sandbox'], env: Object.assign({}, process.env, { XDG_CONFIG_HOME: CONF }, extra || {}) });
  const page = await app.firstWindow(), errors = [];
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(() => document.querySelector('#lockScr') || (window.SRDash && document.querySelector('#main').children.length), null, { timeout: 20000 });
  await page.waitForTimeout(600);
  return { app, page, errors };
};
const close = async a => { await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await new Promise(r => a.app.process().once('exit', r)); };
const main = a => a.page.evaluate(() => document.querySelector('#main').innerText);
const lockShown = a => a.page.evaluate(() => !!document.querySelector('#lockScr') && document.documentElement.classList.contains('srdlocked'));
const waitLock = a => a.page.waitForSelector('#lockScr', { timeout: 15000 }).then(() => a.page.waitForTimeout(300));
const waitOpen = a => a.page.waitForFunction(() => !document.querySelector('#lockScr') && document.querySelector('#main').children.length, null, { timeout: 15000 }).then(() => a.page.waitForTimeout(400));
const lockMsg = a => a.page.evaluate(() => (document.querySelector('#lkMsg') || {}).textContent || '');
async function typePc(a, v) { await a.page.fill('#lkPc', v); await a.page.click('#lkGo'); await a.page.waitForFunction(() => { const m = document.querySelector('#lkMsg'); return !document.querySelector('#lockScr') || !document.querySelector('#lkPc') || (m && !/Checking/.test(m.textContent) && m.textContent); }, null, { timeout: 15000 }); await a.page.waitForTimeout(200); }
async function settings(a) { await a.page.click('nav [data-go="preferences"]'); await a.page.waitForSelector('#lockPanel'); }
async function sheetDo(a) { await a.page.click('#lkDo'); await a.page.waitForFunction(() => !document.querySelector('.lksheet') || /tries? left|not|can't|Wrong/.test((document.querySelector('#lkShMsg') || {}).textContent || ''), null, { timeout: 15000 }); await a.page.waitForTimeout(200); }

// 1. off by default; turn on in Settings
let a = await launch();
ok(!(await lockShown(a)) && /Overview/i.test(await main(a)), 'off by default: the dashboard opens straight away');
await settings(a);
{ const st = await main(a); ok(/App lock/i.test(st) && /Off\./.test(st), 'Settings has an App lock panel, off' + (/Off\./.test(st) ? '' : ' :: ' + st.slice(-600))); }
ok(await a.page.evaluate(() => document.querySelector('#lockBtn').hidden), 'no Lock button in the title bar while the lock is off');
await a.page.click('#lkOn');
await a.page.fill('#lkA', '00123456'); await a.page.fill('#lkB', '00123456'); await a.page.click('#lkDo');
ok(/start with 00/.test(await a.page.textContent('#lkShMsg')), 'a passcode starting with 00 is refused');
await a.page.fill('#lkA', PC); await a.page.fill('#lkB', PC + '1'); await a.page.click('#lkDo');
ok(/not the same/.test(await a.page.textContent('#lkShMsg')), 'two different passcodes are refused');
await a.page.fill('#lkB', PC); await a.page.click('#lkDo');
await a.page.waitForSelector('#lkRec');
const REC = (await a.page.textContent('#lkRec')).trim();
ok(/^([A-Z2-9]{4}-){5}[A-Z2-9]{4}$/.test(REC), 'recovery key shown: ' + REC);
ok(await a.page.evaluate(() => document.querySelector('#lkDo').disabled), '"Turn on" waits for "I wrote the key down"');
await a.page.check('#lkRecOk'); await sheetDo(a);
await a.page.waitForTimeout(500);
ok(fs.existsSync(LOCK) && /On\./.test(await main(a)), 'app lock on, lock.json written');
const lj = fs.readFileSync(LOCK, 'utf8');
ok(!lj.includes(PC) && !lj.includes(REC) && !lj.includes(REC.replace(/-/g, '')), 'lock.json holds neither the passcode nor the recovery key');
ok(await a.page.evaluate(() => document.querySelector('#lkBioSw').disabled), 'no fingerprint reader / Windows Hello here: the switch is greyed out');
ok(JSON.parse(fs.readFileSync(LOCK, 'utf8')).bioOff === false, '#12: Windows Hello / fingerprint is on by default (used where the PC has it)');
ok(!(await a.page.evaluate(() => document.querySelector('#lockBtn').hidden)), 'Lock button in the title bar');

// 2. Lock now: nothing of the file stays in the window, and the page gets nothing
await a.page.click('#lkNowB'); await waitLock(a);
ok(await lockShown(a), 'Lock now shows the lock screen');
ok((await main(a)).trim() === '', 'locked: the page drew nothing (no figures left in the window)');
const r = await a.page.evaluate(async () => ({ read: await SRDN.read(), cfg: SRDN.getCfg(), excel: await SRDN.openExcel() }));
ok(r.read.locked && !r.read.bytes, 'locked: database.xlsx is not handed to the page');
ok(Object.keys(r.cfg).join() === 'theme' && !r.excel.ok, 'locked: no settings except the theme, no "open in Excel"');
await typePc(a, '111111');
ok(/2 tries left/.test(await lockMsg(a)), 'wrong passcode: 2 tries left');
await typePc(a, PC); await waitOpen(a);
ok(!(await lockShown(a)) && /Overview/i.test(await main(a)), 'right passcode opens the dashboard with the data');
ok(await a.page.evaluate(() => SRDash.prefs.units === 'imperial'), 'settings (units) come back after unlocking');
ok(!a.errors.length, 'no page errors ' + a.errors.join(' | '));
await close(a);

// 3. locked again after a restart (with a lock.json as 0.3.0 wrote it); 3 wrong -> recovery key -> new passcode
{ const o = JSON.parse(fs.readFileSync(LOCK, 'utf8')); delete o.bioOff; o.bio = false; fs.writeFileSync(LOCK, JSON.stringify(o)); }
a = await launch();
{ const o = JSON.parse(fs.readFileSync(LOCK, 'utf8')); ok(o.bioOff === false && !('bio' in o), 'a 0.3.0 lock.json gets the new default (fingerprint on unless switched off)'); }
ok(await lockShown(a) && (await main(a)).trim() === '', 'after a restart the dashboard starts locked');
await typePc(a, 'aaaaaa'); await typePc(a, 'bbbbbb'); await typePc(a, 'cccccc');
ok(await a.page.evaluate(() => !document.querySelector('#lkPc') && !!document.querySelector('#lkRk') && !document.querySelector('#lkBack')), '3 wrong passcodes: only the recovery key is offered');
ok(JSON.parse(fs.readFileSync(LOCK, 'utf8')).fails === 3, 'the count is kept in lock.json (a restart does not reset it)');
await a.page.fill('#lkRk', 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF'); await a.page.click('#lkRkGo'); await a.page.waitForTimeout(300);
ok(/does not fit/.test(await lockMsg(a)), 'a wrong recovery key does not fit');
await a.page.fill('#lkRk', REC.toLowerCase().replace(/-/g, ' ')); await a.page.click('#lkRkGo');
await a.page.waitForSelector('#lkN1');
ok(true, 'recovery key (typed in lower case with spaces) accepted, new passcode asked');
await a.page.fill('#lkN1', PC2); await a.page.fill('#lkN2', PC2); await a.page.click('#lkNew'); await waitOpen(a);
ok(!(await lockShown(a)) && /Overview/i.test(await main(a)), 'new passcode saved, dashboard open');
await close(a);
a = await launch();
await typePc(a, PC);
ok(/tries left/.test(await lockMsg(a)), 'the old passcode no longer works');
await typePc(a, PC2); await waitOpen(a);
ok(!(await lockShown(a)), 'the new passcode works after a restart');

// 4. change passcode needs the current one; emergency wipe
await settings(a);
await a.page.click('#lkChg'); await a.page.fill('#lkOld', 'wrong1'); await a.page.fill('#lkA', PC); await a.page.fill('#lkB', PC); await sheetDo(a);
ok(/Wrong passcode/.test(await a.page.textContent('#lkShMsg')), 'change passcode: the current passcode is checked');
await a.page.click('#lkCancel');
await a.page.click('#lkWipeSw'); await a.page.waitForSelector('#lkOld');
ok(/never touched/.test(await main(a)), 'wipe warning says database.xlsx is never touched');
await a.page.fill('#lkOld', PC2); await sheetDo(a);
ok(JSON.parse(fs.readFileSync(LOCK, 'utf8')).wipe === true, 'emergency wipe on');
await a.page.click('#lkNowB'); await waitLock(a);
await typePc(a, '00' + 'wrong9');
ok(await lockShown(a) && fs.existsSync(LOCK), '"00" + a wrong passcode does not wipe');
await a.page.fill('#lkPc', '00' + PC2); await a.page.click('#lkGo');
await a.page.waitForFunction(() => !document.querySelector('#lockScr') && /Choose your database\.xlsx/.test(document.querySelector('#main').innerText), null, { timeout: 15000 });
ok(true, '"00" + the right passcode: the dashboard starts like a fresh install');
ok(!fs.existsSync(LOCK), 'wipe: lock.json gone');
const c = fs.existsSync(CFGF) ? JSON.parse(fs.readFileSync(CFGF, 'utf8')) : {};
ok(!c.xlsx && c.units !== 'imperial', 'wipe: the dashboard settings (file path, units) are gone');
ok(fs.existsSync(XF) && sha(XF) === H0, 'wipe: database.xlsx untouched (same bytes)');
ok(!a.errors.length, 'no page errors ' + a.errors.join(' | '));
await close(a);

// 5. turn on again, then off with the passcode
fs.writeFileSync(CFGF, JSON.stringify({ xlsx: XF }));
a = await launch(); await settings(a);
await a.page.click('#lkOn'); await a.page.fill('#lkA', PC); await a.page.fill('#lkB', PC); await a.page.click('#lkDo');
await a.page.waitForSelector('#lkRecOk'); await a.page.check('#lkRecOk'); await sheetDo(a);
ok(fs.existsSync(LOCK), 'on again');
await a.page.click('#lkOffB'); await a.page.fill('#lkOld', PC); await sheetDo(a);
ok(!fs.existsSync(LOCK) && /Off\./.test(await main(a)), 'turned off with the passcode: lock.json gone');
ok(sha(XF) === H0, 'database.xlsx never changed during the whole test');
ok(!a.errors.length, 'no page errors ' + a.errors.join(' | '));
await close(a);

// 6. #12 fingerprint as the default unlock (Linux path, with stand-ins for fprintd-list / fprintd-verify on PATH:
//    the real programs need a reader; the stand-in answers "verify-match" or "verify-no-match" as fprintd does)
if (process.platform === 'linux') {
  const BIN = path.join(T, 'bin'), ANS = path.join(T, 'fp-answer'); fs.mkdirSync(BIN);
  fs.writeFileSync(path.join(BIN, 'fprintd-list'), '#!/bin/sh\necho "Fingerprints for user $1 on Test reader (press):"\necho " - #0: right-index-finger"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(BIN, 'fprintd-verify'), `#!/bin/sh\nsleep 0.3\nA=$(cat '${ANS}')\necho "Verify result: $A (done)"\n[ "$A" = verify-match ]\n`, { mode: 0o755 });
  fs.writeFileSync(ANS, 'verify-match');
  const ENV = { PATH: BIN + ':' + process.env.PATH };
  a = await launch(ENV); await settings(a);
  await a.page.click('#lkOn'); await a.page.fill('#lkA', PC); await a.page.fill('#lkB', PC); await a.page.click('#lkDo');
  await a.page.waitForSelector('#lkRecOk'); await a.page.check('#lkRecOk'); await sheetDo(a); await a.page.waitForTimeout(800);
  ok(await a.page.evaluate(() => document.querySelector('#lkBioSw').checked && !document.querySelector('#lkBioSw').disabled), 'with a fingerprint reader the switch is on by default, nothing to turn on');
  await close(a);
  a = await launch(ENV);   // starts locked; the fingerprint is asked straight away and opens it, no passcode typed
  await a.page.waitForFunction(() => !document.querySelector('#lockScr') && document.querySelector('#main').children.length, null, { timeout: 20000 }).then(() => true, () => false)
    .then(v => ok(v, 'locked start: fingerprint asked straight away and it opens the dashboard'));
  fs.writeFileSync(ANS, 'verify-no-match');
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
  await a.page.click('#lockBtn'); await waitLock(a); await a.page.waitForTimeout(1500);
  ok(await lockShown(a) && /did not match/.test(await lockMsg(a)), 'a finger that does not match keeps it locked and says so');
  ok(await a.page.evaluate(() => !!document.querySelector('#lkBio') && !!document.querySelector('#lkPc')), 'the passcode stays the fallback (and the fingerprint button to try again)');
  await typePc(a, PC); await waitOpen(a);
  ok(!(await lockShown(a)), 'passcode opens after a failed fingerprint');
  await settings(a); await a.page.click('#lkBioSw'); await a.page.waitForTimeout(400);
  ok(JSON.parse(fs.readFileSync(LOCK, 'utf8')).bioOff === true, 'switched off: kept in lock.json');
  fs.writeFileSync(ANS, 'verify-match');
  await a.page.click('#lkNowB'); await waitLock(a); await a.page.waitForTimeout(1500);
  ok(await lockShown(a) && await a.page.evaluate(() => !document.querySelector('#lkBio')), 'switched off: no fingerprint asked, only the passcode');
  ok(!a.errors.length, 'no page errors ' + a.errors.join(' | '));
  await close(a);
}

fs.rmSync(T, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'all lock UI tests passed');
process.exit(fails ? 1 : 0);
