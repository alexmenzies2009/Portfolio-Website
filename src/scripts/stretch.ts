// Pictures that stretch, like the strips of the home page's work section (strips.ts), but with elements of the
// page instead of a canvas.
//
// `stretch` (rows): pictures in rows of one height. They come as spines, thin and grey like books on a
// shelf, here and there along the row, and stretch out over all of it, in no particular order (or, `up`,
// each comes up from the bottom at its full width, grey, and takes its colour); the one under the pointer
// swells and its neighbours make room. The sides of a picture are strings: they lag
// behind as they move, swing to a stop, and give when the pointer crosses them. While a page opens they
// wait for the line that runs over it (opening.ts). The Playground's pieces and the services' projects (the
// work page's grid is drawn on a canvas: covers.ts).
//
// How it works: every picture keeps its place in the layout. What is seen of it is cut out of it
// (clip-path, along two bent sides) and moved along (transform). Once a row lies still the way it was
// laid out, all of that is taken off again; nothing runs while nothing moves.
import { gsap, lenis, reduced, finePointer } from './motion';
import { onceOpen, passes } from './opening';
import { wave } from './ripple';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** the springs: one that swells under the pointer (as in strips.ts), one that unfolds, and the sides */
const OPEN = { k: 70, c: 13.5 };
const UNFOLD = { k: 34, c: 8.8 };
const STRING = { k: 190, c: 5.5, lag: 0.045 };

export interface Options {
  /** how much wider the one under the pointer gets (0.5: half as wide again, before they share the row out) */
  more: number;
  /** how wide one is while it is folded up (px) */
  spine: number;
  /** what the pointer has to be on (a picture's element, or what is found in it) */
  hit?: string;
  /** they unfold by themselves, when they come into view; else when asked */
  seen: boolean;
  /** they lie here and there along the row while they are folded up, and unfold in no particular order;
   * else on its left, and one after the other */
  random: boolean;
  /** how long from one to the next (seconds) */
  stagger: number;
  /** a picture is a window onto more of it than it shows (the stylesheet makes it wider than its frame):
   * it does not grow along, there is just more of it to see */
  window: boolean;
  /** the spring it unfolds on */
  spring: { k: number; c: number };
  /** they come up from the bottom at their full width when they are seen, instead of unfolding (as the work
   * does on phones) */
  up: boolean;
}

type Pic = {
  el: HTMLElement;
  frame: HTMLElement;
  img: HTMLElement | null;
  cap: HTMLElement | null;
  /** what keeps to its right side */
  end: HTMLElement | null;
  /** where it lies in its row, and how wide it is */
  x: number;
  w: number;
  /** how far it has unfolded (0 to 1), how far up it has come, how far it has swollen; how fast that goes */
  out: number;
  outV: number;
  rise: number;
  open: number;
  openV: number;
  /** how long until it unfolds */
  wait: number;
  /** there is no room under it yet for what is said there */
  thin: boolean;
};
/** (where the picture on its left ends, and where the one on its right begins) */
type Side = { x: number; left: number; right: number; was: number; pull: number; v: number; at: number };
type Row = {
  pics: Pic[];
  sides: Side[];
  w: number;
  h: number;
  top: number;
  gap: number;
  /** folded up, it leaves room: how much of it is before its first picture, and after each */
  share: number[];
  folded: boolean;
  /** the picture the pointer is on (-1: none) */
  on: number;
  /** it is drawn by hand now */
  live: boolean;
  moving: boolean;
};

/** A path round a picture: its sides are bent (how far, and where along them the most). */
export function outline(w: number, h: number, from: number, l: number, lAt: number, r: number, rAt: number, round: number) {
  const c = Math.max(0, Math.min(round, w / 2, (h - from) / 2));
  const n = (v: number) => v.toFixed(1);
  const top = from + c, bottom = h - c;
  const bow = (x: number, pull: number, at: number, y0: number, y1: number) => {
    const y = y0 + (y1 - y0) * at;
    const to = x + pull, near = x + pull * 0.512;
    return `C${n(near)} ${n(y0 + (y - y0) * 0.326)} ${n(to)} ${n(y0 + (y - y0) * 0.638)} ${n(to)} ${n(y)}C${n(to)} ${n(y + (y1 - y) * 0.362)} ${n(near)} ${n(y + (y1 - y) * 0.674)} ${n(x)} ${n(y1)}`;
  };
  return (
    `M${n(c)} ${n(from)}H${n(w - c)}Q${n(w)} ${n(from)} ${n(w)} ${n(top)}` +
    bow(w, r, rAt, top, bottom) +
    `Q${n(w)} ${n(h)} ${n(w - c)} ${n(h)}H${n(c)}Q0 ${n(h)} 0 ${n(bottom)}` +
    bow(0, l, 1 - lAt, bottom, top) +
    `Q0 ${n(from)} ${n(c)} ${n(from)}Z`
  );
}

export function stretch(root: HTMLElement, options: Partial<Options> = {}) {
  const o: Options = { more: 0.5, spine: 14, seen: true, random: true, stagger: 0.085, window: false, spring: UNFOLD, up: false, ...options };
  let rows: Row[] = [];
  let round = 14;
  let on = false;

  /* ---------- where everything lies ---------- */
  const bare = (p: Pic) => {
    for (const [el, names] of [[p.frame, ['transform', 'clip-path', 'overflow', 'will-change']], [p.img, ['transform', 'will-change']], [p.cap, ['transform']], [p.end, ['transform']]] as const) {
      if (el) names.forEach((name) => el.style.removeProperty(name));
    }
    p.frame.classList.remove('is-back', 'is-spine');
    p.el.classList.remove('is-folded', 'is-thin');
    p.thin = false;
    if (p.img === wave.img) wave.canvas.style.removeProperty('transform');
  };
  const scatter = (n: number) => {
    const part = Array.from({ length: n + 1 }, (_, i) => (o.random ? 0.03 + Math.random() ** 2 : Number(i === n)));
    const all = part.reduce((sum, v) => sum + v, 0);
    return part.map((v) => v / all);
  };
  /** Finds the rows. They are the way they were laid out then; `folded`: folded up, until they are seen. */
  const measure = (folded: boolean) => {
    watch.disconnect();
    rows.forEach((row) => row.pics.forEach(bare));
    rows = [];
    if (!on) return;
    const all = [...root.children].filter((el): el is HTMLElement => el instanceof HTMLElement && !el.hidden && !el.matches('.strings'));
    const box = root.getBoundingClientRect();
    const found = all.flatMap((el) => {
      const frame = el.matches('[data-stretch-frame]') ? el : el.querySelector<HTMLElement>('[data-stretch-frame]');
      if (!frame) return [];
      const r = frame.getBoundingClientRect();
      return r.width ? [{ el, frame, x: r.left - box.left, w: r.width, top: r.top - box.top, h: r.height }] : [];
    });
    if (found[0]) round = parseFloat(getComputedStyle(found[0].frame).borderTopLeftRadius) || 0;
    let top = -1e9;
    for (const { el, frame, x, w, top: y, h } of found) {
      const start = Math.abs(y - top) > 4;
      if (start) rows.push({ pics: [], sides: [], w: 0, h, top: (top = y), gap: 0, share: [], folded, on: -1, live: false, moving: false });
      const row = rows[rows.length - 1];
      const last = row.pics[row.pics.length - 1];
      if (last) row.gap = x - last.x - last.w;
      row.pics.push({ el, frame, img: frame.querySelector<HTMLElement>('img, video'), cap: el.querySelector<HTMLElement>('[data-stretch-cap]'), end: el.querySelector<HTMLElement>('[data-stretch-end]'), x, w, out: folded && !o.up ? 0 : 1, outV: 0, rise: folded && o.seen ? (o.up ? 0 : 0.06) : 1, open: 0, openV: 0, wait: 0, thin: false });
    }
    rows.forEach((row) => {
      const first = row.pics[0], last = row.pics[row.pics.length - 1];
      row.w = last.x + last.w - first.x;
      row.share = scatter(row.pics.length);
      row.sides = [...row.pics, null].map(() => ({ x: 0, left: 0, right: 0, was: 0, pull: 0, v: 0, at: 0.5 }));
      lay(row);
      row.sides.forEach((s) => (s.was = s.x));
      if (!folded) return;
      row.pics.forEach((p) => p.el.classList.add('is-folded'));
      draw(row);
      if (o.seen) watch.observe(first.el);
    });
  };

  /* ---------- how it lies at the moment ---------- */
  const widths: number[] = [];
  /** Shares a row out between its pictures. */
  const lay = (row: Row) => {
    const { pics, gap } = row;
    const all = pics.reduce((sum, p) => sum + p.w, 0);
    const fit = all / pics.reduce((sum, p) => sum + p.w * (1 + o.more * p.open), 0);
    let total = gap * (pics.length - 1);
    pics.forEach((p, i) => {
      const full = p.w * (1 + o.more * p.open) * fit;
      widths[i] = o.spine + (full - o.spine) * p.out;
      total += widths[i];
    });
    // (springing past its full width, it would stick out of the page)
    if (total > row.w) {
      const less = (row.w - gap * (pics.length - 1)) / (total - gap * (pics.length - 1));
      pics.forEach((_, i) => (widths[i] *= less));
      total = row.w;
    }
    const free = row.w - total;
    let x = pics[0].x + free * row.share[0];
    row.sides[0].left = x;
    pics.forEach((_, i) => {
      const a = row.sides[i], b = row.sides[i + 1];
      a.right = x;
      a.x = (a.left + x) / 2;
      b.left = b.right = b.x = x + widths[i];
      x += widths[i] + gap + free * row.share[i + 1];
    });
  };
  const draw = (row: Row) => {
    const { pics, sides, h } = row;
    row.live = true;
    const most = clamp(row.w * 0.045, 8, 54);
    const bend = (s: Side) => most * Math.tanh(s.pull / most);
    pics.forEach((p, i) => {
      const a = sides[i], b = sides[i + 1];
      const w = Math.max(0, b.left - a.right);
      const move = a.right - p.x;
      // (one that is folded up to nothing has no sides to bend)
      const soft = Math.min(1, w / 12);
      p.frame.style.overflow = 'visible';
      p.frame.style.clipPath = `path("${outline(w, h, h * (1 - p.rise), bend(a) * soft, a.at, bend(b) * soft, b.at, round)}")`;
      p.frame.style.transform = `translate3d(${move.toFixed(2)}px,0,0)`;
      if (p.img) {
        p.img.style.transform = `translate3d(${((w - p.w) / 2).toFixed(2)}px,0,0) scale(${(Math.max(1, o.window ? 1 : w / p.w) * (1 + 0.02 * p.open) + 0.16 * (1 - Math.min(1, p.out))).toFixed(4)})`;
        if (p.img === wave.img) wave.canvas.style.transform = p.img.style.transform;
      }
      if (p.cap) {
        p.cap.style.transform = `translate3d(${move.toFixed(2)}px,0,0)`;
        const thin = p.out < 0.82;
        if (thin !== p.thin) p.el.classList.toggle('is-thin', (p.thin = thin));
      }
      if (p.end) p.end.style.transform = `translate3d(${(w - p.w).toFixed(2)}px,0,0)`;
    });
  };
  /** It lies the way it was laid out: nothing of that is needed any more. */
  const flat = (row: Row) => {
    row.live = false;
    row.pics.forEach(bare);
  };

  /* ---------- every frame, while something moves ---------- */
  const step = (row: Row, dt: number) => {
    let busy = false;
    row.pics.forEach((p, i) => {
      if (row.folded) p.wait = 0;
      else if (p.wait > 0) {
        p.wait -= dt;
        if (p.wait <= 0) p.el.classList.remove('is-folded');
        return void (busy = true);
      }
      const out = row.folded ? 0 : 1, open = i === row.on ? 1 : 0;
      if (!row.folded || !o.seen) p.rise += (1 - p.rise) * (1 - Math.exp(-(o.up ? 6.3 : 11) * dt));
      // (once it has come up)
      if (p.rise > 0.55 || row.folded) {
        p.outV += ((out - p.out) * o.spring.k - p.outV * o.spring.c) * dt;
        p.out += p.outV * dt;
        if (row.folded && p.out < 0) p.out = p.outV = 0;
      }
      p.openV += ((open - p.open) * OPEN.k - p.openV * OPEN.c) * dt;
      p.open += p.openV * dt;
      busy ||= Math.abs(out - p.out) > 0.0006 || Math.abs(p.outV) > 0.004 || Math.abs(open - p.open) > 0.0006 || Math.abs(p.openV) > 0.004 || (!row.folded && p.rise < 0.999);
    });
    lay(row);
    row.sides.forEach((s) => {
      const speed = (s.x - s.was) / dt;
      s.was = s.x;
      s.v += (-(s.pull + speed * STRING.lag) * STRING.k - s.v * STRING.c) * dt;
      s.pull += s.v * dt;
      busy ||= Math.abs(s.pull) > 0.12 || Math.abs(s.v) > 1.2;
    });
    return busy;
  };
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240));
    let any = false;
    for (const row of rows) {
      if (!row.moving) continue;
      let busy = false;
      for (let i = 0; i < steps; i++) busy = step(row, dt / steps);
      row.moving = busy;
      any ||= busy;
      if (busy) draw(row);
      else if (row.folded || row.on >= 0) draw(row);
      else flat(row);
    }
    if (any) return;
    running = false;
    gsap.ticker.remove(tick);
  };
  let running = false;
  const wake = (row: Row) => {
    row.moving = true;
    if (running) return;
    running = true;
    gsap.ticker.add(tick);
  };

  /* ---------- folding and unfolding ---------- */
  const unfold = (row: Row) => {
    if (!row.folded) return;
    row.folded = false;
    const line = row.pics.map((p) => passes(p.el)); // (the one a page opens with goes past it first)
    const order = row.pics.map((_, i) => ({ i, by: o.random ? Math.random() : i })).sort((a, b) => a.by - b.by);
    order.forEach(({ i }, turn) => {
      const p = row.pics[i];
      p.wait = line[i] + turn * o.stagger * (o.random ? 0.7 + 1.1 * Math.random() : 1);
      if (!p.wait) p.el.classList.remove('is-folded');
    });
    wake(row);
  };
  const fold = (row: Row) => {
    if (row.folded) return;
    row.folded = true;
    row.on = -1;
    row.pics.forEach((p) => {
      p.el.classList.add('is-folded');
      p.frame.classList.remove('is-back');
    });
    wake(row);
  };
  const watch = new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        watch.unobserve(e.target);
        const row = rows.find((r) => r.pics[0].el === e.target);
        if (row) onceOpen(() => rows.includes(row) && unfold(row));
      }),
    { rootMargin: '0px 0px -9% 0px' },
  );

  /* ---------- the pointer ---------- */
  const set = (row: Row, i: number) => {
    if (row.on === i || row.pics.length < 2 || row.folded) return;
    row.on = i;
    row.pics.forEach((p, k) => p.frame.classList.toggle('is-back', i >= 0 && k !== i));
    wake(row);
  };
  const find = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return null;
    for (const row of rows) {
      const i = row.pics.findIndex((p) => p.el.contains(target) && (!o.hit || !!target.closest(o.hit)));
      if (i >= 0) return { row, i };
    }
    return null;
  };
  const let_ = (except?: Row) => rows.forEach((row) => row !== except && set(row, -1));
  if (!reduced && finePointer) {
    // (not while the page is scrolled under it)
    const scrolling = () => Math.abs(lenis?.velocity ?? 0) > 2;
    let under: EventTarget | null = null;
    let waiting = 0;
    const look = () => {
      clearTimeout(waiting);
      if (scrolling()) return void (waiting = window.setTimeout(look, 90));
      const hit = find(under);
      let_(hit?.row);
      if (hit) set(hit.row, hit.i);
    };
    let last = { x: -1, y: -1 };
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      under = e.target;
      look();
    });
    root.addEventListener('pointerleave', () => {
      under = null;
      last = { x: -1, y: -1 };
      look();
    });
    root.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = root.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const row = last.x >= 0 ? rows.find((q) => y > q.top && y < q.top + q.h) : undefined;
      if (row && !row.folded) {
        const most = clamp(row.w * 0.045, 8, 54);
        row.sides.slice(1, -1).forEach((s) => {
          if ((last.x - s.x) * (x - s.x) >= 0) return;
          s.v += clamp((x - last.x) * 34, -most * 15, most * 15);
          s.at = clamp((y - row.top) / row.h, 0.15, 0.85);
          wake(row);
        });
      }
      last = { x, y };
    });
    root.addEventListener('focusin', (e) => {
      if (!(e.target instanceof Element) || !e.target.matches(':focus-visible')) return;
      under = e.target;
      look();
    });
    root.addEventListener('focusout', () => {
      under = null;
      look();
    });
  }

  let width = 0;
  new ResizeObserver(() => {
    if (!on || Math.abs(root.clientWidth - width) < 1) return;
    width = root.clientWidth;
    // (those still folded up stay so)
    const folded = rows.length > 0 && rows.every((row) => row.folded);
    measure(folded);
  }).observe(root);

  return {
    /** From here on they stretch (`folded`: folded up first). */
    start(folded: boolean) {
      if (reduced) return;
      on = true;
      width = root.clientWidth;
      measure(folded);
      root.classList.add('is-stretch');
    },
    stop() {
      if (!on) return;
      on = false;
      measure(false);
      root.classList.remove('is-stretch');
    },
    /** There are others now, or they lie elsewhere. */
    measure,
    /** All of them fold up (and unfold again). */
    fold() {
      rows.forEach(fold);
    },
    unfold() {
      rows.forEach(unfold);
    },
  };
}

/** Does something once the page has started (app.ts adds is-ready), before it is shown. */
export function whenStarted(then: () => void) {
  const html = document.documentElement;
  if (html.classList.contains('is-ready')) return then();
  const wait = new MutationObserver(() => {
    if (!html.classList.contains('is-ready')) return;
    wait.disconnect();
    then();
  });
  wait.observe(html, { attributes: true, attributeFilter: ['class'] });
}

/** The pictures on a page that stretch once it has started: [data-stretch]. */
export function initStretch() {
  document.querySelectorAll<HTMLElement>('[data-stretch]').forEach((root) => stretch(root).start(true));
}
