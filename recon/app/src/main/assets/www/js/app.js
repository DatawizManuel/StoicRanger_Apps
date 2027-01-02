/* SR Recon 0.1.0 — app shell: the four tabs and their pages, header, light/dark, units, settings (Nextcloud login,
   linked apps, recently deleted, delete all), "Take over from Field Kit", the first-start welcome, and the window.FK
   calls MainActivity makes (back in js/fk.js; pause, resume, setSysDark). */
'use strict';
(function(){
  const $ = id => document.getElementById(id);
  const store = window.FKStore, N = window.FKNative || null, nav = window.__nav;
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const parse = t => { try { return JSON.parse(t); } catch (e){ return null; } };
  const toast = t => window.FK.toast(t);
  const dialog = window.__dialog;
  const cbs = {}; let cbn = 0;
  const prevCb = window.FKNativeCallback;
  window.FKNativeCallback = (id, res) => { if (cbs[id]){ const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = "ap-" + (++cbn); cbs[id] = res; fn(id); });

  // ---------- pages ----------
  const TABS = { map: "map", log: "log", route: "route", tools: "tools", pos: "tools", fix: "tools", conv: "tools", sun: "tools", maps: "tools", teams: "tools", take: "tools", sight: "map", detail: "log" };
  const TITLES = { map: "SR Recon", log: "Log", route: "Route", tools: "Tools", pos: "Position & grid", fix: "Position from 2 bearings", conv: "Convert", sun: "Sun & moon", maps: "Maps", teams: "Teams", take: "Take over from Field Kit", sight: "New sighting", detail: "Sighting" };
  const view = () => { const h = (location.hash || "#map").slice(1).split("/")[0]; return TABS[h] ? h : "map"; };
  function route(){
    const v = view();
    Object.keys(TABS).forEach(n => { const s = $("v-" + n); if (s) s.hidden = n !== v; });
    document.querySelectorAll("#tabbar a").forEach(a => a.setAttribute("aria-current", a.dataset.tab === TABS[v] ? "page" : "false"));
    if (v !== "sight" && v !== "detail") $("hTitle").textContent = TITLES[v];
    $("appbar").dataset.sec = TABS[v];
    $("screen").scrollTop = 0;
    if (v === "tools") toolLines();
    if (v === "take") renderTake();
    closeAbout();
  }
  window.addEventListener("hashchange", route);
  if (!location.hash || !TABS[(location.hash.slice(1).split("/")[0])]) location.replace("#map");

  // ---------- light / dark, units ----------
  const settings = Object.assign({ units: "metric", theme: "", mapLight: true }, store.get("settings", {}));
  const saveSettings = () => store.set("settings", settings);
  const root = document.documentElement;
  let sysDark = N && N.isNight ? !!N.isNight() : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches);
  // 0.1.5: "red" (#23) = dark look tinted red for night vision; "Keep the map light in dark mode" (#22, default on)
  function theme(){
    const red = settings.theme === "red";
    root.dataset.theme = red ? "dark" : settings.theme || (sysDark ? "dark" : "light");
    root.dataset.red = red ? "1" : "0"; root.dataset.maplight = settings.mapLight !== false ? "1" : "0";
    document.querySelectorAll("[data-th]").forEach(b => b.setAttribute("aria-pressed", b.dataset.th === (settings.theme || "")));
    const ml = $("mapLight"); if (ml) ml.checked = settings.mapLight !== false;
    const rb = $("mRed"); if (rb) rb.setAttribute("aria-pressed", red);
  }
  window.__toggleRed = () => { if (settings.theme === "red"){ settings.theme = settings.prevTheme || ""; } else { settings.prevTheme = settings.theme; settings.theme = "red"; } saveSettings(); theme(); toast(settings.theme === "red" ? "Red light on" : "Red light off"); };
  $("mapLight").onchange = () => { settings.mapLight = $("mapLight").checked; saveSettings(); theme(); };
  document.querySelectorAll("[data-th]").forEach(b => b.onclick = () => { if (b.dataset.th === "red" && settings.theme !== "red") settings.prevTheme = settings.theme; settings.theme = b.dataset.th; saveSettings(); theme(); });
  if (!N && window.matchMedia) matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => { sysDark = e.matches; theme(); });
  theme();
  const ub = document.querySelectorAll("[data-u]");
  function units(u, save){ settings.units = u === "imp" ? "imp" : "metric"; ub.forEach(b => b.setAttribute("aria-pressed", b.dataset.u === settings.units)); window.__setUnits(settings.units === "imp"); if (save) saveSettings(); }
  ub.forEach(b => b.onclick = () => units(b.dataset.u, true));
  units(settings.units, false);
  if (window.SR_EMBLEM) $("hHome").innerHTML = SR_EMBLEM;
  if (store.notice){ $("roBanner").textContent = store.notice; $("roBanner").hidden = false; }
  // 0.1.2: data that arrived without its Keystore key (phone move): PhoneMove.java set it aside; say what happened, once
  function movedNotice(){
    const m = N && N.movedInfo ? parse(N.movedInfo() || "") : null;
    if (!m || !m.what) return false;
    const w = m.what, li = [];
    if (w.includes("data")) li.push("Your sightings, photos and settings from before could not be opened: they are encrypted with a key that stays on the phone they were saved on. Recon starts empty. The old files are kept unchanged on this phone (not deleted, not overwritten). To move sightings to a new phone, use Log › Export on the old phone.");
    if (w.includes("lock")) li.push("The app lock was turned off, because its key stayed on the other phone. Turn it on again under ⋯ › App lock.");
    if (w.includes("ncpw")) li.push("The Nextcloud app password has to be entered again (⋯ › Nextcloud).");
    dialog("<h3>Recon was moved to this phone</h3>" + li.map(t => "<p>" + t + "</p>").join(""), [{ t: "OK", v: 1 }]).then(() => { if (N.movedSeen) N.movedSeen(); setTimeout(welcome, 200); });
    return true;
  }

  function toolLines(){
    const h = nav.here(), maps = (store.get("sr-maps", []) || []).length, took = store.get("rc-took", null);
    $("tPos").textContent = h ? window.__core.fmtMGRS(window.__core.toMGRS(h.lat, h.lon)) : "No position yet";
    $("tMaps").textContent = maps + " map" + (maps === 1 ? "" : "s") + " on this phone";
    $("tTake").textContent = took ? "Taken over " + new Date(took.at).toLocaleDateString() : "Not done yet";
  }

  // ---------- one map store (LINK-CONTRACT §4): Recon holds the maps, Field Kit and Comms read them ----------
  const catalogSync = () => { if (N && N.mapCatalogSet) N.mapCatalogSet(JSON.stringify(store.get("sr-maps", []) || [])); };
  const storeSet = store.set.bind(store);
  store.set = (k, v) => { const r = storeSet(k, v); if (k === "sr-maps") catalogSync(); return r; };
  catalogSync();
  const mapShare = () => { try { return N && N.mapShareState ? JSON.parse(N.mapShareState()) : (window.__testMapShare || {}); } catch (e){ return {}; } };
  const mapShareSet = (app, on) => { if (N && N.mapShareSet) N.mapShareSet(app, on); else { const m = window.__testMapShare = window.__testMapShare || {}; m[app] = { allowed: on, asked: 0 }; } };
  window.__mapsShared = () => { const m = mapShare(); return !!((m.fieldkit && m.fieldkit.allowed) || (m.comms && m.comms.allowed)); };
  const APPNAME = { fieldkit: "SR Field Kit", comms: "SR_Comms" };
  let asking = false;
  async function mapAsks(){      // another app asked for the maps while Recon had not allowed it yet
    if (asking || (FK.isLocked && FK.isLocked())) return;
    const m = mapShare(); asking = true;
    for (const a of ["fieldkit", "comms"]){
      if (!m[a] || m[a].allowed || !m[a].asked) continue;
      const ok = await dialog(`<h3>${APPNAME[a]} wants to use the maps</h3><p>Maps are kept once on this phone, in SR Recon. Allow ${APPNAME[a]} to read them (read-only)? It then downloads no maps of its own. Only maps: no sightings, routes or settings.</p>`, [{ t: "Allow", v: 1 }, { t: "Not now", v: 0, ghost: true }]);
      mapShareSet(a, !!ok);
    }
    asking = false;
  }

  // ---------- Settings and about ----------
  const A = $("about");
  const info = N && N.appInfo ? parse(N.appInfo()) || {} : {};
  if (info.version) $("aboutVer").textContent = info.version + (info.code ? " (" + info.code + ")" : "");
  if (!N) $("aboutData").textContent = "This browser's storage (test only)";
  $("aboutBtn").onclick = () => { A.hidden = false; A.scrollTop = 0; $("wipeMsg").textContent = ""; ncUi(); linkUi(); trashUi(); $("expFolder").value = window.__expFolder();
    const log = (N && N.backLog ? N.backLog() : "") + (FK.errors && FK.errors.length ? "\nScript errors:\n" + FK.errors.join("\n") : "");
    if (log){ $("backLog").textContent = log; $("backLogBox").hidden = false; } };
  function closeAbout(){ A.hidden = true; $("wipeAsk").hidden = true; }
  $("aboutClose").onclick = closeAbout;
  $("expFolder").onchange = () => { store.set("rc-export", Object.assign(store.get("rc-export", {}), { folder: $("expFolder").value.trim() || "/StoicRanger_Maps/Sightings/" })); $("expFolder").value = window.__expFolder(); };

  // Nextcloud login (maps, routes, sightings GPX)
  function ncCfg(){ return N && N.syncGet ? parse(N.syncGet()) || {} : store.get("rc-nc-test", {}); }
  window.FKSync = { cfg: () => { const c = ncCfg(); return { url: c.mode === "nextcloud" ? c.url : "", user: c.user, hasPassword: !!c.hasPassword, mode: c.mode }; } };   // for js/nav3.js
  function ncUi(){
    const c = ncCfg(), on = c.mode === "nextcloud" && c.url;
    $("ncUrl").value = c.url || ""; $("ncUser").value = c.user || ""; $("ncPw").value = ""; $("ncPw").placeholder = c.hasPassword ? "saved (leave empty to keep it)" : "";
    $("ncStatus").textContent = on ? "Set up: " + c.user + " on " + c.url + (c.hasPassword ? "" : " · app password missing") : "Not set up. Maps and routes from Nextcloud need it.";
    $("ncForget").hidden = !on;
  }
  $("ncSave").onclick = () => {
    const url = $("ncUrl").value.trim().replace(/\/+$/, ""), user = $("ncUser").value.trim(), pw = $("ncPw").value, c = ncCfg();
    if (!/^https:\/\/[^\s/]+\.[^\s/]+/.test(url)) return ($("ncStatus").textContent = "Enter the address of your Nextcloud, starting with https://");
    if (!user) return ($("ncStatus").textContent = "Enter your Nextcloud user name.");
    if (!pw && !c.hasPassword) return ($("ncStatus").textContent = "Enter an app password from your Nextcloud (Settings › Security › Devices & sessions).");
    const next = { mode: "nextcloud", url, user, folder: "/Stoic Ranger/", file: "recon.xlsx" };
    if (N && N.syncSet){ if (!N.syncSet(JSON.stringify(next), pw ? pw : null, "")) return ($("ncStatus").textContent = "Could not save the login."); }
    else store.set("rc-nc-test", Object.assign(next, { hasPassword: true }));
    ncUi(); toast("Nextcloud login saved");
  };
  $("ncForget").onclick = async () => {
    if (!await dialog("<h3>Forget the Nextcloud login?</h3><p>Nothing is deleted on your Nextcloud. Maps already on the phone keep working.</p>", [{ t: "Forget", v: 1 }, { t: "Keep", v: 0, ghost: true }])) return;
    if (N && N.syncSet) N.syncSet(JSON.stringify({ mode: "local", url: "", user: "" }), "", ""); else store.set("rc-nc-test", {});
    ncUi();
  };
  $("ncFromFk").onclick = async () => { const r = await adoptFk(); $("ncStatus").textContent = r; ncUi(); if (/^Taken/.test(r)) $("ncStatus").textContent = r; };

  // Linked apps: one-time consent per app (recon/LINK-CONTRACT.md)
  const consent = () => store.get("rc-consent", {}) || {};
  const setConsent = (k, v) => store.set("rc-consent", Object.assign(consent(), { [k]: v }));
  const fkApps = () => { try { return N && N.linkApps ? parse(N.linkApps()) || {} : { fieldkit: window.__testFk ? { installed: true, version: "test" } : { installed: false }, comms: window.__testComms ? { installed: true, version: "test" } : { installed: false } }; } catch (e){ return {}; } };
  function linkUi(){
    const a = fkApps(), c = consent();
    const row = (k, name, what) => { const x = a[k] || {}; return `<label class="check setrow"><input type="checkbox" data-consent="${k}"${c[k] ? " checked" : ""}${x.installed ? "" : " disabled"}> <span><b>${name}</b>${x.installed ? " " + esc(x.version || "") : " · not installed"}<br><small>${what}</small></span></label>`; };
    $("linkBox").innerHTML = row("fieldkit", "SR Field Kit", "Take over points, routes, maps and the Nextcloud login. Read-only.")
      + row("comms", "SR_Comms", "Team positions on the map, Share my position, sending sightings. Green (verified) contacts and groups only.")
      + `<p class="note">Both apps answer only apps signed with the same key (Stoic Ranger link permission). Off: Recon asks nothing from them.</p>`
      + `<h3 class="m0" style="margin-top:12px">Maps on this phone</h3><p class="note">Maps are stored once, here in Recon. The other Stoic Ranger apps read them instead of downloading their own.</p>`
      + ["fieldkit", "comms"].map(k => { const x = a[k] || {}, m = mapShare()[k] || {}; return `<label class="check setrow"><input type="checkbox" data-mapshare="${k}"${m.allowed ? " checked" : ""}${x.installed ? "" : " disabled"}> <span><b>Share maps with ${APPNAME[k]}</b><br><small>Read-only. Off: ${APPNAME[k]} keeps or downloads its own maps.</small></span></label>`; }).join("");
    document.querySelectorAll("[data-mapshare]").forEach(cb => cb.onchange = () => mapShareSet(cb.dataset.mapshare, cb.checked));
    document.querySelectorAll("[data-consent]").forEach(cb => cb.onchange = () => { setConsent(cb.dataset.consent, cb.checked); if (window.__teams) __teams.tick(); });
  }
  function trashUi(){
    const tr = window.__sightings.trash();
    $("trashBox").innerHTML = `<div class="subhead"><h3 class="m0">Recently deleted</h3><span class="note">Kept 30 days</span></div>` + (tr.length ? tr.map(s => `<div class="ncrow"><span>#${s.n} ${esc(window.__sightings.cat(s.cat).name)}<small>deleted ${new Date(s.deletedAt).toLocaleDateString()}</small></span><button type="button" class="button ghost" data-restore="${s.id}">Restore</button></div>`).join("") : `<p class="note">Nothing deleted.</p>`);
    document.querySelectorAll("[data-restore]").forEach(b => b.onclick = () => { if (window.__sightings.restore(b.dataset.restore)){ toast("Restored"); trashUi(); } });
  }
  $("wipeBtn").onclick = () => { $("wipeAsk").hidden = false; };
  $("wipeNo").onclick = () => { $("wipeAsk").hidden = true; };
  $("wipeYes").onclick = () => {
    $("wipeAsk").hidden = true;
    if (store.readOnly) return ($("wipeMsg").textContent = "Nothing deleted: the data is read-only until the app is updated.");
    const photos = window.__sightings.list().concat(store.get("rc-trash", [])).flatMap(s => s.photos || []);
    const ok = store.clear();
    if (ok !== false && N && N.photoDelete) photos.forEach(p => N.photoDelete(p));
    $("wipeMsg").textContent = ok === false ? "Could not delete. Your data is unchanged." : "Deleted. A backup copy is kept on the phone. The app restarts fresh now.";
    if (ok !== false) setTimeout(() => { location.replace("#map"); location.reload(); }, 1200);
  };
  if (store.readOnly) $("wipeBtn").disabled = true;

  // ================= TAKE OVER FROM FIELD KIT =================
  const fk = (method, arg) => { try { if (N && N.linkCall) return parse(N.linkCall("fieldkit", method, arg == null ? null : JSON.stringify(arg))) || { error: "failed" }; if (window.__testFk && __testFk[method]) return __testFk[method](arg); } catch (e){ return { error: "failed" }; } return { error: "no-app" }; };
  async function adoptFk(){
    const a = fkApps().fieldkit || {};
    if (!a.installed) return "SR Field Kit is not installed.";
    if (!consent().fieldkit){ if (!await dialog("<h3>Read from SR Field Kit?</h3><p>Recon reads Field Kit's Nextcloud login (and, from Field Kit 0.11.0, its points, routes and maps) on this phone. Read-only: nothing in Field Kit changes.</p>", [{ t: "Allow", v: 1 }, { t: "Not now", v: 0, ghost: true }])) return "Not allowed."; setConsent("fieldkit", true); }
    const st = fk("storage");
    if (st.error) return st.error === "not-permitted" ? "Recon may not read from SR Field Kit (different signing key, or Recon was installed before Field Kit: reinstall Recon)." : "SR Field Kit did not answer.";
    if (!st.url || !st.hasPassword) return "SR Field Kit has no Nextcloud login set up.";
    const ok = N && N.linkAdoptStorage ? N.linkAdoptStorage() : (store.set("rc-nc-test", { mode: "nextcloud", url: st.url, user: st.user, hasPassword: true }), true);
    return ok ? "Taken from SR Field Kit: " + st.user + " on " + st.url : "Could not take the login over.";
  }
  const TB = $("takeBox");
  let fkData = null, taking = false;
  function renderTake(){
    if (taking) return;
    const a = fkApps().fieldkit || {}, took = store.get("rc-took", null);
    if (!a.installed){ TB.innerHTML = `<div class="linkstate"><p>SR Field Kit is not installed on this phone, so there is nothing to take over.</p><p class="note">Maps: Tools › Maps (from your Nextcloud). Routes: Route › Routes on Nextcloud or Import GPX file.</p></div>`; return; }
    if (!consent().fieldkit){
      TB.innerHTML = `<p class="lede">Recon takes over Field Kit's Navigate: saved points, routes, offline maps, declination, last position and the Nextcloud login. It asks first and makes a backup. Field Kit keeps its copy until you have tested Recon.</p><div class="linkstate"><p><b>Allow Recon to read from SR Field Kit ${esc(a.version || "")}?</b> Read-only: nothing in Field Kit changes. Maps are then kept once on this phone, in Recon, and Field Kit reads them from here.</p><div class="actions start"><button type="button" class="button" id="tkAllow">Allow</button></div></div>`;
      $("tkAllow").onclick = () => { setConsent("fieldkit", true); mapShareSet("fieldkit", true); renderTake(); };
      return;
    }
    const st = fk("storage"); fkData = fk("navData");
    const login = !st.error && st.url && st.hasPassword ? st : null, cfg = ncCfg();
    let html = `<p class="lede">From SR Field Kit ${esc(a.version || "")}. Recon makes a backup of its own data first and only adds: nothing already in Recon is replaced, and nothing in Field Kit changes.</p>`;
    if (took) html += `<div class="linkstate ok"><p>Taken over on ${new Date(took.at).toLocaleString()}: ${took.points} points, ${took.routes} routes, ${took.maps} maps. Running it again only adds what is new.</p></div>`;
    html += `<div class="sgroup"><h3>Nextcloud login</h3>${login ? `<p>${esc(login.user)} on ${esc(login.url)}${cfg.url === login.url && cfg.user === login.user ? " · already in Recon" : ""}</p><label class="check"><input type="checkbox" id="tkLogin" checked${cfg.url === login.url && cfg.user === login.user ? " disabled" : ""}> Take the login over (the app password stays encrypted)</label>` : `<p class="note">${st.error === "not-permitted" ? "Recon may not read from Field Kit (different signing key, or Recon was installed before Field Kit: reinstall Recon)." : "Field Kit has no Nextcloud login set up."}</p>`}</div>`;
    if (fkData.error === "locked" || fkData.error === "no-consent"){
      html += `<div class="linkstate"><p>${fkData.error === "locked" ? "SR Field Kit is locked. Open it once, unlock it, then come back here." : "SR Field Kit has not allowed SR Recon yet. Open SR Field Kit and allow it there (Settings › Linked apps), then come back here."}</p></div>`;
      TB.innerHTML = html; return;
    }
    if (fkData.error){
      html += `<div class="linkstate"><p>Your SR Field Kit (${esc(a.version || "?")}) can't hand over points, routes and maps yet: that needs <b>SR Field Kit 0.11.0</b> (Field Kit remark #33).</p><p>Until then: take the Nextcloud login over here, then get the maps under Tools › Maps and the routes under Route › Routes on Nextcloud (both come from the same Map Manager folder). Saved points you can type in under Tools › Position &amp; grid.</p></div>`;
      html += `<div class="actions start"><button type="button" class="button" id="tkGo"${login ? "" : " disabled"}>Take the login over</button></div><p class="note" id="tkMsg" aria-live="polite"></p>`;
      TB.innerHTML = html;
      $("tkGo").onclick = async () => { $("tkMsg").textContent = await adoptFk(); };
      return;
    }
    const pts = fkData.points || [], rts = fkData.routes || [], maps = (fkData.maps || []).filter(m => m.base || m.terrain);
    const haveMap = phoneMapFiles();
    const newPts = pts.filter(p => !nav.points.some(q => (p.uid && q.uid === p.uid) || (q.name === p.name && Math.abs(q.lat - p.lat) < 1e-6 && Math.abs(q.lon - p.lon) < 1e-6)));
    const newRts = rts.filter(r => !window.__nav3.routes().some(x => x.id === r.id));
    const mapFiles = maps.flatMap(m => [m.base, m.terrain].filter(Boolean)), newFiles = mapFiles.filter(f => !haveMap.has(f.file));
    const clash = mapFiles.filter(f => haveMap.has(f.file) && f.bytes && haveMap.get(f.file) !== f.bytes);
    const MB = v => v >= 1e9 ? (v / 1e9).toFixed(2) + " GB" : Math.max(1, Math.round(v / 1e6)) + " MB", bytes = newFiles.reduce((s, f) => s + (f.bytes || 0), 0);
    html += `<div class="sgroup"><h3>Navigate data</h3><div class="takelist">
      <div><span>Saved points</span><b>${pts.length}${pts.length !== newPts.length ? " · " + newPts.length + " new" : ""}</b></div>
      <div><span>Routes</span><b>${rts.length}${rts.length !== newRts.length ? " · " + newRts.length + " new" : ""}</b></div>
      <div><span>Offline maps</span><b>${maps.length}${newFiles.length ? " · " + MB(bytes) + " to copy" : maps.length ? " · already here" : ""}</b></div>
      <div><span>Declination</span><b>${fkData.decl != null && fkData.decl !== "" ? fkData.decl + "°" : "–"}</b></div></div>
      ${newFiles.length ? `<label class="check"><input type="checkbox" id="tkMaps" checked> Move the map files to Recon (${MB(bytes)}). Recon copies and checks them; then Field Kit checks the copy itself and only then removes its own, so each map is on the phone once.</label>` : ""}
      ${clash.length ? `<p class="note">${clash.map(f => esc(f.file)).join(", ")}: Recon already has a different file of that name and keeps its own. Field Kit keeps its copy.</p>` : ""}</div>
      <div class="actions start"><button type="button" class="button" id="tkGo">Take over</button></div><p class="note" id="tkMsg" aria-live="polite"></p>`;
    TB.innerHTML = html;
    $("tkGo").onclick = () => takeOver(login && $("tkLogin") && $("tkLogin").checked && !$("tkLogin").disabled, !!($("tkMaps") && $("tkMaps").checked), newPts, newRts, maps, newFiles, mapFiles);
  }
  function phoneMapFiles(){ try { return new Map((N && N.mapList ? JSON.parse(N.mapList()) : window.__testMapFiles || []).map(f => [f.name, f.bytes])); } catch (e){ return new Map(); } }
  async function takeOver(login, copyMaps, newPts, newRts, maps, newFiles, mapFiles){
    if (taking) return; taking = true;
    const msg = t => { const m = $("tkMsg"); if (m) m.textContent = t; };
    $("tkGo").disabled = true;
    store.flush();
    if (N && N.backupDb) N.backupDb("before-takeover-" + new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "") + ".json");
    newPts.forEach(p => nav.points.push({ uid: p.uid || "p-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: String(p.name || "Point").slice(0, 40), lat: +p.lat, lon: +p.lon }));
    store.set("sr-points", nav.points); nav.renderPts();
    const nr = window.__nav3.addRoutes(newRts.map(r => JSON.parse(JSON.stringify(r))), fkData.routeCur);
    if ((store.get("sr-decl", null) == null || store.get("sr-decl", "") === "") && fkData.decl != null && fkData.decl !== ""){ store.set("sr-decl", fkData.decl); $("decl").value = fkData.decl; $("decl").dispatchEvent(new Event("input", { bubbles: true })); }
    if (!store.get("sr-pos", null) && fkData.pos) nav.setHere(fkData.pos, fkData.pos.src || "Field Kit");
    if (!store.get("sr-maps-cfg", null) && fkData.mapsCfg) store.set("sr-maps-cfg", fkData.mapsCfg);
    if (!store.get("sr-map-view", null) && fkData.mapView) store.set("sr-map-view", fkData.mapView);
    // 0.1.4 (#16): one map file at a time: copy it, record it, let Field Kit check it and remove its own copy, then the
    // next one. So only the largest file needs spare room (its size + 200 MB), not all maps together.
    let copied = 0, failed = "", fkChecks = true; const delSet = new Set(), keptSet = new Set();
    const addEntry = f => {
      const m = maps.find(x => (x.base && x.base.file === f.file) || (x.terrain && x.terrain.file === f.file)); if (!m) return;
      const list = store.get("sr-maps", []); let x = list.find(y => y.id === m.id); if (!x){ x = { id: m.id }; list.push(x); }
      ["name", "date", "bbox", "attribution"].forEach(k => { if (m[k] != null && x[k] == null) x[k] = m[k]; });
      ["base", "terrain"].forEach(k => { if (m[k] && m[k].file === f.file && !x[k]) x[k] = m[k]; });
      store.set("sr-maps", list); store.flush();
    };
    const handOver = f => {                       // LINK-CONTRACT §3 navTaken, for this one file
      if (!fkChecks) return;
      const nt = fk("navTaken", { fp: fkData.fp || "", at: new Date().toISOString(), points: nav.points.length, routes: window.__nav3.routes().length, maps: [f.file] });
      if (nt.error || !nt.ok){ fkChecks = false; return; }
      (nt.deleted || []).forEach(n => { delSet.add(n); keptSet.delete(n); }); (nt.kept || []).forEach(n => { if (!delSet.has(n)) keptSet.add(n); });   // Field Kit 0.12.1 answers cumulatively
    };
    const mine0 = phoneMapFiles(), same = mapFiles.filter(f => mine0.get(f.file) === f.bytes || (!f.bytes && mine0.has(f.file)));
    if (mapFiles.length) mapShareSet("fieldkit", true);
    same.forEach(f => { addEntry(f); handOver(f); });       // already in Recon (an earlier run): only the hand-over
    if (copyMaps){
      const todo = newFiles.slice().sort((x, y) => (x.bytes || 0) - (y.bytes || 0));
      for (const f of todo){
        const free = N && N.mapFree ? +N.mapFree() : Infinity;
        if ((f.bytes || 0) + 200e6 > free){ failed = `not enough free space for ${f.file} (${Math.round((f.bytes || 0) / 1e6)} MB + 200 MB spare needed, ${Math.round(free / 1e6)} MB free). Field Kit keeps it; free some space and run this again.`; break; }
        msg("Moving map " + (copied + 1) + " of " + todo.length + ": " + f.file + " …");
        const r = N && N.linkCopyMap ? await call(cb => N.linkCopyMap(f.file, cb)) : window.__testFk && __testFk.copyMap ? __testFk.copyMap(f.file) : { ok: false, msg: "Map files can be copied in the Android app." };
        if (!r.ok){ failed = r.msg; break; }
        copied++; addEntry(f); handOver(f);
      }
    }
    const handled = same.length + copied;
    if (!handled && fkChecks){                    // no map handed over: still confirm points and routes to Field Kit
      const nt = fk("navTaken", { fp: fkData.fp || "", at: new Date().toISOString(), points: nav.points.length, routes: window.__nav3.routes().length, maps: [] });
      if (nt.error) fkChecks = false;
    }
    let lg = ""; if (login) lg = await adoptFk();
    const fkMaps = !handled ? "" : fkChecks ? ` Field Kit checked them: ${delSet.size} removed there (now only in Recon)${keptSet.size ? ", " + keptSet.size + " kept there (" + [...keptSet].join(", ") + ")" : ""}.` : " Field Kit keeps its own map copies for now (it can't check them yet).";
    const prev = store.get("rc-took", null) || { points: 0, routes: 0, maps: 0 };
    store.set("rc-took", { at: new Date().toISOString(), fk: (fkApps().fieldkit || {}).version, points: prev.points + newPts.length, routes: prev.routes + nr, maps: prev.maps + copied });
    store.flush(); taking = false;
    hintCache = null;
    if (window.__nav3){ __nav3.loadRegions(); __nav3.renderMaps(); }
    renderTake();
    msg(`Done: ${newPts.length} points, ${nr} routes, ${copied} map file${copied === 1 ? "" : "s"}.` + (failed ? " Maps stopped: " + failed : "") + fkMaps + (lg ? " " + lg : ""));
  }

  // 0.1.4 (#16): wherever Recon has no map (Map tab, Tools › Maps), point to the maps still in SR Field Kit
  let hintCache = null;
  window.__fkMapsHint = () => {
    const a = fkApps().fieldkit || {};
    if (!a.installed || taking) return "";
    if (hintCache && Date.now() - hintCache.t < 60000) return hintCache.h;
    let h = "";
    if (!consent().fieldkit) h = `SR Field Kit is on this phone: its maps can be moved here. <a href="#take">Take over from SR Field Kit</a>`;
    else {
      const d = fk("navData");
      if (d.error === "locked") h = `SR Field Kit is locked, so Recon can't see its maps. Open SR Field Kit, unlock it, then <a href="#take">take over</a>.`;
      else if (d.error === "no-consent") h = `SR Field Kit has not allowed SR Recon yet. Allow it in SR Field Kit, then <a href="#take">take over</a>.`;
      else if (!d.error){
        const mine = phoneMapFiles(), left = (d.maps || []).filter(m => [m.base, m.terrain].some(f => f && !mine.has(f.file)));
        if (left.length) h = `<b>${left.length} map${left.length === 1 ? " is" : "s are"} still in SR Field Kit</b> (${left.map(m => esc(m.name || m.id)).join(", ")}). <a href="#take">Move ${left.length === 1 ? "it" : "them"} to Recon</a>`;
      }
    }
    hintCache = { t: Date.now(), h }; return h;
  };
  const hintReset = () => { hintCache = null; };
  window.addEventListener("hashchange", hintReset);

  // ---------- first start ----------
  function welcome(){
    if (store.get("rc-welcome", false) || store.readOnly) return;
    const d = document.createElement("div"); d.className = "dlg fkover welcome";
    d.innerHTML = `<div class="dlgbox"><div class="wl"><span>${window.SR_EMBLEM || ""}</span><div><h3 style="margin:0">SR Recon</h3><small class="note">Map, routes and your sightings, offline</small></div></div>
      <p>Two things to set up first. Both can be done later from ⋯ and Tools.</p>
      <div class="actions" style="flex-direction:column"><button type="button" class="button" id="wLock">Turn on the app lock</button><button type="button" class="button ghost" id="wTake">Take over from SR Field Kit</button><button type="button" class="button ghost" id="wLater">Later</button></div>
      <p class="note">Your sightings are encrypted on this phone either way. The app lock also keeps others out of the app.</p></div>`;
    const close = () => { store.set("rc-welcome", true); d.remove(); };
    d.fkClose = close;
    document.body.appendChild(d);
    d.querySelector("#wLater").onclick = close;
    d.querySelector("#wTake").onclick = () => { close(); location.hash = "#take"; };
    d.querySelector("#wLock").onclick = () => { close(); $("aboutBtn").click(); setTimeout(() => { const lb = $("lockBox"); if (lb) lb.scrollIntoView(); }, 60); };
  }

  // ---------- window.FK: called by MainActivity ----------
  const FK = window.FK;
  const prevPause = FK.pause;
  FK.pause = () => { store.flush(); if (prevPause) prevPause(); };
  const prevRes = FK.resume;
  if (FK.unlocked){ const prevUn = FK.unlocked; FK.unlocked = () => { prevUn(); setTimeout(mapAsks, 300); }; }
  FK.resume = () => { if (prevRes) prevRes(); if (view() === "take") renderTake(); mapAsks(); };
  FK.setSysDark = d => { sysDark = !!d; theme(); };
  route();
  if (window.__nav3){ try { __nav3.loadRegions(); __nav3.renderMaps(); } catch (e){ } }   // now with the Field Kit hint
  setTimeout(() => { if (!movedNotice()) welcome(); }, 400);
  setTimeout(() => { if (store.get("rc-welcome", false)) mapAsks(); }, 900);
})();
