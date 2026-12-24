// The menu (Menu.astro). It opens as every page does: a swell runs out over the screen (engrave.ts, sea.ts),
// here from the menu button, and leaves a black sheet behind it with the links on it, in giant letters
// drawn in lines. The link the pointer is on swells until its lines touch, the others thin out, and a
// smaller swell runs out from it and leaves a picture of its page behind. The link to the page this is has
// no lines at all: it is plain white. Closed, the sheet goes on the back of another swell, as the intro does.
// (Before, the rings themselves drew the sheet, with a lip of the three colours; beside the swell the pages
// open with that was another effect, and the owner wanted one for all.)
// Without WebGL the sheet opens as a circle, with the links in plain type; with effects off it is simply
// there.
import { gsap, reduced, finePointer, lockScroll, UNSNAP } from './motion';
import { onceOpen } from './opening';
import { engrave, fontsReady, hang, setLine, PICTURES, PICTURE_UNIFORMS, type Box, type Engraving } from './engrave';
import { reaches, STILL, swell } from './sea';

/** how long it takes to open and to close (seconds) */
const OPEN = 1.5, CLOSE = 1.05;
/** the swell that brings in a picture: how long it takes, and how large it is */
const BRING = { time: 1.1, size: 0.55 };
/** asked for before it is ready (a quick tap), it is waited for so long (ms) before it opens as a circle */
const WAIT = 600;
/** what is done ahead for its first opening waits until nobody has moved anything for so long (ms) */
const REST = 900;
/** how thick the lines of a link are (1: they touch): left alone, the pointer is on it, on another */
const THICK = { rest: 0.74, lit: 1.12, dim: 0.13 };

const TONE = `${PICTURES}
uniform sampler2D uWords;  // the links' letters
uniform vec2 uRows;        // where the first of them starts, and from one to the next
uniform float uThick[5];   // how thick the lines of each are
uniform int uHere;         // the link to the page this is (-1: none)

int row(float y) { return clamp(int((y - uRows.x) / uRows.y), 0, 4); }

vec4 tone(vec2 s, vec2 p, float seen) {
  vec2 at = s / uView;
  vec4 a = pictures(s, seen);
  // the picture makes way for the links (on a phone it stands above them)
  a.a *= (1. - .9 * smoothstep(.0, .3, textureLod(uWords, at, 5.).r)) * smoothstep(0., 110., uView.y - p.y);
  if (uView.x < uView.y) a.a *= 1. - smoothstep(uRows.x - 90., uRows.x + 10., s.y);
  float word = textureLod(uWords, at, 0.).r;
  float thick = row(s.y) == uHere ? 0. : uThick[row(s.y)];
  if (row(p.y) == uHere) firm = textureLod(uWords, p / uView, 0.).r;
  whole = smoothstep(.95, 1.1, thick) * word;
  cover = word;
  return vec4(mix(a.rgb, plain(), word), mix(a.a, thick, word));
}`;

export function initMenu() {
  const html = document.documentElement;
  const menu = document.getElementById('menu');
  const btn = document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
  const canvas = menu?.querySelector<HTMLCanvasElement>('[data-menu-canvas]');
  if (!menu || !btn || !canvas) return;
  const label = btn.querySelector<HTMLElement>('[data-menu-label]');
  const links = [...menu.querySelectorAll<HTMLAnchorElement>('[data-menu-link]')];
  const here = links.findIndex((a) => a.hasAttribute('aria-current'));
  const shows = links.map((a) => JSON.parse(a.dataset.menuLink!) as { src: string; at: [number, number, number] });
  const fades = menu.querySelectorAll<HTMLElement>('[data-menu-fade]');
  const outside = [document.getElementById('main'), document.querySelector<HTMLElement>('.ftr')];
  let open = false;

  /** the middle of the menu button, and how far it is from there to the furthest corner */
  const from = () => {
    const r = (btn.querySelector('.hdr__bars') ?? btn).getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return { x, y, far: Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) };
  };

  /* ---------- drawn in rings ---------- */
  let stage: Engraving | undefined; // ready to be drawn
  let begun = false; // measured, painted and drawn once
  let album: ReturnType<typeof hang> | undefined;
  let words: WebGLTexture;
  const thick = new Float32Array(links.length).fill(THICK.rest);
  let on = -1; // the link the pointer is on
  let want = { i: -1, x: 0, y: 0 }; // the picture to be shown, and where its swell is to start
  let whole = 1e6; // how far out the swell is once the sheet is all there

  const place = (i: number, w: number, h: number): Box => {
    const [fx, fy, size] = shows[i].at;
    const { vw, vh } = stage!;
    const tall = vw < vh;
    const high = (tall ? Math.min(vh * 0.25, vw * 0.54) : Math.min(vh * 0.5, vw * 0.36)) * size, wide = (high * w) / h;
    return [vw * (tall ? 0.5 : 0.735) - wide * fx, vh * (tall ? 0.275 : 0.47) - high * fy, wide, high];
  };
  const paint = ({ gl, vw, vh }: Engraving) => {
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(c.width / vw, c.height / vh);
    ctx.fillStyle = '#fff';
    const tops = links.map((a) => {
      const r = a.querySelector('[data-menu-word]')!.getBoundingClientRect();
      if (r.height) setLine(ctx, (a.querySelector('[data-menu-word]')!.textContent || '').toUpperCase(), r.left, r.top, r.width, r.height);
      return a.getBoundingClientRect().top;
    });
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, words);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return tops;
  };
  /** "@", in the site's type and the three plates. */
  const sign = (text: string) => {
    const c = document.createElement('canvas');
    c.width = c.height = 900;
    const ctx = c.getContext('2d')!;
    ctx.fillRect(0, 0, 900, 900);
    ctx.globalCompositeOperation = 'screen';
    ctx.font = "900 620px 'Mona Sans Variable', sans-serif";
    ctx.textAlign = 'center';
    const m = ctx.measureText(text);
    const y = 450 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ['#19d3e0', '#ffcc4d', '#ff7ac2'].forEach((plate, i) => {
      ctx.fillStyle = plate;
      ctx.fillText(text, 450 + (i - 1) * 22, y);
    });
    return c;
  };

  /** Readies it, once: the first sign that it will be needed is enough. */
  let ready: Promise<void> | undefined;
  const prepare = () => (ready ??= reduced ? Promise.resolve() : make());
  const make = async () => {
    await fontsReady();
    const e = await engrave(
      menu,
      canvas,
      {
        tone: TONE,
        uniforms: [...PICTURE_UNIFORMS, 'uWords', 'uRows', 'uThick', 'uHere'],
        clear: [70, 170],
        fade: [0, 120],
        still: true,
        sheet: true,
        fresh({ gl, at, texture }) {
          words = texture(1);
          gl.uniform1i(at('uWords'), 1);
          gl.uniform1i(at('uHere'), here);
          gl.uniform1f(at('uFrame'), 0.2);
          album?.fresh();
        },
        size(e) {
          e.mid = from();
          const tops = paint(e);
          e.gl.uniform2f(e.at('uRows'), tops[0], Math.max(1, tops[1] - tops[0]));
          album?.size();
        },
        frame(e, dt) {
          const k = 1 - Math.exp(-9 * dt);
          links.forEach((_, i) => (thick[i] += ((on < 0 ? THICK.rest : on === i ? THICK.lit : THICK.dim) - thick[i]) * k));
          // the picture that is wanted comes in, once there is room for a swell
          const { i, x, y } = want;
          if (i >= 0 && i !== album!.a && e.state.drawn > whole && e.state.gone < 0 && album!.has(i)) album!.bring(i, x, y, undefined, BRING);
        },
        draw(e) {
          e.gl.uniform1fv(e.at('uThick'), thick);
          album!.draw();
        },
      },
      () => {
        stage = undefined;
        menu.classList.remove('is-live');
      },
    );
    if (!e) return;
    album = hang(e, shows.map((s) => ({ src: s.src, img: s.src.length < 3 ? sign(s.src) : undefined })), place);
    album.a = -1;
    stage = e;
  };
  /** What takes a while the first time (a tenth of a second to measure it and to paint its letters, and
   * twice as long again until the graphics card knows the shader, which it only looks at once something is
   * drawn with it), done unseen: then it opens as evenly as it does the second time. */
  const begin = () => {
    if (!stage || begun) return;
    begun = true;
    const { hidden } = menu;
    menu.hidden = false;
    stage.start();
    stage.draw();
    stage.gl.flush();
    menu.hidden = hidden;
  };
  btn.addEventListener('touchstart', () => prepare().then(begin), { passive: true });
  for (const type of ['pointerenter', 'touchstart', 'focus']) btn.addEventListener(type, () => prepare().then(() => album?.load(0)), { passive: true });
  // else once the page has opened and settled down (it holds the page up for a moment), and what holds it up
  // for longer once nobody moves anything
  const resting = (then: () => void) => {
    const signs = ['pointermove', 'pointerdown', 'touchmove', 'wheel', 'scroll', 'keydown'];
    let calm = 0;
    const again = () => {
      clearTimeout(calm);
      calm = window.setTimeout(() => {
        signs.forEach((sign) => removeEventListener(sign, again));
        then();
      }, REST);
    };
    signs.forEach((sign) => addEventListener(sign, again, { passive: true }));
    again();
  };
  const ahead = () => prepare().then(() => stage && resting(begin));
  onceOpen(() => setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(ahead) : ahead()), 3000));

  /** The pointer is on a link (-1: on none). */
  const pick = (i: number, x?: number, y?: number) => {
    on = i;
    if (i < 0) return;
    const r = links[i].getBoundingClientRect();
    want = { i, x: x ?? r.left + r.width / 2, y: y ?? r.top + r.height / 2 };
    album?.load(i);
  };
  links.forEach((a, i) => {
    a.addEventListener('pointerenter', (ev) => ev.pointerType === 'mouse' && pick(i, ev.clientX, ev.clientY));
    a.addEventListener('pointerleave', () => on === i && pick(-1));
    a.addEventListener('focus', () => a.matches(':focus-visible') && pick(i));
    a.addEventListener('blur', () => on === i && pick(-1));
    a.addEventListener('click', (ev) => {
      on = i;
      if (ev.metaKey || ev.ctrlKey || a.pathname !== location.pathname || location.search) return;
      // already there
      ev.preventDefault();
      set(false);
      scrollTo(0, 0);
    });
  });

  /* ---------- open and close ---------- */
  const circle = (r: number) => {
    const { x, y } = from();
    return `circle(${r}px at ${x}px ${y}px)`;
  };
  const show = () => {
    menu.hidden = false;
    menu.classList.remove('is-going');
    on = -1;
    const covers = () => html.classList.add('menu-covers'); // (nothing else is drawn meanwhile)
    if (reduced) return covers();
    const { x, y, far } = from();
    gsap.killTweensOf(menu);
    gsap.set(fades, { autoAlpha: 0 });
    const lastRow = (delay: number) => gsap.fromTo(fades, { autoAlpha: 0, y: 14, ...UNSNAP.from }, { autoAlpha: 1, y: 0, ...UNSNAP.to, duration: 0.9, delay, ease: 'expo.out' });
    if (!stage) {
      menu.classList.remove('is-live');
      lastRow(0.5);
      gsap.fromTo(menu, { clipPath: circle(0) }, {
        clipPath: circle(far),
        duration: 0.85,
        ease: 'power3.inOut',
        onComplete: () => {
          gsap.set(menu, { clearProps: 'clipPath' });
          covers();
        },
      });
      return;
    }
    const { state } = stage, first = !begun;
    menu.classList.add('is-live');
    gsap.set(menu, { clearProps: 'clipPath' });
    begin();
    gsap.killTweensOf(state);
    Object.assign(state, { drawn: 0, gone: -1 });
    const long = swell(innerWidth, innerHeight), goal = far + long * STILL;
    whole = far + long * 1.4;
    const setsOut = () => {
      if (!open || !stage) return;
      stage.open(() => open && covers(), { delay: 0, time: OPEN });
      stage.draw();
      // the last row comes once the sheet has got to it: the far corner, on the back of the swell
      lastRow(reaches(far + long * 0.4, goal, OPEN));
    };
    // (where nothing could be done ahead: once a first frame of it has been shown, or the swell would be well
    // on its way before any of it is seen)
    if (first) requestAnimationFrame(() => requestAnimationFrame(setsOut));
    else setsOut();
    // a picture from the start, the first one; if it is not there yet, a swell from the button brings it in
    if (album!.has(0)) album!.a = 0;
    want = { i: 0, x, y };
    album!.load(0).then(finePointer ? album!.loadAll : undefined);
  };
  const hide = (instant: boolean) => {
    html.classList.remove('menu-covers');
    const gone = () => {
      menu.hidden = true;
      menu.classList.remove('is-going');
    };
    if (reduced || instant || menu.hidden) {
      if (stage) gsap.killTweensOf(stage.state);
      gsap.killTweensOf(menu);
      return gone();
    }
    menu.classList.add('is-going');
    gsap.to(fades, { autoAlpha: 0, duration: 0.2, overwrite: true });
    if (menu.classList.contains('is-live') && stage) return stage.leave(gone, CLOSE);
    gsap.fromTo(menu, { clipPath: circle(from().far) }, { clipPath: circle(0), duration: 0.6, ease: 'power3.inOut', overwrite: true, onComplete: gone });
  };

  let asked = 0; // how often it has been, before it was ready
  const set = (state: boolean, instant = false) => {
    if (state === open) return;
    open = state;
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    html.classList.toggle('menu-open', open);
    if (label) label.textContent = open ? 'Cl0s3' : 'Menu';
    outside.forEach((n) => n && (n.inert = open));
    lockScroll(open);
    if (!open) return hide(instant);
    const opens = () => {
      show();
      links[0]?.focus({ preventScroll: true });
    };
    if (stage || reduced) return opens();
    const turn = ++asked;
    Promise.race([prepare(), new Promise((done) => setTimeout(done, WAIT))]).then(() => open && turn === asked && opens());
  };
  btn.addEventListener('click', () => set(!open));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && open) {
      set(false);
      btn.focus({ preventScroll: true });
    }
  });
  // coming back with the browser's back button must not land on an open menu
  addEventListener('pageshow', (e) => {
    if (e.persisted) set(false, true);
  });
}
