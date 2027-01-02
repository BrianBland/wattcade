# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD painter art for the pixel stage: the tile atlas (towers, columns, doors).

The plates are made by hires.py, lines.py, gods.py and fronts.py.

    uv run tools/ripcord-art/paint.py [--src <study>/v4/paint] [--out src/games/ripcord/render/paint/art]

Inputs (the gitignored Art Lab study `dev/art-lab/studies/ripcord/v4/paint/`, never committed): the Grok tile sheets
(`grok/tiles-*.png`). Tiles stay hard-edged and lossless (36 px; recoloured per district at runtime).
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

from key import chroma, load, palette_of, quantise, resize_rgb, save

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

TILE = 36
TILE_COLORS = 48
TILE_NAMES = {
    'grok/tiles-metal.png': ['plate', 'diamond', 'hazard', 'pipes', 'concrete', 'corrugated'],
    'grok/tiles-bio.png': ['bone', 'vertebrae', 'veins', 'membrane', 'neontile', 'mesh'],
}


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
    manifest = {}
    total = tiles(o.src, o.out, manifest)
    with open(os.path.join(o.out, 'manifest.json'), 'w') as f:
        json.dump(manifest, f, indent=1)
    print(f'art: {total / 1024:.0f} KiB in {o.out}')


if __name__ == '__main__':
    main()
