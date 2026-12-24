// Strips with bent sides on a WebGL canvas, drawn the way the home page's work section does it
// (strips.ts), for others to lay out: the faces on the Playground (faces.ts), the project page
// (shelf.ts) and the work page's grid (covers.ts).
//
// Between the strips are strings, from the first one's side to the last one's. Who uses this moves them
// (`strings[k].x`) and says how each strip is to look (`bands[i]`); the strings lag behind, swing to a
// stop and give when they are pulled, and that bends the strips' sides. Whoever has more than one row of
// strips on the canvas brings strings of its own (`swing`, `pluck`) and says between which of them each
// strip is drawn (`draw(parts)`).

const STRING = { k: 190, c: 5.5, lag: 0.045 };
/** the ring that runs out through a picture: how long it takes (seconds), how broad it is, from one of
 * its lines to the next (px), as in ripple.ts */
const RING = { time: 1.4, band: 210, gap: 5.6 };
/** how wide the small copy of a picture is that stays when it is let go of (px, or so) */
const SMALL = 150;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const VERT = `#version 300 es
in vec2 aQ;
uniform vec2 uStage, uSpan, uReach;
uniform float uRows;
out vec2 vP;
void main() {
  vP = vec2(mix(uSpan.x, uSpan.y, aQ.x), mix(uReach.x, uReach.y, aQ.y));
  vec2 p = (uRows > .5 ? vP.yx : vP) / uStage * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vP;                // along the row of strips, and across it (px)
out vec4 o;
uniform vec2 uReach;       // from where to where the strip goes, across
uniform float uRows;       // 1: the strips lie on top of each other
uniform vec2 uEdge;        // where its two sides are
uniform vec4 uBend;        // how far they are bent, and where along them (0 to 1) the most
uniform float uRound;      // its corners
uniform vec4 uPic;         // its picture: the middle of it, and its size (px)
uniform float uSway;       // 1: the picture is bent along with the sides
uniform float uColour;     // 0: grey and dark, 1: in colour
uniform float uShade;      // darker towards the end of it, behind a name
uniform float uRise;       // how far it has come up from its lower edge (0 to 1)
uniform float uLit;        // it fades in once it is there
uniform float uAlpha;
uniform float uRush;       // how far its red and blue part
uniform vec2 uFade;        // how much of it fades out, at its beginning and at its end
uniform vec4 uRing;        // where a ring runs out from (px), how far it has got, how strong it is (0: there is none)
uniform float uDpr;
uniform float uCrisp;      // how much larger a copy of the picture is taken than the one that would fit
uniform sampler2D uTex;

vec3 pic(vec2 uv) { return texture(uTex, uv, -uCrisp).rgb; }
float line(float at, float thick) {
  float off = abs(fract(at) - .5) * ${RING.gap.toFixed(1)};
  return clamp((thick * ${(RING.gap / 2).toFixed(2)} - off) * uDpr + .5, 0., 1.);
}
// a string, fixed at both ends
float bow(float v, float at) { return sin(1.5708 * (v < at ? v / at : (1. - v) / (1. - at))); }

void main() {
  // coming up, side by side its top comes up from the bottom of its reach; on top of each other its upper
  // side from its lower one (the picture stays where it is: it is uncovered)
  vec2 reach = vec2(uRows > .5 ? uReach.x : mix(uReach.y, uReach.x, uRise), uReach.y);
  float v = clamp((vP.y - reach.x) / max(1., reach.y - reach.x), 0., 1.);
  float a = uEdge.x + uBend.x * bow(v, uBend.z);
  float b = uEdge.y + uBend.y * bow(v, uBend.w);
  float bent = (a + b - uEdge.x - uEdge.y) * .5;
  if (uRows > .5) a = mix(b, a, uRise);
  vec2 mid = vec2(a + b, reach.x + reach.y) * .5, size = vec2(b - a, reach.y - reach.x) * .5;
  float r = min(uRound, min(size.x, size.y));
  vec2 q = abs(vP - mid) - size + r;
  float cover = clamp(.5 - (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r) * uDpr, 0., 1.);
  if (cover <= 0. || size.x <= 0.) discard;

  vec2 p = vP;
  p.x -= uSway * bent;
  if (uRows > .5) p = p.yx;
  vec2 uv = .5 + (p - uPic.xy) / uPic.zw;
  vec2 rush = uRows > .5 ? vec2(0., uRush) : vec2(uRush, 0.);
  vec3 c = vec3(pic(uv + rush).r, pic(uv).g, pic(uv - rush).b);
  float down = uRows > .5 ? smoothstep(.1, .9, 1. - v) : v;
  vec3 shut = vec3(dot(c, vec3(.3, .59, .11)) * .45 + .015) * mix(1., .45, uShade * down);
  // (open, the name is at its bottom; where they lie on top of each other, at its top)
  float dark = uRows > .5 ? 1. - smoothstep(0., .65, (vP.x - a) / max(1., b - a)) : smoothstep(.5, 1., v);
  vec3 open = max(c, vec3(9., 9., 10.) / 255.) * mix(1., .3, uShade * dark);
  // along the ring it is engraved for a moment, in lines that part into the three plates
  if (uRing.w > 0.) {
    vec2 d = p - uRing.xy;
    float from = max(length(d), 1.);
    float x = (uRing.z - from) / ${RING.band.toFixed(1)};
    if (x > 0. && x < 1.) {
      float deep = smoothstep(0., .2, x) * (1. - smoothstep(.28, 1., x)) * uRing.w;
      vec3 there = pic(uv - d / from * deep * 9. / uPic.zw);
      float thick = mix(1.15, .14 + .48 * smoothstep(.02, .85, dot(there, vec3(.3, .59, .11))), deep);
      float at = from / ${RING.gap.toFixed(1)}, part = deep * .13;
      vec3 l = vec3(line(at - part, thick), line(at, thick), line(at + part, thick));
      float all = min(l.r, min(l.g, l.b)), any = max(l.r, max(l.g, l.b));
      vec3 plates = (1. - (1. - l.r * vec3(.098, .827, .878)) * (1. - l.g * vec3(1., .8, .302)) * (1. - l.b * vec3(1., .478, .761))) * max(max(there.r, max(there.g, there.b)), .35);
      open = mix(plates, there, all / max(any, .001)) * any;
    }
  }
  if (uFade.x > 0.) cover *= smoothstep(0., uFade.x, v);
  if (uFade.y > 0.) cover *= smoothstep(0., uFade.y, 1. - v);
  cover *= uAlpha;
  o = vec4(mix(uFade.y > 0. ? vec3(9., 9., 10.) / 255. : vec3(.071, .071, .075), mix(shut, open, uColour), uLit) * cover, cover);
}`;

export interface Band {
  /** from where to where it goes, across (px) */
  from: number;
  to: number;
  /** where its picture lies on the stage (px): the middle of it, and its size */
  x: number;
  y: number;
  w: number;
  h: number;
  sway: number;
  /** 0: grey and dark, 1: in colour */
  colour: number;
  /** how far it has come up from its lower edge (0 to 1) */
  rise: number;
  shade: number;
  rush: number;
  alpha: number;
  /** its picture: how much wider than high it is, and how far it has come in (0: not there yet) */
  ratio: number;
  lit: number;
  tex: WebGLTexture | null;
  /** only a small copy of it is left (`drop`) */
  rough: boolean;
  img: HTMLImageElement | null;
}

export interface Str {
  x: number;
  was: number;
  pull: number;
  v: number;
  at: number;
}

/** A strip to draw: which one, and the strings at its sides. */
export type Part = readonly [i: number, a: Str, b: Str];

/** Strings swing on (`dt` in seconds); says whether they still do. */
export function swing(strings: Str[], dt: number, from = 0, to = strings.length) {
  let busy = false;
  for (let k = from; k < to; k++) {
    const s = strings[k];
    const speed = (s.x - s.was) / dt;
    s.was = s.x;
    s.v += (-(s.pull + speed * STRING.lag) * STRING.k - s.v * STRING.c) * dt;
    s.pull += s.v * dt;
    busy ||= Math.abs(s.pull) > 0.1 || Math.abs(s.v) > 1;
  }
  return busy;
}
/** The pointer went from one spot to another (along the row, px; `across` it, 0 to 1): the strings between
 * (not the first and the last) are pulled along, `most` px or so. Says whether there were any. */
export function pluck(strings: Str[], from: number, to: number, across: number, most: number) {
  let any = false;
  for (let k = 1; k < strings.length - 1; k++) {
    const s = strings[k];
    if ((from - s.x) * (to - s.x) >= 0) continue;
    s.v += clamp((to - from) * 40, -most * 16, most * 16);
    s.at = clamp(across, 0.15, 0.85);
    any = true;
  }
  return any;
}

const contextOf = (canvas: HTMLCanvasElement) => canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
const build = (gl: WebGL2RenderingContext) => {
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'aQ');
  gl.linkProgram(prog);
  return prog;
};
const warmed = new WeakMap<HTMLCanvasElement, WebGLProgram>();
/** Before `makeBands`, on a page that is being scrolled: the shader is compiled beside everything else
 * (to ask how that went is to wait for it, which held the page up for some 70ms). */
export async function warm(canvas: HTMLCanvasElement) {
  const gl = contextOf(canvas), beside = gl?.getExtension('KHR_parallel_shader_compile');
  if (!gl || !beside) return;
  const prog = build(gl);
  warmed.set(canvas, prog);
  while (!gl.isContextLost() && !gl.getProgramParameter(prog, beside.COMPLETION_STATUS_KHR)) await new Promise((then) => setTimeout(then, 30));
}

export function makeBands(canvas: HTMLCanvasElement, imgs: (HTMLImageElement | null)[], changed: () => void) {
  const gl = contextOf(canvas);
  if (!gl) return null;
  const bands: Band[] = imgs.map((img) => ({
    from: 0, to: 0, x: 0, y: 0, w: 1, h: 1, sway: 1, colour: 1, rise: 1, shade: 0, rush: 0, alpha: 1, lit: 0, tex: null, rough: false, img,
    ratio: img ? Number(img.getAttribute('width')) / Number(img.getAttribute('height')) || 1.5 : 1.5,
  }));
  const strings: Str[] = Array.from({ length: bands.length + 1 }, () => ({ x: 0, was: 0, pull: 0, v: 0, at: 0.5 }));

  let u: Record<string, WebGLUniformLocation | null> = {};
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
    const prog = warmed.get(canvas) ?? build(gl);
    warmed.delete(canvas);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('bands:', gl.getProgramInfoLog(prog), ...(gl.getAttachedShaders(prog) ?? []).map((s) => gl.getShaderInfoLog(s)));
      return false;
    }
    gl.useProgram(prog);
    u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(prog, i)!.name;
      u[name] = gl.getUniformLocation(prog, name);
    }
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
  if (!setUp()) return null;

  let W = 1, H = 1, dpr = 1, rows = false, gap = 0, round = 0;
  let fade: [number, number] = [0, 0];
  /** how far a string bends at the most (px) */
  let most = 60;
  /** the strip a ring runs through (-1: none), where from, how far it has to go, how far it has got (0 to 1) */
  const ring = { i: -1, x: 0, y: 0, far: 1, t: 0 };
  const bend = (s: Str) => most * Math.tanh(s.pull / most);
  const sizes = new WeakMap<WebGLTexture, { w: number; h: number }>();

  /** Fetches a picture, as large as it is shown (`need`: how wide, in the screen's own pixels), and readies it for drawing. */
  const load = async (i: number, need: number) => {
    const band = bands[i], img = band.img;
    const there = () => band.tex && !band.rough;
    if (!img || there()) return;
    const files = [...img.srcset.matchAll(/(\S+) (\d+)w/g)].map((m) => ({ src: m[1], w: Number(m[2]) })).sort((a, b) => a.w - b.w);
    const src = (files.find((f) => f.w >= need * 0.95) ?? files.at(-1))?.src ?? img.src;
    const map = await createImageBitmap(await (await fetch(src)).blob());
    if (gl.isContextLost() || there()) return;
    if (band.tex) gl.deleteTexture(band.tex);
    band.tex = texture();
    band.rough = false;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
    gl.generateMipmap(gl.TEXTURE_2D);
    sizes.set(band.tex!, { w: map.width, h: map.height });
    band.ratio = map.width / map.height;
    map.close();
    changed();
  };
  /** Lets go of a picture (`load` fetches it again). A small copy stays, one of those it is made smaller with
   * anyway, so that its strip is not empty when one comes back to it. */
  let copier: WebGLFramebuffer | null = null;
  const drop = (i: number) => {
    const band = bands[i], whole = band.tex;
    if (!whole || band.rough || gl.isContextLost()) return;
    const { w, h } = sizes.get(whole)!, level = Math.max(0, Math.round(Math.log2(w / SMALL)));
    gl.bindFramebuffer(gl.FRAMEBUFFER, (copier ??= gl.createFramebuffer()));
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, whole, level);
    band.tex = texture();
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, Math.max(1, w >> level), Math.max(1, h >> level), 0);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteTexture(whole);
    band.rough = true;
  };
  const one = (i: number, a: Str, b: Str) => {
    const band = bands[i];
    const l = a.x + gap / 2, r = b.x - gap / 2;
    if (r - l < 0.5 || band.alpha < 0.004 || band.rise < 0.003) return;
    const soft = Math.min(1, (r - l) / 12);
    const ba = bend(a) * soft, bb = bend(b) * soft;
    gl.bindTexture(gl.TEXTURE_2D, band.tex ?? blank);
    gl.uniform2f(u.uSpan, l + Math.min(0, ba) - 1, r + Math.max(0, bb) + 1);
    gl.uniform2f(u.uReach, band.from, band.to);
    gl.uniform2f(u.uEdge, l, r);
    gl.uniform4f(u.uBend, ba, bb, a.at, b.at);
    gl.uniform1f(u.uRound, round);
    gl.uniform4f(u.uPic, band.x, band.y, band.w, band.h);
    gl.uniform1f(u.uSway, band.sway);
    gl.uniform1f(u.uColour, band.colour);
    gl.uniform1f(u.uShade, band.shade);
    gl.uniform1f(u.uRise, band.rise);
    gl.uniform1f(u.uLit, band.lit);
    gl.uniform1f(u.uAlpha, band.alpha);
    gl.uniform1f(u.uRush, band.rush);
    const gone = Math.sin((Math.PI / 2) * ring.t);
    gl.uniform4f(u.uRing, ring.x, ring.y, gone * (ring.far + RING.band), i === ring.i ? 1 - 0.55 * gone : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    bands.forEach((b) => Object.assign(b, { tex: null, rough: false, lit: 0 }));
    copier = null;
  });

  return {
    bands,
    strings,
    load,
    drop,
    get most() {
      return most;
    },
    get dpr() {
      return dpr;
    },
    bend,
    /** After the context was lost: set up again (`then` loads the pictures). */
    restored(then: () => void) {
      canvas.addEventListener('webglcontextrestored', () => setUp() && then());
    },
    /** How large the stage is. `crisp`: how much larger a copy of a picture is drawn than the one that fits
     * (0: none; about half a step is what browsers do, and it keeps small print legible); `fine`: how many of
     * the screen's own pixels a pixel of the page has at the most. */
    size(w: number, h: number, o: { rows?: boolean; gap: number; round: number; most: number; fade?: [number, number]; crisp?: number; fine?: number }) {
      W = w;
      H = h;
      rows = !!o.rows;
      fade = o.fade ?? [0, 0];
      ({ gap, round, most } = o);
      dpr = Math.min(devicePixelRatio || 1, o.fine ?? 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.uStage, W, H);
      gl.uniform1f(u.uRows, rows ? 1 : 0);
      gl.uniform1f(u.uDpr, dpr);
      gl.uniform1f(u.uCrisp, o.crisp ?? 0);
      gl.uniform2f(u.uFade, fade[0], fade[1]);
    },
    /** The strings swing on; says whether they still do. The first and the last are the stage's sides. */
    swing(dt: number) {
      let busy = false;
      if (ring.i >= 0) {
        busy = true;
        ring.t += dt / (RING.time * clamp(ring.far / 520, 0.85, 1.35));
        if (ring.t >= 1) ring.i = -1;
      }
      return swing(strings, dt, 1, strings.length - 1) || busy;
    },
    /** A ring runs out through a strip, from a spot on the stage (px). */
    ring(i: number, x: number, y: number) {
      const b = bands[i];
      const far = Math.hypot(b.w / 2 + Math.abs(x - b.x), b.h / 2 + Math.abs(y - b.y));
      Object.assign(ring, { i, x, y, far: Math.min(far, Math.hypot(W, H)), t: 0 });
    },
    /** The stage lies elsewhere now (so much further up, px): the ring stays where it was. */
    moved(by: number) {
      ring.y += by;
    },
    /** The pointer went from one spot to another (`along` the row, px; `across` it, 0 to 1): the strings
     * between are pulled along. */
    pluck(from: number, to: number, across: number) {
      pluck(strings, from, to, across, most);
    },
    /** The outline of a strip as it is drawn, for what lies over it on the page (a clip-path's path). `to`
     * says where a spot on the stage (along the row and across it, px) is in there. */
    outline(i: number, to: (along: number, across: number) => [number, number]) {
      const { from, to: end } = bands[i], [a, b] = [strings[i], strings[i + 1]];
      const l = a.x + gap / 2, r = Math.max(l, b.x - gap / 2), high = end - from;
      const soft = Math.min(1, (r - l) / 12), c = Math.min(round, (r - l) / 2, high / 2);
      const bow = (s: Str, y: number) => bend(s) * soft * Math.sin((Math.PI / 2) * (y / high < s.at ? y / high / s.at : (1 - y / high) / (1 - s.at)));
      type Spot = [along: number, down: number];
      const left = (y: number): Spot => [l + bow(a, y), y], right = (y: number): Spot => [r + bow(b, y), y];
      const at = ([x, y]: Spot) => to(x, from + y).map((v) => v.toFixed(1)).join(' ');
      // (a corner: a quarter of a circle, near enough)
      const near = (p: Spot, q: Spot): Spot => [p[0] + (q[0] - p[0]) * 0.552, p[1] + (q[1] - p[1]) * 0.552];
      const corner = (p: Spot, q: Spot, then: Spot) => `C${at(near(p, q))} ${at(near(then, q))} ${at(then)}`;
      const steps = Array.from({ length: 17 }, (_, j) => c + ((high - 2 * c) * j) / 16);
      const top: [Spot, Spot] = [[l + c, 0], [r - c, 0]], foot: [Spot, Spot] = [[l + c, high], [r - c, high]];
      return (
        `M${at(top[0])}L${at(top[1])}${corner(top[1], right(0), right(c))}L${steps.map((y) => at(right(y))).join('L')}` +
        `${corner(right(high - c), right(high), foot[1])}L${at(foot[0])}${corner(foot[0], left(high), left(high - c))}` +
        `L${steps.reverse().map((y) => at(left(y))).join('L')}${corner(left(c), left(0), top[0])}Z`
      );
    },
    /** Draws all of them, side by side; or those it is given. */
    draw(parts?: readonly Part[]) {
      if (gl.isContextLost()) return;
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (parts) parts.forEach(([i, a, b]) => one(i, a, b));
      else bands.forEach((_, i) => one(i, strings[i], strings[i + 1]));
    },
  };
}
export type Bands = NonNullable<ReturnType<typeof makeBands>>;
