// The home hero's water (made on /liquid): every few seconds a wave of water runs down the portrait
// (the first soon after it has built). Under the water the thumbnails part and the real photo shows
// through: only the person (the cut-out the portrait is made from), never the place behind. The
// water gathers ahead of the wave in patches that grow and join, and the glass dries behind it in
// islands that run down a little: the wave comes in the way it goes. The picture is never magnified
// or bent (that made the face look big wherever the water was): the water's edge only parts red
// from blue a little, with no shading (a highlight or a glint read as shine, a darkened side as a
// dark band along the wave's front).
// With INTERACTIVE a drop also follows the pointer (holding the mouse button swells it) and a tap
// drops water, each with a label until it has been tried; both are off for now.
//
// It draws inside the portrait's own WebGL context; mosaic.ts calls it every frame:
//   update()     the wet map: a quarter-size picture of how wet the glass is, kept from frame to
//                frame (it dries, evens out and runs down; the wave and the drop are stamped into
//                it each frame)
//   drawPhoto()  the cut-out, on a mesh with the portrait's depth that turns exactly like the tiles:
//                the photo where the glass is wet
// The tiles read the same map (WET_GLSL, in mosaic.ts's shader): under water they shrink away,
// and at the water's edge they are pushed aside.
import { gsap, reduced, finePointer } from './motion';

// the drop under the pointer, the press that swells it, the tap and their labels: off for now (the
// owner wanted the wave only); true brings them back
const INTERACTIVE = false;
const RADIUS = 0.1; // the drop's radius, as a share of the portrait's height on screen
const SWELL = 2.6; // how much it grows while the mouse button is held
const TAP = 1.15; // a tapped drop is a little bigger than the hovering one
const FOLLOW = 11; // how quickly the drop follows the pointer (per second)
const KEEP = 0.984; // share of the wetness that stays each frame (at 60 fps): how long a trail takes to dry
const SPREAD = 0.3; // how much the wet evens out with its surroundings each frame
const DRIP = 0.0005; // how far the wet runs down each frame, in canvas heights
const DRY = 3; // seconds after the last drop by which the glass is surely dry again
const FRINGE = 2.5; // how far the edge parts red from blue, in device pixels (it moves nothing else)
const FILM = 0.92; // how much of the photo shows where the tiles around the drop have shrunk
const TIP_AFTER = 0.7; // seconds the drop is on the person before the "hold" label shows
const TRIED = 'liquid-tried'; // sessionStorage: held (or tapped) once, so no more labels this visit
// the wave
const WAVE_EVERY = 15; // seconds between waves (counted while the portrait is on screen; a tap or a press starts the count again)
const WAVE_FIRST = 1.2; // the first one, this long after the portrait has built
const WAVE_TIME = 3.6; // how long one takes from above the head to below the picture
const WAVE_BAND = 0.22; // how deep the water behind its front is, in canvas heights
// how it comes in: the water gathers over WAVE_RAMP ahead of its front, and noise moves where by up
// to half of WAVE_PATCH either way, so it comes in patches that grow and join, as the glass dries
// behind it. Kept gentle: a steep edge pushed the tiles aside (mosaic.ts) into a dark line across
// the face. The front starts WAVE_LEAD above the head, so the first patches come in on the head.
const WAVE_RAMP = 0.45;
const WAVE_PATCH = 0.3;
const WAVE_LEAD = 0.52;

// value noise, 0..1 (a lattice of random values, smoothly interpolated)
const NOISE_GLSL = `
float wHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), s.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), s.x), s.y);
}`;

/** Wetness lookup shared by the tile shader (mosaic.ts) and the photo shader below (needs highp). */
export const WET_GLSL = `
uniform sampler2D uWet;  // how wet the glass is: a quarter-size copy of the canvas, 0..1 in red
uniform vec2 uWetAspect; // (canvas width / height, 1)
uniform vec2 uWetTexel;  // one texel of the wet map, in uv
uniform float uWetTime;
${NOISE_GLSL}
// wetness at uv (0..1 across the canvas, y up): the stored value with its edge roughened by slowly
// moving noise, so the outline of the drop wobbles and a drying trail breaks up into islands. Where
// a wave is coming in (green) the noise is at full strength from the first wet on, so the water
// comes in islands too (weak at little wet, it made the wave come in along one smooth front)
float wetAt(vec2 uv) {
  vec2 t = textureLod(uWet, uv, 0.0).rg;
  if (t.r <= 0.002) return 0.0;
  vec2 p = uv * uWetAspect;
  float n = wNoise(p * 7.0 + vec2(0.0, uWetTime * 0.35)) * 0.6 + wNoise(p * 17.0 - vec2(uWetTime * 0.5, 0.0)) * 0.4;
  return t.r + (n - 0.5) * 0.42 * max(smoothstep(0.0, 0.35, t.r), smoothstep(0.0, 0.03, t.g));
}
// how much a wave is coming in here (0..1)
float comingAt(vec2 uv) { return textureLod(uWet, uv, 0.0).g; }
// how far a tile at this wetness has shrunk away (0..1); the photo shows in step with it
float soakAt(float w) { return smoothstep(0.06, 0.58, w); }
// its slope over d texels either side (pointing into the water, where it is deeper)
vec2 wetSlope(vec2 uv, float d) {
  vec2 e = uWetTexel * d;
  return vec2(wetAt(uv + vec2(e.x, 0.0)) - wetAt(uv - vec2(e.x, 0.0)), wetAt(uv + vec2(0.0, e.y)) - wetAt(uv - vec2(0.0, e.y)));
}
`;

// one triangle that covers the whole target
const FULL_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const WET_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uTexel;   // one texel, in uv
uniform vec2 uAspect;  // (width / height, 1)
uniform vec4 uSeg;     // the drop moved from xy to zw since the last frame (uv)
uniform float uRadius; // its radius, in canvas heights
uniform float uAmount; // 0..1
uniform float uKeep;   // share of the old wetness that stays this frame
uniform float uSpread; // how much it evens out with its neighbours this frame
uniform float uDrip;   // how far it runs down this frame (uv)
uniform vec4 uWave;    // a wave running down the glass: its front (uv y), the depth of water behind it, strength, and a seed for its patches
out vec4 o;
${NOISE_GLSL}
void main() {
  vec2 uv = gl_FragCoord.xy * uTexel;
  vec2 q = uv + vec2(0.0, uDrip);
  float c = texture(uPrev, q).r;
  float s = 0.25 * (texture(uPrev, q + vec2(uTexel.x, 0.0)).r + texture(uPrev, q - vec2(uTexel.x, 0.0)).r + texture(uPrev, q + vec2(0.0, uTexel.y)).r + texture(uPrev, q - vec2(0.0, uTexel.y)).r);
  float w = max(0.0, mix(c, s, uSpread) * uKeep - (1.0 - uKeep) * 0.3);
  // the drop: round, drawn along the whole way it moved, so a quick sweep leaves no gaps
  vec2 p = uv * uAspect, a = uSeg.xy * uAspect, b = uSeg.zw * uAspect;
  vec2 pa = p - a, ba = b - a;
  float d = length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0));
  w = max(w, smoothstep(uRadius, uRadius * 0.3, d) * uAmount);
  // the wave: ahead of its front the water gathers in patches (where the noise is high it comes
  // first; the patches stay where they formed and grow, as the dry islands do behind it), then a
  // band of water, and where that has passed the glass dries as it does after the drop. Green
  // keeps where it is coming in this frame (for the photo: there it shows before the tiles shrink)
  float coming = 0.0;
  if (uWave.z > 0.0) {
    float behind = uv.y - uWave.x; // above the front: the water has reached it
    float n = wNoise(p * 5.0 + uWave.w) * 0.6 + wNoise(p * 11.0 - uWave.w) * 0.4;
    float rise = smoothstep(-${WAVE_RAMP.toFixed(2)}, ${(WAVE_RAMP * 0.25).toFixed(3)}, behind + (n - 0.5) * ${WAVE_PATCH.toFixed(2)});
    coming = rise * (1.0 - smoothstep(uWave.y * 0.5, uWave.y, behind)) * uWave.z;
    w = max(w, coming);
  }
  o = vec4(w, coming, 0.0, 1.0);
}`;

const PHOTO_VERT = `#version 300 es
precision highp float;
in vec2 aHome;   // a corner of the photo grid, in the portrait's units (-1..1, y up)
in float aDepth; // how far it stands out (the tiles' depth, smoothed)
in vec2 aUv;
uniform vec2 uRes, uTurn, uOffset;
uniform float uScale;
out vec2 vUv;
void main() {
  // the same turn and perspective as the tiles (mosaic.ts), so the photo lies right under them
  vec3 p = vec3(aHome, aDepth);
  float ry = uTurn.x * 0.38, rx = -uTurn.y * 0.22;
  p.xz = mat2(cos(ry), -sin(ry), sin(ry), cos(ry)) * p.xz;
  p.yz = mat2(cos(rx), -sin(rx), sin(rx), cos(rx)) * p.yz;
  float persp = 1.0 / (2.2 - p.z);
  vec2 clip = p.xy * persp * 2.2 * uScale;
  clip.x *= uRes.y / uRes.x;
  gl_Position = vec4(clip + uOffset, 0.0, 1.0);
  vUv = aUv;
}`;

const PHOTO_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uPhoto; // the cut-out, premultiplied (so its soft edge filters cleanly)
uniform vec2 uCanvas;     // canvas size, in device pixels
uniform float uShow;      // how strongly the water shows the photo (0: the glass is dry)
in vec2 vUv;
out vec4 o;
${WET_GLSL}
vec3 straight(vec4 c) { return c.rgb / max(c.a, 1e-3); }
void main() {
  // how the photo moves per screen pixel (taken first: there are no derivatives after a discard)
  vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  // (the cut-out ends in a straight line under the chest: it fades out before that)
  vec4 c = textureGrad(uPhoto, vUv, ux, uy) * smoothstep(1.0, 0.86, vUv.y);
  if (c.a < 0.004) discard; // not the person
  vec3 col = straight(c);
  float sA = 0.0; // how much of the photo shows here
  vec2 suv = gl_FragCoord.xy / uCanvas;
  vec2 here = uShow > 0.0 ? textureLod(uWet, suv, 0.0).rg : vec2(0.0);
  if (here.r > 0.002) {
    float w = wetAt(suv);
    // the photo shows as much as the tiles have shrunk (a tile's cover goes with the square of its
    // size), so it fades into them without a dark ring in between; the water's wobbling edge lies
    // where the photo gives way to the tiles. Where the wave is coming in it shows sooner, under
    // tiles that have hardly shrunk yet: as the glass dries the tiles come back over the photo
    // before it fades, and the wave comes in the same way round (the other way, half-shrunk tiles
    // over a faint photo laid a dark band along its front)
    float water = max(smoothstep(0.18, 0.34, w), smoothstep(0.03, 0.2, w) * smoothstep(0.0, 0.05, here.g));
    float s = soakAt(w);
    float film = s * (2.0 - s) * ${FILM.toFixed(2)};
    sA = max(water, film) * uShow * c.a;
    if (sA > 0.004) {
      // the edge of the water: which way is inward, and how close this point is to the edge line
      vec2 g = wetSlope(suv, 1.0);
      vec2 inward = g / max(length(g), 1e-5);
      float rim = water * (1.0 - water) * 4.0;
      // across the edge red and blue part a little, like the out-of-register plates of the intro;
      // green stays put, so the picture itself does not move or grow
      vec2 f = inward * rim * ${FRINGE.toFixed(1)};
      vec2 d = ux * f.x + uy * f.y;
      vec4 cr = textureGrad(uPhoto, vUv + d, ux, uy), cb = textureGrad(uPhoto, vUv - d, ux, uy);
      col = vec3(cr.a > 0.02 ? straight(cr).r : col.r, col.g, cb.a > 0.02 ? straight(cb).b : col.b);
      // (no shading on the edge: a highlight and a glint read as shine, and darkening the side
      // turned from the light laid a dark band along the wave's front, which always faces down)
    }
  }
  // the canvas keeps straight colour
  if (sA < 0.004) discard;
  o = vec4(min(col, vec3(1.0)), sA);
}`;

type MapData = { cols: number; rows: number; points: number[] };

export type Liquid = {
  /** the canvas was resized (device pixels, then CSS pixels): the wet map starts again at the new size */
  resize(width: number, height: number, cssWidth: number, cssHeight: number): void;
  /** before the tiles are drawn: moves the drop and updates the wet map; returns how strongly the
   * water shows (0: the glass is dry, the tiles can skip their lookup) */
  update(v: { time: number; dt: number; built: number; out: number; scale: number; offsetY: number }): number;
  /** sets the wet map's uniforms on a program that includes WET_GLSL (bound at the time) */
  uniforms(program: WebGLProgram, time: number): void;
  /** draws the photo under the water (between the background particles and the
   * tiles); returns whether it drew anything (and so changed the program and vertex array) */
  drawPhoto(v: { turnX: number; turnY: number; offsetY: number; scale: number }): boolean;
};

export function createLiquid(
  gl: WebGL2RenderingContext,
  {
    canvas,
    hero,
    photo,
    map,
    relief,
    toScreen,
  }: {
    canvas: HTMLCanvasElement;
    hero: HTMLElement;
    photo: string;
    map: MapData;
    /** how much depth the tiles have (mosaic.ts): the photo's mesh must have the same */
    relief: number;
    /** where a point of the portrait (its own units) is on the canvas, in uv (y up), unturned */
    toScreen: (hx: number, hy: number, hz: number) => { x: number; y: number };
  },
): Liquid | null {
  const compile = (vs: string, fs: string) => {
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.warn(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return gl.getProgramParameter(p, gl.LINK_STATUS) ? p : null;
  };
  const wetProg = compile(FULL_VERT, WET_FRAG);
  const photoProg = compile(PHOTO_VERT, PHOTO_FRAG);
  if (!wetProg || !photoProg) return null;

  // uniform locations, looked up once per program
  const where = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  const loc = (p: WebGLProgram, name: string) => {
    let m = where.get(p);
    if (!m) where.set(p, (m = new Map()));
    if (!m.has(name)) m.set(name, gl.getUniformLocation(p, name));
    return m.get(name)!;
  };
  gl.useProgram(wetProg);
  gl.uniform1i(loc(wetProg, 'uPrev'), 1);
  gl.useProgram(photoProg);
  gl.uniform1i(loc(photoProg, 'uWet'), 1);
  gl.uniform1i(loc(photoProg, 'uPhoto'), 2);
  const emptyVao = gl.createVertexArray();

  // ---- the wet map: two textures, read one and write the other each frame
  let W = 1, H = 1, ww = 1, wh = 1, cur = 0, cssW = 1, cssH = 1;
  let targets: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
  const makeTarget = () => {
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1); // never unit 0: that one holds the thumbnails
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ww, wh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    return { tex, fbo };
  };

  // ---- which cells of the portrait are the person (for the label: is the drop on the person?)
  const { cols, rows, points } = map;
  const half = Math.max(cols, rows) / 2;
  const person = new Uint8Array(cols * rows);
  for (let i = 0; i < points.length; i += 3) person[points[i + 1] * cols + points[i]] = 1;
  const onPerson = (x: number, y: number, scale: number, offsetY: number) => {
    // the drop's middle back into the portrait's grid (unturned and flat: the turn is small here)
    const hx = ((x * 2 - 1) * (W / H)) / scale;
    const hy = (y * 2 - 1 - offsetY) / scale;
    const col = Math.floor(hx * half + cols / 2), row = Math.floor(rows / 2 - hy * half);
    return col >= 0 && col < cols && row >= 0 && row < rows && person[row * cols + col] === 1;
  };

  // ---- the photo, on a grid with the portrait's depth (built once the photo has loaded)
  let photoReady = false;
  let meshVao: WebGLVertexArrayObject | null = null;
  let indexCount = 0;
  const buildMesh = () => {
    const N = cols * rows;
    const depth = new Float32Array(N), known = new Uint8Array(N);
    let mean = 0;
    for (let i = 0; i < points.length; i += 3) {
      const k = points[i + 1] * cols + points[i];
      depth[k] = (points[i + 2] / 255 - 0.45) * 0.42 * relief; // the tiles' own depth (mosaic.ts)
      known[k] = 1;
      mean += depth[k];
    }
    mean /= Math.max(1, points.length / 3);
    for (let k = 0; k < N; k++) if (!known[k]) depth[k] = mean;
    const at = (a: Float32Array, x: number, y: number) => a[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
    // around the person the surface carries on smoothly from its edge
    for (let pass = 0; pass < 40; pass++) {
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const k = y * cols + x;
          if (!known[k]) depth[k] = (at(depth, x - 1, y) + at(depth, x + 1, y) + at(depth, x, y - 1) + at(depth, x, y + 1)) / 4;
        }
    }
    // the photo is one surface, the tiles a relief of separate squares: soften it a little
    const blur = (a: Float32Array) => {
      const out = new Float32Array(N);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          let s = 0;
          for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += at(a, x + i, y + j);
          out[y * cols + x] = s / 9;
        }
      return out;
    };
    const soft = blur(blur(depth));
    // one vertex per cell corner: position, depth, uv
    const stride = 5;
    const verts = new Float32Array((cols + 1) * (rows + 1) * stride);
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const o = (j * (cols + 1) + i) * stride;
        verts[o] = (i - cols / 2) / half;
        verts[o + 1] = -(j - rows / 2) / half;
        verts[o + 2] = (at(soft, i - 1, j - 1) + at(soft, i, j - 1) + at(soft, i - 1, j) + at(soft, i, j)) / 4;
        verts[o + 3] = i / cols;
        verts[o + 4] = j / rows;
      }
    const index = new Uint16Array(cols * rows * 6);
    let n = 0;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
        index.set([a, c, b, b, c, d], n);
        n += 6;
      }
    indexCount = n;
    meshVao = gl.createVertexArray();
    gl.bindVertexArray(meshVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    const attr = (name: string, size: number, offset: number) => {
      const l = gl.getAttribLocation(photoProg, name);
      if (l < 0) return;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride * 4, offset);
    };
    attr('aHome', 2, 0);
    attr('aDepth', 1, 8);
    attr('aUv', 2, 12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  };
  const img = new Image();
  img.decoding = 'async';
  img.setAttribute('fetchpriority', 'low');
  img.src = photo;
  img
    .decode()
    .then(() => {
      // a few milliseconds of work: done when the page is idle, not in the middle of its opening
      const idle: (f: () => void, o: { timeout: number }) => void = window.requestIdleCallback?.bind(window) ?? ((f) => setTimeout(f, 200));
      idle(
        () => {
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.activeTexture(gl.TEXTURE0);
          buildMesh();
          photoReady = true;
        },
        { timeout: 2000 },
      );
    })
    .catch(() => {});

  // ---- the label beside the drop: "hold" on a computer, "tap" on a touch screen
  const tip = INTERACTIVE ? hero.querySelector<HTMLElement>('[data-liquid-tip]') : null;
  const tipText = tip?.firstElementChild as HTMLElement | null;
  if (tipText) tipText.textContent = finePointer ? 'Hold to reveal' : 'Tap to reveal';
  let tried = false;
  try {
    tried = sessionStorage.getItem(TRIED) === '1';
  } catch {}
  const markTried = () => {
    if (tried) return;
    tried = true;
    try {
      sessionStorage.setItem(TRIED, '1');
    } catch {}
  };
  let tipOn = false, tipMoveUntil = 0, tipW = 0;
  // its width, for keeping it inside the hero (measured here, never in the frame loop)
  if (tip) document.fonts?.ready.then(() => (tipW = tip.offsetWidth));
  const showTip = (on: boolean, x: number, y: number, r: number, time: number) => {
    if (!tip) return;
    if (on !== tipOn) {
      tipOn = on;
      tip.classList.toggle('is-on', on);
    }
    // it follows the drop while shown, and while it fades out
    if (on) tipMoveUntil = time + 0.3;
    if (time > tipMoveUntil) return;
    // just past the water's lower right edge, kept inside the hero
    const px = Math.min(x * cssW + r * cssH * 0.55, cssW - tipW - 12);
    const py = (1 - y) * cssH + r * cssH * 0.55;
    tip.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
  };
  let restFor = 0; // how long the drop has been on the person
  const tipAt = { x: 0, y: 0, until: -1 }; // the touch label: where, and until when

  // ---- where the drop wants to be: the hovering pointer or a tap
  const aim = { x: 0.5, y: 0.5 };
  const drop = { x: 0.5, y: 0.5, px: 0.5, py: 0.5, amount: 0, r: 0 };
  let hovering = false, held = false, tapUntil = -1, lastWet = -Infinity, lastType = '';
  // ---- the wave: how long since the last one, how far the one running has got, and its patches
  const waves = !reduced;
  let waveClock = WAVE_EVERY - WAVE_FIRST, waveT = -1, waveFrom = 1, waveSeed = 0, waved = false;
  const interactive = (t: EventTarget | null) => t instanceof Element && !!t.closest('a, button, input, textarea, select, [data-peek]');
  const toUv = (e: MouseEvent) => {
    const b = canvas.getBoundingClientRect();
    aim.x = (e.clientX - b.left) / b.width;
    aim.y = 1 - (e.clientY - b.top) / b.height;
  };
  if (INTERACTIVE) {
    hero.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        toUv(e);
        hovering = true;
      },
      { passive: true },
    );
    hero.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      hovering = false;
      held = false;
    });
    hero.addEventListener('pointerdown', (e) => {
      lastType = e.pointerType;
      if (e.pointerType === 'touch' || e.button !== 0 || interactive(e.target)) return;
      held = true;
      waveClock = 0; // someone is trying it: the next wave can wait
      markTried();
    });
    const release = () => (held = false);
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    addEventListener('blur', release);
    // a tap drops water where it lands (a click, so a swipe that scrolls the page drops nothing)
    hero.addEventListener('click', (e) => {
      if (lastType !== 'touch' || interactive(e.target)) return;
      toUv(e);
      tapUntil = gsap.ticker.time + 0.9;
      waveClock = 0; // someone is trying it: the next wave can wait
      markTried();
    });
  }

  // the top of the head, and a point on the face beside an eye (for the label), in uv on the
  // canvas as the portrait stands now
  let headRow = rows, faceSum = 0, faceCount = 0;
  for (let i = 1; i < points.length; i += 3) headRow = Math.min(headRow, points[i]);
  for (let i = 0; i < points.length; i += 3) {
    if (points[i + 1] > headRow + rows * 0.22) continue;
    faceSum += points[i];
    faceCount++;
  }
  const faceX = ((faceCount ? faceSum / faceCount : cols / 2) - cols * 0.06 + 0.5 - cols / 2) / half;
  const headTop = () => toScreen(0, -(headRow - rows / 2) / half, 0).y;
  const face = () => toScreen(faceX, -(headRow + rows * 0.3 - rows / 2) / half, 0);

  const setWet = (program: WebGLProgram, time: number) => {
    gl.uniform1i(loc(program, 'uWet'), 1);
    gl.uniform2f(loc(program, 'uWetAspect'), W / H, 1);
    gl.uniform2f(loc(program, 'uWetTexel'), 1 / ww, 1 / wh);
    gl.uniform1f(loc(program, 'uWetTime'), reduced ? 0 : time);
  };
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let show = 0;

  return {
    uniforms: setWet,

    resize(width, height, cssWidth, cssHeight) {
      W = width;
      H = height;
      cssW = cssWidth;
      cssH = cssHeight;
      ww = Math.max(1, Math.round(width / 4));
      wh = Math.max(1, Math.round(height / 4));
      for (const t of targets) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      }
      targets = [makeTarget(), makeTarget()];
      cur = 0;
    },

    update({ time, dt, built, out, scale, offsetY }) {
      const active = photoReady && built > 0.97 && out < 0.06;
      // scrolling away: the water goes with the portrait
      const leave = smooth(0.02, 0.1, out);
      // the wave: every WAVE_EVERY seconds the portrait is on screen (this only runs while it is),
      // from just above the head to below the picture, steady in the middle of its way
      if (waves && active) {
        if (waveT < 0) {
          waveClock += dt;
          if (waveClock >= WAVE_EVERY) {
            waveClock = 0;
            waveT = 0;
            waveFrom = headTop() + WAVE_LEAD;
            waveSeed = Math.random() * 40; // each wave comes in its own patches
          }
        } else if ((waveT += dt / WAVE_TIME) >= 1) {
          waveT = -1;
          // after the first one, on a touch screen, the label: tap to do it yourself
          if (INTERACTIVE && !waved && !finePointer) {
            waved = true;
            const at = face();
            Object.assign(tipAt, { x: at.x, y: at.y, until: time + 2.8 });
          }
        }
      } else waveT = -1;
      const waveAt = waveT < 0 ? 0 : waveFrom - (waveFrom + WAVE_BAND + 0.04) * (0.5 - 0.5 * Math.cos(Math.PI * waveT));
      if (waveT >= 0) lastWet = time;
      const tapped = tapUntil > time;
      let want = hovering || tapped ? 1 : 0;
      const ax = aim.x, ay = aim.y;
      if (!active) want = 0;
      const size = RADIUS * scale * (tapped ? TAP : 1) * (held && !reduced ? SWELL : 1);
      // a new drop starts where it is wanted (it does not sweep in from where the last one dried)
      if (drop.amount < 0.02) {
        drop.x = drop.px = ax;
        drop.y = drop.py = ay;
        if (want > 0 && !reduced) drop.r = size * 0.45;
      }
      const follow = reduced ? 1 : 1 - Math.exp(-dt * FOLLOW);
      drop.x += (ax - drop.x) * follow;
      drop.y += (ay - drop.y) * follow;
      drop.amount += (want - drop.amount) * (reduced ? 1 : 1 - Math.exp(-dt * 9));
      // it swells slowly, like water spreading, and draws back a little quicker
      drop.r = reduced ? size : drop.r + (size - drop.r) * (1 - Math.exp(-dt * (size > drop.r ? 3.2 : 6)));
      if (drop.amount > 0.002) lastWet = time;

      // the label: on a computer once the drop has been on the person for a moment (until the
      // button has been held), on a touch screen after the first wave (until the first tap)
      if (tip && finePointer) {
        const over = active && hovering && !held && !tried && onPerson(drop.x, drop.y, scale, offsetY);
        restFor = over ? restFor + dt : 0;
        showTip(over && restFor > TIP_AFTER, drop.x, drop.y, drop.r, time);
      } else if (tip) showTip(!tried && time < tipAt.until && out < 0.06, tipAt.x, tipAt.y, RADIUS * scale, time);

      // once the glass is dry there is nothing to update
      if (time - lastWet > DRY || !targets.length) {
        drop.px = drop.x;
        drop.py = drop.y;
        return (show = 0);
      }

      const steps = dt * 60;
      const keep = reduced ? 0 : Math.pow(KEEP, steps);
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets[1 - cur].fbo);
      gl.viewport(0, 0, ww, wh);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(wetProg);
      gl.bindVertexArray(emptyVao);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
      gl.uniform2f(loc(wetProg, 'uTexel'), 1 / ww, 1 / wh);
      gl.uniform2f(loc(wetProg, 'uAspect'), W / H, 1);
      gl.uniform4f(loc(wetProg, 'uSeg'), drop.px, drop.py, drop.x, drop.y);
      gl.uniform1f(loc(wetProg, 'uRadius'), drop.r);
      gl.uniform1f(loc(wetProg, 'uAmount'), drop.amount);
      gl.uniform1f(loc(wetProg, 'uKeep'), keep);
      gl.uniform1f(loc(wetProg, 'uSpread'), reduced ? 0 : 1 - Math.pow(1 - SPREAD, steps));
      gl.uniform1f(loc(wetProg, 'uDrip'), reduced ? 0 : DRIP * steps);
      gl.uniform4f(loc(wetProg, 'uWave'), waveAt, WAVE_BAND, waveT < 0 ? 0 : 1, waveSeed);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cur = 1 - cur;
      // unit 1 now holds the fresh map, for the photo and the tiles
      gl.bindTexture(gl.TEXTURE_2D, targets[cur].tex);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindVertexArray(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.enable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      drop.px = drop.x;
      drop.py = drop.y;
      return (show = photoReady ? 1 - leave : 0);
    },

    drawPhoto({ turnX, turnY, offsetY, scale }) {
      if (!photoReady || !meshVao || show <= 0) return false;
      gl.useProgram(photoProg);
      gl.bindVertexArray(meshVao);
      gl.disable(gl.DEPTH_TEST);
      // the canvas keeps straight (not premultiplied) colour: add the photo as colour plus coverage
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(loc(photoProg, 'uRes'), W, H);
      gl.uniform2f(loc(photoProg, 'uCanvas'), W, H);
      gl.uniform2f(loc(photoProg, 'uTurn'), turnX, turnY);
      gl.uniform2f(loc(photoProg, 'uOffset'), 0, offsetY);
      gl.uniform1f(loc(photoProg, 'uScale'), scale);
      gl.uniform1f(loc(photoProg, 'uShow'), show);
      setWet(photoProg, gsap.ticker.time);
      gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.bindVertexArray(null);
      return true;
    },
  };
}
