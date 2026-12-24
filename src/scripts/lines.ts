// The top of every page (LinesHero.astro on the home page, LinesHead.astro on the others): rings run
// out from the logo (engrave.ts) and draw what there is to see: a title across the bottom, in letters
// as large as fit, and perhaps a picture. The page opens with a swell that runs out over them from the
// logo (sea.ts), and comes to light on its back; where the top is not a whole screen (data-opens) it
// runs on over the rest of it.
//
// A stage ([data-lines]) has a title ([data-lines-name]) and pictures (data-shows):
// - On the home page Alex's portrait first; every few seconds a swell like that runs out from the logo
//   and leaves another picture behind it: two of the projects, then Alex again (`AWAY`). A click or a tap
//   sends one from right there. What is to be said about a picture ([data-lines-show]) comes with it.
// - The other pages have a title only.
// Only the pages kept as backups (local only) still use these:
// - Pictures that come one after the other (data-round; /playground-classic).
// - One picture that hangs in a place of its own (data-hung, the box of [data-lines-pic]); the rings
//   draw it in lines, which become the picture itself (`real`) right behind them. And the next
//   project, at the end of the page, as a stage (data-next), in lines until the pointer is on it
//   (/work-v1/<project>/).
// Effects off, or no WebGL: the first picture and the title in plain type (`is-plain`).
import { gsap, finePointer } from './motion';
import { ARRIVAL, beyond } from './sea';
import { longest } from '../lib/text';
import { clamp, compose, engrave, fontsReady, hang, logoSpot, near, setLine, PICTURES, PICTURE_UNIFORMS, type Box, type Engraving } from './engrave';

/** how long each picture stays (seconds): the first one, the others */
const STAY = { first: 5.4, other: 3.9 };
/** how many of the others come one after the other before the first comes again */
const AWAY = 2;
/** the head of Alex's portrait: how high it is at the most (against the stage's height, and against its
    width), how far down its top is (upright screens, others), and how far down it the middle of the face is */
const HEAD = { tall: 0.567, wide: 0.866, top: [0.13, 0.1], face: 0.624 };

const TONE = `${PICTURES}
uniform sampler2D uName, uNew;
uniform vec4 uWord, uWordNew; // where the title lies, and the one a wave is bringing in
uniform float uTurned;        // 1: there is one
uniform float uSwell;         // 0: hairlines, 1: the picture
uniform float uHung;          // 1: the picture hangs in a place of its own
uniform float uGlow;          // how far the lines around it have lit up

float type(sampler2D t, vec4 box, vec2 p) {
  return textureLod(t, (p - box.xy) / box.zw, 0.).r;
}

vec4 tone(vec2 s, vec2 p, float seen) {
  vec4 a = pictures(s, seen);
  if (uHung < .5) {
    // the picture makes way for the title (on paper all the way: its dark parts would lie behind it);
    // on a phone, where the mouth is close to the name, only just above it
    float before = uView.x < uView.y ? 60. : min(uWord.w * .9, 150.);
    float room = (1. - (.86 + .14 * uLight) * smoothstep(uWord.y - before, uWord.y + uWord.w * .1, s.y)) * smoothstep(0., 90., uView.y - p.y);
    a.a *= room;
    shown *= (1. - smoothstep(uWord.y - before, uWord.y + uWord.w * .1, s.y));
  } else if (uGlow > 0.) {
    // the lines around it take on its colours, as if it shone on them
    vec2 h = uBoxA.zw * .5;
    float off = max(0., length(max(abs(s - uBoxA.xy - h) - h + uRound, vec2(0.))) - uRound);
    vec3 g = textureLod(uA, clamp((s - uBoxA.xy) / uBoxA.zw, .06, .94), 6.).rgb;
    float v = max(g.r, max(g.g, g.b));
    float t = exp(-off / clamp(uView.x * .05, 22., 64.)) * .3 * smoothstep(.04, .5, v) * uGlow * step(.5, off) * ends;
    t *= smoothstep(30., 130., s.y); // (the header lies up there)
    a = mix(a, vec4(g / max(v, .3), t), step(a.a, t));
  }
  shown *= smoothstep(.35, .95, uSwell); // scrolled away, it goes back to being lines
  float word = type(uName, uWord, s);
  if (uTurned > .5) word = mix(word, type(uNew, uWordNew, s), seen);
  shown *= 1. - word;
  return vec4(mix(a.rgb, plain(), word), mix(a.a, .74, word) * uSwell);
}`;

/** `at`: the spot in a picture that lands where Alex's face is (0 to 1), and its height against the head's;
    `stay`: how long it stays (seconds) */
export type Show = { src: string; at?: [number, number, number]; real?: boolean; stay?: number };

/** what the page's first stage can be asked */
let first: { retitle(text: string, x?: number, y?: number): void } | undefined;
/** A wave runs through the top of the page and leaves another title behind it (it starts from the logo,
    or from a spot on the page). */
export function retitle(text: string, x?: number, y?: number) {
  const root = document.querySelector<HTMLElement>('[data-lines]');
  if (root) root.dataset.title = text;
  first?.retitle(text, x, y);
}

export function initLines() {
  document.querySelectorAll<HTMLElement>('[data-lines]').forEach((root) => {
    if (root.dataset.linesDone) return;
    root.dataset.linesDone = '1';
    if (root.hasAttribute('data-next')) near(root, () => stage(root, true), '80% 0px');
    else stage(root, false);
  });
}

async function stage(root: HTMLElement, later: boolean) {
  const canvas = root.querySelector<HTMLCanvasElement>('[data-lines-canvas]');
  const nameEl = root.querySelector<HTMLElement>('[data-lines-name]');
  if (!canvas || !nameEl) return;
  const html = document.documentElement;
  const shows = JSON.parse(root.dataset.shows || '[]') as Show[];
  const links = [...root.querySelectorAll<HTMLElement>('[data-lines-show]')];
  const pic = root.querySelector<HTMLElement>('[data-lines-pic]');
  const round = root.hasAttribute('data-round');
  const { intro } = window;

  /** effects off, or no WebGL: the first picture, and the title in plain type */
  const plain = () => {
    if (!later) {
      intro?.ready();
      html.classList.remove('is-opening');
      first = {
        retitle(text) {
          nameEl.textContent = text.replaceAll('|', '');
          nameEl.style.cssText = `--len:${text.length};--long:${longest(text)}`;
        },
      };
    }
    if (root.classList.contains('is-plain')) return;
    root.classList.remove('is-live');
    root.classList.add('is-plain');
    if (pic || !root.dataset.photo || root.querySelector('.ln__photo')) return;
    const photo = new Image();
    photo.className = 'ln__photo';
    photo.alt = '';
    photo.src = root.dataset.photo;
    canvas.before(photo);
  };

  /* ---------- the title ---------- */
  const face = { x: 0, y: 0, head: 1 };
  const titles = [0, 1].map(() => ({ text: '', tex: undefined as WebGLTexture | undefined, box: [0, 0, 1, 1] as Box }));
  titles[0].text = root.dataset.title || nameEl.textContent || '';
  let started = false;
  let turned = false; // a wave is bringing in the second one
  let wanted: { text: string; x?: number; y?: number } | undefined; // the one after that
  let swell = 1, glow = 0;

  const setTitle = ({ gl, dpr, texture }: Engraving, t: (typeof titles)[number], unit: number) => {
    t.tex ??= texture(unit);
    const W = nameEl.offsetWidth, H = nameEl.offsetHeight;
    const pad = Math.ceil(H * 0.05) + 2; // room for round letters, which reach a little over
    t.box = [nameEl.offsetLeft - pad, nameEl.offsetTop - pad, W + pad * 2, H + pad * 2];
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(t.box[2] * dpr));
    c.height = Math.max(1, Math.round(t.box[3] * dpr));
    const ctx = c.getContext('2d')!;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#fff';
    const text = t.text.trim().toUpperCase().replace(/\s+/g, ' ');
    for (const l of compose(ctx, text, W, H, Number(nameEl.dataset.linesName) || 2)) setLine(ctx, l.text, pad + l.x, pad + l.y, l.w, l.h);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
  };

  /* ---------- pictures ---------- */
  let album: ReturnType<typeof hang> | undefined;
  /** Where a picture lies: in the place it hangs in, or by the point in it that matters, on Alex's face. */
  const place = (i: number, pw: number, ph: number): Box => {
    if (pic) {
      let el: HTMLElement | null = pic;
      let x = 0, y = 0;
      for (; el && el !== root; el = el.offsetParent as HTMLElement | null) (x += el.offsetLeft), (y += el.offsetTop);
      return [x, y, pic.offsetWidth, pic.offsetHeight];
    }
    const [fx, fy, size] = shows[i].at ?? [0.5, 0.5, 1.4];
    const h = face.head * size, w = (h * pw) / ph;
    return [face.x - w * fx, face.y - h * fy, w, h];
  };
  let held = 0; // how long the picture has been on show
  let upNext = 1; // the other whose turn it is
  let away = 0; // how many others have come since the first
  /** The picture after this one. */
  const following = () => (round ? (album!.a + 1) % shows.length : album!.a && away >= AWAY ? 0 : upNext);
  let still = false; // the pointer rests on the picture's link: it stays
  const caption = (i: number) => links.forEach((el) => el.classList.toggle('is-on', Number(el.dataset.linesShow) === i));
  /** A wave brings in a picture (-1: it only runs). */
  const bring = (e: Engraving, i: number, x: number, y: number) => {
    if (i < 0 ? !e.run(x, y) : !album?.bring(i, x, y)) return;
    held = 0;
    if (i < 0) return;
    if (links.length) caption(-1);
    if (links.length) gsap.delayedCall(0.75, caption, [i]);
    if (i > 0) upNext = (i % (shows.length - 1)) + 1;
    away = i > 0 ? away + 1 : 0;
  };

  const e: Engraving | null = await engrave(
    root,
    canvas,
    {
      tone: TONE,
      uniforms: [...PICTURE_UNIFORMS, 'uName', 'uNew', 'uWord', 'uWordNew', 'uTurned', 'uSwell', 'uHung', 'uGlow'],
      clear: later ? [0, 1] : [46, 130],
      fade: later ? [160, 140] : [0, 140],
      grow: later ? [1.04, 0.72, -0.4, -0.5] : undefined,
      rain: later || pic ? undefined : [4.5, 8],
      still: later,
      opens: !later,
      fresh({ gl, at }) {
        gl.uniform1i(at('uName'), 1);
        gl.uniform1i(at('uNew'), 5);
        gl.uniform1f(at('uFrame'), pic ? 0 : 0.16);
        gl.uniform1f(at('uHung'), pic ? 1 : 0);
        titles.forEach((t) => (t.tex = undefined));
        album?.fresh();
      },
      size(e) {
        const logo = logoSpot();
        e.mid = later ? { x: logo.x, y: -60 } : logo;
        face.head = Math.min(e.vh * HEAD.tall, e.vw * HEAD.wide);
        face.x = e.vw * 0.5;
        face.y = e.vh * HEAD.top[e.vw < e.vh ? 0 : 1] + face.head * HEAD.face;
        setTitle(e, titles[0], 1);
        setTitle(e, titles[1], 5);
        album?.size();
        e.gl.uniform1f(e.at('uRound'), pic ? parseFloat(getComputedStyle(pic).borderTopLeftRadius) || 0 : 0);
      },
      frame(e, dt) {
        // scrolled away, the picture thins out to hairlines
        if (!later) swell = 1 - clamp((e.scroll / e.vh - 0.08) / 0.8, 0, 1) ** 1.4;
        if (e.state.drawn >= 1e6) glow += ((album?.has(0) ? 1 : 0) - glow) * (1 - Math.exp(-2.5 * dt));
        if (wanted && !e.wave.len) {
          const { text, x, y } = wanted;
          wanted = undefined;
          turn(text, x, y);
        }
        if (later || pic || shows.length < 2 || e.state.drawn < 1e6 || e.wave.len || still || e.scroll > e.vh * 0.5 || !album) return;
        held += dt;
        if (held < (shows[album.a].stay ?? (album.a ? STAY.other : STAY.first))) return;
        const to = following();
        if (album.has(to)) bring(e, to, e.mid.x, e.mid.y);
        else held = 0;
      },
      draw(e) {
        const { gl, at } = e;
        gl.uniform1f(at('uSwell'), swell);
        gl.uniform1f(at('uGlow'), glow);
        gl.uniform1f(at('uTurned'), turned ? 1 : 0);
        titles.forEach((t, i) => {
          gl.uniform4f(at(i ? 'uWordNew' : 'uWord'), ...t.box);
          if (!t.tex) return;
          gl.activeTexture(gl.TEXTURE0 + (i ? 5 : 1));
          gl.bindTexture(gl.TEXTURE_2D, t.tex);
        });
        album?.draw();
      },
    },
    plain,
  );
  if (!e) return plain();

  /** A wave brings in another title. */
  const turn = (text: string, x = e.mid.x, y = e.mid.y) => {
    if (e.wave.len) return void (wanted = { text, x, y });
    titles[1].text = text;
    setTitle(e, titles[1], 5);
    turned = true;
    e.run(x, y, () => {
      turned = false;
      titles[0].text = text;
      setTitle(e, titles[0], 1);
    }, { time: 1.3, size: 0.8 });
  };
  if (!later) {
    first = {
      retitle: (text, x, y) => started && turn(text, x, y === undefined ? undefined : y - e.top),
    };
  }

  links.forEach((el) => {
    if (el.dataset.open) el.addEventListener('click', () => document.querySelector<HTMLElement>(el.dataset.open!)?.click());
    for (const [type, on] of [['pointerenter', true], ['focus', true], ['pointerleave', false], ['blur', false]] as const) el.addEventListener(type, () => (still = on));
  });
  if (!later) {
    root.addEventListener('click', (ev) => {
      if (ev.target instanceof Element && ev.target.closest('a, button')) return;
      // the picture after this one, or (not in yet) the next of those that are
      const to = following();
      const next = pic ? undefined : album!.has(to) ? to : shows.map((_, n) => (album!.a + n + 1) % shows.length).find((i) => i !== album!.a && album!.has(i));
      bring(e, next ?? -1, ev.pageX, ev.pageY - e.top);
    });
  }

  /* ---------- start ---------- */
  const until = (then: () => boolean) =>
    new Promise<void>((done) => {
      if (then()) return done();
      const wait = new MutationObserver(() => {
        if (!then()) return;
        wait.disconnect();
        done();
      });
      wait.observe(html, { attributes: true, attributeFilter: ['class'] });
    });
  // the picture that hangs in a place of its own is the one the browser picked for that place
  const img = pic?.querySelector('img');
  if (img) {
    if (later) img.loading = 'eager';
    await img.decode().catch(() => {});
    shows.forEach((s) => (s.src = img.currentSrc || img.src));
  }
  const pictures = (album = hang(e, shows, place));
  try {
    // once the page has started (app.ts adds is-ready)
    await Promise.all([shows.length ? pictures.load(0) : undefined, fontsReady(), until(() => html.classList.contains('is-ready'))]);
  } catch {
    return plain();
  }
  root.classList.add('is-live');

  if (later) {
    e.state.drawn = 1e6;
    e.start();
    e.draw();
    return lead(root, e, pictures);
  }

  if (intro) e.state.drawn = 1e6;
  titles[0].text = root.dataset.title || titles[0].text; // (it may have been given another one by now)
  // the swell runs over the whole screen; what is below the title is hidden until it has gone past, or,
  // where the page did not wait for it (it took too long), is there already
  const waits = root.hasAttribute('data-opens') && html.classList.contains('is-opening');
  const over = waits || (root.hasAttribute('data-opens') && !intro && e.scroll < e.screen / 2);
  if (over) {
    e.spread(true, waits ? (root.querySelector<HTMLElement>('[data-lines-base]')?.offsetTop ?? root.clientHeight) : 1e6);
    root.classList.add('is-over');
  }
  e.start();
  started = true;
  if (links.length) caption(0);
  intro?.ready();
  const loadAll = () => void pictures.loadAll(); // the others, once there is time
  if (intro) {
    // under the intro everything is there already; it goes on the back of a swell (intro.js), and what is
    // drawn here swims in the same one
    await until(() => !html.classList.contains('is-loading'));
    const x = e.vw / 2, y = e.scroll - e.top + e.screen / 2;
    e.drop(x, y, 70, pic ? 2 : 5);
    e.arrive(x, y, beyond(e.vw, e.screen), ARRIVAL, loadAll);
    return;
  }
  // the page comes to light on the back of a swell that runs out from the logo
  e.open(
    () => {
      if (over) {
        root.classList.remove('is-over');
        e.spread(false);
      }
      loadAll();
    },
    // (from here on only what is drawn hides the page)
    { starts: waits ? () => html.classList.remove('is-opening') : undefined },
  );
}

/** The next project: its picture is there itself while the pointer is on it (on touch screens, while it
    is in the middle of the screen). */
function lead(root: HTMLElement, e: Engraving, album: ReturnType<typeof hang>) {
  let on = false;
  let at = { x: e.vw / 2, y: e.vh * 0.4 };
  const turn = () => {
    const to = on ? 1 : 0;
    if (album.a === to || album.b === to) return;
    album.bring(to, at.x, at.y, turn, { time: 1.15, size: 0.6 });
  };
  const set = (state: boolean, x?: number, y?: number) => {
    on = state;
    if (x !== undefined && y !== undefined) at = { x, y };
    turn();
  };
  if (!finePointer) {
    new IntersectionObserver(([entry]) => set(entry.isIntersecting), { rootMargin: '-45% 0px -45% 0px' }).observe(root.querySelector('[data-lines-pic]') ?? root);
    return;
  }
  const spot = (ev: PointerEvent) => {
    const r = root.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top] as const;
  };
  root.addEventListener('pointerenter', (ev) => ev.pointerType === 'mouse' && set(true, ...spot(ev)));
  root.addEventListener('pointerleave', (ev) => set(false, ...spot(ev)));
  root.addEventListener('focusin', () => set(true, e.vw / 2, e.vh * 0.4));
  root.addEventListener('focusout', () => set(false, e.vw / 2, e.vh * 0.4));
}
