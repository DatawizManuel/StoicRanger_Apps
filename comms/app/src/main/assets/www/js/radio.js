/* SR_Comms 0.4.0 — Meshtastic as second channel (REMARKS #37) and live positions per team (#36, Comms part).
   The radio (any Meshtastic node, paired over Bluetooth LE: Mesh.java on Android, a simulated radio in the browser) only
   carries sealed bytes. Everything is encrypted by SR_Comms itself (js/mesh.js): team key for the team, an X25519 key per
   pair of people for direct messages, Ed25519 signatures on SOS, direct messages and admin packets. Keys never travel
   in the clear: the team key goes through the end-to-end encrypted Matrix room (only verified devices get it) or, offline,
   by QR in person; key renewals over the radio are sealed with each member's direct key and signed by the team admin.
   Mesh works completely without internet (no gateway, no Pi). Messages sent over the radio are copied into the Matrix
   room by their sender once the server is reachable again, so the history stays in one place.
   Not done here (later): the radio-audio route (REMARKS #38) and the SR Recon parts. */
'use strict';
const SRM = window.SRMesh;
const { B64, T, ACK, C } = SRM;
const DAY = 86400e3;
export const PERM = 8.64e15;                         // "permanent" live sharing: until switched off
const ROTATE = 30 * DAY, KEEP_OLD = 7 * DAY, SOS_EVERY = 30e3, SOS_TRIES = 20, PACE = 1300;
const TILES_DEFAULT = ['Alles OK', 'Bin unterwegs', 'Am Treffpunkt', 'Warte auf euch', 'Brauche Hilfe', 'Position halten', 'Abbruch, zurück', 'Verstanden'];
const POS_IVS = [2, 5, 10, 15];

export function makeRadio(x) {
  const NS = x.NS;
  const EV_ID = NS + '.mesh_id', EV_KEY = NS + '.mesh_key';
  const KEY_MESH = NS + '.mesh', KEY_SOS = NS + '.sos', KEY_TILE = NS + '.tile';
  const { esc, toast, sheet, confirmSheet } = x;
  const te = new TextEncoder(), td = new TextDecoder();
  const now = () => Date.now();
  const prefs = () => x.prefs();

  /* ---------------- secret state (Store 'mesh', sealed with the passcode key like the session) */
  let M = null;
  function load() {
    M = x.S.get('mesh', null);
    if (!M || !M.id) M = { v: 1, id: SRM.newIdentity(), teams: {}, peers: {}, msgs: {}, pos: {}, sos: {}, lives: {}, sent: {}, seen: [] };
    for (const k of ['teams', 'peers', 'msgs', 'pos', 'sos', 'lives', 'sent']) M[k] = M[k] || {};
    M.seen = M.seen || [];
    seen.clear(); M.seen.forEach(s => seen.add(s));
    reindex();
  }
  let saveT = 0;
  function save() { clearTimeout(saveT); saveT = setTimeout(() => { M.seen = [...seen].slice(-500); x.S.set('mesh', M); }, 400); }
  const seen = new Set();
  const myNid = () => SRM.nidOf(M.id.signPub);

  /* ---------------- who is who: nid (first 4 bytes of a signing key) → person */
  let byNid = new Map(), dmByKid = new Map();
  function people() {
    const out = [];
    for (const [userId, p] of Object.entries(M.peers)) out.push({ userId, sign: p.sign, box: p.box, name: p.name || '' });
    for (const t of Object.values(M.teams)) for (const r of Object.values(t.roster || {})) if (!out.some(o => o.sign === r.sign)) out.push(Object.assign({}, r));
    return out;
  }
  function reindex() {
    byNid = new Map(); dmByKid = new Map();
    for (const p of people()) {
      const nid = SRM.nidOf(p.sign); byNid.set(nid, p);
      try { const k = SRM.dmKey(M.id, p); dmByKid.set(SRM.hex(k.kid), { key: k.key, kid: k.kid, nid, p }); } catch (e) { }
    }
  }
  const signKeyFor = (nid) => nid === myNid() ? B64.dec(M.id.signPub) : byNid.has(nid) ? B64.dec(byNid.get(nid).sign) : null;
  function nameOf(nid, room) {
    if (nid === myNid()) return 'Du';
    const p = byNid.get(nid); if (!p) return 'Unbekannt (' + nid + ')';
    if (p.userId && room && x.client()) return x.displayName(p.userId, room);
    return p.name || (p.userId ? p.userId.replace(/^@/, '').split(':')[0] : nid);
  }

  /* ---------------- radio link: state from Java (or the simulator) */
  const R = { state: 'off', addr: '', name: '', error: '', node: 0, fw: '', fwOk: null, ch: null, cfgDone: false, battery: null, chUtil: null, nodes: new Map(), wasReady: false, cfgId: 0 };
  window.SRMeshState = function (json) {
    let s; try { s = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
    const before = R.state;
    Object.assign(R, { state: s.state || 'off', addr: s.addr || R.addr, name: s.name || R.name, error: s.error || '' });
    if (R.state === 'ready' && before !== 'ready') { R.cfgDone = false; R.wasReady = true; R.cfgId = 1 + Math.floor(Math.random() * 0x7ffffff0); raw(SRM.TO.wantConfig(R.cfgId)); }
    if (before === 'ready' && R.state !== 'ready' && R.state !== 'off') { N.vibrate(400); N.notify('SR_Comms', 'Funkgerät getrennt', 'mesh-link'); toast('Funkgerät getrennt. SR_Comms verbindet neu…'); }
    if (R.state !== 'ready') R.cfgDone = false;
    x.scheduleRender();
  };
  window.SRMeshIn = function (b64) { try { onFrame(B64.dec(b64)); } catch (e) { console.warn('mesh in', e); } };
  const ready = () => R.state === 'ready' && R.cfgDone;

  function fwOk(v) { const m = /^(\d+)\.(\d+)/.exec(v || ''); return m ? (+m[1] > 2 || (+m[1] === 2 && +m[2] >= 5)) : null; }
  function onFrame(u8) {
    const f = SRM.fromRadio(u8);
    if (f.myInfo) R.node = f.myInfo.node;
    if (f.metadata) { R.fw = f.metadata.firmware; R.fwOk = fwOk(R.fw); }
    if (f.channel && f.channel.index === 0) R.ch = f.channel;
    if (f.nodeInfo) {
      const n = f.nodeInfo; R.nodes.set(n.num, n);
      if (n.num === R.node && n.battery != null) { const was = R.battery; R.battery = n.battery; R.chUtil = n.chUtil; if (n.battery <= 20 && n.battery > 0 && (was == null || was > 20)) { toast('Akku des Funkgeräts: ' + n.battery + ' %'); N.notify('SR_Comms', 'Akku des Funkgeräts schwach', 'mesh-batt'); } }
    }
    if (f.configComplete != null && f.configComplete === R.cfgId) { R.cfgDone = true; if (R.fwOk === false) toast('Firmware ' + R.fw + ' ist alt: bitte auf 2.5 oder neuer aktualisieren.'); afterReady(); }
    if (f.rebooted) { R.cfgDone = false; R.cfgId = 1 + Math.floor(Math.random() * 0x7ffffff0); raw(SRM.TO.wantConfig(R.cfgId)); }
    if (f.packet && f.packet.port === SRM.PORT_SR && f.packet.payload) onPacket(f.packet);
    x.scheduleRender();
  }
  /** Does the radio's channel carry the team that is chosen for the radio? */
  function channelOk() { const t = M && M.teams[prefs().radioTeam]; return !!(t && R.ch && R.ch.psk && SRM.eq(R.ch.psk, B64.dec(t.chpsk))); }

  /* ---------------- sending: paced queue (LoRa airtime) */
  const q = []; let pumping = false;
  function raw(frame) { N.meshSend(frame); }
  function radioSend(payload) {
    if (prefs().silence) return false;
    const id = (1 + Math.floor(Math.random() * 0xfffffffe)) >>> 0;
    q.push(SRM.TO.packet({ port: SRM.PORT_SR, payload, id, hopLimit: 3 }));
    pump(); return true;
  }
  async function pump() {
    if (pumping) return; pumping = true;
    while (q.length) { if (R.state !== 'ready') { await x.sleep(1000); if (R.state === 'off') { q.length = 0; break; } continue; } raw(q.shift()); await x.sleep(PACE); }
    pumping = false;
  }
  function admin(payload) { raw(SRM.TO.packet({ to: R.node, port: SRM.PORT_ADMIN, payload, id: (1 + Math.floor(Math.random() * 0xfffffffe)) >>> 0, hopLimit: 0, wantResponse: true })); }

  /* ---------------- routes: how a room reaches its people over the radio */
  function teamKey(t) { return { kid: B64.dec(t.kid), key: B64.dec(t.key) }; }
  /** → {kind:'team'|'dm', key, kid, sign} or {why} */
  function route(room) {
    if (!M) return { why: 'Gesperrt' };
    if (!room) return { why: 'Kein Raum' };
    const roomId = room.roomId || room;
    const t = M.teams[roomId];
    if (t) {
      if (prefs().radioTeam !== roomId) return { why: 'Funkgerät ist auf ein anderes Team eingestellt' };
      return Object.assign({ kind: 'team', sign: false }, teamKey(t));
    }
    if (room.roomId && x.isDM(room)) {
      const p = x.dmPartner(room); const peer = p && M.peers[p];
      if (!peer) return { why: 'Noch kein Funk-Schlüssel mit dieser Person (entsteht automatisch, wenn ihr beide Grün seid und SR_Comms 0.4.0 habt)' };
      if (x.level(p) !== 'green') return { why: 'Funk nur mit Grün' };
      const k = SRM.dmKey(M.id, peer); return { kind: 'dm', key: k.key, kid: k.kid, sign: true };
    }
    return { why: 'Für diese Gruppe gibt es noch kein Mesh-Team' };
  }
  const meshOk = (room) => ready() && channelOk() && !!route(room).kind;
  function lteUp() { return navigator.onLine !== false && ['SYNCING', 'PREPARED'].includes(x.syncState()); }
  /** Channel for a send. force: 'auto' | 'mesh' | 'lte'. → 'lte' | 'mesh' | 'none' | 'silence' */
  function pick(room, force) {
    if (prefs().silence) return 'silence';
    const m = meshOk(room), noRoom = !(room && room.roomId) || !x.client().getRoom(room.roomId);
    if (noRoom) return m ? 'mesh' : 'none';                       // mesh-only team (joined by QR)
    if (force === 'mesh') return m ? 'mesh' : 'none';
    if (force === 'lte') return 'lte';
    if (prefs().meshPrim === 'mesh' && m) return 'mesh';
    if (lteUp()) return 'lte';
    if (prefs().meshAuto && m) return 'mesh';
    return 'lte';                                                  // the Matrix SDK keeps it until the server is back
  }
  function seal(rt, type, content, extra) {
    return SRM.seal(Object.assign({ type, kid: rt.kid, key: rt.key, me: M.id, content, pad: !!prefs().meshPad, sign: rt.sign }, extra || {}));
  }

  /* ---------------- local message store for what came or went over the radio */
  function addMsg(roomId, m) {
    const list = M.msgs[roomId] = M.msgs[roomId] || [];
    if (list.some(o => o.id === m.id)) return;
    list.push(m); list.sort((a, b) => a.ts - b.ts);
    const cut = now() - 14 * DAY; M.msgs[roomId] = list.filter(o => o.ts > cut).slice(-200);
    save(); x.scheduleRender();
  }
  /** Messages for the chat, minus those already in the Matrix room (same mesh id). */
  function chatItems(roomId, matrixMeshIds) { return (M && M.msgs[roomId] || []).filter(m => !matrixMeshIds.has(m.id)); }

  async function sendText(room, text, force, opts) {
    const ch = pick(room, force);
    if (ch === 'silence') { toast('Funkstille ist an: nichts wird gesendet.'); return false; }
    if (ch === 'none') { toast(route(room).why || (!ready() ? 'Kein Funkgerät verbunden.' : !channelOk() ? 'Funkgerät ist nicht für dieses Team eingerichtet.' : 'Über Funk nicht erreichbar.')); return false; }
    const tile = opts && opts.tile != null ? opts.tile : null;
    if (ch === 'lte') {
      const c = { msgtype: 'm.text', body: text }; if (tile != null) c[KEY_TILE] = tile;
      return !!(await x.sendContent(room, c, opts && opts.timerMs));
    }
    const rt = route(room), roomId = room.roomId || room;
    const msgId = SRM.rnd(6), idHex = SRM.hex(msgId);
    try {
      if (tile != null) radioSend(seal(rt, T.TILE, SRM.cat(Uint8Array.of(tile), te.encode(text).subarray(0, 40)), { msgId }));
      else { const parts = C.textParts(text, SRM.textRoom(rt.sign)); parts.forEach((p, i) => radioSend(seal(rt, T.TEXT, p, { msgId, part: i, count: parts.length }))); }
    } catch (e) { toast(e.message || String(e)); return false; }
    seen.add(idHex);
    addMsg(roomId, { id: idHex, nid: myNid(), ts: now(), kind: tile != null ? 'tile' : 'text', text, mine: true, acks: [], synced: false });
    return true;
  }

  /* ---------------- incoming packets */
  const partsBuf = new Map(); const heard = new Map(); let pingRun = null;
  function keyFor(h) {
    const kid = h.kidHex;
    for (const [roomId, t] of Object.entries(M.teams)) {
      if (t.kid && SRM.hex(B64.dec(t.kid)) === kid) return { kind: 'team', roomId, key: B64.dec(t.key), kid: B64.dec(t.kid) };
      if (t.prev && t.prev.until > now() && SRM.hex(B64.dec(t.prev.kid)) === kid) return { kind: 'team', roomId, key: B64.dec(t.prev.key), kid: B64.dec(t.prev.kid), old: true };
    }
    const d = dmByKid.get(kid); if (d) return { kind: 'dm', key: d.key, kid: d.kid, nid: d.nid, p: d.p };
    return null;
  }
  function dmRoomOf(p) { if (!p || !p.userId || !x.client()) return null; const r = x.dmWith(p.userId); return r ? r.roomId : null; }
  function onPacket(pk) {
    const h = SRM.head(pk.payload); if (!h) return;
    const k = keyFor(h); if (!k) return;                                   // not for us (other team, other people)
    const o = k.kind === 'dm' ? SRM.openDm(pk.payload, k.key, signKeyFor) : SRM.open(pk.payload, k.key, signKeyFor);
    if (!o || o.nid === myNid()) return;
    if (k.kind === 'dm' && o.nid !== k.nid) return;                        // a direct key only speaks for its two people
    heard.set(o.nid, { ts: now(), snr: pk.snr, rssi: pk.rssi, hops: pk.hopStart ? pk.hopStart - pk.hopLimit : null });
    const dupKey = o.msgId + ':' + o.part;
    if (o.type !== T.SOS && seen.has(dupKey)) return;
    if (o.type !== T.SOS) seen.add(dupKey);
    const roomId = k.kind === 'team' ? k.roomId : dmRoomOf(k.p);
    const rt = k.kind === 'team' ? { kind: 'team', key: k.key, kid: k.kid, sign: false } : { kind: 'dm', key: k.key, kid: k.kid, sign: true };
    const room = roomId && x.client() ? x.client().getRoom(roomId) : null;
    const ackBack = (kind, extra) => setTimeout(() => radioSend(seal(rt, T.ACK, extra ? SRM.cat(C.ack(kind, o.msgId), extra) : C.ack(kind, o.msgId))), 400 + Math.random() * 2500);
    if (k.kind === 'dm' && o.sigOk !== true) return;                        // direct messages must carry a valid signature
    switch (o.type) {
      case T.TEXT: {
        if (!roomId) return;
        let b = partsBuf.get(o.msgId); if (!b) { b = { parts: [], count: o.count, ts: o.ts }; partsBuf.set(o.msgId, b); }
        b.parts[o.part] = o.content;
        if (b.parts.filter(Boolean).length < b.count) return;
        partsBuf.delete(o.msgId);
        addMsg(roomId, { id: o.msgId, nid: o.nid, ts: b.ts * 1000, kind: 'text', text: td.decode(SRM.cat(...b.parts)), mine: false });
        notifyIn(roomId); ackBack(ACK.RECV); return;
      }
      case T.TILE:
        if (!roomId) return;
        addMsg(roomId, { id: o.msgId, nid: o.nid, ts: o.ts * 1000, kind: 'tile', text: td.decode(o.content.subarray(1)), mine: false });
        notifyIn(roomId); ackBack(ACK.RECV); return;
      case T.POS: {
        if (!roomId) return; const g = C.unpos(o.content); if (!g) return;
        const pr = M.pos[roomId] = M.pos[roomId] || {}; pr[o.nid] = Object.assign(g, { ts: o.ts * 1000, via: 'mesh' }); save(); x.scheduleRender(); return;
      }
      case T.SOS: {
        if (!roomId) return;
        const g = C.unpos(o.content);
        const cur = M.sos[roomId];
        if (o.sigOk !== true) { if (!cur || cur.msgId !== o.msgId) toast('Ein SOS mit ungültiger Unterschrift wurde verworfen.'); return; }
        ackBack(ACK.SOS);
        if (cur && cur.msgId === o.msgId) return;                            // repeat of the same SOS: answer again, alarm once
        M.sos[roomId] = { msgId: o.msgId, nid: o.nid, ts: o.ts * 1000, lat: g && g.lat, lon: g && g.lon, acc: g && g.acc, via: 'mesh', seen: false };
        save(); alarm(roomId); return;
      }
      case T.SOSEND: {
        if (!roomId || o.sigOk !== true) return;
        const cur = M.sos[roomId]; if (cur && cur.nid === o.nid) { delete M.sos[roomId]; save(); toast('SOS beendet: ' + nameOf(o.nid, room)); x.scheduleRender(); }
        return;
      }
      case T.ACK: {
        const a = C.unack(o.content); if (!a) return;
        if (a.kind === ACK.PONG && pingRun && pingRun.id === a.msgId) { pingRun.res.set(o.nid, { snr: o.content.length > 7 ? ((o.content[7] << 24) >> 24) / 4 : null, back: pk.snr }); if (pingRun.draw) pingRun.draw(); return; }
        if (a.kind === ACK.SOS) { for (const s of Object.values(M.sos)) if (s.mine && s.msgId === a.msgId) { s.acks = s.acks || []; if (!s.acks.includes(o.nid)) s.acks.push(o.nid); save(); x.scheduleRender(); } return; }
        for (const list of Object.values(M.msgs)) for (const m of list) if (m.mine && m.id === a.msgId) { m.acks = m.acks || []; if (!m.acks.includes(o.nid)) { m.acks.push(o.nid); save(); x.scheduleRender(); } }
        return;
      }
      case T.PING: { const snr = pk.snr == null ? 127 : Math.max(-128, Math.min(127, Math.round(pk.snr * 4))); ackBack(ACK.PONG, Uint8Array.of(snr & 255)); return; }
      case T.KEYUPD: {
        if (k.kind !== 'dm' || o.sigOk !== true) return;
        const u = C.unkeyupd(o.content); const t = u && M.teams[u.roomId];
        if (!t || !t.admin || SRM.nidOf(t.admin) !== o.nid) return;           // only the team admin renews keys
        applyKey(u.roomId, { kid: u.kid, key: u.key, chpsk: u.chpsk, created: u.created }, 'mesh');
        if (prefs().radioTeam === u.roomId) toast('Neuer Team-Schlüssel über Funk erhalten. Funkgerät neu einrichten (Kanäle).');
        return;
      }
      case T.ROSTER: {
        const t = M.teams[roomId]; if (k.kind !== 'team' || !t || o.sigOk !== true || !t.admin || SRM.nidOf(t.admin) !== o.nid) return;
        const r = C.unroster(o.content); if (!r) return;
        t.roster = t.roster || {}; t.roster[SRM.nidOf(r.sign)] = r; reindex(); save(); x.scheduleRender(); return;
      }
      case T.TILES: {
        const t = M.teams[roomId]; if (k.kind !== 'team' || !t || o.sigOk !== true || !t.admin || SRM.nidOf(t.admin) !== o.nid) return;
        const i = o.content[0]; if (i < 8) { t.tiles = (t.tiles || TILES_DEFAULT).slice(); t.tiles[i] = td.decode(o.content.subarray(1)); save(); x.scheduleRender(); }
        return;
      }
    }
  }
  function notifyIn(roomId) {
    const t = x.top();
    if (!((t.name === 'chat' || t.name === 'mchat') && t.roomId === roomId && document.visibilityState === 'visible')) N.notify('SR_Comms', 'Neue Nachricht (Funk)', roomId);
  }
  function alarm(roomId) {
    N.notify('SOS', 'Notruf im Team. SR_Comms öffnen.', 'sos');      // no name, no place on the lock screen
    N.vibrate(1500); setTimeout(() => N.vibrate(1500), 2000);
    x.scheduleRender();
    if (!$lockHidden()) x.renderLock && x.renderLock();
  }
  const $lockHidden = () => document.getElementById('lock').classList.contains('hidden');

  /* ---------------- SOS */
  const sosTimers = {};
  async function sos(room) {
    const roomId = room.roomId || room;
    const silent = prefs().silence;
    const ok = await confirmSheet('SOS senden?', (silent ? 'Funkstille ist an. Das SOS bricht sie: ' : '') + 'Alle im Team bekommen einen Alarm mit deiner Position, über den Server und über Funk, solange bis zwei bestätigen oder du es beendest.', 'SOS senden', true);
    if (!ok) return;
    let g = null; x.busy(true, 'Position wird bestimmt…');
    try { g = await Promise.race([x.getPos(), x.sleep(12000).then(() => null)]); } catch (e) { }
    x.busy(false);
    const msgId = SRM.rnd(6), idHex = SRM.hex(msgId);
    M.sos[roomId] = { mine: true, msgId: idHex, ts: now(), lat: g && g.lat, lon: g && g.lon, acc: g && g.acc, acks: [], tries: 0 };
    save(); x.scheduleRender();
    const r = room.roomId ? x.client().getRoom(roomId) : null;
    if (r && lteUp()) x.sendContent(r, { msgtype: 'm.text', body: 'SOS! Notruf' + (g ? ' · Position ' + g.lat.toFixed(5) + ', ' + g.lon.toFixed(5) : ' · Position unbekannt'), [KEY_SOS]: { id: idHex, lat: g && g.lat, lon: g && g.lon, acc: g && g.acc } }, 0, true);
    const rt = route(r || roomId);
    const once = () => {
      const s = M.sos[roomId]; if (!s || s.msgId !== idHex) return;
      if ((s.acks || []).length >= 2 || s.tries >= SOS_TRIES) return;
      if (rt.kind && ready() && channelOk()) {
        const wasSilent = prefs().silence; if (wasSilent) prefs().silence = false;
        radioSend(seal(rt, T.SOS, C.pos(g || { lat: 0, lon: 0, acc: 65535 }), { msgId }));
        prefs().silence = wasSilent; s.tries++; save();
      }
      sosTimers[roomId] = setTimeout(once, SOS_EVERY);
    };
    once();
    toast('SOS gesendet.');
  }
  async function sosEnd(roomId) {
    const s = M.sos[roomId]; if (!s) return;
    clearTimeout(sosTimers[roomId]); delete M.sos[roomId]; save(); x.scheduleRender();
    if (!s.mine) return;
    const r = x.client() && x.client().getRoom(roomId);
    if (r && lteUp()) x.sendContent(r, { msgtype: 'm.text', body: 'SOS beendet', [KEY_SOS]: { id: s.msgId, end: true } }, 0, true);
    const rt = route(r || roomId);
    if (rt.kind && ready() && channelOk()) { const wasSilent = prefs().silence; prefs().silence = false; radioSend(seal(rt, T.SOSEND, Uint8Array.of(1))); prefs().silence = wasSilent; }
    toast('SOS beendet.');
  }
  function sosBanner(roomId, room) {
    const s = M && M.sos[roomId]; if (!s) return '';
    if (s.mine) return `<div class="banner sosbar"><b>Dein SOS läuft</b> · bestätigt von ${(s.acks || []).length}${s.acks && s.acks.length ? ' (' + esc(s.acks.map(n => nameOf(n, room)).join(', ')) + ')' : ''}<button class="btn red" data-sos="end" data-room="${esc(roomId)}">SOS beenden</button></div>`;
    const who = s.nid ? nameOf(s.nid, room) : s.userId && room ? x.displayName(s.userId, room) : 'Teammitglied';
    return `<div class="banner sosbar"><b>SOS von ${esc(who)}</b> · ${x.fmtTime(s.ts)}${s.lat ? ' · <span class="coords">' + s.lat.toFixed(5) + ', ' + s.lon.toFixed(5) + '</span>' : ' · Position unbekannt'}
      <span class="btns">${s.lat ? `<button class="btn line" data-sos="map" data-room="${esc(roomId)}">Karte</button>` : ''}<button class="btn line" data-sos="seen" data-room="${esc(roomId)}">${s.seen ? 'Ausblenden' : 'Gesehen'}</button></span></div>`;
  }
  function mountSos(root) {
    root.querySelectorAll('[data-sos]').forEach(b => b.onclick = () => {
      const roomId = b.dataset.room, s = M.sos[roomId]; if (!s) return;
      if (b.dataset.sos === 'end') return sosEnd(roomId);
      if (b.dataset.sos === 'map') return x.go('tmap', { roomId, key: 'sos' + s.ts });
      if (s.seen) { delete M.sos[roomId]; } else s.seen = true;
      save(); x.scheduleRender();
    });
  }

  /* ---------------- Matrix side: keys and ids travel in the encrypted room */
  function isAdminOf(room, userId) { const m = room.getMember(userId); return !!(m && m.powerLevel >= 100); }
  function onMatrixEvent(ev, room) {
    if (!M || !room || ev.isDecryptionFailure && ev.isDecryptionFailure()) return;
    const type = ev.getType(), c = ev.getContent() || {}, from = ev.getSender(), me = x.client().getUserId();
    if (type === EV_ID) {
      if (from === me || x.level(from) !== 'green' || !c.sign || !c.box) return;
      const p = M.peers[from]; if (p && p.sign === c.sign && p.box === c.box) return;
      if (p && p.sign !== c.sign && p.verifiedSign) { /* a changed key from a green person: accept, it came through the verified room */ }
      M.peers[from] = { sign: c.sign, box: c.box, userId: from, name: x.displayName(from, room) }; reindex(); save(); x.scheduleRender();
      return;
    }
    if (type === EV_KEY) {
      if (!(from === me || x.level(from) === 'green') || !isAdminOf(room, from) || !c.key || !c.kid || !c.chpsk) return;
      applyKey(room.roomId, c, 'matrix', room.name);
      return;
    }
    if (type === 'm.room.message' && c[KEY_SOS] && from !== me) {
      const s = c[KEY_SOS]; if (now() - ev.getTs() > 3600e3) return;
      const cur = M.sos[room.roomId];
      if (s.end) { if (cur && (cur.msgId === s.id || cur.userId === from)) { delete M.sos[room.roomId]; save(); x.scheduleRender(); } return; }
      if (cur && cur.msgId === s.id) return;
      M.sos[room.roomId] = { msgId: s.id, userId: from, ts: ev.getTs(), lat: s.lat, lon: s.lon, acc: s.acc, via: 'lte', seen: false };
      save(); alarm(room.roomId);
    }
  }
  function applyKey(roomId, c, via, name) {
    const t = M.teams[roomId];
    if (t && t.kid === c.kid && t.key === c.key) {               // same key: tiles / roster / name may have changed
      if (Array.isArray(c.tiles)) t.tiles = c.tiles.slice(0, 8);
      if (c.roster) { t.roster = Object.assign(t.roster || {}, c.roster); reindex(); }
      if (name) t.name = name; save(); x.scheduleRender(); return;
    }
    if (t && t.created && c.created && c.created < t.created) return;   // older key arrived late
    const nt = Object.assign({}, t || {}, { kid: c.kid, key: c.key, chpsk: c.chpsk, created: c.created || now(), name: name || (t && t.name) || c.name || 'Team' });
    if (c.admin) nt.admin = c.admin;
    if (Array.isArray(c.tiles)) nt.tiles = c.tiles.slice(0, 8); else nt.tiles = nt.tiles || TILES_DEFAULT.slice();
    if (c.roster) nt.roster = Object.assign({}, nt.roster || {}, c.roster);
    if (t && t.key) nt.prev = { kid: t.kid, key: t.key, until: now() + KEEP_OLD };
    M.teams[roomId] = nt; reindex(); save(); x.scheduleRender();
    if (via === 'matrix') ensureIds();
  }
  /** Publish my mesh id in rooms that need it (green DMs, rooms with a team). Only over the server. */
  async function ensureIds() {
    if (!M || !lteUp()) return;
    const c = x.client(); if (!c) return;
    for (const room of x.rooms()) {
      if (room.getMyMembership() !== 'join') continue;
      const dm = x.isDM(room), p = dm ? x.dmPartner(room) : null;
      const need = M.teams[room.roomId] || (dm && p && x.level(p) === 'green');
      const tag = M.id.signPub + (M.teams[room.roomId] ? ':' + M.teams[room.roomId].created : '');
      if (!need || M.sent[room.roomId] === tag) continue;
      if (!x.richRule(room).ok) continue;                         // only to green people (green DM / "Nur Grün" group)
      try { await c.sendEvent(room.roomId, EV_ID, { v: 1, sign: M.id.signPub, box: M.id.boxPub }); M.sent[room.roomId] = tag; save(); } catch (e) { }
    }
  }
  /** Admin: make (or renew) the team key and hand it out. */
  async function makeTeam(room, why) {
    const old = M.teams[room.roomId];
    const key = SRM.rnd(32);
    const c = { v: 1, kid: B64.enc(SRM.kidOf(key)), key: B64.enc(key), chpsk: B64.enc(SRM.rnd(32)), created: now(), admin: M.id.signPub, name: room.name,
      tiles: (old && old.tiles) || TILES_DEFAULT.slice(), roster: (old && old.roster) || {} };
    await x.client().sendEvent(room.roomId, EV_KEY, c);
    applyKey(room.roomId, c, 'matrix', room.name);
    // offline members (and those whose server is unreachable) get it over the radio, sealed for each one
    if (old && ready() && channelOk() && prefs().radioTeam === room.roomId) {
      for (const p of rosterOf(room)) {
        if (p.self || !p.box) continue;
        const dk = SRM.dmKey(M.id, p);
        radioSend(SRM.seal({ type: T.KEYUPD, kid: dk.kid, key: dk.key, me: M.id, content: C.keyupd({ kid: c.kid, key: c.key, chpsk: c.chpsk, created: c.created, roomId: room.roomId }), sign: true, pad: !!prefs().meshPad }));
      }
    }
    if (prefs().radioTeam === room.roomId && R.state === 'ready') setupRadio(room.roomId, true);
    toast(why || 'Team-Schlüssel verteilt.');
  }
  /** Everyone of a team: Matrix members with a mesh id + people joined by QR. */
  function rosterOf(room) {
    const out = [], roomId = room.roomId || room, t = M.teams[roomId];
    const cl = x.client(), r = cl && cl.getRoom(roomId);
    out.push({ nid: myNid(), name: 'Du', self: true, sign: M.id.signPub, box: M.id.boxPub });
    if (r) for (const m of x.members(r)) { if (m.userId === cl.getUserId()) continue; const p = M.peers[m.userId]; out.push({ nid: p ? SRM.nidOf(p.sign) : null, userId: m.userId, name: x.displayName(m.userId, r), sign: p && p.sign, box: p && p.box, lv: x.level(m.userId) }); }
    if (t && t.roster) for (const [nid, p] of Object.entries(t.roster)) if (!out.some(o => o.nid === nid)) out.push({ nid, userId: p.userId, name: p.name || nid, sign: p.sign, box: p.box, qr: true });
    return out;
  }

  /* ---------------- radio setup (to the own node: owner, LoRa EU 868, no own GPS broadcasts, SR channel) */
  async function setupRadio(roomId, quiet) {
    const t = M.teams[roomId]; if (!t) { toast('Zuerst ein Mesh-Team wählen.'); return; }
    if (R.state !== 'ready' || !R.node) { toast('Funkgerät nicht verbunden.'); return; }
    for (let i = 0; i < 120 && (q.length || pumping); i++) await x.sleep(250);      // packets for the old channel go out first
    prefs().radioTeam = roomId; x.savePrefs();
    if (!quiet) x.busy(true, 'Funkgerät wird eingerichtet…');
    admin(SRM.ADMIN.begin()); await x.sleep(300);
    admin(SRM.ADMIN.owner('SR-' + myNid().slice(0, 4).toUpperCase(), 'SR')); await x.sleep(300);
    admin(SRM.ADMIN.lora()); await x.sleep(300);
    admin(SRM.ADMIN.position()); await x.sleep(300);
    admin(SRM.ADMIN.channel(B64.dec(t.chpsk), 'SR')); await x.sleep(300);
    admin(SRM.ADMIN.commit());
    R.ch = { index: 0, role: 1, name: 'SR', psk: B64.dec(t.chpsk), posPrecision: 0 };   // until the radio reports back
    await x.sleep(1500);
    if (!quiet) x.busy(false);
    R.cfgId = 1 + Math.floor(Math.random() * 0x7ffffff0); R.cfgDone = false; raw(SRM.TO.wantConfig(R.cfgId));
    toast('Funkgerät eingerichtet: Kanal „SR“ für ' + (t.name || 'das Team') + '.');
    x.scheduleRender();
  }

  /* ---------------- positions over the radio */
  const lastPos = {};
  function sendPos(room, g) {
    const roomId = room.roomId || room, rt = route(room);
    if (!rt.kind || !ready() || !channelOk() || prefs().silence) return false;
    radioSend(seal(rt, T.POS, C.pos(g)));
    lastPos[roomId] = { g, ts: now() }; return true;
  }
  /** Called every minute by a live share: over the radio only after posIv minutes AND > 50 m moved (first one always). */
  function livePos(room, g) {
    const roomId = room.roomId || room, l = lastPos[roomId], iv = (prefs().posIv || 5) * 60e3;
    if (l && (now() - l.ts < iv || dist(l.g, g) < 50)) return false;
    return sendPos(room, g);
  }
  function dist(a, b) { const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2; return 12742e3 * Math.asin(Math.sqrt(h)); }

  /* ---------------- after the radio is ready / the server is back */
  function afterReady() {
    const t = M && M.teams[prefs().radioTeam];
    if (t && !channelOk()) toast('Das Funkgerät ist noch nicht für „' + (t.name || 'Team') + '“ eingerichtet: Einstellungen › Kanäle › Funkgerät einrichten.');
  }
  async function syncBack() {
    if (!M || !lteUp()) return;
    const c = x.client(); if (!c) return;
    for (const [roomId, list] of Object.entries(M.msgs)) {
      const room = c.getRoom(roomId); if (!room || room.getMyMembership() !== 'join') continue;
      for (const m of list) {
        if (!m.mine || m.synced || !['text', 'tile'].includes(m.kind)) continue;
        try { await c.sendEvent(roomId, 'm.room.message', { msgtype: 'm.text', body: m.text, [KEY_MESH]: { id: m.id, ts: m.ts } }); m.synced = true; save(); } catch (e) { return; }
      }
    }
  }
  async function rotateCheck() {
    if (!M || !lteUp()) return;
    for (const [roomId, t] of Object.entries(M.teams)) {
      if (t.admin !== M.id.signPub || now() - (t.created || 0) < ROTATE) continue;
      const room = x.client().getRoom(roomId); if (!room) continue;
      try { await makeTeam(room, 'Team-Schlüssel nach 30 Tagen erneuert.'); } catch (e) { }
    }
  }
  let loopT = 0;
  function loop() { clearTimeout(loopT); if (!prefs().silence) { ensureIds(); syncBack(); rotateCheck(); } loopT = setTimeout(loop, 60e3); }
  function start() {
    if (!M) load();
    for (const t of Object.values(M.teams)) if (t.prev && t.prev.until < now()) delete t.prev;
    for (const [roomId, s] of Object.entries(M.sos)) { if (now() - s.ts > DAY) delete M.sos[roomId]; else if (s.mine) { s.tries = 0; } }
    if (prefs().radioAddr && R.state === 'off') N.meshConnect(prefs().radioAddr);
    loop();
    window.addEventListener('online', () => { if (!prefs().silence) { ensureIds(); syncBack(); } x.scheduleRender(); });
    window.addEventListener('offline', () => x.scheduleRender());
  }

  /* ---------------- UI pieces */
  const pill = (txt, cls) => `<span class="mtag ${cls || ''}">${esc(txt)}</span>`;
  function chHtml(roomId) { const f = (x.chForce && x.chForce()) || 'auto'; return f === 'mesh' ? 'Funk' : f === 'lte' ? 'Netz' : 'Auto'; }
  function msgHtml(m, room) {
    const who = !m.mine && room && !(room.roomId && x.isDM(room)) ? `<div class="who">${esc(nameOf(m.nid, room.roomId ? room : null))}</div>` : !m.mine && !room ? `<div class="who">${esc(nameOf(m.nid))}</div>` : '';
    const acks = m.mine ? ' · ' + (m.synced ? 'auch auf dem Server' : (m.acks && m.acks.length ? '✓ ' + m.acks.length : 'gesendet')) : '';
    return `<div class="m ${m.mine ? 'me' : ''}"><div class="bub ${m.kind === 'tile' ? 'tilemsg' : ''}">${who}${esc(m.text)}<div class="tm">${pill('Funk', 'mesh')} ${x.fmtTime(m.ts)}${acks}</div></div></div>`;
  }
  function tilesOf(room) { const t = M.teams[room.roomId || room]; return (t && t.tiles) || TILES_DEFAULT; }
  function tilesSheet(room, force) {
    const tiles = tilesOf(room);
    sheet(`<h2>Schnellnachricht</h2><div class="tiles">${tiles.map((t, i) => `<button class="tile" data-i="${i}">${esc(t)}</button>`).join('')}</div>
      <div class="note">Kurz und klein: passt über Funk in ein einziges Paket.</div><button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelectorAll('[data-i]').forEach(b => b.onclick = async () => { close(); await sendText(room, tiles[+b.dataset.i], force, { tile: +b.dataset.i }); });
    });
  }
  function chatBanner(room) {
    const roomId = room.roomId || room;
    let h = sosBanner(roomId, room.roomId ? room : null);
    if (prefs().silence) h += `<div class="banner t-orange">Funkstille: SR_Comms sendet nichts, auch keine Positionen. Nur SOS (mit Rückfrage).</div>`;
    const t = M && M.teams[roomId];
    if (!lteUp() && M) {
      const r = route(room);
      h += `<div class="banner mbar">${!r.kind ? 'Kein Server. ' + esc(r.why) : !ready() ? 'Kein Server und kein Funkgerät verbunden.' : !channelOk() ? 'Kein Server. Funkgerät ist nicht für dieses Team eingerichtet.' : 'Kein Server: Nachrichten gehen über Funk.'}</div>`;
    }
    void t;
    return h;
  }
  function listTop() {
    if (!M) return '';
    let h = '';
    for (const roomId of Object.keys(M.sos)) { const r = x.client().getRoom(roomId); h += sosBanner(roomId, r); }
    if (prefs().silence) h += `<div class="banner t-orange">Funkstille ist an</div>`;
    if (R.wasReady && R.state !== 'ready' && prefs().radioAddr) h += `<div class="banner mbar">Funkgerät getrennt${R.state === 'connecting' ? ' · verbinde neu…' : ''}</div>`;
    else if (ready() && R.battery != null && R.battery <= 20) h += `<div class="banner t-orange">Akku des Funkgeräts: ${R.battery} %</div>`;
    return h;
  }
  /** Teams joined by QR whose Matrix room this account does not have (mesh-only). */
  function listRows() {
    if (!M) return '';
    const c = x.client();
    return Object.entries(M.teams).filter(([id]) => !c.getRoom(id)).map(([id, t]) => {
      const last = (M.msgs[id] || []).slice(-1)[0];
      return `<button class="row" data-mroom="${esc(id)}"><div class="av lv-group">${esc((t.name || 'T').slice(0, 2).toUpperCase())}</div><div class="grow"><div class="ttl">${esc(t.name || 'Team')}<span class="tag" style="background:var(--bronze)">nur Funk</span></div><div class="sub2">${last ? esc((last.mine ? 'Du: ' : nameOf(last.nid) + ': ') + last.text) : 'Über QR beigetreten'}</div></div><div class="meta"><span>${last ? x.fmtTime(last.ts) : ''}</span></div></button>`;
    }).join('');
  }
  function lockHint() { if (!M) return ''; const s = Object.values(M.sos).find(o => !o.mine && !o.seen); return s ? `<div class="banner sosbar" style="max-width:360px;border-radius:12px"><b>SOS im Team</b> · zum Ansehen entsperren</div>` : ''; }
  const sw = (id, on, l, h) => `<button class="set" id="${id}"><div class="grow"><div class="l">${l}</div><div class="h">${h}</div></div><div class="sw ${on ? 'on' : ''}"></div></button>`;
  function stateText() {
    if (!prefs().radioAddr) return ['', 'Kein Funkgerät gekoppelt'];
    if (R.state === 'ready' && R.cfgDone) return ['on', 'Verbunden' + (R.name ? ' · ' + R.name : '') + (R.battery != null ? ' · Akku ' + R.battery + ' %' : '')];
    return { connecting: ['', 'Verbinde…'], ready: ['', 'Liest Einstellungen…'], pairing: ['off', 'Koppeln: Android fragt nach dem PIN des Funkgeräts (oft 123456)'], lost: ['off', 'Getrennt · verbinde neu…'], nobt: ['off', 'Bluetooth ist aus'], off: ['off', 'Getrennt'] }[R.state] || ['off', R.state];
  }

  /* settings › channels */
  function channelsScreen() {
    const p = prefs(), st = stateText(), t = M.teams[p.radioTeam];
    const teams = Object.entries(M.teams);
    return `<div class="screen"><div class="bar"><button class="ib flat" id="kBack" aria-label="Zurück">${x.icon('back')}</button><h1>Kanäle</h1></div><div class="scroll" style="padding-bottom:24px">
    <div class="sec">Funkgerät (Meshtastic)</div>
    <div class="set"><span class="dot ${st[0]}"></span><div class="grow"><div class="l">${esc(st[1])}</div><div class="h">${R.fw ? 'Firmware ' + esc(R.fw) + (R.fwOk === false ? ' · zu alt, bitte 2.5 oder neuer' : ' · ok') : 'Firmware: noch unbekannt'}${R.ch && ready() ? ' · Kanal ' + (channelOk() ? '„SR“ für ' + esc((t && t.name) || 'Team') : 'nicht von SR_Comms eingerichtet') : ''}</div></div></div>
    <div class="pad stack" style="padding-bottom:4px">
      <button class="btn line" id="kScan">${p.radioAddr ? 'Anderes Funkgerät koppeln' : 'Funkgerät suchen und koppeln'}</button>
      ${p.radioAddr ? `<div class="btns"><button class="btn line" id="kConn">${R.state === 'ready' ? 'Trennen' : 'Verbinden'}</button><button class="btn line" id="kForget">Vergessen</button></div>` : ''}
    </div>
    <button class="set" id="kTeam"><div class="grow"><div class="l">Team auf dem Funkgerät</div><div class="h">${teams.length ? 'Ein Funkgerät spricht mit einem Team. Direktnachrichten laufen über denselben Kanal.' : 'Noch kein Mesh-Team: in einer Gruppe „Nur Grün“ › Mesh-Team (Admin), oder per QR beitreten'}</div></div><div class="v">${t ? esc(t.name || 'Team') : 'wählen'}</div></button>
    ${t ? `<button class="set" id="kSetup"><div class="grow"><div class="l">Funkgerät einrichten</div><div class="h">Name SR-${esc(myNid().slice(0, 4).toUpperCase())}, EU 868, Long Fast, eigener Kanal „SR“ mit dem Team-Schlüssel, Funkgerät sendet keine eigene Position</div></div><div class="v">${channelOk() ? 'erneut' : 'einrichten'}</div></button>
    <button class="set" id="kRange" ${ready() && channelOk() ? '' : 'disabled'}><div class="grow"><div class="l">Reichweitentest</div><div class="h">Wer hört mich gerade, wie gut?</div></div><div class="v">starten</div></button>` : ''}
    <div class="sec">Welcher Weg</div>
    <button class="set" id="kPrim"><div class="grow"><div class="l">Erster Weg</div><div class="h">${p.meshPrim === 'mesh' ? 'Funk zuerst (wenn Funkgerät bereit), sonst Server' : 'Server (Handynetz) zuerst'}</div></div><div class="v">${p.meshPrim === 'mesh' ? 'Funk' : 'Server'}</div></button>
    ${sw('kAuto', p.meshAuto, 'Automatisch auf Funk ausweichen', 'Ohne Server gehen Nachrichten, Schnellnachrichten und Positionen über das Funkgerät')}
    ${sw('kSil', p.silence, 'Funkstille', 'Nichts senden, keine Positionen, auf keinem Weg. SOS fragt nach.')}
    ${sw('kPad', p.meshPad, 'Gleich große Funkpakete', 'Füllt Pakete auf 64 / 128 / 207 Bytes auf: Mithörer sehen nicht, was kurz oder lang ist. Kostet Sendezeit.')}
    <button class="set" id="kIv"><div class="grow"><div class="l">Live-Position über Funk</div><div class="h">Höchstens so oft, und nur wenn du dich mehr als 50 m bewegt hast</div></div><div class="v">alle ${p.posIv || 5} Min</div></button>
    <div class="sec">Sicherheit über Funk</div>
    <div class="note pad" style="padding-top:4px">SR_Comms verschlüsselt jedes Funkpaket selbst (XSalsa20-Poly1305) und unterschreibt SOS, Direktnachrichten und Admin-Pakete (Ed25519). Mit der normalen Meshtastic-App ist nichts lesbar. Funk ist trotzdem ortbar: wer sendet, kann angepeilt werden. Funkstille hilft dagegen.<br>Bluetooth-Verbindung bleibt nur, solange SR_Comms läuft (kein Hintergrunddienst in dieser Version).</div>
    </div></div>`;
  }
  function channelsMount() {
    const p = prefs(), $ = (id) => document.getElementById(id);
    $('kBack').onclick = () => SRC.back();
    $('kScan').onclick = () => scanSheet();
    if ($('kConn')) $('kConn').onclick = () => { if (R.state === 'ready') { N.meshDisconnect(); R.state = 'off'; } else N.meshConnect(p.radioAddr); x.render(); };
    if ($('kForget')) $('kForget').onclick = () => { N.meshDisconnect(); p.radioAddr = ''; x.savePrefs(); R.state = 'off'; R.wasReady = false; x.render(); };
    $('kTeam').onclick = () => {
      const teams = Object.entries(M.teams);
      if (!teams.length) { toast('Noch kein Mesh-Team.'); return; }
      sheet(`<h2>Team auf dem Funkgerät</h2>${teams.map(([id, t]) => `<button class="choice ${id === p.radioTeam ? 'primary' : ''}" data-t="${esc(id)}"><b>${esc(t.name || 'Team')}</b><small>Schlüssel ${esc(SRM.hex(B64.dec(t.kid)))} · seit ${new Date(t.created).toLocaleDateString('de-AT')}</small></button>`).join('')}<button class="btn line" data-a="x">Schließen</button>`, (el, close) => {
        el.querySelector('[data-a=x]').onclick = close;
        el.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { close(); p.radioTeam = b.dataset.t; x.savePrefs(); if (R.state === 'ready') setupRadio(p.radioTeam); else x.render(); });
      });
    };
    if ($('kSetup')) $('kSetup').onclick = () => setupRadio(p.radioTeam);
    if ($('kRange')) $('kRange').onclick = () => rangeTest(p.radioTeam);
    $('kPrim').onclick = () => { p.meshPrim = p.meshPrim === 'mesh' ? 'lte' : 'mesh'; x.savePrefs(); x.render(); };
    $('kAuto').onclick = () => { p.meshAuto = !p.meshAuto; x.savePrefs(); x.render(); };
    $('kSil').onclick = () => { p.silence = !p.silence; x.savePrefs(); toast(p.silence ? 'Funkstille an.' : 'Funkstille aus.'); x.render(); };
    $('kPad').onclick = () => { p.meshPad = !p.meshPad; x.savePrefs(); x.render(); };
    $('kIv').onclick = () => { const i = POS_IVS.indexOf(p.posIv || 5); p.posIv = POS_IVS[(i + 1) % POS_IVS.length]; x.savePrefs(); x.render(); };
  }
  async function scanSheet() {
    const perm = await N.meshPerms(); if (!perm.ok) { toast(perm.msg || 'Ohne Bluetooth-Erlaubnis geht das nicht.'); return; }
    const close = sheet(`<h2>Funkgerät suchen</h2><div class="note" id="kList">Suche 6 Sekunden… Das Funkgerät muss eingeschaltet und in der Nähe sein.</div><button class="btn line" data-a="x">Abbrechen</button>`, (el, c) => { el.querySelector('[data-a=x]').onclick = c; });
    const r = await N.meshScan();
    const el = document.getElementById('kList'); if (!el) return;
    if (!r.ok) { el.textContent = r.msg || 'Suche fehlgeschlagen.'; return; }
    if (!r.list.length) { el.textContent = 'Kein Meshtastic-Gerät gefunden. Bluetooth am Funkgerät an? Nicht schon mit einer anderen App verbunden?'; return; }
    el.outerHTML = r.list.map(d => `<button class="choice" data-addr="${esc(d.addr)}"><b>${esc(d.name || 'Meshtastic')}</b><small class="mono">${esc(d.addr)} · ${d.rssi} dBm</small></button>`).join('');
    document.querySelectorAll('[data-addr]').forEach(b => b.onclick = () => { close(); prefs().radioAddr = b.dataset.addr; x.savePrefs(); N.meshConnect(b.dataset.addr); toast('Verbinde… Beim ersten Mal fragt Android nach dem PIN des Funkgeräts.'); x.render(); });
  }
  function quality(snr) { return snr == null ? '' : snr > 0 ? 'sehr gut' : snr > -7 ? 'gut' : snr > -15 ? 'schwach' : 'an der Grenze'; }
  function rangeTest(roomId) {
    const t = M.teams[roomId]; if (!t) return;
    const rt = Object.assign({ kind: 'team', sign: false }, teamKey(t));
    const msgId = SRM.rnd(6);
    pingRun = { id: SRM.hex(msgId), res: new Map(), draw: null };
    const room = x.client().getRoom(roomId);
    const close = sheet(`<h2>Reichweitentest</h2><div class="note">Alle mit SR_Comms und Funkgerät im Team antworten automatisch. Dauert bis 30 Sekunden.</div><div id="rgList" class="stack"></div><button class="btn line" data-a="again">Nochmal</button><button class="btn line" data-a="x">Schließen</button>`, (el, c) => {
      el.querySelector('[data-a=x]').onclick = c;
      el.querySelector('[data-a=again]').onclick = () => { c(); rangeTest(roomId); };
    });
    close.onClose = () => { pingRun = null; };
    const draw = () => {
      const el = document.getElementById('rgList'); if (!el) return;
      const ros = rosterOf(room || roomId).filter(p => !p.self);
      el.innerHTML = ros.map(p => { const r = p.nid && pingRun && pingRun.res.get(p.nid); return `<div class="chk"><span class="grow">${esc(p.name)}</span><small class="${r ? 't-green' : 't-muted'}">${r ? 'hört dich ' + quality(r.snr) + (r.snr != null ? ' (' + r.snr.toFixed(1) + ' dB)' : '') + ' · du hörst ' + quality(r.back) : p.nid ? 'wartet…' : 'kein Funk-Schlüssel'}</small></div>`; }).join('') || '<div class="note">Niemand im Team hat einen Funk-Schlüssel.</div>';
    };
    pingRun.draw = draw; draw();
    radioSend(seal(rt, T.PING, Uint8Array.of(0), { msgId }));
    setTimeout(() => { if (pingRun && pingRun.id === SRM.hex(msgId)) { draw(); const el = document.getElementById('rgList'); if (el && !pingRun.res.size) el.insertAdjacentHTML('beforeend', '<div class="note">Keine Antwort. Funkgeräte an? Auf dasselbe Team eingerichtet?</div>'); } }, 30e3);
  }

  /* group info: mesh section */
  function infoHtml(room) {
    const t = M.teams[room.roomId], me = x.client().getUserId(), adm = isAdminOf(room, me), rich = x.richRule(room).ok;
    if (x.isDM(room)) {
      const p = x.dmPartner(room), peer = p && M.peers[p];
      return `<div class="sec" style="padding:6px 0 0">Funk (Meshtastic)</div><div class="note">${peer ? 'Funk-Schlüssel ausgetauscht (' + esc(SRM.nidOf(peer.sign)) + '). Direktnachrichten über Funk sind unterschrieben und nur für euch zwei lesbar.' : 'Noch kein Funk-Schlüssel: entsteht automatisch, wenn ihr beide Grün seid und SR_Comms 0.4.0 habt.'}</div>`;
    }
    const ros = t ? rosterOf(room) : [];
    return `<div class="sec" style="padding:6px 0 0">Mesh-Team (Funk)</div>
      ${t ? `<div class="kv" style="border-radius:12px"><div><span>Team-Schlüssel</span><span class="mono">${esc(SRM.hex(B64.dec(t.kid)))}</span></div><div><span>Seit</span><span>${new Date(t.created).toLocaleDateString('de-AT')} · neu nach 30 Tagen</span></div><div><span>Mit Funk-Schlüssel</span><span>${ros.filter(p => p.nid).length} von ${ros.length}</span></div><div><span>Funkgerät</span><span>${prefs().radioTeam === room.roomId ? (channelOk() ? 'auf dieses Team eingerichtet' : 'noch einrichten') : 'auf anderes Team'}</span></div></div>
        <div class="btns"><button class="btn line" id="mReach">Erreichbarkeit</button><button class="btn line" id="mMap">Team-Karte</button></div>
        ${adm ? `<button class="btn line" id="mTiles">Schnellnachrichten bearbeiten</button>
        <button class="btn line" id="mQr">Person ohne Server aufnehmen (QR)</button>
        <button class="btn line" id="mRenew">Schlüssel jetzt erneuern</button>
        <button class="btn red" id="mLost">Funkgerät verloren: neuer Schlüssel</button>` : `<button class="btn line" id="mUse">Funkgerät auf dieses Team</button>`}`
      : adm ? (rich ? `<button class="btn line" id="mMake">Mesh-Team einrichten</button><div class="note">Erzeugt den Team-Schlüssel und schickt ihn verschlüsselt an alle Mitglieder (nur Grün). Danach koppelt jede Person ihr Funkgerät unter Einstellungen › Kanäle.</div>` : `<div class="note">Mesh-Team nur in Gruppen „Nur Grün“.</div>`)
      : `<div class="note">Noch kein Mesh-Team. Ein Admin der Gruppe richtet es ein, oder du trittst per QR bei.</div>`}
      <button class="btn line" id="mJoin">Team per QR beitreten</button>`;
  }
  function infoMount(room) {
    const $ = (id) => document.getElementById(id);
    if (x.isDM(room)) return;
    const t = M.teams[room.roomId];
    if ($('mMake')) $('mMake').onclick = async () => { x.busy(true, 'Team-Schlüssel wird verteilt…'); try { await makeTeam(room); } catch (e) { toast(x.errText(e)); } x.busy(false); x.render(); };
    if ($('mRenew')) $('mRenew').onclick = async () => { if (!await confirmSheet('Schlüssel erneuern?', 'Alle bekommen den neuen Schlüssel über den Server; wer gerade nur Funk hat, bekommt ihn über Funk. Der alte Schlüssel wird noch 7 Tage gelesen.', 'Erneuern')) return; x.busy(true, 'Neuer Schlüssel…'); try { await makeTeam(room, 'Neuer Team-Schlüssel verteilt.'); } catch (e) { toast(x.errText(e)); } x.busy(false); x.render(); };
    if ($('mLost')) $('mLost').onclick = async () => { if (!await confirmSheet('Funkgerät verloren?', 'Ein neuer Schlüssel wird sofort verteilt. Das verlorene Funkgerät kann ab dann nichts mehr mithören. Personen, die nur per QR im Team sind, müssen neu per QR aufgenommen werden.', 'Neuer Schlüssel', true)) return; x.busy(true, 'Neuer Schlüssel…'); try { const tt = M.teams[room.roomId]; if (tt) tt.roster = {}; await makeTeam(room, 'Neuer Schlüssel: das verlorene Funkgerät ist ausgesperrt.'); } catch (e) { toast(x.errText(e)); } x.busy(false); x.render(); };
    if ($('mTiles')) $('mTiles').onclick = () => tilesEditor(room);
    if ($('mQr')) $('mQr').onclick = () => qrAdmit(room);
    if ($('mUse')) $('mUse').onclick = () => { prefs().radioTeam = room.roomId; x.savePrefs(); if (R.state === 'ready') setupRadio(room.roomId); else { toast('Gemerkt. Funkgerät unter Einstellungen › Kanäle koppeln.'); x.render(); } };
    if ($('mReach')) $('mReach').onclick = () => reachSheet(room);
    if ($('mMap')) $('mMap').onclick = () => x.go('tmap', { roomId: room.roomId, key: 'team' + room.roomId });
    $('mJoin').onclick = () => qrJoin();
    void t;
  }
  function reachSheet(room) {
    const ros = rosterOf(room).filter(p => !p.self);
    const ago = ts => { const m = Math.round((now() - ts) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? 'vor ' + m + ' Min' : 'vor ' + Math.round(m / 60) + ' Std'; };
    sheet(`<h2>Erreichbarkeit</h2>${ros.map(p => { const h = p.nid && heard.get(p.nid); const pos = p.nid && M.pos[room.roomId] && M.pos[room.roomId][p.nid]; return `<div class="chk"><span class="grow">${esc(p.name)}<br><small class="t-muted">${p.nid ? (p.qr ? 'per QR im Team' : 'Funk-Schlüssel da') : 'kein Funk-Schlüssel'}${pos ? ' · Position ' + ago(pos.ts) : ''}</small></span><small class="${h ? 't-green' : 't-muted'}">${h ? 'über Funk ' + ago(h.ts) + (h.snr != null ? ' · ' + quality(h.snr) : '') + (h.hops ? ' · ' + h.hops + ' Sprung' + (h.hops > 1 ? 'e' : '') : '') : 'noch nicht gehört'}</small></div>`; }).join('')}
      <div class="note">„Gehört“ zählt jedes Funkpaket seit dem Start von SR_Comms. Für einen frischen Stand: Reichweitentest (Einstellungen › Kanäle).</div><button class="btn line" data-a="x">Schließen</button>`, (el, close) => { el.querySelector('[data-a=x]').onclick = close; });
  }
  function tilesEditor(room) {
    const t = M.teams[room.roomId]; const tiles = (t.tiles || TILES_DEFAULT).slice();
    sheet(`<h2>Schnellnachrichten (Admin)</h2><div class="note">8 Kacheln für alle im Team. Kurz halten (höchstens 24 Zeichen).</div>
      ${tiles.map((v, i) => `<label class="f">Kachel ${i + 1}<input data-i="${i}" maxlength="24" value="${esc(v)}"></label>`).join('')}
      <div class="btns"><button class="btn line" data-a="x">Abbrechen</button><button class="btn" data-a="ok">Speichern</button></div>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelector('[data-a=ok]').onclick = async () => {
        const nt = [...el.querySelectorAll('[data-i]')].map((i, n) => i.value.trim().slice(0, 24) || TILES_DEFAULT[n]);
        close();
        const c = { v: 1, kid: t.kid, key: t.key, chpsk: t.chpsk, created: t.created, admin: t.admin, name: room.name, tiles: nt, roster: t.roster || {} };
        try { if (lteUp()) await x.client().sendEvent(room.roomId, EV_KEY, c); } catch (e) { toast(x.errText(e)); }
        applyKey(room.roomId, c, 'local', room.name);
        if (ready() && channelOk() && prefs().radioTeam === room.roomId) { const rt = Object.assign({ kind: 'team', sign: false }, teamKey(t)); nt.forEach((v, i) => radioSend(SRM.seal({ type: T.TILES, kid: rt.kid, key: rt.key, me: M.id, content: SRM.cat(Uint8Array.of(i), te.encode(v)), pad: !!prefs().meshPad }))); }
        toast('Schnellnachrichten gespeichert.');
      };
    });
  }
  /* QR join in person (no server needed): admin shows SRMESH1 (team key!), member shows SRMESH2 (own public keys). */
  function qrAdmit(room) {
    const t = M.teams[room.roomId];
    const ros = rosterOf(room).filter(p => p.sign && !p.self).map(p => [p.sign, p.box, (p.name || '').slice(0, 20), p.userId || '']);
    const data = 'SRMESH1:' + JSON.stringify({ r: room.roomId, n: (room.name || 'Team').slice(0, 30), k: t.kid, key: t.key, ch: t.chpsk, c: t.created, t: t.tiles, a: M.id.signPub, ab: M.id.boxPub, an: x.displayName(x.client().getUserId(), room).slice(0, 20), ro: ros });
    sheet(`<h2>Person aufnehmen (1/2)</h2><div class="note t-orange">Dieser Code enthält den Team-Schlüssel. Nur unter 4 Augen zeigen, nie fotografieren lassen.</div><div class="qrbox" style="width:290px;height:290px">${x.qrSvg(data)}</div>
      <div class="note">Die Person tippt in ihrer Gruppe oder unter Einstellungen › Kanäle „Team per QR beitreten“ und scannt. Danach zeigt sie dir ihren Code.</div>
      <button class="btn" data-a="next">Weiter: ihren Code scannen</button><button class="btn line" data-a="x">Abbrechen</button>`, (el, close) => {
      el.querySelector('[data-a=x]').onclick = close;
      el.querySelector('[data-a=next]').onclick = async () => {
        close();
        const r = await x.scanQr('Code der Person scannen (2/2)', 'Den Code auf ihrem Handy in den Rahmen halten.');
        if (!r) return;
        const s = String(r.text || ''); if (!s.startsWith('SRMESH2:')) { toast('Das ist kein SR_Comms-Funk-Code.'); return; }
        let j; try { j = JSON.parse(s.slice(8)); } catch (e) { toast('Code beschädigt.'); return; }
        if (!j.s || !j.b) { toast('Code unvollständig.'); return; }
        const entry = { sign: j.s, box: j.b, name: String(j.n || '').slice(0, 20), userId: String(j.u || '') };
        t.roster = t.roster || {}; t.roster[SRM.nidOf(j.s)] = entry; reindex(); save();
        try { if (lteUp()) await x.client().sendEvent(room.roomId, EV_KEY, { v: 1, kid: t.kid, key: t.key, chpsk: t.chpsk, created: t.created, admin: t.admin, name: room.name, tiles: t.tiles, roster: t.roster }); } catch (e) { }
        if (ready() && channelOk() && prefs().radioTeam === room.roomId) radioSend(SRM.seal({ type: T.ROSTER, kid: B64.dec(t.kid), key: B64.dec(t.key), me: M.id, content: C.roster(entry), pad: !!prefs().meshPad }));
        toast(entry.name + ' ist im Team (Funk).'); x.render();
      };
    });
  }
  async function qrJoin() {
    const r = await x.scanQr('Team per QR beitreten', 'Den Team-Code des Admins in den Rahmen halten.');
    if (!r) return;
    const s = String(r.text || ''); if (!s.startsWith('SRMESH1:')) { toast('Das ist kein Team-Code.'); return; }
    let j; try { j = JSON.parse(s.slice(8)); } catch (e) { toast('Code beschädigt.'); return; }
    if (!j.r || !j.key || !j.k || !j.ch || !j.a) { toast('Code unvollständig.'); return; }
    const roster = {}; for (const [sign, box, name, userId] of (j.ro || [])) if (sign) roster[SRM.nidOf(sign)] = { sign, box, name, userId };
    roster[SRM.nidOf(j.a)] = { sign: j.a, box: j.ab, name: j.an || 'Admin', userId: '' };
    const old = M.teams[j.r];
    M.teams[j.r] = Object.assign({}, old || {}, { kid: j.k, key: j.key, chpsk: j.ch, created: j.c || now(), admin: j.a, name: j.n || 'Team', tiles: Array.isArray(j.t) ? j.t.slice(0, 8) : TILES_DEFAULT.slice(), roster: Object.assign((old && old.roster) || {}, roster) });
    if (old && old.key && old.key !== j.key) M.teams[j.r].prev = { kid: old.kid, key: old.key, until: now() + KEEP_OLD };
    if (!prefs().radioTeam) { prefs().radioTeam = j.r; x.savePrefs(); }
    reindex(); save();
    const me = { u: x.client().getUserId(), n: x.displayName(x.client().getUserId(), null).slice(0, 20), s: M.id.signPub, b: M.id.boxPub };
    sheet(`<h2>Mein Funk-Code</h2><div class="qrbox">${x.qrSvg('SRMESH2:' + JSON.stringify(me))}</div><div class="note" style="text-align:center">Team „${esc(j.n || 'Team')}“ ist gespeichert. Jetzt scannt der Admin diesen Code.</div><button class="btn line" data-a="x">Fertig</button>`, (el, close) => { el.querySelector('[data-a=x]').onclick = close; });
    if (R.state === 'ready' && prefs().radioTeam === j.r) setupRadio(j.r, true);
    x.render();
  }

  /* mesh-only chat (team joined by QR, no Matrix room on this account) */
  function mchatScreen(t) {
    const team = M.teams[t.roomId]; if (!team) return null;
    return `<div class="screen"><div class="bar"><button class="ib flat" id="cBack" aria-label="Zurück">${x.icon('back')}</button><div class="grow"><div class="ttl">${esc(team.name || 'Team')}</div><div class="sub2">Nur Funk · ${Object.keys(team.roster || {}).length + 1} im Team</div></div>
      <button class="ib sosb" id="cSos" aria-label="SOS">SOS</button></div><div id="cBanner"></div><div id="msgs"></div>
      <div class="composer"><button class="ib flat" id="cTiles" aria-label="Schnellnachricht">${x.icon('tiles')}</button><textarea id="draft" rows="1" placeholder="Nachricht über Funk"></textarea><button class="ib send" id="cSend" aria-label="Senden">${x.icon('send')}</button></div></div>`;
  }
  function mchatUpdate(t) {
    const box = document.getElementById('msgs'); if (!box) return;
    document.getElementById('cBanner').innerHTML = chatBanner(t.roomId);
    mountSos(document.getElementById('cBanner'));
    box.innerHTML = `<div class="pill">Nur über Funk · Ende-zu-Ende-verschlüsselt mit dem Team-Schlüssel</div>` + (M.msgs[t.roomId] || []).map(m => msgHtml(m, null)).join('');
    box.scrollTop = box.scrollHeight;
  }
  function mchatMount(t) {
    const $ = (id) => document.getElementById(id);
    $('cBack').onclick = () => SRC.back();
    $('cSos').onclick = () => sos(t.roomId);
    $('cTiles').onclick = () => tilesSheet(t.roomId, 'mesh');
    $('cSend').onclick = async () => { const d = $('draft'), v = d.value.trim(); if (!v) return; d.value = ''; if (!(await sendText(t.roomId, v, 'mesh'))) d.value = v; };
    mchatUpdate(t);
  }

  /* team map: Matrix live locations + positions over the radio + SOS */
  function teamPoints(roomId) {
    const pts = [], cl = x.client(), room = cl && cl.getRoom(roomId), me = cl && cl.getUserId();
    if (room) {
      const latest = new Map();
      for (const ev of room.getLiveTimeline().getEvents()) {
        if (ev.getType() !== 'm.room.message' || ev.getSender() === me || ev.isRedacted()) continue;
        const c = x.latestContent(room, ev); if (!c || c.msgtype !== 'm.location' || !c[x.KEY_LIVE] || c[x.KEY_LIVE] < now()) continue;
        const g = x.parseGeo(c.geo_uri); if (g) latest.set(ev.getSender(), { lat: g.lat, lon: g.lon, acc: g.acc || 0, ts: x.latestTs ? x.latestTs(room, ev) : ev.getTs(), name: x.displayName(ev.getSender(), room), via: 'Server', user: ev.getSender() });
      }
      pts.push(...latest.values());
    }
    for (const [nid, g] of Object.entries((M && M.pos[roomId]) || {})) {
      if (now() - g.ts > DAY) continue;
      const p = byNid.get(nid), name = nameOf(nid, room);
      const dup = pts.findIndex(o => p && p.userId && room && o.name === x.displayName(p.userId, room));
      const pt = { lat: g.lat, lon: g.lon, ts: g.ts, name, via: 'Funk', batt: g.batt, user: p && p.userId ? p.userId : null };
      if (dup >= 0) { if (pts[dup].ts < g.ts) pts[dup] = pt; } else pts.push(pt);
    }
    const s = M && M.sos[roomId]; if (s && s.lat && !s.mine) pts.push({ lat: s.lat, lon: s.lon, ts: s.ts, name: 'SOS', via: s.via === 'mesh' ? 'Funk' : 'Server', sos: true });
    return pts;
  }

  return {
    load, start, save, isReady: ready, channelOk, route, pick, meshOk, lteUp, sendText, sendPos, livePos, sos, sosEnd, mountSos,
    onMatrixEvent, chatItems, msgHtml, chatBanner, tilesSheet, listTop, listRows, lockHint,
    channelsScreen, channelsMount, infoHtml, infoMount, mchatScreen, mchatMount, mchatUpdate, teamPoints, chHtml, stateText,
    KEY_MESH, KEY_SOS, KEY_TILE, EV_ID, EV_KEY, PERM,
    get M() { return M; }, get R() { return R; },
    _test: { loop, ensureIds, syncBack, applyKey, rosterOf, makeTeam, setupRadio, nameOf, heard, seen, reindex, dist, quality, qrJoinData: (j) => j },
  };
}
