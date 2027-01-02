/* SR Field Kit 0.12.0 — Navigate lives only in SR Recon (remark #36; replaces the 0.11.x Navigate page and
   "Show Navigate again", remark #31). Link contract: 13_recon/releases/v0.1.1/LINK-CONTRACT.md (unchanged).
   Rule 1 (never lose data): points, routes, settings and maps that this phone still has from Navigate stay in Field
   Kit (db.json keys sr-points, sr-routes, sr-route-cur, sr-decl, sr-pos, sr-maps-cfg, sr-map-view, sr-maps; map files
   in the app's maps folder). SR Recon reads them through the link provider (navData, openFile, navTaken) after "Allow"
   here. Field Kit deletes a map file only after Recon's take-over report and its own size + SHA-256 check (native,
   NavLink.java); points and routes are never deleted here.
   On home a "Hand over to SR Recon" card shows while there is Navigate data that SR Recon has not taken over yet. */
'use strict';
(function () {
  const N = window.FKNative && window.FKNative.navLinkState ? window.FKNative : null;
  const store = window.FKStore, $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toast = t => window.FK && FK.toast && FK.toast(t);
  const state = () => { if (!N) return window.__testRecon ? window.__testRecon() : { installed: false }; try { store.flush(); return JSON.parse(N.navLinkState()) || {}; } catch (e) { return {}; } };
  const when = t => t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const open = what => { if (N && N.openRecon && N.openRecon(what || '')) return; toast('SR Recon could not be opened.'); };
  const consent = v => { if (N) N.navLinkConsent(v); else if (window.__testConsent) __testConsent(v); render(); };
  const len = k => { const v = store.get(k, null); return Array.isArray(v) ? v.length : 0; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  /** What Navigate left in Field Kit: points, routes and maps (maps list as Field Kit knows it). */
  function left() { return { points: len('sr-points'), routes: len('sr-routes'), maps: len('sr-maps') }; }
  /** Recon has what is here now: its take-over report matches, or (Recon 0.1.0) it read exactly this. */
  const done = s => s.taken ? !!s.takenCurrent : !!(s.read && !s.changed);

  function renderHome(s) {
    const box = $('reconAsk'); if (!box) return;
    const d = left(), any = d.points + d.routes + d.maps > 0;
    if (!any || (s.installed && s.consent === 'allow' && done(s))) { box.hidden = true; box.innerHTML = ''; return; }
    const what = [d.points && plural(d.points, 'point'), d.routes && plural(d.routes, 'route'), d.maps && plural(d.maps, 'map')].filter(Boolean).join(', ');
    let h = '<h3>Hand over to SR Recon</h3><p>Navigate is now in SR Recon. Field Kit still keeps ' + esc(what) + ' from Navigate. Nothing is deleted until SR Recon has it.</p>';
    if (!s.installed) {
      h += '<p class="note">Install SR Recon on this phone, then use "Take over from Field Kit" there.</p>';
    } else if (s.consent !== 'allow') {
      h += '<p>Allow SR Recon ' + esc(s.version || '') + ' to read it (read-only), then use "Take over from Field Kit" in SR Recon.</p>'
        + '<div class="actions start"><button type="button" class="button" id="rcAllow">Allow</button>' + (s.consent === 'deny' ? '' : '<button type="button" class="button ghost" id="rcDeny">Not now</button>') + '</div>';
    } else {
      const rd = s.taken || s.read;
      h += rd ? '<p class="note">SR Recon last took over on ' + esc(when(rd.t)) + '. You have changed points, routes or maps here since then.</p>' : '';
      h += '<p>Open SR Recon and use "Take over from Field Kit".</p><div class="actions start"><button type="button" class="button" id="rcOpen">Open SR Recon</button></div>';
    }
    box.hidden = false; box.innerHTML = h;
    if ($('rcAllow')) $('rcAllow').onclick = () => { consent('allow'); toast('Allowed. Now use "Take over from Field Kit" in SR Recon.'); };
    if ($('rcDeny')) $('rcDeny').onclick = () => consent('deny');
    if ($('rcOpen')) $('rcOpen').onclick = () => open('');
  }

  // ---------- ⋯ › Linked apps ----------
  function renderLinks(s) {
    const b = $('linksBox'); if (!b) return;
    if (!s.installed) { b.innerHTML = '<p class="note">SR Recon: not installed.</p>'; return; }
    const st = s.consent === 'allow' ? 'may read the points, routes and maps Navigate left here (read-only)' : s.consent === 'deny' ? 'not allowed' : 'not asked yet';
    const tk = s.taken;
    b.innerHTML = '<p class="note">SR Recon ' + esc(s.version || '') + ': ' + st + '.' + (s.reconMaps ? ' Offline maps are kept in SR Recon.' : '')
      + (tk ? ' Took over ' + plural(tk.points, 'point') + ' and ' + plural(tk.routes, 'route') + ' on ' + esc(when(tk.t)) + '.' : '') + '</p>'
      + '<div class="actions start">' + (s.consent === 'allow' ? '<button type="button" class="button ghost" id="lkRcOff">Don\'t allow</button>' : '<button type="button" class="button ghost" id="lkRcOn">Allow</button>')
      + '<button type="button" class="button ghost" id="lkRcOpen">Open SR Recon</button></div>';
    if ($('lkRcOn')) $('lkRcOn').onclick = () => consent('allow');
    if ($('lkRcOff')) $('lkRcOff').onclick = () => consent('deny');
    $('lkRcOpen').onclick = () => open('');
  }

  function render() { const s = state(); renderHome(s); renderLinks(s); }
  window.FKRecon = { render, left, done: () => done(state()) };
  window.addEventListener('hashchange', render);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') render(); });
  const ab = $('aboutBtn'); if (ab) ab.addEventListener('click', () => renderLinks(state()));
  render();
})();
