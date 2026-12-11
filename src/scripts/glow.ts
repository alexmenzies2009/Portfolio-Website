// The glow of the buttons: under the pointer (or with the keyboard's focus) rings run out from a
// button's edge, as they do from "Let's talk" at the end of the home page (lines-contact.ts), and a
// wave through them now and then parts their colours. Other things can have it too (`data-rings`),
// around themselves or around a part of them (`data-rings-from`). One small canvas, which lies in
// whichever button it is on, so it leans towards the pointer with it. Mouse and keyboard only, not
// with reduced motion.
import { gsap, reduced, finePointer } from './motion';

/** from one ring to the next, and how far out they are to be seen (px) */
const GAP = 5.6, REACH = 84;
/** how many rings run out a second, and how often a wave does (seconds) */
const PACE = 1.9, WAVE = 1.7;
/** the three plates each ring is printed in (as in engrave.ts) */
const PLATES = ['rgb(25 211 224)', 'rgb(255 204 77)', 'rgb(255 122 194)'];
const PAD = REACH + 8;

export function initGlow(selector = 'main .pill, main [data-rings]') {
  if (reduced || !finePointer) return;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'absolute', left: `${-PAD}px`, top: `${-PAD}px`, zIndex: '-1', pointerEvents: 'none', maxWidth: 'none' });

  let on: HTMLElement | null = null; // the button the pointer is on
  let w = 0, h = 0;
  let lit = 0; // how bright it glows
  let turn = 0; // how many rings have run out
  let wave = 0; // how long ago the wave started (seconds)
  let going = false;

  const draw = () => {
    ctx.clearRect(0, 0, w + PAD * 2, h + PAD * 2);
    ctx.globalCompositeOperation = 'screen';
    const front = wave * 120 - 8; // how far out the wave is
    const strong = Math.max(0, 1 - front / (REACH + 30));
    for (let n = 0; n * GAP < REACH; n++) {
      const out = (n + (turn % 1)) * GAP;
      const crest = Math.exp(-(((out - front) / 13) ** 2)) * strong;
      const bright = lit * Math.min(1, out / GAP) * (Math.exp(-out / 30) * 0.95 + crest * 0.55) * Math.max(0, 1 - out / REACH);
      if (bright < 0.012) continue;
      ctx.lineWidth = 0.7 + Math.exp(-out / 26) * 1.5 + crest * 0.8;
      ctx.globalAlpha = Math.min(1, bright);
      PLATES.forEach((plate, i) => {
        const at = out + (i - 1) * (crest * GAP * 0.3 + 0.15) + ctx.lineWidth / 2;
        ctx.strokeStyle = plate;
        ctx.beginPath();
        ctx.roundRect(PAD - at, PAD - at, w + at * 2, h + at * 2, h / 2 + at);
        ctx.stroke();
      });
    }
  };
  const tick = (_: number, ms: number) => {
    const dt = Math.min(ms, 50) / 1000;
    lit += ((on ? 1 : 0) - lit) * (1 - Math.exp(-(on ? 7 : 9) * dt));
    turn += dt * PACE;
    wave += dt;
    if (on && wave > WAVE) wave = 0;
    if (!on && lit < 0.015) {
      going = false;
      gsap.ticker.remove(tick);
      canvas.remove();
      return;
    }
    draw();
  };

  const enter = (btn: HTMLElement) => {
    if (on === btn) return;
    on = btn;
    const from = btn.querySelector<HTMLElement>('[data-rings-from]') ?? btn;
    if (canvas.parentElement !== from) {
      lit = 0;
      w = from.offsetWidth;
      h = from.offsetHeight;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.round((w + PAD * 2) * dpr);
      canvas.height = Math.round((h + PAD * 2) * dpr);
      canvas.style.width = `${w + PAD * 2}px`;
      canvas.style.height = `${h + PAD * 2}px`;
      ctx.scale(dpr, dpr);
      from.style.isolation = 'isolate'; // (the canvas lies behind its label, over its background)
      buttons.forEach((b) => (b.style.zIndex = b === btn ? '0' : '1')); // and behind the button next to it
      from.append(canvas);
    }
    wave = 0;
    if (going) return;
    going = true;
    gsap.ticker.add(tick);
  };
  const leave = (btn: HTMLElement) => {
    if (on === btn) on = null;
  };
  const buttons = document.querySelectorAll<HTMLElement>(selector);
  buttons.forEach((btn) => {
    btn.addEventListener('pointerenter', () => enter(btn));
    btn.addEventListener('pointerleave', () => leave(btn));
    btn.addEventListener('focus', () => btn.matches(':focus-visible') && enter(btn));
    btn.addEventListener('blur', () => leave(btn));
  });
}
