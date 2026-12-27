// SR_Comms 0.4.0: checks for www/js/mesh.js (protobuf, SR packets, crypto) in Node.
//   node tools/test-mesh.mjs
// Needs tweetnacl (www/lib/nacl-fast.min.js). With MESH_PROTO=<dir of github.com/meshtastic/protobufs> and protobufjs
// (NODE_PATH or local node_modules) it also decodes our frames with the official .proto files, so field numbers
// are checked against Meshtastic's own definitions.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const www = path.join(here, '..', 'app', 'src', 'main', 'assets', 'www');
// same realm as the test (tweetnacl checks `instanceof Uint8Array`)
const win = globalThis;
win.window = win; win.self = win;
vm.runInThisContext(fs.readFileSync(path.join(www, 'lib', 'nacl-fast.min.js'), 'utf8'));
vm.runInThisContext(fs.readFileSync(path.join(www, 'js', 'mesh.js'), 'utf8'));
const M = win.SRMesh;
let ok = 0, bad = 0;
const check = (name, cond, extra) => { if (cond) { ok++; } else { bad++; console.log('FAIL', name, extra === undefined ? '' : extra); } };

// ---- protobuf round trips (our writer → our reader)
const frame = M.TO.packet({ port: 256, payload: Uint8Array.of(1, 2, 3), id: 0xdeadbeef, hopLimit: 3 });
const r = M.PB.r(frame);
check('ToRadio.packet field 1', r[1] && r[1].length === 1);
const mp = M.meshPacket(r[1][0]);
check('MeshPacket.to broadcast', mp.to === 0xffffffff, mp.to);
check('MeshPacket.id', mp.id === 0xdeadbeef, mp.id);
check('MeshPacket.hop_limit', mp.hopLimit === 3);
check('Data.portnum 256', mp.port === 256, mp.port);
check('Data.payload', mp.payload.length === 3 && mp.payload[2] === 3);
check('want_config', M.PB.r(M.TO.wantConfig(7))[3][0] === 7);

// ---- SR packets
const nacl = win.nacl;
const a = M.newIdentity(), b = M.newIdentity();
const key = nacl.randomBytes(32), kid = M.kidOf(key);
const signKeyFor = (nid) => nid === M.nidOf(a.signPub) ? M.B64.dec(a.signPub) : nid === M.nidOf(b.signPub) ? M.B64.dec(b.signPub) : null;
const te = new TextEncoder(), tdx = new TextDecoder();
const p1 = M.seal({ type: M.T.TEXT, kid, key, me: a, content: te.encode('Sammeln am Kreuzeck') });
check('packet fits', p1.length <= M.MAX_PAYLOAD, p1.length);
const o1 = M.open(p1, key, signKeyFor);
check('open text', o1 && tdx.decode(o1.content) === 'Sammeln am Kreuzeck');
check('sender nid', o1 && o1.nid === M.nidOf(a.signPub));
check('wrong key refused', M.open(p1, nacl.randomBytes(32), signKeyFor) === null);
const tampered = Uint8Array.from(p1); tampered[20] ^= 1;
check('changed packet refused', M.open(tampered, key, signKeyFor) === null);
const hdrTampered = Uint8Array.from(p1); hdrTampered[9] ^= 0x10;
check('changed header refused', M.open(hdrTampered, key, signKeyFor) === null);

const sos = M.seal({ type: M.T.SOS, kid, key, me: a, content: M.C.pos({ lat: 47.26, lon: 11.39, alt: 600, acc: 6, batt: 80 }) });
const os = M.open(sos, key, signKeyFor);
check('SOS signed + verified', os && os.signed && os.sigOk === true);
const g = os && M.C.unpos(os.content);
check('SOS position', g && Math.abs(g.lat - 47.26) < 1e-6 && Math.abs(g.lon - 11.39) < 1e-6 && g.alt === 600 && g.batt === 80, g);
const forged = M.seal({ type: M.T.SOS, kid, key, me: Object.assign({}, b, { signPub: a.signPub }), content: M.C.pos({ lat: 1, lon: 1 }) });
const of = M.open(forged, key, signKeyFor);
check('forged SOS (team member pretending) detected', of && of.sigOk === false);

const padded = M.seal({ type: M.T.TILE, kid, key, me: a, content: Uint8Array.of(3), pad: true });
const plainShort = M.seal({ type: M.T.TILE, kid, key, me: a, content: Uint8Array.of(3) });
check('padding to fixed size', padded.length === 10 + 16 + 64 && plainShort.length < padded.length, padded.length + ' / ' + plainShort.length);
check('padded opens', M.open(padded, key, signKeyFor).content[0] === 3);

const dmA = M.dmKey(a, { box: b.boxPub, sign: b.signPub }), dmB = M.dmKey(b, { box: a.boxPub, sign: a.signPub });
check('dm key agrees', M.eq(dmA.key, dmB.key) && M.eq(dmA.kid, dmB.kid));
const dm = M.seal({ type: M.T.TEXT, kid: dmA.kid, key: dmA.key, me: a, content: te.encode('nur für dich'), sign: true });
const od = M.openDm(dm, dmB.key, signKeyFor);
check('dm signed + verified', od && od.sigOk === true && tdx.decode(od.content) === 'nur für dich');

const long = 'ä'.repeat(300);
const parts = M.C.textParts(long, M.textRoom(false));
check('text split in parts', parts.length === 4 && parts.every(p => p.length <= M.textRoom(false)), parts.map(p => p.length));
check('text parts join', tdx.decode(M.cat(...parts)) === long);
const sealed = parts.map((c, i) => M.seal({ type: M.T.TEXT, kid, key, me: a, content: c, part: i, count: parts.length }));
check('every part fits', sealed.every(s => s.length <= M.MAX_PAYLOAD), sealed.map(s => s.length));
let threw = false; try { M.C.textParts('x'.repeat(1000), M.textRoom(false)); } catch (e) { threw = true; }
check('too long refused', threw);

const ku = { kid: M.B64.enc(kid), key: M.B64.enc(key), chpsk: M.B64.enc(nacl.randomBytes(32)), created: 1798000000000, roomId: '!abc:sr.local' };
const kp = M.seal({ type: M.T.KEYUPD, kid: dmA.kid, key: dmA.key, me: a, content: M.C.keyupd(ku) });
check('key update fits', kp.length <= M.MAX_PAYLOAD, kp.length);
const ko = M.open(kp, dmB.key, signKeyFor), kd = ko && M.C.unkeyupd(ko.content);
check('key update round trip', kd && kd.key === ku.key && kd.chpsk === ku.chpsk && kd.roomId === ku.roomId && kd.created === ku.created && ko.sigOk === true);
const ro = M.seal({ type: M.T.ROSTER, kid, key, me: a, content: M.C.roster({ sign: b.signPub, box: b.boxPub, name: 'Nord 4', userId: '@nord4:sr.local' }) });
check('roster fits', ro.length <= M.MAX_PAYLOAD, ro.length);
const rr = M.C.unroster(M.open(ro, key, signKeyFor).content);
check('roster round trip', rr.name === 'Nord 4' && rr.userId === '@nord4:sr.local' && rr.sign === b.signPub);
const ack = M.C.unack(M.C.ack(M.ACK.SOS, o1.msgId));
check('ack round trip', ack.kind === 3 && ack.msgId === o1.msgId);

// ---- FromRadio parsing of frames built like the radio builds them
const fr = M.PB.w().uint(1, 5).msg(2, M.PB.w().fixed32(1, 0x11223344).fixed32(2, 0xffffffff).msg(4, M.PB.w().uint(1, 256).bytes(2, p1)).fixed32(6, 99).uint(9, 2).uint(15, 3)).done();
const fo = M.fromRadio(fr);
check('FromRadio.packet', fo.packet && fo.packet.from === 0x11223344 && fo.packet.port === 256 && fo.packet.hopStart === 3 && fo.packet.hopLimit === 2);
check('FromRadio payload intact', M.eq(fo.packet.payload, p1));
const chf = M.PB.w().msg(10, M.PB.w().uint(1, 0).msg(2, M.PB.w().bytes(2, Uint8Array.of(9, 9)).str(3, 'SR')).uint(3, 1)).done();
const co = M.fromRadio(chf);
check('FromRadio.channel', co.channel && co.channel.name === 'SR' && co.channel.role === 1 && co.channel.psk.length === 2);

// ---- cross-check against Meshtastic's own .proto files (optional)
const protoDir = process.env.MESH_PROTO;
if (protoDir && fs.existsSync(path.join(protoDir, 'meshtastic', 'mesh.proto'))) {
  let protobuf, require2;
  for (const base of [import.meta.url, path.join(process.env.NODE_PATH || '.', 'x')]) { try { require2 = createRequire(base); protobuf = require2('protobufjs'); break; } catch (e) { } }
  if (!protobuf) console.log('skip: protobufjs not found');
  else {
    const root = new protobuf.Root();
    root.resolvePath = (origin, target) => { const gp = target.match(/google\/protobuf\/.*$/); if (gp) return path.join(path.dirname(protobuf.util ? require2.resolve('protobufjs/package.json') : ''), gp[0]); const nb = /nanopb\.proto$/.test(target) ? path.join(protoDir, 'nanopb.proto') : null; if (nb && fs.existsSync(nb)) return nb; const p1x = path.join(protoDir, target); if (fs.existsSync(p1x)) return p1x; return protobuf.util.path.resolve(origin, target); };
    root.loadSync(['meshtastic/mesh.proto', 'meshtastic/admin.proto'].map(f => path.join(protoDir, f)), { keepCase: true });
    const ToRadio = root.lookupType('meshtastic.ToRadio'), Admin = root.lookupType('meshtastic.AdminMessage'), FromRadio = root.lookupType('meshtastic.FromRadio');
    const t = ToRadio.decode(frame);
    check('pbjs ToRadio.packet.to', t.packet.to === 0xffffffff, t.packet.to);
    check('pbjs decoded.portnum', t.packet.decoded.portnum === 256, t.packet.decoded.portnum);
    check('pbjs hop_limit', t.packet.hop_limit === 3);
    check('pbjs want_config_id', ToRadio.decode(M.TO.wantConfig(42)).want_config_id === 42);
    const lo = Admin.decode(M.ADMIN.lora()).set_config.lora;
    check('pbjs lora region EU_868', lo.region === 3, lo.region);
    check('pbjs lora preset LONG_FAST + use_preset', lo.use_preset === true && (lo.modem_preset || 0) === 0);
    check('pbjs lora hop_limit 3 + tx', lo.hop_limit === 3 && lo.tx_enabled === true);
    const po = Admin.decode(M.ADMIN.position()).set_config.position;
    check('pbjs position broadcast 1/day, GPS not present', po.position_broadcast_secs === 86400 && po.gps_mode === 2, po);
    const chm = Admin.decode(M.ADMIN.channel(Uint8Array.of(1, 2, 3), 'SR')).set_channel;
    check('pbjs channel index/role/name/psk', (chm.index || 0) === 0 && chm.role === 1 && chm.settings.name === 'SR' && chm.settings.psk.length === 3, chm);
    check('pbjs channel position precision 0', (chm.settings.module_settings.position_precision || 0) === 0);
    const ow = Admin.decode(M.ADMIN.owner('SR-7F3A', 'SR')).set_owner;
    check('pbjs owner', ow.long_name === 'SR-7F3A' && ow.short_name === 'SR');
    check('pbjs begin/commit', Admin.decode(M.ADMIN.begin()).begin_edit_settings === true && Admin.decode(M.ADMIN.commit()).commit_edit_settings === true);
    // official encoder → our reader
    const off = FromRadio.encode(FromRadio.create({ id: 3, packet: { from: 0x0a0b0c0d, to: 0xffffffff, id: 77, rx_snr: -7.25, rx_rssi: -101, hop_limit: 1, hop_start: 3, decoded: { portnum: 256, payload: p1 } } })).finish();
    const ox = M.fromRadio(off);
    check('pbjs → ours: packet', ox.packet.from === 0x0a0b0c0d && ox.packet.port === 256 && M.eq(ox.packet.payload, p1));
    check('pbjs → ours: snr/rssi', Math.abs(ox.packet.snr + 7.25) < 1e-6 && ox.packet.rssi === -101, ox.packet.snr + ' ' + ox.packet.rssi);
    const ni = M.fromRadio(FromRadio.encode(FromRadio.create({ node_info: { num: 123, user: { long_name: 'SR-1A2B', short_name: 'SR' }, snr: 5.5, last_heard: 1798000000, hops_away: 1, device_metrics: { battery_level: 76, channel_utilization: 12.5 } } })).finish()).nodeInfo;
    check('pbjs → ours: node_info', ni.num === 123 && ni.longName === 'SR-1A2B' && ni.battery === 76 && Math.abs(ni.chUtil - 12.5) < 1e-6 && ni.hops === 1, ni);
    const md = M.fromRadio(FromRadio.encode(FromRadio.create({ metadata: { firmware_version: '2.6.11.60ec05e' } })).finish());
    check('pbjs → ours: firmware', md.metadata.firmware === '2.6.11.60ec05e');
    const mi = M.fromRadio(FromRadio.encode(FromRadio.create({ my_info: { my_node_num: 0xfa1b2c3d } })).finish());
    check('pbjs → ours: my_node_num', mi.myInfo.node === 0xfa1b2c3d);
    check('pbjs → ours: config_complete', M.fromRadio(FromRadio.encode(FromRadio.create({ config_complete_id: 42 })).finish()).configComplete === 42);
  }
} else console.log('note: MESH_PROTO not set, official .proto cross-check skipped');

console.log(bad ? `test-mesh: ${bad} FAILED, ${ok} ok` : `test-mesh: ALL PASSED (${ok})`);
process.exit(bad ? 1 : 0);
