# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD painter art for the pixel stage: the roofs' near strip and the tile atlas.

v5: the far and mid plates are full-resolution now (tools/ripcord-art/hires.py, drawn under the stage by
render/paint/hires.ts); this script keeps the pixel-stage art only.

    uv run tools/ripcord-art/paint.py [--src <study>/v4/paint] [--out src/games/ripcord/render/paint/art]

Inputs (the gitignored Art Lab study `dev/art-lab/studies/ripcord/v4/paint/`, never committed): `astra/roofs-near.png`
(split out of the rider's Midjourney mj/01) and the Grok tile sheets (`grok/tiles-*.png`).

The near strip ships at the size the 2-px art grid needs, as lossy WebP plus an offline palette; at runtime the
painter area-resamples it to the stage's own size, cuts a hard alpha and snaps it to that palette with a 4x4 ordered
dither (plates.ts), so it lands on the art-pixel grid. Tiles stay hard-edged and lossless (36 px; recoloured per
district at runtime).
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

from key import binary_alpha, chroma, has_chroma, load, palette_of, resize_premul, resize_rgb  # noqa: F401

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

# The near strip (relative to --src); the far and mid plates are hires.py's.
SETS = {
    'roofs': {'near': 'astra/roofs-near.png'},
}
# Shipped height (art px) = the 2-px grid's needs: a 1180x820 stage is 410 art px tall at px 2; the near strip is
# ~1.05 of the play area.
NEAR_H = 380
# The palette is taken at the 3-px size (what most frames show).
PAL_SCALE = 2 / 3
NEAR_COLORS = 16
QUALITY = 84
TILE = 36
TILE_COLORS = 48
TILE_NAMES = {
    'grok/tiles-metal.png': ['plate', 'diamond', 'hazard', 'pipes', 'concrete', 'corrugated'],
    'grok/tiles-bio.png': ['bone', 'vertebrae', 'veins', 'membrane', 'neontile', 'mesh'],
}


def hexes(pal):
    return ['#%02x%02x%02x' % tuple(int(round(v * 255)) for v in c) for c in pal]


def save_rgba(path, rgb, alpha=None):
    arr = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    if alpha is not None:
        a = (alpha.astype(np.uint8) * 255)[..., None]
        arr = np.concatenate([arr, a], axis=-1)
        arr[alpha == 0, :3] = 0
        Image.fromarray(arr, 'RGBA').save(path, 'WEBP', quality=QUALITY, method=6, alpha_quality=100, exact=False)
    else:
        Image.fromarray(arr, 'RGB').save(path, 'WEBP', quality=QUALITY, method=6)
    return os.path.getsize(path)


def plate(src, out, name, layer, rel, H, colors):
    rgb = load(os.path.join(src, rel))
    h0, w0, _ = rgb.shape
    w = round(w0 * H / h0)
    keyed = layer != 'far' and has_chroma(rgb)
    if keyed:
        crgb, a = chroma(rgb)
        big, a2 = resize_premul(crgb, a, w, H)
        mask = binary_alpha(a2)
        small, sa = resize_premul(crgb, a, round(w * PAL_SCALE), round(H * PAL_SCALE))
        pal = palette_of(small, sa >= 0.5, colors)
    else:
        big = resize_rgb(rgb, w, H, Image.LANCZOS)
        mask = None
        pal = palette_of(resize_rgb(rgb, round(w * PAL_SCALE), round(H * PAL_SCALE), Image.BOX), None, colors)
    file = f'{layer}-{name}.webp'
    size = save_rgba(os.path.join(out, file), big, mask)
    meta = {'file': file, 'w': w, 'h': H, 'keyed': bool(keyed), 'pal': hexes(pal)}
    if keyed:
        rows = np.where(mask.any(1))[0]
        meta['top'] = int(rows[0]) if len(rows) else 0
        base = big[-24:][mask[-24:]] if mask[-24:].any() else big[-24:].reshape(-1, 3)
        meta['base'] = '#%02x%02x%02x' % tuple(int(v * 255) for v in base.mean(0))
    return meta, size


def find_tiles(rgb):
    _, a = chroma(rgb)
    m = a > 0.5

    def runs(v):
        out, start = [], None
        for i, on in enumerate(v):
            if on and start is None:
                start = i
            if not on and start is not None:
                if i - start > 40:
                    out.append((start, i))
                start = None
        if start is not None and len(v) - start > 40:
            out.append((start, len(v)))
        return out

    boxes = []
    for y0, y1 in runs(m.mean(1) > 0.1):
        for x0, x1 in runs(m[y0:y1].mean(0) > 0.3):
            boxes.append((x0, y0, x1, y1))
    return boxes


def tiles(src, out, manifest):
    names, cells = [], []
    for sheet, labels in TILE_NAMES.items():
        rgb = load(os.path.join(src, sheet))
        boxes = find_tiles(rgb)
        if len(boxes) != len(labels):
            print(f'  {sheet}: found {len(boxes)} tiles, expected {len(labels)}', file=sys.stderr)
        for (x0, y0, x1, y1), label in zip(boxes, labels):
            # drop the frame Grok draws round each swatch
            ix, iy = round((x1 - x0) * 0.06), round((y1 - y0) * 0.06)
            crop = rgb[y0 + iy:y1 - iy, x0 + ix:x1 - ix]
            names.append(label)
            cells.append(resize_rgb(crop, TILE, TILE, Image.BOX))
    cols = 6
    rows = (len(cells) + cols - 1) // cols
    atlas = np.zeros((rows * TILE, cols * TILE, 3), dtype=np.float32)
    rects = {}
    for i, (label, t) in enumerate(zip(names, cells)):
        cx, cy = (i % cols) * TILE, (i // cols) * TILE
        atlas[cy:cy + TILE, cx:cx + TILE] = t
        rects[label] = [cx, cy, TILE, TILE]
    from key import quantise, save
    q = quantise(atlas, palette_of(atlas, None, TILE_COLORS), 0.04)
    size = save(os.path.join(out, 'tiles.webp'), q, None, lossless=True)
    manifest['tiles'] = {'file': 'tiles.webp', 'size': TILE, 'rects': rects}
    return size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/v4/paint'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art'))
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    manifest = {'sets': {}}
    total = 0
    for name, spec in SETS.items():
        meta = {}
        for layer, H, n in (('near', NEAR_H, NEAR_COLORS),):
            if layer not in spec:
                continue
            m, size = plate(o.src, o.out, name, layer, spec[layer], H, n)
            meta[layer] = m
            total += size
        manifest['sets'][name] = meta
        print(f'  {name}: ' + ', '.join(f"{k} {v['w']}x{v['h']}" for k, v in meta.items()))
    total += tiles(o.src, o.out, manifest)
    with open(os.path.join(o.out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f'art: {total / 1024:.0f} KiB in {o.out}')


if __name__ == '__main__':
    main()
