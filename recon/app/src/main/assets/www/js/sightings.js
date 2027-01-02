/* SR Recon 0.1.0 — the field notebook: sightings on the map, Quick mark, the sighting form (own position, compass
   bearing, distance by estimate / mil relation / second bearing, object grid, category, count, movement, notes,
   photo with a stamp, panorama sketch), the Log, one sighting, sending (SR_Comms or the share menu) and exports.
   As in mockup v4 (https://claude.ai/artifact/MX6Zeziwj7jF6FNGefDVpw), decided by Manuel 2026-12-26/27.
   db keys (add-only): rc-sightings [{id, n, t, cat, count, move, notes, look, equip, own:{lat,lon,acc,src},
   brgMag, decl, brgSrc, distHow, dist, mil:{size,read}, x2:{own, brgMag}, obj:{lat,lon}, photos:[id], sketch,
   quick, sent:[{t, how, fmt}], created, updated}], rc-trash (deleted, kept 30 days), rc-seq, rc-layers, rc-export.
   Photos: files/photos/<id>.enc on the phone (encrypted, MainActivity), shown through /photos/<id>. */
'use strict';
(function(){
  const $ = id => document.getElementById(id);
  const store = window.FKStore, N = window.FKNative || null, nav = window.__nav, C = window.__core;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const toast = (t, ms) => window.FK && FK.toast ? FK.toast(t, ms) : null;
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const cbs = {}; let cbn = 0;
  const prevCb = window.FKNativeCallback;
  window.FKNativeCallback = (id, res) => { if (cbs[id]){ const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = "sg-" + (++cbn); cbs[id] = res; fn(id); });
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  const R = 6371008.8, rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI, norm = x => ((x % 360) + 360) % 360;
  const mils = d => Math.round(norm(d) * 6400 / 360) % 6400;
  const mg = (p, d) => p ? C.fmtMGRS(C.toMGRS(p.lat, p.lon, d || 5)) : "–";
  const fmtD = m => window.FKUnits ? FKUnits.dist(m) : Math.round(m) + " m";
  const d3 = x => String(Math.round(norm(x)) % 360).padStart(3, "0") + "°";

  // ---------- model ----------
  const CATS = [
    { id: "wild", name: "Wildlife", c: "#4B5320" }, { id: "people", name: "People", c: "#5E161F" }, { id: "vehicle", name: "Vehicle", c: "#4A5560" },
    { id: "track", name: "Track / sign", c: "#5C462A" }, { id: "air", name: "Aircraft", c: "#2E5560" }, { id: "other", name: "Other", c: "#6B6B6B" } ];
  const QUICK = { id: "", name: "Quick mark", c: "#9A5B12" };
  const cat = id => CATS.find(c => c.id === id) || QUICK;
  const DIRS = [["", "–"], ["N", "N"], ["NE", "NE"], ["E", "E"], ["SE", "SE"], ["S", "S"], ["SW", "SW"], ["W", "W"], ["NW", "NW"], ["?", "?"]];
  const SIZES = [["1.8", "Standing person, 1.8 m"], ["0.9", "Person kneeling, 0.9 m"], ["0.5", "Shoulder width, 0.5 m"], ["1.0", "Roe deer, 1.0 m long"], ["1.3", "Red deer, 1.3 m high"],
    ["1.5", "Car height, 1.5 m"], ["4.5", "Car length, 4.5 m"], ["2.0", "Door height, 2.0 m"], ["c", "Other size"]];
  let list = store.get("rc-sightings", []); if (!Array.isArray(list)) list = [];
  const save = () => { store.set("rc-sightings", list); renderBadge(); drawMarkers(); };
  const byId = id => list.find(s => s.id === id);
  const nextN = () => { const n = Math.max(store.get("rc-seq", 0), ...list.map(s => s.n || 0)) + 1; store.set("rc-seq", n); return n; };

  // ---------- geometry ----------
  /** Point at distance d (m) along true bearing b from p (sphere, fine for sightings). */
  function dest(p, b, d){
    const dr = d / R, br = rad(b), la = rad(p.lat), lo = rad(p.lon);
    const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(br));
    const lo2 = lo + Math.atan2(Math.sin(br) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
    return { lat: deg(la2), lon: ((deg(lo2) + 540) % 360) - 180 };
  }
  /** Where the ray from a at true bearing b1 meets the ray from c at true bearing b2 (local plane). */
  function cross(a, b1, c, b2){
    const k = Math.cos(rad((a.lat + c.lat) / 2)), X = p => rad(p.lon - a.lon) * R * k, Y = p => rad(p.lat - a.lat) * R;
    const d1 = [Math.sin(rad(b1)), Math.cos(rad(b1))], d2 = [Math.sin(rad(b2)), Math.cos(rad(b2))];
    const det = d1[0] * -d2[1] + d2[0] * d1[1];
    if (Math.abs(det) < Math.sin(rad(4))) return { err: "The two bearings are almost parallel. Move further to the side before the second bearing." };
    const ex = X(c), ey = Y(c);
    const t1 = (ex * -d2[1] + d2[0] * ey) / det, t2 = (d1[0] * ey - d1[1] * ex) / det;
    if (t1 <= 0 || t2 <= 0) return { err: "The bearings don't meet in front of you. Check both bearings." };
    return { lat: a.lat + deg(t1 * d1[1] / R), lon: a.lon + deg(t1 * d1[0] / (R * k)), d: t1 };
  }
  /** Object position and distance of a sighting from what was entered. */
  function solve(s){
    const out = { obj: null, dist: null, err: "" };
    if (!s.own || s.brgMag == null || !isFinite(s.brgMag)) return out;
    const bT = norm(s.brgMag + (s.decl || 0));
    let d = null;
    if (s.distHow === "est" && s.dist > 0) d = +s.dist;
    else if (s.distHow === "mil" && s.mil && s.mil.size > 0 && s.mil.read > 0) d = s.mil.size * 1000 / s.mil.read;
    else if (s.distHow === "x2" && s.x2 && s.x2.own && s.x2.brgMag != null && isFinite(s.x2.brgMag)){
      const r = cross(s.own, bT, s.x2.own, norm(s.x2.brgMag + (s.decl || 0)));
      if (r.err) out.err = r.err; else d = r.d;
    }
    if (d && d > 0 && d < 50000){ out.dist = d; out.obj = dest(s.own, bT, d); }
    return out;
  }
  const where = s => s.obj || s.own || null;

  // ---------- time ----------
  const pad = n => String(n).padStart(2, "0");
  const MON = ["JAN","FEB","MAR","APR","MAY","JUN","JUL","AUG","SEP","OCT","NOV","DEC"];
  function zoneLetter(d){ const h = -d.getTimezoneOffset() / 60; if (!h) return "Z"; if (h > 0 && h <= 12 && h === Math.round(h)) return "ABCDEFGHIKLM"[h - 1]; if (h < 0 && h >= -12 && h === Math.round(h)) return "NOPQRSTUVWXY"[-h - 1]; return "Z"; }
  const dtg = t => { const d = new Date(t); return pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes()) + zoneLetter(d) + MON[d.getMonth()] + String(d.getFullYear()).slice(2); };
  const when = t => { const d = new Date(t); return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); };
  const localInput = t => { const d = new Date(t); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); };

  // ---------- small dialog helper (Back closes it) ----------
  function dialog(html, buttons, cls){
    return new Promise(res => {
      const d = document.createElement("div"); d.className = "dlg fkover " + (cls || "");
      d.innerHTML = `<div class="dlgbox" role="dialog" aria-modal="true">${html}<div class="actions">${buttons.map((b, i) => `<button type="button" class="button${b.ghost ? " ghost" : ""}" data-i="${i}">${esc(b.t)}</button>`).join("")}</div></div>`;
      const close = v => { d.remove(); res(v); };
      d.fkClose = () => close(null);
      d.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) close(buttons[+b.dataset.i].v); else if (e.target === d) close(null); });
      document.body.appendChild(d);
    });
  }
  window.__dialog = dialog;

  // ---------- positions ----------
  let lastFix = null;   // {lat, lon, acc, t}
  function fix(timeout){
    const g = window.__nav3 && __nav3.gps();
    if (g && Date.now() - g.t < 30000) return Promise.resolve(g);
    if (lastFix && Date.now() - lastFix.t < 30000) return Promise.resolve(lastFix);
    return new Promise(res => {
      if (!("geolocation" in navigator)) return res(null);
      navigator.geolocation.getCurrentPosition(p => { lastFix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now(), src: "GPS" }; res(lastFix); },
        () => res(null), { enableHighAccuracy: true, timeout: timeout || 20000, maximumAge: 15000 });
    });
  }

  // ---------- compass (MainActivity → RCCompass) ----------
  let compassOn = false, heading = null, headAt = 0, headAcc = 3, headUp = false, compassView = null;
  window.RCCompass = (az, pitch, acc, upright) => { heading = az; headAt = Date.now(); headAcc = acc; headUp = upright; if (compassView) compassView(); };
  function compassStart(){ if (compassOn || !N || !N.compassStart) return compassOn; compassOn = !!N.compassStart(); return compassOn; }
  function compassStop(){ if (compassOn && N && N.compassStop) N.compassStop(); compassOn = false; compassView = null; }
  const headNow = () => heading != null && Date.now() - headAt < 1500 ? heading : null;

  // ================= MAP: sightings layer, Quick mark, next waypoint =================
  const layers = window.__layers = Object.assign({ sight: true, route: true, teams: true }, store.get("rc-layers", {}));
  document.querySelectorAll("[data-layer]").forEach(b => {
    b.setAttribute("aria-pressed", layers[b.dataset.layer] !== false);
    b.onclick = () => { const k = b.dataset.layer; layers[k] = !layers[k]; b.setAttribute("aria-pressed", layers[k]); store.set("rc-layers", layers);
      if (k === "route" && window.__nav3) __nav3.drawRoute(); drawMarkers(); window.dispatchEvent(new Event("rc-layers")); };
  });
  let markers = [];
  function drawMarkers(){
    const map = window.__nav3 && __nav3.map(); if (!map || !window.maplibregl) return;
    markers.forEach(m => m.remove()); markers = [];
    if (layers.sight === false) return;
    list.forEach(s => {
      const p = where(s); if (!p) return;
      const el = document.createElement("div"); el.className = "rmk";
      el.innerHTML = `<div class="rpin${s.sent && s.sent.length ? "" : " unsent"}" style="--c:${cat(s.cat).c}"><b>${s.n}</b></div>`;
      el.title = "#" + s.n + " " + cat(s.cat).name;
      el.addEventListener("click", e => { e.stopPropagation(); location.hash = "#detail/" + s.id; });
      markers.push(new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([p.lon, p.lat]).addTo(map));
    });
  }
  window.addEventListener("rc-map", () => setTimeout(drawMarkers, 50));

  function nextStrip(){
    const el = $("nextStrip"), r = window.__nav3 && __nav3.cur();
    if (!r || !r.wps.length || (r.ticked || 0) >= r.wps.length || layers.route === false){ el.hidden = true; return; }
    const t = r.ticked || 0, nx = r.wps[t], g = __nav3.gps(), from = g || (t > 0 ? r.wps[t - 1] : null);
    let txt = "Tap “Passed” on the Route tab at each waypoint";
    if (from){ const b = C.bearing(from, nx); txt = d3(b.brg - nav.decl()) + " · " + mils(b.brg - nav.decl()) + " mil · " + fmtD(b.dist) + (g ? " from you" : " from WP" + t); }
    el.innerHTML = `<div><small>Next: WP${t + 1} of ${r.wps.length} · ${esc(r.name)}</small><b>${esc(nx.name || "WP" + (t + 1))}</b><div class="note">${txt}</div></div><span>›</span>`;
    el.hidden = false; el.onclick = () => { location.hash = "#route"; };
  }

  $("qMark").onclick = async () => {
    const b = $("qMark"); b.disabled = true; $("qMsg").textContent = "Marking … hold the phone towards it";
    const started = compassStart();
    const [p] = await Promise.all([fix(15000), new Promise(r => setTimeout(r, started ? 1200 : 0))]);
    const h = headNow(); if (started) compassStop();
    const own = p ? { lat: p.lat, lon: p.lon, acc: p.acc, src: "GPS" } : nav.here() ? Object.assign({ src: "last" }, nav.here()) : null;
    const s = { id: uid("s-"), n: nextN(), t: new Date().toISOString(), cat: "", quick: true, count: null, move: "", notes: "", own, brgMag: h != null ? Math.round(h * 10) / 10 : null, decl: nav.decl(), brgSrc: h != null ? "compass" : "", distHow: "", photos: [], sent: [], created: new Date().toISOString() };
    s.updated = s.created; list.unshift(s); save(); store.flush();
    if (N && N.vibrate) N.vibrate(60);
    b.disabled = false;
    $("qMsg").textContent = "";
    toast(`Marked #${s.n}` + (h != null ? " · " + d3(h) : "") + (own ? "" : " · no position") + " · add details in the Log", 3500);
  };
  $("newSight").onclick = () => { draft = null; location.hash = "#sight"; };

  // ================= THE SIGHTING FORM =================
  let draft = null, dirty = false, editId = null;
  function blank(){ return { id: null, t: new Date().toISOString(), cat: "", count: 1, move: "", notes: "", look: "", equip: "", own: null, brgMag: null, decl: nav.decl(), brgSrc: "", distHow: "est", dist: null, mil: { size: 1.8, read: null }, x2: null, photos: [], sketch: null }; }
  const SB = $("sightBox");
  function openForm(id){
    editId = id || null;
    if (!draft || draft.__for !== (editId || "new")){
      draft = editId && byId(editId) ? JSON.parse(JSON.stringify(byId(editId))) : blank();
      if (!draft.distHow) draft.distHow = "est";
      if (!draft.mil) draft.mil = { size: 1.8, read: null };
      draft.__for = editId || "new"; dirty = false;
      if (!draft.own){ const h = nav.here(); fix(20000).then(p => { if (p && !draft.own){ draft.own = { lat: p.lat, lon: p.lon, acc: p.acc, src: "GPS" }; renderForm(); } }); if (h && Date.now() - (h.t || 0) < 600000) draft.own = Object.assign({}, h, { src: h.src === "GPS" ? "GPS" : h.src }); }
    }
    renderForm();
    compassStart();
    compassView = () => { if (curView() === "sight") paintCompass(); };
  }
  const curView = () => (location.hash || "#map").slice(1).split("/")[0] || "map";
  function title(){ return editId ? "Sighting #" + (byId(editId) || {}).n : "New sighting"; }
  function renderForm(){
    const f = draft, sv = solve(f), mag = f.brgMag;
    const hasC = !!(N && N.compassStart);
    SB.innerHTML = `
      <div class="sgroup"><h3>1 · Where you are <small>${f.own ? esc(f.own.src === "GPS" ? "GPS" + (f.own.acc ? " ± " + Math.round(f.own.acc) + " m" : "") : f.own.src === "typed" ? "typed" : "last known position") : "getting a fix …"}</small></h3>
        <div class="objbox" style="border-left-color:var(--you)"><small>Your position</small><b>${f.own ? esc(mg(f.own)) : "–"}</b></div>
        <div class="savebar" style="margin-top:8px"><button type="button" class="button ghost" id="sgFix">Get GPS fix</button><div class="field grow"><label for="sgOwnIn">Or type it</label><input id="sgOwnIn" type="text" autocomplete="off" spellcheck="false" placeholder="MGRS or lat, lon"></div></div>
        <div class="field"><label for="sgTime">Time</label><input id="sgTime" type="datetime-local" value="${localInput(f.t)}"></div>
      </div>
      <div class="sgroup"><h3>2 · Bearing to it <small>magnetic</small></h3>
        <div class="compass"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="crose" cx="50" cy="50" r="46"/>${[0, 90, 180, 270].map(a => `<line class="ctick" x1="50" y1="6" x2="50" y2="14" transform="rotate(${a} 50 50)"/>`).join("")}<g id="cRose"><text class="cn" x="50" y="25" text-anchor="middle">N</text></g><path class="cneedle" d="M50 10 L57 50 L50 44 L43 50 Z"/></svg>
          <div class="cread"><small id="cHow">${hasC ? "Point the phone at it: top edge, or hold it upright and look through the camera direction" : "No compass here: type the bearing from your compass"}</small><b id="cLive">${hasC ? "–" : ""}</b><span class="note bad" id="cWarn"></span></div></div>
        <div class="savebar"><button type="button" class="button" id="sgTake"${hasC ? "" : " disabled"}>Take bearing</button><div class="field grow"><label for="sgBrg">Bearing (° or mil)</label><input id="sgBrg" type="text" inputmode="decimal" value="${mag != null ? (Math.round(mag * 10) / 10) : ""}" placeholder="47 or 835 mil"></div></div>
        <p class="note">${mag != null ? `Taken: <b class="mono">${d3(mag)} · ${mils(mag)} mil</b> magnetic${f.brgSrc === "compass" ? " (compass)" : ""}. Declination ${(f.decl || 0) >= 0 ? "+" : ""}${f.decl || 0}° (Tools › Position &amp; grid).` : "Not taken yet."}</p>
      </div>
      <div class="sgroup"><h3>3 · Distance</h3>
        <div class="seg" role="group" aria-label="Distance by">${[["est", "Estimate"], ["mil", "Mil relation"], ["x2", "2nd bearing"]].map(([k, t]) => `<button type="button" data-dh="${k}" aria-pressed="${f.distHow === k}">${t}</button>`).join("")}</div>
        <div id="sgDist">${distPane(f, sv)}</div>
        <div class="objbox"><small>Object position</small><b>${sv.obj ? esc(mg(sv.obj)) : "–"}</b><span>${sv.obj ? fmtD(sv.dist) + " · " + d3(mag) + " · " + sv.obj.lat.toFixed(5) + ", " + sv.obj.lon.toFixed(5) : sv.err ? esc(sv.err) : !f.own ? "Needs your position" : mag == null ? "Needs the bearing" : "Needs the distance"}</span></div>
      </div>
      <div class="sgroup"><h3>4 · What</h3>
        <div class="cats">${CATS.map(c => `<button type="button" data-cat="${c.id}" style="--c:${c.c}" aria-pressed="${f.cat === c.id}">${c.name}</button>`).join("")}</div>
        <div class="form"><div class="field"><label for="sgCount">How many</label><input id="sgCount" type="number" inputmode="numeric" min="0" step="1" value="${f.count == null ? "" : f.count}"></div><div class="field"><label>Moving</label><span class="note">${f.move ? esc(f.move === "?" ? "unknown direction" : "towards " + f.move) : "not moving"}</span></div></div>
        <div class="dirs" role="group" aria-label="Moving towards">${DIRS.map(([k, t]) => `<button type="button" data-mv="${k}" aria-pressed="${(f.move || "") === k}">${t}</button>`).join("")}</div>
        <div class="field"><label for="sgNotes">Notes</label><textarea id="sgNotes" rows="3" maxlength="2000">${esc(f.notes)}</textarea></div>
        <details class="more"${f.look || f.equip ? " open" : ""}><summary>For a SALUTE report</summary>
          <div class="field"><label for="sgLook">Unit / look (clothing, markings, species)</label><input id="sgLook" type="text" maxlength="200" value="${esc(f.look)}"></div>
          <div class="field"><label for="sgEquip">Equipment</label><input id="sgEquip" type="text" maxlength="200" value="${esc(f.equip)}"></div></details>
      </div>
      <div class="sgroup"><h3>5 · Photo and sketch</h3>
        <div class="thumbs">${f.photos.map(p => `<button type="button" class="thumb" data-ph="${esc(p)}" style="background-image:url('${photoUrl(p)}')" aria-label="Photo"><span class="x" data-phx="${esc(p)}" aria-label="Remove photo">×</span></button>`).join("")}</div>
        ${f.sketch ? `<img class="sketchprev" id="sgSkPrev" src="${f.sketch}" alt="Panorama sketch">` : ""}
        <div class="actions start wrap"><button type="button" class="button ghost" id="sgPhoto">Take photo</button><button type="button" class="button ghost" id="sgSketch">${f.sketch ? "Edit sketch" : "Panorama sketch"}</button></div>
        <input type="file" id="sgFile" accept="image/*" hidden>
        <p class="note">The photo gets a stamp with time, grid and bearing. Photos and sketches stay encrypted in Recon.</p>
      </div>
      <div class="savebtns"><button type="button" class="button ghost" id="sgSave">Save</button><button type="button" class="button" id="sgSend">Save + send</button></div>`;
    wireForm(); paintCompass();
  }
  function distPane(f, sv){
    if (f.distHow === "mil") return `<div class="form"><div class="field span2"><label for="sgSize">Known size</label><select id="sgSize">${SIZES.map(([v, t]) => `<option value="${v}"${(v === "c" ? !SIZES.some(x => +x[0] === +f.mil.size) : +v === +f.mil.size) ? " selected" : ""}>${t}</option>`).join("")}</select></div>
      <div class="field"><label for="sgSizeM">Size (m)</label><input id="sgSizeM" type="number" step="any" inputmode="decimal" value="${f.mil.size || ""}"></div><div class="field"><label for="sgMils">Reads (mil)</label><input id="sgMils" type="number" step="any" inputmode="decimal" value="${f.mil.read || ""}"></div></div>
      <p class="formula">distance (m) = size (m) × 1000 ÷ mils${sv.dist ? ` = <b>${Math.round(sv.dist)} m</b>` : ""}</p>`;
    if (f.distHow === "x2"){ const x = f.x2 || {};
      return `<p class="note">Walk at least a few dozen metres to the side, then take a second bearing to the same object. Recon puts it where the two bearings meet.</p>
      <div class="objbox" style="border-left-color:var(--you)"><small>Second spot</small><b>${x.own ? esc(mg(x.own)) : "–"}</b><span>${x.own && f.own ? fmtD(C.bearing(f.own, x.own).dist) + " from the first spot" : ""}</span></div>
      <div class="savebar" style="margin-top:8px"><button type="button" class="button ghost" id="sgX2Fix">Second spot: GPS</button><button type="button" class="button" id="sgX2Take"${N && N.compassStart ? "" : " disabled"}>Take 2nd bearing</button></div>
      <div class="field"><label for="sgX2Brg">2nd bearing (° or mil, magnetic)</label><input id="sgX2Brg" type="text" inputmode="decimal" value="${x.brgMag != null ? Math.round(x.brgMag * 10) / 10 : ""}"></div>`; }
    return `<div class="form"><div class="field"><label for="sgEst">Estimated distance (m)</label><input id="sgEst" type="number" inputmode="numeric" min="1" step="10" value="${f.dist || ""}"></div></div>`;
  }
  /** "47", "047°", "835 mil", "835m" → magnetic degrees. Numbers above 360 are taken as mils. */
  function readBrg(t){
    t = String(t || "").trim().toLowerCase().replace(",", "."); if (!t) return null;
    const m = t.match(/^(-?\d+(?:\.\d+)?)\s*(°|deg|mils?|m)?$/); if (!m) return NaN;
    let v = +m[1]; if ((m[2] && m[2].startsWith("m")) || v > 360) v = v * 360 / 6400;
    return v >= 0 && v < 360.0001 ? norm(v) : NaN;
  }
  function paintCompass(){
    const h = headNow(), live = $("cLive"); if (!live) return;
    live.textContent = h != null ? d3(h) + " · " + mils(h) + " mil" : (N && N.compassStart ? "–" : "");
    const rose = $("cRose"); if (rose && h != null) rose.setAttribute("transform", `rotate(${-h} 50 50)`);
    const w = $("cWarn"); if (w) w.textContent = h != null && headAcc < 2 ? "Compass needs calibrating: move the phone in a figure 8." : "";
    const how = $("cHow"); if (how && h != null) how.textContent = headUp ? "Phone upright: bearing of the camera direction" : "Phone flat: bearing of its top edge";
  }
  const touch = () => { dirty = true; };
  function rerenderKeep(){ const y = $("screen").scrollTop; renderForm(); $("screen").scrollTop = y; }
  function wireForm(){
    const f = draft;
    $("sgFix").onclick = async () => { $("sgFix").disabled = true; lastFix = null; const p = await fix(20000); if (p){ f.own = { lat: p.lat, lon: p.lon, acc: p.acc, src: "GPS" }; touch(); rerenderKeep(); } else { toast("No GPS fix. Type your position instead."); $("sgFix").disabled = false; } };
    $("sgOwnIn").onchange = () => { const p = C.parsePos($("sgOwnIn").value); if (p){ f.own = { lat: p.lat, lon: p.lon, src: "typed" }; touch(); rerenderKeep(); } else toast("Can't read that position"); };
    $("sgTime").onchange = () => { const v = $("sgTime").value; if (v){ f.t = new Date(v).toISOString(); touch(); } };
    $("sgTake").onclick = () => { const h = headNow(); if (h == null) return toast("No compass reading yet"); f.brgMag = Math.round(h * 10) / 10; f.brgSrc = "compass"; f.decl = nav.decl(); touch(); if (N && N.vibrate) N.vibrate(40); rerenderKeep(); };
    $("sgBrg").onchange = () => { const v = readBrg($("sgBrg").value); if (v == null){ f.brgMag = null; } else if (isNaN(v)) return toast("Bearing: degrees 0–360 or mils like 835 mil"); else { f.brgMag = v; f.brgSrc = "typed"; f.decl = nav.decl(); } touch(); rerenderKeep(); };
    SB.querySelectorAll("[data-dh]").forEach(b => b.onclick = () => { f.distHow = b.dataset.dh; touch(); rerenderKeep(); });
    if ($("sgEst")) $("sgEst").onchange = () => { f.dist = +$("sgEst").value || null; touch(); rerenderKeep(); };
    if ($("sgSize")){
      $("sgSize").onchange = () => { if ($("sgSize").value !== "c"){ f.mil.size = +$("sgSize").value; } touch(); rerenderKeep(); };
      $("sgSizeM").onchange = () => { f.mil.size = +$("sgSizeM").value || null; touch(); rerenderKeep(); };
      $("sgMils").onchange = () => { f.mil.read = +$("sgMils").value || null; touch(); rerenderKeep(); };
    }
    if ($("sgX2Fix")){
      $("sgX2Fix").onclick = async () => { lastFix = null; const p = await fix(20000); if (!p) return toast("No GPS fix"); f.x2 = Object.assign(f.x2 || {}, { own: { lat: p.lat, lon: p.lon, acc: p.acc, src: "GPS" } }); touch(); rerenderKeep(); };
      $("sgX2Take").onclick = () => { const h = headNow(); if (h == null) return toast("No compass reading yet"); f.x2 = Object.assign(f.x2 || {}, { brgMag: Math.round(h * 10) / 10 }); touch(); rerenderKeep(); };
      $("sgX2Brg").onchange = () => { const v = readBrg($("sgX2Brg").value); if (v != null && isNaN(v)) return toast("Bearing: degrees 0–360 or mils"); f.x2 = Object.assign(f.x2 || {}, { brgMag: v }); touch(); rerenderKeep(); };
    }
    SB.querySelectorAll("[data-cat]").forEach(b => b.onclick = () => { f.cat = f.cat === b.dataset.cat ? "" : b.dataset.cat; touch(); SB.querySelectorAll("[data-cat]").forEach(x => x.setAttribute("aria-pressed", x.dataset.cat === f.cat)); });
    SB.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { f.move = b.dataset.mv; touch(); rerenderKeep(); });
    $("sgCount").onchange = () => { f.count = $("sgCount").value === "" ? null : Math.max(0, Math.round(+$("sgCount").value)); touch(); };
    $("sgNotes").oninput = () => { f.notes = $("sgNotes").value; touch(); };
    $("sgLook").oninput = () => { f.look = $("sgLook").value; touch(); };
    $("sgEquip").oninput = () => { f.equip = $("sgEquip").value; touch(); };
    SB.querySelectorAll("[data-ph]").forEach(b => b.onclick = e => { if (e.target.closest("[data-phx]")) return; viewPhoto(b.dataset.ph); });
    SB.querySelectorAll("[data-phx]").forEach(x => x.onclick = e => { e.stopPropagation(); const id = x.dataset.phx; f.photos = f.photos.filter(p => p !== id); (f.__drop = f.__drop || []).push(id); touch(); rerenderKeep(); });
    $("sgPhoto").onclick = () => takePhoto();
    $("sgFile").onchange = () => { const fl = $("sgFile").files[0]; if (fl){ const u = URL.createObjectURL(fl); stampAndKeep(u, uid("p-")).then(() => URL.revokeObjectURL(u)); } $("sgFile").value = ""; };
    $("sgSketch").onclick = () => sketch();
    if ($("sgSkPrev")) $("sgSkPrev").onclick = () => sketch();
    $("sgSave").onclick = () => { const s = commit(); if (s) location.replace("#detail/" + s.id); };
    $("sgSend").onclick = () => { const s = commit(); if (s){ location.replace("#detail/" + s.id); setTimeout(() => sendDialog(s), 50); } };
  }
  function commit(){
    const f = draft, sv = solve(f), now = new Date().toISOString();
    if (!f.own && f.brgMag == null && !f.cat && !f.notes && !f.photos.length) { toast("Nothing to save yet"); return null; }
    const keep = ["t", "cat", "count", "move", "notes", "look", "equip", "own", "brgMag", "decl", "brgSrc", "distHow", "dist", "mil", "x2", "photos", "sketch"];
    let s = editId ? byId(editId) : null;
    if (!s){ s = { id: uid("s-"), n: nextN(), sent: [], created: now }; list.unshift(s); }
    keep.forEach(k => { s[k] = f[k] == null ? null : JSON.parse(JSON.stringify(f[k])); });
    s.obj = sv.obj; if (f.distHow !== "est") s.dist = sv.dist ? Math.round(sv.dist) : null;
    s.quick = !s.cat && !s.notes && s.quick; if (s.cat) delete s.quick;
    s.updated = now;
    (f.__drop || []).forEach(p => { if (N && N.photoDelete) N.photoDelete(p); else delWebPhoto(p); });
    draft = null; dirty = false; save(); store.flush();
    toast("Saved #" + s.n);
    return s;
  }
  // unsaved input: Back asks first (js/fk.js FK.guard)
  window.FK.guard = () => {
    if (curView() !== "sight" || !dirty) return false;
    dialog("<h3>Discard this sighting?</h3><p>What you entered is not saved yet.</p>", [{ t: "Keep editing", v: 0 }, { t: "Discard", v: 1, ghost: true }]).then(v => {
      if (v !== 1) return;
      (draft && draft.photos || []).forEach(p => { if (!editId || !(byId(editId).photos || []).includes(p)){ if (N && N.photoDelete) N.photoDelete(p); else delWebPhoto(p); } });
      draft = null; dirty = false; history.back();
    });
    return true;
  };

  // ---------- photos ----------
  const webPhotos = () => store.get("rc-webphotos", {});
  function delWebPhoto(id){ const w = webPhotos(); if (w[id]){ delete w[id]; store.set("rc-webphotos", w); } }
  function photoUrl(id){ return N && N.photoSave ? "/photos/" + encodeURIComponent(id) : (webPhotos()[id] || ""); }
  async function takePhoto(){
    if (!N || !N.takePhoto){ $("sgFile").click(); return; }
    const id = uid("p-"), r = await call(cb => N.takePhoto(id, cb));
    if (!r.ok){ if (r.msg !== "cancelled") toast(r.msg); return; }
    await stampAndKeep("/capture/" + encodeURIComponent(id) + "?t=" + Date.now(), id);
  }
  function stampLines(f){
    const sv = solve(f), a = [`SR RECON${editId ? " #" + (byId(editId) || {}).n : ""}  ${when(f.t)}  ${dtg(f.t)}`];
    a.push("OWN " + (f.own ? mg(f.own) : "–") + (f.brgMag != null ? `   BRG ${d3(f.brgMag)} / ${mils(f.brgMag)} mil mag` : ""));
    if (sv.obj) a.push(`OBJ ${mg(sv.obj)}   ${Math.round(sv.dist)} m`);
    return a;
  }
  async function stampAndKeep(src, id){
    const img = new Image(); img.decoding = "async";
    try { await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("The photo could not be read.")); img.src = src; }); }
    catch (e){ toast(e.message); return; }
    const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d");
    g.drawImage(img, 0, 0, w, h);
    const lines = stampLines(draft), fs = Math.max(14, Math.round(w / 48)), lh = Math.round(fs * 1.35), bh = lh * lines.length + fs * 0.8;
    g.fillStyle = "rgba(0,0,0,.62)"; g.fillRect(0, h - bh, w, bh);
    g.fillStyle = "#fff"; g.font = `600 ${fs}px "JetBrains Mono", monospace`; g.textBaseline = "top";
    lines.forEach((l, i) => g.fillText(l, fs * 0.6, h - bh + fs * 0.4 + i * lh));
    const data = cv.toDataURL("image/jpeg", 0.85);
    if (N && N.photoSave){ if (!N.photoSave(id, data.split(",")[1])) return toast("The photo could not be saved."); }
    else { const wp = webPhotos(); wp[id] = data; store.set("rc-webphotos", wp); }
    draft.photos.push(id); touch(); rerenderKeep();
  }
  function viewPhoto(id, s){
    const d = document.createElement("div"); d.className = "full fkover";
    d.innerHTML = `<img src="${photoUrl(id)}" alt="Photo"><div class="fullbar">${s && N && N.photoShare ? `<button type="button" class="button" id="phShare">Share…</button>` : ""}<button type="button" class="button" id="phClose">Close</button></div>`;
    d.fkClose = () => d.remove();
    document.body.appendChild(d);
    d.querySelector("#phClose").onclick = () => d.remove();
    const sh = d.querySelector("#phShare");
    if (sh) sh.onclick = async () => { const ok = await dialog("<h3>Share this photo?</h3><p>The copy you share is not encrypted: it goes to the app you pick. To keep it inside your group, send the sighting through SR_Comms instead.</p>", [{ t: "Share", v: 1 }, { t: "Cancel", v: 0, ghost: true }]); if (ok) N.photoShare(id, "SR-Recon-" + s.n); };
  }

  // ---------- panorama sketch ----------
  function sketch(){
    const f = draft, W = 1500, H = 600, top = 70, center = f.brgMag != null ? f.brgMag : null, span = 60;
    const d = document.createElement("div"); d.className = "full fkover";
    d.innerHTML = `<div class="sketchwrap"><canvas width="${W}" height="${H}"></canvas></div><div class="sketchbar"><button type="button" data-tool="pen" aria-pressed="true">Pen</button><button type="button" data-tool="erase" aria-pressed="false">Erase</button><button type="button" id="skUndo">Undo</button><button type="button" id="skClear">Clear</button><button type="button" id="skDone">Done</button></div>`;
    document.body.appendChild(d);
    const cv = d.querySelector("canvas"), g = cv.getContext("2d");
    const strokes = []; let tool = "pen", curS = null, bg = null;
    function scale(){
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      if (bg) g.drawImage(bg, 0, 0, W, H);
      else {
        g.fillStyle = "#f3f1ea"; g.fillRect(0, 0, W, top);
        g.strokeStyle = "#111"; g.fillStyle = "#111"; g.lineWidth = 2; g.font = '600 22px "JetBrains Mono", monospace'; g.textAlign = "center";
        g.beginPath(); g.moveTo(0, top); g.lineTo(W, top); g.stroke();
        if (center != null){
          for (let a = -span / 2; a <= span / 2; a += 1){
            const x = W / 2 + a * W / span, bb = norm(center + a), lab = Math.round(bb) % 10 === 0 || a === 0;
            if (Math.abs(a - Math.round(a)) > 1e-6) continue;
            const t5 = Math.round(bb) % 5 === 0;
            if (!t5 && !lab) continue;
            g.beginPath(); g.moveTo(x, top); g.lineTo(x, top - (lab ? 22 : 12)); g.stroke();
            if (lab && Math.abs(a) < span / 2 - 2) g.fillText(a === 0 ? d3(center) : String(Math.round(bb) % 360).padStart(3, "0"), x, 30);
          }
          g.strokeStyle = "#5E161F"; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, top); g.lineTo(W / 2, H); g.setLineDash([10, 10]); g.stroke(); g.setLineDash([]);
        } else { g.textAlign = "left"; g.fillText("Take a bearing first: then the scale shows degrees across the view", 16, 42); }
        g.strokeStyle = "#999"; g.lineWidth = 1.5; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(0, H * 0.62); g.lineTo(W, H * 0.62); g.stroke(); g.setLineDash([]);
      }
    }
    function redraw(){ scale(); strokes.forEach(s => { g.strokeStyle = s.tool === "erase" ? "#fff" : "#111"; g.lineWidth = s.tool === "erase" ? 26 : 4; g.lineCap = g.lineJoin = "round"; g.beginPath(); s.p.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); }); }
    if (f.sketch){ bg = new Image(); bg.onload = redraw; bg.src = f.sketch; }
    redraw();
    const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); curS = { tool, p: [pt(e)] }; strokes.push(curS); });
    cv.addEventListener("pointermove", e => { if (!curS) return; curS.p.push(pt(e)); redraw(); });
    cv.addEventListener("pointerup", () => { curS = null; });
    d.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => { tool = b.dataset.tool; d.querySelectorAll("[data-tool]").forEach(x => x.setAttribute("aria-pressed", x === b)); });
    d.querySelector("#skUndo").onclick = () => { strokes.pop(); redraw(); };
    d.querySelector("#skClear").onclick = () => { strokes.length = 0; bg = null; redraw(); };
    const done = () => { if (strokes.length || (!bg && f.sketch)){ f.sketch = strokes.length || bg ? cv.toDataURL("image/png") : null; touch(); } d.remove(); rerenderKeep(); };
    d.fkClose = done;
    d.querySelector("#skDone").onclick = done;
  }

  // ================= LOG =================
  let lf = "all";
  $("logCat").innerHTML = `<option value="">All categories</option>` + CATS.concat([QUICK]).map(c => `<option value="${c.id || "quick"}">${c.name}</option>`).join("");
  document.querySelectorAll("[data-lf]").forEach(b => b.onclick = () => { lf = b.dataset.lf; document.querySelectorAll("[data-lf]").forEach(x => x.setAttribute("aria-pressed", x === b)); renderLog(); });
  $("logCat").onchange = renderLog;
  const isSent = s => !!(s.sent && s.sent.length);
  function line2(s){
    const p = where(s), parts = [];
    if (p) parts.push((s.obj ? "" : "own ") + mg(p, 4));
    if (s.brgMag != null) parts.push(d3(s.brgMag));
    if (s.dist) parts.push(fmtD(s.dist));
    return parts.join(" · ") || "no position";
  }
  function renderLog(){
    const today = new Date().toDateString(), cf = $("logCat").value;
    const rows = list.filter(s => (lf !== "unsent" || !isSent(s)) && (lf !== "today" || new Date(s.t).toDateString() === today) && (!cf || (cf === "quick" ? !s.cat : s.cat === cf)));
    $("logList").innerHTML = rows.length ? rows.map(s => { const c = cat(s.cat);
      return `<button type="button" class="logrow" data-open="${s.id}" style="--c:${c.c}"><div class="lr1"><b>#${s.n} ${esc(c.name)}${s.count > 1 ? " ×" + s.count : ""}</b><span>${when(s.t)}</span></div>
        <div class="lr2">${esc(line2(s))}${s.move ? " · → " + esc(s.move) : ""}</div>${s.notes ? `<div class="note">${esc(s.notes.slice(0, 120))}</div>` : ""}
        <div class="lr3">${isSent(s) ? `<span class="tag ok">Sent</span>` : `<span class="tag">Not sent</span>`}${s.photos && s.photos.length ? `<span class="tag">Photo${s.photos.length > 1 ? " ×" + s.photos.length : ""}</span>` : ""}${s.sketch ? `<span class="tag">Sketch</span>` : ""}${!s.cat || s.brgMag == null || !s.own ? `<span class="tag warn">Add details</span>` : ""}</div></button>`; }).join("")
      : `<p class="empty">${list.length ? "Nothing matches this filter." : "No sightings yet. On the Map tab: Quick mark for one tap, or + Sighting for the full entry."}</p>`;
  }
  $("logList").addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) location.hash = "#detail/" + b.dataset.open; });
  function renderBadge(){ const n = list.filter(s => !isSent(s)).length, b = $("logBadge"); b.textContent = n; b.hidden = !n; }

  // ================= ONE SIGHTING =================
  function renderDetail(id){
    const s = byId(id), D = $("detailBox");
    if (!s){ D.innerHTML = `<p class="empty">This sighting is not here (deleted?).</p>`; return; }
    const c = cat(s.cat), mv = s.move ? (s.move === "?" ? "unknown direction" : "towards " + s.move) : "not moving";
    const rows = [["Time", when(s.t) + "<br>" + dtg(s.t)], ["Object", s.obj ? esc(mg(s.obj)) + "<br>" + s.obj.lat.toFixed(5) + ", " + s.obj.lon.toFixed(5) : "–"],
      ["From", s.own ? esc(mg(s.own)) + (s.own.src && s.own.src !== "GPS" ? " (" + esc(s.own.src === "typed" ? "typed" : "last known") + ")" : s.own.acc ? " ± " + Math.round(s.own.acc) + " m" : "") : "–"],
      ["Bearing", s.brgMag != null ? d3(s.brgMag) + " · " + mils(s.brgMag) + " mil mag" + (s.brgSrc === "compass" ? "<br>compass" : "") : "–"],
      ["Distance", s.dist ? fmtD(s.dist) + "<br>" + ({ est: "estimated", mil: "mil relation " + (s.mil ? s.mil.size + " m / " + s.mil.read + " mil" : ""), x2: "two bearings" }[s.distHow] || "") : "–"],
      ["Count", s.count == null ? "–" : s.count], ["Moving", esc(mv)]];
    if (s.notes) rows.push(["Notes", `<span class="txt">${esc(s.notes)}</span>`]);
    if (s.look) rows.push(["Unit / look", esc(s.look)]); if (s.equip) rows.push(["Equipment", esc(s.equip)]);
    rows.push(["Sent", isSent(s) ? s.sent.map(x => when(x.t) + " · " + (x.how === "comms" ? "SR_Comms" : "share menu") + " · " + (x.fmt === "salute" ? "SALUTE" : "card")).join("<br>") : "not yet"]);
    D.innerHTML = `<div class="dhead" style="--c:${c.c}"><b>#${s.n} ${esc(c.name)}${s.count > 1 ? " ×" + s.count : ""}</b><small>${when(s.t)}${s.quick ? " · quick mark: add the details" : ""}</small></div>
      <div class="btngrid"><button type="button" class="button" id="dSend">Send…</button><button type="button" class="button ghost" id="dEdit">${s.quick ? "Add details" : "Edit"}</button>
        <button type="button" class="button ghost" id="dGo"${where(s) ? "" : " disabled"}>Navigate to it</button><button type="button" class="button ghost" id="dMap"${where(s) ? "" : " disabled"}>Show on map</button>
        <button type="button" class="button ghost" id="dCopy"${where(s) ? "" : " disabled"}>Copy position</button><button type="button" class="button ghost" id="dDel">Delete</button></div>
      <dl class="dkv">${rows.map(([k, v]) => `<dt>${k}</dt><dd${k === "Notes" ? ' class="txt"' : ""}>${v}</dd>`).join("")}</dl>
      ${(s.photos || []).map(p => `<img class="dphoto" src="${photoUrl(p)}" data-dph="${esc(p)}" alt="Photo of sighting ${s.n}">`).join("")}
      ${s.sketch ? `<img class="sketchprev" src="${s.sketch}" alt="Panorama sketch">` : ""}`;
    $("dSend").onclick = () => sendDialog(s);
    $("dEdit").onclick = () => { draft = null; location.hash = "#sight/" + s.id; };
    $("dGo").onclick = () => { const p = where(s); if (!p || !window.__nav3) return; __nav3.routeTo(p, "#" + s.n + " " + c.name); toast("Route to #" + s.n + " made"); location.hash = "#route"; };
    $("dMap").onclick = () => { const p = where(s); location.hash = "#map"; __nav3.ensureMap().then(m => { if (m) setTimeout(() => m.jumpTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 15) }), 60); }); };
    $("dCopy").onclick = async () => { const p = where(s), t = mg(p) + " (" + p.lat.toFixed(5) + ", " + p.lon.toFixed(5) + ")"; try { await navigator.clipboard.writeText(t); toast("Copied: " + mg(p)); } catch (e){ toast(mg(p)); } };
    $("dDel").onclick = async () => {
      const ok = await dialog(`<h3>Delete sighting #${s.n}?</h3><p>It goes to Settings › Recently deleted and stays there for 30 days, photos included. Anything already sent stays with whoever got it.</p>`, [{ t: "Delete", v: 1 }, { t: "Keep", v: 0, ghost: true }]);
      if (!ok) return;
      list = list.filter(x => x !== s); const tr = store.get("rc-trash", []); tr.unshift(Object.assign(s, { deletedAt: new Date().toISOString() })); store.set("rc-trash", tr); save(); store.flush();
      toast("Deleted #" + s.n + " · restore in Settings"); location.hash = "#log";
    };
    D.querySelectorAll("[data-dph]").forEach(i => i.onclick = () => viewPhoto(i.dataset.dph, s));
  }
  /** Recently deleted: restore, or gone for good after 30 days (photos too). */
  function trash(){ let tr = store.get("rc-trash", []); const keep = [], cut = Date.now() - 30 * 864e5;
    tr.forEach(s => { if (Date.parse(s.deletedAt) < cut) (s.photos || []).forEach(p => { if (N && N.photoDelete) N.photoDelete(p); else delWebPhoto(p); }); else keep.push(s); });
    if (keep.length !== tr.length) store.set("rc-trash", keep); return keep; }
  window.__sightings = {
    list: () => list, byId, solve, dest, cross, readBrg, dtg, cat, CATS, trash,
    restore(id){ const tr = trash(), s = tr.find(x => x.id === id); if (!s) return false; delete s.deletedAt; list.unshift(s); list.sort((a, b) => b.t.localeCompare(a.t)); store.set("rc-trash", tr.filter(x => x !== s)); save(); return true; },
    renderLog, drawMarkers, nextStrip
  };

  // ================= SEND =================
  function cardText(s, fmt){
    const c = cat(s.cat), p = where(s), mv = s.move ? (s.move === "?" ? "moving, direction unknown" : "moving " + s.move) : "not moving";
    if (fmt === "salute") return [`SALUTE · SR Recon #${s.n}`,
      `S  Size: ${s.count != null ? s.count + " " : ""}${c.name}`,
      `A  Activity: ${mv}${s.notes ? "; " + s.notes : ""}`,
      `L  Location: ${p ? mg(p) : "unknown"}${s.obj ? "" : " (observer)"}`,
      `U  Unit/look: ${s.look || "–"}`,
      `T  Time: ${dtg(s.t)}`,
      `E  Equipment: ${s.equip || "–"}`].join("\n");
    return [`SIGHTING · SR Recon #${s.n}`,
      `What: ${c.name}${s.count != null ? ", " + s.count : ""}, ${mv}`,
      `Where: ${s.obj ? mg(s.obj) : "–"}`,
      `From: ${s.own ? mg(s.own) : "–"}${s.brgMag != null ? ", " + d3(s.brgMag) + " (" + mils(s.brgMag) + " mil) mag" : ""}${s.dist ? ", " + Math.round(s.dist) + " m" : ""}`,
      `When: ${dtg(s.t)} (${when(s.t)})`].concat(s.notes ? ["Notes: " + s.notes] : []).join("\n");
  }
  function cardJson(s, fmt){
    const p = (x) => x ? { lat: +x.lat.toFixed(6), lon: +x.lon.toFixed(6), mgrs: mg(x) } : null;
    return { v: 1, kind: "sighting", fmt, app: "sr-recon", id: s.id, n: s.n, t: s.t, dtg: dtg(s.t), cat: s.cat || "quick", catName: cat(s.cat).name, count: s.count, move: s.move || "",
      notes: s.notes || "", look: s.look || "", equip: s.equip || "", obj: p(s.obj), own: p(s.own), brgMag: s.brgMag, decl: s.decl || 0, dist: s.dist || null, distHow: s.distHow || "", text: cardText(s, fmt) };
  }
  async function sendDialog(s){
    let fmt = "card";
    const consent = () => (store.get("rc-consent", {}) || {}).comms === true;
    const d = document.createElement("div"); d.className = "dlg fkover";
    const paint = () => {
      d.innerHTML = `<div class="dlgbox"><h3>Send #${s.n}</h3><div class="seg" role="group" aria-label="Format"><button type="button" data-f="card" aria-pressed="${fmt === "card"}">Sighting card</button><button type="button" data-f="salute" aria-pressed="${fmt === "salute"}">SALUTE</button></div>
        <pre class="card">${esc(cardText(s, fmt))}</pre>
        <div class="actions"><button type="button" class="button" id="snComms">Send through SR_Comms</button><button type="button" class="button ghost" id="snShare">Share as text…</button><button type="button" class="button ghost" id="snNo">Cancel</button></div>
        <p class="note" id="snMsg">SR_Comms shows its own list of green (verified) chats and groups; you pick and send there.</p></div>`;
      d.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { fmt = b.dataset.f; paint(); });
      d.querySelector("#snNo").onclick = () => d.remove();
      d.querySelector("#snComms").onclick = async () => {
        const m = d.querySelector("#snMsg");
        if (!N || !N.linkSendSighting){ m.textContent = "Sending through SR_Comms works in the Android app."; return; }
        if (!consent()){ const ok = await dialog("<h3>Use SR_Comms for sending?</h3><p>Recon hands the sighting card to SR_Comms on this phone. Comms then shows only green (verified) chats and groups, and you send it there. Recon never talks to the network itself. You can turn this off in Settings › Linked apps.</p>", [{ t: "Allow", v: 1 }, { t: "Not now", v: 0, ghost: true }]); if (!ok) return;
          store.set("rc-consent", Object.assign(store.get("rc-consent", {}), { comms: true })); }
        if (N.linkSendSighting(JSON.stringify(cardJson(s, fmt)))){ mark(s, "comms", fmt); d.remove(); toast("Opened in SR_Comms"); }
        else m.innerHTML = "Your SR_Comms can't take sighting cards yet: it needs <b>SR_Comms 0.5.0</b> (Comms remark #40). Until then use <b>Share as text</b> and pick SR_Comms or another messenger.";
      };
      d.querySelector("#snShare").onclick = async () => {
        const ok = await dialog("<h3>Share as text?</h3><p>The text goes to the app you pick in the share menu. Recon does not encrypt it: pick SR_Comms or another end-to-end encrypted messenger, not email or SMS.</p>", [{ t: "Share", v: 1 }, { t: "Cancel", v: 0, ghost: true }]);
        if (!ok) return;
        if (N && N.shareText) N.shareText(cardText(s, fmt), "Sighting #" + s.n); else { try { await navigator.clipboard.writeText(cardText(s, fmt)); toast("Copied"); } catch (e){ } }
        mark(s, "share", fmt); d.remove();
      };
    };
    d.fkClose = () => d.remove();
    paint(); document.body.appendChild(d);
  }
  function mark(s, how, fmt){ (s.sent = s.sent || []).push({ t: new Date().toISOString(), how, fmt }); s.updated = new Date().toISOString(); save(); store.flush(); if (curView() === "detail") renderDetail(s.id); }

  // ================= EXPORTS =================
  const x = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));
  const withPos = () => list.filter(s => where(s));
  function gpx(){
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="SR Recon" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>SR Recon sightings</name><time>${new Date().toISOString()}</time></metadata>\n` +
      withPos().map(s => { const p = where(s); return `<wpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><time>${x(s.t)}</time><name>#${s.n} ${x(cat(s.cat).name)}</name><desc>${x(cardText(s, "card"))}</desc><type>${x(cat(s.cat).name)}</type><sym>Flag</sym></wpt>`; }).join("\n") + "\n</gpx>\n";
  }
  function kml(){
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>SR Recon sightings</name>\n` +
      withPos().map(s => { const p = where(s); return `<Placemark><name>#${s.n} ${x(cat(s.cat).name)}</name><TimeStamp><when>${x(s.t)}</when></TimeStamp><description>${x(cardText(s, "card"))}</description><Point><coordinates>${p.lon.toFixed(7)},${p.lat.toFixed(7)},0</coordinates></Point></Placemark>`; }).join("\n") + "\n</Document></kml>\n";
  }
  const loadXlsx = () => window.XLSX ? Promise.resolve() : new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "js/xlsx.mini.min.js"; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
  async function xlsx(){
    await loadXlsx();
    const rows = list.map(s => ({ "No": s.n, "Time": s.t, "DTG": dtg(s.t), "Category": cat(s.cat).name, "Count": s.count, "Moving": s.move, "Notes": s.notes, "Unit/look": s.look || "", "Equipment": s.equip || "",
      "Object MGRS": s.obj ? mg(s.obj) : "", "Object lat": s.obj ? +s.obj.lat.toFixed(6) : "", "Object lon": s.obj ? +s.obj.lon.toFixed(6) : "",
      "Own MGRS": s.own ? mg(s.own) : "", "Own lat": s.own ? +s.own.lat.toFixed(6) : "", "Own lon": s.own ? +s.own.lon.toFixed(6) : "",
      "Bearing mag (°)": s.brgMag, "Bearing (mil)": s.brgMag != null ? mils(s.brgMag) : "", "Declination (°)": s.decl || 0, "Distance (m)": s.dist ? Math.round(s.dist) : "", "Distance by": s.distHow || "",
      "Photos": (s.photos || []).length, "Sent": isSent(s) ? s.sent.map(q => q.t + " " + q.how).join("; ") : "" }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Sightings");
    const out = XLSX.write(wb, { type: "base64", bookType: "xlsx" });
    return out;
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  document.querySelectorAll("[data-exp]").forEach(b => b.onclick = async () => {
    const k = b.dataset.exp, msg = $("expMsg"); msg.textContent = "";
    if (!list.length) return (msg.textContent = "No sightings to export yet.");
    const nc = k === "nc";
    const ok = await dialog(`<h3>${nc ? "Save sightings for the Map Manager?" : "Export all sightings?"}</h3><p>${nc ? "Recon saves a GPX file with all " + withPos().length + " sightings into " + esc(expFolder()) + " on your Nextcloud, so the Stoic Ranger Map Manager can show them. That file is <b>not encrypted</b>: anyone with access to that Nextcloud folder can read positions and notes." : "The file is <b>not encrypted</b>. It holds the positions, times and notes of all " + list.length + " sightings (photos and sketches are not included). Keep it somewhere safe."}</p>`, [{ t: nc ? "Save to Nextcloud" : "Export", v: 1 }, { t: "Cancel", v: 0, ghost: true }]);
    if (!ok) return;
    try {
      if (nc) return exportNc(msg);
      const [name, mime, data] = k === "gpx" ? ["SR-Recon-sightings-" + stamp() + ".gpx", "application/gpx+xml", b64(gpx())]
        : k === "kml" ? ["SR-Recon-sightings-" + stamp() + ".kml", "application/vnd.google-earth.kml+xml", b64(kml())]
        : ["SR-Recon-sightings-" + stamp() + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", await xlsx()];
      if (N && N.saveFile){ const r = await call(cb => N.saveFile(name, mime, data, cb)); msg.textContent = r.ok ? "Saved " + r.msg : r.msg === "cancelled" ? "" : r.msg; }
      else { const a = document.createElement("a"); a.href = "data:" + mime + ";base64," + data; a.download = name; a.click(); msg.textContent = "Saved " + name; }
    } catch (e){ msg.textContent = "Export failed: " + e.message; }
  });
  const expFolder = () => { let f = (store.get("rc-export", {}).folder || "/StoicRanger_Maps/Sightings/").trim(); if (!f.startsWith("/")) f = "/" + f; if (!f.endsWith("/")) f += "/"; return f; };
  window.__expFolder = expFolder;
  async function exportNc(msg){
    if (!N || !N.ncRequest) return (msg.textContent = "Nextcloud works in the Android app.");
    let cfg = {}; try { cfg = JSON.parse(N.syncGet()); } catch (e){ }
    if (!cfg.url || !cfg.hasPassword) return (msg.textContent = "Set up the Nextcloud login first: ⋯ › Nextcloud.");
    const nc = (m, p, body) => call(cb => N.ncRequest(m, p, body ? b64(body) : "", "", "", cb));
    msg.textContent = "Saving …";
    const f = expFolder(), parts = f.split("/").filter(Boolean); let acc = "/";
    for (const p of parts){ acc += p + "/"; await nc("MKCOL", acc); }
    const file = f + "SR-Recon-sightings.gpx", r = await nc("PUT", file, gpx());
    msg.textContent = r.status >= 200 && r.status < 300 ? "Saved as " + file + ". The Map Manager shows it after its next sync." : "Not saved: Nextcloud answered " + (r.status || r.error || "nothing") + ".";
  }

  // ================= views =================
  function onView(){
    const v = curView(), arg = decodeURIComponent((location.hash.split("/")[1] || ""));
    if (v === "sight") openForm(arg || null); else compassStop();
    if (v === "detail") renderDetail(arg);
    if (v === "log") renderLog();
    if (v === "map"){ nextStrip(); drawMarkers(); }
    const t = $("hTitle"); if (v === "sight") t.textContent = title(); else if (v === "detail"){ const s = byId(arg); t.textContent = s ? "Sighting #" + s.n : "Sighting"; }
  }
  window.addEventListener("hashchange", onView);
  setInterval(() => { if (curView() === "map" && !document.hidden) nextStrip(); }, 5000);
  { const prev = window.FK.pause; window.FK.pause = () => { compassStop(); if (prev) prev(); }; }
  { const prev = window.FK.resume; window.FK.resume = () => { if (curView() === "sight") compassStart(); if (prev) prev(); }; }
  renderBadge(); trash();
  setTimeout(onView, 0);
})();
