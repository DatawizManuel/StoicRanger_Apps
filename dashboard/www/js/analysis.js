/* SR Dashboard — Analysis: looks across the apps for patterns (0.2.0). Pure figures from the tables of SRD.read() and
   SRD.figures(); app.js draws them. Nothing is written anywhere.
   - Groups: SR Shooting datasheets with shot positions (Shots X/Y mm). Size = extreme spread (largest distance between
     two shots) divided by the distance, in mrad (mm per m), so 15 m, 100 m and 300 m groups compare directly.
   - Lot: there is no lot column; a lot is one GunSafe purchase of that ammunition (the last purchase on or before the day).
   - Barrel rounds: same rule as SR Shooting (rounds before the log / at install + every rounds event on that barrel up to the day).
   - Patterns: Pearson r between a factor on the training day and a result; under 8 pairs = too few data. */
'use strict';
window.SRAN = (() => {
  const dayMs = 864e5, dt = s => new Date(s + 'T12:00:00Z');
  const add = (s, n) => new Date(+dt(s) + n * dayMs).toISOString().slice(0, 10);
  const between = (a, b) => Math.round((dt(b) - dt(a)) / dayMs);
  const low = s => String(s || '').trim().toLowerCase();
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const sdev = a => { if (a.length < 2) return null; const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  function lin(pts) {
    const n = pts.length; if (n < 2) return null;
    const mx = mean(pts.map(p => p[0])), my = mean(pts.map(p => p[1]));
    let sxy = 0, sxx = 0, syy = 0; pts.forEach(p => { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) ** 2; syy += (p[1] - my) ** 2; });
    if (!sxx || !syy) return null; const b = sxy / sxx; return { a: my - b * mx, b, r: sxy / Math.sqrt(sxx * syy), n };
  }
  const strength = (r, n) => n < 8 ? 'few' : Math.abs(r) >= .6 ? 'clear' : Math.abs(r) >= .3 ? 'weak' : 'none';
  const isBuy = m => /purchase|buy|kauf/i.test(m.kind);

  function build(D, F) {
    const today = F.today;
    /* ---------- groups ---------- */
    const munName = id => { const m = F.ammo.find(a => a.id === id) || D.sr.munitions.find(a => a.id === id) || D.gs.munitions.find(a => a.id === id); return m ? m.name : ''; };
    const buysOf = id => D.gs.moves.filter(m => m.munitionId === id && isBuy(m)).sort((a, b) => a.date.localeCompare(b.date));
    const lotOf = (id, date) => { if (!id || !D.present.gs) return ''; const b = buysOf(id).filter(m => m.date <= date).pop(); return b ? 'Lot ' + b.date.slice(2, 4) + b.date.slice(5, 7) : 'Older stock'; };
    const barrelRounds = (w, date, barrelId) => {
      const g = F.gun(w); if (!g) return null;
      const b = barrelId ? F.barrelsOf(w).find(x => x.id === barrelId) : null;
      const at = b || (() => { const bs = F.barrelsOf(w).filter(x => (!x.installed || x.installed <= date) && (!x.removed || x.removed > date)); bs.sort((a, c) => (a.installed || '').localeCompare(c.installed || '')); return bs.pop() || null; })();
      const evs = F.ev.filter(e => e.w === w && e.date <= date);
      if (!at) return { id: '', name: 'Barrel', rounds: (g.before || 0) + evs.reduce((a, e) => a + e.r, 0), life: null, installed: '' };
      const on = evs.filter(e => e.b ? e.b === at.id : (!at.installed || e.date >= at.installed) && (!at.removed || e.date < at.removed));
      const fig = F.barrelFig(at);
      return { id: at.id, name: at.name || at.id, rounds: (at.atInstall || 0) + on.reduce((a, e) => a + e.r, 0), life: fig.life, installed: at.installed };
    };
    const groups = D.sr.datasheets.filter(s => s.esMm != null && s.dist > 0 && s.weaponId && s.hits >= 3).map(s => {
      const br = barrelRounds(s.weaponId, s.date, s.barrelId);
      return { id: s.id, date: s.date, w: s.weaponId, dist: s.dist, shots: s.hits, esMm: s.esMm, mrad: s.esMm / s.dist, mrMrad: s.mrMm != null ? s.mrMm / s.dist : null,
        munitionId: s.munitionId, ammo: munName(s.munitionId) || s.ammo || 'Unknown ammunition', lot: lotOf(s.munitionId, s.date), v0: s.v0, barrel: br ? br.rounds : null, barrelName: br ? br.name : '' };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const groupGuns = [...new Set(groups.map(g => g.w))].sort((a, b) => groups.filter(g => g.w === b).length - groups.filter(g => g.w === a).length);

    /* ---------- drills with a time ---------- */
    const timed = D.sr.results.filter(r => r.time != null && r.time > 0);
    const drills = [...new Set(timed.map(r => r.drill))].map(name => ({ name, list: timed.filter(r => r.drill === name).sort((a, b) => a.date.localeCompare(b.date)) }))
      .sort((a, b) => b.list.length - a.list.length);

    /* ---------- factors on a day ---------- */
    const live = D.sr.trainings.filter(t => !t.dry).map(t => t.date).concat(F.ev.map(e => e.date)).sort();
    const done = F.pf.doneDates.slice().sort();
    const breathDay = new Map(); D.fk.breath.forEach(b => breathDay.set(b.date, (breathDay.get(b.date) || 0) + b.sec / 60));
    const weights = D.pf.weight;
    const fac = {
      rounds30: (d, w) => F.ev.filter(e => (!w || e.w === w) && e.date < d && between(e.date, d) <= 30).reduce((a, e) => a + e.r, 0),
      sinceTr: d => { const p = live.filter(x => x < d).pop(); return p ? between(p, d) : null; },
      breath7: d => { let s = 0; for (let i = 1; i <= 7; i++) s += breathDay.get(add(d, -i)) || 0; return Math.round(s); },
      fit14: d => done.filter(x => x < d && between(x, d) <= 14).length,
      weight: d => { const p = weights.filter(x => x.date <= d).pop(); return p && between(p.date, d) <= 30 ? p.kg : null; },
      barrel: (d, w) => { const b = w ? barrelRounds(w, d) : null; return b ? b.rounds : null; },
    };
    const FACTORS = [
      { k: 'rounds30', app: 'sh', name: 'Rounds in the 30 days before', unit: 'rds', gun: true },
      { k: 'sinceTr', app: 'sh', name: 'Days since the last shooting', unit: 'd' },
      { k: 'breath7', app: 'fk', name: 'Box breathing, minutes in the 7 days before', unit: 'min', need: () => D.fk.breath.length > 0 },
      { k: 'fit14', app: 'pf', name: 'Fitness sessions in the 14 days before', unit: 'sessions', need: () => done.length > 0 },
      { k: 'weight', app: 'pf', name: 'Body weight', unit: 'kg', need: () => weights.length > 0 },
      { k: 'barrel', app: 'sh', name: 'Rounds on the barrel', unit: 'rds', gun: true, onlyGun: true },
    ].filter(f => !f.need || f.need());
    const RESULTS = groupGuns.slice(0, 3).map(w => ({ k: 'g:' + w, kind: 'group', w, name: 'Group size · ' + ((F.gun(w) || {}).name || w), list: groups.filter(g => g.w === w), val: g => g.mrad }))
      .concat(drills.filter(x => x.list.length >= 3).slice(0, 2).map(x => {
        const ws = [...new Set(x.list.map(r => r.weaponId).filter(Boolean))];
        return { k: 'd:' + x.name, kind: 'drill', w: ws.length === 1 ? ws[0] : '', name: 'Time · ' + x.name, list: x.list, val: r => r.time };
      }));
    const pairs = (R, f, from) => R.list.filter(e => e.date >= (from || '')).map(e => ({ e, x: fac[f.k](e.date, f.gun ? R.w : ''), y: R.val(e) }))
      .filter(p => p.x != null && p.y != null && (!f.onlyGun || R.w));

    /* ---------- costs ---------- */
    const priceOf = id => { const b = buysOf(id), q = b.reduce((a, m) => a + m.qty, 0), e = b.reduce((a, m) => a + (m.price || 0), 0); return q && e ? e / q : null; };
    const calPrice = {}; F.ammo.forEach(a => { const p = priceOf(a.id); if (p == null) return; const k = low(a.caliber), o = calPrice[k] || (calPrice[k] = { q: 0, e: 0 }); buysOf(a.id).forEach(m => { if (m.price) { o.q += m.qty; o.e += m.price; } }); });
    const gunPrice = w => { const g = F.gun(w); if (!g) return null; const o = calPrice[low(g.caliber)]; return o && o.q ? o.e / o.q : null; };
    const evPrice = e => (e.m && priceOf(e.m)) || gunPrice(e.w);

    return { today, groups, groupGuns, drills, fac, FACTORS, RESULTS, pairs, priceOf, gunPrice, evPrice, barrelRounds, lotOf };
  }
  return { build, lin, mean, sdev, strength, add, between };
})();
