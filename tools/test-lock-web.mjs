#!/usr/bin/env node
/* SR Shooting 1.7.0 app lock (remark #30) in the web build (dist/, run tools/build-web.mjs first), with the real
   lock of the web app (native-web.js: WebCrypto PBKDF2 600,000 rounds, AES-GCM) and the real screens (sr/lock.js):
   off by default; turning on with a recovery key; moving between pages does not ask again; Lock now; Back on the
   lock screen; wrong passcodes and the 3-attempt block; recovery key → new passcode; a new start is locked; a part
   page opened while locked shows nothing of the app; "At once" locks after leaving the app; "00" + passcode wipes this
   app's data in this browser (and the site password is asked again), nothing else; turning off.
   Usage: node tools/test-lock-web.mjs */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(DIST, p);
  if (!f.startsWith(DIST)) { r.writeHead(403); return r.end(); }
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
});
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
await new Promise(r => srv.listen(0, r));
const BASE = `http://localhost:${srv.address().port}`;
const LOCK_HASH = (fs.readFileSync(path.join(DIST, 'index.html'), 'utf8').match(/"lock":\{[^}]*"hash":"([0-9a-f]+)"/) || [])[1];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
const errs = [];
const watch = p => { p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); }); return p; };
let p = watch(await ctx.newPage());
await p.goto(BASE + '/icon-32.png');
await p.evaluate(h => localStorage.setItem('sr.unlock', h), LOCK_HASH);     // as after the one-time site password
const ready = async (pg, dir = '', hash = '') => {
  await pg.goto(`${BASE}/${dir}index.html${hash}`);
  await pg.waitForFunction(() => window.SR && window.SRLock && document.querySelector('#view'), null, { timeout: 15000 });
  await pg.waitForTimeout(400);
};
const lockShown = pg => pg.evaluate(() => { const l = document.getElementById('srAppLock'); return !!(l && !l.hidden && getComputedStyle(l).visibility !== 'hidden'); });
const appHidden = pg => pg.evaluate(() => getComputedStyle(document.querySelector('#view')).visibility === 'hidden');
const info = pg => pg.evaluate(() => JSON.parse(SRNative.lockInfo()));
const msg = pg => pg.$eval('#lkMsg', e => e.textContent).catch(() => '');
async function unlockWith(pg, pc) { await pg.fill('#lkPc', pc); await pg.click('#lkGo'); await pg.waitForFunction(() => { const b = document.getElementById('lkGo'); return !b || !b.disabled; }, null, { timeout: 20000 }); await pg.waitForTimeout(200); }

// 1. off by default
await ready(p, '', '#/data');
ok(!(await info(p)).set && !(await lockShown(p)), 'app lock is off by default, the app opens');
ok(/Off\./.test(await p.textContent('#lockBox')) && /one-time password/.test(await p.textContent('#lockBox')), 'Settings › App lock says Off and how it fits with the web app password');

// 2. turn on
await p.click('#lkOn');
await p.fill('#lkA', '12345'); await p.fill('#lkB', '12345'); await p.click('#lkNext');
ok(/at least 6/.test(await p.textContent('#lkShMsg')), 'a passcode shorter than 6 is refused');
await p.fill('#lkA', '002468'); await p.fill('#lkB', '002468'); await p.click('#lkNext');
ok(/00/.test(await p.textContent('#lkShMsg')), 'a passcode starting with 00 is refused');
await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext');
const REC = (await p.textContent('#lkRec')).trim();
ok(/^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/.test(REC), 'a 24-character recovery key is shown: ' + REC);
ok(await p.$eval('#lkDo', b => b.disabled), '"Turn on" waits for "I wrote the key down"');
await p.check('#lkRecOk'); await p.click('#lkDo');
await p.waitForFunction(() => JSON.parse(SRNative.lockInfo()).set, null, { timeout: 20000 });
let li = await info(p);
ok(li.set && li.open && !li.locked && li.after === 30, 'lock on, open, 30 s by default');
const stored = await p.evaluate(() => localStorage.getItem('sr.lock'));
ok(stored && !stored.includes('246810') && JSON.parse(JSON.parse(stored).pc).i === 600000, 'only the wrapped key is stored (PBKDF2 600,000 rounds), never the passcode');

// 3. moving between pages does not ask again
await ready(p, 'gun/');
ok(!(await lockShown(p)) && !(await appHidden(p)), 'Gun Database opens without asking again (same session)');
await ready(p, '', '#/data');

// 4. Lock now, Back, wrong and right passcode
await p.click('#lkNowB'); await p.waitForTimeout(200);
ok(await lockShown(p) && await appHidden(p), 'Lock now: the lock screen covers the app');
ok(/SR Shooting is locked/.test(await p.textContent('#srAppLock')), 'lock screen says "SR Shooting is locked"');
const b1 = await p.evaluate(() => SR.back()), b2 = await p.evaluate(() => SR.back());
ok(b1 === true && b2 === false && await lockShown(p), 'Back on the lock screen: "Press back again to close", the second Back closes (never into the app)');
await unlockWith(p, '111111');
ok(/2 tries left/.test(await msg(p)) && await lockShown(p), 'wrong passcode: "2 tries left"');
await unlockWith(p, '246810');
ok(!(await lockShown(p)) && !(await appHidden(p)) && (await info(p)).fails === 0, 'right passcode opens and resets the counter');

// 5. a new start (new tab = new session) is locked, also on a part page
const p2 = watch(await ctx.newPage());
await ready(p2, 'training/');
ok(await lockShown(p2) && await appHidden(p2), 'a new start opens locked, the Training Log is hidden behind the lock screen');
await unlockWith(p2, '246810');
ok(!(await lockShown(p2)) && !(await appHidden(p2)), 'unlocked on the part page');
await p2.close();

// 6. 3 wrong passcodes → recovery key only → new passcode
await p.evaluate(() => SRNative.lockNow()); await p.waitForTimeout(150);
for (const w of ['111111', '222222', '333333']) await unlockWith(p, w);
li = await info(p);
ok(li.blocked && li.locked && await p.$('#lkRk') && !(await p.$('#lkPc')), '3 wrong passcodes: only the recovery key field is left');
await p.fill('#lkRk', 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF'); await p.click('#lkRkGo'); await p.waitForTimeout(300);
ok(/does not fit/.test(await msg(p)), 'a wrong recovery key is refused');
await p.fill('#lkRk', REC.toLowerCase().replace(/-/g, ' ')); await p.click('#lkRkGo');
await p.waitForSelector('#lkN1', { timeout: 10000 });
ok(true, 'the right recovery key (typed in lower case with spaces) asks for a new passcode');
await p.fill('#lkN1', '135790'); await p.fill('#lkN2', '135790'); await p.click('#lkNew');
await p.waitForFunction(() => !JSON.parse(SRNative.lockInfo()).locked, null, { timeout: 20000 }); await p.waitForTimeout(200);
li = await info(p);
ok(!li.newpc && !li.blocked && !(await lockShown(p)), 'new passcode saved, app open');
await p.evaluate(() => SRNative.lockNow()); await p.waitForTimeout(150);
await unlockWith(p, '246810');
ok(await lockShown(p), 'the old passcode no longer opens');
await unlockWith(p, '135790');
ok(!(await lockShown(p)), 'the new passcode opens');

// 7. "At once": leaving the app locks it; with 30 s a short trip does not
const away = (pg, hidden) => pg.evaluate(h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => h ? 'hidden' : 'visible' }); document.dispatchEvent(new Event('visibilitychange')); }, hidden);
await ready(p, '', '#/data');
await away(p, true); await p.waitForTimeout(300); await away(p, false); await p.waitForTimeout(200);
ok(!(await lockShown(p)), 'with "After 30 seconds" a short trip to another app does not lock');
await p.selectOption('#lkAfter', '0');
ok((await info(p)).after === 0, '"At once" saved');
await away(p, true); await p.waitForTimeout(50); await away(p, false); await p.waitForTimeout(200);
ok(await lockShown(p), '"At once": back from another app, the lock screen is there');
await unlockWith(p, '135790');

// 8. emergency wipe: "00" + passcode, this app's data in this browser only
await ready(p, '', '#/data');
await p.evaluate(() => { localStorage.setItem('dt.db', '{"keep":1}'); });       // another Stoic Ranger web app on the same site
const before = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('stoic-ranger', 1); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));
ok(before.includes('sr/db.json'), 'before the wipe the database is on this device');
await p.click('#lkWipeSw'); await p.waitForSelector('#lkOld');
ok(/Not wiped: data already on your Nextcloud/.test(await p.textContent('#lkSheet')) && /database\.xlsx file itself/.test(await p.textContent('#lkSheet')), 'the wipe sheet says what stays: Nextcloud, the database.xlsx file');
await p.fill('#lkOld', '135790'); await p.click('#lkDo');
await p.waitForFunction(() => JSON.parse(SRNative.lockInfo()).wipe, null, { timeout: 20000 });
ok(true, 'emergency wipe switched on after the passcode');
await p.evaluate(() => SRNative.lockNow()); await p.waitForTimeout(150);
await unlockWith(p, '00111111');
ok(await lockShown(p) && /tries left/.test(await msg(p)), '"00" + a wrong passcode does not wipe, it counts as wrong');
await p.fill('#lkPc', '00135790');
await Promise.all([p.waitForNavigation({ timeout: 30000 }), p.click('#lkGo')]);
await p.waitForTimeout(1200);
const after = await p.evaluate(() => ({ ls: Object.keys(localStorage), site: !!document.querySelector('input[name=pw]') }));
ok(after.site, 'after the wipe the app starts like a first visit (the site password is asked again)');
ok(!after.ls.some(k => k.startsWith('sr.')) && after.ls.includes('dt.db'), 'all sr.* keys are gone; the other app\'s data on the same site stays');
const keys = await p.evaluate(() => new Promise(res => { const r = indexedDB.open('stoic-ranger', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));
ok(!keys.includes('sr/db.json') && !keys.includes('sr/lock.json'), 'IndexedDB of the app is empty: data and lock gone');

// 9. turn off
await p.evaluate(h => localStorage.setItem('sr.unlock', h), LOCK_HASH);
await p.goto(BASE + '/icon-32.png');
await ready(p, '', '#/data');
ok(!(await info(p)).set, 'after the wipe there is no app lock');
await p.click('#lkOn');
await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext'); await p.check('#lkRecOk'); await p.click('#lkDo');
await p.waitForFunction(() => JSON.parse(SRNative.lockInfo()).set, null, { timeout: 20000 }); await p.waitForTimeout(200);
await p.click('#lkOffB'); await p.fill('#lkOld', '999999'); await p.click('#lkDo');
await p.waitForFunction(() => /tries left/.test((document.getElementById('lkShMsg') || {}).textContent || ''), null, { timeout: 20000 });
ok((await info(p)).set, 'turning off needs the right passcode');
await p.fill('#lkOld', '246810'); await p.click('#lkDo');
await p.waitForFunction(() => !JSON.parse(SRNative.lockInfo()).set, null, { timeout: 20000 });
ok(!(await p.evaluate(() => localStorage.getItem('sr.lock'))), 'turned off: nothing of the lock is left');

ok(errs.length === 0, 'no script errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
