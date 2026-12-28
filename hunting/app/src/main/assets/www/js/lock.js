/* SR_Hunting — App-Sperre, taken from SR Recon 0.1.4 (same Java side, German texts). Original note: app lock for the whole app (from SR Field Kit 0.10.0, remark #30). Same design as SR_Comms 0.3.0.
   Optional, off by default (⋯ › App lock). The page only shows the screens; Java (Lock.java / LockCore.java) checks
   the passcode (PBKDF2, 600,000 rounds), counts wrong attempts and keeps the key copies in the Android Keystore.
     - Own passcode (at least 6 characters, not starting with 00) opens the app: on every start and after the chosen
       time in the background (at once, 30 s, 1 min, 5 min).
     - Fingerprint for everyday unlocking (can be switched off); after a phone restart the passcode is needed once.
     - 3 wrong passcodes in a row: only the recovery key (24 characters, shown once when the lock is turned on)
       opens the app, then a new passcode.
     - Opt-in emergency wipe: "00" + the correct passcode on the lock screen wipes SR Recon on this phone (data,
       backups, Nextcloud login, settings, fingerprint keys); data on Nextcloud and offline maps stay.
   SR Recon 0.1.0 took this file over from SR Field Kit 0.10.0. The data file and photos are encrypted at rest on their
   own (Crypt.java); the lock guards the app. The lock is offered on the first start.
   Works in the Android app only (window.FKNative.lockInfo); in a browser the section says so. */
'use strict';
(function () {
  const N = window.FKNative && window.FKNative.lockInfo ? window.FKNative : null;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const parse = t => { try { return JSON.parse(t); } catch (e) { return {}; } };
  const info = () => N ? parse(N.lockInfo()) : {};
  const FK = window.FK = window.FK || {};
  const cbs = {}; let cbn = 0;
  const prevCb = window.FKNativeCallback;
  window.FKNativeCallback = (id, res) => { if (cbs[id]) { const f = cbs[id]; delete cbs[id]; f(res); return; } if (prevCb) prevCb(id, res); };
  const call = fn => new Promise(res => { const id = 'lk-' + (++cbn); cbs[id] = res; fn(id); });
  const resOf = r => { const m = parse(r && r.msg); return Object.assign({ ok: !!(r && r.ok) }, m); };

  /** Recovery key: 24 characters from a 32-letter alphabet (no 0/O, 1/I), in groups of 4 (same look as the vault's). */
  function genRec() { const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = new Uint8Array(24); crypto.getRandomValues(r); let s = ''; for (let i = 0; i < 24; i++) { s += abc[r[i] % 32]; if (i % 4 === 3 && i < 23) s += '-'; } return s; }
  function pcProblem(a, b) {
    if (a.length < 6) return 'Der Code braucht mindestens 6 Zeichen.';
    if (/^00/.test(a)) return 'Der Code darf nicht mit 00 beginnen (das ist für die Notfall-Löschung reserviert).';
    if (a.length > 64) return 'Der Code ist zu lang (höchstens 64 Zeichen).';
    if (a !== b) return 'Die beiden Codes sind nicht gleich.';
    return '';
  }
  const AFTER = [[0, 'Sofort'], [30, 'Nach 30 Sekunden'], [60, 'Nach 1 Minute'], [300, 'Nach 5 Minuten']];

  // ---------------------------------------------------------------- lock screen
  const L = $('lockScr');
  let bioAsked = false, mode = '';   // mode: '' passcode | 'rk' recovery key
  function showLock(msg) {
    if (!L) return;
    const li = info();
    if (!L.hidden && !msg && document.activeElement && L.contains(document.activeElement) && document.activeElement.value) return;
    L.hidden = false;
    document.documentElement.classList.add('fklocked');
    const head = '<div class="lkhead"><span class="lkemb" aria-hidden="true">' + (window.SR_EMBLEM || '') + '</span><h2>SR_Hunting ist gesperrt</h2></div>';
    const m = msg ? '<p class="note bad" id="lkMsg" aria-live="polite">' + esc(msg) + '</p>' : '<p class="note bad" id="lkMsg" aria-live="polite"></p>';
    if (li.newpc && li.open) {
      L.innerHTML = head + '<p class="lede">Wiederherstellungsschlüssel angenommen. Wähle jetzt einen neuen Code (mindestens 6 Zeichen, nicht mit 00 am Anfang).</p>'
        + '<div class="field"><label for="lkN1">Neuer Code</label><input id="lkN1" type="password" autocomplete="new-password"></div>'
        + '<div class="field"><label for="lkN2">Neuer Code nochmal</label><input id="lkN2" type="password" autocomplete="new-password"></div>' + m
        + '<div class="actions start"><button type="button" class="button" id="lkNew">Speichern und öffnen</button></div>';
      $('lkNew').onclick = async () => {
        const a = $('lkN1').value, bad = pcProblem(a, $('lkN2').value); if (bad) return say(bad);
        $('lkNew').disabled = true; say('Speichere …', true);
        const r = resOf(await call(id => N.lockChange(id, a)));
        if (!r.ok) { $('lkNew').disabled = false; return say(r.msg || 'Der Code konnte nicht gespeichert werden.'); }
        FK.unlocked();
      };
      return;
    }
    if (li.blocked || mode === 'rk') {
      L.innerHTML = head + '<p class="lede">' + (li.blocked ? li.max + ' falsche Codes hintereinander. SR_Hunting öffnet jetzt nur mit dem Wiederherstellungsschlüssel, danach wählst du einen neuen Code.' : 'Öffne SR_Hunting mit dem Wiederherstellungsschlüssel und wähle danach einen neuen Code.') + '</p>'
        + '<div class="field"><label for="lkRk">Wiederherstellungsschlüssel</label><input id="lkRk" class="mono" type="text" autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></div>' + m
        + '<div class="actions start"><button type="button" class="button" id="lkRkGo">Mit Schlüssel öffnen</button>' + (li.blocked ? '' : '<button type="button" class="button ghost" id="lkBack">Zurück zum Code</button>') + '</div>';
      $('lkRkGo').onclick = async () => {
        $('lkRkGo').disabled = true; say('Prüfe …', true);
        const r = resOf(await call(id => N.lockRecover(id, $('lkRk').value)));
        if (!r.ok) { $('lkRkGo').disabled = false; return say(r.msg || 'Dieser Schlüssel passt nicht.'); }
        mode = ''; showLock();
      };
      if ($('lkBack')) $('lkBack').onclick = () => { mode = ''; showLock(); };
      return;
    }
    L.innerHTML = head
      + '<form id="lkForm" autocomplete="off"><div class="field"><label for="lkPc">Code</label><input id="lkPc" type="password" autocomplete="current-password" enterkeyhint="go"></div>' + m
      + '<div class="actions start"><button type="submit" class="button" id="lkGo">Entsperren</button>' + (li.bioNow ? '<button type="button" class="button ghost" id="lkBio">Fingerabdruck</button>' : '') + '</div></form>'
      + (li.bioOn && !li.bioNow ? '<p class="note">Nach einem Neustart des Handys braucht es einmal den Code, dann geht der Fingerabdruck wieder.</p>' : '')
      + '<p class="note"><button type="button" class="linkbtn" id="lkForgot">Code vergessen? Wiederherstellungsschlüssel verwenden</button></p>';
    $('lkForm').onsubmit = async e => {
      e.preventDefault();
      const v = $('lkPc').value; if (!v) return;
      $('lkGo').disabled = true; say('Prüfe …', true);
      const r = resOf(await call(id => N.lockTry(id, v, 1)));
      if (r.ok) return FK.unlocked();
      if (r.blocked) return showLock();
      $('lkGo').disabled = false; $('lkPc').value = ''; $('lkPc').focus();
      const left = (r.max || 3) - (r.fails || 0);
      say('Falscher Code. Noch ' + left + (left === 1 ? ' Versuch' : ' Versuche') + ', danach öffnet nur der Wiederherstellungsschlüssel die App.');
    };
    if ($('lkBio')) $('lkBio').onclick = bioUnlock;
    $('lkForgot').onclick = () => { mode = 'rk'; showLock(); };
    if (li.bioNow && !bioAsked) { bioAsked = true; if (document.visibilityState === 'visible') setTimeout(bioUnlock, 250); }
  }
  function say(t, plain) { const e = $('lkMsg'); if (e) { e.textContent = t; e.classList.toggle('bad', !plain); } }
  async function bioUnlock() {
    const r = await call(id => N.lockBioUnlock(id));
    if (r.ok) return FK.unlocked();
    if (r.msg === 'changed') return showLock('Auf dem Handy wurde ein Fingerabdruck hinzugefügt oder entfernt, darum ist das Entsperren mit Fingerabdruck aus. Gib den Code ein und schalte es unter Einstellungen › App-Sperre wieder ein.');
    if (r.msg === 'blocked') return showLock();
    if (r.msg !== 'cancelled' && r.msg !== 'off') say(r.msg);
  }

  FK.locked = () => {
    if (window.__vaultLock) try { window.__vaultLock(''); } catch (e) { }
    
    document.querySelectorAll('.fkover:not([hidden])').forEach(o => { if (o.fkClose) o.fkClose(); else o.hidden = true; });
    bioAsked = false; mode = ''; showLock();
  };
  FK.unlocked = () => {
    if (!L) return;
    L.hidden = true; L.innerHTML = ''; mode = '';
    document.documentElement.classList.remove('fklocked');
    if ($('lockBox')) renderBox();
  };
  FK.isLocked = () => !!(L && !L.hidden);
  // 0.1.4 (#14): locks set up before 0.1.4 without fingerprint get asked once after an unlock; an explicit choice
  // (switch in ⋯ › App lock, or the box at setup) is never overridden.
  function bioPref(set) { const st = window.FKStore; if (!st) return true; if (set) st.set('hu-bio-asked', true); return !!st.get('hu-bio-asked', false); }
  const unlockedBase = FK.unlocked;
  FK.unlocked = () => {
    unlockedBase();
    const li = info();
    if (!li.set || li.bioOn || !li.bioAvail || bioPref()) return;
    bioPref(true);
    setTimeout(async () => {
      const ok = window.__dialog ? await window.__dialog('<h3>Ab jetzt mit Fingerabdruck öffnen?</h3><p>Dann öffnet SR_Hunting mit deinem Fingerabdruck. Der Code bleibt als Ersatz und wird nach einem Neustart einmal gebraucht. Abschalten unter Einstellungen › App-Sperre.</p>', [{ t: 'Fingerabdruck verwenden', v: 1 }, { t: 'Jetzt nicht', v: 0, ghost: true }]) : false;
      if (!ok) return;
      const b = await call(id => N.lockBioOn(id));
      FK.toast(b.ok ? 'Fingerabdruck ist eingeschaltet.' : 'Fingerabdruck wurde nicht eingeschaltet.');
    }, 400);
  };
  // back in the app: the fingerprint prompt comes up by itself once per lock (FK.resume is taken by app.js)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !N || !info().locked) return;
    if (L.hidden) showLock(); else if (!bioAsked && mode === '' && info().bioNow) { bioAsked = true; setTimeout(bioUnlock, 250); }
  });
  if (N && info().locked) showLock();

  // ---------------------------------------------------------------- ⋯ › App lock (settings)
  const B = $('lockBox');
  function renderBox() {
    if (!B) return;
    const bl = $('hLock');
    if (!N) { B.innerHTML = '<p class="note">Die App-Sperre gibt es in der Android-App. In der iPhone-Web-App schützt die Displaysperre des iPhones.</p>'; if (bl) bl.hidden = true; return; }
    const li = info();
    if (bl) bl.hidden = !li.set;
    if (!li.set) {
      B.innerHTML = '<p class="note">Aus. Eingeschaltet öffnet dein eigener Code SR_Hunting bei jedem Start und nach der gewählten Zeit im Hintergrund; im Alltag reicht der Fingerabdruck. Deine Daten sind auf dem Handy so oder so verschlüsselt.</p>'
        + '<div class="actions start"><button type="button" class="button ghost" id="lkOn">App-Sperre einschalten</button></div><div id="lkSheet"></div>';
      $('lkOn').onclick = setupSheet;
      return;
    }
    const sel = AFTER.map(a => '<option value="' + a[0] + '"' + (a[0] === li.after ? ' selected' : '') + '>' + a[1] + '</option>').join('');
    B.innerHTML = '<p class="note">Ein. Nach 3 falschen Codes hintereinander öffnet nur der Wiederherstellungsschlüssel die App.</p>'
      + '<div class="field"><label for="lkAfter">Sperren nach Verlassen der App</label><select id="lkAfter">' + sel + '</select></div>'
      + (li.bioAvail ? '<label class="check setrow"><input type="checkbox" id="lkBioSw"' + (li.bioOn ? ' checked' : '') + '> Mit Fingerabdruck entsperren</label>' : '<p class="note">Für den Fingerabdruck braucht das Handy einen eingerichteten Fingerabdruck und eine Displaysperre.</p>')
      + '<label class="check setrow"><input type="checkbox" id="lkWipeSw"' + (li.wipe ? ' checked' : '') + '> Notfall-Löschung mit „00“</label>'
      + '<p class="note">' + (li.wipe ? '„00“ vor dem Code auf dem Sperrbildschirm löscht SR_Hunting auf diesem Handy.' : 'Aus.') + '</p>'
      + '<div class="actions start"><button type="button" class="button ghost" id="lkNowB">Jetzt sperren</button><button type="button" class="button ghost" id="lkChg">Code ändern</button><button type="button" class="button ghost" id="lkRkNew">Neuer Schlüssel</button><button type="button" class="button ghost" id="lkOffB">Ausschalten</button></div>'
      + '<div id="lkSheet"></div><p class="note" id="lkSetMsg" aria-live="polite"></p>';
    $('lkAfter').onchange = () => { N.lockAfter(+$('lkAfter').value); FK.toast('Gespeichert'); };
    if ($('lkBioSw')) $('lkBioSw').onchange = async () => {
      bioPref(true);
      if (!$('lkBioSw').checked) { N.lockBioOff(); FK.toast('Fingerabdruck aus: nur noch der Code öffnet die App.'); return renderBox(); }
      const r = await call(id => N.lockBioOn(id));
      if (!r.ok && r.msg !== 'cancelled') setMsg(r.msg);
      renderBox(); if (r.ok) FK.toast('Fingerabdruck ist eingeschaltet.');
    };
    $('lkWipeSw').onchange = () => { if (!$('lkWipeSw').checked) { N.lockWipeArm(false); FK.toast('Notfall-Löschung aus.'); return renderBox(); } $('lkWipeSw').checked = false; wipeSheet(); };
    $('lkNowB').onclick = () => N.lockNow();
    $('lkChg').onclick = changeSheet;
    $('lkRkNew').onclick = newRecSheet;
    $('lkOffB').onclick = offSheet;
  }
  const setMsg = t => { const e = $('lkSetMsg'); if (e) e.textContent = t || ''; };
  const sheet = html => { const s = $('lkSheet'); s.innerHTML = '<div class="confirm">' + html + '</div>'; s.scrollIntoView({ block: 'nearest' }); return s; };
  const msgEl = '<p class="note bad" id="lkShMsg" aria-live="polite"></p>';
  const shMsg = (t, plain) => { const e = $('lkShMsg'); if (e) { e.textContent = t; e.classList.toggle('bad', !plain); } };
  const pcFields = (a, b) => '<div class="field"><label for="lkA">' + a + '</label><input id="lkA" type="password" autocomplete="new-password"></div><div class="field"><label for="lkB">' + b + '</label><input id="lkB" type="password" autocomplete="new-password"></div>';
  const recBlock = rec => '<p>Dein Wiederherstellungsschlüssel. Wenn du den Code vergisst (oder nach 3 falschen), kommst du nur damit wieder hinein. Schreib ihn auf Papier und bewahre ihn getrennt vom Handy auf.</p><div class="vtrec mono" id="lkRec">' + esc(rec) + '</div><label class="check setrow"><input type="checkbox" id="lkRecOk"> Ich habe den Schlüssel aufgeschrieben</label>';
  async function checkPc(v) {   // confirm with the passcode (no wipe here); a 3rd wrong one locks the app
    const r = resOf(await call(id => N.lockTry(id, v, 0)));
    if (r.ok) return true;
    if (r.blocked) return false;
    const left = (r.max || 3) - (r.fails || 0);
    shMsg('Falscher Code. Noch ' + left + (left === 1 ? ' Versuch.' : ' Versuche.'));
    return false;
  }

  function setupSheet() {
    sheet('<p><b>Wähle einen Code</b> (mindestens 6 Zeichen, Ziffern oder Buchstaben, nicht mit 00 am Anfang).</p>' + pcFields('Code', 'Code nochmal') + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkNext">Weiter</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkNext').onclick = () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      const rec = genRec();
      sheet(recBlock(rec) + (info().bioAvail ? '<label class="check setrow"><input type="checkbox" id="lkBioDef" checked> Mit Fingerabdruck entsperren (der Code bleibt als Ersatz)</label>' : '') + msgEl + '<div class="actions start"><button type="button" class="button" id="lkDo" disabled>App-Sperre einschalten</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
      $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
      $('lkCancel').onclick = renderBox;
      $('lkDo').onclick = async () => {
        $('lkDo').disabled = true; shMsg('Schalte ein …', true);
        const r = resOf(await call(id => N.lockSetup(id, a, rec)));
        if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg || 'Die App-Sperre konnte nicht eingeschaltet werden.'); }
        // 0.1.4 (#14): fingerprint is the default unlock; one fingerprint confirmation now, unless the box was unticked
        const wantBio = $('lkBioDef') && $('lkBioDef').checked;
        bioPref(true);
        if (wantBio) {
          const b = await call(id => N.lockBioOn(id));
          renderBox();
          FK.toast(b.ok ? 'App-Sperre ein, mit Fingerabdruck.' : 'App-Sperre ein. Der Fingerabdruck wurde nicht eingeschaltet' + (b.msg && b.msg !== 'cancelled' ? ' (' + b.msg + ')' : '') + '; du kannst ihn hier einschalten.');
        } else { renderBox(); FK.toast('App-Sperre ein.'); }
      };
    };
  }
  function changeSheet() {
    sheet('<div class="field"><label for="lkOld">Aktueller Code</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + pcFields('Neuer Code', 'Neuer Code nochmal') + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Code ändern</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      const a = $('lkA').value, bad = pcProblem(a, $('lkB').value); if (bad) return shMsg(bad);
      $('lkDo').disabled = true; shMsg('Prüfe …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      const r = resOf(await call(id => N.lockChange(id, a)));
      if (!r.ok) { $('lkDo').disabled = false; return shMsg(r.msg); }
      renderBox(); FK.toast('Neuer Code gespeichert.');
    };
  }
  function newRecSheet() {
    const rec = genRec();
    sheet('<p><b>Neuer Wiederherstellungsschlüssel.</b> Der alte gilt dann nicht mehr.</p>' + recBlock(rec) + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo" disabled>Neuen Schlüssel verwenden</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
    $('lkRecOk').onchange = () => { $('lkDo').disabled = !$('lkRecOk').checked; };
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = () => { const r = parse(N.lockSetRecovery(rec)); if (!r.ok) return shMsg(r.msg); renderBox(); FK.toast('Neuer Schlüssel gespeichert. Der alte gilt nicht mehr.'); };
  }
  function wipeSheet() {
    sheet('<p><b>Notfall-Löschung einschalten?</b> Wer „00“ vor deinem Code eingibt (Code 246810 → 00246810), löscht SR_Hunting auf diesem Handy, statt es zu öffnen: Lesefortschritt, Karten, Notizen, Fotos, Sicherungskopien, alle Einstellungen, den Fingerabdruck- und den Datenschlüssel und die Sperre selbst. Danach startet die App wie neu installiert.</p>'
      + '<p><b>Was nur auf diesem Handy liegt, ist dann endgültig weg.</b> Exportierte Excel-Dateien bleiben, wo du sie gespeichert hast. Nur der richtige Code nach „00“ löscht.</p>'
      + '<div class="field"><label for="lkOld">Dein Code zur Bestätigung</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Einschalten</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Prüfe …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockWipeArm(true); renderBox(); FK.toast('Notfall-Löschung ein.');
    };
  }
  function offSheet() {
    sheet('<p><b>App-Sperre ausschalten?</b> SR_Hunting öffnet dann ohne Code. Deine Daten bleiben unverändert.</p>'
      + '<div class="field"><label for="lkOld">Dein Code zur Bestätigung</label><input id="lkOld" type="password" autocomplete="current-password"></div>' + msgEl
      + '<div class="actions start"><button type="button" class="button" id="lkDo">Ausschalten</button><button type="button" class="button ghost" id="lkCancel">Abbrechen</button></div>');
    $('lkCancel').onclick = renderBox;
    $('lkDo').onclick = async () => {
      $('lkDo').disabled = true; shMsg('Prüfe …', true);
      if (!(await checkPc($('lkOld').value))) { $('lkDo').disabled = false; return; }
      N.lockOff(); renderBox(); FK.toast('App-Sperre aus.');
    };
  }

    const hl = $('hLock'); if (hl) hl.onclick = () => { if (N) N.lockNow(); };
  renderBox();
  window.__lock = { renderBox, showLock, genRec };
})();
