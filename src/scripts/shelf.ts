// The project page (src/pages/work/[slug].astro): a whole project as a shelf of strips, the way the home
// page shows the work. The first is what it was about; then come its pictures; the last is the next
// project. One of them is open, the others stand beside it like the spines of books, and scrolling opens
// the next one. A picture that is open has its own proportions, nothing is cut off; where the pointer
// comes onto it a ring runs out through it, as on the site's other pictures (ripple.ts); a click on it
// opens the viewer, one on a spine opens that.
//
// On narrow screens the text comes first and the pictures lie on top of each other, in rows. There the
// open one gets up to as high as the shelf is wide (an upright one higher), and the others are thin: the
// picture fills that, and slides along as the page is scrolled on, until all of it has been seen.
// The strips are drawn by bands.ts; the real links and buttons lie over them and move along (only
// transforms). Without WebGL or with reduced motion it is a plain page (is-plain).
import { gsap, lenis, reduced, finePointer } from './motion';
import { makeBands } from './bands';
import { onceOpen, passes } from './opening';
import { whenStarted } from './stretch';

/** the spring the sides move on */
const MOVE = { k: 60, c: 12.2 };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The text of a project. `fit` (an inline script on the page) makes its name smaller where the screen is
    too low for all of it. */
type Fitted = HTMLElement & { fit?: () => void };

export function initShelf() {
  const root = document.querySelector<HTMLElement>('[data-shelf]');
  if (!root) return;
  let plain = reduced;
  try {
    plain ||= !run(root);
  } catch (err) {
    console.error('shelf:', err);
    plain = true;
  }
  if (!plain) return;
  root.classList.add('is-plain');
  root.querySelector<Fitted>('[data-shelf-text]')?.fit?.();
}

/** Says whether it could. */
function run(root: HTMLElement): boolean {
  const track = root.querySelector<HTMLElement>('[data-shelf-track]')!;
  const stage = root.querySelector<HTMLElement>('[data-shelf-stage]')!;
  const box = root.querySelector<HTMLElement>('[data-shelf-box]')!;
  const canvas = root.querySelector<HTMLCanvasElement>('[data-shelf-canvas]')!;
  const text = root.querySelector<Fitted>('[data-shelf-text]')!;
  const spine = root.querySelector<HTMLElement>('[data-shelf-spine]')!;
  // (the first strip is the text: it lies in front of the others on the page)
  const items = [null, ...root.querySelectorAll<HTMLElement>('[data-strip]')].map((el) => ({
    el,
    kind: el ? (el.dataset.strip as 'picture' | 'film' | 'next') : ('text' as const),
    /** what is seen of it when it is open, and the name up its side when it is not */
    inner: el?.querySelector<HTMLElement>('[data-strip-open]') ?? null,
    name: el?.querySelector<HTMLElement>('[data-strip-name]') ?? null,
    frame: el?.querySelector('iframe') ?? null,
    /** in rows: which part of it is seen (-1: its left, or its top, to 1: its right, or its bottom) */
    pan: -1,
    warm: 0,
    said: -1,
    named: -1,
  }));
  const n = items.length;
  const made = makeBands(canvas, items.map((i) => i.el?.querySelector('img') ?? null), () => wake());
  if (!made) return false;
  const { bands, strings } = made;
  items.forEach((it, i) => it.kind === 'film' && (bands[i].ratio = 16 / 9));

  /* ---------- sizes ---------- */
  const narrow = matchMedia('(max-width: 760px), (max-aspect-ratio: 4/5)');
  let W = 1, H = 1, rows = false, gap = 8, thin = 60, wide = 500;
  let top = 0, range = 1; // where on the page the track starts, and how far it scrolls
  let along = 1, across = 1, ahead = 0;
  /** how many strips there are, and which is the first */
  let first = 0, count = n;
  const scroll = () => (lenis ? lenis.scroll : scrollY);
  const size = () => {
    const before = [W, H, rows].join();
    rows = narrow.matches;
    W = Math.max(1, box.clientWidth);
    H = Math.max(1, box.clientHeight);
    along = rows ? H : W;
    across = rows ? W : H;
    ahead = innerHeight * 0.6;
    first = rows ? 1 : 0;
    count = n - first;
    gap = rows ? 6 : clamp(W * 0.006, 6, 10);
    thin = rows ? clamp(H * 0.075, 36, 58) : clamp(W * 0.046, 48, 78);
    wide = clamp(W * 0.42, 400, 660); // (as in the stylesheet)
    root.style.setProperty('--thin', `${thin.toFixed(1)}px`);
    made.size(W, H, { rows, gap, round: clamp(6 + innerWidth * 0.007, 10, 20), most: clamp(along * 0.05, 18, 64) });
    const t = track.getBoundingClientRect();
    top = t.top + scrollY - (parseFloat(getComputedStyle(stage).top) || 0); // (it stays put under the site's header)
    range = Math.max(1, t.height - stage.offsetHeight);
    items.forEach((it, i) => {
      if (it.kind !== 'film' || !it.inner) return;
      const f = full(i);
      it.inner.style.width = `${rows ? W : f}px`;
    });
    text.fit?.();
    follow();
    if (up && [W, H, rows].join() !== before) settle();
  };
  /** How much an item takes when it is shut, while `open` is the one that is not. In rows those further from
      it take less (not one that has a name on it). */
  const shut = (i: number, open: number) => (rows && !items[i].name ? thin * Math.max(0.42, 0.66 ** (Math.abs(i - open) - 1)) : thin);
  /** How much it takes when it is open. */
  const full = (i: number) => {
    let most = along - gap * (count - 1);
    for (let k = first; k < n; k++) if (k !== i) most -= shut(k, i);
    const { kind } = items[i], { ratio } = bands[i];
    if (kind === 'text') return Math.min(wide, most);
    if (kind === 'next') return rows ? Math.min(most, W * 1.1) : most;
    if (!rows) return Math.min(most, H * ratio);
    // (a wide one gets higher than it would be in full)
    const own = W / ratio;
    return Math.min(most, kind === 'film' ? own : Math.max(own, Math.min(own * 1.65, W)));
  };
  /** Where the strings want to be. */
  const want: number[] = [];
  const goal = () => {
    const w = items.map((_, i) => (i < first ? -gap : shut(i, active)));
    w[active] = full(active);
    let spare = along - gap * (count - 1) - w.slice(first).reduce((a, b) => a + b, 0);
    if (spare > 0) {
      const others = items.flatMap((it, i) => (i !== active && it.kind !== 'text' ? [i] : []));
      if (items[active].kind === 'text') w[1] += spare; // beside the text the first picture is seen
      else if (others.length) others.forEach((i) => (w[i] += spare / others.length));
      else w[active] += spare;
    }
    // the one under the pointer gets a little more room (not from the text, which would shift)
    const from = items[active].kind === 'text' ? 1 : active;
    if (hover > 0 && hover !== from) {
      spare = Math.min(thin * 0.8, w[from] * 0.1);
      w[hover] += spare;
      w[from] -= spare;
    }
    let x = -gap / 2;
    want[0] = x;
    items.forEach((_, i) => (want[i + 1] = x += w[i] + gap));
    return want;
  };
  /** It lies the way it is to be, at once. */
  const settle = () => {
    goal();
    strings.forEach((s, k) => {
      s.x = s.was = want[k];
      s.pull = s.v = speed[k] = 0;
    });
  };

  /* ---------- drawing ---------- */
  const speed = strings.map(() => 0);
  const place = () => {
    items.forEach((it, i) => {
      const band = bands[i];
      const l = strings[i].x + gap / 2, w = Math.max(0, strings[i + 1].x - gap / 2 - l);
      const f = full(i);
      const t = clamp((w - thin) / Math.max(1, f - thin), 0, 1);
      if (!it.el) {
        // the text
        band.alpha = rows ? 0 : 1 - smooth(0.25, 0.9, t);
        band.from = 0;
        band.to = across;
        if (rows) {
          if (it.said !== 2) ['opacity', 'visibility', 'transform'].forEach((name) => text.style.removeProperty(name));
          it.said = 2;
        } else if (Math.abs(t - it.said) > 0.0005 || it.said === 2) {
          it.said = t;
          // It makes way to the left, once its strip has shut a good bit: it must not move with the swing
          // of the pictures coming in beside it. (While it is open nothing is written on it: a transform,
          // even none to speak of, draws it anew, slightly off.)
          const o = smooth(0.5, 0.92, t), off = Math.max(0, f * 0.92 - w) * 0.4;
          text.style.opacity = o < 0.999 ? o.toFixed(3) : '';
          text.style.visibility = o > 0.01 ? '' : 'hidden';
          text.style.transform = off > 0.05 ? `translate3d(${(-off).toFixed(1)}px,0,0)` : '';
          spine.style.opacity = (1 - smooth(0.02, 0.35, t)).toFixed(3);
        }
        return;
      }
      // a picture: shut it is as high as the shelf, open it has its own proportions (in rows it is always
      // as wide as the shelf)
      const s = rows || it.kind === 'next' ? across : mix(across, Math.min(across, f / band.ratio), smooth(0.62, 1, t));
      band.from = (across - s) / 2;
      band.to = band.from + s;
      const pw = rows ? Math.max(s, w * band.ratio) : Math.max(w, s * band.ratio);
      band.w = pw;
      band.h = pw / band.ratio;
      const a = l + w / 2, c = across / 2;
      const pan = rows && it.kind === 'picture' ? it.pan * smooth(0.3, 1, t) : 0;
      band.x = rows ? c - (pan * (band.w - W)) / 2 : a;
      band.y = rows ? a - (pan * (band.h - w)) / 2 : c;
      band.colour = Math.max(smooth(0.03, 0.5, t), it.warm * 0.8);
      band.shade = it.kind === 'next' ? 1 : 0.4 * (1 - t);
      band.rush = clamp((speed[i] - speed[i + 1]) * 0.0000022, -0.005, 0.005);
      it.el.style.transform = rows ? `translate3d(0,${l.toFixed(2)}px,0)` : `translate3d(${l.toFixed(2)}px,0,0)`;
      if (it.kind === 'film' && it.inner) {
        const fw = rows ? W : f, fh = fw / band.ratio;
        it.inner.style.transform = rows ? `translate3d(0,${((w - fh) / 2).toFixed(1)}px,0)` : `translate3d(${((w - fw) / 2).toFixed(1)}px,${((H - fh) / 2).toFixed(1)}px,0)`;
      }
      if (Math.abs(t - it.said) > 0.004 || (t !== it.said && (t === 0 || t === 1))) {
        it.said = t;
        if (it.inner) {
          const o = it.kind === 'film' ? smooth(0.9, 1, t) : rows ? smooth(0.3, 0.5, t) : smooth(0.45, 0.85, t);
          it.inner.style.opacity = o.toFixed(3);
          it.inner.style.visibility = o > 0.01 ? 'visible' : 'hidden';
        }
      }
      // (its name is there once there is room for it)
      const named = (1 - (rows ? smooth(0.1, 0.3, t) : smooth(0.25, 0.5, t))) * smooth(thin * 0.5, thin * 0.95, w);
      if (it.name && Math.abs(named - it.named) > 0.004) {
        it.named = named;
        it.name.style.opacity = named.toFixed(3);
      }
    });
  };
  let visible = false, running = false;
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 40) / 1000;
    const steps = Math.max(1, Math.ceil(dt * 240)), q = dt / steps;
    const to = goal();
    let busy = false;
    for (let j = 0; j < steps; j++) {
      for (let k = 0; k <= n; k++) {
        if (k <= first || k === n) {
          strings[k].x = to[k];
          continue;
        }
        if ((late[k] -= q) > 0) continue;
        speed[k] += ((to[k] - strings[k].x) * MOVE.k - speed[k] * MOVE.c) * q;
        strings[k].x += speed[k] * q;
      }
      busy = made.swing(q);
    }
    for (let k = first + 1; k < n; k++) busy ||= late[k] > 0 || Math.abs(to[k] - strings[k].x) > 0.1 || Math.abs(speed[k]) > 0.5;
    items.forEach((it, i) => {
      const warm = i === hover ? 1 : 0;
      it.warm += (warm - it.warm) * (1 - Math.exp(-9 * dt));
      busy ||= Math.abs(warm - it.warm) > 0.01;
      if (rows) {
        const pan = seen(i);
        it.pan += (pan - it.pan) * (1 - Math.exp(-10 * dt));
        busy ||= Math.abs(pan - it.pan) > 0.002;
      }
      const b = bands[i];
      if (b.tex && b.lit < 1) {
        b.lit = Math.min(1, b.lit + dt / 0.6);
        busy = true;
      }
    });
    place();
    made.draw();
    if (busy) return;
    running = false;
    gsap.ticker.remove(tick);
  };
  const wake = () => {
    if (running || !visible || !up) return;
    running = true;
    gsap.ticker.add(tick);
  };

  /* ---------- which one is open ---------- */
  let active = 0, hover = -1, up = false;
  /** how long until a string starts to move (seconds) */
  const late = strings.map(() => 0);
  const mark = () => {
    items.forEach((it, i) => {
      if (!it.el) return;
      it.el.classList.toggle('is-open', i === active);
      it.el.dataset.cursor = i === active ? (it.kind === 'next' ? 'Next' : it.kind === 'film' ? '' : 'Zoom') : 'Open';
      // (a film is fetched when it is the next to open)
      if (it.frame && !it.frame.src && Math.abs(i - active) < 2) it.frame.src = it.frame.dataset.src!;
    });
    // (one that opens under a resting pointer: the cursor is to say so)
    items[hover]?.el?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  };
  /** In rows: how far an item has slid along, where the page is scrolled to (the first of them starts as it
      comes up the screen). */
  const seen = (i: number) => {
    const part = range / count, more = i === first ? ahead : 0;
    return mix(-0.92, 0.92, smooth(0.08, 0.92, (scroll() - top - (i - first) * part + more) / (part + more)));
  };
  const follow = () => {
    const p = clamp((scroll() - top) / range, 0, 1);
    const i = first + Math.min(count - 1, Math.floor(p * count));
    if (rows) wake();
    if (i === active) return;
    active = i;
    mark();
    wake();
  };
  const go = (i: number) => {
    const y = top + (range * (i - first + 0.5)) / count;
    if (lenis) lenis.scrollTo(y, { duration: 1.1 });
    else scrollTo({ top: y, behavior: 'smooth' });
  };
  if (lenis) lenis.on('scroll', follow);
  else addEventListener('scroll', follow, { passive: true });

  // what is shut opens first; only what is open can be clicked on
  box.addEventListener(
    'click',
    (e) => {
      const i = items.findIndex((it) => it.el && e.target instanceof Node && it.el.contains(e.target));
      if (i < 1 || i === active || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      go(i);
    },
    true,
  );
  spine.addEventListener('click', () => active !== 0 && go(0));
  let last = -1;
  box.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const r = box.getBoundingClientRect();
    const a = rows ? e.clientY - r.top : e.clientX - r.left, v = rows ? (e.clientX - r.left) / W : (e.clientY - r.top) / H;
    if (last >= 0) made.pluck(last, a, v);
    last = a;
    wake();
  });
  box.addEventListener('pointerleave', () => {
    last = -1;
    hover = -1;
    wake();
  });
  // (a ring where the pointer comes onto one that is wide open; not while the page is scrolled under it)
  const spot = { x: 0, y: 0 };
  let ringing = 0;
  const ring = (i: number) => {
    clearTimeout(ringing);
    ringing = window.setTimeout(() => {
      if (hover !== i) return;
      if (Math.abs(lenis?.velocity ?? 0) > 2) return ring(i);
      if (items[i].kind === 'film' || strings[i + 1].x - strings[i].x < thin * 2.4) return;
      const r = box.getBoundingClientRect();
      made.ring(i, spot.x - r.left, spot.y - r.top);
      wake();
    }, 70);
  };
  box.addEventListener('pointermove', (e) => Object.assign(spot, { x: e.clientX, y: e.clientY }));
  items.forEach((it, i) => {
    it.el?.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'mouse') return;
      hover = i;
      Object.assign(spot, { x: e.clientX, y: e.clientY });
      if (finePointer) ring(i);
      wake();
    });
    it.el?.addEventListener('focusin', (e) => {
      if (e.target instanceof Element && e.target.matches(':focus-visible') && i !== active) go(i);
    });
  });

  /* ---------- starting ---------- */
  const loadAll = () => {
    // (first the ones that are seen first)
    items.slice(1).reduce((before, _, k) => {
      const i = k + 1;
      const need = (rows ? Math.max(W, full(i) * bands[i].ratio) : Math.max(full(i), bands[i].ratio * H)) * made.dpr;
      return before.then(() => made.load(i, Math.min(need, 2560))).catch(() => {});
    }, Promise.resolve());
  };
  root.classList.add('is-live');
  size();
  mark();
  let started = false;
  new ResizeObserver(() => {
    if (!started) return void (started = true);
    size();
    place();
    made.draw();
    wake();
  }).observe(box);
  narrow.addEventListener('change', size);
  addEventListener('load', size);
  made.restored(() => {
    size();
    loadAll();
  });
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) wake();
    else if (running) {
      running = false;
      gsap.ticker.remove(tick);
    }
  }).observe(stage);
  loadAll();
  // they come in from the far side, one after another
  strings.forEach((s, k) => {
    s.x = s.was = k <= first ? -gap / 2 : along + gap / 2;
    late[k] = 0.12 + (k - first) * 0.07;
  });
  place();
  whenStarted(() => {
    size();
    onceOpen(() => {
      // (on arrival, behind the wave of the intro)
      const line = passes(box) && passes(items[1].el!) * 0.8;
      late.forEach((_, k) => (late[k] += line));
      up = true;
      wake();
    });
  });
  return true;
}
