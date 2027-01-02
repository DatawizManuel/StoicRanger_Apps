/* SR Recon — phone Back, the Stoic Ranger standard (same as SR Daily Thoughts and SR Field Kit).
   Loaded first and depends on no other script, so Back keeps working even if a later script fails.
   MainActivity: onBackPressed → evaluateJavascript("(window.FK && FK.back) ? FK.back() : false"); only false closes.
   Order: close what is open (dialog, photo, sketch, full-screen map, settings) → a page with unsaved input asks first
   (FK.guard) → the pages visited, back through the tabs → the Map tab (home) → on the Map tab "Press back again to
   close", and a second Back within 2 s closes the app. Script errors are kept (FK.errors) for ⋯ › About. */
'use strict';
(function () {
  var FK = window.FK = window.FK || {};
  FK.errors = [];
  window.addEventListener('error', function (e) { FK.errors.push((e.message || 'error') + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || '')); if (FK.errors.length > 10) FK.errors.shift(); });
  var HOME = '#map';
  var stack = [location.hash || HOME];      // in-app history, so Back walks back before closing
  window.addEventListener('hashchange', function () {
    var h = location.hash || HOME;
    if (stack.length > 1 && stack[stack.length - 2] === h) stack.pop();   // went back
    else stack.push(h);
    if (stack.length > 50) stack.splice(1, 1);
  });
  var byId = function (id) { return document.getElementById(id); };
  var backAt = 0, toastT = null;
  FK.toast = function (t, ms) {
    var e = byId('toast'); if (!e) return;
    e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { e.hidden = true; }, ms || 2000);
  };
  FK.home = function () { stack = [HOME]; if ((location.hash || HOME) !== HOME) location.replace(HOME); };
  FK.back = function () {
    try {
      var lk = byId('lockScr');                  // app lock: nothing behind it can be reached; double Back closes
      if (lk && !lk.hidden) {
        if (Date.now() - backAt < 2000) { backAt = 0; return false; }
        backAt = Date.now(); FK.toast('Press back again to close'); return true;
      }
      var ovs = document.querySelectorAll('.fkover:not([hidden])');   // dialog, photo, sketch, full-screen map, welcome
      if (ovs.length) { var ov = ovs[ovs.length - 1]; if (ov.fkClose) ov.fkClose(); else ov.hidden = true; return true; }
      var about = byId('about');
      if (about && !about.hidden) { var ac = byId('aboutClose'); if (ac) ac.click(); else about.hidden = true; return true; }
      if (FK.guard && FK.guard()) return true;    // e.g. a sighting with unsaved input: "Discard?" first
      var h = location.hash || HOME;
      if (h.split('/')[0] !== HOME) {
        if (stack.length > 1) history.back(); else { location.replace(HOME); stack = [HOME]; }
        backAt = 0; return true;
      }
      stack = [HOME];                            // the Map tab is home: older pages are not walked again
      if (Date.now() - backAt < 2000) { backAt = 0; try { if (window.FKStore) FKStore.flush(); } catch (e) { } return false; }
      backAt = Date.now(); FK.toast('Press back again to close'); return true;
    } catch (e) {
      FK.errors.push('back: ' + e);
      return (location.hash || HOME) !== HOME ? (location.replace(HOME), true) : false;
    }
  };
})();
