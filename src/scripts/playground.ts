// The Playground: one canvas that stays put while the page scrolls on.
//
// First the word, in ten living letters: each comes out of noise, the way a picture made with AI does,
// and then moves (all of them are in one video, the loop). The O is an eye that looks at the pointer.
// Scrolling flies into it, and on through Alex's pieces in one go (film.ts), until the lids close.
//
// All of that lies in water, as the lines at the top of the other pages do (water.ts): the pointer draws a
// wake through the letters and through the film, and what is seen there sways, and its colours part a
// little. (It used to go back to blocks and noise under the pointer, like an old TV, said the owner.)
//
// The letters lie where their buttons do (playground.astro sets them; a click opens the picture), so
// without WebGL or with effects off those buttons, with their pictures, are the word.
//
// Coming from another page, a swell opens it as it does every page (sweep.ts), once the letters are
// there; each letter comes out of its noise as that gets to it.
import { finePointer, gsap, lenis, reduced } from './motion';
import { film as openFilm } from './film';
import { whenStarted } from './stretch';
import { onceOpen, passes } from './opening';
import { sweep } from './sweep';
import { pool, WATER } from './water';
import fits from '../assets/playground/film/fit.json';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** in the first still: the middle of the eye, and how far out the iris goes (in its widths) */
const EYE = { x: 0.5031, y: 0.4984, iris: 0.186 };
const SHAPE = 16 / 9;
/** how long a letter takes to come out of the noise, and from one to the next (seconds) */
const FORM = { long: 1.7, next: 0.11 };
/** How far the pointer's water pushes aside what lies in it (px, where it slopes by 1), how far it can at
 * the most, and how much further than its green its red goes, and its blue less far (0 to 1): they part, as
 * light does in glass. */
const STIR = { far: 21, most: 27, part: 0.3 };
/** how far from a piece (in flights) the film stands still on it, and the piece itself is seen, sharper
 * than the film can be */
const HOLD = 0.1;
/** how much of a picture's width a phone held upright gets to see */
const SLIM = 416 / 1280;
/** How far the pointer steers the film (across and down, in screen widths), and how much larger all of it
 * lies because of that (it was no larger than the screen at the eye, and grew as the film set out). */
const STEER = { x: 0.01, y: 0.006, room: 1.025 };
/** On a phone held upright, where the pictures lie: a little right of the screen's middle (`x`, in the
 * widths of a whole picture) and a little up (`y`, in screen heights). The owner asked for both, for the
 * eye it starts with: that one's own middle is there. Of the pieces after it the film's middle is, which
 * shows a little more of what is below. */
const UPRIGHT = { x: 0.006, y: -0.015 };
/** How the film lies on the stills. The video model drew what it was given some 3% smaller, flatter and
 * higher up, and not everywhere by as much. The stills were laid on the film's frames once, each stretched
 * and moved as a whole: then the eye slid by 30px as the film took over from it, every piece lay too high,
 * and a doubled edge was left here and there (the owner saw it, on computers of any size). So now the
 * stills lie still, in the middle of the screen, and the film is bent onto them: for the first and the
 * last frame of every flight there is a grid that says how far from a point of the still the frame has
 * the same thing (across and down, in widths and heights; scripts/fit.mjs measures it, to a tenth of a
 * pixel). On its way from the one to the other a flight goes over from the one grid to the other. */
const GRIDS = fits.flights.flat().map((steps) => {
  const at = [0, 0];
  return Float32Array.from(steps, (step, i) => (at[i % 2] += step) / fits.fine);
});
/** The point of the still that is seen at a point of the frame, by one of the grids. */
const under = (grid: Float32Array, u: number, v: number) => {
  const { cols, rows } = fits;
  const far = (x: number, y: number) => {
    const gx = clamp(x, 0, 1) * (cols - 1), gy = clamp(y, 0, 1) * (rows - 1);
    const i = Math.min(cols - 2, Math.floor(gx)), j = Math.min(rows - 2, Math.floor(gy)), k = (j * cols + i) * 2;
    return [0, 1].map((a) => mix(mix(grid[k + a], grid[k + 2 + a], gx - i), mix(grid[k + cols * 2 + a], grid[k + cols * 2 + 2 + a], gx - i), gy - j));
  };
  let x = u, y = v;
  for (let i = 0; i < 4; i++) {
    const [dx, dy] = far(x, y);
    x = u - dx;
    y = v - dy;
  }
  return { x, y };
};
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

/** The pointer's water: how far what is seen at a spot is pushed aside by it (px), and the light on it. */
const STIRRED = `
uniform vec2 uStage;
uniform float uStir;       // how far it pushes (0: it is still)
${WATER}
float shine = 0.;          // how much light it catches here (from the upper left)
vec2 stirred(vec2 p) {
  if (uStir <= 0.) return vec2(0.);
  vec2 g = slope(p / uStage);
  float v = clamp(dot(g, vec2(.507, .862)) * 1.2 - .15, 0., 1.);
  shine = v * v;
  g *= uStir;
  return g / (1. + length(g) / ${STIR.most.toFixed(1)});
}`;

const LETTER = `#version 300 es
precision highp float;
in vec2 vQ;
in vec2 vP;
out vec4 o;
uniform vec4 uBox;
uniform sampler2D uStill, uLoop;
uniform vec4 uCell;        // its place in the loop
uniform float uLive;       // the loop: 0 not there, 1 there
uniform float uForm;       // out of the noise: 0 to 1
uniform float uSplit;      // how far its plates are apart
uniform float uFade;
${STIRRED}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 still(vec2 q, float lod) { return textureLod(uStill, q, lod).rgb; }
vec3 loop(vec2 q) { return textureLod(uLoop, uCell.xy + clamp(q, .004, .996) * uCell.zw, 0.).rgb; }
vec3 pick(vec2 q) { return uLive <= 0. ? still(q, 0.) : uLive >= 1. ? loop(q) : mix(still(q, 0.), loop(q), uLive); }
void main() {
  vec2 push = stirred(vP) / uBox.zw;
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
  } else {
    vec2 q = vQ + push, d = push * ${STIR.part} + vec2(uSplit, 0.);
    c = pick(q);
    if (abs(d.x) + abs(d.y) > .0004) {
      c.r = pick(q + d).r;
      c.b = pick(q - d).b;
    }
  }
  // (what is nearly black in a video is black)
  c = max(c - .022, 0.) * 1.0225 * (1. + shine * .8);
  vec2 e = smoothstep(vec2(0.), vec2(.03), vQ) * smoothstep(vec2(0.), vec2(.03), 1. - vQ);
  o = vec4(c * uFade * e.x * e.y, 1.);
}`;

const FILM = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 vP;
out vec4 o;
uniform sampler2D uA, uB;
uniform float uMix;
uniform vec3 uView;        // a point of the screen (px), and how wide a still is (px)
uniform vec2 uEye;         // the point of the still that lies there
uniform vec2 uMask;        // how far from there it is seen, and how softly that ends (in its widths)
uniform float uEdge;       // how softly it ends at its own edges
uniform vec2 uLook;        // where the eye looks
uniform float uSplit;      // how far the plates are apart, outwards
uniform float uShade;      // darker at the bottom, behind the words
uniform float uForm;
uniform vec2 uLids;        // how far they are open (px), how far they are pulled
uniform sampler2D uStill;  // the piece it has come to
uniform float uSharp;      // how much of that is seen instead
uniform sampler2DArray uGrids; // how the film lies on the stills
uniform vec4 uBent;        // the grid of the piece it comes from, of the one it goes to, how far it is between them; is it bent at all
uniform float uSlim;       // how much of a frame's width there is
${STIRRED}
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// what is seen at a point of the still
vec3 at(vec2 s) {
  vec2 uv = s;
  if (uBent.w > 0.) {
    const vec2 size = vec2(${fits.cols}., ${fits.rows}.);
    vec2 q = (clamp(s, 0., 1.) * (size - 1.) + .5) / size;
    uv += mix(textureLod(uGrids, vec3(q, uBent.x), 0.).rg, textureLod(uGrids, vec3(q, uBent.y), 0.).rg, uBent.z);
    uv.x = .5 + (uv.x - .5) / uSlim;
  }
  vec3 c = textureLod(uA, uv, 0.).rgb;
  if (uMix > 0.) c = mix(c, textureLod(uB, uv, 0.).rgb, uMix);
  if (uSharp <= 0.) return c;
  // (where the frames go further than the piece, they stay)
  vec2 there = smoothstep(vec2(0.), vec2(.012), s) * smoothstep(vec2(0.), vec2(.012), 1. - s);
  return mix(c, textureLod(uStill, s, 0.).rgb, uSharp * there.x * there.y);
}
void main() {
  vec2 push = stirred(vP);
  vec2 d = (vP + push - uView.xy) / uView.z;
  float r = length(d);
  d -= uLook * (1. - smoothstep(0., ${(EYE.iris * 0.98).toFixed(4)}, r));
  const vec2 shape = vec2(1., ${SHAPE.toFixed(5)});
  vec2 uv = uEye + d * shape;
  vec2 away = (uv - .5) * uSplit + push * ${STIR.part} / uView.z * shape;
  vec3 c = at(uv);
  if (abs(away.x) + abs(away.y) > .00015) {
    c.r = at(uv + away).r;
    c.b = at(uv - away).b;
  }
  c *= 1. + shine * .35;
  c *= 1. - smoothstep(uMask.x - uMask.y, uMask.x, r);
  if (uEdge > 0.) {
    vec2 m = smoothstep(vec2(0.), vec2(uEdge), uv) * smoothstep(vec2(0.), vec2(uEdge), 1. - uv);
    c *= m.x * m.y;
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
  let opens!: () => void;
  sweep(new Promise<void>((done) => (opens = done)));
  const ready = () => window.intro?.ready();
  const plain = () => {
    root.classList.add('is-plain');
    ready();
    opens();
  };
  if (reduced) return plain();
  try {
    if (!run(root, ready, opens)) plain();
  } catch (err) {
    console.error('playground:', err);
    plain();
  }
}

/** Says whether it could. `ready`: what is seen first is there; `opens`: the page may open. */
function run(root: HTMLElement, ready: () => void, opens: () => void): boolean {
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
    form: 0,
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
  let loopTex: WebGLTexture, black: WebGLTexture, gridTex: WebGLTexture;
  const water = pool(gl, 2);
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
    gridTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gridTex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RG16F, fits.cols, fits.rows, GRIDS.length, 0, gl.RG, gl.FLOAT, new Float32Array(GRIDS.flatMap((g) => [...g])));
    for (const [what, how] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, what, how);
    pics = stills.map(() => null);
    letters.forEach((l) => (l.tex = null));
    water.fresh();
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
    lay();
    water.size(W, H);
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

  /* ---------- drawing ---------- */
  let pos = 0, speed = 0; // where the page is (in screens), and how fast it goes
  let dirty = true, time = 0;
  const look = { x: 0, y: 0, toX: 0, toY: 0 };
  const lids = { pull: 0, v: 0 };
  /** Where the stills lie while nothing steers them: the point of the screen (px) their middle is at, or (on
   * a phone held upright, see UPRIGHT; not the first) the point of each the film's middle is at; and how wide they
   * are (px): as it takes for the stills, and for the film on them, whose frames end a little sooner, to
   * cover the screen. The same for all, so that none moves while it is looked at. */
  let place = { x: 0, y: 0, wide: 1, mids: [{ x: 0.5, y: 0.5 }] };
  const lay = () => {
    const x = W / 2 + (slim ? UPRIGHT.x * H * SHAPE : 0), y = H / 2 + (slim ? UPRIGHT.y * H : 0);
    // (the still each frame belongs to: the first of a flight to the one it leaves, the last to the next)
    const at = (n: number) => GRIDS.filter((_, k) => Math.ceil(k / 2) === n);
    const mids = Array.from({ length: FLIGHTS + 1 }, (_, n) => {
      const both = slim && n ? at(n).map((grid) => under(grid, 0.5, 0.5)) : [];
      return both.length ? { x: both.reduce((t, m) => t + m.x, 0) / both.length, y: both.reduce((t, m) => t + m.y, 0) / both.length } : { x: 0.5, y: 0.5 };
    });
    let wide = slim ? 0 : Math.max(W, H * SHAPE);
    mids.forEach((mid, n) => at(n).forEach((grid) => {
      const half = slim ? SLIM / 2 : 0.5;
      for (const v of [0.02, 0.35, 0.65, 0.98]) wide = Math.max(wide, x / (mid.x - under(grid, 0.5 - half, v).x), (W - x) / (under(grid, 0.5 + half, v).x - mid.x));
      for (const u of slim ? [0.4, 0.5, 0.6] : [0.02, 0.35, 0.65, 0.98]) wide = Math.max(wide, (y * SHAPE) / (mid.y - under(grid, u, 0).y), ((H - y) * SHAPE) / (under(grid, u, 1).y - mid.y));
    }));
    place = { x, y, wide: wide * (finePointer ? STEER.room : 1), mids };
  };
  /** The point of the stills that lies at `place`, as the film goes from one to the next (`t`: 0 to 1). */
  const middle = (i: number, t: number) => {
    const { mids } = place, a = mids[i] ?? mids[0], b = mids[i + 1] ?? a;
    return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  };
  const strip = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  const bind = (unit: number, t: WebGLTexture | null) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t ?? black);
  };

  const stir = (u: typeof movie.u) => {
    gl.uniform1f(u.uStir, water.moves ? STIR.far * clamp(W / 900, 0.6, 1) : 0);
    water.use(u.uWater, u.uGrid);
  };

  /** The word, and the eye that its O is; `z`: how far into it (0 to 1). */
  const drawWord = (z: number) => {
    const g = smooth(0, 1, z);
    // (it ends where the film starts)
    const at = place, full = at.wide, mid = middle(0, 0);
    const d0 = Math.min(eye.w, eye.h) * 1.03; // how wide the O is
    const s0 = d0 / (EYE.iris * 2), s1 = full;
    const s = Math.exp(mix(Math.log(s0), Math.log(s1), g));
    const x0 = eye.x + eye.w / 2, y0 = eye.y + eye.h / 2;
    const x1 = at.x + (EYE.x - mid.x) * full, y1 = at.y + ((EYE.y - mid.y) * full) / SHAPE;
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
      stir(u);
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
        gl.uniform1f(u.uSplit, z * 0.02);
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
    bind(3, pics[0]);
    gl.uniform1f(u.uSharp, 1);
    gl.uniform2f(u.uEye, EYE.x, EYE.y);
    gl.uniform3f(u.uView, cx, cy, s);
    gl.uniform2f(u.uMask, wide, mix(0.012, 0.6, smooth(0.2, 1, z)));
    // (while the screen is larger than the picture)
    gl.uniform1f(u.uEdge, 0.16 * (1 - smooth(0.86, 1, z)));
    gl.uniform2f(u.uLook, look.x * 0.022 * (1 - g), look.y * 0.022 * (1 - g));
    gl.uniform1f(u.uForm, eye.form);
    gl.uniform1f(u.uSplit, z * (1 - z) * 0.03);
    gl.uniform1f(u.uShade, smooth(0.6, 1, z)); // (all of it by the time the film takes over)
    strip();
  };
  const plainFilm = (u: typeof movie.u) => {
    gl.uniform2f(u.uStage, W, H);
    gl.uniform1i(u.uA, 0);
    gl.uniform1i(u.uB, 1);
    bind(0, null);
    bind(1, null);
    gl.uniform1f(u.uMix, 0);
    gl.uniform2f(u.uLook, 0, 0);
    gl.uniform1f(u.uSplit, 0);
    gl.uniform1f(u.uShade, 0);
    gl.uniform1f(u.uForm, 1);
    gl.uniform1f(u.uEdge, 0);
    gl.uniform2f(u.uLids, H * 4, 0);
    stir(u);
    gl.uniform1i(u.uStill, 3);
    gl.uniform1f(u.uSharp, 0);
    gl.uniform1i(u.uGrids, 4);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gridTex);
    gl.uniform4f(u.uBent, 0, 0, 0, 0);
    gl.uniform1f(u.uSlim, 1);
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
    const at = place, mid = middle(i, t);
    gl.uniform2f(u.uEye, mid.x, mid.y);
    if (pic) {
      bind(0, pic.a);
      bind(1, pic.b);
      gl.uniform1f(u.uMix, pic.mix);
      gl.uniform4f(u.uBent, i * 2, i * 2 + 1, t, 1);
      gl.uniform1f(u.uSlim, slim ? SLIM : 1);
      const n = Math.round(p) % stills.length;
      still(n);
      if (pics[n]) {
        bind(3, pics[n]);
        gl.uniform1f(u.uSharp, 1 - smooth(HOLD * 0.35, HOLD, Math.abs(p - Math.round(p))));
      }
      // (the pointer steers it a little)
      gl.uniform3f(u.uView, at.x - look.x * steer * W * STEER.x, at.y - look.y * steer * W * STEER.y, at.wide);
    } else {
      // until it is there (or where it cannot be): the two pieces, one running into the other
      [i, i + 1].forEach((n) => still(n % stills.length));
      const a = pics[i % stills.length], b = pics[(i + 1) % stills.length];
      bind(0, a ?? b);
      bind(1, b ?? a);
      const m = smooth(0.3, 0.7, t);
      gl.uniform1f(u.uMix, m);
      gl.uniform3f(u.uView, at.x, at.y, at.wide * (1 + 0.5 * t * (1 - t)));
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

  /* ---------- the pointer ---------- */
  const pointer = { x: -1, y: -1 }; // where it is on the stage (-1: elsewhere)
  /** how far down the screen the stage is (it stays at the top of it as long as the film lasts) */
  const down = () => Math.max(0, top - scroll()) + Math.min(0, top + screen * END - scroll());
  letters.forEach((l) => {
    l.el.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && water.drop(e.clientX, e.clientY - down(), 34, 2.2));
  });
  stage.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX;
    pointer.y = e.clientY - down();
    if (e.pointerType !== 'mouse') return;
    if (pos >= DIVE) {
      look.toX = (pointer.x / W) * 2 - 1;
      look.toY = (pointer.y / H) * 2 - 1;
      return;
    }
    const x = pointer.x - (eye.x + eye.w / 2), y = pointer.y - (eye.y + eye.h / 2);
    const d = Math.hypot(x, y) || 1, far = Math.min(1, d / (eye.h * 1.4));
    look.toX = (x / d) * far;
    look.toY = (y / d) * far;
  });
  const away = () => {
    pointer.x = -1;
    look.toX = look.toY = 0;
  };
  stage.addEventListener('pointerleave', away);
  stage.addEventListener('pointercancel', away);
  stage.addEventListener('pointerup', (e) => e.pointerType !== 'mouse' && away());
  stage.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('a, button')) return;
    water.drop(e.clientX, e.clientY - down(), 46, 3.4);
  });

  /* ---------- every frame, while it is on screen ---------- */
  let shown = -2, filming: boolean | null = null, lid = 0;
  let formed = false; // all the letters have come out of the noise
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
    const stirs = water.moves;
    water.wake(pointer.x, pointer.y, dt);
    water.step(dt);
    if (stirs || water.moves) dirty = true;
    if (pos < DIVE) {
      const z = pos / DIVE;
      if (base) base.style.opacity = String(1 - smooth(0.04, 0.24, z));
      if (playing && live < 1) {
        live = Math.min(1, live + dt / 0.6);
        dirty = true;
      }
      loopOn(z < 0.62 && tries <= 20);
      takeFrame();
      if (!formed) dirty = true;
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
    // (the swell that opens the page waits for the letters, but not for long)
    Promise.race([there, new Promise((done) => setTimeout(done, 200))]).then(opens);
    // (under the intro, or before the swell sets out, they wait; then each as that gets to it)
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
