(function () {
'use strict';
// The New Year look: fireworks and a countdown drawn as embroidery. It only draws. It never takes a click, never moves anything on
// the page, holds still while someone types, and goes still by itself on a computer that struggles.
// ATAM FLOW uses the same drawing code, so a change here needs making there too. Fetched by newyear.js, only while the look is up.
const NY = new Date(2027, 0, 1).getTime(), LOOK_BACK = new Date(2027, 0, 4).getTime(), END = new Date(2027, 0, 6).getTime(), DAY = 86_400_000;
const FACE = 'Alfa Slab One', TAU = Math.PI * 2, UNPICK = 650, RISE = 330, SEW = 900, MOST = 9;
const THREADS = { gold: ['#e9bd62', '#fff0c2', '#8a5f1d'], rose: ['#e8587c', '#ffc0cf', '#7d1f3b'], teal: ['#3fc1b0', '#c6fff4', '#14665c'], blue: ['#6d9bff', '#d5e2ff', '#2a4796'], ivory: ['#f5ead6', '#ffffff', '#94836a'], coral: ['#ff8a5c', '#ffd9c8', '#94401f'] };
const COLOURS = Object.keys(THREADS);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Where fireworks sit when they have a wide space to themselves, and on the front page, where they go around the clock and the buttons.
const SPOTS = [[.22, .34], [.66, .28], [.44, .72], [.06, .66], [.86, .66], [.94, .22], [.30, .92], [.64, .86], [.48, .14]];
const HOME_SPOTS = [[.10, .36], [.40, .62], [.62, .60], [.08, .82], [.34, .20], [.80, .62], [.96, .60], [.24, .58], [.50, .84]];
const STAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8M12 10v4M10 12h4"/></svg>';
const rnd = (s) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const two = (n) => String(n).padStart(2, '0');
const comma = (n) => n.toLocaleString('en-GB');
const left = () => { const s = Math.max(0, Math.ceil((NY - Date.now()) / 1000)); return { s, d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60, x: s % 60 }; };
const clockText = () => { const l = left(); return l.s ? `${l.d ? `${l.d}:` : ''}${two(l.h)}:${two(l.m)}:${two(l.x)}` : '2027'; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const pen = (c) => c.getContext('2d');
function fit(c) {
    const d = Math.min(devicePixelRatio || 1, 1.5), w = c.clientWidth, h = c.clientHeight, W = Math.round(w * d), H = Math.round(h * d);
    if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
    }
    const g = pen(c);
    g.setTransform(d, 0, 0, d, 0, 0);
    return [g, w, h];
}
// One stitch: its shadow, the thread, and the light along it.
function stitch(g, x1, y1, x2, y2, w, t, alpha = 1) {
    const line = (a, b, c, d) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
    g.globalAlpha = alpha;
    g.lineCap = 'round';
    g.lineWidth = w;
    g.strokeStyle = t[2];
    line(x1 + .7, y1 + 1.2, x2 + .7, y2 + 1.2);
    g.strokeStyle = t[0];
    line(x1, y1, x2, y2);
    g.strokeStyle = t[1];
    g.lineWidth = w * .32;
    line(x1 + (x2 - x1) * .2 - .3, y1 + (y2 - y1) * .2 - .4, x1 + (x2 - x1) * .75 - .3, y1 + (y2 - y1) * .75 - .4);
    g.globalAlpha = 1;
}
// A firework in running stitch. sewn: 0 to 1 from the middle out. gone: 0 to 1 unpicked from the middle out.
function burst(g, b, sewn, gone = 0, alpha = 1) {
    const { x, y, r, k } = b, A = THREADS[b.c], B = THREADS[b.c2], small = r < 26, n = b.n ?? Math.round(12 + r / 7), len = small ? 6 : 8.5, gap = small ? 4 : 4.6, w = small ? 1.8 : 2.5, rows = Math.max(2, Math.floor(r * .8 / (len + gap)));
    const droop = (t) => (k === 2 ? .34 : .1) * r * Math.pow(t / r, 2.2);
    const dot = (cx, cy, size, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(cx, cy, size, 0, TAU); g.fill(); };
    for (let i = 0; i < n; i++) {
        const a = i / n * TAU + b.seed, cs = Math.cos(a), sn = Math.sin(a), count = Math.max(1, Math.round(rows * (i % 2 ? 1 : .72)));
        for (let j = 0; j < count; j++) {
            const q = j / rows;
            if (q > sewn * 1.15 || q < gone * 1.15 - .05)
                continue;
            const r1 = r * .2 + j * (len + gap), r2 = r1 + len * Math.min(1, (sewn * 1.15 - q) * rows);
            stitch(g, x + cs * r1, y + sn * r1 + droop(r1), x + cs * r2, y + sn * r2 + droop(r2), w, (k === 1 && j % 2) || j === count - 1 ? B : A, alpha);
        }
        if (sewn > .85 && gone < .9 && !small) {
            const e = r * .2 + count * (len + gap) + 2, ex = x + cs * e, ey = y + sn * e + droop(e);
            g.globalAlpha = alpha;
            dot(ex + .6, ey + 1.1, w * .95, B[2]);
            dot(ex, ey, w * .95, B[0]);
            dot(ex - .6, ey - .7, w * .35, B[1]);
            g.globalAlpha = 1;
        }
    }
    if (!small && sewn > .1 && gone < .5)
        for (let i = 0; i < 9; i++) {
            const a = i / 9 * TAU + b.seed;
            stitch(g, x + Math.cos(a) * 2.5, y + Math.sin(a) * 2.5, x + Math.cos(a) * r * .13, y + Math.sin(a) * r * .13, w * .8, B, alpha);
        }
}
let weave = null;
function cloth(g, w, h) {
    if (!weave) {
        weave = canvas(8, 8);
        const q = pen(weave);
        q.fillStyle = '#ffffff0b';
        for (let i = 0; i < 8; i++) {
            q.fillRect(i, i, 2, 1);
            q.fillRect((i + 4) % 8, i, 2, 1);
        }
        q.fillStyle = '#0000002b';
        for (let i = 0; i < 8; i++)
            q.fillRect((i + 2) % 8, i, 2, 1);
    }
    const l = g.createLinearGradient(0, 0, w * .6, h);
    l.addColorStop(0, '#2a1a49');
    l.addColorStop(1, '#170d28');
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
    const p = g.createPattern(weave, 'repeat');
    if (p) {
        g.fillStyle = p;
        g.fillRect(0, 0, w, h);
    }
}
const letters = new Map();
function letter(t, px) {
    const key = t + px, had = letters.get(key);
    if (had)
        return had;
    if (letters.size > 90)
        letters.clear(); // the size follows the window, so old sizes are dropped
    const S = 2, [M, H, D] = THREADS.gold, o = canvas(1, 1), g = pen(o), font = `${px * S}px "${FACE}",Rockwell,"Arial Black",serif`;
    g.font = font;
    const pad = px * .14 * S, W = g.measureText(t).width + pad * 2, T = px * 1.12 * S, base = px * .9 * S;
    o.width = W;
    o.height = T;
    const lay = canvas(W, T), q = pen(lay);
    q.font = font;
    q.fillText(t, pad, base);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = M;
    q.fillRect(0, 0, W, T);
    q.globalCompositeOperation = 'source-atop';
    const step = 2.6 * S;
    let i = 0;
    for (let y = -W * .4; y < T + W * .4; y += step) {
        const s = rnd(++i), line = (yy, c, a, w) => { q.strokeStyle = c; q.globalAlpha = a; q.lineWidth = w; q.beginPath(); q.moveTo(0, yy); q.lineTo(W, yy - W * .32); q.stroke(); };
        line(y, D, .62, step * .4);
        line(y + step * .48, H, .25 + s * .6, step * .24);
    }
    q.globalAlpha = 1;
    const l = q.createLinearGradient(0, 0, 0, T);
    l.addColorStop(0, '#ffffff40');
    l.addColorStop(.45, '#ffffff00');
    l.addColorStop(1, '#3a1a0066');
    q.fillStyle = l;
    q.fillRect(0, 0, W, T);
    g.font = font;
    g.lineJoin = 'round';
    g.shadowColor = '#0009';
    g.shadowBlur = px * .06 * S;
    g.shadowOffsetY = px * .035 * S;
    g.strokeStyle = D;
    g.lineWidth = px * .075 * S;
    g.strokeText(t, pad, base);
    g.shadowColor = 'transparent';
    g.setLineDash([px * .055 * S, px * .02 * S]);
    g.strokeStyle = M;
    g.lineWidth = px * .04 * S;
    g.strokeText(t, pad, base);
    g.setLineDash([]);
    g.drawImage(lay, 0, 0);
    const made = { c: o, w: W / S, h: T / S };
    letters.set(key, made);
    return made;
}
// Writes a word. Characters that differ from `old` are sewn in from the top as `k` goes from 0 to 1.
function word(g, t, at, y, px, align = 'c', old = t, k = 1) {
    const ch = [...t].map((x) => letter(x, px)), over = px * .2, W = ch.reduce((a, b) => a + b.w - over, over);
    let x = align === 'c' ? at - W / 2 : align === 'r' ? at - W : at;
    ch.forEach((s, i) => {
        if (k > 0 && k < 1 && old[i] && old[i] !== t[i]) {
            const o = letter(old[i], px);
            g.drawImage(s.c, 0, 0, s.c.width, s.c.height * k, x, y, s.w, s.h * k);
            g.drawImage(o.c, 0, o.c.height * k, o.c.width, o.c.height * (1 - k), x, y + s.h * k, o.w, o.h * (1 - k));
        }
        else
            g.drawImage(s.c, x, y, s.w, s.h);
        x += s.w - over;
    });
    return W;
}
function startNewYear(host) {
    const still = matchMedia('(prefers-reduced-motion: reduce)'), narrow = matchMedia('(max-width: 1100px)'), T = () => performance.now();
    let on = false, tired = false, skyEl = null, button = null, base, live, dig;
    let works = [], known = '', baseKey = '', digKey = '', said = '', before = '', saidAt = -1e4, shineAt = -1e4, typed = -1e4, touched = T(), seen = false, turn = 0, salvoAt = -1;
    const over = canvas(1, 1);
    over.className = 'ny-over';
    over.setAttribute('aria-hidden', 'true');
    const calm = () => still.matches || tired;
    // A see-through window over a moving picture is slow to draw, so nothing moves while one is open.
    const windowOpen = () => [...document.querySelectorAll('[aria-modal="true"]:not(.ny-show), dialog[open]')].some((d) => d.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
    const mayMove = () => on && !calm() && !showing && !document.hidden && T() - typed > 1500;
    // ---- the sky ----
    const colour = (i) => ({ c: COLOURS[(i * 5 + 1) % 6], c2: COLOURS[(i * 5 + 4) % 6], k: i % 3, seed: rnd(i) * 3 });
    const spot = (b, w, h) => { const thin = narrow.matches, [sx, sy] = (thin ? SPOTS : HOME_SPOTS)[b.slot]; return { ...b, x: w * (thin ? .08 + sx * .84 : .55 + sx * .43), y: thin ? h - 162 + sy * 84 : h * sy, r: thin ? b.r * .62 : b.r * .86 }; };
    const moving = (b, t) => !calm() && (t < b.from + SEW || t < b.again + UNPICK + RISE + SEW);
    function stamp(g, b, w, h) {
        const q = spot(b, w, h);
        if (!b.pic || b.picR !== q.r) {
            const z = q.r * 3.2, c = canvas(z * 2, z * 2), k = pen(c);
            k.scale(2, 2);
            burst(k, { ...q, x: z / 2, y: z / 2 }, 1);
            b.pic = c;
            b.picR = q.r;
            b.size = z;
        }
        const z = b.size;
        g.drawImage(b.pic, q.x - z / 2, q.y - z / 2, z, z);
    }
    function drawSky(t) {
        if (!skyEl || !base.clientWidth)
            return false;
        const w = base.clientWidth, h = base.clientHeight, mv = works.filter((b) => moving(b, t)), key = [w, h, devicePixelRatio, works.map((b) => b.id), mv.map((b) => b.id)].join('|');
        if (key !== baseKey) {
            baseKey = key;
            const [g] = fit(base);
            cloth(g, w, h);
            for (const b of works)
                if (!mv.includes(b))
                    stamp(g, b, w, h);
        }
        const [g] = fit(live);
        g.clearRect(0, 0, w, h);
        for (const b of mv) {
            const q = spot(b, w, h), e = t - b.again;
            if (t < b.from + SEW) {
                if (t > b.from)
                    burst(g, q, (t - b.from) / SEW);
            }
            else if (e < 0)
                burst(g, q, 1);
            else if (e < UNPICK)
                burst(g, q, 1, e / UNPICK);
            else if (e < UNPICK + RISE) {
                const k = (e - UNPICK) / RISE, foot = h + 8;
                for (let i = 0; i < 5; i++) {
                    const a = k - i * .07;
                    if (a > 0) {
                        const y = foot + (q.y - foot) * a;
                        stitch(g, q.x, y, q.x, y + 9, 2.4, THREADS[b.c], 1 - i * .17);
                    }
                }
            }
            else
                burst(g, q, Math.min(1, (e - UNPICK - RISE) / SEW));
        }
        return drawClock(t, w, h) || mv.length > 0;
    }
    function drawClock(t, w, h) {
        const thin = narrow.matches, l = left(), text = clockText(), quiet = calm();
        if (text !== said) {
            before = said.length === text.length ? said : text;
            said = text;
            saidAt = t;
        }
        const sew = quiet ? 1 : Math.min(1, (t - saidAt) / 280), shine = quiet ? 2 : (t - shineAt) / 1300, busy = sew < 1 || shine < 1, key = [text, w, h, fontReady].join('|');
        if (!busy && digKey === key)
            return false;
        digKey = busy ? '' : key;
        const [g] = fit(dig), px = Math.round(text === '2027' ? (thin ? 50 : 72) : thin ? 34 : Math.min(50, w * .05)), y = thin ? h - 76 : 22, x = w - 16;
        g.clearRect(0, 0, w, h);
        const W = word(g, text, x, y, px, 'r', before, sew);
        if (shine < 1) {
            const sx = x - W - 60 + (W + 120) * shine, gr = g.createLinearGradient(sx - 34, 0, sx + 34, 24);
            gr.addColorStop(0, '#fff0');
            gr.addColorStop(.5, '#fffbe8c0');
            gr.addColorStop(1, '#fff0');
            g.globalCompositeOperation = 'source-atop';
            g.fillStyle = gr;
            g.fillRect(sx - 50, y - 6, 100, px * 1.3);
            g.globalCompositeOperation = 'source-over';
        }
        const words = text === '2027' ? 'Happy New Year' : l.d ? 'days, hours, minutes, seconds to 2027' : 'to 2027', ty = y + px * 1.38, tx = x - 6;
        g.font = '600 13px Inter,"Inter Variable",system-ui,sans-serif';
        g.textAlign = 'right';
        const tw = g.measureText(words).width;
        g.fillStyle = '#170d28e0';
        g.beginPath();
        g.roundRect(tx - tw - 10, ty - 15, tw + 20, 22, 6);
        g.fill();
        g.fillStyle = '#fbf1e4';
        g.fillText(words, tx, ty);
        return busy;
    }
    let trail = [], pops = [], overOn = false;
    const quick = () => trail.length > 0 || pops.length > 0;
    function drawOver(t) {
        if (!quick() && !overOn)
            return;
        trail = trail.filter((p) => t - p.t < 380);
        pops = pops.filter((b) => t - b.t < 620);
        overOn = quick();
        if (!overOn) {
            over.style.display = 'none';
            return;
        }
        if (over.style.display !== 'block') {
            over.style.display = 'block';
            const at = document.fullscreenElement ?? document.body;
            if (over.parentElement !== at)
                at.appendChild(over);
        }
        const [g, w, h] = fit(over);
        g.clearRect(0, 0, w, h);
        for (let i = 2; i < trail.length; i += 2) {
            const a = trail[i - 2], b = trail[i], k = 1 - (t - b.t) / 380, dx = b.x - a.x, dy = b.y - a.y;
            stitch(g, a.x + dx * .14, a.y + dy * .14, b.x - dx * .14, b.y - dy * .14, .7 + 1.5 * k, THREADS.gold, k);
        }
        for (const b of pops) {
            const q = (t - b.t) / 620;
            burst(g, b, Math.min(1, q * 3), Math.max(0, q * 2 - 1), 1 - q * .4);
        }
    }
    addEventListener('pointermove', (e) => {
        touched = T();
        if (!mayMove() || e.pointerType === 'touch')
            return;
        if (e.target?.closest?.('input,textarea,select,[contenteditable]')) {
            trail = [];
            return;
        }
        const p = trail[trail.length - 1], t = T();
        if (p && (t - p.t < 8 || Math.hypot(p.x - e.clientX, p.y - e.clientY) < 9))
            return;
        trail.push({ x: e.clientX, y: e.clientY, t });
        if (trail.length > 30)
            trail.splice(0, 2);
        if (trail.length > 2)
            go();
    }, { passive: true });
    addEventListener('click', (e) => {
        touched = T();
        if (!mayMove())
            return;
        const b = e.target?.closest?.('button, a.btn, [role="button"]');
        if (!b)
            return;
        const r = b.getBoundingClientRect(), x = e.detail ? e.clientX : r.left + r.width / 2, y = e.detail ? e.clientY : r.top + r.height / 2;
        pops.push({ x, y, r: 19, n: 9, k: 0, seed: x, c: 'gold', c2: 'ivory', t: T() });
        if (pops.length > 4)
            pops.shift();
        go();
    }, { capture: true, passive: true });
    // ---- drawing, and knowing when to stop ----
    let frame = 0, wait = 0, last = 0, busy = false, spent = 0, frames = 0, late = 0, bad = 0;
    function loop(t) {
        frame = 0;
        const gap = t - last, begun = T();
        if (busy && gap > 110 && gap < 2000)
            late++;
        last = t;
        drawOver(t);
        const skyBusy = on && !showing && seen && drawSky(t);
        busy = skyBusy || quick() || overOn;
        spent += T() - begun;
        frames++;
        if (busy)
            go();
    }
    // The sky runs at film speed. Only the thread behind the pointer runs at full speed.
    function go() {
        if (!on || frame)
            return;
        if (quick()) {
            clearTimeout(wait);
            wait = 0;
            frame = requestAnimationFrame(loop);
        }
        else if (!wait)
            wait = window.setTimeout(() => { wait = 0; if (!frame)
                frame = requestAnimationFrame(loop); }, Math.max(0, 34 - (T() - last)));
    }
    const halt = () => { cancelAnimationFrame(frame); clearTimeout(wait); frame = wait = 0; trail = []; pops = []; overOn = false; over.style.display = 'none'; busy = false; };
    const repaint = () => { baseKey = digKey = ''; if (on && !showing && skyEl)
        drawSky(T()); go(); };
    const watch = new IntersectionObserver((e) => { seen = e[e.length - 1].isIntersecting; if (seen)
        go(); }), resize = new ResizeObserver(repaint);
    const every = (ms, f) => setInterval(() => { if (on && !document.hidden)
        f(); }, ms);
    every(2800, () => { if (!mayMove() || !seen || !works.length || windowOpen())
        return; turn = (turn + (works.length % 4 ? 4 : 5)) % works.length; const b = works[turn]; if (!moving(b, T())) {
        b.again = T();
        go();
    } });
    every(6000, () => { if (mayMove() && seen && !windowOpen()) {
        shineAt = T();
        go();
    } });
    every(2000, () => {
        if (frames > 8)
            bad = spent / frames > 7 || late > 8 ? bad + 1 : 0;
        if (bad > 1 && !tired) {
            tired = true;
            document.documentElement.dataset.nyCalm = '1';
            halt();
            repaint();
        }
        spent = frames = late = 0;
    });
    function salvo() { const t = T(); works.forEach((b, i) => { b.again = t + i * 170; }); shineAt = t + 700; go(); }
    every(1000, () => {
        if (Date.now() >= END) {
            power(false);
            host.over();
            return;
        }
        paintButton();
        const l = left(), d = new Date(), quarter = d.getHours() * 4 + Math.floor(d.getMinutes() / 15), due = NY - Date.now() < DAY ? d.getMinutes() % 15 === 0 : d.getMinutes() === 0;
        if (due && salvoAt !== quarter && !windowOpen() && mayMove() && seen) {
            salvoAt = quarter;
            salvo();
        }
        // At midnight, only on a screen nobody has touched for a minute.
        if (!showing && Date.now() > NY - 11_000 && Date.now() < NY + 6_000 && T() - touched > 60_000 && !windowOpen())
            void open('count');
        if (showing && kind === 'count' && l.s <= 0)
            note.textContent = 'Happy New Year. Any key takes you back.';
        if (Date.now() >= LOOK_BACK && skyEl && seen && !showing && !document.documentElement.dataset.hny && !yearShown() && !windowOpen() && T() - touched > 1200)
            void open('year');
        if (!showing && skyEl && seen) {
            if (mayMove())
                go();
            else
                drawSky(T());
        }
    });
    // ---- the clock button in the top bar ----
    function paintButton() {
        if (!button)
            return;
        if (!button.firstChild)
            button.innerHTML = `<i>${STAR}</i><span></span>`;
        const l = left(), words = !on ? '' : l.s ? (NY - Date.now() < DAY ? clockText() : `${l.d}d ${two(l.h)}:${two(l.m)}`) : Date.now() >= LOOK_BACK ? '2026 in stitches' : '2027', span = button.lastElementChild, icon = button.firstElementChild;
        if (span.textContent !== words)
            span.textContent = words;
        span.hidden = !on;
        const name = on ? (l.s ? 'New Year countdown' : Date.now() >= LOOK_BACK ? '2026 in stitches' : 'Happy New Year') : 'Turn the New Year look on';
        if (button.title !== name) {
            button.title = name;
            button.setAttribute('aria-label', name);
        }
        if (on && !calm())
            icon.style.transform = `rotate(${(Math.floor(Date.now() / 1000) % 8) * 45}deg)`;
    }
    const press = () => { if (!on)
        host.switchTo(true);
    else
        void open(Date.now() >= LOOK_BACK ? 'year' : 'count'); };
    // ---- full size: the countdown, midnight, and the year in stitches ----
    let showing = false, kind = 'count', showFrame = 0, openedAt = 0, zero = 0, fired = [], year = null, back = null;
    const show = document.createElement('div'), big = canvas(1, 1), note = document.createElement('p'), offBtn = document.createElement('button'), closeBtn = document.createElement('button'), bar = document.createElement('div');
    show.className = 'ny-show';
    show.setAttribute('role', 'dialog');
    show.setAttribute('aria-modal', 'true');
    show.setAttribute('aria-label', 'New Year');
    big.setAttribute('aria-hidden', 'true');
    offBtn.type = closeBtn.type = 'button';
    offBtn.textContent = 'Turn this off on this device';
    closeBtn.textContent = 'Close';
    bar.append(note, offBtn, closeBtn);
    show.append(big, bar);
    const yearShown = () => { try {
        return localStorage.getItem(host.key + '.year') === '1';
    }
    catch {
        return true;
    } };
    async function open(k) {
        if (showing)
            return;
        if (k === 'year') {
            try {
                localStorage.setItem(host.key + '.year', '1');
            }
            catch { /* shown again next time */ }
            year ??= await host.loadYear().catch(() => null);
            if (!year || !year.garments) {
                if (left().s)
                    return;
                k = 'count';
            }
            if (!on || showing)
                return;
        }
        kind = k;
        showing = true;
        fired = [];
        zero = 0;
        openedAt = T();
        halt();
        back = document.activeElement;
        note.textContent = k === 'year' && year ? `${comma(year.orders)} orders sent to ${comma(year.customers)} customers. ${MONTHS_LONG[year.months.indexOf(Math.max(...year.months))]} was the biggest month.` : left().s ? 'Each firework on the front page is an order you sent. Bigger orders make bigger fireworks.' : 'Happy New Year. Any key takes you back.';
        (document.fullscreenElement ?? document.body).appendChild(show);
        closeBtn.focus({ preventScroll: true });
        showFrame = requestAnimationFrame(showLoop);
    }
    function close() { if (!showing)
        return; showing = false; cancelAnimationFrame(showFrame); show.remove(); back?.focus?.({ preventScroll: true }); touched = T(); repaint(); }
    closeBtn.onclick = close;
    offBtn.onclick = () => { close(); host.switchTo(false); };
    // Taken before the page sees it, so the key that closes this does nothing else.
    addEventListener('keydown', (e) => {
        touched = typed = T();
        trail = [];
        if (!showing)
            return;
        e.stopImmediatePropagation();
        if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key))
            return;
        if (e.key === 'Tab') {
            e.preventDefault();
            (document.activeElement === closeBtn ? offBtn : closeBtn).focus();
            return;
        }
        if ((e.key === 'Enter' || e.key === ' ') && document.activeElement === offBtn)
            return;
        e.preventDefault();
        close();
    }, true);
    function showLoop(t) {
        if (!showing)
            return;
        if (t - last < 30) {
            showFrame = requestAnimationFrame(showLoop);
            return;
        }
        last = t;
        const [g, w, h] = fit(big), quiet = still.matches, size = Math.round(Math.min(h * .42, w * .24));
        cloth(g, w, h);
        if (kind === 'year' && year) {
            if (drawYear(g, w, h, quiet ? 1 : Math.min(1, (t - openedAt) / 2400), year) < 1)
                showFrame = requestAnimationFrame(showLoop);
            return;
        }
        const l = left();
        if (l.s > 0) {
            const f = ((NY - Date.now()) % 1000) / 1000;
            for (const b of works) {
                const [sx, sy] = SPOTS[b.slot];
                burst(g, { ...b, x: w * (.05 + sx * .9), y: h * (.08 + sy * .84), r: b.r * 1.2 }, 1, 0, .4);
            }
            if (l.s <= 10) {
                const z = quiet ? 1 : 1 + Math.max(0, f - .82) * 1.2;
                g.save();
                g.translate(w / 2, h / 2);
                g.scale(z, z);
                word(g, String(l.s), 0, -size * .62, Math.round(size * 1.15));
                g.restore();
            }
            else {
                const p = Math.round(Math.min(w * .115, 120));
                word(g, clockText(), w / 2, h / 2 - p * .7, p);
            }
            showFrame = requestAnimationFrame(showLoop);
            return;
        }
        if (!zero)
            zero = t;
        const e = (t - zero) / 1000, upTo = quiet ? -1 : Math.floor(e / .3);
        while (fired.length <= upTo && fired.length < 44) {
            const i = fired.length;
            fired.push({ x: w * (.06 + .88 * rnd(i + 3)), y: h * (.1 + .72 * rnd(i * 7 + 1)), r: Math.min(w, h) * (.12 + .15 * rnd(i * 3)), k: i % 3, seed: rnd(i) * 6, c: COLOURS[i % 6], c2: COLOURS[(i * 5 + 2) % 6], at: i * .3 });
        }
        for (const b of fired) {
            const a = e - b.at;
            if (a >= 0 && a < 4.6)
                burst(g, b, Math.min(1, a / .75), Math.max(0, (a - 3) / 1.5));
        }
        const pr = quiet ? 1 : Math.min(1, Math.max(0, (e - .3) / 1.8)), W = size * 3.2;
        g.save();
        g.beginPath();
        g.rect(w / 2 - W / 2, 0, W * pr, h);
        g.clip();
        word(g, '2027', w / 2, h / 2 - size * .6, size);
        g.restore();
        if (pr > 0 && pr < 1) {
            const nx = w / 2 - W / 2 + W * pr, ny = h / 2 + Math.sin(e * 46) * size * .36;
            g.strokeStyle = '#e8ecf5';
            g.lineWidth = 3;
            g.lineCap = 'round';
            g.beginPath();
            g.moveTo(nx, ny);
            g.lineTo(nx + 16, ny - 54);
            g.stroke();
        }
        if (e > 18) {
            close();
            return;
        }
        showFrame = requestAnimationFrame(showLoop);
    }
    function drawYear(g, w, h, pr, y) {
        const px = Math.round(Math.min(74, w * .1)), L = Math.max(20, w * .05), bw = (w - L * 2) / 12, foot = h - 118, top = Math.max(...y.months), H = Math.min(h * .42, foot - px * 1.12 - 90);
        word(g, comma(y.garments), L - 8, 18, px, 'l');
        g.textAlign = 'left';
        g.fillStyle = '#fbf1e4';
        g.font = `600 ${w < 560 ? 15 : 18}px Inter,"Inter Variable",system-ui,sans-serif`;
        g.fillText('garments sent in 2026, month by month', L, 18 + px * 1.12 + 22);
        y.months.forEach((v, i) => {
            const n = Math.round(v / top * H / 5), x = L + bw * i + bw * .14, W = bw * .72, best = v === top;
            for (let j = 0; j < n * Math.min(1, Math.max(0, pr * 1.8 - i * .065)); j++)
                stitch(g, x, foot - j * 5, x + W, foot - j * 5 - 3, 3.6, best ? THREADS.gold : THREADS.rose);
            g.textAlign = 'center';
            g.fillStyle = '#d5cfe2';
            g.font = '600 13px Inter,"Inter Variable",system-ui,sans-serif';
            if (w > 520 || i % 2 === 0)
                g.fillText(MONTHS[i], x + W / 2, foot + 22);
            if (best && pr > .95) {
                g.fillStyle = '#fbf1e4';
                g.fillText(comma(v), x + W / 2, foot - n * 5 - 10);
            }
        });
        return pr;
    }
    // ---- what the page tells it ----
    let fontReady = false, fontAsked = false;
    function askFont() { if (fontAsked)
        return; fontAsked = true; new FontFace(FACE, `url(${host.font})`).load().then((f) => { document.fonts.add(f); fontReady = true; letters.clear(); repaint(); }).catch(() => { }); }
    function orders(rows) {
        const pick = rows.slice(0, MOST), key = pick.map((o) => o.id).join();
        if (key === known)
            return;
        const first = known === '', t = T(), keep = first ? [] : works.filter((b) => pick.some((o) => o.id === b.id)), slots = new Set(keep.map((b) => b.slot));
        known = key;
        const fresh = pick.filter((o) => !keep.some((b) => b.id === o.id)).map((o, i) => { let slot = 0; while (slots.has(slot))
            slot++; slots.add(slot); return { id: o.id, slot, x: 0, y: 0, r: Math.min(66, 20 + Math.sqrt(Math.max(1, o.units)) * 3.1), ...colour(slot), from: t + 300 + i * (first ? 260 : 700), again: -1e5 }; });
        works = [...keep, ...fresh];
        go();
    }
    function sky(el) {
        if (el === skyEl)
            return;
        watch.disconnect();
        resize.disconnect();
        if (skyEl)
            skyEl.textContent = '';
        skyEl = el;
        seen = false;
        baseKey = digKey = '';
        if (!el)
            return;
        base = canvas(1, 1);
        live = canvas(1, 1);
        dig = canvas(1, 1);
        el.setAttribute('aria-hidden', 'true');
        el.replaceChildren(base, live, dig);
        watch.observe(el);
        resize.observe(el);
    }
    function clock(el) { if (button)
        button.onclick = null; button = el; if (el) {
        el.onclick = press;
        paintButton();
    } }
    function power(next) { next = next && Date.now() < END; if (next === on) {
        paintButton();
        return;
    } on = next; if (on) {
        askFont();
        repaint();
    }
    else {
        close();
        halt();
    } paintButton(); }
    still.addEventListener('change', repaint);
    document.addEventListener('visibilitychange', () => { last = T(); if (!document.hidden)
        repaint(); });
    return { sky, clock, orders, power };
}
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
window.startNewYear = startNewYear;
})();
