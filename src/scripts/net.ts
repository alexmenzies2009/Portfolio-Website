// Tiles as an elastic net ([data-net], the Stack page): around the pointer it stretches, as if something
// pushed up from under it. The hairlines between the tiles give way and the tile under the pointer grows;
// as it moves on, the lines part into their three plates, each a little slower than the one before, like
// the rings of the cursor (ui.ts).
//
// The lines are drawn on a 2D canvas in place of the tiles' borders, only around the pointer; what is in
// a tile ([data-net-in]) is stretched along with it. Where the pointer is nothing is moved at all, so the
// links stay where they are. Mouse only, not with reduced motion.
import { gsap, lenis, reduced, finePointer } from './motion';

/** how much larger things get under the pointer, and how far that reaches (in widths of a tile) */
const MORE = 0.42, REACH = 1.02;
/** how far out of the list it can stretch (px) */
const PAD = 44;
/** the three plates a line is drawn in, and the spring the pointer has each one on */
const PLATES = [
  { colour: '25 211 224', k: 170, c: 19 },
  { colour: '255 204 77', k: 105, c: 14 },
  { colour: '255 122 194', k: 68, c: 11 },
];
/** the spring it swells on */
const SWELL = { k: 95, c: 11 };

export function initNet() {
  if (reduced || !finePointer) return;
  document.querySelectorAll<HTMLElement>('[data-net]').forEach((list) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.className = 'net';
    canvas.setAttribute('aria-hidden', 'true');

    let tiles: { el: HTMLElement; x: number; y: number; w: number; h: number; on: boolean }[] = [];
    let edges: [x0: number, y0: number, x1: number, y1: number][] = [];
    let w = 1, h = 1, dpr = 1, reach = 200;
    /** where the list lies on the page */
    let left = 0, top = 0;
    const lens = PLATES.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    let swell = 0, swellV = 0;
    let pointer: { x: number; y: number } | null = null;
    let drawn: [number, number, number, number] | null = null; // what was drawn last

    /* ---------- the lines ---------- */
    const push = (x: number, y: number, l: { x: number; y: number }) => {
      const dx = x - l.x, dy = y - l.y;
      const g = swell * MORE * Math.exp(-(dx * dx + dy * dy) / (reach * reach));
      return { x: x + dx * g, y: y + dy * g, g };
    };
    const lines = (box: [number, number, number, number]) => {
      const [x0, y0, x1, y1] = box;
      ctx.setTransform(dpr, 0, 0, dpr, PAD * dpr, PAD * dpr);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, y0, x1 - x0, y1 - y0);
      ctx.clip();
      ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineWidth = 1;
      const near = edges.filter(([a, b, c, d]) => c >= x0 - 60 && a <= x1 + 60 && d >= y0 - 60 && b <= y1 + 60);
      PLATES.forEach(({ colour }, i) => {
        const l = lens[i];
        const lit = Math.max(0, Math.min(1, swell));
        const glow = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, reach * 1.5);
        glow.addColorStop(0, `rgb(${colour} / ${0.085 + 0.3 * lit})`);
        glow.addColorStop(1, `rgb(${colour} / 0.085)`);
        ctx.strokeStyle = glow;
        ctx.beginPath();
        for (const [a, b, c, d] of near) {
          const n = 14;
          for (let k = 0; k <= n; k++) {
            const p = push(a + ((c - a) * k) / n, b + ((d - b) * k) / n, l);
            if (k) ctx.lineTo(p.x, p.y);
            else ctx.moveTo(p.x, p.y);
          }
        }
        ctx.stroke();
      });
      ctx.restore();
    };
    const all = (): [number, number, number, number] => [-PAD, -PAD, w + PAD, h + PAD];
    const draw = () => {
      const r = reach * 2.5;
      const now: [number, number, number, number] = [
        Math.max(-PAD, Math.min(...lens.map((l) => l.x)) - r),
        Math.max(-PAD, Math.min(...lens.map((l) => l.y)) - r),
        Math.min(w + PAD, Math.max(...lens.map((l) => l.x)) + r),
        Math.min(h + PAD, Math.max(...lens.map((l) => l.y)) + r),
      ];
      lines(drawn ? [Math.min(drawn[0], now[0]), Math.min(drawn[1], now[1]), Math.max(drawn[2], now[2]), Math.max(drawn[3], now[3])] : all());
      drawn = now;
      for (const t of tiles) {
        // as wide and as high as the net is there now (a little less, in the middle of it)
        const l = push(t.x - t.w / 2, t.y, lens[0]), r = push(t.x + t.w / 2, t.y, lens[0]);
        const a = push(t.x, t.y - t.h / 2, lens[0]), b = push(t.x, t.y + t.h / 2, lens[0]);
        const sx = (r.x - l.x) / t.w, sy = (b.y - a.y) / t.h, s = Math.sqrt(Math.abs(sx * sy));
        const x = (l.x + r.x) / 2 - t.x, y = (a.y + b.y) / 2 - t.y;
        const on = Math.abs(x) + Math.abs(y) > 0.15 || Math.abs(s - 1) > 0.002;
        if (on) t.el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${(sx * 0.6 + s * 0.4).toFixed(4)},${(sy * 0.6 + s * 0.4).toFixed(4)})`;
        else if (t.on) t.el.style.transform = '';
        t.on = on;
      }
    };

    /* ---------- every frame, while something moves ---------- */
    let going = false;
    const tick = (_: number, ms: number) => {
      const dt = Math.min(ms, 40) / 1000;
      const steps = Math.max(1, Math.ceil(dt * 240)), step = dt / steps;
      const x = pointer ? pointer.x - left : lens[0].x, y = pointer ? pointer.y + (lenis ? lenis.scroll : scrollY) - top : lens[0].y;
      let busy = false;
      for (let n = 0; n < steps; n++) {
        swellV += (((pointer ? 1 : 0) - swell) * SWELL.k - swellV * SWELL.c) * step;
        swell += swellV * step;
        PLATES.forEach(({ k, c }, i) => {
          const l = lens[i];
          l.vx += ((x - l.x) * k - l.vx * c) * step;
          l.vy += ((y - l.y) * k - l.vy * c) * step;
          l.x += l.vx * step;
          l.y += l.vy * step;
        });
      }
      busy = Math.abs((pointer ? 1 : 0) - swell) > 0.002 || Math.abs(swellV) > 0.02 || lens.some((l) => Math.abs(x - l.x) + Math.abs(y - l.y) > 0.3 || Math.abs(l.vx) + Math.abs(l.vy) > 4);
      if (!busy && !pointer) swell = swellV = 0;
      draw();
      if (busy) return;
      going = false;
      gsap.ticker.remove(tick);
    };
    const wake = () => {
      if (going) return;
      going = true;
      gsap.ticker.add(tick);
    };

    const measure = () => {
      const r = list.getBoundingClientRect();
      w = r.width;
      h = r.height;
      left = r.left;
      top = r.top + scrollY;
      dpr = Math.min(2, devicePixelRatio || 1);
      const boxes = ([...list.children] as HTMLElement[])
        .filter((el) => el !== (canvas as unknown as HTMLElement) && el.offsetWidth > 0)
        .map((el) => {
          const b = el.getBoundingClientRect();
          return { el, x: Math.round(b.left - r.left) + 0.5, y: Math.round(b.top - r.top) + 0.5, w: Math.round(b.width) - 1, h: Math.round(b.height) - 1 };
        });
      if (boxes[0]) reach = boxes[0].w * REACH;
      const cell = (x: number, y: number) => boxes.some((b) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h);
      edges = boxes.flatMap((b) => {
        const own: typeof edges = [
          [b.x, b.y, b.x + b.w, b.y],
          [b.x, b.y, b.x, b.y + b.h],
        ];
        if (!cell(b.x + b.w + 9, b.y + b.h / 2)) own.push([b.x + b.w, b.y, b.x + b.w, b.y + b.h]);
        if (!cell(b.x + b.w / 2, b.y + b.h + 9)) own.push([b.x, b.y + b.h, b.x + b.w, b.y + b.h]);
        return own;
      });
      tiles = boxes.flatMap((b) => {
        const el = b.el.querySelector<HTMLElement>('[data-net-in]');
        return el ? [{ el, x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h, on: false }] : [];
      });
      canvas.width = Math.round((w + PAD * 2) * dpr);
      canvas.height = Math.round((h + PAD * 2) * dpr);
      canvas.style.cssText = `left:${-PAD}px;top:${-PAD}px;width:${w + PAD * 2}px;height:${h + PAD * 2}px`;
      drawn = null;
      draw();
    };

    list.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      if (!pointer) {
        // (the page may have got longer above it)
        const r = list.getBoundingClientRect();
        left = r.left;
        top = r.top + (lenis ? lenis.scroll : scrollY);
        if (swell < 0.05) lens.forEach((l) => Object.assign(l, { x: e.clientX - left, y: e.clientY - r.top, vx: 0, vy: 0 }));
      }
      pointer = { x: e.clientX, y: e.clientY };
      wake();
    });
    list.addEventListener('pointerleave', () => {
      pointer = null;
      wake();
    });
    lenis?.on('scroll', () => pointer && wake());

    list.append(canvas);
    list.classList.add('is-net');
    measure();
    new ResizeObserver(measure).observe(list);
  });
}
