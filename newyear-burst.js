// The one-time New Year greeting: fireworks over the whole screen, and sparks that fly together into a gold 2027. It only draws.
// Any key, a click or the Skip button ends it, and a slow computer gets fewer sparks.
// ATAM FLOW uses the same drawing code, so a change here needs making there too. Fetched by newyear-greeting.js, only when it is due.
(function () {
'use strict';
// The one-time New Year greeting: fireworks over the whole screen, and sparks that fly together into a gold 2027. It imports nothing,
// so ATAM GO can carry a plain copy of it. Any key, a click or the Skip button ends it, and a slow computer gets fewer sparks.
const COLOURS = ['#ffcf6b', '#ff6f95', '#4fe0cd', '#82aaff', '#fff3dc', '#ff9a6e', '#c79bff'], GOLD = 0, IVORY = 4, TAU = Math.PI * 2, FACE = 'Alfa Slab One';
const KINDS = ['ball', 'crackle', 'ring', 'palm', 'shirt', 'ball', 'willow', 'crackle', 'ring', 'ball', 'palm', 'shirt'];
// When things happen, in seconds.
const GATHER = 1.1, LAND = 2.7, WORDS = 3.1, FINALE = 9, APART = 10.9, END = 12.6;
const SHIRT = [[-.32, -.8], [-.12, -.66], [.12, -.66], [.32, -.8], [.95, -.45], [.72, -.02], [.46, -.16], [.46, .85], [-.46, .85], [-.46, -.16], [-.72, -.02], [-.95, -.45]].map(([x, y]) => ({ x, y }));
const rnd = (a = 1, b = 0) => b + Math.random() * (a - b), clamp = (v) => Math.max(0, Math.min(1, v)), ease = (k) => 1 - Math.pow(1 - k, 3);
const spring = (k) => (k >= 1 ? 1 : 1 - Math.pow(2, -9 * k) * Math.cos(k * 11));
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const pen = (c) => c.getContext('2d');
// Evenly spaced points round a shape, so the sparks draw it.
function round(shape, n) {
    const sides = shape.map((p, i) => { const q = shape[(i + 1) % shape.length]; return { p, q, l: Math.hypot(q.x - p.x, q.y - p.y) }; }), all = sides.reduce((a, s) => a + s.l, 0), out = [];
    for (let i = 0; i < n; i++) {
        let d = i / n * all;
        for (const s of sides) {
            if (d <= s.l) {
                out.push({ x: s.p.x + (s.q.x - s.p.x) * d / s.l, y: s.p.y + (s.q.y - s.p.y) * d / s.l });
                break;
            }
            d -= s.l;
        }
    }
    return out;
}
// Lettering in satin stitch, drawn once and kept as a picture.
function lettering(text, px, thread) {
    const font = `${px}px "${FACE}",Rockwell,"Arial Black",serif`, probe = pen(canvas(1, 1));
    probe.font = font;
    const pad = px * .16, W = probe.measureText(text).width + pad * 2, H = px * 1.2, base = px * .94, out = canvas(W, H), g = pen(out), lay = canvas(W, H), q = pen(lay), [main, light, dark] = thread;
    q.font = font;
    q.fillText(text, pad, base);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = main;
    q.fillRect(0, 0, W, H);
    q.globalCompositeOperation = 'source-atop';
    const step = Math.max(2.4, px / 46);
    for (let y = -W * .3; y < H + W * .3; y += step)
        for (const [o, c, a, w] of [[0, dark, .5, .4], [step * .48, light, rnd(.85, .3), .26]]) {
            q.strokeStyle = c;
            q.globalAlpha = a;
            q.lineWidth = step * w;
            q.beginPath();
            q.moveTo(0, y + o);
            q.lineTo(W, y + o - W * .3);
            q.stroke();
        }
    q.globalAlpha = 1;
    const l = q.createLinearGradient(0, 0, 0, H);
    l.addColorStop(.1, '#ffffff66');
    l.addColorStop(.5, '#ffffff00');
    l.addColorStop(1, '#3a1a0077');
    q.fillStyle = l;
    q.fillRect(0, 0, W, H);
    g.font = font;
    g.lineJoin = 'round';
    g.strokeStyle = dark;
    g.lineWidth = px * .08;
    g.strokeText(text, pad, base);
    g.strokeStyle = main;
    g.lineWidth = px * .035;
    g.setLineDash([px * .05, px * .02]);
    g.strokeText(text, pad, base);
    g.drawImage(lay, 0, 0);
    return { c: out, w: W, h: H };
}
/** Plays once over the whole page. `done` is called when it has gone, however it ended. */
function playBurst(host) {
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches, back = document.activeElement;
    const box = document.createElement('div'), view = canvas(1, 1), skip = document.createElement('button');
    box.className = 'hny';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Happy New Year 2027');
    view.setAttribute('aria-hidden', 'true');
    skip.type = 'button';
    skip.textContent = quiet ? 'Close' : 'Skip';
    box.append(view, skip);
    document.body.appendChild(box);
    skip.focus({ preventScroll: true });
    document.documentElement.dataset.hny = '1'; // the look back at 2026 waits for another visit
    let g = pen(view), w = 0, h = 0, d = 1, quality = 1, frame = 0, last = 0, t = 0, over = false, slow = 0, shots = 0, nextShot = .1;
    let sparks = [], rockets = [], paper = [], glows = [], dots = [], year, words = [], sky;
    let yx = 0, yy = 0, wy = 0, done = { landed: false, paper: false, finale: false, apart: false };
    const lamps = COLOURS.map((c) => { const s = canvas(64, 64), q = pen(s), l = q.createRadialGradient(32, 32, 0, 32, 32, 32); l.addColorStop(0, '#fff'); l.addColorStop(.16, c); l.addColorStop(.42, c + '55'); l.addColorStop(1, c + '00'); q.fillStyle = l; q.fillRect(0, 0, 64, 64); return s; });
    const lamp = (c, x, y, r, a) => { if (a <= 0)
        return; g.globalAlpha = Math.min(1, a); g.drawImage(lamps[c], x - r, y - r, r * 2, r * 2); };
    function layout() {
        w = box.clientWidth;
        h = box.clientHeight;
        d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2_600_000 / Math.max(1, w * h))) * (quality < 1 ? .75 : 1);
        view.width = Math.round(w * d);
        view.height = Math.round(h * d);
        g = pen(view);
        const px = Math.min(w * (w < h ? .31 : .275), h * .44, 400);
        year = lettering('2027', px, ['#eebb52', '#fff4d0', '#8a5410']);
        const wish = [...'Happy New Year'], at = (z) => wish.map((x) => lettering(x, z, ['#fff1da', '#ffffff', '#9a7746'])), trial = at(40);
        words = at(40 * year.w * .96 / trial.reduce((a, l) => a + l.w * .8, 0)); // as wide as the numbers
        yx = (w - year.w) / 2;
        yy = h * .47 - year.h * .62;
        wy = yy + year.h * 1.02;
        sky = canvas(w / 2, h / 2);
        const s = pen(sky), W = sky.width, H = sky.height, l = s.createRadialGradient(W / 2, H * 1.05, 0, W / 2, H * .6, Math.max(W, H) * .85);
        l.addColorStop(0, '#4a2468');
        l.addColorStop(.45, '#241345');
        l.addColorStop(1, '#0c0719');
        s.fillStyle = l;
        s.fillRect(0, 0, W, H);
        for (let i = 0; i < 150; i++) {
            s.fillStyle = `rgba(255,246,225,${rnd(.7, .1)})`;
            const z = rnd(1, .4);
            s.fillRect(rnd(W), rnd(H * .85), z, z);
        }
        // Where each spark has to land to make the numbers.
        const seen = pen(year.c).getImageData(0, 0, year.c.width, year.c.height).data, gap = Math.max(5, px / (quality < 1 ? 22 : 34));
        dots = [];
        for (let y = 0; y < year.h; y += gap)
            for (let x = 0; x < year.w; x += gap)
                if (seen[(Math.floor(y) * year.c.width + Math.floor(x)) * 4 + 3] > 200) {
                    const a = rnd(TAU), r = Math.max(w, h) * rnd(.75, .45);
                    dots.push({ x: yx + x, y: yy + y, sx: w / 2 + Math.cos(a) * r, sy: h / 2 + Math.sin(a) * r, bend: rnd(1.4, -1.4), wait: rnd(.45), c: Math.random() < .7 ? GOLD : IVORY });
                }
    }
    const add = (x, y, vx, vy, life, c, o = {}) => { if (sparks.length < 2600 * quality)
        sparks.push({ x, y, vx, vy, age: 0, life, c, size: 2.1, drag: 1.9, fall: 60, end: 0, tail: .07, ...o }); };
    function explode(x, y, r, kind, c) {
        const c2 = (c + 2 + Math.floor(rnd(4))) % COLOURS.length, k = quality;
        glows.push({ x, y, r: r * 2.1, c, age: 0 });
        if (kind === 'shirt') {
            const lean = rnd(.18, -.18), cs = Math.cos(lean), sn = Math.sin(lean);
            for (const p of round(SHIRT, Math.round(120 * k))) {
                const q = { x: p.x * cs - p.y * sn, y: p.x * sn + p.y * cs };
                add(x, y, q.x * r * 3, q.y * r * 3, rnd(2.1, 1.8), c, { drag: 3, fall: 16, size: 2.5, tail: .05 });
            }
            for (let i = 0; i < 26 * k; i++) {
                const a = rnd(TAU), v = rnd(r * .8);
                add(x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(1.5, .8), c2, { end: 1, size: 1.6 });
            }
            return;
        }
        if (kind === 'ring') {
            const sq = rnd(.95, .45), tilt = rnd(.6, -.6), cs = Math.cos(tilt), sn = Math.sin(tilt);
            for (let i = 0; i < 70 * k; i++) {
                const a = i / (70 * k) * TAU, px = Math.cos(a) * r * 2.1, py = Math.sin(a) * r * 2.1 * sq;
                add(x, y, px * cs - py * sn, px * sn + py * cs, rnd(1.7, 1.4), c, { size: 2.5 });
            }
            for (let i = 0; i < 46 * k; i++) {
                const a = rnd(TAU), v = r * rnd(1.1, .2);
                add(x, y, Math.cos(a) * v, Math.sin(a) * v, rnd(1.5, .9), c2, { end: 1 });
            }
            return;
        }
        if (kind === 'palm') {
            for (let i = 0; i < 16; i++) {
                const a = i / 16 * TAU + rnd(.15), v = r * rnd(2.3, 1.8);
                for (let j = 0; j < 7 * k; j++)
                    add(x, y, Math.cos(a) * v * (1 - j * .06), Math.sin(a) * v * (1 - j * .06), rnd(1.9, 1.5) - j * .06, j < 2 ? IVORY : c, { size: 3 - j * .25, fall: 95, tail: .13 });
            }
            return;
        }
        const willow = kind === 'willow', n = (willow ? 130 : 150) * k;
        for (let i = 0; i < n; i++) {
            const a = rnd(TAU), v = r * (willow ? 1.9 : 2.2) * Math.sqrt(rnd(1, .04)), inner = v < r * 1.1;
            add(x, y, Math.cos(a) * v, Math.sin(a) * v, willow ? rnd(2.9, 2) : rnd(1.8, 1.1), willow ? GOLD : inner ? c2 : c, willow ? { fall: 90, tail: .2, size: 1.8, end: 1 } : { end: kind === 'crackle' && i % 3 === 0 ? 2 : i % 4 === 0 ? 1 : 0 });
        }
    }
    // Fireworks keep to the sides and the top while the words are up, so they can always be read.
    function launch(big = false) {
        const i = shots++, kind = KINDS[i % KINDS.length], tall = w < h, side = i % 2 ? 1 : -1, x = tall ? w * rnd(.9, .1) : w * (i % 5 === 4 ? rnd(.62, .38) : .5 + side * rnd(.45, .24)), y = tall ? h * (i % 3 === 2 ? rnd(.88, .74) : rnd(.28, .07)) : h * (i % 5 === 4 ? rnd(.16, .08) : rnd(.6, .12)), r = Math.min(w, h) * (tall ? .25 : .2) * rnd(1.25, .8) * (big ? 1.25 : 1);
        rockets.push({ x: x + rnd(40, -40), y: h + 10, to: y, vy: -(h + 10 - y) / rnd(.75, .55), c: kind === 'willow' ? GOLD : i % COLOURS.length, kind, r });
    }
    function confetti() { for (const s of [-1, 1])
        for (let i = 0; i < (w < 600 ? 45 : 90) * quality; i++) {
            const a = rnd(1.35, .75), v = Math.min(1500, h * 1.75) * rnd(1, .35);
            paper.push({ x: s < 0 ? -10 : w + 10, y: h * .98, vx: -s * Math.cos(a) * v * .8, vy: -Math.sin(a) * v, a: rnd(TAU), spin: rnd(9, -9), c: Math.floor(rnd(COLOURS.length)), w: rnd(13, 7), age: 0 });
        } }
    function step(s) {
        t += s;
        if (t > nextShot && t < APART - .3) {
            const end = t > FINALE;
            launch(end);
            if (!end && (t < 1 || shots % 4 === 0))
                launch();
            nextShot = t + (end ? .11 : t < 1 ? .28 : rnd(.5, .3));
        }
        if (t > LAND && !done.landed) {
            done.landed = true;
            glows.push({ x: w / 2, y: yy + year.h / 2, r: Math.max(w, h) * .6, c: GOLD, age: 0 });
            for (let i = 0; i < 190 * quality; i++) {
                const a = rnd(TAU), v = Math.max(w, h) * rnd(1.25, .3);
                add(w / 2, yy + year.h / 2, Math.cos(a) * v, Math.sin(a) * v, rnd(1.5, .7), i % 3 ? GOLD : IVORY, { size: 2.6, tail: .11 });
            }
        }
        if (t > WORDS + .5 && !done.paper) {
            done.paper = true;
            confetti();
        }
        if (t > FINALE && !done.finale) {
            done.finale = true;
            confetti();
        }
        if (t > APART && !done.apart) {
            done.apart = true;
            sparks = sparks.slice(-900);
            for (const p of dots) {
                const a = Math.atan2(p.y - yy - year.h / 2, p.x - w / 2) + rnd(.5, -.5), v = rnd(640, 160);
                add(p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, rnd(1.5, .7), p.c, { size: 2.6, tail: .09, end: 1 });
            }
            box.style.pointerEvents = 'none';
            box.classList.add('bye');
        }
        rockets = rockets.filter((r) => { r.y += r.vy * s; add(r.x + rnd(2, -2), r.y + 8, rnd(20, -20), rnd(90, 30), rnd(.45, .2), GOLD, { size: 1.6 }); if (r.y > r.to)
            return true; explode(r.x, r.to, r.r, r.kind, r.c); return false; });
        const crackles = [];
        sparks = sparks.filter((p) => { p.age += s; const k = Math.exp(-p.drag * s); p.vx *= k; p.vy = p.vy * k + p.fall * s; p.x += p.vx * s; p.y += p.vy * s; if (p.age < p.life)
            return true; if (p.end === 2)
            crackles.push(p); return false; });
        for (const p of crackles)
            for (let i = 0; i < 4; i++) {
                const a = rnd(TAU), v = rnd(130, 50);
                add(p.x, p.y, Math.cos(a) * v, Math.sin(a) * v, rnd(.5, .2), IVORY, { size: 1.7, end: 1, tail: .04 });
            }
        paper = paper.filter((p) => { p.age += s; const k = Math.exp(-1.5 * s); p.vx = p.vx * k + Math.sin(p.age * 3 + p.w) * 26 * s; p.vy = Math.min(150, p.vy * k + 420 * s); p.x += p.vx * s; p.y += p.vy * s; p.a += p.spin * s; return p.y < h + 30; });
        glows = glows.filter((q) => (q.age += s) < 1);
    }
    function draw() {
        g.setTransform(d, 0, 0, d, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.clearRect(0, 0, w, h);
        g.globalAlpha = clamp(t / .35) * (1 - clamp((t - APART) / 1.3));
        g.drawImage(sky, 0, 0, w, h);
        const hit = t - LAND;
        if (hit > 0 && hit < .4) {
            const k = (1 - hit / .4) * 7;
            g.translate(rnd(k, -k), rnd(k, -k));
        }
        g.globalCompositeOperation = 'lighter';
        for (const q of glows)
            lamp(q.c, q.x, q.y, q.r * (.6 + .4 * ease(q.age)), .3 * (1 - q.age) ** 2);
        g.lineCap = 'round';
        for (const p of sparks) {
            const k = 1 - p.age / p.life, a = (p.end === 1 && k < .6 ? (Math.random() < .5 ? .15 : 1) : 1) * Math.min(1, k * 1.8);
            g.globalAlpha = a * .75;
            g.strokeStyle = COLOURS[p.c];
            g.lineWidth = p.size * (.5 + k * .5);
            g.beginPath();
            g.moveTo(p.x, p.y);
            g.lineTo(p.x - p.vx * p.tail, p.y - p.vy * p.tail);
            g.stroke();
            lamp(p.c, p.x, p.y, p.size * 3.4, a);
        }
        for (const r of rockets)
            lamp(IVORY, r.x, r.y, 11, 1);
        // The sparks gather into the numbers.
        if (t > GATHER && hit < .25)
            for (const p of dots) {
                const k = clamp((t - GATHER - p.wait) / (LAND - GATHER - .45));
                if (k <= 0)
                    continue;
                const e = k * k * (3 - 2 * k), b = Math.sin(e * Math.PI) * p.bend, dx = p.x - p.sx, dy = p.y - p.sy, x = p.sx + dx * e - dy * b * .35, y = p.sy + dy * e + dx * b * .35;
                lamp(p.c, x, y, 3.5 + (1 - e) * 5, Math.min(1, k * 4) * (hit > 0 ? 1 - hit * 4 : 1));
            }
        if (hit > 0 && hit < 1.1) {
            const k = hit / 1.1;
            g.globalAlpha = (1 - k) * .8;
            g.strokeStyle = COLOURS[GOLD];
            g.lineWidth = 16 * (1 - k) + 1;
            g.beginPath();
            g.arc(w / 2, yy + year.h / 2, ease(k) * Math.hypot(w, h) * .6, 0, TAU);
            g.stroke();
        }
        g.globalCompositeOperation = 'source-over';
        if (hit > 0 && t < APART) {
            const z = (quiet ? 1 : spring(hit / .9) * .3 + .7) * (1 + Math.sin(t * 2.2) * .012), cx = w / 2, cy = yy + year.h / 2;
            g.save();
            g.globalAlpha = clamp(hit / .12);
            g.translate(cx, cy);
            g.scale(z, z);
            g.translate(-cx, -cy);
            g.shadowColor = '#ffb73b';
            g.shadowBlur = quality < 1 ? 0 : 34 * d;
            g.drawImage(year.c, yx, yy, year.w, year.h);
            g.restore();
            const total = words.reduce((a, l) => a + l.w * .8, 0);
            let x = (w - total) / 2;
            words.forEach((l, i) => { const k = (t - WORDS - i * .055) / .7; if (k > 0) {
                const drop = quiet ? 0 : (1 - spring(k)) * -l.h * 1.6, wave = quiet ? 0 : Math.sin(t * 3.4 - i * .45) * l.h * .035;
                g.globalAlpha = clamp(k * 4);
                g.drawImage(l.c, x - l.w * .1, wy + drop + wave, l.w, l.h);
            } x += l.w * .8; });
            // Glints on the gold.
            g.globalCompositeOperation = 'lighter';
            if (dots.length && !quiet)
                for (let i = 0; i < 9; i++) {
                    const n = Math.floor(t * 1.6 + i * .37), p = dots[(n * 97 + i * 331) % dots.length], k = (t * 1.6 + i * .37) % 1, a = Math.sin(k * Math.PI), r = a * 22;
                    lamp(IVORY, p.x, p.y, r, a);
                    g.globalAlpha = a;
                    g.strokeStyle = '#fff';
                    g.lineWidth = 1.4;
                    g.beginPath();
                    g.moveTo(p.x - r, p.y);
                    g.lineTo(p.x + r, p.y);
                    g.moveTo(p.x, p.y - r);
                    g.lineTo(p.x, p.y + r);
                    g.stroke();
                }
            g.globalCompositeOperation = 'source-over';
        }
        for (const p of paper) {
            g.save();
            g.globalAlpha = t > APART ? 1 - clamp((t - APART) / 1.3) : .95;
            g.translate(p.x, p.y);
            g.rotate(p.a);
            g.scale(1, Math.cos(p.age * 7 + p.w));
            g.fillStyle = COLOURS[p.c];
            g.fillRect(-p.w / 2, -p.w * .28, p.w, p.w * .56);
            g.restore();
        }
        g.globalAlpha = 1;
    }
    function loop(now) {
        if (over)
            return;
        frame = requestAnimationFrame(loop);
        const gap = now - last;
        last = now;
        if (gap > 400)
            return; // the page was hidden: carry on from the same moment
        if (gap > 34)
            slow++;
        else
            slow = Math.max(0, slow - .5);
        if (slow > 14 && quality > .4) {
            quality = quality === 1 ? .6 : .35;
            slow = 0;
            const k = d;
            layout();
            if (k !== d)
                sparks = sparks.filter((_, i) => i % 2 === 0);
        }
        step(Math.min(.05, gap / 1000));
        draw();
        if (t > END)
            finish();
    }
    function finish() {
        if (over)
            return;
        over = true;
        cancelAnimationFrame(frame);
        removeEventListener('keydown', key, true);
        removeEventListener('resize', size);
        box.classList.add('bye', 'gone');
        box.style.pointerEvents = 'none';
        setTimeout(() => box.remove(), quiet ? 0 : 320);
        if (box.contains(document.activeElement))
            back?.focus?.({ preventScroll: true });
        host.done?.();
    }
    // Taken before the page sees it, so the key that ends this does nothing else.
    const key = (e) => { if (done.apart)
        return; e.preventDefault(); e.stopImmediatePropagation(); if (t > .6 && !e.repeat && !['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key))
        finish(); };
    const size = () => { layout(); if (quiet) {
        draw();
    } };
    addEventListener('keydown', key, true);
    addEventListener('resize', size);
    box.onclick = (e) => { if (t > .6 || e.target === skip)
        finish(); };
    const begin = () => {
        if (over)
            return;
        layout();
        if (!quiet) {
            last = performance.now();
            frame = requestAnimationFrame(loop);
            return;
        }
        for (const [x, y, k, c] of [[.16, .24, 'ball', 1], [.84, .26, 'shirt', 2], [.14, .76, 'ring', 3], [.86, .76, 'ball', 0]])
            explode(w * x, h * y, Math.min(w, h) * .2, k, c);
        for (let i = 0; i < 14; i++)
            for (const p of sparks) {
                const k = Math.exp(-p.drag * .05);
                p.age += .03;
                p.vx *= k;
                p.vy *= k;
                p.x += p.vx * .05;
                p.y += p.vy * .05;
            }
        glows = [];
        t = 6;
        draw();
        setTimeout(finish, 9000);
    };
    const face = new FontFace(FACE, `url(${host.font})`);
    void Promise.race([face.load().then((f) => { document.fonts.add(f); }), new Promise((r) => setTimeout(r, 1500))]).catch(() => { }).then(begin);
    return finish;
}
window.playNewYearBurst = playBurst;
})();
