/* SR Physical Fitness — interval timer (0.6.0, remark #6).
   x sets, x seconds work, x seconds rest. Start with a tap or by saying "go" (Android: the phone's speech recognition,
   asked for the microphone only when voice start is switched on). Pause / resume. The screen stays on while the timer
   runs. Shows the time left of the set or rest (ring + big numbers), set n of total, and beeps in the last 5 seconds
   of every set and every rest. Opened on its own (Today › Interval timer) or from a timed exercise in a session,
   already set as the exercise demands; then every finished set is ticked in the session log.
   One overlay; Back pauses a running timer, a second Back closes it. */
'use strict';
(function () {
  const { esc } = PF;
  const N = window.PFNative || null;
  const T = PF.timer = {};
  const GO = /\b(go|los|start|starte|jetzt|weiter)\b/i;
  const conf = () => (PF.db.ui.timer = Object.assign({ sets: 3, work: 30, rest: 30, voice: false }, PF.db.ui.timer || {}));

  /* ---------- sound: short beeps 5..1 s before the end, a longer one at the change ---------- */
  let ac = null;
  const audio = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; } return ac; };
  T.beep = (freq = 880, ms = 120, vol = 0.35) => {
    T.beeps = (T.beeps || 0) + 1;
    const a = audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = freq;
    const t = a.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
  };

  /* ---------- keep the screen on ---------- */
  let lock = null;
  const awake = on => {
    T.awake = on;
    if (N && N.keepScreenOn) { try { N.keepScreenOn(!!on); } catch (e) { } return; }
    try {
      if (on && navigator.wakeLock && !lock) navigator.wakeLock.request('screen').then(l => { lock = l; }).catch(() => { });
      if (!on && lock) { lock.release().catch(() => { }); lock = null; }
    } catch (e) { }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && T.awake && !N) { lock = null; awake(true); } });

  /* ---------- voice "go" (native speech recognition; the web has none in the Android WebView) ---------- */
  T.voiceOk = () => !!(N && N.voiceListen);
  const listen = on => {
    T.listening = on;
    if (!T.voiceOk()) return;
    try { on ? N.voiceListen() : N.voiceStop(); } catch (e) { }
  };
  /** called by the phone with what it heard (partial or final) or with a problem */
  T.heard = text => { if (!S || !T.listening) return; if (GO.test(String(text || ''))) { listen(false); T.go(); } else hint(); };
  T.voiceState = (state, msg) => {          // 'listening' | 'denied' | 'unavailable' | 'error'
    T.vstate = state; T.vmsg = msg || '';
    if (state === 'denied' || state === 'unavailable') { T.listening = false; }
    hint();
  };
  T.resumeVoice = () => { if (S && S.voice && (S.phase === 'ready' || S.paused)) listen(true); };
  const hint = () => { const el = document.getElementById('tmHint'); if (el) el.textContent = hintText(); };
  const hintText = () => {
    if (!S) return '';
    if (S.phase === 'ready' || S.paused) {
      if (S.voice && T.vstate === 'denied') return 'No microphone permission: tap to start.';
      if (S.voice && T.vstate === 'unavailable') return 'Speech recognition is not available on this phone: tap to start.';
      return S.voice && T.listening ? 'Say "go" or tap to ' + (S.paused ? 'go on' : 'start') : 'Tap to ' + (S.paused ? 'go on' : 'start');
    }
    if (S.phase === 'done') return 'Done.';
    return 'Tap to pause';
  };

  /* ---------- the timer ---------- */
  let S = null, tick = null;
  /** phases: per set work (twice when per side), then rest (none after the last set) */
  const phases = c => { const l = []; for (let s = 1; s <= c.sets; s++) { if (c.side) { l.push({ k: 'work', s, side: 'Left side', d: c.work }); l.push({ k: 'work', s, side: 'Right side', d: c.work }); } else l.push({ k: 'work', s, d: c.work }); if (s < c.sets && c.rest > 0) l.push({ k: 'rest', s, d: c.rest }); } return l; };
  const left = () => { if (!S || S.i < 0 || S.i >= S.list.length) return 0; const p = S.list[S.i]; const el = S.paused ? S.pausedAt - S.t0 : Date.now() - S.t0; return Math.max(0, p.d * 1000 - el); };
  /** open the timer. c = {sets, work, rest, side, name, slot, done(setNo)} */
  T.open = (c = null) => {
    if (S) T.close(true);
    const free = !c, cf = conf();
    c = Object.assign({ sets: cf.sets, work: cf.work, rest: cf.rest }, c || {});
    S = { c, free, list: phases(c), i: -1, phase: 'ready', paused: false, t0: 0, pausedAt: 0, voice: !!cf.voice, last: -1 };
    const d = document.createElement('div'); d.className = 'timer'; d.id = 'timer';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-label', 'Interval timer');
    document.body.appendChild(d);
    PF._sheet = () => T.back();
    d.addEventListener('click', T.click);
    d.addEventListener('change', e => { const k = e.target.dataset.tmf; if (k) T.set(k, e.target.value); });
    if (S.voice) listen(true);
    T.draw();
    return S;
  };
  T.back = () => { if (S && !S.paused && (S.phase === 'work' || S.phase === 'rest')) { T.pause(); return; } T.close(); };
  T.close = quiet => {
    clearInterval(tick); tick = null; listen(false); awake(false);
    const d = document.getElementById('timer'); if (d) d.remove();
    if (PF._sheet && S) PF._sheet = null;
    const ex = S && !S.free; S = null;
    if (!quiet && ex && PF.rerender) PF.rerender();
  };
  T.state = () => S && { phase: S.phase, paused: S.paused, i: S.i, n: S.list.length, set: S.i >= 0 && S.list[S.i] ? S.list[S.i].s : 0, left: left(), sets: S.c.sets, done: S.doneSets || 0 };
  T.go = () => {
    if (!S) return;
    audio();
    if (S.phase === 'done') return;
    if (S.paused) { S.t0 += Date.now() - S.pausedAt; S.paused = false; listen(false); awake(true); T.draw(); return; }
    if (S.phase !== 'ready') return;
    if (!S.list.length) return;
    S.doneSets = 0; S.i = 0; S.phase = S.list[0].k; S.t0 = Date.now(); S.last = -1;
    listen(false); awake(true); T.beep(1320, 250);
    clearInterval(tick); tick = setInterval(T.step, 100);
    T.draw();
  };
  T.pause = () => { if (!S || S.paused || !(S.phase === 'work' || S.phase === 'rest')) return; S.paused = true; S.pausedAt = Date.now(); awake(false); if (S.voice) listen(true); T.draw(); };
  /** one tick: beeps in the last 5 seconds, next phase at 0 */
  T.step = () => {
    if (!S || S.paused || S.i < 0) return;
    const ms = left(), sec = Math.ceil(ms / 1000);
    if (sec !== S.last) {
      S.last = sec;
      if (sec >= 1 && sec <= 5) T.beep(sec === 1 ? 990 : 880, 110);
    }
    if (ms <= 0) {
      const p = S.list[S.i];
      const lastOfSet = p.k === 'work' && !(S.list[S.i + 1] && S.list[S.i + 1].k === 'work' && S.list[S.i + 1].s === p.s);
      if (lastOfSet) { S.doneSets = p.s; if (S.c.done) { try { S.c.done(p.s); } catch (e) { console.error(e); } } }
      S.i++; S.last = -1;
      if (S.i >= S.list.length) { S.phase = 'done'; clearInterval(tick); tick = null; awake(false); T.beep(660, 700, 0.4); T.draw(); return; }
      S.t0 = Date.now(); S.phase = S.list[S.i].k; T.beep(S.phase === 'work' ? 1320 : 660, 400);
      return T.draw();
    }
    T.paint();
  };
  T.again = () => { if (!S) return; const c = S.c, free = S.free; T.close(true); T.open(free ? null : c); };
  T.set = (k, v) => {
    if (!S || S.phase !== 'ready') return; const n = Math.round(+v);
    const lim = { sets: [1, 50], work: [5, 3600], rest: [0, 3600] }[k]; if (!lim || isNaN(n)) return;
    S.c[k] = PF.clamp(n, lim[0], lim[1]);
    if (S.free) { conf()[k] = S.c[k]; if (!PF.readOnly) PF.save(); }
    S.list = phases(S.c); T.draw();
  };
  T.click = e => {
    const b = e.target.closest('[data-tm]');
    if (b) {
      e.stopPropagation();
      const a = b.dataset.tm, v = b.dataset.v;
      if (a === 'close') return T.close();
      if (a === 'again') return T.again();
      if (a === 'inc') { const [k, d] = v.split('|'); return T.set(k, (S.c[k] || 0) + +d); }
      if (a === 'voice') { S.voice = !S.voice; conf().voice = S.voice; if (!PF.readOnly) PF.save(); T.vstate = ''; listen(S.voice); return T.draw(); }
      return;
    }
    if (e.target.closest('input,label,select')) return;
    if (!S) return;
    if (S.phase === 'ready' || S.paused) T.go(); else if (S.phase === 'work' || S.phase === 'rest') T.pause();
  };
  const mmss = ms => { const s = Math.ceil(ms / 1000); return s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : String(s); };
  /** fast update of the moving parts */
  T.paint = () => {
    if (!S) return; const d = document.getElementById('timer'); if (!d) return;
    const p = S.list[S.i] || null, ms = p ? left() : 0, f = p ? ms / (p.d * 1000) : 1;
    const big = d.querySelector('.tm-big'); if (big && p) big.textContent = mmss(ms);
    const ring = d.querySelector('.tm-ring circle.fg'); if (ring) ring.setAttribute('stroke-dashoffset', (2 * Math.PI * 88 * (1 - f)).toFixed(1));
    d.classList.toggle('last5', !!p && ms > 0 && ms <= 5000 && !S.paused);
  };
  T.draw = () => {
    if (!S) return; const d = document.getElementById('timer'); if (!d) return;
    const c = S.c, p = S.list[S.i] || null, ready = S.phase === 'ready', done = S.phase === 'done';
    d.className = 'timer ' + (done ? 'done' : ready ? 'ready' : S.phase) + (S.paused ? ' paused' : '');
    const total = c.sets * (c.side ? 2 : 1) * c.work + (c.sets - 1) * c.rest;
    const label = done ? 'Done' : ready ? 'Ready' : S.paused ? 'Paused' : p.k === 'work' ? (p.side ? 'Work · ' + p.side : 'Work') : 'Rest';
    const setNo = done ? c.sets : p ? p.s : 1;
    const dots = Array.from({ length: Math.min(c.sets, 30) }, (_, k) => `<i class="${k < (S.doneSets || 0) ? 'on' : k + 1 === setNo && !ready && !done ? 'cur' : ''}"></i>`).join('');
    const field = (k, l, u) => `<div class="tm-f"><span class="lbl">${l}</span><div class="stepper"><button type="button" data-tm="inc" data-v="${k}|${k === 'sets' ? -1 : -5}" aria-label="Less">−</button><input inputmode="numeric" data-tmf="${k}" value="${c[k]}" aria-label="${l}"><button type="button" data-tm="inc" data-v="${k}|${k === 'sets' ? 1 : 5}" aria-label="More">+</button></div><span class="small muted">${u}</span></div>`;
    d.innerHTML = `<div class="tm-top"><div><div class="eyebrow">${esc(S.free ? 'Interval timer' : 'Timer · ' + (c.name || ''))}</div><b>${label}</b></div><button type="button" class="ib" data-tm="close" aria-label="Close timer">✕</button></div>
      <div class="tm-mid">
        <svg class="tm-ring" viewBox="0 0 200 200" aria-hidden="true"><circle class="bg" cx="100" cy="100" r="88"/><circle class="fg" cx="100" cy="100" r="88" stroke-dasharray="${(2 * Math.PI * 88).toFixed(1)}" stroke-dashoffset="0" transform="rotate(-90 100 100)"/></svg>
        <div class="tm-center"><div class="tm-big" aria-live="off">${ready ? mmss(c.work * 1000) : done ? '✓' : ''}</div><div class="tm-sets" aria-live="polite">Set ${setNo} of ${c.sets}</div></div>
      </div>
      <div class="tm-dots" aria-label="${S.doneSets || 0} of ${c.sets} sets done">${dots}</div>
      <div class="tm-hint" id="tmHint">${esc(hintText())}</div>
      ${ready ? `<div class="tm-cfg">${field('sets', 'Sets', '')}${field('work', 'Work', 'seconds' + (c.side ? ' per side' : ''))}${field('rest', 'Rest', 'seconds')}
        <div class="small muted">Total ${mmss(total * 1000)} ${total >= 60 ? 'min' : 's'}${S.free ? '' : ' · set for this exercise; finished sets are ticked in the log'}</div>
        <div class="toggle"><span>Start by saying "go"</span>${PF.w.sw(S.voice, 'tm="voice"', 'Start by saying go')}</div>
        ${S.voice && !T.voiceOk() ? '<div class="small muted">Voice start works in the Android app; here, tap to start.</div>' : ''}</div>` : ''}
      ${done ? `<div class="row" style="justify-content:center"><button type="button" class="btn primary" data-tm="again">Again</button><button type="button" class="btn" data-tm="close">Close</button></div>` : ''}`;
    T.paint();
  };

  /* ---------- free timer: Today card and route #timer ---------- */
  PF.timerCard = () => { const c = conf(); return `<button type="button" class="card row" data-timer="free" style="text-align:left;cursor:pointer;width:100%"><span class="spacer"><b>Interval timer</b><div class="small muted">${c.sets} × ${c.work} s, ${c.rest} s rest · tap or say "go"</div></span><span class="chev">›</span></button>`; };
  PF.on.timer = v => {
    if (v === 'free') return T.open();
    const [slot] = String(v).split('|'); const pl = PF.plan.current(); const u = PF.ui.sess; if (!pl || !u) return;
    const r = PF.plan.session(pl, u.w, u.i).items.find(x => x.slot === slot); if (!r || !r.sec) return;
    T.open({ sets: r.sets, work: r.sec, rest: r.rest || 60, side: !!EX[r.id].side, name: EX[r.id].n, slot,
      done: n => PF.timerTick && PF.timerTick(slot, n, r.sec) });
  };
})();
