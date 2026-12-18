// The Playground: one canvas that stays put while the page scrolls on.
//
// First the word, in ten living letters: each comes out of noise, the way a picture made with AI does,
// and then moves (all of them are in one video, the loop); the one under the pointer goes back to noise
// and comes out of it again. The O is an eye that looks at the pointer. Scrolling flies into it, and on through Alex's pieces in one go
// (film.ts), until the lids close.
//
// The letters lie where their buttons do (playground.astro sets them; a click opens the picture), so
// without WebGL or with reduced motion those buttons, with their pictures, are the word.
//
// Coming from another page, the rings open it as they do every page (sweep.ts), once the letters are
// there; each letter comes out of its noise as their edge gets to it.
import { gsap, lenis, reduced } from './motion';
import { film as openFilm } from './film';
import { whenStarted } from './stretch';
import { onceOpen, passes } from './opening';
import { sweep } from './sweep';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** in the first picture of the film: the middle of the eye, and how far out the iris goes (in its widths) */
const EYE = { x: 0.5031, y: 0.4984, iris: 0.186 };
const SHAPE = 16 / 9;
/** how long a letter takes to come out of the noise, and from one to the next (seconds); and once the
 * pointer is on it, how far back it goes, how long that takes then, and how far its plates part */
const FORM = { long: 1.7, next: 0.11, back: 0.3, again: 1.1, split: 0.035 };
/** how far from a piece (in flights) the film stands still on it, and the piece itself is seen, sharper
 * than the film can be */
const HOLD = 0.1;
/** how much of a picture's width a phone held upright gets to see */
const SLIM = 416 / 1280;
/** On a phone held upright, where the film lies: the video model drew the eye it starts with a little
 * left of the middle of what a phone sees (see FIT), so there the film is moved right (`x`, in the
 * widths of the whole picture), and a little up (`y`, in screen heights: the owner asked for both), and
 * made as much larger as it takes to cover the screen still (`grow`). */
const UPRIGHT = { x: 0.006, y: -0.015, grow: 1.032 };
/** How each piece lies on the film's frames: the video model made its pictures a little smaller, flatter
 * and higher up than the piece it was given (some 3%), so the still, seen in their place, is laid the
 * same way, or it does not line up with them (a doubled picture as one fades into the other). For each
 * still, on the last frame of the flight that comes to it and on the first of the one that leaves it:
 * its scale across and down, and how far it is moved (in its widths and heights), measured by laying
 * one over the other where they match best. A film made again has to be measured again. */
const FIT: [number[], number[]][] = [
  [[1.022, 1.043, 0.009, 0.0326], [1.016, 1.037, 0.009, 0.0328]],
  [[1.015, 1.037, 0.009, 0.0158], [1.013, 1.034, 0.0088, 0.0153]],
  [[1.0165, 1.0385, 0.009, 0.016], [1.0135, 1.0345, 0.009, 0.016]],
  [[1.016, 1.037, 0.009, 0.0328], [1.016, 1.036, 0.009, 0.0333]],
  [[1.0185, 1.0365, 0.0093, 0.0333], [1.0185, 1.0365, 0.009, 0.0328]],
  [[1.015, 1.035, 0.009, 0.033], [1.015, 1.036, 0.0093, 0.0328]],
  [[1.024, 1.042, 0.009, 0.0333], [1.016, 1.035, 0.009, 0.0328]],
  [[1.019, 1.039, 0.009, 0.0328], [1.017, 1.038, 0.009, 0.0325]],
];
const AS_IS = [1, 1, 0, 0];
/** the letters in the loop: five in a row */
const LOOP = 'playgrund';

const VERT = `#version 300 es
layout(location = 0) in vec2 aQ;
uniform vec2 uStage;
uniform vec4 uBox;         // where it lies (px): left, top, width, height
out vec2 vQ;
out vec2 vP;
void main() {
  vQ = aQ;
  vP = uBox.xy + aQ * uBox.zw;
  vec2 p = vP / uStage * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
}`;

const LETTER = `#version 300 es
precision highp float;
in vec2 vQ;
in vec2 vP;
out vec4 o;
uniform sampler2D uStill, uLoop;
uniform vec4 uCell;        // its place in the loop
uniform float uLive;       // the loop: 0 not there, 1 there
uniform float uForm;       // out of the noise: 0 to 1
uniform float uSplit;      // how far its plates are apart
uniform float uFade, uTime;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 still(vec2 q, float lod) { return textureLod(uStill, q, lod).rgb; }
vec3 loop(vec2 q) { return textureLod(uLoop, uCell.xy + clamp(q, .004, .996) * uCell.zw, 0.).rgb; }
vec3 pick(vec2 q) { return uLive <= 0. ? still(q, 0.) : uLive >= 1. ? loop(q) : mix(still(q, 0.), loop(q), uLive); }
void main() {
  vec3 c;
  if (uForm < 1.) {
    // a few steps, each with less noise and more of the picture
    float s = floor(uForm * 16.) / 16.;
    float left = 1. - s;
    vec3 soft = still(vQ, 7. * pow(left, 1.25));
    vec2 at = floor(vP / mix(2., 7., left));
    vec3 grain = vec3(hash(at + s * 91.), hash(at + 17.3 + s * 57.), hash(at + 41.7 + s * 33.));
    float there = smoothstep(.015, .2, dot(still(vQ, 5.5), vec3(.33)));
    c = mix(soft, (soft * .7 + grain * .55) * there, smoothstep(0., .9, left)) * smoothstep(0., .12, uForm);
  } else if (abs(uSplit) > .0004) {
    vec2 d = vec2(uSplit, 0.);
    vec3 a = pick(vQ + d), b = pick(vQ), e = pick(vQ - d);
    c = vec3(a.r, b.g, e.b);
  } else c = pick(vQ);
  // (what is nearly black in a video is black)
  c = max(c - .022, 0.) * 1.0225;
  vec2 e = smoothstep(vec2(0.), vec2(.03), vQ) * smoothstep(vec2(0.), vec2(.03), 1. - vQ);
  o = vec4(c * uFade * e.x * e.y, 1.);
}`;

const FILM = `#version 300 es
precision highp float;
in vec2 vQ;
in vec2 vP;
out vec4 o;
uniform vec2 uStage;
uniform sampler2D uA, uB;
uniform float uMix;
uniform vec3 uView;        // the middle of the eye (px), and how wide the picture is (px)
uniform vec2 uEye;
uniform float uShape;      // how much wider than high the picture is
uniform vec2 uMask;        // how far from there it is seen, and how softly that ends (in its widths)
uniform float uEdge;       // how softly it ends at its own edges
uniform vec2 uLook;        // where the eye looks
uniform float uSplit;      // how far the plates are apart, outwards
uniform float uShade;      // darker at the bottom, behind the words
uniform float uForm, uTime;
uniform vec2 uLids;        // how far they are open (px), how far they are pulled
uniform sampler2D uTrail;  // where the pointer has been (how noisy it is there)
uniform sampler2D uStill;  // the piece it has come to
uniform vec2 uSharp;       // how much of that is seen instead, and how much of its width
uniform vec4 uFit;         // how it lies on the frames: its scale across and down, how far it is moved
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 at(vec2 uv) {
  vec3 c = uMix <= 0. ? textureLod(uA, uv, 0.).rgb : mix(textureLod(uA, uv, 0.).rgb, textureLod(uB, uv, 0.).rgb, uMix);
  if (uSharp.x <= 0.) return c;
  vec2 s = .5 + (vec2(.5 + (uv.x - .5) * uSharp.y, uv.y) - .5) * uFit.xy + uFit.zw;
  // (where the frames go further than the piece, they stay)
  vec2 there = smoothstep(vec2(0.), vec2(.012), s) * smoothstep(vec2(0.), vec2(.012), 1. - s);
  return mix(c, textureLod(uStill, s, 0.).rgb, uSharp.x * there.x * there.y);
}
void main() {
  // where the pointer has been the picture is back to blocks and noise, and comes out of them again:
  // large blocks, smaller ones, all of it
  vec2 p = vP;
  float noise = 0.;
  for (int i = 0; i < 4; i++) {
    float size = 24. / exp2(float(i));
    vec2 block = (floor(vP / size) + .5) * size;
    float n = textureLod(uTrail, block / uStage, 0.).r + (hash(block) - .5) * .16;
    if (n > .72 - .2 * float(i)) {
      p = block;
      noise = .3 + .1 * float(3 - i);
      break;
    }
  }
  vec2 d = (p - uView.xy) / uView.z;
  float r = length(d);
  d -= uLook * (1. - smoothstep(0., ${(EYE.iris * 0.98).toFixed(4)}, r));
  vec2 uv = uEye + d * vec2(1., uShape);
  vec2 away = (uv - .5) * uSplit;
  vec3 c = abs(uSplit) < .0005 ? at(uv) : vec3(at(uv + away).r, at(uv).g, at(uv - away).b);
  c *= 1. - smoothstep(uMask.x - uMask.y, uMask.x, r);
  if (uEdge > 0.) {
    vec2 m = smoothstep(vec2(0.), vec2(uEdge), uv) * smoothstep(vec2(0.), vec2(uEdge), 1. - uv);
    c *= m.x * m.y;
  }
  if (noise > 0.) {
    vec2 g = p + floor(uTime * 14.) * 13.7;
    c = mix(c, c * .55 + vec3(hash(g), hash(g + 17.3), hash(g + 41.7)) * (.1 + dot(c, vec3(.42))), noise);
  }
  if (uForm < 1.) {
    float s = floor(uForm * 16.) / 16., left = 1. - s;
    vec2 p = floor(vP / mix(2., 7., left));
    vec3 grain = vec3(hash(p + s * 91.), hash(p + 17.3 + s * 57.), hash(p + 41.7 + s * 33.));
    c = mix(c, grain * .5 * step(r, uMask.x), smoothstep(0., .9, left)) * smoothstep(0., .12, uForm);
  }
  c *= mix(1., .3, uShade * smoothstep(.5, 1., vP.y / uStage.y));
  // the lids: two strings, in their plates
  float x = vP.x / uStage.x * 2. - 1.;
  float open = uLids.x * (1. - .5 * x * x) + uLids.y * (1. - x * x);
  float gap = open - abs(vP.y - uStage.y * .5);
  c *= smoothstep(-1., 14., gap);
  if (uLids.x < uStage.y) {
    vec3 line = vec3(exp(-pow((gap - 1.) / 1.4, 2.)), exp(-pow((gap + 2.) / 1.4, 2.)), exp(-pow((gap + 5.) / 1.4, 2.)));
    c += (line.x * vec3(.1, .83, .88) + line.y * vec3(1., .8, .3) + line.z * vec3(1., .48, .76)) * .75 * smoothstep(0., uStage.y * .35, uStage.y * .7 - uLids.x);
  }
  o = vec4(c, 1.);
}`;

export function initPlayground() {
  const root = document.querySelector<HTMLElement>('[data-pg]');
  if (!root) return;
  let rings!: () => void;
  sweep(new Promise<void>((done) => (rings = done)));
  const ready = () => window.intro?.ready();
  const plain = () => {
    root.classList.add('is-plain');
    ready();
    rings();
  };
  if (reduced) return plain();
  try {
    if (!run(root, ready, rings)) plain();
  } catch (err) {
    console.error('playground:', err);
    plain();
  }
}

/** Says whether it could. `ready`: what is seen first is there; `rings`: the rings may open the page. */
function run(root: HTMLElement, ready: () => void, rings: () => void): boolean {
  const html = document.documentElement;
  const stage = root.querySelector<HTMLElement>('[data-pg-stage]')!;
  const canvas = root.querySelector<HTMLCanvasElement>('[data-pg-canvas]')!;
  const context = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!context) return false;
  const gl = context;
  const base = root.querySelector<HTMLElement>('[data-pg-base]');
  const caps = [...root.querySelectorAll<HTMLElement>('[data-pg-cap]')];
  const stills = [...root.querySelectorAll<HTMLImageElement>('[data-pg-still]')];
  const num = (name: string) => Number(root.dataset[name]);
  /** how far it scrolls (in screens): into the eye, per flight, until the lids are shut */
  const DIVE = num('dive'), LONG = num('long'), SHUT = num('shut'), FLIGHTS = num('flights');
  const END = DIVE + LONG * FLIGHTS + SHUT;

  const letters = [...root.querySelectorAll<HTMLElement>('[data-letter]')].map((el, i) => ({
    el,
    name: el.dataset.letter!,
    img: el.querySelector('img')!,
    /** where it lies in its picture (0 to 1): left, top, width, height */
    at: el.dataset.at!.split(' ').map(Number),
    cell: LOOP.indexOf(el.dataset.letter!),
    x: 0, y: 0, w: 0, h: 0,
    form: 0, split: 0,
    /** how much nearer than the O it hangs: it is passed the sooner */
    near: 0.1 + ((i * 0.618 + 0.3) % 1) * 0.55,
    tex: null as WebGLTexture | null,
  }));
  const eye = letters.find((l) => l.name === 'o')!;

  /* ---------- set-up ---------- */
  const program = (frag: string) => {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('playground:', gl.getProgramInfoLog(prog), ...(gl.getAttachedShaders(prog) ?? []).map((s) => gl.getShaderInfoLog(s)));
      return null;
    }
    const u: Record<string, WebGLUniformLocation | null> = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(prog, i)!.name;
      u[name] = gl.getUniformLocation(prog, name);
    }
    return { prog, u };
  };
  const texture = (mips: boolean) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  };
  let letter!: NonNullable<ReturnType<typeof program>>, movie!: typeof letter;
  let loopTex: WebGLTexture, black: WebGLTexture, trailTex: WebGLTexture;
  let pics: (WebGLTexture | null)[] = [];
  const setUp = () => {
    const a = program(LETTER), b = program(FILM);
    if (!a || !b) return false;
    letter = a;
    movie = b;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    loopTex = texture(false);
    black = texture(false);
    trailTex = texture(false);
    pics = stills.map(() => null);
    letters.forEach((l) => (l.tex = null));
    gl.clearColor(9 / 255, 9 / 255, 10 / 255, 1);
    // (light is added to light: what is black in a picture is not there)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    return true;
  };
  if (!setUp()) return false;

  /* ---------- sizes ---------- */
  let W = 1, H = 1, dpr = 1, top = 0, screen = 1;
  const scroll = () => (lenis ? lenis.scroll : scrollY);
  const size = () => {
    const s = stage.getBoundingClientRect();
    W = Math.max(1, Math.round(s.width));
    H = Math.max(1, Math.round(s.height));
    dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    top = root.getBoundingClientRect().top + scrollY;
    screen = Math.max(1, (root.clientHeight - s.height) / END);
    letters.forEach((l) => {
      const r = l.el.getBoundingClientRect();
      Object.assign(l, { x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height });
    });
    if (!flights || slim !== W / H < 0.6) open();
    dirty = true;
  };

  /* ---------- pictures ---------- */
  /** Unpacks a picture that has come (for the canvas, which would do it on the main thread: a hitch). */
  const unpack = async (img: HTMLImageElement) => {
    await img.decode().catch(() => {});
    if (!img.naturalWidth) return null;
    return fetch(img.currentSrc || img.src)
      .then((answer) => answer.blob())
      .then((file) => createImageBitmap(file))
      .catch(() => img);
  };
  const upload = (img: ImageBitmap | HTMLImageElement, mips: boolean) => {
    const t = texture(mips);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    if ('close' in img) img.close();
    return t;
  };
  const still = async (i: number) => {
    const img = stills[i];
    if (!img || pics[i] || img.dataset.busy) return;
    img.dataset.busy = '1';
    img.loading = 'eager';
    const map = await unpack(img);
    delete img.dataset.busy;
    if (!map || gl.isContextLost()) return;
    pics[i] = upload(map, false);
    dirty = true;
  };
  const letterPics = async () => {
    for (const l of letters) {
      const map = await unpack(l.img);
      if (map && !gl.isContextLost()) l.tex = upload(map, true);
      dirty = true;
    }
  };

  /* ---------- the loop: the letters move ---------- */
  const video = document.createElement('video');
  let live = 0, fresh = false, playing = false, looping = false, tries = 0;
  const loopOn = (on: boolean) => {
    if (on === looping || !video.src) return;
    looping = on;
    if (on) video.play().catch(() => {});
    else video.pause();
  };
  const startLoop = () => {
    const small = W * dpr < 1100 || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'auto', src: small ? root.dataset.loopSmall : root.dataset.loop });
    video.setAttribute('playsinline', '');
    video.setAttribute('aria-hidden', 'true');
    video.tabIndex = -1;
    video.className = 'pg__loop';
    stage.append(video);
    const frame = () => {
      fresh = true;
      (video as Partial<HTMLVideoElement>).requestVideoFrameCallback?.call(video, frame);
    };
    if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(frame);
    else (video as HTMLVideoElement).addEventListener('timeupdate', () => (fresh = true));
    loopOn(true);
  };
  const takeFrame = () => {
    if (!fresh || video.readyState < 2 || tries > 20) return;
    fresh = false;
    gl.bindTexture(gl.TEXTURE_2D, loopTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
    if (!playing) playing = seen();
    // (then the letters stand still)
    if (!playing && ++tries > 20) loopOn(false);
    dirty = true;
  };
  /** Is there anything on it? (There are browsers whose videos come out black here.) */
  const seen = () => {
    const w = video.videoWidth, px = new Uint8Array(w * 4);
    const buffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, loopTex, 0);
    gl.readPixels(0, Math.round(video.videoHeight / 4), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(buffer);
    return px.some((v, i) => i % 4 < 3 && v > 70);
  };

  /* ---------- the film ---------- */
  // (on a phone held upright only the middle of it is seen: that is all it fetches)
  let slim = false;
  let flights: ReturnType<typeof openFilm> = null;
  const asked = new Set<number>();
  const open = () => {
    slim = W / H < 0.6;
    asked.clear();
    flights = openFilm(gl, Array.from({ length: FLIGHTS }, (_, i) => `${root.dataset.film}/${i + 1}-${slim ? 'tall' : 'wide'}.film`), () => (dirty = true));
  };
  const fetchFlight = (i: number) => {
    if (i >= FLIGHTS || asked.has(i)) return;
    asked.add(i);
    flights?.load(i);
  };

  /* ---------- the pointer, in the film: what it passes over turns back into noise for a moment ---------- */
  const TRAIL = { w: 72, h: 45, wide: 0.085, fade: 1.5 };
  const trail = new Float32Array(TRAIL.w * TRAIL.h), trailBytes = new Uint8Array(trail.length);
  let trailOn = false;
  let was: { x: number; y: number } | null = null;
  const stir = (x: number, y: number) => {
    const from = was ?? { x, y };
    was = { x, y };
    const r = Math.max(W * TRAIL.wide, 46), cw = W / TRAIL.w, ch = H / TRAIL.h;
    const far = Math.hypot(x - from.x, y - from.y);
    const steps = Math.min(24, Math.ceil(far / (r * 0.4)));
    const push = Math.min(0.6, far / 40);
    for (let i = 1; i <= steps; i++) {
      const px = mix(from.x, x, i / steps), py = mix(from.y, y, i / steps);
      for (let cy = Math.max(0, Math.floor((py - r) / ch)); cy <= Math.min(TRAIL.h - 1, (py + r) / ch); cy++) {
        for (let cx = Math.max(0, Math.floor((px - r) / cw)); cx <= Math.min(TRAIL.w - 1, (px + r) / cw); cx++) {
          const d = Math.hypot((cx + 0.5) * cw - px, (cy + 0.5) * ch - py) / r;
          if (d < 1) trail[cy * TRAIL.w + cx] = Math.min(1, trail[cy * TRAIL.w + cx] + (1 - d * d) ** 2 * push);
        }
      }
    }
    trailOn = true;
  };
  const stepTrail = (dt: number) => {
    if (!trailOn) return;
    let most = 0;
    const less = Math.exp(-TRAIL.fade * dt);
    for (let i = 0; i < trail.length; i++) {
      const v = (trail[i] = Math.max(0, trail[i] * less - dt * 0.05));
      if (v > most) most = v;
      trailBytes[i] = v * 255;
    }
    if (most < 0.02) {
      trailOn = false;
      trail.fill(0);
      trailBytes.fill(0);
    }
    gl.bindTexture(gl.TEXTURE_2D, trailTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, TRAIL.w, TRAIL.h, 0, gl.RED, gl.UNSIGNED_BYTE, trailBytes);
    dirty = true;
  };

  /* ---------- drawing ---------- */
  let pos = 0, speed = 0; // where the page is (in screens), and how fast it goes
  let dirty = true, time = 0;
  const look = { x: 0, y: 0, toX: 0, toY: 0 };
  const lids = { pull: 0, v: 0 };
  const cover = () => Math.max(W, H * SHAPE);
  /** Where the film lies while nothing steers it: its middle (px), and how much larger it is than it
   * takes to cover the screen (UPRIGHT, on a phone held upright; never so far that a side shows). */
  const lies = () => {
    if (!slim) return { x: W / 2, y: H / 2, grow: 1 };
    const { x, y, grow } = UPRIGHT;
    const room = (Math.max(W, H * SLIM * SHAPE) * grow - W) / 2;
    return { x: W / 2 + Math.min(room, x * cover() * grow), y: H / 2 + y * H, grow };
  };
  const strip = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const bind = (unit: number, t: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t ?? black);
  };

  /** The word, and the eye that its O is; `z`: how far into it (0 to 1). */
  const drawWord = (z: number) => {
    const g = smooth(0, 1, z);
    // (it ends where the film starts)
    const at = lies(), full = cover() * at.grow;
    const d0 = Math.min(eye.w, eye.h) * 1.03; // how wide the O is
    const s0 = d0 / (EYE.iris * 2), s1 = full;
    const s = Math.exp(mix(Math.log(s0), Math.log(s1), g));
    const x0 = eye.x + eye.w / 2, y0 = eye.y + eye.h / 2;
    const x1 = at.x + (EYE.x - 0.5) * full, y1 = at.y + ((EYE.y - 0.5) * full) / SHAPE;
    const k = s1 > s0 ? (1 - s / s1) / (1 - s0 / s1) : 1 - g;
    const cx = x1 + (x0 - x1) * k, cy = y1 + (y0 - y1) * k;
    const f = s / s0;
    const fade = 1 - smooth(0.2, 0.62, z);

    gl.enable(gl.BLEND);
    if (fade > 0) {
      const { prog, u } = letter;
      gl.useProgram(prog);
      gl.uniform2f(u.uStage, W, H);
      gl.uniform1i(u.uStill, 0);
      gl.uniform1i(u.uLoop, 1);
      gl.uniform1f(u.uTime, time);
      bind(1, loopTex);
      letters.forEach((l) => {
        if (l === eye || !l.tex || l.form <= 0) return;
        const grow = f ** (1 + l.near);
        const lw = l.w * grow, lh = l.h * grow;
        const bob = Math.sin(time * 0.8 + l.near * 40) * H * 0.0022;
        const lx = cx + (l.x + l.w / 2 - x0 + look.x * 9 * l.near) * grow - lw / 2;
        const ly = cy + (l.y + l.h / 2 - y0 + bob + look.y * 9 * l.near) * grow - lh / 2;
        const [bx, by, bw, bh] = l.at;
        const tw = lw / bw, th = lh / bh;
        if (lx > W + 40 || lx + lw < -40 || ly > H + 40 || ly + lh < -40) return;
        bind(0, l.tex);
        gl.uniform4f(u.uBox, lx - bx * tw, ly - by * th, tw, th);
        gl.uniform4f(u.uCell, (l.cell % 5) / 5, Math.floor(l.cell / 5) / 2, 0.2, 0.5);
        gl.uniform1f(u.uLive, l.form >= 1 ? live : 0);
        gl.uniform1f(u.uForm, l.form);
        gl.uniform1f(u.uSplit, l.split + z * 0.02);
        gl.uniform1f(u.uFade, fade);
        strip();
      });
    }

    // the eye: from its iris outwards, until all of it is there
    if (!pics[0] || eye.form <= 0) return;
    const { prog, u } = movie;
    gl.useProgram(prog);
    plainFilm(u);
    const wide = mix(EYE.iris, 1.5, smooth(0.25, 1, z) ** 1.6);
    const near = s * wide + 4;
    gl.uniform4f(u.uBox, cx - near, cy - near, near * 2, near * 2);
    bind(0, pics[0]);
    bind(1, pics[0]);
    gl.uniform3f(u.uView, cx, cy, s);
    gl.uniform2f(u.uMask, wide, mix(0.012, 0.6, smooth(0.2, 1, z)));
    // (while the screen is larger than the picture)
    gl.uniform1f(u.uEdge, 0.16 * (1 - smooth(0.86, 1, z)));
    gl.uniform2f(u.uLook, look.x * 0.022 * (1 - g), look.y * 0.022 * (1 - g));
    gl.uniform1f(u.uForm, eye.form);
    gl.uniform1f(u.uSplit, z * (1 - z) * 0.03);
    strip();
  };
  const plainFilm = (u: typeof movie.u) => {
    gl.uniform2f(u.uStage, W, H);
    gl.uniform1i(u.uA, 0);
    gl.uniform1i(u.uB, 1);
    gl.uniform2f(u.uEye, EYE.x, EYE.y);
    gl.uniform1f(u.uShape, SHAPE);
    gl.uniform1f(u.uMix, 0);
    gl.uniform2f(u.uLook, 0, 0);
    gl.uniform1f(u.uSplit, 0);
    gl.uniform1f(u.uShade, 0);
    gl.uniform1f(u.uForm, 1);
    gl.uniform1f(u.uEdge, 0);
    gl.uniform1f(u.uTime, time);
    gl.uniform2f(u.uLids, H * 4, 0);
    gl.uniform1i(u.uTrail, 2);
    bind(2, trailOn ? trailTex : null);
    gl.uniform1i(u.uStill, 3);
    gl.uniform2f(u.uSharp, 0, 1);
    gl.uniform4fv(u.uFit, AS_IS);
  };
  /** How the still near `p` is laid on the frames: as the flight that comes to it ends, then as the next
   * one starts (it changes while only the still is seen). At the start of the film it comes from where
   * the eye was, the still as it is, while nothing but the still is seen. */
  const fit = (p: number) => {
    const r = Math.round(p), [end, start] = FIT[r % stills.length] ?? [AS_IS, AS_IS];
    const from = r === 0 ? AS_IS : end, to = r === 0 ? start : r >= FLIGHTS ? end : start;
    const t = r === 0 ? smooth(0, HOLD * 0.35, p) : smooth(-HOLD * 0.35, HOLD * 0.35, p - r);
    return from.map((v, k) => mix(v, to[k], t));
  };
  /** It dwells on the pieces, and hurries from one to the next. */
  const dwell = (t: number) => {
    const q = clamp((t - HOLD) / (1 - 2 * HOLD), 0, 1);
    return q - (0.7 * Math.sin(2 * Math.PI * q)) / (2 * Math.PI);
  };

  const drawFilm = (p: number, shut: number) => {
    const i = Math.min(FLIGHTS - 1, Math.floor(p));
    const t = dwell(clamp(p - i, 0, 1));
    const steer = smooth(0, 0.2, p);
    const { prog, u } = movie;
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    plainFilm(u);
    const pic = flights?.at(i, t) ?? null;
    const at = lies();
    gl.uniform2f(u.uEye, 0.5, 0.5);
    if (pic) {
      const shape = slim ? SLIM * SHAPE : SHAPE;
      bind(0, pic.a);
      bind(1, pic.b);
      gl.uniform1f(u.uMix, pic.mix);
      gl.uniform1f(u.uShape, shape);
      const n = Math.round(p) % stills.length;
      still(n);
      if (pics[n]) {
        bind(3, pics[n]);
        gl.uniform2f(u.uSharp, 1 - smooth(HOLD * 0.35, HOLD, Math.abs(p - Math.round(p))), slim ? SLIM : 1);
        gl.uniform4fv(u.uFit, fit(p));
      }
      // (the pointer steers it a little)
      gl.uniform3f(u.uView, at.x - look.x * steer * W * 0.01, at.y - look.y * steer * W * 0.006, Math.max(W, H * shape) * at.grow * (1 + 0.025 * steer));
    } else {
      // until it is there (or where it cannot be): the two pieces, one running into the other
      [i, i + 1].forEach((n) => still(n % stills.length));
      const a = pics[i % stills.length], b = pics[(i + 1) % stills.length];
      bind(0, a ?? b);
      bind(1, b ?? a);
      const m = smooth(0.3, 0.7, t);
      gl.uniform1f(u.uMix, m);
      gl.uniform3f(u.uView, at.x, at.y, cover() * at.grow * (1 + 0.5 * t * (1 - t)));
    }
    gl.uniform4f(u.uBox, 0, 0, W, H);
    gl.uniform2f(u.uMask, 9, 0.1);
    gl.uniform1f(u.uSplit, clamp(speed * 0.011, -0.045, 0.045));
    gl.uniform1f(u.uShade, 1);
    gl.uniform2f(u.uLids, H * mix(1.35, -0.03, smooth(0, 1, shut)), lids.pull);
    strip();
  };
  const draw = () => {
    if (gl.isContextLost()) return;
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (pos < DIVE) drawWord(clamp(pos / DIVE, 0, 1));
    else if (pos < END) drawFilm(clamp((pos - DIVE) / LONG, 0, FLIGHTS), clamp((pos - DIVE - LONG * FLIGHTS) / SHUT, 0, 1));
  };

  /* ---------- the pointer, on the word ---------- */
  let formed = false;
  letters.forEach((l) => {
    l.el.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse' || l.form < 1) return;
      gsap.fromTo(l, { form: FORM.back }, { form: 1, duration: FORM.again, ease: 'sine.inOut' });
      gsap.fromTo(l, { split: FORM.split }, { split: 0, duration: FORM.again * 1.4, ease: 'power2.out' });
    });
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (pos >= DIVE) {
      look.toX = (e.clientX / W) * 2 - 1;
      look.toY = (e.clientY / H) * 2 - 1;
      if (pos < DIVE + LONG * FLIGHTS) stir(e.clientX, e.clientY);
      return;
    }
    was = null;
    const x = e.clientX - (eye.x + eye.w / 2), y = e.clientY - (eye.y + eye.h / 2);
    const d = Math.hypot(x, y) || 1, far = Math.min(1, d / (eye.h * 1.4));
    look.toX = (x / d) * far;
    look.toY = (y / d) * far;
  });
  stage.addEventListener('pointerleave', () => {
    look.toX = look.toY = 0;
    was = null;
  });

  /* ---------- every frame, while it is on screen ---------- */
  let shown = -2, filming: boolean | null = null, lid = 0;
  const words = (p: number, shut: number) => {
    // the name of the piece it is at
    const n = Math.round(p);
    const at = pos > DIVE - 0.12 && shut < 0.12 && Math.abs(p - n) < 0.27 && n < caps.length ? n : -1;
    if (at !== shown) {
      shown = at;
      caps.forEach((c, i) => c.classList.toggle('is-on', i === at));
    }
    const film = pos > DIVE * 0.16;
    if (film !== filming) {
      filming = film;
      root.classList.toggle('is-film', film);
    }
  };
  const tick = (_: number, ms: number) => {
    if (html.classList.contains('menu-covers')) return;
    const dt = Math.min(ms, 40) / 1000;
    const goal = clamp((scroll() - top) / screen, 0, END);
    const before = pos;
    pos += (goal - pos) * (1 - Math.exp(-dt * 15));
    if (Math.abs(goal - pos) < 0.0003) pos = goal;
    speed += ((pos - before) / dt - speed) * (1 - Math.exp(-dt * 10));
    if (Math.abs(speed) < 0.002) speed = 0;
    else dirty = true;
    if (pos !== before) dirty = true;

    const p = clamp((pos - DIVE) / LONG, 0, FLIGHTS);
    const shut = clamp((pos - DIVE - LONG * FLIGHTS) / SHUT, 0, 1);
    words(p, shut);

    time += dt;
    const ease = 1 - Math.exp(-(pos < DIVE ? 6 : 3) * dt);
    const lx = (look.toX - look.x) * ease, ly = (look.toY - look.y) * ease;
    look.x += lx;
    look.y += ly;
    if (Math.abs(lx) + Math.abs(ly) > 0.0005) dirty = true;
    stepTrail(dt);
    if (pos < DIVE) {
      const z = pos / DIVE;
      if (base) base.style.opacity = String(1 - smooth(0.04, 0.24, z));
      if (playing && live < 1) {
        live = Math.min(1, live + dt / 0.6);
        dirty = true;
      }
      loopOn(z < 0.62 && tries <= 20);
      takeFrame();
      if (!formed || letters.some((l) => l.form < 1 || l.split)) dirty = true;
      // the next flight is fetched before it is needed
      if (formed || pos > 0.02) fetchFlight(0);
    } else {
      loopOn(false);
      fetchFlight(Math.floor(p));
      fetchFlight(Math.floor(p) + 1);
      // the lids swing a little as they go
      const v = (shut - lid) / dt;
      lid = shut;
      lids.v += (-(lids.pull + v * H * 0.12) * 150 - lids.v * 9) * dt;
      lids.pull += lids.v * dt;
      if (Math.abs(lids.pull) > 0.2 || Math.abs(lids.v) > 2) dirty = true;
    }
    if (!dirty) return;
    dirty = false;
    draw();
  };
  let running = false;
  const go = (on: boolean) => {
    if (on === running) return;
    running = on;
    if (on) {
      dirty = true;
      gsap.ticker.add(tick);
    } else {
      gsap.ticker.remove(tick);
      loopOn(false);
    }
  };

  /* ---------- starting ---------- */
  root.classList.add('is-live');
  size();
  new ResizeObserver(() => {
    size();
    draw();
  }).observe(stage);
  addEventListener('load', size);
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => {
    if (!setUp()) return;
    flights?.forget();
    letterPics();
    still(0);
    fresh = true;
    size();
  });
  new IntersectionObserver(([e]) => go(e.isIntersecting), { rootMargin: '10% 0px' }).observe(stage);

  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    ready();
  };
  const there = Promise.all([letterPics(), still(0)]);
  there.then(tell);
  whenStarted(() => {
    size();
    startLoop();
    // (the rings that open the page wait for the letters, but not for long)
    Promise.race([there, new Promise((done) => setTimeout(done, 200))]).then(rings);
    // (under the intro, or before the rings that open the page, they wait until it goes; then each as the
    // edge of its wave or of the rings gets to it)
    onceOpen(() => {
      let last = 0;
      letters.forEach((l, i) => {
        const wait = passes(l.el);
        const delay = wait ? wait + 0.05 : 0.1 + i * FORM.next;
        last = Math.max(last, delay);
        gsap.to(l, { form: 1, duration: FORM.long, delay, ease: 'sine.inOut' });
      });
      gsap.delayedCall(last + FORM.long, () => (formed = true));
    });
  });
  return true;
}
