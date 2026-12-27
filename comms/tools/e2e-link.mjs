// SR_Comms 0.5.0: SR Recon link (#40), report templates (#35) and shared maps, end-to-end (called from test-e2e.mjs).
// The Java side (LinkProvider: caller package + same key + consent + lock) is stood in by window.SRLinkSim in native.js;
// SRC.link(method, arg) is exactly what MainActivity.askPage calls on the phone.
export async function linkTests(o) {
  const { M, B, C, ok, sleep, lastSheet, backTo, seeText, group, openGroup, bId, cId } = o;
  const R = (p, fn, arg) => p.evaluate(fn, arg);
  const L = (p, m, a) => p.evaluate(([mm, aa]) => JSON.parse(SRC.link(mm, JSON.stringify(aa || {}))), [m, a]);
  const roomId = await R(M, g => SRC._debug().client.getRooms().find(r => r.name === g).roomId, group);
  const openId = await R(M, g => SRC._debug().client.getRooms().find(r => r.name === g).roomId, openGroup);

  /* ---------------- consent */
  ok((await L(M, 'groups')).error === 'no-consent', 'link: without the user\'s consent every data method answers no-consent');
  await R(M, () => { SRLinkSim.asked = true; SRC.linkAsk(); });
  await M.waitForSelector('.veil .sheet:has-text("SR Recon verknüpfen")', { timeout: 5000 });
  await lastSheet(M).locator('[data-a=yes]').click();
  ok(await R(M, () => N.linkInfo().recon), 'link: SR Recon asked → SR_Comms asks the user once, "Erlauben" stores the consent');

  /* ---------------- groups: green groups only */
  const g = await L(M, 'groups');
  ok(g.groups.some(x => x.id === roomId && x.green && x.members >= 2) && !g.groups.some(x => x.id === openId), 'link: groups lists the "Nur Grün" group, not the normal group with an orange member');
  ok(!g.groups.some(x => /Bert|Clara/.test(x.name)), 'link: 1:1 chats are not groups');

  /* ---------------- share + positions */
  const bad = await L(M, 'share', { group: openId, minutes: 15, interval: 120 });
  ok(bad.ok === false && /green/.test(bad.reason), 'link: share in a group that is not green is refused (' + bad.reason + ')');
  ok((await L(M, 'share', { group: roomId, minutes: 20 })).ok === false, 'link: share with minutes other than 15/60/480 is refused');
  await backTo(B, 'list');
  await R(B, () => { N.linkSet(true); });
  ok((await L(B, 'share', { group: roomId, minutes: 15, interval: 30 })).ok, 'link: B lets SR Recon switch on 15 min live sharing every 30 s in the green group');
  await B.waitForFunction(r => SRC._test.lives.has(r), roomId, { timeout: 20000 });
  const st = await L(B, 'shareState');
  ok(st.on && st.group === roomId && st.interval === 30 && /Z$/.test(st.until), 'link: shareState answers on, group, until (ISO) and interval 30');
  await M.waitForFunction(r => JSON.parse(SRC.link('positions', JSON.stringify({ groups: [r] }))).positions.length > 0, roomId, { timeout: 30000 });
  const pos = (await L(M, 'positions', { groups: [roomId, openId] })).positions;
  const meId = await R(M, () => SRC._debug().session.userId);
  ok(pos.length === 1 && pos[0].user === bId && pos[0].via === 'lte' && Math.abs(pos[0].lat - 47.263) < 0.001 && pos[0].acc === 8 && /Z$/.test(pos[0].t), 'link: positions gives B\'s live position in the green group (lat, acc, ISO time, via lte)');
  ok(!pos.some(p => p.user === meId) && !pos.some(p => p.group === openId), 'link: never the own position, nothing from the normal group');
  await B.click(`.row:has-text("${group}")`); await B.waitForSelector('#cLiveStop');
  ok(/von SR Recon eingeschaltet/.test(await B.innerText('#cBanner')), 'link: the chat shows "Du teilst deinen Standort … von SR Recon eingeschaltet" with Stopp');
  ok((await L(B, 'share', { group: roomId, minutes: 0 })).ok, 'link: minutes 0 stops');
  await B.waitForFunction(r => !SRC._test.lives.has(r), roomId, { timeout: 10000 });
  ok((await L(B, 'shareState')).on === false, 'link: shareState off after the stop');

  /* ---------------- 0.6.0 (#44): teams for SR Recon also while SR_Comms is locked (switchable) */
  ok((await L(B, 'share', { group: roomId, minutes: 60, interval: 120 })).ok, 'link: B shares again (1 h) for the locked checks');
  await B.waitForFunction(r => SRC._test.lives.has(r), roomId, { timeout: 20000 });
  await M.waitForFunction(r => JSON.parse(SRC.link('positions', JSON.stringify({ groups: [r] }), false)).positions.length > 0, roomId, { timeout: 30000 });
  const Lk = (p, m, a) => p.evaluate(([mm, aa]) => JSON.parse(SRC.link(mm, JSON.stringify(aa || {}), false)), [m, a]);
  const lp = await Lk(M, 'positions', { groups: [roomId] });
  ok(lp.positions[0].user === bId && /Z$/.test(lp.asOf), 'link: locked (switch on, default) → positions still answer, with asOf (' + lp.asOf + ')');
  ok((await Lk(M, 'groups')).groups.some(x => x.id === roomId) && /Team Grün/.test(await R(M, () => SRLinkSim.groups || '')), 'link: locked → groups answer; group names cached for a cold start (no content, no keys)');
  ok((await Lk(B, 'shareState')).on === true, 'link: locked → shareState answers');
  ok((await Lk(B, 'share', { group: roomId, minutes: 0 })).ok, 'link: locked → Recon can stop sharing');
  await B.waitForFunction(r => !SRC._test.lives.has(r), roomId, { timeout: 10000 });
  await R(M, () => N.linkSetWhileLocked(false));
  ok((await Lk(M, 'positions', { groups: [roomId] })).error === 'locked' && (await L(M, 'groups')).groups, 'link: switch "Teams für SR Recon auch gesperrt" off → locked answers locked again, unlocked still works');
  await R(M, () => N.linkSetWhileLocked(true));
  await R(M, () => { window.__lk = N.lockInfo; N.lockInfo = () => Object.assign(window.__lk(), { locked: true }); });
  ok(!!(await L(M, 'groups')).groups, 'link: the page answers under its lock screen when the switch is on');
  await R(M, () => { N.lockInfo = window.__lk; });
  ok(await R(M, r => { SRLinkSim.stops = [r]; return SRC._test.link.takeStops()[0] === r && SRC._test.link.takeStops().length === 0; }, roomId), 'link: stops asked for while SR_Comms was not running are taken once (applied before shares resume)');
  await R(M, () => N.linkSet(false));
  ok((await L(M, 'positions', { groups: [roomId] })).error === 'no-consent', 'link: switched off again in Einstellungen → no-consent');
  await R(M, () => N.linkSet(true));

  /* ---------------- sighting card: own picker, green chats only, user sends */
  const card = { type: 'sr-sighting', v: 1, format: 'card', n: 2, t: '2026-12-27T11:34:00Z', dtg: '271134ZDEC26', cat: 'people', catName: 'People', count: 3, move: 'NE', notes: 'Zwei mit Rucksack, <b>ein Hund</b>',
    obj: { lat: 47.27198, lon: 11.40931, mgrs: '32T PT 82233 38204' }, own: { lat: 47.2692, lon: 11.4041, mgrs: '32T PT 81848 37883' }, brgMag: 47.3, decl: 4.5, dist: 500, distHow: 'mil', text: 'SIGHTING #2 People x3 NE 32T PT 82233 38204' };
  await backTo(M, 'list');
  await R(M, c => { SRLinkSim.sighting = { card: c, text: c.text }; SRC.takeSighting(); }, card);
  await M.waitForSelector('.veil .sheet:has-text("Sichtung senden")', { timeout: 5000 });
  const pick = await lastSheet(M).innerText();
  ok(pick.includes(group) && !pick.includes(openGroup) && /Personen · 3/.test(pick) && !(await lastSheet(M).innerHTML()).includes('<b>ein Hund</b>'), 'sighting: picker shows the card (escaped) and only green targets, not the normal group');
  await lastSheet(M).locator(`[data-r="${roomId}"]`).click();
  await lastSheet(M).locator('[data-a=yes]').click();
  await B.waitForFunction(() => /Sichtung #2/.test((document.querySelector('#msgs') || {}).textContent || ''), null, { timeout: 30000 });
  const bc = await B.innerText('#msgs');
  ok(/32T PT 82233 38204/.test(bc) && /Bewegung\s*NE/.test(bc) && /47° mag · 500 m/.test(bc), 'sighting: B sees it as a formatted card (grid, movement, bearing and distance)');
  await B.locator('[data-act=scopy]').last().click();
  ok(/47\.27198, 11\.40931/.test(await lastSheet(B).innerText()), 'sighting: "Position kopieren" on the card offers the sighting position');
  await R(B, () => SRC.back());

  /* ---------------- report templates (#35) */
  await backTo(M, 'list'); await M.click(`.row:has-text("${openGroup}")`); await M.waitForSelector('#msgs');
  await M.click('#cAttach');
  ok(await lastSheet(M).locator('[data-a=rep]').isDisabled() && /Nur Grün/.test(await lastSheet(M).locator('[data-a=rep]').innerText()), 'reports: "Meldung" is greyed out in a normal group, with the reason');
  await R(M, () => SRC.back());
  await backTo(M, 'list'); await M.click(`.row:has-text("${group}")`); await M.waitForSelector('#msgs');
  await M.click('#cAttach'); await lastSheet(M).locator('[data-a=rep]').click();
  await lastSheet(M).locator('[data-k=nine]').click();
  await M.waitForSelector('#rCheck');
  await M.waitForFunction(() => /\d\d[C-X] [A-Z]{2} \d{4} \d{4}/.test(document.querySelector('#rPos').innerText), null, { timeout: 20000 });
  ok(/32T PT/.test(await M.innerText('#rPos')) && /±8 m/.test(await M.innerText('#rPos')), 'reports: position filled in automatically (MGRS, accuracy)');
  await M.fill('[data-k=freq]', '46.250 MHz'); await M.fill('[data-k=call]', 'Nord 2');
  await M.click('[data-step=A] [data-d="1"]'); await M.click('[data-step=C] [data-d="1"]'); await M.click('[data-step=C] [data-d="1"]');
  await M.click('[data-step=L] [data-d="1"]'); await M.click('[data-chip=sec] [data-v=P]');
  await M.fill('[data-k=terr]', 'Lichtung am Waldrand');
  await sleep(600);
  ok(await R(M, () => N.stateGet('drafts') && JSON.parse(N.stateGet('drafts')).nine.C === 2), 'reports: the draft is kept in the encrypted state while typing');
  // leave and come back: the draft is still there
  await R(M, () => SRC.back()); await M.waitForSelector('#msgs');
  await M.click('#cAttach'); await lastSheet(M).locator('[data-a=rep]').click();
  ok(/Entwurf vorhanden/.test(await lastSheet(M).innerText()), 'reports: "Entwurf vorhanden" after leaving the form');
  await lastSheet(M).locator('[data-k=nine]').click(); await M.waitForSelector('#rCheck');
  ok(await M.inputValue('[data-k=call]') === 'Nord 2', 'reports: the draft comes back');
  await M.click('#rCheck');
  const rv = await lastSheet(M).innerText();
  ok(/3 Dringl\.\s*1 A, 2 C/.test(rv) && /5 Art\s*1 liegend, 0 gehfähig/.test(rv) && /6 Sicherh\.\s*P Möglich/.test(rv) && /112/.test(rv), 'reports: review shows the 9 lines and the "Kein Notruf … 112" banner');
  await lastSheet(M).locator('[data-a=send]').click();
  await M.waitForSelector('#msgs');
  await B.waitForFunction(() => /9-Liner MEDEVAC/.test((document.querySelector('#msgs') || {}).textContent || ''), null, { timeout: 30000 });
  ok(/Eilt/i.test(await B.innerText('#msgs')) && /2 Funk\s*46\.250 MHz · Nord 2/.test(await B.innerText('#msgs')), 'reports: B gets the card with "Eilt" and all lines');
  ok(await R(B, () => !!document.querySelector('[data-act=rack]')), 'reports: B can "Quittieren"');
  ok(await R(M, () => !N.stateGet('drafts') || !JSON.parse(N.stateGet('drafts')).nine) && await R(M, () => SRC._debug().prefs.rpCall === 'Nord 2'), 'reports: draft gone after sending, call sign remembered');
  const plain = await R(M, r => { const ev = SRC._debug().client.getRoom(r).getLiveTimeline().getEvents().filter(e => e.getContent()['at.stoicranger.comms.report']).pop(); return ev.getContent().body; }, roomId);
  ok(/^9-LINER MEDEVAC \(EILT\)\n1 Ort: 32T PT \d{4} \d{4}/.test(plain), 'reports: plain-text copy for older apps and the radio');
  await B.locator('[data-act=rack]').last().click();
  await M.waitForFunction(() => /Quittiert: Bert/.test(document.querySelector('#msgs').innerText), null, { timeout: 30000 });
  ok(!/Quittiert: 9-Liner/.test(await M.innerText('#msgs')), 'reports: M sees "Quittiert: Bert hh:mm" on the card, the receipt itself is not a chat line');
  await B.locator('[data-act=rview]').last().click(); await B.waitForSelector('.rvk');
  ok(/1 Ort/.test(await B.textContent('.rvk')) && /Drei Zwo Tango · Papa Tango/.test(await B.innerText('.rvs')), 'reports: Funk-Ansicht line 1 with the grid spelled out ("Drei Zwo Tango · Papa Tango …")');
  await B.click('#rvNext'); await B.waitForFunction(() => /2 Funk/.test(document.querySelector('.rvk').textContent));
  ok(/Zeile 2 von 9/.test(await B.innerText('.rvbody')), 'reports: Funk-Ansicht steps line by line');
  await backTo(B, 'list');
  // situation report
  await M.click('#cAttach'); await lastSheet(M).locator('[data-a=rep]').click(); await lastSheet(M).locator('[data-k=sitrep]').click();
  await M.waitForSelector('#rCheck');
  ok(await M.inputValue('[data-k=call]') === 'Nord 2', 'reports: Lagemeldung starts with the remembered call sign');
  await M.fill('[data-k=enemy]', '2 Personen mit Hund Richtung Nord'); await M.click('[data-chip=W] [data-v=y]');
  await M.click('#rCheck');
  ok(/Versorgung\s*Wasser knapp, Munition OK, Verwundete keine/.test(await lastSheet(M).innerText()), 'reports: Lagemeldung review with supplies');
  await lastSheet(M).locator('[data-a=send]').click(); await M.waitForSelector('#msgs', { timeout: 20000 });
  await M.waitForFunction(() => /Lagemeldung/.test(document.querySelector('#msgs').textContent), null, { timeout: 20000 });
  ok(/Noch nicht quittiert/.test(await M.innerText('#msgs')), 'reports: own card says "Noch nicht quittiert"');

  /* ---------------- shared maps: SR Recon is the one store */
  await backTo(M, 'list'); await M.click('#bSet'); await M.waitForSelector('#pMaps');
  await R(M, () => { SRLinkSim.mapSource = 'ok'; }); await M.click('#pMaps');
  const ms = await lastSheet(M).innerText();
  ok(/nur einmal auf dem Handy/.test(ms) && await lastSheet(M).locator('[data-a=recon]').count() === 1 && await lastSheet(M).locator('[data-a=nc]').count() === 0, 'maps: with SR Recon sharing, no own download, "Karten in SR Recon laden" opens Recon');
  await lastSheet(M).locator('[data-a=recon]').click();
  ok(await R(M, () => SRLinkSim.opened === 1), 'maps: SR Recon\'s Maps page opened');
  await R(M, () => { SRLinkSim.mapSource = 'no-consent'; }); await M.click('#pMaps');
  ok(/Karten mit SR_Comms teilen/.test(await lastSheet(M).innerText()) && await lastSheet(M).locator('[data-a=nc]').count() === 1, 'maps: Recon without consent → hint where to switch it on, own downloads as before');
  await R(M, () => SRC.back()); await R(M, () => { SRLinkSim.mapSource = 'missing'; }); await M.click('#pMaps');
  ok(/nicht mehr installiert/.test(await lastSheet(M).innerText()) && await lastSheet(M).locator('[data-a=nc]').count() === 1, 'maps: Recon uninstalled → says its maps went with it, offers the download again');
  await R(M, () => SRC.back());
  ok(/Verknüpfte Apps/.test(await M.textContent('#app')) && /SR Recon/.test(await M.textContent('#app')), 'settings: "Verknüpfte Apps › SR Recon" switch');
  /* ---------------- 0.6.0 (#43): fingerprint as default unlock: asked once, never over an explicit "Aus" */
  await R(M, () => { window.__lk = N.lockInfo; N.lockInfo = () => Object.assign(window.__lk(), { set: true, bioAvail: true, bioOn: false }); SRC._debug().prefs.bioAsked = false; SRC._test.askBioDefault(); });
  await M.waitForSelector('.veil .sheet:has-text("Fingerabdruck ab jetzt verwenden?")', { timeout: 5000 });
  await lastSheet(M).locator('[data-a=no]').click();
  await R(M, () => SRC._test.askBioDefault()); await sleep(300);
  ok(!(await M.$('.veil .sheet:has-text("Fingerabdruck ab jetzt")')), 'fingerprint: an existing passcode without fingerprint asks once "Fingerabdruck ab jetzt verwenden?", not again');
  await R(M, () => { N.lockInfo = window.__lk; });
  await backTo(M, 'list');
}
