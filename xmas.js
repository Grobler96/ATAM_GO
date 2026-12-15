/* ATAM GO: Christmas theme (xmas.js + xmas.css).
   Purely visual. No database, Supabase, login or data calls. Nothing here can block a click (snow and Santa are pointer-events: none).
   On by default; the choice is kept in localStorage under 'atamgo.xmas' ('on' or 'off'). While on, <html data-xmas="on">.
   Parts: a red banner with a countdown to 25 December and two penguins, falling snow (canvas), Santa's sleigh every 45 to 105 seconds,
   snow on the top edge of cards (CSS only), and an On/Off button in the top bar.
   The date and storage functions are plain so they can be tested in Node: node tests/xmas.test.js */
(function (root) {
  'use strict';

  var KEY = 'atamgo.xmas';

  /* ---------- Countdown (the viewer's own clock, midnight at the start of 25 December) ---------- */
  function untilChristmas(now) {
    var y = now.getFullYear();
    var day = new Date(y, 11, 25);
    if (now.getTime() >= day.getTime() && now.getTime() < new Date(y, 11, 26).getTime()) {
      return { days: 0, hours: 0, minutes: 0, seconds: 0, today: true };
    }
    var target = now.getTime() < day.getTime() ? day : new Date(y + 1, 11, 25);
    var total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
    return {
      days: Math.floor(total / 86400),
      hours: Math.floor((total % 86400) / 3600),
      minutes: Math.floor((total % 3600) / 60),
      seconds: total % 60,
      today: false
    };
  }
  function two(n) { return String(n).padStart(2, '0'); }
  function countdownWords(c) {
    if (c.today) return 'It is Christmas Day!';
    return c.days + ' ' + (c.days === 1 ? 'day' : 'days') + ' ' + two(c.hours) + ':' + two(c.minutes) + ':' + two(c.seconds) + ' to go';
  }

  /* ---------- On / off, shared by every part of the theme ---------- */
  var listeners = [];
  var memory = null; // used when localStorage is not available: the choice then lasts until reload
  function xmasOn() {
    try {
      var v = localStorage.getItem(KEY);
      if (v === 'on') return true;
      if (v === 'off') return false;
    } catch (e) { /* storage blocked: fall through */ }
    return memory === null ? true : memory;
  }
  function setXmas(on) {
    memory = !!on;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) { /* ignore */ }
    listeners.slice().forEach(function (l) { l(); });
  }
  function subscribe(fn) { listeners.push(fn); }

  var api = { untilChristmas: untilChristmas, countdownWords: countdownWords, xmasOn: xmasOn, setXmas: setXmas, subscribe: subscribe, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return; // Node (tests): no page to decorate
  root.ATAM_XMAS = api;

  var html = document.documentElement;
  var mql = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduced() { return !!(mql && mql.matches); }

  /* ---------- Banner ---------- */
  var PENGUIN = '<svg class="xmas-penguin %SIDE%" viewBox="0 0 64 80" width="40" height="50" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><g class="xmas-sway">' +
    '<ellipse cx="32" cy="50" rx="19" ry="23" fill="#15181d"/><ellipse cx="32" cy="54" rx="12" ry="17" fill="#f5f7fa"/><circle cx="32" cy="28" r="14" fill="#15181d"/>' +
    '<circle cx="26" cy="27" r="3.4" fill="#fff"/><circle cx="38" cy="27" r="3.4" fill="#fff"/><circle cx="26.6" cy="27.4" r="1.4" fill="#111"/><circle cx="37.4" cy="27.4" r="1.4" fill="#111"/>' +
    '<path d="M27 33 L37 33 L32 40 Z" fill="#f59e0b"/>' +
    '<path d="M17 46 C8 50 8 62 14 66 C16 58 18 52 21 48 Z" fill="#15181d"/><path d="M47 46 C56 50 56 62 50 66 C48 58 46 52 43 48 Z" fill="#15181d"/>' +
    '<path d="M18 70 Q24 76 30 70 Z M34 70 Q40 76 46 70 Z" fill="#f59e0b"/>' +
    '<path d="M22 44 Q32 50 42 44 L42 48 Q32 54 22 48 Z" fill="#15803d"/>' +
    '<path d="M19 19 Q32 -4 46 19 Z" fill="#e11d2e"/><rect x="17" y="16" width="31" height="6" rx="3" fill="#fff"/><circle cx="48" cy="6" r="4.5" fill="#fff"/>' +
    '</g></svg>';

  var banner = null, countEl = null, clock = 0;
  function tickCount() { if (countEl) countEl.textContent = countdownWords(untilChristmas(new Date())); }
  function showBanner() {
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'xmas-banner';
      banner.setAttribute('role', 'status');
      banner.innerHTML = PENGUIN.replace('%SIDE%', 'left') +
        '<span class="xmas-tree" aria-hidden="true">🎄</span>' +
        '<b class="xmas-title">Merry Christmas</b>' +
        '<span class="xmas-count" aria-live="off"></span>' + // aria-live off: the seconds ticking must not be read out every second
        '<span class="xmas-tree" aria-hidden="true">🎁</span>' +
        PENGUIN.replace('%SIDE%', 'right');
      countEl = banner.querySelector('.xmas-count');
    }
    if (!banner.parentNode) {
      var main = document.querySelector('.main-content');
      if (main) main.insertBefore(banner, main.firstChild);
      else document.body.insertBefore(banner, document.body.firstChild);
    }
    tickCount();
    if (!clock) clock = root.setInterval(tickCount, 1000);
  }
  function hideBanner() {
    if (clock) { root.clearInterval(clock); clock = 0; }
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
  }

  /* ---------- Snow (a fixed canvas, 90 small see-through flakes) ---------- */
  var cv = null, raf = 0, onResize = null;
  function startSnow() {
    if (cv || reduced()) return;
    cv = document.createElement('canvas');
    cv.className = 'xmas-snow';
    cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    var ctx = cv.getContext('2d');
    if (!ctx) { stopSnow(); return; }
    var w = 0, h = 0;
    onResize = function () { w = cv.width = root.innerWidth; h = cv.height = root.innerHeight; };
    onResize();
    root.addEventListener('resize', onResize);
    var flakes = [];
    for (var i = 0; i < 90; i++) {
      flakes.push({ x: Math.random() * w, y: Math.random() * h, r: 1 + Math.random() * 2.4, v: 0.35 + Math.random() * 0.9, d: Math.random() * Math.PI * 2, a: 0.35 + Math.random() * 0.45 });
    }
    var tick = function () {
      ctx.clearRect(0, 0, w, h);
      for (var j = 0; j < flakes.length; j++) {
        var f = flakes[j];
        f.y += f.v; f.d += 0.012; f.x += Math.sin(f.d) * 0.45;
        if (f.y > h + 4) { f.y = -4; f.x = Math.random() * w; }
        if (f.x > w + 4) f.x = -4; else if (f.x < -4) f.x = w + 4;
        ctx.beginPath(); ctx.fillStyle = 'rgba(255,255,255,' + f.a + ')'; ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
      raf = root.requestAnimationFrame(tick);
    };
    raf = root.requestAnimationFrame(tick);
  }
  function stopSnow() {
    if (raf) { root.cancelAnimationFrame(raf); raf = 0; }
    if (onResize) { root.removeEventListener('resize', onResize); onResize = null; }
    if (cv && cv.parentNode) cv.parentNode.removeChild(cv);
    cv = null;
  }
  // A hidden tab has no need to animate.
  document.addEventListener('visibilitychange', function () {
    if (!cv) return;
    if (document.hidden) { if (raf) { root.cancelAnimationFrame(raf); raf = 0; } }
    else if (!raf) { stopSnow(); if (xmasOn()) startSnow(); }
  });

  /* ---------- Santa on his sleigh: first after 6 to 12 s, then every 45 to 105 s, 16 s across, never blocks a click ---------- */
  var SANTA = '<div class="xmas-bob"><svg viewBox="0 0 260 110" width="220" height="93" focusable="false" xmlns="http://www.w3.org/2000/svg">' +
    '<g fill="#8b5a2b"><ellipse cx="38" cy="58" rx="22" ry="11"/><rect x="22" y="64" width="4" height="22" rx="2"/><rect x="50" y="64" width="4" height="22" rx="2"/><ellipse cx="14" cy="44" rx="9" ry="7"/></g>' +
    '<circle cx="7" cy="43" r="3" fill="#ff3b30"/>' +
    '<path d="M12 38 L6 24 M12 38 L18 26 M6 24 L2 20 M18 26 L22 22" stroke="#6b4423" stroke-width="2" fill="none" stroke-linecap="round"/>' +
    '<path d="M52 56 C 90 50, 100 62, 128 66" stroke="#facc15" stroke-width="1.6" fill="none"/>' +
    '<path d="M112 62 L206 62 C 220 62, 228 52, 226 40 C 214 52, 200 54, 188 54 L120 54 Z" fill="#c1121f"/>' +
    '<path d="M104 86 C 150 94, 200 94, 232 80 C 238 78, 236 70, 228 72 C 200 84, 150 82, 108 76 Z" fill="#facc15"/>' +
    '<rect x="140" y="62" width="4" height="20" fill="#a67c00"/><rect x="190" y="62" width="4" height="20" fill="#a67c00"/>' +
    '<circle cx="170" cy="36" r="10" fill="#fcd9b6"/>' +
    '<path d="M160 32 Q 170 14 182 32 Z" fill="#e11d2e"/><circle cx="184" cy="30" r="4" fill="#fff"/>' +
    '<path d="M162 42 Q 170 58 178 42 Z" fill="#fff"/>' +
    '<rect x="156" y="44" width="28" height="18" rx="6" fill="#e11d2e"/>' +
    '<rect x="196" y="40" width="14" height="14" fill="#2dd4bf"/><path d="M203 40 V54 M196 47 H210" stroke="#fff" stroke-width="2"/>' +
    '<rect x="120" y="42" width="12" height="12" fill="#4f8dff"/><path d="M126 42 V54 M120 48 H132" stroke="#fff" stroke-width="2"/>' +
    '</svg></div>';
  var santaTimer = 0, santaEl = null, santaOn = false;
  function santaNext(ms) {
    santaTimer = root.setTimeout(function () {
      if (!santaOn) return;
      santaEl = document.createElement('div');
      santaEl.className = 'xmas-santa' + (Math.random() < 0.5 ? ' rtl' : '');
      santaEl.style.top = (12 + Math.random() * 50) + 'vh';
      santaEl.setAttribute('aria-hidden', 'true');
      santaEl.innerHTML = SANTA;
      document.body.appendChild(santaEl);
      santaTimer = root.setTimeout(function () {
        removeSanta();
        if (santaOn) santaNext(45000 + Math.random() * 60000);
      }, 16000);
    }, ms);
  }
  function removeSanta() { if (santaEl && santaEl.parentNode) santaEl.parentNode.removeChild(santaEl); santaEl = null; }
  function startSanta() { if (santaOn || reduced()) return; santaOn = true; santaNext(6000 + Math.random() * 6000); }
  function stopSanta() { santaOn = false; if (santaTimer) { root.clearTimeout(santaTimer); santaTimer = 0; } removeSanta(); }

  /* ---------- On / Off button in the top bar (GO's own secondary button) ---------- */
  var btn = null;
  function ensureToggle() {
    if (btn && btn.parentNode) return;
    var bar = document.querySelector('.topbar-controls');
    if (!bar) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'secondary-btn xmas-toggle';
    btn.addEventListener('click', function () { setXmas(!xmasOn()); });
    bar.appendChild(btn);
  }
  function syncToggle(on) {
    if (!btn) return;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.setAttribute('aria-label', on ? 'Christmas theme is on. Switch it off' : 'Christmas theme is off. Switch it on');
    btn.title = on ? 'Christmas theme: on' : 'Christmas theme: off';
    btn.innerHTML = '<span aria-hidden="true">🎄</span> ' + (on ? 'On' : 'Off');
  }

  /* ---------- Put it all together ---------- */
  function render() {
    var on = xmasOn();
    ensureToggle();
    syncToggle(on);
    if (on) {
      html.setAttribute('data-xmas', 'on');
      showBanner();
      startSnow();
      startSanta();
    } else {
      html.removeAttribute('data-xmas');
      hideBanner();
      stopSnow();
      stopSanta();
    }
  }
  subscribe(render);
  // Another tab changed the choice, or the person turned "reduce motion" on or off.
  root.addEventListener('storage', function (e) { if (e.key === KEY) render(); });
  if (mql) {
    if (mql.addEventListener) mql.addEventListener('change', function () { stopSnow(); stopSanta(); render(); });
    else if (mql.addListener) mql.addListener(function () { stopSnow(); stopSanta(); render(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})(typeof window !== 'undefined' ? window : this);
