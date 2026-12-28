/* SR_Hunting 0.1.3 — Jagdprüfung Vorarlberg. One page app: 8 tiles (Lernfortschritt, Prüfungsvorbereitung, Gesetze,
   Wildtiere, Pflanzen, Jägersprache, Jagdzeiten, Kurs) and the settings. Everything stays on the phone (FKStore: an
   encrypted file on Android, localStorage in the iPhone web app). Phone Back: FK.back (Stoic Ranger standard). */
'use strict';
(function () {
  const H = window.HU, N = window.FKNative && window.FKNative.loadDb ? window.FKNative : null, S = window.FKStore;
  const LAWS = window.HU_LAWS || [], PH = window.HU_PHOTOS || {};
  const ORIGIN = 'https://appassets.androidplatform.net';
  const VERSION = '0.1.3';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FK = window.FK = window.FK || {};

  // ------------------------------------------------------------------ dates
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => iso(window.__huNow ? window.__huNow() : new Date());
  const pd = s => { const p = String(s).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  const dd = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
  const addD = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
  const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const de = s => { if (!s) return ''; const d = pd(s); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear(); };
  const deShort = s => { const d = pd(s); return WD[d.getDay()] + ' ' + pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.'; };
  const fmt1 = n => (Math.round(n * 10) / 10).toFixed(1).replace('.', ',');
  const md = s => { const p = s.split('.'); return Number(p[1]) * 100 + Number(p[0]); };
  const isOpen = (from, to, dS) => { const d = pd(dS), x = (d.getMonth() + 1) * 100 + d.getDate(), f = md(from), t = md(to); return f <= t ? (x >= f && x <= t) : (x >= f || x <= t); };
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ------------------------------------------------------------------ data (add-only migrations)
  const TILE_IDS = H.TILES.map(t => t[0]);
  function defaults() {
    return { v: 1, set: { bez: 'B', start: today(), goal: '2027-04-25', theme: 'system', tiles: TILE_IDS.slice(), hidden: [], pages: H.CH.map(c => c[1]), off: [] },
      r1: H.CH.map(() => 0), r2: H.CH.map(() => null), log: [], time: [], timer: 0, srs: {}, own: [], checks: [false, false, false, false],
      shots: [], sims: [], favs: [], units: [], pphotos: {}, quiz: { ok: 0, n: 0 } };
  }
  function fill(d) {
    const def = defaults();
    for (const k in def) if (d[k] === undefined) d[k] = def[k];
    for (const k in def.set) if (d.set[k] === undefined) d.set[k] = def.set[k];
    TILE_IDS.forEach(t => { if (d.set.tiles.indexOf(t) < 0) d.set.tiles.push(t); });
    while (d.r1.length < H.CH.length) d.r1.push(0);
    while (d.r2.length < H.CH.length) d.r2.push(null);
    while (d.set.pages.length < H.CH.length) d.set.pages.push(H.CH[d.set.pages.length][1]);
    return d;
  }
  let D = fill(S.get('hu', null) || defaults());
  if (!S.get('hu', null)) S.set('hu', D);
  const save = () => S.set('hu', D);
  const pages = i => Number(D.set.pages[i]) || H.CH[i][1];
  const totalPages = () => H.CH.reduce((s, c, i) => s + pages(i), 0);

  // ------------------------------------------------------------------ theme
  let sysDark = N && N.isNight ? N.isNight() : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  const dark = () => D.set.theme === 'dark' || (D.set.theme === 'system' && sysDark);
  function applyTheme() { document.documentElement.dataset.theme = dark() ? 'dark' : 'light'; }
  FK.setSysDark = v => { sysDark = !!v; applyTheme(); render(); };
  if (!N && window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => FK.setSysDark(e.matches));
  const tc = c => dark() ? (H.DK[c] || c) : c;

  // ------------------------------------------------------------------ navigation and UI state
  const V = { nav: [{ s: 'home' }], scroll: {}, q: '', wq: '', pq: '', wf: 'alle', sq: '', zAll: false, entryCh: 0, entryMode: 'seite', entryVal: '', toast: '' };
  const cur = () => V.nav[V.nav.length - 1];
  function go(v) {
    V.scroll[V.nav.length] = $('scr').scrollTop;
    V.nav.push(v);
    if (!N) try { history.pushState({ d: V.nav.length }, ''); } catch (e) { }
    render(true);
  }
  function up(fromHistory) {
    if (V.nav.length <= 1) return false;
    V.nav.pop();
    if (!N && !fromHistory) { V.skipPop = true; try { history.back(); } catch (e) { V.skipPop = false; } }
    render(false, V.scroll[V.nav.length]);
    return true;
  }
  function home() { while (V.nav.length > 1) up(); }
  if (!N) window.addEventListener('popstate', () => { if (V.skipPop) { V.skipPop = false; return; } if (closeOverlay()) { try { history.pushState({}, ''); } catch (e) { } return; } up(true); });

  // ------------------------------------------------------------------ toast, dialog, overlays
  let toastT = 0;
  FK.toast = t => { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 2600); };
  function overlay(html, cls) {
    const o = document.createElement('div');
    o.className = 'fkover'; o.innerHTML = '<div class="dlg ' + (cls || '') + '">' + html + '</div>';
    o.fkClose = () => { o.remove(); if (o.onclose) o.onclose(); };
    o.addEventListener('click', e => { if (e.target === o) o.fkClose(); });
    document.body.appendChild(o);
    return o;
  }
  function closeOverlay() { const all = document.querySelectorAll('.fkover'); if (!all.length) return false; all[all.length - 1].fkClose(); return true; }
  window.__dialog = (html, btns) => new Promise(res => {
    const o = overlay(html + '<div class="btns">' + btns.map((b, i) => '<button type="button" class="btn ' + (b.ghost ? 'ghost' : '') + (b.bad ? ' bad' : '') + '" data-dlg="' + i + '">' + esc(b.t) + '</button>').join('') + '</div>');
    o.onclose = () => res(null);
    o.querySelectorAll('[data-dlg]').forEach(b => b.onclick = () => { o.onclose = null; o.remove(); res(btns[+b.dataset.dlg].v); });
  });
  const confirmDlg = (t, ok, bad) => window.__dialog('<p>' + t + '</p>', [{ t: ok, v: 1, bad }, { t: 'Abbrechen', v: 0, ghost: true }]);

  // ------------------------------------------------------------------ Back (Stoic Ranger standard)
  let lastBack = 0;
  FK.back = () => {
    if (FK.isLocked && FK.isLocked()) return true;
    if (closeOverlay()) return true;
    if (V.nav.length > 1) { up(); return true; }
    const now = Date.now();
    if (now - lastBack < 2500) return false;
    lastBack = now; FK.toast('Zum Schließen nochmal Zurück drücken');
    return true;
  };
  FK.pause = () => { S.flush(); };
  FK.resume = () => { render(); };

  // ------------------------------------------------------------------ native callbacks and photos
  const cbs = {}; let cbn = 0;
  const prevCb = window.FKNativeCallback;
  window.FKNativeCallback = (id, r) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(r); return; } if (prevCb) prevCb(id, r); };
  const call = fn => new Promise(res => { const id = 'hu-' + (++cbn); cbs[id] = res; fn(id); });
  const photoSrc = id => !id ? '' : N ? ORIGIN + '/photos/' + id + '?v=' + (D.pphotos['_v' + id] || 0) : (localStorage.getItem('hu-ph-' + id) || '');
  function shrink(src, max) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.82)); };
      im.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
      im.src = src;
    });
  }
  async function storePhoto(id, dataUrl) {
    if (N) { if (!N.photoSave(id, dataUrl.split(',')[1])) throw new Error('Das Foto konnte nicht gespeichert werden.'); D.pphotos['_v' + id] = Date.now(); return; }
    try { localStorage.setItem('hu-ph-' + id, dataUrl); } catch (e) { throw new Error('Der Speicher im Browser ist voll. Lösche ein paar Fotos.'); }
  }
  function dropPhoto(id) { if (!id) return; if (N) N.photoDelete(id); else localStorage.removeItem('hu-ph-' + id); delete D.pphotos['_v' + id]; }
  /** Take or pick a photo for slot; resolves with the new photo id or null. */
  async function getPhoto(how) {
    const id = uid('p');
    try {
      if (N && how === 'cam') {
        const r = await call(cb => N.takePhoto(id, cb));
        if (!r.ok) { if (r.msg !== 'cancelled') FK.toast(r.msg); return null; }
        await storePhoto(id, await shrink(ORIGIN + '/capture/' + id + '?t=' + Date.now(), 1600));
        return id;
      }
      if (N) {
        const r = await call(cb => N.pickFile('image', cb));
        if (!r.ok) { if (r.msg !== 'cancelled') FK.toast(r.msg); return null; }
        const f = JSON.parse(r.msg);
        await storePhoto(id, await shrink('data:image/*;base64,' + f.b64, 1600));
        return id;
      }
      const file = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (how === 'cam') i.capture = 'environment'; i.onchange = () => res(i.files[0] || null); i.click(); });
      if (!file) return null;
      const url = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
      await storePhoto(id, await shrink(url, 1280));
      return id;
    } catch (e) { FK.toast(e.message); return null; }
  }
  /** Photo slot menu: returns {id} after a change (id null = removed), or undefined when nothing changed. */
  async function photoMenu(curId) {
    const btns = [{ t: 'Kamera', v: 'cam' }, { t: 'Aus der Galerie', v: 'gal' }];
    if (curId) btns.push({ t: 'Ansehen', v: 'view', ghost: true }, { t: 'Entfernen', v: 'del', ghost: true });
    btns.push({ t: 'Abbrechen', v: null, ghost: true });
    const v = await window.__dialog('<h3>Foto</h3>', btns);
    if (!v) return undefined;
    if (v === 'view') { overlay('<img class="full" src="' + esc(photoSrc(curId)) + '" alt="">'); return undefined; }
    if (v === 'del') { if (await confirmDlg('Foto entfernen?', 'Entfernen', true)) { dropPhoto(curId); return { id: null }; } return undefined; }
    const id = await getPhoto(v);
    if (!id) return undefined;
    if (curId) dropPhoto(curId);
    return { id };
  }

  // ------------------------------------------------------------------ files: save and open
  function b64OfBytes(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  async function saveBytes(name, mime, u8) {
    if (N) { const r = await call(cb => N.saveFile(name, mime, b64OfBytes(u8), cb)); if (r.ok) FK.toast('Gespeichert: ' + r.msg); else if (r.msg !== 'cancelled') FK.toast(r.msg); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([u8], { type: mime })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function openFileBytes() {
    if (N) { const r = await call(cb => N.pickFile('file', cb)); if (!r.ok) { if (r.msg !== 'cancelled') FK.toast(r.msg); return null; } const f = JSON.parse(r.msg); const bin = atob(f.b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return { name: f.name, u8 }; }
    const file = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.xlsx'; i.onchange = () => res(i.files[0] || null); i.click(); });
    if (!file) return null;
    return { name: file.name, u8: new Uint8Array(await file.arrayBuffer()) };
  }

  // ------------------------------------------------------------------ learning progress maths
  function sollInfo() {
    const tp = totalPages(), ist = D.r1.reduce((s, v, i) => s + Math.min(pages(i), v || 0), 0);
    const start = D.set.start, goal = D.set.goal, t = today();
    // #24: days entered as "ohne Lernzeit" do not count; the pages are spread over the other days
    const off = offSet(), learn = (a, b) => { let n = 0; for (let d = a; d <= b; d = addD(d, 1)) if (!off.has(d)) n++; return n; };
    const spanDays = learn(start, goal), span = Math.max(1, spanDays), el = t < start ? 0 : learn(start, t < goal ? t : goal);
    const perDay = tp / span, sollHeute = Math.round(perDay * el), diff = ist - sollHeute;
    const remDays = Math.max(1, t > goal ? 1 : learn(t, goal)), need = Math.max(0, (tp - ist) / remDays);
    const offN = spanDays === 0 ? 0 : dd(start, goal) + 1 - spanDays;
    return { tp, ist, perDay, sollHeute, diff, need, remDays, offN, offToday: off.has(t), done: ist >= tp, over: t > goal, started: t >= start };
  }
  function offSet() {
    const s = new Set();
    (D.set.off || []).forEach(o => { const b = o.to && o.to >= o.from ? o.to : o.from; for (let d = o.from; d <= b && s.size < 4000; d = addD(d, 1)) s.add(d); });
    return s;
  }
  const minutesOn = day => D.time.filter(x => x.d === day).reduce((s, x) => s + x.m, 0);
  function streak() {
    const act = new Set(D.time.filter(x => x.m > 0).map(x => x.d).concat(D.log.map(x => x.d)));
    let d = today(), n = 0;
    if (!act.has(d)) d = addD(d, -1);
    while (act.has(d)) { n++; d = addD(d, -1); }
    return n;
  }

  // ------------------------------------------------------------------ cards (Leitner boxes)
  const IVL = [0, 1, 3, 7, 16, 35];
  const allCards = () => H.CARDS.concat(D.own);
  const cardBy = id => allCards().find(c => c.id === id);
  const due = c => { const s = D.srs[c.id]; return !s || s.due <= today(); };
  const known = c => { const s = D.srs[c.id]; return !!s && s.box >= 2; };
  function rateCard(c, v) {
    const s = D.srs[c.id] || { box: 0, due: today() };
    if (v === 0) s.box = 0; else if (v === 2) s.box = Math.min(IVL.length - 1, s.box + 1);
    s.due = addD(today(), v === 0 ? 0 : v === 1 ? 1 : IVL[s.box]); s.last = today();
    D.srs[c.id] = s; save();
  }
  const areaOf = id => H.AREAS.find(a => a.id === id) || H.AREAS[0];
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ------------------------------------------------------------------ helpers for html
  const icon = (d, col, sz) => '<svg width="' + (sz || 28) + '" height="' + (sz || 28) + '" viewBox="0 0 24 24" fill="none" stroke="' + col + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"></path></svg>';
  const chev = '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const A = (a, v) => ' data-a="' + a + '"' + (v !== undefined ? ' data-v="' + esc(v) + '"' : '');
  const pressed = on => ' aria-pressed="' + (on ? 'true' : 'false') + '"';
  const bar = (p, cls) => '<div class="bar2 ' + (cls || '') + '"><i style="width:' + Math.max(0, Math.min(100, p)) + '%"></i></div>';
  const h2 = (t, small) => '<div class="h2"><span>' + t + '</span>' + (small ? '<small>' + small + '</small>' : '') + '</div>';
  const photoOf = (dir, key) => PH[dir + '/' + key];
  const credit = p => p ? '<p class="credit">Foto: ' + esc(p.a) + ' · ' + esc(p.l) + ' · Wikimedia Commons</p>' : '';

  // ================================================================== screens
  const TITLES = { home: ['SR_Hunting', 'Jagdprüfung Vorarlberg 2027'], lese: ['Lernfortschritt', 'Ordner „Wildes Vorarlberg“'], pv: ['Prüfungsvorbereitung', 'Mündlich, 5 Sachgebiete'], cards: ['Karten', ''], cardEdit: ['Eigene Karte', ''],
    ges: ['Gesetze', 'Stand RIS 28.12.2026'], law: ['', ''], par: ['', ''], wild: ['Wildtiere', 'Steckbriefe'], sp: ['', ''], pflanzen: ['Pflanzen', 'Bäume, Sträucher, Äsung'], pl: ['', ''], sprache: ['Jägersprache', 'Wörterbuch und Quiz'],
    zeiten: ['Jagd- und Schonzeiten', 'Jagdverordnung § 27'], kurs: ['Kurs', 'Jungjägerkurs'], unit: ['Kurseinheit', ''], settings: ['Einstellungen', ''], about: ['Über SR_Hunting', 'Version ' + VERSION] };

  function screenHome() {
    const b = H.BEZ.find(x => x.id === D.set.bez) || H.BEZ[0];
    const left = Math.max(0, dd(today(), b.d)), dl = dd(today(), H.DEADLINE.d);
    const si = sollInfo(), dueN = allCards().filter(due).length, kn = allCards().filter(known).length;
    const t = today(), openN = H.SEASONS.filter(z => isOpen(z[2], z[3], t)).length;
    const next = D.units.filter(u => u.d >= t).sort((a, b) => (a.d + a.time).localeCompare(b.d + b.time))[0];
    const st = {
      lese: si.ist + ' von ' + si.tp + ' Seiten · ' + (si.diff >= 0 ? si.diff + ' vor' : (-si.diff) + ' hinter') + ' dem Soll',
      pv: dueN + ' Karten fällig · ' + Math.round(kn * 100 / allCards().length) + ' % gewusst',
      ges: '5 Gesetze, ' + LAWS.reduce((s, l) => s + l.pars.length, 0) + ' Paragraphen' + (D.favs.length ? ' · ' + D.favs.length + ' gemerkt' : ''),
      wild: H.WILD.reduce((s, g) => s + g.items.length, 0) + ' Arten · Steckbriefe',
      pflanzen: H.PFL.reduce((s, g) => s + g.items.length, 0) + ' Arten · eigene Fotos',
      sprache: H.TERMS.length + ' Begriffe · Quiz',
      zeiten: openN + ' Klassen heute offen',
      kurs: next ? 'Nächste Einheit ' + deShort(next.d) + ' · ' + next.t : (D.units.length ? D.units.length + ' Einheiten' : 'Einheiten eintragen')
    };
    let h = '<div class="count"><div class="big">' + left + '<div style="font:400 12px var(--f-body);color:#c9cdbf">Tage</div></div><div style="flex:1;font-size:14px"><div class="h">Jagdprüfung ' + esc(b.name) + '</div>' + esc(b.dates)
      + '<div class="dl">' + (dl > 0 ? 'Anmeldeschluss in ' + dl + ' Tagen (9. April 2027)' : dl === 0 ? 'Heute Anmeldeschluss!' : H.DEADLINE.t) + '</div></div></div>';
    if (S.notice) h += '<p class="banner">' + esc(S.notice) + '</p>';
    h += '<div class="tiles">';
    D.set.tiles.filter(id => D.set.hidden.indexOf(id) < 0).forEach((id, i) => {
      const T = H.TILES.find(x => x[0] === id); if (!T) return;
      h += '<button type="button" class="tile" style="--tc:' + tc(T[2]) + '"' + A('go', id) + '><span class="top">' + icon(H.ICONS[id], tc(T[2])) + '<span class="mono tiny mu">' + (i + 1) + '</span></span><span class="nm">' + T[1] + '</span><span class="st">' + esc(st[id]) + '</span></button>';
    });
    h += '</div><p class="tiny mu" style="margin-top:12px">Kacheln lassen sich in den Einstellungen umsortieren oder ausblenden.</p>';
    return h;
  }

  // ---------------------------------------------------------------- 1 Lernfortschritt
  function screenLese() {
    const si = sollInfo();
    let head, sub, bg;
    if (si.done) { head = 'Alles einmal gelesen'; sub = 'Alle ' + si.tp + ' Seiten im ersten Durchgang.'; bg = '#2f5d2c'; }
    else if (!si.started) { head = 'Lernplan startet am ' + de(D.set.start); sub = fmt1(si.perDay) + ' Seiten pro Lerntag bis ' + de(D.set.goal); bg = '#3E5B3C'; }
    else {
      head = si.diff >= 0 ? si.diff + ' Seiten vor dem Soll' : (-si.diff) + ' Seiten hinter dem Soll';
      sub = (si.diff >= 0 ? 'Vorsprung etwa ' : 'Rückstand etwa ') + fmt1(Math.abs(si.diff) / si.perDay) + ' Lerntage · ' + (si.over ? 'Zieldatum vorbei' : 'ab jetzt ' + fmt1(si.need) + ' Seiten pro Lerntag bis ' + de(D.set.goal)) + (si.offToday ? ' · heute ohne Lernzeit eingetragen' : '');
      bg = si.diff >= 0 ? '#2f5d2c' : '#8a2a1f';
    }
    let h = '<div class="soll" style="background:' + bg + '"><div class="h">' + head + '</div><div style="font-size:14px;margin-top:4px">' + sub + '</div></div>';
    h += '<div class="stats"><div><b>' + si.ist + '</b><span>gelesen</span></div><div><b>' + Math.min(si.tp, si.sollHeute) + '</b><span>Soll heute</span></div><div><b>' + Math.round(si.ist * 100 / si.tp) + '%</b><span>von ' + si.tp + ' S.</span></div></div>';
    // entry
    const i = V.entryCh, pass2 = D.r2[i] !== null && D.r2[i] !== undefined;
    h += h2('Heute eintragen', pass2 ? '2. Durchgang' : '');
    h += '<div class="field"><label for="enCh">Kapitel</label><select id="enCh" class="inp" data-c="entryCh">' + H.CH.map((c, k) => '<option value="' + k + '"' + (k === i ? ' selected' : '') + '>' + (k + 1) + '. ' + esc(c[0]) + ' (' + pages(k) + ' S.)</option>').join('') + '</select></div>';
    h += '<div class="chips"><button type="button" class="chip"' + pressed(V.entryMode === 'seite') + A('entryMode', 'seite') + '>Ich bin auf Seite</button><button type="button" class="chip"' + pressed(V.entryMode === 'plus') + A('entryMode', 'plus') + '>Seiten gelesen</button></div>';
    const stand = pass2 ? D.r2[i] : D.r1[i];
    h += '<div class="field"><label for="enVal">' + (V.entryMode === 'seite' ? 'Aktuelle Seite im Kapitel (jetzt ' + stand + ' von ' + pages(i) + ')' : 'Heute gelesene Seiten') + '</label><input id="enVal" class="inp mono" type="number" inputmode="numeric" min="0" max="' + pages(i) + '" value="' + esc(V.entryVal) + '" data-i="entryVal"></div>';
    h += '<div class="btns"><button type="button" class="btn"' + A('saveEntry') + '>Speichern</button>' + (D.log.length ? '<button type="button" class="btn ghost"' + A('undoEntry') + '>Rückgängig</button>' : '') + '</div>';
    // chapters
    h += h2('Kapitel', si.ist + ' / ' + si.tp + ' Seiten');
    H.CH.forEach((c, k) => {
      const p = pages(k), r1 = Math.min(p, D.r1[k] || 0), has2 = D.r2[k] !== null && D.r2[k] !== undefined;
      h += '<div class="card" style="margin:6px 0;padding:10px 12px"><div style="display:flex;justify-content:space-between;gap:8px"><span><b>' + (k + 1) + '.</b> ' + esc(c[0]) + '</span><span class="mono small">' + r1 + '/' + p + '</span></div>' + bar(r1 * 100 / p);
      if (has2) h += '<div style="display:flex;justify-content:space-between;margin-top:6px" class="small"><span class="mu">2. Durchgang</span><span class="mono">' + D.r2[k] + '/' + p + '</span></div>' + bar(D.r2[k] * 100 / p, 'p2');
      else if (r1 >= p) h += '<button type="button" class="btn mid sm" style="margin-top:8px"' + A('start2', k) + '>2. Durchgang starten</button>';
      h += '</div>';
    });
    // #24 days without study time
    const offs = (D.set.off || []).slice().sort((a, b) => a.from < b.from ? -1 : 1);
    h += h2('Tage ohne Lernzeit', si.offN ? si.offN + ' Tage nicht gerechnet' : 'Termine im Voraus');
    h += '<p class="small mu">Tage, an denen du sicher nicht lernen kannst. Sie zählen nicht zum Soll, die Seiten verteilen sich auf die übrigen Tage bis zum Zieldatum.</p>';
    offs.forEach(o => { const k = D.set.off.indexOf(o), n = o.to && o.to > o.from ? dd(o.from, o.to) + 1 : 1; h += '<div class="row" style="cursor:default;gap:8px"><span class="grow"><b class="mono">' + de(o.from) + (n > 1 ? ' – ' + de(o.to) : '') + '</b><span class="sub">' + (n > 1 ? n + ' Tage' : '1 Tag') + (o.note ? ' · ' + esc(o.note) : '') + '</span></span><button type="button" class="btn ghost sm"' + A('offDel', k) + ' aria-label="Eintrag löschen">Löschen</button></div>'; });
    h += '<div class="grid2"><div class="field"><label for="ofF">Von</label><input id="ofF" class="inp" type="date" value="' + esc(V.offFrom || '') + '" data-i="offFrom"></div><div class="field"><label for="ofT">Bis (leer = nur ein Tag)</label><input id="ofT" class="inp" type="date" value="' + esc(V.offTo || '') + '" data-i="offTo"></div></div>';
    h += '<div class="field"><label for="ofN">Grund (optional)</label><input id="ofN" class="inp" value="' + esc(V.offNote || '') + '" data-i="offNote" placeholder="zum Beispiel Urlaub, Dienstreise"></div>';
    h += '<div class="btns"><button type="button" class="btn"' + A('offAdd') + '>Eintragen</button></div>';
    // stats
    const t = today(), mins = minutesOn(t), wk = [];
    for (let k = 6; k >= 0; k--) { const d = addD(t, -k); wk.push([d, minutesOn(d)]); }
    const mx = Math.max(30, ...wk.map(w => w[1]));
    h += h2('Lernstatistik', 'Serie ' + streak() + ' Tage');
    h += '<div class="stats"><div><b>' + mins + '</b><span>Minuten heute</span></div><div><b>' + wk.reduce((s, w) => s + w[1], 0) + '</b><span>Minuten 7 Tage</span></div><div><b>' + streak() + '</b><span>Tage in Serie</span></div></div>';
    h += '<div class="week">' + wk.map((w, k) => '<div><span class="mono">' + (w[1] || '–') + '</span><i class="' + (k === 6 ? 'today' : '') + '" style="height:' + Math.max(2, Math.round(w[1] * 60 / mx)) + 'px"></i><span>' + WD[pd(w[0]).getDay()] + '</span></div>').join('') + '</div>';
    if (D.timer) {
      const m = Math.max(0, Math.round((Date.now() - D.timer) / 60000));
      h += '<div class="btns"><button type="button" class="btn bad"' + A('timerStop') + '>Lernzeit beenden (' + m + ' Min.)</button></div>';
    } else h += '<div class="btns"><button type="button" class="btn"' + A('timerStart') + '>Lernzeit starten</button><button type="button" class="btn ghost"' + A('addMinutes') + '>Minuten nachtragen</button></div>';
    if (D.log.length) {
      h += h2('Zuletzt eingetragen');
      D.log.slice(-6).reverse().forEach(e => { h += '<p class="small"><span class="mono">' + de(e.d) + '</span> · ' + esc(H.CH[e.ch][0]) + (e.p === 2 ? ' (2.)' : '') + ': ' + e.from + ' → ' + e.to + ' Seiten</p>'; });
    }
    return h;
  }

  // ---------------------------------------------------------------- 2 Prüfungsvorbereitung
  function screenPv() {
    const tab = cur().tab || 'home';
    let h = '<div class="tabs">' + [['home', 'Übersicht'], ['karten', 'Karten'], ['pruefung', 'Prüfung'], ['schiessen', 'Schießen']].map(t => '<button type="button"' + pressed(tab === t[0]) + A('pvTab', t[0]) + '>' + t[1] + '</button>').join('') + '</div>';
    const cards = allCards(), dueAll = cards.filter(due);
    if (tab === 'home') {
      const kn = cards.filter(known).length;
      h += '<div class="soll" style="background:#3E5B3C"><div class="h">' + Math.round(kn * 100 / cards.length) + ' % sicher gewusst</div><div style="font-size:14px;margin-top:4px">' + kn + ' von ' + cards.length + ' Karten · ' + dueAll.length + ' heute fällig</div></div>';
      if (dueAll.length) h += '<div class="btns"><button type="button" class="btn"' + A('learn', 'due') + '>Fällige Karten lernen (' + dueAll.length + ')</button></div>';
      h += h2('Sachgebiete', '§ 12 Jagdverordnung');
      H.AREAS.forEach(a => {
        const cs = cards.filter(c => c.a === a.id), k = cs.filter(known).length;
        h += '<button type="button" class="row"' + A('learn', a.id) + '><span class="grow"><b>' + a.id + ') ' + esc(a.short) + '</b><span class="sub">' + esc(a.name) + '</span>' + bar(cs.length ? k * 100 / cs.length : 0) + '</span><span class="mono small">' + k + '/' + cs.length + '</span>' + chev + '</button>';
      });
      const dn = D.checks.filter(Boolean).length;
      h += h2('Anmeldung', dn + ' von 4 erledigt');
      H.CHECKS.forEach((c, i) => { h += '<button type="button" class="check' + (D.checks[i] ? ' on' : '') + '"' + A('check', i) + '><span class="box">' + (D.checks[i] ? '✓' : '') + '</span><span><b>' + esc(c[0]) + '</b><br><span class="small mu">' + esc(c[1]) + '</span></span></button>'; });
      h += '<p class="small mu">Es gibt keinen offiziellen Fragenkatalog. Die Karten sind ein Grundstock aus den Gesetzen und dem Prüfungsstoff; eigene Karten aus Kurs und Ordner kannst du jederzeit dazu schreiben.</p>';
    }
    if (tab === 'karten') {
      if (dueAll.length) h += '<div class="btns"><button type="button" class="btn"' + A('learn', 'due') + '>Alle fälligen lernen (' + dueAll.length + ')</button></div>';
      H.AREAS.forEach(a => {
        const cs = cards.filter(c => c.a === a.id);
        h += '<button type="button" class="row"' + A('learn', a.id) + '><span class="grow"><b>' + a.id + ') ' + esc(a.short) + '</b><span class="sub">' + cs.filter(due).length + ' fällig · ' + cs.length + ' Karten' + (cs.filter(c => c.own).length ? ' · ' + cs.filter(c => c.own).length + ' eigene' : '') + '</span></span>' + chev + '</button>';
      });
      h += h2('Eigene Karten', D.own.length + '');
      h += '<div class="btns"><button type="button" class="btn ghost"' + A('cardNew') + '>+ Eigene Karte</button></div>';
      D.own.forEach(c => { h += '<button type="button" class="row"' + A('cardEdit', c.id) + '><span class="grow"><span>' + esc(c.q) + '</span><span class="sub">' + c.a + ') ' + esc(areaOf(c.a).short) + '</span></span>' + chev + '</button>'; });
    }
    if (tab === 'pruefung') h += simView();
    if (tab === 'schiessen') h += shootView();
    return h;
  }

  function screenCards() {
    const v = cur();
    if (!v.queue) {
      const pool = allCards().filter(c => v.area === 'due' ? due(c) : c.a === v.area);
      const d = pool.filter(due), rest = pool.filter(c => !due(c));
      v.queue = shuffle(d).concat(v.area === 'due' ? [] : shuffle(rest)).map(c => c.id); v.i = 0; v.shown = false; v.n = { 0: 0, 1: 0, 2: 0 };
    }
    if (v.i >= v.queue.length) {
      return '<div class="soll" style="background:#2f5d2c"><div class="h">Runde fertig</div><div style="font-size:14px;margin-top:4px">Gewusst ' + v.n[2] + ' · teilweise ' + v.n[1] + ' · nicht gewusst ' + v.n[0] + '</div></div>'
        + (v.queue.length ? '' : '<p>Keine Karten fällig. Gut gemacht.</p>') + '<div class="btns"><button type="button" class="btn"' + A('cardsAgain') + '>Noch eine Runde</button><button type="button" class="btn ghost"' + A('up') + '>Fertig</button></div>';
    }
    const c = cardBy(v.queue[v.i]), a = areaOf(c.a), s = D.srs[c.id];
    let h = '<p class="lbl" style="margin-top:14px">' + a.id + ') ' + esc(a.short) + ' · Karte ' + (v.i + 1) + ' von ' + v.queue.length + (s ? ' · Stufe ' + s.box : ' · neu') + '</p>';
    h += '<div class="card"><div class="q">' + esc(c.q) + '</div>';
    if (!v.shown) h += '<div class="btns"><button type="button" class="btn"' + A('reveal') + '>Antwort zeigen</button></div>';
    else {
      h += '<p class="lbl">Kernpunkte</p><ul class="pts">' + c.pts.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' + (c.src ? '<p class="src">Quelle: ' + esc(c.src) + '</p>' : '');
      h += '</div><p class="lbl">Wie gut wusstest du es?</p><div class="btns"><button type="button" class="btn bad"' + A('rate', 0) + '>Nicht gewusst</button><button type="button" class="btn mid"' + A('rate', 1) + '>Teilweise</button><button type="button" class="btn"' + A('rate', 2) + '>Gewusst</button></div>';
      if (c.own) h += '<button type="button" class="linkbtn"' + A('cardEdit', c.id) + '>Karte bearbeiten</button>';
      return h;
    }
    return h + '</div>';
  }

  function screenCardEdit() {
    const v = cur(), c = v.id ? D.own.find(x => x.id === v.id) : null;
    if (!v.f) v.f = c ? { a: c.a, q: c.q, pts: c.pts.join('\n'), src: c.src || '' } : { a: 'a', q: '', pts: '', src: '' };
    let h = '<div class="field"><label for="ceA">Sachgebiet</label><select id="ceA" class="inp" data-c="ceA">' + H.AREAS.map(a => '<option value="' + a.id + '"' + (a.id === v.f.a ? ' selected' : '') + '>' + a.id + ') ' + esc(a.short) + '</option>').join('') + '</select></div>';
    h += '<div class="field"><label for="ceQ">Frage</label><textarea id="ceQ" class="inp" style="min-height:70px" data-i="ceQ">' + esc(v.f.q) + '</textarea></div>';
    h += '<div class="field"><label for="ceP">Kernpunkte (einer pro Zeile)</label><textarea id="ceP" class="inp" data-i="ceP">' + esc(v.f.pts) + '</textarea></div>';
    h += '<div class="field"><label for="ceS">Quelle (zum Beispiel Kapitel und Seite im Ordner)</label><input id="ceS" class="inp" data-i="ceS" value="' + esc(v.f.src) + '"></div>';
    h += '<div class="btns"><button type="button" class="btn"' + A('ceSave') + '>Speichern</button>' + (c ? '<button type="button" class="btn ghost"' + A('ceDel') + '>Löschen</button>' : '') + '</div>';
    h += '<p class="small mu">Eigene Karten bleiben auf deinem Handy und kommen nur in deinen eigenen Excel-Export.</p>';
    return h;
  }

  function simView() {
    const v = cur();
    if (!v.sim) {
      let h = '<p style="margin-top:14px">So wie in der echten Prüfung: je Sachgebiet zwei Fragen. Antworte laut, dann aufdecken und abhaken, welche Kernpunkte du genannt hast. Ab 60 % je Sachgebiet gilt es als bestanden.</p>';
      h += '<div class="btns"><button type="button" class="btn"' + A('simStart') + '>Prüfung starten (10 Fragen)</button></div>';
      if (D.sims.length) {
        h += h2('Bisherige Durchgänge');
        D.sims.slice(-5).reverse().forEach(s => { h += '<p class="small"><span class="mono">' + de(s.d) + '</span> · ' + H.AREAS.map(a => '<span class="' + (s.r[a.id] >= 60 ? 'ok' : 'warn') + '">' + a.id + ' ' + s.r[a.id] + '%</span>').join(' · ') + '</p>'; });
      }
      return h;
    }
    const s = v.sim;
    if (s.step >= s.list.length) {
      const res = {}; let all = true;
      H.AREAS.forEach(a => { let got = 0, tot = 0; s.list.forEach((id, k) => { const c = cardBy(id); if (c.a !== a.id) return; tot += c.pts.length; (s.ch[k] || []).forEach(x => { if (x) got++; }); }); res[a.id] = tot ? Math.round(got * 100 / tot) : 0; if (res[a.id] < 60) all = false; });
      if (!s.saved) { s.saved = true; D.sims.push({ d: today(), r: res }); save(); }
      let h = '<div class="soll" style="background:' + (all ? '#2f5d2c' : '#8a2a1f') + '"><div class="h">' + (all ? 'Bestanden' : 'Noch nicht bestanden') + '</div><div style="font-size:14px;margin-top:4px">' + (all ? 'Alle fünf Sachgebiete bestanden.' : 'Wie in der echten Prüfung: nur die roten Sachgebiete wiederholen.') + '</div></div>';
      H.AREAS.forEach(a => { const ok = res[a.id] >= 60; h += '<div class="row" style="cursor:default"><span class="grow"><b>' + a.id + ') ' + esc(a.short) + '</b>' + bar(res[a.id]) + '</span><span class="' + (ok ? 'ok' : 'warn') + ' verdict" style="font-size:15px">' + res[a.id] + '% ' + (ok ? 'bestanden' : 'nicht bestanden') + '</span></div>'; });
      return h + '<div class="btns"><button type="button" class="btn"' + A('simStart') + '>Neue Prüfung</button><button type="button" class="btn ghost"' + A('simEnd') + '>Fertig</button></div>';
    }
    const c = cardBy(s.list[s.step]), a = areaOf(c.a), on = s.ch[s.step] || [];
    let h = '<p class="lbl" style="margin-top:14px">Frage ' + (s.step + 1) + ' von ' + s.list.length + ' · ' + a.id + ') ' + esc(a.short) + '</p>' + bar((s.step + 1) * 100 / s.list.length);
    h += '<div class="card"><div class="q">' + esc(c.q) + '</div>';
    if (!s.shown) return h + '</div><p class="small mu">Antworte laut, so als säße die Kommission vor dir.</p><div class="btns"><button type="button" class="btn"' + A('simReveal') + '>Aufdecken</button></div>';
    h += '<p class="lbl">Was hast du genannt?</p>';
    c.pts.forEach((p, j) => { h += '<button type="button" class="check' + (on[j] ? ' on' : '') + '"' + A('simTick', j) + '><span class="box">' + (on[j] ? '✓' : '') + '</span><span>' + esc(p) + '</span></button>'; });
    return h + '</div><div class="btns"><button type="button" class="btn"' + A('simNext') + '>' + (s.step === s.list.length - 1 ? 'Ergebnis' : 'Nächste Frage') + '</button></div>';
  }

  function shootView() {
    const v = cur();
    if (!v.shot) v.shot = { r: ['', '', '', '', ''], f: [false, false, false, false, false] };
    const s = v.shot, sum = s.r.reduce((x, y) => x + (Number(y) || 0), 0), hits = s.f.filter(Boolean).length;
    let h = '<p style="margin-top:14px" class="small mu">Schießnachweis der Vorarlberger Jägerschaft: Büchse 100 m, 5 Schuss sitzend aufgelegt, mindestens 42 Ringe. Flinte 35 m, laufender Hase, mindestens 2 von 5 Treffern. Nicht älter als 3 Jahre.</p>';
    h += h2('Büchse', '<span class="' + (sum >= 42 ? 'ok' : 'warn') + '">' + sum + ' Ringe · ' + (sum >= 42 ? 'bestanden' : 'unter 42') + '</span>');
    h += '<div class="shots">' + s.r.map((x, i) => '<input class="inp mono" type="number" inputmode="numeric" min="0" max="10" aria-label="' + (i + 1) + '. Schuss Ringe" value="' + esc(x) + '" data-i="ring" data-k="' + i + '">').join('') + '</div>';
    h += h2('Flinte', '<span class="' + (hits >= 2 ? 'ok' : 'warn') + '">' + hits + ' von 5 · ' + (hits >= 2 ? 'bestanden' : 'unter 2') + '</span>');
    h += '<div class="shots">' + s.f.map((x, i) => '<button type="button" class="btn ' + (x ? '' : 'ghost') + '" aria-label="' + (i + 1) + '. Schuss ' + (x ? 'Treffer' : 'kein Treffer') + '"' + A('hit', i) + '>' + (x ? '✓' : '–') + '</button>').join('') + '</div>';
    h += '<div class="btns"><button type="button" class="btn"' + A('shotSave') + '>Training speichern</button></div>';
    if (D.shots.length) {
      h += h2('Trainings', D.shots.length + '');
      D.shots.slice().reverse().slice(0, 15).forEach(x => { const rs = x.r.reduce((a, b) => a + (Number(b) || 0), 0), fh = x.f.filter(Boolean).length; h += '<p class="small"><span class="mono">' + de(x.d) + '</span> · Büchse <b class="' + (rs >= 42 ? 'ok' : 'warn') + '">' + rs + '</b> (' + x.r.join(', ') + ') · Flinte <b class="' + (fh >= 2 ? 'ok' : 'warn') + '">' + fh + '/5</b></p>'; });
    }
    return h;
  }

  // ---------------------------------------------------------------- 3 Gesetze
  const lawBy = id => LAWS.find(l => l.id === id);
  function hl(text, q) {
    const t = esc(text); if (!q) return t;
    const re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return t.replace(re, '<mark>$1</mark>');
  }
  function searchLaws(q) {
    const out = [], ql = q.toLowerCase();
    LAWS.forEach(l => l.pars.forEach((p, i) => {
      const kw = (p.k || []).join(' ').toLowerCase(), tt = (p.p + ' ' + p.t).toLowerCase();
      let score = 0, snip = '';
      if (kw.indexOf(ql) >= 0) score += 5;
      if (tt.indexOf(ql) >= 0) score += 4;
      for (const x of p.x) { const k = x.toLowerCase().indexOf(ql); if (k >= 0) { score += 1; if (!snip) { const raw = x.slice(x.indexOf('|') + 1); const st = Math.max(0, k - 50); snip = (st ? '…' : '') + raw.slice(st, st + 140) + '…'; } } }
      if (score) out.push({ l, p, i, score, snip });
    }));
    return out.sort((a, b) => b.score - a.score).slice(0, 80);
  }
  function screenGes() {
    let h = '<div class="field" style="margin-top:14px"><input class="inp" type="search" placeholder="Suche in allen Gesetzen, z. B. Schusszeit" aria-label="Suche in allen Gesetzen" value="' + esc(V.q) + '" data-i="q"></div>';
    h += '<div class="chips">' + ['Schusszeit', 'Jagdkarte', 'Fütterung', 'Weidgerechtigkeit', 'Wildruhezone', 'Verwahrung'].map(t => '<button type="button" class="chip"' + A('setQ', t) + '>' + t + '</button>').join('') + '</div>';
    const q = V.q.trim();
    if (q.length >= 2) {
      const r = searchLaws(q);
      h += h2('Treffer', r.length + (r.length === 80 ? '+' : ''));
      r.forEach(x => { h += '<button type="button" class="row"' + A('par', x.l.id + '|' + x.i) + '><span class="grow"><b>' + esc(x.p.p) + ' ' + hl(x.p.t, q) + '</b><span class="sub">' + esc(x.l.name) + (x.snip ? ' · ' + hl(x.snip, q) : '') + '</span></span>' + chev + '</button>'; });
      if (!r.length) h += '<p class="mu">Nichts gefunden.</p>';
      return h;
    }
    if (D.favs.length) {
      h += h2('Gemerkt', D.favs.length + '');
      D.favs.forEach(f => { const [lid, pp] = f.split('|'), l = lawBy(lid); if (!l) return; const i = l.pars.findIndex(p => p.p === pp); if (i < 0) return; h += '<button type="button" class="row"' + A('par', lid + '|' + i) + '><span class="grow"><b>' + esc(pp) + ' ' + esc(l.pars[i].t || l.secs[l.pars[i].s].h) + '</b><span class="sub">' + esc(l.name) + '</span></span>' + chev + '</button>'; });
    }
    h += h2('Gesetze', 'Volltext aus dem RIS');
    LAWS.forEach(l => { h += '<button type="button" class="row"' + A('law', l.id) + '><span class="grow"><b>' + esc(l.name) + '</b><span class="sub">' + esc(l.full) + ' · ' + l.pars.length + ' Paragraphen</span></span>' + chev + '</button>'; });
    h += '<p class="small mu">Quelle: Rechtsinformationssystem des Bundes (RIS), Fassung vom 28.12.2026. Verbindlich ist nur der Text im RIS; Stichworte und Kurzfassungen sind eigene Lernhilfen.</p>';
    return h;
  }
  function screenLaw() {
    const l = lawBy(cur().id);
    let h = '<p class="small mu" style="margin-top:12px">' + esc(l.full) + '</p>';
    let lastS = -1;
    l.pars.forEach((p, i) => {
      if (p.s !== lastS) { lastS = p.s; const s = l.secs[p.s]; if (s && s.h) h += h2(esc(s.h)); }
      h += '<button type="button" class="row" style="min-height:48px"' + A('par', l.id + '|' + i) + '><span class="grow"><span><b>' + esc(p.p) + '</b> ' + esc(p.t) + '</span>' + (p.k ? '<span class="sub">' + esc(p.k.join(' · ')) + '</span>' : '') + '</span>' + (D.favs.indexOf(l.id + '|' + p.p) >= 0 ? '<span style="color:#8C5A2B">★</span>' : '') + chev + '</button>';
    });
    return h + '<p class="small"><a href="' + esc(l.url) + '">Im RIS öffnen</a></p>';
  }
  function screenPar() {
    const v = cur(), l = lawBy(v.id), p = l.pars[v.i], fav = D.favs.indexOf(l.id + '|' + p.p) >= 0, q = V.q.trim().length >= 2 ? V.q.trim() : '';
    const sec = l.secs[p.s];
    let h = '<div style="display:flex;align-items:center;gap:8px;margin-top:12px"><div style="flex:1"><div class="lbl">' + esc(l.name) + (sec && sec.h ? ' · ' + esc(sec.h) : '') + '</div><div style="font:700 21px/1.15 var(--f-disp);margin-top:4px">' + esc(p.p) + ' ' + esc(p.t) + '</div></div><button type="button" class="star" aria-label="' + (fav ? 'Nicht mehr merken' : 'Merken') + '"' + A('fav') + '>' + (fav ? '★' : '☆') + '</button></div>';
    if (p.k) h += '<div>' + p.k.map(k => '<span class="kw"' + A('setQ', k) + '>' + esc(k) + '</span>').join('') + '</div>';
    if (p.sum) h += '<div class="card" style="border-left:4px solid #2E4A5C"><p class="lbl">Kurz gesagt</p><p style="margin:4px 0 0">' + esc(p.sum) + '</p></div>';
    h += '<div class="law">';
    p.x.forEach(x => { const k = x.indexOf('|'), t = x.slice(0, k), s = x.slice(k + 1); h += '<p class="' + (t === 'a' ? '' : t) + '">' + hl(s, q) + '</p>'; });
    h += '</div><div class="btns">' + (v.i > 0 ? '<button type="button" class="btn ghost sm"' + A('parGo', -1) + '>‹ ' + esc(l.pars[v.i - 1].p) + '</button>' : '') + (v.i < l.pars.length - 1 ? '<button type="button" class="btn ghost sm"' + A('parGo', 1) + '>' + esc(l.pars[v.i + 1].p) + ' ›</button>' : '') + '</div>';
    return h + '<p class="small"><a href="' + esc(l.url) + '">Im RIS öffnen</a> · Fassung vom ' + esc(l.stand) + '</p>';
  }

  // ---------------------------------------------------------------- 4 Wildtiere
  function screenWild() {
    let h = '<div class="field" style="margin-top:14px"><input class="inp" type="search" placeholder="Tier suchen" aria-label="Tier suchen" value="' + esc(V.wq) + '" data-i="wq"></div>';
    h += '<div class="chips">' + [['alle', 'Alle'], ['sz', 'Mit Schusszeit'], ['gs', 'Geschont']].map(c => '<button type="button" class="chip"' + pressed(V.wf === c[0]) + A('wf', c[0]) + '>' + c[1] + '</button>').join('') + '</div>';
    const q = V.wq.trim().toLowerCase();
    H.WILD.forEach(g => {
      const items = g.items.filter(it => (V.wf === 'alle' || (V.wf === 'sz' ? it[3] === 'sz' : it[3] !== 'sz')) && (!q || (it[1] + ' ' + it[2]).toLowerCase().indexOf(q) >= 0));
      if (!items.length) return;
      h += h2(esc(g.name), items.length + '');
      items.forEach(it => {
        const ph = photoOf('wild', it[0]), col = it[3] === 'sz' ? tc('#3E5B3C') : it[3] === 'gs' ? tc('#8C5A2B') : 'var(--mu)';
        h += '<button type="button" class="row" style="min-height:62px;gap:10px;padding:6px 10px"' + A('sp', it[0]) + '>' + (ph ? '<img src="' + esc(ph.f) + '" alt="" loading="lazy">' : '<span style="width:48px;height:48px;background:var(--hr);flex:none"></span>') + '<span class="grow"><b>' + esc(it[1]) + '</b><span class="sub" style="display:flex;align-items:center;gap:6px"><span class="dot" style="background:' + col + '"></span>' + esc(H.STATUS[it[3]]) + (H.SPECIES[it[0]] ? '' : ' · Steckbrief folgt') + '</span></span>' + chev + '</button>';
      });
    });
    return h;
  }
  function findSpecies(key) { for (const g of H.WILD) for (const it of g.items) if (it[0] === key) return { it, g }; return null; }
  function screenSp() {
    const f = findSpecies(cur().key), it = f.it, S2 = H.SPECIES[it[0]], ph = photoOf('wild', it[0]);
    let h = ph ? '<img class="hero" src="' + esc(ph.f) + '" alt="' + esc(it[1]) + '">' + credit(ph) : '';
    h += '<div style="margin-top:10px"><div style="font:700 24px/1.1 var(--f-disp);text-transform:uppercase;letter-spacing:.04em">' + esc(it[1]) + '</div><div class="mu" style="font-style:italic">' + esc(it[2]) + ' · ' + esc(f.g.name) + '</div></div>';
    if (S2) {
      h += h2('Bezeichnung');
      h += '<dl class="kv"><dt>Männlich</dt><dd>' + esc(S2.m) + '</dd><dt>Weiblich</dt><dd>' + esc(S2.w) + '</dd><dt>Jungtier</dt><dd>' + esc(S2.j) + '</dd></dl>';
      S2.secs.forEach(s => { h += h2(esc(s[0])) + '<p>' + esc(s[1]) + '</p>'; });
      if (S2.zahn) {
        h += h2('Zahnformel', 'Oberkiefer über Unterkiefer');
        h += '<div style="display:flex;gap:14px;align-items:center"><div class="zahn"><span class="o">' + esc(S2.zahn[0]) + '</span><span>' + esc(S2.zahn[1]) + '</span></div><span class="small mu">Schneidezähne · Eckzähne · Vorbackenzähne · Backenzähne<br>' + esc(S2.zahn[2]) + '</span></div>';
      } else h += h2('Zahnformel') + '<p class="mu">Vögel haben keine Zähne.</p>';
    } else h += '<p class="mu" style="margin-top:12px">Der ausführliche Steckbrief (Bezeichnung, Merkmale, Lebensraum, Verhalten, Fortpflanzung, Nahrung, Zahnformel) folgt in einer der nächsten Versionen.</p>';
    h += h2('Jagd', 'Jagdverordnung §§ 26, 27');
    h += '<p><b>' + esc(H.STATUS[it[3]]) + '</b></p>';
    if (it[4].length) {
      const t = today();
      it[4].forEach(k => { const z = H.SEASONS[k], o = isOpen(z[2], z[3], t); h += '<div class="row" style="cursor:default;min-height:48px"><span class="dot" style="background:' + (o ? tc('#3E5B3C') : 'var(--hr)') + '"></span><span class="grow">' + esc(z[1]) + '</span><span class="mono small">' + z[2] + '–' + z[3] + '</span></div>'; });
      if (it[0] === 'rot') { h += '<p class="small mu" style="margin-top:10px">Randzonen (§ 27 Abs. 3):</p>'; H.RANDZONE.forEach(z => { h += '<p class="small"><span class="mono">' + z[1] + '–' + z[2] + '</span> ' + esc(z[0]) + '</p>'; }); }
    } else if (it[3] === 'nw') h += '<p class="small mu">Gilt nicht als Wild nach § 1 Jagdverordnung; geschützt nach dem Naturschutzrecht.</p>';
    return h;
  }

  // ---------------------------------------------------------------- 5 Pflanzen
  function screenPfl() {
    let h = '<div class="field" style="margin-top:14px"><input class="inp" type="search" placeholder="Pflanze suchen" aria-label="Pflanze suchen" value="' + esc(V.pq) + '" data-i="pq"></div>';
    const q = V.pq.trim().toLowerCase();
    H.PFL.forEach(g => {
      const items = g.items.filter(it => !q || (it[1] + ' ' + it[2]).toLowerCase().indexOf(q) >= 0);
      if (!items.length) return;
      h += h2(esc(g.name), items.length + '');
      items.forEach(it => { const ph = photoOf('pfl', it[0]); h += '<button type="button" class="row" style="min-height:62px;padding:6px 10px"' + A('pl', it[0]) + '>' + (ph ? '<img src="' + esc(ph.f) + '" alt="" loading="lazy">' : '<span style="width:48px;height:48px;background:var(--hr);flex:none"></span>') + '<span class="grow"><b>' + esc(it[1]) + '</b><span class="sub"><i>' + esc(it[2]) + '</i>' + (H.PLANTS[it[0]] ? '' : ' · Steckbrief folgt') + '</span></span>' + chev + '</button>'; });
    });
    return h + '<p class="small mu">Zu jedem Merkmal kannst du eigene Fotos machen, zum Beispiel beim Waldbegang im Kurs.</p>';
  }
  function findPlant(key) { for (const g of H.PFL) for (const it of g.items) if (it[0] === key) return { it, g }; return null; }
  function screenPl() {
    const f = findPlant(cur().key), it = f.it, P = H.PLANTS[it[0]], ph = photoOf('pfl', it[0]);
    let h = ph ? '<img class="hero" src="' + esc(ph.f) + '" alt="' + esc(it[1]) + '">' + credit(ph) : '';
    h += '<div style="margin-top:10px"><div style="font:700 24px/1.1 var(--f-disp);text-transform:uppercase;letter-spacing:.04em">' + esc(it[1]) + '</div><div class="mu" style="font-style:italic">' + esc(it[2]) + ' · ' + esc(f.g.name) + '</div></div>';
    if (P) {
      h += '<div class="roots">' + H.ROOTS.map(r => '<div class="' + (r[0] === P.root ? 'on' : '') + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="' + r[2] + '"/></svg>' + r[1] + '</div>').join('') + '</div>';
      h += '<div class="chips">' + P.life.map(l => '<span class="chip" style="cursor:default">' + esc(l) + '</span>').join('') + '</div>';
    }
    h += h2('Merkmale', 'Foto antippen');
    h += '<div class="feats">' + H.PLANT_FEATS.map(ft => { const pid = D.pphotos[it[0] + '-' + ft[0]], fp = photoOf('pfl', it[0] + '-' + ft[0]); return '<div class="feat"><button type="button" class="ph"' + A('plPhoto', it[0] + '-' + ft[0]) + '>' + (pid ? '<img src="' + esc(photoSrc(pid)) + '" alt="' + esc(ft[1]) + '">' : fp ? '<img src="' + esc(fp.f) + '" alt="' + esc(ft[1]) + '">' : '+ eigenes Foto') + '</button><div class="tx"><b>' + ft[1] + '</b>' + (P ? esc(P[ft[0]]) : '') + (fp && !pid ? '<span class="tiny mu" style="display:block">Foto: ' + esc(fp.a) + ', ' + esc(fp.l) + '</span>' : '') + '</div></div>'; }).join('') + '</div>';
    if (P) { h += h2('Beschreibung') + '<p>' + esc(P.besch) + '</p>' + h2('Verbreitung') + '<p>' + esc(P.verb) + '</p>' + h2('Wild und Wildschaden') + '<p>' + esc(P.wild) + '</p>'; }
    else h += '<p class="mu">Der Steckbrief mit Wurzeltyp, Beschreibung und Verbreitung folgt in einer der nächsten Versionen.</p>';
    return h;
  }

  // ---------------------------------------------------------------- 6 Jägersprache
  function newQuiz() {
    const i = Math.floor(Math.random() * H.TERMS.length), others = shuffle(H.TERMS.filter((t, k) => k !== i)).slice(0, 2);
    const opts = shuffle([H.TERMS[i]].concat(others));
    V.quiz = { t: H.TERMS[i][0], opts: opts.map(o => o[1]), c: opts.indexOf(H.TERMS[i]), pick: -1 };
  }
  function screenSprache() {
    if (!V.quiz) newQuiz();
    const z = V.quiz;
    let h = h2('Quiz', D.quiz.n ? D.quiz.ok + ' von ' + D.quiz.n + ' richtig' : '');
    h += '<div class="card"><div class="q">Was bedeutet „' + esc(z.t) + '“?</div>';
    z.opts.forEach((o, k) => {
      const picked = z.pick >= 0, right = k === z.c, mine = k === z.pick;
      const st = picked && right ? 'background:#2f5d2c;color:#fff;border-color:transparent' : picked && mine ? 'background:#8a2a1f;color:#fff;border-color:transparent' : '';
      h += '<button type="button" class="row" style="margin:6px 0;' + st + '"' + (picked ? '' : A('quizPick', k)) + '>' + esc(o) + '</button>';
    });
    h += '</div>' + (z.pick >= 0 ? '<div class="btns"><button type="button" class="btn"' + A('quizNext') + '>Nächste Frage</button></div>' : '');
    const q = V.sq.trim().toLowerCase(), terms = H.TERMS.filter(t => !q || (t[0] + ' ' + t[1]).toLowerCase().indexOf(q) >= 0).sort((a, b) => a[0].localeCompare(b[0], 'de'));
    h += h2('Wörterbuch', terms.length + ' Begriffe');
    h += '<div class="field"><input class="inp" type="search" placeholder="Begriff suchen" aria-label="Begriff suchen" value="' + esc(V.sq) + '" data-i="sq"></div>';
    terms.forEach(t => { h += '<div class="row" style="cursor:default;min-height:48px"><span class="grow"><b>' + esc(t[0]) + '</b><span class="sub">' + esc(t[1]) + '</span></span></div>'; });
    return h;
  }

  // ---------------------------------------------------------------- 7 Jagdzeiten
  function screenZeiten() {
    const t = today(), rows = H.SEASONS.map(z => ({ z, o: isOpen(z[2], z[3], t) })), openN = rows.filter(r => r.o).length;
    let h = '<div class="chips" style="margin-top:14px"><button type="button" class="chip"' + pressed(!V.zAll) + A('zAll', 0) + '>Heute offen (' + openN + ')</button><button type="button" class="chip"' + pressed(V.zAll) + A('zAll', 1) + '>Alle (' + rows.length + ')</button></div>';
    h += '<p class="small mu">Stand ' + de(t) + '. Anfangs- und Endtag eingeschlossen.</p>';
    let lastG = '';
    rows.filter(r => V.zAll || r.o).forEach(r => {
      if (r.z[0] !== lastG) { lastG = r.z[0]; h += h2(esc(lastG === 'ganzjährig' ? 'Ganzjährig' : lastG)); }
      h += '<div class="row" style="cursor:default;min-height:50px"><span class="dot" style="background:' + (r.o ? tc('#3E5B3C') : 'var(--hr)') + '"></span><span class="grow"><span>' + esc(r.z[1]) + '</span><span class="sub ' + (r.o ? 'ok' : '') + '">' + (r.o ? 'offen' : 'geschont') + '</span></span><span class="mono small">' + r.z[2] + '–' + r.z[3] + '</span></div>';
    });
    h += h2('Rotwild in Randzonen', '§ 27 Abs. 3');
    H.RANDZONE.forEach(z => { const o = isOpen(z[1], z[2], t); h += '<div class="row" style="cursor:default;min-height:50px"><span class="dot" style="background:' + (o ? tc('#3E5B3C') : 'var(--hr)') + '"></span><span class="grow">' + esc(z[0]) + '</span><span class="mono small">' + z[1] + '–' + z[2] + '</span></div>'; });
    h += '<p class="small mu">Ganzjährig geschont (§ 26) sind unter anderem Hirsche der Klasse IIa, Luchs, Wolf, Bär, Auer- und Birkwild, Greifvögel, Eulen und Rabenvögel. Einschränkungen in Naturschutzgebieten bleiben unberührt (§ 27 Abs. 2).</p>';
    h += '<p class="small"><button type="button" class="linkbtn"' + A('lawPar', 'vo|§ 27') + '>§ 27 Jagdverordnung im Wortlaut</button></p>';
    return h;
  }

  // ---------------------------------------------------------------- 8 Kurs
  function screenKurs() {
    const t = today(), us = D.units.slice().sort((a, b) => (a.d + a.time).localeCompare(b.d + b.time));
    let h = '<div class="btns" style="margin-top:14px"><button type="button" class="btn"' + A('unitNew') + '>+ Kurseinheit</button></div>';
    if (!us.length) h += '<p class="mu">Trag die Termine deines Jungjägerkurses ein. Zu jeder Einheit kannst du Notizen und zwei Tafelbilder speichern und sie mit einem Kapitel im Lernfortschritt verbinden.</p>';
    let past = false;
    us.forEach(u => {
      if (!past && u.d < t) { past = true; h += h2('Vorbei'); }
      const n = (u.note || '').trim(), ph = (u.photos || []).filter(Boolean).length;
      h += '<button type="button" class="row"' + A('unit', u.id) + '><span class="mono small" style="width:64px;flex:none">' + deShort(u.d) + '<br><span class="mu">' + esc(u.time || '') + '</span></span><span class="grow"><b>' + esc(u.t || 'Einheit') + '</b><span class="sub">' + esc([u.info, u.ch !== '' && u.ch != null ? 'Kapitel ' + (Number(u.ch) + 1) : '', n ? 'Notizen' : '', ph ? ph + ' Foto' + (ph > 1 ? 's' : '') : ''].filter(Boolean).join(' · ')) + '</span></span>' + chev + '</button>';
    });
    return h;
  }
  function screenUnit() {
    const u = D.units.find(x => x.id === cur().id);
    if (!u) return '<p>Die Einheit gibt es nicht mehr.</p>';
    let h = '<div class="grid2" style="margin-top:10px"><div class="field"><label for="uD">Datum</label><input id="uD" class="inp" type="date" value="' + esc(u.d) + '" data-c="uD"></div><div class="field"><label for="uT">Zeit</label><input id="uT" class="inp" value="' + esc(u.time || '') + '" placeholder="18:30–21:30" data-i="uT"></div></div>';
    h += '<div class="field"><label for="uTt">Thema</label><input id="uTt" class="inp" value="' + esc(u.t || '') + '" data-i="uTt"></div>';
    h += '<div class="field"><label for="uI">Ort oder Vortragende</label><input id="uI" class="inp" value="' + esc(u.info || '') + '" data-i="uI"></div>';
    h += '<div class="field"><label for="uC">Kapitel im Ordner</label><select id="uC" class="inp" data-c="uC"><option value="">kein Kapitel</option>' + H.CH.map((c, k) => '<option value="' + k + '"' + (String(u.ch) === String(k) ? ' selected' : '') + '>' + (k + 1) + '. ' + esc(c[0]) + '</option>').join('') + '</select></div>';
    if (u.ch !== '' && u.ch != null) h += '<p><button type="button" class="linkbtn"' + A('toChapter', u.ch) + '>Zum Kapitel im Lernfortschritt</button></p>';
    h += '<div class="field"><label for="uN">Notizen</label><textarea id="uN" class="inp" style="min-height:160px" data-i="uN">' + esc(u.note || '') + '</textarea></div>';
    h += h2('Tafelbilder', 'Foto antippen');
    h += '<div class="photos2">' + [0, 1].map(k => { const pid = (u.photos || [])[k]; return '<div class="feat"><button type="button" class="ph"' + A('unitPhoto', k) + '>' + (pid ? '<img src="' + esc(photoSrc(pid)) + '" alt="Tafelbild ' + (k + 1) + '">' : '+ Tafelbild ' + (k + 1)) + '</button></div>'; }).join('') + '</div>';
    h += '<div class="btns"><button type="button" class="btn ghost"' + A('unitDel') + '>Einheit löschen</button></div><p class="small mu">Alles wird sofort gespeichert.</p>';
    return h;
  }

  // ---------------------------------------------------------------- settings and about
  function screenSettings() {
    let h = h2('Prüfung', 'Bezirk');
    H.BEZ.forEach(b => { const on = b.id === D.set.bez; h += '<button type="button" class="row"' + A('bez', b.id) + '><span class="dot" style="background:' + (on ? tc('#3E5B3C') : 'transparent') + ';border:2px solid ' + (on ? tc('#3E5B3C') : 'var(--hr)') + ';width:16px;height:16px"></span><span class="grow"><b>' + esc(b.name) + '</b><span class="sub">' + esc(b.dates) + '</span></span></button>'; });
    h += h2('Lernplan', 'Lernfortschritt');
    h += '<div class="grid2"><div class="field"><label for="sS">Start</label><input id="sS" class="inp" type="date" value="' + esc(D.set.start) + '" data-c="setStart"></div><div class="field"><label for="sG">Ziel: alles 1× gelesen bis</label><input id="sG" class="inp" type="date" value="' + esc(D.set.goal) + '" data-c="setGoal"></div></div>';
    h += '<details><summary class="small" style="padding:8px 0;cursor:pointer">Seiten je Kapitel ändern (' + totalPages() + ' Seiten)</summary>' + H.CH.map((c, k) => '<div class="field" style="flex-direction:row;align-items:center;gap:8px;margin:6px 0"><label for="pg' + k + '" style="flex:1;text-transform:none;letter-spacing:0;font-size:14px;color:var(--fg)">' + (k + 1) + '. ' + esc(c[0]) + '</label><input id="pg' + k + '" class="inp mono" style="width:90px" type="number" inputmode="numeric" min="1" value="' + pages(k) + '" data-c="pages" data-k="' + k + '"></div>').join('') + '</details>';
    h += h2('Kacheln', 'Reihenfolge und Anzeige');
    D.set.tiles.forEach((id, k) => { const T = H.TILES.find(x => x[0] === id), hid = D.set.hidden.indexOf(id) >= 0; h += '<div class="row" style="cursor:default;gap:6px"><span class="grow" style="' + (hid ? 'opacity:.5' : '') + '"><b>' + T[1].replace('\u00ad', '') + '</b></span><button type="button" class="btn ghost sm" aria-label="Nach oben"' + A('tileUp', k) + (k ? '' : ' disabled') + '>▲</button><button type="button" class="btn ghost sm" aria-label="Nach unten"' + A('tileDown', k) + (k < D.set.tiles.length - 1 ? '' : ' disabled') + '>▼</button><button type="button" class="btn sm ' + (hid ? 'ghost' : '') + '"' + A('tileHide', id) + '>' + (hid ? 'Aus' : 'Ein') + '</button></div>'; });
    h += h2('Darstellung');
    h += '<div class="chips">' + [['system', 'Wie das Handy'], ['light', 'Hell'], ['dark', 'Dunkel']].map(t => '<button type="button" class="chip"' + pressed(D.set.theme === t[0]) + A('theme', t[0]) + '>' + t[1] + '</button>').join('') + '</div>';
    h += h2('App-Sperre') + '<div id="lockBox"></div>';
    h += h2('Daten', 'nur auf diesem Gerät');
    h += '<p class="small mu">Alles liegt nur auf diesem ' + (N ? 'Handy, verschlüsselt' : 'Gerät im Browser') + '. Mit dem Excel-Export sicherst du deinen Stand oder bringst ihn auf ein anderes Gerät.</p>';
    h += '<div class="btns"><button type="button" class="btn ghost"' + A('xlsxOut') + '>Excel exportieren</button><button type="button" class="btn ghost"' + A('xlsxIn') + '>Excel importieren</button></div>';
    h += '<div class="btns"><button type="button" class="btn ghost"' + A('about') + '>Über die App, Quellen, Fotos</button></div>';
    return h;
  }
  function screenAbout() {
    let info = {};
    try { info = N && N.appInfo ? JSON.parse(N.appInfo()) : {}; } catch (e) { }
    let h = '<div style="display:flex;gap:14px;align-items:center;margin-top:14px"><span style="width:72px;height:72px;color:' + tc('#3E5B3C') + '">' + (window.SR_EMBLEM || '') + '</span><div><b style="font:700 22px var(--f-disp);text-transform:uppercase">SR_Hunting</b><br><span class="mu">Version ' + esc(info.version || VERSION) + (N ? ' · Android ' + esc(info.android || '') : ' · Web-App') + '</span></div></div>';
    h += h2('Quellen');
    h += '<p class="small">Gesetze: Rechtsinformationssystem des Bundes (ris.bka.gv.at), Fassung vom 28.12.2026: Vorarlberger Jagdgesetz, Jagdverordnung, Gesetz über Naturschutz und Landschaftsentwicklung, Waffengesetz 1996, Tierschutzgesetz. Gesetzestexte sind frei (§ 7 Urheberrechtsgesetz). Verbindlich ist nur das RIS.</p>';
    h += '<p class="small">Prüfungstermine und Schießnachweis: Vorarlberger Jägerschaft (vjagd.at). Karten, Steckbriefe und Kurzfassungen: eigene Texte als Lernhilfe, ohne Gewähr. Der Ordner „Wildes Vorarlberg“ ist nicht in der App; nur seine Kapitelnamen für deinen Leseplan.</p>';
    h += h2('Fotos', Object.keys(PH).length + ' von Wikimedia Commons');
    Object.keys(PH).forEach(k => { const p = PH[k], kk = k.split('/')[1].split('-'), it = (findSpecies(kk[0]) || findPlant(kk[0]) || { it: [0, k] }).it, ft = kk[1] ? H.PLANT_FEATS.find(x => x[0] === kk[1]) : null; h += '<p class="tiny"><b>' + esc(it[1]) + (ft ? ' (' + ft[1] + ')' : '') + '</b>: ' + esc(p.a) + ', ' + esc(p.l) + ', <a href="' + esc(p.u) + '">' + esc(p.t) + '</a></p>'; });
    h += h2('Schriften') + '<p class="tiny">Barlow und JetBrains Mono, SIL Open Font License. Excel: SheetJS Community Edition, Apache 2.0.</p>';
    if (N && N.backLog) h += h2('Zurück-Taste (Fehlersuche)') + '<pre class="tiny mono" style="white-space:pre-wrap">' + esc(N.backLog()) + '</pre>';
    return h;
  }

  // ================================================================== render
  const SCREENS = { home: screenHome, lese: screenLese, pv: screenPv, cards: screenCards, cardEdit: screenCardEdit, ges: screenGes, law: screenLaw, par: screenPar, wild: screenWild, sp: screenSp, pflanzen: screenPfl, pl: screenPl, sprache: screenSprache, zeiten: screenZeiten, kurs: screenKurs, unit: screenUnit, settings: screenSettings, about: screenAbout };
  function titleOf(v) {
    if (v.s === 'law') return [lawBy(v.id).name, 'Volltext RIS'];
    if (v.s === 'par') { const l = lawBy(v.id); return [l.pars[v.i].p + ' ' + l.name, l.pars[v.i].t]; }
    if (v.s === 'sp') { const f = findSpecies(v.key); return [f.it[1], f.g.name]; }
    if (v.s === 'pl') { const f = findPlant(v.key); return [f.it[1], f.g.name]; }
    if (v.s === 'cards') return [v.area === 'due' ? 'Fällige Karten' : 'Karten ' + v.area + ')', v.area === 'due' ? '' : areaOf(v.area).short];
    if (v.s === 'cardEdit') return [v.id ? 'Karte bearbeiten' : 'Eigene Karte', ''];
    return TITLES[v.s] || ['SR_Hunting', ''];
  }
  function render(top, scrollTo) {
    applyTheme();
    const v = cur(), t = titleOf(v), isHome = v.s === 'home';
    $('bar').innerHTML = (isHome ? '<span class="emb">' + (window.SR_EMBLEM || '') + '</span>' : '<button type="button" class="ib" aria-label="Zurück"' + A('up') + '><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7"></path></svg></button>')
      + '<div class="tt"><div class="t1">' + esc(t[0]) + '</div><div class="t2">' + esc(t[1]) + '</div></div>'
      + '<button type="button" class="ib" id="hLock" aria-label="Jetzt sperren" hidden><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></button>'
      + (v.s === 'settings' ? '' : '<button type="button" class="ib" aria-label="Einstellungen"' + A('go', 'settings') + '><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3.2"></circle><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"></path></svg></button>');
    const hl = $('hLock'); if (hl) { try { hl.hidden = !(N && N.lockInfo && JSON.parse(N.lockInfo()).set); } catch (e) { } hl.onclick = () => N && N.lockNow(); }
    const scr = $('scr'), ae = document.activeElement, focusKey = ae && ae.dataset && (ae.dataset.i || ae.dataset.c) ? (ae.dataset.i || ae.dataset.c) + '|' + (ae.dataset.k || '') : null;
    const selS = ae && ae.selectionStart, selE = ae && ae.selectionEnd, keep = scr.scrollTop;
    let html;
    try { html = (SCREENS[v.s] || screenHome)(); } catch (e) { html = '<p class="banner">Fehler: ' + esc(e.message) + '</p>'; console.error(e); }
    scr.innerHTML = html;
    if (v.s === 'settings' && window.__lock) window.__lock.renderBox();
    if (top) scr.scrollTop = 0; else if (scrollTo !== undefined) scr.scrollTop = scrollTo || 0; else scr.scrollTop = keep;
    if (focusKey) {
      const [n, k] = focusKey.split('|');
      const el = scr.querySelector('[data-i="' + n + '"]' + (k ? '[data-k="' + k + '"]' : '')) || scr.querySelector('[data-c="' + n + '"]' + (k ? '[data-k="' + k + '"]' : ''));
      if (el) { el.focus(); try { if (selS != null) el.setSelectionRange(selS, selE); } catch (e) { } }
    }
  }

  // ================================================================== actions
  const ACT = {
    go: v => go({ s: v }),
    up: () => up(),
    // Lernfortschritt
    entryMode: v => { V.entryMode = v; render(); },
    offAdd: () => {
      const f = V.offFrom, t = V.offTo || '';
      if (!f) return FK.toast('Bitte ein Datum bei „Von“ wählen.');
      if (t && t < f) return FK.toast('„Bis“ muss nach „Von“ liegen.');
      if (t && dd(f, t) > 366) return FK.toast('Höchstens ein Jahr am Stück.');
      if (!D.set.off) D.set.off = [];
      D.set.off.push({ from: f, to: t && t > f ? t : '', note: (V.offNote || '').trim().slice(0, 80) });
      V.offFrom = V.offTo = V.offNote = ''; save(); render(); FK.toast('Eingetragen. Das Soll ist neu berechnet.');
    },
    offDel: async k => {
      const o = D.set.off && D.set.off[Number(k)]; if (!o) return;
      if (!await confirmDlg('Eintrag ' + de(o.from) + (o.to ? ' – ' + de(o.to) : '') + ' löschen?', 'Löschen', true)) return;
      D.set.off.splice(Number(k), 1); save(); render();
    },
    saveEntry: () => {
      const i = V.entryCh, p = pages(i), val = Math.max(0, Math.floor(Number(V.entryVal) || 0));
      if (V.entryVal === '' || isNaN(Number(V.entryVal))) return FK.toast('Bitte eine Zahl eingeben.');
      const pass2 = D.r2[i] !== null && D.r2[i] !== undefined, arr = pass2 ? D.r2 : D.r1, from = arr[i] || 0;
      const to = Math.min(p, V.entryMode === 'seite' ? val : from + val);
      arr[i] = to; D.log.push({ d: today(), ch: i, p: pass2 ? 2 : 1, mode: V.entryMode, val, from, to }); save();
      V.entryVal = ''; FK.toast('Gespeichert: ' + H.CH[i][0] + (pass2 ? ' (2. Durchgang)' : '') + ', ' + to + ' von ' + p + ' Seiten'); render();
    },
    undoEntry: async () => {
      const e = D.log[D.log.length - 1]; if (!e) return;
      if (!(await confirmDlg('Letzten Eintrag zurücknehmen? ' + esc(H.CH[e.ch][0]) + ': ' + e.from + ' → ' + e.to + ' Seiten.', 'Zurücknehmen'))) return;
      const arr = e.p === 2 ? D.r2 : D.r1; if (arr[e.ch] === e.to) arr[e.ch] = e.from;
      D.log.pop(); save(); render();
    },
    start2: k => { D.r2[+k] = 0; save(); V.entryCh = +k; FK.toast('2. Durchgang gestartet: ' + H.CH[k][0]); render(); },
    timerStart: () => { D.timer = Date.now(); save(); render(); },
    timerStop: () => { const m = Math.round((Date.now() - D.timer) / 60000), d = iso(new Date(D.timer)); D.timer = 0; if (m > 0) D.time.push({ d, m: Math.min(m, 600) }); save(); FK.toast(m > 0 ? m + ' Minuten gespeichert' : 'Weniger als eine Minute, nichts gespeichert'); render(); },
    addMinutes: async () => {
      const o = overlay('<h3>Minuten nachtragen</h3><div class="field"><label for="amD">Tag</label><input id="amD" class="inp" type="date" value="' + today() + '"></div><div class="field"><label for="amM">Minuten</label><input id="amM" class="inp mono" type="number" inputmode="numeric" min="1" max="600"></div><div class="btns"><button type="button" class="btn" id="amOk">Speichern</button><button type="button" class="btn ghost" id="amNo">Abbrechen</button></div>');
      o.querySelector('#amNo').onclick = () => o.fkClose();
      o.querySelector('#amOk').onclick = () => { const m = Math.round(Number(o.querySelector('#amM').value)), d = o.querySelector('#amD').value; if (!(m > 0 && m <= 600) || !d) return FK.toast('Bitte 1 bis 600 Minuten eingeben.'); D.time.push({ d, m }); save(); o.fkClose(); render(); };
    },
    // Prüfungsvorbereitung
    pvTab: v => { cur().tab = v; render(true); },
    check: i => { D.checks[+i] = !D.checks[+i]; save(); render(); },
    learn: a => go({ s: 'cards', area: a }),
    reveal: () => { cur().shown = true; render(); },
    rate: v => { const c = cur(), card = cardBy(c.queue[c.i]); rateCard(card, +v); c.n[+v]++; if (+v === 0 && c.area !== 'due') c.queue.push(card.id); c.i++; c.shown = false; render(true); },
    cardsAgain: () => { delete cur().queue; render(true); },
    cardNew: () => go({ s: 'cardEdit' }),
    cardEdit: id => go({ s: 'cardEdit', id }),
    ceSave: () => {
      const v = cur(), f = v.f, pts = f.pts.split('\n').map(s => s.trim()).filter(Boolean);
      if (!f.q.trim() || !pts.length) return FK.toast('Frage und mindestens ein Kernpunkt fehlen.');
      if (v.id) Object.assign(D.own.find(x => x.id === v.id), { a: f.a, q: f.q.trim(), pts, src: f.src.trim() });
      else D.own.push({ id: uid('o'), own: true, a: f.a, q: f.q.trim(), pts, src: f.src.trim() });
      save(); FK.toast('Karte gespeichert'); up();
    },
    ceDel: async () => { if (!(await confirmDlg('Diese eigene Karte löschen?', 'Löschen', true))) return; const id = cur().id; D.own = D.own.filter(x => x.id !== id); delete D.srs[id]; save(); V.nav = V.nav.filter(n => !(n.s === 'cardEdit' && n.id === id)); V.nav.forEach(n => { if (n.s === 'cards') delete n.queue; }); render(); },
    simStart: () => { const list = []; H.AREAS.forEach(a => shuffle(allCards().filter(c => c.a === a.id)).slice(0, 2).forEach(c => list.push(c.id))); cur().sim = { list, step: 0, shown: false, ch: {} }; render(true); },
    simReveal: () => { cur().sim.shown = true; render(); },
    simTick: j => { const s = cur().sim, a = (s.ch[s.step] || []).slice(); a[+j] = !a[+j]; s.ch[s.step] = a; render(); },
    simNext: () => { const s = cur().sim; s.step++; s.shown = false; render(true); },
    simEnd: () => { delete cur().sim; render(true); },
    hit: i => { const s = cur().shot; s.f[+i] = !s.f[+i]; render(); },
    shotSave: () => { const s = cur().shot; if (!s.r.some(x => x !== '') && !s.f.some(Boolean)) return FK.toast('Noch nichts eingetragen.'); D.shots.push({ d: today(), r: s.r.map(x => Number(x) || 0), f: s.f.slice() }); save(); cur().shot = null; FK.toast('Training gespeichert'); render(); },
    // Gesetze
    setQ: t => { V.q = t; if (cur().s !== 'ges') { V.nav = [V.nav[0], { s: 'ges' }]; render(true); } else render(true); },
    law: id => go({ s: 'law', id }),
    par: v => { const [id, i] = v.split('|'); go({ s: 'par', id, i: +i }); },
    lawPar: v => { const [id, p] = v.split('|'); const l = lawBy(id); go({ s: 'par', id, i: l.pars.findIndex(x => x.p === p) }); },
    parGo: d => { const v = cur(); v.i = Math.max(0, Math.min(lawBy(v.id).pars.length - 1, v.i + Number(d))); render(true); },
    fav: () => { const v = cur(), k = v.id + '|' + lawBy(v.id).pars[v.i].p, i = D.favs.indexOf(k); if (i >= 0) D.favs.splice(i, 1); else D.favs.push(k); save(); FK.toast(i >= 0 ? 'Nicht mehr gemerkt' : 'Gemerkt'); render(); },
    // Wildtiere, Pflanzen
    wf: v => { V.wf = v; render(); },
    sp: k => go({ s: 'sp', key: k }),
    pl: k => go({ s: 'pl', key: k }),
    plPhoto: async k => { const r = await photoMenu(D.pphotos[k]); if (r === undefined) return; if (r.id) D.pphotos[k] = r.id; else delete D.pphotos[k]; save(); render(); },
    // Jägersprache, Jagdzeiten
    quizPick: k => { const z = V.quiz; z.pick = +k; D.quiz.n++; if (+k === z.c) D.quiz.ok++; save(); render(); },
    quizNext: () => { newQuiz(); render(); },
    zAll: v => { V.zAll = v === '1'; render(); },
    // Kurs
    unitNew: () => { const u = { id: uid('u'), d: today(), time: '18:30–21:30', t: '', info: '', ch: '', note: '', photos: [] }; D.units.push(u); save(); go({ s: 'unit', id: u.id }); },
    unit: id => go({ s: 'unit', id }),
    unitPhoto: async k => { const u = D.units.find(x => x.id === cur().id); u.photos = u.photos || []; const r = await photoMenu(u.photos[+k]); if (r === undefined) return; u.photos[+k] = r.id; save(); render(); },
    unitDel: async () => { const u = D.units.find(x => x.id === cur().id); if (!(await confirmDlg('Diese Kurseinheit mit Notizen und Fotos löschen?', 'Löschen', true))) return; (u.photos || []).forEach(dropPhoto); D.units = D.units.filter(x => x !== u); save(); up(); },
    toChapter: k => { V.entryCh = +k; go({ s: 'lese' }); },
    // Einstellungen
    bez: id => { D.set.bez = id; save(); render(); },
    tileUp: k => { k = +k; const t = D.set.tiles; [t[k - 1], t[k]] = [t[k], t[k - 1]]; save(); render(); },
    tileDown: k => { k = +k; const t = D.set.tiles; [t[k + 1], t[k]] = [t[k], t[k + 1]]; save(); render(); },
    tileHide: id => { const h = D.set.hidden, i = h.indexOf(id); if (i >= 0) h.splice(i, 1); else h.push(id); save(); render(); },
    theme: t => { D.set.theme = t; save(); render(); },
    xlsxOut: () => exportXlsx(),
    xlsxIn: () => importXlsx(),
    about: () => go({ s: 'about' })
  };
  const INP = {
    entryVal: v => { V.entryVal = v; },
    offFrom: v => { V.offFrom = v; }, offTo: v => { V.offTo = v; }, offNote: v => { V.offNote = v; },
    q: v => { V.q = v; render(); }, wq: v => { V.wq = v; render(); }, pq: v => { V.pq = v; render(); }, sq: v => { V.sq = v; render(); },
    ceQ: v => { cur().f.q = v; }, ceP: v => { cur().f.pts = v; }, ceS: v => { cur().f.src = v; },
    ring: (v, el) => { const s = cur().shot, n = v === '' ? '' : String(Math.max(0, Math.min(10, Math.round(Number(v) || 0)))); s.r[+el.dataset.k] = n; clearTimeout(INP._t); INP._t = setTimeout(render, 400); },
    uT: v => unitSet('time', v), uTt: v => unitSet('t', v), uI: v => unitSet('info', v), uN: v => unitSet('note', v)
  };
  const CHG = {
    entryCh: v => { V.entryCh = +v; render(); },
    ceA: v => { cur().f.a = v; },
    uD: v => { if (v) unitSet('d', v); }, uC: v => { unitSet('ch', v); render(); },
    setStart: v => { if (!v) return; if (v > D.set.goal) return FK.toast('Der Start muss vor dem Ziel liegen.'), render(); D.set.start = v; save(); render(); },
    setGoal: v => { if (!v) return; if (v < D.set.start) return FK.toast('Das Ziel muss nach dem Start liegen.'), render(); D.set.goal = v; save(); render(); },
    pages: (v, el) => { const n = Math.max(1, Math.round(Number(v) || 0)); D.set.pages[+el.dataset.k] = n; save(); render(); }
  };
  function unitSet(k, v) { const u = D.units.find(x => x.id === cur().id); if (!u) return; u[k] = v; save(); }

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a]');
    if (!el || el.disabled || !document.getElementById('app').contains(el)) return;
    const f = ACT[el.dataset.a]; if (f) { e.preventDefault(); f(el.dataset.v, el); }
  });
  document.addEventListener('input', e => { const el = e.target; if (el.dataset && el.dataset.i && INP[el.dataset.i]) INP[el.dataset.i](el.value, el); });
  document.addEventListener('change', e => { const el = e.target; if (el.dataset && el.dataset.c && CHG[el.dataset.c]) CHG[el.dataset.c](el.value, el); });

  // ================================================================== Excel export / import
  const AN = id => id + ') ' + areaOf(id).short;
  function exportXlsx() {
    const X = window.XLSX, wb = X.utils.book_new();
    const add = (name, rows) => X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(rows), name);
    add('Lesen', [['Nr', 'Kapitel', 'Seiten', '1. Durchgang', '2. Durchgang']].concat(H.CH.map((c, i) => [i + 1, c[0], pages(i), D.r1[i] || 0, D.r2[i] === null || D.r2[i] === undefined ? '' : D.r2[i]])));
    add('Lesetagebuch', [['Datum', 'Kapitel', 'Durchgang', 'Von Seite', 'Bis Seite']].concat(D.log.map(e => [e.d, H.CH[e.ch][0], e.p, e.from, e.to])));
    add('Lernzeit', [['Datum', 'Minuten']].concat(D.time.map(t => [t.d, t.m])));
    add('Ohne Lernzeit', [['Von', 'Bis', 'Grund']].concat((D.set.off || []).map(o => [o.from, o.to || o.from, o.note || ''])));
    add('Karten', [['ID', 'Sachgebiet', 'Frage', 'Kernpunkte', 'Quelle', 'Eigene', 'Stufe', 'Fällig']].concat(allCards().map(c => { const s = D.srs[c.id] || {}; return [c.id, AN(c.a), c.q, c.pts.join('\n'), c.src || '', c.own ? 'ja' : '', s.box == null ? '' : s.box, s.due || '']; })));
    add('Schießen', [['Datum', 'Büchse 1', 'Büchse 2', 'Büchse 3', 'Büchse 4', 'Büchse 5', 'Ringe', 'Flinte Treffer']].concat(D.shots.map(x => [x.d].concat(x.r, [x.r.reduce((a, b) => a + b, 0), x.f.filter(Boolean).length]))));
    add('Kurs', [['Datum', 'Zeit', 'Thema', 'Ort', 'Kapitel', 'Notizen']].concat(D.units.map(u => [u.d, u.time || '', u.t || '', u.info || '', u.ch === '' || u.ch == null ? '' : Number(u.ch) + 1, u.note || ''])));
    add('Prüfungen', [['Datum'].concat(H.AREAS.map(a => AN(a.id)))].concat(D.sims.map(s => [s.d].concat(H.AREAS.map(a => s.r[a.id])))));
    const js = X.utils.aoa_to_sheet([['SR_Hunting Daten (für den Import, bitte nicht ändern)'], [JSON.stringify(D)]]);
    X.utils.book_append_sheet(wb, js, '_SRHunting');
    wb.Workbook = { Sheets: wb.SheetNames.map(n => ({ Hidden: n === '_SRHunting' ? 1 : 0 })) };
    const out = X.write(wb, { bookType: 'xlsx', type: 'array' });
    saveBytes('SR_Hunting-' + today() + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', new Uint8Array(out));
  }
  async function importXlsx() {
    const f = await openFileBytes(); if (!f) return;
    let wb;
    try { wb = window.XLSX.read(f.u8, { type: 'array' }); } catch (e) { return FK.toast('Das ist keine lesbare Excel-Datei.'); }
    const js = wb.Sheets._SRHunting;
    if (!js) return FK.toast('Diese Datei stammt nicht aus SR_Hunting (Blatt _SRHunting fehlt).');
    let nd;
    try { nd = JSON.parse(window.XLSX.utils.sheet_to_json(js, { header: 1 })[1][0]); } catch (e) { return FK.toast('Die Daten in der Datei sind beschädigt.'); }
    if (!nd || typeof nd !== 'object' || !nd.set) return FK.toast('Die Daten in der Datei sind beschädigt.');
    // visible sheets win: reading pages and learning time can be edited in Excel
    const rows = n => wb.Sheets[n] ? window.XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }).slice(1) : null;
    const les = rows('Lesen');
    if (les) les.forEach(r => { const i = Number(r[0]) - 1; if (i >= 0 && i < H.CH.length) { if (r[2] !== '' && r[2] != null) nd.set.pages[i] = Number(r[2]) || nd.set.pages[i]; nd.r1[i] = Number(r[3]) || 0; nd.r2[i] = r[4] === '' || r[4] == null ? null : Number(r[4]) || 0; } });
    const lz = rows('Lernzeit');
    if (lz) nd.time = lz.filter(r => r[0] && Number(r[1]) > 0).map(r => ({ d: typeof r[0] === 'number' ? iso(new Date(Math.round((r[0] - 25569) * 864e5))) : String(r[0]).slice(0, 10), m: Number(r[1]) }));
    if (!(await confirmDlg('Stand aus „' + esc(f.name) + '“ übernehmen? Dein jetziger Stand wird vorher als Sicherung auf dem Gerät abgelegt und dann ersetzt.', 'Übernehmen'))) return;
    if (N && N.backupDb) { S.flush(); N.backupDb('before-import-' + today().replace(/-/g, '') + '.json'); }
    else try { localStorage.setItem('hu-before-import', JSON.stringify(D)); } catch (e) { }
    D = fill(nd); save(); S.flush(); FK.toast('Import fertig'); render(true);
  }

  // ================================================================== start
  if (N && N.movedInfo) { try { const m = JSON.parse(N.movedInfo() || '{}'); if (m.what) { setTimeout(() => window.__dialog('<h3>Neues Handy?</h3><p>Daten, die mit dem Schlüssel des alten Handys verschlüsselt waren, konnten hier nicht gelesen werden. Sie liegen unverändert in einem eigenen Ordner der App; SR_Hunting startet leer. Bring deinen Stand mit dem Excel-Import herüber.</p>', [{ t: 'Verstanden', v: 1 }]).then(() => N.movedSeen && N.movedSeen()), 600); } } catch (e) { } }
  setInterval(() => { if (D.timer && cur().s === 'lese' && !document.querySelector('.fkover')) render(); }, 30000);
  window.__hu = { D: () => D, V, go, up, render, ACT, sollInfo, today, setNow: f => { window.__huNow = f; } };
  render(true);
})();
