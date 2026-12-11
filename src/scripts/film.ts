// A film that is scrolled through: any frame of it, forwards and backwards, at once.
//
// A <video> cannot do that smoothly (every jump waits for the player), and pictures of every frame would
// be several times as large. So each flight of the film is a file of its own in which the frames lie
// behind each other as they were encoded (H.264, every eighth one complete: a "run"), and the browser's
// own decoder (WebCodecs) unpacks the run that is needed, and the ones next to it, into textures.
// Made by scripts/film.mjs: how many bytes the description takes (4 bytes), the description (JSON), the
// frames.
//
// Where there is no such decoder `film()` gives null; then the page shows stills instead.

/** how many runs are kept unpacked */
const KEEP = 4;

interface Head {
  codec: string;
  w: number;
  h: number;
  /** how many frames make a run */
  run: number;
  /** each frame's size in bytes */
  sizes: number[];
}
interface Flight {
  url: string;
  state: 'no' | 'loading' | 'there' | 'failed';
  head?: Head;
  data?: Uint8Array;
  /** where each frame starts in it */
  at: number[];
}
type Run = { key: string; flight: number; first: number; tex: (WebGLTexture | null)[]; has: boolean[] };

export interface Picture {
  a: WebGLTexture;
  b: WebGLTexture;
  mix: number;
}

export function film(gl: WebGL2RenderingContext, urls: string[], changed: () => void) {
  if (!('VideoDecoder' in window)) return null;
  const flights: Flight[] = urls.map((url) => ({ url, state: 'no', at: [] }));
  let runs: Run[] = [];
  const spare: WebGLTexture[] = [];
  let dead = false;
  /** where the film is, and which way it went last */
  let here = { flight: 0, frame: 0 }, way = 1;

  const load = async (i: number) => {
    const f = flights[i];
    if (!f || f.state !== 'no' || dead) return;
    f.state = 'loading';
    try {
      const answer = await fetch(f.url);
      if (!answer.ok) throw new Error(String(answer.status));
      const all = new Uint8Array(await answer.arrayBuffer());
      const n = new DataView(all.buffer).getUint32(0, true);
      f.head = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + n))) as Head;
      f.data = all.subarray(4 + n);
      let at = 0;
      f.at = f.head.sizes.map((size) => (at += size) - size);
      f.state = 'there';
      pump();
    } catch {
      f.state = 'failed';
    }
  };

  /* ---------- unpacking ---------- */
  let decoder: VideoDecoder | null = null;
  let set = '';
  let into: Run | null = null;
  const ready = (head: Head) => {
    const config: VideoDecoderConfig = { codec: head.codec, codedWidth: head.w, codedHeight: head.h, optimizeForLatency: true };
    const id = `${head.codec} ${head.w} ${head.h}`;
    if (decoder && decoder.state === 'configured' && id === set) return decoder;
    if (!decoder || decoder.state === 'closed') {
      decoder = new VideoDecoder({
        output: (frame) => {
          if (into && !gl.isContextLost()) keep(into, Math.round(frame.timestamp), frame);
          frame.close();
        },
        error: () => (decoder = null),
      });
    }
    decoder.configure(config);
    set = id;
    return decoder;
  };
  /** A frame becomes a texture. */
  const keep = (run: Run, n: number, frame: VideoFrame) => {
    if (n < 0 || n >= run.tex.length) return;
    const tex = run.tex[n] ?? spare.pop() ?? gl.createTexture();
    run.tex[n] = tex;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
    run.has[n] = true;
    changed();
  };
  const drop = (run: Run) => {
    run.tex.forEach((t) => t && spare.push(t));
    runs = runs.filter((r) => r !== run);
  };
  const keyOf = (flight: number, first: number) => `${flight}:${first}`;
  /** The next run to unpack: the one it is in, the next one that way, the one behind it. */
  const wanted = (): { flight: number; first: number } | null => {
    const f = flights[here.flight];
    if (!f) return null;
    if (f.state !== 'there' || !f.head) return null;
    const { run, sizes } = f.head;
    const first = Math.floor(here.frame / run) * run;
    const last = Math.floor((sizes.length - 1) / run) * run;
    const around: { flight: number; first: number }[] = [{ flight: here.flight, first }];
    const beside = (by: number) => {
      const to = first + by * run;
      if (to >= 0 && to <= last) return around.push({ flight: here.flight, first: to });
      const other = here.flight + Math.sign(by), o = flights[other];
      if (o?.state === 'there' && o.head) around.push({ flight: other, first: by > 0 ? 0 : Math.floor((o.head.sizes.length - 1) / o.head.run) * o.head.run });
    };
    beside(way);
    beside(-way);
    return around.slice(0, KEEP - 1).find((r) => !runs.some((x) => x.key === keyOf(r.flight, r.first))) ?? null;
  };
  let busy = false;
  const pump = async () => {
    if (busy || dead) return;
    busy = true;
    let wrong = 0;
    for (let next = wanted(); next && !dead; next = wanted()) {
      const { flight, first } = next;
      const f = flights[flight], head = f.head!;
      // the ones farthest away make room
      const far = (r: Run) => Math.abs((r.flight - here.flight) * 1000 + r.first - here.frame);
      while (runs.length >= KEEP) drop(runs.reduce((a, b) => (far(b) > far(a) ? b : a)));
      const n = Math.min(head.run, head.sizes.length - first);
      const run: Run = { key: keyOf(flight, first), flight, first, tex: new Array(n).fill(null), has: new Array(n).fill(false) };
      runs.push(run);
      try {
        const d = ready(head);
        into = run;
        for (let i = 0; i < n; i++) {
          const at = f.at[first + i];
          d.decode(new EncodedVideoChunk({ type: i ? 'delta' : 'key', timestamp: i, data: f.data!.subarray(at, at + head.sizes[first + i]) }));
        }
        await d.flush();
        if (!run.has.some(Boolean)) throw new Error('nothing came out');
        wrong = 0;
      } catch {
        drop(run);
        // (it may have been taken away, as when the tab was in the background: once more, then no more)
        if (++wrong > 2) dead = true;
        try {
          decoder?.close();
        } catch {}
        decoder = null;
      }
      into = null;
    }
    busy = false;
    if (dead) changed();
  };

  return {
    get dead() {
      return dead;
    },
    /** Fetches a flight. */
    load,
    frames: (i: number) => flights[i]?.head?.sizes.length ?? 0,
    /** Its picture at a point of a flight (0 to 1), or the nearest there is; null if there is none yet. */
    at(flight: number, t: number): Picture | null {
      const f = flights[flight];
      if (!f || dead) return null;
      if (f.state === 'no') load(flight);
      if (f.state !== 'there' || !f.head) return null;
      const exact = t * (f.head.sizes.length - 1);
      const frame = Math.floor(exact);
      if (flight !== here.flight || frame !== here.frame) {
        way = flight * 1000 + frame >= here.flight * 1000 + here.frame ? 1 : -1;
        here = { flight, frame };
        pump();
      }
      const find = (n: number) => {
        const run = runs.find((r) => r.flight === flight && n >= r.first && n < r.first + r.tex.length);
        return run && run.has[n - run.first] ? run.tex[n - run.first] : null;
      };
      const a = find(frame), b = find(Math.min(frame + 1, f.head.sizes.length - 1));
      if (a && b) return { a, b, mix: exact - frame };
      const one = a ?? b;
      if (one) return { a: one, b: one, mix: 0 };
      // the nearest one there is
      let best: WebGLTexture | null = null, dist = 1e9;
      for (const r of runs) {
        if (r.flight !== flight) continue;
        r.has.forEach((has, i) => {
          const d = Math.abs(r.first + i - exact);
          if (has && d < dist) {
            dist = d;
            best = r.tex[i];
          }
        });
      }
      return best && dist < 40 ? { a: best, b: best, mix: 0 } : null;
    },
    /** The context was lost: what was unpacked is gone. */
    forget() {
      runs = [];
      spare.length = 0;
    },
  };
}
