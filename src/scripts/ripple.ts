// The hover of the pictures (any frame with `data-ripple` and an img in it): where the pointer comes
// onto one, a ring runs out through it, as on the water at the top of the page. Along it the picture is
// engraved for a moment, in lines that part into the three colours they are printed in, and behind it
// the lines close again. Mouse only, not with effects off.
//
// One small WebGL canvas, which lies over the picture in whichever frame it is on (a picture that
// stretches takes it along: stretch.ts) and only draws what differs from it.
import { gsap, lenis, reduced, finePointer } from './motion';
import { onceOpen } from './opening';

/** how long it takes to get through (seconds) */
const TIME = 1.4;
/** how broad it is, and from one line to the next (px) */
const BAND = 210, GAP = 5.6;

/** the canvas, and the picture it lies over at the moment */
export const wave = { canvas: document.createElement('canvas'), img: null as HTMLElement | null };
/** Sends a ring through the picture in a frame, from a spot on the screen. */
export let ripple = (_frame: HTMLElement, _x: number, _y: number) => {};

const VERT = `attribute vec2 aQ;
void main() { gl_Position = vec4(aQ * 2. - 1., 0., 1.); }`;

const FRAG = `precision highp float;
uniform sampler2D uPic;
uniform vec2 uView, uFrom;   // the frame, and where the ring starts (CSS px)
uniform vec4 uFit;           // where the picture lies in it
uniform float uDpr, uFront, uStrong;
const vec3 C = vec3(.098, .827, .878), Y = vec3(1., .8, .302), P = vec3(1., .478, .761);

float line(float at, float thick) {
  float off = abs(fract(at) - .5) * ${GAP.toFixed(1)};
  return clamp((thick * ${(GAP / 2).toFixed(2)} - off) * uDpr + .5, 0., 1.);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uView.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 d = p - uFrom;
  float from = max(length(d), 1.);
  float x = (uFront - from) / ${BAND.toFixed(1)};  // 0 at the ring's front, 1 at its tail
  if (x < 0. || x > 1.) { gl_FragColor = vec4(0.); return; }
  float deep = smoothstep(0., .2, x) * (1. - smoothstep(.28, 1., x)) * uStrong;
  // it pushes the picture aside a little
  vec2 s = p - d / from * deep * 9.;
  vec3 pic = texture2D(uPic, (s - uFit.xy) / uFit.zw).rgb;
  float v = smoothstep(.02, .85, dot(pic, vec3(.3, .59, .11)));
  // the lines close up where it is shallow; the plates part where it is deep
  float thick = mix(1.15, .14 + .48 * v, deep);
  float at = from / ${GAP.toFixed(1)}, part = deep * .13;
  vec3 c = vec3(line(at - part, thick), line(at, thick), line(at + part, thick));
  float all = min(c.r, min(c.g, c.b)), any = max(c.r, max(c.g, c.b));
  float top = max(pic.r, max(pic.g, pic.b));
  vec3 plates = (1. - (1. - c.r * C) * (1. - c.g * Y) * (1. - c.b * P)) * max(top, .35);
  gl_FragColor = vec4(mix(plates, pic, all / max(any, .001)) * any, 1.);
}`;

export function initRipple() {
  if (reduced || !finePointer) return;
  const frames = document.querySelectorAll<HTMLElement>('[data-ripple]');
  if (!frames.length) return;

  const { canvas } = wave;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', zIndex: '1', pointerEvents: 'none' });
  let gl: WebGLRenderingContext | null = null;
  let u: Record<string, WebGLUniformLocation | null> = {};
  let going: gsap.core.Tween | null = null;
  let on: HTMLElement | null = null; // the frame that is to have one
  const held = new WeakMap<HTMLImageElement, string>(); // which file of it is in the texture
  let last: HTMLImageElement | null = null;

  /** Set up while there is nothing else to do: compiling a shader takes a moment. */
  const setUp = () => {
    const c = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    if (!c) return;
    const prog = c.createProgram()!;
    for (const [type, src] of [[c.VERTEX_SHADER, VERT], [c.FRAGMENT_SHADER, FRAG]] as const) {
      const s = c.createShader(type)!;
      c.shaderSource(s, src);
      c.compileShader(s);
      c.attachShader(prog, s);
    }
    c.linkProgram(prog);
    if (!c.getProgramParameter(prog, c.LINK_STATUS)) return;
    c.useProgram(prog);
    u = Object.fromEntries(['uView', 'uFrom', 'uFit', 'uDpr', 'uFront', 'uStrong'].map((n) => [n, c.getUniformLocation(prog, n)]));
    c.bindBuffer(c.ARRAY_BUFFER, c.createBuffer());
    c.bufferData(c.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), c.STATIC_DRAW);
    c.enableVertexAttribArray(0);
    c.bindAttribLocation(prog, 0, 'aQ');
    c.vertexAttribPointer(c.getAttribLocation(prog, 'aQ'), 2, c.FLOAT, false, 0, 0);
    c.bindTexture(c.TEXTURE_2D, c.createTexture());
    c.texParameteri(c.TEXTURE_2D, c.TEXTURE_MIN_FILTER, c.LINEAR);
    c.texParameteri(c.TEXTURE_2D, c.TEXTURE_MAG_FILTER, c.LINEAR);
    c.texParameteri(c.TEXTURE_2D, c.TEXTURE_WRAP_S, c.CLAMP_TO_EDGE);
    c.texParameteri(c.TEXTURE_2D, c.TEXTURE_WRAP_T, c.CLAMP_TO_EDGE);
    gl = c;
  };
  canvas.addEventListener('webglcontextlost', () => ((gl = null), stop()));
  const stop = () => {
    going?.kill();
    going = null;
    wave.img = null;
    canvas.remove();
  };

  ripple = async (frame, clientX, clientY) => {
    on = frame;
    const img = frame.querySelector('img');
    if (!gl || !img || !img.complete || !img.naturalWidth) return;
    stop();
    // (the place it has in the page, without what it is moved by)
    const w = img.offsetWidth, h = img.offsetHeight;
    if (!w || !h) return;
    const file = img.currentSrc || img.src;
    if (last !== img || held.get(img) !== file) {
      // (decoded and made smaller off the main thread)
      const scale = Math.min(1, (Math.max(w, h) * 1.6) / Math.max(img.naturalWidth, img.naturalHeight));
      const bitmap = await createImageBitmap(img, { resizeWidth: Math.max(1, Math.round(img.naturalWidth * scale)), resizeHeight: Math.max(1, Math.round(img.naturalHeight * scale)), resizeQuality: 'medium' }).catch(() => null);
      if (!bitmap || on !== frame || !gl) return;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bitmap);
      bitmap.close();
      held.set(img, file);
      last = img;
    }
    const r = img.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * w, y = ((clientY - r.top) / r.height) * h;
    // (a picture that stretches is larger than that)
    const dpr = Math.min((devicePixelRatio || 1) * gsap.utils.clamp(1, 1.4, r.width / w), 1.75);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const fit = Math.max(w / img.naturalWidth, h / img.naturalHeight); // object-fit: cover
    const [px, py] = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const pw = img.naturalWidth * fit, ph = img.naturalHeight * fit;
    gl.uniform2f(u.uView, w, h);
    gl.uniform2f(u.uFrom, x, y);
    gl.uniform4f(u.uFit, (w - pw) * px, (h - ph) * py, pw, ph);
    gl.uniform1f(u.uDpr, dpr);
    const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    const state = { t: 0 };
    const draw = () => {
      if (!gl) return;
      gl.uniform1f(u.uFront, state.t * (far + BAND));
      gl.uniform1f(u.uStrong, 1 - 0.55 * state.t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    draw();
    Object.assign(canvas.style, { left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${w}px`, height: `${h}px`, transform: img.style.transform });
    wave.img = img;
    frame.append(canvas);
    going = gsap.to(state, { t: 1, duration: TIME * gsap.utils.clamp(0.85, 1.35, far / 520), ease: 'sine.out', onUpdate: draw, onComplete: stop });
  };

  // the pointer has to have been on a frame for a moment: not while it only crosses it, or while the
  // page is scrolled under it (a wave per picture that goes by would hold the scrolling up)
  let waiting = 0;
  const scrolling = () => Math.abs(lenis?.velocity ?? 0) > 2;
  frames.forEach((frame) => {
    frame.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType !== 'mouse') return;
      on = frame;
      let { clientX: x, clientY: y } = ev;
      const move = (m: PointerEvent) => ((x = m.clientX), (y = m.clientY));
      frame.addEventListener('pointermove', move);
      clearTimeout(waiting);
      const soon = () => {
        if (on === frame && scrolling()) return void (waiting = window.setTimeout(soon, 90));
        frame.removeEventListener('pointermove', move);
        if (on !== frame) return;
        ripple(frame, x, y);
      };
      waiting = window.setTimeout(soon, 60);
      frame.addEventListener('pointerleave', () => frame.removeEventListener('pointermove', move), { once: true });
    });
    frame.addEventListener('pointerleave', () => {
      if (on === frame) on = null;
    });
  });
  // (not while the swell a page opens with runs over it, which it would hold up)
  onceOpen(() => setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(setUp, { timeout: 4000 }) : setUp()), 2000));
}
