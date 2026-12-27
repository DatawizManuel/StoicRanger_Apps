/* SR_Comms 0.5.0 — link for SR Recon (REMARKS #40 and the Comms side of #36; contract recon/LINK-CONTRACT.md §4).
   Java (LinkProvider) checks the caller (signature permission + package at.stoicranger.recon + same key), the user's
   consent and the lock, then asks SRC.link(method, arg) here and waits for the JSON string. Here:
   - only GREEN groups (the user is in them, "Nur Grün" is on, every other member is green), the same rule as for
     locations (#18, #36);
   - positions = the newest live position per member that SR_Comms holds (server or radio), at most 8 h old, never
     the user's own; nothing is stored for Recon;
   - share = the same live sharing as Anhängen › Standort in that group (encrypted, green only, server or radio).
   Sighting cards from SR Recon (intent at.stoicranger.comms.action.SIGHTING) open SR_Comms' own picker with green
   chats and groups only; the user picks and sends. Nothing leaves SR_Comms without the user.
   0.6.0 (#44, contract v3 §5): groups, positions (+ asOf), shareState and share also while the lock screen is up, when
   the user's switch "Teams für SR Recon auch gesperrt" is on (Java decides; the page only runs with its keys in memory
   once it was unlocked). Group names are cached for the cold case (N.linkCacheGroups). */

export const KEY_SIGHT = 'at.stoicranger.comms.sighting';
const H8 = 8 * 3600e3;
const CAT_DE = { wildlife: 'Wild', people: 'Personen', vehicle: 'Fahrzeug', track: 'Spuren', aircraft: 'Luftfahrzeug', other: 'Sonstiges' };

export function makeLink(x) {
  const { esc, toast, sheet } = x;
  const J = o => JSON.stringify(o);
  const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

  /** A group Recon may see: joined, not a 1:1 chat, "Nur Grün" on, every other member green. */
  function green(room) {
    if (!room || room.getMyMembership() !== 'join' || x.isDM(room) || !x.greenOnly(room)) return false;
    return x.others(room).every(m => x.level(m.userId) === 'green');
  }
  const greenGroups = () => x.rooms().filter(green);

  function groups() {
    const out = { groups: greenGroups().map(r => ({ id: r.roomId, name: x.roomName(r), green: true, members: x.members(r).length })) };
    const j = J(out); if (j !== groups.cached) { groups.cached = j; N.linkCacheGroups(j); }
    return out;
  }
  function positions(arg) {
    const cl = x.client(), me = cl.getUserId(), now = Date.now(), out = [];
    const want = Array.isArray(arg.groups) ? arg.groups.slice(0, 20).map(String) : [];
    for (const id of want) {
      const room = cl.getRoom(id); if (!green(room)) continue;
      const seen = new Set();
      for (const p of x.radio.teamPoints(id)) {
        if (p.sos || !p.user || p.user === me || seen.has(p.user) || now - p.ts > H8 || !isFinite(p.lat) || !isFinite(p.lon)) continue;
        seen.add(p.user);
        out.push({ group: id, user: p.user, name: p.name, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), acc: p.acc ? Math.round(p.acc) : null, t: iso(p.ts), via: p.via === 'Funk' ? 'mesh' : 'lte' });
      }
    }
    const ls = x.lastSync(); return { positions: out, asOf: ls ? iso(ls) : null };
  }
  function shareState() {
    const cl = x.client(); let best = null;
    for (const [roomId, L] of x.lives) {
      if (!green(cl.getRoom(roomId)) || L.until < Date.now()) continue;
      if (!best || (L.by === 'recon' && best[1].by !== 'recon')) best = [roomId, L];
    }
    if (!best) return { on: false };
    const [group, L] = best, perm = L.until >= x.PERM;
    return { on: true, group, until: perm ? null : iso(L.until), permanent: perm, interval: Math.round((L.iv || 60e3) / 1000) };
  }
  function share(arg) {
    const cl = x.client(), room = cl.getRoom(String(arg.group || ''));
    if (!room) return { ok: false, reason: 'unknown group' };
    if (!green(room)) return { ok: false, reason: 'not green' };
    const min = Number(arg.minutes);
    if (min === 0) { if (x.lives.has(room.roomId)) x.stopLiveRoom(room.roomId); return { ok: true }; }
    if (![15, 60, 480].includes(min)) return { ok: false, reason: 'minutes must be 15, 60 or 480' };
    const iv = arg.interval == null ? 120 : Number(arg.interval);
    if (![30, 120, 600].includes(iv)) return { ok: false, reason: 'interval must be 30, 120 or 600' };
    if (x.prefs().silence) return { ok: false, reason: 'radio silence' };
    toast(`SR Recon: dein Standort wird ${min < 60 ? min + ' Min' : min / 60 + ' Std'} in „${x.roomName(room)}“ geteilt.`);
    x.shareLocation(room, min * 60e3, iv * 1e3, 'recon');
    return { ok: true };
  }

  /** Called by Java (LinkProvider → MainActivity.askPage). Returns a JSON string. */
  function handle(method, argStr, unlocked) {
    try {
      const cl = x.client();
      if (!cl || !x.ready()) return J({ error: 'failed' });
      const li = N.linkInfo();
      if (!li.recon) return J({ error: 'no-consent' });
      if ((unlocked === false || N.lockInfo().locked) && !li.whileLocked) return J({ error: 'locked' });
      let arg = {}; try { arg = JSON.parse(argStr || '{}') || {}; } catch (e) { }
      if (method === 'groups') return J(groups());
      if (method === 'positions') return J(positions(arg));
      if (method === 'shareState') return J(shareState());
      if (method === 'share') return J(share(arg));
      return J({ error: 'unknown method' });
    } catch (e) { return J({ error: 'failed' }); }
  }

  /* ---------------- consent: asked once, switchable in Einstellungen › Verknüpfte Apps */
  const CONSENT_TEXT = 'SR Recon darf dann sehen: deine Gruppen mit „Nur Grün“ (Name, Anzahl Mitglieder) und die Live-Positionen, die dir dort geteilt werden (höchstens 8 Std alt, nie deine eigene). Auf deinen Wunsch schaltet es in einer dieser Gruppen dein Live-Teilen ein oder aus. Das geht auch bei gesperrtem SR_Comms; Chats, Nachrichten und Schlüssel bleiben gesperrt. Jederzeit abschaltbar in Einstellungen › Verknüpfte Apps.';
  let asking = false;
  function ask() {
    const li = N.linkInfo(); if (li.recon || asking || !x.client()) return;
    if (!document.getElementById('lock').classList.contains('hidden')) return;     // after unlocking
    asking = true;
    sheet(`<h2>SR Recon verknüpfen?</h2><div class="note" style="padding:0 4px 8px">${esc(CONSENT_TEXT)}</div>
      <div class="btns"><button class="btn line" data-a="no">Nicht jetzt</button><button class="btn" data-a="yes">Erlauben</button></div>`, (el, close) => {
      close.onClose = () => { asking = false; N.linkAskSeen(); };
      el.querySelector('[data-a=no]').onclick = close;
      el.querySelector('[data-a=yes]').onclick = () => { N.linkSet(true); toast('SR Recon ist verknüpft.'); close(); x.scheduleRender(); };
    });
  }
  function askIfPending() { const li = N.linkInfo(); if (li.asked && !li.recon) ask(); }
  function settingsHtml(sw) {
    const li = N.linkInfo();
    return `<div class="sec">Verknüpfte Apps</div>
    ${sw('pLink', li.recon, 'SR Recon', li.recon ? 'Darf deine „Nur Grün“-Gruppen und die dort geteilten Positionen sehen und dein Live-Teilen ein- und ausschalten' : li.installed ? 'Aus: SR Recon bekommt nichts' + (li.asked ? ' · SR Recon hat gefragt' : '') : 'Aus · SR Recon ist nicht installiert')}
    ${li.recon ? sw('pLinkLk', li.whileLocked, 'Teams für SR Recon auch gesperrt', li.whileLocked ? 'Gruppennamen, Positionen und Teilen-Status auch bei gesperrtem SR_Comms. Chats, Nachrichten und Schlüssel bleiben gesperrt. Neue Positionen nur, solange SR_Comms seit dem Start einmal entsperrt war und läuft.' : 'Aus: SR Recon bekommt nur etwas, solange SR_Comms entsperrt ist') : ''}`;
  }
  function settingsWhileLocked() { const on = !N.linkInfo().whileLocked; N.linkSetWhileLocked(on); toast(on ? 'SR Recon sieht Teams auch bei gesperrtem SR_Comms.' : 'SR Recon bekommt nur noch etwas, solange SR_Comms entsperrt ist.'); x.render(); }
  /** Stops SR Recon asked for while SR_Comms was not running (applied before live shares resume). */
  function takeStops() { const st = N.linkTakeStops(); return Array.isArray(st) ? st.map(String) : []; }
  async function settingsToggle() {
    if (N.linkInfo().recon) { N.linkSet(false); toast('SR Recon bekommt nichts mehr.'); x.render(); return; }
    if (await x.confirmSheet('SR Recon erlauben?', CONSENT_TEXT, 'Erlauben')) { N.linkSet(true); toast('SR Recon ist verknüpft.'); }
    x.render();
  }

  /* ---------------- sighting cards from SR Recon */
  let pending = null;
  function take() {
    const s = N.takeSighting(); if (s) pending = s;
    if (!pending || !x.client() || !x.ready()) return;
    if (!document.getElementById('lock').classList.contains('hidden')) return;      // the lock screen comes first
    const s2 = pending; pending = null; picker(s2);
  }
  /** Where a sighting may go: chats with a green person, groups with "Nur Grün" (same rule as locations). */
  const targets = () => x.rooms().filter(r => r.getMyMembership() === 'join' && x.richRule(r).ok && x.sendRule(r).ok);
  function picker(s) {
    const list = targets();
    const card = s.card ? cardHtml(s.card) : `<div class="bub">${esc(s.text)}</div>`;
    sheet(`<h2>Sichtung senden</h2><div class="note">Von SR Recon. Nur an Grün und an Gruppen „Nur Grün“.</div>${card}
      <div class="sec" style="padding:8px 4px 0">An</div>
      ${list.map(r => `<button class="choice" data-r="${esc(r.roomId)}"><b>${esc(x.roomName(r))}</b><small>${x.isDM(r) ? 'Chat · Grün' : 'Gruppe · Nur Grün · ' + x.members(r).length + ' Mitglieder'}</small></button>`).join('') || '<div class="note">Kein passender Chat: Sichtungen gehen nur an grüne Kontakte und Gruppen „Nur Grün“.</div>'}
      <button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelectorAll('[data-r]').forEach(b => b.onclick = async () => {
        close();
        const room = x.client().getRoom(b.dataset.r); if (!room) return;
        x.go('chat', { roomId: room.roomId });
        if (await x.confirmSheet('Senden?', `Sichtung an „${x.roomName(room)}“ senden.`, 'Senden')) send(room, s);
      });
    });
  }
  async function send(room, s) {
    const text = String(s.text || (s.card && s.card.text) || 'Sichtung').slice(0, 4000);
    if (x.radio.pick(room, 'auto') === 'mesh') return x.radio.sendText(room, text, 'mesh');
    const c = { msgtype: 'm.text', body: text }; if (s.card) c[KEY_SIGHT] = clean(s.card);
    const r = await x.sendContent(room, c, 0);
    if (r) toast('Sichtung gesendet.');
    return !!r;
  }
  /** Only the documented fields, in their types (the card comes from another app). */
  function clean(c) {
    const num = v => (typeof v === 'number' && isFinite(v) ? v : null), str = (v, n) => (v == null ? '' : String(v).slice(0, n || 200));
    const pt = p => (p && isFinite(p.lat) && isFinite(p.lon) ? { lat: +p.lat, lon: +p.lon, mgrs: str(p.mgrs, 40) } : null);
    return { type: 'sr-sighting', v: 1, format: c.format === 'salute' ? 'salute' : 'card', n: num(c.n), t: str(c.t, 40), dtg: str(c.dtg, 30), cat: str(c.cat, 30), catName: str(c.catName, 60),
      count: num(c.count), move: str(c.move, 60), notes: str(c.notes, 1000), obj: pt(c.obj), own: pt(c.own), brgMag: num(c.brgMag), decl: num(c.decl), dist: num(c.dist), distHow: str(c.distHow, 20), text: str(c.text, 4000) };
  }
  function cardHtml(c, who, tm, id) {
    const row = (k, v) => v === '' || v == null ? '' : `<div class="rrow"><span>${esc(k)}</span><span>${v}</span></div>`;
    const cat = CAT_DE[c.cat] || c.catName || c.cat || '';
    const o = c.obj, own = c.own;
    return `<div class="card report sight">${who || ''}<div class="kind">Sichtung${c.n != null ? ' #' + esc(c.n) : ''}${c.format === 'salute' ? ' · SALUTE' : ''}</div>
      ${row('Zeit', esc(c.dtg || c.t))}${row('Was', esc(cat) + (c.count != null ? ' · ' + esc(c.count) : ''))}${row('Bewegung', esc(c.move))}
      ${o ? row('Ort', `<span class="coords">${esc(o.mgrs || '')}</span><br><small class="coords">${o.lat.toFixed(5)}, ${o.lon.toFixed(5)}</small>`) : ''}
      ${c.brgMag != null || c.dist != null ? row('Von Beobachter', (c.brgMag != null ? esc(Math.round(c.brgMag)) + '° mag' : '') + (c.dist != null ? ' · ' + esc(Math.round(c.dist)) + ' m' : '')) : ''}
      ${row('Notizen', esc(c.notes))}
      ${o && id ? `<div class="btns" style="margin-top:6px"><button class="btn line" data-act="smap" data-ev="${esc(id)}" style="min-height:36px;font-size:13px">Karte</button><button class="btn line" data-act="scopy" data-ev="${esc(id)}" style="min-height:36px;font-size:13px">Position kopieren</button></div>` : ''}${tm || ''}</div>`;
  }

  return { handle, ask, askIfPending, settingsHtml, settingsToggle, settingsWhileLocked, takeStops, cacheGroups: () => { if (N.linkInfo().recon) groups(); }, take, cardHtml, green, _test: { positions, groups, shareState, share, clean, targets, setPending: s => { pending = s; } } };
}
