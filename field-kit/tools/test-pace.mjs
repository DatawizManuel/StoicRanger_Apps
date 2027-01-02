// SR Field Kit 0.13.0 Pace count (remark #38): track filtering on a simulated zig-zag walk, runs and averages, outlier question,
// GPS recording with a fake native recorder (PaceRec.java), field card. Run: node field-kit/tools/test-pace.mjs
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

// ---------- simulated walk: zig-zag, known true length, GPS noise and a few wild jumps ----------
function walk(seed = 7) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const lat0 = 47.27, lon0 = 11.40, mLat = 111320, mLon = 111320 * Math.cos(lat0 * Math.PI / 180);
  const legs = []; let x = 0, y = 0, brg = 20;
  for (let i = 0; i < 24; i++) { brg += (i % 2 ? 70 : -70) + (rnd() - 0.5) * 20; const len = 15 + rnd() * 15; legs.push([x, y, x + len * Math.sin(brg * Math.PI / 180), y + len * Math.cos(brg * Math.PI / 180), len]); x = legs[i][2]; y = legs[i][3]; }
  const truth = legs.reduce((a, l) => a + l[4], 0), v = 1.3, fixes = []; let t = 1e12;
  const stand = (px, py, secs) => { for (let k = 0; k < secs; k++) { t += 1000; const acc = 4 + rnd() * 3; fixes.push([t, lat0 + (py + gauss() * acc * 0.6) / mLat, lon0 + (px + gauss() * acc * 0.6) / mLon, acc, 600, 0]); } };
  stand(0, 0, 20);                                           // waiting at the start
  for (const l of legs) { const n = Math.max(1, Math.round(l[4] / v)); for (let k = 1; k <= n; k++) { t += 1000; const px = l[0] + (l[2] - l[0]) * k / n, py = l[1] + (l[3] - l[1]) * k / n, acc = 4 + rnd() * 3;
    fixes.push([t, lat0 + (py + gauss() * acc * 0.6) / mLat, lon0 + (px + gauss() * acc * 0.6) / mLon, acc, 600, v]); } }
  stand(x, y, 20);                                           // standing at the end while typing
  for (const i of [40, 120, 200]) fixes[i] = [fixes[i][0], fixes[i][1] + 150 / mLat, fixes[i][2], 5, 600, v];     // wild jumps
  fixes.splice(90, 0, [fixes[89][0] + 500, fixes[89][1], fixes[89][2], 60, 600, v]);                               // a poor fix
  return { fixes, truth, straight: Math.hypot(x, y) };
}
const W = walk();

const BRIDGE = ({ db, fixes }) => {
  const S = window.__S = { db: db || '', rec: false, tempo: 'march', started: 0, fixes: [], printed: [], cleared: 0, perm: true };
  const track = () => JSON.stringify({ rec: S.rec, tempo: S.tempo, started: S.started, fixes: S.fixes });
  window.FKNative = {
    loadDb: () => S.db, loadDbBackup: () => '', saveDb: t => { S.db = t; return true; }, backupDb: () => true, isNight: () => false, appInfo: () => '{"version":"0.13.0","code":19}',
    keepScreenOn: () => {}, hasLocation: () => true, srStatus: () => '{"installed":false}', srCall: () => '{"error":"no-provider"}', syncGet: () => JSON.stringify({ mode: 'local' }), syncSet: () => true,
    print: (h, j) => S.printed.push([j, h]),
    paceStart: tempo => { if (!S.perm) { S.perm = true; return '{"ok":false,"msg":"permission"}'; } S.rec = true; S.tempo = tempo; S.started = Date.now(); S.fixes = []; return '{"ok":true,"msg":""}'; },
    paceTrack: () => track(), paceStop: () => { S.rec = false; S.fixes = fixes; return track(); }, paceClear: () => { S.cleared++; S.fixes = []; S.rec = false; },
  };
};
const browser = await chromium.launch();
async function page(init, hash = '') {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  await p.addInitScript(BRIDGE, init);
  await p.goto(URL0 + hash); await p.waitForTimeout(300);
  return p;
}
const vis = (p, sel) => p.$eval(sel, e => !e.hidden && e.offsetParent !== null).catch(() => false);

{
  const p = await page({ fixes: W.fixes });
  // maths
  const m = await p.evaluate(f => FKPace.measure(f, 'march'), W.fixes);
  const raw = await p.evaluate(f => { let s = 0; for (let i = 1; i < f.length; i++) s += FKPace.dist([f[i - 1][1], f[i - 1][2]], [f[i][1], f[i][2]]); return s; }, W.fixes);
  const err = Math.abs(m.m - W.truth) / W.truth;
  ok(err < 0.06, `zig-zag walk: measured ${m.m.toFixed(0)} m, true path ${W.truth.toFixed(0)} m (${(err * 100).toFixed(1)} % off; raw GPS sum ${raw.toFixed(0)} m, straight line ${W.straight.toFixed(0)} m)`);
  for (const sd of [11, 23, 41]) { const w = walk(sd), mm = await p.evaluate(f => FKPace.measure(f, 'march').m, w.fixes); ok(Math.abs(mm - w.truth) / w.truth < 0.06, `other walk (${sd}): ${mm.toFixed(0)} m vs ${w.truth.toFixed(0)} m`); }
  ok(m.dropped >= 4, 'wild jumps and the poor fix are dropped (' + m.dropped + ')');
  ok(await p.evaluate(() => Math.abs(FKPace.paceNo(64, 100) - 64) < 1e-9 && Math.abs(FKPace.paceNo(320, 500) - 64) < 1e-9), 'pace number = paces per 100 m');
  ok(await p.evaluate(() => { const s = FKPace.stats([{ paces: 64, m: 100 }, { paces: 66, m: 100 }, { paces: 90, m: 100, use: false }]); return s.n === 2 && s.all === 3 && s.avg === 65 && s.min === 64 && s.max === 66; }), 'average and spread count only the runs in use');
  ok(await p.evaluate(() => { const s = { n: 2, avg: 65 }; return !FKPace.outlier(66.9, s) && FKPace.outlier(72, s) && !FKPace.outlier(80, { n: 0 }); }), 'outlier: more than 10 % / 2 paces from the average; first run never');
  // home row and page
  ok(await vis(p, 'a.choice[href="#pace"]') && /No runs yet/.test(await p.textContent('#hPc')), 'home: Pace count row');
  await p.click('a.choice[href="#pace"]'); await p.waitForTimeout(100);
  ok(await p.$eval('#hTitle', e => e.textContent) === 'Pace count' && await vis(p, '#pcStart'), 'Pace count opens on "Record with GPS"');
  await p.selectOption('#pcRTempo', 'march'); await p.click('#pcStart'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => __S.rec && __S.tempo === 'march') && await vis(p, '#pcEnd'), 'Start: recording, live view with End');
  await p.evaluate(f => { __S.fixes = f.slice(0, 60); }, W.fixes); await p.waitForTimeout(1200);
  ok(/\d+ m/.test(await p.textContent('#pcD')) && /GPS fixes used/.test(await p.textContent('#pcQ')), 'live distance and GPS quality');
  await p.click('#pcEnd'); await p.waitForTimeout(100);
  ok(await vis(p, 'svg.pctrack') && Math.abs(+(await p.inputValue('#pcEM')) - W.truth) / W.truth < 0.06, 'End: track outline and the measured distance');
  await p.fill('#pcEP', String(Math.round(W.truth * 0.64))); await p.selectOption('#pcESlope', 'up1'); await p.selectOption('#pcEGround', 'veg');
  ok(/Pace number: 6\d\.\d/.test(await p.textContent('#pcEOut')), 'pace number shown while typing');
  await p.click('#pcESave'); await p.waitForTimeout(100);
  const d1 = await p.evaluate(() => FKStore.get('sr-pace').runs);
  ok(d1.length === 1 && d1[0].src === 'gps' && d1[0].slope === 'up1' && d1[0].ground === 'veg' && d1[0].tempo === 'march' && d1[0].track.length > 10 && d1[0].use, 'GPS run saved with terrain, tempo and outline');
  ok(await p.evaluate(() => __S.cleared) === 1 && await vis(p, '#pcList') && /Slightly uphill, heavy vegetation/.test(await p.textContent('#pcList')), 'track file cleared; My pace numbers shows the terrain');
  // by hand: same terrain, close → averaged; far → asked
  await p.click('[data-ptab="hand"]');
  await p.fill('#pcHM', '100'); await p.fill('#pcHP', '65'); await p.selectOption('#pcHSlope', 'up1'); await p.selectOption('#pcHGround', 'veg'); await p.selectOption('#pcHTempo', 'march');
  await p.click('#pcHSave'); await p.waitForTimeout(80);
  ok(await p.evaluate(() => FKStore.get('sr-pace').runs.length === 2), 'by hand: close to the average → saved without a question');
  await p.click('[data-ptab="hand"]');
  await p.fill('#pcHM', '100'); await p.fill('#pcHP', '80'); await p.selectOption('#pcHSlope', 'up1'); await p.selectOption('#pcHGround', 'veg');
  await p.click('#pcHSave'); await p.waitForTimeout(80);
  ok(await vis(p, '#pcUse') && /far from your average/.test(await p.textContent('#pcHAsk')), 'far from the average (80 vs ≈ 64.5): asks whether to use it');
  await p.click('#pcSkip'); await p.waitForTimeout(80);
  const runs = await p.evaluate(() => FKStore.get('sr-pace').runs);
  ok(runs.length === 3 && runs.filter(r => r.use === false).length === 1, '"Keep it out of the average": saved, marked as not used');
  const row = await p.textContent('.pcrow');
  ok(/2 of 3/.test(row) && /6[45]\.\d/.test(row), 'table: average of the 2 runs in use, "2 of 3" runs: ' + row.replace(/\s+/g, ' '));
  ok(await p.$$eval('.pcrun', e => e.length) === 3, 'the row of the new run is open: its runs');
  await p.click('.pcrow'); await p.waitForTimeout(30); ok(await p.$$eval('.pcrun', e => e.length) === 0, 'tap the row: closes'); await p.click('.pcrow'); await p.waitForTimeout(30);
  await p.click('[data-tr]'); ok(await vis(p, '.pctr svg'), 'a GPS run shows its track outline');
  await p.click('.pcrun.out [data-use]'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => FKStore.get('sr-pace').runs.every(r => r.use !== false)), 'a left-out run can be taken into the average again');
  await p.click('.pcrow'); await p.waitForTimeout(30); await p.click('.pcrow'); await p.waitForTimeout(30);
  await p.click('.pcrun [data-del]'); await p.click('#pcDelYes'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => FKStore.get('sr-pace').runs.length === 2), 'delete asks first, then removes the run');
  // another terrain + tempo
  await p.click('[data-ptab="hand"]');
  await p.fill('#pcHM', '200'); await p.fill('#pcHP', '118'); await p.selectOption('#pcHSlope', 'flat'); await p.selectOption('#pcHGround', 'track'); await p.selectOption('#pcHTempo', 'run');
  await p.click('#pcHSave'); await p.waitForTimeout(80);
  ok(await p.$$eval('.pcrow', e => e.length) === 2 && /Running/.test(await p.textContent('#pcList')), 'tempo is its own variable: a second row for even, good track, running');
  // field card
  const front = await p.evaluate(() => FKPace.cardFace('f')), back = await p.evaluate(() => FKPace.cardFace('b'));
  ok(/Up, veg\./.test(front) && /Even, track/.test(front) && /59\.0/.test(front) && /Distance = paces/.test(back), 'field card front: my numbers; back: how to use them');
  await p.click('#pcPrint'); await p.waitForTimeout(300);
  const pr = await p.evaluate(() => __S.printed);
  ok(pr.length === 1 && /My pace numbers/.test(pr[0][0]) && /59\.0/.test(pr[0][1]), 'Print field card: only this card, with the numbers');
  await p.click('#pcCard'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => location.hash) === '#cards' && /My pace numbers/.test(await p.textContent('#preview')) && await p.$eval('#preview', e => e.classList.contains('open')), 'Show field card: opens it in Field cards');
  ok(await p.evaluate(() => FK.back()) === true && !(await p.$eval('#preview', e => e.classList.contains('open'))), 'Back closes the card viewer first');
  await p.evaluate(() => { location.hash = '#home'; }); await p.waitForTimeout(80);
  ok(/2 pace numbers · 3 runs/.test(await p.textContent('#hPc')), 'home row counts numbers and runs');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{   // app closed after End, before Save: the run is offered again, nothing lost
  const p = await page({ fixes: W.fixes }, '#pace');
  await p.evaluate(f => { __S.fixes = f; __S.rec = false; __S.started = Date.now() - 600000; FKPace.render(); }, W.fixes); await p.waitForTimeout(80);
  ok(await vis(p, '#pcESave') && await vis(p, 'svg.pctrack'), 'an ended, unsaved recording is offered again after a restart');
  await p.click('#pcEDrop'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __S.cleared === 1) && await vis(p, '#pcStart'), 'Discard clears it');
  await p.evaluate(() => { __S.perm = false; }); await p.click('#pcStart'); await p.waitForTimeout(50);
  ok(/Allow location/.test(await p.textContent('#pcRMsg')) && await p.evaluate(() => !__S.rec), 'no location permission yet: says so, nothing recorded');
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
