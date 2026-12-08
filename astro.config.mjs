// @ts-check
import { defineConfig } from 'astro/config';
import { rm } from 'node:fs/promises';

// Test and backup pages are for local use only (npm run dev). They are taken out of the finished
// build, so no host ever publishes them (this works on Vercel, Netlify or anywhere else).
// Add any new test page here.
const LOCAL_ONLY = ['test', 'testv2', 'liquid', 'backup', 'backup-strip', 'backup-ring', 'classic', 'work-classic', 'bento'];
const localOnly = {
  name: 'local-only-pages',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      await Promise.all(LOCAL_ONLY.map((page) => rm(new URL(`${page}/`, dir), { recursive: true, force: true })));
    },
  },
};

// Set SITE_URL (e.g. https://alexmenzies.be) when you have a domain. It is used for
// canonical links and social-share (Open Graph) image URLs. Without it the site still
// builds and works; those tags are simply left out.
const site = process.env.SITE_URL || undefined;

// https://astro.build/config
export default defineConfig({
  site,
  compressHTML: true,
  devToolbar: { enabled: false },
  integrations: [localOnly],
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  image: {
    // Generated image variants are cached in node_modules/.astro, so only the first build is slow.
    service: { entrypoint: 'astro/assets/services/sharp', config: { limitInputPixels: false } },
  },
});
