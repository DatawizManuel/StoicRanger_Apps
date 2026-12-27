/* Tests the Map Manager's computer side (lib/core.js): downloading a region into the Nextcloud folder, maps.json,
   checksums, no half files, updates, removing, routes, and finding the newest daily build. Uses a local test server. */
import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import os from 'os'; import path from 'path'; import crypto from 'crypto';
const require = createRequire(import.meta.url);
const pmx = require('../lib/pmx.js'); const { Core } = require('../lib/core.js');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok  ' : 'FAIL') + ' ' + m); if (!c) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmcore-'));
const tiles = {}; for (let z = 0; z <= 9; z++){ const n = 2 ** z; for (let x = Math.floor(n * 0.52); x <= Math.floor(n * 0.55); x++) for (let y = Math.floor(n * 0.33); y <= Math.floor(n * 0.36); y++) tiles[pmx.zxyToTileId(z, x, y)] = Buffer.from(`t${z}/${x}/${y}`); }
pmx.writeFromTiles(path.join(dir, '20261107.pmtiles'), tiles, { minZoom: 0, maxZoom: 9, meta: { name: 'base' } });
pmx.writeFromTiles(path.join(dir, 'planet.pmtiles'), tiles, { minZoom: 0, maxZoom: 9, tileType: 4 });
const srv = http.createServer((q, r) => {
  const f = path.join(dir, path.basename(q.url)); if (!fs.existsSync(f)){ r.writeHead(404); return r.end(); }
  const all = fs.readFileSync(f), m = /bytes=(\d+)-(\d+)/.exec(q.headers.range || '');
  if (!m){ r.writeHead(200); return r.end(all); } const a = +m[1], b = Math.min(+m[2], all.length - 1);
  r.writeHead(206, { 'Content-Range': `bytes ${a}-${b}/${all.length}` }); r.end(all.subarray(a, b + 1));
});
await new Promise(res => srv.listen(0, res)); const base = 'http://127.0.0.1:' + srv.address().port + '/';
const folder = path.join(dir, 'Nextcloud', 'StoicRanger_Maps');
const core = new Core({ configDir: path.join(dir, 'cfg'), tmpDir: path.join(dir, 'tmp') });
core.saveCfg({ folder, baseUrl: base + '20261107.pmtiles', terrainUrl: base + 'planet.pmtiles' });
const e = await core.estimate('at-wien'); ok(e.bytes > 0 && e.date === '20261107', 'estimate for Vienna: ' + e.bytes + ' bytes, build 2026-11-07');
const phases = new Set(); const entry = await core.download('at-wien', p => phases.add(p.phase));
ok(fs.existsSync(path.join(folder, 'at-wien.pmtiles')) && fs.existsSync(path.join(folder, 'at-wien-terrain.pmtiles')), 'both files are in the Nextcloud folder');
ok(fs.readdirSync(path.join(dir, 'tmp')).length === 0, 'nothing left in the temporary folder');
ok(!fs.readdirSync(folder).some(f => /\.part$|\.tmp/.test(f)), 'no half-written files in the synced folder');
const cat = JSON.parse(fs.readFileSync(path.join(folder, 'maps.json'), 'utf8'));
ok(cat.format === 'FK-1' && cat.maps.length === 1 && cat.maps[0].id === 'at-wien' && cat.maps[0].date === '2026-11-07', 'maps.json lists the map with format and date');
const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, 'at-wien.pmtiles'))).digest('hex');
ok(cat.maps[0].base.sha256 === sha, 'checksum in maps.json matches the file');
ok(['Map', 'Terrain', 'Checking', 'Done'].every(p => phases.has(p)), 'progress phases reported');
ok(fs.existsSync(path.join(folder, 'Routes')), 'Routes folder created');
// update with a newer build keeps one entry
core.saveCfg({ baseUrl: base + '20261107.pmtiles' }); await core.download('at-wien');
ok(core.catalog().maps.length === 1, 'updating keeps one entry');
// routes
const f1 = core.saveRoute('Ridge walk', '<gpx/>'), f2 = core.saveRoute('Ridge walk', '<gpx/>');
ok(f1 === 'Ridge walk.gpx' && f2 === 'Ridge walk (2).gpx', 'route names never overwrite another route');
const f3 = core.saveRoute('Ridge/walk: new', '<gpx/>', f2); ok(f3 === 'Ridge walk new.gpx' && !fs.existsSync(path.join(folder, 'Routes', f2)), 'renaming replaces the old file, unsafe characters removed');
ok(core.routes().length === 2, 'routes listed'); core.deleteRoute(f3); ok(core.routes().length === 1, 'route deleted');
ok(core.saveRoute('x', '<gpx/>', '../../evil.gpx') === 'x.gpx' && fs.existsSync(path.join(dir, 'Nextcloud', 'StoicRanger_Maps', 'Routes', 'x.gpx')), 'paths outside the Routes folder are not touched');
// #32 sightings from SR Recon (format as Recon 0.1.0 exports it)
fs.mkdirSync(path.join(folder, 'Sightings'), { recursive: true });
fs.writeFileSync(path.join(folder, 'Sightings', 'SR-Recon-sightings.gpx'), '<?xml version="1.0"?><gpx version="1.1" creator="SR Recon"><wpt lat="47.2692" lon="11.4041"><time>2026-12-27T11:34:00Z</time><name>#1 People</name><desc>SIGHTING #1\n2 persons &amp; dog</desc><type>People</type><sym>Flag</sym></wpt><wpt lat="999" lon="11"><name>bad</name></wpt></gpx>');
const sg = core.sightings(); ok(sg.files.length === 1 && sg.points.length === 1 && sg.points[0].name === '#1 People' && sg.points[0].type === 'People' && sg.points[0].desc.includes('2 persons & dog') && Math.abs(sg.points[0].lat - 47.2692) < 1e-9, 'sightings GPX from SR Recon read, bad coordinates skipped');
// remove
ok(core.remove('at-wien') && !fs.existsSync(path.join(folder, 'at-wien.pmtiles')) && core.catalog().maps.length === 0, 'remove deletes files and the catalog entry');
// #13 split into parts of max. file size (tiny limit for the test), phone-side join gives the same file
const whole = fs.readFileSync(path.join(dir, '20261107.pmtiles')).length; ok(whole > 600, 'test map big enough to split (' + whole + ' bytes)');
core.partBytes = () => 256; const e2 = await core.download('at-wien');
const c4 = JSON.parse(fs.readFileSync(path.join(folder, 'maps.json'), 'utf8')), mb = c4.maps[0].base;
ok(c4.format === 'FK-2' && mb.parts && mb.parts.length === Math.ceil(mb.bytes / 256) && !fs.existsSync(path.join(folder, 'at-wien.pmtiles')), 'big file split into ' + (mb.parts || []).length + ' parts, maps.json says FK-2');
const joined = Buffer.concat(mb.parts.map(p => fs.readFileSync(path.join(folder, p.file))));
ok(joined.length === mb.bytes && crypto.createHash('sha256').update(joined).digest('hex') === mb.sha256 && mb.parts.every(p => crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, p.file))).digest('hex') === p.sha256), 'parts joined give the whole file; part checksums right');
ok(mb.parts.every((p, i) => p.file === 'at-wien.pmtiles.' + String(i + 1).padStart(3, '0') && p.bytes <= 256), 'parts named .001, .002, … and none bigger than the limit');
ok(core.readMap('at-wien.pmtiles', 240, 40).equals(joined.subarray(240, 280)) && core.readMap('at-wien.pmtiles', 0, 7).toString() === 'PMTiles', 'routes map reads across parts');
ok(fs.readdirSync(path.join(dir, 'tmp')).length === 0, 'split leaves nothing in the temporary folder');
core.partBytes = () => 0; ok(await core.applyPartSize() >= 1 && fs.existsSync(path.join(folder, 'at-wien.pmtiles')) && !fs.readdirSync(folder).some(f => /\.pmtiles\.\d{3}$/.test(f)) && core.catalog().format === 'FK-1', 'no limit: existing parts joined again, FK-1');
ok(crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, 'at-wien.pmtiles'))).digest('hex') === mb.sha256, 'joined file has the right checksum');
core.partBytes = () => 150; ok(await core.applyPartSize() >= 1 && core.catalog().maps[0].base.parts.length === Math.ceil(mb.bytes / 150), 'smaller limit: existing map split again without downloading');
// #12 delete removes all parts; files deleted by hand leave maps.json
const parts = core.catalog().maps[0].base.parts.map(p => p.file); ok(core.remove('at-wien') && !parts.some(f => fs.existsSync(path.join(folder, f))) && !fs.existsSync(path.join(folder, 'at-wien-terrain.pmtiles')), 'Delete removes every part and the terrain');
await core.download('at-wien'); fs.unlinkSync(path.join(folder, core.catalog().maps[0].base.parts[1].file));
const gone = core.tidy(); ok(gone.length === 1 && core.catalog().maps.length === 0, 'map with a part deleted by hand is taken out of maps.json (' + gone.join(', ') + ')');
ok(core.tidy().length === 0, 'tidy again changes nothing');
for (const f of fs.readdirSync(folder)) if (/\.pmtiles/.test(f)) fs.unlinkSync(path.join(folder, f));
delete core.partBytes;
// newest build search: 404 for two days, then a build
let asked = [];
const c2 = new Core({ configDir: path.join(dir, 'cfg2'), tmpDir: path.join(dir, 'tmp2'), now: () => new Date('2026-11-09T10:00:00Z'),
  fetch: async (url, o) => { asked.push(url); return url.endsWith('20261107.pmtiles') ? fetch(base + '20261107.pmtiles', o) : new Response('', { status: 404 }); } });
c2.saveCfg({ folder });
const b = await c2.baseSource(); ok(b.date === '20261107' && asked.length === 3 && asked[0].endsWith('/20261109.pmtiles'), 'newest daily build found by trying back from today');
const c3 = new Core({ configDir: path.join(dir, 'cfg3'), tmpDir: path.join(dir, 'tmp3'), fetch: async () => new Response('', { status: 404 }) }); c3.saveCfg({ folder });
let msg = ''; try { await c3.baseSource(); } catch (err){ msg = err.message; } ok(/No current OpenStreetMap build/.test(msg), 'no build reachable gives a clear message');
// a newer maps.json is never overwritten; a damaged one is kept as a copy
fs.writeFileSync(path.join(folder, 'maps.json'), JSON.stringify({ format: 'FK-3', version: 1, maps: [] }));
let nm = ''; try { core.writeCatalog(core.catalog()); } catch (err){ nm = err.message; } ok(/newer Map Manager/.test(nm) && JSON.parse(fs.readFileSync(path.join(folder, 'maps.json'), 'utf8')).format === 'FK-3', 'newer maps.json is left unchanged');
fs.writeFileSync(path.join(folder, 'maps.json'), JSON.stringify({ format: 'FK-2', version: 1, maps: [] })); core.writeCatalog(core.catalog()); ok(core.catalog().format === 'FK-1', 'FK-2 maps.json is read; FK-1 is written again when nothing is split');
fs.writeFileSync(path.join(folder, 'maps.json'), '{broken');
core.writeCatalog(core.catalog()); ok(fs.readdirSync(folder).some(f => f.startsWith('maps.json.damaged-')) && core.catalog().format === 'FK-1', 'damaged maps.json kept as a copy, then rewritten');
// cancelled download leaves nothing behind
const ac = new AbortController(); ac.abort(); let cm = ''; try { await core.download('at-tirol', null, ac.signal); } catch (err){ cm = err.message; }
ok(cm && !fs.existsSync(path.join(folder, 'at-tirol.pmtiles')) && fs.readdirSync(path.join(dir, 'tmp')).length === 0, 'a stopped download leaves no files (' + cm + ')');
srv.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
