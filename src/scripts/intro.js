// The intro, drawn: on a dark sheet the logo's three colours slide together, and where they have become
// one it is white and lights up, softly. Once the page is ready a swell runs out from it, the one every
// page opens with (sea.ts): the logo swims in it, and on its back the sheet goes, logo and all, and the
// page lies there instead. The swell is plain white: the owner did not want colours in it.
//
// This runs in a worker, on a canvas of its own (Intro.astro puts it there as text): the page is
// loading and starting meanwhile, and on the page's own thread it would run in jerks.
// It is sent { canvas, w, h, dpr, logo }, on a resize { w, h, dpr }, and { go: true } once the wave may
// come. It answers 'began', 'opens' (from here on the page is to be seen), 'gone', or 'failed' without
// WebGL.
//
// Intro.astro puts what this takes from sea.ts in front of it: SEA, STILL, PICKUP, ARRIVAL, swell, beyond.
/* global SEA, PICKUP, ARRIVAL, swell, beyond */

/** the three colours are together after this long, and the wave comes no sooner than this (seconds) */
const JOIN = 1.05, SEEN = 1.6;
/** how far apart the three colours start (against the logo's width: across, down) */
const APART = [[-0.2, -0.05], [0.02, 0.13], [0.2, -0.04]];
/** the logo's own size, and how much room there is around it in its textures (that of its shape, that
    of its glow) */
const LOGO = { w: 1756, h: 1232 }, ROOM = 70, WIDE = 1100;
/** how many pixels wide the texture of its shape is */
const SHARP = 1024;
/** how far its glow reaches: it is the logo blurred three times over, each time further (in pixels of
    its texture, which is this wide) */
const BLUR = [3, 9, 24], SOFT = 384;

const VERT = `#version 300 es
in vec2 aQ;
void main() {
  gl_Position = vec4(aQ * 2. - 1., 0., 1.);
}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uView;     // the screen (CSS px)
uniform vec2 uMid;      // the middle of the logo, where the wave starts
uniform vec4 uBox;      // where the logo's texture lies
uniform vec4 uGlowBox;  // and that of its glow
uniform float uDpr, uTime, uGap;
uniform vec2 uOff[3];   // how far each of its three colours still is from its place (px)
uniform float uIn;      // how far they have faded in (0 to 1)
uniform float uLit;     // how bright they glow
uniform float uFront;   // how far out the swell is (below 0: it has not started)
uniform float uLong;    // how long it is
uniform sampler2D uLogo, uGlow;

const vec3 BLACK = vec3(.0353, .0353, .0392), WHITE = vec3(.929, .918, .894);
const vec3 C = vec3(.098, .827, .878), Y = vec3(1., .8, .302), P = vec3(1., .478, .761);
${SEA}

float logo(vec2 p) {
  return textureLod(uLogo, (p - uBox.xy) / uBox.zw, log2(${SHARP}. / (uBox.z * uDpr))).r;
}
// the light it gives off: the weights say how much of it is near, further and far off
float glow(vec2 p, vec3 weights) {
  return dot(textureLod(uGlow, (p - uGlowBox.xy) / uGlowBox.zw, 0.).rgb, weights);
}
// the three plates on top of each other; where all of them lie, white
vec4 print(vec3 c) {
  float all = min(c.r, min(c.g, c.b)), any = max(c.r, max(c.g, c.b));
  vec3 rgb = 1. - (1. - c.r * C) * (1. - c.g * Y) * (1. - c.b * P);
  return vec4(mix(rgb, WHITE * any, all / max(any, .001)), any);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 d = p - uMid;
  // (behind its first crest there is only the page's own water, below this)
  if ((uFront - length(d)) / uLong > 1.9) { o = vec4(0.); return; }
  Water sea = Water(-1., vec2(0.), 0., 0.);
  if (uFront >= 0.) sea = sea_(d, uFront, uLong, uTime);
  vec2 s = p + sea.g * uLong * .105; // what lies in the water swims

  // on the back of the swell the sheet goes, logo and all
  float sheet = 1. - smoothstep(.1, 1.3, sea.k);
  vec3 rgb = BLACK;
  if (sheet > 0. && all(lessThan(abs(s - uMid), uGlowBox.zw * .5))) {
    // the logo's three colours, each with the light it gives off (which reaches a little further the
    // redder it is, so that it fades out warm on one side of white and cool on the other)
    vec2 a = s - uOff[0], b = s - uOff[1], e = s - uOff[2];
    vec3 mark = vec3(logo(a), logo(b), logo(e));
    vec3 light = vec3(glow(a, vec3(.28, .44, .68)), glow(b, vec3(.28, .44, .72)), glow(e, vec3(.28, .44, .78))) * uLit;
    vec4 ink = print((mark + (1. - mark) * light) * uIn);
    rgb = ink.rgb + BLACK * (1. - ink.a);
  }
  rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 160.; // (in steps otherwise)
  o = vec4(rgb, 1.) * sheet;
  if (sea.k < -.3) return;

  // and the lines that lie on the water (rings around the logo) swell where it catches the light, as at
  // the top of every page (engrave.ts)
  float r = length(s - uMid), px = length(vec2(dFdx(r), dFdy(r)));
  float thick = sea.lit * .3;
  float wide = uGap * .5 * mix(.055, 1., thick);
  float line = clamp((wide - abs(fract(r / uGap) - .5) * uGap) / px + .5, 0., min(1., 2. * wide / px)) * mix(sea.wet, 1., smoothstep(0., .08, thick));
  line *= smoothstep(20., 90., length(d)) * (1. - smoothstep(.9, 1.5, sea.k));
  o += (vec4(WHITE, 1.) - o) * max(line, sea.lit * .07);
}`;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const out = (v) => 1 - (1 - clamp(v, 0, 1)) ** 4; // quick, then slow
const inOut = (v) => ((v = clamp(v, 0, 1)), v < 0.5 ? 8 * v ** 4 : 1 - (-2 * v + 2) ** 4 / 2);

let gl, canvas, u;
let w = 1, h = 1, dpr = 1;
let go = false; // the wave may come

onmessage = ({ data }) => {
  if (data.go) go = true;
  if (data.w) ({ w, h, dpr } = data);
  try {
    if (data.canvas) begin(data);
    else if (data.w && gl) size();
  } catch {
    postMessage('failed');
  }
};

function begin(data) {
  canvas = data.canvas;
  gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return postMessage('failed');
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  gl.bindAttribLocation(prog, 0, 'aQ');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return postMessage('failed');
  gl.useProgram(prog);
  u = Object.fromEntries(
    ['uView', 'uMid', 'uBox', 'uGlowBox', 'uDpr', 'uTime', 'uGap', 'uOff', 'uIn', 'uLit', 'uFront', 'uLong', 'uLogo', 'uGlow'].map((name) => [name, gl.getUniformLocation(prog, name)]),
  );
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW); // one triangle over everything
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const path = new Path2D(data.logo);
  texture(0, gl.LINEAR_MIPMAP_LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paint(path, SHARP, ROOM).canvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  const ctx = paint(path, SOFT, WIDE);
  const { width, height } = ctx.canvas;
  const px = ctx.getImageData(0, 0, width, height).data;
  let soft = Float32Array.from({ length: width * height }, (_, i) => px[i * 4] / 255);
  const glow = new Float32Array(width * height * 4);
  BLUR.forEach((r, k) => {
    soft = blur(soft, width, height, r);
    soft.forEach((v, i) => (glow[i * 4 + k] = v));
  });
  texture(1, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, glow);
  gl.uniform1i(u.uLogo, 0);
  gl.uniform1i(u.uGlow, 1);

  size();
  requestAnimationFrame(frame);
}
function texture(unit, filter) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
/** The logo in white on black, with room around it. */
function paint(path, width, room) {
  const k = width / (LOGO.w + room * 2);
  const ctx = new OffscreenCanvas(width, Math.round(k * (LOGO.h + room * 2))).getContext('2d', { willReadFrequently: room === WIDE });
  ctx.fillRect(0, 0, width, ctx.canvas.height);
  ctx.setTransform(k, 0, 0, k, room * k, room * k);
  ctx.fillStyle = '#fff';
  ctx.fill(path, 'evenodd');
  return ctx;
}
/** A blurred copy: three box blurs in a row, which come close to a bell curve. */
function blur(from, width, height, r) {
  const to = Float32Array.from(from), line = new Float32Array(Math.max(width, height) + r + 1);
  const along = (start, step, count) => {
    for (let i = 0; i < count; i++) line[i] = to[start + i * step];
    line.fill(0, count);
    let sum = 0;
    for (let i = 0; i < r; i++) sum += line[i];
    for (let i = 0; i < count; i++) {
      sum += line[i + r] - (i > r ? line[i - r - 1] : 0);
      to[start + i * step] = sum / (r * 2 + 1);
    }
  };
  for (let n = 0; n < 3; n++) {
    for (let x = 0; x < width; x++) along(x, width, height);
    for (let y = 0; y < height; y++) along(y * width, 1, width);
  }
  return to;
}

let far = 1, wide = 1;
function size() {
  dpr = Math.min(dpr || 1, 2, Math.sqrt(4.6e6 / (w * h)));
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform1f(u.uDpr, dpr);
  far = beyond(w, h);
  wide = Math.min(w * (w < h ? 0.5 : 0.26), (h * 0.38 * LOGO.w) / LOGO.h);
  const k = wide / LOGO.w;
  const around = (room) => [w / 2 - (LOGO.w / 2 + room) * k, h / 2 - (LOGO.h / 2 + room) * k, (LOGO.w + room * 2) * k, (LOGO.h + room * 2) * k];
  gl.uniform2f(u.uView, w, h);
  gl.uniform2f(u.uMid, w / 2, h / 2);
  gl.uniform4f(u.uBox, ...around(ROOM));
  gl.uniform4f(u.uGlowBox, ...around(WIDE));
  gl.uniform1f(u.uLong, swell(w, h));
  gl.uniform1f(u.uGap, clamp(Math.sqrt(w * h) * 0.0049, 4.6, 8));
}

let began = 0; // when it began
let opened = 0; // when the wave was let go
const told = {};
const tell = (what) => {
  if (!told[what]) postMessage(what);
  told[what] = true;
};

function frame(now) {
  if (!began) began = now;
  tell('began');
  const t = (now - began) / 1000;
  if (go && !opened) opened = Math.max(t, SEEN);
  const since = opened ? t - opened - 0.03 : -1; // (the page hears of it a moment before)
  if (since > -0.03) tell('opens');
  if (since > ARRIVAL) {
    gl.clear(gl.COLOR_BUFFER_BIT);
    return tell('gone');
  }
  // the three colours slide together, a little one after the other; as they meet, the logo lights up
  const off = APART.flatMap(([x, y], i) => {
    const left = 1 - inOut((t - 0.1 - i * 0.04) / (JOIN - 0.18));
    return [x * left * wide, y * left * wide];
  });
  const lit = out((t - JOIN + 0.12) / 0.8);
  gl.uniform1f(u.uTime, t);
  gl.uniform2fv(u.uOff, off);
  gl.uniform1f(u.uIn, out(t / 0.5));
  gl.uniform1f(u.uLit, 0.35 * out(t / 0.6) + 0.65 * lit * (1 + 0.14 * Math.sin((t - JOIN) * 2.6)));
  gl.uniform1f(u.uFront, since > 0 ? far * (since / ARRIVAL) ** PICKUP : -1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  requestAnimationFrame(frame);
}
