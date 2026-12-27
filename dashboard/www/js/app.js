/* SR Dashboard — pages. One overview across SR Shooting, SR GunSafe, SR Field Kit, SR Physical Fitness and
   SR Daily Thoughts, read from database.xlsx (js/data.js). The dashboard never writes the file.
   Native part (Windows): window.SRDN from preload.js. Without it (a plain browser, tests) a file can be opened by hand. */
'use strict';
(() => {
const N = window.SRDN || null;
const LNX = !!(N && N.platform && N.platform() === 'linux');   // Linux package: name the programs there
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WDN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayMs = 864e5, dt = s => new Date(s + 'T12:00:00Z');
const isoOf = d => d.toISOString().slice(0, 10);
const fmtN = n => n == null || !isFinite(n) ? '–' : Math.round(n).toLocaleString('en-GB').replace(/,/g, ' ');
const fmtD = s => { if (!s) return '–'; const d = dt(s); return String(d.getUTCDate()).padStart(2, '0') + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
const fmtDs = s => { if (!s) return '–'; const d = dt(s); return String(d.getUTCDate()).padStart(2, '0') + ' ' + MON[d.getUTCMonth()]; };
const longDay = s => dt(s).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/* ---------- settings (config.json on Windows, browser storage otherwise) ---------- */
const DEF = { theme: 'system', units: 'metric', apps: { sh: true, gs: true, fk: true, pf: true, dt: true }, start: 'overview', period: 'year', laneRange: 'h', laneStep: 'day', anTab: 'precision', anRange: 'all', anGun: '', anCell: '', anDrill: '', anTable: false };
let P = JSON.parse(JSON.stringify(DEF));
try { Object.assign(P, N ? N.getCfg() : JSON.parse(localStorage.getItem('srdash') || '{}')); P.apps = Object.assign({}, DEF.apps, P.apps); } catch (e) { }
const savePrefs = () => { const o = { theme: P.theme, units: P.units, apps: P.apps, start: P.start, period: P.period, laneRange: P.laneRange, laneStep: P.laneStep, anTab: P.anTab, anRange: P.anRange, anGun: P.anGun, anCell: P.anCell, anDrill: P.anDrill, anTable: P.anTable }; try { if (N) N.setCfg(o); else localStorage.setItem('srdash', JSON.stringify(o)); } catch (e) { } };
const ST = { page: P.start || 'overview', sort: { k: 'date', d: -1 }, q: '', D: null, F: null, err: '', file: null, readAt: null };

/* ---------- units (stored metric; imperial is display only) ---------- */
const imp = () => P.units === 'imperial';
const kg = v => v == null ? '–' : imp() ? (v * 2.20462).toFixed(1) + ' lb' : (+v).toFixed(1) + ' kg';
const kgD = v => (v > 0 ? '+' : '') + (imp() ? (v * 2.20462).toFixed(1) + ' lb' : v.toFixed(1) + ' kg');
const km = v => v == null ? '–' : imp() ? (v * 0.621371).toFixed(1) + ' mi' : (+v).toFixed(1) + ' km';
const mDist = v => v == null ? '–' : imp() ? Math.round(v * 1.09361) + ' yd' : Math.round(v) + ' m';
const L = v => imp() ? Math.round(v / 29.5735) + ' fl oz' : (v / 1000).toFixed(2) + ' l';
const mm = v => v == null ? '–' : imp() ? (v / 25.4).toFixed(2) + ' in' : Math.round(v) + ' mm';
const mps = v => v == null ? '–' : imp() ? Math.round(v * 3.28084) + ' ft/s' : Math.round(v) + ' m/s';

/* ---------- periods ---------- */
const today = () => SRD.todayIso();
function periodStart(p) {
  const t = today(), d = dt(t);
  if (p === 'week') return isoOf(new Date(d - ((d.getUTCDay() + 6) % 7) * dayMs));
  if (p === 'month') return t.slice(0, 8) + '01';
  if (p === 'year') return t.slice(0, 4) + '-01-01';
  if (p === '12m') return isoOf(new Date(d - 365 * dayMs));
  return '0000-01-01';
}
const PERIOD_LABEL = { week: 'this week', month: 'this month', year: 'this year', '12m': 'last 12 months', all: 'all time' };
const inP = date => date >= periodStart(P.period) && date <= today();

const APPS = [
  { k: 'sh', page: 'shooting', name: 'SR Shooting', short: 'Shooting', c: 'var(--c-sh)' },
  { k: 'gs', page: 'gunsafe', name: 'SR GunSafe', short: 'GunSafe', c: 'var(--c-gs)' },
  { k: 'fk', page: 'fieldkit', name: 'SR Field Kit', short: 'Field Kit', c: 'var(--c-fk)' },
  { k: 'pf', page: 'fitness', name: 'SR Physical Fitness', short: 'Physical Fitness', c: 'var(--c-pf)' },
  { k: 'dt', page: 'thoughts', name: 'SR Daily Thoughts', short: 'Daily Thoughts', c: 'var(--c-dt)' },
];
const PAL = ['var(--c-sh)', 'var(--c-dr)', '#b08d3c', 'var(--c-pf)', '#a86a3c', '#8a8f7a', 'var(--c-gs)', 'var(--c-fk)', '#6f5a8a', '#3d7a8a'];
const gunCol = id => { const i = ST.F ? ST.F.guns.findIndex(g => g.id === id) : 0; return PAL[(i < 0 ? 0 : i) % PAL.length]; };
const gunName = id => { const g = ST.F && ST.F.gun(id); return g ? g.name : id || '?'; };
const empty = (app, what) => `<div class="empty"><b>No ${what} from ${app} in this file yet.</b><span>They show here once ${app} has written its sheets into database.xlsx (link the app to the shared file on the phone, or sync it).</span></div>`;

/* ---------- charts ---------- */
function chartMonthly() {
  const F = ST.F, end = dt(today()), months = [];
  for (let i = 11; i >= 0; i--) months.push(isoOf(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1))).slice(0, 7));
  const evs = F.ev.filter(e => e.date.slice(0, 7) >= months[0]);
  const guns = F.guns.map(g => g.id).filter(id => evs.some(e => e.w === id));
  if (!guns.length) return '<div class="empty"><b>No rounds in the last 12 months.</b></div>';
  const data = months.map(m => { const o = {}; guns.forEach(id => o[id] = evs.filter(e => e.w === id && e.date.slice(0, 7) === m).reduce((a, e) => a + e.r, 0)); return o; });
  const max = Math.max(1, ...data.map(o => Object.values(o).reduce((a, b) => a + b, 0)));
  const stepV = [50, 100, 200, 250, 500, 1000, 2000, 5000].find(s => max / s <= 5) || 10000, top = Math.ceil(max / stepV) * stepV;
  const Wd = 640, H = 220, l = 44, r = 8, tp = 12, bt = 26, cw = (Wd - l - r) / 12, bw = cw * .62, y = v => tp + (H - tp - bt) * (1 - v / top);
  let s = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="Rounds fired per month, last 12 months">`;
  for (let v = 0; v <= top; v += stepV) s += `<line class="grid-l" x1="${l}" x2="${Wd - r}" y1="${y(v)}" y2="${y(v)}"/><text x="${l - 6}" y="${y(v) + 4}" text-anchor="end">${fmtN(v)}</text>`;
  data.forEach((o, i) => {
    let acc = 0; const x = l + i * cw + (cw - bw) / 2;
    guns.forEach(id => { const v = o[id]; if (!v) return; s += `<rect x="${x}" y="${y(acc + v)}" width="${bw}" height="${y(acc) - y(acc + v)}" fill="${gunCol(id)}"><title>${esc(gunName(id))}: ${v} rounds</title></rect>`; acc += v; });
    if (acc) s += `<text x="${x + bw / 2}" y="${y(acc) - 4}" text-anchor="middle" style="fill:var(--fg)">${fmtN(acc)}</text>`;
    const mo = +months[i].slice(5) - 1;
    s += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${MON[mo]}${mo === 0 ? " '" + months[i].slice(2, 4) : ''}</text>`;
  });
  return s + `</svg><div class="legend">${guns.map(id => `<span class="chip" style="--c:${gunCol(id)}"><i></i>${esc(gunName(id))}</span>`).join('')}</div>`;
}
/* the days with entries of each app (Activity across apps, Latest entries) */
function appDays() {
  const D = ST.D, s = k => new Set(), out = { sh: s(), gs: s(), fk: s(), pf: s(), dt: s() };
  D.sr.trainings.forEach(t => out.sh.add(t.date)); D.sr.results.forEach(r => out.sh.add(r.date)); D.sr.datasheets.forEach(r => out.sh.add(r.date)); D.sr.roundsLog.forEach(r => out.sh.add(r.date));
  D.gs.service.forEach(r => out.gs.add(r.date)); D.gs.moves.forEach(r => out.gs.add(r.date)); D.gs.rounds.forEach(r => out.gs.add(r.date));
  D.fk.breath.forEach(r => out.fk.add(r.date));
  ST.F.pf.doneDates.forEach(d => out.pf.add(d)); D.pf.activities.forEach(r => out.pf.add(r.date)); D.pf.mobility.forEach(r => out.pf.add(r.date)); D.pf.weight.forEach(r => out.pf.add(r.date));
  D.dt.favs.forEach(f => f.at && out.dt.add(f.at.slice(0, 10)));
  return out;
}
const LANE_RANGES = { week: ['Week', 7], month: ['Month', 30], q: ['3 months', 91], h: ['6 months', 182], year: ['Year', 365] };
const LANE_STEPS = { day: 'Days', week: 'Weeks', month: 'Months' };
const laneStepOk = (r, st) => st === 'day' || (st === 'week' && LANE_RANGES[r][1] >= 30) || (st === 'month' && LANE_RANGES[r][1] >= 91);
function laneControls() {
  const st = laneStepOk(P.laneRange, P.laneStep) ? P.laneStep : 'day';
  return `<div class="seg" role="group" aria-label="Activity range">${Object.entries(LANE_RANGES).map(([k, v]) => `<button data-lrange="${k}" aria-pressed="${P.laneRange === k}">${v[0]}</button>`).join('')}</div>
    <div class="seg" role="group" aria-label="Activity steps">${Object.entries(LANE_STEPS).map(([k, v]) => `<button data-lstep="${k}" aria-pressed="${st === k}" ${laneStepOk(P.laneRange, k) ? '' : 'disabled style="opacity:.35;cursor:default"'}>${v}</button>`).join('')}</div>`;
}
function chartLanes() {
  if (!LANE_RANGES[P.laneRange]) P.laneRange = 'h';
  const days = LANE_RANGES[P.laneRange][1], step = laneStepOk(P.laneRange, P.laneStep) ? P.laneStep : 'day';
  const start = new Date(dt(today()) - (days - 1) * dayMs), iso = i => isoOf(new Date(+start + i * dayMs)), AD = appDays();
  const lanes = APPS.filter(a => P.apps[a.k]).map(a => ({ name: a.short.replace('Physical ', ''), c: a.c, has: i => AD[a.k].has(iso(i)) }));
  const bins = [];
  if (step === 'day') for (let i = 0; i < days; i++) bins.push([i, i]);
  else { let from = 0; for (let i = 1; i <= days; i++) { const d = i < days ? iso(i) : null; if (!d || (step === 'week' ? dt(d).getUTCDay() === 1 : d.slice(8) === '01')) { bins.push([from, i - 1]); from = i; } } }
  const Wd = 1000, lh = 24, l = 90, H = lanes.length * lh + 28, inner = Wd - l - 4, x = i => l + inner * i / days;
  let s = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="Entries per app">`;
  lanes.forEach((ln, j) => {
    const yy = j * lh + 4;
    s += `<text x="0" y="${yy + 15}" style="fill:var(--fg)">${ln.name}</text><rect x="${l}" y="${yy + 3}" width="${inner}" height="${lh - 8}" fill="var(--raised)"/>`;
    bins.forEach(([a, b]) => {
      let n = 0; for (let i = a; i <= b; i++) if (ln.has(i)) n++;
      if (!n) return;
      const w = x(b + 1) - x(a), len = b - a + 1, op = step === 'day' ? 1 : Math.max(.3, Math.min(1, n / (step === 'week' ? 4 : 14)));
      const tip = step === 'day' ? fmtD(iso(a)) : `${fmtDs(iso(a))} – ${fmtD(iso(b))}: ${n} of ${len} days`;
      s += `<rect x="${(x(a) + .4).toFixed(1)}" y="${yy + 3}" width="${Math.max(2, w - .8).toFixed(1)}" height="${lh - 8}" fill="${ln.c}" fill-opacity="${op.toFixed(2)}"><title>${ln.name} · ${tip}</title></rect>`;
      if (step !== 'day' && w > 22) s += `<text x="${(x(a) + w / 2).toFixed(1)}" y="${yy + 15}" text-anchor="middle" style="fill:${op > .55 ? '#fff' : 'var(--fg)'};font-size:10px">${n}</text>`;
    });
  });
  for (let i = 0; i < days; i++) {
    const d = iso(i), dd = dt(d), wd = (dd.getUTCDay() + 6) % 7; let lab = null;
    if (days <= 7) lab = `${WDN[wd]} ${dd.getUTCDate()}`; else if (days <= 30) { if (wd === 0) lab = `${dd.getUTCDate()} ${MON[dd.getUTCMonth()]}`; }
    else if (d.slice(8) === '01') lab = MON[dd.getUTCMonth()] + (dd.getUTCMonth() === 0 ? " '" + d.slice(2, 4) : '');
    if (lab) s += `<line class="grid-l" x1="${x(i).toFixed(1)}" x2="${x(i).toFixed(1)}" y1="2" y2="${H - 20}"/><text x="${(x(i) + 3).toFixed(1)}" y="${H - 6}">${lab}</text>`;
  }
  return s + '</svg>' + (step === 'day' ? '' : `<div class="small muted">Each block is one ${step}; darker = more days with entries (the number shows when the block is wide enough; hover for details).</div>`);
}
function sparkWeight(w = 300, h = 90) {
  const W = ST.D.pf.weight.filter(x => x.date >= isoOf(new Date(dt(today()) - 180 * dayMs)));
  if (W.length < 2) return W.length ? `<div class="num" style="font-size:20px">${kg(W[0].kg)}</div>` : '<div class="muted small">No weight entries in the last 6 months.</div>';
  const v = W.map(x => x.kg), mn = Math.floor(Math.min(...v) - .5), mx = Math.ceil(Math.max(...v) + .5);
  const x0 = dt(W[0].date), span = Math.max(dayMs, dt(today()) - x0), l = 36, b = 18;
  const X = d => l + (w - l - 6) * ((dt(d) - x0) / span), Y = k => 6 + (h - 6 - b) * (1 - (k - mn) / (mx - mn));
  const pts = W.map(p => `${X(p.date).toFixed(1)},${Y(p.kg).toFixed(1)}`), last = W[W.length - 1];
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Body weight trend">`;
  [mn, (mn + mx) / 2, mx].forEach(k => s += `<line class="grid-l" x1="${l}" x2="${w - 4}" y1="${Y(k)}" y2="${Y(k)}"/><text x="${l - 5}" y="${Y(k) + 4}" text-anchor="end">${imp() ? (k * 2.20462).toFixed(0) : (k % 1 ? k.toFixed(1) : k)}</text>`);
  s += `<polygon points="${l},${h - b} ${pts.join(' ')} ${X(last.date).toFixed(1)},${h - b}" fill="var(--c-pf)" opacity=".14"/><polyline points="${pts.join(' ')}" fill="none" stroke="var(--c-pf)" stroke-width="2"/>`;
  s += `<circle cx="${X(last.date)}" cy="${Y(last.kg)}" r="4" fill="var(--c-pf)"/><text x="${l}" y="${h - 3}">${fmtDs(W[0].date)}</text><text x="${w - 4}" y="${h - 3}" text-anchor="end">${fmtDs(last.date)}</text></svg>`;
  return s;
}
function bars(rows, max, c) {
  return rows.map(([lab, v, t]) => `<div style="display:grid;grid-template-columns:minmax(90px,170px) minmax(0,1fr) 70px;gap:10px;align-items:center;font-size:14px">
    <span>${lab}</span><div class="bar" style="--c:${c}"><span style="width:${Math.min(100, v / max * 100).toFixed(1)}%"></span></div><span class="num" style="text-align:right">${t}</span></div>`).join('');
}
function ringSvg(frac, c) {
  const r = 34, C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 84 84" width="84" height="84" role="img" aria-label="${Math.round(frac * 100)} percent"><circle cx="42" cy="42" r="${r}" fill="none" stroke="var(--raised)" stroke-width="9"/>
    <circle cx="42" cy="42" r="${r}" fill="none" stroke="${c}" stroke-width="9" stroke-dasharray="${(C * Math.min(1, frac)).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 42 42)"/>
    <text x="42" y="47" text-anchor="middle" style="fill:var(--fg);font-size:15px;font-weight:600">${Math.round(frac * 100)}%</text></svg>`;
}

/* ---------- pages ---------- */
const head = (c, eyebrow, title, right) => `<div class="pagehead" style="--c:${c}"><div class="t"><span class="eyebrow">${eyebrow}</span><h1>${title}</h1></div>${right || ''}</div>`;
const periodSeg = () => `<div class="seg" role="group" aria-label="Period">${Object.entries({ week: 'Week', month: 'Month', year: 'Year', '12m': '12 months', all: 'All' }).map(([k, v]) => `<button data-period="${k}" aria-pressed="${P.period === k}">${v}</button>`).join('')}</div>`;
const roundsOfTr = t => t.dry ? 0 : t.guns.reduce((a, g) => a + g.r, 0);

function pageOverview() {
  const D = ST.D, F = ST.F, on = k => P.apps[k];
  const evP = F.ev.filter(e => inP(e.date)), rP = evP.reduce((a, e) => a + e.r, 0), trP = D.sr.trainings.filter(t => inP(t.date)), hP = trP.reduce((a, t) => a + t.h, 0);
  const lastTr = D.sr.trainings.slice().sort((a, b) => a.date.localeCompare(b.date)).pop();
  const stock = F.ammo.reduce((a, x) => a + Math.max(0, x.stock), 0), value = F.ammo.reduce((a, x) => a + Math.max(0, x.stock) * x.perRd, 0);
  const lastSvc = D.gs.service.slice().sort((a, b) => a.date.localeCompare(b.date)).pop();
  const br7 = D.fk.breath.filter(b => b.date > isoOf(new Date(dt(today()) - 7 * dayMs))).reduce((a, b) => a + b.sec, 0) / 60;
  const pf = F.pf, wk = pf.perWeekDone[pf.perWeekDone.length - 1], W = D.pf.weight, w30 = W.find(p => p.date >= isoOf(new Date(dt(today()) - 30 * dayMs)));
  const tiles = {
    sh: D.present.sh ? `<span class="big num">${fmtN(rP)} <small>rounds ${PERIOD_LABEL[P.period]}</small></span><span class="lines"><span><b>${trP.length}</b> trainings · <b>${hP}</b> h</span>${lastTr ? `<span>Last: <b>${fmtDs(lastTr.date)}</b> ${esc(lastTr.desc)}</span>` : ''}</span>` : '<span class="lines">No SR Shooting sheets in this file.</span>',
    gs: D.present.gs ? `<span class="big num">${fmtN(stock)} <small>rounds in stock</small></span><span class="lines"><span>Worth <b>€ ${fmtN(value)}</b> · <b>${F.guns.length}</b> guns</span>${lastSvc ? `<span>Last service: <b>${fmtDs(lastSvc.date)}</b> ${esc(gunName(lastSvc.weaponId))}</span>` : ''}</span>` : '<span class="lines">No SR GunSafe sheets in this file.</span>',
    fk: D.present.fk ? `<span class="big num">${Math.round(br7)} <small>min breathing, 7 days</small></span><span class="lines"><span><b>${D.fk.points.length}</b> saved points${F.dope ? ' · <b>1</b> drop profile' : ''}</span>${F.dope ? `<span>${esc(F.dope.load || 'Drop & wind')}, zero ${mDist(F.dope.zero)}</span>` : ''}</span>` : '<span class="lines">No SR Field Kit sheets in this file.</span>',
    pf: D.present.pf ? `<span class="big num">${wk}/${pf.perWeek} <small>sessions this week</small></span><span class="lines">${pf.plan ? `<span>Block ${pf.plan.block}, week <b>${Math.min(pf.week, pf.weeks)}/${pf.weeks}</b></span>` : ''}${pf.lastW ? `<span>Weight <b>${kg(pf.lastW.kg)}</b>${w30 && w30 !== pf.lastW ? ` (${kgD(pf.lastW.kg - w30.kg)} in 30 d)` : ''}</span>` : ''}</span>` : '<span class="lines">No SR Physical Fitness sheets in this file.</span>',
    dt: F.quote ? `<span class="lines" style="color:var(--fg);font-size:14.5px;line-height:1.35">“${esc(F.quote.text)}”</span><span class="lines"><span><b>${esc(F.quote.author)}</b> · ${D.dt.favs.length} favourites</span></span>` : '<span class="lines">–</span>',
  };
  const feed = [];
  D.sr.trainings.forEach(t => feed.push({ d: t.date, app: 'sh', t: `<b>${esc(t.desc || 'Training')}</b>${t.dry ? ' · dry fire' : ''} · ${t.guns.map(g => esc(g.w ? gunName(g.w) : g.name) + ' ' + g.r).join(', ')}` }));
  D.sr.results.forEach(r => feed.push({ d: r.date, app: 'sh', t: `<b>Drill</b> ${esc(r.drill)}${r.time != null ? ' · ' + r.time.toFixed(2) + ' s' : ''}` }));
  D.gs.service.forEach(s => feed.push({ d: s.date, app: 'gs', t: `<b>${esc(s.kind)}</b> ${esc(gunName(s.weaponId))}${s.note ? ' · ' + esc(s.note) : ''}` }));
  D.gs.moves.filter(m => /purchase/i.test(m.kind)).forEach(m => feed.push({ d: m.date, app: 'gs', t: `<b>Purchase</b> ${fmtN(m.qty)} × ${esc((F.ammo.find(a => a.id === m.munitionId) || {}).name || m.munitionId)}${m.price ? ', € ' + fmtN(m.price) : ''}` }));
  D.pf.activities.forEach(a => feed.push({ d: a.date, app: 'pf', t: `<b>${esc(a.name || a.type)}</b>${a.km ? ' ' + km(a.km) : ''}${a.min ? ', ' + Math.floor(a.min / 60) + ' h ' + Math.round(a.min % 60) + ' min' : ''}${a.kg ? ', ' + kg(a.kg) + ' pack' : ''}` }));
  D.pf.sessions.filter(s => s.done && s.date).forEach(s => feed.push({ d: s.date, app: 'pf', t: `<b>Session ${s.sess || ''} of week ${s.week || ''}</b> done` }));
  D.fk.breath.forEach(b => feed.push({ d: b.date, app: 'fk', t: `<b>Breathing</b> ${Math.round(b.sec / 60)} min` }));
  D.dt.favs.forEach(f => f.at && feed.push({ d: f.at.slice(0, 10), app: 'dt', t: `<b>Favourite saved</b> · ${esc(f.author || f.id)}` }));
  const fd = feed.filter(f => on(f.app) && f.d <= today()).sort((a, b) => b.d.localeCompare(a.d)).slice(0, 8);
  const col = k => APPS.find(a => a.k === k).c;
  const gunsRows = F.guns.map(w => { const f = F.gunFig(w.id), st = F.ammoFor(w.id).reduce((a, x) => a + Math.max(0, x.stock), 0);
    return `<tr class="click" data-gun="${esc(w.id)}"><td><span class="chip" style="--c:${gunCol(w.id)}"><i></i></span> <button class="link" data-gun="${esc(w.id)}">${esc(w.name)}</button><div class="small muted">${esc(w.caliber)}${w.type ? ' · ' + esc(w.type) : ''}</div></td>
      <td class="num r">${fmtN(f.total)}</td><td class="num r">${D.present.gs ? fmtN(f.since) : '–'}</td><td class="num r">${D.present.gs ? fmtN(st) : '–'}</td><td class="small">${f.lastShot ? fmtDs(f.lastShot) : '<span class="muted">none</span>'}</td></tr>`; }).join('');
  return head('var(--fg)', longDay(today()), 'Overview', periodSeg()) + `
  <div class="tiles">${APPS.filter(a => on(a.k)).map(a => `<button class="tile" data-go="${a.page}" style="--c:${a.c}"><span class="app">${a.name}</span>${tiles[a.k]}</button>`).join('')}</div>
  <div class="grid g-wide">
    ${on('sh') || on('gs') ? `<section class="panel"><header><h3>Rounds per month</h3><span class="muted small">last 12 months, by gun</span></header>${chartMonthly()}</section>` : ''}
    <section class="panel"><header><h3>Latest entries</h3><span class="muted small">all apps</span></header>
      ${fd.length ? `<div class="feed">${fd.map(f => `<div class="it" style="--c:${col(f.app)}"><span class="d">${fmtDs(f.d)}</span><i></i><span class="small">${f.t}</span></div>`).join('')}</div>` : '<div class="muted small">Nothing yet.</div>'}</section>
  </div>
  <section class="panel"><header><h3>Activity across apps</h3><span class="muted small">days with entries</span>${laneControls()}</header>${chartLanes()}</section>
  ${(on('sh') || on('gs')) && F.guns.length ? `<section class="panel"><header><h3>Guns</h3><span class="muted small">SR Shooting rounds + SR GunSafe service and ammo. Click a gun for its card.</span></header>
    <div class="tw"><table><thead><tr><th>Gun</th><th class="r">Rounds total</th><th class="r">Since cleaning</th><th class="r">Ammo that fits</th><th>Last shot</th></tr></thead><tbody>${gunsRows}</tbody></table></div></section>` : ''}`;
}

function pageShooting() {
  const D = ST.D, F = ST.F;
  if (!D.present.sh) return head('var(--c-sh)', 'SR Shooting', 'Shooting') + empty('SR Shooting', 'guns or trainings');
  const evP = F.ev.filter(e => inP(e.date)), rP = evP.reduce((a, e) => a + e.r, 0), trP = D.sr.trainings.filter(t => inP(t.date)), hP = trP.reduce((a, t) => a + t.h, 0);
  const trR = trP.reduce((a, t) => a + roundsOfTr(t), 0);
  const byGun = F.guns.map(w => [w.id, evP.filter(e => e.w === w.id).reduce((a, e) => a + e.r, 0)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...byGun.map(x => x[1]));
  const byTr = {}; trP.forEach(t => { const k = t.trainer || 'Own training'; byTr[k] = (byTr[k] || 0) + 1; });
  const resP = D.sr.results.slice().sort((a, b) => b.date.localeCompare(a.date));
  const best = {}; D.sr.results.forEach(r => { if (r.time != null && r.pass !== false) { const k = r.drill + '|' + r.weaponId; best[k] = Math.min(best[k] ?? 1e9, r.time); } });
  let rows = D.sr.trainings.filter(t => !ST.q || (t.desc + ' ' + t.trainer + ' ' + t.remarks + ' ' + t.guns.map(g => g.w ? gunName(g.w) : g.name).join(' ')).toLowerCase().includes(ST.q.toLowerCase()));
  const key = { date: t => t.date, desc: t => t.desc.toLowerCase(), h: t => t.h, r: t => roundsOfTr(t) }[ST.sort.k] || (t => t.date);
  rows = rows.slice().sort((a, b) => (key(a) > key(b) ? 1 : key(a) < key(b) ? -1 : 0) * ST.sort.d);
  const arrow = k => ST.sort.k === k ? (ST.sort.d > 0 ? ' ▲' : ' ▼') : '';
  const fitted = D.sr.barrels.filter(b => !b.removed);
  return head('var(--c-sh)', 'SR Shooting · Training, Drills, Gun Database', 'Shooting', periodSeg()) + `
  <div class="stats">
    <div class="stat" style="--c:var(--c-sh)"><span class="l">Rounds</span><span class="v">${fmtN(rP)}</span><span class="d">${PERIOD_LABEL[P.period]}</span></div>
    <div class="stat" style="--c:var(--c-sh)"><span class="l">Trainings</span><span class="v">${trP.length}</span><span class="d">${hP} h on the range</span></div>
    <div class="stat" style="--c:var(--c-sh)"><span class="l">Rounds per hour</span><span class="v">${hP ? Math.round(trR / hP) : '–'}</span><span class="d">in trainings</span></div>
    <div class="stat" style="--c:var(--c-dr)"><span class="l">Drills</span><span class="v">${D.sr.results.filter(r => inP(r.date)).length}</span><span class="d">${D.sr.results.filter(r => inP(r.date) && r.pass).length} passed</span></div>
    <div class="stat" style="--c:var(--c-sh)"><span class="l">All-time rounds</span><span class="v">${fmtN(F.guns.reduce((a, w) => a + F.gunFig(w.id).total, 0))}</span><span class="d">incl. before the log</span></div>
  </div>
  <div class="grid g2">
    <section class="panel"><header><h3>Rounds by gun</h3><span class="muted small">${PERIOD_LABEL[P.period]}</span></header>
      ${byGun.length ? bars(byGun.map(([id, v]) => [`<button class="link" data-gun="${esc(id)}">${esc(gunName(id))}</button>`, v, fmtN(v)]), max, 'var(--c-sh)') : '<p class="muted">No rounds in this period. Pick a longer period above.</p>'}
      <div class="small muted">Trainings with: ${Object.entries(byTr).map(([k, v]) => `${esc(k)} ${v}×`).join(' · ') || '–'}</div></section>
    <section class="panel"><header><h3>Barrel life</h3><span class="muted small">fitted barrels</span></header>
      ${fitted.length ? fitted.map(b => { const f = ST.F.barrelFig(b);
        return `<div style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span><button class="link" data-gun="${esc(b.weaponId)}">${esc(gunName(b.weaponId))}</button> · ${esc(b.name)}</span><span class="num small">${fmtN(f.used)} / ${fmtN(f.life)}</span></div>
        <div class="bar" style="--c:${f.frac > .8 ? 'var(--bad)' : f.frac > .6 ? 'var(--warn)' : 'var(--c-sh)'}"><span style="width:${Math.min(100, f.frac * 100).toFixed(1)}%"></span></div></div>`; }).join('') : '<p class="muted small">No barrels in the file.</p>'}
      <div class="small muted">Expected life from Barrels › Expected life rds, else the usual value for the calibre (as in SR Shooting).</div></section>
  </div>
  <div class="grid g2">
    <section class="panel"><header><h3 style="color:var(--c-dr)">Drill results</h3><span class="muted small">newest first</span></header>
      ${resP.length ? `<div class="tw" style="max-height:340px;overflow-y:auto"><table><thead><tr><th>Date</th><th>Drill</th><th>Gun</th><th class="r">Time s</th><th class="r">Hits</th><th>Result</th></tr></thead><tbody>
      ${resP.slice(0, 50).map(r => `<tr><td class="num">${fmtDs(r.date)}</td><td>${esc(r.drill)}</td><td>${esc(r.weaponId ? gunName(r.weaponId) : '')}</td><td class="num r">${r.time != null ? r.time.toFixed(2) : '–'}</td><td class="num r">${r.hits != null ? r.hits + (r.shots ? '/' + r.shots : '') : '–'}</td>
        <td>${r.pass === true ? '<span class="pill ok">Pass</span>' : r.pass === false ? '<span class="pill warn">Not passed</span>' : ''}${r.time != null && best[r.drill + '|' + r.weaponId] === r.time && r.pass !== false ? ' <span class="pill n">best</span>' : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small">No drill results yet.</p>'}</section>
    <section class="panel"><header><h3>Groups (datasheets)</h3><span class="muted small">extreme spread from the shots</span></header>
      ${D.sr.datasheets.length ? `<div class="tw" style="max-height:340px;overflow-y:auto"><table><thead><tr><th>Date</th><th>Gun · ammo</th><th class="r">Distance</th><th class="r">Group</th><th class="r">V0</th></tr></thead><tbody>
      ${D.sr.datasheets.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50).map(s => `<tr><td class="num">${fmtDs(s.date)}</td><td>${esc(s.weaponId ? gunName(s.weaponId) : s.gun)}<div class="small muted">${esc(s.ammo)}</div></td><td class="num r">${mDist(s.dist)}</td>
        <td class="num r">${s.esMm != null ? (s.dist ? (s.esMm / s.dist).toFixed(2) + ' mrad<div class="small muted">' + mm(s.esMm) + '</div>' : mm(s.esMm)) : '–'}</td><td class="num r">${mps(s.v0)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small">No datasheets yet.</p>'}</section>
  </div>
  <section class="panel"><header><h3>Trainings</h3><span class="muted small">${rows.length} of ${D.sr.trainings.length}</span><input type="search" id="q" placeholder="Search description, trainer, gun" value="${esc(ST.q)}" aria-label="Search trainings"></header>
    ${D.sr.trainings.length ? `<div class="tw" style="max-height:480px;overflow-y:auto"><table><thead><tr>
      <th class="sortable" data-sort="date">Date${arrow('date')}</th><th class="sortable" data-sort="desc">Description${arrow('desc')}</th><th>Trainer / organizer</th><th>Guns</th><th class="r sortable" data-sort="h">Hours${arrow('h')}</th><th class="r sortable" data-sort="r">Rounds${arrow('r')}</th></tr></thead><tbody>
    ${rows.map(t => `<tr><td class="num">${fmtD(t.date)}</td><td>${esc(t.desc)}${t.dry ? ' <span class="pill n">dry fire</span>' : ''}${t.remarks ? `<div class="small muted">${esc(t.remarks)}</div>` : ''}</td><td class="small">${esc(t.trainer) || '<span class="muted">–</span>'}</td>
      <td class="small">${t.guns.map(g => g.w ? `<button class="link" data-gun="${esc(g.w)}">${esc(gunName(g.w))}</button> ${g.r}` : `${esc(g.name)} ${g.r}`).join(' · ')}</td><td class="num r">${t.h || '–'}</td><td class="num r">${t.dry ? '–' : roundsOfTr(t)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted small">No trainings yet.</p>'}</section>`;
}

function pageGunSafe() {
  const D = ST.D, F = ST.F;
  if (!D.present.gs) return head('var(--c-gs)', 'SR GunSafe', 'GunSafe') + empty('SR GunSafe', 'service entries or ammunition');
  const stock = F.ammo.reduce((a, x) => a + Math.max(0, x.stock), 0), value = F.ammo.reduce((a, x) => a + Math.max(0, x.stock) * x.perRd, 0);
  const cal = {}; F.ammo.forEach(a => { const k = a.caliber || '?'; cal[k] = (cal[k] || 0) + Math.max(0, a.stock); });
  const spent = D.gs.moves.filter(m => /purchase/i.test(m.kind) && inP(m.date)).reduce((a, m) => a + (m.price || 0), 0);
  const priced = F.ammo.filter(a => a.buys.filter(b => b.price && b.qty).length >= 2).sort((a, b) => b.buys.length - a.buys.length)[0];
  let price = '<p class="muted small">Shows once one ammunition has two purchases with a price.</p>';
  if (priced) {
    const b = priced.buys.filter(x => x.price && x.qty), v = b.map(x => x.price / x.qty), mn = Math.min(...v) * .95, mx = Math.max(...v) * 1.05, Wd = 300, H = 110, l = 40;
    const X = i => l + (Wd - l - 20) * i / (b.length - 1), Y = p => 8 + (H - 30) * (1 - (p - mn) / (mx - mn || 1));
    price = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="Price per round over time">${[mn, (mn + mx) / 2, mx].map(p => `<line class="grid-l" x1="${l}" x2="${Wd - 10}" y1="${Y(p)}" y2="${Y(p)}"/><text x="${l - 5}" y="${Y(p) + 4}" text-anchor="end">${p.toFixed(2)}</text>`).join('')}
      <polyline points="${v.map((p, i) => X(i) + ',' + Y(p)).join(' ')}" fill="none" stroke="var(--c-gs)" stroke-width="2"/>${v.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p)}" r="4" fill="var(--c-gs)"><title>€ ${p.toFixed(3)}</title></circle><text x="${X(i)}" y="${H - 6}" text-anchor="middle">${fmtDs(b[i].date)}</text>`).join('')}</svg>
      <div class="small muted">${esc(priced.name)}: € per round = price ÷ rounds of each purchase.</div>`;
  }
  const owners = [...new Set(D.gs.owners.map(o => o.name))];
  return head('var(--c-gs)', 'SR GunSafe · Service log, ammo stock', 'GunSafe', periodSeg()) + `
  <div class="stats">
    <div class="stat" style="--c:var(--c-gs)"><span class="l">Guns</span><span class="v">${F.guns.length}</span><span class="d">${owners.length ? 'owners: ' + esc(owners.join(', ')) : 'no owners entered'}</span></div>
    <div class="stat" style="--c:var(--c-gs)"><span class="l">Ammo in stock</span><span class="v">${fmtN(stock)}</span><span class="d">${F.ammo.length} kinds</span></div>
    <div class="stat" style="--c:var(--c-gs)"><span class="l">Stock value</span><span class="v">€ ${fmtN(value)}</span><span class="d">at last price paid</span></div>
    <div class="stat" style="--c:var(--c-gs)"><span class="l">Spent on ammo</span><span class="v">€ ${fmtN(spent)}</span><span class="d">${PERIOD_LABEL[P.period]}</span></div>
  </div>
  <section class="panel"><header><h3>Guns and service</h3></header>
    <div class="tw"><table><thead><tr><th>Gun</th><th>Owner(s)</th><th class="r">Rounds total</th><th class="r">Since cleaning</th><th>Last cleaning</th><th>Last service entry</th></tr></thead><tbody>
    ${F.guns.map(w => { const f = F.gunFig(w.id), s = D.gs.service.filter(x => x.weaponId === w.id).sort((a, b) => b.date.localeCompare(a.date))[0];
      return `<tr class="click" data-gun="${esc(w.id)}"><td><button class="link" data-gun="${esc(w.id)}">${esc(w.name)}</button><div class="small muted">${esc(w.caliber)}</div></td><td class="small">${esc(f.owners.join(', ')) || '<span class="muted">–</span>'}</td>
        <td class="num r">${fmtN(f.total)}</td><td class="num r">${fmtN(f.since)}</td><td class="num small">${f.lastClean ? fmtD(f.lastClean) : '–'}</td><td class="small">${s ? `${fmtDs(s.date)} · ${esc(s.kind)}${s.note ? ': ' + esc(s.note) : ''}` : '<span class="muted">none</span>'}</td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="small muted">Since cleaning: rounds after the last service entry with “Cleaning done” (SR Shooting trainings on the cleaning day count as before, as in GunSafe). No reminders.</div></section>
  <div class="grid g2">
    <section class="panel"><header><h3>Stock by calibre</h3></header>${Object.keys(cal).length ? bars(Object.entries(cal).sort((a, b) => b[1] - a[1]).map(([c, v]) => [esc(c), v, fmtN(v)]), Math.max(1, ...Object.values(cal)), 'var(--c-gs)') : '<p class="muted small">No ammunition moves yet.</p>'}
      <div class="small muted">Per gun: ${F.guns.map(w => `${esc(w.name)} ${fmtN(F.ammoFor(w.id).reduce((a, x) => a + Math.max(0, x.stock), 0))}`).join(' · ')}</div></section>
    <section class="panel"><header><h3>Price per round</h3></header>${price}</section>
  </div>
  <section class="panel"><header><h3>Ammunition</h3></header>
    ${F.ammo.length ? `<div class="tw"><table><thead><tr><th>Ammunition</th><th>Calibre</th><th class="r">In stock</th><th class="r">Bought</th><th class="r">€ / round</th><th>Last purchase</th></tr></thead><tbody>
    ${F.ammo.map(a => `<tr><td>${esc(a.name)}</td><td class="small">${esc(a.caliber)}</td><td class="num r">${fmtN(a.stock)}</td><td class="num r">${fmtN(a.bought)}</td><td class="num r">${a.perRd ? a.perRd.toFixed(2) : '–'}</td>
      <td class="small">${a.last ? `${fmtD(a.last.date)} · ${fmtN(a.last.qty)} rds${a.last.price ? ' · € ' + fmtN(a.last.price) : ''}${a.last.shop ? ' · ' + esc(a.last.shop) : ''}` : '–'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted small">No ammunition moves yet.</p>'}</section>`;
}

function pageFieldKit() {
  const D = ST.D, F = ST.F;
  if (!D.present.fk) return head('var(--c-fk)', 'SR Field Kit', 'Field Kit') + empty('SR Field Kit', 'points, breathing or drop data');
  const days = []; for (let i = 13; i >= 0; i--) days.push(isoOf(new Date(dt(today()) - i * dayMs)));
  const per = days.map(d => D.fk.breath.filter(b => b.date === d).reduce((a, b) => a + b.sec, 0) / 60), mx = Math.max(1, ...per);
  const dp = F.dope, sel = dp ? dp.rows.filter(r => r.x % 100 === 0 || dp.rows.length <= 8).slice(0, 12) : [];
  return head('var(--c-fk)', 'SR Field Kit · Drop & wind, points, breathing', 'Field Kit') + `
  <div class="grid g2">
    <section class="panel"><header><h3>Drop card</h3><span class="muted small">from Drop & wind</span></header>
      ${dp ? `<div class="small">${esc(dp.load || 'Load')} · ${dp.model} BC ${dp.bc} · V0 ${mps(dp.v0)} · zero ${mDist(dp.zero)} · sight height ${mm((dp.sightCm || 0) * 10)}</div>
        <div class="tw"><table><thead><tr><th>Distance</th>${sel.map(r => `<th class="r">${mDist(r.x)}</th>`).join('')}</tr></thead><tbody>
          <tr><td class="small">Elevation mrad</td>${sel.map(r => `<td class="num r">${r.elev.toFixed(1)}</td>`).join('')}</tr>
          <tr><td class="small">Wind mrad</td>${sel.map(r => `<td class="num r">${r.wind.toFixed(1)}</td>`).join('')}</tr></tbody></table></div>
        <div class="small muted">Elevation: dial up. Wind: ${dp.wind} km/h from ${dp.clock} o'clock, hold into the wind. ${dp.temp} °C, ${dp.alt} m altitude. Same solver as the app.${dp.subsonicM ? ' Subsonic from ' + mDist(dp.subsonicM) + '.' : ''}</div>`
      : '<p class="muted small">No Drop & wind data saved in Field Kit yet.</p>'}</section>
    <section class="panel"><header><h3>Breathing</h3><span class="muted small">minutes per day, last 14 days</span></header>
      <svg viewBox="0 0 300 110" width="100%" role="img" aria-label="Breathing minutes per day">${per.map((v, i) => { const h = v / mx * 76; return v ? `<rect x="${12 + i * 20}" y="${88 - h}" width="14" height="${h}" fill="var(--c-fk)"><title>${fmtDs(days[i])}: ${Math.round(v)} min</title></rect><text x="${19 + i * 20}" y="${84 - h}" text-anchor="middle">${Math.round(v)}</text>` : ''; }).join('')}
        <line class="grid-l" x1="8" x2="292" y1="88" y2="88"/><text x="12" y="104">${fmtDs(days[0])}</text><text x="292" y="104" text-anchor="end">today</text></svg>
      <div class="small muted">${Math.round(per.reduce((a, b) => a + b, 0))} min in 14 days on ${per.filter(Boolean).length} days · ${Math.round(D.fk.breath.reduce((a, b) => a + b.sec, 0) / 60)} min in all.</div></section>
  </div>
  <section class="panel"><header><h3>Saved points</h3></header>
    ${D.fk.points.length ? `<div class="tw"><table><thead><tr><th>Name</th><th class="r">Latitude</th><th class="r">Longitude</th><th>MGRS</th></tr></thead><tbody>
    ${D.fk.points.map(p => `<tr><td>${esc(p.name)}</td><td class="num r">${p.lat != null ? p.lat.toFixed(5) : '–'}</td><td class="num r">${p.lon != null ? p.lon.toFixed(5) : '–'}</td><td class="num">${esc(p.mgrs)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No saved points.</p>'}
    <div class="small muted">Maps and routes stay in the Map Manager.</div></section>`;
}

function pageFitness() {
  const D = ST.D, F = ST.F, pf = F.pf;
  if (!D.present.pf) return head('var(--c-pf)', 'SR Physical Fitness', 'Physical Fitness') + empty('SR Physical Fitness', 'sessions or body data');
  const done8 = pf.perWeekDone.reduce((a, b) => a + b, 0), plan8 = pf.perWeek * pf.perWeekDone.length, W = D.pf.weight, w0 = W.find(x => x.date >= isoOf(new Date(dt(today()) - 90 * dayMs)));
  const bh = 26, maxS = Math.max(pf.perWeek, ...pf.perWeekDone), sc = 78 / maxS;
  return head('var(--c-pf)', 'SR Physical Fitness · Plan, sessions, body', 'Physical Fitness') + `
  <div class="stats">
    <div class="stat" style="--c:var(--c-pf)"><span class="l">${pf.plan ? 'Block ' + pf.plan.block : 'Plan'}</span><span class="v">${pf.plan ? 'Week ' + Math.min(pf.week, pf.weeks) + '/' + pf.weeks : '–'}</span><span class="d">${pf.perWeek} sessions${pf.minutes ? ' × ' + pf.minutes + ' min' : ''} per week</span></div>
    <div class="stat" style="--c:var(--c-pf)"><span class="l">Sessions, 8 weeks</span><span class="v">${done8}/${plan8}</span><span class="d">${plan8 ? Math.round(done8 / plan8 * 100) : 0} % done</span></div>
    <div class="stat" style="--c:var(--c-pf)"><span class="l">Weight</span><span class="v">${pf.lastW ? kg(pf.lastW.kg) : '–'}</span><span class="d">${pf.lastW && w0 && w0 !== pf.lastW ? kgD(pf.lastW.kg - w0.kg) + ' in 3 months' : pf.lastW ? fmtD(pf.lastW.date) : 'no entries'}</span></div>
    <div class="stat" style="--c:var(--c-pf)"><span class="l">Mobility streak</span><span class="v">${pf.streak} day${pf.streak === 1 ? '' : 's'}</span><span class="d">daily mobility block</span></div>
  </div>
  <div class="grid g3">
    <section class="panel"><header><h3>Sessions per week</h3></header>
      <svg viewBox="0 0 260 120" width="100%" role="img" aria-label="Sessions per week, last 8 weeks">
        <line class="grid-l" x1="20" x2="256" y1="${100 - pf.perWeek * sc}" y2="${100 - pf.perWeek * sc}" stroke-dasharray="4 3"/><text x="16" y="${104 - pf.perWeek * sc}" text-anchor="end">${pf.perWeek}</text>
        ${pf.perWeekDone.map((v, i) => `<rect x="${28 + i * 28}" y="${100 - v * sc}" width="18" height="${v * sc}" fill="var(--c-pf)" opacity="${i === 7 ? .5 : 1}"><title>Week of ${fmtDs(pf.weekStarts[i])}: ${v} sessions</title></rect><text x="${37 + i * 28}" y="114" text-anchor="middle">${fmtDs(pf.weekStarts[i]).slice(0, 2)}</text>`).join('')}
        <line class="grid-l" x1="20" x2="256" y1="100" y2="100"/></svg>
      <div class="small muted">Weeks from Monday (the date under each bar). Light bar: this week so far. Dashed line: your sessions per week.</div></section>
    <section class="panel"><header><h3>Weight</h3><span class="muted small">last 6 months</span></header>${sparkWeight()}</section>
    <section class="panel"><header><h3>Drinks today</h3></header>
      <div class="ring">${ringSvg(pf.drinksToday / pf.drinkGoal, 'var(--c-pf)')}<div><div class="num" style="font-size:20px;font-weight:600">${L(pf.drinksToday)}</div><div class="small muted">of ${L(pf.drinkGoal)} goal</div></div></div>
      <div class="small muted">From PF_Drinks: what the phone had written into the file when it last synced.</div></section>
  </div>
  <div class="grid g2">
    <section class="panel"><header><h3>Last session</h3><span class="muted small">${pf.lastSetDay ? fmtD(pf.lastSetDay) : ''}</span></header>
      ${pf.lastSets.length ? `<div class="tw"><table><thead><tr><th>Exercise</th><th>Load</th><th class="r">Sets × reps</th></tr></thead><tbody>${pf.lastSets.map(s => `<tr><td>${esc(s.ex)}</td><td class="num">${s.kg ? kg(s.kg) : 'body weight'}</td>
        <td class="num r">${s.sets} × ${s.reps.length ? (new Set(s.reps).size === 1 ? s.reps[0] : s.reps.join('/')) : s.sec ? s.sec + ' s' : '–'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No sets logged yet.</p>'}</section>
    <section class="panel"><header><h3>Other activities</h3></header>
      ${D.pf.activities.length ? `<div class="tw"><table><thead><tr><th>Date</th><th>Activity</th><th class="r">Distance</th><th class="r">Time</th><th class="r">Pack</th></tr></thead><tbody>${D.pf.activities.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).map(a => `<tr><td class="num">${fmtDs(a.date)}</td><td>${esc(a.name || a.type)}</td>
        <td class="num r">${a.km ? km(a.km) : '–'}</td><td class="num r">${a.min ? Math.floor(a.min / 60) + ':' + String(Math.round(a.min % 60)).padStart(2, '0') + ' h' : '–'}</td><td class="num r">${a.kg ? kg(a.kg) : '–'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">No activities logged yet.</p>'}</section>
  </div>`;
}

function pageThoughts() {
  const D = ST.D, F = ST.F, q = F.quote;
  return head('var(--c-dt)', 'SR Daily Thoughts', 'Daily Thoughts') + `
  <section class="panel"><header><h3>Thought of the day</h3><span class="muted small">${fmtD(today())}</span></header>
    ${q ? `<blockquote class="quote" style="margin:0">“${esc(q.text)}”<cite>${esc(q.author)} · ${esc(q.ref)}</cite></blockquote>` : '–'}
    <div class="small muted">The same quote the phone shows today (same quotes and day order as SR Daily Thoughts 0.3.1).</div></section>
  <section class="panel"><header><h3>Favourites</h3><span class="muted small">${D.dt.favs.length}</span></header>
    ${D.dt.favs.length ? `<div class="tw"><table><thead><tr><th>Saved</th><th>Author</th><th>Quote</th></tr></thead><tbody>${D.dt.favs.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map(f => `<tr><td class="num">${f.at ? fmtDs(f.at.slice(0, 10)) : '–'}</td><td>${esc(f.author)}</td><td>${esc(f.text)}${f.note ? `<div class="small muted">${esc(f.note)}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : D.present.dt ? '<p class="muted small">No favourites saved yet.</p>' : empty('SR Daily Thoughts', 'favourites')}</section>`;
}

function pageData() {
  const D = ST.D, f = ST.file || {};
  const C = { sh: 'var(--c-sh)', gs: 'var(--c-gs)', fk: 'var(--c-fk)', pf: 'var(--c-pf)', dt: 'var(--c-dt)', shared: 'var(--muted)', other: 'var(--muted)' };
  const groups = APPS.map(a => ({ k: a.k, name: a.name })).concat([{ k: 'shared', name: 'Shared' }, { k: 'other', name: 'Other sheets' }]);
  return head('var(--fg)', 'Where the dashboard reads from', 'Data file') + `
  <section class="panel"><header><h3>database.xlsx</h3>${ST.err ? '<span class="pill bad">Not read</span>' : `<span class="pill ok">Read ${ST.readAt ? ST.readAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}</span>`}</header>
    ${ST.err ? `<div class="err">${esc(ST.err)}</div>` : ''}
    <dl class="kv"><dt>File</dt><dd class="mono small" style="word-break:break-all">${esc(f.path || f.name || '–')}</dd>
      <dt>Last change in file</dt><dd>${f.mtime ? new Date(f.mtime).toLocaleString('en-GB') : '–'}</dd><dt>Size</dt><dd>${f.size ? fmtN(f.size / 1024) + ' KB' : '–'}</dd>
      <dt>Reads</dt><dd>at start, when the file changes (checked every 10 seconds), when the window comes to the front, and with Reload (F5)</dd>
      <dt>Writes</dt><dd><b>Never.</b> The dashboard only reads. To change data, use the app or ${LNX ? 'LibreOffice / Excel' : 'Excel'}.</dd></dl>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${N ? `<button class="btn primary" data-act="excel">Open in ${LNX ? 'LibreOffice' : 'Excel'}</button><button class="btn" data-act="folder">Show in folder</button>` : ''}<button class="btn" data-act="choose">Choose another file…</button></div></section>
  ${D ? `<section class="panel"><header><h3>Sheets found</h3><span class="muted small">${D.sheets.length} sheets · dashed = hidden</span></header>
    ${groups.filter(g => D.sheets.some(s => s.app === g.k)).map(g => `<div style="display:flex;flex-direction:column;gap:6px"><span class="eyebrow" style="color:${C[g.k]}">${g.name}</span><div class="sheetlist">${D.sheets.filter(s => s.app === g.k).map(s => `<div class="${s.hidden ? 'hid' : ''}" style="--c:${C[s.app]}"><span>${esc(s.name)}</span><span class="num muted">${/^_(StoicRanger|.._Data)$/.test(s.name) ? 'JSON' : s.rows}</span></div>`).join('')}</div></div>`).join('')}
    <div class="small muted">Rows per sheet (without the header). ${D.tombs.length} entries in _Deleted (deleted on a device) are left out of every number.${APPS.filter(a => !D.present[a.k]).length ? ' No sheets from: ' + APPS.filter(a => !D.present[a.k]).map(a => a.name).join(', ') + '.' : ''}</div></section>` : ''}`;
}

function pageSettings() {
  return head('var(--fg)', 'Stoic Ranger Dashboard', 'Settings') + `
  <section class="panel"><header><h3>Apps on the dashboard</h3></header>
    <div class="small muted">The dashboard shows an app only when it is ticked here.</div>
    ${APPS.map(a => `<label class="check"><input type="checkbox" id="app-${a.k}" data-app="${a.k}" ${P.apps[a.k] ? 'checked' : ''}><span class="chip" style="--c:${a.c}"><i></i></span>${a.name}${ST.D && !ST.D.present[a.k] ? ' <span class="small muted">(no sheets in this file)</span>' : ''}</label>`).join('')}</section>
  <section class="panel"><header><h3>Display</h3></header>
    <div class="set-row"><span class="lab"><b>Theme</b><span class="small muted">Follows ${LNX ? 'the system' : 'Windows'} unless you pick one.</span></span><div class="seg">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([k, v]) => `<button data-theme-set="${k}" aria-pressed="${P.theme === k}">${v}</button>`).join('')}</div></div>
    <div class="set-row"><span class="lab"><b>Units</b><span class="small muted">The data is always metric. Imperial only changes what you see.</span></span><div class="seg">${[['metric', 'Metric'], ['imperial', 'Imperial']].map(([k, v]) => `<button data-units="${k}" aria-pressed="${P.units === k}">${v}</button>`).join('')}</div></div>
    <div class="set-row"><span class="lab"><b>Start page</b></span><select id="startpage">${[['overview', 'Overview'], ['analysis', 'Analysis']].concat(APPS.map(a => [a.page, a.short])).map(([k, v]) => `<option value="${k}" ${P.start === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></section>
  <section class="panel"><header><h3>Data file</h3></header>
    <div class="set-row"><span class="lab"><b>database.xlsx</b><span class="small muted">The shared file of the Stoic Ranger apps, e.g. in your Nextcloud folder. Only read, never changed.</span></span><span class="mono small" style="word-break:break-all;max-width:420px">${esc((ST.file && (ST.file.path || ST.file.name)) || 'none chosen')}</span><button class="btn" data-act="choose">Choose…</button></div></section>
  <section id="lockBox"></section>
  <section class="panel"><header><h3>About</h3></header><div class="small muted">Stoic Ranger Dashboard ${esc(version())}. Reads SR Shooting 1.4, SR GunSafe 0.1, SR Field Kit 0.4, SR Physical Fitness 0.4 and SR Daily Thoughts 0.3 sheets.</div></section>`;
}

function pageWelcome() {
  return `<div class="welcome">${head('var(--fg)', 'Stoic Ranger Dashboard', 'Choose your database.xlsx')}
    <p>The dashboard shows one overview of all your Stoic Ranger apps from the shared <b>database.xlsx</b>. It only reads the file and never changes it.</p>
    ${ST.err ? `<div class="err">${esc(ST.err)}</div>` : ''}
    <div><button class="btn primary" data-act="choose">Choose database.xlsx…</button></div>
    <p class="small muted">Tip: if your phones sync with Nextcloud, choose the database.xlsx in your Nextcloud folder on this PC; the dashboard follows every change.</p></div>`;
}

/* ---------- Analysis (0.2.0): patterns across the apps, figures from js/analysis.js ---------- */
const AN_TABS = { precision: 'Precision over time', barrel: 'Barrel wear', ammo: 'Ammunition & lots', fitness: 'Fitness × shooting', costs: 'Volume & costs', patterns: 'Find patterns' };
const AN_RANGES = { h: ['6 months', 182], y: ['12 months', 365], all: ['All', 0] };
const anFrom = () => P.anRange === 'all' || !AN_RANGES[P.anRange] ? '0000-01-01' : SRAN.add(today(), -AN_RANGES[P.anRange][1]);
const inAn = d => d >= anFrom() && d <= today();
const angU = () => imp() ? 'MOA' : 'mrad', angV = v => imp() ? v * 3.4377 : v, ang = (v, d = 2) => v == null ? '–' : angV(v).toFixed(d) + ' ' + angU();
const STRENGTH = { clear: ['ok', 'Clear pattern'], weak: ['warn', 'Weak pattern'], none: ['n', 'No pattern'], few: ['n', 'Too few data'], calc: ['ok', 'Calculated'] };
const finding = (txt, st, sub) => `<div class="finding"><div><span class="pill ${STRENGTH[st][0]}">${STRENGTH[st][1]}</span></div><div><div class="ft">${txt}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div></div>`;
const usedSheets = list => `<div class="used"><span class="eyebrow">Uses</span>${list.map(([app, sh]) => `<span class="usedchip" style="--c:var(--c-${app})"><i></i>${sh}</span>`).join('')}</div>`;
const anStats = (list, c) => `<div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr))">${list.map(([l, v, d, cc]) => `<div class="stat" style="--c:${cc || c}"><span class="l">${l}</span><span class="v">${v}</span><span class="d">${d || ''}</span></div>`).join('')}</div>`;
const anEmpty = (b, s) => `<div class="empty"><b>${b}</b><span>${s}</span></div>`;
const NO_GROUPS = anEmpty('No groups with shot positions in this file yet.', 'Groups come from SR Shooting datasheets that have their shots marked (Shots sheet, X/Y mm), for example after Score a target.');
function anTicks(min, max, n = 4) {
  const span = (max - min) || 1, s0 = span / n, mag = 10 ** Math.floor(Math.log10(s0)), st = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= s0);
  const out = []; for (let v = Math.floor(min / st) * st; v <= Math.ceil(max / st) * st + st * 1e-9; v += st) out.push(+v.toFixed(10)); return out;
}
/* one y axis: dots + optional lines and vertical markers. o: { pts:[{x,y,c,tip}], xDate, x0, x1, y0, yFmt, xFmt, yLab, xLab, lines, vmarks, w, h } */
function anPlot(o) {
  if (!o.pts.length && !(o.lines || []).some(l => l.pts.length > 1)) return anEmpty('No data for this choice.', 'Pick another gun or a longer range.');
  const Wd = o.w || 760, H = o.h || 270, l = 50, r = 70, tp = 14, bt = o.xLab ? 42 : 28;
  const allX = o.pts.map(p => p.x).concat(...(o.lines || []).map(L => L.pts.map(p => p[0])), (o.vmarks || []).map(m => m.x));
  const allY = o.pts.map(p => p.y).concat(...(o.lines || []).map(L => L.pts.map(p => p[1])));
  let x0 = o.x0 != null ? o.x0 : Math.min(...allX), x1 = o.x1 != null ? o.x1 : Math.max(...allX); if (x0 === x1) { x0 -= o.xDate ? 15 * dayMs : 1; x1 += o.xDate ? 15 * dayMs : 1; }
  const yt = anTicks(o.y0 != null ? o.y0 : Math.min(...allY), Math.max(...allY), 4), y0 = yt[0], y1 = yt[yt.length - 1] === y0 ? y0 + 1 : yt[yt.length - 1];
  const X = v => l + (Wd - l - r) * (v - x0) / (x1 - x0), Y = v => tp + (H - tp - bt) * (1 - (v - y0) / (y1 - y0));
  let s = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="${esc(o.aria || o.yLab || '')}">`;
  yt.forEach(v => s += `<line class="grid-l" x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${(o.yFmt || (z => z))(v)}</text>`);
  if (o.xDate) {
    const a = new Date(x0), b = new Date(x1), ms = [];
    for (let d = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 1)); d <= b; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) ms.push(d);
    const every = Math.max(1, Math.ceil(ms.length / 9));
    ms.forEach((d, i) => { if (i % every) return; const xx = X(+d); s += `<line class="grid-l" x1="${xx}" x2="${xx}" y1="${tp}" y2="${H - bt}" stroke-dasharray="2 3"/><text x="${xx}" y="${H - bt + 16}" text-anchor="middle">${MON[d.getUTCMonth()]}${d.getUTCMonth() === 0 ? " '" + String(d.getUTCFullYear()).slice(2) : ''}</text>`; });
  } else anTicks(x0, x1, 6).filter(v => v >= x0 && v <= x1).forEach(v => s += `<text x="${X(v)}" y="${H - bt + 16}" text-anchor="middle">${(o.xFmt || fmtN)(v)}</text>`);
  if (o.xLab) s += `<text x="${l + (Wd - l - r) / 2}" y="${H - 6}" text-anchor="middle">${esc(o.xLab)}</text>`;
  if (o.yLab) s += `<text x="${l}" y="${tp - 3}" style="font-size:10.5px">${esc(o.yLab)}</text>`;
  (o.vmarks || []).forEach(m => { const xx = X(m.x); s += `<line x1="${xx}" x2="${xx}" y1="${tp}" y2="${H - bt}" stroke="${m.c || 'var(--muted)'}" stroke-width="1.5" stroke-dasharray="5 3"><title>${esc(m.tip || m.label)}</title></line><text x="${xx + 4}" y="${tp + 10}" style="fill:var(--fg);font-size:10.5px">${esc(m.label)}</text>`; });
  (o.lines || []).forEach(Ln => { if (Ln.pts.length < 2) return; s += `<polyline points="${Ln.pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}" fill="none" stroke="${Ln.c}" stroke-width="2" ${Ln.dash ? 'stroke-dasharray="6 4"' : ''} stroke-linejoin="round"/>`;
    if (Ln.label) { const e = Ln.pts[Ln.pts.length - 1]; s += `<text x="${X(e[0]) + 6}" y="${Y(e[1]) + 4}" style="fill:var(--fg);font-size:10.5px">${esc(Ln.label)}</text>`; } });
  o.pts.forEach(p => { const cx = X(p.x).toFixed(1), cy = Y(p.y).toFixed(1); s += `<g><circle cx="${cx}" cy="${cy}" r="10" fill="transparent"/><circle cx="${cx}" cy="${cy}" r="4.5" fill="${p.c}" stroke="var(--surface)" stroke-width="2"/><title>${esc(p.tip)}</title></g>`; });
  return s + '</svg>';
}
const anGun = A => { if (!A.groupGuns.includes(P.anGun)) P.anGun = A.groupGuns[0] || ''; return P.anGun; };
const gunSegAn = A => A.groupGuns.length ? `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span class="eyebrow">Gun</span><div class="seg" role="group" aria-label="Gun">${A.groupGuns.map(id => `<button data-angun="${esc(id)}" aria-pressed="${P.anGun === id}"><span class="chip" style="--c:${gunCol(id)}"><i></i></span> ${esc(gunName(id))}</button>`).join('')}</div></div>` : '';

function anPrecision(A) {
  const w = anGun(A); if (!w) return NO_GROUPS;
  const gs = A.groups.filter(g => g.w === w && inAn(g.date)), c = gunCol(w);
  if (!gs.length) return anEmpty('No groups with this gun in this range.', 'Pick a longer range.');
  const roll = gs.map((g, i) => [+dt(g.date), SRAN.mean(gs.slice(Math.max(0, i - 4), i + 1).map(x => x.mrad))]);
  const k = Math.min(5, Math.floor(gs.length / 2)), first = SRAN.mean(gs.slice(0, k).map(g => g.mrad)), last = SRAN.mean(gs.slice(-k).map(g => g.mrad));
  const L = SRAN.lin(gs.map(g => [SRAN.between(gs[0].date, g.date), g.mrad])), st = SRAN.strength(L ? L.r : 0, gs.length);
  const svc = ST.D.gs.service.filter(s => s.weaponId === w && s.date >= gs[0].date && s.date <= today());
  const best = gs.slice().sort((a, b) => a.mrad - b.mrad)[0], dists = [...new Set(gs.map(g => g.dist))].sort((a, b) => a - b);
  const txt = gs.length < 2 ? `One group so far with the <b>${esc(gunName(w))}</b>: <b>${ang(gs[0].mrad)}</b> at ${mDist(gs[0].dist)}.`
    : `Your groups with the <b>${esc(gunName(w))}</b> went from <b>${ang(first)}</b> to <b>${ang(last)}</b> (average of the first and last ${k}): <b>${Math.abs((last - first) / first * 100).toFixed(0)} % ${last < first ? 'smaller' : 'larger'}</b>.`;
  return finding(txt, gs.length < 2 ? 'few' : st, gs.length < 8 ? 'Fewer than 8 groups: treat this as a first impression.' : 'See Barrel wear and Ammunition & lots for possible reasons.') + `<div class="grid g-wide">
    <section class="panel"><header><h3>Group size</h3><span class="muted small">extreme spread, smaller is better</span><button class="btn" data-antable="1" style="font-size:13px;padding:4px 10px">${P.anTable ? 'Hide table' : 'Show as table'}</button></header>
      ${anPlot({ pts: gs.map(g => ({ x: +dt(g.date), y: angV(g.mrad), c, tip: `${fmtD(g.date)} · ${ang(g.mrad)} = ${mm(g.esMm)} at ${mDist(g.dist)} · ${g.shots} shots · ${g.ammo}${g.lot ? ' ' + g.lot : ''}` })),
        lines: gs.length > 2 ? [{ pts: roll.map(p => [p[0], angV(p[1])]), c: 'var(--fg)', label: 'avg of 5' }] : [], vmarks: svc.map(s => ({ x: +dt(s.date), label: s.clean ? 'cleaned' : 'service', tip: `${fmtD(s.date)} ${s.kind}: ${s.note}`, c: 'var(--c-gs)' })),
        xDate: true, y0: 0, yFmt: v => v.toFixed(v < 1 ? 2 : 1), yLab: angU(), aria: 'Group size over time' })}
      <div class="legend"><span class="chip" style="--c:${c}"><i style="border-radius:50%"></i>one group</span>${gs.length > 2 ? '<span class="chip" style="--c:var(--fg)"><i style="height:2px"></i>average of the last 5</span>' : ''}${svc.length ? '<span class="chip" style="--c:var(--c-gs)"><i style="height:2px"></i>GunSafe service log</span>' : ''}</div>
      ${P.anTable ? `<div class="tw"><table><thead><tr><th>Date</th><th>Distance</th><th class="r">Group</th><th class="r">Spread</th><th class="r">Shots</th><th>Ammunition</th><th class="r">V0</th></tr></thead><tbody>${gs.slice().reverse().map(g => `<tr><td class="num">${fmtD(g.date)}</td><td class="num">${mDist(g.dist)}</td><td class="num r">${ang(g.mrad)}</td><td class="num r">${mm(g.esMm)}</td><td class="num r">${g.shots}</td><td class="small">${esc(g.ammo)}${g.lot ? ' · ' + esc(g.lot) : ''}</td><td class="num r">${mps(g.v0)}</td></tr>`).join('')}</tbody></table></div>` : ''}</section>
    <section class="panel"><header><h3>${esc(gunName(w))}</h3></header>
      ${anStats([['Groups', gs.length, dists.map(d => mDist(d)).join(', ')], ['Best', ang(best.mrad), fmtDs(best.date)], ['Average', ang(SRAN.mean(gs.map(g => g.mrad))), ''], ['Trend', L ? (L.b > 0 ? '+' : '') + angV(L.b * 30).toFixed(3) : '–', angU() + ' per month']], c)}
      <div class="small muted">mrad does not depend on the distance, so all groups share one chart. 1 mrad = 10 mm at 10 m = 10 cm at 100 m. Imperial display shows MOA.</div>
      ${usedSheets([['sh', 'Datasheets'], ['sh', 'Shots (X/Y mm)'], ['gs', 'GS_Service_Log']])}</section></div>`;
}

function anBarrel(A) {
  const w = anGun(A); if (!w) return NO_GROUPS;
  const gs = A.groups.filter(g => g.w === w && inAn(g.date) && g.barrel != null), c = gunCol(w);
  const now = A.barrelRounds(w, today()), L = SRAN.lin(gs.map(g => [g.barrel, g.mrad])), st = SRAN.strength(L ? L.r : 0, gs.length);
  const minX = gs.length ? Math.min(...gs.map(g => g.barrel)) : 0, maxX = gs.length ? Math.max(...gs.map(g => g.barrel)) : 0, span = maxX - minX;
  let txt, sub = 'A pattern, not proof: ammunition, weather and your own form change too.';
  if (gs.length < 3 || span < 200) txt = `The groups so far cover only <b>${fmtN(span)}</b> rounds of barrel use: too little to see wear.`;
  else { txt = `Per 1 000 rounds on the barrel the groups ${L.b >= 0 ? 'grew' : 'shrank'} by about <b>${angV(Math.abs(L.b * 1000)).toFixed(3)} ${angU()}</b> (r = ${L.r.toFixed(2)}, ${gs.length} groups).`;
    if (L.b < 0) sub = 'Groups got smaller while the barrel aged: most likely your skill improving, not the barrel.';
    else if (now && now.life && L.b > 0) { const lim = L.a + L.b * now.life; sub = `If it goes on like this, the average group is about ${ang(lim, 2)} at the barrel's expected life of ${fmtN(now.life)} rounds. ` + sub; } }
  const used = now && now.life ? Math.min(1, now.rounds / now.life) : null;
  const changes = F => F.barrelsOf(w).filter(b => b.installed && inAn(b.installed));
  return finding(txt, gs.length < 3 || span < 200 ? 'few' : st, sub) + `<div class="grid g-wide">
    <section class="panel"><header><h3>Group size against barrel rounds</h3><span class="muted small">each dot one group</span></header>
      ${anPlot({ pts: gs.map(g => ({ x: g.barrel, y: angV(g.mrad), c, tip: `${fmtD(g.date)} · ${g.barrelName}: ${fmtN(g.barrel)} rounds · ${ang(g.mrad)}` })),
        lines: L && gs.length >= 3 && span >= 200 ? [{ pts: [[minX, angV(L.a + L.b * minX)], [maxX, angV(L.a + L.b * maxX)]], c: 'var(--fg)', dash: true, label: 'trend' }] : [],
        y0: 0, yFmt: v => v.toFixed(v < 1 ? 2 : 1), xFmt: v => fmtN(v), yLab: angU(), xLab: 'rounds on the barrel that day', aria: 'Group size against barrel rounds' })}</section>
    <section class="panel"><header><h3>Barrel now</h3></header>
      ${now ? `<div style="display:flex;flex-direction:column;gap:4px"><div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span>${esc(now.name)}</span><span class="num small">${fmtN(now.rounds)}${now.life ? ' / ' + fmtN(now.life) : ''}</span></div>
        ${used != null ? `<div class="bar" style="--c:${used > .8 ? 'var(--bad)' : used > .6 ? 'var(--warn)' : c}"><span style="width:${(used * 100).toFixed(1)}%"></span></div><span class="small muted">${(used * 100).toFixed(0)} % of the expected life</span>` : ''}</div>` : ''}
      ${changes(ST.F).length ? `<div class="small">Barrel changes in this range: ${changes(ST.F).map(b => `${esc(b.name || b.id)} (${fmtDs(b.installed)})`).join(', ')}. Every barrel counts from its own start.</div>` : ''}
      <div class="small muted">Rounds as in SR Shooting: rounds at install (or before the log) plus every training, rounds log and datasheet on that barrel. Expected life from Barrels › Expected life rds, else a typical value for the calibre.</div>
      ${usedSheets([['sh', 'Trainings'], ['sh', 'Barrels'], ['sh', 'Rounds_Log'], ['sh', 'Datasheets + Shots']])}</section></div>`;
}

function anAmmo(A) {
  const w = anGun(A); if (!w) return NO_GROUPS;
  const gs = A.groups.filter(g => g.w === w && inAn(g.date)), c = gunCol(w);
  if (!gs.length) return anEmpty('No groups with this gun in this range.', 'Pick a longer range.');
  const key = g => (g.munitionId || g.ammo) + '|' + g.lot, keys = [...new Set(gs.map(key))];
  const rows = keys.map(k => { const x = gs.filter(g => key(g) === k), v0s = x.map(g => g.v0).filter(v => v != null);
    return { ammo: x[0].ammo, lot: x[0].lot, id: x[0].munitionId, x, n: x.length, m: SRAN.mean(x.map(g => g.mrad)), best: Math.min(...x.map(g => g.mrad)), v0: SRAN.mean(v0s), v0sd: SRAN.sdev(v0s), eur: x[0].munitionId ? A.priceOf(x[0].munitionId) : null }; }).sort((a, b) => a.m - b.m);
  const byAm = {}; gs.forEach(g => (byAm[g.ammo] = byAm[g.ammo] || []).push(g.mrad));
  const ams = Object.keys(byAm).sort((a, b) => SRAN.mean(byAm[a]) - SRAN.mean(byAm[b]));
  let txt = `Only one kind of ammunition with groups for this gun (<b>${esc(ams[0])}</b>), so there is nothing to compare across makes yet.`, st = 'few';
  if (ams.length > 1) { const a = ams[0], b = ams[ams.length - 1], d = SRAN.mean(byAm[b]) - SRAN.mean(byAm[a]), n = Math.min(byAm[a].length, byAm[b].length);
    const pa = rows.find(r => r.ammo === a).eur, pb = rows.find(r => r.ammo === b).eur;
    txt = `<b>${esc(a)}</b> grouped <b>${ang(d)}</b> smaller on average than ${esc(b)} (${byAm[a].length} against ${byAm[b].length} groups)${pa != null && pb != null ? (pa > pb ? `, and costs € ${(pa - pb).toFixed(2)} more per round` : ', and is not dearer') : ''}.`;
    st = n < 3 ? 'few' : n < 5 ? 'weak' : d / SRAN.mean(byAm[b]) > .15 ? 'clear' : d / SRAN.mean(byAm[b]) > .05 ? 'weak' : 'none'; }
  const mx = Math.max(...gs.map(g => g.mrad)) * 1.08, Wd = 760, l = 230, r = 20, rh = 30, H = rows.length * rh + 30, X = v => l + (Wd - l - r) * v / mx;
  let s = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="Groups per ammunition and lot">`;
  anTicks(0, mx, 5).filter(v => v <= mx).forEach(v => s += `<line class="grid-l" x1="${X(v)}" x2="${X(v)}" y1="4" y2="${H - 22}"/><text x="${X(v)}" y="${H - 6}" text-anchor="middle">${angV(v).toFixed(2)}</text>`);
  rows.forEach((rw, i) => { const y = 4 + i * rh + rh / 2, lab = rw.ammo.length > 30 ? rw.ammo.slice(0, 29) + '…' : rw.ammo;
    s += `<text x="0" y="${y + 4}" style="fill:var(--fg);font-size:12px">${esc(lab)}${rw.lot ? ' · ' + esc(rw.lot) : ''}</text><line x1="${l}" x2="${Wd - r}" y1="${y}" y2="${y}" stroke="var(--hair)"/>`;
    rw.x.forEach(g => s += `<g><circle cx="${X(g.mrad)}" cy="${y}" r="10" fill="transparent"/><circle cx="${X(g.mrad)}" cy="${y}" r="4.5" fill="${c}" fill-opacity=".75" stroke="var(--surface)" stroke-width="2"/><title>${fmtD(g.date)} · ${ang(g.mrad)}</title></g>`);
    s += `<line x1="${X(rw.m)}" x2="${X(rw.m)}" y1="${y - 10}" y2="${y + 10}" stroke="var(--fg)" stroke-width="2.5"><title>Average ${ang(rw.m)}</title></line>`; });
  s += `<text x="${Wd - r}" y="${H - 6}" text-anchor="end" style="font-size:10px">${angU()}</text></svg>`;
  return finding(txt, st, ams.length > 1 ? 'Shot on different days, so wind, light and your form are mixed in. Shoot both on the same day for a fair test.' : '') + `<section class="panel"><header><h3>Groups per ammunition and lot</h3><span class="muted small">dots = groups, bar = average, smaller is better</span></header>${s}
    <div class="tw"><table><thead><tr><th>Ammunition</th><th>Lot</th><th class="r">Groups</th><th class="r">Average</th><th class="r">Best</th><th class="r">V0</th><th class="r">V0 spread</th><th class="r">€ / round</th></tr></thead><tbody>
    ${rows.map(rw => `<tr><td>${esc(rw.ammo)}</td><td class="small">${esc(rw.lot) || '<span class="muted">–</span>'}</td><td class="num r">${rw.n}</td><td class="num r">${ang(rw.m)}</td><td class="num r">${ang(rw.best)}</td><td class="num r">${mps(rw.v0)}</td><td class="num r">${rw.v0sd != null ? mps(rw.v0sd) : '–'}</td><td class="num r">${rw.eur != null ? rw.eur.toFixed(2) : '–'}</td></tr>`).join('')}</tbody></table></div>
    <div class="small muted">Lot = one GunSafe purchase of that ammunition (the last purchase on or before the day; there is no lot column). V0 spread = standard deviation of the datasheets' V0 values.</div>
    ${usedSheets([['sh', 'Datasheets + Shots'], ['sh', 'Munitions'], ['gs', 'GS_Munitions'], ['gs', 'GS_Ammo_Moves']])}</section>`;
}

function anFitness(A) {
  const D = ST.D, F = ST.F;
  if (!D.present.pf || !P.apps.pf) return anEmpty('No SR Physical Fitness data in this file.', 'Link SR Physical Fitness to the shared database.xlsx on the phone (and tick it in Settings) to compare fitness with shooting.');
  const drill = A.drills.find(x => x.name === P.anDrill) || A.drills[0];
  const from = P.anRange !== 'all' ? anFrom() : [drill ? drill.list[0].date : null, F.pf.doneDates.slice().sort()[0]].filter(Boolean).sort()[0] || SRAN.add(today(), -365);
  const ws0 = (() => { const d = dt(from); return isoOf(new Date(+d - ((d.getUTCDay() + 6) % 7) * dayMs)); })();
  const wk = []; for (let ws = ws0; ws <= today(); ws = SRAN.add(ws, 7)) wk.push(ws);
  const perW = ws => F.pf.doneDates.filter(d => d >= ws && d < SRAN.add(ws, 7)).length;
  const list = drill ? drill.list.filter(r => r.date >= from && r.date <= today()) : [];
  const fit = d => A.fac.fit14(d), hi = list.filter(r => fit(r.date) >= 4), lo = list.filter(r => fit(r.date) < 4);
  const L = SRAN.lin(list.map(r => [fit(r.date), r.time])), st = SRAN.strength(L ? L.r : 0, list.length);
  const Wd = 1000, l = 50, r = 70, x0 = +dt(wk[0]), x1 = +dt(today()) + dayMs, X = v => l + (Wd - l - r) * (v - x0) / (x1 - x0);
  const mxS = Math.max(3, ...wk.map(perW)), Hb = 90, Yb = v => 8 + (Hb - 22) * (1 - v / mxS), bw = Math.max(2, X(x0 + 7 * dayMs) - X(x0) - 2);
  let row1 = `<svg viewBox="0 0 ${Wd} ${Hb}" width="100%" role="img" aria-label="Fitness sessions per week">`;
  [0, Math.round(mxS / 2), mxS].forEach(v => row1 += `<line class="grid-l" x1="${l}" x2="${Wd - r}" y1="${Yb(v)}" y2="${Yb(v)}"/><text x="${l - 6}" y="${Yb(v) + 4}" text-anchor="end">${v}</text>`);
  wk.forEach(ws => { const v = perW(ws); if (v) row1 += `<rect x="${X(+dt(ws)) + 1}" y="${Yb(v)}" width="${bw}" height="${Yb(0) - Yb(v)}" fill="var(--c-pf)"><title>Week of ${fmtD(ws)}: ${v} sessions</title></rect>`; });
  row1 += `<text x="${Wd - r + 6}" y="${Yb(mxS / 2) + 4}" style="fill:var(--fg);font-size:10.5px">sessions</text></svg>`;
  const row2 = drill ? anPlot({ pts: list.map(rr => ({ x: +dt(rr.date), y: rr.time, c: 'var(--c-dr)', tip: `${fmtD(rr.date)} · ${drill.name} ${rr.time.toFixed(2)} s${rr.hits != null ? `, ${rr.hits}/${rr.shots ?? ''} hits` : ''} · ${fit(rr.date)} fitness sessions in the 14 days before` })), x0, x1, w: Wd, xDate: true, yFmt: v => v.toFixed(1), yLab: 's · ' + drill.name, h: 170, aria: 'Drill time' })
    : anEmpty('No drill results with a time yet.', 'Timed drills from SR Shooting (Drill_Results › Time s) show here.');
  const wts = D.pf.weight.filter(x => x.date >= from), row3 = wts.length > 1 ? anPlot({ pts: [], lines: [{ pts: wts.map(x => [+dt(x.date), imp() ? x.kg * 2.20462 : x.kg]), c: 'var(--c-pf)', label: imp() ? 'lb' : 'kg' }], x0, x1, w: Wd, xDate: true, yFmt: v => v.toFixed(0), yLab: 'body weight', h: 130, aria: 'Body weight' }) : '';
  const d = hi.length && lo.length ? SRAN.mean(lo.map(x => x.time)) - SRAN.mean(hi.map(x => x.time)) : null;
  const txt = !drill ? 'No timed drills yet, so there is nothing to compare with your fitness.' : d == null ? `All ${list.length} ${esc(drill.name)} results fall on the same side of “4 or more fitness sessions in 14 days”, so there is nothing to compare yet.`
    : `After 14 days with <b>4 or more fitness sessions</b>, your ${esc(drill.name)} was <b>${Math.abs(d).toFixed(2)} s ${d > 0 ? 'faster' : 'slower'}</b> on average (${hi.length} results) than after fewer sessions (${lo.length} results).`;
  const cmp = (lab, a, c) => { const m = SRAN.mean(a.map(x => x.time)), mx = Math.max(...list.map(x => x.time)); return `<div style="display:grid;grid-template-columns:minmax(150px,220px) minmax(0,1fr) 120px;gap:10px;align-items:center;font-size:14px"><span>${lab}</span><div class="bar" style="--c:${c};height:14px"><span style="width:${m != null ? (m / mx * 100).toFixed(1) : 0}%"></span></div><span class="num">${m != null ? m.toFixed(2) + ' s' : '–'} <span class="muted small">n = ${a.length}</span></span></div>`; };
  return finding(txt, d == null ? 'few' : st, 'You may also have shot more in those weeks, so this is a hint, not proof. Find patterns shows how strong each link is.') + `
  <section class="panel"><header><h3>Fitness and drill speed on one time line</h3>${A.drills.length > 1 ? `<div class="seg" role="group" aria-label="Drill">${A.drills.slice(0, 5).map(x => `<button data-andrill="${esc(x.name)}" aria-pressed="${x === drill}">${esc(x.name)}</button>`).join('')}</div>` : ''}</header>
    <div class="eyebrow" style="color:var(--c-pf)">SR Physical Fitness · sessions done per week</div>${row1}
    <div class="eyebrow" style="color:var(--c-dr)">SR Shooting · drill time, smaller is better</div>${row2}
    ${row3 ? `<div class="eyebrow" style="color:var(--c-pf)">SR Physical Fitness · body weight</div>${row3}` : ''}</section>
  ${drill && list.length ? `<section class="panel"><header><h3>${esc(drill.name)} by fitness</h3><span class="muted small">average time, smaller is better</span></header>
    ${cmp('4+ sessions in the 14 days before', hi, 'var(--c-pf)')}${cmp('0–3 sessions', lo, 'var(--muted)')}
    <div class="small muted">Sessions done in the 14 days before the drill day; the day itself is left out.</div>
    ${usedSheets([['pf', 'PF_Sessions'], ['pf', 'PF_Weight'], ['sh', 'Drill_Results']])}</section>` : ''}`;
}

function anCosts(A) {
  const D = ST.D, F = ST.F, end = dt(today()), n = P.anRange === 'h' ? 6 : P.anRange === 'y' ? 12 : 24, months = [];
  for (let i = n - 1; i >= 0; i--) months.push(isoOf(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1))).slice(0, 7));
  const evs = F.ev.filter(e => e.date.slice(0, 7) >= months[0] && e.date <= today()), priced = evs.filter(e => A.evPrice(e) != null);
  const guns = F.guns.map(g => g.id).filter(id => evs.some(e => e.w === id));
  if (!evs.length) return anEmpty('No rounds in this range.', 'Pick a longer range.');
  const hasP = priced.length > 0, val = e => hasP ? (A.evPrice(e) || 0) * e.r : e.r;
  const data = months.map(m => { const o = {}; guns.forEach(id => o[id] = evs.filter(e => e.w === id && e.date.slice(0, 7) === m).reduce((a, e) => a + val(e), 0)); return o; });
  const tot = data.map(o => Object.values(o).reduce((a, b) => a + b, 0)), top = anTicks(0, Math.max(1, ...tot), 4).pop();
  const Wd = 760, H = 230, l = 54, r = 8, tp = 12, bt = 26, cw = (Wd - l - r) / months.length, bw = cw * .62, Y = v => tp + (H - tp - bt) * (1 - v / top);
  const fv = v => hasP ? '€ ' + fmtN(v) : fmtN(v);
  let s = `<svg viewBox="0 0 ${Wd} ${H}" width="100%" role="img" aria-label="${hasP ? 'Ammunition cost' : 'Rounds'} per month">`;
  anTicks(0, top, 4).forEach(v => s += `<line class="grid-l" x1="${l}" x2="${Wd - r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${l - 6}" y="${Y(v) + 4}" text-anchor="end">${fv(v)}</text>`);
  data.forEach((o, i) => { let acc = 0; const x = l + i * cw + (cw - bw) / 2;
    guns.forEach(id => { const v = o[id]; if (!v) return; s += `<rect x="${x}" y="${Y(acc + v)}" width="${bw}" height="${Math.max(0, Y(acc) - Y(acc + v) - 1.5)}" fill="${gunCol(id)}"><title>${esc(gunName(id))}: ${fv(v)}</title></rect>`; acc += v; });
    if (tot[i] && cw > 34) s += `<text x="${x + bw / 2}" y="${Y(tot[i]) - 4}" text-anchor="middle" style="fill:var(--fg)">${fmtN(tot[i])}</text>`;
    const mo = +months[i].slice(5) - 1; if (n <= 12 || i % 2 === 0) s += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${MON[mo]}${mo === 0 ? " '" + months[i].slice(2, 4) : ''}</text>`; });
  s += '</svg>';
  const trs = D.sr.trainings.filter(t => !t.dry && t.date.slice(0, 7) >= months[0] && t.date <= today());
  const trCost = t => t.guns.reduce((a, g) => { const p = g.w ? A.gunPrice(g.w) : null; return a + (p || 0) * g.r; }, 0);
  const sumC = priced.reduce((a, e) => a + A.evPrice(e) * e.r, 0), sumR = evs.reduce((a, e) => a + e.r, 0), hrs = trs.reduce((a, t) => a + t.h, 0);
  const y0 = today().slice(0, 4) + '-01-01', ytd = F.ev.filter(e => e.date >= y0 && e.date <= today() && A.evPrice(e) != null).reduce((a, e) => a + A.evPrice(e) * e.r, 0), doy = SRAN.between(y0, today()) + 1;
  const unpriced = evs.filter(e => A.evPrice(e) == null).reduce((a, e) => a + e.r, 0);
  const byT = {}; trs.forEach(t => { const k = t.trainer || 'Own training', o = byT[k] || (byT[k] = { n: 0, eur: 0, r: 0, h: 0 }); o.n++; o.eur += trCost(t); o.r += roundsOfTr(t); o.h += t.h; });
  const txt = hasP ? `So far in ${today().slice(0, 4)} you shot ammunition worth about <b>€ ${fmtN(ytd)}</b>. At this pace the year ends near <b>€ ${fmtN(ytd / doy * 365)}</b>.`
    : `You fired <b>${fmtN(sumR)}</b> rounds in ${trs.length} trainings and ${fmtN(hrs)} hours on the range (${hrs ? fmtN(sumR / hrs) : '–'} rounds per hour). There are no GunSafe purchases with prices yet, so no costs.`;
  return finding(txt, 'calc', (hasP ? 'Price per round: the ammunition used (if the entry names it), else the average purchase price for the gun\'s calibre in GunSafe. ' : '') + (unpriced && hasP ? `${fmtN(unpriced)} rounds have no price and are left out of the costs. ` : '') + 'Range fees and courses are not in the data.') + `
  <div class="grid g-wide"><section class="panel"><header><h3>${hasP ? 'Ammunition cost' : 'Rounds'} per month</h3><span class="muted small">by gun</span></header>${s}
    <div class="legend">${guns.map(id => `<span class="chip" style="--c:${gunCol(id)}"><i></i>${esc(gunName(id))}${A.gunPrice(id) != null ? ' · € ' + A.gunPrice(id).toFixed(2) + '/round' : ''}</span>`).join('')}</div></section>
    <section class="panel"><header><h3>${P.anRange === 'all' ? 'Last 24 months' : 'Last ' + AN_RANGES[P.anRange][0]}</h3></header>
      ${anStats([hasP ? ['Ammo cost', '€ ' + fmtN(sumC), trs.length + ' trainings', 'var(--c-gs)'] : ['Trainings', trs.length, 'live fire', 'var(--c-sh)'], hasP ? ['Per training', '€ ' + fmtN(trs.length ? trs.reduce((a, t) => a + trCost(t), 0) / trs.length : 0), 'average', 'var(--c-gs)'] : ['Hours', fmtN(hrs), 'on the range', 'var(--c-sh)'],
        ['Rounds', fmtN(sumR), 'all guns', 'var(--c-sh)'], ['Rounds / hour', hrs ? fmtN(trs.reduce((a, t) => a + roundsOfTr(t), 0) / hrs) : '–', 'trainings', 'var(--c-sh)']], 'var(--c-sh)')}
      ${usedSheets([['sh', 'Trainings'], ['sh', 'Rounds_Log'], ['gs', 'GS_Rounds_Log'], ['gs', 'GS_Ammo_Moves']])}</section></div>
  ${trs.length ? `<section class="panel"><header><h3>By trainer / organizer</h3><span class="muted small">what each kind of training takes</span></header>
    <div class="tw"><table><thead><tr><th>Trainer / organizer</th><th class="r">Trainings</th><th class="r">Hours</th><th class="r">Rounds</th><th class="r">Rounds / h</th>${hasP ? '<th class="r">Ammo €</th><th class="r">€ / training</th>' : ''}</tr></thead><tbody>
    ${Object.entries(byT).sort((a, b) => b[1].r - a[1].r).map(([k, o]) => `<tr><td>${esc(k)}</td><td class="num r">${o.n}</td><td class="num r">${+o.h.toFixed(2)}</td><td class="num r">${fmtN(o.r)}</td><td class="num r">${o.h ? fmtN(o.r / o.h) : '–'}</td>${hasP ? `<td class="num r">${fmtN(o.eur)}</td><td class="num r">${fmtN(o.eur / o.n)}</td>` : ''}</tr>`).join('')}</tbody></table></div></section>` : ''}`;
}

function anPatterns(A) {
  const F_ = A.FACTORS.filter(f => P.apps[f.app]), R_ = A.RESULTS;
  if (!R_.length) return anEmpty('No results to compare yet.', 'Groups (datasheets with marked shots) or timed drills from SR Shooting are needed: at least 3 of one kind.');
  const cellKey = (r, f) => r.k + '|' + f.k;
  if (!R_.some(r => F_.some(f => cellKey(r, f) === P.anCell))) P.anCell = cellKey(R_[0], F_[0]);
  const from = anFrom(), info = (r, f) => { const p = A.pairs(r, f, from); return { p, L: SRAN.lin(p.map(q => [q.x, q.y])) }; };
  const cell = (r, f) => { if (f.onlyGun && !r.w) return '<td class="r muted small" style="text-align:center">–</td>';
    const { p, L } = info(r, f), rv = L ? L.r : 0, few = p.length < 8 || !L, a = few ? 0 : Math.round(Math.min(1, Math.abs(rv)) * 70), cc = rv < 0 ? 'var(--c-fk)' : 'var(--c-gs)';
    return `<td style="padding:0"><button class="mcell" data-ancell="${esc(cellKey(r, f))}" aria-pressed="${P.anCell === cellKey(r, f)}" style="background:${few ? 'repeating-linear-gradient(45deg,var(--raised) 0 4px,var(--surface) 4px 8px)' : `color-mix(in srgb, ${cc} ${a}%, var(--surface))`};color:${a > 42 ? '#fff' : 'var(--fg)'}" title="${esc(f.name)} / ${esc(r.name)}: ${L ? 'r = ' + rv.toFixed(2) + ', ' : ''}n = ${p.length}">${few ? 'few' : (rv > 0 ? '+' : '−') + Math.abs(rv).toFixed(2)}</button></td>`; };
  const [rk, fk] = P.anCell.split('|'), R = R_.find(r => r.k === rk), Fc = F_.find(f => f.k === fk), { p, L } = info(R, Fc), st = SRAN.strength(L ? L.r : 0, p.length);
  const yv = v => R.kind === 'group' ? angV(v) : v, fx = v => Fc.k === 'weight' ? kg(v) : fmtN(v) + ' ' + Fc.unit, fy = v => R.kind === 'group' ? ang(v) : v.toFixed(2) + ' s';
  const txt = !L ? `Not enough data for <b>${esc(Fc.name)}</b> and <b>${esc(R.name)}</b> (${p.length} pairs).` : `<b>${esc(Fc.name)}</b> and <b>${esc(R.name)}</b>: r = <b>${L.r.toFixed(2)}</b> over ${p.length} days. ${Math.abs(L.r) < .3 ? 'No clear link.' : L.r < 0 ? 'More of it went with <b>better</b> results.' : 'More of it went with <b>worse</b> results.'}`;
  const xs = p.map(q => q.x), mn = Math.min(...xs), mx = Math.max(...xs);
  return finding(txt, st, 'r runs from −1 to +1. Every result here is “smaller is better”, so a negative r means the factor goes with better shooting. A link is not a cause.') + `
  <section class="panel"><header><h3>What goes with better shooting?</h3><span class="muted small">click a cell to see its dots</span></header>
    <div class="tw"><table class="matrix"><thead><tr><th>Factor (on the day)</th>${R_.map(r => `<th class="r">${esc(r.name.replace('Group size · ', 'Group · '))}</th>`).join('')}</tr></thead><tbody>
    ${F_.map(f => `<tr><td><span class="chip" style="--c:var(--c-${f.app})"><i></i></span> ${esc(f.name)}</td>${R_.map(r => cell(r, f)).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="legend small"><span class="chip" style="--c:var(--c-fk)"><i></i>goes with better results (r below 0)</span><span class="chip" style="--c:var(--c-gs)"><i></i>goes with worse results (r above 0)</span><span class="chip"><i style="background:repeating-linear-gradient(45deg,var(--raised) 0 3px,var(--surface) 3px 6px);border:1px solid var(--hair)"></i>fewer than 8 days</span><span class="muted">Stronger colour = stronger link.</span></div></section>
  <section class="panel"><header><h3>${esc(Fc.name)} → ${esc(R.name)}</h3></header>
    ${anPlot({ pts: p.map(q => ({ x: q.x, y: yv(q.y), c: R.w ? gunCol(R.w) : 'var(--c-dr)', tip: `${fmtD(q.e.date)} · ${fx(q.x)} · ${fy(q.y)}` })), w: 1000,
      lines: L && Math.abs(L.r) >= .3 && p.length >= 8 ? [{ pts: [[mn, yv(L.a + L.b * mn)], [mx, yv(L.a + L.b * mx)]], c: 'var(--fg)', dash: true, label: 'trend' }] : [],
      xFmt: v => Fc.k === 'weight' && imp() ? (v * 2.20462).toFixed(0) : fmtN(v), yFmt: v => v.toFixed(R.kind === 'group' ? 2 : 1), yLab: R.kind === 'group' ? angU() : 's', xLab: Fc.name + (Fc.k === 'weight' ? (imp() ? ' (lb)' : ' (kg)') : ''), h: 260, aria: Fc.name + ' against ' + R.name })}</section>`;
}

function pageAnalysis() {
  const A = ST.A || (ST.A = SRAN.build(ST.D, ST.F));
  if (!AN_TABS[P.anTab]) P.anTab = 'precision';
  const body = { precision: anPrecision, barrel: anBarrel, ammo: anAmmo, fitness: anFitness, costs: anCosts, patterns: anPatterns }[P.anTab];
  return head('var(--fg)', 'Across all apps · read only', 'Analysis', `<div class="seg" role="group" aria-label="Range">${Object.entries(AN_RANGES).map(([k, v]) => `<button data-anrange="${k}" aria-pressed="${P.anRange === k}">${v[0]}</button>`).join('')}</div>`) + `
  <div class="antabs" role="tablist" aria-label="Analyses">${Object.entries(AN_TABS).map(([k, v]) => `<button role="tab" data-antab="${k}" aria-selected="${P.anTab === k}">${v}</button>`).join('')}</div>
  ${['precision', 'barrel', 'ammo'].includes(P.anTab) ? gunSegAn(A) : ''}
  ${body(A)}`;
}

/* ---------- gun card ---------- */
function gunCard(id) {
  const D = ST.D, F = ST.F, w = F.gun(id); if (!w) return;
  const f = F.gunFig(id), evs = F.ev.filter(e => e.w === id).sort((a, b) => b.date.localeCompare(a.date));
  const trs = D.sr.trainings.filter(t => t.guns.some(g => g.w === id)).sort((a, b) => b.date.localeCompare(a.date));
  const bl = F.barrelsOf(id), svc = D.gs.service.filter(s => s.weaponId === id).sort((a, b) => b.date.localeCompare(a.date)), am = F.ammoFor(id), dr = D.sr.results.filter(r => r.weaponId === id).sort((a, b) => b.date.localeCompare(a.date));
  $('#layer').innerHTML = `<div class="scrim" data-close></div><aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(w.name)}">
    <div class="dh"><div><div class="muted small">${esc(w.id)}${w.type ? ' · ' + esc(w.type) : ''} · ${esc(w.caliber)}${w.src === 'gs' ? ' · from GunSafe' : ''}</div><h2>${esc(w.name)}</h2></div><button class="x" data-close aria-label="Close">✕</button></div>
    <div class="db">
      <div class="stats">
        <div class="stat" style="--c:var(--c-sh)"><span class="l">Rounds total</span><span class="v">${fmtN(f.total)}</span><span class="d">${w.before ? fmtN(w.before) + ' before the log' : 'all in the log'}</span></div>
        <div class="stat" style="--c:var(--c-gs)"><span class="l">Since cleaning</span><span class="v">${D.present.gs ? fmtN(f.since) : '–'}</span><span class="d">${f.lastClean ? 'cleaned ' + fmtDs(f.lastClean) : 'no cleaning logged'}</span></div>
        <div class="stat" style="--c:var(--c-gs)"><span class="l">Ammo that fits</span><span class="v">${D.present.gs ? fmtN(am.reduce((a, x) => a + Math.max(0, x.stock), 0)) : '–'}</span><span class="d">${am.length} kinds</span></div>
      </div>
      <section class="panel"><h3>Build</h3><dl class="kv">${w.make ? `<dt>Make</dt><dd>${esc(w.make)}${w.model ? ' ' + esc(w.model) : ''}</dd>` : ''}${w.barrelMm ? `<dt>Barrel</dt><dd>${mm(w.barrelMm)}</dd>` : ''}${w.optic ? `<dt>Optic</dt><dd>${esc(w.optic)}</dd>` : ''}${w.weightKg ? `<dt>Weight</dt><dd>${kg(w.weightKg)}</dd>` : ''}
        <dt>Owner(s)</dt><dd>${esc(f.owners.join(', ')) || '<span class="muted">–</span>'}</dd>${w.status ? `<dt>Status</dt><dd>${esc(w.status)}</dd>` : ''}</dl></section>
      ${bl.length ? `<section class="panel"><h3>Barrels</h3>${bl.map(b => { const x = F.barrelFig(b); return `<div style="display:flex;justify-content:space-between;gap:8px;font-size:14px"><span>${esc(b.name || b.id)}${b.removed ? ' <span class="pill n">removed ' + fmtDs(b.removed) + '</span>' : ''}</span><span class="num small">${fmtN(x.used)} / ${fmtN(x.life)}</span></div><div class="bar" style="--c:var(--c-sh)"><span style="width:${Math.min(100, x.frac * 100).toFixed(1)}%"></span></div>`; }).join('')}</section>` : ''}
      <section class="panel"><h3>Rounds</h3>${evs.length ? `<div class="tw"><table><tbody>${evs.slice(0, 8).map(e => `<tr><td class="num">${fmtD(e.date)}</td><td>${e.src === 'training' ? esc(e.ref.desc || 'Training') : e.src === 'sheet' ? 'Datasheet' : e.src === 'gs' ? 'GunSafe rounds log' : 'Rounds log'}</td><td class="num r">${e.r}</td></tr>`).join('')}</tbody></table></div>${evs.length > 8 ? `<div class="small muted">and ${evs.length - 8} more (${trs.length} trainings in all)</div>` : ''}` : '<p class="muted small">No rounds logged with this gun.</p>'}</section>
      ${dr.length ? `<section class="panel"><h3>Drills</h3>${dr.slice(0, 6).map(d => `<div class="small">${fmtDs(d.date)} · ${esc(d.drill)} · ${d.time != null ? d.time.toFixed(2) + ' s' : (d.hits ?? '') + '/' + (d.shots ?? '')}${d.pass === false ? ' · not passed' : ''}</div>`).join('')}</section>` : ''}
      ${D.present.gs ? `<section class="panel"><h3>Service log</h3>${svc.length ? svc.slice(0, 8).map(s => `<div class="small"><b>${fmtD(s.date)}</b> · ${esc(s.kind)}${s.clean ? ' (cleaning done)' : ''}${s.note ? ' · ' + esc(s.note) : ''}</div>`).join('') : '<p class="muted small">Nothing logged.</p>'}</section>
      <section class="panel"><h3>Ammunition</h3>${am.length ? am.map(a => `<div style="display:flex;justify-content:space-between;gap:8px" class="small"><span>${esc(a.name)}</span><span class="num">${fmtN(a.stock)}${a.perRd ? ' · € ' + a.perRd.toFixed(2) : ''}</span></div>`).join('') : '<p class="muted small">No ammunition for this calibre in stock.</p>'}</section>` : ''}
      <div class="small muted">Read only. To change this gun, use SR Shooting (build, barrels, rounds) or SR GunSafe (service, owners, ammo).</div>
    </div></aside>`;
  $('.drawer .x').focus();
}

/* ---------- render ---------- */
const PAGES = { overview: pageOverview, analysis: pageAnalysis, shooting: pageShooting, gunsafe: pageGunSafe, fieldkit: pageFieldKit, fitness: pageFitness, thoughts: pageThoughts, datafile: pageData, preferences: pageSettings };
const version = () => { try { return N ? N.version() : 'browser'; } catch (e) { return ''; } };
function renderNav() {
  const D = ST.D, F = ST.F;
  const it = (page, label, c, cnt) => `<button data-go="${page}" style="--c:${c}" ${ST.page === page ? 'aria-current="page"' : ''}><span class="sw"></span>${label}${cnt != null && cnt !== '' ? `<span class="cnt">${cnt}</span>` : ''}</button>`;
  const cnt = !D ? {} : { sh: D.sr.trainings.length, gs: F.guns.length, fk: D.fk.points.length, pf: F.pf.plan ? Math.min(F.pf.week, 12) + '/12' : '', dt: D.dt.favs.length };
  $('#nav').innerHTML = `<span class="grp">Dashboard</span>${it('overview', 'Overview', 'var(--fg)')}${P.apps.sh ? it('analysis', 'Analysis', 'var(--c-dt)') : ''}<span class="grp">Apps</span>
    ${APPS.filter(a => P.apps[a.k]).map(a => it(a.page, a.short, a.c, cnt[a.k])).join('')}
    <span class="spacer"></span><span class="grp">File</span>${it('datafile', 'Data file', 'var(--muted)')}${it('preferences', 'Settings', 'var(--muted)')}`;
}
function render() {
  if (!PAGES[ST.page]) ST.page = 'overview';
  renderNav();
  const main = $('#main'), top = main.scrollTop;
  if (!ST.D && !['datafile', 'preferences'].includes(ST.page)) main.innerHTML = pageWelcome();
  else main.innerHTML = PAGES[ST.page]();
  if (window.SRLock) SRLock.mount($('#lockBox'));
  main.scrollTop = top;
  const f = ST.file || {};
  $('#status').innerHTML = ST.D ? `<span><span class="dot"${ST.err ? ' style="background:var(--bad)"' : ''}></span><b>${esc(f.name || 'database.xlsx')}</b> ${ST.err ? 'could not be read again: showing the last good read' : 'read ' + (ST.readAt ? ST.readAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')}</span><span>${ST.D.sr.trainings.length} trainings · ${ST.F.guns.length} guns · ${ST.F.ammo.length} ammo kinds</span><span>Units: ${P.units}</span><span>Read only</span>`
    : `<span><span class="dot" style="background:var(--warn)"></span>No database.xlsx read yet</span>`;
  const q = $('#q'); if (q) q.addEventListener('input', e => { ST.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); });
  const sp = $('#startpage'); if (sp) sp.addEventListener('change', e => { P.start = e.target.value; savePrefs(); });
}
function applyTheme() {
  if (P.theme === 'light' || P.theme === 'dark') document.documentElement.setAttribute('data-theme', P.theme); else document.documentElement.removeAttribute('data-theme');
  try { if (N) N.setTheme(P.theme); } catch (e) { }
}
let tt; function toast(t) { clearTimeout(tt); let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = t; tt = setTimeout(() => el.remove(), 3000); }

/* ---------- reading the file ---------- */
function useBytes(bytes, file) {
  try {
    const D = SRD.read(bytes), F = SRD.figures(D);
    ST.D = D; ST.F = F; ST.A = null; ST.err = ''; ST.file = file; ST.readAt = new Date();
    if (ST.page && !PAGES[ST.page]) ST.page = 'overview';
    return true;
  } catch (e) {
    ST.err = (e && e.message) || String(e); if (!ST.D) ST.file = file; return false;
  }
}
async function load(quiet) {
  if (!N) { render(); return; }
  const r = await N.read();
  if (r.ok) { const ok = useBytes(r.bytes, r.file); if (!quiet) toast(ok ? `${r.file.name} read` : 'The file could not be read: ' + ST.err); }
  else if (r.msg) { ST.err = r.msg; ST.file = r.file || ST.file; }
  render();
}
async function choose() {
  if (N) { const r = await N.choose(); if (r.ok) { ST.err = ''; await load(); if (ST.page === 'preferences') ST.page = 'datafile'; render(); } return; }
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx';
  inp.onchange = () => { const f = inp.files[0]; if (!f) return; f.arrayBuffer().then(b => { useBytes(b, { name: f.name, size: f.size, mtime: f.lastModified }); render(); }); };
  inp.click();
}
window.SRDash = { useBytes: (b, f) => { const ok = useBytes(b, f || { name: 'database.xlsx' }); render(); return ok; }, state: ST, prefs: P, render };

document.addEventListener('click', e => {
  const t = e.target.closest('[data-antab],[data-angun],[data-anrange],[data-ancell],[data-andrill],[data-antable],[data-go],[data-period],[data-gun],[data-close],[data-sort],[data-units],[data-theme-set],[data-act],[data-app],[data-lrange],[data-lstep]');
  if (!t) return;
  if (t.dataset.antab || t.dataset.angun || t.dataset.anrange || t.dataset.ancell || t.dataset.andrill || t.dataset.antable) {
    const d = t.dataset; if (d.antab) P.anTab = d.antab; if (d.angun) P.anGun = d.angun; if (d.anrange) P.anRange = d.anrange; if (d.ancell) P.anCell = d.ancell; if (d.andrill) P.anDrill = d.andrill; if (d.antable) P.anTable = !P.anTable;
    savePrefs(); render(); return;
  }
  if (t.dataset.go) { ST.page = t.dataset.go; render(); $('#main').scrollTop = 0; }
  else if (t.dataset.period) { P.period = t.dataset.period; savePrefs(); render(); }
  else if (t.dataset.gun) { e.stopPropagation(); gunCard(t.dataset.gun); }
  else if (t.hasAttribute('data-close')) $('#layer').innerHTML = '';
  else if (t.dataset.sort) { const k = t.dataset.sort; ST.sort = { k, d: ST.sort.k === k ? -ST.sort.d : (k === 'desc' ? 1 : -1) }; render(); }
  else if (t.dataset.units) { P.units = t.dataset.units; savePrefs(); render(); }
  else if (t.dataset.themeSet) { P.theme = t.dataset.themeSet; savePrefs(); applyTheme(); render(); }
  else if (t.dataset.lrange) { P.laneRange = t.dataset.lrange; if (!laneStepOk(P.laneRange, P.laneStep)) P.laneStep = 'day'; savePrefs(); render(); }
  else if (t.dataset.lstep) { if (!t.disabled) { P.laneStep = t.dataset.lstep; savePrefs(); render(); } }
  else if (t.dataset.app && t.type === 'checkbox') { P.apps[t.dataset.app] = t.checked; savePrefs(); render(); }
  else if (t.dataset.act === 'choose') choose();
  else if (t.dataset.act === 'excel' && N) N.openExcel().then(r => { if (r && !r.ok) toast(r.msg); });
  else if (t.dataset.act === 'folder' && N) N.showFolder();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#layer').innerHTML) $('#layer').innerHTML = '';
  if (e.key === 'F5') { e.preventDefault(); load(); }
});
$('#themeBtn').addEventListener('click', () => {
  const dark = P.theme === 'dark' || (P.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  P.theme = dark ? 'light' : 'dark'; savePrefs(); applyTheme(); render();
});
$('#reload').addEventListener('click', () => load());
$('#emb').innerHTML = window.SR_EMBLEM || '';
$('#ver').textContent = version();
if (N) N.onChanged(() => load(true));
/* start: with the app lock on (js/lock.js), only after unlocking; the settings come from the native side then */
const boot = () => {
  if (N) try { const c = N.getCfg(); if (c && 'apps' in c) { Object.assign(P, c); P.apps = Object.assign({}, DEF.apps, P.apps); ST.page = P.start || 'overview'; } } catch (e) { }
  applyTheme(); render(); load(true);
};
applyTheme();
if (window.SRLock) SRLock.whenOpen(boot); else boot();
})();
