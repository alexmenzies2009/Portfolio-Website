// Hairlines that give, like the edges between the strips of the home page's work section: a list with
// `data-strings` gets one above each of its rows and one under the last (in place of their borders;
// styles in global.css; `data-strings="off"`: not now). The pointer takes a line along as it crosses
// it, until it slips off, and then the line swings to a stop. Mouse only; without this, or with
// reduced motion, the rows keep their plain borders.
import { gsap, reduced, finePointer } from './motion';

/** how strong a string is, how damped, how far it can be pulled (px) */
const STRING = { k: 560, c: 7, give: 26 };

type Line = { y: number; path: SVGPathElement; x: number; pull: number; v: number; held: boolean };

export function initStrings() {
  if (reduced || !finePointer) return;
  document.querySelectorAll<HTMLElement>('[data-strings]').forEach((list) => {
    const rows = [...list.children].filter((el): el is HTMLElement => el instanceof HTMLElement);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'strings');
    svg.setAttribute('aria-hidden', 'true');
    const lines: Line[] = [...rows, null].map(() => {
      const path = svg.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      return { y: 0, path, x: 0, pull: 0, v: 0, held: false };
    });
    let w = 1;

    /** a bow, fixed at both ends, pulled out the most at x */
    const draw = (l: Line) => {
      const { x, y, pull: p } = l;
      const to = y + p, rest = w - x;
      l.path.setAttribute(
        'd',
        Math.abs(p) < 0.05
          ? `M0 ${y}H${w}`
          : `M0 ${y}C${x * 0.326} ${y + p * 0.512} ${x * 0.638} ${to} ${x} ${to}C${x + rest * 0.362} ${to} ${x + rest * 0.674} ${y + p * 0.512} ${w} ${y}`,
      );
    };
    const measure = () => {
      w = list.clientWidth;
      const there = rows.filter((row) => !row.hidden);
      lines.forEach((l, i) => {
        l.path.style.display = i > there.length ? 'none' : '';
        l.y = i < there.length ? there[i].offsetTop + 0.5 : i > there.length ? -999 : list.clientHeight - 0.5;
        l.pull = l.v = 0;
        l.held = false;
        draw(l);
      });
    };

    let ticking = false;
    const tick = (_: number, ms: number) => {
      let busy = false;
      const dt = Math.min(ms, 50) / 1000;
      for (const l of lines) {
        if (!l.held && (l.pull || l.v)) {
          for (let left = dt; left > 0; left -= 1 / 240) {
            const step = Math.min(left, 1 / 240);
            l.v += (-STRING.k * l.pull - STRING.c * l.v) * step;
            l.pull += l.v * step;
          }
          if (Math.abs(l.pull) < 0.1 && Math.abs(l.v) < 4) l.pull = l.v = 0;
          draw(l);
        }
        busy ||= l.held || l.pull !== 0 || l.v !== 0;
      }
      if (busy) return;
      ticking = false;
      gsap.ticker.remove(tick);
    };
    const wake = () => {
      if (ticking) return;
      ticking = true;
      gsap.ticker.add(tick);
    };

    // (the pointer may come from a little above the first line, or below the last)
    const area = list.parentElement ?? list;
    let before: number | null = null;
    const letGo = () => {
      before = null;
      lines.forEach((l) => (l.held = false));
    };
    area.addEventListener('pointermove', (ev) => {
      if (list.dataset.strings === 'off') return;
      const r = list.getBoundingClientRect();
      const x = ev.clientX - r.left, y = ev.clientY - r.top;
      if (x < 0 || x > w) return letGo();
      for (const l of lines) {
        const crossed = before !== null && before !== y && (before - l.y) * (y - l.y) <= 0 && before !== l.y;
        if (crossed) {
          l.held = true;
          l.v = 0;
        }
        if (!l.held) continue;
        const off = y - l.y;
        // near its ends it gives less
        const loose = Math.min(1, (6 * x * (w - x)) / (w * w));
        l.x = Math.min(w - 1, Math.max(1, x));
        l.pull = Math.max(-STRING.give, Math.min(STRING.give, off)) * loose;
        if (Math.abs(off) > STRING.give) l.held = false; // it slips off
        draw(l);
        wake();
      }
      before = y;
    });
    area.addEventListener('pointerleave', letGo);

    measure();
    list.append(svg);
    list.classList.add('is-strung');
    new ResizeObserver(measure).observe(list);
  });
}
