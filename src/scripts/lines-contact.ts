// The end of most pages (LinesContact.astro): rings run out from the button, which is one of the o's
// in "Have a cool project?", and draw the rest of the letters (engrave.ts). They follow it when it
// leans towards the pointer, and every now and then it sends a swell out through them (sea.ts). A page that
// consists of nothing else (data-ct-first: 404) opens with it, as others do with their top (lines.ts).
import { gsap, reduced } from './motion';
import { onceOpen } from './opening';
import { ARRIVAL, beyond } from './sea';
import { engrave, fitting, fontsReady, gauge, near, setLine, FONTS, type Engraving } from './engrave';

/** how often the button sends a wave by itself (seconds) */
const CALL = 6;

const TONE = `
uniform sampler2D uWords;  // the letters
uniform float uSize;       // the button's
uniform float uLit;        // the pointer is on it (0 to 1)

vec4 tone(vec2 s, vec2 p, float seen) {
  float word = texture(uWords, s / uView).r;
  float out_ = max(0., length(s - uMid) - uSize * .5);
  float call = mix(.16, .3, uLit) * exp(-out_ / mix(130., 220., uLit)) * ends;
  return vec4(plain(), mix(call, mix(.74, .95, uLit), word) * smoothstep(0., .7, grow));
}`;

export function initContact() {
  const root = document.querySelector<HTMLElement>('[data-ct]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-ct-canvas]');
  const btn = root?.querySelector<HTMLElement>('[data-ct-btn]');
  if (!root || !canvas || !btn || reduced) return;
  const lines = [...root.querySelectorAll<HTMLElement>('[data-ct-line]')];
  const disc = { x: 0, y: 0, size: 100 };
  let words: WebGLTexture;

  /** A line with the button in place of one of its letters. */
  const setAround = (ctx: CanvasRenderingContext2D, text: string, i: number, x: number, y: number, w: number, h: number) => {
    const size = h * 1.03, air = h * 0.055;
    const free = w - size - air * 2; // what is left for the letters
    const options = FONTS.map((font) => {
      const a = gauge(ctx, font, text.slice(0, i)), b = gauge(ctx, font, text.slice(i + 1));
      return { font, cap: a.cap, a, b, width: a.width + b.width };
    });
    const best = fitting(options, free / h);
    const sx = free / best.width, sy = h / best.cap;
    const letters = (of: string, left: number, at: number) => {
      ctx.save();
      ctx.font = best.font;
      ctx.translate(at, y + h);
      ctx.scale(sx, sy);
      ctx.fillText(of, left, 0);
      ctx.restore();
    };
    letters(text.slice(0, i), best.a.left, x);
    letters(text.slice(i + 1), best.b.left, x + best.a.width * sx + air * 2 + size);
    Object.assign(disc, { x: x + best.a.width * sx + air + size / 2, y: y + h / 2, size });
  };

  const paint = ({ gl, dpr, vw, vh }: Engraving) => {
    const c = document.createElement('canvas');
    c.width = Math.round(vw * dpr);
    c.height = Math.round(vh * dpr);
    const ctx = c.getContext('2d')!;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#fff';
    const all = root.getBoundingClientRect();
    const shown = vw / all.width; // (the intro shows the page a little smaller than it is)
    for (const el of lines) {
      const r = el.getBoundingClientRect();
      if (!r.height) continue; // the other set of lines
      const text = (el.textContent || '').trim().toUpperCase();
      const box = [(r.left - all.left) * shown, (r.top - all.top) * shown, r.width * shown, r.height * shown] as const;
      if (el.dataset.ctLine) setAround(ctx, text, Number(el.dataset.ctLine), ...box);
      else setLine(ctx, text, ...box);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, words);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
    // the button goes where its letter would have been
    Object.assign(btn.style, { left: `${disc.x - disc.size / 2}px`, top: `${disc.y - disc.size / 2}px`, width: `${disc.size}px` });
  };

  const first = root.hasAttribute('data-ct-first');
  const { intro } = window;

  near(root, async () => {
    await fontsReady();
    let lit = 0, over = false;
    let quiet = CALL - 1; // since the last wave
    const e = await engrave(
      root,
      canvas,
      {
        tone: TONE,
        uniforms: ['uWords', 'uSize', 'uLit'],
        fade: [160, 110],
        grow: [1.08, 0.84, 0.04, -0.12],
        rain: [6, 9],
        opens: first,
        fresh({ gl, at, texture }) {
          words = texture(1);
          gl.uniform1i(at('uWords'), 1);
        },
        size(e) {
          paint(e);
          e.gl.uniform1f(e.at('uSize'), disc.size);
          e.gl.uniform2f(e.at('uClear'), disc.size * 0.5, disc.size * 0.5 + 40);
        },
        frame(e, dt) {
          lit += ((over ? 1 : 0) - lit) * (1 - Math.exp(-5 * dt));
          e.state.turn += dt * lit * 1.6; // the rings run faster
          const y = e.top - e.scroll + disc.y;
          quiet += dt;
          if (y > 0 && y < e.screen && quiet > (over ? 1.9 : CALL) && e.run(e.mid.x, e.mid.y, undefined, { size: 0.7 })) quiet = 0;
        },
        draw(e) {
          e.mid.x = disc.x + Number(gsap.getProperty(btn, 'x'));
          e.mid.y = disc.y + Number(gsap.getProperty(btn, 'y'));
          e.gl.uniform1f(e.at('uLit'), lit);
        },
      },
      () => root.classList.remove('is-live'),
    );
    const opens = () => document.documentElement.classList.remove('is-opening');
    if (first) intro?.ready();
    if (!e) return first ? opens() : undefined;
    // (under the intro everything is there already)
    if (!first || intro) e.state.drawn = 1e6;
    root.classList.add('is-live'); // (the button leaves the flow: measured after that)
    e.start();
    e.draw();
    if (first && intro) onceOpen(() => e.arrive(e.vw / 2, e.scroll - e.top + e.screen / 2, beyond(e.vw, e.screen), ARRIVAL, () => {}));
    else if (first) e.open(() => {}, { starts: opens });
    for (const type of ['pointerenter', 'focus']) btn.addEventListener(type, () => ((over = true), (quiet = 99)));
    for (const type of ['pointerleave', 'blur']) btn.addEventListener(type, () => (over = false));
  });
}
