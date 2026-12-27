#!/usr/bin/env node
/* Checks lockcore.js (the app lock without Electron): passcode rules, key copies under passcode and recovery key,
   attempts counted first, 3 wrong = blocked, "00" wipe only when armed and only with the correct passcode.
   Usage: node dashboard/tools/test-lock.mjs */
import path from 'node:path'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'lockcore.js'));
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

ok(C.checkNewPasscode('12345') !== null, 'too short refused');
ok(C.checkNewPasscode('001234') !== null, 'starting with 00 refused');
ok(C.checkNewPasscode('x'.repeat(65)) !== null, 'too long refused');
ok(C.checkNewPasscode('246810') === null, '6 digits accepted');
const rec = C.newRecoveryKey();
ok(/^([A-HJ-NP-Z2-9]{4}-){5}[A-HJ-NP-Z2-9]{4}$/.test(rec), 'recovery key 24 characters in groups of 4: ' + rec);
ok(C.recoveryBytes(rec.toLowerCase().replace(/-/g, ' ')).equals(C.recoveryBytes(rec)), 'recovery key typed in lower case with spaces');
ok(C.recoveryBytes('ABC') === null, 'short recovery key refused');

const k = C.newKey();
const pcBlob = await C.wrapPasscode(k, '246810');
ok(JSON.parse(pcBlob).i === 600000, 'PBKDF2 600,000 rounds');
ok((await C.unwrapPasscode(pcBlob, '246810')).equals(k), 'right passcode gives the key');
ok(await C.unwrapPasscode(pcBlob, '246811') === null, 'wrong passcode gives nothing');
const rkBlob = C.wrapRecovery(k, C.recoveryBytes(rec));
ok(C.unwrapRecovery(rkBlob, C.recoveryBytes(rec)).equals(k), 'recovery key gives the key');
ok(C.unwrapRecovery(rkBlob, C.recoveryBytes(C.newRecoveryKey())) === null, 'other recovery key gives nothing');
ok(!pcBlob.includes(k.toString('base64')), 'the key is not stored in the clear');

const mk = (wipe) => { const s = { f: 0, saves: 0 }; return Object.assign(s, { fails: () => s.f, setFails: n => { s.f = n; s.saves++; }, wipeArmed: () => wipe, pcBlob: () => pcBlob }); };
let s = mk(false), r;
r = await C.attempt(s, '111111', true); ok(r.code === C.WRONG && r.fails === 1, '1st wrong');
r = await C.attempt(s, '246810', true); ok(r.code === C.OK && s.f === 0, 'right one resets the count');
for (let i = 0; i < 2; i++) await C.attempt(s, 'nope00', true);
r = await C.attempt(s, 'nope01', true); ok(r.code === C.BLOCKED && s.f === 3, '3rd wrong blocks');
r = await C.attempt(s, '246810', true); ok(r.code === C.BLOCKED, 'blocked: even the right passcode does not open');
s = mk(false); r = await C.attempt(s, '00246810', true); ok(r.code === C.WRONG, '"00"+passcode without armed wipe is just wrong');
s = mk(true); r = await C.attempt(s, '00246810', false); ok(r.code === C.WRONG, '"00"+passcode in Settings confirmations never wipes');
s = mk(true); r = await C.attempt(s, '00111111', true); ok(r.code === C.WRONG, '"00"+wrong passcode does not wipe');
s = mk(true); r = await C.attempt(s, '00246810', true); ok(r.code === C.WIPE, '"00"+right passcode wipes when armed');
s = mk(true); r = await C.attempt(s, '246810', true); ok(r.code === C.OK, 'armed wipe: the passcode alone still opens');
// counted first: the count is saved before the (slow) check
s = mk(false); const p = C.attempt(s, '999999', true); ok(s.f === 1 && s.saves === 1, 'attempt counted before the check'); await p;

console.log(fails ? `${fails} FAILED` : 'all lock tests passed');
process.exit(fails ? 1 : 0);
