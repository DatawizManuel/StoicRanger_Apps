// Every bridge call the page makes must exist in the Android app (0.1.4, REMARKS #17: the map Download button called
// FKNative.mapDownload, which Recon's MainActivity never had, so nothing happened on the phone).
// Also checks that the fake bridge in tools/test-app.mjs offers nothing the real app lacks, so tests can't hide a gap.
// Run: node recon/tools/check-bridge.mjs (build-debug.sh runs it and stops on a gap).
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'app/src/main/assets/www');
const java = readFileSync(join(ROOT, 'app/src/main/java/at/stoicranger/recon/MainActivity.java'), 'utf8');
const real = new Set([...java.matchAll(/@JavascriptInterface\s+public\s+[\w<>\[\]]+\s+(\w+)\s*\(/g)].map(m => m[1]));
const used = new Map();
for (const dir of ['js', 'map']) for (const f of readdirSync(join(WWW, dir))) {
  if (!f.endsWith('.js') || /\.min\.js$/.test(f)) continue;
  const src = readFileSync(join(WWW, dir, f), 'utf8');
  if (!/FKNative/.test(src)) continue;
  // N.x where N is the bridge (files that alias window.FKNative as N), and FKNative.x everywhere
  const alias = /\bN = window\.FKNative/.test(src);
  const re = alias ? /(?<![\w.$])(?:N|FKNative|window\.FKNative)\.(\w+)/g : /(?<![\w.$])(?:FKNative|window\.FKNative)\.(\w+)/g;
  for (const m of src.matchAll(re)) { if (!used.has(m[1])) used.set(m[1], new Set()); used.get(m[1]).add(dir + '/' + f); }
}
let bad = 0;
for (const [name, files] of used) if (!real.has(name)) { console.log(`MISSING in MainActivity: ${name}  (called in ${[...files].join(', ')})`); bad++; }
const test = readFileSync(join(ROOT, 'tools/test-app.mjs'), 'utf8');
const fake = test.slice(test.indexOf('window.FKNative = {'), test.indexOf('\n  };', test.indexOf('window.FKNative = {')));
for (const m of fake.matchAll(/^\s{4}(\w+):/gm)) if (!real.has(m[1])) { console.log(`Fake bridge offers ${m[1]}, the app does not`); bad++; }
for (const m of fake.matchAll(/,\s(\w+):\s*\(/g)) if (!real.has(m[1])) { console.log(`Fake bridge offers ${m[1]}, the app does not`); bad++; }
console.log(bad ? `\n${bad} bridge gap(s)` : `bridge ok: ${used.size} methods used by the page, all ${real.size} known to the app`);
process.exit(bad ? 1 : 0);
