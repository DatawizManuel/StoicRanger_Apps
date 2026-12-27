/* Stoic Ranger — photo analysis: score a shot target, read a hand-filled datasheet. */
'use strict';
(() => {
const { $, $$, esc, fx, num } = RB;

/**
 * Photo editor. kind 'target': photo of a real target (radius linear in mm).
 * kind 'sheet': photo of the printed sheet (radius linear in schematic ring units).
 * ctx: the sheet whose target geometry (preset, d10, w, bd) is used.
 */
function Editor(host, kind, ctx) {
  const tgt = () => RB.tgtOf(ctx);
  const E = { img: null, W: 0, H: 0, cal: { cx: null, cy: null, rpx: null, k: 1 }, hits: [], sel: -1, addAlways: false, mode: 'center', zoom: 1, busy: false, kind, ctx, onchange: null };
  host.innerHTML = `
    <div class="row tight">
      <button class="btn sm" data-m="center" type="button">1 · Centre</button>
      <button class="btn sm" data-m="ring" type="button">2 · Ring edge</button>
      <label class="inl">ring <select data-k>${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(k => `<option ${k === 1 ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <button class="btn sm" data-m="hits" type="button">3 · Hits</button>
      <label class="inl">zoom <select data-z><option value="1">1×</option><option value="2">2×</option><option value="3">3×</option><option value="4">4×</option></select></label>
      <label class="inl"><input type="checkbox" data-add>Every tap adds a hole</label>
    </div>
    <div class="edsel" data-sel hidden>
      <span data-seltxt></span>
      <button class="btn sm" type="button" data-act="more">+ Another shot here</button>
      <button class="btn sm" type="button" data-act="less">− One shot less</button>
      <button class="btn sm warn" type="button" data-act="del">Remove hole</button>
      <button class="btn sm" type="button" data-act="done">Done</button>
    </div>
    <div class="edbox"><div class="edempty">No photo yet.</div><canvas hidden aria-label="Photo with overlay; tap to place"></canvas></div>
    <div class="msg" data-msg></div>`;
  const cv = $('canvas', host), cx2 = cv.getContext('2d'), empty = $('.edempty', host), msgEl = $('[data-msg]', host);
  const msg = (t, err) => { msgEl.textContent = t || ''; msgEl.classList.toggle('err', !!err); };
  $$('[data-m]', host).forEach(b => b.onclick = () => { E.mode = b.dataset.m; paint(); });
  $('[data-k]', host).onchange = e => { E.cal.k = +e.target.value; E.redraw(); };
  $('[data-z]', host).onchange = e => { E.zoom = +e.target.value; E.redraw(); };
  $('[data-add]', host).onchange = e => { E.addAlways = e.target.checked; if (E.addAlways) E.sel = -1; E.redraw(); };
  const selBox = $('[data-sel]', host);
  const changed = () => { E.redraw(); if (E.onchange) E.onchange(); };
  $$('[data-act]', host).forEach(b => b.onclick = () => {
    const h = E.hits[E.sel]; if (!h) { E.sel = -1; changed(); return; }
    const a = b.dataset.act;
    if (a === 'more') h.n = (h.n || 1) + 1;
    else if (a === 'less') { if ((h.n || 1) > 1) h.n--; else { E.hits.splice(E.sel, 1); E.sel = -1; } }
    else if (a === 'del') { E.hits.splice(E.sel, 1); E.sel = -1; }
    else E.sel = -1;
    changed();
  });
  const paint = () => $$('[data-m]', host).forEach(b => b.classList.toggle('on', b.dataset.m === E.mode));
  paint();

  E.calibrated = () => E.cal.cx != null && E.cal.rpx > 0;
  E.toMm = (px, py) => { const t = tgt(), dx = px - E.cal.cx, dy = E.cal.cy - py, d = Math.hypot(dx, dy); if (!d) return { x: 0, y: 0 };
    const rmm = kind === 'target' ? d * RB.ringR(E.cal.k, t) / E.cal.rpx : RB.fToMm(d / E.cal.rpx * (11 - E.cal.k), t);
    return { x: dx / d * rmm, y: dy / d * rmm }; };
  E.ringPx = k => kind === 'target' ? RB.ringR(k, tgt()) * E.cal.rpx / RB.ringR(E.cal.k, tgt()) : (11 - k) / (11 - E.cal.k) * E.cal.rpx;
  E.holePx = () => { if (!E.calibrated()) return 6; const bd = num(ctx.bd) || 6.7;
    return kind === 'target' ? Math.max(3, bd / 2 * E.cal.rpx / RB.ringR(E.cal.k, tgt())) : Math.max(4, E.cal.rpx * .03); };
  E.setK = k => { E.cal.k = k; $('[data-k]', host).value = k; };

  E.load = (src, done) => { const im = new Image(); im.onload = () => {
      const m = 1600, s = Math.min(1, m / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); E.img = c; E.W = c.width; E.H = c.height;
      E.cal = { cx: null, cy: null, rpx: null, k: +$('[data-k]', host).value }; E.hits = []; E.sel = -1; E.mode = 'center'; paint();
      msg(kind === 'target' ? 'Photo loaded. Auto-detect, or tap the target centre.' : 'Photo loaded.'); E.redraw(); done && done(); };
    im.onerror = () => msg('This file could not be opened as an image. Try a JPEG or PNG.', true); im.src = src; };

  E.redraw = () => {
    if (!E.img) { cv.hidden = true; empty.hidden = false; return; }
    cv.hidden = false; empty.hidden = true;
    const bw = $('.edbox', host).clientWidth || 340;
    cv.width = E.W; cv.height = E.H; cv.style.width = (bw * E.zoom) + 'px'; cv.style.height = (bw * E.zoom * E.H / E.W) + 'px';
    cx2.drawImage(E.img, 0, 0);
    const lw = Math.max(1.5, E.W / 700);
    if (E.cal.cx != null) {
      cx2.strokeStyle = '#e0b84a'; cx2.lineWidth = lw;
      cx2.beginPath(); cx2.moveTo(E.cal.cx - 14 * lw, E.cal.cy); cx2.lineTo(E.cal.cx + 14 * lw, E.cal.cy); cx2.moveTo(E.cal.cx, E.cal.cy - 14 * lw); cx2.lineTo(E.cal.cx, E.cal.cy + 14 * lw); cx2.stroke();
      if (E.cal.rpx) { for (let k = 1; k <= 10; k++) { cx2.beginPath(); cx2.setLineDash(k === E.cal.k ? [] : [6 * lw, 4 * lw]); cx2.globalAlpha = k === E.cal.k ? 1 : .75;
          cx2.strokeStyle = k === E.cal.k ? '#e0b84a' : '#3fa9f5'; cx2.arc(E.cal.cx, E.cal.cy, E.ringPx(k), 0, Math.PI * 2); cx2.stroke(); }
        cx2.setLineDash([]); cx2.globalAlpha = 1; }
    }
    const hr = E.holePx(); let shot = 0;
    E.hits.forEach((h, i) => { const n = h.n || 1, sel = i === E.sel, c = sel ? '#e0b84a' : '#ff2d55';
      cx2.beginPath(); cx2.strokeStyle = c; cx2.lineWidth = lw * (sel ? 2.2 : 1.3); cx2.arc(h.px, h.py, hr * 1.6, 0, Math.PI * 2); cx2.stroke();
      if (n > 1) { cx2.beginPath(); cx2.lineWidth = lw; cx2.arc(h.px, h.py, hr * 2.1, 0, Math.PI * 2); cx2.stroke(); }
      cx2.beginPath(); cx2.fillStyle = c; cx2.arc(h.px, h.py, Math.max(1.2, lw * .8), 0, Math.PI * 2); cx2.fill();
      cx2.font = `600 ${Math.max(12, 10 * lw)}px "JetBrains Mono", monospace`;
      const lab = n > 1 ? `${shot + 1}-${shot + n} ×${n}` : String(shot + 1); shot += n;
      cx2.fillText(lab, h.px + hr * 2.2, h.py - hr * 1.6);
      if (E.calibrated()) { const m = E.toMm(h.px, h.py); cx2.fillText(RB.scoreOf(m.x, m.y, tgt(), num(ctx.bd) || 0), h.px + hr * 2.2, h.py + hr * 1.6 + 10 * lw); } });
    const sh = E.hits[E.sel];
    selBox.hidden = !sh;
    if (sh) { const k = sh.n || 1; $('[data-seltxt]', host).textContent = `Hole ${E.sel + 1}: ${k} shot${k > 1 ? 's' : ''}. Drag to move.`;
      $('[data-act="less"]', host).textContent = k > 1 ? '− One shot less' : '− Remove this shot'; }
  };
  /* Taps: centre and ring edge in steps 1-2. In step 3 a tap on an empty spot adds a hole (also right next to another
     one), a tap on a marker's own hole selects it (bar above: another shot here, one less, remove), a long press on a
     marker adds another shot through the same hole, dragging a marker moves it. (Remark #29, 1.6.0) */
  const at = e => { const r = cv.getBoundingClientRect(); return { px: (e.clientX - r.left) * E.W / r.width, py: (e.clientY - r.top) * E.H / r.height, css: E.W / r.width }; };
  E.pick = (px, py, css) => { if (E.addAlways) return -1; const tol = Math.max(E.holePx() * 1.15, 9 * (css || 1)); let j = -1, best = tol;
    E.hits.forEach((h, i) => { const d = Math.hypot(h.px - px, h.py - py); if (d < best) { best = d; j = i; } }); return j; };
  let drag = null;
  const endPress = () => { if (drag && drag.timer) clearTimeout(drag.timer); };
  cv.addEventListener('pointerdown', e => {
    if (!E.img || E.mode !== 'hits' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = at(e), j = E.pick(p.px, p.py, p.css); if (j < 0) return;
    drag = { j, x0: e.clientX, y0: e.clientY, moved: false, long: false, id: e.pointerId };
    drag.timer = setTimeout(() => { if (!drag || drag.moved) return; drag.long = true; const h = E.hits[drag.j]; h.n = (h.n || 1) + 1; E.sel = drag.j;
      try { if (navigator.vibrate) navigator.vibrate(30); } catch (x) { } msg(`Another shot through hole ${drag.j + 1} (now ×${h.n}).`); changed(); }, 550);
    try { cv.setPointerCapture(e.pointerId); } catch (x) { }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 7) { drag.moved = true; endPress(); }
    if (drag.moved && !drag.long) { const p = at(e), h = E.hits[drag.j]; h.px = Math.max(0, Math.min(E.W, p.px)); h.py = Math.max(0, Math.min(E.H, p.py)); E.redraw(); }
  });
  cv.addEventListener('touchmove', e => { if (drag && drag.moved) e.preventDefault(); }, { passive: false });
  cv.addEventListener('pointercancel', () => { endPress(); drag = null; });
  cv.addEventListener('pointerup', e => {
    if (!E.img) return; const p = at(e), px = p.px, py = p.py;
    if (drag) { const d = drag; endPress(); drag = null;
      if (d.long) return;
      if (d.moved) { E.sel = -1; changed(); return; }
      E.sel = E.sel === d.j ? -1 : d.j; changed(); return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (E.mode === 'center') { E.cal.cx = px; E.cal.cy = py; E.mode = 'ring'; paint(); msg(`Now tap the outer edge of ring ${E.cal.k} (change the ring number if that edge isn't visible).`); }
    else if (E.mode === 'ring') { if (E.cal.cx == null) { msg('Tap the centre first.', true); return; } E.cal.rpx = Math.hypot(px - E.cal.cx, py - E.cal.cy); E.mode = 'hits'; paint();
      msg(kind === 'target' ? 'Check the overlay rings match the target. Then find holes, or tap each hole.' : 'Check the rings line up. Tap marks to add, tap a marker to change or remove it.'); }
    else if (E.sel >= 0) { E.sel = -1; }   // a tap beside a selected marker only ends the selection
    else { E.hits.push({ px, py, n: 1 }); }
    changed();
  });
  E.msg = msg;
  E.count = () => E.hits.reduce((a, h) => a + (h.n || 1), 0);
  E.setHits = L => { E.hits = L.map(h => ({ px: h.px, py: h.py, n: h.n || 1 })); E.sel = -1; };
  // a hole with n shots gives n hits at the same spot (the data keeps one row per shot, as before)
  E.mm = () => { const out = []; E.hits.forEach(h => { const m = E.toMm(h.px, h.py), v = { x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10 };
    for (let i = 0; i < (h.n || 1); i++) out.push({ x: v.x, y: v.y }); }); return out; };
  return E;
}

/* ---------- on-device hole finder (js/holes.js) ---------- */
function findHoles(E) {
  const d = E.img.getContext('2d').getImageData(0, 0, E.W, E.H).data;
  const lo = kind => kind === 'target' ? 11 - (RB.tgtOf(E.ctx).rings || 10) : 1;
  return RB.holeFinder(d, E.W, E.H, { cx: E.cal.cx, cy: E.cal.cy, h: E.holePx(), lim: E.ringPx(lo(E.kind)) * 1.04 }).holes;
}
function snap(E, pts) {
  let local = []; try { local = findHoles(E); } catch (e) { return pts; }
  const tol = E.holePx() * 4;
  return pts.map(p => { let best = null, bd = tol; local.forEach(l => { const d = Math.hypot(l.px - p.px, l.py - p.py); if (d < bd) { bd = d; best = l; } }); return best ? { px: best.px, py: best.py } : p; });
}
function demoPhoto(ctx) {
  const t = RB.tgtOf(ctx), N = 1400, c = document.createElement('canvas'); c.width = c.height = N; const x = c.getContext('2d');
  const R1 = RB.ringR(1, t), s = 600 / R1, cx = 712, cy = 690;
  const gr = x.createLinearGradient(0, 0, N, N); gr.addColorStop(0, '#f2efe6'); gr.addColorStop(1, '#dcd8cc'); x.fillStyle = gr; x.fillRect(0, 0, N, N);
  x.fillStyle = '#111'; x.beginPath(); x.arc(cx, cy, RB.ringR(5, t) * s, 0, 7); x.fill();
  for (let k = 1; k <= 10; k++) { x.beginPath(); x.lineWidth = 2.2; x.strokeStyle = k >= 5 ? '#e9e6dc' : '#111'; x.arc(cx, cy, RB.ringR(k, t) * s, 0, 7); x.stroke(); }
  x.font = `600 ${Math.round(t.w * .75 * s)}px sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (let k = 1; k <= 8; k++) { const r = (RB.ringR(k, t) - t.w / 2) * s; x.fillStyle = k >= 5 ? '#e9e6dc' : '#111'; [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => x.fillText(k, cx + a * r, cy + b * r)); }
  const hb = (num(ctx.bd) || 6.7) / 2 * s; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) { const hx = cx + (.5 * t.w + (rnd() - .5) * 1.6 * t.w) * s, hy = cy + (.8 * t.w + (rnd() - .5) * 1.6 * t.w) * s;
    const inBlack = Math.hypot(hx - cx, hy - cy) < RB.ringR(5, t) * s; x.fillStyle = inBlack ? '#bdb9ae' : '#2a2620'; x.beginPath(); x.arc(hx, hy, hb, 0, 7); x.fill(); }
  const im = x.getImageData(0, 0, N, N), d = im.data; for (let i = 0; i < d.length; i += 4) { const n = (rnd() - .5) * 18; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(im, 0, 0);
  return c.toDataURL('image/jpeg', .9);
}

/** Wire a photo input (camera or gallery) to an editor. */
function photoButtons(prefix) {
  return `<span class="btn pri file">Take photo<input type="file" accept="image/*" capture="environment" id="${prefix}Cam"></span>
    <span class="btn file">Choose photo<input type="file" accept="image/*" id="${prefix}Pick"></span>`;
}
function wire(input, E, after) {
  input.addEventListener('change', () => { const f = input.files && input.files[0]; if (!f) return; const u = URL.createObjectURL(f); E.load(u, () => { URL.revokeObjectURL(u); after && after(); }); input.value = ''; });
}

/** Target sheet to send results to: the one in ?sheet=, else a new one. */
function targetSheet(q) {
  const s = q.sheet && RB.sheetById(q.sheet);
  return s || null;
}
function commit(sheet, isNew) {
  if (isNew) RB.db.sheets.push(sheet);
  RB.save(true);
}

RB.views.analyse = {
  render(el, [mode], q) {
    if (mode === 'target') return targetView(el, q);
    if (mode === 'scan') return scanView(el, q);
    if (mode === 'dope') return RB.dopeView(el, q);
    RB.header('Analyse');
    el.innerHTML = `
      <a class="choice" href="#/analyse/target"><div class="ic">◎</div><div><h3>Score a shot target</h3><p>Photograph the target. Holes are found on the phone (or by Claude), scored to the bullet edge, and group size, MPI and the correction are calculated.</p></div></a>
      <a class="choice" href="#/analyse/scan"><div class="ic">▤</div><div><h3>Read a filled-in datasheet</h3><p>Photograph a printed sheet you filled in by hand. Claude reads the fields, the shot table and the marked hits into a new datasheet for you to check.</p></div></a>
      <a class="choice" href="#/analyse/dope"><div class="ic">⌖</div><div><h3>Dope cards</h3><p>Pick a gun and an ammunition: elevation and wind holds by distance, from your measured V0, the BC and the weather on your sheets, trued with your long-range groups. Print as A6, A5 or A4.</p></div></a>
      <div class="card"><h3>Blank datasheets</h3><p class="note">Print A4 sheets to take to the range.</p><div class="row"><button class="btn" id="aBlank">Print blank sheet</button></div></div>`;
    $('#aBlank').onclick = () => RB.printBlank(1);
  },
};

function targetView(el, q) {
  const U = RB.U, L = U.label('len'), A = U.label('ang');
  const existing = targetSheet(q);
  const ctx = existing || RB.newSheet();
  RB.header('Score a target', { back: true });
  el.innerHTML = `
    ${existing ? `<div class="msg">Hits will go to the sheet of ${esc(RB.fmtDate(existing.date))}${existing.no ? ' · ' + esc(existing.no) : ''}.</div>` : ''}
    <div class="card"><div class="fg">
      <label class="s6"><span>Target</span><select id="tP">${Object.entries(RB.PRESETS).map(([k, p]) => `<option value="${k}" ${ctx.preset === k || (k === 'custom' && !RB.target(ctx.preset)) ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
      <label class="s2"><span>Bullet Ø ${L}</span><input id="tBd" type="number" step="any" inputmode="decimal" value="${esc(U.inp('len', ctx.bd))}"></label>
      <label class="s2"><span>10-ring Ø ${L}</span><input id="tD" type="number" step="any" value="${esc(U.inp('len', ctx.d10))}"></label>
      <label class="s2"><span>Ring width ${L}</span><input id="tW" type="number" step="any" value="${esc(U.inp('len', ctx.w))}"></label>
      <label class="s3"><span>Distance ${U.label('dist')}</span><input id="tDist" type="number" step="any" inputmode="decimal" value="${esc(U.inp('dist', ctx.dist))}"></label>
      <label class="s3"><span>Shots fired</span><input id="tShots" type="number" min="0" step="1" inputmode="numeric" placeholder="e.g. 10" value="${esc(existing && ctx.rounds ? ctx.rounds : '')}"></label>
    </div></div>
    <ol class="steps"><li>Photograph the target straight on, filling the frame, in even light.</li><li>Auto-detect, or tap the centre and then the outer edge of a ring you can see.</li><li>Tap to add a missed hole (zoom in, or tick "Every tap adds a hole", for touching holes). Tap a marker to change it: another shot through the same hole, one less, or remove; drag it to move it; a long press also adds another shot there. Then send the hits to the sheet.</li></ol>
    <div class="row">${photoButtons('t')}<button class="btn" id="tDemo">Demo photo</button></div>
    <div id="tEd"></div>
    <div class="row">
      <button class="btn" id="tLocal">Find holes on phone</button>
      <button class="btn" id="tAuto">Auto-detect with Claude</button>
      <button class="btn warn" id="tClr">Clear marks</button>
    </div>
    <div class="row"><button class="btn pri wide" id="tSend">Send hits to ${existing ? 'the sheet' : 'a new sheet'}</button></div>
    <div class="msg" id="tCount" hidden></div>
    <div class="card" id="tRes" hidden></div>`;
  const E = Editor($('#tEd'), 'target', ctx);
  const sync = () => {
    ctx.preset = $('#tP').value; const p = RB.PRESETS[ctx.preset] || {};
    if (p.d10) { ctx.d10 = String(p.d10); ctx.w = String(p.w); $('#tD').value = U.inp('len', ctx.d10); $('#tW').value = U.inp('len', ctx.w); }
    else { ctx.d10 = U.store('len', $('#tD').value); ctx.w = U.store('len', $('#tW').value); }
    $('#tD').disabled = $('#tW').disabled = ctx.preset !== 'custom';
    ctx.bd = U.store('len', $('#tBd').value); ctx.dist = U.store('dist', $('#tDist').value); E.redraw(); preview();
  };
  ['#tP', '#tBd', '#tD', '#tW', '#tDist'].forEach(s => $(s).addEventListener('change', sync));
  $('#tShots').addEventListener('input', () => preview());
  $('#tD').disabled = $('#tW').disabled = !!RB.target(ctx.preset);
  wire($('#tCam'), E); wire($('#tPick'), E);
  $('#tDemo').onclick = () => E.load(demoPhoto(ctx), () => E.msg('Demo photo. Auto-detect, or tap the centre, then the ring 1 edge, then "Find holes on phone".'));
  const shotsFired = () => { const v = parseInt($('#tShots').value, 10); return v > 0 ? v : 0; };
  const countLine = () => {
    const el = $('#tCount'), want = shotsFired(), got = E.count();
    if (!want || !E.img) { el.hidden = true; return; }
    el.hidden = false; el.classList.toggle('err', got !== want);
    el.textContent = got === want ? `${got} of ${want} shots marked.`
      : got < want ? `${got} of ${want} shots marked: ${want - got} missing. If a shot went through a hole that is already marked, tap that marker and use "+ Another shot here".`
      : `${got} shots marked but only ${want} fired: ${got - want} too many. Tap a false marker and remove it, or correct "Shots fired".`;
  };
  const preview = () => {
    countLine();
    const box = $('#tRes'); if (!E.calibrated() || !E.hits.length) { box.hidden = true; return; }
    const st = RB.sheetStats(Object.assign({}, ctx, { hits: E.mm() }));
    box.hidden = false;
    box.innerHTML = `<div class="kv3"><div><div class="l">Shots · total</div><div class="v">${st.n} · ${st.total}</div></div><div><div class="l">Group ES</div><div class="v">${st.n > 1 ? U.num('len', st.es, U.imperial() ? 2 : 0) + `<small> ${L}</small>` : '–'}${st.esM != null ? `<small> · ${U.num('ang', st.esM)} ${A}</small>` : ''}</div></div><div><div class="l">Correction</div><div class="v">${st.corrE != null ? RB.corrText(st) + `<small> ${A}</small>` : '<small>set distance</small>'}</div></div></div>`;
  };
  E.onchange = preview;
  $('#tLocal').onclick = () => {
    if (!E.img) { E.msg('Load a photo first.', true); return; }
    if (!E.calibrated()) { E.msg('Set the centre and a ring edge first. The hole size comes from the bullet Ø and the ring scale.', true); return; }
    E.msg('Searching …'); setTimeout(() => { const f = findHoles(E); E.setHits(f); E.redraw(); preview();
      E.msg(f.length ? `Found ${f.length} hole candidates. Remove false ones and tap any that were missed.` : 'No holes found. Tap them by hand, or try a sharper, closer photo.'); }, 30);
  };
  $('#tAuto').onclick = async () => {
    if (!E.img) { E.msg('Load a photo first.', true); return; }
    if (!RB.claude.ready()) { E.msg('Claude needs your Anthropic API key (More › Claude). The on-phone finder works without it.', true); return; }
    E.msg('Claude is looking at the target …'); $('#tAuto').disabled = true;
    try {
      const img = await RB.claude.jpeg(E.img), t = RB.tgtOf(ctx);
      const prompt = `You are measuring a photographed shooting target. The image is ${img.w} x ${img.h} pixels; x grows to the right, y grows downward, origin top-left.
It is a ${t.rings == 1 ? 'single steel plate or round aiming disc (treat its edge as ring 10)' : `ring target with scoring rings ${11 - t.rings} (outermost) to 10 (centre)`}. Expected geometry: 10-ring diameter ${t.d10} mm, each further ring ${t.w} mm wider in radius. Bullet diameter about ${ctx.bd || 6.7} mm.
Find: (1) the pixel centre of the rings; (2) the outermost ring whose outer edge is clearly visible all round, with its score and its radius in pixels; (3) every bullet hole (paper tears or punched holes, including ones in the dark aiming area; ignore printed numbers, staples, pasters/patches already covering old holes, and the edge of the paper).
Reply with JSON only: {"center":{"x":0,"y":0},"ring":{"score":1,"radius_px":0},"holes":[{"x":0,"y":0}],"note":"one short sentence on confidence"}`;
      const r = await RB.claude.json(prompt, img);
      const k = 1 / img.scale;
      if (r.center && r.ring && r.ring.radius_px > 0) { E.cal.cx = r.center.x * k; E.cal.cy = r.center.y * k; E.setK(Math.min(10, Math.max(11 - t.rings, Math.round(+r.ring.score) || 1))); E.cal.rpx = r.ring.radius_px * k; }
      E.setHits((r.holes || []).filter(h => isFinite(+h.x) && isFinite(+h.y)).map(h => ({ px: h.x * k, py: h.y * k })));
      if (E.calibrated()) E.setHits(snap(E, E.hits));
      E.mode = 'hits'; E.redraw(); preview();
      E.msg(`Claude found ${E.hits.length} holes${r.note ? ': ' + r.note : '.'} Check the rings and markers, fix anything off, then send to the sheet.`);
    } catch (err) { E.msg(err.message + ' Use the manual steps instead.', true); }
    $('#tAuto').disabled = false;
  };
  RB.armed($('#tClr'), () => { E.setHits([]); E.redraw(); preview(); });
  $('#tSend').onclick = () => {
    if (!E.calibrated()) { E.msg('Set the centre and a ring edge first, so positions can be measured.', true); return; }
    if (!E.hits.length) { E.msg('No hits marked yet.', true); return; }
    ctx.hits = E.mm();
    const want = shotsFired();
    if (want) ctx.rounds = String(Math.max(want, ctx.hits.length)); else if (!ctx.rounds) ctx.rounds = String(ctx.hits.length);
    commit(ctx, !existing);
    RB.toast(`${ctx.hits.length} hits saved to the sheet.`);
    if (existing) history.back(); else RB.go(`#/sheet/${encodeURIComponent(ctx.id)}/hits`, true);
  };
}

function scanView(el, q) {
  const existing = targetSheet(q);
  const ctx = existing ? RB.clone(existing) : RB.newSheet();
  RB.header('Read a datasheet', { back: true });
  el.innerHTML = `
    <ol class="steps"><li>Print the blank sheet, fill it in by hand, and mark each hit on the printed target with a dot or cross.</li><li>Photograph the whole page flat and straight on, all four edges visible.</li><li>Read it with Claude: fields, shot table and marked hits come into a datasheet for you to check.</li><li>To place hits yourself, tap the target centre and the ring 1 edge on the photo, then tap the marks.</li></ol>
    <div class="row">${photoButtons('s')}</div>
    <div class="row"><button class="btn pri" id="sRead" disabled>Read with Claude</button><button class="btn" id="sManual" disabled>Use my marks only</button></div>
    <div class="msg" id="sMsg"></div>
    <div id="sEd"></div>`;
  const E = Editor($('#sEd'), 'sheet', ctx);
  const ready = () => { $('#sRead').disabled = !E.img; $('#sManual').disabled = !E.img;
    $('#sMsg').textContent = RB.claude.ready() ? 'Photo loaded. Read it with Claude, or calibrate below and tap the marks yourself.' : 'Photo loaded. To read the handwriting, add your Anthropic API key under More › Claude. Without it, calibrate below and tap the marks yourself; type the fields on the sheet.'; };
  wire($('#sCam'), E, ready); wire($('#sPick'), E, ready);
  $('#sManual').onclick = () => {
    if (!E.calibrated() || !E.hits.length) { E.msg('Tap the target centre, then the ring 1 edge, then each mark.', true); return; }
    ctx.hits = E.mm(); finish([], 0);
  };
  const finish = (unmatched, n) => {
    if (existing) Object.assign(existing, ctx); else RB.db.sheets.push(ctx);
    RB.save(true);
    RB.toast(`Read ${n} fields and ${ctx.hits.length} hits. Please check them.`);
    RB.go(`#/sheet/${encodeURIComponent(ctx.id)}`, true);
  };
  $('#sRead').onclick = async () => {
    if (!RB.claude.ready()) { $('#sMsg').textContent = 'Add your Anthropic API key under More › Claude first.'; $('#sMsg').classList.add('err'); return; }
    const m = $('#sMsg'); m.classList.remove('err'); m.textContent = 'Claude is reading the sheet …'; $('#sRead').disabled = true;
    const ul = RB.U.label;
    const fields = `no (sheet no.), date (as YYYY-MM-DD), time (HH:MM), series, purpose ("training" | "test" | "competition" | the text written next to "Other" | null, from the purpose tick boxes), discipline, position, rounds (rounds fired), gun, barrel, optic, caliber, ammo, bullet (${ul('mass')}), v0 (${ul('vel')}), v0sd (${ul('vel')}), zero (${ul('dist')}), dialE (${ul('ang')}), dialW (${ul('ang')}), range, coords, elev (${ul('alt')} ASL), dist (${ul('dist')}), setting ("indoor" | "outdoor" | null, from the In/Out tick boxes), temp (${ul('temp')}), hum (%), press (${ul('press')}), wind, light, target_name, d10 (10-ring diameter ${ul('len')}), w (ring width ${ul('len')}), bd (bullet diameter ${ul('len')}), remarks`;
    const prompt = `This is a photo of a printed, hand-filled "Training Datasheet" for long-range shooting (A4 portrait). Read the handwriting.
Sections: header box (Sheet no., Date, Time, Series), a row (Purpose, Discipline, Position / support, Rounds fired; older prints start it with a Shooter box: ignore it), "1 Gun & ammunition" (older prints: "1 Rifle & ammunition"), "2 Range & conditions", "3 Target & hits" (a printed ring target on the left and a shot table Shot/Ring/X mm/Y mm on the right), "4 Remarks".
The printed target is schematic with equal ring widths: the outer edge of ring k lies at radius (11 - k) units from the centre, so the 10-ring edge is at radius 1 and the ring-1 edge at radius 10. Four small black squares sit at (±11.1, ±11.1) units; they fix the scale even if fewer rings are printed (then the rings are drawn larger). Printed ring numbers sit midway in each ring on the axes.
For every hand-drawn hit mark on the target (dot, cross, circle), estimate its centre as x,y in those units: x to the right, y UP, measured from the target centre. Ignore printed numbers and lines.
Reply with JSON only:
{"fields":{ ${fields.split(', ').map(f => `"${f.split(' ')[0]}":null`).join(',')} },
 "marks":[{"x":0,"y":0}],
 "table":[{"shot":1,"ring":null,"x_mm":null,"y_mm":null}],
 "note":"one short sentence on anything unreadable"}
Field meanings: ${fields}. Use strings for text and numbers for numeric fields; null where a field is empty or unreadable. ${RB.U.imperial() ? 'The sheet was printed in imperial units (bullet gr, V0 fps, zero/distance yd, dialed MOA, elevation ft, °F, inHg, hit X/Y and bullet Ø in inches): give numbers in those units as written.' : 'Numbers in metric as written.'}`;
    try {
      const r = await RB.claude.json(prompt, await RB.claude.jpeg(E.img, 2000), { effort: 'high' });
      const F = r.fields || {}; let n = 0;
      // text read from the sheet replaces the carried-over defaults; database links are re-made by name below
      if (F.gun) { ctx.weaponId = ''; ctx.barrelId = ''; }
      if (F.ammo) ctx.munitionId = '';
      RB.SHEET_KEYS.forEach(k => { if (k === 'preset' || k === 'purpose' || k === 'setting') return; if (F[k] != null && F[k] !== '') { const u = RB.SHEET_UNITS[k]; ctx[k] = u ? RB.U.store(u, F[k]) : String(F[k]); n++; } });
      if (F.purpose) { const pv = String(F.purpose).trim().toLowerCase(), pp = RB.purposes().find(p => p.id === pv || p.name.toLowerCase() === pv || p.name.toLowerCase().startsWith(pv)); if (pp) { ctx.purpose = pp.id; n++; } }
      if (F.setting === 'indoor' || F.setting === 'outdoor') { ctx.setting = F.setting; n++; }
      if (F.d10 != null || F.w != null) { const p = Object.entries(RB.PRESETS).find(([, v]) => v.d10 === +ctx.d10 && v.w === +ctx.w); ctx.preset = p ? p[0] : 'custom'; }
      else if (F.target_name) { const tn = String(F.target_name).toLowerCase(), hit = (RB.db.targets || []).find(x => tn.includes(String(x.name).toLowerCase())) || (/300/.test(tn) ? RB.target('T-ISSF300') : /50/.test(tn) ? RB.target('T-ISSF50') : null);
        if (hit) Object.assign(ctx, { preset: hit.id, d10: String(hit.d10), w: String(hit.w) }); }
      const t = RB.tgtOf(ctx), z = RB.tZoom(t);
      let hits = (r.marks || []).filter(p => isFinite(+p.x) && isFinite(+p.y)).map(p => { const f = Math.hypot(+p.x, +p.y), rm = RB.fToMm(f / z, t); return f ? { x: Math.round(+p.x / f * rm), y: Math.round(+p.y / f * rm) } : { x: 0, y: 0 }; });
      const tab = (r.table || []).filter(row => isFinite(parseFloat(row.x_mm)) && isFinite(parseFloat(row.y_mm)));
      if (tab.length >= hits.length && tab.length) hits = tab.map(row => ({ x: RB.U.to('len', parseFloat(row.x_mm)), y: RB.U.to('len', parseFloat(row.y_mm)) }));
      if (E.calibrated() && E.hits.length) hits = E.mm();   // the user's own marks win
      ctx.hits = hits;
      if (ctx.weaponId === '' && ctx.gun) delete ctx.weaponId;
      RB.autoLink(ctx);
      ctx.source = { kind: 'photo', read: 'claude', note: r.note || '' };
      finish([], n);
    } catch (err) { m.classList.add('err'); m.textContent = err.message; }
    $('#sRead').disabled = false;
  };
}
})();
