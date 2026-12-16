// Renders docs/SR_Comms_User-OnePager.html to docs/SR_Comms_User-OnePager.pdf (A4, one page) with Chromium.
// Run after every change of the one-pager (Manuel 2026-12-15: both guides are kept current and versioned).
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const { chromium } = createRequire(join(DOCS, '..', 'web-src', 'package.json'))('playwright');
const b = await chromium.launch(); const p = await b.newPage();
await p.goto('file://' + join(DOCS, 'SR_Comms_User-OnePager.html')); await p.evaluate(() => document.fonts.ready);
const over = await p.evaluate(() => { const e = document.querySelector('.page'); return e.scrollHeight - e.clientHeight; });
if (over > 0) { console.error('one-pager is ' + over + ' px too long'); process.exit(1); }
await p.pdf({ path: join(DOCS, 'SR_Comms_User-OnePager.pdf'), format: 'A4', printBackground: true, pageRanges: '1' });
if (process.argv[2]) await p.screenshot({ path: process.argv[2], fullPage: true });
await b.close(); console.log('docs/SR_Comms_User-OnePager.pdf written');
