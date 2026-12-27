/* SR Physical Fitness — app lock for the whole app (0.7.0, remark #7; fingerprint as the default unlock 0.8.0, remark #8). Same design and wording as SR Field Kit 0.10.0
   and SR_Comms 0.3.0, so all apps behave the same. Optional, off by default (Settings › App lock).
   The page only shows the screens; Java (Lock.java / LockCore.java) checks the passcode (PBKDF2, 600,000 rounds),
   counts wrong attempts and keeps the key copies in the Android Keystore.
     - Own passcode (at least 6 characters, not starting with 00) opens the app: on every start and after the chosen
       time in the background (at once, 30 s, 1 min, 5 min).
     - Fingerprint is the default unlock (0.8.0, remark #8): ticked when the lock is turned on, asked once after the
       next unlock for older locks; switching it off is kept. After a phone restart the passcode is needed once.
     - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
       opens the app, then a new passcode.
     - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes SR Physical Fitness on this phone
       (data, backups, Nextcloud login, settings, fingerprint key); data on Nextcloud stays.
   The lock guards the app; it does not encrypt db.json (same decision as Field Kit, 2026-12-27, open to change).
   Works in the Android app only (window.PFNative.lockInfo); the iPhone web app has its own password page and the
   section says so. Loaded after PF.start() (the shell replaces the body). */
'use strict';
(function () {
  const N = window.PFNative && window.PFNative.lockInfo ? window.PFNative : null;
  const $ = id => document.getElementById(id);
  const esc = PF.esc;
  const parse = t => { try { return JSON.parse(t); } catch (e) { return {}; } };
  const info = () => N ? parse(N.lockInfo()) : {};
  const cbs = {}; let cbn = 0;
  const prevCb = window.PFNativeCallback;
  window.PFNativeCallback = (id, res) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = 'lk-' + (++cbn); cbs[id] = res; fn(id); });
  const resOf = r => { const m = parse(r && r.msg); return Object.assign({ ok: !!(r && r.ok) }, m); };
  const toast = (t, bad) => PF.toast(t, bad);

  /** Recovery key: 24 characters from a 32-letter alphabet (no 0/O, 1/I), in groups of 4 (same as Field Kit). */
  function genRec() { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(24); crypto.getRandomValues(r); let s = ''; for (let i = 0; i < 24; i++) { s += abc[r[i] % 32]; if (i % 4 === 3 && i < 23) s += '-'; } return s; }
  function pcProblem(a, b) {
    if (a.length < 6) return 'The passcode needs at least 6 characters.';
    if (/^00/.test(a)) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
    if (a.length > 64) return 'The passcode is too long (at most 64 characters).';
    if (a !== b) return 'The two passcodes are not the same.';
    return '';
  }
  const AFTER = [[0, 'At once'], [30, 'After 30 seconds'], [60, 'After 1 minute'], [300, 'After 5 minutes']];

  // ---------------------------------------------------------------- lock screen
  let bioAsked = false, mode = '';   // mode: '' passcode | 'rk' recovery key
  const scr = () => { let L = $('lockScr'); if (!L) { L = document.createElement('div'); L.id = 'lockScr'; L.className = 'lockscr'; L.hidden = true; document.body.appendChild(L); } return L; };
  function showLock(msg) {
    const L = scr(), li = info();
    if (!L.hidden && !msg && document.activeElement && L.contains(document.activeElement) && document.activeElement.value) return;
    L.hidden = false;
    document.documentElement.classList.add('pflocked');
    const head = '<div class="lkhead"><img src="img/emblem.svg" alt="" class="lkemb"><h2>SR Physical Fitness is locked</h2></div>';
    const m = '<p class="small err" id="lkMsg" aria-live="polite">' + esc(msg || '') + '</p>';
    if (li.newpc && li.open) {
      L.innerHTML = head + '<div class="card stack"><p>Recovery key accepted. Choose a new passcode now (at least 6 characters, not starting with 00).</p>'
        + '<div class="field"><label for="lkN1">New passcode</label><input class="inp" id="lkN1" type="password" autocomplete="new-password"></div>'
        + '<div class="field"><label for="lkN2">New passcode again</label><input class="inp" id="lkN2" type="password" autocomplete="new-password"></div>' + m
        + '<div class="row wrap"><button type="button" class="btn primary" id="lkNew">Save and open</button></div></div>';
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Saving …', true);
        const r = resOf(await call(id => N.lockChange(id, a)));
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Could not save the passcode.'); }
        afterPasscode();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      L.innerHTML = head + '<div class="card stack"><p>' + (li.blocked ? li.max + ' wrong passcodes in a row. SR Physical Fitness now opens only with your recovery key, then you choose a new passcode.' : 'Open SR Physical Fitness with your recovery key, then choose a new passcode.') + '</p>'
        + '<div class="field"><label for="lkRk">Recovery key</label><input class="inp mono" id="lkRk" type="text" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></div>' + m
        + '<div class="row wrap"><button type="button" class="btn primary" id="lkRkGo">Open with recovery key</button>' + (li.blocked ? '' : '<button type="button" class="btn" id="lkBack">Back to passcode</button>') + '</div></div>';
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
      + '<form class="card stack" id="lkForm" autocomplete="off"><div class="field"><label for="lkPc">Passcode</label><input class="inp" id="lkPc" type="password" autocomplete="current-password" enterkeyhint="go"></div>' + m
      + '<div class="row wrap"><button type="submit" class="btn primary" id="lkGo">Unlock</button>' + (li.bioNow ? '<button type="button" class="btn" id="lkBio">Use fingerprint</button>' : '') + '</div>'
      + (li.bioOn && !li.bioNow ? '<p class="small muted">After a phone restart the passcode is needed once, then the fingerprint works again.</p>' : '')
      + '<p class="small"><button type="button" class="linkbtn" id="lkForgot">Forgot the passcode? Use the recovery key</button></p></form>';
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Checking …', true);
      const r = resOf(await call(id => N.lockTry(id, v, 1)));
      if (r.ok) return afterPasscode();
      if (r.blocked) return showLock();
      $('lkGo').disabled = false; $('lkPc').value = ''; $('lkPc').focus();
      const left = (r.max || 3) - (r.fails || 0);
      say('Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left, then only the recovery key opens the app.');
    };
    if ($('lkBio')) $('lkBio').onclick = bioUnlock;
    $('lkForgot').onclick = () => { mode = 'rk'; showLock(); };
    if (li.bioNow && !bioAsked) { bioAsked = true; if (document.visibilityState === 'visible') setTimeout(bioUnlock, 250); }
  }
  /** 0.8.0 (remark #8): fingerprint is the default unlock. A lock set up without it (before 0.8.0, or the fingerprint
   *  prompt was cancelled) asks once after the passcode; an explicit "no" or switching it off is never overridden. */
  function afterPasscode() {
    const li = info();
    if (!(li.bioAvail && !li.bioOn && !li.bioAsked && N.lockBioOn)) return PF.unlocked();
    const L = scr();
    L.innerHTML = '<div class="lkhead"><img src="img/emblem.svg" alt="" class="lkemb"><h2>Use your fingerprint?</h2></div>'
      + '<div class="card stack"><p>Open SR Physical Fitness with your fingerprint from now on. The passcode stays the fallback (and is needed once after a phone restart).</p>'
      + '<p class="small err" id="lkMsg" aria-live="polite"></p>'
      + '<div class="row wrap"><button type="button" class="btn primary" id="lkBioYes">Use fingerprint</button><button type="button" class="btn" id="lkBioNo">Passcode only</button></div>'
      + '<p class="small muted">You can change this any time under Settings › App lock.</p></div>';
    $('lkBioNo').onclick = () => { N.lockBioAsked(true); PF.unlocked(); };
    $('lkBioYes').onclick = async () => {
      $('lkBioYes').disabled = true;
      const r = await call(id => N.lockBioOn(id));
      if (r.ok) { N.lockBioAsked(true); toast('Fingerprint unlock on.'); return PF.unlocked(); }
      if (r.msg === 'cancelled') return PF.unlocked();          // not answered: asked again next time
      N.lockBioAsked(true); PF.unlocked(); toast(r.msg, true);
    };
  }
  function say(t, plain) { const e = $('lkMsg'); if (e) { e.textContent = t; e.classList.toggle('err', !plain); } }
  async function bioUnlock() {
    const r = await call(id => N.lockBioUnlock(id));
    if (r.ok) return PF.unlocked();
    if (r.msg === 'changed') { if (N.lockBioAsked) N.lockBioAsked(false); return showLock('A fingerprint was added or removed on this phone, so fingerprint unlock turned itself off. Use your passcode, then confirm a fingerprint again.'); }
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }

  PF.locked = () => {
    try { const st = PF.timer && PF.timer.state && PF.timer.state(); if (st && !st.paused && (st.phase === 'work' || st.phase === 'rest')) PF.timer.pause(); } catch (e) { }
    if (PF._sheet && !(document.getElementById('timer'))) { try { PF._sheet(); } catch (e) { } }
    bioAsked = false; mode = ''; showLock();
  };
  PF.unlocked = () => {
    const L = $('lockScr'); if (L) { L.hidden = true; L.innerHTML = ''; }
    mode = '';
    document.documentElement.classList.remove('pflocked');
    if (/^#setup/.test(location.hash)) renderBox();
  };
  PF.isLocked = () => { const L = $('lockScr'); return !!(L && !L.hidden); };
  // back in the app: the fingerprint prompt comes up by itself once per lock
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !N || !info().locked) return;
    if (!PF.isLocked()) showLock(); else if (!bioAsked && mode === '' && info().bioNow) { bioAsked = true; setTimeout(bioUnlock, 250); }
  });
  if (N && info().locked) showLock();

  // ---------------------------------------------------------------- Settings › App lock
  PF.lockCard = () => { setTimeout(renderBox, 0); return '<div class="card stack lockbox" id="lockCard"><h3>App lock</h3><div class="stack" id="lockBox"></div></div>'; };
  function closeSheet() { if (PF._sheet === closeSheet) PF._sheet = null; renderBox(); }
  function renderBox() {
    const B = $('lockBox'); if (!B) return;
    if (PF._sheet === closeSheet) PF._sheet = null;
    if (!N) { B.innerHTML = '<p class="small muted">The app lock works in the Android app. The iPhone web app opens with its own password.</p>'; return; }
    const li = info();
    if (!li.set) {
      B.innerHTML = '<p class="small muted">Off. When on, your own passcode opens SR Physical Fitness on every start and after the time you choose in the background. Fingerprint can be used for everyday unlocking. It only applies to this app on this phone.</p>'
        + '<div class="row wrap"><button type="button" class="btn" id="lkOn">Turn on app lock</button></div><div id="lkSheet"></div><p class="small" id="lkSetMsg" aria-live="polite"></p>';
      $('lkOn').onclick = setupSheet;
      return;
    }
    const sel = AFTER.map(a => '<option value="' + a[0] + '"' + (a[0] === li.after ? ' selected' : '') + '>' + a[1] + '</option>').join('');
    B.innerHTML = '<p class="small muted">On. 3 wrong passcodes in a row: only the recovery key opens the app.</p>'
      + '<div class="field"><label for="lkAfter">Lock after leaving the app</label><select class="inp" id="lkAfter">' + sel + '</select></div>'
      + (li.bioAvail ? '<div class="toggle"><span>Unlock with fingerprint</span>' + PF.w.sw(li.bioOn, 'x id="lkBioSw"', 'Unlock with fingerprint') + '</div>' : '<p class="small muted">Fingerprint unlock needs a fingerprint and a screen lock set up on this phone.</p>')
      + '<div class="toggle"><span>Emergency wipe with "00"</span>' + PF.w.sw(li.wipe, 'x id="lkWipeSw"', 'Emergency wipe with 00') + '</div>'
      + '<p class="small muted">' + (li.wipe ? '"00" typed in front of your passcode on the lock screen wipes SR Physical Fitness on this phone.' : 'Emergency wipe off.') + '</p>'
      + '<div class="row wrap"><button type="button" class="btn sm" id="lkNowB">Lock now</button><button type="button" class="btn sm" id="lkChg">Change passcode</button><button type="button" class="btn sm" id="lkRkNew">New recovery key</button><button type="button" class="btn sm danger" id="lkOffB">Turn off</button></div>'
      + '<div id="lkSheet"></div><p class="small" id="lkSetMsg" aria-live="polite"></p>';
    $('lkAfter').onchange = () => { N.lockAfter(+$('lkAfter').value); toast('Saved'); };
    if ($('lkBioSw')) $('lkBioSw').onclick = async () => {
      if (li.bioOn) { N.lockBioOff(); toast('Fingerprint off: only the passcode opens the app.'); return renderBox(); }
      const r = await call(id => N.lockBioOn(id));
      renderBox();
      if (!r.ok && r.msg !== 'cancelled') setMsg(r.msg);
      if (r.ok) { N.lockBioAsked(true); toast('Fingerprint unlock on.'); }
    };
    $('lkWipeSw').onclick = () => { if (li.wipe) { N.lockWipeArm(false); toast('Emergency wipe off.'); return renderBox(); } wipeSheet(); };
    $('lkNowB').onclick = () => N.lockNow();
    $('lkChg').onclick = changeSheet;
    $('lkRkNew').onclick = newRecSheet;
    $('lkOffB').onclick = offSheet;
  }
  const setMsg = t => { const e = $('lkSetMsg'); if (e) e.textContent = t || ''; };
  const sheet = html => { const s = $('lkSheet'); s.innerHTML = '<div class="card stack lksheet">' + html + '</div>'; PF._sheet = closeSheet; s.scrollIntoView({ block: 'nearest' }); return s; };
  const msgEl = '<p class="small err" id="lkShMsg" aria-live="polite"></p>';
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('err', !plain); } };
  const pcFields = (a, b) => '<div class="field"><label for="lkA">' + a + '</label><input class="inp" id="lkA" type="password" autocomplete="new-password"></div><div class="field"><label for="lkB">' + b + '</label><input class="inp" id="lkB" type="password" autocomplete="new-password"></div>';
  const recBlock = rec => '<p>Your recovery key. If you forget the passcode (or after 3 wrong ones) this key is the only way back in. Write it on paper and keep it away from the phone.</p><div class="lkrec mono" id="lkRec">' + esc(rec) + '</div><label class="row"><input type="checkbox" id="lkRecOk"> I wrote the key down</label>';
  const buttons = (go, extraAttr) => '<div class="row wrap"><button type="button" class="btn primary" id="lkDo"' + (extraAttr || '') + '>' + go + '</button><button type="button" class="btn" id="lkCancel">Cancel</button></div>';
  async function checkPc(v) {   // confirm with the passcode (no wipe here); a 3rd wrong one locks the app
    const r = resOf(await call(id => N.lockTry(id, v, 0)));
    if (r.ok) return true;
    if (r.blocked) return false;
    const left = (r.max || 3) - (r.fails || 0);
    shMsg('Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left.');
    return false;
  }

  function setupSheet() {
    sheet('<p><b>Choose a passcode</b> (at least 6 characters, digits or letters, not starting with 00).</p>' + pcFields('Passcode', 'Passcode again') + msgEl
      + '<div class="row wrap"><button type="button" class="btn primary" id="lkNext">Next</button><button type="button" class="btn" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = closeSheet;
    $('lkNext').onclick = () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      const rec = genRec();
      const bioAv = info().bioAvail;
      sheet(recBlock(rec) + (bioAv ? '<label class="row"><input type="checkbox" id="lkBioDef" checked> Unlock with fingerprint (the passcode stays the fallback)</label>' : '') + msgEl + buttons('Turn on app lock', ' disabled'));
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkCancel').onclick = closeSheet;
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Turning on …', true);
        const r = resOf(await call(id => N.lockSetup(id, a, rec)));
        if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg || 'Could not turn on the app lock.'); }
        const wantBio = bioAv && $('lkBioDef') && $('lkBioDef').checked;
        if (bioAv && !wantBio) N.lockBioAsked(true);               // unticked: passcode only, never asked again
        if (wantBio) {
          shMsg('Confirm your fingerprint …', true);
          const b = await call(id => N.lockBioOn(id));
          if (b.ok) N.lockBioAsked(true);
          renderBox(); toast(b.ok ? 'App lock on, with fingerprint.' : 'App lock on.');
          if (!b.ok) setMsg(b.msg === 'cancelled' ? 'Fingerprint not confirmed: you will be asked once more after your next unlock.' : b.msg);
          return;
        }
        renderBox(); toast('App lock on.');
      };
    };
  }
  function changeSheet() {
    sheet('<div class="field"><label for="lkOld">Current passcode</label><input class="inp" id="lkOld" type="password" autocomplete="current-password"></div>' + pcFields('New passcode', 'New passcode again') + msgEl + buttons('Change passcode'));
    $('lkCancel').onclick = closeSheet;
    $('lkDo').onclick = async () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      const r = resOf(await call(id => N.lockChange(id, a)));
      if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg); }
      renderBox(); toast('New passcode saved.');
    };
  }
  function newRecSheet() {
    const rec = genRec();
    sheet('<p><b>New recovery key.</b> The old key stops working.</p>' + recBlock(rec) + msgEl + buttons('Use the new key', ' disabled'));
    $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
    $('lkCancel').onclick = closeSheet;
    $('lkDo').onclick = () => { const r = parse(N.lockSetRecovery(rec)); if (!r.ok) return shMsg(r.msg); renderBox(); toast('New recovery key saved. The old one no longer works.'); };
  }
  function wipeSheet() {
    sheet('<p><b>Turn on the emergency wipe?</b> Whoever types "00" in front of your passcode on the lock screen (passcode 246810 → 00246810) wipes SR Physical Fitness on this phone instead of opening it: your data on this phone and its backup copies, the Nextcloud login, all settings, the fingerprint key and the app lock itself. Drinking reminders stop. The app then starts like a fresh install.</p>'
      + '<p>Not wiped: data already on your Nextcloud (it comes back once you set up the Nextcloud again).</p>'
      + '<p><b>Data that is only on this phone is gone for good.</b> Only the correct passcode after "00" wipes.</p>'
      + '<div class="field"><label for="lkOld">Your passcode, to confirm</label><input class="inp" id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl + buttons('Turn on'));
    $('lkCancel').onclick = closeSheet;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockWipeArm(true); renderBox(); toast('Emergency wipe on.');
    };
  }
  function offSheet() {
    sheet('<p><b>Turn off the app lock?</b> SR Physical Fitness then opens without a passcode. Your data is not changed.</p>'
      + '<div class="field"><label for="lkOld">Your passcode, to confirm</label><input class="inp" id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl + buttons('Turn off'));
    $('lkCancel').onclick = closeSheet;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockOff(); renderBox(); toast('App lock off.');
    };
  }

  PF.lock = { renderBox, showLock, genRec };
  if (/^#setup/.test(location.hash) && PF.rerender) PF.rerender();   // Settings was drawn before this file loaded
})();
