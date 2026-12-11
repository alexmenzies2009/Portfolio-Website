// Strips with bent sides on a WebGL canvas, drawn the way the home page's work section does it
// (strips.ts), for others to lay out: the faces on the Playground (faces.ts) and the project page
// (shelf.ts).
//
// Between the strips are strings, from the first one's side to the last one's. Who uses this moves them
// (`strings[k].x`) and says how each strip is to look (`bands[i]`); the strings lag behind, swing to a
// stop and give when they are pulled, and that bends the strips' sides.

const STRING = { k: 190, c: 5.5, lag: 0.045 };
/** the ring that runs out through a picture: how long it takes (seconds), how broad it is, from one of
 * its lines to the next (px), as in ripple.ts */
const RING = { time: 1.4, band: 210, gap: 5.6 };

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
uniform float uLit;        // it fades in once it is there
uniform float uAlpha;
uniform float uRush;       // how far its red and blue part
uniform vec2 uFade;        // how much of it fades out, at its beginning and at its end
uniform vec4 uRing;        // where a ring runs out from (px), how far it has got, how strong it is (0: there is none)
uniform float uDpr;
uniform sampler2D uTex;

float line(float at, float thick) {
  float off = abs(fract(at) - .5) * ${RING.gap.toFixed(1)};
  return clamp((thick * ${(RING.gap / 2).toFixed(2)} - off) * uDpr + .5, 0., 1.);
}
// a string, fixed at both ends
float bow(float v, float at) { return sin(1.5708 * (v < at ? v / at : (1. - v) / (1. - at))); }

void main() {
  float v = clamp((vP.y - uReach.x) / max(1., uReach.y - uReach.x), 0., 1.);
  float a = uEdge.x + uBend.x * bow(v, uBend.z);
  float b = uEdge.y + uBend.y * bow(v, uBend.w);
  vec2 mid = vec2(a + b, uReach.x + uReach.y) * .5, size = vec2(b - a, uReach.y - uReach.x) * .5;
  float r = min(uRound, min(size.x, size.y));
  vec2 q = abs(vP - mid) - size + r;
  float cover = clamp(.5 - (length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r) * uDpr, 0., 1.);
  if (cover <= 0. || size.x <= 0.) discard;

  vec2 p = vP;
  p.x -= uSway * (mid.x - (uEdge.x + uEdge.y) * .5);
  if (uRows > .5) p = p.yx;
  vec2 uv = .5 + (p - uPic.xy) / uPic.zw;
  vec2 rush = uRows > .5 ? vec2(0., uRush) : vec2(uRush, 0.);
  vec3 c = vec3(texture(uTex, uv + rush).r, texture(uTex, uv).g, texture(uTex, uv - rush).b);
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
      vec3 pic = texture(uTex, uv - d / from * deep * 9. / uPic.zw).rgb;
      float thick = mix(1.15, .14 + .48 * smoothstep(.02, .85, dot(pic, vec3(.3, .59, .11))), deep);
      float at = from / ${RING.gap.toFixed(1)}, part = deep * .13;
      vec3 l = vec3(line(at - part, thick), line(at, thick), line(at + part, thick));
      float all = min(l.r, min(l.g, l.b)), any = max(l.r, max(l.g, l.b));
      vec3 plates = (1. - (1. - l.r * vec3(.098, .827, .878)) * (1. - l.g * vec3(1., .8, .302)) * (1. - l.b * vec3(1., .478, .761))) * max(max(pic.r, max(pic.g, pic.b)), .35);
      open = mix(plates, pic, all / max(any, .001)) * any;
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
  shade: number;
  rush: number;
  alpha: number;
  /** its picture: how much wider than high it is, and how far it has come in (0: not there yet) */
  ratio: number;
  lit: number;
  tex: WebGLTexture | null;
  img: HTMLImageElement | null;
}

export interface Str {
  x: number;
  was: number;
  pull: number;
  v: number;
  at: number;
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
    from: 0, to: 0, x: 0, y: 0, w: 1, h: 1, sway: 1, colour: 1, shade: 0, rush: 0, alpha: 1, lit: 0, tex: null, img,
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

  /** Fetches a picture, as large as it is shown (`need`: how wide, in the screen's own pixels), and readies it for drawing. */
  const load = async (i: number, need: number) => {
    const band = bands[i], img = band.img;
    if (!img || band.tex) return;
    const files = [...img.srcset.matchAll(/(\S+) (\d+)w/g)].map((m) => ({ src: m[1], w: Number(m[2]) })).sort((a, b) => a.w - b.w);
    const src = (files.find((f) => f.w >= need * 0.95) ?? files.at(-1))?.src ?? img.src;
    const map = await createImageBitmap(await (await fetch(src)).blob());
    if (gl.isContextLost() || band.tex) return;
    band.tex = texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
    gl.generateMipmap(gl.TEXTURE_2D);
    band.ratio = map.width / map.height;
    map.close();
    changed();
  };

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    bands.forEach((b) => Object.assign(b, { tex: null, lit: 0 }));
  });

  return {
    bands,
    strings,
    load,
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
    size(w: number, h: number, o: { rows?: boolean; gap: number; round: number; most: number; fade?: [number, number] }) {
      W = w;
      H = h;
      rows = !!o.rows;
      fade = o.fade ?? [0, 0];
      ({ gap, round, most } = o);
      dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.uStage, W, H);
      gl.uniform1f(u.uRows, rows ? 1 : 0);
      gl.uniform1f(u.uDpr, dpr);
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
      for (let k = 1; k < strings.length - 1; k++) {
        const s = strings[k];
        const speed = (s.x - s.was) / dt;
        s.was = s.x;
        s.v += (-(s.pull + speed * STRING.lag) * STRING.k - s.v * STRING.c) * dt;
        s.pull += s.v * dt;
        busy ||= Math.abs(s.pull) > 0.1 || Math.abs(s.v) > 1;
      }
      return busy;
    },
    /** A ring runs out through a strip, from a spot on the stage (px). */
    ring(i: number, x: number, y: number) {
      const b = bands[i];
      const far = Math.hypot(b.w / 2 + Math.abs(x - b.x), b.h / 2 + Math.abs(y - b.y));
      Object.assign(ring, { i, x, y, far: Math.min(far, Math.hypot(W, H)), t: 0 });
    },
    /** The pointer went from one spot to another (`along` the row, px; `across` it, 0 to 1): the strings
     * between are pulled along. */
    pluck(from: number, to: number, across: number) {
      for (let k = 1; k < strings.length - 1; k++) {
        const s = strings[k];
        if ((from - s.x) * (to - s.x) >= 0) continue;
        s.v += clamp((to - from) * 40, -most * 16, most * 16);
        s.at = clamp(across, 0.15, 0.85);
      }
    },
    draw() {
      if (gl.isContextLost()) return;
      gl.clear(gl.COLOR_BUFFER_BIT);
      bands.forEach((band, i) => {
        const a = strings[i], b = strings[i + 1];
        const l = a.x + gap / 2, r = b.x - gap / 2;
        if (r - l < 0.5 || band.alpha < 0.004) return;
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
        gl.uniform1f(u.uLit, band.lit);
        gl.uniform1f(u.uAlpha, band.alpha);
        gl.uniform1f(u.uRush, band.rush);
        const gone = Math.sin((Math.PI / 2) * ring.t);
        gl.uniform4f(u.uRing, ring.x, ring.y, gone * (ring.far + RING.band), i === ring.i ? 1 - 0.55 * gone : 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
    },
  };
}
export type Bands = NonNullable<ReturnType<typeof makeBands>>;
