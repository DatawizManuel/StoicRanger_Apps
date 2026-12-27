/* SR Field Kit 0.11.0 — Navigate moves to SR Recon (remarks #33, #31; 13_recon LINK-CONTRACT).
   1. SR Recon asks Field Kit for Navigate's data (points, routes, maps list, declination, last position). Field Kit
      answers only after "Allow" here (card on home, ⋯ › Linked apps). Read-only.
   2. SR Recon copies what it needs, then reports back (navTaken). Map files Field Kit has twice are compared (size and
      SHA-256) and only then is Field Kit's own copy deleted; from then on Field Kit reads that map from SR Recon
      (one storage place for all apps, Manuel 2026-12-27).
   3. Navigate leaves Field Kit only when the user confirms it here, and only if SR Recon took over exactly what is in
      Field Kit now. Nothing is deleted: points and routes stay in db.json, and "Show Navigate again" brings it back.
   db.json key: sr-nav-moved = {at, points, routes} (this phone only, not synced). */
'use strict';
(function () {
  const N = window.FKNative && window.FKNative.navLinkState ? window.FKNative : null;
  const store = window.FKStore, $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = t => window.FK && FK.toast && FK.toast(t);
  const state = () => { if (!N) return window.__testRecon ? window.__testRecon() : { installed: false }; try { store.flush(); return JSON.parse(N.navLinkState()) || {}; } catch (e) { return {}; } };
  const when = t => t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const moved = () => store.get('sr-nav-moved', null);
  const open = what => { if (N && N.openRecon && N.openRecon(what || '')) return; toast('SR Recon could not be opened.'); };
  const consent = v => { if (N) N.navLinkConsent(v); else if (window.__testConsent) __testConsent(v); render(); };

  // ---------- home: the one-time question, and the Navigate row ----------
  function renderHome(s) {
    const ask = $('reconAsk');
    if (ask) {
      const show = s.installed && !s.consent && s.askedAt > 0;
      ask.hidden = !show;
      if (show) {
        ask.innerHTML = '<p><b>SR Recon wants to read your Navigate data</b>: saved points, routes, the list of offline maps, declination and last position. Read-only: nothing in Field Kit changes.</p><div class="actions start"><button type="button" class="button" id="rcAllow">Allow</button><button type="button" class="button ghost" id="rcDeny">Don\'t allow</button></div>';
        $('rcAllow').onclick = () => { consent('allow'); toast('Allowed. Go back to SR Recon and take over again.'); };
        $('rcDeny').onclick = () => consent('deny');
      }
    }
    const row = document.querySelector('a.choice[href="#nav"]'); if (!row) return;
    const m = moved(), h = row.querySelector('h3'), p = row.querySelector('p:not(.mono)');
    row.classList.toggle('navgone', !!m);
    if (h) h.textContent = m ? 'Navigate moved to SR Recon' : 'Navigate';
    if (p) p.textContent = m ? 'Map, routes, position and bearings are now in SR Recon. Tap to open it.' : 'Your position as MGRS, offline map, routes, bearings, coordinate converter, sun and moon';
  }

  // ---------- Navigate page: take-over state, confirm, moved page ----------
  function renderNav(s) {
    const box = $('navMoveBox'), v = $('v-nav'); if (!box || !v) return;
    const m = moved();
    v.classList.toggle('navmoved', !!m);
    if (m) {
      box.hidden = false;
      box.innerHTML = '<h3>Navigate moved to SR Recon</h3><p>On ' + esc(when(m.at)) + ' you moved Navigate to SR Recon. Map, routes, position, bearings, converter and sun &amp; moon are there now.</p>'
        + '<p class="note">Nothing was deleted here: your points and routes are still saved in Field Kit. Map files that SR Recon checked are kept once, in SR Recon.</p>'
        + '<div class="actions start">' + (s.installed ? '<button type="button" class="button" id="nmOpen">Open SR Recon</button>' : '') + '<button type="button" class="button ghost" id="nmBack">Show Navigate again</button></div>'
        + (s.installed ? '' : '<p class="note bad">SR Recon is not installed on this phone. Use "Show Navigate again" until it is.</p>');
      if ($('nmOpen')) $('nmOpen').onclick = () => open('');
      $('nmBack').onclick = () => { store.set('sr-nav-moved', null); render(); toast('Navigate is back in Field Kit.'); };
      if (window.__nav3 && __nav3.stopGps) try { __nav3.stopGps(); } catch (e) { }
      return;
    }
    if (!s.installed) { box.hidden = true; box.innerHTML = ''; return; }
    let h = '<h3>Moving to SR Recon</h3>';
    const rd = s.read, tk = s.taken;
    let can = false;
    if (s.consent !== 'allow') {
      h += '<p>SR Recon ' + esc(s.version || '') + ' is installed. It can take over Navigate (points, routes, maps). Allow it to read Navigate\'s data first.</p><div class="actions start"><button type="button" class="button" id="nmAllow">Allow SR Recon</button></div>';
    } else if (tk) {
      h += '<p>SR Recon took over ' + tk.points + ' point' + (tk.points === 1 ? '' : 's') + ' and ' + tk.routes + ' route' + (tk.routes === 1 ? '' : 's') + ' on ' + esc(when(tk.t)) + '.'
        + (tk.deleted && tk.deleted.length ? ' ' + tk.deleted.length + ' map file' + (tk.deleted.length === 1 ? ' is' : 's are') + ' now kept only in SR Recon (checked: same size and content).' : '')
        + (tk.kept && tk.kept.length ? ' Kept here because the check did not match: ' + esc(tk.kept.join(', ')) + '.' : '') + '</p>';
      if (s.takenCurrent) can = true;
      else h += '<p class="note bad">You changed points, routes or maps here since then. Run "Take over from Field Kit" in SR Recon again first.</p>';
    } else if (rd) {
      h += '<p>SR Recon read your Navigate data on ' + esc(when(rd.t)) + ' (' + rd.points + ' points, ' + rd.routes + ' routes, ' + rd.maps + ' maps). Check in SR Recon that everything is there.</p>';
      if (!s.changed) can = true;
      else h += '<p class="note bad">You changed points, routes or maps here since then. Run "Take over from Field Kit" in SR Recon again first.</p>';
    } else {
      h += '<p>Open SR Recon and use "Take over from Field Kit". Field Kit hands over a copy; nothing here changes.</p>';
    }
    if (can) h += '<p>When SR Recon has everything, move Navigate there. Nothing is deleted here, and you can bring Navigate back.</p><div class="actions start"><button type="button" class="button" id="nmMove">Navigate moved to SR Recon</button><button type="button" class="button ghost" id="nmOpen">Open SR Recon</button></div>'
      + '<div class="confirm" id="nmAsk" hidden><p>Hide Navigate in Field Kit and use SR Recon from now on? Your points and routes stay saved here.</p><div class="actions start"><button type="button" class="button" id="nmYes">Move</button><button type="button" class="button ghost" id="nmNo">Not yet</button></div></div>';
    else h += '<div class="actions start"><button type="button" class="button ghost" id="nmOpen">Open SR Recon</button></div>';
    box.hidden = false; box.innerHTML = h;
    if ($('nmAllow')) $('nmAllow').onclick = () => consent('allow');
    if ($('nmOpen')) $('nmOpen').onclick = () => open('');
    if ($('nmMove')) {
      $('nmMove').onclick = () => { $('nmAsk').hidden = false; };
      $('nmNo').onclick = () => { $('nmAsk').hidden = true; };
      $('nmYes').onclick = () => {
        const fresh = state();     // check again right now
        const ok = fresh.taken ? fresh.takenCurrent : fresh.read && !fresh.changed;
        if (!ok) { render(); toast('Something changed. Take over again in SR Recon first.'); return; }
        const t = fresh.taken || fresh.read;
        store.set('sr-nav-moved', { at: new Date().toISOString(), points: t.points, routes: t.routes });
        render(); toast('Navigate moved to SR Recon.');
      };
    }
  }

  // ---------- ⋯ › Linked apps ----------
  function renderLinks(s) {
    const b = $('linksBox'); if (!b) return;
    if (!s.installed) { b.innerHTML = '<p class="note">SR Recon: not installed.' + (moved() ? '' : '') + '</p>' + (moved() ? '<div class="actions start"><button type="button" class="button ghost" id="lkNavBack">Show Navigate again</button></div>' : ''); }
    else {
      const st = s.consent === 'allow' ? 'may read Navigate\'s data (read-only)' : s.consent === 'deny' ? 'not allowed' : 'not asked yet';
      b.innerHTML = '<p class="note">SR Recon ' + esc(s.version || '') + ': ' + st + '.' + (s.reconMaps ? ' Offline maps are kept in SR Recon and read from there.' : '') + '</p>'
        + '<div class="actions start">' + (s.consent === 'allow' ? '<button type="button" class="button ghost" id="lkRcOff">Don\'t allow</button>' : '<button type="button" class="button ghost" id="lkRcOn">Allow</button>')
        + (moved() ? '<button type="button" class="button ghost" id="lkNavBack">Show Navigate again</button>' : '') + '</div>';
    }
    if ($('lkRcOn')) $('lkRcOn').onclick = () => consent('allow');
    if ($('lkRcOff')) $('lkRcOff').onclick = () => consent('deny');
    if ($('lkNavBack')) $('lkNavBack').onclick = () => { store.set('sr-nav-moved', null); render(); toast('Navigate is back in Field Kit.'); };
  }

  let lastMaps = null;
  function render() { const s = state(); renderHome(s); renderNav(s); renderLinks(s); if (lastMaps !== !!s.reconMaps && window.__nav3 && __nav3.renderMaps) { lastMaps = !!s.reconMaps; try { __nav3.renderMaps(); } catch (e) { } } }
  /** For nav3.js: maps live in SR Recon (no own downloads or deletes in Field Kit). */
  /** Maps whose Field Kit copy was deleted after the check, while Recon no longer shares them (uninstalled or consent off). */
  const lostMaps = () => { const s = state(); if (s.reconMaps || !s.taken || !(s.taken.deleted || []).length) return false; let files = []; try { files = N ? JSON.parse(N.mapList()) : []; } catch (e) { } const have = new Set(files.map(f => f.name)); return s.taken.deleted.some(f => !have.has(f)); };
  window.FKRecon = { lostMaps, mapsInRecon: () => !!state().reconMaps, openMaps: () => open('maps'), moved: () => !!moved(), render };
  window.addEventListener('hashchange', render);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });
  const ab = $('aboutBtn'); if (ab) ab.addEventListener('click', () => renderLinks(state()));
  render();
})();
