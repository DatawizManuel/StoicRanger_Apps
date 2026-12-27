/* SR_Comms 0.4.0 — Meshtastic as secondary channel (REMARKS #37), the parts that need no Matrix client:
   - PB: a tiny protobuf writer/reader for the few Meshtastic messages SR_Comms uses (ToRadio, FromRadio, MeshPacket,
     Data, AdminMessage for the radio setup). Field numbers from github.com/meshtastic/protobufs (mesh.proto, admin.proto,
     config.proto, channel.proto, telemetry.proto); tools/test-mesh.mjs checks them against those files with protobufjs.
   - SR packets: SR_Comms encrypts every mesh packet itself (tweetnacl: XSalsa20-Poly1305 secretbox, X25519, Ed25519).
     The radio and Meshtastic's own channel key only carry sealed bytes on the private-app port 256.

   Packet = header (10 bytes, readable) + secretbox(plain) (plain + 16 bytes tag), at most 233 bytes (Data.payload).
     header: [0] version 1 (bits 5-7) | type (bits 0-4)   [1-2] key id   [3-8] message id (random)   [9] part (idx<<4 | count)
     nonce : first 24 bytes of SHA-512(header) — unique because the message id is random
     plain : sender id (4 = first bytes of the sender's signing key) | time (4, unix s) | content | [signature 64] | 0x80 | zeros
   Signed (SOS, SOS end, direct messages, key updates, roster, tiles): Ed25519 over header + plain up to the signature.
   Padding (switchable): plain is filled to 64 / 128 / 207 bytes so all packets look alike. */
'use strict';
(function () {
  const nacl = window.nacl;

  /* ---------------- protobuf (proto3, only what we need) ---------------- */
  const PB = {
    w() {
      const out = [];
      const varint = (n) => { n = Math.floor(n); while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); };
      const key = (f, t) => varint(f * 8 + t);
      const api = {
        uint(f, v) { if (v == null || v === false) return api; key(f, 0); varint(v === true ? 1 : v); return api; },
        fixed32(f, v) { if (v == null) return api; key(f, 5); out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); return api; },
        bytes(f, u8) { if (u8 == null) return api; key(f, 2); varint(u8.length); for (const b of u8) out.push(b); return api; },
        str(f, s) { return s == null ? api : api.bytes(f, new TextEncoder().encode(s)); },
        msg(f, sub) { return sub == null ? api : api.bytes(f, sub.done()); },
        done() { return Uint8Array.from(out); },
      };
      return api;
    },
    /** → {field: [values]} with raw values: varints as numbers, length-delimited as Uint8Array, fixed32 as uint, fixed64 skipped */
    r(u8) {
      const f = {}; let i = 0;
      const varint = () => { let n = 0, m = 1, b, lo = 0, c = 0; do { if (i >= u8.length || c > 9) throw new Error('pb'); b = u8[i++]; n += (b & 127) * m; if (c < 5) lo = (lo | ((b & 127) << (7 * c))) >>> 0; m *= 128; c++; } while (b & 128); return c === 10 ? (lo | 0) : n; };   // 10 bytes = negative int32/int64: keep the low 32 bits, signed
      while (i < u8.length) {
        const k = varint(), no = Math.floor(k / 8), t = k & 7; let v;
        if (t === 0) v = varint();
        else if (t === 2) { const n = varint(); if (i + n > u8.length) throw new Error('pb'); v = u8.subarray(i, i + n); i += n; }
        else if (t === 5) { v = (u8[i] | (u8[i + 1] << 8) | (u8[i + 2] << 16) | (u8[i + 3] << 24)) >>> 0; i += 4; }
        else if (t === 1) { i += 8; continue; }
        else throw new Error('pb wire ' + t);
        (f[no] = f[no] || []).push(v);
      }
      return f;
    },
  };
  const one = (f, n) => (f[n] ? f[n][f[n].length - 1] : undefined);
  const f32 = (u) => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, u, true); return b.getFloat32(0, true); };
  const i32 = (n) => (n > 0x7fffffff ? n - 0x100000000 : n) | 0;   // int32 varints arrive as 2^64-x; keep the low 32 bits
  const td = new TextDecoder();

  const PORT_SR = 256, PORT_ADMIN = 6, BROADCAST = 0xffffffff;

  /** FromRadio → plain object (only the parts SR_Comms reads). */
  function fromRadio(u8) {
    const f = PB.r(u8), o = { id: one(f, 1) };
    if (f[2]) o.packet = meshPacket(one(f, 2));
    if (f[3]) { const m = PB.r(one(f, 3)); o.myInfo = { node: one(m, 1) >>> 0 }; }
    if (f[4]) {
      const n = PB.r(one(f, 4)), ni = { num: one(n, 1) >>> 0, snr: n[4] ? f32(one(n, 4)) : null, lastHeard: one(n, 5) || 0, hops: one(n, 9) };
      if (n[2]) { const u = PB.r(one(n, 2)); ni.longName = u[2] ? td.decode(one(u, 2)) : ''; ni.shortName = u[3] ? td.decode(one(u, 3)) : ''; }
      if (n[6]) { const d = PB.r(one(n, 6)); ni.battery = one(d, 1); ni.chUtil = d[3] ? f32(one(d, 3)) : null; }
      o.nodeInfo = ni;
    }
    if (f[7] != null) o.configComplete = one(f, 7);
    if (f[8] != null) o.rebooted = true;
    if (f[10]) {
      const c = PB.r(one(f, 10)), ch = { index: one(c, 1) || 0, role: one(c, 3) || 0 };
      if (c[2]) { const s = PB.r(one(c, 2)); ch.psk = s[2] ? Uint8Array.from(one(s, 2)) : new Uint8Array(0); ch.name = s[3] ? td.decode(one(s, 3)) : ''; if (s[7]) { const ms = PB.r(one(s, 7)); ch.posPrecision = one(ms, 1) || 0; } else ch.posPrecision = 0; }
      o.channel = ch;
    }
    if (f[13]) { const m = PB.r(one(f, 13)); o.metadata = { firmware: m[1] ? td.decode(one(m, 1)) : '' }; }
    if (f[11]) { const q = PB.r(one(f, 11)); o.queue = { res: one(q, 1) || 0, free: one(q, 2) || 0, maxlen: one(q, 3) || 0, id: one(q, 4) || 0 }; }
    return o;
  }
  function meshPacket(u8) {
    const p = PB.r(u8), o = { from: one(p, 1) >>> 0, to: one(p, 2) >>> 0, channel: one(p, 3) || 0, id: one(p, 6) >>> 0,
      snr: p[8] ? f32(one(p, 8)) : null, rssi: p[12] ? i32(one(p, 12)) : null, hopLimit: one(p, 9) || 0, hopStart: one(p, 15) || 0 };
    if (p[4]) { const d = PB.r(one(p, 4)); o.port = one(d, 1) || 0; o.payload = d[2] ? Uint8Array.from(one(d, 2)) : new Uint8Array(0); }
    if (p[5]) o.encrypted = true;
    return o;
  }
  /** ToRadio frames */
  const TO = {
    wantConfig(id) { return PB.w().uint(3, id).done(); },
    packet({ to = BROADCAST, channel = 0, port, payload, id, hopLimit = 3, wantAck = false, wantResponse = false }) {
      const data = PB.w().uint(1, port).bytes(2, payload).uint(3, wantResponse);
      const mp = PB.w().fixed32(2, to).uint(3, channel || null).msg(4, data).fixed32(6, id).uint(9, hopLimit).uint(10, wantAck);
      return PB.w().msg(1, mp).done();
    },
  };
  /** AdminMessage payloads for the radio setup (sent to the own node on port 6). */
  const ADMIN = {
    begin() { return PB.w().uint(64, true).done(); },
    commit() { return PB.w().uint(65, true).done(); },
    owner(longName, shortName) { return PB.w().msg(32, PB.w().str(2, longName).str(3, shortName)).done(); },
    lora() { /* LoRaConfig: use_preset, LONG_FAST (0), region EU_868 (3), hop_limit 3, tx_enabled */
      return PB.w().msg(34, PB.w().msg(6, PB.w().uint(1, true).uint(7, 3).uint(8, 3).uint(9, true))).done();
    },
    position() { /* PositionConfig: no own broadcasts (once a day at most), smart off, GPS not used (Comms uses the phone's GPS) */
      return PB.w().msg(34, PB.w().msg(2, PB.w().uint(1, 86400).uint(13, 2))).done();
    },
    channel(psk, name) { /* Channel index 0, PRIMARY, own key, position precision 0 = never share a position on it */
      const ms = PB.w().uint(1, 0);
      return PB.w().msg(33, PB.w().uint(1, 0).msg(2, PB.w().bytes(2, psk).str(3, name).msg(7, ms)).uint(3, 1)).done();
    },
  };

  /* ---------------- bytes helpers ---------------- */
  const B64 = {
    enc(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); },
    dec(b) { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; },
  };
  const hex = (u8) => Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
  const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
  const rnd = (n) => nacl.randomBytes(n);
  const u32 = (n) => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const rd32 = (u, i) => ((u[i] << 24) | (u[i + 1] << 16) | (u[i + 2] << 8) | u[i + 3]) >>> 0;
  const eq = (a, b) => a && b && a.length === b.length && a.every((x, i) => x === b[i]);

  /* ---------------- SR packets ---------------- */
  const T = { TEXT: 1, TILE: 2, POS: 3, SOS: 4, ACK: 5, SOSEND: 6, KEYUPD: 7, ROSTER: 8, TILES: 9, PING: 10 };
  const SIGNED = new Set([T.SOS, T.SOSEND, T.KEYUPD, T.ROSTER, T.TILES]);
  const MAX_PAYLOAD = 233, HDR = 10, TAG = 16, SIG = 64;
  const MAX_PLAIN = MAX_PAYLOAD - HDR - TAG;          // 207
  const PAD_SIZES = [64, 128, MAX_PLAIN];
  const ACK = { RECV: 1, READ: 2, SOS: 3, PONG: 4 };

  function newIdentity() {
    const b = nacl.box.keyPair(), s = nacl.sign.keyPair();
    return { boxPub: B64.enc(b.publicKey), boxSec: B64.enc(b.secretKey), signPub: B64.enc(s.publicKey), signSec: B64.enc(s.secretKey) };
  }
  const nidOf = (signPubB64) => hex(B64.dec(signPubB64).subarray(0, 4));
  /** Key id of a team key: 2 bytes from its hash (shown as 4 hex digits). */
  const kidOf = (keyU8) => nacl.hash(cat(new TextEncoder().encode('SR mesh kid'), keyU8)).subarray(0, 2);
  /** Direct-message key between two people: X25519 shared secret; key id from both signing keys (order-free). */
  function dmKey(me, peer) {
    const k = nacl.box.before(B64.dec(peer.box), B64.dec(me.boxSec));
    const a = B64.dec(me.signPub), b = B64.dec(peer.sign);
    const [x, y] = hex(a) < hex(b) ? [a, b] : [b, a];
    return { key: k, kid: nacl.hash(cat(new TextEncoder().encode('SR mesh dm'), x, y)).subarray(0, 2) };
  }

  /**
   * Seal one packet. opts: {type, kid (2 bytes), key (32), me (identity), content (Uint8Array), part, count, pad, ts, msgId}
   * → Uint8Array (≤ 233) or throws 'zu lang'.
   */
  function seal(o) {
    const msgId = o.msgId || rnd(6);
    const head = Uint8Array.of(0x20 | o.type, o.kid[0], o.kid[1], ...msgId, ((o.part || 0) << 4) | (o.count || 1));
    const signed = SIGNED.has(o.type) || o.sign;
    let plain = cat(B64.dec(o.me.signPub).subarray(0, 4), u32(o.ts || Math.floor(Date.now() / 1000)), o.content);
    if (signed) plain = cat(plain, nacl.sign.detached(cat(head, plain), B64.dec(o.me.signSec)));
    let size = plain.length + 1;
    if (o.pad) size = PAD_SIZES.find(s => s >= size) || size;
    if (size > MAX_PLAIN) throw new Error('zu lang');
    const padded = new Uint8Array(size); padded.set(plain); padded[plain.length] = 0x80;
    const nonce = nacl.hash(head).subarray(0, 24);
    return cat(head, nacl.secretbox(padded, nonce, o.key));
  }
  /** Header only (readable): → {ver, type, kid, msgId, part, count} or null */
  function head(u8) {
    if (!u8 || u8.length < HDR + TAG + 9 || (u8[0] >> 5) !== 1) return null;
    return { type: u8[0] & 31, kid: u8.subarray(1, 3), kidHex: hex(u8.subarray(1, 3)), msgId: hex(u8.subarray(3, 9)), part: u8[9] >> 4, count: u8[9] & 15 };
  }
  /**
   * Open a packet with a key. signKeyFor(nidHex) → signing public key (Uint8Array) or null.
   * → {type, msgId, part, count, nid, ts, content, signed, sigOk} or null (wrong key / changed packet).
   */
  function open(u8, key, signKeyFor) {
    const h = head(u8); if (!h) return null;
    const hd = u8.subarray(0, HDR);
    const padded = nacl.secretbox.open(u8.subarray(HDR), nacl.hash(hd).subarray(0, 24), key);
    if (!padded) return null;
    let end = padded.length - 1; while (end >= 0 && padded[end] === 0) end--;
    if (end < 8 || padded[end] !== 0x80) return null;
    let plain = padded.subarray(0, end);
    const nid = hex(plain.subarray(0, 4)), ts = rd32(plain, 4);
    const signed = SIGNED.has(h.type) || h.signedDm;
    let sigOk = null;
    const verify = (body, sig) => { const pk = signKeyFor && signKeyFor(nid); return pk ? nacl.sign.detached.verify(cat(hd, body), sig, pk) : null; };
    if (signed) {
      if (plain.length < 8 + SIG) return null;
      const body = plain.subarray(0, plain.length - SIG); sigOk = verify(body, plain.subarray(plain.length - SIG)); plain = body;
    }
    return Object.assign({}, h, { nid, ts, content: plain.subarray(8), signed, sigOk });
  }
  /** Direct messages are always signed: open them with this (tries the signed layout). */
  function openDm(u8, key, signKeyFor) {
    const h = head(u8); if (!h) return null;
    const hd = u8.subarray(0, HDR);
    const padded = nacl.secretbox.open(u8.subarray(HDR), nacl.hash(hd).subarray(0, 24), key);
    if (!padded) return null;
    let end = padded.length - 1; while (end >= 0 && padded[end] === 0) end--;
    if (end < 8 + SIG || padded[end] !== 0x80) return null;
    const plain = padded.subarray(0, end), body = plain.subarray(0, plain.length - SIG);
    const nid = hex(body.subarray(0, 4)), pk = signKeyFor && signKeyFor(nid);
    const sigOk = pk ? nacl.sign.detached.verify(cat(hd, body), plain.subarray(plain.length - SIG), pk) : null;
    return Object.assign({}, h, { nid, ts: rd32(body, 4), content: body.subarray(8), signed: true, sigOk });
  }

  /* ---- content codecs ---- */
  const te = new TextEncoder();
  const C = {
    /** Text: split into ≤ 4 parts that each fit one packet. */
    textParts(text, room) {
      const b = te.encode(text), per = room;
      if (b.length > per * 4) throw new Error('Zu lang für Mesh (höchstens ca. ' + (per * 4) + ' Zeichen).');
      const parts = []; let i = 0;
      while (i < b.length || !parts.length) { let j = Math.min(b.length, i + per); while (j < b.length && j > i && (b[j] & 0xc0) === 0x80) j--; parts.push(b.subarray(i, j)); i = j; }
      return parts;
    },
    pos(g) {
      const b = new DataView(new ArrayBuffer(13));
      b.setInt32(0, Math.round(g.lat * 1e7)); b.setInt32(4, Math.round(g.lon * 1e7)); b.setInt16(8, Math.max(-32768, Math.min(32767, Math.round(g.alt || 0))));
      b.setUint16(10, Math.min(65535, Math.round(g.acc || 0))); b.setUint8(12, g.batt == null ? 255 : Math.max(0, Math.min(100, g.batt)));
      return new Uint8Array(b.buffer);
    },
    unpos(u8) {
      if (u8.length < 13) return null; const b = new DataView(u8.buffer, u8.byteOffset, 13);
      return { lat: b.getInt32(0) / 1e7, lon: b.getInt32(4) / 1e7, alt: b.getInt16(8), acc: b.getUint16(10), batt: b.getUint8(12) === 255 ? null : b.getUint8(12) };
    },
    ack(kind, msgIdHex) { return cat(Uint8Array.of(kind), Uint8Array.from(msgIdHex.match(/../g).map(x => parseInt(x, 16)))); },
    unack(u8) { return u8.length >= 7 ? { kind: u8[0], msgId: hex(u8.subarray(1, 7)) } : null; },
    keyupd(t) { return cat(B64.dec(t.kid), B64.dec(t.key), B64.dec(t.chpsk), u32(Math.floor(t.created / 1000)), te.encode(t.roomId)); },
    unkeyupd(u8) { if (u8.length < 70) return null; return { kid: B64.enc(u8.subarray(0, 2)), key: B64.enc(u8.subarray(2, 34)), chpsk: B64.enc(u8.subarray(34, 66)), created: rd32(u8, 66) * 1000, roomId: td.decode(u8.subarray(70)) }; },
    roster(p) { const n = te.encode(p.name || '').subarray(0, 20); return cat(B64.dec(p.sign), B64.dec(p.box), Uint8Array.of(n.length), n, te.encode(p.userId || '')); },
    unroster(u8) { if (u8.length < 65) return null; const n = u8[64]; return { sign: B64.enc(u8.subarray(0, 32)), box: B64.enc(u8.subarray(32, 64)), name: td.decode(u8.subarray(65, 65 + n)), userId: td.decode(u8.subarray(65 + n)) }; },
  };

  /** Plain-text room left in one packet for text content (team: not signed; direct: signed). */
  const textRoom = (signed) => MAX_PLAIN - 1 - 8 - (signed ? SIG : 0);

  window.SRMesh = { PB, fromRadio, meshPacket, TO, ADMIN, B64, hex, cat, rnd, eq, T, ACK, SIGNED, MAX_PAYLOAD, MAX_PLAIN, PORT_SR, PORT_ADMIN, BROADCAST,
    newIdentity, nidOf, kidOf, dmKey, seal, head, open, openDm, C, textRoom };
})();
