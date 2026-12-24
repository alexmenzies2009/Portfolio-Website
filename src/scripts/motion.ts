// Scroll + reveal system. Everything here is driven by data-attributes in the markup:
//
//   data-split="lines|words|chars"  text that rises out of a mask when it enters the viewport
//   data-reveal                     block that fades up            (data-reveal="clip": a picture that opens from its bottom edge;
//                                                                    data-reveal="grow": opens from no width, pushing its neighbours apart)
//   data-delay="0.2"                extra delay for either of the above
//   data-parallax="0.1"             image drifts inside its frame while scrolling
//   data-kinetic="75,125"           variable-font width is scrubbed by scroll
//   data-scrub-words                paragraph whose words light up as you scroll through it
//   data-marquee                    endless strip; speeds up with scroll velocity
//   data-magnetic                   element leans toward the pointer
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { onceOpen, passes } from './opening';

gsap.registerPlugin(ScrollTrigger, SplitText);

/** Effects are off: nothing moves by itself and nothing is drawn, every page is simply there. A visitor can
 * choose so in the menu (initEffects in ui.ts), otherwise the system's wish for less motion decides
 * (html.has-effects, set in Base.astro before anything is painted; the stylesheets go by it too). */
export const reduced = !document.documentElement.classList.contains('has-effects');
if (reduced) ScrollTrigger.disable(); // (nothing uses it then, and it would keep a loop going)
export const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;

/** What moves into place is turned a tenth of a degree as it starts and eases back to 0 with the move
 * (spread it into the tween: `{ y: 36, ...UNSNAP.from }` to `{ y: 0, ...UNSNAP.to }`). Chrome draws
 * a layer that is only shifted at whole pixels, so the slow end of an ease went in visible 1px
 * steps, every letter at its own moment, which read as the titles shaking as they landed; a layer
 * that is also turned a hair is drawn at its exact position. Far too small to see.
 * Text uses `UNSNAP.text` as its end instead: it also keeps the letters on their own layer once they
 * land. Handed back to the page, a letter is drawn at a slightly different sub-pixel place (up to
 * half a pixel sideways), so each one ticked as it finished. A layer per letter, word or line is
 * cheap; blocks (cards, images) give theirs back, as a layer each would cost real memory. */
export const UNSNAP = {
  from: { rotation: 0.1 },
  to: { rotation: 0 },
  text: { rotation: 0, force3D: true },
} as const;
export let lenis: Lenis | null = null;

export function initSmoothScroll() {
  if (reduced) return;
  lenis = new Lenis({ lerp: 0.13, anchors: true }); // higher = snappier scrolling
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

/** Stops/starts page scrolling (used by the menu and the lightbox). */
export function lockScroll(lock: boolean) {
  if (lenis) lock ? lenis.stop() : lenis.start();
  document.documentElement.style.overflow = lock ? 'hidden' : '';
}

const num = (v: string | undefined, fallback: number) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? fallback : Number(v));

// every running media reveal, so a block of them can be finished at once (finishReveals)
const reveals = new Map<HTMLElement, gsap.core.Timeline>();

/** Finishes every media reveal inside `root` at once (for content shuffled in place, like the work filter). */
export function finishReveals(root: ParentNode) {
  reveals.forEach((tl, el) => {
    if (!root.contains(el)) return;
    tl.scrollTrigger?.kill();
    tl.progress(1);
    reveals.delete(el);
  });
}

// Coming back to a page (browser back / forward) that the browser could not keep in memory: what
// is already on screen, or above it, was seen before, so it is shown at once instead of replaying
// its reveal; only what lies further down still reveals while scrolling.
let returning = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'back_forward';
const seen = (el: HTMLElement) => returning && el.getBoundingClientRect().top < innerHeight;

// The first time GSAP moves an element it reads the element's transform, and while doing so writes
// `translate`, `rotate` and `scale: none` onto it (it folds those into its own transform). Done
// element by element, every read came after the last element's write, and each one made the
// browser restyle the page. Writing those first (where the stylesheet sets none of them) and then
// letting GSAP read every element in one go costs a single restyle; GSAP keeps what it read.
function primeTransforms(els: HTMLElement[]) {
  if (!els.length) return;
  const plain = els.filter((el) => {
    const cs = getComputedStyle(el);
    return cs.translate === 'none' && cs.rotate === 'none' && cs.scale === 'none';
  });
  plain.forEach((el) => {
    el.style.translate = el.style.rotate = el.style.scale = 'none';
  });
  els.forEach((el) => gsap.getProperty(el, 'x'));
}

export function initReveals(root: ParentNode = document) {
  if (reduced) return;
  // only the first pass on the page counts as "coming back"
  queueMicrotask(() => (returning = false));

  // --- text
  root.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    if (el.dataset.splitDone) return;
    el.dataset.splitDone = '1';
    const mode = el.dataset.split === 'chars' ? 'chars' : el.dataset.split === 'words' ? 'words' : 'lines';
    const delay = num(el.dataset.delay, 0);
    SplitText.create(el, {
      type: mode === 'chars' ? 'words,chars' : mode,
      mask: mode,
      autoSplit: mode === 'lines',
      linesClass: 'sl',
      wordsClass: 'sw',
      charsClass: 'sc',
      onSplit(self) {
        const targets = mode === 'chars' ? self.chars : mode === 'words' ? self.words : self.lines;
        primeTransforms(targets as HTMLElement[]);
        // fromTo, not from: a from() tween takes its start state off again when it begins, to read
        // where each piece really sits, and those reads (one per letter, a frame apart) each made the
        // browser restyle the page; here the end is given, so nothing is read again
        return gsap.fromTo(targets, { yPercent: 112, ...UNSNAP.from }, {
          yPercent: 0,
          ...UNSNAP.text,
          duration: mode === 'chars' ? 1 : 1.15,
          ease: 'expo.out',
          stagger: mode === 'chars' ? 0.028 : mode === 'words' ? 0.04 : 0.085,
          delay,
          scrollTrigger: { trigger: el, start: 'top 94%', once: true },
        });
      },
    });
  });

  // --- blocks
  // Setting up every block's animation at once used to freeze the start of a page (the work page
  // has over forty cards): GSAP reads an element's style before it writes to it, and each read
  // after another element's write made the browser restyle the page. So it goes in steps: measure
  // everything, let GSAP read the elements it will move (primeTransforms), write every start state
  // straight onto the elements, and only then make the animations, with immediateRender off, so
  // none of them touches its element before it plays.
  type Job = {
    el: HTMLElement;
    kind: 'clip' | 'grow' | 'up';
    delay: number;
    radius: number;
    shift: number;
    after: HTMLElement[];
    inner: HTMLElement | null;
    zoom: boolean;
    /** already on screen when the page starts: plays straight away, not when scrolled to */
    near: boolean;
  };
  const jobs: Job[] = [];
  const fresh = [...root.querySelectorAll<HTMLElement>('[data-reveal]')].filter((el) => !el.dataset.revealDone);
  fresh.forEach((el) => {
    if (seen(el)) return;
    const kind = el.dataset.reveal === 'clip' ? 'clip' : el.dataset.reveal === 'grow' ? 'grow' : 'up';
    // (something at the very bottom of the first screen, like the hero's last row, sits below the
    // scroll start and would otherwise wait for a scroll before it showed)
    const near = el.getBoundingClientRect().top < innerHeight;
    const job: Job = { el, kind, delay: num(el.dataset.delay, 0), radius: 0, shift: 0, after: [], inner: null, zoom: false, near };
    if (kind === 'clip') {
      job.radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      job.inner = el.querySelector<HTMLElement>('img, video');
      job.zoom = !!job.inner && !job.inner.hasAttribute('data-parallax');
    } else if (kind === 'grow') {
      job.shift = el.offsetWidth + (parseFloat(getComputedStyle(el.parentElement!).columnGap) || 0);
      for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
        if (n instanceof HTMLElement && Math.abs(n.offsetTop - el.offsetTop) < el.offsetHeight) job.after.push(n);
      }
    }
    jobs.push(job);
  });
  // marked only now: the stylesheet looks at this attribute, so marking each one while measuring
  // made the browser restyle the page before every next measurement
  fresh.forEach((el) => (el.dataset.revealDone = '1'));

  primeTransforms(jobs.flatMap((j) => (j.kind === 'up' ? [j.el] : j.kind === 'grow' ? j.after : j.zoom ? [j.inner!] : [])));

  const hide = (el: HTMLElement) => {
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
  };
  // (a picture is never clipped away altogether: the browser would not load a lazy one then)
  // (the pictures' clips are written the way the browser gives them back, three values and no empty
  // radius: told apart from what it reads, GSAP measured every one of them to convert its units)
  const clip = (j: Job, top: number) => `inset(${top}% 0% 0%${j.radius ? ` round ${j.radius}px` : ''})`;
  const clipFrom = (j: Job) => (j.kind === 'clip' ? clip(j, 88) : 'inset(-3px 100% -3px -3px round 999px)');
  jobs.forEach((j) => {
    const { el, inner } = j;
    if (j.kind === 'clip') {
      el.style.clipPath = clipFrom(j);
      el.style.opacity = '0';
      if (inner && j.zoom) inner.style.transform = 'translateY(14%) scale(1.22)';
    } else if (j.kind === 'grow') {
      el.style.clipPath = clipFrom(j);
      hide(el);
      j.after.forEach((n) => (n.style.transform = `translateX(${-j.shift}px)`));
    } else {
      hide(el);
      el.style.transform = 'translateY(36px)';
    }
  });

  const later = { immediateRender: false };
  jobs.forEach((j) => {
    const { el, delay, inner, zoom, after, shift } = j;
    const st = j.near ? undefined : { trigger: el, start: 'top 92%', once: true };
    const from = clipFrom(j);
    if (j.kind === 'clip') {
      // Pictures are pulled up from their bottom edge, like the strips of the home page's work
      // section, and settle from a soft zoom.
      const tl = gsap.timeline({
        delay,
        scrollTrigger: st,
        onComplete: () => {
          gsap.set(el, { clearProps: 'clipPath,opacity' });
          // (by hand: to clear a transform, GSAP lays the page out; it knows this one as back at 0)
          if (inner && zoom) ['transform', 'translate', 'rotate', 'scale'].forEach((p) => inner.style.removeProperty(p));
        },
      });
      tl.fromTo(el, { clipPath: from }, { clipPath: clip(j, 0), duration: 1.25, ease: 'expo.out', ...later }, 0);
      tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power1.out', ...later }, 0);
      if (inner && zoom) tl.fromTo(inner, { scale: 1.22, yPercent: 14 }, { scale: 1, yPercent: 0, duration: 1.6, ease: 'expo.out', ...later }, 0);
      reveals.set(el, tl);
    } else if (j.kind === 'grow') {
      // Something set between words (the inner pages' title capsule): the words around it first
      // read as one phrase, then it opens up and pushes the ones after it apart. Only a clip and
      // transforms move (no width), so nothing is laid out again while it plays: the capsule keeps
      // its size and is uncovered from its left edge, while what follows it on its line slides
      // from where the capsule starts to its own place. It fades in as it starts to open (closed,
      // its outline would show as a thin line between the words). The clip reaches a few pixels
      // past the edges, so the outline is not cut off at the end.
      const tl = gsap.timeline({
        delay,
        scrollTrigger: st,
        onComplete: () => {
          // the words after it keep their (zero) move, so they stay on their layer (see UNSNAP)
          gsap.set(el, { clearProps: 'clipPath,opacity,visibility' });
        },
      });
      tl.fromTo(el, { clipPath: from }, { clipPath: 'inset(-3px -2% -3px -3px round 999px)', duration: 1.15, ease: 'expo.inOut', ...later }, 0);
      tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, ease: 'power1.in', ...later }, 0.12);
      if (after.length) tl.fromTo(after, { x: -shift, ...UNSNAP.from }, { x: 0, ...UNSNAP.text, duration: 1.15, ease: 'expo.inOut', ...later }, 0);
    } else {
      gsap.fromTo(el, { autoAlpha: 0, y: 36, ...UNSNAP.from }, { autoAlpha: 1, y: 0, ...UNSNAP.to, duration: 1.1, ease: 'expo.out', delay, scrollTrigger: st, ...later });
    }
  });

  // --- parallax inside frames
  root.querySelectorAll<HTMLElement>('[data-parallax]').forEach((el) => {
    const amount = num(el.dataset.parallax, 0.1);
    gsap.fromTo(
      el,
      { yPercent: -amount * 100, scale: 1 + amount * 2 },
      { yPercent: amount * 100, scale: 1 + amount * 2, ease: 'none', scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } },
    );
  });

  // --- elements that drift at their own speed (data-drift="-60" = moves 60px up over its pass)
  root.querySelectorAll<HTMLElement>('[data-drift]').forEach((el) => {
    const px = num(el.dataset.drift, -40);
    gsap.fromTo(el, { y: -px }, { y: px, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.6 } });
  });

  // --- kinetic type: scroll stretches the letterforms
  const kinetic = [...root.querySelectorAll<HTMLElement>('[data-kinetic]')];
  if (kinetic.length) initKinetic(kinetic);

  // --- paragraph that lights up word by word
  root.querySelectorAll<HTMLElement>('[data-scrub-words]').forEach((el) => {
    const split = SplitText.create(el, { type: 'words', wordsClass: 'sw' });
    gsap.fromTo(
      split.words,
      { opacity: 0.16 },
      { opacity: 1, ease: 'none', stagger: 0.5, scrollTrigger: { trigger: el, start: 'top 82%', end: 'bottom 45%', scrub: 0.4 } },
    );
  });
}

/* Kinetic type (data-kinetic="from,to" on a line): scrolling it into place moves the font's width
   axis from one value to the other. The axis moves in whole steps: every new value is a new font
   instance to build and a line to shape and lay out again (scrubbed freely that cost about 75ms of
   layout a second while the Services lines scrolled by, on top of building the fonts). Between two
   steps each part of the line (the line itself, or with [data-kinetic-parts] its children: a
   Services word and its picture window, whose width follows the same value) is stretched from its
   left edge by what it would have gained, and slid along by what the parts before it gained, less
   half of what the whole line gained (the lines are centred). So only transforms change between
   two steps, and the type still moves smoothly with the scroll. A part marked
   [data-kinetic-hold] (the window) undoes the stretch on what is inside it, so its picture keeps
   its shape; a part that is shut at a step (no width to stretch) moves the step one towards the
   scroll value instead. The parts' widths come from measuring them at three values of the axis once
   the page is idle, and again after a resize; until then the steps show as they are. */
function initKinetic(els: HTMLElement[]) {
  type K = {
    el: HTMLElement;
    parts: HTMLElement[];
    held: (HTMLElement | null)[];
    v: number;
    shown: number;
    at: number[];
    w: number[][] | null;
  };
  // a part's width at a value of the axis: straight between the measured ones
  const widthAt = (k: K, i: number, v: number) => {
    const w = k.w![i];
    const j = v <= k.at[1] ? 0 : 1;
    const a = k.at[j], b = k.at[j + 1];
    return b === a ? w[j] : w[j] + ((w[j + 1] - w[j]) * (v - a)) / (b - a);
  };
  const place = (k: K) => {
    let s = Math.round(k.v);
    if (k.w && s !== k.v && k.parts.some((_, i) => widthAt(k, i, s) < 0.5 && widthAt(k, i, k.v) >= 0.5)) s += Math.sign(k.v - s);
    if (s !== k.shown) {
      k.shown = s;
      k.el.style.setProperty('--wdth', String(s));
    }
    if (!k.w) return;
    const gains = k.parts.map((_, i) => widthAt(k, i, k.v) - widthAt(k, i, s));
    let x = -gains.reduce((a, b) => a + b, 0) / 2;
    k.parts.forEach((part, i) => {
      const drawn = widthAt(k, i, s);
      const sx = drawn > 0.5 ? 1 + gains[i] / drawn : 1;
      part.style.transform = `translateX(${x.toFixed(2)}px) scaleX(${sx.toFixed(5)})`;
      const held = k.held[i];
      if (held) held.style.transform = `scaleX(${(1 / sx).toFixed(5)})`;
      x += gains[i];
    });
  };
  const all: K[] = els.map((el) => {
    const [from, to] = (el.dataset.kinetic || '75,125').split(',').map(Number);
    const parts = el.hasAttribute('data-kinetic-parts') ? ([...el.children] as HTMLElement[]) : [el];
    const k: K = {
      el,
      parts,
      held: parts.map((part) => (part.hasAttribute('data-kinetic-hold') ? (part.firstElementChild as HTMLElement | null) : null)),
      v: from,
      shown: Math.round(from),
      at: [Math.min(from, to), Math.round((from + to) / 2), Math.max(from, to)],
      w: null,
    };
    el.style.setProperty('--wdth', String(k.shown));
    const value = { v: from };
    gsap.fromTo(
      value,
      { v: from },
      {
        v: to,
        ease: 'none',
        scrollTrigger: { trigger: el, start: 'top 100%', end: 'top 30%', scrub: 0.5 },
        onUpdate: () => {
          k.v = value.v;
          place(k);
        },
      },
    );
    return k;
  });
  // all lines at one value, then all read: one layout per value (laid-out widths, so neither the
  // stretch nor the intro's zoom counts; whole pixels are close enough at these sizes)
  const measure = () => {
    const live = all.filter((k) => k.el.offsetWidth > 0);
    if (!live.length) return;
    const widths = [0, 1, 2].map((j) => {
      live.forEach((k) => k.el.style.setProperty('--wdth', String(k.at[j])));
      return live.map((k) => k.parts.map((part) => part.offsetWidth));
    });
    live.forEach((k, i) => {
      k.w = k.parts.map((_, p) => widths.map((row) => row[i][p]));
      k.el.style.setProperty('--wdth', String(k.shown));
      place(k);
    });
  };
  const later = () => ('requestIdleCallback' in window ? requestIdleCallback(measure, { timeout: 2500 }) : setTimeout(measure, 1200));
  (document.fonts?.ready ?? Promise.resolve()).then(later);
  let resized = 0;
  addEventListener('resize', () => {
    clearTimeout(resized);
    resized = window.setTimeout(later, 300);
  });
}

export function initMarquees() {
  document.querySelectorAll<HTMLElement>('[data-marquee]').forEach((el) => {
    const track = el.querySelector<HTMLElement>('[data-marquee-track]');
    if (!track || reduced) return;
    const originals = [...track.children] as HTMLElement[];
    originals.forEach((node) => {
      const clone = node.cloneNode(true) as HTMLElement;
      clone.setAttribute('aria-hidden', 'true');
      clone.querySelectorAll<HTMLElement>('a, button').forEach((a) => (a.tabIndex = -1));
      clone.querySelectorAll('[data-cover]').forEach((c) => c.removeAttribute('data-cover'));
      track.appendChild(clone);
    });
    el.classList.add('is-live');
    const base = num(el.dataset.speed, 0.7);
    const dir = el.dataset.dir === 'right' ? 1 : -1;
    let x = 0;
    let half = 0;
    let boost = 0;
    let hold = 1;
    let holdTarget = 1;
    let visible = true;
    const measure = () => (half = track.scrollWidth / 2);
    measure();
    new ResizeObserver(measure).observe(track);
    new IntersectionObserver(([e]) => (visible = e.isIntersecting), { rootMargin: '20%' }).observe(el);
    if (el.hasAttribute('data-marquee-pause')) {
      el.addEventListener('pointerenter', () => (holdTarget = 0.12));
      el.addEventListener('pointerleave', () => (holdTarget = 1));
    }
    // scrolling nudges the strip along, gently and never past a limit; touch scrolling (with its
    // momentum) reports far larger speeds than a mouse wheel, so it counts for much less
    const touch = !finePointer;
    const gain = touch ? 0.08 : 0.35;
    const most = touch ? 1.6 : 9;
    // scroll speed without smooth scrolling: measured in the scroll event (reading the position in
    // the animation frame, after other elements have changed, would force a full layout every frame)
    let lastY = scrollY;
    let nativeV = 0;
    if (!lenis) {
      addEventListener(
        'scroll',
        () => {
          nativeV = scrollY - lastY;
          lastY = scrollY;
        },
        { passive: true },
      );
    }
    gsap.ticker.add((_t, dt) => {
      if (!visible || !half) return;
      const v = lenis ? lenis.velocity : nativeV;
      nativeV *= 0.85;
      boost += (gsap.utils.clamp(-most, most, v * gain) - boost) * 0.1;
      hold += (holdTarget - hold) * 0.08;
      x += dir * (base + Math.abs(boost)) * hold * (dt / 16.67);
      if (x <= -half) x += half;
      if (x > 0) x -= half;
      // one transform on the track only (a CSS variable here would restyle every card each frame)
      track.style.transform = `translate3d(${x.toFixed(2)}px,0,0) skewX(${gsap.utils.clamp(-7, 7, boost * 0.35).toFixed(2)}deg)`;
    });
  });
}

export function initMagnetic() {
  if (reduced || !finePointer) return;
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const strength = num(el.dataset.magnetic, 0.3);
    const xTo = gsap.quickTo(el, 'x', { duration: 0.9, ease: 'elastic.out(1, 0.45)' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.9, ease: 'elastic.out(1, 0.45)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - (r.left + r.width / 2)) * strength);
      yTo((e.clientY - (r.top + r.height / 2)) * strength);
    });
    el.addEventListener('pointerleave', () => {
      xTo(0);
      yTo(0);
    });
  });
}

/** Numbers count up from zero when they scroll into view (data-count="43"). */
export function initCounters() {
  if (reduced) return;
  document.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => {
    const end = Number(el.dataset.count);
    if (!Number.isFinite(end)) return;
    const state = { value: 0 };
    el.textContent = '0';
    // (those on the first screen, once the line the page opens with has gone past them)
    onceOpen(() => gsap.to(state, { value: end, duration: 1.8, ease: 'expo.out', delay: passes(el), scrollTrigger: { trigger: el, start: 'top 90%', once: true }, onUpdate: () => (el.textContent = String(Math.round(state.value))) }));
  });
}

/** Frames lean toward the pointer in 3D (data-tilt). */
export function initTilt() {
  if (reduced || !finePointer) return;
  document.querySelectorAll<HTMLElement>('[data-tilt]').forEach((el) => {
    const host = el.closest<HTMLElement>('a') ?? el;
    // set up the first time the pointer arrives (doing it for every card at the start made GSAP
    // read each card's style up front, which held up the page start)
    let rx: gsap.QuickToFunc | null = null;
    let ry: gsap.QuickToFunc | null = null;
    host.addEventListener('pointermove', (e) => {
      if (!rx || !ry) {
        gsap.set(el, { transformPerspective: 900 });
        rx = gsap.quickTo(el, 'rotationX', { duration: 0.7, ease: 'power3' });
        ry = gsap.quickTo(el, 'rotationY', { duration: 0.7, ease: 'power3' });
      }
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      ry(((e.clientX - r.left) / r.width - 0.5) * 9);
      rx(-((e.clientY - r.top) / r.height - 0.5) * 9);
    });
    host.addEventListener('pointerleave', () => {
      rx?.(0);
      ry?.(0);
    });
  });
}

/** How much `el` is scaled on screen (by itself or its parents): its drawn width over its laid-out
 * width. Divide a measured width by it to get the laid-out one: text fitted while the intro's zoom
 * was still on came out too big otherwise (and the word, grown wider, fitted itself again, bigger). */
export const shownScale = (el: HTMLElement) => {
  const w = el.offsetWidth;
  return w ? el.getBoundingClientRect().width / w || 1 : 1;
};

/** Sizes single-line display text so it spans its container exactly (data-fit, optional data-fit-max="vh"). */
export function initFit() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-fit]')];
  if (!els.length) return;
  const widths = new WeakMap<HTMLElement, number>();
  const apply = (el: HTMLElement) => {
    const inner = el.querySelector<HTMLElement>('[data-fit-text]') ?? el;
    const avail = el.clientWidth;
    if (!avail) return;
    widths.set(el, avail);
    const prev = inner.style.fontSize;
    inner.style.fontSize = '100px';
    const range = document.createRange();
    range.selectNodeContents(inner);
    const natural = range.getBoundingClientRect().width / shownScale(el);
    inner.style.fontSize = prev;
    if (!natural) return;
    const maxVh = num(el.dataset.fitMax, 0);
    let size = (100 * avail) / natural;
    if (maxVh) size = Math.min(size, (innerHeight * maxVh) / 100);
    inner.style.fontSize = `${Math.floor(size * 100) / 100}px`;
  };
  els.forEach(apply);
  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (Math.abs((widths.get(el) ?? 0) - el.clientWidth) > 0.5) apply(el);
    }
  });
  els.forEach((el) => ro.observe(el));
  document.fonts?.ready.then(() => els.forEach(apply));
}

export { gsap, ScrollTrigger, SplitText };
