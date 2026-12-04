/* Stoic Ranger — on-device bullet-hole finder (1.5.0, remark #27).
   holeFinder(rgba, W, H, { cx, cy, h, lim }) → { holes: [{ px, py }], h1 }
   rgba: canvas ImageData.data; cx, cy: target centre (px); h: expected hole radius (px, from bullet Ø and ring scale);
   lim: search radius (px). h1 is the hole radius actually measured on the photo.
   How it works: the photo is split into big printed areas (black aiming mark, paper) and small islands (holes,
   numbers); every pixel is compared with the local colour of its own print area (brightness and two colour axes,
   so dark, white and wood-coloured holes all stand out, on paper and on black); thin print (numbers, ring lines,
   handwriting) is removed by shape; blobs are counted against the measured single-hole size, so touching holes
   count as several; anything off the sheet (table, bag, pen) is left out.
   Checked by stoic-ranger/tools/test-holes.mjs. */
'use strict';
function holeFinder(d0, W0, H0, o) {
  // ---- work at a scale where a hole is ~8 px in radius (fast on a phone, same result) ----
  const sc = Math.min(1, 12 / Math.max(2, o.h)), W = Math.max(1, Math.round(W0 * sc)), H = Math.max(1, Math.round(H0 * sc)), N = W * H;
  const fx = W0 / W, fy = H0 / H;
  const chs = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  { const cnt = new Float32Array(N);
    for (let y = 0; y < H0; y++) { const yy = Math.min(H - 1, Math.floor(y / fy)); for (let x = 0; x < W0; x++) { const xx = Math.min(W - 1, Math.floor(x / fx)), i = yy * W + xx, j = (y * W0 + x) * 4;
      chs[0][i] += d0[j]; chs[1][i] += d0[j + 1]; chs[2][i] += d0[j + 2]; cnt[i]++; } }
    for (let i = 0; i < N; i++) { const c = cnt[i] || 1; chs[0][i] /= c; chs[1][i] /= c; chs[2][i] /= c; } }
  for (let i = 0; i < N; i++) { const r = chs[0][i], g = chs[1][i], b = chs[2][i];
    chs[0][i] = .299 * r + .587 * g + .114 * b; chs[1][i] = 1.2 * (r - b); chs[2][i] = 1.2 * (g - (r + b) / 2); }
  const cx = o.cx / fx, cy = o.cy / fy, h0 = Math.max(2, o.h / fx), lim = o.lim / fx;

  // ---- running min/max over a window of 2r+1 (van Herk / Gil-Werman) ----
  function runMM(src, dst, len, count, stride, step, r, isMax) {
    const k = 2 * r + 1, L = len + 2 * r, g = new Float32Array(L), hb = new Float32Array(L), ff = new Float32Array(L), pad = isMax ? -1e9 : 1e9;
    for (let c = 0; c < count; c++) {
      const base = c * stride;
      for (let i = 0; i < L; i++) { const j = i - r; g[i] = j >= 0 && j < len ? src[base + j * step] : pad; }
      for (let i = 0; i < L; i++) ff[i] = i % k === 0 ? g[i] : (isMax ? Math.max(ff[i - 1], g[i]) : Math.min(ff[i - 1], g[i]));
      for (let i = L - 1; i >= 0; i--) hb[i] = (i % k === k - 1 || i === L - 1) ? g[i] : (isMax ? Math.max(hb[i + 1], g[i]) : Math.min(hb[i + 1], g[i]));
      for (let j = 0; j < len; j++) { const a = hb[j], b = ff[j + 2 * r]; dst[base + j * step] = isMax ? Math.max(a, b) : Math.min(a, b); }
    }
  }
  function filt(src, r, isMax) { const t = new Float32Array(N), out = new Float32Array(N);
    runMM(src, t, W, H, W, 1, r, isMax); runMM(t, out, H, W, 1, W, r, isMax); return out; }
  const close = (s, r) => filt(filt(s, r, true), r, false), open = (s, r) => filt(filt(s, r, false), r, true);

  const dist = (x, y) => Math.hypot(x - cx, y - cy);
  // ---- area of interest: inside lim and on the paper (the bright sheet and everything it encloses) ----
  const lum = chs[0];
  const roi = new Uint8Array(N);
  { const s = []; for (let i = 0; i < N; i++) { const x = i % W, y = (i - x) / W; if (dist(x, y) < lim) s.push(lum[i]); }
    s.sort((a, b) => a - b); const bt = (s[Math.floor(s.length * .9)] || 200) * .62;
    const bg = new Uint8Array(N), st = [], outside = i => { const x = i % W; return dist(x, (i - x) / W) > lim; };
    for (let i = 0; i < N; i++) { const x = i % W, y = (i - x) / W;
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1 || outside(i)) && lum[i] < bt) { bg[i] = 1; st.push(i); } }
    while (st.length) { const p = st.pop(), x = p % W;
      if (x > 0 && !bg[p - 1] && lum[p - 1] < bt) { bg[p - 1] = 1; st.push(p - 1); }
      if (x < W - 1 && !bg[p + 1] && lum[p + 1] < bt) { bg[p + 1] = 1; st.push(p + 1); }
      if (p >= W && !bg[p - W] && lum[p - W] < bt) { bg[p - W] = 1; st.push(p - W); }
      if (p < N - W && !bg[p + W] && lum[p + W] < bt) { bg[p + W] = 1; st.push(p + W); } }
    for (let i = 0; i < N; i++) roi[i] = !bg[i] && !outside(i) ? 1 : 0; }

  // ---- print map: each pixel is either dark print or light paper; small islands of either (holes, numbers) take
  //      the class around them, so the map shows only the big printed areas (black aiming mark, paper) ----
  const inr = []; for (let i = 0; i < N; i++) if (roi[i]) inr.push(lum[i]);
  inr.sort((a, b) => a - b);
  const lo = inr[Math.floor(inr.length * .05)] || 0, hi = inr[Math.floor(inr.length * .95)] || 255, mid = (lo + hi) / 2;
  const raw = new Uint8Array(N); for (let i = 0; i < N; i++) raw[i] = lum[i] < mid ? 1 : 0;
  const cls = raw.slice(), A0 = Math.PI * h0 * h0, Amax = A0 * 30;
  // dark islands first (holes and black numbers on the paper become paper, with their counters), then light islands
  for (const v of [1, 0]) { const seen = new Uint8Array(N), st = [], px = [];
    for (let s = 0; s < N; s++) { if (seen[s] || cls[s] !== v) continue; px.length = 0; st.push(s); seen[s] = 1; let edge = false;
      while (st.length) { const p = st.pop(), x = p % W; px.push(p); if (x === 0 || x === W - 1 || p < W || p >= N - W) edge = true;
        if (x > 0 && !seen[p - 1] && cls[p - 1] === v) { seen[p - 1] = 1; st.push(p - 1); }
        if (x < W - 1 && !seen[p + 1] && cls[p + 1] === v) { seen[p + 1] = 1; st.push(p + 1); }
        if (p >= W && !seen[p - W] && cls[p - W] === v) { seen[p - W] = 1; st.push(p - W); }
        if (p < N - W && !seen[p + W] && cls[p + W] === v) { seen[p + W] = 1; st.push(p + W); } }
      if (!edge && px.length < Amax) for (const p of px) cls[p] = 1 - v; } }
  // ---- the target sheet: the biggest connected paper-coloured area plus everything it encloses (print, holes);
  //      tables, bags and other sheets around it are left out ----
  { const pick = rr => { const v = [[], [], []]; for (let i = 0; i < N; i++) { if (cls[i] || raw[i] || !roi[i]) continue; const x = i % W; if (dist(x, (i - x) / W) > rr) continue; v[0].push(chs[0][i]); v[1].push(chs[1][i]); v[2].push(chs[2][i]); }
      return v[0].length > 50 ? v.map(a => a.sort((p, q) => p - q)[a.length >> 1]) : null; };
    const pc = pick(lim * .25) || pick(lim);
    if (pc) {
      const ok = new Uint8Array(N);
      for (let i = 0; i < N; i++) ok[i] = roi[i] && chs[0][i] > pc[0] * (o.pl || .88) && Math.abs(chs[1][i] - pc[1]) < (o.pcc || 12) && Math.abs(chs[2][i] - pc[2]) < (o.pcc || 12) * .85 ? 1 : 0;
      const lab2 = new Int32Array(N), st = []; let best = 0, bestN = 0, id = 0;
      for (let s = 0; s < N; s++) { if (!ok[s] || lab2[s]) continue; id++; let n = 0; lab2[s] = id; st.push(s);
        while (st.length) { const p = st.pop(), x = p % W; n++;
          if (x > 0 && ok[p - 1] && !lab2[p - 1]) { lab2[p - 1] = id; st.push(p - 1); }
          if (x < W - 1 && ok[p + 1] && !lab2[p + 1]) { lab2[p + 1] = id; st.push(p + 1); }
          if (p >= W && ok[p - W] && !lab2[p - W]) { lab2[p - W] = id; st.push(p - W); }
          if (p < N - W && ok[p + W] && !lab2[p + W]) { lab2[p + W] = id; st.push(p + W); } }
        if (n > bestN) { bestN = n; best = id; } }
      const big = new Uint8Array(id + 1); { const cnt = new Float32Array(id + 1); for (let i = 0; i < N; i++) cnt[lab2[i]]++; for (let j = 1; j <= id; j++) big[j] = cnt[j] > bestN * .05 ? 1 : 0; }
      for (let i = 0; i < N; i++) lab2[i] = big[lab2[i]] ? best : -1;
      // radii where the print is dark all round (the black aiming mark, even where the photo cuts it off)
      const nb = Math.ceil(lim) + 2, dk = new Float32Array(nb), tt = new Float32Array(nb);
      for (let i = 0; i < N; i++) { if (!roi[i]) continue; const x = i % W, r = Math.round(dist(x, (i - x) / W)); if (r >= nb) continue; tt[r]++; if (cls[i]) dk[r]++; }
      const darkR = r => { r = Math.round(r); return r < nb && tt[r] > 0 && dk[r] / tt[r] > .6; };
      const pass = new Uint8Array(N);
      for (let i = 0; i < N; i++) { if (lab2[i] === best) continue; const x = i % W; pass[i] = cls[i] && darkR(dist(x, (i - x) / W)) ? 0 : 1; }
      // outside = neither paper nor black print, reachable from the image border without crossing the paper
      const outv = new Uint8Array(N);
      for (let i = 0; i < N; i++) { const x = i % W; if ((x === 0 || x === W - 1 || i < W || i >= N - W) && pass[i]) { outv[i] = 1; st.push(i); } }
      while (st.length) { const p = st.pop(), x = p % W;
        if (x > 0 && !outv[p - 1] && pass[p - 1]) { outv[p - 1] = 1; st.push(p - 1); }
        if (x < W - 1 && !outv[p + 1] && pass[p + 1]) { outv[p + 1] = 1; st.push(p + 1); }
        if (p >= W && !outv[p - W] && pass[p - W]) { outv[p - W] = 1; st.push(p - W); }
        if (p < N - W && !outv[p + W] && pass[p + W]) { outv[p + W] = 1; st.push(p + W); } }
      // keep a margin from the sheet's edge (torn or shadowed edges are not holes)
      const em = new Float32Array(N); for (let i = 0; i < N; i++) em[i] = outv[i] ? 0 : 1;
      const er = filt(em, Math.max(1, Math.round(h0 * .8)), false);
      for (let i = 0; i < N; i++) if (!er[i]) roi[i] = 0;
    } }
  // ---- the print is round: where nearly all of a ring is paper, a dark patch is not print (and the other way round),
  //      e.g. a black-backed hole cutting the edge of the black ----
  { const nb = Math.ceil(lim) + 2, dk = new Float32Array(nb), tt = new Float32Array(nb), rr = new Int32Array(N);
    for (let i = 0; i < N; i++) { const x = i % W; rr[i] = Math.round(dist(x, (i - x) / W)); if (!roi[i] || rr[i] >= nb) continue; tt[rr[i]]++; if (cls[i]) dk[rr[i]]++; }
    for (let i = 0; i < N; i++) { const r = rr[i]; if (r >= nb || !tt[r]) continue; const f = dk[r] / tt[r];
      if (f < (o.pf || .12)) cls[i] = 0; else if (f > 1 - (o.pf || .12)) cls[i] = 1; } }
  // ---- local colour of each class (only pixels that really are that class), from big box sums ----
  const Rb = Math.max(4, Math.round(h0 * 6));
  function boxSum(src) { const I = new Float64Array((W + 1) * (H + 1)), o2 = new Float32Array(N);
    for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { row += src[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; } }
    for (let y = 0; y < H; y++) { const y0 = Math.max(0, y - Rb), y1 = Math.min(H, y + Rb + 1);
      for (let x = 0; x < W; x++) { const x0 = Math.max(0, x - Rb), x1 = Math.min(W, x + Rb + 1);
        o2[y * W + x] = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0]; } }
    return o2; }
  const res = new Float32Array(N);
  for (let k = 0; k < 2; k++) {
    const m = new Float32Array(N); for (let i = 0; i < N; i++) m[i] = cls[i] === k && raw[i] === k ? 1 : 0;
    const n = boxSum(m); let gn = 0; const gs = [0, 0, 0];
    for (let i = 0; i < N; i++) if (m[i]) { gn++; gs[0] += chs[0][i]; gs[1] += chs[1][i]; gs[2] += chs[2][i]; }
    for (let c = 0; c < 3; c++) {
      const v = new Float32Array(N); for (let i = 0; i < N; i++) v[i] = m[i] * chs[c][i];
      const s = boxSum(v), g = gn ? gs[c] / gn : 128;
      for (let i = 0; i < N; i++) if (cls[i] === k) { const ref = n[i] > 8 ? s[i] / n[i] : g, dv = Math.abs(chs[c][i] - ref); if (dv > res[i]) res[i] = dv; }
    }
  }
  // ---- threshold above each print colour's own texture ----
  const Tk = [o.T || 20, o.T || 20];   // a hole stands out by 20+ levels from the paper or the black print around it
  let mask = new Float32Array(N); for (let i = 0; i < N; i++) mask[i] = roi[i] && res[i] > Tk[cls[i]] ? 1 : 0;
  const rawMask = mask.slice();
  mask = open(mask, Math.max(1, Math.round(h0 * (o.ro || .3))));      // drop specks and stroke remains

  // ---- connected components ----
  const lab = new Int32Array(N), comps = [], st = [];
  for (let s = 0; s < N; s++) { if (!mask[s] || lab[s]) continue;
    const id = comps.length + 1, px = []; lab[s] = id; st.push(s);
    while (st.length) { const p = st.pop(), x = p % W; px.push(p);
      if (x > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = id; st.push(p - 1); }
      if (x < W - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = id; st.push(p + 1); }
      if (p >= W && mask[p - W] && !lab[p - W]) { lab[p - W] = id; st.push(p - W); }
      if (p < N - W && mask[p + W] && !lab[p + W]) { lab[p + W] = id; st.push(p + W); } }
    let minx = W, maxx = 0, miny = H, maxy = 0, sx = 0, sy = 0;
    for (const p of px) { const x = p % W, y = (p - x) / W; sx += x; sy += y; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y; }
    comps.push({ px, n: px.length, cx: sx / px.length, cy: sy / px.length, bw: maxx - minx + 1, bh: maxy - miny + 1 });
  }
  // ---- single-hole size: median of round, isolated blobs near the expected size ----
  const asp = c => Math.max(c.bw, c.bh) / Math.min(c.bw, c.bh), fill = c => c.n / (c.bw * c.bh);
  const round1 = comps.filter(c => c.n > A0 * .3 && c.n < A0 * 3 && asp(c) < 1.35 && fill(c) > .62).map(c => c.n).sort((x, y) => x - y);
  const A1 = round1.length >= 2 ? round1[round1.length >> 1] : A0;
  // ---- each blob: how many holes, and where ----
  const hw = Math.sqrt(A1 / Math.PI), rc = Math.max(1.5, hw * (o.core || .5));
  const solid = (x, y) => { let n = 0, t = 0; for (let yy = Math.floor(y - rc); yy <= y + rc; yy++) for (let xx = Math.floor(x - rc); xx <= x + rc; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H || (xx - x) ** 2 + (yy - y) ** 2 > rc * rc) continue; t++; if (rawMask[yy * W + xx]) n++; } return t ? n / t : 0; };
  // the ring round a hole must be paper or print (not a table, bag or hand next to the sheet)
  const cref = [0, 1].map(k => { const v = [[], [], []]; for (let i = 0; i < N; i += 3) if (roi[i] && cls[i] === k && raw[i] === k && dist(i % W, (i - i % W) / W) < lim * .5) for (let c = 0; c < 3; c++) v[c].push(chs[c][i]);
    return v[0].length > 30 ? v.map(a => a.sort((p, q) => p - q)[a.length >> 1]) : null; });
  const onSheet = (x, y) => { let n = 0, t = 0; const r0 = hw * 1.8, r1 = hw * 3;
    for (let yy = Math.floor(y - r1); yy <= y + r1; yy++) for (let xx = Math.floor(x - r1); xx <= x + r1; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) { t++; continue; } const dd = Math.hypot(xx - x, yy - y); if (dd < r0 || dd > r1) continue; t++; const i = yy * W + xx;
      for (const q of cref) if (q && Math.abs(chs[0][i] - q[0]) < q[0] * (o.lt || .18) + 8 && Math.abs(chs[1][i] - q[1]) < (o.ct || 14) && Math.abs(chs[2][i] - q[2]) < (o.ct || 14)) { n++; break; } }
    return t ? n / t : 0; };
  const out = [], push = (x, y) => { const sv = solid(x, y), av = onSheet(x, y); if (sv >= (o.solid || .8) && av >= (o.ann || .3)) out.push({ px: (x + .5) * fx, py: (y + .5) * fy }); };
  for (const c of comps) {
    const q = c.n / A1;
    if (q < .4) continue;
    let k = Math.max(1, Math.round(q - .15));
    if (k === 1 && (asp(c) > 1.9 || fill(c) < .45)) { if (q < 1.25) continue; k = 2; }
    if (k > 12) continue;   // a large printed area, not holes
    if (k > 1 && Math.min(c.bw, c.bh) < hw * (o.thin || 1.4)) continue;   // a long thin line (sheet edge, shadow), not a row of holes
    if (k === 1) { push(c.cx, c.cy); continue; }
    const P = c.px, xs = P.map(p => p % W), ys = P.map((p, i) => (p - xs[i]) / W), cen = [];
    { let bi = 0, bd = -1; for (let i = 0; i < P.length; i++) { const m = (xs[i] - c.cx) ** 2 + (ys[i] - c.cy) ** 2; if (m > bd) { bd = m; bi = i; } } cen.push([xs[bi], ys[bi]]); }
    while (cen.length < k) { let bi = 0, bd = -1; for (let i = 0; i < P.length; i++) { let m = 1e18; for (const e of cen) m = Math.min(m, (xs[i] - e[0]) ** 2 + (ys[i] - e[1]) ** 2); if (m > bd) { bd = m; bi = i; } } cen.push([xs[bi], ys[bi]]); }
    for (let it = 0; it < 15; it++) {
      const sx = new Float64Array(k), sy = new Float64Array(k), sn = new Float64Array(k);
      for (let i = 0; i < P.length; i++) { let bj = 0, bd = 1e18; for (let j = 0; j < k; j++) { const dd = (xs[i] - cen[j][0]) ** 2 + (ys[i] - cen[j][1]) ** 2; if (dd < bd) { bd = dd; bj = j; } } sx[bj] += xs[i]; sy[bj] += ys[i]; sn[bj]++; }
      for (let j = 0; j < k; j++) if (sn[j]) cen[j] = [sx[j] / sn[j], sy[j] / sn[j]];
    }
    cen.forEach(e => push(e[0], e[1]));
  }
  return { holes: out, h1: Math.sqrt(A1 / Math.PI) * fx };
}
if (typeof module !== 'undefined' && module.exports) module.exports = holeFinder;
if (typeof window !== 'undefined') { window.RB = window.RB || {}; window.RB.holeFinder = holeFinder; }
