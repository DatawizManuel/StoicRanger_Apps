/* SR Recon — position and grid, bearings, saved points, sun and moon, and the units. Taken over unchanged from
   SR Field Kit's Navigate (js/kit.js, 0.1.0–0.10.0) so both apps compute the same; only the page wiring is new.
   window.__nav is what the map, routes, converter (js/nav3.js) and sightings (js/sightings.js) use. */
'use strict';
(function(){
  const $ = id => document.getElementById(id);
  const store = window.FKStore;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

  // ---- units: metric (default) or imperial, for display only; all maths stay metric ----
  const IMP = () => document.documentElement.dataset.units === "imp";
  window.FKUnits = { imp: IMP, dist: m => IMP() ? (m < 1609.344 ? Math.round(m*1.09361) + " yd" : (m/1609.344).toFixed(2) + " mi") : (m < 1000 ? Math.round(m) + " m" : (m/1000).toFixed(2) + " km"),
    small: m => IMP() ? Math.round(m*1.09361) + " yd" : Math.round(m) + " m", alt: m => IMP() ? Math.round(m*3.28084) + " ft" : Math.round(m) + " m" };
  window.__setUnits = imp => { if (imp) document.documentElement.dataset.units = "imp"; else delete document.documentElement.dataset.units; window.dispatchEvent(new Event("fk-units")); };

  // ================= NAVIGATE: geo maths =================
  const RAD = Math.PI/180, DEG = 180/Math.PI;
  const WA = 6378137, WF = 1/298.257223563, E2 = WF*(2-WF), EP2 = E2/(1-E2), K0 = 0.9996;
  const BANDS = "CDEFGHJKLMNPQRSTUVWX";
  function utmZone(lat, lon){
    let z = Math.floor((lon+180)/6)+1;
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) z = 32;
    if (lat >= 72 && lat < 84){ if (lon >= 0 && lon < 9) z = 31; else if (lon >= 9 && lon < 21) z = 33; else if (lon >= 21 && lon < 33) z = 35; else if (lon >= 33 && lon < 42) z = 37; }
    return z;
  }
  function toUTM(lat, lon, zone){
    zone = zone || utmZone(lat, lon);
    const l0 = ((zone-1)*6-180+3)*RAD, p = lat*RAD, l = lon*RAD;
    const e4 = E2*E2, e6 = e4*E2;
    const N = WA/Math.sqrt(1-E2*Math.sin(p)**2), T = Math.tan(p)**2, C = EP2*Math.cos(p)**2, A = Math.cos(p)*(l-l0);
    const M = WA*((1-E2/4-3*e4/64-5*e6/256)*p - (3*E2/8+3*e4/32+45*e6/1024)*Math.sin(2*p) + (15*e4/256+45*e6/1024)*Math.sin(4*p) - (35*e6/3072)*Math.sin(6*p));
    const E = K0*N*(A + (1-T+C)*A**3/6 + (5-18*T+T*T+72*C-58*EP2)*A**5/120) + 500000;
    let Nn = K0*(M + N*Math.tan(p)*(A*A/2 + (5-T+9*C+4*C*C)*A**4/24 + (61-58*T+T*T+600*C-330*EP2)*A**6/720));
    if (lat < 0) Nn += 10000000;
    return { zone, E, N: Nn, south: lat < 0, band: BANDS[Math.min(19, Math.max(0, Math.floor((lat+80)/8)))], conv: (lon - ((zone-1)*6-180+3))*Math.sin(p) };
  }
  function fromUTM(zone, E, N, south){
    const e4 = E2*E2, e6 = e4*E2, l0 = ((zone-1)*6-180+3)*RAD;
    const M = (south ? N-10000000 : N)/K0, mu = M/(WA*(1-E2/4-3*e4/64-5*e6/256));
    const e1 = (1-Math.sqrt(1-E2))/(1+Math.sqrt(1-E2));
    const p1 = mu + (3*e1/2-27*e1**3/32)*Math.sin(2*mu) + (21*e1*e1/16-55*e1**4/32)*Math.sin(4*mu) + (151*e1**3/96)*Math.sin(6*mu) + (1097*e1**4/512)*Math.sin(8*mu);
    const N1 = WA/Math.sqrt(1-E2*Math.sin(p1)**2), T1 = Math.tan(p1)**2, C1 = EP2*Math.cos(p1)**2;
    const R1 = WA*(1-E2)/Math.pow(1-E2*Math.sin(p1)**2, 1.5), D = (E-500000)/(N1*K0);
    const lat = p1 - (N1*Math.tan(p1)/R1)*(D*D/2 - (5+3*T1+10*C1-4*C1*C1-9*EP2)*D**4/24 + (61+90*T1+298*C1+45*T1*T1-252*EP2-3*C1*C1)*D**6/720);
    const lon = l0 + (D - (1+2*T1+C1)*D**3/6 + (5-2*C1+28*T1-3*C1*C1+8*EP2+24*T1*T1)*D**5/120)/Math.cos(p1);
    return { lat: lat*DEG, lon: lon*DEG };
  }
  const COLS = ["ABCDEFGH","JKLMNPQR","STUVWXYZ"], ROWS = "ABCDEFGHJKLMNPQRSTUV";
  function toMGRS(lat, lon, digits = 5){
    if (lat < -80 || lat >= 84) return null;
    const u = toUTM(lat, lon), set = (u.zone-1) % 3;
    const col = COLS[set][Math.floor(u.E/100000)-1];
    const row = ROWS[(Math.floor(u.N/100000) + (u.zone % 2 === 0 ? 5 : 0)) % 20];
    const f = Math.pow(10, 5-digits);
    const e = String(Math.floor((u.E % 100000)/f)).padStart(digits,"0"), n = String(Math.floor((u.N % 100000)/f)).padStart(digits,"0");
    return { gzd: u.zone + u.band, sq: col + row, e, n, u };
  }
  function fromMGRS(s){
    const m = s.toUpperCase().replace(/\s+/g,"").match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
    if (!m || m[5].length % 2 || m[5].length > 10) return null;
    const zone = +m[1], band = m[2], d = m[5].length/2;
    const set = (zone-1) % 3, ci = COLS[set].indexOf(m[3]);
    if (ci < 0 || zone < 1 || zone > 60) return null;
    const half = d ? Math.pow(10, 5-d)/2 : 50000;
    const E = (ci+1)*100000 + (d ? +m[5].slice(0,d)*Math.pow(10,5-d) : 0) + half;
    let ri = ROWS.indexOf(m[4]) - (zone % 2 === 0 ? 5 : 0); ri = (ri+20) % 20;
    const south = band < "N", bLat = -80 + BANDS.indexOf(band)*8;
    const minN = toUTM(bLat, (zone-1)*6-180+3, zone).N;
    let N = ri*100000 + (d ? +m[5].slice(d)*Math.pow(10,5-d) : 0) + half;
    while (N < minN - 100000) N += 2000000;
    return fromUTM(zone, E, N, south);
  }
  function parsePos(s){
    s = (s || "").trim(); if (!s) return null;
    const ll = s.match(/^(-?\d+(?:[.,]\d+)?)\s*°?\s*([NS])?\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)\s*°?\s*([EWO])?$/i);
    if (ll){
      let lat = +ll[1].replace(",","."), lon = +ll[3].replace(",",".");
      if (ll[2] && /s/i.test(ll[2])) lat = -Math.abs(lat);
      if (ll[4] && /w/i.test(ll[4])) lon = -Math.abs(lon);
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
    }
    return fromMGRS(s);
  }
  const fmtMGRS = (g, sp = true) => g ? (sp ? `${g.gzd} ${g.sq} ${g.e} ${g.n}` : g.gzd+g.sq+g.e+g.n) : "outside MGRS";
  window.FKmgrs = (lat, lon) => fmtMGRS(toMGRS(lat, lon));   // for the FK_Points sheet (js/sync.js)
  const dms = (v, pos, neg) => { const a = Math.abs(v), d = Math.floor(a), mm = (a-d)*60, m = Math.floor(mm), s = (mm-m)*60;
    return `${d}° ${String(m).padStart(2,"0")}′ ${s.toFixed(1).padStart(4,"0")}″ ${v >= 0 ? pos : neg}`; };
  function bearing(a, b){
    const p1 = a.lat*RAD, p2 = b.lat*RAD, dl = (b.lon-a.lon)*RAD;
    const y = Math.sin(dl)*Math.cos(p2), x = Math.cos(p1)*Math.sin(p2) - Math.sin(p1)*Math.cos(p2)*Math.cos(dl);
    const h = Math.sin((p2-p1)/2)**2 + Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
    return { brg: (Math.atan2(y,x)*DEG + 360) % 360, dist: 2*6371008.8*Math.asin(Math.sqrt(h)) };
  }
  const norm360 = x => ((x % 360) + 360) % 360;
  const mils = deg => Math.round(norm360(deg)*6400/360) % 6400;
  
  // ================= NAVIGATE: sun and moon =================
  const jd = t => t/86400000 + 2440587.5;
  function sunEq(d){
    const g = (357.529 + 0.98560028*d)*RAD, q = 280.459 + 0.98564736*d;
    const L = (q + 1.915*Math.sin(g) + 0.020*Math.sin(2*g))*RAD, e = (23.439 - 0.00000036*d)*RAD;
    return { ra: Math.atan2(Math.cos(e)*Math.sin(L), Math.cos(L)), dec: Math.asin(Math.sin(e)*Math.sin(L)), lon: L };
  }
  function moonEq(d){
    const L = 218.316 + 13.176396*d, M = (134.963 + 13.064993*d)*RAD, F = (93.272 + 13.229350*d)*RAD;
    const D = (297.850 + 12.190749*d)*RAD, Ms = (357.529 + 0.98560028*d)*RAD, s = Math.sin;
    const lon = (L + 6.289*s(M) - 1.274*s(M-2*D) + 0.658*s(2*D) - 0.186*s(Ms) - 0.059*s(2*M-2*D) - 0.057*s(M-2*D+Ms) + 0.053*s(M+2*D)
      + 0.046*s(2*D-Ms) + 0.041*s(M-Ms) - 0.035*s(D) - 0.031*s(M+Ms) - 0.015*s(2*F-2*D) + 0.011*s(M-4*D))*RAD;
    const lat = (5.128*s(F) - 0.173*s(F-2*D) - 0.055*s(M-F-2*D) - 0.046*s(M+F-2*D) + 0.033*s(F+2*D) + 0.017*s(2*M+F))*RAD;
    const e = (23.439 - 0.00000036*d)*RAD;
    return { ra: Math.atan2(Math.sin(lon)*Math.cos(e) - Math.tan(lat)*Math.sin(e), Math.cos(lon)),
             dec: Math.asin(Math.sin(lat)*Math.cos(e) + Math.cos(lat)*Math.sin(e)*Math.sin(lon)), lon };
  }
  function alt(body, t, lat, lon){
    const d = jd(t) - 2451545.0, q = body(d);
    const lst = (280.46061837 + 360.98564736629*d + lon)*RAD, H = lst - q.ra, p = lat*RAD;
    return Math.asin(Math.sin(p)*Math.sin(q.dec) + Math.cos(p)*Math.cos(q.dec)*Math.cos(H))*DEG;
  }
  function crossings(body, h0, t0, t1, lat, lon){
    const out = [], step = 600000; let ta = t0, fa = alt(body, ta, lat, lon) - h0;
    for (let tb = t0+step; tb <= t1; tb += step){
      const fb = alt(body, tb, lat, lon) - h0;
      if ((fa < 0) !== (fb < 0)){
        let a = ta, b = tb, va = fa;
        for (let i = 0; i < 20; i++){ const m = (a+b)/2, vm = alt(body, m, lat, lon) - h0; if ((vm < 0) === (va < 0)){ a = m; va = vm; } else b = m; }
        out.push({ t: (a+b)/2, up: fa < 0 });
      }
      ta = tb; fa = fb;
    }
    return out;
  }
  const first = (arr, up) => (arr.find(x => x.up === up) || {}).t;
  function dayLight(date, lat, lon){
    const t0 = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(), t1 = t0 + 86400000;
    const rs = crossings(sunEq, -0.833, t0, t1, lat, lon), civ = crossings(sunEq, -6, t0, t1, lat, lon), nau = crossings(sunEq, -12, t0, t1, lat, lon);
    const mo = crossings(moonEq, 0.125, t0, t1, lat, lon);
    let noon = null, best = -99; for (let t = t0; t <= t1; t += 300000){ const a = alt(sunEq, t, lat, lon); if (a > best){ best = a; noon = t; } }
    const rise = first(rs, true), set = first(rs, false);
    return { rise, set, dawn: first(civ, true), dusk: first(civ, false), ndawn: first(nau, true), ndusk: first(nau, false),
             noon, noonAlt: best, mrise: first(mo, true), mset: first(mo, false), allDay: !rs.length && alt(sunEq, t0+43200000, lat, lon) > 0, allNight: !rs.length && best < -0.833 };
  }
  function moonPhase(t){
    const d = jd(t) - 2451545.0, el = norm360((moonEq(d).lon - sunEq(d).lon)*DEG);
    return { el, frac: (1 - Math.cos(el*RAD))/2 };
  }
  function nextPhase(t, target){
    const step = 3600000; let pd = norm360(moonPhase(t).el - target);
    for (let x = t + step; x < t + 32*86400000; x += step){
      const d = norm360(moonPhase(x).el - target);
      if (pd > 180 && d < 180) return x - step*d/(d + 360 - pd);
      pd = d;
    }
    return null;
  }
  const phaseName = el => el < 6 || el > 354 ? "New moon" : el < 84 ? "Waxing crescent" : el < 96 ? "First quarter" : el < 174 ? "Waxing gibbous" : el < 186 ? "Full moon" : el < 264 ? "Waning gibbous" : el < 276 ? "Last quarter" : "Waning crescent";
  function moonPath(el, r = 50, c = 60){
    const k = Math.cos(el*RAD), rx = Math.abs(k)*r, wax = el < 180, gib = k < 0;
    const s1 = wax ? 1 : 0, s2 = wax ? (gib ? 1 : 0) : (gib ? 0 : 1);
    return `M${c} ${c-r} A${r} ${r} 0 0 ${s1} ${c} ${c+r} A${rx.toFixed(2)} ${r} 0 0 ${s2} ${c} ${c-r}Z`;
  }
  const hm = t => t == null ? "–" : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const dur = ms => ms == null || !isFinite(ms) ? "–" : `${Math.floor(ms/3600000)} h ${String(Math.round(ms/60000) % 60).padStart(2,"0")} min`;
  
  // ================= NAVIGATE: page =================
  let here = store.get("sr-pos", null);
  const points = store.get("sr-points", []);
  const setHere = (p, src) => { here = { lat: p.lat, lon: p.lon, src, acc: p.acc, alt: p.alt, t: Date.now() }; store.set("sr-pos", here); renderPos(); renderSun(); };
  function locate(btn){
    const msg = $("posMsg");
    if (!("geolocation" in navigator)){ msg.textContent = "This browser can't give a position. Type one instead."; return; }
    msg.textContent = "Getting a fix…"; btn.disabled = true;
    navigator.geolocation.getCurrentPosition(p => { btn.disabled = false; msg.textContent = "";
        setHere({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, alt: p.coords.altitude }, "GPS"); },
      e => { btn.disabled = false; if (e.code === 1 && window.FKNative){ msg.innerHTML = 'Location permission was refused. Type a position instead, or <button type="button" class="lnk" id="openPerm">allow it in the settings</button>.'; $("openPerm").onclick = () => FKNative.openAppSettings(); }
        else msg.textContent = e.code === 1 ? "Location permission was refused. Type a position instead, or allow it in the browser settings." : "No fix yet. Try again in the open, or type a position.";
        $("sunWhere").textContent = msg.textContent; },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
  }
  function renderPos(){
    if (!here){ $("gridref").innerHTML = `<span class="note">No position yet. Tap "Use my position" or type one.</span>`; $("posOut").innerHTML = ""; renderBrg(); return; }
    const g = toMGRS(here.lat, here.lon), u = g ? g.u : toUTM(here.lat, here.lon);
    $("gridref").innerHTML = `<small>MGRS · ${here.src === "GPS" ? "from GPS" : "entered"}</small><b>${fmtMGRS(g)}</b>`;
    const g4 = toMGRS(here.lat, here.lon, 4), g3 = toMGRS(here.lat, here.lon, 3);
    $("posOut").innerHTML = [
      ["8-figure (10 m)", fmtMGRS(g4)], ["6-figure (100 m)", fmtMGRS(g3)],
      ["UTM", `${u.zone}${u.band} ${Math.floor(u.E)} E ${Math.floor(u.N)} N`],
      ["Lat / lon", `${here.lat.toFixed(5)}, ${here.lon.toFixed(5)}`],
      ["Degrees, min, sec", `${dms(here.lat,"N","S")}<br>${dms(here.lon,"E","W")}`],
      ["Accuracy · altitude", `${here.acc ? "± " + FKUnits.small(here.acc) : "–"} · ${here.alt != null ? FKUnits.alt(here.alt) : "–"}`]
    ].map(([k,v]) => `<div><small>${k}</small><span class="val">${v}</span></div>`).join("");
    renderBrg();
  }
  function renderBrg(){
    const tgt = parsePos($("tgtIn").value) || (points[+$("tgtPick").value - 1] || null);
    if (!here || !tgt){ $("brgOut").innerHTML = `<div><small>Bearing</small><span class="val">${!here ? "Set your position first" : "Enter a target"}</span></div>`; return; }
    const b = bearing(here, tgt), dec = +$("decl").value || 0, conv = toUTM(here.lat, here.lon).conv;
    const mag = norm360(b.brg - dec), grid = norm360(b.brg - conv);
    $("brgOut").innerHTML = [
      ["Distance", FKUnits.dist(b.dist)],
      ["Magnetic", `${mag.toFixed(0)}° · ${mils(mag)} mil`], ["True", `${b.brg.toFixed(0)}° · ${mils(b.brg)} mil`],
      ["Grid", `${grid.toFixed(0)}° · ${mils(grid)} mil`], ["Back bearing (mag)", `${norm360(mag+180).toFixed(0)}° · ${mils(mag+180)} mil`],
      ["Convergence", `${conv >= 0 ? "+" : ""}${conv.toFixed(2)}°`]
    ].map(([k,v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("");
  }
  function renderPts(){
    $("ptTable").innerHTML = points.length ? `<thead><tr><th>Name</th><th>MGRS</th><th>From you</th><th></th></tr></thead><tbody>` + points.map((p,i) => {
      const b = here ? bearing(here, p) : null;
      return `<tr><td>${esc(p.name)}</td><td>${fmtMGRS(toMGRS(p.lat, p.lon))}</td><td>${b ? FKUnits.dist(b.dist) + " · " + mils(b.brg - (+$("decl").value || 0)) + " mil" : "–"}</td><td><button class="x" type="button" data-del="${i}" aria-label="Delete ${esc(p.name)}">×</button></td></tr>`; }).join("") + "</tbody>"
      : `<tbody><tr><td class="empty">No saved points yet.</td></tr></tbody>`;
    $("tgtPick").innerHTML = `<option value="">–</option>` + points.map((p,i) => `<option value="${i+1}">${esc(p.name)}</option>`).join("");
    if (window.__nav && window.__nav.onPoints) window.__nav.onPoints();
  }
  $("gpsBtn").onclick = () => locate($("gpsBtn"));
  window.addEventListener("fk-units", () => { renderPos(); renderPts(); });
  $("gpsBtn2").onclick = () => locate($("gpsBtn2"));
  $("posIn").addEventListener("change", () => { const p = parsePos($("posIn").value); if (p){ $("posMsg").textContent = ""; setHere(p, "typed"); renderPts(); } else $("posMsg").textContent = "Can't read that. Use MGRS like 30U YC 08213 07235, or lat, lon like 51.4779, -0.0015."; });
  ["tgtIn","decl"].forEach(id => $(id).addEventListener("input", () => { renderBrg(); renderPts(); }));
  $("tgtPick").onchange = () => { $("tgtIn").value = ""; renderBrg(); };
  $("ptSave").onclick = () => { if (!here) return; points.push({ uid: "p-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: $("ptName").value.trim() || "Point " + (points.length+1), lat: here.lat, lon: here.lon }); store.set("sr-points", points); $("ptName").value = ""; renderPts(); };
  $("ptTable").onclick = e => { const b = e.target.closest("[data-del]"); if (b){ points.splice(+b.dataset.del, 1); store.set("sr-points", points); renderPts(); renderBrg(); } };
  /** For the map, routes and converter (js/nav3.js): the same position, points and declination as this page. */
  window.__nav = { here: () => here, points, setHere: (p, src) => { setHere(p, src); renderPts(); }, renderPts: () => renderPts(),
    addPoint: (name, lat, lon) => { points.push({ uid: "p-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: name || "Point " + (points.length+1), lat, lon }); store.set("sr-points", points); renderPts(); },
    setTarget: (lat, lon) => { $("tgtIn").value = lat.toFixed(6) + ", " + lon.toFixed(6); $("tgtPick").value = ""; renderBrg(); },
    decl: () => +$("decl").value || 0, onPoints: null };
  { const d = store.get("sr-decl", null); if (d != null && d !== "") $("decl").value = d; }
  $("decl").addEventListener("change", () => store.set("sr-decl", $("decl").value));
  
  function renderSun(){
    const dv = $("sunDate").value, base = dv ? new Date(dv + "T12:00:00") : new Date();
    if (!here){ $("sunWhere").textContent = `No position yet. Tap "Use my position", or type one on the Position & grid tab.`; $("sunOut").innerHTML = ""; $("sunTable").innerHTML = ""; $("moonSvg").innerHTML = ""; $("moonTxt").innerHTML = ""; return; }
    $("sunWhere").textContent = `For ${fmtMGRS(toMGRS(here.lat, here.lon))} (${here.lat.toFixed(3)}, ${here.lon.toFixed(3)})${here.src === "GPS" ? ", from GPS" : ""}.`;
    const L = dayLight(base, here.lat, here.lon);
    $("sunOut").innerHTML = [
      ["First light", hm(L.dawn)], ["Sunrise", L.allDay ? "Up all day" : L.allNight ? "No sunrise" : hm(L.rise)], ["Sunset", hm(L.set)], ["Last light", hm(L.dusk)],
      ["Daylight", L.allDay ? "24 h" : dur(L.set - L.rise)], ["Sun highest", `${hm(L.noon)} · ${Math.round(L.noonAlt)}°`],
      ["Nautical dawn", hm(L.ndawn)], ["Nautical dusk", hm(L.ndusk)], ["Moonrise", hm(L.mrise)], ["Moonset", hm(L.mset)]
    ].map(([k,v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("");
    const ph = moonPhase(base.getTime()), nf = nextPhase(base.getTime(), 180), nn = nextPhase(base.getTime(), 0);
    $("moonSvg").innerHTML = `<circle cx="60" cy="60" r="50" class="moon-dark"/><path d="${moonPath(ph.el)}" class="moon-lit"/>`;
    const dd = t => t ? new Date(t).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "–";
    $("moonTxt").innerHTML = `<b>${phaseName(ph.el)}</b><span>${Math.round(ph.frac*100)} % lit</span><span>Full moon: ${dd(nf)}</span><span>New moon: ${dd(nn)}</span>`;
    let rows = "";
    for (let i = 0; i < 7; i++){
      const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 12), x = dayLight(day, here.lat, here.lon), m = moonPhase(day.getTime());
      rows += `<tr><td>${day.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</td><td>${hm(x.dawn)}</td><td>${hm(x.rise)}</td><td>${hm(x.set)}</td><td>${hm(x.dusk)}</td><td>${Math.round(m.frac*100)} %</td></tr>`;
    }
    $("sunTable").innerHTML = `<thead><tr><th>Day</th><th>First light</th><th>Sunrise</th><th>Sunset</th><th>Last light</th><th>Moon</th></tr></thead><tbody>${rows}</tbody>`;
  }
  $("sunDate").value = new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  $("sunDate").addEventListener("change", renderSun);
  renderPos(); renderPts(); renderSun();
  
  window.__core = { toMGRS, fmtMGRS, parsePos, bearing, mils, norm360, dms, toUTM };
})();
