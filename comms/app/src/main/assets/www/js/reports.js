/* SR_Comms 0.5.0 — report templates (REMARKS #35, design: 12_comms/report-templates-mockup).
   Chat › Anhängen › Meldung › 9-Liner MEDEVAC or Lagemeldung → Prüfen → Senden → card in the chat → Quittieren →
   Funk-Ansicht (one line at a time, large type, grid spelled out for reading over voice radio).
   - Position automatic (MGRS, lat/lon, accuracy, age); "Neu bestimmen", "Auf Karte wählen", or typed by hand.
   - Same rule as locations (#18): only to green contacts and in groups "Nur Grün".
   - "Eilt" = a loud alert on the receiving phone only (push stays content-free: "Neue Nachricht").
   - Drafts are kept in the encrypted state ('drafts'); frequency and call sign are remembered.
   - Structured content (KEY_REPORT) plus a plain-text body, so older SR_Comms and the radio read it as text.
   - Over the Meshtastic radio a report goes as plain text (no card, no receipts).
   Open (Manuel may change, mockup recommendations used): SALUTE/METHANE later; orange contacts not allowed;
   German labels; Field Kit "send in SR_Comms" button not built. */

export const KEY_REPORT = 'at.stoicranger.comms.report';
export const KEY_ACK = 'at.stoicranger.comms.report_ack';

const O4 = [['A', 'A Keins'], ['B', 'B Winde'], ['C', 'C Bergegerät'], ['D', 'D Beatmung']];
const O6 = [['N', 'N Keine Gefahr'], ['P', 'P Möglich'], ['E', 'E Gegner da'], ['X', 'X Mit Begleitschutz']];
const O7 = [['A', 'A Tücher'], ['B', 'B Pyro'], ['C', 'C Rauch'], ['D', 'D Keine'], ['E', 'E Andere']];
const O8 = [['A', 'A Eigene, militär.'], ['B', 'B Eigene, zivil'], ['C', 'C Andere, militär.'], ['D', 'D Andere, zivil'], ['E', 'E Gefangene']];
const O9 = [['K', 'Keine'], ['C', 'Chem.'], ['B', 'Bio.'], ['R', 'Radiol.']];
const PRIO = [['A', 'Dringend'], ['B', 'Dringend OP nötig'], ['C', 'Vorrangig'], ['D', 'Routine'], ['E', 'Bei Gelegenheit']];
const SUP = [['g', 'OK'], ['y', 'knapp'], ['r', 'kritisch']];
const TITLE = { nine: '9-Liner MEDEVAC', sitrep: 'Lagemeldung' };
const NUM = { 0: 'Null', 1: 'Eins', 2: 'Zwo', 3: 'Drei', 4: 'Vier', 5: 'Fünf', 6: 'Sechs', 7: 'Sieben', 8: 'Acht', 9: 'Neun' };
const NATO = { A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-Ray', Y: 'Yankee', Z: 'Zulu' };
const MON = ['JAN', 'FEB', 'MRZ', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEZ'];

const two = n => String(n).padStart(2, '0');
/** Date-time group in local time with the zone letter (Austria: A in winter, B in summer; Z for UTC). */
export function dtg(ms) {
  const d = new Date(ms), off = -d.getTimezoneOffset() / 60;
  const zl = off === 0 ? 'Z' : off > 0 && off <= 9 ? 'ABCDEFGHI'[off - 1] : off >= 10 && off <= 12 ? 'KLM'[off - 10] : off < 0 && off >= -12 ? 'NOPQRSTUVWXY'[-off - 1] : 'J';
  return `${two(d.getDate())}${two(d.getHours())}${two(d.getMinutes())}${zl} ${MON[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
}
/** "32T PT 8106 3775" → "Drei Zwo Tango · Papa Tango · Acht Eins Null Sechs · Drei Sieben Sieben Fünf" */
export function spell(v) {
  return String(v).trim().split(/\s+/).map(g => g.split('').map(c => NUM[c] || NATO[c.toUpperCase()] || c).join(' ')).join(' · ');
}

export function makeReports(x) {
  const { esc, toast, sheet, S } = x;
  const $ = id => document.getElementById(id);
  let drafts = null;
  const D = () => (drafts || (drafts = S.get('drafts', {}) || {}));
  let saveT = 0;
  const saveDrafts = () => { clearTimeout(saveT); saveT = setTimeout(() => S.set('drafts', D()), 400); };
  const label = (opts, v) => { const o = opts.find(z => z[0] === v); return o ? o[1] : ''; };
  const mgrsOf = p => (p && window.FKCoord ? window.FKCoord.toMgrs(p.lat, p.lon, 4) : null) || (p ? p.lat.toFixed(5) + ', ' + p.lon.toFixed(5) : '');

  function fresh(kind) {
    const pr = x.prefs();
    if (kind === 'nine') return { freq: pr.rpFreq || '', call: pr.rpCall || '', A: 0, B: 0, C: 0, D: 0, E: 0, eq: 'A', L: 0, Am: 0, sec: 'N', mk: 'C', nat: 'B', cb: 'K', terr: '', urgent: true, pos: null };
    return { call: pr.rpCall || '', enemy: '', own: '', W: 'g', M: 'g', V: 'g', Q: 'g', intent: '', need: '', urgent: false, pos: null };
  }
  const draft = kind => { const d = D(); if (!d[kind]) d[kind] = fresh(kind); return d[kind]; };

  function rowsFor(kind, f, now) {
    const grid = mgrsOf(f.pos) || 'unbekannt';
    if (kind === 'nine') {
      const pts = ['A', 'B', 'C', 'D', 'E'].filter(k => f[k] > 0).map(k => f[k] + ' ' + k).join(', ') || 'keine';
      return [
        { k: '1 Ort', v: grid, grid: !!f.pos },
        { k: '2 Funk', v: [f.freq, f.call].filter(Boolean).join(' · ') || '–' },
        { k: '3 Dringl.', v: pts },
        { k: '4 Gerät', v: label(O4, f.eq) },
        { k: '5 Art', v: f.L + ' liegend, ' + f.Am + ' gehfähig' },
        { k: '6 Sicherh.', v: label(O6, f.sec) },
        { k: '7 Markier.', v: label(O7, f.mk) },
        { k: '8 Status', v: label(O8, f.nat) },
        { k: '9 ABC/Gel.', v: label(O9, f.cb) + (f.terr ? ' · ' + f.terr : '') }
      ];
    }
    const t = { g: 'OK', y: 'knapp', r: 'kritisch' };
    return [
      { k: 'Zeit', v: dtg(now) },
      { k: 'Von', v: f.call || '–' },
      { k: 'Position', v: grid, grid: !!f.pos },
      { k: 'Lage', v: f.enemy || '–' },
      { k: 'Eigene', v: f.own || '–' },
      { k: 'Versorgung', v: 'Wasser ' + t[f.W] + ', Munition ' + t[f.M] + ', Verwundete ' + (f.V === 'g' ? 'keine' : t[f.V]) + ', Ausrüstung ' + t[f.Q] },
      { k: 'Absicht', v: f.intent || '–' },
      { k: 'Benötigt', v: f.need || '–' }
    ];
  }
  const plain = (title, urgent, rows) => title.toUpperCase() + (urgent ? ' (EILT)' : '') + '\n' + rows.map(r => r.k + ': ' + r.v).join('\n');

  /* ---------------- form screen */
  function chooseSheet(room) {
    const rich = x.richRule(room);
    sheet(`<h2>Meldung</h2><div class="note">Vorlagen mit Position, Prüfen vor dem Senden. Kein Notruf: bei Lebensgefahr zuerst 112.</div>
      <button class="choice edge-red" data-k="nine" ${rich.ok ? '' : 'disabled'}><b>9-Liner MEDEVAC</b><small>${rich.ok ? 'Verwundeten-Abtransport, 9 Zeilen' + (D().nine ? ' · Entwurf vorhanden' : '') : esc(rich.why)}</small></button>
      <button class="choice" data-k="sitrep" ${rich.ok ? '' : 'disabled'}><b>Lagemeldung</b><small>${rich.ok ? 'Lage, eigene Lage, Versorgung, Absicht' + (D().sitrep ? ' · Entwurf vorhanden' : '') : esc(rich.why)}</small></button>
      <button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { close(); x.go('report', { roomId: room.roomId, kind: b.dataset.k }); });
    });
  }
  const chips = (k, opts, cur) => `<div class="chips" data-chip="${k}">${opts.map(o => `<button class="chip ${cur === o[0] ? 'on' : ''}" data-v="${esc(o[0])}">${esc(o[1])}</button>`).join('')}</div>`;
  const stepper = (k, l, n) => `<div class="step" data-step="${k}"><span class="grow"><b>${esc(k === 'Am' ? 'A' : k)}</b> ${esc(l)}</span><button class="ib flat" data-d="-1" aria-label="weniger">−</button><span class="n">${n}</span><button class="ib flat" data-d="1" aria-label="mehr">+</button></div>`;
  const text = (k, l, v, ph, area) => `<label class="f">${esc(l)}${area ? `<textarea data-k="${k}" rows="2" placeholder="${esc(ph || '')}">${esc(v)}</textarea>` : `<input data-k="${k}" value="${esc(v)}" placeholder="${esc(ph || '')}" autocomplete="off">`}</label>`;

  function screen(t) {
    const room = x.client().getRoom(t.roomId); if (!room) return null;
    const f = draft(t.kind);
    const body = t.kind === 'nine' ? `
      <div class="banner t-red">Kein Notruf. Bei Lebensgefahr zuerst 112.</div>
      <div class="sec">1 Ort</div><div id="rPos"></div>
      <div class="sec">2 Funk und Rufname</div>${text('freq', 'Frequenz / Kanal', f.freq, 'z. B. 46.250 MHz')}${text('call', 'Rufname', f.call, 'z. B. Nord 2')}
      <div class="sec">3 Verwundete nach Dringlichkeit</div>${PRIO.map(p => stepper(p[0], p[1], f[p[0]])).join('')}
      <div class="sec">4 Gerät</div>${chips('eq', O4, f.eq)}
      <div class="sec">5 Verwundete nach Art</div>${stepper('L', 'Liegend (Trage)', f.L)}${stepper('Am', 'Gehfähig', f.Am)}
      <div class="sec">6 Sicherheit am Landeplatz</div>${chips('sec', O6, f.sec)}
      <div class="sec">7 Markierung</div>${chips('mk', O7, f.mk)}
      <div class="sec">8 Nationalität und Status</div>${chips('nat', O8, f.nat)}
      <div class="sec">9 ABC-Gefahr und Gelände</div>${chips('cb', O9, f.cb)}${text('terr', 'Gelände, Hindernisse', f.terr, 'z. B. Lichtung 40 × 60 m, frei von Leitungen', true)}` : `
      <div class="sec">Position</div><div id="rPos"></div>
      ${text('call', 'Rufname', f.call, 'z. B. Nord 2')}
      ${text('enemy', 'Beobachtung, Lage', f.enemy, 'Was, wie viele, wohin, wann', true)}
      ${text('own', 'Eigene Lage', f.own, 'z. B. alle 4 einsatzfähig', true)}
      <div class="sec">Versorgung</div>
      ${[['W', 'Wasser'], ['M', 'Munition'], ['V', 'Verwundete'], ['Q', 'Ausrüstung']].map(([k, l]) => `<div class="suprow"><span>${l}</span>${chips(k, SUP, f[k])}</div>`).join('')}
      ${text('intent', 'Absicht', f.intent, 'z. B. weiter zum Treffpunkt, an 17:30', true)}
      ${text('need', 'Benötigt', f.need, 'z. B. Wasser am Treffpunkt 2', true)}`;
    return `<div class="screen"><div class="bar"><button class="ib flat" id="rBack" aria-label="Zurück">${x.icon('back')}</button><h1>${TITLE[t.kind]}</h1></div>
      <div class="scroll rform">${body}<div class="note">Entwurf wird verschlüsselt auf dem Handy gehalten, bis du sendest.</div></div>
      <div class="composer" style="justify-content:space-between"><button class="btn line" id="rDel">Entwurf verwerfen</button><button class="btn" id="rCheck">Prüfen</button></div></div>`;
  }
  async function mount(t) {
    const room = x.client().getRoom(t.roomId); if (!room) return;
    const f = draft(t.kind), root = document.querySelector('.rform');
    $('rBack').onclick = () => x.back();
    root.querySelectorAll('[data-k]').forEach(i => i.oninput = () => { f[i.dataset.k] = i.value; saveDrafts(); });
    root.querySelectorAll('[data-chip]').forEach(c => c.querySelectorAll('.chip').forEach(b => b.onclick = () => {
      f[c.dataset.chip] = b.dataset.v; saveDrafts(); c.querySelectorAll('.chip').forEach(z => z.classList.toggle('on', z === b));
    }));
    root.querySelectorAll('[data-step]').forEach(s => s.querySelectorAll('[data-d]').forEach(b => b.onclick = () => {
      const k = s.dataset.step; f[k] = Math.max(0, Math.min(99, (f[k] || 0) + +b.dataset.d)); s.querySelector('.n').textContent = f[k]; saveDrafts();
    }));
    $('rDel').onclick = async () => { if (await x.confirmSheet('Entwurf verwerfen?', 'Alle Eingaben dieser Meldung werden gelöscht.', 'Verwerfen', true)) { delete D()[t.kind]; S.set('drafts', D()); x.back(); } };
    $('rCheck').onclick = () => review(room, t.kind);
    await x.loadScript('map/mgrs.js').catch(() => { });
    drawPos(t);
    if (!f.pos || (f.pos.how === 'gps' && Date.now() - f.pos.ts > 10 * 60e3)) locate(t, true);
  }
  function drawPos(t) {
    const el = $('rPos'); if (!el) return;
    const f = draft(t.kind), p = f.pos;
    const how = p ? { gps: 'GPS', map: 'auf der Karte gewählt', hand: 'von Hand' }[p.how] : '';
    el.innerHTML = `<div class="poscard">${p ? `<div class="mgrs coords">${esc(mgrsOf(p))}</div><div class="t-muted coords">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}${p.acc ? ' · ±' + Math.round(p.acc) + ' m' : ''} · ${how}${p.ts ? ' · ' + age(p.ts) : ''}</div>` : `<div class="t-muted" id="rPosWait">${locate.busy ? 'Position wird bestimmt…' : 'Keine Position'}</div>`}
      <div class="btns"><button class="btn line" id="rGps">Neu bestimmen</button><button class="btn line" id="rMap">Auf Karte wählen</button><button class="btn line" id="rHand">Von Hand</button></div></div>`;
    $('rGps').onclick = () => locate(t, false);
    $('rMap').onclick = () => { if (!x.mapsAvailable()) { toast('Keine Offline-Karte auf diesem Handy (Einstellungen › Karten).'); return; } x.go('pickpos', { kind: t.kind, roomId: t.roomId, lat: p ? p.lat : null, lon: p ? p.lon : null }); };
    $('rHand').onclick = () => handSheet(t);
  }
  const age = ts => { const m = Math.round((Date.now() - ts) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? 'vor ' + m + ' Min' : 'vor ' + Math.round(m / 60) + ' Std'; };
  async function locate(t, quiet) {
    locate.busy = true; drawPos(t);
    try { const g = await x.getPos(); const f = draft(t.kind); f.pos = { lat: g.lat, lon: g.lon, acc: g.acc || 0, ts: Date.now(), how: 'gps' }; saveDrafts(); }
    catch (e) { if (!quiet) toast(e.message || 'Kein GPS'); }
    locate.busy = false; drawPos(t);
  }
  function handSheet(t) {
    sheet(`<h2>Position von Hand</h2><div class="note">MGRS (z. B. 32T PT 8106 3775), UTM oder Grad (47.27198, 11.40931).</div>
      <label class="f">Position<input id="rhIn" autocomplete="off"></label><div class="err hidden" id="rhErr"></div>
      <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Übernehmen</button></div>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelector('[data-a=ok]').onclick = () => {
        try {
          if (!window.FKCoord) throw new Error('Koordinaten-Modul fehlt');
          const g = window.FKCoord.parse(el.querySelector('#rhIn').value);
          const f = draft(t.kind); f.pos = { lat: g.lat, lon: g.lon, acc: 0, ts: 0, how: 'hand' }; saveDrafts(); close(); drawPos(t);
        } catch (e) { const er = el.querySelector('#rhErr'); er.textContent = e.message || String(e); er.classList.remove('hidden'); }
      };
    });
  }

  /* ---------------- pick on the offline map */
  function pickScreen() {
    return `<div class="screen"><div class="bar"><button class="ib flat" id="ppBack" aria-label="Zurück">${x.icon('back')}</button><h1>Auf Karte wählen</h1></div>
      <div id="mapInfo" class="banner coords">Auf die Karte tippen</div><div id="map"></div>
      <div class="composer" style="justify-content:flex-end"><button class="btn" id="ppOk" disabled>Übernehmen</button></div></div>`;
  }
  async function pickMount(t) {
    $('ppBack').onclick = () => x.back();
    let chosen = null;
    try {
      const map = await x.openMap($('map'), t.lat != null ? { lat: t.lat, lon: t.lon } : null);
      if (!map) return;
      map.on('click', e => {
        chosen = { lat: e.lngLat.lat, lon: e.lngLat.lng };
        window.FKMap.setPoints(map, [{ lat: chosen.lat, lon: chosen.lon, name: '' }]);
        $('mapInfo').textContent = mgrsOf(chosen) + ' · ' + chosen.lat.toFixed(5) + ', ' + chosen.lon.toFixed(5);
        $('ppOk').disabled = false;
      });
    } catch (e) { if ($('map')) $('map').innerHTML = `<div class="empty">Karte nicht ladbar: ${esc(e.message || e)}</div>`; }
    $('ppOk').onclick = () => { if (!chosen) return; const f = draft(t.kind); f.pos = { lat: chosen.lat, lon: chosen.lon, acc: 0, ts: Date.now(), how: 'map' }; saveDrafts(); x.back(); };
  }

  /* ---------------- review and send */
  function review(room, kind) {
    const f = draft(kind), rows = rowsFor(kind, f, Date.now());
    const missing = !f.pos ? 'Ohne Position. Trotzdem senden?' : '';
    sheet(`<h2>${TITLE[kind]} prüfen</h2>${kind === 'nine' ? '<div class="banner t-red">Kein Notruf. Bei Lebensgefahr zuerst 112.</div>' : ''}
      <div class="rrows">${rows.map(r => `<div class="rrow"><span>${esc(r.k)}</span><span class="${r.grid ? 'coords' : ''}">${esc(r.v)}</span></div>`).join('')}</div>
      ${missing ? `<div class="err">${missing}</div>` : ''}
      <button class="set" id="rvUrg"><div class="grow"><div class="l">Eilt</div><div class="h">Lauter Alarm bei den Empfängern. Die Push-Nachricht bleibt ohne Inhalt.</div></div><div class="sw ${f.urgent ? 'on' : ''}"></div></button>
      <div class="btns"><button class="btn line" data-a="x">Ändern</button><button class="btn" data-a="send">Senden</button></div>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelector('#rvUrg').onclick = () => { f.urgent = !f.urgent; saveDrafts(); el.querySelector('#rvUrg .sw').classList.toggle('on', f.urgent); };
      el.querySelector('[data-a=send]').onclick = async () => { close(); if (await send(room, kind)) x.back(); };
    });
  }
  async function send(room, kind) {
    const rich = x.richRule(room); if (!rich.ok) { toast(rich.why); return false; }
    const f = draft(kind), now = Date.now(), rows = rowsFor(kind, f, now), title = TITLE[kind];
    const body = plain(title, f.urgent, rows);
    let ok;
    if (x.radio.pick(room, 'auto') === 'mesh') {
      ok = await x.radio.sendText(room, body, 'mesh');
      if (ok) toast('Über Funk als Text gesendet (ohne Karte und Quittung).');
    } else {
      const p = f.pos;
      const c = { msgtype: 'm.text', body, [KEY_REPORT]: { v: 1, kind, title, urgent: !!f.urgent, dtg: dtg(now), rows,
        pos: p ? { lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), acc: Math.round(p.acc || 0), mgrs: mgrsOf(p), how: p.how } : null } };
      ok = !!(await x.sendContent(room, c, x.timerMs()));
    }
    if (!ok) return false;
    const pr = x.prefs(); if (f.call) pr.rpCall = f.call; if (f.freq) pr.rpFreq = f.freq; x.savePrefs();
    delete D()[kind]; S.set('drafts', D());
    return true;
  }

  /* ---------------- card in the chat, receipts, alarm */
  function acksFor(room, evId) {
    const out = [];
    for (const e of room.getLiveTimeline().getEvents()) { const c = e.getContent(); if (c && c[KEY_ACK] && c[KEY_ACK].event_id === evId && !out.find(a => a.user === e.getSender())) out.push({ user: e.getSender(), ts: e.getTs() }); }
    return out;
  }
  function cardHtml(room, ev, c, mine, who, tm) {
    const r = c[KEY_REPORT], id = esc(ev.getId()), me = x.client().getUserId();
    const rows = Array.isArray(r.rows) ? r.rows.slice(0, 20) : [];
    const acks = acksFor(room, ev.getId()), mineAck = acks.some(a => a.user === me);
    const ackLine = acks.length ? 'Quittiert: ' + acks.map(a => esc(x.displayName(a.user, room)) + ' ' + esc(x.fmtTime(a.ts))).join(', ') : mine ? 'Noch nicht quittiert' : '';
    return `<div class="m ${mine ? 'me' : ''}"><div class="card report ${r.kind === 'nine' ? 'nine' : ''}">${who}<div class="kind">${esc(r.title || 'Meldung')}${r.urgent ? ' <span class="urg">Eilt</span>' : ''}</div>
      <div class="rrows">${rows.map(z => `<div class="rrow"><span>${esc(z.k)}</span><span class="${z.grid ? 'coords' : ''}">${esc(z.v)}</span></div>`).join('')}</div>
      ${ackLine ? `<div class="ack ${acks.length ? 'ok' : ''}">${ackLine}</div>` : ''}
      <div class="btns wrap">${!mine && !mineAck ? `<button class="btn" data-act="rack" data-ev="${id}">Quittieren</button>` : ''}<button class="btn line" data-act="rview" data-ev="${id}">Funk-Ansicht</button>${r.pos ? `<button class="btn line" data-act="rmap" data-ev="${id}">Karte</button><button class="btn line" data-act="rcopy" data-ev="${id}">Position kopieren</button>` : ''}</div>${tm}</div></div>`;
  }
  async function ack(room, ev) {
    const r = ev.getContent()[KEY_REPORT]; if (!r) return;
    const c = { msgtype: 'm.notice', body: 'Quittiert: ' + (r.title || 'Meldung'), [KEY_ACK]: { event_id: ev.getId() } };
    if (await x.sendContent(room, c, 0)) toast('Quittiert.');
  }
  const alarmed = new Set();
  function onEvent(ev, room) {
    if (!room || ev.getType() !== 'm.room.message') return;
    const c = ev.getContent(); const r = c && c[KEY_REPORT];
    if (!r || !r.urgent || ev.getSender() === x.client().getUserId() || Date.now() - ev.getTs() > 15 * 60e3 || alarmed.has(ev.getId())) return;
    alarmed.add(ev.getId());
    N.notify('SR_Comms', 'Eilige Meldung', 'report');          // no content on the lock screen
    N.vibrate(900); setTimeout(() => N.vibrate(900), 1300); setTimeout(() => N.vibrate(900), 2600);
    x.toast('Eilige Meldung in „' + x.roomName(room) + '“');
  }

  /* ---------------- radio view: one line at a time, large, grid spelled */
  function viewScreen(t) {
    const room = x.client().getRoom(t.roomId); const ev = room && room.findEventById(t.evId); const r = ev && ev.getContent()[KEY_REPORT];
    if (!r) return null;
    const rows = r.rows || [], i = Math.max(0, Math.min(t.i || 0, rows.length - 1)), z = rows[i] || { k: '', v: '' };
    return `<div class="screen rview"><div class="bar"><button class="ib flat" id="rvBack" aria-label="Zurück">${x.icon('back')}</button><h1>${esc(r.title || 'Meldung')}</h1></div>
      <div class="rvbody"><div class="t-muted">Zeile ${i + 1} von ${rows.length}</div><div class="rvk">${esc(z.k)}</div><div class="rvv ${z.grid ? 'coords' : ''}">${esc(z.v)}</div>
      ${z.grid ? `<div class="rvs">${esc(spell(z.v))}</div>` : ''}</div>
      <div class="composer" style="justify-content:space-between"><button class="btn line" id="rvPrev" ${i ? '' : 'disabled'}>Zurück</button><button class="btn" id="rvNext" ${i < rows.length - 1 ? '' : 'disabled'}>Weiter</button></div></div>`;
  }
  function viewMount(t) {
    $('rvBack').onclick = () => x.back();
    $('rvPrev').onclick = () => { t.i = Math.max(0, (t.i || 0) - 1); x.render(); };
    $('rvNext').onclick = () => { t.i = (t.i || 0) + 1; x.render(); };
  }

  async function action(room, act, ev) {
    const r = ev.getContent()[KEY_REPORT]; if (!r) return;
    if (act === 'rack') return ack(room, ev);
    if (act === 'rview') return x.go('rview', { roomId: room.roomId, evId: ev.getId(), i: 0 });
    if (!r.pos) return;
    if (act === 'rcopy') return x.copyPosition(r.pos);
    if (act === 'rmap') return x.go('map', { key: ev.getId(), roomId: room.roomId, lat: r.pos.lat, lon: r.pos.lon, label: r.title || 'Meldung' });
  }
  const isAck = c => !!(c && c[KEY_ACK]);
  const preview = c => (c && c[KEY_REPORT] ? (c[KEY_REPORT].urgent ? 'Eilt: ' : '') + (c[KEY_REPORT].title || 'Meldung') : null);

  return { chooseSheet, screen, mount, pickScreen, pickMount, viewScreen, viewMount, cardHtml, action, onEvent, isAck, preview,
    _test: { rowsFor, plain, draft, D, send, fresh } };
}
