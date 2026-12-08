// The big kinetic word on the home page (and the cover's name). Each letter is a variable-font
// glyph whose width and weight follow the pointer: letters near the cursor swell, the rest give
// way, so a line keeps its length. With no pointer (or on touch) a slow wave runs through it.
// A wordmark is one line, or several (`.wm__line` children, set flush left: the cover's name on a
// computer screen); a line of its own (the element itself) is spread to the full width.
import { gsap, reduced, finePointer, UNSNAP, shownScale } from './motion';

const BASE_W = 100;
const BASE_G = 800;
// a letter's level is how far its width axis stands from the base; its weight follows it
const MOST = 25; // width 75 to 125
const G_PER_W = 420 / 62;
const weightAt = (w: number) => Math.round(gsap.utils.clamp(520, 900, BASE_G + (w - BASE_W) * G_PER_W));
// The axes move in whole steps of the width axis, and a letter is written only when its step
// changes. Every new pair of axis values is a new font instance for the browser to build and shape,
// followed by a layout of the page: with values that never repeat that cost about 7ms a frame on
// Windows (half the main thread while the pointer moved, and the page stuttered). A fixed set of
// values is built once and then reused. Between two steps a letter is stretched by a transform
// (a fraction of a percent) and the letters after it are slid along by what it gained, so the word
// still moves every frame, as smoothly as with free values.
// Widths are measured at these levels (the weight stops growing a little under 15) and taken as
// straight in between.
const KNOTS = [-MOST, 0, 15, MOST];

export function initWordmark() {
  document.querySelectorAll<HTMLElement>('[data-wordmark]').forEach((el) => {
    const lineEls = [...el.querySelectorAll<HTMLElement>('.wm__line')];
    const lines = lineEls.length ? lineEls : [el];
    // each line's boxes (a word space, .wm__l--gap, has no letter in it: it counts for the fit and
    // the spacing but does not move) and the letters, in reading order
    const slotsOf = lines.map((line) => [...line.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains('wm__l')));
    const outers: HTMLElement[] = [];
    const inners: HTMLElement[] = [];
    const lineOf: number[] = [];
    const slotOf: number[] = [];
    const inLine: number[] = [];
    slotsOf.forEach((slots, l) => {
      let k = 0;
      slots.forEach((slot, s) => {
        const inner = slot.firstElementChild;
        if (!(inner instanceof HTMLElement)) return;
        outers.push(slot);
        inners.push(inner);
        lineOf.push(l);
        slotOf.push(s);
        inLine.push(k++);
      });
    });
    const n = inners.length;
    if (!n) return;

    const shown = new Array<number>(n).fill(NaN);
    const setStep = (i: number, s: number) => {
      shown[i] = s;
      const w = BASE_W + s;
      inners[i].style.fontVariationSettings = `"wdth" ${w}, "wght" ${weightAt(w)}`;
    };

    // each letter's width at the knots (px, at the fitted size), its centre (0 to 1 across the
    // word, for the pointer) and whether its line is spread to the full width
    const widths = KNOTS.map(() => new Float64Array(n));
    const centre = new Float64Array(n).fill(0.5);
    const spread = lines.map(() => false);
    // the letter's width at a level, on straight lines between the knots
    const widthAt = (i: number, v: number) => {
      let k = 0;
      while (k < KNOTS.length - 2 && v > KNOTS[k + 1]) k++;
      const a = KNOTS[k], b = KNOTS[k + 1];
      return widths[k][i] + ((widths[k + 1][i] - widths[k][i]) * (v - a)) / (b - a);
    };
    const tx = new Float64Array(n).fill(NaN), sx = new Float64Array(n).fill(NaN);

    // size the word so its longest line fills the row at its resting width
    let lastWidth = 0;
    let box: DOMRect | null = null; // where the word is, for the pointer (measured when needed)
    const fit = () => {
      const avail = el.clientWidth;
      if (!avail) return;
      lastWidth = avail;
      box = null;
      // measured without the stretch (a transform would count in the boxes read here)
      outers.forEach((o) => (o.style.transform = ''));
      tx.fill(NaN);
      sx.fill(NaN);
      el.style.fontSize = '100px';
      const k = shownScale(el);
      KNOTS.forEach((v, j) => {
        if (v === 0) return;
        for (let i = 0; i < n; i++) setStep(i, v);
        for (let i = 0; i < n; i++) widths[j][i] = outers[i].getBoundingClientRect().width / k;
      });
      for (let i = 0; i < n; i++) setStep(i, 0);
      const rest = widths[KNOTS.indexOf(0)];
      let natural = 0;
      slotsOf.forEach((slots) => {
        natural = Math.max(natural, slots.reduce((sum, o) => sum + o.getBoundingClientRect().width, 0) / k);
      });
      for (let i = 0; i < n; i++) rest[i] = outers[i].getBoundingClientRect().width / k;
      if (!natural) return;
      const size = ((100 * avail) / natural) * 0.985;
      el.style.fontSize = `${size}px`;
      widths.forEach((row) => row.forEach((w, i) => (row[i] = (w * size) / 100)));
      lines.forEach((line, l) => (spread[l] = line === el && getComputedStyle(el).justifyContent === 'space-between'));
      const r = el.getBoundingClientRect();
      for (let i = 0; i < n; i++) {
        const o = outers[i].getBoundingClientRect();
        centre[i] = (o.left + o.width / 2 - r.left) / r.width;
      }
    };
    fit();
    new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - lastWidth) > 0.5) fit();
    }).observe(el);
    document.fonts?.ready.then(fit);

    if (reduced) return;
    // fromTo, not from: a from() re-reads every letter's place as it starts (see motion.ts)
    gsap.fromTo(inners, { yPercent: 118, ...UNSNAP.from }, { yPercent: 0, ...UNSNAP.text, duration: 1.35, ease: 'expo.out', stagger: 0.055, delay: 0.3 });

    const level = new Array<number>(n).fill(0);
    let pointerX = 0.5;
    let active = 0;
    let activeTarget = 0;
    let visible = true;
    const zone = el.closest<HTMLElement>('[data-wordmark-zone]') ?? el;
    if (finePointer) {
      // only the word's left edge and width matter, and scrolling does not change them: measure
      // again after a resize, or after a second (the intro's zoom), not on every move
      let boxAt = 0;
      zone.addEventListener('pointermove', (e) => {
        if (!box || e.timeStamp - boxAt > 1000) {
          box = el.getBoundingClientRect();
          boxAt = e.timeStamp;
        }
        pointerX = (e.clientX - box.left) / box.width;
        activeTarget = 1;
      });
      zone.addEventListener('pointerleave', () => (activeTarget = 0));
    }
    new IntersectionObserver(([entry]) => (visible = entry.isIntersecting)).observe(el);

    // touch screens: while the page is being scrolled the wave keeps moving but updates every third
    // frame (each change re-shapes the big variable-font letters, which is heavy for a phone mid-scroll)
    let scrolledAt = 0;
    let tick = 0;
    if (!finePointer) addEventListener('scroll', () => (scrolledAt = performance.now()), { passive: true });

    const SIGMA = 0.17;
    const raw = new Array<number>(n).fill(0);
    const mean = lines.map(() => 0);
    const count = lines.map((_, l) => lineOf.filter((x) => x === l).length);
    const gain = new Float64Array(n);
    gsap.ticker.add((time) => {
      if (!visible || document.hidden || !lastWidth) return;
      if (scrolledAt && performance.now() - scrolledAt < 220 && tick++ % 3) return;
      active += (activeTarget - active) * 0.06;
      mean.fill(0);
      for (let i = 0; i < n; i++) {
        const d = pointerX - centre[i];
        const near = Math.exp(-(d * d) / (2 * SIGMA * SIGMA));
        const wave = 0.5 + 0.5 * Math.sin(time * 0.9 - inLine[i] * 0.75 - lineOf[i] * 0.9);
        raw[i] = wave * 0.55 * (1 - active) + near * active;
        mean[lineOf[i]] += raw[i] / count[lineOf[i]];
      }
      for (let i = 0; i < n; i++) {
        level[i] += (gsap.utils.clamp(-MOST, MOST, (raw[i] - mean[lineOf[i]]) * 62) - level[i]) * 0.09;
        const s = Math.round(level[i]);
        if (s !== shown[i]) setStep(i, s);
        // what the letter's width is short of (or past) its level, at the step it is drawn at
        gain[i] = widthAt(i, level[i]) - widthAt(i, s);
      }
      // stretch each letter by its gain and slide the ones after it along; on a spread line the
      // spaces between the boxes give back what the letters gained, as the layout would
      let l = -1, run = 0, give = 0;
      for (let i = 0; i < n; i++) {
        if (lineOf[i] !== l) {
          l = lineOf[i];
          run = 0;
          give = 0;
          if (spread[l]) {
            for (let j = i; j < n && lineOf[j] === l; j++) give += gain[j];
            give /= Math.max(1, slotsOf[l].length - 1);
          }
        }
        const x = run - slotOf[i] * give;
        const drawn = widthAt(i, shown[i]);
        let scale = drawn > 0 ? 1 + gain[i] / drawn : 1;
        // never exactly 1: a layer that is only shifted is drawn at whole pixels (see UNSNAP)
        if (Math.abs(scale - 1) < 0.0001) scale = 1.0001;
        run += gain[i];
        if (Math.abs(x - tx[i]) < 0.004 && Math.abs(scale - sx[i]) < 0.00002) continue;
        tx[i] = x;
        sx[i] = scale;
        outers[i].style.transform = `translateX(${x.toFixed(3)}px) scaleX(${scale.toFixed(5)})`;
      }
    });
  });
}
