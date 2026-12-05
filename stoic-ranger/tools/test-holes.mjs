#!/usr/bin/env node
/* Checks the on-device hole finder (app/src/main/assets/www/gun/js/holes.js) on real target photos (remark #27).
   Each photo is opened in headless Chromium the way the app opens it (upright, longest side 1600 px), calibrated as
   in hole-finder-truth.json (centre + ring edge), searched with the same options the "Find holes on phone" button
   uses, and compared with the holes counted by eye. A found mark within 16 px of a real hole counts as correct.
   Passes when at least 94 % of the holes are found and there are at most 10 false marks over all photos.
   The photos are not in the repository (public): pass their folder, or it uses the project files copy.
   Usage: node stoic-ranger/tools/test-holes.mjs [photo folder] [--old views-analyse.js] [--json out.json]
   (--old runs the findHoles() of an older views-analyse.js instead, for a before/after comparison) */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const HERE = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const OLD = opt('--old'), OUT = opt('--json');
const DIR = args[0] || '/mnt/project-files/stoic-ranger-apps/00_docs/test-photos/hole-finder-2026-12-04';
const TRUTH = JSON.parse(fs.readFileSync(path.join(HERE, 'hole-finder-truth.json'), 'utf8'));
if (!fs.existsSync(DIR)) { console.log(`SKIP no photo folder ${DIR}`); process.exit(0); }
const finder = OLD ? null : fs.readFileSync(path.join(HERE, '../app/src/main/assets/www/gun/js/holes.js'), 'utf8');
const oldFn = OLD ? fs.readFileSync(OLD, 'utf8').match(/function findHoles\(E\) \{[\s\S]*?\n\}\n/)[0] : null;

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const page = await browser.newPage();
const blank = path.join(os.tmpdir(), 'sr-holes-blank.html'); fs.writeFileSync(blank, '<!doctype html><html><body></body></html>');
await page.goto(pathToFileURL(blank).href);   // a file:// page, so the photos can be read into a canvas
if (finder) await page.addScriptTag({ content: finder });
const t = TRUTH.preset, ringR = k => t.d10 / 2 + (10 - k) * t.w;
let all = 0, good = 0, bad = 0, ms = 0; const found = {};
for (const [name, c] of Object.entries(TRUTH.photos)) {
  const file = path.join(DIR, name);
  if (!fs.existsSync(file)) { console.log(`SKIP ${name} (not in ${DIR})`); continue; }
  const r = await page.evaluate(async ({ url, c, ring, bd, t, oldFn }) => {
    const im = new Image(); im.src = url; await im.decode();
    const s = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
    cv.width = Math.round(im.naturalWidth * s); cv.height = Math.round(im.naturalHeight * s); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    const ringR = k => t.d10 / 2 + (10 - k) * t.w, holePx = Math.max(3, bd / 2 * c.ringPx / ringR(ring)), ringPx = k => ringR(k) * c.ringPx / ringR(ring);
    const t0 = performance.now(); let holes;
    if (oldFn) { const E = { img: cv, W: cv.width, H: cv.height, cal: { cx: c.cx, cy: c.cy, rpx: c.ringPx, k: ring }, holePx: () => holePx, ringPx };
      holes = (0, eval)('(' + oldFn + ')')(E); }
    else holes = window.RB.holeFinder(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height,
      { cx: c.cx, cy: c.cy, h: holePx, lim: ringPx(11 - (t.rings || 10)) * 1.04 }).holes;
    return { holes: holes.map(h => [Math.round(h.px), Math.round(h.py)]), ms: performance.now() - t0 };
  }, { url: pathToFileURL(file).href, c, ring: TRUTH.ring, bd: TRUTH.bulletMm, t, oldFn });
  // pair found marks with real holes, nearest first
  const pairs = [];
  c.holes.forEach((g, i) => r.holes.forEach((d, j) => { const dd = Math.hypot(g[0] - d[0], g[1] - d[1]); if (dd < 16) pairs.push([dd, i, j]); }));
  pairs.sort((a, b) => a[0] - b[0]); const ug = new Set(), ud = new Set();
  pairs.forEach(([, i, j]) => { if (!ug.has(i) && !ud.has(j)) { ug.add(i); ud.add(j); } });
  all += c.holes.length; good += ug.size; bad += r.holes.length - ud.size; ms += r.ms; found[name] = r.holes;
  console.log(`${name.padEnd(24)} holes ${String(c.holes.length).padStart(2)}  found ${String(ug.size).padStart(2)}  missed ${String(c.holes.length - ug.size).padStart(2)}  false ${String(r.holes.length - ud.size).padStart(2)}  ${Math.round(r.ms)} ms`);
}
await browser.close();
if (OUT) fs.writeFileSync(OUT, JSON.stringify(found));
if (!all) { console.log('SKIP no photos found'); process.exit(0); }
console.log(`TOTAL holes ${all}, found ${good} (${(100 * good / all).toFixed(1)} %), missed ${all - good}, false marks ${bad}, ${Math.round(ms / Object.keys(found).length)} ms per photo`);
const pass = good >= all * .94 && bad <= 10;
console.log(pass ? 'PASS hole finder' : 'FAIL hole finder');
process.exit(pass || OLD ? 0 : 1);
