/* SR GunSafe — app lock for the whole app (0.2.0, remark #12). Same design and code as SR GunSafe 0.10.0 and
   SR_Comms 0.3.0, so all Stoic Ranger apps behave the same.
   Optional, off by default (Settings › App lock). The page only shows the screens; Java (Lock.java / LockCore.java)
   checks the passcode (PBKDF2, 600,000 rounds), counts wrong attempts and keeps the key copies in the Android Keystore.
     - Own passcode (at least 6 characters, not starting with 00) opens the app: on every start and after the chosen
       time in the background (at once, 30 s, 1 min, 5 min).
     - Fingerprint for everyday unlocking (can be switched off); after a phone restart the passcode is needed once.
     - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
       opens the app, then a new passcode.
     - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes SR GunSafe on this phone (data,
       backups, Nextcloud login, settings, fingerprint key); data on Nextcloud stays.
   The lock guards the app; it does not encrypt db.json (as in Field Kit 0.10.0, open to change). database.xlsx on
   Nextcloud and the PC stays plain Excel (rule 10).
   Loaded after js/sync.js (it chains GSNativeCallback). The settings dialogs are overlays: phone Back closes them
   first and a re-drawn Settings page does not lose what was typed.
   Works in the Android app only (window.GSNative.lockInfo); in a browser the section says so. */
'use strict';
(function () {
  const N = window.GSNative && window.GSNative.lockInfo ? window.GSNative : null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parse = t => { try { return JSON.parse(t); } catch (e) { return {}; } };
  const info = () => N ? parse(N.lockInfo()) : {};
  const GS = window.GS = window.GS || {};
  const cbs = {}; let cbn = 0;
  const prevCb = window.GSNativeCallback;
  window.GSNativeCallback = (id, res) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = 'lk-' + (++cbn); cbs[id] = res; fn(id); });
  const resOf = r => { const m = parse(r && r.msg); return Object.assign({ ok: !!(r && r.ok) }, m); };

  /** Recovery key: 24 characters from a 32-letter alphabet (no 0/O, 1/I), in groups of 4 (same look as in SR Field Kit). */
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
  const L = $('lockScr');
  let bioAsked = false, mode = '';   // mode: '' passcode | 'rk' recovery key
  function showLock(msg) {
    if (!L) return;
    const li = info();
    if (!L.hidden && !msg && document.activeElement && L.contains(document.activeElement) && document.activeElement.value) return;
    L.hidden = false;
    document.documentElement.classList.add('gslocked');
    const head = '<div class="lkhead"><span class="lkemb" aria-hidden="true">' + (window.SR_EMBLEM || '') + '</span><h2>SR GunSafe is locked</h2></div>';
    const m = msg ? '<p class="note bad" id="lkMsg" aria-live="polite">' + esc(msg) + '</p>' : '<p class="note bad" id="lkMsg" aria-live="polite"></p>';
    if (li.newpc && li.open) {
      L.innerHTML = head + '<p class="lede">Recovery key accepted. Choose a new passcode now (at least 6 characters, not starting with 00).</p>'
        + '<div class="field"><label for="lkN1">New passcode</label><input id="lkN1" type="password" autocomplete="new-password"></div>'
        + '<div class="field"><label for="lkN2">New passcode again</label><input id="lkN2" type="password" autocomplete="new-password"></div>' + m
        + '<div class="actions start"><button type="button" class="button" id="lkNew">Save and open</button></div>';
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Saving …', true);
        const r = resOf(await call(id => N.lockChange(id, a)));
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Could not save the passcode.'); }
        GS.unlocked();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      L.innerHTML = head + '<p class="lede">' + (li.blocked ? li.max + ' wrong passcodes in a row. SR GunSafe now opens only with your recovery key, then you choose a new passcode.' : 'Open SR GunSafe with your recovery key, then choose a new passcode.') + '</p>'
        + '<div class="field"><label for="lkRk">Recovery key</label><input id="lkRk" class="mono" type="text" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></div>' + m
        + '<div class="actions start"><button type="button" class="button" id="lkRkGo">Open with recovery key</button>' + (li.blocked ? '' : '<button type="button" class="button ghost" id="lkBack">Back to passcode</button>') + '</div>';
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
      + '<form id="lkForm" autocomplete="off"><div class="field"><label for="lkPc">Passcode</label><input id="lkPc" type="password" autocomplete="current-password" enterkeyhint="go"></div>' + m
      + '<div class="actions start"><button type="submit" class="button" id="lkGo">Unlock</button>' + (li.bioNow ? '<button type="button" class="button ghost" id="lkBio">Use fingerprint</button>' : '') + '</div></form>'
      + (li.bioOn && !li.bioNow ? '<p class="note">After a phone restart the passcode is needed once, then the fingerprint works again.</p>' : '')
      + '<p class="note"><button type="button" class="linkbtn" id="lkForgot">Forgot the passcode? Use the recovery key</button></p>';
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Checking …', true);
      const r = resOf(await call(id => N.lockTry(id, v, 1)));
      if (r.ok) return GS.unlocked();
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
    if (r.ok) return GS.unlocked();
    if (r.msg === 'changed') return showLock('A fingerprint was added or removed on this phone, so fingerprint unlock turned itself off. Use your passcode, then turn it on again under ⋯ › App lock.');
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }

  GS.locked = () => {
    closeSheet();
    for (let i = 0; i < 5 && typeof GS.overlay === 'function'; i++) { const f = GS.overlay; GS.overlay = null; try { f(); } catch (e) { } }
    bioAsked = false; mode = ''; showLock();
  };
  GS.unlocked = () => {
    if (!L) return;
    L.hidden = true; L.innerHTML = ''; mode = '';
    document.documentElement.classList.remove('gslocked');
    if (onSettings()) renderBox();
    setTimeout(offerBio, 300);
  };
  /* 0.3.0 (remark #14): fingerprint is the default unlock. A lock set up without it (0.2.x, or the prompt was
     cancelled) is offered it once after an unlock; "Not now" or switching it off is kept for good. */
  function offerBio() {
    if (!N || GS.isLocked() || ov) return;
    const li = info();
    if (!li.set || !li.open || li.newpc || !li.bioAvail || li.bioOn || li.bioAsked) return;
    sheet('<p><b>Use your fingerprint from now on?</b> SR GunSafe then asks for your fingerprint straight away when it is locked; the passcode stays as the fallback and is needed once after a phone restart. You can switch it off under Settings › App lock.</p>' + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkBioYes">Use fingerprint</button><button type="button" class="button ghost" id="lkBioNo">Not now</button></div>');
    GS.overlay = ovBack = () => { N.lockBioNo(); closeSheet(); };
    $('lkBioNo').onclick = () => { N.lockBioNo(); closeSheet(); if (onSettings()) drawBox(); GS.toast('Only the passcode opens the app. Fingerprint can be turned on under Settings › App lock.'); };
    $('lkBioYes').onclick = async () => {
      $('lkBioYes').disabled = true;
      const r = await call(id => N.lockBioOn(id));
      if (!r.ok && r.msg !== 'cancelled') { $('lkBioYes').disabled = false; return shMsg(r.msg); }
      if (!r.ok) N.lockBioNo();
      closeSheet(); if (onSettings()) drawBox();
      GS.toast(r.ok ? 'Fingerprint unlock on.' : 'Fingerprint not turned on. You can turn it on under Settings › App lock.');
    };
  }
  GS.isLocked = () => !!(L && !L.hidden);
  // back in the app: the fingerprint prompt comes up by itself once per lock (GS.resume is taken by app.js)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !N || !info().locked) return;
    if (L.hidden) showLock(); else if (!bioAsked && mode === '' && info().bioNow) { bioAsked = true; setTimeout(bioUnlock, 250); }
  });
  if (N && info().locked) showLock();

  // ---------------------------------------------------------------- Settings › App lock
  const onSettings = () => /^#settings/.test(location.hash || '');
  function renderBox() { closeSheet(); drawBox(); }
  function drawBox() {      // Settings drawn again (sync state …): an open dialog stays
    const B = $('lockBox');
    const bl0 = $('hLock'); if (bl0) bl0.hidden = !(N && info().set);
    if (!B) return;
    const bl = $('hLock');
    if (!N) { B.innerHTML = '<p class="note">The app lock works in the Android app.</p>'; if (bl) bl.hidden = true; return; }
    const li = info();
    if (bl) bl.hidden = !li.set;
    if (!li.set) {
      B.innerHTML = '<p class="note">Off. When on, your own passcode opens SR GunSafe on every start and after the time you choose in the background. Fingerprint can be used for everyday unlocking. It only applies to this app on this phone; database.xlsx on Nextcloud or the PC stays a normal Excel file.</p>'
        + '<div class="actions one"><button type="button" class="button ghost" id="lkOn">Turn on app lock</button></div><p class="note" id="lkSetMsg" aria-live="polite"></p>';
      $('lkOn').onclick = setupSheet;
      return;
    }
    const sel = AFTER.map(a => '<option value="' + a[0] + '"' + (a[0] === li.after ? ' selected' : '') + '>' + a[1] + '</option>').join('');
    B.innerHTML = '<p class="note">On. 3 wrong passcodes in a row: only the recovery key opens the app.</p>'
      + '<div class="field"><label for="lkAfter">Lock after leaving the app</label><select id="lkAfter">' + sel + '</select></div>'
      + (li.bioAvail ? '<label class="check setrow"><input type="checkbox" id="lkBioSw"' + (li.bioOn ? ' checked' : '') + '> Unlock with fingerprint</label>' : '<p class="note">Fingerprint unlock needs a fingerprint and a screen lock set up on this phone.</p>')
      + '<label class="check setrow"><input type="checkbox" id="lkWipeSw"' + (li.wipe ? ' checked' : '') + '> Emergency wipe with "00"</label>'
      + '<p class="note">' + (li.wipe ? '"00" typed in front of your passcode on the lock screen wipes SR GunSafe on this phone.' : 'Off.') + '</p>'
      + '<div class="actions start"><button type="button" class="button ghost" id="lkNowB">Lock now</button><button type="button" class="button ghost" id="lkChg">Change passcode</button><button type="button" class="button ghost" id="lkRkNew">New recovery key</button><button type="button" class="button ghost" id="lkOffB">Turn off</button></div>'
      + '<p class="note" id="lkSetMsg" aria-live="polite"></p>';
    $('lkAfter').onchange = () => { N.lockAfter(+$('lkAfter').value); GS.toast('Saved'); };
    if ($('lkBioSw')) $('lkBioSw').onchange = async () => {
      if (!$('lkBioSw').checked) { N.lockBioOff(); GS.toast('Fingerprint off: only the passcode opens the app.'); return renderBox(); }
      const r = await call(id => N.lockBioOn(id));
      if (!r.ok && r.msg !== 'cancelled') setMsg(r.msg);
      renderBox(); if (r.ok) GS.toast('Fingerprint unlock on.');
    };
    $('lkWipeSw').onchange = () => { if (!$('lkWipeSw').checked) { N.lockWipeArm(false); GS.toast('Emergency wipe off.'); return renderBox(); } $('lkWipeSw').checked = false; wipeSheet(); };
    $('lkNowB').onclick = () => N.lockNow();
    $('lkChg').onclick = changeSheet;
    $('lkRkNew').onclick = newRecSheet;
    $('lkOffB').onclick = offSheet;
  }
  const setMsg = t => { const e = $('lkSetMsg'); if (e) e.textContent = t || ''; };
  // dialogs as overlays (as GunSafe's confirm sheet): Back closes them first (GS.overlay), a re-render keeps them
  let ov = null;
  let ovBack = null;      // Back handler of a sheet that does more than close (offerBio)
  function closeSheet() { if (!ov) return; ov.remove(); ov = null; if (GS.overlay === closeSheet || (ovBack && GS.overlay === ovBack)) GS.overlay = null; ovBack = null; }
  const sheet = html => {
    if (!ov) { ov = document.createElement('div'); ov.className = 'overlay lkov'; ov.innerHTML = '<div class="sheet" role="dialog" aria-modal="true" aria-label="App lock"></div>'; document.body.appendChild(ov); }
    ov.firstChild.innerHTML = '<h3>App lock</h3>' + html;
    GS.overlay = closeSheet;
    const f = ov.querySelector('input'); if (f) setTimeout(() => { try { f.focus(); } catch (e) { } }, 50);
    return ov;
  };
  const msgEl = '<p class="note bad" id="lkShMsg" aria-live="polite"></p>';
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('bad', !plain); } };
  const pcFields = (a, b) => '<div class="field"><label for="lkA">' + a + '</label><input id="lkA" type="password" autocomplete="new-password"></div><div class="field"><label for="lkB">' + b + '</label><input id="lkB" type="password" autocomplete="new-password"></div>';
  const recBlock = rec => '<p>Your recovery key. If you forget the passcode (or after 3 wrong ones) this key is the only way back in. Write it on paper and keep it away from the phone.</p><div class="vtrec mono" id="lkRec">' + esc(rec) + '</div><label class="check setrow"><input type="checkbox" id="lkRecOk"> I wrote the key down</label>';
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
      + '<div class="actions start"><button type="button" class="button" id="lkNext">Next</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkNext').onclick = () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      const rec = genRec();
      const bioAv = info().bioAvail;
      sheet(recBlock(rec) + (bioAv ? '<label class="check setrow"><input type="checkbox" id="lkBioDef" checked> Unlock with fingerprint (passcode as fallback)</label>' : '') + msgEl + '<div class="actions start"><button type="button" class="button" id="lkDo" disabled>Turn on app lock</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkCancel').onclick = renderBox;
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Turning on …', true);
        const r = resOf(await call(id => N.lockSetup(id, a, rec)));
        if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg || 'Could not turn on the app lock.'); }
        // 0.3.0 (remark #14): fingerprint on in the same step, one fingerprint confirmation; unticked = passcode only
        const wantBio = bioAv && $('lkBioDef') && $('lkBioDef').checked;
        if (!wantBio) { if (bioAv) N.lockBioNo(); renderBox(); return GS.toast('App lock on.'); }
        shMsg('Touch the sensor to confirm your fingerprint …', true);
        const b = await call(id => N.lockBioOn(id));
        if (!b.ok) N.lockBioNo();
        renderBox();
        GS.toast(b.ok ? 'App lock on, fingerprint unlock on.' : 'App lock on. Fingerprint not turned on.');
        if (!b.ok) setMsg(b.msg === 'cancelled' ? 'Fingerprint unlock is off. Turn it on above whenever you like.' : b.msg);
      };
    };
  }
  function changeSheet() {
    sheet('<div class="field"><label for="lkOld">Current passcode</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + pcFields('New passcode', 'New passcode again') + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Change passcode</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      const r = resOf(await call(id => N.lockChange(id, a)));
      if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg); }
      renderBox(); GS.toast('New passcode saved.');
    };
  }
  function newRecSheet() {
    const rec = genRec();
    sheet('<p><b>New recovery key.</b> The old key stops working.</p>' + recBlock(rec) + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo" disabled>Use the new key</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
    $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = () => { const r = parse(N.lockSetRecovery(rec)); if (!r.ok) return shMsg(r.msg); renderBox(); GS.toast('New recovery key saved. The old one no longer works.'); };
  }
  function wipeSheet() {
    sheet('<p><b>Turn on the emergency wipe?</b> Whoever types "00" in front of your passcode on the lock screen (passcode 246810 → 00246810) wipes SR GunSafe on this phone instead of opening it: your guns, service log and ammo stock on this phone and its backup copies, the Nextcloud login, the link with SR Shooting, all settings, the fingerprint key and the app lock itself. The app then starts like a fresh install.</p>'
      + '<p>Not wiped: data already on your Nextcloud (it comes back once you set up the Nextcloud again) and SR Shooting\'s own data.</p>'
      + '<p><b>Data that is only on this phone is gone for good.</b> Only the correct passcode after "00" wipes.</p>'
      + '<div class="field"><label for="lkOld">Your passcode, to confirm</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Turn on</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockWipeArm(true); renderBox(); GS.toast('Emergency wipe on.');
    };
  }
  function offSheet() {
    sheet('<p><b>Turn off the app lock?</b> SR GunSafe then opens without a passcode. Your data is not changed.</p>'
      + '<div class="field"><label for="lkOld">Your passcode, to confirm</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Turn off</button><button type="button" class="button ghost" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockOff(); renderBox(); GS.toast('App lock off.');
    };
  }

  GS.lockBox = drawBox;          // app.js calls it after drawing Settings
  const hl = $('hLock'); if (hl) hl.onclick = () => { if (N) N.lockNow(); };
  renderBox();
  window.__lock = { renderBox, showLock, genRec };
})();
