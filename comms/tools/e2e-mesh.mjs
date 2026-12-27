// SR_Comms 0.4.0: the Meshtastic part of the end-to-end test (called from test-e2e.mjs).
// Each phone gets the simulated radio of native.js; packets are relayed between the browser profiles here, but a radio
// only hears packets on its own channel key (like LoRa). "Server down" = the browser profile goes offline.
// Covers: team key handed out over the encrypted room (only by a room admin), mesh ids exchanged, pairing + radio setup
// (admin messages to the own node), messages / quick tiles / direct messages over the radio without server, read by
// the other phone, ACKs, SOS with ACK and end, permanent live position over the radio + team map, range test, radio
// silence, copy into the Matrix room when the server is back (no duplicates), a fake key from a non-admin is ignored.
export async function meshTests(o) {
  const { M, B, C, ok, sleep, lastSheet, backTo, openChatWith, seeText, group, adminId, adminName, bId } = o;
  const phones = [M, B, C];
  for (const p of phones) {
    await p.exposeFunction('SRMeshSimOut', async (m) => { for (const q of phones) if (q !== p) await q.evaluate(mm => N._sim && N._sim.inject(mm), m).catch(() => { }); });
  }
  const R = (p, fn, arg) => p.evaluate(fn, arg);
  const roomId = await R(M, g => SRC._debug().client.getRooms().find(r => r.name === g).roomId, group);

  /* ---- team key over the encrypted room */
  await backTo(M, 'list'); await M.click(`.row:has-text("${group}")`); await M.waitForSelector('#msgs');
  await M.click('#cShield'); await M.waitForSelector('#mMake');
  await M.click('#mMake');
  await M.waitForFunction(r => SRC._test.radio.M.teams[r], roomId, { timeout: 20000 });
  await B.waitForFunction(r => SRC._test.radio.M.teams[r], roomId, { timeout: 30000 });
  const kM = await R(M, r => SRC._test.radio.M.teams[r].key, roomId), kB = await R(B, r => SRC._test.radio.M.teams[r].key, roomId);
  ok(kM && kM === kB, 'mesh: team key made by the admin reaches the member over the encrypted room');
  ok(await R(C, r => !SRC._test.radio.M.teams[r], roomId), 'mesh: the orange member outside the green group has no team key');
  await R(M, () => SRC._test.radio._test.ensureIds()); await R(B, () => SRC._test.radio._test.ensureIds());
  await M.waitForFunction(u => !!SRC._test.radio.M.peers[u], bId, { timeout: 30000 });
  await B.waitForFunction(u => !!SRC._test.radio.M.peers[u], adminId, { timeout: 30000 });
  ok(true, 'mesh: both phones learned each other\'s mesh keys (only from green people)');
  // a non-admin cannot hand out a team key
  await R(B, r => SRC._debug().client.sendEvent(r, 'at.stoicranger.comms.mesh_key', { v: 1, kid: 'AAA=', key: btoa('x'.repeat(32)), chpsk: btoa('y'.repeat(32)), created: Date.now() + 1e6 }), roomId);
  await sleep(2500);
  ok(await R(M, ([r, k]) => SRC._test.radio.M.teams[r].key === k, [roomId, kM]), 'mesh: a team key sent by a non-admin member is ignored');

  /* ---- pair the radios and set them up for the team */
  for (const p of [M, B]) {
    await backTo(p, 'list'); await p.click('#bSet'); await p.click('#pCh'); await p.waitForSelector('#kScan');
    await p.click('#kScan'); await p.waitForSelector('[data-addr]', { timeout: 10000 }); await p.click('[data-addr]');
    await p.waitForFunction(() => SRC._test.radio.isReady(), null, { timeout: 10000 });
    await p.click('#kTeam'); await lastSheet(p).locator(`[data-t="${roomId}"]`).click();
    await p.waitForFunction(() => SRC._test.radio.channelOk() && SRC._test.radio.isReady(), null, { timeout: 15000 });
  }
  const psk = await R(M, () => btoa(String.fromCharCode(...N._sim._ch().psk)));
  ok(psk === await R(M, r => SRC._test.radio.M.teams[r].chpsk, roomId) && psk === await R(B, () => btoa(String.fromCharCode(...N._sim._ch().psk))), 'mesh: both radios set up with the team channel key (admin messages to the own node)');
  ok(/Verbunden/.test(await M.innerText('#app')) && /Firmware 2\.6\.11\.sim · ok/.test(await M.innerText('#app')), 'mesh: channels screen shows the radio connected and the firmware check');

  /* ---- server gone: messages go over the radio */
  await M.ctx.setOffline(true); await B.ctx.setOffline(true);
  await backTo(M, 'list'); await M.click(`.row:has-text("${group}")`); await M.waitForSelector('#msgs');
  await backTo(B, 'list'); await B.click(`.row:has-text("${group}")`); await B.waitForSelector('#msgs');
  await M.waitForFunction(() => /über Funk/.test(document.querySelector('#cBanner').innerText) && /Funk/.test(document.querySelector('#cCh').innerText), null, { timeout: 10000 });
  ok(true, 'mesh: without server the chat says "Nachrichten gehen über Funk" and the channel chip shows Funk');
  const sentBefore = await R(M, () => SRMeshSim.sent);
  await M.fill('#draft', 'Funktest eins, Sammeln am Bach'); await M.click('#cSend');
  await seeText(B, 'Funktest eins, Sammeln am Bach', 20000);
  ok(/Funk/.test(await B.innerText('#msgs')), 'mesh: B reads M\'s message that came over the radio (tagged "Funk")');
  await M.waitForFunction(() => /✓ 1/.test(document.querySelector('#msgs').innerText), null, { timeout: 15000 });
  ok(true, 'mesh: M sees the receipt (✓ 1) from B\'s radio');
  const long = 'Lang: ' + 'Weg über den Grat, dann links zum Kreuz. '.repeat(8);
  await M.fill('#draft', long); await M.click('#cSend');
  await seeText(B, long.slice(-60), 30000);
  ok(await R(M, () => SRMeshSim.sent) - sentBefore >= 3, 'mesh: a long message is split into several radio packets and joined again (' + long.length + ' chars)');
  await M.click('#cTiles'); await lastSheet(M).locator('[data-i="2"]').click();
  await seeText(B, 'Am Treffpunkt', 20000); ok(true, 'mesh: quick tile "Am Treffpunkt" arrives in one packet');

  /* ---- SOS over the radio, with receipts, then ended */
  await B.click('#cSos'); await lastSheet(B).locator('[data-a=yes]').click();
  await M.waitForFunction(() => /SOS von/.test(document.querySelector('#cBanner').innerText), null, { timeout: 30000 });
  ok(/47\.26300, 11\.39500/.test(await M.innerText('#cBanner')), 'mesh: M gets B\'s SOS with position over the radio (signature checked)');
  await B.waitForFunction(() => /bestätigt von 1/.test(document.querySelector('#cBanner').innerText), null, { timeout: 30000 });
  ok(true, 'mesh: B\'s SOS banner shows the receipt from M');
  await B.click('[data-sos=end]');
  await M.waitForFunction(() => !/SOS von/.test(document.querySelector('#cBanner').innerText), null, { timeout: 30000 });
  ok(true, 'mesh: SOS ended by B disappears at M (signed end packet)');

  /* ---- permanent live position, only in this chat, over the radio */
  await M.click('#cAttach'); await lastSheet(M).locator('[data-a=loc]').click(); await lastSheet(M).locator('[data-m="-1"]').click();
  await M.waitForFunction(() => /dauerhaft/.test(document.querySelector('#cBanner').innerText), null, { timeout: 15000 });
  ok(true, 'live location "Dauerhaft": banner "Du teilst deinen Standort in diesem Chat · dauerhaft" with Stopp');
  ok(await R(M, r => SRC._test.radio.M.lives[r] && SRC._test.radio.M.lives[r].until >= 8e15, roomId), 'permanent live share is stored (resumes after a restart)');
  await B.waitForFunction(r => Object.keys(SRC._test.radio.M.pos[r] || {}).length > 0, roomId, { timeout: 20000 });
  await B.click('#cShield'); await B.click('#mMap'); await B.waitForSelector('#tList');
  await B.waitForFunction(() => /47\.26300, 11\.39500/.test(document.querySelector('#tList').innerText) && /Funk/.test(document.querySelector('#tList').innerText), null, { timeout: 10000 });
  ok(true, 'team map at B lists M\'s position that came over the radio');
  await B.evaluate(() => SRC.back()); await B.evaluate(() => SRC.back());

  /* ---- direct message over the radio (signed, only these two can read) */
  await backTo(M, 'list'); await openChatWith(M, 'Bert');
  await M.fill('#draft', 'Direkt über Funk an Bert'); await M.click('#cSend');
  await backTo(B, 'list'); await B.locator('.row .ttl', { hasText: new RegExp('^' + adminName + '$') }).first().click(); await B.waitForSelector('#msgs');
  try { await seeText(B, 'Direkt über Funk an Bert', 20000); } catch (e) {
    console.log('M:', await M.evaluate(() => { const r = SRC._debug().client.getRoom(document.querySelector('#app').dataset.screen.slice(4)); const R = SRC._test.radio; return JSON.stringify({ route: R.route(r), pick: R.pick(r, 'auto'), sent: SRMeshSim.sent, msgs: R.M.msgs[r.roomId], draft: document.querySelector('#draft').value, peers: Object.keys(R.M.peers) }); }));
    console.log('B:', await B.evaluate(() => { const R = SRC._test.radio; return JSON.stringify({ peers: Object.keys(R.M.peers), msgs: Object.keys(R.M.msgs), screen: document.querySelector('#app').dataset.screen, txt: document.querySelector('#msgs').innerText.slice(-300), dm: R.M.msgs[document.querySelector('#app').dataset.screen.slice(4)], heard: [...R._test.heard.keys()] }); }));
    throw e;
  }
  ok(true, 'mesh: direct message over the radio arrives (direct key, signed)');
  ok(await R(C, () => !document.body.innerText.includes('Direkt über Funk')), 'mesh: the third phone (radio on another channel) hears nothing');

  /* ---- range test */
  await backTo(M, 'list'); await M.click('#bSet'); await M.click('#pCh'); await M.click('#kRange');
  await M.waitForFunction(() => /hört dich/.test((document.querySelector('#rgList') || {}).innerText || ''), null, { timeout: 20000 });
  ok(/sehr gut/.test(await M.innerText('#rgList')), 'mesh: range test: B answers, quality from the SNR ("' + (await M.innerText('#rgList')).replace(/\s+/g, ' ').slice(0, 70) + '")');
  await M.evaluate(() => SRC.back());

  /* ---- radio silence */
  await M.click('#kSil');
  const s0 = await R(M, () => SRMeshSim.sent);
  await backTo(M, 'list'); await M.click(`.row:has-text("${group}")`); await M.waitForSelector('#msgs');
  ok(/Funkstille/.test(await M.innerText('#cBanner')), 'radio silence: banner in the chat');
  await M.fill('#draft', 'Darf nicht raus'); await M.click('#cSend'); await sleep(1500);
  ok(await R(M, () => SRMeshSim.sent) === s0 && await M.inputValue('#draft') === 'Darf nicht raus', 'radio silence: nothing is sent, the text stays in the box');
  await M.fill('#draft', ''); await backTo(M, 'list'); await M.click('#bSet'); await M.click('#pCh'); await M.click('#kSil');

  /* ---- server back: the radio messages are copied into the room once */
  await M.ctx.setOffline(false); await B.ctx.setOffline(false);
  await R(M, () => SRC._test.radio._test.syncBack());
  await backTo(B, 'list'); await B.click(`.row:has-text("${group}")`); await B.waitForSelector('#msgs');
  await B.waitForFunction(r => SRC._debug().client.getRoom(r).getLiveTimeline().getEvents().some(e => e.getContent()['at.stoicranger.comms.mesh']), roomId, { timeout: 60000 });
  await sleep(1000);
  const count = await B.evaluate(() => document.querySelector('#msgs').innerText.split('Funktest eins, Sammeln am Bach').length - 1);
  ok(count === 1, 'server back: M\'s radio messages are in the Matrix room, shown once at B (' + count + ')');
  ok(/gesendet/.test(await B.innerText('#msgs')), 'synced message keeps the "Funk · gesendet hh:mm" note');

  /* ---- stop the permanent share */
  await backTo(M, 'list'); await M.click(`.row:has-text("${group}")`); await M.waitForSelector('#cLiveStop'); await M.click('#cLiveStop');
  await M.waitForFunction(r => !SRC._test.radio.M.lives[r], roomId, { timeout: 10000 });
  ok(true, 'Stopp ends the permanent share in this chat');
  for (const p of [M, B]) await p.evaluate(() => { N.meshDisconnect(); });
}
