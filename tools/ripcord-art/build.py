# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD v3 painter art: turns the Grok originals into the small shipped plates and tile atlas.

    uv run tools/ripcord-art/build.py [--src dev/art-lab/studies/ripcord/v3] [--out src/games/ripcord/render/paint/art]

Inputs (gitignored Art Lab study, never committed): <set>-far.png (full-bleed sky + horizon), <set>-mid.png (on #00FF00
chroma, except full-bleed interiors), 30/31/32-tiles-*.png (six tiles each on chroma). All 1280x720.

Pipeline per plate: chroma key with despill (premultiplied, so no green fringe), area downscale to art-pixel resolution,
binary alpha with a one-pixel cleanup, adaptive palette quantisation with a 4x4 ordered dither, WebP export. Far plates
keep smooth sky gradients (lossy WebP); mid plates and tiles stay hard-edged (lossless). manifest.json carries sizes,
the dead god's anchor in each far plate, each mid plate's ground line and the tile rects.
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

from key import BAYER4, binary_alpha, chroma, has_chroma, load, palette_of, quantise, resize_premul, resize_rgb, save  # noqa: F401

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

# Plate sets and their art. god: (x, y) of the god's chest in the far plate, 0..1 (None = no god in the plate).
SETS = {
    'bellyard': {'god': (0.56, 0.43)},
    'rooftops': {'god': (0.70, 0.50)},
    'train': {'god': (0.62, 0.62)},
    'market': {'god': (0.36, 0.57)},
    'foundry': {'god': None},
    'ferry': {'god': None},
    'cathedral': {'god': None},
}
FAR_H = 360  # far plates: art px tall (scaled at runtime with ride progress, so they stay soft)
MID_H = 220  # mid plates: drawn 1:1 into the pixel stage (about 7 hero heights)
TILE = 36  # tile edge in art px
FAR_COLORS = 96
MID_COLORS = 64
TILE_COLORS = 48

def far_plate(src, out, name, meta):
    rgb = load(os.path.join(src, f'{name}-far.png'))
    h0, w0, _ = rgb.shape
    w = round(w0 * FAR_H / h0)
    small = resize_rgb(rgb, w, FAR_H, Image.LANCZOS)
    pal = palette_of(small, None, FAR_COLORS)
    q = quantise(small, pal, 0.035)
    size = save(os.path.join(out, f'far-{name}.webp'), q, lossless=False, quality=88)
    meta['far'] = {'file': f'far-{name}.webp', 'w': w, 'h': FAR_H, 'god': SETS[name]['god']}
    return size


def mid_plate(src, out, name, meta):
    rgb = load(os.path.join(src, f'{name}-mid.png'))
    h0, w0, _ = rgb.shape
    w = round(w0 * MID_H / h0)
    keyed = has_chroma(rgb)
    if keyed:
        crgb, a = chroma(rgb)
        small, a2 = resize_premul(crgb, a, w, MID_H)
        mask = binary_alpha(a2)
    else:
        small = resize_rgb(rgb, w, MID_H)
        mask = np.ones((MID_H, w), dtype=bool)
    pal = palette_of(small, mask, MID_COLORS)
    q = quantise(small, pal, 0.05)
    rows = np.where(mask.any(1))[0]
    top = int(rows[0]) if len(rows) else 0
    # skyline profile: first opaque row per 8-px column band (for haze and silhouettes behind it)
    size = save(os.path.join(out, f'mid-{name}.webp'), q, mask if keyed else None, lossless=True)
    # average colour of the bottom rows: the haze the plate sinks into
    base = small[-24:][mask[-24:]] if mask[-24:].any() else small[-24:].reshape(-1, 3)
    meta['mid'] = {
        'file': f'mid-{name}.webp',
        'w': w,
        'h': MID_H,
        'top': top,
        'keyed': keyed,
        'base': '#%02x%02x%02x' % tuple(int(v * 255) for v in base.mean(0)),
    }
    return size


def find_tiles(rgb):
    _, a = chroma(rgb)
    m = a > 0.5
    cols = m.mean(0) > 0.15
    rows = m.mean(1) > 0.1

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
    for y0, y1 in runs(rows):
        sub = m[y0:y1].mean(0) > 0.3
        for x0, x1 in runs(sub):
            boxes.append((x0, y0, x1, y1))
    return boxes


TILE_NAMES = {
    '30-tiles-stone': ['brick', 'panel', 'cobble', 'mossbrick', 'flag', 'rubble'],
    '31-tiles-metal': ['brass', 'grate', 'pipes', 'mesh', 'rust', 'organ'],
    '32-tiles-wood': ['slate', 'scaffold', 'planks', 'shingle', 'crate', 'ladder'],
}


def tiles(src, out, manifest):
    names, cells = [], []
    for sheet, labels in TILE_NAMES.items():
        rgb = load(os.path.join(src, f'{sheet}.png'))
        boxes = find_tiles(rgb)
        if len(boxes) != len(labels):
            print(f'  {sheet}: found {len(boxes)} tiles, expected {len(labels)}', file=sys.stderr)
        for (x0, y0, x1, y1), label in zip(boxes, labels):
            # drop the bevelled frame Grok draws around each swatch
            ix, iy = round((x1 - x0) * 0.045), round((y1 - y0) * 0.045)
            crop = rgb[y0 + iy:y1 - iy, x0 + ix:x1 - ix]
            t = resize_rgb(crop, TILE, TILE, Image.BOX)
            names.append(label)
            cells.append(t)
    n = len(cells)
    cols = 6
    rows = (n + cols - 1) // cols
    atlas = np.zeros((rows * TILE, cols * TILE, 3), dtype=np.float32)
    rects = {}
    for i, (label, t) in enumerate(zip(names, cells)):
        cx, cy = (i % cols) * TILE, (i // cols) * TILE
        atlas[cy:cy + TILE, cx:cx + TILE] = t
        rects[label] = [cx, cy, TILE, TILE]
    pal = palette_of(atlas, None, TILE_COLORS)
    q = quantise(atlas, pal, 0.04)
    size = save(os.path.join(out, 'tiles.webp'), q, None, lossless=True)
    manifest['tiles'] = {'file': 'tiles.webp', 'size': TILE, 'rects': rects}
    return size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/v3'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art'))
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    manifest = {'sets': {}}
    total = 0
    for name in SETS:
        meta = {}
        if os.path.exists(os.path.join(o.src, f'{name}-far.png')):
            total += far_plate(o.src, o.out, name, meta)
        if os.path.exists(os.path.join(o.src, f'{name}-mid.png')):
            total += mid_plate(o.src, o.out, name, meta)
        manifest['sets'][name] = meta
        print(f'  {name}: ' + ', '.join(f"{k} {v['w']}x{v['h']}" for k, v in meta.items()))
    total += tiles(o.src, o.out, manifest)
    with open(os.path.join(o.out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f'art: {total / 1024:.0f} KiB in {o.out}')


if __name__ == '__main__':
    main()
