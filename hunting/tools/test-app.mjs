// SR_Hunting page tests in Chromium (Playwright): the www folder served at the app's origin, once as the Android app
// (fake bridge below) and once as the iPhone web app (no bridge). Run: node hunting/tools/test-app.mjs
// Screenshots go to $SHOTS when set.
import { createRequire } from 'module';
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WWW = path.join(ROOT, 'app/src/main/assets/www');
const ORIGIN = 'https://appassets.androidplatform.net';
const SHOTS = process.env.SHOTS || '';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };

const FAKE = `
  (() => {
  const mem = { db: '', bak: '', photos: {}, lock: false };
  window.__fake = mem;
  const cb = (id, ok, msg) => setTimeout(() => window.FKNativeCallback(id, { ok, msg }), 10);
  window.FKNative = {
    loadDb: () => mem.db,
    loadDbBackup: () => mem.bak,
    saveDb: (j) => { mem.bak = mem.db; mem.db = j; return true; },
    backupDb: (n) => { mem.backups = (mem.backups || []).concat(n); return true; },
    isNight: () => false,
    appInfo: () => JSON.stringify({ version: '0.1.0', code: 1, android: '14', sdk: 34, device: 'Test' }),
    backLog: () => 'Android 14 · Test',
    pickFile: (kind, id) => cb(id, false, 'cancelled'),
    lockInfo: () => JSON.stringify({ set: false, open: true, locked: false, bioAvail: true, bioOn: false, bioNow: false, fails: 0, max: 3, after: 30 }),
    lockNow: () => {}, lockSetup: (id) => cb(id, true, '{"ok":true}'), lockTry: (id) => cb(id, true, '{"ok":true}'), lockRecover: (id) => cb(id, true, '{"ok":true}'),
    lockChange: (id) => cb(id, true, '{"ok":true}'), lockSetRecovery: () => '{"ok":true}', lockWipeArm: () => {}, lockAfter: () => {}, lockOff: () => {},
    lockBioOn: (id) => cb(id, true, ''), lockBioOff: () => {}, lockBioUnlock: (id) => cb(id, true, ''),
    takePhoto: (id, c) => cb(c, false, 'cancelled'), photoSave: (id, b) => { mem.photos[id] = b; return true; }, photoDelete: (id) => { delete mem.photos[id]; return true; },
    saveFile: (name, mime, b64, id) => { mem.saved = { name, mime, len: b64.length }; cb(id, true, name); },
    vibrate: () => {}, movedInfo: () => '{}', movedSeen: () => {}
  };
  })();`;

async function run(android) {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await ctx.route(ORIGIN + '/**', r => {
    const u = new URL(r.request().url()); const f = path.join(ROOT, 'app/src/main/assets', decodeURIComponent(u.pathname));
    if (!u.pathname.startsWith('/www/') || !fs.existsSync(f)) return r.fulfill({ status: 404, body: 'nf' });
    r.fulfill({ status: 200, body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'application/octet-stream' });
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  if (android) await p.addInitScript(FAKE);
  await p.addInitScript(() => { window.__huNow = () => new Date(2027, 0, 10, 12, 0); });
  await p.goto(ORIGIN + '/www/index.html');
  await p.waitForTimeout(300);
  const tag = android ? 'android' : 'web';
  const shot = async n => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, tag + '-' + n + '.png') }); } };
  const txt = async () => p.locator('#scr').innerText();
  const back = async () => p.evaluate(() => FK.back());
  // home
  ok((await p.locator('.tile').count()) === 8, tag + ': 8 tiles');
  ok(/Tage/.test(await txt()), tag + ': countdown');
  await shot('home');
  // Lernfortschritt: start 2027-01-10 (today), enter pages
  await p.click('.tile >> nth=0');
  ok(/Lernfortschritt/i.test(await p.locator('#bar').innerText()), tag + ': lese title');
  await p.fill('#enVal', '45');
  await p.click('[data-a=saveEntry]');
  let D = await p.evaluate(() => window.__hu.D());
  ok(D.r1[0] === 45 && D.log.length === 1, tag + ': entry saved');
  await p.click('[data-a=entryMode][data-v=plus]');
  await p.fill('#enVal', '10');
  await p.click('[data-a=saveEntry]');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.r1[0] === 55, tag + ': plus mode adds');
  const si = await p.evaluate(() => window.__hu.sollInfo());
  ok(si.ist === 55 && si.tp === 773, tag + ': soll ist/total');
  ok(/vor dem Soll|hinter dem Soll/i.test(await txt()), tag + ': soll text');
  // #24 days without study time: 10 days off -> higher pages per day, fewer remaining learning days
  const before = await p.evaluate(() => window.__hu.sollInfo());
  await p.fill('#ofF', '2027-02-01'); await p.fill('#ofT', '2027-02-10'); await p.fill('#ofN', 'Urlaub');
  await p.click('[data-a=offAdd]');
  const after = await p.evaluate(() => window.__hu.sollInfo());
  D = await p.evaluate(() => window.__hu.D());
  ok(D.set.off.length === 1 && D.set.off[0].to === '2027-02-10' && D.set.off[0].note === 'Urlaub', tag + ': off days saved');
  ok(after.offN === 10 && after.remDays === before.remDays - 10 && after.perDay > before.perDay, tag + ': off days leave the soll');
  ok(/Urlaub/.test(await txt()) && /10 Tage nicht gerechnet/i.test(await txt()), tag + ': off days listed');
  await p.fill('#ofF', '2027-03-01'); await p.fill('#ofT', '2027-02-01'); await p.click('[data-a=offAdd]');
  ok((await p.evaluate(() => window.__hu.D())).set.off.length === 1, tag + ': off range must go forward');
  // chapter done -> 2nd pass
  await p.selectOption('#enCh', '4');
  await p.click('[data-a=entryMode][data-v=seite]');
  await p.fill('#enVal', '13');
  await p.click('[data-a=saveEntry]');
  ok(await p.locator('[data-a=start2][data-v="4"]').count() === 1, tag + ': 2nd pass button');
  await p.click('[data-a=start2][data-v="4"]');
  await p.fill('#enVal', '5');
  await p.click('[data-a=saveEntry]');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.r2[4] === 5 && D.r1[4] === 13, tag + ': 2nd pass entry');
  await p.click('[data-a=timerStart]');
  ok(await p.locator('[data-a=timerStop]').count() === 1, tag + ': timer runs');
  await shot('lese');
  ok(await back() === true, tag + ': back from lese');
  ok(await p.locator('.tile').count() === 8, tag + ': back to home');
  // Prüfungsvorbereitung
  await p.click('[data-a=go][data-v=pv]');
  await p.click('[data-a=check][data-v="0"]');
  await p.click('[data-a=learn][data-v=a]');
  await p.click('[data-a=reveal]');
  await shot('card');
  await p.click('[data-a=rate][data-v="2"]');
  D = await p.evaluate(() => window.__hu.D());
  ok(Object.keys(D.srs).length === 1 && D.checks[0], tag + ': card rated, check ticked');
  await back();
  await p.click('[data-a=pvTab][data-v=pruefung]');
  await p.click('[data-a=simStart]');
  for (let i = 0; i < 10; i++) { await p.click('[data-a=simReveal]'); await p.click('[data-a=simTick] >> nth=0'); await p.click('[data-a=simNext]'); }
  ok(/bestanden/i.test(await txt()), tag + ': simulation result');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.sims.length === 1, tag + ': simulation saved');
  await p.click('[data-a=simEnd]');
  await p.click('[data-a=pvTab][data-v=schiessen]');
  const rings = p.locator('[data-i=ring]');
  for (let i = 0; i < 5; i++) await rings.nth(i).fill(String([9, 8, 10, 9, 7][i]));
  await p.waitForTimeout(500);
  ok(/43 Ringe · bestanden/.test(await txt()), tag + ': rifle sum');
  await p.click('[data-a=hit][data-v="0"]'); await p.click('[data-a=hit][data-v="2"]');
  await p.click('[data-a=shotSave]');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.shots.length === 1 && D.shots[0].r.join() === '9,8,10,9,7', tag + ': shot saved');
  await p.click('[data-a=pvTab][data-v=karten]');
  await p.click('[data-a=cardNew]');
  await p.fill('#ceQ', 'Testfrage?'); await p.fill('#ceP', 'Punkt 1\nPunkt 2'); await p.click('[data-a=ceSave]');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.own.length === 1 && D.own[0].pts.length === 2, tag + ': own card');
  await back();
  ok(await p.locator('.tile').count() === 8, tag + ': home after pv');
  // Gesetze
  await p.click('[data-a=go][data-v=ges]');
  await p.fill('[data-i=q]', 'Schusszeit');
  await p.waitForTimeout(100);
  ok(await p.locator('[data-a=par]').count() > 2, tag + ': law search hits');
  ok(await p.evaluate(() => document.activeElement && document.activeElement.dataset.i === 'q'), tag + ': search keeps focus');
  await p.fill('[data-i=q]', '');
  await p.click('[data-a=law][data-v=vo]');
  await p.click('[data-a=par] >> text=Schuss- und Schonzeit');
  ok(/16\.08\. – 15\.11\./.test(await txt()), tag + ': § 27 full text');
  await p.click('[data-a=fav]');
  await shot('par');
  await back(); await back();
  ok(/Gemerkt/i.test(await txt()), tag + ': fav listed');
  await back();
  // Wildtiere
  await p.click('[data-a=go][data-v=wild]');
  ok(await p.locator('[data-a=sp]').count() === 64, tag + ': 64 species');
  ok(await p.evaluate(() => { const H = window.HU; let n = 0; H.WILD.forEach(g => g.items.forEach(x => { if (H.SPECIES[x[0]] && H.SPECIES[x[0]].secs.length === 6) n++; })); H.PFL.forEach(g => g.items.forEach(x => { if (H.PLANTS[x[0]] && H.PLANTS[x[0]].besch) n++; })); return n; }) === 141, tag + ': all 64 animals and 77 plants have a profile');
  ok(await p.locator('text=Steckbrief folgt').count() === 0, tag + ': no "Steckbrief folgt" left');
  await p.click('[data-a=wf][data-v=sz]');
  const nsz = await p.locator('[data-a=sp]').count();
  ok(nsz > 20 && nsz < 64, tag + ': filter Schusszeit ' + nsz);
  await p.click('[data-a=wf][data-v=alle]');
  await p.click('[data-a=sp][data-v=gams]');
  ok(/Krucken/.test(await txt()) && /01\.08\.–31\.12\./.test(await txt()), tag + ': gams profile');
  await shot('gams');
  await back();
  await p.click('[data-a=sp][data-v=uhu]');
  ok(/ganzjährig geschont/.test(await txt()), tag + ': uhu status');
  await back(); await back();
  // Pflanzen
  await p.click('[data-a=go][data-v=pflanzen]');
  ok(await p.locator('[data-a=pl]').count() === 77, tag + ': 77 plants');
  await p.fill('[data-i=pq]', 'weide');
  ok(await p.locator('[data-a=pl]').count() === 5, tag + ': plant search');
  await p.fill('[data-i=pq]', '');
  await p.click('[data-a=pl][data-v=tanne]');
  ok(/Pfahlwurzler/.test(await txt()) && await p.locator('.roots .on').innerText() === 'Pfahlwurzler', tag + ': tanne root');
  await back(); await back();
  // Jägersprache
  await p.click('[data-a=go][data-v=sprache]');
  await p.click('[data-a=quizPick] >> nth=0');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.quiz.n === 1, tag + ': quiz counted');
  await p.fill('[data-i=sq]', 'Lunte');
  ok(/Schwanz des Fuchses/.test(await txt()), tag + ': dictionary search');
  await back();
  // Jagdzeiten on 10 Jan 2027
  await p.click('[data-a=go][data-v=zeiten]');
  const z = await txt();
  ok(/Feld- und Schneehasen/.test(z) && !/Mehrjährige Böcke/.test(z), tag + ': open seasons 10.01.');
  await back();
  // Kurs
  await p.click('[data-a=go][data-v=kurs]');
  await p.click('[data-a=unitNew]');
  await p.fill('#uTt', 'Rotwild'); await p.fill('#uN', 'Notiz');
  await p.selectOption('#uC', '0');
  D = await p.evaluate(() => window.__hu.D());
  ok(D.units.length === 1 && D.units[0].t === 'Rotwild' && D.units[0].note === 'Notiz' && D.units[0].ch === '0', tag + ': unit saved');
  await back();
  ok(/Rotwild/.test(await txt()), tag + ': unit listed');
  await back();
  // settings
  await p.click('[aria-label=Einstellungen]');
  await p.click('[data-a=tileHide][data-v=kurs]');
  await p.click('[data-a=theme][data-v=dark]');
  ok(await p.evaluate(() => document.documentElement.dataset.theme) === 'dark', tag + ': dark theme');
  await shot('settings-dark');
  await back();
  ok(await p.locator('.tile').count() === 7, tag + ': hidden tile');
  await shot('home-dark');
  if (android) {
    await p.click('[aria-label=Einstellungen]');
    await p.click('[data-a=xlsxOut]');
    await p.waitForTimeout(300);
    const saved = await p.evaluate(() => window.__fake.saved);
    ok(saved && /\.xlsx$/.test(saved.name) && saved.len > 1000, tag + ': excel export');
    await back();
  }
  await p.waitForTimeout(2600);
  // Back standard on home: first press shows hint, second closes
  ok(await back() === true, tag + ': first back on home stays');
  ok(/nochmal Zurück/.test(await p.locator('#toast').innerText()), tag + ': close hint');
  ok(await back() === false, tag + ': second back closes');
  // persistence: reload keeps data
  if (android) {
    const db = await p.evaluate(() => { window.__hu && FKStore.flush(); return window.__fake.db; });
    ok(JSON.parse(db).data.hu.r1[0] === 55, tag + ': saved to encrypted db (bridge)');
  } else {
    await p.evaluate(() => FKStore.flush());
    await p.reload(); await p.waitForTimeout(300);
    ok((await p.evaluate(() => window.__hu.D())).r1[0] === 55, tag + ': kept after reload');
  }
  ok(errs.length === 0, tag + ': no page errors ' + errs.join(' | '));
  await b.close();
}
await run(true);
await run(false);
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
