/* SR Field Kit 0.10.0 — runs in <head>, before anything is drawn: while the app lock is closed the app stays hidden
   (html.fklocked) until js/lock.js shows the lock screen. Depends on nothing else. */
'use strict';
try { if (window.FKNative && FKNative.lockInfo && JSON.parse(FKNative.lockInfo()).locked) document.documentElement.classList.add('fklocked'); } catch (e) { }
