// =====================================================================
// THE CONVERSION ANIMATION
//
// One shape tells the whole story:
//   idle         quiet sound-wave bars
//   received     the bars close into a disc
//   downloading  the disc fills up with the real percentage
//   converting   the full disc slices into a moving sound wave
//   sent         the wave closes again and draws a check
//   failed       same, in red with a cross
//
// Use: Stage.set("downloading", 42)
// =====================================================================

const Stage = (() => {
    const canvas = document.getElementById("stage");
    const ctx = canvas.getContext("2d");
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const BARS = 25;

    let W = 0, H = 0, colors = {}, status = "idle", running = false, last = 0, clock = 0;

    // Critically damped springs: everything glides, nothing jumps.
    const spring = (value, speed) => ({ x: value, v: 0, to: value, k: speed });
    const s = {
        split: spring(1, 5.5),    // 0 = disc, 1 = bars
        level: spring(1, 4.5),    // how full the shape is
        energy: spring(0, 4),     // how strongly the bars move
        size: spring(1, 8),
        text: spring(0, 9),
        flow: spring(0, 5),       // falling drops
        mark: spring(0, 7),       // check or cross
        ring: spring(0, 3.2),
        red: spring(0, 7)
    };

    const targets = {
        idle:        { split: 1, level: 1, energy: 0, size: 1,   text: 0, flow: 0, mark: 0, ring: 0, red: 0 },
        received:    { split: 0, level: 0, energy: 0, size: 1,   text: 0, flow: 0, mark: 0, ring: 0, red: 0 },
        downloading: { split: 0, level: 0, energy: 0, size: 1,   text: 1, flow: 1, mark: 0, ring: 0, red: 0 },
        converting:  { split: 1, level: 1, energy: 1, size: 1,   text: 0, flow: 0, mark: 0, ring: 0, red: 0 },
        sent:        { split: 0, level: 1, energy: 0, size: .84, text: 0, flow: 0, mark: 1, ring: 1, red: 0 },
        failed:      { split: 0, level: 1, energy: 0, size: .84, text: 0, flow: 0, mark: 1, ring: 0, red: 1 }
    };

    const lerp = (a, b, t) => a + (b - a) * t;
    const clamp = t => Math.min(1, Math.max(0, t));
    const ease = t => t * t * (3 - 2 * t);
    const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(lerp(v, b[i], t))).join()})`;

    function refresh() {
        const css = getComputedStyle(document.documentElement);
        const read = name => css.getPropertyValue(name).trim().match(/\w\w/g).map(h => parseInt(h, 16));
        colors = {
            accent: read("--accent"), on: read("--on-accent"), tint: read("--tint"),
            back: read("--accent-soft"), red: read("--alert"), redOn: read("--on-alert")
        };
        wake();
    }

    function resize() {
        const box = canvas.getBoundingClientRect();
        if (!box.width) return;
        const dpr = Math.min(devicePixelRatio || 1, 2);
        W = box.width;
        H = box.height;
        canvas.width = W * dpr;
        canvas.height = H * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (still.matches) draw();
        else wake();
    }

    function barHeight(i) {
        const env = Math.sin(Math.PI * (i + .5) / BARS) ** .8;
        const calm = 5 + 15 * env * (.55 + .45 * Math.sin(clock * 1.5 + i * .62));
        const loud = 7 + H * .33 * env * Math.abs(Math.sin(clock * 4.1 + i * .9) * .6 + Math.sin(clock * 2.7 - i * .43) * .4);
        return lerp(calm, loud, s.energy.x);
    }

    // The outline is always BARS slices. At split 0 they form a perfect disc.
    function outline(cx, cy, R) {
        const path = new Path2D();
        if (s.split.x < .003) {
            path.arc(cx, cy, R, 0, Math.PI * 2);
            return path;
        }
        const spread = Math.min(W - 56, 400);
        const half = spread / BARS * .29;

        for (let i = 0; i < BARS; i++) {
            const fromCentre = Math.abs(2 * (i + .5) / BARS - 1);
            const m = ease(clamp(s.split.x * 1.4 - .4 * fromCentre));
            const bx = ((i + .5) / BARS - .5) * spread;
            const h = barHeight(i);
            const points = [];
            for (let j = 0; j <= 8; j++) {
                const f = j / 8;
                const u = (i + f) / BARS * 2 - 1;
                const overlap = (f - .5) * (1 - m);
                points.push([
                    cx + lerp(u * R + overlap, bx + (2 * f - 1) * half, m),
                    lerp(R * Math.sqrt(Math.max(0, 1 - u * u)), h + half * Math.sqrt(1 - (2 * f - 1) ** 2), m)
                ]);
            }
            points.forEach(([x, y], j) => j ? path.lineTo(x, cy - y) : path.moveTo(x, cy - y));
            points.reverse().forEach(([x, y]) => path.lineTo(x, cy + y));
            path.closePath();
        }
        return path;
    }

    function water(y, height, speed, length) {
        const path = new Path2D();
        path.moveTo(0, H);
        for (let x = 0; x <= W + 8; x += 8) path.lineTo(x, y + Math.sin(x / length + clock * speed) * height);
        path.lineTo(W, H);
        path.closePath();
        return path;
    }

    function draw() {
        if (!W) return;
        const cx = W / 2, cy = H / 2;
        const R = Math.min(H * .37, 92) * s.size.x;
        const accent = mix(colors.accent, colors.red, clamp(s.red.x));
        const on = mix(colors.on, colors.redOn, clamp(s.red.x));
        const level = clamp(s.level.x);
        const surface = lerp(cy + R + 9, cy - R - 9, level) - ease(clamp(s.split.x)) * level * H;
        const wave = 6 * Math.sin(Math.PI * clamp(level)) + 1;

        ctx.clearRect(0, 0, W, H);

        if (s.ring.x > .01 && s.ring.x < .99) {
            ctx.globalAlpha = 1 - s.ring.x;
            ctx.strokeStyle = accent;
            ctx.lineWidth = 5 * (1 - s.ring.x) + .5;
            ctx.beginPath();
            ctx.arc(cx, cy, R + s.ring.x * 40, 0, Math.PI * 2);
            ctx.stroke();
            ctx.globalAlpha = 1;
        }

        const shape = outline(cx, cy, R);
        ctx.fillStyle = `rgb(${colors.tint})`;
        ctx.fill(shape);

        if (s.flow.x > .02) {
            ctx.fillStyle = `rgb(${colors.back})`;
            for (let i = 0; i < 12; i++) {
                const p = (clock * .75 + i / 12) % 1;
                const offset = ((i * 7) % 12 / 11 - .5) * R * 1.1;
                const y = lerp(-8, surface + 4, p * p);
                ctx.globalAlpha = clamp(s.flow.x) * clamp(p * 5);
                ctx.beginPath();
                ctx.arc(cx + offset * (1 - p * .35), y, 2.5 + (i % 3), 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }

        const label = `${Math.round(clamp(s.level.x) * 100)}%`;
        const writeLabel = color => {
            if (s.text.x < .02) return;
            ctx.globalAlpha = clamp(s.text.x);
            ctx.fillStyle = color;
            ctx.font = `700 ${Math.round(R * .5)}px Onest, system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(label, cx, cy + 2);
            ctx.globalAlpha = 1;
        };

        writeLabel(accent);
        ctx.save();
        ctx.clip(shape);
        if (level < .995) {
            ctx.fillStyle = `rgb(${colors.back})`;
            ctx.fill(water(surface - 5, wave, -1.9, 27));
            writeLabel(accent);
        }
        const front = water(surface, wave, 2.6, 22);
        ctx.fillStyle = accent;
        ctx.fill(front);
        ctx.clip(front);
        writeLabel(on);
        ctx.restore();

        const mark = clamp(s.mark.x);
        if (mark > .02) {
            const r = R * .36;
            const strokes = s.red.to
                ? [[[-r, -r], [r, r]], [[r, -r], [-r, r]]]
                : [[[-r * 1.15, r * .05], [-r * .3, r * .85], [r * 1.2, -r * .75]]];
            const length = r * 4;
            ctx.strokeStyle = on;
            ctx.lineWidth = R * .14;
            ctx.lineCap = ctx.lineJoin = "round";
            ctx.setLineDash([length * mark, length * 2]);
            for (const points of strokes) {
                ctx.beginPath();
                points.forEach(([x, y], i) => i ? ctx.lineTo(cx + x, cy + y) : ctx.moveTo(cx + x, cy + y));
                ctx.stroke();
            }
            ctx.setLineDash([]);
        }
    }

    function step(dt) {
        clock += dt;
        // The check and the ring wait until the bars have closed into a disc.
        const closed = s.split.x < .12;
        s.mark.to = closed ? targets[status].mark : 0;
        s.ring.to = closed ? targets[status].ring : 0;
        for (const p of Object.values(s)) {
            p.v += (p.k * p.k * (p.to - p.x) - 2 * p.k * p.v) * dt;
            p.x += p.v * dt;
        }
    }

    function frame(now) {
        if (document.hidden || !canvas.offsetParent) {
            running = false;
            return;
        }
        // Small fixed steps keep the springs stable after a slow frame.
        let dt = Math.min(.1, (now - last) / 1000);
        last = now;
        while (dt > 0) {
            step(Math.min(dt, 1 / 60));
            dt -= 1 / 60;
        }
        draw();

        const settled = Object.values(s).every(p => Math.abs(p.to - p.x) < .002 && Math.abs(p.v) < .002);
        if (settled && s.split.x < .12 && (status === "sent" || status === "failed")) running = false;
        else requestAnimationFrame(frame);
    }

    function wake() {
        if (still.matches) {
            for (const p of Object.values(s)) { p.x = p.to; p.v = 0; }
            draw();
            return;
        }
        if (running || document.hidden) return;
        running = true;
        last = performance.now();
        requestAnimationFrame(frame);
    }

    function set(next, percent = 0) {
        status = next;
        for (const [name, value] of Object.entries(targets[next])) s[name].to = value;
        if (next === "downloading") s.level.to = percent / 100;
        if (next !== "sent") { s.ring.x = 0; s.ring.v = 0; }
        wake();
    }

    new ResizeObserver(resize).observe(canvas);
    document.addEventListener("visibilitychange", wake);
    document.fonts.ready.then(wake);

    return { set, refresh, wake };
})();
