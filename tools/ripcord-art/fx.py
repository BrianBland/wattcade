# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD strike FX atlas (shared: Blade's hero puffs, Bestiary's blood bursts): keys Grok's 47-fx sheet on #00FF00,
scales every effect to one master resolution and packs fx.png + fx.json with one shared 24-colour palette.

    uv run tools/ripcord-art/fx.py <dir with 47-fx.png>

The Grok original is reference art and is never committed; only the small processed atlas ships.
"""
import os
import sys

import numpy as np

from key import chroma, load, pack_atlas, resize_premul

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rig', 'art')


# FX sheet (47-fx.png, 1280x720): one box per effect, everything keyed inside it belongs to it.
FX_BOXES = {
    'slash1': (50, 40, 240, 190), 'slash2': (40, 200, 240, 400), 'slash3': (35, 405, 245, 665),
    'blood1': (255, 35, 540, 190), 'blood2': (250, 200, 540, 440), 'blood3': (250, 445, 540, 670),
    'sparks1': (570, 35, 950, 190), 'star': (610, 60, 730, 185), 'sparks2': (565, 200, 955, 445),
    'ring': (560, 515, 915, 650), 'dust1': (975, 35, 1225, 195), 'dust2': (975, 200, 1225, 370),
    'dust3': (975, 390, 1225, 505), 'speed': (930, 515, 1240, 660),
}
# Source px per world unit for the FX sheet, and the shipped master px per unit (runtime downsamples to u).
FX_SRC_U = 170.0
FX_MASTER = 72.0


def fx(src):
    rgb, a = chroma(load(os.path.join(src, '47-fx.png')))
    s = FX_MASTER / FX_SRC_U
    parts = {}
    for name, (x0, y0, x1, y1) in FX_BOXES.items():
        sub_a = a[y0:y1, x0:x1].copy()
        sub_a[sub_a < 0.08] = 0
        ys, xs = np.nonzero(sub_a > 0.08)
        cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        prgb = rgb[y0 + cy0:y0 + cy1, x0 + cx0:x0 + cx1]
        pa = sub_a[cy0:cy1, cx0:cx1]
        w, h = max(1, round((cx1 - cx0) * s)), max(1, round((cy1 - cy0) * s))
        r2, a2 = resize_premul(prgb, pa, w, h)
        parts[name] = {'rgb': r2, 'a': a2, 'pivots': {'c': [w / 2, h / 2], 'b': [w / 2, h], 'r': [w, h / 2]}}
    pack_atlas(parts, 512, 24, FX_MASTER, os.path.join(OUT, 'fx'))


if __name__ == '__main__':
    fx(sys.argv[1])
