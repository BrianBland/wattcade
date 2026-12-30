# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD: what stands in his way, cut out of the rider's Midjourney paintings (gitignored study, mj/19..21): the
heavy's shield, a boss room's door, a district's gate and the shutter that bars it. Each is painted in rust, steel and RED; the red is its suit,
so it is lifted off into a layer of its own (white, with its light in the alpha) that the game tints.

    uv run tools/ripcord-art/props.py [--src dev/art-lab/studies/ripcord/mj] [--out .../render/run/art] [--preview <dir>]

Output: `<name>.webp`, the bare piece on the left and its paint on the right, and `props.json`: the piece's size, the
round socket the suit's sigil sits in (cx, cy, r) and
the gate's way through (left, top, right), all in px of one half.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

from gods import ground, luma, smooth

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
# box: the piece in the painting (px of it). h: the height it ships at. socket: the ring's hole (px of the painting).
# The shield stands on flat ground: `core` is the part of it with no gaps. The door and the gate stand in misty air: the
# air is filled from `air` (points in it), `keep` are boxes the mist cannot be in, `drop` are what stands behind.
PROPS = {
    'shield': {'src': '19-heavy-shield.jpg', 'box': (120, 0, 1140, 1945), 'core': (318, 300, 1060, 1930), 'h': 420, 'socket': (683, 652, 128)},
    'door': {
        'src': '20-boss-door.jpg', 'box': (60, 150, 520, 1836), 'h': 720, 'socket': (292, 414, 97),
        'air': [(600, 60), (560, 300), (300, 30), (600, 600), (560, 900), (60, 900), (600, 1200)],
        'keep': [(124, 240, 452, 1836)],
        'drop': [(0, 0, 70, 2000), (70, 0, 96, 420), (456, 1000, 672, 1836), (0, 1836, 672, 2000), (530, 0, 672, 2000), (96, 150, 150, 214)],
    },
    'gate': {
        'src': '21-district-gate.jpg', 'box': (60, 0, 960, 1880), 'h': 720, 'socket': (496, 600, 140),
        'air': [(500, 40), (60, 300), (960, 700), (40, 900), (30, 1300), (480, 1700), (960, 1100), (60, 100), (940, 60)],
        'keep': [(130, 340, 322, 1870), (320, 280, 716, 1270), (712, 280, 880, 1870)],
        'open': (332, 1270, 708, 1880),
        'drop': [(332, 1270, 708, 1880), (0, 1380, 122, 2000), (896, 1560, 1000, 2000), (0, 1880, 1000, 2000), (960, 0, 1000, 2000)],
    },
    # (what bars the gate: its own rolled steel and scrap plate)
    'shutter': {
        'src': '21-district-gate.jpg', 'box': (332, 1024, 708, 1640), 'h': 330, 'socket': None,
        'air': [(480, 1700)], 'keep': [(332, 1024, 708, 1606)], 'drop': [],
    },
}


def misty(c, q):
    """Out of its misty air: the air is smooth and grey-green, joined to the points given in it."""
    b = ndimage.gaussian_filter(c, (1, 1, 0))
    step = np.maximum(np.abs(np.diff(b, axis=1, prepend=b[:, :1])), np.abs(np.diff(b, axis=0, prepend=b[:1]))).max(-1)
    air = (step < 0.035) & (c[..., 1] >= c[..., 0] - 0.03) & (c[..., 1] >= c[..., 2] - 0.06) & (luma(c) > 0.1)
    lab, _ = ndimage.label(ndimage.binary_opening(air))
    out = ndimage.binary_dilation(np.isin(lab, [lab[y, x] for x, y in q['air'] if lab[y, x]]), iterations=2)
    for x0, y0, x1, y1 in q['keep']:
        out[y0:y1, x0:x1] = False
    for x0, y0, x1, y1 in q['drop']:
        out[y0:y1, x0:x1] = True
    x0, y0, x1, y1 = q['box']
    body = np.zeros_like(out)
    body[y0:y1, x0:x1] = ~out[y0:y1, x0:x1]
    # (one piece, and no scraps of mist left on its edge)
    lab, n = ndimage.label(body)
    size = ndimage.sum(np.ones(c.shape[:2]), lab, np.arange(1, n + 1))
    a = ndimage.gaussian_filter((lab == 1 + int(np.argmax(size))).astype(np.float32), 0.8)
    hole = np.zeros_like(out)
    if q['socket']:
        yy, xx = np.mgrid[0:c.shape[0], 0:c.shape[1]]
        hole = np.hypot(xx - q['socket'][0], yy - q['socket'][1]) < q['socket'][2]
    return np.where(hole, 1, a), c, hole


def cut(c, socket, core):
    """Off its flat ground: what differs from it, in one piece, with its holes filled."""
    g = ground(c)
    diff = np.abs(c - g).max(-1)
    a = np.maximum(smooth(0.06, 0.14, diff), smooth(0.05, 0.12, luma(g) - luma(c)))
    lab, n = ndimage.label(ndimage.binary_closing(a > 0.5, iterations=2))
    size = ndimage.sum(np.ones_like(a), lab, np.arange(1, n + 1))
    body = ndimage.binary_fill_holes(lab == 1 + int(np.argmax(size)))
    # (its smoke and stray wires: thin or pale, they do not survive an opening)
    solid = ndimage.binary_opening(body, iterations=5)
    near = ndimage.binary_dilation(solid, iterations=26)
    # (the ground seen through a loop of cable is not the piece)
    loose = np.ones(body.shape, dtype=bool)
    loose[core[1]:core[3], core[0]:core[2]] = False
    gap, m = ndimage.label(body & loose & (diff < 0.1))
    if m:
        size = ndimage.sum(gap > 0, gap, np.arange(1, m + 1))
        thru = np.isin(gap, 1 + np.where(size > 260)[0])
        body &= ~(ndimage.binary_dilation(thru, iterations=2) & (diff < 0.16) & loose)
    a = np.where(body & near, np.maximum(a, ndimage.binary_erosion(body, iterations=2)), 0)
    yy, xx = np.mgrid[0:c.shape[0], 0:c.shape[1]]
    hole = np.hypot(xx - socket[0], yy - socket[1]) < socket[2]
    return np.where(hole, 1, a), g, hole


def split(c):
    """(bare rgb, paint light 0..1): the red comes off as light, the steel under it stays grey."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    red = smooth(0.12, 0.34, r - np.maximum(g, b * 0.92))
    Y = luma(c)
    grey = np.stack([Y * 0.92, Y * 0.95, Y * 1.08], -1)
    bare = c * (1 - red[..., None]) + grey * 0.55 * red[..., None]
    return bare, red * (0.06 + 0.9 * np.clip(r, 0, 1) ** 1.7)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/mj'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/run/art'))
    ap.add_argument('--preview', default=None)
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    meta = {}
    for name, q in PROPS.items():
        c = np.asarray(Image.open(os.path.join(o.src, q['src'])).convert('RGB'), dtype=np.float32) / 255
        a, g, hole = cut(c, q['socket'], q['core']) if 'core' in q else misty(c, q)
        c = np.clip((c - g * (1 - a[..., None])) / np.maximum(a[..., None], 0.05), 0, 1)
        c[hole] = np.array([0.03, 0.025, 0.05])
        bare, paint = split(c)
        paint[hole] = 0
        x0, y0, x1, y1 = q['box']
        bare, paint, a = bare[y0:y1, x0:x1], paint[y0:y1, x0:x1], a[y0:y1, x0:x1]
        ys, xs = np.where(a > 0.5)
        t, b, l, r = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        bare, paint, a = bare[t:b, l:r], paint[t:b, l:r], a[t:b, l:r]
        k = q['h'] / a.shape[0]
        w, h = round(a.shape[1] * k), q['h']

        def fit(ch):
            return np.clip(np.asarray(Image.fromarray(ch.astype(np.float32), 'F').resize((w, h), Image.BOX)), 0, 1)

        al = fit(a)
        rgb = np.stack([fit(bare[..., i] * a) for i in range(3)], -1) / np.maximum(al, 0.02)[..., None]
        p = fit(paint * a)
        out = np.zeros((h, w * 2, 4), dtype=np.float32)
        out[:, :w, :3], out[:, :w, 3] = np.clip(rgb, 0, 1) * (al > 0.02)[..., None], al
        out[:, w:, :3], out[:, w:, 3] = 1, p
        im = Image.fromarray((out * 255 + 0.5).astype(np.uint8), 'RGBA')
        path = os.path.join(o.out, name + '.webp')
        im.save(path, 'WEBP', quality=82, method=6, alpha_quality=88)
        meta[name] = {'w': w, 'h': h, 'bytes': os.path.getsize(path)}
        if q['socket']:
            sx, sy, sr = q['socket']
            meta[name]['socket'] = [round(float(v), 1) for v in ((sx - x0 - l) * k, (sy - y0 - t) * k, sr * k)]
        if 'open' in q:
            meta[name]['open'] = [round(float(v), 1) for v in ((q['open'][0] - x0 - l) * k, (q['open'][1] - y0 - t) * k, (q['open'][2] - x0 - l) * k)]
        print(name, meta[name])
        if o.preview:
            os.makedirs(o.preview, exist_ok=True)
            sheet = Image.new('RGBA', (w * 5, h), (70, 60, 90, 255))
            for i, hue in enumerate([None, '#f0a02a', '#ff3048', '#3ce0f0', '#a860ff']):
                sheet.alpha_composite(im.crop((0, 0, w, h)), (i * w, 0))
                if hue:
                    tint = np.zeros((h, w, 4), dtype=np.uint8)
                    tint[..., :3] = [int(hue[j:j + 2], 16) for j in (1, 3, 5)]
                    tint[..., 3] = (p * 255).astype(np.uint8)
                    sheet.alpha_composite(Image.fromarray(tint, 'RGBA'), (i * w, 0))
            sheet.convert('RGB').save(os.path.join(o.preview, name + '.png'))
    with open(os.path.join(o.out, 'props.json'), 'w') as f:
        json.dump(meta, f, indent=1)


if __name__ == '__main__':
    main()
