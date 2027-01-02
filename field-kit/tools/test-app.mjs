// SR Field Kit web layer tests (no phone needed): node field-kit/tools/test-app.mjs
// Serves app/src/main/assets/www, opens it in Chromium (phone size) and checks routes, solver, MGRS, units, link, data.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const WWW = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.pdf': 'application/pdf', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
// optional: FK_TEST_MAPS=<dir with test.pmtiles, test-terrain.pmtiles> (map-manager/tools/make-test-maps.mjs) adds the map drawing test
const MAPS = process.env.FK_TEST_MAPS || '';
const srv = createServer(async (q, r) => { try { const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname);
  if (p.startsWith('/maps/')) { const b = await readFile(join(MAPS, p.slice(6).replace(/[\\/]/g, ''))); const o = +u.searchParams.get('o'), l = +u.searchParams.get('l'); r.writeHead(200); return r.end(b.subarray(o, o + l)); } const b = await readFile(join(WWW, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, ok));
const URL0 = `http://127.0.0.1:${srv.address().port}/index.html`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// Fake Android bridge, so the same page runs as on the phone
const BRIDGE = ({ db, installed, srJson }) => {
  const state = { db, bak: '', backups: [], saved: 0, printed: [], assets: [] };
  window.__bridge = state;
  window.FKNative = {
    loadDb: () => state.db, loadDbBackup: () => state.bak,
    saveDb: t => { state.bak = state.db; state.db = t; state.saved++; return true; },
    backupDb: n => { state.backups.push(n); return true; },
    isNight: () => false, appInfo: () => JSON.stringify({ version: '0.1.0', code: 1 }),
    keepScreenOn: () => {}, hasLocation: () => false, openAppSettings: () => {},
    srStatus: () => JSON.stringify({ installed, version: installed ? '1.2.0' : undefined }),
    srCall: () => srJson, print: (h, j) => state.printed.push(j), printAsset: (p, j) => state.assets.push(['print', p]), shareAsset: (p) => state.assets.push(['share', p]),
    saveFile: (name, mime, b64, cb) => { let text; try { text = decodeURIComponent(escape(atob(b64))); } catch (e) { text = atob(b64); } state.files.push({ name, mime, text }); setTimeout(() => FKNativeCallback(cb, { ok: true, msg: name }), 5); },
    // 0.6.0: Drop & wind PDF export (#19)
    sharePdf: (b64, name) => state.pdfs.push(['share', name, atob(b64)]), printPdf: (b64, name, paper) => state.pdfs.push(['print', name, atob(b64), paper]),
    // 0.3.0: Nextcloud (fake server in state.nc), maps, file picker, sensors, flashlight
    syncGet: () => JSON.stringify({ mode: 'nextcloud', url: 'https://cloud.example.com', user: 'u', folder: '/Stoic Ranger/', hasPassword: true }), syncSet: () => true,
    ncRequest: (m, path, b64, ifm, depth, cb) => { state.calls.push(m + ' ' + path); const f = state.nc[m + ' ' + path]; const res = f ? { status: f[0], body: btoa(unescape(encodeURIComponent(f[1] || ''))) } : { status: m === 'MKCOL' ? 405 : m === 'PUT' ? 201 : 404, body: '' }; if (m === 'PUT') state.nc['GET ' + path] = [200, decodeURIComponent(escape(atob(b64)))]; setTimeout(() => FKNativeCallback(cb, res), 5); },
    mapList: () => JSON.stringify(state.maps), mapFree: () => 5e9, mapDelete: n => { state.maps = state.maps.filter(f => f.name !== n); return true; },
    netState: () => JSON.stringify({ online: true, wifi: state.wifi }),
    mapDownload: (path, name, sha, size, id) => { state.calls.push('DL ' + path); setTimeout(() => FKMapProgress(id, size / 2, size, 'run', ''), 5); setTimeout(() => { state.maps = state.maps.filter(f => f.name !== name).concat([{ name, bytes: size }]); FKMapProgress(id, 0, 0, 'done', ''); }, 15); },
    mapCancel: () => {}, pickFile: (kind, cb) => setTimeout(() => FKNativeCallback(cb, state.pick), 5),
    sensors: cb => setTimeout(() => FKNativeCallback(cb, { ok: true, msg: JSON.stringify(state.sensors) }), 5),
    hasTorch: () => true, torch: on => { state.torch.push(on); return true; }, setBrightness: f => state.bright.push(f),
    // 0.4.0: flashlight sequence runs in the app (#11), maps in parts (#13)
    signal: (pattern, unitMs, repeat, id) => { state.signals.push({ pattern: JSON.parse(pattern), unitMs, repeat, id }); state.torch.push(true); setTimeout(() => FKSignal(id, 0, 'run'), 5); return true; },
    signalStop: () => { state.signalStops++; state.torch.push(false); },
    mapDownloadParts: (folder, name, parts, sha, size, id) => { state.calls.push('DLP ' + folder + ' ' + name + ' ' + JSON.parse(parts).map(p => p.file).join(',')); setTimeout(() => FKMapProgress(id, size / 2, size, 'run', ''), 5); setTimeout(() => { state.maps = state.maps.filter(f => f.name !== name).concat([{ name, bytes: size }]); FKMapProgress(id, 0, 0, 'done', ''); }, 15); },
  };
  Object.assign(state, { pdfs: [], files: [], calls: [], nc: {}, maps: [], wifi: true, pick: { ok: false, msg: 'cancelled' }, sensors: { hasPressure: true, hasTemp: false, pressure: 950 }, torch: [], bright: [], signals: [], signalStops: 0 });
};
const SR = JSON.stringify({ weapons: [{ id: 'W1', name: 'Test rifle', caliber: '6.5 Creedmoor', sightHeightMm: 52, zeroM: 100, scopeUnit: 'mrad', clickValue: 0.1 }],
  munitions: [{ id: 'M1', name: 'Test 140', caliber: '6.5 Creedmoor', bulletWeightG: 9.07, bcG1: 0.646, bcG7: 0.326, nominalV0: 823 }], v0: { 'W1|M1': { v: 820, n: 6 } } });

const browser = await chromium.launch();
async function page(opts, hash = '') {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error') p.errors.push(m.text()); });
  if (opts) await p.addInitScript(BRIDGE, opts);
  await p.goto(URL0 + hash); await p.waitForTimeout(300);
  return p;
}

// 1. routes, header, no errors
{
  const p = await page({ db: '', installed: false, srJson: '{"error":"no-provider"}' });
  for (const [h, t] of [['home', 'SR Field Kit'], ['shoot', 'Shooting helpers'], ['pace', 'Pace count'], ['breathe', 'Breathe'], ['cards', 'Field cards'], ['print', 'Printables']]) {
    await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForTimeout(80);
    ok(await p.$eval('#hTitle', e => e.textContent) === t && await p.$eval('#v-' + h, e => !e.hidden), 'route #' + h);
  }
  await p.evaluate(() => { location.hash = '#nav'; }); await p.waitForTimeout(80);
  ok(await p.$eval('#v-home', e => !e.hidden) && !(await p.$('#v-nav')) && !(await p.$('a.choice[href="#nav"]')), '0.12.0 (#36): no Navigate page or home row; #nav opens home');
  ok(await p.$eval('#reconAsk', e => e.hidden), 'no hand-over card without Navigate data');
  ok(await p.evaluate(() => document.querySelectorAll('#cardGrid .fcard').length) === 31, '31 field cards (incl. DOPE and My pace numbers)');
  ok(await p.$eval('#srLink', e => e.hidden), 'no link box without Stoic Ranger');
  // phone Back (remark #1): last page, then home, then "press again" before closing
  await p.evaluate(() => { location.hash = '#home'; }); await p.waitForTimeout(50);
  for (const h of ['shoot', 'breathe', 'cards']) { await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForTimeout(50); }
  const step = async () => { const r = await p.evaluate(() => FK.back()); await p.waitForTimeout(50); return [r, await p.evaluate(() => location.hash)]; };
  ok(JSON.stringify(await step()) === '[true,"#breathe"]', 'Back: Field cards → Breathe (last page)');
  ok(JSON.stringify(await step()) === '[true,"#shoot"]', 'Back: Breathe → Shooting helpers');
  ok(JSON.stringify(await step()) === '[true,"#home"]', 'Back: Shooting helpers → home');
  const r1 = await step(); ok(r1[0] === true && !(await p.$eval('#toast', e => e.hidden)), 'Back on home: "Press back again to close", app stays open');
  ok((await step())[0] === false, 'second Back on home within 2 s closes the app');
  await p.evaluate(() => { location.hash = '#cards'; }); await p.waitForTimeout(50);
  await p.click('#cardGrid .fcard'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => FK.back()) === true && await p.evaluate(() => location.hash) === '#cards' && !(await p.$eval('#preview', e => e.classList.contains('open'))), 'Back closes the card viewer first');
  await p.click('#aboutBtn'); ok(await p.evaluate(() => FK.back()) === true && await p.$eval('#about', e => e.hidden), 'Back closes About first');
  // solver vs Stoic Ranger dope (ballistics.js directly)
  const r = await p.evaluate(() => { const a = RB.air({ temp: 15, alt: 0 }); const d = RB.dope({ v0: 820, bc: 0.326, model: 'G7', sightMm: 52, zeroM: 100, air: a, maxM: 1000, stepM: 100, windMs: 0, massG: 9.07 }); return d.rows.find(x => x.x === 100); });
  ok(Math.abs(r.elevMrad) < 0.05, 'solver: zero at 100 m');
  const t = await p.evaluate(() => window.__solve({ model: 'G7', bc: 0.326, mv: 820, sh: 5.2, zero: 100, wind: 3.6, clock: 3, alt: 0, temp: 15, max: 600, step: 100, mass: 9.07 }).find(x => Math.round(x.R) === 600));
  ok(t && t.drift * 10 / t.R > 0.2 && t.drift * 10 / t.R < 0.35, 'solver: 1 m/s wind at 600 m ≈ 0.27 mrad (got ' + (t && (t.drift * 10 / t.R).toFixed(3)) + ')');
  // units round-trip
  await p.evaluate(() => { location.hash = '#shoot'; });
  const before = await p.$eval('#bZero', e => e.value);
  await p.click('#aboutBtn'); await p.click('[data-u="imp"]'); const yd = await p.$eval('#bZero', e => e.value); await p.click('[data-u="metric"]');
  ok(yd === '109' && await p.$eval('#bZero', e => e.value) === before, 'units: 100 m → 109 yd → 100 m');
  await p.click('#aboutClose');
  // printables call the bridge
  await p.evaluate(() => { location.hash = '#print'; }); await p.click('[data-print="range-card-A5.pdf"]'); await p.click('[data-share="datasheet-blank.pdf"]');
  ok(JSON.stringify(await p.evaluate(() => __bridge.assets)) === JSON.stringify([['print', 'www/printables/range-card-A5.pdf'], ['share', 'www/printables/datasheet-blank.pdf']]), 'printables: print and share via the app');
  await p.click('#wsOpen'); await p.click('#wsPrint');
  ok((await p.evaluate(() => __bridge.printed)).length === 1, 'wind cheat sheet prints');
  ok(p.errors.length === 0, 'no console errors ' + p.errors.join(' | '));
  await p.context().close();
}
// 2. link with Stoic Ranger: consent first, then values
{
  const p = await page({ db: '', installed: true, srJson: SR }, '#shoot');
  ok(!(await p.$eval('#srLink', e => e.hidden)), 'link box shown when Stoic Ranger is installed');
  const mv0 = await p.$eval('#bMV', e => e.value);
  await p.click('#lkAsk'); ok(await p.$eval('#bMV', e => e.value) === mv0, 'nothing read before Allow');
  await p.click('#lkYes'); await p.waitForTimeout(50);
  ok(await p.$eval('#bMV', e => e.value) === '820' && await p.$eval('#bModel', e => e.value) === 'G7' && await p.$eval('#bBC', e => e.value) === '0.326', 'Allow fills V0 820 (measured), G7 0.326');
  await p.evaluate(() => { location.hash = '#print'; });
  ok(await p.$$eval('#wsSrc option', o => o.map(x => x.textContent).includes('Test rifle · Test 140')), 'wind cheat sheet offers the linked gun and load');
  await p.evaluate(() => { location.hash = '#shoot'; }); await p.click('#lkOff');
  ok(await p.$eval('#srLink', e => e.textContent.includes('Stoic Ranger is on this phone')), 'Unlink');
  await p.click('#lkDis'); ok(await p.$eval('#srLink', e => e.hidden), 'Dismiss hides the box');
  await p.click('#aboutBtn'); await p.check('#setLink'); ok(!(await p.$eval('#srLink', e => e.hidden)), 'Settings brings it back');
  ok(p.errors.length === 0, 'no console errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  const p = await page({ db: JSON.stringify({ app: 'sr-field-kit', format: 1, data: { link: { linked: true } } }), installed: true, srJson: '{"error":"no-provider"}' }, '#shoot');
  ok(await p.$eval('#srLink', e => e.textContent.includes("can't share its data yet")), 'older Stoic Ranger: clear message');
  await p.context().close();
}
// 2b. 0.6.0: database / own load toggle (#18), trajectory graph (#20), PDF export (#19)
{
  const p = await page({ db: JSON.stringify({ app: 'sr-field-kit', format: 1, data: { link: { linked: true } } }), installed: true, srJson: SR }, '#shoot');
  ok(await p.$$eval('#srLink [data-mode]', b => b.map(x => x.textContent + ':' + x.getAttribute('aria-pressed')).join()) === 'From my database:true,Own load:false', '#18 toggle shown, database first');
  ok(await p.$eval('#bPre', e => e.closest('.field').hidden) && await p.$eval('#bBC', e => e.disabled) && await p.$eval('#bMV', e => e.disabled && e.value === '820'), '#18 database: no Load list, values locked (V0 820 from SR)');
  ok(!(await p.$eval('#dwGraph', e => e.hidden)), '#20 graph shown below the table');
  const zl = await p.$$eval('#dwMain .tzl', t => t.map(x => x.textContent));
  ok(zl.some(t => /^Zero 100 m · 0 cm$/.test(t)) && zl.length === 2, '#20 both crossings marked, zero labelled: ' + zl.join(' / '));
  const dots = await p.$$eval('#dwMain .tv', t => t.map(x => x.textContent));
  ok(dots.length === 7 && dots.every(t => /^-\d+$/.test(t)), '#20 drop value at every 100 m dot (200-800 m): ' + dots.join(' '));
  ok(await p.$$eval('#dwZoom .tv', t => t.length) >= 4 && await p.$eval('#dwZoom', e => e.textContent.includes('Sight height 5.2 cm')), '#20 close range: height every 25 m and sight height');
  // own load keeps its own values
  await p.click('[data-mode="own"]'); await p.waitForTimeout(50);
  ok(!(await p.$eval('#bPre', e => e.closest('.field').hidden)) && !(await p.$eval('#bBC', e => e.disabled)), '#18 own load: presets and fields free');
  await p.fill('#bBC', '0.222'); await p.dispatchEvent('#bBC', 'input');
  await p.click('[data-mode="db"]'); await p.waitForTimeout(50);
  ok(await p.$eval('#bBC', e => e.value) === '0.326' && await p.$eval('#bBC', e => e.disabled), '#18 back to database: SR values again');
  await p.click('[data-mode="own"]'); await p.waitForTimeout(50);
  ok(await p.$eval('#bBC', e => e.value) === '0.222', '#18 own load remembered its own BC');
  await p.click('[data-mode="db"]'); await p.waitForTimeout(50);
  // PDF export
  for (const s of ['A4', 'A5', 'A6']) {
    const t = await p.evaluate(s => { const u = __dwPdf(s); return String.fromCharCode.apply(null, u.subarray(0, 400)) + '|' + String.fromCharCode.apply(null, u.subarray(u.length - 40)) + '|' + u.length; }, s);
    const box = { A4: '595.28 841.89', A5: '419.53 595.28', A6: '297.64 419.53' }[s];
    ok(t.startsWith('%PDF-1.4') && t.includes('/MediaBox [0 0 ' + box + ']') && t.includes('%%EOF'), '#19 PDF ' + s + ' (' + t.split('|')[2] + ' bytes)');
  }
  const a6 = await p.evaluate(() => { const u = __dwPdf('A6'); let s = ''; for (const c of u) s += String.fromCharCode(c); return s; });
  ok(a6.includes('(DOPE CARD)') && a6.includes('(Zero 100 m \\267 0 cm)') && a6.includes('(Tikka') === false && a6.includes('(Test rifle \\267 Test 140)'), '#19 A6 dope card has title and crossings');
  await p.click('#dwPaper [data-p="A6"]'); await p.click('#dwSave'); await p.waitForTimeout(50);
  const f = await p.evaluate(() => __bridge.files.slice(-1)[0]);
  ok(f && f.mime === 'application/pdf' && /^SR-dope-card-A6-Test-rifle-Test-140-\d{4}-\d\d-\d\d\.pdf$/.test(f.name) && f.text.startsWith('%PDF'), '#19 Save PDF: ' + (f && f.name));
  ok(await p.$eval('#dwMsg', e => e.textContent.startsWith('Saved')), '#19 save confirmed');
  await p.click('#dwShare'); await p.click('#dwPaper [data-p="A5"]'); await p.click('#dwPrint');
  const pd = await p.evaluate(() => __bridge.pdfs.map(x => x[0] + ':' + x[1].slice(0, 22) + ':' + (x[3] || '') + ':' + x[2].slice(0, 5)));
  ok(pd.length === 2 && pd[0].startsWith('share:SR-dope-card-A6-') && pd[0].endsWith('::%PDF-') && pd[1].startsWith('print:SR-drop-table-A5-') && pd[1].endsWith(':A5:%PDF-'), '#19 share and print on the chosen paper: ' + pd.join(' '));
  ok(JSON.parse(await p.evaluate(() => __bridge.db)).data['dw-paper'] === 'A5' || await p.evaluate(() => FKStore.get('dw-paper')) === 'A5', '#19 paper size remembered');
  await p.evaluate(() => __setUnits(true)); await p.waitForTimeout(50);
  const imp = await p.$$eval('#dwMain .tzl, #dwMain .tx', t => t.map(x => x.textContent).join('|'));
  ok(/yd · 0 in/.test(imp) && /\d+ yd/.test(imp) && (await p.evaluate(() => __dwPdf('A4').length)) > 1000, '#20/#19 imperial display: yd and in');
  await p.evaluate(() => __setUnits(false)); await p.waitForTimeout(50);
  await p.click('#lkOff'); await p.waitForTimeout(50);
  ok(!(await p.$('#srLink [data-mode]')) && !(await p.$eval('#bBC', e => e.disabled)) && await p.$eval('#bBC', e => e.value) === '0.222', '#18 not linked: no toggle, own load');
  ok(p.errors.length === 0, 'no console errors ' + p.errors.join(' | '));
  await p.context().close();
}
// 3. data safety
{
  const p = await page({ db: '', installed: false, srJson: '' });
  await p.evaluate(() => { FKStore.set('sr-points', [{ name: 'Car', lat: 51.4779, lon: -0.0015 }]); FK.pause(); });
  const db = JSON.parse(await p.evaluate(() => __bridge.db));
  ok(db.app === 'sr-field-kit' && db.format === 1 && db.data['sr-points'][0].name === 'Car', 'saved point written to db.json');
  await p.click('#aboutBtn'); await p.click('#wipeBtn'); await p.click('#wipeYes');
  ok((await p.evaluate(() => __bridge.backups)).some(n => n.startsWith('before-delete-')), 'delete keeps a backup first');
  await p.context().close();
}
{
  const newer = JSON.stringify({ app: 'sr-field-kit', format: 99, data: { 'sr-points': [{ name: 'X', lat: 1, lon: 2 }], future: 1 } });
  const p = await page({ db: newer, installed: false, srJson: '' });
  await p.evaluate(() => { FKStore.set('sr-points', [{ name: 'Y', lat: 1, lon: 2 }]); FK.pause(); });
  ok(await p.evaluate(() => __bridge.saved) === 0 && await p.evaluate(() => __bridge.db) === newer, 'newer data file: read-only, never written');
  ok(!(await p.$eval('#roBanner', e => e.hidden)), 'newer data file: notice shown');
  await p.context().close();
}
{
  const good = JSON.stringify({ app: 'sr-field-kit', format: 1, data: { 'sr-points': [{ name: 'Old', lat: 1, lon: 2 }] } });
  const p = await page(null); await p.context().close();
  const q = await (async () => { const ctx = await browser.newContext(); const pg = await ctx.newPage(); await pg.addInitScript(BRIDGE, { db: '{broken', installed: false, srJson: '' }); await pg.addInitScript(g => { window.__bridge.bak = g; }, good); await pg.goto(URL0); await pg.waitForTimeout(200); return pg; })();
  ok(await q.evaluate(() => FKStore.get('sr-points', [])[0].name) === 'Old' && (await q.evaluate(() => __bridge.backups)).some(n => n.startsWith('damaged-')), 'damaged file: backed up, previous copy loaded');
  await q.context().close();
}
{
  const p = await page({ db: '', installed: false, srJson: '' }, '#shoot');
  await p.click('#bSens'); await p.waitForTimeout(80);
  ok(Math.abs(+(await p.$eval('#bAlt', e => e.value)) - 540) < 6 && (await p.$eval('#bSensMsg', e => e.textContent)).includes('no air temperature sensor'), 'use sensors: 950 hPa → about 540 m pressure altitude; no temperature sensor said plainly');
  await p.evaluate(() => FK.pause());
  ok(Math.abs(JSON.parse(await p.evaluate(() => __bridge.db)).data['sr-ball'].bAlt - 540) < 6, 'use sensors: value saved like a typed one');
  await p.click('[data-tab="level"]');
  await p.evaluate(() => { for (let i = 0; i < 40; i++) __level.onMotion({ accelerationIncludingGravity: { x: 9.81 * Math.sin(Math.PI / 180), y: 0, z: 9.81 * Math.cos(Math.PI / 180) } }); });
  ok((await p.$eval('#lvBig', e => e.textContent)) === '1.0°' && (await p.$eval('#lvMode', e => e.textContent)).startsWith('Flat'), 'level: flat phone tilted 1° reads 1.0°');
  await p.evaluate(() => { for (let i = 0; i < 60; i++) __level.onMotion({ accelerationIncludingGravity: { x: -9.81 * Math.sin(2 * Math.PI / 180), y: 9.81 * Math.cos(2 * Math.PI / 180), z: 0 } }); });
  ok((await p.$eval('#lvBig', e => e.textContent)) === '2.0°' && (await p.$eval('#lvMode', e => e.textContent)).includes('right'), 'level: upright, 2° cant');
  await p.click('#lvZero'); ok((await p.$eval('#lvBig', e => e.textContent)) === '0.0°', 'level: set zero');
  // night & signal
  await p.evaluate(() => { location.hash = '#night'; }); await p.waitForTimeout(50);
  ok(await p.$eval('#hTitle', e => e.textContent) === 'Night & signal', 'route #night');
  const s = await p.evaluate(() => __night.seq('SOS').map(x => (x[0] ? '1' : '0') + x[1]).join(' '));
  ok(s === '11 01 11 01 11 03 13 01 13 01 13 03 11 01 11 01 11', 'Morse: SOS timing (dot 1, dash 3, gaps 1/3)');
  await p.click('#ngSos'); await p.waitForTimeout(100);
  const sg = await p.evaluate(() => __bridge.signals[0]);
  ok(sg && sg.pattern.map(x => x.join('')).join(' ') === s && sg.unitMs === 200, 'signal light: whole SOS sequence handed to the app in one go (#11), 200 ms unit');
  ok((await p.$eval('#ngShow', e => e.textContent)).includes('SOS · S'), 'signal light: the page shows the letter being sent');
  await p.click('#ngStop');
  const tr = await p.evaluate(() => __bridge.torch);
  ok(await p.evaluate(() => __bridge.signalStops) === 1 && tr[tr.length - 1] === false, 'signal light: Stop ends the sequence and turns the light off');
  await p.fill('#ngMsg', 'help me'); await p.click('#ngSend'); await p.waitForTimeout(50);
  const sg2 = await p.evaluate(() => __bridge.signals[1]); ok(sg2 && sg2.pattern.length === (await p.evaluate(() => __night.seq('help me').length)), 'signal light: message sent as one sequence');
  await p.evaluate(id => FKSignal(id, -1, 'done'), sg2.id); await p.waitForTimeout(20);
  ok(await p.$eval('#ngStop', e => e.hidden), 'signal light: end of message resets the buttons');
  await p.click('#ngRed'); ok(!(await p.$eval('#ngScr', e => e.hidden)) && (await p.evaluate(() => __bridge.bright)).length > 0, 'red screen opens and dims the screen');
  ok(await p.evaluate(() => FK.back()) === true && await p.$eval('#ngScr', e => e.hidden) && (await p.evaluate(() => __bridge.bright)).slice(-1)[0] === -1, 'Back closes the red screen, brightness back to the phone');
  await p.check('#ngMode'); ok(await p.evaluate(() => document.documentElement.hasAttribute('data-red')), 'red night mode for the whole app');
  await p.click('#aboutBtn'); ok(!(await p.$eval('#about', e => e.textContent)).includes('no internet permission'), 'About no longer says "no internet permission"');
  ok(p.errors.length === 0, 'no console errors ' + p.errors.join(' | '));
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
