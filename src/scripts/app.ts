// Runs on every page.
import { initSmoothScroll, initReveals, initMarquees, initMagnetic, initTilt, initCounters, initFit, ScrollTrigger } from './motion';
import { initCursor, initAccent, initClock, initRotators, initLightbox, initImages, initEffects, initTheme, initScramble, initPulseColours } from './ui';
import { initMenu } from './menu';
import { initWordmark } from './wordmark';
import { runLoader } from './loader';
import { initFields } from './field';
import { initStrings } from './strings';
import { initGlow } from './glow';
import { initRipple } from './ripple';
import { initStretch } from './stretch';

// ScrollTrigger re-measures every scroll animation by itself on DOMContentLoaded and on load, and
// each re-measure restyles every animated element on the page: those fell right in the middle of
// the opening animations and made them hitch. The page measures once when it starts (below), and
// again later only if its height has actually changed (fonts arriving late, say); images never
// move the layout (they all carry their size). Resizes and tab switches still re-measure.
ScrollTrigger.config({ autoRefreshEvents: 'visibilitychange,resize' });
let measuredHeight = -1;
const remeasureIfMoved = () => {
  if (measuredHeight < 0) return; // not started yet: the start measures anyway
  // the intro's zoom scales the page: measured now, it would keep the wrong sizes (the intro asks
  // again when it is gone)
  if (document.documentElement.classList.contains('is-loading')) return;
  const h = document.documentElement.scrollHeight;
  if (h === measuredHeight) return;
  measuredHeight = h;
  ScrollTrigger.refresh();
};

initSmoothScroll();
initCursor();
initAccent();
initClock();
initMenu();
initEffects();
initTheme();
initFields();
initScramble();
initLightbox();

// The page starts once the browser has finished loading its fonts. Going from page to page they
// are already downloaded and usable at once, but the browser still announces them as loaded a moment
// later, and SplitText splits its lines again at that announcement (and the page was measured
// again): that fell right in the middle of the opening animations, which hitched (the title capsule
// most of all). Until the page starts, the parts that animate in stay hidden (global.css), so
// waiting shows nothing out of place.
function whenFontsReady(run: () => void) {
  const fonts = document.fonts;
  if (!fonts || fonts.status === 'loaded') return run();
  let started = false;
  const go = () => {
    if (started) return;
    started = true;
    run();
  };
  fonts.ready.then(go, go);
  setTimeout(go, 900); // a font that never arrives must not hold the page
}

// On the first page of a visit the intro plays first; the page starts as it leaves and animates in
// through the window it opens.
runLoader(
  (started) =>
    whenFontsReady(() => {
      start();
      started();
    }),
  () => requestAnimationFrame(remeasureIfMoved),
);

function start() {
  initFit(); // sizes first, so text is split and measured at its final size
  initWordmark();
  initReveals();
  initMarquees();
  initMagnetic();
  initTilt();
  initCounters();
  initRotators();
  initPulseColours();
  initStrings();
  initGlow();
  initRipple();
  initStretch();
  initImages();
  // start states are set: show the page (where a swell opens it, once that runs over it, lines.ts; if it
  // takes too long to set out it does not wait)
  const { classList } = document.documentElement;
  classList.add('is-ready');
  const open = () => classList.remove('is-opening');
  if (document.querySelector('[data-opens]')) setTimeout(open, 1600);
  else open();
  ScrollTrigger.refresh();
  measuredHeight = document.documentElement.scrollHeight;
  // the intro leaves once what the page shows first is there: on most pages lines.ts says so (on the
  // Playground playground.ts, on 404 lines-contact.ts)
  if (!document.querySelector('[data-lines], [data-pg], [data-ct-first]')) window.intro?.ready();
}

document.fonts?.ready.then(() => requestAnimationFrame(remeasureIfMoved));
addEventListener('load', () => requestAnimationFrame(remeasureIfMoved));
