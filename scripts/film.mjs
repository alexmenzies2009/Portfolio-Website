// Makes the files the Playground's film is scrolled through (src/scripts/film.ts) out of videos:
//
//   node scripts/film.mjs <out folder> <video> [<video> ...]
//
// Every video becomes 1-wide.film, 2-wide.film, ... (1280x720) and 1-tall.film, ... (416x720, its middle:
// phones held upright). Needs ffmpeg.
//
// A video model never quite hits the pictures it was given: once a film is made again, measure how it lies
// on its stills (scripts/fit.mjs), or it jumps wherever it stops at one.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [out, ...videos] = process.argv.slice(2);
if (!out || !videos.length) {
  console.log('node scripts/film.mjs <out folder> <video> [<video> ...]');
  process.exit(1);
}
/** how many frames make a run: the first is complete, the others say what changes */
const RUN = 8;
const sizes = { wide: { w: 1280, h: 720, crf: 27, filter: 'scale=1280:720:flags=lanczos' }, tall: { w: 416, h: 720, crf: 27, filter: 'scale=1280:720:flags=lanczos,crop=416:720' } };

mkdirSync(out, { recursive: true });
videos.forEach((video, i) => {
  for (const [name, { w, h, crf, filter }] of Object.entries(sizes)) {
    const raw = join(out, `${i + 1}-${name}.h264`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', video, '-an', '-vf', filter, '-c:v', 'libx264', '-preset', 'veryslow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-g', String(RUN), '-keyint_min', String(RUN), '-sc_threshold', '0', '-bf', '0', '-refs', '2', '-x264-params', 'aud=1:repeat-headers=1:slices=1:open-gop=0', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-f', 'h264', raw]);
    const data = readFileSync(raw);
    rmSync(raw);
    // a frame starts where its access unit delimiter does (NAL type 9)
    const starts = [];
    let codec = '';
    for (let p = 0; p + 4 < data.length; p++) {
      if (data[p] !== 0 || data[p + 1] !== 0) continue;
      const long = data[p + 2] === 0 && data[p + 3] === 1;
      if (!long && data[p + 2] !== 1) continue;
      const nal = p + (long ? 4 : 3);
      const type = data[nal] & 31;
      if (type === 9) starts.push(p);
      if (type === 7 && !codec) codec = 'avc1.' + [...data.subarray(nal + 1, nal + 4)].map((b) => b.toString(16).padStart(2, '0')).join('');
      p = nal;
    }
    const frames = starts.map((s, k) => (starts[k + 1] ?? data.length) - s);
    const head = Buffer.from(JSON.stringify({ codec, w, h, run: RUN, sizes: frames }));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    const file = join(out, `${i + 1}-${name}.film`);
    writeFileSync(file, Buffer.concat([size, head, data.subarray(starts[0])]));
    console.log(file, frames.length, 'frames', codec, Math.round((data.length + head.length) / 1024), 'KB');
  }
});
