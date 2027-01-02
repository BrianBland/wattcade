# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD card icons. Packs the painted 512 px icons (one object each on a flat near-black field) into the atlas the
card tray, the build strip, the lobby's Forge and the new-upgrade line share.

    uv run tools/ripcord-art/icons.py <dir with <id>.png> [preview.png]

Each icon is centred on what is painted and scaled until it fills the badge's circle, so a thin lightning bolt and a
fat tank carry the same weight at 40 px. Writes src/games/ripcord/render/icons/icons.webp + icons.json (cell, columns,
ids in order). The paintings themselves are not committed.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'icons')
CELL, COLS = 160, 9
FIELD = np.array([0x0c, 0x10, 0x16], float)
SKIP = ('sheet', 'contact')
# The circle the painted object may reach, as a share of the cell's half width.
REACH = 0.9


def fit(path):
    im = Image.open(path).convert('RGB')
    a = np.asarray(im, float)
    # What is painted: clearly lighter than the field, without stray specks.
    lit = np.asarray(Image.fromarray((np.abs(a - FIELD).max(axis=2) > 34).astype('uint8') * 255).filter(ImageFilter.MedianFilter(7))) > 0
    ys, xs = np.nonzero(lit)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    r = np.percentile(np.hypot(xs - cx, ys - cy), 99.7)
    half = r / REACH
    size = int(round(half * 2))
    page = Image.new('RGB', (size, size), tuple(int(v) for v in FIELD))
    page.paste(im, (int(round(half - cx)), int(round(half - cy))))
    return page.resize((CELL, CELL), Image.LANCZOS).filter(ImageFilter.UnsharpMask(1.1, 60, 2))


def main():
    src = sys.argv[1]
    ids = sorted(f[:-4] for f in os.listdir(src) if f.endswith('.png') and not f.startswith(SKIP))
    rows = -(-len(ids) // COLS)
    sheet = Image.new('RGB', (COLS * CELL, rows * CELL), tuple(int(v) for v in FIELD))
    for i, name in enumerate(ids):
        sheet.paste(fit(os.path.join(src, name + '.png')), (i % COLS * CELL, i // COLS * CELL))
    os.makedirs(OUT, exist_ok=True)
    sheet.save(os.path.join(OUT, 'icons.webp'), quality=82, method=6)
    json.dump({'cell': CELL, 'cols': COLS, 'ids': ids}, open(os.path.join(OUT, 'icons.json'), 'w'), separators=(',', ':'))
    if len(sys.argv) > 2:
        sheet.save(sys.argv[2])
    print(len(ids), 'icons', sheet.size, os.path.getsize(os.path.join(OUT, 'icons.webp')) // 1024, 'KB')


main()
