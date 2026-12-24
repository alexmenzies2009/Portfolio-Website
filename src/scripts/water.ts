// The water the pointer stirs: the lines at the top of every page and in Contact lie on it (engrave.ts), and
// so does everything on the Playground's canvas (playground.ts). It is a grid of heights, about 14,000
// cells of it, that swings back where it is pressed down, so that ripples run out from there. It is worked
// out here, on the CPU, and handed to a shader as slopes: they say which way what lies on it is pushed
// aside, and how far. Nothing of it runs while it is still.
//
// (The swell that opens a page and brings things in is another matter: sea.ts.)

/** how many cells it has, about, and how many steps it takes a second */
const CELLS = 14000, RATE = 100;
/** how long a drop takes to sink in (seconds): all at once, it looked like a glitch */
const SINK = 0.08;

/** Its GLSL: `slope(uv)` says which way it slopes at a spot (0 to 1, across and down), and how steeply. */
export const WATER = `
uniform vec2 uGrid;        // its cells
uniform sampler2D uWater;

// (smoothly: straight between its cells, what lies on it showed kinks)
vec2 slope(vec2 uv) {
  vec2 st = uv * uGrid - .5;
  vec2 i = floor(st), f = st - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1. - 3. * f + 3. * f2 - f3) / 6., w1 = (4. - 6. * f2 + 3. * f3) / 6., w3 = f3 / 6., w2 = 1. - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - .5 + w1 / g0) / uGrid, b = (i + 1.5 + w3 / g1) / uGrid;
  return g0.y * (g0.x * textureLod(uWater, a, 0.).rg + g1.x * textureLod(uWater, vec2(b.x, a.y), 0.).rg)
       + g1.y * (g0.x * textureLod(uWater, vec2(a.x, b.y), 0.).rg + g1.x * textureLod(uWater, b, 0.).rg);
}`;

/** `unit`: the texture unit its slopes stay bound to. */
export function pool(gl: WebGL2RenderingContext, unit: number) {
  let across = 8, down = 8, cell = 10;
  let now = new Float32Array(64), was = new Float32Array(64), slopes = new Float32Array(128);
  let tex: WebGLTexture | null = null;
  let moves = false;
  let owed = 0; // time it has yet to catch up with
  const drops: { x: number; y: number; r: number; depth: number; left: number }[] = []; // sinking in
  const last = { x: -1, y: -1 }; // where the pointer was

  const bind = () => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  };
  const ripple = () => {
    for (let y = 1; y < down - 1; y++) {
      for (let x = 1, i = y * across + 1; x < across - 1; x++, i++) {
        const v = now[i];
        was[i] = (2 * v - was[i] + 0.3 * (now[i - 1] + now[i + 1] + now[i - across] + now[i + across] - 4 * v)) * 0.985;
      }
    }
    [now, was] = [was, now];
  };
  const send = () => {
    let steepest = 0;
    for (let y = 1; y < down - 1; y++) {
      for (let x = 1, i = y * across + 1; x < across - 1; x++, i++) {
        const dx = now[i + 1] - now[i - 1], dy = now[i + across] - now[i - across];
        slopes[i * 2] = dx;
        slopes[i * 2 + 1] = dy;
        steepest = Math.max(steepest, Math.abs(dx), Math.abs(dy));
      }
    }
    if (steepest < 0.004) {
      // too little to see: still again
      moves = false;
      now.fill(0);
      was.fill(0);
    }
    bind();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, across, down, gl.RG, gl.FLOAT, slopes);
  };

  const self = {
    /** there is something to be seen of it */
    get moves() {
      return moves;
    },
    /** how large a cell is (px) */
    get cell() {
      return cell;
    },
    /** There is a new context. */
    fresh() {
      tex = gl.createTexture();
      bind();
      for (const [what, how] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, what, how);
      self.fill();
    },
    /** It lies still, over so many cells. */
    fill() {
      now = new Float32Array(across * down);
      was = new Float32Array(across * down);
      slopes = new Float32Array(across * down * 2);
      moves = false;
      bind();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, across, down, 0, gl.RG, gl.FLOAT, slopes);
    },
    /** What it lies under is so large (px). */
    size(w: number, h: number) {
      cell = Math.sqrt((w * h) / CELLS);
      across = Math.max(8, Math.round(w / cell));
      down = Math.max(8, Math.round(h / cell));
      self.fill();
    },
    /** Binds its slopes, and says how many cells they are for (for the program in use). */
    use(water: WebGLUniformLocation | null, grid: WebGLUniformLocation | null) {
      bind();
      gl.uniform1i(water, unit);
      gl.uniform2f(grid, across, down);
    },
    /** Pushes it down at a spot (px), all at once. */
    press(px: number, py: number, radius: number, depth: number) {
      const cx = px / cell - 0.5, cy = py / cell - 0.5, r = radius / cell;
      const x0 = Math.max(1, Math.floor(cx - r * 2)), x1 = Math.min(across - 2, Math.ceil(cx + r * 2));
      const y0 = Math.max(1, Math.floor(cy - r * 2)), y1 = Math.min(down - 2, Math.ceil(cy + r * 2));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) now[y * across + x] -= depth * Math.exp((-1.6 * ((x - cx) ** 2 + (y - cy) ** 2)) / (r * r));
      }
      moves = true;
    },
    /** A drop falls. */
    drop(x: number, y: number, r: number, depth: number) {
      drops.push({ x, y, r, depth, left: SINK });
    },
    /** The pointer is at a spot (px; below 0: it is elsewhere), and draws a wake on its way there. Says
     * whether it has moved. */
    wake(x: number, y: number, dt: number) {
      const from = { ...last };
      last.x = x;
      last.y = y;
      if (x < 0 || from.x < 0 || (x === from.x && y === from.y)) return false;
      const dx = x - from.x, dy = y - from.y, d = Math.hypot(dx, dy);
      const n = Math.ceil(d / (cell * 1.2));
      const depth = 0.2 + (Math.min(d / (dt * 60 || 1), 50) / 50) * 0.75;
      for (let i = 1; i <= n; i++) self.press(from.x + (dx * i) / n, from.y + (dy * i) / n, Math.max(30, cell * 3.6), (depth * dt * 60) / Math.sqrt(n));
      return true;
    },
    /** So much time has gone by (seconds). */
    step(dt: number) {
      for (const d of drops) {
        const t = Math.min(dt, d.left);
        self.press(d.x, d.y, d.r, (d.depth * t) / SINK);
        d.left -= t;
      }
      while (drops.length && drops[0].left <= 0) drops.shift();
      if (!moves) return;
      owed = Math.min(owed + dt, 5 / RATE);
      for (; owed >= 1 / RATE; owed -= 1 / RATE) ripple();
      send();
    },
  };
  return self;
}
