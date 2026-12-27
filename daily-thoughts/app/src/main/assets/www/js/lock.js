/* SR Daily Thoughts — app lock for the whole app (0.4.0, remark #3). Same design and behaviour as SR Field Kit 0.10.0
   and SR_Comms 0.3.0, so all Stoic Ranger apps work the same way.
   Optional, off by default (More › App lock). The page only shows the screens; Java (Lock.java / LockCore.java) checks
   the passcode (PBKDF2, 600,000 rounds), counts wrong attempts and keeps the key copies in the Android Keystore.
     - Own passcode (at least 6 characters, not starting with 00) opens the app: on every start and after the chosen
       time in the background (at once, 30 s, 1 min, 5 min).
     - Fingerprint for everyday unlocking (can be switched off); after a phone restart the passcode is needed once.
       0.5.0 (remark #4): fingerprint is the default. Turning the lock on ticks "Unlock with fingerprint" (one touch to
       confirm, can be unticked); a lock set up without it asks once after the next passcode unlock. An explicit no
       or switching it off is kept (Lock.java "bioAsked"); the lock screen then asks only for the passcode.
     - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
       opens the app, then a new passcode.
     - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes Daily Thoughts on this phone
       (favourites, notes, backups, Nextcloud login, settings, fingerprint key); data on Nextcloud stays.
   The lock guards the app; it does not encrypt db.json (as Field Kit 0.10.0).
   Android only (window.DTNative.lockInfo). The iPhone / iPad web app keeps its own access password (js/app.js),
   asked once per device; the More page says so there. */
'use strict';
(function () {
  const N = window.DTNative && window.DTNative.lockInfo ? window.DTNative : null;
  const $ = id => document.getElementById(id);
  const esc = DT.esc;
  const parse = t => { try { return JSON.parse(t); } catch (e) { return {}; } };
  const info = () => N ? parse(N.lockInfo()) : {};
  const cbs = {}; let cbn = 0;
  const prevCb = window.DTNativeCallback;
  window.DTNativeCallback = (id, res) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = 'lk-' + (++cbn); cbs[id] = res; fn(id); });
  const resOf = r => { const m = parse(r && r.msg); return Object.assign({ ok: !!(r && r.ok) }, m); };

  /** Recovery key: 24 characters from a 32-letter alphabet (no 0/O, 1/I), in groups of 4 (same as Field Kit). */
  function genRec() { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(24); crypto.getRandomValues(r); let s = ''; for (let i = 0; i < 24; i++) { s += abc[r[i] % 32]; if (i % 4 === 3 && i < 23) s += '-'; } return s; }
  function pcProblem(a, b) {
    if (a.length < 6) return 'The passcode needs at least 6 characters.';
    if (/^00/.test(a)) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
    if (a.length > 64) return 'The passcode is too long (at most 64 characters).';
    if (a !== b) return 'The two passcodes are not the same.';
    return '';
  }
  const AFTER = [[0, 'At once'], [30, '30 s'], [60, '1 min'], [300, '5 min']];

  // ---------------------------------------------------------------- lock screen
  const L = $('lockScr');
  let bioAsked = false, mode = '';   // mode: '' passcode | 'rk' recovery key
  function showLock(msg) {
    if (!L) return;
    const li = info();
    if (!L.hidden && !msg && document.activeElement && L.contains(document.activeElement) && document.activeElement.value) return;
    L.hidden = false;
    document.documentElement.classList.add('dtlocked');
    const head = `<div class="hero lock"><div class="wlogo">${DT.logo ? DT.logo('hlogo') : ''}</div><div class="kicker">Stoic Ranger // Daily Thoughts</div><h1>Locked</h1></div>`;
    const m = `<p class="note bad" id="lkMsg" aria-live="polite">${msg ? esc(msg) : ''}</p>`;
    if (li.newpc && li.open) {
      L.innerHTML = head + '<p class="note">Recovery key accepted. Choose a new passcode now (at least 6 characters, not starting with 00).</p>'
        + '<div class="form"><label for="lkN1">New passcode<input id="lkN1" type="password" autocomplete="new-password"></label>'
        + '<label for="lkN2">New passcode again<input id="lkN2" type="password" autocomplete="new-password"></label></div>' + m
        + '<div class="stack"><button type="button" class="btn pri big" id="lkNew">Save and open</button></div>';
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Saving …', true);
        const r = resOf(await call(id => N.lockChange(id, a)));
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Could not save the passcode.'); }
        DT.unlocked(); offerBio();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      L.innerHTML = head + '<p class="note">' + (li.blocked ? li.max + ' wrong passcodes in a row. Daily Thoughts now opens only with your recovery key, then you choose a new passcode.' : 'Open Daily Thoughts with your recovery key, then choose a new passcode.') + '</p>'
        + '<div class="form"><label for="lkRk">Recovery key<input id="lkRk" class="mono" type="text" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label></div>' + m
        + '<div class="stack"><button type="button" class="btn pri big" id="lkRkGo">Open with recovery key</button>' + (li.blocked ? '' : '<button type="button" class="btn" id="lkBack">Back to passcode</button>') + '</div>';
      $('lkRkGo').onclick = async () => {
        $('lkRkGo').disabled = true; say('Checking …', true);
        const r = resOf(await call(id => N.lockRecover(id, $('lkRk').value)));
        if (!r.ok) { $('lkRkGo').disabled = false; return say(r.msg || 'This recovery key does not fit.'); }
        mode = ''; showLock();
      };
      if ($('lkBack')) $('lkBack').onclick = () => { mode = ''; showLock(); };
      return;
    }
    L.innerHTML = head
      + '<form id="lkForm" autocomplete="off"><div class="form"><label for="lkPc">Passcode<input id="lkPc" type="password" autocomplete="current-password" enterkeyhint="go"></label></div>' + m
      + '<div class="stack"><button type="submit" class="btn pri big" id="lkGo">Unlock</button>' + (li.bioNow ? '<button type="button" class="btn" id="lkBio">Use fingerprint</button>' : '') + '</div></form>'
      + (li.bioOn && !li.bioNow ? '<p class="note">After a phone restart the passcode is needed once, then the fingerprint works again.</p>' : '')
      + '<p class="note"><button type="button" class="linkbtn" id="lkForgot">Forgot the passcode? Use the recovery key</button></p>';
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Checking …', true);
      const r = resOf(await call(id => N.lockTry(id, v, 1)));
      if (r.ok) { DT.unlocked(); return offerBio(); }
      if (r.blocked) return showLock();
      $('lkGo').disabled = false; $('lkPc').value = ''; $('lkPc').focus();
      const left = (r.max || 3) - (r.fails || 0);
      say('Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left, then only the recovery key opens the app.');
    };
    if ($('lkBio')) $('lkBio').onclick = bioUnlock;
    $('lkForgot').onclick = () => { mode = 'rk'; showLock(); };
    if (li.bioNow && !bioAsked) { bioAsked = true; if (document.visibilityState === 'visible') setTimeout(bioUnlock, 250); }
  }
  function say(t, plain) { const e = $('lkMsg'); if (e) { e.textContent = t; e.classList.toggle('bad', !plain); } }
  async function bioUnlock() {
    const r = await call(id => N.lockBioUnlock(id));
    if (r.ok) return DT.unlocked();
    if (r.msg === 'changed') return showLock('A fingerprint was added or removed on this phone, so fingerprint unlock turned itself off. Use your passcode, then turn it on again under More › App lock.');
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }

  /** 0.5.0 (remark #4): a lock without fingerprint that was never offered it (set up in 0.4.0, or a fingerprint was
      added to the phone later) asks once, right after a passcode unlock. Yes = one touch; no or closing = stays off. */
  function offerBio() {
    const li = info();
    if (!li.set || !li.bioAvail || li.bioOn || li.bioAsked) return;
    let answered = false;
    const m = DT.sheet('Fingerprint', '<p>Open Daily Thoughts with your fingerprint from now on? The passcode stays the fallback and is needed once after a phone restart. You can switch it off any time under More › App lock.</p><div class="stack"><button class="btn pri big" id="lkOfferYes">Use fingerprint</button><button class="btn" id="lkOfferNo">Not now (passcode only)</button></div>',
      { onClose: () => { if (!answered) N.lockBioAsked(); } });
    m.el.querySelector('#lkOfferNo').onclick = () => { answered = true; N.lockBioAsked(); m.close(); DT.toast('Passcode only. Fingerprint can be switched on under More › App lock.'); };
    m.el.querySelector('#lkOfferYes').onclick = async () => {
      answered = true; m.close();
      const r = await call(id => N.lockBioOn(id));
      if (r.ok) DT.toast('Fingerprint unlock on.'); else if (r.msg !== 'cancelled') DT.toast(r.msg, true);
      renderBox();
    };
  }

  DT.locked = () => {
    if (DT._modal) try { DT._modal(); } catch (e) { }
    bioAsked = false; mode = ''; showLock();
  };
  DT.unlocked = () => {
    if (!L) return;
    L.hidden = true; L.innerHTML = ''; mode = '';
    document.documentElement.classList.remove('dtlocked');
    updateHeader();
    if (/^#\/more/.test(location.hash) && DT.route) DT.route();
  };
  DT.isLocked = () => !!(L && !L.hidden);
  // back in the app: the fingerprint prompt comes up by itself once per lock
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !N || !info().locked) return;
    if (L.hidden) showLock(); else if (!bioAsked && mode === '' && info().bioNow) { bioAsked = true; setTimeout(bioUnlock, 250); }
  });

  // ---------------------------------------------------------------- More › App lock (settings)
  function updateHeader() { const bl = $('hLock'); if (bl) bl.hidden = !(N && info().set); }
  let box = null;
  /** The section on the More page: html for the page, then wire(el). */
  function section() { return '<h2>App lock</h2><div id="lkBox"></div>'; }
  function wire(el) { box = el.querySelector('#lkBox'); renderBox(); }
  function renderBox() {
    updateHeader();
    if (!box || !box.isConnected) return;
    if (!N) {
      box.innerHTML = '<p class="note">The app lock (own passcode, fingerprint, emergency wipe) is part of the Android app. This web app keeps its own password instead, asked once on each device.</p>';
      return;
    }
    const li = info();
    if (!li.set) {
      box.innerHTML = '<p class="note">Off. When on, your own passcode opens Daily Thoughts on every start and after the time you choose in the background. If the phone has a fingerprint set up, the fingerprint opens it day to day and the passcode is the fallback. It only applies to this app on this phone; your favourites are not changed.</p>'
        + '<div class="stack"><button type="button" class="btn" id="lkOn">Turn on app lock</button></div><div id="lkSheet"></div>';
      $('lkOn').onclick = setupSheet;
      return;
    }
    box.innerHTML = '<p class="note">On. 3 wrong passcodes in a row: only the recovery key opens the app.</p>'
      + '<p class="note">Lock after leaving the app</p><div class="seg" id="lkAfter">' + AFTER.map(a => `<a href="javascript:void 0" data-after="${a[0]}" class="${a[0] === li.after ? 'on' : ''}">${a[1]}</a>`).join('') + '</div>'
      + '<div class="links">'
      + (li.bioAvail ? '<label><input type="checkbox" id="lkBioSw"' + (li.bioOn ? ' checked' : '') + '> Unlock with fingerprint</label>' : '')
      + '<label><input type="checkbox" id="lkWipeSw"' + (li.wipe ? ' checked' : '') + '> Emergency wipe with "00"</label></div>'
      + (li.bioAvail ? '' : '<p class="note">Fingerprint unlock needs a fingerprint and a screen lock set up on this phone.</p>')
      + '<p class="note">' + (li.wipe ? '"00" typed in front of your passcode on the lock screen wipes Daily Thoughts on this phone.' : 'Emergency wipe off.') + '</p>'
      + '<div class="stack"><button type="button" class="btn" id="lkNowB">Lock now</button><button type="button" class="btn" id="lkChg">Change passcode</button><button type="button" class="btn" id="lkRkNew">New recovery key</button><button type="button" class="btn" id="lkOffB">Turn off app lock</button></div>'
      + '<div id="lkSheet"></div><p class="note" id="lkSetMsg" aria-live="polite"></p>';
    box.querySelectorAll('[data-after]').forEach(a => a.onclick = () => { N.lockAfter(+a.dataset.after); DT.toast('Saved'); renderBox(); });
    if ($('lkBioSw')) $('lkBioSw').onchange = async () => {
      if (!$('lkBioSw').checked) { N.lockBioOff(); DT.toast('Fingerprint off: only the passcode opens the app.'); return renderBox(); }
      const r = await call(id => N.lockBioOn(id));
      if (!r.ok && r.msg !== 'cancelled') setMsg(r.msg);
      renderBox(); if (r.ok) DT.toast('Fingerprint unlock on.');
    };
    $('lkWipeSw').onchange = () => { if (!$('lkWipeSw').checked) { N.lockWipeArm(false); DT.toast('Emergency wipe off.'); return renderBox(); } $('lkWipeSw').checked = false; wipeSheet(); };
    $('lkNowB').onclick = () => N.lockNow();
    $('lkChg').onclick = changeSheet;
    $('lkRkNew').onclick = newRecSheet;
    $('lkOffB').onclick = offSheet;
  }
  const setMsg = t => { const e = $('lkSetMsg'); if (e) e.textContent = t || ''; };
  const sheet = html => { const s = $('lkSheet'); s.innerHTML = '<div class="card lkcard">' + html + '</div>'; s.scrollIntoView({ block: 'nearest' }); return s; };
  const msgEl = '<p class="note bad" id="lkShMsg" aria-live="polite"></p>';
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('bad', !plain); } };
  const pcField = (id, label, ac) => `<label for="${id}">${label}<input id="${id}" type="password" autocomplete="${ac}"></label>`;
  const pcFields = (a, b) => '<div class="form">' + pcField('lkA', a, 'new-password') + pcField('lkB', b, 'new-password') + '</div>';
  const oldField = label => '<div class="form">' + pcField('lkOld', label, 'current-password') + '</div>';
  const recBlock = rec => '<p class="note">Your recovery key. If you forget the passcode (or after 3 wrong ones) this key is the only way back in. Write it on paper and keep it away from the phone.</p><div class="lkrec mono" id="lkRec">' + esc(rec) + '</div><div class="links"><label><input type="checkbox" id="lkRecOk"> I wrote the key down</label></div>';
  const buttons = (go, goTxt) => `<div class="stack"><button type="button" class="btn pri" id="${go}">${goTxt}</button><button type="button" class="btn" id="lkCancel">Cancel</button></div>`;
  async function checkPc(v) {   // confirm with the passcode (no wipe here); a 3rd wrong one locks the app
    const r = resOf(await call(id => N.lockTry(id, v, 0)));
    if (r.ok) return true;
    if (r.blocked) return false;
    const left = (r.max || 3) - (r.fails || 0);
    shMsg('Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left.');
    return false;
  }

  function setupSheet() {
    if ($('lkOn')) $('lkOn').hidden = true;
    const bioAvail = !!info().bioAvail;
    sheet('<p><b>Choose a passcode</b> (at least 6 characters, digits or letters, not starting with 00).</p>' + pcFields('Passcode', 'Passcode again')
      + (bioAvail ? '<div class="links"><label><input type="checkbox" id="lkBioSet" checked> Unlock with fingerprint (the passcode stays the fallback)</label></div>' : '')
      + msgEl + buttons('lkNext', 'Next'));
    $('lkCancel').onclick = renderBox;
    $('lkNext').onclick = () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      const wantBio = bioAvail && $('lkBioSet').checked;
      const rec = genRec();
      sheet(recBlock(rec) + msgEl + buttons('lkDo', 'Turn on app lock'));
      $('lkDo').disabled = true;
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkCancel').onclick = renderBox;
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Turning on …', true);
        const r = resOf(await call(id => N.lockSetup(id, a, rec)));
        if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg || 'Could not turn on the app lock.'); }
        if (!bioAvail) { renderBox(); return DT.toast('App lock on.'); }
        if (!wantBio) { N.lockBioAsked(); renderBox(); return DT.toast('App lock on, passcode only.'); }
        shMsg('Touch the fingerprint sensor to confirm …', true);
        const b = await call(id => N.lockBioOn(id));
        renderBox();
        if (b.ok) DT.toast('App lock on, with fingerprint.');
        else { DT.toast('App lock on, passcode only.'); if (b.msg !== 'cancelled') setMsg(b.msg); }
      };
    };
  }
  function changeSheet() {
    sheet(oldField('Current passcode') + pcFields('New passcode', 'New passcode again') + msgEl + buttons('lkDo', 'Change passcode'));
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      const r = resOf(await call(id => N.lockChange(id, a)));
      if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg); }
      renderBox(); DT.toast('New passcode saved.');
    };
  }
  function newRecSheet() {
    const rec = genRec();
    sheet('<p><b>New recovery key.</b> The old key stops working.</p>' + recBlock(rec) + msgEl + buttons('lkDo', 'Use the new key'));
    $('lkDo').disabled = true;
    $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = () => { const r = parse(N.lockSetRecovery(rec)); if (!r.ok) return shMsg(r.msg); renderBox(); DT.toast('New recovery key saved. The old one no longer works.'); };
  }
  function wipeSheet() {
    sheet('<p><b>Turn on the emergency wipe?</b> Whoever types "00" in front of your passcode on the lock screen (passcode 246810 → 00246810) wipes Daily Thoughts on this phone instead of opening it: your favourites and notes on this phone and their backup copies, the Nextcloud login, all settings, the fingerprint key and the app lock itself. The app then starts like a fresh install.</p>'
      + '<p class="note">Not wiped: favourites already in your Nextcloud file (they come back once you set up the Nextcloud again) and backup files you saved elsewhere.</p>'
      + '<p><b>Favourites that are only on this phone are gone for good.</b> Only the correct passcode after "00" wipes.</p>'
      + oldField('Your passcode, to confirm') + msgEl + buttons('lkDo', 'Turn on'));
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockWipeArm(true); renderBox(); DT.toast('Emergency wipe on.');
    };
  }
  function offSheet() {
    sheet('<p><b>Turn off the app lock?</b> Daily Thoughts then opens without a passcode. Your favourites are not changed.</p>'
      + oldField('Your passcode, to confirm') + msgEl + buttons('lkDo', 'Turn off'));
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockOff(); renderBox(); DT.toast('App lock off.');
    };
  }

  DT.lock = { section, wire, renderBox, showLock, genRec, offerBio, available: !!N };
  document.addEventListener('DOMContentLoaded', () => {
    const hl = $('hLock'); if (hl) hl.onclick = () => { if (N) N.lockNow(); };
    updateHeader();
    if (N && info().locked) showLock();
  });
})();
