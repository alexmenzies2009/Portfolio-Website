# Alex Menzies — Portfolio

Your portfolio as a plain static website. No Framer, no subscription: the files in this
folder are the whole site. It is built with [Astro](https://astro.build), which turns the
content below into fast HTML pages you can host anywhere.

## Run it on your Mac

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:4321. The page refreshes when you save a file.

To produce the final site (it lands in the `dist` folder):

```bash
npm run build
```

The first build takes about two minutes because it creates every image in several sizes.
After that only changed images are rebuilt.

## Where things live

| What | Where |
| --- | --- |
| Projects: one folder each, text and images together | `src/content/work/` |
| Your name, intro texts, social links, CV, tools, playground pieces | `src/data/site.ts` |
| Portrait, service and playground images | `src/assets/` |
| Colours, fonts, spacing (dark and light) | `src/styles/global.css` |
| Pages | `src/pages/` |
| Logo, favicon, share image | `src/assets/brand/`, `public/` |

## Add a project

Every project is one folder in `src/content/work/`. The folder name is the web address:
`src/content/work/my-project/` becomes `/work/my-project`.

```
src/content/work/my-project/
  index.md     the text
  cover.jpg    the main image (cards, top of the project page)
  01.jpg       every other image in the folder becomes the gallery,
  02.png       in file-name order
  poster.jpg   only if the project has a video: a still of it, seen until the video plays
```

The quick way:

```bash
npm run new "My Project"
```

That creates the folder with a ready-to-edit `index.md`. Then:

1. Drop the images into the folder. Name the main one `cover` (`cover.jpg`, `cover.png`, ...). Any size works; they are resized automatically.
2. Open `index.md` and fill in the top part:

```md
---
title: "My Project"
tagline: "One line that sells it."
category: "Branding"
tags: ["Branding"]
tools: ["Illustrator", "Photoshop"]
---

The "About" text goes here. Leave a blank line between paragraphs.
```

That is all. Nothing else needs to be registered: the project shows up on `/work` and gets its own page.
The ten projects under "Selected work" on the home page, and the ones in its header, are picked by hand:
they are listed under `picks` at the top of `src/components/WorkStrips.astro` and
`src/components/LinesHero.astro`.

Optional lines for the top part:

- `order: 5` position in the work list. Leave it out and the project goes to the very front.
- `accent: "#19d3e0"` the project's colour, shown on its page.
- `tags` decide which filters on `/work` show it: Branding, Design, Print, UI/UX, Animation, AI.
- `link` (with `label` and `url`).
- `video` (with `provider: vimeo` or `youtube`, and `id`). It plays by itself, without sound, and gets its
  controls when it is clicked. Put a still of it in the folder as `poster.jpg` (or `.png`, `.webp`), or the
  cover is shown until it plays.

To remove a project, delete its folder.

**Handing a project to Claude:** put the images in a folder anywhere, say what the project is
(name, one-line description, type, tools), and ask Claude to "add this project". The steps above
are all it needs to do.

## The home page and its backups

- `/` is the home page: black, with everything large on it drawn in rings, like an engraving. Your
  portrait comes first; every few seconds a wave runs through it and leaves one of your projects,
  then you again. All other pages are made the same way.
- `/liquid` is the home page before that: a magazine cover, with your portrait made of project
  thumbnails. To switch back, copy `src/pages/liquid.astro` over `src/pages/index.astro` and take
  `title="Home, cover version" noindex` out of it. The work, about, playground, stack and contact
  pages that went with it are in the Git history, in the commit "projects fix" (`d4682bb`).
- `/work-v1/<project>/` is the project page before the present one and `/playground-classic` the
  Playground before. To switch back, copy `src/pages/work-v1/[slug].astro` over
  `src/pages/work/[slug].astro`, or `src/pages/playground-classic.astro` over
  `src/pages/playground.astro`, take the word `noindex` out of it, and in the project page turn
  every `/work-v1/` into `/work/`.
- Older still: `/backup-ring`, `/backup-strip`, `/backup` and `/classic` (home pages), `/test` and
  `/testv2` (experiments), and `/work-classic/<project>/` (a project page).

The backups and tests only open on your own computer (`npm run dev`). They are left out of the
built site (`localOnly` in `astro.config.mjs`), so online they answer "not found", and they are
hidden from search engines.

## Contact form

Messages are forwarded to your inbox by FormSubmit (set in `src/data/site.ts` under `contactForm`).
The very first message makes FormSubmit send you an "activate" email; click its link once and the
form is live. After activating, FormSubmit gives you a random code you can use in place of the
email address in the endpoint, so the address is not visible in the page source. `page`, right under
it, is where the form is once online (https://alexmenzies.vercel.app/contact/); change it along with
the address of the site.

## Put it online

The site is on GitHub and Vercel builds it from there: on every push Vercel installs the
packages, runs `npm run build` and publishes the `dist` folder it produces (it recognises Astro by
itself; `vercel.json` only sets how long browsers keep the files). That is why `node_modules` and
`dist` are not in the repository (see `.gitignore`): Vercel makes its own. Locally, `npm install`
brings `node_modules` back and `npm run build` makes a fresh `dist` whenever you want to check the
finished site. (`netlify.toml` is left from when the site was on Netlify; Vercel ignores it.)

The site takes itself to be at https://alexmenzies.vercel.app; that address goes into the canonical
links and the social-share pictures. Once you have a domain of your own, change it in
`astro.config.mjs` (or set `SITE_URL` as an environment variable at your host), and `page` of the
contact form in `src/data/site.ts`.

## The `migration` folder

Everything pulled from the old Framer site on 15 November 2026: the original texts
(`content.json`), the full-size original images (`assets/`, about 200 MB) and the scripts that
converted them. The site does not need this folder to run, so it is left out of the GitHub
repository (`.gitignore`) and only lives on this computer. Keep it as a backup, or delete it
once you are sure you have your originals elsewhere.

## Why `npm run` goes through `scripts/astro.mjs`

That small launcher makes sure Astro starts on a recent Node.js even when an old `node`
is sitting in a parent folder's `node_modules`, which otherwise takes over `npm` scripts.
