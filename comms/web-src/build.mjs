// node build.mjs  → ../app/src/main/assets/www/lib/mx.js + lib/pkg/*.wasm + lib/THIRD-PARTY-LICENSES.txt
import { build } from 'esbuild';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '../app/src/main/assets/www/lib');
fs.mkdirSync(path.join(out, 'pkg'), { recursive: true });
await build({ entryPoints: [path.join(here, 'entry.mjs')], bundle: true, format: 'esm', platform: 'browser', target: 'chrome100',
  minify: true, legalComments: 'none', outfile: path.join(out, 'mx.js'), define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' });
fs.copyFileSync(path.join(here, 'node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm_bg.wasm'), path.join(out, 'pkg/matrix_sdk_crypto_wasm_bg.wasm'));
const lic = [];
for (const [name, p] of [['matrix-js-sdk', 'matrix-js-sdk'], ['@matrix-org/matrix-sdk-crypto-wasm', '@matrix-org/matrix-sdk-crypto-wasm'], ['jsqr', 'jsqr'], ['qrcode-generator', 'qrcode-generator']]) {
  const dir = path.join(here, 'node_modules', p); const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
  const f = fs.readdirSync(dir).find(n => /^licen[sc]e/i.test(n));
  lic.push(`== ${name} ${pj.version} (${pj.license}) ==\n` + (f ? fs.readFileSync(path.join(dir, f), 'utf8') : '') + '\n');
}
fs.writeFileSync(path.join(out, 'THIRD-PARTY-LICENSES.txt'), 'Bundled into mx.js / pkg by comms/web-src/build.mjs (plus their own dependencies, see package-lock.json).\n\n' + lic.join('\n'));
console.log('lib built:', fs.statSync(path.join(out, 'mx.js')).size, 'bytes');
