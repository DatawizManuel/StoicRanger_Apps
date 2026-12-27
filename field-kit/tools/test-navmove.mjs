// SR Field Kit 0.10.0 app lock (remark #30): lock screen and ⋯ › App lock, with a fake Android lock bridge.
// The real passcode check (PBKDF2, counter, "00" wipe) is Java (LockCore) and tested by tools/test-lock.sh.
// Run: node field-kit/tools/test-lock-ui.mjs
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

// 0.11.0 Navigate → SR Recon (#31, #33), page side with a fake bridge (Java side: NavLink / LinkProvider).
const BRIDGE = (init) => {
  const S = window.__S = Object.assign({ installed: true, version: '0.1.1', consent: '', askedAt: 0, reconMaps: false, opened: [] }, init);
  window.FKNative = {
    loadDb: () => S.db || '', loadDbBackup: () => '', saveDb: t => { S.db = t; return true; }, backupDb: () => true, isNight: () => false, appInfo: () => '{"version":"0.11.0","code":15}',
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
{
  const p = await page({ askedAt: Date.now() });
  ok(await vis(p, '#reconAsk') && /wants to read your Navigate data/.test(await p.textContent('#reconAsk')), 'home: SR Recon asked → Allow / Don\'t allow card');
  await p.click('#rcAllow'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => __S.consent === 'allow') && !(await vis(p, '#reconAsk')), 'Allow stored, card gone');
  await p.evaluate(() => { location.hash = '#nav'; }); await p.waitForTimeout(80);
  ok(/Take over from Field Kit/.test(await p.textContent('#navMoveBox')) && !(await p.$('#nmMove')), 'Navigate: before Recon read anything, no move button');
  await p.evaluate(() => { __S.taken = { t: Date.now(), points: 3, routes: 1, deleted: ['a.pmtiles'], kept: [] }; __S.takenCurrent = false; FKRecon.render(); });
  ok(/changed points/.test(await p.textContent('#navMoveBox')) && !(await p.$('#nmMove')), 'changed since the take-over: no move button');
  await p.evaluate(() => { __S.takenCurrent = true; FKRecon.render(); });
  ok(/took over 3 points and 1 route/.test(await p.textContent('#navMoveBox')) && /kept only in SR Recon/.test(await p.textContent('#navMoveBox')), 'take-over report shown (points, routes, checked maps)');
  await p.click('#nmMove'); await p.click('#nmYes'); await p.waitForTimeout(50);
  ok(await p.evaluate(() => FKStore.get('sr-nav-moved').points === 3), 'confirmed: sr-nav-moved saved');
  ok(await p.$eval('#v-nav', e => e.classList.contains('navmoved')) && !(await vis(p, '[data-ntab="map"]')) && /Navigate moved to SR Recon/.test(await p.textContent('#navMoveBox')), 'Navigate hidden, moved page shown');
  await p.click('#nmOpen'); ok(await p.evaluate(() => __S.opened.length === 1), 'Open SR Recon');
  await p.evaluate(() => { location.hash = '#home'; }); await p.waitForTimeout(80);
  ok(/Navigate moved to SR Recon/.test(await p.textContent('a.choice[href="#nav"] h3')), 'home row says moved');
  // other tools still work without Navigate
  await p.evaluate(() => { location.hash = '#shoot'; }); await p.waitForTimeout(80);
  await p.evaluate(() => window.__ballNow && __ballNow()); await p.waitForTimeout(100);
  ok(await p.$$eval('#bTable tr, table.data tr', r => r.length) > 3, 'Drop & wind table still calculates');
  for (const h of ['breathe', 'cards', 'night', 'vault']) { await p.evaluate(h => { location.hash = '#' + h; }, h); await p.waitForTimeout(60); ok(await vis(p, '#v-' + h), '#' + h + ' still opens'); }
  // back
  await p.evaluate(() => { location.hash = '#nav'; }); await p.waitForTimeout(80);
  await p.click('#nmBack'); await p.waitForTimeout(50);
  ok(!(await p.$eval('#v-nav', e => e.classList.contains('navmoved'))) && await vis(p, '[data-ntab="map"]'), 'Show Navigate again brings it back');
  ok(p.errors.length === 0, 'no script errors ' + p.errors.join(' | '));
  await p.context().close();
}
{
  const p = await page({ consent: 'allow', reconMaps: true }, '#nav');
  await p.click('[data-ntab="map"]'); await p.waitForTimeout(300); await p.click('[data-mtab="maps"]'); await p.waitForTimeout(100);
  ok(await vis(p, '#mRecon') && !(await vis(p, '#mCheck')) && /kept once on this phone, in SR Recon/.test(await p.textContent('#mRecon')), 'maps in SR Recon: no own download, note shown');
  await p.click('#mOpenRecon'); ok(await p.evaluate(() => __S.opened[0] === 'maps'), '"Open maps in SR Recon" opens Recon\'s Maps');
  await p.context().close();
}
{
  const p = await page({ installed: false }, '#nav');
  ok(!(await vis(p, '#navMoveBox')) && await vis(p, '[data-ntab="map"]'), 'without SR Recon: Navigate as before');
  await p.context().close();
}
await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
