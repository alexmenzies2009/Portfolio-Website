// The About section's sentence on the home page (LinesAbout.astro), drawn by the rings that run on down from
// the header (engrave.ts). At the bottom of the screen they are hairlines; on their way up they swell
// into letters until they touch and it is plain type.
//
// The real text stays where it is, for reading and marking; what is drawn is painted after it, letter
// by letter where each of them stands.
import { reduced } from './motion';
import { engrave, fontsReady, logoSpot, near, type Engraving } from './engrave';

const TONE = `
uniform sampler2D uText;   // the letters

vec4 tone(vec2 s, vec2 p, float seen) {
  float t = texture(uText, s / uView).r;
  float full = smoothstep(.45, 1., grow);
  whole = smoothstep(.7, 1., full);
  cover = t;
  return vec4(plain(), t * mix(.66 * smoothstep(0., .5, grow), 1.3, full));
}`;

export function initAbout() {
  const root = document.querySelector<HTMLElement>('[data-ab]');
  const canvas = root?.querySelector<HTMLCanvasElement>('[data-ab-canvas]');
  const text = root?.querySelector<HTMLElement>('[data-ab-text]');
  if (!root || !canvas || !text || reduced) return;
  let letters: WebGLTexture;
  let logo = logoSpot();

  /** Paints the letters, on a canvas as large as the section. */
  const paint = (e: Engraving) => {
    const c = document.createElement('canvas');
    c.width = canvas.width;
    c.height = canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.scale(e.dpr, e.dpr);
    const all = root.getBoundingClientRect();
    const shown = e.vw / all.width; // (the intro may show the page a little smaller than it is)
    const style = getComputedStyle(text);
    ctx.font = `${style.fontWeight} ${style.fontSize} 'Mona Sans Variable', sans-serif`;
    ctx.fillStyle = '#fff';
    const rise = ctx.measureText('H').fontBoundingBoxAscent;
    const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      for (let i = 0; i < node.length; i++) {
        if (!node.data[i].trim()) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        ctx.fillText(node.data[i], (r.left - all.left) * shown, (r.top - all.top) * shown + rise);
      }
    }
    const { gl } = e;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, letters);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
  };

  near(root, async () => {
    await fontsReady();
    const e = await engrave(
      root,
      canvas,
      {
        tone: TONE,
        uniforms: ['uText'],
        fade: [140, 140],
        grow: [1, 0.64, 0.12, -0.06],
        still: true,
        fresh({ gl, at, texture }) {
          letters = texture(1);
          gl.uniform1i(at('uText'), 1);
        },
        size(e) {
          logo = logoSpot();
          paint(e);
        },
        draw(e) {
          e.mid.x = logo.x;
          e.mid.y = logo.y - e.top;
        },
      },
      () => root.classList.remove('is-live'),
    );
    if (!e) return;
    e.state.drawn = 1e6;
    e.start();
    e.draw();
    root.classList.add('is-live');
  });
}
