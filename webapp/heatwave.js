// =====================================================================
// HEATWAVE BACKGROUND
// Plain JS version of the Heatwave component from React Bits
// (https://reactbits.dev). The shader is theirs, unchanged.
//
//   Heatwave.refresh()  read the colours again after a theme change
//   Heatwave.pulse()    send a wave of heat out from the source
//
// Colours come from --heat in style.css, coolest to hottest.
// =====================================================================

const Heatwave = (() => {
    const OPTIONS = {
        tilt: 0, spacing: 1, spread: 1.25, stretch: 1, sharpness: 1, heat: 1,
        fill: .3, haze: .25, shimmer: 0, speed: .8, grain: .06, fade: 0,
        mouseStrength: 1, maxDpr: 1.25
    };
    const MAX_COLORS = 8, MAX_WAVES = 3;
    const INTRO_SECONDS = 3.4, WAVE_SECONDS = 2.8;
    const SOURCE = { x: .5, y: .08 };   // bottom centre

    const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

    const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uColors[${MAX_COLORS}];
uniform float uColorCount;
uniform vec4 uBackground;
uniform vec2 uOrigin;
uniform float uScale;
uniform float uAngle;
uniform float uSpacing;
uniform float uSpread;
uniform float uStretch;
uniform float uSharpness;
uniform float uHeat;
uniform float uFill;
uniform float uHaze;
uniform float uGrain;
uniform float uSeed;
uniform float uShimmer;
uniform float uFlow;
uniform vec4 uCursor;
uniform vec2 uDrag;
uniform vec2 uWaves[${MAX_WAVES}];
uniform vec2 uIntro;
uniform float uFade;
uniform float uOpacity;
out vec4 outColor;

uint hashu(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u; return x;
}
float hash12(vec2 p) {
  ivec2 c = ivec2(floor(p));
  uint h = hashu(uint(c.x) * 0x9e3779b9u ^ hashu(uint(c.y) + 0x7f4a7c15u));
  return float(h) / 4294967295.0;
}
float speckle(vec2 p) {
  ivec2 c = ivec2(floor(p));
  uint h = hashu(uint(c.x) * 0x9e3779b9u ^ hashu(uint(c.y) + 0x7f4a7c15u + uint(uSeed) * 0x632be5abu));
  return float(h) / 4294967295.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec4 ramp(float v) {
  float x = clamp(v, 0.0, 1.0) * uColorCount;
  vec3 c = vec3(0.0);
  float keep = 1.0;
  for (int i = 0; i < ${MAX_COLORS}; i++) {
    if (float(i) >= uColorCount) break;
    float w = smoothstep(float(i), float(i) + 1.0, x);
    c = mix(c, uColors[i], w);
    keep *= 1.0 - w;
  }
  return vec4(c, 1.0 - keep);
}

float feather(float x, float w) {
  if (w <= 0.0) return 1.0;
  float t = clamp(min(x, 1.0 - x) / w, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

void main() {
  vec2 R  = max(uRes, vec2(1.0));
  vec2 uv = gl_FragCoord.xy / R;
  float t = uTime;

  vec2 P = (uv - uOrigin) * vec2(R.x / R.y, 1.0) * uScale;
  vec2 toCursor = P - uCursor.xy;
  float spot = dot(toCursor, toCursor);
  float near = exp(-spot / 0.035);
  P -= toCursor * uCursor.w * near + uDrag * exp(-spot / 0.07);
  if (uShimmer > 0.0) {
    vec2 drift = vec2(0.0, -uFlow);
    float n1 = noise(P * vec2(6.0, 4.0) + drift) + 0.5 * noise(P * vec2(13.0, 9.0) + drift * 1.7 + 17.0);
    float n2 = noise(P * vec2(5.0, 7.0) + drift * 1.3 + 31.0);
    P += uShimmer * vec2(0.02 * (n1 - 0.75), 0.01 * (n2 - 0.5));
  }
  float ca = cos(uAngle);
  float sa = sin(uAngle);
  P = vec2(ca * P.x - sa * P.y, sa * P.x + ca * P.y);
  vec2 Q = P * vec2(uStretch, 1.0);
  float r  = length(Q);
  float th = atan(Q.x, Q.y);

  float rise = pow(max(r, 1e-4), 0.65) * 6.5;
  float u = rise / uSpacing - t * 0.15;
  float f = fract(u);

  float sp = f < 0.6 ? 0.5 * f / 0.6 : 0.5 + 0.5 * (f - 0.6) / 0.4;

  float ang  = exp(-pow(abs(th) / (0.68 * uSpread), 2.4));
  float wave = pow(sin(3.14159265 * sp), (1.6 + 2.6 * (1.0 - ang)) * uSharpness);

  float amp = 0.55 + 0.10 * smoothstep(0.14, 0.28, r)
                   + 0.10 * smoothstep(0.28, 0.43, r)
                   + 0.13 * smoothstep(0.43, 0.63, r)
                   + 0.12 * smoothstep(0.63, 0.85, r);
  float core = smoothstep(0.02, 0.12, r);
  amp *= core;

  float floorv = uFill * smoothstep(0.45, 0.85, r);
  float v = amp * ang * mix(wave, 1.0, floorv);
  v += uHaze * exp(-pow(th / uSpread, 2.0)) * smoothstep(0.03, 0.3, r);
  v *= uHeat;

  for (int k = 0; k < ${MAX_WAVES}; k++) {
    vec2 pulse = uWaves[k];
    if (pulse.y <= 0.0) continue;
    float band = rise - pulse.x;
    v += pulse.y * exp(-band * band / 0.2) * ang * core * mix(0.35, 1.0, wave);
  }
  v *= 1.0 + uCursor.z * near;
  v += uCursor.z * near * 0.05 * ang;
  v *= 1.0 - smoothstep(uIntro.x - 1.1, uIntro.x, rise);
  v += uIntro.y * exp(-pow((rise - uIntro.x + 0.45) / 0.4, 2.0)) * ang * core * mix(0.3, 1.0, wave) * 0.5;

  vec4 ink = ramp(v);
  ink *= feather(uv.x, uFade * 0.34) * feather(uv.y, uFade * 0.44);
  float speck = (speckle(gl_FragCoord.xy) - 0.5) * uGrain + (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  if (uBackground.a > 0.5) {
    vec3 col = ink.rgb + uBackground.rgb * (1.0 - ink.a) + speck;
    outColor = vec4(clamp(col, 0.0, 1.0), 1.0) * uOpacity;
    return;
  }
  vec3 col = ink.rgb + speck * ink.a;
  outColor = vec4(clamp(col, 0.0, ink.a), ink.a) * uOpacity;
}`;

    const canvas = document.getElementById("heatwave");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

    let gl, program, uniforms, raf = 0, last = 0, width = 1, height = 1;
    let time = 0, clock = 0, frameId = 0, surge = 0, waves = [];
    let intro = reduce.matches ? INTRO_SECONDS + 1 : 0;
    let colors = new Float32Array(MAX_COLORS * 3), colorCount = 1, ground = [0, 0, 0];
    const pointer = { x: .5, y: .5, inside: false };
    const cursor = { x: .5, y: .5, glow: 0, energy: 0 };
    const trail = { x: .5, y: .5 };
    const drag = { x: 0, y: 0 };

    function setup() {
        gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
        if (!gl) return false;   // the plain page colour stays

        const compile = (type, source) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            return shader;
        };
        program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            if (!gl.isContextLost()) console.error("Heatwave:", gl.getProgramInfoLog(program));
            return false;
        }
        gl.useProgram(program);
        gl.bindVertexArray(gl.createVertexArray());
        uniforms = new Proxy({}, {
            get: (cache, name) => name in cache ? cache[name] : cache[name] = gl.getUniformLocation(program, name)
        });
        return true;
    }

    function render() {
        if (!program || gl.isContextLost()) return;
        const u = uniforms, o = OPTIONS, aspect = width / height;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u.uRes, canvas.width, canvas.height);
        gl.uniform1f(u.uTime, time);
        gl.uniform3fv(u.uColors, colors);
        gl.uniform1f(u.uColorCount, colorCount);
        gl.uniform4f(u.uBackground, ...ground, 1);
        gl.uniform2f(u.uOrigin, SOURCE.x, SOURCE.y);
        gl.uniform1f(u.uScale, 1);
        gl.uniform1f(u.uAngle, o.tilt * Math.PI / 180);
        gl.uniform1f(u.uSpacing, o.spacing);
        gl.uniform1f(u.uSpread, o.spread);
        gl.uniform1f(u.uStretch, .68 / o.stretch);
        gl.uniform1f(u.uSharpness, o.sharpness);
        gl.uniform1f(u.uHeat, o.heat);
        gl.uniform1f(u.uFill, o.fill);
        gl.uniform1f(u.uHaze, o.haze * .1);
        gl.uniform1f(u.uGrain, o.grain);
        gl.uniform1f(u.uSeed, frameId);
        gl.uniform1f(u.uShimmer, o.shimmer);
        gl.uniform1f(u.uFlow, clock);
        gl.uniform4f(u.uCursor,
            (cursor.x - SOURCE.x) * aspect, cursor.y - SOURCE.y,
            cursor.glow * o.mouseStrength * (.28 + .5 * cursor.energy),
            cursor.glow * Math.min(.3, .1 * o.mouseStrength));
        gl.uniform2f(u.uDrag, drag.x * aspect, drag.y);

        const waveData = new Float32Array(MAX_WAVES * 2);
        waves.forEach((start, i) => {
            const age = clock - start;
            waveData[i * 2] = -.4 + age * 3.8;
            waveData[i * 2 + 1] = .7 * clamp(1 - age / WAVE_SECONDS, 0, 1) ** 1.6;
        });
        gl.uniform2fv(u.uWaves, waveData);

        const ramp = clamp(intro / INTRO_SECONDS, 0, 1);
        const eased = 1 - (1 - ramp) ** 2;
        gl.uniform2f(u.uIntro, ramp >= 1 ? 1000 : -.6 + eased * 10.6, ramp >= 1 ? 0 : 1 - eased);
        gl.uniform1f(u.uFade, o.fade);
        gl.uniform1f(u.uOpacity, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function moveCursor(dt) {
        const aspect = width / height;
        if (pointer.inside) {
            const follow = 1 - Math.exp(-dt / .06);
            const stepX = (pointer.x - cursor.x) * follow;
            const stepY = (pointer.y - cursor.y) * follow;
            cursor.x += stepX;
            cursor.y += stepY;
            const pace = Math.hypot(stepX * aspect, stepY) / dt;
            cursor.energy += (Math.min(1, pace * .8) - cursor.energy) * (1 - Math.exp(-dt / .25));
        } else {
            cursor.energy *= Math.exp(-dt / .4);
        }
        const lag = 1 - Math.exp(-dt / .22);
        trail.x += (cursor.x - trail.x) * lag;
        trail.y += (cursor.y - trail.y) * lag;
        const limit = .035 * Math.min(OPTIONS.mouseStrength, 2) * cursor.glow;
        const pullX = (cursor.x - trail.x) * .7, pullY = (cursor.y - trail.y) * .7;
        const pull = Math.hypot(pullX * aspect, pullY);
        const scale = pull > limit ? limit / pull : 1;
        drag.x = pullX * scale;
        drag.y = pullY * scale;
        cursor.glow += ((pointer.inside ? 1 : 0) - cursor.glow) * (1 - Math.exp(-dt / (pointer.inside ? .3 : .55)));
    }

    function frame(now) {
        raf = 0;
        if (document.hidden || reduce.matches || gl.isContextLost()) { last = 0; return; }
        const dt = last ? Math.min(.05, (now - last) / 1000) : 0;
        last = now;
        clock += dt;
        intro += dt;
        frameId = (frameId + 1) % 4096;
        surge *= Math.exp(-dt / .6);
        time += dt * OPTIONS.speed * (1 + surge * 2.5);
        waves = waves.filter(start => clock - start < WAVE_SECONDS);
        if (dt > 0) moveCursor(dt);
        render();
        raf = requestAnimationFrame(frame);
    }

    function wake() {
        if (!program) return;
        if (reduce.matches) render();
        else if (!raf) raf = requestAnimationFrame(frame);
    }

    function resize() {
        width = Math.max(1, canvas.clientWidth);
        height = Math.max(1, canvas.clientHeight);
        const dpr = Math.min(devicePixelRatio || 1, OPTIONS.maxDpr);
        const w = Math.round(width * dpr), h = Math.round(height * dpr);
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
        }
        render();
    }

    function refresh() {
        const css = getComputedStyle(document.documentElement);
        const rgb = hex => hex.match(/\w\w/g).map(h => parseInt(h, 16) / 255);
        const list = css.getPropertyValue("--heat").trim().split(/\s+/).slice(0, MAX_COLORS);
        colors = new Float32Array(MAX_COLORS * 3);
        list.forEach((color, i) => colors.set(rgb(color), i * 3));
        colorCount = list.length;
        ground = rgb(css.getPropertyValue("--ground").trim());
        render();
    }

    function pulse() {
        if (!program || reduce.matches) return;
        surge = Math.min(1.5, surge + 1);
        waves.push(clock);
        if (waves.length > MAX_WAVES) waves.shift();
        wake();
    }

    if (setup()) {
        refresh();
        new ResizeObserver(resize).observe(canvas);
        addEventListener("pointermove", event => {
            // On touch the cursor effect would stick to the last finger position.
            if (event.pointerType !== "mouse") return;
            pointer.x = event.clientX / width;
            pointer.y = 1 - event.clientY / height;
            if (!pointer.inside && cursor.glow < .05) {
                cursor.x = trail.x = pointer.x;
                cursor.y = trail.y = pointer.y;
            }
            pointer.inside = true;
        }, { passive: true });
        document.documentElement.addEventListener("pointerleave", () => { pointer.inside = false; });
        addEventListener("click", event => {
            if (!event.target.closest("a, button, input, label")) pulse();
        });
        document.addEventListener("visibilitychange", wake);
        canvas.addEventListener("webglcontextlost", event => event.preventDefault());
        canvas.addEventListener("webglcontextrestored", () => { if (setup()) { resize(); wake(); } });
        resize();
        wake();
    } else {
        program = null;
        canvas.hidden = true;
    }

    return { refresh, pulse };
})();
