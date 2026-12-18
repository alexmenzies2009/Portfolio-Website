// The work page's grid: the covers as strips, the way the home page shows the work (strips.ts). Those of a
// row stand side by side, all of one width, dark and grey, and come up from the bottom one after another (on a
// phone too, as there). Once the row is in view they open, again one after another: each swells into its
// colour, then settles in its own width, and its name comes with it. A row that goes out of view turns dark
// and grey again, so that what is in colour is what one is looking at. The pointer opens the strip it is on;
// all the others go grey, in its row and in the rest, and a ring runs out through it, as on the site's other
// pictures.
//
// How it works: one canvas draws them all (bands.ts). It is somewhat higher than the screen and lies in the
// list, so it scrolls along by itself; when the screen is about to leave it behind, it is moved on. The real
// links lie over it and move along with their strips (only transforms). Nothing runs while nothing moves, and
// only the pictures near the screen are kept, of the others a small copy. Without WebGL or JavaScript, or with
// reduced motion, the covers are simply there, in colour.
import { gsap, lenis, reduced, finePointer } from './motion';
import { makeBands, warm, swing, pluck, type Bands, type Part, type Str } from './bands';
import { onceOpen, passes } from './opening';

/** the springs: one that swells (as in strips.ts), one that finds its own width */
const OPEN = { k: 70, c: 13.5 };
const OWN = { k: 34, c: 8.8 };
/** how much wider the one under the pointer gets, before they share out the row */
const MORE = 0.5;
/** from one strip to the next as they come up, and as they open; from one row to the next, where several do at
 * once; how long one stays swollen; how long after it has started to come up one can open (seconds) */
const TURN = { up: 0.1, open: 0.16, row: 0.14, swell: 0.3, rest: 0.5 };
/** what counts as in view: how much of the screen does not, at the top and at the bottom (on a phone, else) */
const VIEW = { phone: [0.1, 0.14], else: [0.06, 0.18] };
/** how high the canvas is, in screens (a finger scrolls ahead of the script), and how far it goes past the list's
 * sides (px: a string can swing that far) */
const HIGH = { mouse: 1.6, touch: 1.8 }, PAST = 16;
/** how crisp they are drawn (bands.ts): small print on a cover is to be read; and at the most so many of the
 * screen's own pixels for one of the page */
const CRISP = 0.6, FINE = 3;
/** how near the screen (in screens) a picture is fetched, how many are kept (on a phone, else), how many are
 * fetched at a time */
const NEAR = 0.9, KEPT = { phone: 16, else: 22 }, AT_ONCE = 3;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

type Pic = {
  el: HTMLElement;
  frame: HTMLElement;
  cap: HTMLElement | null;
  /** what keeps to its right side */
  end: HTMLElement | null;
  /** which of the canvas's pictures it is; where it lies in the list, and how wide it is */
  i: number;
  x: number;
  w: number;
  /** how far it has come up (0 to 1), how far it has found its own width, how far it has swollen, how far it is in
   * colour; how fast that goes */
  rise: number;
  own: number;
  ownV: number;
  open: number;
  openV: number;
  colour: number;
  /** how long until it comes up; until it opens (-1: it is not to); how much longer it stays swollen then */
  wait: number;
  turn: number;
  hold: number;
  /** it has set out; it has opened once; it is in colour */
  up: boolean;
  opened: boolean;
  lit: boolean;
};
type Row = {
  pics: Pic[];
  strings: Str[];
  x: number;
  w: number;
  top: number;
  h: number;
  /** not to be seen (yet) */
  folded: boolean;
  /** it is in view */
  near: boolean;
  /** the strip the pointer is on (-1: none) */
  on: number;
  moving: boolean;
};

export function drawCovers(list: HTMLElement) {
  const items = [...list.querySelectorAll<HTMLElement>('[data-item]')];
  let rows: Row[] = [];
  let on = false;
  /** the row the pointer (or the keyboard) is on: all but that one strip are grey then */
  let pointed: Row | null = null;

  /* ---------- the canvas ---------- */
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', top: '0', left: '0', pointerEvents: 'none' });
  let made: Bands | null = null;
  let able = !reduced && 'WebGL2RenderingContext' in window;
  const ready = !able
    ? Promise.resolve()
    : warm(canvas).then(() => {
        made = makeBands(canvas, items.map((el) => el.querySelector('img')), () => wake());
        made?.restored(() => on && measure(false));
        if (made) return;
        able = false;
        stop();
      });

  /* ---------- where everything lies ---------- */
  let gap = 20; // between two strips
  let narrow = false; // a phone's screen
  let vh = 1; // how high the screen is
  let top = 0, high = 1; // where on the page the list starts, how far down it there are pictures
  let wide = 1, tall = 1; // the canvas,
  let past = PAST, Y = 0; // how far it goes past the list's left side, and how far down the list it lies
  const sharp = () => Math.min(devicePixelRatio || 1, FINE);
  /** (the screen's own pixels: between two of them the pictures would be blurred) */
  const snap = (v: number) => Math.round(v * sharp()) / sharp();
  const scroll = () => (lenis ? lenis.scroll : scrollY);

  const bare = (p: Pic) => [p.frame, p.cap, p.end].forEach((el) => el?.style.removeProperty('transform'));
  /** What the stylesheet has to know: it is not there (`is-away`), it has not opened yet, it is grey, the pointer is
   * on it or on one beside it. */
  const CLASSES = ['is-away', 'is-folded', 'is-shut', 'is-on', 'is-back'];
  const mark = (row: Row) =>
    row.pics.forEach((p, i) => {
      const { classList } = p.el;
      classList.toggle('is-away', row.folded);
      classList.toggle('is-folded', row.folded || !p.opened);
      classList.toggle('is-shut', !p.lit);
      classList.toggle('is-on', i === row.on);
      classList.toggle('is-back', row.on >= 0 && i !== row.on);
    });

  /** Finds the rows. Those that are there already stay as they are (`folded`: none is, until it is seen). */
  const measure = (folded: boolean) => {
    watch.disconnect();
    view?.disconnect();
    const was = new Map(folded ? [] : rows.flatMap((row) => (row.folded ? [] : row.pics.map((p) => [p.el, { near: row.near, opened: p.opened }] as const))));
    rows.forEach((row) => row.pics.forEach(bare));
    rows = [];
    pointed = null;
    if (!on || !made) return;
    const box = list.getBoundingClientRect();
    top = box.top + scrollY;
    vh = innerHeight;
    narrow = box.width < 700;
    gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    let y = -1e9;
    items.forEach((el, i) => {
      const frame = el.querySelector<HTMLElement>('[data-stretch-frame]');
      const r = !el.hidden && frame?.getBoundingClientRect();
      if (!frame || !r || !r.width) return;
      if (Math.abs(r.top - y) > 4) {
        y = r.top;
        rows.push({ pics: [], strings: [], x: r.left - box.left, w: 0, top: y - box.top, h: r.height, folded: true, near: false, on: -1, moving: false });
      }
      const row = rows[rows.length - 1];
      const x = r.left - box.left;
      row.w = x + r.width - row.x;
      row.pics.push({ el, frame, cap: el.querySelector<HTMLElement>('[data-stretch-cap]'), end: el.querySelector<HTMLElement>('[data-stretch-end]'), i, x, w: r.width, rise: 0, own: 0, ownV: 0, open: 0, openV: 0, colour: 0, wait: 0, turn: -1, hold: 0, up: false, opened: false, lit: false });
    });
    high = Math.max(1, ...rows.map((row) => row.top + row.h));

    past = box.left - snap(box.left - PAST);
    wide = snap(box.width + past + PAST);
    tall = Math.max(1, snap(Math.min(high + 1, vh * (finePointer ? HIGH.mouse : HIGH.touch))));
    Object.assign(canvas.style, { width: `${wide}px`, height: `${tall}px` });
    made.size(wide, tall, { gap, round: clamp(6 + innerWidth * 0.007, 10, 20), most: clamp(box.width * 0.045, 10, 56), crisp: CRISP, fine: FINE });

    const [above, below] = narrow ? VIEW.phone : VIEW.else;
    view = new IntersectionObserver(inView, { rootMargin: `${-above * 100}% 0px ${-below * 100}% 0px`, threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6] });
    for (const row of rows) {
      // (others may lie in this row now: they all do as the ones that were the furthest)
      const before = row.pics.flatMap((p) => was.get(p.el) ?? []);
      row.folded = !before.length;
      row.near = before.some((b) => b.near);
      const opened = row.near || before.some((b) => b.opened);
      row.strings = [...row.pics, null].map(() => ({ x: 0, was: 0, pull: 0, v: 0, at: 0.5 }));
      row.pics.forEach((p) => Object.assign(p, { up: !row.folded, opened, lit: row.near }));
      rest(row);
      mark(row);
      view.observe(row.pics[0].el);
      if (row.folded) watch.observe(row.pics[0].el);
    }
    reach(1, true);
    fetchNear();
    draw();
  };

  /** Moves the canvas on, if the screen is about to leave it behind (`by`: which way it goes). Says whether it did. */
  const reach = (by: number, anyway = false) => {
    const y = scroll() - top, spare = tall - vh, ahead = Math.max(0, spare) * 0.2;
    const from = clamp(y - (by < 0 ? ahead : 0), 0, high), to = clamp(y + vh + (by < 0 ? 0 : ahead), 0, high);
    if (!anyway && from >= Y && to <= Y + tall) return false;
    const next = snap(top + clamp(y - spare * (by < 0 ? 0.75 : 0.25), 0, Math.max(0, high - tall))) - top;
    if (!anyway && Math.abs(next - Y) < 1) return false;
    made?.moved(Y - next);
    Y = next;
    canvas.style.transform = `translate3d(${(-past).toFixed(3)}px,${Y.toFixed(3)}px,0)`;
    return true;
  };

  /* ---------- pictures ---------- */
  const coming = new Set<number>(), failed = new Set<number>();
  /** Fetches those near the screen, the nearest first, and lets go of the furthest (but for a small copy). */
  const fetchNear = () => {
    if (!made || !on) return;
    const { bands, dpr } = made, y = scroll() - top;
    const whole = (i: number) => bands[i].tex && !bands[i].rough;
    const far = bands.map(() => Infinity);
    const want: { i: number; w: number }[] = [];
    for (const row of rows) {
      const off = Math.max(0, row.top - y - vh, y - row.top - row.h) / vh;
      for (const p of row.pics) {
        far[p.i] = off;
        if (off <= NEAR && !whole(p.i) && !coming.has(p.i) && !failed.has(p.i)) want.push({ i: p.i, w: Math.max(p.w, row.h * bands[p.i].ratio) });
      }
    }
    const held = bands.flatMap((_, i) => (whole(i) ? [i] : [])).sort((a, b) => far[b] - far[a]);
    while (held.length > (narrow ? KEPT.phone : KEPT.else) && far[held[0]] > NEAR) made.drop(held.shift()!);
    want.sort((a, b) => far[a.i] - far[b.i]);
    for (const { i, w } of want.slice(0, AT_ONCE - coming.size)) {
      coming.add(i);
      made
        .load(i, w * 1.15 * dpr)
        .catch(() => failed.add(i))
        .finally(() => {
          coming.delete(i);
          fetchNear();
        });
    }
  };

  /* ---------- how it lies at the moment ---------- */
  const widths: number[] = [];
  /** Shares a row out: all of one width at first, each in its own once it has opened. */
  const lay = (row: Row) => {
    const { pics, strings } = row;
    const room = row.w - gap * (pics.length - 1), even = room / pics.length;
    let all = 0;
    pics.forEach((p, k) => (all += widths[k] = (even + (p.w - even) * p.own) * (1 + MORE * p.open)));
    let x = row.x + past - gap / 2;
    strings[0].x = x;
    pics.forEach((p, k) => (strings[k + 1].x = x += (widths[k] * room) / all + gap));
  };
  /** What lies over a strip (what can be clicked, and what is said under it) moves along with it. */
  const place = (row: Row) => {
    row.pics.forEach((p, k) => {
      const l = row.strings[k].x + gap / 2 - past, w = Math.max(0, row.strings[k + 1].x - gap / 2 - past - l);
      const move = `translate3d(${(l - p.x).toFixed(2)}px,0,0)`;
      p.frame.style.transform = `${move} scaleX(${(w / p.w).toFixed(4)})`;
      if (p.cap) p.cap.style.transform = move;
      if (p.end) p.end.style.transform = `translate3d(${(w - p.w).toFixed(2)}px,0,0)`;
    });
  };
  const draw = () => {
    if (!made) return;
    const parts: Part[] = [];
    for (const { pics, strings, top: t, h, folded, moving } of rows) {
      const y = t - Y;
      if (y > tall || y + h < 0 || (folded && !moving)) continue;
      pics.forEach((p, k) => {
        if (p.rise < 0.003) return;
        const a = strings[k], b = strings[k + 1], w = b.x - a.x - gap, band = made!.bands[p.i];
        // the picture fills its frame; in a strip that is wider it is larger, and a bit closer up until that opens
        const size = Math.max(p.w, h * band.ratio) * (Math.max(1, w / p.w) * (1 + 0.02 * p.open) + 0.16 * (1 - Math.min(1, p.own)));
        band.from = y + h * (1 - p.rise);
        band.to = y + h;
        band.x = (a.x + b.x) / 2;
        band.y = y + h / 2;
        band.w = size;
        band.h = size / band.ratio;
        band.colour = p.colour;
        band.shade = 0.4 * (1 - p.colour);
        band.rush = clamp(p.openV * 0.0012, -0.006, 0.006);
        parts.push([p.i, a, b]);
      });
    }
    made.draw(parts);
  };

  /* ---------- every frame, while something moves ---------- */
  /** A strip comes up, and opens when it is its turn. Says whether it still moves. */
  const step = (row: Row, p: Pic, k: number, dt: number) => {
    if (row.folded) {
      // (it goes the way it came)
      p.rise *= Math.exp(-13 * dt);
      return p.rise > 0.003;
    }
    if (p.wait > 0 && (p.wait -= dt) > 0) return true;
    if (!p.up) {
      p.up = true;
      if (k) row.strings[k].v += (k % 2 ? 1 : -1) * 5 * made!.most; // (the string it stands at is plucked)
    }
    if (p.turn >= 0 && (p.turn -= dt) < 0) {
      p.opened = p.lit = true;
      p.hold = TURN.swell;
      mark(row);
    }
    p.hold = Math.max(0, p.hold - dt);
    const open = k === row.on || (p.hold > 0 && row.on < 0) ? 1 : 0, own = p.opened ? 1 : 0, colour = hue(row, p, k);
    p.rise += (1 - p.rise) * (1 - Math.exp(-6.3 * dt));
    p.ownV += ((own - p.own) * OWN.k - p.ownV * OWN.c) * dt;
    p.own += p.ownV * dt;
    p.openV += ((open - p.open) * OPEN.k - p.openV * OPEN.c) * dt;
    p.open += p.openV * dt;
    p.colour += (colour - p.colour) * (1 - Math.exp(-8 * dt));
    return p.turn >= 0 || p.hold > 0 || p.rise < 0.999 || Math.abs(own - p.own) > 0.0006 || Math.abs(p.ownV) > 0.004 || Math.abs(open - p.open) > 0.0006 || Math.abs(p.openV) > 0.004 || Math.abs(colour - p.colour) > 0.004;
  };
  /** Whether a strip is to be in colour: the one the pointer is on, else those of the rows in view. */
  const hue = (row: Row, p: Pic, k: number) => (pointed ? Number(row === pointed && k === row.on) : Number(p.lit));
  /** It lies the way it is to: exactly there. */
  const rest = (row: Row) => {
    row.moving = false;
    row.pics.forEach((p, k) => {
      Object.assign(p, { rise: row.folded ? 0 : 1, own: p.opened ? 1 : 0, ownV: 0, open: k === row.on ? 1 : 0, openV: 0, colour: hue(row, p, k) });
    });
    lay(row);
    row.strings.forEach((s) => Object.assign(s, { was: s.x, pull: 0, v: 0 }));
    // (the way it was laid out, if none is swollen: then nothing need be moved)
    if (row.folded || (row.on < 0 && row.pics[0].opened)) row.pics.forEach(bare);
    else place(row);
  };
  let running = false;
  const tick = (_: number, ms: number) => {
    if (!made) return;
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240)), q = dt / steps;
    let busy = made.swing(dt);
    for (const row of rows) {
      if (!row.moving) continue;
      for (let n = 0; n < steps; n++) {
        row.moving = false;
        row.pics.forEach((p, k) => (row.moving = step(row, p, k, q) || row.moving));
        lay(row);
        row.moving = swing(row.strings, q) || row.moving;
      }
      if (row.moving) place(row);
      else rest(row);
      busy ||= row.moving;
    }
    made.bands.forEach((b) => {
      if (!b.tex || b.lit >= 1) return;
      b.lit = Math.min(1, b.lit + dt / 0.6);
      busy = true;
    });
    draw();
    if (busy) return;
    running = false;
    gsap.ticker.remove(tick);
  };
  const wake = (row?: Row) => {
    if (row) row.moving = true;
    if (running || !on) return;
    running = true;
    gsap.ticker.add(tick);
  };

  /* ---------- coming up, opening, going grey ---------- */
  /** A row is in view now, or no longer: its strips open one after another, once they have come up. */
  const light = (row: Row, near: boolean, after = 0) => {
    row.near = near;
    if (row.folded) return;
    if (near) after = Math.max(after, ...row.pics.map((p) => (p.rise < 0.95 ? p.wait + TURN.rest * (1 - p.rise) : 0)));
    row.pics.forEach((p, k) => {
      p.turn = near ? after + k * TURN.open : -1;
      if (!near) Object.assign(p, { hold: 0, lit: false });
    });
    mark(row);
    wake(row);
  };
  const comeUp = (row: Row, after: number) => {
    if (!row.folded) return;
    const line = row.pics.map((p) => passes(p.el)); // (the one a page opens with goes past it first)
    row.folded = false;
    row.pics.forEach((p, k) => (p.wait = line[k] + after + k * TURN.up));
    if (row.near) return light(row, true);
    mark(row); // (from here on it can be pointed at and clicked, even before it is in view)
    wake(row);
  };
  const watch = new IntersectionObserver(
    (entries) => {
      let turn = 0; // (rows that come at the same time)
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        watch.unobserve(e.target);
        const row = rows.find((r) => r.pics[0].el === e.target), after = turn++ * TURN.row;
        if (row) onceOpen(() => rows.includes(row) && comeUp(row, after));
      });
    },
    { rootMargin: '0px 0px -9% 0px' },
  );
  let view: IntersectionObserver | undefined;
  const inView = (entries: IntersectionObserverEntry[]) => {
    let turn = 0;
    entries.forEach((e) => {
      const row = rows.find((r) => r.pics[0].el === e.target);
      if (!row) return;
      // (it is once half of it is there, and no longer a bit later than that)
      const part = e.intersectionRect.height / Math.max(1, Math.min(e.boundingClientRect.height, e.rootBounds?.height ?? 1e9));
      const near = part > (row.near ? 0.29 : 0.49);
      if (near !== row.near) light(row, near, near ? turn++ * TURN.row : 0);
    });
  };

  /* ---------- scrolling ---------- */
  let last = -1, fetchedAt = 0;
  const follow = () => {
    if (!on || !made) return;
    const y = scroll();
    if (y === last) return;
    if (reach(y - last)) draw();
    last = y;
    if (Math.abs(y - fetchedAt) < vh * 0.15) return;
    fetchedAt = y;
    fetchNear();
  };
  let following = false;
  const listen = () => {
    if (following) return;
    following = true;
    if (lenis) lenis.on('scroll', follow);
    else addEventListener('scroll', follow, { passive: true });
  };
  let width = 0;
  new ResizeObserver(() => {
    if (!on || Math.abs(list.clientWidth - width) < 1) return;
    width = list.clientWidth;
    measure(false);
  }).observe(list);
  addEventListener('resize', () => {
    // (a phone's address bar that comes and goes is not worth a new canvas)
    if (!on || !made || (!finePointer && Math.abs(innerHeight - vh) < 160)) return;
    if (innerHeight !== vh) measure(false);
    else top = list.getBoundingClientRect().top + scrollY;
  });

  /* ---------- the pointer, the keyboard ---------- */
  const find = (item: Element | null | undefined) => {
    for (const row of rows) {
      const k = row.pics.findIndex((p) => p.el === item);
      if (k >= 0) return { row, k };
    }
    return null;
  };
  const open = (item: Element | null | undefined) => {
    const hit = find(item), was = pointed;
    pointed = hit?.row ?? null;
    rows.forEach((row) => {
      const k = row === hit?.row ? hit.k : -1;
      // (as the pointer comes onto them or leaves them, the rows in view change colour as well)
      if (row.on === k && (!was === !pointed || !row.near)) return;
      row.on = k;
      mark(row);
      wake(row);
    });
    return hit;
  };
  if (finePointer) {
    // (not while the page is scrolled under it)
    const scrolling = () => Math.abs(lenis?.velocity ?? 0) > 2;
    const at = { x: 0, y: 0 };
    let under: Element | null | undefined;
    let waiting = 0, ringing = 0;
    const look = () => {
      clearTimeout(waiting);
      if (scrolling()) return void (waiting = window.setTimeout(look, 90));
      const hit = open(under);
      if (!hit) return;
      clearTimeout(ringing);
      ringing = window.setTimeout(() => {
        const { row, k } = hit, box = list.getBoundingClientRect();
        if (!made || row.on !== k || !rows.includes(row)) return;
        made.ring(row.pics[k].i, at.x - box.left + past, at.y - box.top - Y);
        wake();
      }, 70);
    };
    let from = -1; // where along the rows the pointer was
    list.addEventListener('pointerover', (e) => {
      if (!on || e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
      Object.assign(at, { x: e.clientX, y: e.clientY });
      const now = e.target.closest('[data-stretch-frame], [data-stretch-cap]')?.closest('[data-item]');
      if (now === under && now) return;
      under = now;
      // (on its way over the gap between two strips it is on neither, for a moment)
      clearTimeout(waiting);
      if (now) look();
      else waiting = window.setTimeout(look, 110);
    });
    list.addEventListener('pointerleave', () => {
      under = null;
      from = -1;
      if (on) look();
    });
    list.addEventListener('pointermove', (e) => {
      if (!on || !made || e.pointerType !== 'mouse') return;
      Object.assign(at, { x: e.clientX, y: e.clientY });
      const box = list.getBoundingClientRect();
      const x = e.clientX - box.left + past, y = e.clientY - box.top;
      const row = rows.find((r) => y > r.top && y < r.top + r.h);
      if (from >= 0 && row && !row.folded && pluck(row.strings, from, x, (y - row.top) / row.h, made.most)) wake(row);
      from = x;
    });
  }
  list.addEventListener('focusin', (e) => {
    if (on && e.target instanceof Element && e.target.matches(':focus-visible')) open(e.target.closest('[data-item]'));
  });
  list.addEventListener('focusout', () => on && open(null));

  function stop() {
    on = false;
    measure(false);
    if (running) gsap.ticker.remove(tick);
    running = false;
    canvas.remove();
    list.classList.remove('is-drawn');
    items.forEach((el) => el.classList.remove(...CLASSES));
  }
  return {
    /** From here on they are drawn (not there at first: they come up as they are seen). */
    start() {
      if (!able) return;
      on = true;
      list.classList.add('is-drawn');
      items.forEach((el) => el.classList.add('is-away', 'is-folded'));
      list.prepend(canvas);
      width = list.clientWidth;
      failed.clear();
      listen();
      if (made) measure(true);
      else ready.then(() => on && measure(true));
    },
    stop,
    /** All of them go, the way they came. */
    leave() {
      pointed = null;
      rows.forEach((row) => {
        if (row.folded) return;
        row.folded = true;
        row.on = -1;
        mark(row);
        wake(row);
      });
    },
  };
}
