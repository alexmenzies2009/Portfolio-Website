// The engraving the site is drawn with: rings run out from a point (the logo, say), and how thick they
// get on their way draws what there is to see: a picture, a name, a whole paragraph. They are the
// surface of water: drops fall on it here and there, the pointer stirs it, and wherever it moves,
// each line parts into the three colours it is printed in (the plates of the intro). A picture can
// also be there itself, in place of its lines; where the water moves, it turns back into them.
//
// How it works: one WebGL2 shader over a whole section (its stage).
// - The shader asks the stage's own `tone` (a few lines of GLSL) which colour the lines have at a spot
//   and how thick they are there, and works out whether the spot lies on one.
// - The water is a small wave simulation (about 14,000 cells) worked out here each frame and handed over
//   as slopes: how far the lines are pushed aside. Nothing of it runs while the water is still.
// - Nothing is drawn while the stage is off screen, or while the menu covers it. With reduced motion
//   it is drawn once, still.
// - While a page opens, the top of it can be spread out over the whole screen (`spread`): the rings run on
//   over the rest of the page, which is black until they have got there. Where the page is scrolled
//   meanwhile the canvas goes along, and the rings are as much further out. Behind the edge of a page's
//   opening (`trail`) come the pointer's three rings, cyan, yellow and pink: each follows it a little
//   slower, so they part where it runs fast and lie on top of each other, white, where it is slow.
// lines.ts (the top of every page, and the next project), lines-about.ts (whose water lies still),
// lines-contact.ts and menu.ts use it.
import { gsap, reduced, lenis, finePointer } from './motion';

/** how far the water pushes the lines aside (px), and how far it can at most */
const STIR = 22, MOST = 30;
/** the water's steps a second */
const RATE = 100;
/** how many rings run out a second */
const PACE = 0.35;
/** how long a drop takes to sink in (seconds): all at once, it looked like a glitch */
const SINK = 0.08;
/** no drops fall until the pointer has left the water alone for this long (seconds) */
const CALM = 2.5;
/** The pointer's three rings at the edge of a page's opening (`trail`): how far behind it the cyan, the
    yellow and the pink one keep (seconds: each follows it as the cursor's rings follow the pointer, so
    the faster it runs the further apart they are), and over how many px from the logo they come up. */
const TRAIL = { behind: [0.006, 0.03, 0.054], from: 40 };

export type Box = [x: number, y: number, w: number, h: number];
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ---------- the shader ---------- */
const VERT = `#version 300 es
in vec2 aQ;
void main() {
  gl_Position = vec4(aQ * 2. - 1., 0., 1.);
}`;

const FRAG = (tone: string, sheet = false) => `#version 300 es
${sheet ? '#define SHEET' : ''}
precision highp float;
out vec4 o;
uniform vec2 uView;        // the stage, in CSS px
uniform float uHigh;       // how far down it is drawn (its height; spread out, the screen's)
uniform float uPage;       // spread out: from here on down it hides the page, until the rings get there
uniform vec2 uMid;         // the middle of the rings
uniform vec2 uClear;       // around it: up to here no faint lines, from there on all of them
uniform vec2 uFade;        // how far from the top and the bottom edge the faint lines fade
uniform vec4 uGrow;        // down the stage: hairlines from x on, full from y up to z, hairlines before w
uniform vec4 uWave;        // a wave: where it started, how far it has run, how strong it is
uniform vec2 uGrid;        // the water's cells
uniform float uDpr, uTime, uLight;
uniform float uGap;        // from one ring to the next
uniform float uTurn;       // how many rings have run out so far
uniform float uDrawn;      // how far out they have been drawn (the opening)
uniform vec2 uStir;        // how far the water pushes (0: it is still), and how far it can at most
uniform float uBand;       // how broad a wave is
uniform float uGone;       // how far out a sheet has dissolved (below 0: it has not)
uniform vec4 uTrail;       // the pointer's rings behind an opening's edge: how far out the cyan, the yellow
                           // and the pink one are, and how bright they are (0: not there)
uniform sampler2D uWater;

const vec3 WHITE = vec3(.929, .918, .894), BLACK = vec3(.047, .047, .051);
// the three plates: in light, on black; in ink, on paper
const vec3 C0 = vec3(.098, .827, .878), Y0 = vec3(1., .8, .302), P0 = vec3(1., .478, .761);
const vec3 C1 = vec3(0., .6, .74), Y1 = vec3(.98, .74, .0), P1 = vec3(.9, .1, .5);
// the pointer's three rings, at the edge of an opening: how thick they are, and how far their glow
// reaches (px)
const vec2 TRAIL = vec2(2., 7.);

float grow = 1.;              // how far the lines have grown here (0: hairlines)
float ends = 1.;              // how near the stage's top or bottom edge this is (0: at it)
float apart = 0.;             // how far the plates have parted: 1 is a third of the way to the next ring
float whole = 0., cover = 0.; // how far the lines have run together here, and what they cover then
vec4 shown = vec4(0.);        // a picture itself, where it is to be seen instead of its lines (premultiplied)
float firm = 0.;              // plain type, whatever moves

vec3 plain() { return mix(WHITE, BLACK, uLight); }

// which way the water slopes (smoothly: straight between its cells, the lines showed kinks)
vec2 slope(vec2 uv) {
  vec2 st = uv * uGrid - .5;
  vec2 i = floor(st), f = st - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - .5 + w1 / g0) / uGrid, b = (i + 1.5 + w3 / g1) / uGrid;
  return g0.y * (g0.x * texture(uWater, a).rg + g1.x * texture(uWater, vec2(b.x, a.y)).rg)
       + g1.y * (g0.x * texture(uWater, vec2(a.x, b.y)).rg + g1.x * texture(uWater, b).rg);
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
  float since = uDrawn - from; // how far the edge of what is drawn has gone past here
  float veil = p.y > uPage ? 1. - smoothstep(6., 110., since) : 0.;
  if (since < 0.) { o = vec4(vec3(.0353, .0353, .0392) * veil, veil); return; }
  float ahead = uGone < 0. ? 1e6 : from - uGone; // how far ahead of what dissolves the sheet this is
  if (ahead < -190.) { o = vec4(0.); return; }

  vec2 push = vec2(0.);
  float crest = 0., seen = 1.;
  if (uStir.x > 0.) {
    push = slope(p / uView) * uStir.x;
    push /= 1. + length(push) / uStir.y; // never so far that a face is no longer one
    apart = min(.9, length(push) * .13);
  }
  if (uWave.w > 0.) {
    vec2 d = p - uWave.xy;
    float len = max(length(d), 1.);
    float rough = sin(p.x * .021 + p.y * .013 + uTime) * 9. + sin(p.y * .027 - p.x * .011 - uTime * .7) * 8.;
    float edge = (uWave.z - len + rough) / uBand;
    crest = exp(-edge * edge) * uWave.w;
    push += d / len * edge * crest * 16.;
    apart = max(apart, crest);
    seen = smoothstep(-.5, .75, edge);
  }
  float lip = exp(-since / 90.); // fresh lines, at the opening
  apart = max(apart, lip);
  grow = (1. - smoothstep(uGrow.y, uGrow.x, p.y)) * smoothstep(uGrow.w, uGrow.z, p.y);
  ends = smoothstep(0., uFade.x, p.y) * smoothstep(0., uFade.y, uView.y - p.y);

  vec2 s = p + push;
  vec4 t = tone(s, p, seen);
  vec3 ink = t.rgb;
  float thick = t.a * smoothstep(0., 420., since);

  // where on the rings this is; they sway a little, always
  vec2 d = p - uMid;
  float sway = sin(d.x * .0047 + uTime * .5) * 1.6 + sin(d.y * .0061 - uTime * .37) * 1.6;
  float r = length(s - uMid) + sway;
  float at = r / uGap - uTurn;
  float px = length(vec2(dFdx(r), dFdy(r)));

  // an empty spot only shows a line where something moves; none right around the middle
  float clear = smoothstep(uClear.x, uClear.y, from);
  float faint = (.13 + crest * .2 + min(.4, apart * .3) + lip * .4) * clear * ends;
  thick = min(thick * (1. - .25 * apart), mix(1.3, .34, apart));
  thick = max(thick, (lip * .2 + crest * .015) * clear);
  vec3 c = vec3(ring(at, px, thick, faint));
  if (apart > .012) {
    c.r = ring(at - apart * .333, px, thick, faint);
    c.b = ring(at + apart * .333, px, thick, faint);
  }
  c *= mix(clear, 1., step(.02, thick));
  c = mix(c, max(vec3(cover), ring(at, px, 0., faint)), whole * (1. - smoothstep(.12, .45, apart)));

  o = print(c, ink);

  // the picture itself, wherever nothing moves
  shown *= (1. - smoothstep(.08, .5, apart)) * smoothstep(160., 640., since);
  o = o * (1. - shown.a) + shown;
  o = mix(o, vec4(plain(), 1.), firm * smoothstep(0., 140., since));
  o *= clamp(since * uDpr, 0., 1.);
  o += vec4(vec3(.0353, .0353, .0392), 1.) * veil * (1. - o.a);

  if (uTrail.w > 0. && uLight < .5) {
    // the pointer's three rings trail the opening's edge, each a little further behind: they part
    // where it runs fast and lie on top of each other where it is slow, one white ring (screened, as
    // the cursor's are)
    vec3 off = abs(from - uTrail.xyz);
    vec3 k = (clamp((TRAIL.x * .5 - off) * uDpr + .5, 0., 1.) + exp(-off * off / (TRAIL.y * TRAIL.y)) * .32) * uTrail.w;
    vec3 rgb = 1. - (1. - k.x * C0) * (1. - k.y * Y0) * (1. - k.z * P0);
    o = vec4(o.rgb + rgb * (1. - o.rgb), o.a + max(k.x, max(k.y, k.z)) * (1. - o.a));
  }

#ifdef SHEET
  // a sheet lies under it all. It dissolves the way the intro does: behind a wave it breaks up into
  // rings, thinner and thinner, and light runs along the crest
  o = vec4(o.rgb + vec3(.0353, .0353, .0392) * (1. - o.a), 1.) * clamp(since * uDpr, 0., 1.);
  if (ahead < 60.) {
    float left = pow(clamp(1. + ahead / 190., 0., 1.), 1.5);
    o *= ahead > 0. ? 1. : clamp((uGap * .56 * left - abs(fract(at) - .5) * uGap) / px + .5, 0., 1.);
    float light = min(1., ahead > 0. ? exp(-ahead * ahead / 25.) : exp(ahead / 22.));
    vec4 l = print(vec3(ring(at - .13 * light, px, .16, 0.), ring(at, px, .16, 0.), ring(at + .13 * light, px, .16, 0.)) * light, WHITE);
    o = o * (1. - l.a) + l;
  }
#endif
}`;

const UNIFORMS = ['uView', 'uHigh', 'uPage', 'uMid', 'uClear', 'uFade', 'uGrow', 'uWave', 'uGrid', 'uDpr', 'uTime', 'uLight', 'uGap', 'uTurn', 'uDrawn', 'uStir', 'uBand', 'uGone', 'uTrail', 'uWater'];

/* ---------- pictures: one on show, and one a wave is bringing in ---------- */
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
    /** A wave runs out from a spot and leaves picture `i` behind it (how long it takes, and how it
        picks up speed). */
    bring(i: number, x: number, y: number, done?: () => void, time?: number, pickup?: number) {
      const over = () => {
        [self.a, self.b] = [i, -1];
        done?.();
      };
      if (!e.run(x, y, over, time, pickup)) return false;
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
  /** the pointer's three rings trail the edge of its opening (a page's) */
  trail?: boolean;
  /** there is a new context: make its textures */
  fresh?(e: Engraving): void;
  /** its size is known, or has changed: say where the middle of the rings is, measure, paint */
  size(e: Engraving): void;
  frame?(e: Engraving, dt: number): void;
  /** just before it is drawn */
  draw?(e: Engraving): void;
}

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
  /** how far out the rings have been drawn, how many more have run out than would have by themselves,
      and how far out its sheet has dissolved (-1: it has not) */
  state: { drawn: number; turn: number; gone: number };
  wave: { x: number; y: number; r: number; strong: number };
  /** where the pointer is (-1: elsewhere) */
  pointer: { x: number; y: number };
  at(uniform: string): WebGLUniformLocation | null;
  texture(unit: number): WebGLTexture;
  /** Pushes the water down at a spot: all at once, or the way a drop does. */
  press(x: number, y: number, radius: number, depth: number): void;
  drop(x: number, y: number, radius: number, depth: number): void;
  /** A wave runs out from a spot (how long it takes, and how it picks up speed on its way). Says
      whether it does: there is only ever one. */
  run(x: number, y: number, done?: () => void, time?: number, pickup?: number): boolean;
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
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!context) return null;
  const gl = context;
  const html = document.documentElement;
  let u: Record<string, WebGLUniformLocation | null> = {};
  let waterTex: WebGLTexture;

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
    wave: { x: 0, y: 0, r: 0, strong: 0 },
    pointer: { x: -1, y: -1 },
    at: (name) => u[name],
    texture,
    press,
    drop,
    run,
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
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG(spec.tone, spec.sheet)]] as const) {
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
    if (!reduced) gl.enable(gl.SCISSOR_TEST);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    waterTex = texture(2);
    gl.uniform1i(u.uWater, 2);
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
    e.dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.6e6 / (e.vw * e.high)));
    fit();
    spec.size(e);
    sizeWater();
    gl.uniform2f(u.uView, e.vw, e.vh);
    gl.uniform1f(u.uDpr, e.dpr);
    gl.uniform1f(u.uGap, clamp(Math.sqrt(e.vw * e.screen) * 0.0049, 4.6, 8));
    gl.uniform1f(u.uBand, 56 + e.vw * 0.018);
  }

  let wide = false, page = 1e6; // it is spread out; from where on it hides the page
  let slid = 0, most = 0; // how far down the canvas has gone along with the page; how far it has been scrolled
  /** (a phone's screen gets higher as its bars slide away) */
  const reach = () => (e.high = wide ? Math.max(e.vh, e.screen + (finePointer ? 0 : 120) - e.top) : e.vh);
  /** The canvas, as high as what is drawn. */
  function fit() {
    canvas.width = Math.round(e.vw * e.dpr);
    canvas.height = Math.round(e.high * e.dpr);
    canvas.style.height = wide ? `${e.high}px` : '';
    gl.viewport(0, 0, canvas.width, canvas.height);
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

  /* ---------- the water ---------- */
  let gw = 8, gh = 8, cell = 10;
  let now = new Float32Array(64), was = new Float32Array(64), slopes = new Float32Array(128);
  let stirred = false; // it moves
  function sizeWater() {
    cell = Math.sqrt((e.vw * e.vh) / 14000);
    gw = Math.max(8, Math.round(e.vw / cell));
    gh = Math.max(8, Math.round(e.vh / cell));
    now = new Float32Array(gw * gh);
    was = new Float32Array(gw * gh);
    slopes = new Float32Array(gw * gh * 2);
    stirred = false;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, waterTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, gw, gh, 0, gl.RG, gl.FLOAT, slopes);
    gl.uniform2f(u.uGrid, gw, gh);
  }
  function press(px: number, py: number, radius: number, depth: number) {
    const cx = px / cell - 0.5, cy = py / cell - 0.5, r = radius / cell;
    const x0 = Math.max(1, Math.floor(cx - r * 2)), x1 = Math.min(gw - 2, Math.ceil(cx + r * 2));
    const y0 = Math.max(1, Math.floor(cy - r * 2)), y1 = Math.min(gh - 2, Math.ceil(cy + r * 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) now[y * gw + x] -= depth * Math.exp((-1.6 * ((x - cx) ** 2 + (y - cy) ** 2)) / (r * r));
    }
    stirred = true;
  }
  const ripple = () => {
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
        const v = now[i];
        was[i] = (2 * v - was[i] + 0.3 * (now[i - 1] + now[i + 1] + now[i - gw] + now[i + gw] - 4 * v)) * 0.985;
      }
    }
    [now, was] = [was, now];
  };
  const sendWater = () => {
    let steepest = 0;
    for (let y = 1; y < gh - 1; y++) {
      for (let x = 1, i = y * gw + 1; x < gw - 1; x++, i++) {
        const dx = now[i + 1] - now[i - 1], dy = now[i + gw] - now[i - gw];
        slopes[i * 2] = dx;
        slopes[i * 2 + 1] = dy;
        steepest = Math.max(steepest, Math.abs(dx), Math.abs(dy));
      }
    }
    if (steepest < 0.004) {
      // too little to see: still again
      stirred = false;
      now.fill(0);
      was.fill(0);
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, waterTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gw, gh, gl.RG, gl.FLOAT, slopes);
  };

  /* ---------- drawing ---------- */
  const trail = [0, 0, 0]; // how far out the pointer's rings are, behind the edge of the opening
  let trailed = 0; // when they last moved
  function draw() {
    if (!able) return;
    const time = gsap.ticker.time; // the same for every stage, so their rings meet
    const [a, b, c, d] = spec.grow ?? [99, 98, -98, -99];
    const on = (share: number) => share * e.screen + e.scroll - e.top;
    spec.draw?.(e);
    gl.uniform4f(u.uGrow, on(a), on(b), on(c), on(d));
    gl.uniform2f(u.uMid, e.mid.x, e.mid.y);
    gl.uniform4f(u.uWave, e.wave.x, e.wave.y, e.wave.r, e.wave.strong);
    gl.uniform1f(u.uTime, reduced ? 0 : time % 3600);
    gl.uniform1f(u.uTurn, reduced ? 0 : (time * PACE + e.state.turn) % 1);
    slide();
    const front = e.state.drawn + most;
    gl.uniform1f(u.uDrawn, front);
    gl.uniform1f(u.uGone, e.state.gone);
    if (spec.trail) {
      const dt = Math.min(0.05, Math.max(0, time - trailed));
      trailed = time;
      const on = !reduced && front < 1e5;
      trail.forEach((r, k) => (trail[k] = on ? r + (front - r) * (1 - Math.exp(-dt / TRAIL.behind[k])) : 0));
      gl.uniform4f(u.uTrail, trail[0], trail[1], trail[2], on ? clamp(front / TRAIL.from, 0, 1) : 0);
    }
    const push = clamp(e.vw / 900, 0.6, 1); // (gentler where everything is smaller)
    gl.uniform2f(u.uStir, stirred ? STIR * push : 0, MOST * push);
    gl.uniform1f(u.uLight, html.dataset.theme === 'light' ? 1 : 0);
    if (!reduced) {
      // only what is on screen, and what the page may scroll to before the next frame
      const spare = e.screen * (finePointer ? 0.15 : 0.5);
      const down = e.scroll - e.top - slid;
      const from = clamp(down - spare, 0, e.high), to = clamp(down + e.screen + spare, 0, e.high);
      gl.scissor(0, Math.floor((e.high - to) * e.dpr), canvas.width, Math.ceil((to - from) * e.dpr) + 1);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function run(x: number, y: number, done?: () => void, time = 1.9, pickup = 2) {
    if (e.wave.strong) return false;
    Object.assign(e.wave, { x, y, r: -40, strong: 1 });
    gsap.to(e.wave, {
      r: Math.hypot(Math.max(x, e.vw - x), Math.max(y, e.vh - y)) + 180,
      duration: time,
      ease: (p) => p ** pickup,
      onComplete: () => {
        e.wave.strong = 0;
        done?.();
      },
    });
    return true;
  }

  /* ---------- the pointer, and the drops ---------- */
  const last = { x: -1, y: -1 };
  let calm = CALM; // how long the pointer has left the water alone
  let dry = 1.5; // until the next drop
  const drops: { x: number; y: number; r: number; depth: number; left: number }[] = []; // sinking in
  function drop(x: number, y: number, r: number, depth: number) {
    drops.push({ x, y, r, depth, left: SINK });
    dry = spec.rain?.[1] ?? 0; // the next one can wait
  }
  const listen = () => {
    const gone = () => (e.pointer.x = last.x = -1);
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
  /** The pointer draws a wake. */
  const stir = (dt: number) => {
    const { x, y } = e.pointer;
    calm += dt;
    if (x < 0) return;
    if (last.x >= 0 && (x !== last.x || y !== last.y)) {
      const dx = x - last.x, dy = y - last.y, d = Math.hypot(dx, dy);
      const n = Math.ceil(d / (cell * 1.2));
      const depth = 0.2 + (Math.min(d / (dt * 60 || 1), 50) / 50) * 0.75;
      for (let i = 1; i <= n; i++) press(last.x + (dx * i) / n, last.y + (dy * i) / n, Math.max(30, cell * 3.6), (depth * dt * 60) / Math.sqrt(n));
      calm = 0;
    }
    last.x = x;
    last.y = y;
  };
  const drip = (dt: number) => {
    for (const d of drops) {
      const t = Math.min(dt, d.left);
      press(d.x, d.y, d.r, (d.depth * t) / SINK);
      d.left -= t;
    }
    while (drops.length && drops[0].left <= 0) drops.shift();
    if (!spec.rain || e.state.drawn < 1e6 || calm < CALM || (dry -= dt) > 0) return;
    const from = clamp(e.scroll - e.top, 0, e.vh), to = clamp(e.scroll - e.top + e.screen, 0, e.vh);
    drop(e.vw * gsap.utils.random(0.04, 0.96), gsap.utils.random(from, to), Math.max(cell, 7) * gsap.utils.random(2.2, 3.4), gsap.utils.random(1.8, 3));
    dry = gsap.utils.random(...spec.rain);
  };

  /* ---------- every frame ---------- */
  let scrolled = scrollY;
  if (!lenis) addEventListener('scroll', () => (scrolled = scrollY), { passive: true });
  let owed = 0; // time the water has yet to catch up with
  const tick = (_: number, ms: number) => {
    if (!able || (!spec.sheet && html.classList.contains('menu-covers'))) return;
    const dt = Math.min(ms, 50) / 1000;
    e.scroll = lenis ? lenis.scroll : scrolled;
    stir(dt);
    drip(dt);
    if (stirred) {
      owed = Math.min(owed + dt, 5 / RATE);
      for (; owed >= 1 / RATE; owed -= 1 / RATE) ripple();
      sendWater();
    }
    spec.frame?.(e, dt);
    draw();
  };
  let seen = false, going = false; // it is on screen; it is being drawn
  const go = (on: boolean) => {
    if (on === going) return;
    going = on;
    e.pointer.x = last.x = -1;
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
    if (reduced) {
      draw();
      new MutationObserver(draw).observe(html, { attributes: true, attributeFilter: ['data-theme'] });
      return;
    }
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
