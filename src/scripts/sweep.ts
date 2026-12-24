// The swell a page opens with, where its top is not drawn in lines (the Playground, whose top is a canvas
// of its own): going from page to page it runs out from the logo over the whole screen, as it does on
// every other page (lines.ts), and the page comes to light on its back. Nothing of it stays.
//
// `[data-sweep]` (with a canvas in it) lies over the top of the page, a screen high; while the page
// waits for it (html.is-opening) it is black. `sweep(ready)` sets it out once `ready` says that what is
// to be seen is there; if that takes too long (app.ts takes is-opening off after 1.6s), the page is
// simply there.
import { gsap, reduced } from './motion';
import { engrave, logoSpot } from './engrave';

const TONE = `
vec4 tone(vec2 s, vec2 p, float seen) {
  return vec4(plain(), 0.);
}`;

export async function sweep(ready: Promise<unknown>) {
  const html = document.documentElement;
  const root = document.querySelector<HTMLElement>('[data-sweep]');
  const canvas = root?.querySelector('canvas');
  const opening = () => html.classList.contains('is-opening');
  const gone = () => {
    html.classList.remove('is-opening');
    if (root) root.hidden = true;
  };
  if (!root || !canvas || reduced || !opening()) return gone();
  const e = await engrave(
    root,
    canvas,
    {
      tone: TONE,
      clear: [46, 130],
      // (no faint rings stay behind it)
      fade: [1e5, 1e5],
      still: true,
      opens: true,
      size(e) {
        e.mid = logoSpot();
      },
    },
    gone,
  );
  await ready;
  if (!e || !opening()) return gone();
  e.spread(true, 0);
  e.start();
  e.open(
    () => {
      e.spread(false);
      root.hidden = true;
      // (it is not needed again)
      gsap.delayedCall(0.2, () => e.gl.getExtension('WEBGL_lose_context')?.loseContext());
    },
    { starts: () => html.classList.remove('is-opening') },
  );
}
