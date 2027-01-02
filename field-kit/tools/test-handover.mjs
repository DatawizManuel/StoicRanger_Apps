// SR Field Kit 0.12.0: Navigate is gone (remark #36); the "Hand over to SR Recon" card on home and ⋯ › Linked apps.
// Java side (navData, openFile, navTaken with the SHA-256 check) is unchanged since 0.11.0 (NavLink / LinkProvider).
// Run: node field-kit/tools/test-handover.mjs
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

const BRIDGE = (init) => {
  const S = window.__S = Object.assign({ installed: true, version: '0.1.1', consent: '', askedAt: 0, reconMaps: false, opened: [] }, init);
  window.FKNative = {
    loadDb: () => S.db || '', loadDbBackup: () => '', saveDb: t => { S.db = t; return true; }, backupDb: () => true, isNight: () => false, appInfo: () => '{"version":"0.12.0","code":17}',
    keepScreenOn: () => {}, hasLocation: () => false, srStatus: () => '{"installed":false}', srCall: () => '{"error":"no-provider"}',
    syncGet: () => JSON.stringify({ mode: 'local' }), syncSet: () => true, mapList: () => JSON.stringify(S.files || []), mapFree: () => 5e9, netState: () => '{"online":false}',
    navLinkState: () => JSON.stringify(S), navLinkConsent: v => { S.consent = v; S.askedAt = 0; }, openRecon: w => { S.opened.push(w); return true; },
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
const DATA = JSON.stringify({ app: 'sr-field-kit', format: 1, data: { 'sr-points': [{ name: 'Car', lat: 47.2, lon: 11.4 }, { name: 'Hut', lat: 47.3, lon: 11.5 }], 'sr-routes': [{ id: 'r1', name: 'Ridge', wps: [] }], 'sr-maps': [{ id: 'at-tirol', base: { file: 'at-tirol.pmtiles' } }], 'sr-nav-moved': { at: '2026-12-27T10:00:00Z', points: 2, routes: 1 } } });
{
  const p = await page({ installed: false, db: DATA });
  ok(!(await p.$('#v-nav')) && !(await p.$('a.choice[href="#nav"]')), 'no Navigate page or home row');
  const t = await p.textContent('#reconAsk');
  ok(await vis(p, '#reconAsk') && /Hand over to SR Recon/.test(t) && /2 points, 1 route, 1 map/.test(t) && /Install SR Recon/.test(t), 'Recon missing: hand-over card with what is left and "Install SR Recon"');
  await p.evaluate(() => FK.pause());
  const db = JSON.parse(await p.evaluate(() => __S.db || JSON.stringify({ data: FKStore.get('sr-points') ? { 'sr-points': FKStore.get('sr-points'), 'sr-routes': FKStore.get('sr-routes'), 'sr-maps': FKStore.get('sr-maps') } : {} })));
  ok(db.data['sr-points'].length === 2 && db.data['sr-routes'].length === 1 && db.data['sr-maps'].length === 1, 'points, routes and maps list stay in db.json (rule 1)');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  const p = await page({ db: DATA });
  ok(/Allow SR Recon 0.1.1 to read it/.test(await p.textContent('#reconAsk')), 'Recon installed, not allowed: Allow / Not now');
  await p.click('#rcAllow'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __S.consent === 'allow') && /Take over from Field Kit/.test(await p.textContent('#reconAsk')), 'Allow stored, card says to take over in SR Recon');
  await p.click('#rcOpen'); ok(await p.evaluate(() => __S.opened.length === 1), 'Open SR Recon');
  await p.evaluate(() => { __S.taken = { t: Date.now(), points: 2, routes: 1, deleted: ['at-tirol.pmtiles'], kept: [] }; __S.takenCurrent = false; FKRecon.render(); });
  ok(await vis(p, '#reconAsk') && /changed points, routes or maps here since then/.test(await p.textContent('#reconAsk')), 'changed since the take-over: card stays');
  await p.evaluate(() => { __S.takenCurrent = true; FKRecon.render(); });
  ok(!(await vis(p, '#reconAsk')), 'taken over and current: card gone');
  await p.click('#aboutBtn'); await p.waitForTimeout(80);
  ok(/Took over 2 points and 1 route/.test(await p.textContent('#linksBox')), '⋯ › Linked apps shows the take-over');
  await p.click('#aboutClose');
  ok(await p.evaluate(() => FKStore.get('sr-points').length === 2), 'nothing deleted in db.json after the take-over');
  for (const h of ['shoot', 'breathe', 'cards', 'print', 'night', 'vault']) { await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForTimeout(60); ok(await vis(p, '#v-' + h), '#' + h + ' opens'); }
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  const p = await page({ db: DATA, consent: 'allow', read: { t: Date.now(), points: 2, routes: 1, maps: 1 }, changed: false });
  ok(!(await vis(p, '#reconAsk')), 'SR Recon 0.1.0 (read only, no take-over report): card gone when it read exactly this');
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
