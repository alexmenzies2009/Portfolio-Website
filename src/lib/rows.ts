/**
 * Breaks pictures into rows that fill the width exactly, one height per row. `shapes`: each picture's
 * width over its height, in order. `want`: how high the rows should be (against their width), in turn:
 * a big one, a small one... The breaks are put where the heights come closest to that. Returns the rows:
 * which pictures (from, up to), and what a picture's shape is to be divided by for its share of the width.
 * `most` of them in a row at the most; the last row, which need not be full, can be up to `last` times
 * as high as it should be (Infinity: it is to be full, as the others are).
 */
export function rows(shapes: number[], want: number[], most = 5, last = 1.25): { from: number; to: number; full: number }[] {
  const n = shapes.length, turns = want.length;
  // best[j][t]: how well the first j fit, if the next row is one of kind t
  const best = Array.from({ length: n + 1 }, () => new Array<number>(turns).fill(Infinity));
  const back = Array.from({ length: n + 1 }, () => new Array<number>(turns).fill(0));
  best[0][0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let t = 0; t < turns; t++) {
      const kind = (t + turns - 1) % turns; // of the row that ends here
      let sum = 0;
      for (let i = j - 1; i >= Math.max(0, j - most); i--) {
        sum += shapes[i];
        let off = Math.abs(Math.log(1 / sum / want[kind]));
        if (j === n && last < Infinity && 1 / sum > want[kind]) off *= 0.3; // the last one need not be full
        const all = best[i][kind] + off * off;
        if (all < best[j][t]) [best[j][t], back[j][t]] = [all, i];
      }
    }
  }
  const out: { from: number; to: number; full: number }[] = [];
  let t = best[n].indexOf(Math.min(...best[n]));
  for (let j = n; j > 0; ) {
    const i = back[j][t];
    const kind = (t + turns - 1) % turns;
    const sum = shapes.slice(i, j).reduce((a, b) => a + b, 0);
    // a last row with little in it is not much higher than it should be
    out.unshift({ from: i, to: j, full: Math.max(sum, j === n ? 1 / (want[kind] * last) : 0) });
    j = i;
    t = kind;
  }
  return out;
}

/** How wide those rows make each picture, in CSS (`gap`: the variable that holds the gap between two of them). */
export const widths = (shapes: number[], want: number[], gap: string, most?: number, last?: number) =>
  rows(shapes, want, most, last).flatMap(({ from, to, full }) => shapes.slice(from, to).map((s) => `calc((100% - ${to - from - 1} * var(${gap})) * ${(s / full).toFixed(5)} - 0.02px)`));

/** How high the work page's rows are to be: on a wide screen, on one under 1000px, on a phone (under 640px). */
export const WORK_ROWS = [[0.36, 0.235], [0.5, 0.36], [0.72, 0.4]];
