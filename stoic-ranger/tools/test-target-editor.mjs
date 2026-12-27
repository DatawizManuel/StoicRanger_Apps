#!/usr/bin/env node
/* Score a target, photo editor (remark #29, 1.6.0). Runs gun/index.html#/analyse/target in headless Chromium
   (web path, no native bridge) on the demo photo and checks:
   1. a tap right next to an existing marker adds a new hole (overlapping holes; before 1.6.0 it removed the marker),
   2. a tap on a marker selects it; "+ Another shot here" makes it ×2; "One shot less" and "Remove hole" work,
   3. a long press on a marker adds another shot through the same hole,
   4. dragging a marker moves it,
   5. "Shots fired" warns while markers ≠ shots and says so when they match,
   6. sending gives one hit per shot (a ×2 hole = two hits at the same spot) and Rounds fired = Shots fired,
   7. the BDS / Krüger Nr. 9 target is offered, and an older database gets it once (a deleted one does not come back).
   Usage: node stoic-ranger/tools/test-target-editor.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const WWW = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../app/src/main/assets/www');
const ORIGIN = 'https://sr.test';
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.jpg': 'image/jpeg' };
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, hasTouch: false });
ctx.__serve = r => {
  const u = new URL(r.request().url()); let f = path.join(WWW, decodeURIComponent(u.pathname));
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' });
};
await ctx.route(ORIGIN + '/**', r => ctx.__serve(r));
const page = await ctx.newPage();
// served raw (no Android shell, no web start-up): sr/hub.js finds no native side; those two messages are expected here
const errs = [], NO_SHELL = /reading '(xlsxInfo|takeLinkInbox)'/;
page.on('pageerror', e => { if (!NO_SHELL.test(e.message)) errs.push(e.message); });

// 7b. an older database (schema 5, from 1.5.0) without the new target gets it once
await page.goto(ORIGIN + '/gun/index.html');
await page.waitForFunction(() => window.RB && RB.db);
const old = await page.evaluate(() => { const d = JSON.parse(JSON.stringify(RB.db)); d.targets = d.targets.filter(t => t.id !== 'T-BDS9'); delete d.settings.targetsAdded160; return d; });
await page.evaluate(d => { localStorage.setItem('rb.db', JSON.stringify(d)); }, old);
await page.reload(); await page.waitForFunction(() => window.RB && RB.db);
ok(await page.evaluate(() => RB.db.targets.filter(t => t.id === 'T-BDS9').length === 1 && RB.db.settings.targetsAdded160 === true), 'a 1.5.0 database gets the BDS / Krüger Nr. 9 target once');
ok(await page.evaluate(() => { const t = RB.target('T-BDS9'); return t.d10 === 50 && t.w === 25 && t.rings === 10; }), 'BDS / Krüger Nr. 9: 10-ring Ø 50 mm, 25 mm per ring, 10 rings');
await page.evaluate(() => { RB.db.targets = RB.db.targets.filter(t => t.id !== 'T-BDS9'); RB.save(true); });
await page.reload(); await page.waitForFunction(() => window.RB && RB.db);
ok(await page.evaluate(() => !RB.db.targets.some(t => t.id === 'T-BDS9')), 'a deleted BDS target does not come back at the next start');
await page.close();
const ctx2 = await browser.newContext({ viewport: { width: 420, height: 900 } });
await ctx2.route(ORIGIN + '/**', r => ctx.__serve(r));
const page2 = await ctx2.newPage(); page2.on('pageerror', e => { if (!NO_SHELL.test(e.message)) errs.push(e.message); });
await page2.goto(ORIGIN + '/gun/index.html#/analyse/target');
const P = page2;
await P.waitForFunction(() => window.RB && RB.db);
ok(await P.evaluate(() => RB.db.targets.some(t => t.id === 'T-BDS9')), 'a new install has the BDS target');

await P.waitForSelector('#tP');
ok(await P.$eval('#tP', s => [...s.options].some(o => o.value === 'T-BDS9' && /Krüger Nr\. 9/.test(o.textContent))), 'Score a target offers "BDS / Krüger Nr. 9"');
await P.selectOption('#tP', 'T-ISSF300');
await P.fill('#tBd', '7.8'); await P.dispatchEvent('#tBd', 'change');
await P.click('#tDemo');
await P.waitForSelector('#tEd canvas:not([hidden])');
await P.waitForTimeout(300);

// photo pixel → page point
const cv = await P.$('#tEd canvas');
const pt = async (px, py) => { await P.evaluate(([px, py]) => { const c = document.querySelector('#tEd canvas'), r = c.getBoundingClientRect(), y = r.top + py * r.height / c.height; window.scrollBy(0, y - innerHeight / 2); const box = c.parentElement, r2 = c.getBoundingClientRect(), b2 = box.getBoundingClientRect(); box.scrollLeft += (r2.left + px * r2.width / c.width) - (b2.left + b2.width / 2); box.scrollTop += (r2.top + py * r2.height / c.height) - (b2.top + b2.height / 2); const r3 = c.getBoundingClientRect(); window.scrollBy(0, r3.top + py * r3.height / c.height - innerHeight / 2); }, [px, py]); const b = await cv.boundingBox(); const W = await P.evaluate(() => document.querySelector('#tEd canvas').width); const k = b.width / W; return { x: b.x + px * k, y: b.y + py * k }; };
const tap = async (px, py) => { const p = await pt(px, py); await P.mouse.click(p.x, p.y); await P.waitForTimeout(40); };
// demo photo: 1400 px, centre (712, 690), ring 1 radius 600 px
await tap(712, 690);
await tap(712 + 600, 690);
const holes = () => P.evaluate(() => window.__E ? window.__E.hits.map(h => ({ px: Math.round(h.px), py: Math.round(h.py), n: h.n || 1 })) : null);
const st = () => P.evaluate(() => { const c = document.querySelector('#tCount'); return { count: c.hidden ? '' : c.textContent, err: c.classList.contains('err'), sel: !document.querySelector('[data-sel]').hidden }; });
// read the editor's state through the canvas overlay: count markers via the message line + sent hits; expose E for the test
await P.evaluate(() => { });
// hole radius at this scale: 7.8/2 mm × 600/525 px/mm ≈ 4.5 px; old remove radius 1.8 × 4.5 ≈ 8 px (or 14 css px)
await P.selectOption('#tEd [data-z]', '4'); await P.waitForTimeout(100);   // zoomed in, as the steps say for touching holes
await tap(500, 500);
await tap(509, 500);                      // 9 px away, overlapping holes: must add, not remove
const sendHits = async () => { await P.evaluate(() => { window.__sent = null; }); };
const marks = async () => P.evaluate(() => (document.querySelector('#tRes .v') || {}).textContent || '');
ok(/^2 ·/.test((await marks()).trim()), 'a tap next to an existing marker adds a second (overlapping) hole: ' + (await marks()).trim());
await P.fill('#tShots', '4'); await P.dispatchEvent('#tShots', 'input');
let s = await st();
ok(s.err && /2 of 4 shots marked: 2 missing/.test(s.count), 'Shots fired 4, 2 marked: warns 2 missing');
// tap on the first marker = select
await tap(500, 500);
s = await st(); ok(s.sel, 'a tap on a marker selects it (bar shown)');
await P.click('[data-act="more"]');
ok(/^3 ·/.test((await marks()).trim()), '"+ Another shot here" counts that hole twice');
ok(/Hole 1: 2 shots/.test(await P.textContent('[data-seltxt]')), 'the bar says "Hole 1: 2 shots"');
await P.click('[data-act="less"]');
ok(/^2 ·/.test((await marks()).trim()), '"One shot less" takes it back to one');
await P.click('[data-act="more"]');
await P.click('[data-act="done"]');
s = await st(); ok(!s.sel, '"Done" closes the bar');
// long press on the second marker
const p2 = await pt(509, 500);
await P.mouse.move(p2.x, p2.y); await P.mouse.down(); await P.waitForTimeout(800); await P.mouse.up(); await P.waitForTimeout(50);
s = await st();
ok(!s.err && /4 of 4 shots marked/.test(s.count), 'a long press adds another shot through that hole; 4 of 4 marked: ' + s.count);
// drag the second marker
const p2b = await pt(509, 500), kk = (await cv.boundingBox()).width / 1400, p3 = { x: p2b.x + 51 * kk, y: p2b.y + 40 * kk };
await P.mouse.move(p2b.x, p2b.y); await P.mouse.down();
await P.mouse.move((p2b.x + p3.x) / 2, (p2b.y + p3.y) / 2, { steps: 4 }); await P.mouse.move(p3.x, p3.y, { steps: 4 }); await P.mouse.up(); await P.waitForTimeout(50);
// add a third hole, then remove it with the bar
await tap(800, 800);
s = await st(); ok(s.err && /5 shots marked but only 4 fired: 1 too many/.test(s.count), 'one marker too many: warns');
await tap(800, 800); await P.click('[data-act="del"]');
s = await st(); ok(!s.err && /4 of 4/.test(s.count), '"Remove hole" removes it');
// send
await P.click('#tSend');
await P.waitForFunction(() => /#\/sheet\//.test(location.hash));
const sheet = await P.evaluate(() => { const id = decodeURIComponent(location.hash.split('/')[2]); return RB.sheetById(id); });
ok(sheet.hits.length === 4, 'sent: 4 hits (one per shot)');
const key = h => h.x + ',' + h.y, cnt = {}; sheet.hits.forEach(h => { cnt[key(h)] = (cnt[key(h)] || 0) + 1; });
ok(Object.values(cnt).sort().join() === '2,2', 'each ×2 hole gives two hits at the same spot');
const moved = sheet.hits.filter(h => h.x > 0 && h.y < 0 ? false : true);
const xs = [...new Set(sheet.hits.map(h => h.x))].sort((a, b) => a - b);
// marker 2 was dragged from (509,500) to (560,540): 51 px right, 40 px down ≈ 44.6 mm right, 35 mm down of where it was
const mm = await P.evaluate(() => RB.ringR(1, RB.tgtOf({ preset: 'T-ISSF300' })) / 600);
ok(xs.length === 2 && Math.abs(xs[1] - xs[0] - 60 * mm) < 6 * mm, `the dragged marker moved (x apart ${xs.length === 2 ? (xs[1] - xs[0]).toFixed(1) : '?'} mm, expected ≈ ${(60 * mm).toFixed(1)})`);
ok(sheet.rounds === '4', 'Rounds fired on the sheet = Shots fired (4)');
ok(!errs.length, 'no script errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exit(fails ? 1 : 0);
