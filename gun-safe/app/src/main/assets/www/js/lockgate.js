/* SR GunSafe 0.2.0 — runs in <head>, before anything is drawn: while the app lock is closed the app stays hidden
   (html.gslocked) until js/lock.js shows the lock screen. Depends on nothing else. Same as SR Field Kit 0.10.0. */
'use strict';
try { if (window.GSNative && GSNative.lockInfo && JSON.parse(GSNative.lockInfo()).locked) document.documentElement.classList.add('gslocked'); } catch (e) { }
