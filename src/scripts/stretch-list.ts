// The work page's list: names between hairlines, all of them in rows of one height. In the row under
// the pointer (on touch screens, the one in the middle of the screen) the project's cover stretches
// open in the background, out of where the pointer came in, until it fills the row, and a ring of lines
// runs out through it (ripple.ts); the row before shuts. The hairlines are strings, like the edges of
// the strips on the home page: they give when the pointer crosses them, are pushed apart a little by
// what opens between them, and swing to a stop; the cover is cut out along them.
//
// Nothing in the layout ever changes: the cover is only cut out (clip-path) and moved (transform), and
// nothing runs while nothing moves.
import { gsap, lenis, reduced, finePointer } from './motion';
import { ripple, wave } from './ripple';

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

const OPEN = { k: 62, c: 12.5 };
const SHUT = { k: 120, c: 20 };
const STRING = { k: 190, c: 5.5, lag: 0.035 };
/** in how many pieces a string is drawn */
const BITS = 36;

type Side = { x: number; was: number; pull: number; v: number };
type Row = { el: HTMLElement; frame: HTMLElement; img: HTMLImageElement; top: number; h: number; tall: number; from: number; open: number; v: number; sides: [Side, Side]; seen: boolean; shown: boolean };
type Line = { path: SVGPathElement; y: number; pull: number; v: number; at: number; drawn: string };

export function stretchList(list: HTMLElement) {
  let rows: Row[] = [];
  let lines: Line[] = [];
  let on = false;
  let active = -1;
  let W = 1; // how wide the list is
  let most = 12; // how far a string bends at the most
  let pan = 0.5, panTo = 0.5; // which part of the cover is seen (0: its top, 1: its bottom)

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'strings');
  svg.setAttribute('aria-hidden', 'true');

  const hide = (r: Row) => {
    r.shown = false;
    ['clip-path', 'visibility'].forEach((name) => r.frame.style.removeProperty(name));
    r.img.style.removeProperty('transform');
  };
  const clear = () => {
    rows.forEach((r) => {
      hide(r);
      r.img.style.removeProperty('height');
      r.el.classList.remove('is-open');
    });
    svg.remove();
    svg.replaceChildren();
  };
  /** Finds the rows. */
  const measure = () => {
    clear();
    active = -1;
    if (!on) return;
    W = list.clientWidth;
    rows = [...list.querySelectorAll<HTMLElement>('[data-item]')]
      .filter((el) => !el.hidden)
      .map((el) => ({
        el,
        frame: el.querySelector<HTMLElement>('[data-stretch-frame]')!,
        img: el.querySelector<HTMLImageElement>('img')!,
        top: el.offsetTop,
        h: el.offsetHeight,
        tall: 1,
        from: W / 2,
        open: 0,
        v: 0,
        sides: [0, 1].map(() => ({ x: 0, was: 0, pull: 0, v: 0 })) as Row['sides'],
        seen: false,
        shown: false,
      }));
    if (!rows.length) return;
    rows.forEach((r, i) => rows[i + 1] && (r.h = rows[i + 1].top - r.top));
    most = clamp(rows[0].h * 0.13, 8, 18);
    lines = [...rows, null].map((r) => {
      const last = rows[rows.length - 1];
      return { path: svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')), y: r ? r.top + 0.5 : last.top + last.h - 0.5, pull: 0, v: 0, at: W / 2, drawn: '' };
    });
    list.append(svg);
    draw();
  };
  /** Readies the cover of a row (and of those next to it). */
  const look = (i: number) => {
    for (const k of [i, i + 1, i - 1]) {
      const row = rows[k];
      if (!row || row.seen) continue;
      row.seen = true;
      const { img } = row;
      const ar = Number(img.getAttribute('width')) / Number(img.getAttribute('height')) || 1.5;
      row.tall = Math.max(W / ar, row.h * 1.4);
      img.style.height = `${Math.round(row.tall)}px`;
      img.sizes = `${Math.round(W)}px`;
      img.loading = 'eager';
    }
  };

  /* ---------- how it lies at the moment ---------- */
  /** how far down a string is at x */
  const down = (l: Line, x: number) => most * Math.tanh(l.pull / most) * Math.sin((Math.PI / 2) * clamp(x < l.at ? x / l.at : (W - x) / (W - l.at), 0, 1));
  const n = (v: number) => v.toFixed(1);
  /** along a string, from x to x */
  const along = (l: Line, y: number, from: number, to: number) => {
    if (Math.abs(l.pull) < 0.05) return `L${n(from)} ${n(y)}L${n(to)} ${n(y)}`;
    const bits = Math.max(2, Math.ceil((BITS * Math.abs(to - from)) / W));
    let d = '';
    for (let k = 0; k <= bits; k++) {
      const x = from + ((to - from) * k) / bits;
      d += `L${n(x)} ${n(y + down(l, x))}`;
    }
    return d;
  };
  const draw = () => {
    rows.forEach((r, i) => {
      const [a, b] = r.sides;
      const w = b.x - a.x;
      if (w < 1) {
        if (r.shown) hide(r);
        return;
      }
      const soft = Math.min(1, w / 60) * r.h * 0.6;
      const bend = (s: Side) => soft * Math.tanh(s.pull / (r.h * 0.6));
      const la = bend(a), lb = bend(b), { h } = r;
      r.frame.style.clipPath = `path("M${n(a.x)} ${n(down(lines[i], a.x))}${along(lines[i], 0, a.x, b.x)}Q${n(b.x + lb * 2)} ${n(h / 2)} ${n(b.x)} ${n(h + down(lines[i + 1], b.x))}${along(lines[i + 1], h, b.x, a.x)}Q${n(a.x + la * 2)} ${n(h / 2)} ${n(a.x)} ${n(down(lines[i], a.x))}Z")`;
      if (!r.shown) {
        r.shown = true;
        r.frame.style.visibility = 'visible';
      }
      r.img.style.transform = `translate3d(0,${(-(r.tall - h) * pan).toFixed(1)}px,0) scale(${(1 + 0.12 * (1 - clamp(r.open, 0, 1))).toFixed(4)})`;
      if (r.img === wave.img) wave.canvas.style.transform = r.img.style.transform;
    });
    lines.forEach((l) => {
      const d = Math.abs(l.pull) < 0.05 ? `M0 ${l.y}H${W}` : `M0 ${l.y}${along(l, l.y, 0, W)}`;
      if (d === l.drawn) return;
      l.drawn = d;
      l.path.setAttribute('d', d);
    });
  };

  /* ---------- every frame, while something moves ---------- */
  let running = false;
  const step = (dt: number) => {
    let busy = false;
    rows.forEach((r, i) => {
      const to = i === active ? 1 : 0;
      if (!to && !r.open && !r.v) return;
      const { k, c } = to ? OPEN : SHUT;
      r.v += ((to - r.open) * k - r.v * c) * dt;
      r.open += r.v * dt;
      if (!to && r.open < 0.002) r.open = r.v = 0;
      busy ||= Math.abs(to - r.open) > 0.0008 || Math.abs(r.v) > 0.006;
      r.sides.forEach((s, right) => {
        s.x = clamp(r.from + (right ? W - r.from : -r.from) * r.open, 0, W);
        const speed = (s.x - s.was) / dt;
        s.was = s.x;
        s.v += (-(s.pull + speed * STRING.lag) * STRING.k - s.v * STRING.c * 1.6) * dt;
        s.pull += s.v * dt;
        // (they lie against the end of the list)
        if (right ? s.x + s.pull > W : s.x + s.pull < 0) s.pull = right ? W - s.x : -s.x;
        busy ||= Math.abs(s.pull) > 0.2 || Math.abs(s.v) > 2;
      });
      if (!r.open) r.sides.forEach((s) => Object.assign(s, { x: 0, was: r.from, pull: 0, v: 0 }));
    });
    lines.forEach((l) => {
      l.v += (-l.pull * STRING.k - l.v * STRING.c) * dt;
      l.pull += l.v * dt;
      busy ||= Math.abs(l.pull) > 0.1 || Math.abs(l.v) > 1;
    });
    return busy;
  };
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240));
    let busy = false;
    for (let i = 0; i < steps; i++) busy = step(dt / steps);
    pan += (panTo - pan) * (1 - Math.exp(-4 * dt));
    busy ||= Math.abs(panTo - pan) > 0.001;
    draw();
    if (busy) return;
    running = false;
    gsap.ticker.remove(tick);
  };
  const wake = () => {
    if (running || !on || !rows.length) return;
    running = true;
    gsap.ticker.add(tick);
  };

  /** Opens a row, out of x (-1: none is open). */
  const open = (i: number, x = W / 2) => {
    if (i === active) return;
    rows[active]?.el.classList.remove('is-open');
    active = i;
    const row = rows[i];
    if (row) {
      row.el.classList.add('is-open');
      row.from = clamp(x, W * 0.02, W * 0.98);
      if (!row.shown) row.sides.forEach((s) => Object.assign(s, { x: row.from, was: row.from, pull: 0, v: 0 }));
      look(i);
      // it pushes the strings apart
      for (const [l, by] of [[lines[i], -1], [lines[i + 1], 1]] as const) {
        l.at = clamp(row.from, W * 0.1, W * 0.9);
        l.v += by * most * 7;
      }
    }
    wake();
  };

  /* ---------- pointer, keyboard, scrolling ---------- */
  const index = (target: EventTarget | null) => {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-item]') : null;
    return el ? rows.findIndex((r) => r.el === el) : -1;
  };
  let last = { x: -1, y: -1 };
  let at = { x: 0, y: 0 };
  let waiting = 0;
  /** (not while the page is scrolled under the pointer) */
  const enter = (i: number) => {
    clearTimeout(waiting);
    if (Math.abs(lenis?.velocity ?? 0) > 2) return void (waiting = window.setTimeout(enter, 90, i));
    if (!on || i < 0 || i === active) return;
    open(i, at.x - list.getBoundingClientRect().left);
    const row = rows[i], { x, y } = at;
    row.img.decode().then(() => row === rows[active] && ripple(row.frame, x, y), () => {});
  };
  list.addEventListener('pointerover', (e) => {
    if (!on || e.pointerType !== 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    enter(index(e.target));
  });
  list.addEventListener('focusin', (e) => {
    if (on && e.target instanceof Element && e.target.matches(':focus-visible')) open(index(e.target));
  });
  list.addEventListener('focusout', () => on && finePointer && open(-1));
  list.addEventListener('pointerleave', (e) => {
    last = { x: -1, y: -1 };
    if (!on || e.pointerType !== 'mouse') return;
    clearTimeout(waiting);
    panTo = 0.5;
    open(-1);
  });
  list.addEventListener('pointermove', (e) => {
    if (!on || e.pointerType !== 'mouse') return;
    at = { x: e.clientX, y: e.clientY };
    const box = list.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    if (last.y >= 0) {
      lines.forEach((l) => {
        if ((last.y - l.y) * (y - l.y) >= 0) return;
        l.v += clamp((y - last.y) * 26, -most * 14, most * 14);
        l.at = clamp(x, W * 0.1, W * 0.9);
      });
    }
    last = { x, y };
    const row = rows[active];
    if (row) panTo = clamp(0.5 + ((y - row.top) / row.h - 0.5) * 0.5, 0, 1);
    wake();
  });
  if (!finePointer) {
    addEventListener(
      'scroll',
      () => {
        if (!on || !rows.length) return;
        const y = innerHeight * 0.45 - list.getBoundingClientRect().top;
        const i = rows.findIndex((r) => y >= r.top && y < r.top + r.h);
        if (i !== active) open(i, W * (0.1 + 0.8 * Math.random()));
      },
      { passive: true },
    );
  }
  new ResizeObserver(() => {
    if (on && Math.abs(list.clientWidth - W) >= 1) measure();
  }).observe(list);

  return {
    start() {
      if (reduced) return;
      on = true;
      list.classList.add('is-slit');
      measure();
    },
    stop() {
      if (!on) return;
      on = false;
      list.classList.remove('is-slit');
      clear();
      rows = [];
      lines = [];
    },
  };
}
