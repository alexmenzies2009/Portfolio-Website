// Interface behaviour that is not scroll animation: cursor label, the accent colour the page
// borrows from the work, clocks, rotating words, the image viewer.
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';
import { gsap, lockScroll, reduced, finePointer, UNSNAP } from './motion';

gsap.registerPlugin(ScrambleTextPlugin);

const html = document.documentElement;
const closest = (e: Event, sel: string) => (e.target instanceof Element ? e.target.closest<HTMLElement>(sel) : null);

/* ---------- cursor: a dot, and three rings that trail it, each a little slower than the last (so
   they part on the move and come together at rest); links open the rings, work turns them into a
   labelled disc ("View", "Zoom", "Play" from data-cursor). The system cursor is hidden only while the
   custom one is on screen, and comes back in text fields and embeds; with effects off it is all there is
   (it never lags, however busy the page). ---------- */
export function initCursor() {
  const el = document.querySelector<HTMLElement>('.cursor');
  if (!el || !finePointer || reduced) return;
  const dot = el.querySelector<HTMLElement>('.cursor__dot')!;
  const label = el.querySelector<HTMLElement>('.cursor__label');
  const trailing = [...el.querySelectorAll<HTMLElement>('.cursor__ring, .cursor__tag')];
  const follow = trailing.map((part, i) => {
    const duration = [0.28, 0.4, 0.52, 0.34][i];
    return { x: gsap.quickTo(part, 'x', { duration, ease: 'power3' }), y: gsap.quickTo(part, 'y', { duration, ease: 'power3' }) };
  });
  const all = [...trailing, dot];
  let on = false;
  let last = { x: innerWidth / 2, y: innerHeight / 2 };
  try {
    const saved = JSON.parse(sessionStorage.getItem('cursor') || 'null');
    if (saved) last = saved;
  } catch {}
  gsap.set(all, { x: last.x, y: last.y });

  const show = (x: number, y: number) => {
    gsap.set(all, { x, y });
    follow.forEach((f) => {
      f.x(x, x);
      f.y(y, y);
    });
    el.classList.add('is-on');
    html.classList.add('has-cursor');
    on = true;
  };
  const hide = () => {
    el.classList.remove('is-on', 'is-down');
    html.classList.remove('has-cursor');
    on = false;
  };
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      last = { x: e.clientX, y: e.clientY };
      if (!on) show(e.clientX, e.clientY);
      gsap.set(dot, { x: e.clientX, y: e.clientY });
      follow.forEach((f) => {
        f.x(e.clientX);
        f.y(e.clientY);
      });
    },
    { passive: true },
  );

  const stateOf = (t: Element | null): [string, HTMLElement | null] => {
    if (!t) return ['', null];
    if (t.closest('input:not([type="checkbox"]), textarea, select, [contenteditable="true"], iframe')) return ['text', null];
    const work = t.closest<HTMLElement>('[data-cursor]');
    if (work) return work.dataset.cursor ? ['label', work] : ['', null];
    const link = t.closest<HTMLElement>('a, button, [role="button"], label, summary');
    if (link) return ['link', link];
    return ['', null];
  };
  document.addEventListener('pointerover', (e) => {
    const [state, target] = stateOf(e.target instanceof Element ? e.target : null);
    if (state === 'label' && label && target) label.textContent = target.dataset.cursor || '';
    el.dataset.state = state;
  });
  addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && el.classList.add('is-down'));
  addEventListener('pointerup', () => el.classList.remove('is-down'));
  html.addEventListener('pointerleave', hide);
  addEventListener('blur', hide);
  addEventListener('pagehide', () => {
    try {
      sessionStorage.setItem('cursor', JSON.stringify(last));
    } catch {}
  });
}

/* ---------- accent: the page takes the colour of the piece of work in focus ---------- */
export function initAccent() {
  const base = html.dataset.accentBase || '';
  let current: HTMLElement | null = null;
  const set = (t: HTMLElement | null) => {
    if (t === current) return;
    current = t;
    const colour = t?.dataset.accent || '';
    const active = colour || base;
    if (active) {
      html.style.setProperty('--accent', active);
      html.style.setProperty('--on-accent', '#09090a');
    } else {
      html.style.removeProperty('--accent');
      html.style.removeProperty('--on-accent');
    }
    html.classList.toggle('has-glow', !!colour);
  };
  if (finePointer) {
    // While the page scrolls, the work passes under a resting pointer and the browser reports a
    // hover for each piece; each change of --accent restyles the whole page, so it waits until
    // the scrolling stops and then takes whatever is under the pointer.
    let scrolling = 0;
    let pending: HTMLElement | null | undefined;
    addEventListener(
      'scroll',
      () => {
        clearTimeout(scrolling);
        scrolling = window.setTimeout(() => {
          scrolling = 0;
          if (pending !== undefined) set(pending);
          pending = undefined;
        }, 160);
      },
      { passive: true },
    );
    document.addEventListener('pointerover', (e) => {
      const t = closest(e, '[data-accent]');
      if (scrolling) pending = t;
      else set(t);
    });
    document.addEventListener('focusin', (e) => set(closest(e, '[data-accent]')));
    html.addEventListener('pointerleave', () => set(null));
  } else {
    // touch: whatever passes through the middle of the screen lends its colour
    const seen = new Set<HTMLElement>();
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => (e.isIntersecting ? seen.add(e.target as HTMLElement) : seen.delete(e.target as HTMLElement)));
        set([...seen].pop() ?? null);
      },
      { rootMargin: '-46% 0px -46% 0px' },
    );
    document.querySelectorAll<HTMLElement>('[data-accent]').forEach((n) => io.observe(n));
  }
}

/* ---------- effects on or off, for a smooth site on a slow computer: the switch in the menu. The choice
   is kept for the next pages and visits; Base.astro reads it before anything is painted, so the page
   starts again with it. ---------- */
export function initEffects() {
  const btn = document.querySelector<HTMLButtonElement>('[data-effects]');
  if (!btn) return;
  const chosen = () => localStorage.getItem('effects');
  try {
    chosen();
  } catch {
    return void (btn.hidden = true); // (the browser keeps nothing: it would be on again right away)
  }
  btn.setAttribute('aria-checked', String(!reduced));
  if (reduced) btn.title = 'Switch the effects on';
  btn.addEventListener('click', () => {
    localStorage.setItem('effects', reduced ? 'on' : 'off');
    location.reload();
  });
  // going back to a page the browser kept as it was before the choice
  addEventListener('pageshow', (e) => {
    if (e.persisted && chosen() === (reduced ? 'on' : 'off')) location.reload();
  });
}

/* ---------- light / dark toggle ---------- */
export function initTheme() {
  const btn = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (!btn) return;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const isLight = () => html.dataset.theme === 'light';
  const sync = () => {
    const next = isLight() ? 'dark' : 'light';
    btn.setAttribute('aria-label', `Switch to ${next} mode`);
    if (meta) meta.content = isLight() ? '#f3f0ea' : '#09090a';
  };
  const apply = () => {
    if (isLight()) delete html.dataset.theme;
    else html.dataset.theme = 'light';
    try {
      localStorage.setItem('theme', isLight() ? 'light' : 'dark');
    } catch {}
    sync();
  };
  sync();
  btn.addEventListener('click', () => {
    const start = (document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void>; ready: Promise<void> } }).startViewTransition;
    if (!start || reduced) return apply();
    const r = btn.getBoundingClientRect();
    html.style.setProperty('--tx', `${r.left + r.width / 2}px`);
    html.style.setProperty('--ty', `${r.top + r.height / 2}px`);
    html.classList.add('theme-switching');
    const done = () => html.classList.remove('theme-switching');
    const transition = start.call(document, apply);
    transition.ready.catch(() => {}); // skipped (e.g. hidden tab): the theme still changes
    transition.finished.then(done, done);
  });
}

/* ---------- mono labels scramble into place on hover ---------- */
export function initScramble() {
  if (reduced || !finePointer) return;
  document.querySelectorAll<HTMLElement>('.bracket').forEach((el) => {
    if (el.childElementCount) return;
    const text = (el.textContent || '').trim();
    let busy = false;
    el.addEventListener('pointerenter', () => {
      if (busy) return;
      busy = true;
      gsap.to(el, { duration: 0.55, ease: 'none', scrambleText: { text, chars: 'upperCase', speed: 0.7 }, onComplete: () => void (busy = false) });
    });
  });
}

/* ---------- local time in Brussels ---------- */
export function initClock() {
  const els = [...document.querySelectorAll<HTMLElement>('[data-clock]')];
  if (!els.length) return;
  const zone = els[0].dataset.zone || 'Europe/Brussels';
  const make = (seconds: boolean) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hour12: false });
  const long = make(true);
  const short = make(false);
  const tick = () => {
    const now = new Date();
    els.forEach((el) => (el.textContent = (el.dataset.clock === 'short' ? short : long).format(now)));
  };
  tick();
  setInterval(tick, 1000);
  const abbr = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value;
  if (abbr) document.querySelectorAll<HTMLElement>('[data-clock-zone]').forEach((el) => (el.textContent = abbr));
}

/* ---------- words that swap in place: data-rotate='["Graphic","Brand"]' ----------
   Optional data-rotate-colors='["#ffcc4d","#19d3e0"]' gives each word a colour, set as
   --rotate-color on the nearest [data-rotate-scope] so nearby elements can share it. */
export function initRotators() {
  if (reduced) return;
  document.querySelectorAll<HTMLElement>('[data-rotate]').forEach((el) => {
    let words: string[] = [];
    try {
      words = JSON.parse(el.dataset.rotate || '[]');
    } catch {}
    let colors: string[] = [];
    try {
      colors = JSON.parse(el.dataset.rotateColors || '[]');
    } catch {}
    const scope = el.closest<HTMLElement>('[data-rotate-scope]') ?? el;
    if (words.length < 2) return;
    let i = 0;
    setInterval(() => {
      if (document.hidden) return;
      i = (i + 1) % words.length;
      gsap.to(el, {
        yPercent: -115,
        duration: 0.4,
        ease: 'power3.in',
        onComplete: () => {
          el.textContent = words[i];
          if (colors[i]) scope.style.setProperty('--rotate-color', colors[i]);
          gsap.fromTo(el, { yPercent: 115, ...UNSNAP.from }, { yPercent: 0, ...UNSNAP.text, duration: 0.7, ease: 'expo.out' });
        },
      });
    }, 2400);
  });
}

/* ---------- "available" dots that run through the project palette (.pulse--cycle) ---------- */
export function initPulseColours() {
  const dots = [...document.querySelectorAll<HTMLElement>('.pulse--cycle')];
  if (!dots.length) return;
  const colours = ['var(--c-yellow)', 'var(--c-cyan)', 'var(--c-violet)', 'var(--c-red)'];
  let i = 0;
  setInterval(() => {
    if (document.hidden) return;
    i = (i + 1) % colours.length;
    dots.forEach((d) => d.style.setProperty('--pulse-c', colours[i]));
  }, 2400);
}

/* ---------- images fade in once loaded ---------- */
export function initImages() {
  if (reduced) return;
  html.classList.add('img-fade');
  document.querySelectorAll<HTMLImageElement>('img[loading="lazy"]').forEach((img) => {
    if (img.complete) img.classList.add('is-loaded');
    else {
      img.addEventListener('load', () => img.classList.add('is-loaded'), { once: true });
      img.addEventListener('error', () => img.classList.add('is-loaded'), { once: true });
    }
  });
}

/* ---------- image viewer: any element with data-lightbox="<large image url>" ---------- */
export function initLightbox() {
  const items = [...document.querySelectorAll<HTMLElement>('[data-lightbox]')];
  if (!items.length) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'lightbox';
  dlg.setAttribute('aria-label', 'Image viewer');
  const arrow = (d: string) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"></path></svg>`;
  // (beside the picture the cursor says "Close", on it nothing)
  dlg.innerHTML = `
    <div class="lightbox__stage" data-cursor="Close" data-lenis-prevent><img alt="" data-cursor="" /></div>
    <div class="lightbox__bar mono">
      <button type="button" class="step" data-prev aria-label="Previous image">${arrow('M13 8H3.5M7.5 4 3.5 8l4 4')}</button>
      <span class="lightbox__at"></span>
      <button type="button" class="step" data-next aria-label="Next image">${arrow('M3 8h9.5M8.5 4l4 4-4 4')}</button>
      <button type="button" class="lightbox__close" data-close>Close</button>
    </div>`;
  document.body.appendChild(dlg);
  const img = dlg.querySelector('img')!;
  const stage = dlg.querySelector<HTMLElement>('.lightbox__stage')!;
  const count = dlg.querySelector<HTMLElement>('.lightbox__at')!;
  const pad = (n: number) => String(n).padStart(2, '0');
  let index = 0;
  const show = (i: number) => {
    index = (i + items.length) % items.length;
    const it = items[index];
    stage.classList.remove('is-tall');
    img.style.opacity = '0';
    img.onload = () => {
      stage.classList.toggle('is-tall', img.naturalHeight / img.naturalWidth > 1.9);
      stage.scrollTop = 0;
      img.style.opacity = '1';
    };
    img.src = it.dataset.lightbox || '';
    img.alt = it.dataset.alt || '';
    count.textContent = `${pad(index + 1)} / ${pad(items.length)}`;
    if (items.length < 2) dlg.classList.add('is-single');
  };
  // the viewer sits in the top layer, above the custom cursor: the cursor moves in with it
  const cursor = document.querySelector<HTMLElement>('.cursor');
  const cursorHome = cursor?.parentElement ?? null;
  const open = (i: number) => {
    show(i);
    dlg.showModal();
    if (cursor) dlg.append(cursor);
    lockScroll(true);
  };
  dlg.addEventListener('close', () => {
    if (cursor && cursorHome) cursorHome.append(cursor);
    lockScroll(false);
  });
  items.forEach((it, i) => it.addEventListener('click', () => open(i)));
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target === stage) dlg.close();
  });
  dlg.querySelector('[data-close]')!.addEventListener('click', () => dlg.close());
  dlg.querySelector('[data-prev]')!.addEventListener('click', () => show(index - 1));
  dlg.querySelector('[data-next]')!.addEventListener('click', () => show(index + 1));
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') show(index + 1);
    if (e.key === 'ArrowLeft') show(index - 1);
  });
}
