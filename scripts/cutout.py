"""Remake src/assets/about/portrait-cutout.webp (the person without the background) from
src/assets/about/portrait.webp.

1. BiRefNet-portrait (through rembg) finds the person twice: on the whole photo and on a closer
   square around the head, whose finer hair edge is blended in around the head.
2. The mask is tidied: well inside the person it is solid, well outside it is empty (a faint
   speck of background is faded out).
3. PyMatting estimates the person's own colour in every see-through edge pixel, so no green or
   sky from the background is left in the edge (that is what showed as a light or green outline).
   The outermost pixels then take their colour from just inside the person: the phone sharpened
   the photo, which left a thin dark-brown rim along the shirt and the arms.
4. Scaled down premultiplied (so the edge does not darken) to the size of the old cut-out and
   saved with its transparency.

Needs Python with: rembg onnxruntime pymatting scipy numpy pillow. The model (about 1 GB) is
downloaded on first use to U2NET_HOME (default ~/.u2net).

    python scripts/cutout.py
"""

import os
import sys

import numpy as np
from PIL import Image
from pymatting import estimate_foreground_ml
from rembg import new_session
from scipy import ndimage as ndi

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src', 'assets', 'about', 'portrait.webp')
OUT = os.path.join(ROOT, 'src', 'assets', 'about', 'portrait-cutout.webp')
WIDTH = 1200  # the cut-out's width (the site scales it from here)
RIM = 4  # px of the photo along the outline that take their colour from inside


def mask(session, img):
    return np.asarray(session.predict(img)[0]).astype(np.float64) / 255


def main():
    photo = Image.open(SRC).convert('RGB')
    W, H = photo.size
    img = np.asarray(photo).astype(np.float64) / 255
    session = new_session('birefnet-portrait')

    # 1. the whole photo, then a closer square around the head
    alpha = mask(session, photo)
    rows = np.nonzero((alpha > 0.5).any(axis=1))[0]
    top = int(rows[0])
    band = alpha[top : top + int(0.06 * H)] > 0.5
    cx = int(np.nonzero(band.any(axis=0))[0].mean())
    side = int(0.48 * W)
    x0 = min(max(0, cx - side // 2), W - side)
    y0 = max(0, top - int(0.06 * side))
    y1 = min(H, y0 + side)
    head = mask(session, photo.crop((x0, y0, x0 + side, y1)))
    hh, hw = head.shape
    yy, xx = np.mgrid[0:hh, 0:hw]
    edge = np.minimum.reduce([xx, hw - 1 - xx, yy, hh - 1 - yy]).astype(np.float64)
    w = np.clip((edge - 40) / 120, 0, 1)  # the head's mask counts fully away from its square's edges
    alpha[y0:y1, x0 : x0 + hw] = alpha[y0:y1, x0 : x0 + hw] * (1 - w) + head * w

    # 2. solid inside, empty well outside
    person = ndi.binary_fill_holes(alpha > 0.5)
    alpha[ndi.distance_transform_edt(person) > 12] = 1.0
    out = ndi.distance_transform_edt(~person)
    alpha *= np.clip(1 - (out - 6) / 8, 0, 1)
    alpha[alpha < 0.01] = 0
    alpha[alpha > 0.99] = 1

    # 3. the person's own colour at the edge, and the rim taken from just inside
    fg = np.clip(estimate_foreground_ml(img, alpha), 0, 1)
    depth = ndi.distance_transform_edt(alpha >= 0.995)  # how far inside the solid part
    inner = (depth > RIM).astype(np.float64)
    rim = (alpha > 0) & (depth <= RIM)
    inside = np.zeros_like(fg)
    weight = np.zeros_like(alpha)
    for sigma in (3, 6, 12):  # wider where the solid part is far away (thin hair)
        wsum = ndi.gaussian_filter(inner, sigma)
        csum = np.dstack([ndi.gaussian_filter(fg[..., c] * inner, sigma) for c in range(3)])
        take = (weight < 0.05) & (wsum > 0.05)
        inside[take] = csum[take] / wsum[take, None]
        weight[take] = wsum[take]
    use = rim & (weight > 0)
    fg[use] = inside[use]

    # 4. premultiplied, scaled down, straight again; under the empty pixels the nearest edge colour
    size = (WIDTH, int(WIDTH * H / W))  # 1304 for this photo, as before
    pm = np.dstack([fg * alpha[..., None], alpha]).astype(np.float32)
    small = np.dstack([np.asarray(Image.fromarray(pm[..., c], 'F').resize(size, Image.LANCZOS)) for c in range(4)])
    small = np.clip(small, 0, 1)
    a = small[..., 3]
    rgb = np.where(a[..., None] > 1e-4, small[..., :3] / np.maximum(a[..., None], 1e-4), 0)
    rgb = np.clip(rgb, 0, 1)
    empty = a < 1 / 255
    _, (iy, ix) = ndi.distance_transform_edt(empty, return_indices=True)
    rgb = rgb[iy, ix]
    a = np.where(empty, 0, a)
    rgba = np.dstack([rgb, a])
    Image.fromarray((rgba * 255).round().astype(np.uint8), 'RGBA').save(OUT, 'WEBP', quality=92, alpha_quality=100, method=6, exact=True)
    print(f'{OUT}: {size[0]}x{size[1]}')


if __name__ == '__main__':
    sys.exit(main())
