/* SR Dashboard — app lock screens (0.3.0, remark #11). Same design as SR_Comms 0.3.0 and SR Field Kit 0.10.0.
   Optional, off by default (Settings › App lock). This page only shows the screens; the native side (applock.js,
   lockcore.js) checks the passcode (PBKDF2, 600,000 rounds), counts wrong attempts and keeps the key copies.
   While locked the native side gives the page no file and no settings; js/app.js starts only after unlocking.
   Without the desktop app (a plain browser) there is no lock and Settings says so. */
'use strict';
(function () {
  const N = window.SRDN && window.SRDN.lockInfo ? window.SRDN : null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const info = () => { try { return N ? N.lockInfo() || {} : {}; } catch (e) { return {}; } };
  const call = (m, ...a) => N.lock(m, ...a).then(r => r || { ok: false, msg: 'No answer.' }, e => ({ ok: false, msg: String(e && e.message || e) }));
  const AFTER = [[1, '1 minute'], [5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes']];
  const toast = t => { let el = document.querySelector('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = t; clearTimeout(toast.t); toast.t = setTimeout(() => el.remove(), 3000); };
  function pcProblem(a, b) {
    if (a.length < 6) return 'The passcode needs at least 6 characters.';
    if (/^00/.test(a)) return "The passcode can't start with 00 (that is kept for the emergency wipe).";
    if (a.length > 64) return 'The passcode is too long (at most 64 characters).';
    if (a !== b) return 'The two passcodes are not the same.';
    return '';
  }
  let onOpen = [], L = null, mode = '', bioAsked = false, bioChecking = false;

  // ---------------------------------------------------------------- lock screen
  function ensureScreen() {
    if (L) return L;
    L = document.createElement('div'); L.id = 'lockScr'; L.className = 'lockscr'; L.setAttribute('role', 'dialog'); L.setAttribute('aria-modal', 'true'); L.setAttribute('aria-label', 'Stoic Ranger Dashboard is locked');
    document.body.appendChild(L);
    return L;
  }
  function showLock(msg) {
    const li = info(); ensureScreen();
    document.documentElement.classList.add('srdlocked');
    const head = `<div class="lkhead"><span class="lkemb" aria-hidden="true">${window.SR_EMBLEM || ''}</span><h2>Stoic Ranger Dashboard is locked</h2></div>`;
    const m = `<p class="lkmsg" id="lkMsg" aria-live="polite">${esc(msg || '')}</p>`;
    if (li.newpc) {
      L.innerHTML = `<div class="lkcard">${head}<p>Recovery key accepted. Choose a new passcode now (at least 6 characters, not starting with 00).</p>
        <label class="lkf">New passcode<input id="lkN1" type="password" autocomplete="new-password"></label>
        <label class="lkf">New passcode again<input id="lkN2" type="password" autocomplete="new-password"></label>${m}
        <div class="lkact"><button class="btn primary" id="lkNew">Save and open</button></div></div>`;
      $('lkN1').focus();
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Saving …', true);
        const r = await call('change', '', a);
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Could not save the passcode.'); }
        opened();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      L.innerHTML = `<div class="lkcard">${head}<p>${li.blocked ? `${li.max} wrong passcodes in a row. The dashboard now opens only with your recovery key, then you choose a new passcode.` : 'Open the dashboard with your recovery key, then choose a new passcode.'}</p>
        <form id="lkRkForm" autocomplete="off"><label class="lkf">Recovery key<input id="lkRk" class="mono" type="text" spellcheck="false" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label>${m}
        <div class="lkact"><button type="submit" class="btn primary" id="lkRkGo">Open with recovery key</button>${li.blocked ? '' : '<button type="button" class="btn" id="lkBack">Back to passcode</button>'}</div></form></div>`;
      $('lkRk').focus();
      $('lkRkForm').onsubmit = async e => {
        e.preventDefault();
        $('lkRkGo').disabled = true; say('Checking …', true);
        const r = await call('recover', $('lkRk').value);
        if (!r.ok) { $('lkRkGo').disabled = false; return say(r.msg || 'This recovery key does not fit.'); }
        mode = ''; showLock();
      };
      if ($('lkBack')) $('lkBack').onclick = () => { mode = ''; showLock(); };
      return;
    }
    L.innerHTML = `<div class="lkcard">${head}
      <form id="lkForm" autocomplete="off"><label class="lkf">Passcode<input id="lkPc" type="password" autocomplete="current-password"></label>${m}
      <div class="lkact"><button type="submit" class="btn primary" id="lkGo">Unlock</button>${li.bioOn ? `<button type="button" class="btn" id="lkBio">Use ${esc(li.bioName)}</button>` : ''}</div></form>
      <p class="small"><button type="button" class="linkbtn" id="lkForgot">Forgot the passcode? Use the recovery key</button></p></div>`;
    $('lkPc').focus();
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Checking …', true);
      const r = await call('try', v, true);
      if (r.ok && r.msg === 'wiped') return;          // the native side reloads the page as a fresh start
      if (r.ok) return opened();
      if (r.blocked) return showLock();
      $('lkGo').disabled = false; $('lkPc').value = ''; $('lkPc').focus();
      const left = (r.max || 3) - (r.fails || 0);
      say(`Wrong passcode. ${left} ${left === 1 ? 'try' : 'tries'} left, then only the recovery key opens the dashboard.`);
    };
    if ($('lkBio')) $('lkBio').onclick = bioUnlock;
    $('lkForgot').onclick = () => { mode = 'rk'; showLock(); };
    // #12: Windows Hello / fingerprint is asked straight away (default), the passcode stays the fallback
    if (li.bioOn && !bioAsked && document.hasFocus()) { bioAsked = true; setTimeout(bioUnlock, 300); }
    else if (!li.bioChecked && !li.bioOff && !bioChecking) { bioChecking = true; call('bioCheck').then(n => { bioChecking = false; if (L && mode === '' && $('lkPc') && !$('lkPc').value && n && n.bioOn) showLock(); }); }
  }
  function say(t, plain) { const e = $('lkMsg'); if (e) { e.textContent = t; e.classList.toggle('plain', !!plain); } }
  async function bioUnlock() {
    const b = $('lkBio'); if (b) b.disabled = true;
    const r = await call('bioUnlock');
    if (b && document.body.contains(b)) b.disabled = false;
    if (r.ok) return opened();
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }
  function opened() {
    if (L) { L.remove(); L = null; }
    document.documentElement.classList.remove('srdlocked');
    mode = ''; bioAsked = false;
    const f = onOpen; onOpen = []; f.forEach(fn => { try { fn(); } catch (e) { console.error(e); } });
  }

  // ---------------------------------------------------------------- Settings › App lock
  const box = document.createElement('section'); box.className = 'panel'; box.id = 'lockPanel';
  let sheetHtml = '';
  function renderBox() {
    const li = info();
    const tb = $('lockBtn'); if (tb) tb.hidden = !li.set;
    let h = '<header><h3>App lock</h3></header>';
    if (!N) { box.innerHTML = h + '<div class="small muted">The app lock works in the installed dashboard (Windows and Linux).</div>'; return; }
    const bn = esc(li.bioName || 'fingerprint');
    if (!li.set) {
      h += `<div class="small muted">Off. When on, your own passcode opens the dashboard on every start, after the time without use you choose, and when the PC's screen locks or the PC goes to sleep. ${bn} is used by default where the PC has it (can be switched off). It applies to the dashboard on this PC only and does not change database.xlsx: whoever can use this PC account can still open that file in ${li.platform === 'linux' ? 'LibreOffice' : 'Excel'}.</div>`
        + (sheetHtml ? '' : '<div><button class="btn" id="lkOn">Turn on app lock</button></div>');
    } else {
      const sel = AFTER.map(a => `<option value="${a[0]}"${a[0] === li.after ? ' selected' : ''}>${a[1]}</option>`).join('');
      h += `<div class="small muted">On. 3 wrong passcodes in a row: only the recovery key opens the dashboard.${li.keyStore ? '' : ' This PC has no key store for the lock (no keyring), so the lock file is protected only by the passcode.'}</div>
        <div class="set-row"><span class="lab"><b>Lock after</b><span class="small muted">this long without use of keyboard or mouse. Also when the screen locks, the PC sleeps, and with Ctrl+L.</span></span><select id="lkAfter">${sel}</select></div>
        <div class="set-row"><span class="lab"><b>Unlock with ${bn}</b><span class="small muted">${li.bioAvail ? 'On by default: asked first on the lock screen. The passcode always works too.' : li.platform === 'linux' ? 'Needs a fingerprint reader with a finger enrolled (fprintd).' : 'Needs Windows Hello set up on this PC (Windows Settings › Accounts › Sign-in options).'}</span></span><label class="check"><input type="checkbox" id="lkBioSw"${li.bioOn ? ' checked' : ''}${li.bioAvail ? '' : ' disabled'}> On</label></div>
        <div class="set-row"><span class="lab"><b>Emergency wipe with "00"</b><span class="small muted">${li.wipe ? '"00" typed in front of your passcode on the lock screen wipes the dashboard\'s own settings on this PC.' : 'Off.'}</span></span><label class="check"><input type="checkbox" id="lkWipeSw"${li.wipe ? ' checked' : ''}> On</label></div>`
        + (sheetHtml ? '' : '<div class="lkact"><button class="btn" id="lkNowB">Lock now</button><button class="btn" id="lkChg">Change passcode</button><button class="btn" id="lkRkNew">New recovery key</button><button class="btn" id="lkOffB">Turn off</button></div>');
    }
    box.innerHTML = h + (sheetHtml ? `<div class="lksheet">${sheetHtml}</div>` : '') + '<p class="lkmsg" id="lkSetMsg" aria-live="polite"></p>';
    const on = (id, f) => { const e = $(id); if (e) e.onclick = f; };
    on('lkOn', setupSheet); on('lkNowB', () => call('now')); on('lkChg', changeSheet); on('lkRkNew', newRecSheet); on('lkOffB', offSheet);
    if ($('lkAfter')) $('lkAfter').onchange = async () => { await call('after', +$('lkAfter').value); toast('Saved'); };
    if ($('lkBioSw')) $('lkBioSw').onchange = async () => {
      if (!$('lkBioSw').checked) { await call('bioOff'); toast(`${cap(li.bioName)} off: only the passcode opens the dashboard.`); return renderBox(); }
      $('lkBioSw').disabled = true; setMsg(`Confirm with ${li.bioName} …`, true);
      const r = await call('bioOn');
      renderBox(); if (r.ok) toast(`${cap(li.bioName)} unlock on.`); else if (r.msg !== 'cancelled') setMsg(r.msg);
    };
    if ($('lkWipeSw')) $('lkWipeSw').onchange = async () => {
      if (!$('lkWipeSw').checked) { await call('wipeArm', false, ''); toast('Emergency wipe off.'); return renderBox(); }
      $('lkWipeSw').checked = false; wipeSheet();
    };
    if (sheetHtml && sheetInit) sheetInit();
  }
  let sheetInit = null;
  const setMsg = (t, plain) => { const e = $('lkSetMsg'); if (e) { e.textContent = t || ''; e.classList.toggle('plain', !!plain); } };
  const cap = t => String(t || '').charAt(0).toUpperCase() + String(t || '').slice(1);
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('plain', !!plain); } };
  const msgEl = '<p class="lkmsg" id="lkShMsg" aria-live="polite"></p>';
  const pcFields = (a, b) => `<label class="lkf">${a}<input id="lkA" type="password" autocomplete="new-password"></label><label class="lkf">${b}<input id="lkB" type="password" autocomplete="new-password"></label>`;
  const oldField = label => `<label class="lkf">${label}<input id="lkOld" type="password" autocomplete="current-password"></label>`;
  const recBlock = rec => `<p>Your recovery key. If you forget the passcode (or after 3 wrong ones) this key is the only way back in. Write it on paper and keep it away from the PC.</p><div class="lkrec mono" id="lkRec">${esc(rec)}</div><label class="check"><input type="checkbox" id="lkRecOk"> I wrote the key down</label>`;
  const btns = (go, label) => `<div class="lkact"><button class="btn primary" id="lkDo"${go ? '' : ' disabled'}>${label}</button><button class="btn" id="lkCancel">Cancel</button></div>`;
  function sheet(html, init) { sheetHtml = html; sheetInit = () => { if ($('lkCancel')) $('lkCancel').onclick = closeSheet; init(); }; renderBox(); const f = box.querySelector('.lksheet input'); if (f) f.focus(); box.scrollIntoView({ block: 'nearest' }); }
  function closeSheet() { sheetHtml = ''; sheetInit = null; renderBox(); }
  /** A failed confirmation: say why; a 3rd wrong passcode locks the dashboard (the window reloads by itself). */
  const failed = r => { if (r.blocked) return; const b = $('lkDo'); if (b) b.disabled = false; shMsg(r.msg || 'That did not work.'); };

  async function setupSheet() {
    sheet(`<p><b>Choose a passcode</b> (at least 6 characters, digits or letters, not starting with 00).</p>${pcFields('Passcode', 'Passcode again')}${msgEl}${btns(true, 'Next')}`, () => {
      $('lkDo').onclick = async () => {
        const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
        const rec = await call('newRecovery');
        sheet(recBlock(rec) + msgEl + btns(false, 'Turn on app lock'), () => {
          $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
          $('lkDo').onclick = async () => {
            $('lkDo').disabled = true; shMsg('Turning on …', true);
            const r = await call('setup', a);
            if (!r.ok) return failed(r);
            closeSheet(); toast('App lock on.');
            const li = await call('bioCheck');
            renderBox();
            if (li && li.bioOn) setMsg(`${cap(li.bioName)} is on: the lock screen asks for it first, the passcode always works too. Switch it off above if you prefer the passcode only.`, true);
          };
        });
      };
    });
  }
  function changeSheet() {
    sheet(oldField('Current passcode') + pcFields('New passcode', 'New passcode again') + msgEl + btns(true, 'Change passcode'), () => {
      $('lkDo').onclick = async () => {
        const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
        $('lkDo').disabled = true; shMsg('Checking …', true);
        const r = await call('change', $('lkOld').value, a);
        if (!r.ok) return failed(r);
        closeSheet(); toast('New passcode saved.');
      };
    });
  }
  async function newRecSheet() {
    const rec = await call('newRecovery');
    sheet('<p><b>New recovery key.</b> The old key stops working.</p>' + recBlock(rec) + oldField('Your passcode, to confirm') + msgEl + btns(false, 'Use the new key'), () => {
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Checking …', true);
        const r = await call('setRecovery', $('lkOld').value);
        if (!r.ok) return failed(r);
        closeSheet(); toast('New recovery key saved. The old one no longer works.');
      };
    });
  }
  function wipeSheet() {
    const li = info();
    sheet(`<p><b>Turn on the emergency wipe?</b> Whoever types "00" in front of your passcode on the lock screen (passcode 246810 → 00246810) wipes the dashboard on this PC instead of opening it: its settings (which database.xlsx it reads, display choices), the app lock itself and the window's saved browser data. The dashboard then starts like a fresh install.</p>
      <p>Not wiped: <b>database.xlsx is never touched</b> (the dashboard only reads it), nor anything on your Nextcloud or in the other Stoic Ranger apps. So the wipe hides where your file is from the dashboard, but the file stays on this PC.</p>
      <p>Only the correct passcode after "00" wipes.</p>${oldField('Your passcode, to confirm')}${msgEl}${btns(true, 'Turn on')}`, () => {
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Checking …', true);
        const r = await call('wipeArm', true, $('lkOld').value);
        if (!r.ok) return failed(r);
        closeSheet(); toast('Emergency wipe on.');
      };
    });
  }
  function offSheet() {
    sheet(`<p><b>Turn off the app lock?</b> The dashboard then opens without a passcode. Nothing else changes.</p>${oldField('Your passcode, to confirm')}${msgEl}${btns(true, 'Turn off')}`, () => {
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Checking …', true);
        const r = await call('off', $('lkOld').value);
        if (!r.ok) return failed(r);
        closeSheet(); toast('App lock off.');
      };
    });
  }

  window.SRLock = {
    /** true while the dashboard is locked; fn runs once it is opened. */
    isLocked: () => !!(N && info().locked),
    whenOpen: fn => { if (N && info().locked) onOpen.push(fn); else fn(); },
    /** Settings page: put the (kept) App lock panel where the placeholder is, so an open sheet survives a redraw. */
    mount: ph => { if (!ph) return; ph.replaceWith(box); if (!sheetHtml || !box.innerHTML) renderBox(); },
    renderBox,
  };
  if (N) {
    N.onLockOff(() => toast('The app lock is off. Turn it on under Settings › App lock.'));
    window.addEventListener('focus', () => { if (L && !bioAsked && mode === '' && info().bioOn) { bioAsked = true; setTimeout(bioUnlock, 300); } });
    const go = () => {
      const tb = $('lockBtn'); if (tb) { tb.hidden = !info().set; tb.onclick = () => call('now'); }
      if (info().locked) showLock();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  }
})();
