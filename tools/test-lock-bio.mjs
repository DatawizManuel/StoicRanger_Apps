#!/usr/bin/env node
/* SR Shooting 1.8.0, remark #31: fingerprint is the default unlock (Android). Runs the web build (dist/, run
   tools/build-web.mjs first) with the screens of sr/lock.js and a fake Android lock bridge that has a fingerprint
   (same answers as MainActivity / Lock.java): turning the lock on has fingerprint pre-ticked and asks for one touch;
   the lock screen asks for the fingerprint straight away, the passcode is the fallback; a lock set up without
   fingerprint is asked once ("Use fingerprint from now on?"), and a "no" or switching it off is kept.
   Usage: node tools/test-lock-bio.mjs */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(DIST, p); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
await new Promise(r => srv.listen(0, r));
const BASE = `http://localhost:${srv.address().port}`;
const LOCK_HASH = (fs.readFileSync(path.join(DIST, 'index.html'), 'utf8').match(/"lock":\{[^}]*"hash":"([0-9a-f]+)"/) || [])[1];
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// fake Android lock (kept in localStorage so it survives a reload, like the phone's prefs)
const FAKE = () => {
  const ld = () => JSON.parse(localStorage.getItem('fake.lock') || '{"set":false,"pc":"","fails":0,"open":false,"locked":false,"bioOn":false,"bioNo":false,"after":30,"calls":[]}');
  const sv = L => localStorage.setItem('fake.lock', JSON.stringify(L));
  const cb = (id, ok, msg) => setTimeout(() => SRNativeCallback(id, { ok, msg }), 5);
  const ans = () => JSON.parse(localStorage.getItem('fake.bioAnswer') || '{"ok":true,"msg":""}');
  const lock = {
    lockInfo: () => { const L = ld(); return JSON.stringify({ set: L.set, open: L.open, locked: L.locked, fails: L.fails, blocked: L.fails >= 3, max: 3, wipe: false, newpc: false, after: L.after, bioAvail: true, bioOn: L.bioOn, bioNo: L.bioNo, bioNow: L.bioOn && L.fails < 3 }); },
    lockNow: () => { const L = ld(); L.locked = true; L.open = false; sv(L); setTimeout(() => SR.locked(), 5); },
    lockSetup: (id, pc) => { const L = ld(); Object.assign(L, { set: true, pc, open: true, locked: false }); sv(L); cb(id, true, JSON.stringify({ ok: true })); },
    lockTry: (id, input) => { const L = ld(); if (input === L.pc) { L.fails = 0; L.open = true; L.locked = false; sv(L); return cb(id, true, JSON.stringify({ ok: true, fails: 0, max: 3 })); } L.fails++; sv(L); cb(id, true, JSON.stringify({ ok: false, fails: L.fails, max: 3, blocked: L.fails >= 3 })); },
    lockBioOn: id => { const L = ld(); L.calls.push('bioOn'); const a = ans(); if (a.ok) { L.bioOn = true; L.bioNo = false; } sv(L); cb(id, a.ok, a.msg); },
    lockBioOff: () => { const L = ld(); L.calls.push('bioOff'); L.bioOn = false; L.bioNo = true; sv(L); },
    lockBioUnlock: id => { const L = ld(); L.calls.push('bioUnlock'); const a = ans(); if (a.ok) { L.open = true; L.locked = false; } sv(L); cb(id, a.ok, a.msg); },
    lockAfter: () => { }, lockWipeArm: () => { }, lockOff: () => { }, lockSetRecovery: () => '{"ok":true}', lockChange: (id) => cb(id, true, '{"ok":true}'), lockRecover: (id) => cb(id, false, '{}'),
  };
  let n; Object.defineProperty(window, 'SRNative', { configurable: true, get: () => n, set: v => { n = Object.assign(v, lock); } });
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
await ctx.addInitScript(FAKE);
const errs = [];
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(String(e)));
await p.goto(BASE + '/icon-32.png');
await p.evaluate(h => localStorage.setItem('sr.unlock', h), LOCK_HASH);
const L = () => p.evaluate(() => JSON.parse(localStorage.getItem('fake.lock')));
const ready = async (hash = '#/data') => { await p.goto(BASE + '/icon-32.png'); await p.goto(BASE + '/index.html' + hash); await p.waitForFunction(() => window.SRLock && document.querySelector('#view'), null, { timeout: 15000 }); await p.waitForTimeout(500); };
const shown = () => p.evaluate(() => { const l = document.getElementById('srAppLock'); return !!(l && !l.hidden); });

// 1. turning the lock on: fingerprint pre-ticked, one touch
await ready();
await p.click('#lkOn');
ok(await p.isChecked('#lkBioSet'), 'turning on: "Unlock with fingerprint" is ticked by default');
await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext'); await p.check('#lkRecOk'); await p.click('#lkDo');
await p.waitForTimeout(400);
let s = await L();
ok(s.set && s.bioOn && !s.bioNo && s.calls.includes('bioOn'), 'the lock is on with fingerprint after one touch');
ok(await p.isChecked('#lkBioSw'), 'Settings shows fingerprint unlock on');

// 2. lock screen asks for the fingerprint straight away; passcode is the fallback
await p.evaluate(() => { localStorage.setItem('fake.lock', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fake.lock')), { calls: [], locked: true, open: false }))); });
await ready('');
s = await L();
ok(s.calls.includes('bioUnlock') && !(await shown()), 'start: the fingerprint is asked straight away and opens the app');
await p.evaluate(() => { localStorage.setItem('fake.bioAnswer', '{"ok":false,"msg":"cancelled"}'); localStorage.setItem('fake.lock', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fake.lock')), { calls: [], locked: true, open: false }))); });
await ready('');
ok(await shown() && await p.$('#lkPc') && await p.$('#lkBio'), '"Use passcode" in the fingerprint prompt: the passcode field is there, and a "Use fingerprint" button');
await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(300);
ok(!(await shown()), 'the passcode opens as the fallback');

// 3. switching it off is kept
await ready();
await p.click('#lkBioSw'); await p.waitForTimeout(200);
s = await L();
ok(!s.bioOn && s.bioNo, 'switched off in Settings: remembered as the user\'s choice');
await p.evaluate(() => SRNative.lockNow()); await p.waitForTimeout(200);
await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(300);
ok(!(await shown()) && !(await L()).bioOn, 'next unlock with the passcode: no fingerprint question, it stays off');

// 4. a lock set up without fingerprint (1.7.0): asked once on the next unlock
await p.evaluate(() => { localStorage.setItem('fake.bioAnswer', '{"ok":true,"msg":""}'); localStorage.setItem('fake.lock', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fake.lock')), { bioOn: false, bioNo: false, calls: [], locked: true, open: false }))); });
await ready('');
await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(300);
ok(/Use fingerprint from now on\?/.test(await p.textContent('#srAppLock')), 'a 1.7.0 lock without fingerprint: "Use fingerprint from now on?" after the passcode');
await p.click('#lkBioNo'); await p.waitForTimeout(200);
s = await L();
ok(!(await shown()) && s.bioNo && !s.bioOn, '"No, passcode only" opens the app and is remembered');
await p.evaluate(() => SRNative.lockNow()); await p.waitForTimeout(200);
await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(300);
ok(!(await shown()), 'not asked a second time');
await p.evaluate(() => { localStorage.setItem('fake.lock', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('fake.lock')), { bioNo: false }))); SRNative.lockNow(); });
await p.waitForTimeout(200);
await p.fill('#lkPc', '246810'); await p.click('#lkGo'); await p.waitForTimeout(300);
await p.click('#lkBioYes'); await p.waitForTimeout(300);
s = await L();
ok(!(await shown()) && s.bioOn, '"Use fingerprint" turns it on with one touch and opens the app');

// 5. unticked when turning the lock on: passcode only, kept
await p.evaluate(() => localStorage.removeItem('fake.lock'));
await ready();
await p.click('#lkOn'); await p.uncheck('#lkBioSet');
await p.fill('#lkA', '246810'); await p.fill('#lkB', '246810'); await p.click('#lkNext'); await p.check('#lkRecOk'); await p.click('#lkDo');
await p.waitForTimeout(300);
s = await L();
ok(s.set && !s.bioOn && s.bioNo && !s.calls.includes('bioOn'), 'unticked when turning on: passcode only, no fingerprint prompt, remembered');

ok(errs.length === 0, 'no script errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
