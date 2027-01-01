// newyear-greeting.js — Happy New Year 2027 over the whole screen, the first time each login opens ATAM GO or ATAM FLOW in January 2027.
// It only decorates. It plays once, goes by itself after about twelve seconds, and any key, a click or Skip ends it sooner.
// The drawing is in newyear-burst.js, fetched only when somebody is due to see it. From 1 February this file does nothing.
(function () {
  'use strict';
  const FROM = new Date(2027, 0, 1).getTime(), UNTIL = new Date(2027, 1, 1).getTime();
  const SEEN = 'atamflow.hny2027.';   // ATAM FLOW uses the same note (both sites share one address), so nobody gets it twice on one device
  if (Date.now() < FROM || Date.now() >= UNTIL) return;

  const read = k => { try { return localStorage.getItem(k); } catch (e) { return 'blocked'; } };   // nowhere to remember it: never shown, rather than every time
  if (read('atamgo.newyear') !== null) return;   // the New Year look is turned off on this device
  const ready = () => !document.hidden && ![...document.querySelectorAll('[aria-modal="true"], dialog[open]')].some(d => d.checkVisibility ? d.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : d.offsetParent);   // closed windows stay in the page, hidden
  let who = null, asked = null;

  async function look() {
    try {
      if (!who) {
        const cfg = window.ATAM_GO_CONFIG || {};
        if (!window._atamSb) window._atamSb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
        const { data } = await window._atamSb.auth.getSession(); if (!data || !data.session) return;
        who = data.session.user.id;
      }
      if (read(SEEN + who) !== null) return;
      if (!ready()) { setTimeout(look, 400); return; }
      asked = asked || new Promise((done, failed) => { const s = document.createElement('script'); s.src = 'newyear-burst.js?v=20270101'; s.onload = done; s.onerror = failed; document.head.appendChild(s); });
      await asked;
      if (!ready()) { setTimeout(look, 400); return; }
      if (read(SEEN + who) !== null) return;
      localStorage.setItem(SEEN + who, '1');
      window.playNewYearBurst({ font: 'newyear-lettering.woff2' });
    } catch (e) { /* it could not be fetched: next time */ }
  }
  setTimeout(look, 900);
})();
