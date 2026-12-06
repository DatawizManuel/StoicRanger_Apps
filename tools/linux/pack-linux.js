/* Packs an Electron app for Linux x64 (Electron 33.2.1), the same way the Windows builds use pack.js.
   Usage: node tools/linux/pack-linux.js <staging dir> <out dir> <electron zip dir> <executable name> <app name> */
const { packager } = require('@electron/packager');
const [dir, out, zipDir, executableName, name] = process.argv.slice(2);
(async () => {
  const p = await packager({ dir, out, platform: 'linux', arch: 'x64', electronVersion: '33.2.1', electronZipDir: zipDir || undefined,
    executableName, name, asar: true, overwrite: true, prune: false });
  console.log(p.join('\n'));
})().catch(e => { console.error(e); process.exit(1); });
