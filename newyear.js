// newyear.js — the New Year look: embroidered fireworks and a countdown behind the heading of the Overview and Today pages, and a
// small clock in the top bar. It only decorates: it reads the last orders sent and changes nothing. It takes itself down after
// 5 January 2027 (nothing else is even fetched then). Each device can turn it off from the clock. The drawing is in newyear-engine.js.
(function () {
  'use strict';
  const FROM = new Date(2026, 11, 26).getTime(), NY = new Date(2027, 0, 1).getTime(), UNTIL = new Date(2027, 0, 6).getTime(), DAY = 86400000;
  const KEY = 'atamgo.newyear';
  const inSeason = () => Date.now() >= FROM && Date.now() < UNTIL;
  if (!inSeason()) return;

  const isOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; } };
  let engine = null, button = null, cloth = null, wall = null, loaded = false, timer = null;

  async function signedIn() {
    const cfg = window.ATAM_GO_CONFIG || {};
    if (!window._atamSb) window._atamSb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const c = window._atamSb;
    try { const { data } = await c.auth.getSession(); return data && data.session ? c : null; } catch (e) { return null; }
  }

  // The last nine orders sent, newest first. If it cannot be read, a few plain fireworks are shown instead.
  async function loadSent() {
    if (!engine || !isOn() || document.hidden) return;
    const c = await signedIn(); if (!c) return;
    let rows = [];
    try { const r = await c.from('wip_orders').select('order_id,garment_qty,date_shipped').not('date_shipped', 'is', null).order('date_shipped', { ascending: false }).limit(9); if (!r.error) rows = r.data || []; } catch (e) { /* decoration only */ }
    loaded = true;
    engine.orders(rows.length ? rows.map(o => ({ id: String(o.order_id), units: Number(o.garment_qty) || 1 })) : [48, 220, 12, 96, 30].map((units, i) => ({ id: 'n' + i, units })));
  }

  // 2026 in stitches: garments sent each month, added up here from the orders.
  async function loadYear() {
    const c = await signedIn(); if (!c) return null;
    const months = new Array(12).fill(0), who = new Set(); let orders = 0;
    for (let from = 0; ; from += 1000) {
      const r = await c.from('wip_orders').select('order_id,garment_qty,date_shipped,customer_name').gte('date_shipped', new Date(2026, 0, 1).toISOString()).lt('date_shipped', new Date(2027, 0, 1).toISOString()).order('order_id').range(from, from + 999);
      if (r.error) return null;
      (r.data || []).forEach(o => { orders++; months[new Date(o.date_shipped).getMonth()] += Number(o.garment_qty) || 0; who.add(o.customer_name); });
      if (!r.data || r.data.length < 1000) break;
    }
    return { orders, garments: months.reduce((a, b) => a + b, 0), customers: who.size, months };
  }

  // Which heading gets the sky. The team board's wall screen gets it on New Year's Eve and New Year's Day.
  function heading() {
    const board = document.querySelector('#teamboard.active.tb-wall');
    if (board) {
      if (Math.abs(Date.now() - NY) > DAY) return null;
      if (!wall) { wall = document.createElement('div'); wall.className = 'ny-wall'; }
      if (wall.parentElement !== board) board.insertBefore(wall, board.firstChild);
      return wall;
    }
    if (wall && wall.parentElement) wall.remove();
    return document.querySelector('#overview.active > .page-header, #today.active > .td-headbox');
  }
  function place() {
    const on = isOn() && inSeason(), at = on ? heading() : null;
    if (!at) { if (cloth.parentElement) { cloth.parentElement.classList.remove('ny-sky'); cloth.remove(); } if (wall && !on) wall.remove(); if (engine) engine.sky(null); return; }
    if (cloth.parentElement === at) return;
    if (cloth.parentElement) cloth.parentElement.classList.remove('ny-sky');
    if (at !== wall) at.classList.add('ny-sky');
    at.insertBefore(cloth, at.firstChild);
    if (engine) { engine.sky(null); engine.sky(cloth); }
  }
  function switchTo(on) { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); } catch (e) { /* stays as it was */ } apply(); }
  function apply() { const on = isOn(); button.classList.toggle('off', !on); place(); if (engine) engine.power(on); if (on && !loaded) loadSent(); }
  function over() { clearInterval(timer); place(); button.remove(); }

  function boot() {
    // In the strip of numbers at the top, which another script builds: there it does not push the filters along.
    const bar = document.getElementById('atam-status-bar');
    if (!bar) { if ((boot.tries = (boot.tries || 0) + 1) < 40) setTimeout(boot, 250); return; }
    button = document.createElement('button'); button.type = 'button'; button.className = 'ny-clock'; button.setAttribute('aria-label', 'New Year countdown'); bar.insertBefore(button, bar.querySelector('.atam-live'));
    cloth = document.createElement('div'); cloth.className = 'ny-cloth'; cloth.setAttribute('aria-hidden', 'true');
    place();
    const s = document.createElement('script'); s.src = 'newyear-engine.js?v=20270101';
    s.onload = () => {
      engine = window.startNewYear({ key: KEY, font: 'newyear-lettering.woff2', switchTo, over, loadYear });
      engine.clock(button); if (cloth.parentElement) engine.sky(cloth); apply();
      let n = 0; timer = setInterval(() => { if (document.hidden) return; place(); if (++n % 300 === 0 || (!loaded && n % 3 === 0)) loadSent(); }, 1000);
    };
    s.onerror = () => { button.remove(); if (cloth.parentElement) { cloth.parentElement.classList.remove('ny-sky'); cloth.remove(); } };
    document.head.appendChild(s);
    document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.nav-link, [data-wall]')) setTimeout(place, 0); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
