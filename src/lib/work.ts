// Loads the projects. Each project is one folder in src/content/work:
//
//   src/content/work/my-project/
//     index.md      the text (title, tagline, category, ...)
//     cover.jpg     the image used on cards and at the top of the project page
//     01.jpg ...    every other image in the folder becomes the gallery, in file-name order
//     poster.jpg    a still of the project's film, if it has one: seen until the film plays (not in the gallery)
//
// Nothing else needs to be registered anywhere.
//
// The cover is often a second version of one of the other pictures (the same mockup on another
// background, or cropped closer). That picture is left out of the gallery, so no project page shows
// the same image twice: the gallery picture that looks most like the cover is dropped when the two
// are clearly alike (compared on a small, background-trimmed, contrast-normalised greyscale copy).
import path from 'node:path';
import sharp from 'sharp';
import type { ImageMetadata } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';

const files = import.meta.glob<{ default: ImageMetadata }>('/src/content/work/*/*.{jpg,jpeg,png,webp,avif,gif,JPG,JPEG,PNG,WEBP}', { eager: true });

export type Project = CollectionEntry<'work'> & { data: CollectionEntry<'work'>['data'] & { cover: ImageMetadata; gallery: ImageMetadata[]; /** a still of its film */ poster?: ImageMetadata; /** 1-based position in the list */ number: number } };

const isCover = (name: string) => /^cover\./i.test(name);
const isPoster = (name: string) => /^poster\./i.test(name);

// how alike two pictures must be (correlation, -1 to 1) for one to count as a copy of the cover
const SAME = 0.55;
const signatures = new Map<string, Promise<number[] | null>>();
function signature(file: string) {
  let sig = signatures.get(file);
  if (!sig) {
    sig = (async () => {
      try {
        const flat = await sharp(path.join(process.cwd(), file)).flatten({ background: '#fff' }).toBuffer();
        const trimmed = await sharp(flat).trim({ threshold: 30 }).toBuffer().catch(() => flat);
        const { data } = await sharp(trimmed).grayscale().resize(32, 32, { fit: 'fill' }).blur(0.6).raw().toBuffer({ resolveWithObject: true });
        const v = [...data];
        const mean = v.reduce((a, b) => a + b, 0) / v.length;
        const c = v.map((x) => x - mean);
        const len = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1;
        return c.map((x) => x / len);
      } catch {
        return null;
      }
    })();
    signatures.set(file, sig);
  }
  return sig;
}
const alike = (a: number[] | null, b: number[] | null) => (a && b ? a.reduce((sum, x, i) => sum + x * b[i], 0) : 0);

/** All projects, sorted by `order` (projects without one come first), with their images attached. */
export async function getWork(): Promise<Project[]> {
  const entries = await getCollection('work');
  const projects = await Promise.all(entries.map(async (entry) => {
    const prefix = `/src/content/work/${entry.id}/`;
    const found = Object.keys(files)
      .filter((file) => file.startsWith(prefix))
      .map((file) => ({ path: file, name: file.slice(prefix.length), image: files[file].default }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const poster = found.find((i) => isPoster(i.name))?.image;
    const images = found.filter((i) => !isPoster(i.name));
    if (!images.length) throw new Error(`Project "${entry.id}" has no images. Add at least a cover image to src/content/work/${entry.id}/`);
    let cover = images.find((i) => isCover(i.name)) ?? images[0];
    let rest = images.filter((i) => i !== cover);
    const px = (i: (typeof images)[number]) => i.image.width * i.image.height;
    // leave out the picture the cover was made from (and when that one is the sharper file, it
    // becomes the cover instead)
    if (rest.length) {
      const coverSig = await signature(cover.path);
      const scores = await Promise.all(rest.map(async (i) => alike(coverSig, await signature(i.path))));
      const best = scores.indexOf(Math.max(...scores));
      if (scores[best] >= SAME) {
        const twin = rest[best];
        rest = rest.filter((_, k) => k !== best);
        if (px(twin) > px(cover) * 1.5) cover = twin;
      }
    }
    // a cover too small to look sharp on the cards trades places with the first large picture
    const short = (i: (typeof images)[number]) => Math.min(i.image.width, i.image.height);
    if (short(cover) < 900) {
      const big = rest.find((i) => short(i) >= 1400);
      if (big) {
        rest = [cover, ...rest.filter((i) => i !== big)];
        cover = big;
      }
    }
    const gallery = rest.map((i) => i.image);
    return { ...entry, data: { ...entry.data, cover: cover.image, gallery, poster, number: 0 } } as Project;
  }));
  projects.sort((a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title));
  projects.forEach((p, i) => (p.data.number = i + 1));
  return projects;
}
