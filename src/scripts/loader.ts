// When the intro leaves. It plays on arrival and on reload, not between pages, and runs by itself while
// the page loads behind it (Intro.astro). Once the fonts are in, the page starts; once it says that
// what it shows first is ready (`window.intro.ready()`, in lines.ts or app.ts), the intro is told to
// leave, and says itself when the page may be seen.
//
// The old home pages keep the one before it, a print proof (IntroProof.astro, motion in global.css
// under "intro"): a window opens from its crop marks out past the screen's edges and the page behind
// grows into place through it (each top-level part of #main is scaled from the screen's centre). There
// the page starts first and the zoom comes after: a page measured while it is scaled would keep the
// wrong sizes (fitted type, scroll positions) after the zoom ends.
import { lockScroll } from './motion';
import { setsOut } from './opening';

declare global {
  interface Window {
    /** the intro (Intro.astro) */
    intro?: {
      /** what the page shows first is ready (the page says so itself) */
      ready(): void;
      isReady: Promise<void>;
      /** it is to leave; `done` once the page may be seen */
      leave(done: () => void): void;
      /** it is over: it goes */
      end(): void;
    };
  }
}

const html = document.documentElement;
/** The print proof: earliest start of the page, in ms from the start of the page load. */
const PLAYED = 1550;
/** A font that never arrives holds the intro no longer than this. */
const FONT_WAIT = 1500;
/** Last resort: never trap the visitor behind the intro. */
const SAFETY = 7000;
/** The page starts this long before the window opens (still covered), so its own entrance is already
 * moving when it shows; opened at once, the window showed an empty page for a moment. */
const HEAD_START = 250;
/** Leaving takes this long at most (global.css: 0.1s delay + 1.1s); past it, end anyway. */
const LEAVE = 1500;
/** The intro: the page starts no earlier than this, and what it shows first may then take this long
 * to be ready. */
const OWN = 900, OWN_WAIT = 2500;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, Math.max(0, ms)));

/**
 * Plays the intro if it is due. `start` starts the page and calls `started` once it has (the intro
 * leaves then); `done` runs when the intro is gone.
 */
export function runLoader(start: (started: () => void) => void, done: () => void = () => {}) {
  const loader = document.querySelector<HTMLElement>('.loader');
  if (!loader || !html.classList.contains('is-loading')) {
    start(() => {});
    done();
    return;
  }
  let begun = false;
  let finished = false;
  let zoomed: HTMLElement[] = [];
  const begin = (then: () => void) => {
    if (begun) return;
    begun = true;
    start(then);
  };
  const finish = () => {
    if (finished) return;
    finished = true;
    begin(() => {});
    html.classList.remove('is-loading', 'is-entering');
    zoomed.forEach((el) => {
      el.removeAttribute('data-intro-zoom');
      el.style.removeProperty('transform-origin');
    });
    window.intro?.end();
    lockScroll(false);
    done();
  };

  const leave = () => {
    if (finished) return;
    // zoom only if nothing will measure the page again soon (a font still loading would)
    if (document.fonts?.status !== 'loading') zoomed = zoomFrom(document.getElementById('main'));
    if (zoomed.length) html.classList.add('is-entering');
    loader.classList.add('is-out');
    // done when the window has opened (the zoom ends with it)
    loader.querySelector('.loader__panel')?.addEventListener('animationend', (e) => {
      if ((e as AnimationEvent).animationName === 'ld-open') finish();
    });
    setTimeout(finish, LEAVE); // in case the end is never reported (a background tab, say)
  };

  lockScroll(true);
  const fonts = document.fonts ? Promise.race([document.fonts.ready, wait(FONT_WAIT)]) : Promise.resolve();
  const own = window.intro;
  Promise.all([fonts, wait((own ? OWN : PLAYED) - performance.now())]).then(() => {
    if (finished) return;
    if (own) {
      // its wave sets out (as in intro.js: how far it gets, how long that takes, and how it picks up speed)
      const opens = () => {
        const far = Math.hypot(innerWidth, innerHeight) / 2 + 190 * Math.max(0.6, Math.sqrt(innerWidth * innerHeight) / 1140);
        setsOut(innerWidth / 2, innerHeight / 2, (px) => 0.03 + 1.35 * Math.min(1, px / far) ** (1 / 1.35));
        finish();
      };
      return begin(() => Promise.race([own.isReady, wait(OWN_WAIT)]).then(() => !finished && own.leave(opens)));
    }
    // the window opens a while after the page starts, so what the page measures straight after
    // starting (once its fonts report in, say) is measured unscaled
    begin(() => setTimeout(() => requestAnimationFrame(leave), HEAD_START));
  });
  setTimeout(finish, SAFETY);
}

/** Marks the parts of `main` on screen for the zoom, each scaled about the screen's centre. Fixed
 * parts (the home page's rail) stay put: scaled, they would be placed against `main`, not the screen. */
function zoomFrom(main: HTMLElement | null): HTMLElement[] {
  if (!main) return [];
  const cx = innerWidth / 2;
  const cy = innerHeight / 2;
  // read everything first, then write
  const parts = [...main.children]
    .filter((el): el is HTMLElement => el instanceof HTMLElement && getComputedStyle(el).position !== 'fixed')
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > 0 && r.top < innerHeight && r.height > 0);
  parts.forEach(({ el, r }) => {
    el.style.transformOrigin = `${cx - r.left}px ${cy - r.top}px`;
    el.setAttribute('data-intro-zoom', '');
  });
  return parts.map((p) => p.el);
}
