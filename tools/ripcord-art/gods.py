# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD: the dead gods, one to a district, cut out of the rider's Midjourney paintings (mj/22..37 in the gitignored
study). Each is painted dark on a pale, almost empty ground: the ground is modelled (a smooth fit to its own pale
pixels), what differs from it is the god, and the haze he will stand in is mixed in here once.

    uv run tools/ripcord-art/gods.py [--src dev/art-lab/studies/ripcord/mj] [--out .../paint/art/hi] [--preview <dir>]

Output: `god-<district>.webp` (premultiplied-clean alpha) and their sizes in `hi.json` under `gods`.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
W = 1400

# air: what his shadows fade into. lit: his highlights lean to it (k of the way). haze: how far he is lost in the air.
# foot: the share of his height sunk behind the skyline. tall: his height as a share of the play area. mist: how much of
# his foot fades out. floor: where the painting's ground is cut off (a share of its height), when he does not stand on it.
GODS = {
    'bellyard': {'src': '36-fours-3', 'air': '#7a7466', 'lit': ('#ffc890', 0.25), 'haze': 0.34, 'foot': 0.22, 'tall': 0.74, 'mist': 0.16},
    'foundry': {'src': '25-god-fallen', 'air': '#7c4a30', 'lit': ('#ff9a50', 0.4), 'haze': 0.34, 'foot': 0.05, 'tall': 0.62, 'mist': 0.16},
    'market': {'src': '33-kneel-4', 'air': '#7a3a4c', 'lit': ('#ff7a90', 0.35), 'haze': 0.36, 'foot': 0.12, 'tall': 0.92, 'mist': 0.12},
    # (the Scrapyard's own god is the skull painted into its horizon; the horned one lies on the last skyline, at dawn)
    'daybreak': {'src': '23-god-horned', 'air': '#a08c88', 'lit': ('#ffd8a8', 0.4), 'haze': 0.36, 'foot': 0.14, 'tall': 0.5, 'mist': 0.18},
    'kennel': {'src': '28-hound-3', 'air': '#4a6480', 'lit': ('#90e0ff', 0.35), 'haze': 0.34, 'foot': 0.12, 'tall': 0.72, 'mist': 0.12},
    'cathedral': {'src': '24-god-hung', 'air': '#5c2c38', 'lit': ('#ff6070', 0.35), 'haze': 0.34, 'foot': -0.1, 'tall': 0.62, 'mist': 0, 'floor': 0.9},
}


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) / 255


def luma(c):
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ground(c):
    """The empty ground behind him: a cubic in x and y fitted to the pale, flat pixels, again without its outliers."""
    h, w = c.shape[:2]
    k = 8
    small = c[::k, ::k]
    Y = luma(small)
    flat = ndimage.maximum_filter(Y, 5) - ndimage.minimum_filter(Y, 5) < 0.05
    sel = flat & (Y > np.percentile(Y, 40))
    yy, xx = np.mgrid[0:small.shape[0], 0:small.shape[1]]
    yy, xx = yy / small.shape[0], xx / small.shape[1]
    basis = lambda x, y: np.stack([x ** i * y ** j for i in range(4) for j in range(4 - i)], -1)
    B = basis(xx, yy)
    for _ in range(4):
        coef, *_ = np.linalg.lstsq(B[sel], small[sel], rcond=None)
        err = np.abs(B @ coef - small).max(-1)
        sel = flat & (err < 0.07)
    Yf, Xf = np.mgrid[0:h, 0:w]
    return (basis(Xf / w, Yf / h) @ coef).astype(np.float32)


def cut(c):
    g = ground(c)
    dark = luma(g) - luma(c)
    diff = np.abs(c - g).max(-1)
    a = np.maximum(smooth(0.07, 0.17, dark), smooth(0.16, 0.3, diff))
    # his own body: the big connected pieces; the ground's smudges, brush marks and cast shadow go
    solid = a > 0.5
    lab, n = ndimage.label(ndimage.binary_dilation(solid, iterations=2))
    if n:
        size = ndimage.sum(solid, lab, np.arange(1, n + 1))
        keep = np.isin(lab, 1 + np.where(size > max(400, 0.004 * size.max()))[0])
        a = a * keep
    # pin holes in him (a pale rivet, a highlight the colour of the ground) are him
    hole, m = ndimage.label(a < 0.5)
    if m:
        ids = np.arange(1, m + 1)
        size = ndimage.sum(a < 0.5, hole, ids)
        # a bigger one is him when it is not the ground's colour (a pale plate); the ground shows through his ribs
        off = ndimage.mean(diff, hole, ids)
        him = (size < 90) | ((size < 0.02 * a.size) & (off > 0.09))
        a = np.where(np.isin(hole, ids[him]), 1, a)
    return a, g


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/mj'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art/hi'))
    ap.add_argument('--preview', default=None)
    ap.add_argument('--only', default=None)
    o = ap.parse_args()
    mpath = os.path.join(o.out, 'hi.json')
    with open(mpath) as f:
        manifest = json.load(f)
    gods = manifest.setdefault('gods', {})
    for d, q in GODS.items():
        if o.only and d not in o.only.split(','):
            continue
        c = np.asarray(Image.open(os.path.join(o.src, q['src'] + '.jpg')).convert('RGB'), dtype=np.float32) / 255
        a, g = cut(c)
        a[round(q.get('floor', 1) * a.shape[0]):] = 0
        # take the ground out of his soft edge
        c = np.clip((c - g * (1 - a[..., None])) / np.maximum(a[..., None], 0.05), 0, 1)
        ys, xs = np.where(a > 0.5)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        c, a = c[y0:y1, x0:x1], a[y0:y1, x0:x1]
        # his feet are lost in the mist: the painting's own ground and shadow never show
        a = a * (1 - smooth(1 - q['mist'], 1, np.linspace(0, 1, a.shape[0], dtype=np.float32)))[:, None] if q['mist'] else a
        # his light leans to the district's, his shadows fade into its air (more toward his feet)
        Y = luma(c)[..., None]
        lit, k = hexrgb(q['lit'][0]), q['lit'][1]
        c = c * (1 - k) + np.clip(lit * Y / max(1e-3, float(luma(lit))), 0, 1) * k
        fade = np.linspace(q['haze'] * 0.85, min(0.9, q['haze'] * 1.7), c.shape[0], dtype=np.float32)[:, None, None]
        c = np.clip(c * 0.92, 0, 1) * (1 - fade) + hexrgb(q['air']) * fade
        w = min(W, c.shape[1])
        h = round(c.shape[0] * w / c.shape[1])
        pm = Image.fromarray((np.concatenate([c * a[..., None], a[..., None]], -1) * 255 + 0.5).astype(np.uint8), 'RGBA')
        pm = pm.resize((w, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.7))
        p = np.asarray(pm, dtype=np.float32) / 255
        al = p[..., 3:4]
        rgb = np.where(al > 0.004, p[..., :3] / np.maximum(al, 0.004), 0)
        out = Image.fromarray((np.clip(np.concatenate([rgb, al], -1), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
        path = os.path.join(o.out, f'god-{d}.webp')
        out.save(path, 'WEBP', quality=64, method=6, alpha_quality=70)
        gods[d] = {'w': w, 'h': h, 'tall': q['tall'], 'foot': q['foot'], 'bytes': os.path.getsize(path)}
        print(f'  {d:9s} {w}x{h} {os.path.getsize(path) / 1024:.0f} KiB')
        if o.preview:
            os.makedirs(o.preview, exist_ok=True)
            bg = Image.new('RGBA', out.size, tuple(int(v * 255) for v in np.clip(hexrgb(q['air']) * 1.5, 0, 1)) + (255,))
            Image.alpha_composite(bg, out).convert('RGB').save(os.path.join(o.preview, f'god-{d}.jpg'), quality=85)
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=1)


if __name__ == '__main__':
    main()
