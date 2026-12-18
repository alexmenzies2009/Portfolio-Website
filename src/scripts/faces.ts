// One face in ten materials (Playground): ten pictures of the same face, cut into strips that lie side
// by side, so that together they make one. Each shows its part of the picture in its place, wherever
// its sides are: when one opens, its sides run over the face and leave all of it in that material.
// The pointer (or a finger) goes through them; left alone they open by themselves now and then, the
// face as it is first (`data-faces-first`), once the face has been seen in its pieces; out of view
// they shut again, and it starts over.
//
// The strips and their strings are drawn by bands.ts. Without WebGL or with reduced motion the
// stylesheet cuts the face together (playground.astro).
import { gsap, reduced } from './motion';
import { makeBands, warm } from './bands';

/** the spring the sides move on */
const MOVE = { k: 62, c: 12.4 };
/** how much of the stage the open one takes */
const BIG = 0.7;
/** left alone: how long the face stays in pieces (at first, once most of it is in view; then), and how
 * long one of them stays open (seconds) */
const STAY = { first: 1.5, pieces: 2.6, open: 1.9 };
/** the pictures: how much wider than high they are, and how much of their width the head takes */
const PIC = { shape: 2064 / 1536, head: 0.42 };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function initFaces() {
  const root = document.querySelector<HTMLElement>('[data-faces]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-faces-canvas]');
  if (!root || !canvas || reduced || !('WebGL2RenderingContext' in window)) return;
  root.classList.add('is-live');
  const io = new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      warm(canvas).then(() => run(root, canvas) || root.classList.remove('is-live'));
    },
    { rootMargin: '110% 0px' },
  );
  io.observe(root);
}

/** Says whether it could. */
function run(root: HTMLElement, canvas: HTMLCanvasElement): boolean {
  const faces = [...root.querySelectorAll<HTMLElement>('[data-face]')];
  const names = [...root.querySelectorAll<HTMLElement>('[data-face-name]')];
  const n = faces.length;
  const made = makeBands(canvas, faces.map((f) => f.querySelector('img')), () => wake());
  if (!made || n < 3) return false;
  const { bands, strings } = made;

  /* ---------- sizes ---------- */
  let W = 1, H = 1, left = 0, pw = 1, ph = 1, head = 1;
  /** the strings: where they are when none is open, and how fast they move */
  let rest: number[] = [];
  const speed = strings.map(() => 0);
  const size = () => {
    const box = root.getBoundingClientRect();
    W = Math.max(1, box.width);
    H = Math.max(1, box.height);
    left = box.left;
    // the head fills most of the height; on narrow screens most of the width
    ph = Math.min(H * 1.1, (W * 0.8) / PIC.head / PIC.shape);
    pw = ph * PIC.shape;
    // the head is cut into all ten: the outer two go on to the sides
    head = Math.min(W, pw * PIC.head);
    rest = strings.map((_, k) => (k === 0 ? 0 : k === n ? W : W / 2 + head * (k / n - 0.5)));
    made.size(W, H, { gap: clamp(W * 0.004, 3, 6), round: 0, most: clamp(W * 0.05, 20, 80), fade: [0.07, 0.24] });
    bands.forEach((b) => Object.assign(b, { from: 0, to: H, x: W / 2, y: ph / 2, w: pw, h: ph, sway: 0 }));
    const to = goal();
    strings.forEach((s, k) => (s.x = s.was = to[k]));
  };
  /** Where the strings want to be. */
  const goal = () => {
    if (active < 0) return rest;
    const wide = rest[active + 1] - rest[active];
    const k = (W * (1 - BIG)) / (W - wide);
    let x = 0;
    return strings.map((_, i) => {
      if (i) x += i - 1 === active ? W * BIG : (rest[i] - rest[i - 1]) * k;
      return x;
    });
  };

  /* ---------- every frame, while something moves ---------- */
  let active = -1;
  let visible = false, running = false;
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240)), q = dt / steps;
    const to = goal();
    let busy = false;
    for (let j = 0; j < steps; j++) {
      for (let k = 1; k < n; k++) {
        speed[k] += ((to[k] - strings[k].x) * MOVE.k - speed[k] * MOVE.c) * q;
        strings[k].x += speed[k] * q;
      }
      busy = made.swing(q);
    }
    for (let k = 1; k < n; k++) busy ||= Math.abs(to[k] - strings[k].x) > 0.2 || Math.abs(speed[k]) > 1;
    bands.forEach((b, i) => {
      b.rush = clamp((speed[i] + speed[i + 1]) * 0.0000013, -0.0035, 0.0035);
      // (of a strip that lies shut beside the head there would be nothing but specks to see)
      const l = strings[i].x, r = strings[i + 1].x, own = head / n;
      const beside = Math.max((W - head) / 2 - r, l - (W + head) / 2);
      b.alpha = i === 0 || i === n - 1 ? 1 : 1 - smooth(-own * 0.5, own, beside) * (1 - smooth(own * 0.45, own * 0.9, r - l));
      if (b.tex && b.lit < 1) {
        b.lit = Math.min(1, b.lit + dt / 0.7);
        busy = true;
      }
    });
    made.draw();
    if (busy) return;
    running = false;
    gsap.ticker.remove(tick);
  };
  const wake = () => {
    if (running || !visible) return;
    running = true;
    gsap.ticker.add(tick);
  };

  /* ---------- which one is open ---------- */
  let held = false;
  let next: gsap.core.Tween | undefined;
  const open = (i: number) => {
    if (i === active) return;
    active = i;
    names.forEach((el, k) => el.classList.toggle('is-on', k === i));
    wake();
  };
  /** the one that opens first */
  const lead = clamp(Number(root.dataset.facesFirst) || 0, 0, n - 1);
  let turn = -1, seen = false;
  const wait = () => {
    next?.kill();
    if (held || !visible || !seen) return;
    next = gsap.delayedCall(active >= 0 ? STAY.open : turn < 0 ? STAY.first : STAY.pieces, () => {
      if (active < 0) open((turn = turn < 0 ? lead : (turn + 3) % n));
      else open(-1);
      wait();
    });
  };
  /** Out of view: shut, at once, and start over. */
  const reset = () => {
    if (held) return;
    turn = -1;
    open(-1);
    const to = goal();
    strings.forEach((s, k) => (s.x = s.was = to[k]));
    speed.fill(0);
    made.draw();
  };
  let last = -1;
  const at = (e: PointerEvent) => {
    const x = e.clientX - left;
    if (last >= 0) made.pluck(last, x, e.offsetY / H);
    last = x;
    open(clamp(Math.floor((x / W) * n), 0, n - 1));
    wake();
  };
  const leave = () => {
    held = false;
    last = -1;
    open(-1);
    wait();
  };
  root.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' && !held) return;
    held = true;
    next?.kill();
    at(e);
  });
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    held = true;
    next?.kill();
    at(e);
  });
  root.addEventListener('pointerleave', leave);
  root.addEventListener('pointerup', (e) => e.pointerType !== 'mouse' && leave());
  root.addEventListener('pointercancel', leave);

  /* ---------- starting ---------- */
  size();
  const loadAll = () => {
    const need = Math.min(pw * made.dpr, W < 700 ? 1400 : 2100);
    // (from the middle outwards)
    bands
      .map((_, i) => i)
      .sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2))
      .reduce((before, i) => before.then(() => made.load(i, need)).catch(() => {}), Promise.resolve());
  };
  made.restored(() => {
    size();
    loadAll();
  });
  let first = true;
  new ResizeObserver(() => {
    if (first) return void (first = false);
    size();
    made.draw();
    wake();
  }).observe(root);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) wake();
    else {
      if (running) {
        running = false;
        gsap.ticker.remove(tick);
      }
      seen = false;
      reset();
    }
    wait();
  }).observe(root);
  // (it opens the first only once most of it is in view: it is to be seen whole before)
  new IntersectionObserver(
    ([e]) => {
      if (!e.isIntersecting || seen) return;
      seen = true;
      wait();
    },
    { threshold: 0.6 },
  ).observe(root);
  loadAll();
  return true;
}
