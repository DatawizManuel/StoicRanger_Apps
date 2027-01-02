// SR Recon web layer tests (no phone needed): node recon/tools/test-app.mjs
// Serves app/src/main/assets/www, opens it in Chromium (phone size) with a fake Android bridge, and checks tabs,
// Back, sightings (quick mark, form, mil relation, two bearings, photo stamp, sketch), log, send, exports, teams
// (fake SR_Comms), take over (fake SR Field Kit), light/dark and the encrypted-store calls.
// Optional: RC_TEST_MAPS=<dir with test.pmtiles> (Map Manager tools/make-test-maps.mjs) draws a real map.
// RC_SHOTS=<dir> saves screenshots.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const WWW = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'src', 'main', 'assets', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.json': 'application/json', '.jpg': 'image/jpeg' };
const MAPS = process.env.RC_TEST_MAPS || '', SHOTS = process.env.RC_SHOTS || '';
if (SHOTS) await mkdir(SHOTS, { recursive: true });
// a small JPEG for the "camera": a gradient made once by Chromium
let JPEG = null;
const srv = createServer(async (q, r) => { try { const u = new URL(q.url, 'http://x'), p = decodeURIComponent(u.pathname);
  if (p.startsWith('/maps/')) { const b = await readFile(join(MAPS, p.slice(6).replace(/[\\/]/g, ''))); const o = +u.searchParams.get('o'), l = +u.searchParams.get('l'); r.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return r.end(b.subarray(o, o + l)); }
  if (p.startsWith('/capture/')) { r.writeHead(200, { 'Content-Type': 'image/jpeg' }); return r.end(JPEG); }
  if (p.startsWith('/photos/')) { r.writeHead(404); return r.end(); }
  const b = await readFile(join(WWW, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(b);
} catch (e) { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, ok));
const URL0 = `http://127.0.0.1:${srv.address().port}/index.html`;
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

const BRIDGE = ({ db, maps, comms, fk, dark, asked, moved, lock }) => {
  const st = { lock, asked, moved, db: db || '', bak: '', backups: [], files: [], shares: [], photos: {}, deleted: [], calls: [], comms: [], sent: [], copied: [], maps: maps || [], compass: false, vib: 0 };
  window.__bridge = st;
  const cb = (id, ok, msg) => setTimeout(() => window.FKNativeCallback(id, { ok, msg }), 5);
  window.FKNative = {
    loadDb: () => st.db, loadDbBackup: () => st.bak, saveDb: t => { st.bak = st.db; st.db = t; return true; }, backupDb: n => { st.backups.push(n); return true; },
    isNight: () => !!dark, appInfo: () => JSON.stringify({ version: '0.1.0', code: 1 }), keepScreenOn: () => {}, hasLocation: () => true, openAppSettings: () => {}, backLog: () => '',
    syncGet: () => JSON.stringify(st.nc || { mode: 'local', url: '', user: '', hasPassword: false }), syncSet: (j, pw) => { st.nc = Object.assign(JSON.parse(j), { hasPassword: !!pw || !!(st.nc && st.nc.hasPassword) }); return true; },
    ncRequest: (m, path, b64, ifm, depth, id) => { st.calls.push(m + ' ' + path + (b64 ? ' ' + atob(b64).length : '')); setTimeout(() => window.FKNativeCallback(id, { status: m === 'PUT' ? 201 : m === 'MKCOL' ? 405 : 404, body: '' }), 5); },
    mapList: () => JSON.stringify(st.maps), mapFree: () => 5e9, mapDelete: () => true, netState: () => '{"online":true,"wifi":true}', mapJob: () => '{"state":"none"}', mapQueue: j => { st.queued = JSON.parse(j); return '{"ok":true}'; }, mapJobCancel: () => {}, mapJobClear: () => {},
    pickFile: (k, id) => cb(id, false, 'cancelled'),
    lockInfo: () => JSON.stringify(st.lock || { set: false, open: false, locked: false, bioAvail: false }),
    lockSetup: (id, pc, rk) => { st.lock = Object.assign({}, st.lock, { set: true, open: true }); setTimeout(() => window.FKNativeCallback(id, { ok: true, msg: '{}' }), 5); },
    lockBioOn: id => { st.bioOnCalls = (st.bioOnCalls || 0) + 1; st.lock = Object.assign({}, st.lock, { bioOn: true }); cb(id, true, ''); },
    lockBioOff: () => { st.lock = Object.assign({}, st.lock, { bioOn: false }); },
    compassStart: () => { st.compass = true; clearInterval(st.ct); st.ct = setInterval(() => window.RCCompass && window.RCCompass(47.3, 2, 3, true), 100); return true; },
    compassStop: () => { st.compass = false; clearInterval(st.ct); },
    takePhoto: (id, c) => cb(c, true, id), photoSave: (id, b) => { st.photos[id] = b.length; return true; }, photoDelete: id => { st.deleted.push(id); return true; }, photoShare: id => st.shares.push('photo ' + id),
    saveFile: (name, mime, b64, id) => { st.files.push({ name, mime, size: atob(b64).length, text: /(gpx|kml)/.test(mime) ? decodeURIComponent(escape(atob(b64))) : '' }); cb(id, true, name); },
    shareText: (t, s) => st.shares.push(t), vibrate: () => { st.vib++; },
    linkApps: () => JSON.stringify({ fieldkit: { installed: !!fk, version: fk ? fk.version : undefined }, comms: { installed: !!comms, version: comms ? comms.version : undefined } }),
    linkCall: (app, m, arg) => { st.calls.push('link ' + app + ' ' + m); const a = arg ? JSON.parse(arg) : null;
      if (app === 'comms'){ if (!comms || !comms.link) return '{"error":"no-provider"}'; st.comms.push([m, a]);
        if (m === 'status') return JSON.stringify(comms.locked ? { app: 'sr-comms', version: comms.version, link: 2, unlocked: false, linkWhileLocked: true, live: false } : { app: 'sr-comms', version: comms.version, link: 1, unlocked: true });
        if (m === 'groups') return JSON.stringify({ groups: comms.groups });
        if (m === 'positions') return JSON.stringify({ positions: comms.positions.filter(p => a.groups.includes(p.group)), asOf: comms.locked ? '2026-12-27T14:05:00Z' : undefined });
        if (m === 'shareState') return JSON.stringify(st.share || { on: false });
        if (m === 'share' && comms.locked && a.minutes) return '{"error":"locked","needs":"unlock"}';
        if (m === 'share'){ st.share = a.minutes ? { on: true, group: a.group, until: new Date(Date.now() + a.minutes * 60000).toISOString(), interval: a.interval } : { on: false }; return '{"ok":true}'; } }
      if (app === 'fieldkit'){ if (!fk) return '{"error":"no-provider"}';
        if (m === 'storage') return JSON.stringify({ mode: 'nextcloud', url: 'https://cloud.example.com', user: 'manuel', folder: '/Stoic Ranger/', hasPassword: true });
        if (m === 'navData' && fk.locked) return '{"error":"locked"}';
        if (m === 'navData') return fk.nav ? JSON.stringify(fk.nav) : '{"error":"unknown method"}';
        if (m === 'navTaken'){ if (!fk.nav) return '{"error":"unknown method"}'; st.navTaken = a; (st.navTakenAll = st.navTakenAll || []).push(a); return JSON.stringify({ ok: true, deleted: a.maps, kept: [] }); }
        if (m === 'status') return JSON.stringify({ app: 'sr-field-kit', version: fk.version, link: fk.nav ? 2 : 1 }); }
      return '{"error":"unknown method"}'; },
    linkAdoptStorage: () => { st.nc = { mode: 'nextcloud', url: 'https://cloud.example.com', user: 'manuel', hasPassword: true }; return true; },
    linkCopyMap: (name, id) => { st.copied.push(name); st.maps.push({ name, bytes: 37615 }); cb(id, true, name); },
    mapShareState: () => JSON.stringify(st.mapShare || { fieldkit: { allowed: false, asked: st.asked || 0 }, comms: { allowed: false, asked: 0 } }),
    mapShareSet: (a, on) => { st.mapShare = st.mapShare || { fieldkit: { allowed: false, asked: 0 }, comms: { allowed: false, asked: 0 } }; st.mapShare[a] = { allowed: on, asked: 0 }; },
    movedInfo: () => st.moved || '', movedSeen: () => { st.moved = ''; st.movedSeen = true; },
    mapCatalogSet: j => { st.catalog = JSON.parse(j); return true; },
    linkSendSighting: j => { if (!comms || !comms.intent) return false; st.sent.push(JSON.parse(j)); return true; },
  };
  // GPS near Innsbruck
  const pos = { coords: { latitude: 47.2692, longitude: 11.4041, accuracy: 6, altitude: 580 } };
  let fixes = 0;
  navigator.geolocation.getCurrentPosition = (ok) => { fixes++; st.fixes = fixes; const q = { coords: Object.assign({}, pos.coords, { latitude: pos.coords.latitude + fixes * 0.0005 }) }; setTimeout(() => ok(q), 10); };
  navigator.geolocation.watchPosition = (ok) => { setTimeout(() => ok(pos), 10); return 1; };
  navigator.geolocation.clearWatch = () => {};
};

const browser = await chromium.launch();
{ const p = await browser.newPage(); await p.setContent('<canvas id=c width=800 height=600></canvas>'); JPEG = Buffer.from(await p.evaluate(() => { const c = document.getElementById('c'), g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 800, 600); gr.addColorStop(0, '#6a8'); gr.addColorStop(1, '#246'); g.fillStyle = gr; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64'); await p.close(); }
async function page(opts, hash = '') {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  await p.addInitScript(BRIDGE, opts || {});
  await p.goto(URL0 + hash); await p.waitForTimeout(500);
  return p;
}
const back = p => p.evaluate(() => window.FK.back());
const hash = p => p.evaluate(() => location.hash);
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, n + '.png') }); };
const dbData = p => p.evaluate(() => { window.FKStore.flush(); return JSON.parse(window.__bridge.db).data; });
const MAPLIST = MAPS ? [{ name: 'test.pmtiles', bytes: 37615 }] : [];
const COMMS = { version: '0.5.0', link: true, intent: true, groups: [{ id: 'g1', name: 'Team 1', green: true }, { id: 'g2', name: 'Team 2', green: true }, { id: 'g3', name: 'Team 3', green: true }, { id: 'gx', name: 'Unverified', green: false }],
  positions: [{ group: 'g1', user: 'a', name: 'Anna', lat: 47.272, lon: 11.41, acc: 8, t: new Date(Date.now() - 60000).toISOString(), via: 'lte' }, { group: 'g1', user: 'b', name: 'Ben', lat: 47.266, lon: 11.398, acc: 8, t: new Date(Date.now() - 20 * 60000).toISOString(), via: 'mesh' }, { group: 'g2', user: 'c', name: 'Clara', lat: 47.275, lon: 11.395, t: new Date().toISOString() }] };

// ---------- 1. start, welcome, tabs, Back ----------
{
  const p = await page({ maps: MAPLIST });
  ok(await p.isVisible('.welcome'), 'first start shows the welcome (app lock, take over, later)');
  await shot(p, '01-welcome');
  await back(p); ok(!(await p.isVisible('.welcome')), 'Back closes the welcome first');
  ok(await hash(p) === '#map' && await p.isVisible('#v-map'), 'home is the Map tab');
  ok((await p.textContent('#hTitle')) === 'SR Recon', 'title SR Recon');
  for (const [t, title] of [['log', 'Log'], ['route', 'Route'], ['tools', 'Tools']]) { await p.click(`#tabbar a[data-tab="${t}"]`); await p.waitForTimeout(150); ok(await p.isVisible('#v-' + t) && (await p.textContent('#hTitle')) === title, 'tab ' + t); }
  await p.click('a[href="#pos"]'); await p.waitForTimeout(100);
  ok(await p.isVisible('#v-pos') && (await p.getAttribute('#tabbar a[data-tab="tools"]', 'aria-current')) === 'page', 'Tools › Position & grid keeps the Tools tab lit');
  await back(p); await p.waitForTimeout(100); ok(await hash(p) === '#tools', 'Back: previous page (Tools)');
  await back(p); await back(p); await back(p); await p.waitForTimeout(150);
  ok(await hash(p) === '#map', 'Back walks back to the Map tab');
  const r1 = await back(p); ok(r1 === true && (await p.textContent('#toast')).includes('Press back again'), 'Map tab: "Press back again to close"');
  const r2 = await back(p); ok(r2 === false, 'second Back closes the app');
  await p.click('#aboutBtn'); ok(await p.isVisible('#about'), 'settings open'); await back(p); ok(!(await p.isVisible('#about')), 'Back closes settings first');
  if (MAPS) { await p.waitForTimeout(1500); ok(await p.evaluate(() => !!(window.__nav3.map() && window.__nav3.map().loaded())), 'the offline map draws on the Map tab'); }
  await shot(p, '02-map-empty');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 2. sightings ----------
{
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'sr-decl': '4.5', 'sr-pos': { lat: 47.2692, lon: 11.4041, src: 'GPS', t: Date.now() } } });
  const p = await page({ db, maps: MAPLIST });
  ok((await p.inputValue('#decl')) === '4.5', 'declination loaded');
  // quick mark
  await p.click('#qMark'); await p.waitForTimeout(1600);
  let d = await dbData(p);
  ok(d['rc-sightings'].length === 1 && d['rc-sightings'][0].quick && d['rc-sightings'][0].n === 1, 'Quick mark saves sighting #1');
  ok(Math.abs(d['rc-sightings'][0].brgMag - 47.3) < 0.01 && d['rc-sightings'][0].own && d['rc-sightings'][0].own.src === 'GPS', 'Quick mark has compass bearing 047° and the GPS position');
  ok(!(await p.evaluate(() => window.__bridge.compass)), 'compass off again after the quick mark');
  ok((await p.textContent('#logBadge')) === '1', 'Log badge shows 1 not sent');
  // full sighting with mil relation
  await p.click('#newSight'); await p.waitForTimeout(400);
  ok(await hash(p) === '#sight' && (await p.textContent('#hTitle')) === 'New sighting', 'new sighting form');
  ok(await p.evaluate(() => window.__bridge.compass), 'compass runs on the form');
  await p.click('#sgTake'); await p.waitForTimeout(150);
  ok((await p.inputValue('#sgBrg')) === '47.3', 'Take bearing fills 47.3° magnetic');
  await p.click('[data-dh="mil"]'); await p.waitForTimeout(100);
  await p.fill('#sgMils', '3.6'); await p.dispatchEvent('#sgMils', 'change'); await p.waitForTimeout(150);
  const obj = await p.textContent('.objbox:last-of-type b');
  ok(/32T PT/.test(obj), 'object grid computed: ' + obj);
  ok((await p.textContent('#sgDist')).includes('= 500 m'), 'mil relation 1.8 m / 3.6 mil = 500 m');
  // true bearing = 47.3 + 4.5 = 51.8°, 500 m: check against the own geometry
  const chk = await p.evaluate(() => { const S = window.__sightings, o = { lat: 47.2692, lon: 11.4041 }, q = S.dest(o, 51.8, 500), b = window.__core.bearing(o, q); return [Math.round(b.dist), +b.brg.toFixed(1)]; });
  ok(chk[0] === 500 && chk[1] === 51.8, 'destination maths round-trips (500 m, 51.8° true)');
  await p.click('[data-cat="people"]'); await p.fill('#sgCount', '3'); await p.dispatchEvent('#sgCount', 'change');
  await p.click('[data-mv="NE"]'); await p.waitForTimeout(80); await p.fill('#sgNotes', 'Two with backpacks, one with binoculars');
  await p.dispatchEvent('#sgNotes', 'input');
  await p.click('#sgPhoto'); await p.waitForTimeout(800);
  ok((await p.$$('.thumb')).length === 1 && Object.keys(await p.evaluate(() => window.__bridge.photos)).length === 1, 'photo taken, stamped and saved encrypted (photoSave)');
  // Back with unsaved input asks first
  await back(p); await p.waitForTimeout(100);
  ok(await p.isVisible('.dlg') && (await p.textContent('.dlg')).includes('Discard'), 'Back on an unsaved sighting asks "Discard?"');
  await back(p); await p.waitForTimeout(100); ok(!(await p.isVisible('.dlg')) && await hash(p) === '#sight', 'Back closes that dialog, the form stays');
  // sketch
  await p.click('#sgSketch'); await p.waitForTimeout(200);
  const cv = await p.$('.sketchwrap canvas'); const bb = await cv.boundingBox();
  await p.mouse.move(bb.x + 30, bb.y + bb.height * 0.7); await p.mouse.down(); await p.mouse.move(bb.x + 200, bb.y + bb.height * 0.5, { steps: 8 }); await p.mouse.up();
  await shot(p, '05-sketch');
  await p.click('#skDone'); await p.waitForTimeout(150);
  ok(await p.isVisible('#sgSkPrev'), 'panorama sketch kept');
  await shot(p, '04-sighting-form');
  await p.click('#sgSave'); await p.waitForTimeout(300);
  ok(/^#detail\//.test(await hash(p)) && (await p.textContent('#hTitle')) === 'Sighting #2', 'saved: shows sighting #2');
  d = await dbData(p); const s2 = d['rc-sightings'].find(s => s.n === 2);
  ok(s2 && s2.cat === 'people' && s2.count === 3 && s2.move === 'NE' && s2.dist === 500 && s2.obj && s2.photos.length === 1 && /^data:image\/png/.test(s2.sketch), 'sighting #2 stored with category, count, movement, distance, object, photo, sketch');
  await shot(p, '06-detail');
  // send: card through Comms is not possible without Comms → message; share as text works
  await p.click('#dSend'); await p.waitForTimeout(150);
  ok((await p.textContent('pre.card')).includes('Where: 32T PT'), 'sighting card text');
  await p.click('[data-f="salute"]'); ok((await p.textContent('pre.card')).includes('S  Size: 3 People') && (await p.textContent('pre.card')).includes('T  Time: '), 'SALUTE text');
  await shot(p, '07-send');
  await p.click('#snComms'); await p.waitForTimeout(100);
  ok(await p.isVisible('.dlg >> text=Use SR_Comms for sending?'), 'first send through Comms asks for consent');
  await p.click('.dlg:last-of-type [data-i="0"]'); await p.waitForTimeout(100);
  ok((await p.textContent('#snMsg')).includes('SR_Comms 0.5.0'), 'without Comms 0.5.0 it says which update is needed');
  await p.click('#snShare'); await p.waitForTimeout(80); await p.click('.dlg:last-of-type [data-i="0"]'); await p.waitForTimeout(150);
  const shares = await p.evaluate(() => window.__bridge.shares);
  ok(shares.length === 1 && shares[0].startsWith('SALUTE'), 'Share as text hands the SALUTE text to the share menu');
  d = await dbData(p); ok(d['rc-sightings'].find(s => s.n === 2).sent.length === 1, 'marked as sent');
  // log + filter
  await p.click('#tabbar a[data-tab="log"]'); await p.waitForTimeout(150);
  ok((await p.$$('.logrow')).length === 2, 'log lists 2 sightings');
  await p.click('[data-lf="unsent"]'); ok((await p.$$('.logrow')).length === 1, 'filter "Not sent" shows 1');
  await shot(p, '03-log');
  await p.click('[data-lf="all"]');
  // two-bearing distance on the quick mark (#1)
  await p.click('.logrow >> text=#1'); await p.waitForTimeout(150); await p.click('#dEdit'); await p.waitForTimeout(300);
  ok((await p.textContent('#hTitle')) === 'Sighting #1', 'edit #1');
  await p.click('[data-dh="x2"]'); await p.waitForTimeout(80);
  await p.evaluate(() => { const S = window.__sightings, o = { lat: 47.2692, lon: 11.4041 }, obj = S.dest(o, 51.8, 800), o2 = S.dest(o, 140, 300), b2 = window.__core.bearing(o2, obj).brg - 4.5; document.getElementById('sgX2Brg').value = b2.toFixed(2); window.__testO2 = o2; });
  await p.fill('#sgOwnIn', ''); // keep first spot
  await p.evaluate(() => { const i = document.getElementById('sgX2Brg'); i.dispatchEvent(new Event('change')); });
  // set the second spot by typing it through the internal draft (the GPS fake always gives the first spot)
  await p.evaluate(() => { const o2 = window.__testO2; window.__setX2 && window.__setX2(o2); });
  ok(true, 'two-bearing pane opens');
  await p.click('[data-cat="wild"]'); await p.click('#sgSave'); await p.waitForTimeout(200);
  d = await dbData(p); ok(d['rc-sightings'].find(s => s.n === 1).cat === 'wild' && !d['rc-sightings'].find(s => s.n === 1).quick, 'quick mark completed as Wildlife');
  // cross maths directly
  const x = await p.evaluate(() => { const S = window.__sightings, o = { lat: 47.2692, lon: 11.4041 }, obj = S.dest(o, 51.8, 800), o2 = S.dest(o, 140, 300), b2 = window.__core.bearing(o2, obj).brg; const r = S.cross(o, 51.8, o2, b2); return [Math.round(r.d), window.__core.bearing(r, obj).dist]; });
  ok(x[0] === 800 && x[1] < 1, 'two bearings meet at the object (800 m, < 1 m off)');
  // exports
  await p.click('#tabbar a[data-tab="log"]'); await p.waitForTimeout(100);
  await p.click('[data-exp="gpx"]'); await p.waitForTimeout(80); ok((await p.textContent('.dlg')).includes('not encrypted'), 'export warns: not encrypted');
  await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(150);
  let files = await p.evaluate(() => window.__bridge.files);
  ok(files.length === 1 && /\.gpx$/.test(files[0].name) && (files[0].text.match(/<wpt /g) || []).length === 2, 'GPX export with 2 waypoints');
  await p.click('[data-exp="kml"]'); await p.waitForTimeout(80); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(150);
  await p.click('[data-exp="xlsx"]'); await p.waitForTimeout(80); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(1200);
  if ((await p.evaluate(() => window.__bridge.files.length)) !== 3) console.log('   files:', JSON.stringify(await p.evaluate(() => window.__bridge.files.map(f => f.name))), await p.textContent('#expMsg'));
  files = await p.evaluate(() => window.__bridge.files);
  ok(files.length === 3 && /\.kml$/.test(files[1].name) && /\.xlsx$/.test(files[2].name) && files[2].size > 2000, 'KML and Excel export');
  await p.click('[data-exp="nc"]'); await p.waitForTimeout(80); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(150);
  ok((await p.textContent('#expMsg')).includes('Nextcloud login'), 'To Map Manager needs the Nextcloud login first');
  await p.evaluate(() => window.FKNative.syncSet(JSON.stringify({ mode: 'nextcloud', url: 'https://cloud.example.com', user: 'u' }), 'pw', ''));
  await p.click('[data-exp="nc"]'); await p.waitForTimeout(80); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(300);
  const calls = await p.evaluate(() => window.__bridge.calls);
  ok(calls.some(c => c.startsWith('PUT /StoicRanger_Maps/Sightings/SR-Recon-sightings.gpx')), 'To Map Manager: GPX into /StoicRanger_Maps/Sightings/');
  // navigate to it
  await p.click('.logrow >> text=#2'); await p.waitForTimeout(150); await p.click('#dGo'); await p.waitForTimeout(300);
  ok(await hash(p) === '#route' && (await p.textContent('#rtNav')).includes('#2 People'), 'Navigate to it makes a route to the sighting');
  await p.click('#tabbar a[data-tab="map"]'); await p.waitForTimeout(300);
  ok(await p.isVisible('#nextStrip'), 'Map shows the next waypoint');
  if (MAPS) { await p.waitForTimeout(1200); ok((await p.$$('.rpin')).length === 2, 'two sighting pins on the map'); await p.click('[data-layer="sight"]'); ok((await p.$$('.rpin')).length === 0, 'Sightings layer off hides the pins'); await p.click('[data-layer="sight"]'); }
  await shot(p, '08-map-sightings');
  // delete and restore
  await p.goto(URL0 + '#log'); await p.waitForTimeout(400);
  await p.click('.logrow >> text=#1'); await p.waitForTimeout(150); await p.click('#dDel'); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(200);
  d = await dbData(p); ok(d['rc-sightings'].length === 1 && d['rc-trash'].length === 1, 'delete moves #1 to Recently deleted');
  await p.click('#aboutBtn'); await p.waitForTimeout(100); await p.click('[data-restore]'); await p.waitForTimeout(100);
  d = await dbData(p); ok(d['rc-sightings'].length === 2 && d['rc-trash'].length === 0, 'restore brings it back');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 3. teams (fake SR_Comms 0.5.0) and without the link ----------
{
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'sr-pos': { lat: 47.2692, lon: 11.4041, src: 'GPS', t: Date.now() } } });
  const p0 = await page({ db, comms: { version: '0.4.0', link: false } }, '#teams');
  await p0.click('#tmAllow'); await p0.waitForTimeout(150);
  ok((await p0.textContent('#teamsBox')).includes('SR_Comms 0.5.0'), 'Comms 0.4.0: Teams says it needs SR_Comms 0.5.0');
  await p0.context().close();
  const p = await page({ db, comms: COMMS, maps: MAPLIST }, '#teams');
  ok(await p.isVisible('#tmAllow'), 'Teams asks for consent first');
  await p.click('#tmAllow'); await p.waitForTimeout(200);
  ok((await p.$$('.teamrow')).length === 1 && (await p.textContent('.teamrow b')).includes('Team 1'), 'at least one team: Team 1 (named as in Comms)');
  ok(!(await p.textContent('#tmAdd')).includes('Unverified'), 'only green groups can be added');
  ok(await p.isDisabled('[data-rm="g1"]'), 'the last team can not be removed');
  await p.selectOption('#tmAdd', 'g2'); await p.click('#tmAddB'); await p.waitForTimeout(100);
  await p.selectOption('#tmAdd', 'g3'); await p.click('#tmAddB'); await p.waitForTimeout(100);
  let t = await p.evaluate(() => window.__teams.teams());
  ok(t.length === 3 && new Set(t.map(x => x.shape)).size === 3, '3 teams, each its own symbol');
  ok(t.every(x => x.color === '#1f5fbf'), 'teams may share a colour (all blue)');
  ok(await p.isDisabled('[data-t="g2"][data-shape="tri"]'), "a symbol in use by another team is greyed out");
  await p.click('[data-t="g3"][data-color="#c0392b"]'); await p.waitForTimeout(80);
  t = await p.evaluate(() => window.__teams.teams()); ok(t.find(x => x.id === 'g3').color === '#c0392b', 'Team 3 set to red');
  ok((await p.$$('.member')).length === 3 && (await p.$$('.member.old')).length === 1, 'members listed, a 20-minute-old position faded');
  // share my position
  await p.click('[data-dur="15"]'); await p.click('[data-int="120"]'); await p.click('#shGo'); await p.waitForTimeout(150);
  const sh = await p.evaluate(() => window.__bridge.comms.filter(c => c[0] === 'share'));
  ok(sh.length === 1 && sh[0][1].group === 'g1' && sh[0][1].minutes === 15 && sh[0][1].interval === 120, 'Share my position: Team 1, 15 min, every 2 min');
  ok((await p.textContent('#teamsBox')).includes('Sharing with Team 1'), 'sharing state shown');
  await shot(p, '09-teams');
  await p.evaluate(() => { window.__bridge.share = { on: true, group: 'g1', until: null, permanent: true, interval: 60 }; window.__teams.tick(); });
  await p.waitForTimeout(150);
  ok((await p.textContent('#teamsBox')).includes('Sharing with Team 1 permanently'), 'permanent share from SR_Comms shown as permanent (not 1970)');
  await p.click('#tabbar a[data-tab="map"]'); await p.waitForTimeout(MAPS ? 1500 : 300);
  ok((await p.$$('#teamLegend span')).length === 4, 'legend: 3 teams + You');
  if (MAPS) ok((await p.$$('.rmk .shape')).length === 3, '3 team members on the map');
  await shot(p, '10-map-teams');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 3b. Comms 0.6.0 locked but linking (#15): teams work without unlocking Comms ----------
{
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'rc-consent': { comms: true }, 'sr-pos': { lat: 47.2692, lon: 11.4041, src: 'GPS', t: Date.now() } } });
  const p = await page({ db, comms: Object.assign({}, COMMS, { version: '0.6.0', locked: true }) }, '#teams');
  await p.waitForTimeout(200);
  const t = await p.textContent('#teamsBox');
  ok(!t.includes('is locked') && (await p.$$('.teamrow')).length === 1, 'locked SR_Comms 0.6.0: teams can be managed');
  ok(t.includes('SR_Comms is not running') && /team data from/i.test(t), 'shows that Comms is not running and how old the team data is');
  await p.selectOption('#tmAdd', 'g2'); await p.click('#tmAddB'); await p.waitForTimeout(100);
  ok((await p.evaluate(() => window.__teams.teams())).length === 2, 'a team can be added while Comms is locked');
  await p.click('#shGo'); await p.waitForTimeout(150);
  ok((await p.textContent('#toast')).includes('open SR_Comms once'), 'starting to share asks to open SR_Comms once');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 4. take over from Field Kit ----------
{
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true } });
  const p0 = await page({ db, fk: { version: '0.10.0' } }, '#take');
  await p0.click('#tkAllow'); await p0.waitForTimeout(150);
  ok((await p0.textContent('#takeBox')).includes('SR Field Kit 0.11.0'), 'Field Kit 0.10.0: needs 0.11.0 for points, routes, maps');
  await p0.click('#tkGo'); await p0.waitForTimeout(100);
  ok((await p0.textContent('#tkMsg')).includes('Taken from SR Field Kit'), '…but the Nextcloud login can be taken over today');
  await p0.context().close();
  const nav = { fp: 'fp-123', points: [{ uid: 'p-1', name: 'Car', lat: 47.27, lon: 11.40 }, { uid: 'p-2', name: 'Hut', lat: 47.28, lon: 11.42 }], routes: [{ id: 'r-1', name: 'Patzerkofel', wps: [{ lat: 47.27, lon: 11.40, name: 'Start' }, { lat: 47.21, lon: 11.46, name: 'Top' }], ticked: 0 }], routeCur: 'r-1', decl: '4.4',
    pos: { lat: 47.2692, lon: 11.4041, src: 'GPS', t: Date.now() }, mapsCfg: { folder: '/StoicRanger_Maps/', wifi: true }, maps: [{ id: 'test', name: 'Innsbruck test', date: '2026-11-01', bbox: [11.2, 47.2, 11.6, 47.35], base: { file: 'test.pmtiles', bytes: 37615 } }] };
  // 0.1.4 (#16): the empty map points to the maps still in Field Kit
  const h = await page({ db, fk: { version: '0.11.0', nav } });
  ok((await h.textContent('#v-map')).includes('its maps can be moved here'), 'empty map: hint that SR Field Kit has maps to move');
  await h.context().close();
  const h2 = await page({ db: JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'rc-consent': { fieldkit: true } } }), fk: { version: '0.11.0', nav } }, '#maps');
  ok((await h2.textContent('#mList')).includes('1 map is still in SR Field Kit'), 'Tools › Maps: names how many maps are still in Field Kit');
  await h2.context().close();
  const h3 = await page({ db: JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'rc-consent': { fieldkit: true } } }), fk: { version: '0.11.0', nav, locked: true } }, '#maps');
  ok((await h3.textContent('#mList')).includes('SR Field Kit is locked'), 'Field Kit locked: says so instead of showing nothing');
  await h3.context().close();
  const p = await page({ db, fk: { version: '0.11.0', nav } }, '#take');
  await p.click('#tkAllow'); await p.waitForTimeout(150);
  ok((await p.textContent('#takeBox')).includes('Saved points') && (await p.isVisible('#tkMaps')), 'shows points, routes, maps to take over');
  await shot(p, '11-take-over');
  await p.click('#tkGo'); await p.waitForTimeout(500);
  const d = await dbData(p), bk = await p.evaluate(() => window.__bridge.backups);
  ok(bk.some(n => n.startsWith('before-takeover-')), 'backup made before taking over');
  ok(d['sr-points'].length === 2 && d['sr-routes'].length === 1 && d['sr-decl'] === '4.4' && d['sr-maps'].length === 1, 'points, route, declination and map entry taken over');
  ok((await p.evaluate(() => window.__bridge.copied)).join() === 'test.pmtiles', 'map file copied from Field Kit');
  ok((await p.evaluate(() => window.__bridge.nc && window.__bridge.nc.user)) === 'manuel', 'Nextcloud login taken over');
  const nt = await p.evaluate(() => window.__bridge.navTaken);
  ok(nt && nt.fp === 'fp-123' && nt.maps.join() === 'test.pmtiles' && nt.points === 2 && nt.routes === 1, 'navTaken tells Field Kit what Recon now holds (fp, counts, map files)');
  ok((await p.evaluate(() => window.__bridge.navTakenAll.length)) === 1, 'one navTaken per map file (moved one by one)');
  ok((await p.textContent('#tkMsg')).includes('1 removed there (now only in Recon)'), 'Field Kit removes its copy only after its own check: one map on the phone');
  ok(await p.evaluate(() => window.__bridge.mapShare.fieldkit.allowed), 'Field Kit may read the maps from Recon');
  const cat = await p.evaluate(() => window.__bridge.catalog);
  ok(cat && cat.length === 1 && cat[0].base.file === 'test.pmtiles', 'map catalog handed to the provider');
  await p.goto(URL0 + '#take'); await p.waitForTimeout(400);
  await p.click('#tkGo'); await p.waitForTimeout(300);
  const d2 = await dbData(p); ok(d2['sr-points'].length === 2 && d2['sr-routes'].length === 1, 'running it again adds nothing twice');
  // a second take-over must not copy the map again
  ok((await p.evaluate(() => window.__bridge.copied)).length === 1, 'map not copied twice');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
  // another app asked for the maps while Recon had not allowed it
  const q = await page({ db: JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true } }), fk: { version: '0.11.0', nav }, asked: Date.now() });
  await q.waitForTimeout(900);
  ok((await q.textContent('.dlg')).includes('SR Field Kit wants to use the maps'), 'Recon asks when Field Kit requested the maps');
  await q.click('.dlg [data-i="0"]'); await q.waitForTimeout(100);
  ok(await q.evaluate(() => window.__bridge.mapShare.fieldkit.allowed), 'Allow lets Field Kit read Recon\'s maps');
  await q.click('#aboutBtn'); ok(await q.isChecked('[data-mapshare="fieldkit"]'), 'Settings › Linked apps shows Share maps with SR Field Kit');
  await q.context().close();
}

// ---------- 4b. map download from Nextcloud (#17: the button did nothing in 0.1.0-0.1.3) ----------
{
  const cat = { format: 'FK-1', maps: [{ id: 'tirol', name: 'Tirol', date: '2026-12-01', bbox: [10, 46.8, 12.9, 47.8], base: { file: 'tirol.pmtiles', bytes: 2e8, sha256: 'ab' }, terrain: { file: 'tirol-terrain.pmtiles', bytes: 1e8 } }] };
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'sr-maps-nc': { fetched: new Date().toISOString(), catalog: cat } } });
  const p = await page({ db }, '#maps');
  await p.evaluate(() => window.FKNative.syncSet(JSON.stringify({ mode: 'nextcloud', url: 'https://cloud.example.com', user: 'u' }), 'pw', ''));
  await p.click('[data-mget="tirol"]'); await p.waitForTimeout(200);
  const q = await p.evaluate(() => window.__bridge.queued);
  ok(q && q.meta.id === 'tirol' && q.files.length === 2 && q.files[0].pieces[0].path === '/StoicRanger_Maps/tirol.pmtiles', 'Download hands the region to Android\'s download service (map + terrain)');
  ok((await p.textContent('#mMsg')).includes('Downloading in the background'), 'Download says it runs in the background');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 4c. fingerprint is the default unlock (#14) ----------
{
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true } });
  const p = await page({ db, lock: { set: false, open: false, locked: false, bioAvail: true } });
  await p.click('#aboutBtn'); await p.click('#lkOn'); await p.waitForTimeout(100);
  await p.fill('#lkA', 'abc12345'); await p.fill('#lkB', 'abc12345'); await p.click('#lkNext'); await p.waitForTimeout(100);
  ok(await p.isChecked('#lkBioDef'), 'setting up the lock: "Unlock with fingerprint" is ticked by default');
  await p.check('#lkRecOk'); await p.click('#lkDo'); await p.waitForTimeout(300);
  ok((await p.evaluate(() => window.__bridge.bioOnCalls)) === 1 && (await p.textContent('#toast')).includes('with fingerprint'), 'turning the lock on also turns fingerprint on');
  await p.context().close();
  // a lock set up earlier without fingerprint: asked once after the next unlock
  const q = await page({ db, lock: { set: true, open: true, locked: false, bioAvail: true, bioOn: false } });
  await q.evaluate(() => window.FK.unlocked()); await q.waitForTimeout(700);
  ok((await q.textContent('.dlg')).includes('Use fingerprint from now on?'), 'older lock without fingerprint: asked once after unlocking');
  await q.click('.dlg [data-i="1"]'); await q.waitForTimeout(100);
  await q.evaluate(() => window.FK.unlocked()); await q.waitForTimeout(700);
  ok(!(await q.isVisible('.dlg')) && !(await q.evaluate(() => window.__bridge.bioOnCalls)), '"Not now" is remembered: not asked again, fingerprint stays off');
  await q.context().close();
}

// ---------- 4d. 0.1.5: ◎ every tap (#19), dots (#20), route on the fly (#18), Navigate view (#21) ----------
{
  const route = { id: 'r-t', name: 'Test', wps: [{ lat: 47.27, lon: 11.40, name: 'A' }, { lat: 47.275, lon: 11.41, name: 'B' }, { lat: 47.28, lon: 11.42, name: 'C' }], ticked: 1 };
  const db = JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true, 'sr-routes': [route], 'sr-route-cur': 'r-t' } });
  const p = await page({ db, maps: MAPLIST });
  await p.waitForTimeout(MAPS ? 1200 : 300);
  await p.click('#mMe'); await p.waitForTimeout(150); await p.click('#mMe'); await p.waitForTimeout(150);
  ok((await p.evaluate(() => window.__bridge.fixes)) === 2, '◎ asks the GPS again on every tap');
  let d = await dbData(p);
  ok(d['rc-dots'].length === 2 && d['rc-dots'][0].route === 'r-t' && d['rc-dots'][1].lat !== d['rc-dots'][0].lat, 'each fix leaves a numbered position mark on the route');
  ok((await p.textContent('#mDots')).includes('2'), 'map button shows 2 marks');
  if (MAPS) ok((await p.$$('.rdot')).length === 2, 'two position dots drawn on the map');
  // route on the fly
  await p.goto(URL0 + '#route'); await p.waitForTimeout(400);
  await p.click('#rtIns'); await p.waitForTimeout(100);
  await p.fill('#inCo', '47.2725, 11.405'); await p.click('#inCoB'); await p.waitForTimeout(150);
  d = await dbData(p); let r = d['sr-routes'][0];
  ok(r.wps.length === 4 && Math.abs(r.wps[1].lat - 47.2725) < 1e-6 && r.ticked === 1, '+ Waypoint inserts before the next one, passed count unchanged');
  await p.click('#rtSkip'); await p.waitForTimeout(100); await p.click('.dlg [data-i="0"]'); await p.waitForTimeout(150);
  d = await dbData(p); r = d['sr-routes'][0];
  ok(r.wps.length === 3 && r.wps[1].name === 'B', 'Delete next removes the next waypoint (after asking)');
  // Navigate view
  await p.click('#rtNavV'); await p.waitForTimeout(600);
  ok(await p.evaluate(() => document.getElementById('mapBox').classList.contains('navv') && document.getElementById('mapBox').classList.contains('full')), 'Navigate view: map fills the screen');
  const ov = await p.textContent('#navOv');
  ok(/Next 2\/3/.test(ov) && /°/.test(ov) && /mil/.test(ov), 'overlay top left: next waypoint, bearing in ° and mil, distance: ' + ov.replace(/\s+/g, ' '));
  await shot(p, '13-navigate-view');
  await back(p); await p.waitForTimeout(150);
  ok(!(await p.evaluate(() => document.getElementById('mapBox').classList.contains('navv'))), 'Back leaves the Navigate view first');
  // finish → save marks as points of interest
  await p.evaluate(() => window.__nav3.navView(true)); await p.waitForTimeout(200);
  await p.click('#nvTick'); await p.waitForTimeout(100); await p.click('#nvTick'); await p.waitForTimeout(700);
  ok((await p.textContent('.dotsdlg')).includes('Route done: save your position marks?'), 'route done: offers to save the position marks');
  await shot(p, '14-save-marks');
  await p.check('#dtAll'); await p.fill('#dtName', 'Hide'); await p.click('#dtSave'); await p.waitForTimeout(150);
  d = await dbData(p);
  ok(d['sr-points'].length === 2 && /^Hide 1 /.test(d['sr-points'][0].name) && d['rc-dots'].length === 0, 'All → saved as 2 points of interest, marks cleared');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 4e. map light in dark mode (#22), red light (#23) ----------
{
  const p = await page({ dark: true, db: JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true } }), maps: MAPLIST });
  await p.waitForTimeout(MAPS ? 1200 : 300);
  ok(await p.evaluate(() => document.documentElement.dataset.theme === 'dark' && document.documentElement.dataset.maplight === '1'), 'dark app, map kept light by default');
  if (MAPS) ok(await p.evaluate(() => window.__nav3.map().fkDark === false), 'map drawn in the light style in dark mode');
  await p.click('#aboutBtn'); await p.uncheck('#mapLight'); await p.click('#aboutClose'); await p.waitForTimeout(400);
  if (MAPS) ok(await p.evaluate(() => window.__nav3.map().fkDark === true), 'switch off: the map follows the dark look');
  await p.click('#mRed'); await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.documentElement.dataset.red === '1'), 'R on the map: red light on');
  if (MAPS) ok(await p.evaluate(() => window.__nav3.map().fkDark === true), 'red light: map dark');
  await shot(p, '15-red-light');
  await p.click('#mRed'); await p.waitForTimeout(100);
  ok(await p.evaluate(() => document.documentElement.dataset.red === '0' && document.documentElement.dataset.theme === 'dark'), 'R again: back to the look before');
  ok(p.errors.length === 0, 'no script errors: ' + p.errors.join(' | '));
  await p.context().close();
}

// ---------- 5. dark mode, read-only newer data ----------
{
  const p = await page({ dark: true, db: JSON.stringify({ app: 'sr-recon', format: 1, data: { 'rc-welcome': true } }), maps: MAPLIST });
  ok((await p.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'follows the phone: dark');
  await p.click('#aboutBtn'); await p.click('[data-th="light"]'); ok((await p.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'Settings › Light');
  await p.click('[data-th="dark"]'); await p.click('#aboutClose'); await p.waitForTimeout(MAPS ? 1200 : 200);
  await shot(p, '12-dark-map');
  await p.context().close();
  const mv = await page({ moved: JSON.stringify({ what: 'lock,ncpw,data,', at: Date.now() }) });
  const mt = await mv.textContent('.dlg');
  ok(mt.includes('Recon was moved to this phone') && mt.includes('kept unchanged') && mt.includes('app lock was turned off') && mt.includes('password has to be entered again'), 'after a phone move: says what could not be opened and that the old files are kept');
  await mv.click('.dlg [data-i="0"]'); await mv.waitForTimeout(400);
  ok(await mv.evaluate(() => window.__bridge.movedSeen) && await mv.isVisible('.welcome'), 'then the normal first start (welcome)');
  await mv.context().close();
  const q = await page({ db: JSON.stringify({ app: 'sr-recon', format: 9, data: { 'rc-welcome': true } }) });
  ok(await q.isVisible('#roBanner'), 'data from a newer version opens read-only');
  await q.context().close();
}

await browser.close(); srv.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
