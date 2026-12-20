# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD v4 painter art (cyber-metal): turns the district originals into the shipped plates and tile atlas.

    uv run tools/ripcord-art/paint.py [--src <study>/v4/paint] [--out src/games/ripcord/render/paint/art]

Inputs (the gitignored Art Lab study `dev/art-lab/studies/ripcord/v4/paint/`, never committed): `astra/` holds layers
Astra split out of the rider's Midjourney targets (mj/01 → roofs far/mid/near, mj/07 → market far/mid), `grok/` the
Grok generations in the mj/01 style for the districts with no MJ art (maglev, foundry, scrapyard, heart, tiles). The
far plates carry the dead god where the district sees it: far on the Antenna Roofs, the ribcage over the maglev
lines, the spine over the foundry, the skull looming over the scrapyard; the Night Market lies under the decks and
the Heart is inside him.

Plates ship once, at the size the 2-px art grid needs (the largest), as lossy WebP plus an offline palette per plate.
At runtime the painter area-resamples each plate to the stage's own size (any px, and the far plate grows with ride
progress), cuts a hard alpha and snaps every pixel to that palette with a 4x4 ordered dither, so every layer lands on
the art-pixel grid in limited ramps (no smooth upscaled skies, iter-4 review #7) at whatever grid the renderer uses.
Tiles stay hard-edged and lossless (36 px; recoloured per district at runtime).
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

from key import binary_alpha, chroma, has_chroma, load, palette_of, resize_premul, resize_rgb  # noqa: F401

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

# Plate sets: far / mid / near sources (relative to --src) and the god's chest in the far plate (x, y 0..1, None =
# not in view). Picks from the 2026-12-19 rounds (variants stay in the study): Midjourney splits (astra*/) wherever
# the rider's art covers a district; outdoor districts keep a far plate with the dead god on the horizon.
SETS = {
    'roofs': {'far': 'astra/roofs-far.png', 'mid': 'astra/roofs-mid.png', 'near': 'astra/roofs-near.png', 'god': (0.3, 0.22)},
    'maglev': {'far': 'grok/maglev-far.png', 'mid': 'astra2/kennel-mid.png', 'god': (0.5, 0.3)},
    'market': {'far': 'astra/market-far.png', 'mid': 'astra/market-mid.png', 'god': None},
    'foundry': {'far': 'grok/foundry-far-a.png', 'mid': 'astra2/foundry-mid.png', 'god': (0.36, 0.28)},
    'scrapyard': {'far': 'grok/scrapyard-far.png', 'mid': 'grok/scrapyard-mid.png', 'god': (0.5, 0.36)},
    'heart': {'far': 'astra2/heart-far.png', 'mid': 'astra2/heart-mid.png', 'god': None},
}
# Shipped heights (art px) = the 2-px grid's needs: a 1180x820 stage is 410 art px tall at px 2, the far plate fills
# 0.98 of it and grows to 1.3x with the god; the mid plate is ~1.12 of the play area; the near strip ~1.05.
FAR_H = 560
MID_H = 430
NEAR_H = 380
# The palette is taken at the 3-px size (what most frames show): enough steps for the skies, no smooth ramps.
PAL_SCALE = 2 / 3
FAR_COLORS = 64
MID_COLORS = 56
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
        for layer, H, n in (('far', FAR_H, FAR_COLORS), ('mid', MID_H, MID_COLORS), ('near', NEAR_H, NEAR_COLORS)):
            if layer not in spec:
                continue
            m, size = plate(o.src, o.out, name, layer, spec[layer], H, n)
            if layer == 'far':
                m['god'] = spec['god']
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
