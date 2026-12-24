// The line a page opens with: the front of the swell that runs out from the logo over the whole screen
// (engrave.ts), or, on arrival, of the one on whose back the intro goes (loader.ts). What comes in on
// the first screen (the work page's pictures, say) does so once it has gone past.
const html = document.documentElement;

/** where on the screen it set out, when, and how long it takes to get somewhere (px, seconds) */
let line: { x: number; y: number; at: number; time(far: number): number } | undefined;

/** It sets out now, from a spot on the screen. */
export function setsOut(x: number, y: number, time: (far: number) => number) {
  line = { x, y, at: performance.now(), time };
}

/** Does something once it has set out (at once, if there is none to come). */
export function onceOpen(then: () => void) {
  const due = () => html.classList.contains('is-loading') || html.classList.contains('is-opening');
  if (!due()) return then();
  const wait = new MutationObserver(() => {
    if (due()) return;
    wait.disconnect();
    then();
  });
  wait.observe(html, { attributes: true, attributeFilter: ['class'] });
}

/** How long until it has gone past an element, or the middle of what is seen of it (seconds). 0: it has,
    there is none, or the element is not on the screen. */
export function passes(el: Element) {
  if (!line) return 0;
  const gone = (performance.now() - line.at) / 1000;
  if (gone > 4) return 0;
  const r = el.getBoundingClientRect();
  if (r.top >= innerHeight || r.bottom <= 0) return 0;
  const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2;
  const y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
  return Math.max(0, line.time(Math.hypot(x - line.x, y - line.y)) - gone);
}
