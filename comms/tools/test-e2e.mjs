// SR_Comms end-to-end test: the real web app (www/) in Chromium, several "phones" (separate browser profiles) against a
// real SR_Comms server (Postgres + Synapse + ntfy, same config as on the Pi). No phone needed.
//   eval "$(comms/tools/test-server.sh up)"   # throwaway server on 127.0.0.1:18008
//   node comms/tools/test-e2e.mjs
// Covers: admin login, invite codes, registration by invite link, used code refused, QR verification (green, real QR
// decoding through a fake camera), call verification with 7 symbols (orange), end-to-end encrypted chat, send rules,
// "Nur Grün" groups, self-deleting messages, encrypted attachments, location once/live + copy position (MGRS),
// manual downgrade to grey, Back button, retention, restart with the encrypted local store, content-free push via ntfy.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHmac, randomBytes } from 'node:crypto';
const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(HERE, '..', 'web-src', 'package.json'));
const { chromium } = require('playwright');

const HS = process.env.SRC_TEST_HS || 'http://127.0.0.1:18008';
const NTFY = process.env.SRC_TEST_NTFY || 'http://127.0.0.1:12586';
const SECRET = process.env.SRC_TEST_SECRET;
if (!SECRET) { console.error('SRC_TEST_SECRET missing: run  eval "$(comms/tools/test-server.sh up)"  first'); process.exit(2); }
const WWW = join(HERE, '..', 'app', 'src', 'main', 'assets', 'www');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.txt': 'text/plain' };
const srv = createServer(async (q, r) => { try { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const b = await readFile(join(WWW, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); } });
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const URL0 = `http://127.0.0.1:${srv.address().port}/index.html`;

let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const SHOTS = process.env.SRC_SHOTS || '';   // folder: save screenshots for the guides
const shot = async (p, name) => { if (SHOTS) { await sleep(400); await p.screenshot({ path: join(SHOTS, name + '.png') }); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RUN = randomBytes(3).toString('hex');
const PW = 'Test-Passwort-' + RUN + '!';

// Admin account the way setup.sh makes it (register_new_matrix_user -a = shared-secret registration)
async function makeAdmin(user, pw) {
  const { nonce } = await (await fetch(HS + '/_synapse/admin/v1/register')).json();
  const mac = createHmac('sha1', SECRET).update([nonce, user, pw, 'admin'].join('\0')).digest('hex');
  const r = await fetch(HS + '/_synapse/admin/v1/register', { method: 'POST', body: JSON.stringify({ nonce, username: user, password: pw, admin: true, mac }) });
  const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j.user_id;
}

const phones = [];
const browser = await chromium.launch({ args: ['--no-proxy-server'] });
const errors = [];
async function phone(name) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1, geolocation: { latitude: 47.263, longitude: 11.395, accuracy: 8 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'], acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => { errors.push(name + ': ' + e.message); console.log('[' + name + ' pageerror]', e.message); });
  page.on('console', m => { if (process.env.SRC_DEBUG || m.type() === 'error' && !/Failed to load resource|M_NOT_FOUND|net::ERR|status of 4\d\d/.test(m.text())) console.log('[' + name + ' console]', m.text().slice(0, 300)); });
  await page.goto(URL0); await page.waitForFunction(() => window.SRC_READY);
  page.ctx = ctx; page.who = name; phones.push(page); return page;
}
const sheetSel = '.veil:last-of-type .sheet';
const lastSheet = p => p.locator('.veil').last();
const level = (p, uid) => p.evaluate(u => SRC._test.level(u), uid);
const waitLevel = (p, uid, lv, ms) => p.waitForFunction(([u, l]) => SRC._test.level(u) === l, [uid, lv], { timeout: ms || 30000 });
const uidOf = p => p.evaluate(() => SRC._debug().session.userId);
async function openChatWith(p, text) { await p.locator('.row', { hasText: text }).first().click(); await p.waitForSelector('#msgs'); }
async function backTo(p, name) { for (let i = 0; i < 6; i++) { const n = await p.evaluate(() => document.querySelector('#app').dataset.screen || ''); if (n.startsWith(name) && !(await p.$('.veil'))) return; await p.evaluate(() => SRC.back()); await sleep(150); } }
async function send(p, text, timerClicks) {
  for (let i = 0; i < (timerClicks || 0); i++) await p.click('#cTimer');
  await p.fill('#draft', text); await p.click('#cSend');
}
async function waitHome(p) {
  await p.waitForFunction(() => document.querySelector('#bAdd') || (document.querySelector('#sErr') && document.querySelector('#sErr').innerText) || /fehlgeschlagen/.test(document.body.innerText), null, { timeout: 60000 });
  if (!(await p.$('#bAdd'))) throw new Error(p.who + ': not started: ' + ((await p.$('#sErr')) ? await p.innerText('#sErr') : await p.innerText('#app')));
}
const seeText = (p, text, ms) => p.waitForFunction(t => document.querySelector('#msgs') && document.querySelector('#msgs').textContent.toLowerCase().includes(t.toLowerCase()), text, { timeout: ms || 30000 });

try {
  /* ---------------- the server is closed */
  const reg = await (await fetch(HS + '/_matrix/client/v3/register', { method: 'POST', body: JSON.stringify({ username: 'fremd' + RUN, password: PW }) })).json();
  ok(reg.flows && reg.flows.every(f => f.stages.includes('m.login.registration_token')), 'server: registration only with an invite code');
  ok((await fetch(HS + '/_matrix/federation/v1/version')).status !== 200, 'server: no federation (closed to other Matrix servers)');
  ok((await fetch(HS + '/_matrix/key/v2/server')).status !== 200, 'server: no federation key endpoint');

  /* ---------------- admin login and invite codes */
  const adminName = 'chef' + RUN; const adminId = await makeAdmin(adminName, PW);
  const M = await phone('admin');
  ok(await M.isVisible('#mLogin'), 'setup screen shows Einladung / Anmelden');
  await shot(M, '01-setup');
  await M.click('#mLogin');
  await M.fill('#sServer', HS); await M.fill('#sUser', adminName); await M.fill('#sPw', PW);
  await M.click('#sGo');
  await waitHome(M);
  ok(true, 'admin logs in, keys set up (cross-signing), chat list shown');
  await M.waitForFunction(() => document.querySelector('.bar .sub') && /Verbunden/.test(document.querySelector('.bar .sub').innerText), null, { timeout: 20000 });
  ok(true, 'status shows "Verbunden · geschlossener Server"');
  ok(await M.evaluate(() => SRC._debug().client.getCrypto().isCrossSigningReady()), 'admin: cross-signing ready');

  async function invite() {
    await M.click('#bAdd'); await lastSheet(M).locator('[data-a=invite]').click();
    await M.waitForSelector('.sheet .kv .mono'); const code = (await M.locator('.sheet .kv .mono').nth(1).innerText()).trim();
    const hasQr = await M.isVisible('.sheet .qrbox svg');
    await shot(M, '02-invite');
    await M.evaluate(() => SRC.back()); return { code, hasQr };
  }
  const invB = await invite(), invC = await invite();
  ok(invB.code.length >= 8 && invB.code !== invC.code && invB.hasQr, 'admin creates one-time invite codes with QR (' + invB.code.length + ' chars)');
  ok(!(await M.$('.veil')), 'Back closes the invite sheet');

  /* ---------------- registration by invite link */
  async function register(p, user, name, code) {
    await p.evaluate(([s, c]) => SRC.invite(s, c), [HS, code]);
    ok(await p.inputValue('#sServer') === HS && await p.inputValue('#sCode') === code, p.who + ': invite link fills in server and code');
    await p.fill('#sUser', user); await p.fill('#sName', name); await p.fill('#sPw', PW); await p.fill('#sPw2', PW);
    await p.click('#sGo'); await waitHome(p);
  }
  const B = await phone('bert'), C = await phone('clara');
  await register(B, 'bert' + RUN, 'Bert Huber', invB.code);
  await register(C, 'clara' + RUN, 'Clara Moser', invC.code);
  const bId = await uidOf(B), cId = await uidOf(C);
  ok(bId === '@bert' + RUN + ':stoicranger', 'registered user id ' + bId);
  const D = await phone('dora');
  await D.evaluate(([s, c]) => SRC.invite(s, c), [HS, invB.code]);
  await D.fill('#sUser', 'dora' + RUN); await D.fill('#sPw', PW); await D.fill('#sPw2', PW); await D.click('#sGo');
  await D.waitForFunction(() => document.querySelector('#sErr').innerText.length > 0, null, { timeout: 20000 });
  ok(/ungültig|verbraucht/.test(await D.innerText('#sErr')), 'used invite code is refused: "' + (await D.innerText('#sErr')) + '"');
  await D.fill('#sCode', 'falsch'); await D.click('#sGo'); await D.waitForTimeout(1500);
  ok(/ungültig|verbraucht/.test(await D.innerText('#sErr')), 'wrong invite code is refused');
  await D.click('#mLogin'); await D.fill('#sServer', HS); await D.fill('#sUser', 'bert' + RUN); await D.fill('#sPw', 'falsch-falsch-falsch'); await D.click('#sGo');
  await D.waitForFunction(() => /falsch/.test(document.querySelector('#sErr').innerText), null, { timeout: 20000 });
  ok(true, 'wrong password: "' + (await D.innerText('#sErr')) + '"');
  await D.ctx.close();

  /* ---------------- QR verification in person → green */
  await M.evaluate(u => { SRC._test.startContact(u, 'qr'); }, bId);
  await B.waitForSelector('.row:has-text("Einladung")', { timeout: 30000 });
  ok(await level(M, bId) === 'grey', 'new contact starts grey');
  await B.click('.row:has-text("Einladung")'); await lastSheet(B).locator('[data-a=yes]').click();
  await B.waitForSelector('.sheet [data-a=qr]', { timeout: 40000 });
  ok(true, 'B gets the verification request (QR or call)');
  await shot(B, '03-request');
  await B.click('.sheet [data-a=qr]');
  await B.waitForSelector('.sheet .qrbox svg', { timeout: 20000 }); await M.waitForSelector('.sheet [data-a=scan]', { timeout: 20000 });
  const qrSvg = await B.locator('.sheet .qrbox svg').evaluate(e => e.outerHTML);
  await shot(B, '04-qr');
  // fake camera on M that films B's screen: the real jsQR decoding runs on it
  await M.evaluate(svg => {
    navigator.mediaDevices.getUserMedia = async () => {
      const cv = document.createElement('canvas'); cv.width = 480; cv.height = 480; const g = cv.getContext('2d');
      const img = new Image(); img.src = 'data:image/svg+xml;base64,' + btoa(svg.replace('<svg ', '<svg width="400" height="400" '));
      await img.decode(); const draw = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, 480, 480); g.drawImage(img, 40, 40, 400, 400); }; draw(); setInterval(draw, 100);
      return cv.captureStream(10);
    };
  }, qrSvg);
  await M.click('.sheet [data-a=scan]');
  await B.waitForSelector('.sheet [data-a=yes]', { timeout: 30000 });
  ok(/gescannt/.test(await B.innerText('.sheet h2')), 'B is asked "Code gescannt?" after M scanned the QR');
  await B.click('.sheet [data-a=yes]');
  await waitLevel(M, bId, 'green'); await waitLevel(B, await uidOf(M), 'green');
  ok(true, 'QR in person → both see each other as GREEN');

  /* ---------------- verification in a call (7 symbols) → orange */
  await backTo(M, 'list');
  await M.evaluate(u => { SRC._test.startContact(u, 'sas'); }, cId);
  await C.waitForSelector('.row:has-text("Einladung")', { timeout: 30000 });
  await C.click('.row:has-text("Einladung")'); await lastSheet(C).locator('[data-a=yes]').click();
  await C.waitForSelector('.sheet [data-a=sas]', { timeout: 40000 }); await C.click('.sheet [data-a=sas]');
  await M.waitForSelector('.sheet .sas', { timeout: 30000 }); await C.waitForSelector('.sheet .sas', { timeout: 30000 });
  const emM = await M.innerText('.sheet .sas'), emC = await C.innerText('.sheet .sas');
  await shot(C, '05-symbols');
  ok(emM === emC && emM.split('\n').filter(Boolean).length >= 14, 'both phones show the same 7 symbols with German names: ' + emM.replace(/\n/g, ' ').slice(0, 60) + '…');
  await M.click('.sheet [data-a=yes]'); await C.click('.sheet [data-a=yes]');
  await waitLevel(M, cId, 'orange'); await waitLevel(C, adminId, 'orange');
  ok(true, 'call with symbols → both see each other as ORANGE');

  /* ---------------- chat, end-to-end encrypted */
  await backTo(M, 'list'); await openChatWith(M, 'Bert');
  ok(!(await M.isDisabled('#draft')), 'green chat: sending allowed');
  await send(M, 'Treffpunkt 0600 Parkplatz');
  await backTo(B, 'list'); await openChatWith(B, adminName);
  await seeText(B, 'Treffpunkt 0600 Parkplatz'); ok(true, 'B reads M\'s message (decrypted)');
  const raw = await B.evaluate(() => { const r = SRC._debug().client.getRooms().find(x => x.getLiveTimeline().getEvents().some(e => e.getContent().body === 'Treffpunkt 0600 Parkplatz')); const e = r.getLiveTimeline().getEvents().find(e => e.getContent().body === 'Treffpunkt 0600 Parkplatz'); return { wire: e.getWireType(), enc: e.isEncrypted() }; });
  ok(raw.wire === 'm.room.encrypted' && raw.enc, 'message travelled as m.room.encrypted');
  await send(B, 'Verstanden.'); await seeText(M, 'Verstanden.'); ok(true, 'M reads B\'s reply');
  ok(await M.innerText('.pill') .then(t => /Ende-zu-Ende/.test(t)), 'chat shows the end-to-end pill');

  /* ---------------- self-deleting message (#12) */
  await send(M, 'Nur eine Stunde sichtbar', 1);
  await seeText(B, 'Nur eine Stunde sichtbar');
  ok(/verschwindet in (60 Min|1 Std)/.test(await B.innerText('#msgs')), 'timer "1 Std": receiver sees "verschwindet in …"');
  ok(/immer/.test(await M.innerText('#cTimer')), 'timer goes back to "immer" after sending');
  const roomMB = await M.evaluate(() => SRC._debug().client.getRooms().find(r => r.name && r.getLiveTimeline().getEvents().some(e => e.getContent().body === 'Verstanden.')).roomId);
  await M.evaluate(rid => SRC._debug().client.sendEvent(rid, 'm.room.message', { msgtype: 'm.text', body: 'Gleich weg', 'at.stoicranger.comms.expires': Date.now() + 4000 }), roomMB);
  await seeText(B, 'Gleich weg');
  await B.waitForFunction(() => !document.querySelector('#msgs').innerText.includes('Gleich weg'), null, { timeout: 40000 });
  ok(true, 'expired message disappears on the receiver');
  await M.waitForFunction(rid => SRC._debug().client.getRoom(rid).getLiveTimeline().getEvents().some(e => e.isRedacted()), roomMB, { timeout: 40000 });
  ok(true, 'sender deletes the expired message on the server (redaction)');

  /* ---------------- attachments, encrypted (Matrix v2) */
  const fileBytes = randomBytes(300 * 1024);
  await M.click('#cAttach');
  const [fc] = await Promise.all([M.waitForEvent('filechooser'), lastSheet(M).locator('[data-a=file]').click()]);
  await fc.setFiles({ name: 'lageplan.bin', mimeType: 'application/octet-stream', buffer: fileBytes });
  await seeText(B, 'lageplan.bin', 40000);
  const [dl] = await Promise.all([B.waitForEvent('download'), B.locator('[data-act=fopen]').last().click()]);
  const got = await readFile(await dl.path());
  ok(Buffer.compare(got, fileBytes) === 0, 'attachment (300 KB) arrives byte-identical after decryption');
  const up = await B.evaluate(() => { const r = SRC._debug().client.getRooms(); for (const x of r) for (const e of x.getLiveTimeline().getEvents()) { const c = e.getContent(); if (c.body === 'lageplan.bin') return c.file.url; } });
  const plainOnServer = await (await fetch(HS + '/_matrix/client/v1/media/download/' + up.slice(6), { headers: { Authorization: 'Bearer ' + (await B.evaluate(() => SRC._debug().session.token)) } })).arrayBuffer();
  ok(Buffer.compare(Buffer.from(plainOnServer), fileBytes) !== 0 && plainOnServer.byteLength === fileBytes.length, 'server only stores the encrypted file');

  /* ---------------- location (#18, #20), only green */
  await M.click('#cAttach');
  ok(!(await lastSheet(M).locator('[data-a=loc]').isDisabled()) && !(await lastSheet(M).locator('[data-a=vault]').isDisabled()), 'green contact: Vault package and location allowed');
  await lastSheet(M).locator('[data-a=loc]').click(); await lastSheet(M).locator('[data-a=now]').click();
  await seeText(B, '47.26300, 11.39500'); ok(true, 'location once: B sees 47.26300, 11.39500');
  await B.locator('[data-act=copy]').last().click();
  await B.waitForFunction(() => document.querySelector('#mgrsTxt') && !/MGRS…/.test(document.querySelector('#mgrsTxt').innerText));
  const mgrs = await B.innerText('#mgrsTxt'); ok(/^32T [A-Z]{2} \d{5} \d{5}$/.test(mgrs), 'copy position offers MGRS ' + mgrs);
  await lastSheet(B).locator('[data-a=dec]').click();
  ok(await B.evaluate(() => navigator.clipboard.readText()) === '47.26300, 11.39500', 'copy position puts "47.26300, 11.39500" on the clipboard');
  await M.click('#cAttach'); await lastSheet(M).locator('[data-a=loc]').click(); await lastSheet(M).locator('[data-m="15"]').click();
  await seeText(B, 'Live-Standort · noch 15 Min'); await shot(B, '06-chat'); ok(true, 'live location 15 min: B sees "noch 15 Min"');
  await M.waitForSelector('[data-act=stoplive]'); await M.locator('[data-act=stoplive]').last().click();
  await seeText(B, 'Live-Standort beendet'); ok(true, 'stop sharing: B sees "Live-Standort beendet"');

  /* ---------------- orange contact: chat yes, Vault/location no */
  await backTo(M, 'list'); await openChatWith(M, 'Clara');
  ok(/Orange/.test(await M.innerText('#cBanner')), 'orange chat shows the "Vorläufig (Orange)" banner');
  await shot(M, '07-orange');
  await send(M, 'Hallo Clara'); await backTo(C, 'list'); await openChatWith(C, adminName); await seeText(C, 'Hallo Clara');
  ok(true, 'orange contact can read messages');
  await M.click('#cAttach');
  ok(await lastSheet(M).locator('[data-a=vault]').isDisabled() && await lastSheet(M).locator('[data-a=loc]').isDisabled(), 'orange contact: Vault package and location blocked');
  await M.evaluate(() => SRC.back());

  /* ---------------- groups, "Nur Grün" */
  await backTo(M, 'list'); await M.click('#bAdd'); await lastSheet(M).locator('[data-a=group]').click();
  await M.fill('#gName', 'Team Grün ' + RUN);
  await M.check(`[data-u="${cId}"]`); await lastSheet(M).locator('[data-a=ok]').click();
  ok(/nur grüne/i.test(await M.innerText('#gErr')), '"Nur Grün" group refuses an orange member');
  await M.uncheck(`[data-u="${cId}"]`); await M.check(`[data-u="${bId}"]`); await lastSheet(M).locator('[data-a=ok]').click();
  await M.waitForSelector('#msgs', { timeout: 30000 });
  await B.evaluate(() => SRC.back()); await backTo(B, 'list');
  await B.waitForSelector('.row:has-text("Team Grün")', { timeout: 30000 });
  await B.click('.row:has-text("Team Grün")'); await lastSheet(B).locator('[data-a=yes]').click(); await B.waitForSelector('#msgs', { timeout: 30000 });
  await send(M, 'Lage um 18 Uhr'); await seeText(B, 'Lage um 18 Uhr');
  ok(true, '"Nur Grün" group: green member reads the message');
  const gInfo = await M.evaluate(() => { const c = SRC._debug().client; const r = c.getRooms().find(x => /Team Grün/.test(x.name)); const e = r.currentState.getStateEvents('m.room.encryption', '').getContent(); return { e, g: r.currentState.getStateEvents('at.stoicranger.comms.green_only', '').getContent() }; });
  ok(gInfo.g.enabled && gInfo.e.rotation_period_ms === 86400000 && gInfo.e.rotation_period_msgs === 100, 'group key rotates daily / every 100 messages, green_only state set');
  await M.click('#cShield'); await M.click('#iInvite');
  ok(!(await lastSheet(M).innerText()).includes('Clara'), '"Person einladen" in a green-only group does not offer orange contacts');
  await M.evaluate(() => SRC.back()); await M.evaluate(() => SRC.back());
  // open group with the orange member
  await backTo(M, 'list'); await M.click('#bAdd'); await lastSheet(M).locator('[data-a=group]').click();
  await M.fill('#gName', 'Offen ' + RUN); await M.uncheck('#gGreen'); await M.check(`[data-u="${cId}"]`); await M.check(`[data-u="${bId}"]`);
  await lastSheet(M).locator('[data-a=ok]').click(); await M.waitForSelector('#msgs', { timeout: 30000 });
  await M.click('#cAttach');
  ok(await lastSheet(M).locator('[data-a=vault]').isDisabled(), 'normal group: Vault package / location blocked ("Nur in Gruppen Nur Grün")');
  await M.evaluate(() => SRC.back());
  await backTo(C, 'list'); await C.waitForSelector('.row:has-text("Offen")', { timeout: 30000 }); await C.click('.row:has-text("Offen")'); await lastSheet(C).locator('[data-a=yes]').click(); await C.waitForSelector('#msgs', { timeout: 30000 });
  await send(M, 'Alle zusammen'); await seeText(C, 'Alle zusammen'); ok(true, 'normal group: orange member reads');

  /* ---------------- B and C never verified each other: grey for each other */
  ok(await level(C, bId) === 'grey', 'C sees B as grey (each green/orange member verifies for themselves, #14)');
  await C.waitForFunction(() => document.querySelector('#draft') && document.querySelector('#draft').disabled, null, { timeout: 10000 });
  ok(/Grau/.test(await C.innerText('#cBanner')), 'group with a grey member (for C): sending blocked with reason');

  /* ---------------- manual downgrade to grey (#11) */
  await backTo(M, 'list'); await openChatWith(M, 'Clara'); await M.click('#cShield');
  await M.click('#iGrey'); await lastSheet(M).locator('[data-a=yes]').click();
  ok(await level(M, cId) === 'grey', 'manual "Auf Grau zurückstufen" → grey');
  await M.evaluate(() => SRC.back()); await M.waitForSelector('#draft');
  ok(await M.isDisabled('#draft') && /Grau/.test(await M.innerText('#cBanner')), 'grey contact: composer locked, red banner');
  await M.waitForTimeout(2000);
  ok(await level(M, cId) === 'grey', 'no automatic change back after downgrade');

  /* ---------------- Back button (standard 8.1) */
  await backTo(M, 'list'); await M.click('#bSet'); await M.waitForSelector('#pLock');
  ok(await M.evaluate(() => SRC.back()) === true && (await M.evaluate(() => document.querySelector('#app').dataset.screen)) === 'list', 'Back: settings → chat list');
  ok(await M.evaluate(() => SRC.back()) === true && /noch einmal/.test(await M.innerText('#toastText')), 'Back on the list: "Zum Schließen noch einmal Zurück drücken"');
  ok(await M.evaluate(() => SRC.back()) === false, 'second Back within 2 s closes the app');
  await M.waitForTimeout(2100); ok(await M.evaluate(() => SRC.back()) === true, 'after 2 s it asks again');

  /* ---------------- retention (admin only) */
  await backTo(M, 'list'); await shot(M, '08-list'); await M.click('#bSet'); ok(await M.isVisible('#pRet'), 'admin sees "Server löscht Nachrichten nach"');
  await shot(M, '09-settings');
  await backTo(B, 'list'); await B.click('#bSet'); await B.waitForSelector('#pLock');
  ok(!(await B.isVisible('#pRet')), 'non-admin does not see the retention setting');
  await B.evaluate(() => SRC.back());
  await M.click('#pRet'); await M.waitForTimeout(1500);
  const ret = await M.evaluate(() => { const r = SRC._debug().client.getRooms().find(x => /Team Grün/.test(x.name)); const e = r.currentState.getStateEvents('m.room.retention', ''); return e && e.getContent().max_lifetime; });
  ok(ret === 90 * 86400e3, 'retention 30 → 90 days set on the admin\'s rooms (' + ret + ')');

  /* ---------------- push without content (ntfy, UnifiedPush) */
  const topic = 'up' + RUN + randomBytes(4).toString('hex');
  await M.evaluate(ep => SRC.pushEndpoint(ep), NTFY + '/' + topic + '?up=1');
  const pushers = await M.evaluate(() => SRC._debug().client.getPushers());
  ok(pushers.pushers.some(p => p.pushkey.includes(topic) && p.data.format === 'event_id_only'), 'pusher registered with format event_id_only');
  await backTo(B, 'list'); await openChatWith(B, adminName);
  await send(B, 'Geheimer Inhalt XY');
  let pushed = ''; for (let i = 0; i < 20 && !pushed; i++) { await sleep(1000); pushed = await (await fetch(NTFY + '/' + topic + '/json?poll=1')).text(); }
  ok(pushed.length > 0, 'ntfy received a push for the new message');
  ok(!/Geheimer|Inhalt|Bert|bert/.test(pushed), 'push holds no message content and no sender: ' + pushed.slice(0, 160));

  /* ---------------- restart: encrypted local store keeps the keys */
  await B.reload(); await B.waitForFunction(() => window.SRC_READY); await waitHome(B);
  await openChatWith(B, adminName); await seeText(B, 'Treffpunkt 0600 Parkplatz', 40000);
  ok(true, 'after restart B still reads old messages (keys from the encrypted local store)');
  ok(await level(B, adminId) === 'green', 'after restart the trust level is still green');
  const dbs = await B.evaluate(async () => (await indexedDB.databases()).map(d => d.name));
  ok(dbs.some(n => /^srcomms-/.test(n)), 'crypto store is the SR_Comms one (' + dbs.filter(n => /srcomms/.test(n)).length + ' databases)');

  /* ---------------- log out wipes the device */
  await backTo(C, 'list'); await C.click('#bSet'); await C.click('#pOut'); await lastSheet(C).locator('[data-a=yes]').click();
  await C.waitForSelector('#mInvite', { timeout: 30000 });
  ok(await C.evaluate(() => localStorage.getItem('src-session')) === null, 'log out: session removed, back on the setup screen');

  /* ---------------- map download job (Field Kit format FK-2, split files) */
  const job = await M.evaluate(() => SRC._test_mapJobFor({ id: 'tirol', name: 'Tirol', base: { file: 'tirol.pmtiles', bytes: 300, sha256: 'ab', parts: [{ file: 'tirol.pmtiles.001', bytes: 200, sha256: 'x' }, { file: 'tirol.pmtiles.002', bytes: 100, sha256: 'y' }] }, terrain: { file: 'tirol-terrain.pmtiles', bytes: 50 } }, '/StoicRanger_Maps/', true));
  ok(job.files.length === 2 && job.files[0].pieces.length === 2 && job.files[0].pieces[1].path === '/StoicRanger_Maps/tirol.pmtiles.002' && job.files[1].pieces[0].path === '/StoicRanger_Maps/tirol-terrain.pmtiles' && job.meta.name === 'Tirol' && job.wifi, 'map download job in the Field Kit format (FK-2 parts, terrain)');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
} catch (e) {
  fails++; console.log('FAIL exception:', e.message.split('\n').slice(0, 6).join('\n'));
  for (const p of phones) { try { console.log('  [' + p.who + '] screen=' + (await p.evaluate(() => document.querySelector('#app').dataset.screen)) + ' toast="' + (await p.innerText('#toastText')) + '" sheet="' + ((await p.$('.veil')) ? (await p.locator('.veil').last().innerText()).replace(/\s+/g, ' ').slice(0, 120) : '') + '"'); console.log('    ' + JSON.stringify(await p.evaluate(() => { const c = SRC._debug().client; return c && { sync: c.getSyncState(), rooms: c.getRooms().map(r => r.name + ':' + r.getMyMembership() + ':' + r.getMembers().map(m => m.userId.slice(1, 6) + '=' + m.membership).join(',')) }; }))); } catch (x) { console.log(x.message); } }
} finally {
  await browser.close(); srv.close();
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
