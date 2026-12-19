# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD Rite art. The ink atlas: keys Grok's ink-shadow hero poses (50-afterimage.png) and ink FX (51-fx-ink.png) on
#00FF00 with the shared `key.py`, scales both to one master resolution (MASTER px per world unit; the rite downsamples
at runtime like Blade's FX atlas) and packs them with their pivots and a shared palette. The sky plates (when
54-sky-moons.png is there): the blood moon, the gold moon and the storm-cloud bank, keyed, scaled to a small master,
quantised to their own palettes with an ordered dither (pixel art, not paint), the storm's lightning veins split from
its clouds so the rite can light them only when a bolt strikes.

    uv run tools/ripcord-art/rite.py <dir with 50-afterimage.png, 51-fx-ink.png[, 54-sky-moons.png]> [preview.png]

Writes src/games/ripcord/render/rite/art/ink.png + ink.json (and sky.png + sky.json). Poses: dash, cleave, rise, spin, kneel, iaido (pivot
'b' = between the feet on the ground line, 'c' = the chest). FX: slash1..3, splat1..2, feathers, ash, ring, pillar,
crescent ('c' centre, 'b' bottom centre). The Grok originals are reference art and are never committed.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import binary_alpha, chroma, load, palette_of, quantise, resize_premul  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rite', 'art')
# Sheet px per world unit (the standing iaido pose's hood tip to boot sole) and the shipped master px per unit.
SRC_U = 236.0
MASTER = 84.0

# name: (x0, y0, x1, y1) box in the sheet, foot point (sheet px) for pivot 'b'.
POSES = {
    'dash': ((84, 78, 458, 342), (208, 322)),
    'cleave': ((470, 18, 760, 342), (598, 322)),
    'rise': ((850, 40, 1206, 342), (972, 322)),
    'spin': ((70, 350, 425, 652), (226, 632)),
    'kneel': ((492, 372, 745, 655), (598, 632)),
    'iaido': ((896, 346, 1103, 655), (996, 638)),
}
FX = {
    'slash1': (66, 124, 246, 290),
    'slash2': (227, 92, 482, 312),
    'slash3': (423, 66, 719, 320),
    'splat1': (690, 98, 928, 314),
    'splat2': (948, 54, 1230, 322),
    'feathers': (46, 372, 272, 624),
    'ash': (272, 374, 524, 624),
    'ring': (528, 402, 838, 620),
    'pillar': (838, 330, 990, 632),
    'crescent': (1000, 392, 1248, 626),
}


def owned(a, box, boxes):
    """Alpha inside `box`, keeping only blobs whose centre lies in it (neighbouring sprites bleed into loose boxes)."""
    x0, y0, x1, y1 = box
    m = a > 0.08
    lab, n = ndimage.label(ndimage.binary_dilation(m, iterations=3))
    keep = np.zeros(n + 1, dtype=bool)
    sub = lab[y0:y1, x0:x1]
    for i in np.unique(sub):
        if i == 0:
            continue
        ys, xs = np.nonzero(lab == i)
        cx, cy = xs.mean(), ys.mean()
        if x0 <= cx < x1 and y0 <= cy < y1:
            keep[i] = True
    out = a[y0:y1, x0:x1].copy()
    out[~keep[sub]] = 0
    return out


def part(rgb, a, box, s):
    x0, y0, x1, y1 = box
    sub_a = owned(a, box, None)
    sub_a[sub_a < 0.08] = 0
    ys, xs = np.nonzero(sub_a > 0.08)
    cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    prgb = rgb[y0 + cy0:y0 + cy1, x0 + cx0:x0 + cx1]
    pa = sub_a[cy0:cy1, cx0:cx1]
    h, w = pa.shape
    W, H = max(1, round(w * s)), max(1, round(h * s))
    r2, a2 = resize_premul(prgb, pa, W, H)
    return r2, a2, (x0 + cx0, y0 + cy0), (W / w, H / h)


# Sky plates in 54-sky-moons.png: (x0, y0, x1, y1) boxes, and the shipped master size (moon diameter, cloud width).
SKY = {
    'moonBlood': (24, 136, 426, 540),
    'moonGold': (448, 136, 844, 540),
    'cloud': (850, 120, 1276, 552),
}
MOON_D = 144
CLOUD_W = 240


def sky(src, preview=None):
    rgb, a = chroma(load(os.path.join(src, '54-sky-moons.png')))
    plates = {}
    for name, box in SKY.items():
        sub_a = owned(a, box, None)
        ys, xs = np.nonzero(sub_a > 0.08)
        x0, y0 = box[0] + xs.min(), box[1] + ys.min()
        w, h = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
        if name.startswith('moon'):
            W = H = MOON_D
        else:
            W = CLOUD_W
            H = round(h * W / w)
        pa = sub_a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        r2, a2 = resize_premul(rgb[y0:y0 + h, x0:x0 + w], pa, W, H)
        m = binary_alpha(a2)
        if name.startswith('moon'):
            pal = palette_of(r2, m, 24)
            plates[name] = (quantise(r2, pal, 0.035), m)
        else:
            # lightning veins: bright, saturated cyan/blue and magenta; the clouds are dark violet
            mx = r2.max(-1)
            veins = m & (mx > 0.55) & (((r2[..., 2] - r2[..., 0]) > 0.22) | ((r2[..., 0] > 0.55) & (r2[..., 2] > 0.55) & (r2[..., 1] < 0.5)))
            veins = ndimage.binary_dilation(veins, iterations=1) & m & (mx > 0.42)
            # the cloud under a vein: the nearest dark cloud pixel, softened (no lit pixels baked into the dark bank)
            lit = ndimage.binary_dilation(veins | (m & (mx > 0.5)), iterations=2) & m
            _, (iy, ix) = ndimage.distance_transform_edt(lit | ~m, return_indices=True)
            fill = r2[iy, ix]
            fill = np.stack([ndimage.uniform_filter(fill[..., c], 5) for c in range(3)], -1) * 0.92
            cloud = np.where(lit[..., None], fill, r2)
            cpal = palette_of(cloud, m, 16)
            plates['cloud'] = (quantise(cloud, cpal, 0.03), m)
            vpal = palette_of(r2, veins, 6)
            plates['veins'] = (quantise(r2, vpal, 0.0), veins)
    names = ['moonBlood', 'moonGold', 'cloud', 'veins']
    W = max(MOON_D * 2 + 1, CLOUD_W * 2 + 1)
    rects = {'moonBlood': (0, 0), 'moonGold': (MOON_D + 1, 0), 'cloud': (0, MOON_D + 1), 'veins': (CLOUD_W + 1, MOON_D + 1)}
    H = MOON_D + 1 + plates['cloud'][1].shape[0]
    atlas = np.zeros((H, W, 4), dtype=np.uint8)
    meta = {'parts': {}}
    for k in names:
        rgbk, mk = plates[k]
        h, w = mk.shape
        x, y = rects[k]
        atlas[y:y + h, x:x + w, :3] = (np.clip(rgbk, 0, 1) * 255 + 0.5).astype(np.uint8)
        atlas[y:y + h, x:x + w, 3] = mk.astype(np.uint8) * 255
        meta['parts'][k] = {'rect': [x, y, w, h]}
    atlas[atlas[..., 3] == 0, :3] = 0
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'sky.png'), optimize=True)
    with open(os.path.join(OUT, 'sky.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print('sky atlas', W, H, os.path.getsize(os.path.join(OUT, 'sky.png')), 'bytes', meta['parts'])
    if preview:
        big = np.full((H, W, 3), 40, dtype=np.uint8)
        al = atlas[..., 3:4] / 255.0
        big = (atlas[..., :3] * al + big * (1 - al)).astype(np.uint8)
        Image.fromarray(big).resize((W * 3, H * 3), Image.NEAREST).save(preview.replace('.png', '-sky.png'))


def main(src, preview=None):
    s = MASTER / SRC_U
    parts = {}
    rgb, a = chroma(load(os.path.join(src, '50-afterimage.png')))
    for name, (box, foot) in POSES.items():
        r2, a2, (ox, oy), (sx, sy) = part(rgb, a, box, s)
        h, w = a2.shape
        bx, by = (foot[0] - ox) * sx, (foot[1] - oy) * sy
        parts[name] = {'rgb': r2, 'a': a2, 'pivots': {'b': [bx, by], 'c': [bx, by - 0.5 * MASTER]}}
    rgb, a = chroma(load(os.path.join(src, '51-fx-ink.png')))
    for name, box in FX.items():
        r2, a2, _, _ = part(rgb, a, box, s)
        h, w = a2.shape
        parts[name] = {'rgb': r2, 'a': a2, 'pivots': {'c': [w / 2, h / 2], 'b': [w / 2, h]}}
    # One shared palette (median cut over the opaque pixels): the ink violets, the eye/halo highlights, the FX hues.
    pts = np.concatenate([p['rgb'][p['a'] >= 0.4] for p in parts.values()])
    side = int(np.ceil(np.sqrt(len(pts))))
    pad = np.zeros((side * side, 3), dtype=np.float32)
    pad[: len(pts)] = pts
    pad[len(pts):] = pts[0]
    n = 28
    q = Image.fromarray((pad.reshape(side, side, 3) * 255).astype(np.uint8)).quantize(colors=n, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[: n * 3], dtype=np.float32).reshape(-1, 3) / 255
    for p in parts.values():
        flat = p['rgb'].reshape(-1, 3)
        d = ((flat[:, None, :] - pal[None, :, :]) ** 2).sum(-1)
        p['rgb'] = pal[d.argmin(1)].reshape(p['rgb'].shape)
    names = sorted(parts, key=lambda k: -parts[k]['a'].shape[0])
    W = 384
    x = y = shelf = 0
    rects = {}
    for k in names:
        h, w = parts[k]['a'].shape
        if x + w + 1 > W:
            x, y, shelf = 0, y + shelf + 1, 0
        rects[k] = (x, y, w, h)
        x += w + 1
        shelf = max(shelf, h)
    H = y + shelf
    atlas = np.zeros((H, W, 4), dtype=np.uint8)
    meta = {'master': MASTER, 'parts': {}}
    for k, (x, y, w, h) in rects.items():
        p = parts[k]
        atlas[y:y + h, x:x + w, :3] = (np.clip(p['rgb'], 0, 1) * 255 + 0.5).astype(np.uint8)
        atlas[y:y + h, x:x + w, 3] = (np.round(np.clip(p['a'], 0, 1) * 7) / 7 * 255 + 0.5).astype(np.uint8)
        meta['parts'][k] = {'rect': [x, y, w, h], 'pivots': {pk: [round(v[0], 2), round(v[1], 2)] for pk, v in p['pivots'].items()}}
    atlas[atlas[..., 3] == 0, :3] = 0
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'ink.png'), optimize=True)
    with open(os.path.join(OUT, 'ink.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print('ink atlas', W, H, os.path.getsize(os.path.join(OUT, 'ink.png')), 'bytes')
    for k, m in meta['parts'].items():
        print(' ', k, m['rect'], m['pivots'])
    if preview:
        # 3x preview on grey with the pivots marked (review only; never shipped).
        big = np.full((H, W, 3), 96, dtype=np.uint8)
        al = atlas[..., 3:4] / 255.0
        big = (atlas[..., :3] * al + big * (1 - al)).astype(np.uint8)
        im = Image.fromarray(big).resize((W * 3, H * 3), Image.NEAREST)
        px = im.load()
        for k, m in meta['parts'].items():
            rx, ry = m['rect'][:2]
            for pk, (pxx, pyy) in m['pivots'].items():
                cx, cy = int((rx + pxx) * 3), int((ry + pyy) * 3)
                for d in range(-4, 5):
                    for (u, v) in ((cx + d, cy), (cx, cy + d)):
                        if 0 <= u < W * 3 and 0 <= v < H * 3:
                            px[u, v] = (255, 0, 0) if pk == 'b' else (0, 255, 255)
        im.save(preview)


if __name__ == '__main__':
    pv = sys.argv[2] if len(sys.argv) > 2 else None
    if os.path.exists(os.path.join(sys.argv[1], '50-afterimage.png')):
        main(sys.argv[1], pv)
    if os.path.exists(os.path.join(sys.argv[1], '54-sky-moons.png')):
        sky(sys.argv[1], pv)
