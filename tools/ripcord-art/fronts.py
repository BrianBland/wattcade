# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD: the painted walls under every floor, roof and ledge, and the dark structures that pass between the rider and
the city. Run it after hires.py (it adds to hi.json).

    uv run tools/ripcord-art/fronts.py [--src dev/art-lab/studies/ripcord/v10] [--only bellyard,market] [--preview <dir>]

Sources (Astra, 1536x1024): `front-<name>.png`, a building seen square on, six storeys, a plain slab edge along the
top, seamless sideways, sinking into the dark; `near-<name>.png`, four or five separate structures rising from the
bottom edge on flat #00ff00. Output: `front-<set>-<district>.webp`, `near-<set>-<district>.webp`, and in hi.json
`fronts` (size, the colour that goes on below it, measured reds) and `nears` (size, and each structure's box).
"""
import argparse
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

from hires import hero_red_share, hexrgb, hsv_to_rgb, luma, red_share, warm_red
from key import load, rgb_to_hsv, smooth

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# district: (plate set, source name, front's gain, its tint and the share of it, near's gain)
WEARS = {
    'bellyard': ('roofs', 'roofs', 1.0, None, 0.0, 0.62),
    'kennel': ('maglev', 'kennel', 1.0, None, 0.0, 0.62),
    'market': ('market', 'market', 1.0, None, 0.0, 0.6),
    'foundry': ('foundry', 'foundry', 1.0, None, 0.0, 0.6),
    'ossuary': ('scrapyard', 'scrapyard', 1.0, None, 0.0, 0.62),
    'cathedral': ('heart', 'heart', 1.0, None, 0.0, 0.6),
    # Daybreak is the roofs at dawn
    'daybreak': ('roofs', 'roofs', 1.35, '#8a7a80', 0.16, 0.85),
}


def grade(c, gain, tint, k):
    c = np.clip(c * gain, 0, 1)
    if tint:
        t = hexrgb(tint)
        c = c * (1 - k) + (luma(c)[..., None] * 1.6 + 0.04) * t * k
    return warm_red(np.clip(c, 0, 1))


def quiet(c):
    """A last step of the plate's fall into the dark, the lit windows kept longer than the wall round them."""
    h = c.shape[0]
    y = np.linspace(0, 1, h, dtype=np.float32)
    k = 1 - smooth(0.45, 1.0, y) * 0.3
    _, s, v = rgb_to_hsv(c)
    lit = smooth(0.35, 0.7, v) * 0.5
    return c * (k[:, None] + (1 - k[:, None]) * lit)[..., None]


def even(c, target=0.082):
    """One wall brightness for every district (mean luma of the two top storeys)."""
    m = float(luma(c[40:400]).mean())
    return np.clip(c * float(np.clip(target / max(m, 1e-3), 0.6, 1.7)), 0, 1)


def cut(c):
    """Alpha of a structure plate, with the holes the painter's own key punched in the metal filled again."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    green = (g - np.maximum(r, b)) > 0.22
    lab, n = ndimage.label(green)
    if n:
        sizes = ndimage.sum(green, lab, np.arange(1, n + 1))
        edge = green & ~ndimage.binary_erosion(green)
        rim = ndimage.sum(edge, lab, np.arange(1, n + 1))
        # a hole that is a splinter or all ragged edge is a fault; a clean gap in a lattice is not
        fault = (sizes < 30) | ((sizes < 9000) & (rim * rim / (4 * np.pi * np.maximum(sizes, 1)) > 3.2))
        holes = np.concatenate([[False], fault])[lab]
    else:
        holes = green
    solid = ~green | holes
    solid = ndimage.binary_opening(solid, iterations=1) | (solid & ~holes)
    # colour for the filled holes, and no green in the rims
    good = ~green & ((g - np.maximum(r, b)) < 0.05)
    idx = ndimage.distance_transform_edt(~good, return_distances=False, return_indices=True)
    fill = c[idx[0], idx[1]]
    out = np.where(good[..., None], c, fill)
    a = ndimage.gaussian_filter(solid.astype(np.float32), 0.6)
    return out, np.clip((a - 0.2) / 0.6, 0, 1)


def pieces(a, gap=10):
    """[x0, x1, top] of each structure."""
    cols = (a > 0.5).sum(0) > 2
    cols = ndimage.binary_closing(np.pad(cols, gap), iterations=gap)[gap:-gap]
    lab, n = ndimage.label(cols)
    out = []
    for i in range(1, n + 1):
        xs = np.where(lab == i)[0]
        rows = np.where((a[:, xs[0]:xs[-1] + 1] > 0.5).any(1))[0]
        if xs[-1] - xs[0] < 24 or len(rows) < 60:
            continue
        out.append([int(max(0, xs[0] - 2)), int(min(a.shape[1], xs[-1] + 3)), int(rows[0])])
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/v10'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art/hi'))
    ap.add_argument('--only', default=None)
    ap.add_argument('--preview', default=None)
    o = ap.parse_args()
    mpath = os.path.join(o.out, 'hi.json')
    with open(mpath) as f:
        manifest = json.load(f)
    fronts, nears = manifest.setdefault('fronts', {}), manifest.setdefault('nears', {})
    for d, (pset, name, gain, tint, tk, ngain) in WEARS.items():
        if o.only and d not in o.only.split(','):
            continue
        key = f'{pset}-{d}'
        src = os.path.join(o.src, f'front-{name}.png')
        if os.path.exists(src):
            c = grade(quiet(even(load(src))), gain, tint, tk)
            base = c[-60:].reshape(-1, 3).mean(0) * 0.6
            n = 90  # the last rows run into the colour that goes on below
            t = smooth(0, 1, np.linspace(0, 1, n, dtype=np.float32))[:, None, None]
            c[-n:] = c[-n:] * (1 - t) + base * t
            path = os.path.join(o.out, f'front-{key}.webp')
            im = Image.fromarray((c * 255 + 0.5).astype(np.uint8))
            im.save(path, 'WEBP', quality=72, method=6)
            fronts[key] = {
                'w': im.width, 'h': im.height, 'base': '#%02x%02x%02x' % tuple(int(x * 255 + 0.5) for x in base),
                'red': round(red_share(c), 5), 'hero': round(hero_red_share(c), 5), 'bytes': os.path.getsize(path),
            }
            print(f'  front-{key:18s} luma {float(luma(c[40:400]).mean()):.3f} hero {fronts[key]["hero"]} {os.path.getsize(path) / 1024:.0f} KiB')
            if o.preview:
                im.save(os.path.join(o.preview, f'front-{key}.png'))
        src = os.path.join(o.src, f'near-{name}.png')
        if os.path.exists(src):
            c, a = cut(load(src))
            m = a > 0.5
            # one darkness for every district's structures: between the rider and the city, darker than both
            g = float(np.clip(0.075 / max(1e-3, float(np.median(luma(c)[m]))), 0.45, 1.3)) * ngain / 0.62
            _, s, v = rgb_to_hsv(c)
            lit = smooth(0.5, 0.8, v)
            c = grade(c * (g * (1 - lit) + 0.9 * lit)[..., None], 1.0, tint, tk)
            out = np.concatenate([c, a[..., None]], -1)
            path = os.path.join(o.out, f'near-{key}.webp')
            im = Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')
            im.save(path, 'WEBP', quality=68, method=6, alpha_quality=70)
            nears[key] = {
                'w': im.width, 'h': im.height, 'at': pieces(a), 'red': round(red_share(c, a), 5),
                'hero': round(hero_red_share(c, a), 5), 'bytes': os.path.getsize(path),
            }
            print(f'  near-{key:19s} {nears[key]["at"]} hero {nears[key]["hero"]} {os.path.getsize(path) / 1024:.0f} KiB')
            if o.preview:
                bg = Image.new('RGBA', im.size, (90, 120, 130, 255))
                bg.alpha_composite(im)
                bg.convert('RGB').save(os.path.join(o.preview, f'near-{key}.png'))
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=1)


if __name__ == '__main__':
    main()
