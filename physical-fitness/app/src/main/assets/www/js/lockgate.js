/* SR Physical Fitness 0.7.0 — runs in <head>, before anything is drawn: while the app lock is closed the app stays
   hidden (html.pflocked) until js/lock.js shows the lock screen. Depends on nothing else. Same as SR Field Kit 0.10.0. */
'use strict';
try { if (window.PFNative && PFNative.lockInfo && JSON.parse(PFNative.lockInfo()).locked) document.documentElement.classList.add('pflocked'); } catch (e) { }
