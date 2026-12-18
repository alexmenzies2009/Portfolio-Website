// The work section of the home page: project covers as strips side by side. Shut, a strip is dark and grey
// with the project's name up its side, like the spine of a book; the one under the pointer swells open
// in colour. The edges between them are strings: they lag behind as they move, swing to a stop, and
// give when the pointer crosses them. Only the open one is in colour: the one before goes grey at once,
// long before it has shut. Where the pointer comes onto one, a ring runs out through it along which
// the picture is engraved for a moment, as on every other picture (bands.ts). Left alone, the strips
// open one after another by themselves. They come up from the bottom, one after another: side by side
// each grows up from the foot of the stage, on top of each other (narrow screens) each from its own
// lower edge. On touch screens the stage stays put while the page scrolls on, and that opens them.
//
// How it works: one WebGL2 canvas draws the pictures, a rectangle per strip that its shader cuts out
// along two bent edges. The links are real ones and lie over it, moved along with their strips (only
// transforms); each covers the ones before it, so what can be clicked is what is seen. Nothing runs
// while nothing moves or the section is off screen. Without WebGL or with reduced motion this stays
// out of it altogether: then it is a plain accordion (WorkStrips.astro).
import { gsap, ScrollTrigger, lenis, reduced } from './motion';

/** how much of the stage the open strip takes: side by side, on top of each other */
const SHARE = { columns: 0.56, rows: 0.46 };
/** how long a strip stays open when nobody is on them (seconds) */
const STAY = 3.6;
/** the spring that opens a strip: how strong, how damped */
const OPEN = { k: 70, c: 13.5 };
/** the strings: how strong, how damped, and how far they lag behind */
const STRING = { k: 190, c: 5.5, lag: 0.045 };
/** how fast a strip takes its colour, and loses it (a second) */
const HUE = { on: 7, off: 16 };
/** the ring that runs out through a picture: how long it takes (seconds), how broad it is, from one of
    its lines to the next (px); as in bands.ts */
const RING = { time: 1.4, band: 210, gap: 5.6 };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const VERT = `#version 300 es
in vec2 aQ;
uniform vec2 uStage, uSpan;
uniform float uRows;
out vec2 vP;
void main() {
  vP = vec2(mix(uSpan.x, uSpan.y, aQ.x), aQ.y * (uRows > .5 ? uStage.x : uStage.y));
  vec2 p = (uRows > .5 ? vP.yx : vP) / uStage * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vP;                // along the row of strips, and across it (px)
out vec4 o;
uniform vec2 uStage;       // the stage (px)
uniform float uRows;       // 1: the strips lie on top of each other
uniform vec2 uEdge;        // where the strip's two edges are
uniform vec4 uBend;        // how far they are bent, and where along them (0 to 1) the most
uniform float uRound;      // its corners
uniform float uRise;       // how far it has come up (0 to 1)
uniform float uHue;        // 0: grey and dark, 1: in colour
uniform vec2 uPic, uShift; // the picture: its size, and how far it is moved (px)
uniform float uLit;        // the picture fades in once it is there
uniform float uRush;       // how far its red and blue part as it swells
uniform vec4 uRing;        // where a ring runs out from (px), how far it has got, how strong it is (0: there is none)
uniform float uDpr;
uniform sampler2D uTex;

float line(float at, float thick) {
  float off = abs(fract(at) - .5) * ${RING.gap.toFixed(1)};
  return clamp((thick * ${(RING.gap / 2).toFixed(2)} - off) * uDpr + .5, 0., 1.);
}
// a string, fixed at both ends
float bow(float v, float at) {
  return sin(1.5708 * (v < at ? v / at : (1. - v) / (1. - at)));
}

void main() {
  float across = uRows > .5 ? uStage.x : uStage.y;
  float v = clamp(vP.y / across, 0., 1.);
  float a = uEdge.x + uBend.x * bow(v, uBend.z);
  float b = uEdge.y + uBend.y * bow(v, uBend.w);
  float centre = (a + b) * .5; // (the picture keeps to it as the strip comes up)
  // coming up: side by side from the foot of the stage, on top of each other from its own lower edge
  if (uRows > .5) a = mix(b, a, uRise);
  float from = uRows > .5 ? 0. : across * (1. - uRise);
  vec2 mid = vec2(a + b, from + across) * .5, size = vec2(b - a, across - from) * .5;
  float r = min(uRound, min(size.x, size.y));
  vec2 q = abs(vP - mid) - size + r;
  float cover = clamp(.5 - (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r) * uDpr, 0., 1.);
  if (cover <= 0.) discard;

  // the picture keeps to the middle of the strip, bent as it is
  vec2 off = vec2(vP.x - centre, vP.y - across * .5);
  if (uRows > .5) off = off.yx;
  vec2 uv = .5 + (off + uShift) / uPic;
  vec2 rush = uRows > .5 ? vec2(0., uRush) : vec2(uRush, 0.);
  vec3 c = vec3(texture(uTex, uv + rush).r, texture(uTex, uv).g, texture(uTex, uv - rush).b);

  // shut: grey and dark, the darkest behind its number and name
  float grey = dot(c, vec3(.3, .59, .11));
  float dim = uRows > .5 ? mix(.5, 1., smoothstep(0., .8, v)) : mix(.6, 1., smoothstep(0., .14, v)) * mix(1., .4, smoothstep(.45, 1., v));
  vec3 shut = vec3(grey * .45 + .015) * dim;
  // open: in colour, darker at the bottom, behind its name
  float down = uRows > .5 ? clamp((vP.x - a) / max(1., b - a), 0., 1.) : v;
  vec3 open = c * mix(1., .26, smoothstep(.46, 1., down));
  // along the ring it is engraved for a moment, in lines that part into the three plates
  if (uRing.w > 0.) {
    vec2 d = (uRows > .5 ? vP.yx : vP) - uRing.xy;
    float far = max(length(d), 1.);
    float x = (uRing.z - far) / ${RING.band.toFixed(1)};
    if (x > 0. && x < 1.) {
      float deep = smoothstep(0., .2, x) * (1. - smoothstep(.28, 1., x)) * uRing.w;
      vec3 there = texture(uTex, uv - d / far * deep * 9. / uPic).rgb;
      float thick = mix(1.15, .14 + .48 * smoothstep(.02, .85, dot(there, vec3(.3, .59, .11))), deep);
      float at = far / ${RING.gap.toFixed(1)}, part = deep * .13;
      vec3 l = vec3(line(at - part, thick), line(at, thick), line(at + part, thick));
      float all = min(l.r, min(l.g, l.b)), any = max(l.r, max(l.g, l.b));
      vec3 plates = (1. - (1. - l.r * vec3(.098, .827, .878)) * (1. - l.g * vec3(1., .8, .302)) * (1. - l.b * vec3(1., .478, .761))) * max(max(there.r, max(there.g, there.b)), .35);
      open = mix(plates, there, all / max(any, .001)) * any;
    }
  }
  o = vec4(mix(vec3(.071, .071, .075), mix(shut, open, uHue), uLit) * cover, cover);
}`;

const UNIFORMS = ['uStage', 'uSpan', 'uRows', 'uEdge', 'uBend', 'uRound', 'uRise', 'uHue', 'uPic', 'uShift', 'uLit', 'uRush', 'uRing', 'uDpr', 'uTex'] as const;

export function initStrips() {
  const root = document.querySelector<HTMLElement>('[data-strips]');
  const stage = root?.querySelector<HTMLElement>('[data-strips-stage]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-strips-canvas]');
  if (!root || !stage || !canvas || reduced || !('WebGL2RenderingContext' in window)) return;
  root.classList.add('is-live');
  // set up a good screen before they come into view, not while the page starts
  once(stage, { rootMargin: '120% 0px' }, () => {
    if (!run(root, stage, canvas)) root.classList.remove('is-live');
  });
}

/** Does something the first time an element comes into view. */
function once(el: HTMLElement, options: IntersectionObserverInit, then: () => void) {
  const io = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    io.disconnect();
    then();
  }, options);
  io.observe(el);
}

/** Says whether it could. */
function run(root: HTMLElement, stage: HTMLElement, canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!context) return false;
  const gl = context;
  const strips = [...root.querySelectorAll<HTMLElement>('[data-strip]')].map((el) => ({
    el,
    link: el.querySelector<HTMLAnchorElement>('a')!,
    name: el.querySelector<HTMLElement>('[data-strip-name]')!,
    cap: el.querySelector<HTMLElement>('[data-strip-cap]')!,
    img: el.querySelector<HTMLImageElement>('img')!,
    /** the spot in the picture that matters (0 to 1) */
    focus: (el.dataset.focus || '0.5 0.5').split(' ').map(Number),
    /** 0 is shut, 1 is open; and how fast that changes */
    open: 0,
    v: 0,
    /** how far it is in colour */
    hue: 0,
    rise: 0,
    lit: 0,
    tex: null as WebGLTexture | null,
    ratio: 1.5,
    /** how far its name is moved along with the bend, and its caption with its edge */
    sway: 0,
    ride: 0,
  }));
  type Strip = (typeof strips)[number];
  const n = strips.length;
  /** The strings between the strips (the first and the last are the stage's sides and stay put): where
      each is and was, how far it is pulled (px) and where along it, and how fast that changes. */
  const strings = Array.from({ length: n + 1 }, () => ({ x: 0, was: 0, pull: 0, v: 0, at: 0.5 }));
  let active = -1; // the open one
  /** the strip a ring runs through (-1: none), where from (on the stage, px), how far it has to go, how far it has got (0 to 1) */
  const ring = { i: -1, x: 0, y: 0, far: 1, t: 0 };

  /* ---------- set-up ---------- */
  let u = {} as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  let blank: WebGLTexture | null = null;
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const setUp = () => {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, 'aQ');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('strips:', gl.getProgramInfoLog(prog), ...(gl.getAttachedShaders(prog) ?? []).map((s) => gl.getShaderInfoLog(s)));
      return false;
    }
    gl.useProgram(prog);
    u = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(prog, name)])) as typeof u;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    blank = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([18, 18, 19, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    return true;
  };
  if (!n || !setUp()) return false;

  /* ---------- sizes ---------- */
  let W = 1, H = 1, dpr = 1;
  let rows = false;
  let gap = 8, round = 14;
  let along = 1; // what there is to share out between the strips
  let big = 1; // what the open one gets of it
  let most = 60; // how far a string bends at the most
  const size = () => {
    W = Math.max(1, stage.clientWidth);
    H = Math.max(1, stage.clientHeight);
    rows = W < 700 || W < H;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gap = clamp(W * 0.005, 5, 9);
    round = clamp(6 + innerWidth * 0.007, 10, 20); // --radius
    along = (rows ? H : W) - gap * (n - 1);
    big = along * (rows ? SHARE.rows : SHARE.columns);
    most = clamp(along * 0.06, 24, 90);
    root.classList.toggle('is-rows', rows);
    root.style.setProperty('--open', `${big.toFixed(1)}px`);
    root.style.setProperty('--shut', `${((along - big) / (n - 1)).toFixed(1)}px`);
    lay();
    strings.forEach((s) => (s.was = s.x));
    gl.uniform2f(u.uStage, W, H);
    gl.uniform1f(u.uRows, rows ? 1 : 0);
    gl.uniform1f(u.uRound, round);
    gl.uniform1f(u.uDpr, dpr);
  };
  /** Shares the stage out: each strip gets the more of it the further it is open. */
  const lay = () => {
    const share = big / along;
    const more = (n * share - 1) / (1 - share);
    const part = along / (n + more * strips.reduce((sum, s) => sum + s.open, 0));
    let x = -gap / 2;
    strings[0].x = x;
    strips.forEach((s, i) => {
      x += part * (1 + more * s.open) + gap;
      strings[i + 1].x = x;
    });
  };

  /* ---------- pictures ---------- */
  /** Fetches a picture, as large as it is shown, and readies it for drawing (decoded off the main thread). */
  const load = async (s: Strip) => {
    const ratio = Number(s.img.getAttribute('width')) / Number(s.img.getAttribute('height')) || 1.5;
    const need = Math.max(rows ? W : big, (rows ? big : H) * ratio) * dpr;
    const files = [...s.img.srcset.matchAll(/(\S+) (\d+)w/g)].map((m) => ({ src: m[1], w: Number(m[2]) })).sort((a, b) => a.w - b.w);
    const src = (files.find((f) => f.w >= need * 0.95) ?? files.at(-1))?.src ?? s.img.src;
    const img = await createImageBitmap(await (await fetch(src)).blob());
    if (gl.isContextLost()) return;
    s.tex = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    s.ratio = img.width / img.height;
    img.close();
    gsap.to(s, { lit: 1, duration: 0.7, ease: 'sine.out', onUpdate: wake });
  };
  const loadAll = () => strips.reduce((before, s) => before.then(() => load(s)).catch(() => {}), Promise.resolve());

  /* ---------- every frame ---------- */
  const look = { x: 0, y: 0, toX: 0, toY: 0 }; // where in the open strip the pointer is (-1 to 1)
  const step = (dt: number) => {
    strips.forEach((s, i) => {
      s.v += (((i === active ? 1 : 0) - s.open) * OPEN.k - s.v * OPEN.c) * dt;
      s.open += s.v * dt;
      const on = i === active ? 1 : 0;
      s.hue += (on - s.hue) * (1 - Math.exp(-(on ? HUE.on : HUE.off) * dt));
    });
    if (ring.i >= 0) {
      ring.t += dt / (RING.time * clamp(ring.far / 520, 0.85, 1.35));
      if (ring.t >= 1) ring.i = -1;
    }
    lay();
    for (let k = 1; k < n; k++) {
      const s = strings[k];
      const speed = (s.x - s.was) / dt;
      s.was = s.x;
      s.v += (-(s.pull + speed * STRING.lag) * STRING.k - s.v * STRING.c) * dt;
      s.pull += s.v * dt;
    }
  };
  const draw = () => {
    if (gl.isContextLost()) return;
    gl.clear(gl.COLOR_BUFFER_BIT);
    const w = rows ? W : big, h = rows ? big : H; // the open strip
    const bends = strings.map((s) => most * Math.tanh(s.pull / most));
    strips.forEach((s, i) => {
      const a = strings[i], b = strings[i + 1];
      const l = a.x + gap / 2, r = b.x - gap / 2;
      s.el.style.transform = rows ? `translate3d(0,${l.toFixed(2)}px,0)` : `translate3d(${l.toFixed(2)}px,0,0)`;
      const sway = (bends[i] + bends[i + 1]) * 0.22; // its name lies near the end, where the bend is slight
      if (Math.abs(sway - s.sway) > 0.1) {
        s.sway = sway;
        s.name.style.translate = rows ? `0 ${sway.toFixed(1)}px` : `${sway.toFixed(1)}px 0`;
      }
      const ride = rows ? r - l - big : 0; // on top of each other, its caption keeps to its lower edge
      if (Math.abs(ride - s.ride) > 0.1) {
        s.ride = ride;
        s.cap.style.translate = `0 ${ride.toFixed(1)}px`;
      }
      // the picture fills the open strip, a little closer up while it is shut, then also as near as
      // it goes to the spot that matters
      const open = clamp(s.open, 0, 1);
      const zoom = 1.17 - 0.13 * open;
      const pw = Math.max(w, h * s.ratio) * zoom, ph = pw / s.ratio;
      const spareX = Math.max(0, pw - (rows ? W : r - l)) / 2, spareY = Math.max(0, ph - (rows ? r - l : H)) / 2;
      const x = clamp((s.focus[0] - 0.5) * pw, -spareX, spareX), y = clamp((s.focus[1] - 0.5) * ph, -spareY, spareY);
      gl.bindTexture(gl.TEXTURE_2D, s.tex ?? blank);
      gl.uniform2f(u.uSpan, l + Math.min(0, bends[i]) - 1, r + Math.max(0, bends[i + 1]) + 1);
      gl.uniform2f(u.uEdge, l, r);
      gl.uniform4f(u.uBend, bends[i], bends[i + 1], a.at, b.at);
      gl.uniform2f(u.uPic, pw, ph);
      gl.uniform2f(u.uShift, x + look.x * w * 0.016 * open, y + look.y * h * 0.016 * open);
      gl.uniform1f(u.uRise, s.rise);
      gl.uniform1f(u.uHue, clamp(s.hue, 0, 1));
      gl.uniform1f(u.uLit, s.lit);
      gl.uniform1f(u.uRush, clamp(s.v * 0.0012, -0.008, 0.008));
      const gone = Math.sin((Math.PI / 2) * ring.t);
      gl.uniform4f(u.uRing, ring.x, ring.y, gone * (ring.far + RING.band), i === ring.i ? 1 - 0.55 * gone : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  };
  const still = () =>
    ring.i < 0 &&
    strips.every((s, i) => Math.abs(s.v) < 0.002 && Math.abs((i === active ? 1 : 0) - s.open) < 0.0005 && Math.abs((i === active ? 1 : 0) - s.hue) < 0.002) &&
    strings.every((s) => Math.abs(s.pull) < 0.1 && Math.abs(s.v) < 1) &&
    Math.abs(look.toX - look.x) + Math.abs(look.toY - look.y) < 0.004;

  let visible = false;
  let running = false;
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240));
    for (let i = 0; i < steps; i++) step(dt / steps);
    const ease = 1 - Math.exp(-7 * dt);
    look.x += (look.toX - look.x) * ease;
    look.y += (look.toY - look.y) * ease;
    draw();
    if (still()) rest();
  };
  function wake() {
    if (running || !visible) return;
    running = true;
    gsap.ticker.add(tick);
  }
  const rest = () => {
    running = false;
    gsap.ticker.remove(tick);
  };

  /* ---------- opening and shutting ---------- */
  let up = false; // they have come up
  let wanted = 0; // the one to open once they have
  const open = (i: number) => {
    wanted = i;
    if (!up || i === active) return;
    active = i;
    strips.forEach((s, k) => s.el.classList.toggle('is-open', k === i));
    wake();
  };
  const pinned = matchMedia('(hover: none)').matches; // the scrolling opens them
  let held = false; // the pointer or the keyboard is on them
  let next: gsap.core.Tween | undefined;
  /** Left alone, the next one opens after a while. */
  const wait = () => {
    next?.kill();
    if (pinned || held || !visible || !up) return;
    next = gsap.delayedCall(STAY, () => {
      open((active + 1) % n);
      wait();
    });
  };
  /** The first time they are seen, they come up one after another. */
  const comeUp = () => {
    strips.forEach((s, i) => {
      const delay = i * 0.06;
      gsap.to(s, { rise: 1, duration: 1.1, delay, ease: 'expo.out', onUpdate: wake });
      if (i) gsap.delayedCall(delay + 0.1, () => (strings[i].v += (i % 2 ? 1 : -1) * most * 5));
    });
    gsap.delayedCall(0.5 + n * 0.06, () => {
      up = true;
      root.classList.add('is-up');
      open(wanted);
      wait();
    });
  };

  /** The cursor takes the colour of the project under it. Only the cursor, not the whole page as
      elsewhere (data-accent): that restyles everything, and here they follow each other quickly. */
  const cursor = document.querySelector<HTMLElement>('.cursor');
  const tint = (colour = '') => {
    if (colour) cursor?.style.setProperty('--accent', colour);
    else cursor?.style.removeProperty('--accent');
    if (colour) cursor?.style.setProperty('--on-accent', '#09090a');
    else cursor?.style.removeProperty('--on-accent');
  };

  /* ---------- pointer, keyboard, scrolling ---------- */
  let left = 0, top = 0; // the stage on the page
  let last = { x: -1, y: -1 };
  stage.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    const box = stage.getBoundingClientRect();
    left = box.left + scrollX;
    top = box.top + scrollY;
    held = true;
    wait();
  });
  stage.addEventListener('pointerleave', () => {
    last = { x: -1, y: -1 };
    held = stage.contains(document.activeElement);
    look.toX = look.toY = 0;
    tint();
    wake();
    wait();
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const x = e.pageX - left, y = e.pageY - top;
    const at = { x: rows ? y : x, y: clamp(rows ? x / W : y / H, 0, 1) };
    // a string it crosses is pulled along
    if (last.x >= 0) {
      for (let k = 1; k < n; k++) {
        const s = strings[k];
        if ((last.x - s.x) * (at.x - s.x) >= 0) continue;
        s.v += clamp((at.x - last.x) * 40, -most * 16, most * 16);
        s.at = clamp(at.y, 0.15, 0.85);
      }
    }
    last = at;
    if (active >= 0) {
      const a = strings[active].x, b = strings[active + 1].x;
      const p = clamp(((at.x - a) / Math.max(1, b - a)) * 2 - 1, -1, 1), q = at.y * 2 - 1;
      look.toX = rows ? q : p;
      look.toY = rows ? p : q;
    }
    wake();
  });
  // (a ring where the pointer comes onto one; not while the page is scrolled under it)
  let ringing = 0;
  const sendRing = (i: number, x: number, y: number) => {
    clearTimeout(ringing);
    ringing = window.setTimeout(() => {
      if (active !== i || !strips[i].tex) return;
      if (Math.abs(lenis?.velocity ?? 0) > 2) return;
      const far = rows ? Math.hypot(Math.max(x, W - x), big) : Math.hypot(big, Math.max(y, H - y));
      Object.assign(ring, { i, x, y, far: Math.min(far, Math.hypot(W, H)), t: 0 });
      wake();
    }, 70);
  };
  strips.forEach((s, i) => {
    s.el.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      open(i);
      tint(s.link.dataset.tint);
      if (e.pointerType === 'mouse' && up) sendRing(i, e.pageX - left, e.pageY - top);
    });
    s.link.addEventListener('focus', () => {
      if (!s.link.matches(':focus-visible')) return;
      held = true;
      open(i);
      wait();
    });
    s.link.addEventListener('blur', () => {
      held = false;
      wait();
    });
  });
  if (pinned) {
    ScrollTrigger.create({
      trigger: root,
      start: () => `top ${parseFloat(getComputedStyle(stage).top) || 0}px`,
      end: () => `+=${Math.max(1, root.offsetHeight - stage.offsetHeight)}`,
      onUpdate: (self) => open(Math.min(n - 1, Math.floor(self.progress * n))),
    });
  }

  /* ---------- start ---------- */
  size();
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    rest();
    strips.forEach((s) => Object.assign(s, { tex: null, lit: 0 }));
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!setUp()) return root.classList.remove('is-live');
    size();
    draw();
    loadAll();
  });
  let first = true;
  new ResizeObserver(() => {
    if (first) return void (first = false);
    size();
    draw(); // a resized canvas is empty: filled again before it is shown
    wake();
  }).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) wake();
    else rest();
    wait();
  }).observe(stage);
  loadAll();
  once(stage, { threshold: 0.2 }, comeUp);
  return true;
}
