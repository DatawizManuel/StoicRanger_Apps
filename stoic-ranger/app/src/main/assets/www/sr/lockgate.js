/* SR Shooting 1.7.0 — app lock gate (remark #30). Runs in <head> of every page, before anything is drawn: while the
   app lock is closed the page stays hidden (html.srlocked) until sr/lock.js shows the lock screen. Depends on nothing
   else. In the web app this runs as the first page script, before any page content is drawn. */
'use strict';
(function () {
  var st = document.createElement('style');
  st.textContent = 'html.srlocked body>*:not(#srAppLock){visibility:hidden!important}';
  (document.head || document.documentElement).appendChild(st);
  try { if (window.SRNative && SRNative.lockInfo && JSON.parse(SRNative.lockInfo()).locked) document.documentElement.classList.add('srlocked'); } catch (e) { }
})();
