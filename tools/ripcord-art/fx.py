# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD strike FX atlas (shared: Blade's hero puffs, Bestiary's blood bursts): keys Grok's 47-fx sheet on #00FF00,
scales every effect to one master resolution and packs fx.png + fx.json with one shared 24-colour palette.

    uv run tools/ripcord-art/fx.py <dir with 47-fx.png>

The Grok original is reference art and is never committed; only the small processed atlas ships.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rig', 'art')


def key(path):
    rgb = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32) / 255
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    k = g - np.maximum(r, b)
    a = np.clip((0.5 - k) / (0.5 - 0.16), 0, 1)
    out = rgb.copy()
    # despill: green never exceeds the brighter of red/blue on keyed edges
    out[..., 1] = np.where(a < 0.999, np.minimum(g, np.maximum(r, b)), g)
    return out, a


def premul_resize(rgb, a, scale):
    h, w = a.shape
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    pm = np.concatenate([rgb * a[..., None], a[..., None]], axis=-1)
    chans = [np.asarray(Image.fromarray(pm[..., c].astype(np.float32), mode='F').resize((nw, nh), Image.BOX), dtype=np.float32) for c in range(4)]
    pm2 = np.stack(chans, axis=-1)
    a2 = np.clip(pm2[..., 3], 0, 1)
    rgb2 = np.clip(pm2[..., :3] / np.maximum(a2[..., None], 1e-4), 0, 1)
    return rgb2, a2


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
    rgb, a = key(os.path.join(src, '47-fx.png'))
    s = FX_MASTER / FX_SRC_U
    parts = {}
    for name, (x0, y0, x1, y1) in FX_BOXES.items():
        sub_a = a[y0:y1, x0:x1].copy()
        sub_a[sub_a < 0.08] = 0
        ys, xs = np.nonzero(sub_a > 0.08)
        cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        prgb = rgb[y0 + cy0:y0 + cy1, x0 + cx0:x0 + cx1]
        pa = sub_a[cy0:cy1, cx0:cx1]
        r2, a2 = premul_resize(prgb, pa, s)
        h, w = a2.shape
        parts[name] = {'rgb': r2, 'a': a2, 'pivots': {'c': [w / 2, h / 2], 'b': [w / 2, h], 'r': [w, h / 2]}}
    # One shared palette (median cut) so the FX sit with the hero's flat ramps.
    pts = np.concatenate([p['rgb'][p['a'] >= 0.4] for p in parts.values()])
    side = int(np.ceil(np.sqrt(len(pts))))
    pad = np.zeros((side * side, 3), dtype=np.float32)
    pad[: len(pts)] = pts
    pad[len(pts):] = pts[0]
    q = Image.fromarray((pad.reshape(side, side, 3) * 255).astype(np.uint8)).quantize(colors=24, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[:24 * 3], dtype=np.float32).reshape(-1, 3) / 255
    for p in parts.values():
        flat = p['rgb'].reshape(-1, 3)
        d = ((flat[:, None, :] - pal[None, :, :]) ** 2).sum(-1)
        p['rgb'] = pal[d.argmin(1)].reshape(p['rgb'].shape)
    names = sorted(parts, key=lambda n: -parts[n]['a'].shape[0])
    W = 512
    x = y = shelf = 0
    rects = {}
    for n in names:
        h, w = parts[n]['a'].shape
        if x + w + 1 > W:
            x, y, shelf = 0, y + shelf + 1, 0
        rects[n] = (x, y, w, h)
        x += w + 1
        shelf = max(shelf, h)
    H = y + shelf
    atlas = np.zeros((H, W, 4), dtype=np.uint8)
    meta = {'master': FX_MASTER, 'parts': {}}
    for n, (x, y, w, h) in rects.items():
        p = parts[n]
        atlas[y:y + h, x:x + w, :3] = (np.clip(p['rgb'], 0, 1) * 255 + 0.5).astype(np.uint8)
        # Eight alpha levels are plenty for the runtime threshold and keep the PNG small.
        atlas[y:y + h, x:x + w, 3] = (np.round(np.clip(p['a'], 0, 1) * 7) / 7 * 255 + 0.5).astype(np.uint8)
        meta['parts'][n] = {'rect': [x, y, w, h], 'pivots': {k: [round(v[0], 2), round(v[1], 2)] for k, v in p['pivots'].items()}}
    atlas[atlas[..., 3] == 0, :3] = 0
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'fx.png'), optimize=True)
    with open(os.path.join(OUT, 'fx.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print('fx atlas', W, H, os.path.getsize(os.path.join(OUT, 'fx.png')), 'bytes')
    for n, m in meta['parts'].items():
        print(' ', n, m['rect'])


if __name__ == '__main__':
    fx(sys.argv[1])
