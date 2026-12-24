// The engraving the site is drawn with: rings run out from a point (the logo, say), and how thick they
// get on their way draws what there is to see: a picture, a name, a whole paragraph. They are the
// surface of water. The pointer stirs it, drops fall on it here and there, and where that moves them,
// each line parts into the three colours it is printed in (the plates of the intro). And there is the
// swell (sea.ts), plain white: whatever opens, closes or changes does so on its back. A picture can
// also be there itself, in place of its lines; where the water moves, it turns back into them.
//
// How it works: one WebGL2 shader over a whole section (its stage).
// - The shader asks the stage's own `tone` (a few lines of GLSL) which colour the lines have at a spot
//   and how thick they are there, and works out whether the spot lies on one.
// - The pointer's water is a small wave simulation (water.ts). Nothing of it runs while it is still.
// - Nothing is drawn while the stage is off screen, or while the menu covers it. With effects off (`reduced`)
//   there is no stage: every section has a version in plain type.
// - A page, and the menu, open with a swell that runs out over the water (`open`): what is drawn comes to
//   light on its back. The top of the page can be spread out over the whole screen for it (`spread`): it
//   runs on over the rest of the page, which is black until it has got there. Where the page is scrolled
//   meanwhile the canvas goes along, and the swell is as much further out. A smaller one brings in another
//   picture or another title (`run`), and the menu goes on the back of one (`leave`).
//   (There was another wave for all of that, a round bundle of rings in the three colours. Beside the
//   swell the pages open with it looked like another site's, and the owner asked for one everywhere.)
// lines.ts (the top of every page, and the next project), lines-about.ts (whose water lies still),
// lines-contact.ts, sweep.ts and menu.ts use it.
import { gsap, reduced, lenis, finePointer } from './motion';
import { setsOut } from './opening';
import { PICKUP, reaches, SEA, STILL, swell } from './sea';
import { pool, WATER } from './water';

/** how far the pointer's water pushes the lines aside (px), and how far it can at most */
const STIR = 22, MOST = 30;
/** how many rings run out a second */
const PACE = 0.35;
/** no drops fall until the pointer has left the water alone for this long (seconds) */
const CALM = 2.5;
/** how long the swell a page opens with takes to run over the screen (seconds), and one that brings
 * something in */
const OPENING = 2, BRINGING = 1.9;

export type Box = [x: number, y: number, w: number, h: number];
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ---------- the shader ---------- */
const VERT = `#version 300 es
in vec2 aQ;
void main() {
  gl_Position = vec4(aQ * 2. - 1., 0., 1.);
}`;

const FRAG = ({ tone, sheet }: Spec) => `#version 300 es
${sheet ? '#define SHEET' : ''}
precision highp float;
out vec4 o;
uniform vec2 uView;        // the stage, in CSS px
uniform float uHigh;       // how far down it is drawn (its height; spread out, the screen's)
uniform float uPage;       // spread out: from here on down it hides the page, until the swell gets there
uniform vec2 uMid;         // the middle of the rings
uniform vec2 uClear;       // around it: up to here no faint lines, from there on all of them
uniform vec2 uFade;        // how far from the top and the bottom edge the faint lines fade
uniform vec4 uGrow;        // down the stage: hairlines from x on, full from y up to z, hairlines before w
uniform float uDpr, uTime, uLight;
uniform float uGap;        // from one ring to the next
uniform float uTurn;       // how many rings have run out so far
uniform vec2 uStir;        // how far the pointer's water pushes (0: it is still), and how far it can at most
uniform float uDrawn;      // how far out things have been drawn (1e6: everything is there)
uniform vec4 uSea;         // the swell it opens with: where that started, how far out it is (1e6: there is
                           // none), and whether everything is plain white because of it (0 to 1)
uniform float uLong;       // how long it is
uniform vec4 uWave;        // one that brings something in: where it started, how far out it is, how long it
                           // is (0: there is none)
uniform float uGone;       // how far out the one is that takes a sheet along (below 0: it stays)

const vec3 WHITE = vec3(.929, .918, .894), BLACK = vec3(.047, .047, .051);
// the three plates: in light, on black; in ink, on paper
const vec3 C0 = vec3(.098, .827, .878), Y0 = vec3(1., .8, .302), P0 = vec3(1., .478, .761);
const vec3 C1 = vec3(0., .6, .74), Y1 = vec3(.98, .74, .0), P1 = vec3(.9, .1, .5);

float grow = 1.;              // how far the lines have grown here (0: hairlines)
float ends = 1.;              // how near the stage's top or bottom edge this is (0: at it)
float apart = 0.;             // how far the plates have parted: 1 is a third of the way to the next ring
float whole = 0., cover = 0.; // how far the lines have run together here, and what they cover then
vec4 shown = vec4(0.);        // a picture itself, where it is to be seen instead of its lines (premultiplied)
float firm = 0.;              // plain type, whatever moves

vec3 plain() { return mix(WHITE, BLACK, uLight); }

${WATER}
${SEA}

vec2 push = vec2(0.);         // how far what lies in the water is moved here
float lit = 0., wet = 0.;     // how much of the light a swell catches here, and how much of its lines shows

// a swell on its way: d is where this spot is, seen from where it started, much: how much of its light is to
// be seen. Says how far it has gone past (in its lengths; below 0: it has not got here)
float swells(vec2 d, float front, float len, float much) {
  Water w = sea_(d, front, len, uTime);
  push += w.g * len * .105;
  lit = max(lit, w.lit * much);
  wet = max(wet, w.wet * much);
  return w.k;
}

// vec4 tone(vec2 s, vec2 p, float seen): the colour of the lines at a spot, and how thick they are
// there (1: they touch). s: the spot as the water shows it, p: the spot itself, seen: how far a wave
// has gone past it
${tone}

// how much of this pixel a ring covers
float ring(float at, float px, float thick, float faint) {
  float f = abs(fract(at) - .5) * uGap;
  float h = uGap * .5 * mix(.055, 1., thick);
  return clamp((h - f) / px + .5, 0., min(1., 2. * h / px)) * mix(faint, 1., smoothstep(0., .08, thick));
}

// the three plates on top of each other, in a shade of the picture's own colour; where all three lie,
// that colour itself
vec4 print(vec3 c, vec3 ink) {
  float all = min(c.r, min(c.g, c.b)), any = max(c.r, max(c.g, c.b));
  float top = max(ink.r, max(ink.g, ink.b)), hue = (top - min(ink.r, min(ink.g, ink.b))) / max(top, .001);
  vec3 rgb;
  if (uLight < .5) {
    vec3 k = mix(vec3(1.), ink / max(top, .4) * 1.15, smoothstep(.1, .5, hue));
    rgb = 1. - (1. - c.r * min(vec3(1.), C0 * k)) * (1. - c.g * min(vec3(1.), Y0 * k)) * (1. - c.b * min(vec3(1.), P0 * k));
  } else {
    float k = smoothstep(.1, .5, hue) * .6;
    rgb = max(vec3(0.), mix(vec3(1.), mix(C1, ink, k), c.r) * mix(vec3(1.), mix(Y1, ink, k), c.g) * mix(vec3(1.), mix(P1, ink, k), c.b) - (1. - any));
  }
  return vec4(mix(rgb, ink * any, all / max(any, .001)), any);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uHigh * uDpr - gl_FragCoord.y) / uDpr;
  float from = length(p - uMid);

  // it comes to light on the back of a swell (before that sets out there is nothing to see). Under the
  // intro it is there already, and only swims in one: the light on that is the intro's
  bool opening = uDrawn < 1e5;
  float k = opening ? -9. : 9.;
  if (uSea.z < 1e5) k = swells(p - uSea.xy, uSea.z, uLong, 1.);
  if (!opening) lit = wet = 0.;
  float veil = p.y > uPage ? 1. - smoothstep(.1, 1.3, k) : 0.;
  if (opening && (k < -.3 || (k > STILL && p.y > uView.y))) { o = vec4(vec3(.0353, .0353, .0392) * veil, veil); return; }
  if (k < -1.2) { o = vec4(0.); return; } // (the intro still covers it)
  float come = opening ? smoothstep(.2, 2., k) : 1.;
#ifdef SHEET
  // the sheet comes on the back of a swell, and goes on that of another
  float sheet = opening ? smoothstep(.1, 1.3, k) : 1., near_ = 1.;
  if (uGone >= 0.) {
    float past = swells(p - uSea.xy, uGone, uLong, 1.);
    if (past > 1.9) { o = vec4(0.); return; } // (behind its first crest the page is there again)
    sheet *= 1. - smoothstep(.1, 1.3, past);
    come *= 1. - smoothstep(-.1, 1., past);
    near_ = 1. - smoothstep(.9, 1.5, past);
  }
#endif

  // the pointer's water
  if (uStir.x > 0. && p.y < uView.y) {
    vec2 w = slope(p / uView) * uStir.x;
    w /= 1. + length(w) / uStir.y; // never so far that a face is no longer one
    push += w;
    apart = min(.9, length(w) * .13) * (1. - uSea.w);
  }
  // what a swell brings in is there behind it (it runs over the stage alone: its light goes out towards the
  // top and the bottom of that, where it was cut off in a straight line)
  float seen = 1.;
  if (uWave.w > 0.) {
    float much = smoothstep(0., uFade.x * .5, p.y) * smoothstep(0., uFade.y * .5, uView.y - p.y);
    seen = smoothstep(.1, 1.1, swells(p - uWave.xy, uWave.z, uWave.w, much));
  }

  grow = (1. - smoothstep(uGrow.y, uGrow.x, p.y)) * smoothstep(uGrow.w, uGrow.z, p.y);
  ends = smoothstep(0., uFade.x, p.y) * smoothstep(0., uFade.y, uView.y - p.y);
  vec2 s = p + push;
  vec4 t = p.y < uView.y ? tone(s, p, seen) : vec4(plain(), 0.);
  vec3 ink = opening ? mix(plain(), t.rgb, smoothstep(.7, 1.8, k)) : t.rgb; // (the crest is white, whatever comes behind it)
  float thick = t.a * come;

  // where on the rings this is; they sway a little, always
  vec2 d = p - uMid;
  float sway = sin(d.x * .0047 + uTime * .5) * 1.6 + sin(d.y * .0061 - uTime * .37) * 1.6;
  float r = length(s - uMid) + sway;
  float at = r / uGap - uTurn;
  float px = length(vec2(dFdx(r), dFdy(r)));

  // an empty spot only shows a line where something moves; none right around the middle
  float clear = smoothstep(uClear.x, uClear.y, from);
  float faint = (.13 + min(.4, apart * .3)) * ends * min(1., come * 4.) * clear;
  thick = min(thick * (1. - .25 * apart), mix(1.3, .34, apart));
  vec3 c = vec3(ring(at, px, thick, faint));
  if (apart > .012) {
    c.r = ring(at - apart * .333, px, thick, faint);
    c.b = ring(at + apart * .333, px, thick, faint);
  }
  c *= mix(clear, 1., step(.02, thick));
  c = mix(c, max(vec3(cover), ring(at, px, 0., faint)), whole * come * (1. - smoothstep(.12, .45, apart)));
  o = print(c, ink);

  // the picture itself, wherever nothing moves
  shown *= (1. - smoothstep(.08, .5, apart)) * smoothstep(.7, 2.7, k);
  o = o * (1. - shown.a) + shown;
  o = mix(o, vec4(plain(), 1.), firm * smoothstep(.2, 1.4, k));
  o += vec4(vec3(.0353, .0353, .0392), 1.) * veil * (1. - o.a);
#ifdef SHEET
  o = vec4(o.rgb + vec3(.0353, .0353, .0392) * (1. - o.a), 1.) * sheet;
  lit *= near_;
  wet *= near_;
#endif
  // the swell itself, over it all: the lines show where it moves them, and swell to strokes where it
  // catches the light, with a sheen on the water between them
  if (wet > 0.) o += (vec4(plain(), 1.) - o) * max(ring(at, px, lit * .3, wet) * clear, lit * .07);
}`;

const UNIFORMS = ['uView', 'uHigh', 'uPage', 'uMid', 'uClear', 'uFade', 'uGrow', 'uDpr', 'uTime', 'uLight', 'uGap', 'uTurn', 'uStir', 'uDrawn', 'uSea', 'uLong', 'uWave', 'uGone', 'uGrid', 'uWater'];

/* ---------- pictures: one on show, and one a swell is bringing in ---------- */
/** Their GLSL, for a stage's `tone`: `pictures(s, seen)` is the colour of their lines, and how thick
    they are; it also sets `shown`, for those that are there themselves. */
export const PICTURES = `
uniform sampler2D uA, uB;
uniform vec4 uBoxA, uBoxB; // where they lie
uniform vec2 uHas;         // whether they are there
uniform float uFrame;      // how far in from its edges a picture fades (0 to 1; 0: it has edges)
uniform float uRound;      // the corners of one that has edges (px)
uniform vec2 uReal;        // whether they are there themselves, not their lines (0 or 1)

// how much there is of a picture at a spot: none past its edges
float cut(vec4 box, vec2 p) {
  if (uFrame > 0.) {
    // it fades out towards them, so it has none (on paper, where its dark parts are ink, as an oval)
    vec2 q = (p - box.xy) / box.zw;
    vec2 e = smoothstep(vec2(0.), vec2(uFrame), q) * (1. - smoothstep(vec2(1. - uFrame), vec2(1.), q));
    return mix(e.x * e.y, 1. - smoothstep(.45, 1., length(q * 2. - 1.)), uLight);
  }
  vec2 h = box.zw * .5, d = abs(p - box.xy - h) - h + uRound;
  return clamp(.5 - (length(max(d, 0.)) + min(max(d.x, d.y), 0.) - uRound) * uDpr, 0., 1.);
}
vec4 look(sampler2D s, vec4 box, vec2 p) {
  vec3 t = textureLod(s, (p - box.xy) / box.zw, 0.).rgb;
  float v = smoothstep(.05, .8, dot(t, vec3(.3, .59, .11)));
  vec3 c = t / max(.25, max(t.r, max(t.g, t.b)));
  return vec4(mix(mix(WHITE, c, .88), c * .5, uLight), mix(v, 1. - v, uLight) * .86 * cut(box, p));
}
vec4 self(sampler2D s, vec4 box, vec2 p) {
  return vec4(texture(s, (p - box.xy) / box.zw).rgb, 1.) * cut(box, p);
}
vec4 pictures(vec2 s, float seen) {
  vec4 a = uHas.x > .5 ? look(uA, uBoxA, s) : vec4(plain(), 0.);
  if (uHas.y > .5) a = mix(a, look(uB, uBoxB, s), seen);
  if (uReal.x > 0.) shown = self(uA, uBoxA, s) * uHas.x;
  if (uHas.y > .5) shown = mix(shown, uReal.y > 0. ? self(uB, uBoxB, s) : vec4(0.), seen);
  return a;
}`;
export const PICTURE_UNIFORMS = ['uA', 'uB', 'uBoxA', 'uBoxB', 'uHas', 'uFrame', 'uRound', 'uReal'];

type File = { src: string; img?: ImageBitmap | HTMLCanvasElement; tex?: WebGLTexture; coming?: Promise<void> };
/** `src`: its address, or a drawing (an svg, or the selector of one on the page: "#..."); `img`: it is
    here already; `real`: it is there itself, not its lines */
export type Hung = { src: string; img?: HTMLCanvasElement; real?: boolean };
/** `place` says where a picture goes, once it has been fetched (its number, its width and its height). */
export function hang(e: Engraving, pictures: Hung[], place: (i: number, w: number, h: number) => Box) {
  const draw = async (src: string) => {
    const svg = src[0] === '#' ? (document.querySelector(src)!.cloneNode(true) as Element) : new DOMParser().parseFromString(src, 'image/svg+xml').documentElement;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('style', 'color:#edeae4;--knock:#09090a');
    for (const side of ['width', 'height']) svg.setAttribute(side, '620');
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 1000;
    c.getContext('2d')!.drawImage(img, 190, 190, 620, 620); // (some room around it: pictures fade at their edges)
    return c;
  };
  // (one file may be there twice: its lines, and itself)
  const files = new Map<string, File>(pictures.map(({ src, img }) => [src, { src, img }]));
  const list = pictures.map(({ src, real }) => ({ file: files.get(src)!, real: real ? 1 : 0, box: [0, 0, 1, 1] as Box }));
  const put = (p: (typeof list)[number], i: number) => {
    if (p.file.img) p.box = place(i, p.file.img.width, p.file.img.height);
  };
  const upload = (f: File) => {
    if (!f.img) return;
    const { gl } = e;
    f.tex = e.texture(4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  };
  const self = {
    /** the one on show, and the one on its way (-1: none) */
    a: 0,
    b: -1,
    has: (i: number) => !!list[i]?.file.tex,
    /** where it lies */
    box: (i: number) => list[i].box,
    /** Fetches a picture and readies it for drawing (decoded off the main thread). */
    async load(i: number) {
      const { file } = list[i];
      await (file.coming ??= (async () => {
        file.img ??= '#<'.includes(file.src[0]) ? await draw(file.src) : await createImageBitmap(await (await fetch(file.src)).blob());
        upload(file);
      })());
      put(list[i], i);
    },
    /** the rest of them, one after the other */
    loadAll: () => list.reduce((before, _, i) => before.then(() => self.load(i)).catch(() => {}), Promise.resolve()),
    /** there is a new context */
    fresh() {
      e.gl.uniform1i(e.at('uA'), 0);
      e.gl.uniform1i(e.at('uB'), 3);
      files.forEach(upload);
    },
    size: () => list.forEach(put),
    /** A swell runs out from a spot and leaves picture `i` behind it. */
    bring(i: number, x: number, y: number, done?: () => void, how?: Swell) {
      const over = () => {
        [self.a, self.b] = [i, -1];
        done?.();
      };
      if (!e.run(x, y, over, how)) return false;
      self.b = i;
      return true;
    },
    draw() {
      const { gl } = e;
      const a = list[self.a], b = list[self.b];
      for (const [unit, p, box] of [[0, a, 'uBoxA'], [3, b, 'uBoxB']] as const) {
        if (!p?.file.tex) continue;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, p.file.tex);
        gl.uniform4f(e.at(box), ...p.box);
      }
      gl.uniform2f(e.at('uHas'), a?.file.tex ? 1 : 0, b?.file.tex ? 1 : 0);
      gl.uniform2f(e.at('uReal'), a?.real ?? 0, b?.real ?? 0);
    },
  };
  self.fresh();
  return self;
}

/* ---------- type ---------- */
/** The site's font in its five widths, as a canvas knows them. */
export const FONTS = ['condensed', 'semi-condensed', 'normal', 'semi-expanded', 'expanded'].map((width) => `900 ${width} 200px 'Mona Sans Variable', sans-serif`);
/** A line of type as it is drawn, at 200px: how wide and how high (its capitals), and what lies left of its start. */
export function gauge(ctx: CanvasRenderingContext2D, font: string, text: string) {
  ctx.font = font; // (not read back from ctx.font: that leaves the width out)
  const m = ctx.measureText(text);
  return { font, cap: ctx.measureText('H').actualBoundingBoxAscent || 140, left: m.actualBoundingBoxLeft, width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight || 1 };
}
/** The site's own width of the font that comes closest to a shape (width over height). */
export function fitting<T extends { width: number; cap: number }>(options: T[], shape: number) {
  const off = (o: T) => Math.abs(Math.log(o.width / o.cap / shape));
  return options.reduce((best, o) => (off(o) < off(best) ? o : best));
}
/** Sets a line of capitals to fill a box exactly: the font's own width that comes closest, stretched the rest of the way. */
export function setLine(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number) {
  const best = fitting(FONTS.map((font) => gauge(ctx, font, text)), w / h);
  ctx.save();
  ctx.font = best.font;
  ctx.translate(x, y + h);
  ctx.scale(w / best.width, h / best.cap);
  ctx.fillText(text, best.left, 0);
  ctx.restore();
}
/** Sets a title in capitals, as large as it gets in a box: on as many lines as that takes (`most` of them
    at the most), each as wide as the box if it can be, the last one at the box's bottom edge. Words may
    be broken at a | (only where a new line starts there). */
export function compose(ctx: CanvasRenderingContext2D, text: string, w: number, h: number, most = 2) {
  type Line = { text: string; x: number; y: number; w: number; h: number };
  const bits = text.split(/(?=[ |])/).map((b) => ({ text: b.replace(/^[ |]/, ''), space: b[0] === ' ' ? ' ' : '' }));
  let best: Line[] = [], score = 0;
  /** tries every way to break it into lines from bit `from` on */
  const share = (from: number, lines: string[]) => {
    if (from === bits.length) return measure(lines);
    if (lines.length === most) return;
    for (let to = from + 1; to <= bits.length; to++) {
      const line = bits.slice(from, to).map((b, i) => (i ? b.space : '') + b.text).join('');
      share(to, [...lines, line]);
    }
  };
  const shapes = new Map<string, { narrow: number; normal: number; wide: number; widest: number }>();
  const shape = (line: string) => {
    const known = shapes.get(line);
    if (known) return known;
    const [narrow, normal, wide, widest] = [FONTS[0], FONTS[2], FONTS[3], FONTS[4]].map((font) => gauge(ctx, font, line)).map((g) => g.width / g.cap);
    const all = { narrow, normal, wide, widest };
    shapes.set(line, all);
    return all;
  };
  const measure = (lines: string[]) => {
    const air = h * 0.07;
    const room = h - air * (lines.length - 1);
    // each as wide as the box, in the narrowest letters; if that is too high, in lower and wider ones
    const high = lines.map((l) => w / (shape(l).narrow * 0.96));
    const fit = Math.min(1, room / high.reduce((a, b) => a + b, 0));
    let set = lines.map((l, i) => ({ text: l, h: high[i] * fit, w }));
    if (set.some((l) => l.h * shape(l.text).wide * 1.06 < w)) {
      // those would have to be very wide: all of one height then, in letters of one width, the longest
      // line as wide as the box if it gets there, else in the font's normal width
      const each = Math.min(room / lines.length, ...high);
      const long = lines.map(shape).reduce((a, b) => (b.normal > a.normal ? b : a));
      const stretch = each * long.wide * 1.06 < w ? 1 : w / (each * long.normal);
      set = lines.map((l) => ({ text: l, h: each, w: each * shape(l).normal * stretch }));
    }
    // a short line and a long one ("All projects"): rather than one of them twice as high as the other, or
    // half as wide, both as wide as the box, in letters as wide as it takes, and as high as one another
    // as far as that goes
    const apart = (side: 'w' | 'h') => Math.max(...set.map((l) => l[side])) / Math.min(...set.map((l) => l[side]));
    if (lines.length > 1 && (apart('h') > 1.95 || apart('w') > 1.7)) {
      const least = lines.map((l) => w / (shape(l).widest * 1.2));
      const all = (of: number[]) => of.reduce((a, b) => a + b, 0);
      if (all(least) <= room) {
        const heights = (t: number) => lines.map((_, i) => Math.max(least[i], Math.min(high[i], t)));
        let low = 0, top = room;
        for (let n = 0; n < 24; n++) {
          const t = (low + top) / 2;
          if (all(heights(t)) > room) top = t;
          else low = t;
        }
        set = heights(low).map((v, i) => ({ text: lines[i], h: v, w }));
      }
    }
    const covers = set.reduce((sum, l) => sum + l.w * l.h, 0) * (1 - 0.05 * lines.length);
    if (covers <= score) return;
    score = covers;
    let y = h - set.reduce((sum, l) => sum + l.h, 0) - air * (lines.length - 1);
    best = set.map((l) => {
      const line = { ...l, x: 0, y };
      y += l.h + air;
      return line;
    });
  };
  share(0, []);
  return best;
}
/** once the font is there (or does not seem to come) */
export const fontsReady = () =>
  Promise.race([Promise.all(["900 condensed 100px 'Mona Sans Variable'", "700 100px 'Mona Sans Variable'"].map((f) => document.fonts.load(f))), new Promise((done) => setTimeout(done, 2500))]).catch(() => {});

/** The logo, which the rings run out from: where it is on the screen (and on the page, at its top). */
export function logoSpot() {
  const box = document.querySelector('.hdr__mark')?.getBoundingClientRect();
  return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: 60, y: 45 };
}

/** Does something the first time an element comes near. */
export function near(el: HTMLElement, then: () => void, rootMargin = '120% 0px') {
  const io = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      then();
    },
    { rootMargin },
  );
  io.observe(el);
}

/* ---------- a stage ---------- */
export interface Spec {
  /** its GLSL: its own uniforms, and `vec4 tone(vec2 s, vec2 p, float seen)` */
  tone: string;
  uniforms?: string[];
  /** around the middle of the rings: up to where there are no faint lines, and from where on there are */
  clear?: [number, number];
  /** how far from its top and its bottom edge the faint lines fade */
  fade?: [number, number];
  /** Where on the screen its lines grow (0: the top edge, 1: the bottom edge): hairlines from the first
      on, full from the second up to the third, hairlines before the fourth. */
  grow?: [number, number, number, number];
  /** left alone, drops fall on the water: this long apart (seconds, between these two) */
  rain?: [number, number];
  /** its water lies still: no drops, and the pointer leaves no trace */
  still?: boolean;
  /** it is drawn on a sheet of its own, black, over the page (the menu) */
  sheet?: boolean;
  /** a page opens with it: until it has, its canvas is a little coarser */
  opens?: boolean;
  /** there is a new context: make its textures */
  fresh?(e: Engraving): void;
  /** its size is known, or has changed: say where the middle of the rings is, measure, paint */
  size(e: Engraving): void;
  frame?(e: Engraving, dt: number): void;
  /** just before it is drawn */
  draw?(e: Engraving): void;
}

/** How a swell runs: how long it takes to go over everything (seconds), and how large it is (1: as the one a
    page opens with). */
export type Swell = { time?: number; size?: number };

export interface Engraving {
  gl: WebGL2RenderingContext;
  /** the stage's size, and how far down the page it is (CSS px) */
  vw: number;
  vh: number;
  top: number;
  /** how far down it is drawn: its height, or (spread out) the screen's */
  high: number;
  /** the screen's height, and how far the page is scrolled */
  screen: number;
  scroll: number;
  dpr: number;
  mid: { x: number; y: number };
  /** how far out things have been drawn (1e6: everything is there), how many more rings have run out than
      would have by themselves, and how far out the swell is that takes its sheet along (-1: it stays) */
  state: { drawn: number; turn: number; gone: number };
  /** the swell that brings something in: where it started, how far out it is, and how long it is (0: there
      is none) */
  wave: { x: number; y: number; front: number; len: number };
  /** the one it opens with: where it started, how far out it is (1e6: there is none), and whether
      everything is plain white because of it (1; 0: the water parts the plates again) */
  sea: { x: number; y: number; front: number; white: number };
  /** where the pointer is (-1: elsewhere) */
  pointer: { x: number; y: number };
  at(uniform: string): WebGLUniformLocation | null;
  texture(unit: number): WebGLTexture;
  /** A drop falls on the water. */
  drop(x: number, y: number, radius: number, depth: number): void;
  /** A swell runs out from a spot. Says whether it does: there is only ever one. */
  run(x: number, y: number, done?: () => void, how?: Swell): boolean;
  /** The page (or the menu) opens: a swell runs out from the middle of the rings, and what is drawn comes to
      light on its back. (`starts`: it sets out, so long after this; `time`: it takes so long.) */
  open(done: () => void, how?: { starts?: () => void; delay?: number; time?: number }): void;
  /** Its sheet goes on the back of a swell, from the middle of the rings. */
  leave(done: () => void, time?: number): void;
  /** The page is there already, under the intro, which goes on the back of a swell: this is the same one,
      and only makes what is drawn swim (from a spot on the stage, so far in so many seconds). */
  arrive(x: number, y: number, far: number, time: number, done: () => void): void;
  draw(): void;
  size(): void;
  /** For the opening it is spread out over the whole screen: the rings run on over the rest of the page,
      which is hidden until they get there (from so far down on). Or not any more. */
  spread(on: boolean, from?: number): void;
  /** From here on it is drawn whenever it is on screen. */
  start(): void;
}

/** Readies a stage. Nothing is drawn until `start`. Null without WebGL. */
export async function engrave(root: HTMLElement, canvas: HTMLCanvasElement, spec: Spec, broken: () => void = () => {}): Promise<Engraving | null> {
  if (reduced) return null;
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!context) return null;
  const gl = context;
  const html = document.documentElement;
  let u: Record<string, WebGLUniformLocation | null> = {};
  const water = pool(gl, 2);

  const e: Engraving = {
    gl,
    vw: 1,
    vh: 1,
    top: 0,
    high: 1,
    screen: 1,
    scroll: scrollY,
    dpr: 1,
    mid: { x: 0, y: 0 },
    state: { drawn: 0, turn: 0, gone: -1 },
    wave: { x: 0, y: 0, front: 0, len: 0 },
    sea: { x: 0, y: 0, front: 1e6, white: 0 },
    pointer: { x: -1, y: -1 },
    at: (name) => u[name],
    texture,
    drop,
    run,
    open,
    leave,
    arrive,
    draw,
    size,
    spread,
    start,
  };

  /* ---------- set-up ---------- */
  let able = false; // the context is there, and the shader in it
  function texture(unit: number) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  const setUp = async () => {
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG(spec)]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(prog, s);
    }
    gl.bindAttribLocation(prog, 0, 'aQ');
    gl.linkProgram(prog);
    // asked whether it is done, the browser would hold everything up until it is
    if (parallel) while (!gl.isContextLost() && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) await new Promise((next) => setTimeout(next, 16));
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error('engrave:', gl.getProgramInfoLog(prog), ...(gl.getAttachedShaders(prog) ?? []).map((s) => gl.getShaderInfoLog(s)));
      return false;
    }
    gl.useProgram(prog);
    u = Object.fromEntries([...UNIFORMS, ...(spec.uniforms ?? [])].map((name) => [name, gl.getUniformLocation(prog, name)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 2, 0, 0, 2]), gl.STATIC_DRAW); // one triangle over everything
    gl.enable(gl.SCISSOR_TEST);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    water.fresh();
    gl.uniform2f(u.uClear, ...(spec.clear ?? [0, 1]));
    gl.uniform2f(u.uFade, ...((spec.fade ?? [0, 0]).map((v) => v || 0.01) as [number, number]));
    spec.fresh?.(e);
    return (able = true);
  };

  /* ---------- sizes ---------- */
  /** Where the stage is on the page. */
  const find = () => (e.top = root.getBoundingClientRect().top + scrollY);
  function size() {
    e.vw = Math.max(1, root.clientWidth);
    e.vh = Math.max(1, root.clientHeight);
    e.screen = html.clientHeight;
    find();
    reach();
    e.dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.6e6 / (e.vw * e.vh)));
    fit();
    spec.size(e);
    water.size(e.vw, e.vh);
    water.use(u.uWater, u.uGrid);
    gl.uniform2f(u.uView, e.vw, e.vh);
    gl.uniform1f(u.uGap, clamp(Math.sqrt(e.vw * e.screen) * 0.0049, 4.6, 8));
    gl.uniform1f(u.uLong, (len = swell(e.vw, e.screen)));
  }

  let wide = false, page = 1e6; // it is spread out; from where on it hides the page
  let len = 240; // how long the swell is that it opens with
  let slid = 0, most = 0; // how far down the canvas has gone along with the page; how far it has been scrolled
  /** (a phone's screen gets higher as its bars slide away) */
  const reach = () => (e.high = wide ? Math.max(e.vh, e.screen + (finePointer ? 0 : 120) - e.top) : e.vh);
  /** How many dots the canvas has to a pixel of the page. Until the page has opened there are fewer on a
      fine screen: everything moves then, and has to do so smoothly. (Not made smaller only when the
      swell sets out: that kept the page waiting for a tenth of a second.) A sheet always has fewer: all it
      does is open and close, over the whole screen. */
  let opening = !!spec.opens;
  let dots = 1;
  const density = () => {
    const room = 1 / (e.vw * e.high);
    return Math.min(e.dpr, Math.sqrt(4.6e6 * room), opening || spec.sheet ? clamp(Math.sqrt(2.6e6 * room), 1, 1.6) : 2);
  };
  /** The canvas, as high as what is drawn. */
  function fit() {
    dots = density();
    canvas.width = Math.round(e.vw * dots);
    canvas.height = Math.round(e.high * dots);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(u.uDpr, dots);
    canvas.style.height = wide ? `${e.high}px` : '';
    gl.uniform1f(u.uHigh, e.high + slid);
    gl.uniform1f(u.uPage, wide ? page : 1e6);
  }
  /** Spread out, it stays on the screen as the page is scrolled (and does not make the page any longer). */
  function slide() {
    const past = wide ? Math.max(0, e.scroll - e.top) : 0;
    const to = Math.min(past, Math.max(0, (lenis?.limit || 1e6) + e.screen - e.top - e.high));
    most = wide ? Math.max(most, past) : 0;
    if (to === slid) return;
    slid = to;
    canvas.style.transform = slid ? `translate3d(0,${slid}px,0)` : '';
    gl.uniform1f(u.uHigh, e.high + slid);
  }
  function spread(on: boolean, from = 0) {
    if (wide === on) return;
    wide = on;
    page = from;
    if (!on) {
      // (everything keeps the sharpness it has been painted in)
      reach();
      slide();
      fit();
      draw();
    }
    go(seen || wide);
  }

  /* ---------- drawing ---------- */
  function draw() {
    if (!able) return;
    const time = gsap.ticker.time; // the same for every stage, so their rings meet
    const [a, b, c, d] = spec.grow ?? [99, 98, -98, -99];
    const on = (share: number) => share * e.screen + e.scroll - e.top;
    spec.draw?.(e);
    gl.uniform4f(u.uGrow, on(a), on(b), on(c), on(d));
    gl.uniform2f(u.uMid, e.mid.x, e.mid.y);
    gl.uniform4f(u.uWave, e.wave.x, e.wave.y, e.wave.front, e.wave.len);
    gl.uniform1f(u.uTime, time % 3600);
    gl.uniform1f(u.uTurn, (time * PACE + e.state.turn) % 1);
    slide();
    gl.uniform1f(u.uDrawn, e.state.drawn + most);
    gl.uniform1f(u.uGone, e.state.gone);
    gl.uniform4f(u.uSea, e.sea.x, e.sea.y, e.sea.front + most, e.sea.white);
    const push = clamp(e.vw / 900, 0.6, 1); // (gentler where everything is smaller)
    gl.uniform2f(u.uStir, water.moves ? STIR * push : 0, MOST * push);
    gl.uniform1f(u.uLight, html.dataset.theme === 'light' ? 1 : 0);
    // only what is on screen, and what the page may scroll to before the next frame
    const spare = e.screen * (finePointer ? 0.15 : 0.5);
    const down = e.scroll - e.top - slid;
    const from = clamp(down - spare, 0, e.high), to = clamp(down + e.screen + spare, 0, e.high);
    gl.scissor(0, Math.floor((e.high - to) * dots), canvas.width, Math.ceil((to - from) * dots) + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- the swell ---------- */
  const picksUp = (p: number) => p ** PICKUP;
  /** how far it is from a spot to the furthest corner of what is drawn */
  const corner = (x: number, y: number) => Math.hypot(Math.max(x, e.vw - x), Math.max(y, e.high - y));
  function run(x: number, y: number, done?: () => void, { time = BRINGING, size = 1 }: Swell = {}) {
    if (e.wave.len) return false;
    Object.assign(e.wave, { x, y, front: 0, len: len * size });
    gsap.to(e.wave, {
      front: corner(x, y) + len * size * STILL,
      duration: time,
      ease: picksUp,
      onComplete() {
        e.wave.len = 0;
        done?.();
      },
    });
    return true;
  }
  /** A swell runs over the stage from a spot on it, so far in so many seconds. The water it has gone
      through stays choppy for a while: drops fall into it here and there, right behind its front. */
  function runs(x: number, y: number, far: number, time: number, step: () => void, done: () => void, more: gsap.TweenVars = {}) {
    Object.assign(e.sea, { x, y, front: 0, white: 1 });
    let next = len;
    gsap.to(e.sea, {
      front: far,
      duration: time,
      ease: picksUp,
      overwrite: true,
      onUpdate() {
        step();
        for (; next < e.sea.front - len * 0.3 && !spec.still; next += len * gsap.utils.random(0.22, 0.42)) {
          const down = gsap.utils.random(0.05, 0.95) * e.vh - y, side = x < e.vw * 0.2 ? 1 : gsap.utils.random([-1, 1]);
          const across = x + side * Math.sqrt(Math.max(0, next * next - down * down));
          if (Math.abs(down) < next && across > 0 && across < e.vw) drop(across, y + down, len * gsap.utils.random(0.16, 0.26), gsap.utils.random(0.7, 1.5));
        }
      },
      onComplete() {
        e.sea.front = 1e6;
        opening = false;
        // (everything is still by then)
        const sharp = () => dots < density() && (fit(), draw());
        gsap.to(e.sea, { white: 0, duration: 1.2, ease: 'sine.in', onComplete: sharp });
        done();
      },
      ...more,
    });
  }
  function open(done: () => void, { starts, delay = 0.1, time = OPENING }: { starts?: () => void; delay?: number; time?: number } = {}) {
    const { x, y } = e.mid;
    const far = corner(x, y) + len * STILL;
    const step = () => (e.state.drawn = e.sea.front);
    const over = () => {
      e.state.drawn = 1e6;
      done();
    };
    runs(x, y, far, time, step, over, {
      delay,
      onStart() {
        if (starts) setsOut(x, y + e.top - e.scroll, (px) => reaches(px, far, time));
        starts?.();
      },
    });
  }
  function leave(done: () => void, time = 1) {
    gsap.fromTo(e.state, { gone: 0 }, { gone: corner(e.mid.x, e.mid.y) + len * 1.9, duration: time, ease: picksUp, overwrite: true, onComplete: done });
  }
  function arrive(x: number, y: number, far: number, time: number, done: () => void) {
    runs(x, y, far, time, () => {}, done);
  }

  /* ---------- the pointer, and the drops ---------- */
  let calm = CALM; // how long the pointer has left the water alone
  let dry = 1.5; // until the next drop
  function drop(x: number, y: number, r: number, depth: number) {
    water.drop(x, y, r, depth);
    dry = spec.rain?.[1] ?? 0; // the next one can wait
  }
  const listen = () => {
    const gone = () => (e.pointer.x = -1);
    root.addEventListener('pointerenter', find);
    root.addEventListener('pointermove', (ev) => {
      e.pointer.x = ev.pageX;
      e.pointer.y = ev.pageY - e.top;
    });
    root.addEventListener('pointerleave', gone);
    root.addEventListener('pointercancel', gone);
    root.addEventListener('pointerup', (ev) => ev.pointerType !== 'mouse' && gone());
    root.addEventListener('click', (ev) => {
      if (ev.target instanceof Element && ev.target.closest('a, button')) return;
      find();
      drop(ev.pageX, ev.pageY - e.top, 46, 3.4);
    });
  };
  const drip = (dt: number) => {
    if (!spec.rain || e.state.drawn < 1e6 || calm < CALM || (dry -= dt) > 0) return;
    const from = clamp(e.scroll - e.top, 0, e.vh), to = clamp(e.scroll - e.top + e.screen, 0, e.vh);
    drop(e.vw * gsap.utils.random(0.04, 0.96), gsap.utils.random(from, to), Math.max(water.cell, 7) * gsap.utils.random(2.2, 3.4), gsap.utils.random(1.8, 3));
    dry = gsap.utils.random(...spec.rain);
  };

  /* ---------- every frame ---------- */
  let scrolled = scrollY;
  if (!lenis) addEventListener('scroll', () => (scrolled = scrollY), { passive: true });
  const tick = (_: number, ms: number) => {
    if (!able || (!spec.sheet && html.classList.contains('menu-covers'))) return;
    const dt = Math.min(ms, 50) / 1000;
    e.scroll = lenis ? lenis.scroll : scrolled;
    calm = water.wake(e.pointer.x, e.pointer.y, dt) ? 0 : calm + dt;
    drip(dt);
    water.step(dt);
    spec.frame?.(e, dt);
    draw();
  };
  let seen = false, going = false; // it is on screen; it is being drawn
  const go = (on: boolean) => {
    if (on === going) return;
    going = on;
    e.pointer.x = -1;
    if (on) gsap.ticker.add(tick);
    else gsap.ticker.remove(tick);
  };

  function start() {
    size();
    let first = true;
    new ResizeObserver(() => {
      if (first) return void (first = false);
      if (!able || !root.clientWidth) return; // (closed, the menu has no size)
      if (root.clientWidth !== e.vw || root.clientHeight !== e.vh) size();
      draw(); // a resized canvas is empty: filled again before it is shown
    }).observe(root);
    new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      if (seen) find();
      go(seen || wide);
    }).observe(root);
    if (!spec.still) listen();
  }

  canvas.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    able = false;
  });
  canvas.addEventListener('webglcontextrestored', async () => {
    if (!(await setUp())) return broken();
    size();
    draw();
  });
  return (await setUp()) ? e : null;
}
