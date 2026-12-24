// The project page (src/pages/work/[slug].astro): a whole project as a shelf of strips, the way the home
// page shows the work. The first is what it was about; then come its pictures; the last is the next
// project. One of them is open, the others stand beside it like the spines of books, and scrolling opens
// the next one. Every block is as high as the shelf, open or shut (the owner wanted them all of one
// height): a picture that is open shows as much of itself as its block has room for, which for one that is
// wider than that is all but a little at its sides; where the pointer comes onto it a ring runs out
// through it, as on the site's other pictures (ripple.ts); a click on it opens the viewer, which shows all
// of it, one on a spine opens that.
//
// On narrow screens the text comes first and the pictures lie on top of each other, in rows. They come up
// from the bottom one after another as they come on the screen, each from its own lower edge, the open one
// in colour, as the work does elsewhere. The open one is as wide as the shelf there, every one of them (the
// owner wanted them all of one width, as side by side they are all of one height): one that is higher than
// the room it gets loses a little at its top and bottom; it
// lies still while the page is scrolled on (it used to slide along inside its strip: the owner did not want
// that). Each stays open for more than a screen of scrolling, and for a moment at least however fast that
// goes. With only a few pictures the shelf is less high than the screen, or those that are shut would be as
// high as the open one; it then stands in the middle of the room it has. The name and what it is about stay
// where they are, at the top of the screen, while the pictures come up under them, and get a little smaller
// as they do, for the pictures to have room; what is said below them is pressed together between them and
// the pictures, line after line from the bottom up, until the pictures stand right under the name (the
// owner asked for it so: the text going on past the pictures while they stood looked odd, the text fading
// out left the screen empty, and a second name over the pictures made no sense). The next project, the
// last, is open for a moment only: the page goes on to the footer as it opens, and the name leaves with
// the pictures.
// A film fills its block as the pictures do. Its strip is drawn like the others, with a still of the film,
// so there is something to see in it while it is shut and while the film loads; the player (player.ts) lies
// over that and shows once it plays. As the strip shuts, swings or makes room, the player is cut out along
// its bent sides (it used to stay as wide as it was and stick out of its box). A click brings its controls
// and its sound, and all of the picture, on a dark ground; once it has shut it goes quiet again.
//
// The strips are drawn by bands.ts; the real links and buttons lie over them and move along (only
// transforms). Without WebGL or with effects off it is a plain page (is-plain).
import { gsap, lenis, reduced, finePointer } from './motion';
import { makeBands } from './bands';
import { onceOpen, passes } from './opening';
import { makePlayer, type Player } from './player';
import { whenStarted } from './stretch';

/** the spring the sides move on */
const MOVE = { k: 60, c: 12.2 };
/** on narrow screens: how much less of the scrolling than the others the first one needs (it is open on its
 * way up the screen) and the last one, the next project (hardly any: the footer comes as it opens, as the
 * owner asked), as in the stylesheet; how long one stays open at least (ms); how high one that is shut gets
 * at the most, against how wide the shelf is */
const PHONE = { first: 0.4, last: 0.85, stay: 650, slim: 0.32 };
/** on narrow screens they come up: from one to the next (seconds), how fast (as the work page's covers.ts) */
const COME = { next: 0.1, rate: 6.3 };
/** On narrow screens, the name once the pictures stand under it: as high as `title` of the screen, but not
 * smaller than `least` of what it was, and what it is about `lead` of its size (or as much smaller as the
 * name, if that is less); `gap` (px) is what lies between them and the pictures. */
const TOP = { title: 0.11, least: 0.62, lead: 0.88, gap: 16 };
/** what is said under it is pressed together line after line, from the bottom up: how much of the way
 * later the top one starts than the bottom one */
const PRESS = { lag: 0.5 };
/** a film starts to load so long after the page has opened (ms), to be playing when one gets to it */
const FILM = 2500;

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
  const box = root.querySelector<HTMLElement>('[data-film]'), film = box && makePlayer(box);
  let plain = reduced;
  try {
    plain ||= !run(root, film);
  } catch (err) {
    console.error('shelf:', err);
    plain = true;
  }
  if (!plain) return;
  root.classList.add('is-plain');
  root.querySelector<Fitted>('[data-shelf-text]')?.fit?.();
  // (on a plain page the film plays from the start; with effects off it waits to be started)
  if (reduced) film?.watch(true);
  else film?.quiet();
}

/** Says whether it could. */
function run(root: HTMLElement, film: Player | null): boolean {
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
    warm: 0,
    said: -1,
    named: -1,
    /** it is to come up (on narrow screens, once it is on the screen), and how long until it does */
    seen: true,
    wait: 0,
  }));
  const n = items.length;
  const made = makeBands(canvas, items.map((i) => i.el?.querySelector('img') ?? null), () => wake());
  if (!made) return false;
  const { bands, strings } = made;
  items.forEach((it, i) => it.kind === 'film' && (bands[i].ratio = 16 / 9)); // (as the player's window)

  /* ---------- sizes ---------- */
  const narrow = matchMedia('(max-width: 760px), (max-aspect-ratio: 4/5)');
  let W = 1, H = 1, rows = false, gap = 8, thin = 60, wide = 500, round = 14;
  let top = 0, range = 1; // how far the page is scrolled when the shelf comes to stand, and how far on it is
  let along = 1, across = 1;
  /** how many strips there are, and which is the first */
  let first = 0, count = n;
  const scroll = () => (lenis ? lenis.scroll : scrollY);
  const size = () => {
    const before = [W, H, rows].join();
    rows = narrow.matches;
    root.style.removeProperty('--high');
    if (rows) root.style.setProperty('--top', `${measure().toFixed(1)}px`);
    else {
      unpress();
      root.style.removeProperty('--top');
      root.style.removeProperty('--leave');
    }
    W = Math.max(1, box.clientWidth);
    H = Math.max(1, box.clientHeight);
    if (rows) {
      const open = items.flatMap((it, i) => (it.kind === 'picture' || it.kind === 'film' ? [W / bands[i].ratio] : []));
      const enough = Math.max(...open) + (Math.min(W * PHONE.slim, Math.min(...open) * 0.6) + 6) * (n - 2);
      if (enough < H) {
        root.style.setProperty('--high', `${(enough + stage.clientHeight - H).toFixed(1)}px`);
        H = enough;
      }
    }
    along = rows ? H : W;
    across = rows ? W : H;
    first = rows ? 1 : 0;
    count = n - first;
    gap = rows ? 6 : clamp(W * 0.006, 6, 10);
    thin = rows ? clamp(H * 0.075, 36, 58) : clamp(W * 0.046, 48, 78);
    wide = clamp(W * 0.42, 400, 660); // (as in the stylesheet)
    round = clamp(6 + innerWidth * 0.007, 10, 20);
    root.style.setProperty('--thin', `${thin.toFixed(1)}px`);
    root.style.setProperty('--round', `${round.toFixed(1)}px`);
    made.size(W, H, { rows, gap, round, most: clamp(along * 0.05, 18, 64) });
    const t = track.getBoundingClientRect(), stick = parseFloat(getComputedStyle(stage).top) || 0;
    top = t.top + scrollY - stick; // (it stays put under the site's header)
    range = Math.max(1, t.height - stage.offsetHeight);
    if (rows) {
      at.start = root.getBoundingClientRect().top + scrollY;
      at.span = Math.max(1, top - at.start);
      root.style.setProperty('--leave', `${(stick + stage.offsetHeight - head.offsetHeight).toFixed(1)}px`);
    }
    items.forEach((it, i) => {
      if (it.kind !== 'film' || !it.inner) return;
      // (Across it is exactly as large as its strip. W and H are whole numbers, which the strip seldom is:
      // with them a hairline of the still was left along its edge.)
      const f = `${full(i)}px`;
      it.inner.style.width = rows ? '100%' : f;
      it.inner.style.height = rows ? f : '100%';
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
    return Math.min(most, rows ? W / ratio : H * ratio);
  };
  /** Where the strings want to be. */
  const want: number[] = [];
  /** what those that are shut have to spare, each (they are no less shut for it): wanted, and at the moment */
  let slack = 0, loose = 0;
  const goal = () => {
    const w = items.map((_, i) => (i < first ? -gap : shut(i, active)));
    w[active] = full(active);
    let spare = along - gap * (count - 1) - w.slice(first).reduce((a, b) => a + b, 0);
    slack = 0;
    if (spare > 0) {
      const others = items.flatMap((it, i) => (i !== active && it.kind !== 'text' ? [i] : []));
      if (items[active].kind === 'text') w[1] += spare; // beside the text the first picture is seen
      else if (others.length) others.forEach((i) => (w[i] += slack = spare / others.length));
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
    loose = slack;
    strings.forEach((s, k) => {
      s.x = s.was = want[k];
      s.pull = s.v = speed[k] = 0;
    });
  };

  /* ---------- on narrow screens: the text stays, what is said in it is pressed together ---------- */
  // (the text stays at the top of the screen, so where it is measured is where it is seen)
  const head = text.parentElement!;
  const title = text.querySelector<HTMLElement>('[data-shelf-title]')!;
  const lead = text.querySelector<HTMLElement>('[data-shelf-lead]')!;
  /** the lines under the name, the story's paragraphs and the facts, from the top: where each starts and how
      much it takes, down to the next; what fades in it (in a fact not its hairline, which stays, thinner,
      until it is pressed flat), and what was last written on it */
  const lines = [...root.querySelectorAll<HTMLElement>('[data-shelf-press] > *')].map((el) => ({
    el,
    fades: el.parentElement?.tagName === 'DL' ? [...el.children].filter((k): k is HTMLElement => k instanceof HTMLElement) : [el],
    y: 0,
    h: 0,
    said: '',
    o: -1,
  }));
  /** how far the page is scrolled where the text stays and once the pictures stand (`start`, `span`), the
      name's height and what lies under it before what it is about (`name`, `under`), that one's height
      (`lead`), how much smaller the two get (`k`, `kl`) and how much higher the lines start then (`less`),
      where the lines start and how much they all take (`from`, `all`); how far it was along when last
      written (`P`) */
  const at = { start: 0, span: 1, name: 0, under: 0, lead: 0, k: 1, kl: 1, less: 0, from: 0, all: 1, P: -1 };
  const unpress = () => {
    at.P = -1;
    title.style.removeProperty('transform');
    lead.style.removeProperty('transform');
    lines.forEach((l) => {
      l.said = '';
      l.o = -1;
      l.el.style.removeProperty('transform');
      l.el.style.removeProperty('visibility');
      l.fades.forEach((f) => f.style.removeProperty('opacity'));
    });
  };
  /** Measures it as it is, with nothing pressed, and says where the pictures may start once they stand. */
  const measure = () => {
    unpress();
    const h = head.getBoundingClientRect().top, t = title.getBoundingClientRect(), l = lead.getBoundingClientRect();
    at.name = t.height;
    at.under = l.top - t.bottom;
    at.lead = l.height;
    at.k = clamp((TOP.title * innerHeight) / Math.max(1, t.height), TOP.least, 1);
    at.kl = at.k < 1 ? Math.max(TOP.lead, at.k) : 1;
    at.less = (1 - at.k) * (at.name + at.under) + (1 - at.kl) * at.lead;
    const ys = lines.map((x) => x.el.getBoundingClientRect().top - h);
    const end = lines.length ? lines[lines.length - 1].el.getBoundingClientRect().bottom - h : 0;
    lines.forEach((x, i) => {
      x.y = ys[i];
      x.h = (i + 1 < lines.length ? ys[i + 1] : end) - ys[i];
    });
    at.from = ys[0] ?? 0;
    at.all = Math.max(1, end - at.from);
    return l.bottom - h - at.less + TOP.gap;
  };
  /** How far each line is pressed together (0 to 1) where `q` of all of them is: from the bottom up, each a
      little later than the one under it (the pictures press from below), and all of them together just as
      much as the pictures have come up. */
  const pressing = (q: number) => {
    const m = lines.length, w = 1 - PRESS.lag;
    const of = (Q: number) => lines.map((_, i) => smooth(0, 1, (Q - (m > 1 ? (PRESS.lag * (m - 1 - i)) / (m - 1) : 0)) / w));
    if (q <= 0 || q >= 1) return lines.map(() => (q <= 0 ? 0 : 1));
    let lo = 0, hi = 1;
    for (let j = 0; j < 24; j++) {
      const mid = (lo + hi) / 2;
      if (of(mid).reduce((a, v, i) => a + v * lines[i].h, 0) < q * at.all) lo = mid;
      else hi = mid;
    }
    return of((lo + hi) / 2);
  };
  /** As the page is scrolled: from where the text stays to where the pictures stand, the name and what it
      is about get a little smaller, and the lines under them are pressed together as far as the pictures
      have come up (in rows only; written only where something changed). */
  const press = () => {
    if (!rows) return;
    const P = clamp((scroll() - at.start) / at.span, 0, 1);
    if (Math.abs(P - at.P) < 0.0005 && !((P === 0 || P === 1) && P !== at.P)) return;
    at.P = P;
    const e = smooth(0, 1, P), k = mix(1, at.k, e), kl = mix(1, at.kl, e);
    title.style.transform = k < 0.9999 ? `scale(${k.toFixed(4)})` : '';
    lead.style.transform = e > 0.0001 ? `translate(0,${(-(1 - k) * (at.name + at.under)).toFixed(2)}px) scale(${kl.toFixed(4)})` : '';
    const p = pressing(P);
    let y = at.from - e * at.less;
    lines.forEach((x, i) => {
      const c = 1 - p[i], dy = y - x.y;
      y += x.h * c;
      const said = c > 0.9999 && Math.abs(dy) < 0.05 ? '' : `translate(0,${dy.toFixed(2)}px) scale(1,${Math.max(c, 0.001).toFixed(4)})`;
      if (said !== x.said) {
        x.said = said;
        x.el.style.transform = said;
        x.el.style.visibility = c < 0.01 ? 'hidden' : '';
      }
      const o = Math.round(smooth(0.3, 0.8, c) * 100) / 100;
      if (o !== x.o) {
        x.o = o;
        x.fades.forEach((f) => (f.style.opacity = o < 1 ? String(o) : ''));
      }
    });
  };

  /* ---------- drawing ---------- */
  const speed = strings.map(() => 0);
  const place = () => {
    items.forEach((it, i) => {
      const band = bands[i];
      const l = strings[i].x + gap / 2, w = Math.max(0, strings[i + 1].x - gap / 2 - l);
      const f = full(i), shutUp = thin + (it.kind === 'text' ? 0 : loose);
      const t = clamp((w - shutUp) / Math.max(1, f - shutUp), 0, 1);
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
      // a picture: shut or open it is as high as the shelf (in rows: as wide; the owner wanted every block
      // of one height, and on phones of one width), so one that is larger than the room it gets loses a
      // little at its sides (in rows at its top and bottom; the viewer shows all of it)
      const s = across;
      band.from = (across - s) / 2;
      band.to = band.from + s;
      const pw = rows ? Math.max(s, w * band.ratio) : Math.max(w, s * band.ratio);
      band.w = pw;
      band.h = pw / band.ratio;
      const a = l + w / 2, c = across / 2;
      band.x = rows ? c : a;
      band.y = rows ? a : c;
      band.colour = Math.max(smooth(0.03, 0.5, t), it.warm * 0.8);
      band.shade = it.kind === 'next' ? 1 : (it.name ? 1 : 0.4) * (1 - t);
      band.rush = clamp((speed[i] - speed[i + 1]) * 0.0000022, -0.005, 0.005);
      it.el.style.transform = rows ? `translate3d(0,${l.toFixed(2)}px,0)` : `translate3d(${l.toFixed(2)}px,0,0)`;
      if (it.kind === 'film' && it.inner) {
        // The player lies in the middle of its strip, as its still does, and grows with it where that
        // swings wider than it is to be. What reaches past the strip's sides is cut off along them; once
        // it lies still there is nothing to cut.
        const grown = Math.max(1, w / f), still = Math.abs(w - f) < 0.5 && [i, i + 1].every((k) => Math.abs(made.bend(strings[k])) < 0.2);
        const [x, y] = rows ? [0, (w - f) / 2] : [(w - f) / 2, 0];
        it.inner.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)${still ? '' : ` scale(${grown.toFixed(4)})`}`;
        it.inner.style.clipPath = still
          ? ''
          : `path("${made.outline(i, (p, q) => {
              const along = (p - l - w / 2) / grown + f / 2, over = (q - across / 2) / grown + across / 2;
              return rows ? [over, along] : [along, over];
            })}")`;
      }
      if (Math.abs(t - it.said) > 0.004 || (t !== it.said && (t === 0 || t === 1))) {
        it.said = t;
        if (it.inner) {
          const o = it.kind === 'film' ? smooth(0.5, 0.85, t) : rows ? smooth(0.3, 0.5, t) : smooth(0.45, 0.85, t);
          it.inner.style.opacity = o.toFixed(3);
          it.inner.style.visibility = o > 0.01 ? 'visible' : 'hidden';
        }
      }
      // (its name is there once there is room for it, and it has come up)
      const named = (1 - (rows ? smooth(0.1, 0.3, t) : smooth(0.25, 0.5, t))) * smooth(thin * 0.5, thin * 0.95, w) * smooth(0.6, 1, band.rise);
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
    loose += (slack - loose) * (1 - Math.exp(-8 * dt));
    busy ||= Math.abs(slack - loose) > 0.2;
    items.forEach((it, i) => {
      const warm = i === hover ? 1 : 0;
      it.warm += (warm - it.warm) * (1 - Math.exp(-9 * dt));
      busy ||= Math.abs(warm - it.warm) > 0.01;
      const b = bands[i];
      if (b.rise < 1 && it.seen) {
        if ((it.wait -= dt) <= 0) b.rise = b.rise > 0.999 ? 1 : 1 - (1 - b.rise) * Math.exp(-COME.rate * dt);
        busy = true;
      }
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
      // (a film is fetched when it is the next to open, at the latest; one that was being watched goes quiet
      // again once it has shut, or it would go on to be heard)
      if (it.kind === 'film' && film && (film.loaded ? film.watched && i !== active : Math.abs(i - active) < 2)) film.quiet();
    });
    // (one that opens under a resting pointer: the cursor is to say so)
    items[hover]?.el?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  };
  /** The scrolling is shared out: each gets a turn of it (in rows the first and the last a shorter one:
      `less` is what the first has less, `last` what the last has). */
  const turns = () => {
    const less = rows ? PHONE.first : 0, last = rows ? PHONE.last : 0;
    return { less, last, all: count - less - last };
  };
  let aim = -1, aimed = 0; // the one that was asked for, until the page has been scrolled to it (in rows)
  let since = -PHONE.stay, later = 0;
  const follow = () => {
    press();
    const { less, all } = turns();
    let i = first + Math.min(count - 1, Math.floor(clamp((scroll() - top) / range, 0, 1) * all + less));
    if (i === aim) aim = -1;
    else if (aim >= 0) i = aim;
    clearTimeout(later);
    if (i === active) return;
    // (a flick of the thumb goes past several: they are not to flash by, so one that has opened stays a moment)
    const left = rows && aim < 0 ? since + PHONE.stay - performance.now() : 0;
    if (left > 0) return void (later = window.setTimeout(follow, left));
    since = performance.now();
    active = i;
    mark();
    wake();
  };
  const go = (i: number) => {
    const { less, last, all } = turns();
    const turn = (Math.max(i - first, less) + Math.min(i - first + 1, count - last)) / 2; // (the middle of it)
    const y = top + (range * (turn - less)) / all;
    if (rows) {
      aim = i;
      // (by then it has; or something else has moved it, and where it is counts again)
      clearTimeout(aimed);
      aimed = window.setTimeout(() => {
        aim = -1;
        follow();
      }, 1600);
      follow();
    }
    if (lenis) lenis.scrollTo(y, { duration: 1.1 });
    else scrollTo({ top: y, behavior: 'smooth' });
  };
  for (const by of ['touchstart', 'wheel'] as const) addEventListener(by, () => (aim = -1), { passive: true });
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
  // Back to the start, where the text is: side by side a click on its strip, all the way on the left, once
  // it has shut (it lies under the text's own box, which lets the pointer through); in rows a click on the
  // name, which stays at the top of the screen
  spine.addEventListener('click', () => active !== 0 && go(0));
  box.addEventListener('click', (e) => {
    if (rows || active === 0 || e.target !== canvas) return;
    if (e.clientX - box.getBoundingClientRect().left < strings[1].x) go(0);
  });
  box.addEventListener('pointermove', (e) => {
    if (rows || e.pointerType !== 'mouse') return;
    const back = active !== 0 && e.target === canvas && e.clientX - box.getBoundingClientRect().left < strings[1].x;
    if (back === 'cursor' in canvas.dataset) return;
    // (the cursor says so; it reads its label as the pointer comes over something)
    if (back) canvas.dataset.cursor = 'Back';
    else delete canvas.dataset.cursor;
    canvas.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  });
  title.addEventListener('click', () => {
    if (!rows || scroll() - at.start < 2) return;
    if (lenis) lenis.scrollTo(at.start, { duration: 1.1 });
    else scrollTo({ top: at.start, behavior: 'smooth' });
  });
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
  // they come in one after another: side by side from the far side; on top of each other each comes up from
  // its own lower edge, once it is well on the screen
  if (rows) {
    settle();
    const io = new IntersectionObserver(
      (entries) => {
        let turn = 0; // (those that come on the screen together)
        entries.forEach((e) => {
          const it = items.find((it) => it.el === e.target);
          if (!e.isIntersecting || !it) return;
          io.unobserve(e.target);
          it.seen = true;
          it.wait = (up ? 0.05 : 0.12) + turn++ * COME.next;
        });
        wake();
      },
      { rootMargin: '0px 0px -10% 0px' },
    );
    items.forEach((it, i) => {
      if (i < first || !it.el) return;
      bands[i].rise = 0;
      it.seen = false;
      io.observe(it.el);
    });
  } else
    strings.forEach((s, k) => {
      s.x = s.was = k <= first ? -gap / 2 : along + gap / 2;
      late[k] = 0.12 + (k - first) * 0.07;
    });
  goal();
  loose = slack;
  place();
  whenStarted(() => {
    size();
    onceOpen(() => {
      // (on arrival, behind the wave of the intro)
      const line = passes(box) && passes(items[1].el!) * 0.8;
      late.forEach((_, k) => (late[k] += line));
      items.forEach((it) => it.seen && (it.wait += line));
      up = true;
      wake();
      if (film && !film.loaded) setTimeout(() => film.loaded || film.quiet(), FILM);
    });
  });
  return true;
}
