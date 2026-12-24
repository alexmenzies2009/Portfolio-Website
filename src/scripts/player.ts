// A project's film in its player, YouTube's or Vimeo's (src/pages/work/[slug].astro, shelf.ts). It lies over
// a still of the film (`poster` in the project's folder), and it is only seen once the film really plays
// (`is-on` on its box): while it loads there is the still, not a black box (the owner asked for it). The
// player says itself how it is getting on, in messages: the ones the two sites' own script libraries go by.
//
// It plays by itself, without sound and round and round, with its controls hidden (`quiet`); a click on it
// loads it again as it is to be watched, from the start, with its controls and its sound (`watch`; from
// then on the clicks are the player's own).

/** YouTube shows the film's name and some buttons on it whenever it starts, for so long (ms): while it plays
 * by itself, the still stays until they are gone */
const OWN = 4400;
/** where the sound is off YouTube brings captions by itself ("[Music]"), a moment after the film has started:
 * it is told so often that there are to be none, and so long apart (ms) */
const BARE = { times: 10, each: 700 };
/** it is seen so long after it has loaded at the latest (ms), if it is to be watched (it may want to be
 * started by hand), or if its player does not say a word */
const LATEST = 2600;
/** what is seen of it fades out so fast (ms) before another version is loaded (as in the stylesheet) */
const FADE = 200;

export interface Player {
  quiet(): void;
  /** `wait`: it does not start by itself */
  watch(wait?: boolean): void;
  /** it is there, playing by itself or to be watched */
  readonly loaded: boolean;
  readonly watched: boolean;
}

/** `box` has the frame, which knows its two addresses, and the button over it that brings the controls. */
export function makePlayer(box: HTMLElement): Player | null {
  const frame = box.querySelector('iframe'), start = box.querySelector<HTMLButtonElement>('[data-watch-film]');
  if (!frame || !start) return null;
  const youtube = frame.dataset.src!.includes('youtube');
  let loaded = false, watched = false, heard = false, playing = false;
  /** another version is on its way: until that speaks up, what is heard comes from the one before it, which
   * goes on playing until then (it showed up once more, in the size of the new one) */
  let before = false;
  let next = 0, seen = 0, latest = 0, bares = 0;

  const show = () => box.classList.add('is-on');
  const hide = () => {
    clearTimeout(seen);
    clearTimeout(latest);
    clearTimeout(bares);
    box.classList.remove('is-on');
  };
  const load = (url: string, toWatch: boolean) => {
    hide();
    heard = playing = false;
    before = loaded;
    watched = toWatch;
    start.hidden = toWatch;
    clearTimeout(next);
    const go = () => {
      next = 0;
      box.classList.toggle('is-watched', toWatch);
      // (in place of the one before it, or the browser's back button would go through them)
      if (loaded) frame.contentWindow!.location.replace(url);
      else frame.src = url;
      loaded = true;
    };
    if (loaded) next = window.setTimeout(go, FADE);
    else go();
  };

  const tell = (message: object) => frame.contentWindow?.postMessage(youtube ? JSON.stringify(message) : message, '*');
  const ask = () => {
    if (!youtube) return ['playing', 'timeupdate'].forEach((value) => tell({ method: 'addEventListener', value }));
    tell({ event: 'listening', id: 1, channel: 'widget' });
    if (!watched) bare(BARE.times);
  };
  const bare = (times: number) => {
    clearTimeout(bares);
    if (!times) return;
    tell({ event: 'command', func: 'setOption', args: ['captions', 'track', {}] });
    bares = window.setTimeout(bare, BARE.each, times - 1);
  };
  const plays = (now: boolean) => {
    if (now === playing) return;
    playing = now;
    if (now) {
      const own = youtube && !watched;
      seen = window.setTimeout(show, own ? OWN : 0);
      if (own) bare(BARE.times);
    } else if (!watched) hide(); // (it starts all over, and YouTube shows its buttons again)
  };
  addEventListener('message', (e) => {
    if (!loaded || e.source !== frame.contentWindow) return;
    let said = e.data;
    try {
      if (typeof said === 'string') said = JSON.parse(said);
    } catch {
      return;
    }
    if (!said?.event) return;
    if (before && !['ready', 'onReady', 'initialDelivery'].includes(said.event)) return;
    before = false;
    heard = true;
    if (youtube) {
      const state = said.event === 'onStateChange' ? said.info : said.info?.playerState;
      if (state === 1) plays(true);
      else if (state === 0 || state === -1) plays(false);
    } else if (said.event === 'ready') ask();
    else if (said.event === 'playing' || said.event === 'timeupdate') plays(true);
  });
  frame.addEventListener('load', () => {
    if (!loaded || next) return;
    before = false;
    ask();
    // (one that says it does not play, on a phone that saves power, say, leaves the still: a click starts it)
    latest = window.setTimeout(() => (watched || !heard) && show(), LATEST);
  });

  const player: Player = {
    quiet: () => load(frame.dataset.src!, false),
    watch: (wait) => {
      if (wait) frame.loading = 'lazy'; // (a player is a heavy thing: not before it is about to be seen)
      load(wait ? frame.dataset.watch!.replace('autoplay=1', 'autoplay=0') : frame.dataset.watch!, true);
    },
    get loaded() {
      return loaded;
    },
    get watched() {
      return watched;
    },
  };
  start.addEventListener('click', () => player.watch());
  return player;
}
