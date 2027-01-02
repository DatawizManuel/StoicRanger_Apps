/* SR Recon 0.1.0 — team live view (Recon remark #7, Comms remark #36): positions that SR_Comms receives from your
   groups, on Recon's offline map. Each team is a Comms group with its Comms name; at least 1 and at most 8 teams;
   teams may share a colour, but every team has its own symbol (9 shapes), so they stay apart in sunlight and for
   colour-blind eyes. "You" is a neutral dot, so no colour is reserved. Positions older than 10 minutes are faded.
   Share my position: Comms sends it (green groups only), for 15 min / 1 h / 8 h, every 30 s / 2 min / 10 min.
   Recon only asks SR_Comms on this phone (recon/LINK-CONTRACT.md), after the user allowed it once; it keeps no
   track history. Needs SR_Comms 0.5.0 (Comms remark #40): until then this page says so.
   db keys: rc-teams [{id, name, shape, color, on}], rc-share-ui {group, dur, int}. */
'use strict';
(function(){
  const $ = id => document.getElementById(id);
  const store = window.FKStore, N = window.FKNative || null, nav = window.__nav, C = window.__core;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const toast = t => window.FK && FK.toast ? FK.toast(t) : null;
  const SHAPES = [["tri", "Triangle"], ["circle", "Circle"], ["square", "Square"], ["diamond", "Diamond"], ["hex", "Hexagon"], ["down", "Triangle down"], ["pent", "Pentagon"], ["star", "Star"], ["cross", "Cross"]];
  const COLORS = [["#1f5fbf", "Blue"], ["#c0392b", "Red"], ["#d97a00", "Orange"], ["#2e8b57", "Green"], ["#7b3fa0", "Purple"], ["#b8960a", "Yellow"], ["#4a5560", "Grey"]];
  const MAX = 8, OLD = 10 * 60 * 1000;
  const shapeEl = (sh, col, cls) => `<i class="shape sh-${sh} ${cls || ""}" style="--c:${col}"></i>`;
  let teams = store.get("rc-teams", []); if (!Array.isArray(teams)) teams = [];
  const saveTeams = () => { store.set("rc-teams", teams); legend(); drawTeams(); };
  let groups = [], positions = [], state = { ok: false, why: "", version: "" }, share = null;

  // ---------- the link to SR_Comms ----------
  const consent = () => (store.get("rc-consent", {}) || {}).comms === true;
  function link(method, arg){
    try {
      if (N && N.linkCall) return JSON.parse(N.linkCall("comms", method, arg == null ? null : JSON.stringify(arg)) || "{}");
      if (window.__testComms && __testComms[method]) return __testComms[method](arg);
    } catch (e){ return { error: "failed" }; }
    return { error: "no-app" };
  }
  function apps(){ try { return N && N.linkApps ? JSON.parse(N.linkApps()) : window.__testComms ? { comms: { installed: true, version: "test" } } : {}; } catch (e){ return {}; } }
  function refresh(){
    const a = apps().comms || {};
    if (!a.installed){ state = { ok: false, why: "SR_Comms is not installed on this phone." }; return; }
    if (!consent()){ state = { ok: false, why: "consent", version: a.version }; return; }
    const st = link("status");
    if (st.error){ state = { ok: false, version: a.version, why: st.error === "not-permitted" ? "Recon may not link to SR_Comms: either the apps are signed with different keys, or SR Field Kit was not installed before Recon (install Field Kit, then reinstall Recon)." : `Your SR_Comms (${esc(a.version || "?")}) can't share team positions with Recon yet: it needs <b>SR_Comms 0.5.0</b> (Comms remark #40).` }; return; }
    // contract v3 §5 (Comms 0.6.0, Recon #15): with "linkWhileLocked" Comms answers groups, positions and share state
    // while it is locked (chats and keys stay locked); "live" false = only what Comms had before, "asOf" = its age.
    if (st.unlocked === false && !st.linkWhileLocked){ state = { ok: false, version: st.version, why: "SR_Comms is locked (it locks 30 s after you leave it). Open SR_Comms and unlock it; then the team positions show here." }; return; }
    const g = link("groups");
    if (g.error){ state = { ok: false, version: st.version, why: g.error === "locked" ? "SR_Comms is locked (it locks 30 s after you leave it). Open SR_Comms and unlock it; then the team positions show here." : g.error === "no-consent" ? "SR_Comms has not allowed SR Recon yet. Open SR_Comms and allow it there (Settings › Linked apps)." : "SR_Comms did not answer (" + esc(g.error) + ")." }; return; }
    groups = (g.groups || []).filter(x => x && x.id && x.green !== false);
    state = { ok: true, version: st.version, locked: st.unlocked === false, live: st.live !== false };
    teams.forEach(t => { const gg = groups.find(x => x.id === t.id); if (gg) t.name = gg.name; });   // names follow Comms
    if (!teams.length && groups.length){ teams.push({ id: groups[0].id, name: groups[0].name, shape: "tri", color: COLORS[0][0], on: true }); store.set("rc-teams", teams); }
    const ids = teams.filter(t => t.on !== false).map(t => t.id);
    const p = ids.length ? link("positions", { groups: ids }) : { positions: [] };
    positions = p.error ? [] : (p.positions || []).filter(x => x && isFinite(x.lat) && isFinite(x.lon));
    state.asOf = p.error ? null : p.asOf || null;
    const sh = link("shareState"); share = sh.error ? null : sh;
  }

  // ---------- on the map ----------
  let marks = [];
  const age = t => { const s = Math.max(0, (Date.now() - Date.parse(t)) / 1000); return s < 90 ? Math.round(s) + " s" : s < 5400 ? Math.round(s / 60) + " min" : Math.round(s / 3600) + " h"; };
  function drawTeams(){
    const map = window.__nav3 && __nav3.map(); if (!map || !window.maplibregl) return;
    marks.forEach(m => m.remove()); marks = [];
    if (!window.__layers || __layers.teams === false || !state.ok) return;
    positions.forEach(p => {
      const t = teams.find(x => x.id === p.group && x.on !== false); if (!t) return;
      const el = document.createElement("div"); el.className = "rmk" + (Date.now() - Date.parse(p.t) > OLD ? " old" : "");
      el.innerHTML = shapeEl(t.shape, t.color) + `<span class="rlab">${esc(p.name)} · ${age(p.t)}${p.via === "mesh" ? " · mesh" : ""}</span>`;
      el.addEventListener("click", e => { e.stopPropagation(); const h = nav.here(); toast(esc(p.name) + " (" + t.name + ")" + (h ? " · " + C.fmtMGRS(C.toMGRS(p.lat, p.lon, 4)) + " · " + bd(h, p) : "")); });
      marks.push(new maplibregl.Marker({ element: el, anchor: "top" }).setLngLat([p.lon, p.lat]).setOffset([0, -11]).addTo(map));
    });
  }
  const bd = (h, p) => { const b = C.bearing(h, p), m = C.norm360(b.brg - nav.decl()); return String(Math.round(m) % 360).padStart(3, "0") + "° · " + (window.FKUnits ? FKUnits.dist(b.dist) : Math.round(b.dist) + " m"); };
  function legend(){
    const el = $("teamLegend");
    el.innerHTML = window.__layers && __layers.teams !== false && state.ok ? teams.filter(t => t.on !== false).map(t => `<span>${shapeEl(t.shape, t.color, "sm")}${esc(t.name)}</span>`).join("") + `<span><i class="shape sh-circle sm" style="--c:var(--you)"></i>You</span>` : "";
  }
  window.addEventListener("rc-map", () => setTimeout(drawTeams, 60));
  window.addEventListener("rc-layers", () => { legend(); drawTeams(); });

  // ---------- Manage page ----------
  const B = $("teamsBox");
  const ui = Object.assign({ group: "", dur: 60, int: 30 }, store.get("rc-share-ui", {}));
  function render(){
    if (!state.ok){
      B.innerHTML = state.why === "consent"
        ? `<div class="linkstate"><p><b>Show your teams from SR_Comms?</b></p><p>Recon then asks SR_Comms on this phone for your groups and the positions your team members share there. Only green (verified) groups. Recon keeps no history of them. You can turn it off in Settings › Linked apps.</p><div class="actions start"><button type="button" class="button" id="tmAllow">Allow</button></div></div>`
        : `<div class="linkstate"><p>${state.why}</p><p class="note">Sightings, routes and the map work without it.</p><div class="actions start"><button type="button" class="button ghost" id="tmRetry">Check again</button></div></div>`;
      if ($("tmAllow")) $("tmAllow").onclick = () => { store.set("rc-consent", Object.assign(store.get("rc-consent", {}), { comms: true })); tick(); };
      if ($("tmRetry")) $("tmRetry").onclick = tick;
      $("tTeams").textContent = "";
      return;
    }
    const used = id => teams.filter(t => t.id !== id).map(t => t.shape);
    const free = groups.filter(g => !teams.some(t => t.id === g.id)), me = nav.here();
    const asOf = state.asOf ? new Date(state.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const fresh = !state.live ? `<p class="note">SR_Comms is not running, so no new positions come in${asOf ? `: team data from ${asOf}` : ""}. Open SR_Comms once to get new ones.</p>` : asOf ? `<p class="note">Team data from ${asOf}.</p>` : "";
    B.innerHTML = `<div class="linkstate ok"><p>Linked with SR_Comms ${esc(state.version || "")}. ${teams.length} of ${MAX} teams on the map.</p>${fresh}</div>` +
      teams.map(t => { const mem = positions.filter(p => p.group === t.id);
        return `<div class="teamrow" style="--c:${t.color}"><div class="trh">${shapeEl(t.shape, t.color, "lg2")}<b>${esc(t.name)}</b><label class="check"><input type="checkbox" data-on="${esc(t.id)}"${t.on !== false ? " checked" : ""}> On map</label></div>
          <div class="shapes" role="group" aria-label="Symbol">${SHAPES.map(([k, n]) => `<button type="button" data-shape="${k}" data-t="${esc(t.id)}" aria-label="${n}" aria-pressed="${t.shape === k}"${used(t.id).includes(k) ? " disabled" : ""}>${shapeEl(k, t.color, "sm")}</button>`).join("")}</div>
          <div class="colors" role="group" aria-label="Colour">${COLORS.map(([c, n]) => `<button type="button" data-color="${c}" data-t="${esc(t.id)}" aria-label="${n}" aria-pressed="${t.color === c}"><i style="background:${c}"></i></button>`).join("")}</div>
          ${mem.length ? mem.map(p => `<div class="member${Date.now() - Date.parse(p.t) > OLD ? " old" : ""}"><span><b>${esc(p.name)}</b> · <span class="mono">${me ? bd(me, p) : C.fmtMGRS(C.toMGRS(p.lat, p.lon, 4))}</span></span><span>${age(p.t)}${p.via === "mesh" ? " · mesh" : ""}</span></div>`).join("") : `<p class="note">Nobody in ${esc(t.name)} is sharing a position right now.</p>`}
          <div class="actions start"><button type="button" class="button ghost" data-rm="${esc(t.id)}"${teams.length <= 1 ? " disabled" : ""}>Remove</button></div></div>`; }).join("") +
      `<div class="savebar"><div class="field grow"><label for="tmAdd">Add a team (a Comms group)</label><select id="tmAdd"${teams.length >= MAX || !free.length ? " disabled" : ""}><option value="">${teams.length >= MAX ? "8 teams: the most there can be" : free.length ? "Pick a group" : "No other green groups in Comms"}</option>${free.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></div><button type="button" class="button" id="tmAddB"${teams.length >= MAX || !free.length ? " disabled" : ""}>+ Add team</button></div>
      <p class="note">At least one team, at most 8. Teams may share a colour; each has its own symbol (symbols in use are greyed out). Positions older than 10 minutes are faded.</p>
      <div class="subhead"><h3 class="m0">Share my position</h3></div>
      <div class="field"><label for="shGroup">With</label><select id="shGroup">${groups.map(g => `<option value="${esc(g.id)}"${(share && share.on ? share.group : ui.group) === g.id ? " selected" : ""}>${esc(g.name)}</option>`).join("")}</select></div>
      <div class="seg" role="group" aria-label="For">${[[15, "15 min"], [60, "1 h"], [480, "8 h"]].map(([v, t]) => `<button type="button" data-dur="${v}" aria-pressed="${ui.dur === v}">${t}</button>`).join("")}</div>
      <div class="seg" role="group" aria-label="Every">${[[30, "every 30 s"], [120, "2 min"], [600, "10 min"]].map(([v, t]) => `<button type="button" data-int="${v}" aria-pressed="${ui.int === v}">${t}</button>`).join("")}</div>
      <p class="note">${share && share.on ? "Sharing with " + esc((groups.find(g => g.id === share.group) || {}).name || "a group") + (share.permanent || !share.until ? " permanently (switched on in SR_Comms)" : " until " + new Date(share.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })) + "." : "Not sharing. SR_Comms sends it encrypted, only to green groups; it needs mobile data or the mesh radio."}</p>
      <div class="actions start"><button type="button" class="button" id="shGo">${share && share.on ? "Change" : "Start sharing"}</button>${share && share.on ? `<button type="button" class="button ghost" id="shStop">Stop sharing</button>` : ""}</div>`;
    $("tTeams").textContent = teams.length + " team" + (teams.length === 1 ? "" : "s") + " · " + positions.length + " position" + (positions.length === 1 ? "" : "s");
    B.querySelectorAll("[data-on]").forEach(c => c.onchange = () => { const t = teams.find(x => x.id === c.dataset.on); t.on = c.checked; saveTeams(); tick(); });
    B.querySelectorAll("[data-shape]").forEach(b => b.onclick = () => { const t = teams.find(x => x.id === b.dataset.t); if (teams.some(x => x !== t && x.shape === b.dataset.shape)) return; t.shape = b.dataset.shape; saveTeams(); render(); });
    B.querySelectorAll("[data-color]").forEach(b => b.onclick = () => { const t = teams.find(x => x.id === b.dataset.t); t.color = b.dataset.color; saveTeams(); render(); });
    B.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { if (teams.length <= 1) return; teams = teams.filter(x => x.id !== b.dataset.rm); saveTeams(); render(); });
    $("tmAddB").onclick = () => { const id = $("tmAdd").value, g = groups.find(x => x.id === id); if (!g || teams.length >= MAX) return;
      const sh = SHAPES.map(s => s[0]).find(s => !teams.some(t => t.shape === s)); teams.push({ id: g.id, name: g.name, shape: sh, color: COLORS[0][0], on: true }); saveTeams(); tick(); };
    B.querySelectorAll("[data-dur]").forEach(b => b.onclick = () => { ui.dur = +b.dataset.dur; store.set("rc-share-ui", ui); render(); });
    B.querySelectorAll("[data-int]").forEach(b => b.onclick = () => { ui.int = +b.dataset.int; store.set("rc-share-ui", ui); render(); });
    $("shGroup").onchange = () => { ui.group = $("shGroup").value; store.set("rc-share-ui", ui); };
    $("shGo").onclick = () => { const g = $("shGroup").value; if (!g) return; ui.group = g; store.set("rc-share-ui", ui); const r = link("share", { group: g, minutes: ui.dur, interval: ui.int }); if (r.needs === "unlock") toast("To start sharing, open SR_Comms once and unlock it."); else if (r.error || r.ok === false) toast("SR_Comms did not start sharing" + (r.error ? " (" + r.error + ")" : "")); else toast("SR_Comms shares your position"); tick(); };
    if ($("shStop")) $("shStop").onclick = () => { link("share", { group: share.group, minutes: 0 }); toast("Stopped sharing"); tick(); };
  }

  // ---------- refresh: on the Map and Teams pages, every 20 s ----------
  const curView = () => (location.hash || "#map").slice(1).split("/")[0] || "map";
  function tick(){ refresh(); legend(); drawTeams(); if (curView() === "teams") render(); else $("tTeams").textContent = state.ok ? teams.length + " team" + (teams.length === 1 ? "" : "s") : ""; }
  window.addEventListener("hashchange", () => { const v = curView(); if (v === "teams" || v === "map") tick(); });
  setInterval(() => { const v = curView(); if (!document.hidden && (v === "teams" || (v === "map" && __layers.teams !== false)) && consent()) tick(); }, 20000);
  window.__teams = { tick, render, state: () => state, teams: () => teams, SHAPES, COLORS };
  setTimeout(tick, 0);
})();
