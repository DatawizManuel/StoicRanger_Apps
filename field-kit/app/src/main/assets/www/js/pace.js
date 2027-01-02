/* SR Field Kit 0.13.0 — Pace count (remark #38, Manuel 2027-01-02).
   Pace number = paces per 100 m, one pace = every second step (Manuel counts his right foot).
   A pace number belongs to a terrain (slope + ground) and a march tempo. Every run is kept; the number for a terrain
   and tempo is the average of its runs. A new run far from that average (more than 10 % or 2 paces per 100 m) asks
   whether it should count; it is kept either way (use: false = left out of the average).
   Runs come in two ways: typed in (distance, paces), or recorded with GPS (Start … End, then paces and terrain).
   GPS recording runs natively (PaceRec.java, a foreground service, so it keeps going with the screen off) and only
   stores the raw fixes; this file filters them and measures the walked path:
     1. fixes worse than 25 m accuracy are dropped (40 m if nothing better came in),
     2. fixes implying a speed no one reaches at that tempo are dropped (jumps),
     3. a Kalman filter weighted by each fix's accuracy smooths the track (forward, then backward: RTS smoother),
     4. the path is the sum of all legs of the smoothed track (the real zig-zag, not start to end), counting a leg
        only once it is 4 m or longer, so GPS jitter while standing adds nothing.
   On a simulated 500 m zig-zag walk with ± 4-7 m GPS noise this lands within 3 % of the true path (the raw GPS sum is
   about 6 times too long); with slowly drifting, poor GPS it reads up to about 10 % short.
   The distance is horizontal (what a map shows), so the pace number works with map distances.
   db.json key sr-pace = { runs: [{ id, t, m (metres), paces, slope, ground, tempo, src: "gps"|"hand", use,
   track?: [[lat, lon], …] (≤ 300 points, for the outline), q?: { fixes, used, acc } }] }. This phone only (not synced). */
'use strict';
(function () {
  const $ = id => document.getElementById(id);
  const store = window.FKStore, N = window.FKNative && window.FKNative.paceStart ? window.FKNative : null;
  const toast = t => window.FK && FK.toast ? FK.toast(t) : null;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const SLOPES = [['up2', 'Steep uphill'], ['up1', 'Slightly uphill'], ['flat', 'Even'], ['down1', 'Slightly downhill'], ['down2', 'Steep downhill']];
  const GROUNDS = [['road', 'Road, hard surface'], ['track', 'Good track'], ['meadow', 'Meadow, field'], ['rocky', 'Rocky'], ['veg', 'Heavy vegetation'], ['snow', 'Snow']];
  const TEMPOS = [['slow', 'Slow, careful'], ['march', 'Normal march'], ['fast', 'Fast march'], ['run', 'Running']];
  const VMAX = { slow: 2.5, march: 3.5, fast: 4.5, run: 8 };      // m/s; faster jumps between two fixes are GPS errors
  const Q = { slow: 2, march: 3, fast: 3.5, run: 5 };              // m/s, Kalman process noise per tempo
  const lbl = (L, k) => (L.find(x => x[0] === k) || [k, k])[1];
  const terrain = r => lbl(SLOPES, r.slope) + ', ' + lbl(GROUNDS, r.ground).toLowerCase();
  const keyOf = r => r.slope + '|' + r.ground + '|' + r.tempo;

  // ---------- maths (pure, tested in tools/test-pace.mjs) ----------
  const R = 6371008.8, RAD = Math.PI / 180;
  function dist(a, b) {     // metres, haversine
    const dLa = (b[0] - a[0]) * RAD, dLo = (b[1] - a[1]) * RAD;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * RAD) * Math.cos(b[0] * RAD) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  /** fixes: [[t ms, lat, lon, acc m, alt, speed], …] → { m, points, fixes, used, acc, dropped } */
  function measure(fixes, tempo) {
    const vmax = VMAX[tempo] || VMAX.march;
    let lim = 25; if (!fixes.some(f => f[3] > 0 && f[3] <= lim)) lim = 40;
    const good = [];
    for (const f of fixes) {
      if (!(f[3] > 0 && f[3] <= lim) || !isFinite(f[1]) || !isFinite(f[2])) continue;
      const p = good[good.length - 1];
      if (p) { const dt = (f[0] - p[0]) / 1000; if (dt <= 0) continue; const d = dist([p[1], p[2]], [f[1], f[2]]); if (d > vmax * dt + f[3] + p[3]) continue; }
      good.push(f);
    }
    // Kalman filter (constant position, process noise from the tempo), forward pass, then a backward (RTS) pass, so
    // every point is smoothed with the fixes before and after it. Tuned on a simulated zig-zag walk (tools/test-pace.mjs).
    const q = Q[tempo] || Q.march, n = good.length, xs = [], vs = [], xp = [], vp = [];
    let lat = 0, lon = 0, v = -1, t0 = 0;
    for (const f of good) {
      const acc = Math.max(f[3], 1); let pv;
      if (v < 0) { lat = f[1]; lon = f[2]; v = pv = acc * acc; t0 = f[0]; xp.push([lat, lon]); }
      else {
        const dt = (f[0] - t0) / 1000; t0 = f[0];
        pv = v + Math.max(dt, 0) * q * q; xp.push([lat, lon]);
        const k = pv / (pv + acc * acc);
        lat += k * (f[1] - lat); lon += k * (f[2] - lon); v = (1 - k) * pv;
      }
      vp.push(pv); xs.push([lat, lon]); vs.push(v);
    }
    const pts = xs.map(p => p.slice());
    for (let i = n - 2; i >= 0; i--) { const c = vs[i] / vp[i + 1]; pts[i] = [xs[i][0] + c * (pts[i + 1][0] - xp[i + 1][0]), xs[i][1] + c * (pts[i + 1][1] - xp[i + 1][1])]; }
    let m = 0, last = null; const kept = [];
    for (const p of pts) {
      if (!last) { last = p; kept.push(p); continue; }
      const d = dist(last, p);
      if (d >= 4) { m += d; last = p; kept.push(p); }
    }
    if (pts.length > 1 && last !== pts[pts.length - 1]) { m += dist(last, pts[pts.length - 1]); kept.push(pts[pts.length - 1]); }
    const acc = good.length ? good.reduce((s, f) => s + f[3], 0) / good.length : 0;
    return { m, points: kept, fixes: fixes.length, used: good.length, dropped: fixes.length - good.length, acc };
  }
  const paceNo = (paces, m) => m > 0 ? paces * 100 / m : NaN;
  /** Average, spread and counts of the runs that count. */
  function stats(runs) {
    const use = runs.filter(r => r.use !== false), v = use.map(r => paceNo(r.paces, r.m)).filter(isFinite);
    if (!v.length) return { n: 0, all: runs.length, avg: NaN, min: NaN, max: NaN };
    return { n: v.length, all: runs.length, avg: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) };
  }
  /** Too far from the average: more than 10 % or more than 2 paces per 100 m (whichever is larger). */
  function outlier(pn, s) { if (!s.n || !isFinite(pn)) return false; return Math.abs(pn - s.avg) > Math.max(0.1 * s.avg, 2); }
  /** Keep at most n points for the outline (every k-th, always the last). */
  function thin(pts, n) { if (pts.length <= n) return pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); const k = pts.length / n, o = []; for (let i = 0; i < n - 1; i++) o.push(pts[Math.floor(i * k)]); o.push(pts[pts.length - 1]); return o.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]); }
  /** Track outline as SVG (no map tiles): equirectangular, start green dot, end red square. */
  function outline(pts, w = 300, h = 200) {
    if (!pts || pts.length < 2) return '<p class="note">No track to draw.</p>';
    const c = Math.cos(pts[0][0] * RAD), xs = pts.map(p => p[1] * c), ys = pts.map(p => p[0]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const span = Math.max(x1 - x0, y1 - y0) || 1e-6, s = Math.min((w - 20) / ((x1 - x0) || span), (h - 20) / ((y1 - y0) || span));
    const X = x => 10 + (x - x0) * s + ((w - 20) - (x1 - x0) * s) / 2, Y = y => h - 10 - (y - y0) * s - ((h - 20) - (y1 - y0) * s) / 2;
    const d = pts.map((p, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(ys[i]).toFixed(1)).join(' ');
    const mPer = 1 / s * R * RAD, bar = [10, 20, 50, 100, 200, 500, 1000, 2000].find(b => b / mPer >= 40) || 2000;
    const a = pts[0], z = pts[pts.length - 1];
    return `<svg class="pctrack" viewBox="0 0 ${w} ${h}" role="img" aria-label="Outline of the recorded track"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`
      + `<circle cx="${X(a[1] * c).toFixed(1)}" cy="${Y(a[0]).toFixed(1)}" r="4" class="pcstart"/><rect x="${(X(z[1] * c) - 4).toFixed(1)}" y="${(Y(z[0]) - 4).toFixed(1)}" width="8" height="8" class="pcend"/>`
      + `<path d="M10 ${h - 6}h${(bar / mPer).toFixed(1)}" stroke="currentColor" stroke-width="2"/><text x="12" y="${h - 9}" font-size="10" fill="currentColor">${bar} m</text></svg>`;
  }

  // ---------- data ----------
  const data = () => { const d = store.get('sr-pace', null); return d && Array.isArray(d.runs) ? d : { runs: [] }; };
  const save = d => store.set('sr-pace', d);
  const uid = () => 'pc-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function groups() {
    const g = {};
    for (const r of data().runs) (g[keyOf(r)] = g[keyOf(r)] || []).push(r);
    const order = k => { const [s, gr, t] = k.split('|'); return SLOPES.findIndex(x => x[0] === s) * 100 + GROUNDS.findIndex(x => x[0] === gr) * 10 + TEMPOS.findIndex(x => x[0] === t); };
    return Object.keys(g).sort((a, b) => order(a) - order(b)).map(k => ({ key: k, runs: g[k].sort((a, b) => b.t - a.t), s: stats(g[k]) }));
  }
  const f1 = x => isFinite(x) ? (Math.round(x * 10) / 10).toFixed(1) : '–';
  const f0 = x => isFinite(x) ? String(Math.round(x)) : '–';
  const day = t => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

  // ---------- page ----------
  const opts = (L, v) => L.map(x => `<option value="${x[0]}"${x[0] === v ? ' selected' : ''}>${esc(x[1])}</option>`).join('');
  const terrainFields = (id, r) => `<div class="field"><label for="${id}Slope">Slope</label><select id="${id}Slope">${opts(SLOPES, r.slope || 'flat')}</select></div>`
    + `<div class="field"><label for="${id}Ground">Ground</label><select id="${id}Ground">${opts(GROUNDS, r.ground || 'track')}</select></div>`
    + `<div class="field"><label for="${id}Tempo">March tempo</label><select id="${id}Tempo">${opts(TEMPOS, r.tempo || 'march')}</select></div>`;
  let tab = 'rec', open = '', rec = null, timer = 0, pending = null;
  const last = () => { const r = data().runs.slice().sort((a, b) => b.t - a.t)[0]; return r ? { slope: r.slope, ground: r.ground, tempo: r.tempo } : {}; };

  function render() {
    const v = $('v-pace'); if (!v) return;
    v.querySelectorAll('[data-ptab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ptab === tab));
    v.querySelectorAll('[data-ppane]').forEach(p => p.hidden = p.dataset.ppane !== tab);
    if (tab === 'rec') renderRec(); else if (tab === 'hand') renderHand(); else renderList();
  }

  // --- record with GPS ---
  function state() { if (!N) return window.__paceSim ? __paceSim.state() : { rec: false, fixes: [] }; try { return JSON.parse(N.paceTrack(0)) || { rec: false, fixes: [] }; } catch (e) { return { rec: false, fixes: [] }; } }
  function renderRec() {
    const P = $('pcRec'); if (!P) return;
    if (pending) return renderEnd(P);
    const s = state(), L = last();
    clearInterval(timer); timer = 0;
    if (!s.rec && s.fixes && s.fixes.length) {     // ended but not saved yet (app closed in between): finish it first
      pending = { fixes: s.fixes, tempo: s.tempo || 'march', m: measure(s.fixes, s.tempo || 'march'), started: s.started, L };
      return renderEnd(P);
    }
    if (!s.rec) {
      P.innerHTML = `<p>Walk a stretch with GPS, then type the paces you counted. Pick the tempo you will walk at; the slope and ground come at the end.</p>`
        + `<div class="form"><div class="field"><label for="pcRTempo">March tempo</label><select id="pcRTempo">${opts(TEMPOS, L.tempo || 'march')}</select></div></div>`
        + `<div class="actions start"><button type="button" class="button" id="pcStart">Start recording</button></div>`
        + `<p class="note">Recording keeps running with the screen off (Android shows a notification). Start where you start counting and stop where you stop. Stay under open sky for a minute first if you can: the first fixes are the least accurate. Your track stays on this phone.</p>`
        + (N ? '' : '<p class="note bad">GPS recording needs the Android app.</p>')
        + `<p class="note bad" id="pcRMsg" aria-live="polite"></p>`;
      $('pcStart').onclick = start;
      return;
    }
    P.innerHTML = `<div class="pclive"><div><small>Time</small><b id="pcT">0:00</b></div><div><small>Distance</small><b id="pcD">0 m</b></div><div><small>GPS accuracy</small><b id="pcA">–</b></div></div>`
      + `<p class="note" id="pcQ">Waiting for GPS …</p>`
      + `<div class="actions start"><button type="button" class="button" id="pcEnd">End</button><button type="button" class="button ghost" id="pcCancel">Cancel</button></div>`;
    $('pcEnd').onclick = end; $('pcCancel').onclick = cancel;
    const tick = () => {
      const st = state(); if (!st.rec) { clearInterval(timer); timer = 0; return; }
      const fx = st.fixes || [], m = measure(fx, st.tempo || 'march'), secs = Math.max(0, Math.round((Date.now() - (st.started || Date.now())) / 1000));
      if ($('pcT')) $('pcT').textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
      if ($('pcD')) $('pcD').textContent = f0(m.m) + ' m';
      const la = fx.length ? fx[fx.length - 1][3] : 0;
      if ($('pcA')) $('pcA').textContent = la ? '± ' + f0(la) + ' m' : '–';
      if ($('pcQ')) $('pcQ').textContent = fx.length ? m.used + ' of ' + fx.length + ' GPS fixes used' + (la > 15 ? ' · accuracy is poor right now' : '') : 'Waiting for GPS …';
    };
    tick(); timer = setInterval(tick, 1000);
  }
  function start() {
    const tempo = $('pcRTempo').value;
    if (!N) { if (window.__paceSim) { __paceSim.start(tempo); render(); } return; }
    let r = {}; try { r = JSON.parse(N.paceStart(tempo)) || {}; } catch (e) { }
    if (r.ok) { render(); return; }
    const msg = r.msg === 'permission' ? 'Allow location for SR Field Kit, then tap Start again.' : r.msg === 'gps-off' ? 'Turn on location (GPS) in the phone settings, then tap Start again.' : (r.msg || 'GPS recording could not start.');
    if ($('pcRMsg')) $('pcRMsg').textContent = msg;
  }
  function end() {
    const st = N ? (function () { try { return JSON.parse(N.paceStop()) || {}; } catch (e) { return {}; } })() : (window.__paceSim ? __paceSim.stop() : {});
    const fx = st.fixes || [], tempo = st.tempo || 'march', m = measure(fx, tempo);
    pending = { fixes: fx, tempo, m, started: st.started, L: last() };
    clearInterval(timer); timer = 0; render();
  }
  function cancel() {
    if (!confirm_()) return;
    if (N) try { N.paceStop(); N.paceClear(); } catch (e) { } else if (window.__paceSim) __paceSim.stop();
    pending = null; render(); toast('Recording discarded.');
  }
  const confirm_ = () => true;    // a cancelled run is one walk, not data the user typed: no extra question
  function renderEnd(P) {
    const p = pending, m = p.m, ok = m.used >= 2 && m.m > 5;
    P.innerHTML = `<h3 class="m0">Run recorded</h3>` + outline(m.points)
      + `<p class="note">${m.used} of ${m.fixes} GPS fixes used, average accuracy ± ${f0(m.acc)} m. Distance walked along the track: <b>${f0(m.m)} m</b>.${m.acc > 10 ? ' The GPS was not very accurate on this run.' : ''}${ok ? '' : ' Too few GPS fixes to measure this run: type the distance if you know it.'}</p>`
      + `<div class="form"><div class="field"><label for="pcEM">Distance (m)</label><input id="pcEM" type="number" inputmode="decimal" min="1" step="1" value="${ok ? Math.round(m.m) : ''}"></div>`
      + `<div class="field"><label for="pcEP">Paces counted</label><input id="pcEP" type="number" inputmode="numeric" min="1" step="1"></div>`
      + terrainFields('pcE', { slope: p.L.slope, ground: p.L.ground, tempo: p.tempo }) + `</div>`
      + `<p class="note" id="pcEOut"></p><div id="pcEAsk"></div>`
      + `<div class="actions start"><button type="button" class="button" id="pcESave">Save run</button><button type="button" class="button ghost" id="pcEDrop">Discard</button></div>`;
    const upd = () => { const pn = paceNo(+$('pcEP').value, +$('pcEM').value); $('pcEOut').textContent = isFinite(pn) && +$('pcEP').value > 0 ? 'Pace number: ' + f1(pn) + ' paces per 100 m' : ''; };
    $('pcEM').oninput = upd; $('pcEP').oninput = upd;
    $('pcEDrop').onclick = () => { if (N) try { N.paceClear(); } catch (e) { } pending = null; render(); toast('Run discarded.'); };
    $('pcESave').onclick = () => addRun({ m: +$('pcEM').value, paces: +$('pcEP').value, slope: $('pcESlope').value, ground: $('pcEGround').value, tempo: $('pcETempo').value, src: 'gps', track: thin(m.points, 300), q: { fixes: m.fixes, used: m.used, acc: Math.round(m.acc * 10) / 10, gps: Math.round(m.m) } }, 'pcEAsk', 'pcEOut', () => { if (N) try { N.paceClear(); } catch (e) { } pending = null; });
  }

  // --- add by hand ---
  function renderHand() {
    const P = $('pcHand'); if (!P) return;
    P.innerHTML = `<p>Type a stretch you walked and counted, for example a measured distance on the map or a sports track.</p>`
      + `<div class="form"><div class="field"><label for="pcHM">Distance (m)</label><input id="pcHM" type="number" inputmode="decimal" min="1" step="1" placeholder="100"></div>`
      + `<div class="field"><label for="pcHP">Paces counted</label><input id="pcHP" type="number" inputmode="numeric" min="1" step="1" placeholder="64"></div>`
      + terrainFields('pcH', last()) + `</div>`
      + `<p class="note" id="pcHOut"></p><div id="pcHAsk"></div><div class="actions start"><button type="button" class="button" id="pcHSave">Save run</button></div>`;
    const upd = () => { const pn = paceNo(+$('pcHP').value, +$('pcHM').value); $('pcHOut').textContent = isFinite(pn) && +$('pcHP').value > 0 ? 'Pace number: ' + f1(pn) + ' paces per 100 m' : ''; };
    $('pcHM').oninput = upd; $('pcHP').oninput = upd;
    $('pcHSave').onclick = () => addRun({ m: +$('pcHM').value, paces: +$('pcHP').value, slope: $('pcHSlope').value, ground: $('pcHGround').value, tempo: $('pcHTempo').value, src: 'hand' }, 'pcHAsk', 'pcHOut', null);
  }

  /** Save a run; far from the average → ask first (kept either way). */
  function addRun(r, askId, outId, after) {
    if (!(r.m > 0) || !(r.paces > 0)) { $(outId).textContent = 'Type the distance and the paces you counted.'; $(outId).classList.add('bad'); return; }
    $(outId).classList.remove('bad');
    const run = Object.assign({ id: uid(), t: Date.now(), use: true }, r, { m: Math.round(r.m * 10) / 10, paces: Math.round(r.paces) });
    const same = data().runs.filter(x => keyOf(x) === keyOf(run)), s = stats(same), pn = paceNo(run.paces, run.m);
    const put = use => { const d = data(); run.use = use; d.runs.push(run); save(d); if (after) after(); open = keyOf(run); tab = 'list'; render();
      toast(use ? 'Saved: ' + f1(pn) + ' paces per 100 m' : 'Saved, left out of the average'); };
    if (!outlier(pn, s)) return put(true);
    $(askId).innerHTML = `<div class="confirm"><p><b>This run is far from your average.</b> It gives ${f1(pn)} paces per 100 m; your average for ${esc(terrain(run).toLowerCase())}, ${esc(lbl(TEMPOS, run.tempo).toLowerCase())} is ${f1(s.avg)} (${s.n} run${s.n === 1 ? '' : 's'}). Use it for the average?</p>`
      + `<div class="actions start"><button type="button" class="button" id="pcUse">Use it</button><button type="button" class="button ghost" id="pcSkip">Keep it out of the average</button></div><p class="note">The run is saved either way; you can change this later in My pace numbers.</p></div>`;
    $('pcUse').onclick = () => put(true); $('pcSkip').onclick = () => put(false);
    $(askId).scrollIntoView && $(askId).scrollIntoView({ block: 'nearest' });
  }

  // --- my pace numbers ---
  function renderList() {
    const P = $('pcList'); if (!P) return;
    const G = groups();
    if (!G.length) { P.innerHTML = '<p class="note">No runs yet. Record one with GPS or add one by hand.</p>'; return; }
    let h = '<div class="tablewrap"><table class="data pctable"><thead><tr><th>Terrain</th><th>Tempo</th><th>Paces / 100 m</th><th>Runs</th><th>Spread</th></tr></thead><tbody>';
    for (const g of G) {
      const r0 = g.runs[0], isOpen = open === g.key;
      h += `<tr class="pcrow${isOpen ? ' open' : ''}" data-k="${esc(g.key)}"><td>${esc(terrain(r0))}</td><td>${esc(lbl(TEMPOS, r0.tempo))}</td><td class="num"><b>${f1(g.s.avg)}</b></td><td class="num">${g.s.n}${g.s.all > g.s.n ? ' of ' + g.s.all : ''}</td><td class="num">${g.s.n > 1 ? f1(g.s.min) + '–' + f1(g.s.max) : '–'}</td></tr>`;
      if (isOpen) {
        h += '<tr class="pcruns"><td colspan="5">' + g.runs.map(r => {
          const pn = paceNo(r.paces, r.m);
          return `<div class="pcrun${r.use === false ? ' out' : ''}"><div><b>${f1(pn)}</b> · ${f0(r.paces)} paces on ${f0(r.m)} m · ${esc(day(r.t))} · ${r.src === 'gps' ? 'GPS' + (r.q ? ' ± ' + f0(r.q.acc) + ' m' : '') : 'by hand'}${r.use === false ? ' · <i>not in the average</i>' : ''}</div>`
            + `<div class="actions start">${r.track ? `<button type="button" class="button ghost" data-tr="${r.id}">Track</button>` : ''}<button type="button" class="button ghost" data-use="${r.id}">${r.use === false ? 'Use for the average' : 'Leave out of the average'}</button><button type="button" class="button ghost" data-del="${r.id}">Delete</button></div><div class="pctr" id="tr-${r.id}" hidden></div></div>`;
        }).join('') + '</td></tr>';
      }
    }
    h += '</tbody></table></div><p class="note">Tap a row for its runs. One pace = every second step (count one foot). Paces per 100 m of map distance.</p>'
      + '<div class="actions start"><button type="button" class="button" id="pcCard">Show field card</button><button type="button" class="button ghost" id="pcPrint">Print field card</button></div><div id="pcDelAsk"></div>';
    P.innerHTML = h;
    P.querySelectorAll('.pcrow').forEach(tr => tr.onclick = () => { open = open === tr.dataset.k ? '' : tr.dataset.k; renderList(); });
    P.querySelectorAll('[data-use]').forEach(b => b.onclick = () => { const d = data(), r = d.runs.find(x => x.id === b.dataset.use); if (r) { r.use = r.use === false; save(d); renderList(); } });
    P.querySelectorAll('[data-tr]').forEach(b => b.onclick = () => { const d = data(), r = d.runs.find(x => x.id === b.dataset.tr), box = $('tr-' + b.dataset.tr); if (r && box) { box.hidden = !box.hidden; box.innerHTML = box.hidden ? '' : outline(r.track); } });
    P.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const d = data(), r = d.runs.find(x => x.id === b.dataset.del); if (!r) return;
      $('pcDelAsk').innerHTML = `<div class="confirm"><p>Delete the run from ${esc(day(r.t))} (${f1(paceNo(r.paces, r.m))} paces per 100 m)?</p><div class="actions start"><button type="button" class="button" id="pcDelYes">Delete</button><button type="button" class="button ghost" id="pcDelNo">Keep</button></div></div>`;
      $('pcDelAsk').scrollIntoView && $('pcDelAsk').scrollIntoView({ block: 'nearest' });
      $('pcDelYes').onclick = () => { const dd = data(); dd.runs = dd.runs.filter(x => x.id !== r.id); save(dd); renderList(); toast('Run deleted'); };
      $('pcDelNo').onclick = () => { $('pcDelAsk').innerHTML = ''; };
    });
    $('pcCard').onclick = () => window.__showCard && __showCard('My pace numbers');
    $('pcPrint').onclick = () => window.__printCard && __printCard('My pace numbers');
  }

  // ---------- field card (85 × 55 mm, front + back; kit.js CARDS "My pace numbers") ----------
  const SHORT = { up2: 'Steep up', up1: 'Up', flat: 'Even', down1: 'Down', down2: 'Steep down', road: 'road', track: 'track', meadow: 'meadow', rocky: 'rocky', veg: 'veg.', snow: 'snow', slow: 'slow', march: 'march', fast: 'fast', run: 'run' };
  function cardFace(side) {
    const G = groups().filter(g => g.s.n), per = 9;
    const rows = G.map(g => { const [s, gr, t] = g.key.split('|'); return [SHORT[s] + ', ' + SHORT[gr], SHORT[t], f1(g.s.avg), String(g.s.n)]; });
    const tbl = rs => '<div class="scroll"><table class="ctab"><tr><th class="l">Terrain</th><th class="l">Tempo</th><th>/100 m</th><th>n</th></tr>' + rs.map(r => '<tr>' + r.map((c, i) => '<td' + (i < 2 ? ' class="l"' : '') + '>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</table></div>';
    const dated = G.length ? 'As of ' + day(Math.max(...G.map(g => g.runs[0].t))) + '. ' : '';
    if (side === 'f') {
      if (!rows.length) return '<p>No pace numbers yet. Record runs in Pace count; this card fills in by itself.</p>';
      return tbl(rows.slice(0, per)) + `<p class="tiny">${esc(dated)}Paces (every 2nd step) per 100 m map distance. n = runs.</p>`;
    }
    const more = rows.slice(per, per * 2);
    return (more.length ? tbl(more) : '')
      + `<h4>Using it</h4><ul><li>Distance = paces ÷ pace number × 100 m</li><li>Pick the row for the ground and tempo you are in; change when the terrain changes</li><li>Count one foot; tie a knot or move a bead every 100 m</li><li>Longer when tired, carrying load, at night, in wind or in wet ground</li></ul>`;
  }

  // ---------- wiring ----------
  function home() { const h = $('hPc'); if (!h) return; const G = groups().filter(g => g.s.n), s = state(); h.textContent = s.rec ? 'Recording a run …' : G.length ? G.length + ' pace number' + (G.length === 1 ? '' : 's') + ' · ' + data().runs.length + ' run' + (data().runs.length === 1 ? '' : 's') : 'No runs yet'; }
  const v = $('v-pace');
  if (v) {
    v.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { tab = b.dataset.ptab; render(); });
    window.addEventListener('hashchange', () => { if (location.hash === '#pace') { if (state().rec) tab = 'rec'; render(); } else { clearInterval(timer); timer = 0; } home(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && location.hash === '#pace') render(); });
  }
  window.FKPace = { measure, paceNo, stats, outlier, dist, thin, outline, cardFace, render, data, SLOPES, GROUNDS, TEMPOS };
  home(); if (location.hash === '#pace') render();
})();
