/* SR Shooting — app lock for the whole app (1.7.0, remark #30). Same design and texts as SR Field Kit 0.10.0 and
   SR_Comms 0.3.0, so all Stoic Ranger apps behave the same (Manuel 2026-12-26/27).
   Optional, off by default (Settings › App lock). This file only shows the screens; the device checks the passcode
   (Android: Lock.java / LockCore.java with the Keystore; Windows/Linux: windows/main.js; web app: native-web.js),
   counts wrong attempts and keeps the two copies of the lock key.
     - Own passcode (at least 6 characters, not starting with 00) opens the app: on every start and after the chosen
       time away from the app (at once, 30 s, 1 min, 5 min).
     - Fingerprint for everyday unlocking (Android). 1.8.0 (remark #31, Manuel 2026-12-27): the DEFAULT wherever the
       phone has a fingerprint set up, unless the user switches it off; the lock screen asks for it straight away and
       the passcode is the fallback (and needed once after a phone restart). A lock set up without fingerprint is
       asked once, on the next unlock ("Use fingerprint from now on?"); a "no" or "off" is kept and never overridden.
       Windows/Linux (1.8.0): Windows Hello or the Linux fingerprint reader, the same default (as SR Dashboard 0.3.0).
       The iPhone web app has no fingerprint unlock (passcode only).
     - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
       opens the app, then a new passcode.
     - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes SR Shooting on THIS device only
       (data, backups, sync state, the Nextcloud login, settings, the lock). Never Nextcloud, never a database.xlsx.
   The lock guards the app; it does not encrypt the data (decided 2026-12-27 for all apps, open to change).
   The page talks to window.SRNative.lock* (same calls on every platform); answers come through SRNativeCallback. */
'use strict';
(function () {
  const N = window.SRNative && window.SRNative.lockInfo ? window.SRNative : null;
  const SR = window.SR = window.SR || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parse = t => { try { return typeof t === 'string' ? JSON.parse(t) : (t || {}); } catch (e) { return {}; } };
  const info = () => { try { return N ? parse(N.lockInfo()) : {}; } catch (e) { return {}; } };
  const cbs = {}; let cbn = 0;
  const prevCb = window.SRNativeCallback;
  window.SRNativeCallback = (id, res) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = 'srlk-' + (++cbn); cbs[id] = res; fn(id); });
  const resOf = r => { const m = parse(r && r.msg); return Object.assign({ ok: !!(r && r.ok) }, m); };
  const device = (() => { try { const a = parse(N && window.SRNative.appInfo()); return a.android && a.android !== 'web app' ? 'phone' : (a.windows || a.linux ? 'computer' : 'device'); } catch (e) { return 'device'; } })();
  const bn = () => info().bioName || 'fingerprint';       // "Windows Hello" on Windows

  /** Recovery key: 24 characters from a 32-letter alphabet (no 0/O, 1/I), in groups of 4 (same as the other apps). */
  function genRec() { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(24); crypto.getRandomValues(r); let s = ''; for (let i = 0; i < 24; i++) { s += abc[r[i] % 32]; if (i % 4 === 3 && i < 23) s += '-'; } return s; }
  function pcProblem(a, b) {
    if (a.length < 6) return 'The passcode needs at least 6 characters.';
    if (/^00/.test(a)) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
    if (a.length > 64) return 'The passcode is too long (at most 64 characters).';
    if (a !== b) return 'The two passcodes are not the same.';
    return '';
  }
  const AFTER = [[0, 'At once'], [30, 'After 30 seconds'], [60, 'After 1 minute'], [300, 'After 5 minutes']];

  // ---------------------------------------------------------------- styles (the parts have different style sheets)
  const css = document.createElement('style');
  css.textContent = `
#srAppLock{position:fixed;inset:0;z-index:2147483000;overflow:auto;background:var(--bg,#fff);color:var(--fg,#111);font:16px/1.45 var(--f-body,system-ui,sans-serif);padding:max(28px,env(safe-area-inset-top)) 20px 28px}
#srAppLock .lkin{max-width:420px;margin:0 auto}
#srAppLock .lkhead{display:flex;flex-direction:column;align-items:center;gap:10px;margin:18px 0 22px;text-align:center}
#srAppLock .lkemb svg{width:84px;height:84px}
#srAppLock h2{font:700 22px/1.2 var(--f-disp,system-ui,sans-serif);letter-spacing:.04em;text-transform:uppercase;margin:0;border:0;padding:0}
#srAppLock label{display:block;font-weight:600;margin:14px 0 4px}
#srAppLock input{box-sizing:border-box;width:100%;font:inherit;font-size:18px;padding:10px 12px;border:1.5px solid var(--fg,#111);background:var(--card,#fff);color:var(--fg,#111);border-radius:0}
#srAppLock .mono,.srlk .mono{font-family:var(--f-mono,ui-monospace,monospace);letter-spacing:.06em}
#srAppLock .lkbtns,.srlk .lkbtns{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
#srAppLock .lkb,.srlk .lkb{appearance:none;border:1.5px solid var(--fg,#111);background:var(--card,#fff);color:var(--fg,#111);font:700 14px/1 var(--f-disp,system-ui,sans-serif);letter-spacing:.1em;text-transform:uppercase;padding:12px 14px;min-height:44px;border-radius:0;cursor:pointer}
#srAppLock .lkb.pri,.srlk .lkb.pri{background:var(--accent,#4b5320);border-color:var(--accent,#4b5320);color:var(--accent-ink,#fff)}
#srAppLock .lkb:disabled,.srlk .lkb:disabled{opacity:.45}
#srAppLock .lknote,.srlk .lknote{color:var(--muted,#555);font-size:14px;margin:10px 0 0}
#srAppLock .lkbad,.srlk .lkbad{color:var(--crit,#a3201a)}
#srAppLock .lklink{background:none;border:0;padding:0;color:var(--accent,#4b5320);text-decoration:underline;font:inherit;cursor:pointer}
.srlk .lkrec{font-family:var(--f-mono,ui-monospace,monospace);font-size:19px;font-weight:700;letter-spacing:.08em;padding:12px;border:1.5px dashed var(--fg,#111);text-align:center;margin:8px 0;word-break:break-all}
.srlk .lksheet{border:1.5px solid var(--hair,#ccc);padding:12px;margin-top:12px}
.srlk .lksheet label{display:block;font-weight:600;margin:10px 0 4px}
.srlk .lksheet label.lkchk,.srlk label.lkchk{display:flex;gap:8px;align-items:center;font-weight:600;margin:10px 0}
.srlk .lksheet input[type=password],.srlk .lksheet input[type=text]{box-sizing:border-box;width:100%;font:inherit;padding:10px 12px;border:1.5px solid var(--fg,#111);background:var(--card,#fff);color:var(--fg,#111);border-radius:0}
.srlk select{font:inherit;padding:8px;border:1.5px solid var(--fg,#111);background:var(--card,#fff);color:var(--fg,#111);width:100%}
#srLkToast{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483001;background:var(--fg,#111);color:var(--bg,#fff);padding:10px 16px;font:600 14px/1.3 var(--f-body,system-ui,sans-serif);max-width:90vw;display:none}`;
  document.head.appendChild(css);
  let tt = 0;
  function toast(t) {
    if (window.SRHome && SRHome.toast && !SR.isLocked()) { SRHome.toast(t); return; }
    let e = $('srLkToast'); if (!e) { e = document.createElement('div'); e.id = 'srLkToast'; e.setAttribute('role', 'status'); document.body.appendChild(e); }
    e.textContent = t; e.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => { e.style.display = 'none'; }, 2600);
  }

  // ---------------------------------------------------------------- lock screen
  let L = null, bioAsked = false, mode = '';   // mode: '' passcode | 'rk' recovery key
  function screen() {
    if (!L) { L = document.createElement('div'); L.id = 'srAppLock'; L.setAttribute('role', 'dialog'); L.setAttribute('aria-modal', 'true'); L.hidden = true; document.body.appendChild(L); }
    return L;
  }
  function showLock(msg) {
    if (!N || !document.body) return;
    const li = info();
    screen();
    if (!L.hidden && !msg && document.activeElement && L.contains(document.activeElement) && document.activeElement.value) return;
    L.hidden = false;
    document.documentElement.classList.add('srlocked');
    const head = '<div class="lkhead"><span class="lkemb" aria-hidden="true">' + (window.SR_EMBLEM || '') + '</span><h2>SR Shooting is locked</h2></div>';
    const m = '<p class="lknote lkbad" id="lkMsg" aria-live="polite">' + esc(msg || '') + '</p>';
    let h;
    if (li.newpc && li.open) {
      h = head + '<p>Recovery key accepted. Choose a new passcode now (at least 6 characters, not starting with 00).</p>'
        + '<label for="lkN1">New passcode</label><input id="lkN1" type="password" autocomplete="new-password">'
        + '<label for="lkN2">New passcode again</label><input id="lkN2" type="password" autocomplete="new-password">' + m
        + '<div class="lkbtns"><button type="button" class="lkb pri" id="lkNew">Save and open</button></div>';
      L.innerHTML = '<div class="lkin">' + h + '</div>';
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Saving …', true);
        const r = resOf(await call(id => N.lockChange(id, a)));
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Could not save the passcode.'); }
        afterUnlock();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      h = head + '<p>' + (li.blocked ? li.max + ' wrong passcodes in a row. SR Shooting now opens only with your recovery key, then you choose a new passcode.' : 'Open SR Shooting with your recovery key, then choose a new passcode.') + '</p>'
        + '<label for="lkRk">Recovery key</label><input id="lkRk" class="mono" type="text" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX">' + m
        + '<div class="lkbtns"><button type="button" class="lkb pri" id="lkRkGo">Open with recovery key</button>' + (li.blocked ? '' : '<button type="button" class="lkb" id="lkBack">Back to passcode</button>') + '</div>';
      L.innerHTML = '<div class="lkin">' + h + '</div>';
      $('lkRkGo').onclick = async () => {
        $('lkRkGo').disabled = true; say('Checking …', true);
        const r = resOf(await call(id => N.lockRecover(id, $('lkRk').value)));
        if (!r.ok) { $('lkRkGo').disabled = false; return say(r.msg || 'This recovery key does not fit.'); }
        mode = ''; showLock();
      };
      if ($('lkBack')) $('lkBack').onclick = () => { mode = ''; showLock(); };
      return;
    }
    h = head
      + '<form id="lkForm" autocomplete="off"><label for="lkPc">Passcode</label><input id="lkPc" type="password" autocomplete="current-password" enterkeyhint="go">' + m
      + '<div class="lkbtns"><button type="submit" class="lkb pri" id="lkGo">Unlock</button>' + (li.bioNow ? '<button type="button" class="lkb" id="lkBio">Use ' + bn() + '</button>' : '') + '</div></form>'
      + (li.bioOn && !li.bioNow && !li.blocked ? (device === 'phone' ? '<p class="lknote">After a phone restart the passcode is needed once, then the fingerprint works again.</p>' : '') : '')
      + '<p class="lknote"><button type="button" class="lklink" id="lkForgot">Forgot the passcode? Use the recovery key</button></p>';
    L.innerHTML = '<div class="lkin">' + h + '</div>';
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Checking …', true);
      const r = resOf(await call(id => N.lockTry(id, v, 1)));
      if (r.ok) return afterUnlock();
      if (r.blocked) return showLock();
      $('lkGo').disabled = false; $('lkPc').value = ''; $('lkPc').focus();
      const left = (r.max || 3) - (r.fails || 0);
      say(r.msg && !('fails' in r) ? r.msg : 'Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left, then only the recovery key opens the app.');
    };
    if ($('lkBio')) $('lkBio').onclick = bioUnlock;
    $('lkForgot').onclick = () => { mode = 'rk'; showLock(); };
    if (li.bioNow && !bioAsked) { bioAsked = true; if (document.visibilityState === 'visible') setTimeout(bioUnlock, 250); }
    else if (document.visibilityState === 'visible') setTimeout(() => { const p = $('lkPc'); if (p && !L.hidden) try { p.focus(); } catch (e) { } }, 60);
  }
  /** Open after the passcode. Fingerprint is the default (#31): if this phone has one, it is not on yet and the user
      never said no, ask once before going in; "No" is remembered (lockBioOff), "Use fingerprint" turns it on. */
  function afterUnlock() {
    const li = info();
    if (!li.bioAvail || li.bioOn || li.bioNo || !L) return SR.unlocked();
    L.innerHTML = '<div class="lkin"><div class="lkhead"><span class="lkemb" aria-hidden="true">' + (window.SR_EMBLEM || '') + '</span><h2>Use ' + esc(bn()) + ' from now on?</h2></div>'
      + '<p>Open SR Shooting with ' + (bn() === 'fingerprint' ? 'your fingerprint' : esc(bn())) + '; your passcode stays the fallback' + (device === 'phone' ? ' (and is needed once after a phone restart)' : '') + '. You can switch it off any time under Settings › App lock.</p>'
      + '<p class="lknote lkbad" id="lkMsg" aria-live="polite"></p>'
      + '<div class="lkbtns"><button type="button" class="lkb pri" id="lkBioYes">Use ' + esc(bn()) + '</button><button type="button" class="lkb" id="lkBioNo">No, passcode only</button></div></div>';
    $('lkBioYes').onclick = async () => {
      $('lkBioYes').disabled = true;
      const r = await call(id => N.lockBioOn(id));
      if (r.ok) { SR.unlocked(); toast(bn() + ' unlock on.'); return; }
      $('lkBioYes').disabled = false;
      if (r.msg !== 'cancelled') say(r.msg);
    };
    $('lkBioNo').onclick = () => { N.lockBioOff(); SR.unlocked(); toast('Only the passcode opens the app. ' + bn() + ': Settings › App lock.'); };
  }
  function say(t, plain) { const e = $('lkMsg'); if (e) { e.textContent = t; e.classList.toggle('lkbad', !plain); } }
  async function bioUnlock() {
    const r = await call(id => N.lockBioUnlock(id));
    if (r.ok) return SR.unlocked();
    if (r.msg === 'changed') return showLock('A fingerprint was added or removed on this phone, so fingerprint unlock turned itself off. Use your passcode; the app then offers the fingerprint again.');
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }

  /** Called by the device when the app locks (Android onStart, the PC after leaving the window, the web app itself). */
  SR.locked = () => {
    try { SR.flush && SR.flush(); } catch (e) { }
    bioAsked = false; mode = ''; showLock();
  };
  SR.unlocked = () => {
    if (L) { L.hidden = true; L.innerHTML = ''; }
    mode = '';
    document.documentElement.classList.remove('srlocked');
    renderBox();
  };
  SR.isLocked = () => !!(L && !L.hidden);
  SR.lockInfo = info;

  // Back on the lock screen: never into the app; a second Back within 2 s closes it (Android standard, Manuel 2026-11-06)
  const back0 = SR.back; let backAt = 0;
  SR.back = () => {
    if (SR.isLocked()) {
      if (mode === 'rk' && !info().blocked) { mode = ''; showLock(); return true; }
      if (Date.now() - backAt < 2000) { backAt = 0; return false; }
      backAt = Date.now(); toast('Press back again to close'); return true;
    }
    const s = $('lkSheet'); if (s && s.innerHTML) { renderBox(); return true; }
    return back0 ? back0() : false;
  };
  // back in the app: the fingerprint prompt comes up by itself once per lock
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !N) return;
    const li = info(); if (!li.locked) return;
    if (!L || L.hidden) showLock(); else if (!bioAsked && mode === '' && li.bioNow) { bioAsked = true; setTimeout(bioUnlock, 250); }
  });

  // ---------------------------------------------------------------- Settings › App lock
  function renderBox() {
    const B = $('lockBox');
    if (!B) return;
    B.classList.add('srlk');
    if (!N) { B.innerHTML = '<p class="note">The app lock is not available here.</p>'; return; }
    const li = info();
    const web = !!(window.SR_WEB);
    if (!li.set) {
      B.innerHTML = '<p class="note">Off. When on, your own passcode opens SR Shooting on every start and after the time you choose away from the app.'
        + (li.bioAvail ? ' ' + bn() + ' is used for everyday unlocking (can be switched off).' : '') + ' It only applies to this app on this ' + device + '. It keeps the app closed; it does not encrypt your data.'
        + (web ? ' The web app\'s one-time password stays as it is: it is asked once per device, the app lock on every start.' : '') + '</p>'
        + '<div class="lkbtns"><button type="button" class="lkb" id="lkOn">Turn on app lock</button></div><div id="lkSheet"></div>';
      $('lkOn').onclick = setupSheet;
      return;
    }
    const sel = AFTER.map(a => '<option value="' + a[0] + '"' + (a[0] === li.after ? ' selected' : '') + '>' + a[1] + '</option>').join('');
    B.innerHTML = '<p class="note">On. 3 wrong passcodes in a row: only the recovery key opens the app.</p>'
      + '<label class="fld"><span>Lock after leaving the app</span><select id="lkAfter">' + sel + '</select></label>'
      + (li.bioAvail ? '<label class="lkchk"><input type="checkbox" id="lkBioSw"' + (li.bioOn ? ' checked' : '') + '> Unlock with ' + esc(bn()) + ' (passcode as fallback)</label>'
        : device === 'phone' ? '<p class="note">Fingerprint unlock needs a fingerprint and a screen lock set up on this phone.</p>' : '')
      + '<label class="lkchk"><input type="checkbox" id="lkWipeSw"' + (li.wipe ? ' checked' : '') + '> Emergency wipe with "00"</label>'
      + '<p class="note">' + (li.wipe ? '"00" typed in front of your passcode on the lock screen wipes SR Shooting on this ' + device + '.' : 'Off.') + '</p>'
      + '<div class="lkbtns"><button type="button" class="lkb" id="lkNowB">Lock now</button><button type="button" class="lkb" id="lkChg">Change passcode</button><button type="button" class="lkb" id="lkRkNew">New recovery key</button><button type="button" class="lkb" id="lkOffB">Turn off</button></div>'
      + '<div id="lkSheet"></div><p class="note" id="lkSetMsg" aria-live="polite"></p>';
    $('lkAfter').onchange = () => { N.lockAfter(+$('lkAfter').value); toast('Saved'); };
    if ($('lkBioSw')) $('lkBioSw').onchange = async () => {
      if (!$('lkBioSw').checked) { N.lockBioOff(); toast(bn() + ' off: only the passcode opens the app.'); return renderBox(); }
      const r = await call(id => N.lockBioOn(id));
      renderBox();
      if (!r.ok && r.msg !== 'cancelled') setMsg(r.msg);
      if (r.ok) toast(bn() + ' unlock on.');
    };
    $('lkWipeSw').onchange = () => { if (!$('lkWipeSw').checked) { N.lockWipeArm(false); toast('Emergency wipe off.'); return renderBox(); } $('lkWipeSw').checked = false; wipeSheet(); };
    $('lkNowB').onclick = () => N.lockNow();
    $('lkChg').onclick = changeSheet;
    $('lkRkNew').onclick = newRecSheet;
    $('lkOffB').onclick = offSheet;
  }
  const setMsg = t => { const e = $('lkSetMsg'); if (e) e.textContent = t || ''; };
  const sheet = html => { const s = $('lkSheet'); s.innerHTML = '<div class="lksheet">' + html + '</div>'; try { s.scrollIntoView({ block: 'nearest' }); } catch (e) { } return s; };
  const msgEl = '<p class="lknote lkbad" id="lkShMsg" aria-live="polite"></p>';
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('lkbad', !plain); } };
  const pwField = (id, label, ac) => '<label for="' + id + '">' + label + '</label><input id="' + id + '" type="password" autocomplete="' + ac + '">';
  const pcFields = (a, b) => pwField('lkA', a, 'new-password') + pwField('lkB', b, 'new-password');
  const btns = (go, goLabel) => '<div class="lkbtns"><button type="button" class="lkb pri" id="lkDo"' + (go ? '' : ' disabled') + '>' + goLabel + '</button><button type="button" class="lkb" id="lkCancel">Cancel</button></div>';
  const recBlock = rec => '<p>Your recovery key. If you forget the passcode (or after 3 wrong ones) this key is the only way back in. Write it on paper and keep it away from the ' + device + '.</p><div class="lkrec" id="lkRec">' + esc(rec) + '</div><label class="lkchk"><input type="checkbox" id="lkRecOk"> I wrote the key down</label>';
  async function checkPc(v) {   // confirm with the passcode (no wipe here); a 3rd wrong one locks the app
    const r = resOf(await call(id => N.lockTry(id, v, 0)));
    if (r.ok) return true;
    if (r.blocked) return false;
    const left = (r.max || 3) - (r.fails || 0);
    shMsg('Wrong passcode. ' + left + (left === 1 ? ' try' : ' tries') + ' left.');
    return false;
  }

  function setupSheet() {
    const bio = info().bioAvail;
    sheet('<p><b>Choose a passcode</b> (at least 6 characters, digits or letters, not starting with 00).</p>' + pcFields('Passcode', 'Passcode again')
      + (bio ? '<label class="lkchk"><input type="checkbox" id="lkBioSet" checked> Unlock with ' + esc(bn()) + ' (passcode as fallback)</label>' : '') + msgEl
      + '<div class="lkbtns"><button type="button" class="lkb pri" id="lkNext">Next</button><button type="button" class="lkb" id="lkCancel">Cancel</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkNext').onclick = () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      const useBio = bio && $('lkBioSet').checked;
      const rec = genRec();
      sheet(recBlock(rec) + msgEl + btns(false, 'Turn on app lock'));
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkCancel').onclick = renderBox;
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Turning on …', true);
        const r = resOf(await call(id => N.lockSetup(id, a, rec)));
        if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg || 'Could not turn on the app lock.'); }
        if (bio && !useBio) N.lockBioOff();                          // unticked: passcode only, kept as the user's choice
        if (useBio) {                                                 // one fingerprint touch turns it on (default, #31)
          const b = await call(id => N.lockBioOn(id));
          renderBox();
          if (b.ok) return toast('App lock on, with ' + bn() + '.');
          if (b.msg === 'cancelled') N.lockBioOff();
          renderBox(); setMsg((b.msg === 'cancelled' ? bn() + ' not set up: only the passcode opens the app. ' : (b.msg || '') + ' ') + 'You can turn ' + bn() + ' unlock on above.');
          return toast('App lock on.');
        }
        renderBox(); toast('App lock on.');
      };
    };
  }
  function changeSheet() {
    sheet(pwField('lkOld', 'Current passcode', 'current-password') + pcFields('New passcode', 'New passcode again') + msgEl + btns(true, 'Change passcode'));
    $('lkCancel').onclick = renderBox;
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
    sheet('<p><b>New recovery key.</b> The old key stops working.</p>' + recBlock(rec) + msgEl + btns(false, 'Use the new key'));
    $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true;
      const r = N.lockNewRecovery ? resOf(await call(id => N.lockNewRecovery(id, rec))) : parse(N.lockSetRecovery(rec));
      if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg); }
      renderBox(); toast('New recovery key saved. The old one no longer works.');
    };
  }
  function wipeSheet() {
    sheet('<p><b>Turn on the emergency wipe?</b> Whoever types "00" in front of your passcode on the lock screen (passcode 246810 → 00246810) wipes SR Shooting on this ' + device + ' instead of opening it: your data on this ' + device + ' and its backup copies, the sync state, the link to a database.xlsx, the Nextcloud login, the Claude API key, all settings and the app lock itself. The app then starts like a fresh install.</p>'
      + '<p>Not wiped: data already on your Nextcloud (it comes back once you set up the Nextcloud again), the database.xlsx file itself (on a PC or a shared drive), backups you saved yourself, and the other Stoic Ranger apps.</p>'
      + '<p><b>Data that is only on this ' + device + ' is gone for good.</b> Only the correct passcode after "00" wipes.</p>'
      + pwField('lkOld', 'Your passcode, to confirm', 'current-password') + msgEl + btns(true, 'Turn on'));
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockWipeArm(true); renderBox(); toast('Emergency wipe on.');
    };
  }
  function offSheet() {
    sheet('<p><b>Turn off the app lock?</b> SR Shooting then opens without a passcode. Your data is not changed.</p>'
      + pwField('lkOld', 'Your passcode, to confirm', 'current-password') + msgEl + btns(true, 'Turn off'));
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Checking …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockOff(); renderBox(); toast('App lock off.');
    };
  }

  /** The PC found Windows Hello / the fingerprint reader a moment after the start: ask for it now (#31). */
  const bioReady = () => { renderBox(); if (SR.isLocked() && mode === '') { const li = info(); if (li.bioNow && !bioAsked && document.visibilityState === 'visible') { bioAsked = true; showLock(); setTimeout(bioUnlock, 250); } else showLock(); } };
  window.SRLock = { renderBox, showLock, genRec, toast, bioReady };
  const start = () => { if (N && info().locked) showLock(); renderBox(); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
