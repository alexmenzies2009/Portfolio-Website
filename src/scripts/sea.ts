// The water everything comes and goes on. As after a stone that fell in, one long swell runs out from there
// with weaker ones behind it: uneven, its front steeper than its back, with small ripples across. What lies
// in it (the lines, the letters, the logo) swims as it goes through, and where its slopes catch the light
// the lines swell to strokes. It is plain white, and there are few of them: before, it was a bundle of even
// rings behind a round edge, with colours in it, which the owner found too much line and not enough of a
// wave.
//
// engrave.ts draws it wherever something opens, closes or changes: a page, the menu, the picture or the
// title at the top of a page (at first only the pages opened with it, and the owner wanted it global). On
// arrival intro.js does, which is a script of its own in a worker: Intro.astro puts this into it, so that
// both are the same.

/** how long the swell is, from one crest to the next (px, on a screen of this size) */
export const swell = (w: number, h: number) => 240 * Math.min(1.25, Math.max(0.62, Math.sqrt(w * h) / 1140));

/** so many of its lengths behind its front the water is still again */
export const STILL = 3.5;
/** how it runs: it takes so long to get `far` out (seconds), and picks up a little speed on its way */
export const PICKUP = 1.2;
/** when it gets somewhere (`px` out), if it runs `far` in `time` */
export const reaches = (px: number, far: number, time: number) => time * Math.min(1, px / far) ** (1 / PICKUP);

/** on arrival: how long it takes (seconds), and how far it runs from the middle of the screen until all of
    that is still again */
export const ARRIVAL = 1.9;
export const beyond = (w: number, h: number) => Math.hypot(w, h) / 2 + swell(w, h) * STILL;

/** Its GLSL. `d` is where a spot is, seen from where the swell started, `front` how far out that is, `len`
    how long it is (all in px), `t` the time (seconds). */
export const SEA = `
struct Water {
  float k;   // how far behind the swell's front a spot is, in lengths of the swell (below 0: it has not got there)
  vec2 g;    // which way the water slopes there, and how steeply (about 1 at the most)
  float lit; // how much light that catches (0 to 1)
  float wet; // how much there is to see of the lines that lie on it (0 to 1)
};
const float STILL = ${STILL.toFixed(1)};

Water sea_(vec2 d, float front, float len, float t) {
  Water w = Water(0., vec2(0.), 0., 0.);
  vec2 q = d / len;
  float from = length(q);
  w.k = front / len - from;
  if (w.k < -.6 || w.k > STILL + .4) return w;

  // the front is uneven, the more so the further out it is
  float wild = smoothstep(-.2, 1.6, from);
  float a = q.x * 1.1 + q.y * .7 + t * .9, b = q.y * 1.8 - q.x - t * 1.3;
  w.k += wild * (.2 * sin(a) + .13 * sin(b));
  w.wet = smoothstep(-.3, .5, w.k) * exp(-max(w.k, 0.) * .45) * .1;
  if (w.k <= 0. || w.k > STILL) return w;
  vec2 ahead = -q / max(from, .001) + wild * (.2 * cos(a) * vec2(1.1, .7) + .13 * cos(b) * vec2(-1., 1.8)); // which way k grows

  // one long swell and weaker ones behind it, their fronts steeper than their backs; and the small ripples
  // across. How high all that stands is not needed, only how it slopes: v is a height, v_ how it changes
  float up = exp(-6. * w.k * w.k), down = exp(-1.05 * w.k) * 1.6 * (1. - smoothstep(STILL - 1.2, STILL, w.k));
  float high = (1. - up) * down, high_ = down * (12. * w.k * up - 1.05 * (1. - up));
  float turn = 6.2832 * (pow(w.k, .9) - .28), lean = turn + .45 * sin(turn);
  float wave = sin(lean), wave_ = cos(lean) * (1. + .45 * cos(turn)) * 5.6549 * pow(w.k, -.1);
  float e = q.y * 3.1 - t * .8, f = q.x * 3.6 + t * .7;
  float x = q.x * 5. + q.y * 2.2 + t * 1.7 + sin(e) * 1.5, y = q.y * 4.6 - q.x * 2.6 - t * 1.4 + sin(f) * 1.4;
  float small = .28 * wild * sin(x) * sin(y);
  vec2 small_ = .28 * wild * (cos(x) * sin(y) * vec2(5., 2.2 + 4.65 * cos(e)) + sin(x) * cos(y) * vec2(5.04 * cos(f) - 2.6, 4.6));
  w.g = (ahead * (high_ * (wave + small) + high * wave_) + high * small_) / 6.2832;

  w.wet += min(1., length(w.g)) * .12;
  // the light comes from the upper left, and only the steepest of it shines; the first crest gets nearly all of it
  float v = clamp(dot(w.g, vec2(-.507, -.862)) * 1.75 - .35, 0., 1.);
  w.lit = v * v * (3. - 2. * v) * mix(1., .3, smoothstep(.8, 1.3, w.k));
  return w;
}`;
