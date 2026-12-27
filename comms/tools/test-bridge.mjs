// SR_Comms bridge contract test (no phone needed): every call the page makes to the Java shell (A.name(...) in
// js/native.js) must exist in MainActivity.Bridge as an @JavascriptInterface method with the same number of
// arguments, and the shell must not contain Java lambdas or method references (they crash after a dx build).
//   node comms/tools/test-bridge.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const JAVA = join(ROOT, 'app/src/main/java/at/stoicranger/comms');
const js = readFileSync(join(ROOT, 'app/src/main/assets/www/js/native.js'), 'utf8');
const main = readFileSync(join(JAVA, 'MainActivity.java'), 'utf8');
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };

// Java side: @JavascriptInterface public <type> name(args)
const java = new Map();
for (const m of main.matchAll(/@JavascriptInterface\s+public\s+[\w<>\[\]]+\s+(\w+)\s*\(([^)]*)\)/g)) java.set(m[1], m[2].trim() ? m[2].split(',').length : 0);
ok(java.size >= 40, 'Bridge has ' + java.size + ' methods');

// JS side: A.name(args) – count top-level commas of the argument list
const calls = new Map();
for (const m of js.matchAll(/\bA\.(\w+)\(/g)) {
  let i = m.index + m[0].length, depth = 1, args = 0, any = false;
  for (; i < js.length && depth > 0; i++) { const ch = js[i]; if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--; else if (ch === ',' && depth === 1) args++; if (depth > 0 && !/\s/.test(ch)) any = true; }
  const n = any ? args + 1 : 0;
  if (!calls.has(m[1])) calls.set(m[1], new Set()); calls.get(m[1]).add(n);
}
for (const [name, ns] of calls) {
  const want = java.get(name);
  ok(want !== undefined && [...ns].every(n => n === want), `native.js → ${name}(${[...ns].join('|')} args) ${want === undefined ? 'missing in Java' : 'Java has ' + want}`);
}
// every page call used by app.js through N.* exists in native.js
const app = readFileSync(join(ROOT, 'app/src/main/assets/www/js/app.js'), 'utf8');
const nNames = new Set([...app.matchAll(/\bN\.(\w+)/g)].map(m => m[1]));
for (const n of nNames) ok(new RegExp('\\b' + n + '\\s*[(:,]').test(js), 'app.js uses N.' + n + ' (defined in native.js)');

// no lambdas / method references in the Java shell
for (const f of readdirSync(JAVA).filter(f => f.endsWith('.java'))) {
  const src = readFileSync(join(JAVA, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
  ok(!/\)\s*->|\w\s*->\s*[{\w(]/.test(src) && !/\w::\w/.test(src), f + ': no lambdas or method references');
}
// manifest rules of the Stoic Ranger standard
const man = readFileSync(join(ROOT, 'app/src/main/AndroidManifest.xml'), 'utf8');
ok(/android:allowBackup="false"/.test(man), 'manifest: allowBackup="false"');
ok(!/android:enableOnBackInvokedCallback/.test(man), 'manifest: no enableOnBackInvokedCallback (standard 8.1)');
ok(/<uses-permission android:name="at.stoicranger.permission.LINK"/.test(man), 'manifest: uses the Stoic Ranger LINK permission (Field Kit link)');
ok(!/<permission android:name="at.stoicranger.permission.LINK"/.test(man), 'manifest: does not declare LINK (a declaration blocks the install next to a Field Kit with another key, 0.2.0)');
ok(/FLAG_SECURE/.test(main), 'MainActivity sets FLAG_SECURE');
ok(/USE_BIOMETRIC/.test(man), 'manifest: USE_BIOMETRIC for fingerprint unlock (0.3.0)');
ok(!/KeyguardManager/.test(main), 'MainActivity: no phone-lock fallback, the own passcode is the only way in (0.3.0)');
// 0.5.0: SR Recon link and the lock-out guard
const lp = readFileSync(join(ROOT, 'app/src/main/java/at/stoicranger/comms/LinkProvider.java'), 'utf8');
ok(/android:name="\.LinkProvider"[\s\S]{0,200}android:exported="true"[\s\S]{0,120}android:permission="at\.stoicranger\.permission\.LINK"/.test(man), 'manifest: LinkProvider exported only behind the LINK signature permission (0.5.0)');
ok(/RECON\.equals\(caller\)/.test(lp) && /sameKey\(/.test(lp) && /no-consent/.test(lp) && /!open && !whileLocked\(c\)\) return err\("locked"\)/.test(lp) && /needs\\":\\"unlock/.test(lp), 'LinkProvider: caller package + same key, consent; while locked only with the switch, starting a share needs a live app (0.6.0)');
ok(/action\.SIGHTING/.test(man), 'manifest: SR Recon sighting intent (0.5.0)');
ok(/dropOrphans/.test(main) && /containsAlias/.test(readFileSync(join(ROOT, 'app/src/main/java/at/stoicranger/comms/Store.java'), 'utf8')), 'Store: prefs copied without their Keystore key are dropped, never opened (0.5.0)');
const bd = readFileSync(join(ROOT, 'tools/build-debug.sh'), 'utf8');
ok(/LambdaMetafactory/.test(bd), 'build-debug.sh fails on LambdaMetafactory');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
