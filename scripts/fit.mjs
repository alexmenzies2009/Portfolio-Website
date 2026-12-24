// Measures how the Playground's film lies on its stills, and writes that down for the page (src/scripts/playground.ts):
//
//   node scripts/fit.mjs <folder with the frames>
//
// Every flight of the film was made from one still to the next, but the video model draws what it is given
// a little smaller, flatter and higher up, and not everywhere by as much. So the first and the last frame of
// a flight do not line up with the stills they are to turn into. The page bends them back, by the grids that
// are found here: for a point of the still, how far from there the frame has the same thing.
//
// The folder has the first and the last frame of every flight, as they are in the film:
// 1-first.png, 1-last.png, 2-first.png, ... (`ffmpeg -i 1.mp4 -vf "select=eq(n\,0),scale=1280:720" -frames:v 1
// 1-first.png`). A film made again (scripts/film.mjs) has to be measured again.
import { existsSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import sharp from 'sharp';

const [from] = process.argv.slice(2);
if (!from) {
  console.log('node scripts/fit.mjs <folder with the frames>');
  process.exit(1);
}
const STILLS = 'src/assets/playground/film', OUT = join(STILLS, 'fit.json');
const W = 1280, H = 720;
/** the grid it is measured on; every other of its lines is written down (what lies between is 0.05px off, on
 * average), and how finely (parts of a picture's width or height) */
const COLS = 33, ROWS = 19, EVERY = 2, FINE = 10000;
/** how far around a point is looked at (px) */
const SIGHT = 30;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** A picture in greys, without its lights and shades: only what is drawn in it is compared. */
async function read(file) {
  const load = async (blur) => {
    let p = sharp(file).removeAlpha().greyscale().resize(W, H, { fit: 'fill' });
    if (blur) p = p.blur(blur);
    return Float32Array.from(await p.raw().toBuffer());
  };
  const [fine, wide] = await Promise.all([load(0.9), load(14)]);
  return fine.map((v, i) => v - wide[i]);
}

/** The picture as the grid bends it: at every point of the still what the frame has where the grid says. */
function bend(img, field) {
  const out = new Float32Array(W * H).fill(NaN);
  for (let y = 0; y < H; y++) {
    const gy = (y / (H - 1)) * (ROWS - 1), j = Math.min(ROWS - 2, Math.floor(gy)), fy = gy - j;
    for (let x = 0; x < W; x++) {
      const gx = (x / (W - 1)) * (COLS - 1), i = Math.min(COLS - 2, Math.floor(gx)), fx = gx - i;
      const k = j * COLS + i;
      const at = (f) => (f[k] * (1 - fx) + f[k + 1] * fx) * (1 - fy) + (f[k + COLS] * (1 - fx) + f[k + COLS + 1] * fx) * fy;
      const px = x + at(field.x), py = y + at(field.y);
      if (px < 0 || py < 0 || px >= W - 1 || py >= H - 1) continue;
      const ix = Math.floor(px), iy = Math.floor(py), u = px - ix, v = py - iy, q = iy * W + ix;
      out[y * W + x] = (img[q] * (1 - u) + img[q + 1] * u) * (1 - v) + (img[q + W] * (1 - u) + img[q + W + 1] * u) * v;
    }
  }
  return out;
}

/** What is nearer to the point it is about counts for more: how much, so far from it. */
const bells = new Map();
const bell = (r) => {
  if (!bells.has(r)) bells.set(r, Float32Array.from({ length: 2 * Math.ceil(r) + 2 }, (_, d) => Math.exp(-(d * d) / (2 * r * r))));
  return bells.get(r);
};
/** How alike they are around a point, if the one is moved so far. */
function like(a, b, x0, y0, dx, dy, r, step) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const near = bell(r), wide = Math.floor((2 * r) / step) * step;
  for (let ey = -wide; ey <= wide; ey += step) {
    const y = y0 + ey, Y = y + dy;
    if (y < 0 || y >= H || Y < 0 || Y >= H) continue;
    const wy = near[Math.abs(ey)], from = Math.max(-wide, Math.ceil(Math.max(-x0, -x0 - dx) / step) * step), to = Math.min(wide, W - 1 - x0, W - 1 - x0 - dx);
    for (let ex = from; ex <= to; ex += step) {
      const p = a[y * W + x0 + ex], q = b[Y * W + x0 + ex + dx];
      if (q !== q) continue;
      const w = wy * near[Math.abs(ex)];
      n += w;
      sa += w * p;
      sb += w * q;
      saa += w * p * p;
      sbb += w * q * q;
      sab += w * p * q;
    }
  }
  // (a point in a corner has a quarter of the usual around it)
  if (n * step * step < 0.2 * 2 * Math.PI * r * r) return null;
  const va = saa / n - (sa / n) ** 2, vb = sbb / n - (sb / n) ** 2;
  // (nothing is drawn there)
  return va < 2.5 || vb < 2.5 ? null : (sab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb);
}

/** Where around each point of the grid it fits best: how far from where it is now, and how sure that is. */
function search(still, bent, far, coarse) {
  const found = [];
  const r = coarse ? SIGHT * 1.6 : SIGHT, by = coarse ? 4 : 2;
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const x = Math.round((i / (COLS - 1)) * (W - 1)), y = Math.round((j / (ROWS - 1)) * (H - 1));
      let best = null;
      const at = (dx, dy) => like(still, bent, x, y, dx, dy, r, by);
      const look = (cx, cy, reach, apart) => {
        for (let dy = cy - reach; dy <= cy + reach; dy += apart) {
          for (let dx = cx - reach; dx <= cx + reach; dx += apart) {
            const v = at(dx, dy);
            if (v !== null && (!best || v > best.like)) best = { like: v, dx, dy };
          }
        }
      };
      look(0, 0, far, coarse ? 4 : 1);
      if (best && coarse) look(best.dx, best.dy, 3, 1);
      if (!best || best.like < 0.55) {
        found.push(null);
        continue;
      }
      // (between the pixels: the top of a parabola)
      const top = (l, m, h) => (l === null || h === null || l - 2 * m + h >= -1e-7 ? null : { at: clamp((0.5 * (l - h)) / (l - 2 * m + h), -0.6, 0.6), sharp: -(l - 2 * m + h) });
      const tx = top(at(best.dx - 1, best.dy), best.like, at(best.dx + 1, best.dy)), ty = top(at(best.dx, best.dy - 1), best.like, at(best.dx, best.dy + 1));
      found.push({
        x: best.dx + (tx?.at ?? 0),
        y: best.dy + (ty?.at ?? 0),
        // (along a straight edge it is only sure of one direction)
        sureX: tx ? (best.like - 0.5) * Math.min(1, tx.sharp * 60) : 0,
        sureY: ty ? (best.like - 0.5) * Math.min(1, ty.sharp * 60) : 0,
      });
    }
  }
  return found;
}

/** The smoothest grid that goes through what was found (less so where that is not sure, or stands out). */
function smooth(found, axis, was, stiff) {
  const sure = found.map((f) => (f ? f[axis === 'x' ? 'sureX' : 'sureY'] : 0)), goal = found.map((f, k) => was[k] + (f ? f[axis] : 0));
  let weight = sure.slice(), out = Float64Array.from(was);
  for (let round = 0; round < 5; round++) {
    // what its neighbours say it should be, so that no line of the grid has a kink in it
    for (let turn = 0; turn < 900; turn++) {
      for (let k = 0; k < out.length; k++) {
        const i = k % COLS, j = (k - i) / COLS;
        let sum = weight[k] * goal[k], all = weight[k];
        const bendy = (a, b, c, d) => {
          // (…, a, b, [k], c, d, …: every triple it is in)
          if (b !== null && c !== null) (sum += 4 * stiff * ((out[b] + out[c]) / 2)), (all += 4 * stiff);
          if (a !== null && b !== null) (sum += stiff * (2 * out[b] - out[a])), (all += stiff);
          if (c !== null && d !== null) (sum += stiff * (2 * out[c] - out[d])), (all += stiff);
        };
        bendy(i > 1 ? k - 2 : null, i > 0 ? k - 1 : null, i < COLS - 1 ? k + 1 : null, i < COLS - 2 ? k + 2 : null);
        bendy(j > 1 ? k - 2 * COLS : null, j > 0 ? k - COLS : null, j < ROWS - 1 ? k + COLS : null, j < ROWS - 2 ? k + 2 * COLS : null);
        out[k] += 1.5 * (sum / all - out[k]);
      }
    }
    const off = goal.map((g, k) => Math.abs(g - out[k]));
    const usual = Math.max(0.35, off.filter((_, k) => sure[k] > 0.05).sort((a, b) => a - b)[Math.floor(found.filter((_, k) => sure[k] > 0.05).length / 2)] ?? 0.35);
    weight = sure.map((s, k) => s * Math.max(0, 1 - (off[k] / (5 * usual)) ** 2) ** 2);
  }
  return out;
}

const spread = (all) => all.sort((a, b) => a - b).filter((_, i) => i === all.length >> 1 || i === Math.floor(all.length * 0.9)).map((v) => v.toFixed(2));

async function measure(stillFile, frameFile) {
  const [still, frame] = await Promise.all([read(stillFile), read(frameFile)]);
  let field = { x: new Float64Array(COLS * ROWS), y: new Float64Array(COLS * ROWS) };
  // first by and large, then ever finer
  for (const [far, coarse, stiff] of [[36, true, 40], [8, true, 12], [3, false, 3], [2, false, 1], [2, false, 0.5]]) {
    const found = search(still, bend(frame, field), far, coarse);
    field = { x: smooth(found, 'x', field.x, stiff), y: smooth(found, 'y', field.y, stiff) };
  }
  const left = search(still, bend(frame, field), 3, false).filter((f) => f && f.sureX > 0.1 && f.sureY > 0.1).map((f) => Math.hypot(f.x, f.y));
  // (row by row, across and down in turn, as steps from the one before: that packs well)
  const grid = [];
  let x = 0, y = 0;
  for (let j = 0; j < ROWS; j += EVERY) {
    for (let i = 0; i < COLS; i += EVERY) {
      const k = j * COLS + i, toX = Math.round((field.x[k] / W) * FINE), toY = Math.round((field.y[k] / H) * FINE);
      grid.push(toX - x, toY - y);
      [x, y] = [toX, toY];
    }
  }
  // (px of 1280: usually, and nine times out of ten)
  const was = spread(Array.from(field.x, (x, k) => Math.hypot(x, field.y[k]))), n = left.length;
  return { grid, says: `${was[0]}px off (${was[1]}), now ${spread(left).join('px (')}), at ${n} of ${COLS * ROWS} points` };
}

if (!isMainThread) {
  parentPort.on('message', async ({ id, still, frame }) => parentPort.postMessage({ id, ...(await measure(still, frame)) }));
} else {
  let flights = 0;
  while (existsSync(join(from, `${flights + 1}-first.png`))) flights++;
  const jobs = Array.from({ length: flights * 2 }, (_, id) => {
    const n = (id >> 1) + 1, last = id % 2, still = last ? (n % flights) + 1 : n;
    return { id, still: join(STILLS, `${still}.webp`), frame: join(from, `${n}-${last ? 'last' : 'first'}.png`), name: `flight ${n}, ${last ? 'last ' : 'first'} on still ${still}` };
  });
  const grids = [];
  const todo = [...jobs];
  await Promise.all(Array.from({ length: Math.min(jobs.length, Math.max(1, availableParallelism() - 2)) }, () => new Promise((done, failed) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { argv: [from] });
    const next = () => (todo.length ? worker.postMessage(todo.shift()) : (worker.terminate(), done()));
    worker.on('message', ({ id, grid, says }) => {
      grids[id] = grid;
      console.log(`${jobs[id].name}: ${says}`);
      next();
    });
    worker.on('error', failed);
    next();
  })));
  const out = process.env.OUT ?? OUT;
  writeFileSync(out, JSON.stringify({ cols: (COLS - 1) / EVERY + 1, rows: (ROWS - 1) / EVERY + 1, fine: FINE, flights: jobs.filter((j) => j.id % 2 === 0).map((j) => [grids[j.id], grids[j.id + 1]]) }) + '\n');
  console.log(out);
}
