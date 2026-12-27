/* SR Daily Thoughts 0.4.0 — runs in <head>, before anything is drawn: while the app lock is closed the app stays hidden
   (html.dtlocked) until js/lock.js shows the lock screen. Same as SR Field Kit 0.10.0. Depends on nothing else. */
'use strict';
try { if (window.DTNative && DTNative.lockInfo && JSON.parse(DTNative.lockInfo()).locked) document.documentElement.classList.add('dtlocked'); } catch (e) { }
