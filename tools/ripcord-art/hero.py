# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD hero cutout atlas (Blade): keys the Grok hero parts on #00FF00, splits limbs at their joints, scales them to
one master resolution (MASTER px per world unit; the rig rotates and downsamples at runtime) and packs them with their
pivots and a shared palette.

    uv run tools/ripcord-art/hero.py <dir with 40-hero-parts.png, 41-hero-sword.png and 47-fx.png>

Writes src/games/ripcord/render/rig/art/hero.png + hero.json, and the shared strike FX atlas fx.png + fx.json (smears,
blood bursts, sparks, dust, landing ring, speed lines; Bestiary uses the blood). The Grok originals are reference art
and are never committed; only the small processed atlases ship.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rig', 'art')
# Source px per world unit (hood tip to boot sole in the parts sheet) and the shipped master px per unit.
SRC_U = 400.0
MASTER = 110.0
# Sword scale relative to the body (1.0 makes it ~3 hero heights long; the targets read best at ~1.8).
SWORD_SCALE = 0.6
# Runtime u the cel bands are sized for (art px per unit at px = 3).
PALETTE_U = 36.0

# Cel ramps, dark to light, one per material (canon: ink #170f24, ivory #fff1ce, gold #ffbf61, red #ff3054). Every
# part is posterised into these at master resolution so the runtime downsample lands on clean pixel clusters; the
# ramps plus ink are the whole palette. Value structure (review iter 1, #3): the cone hood is the brightest thing in
# the frame (its own ivory ramp, light-heavy bands), the coat is a dark silhouette, and the steel and plate stay a
# step below the hood so the body, not the sword, is the first read.
INK = '#170f24'
RAMPS = {
    'ivory': ['#b09d8e', '#dccdb2', '#f8f0de', '#fffcf2'],  # shadow shared with bone (palette ≤ 32)
    'bone': ['#6a5658', '#b09d8e', '#e2d2b2', '#f2e6c8'],
    # The coat: cool violet with a lighter mid and a lilac top, so his silhouette separates from dark violet stone
    # (review iter 2, #6: a purple-black coat on purple plates left only the hood and the sword).
    'cloth': ['#1c1233', '#3d2a66', '#6650a2', '#a28bdb'],
    'iron': ['#1b1522', '#2f2838', '#4a4254', '#787082'],
    'plate': ['#3a3442', '#625a6e', '#8c8290', '#b9aea7'],
    'gold': ['#5c3618', '#9c6629', '#d69d45', '#ffd47c'],
    'red': ['#4c0f24', '#901b3a', '#d42c4c', '#ff6078'],
    'steel': ['#2c2638', '#4f4760', '#7d748a', '#c6bbb0'],
}
# Share of a material's pixels in each band (darkest first): a dark base, two mids, a small highlight.
BANDS = (0.22, 0.58, 0.88)
# The hood is lit: a thin shadow, then mostly light and highlight.
HOOD_BANDS = (0.08, 0.3, 0.6)


def key(path):
    rgb = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32) / 255
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    k = g - np.maximum(r, b)
    a = np.clip((0.5 - k) / (0.5 - 0.16), 0, 1)
    out = rgb.copy()
    # despill: green never exceeds the brighter of red/blue on keyed edges
    out[..., 1] = np.where(a < 0.999, np.minimum(g, np.maximum(r, b)), g)
    return out, a


def components(a):
    m = ndimage.binary_dilation(a > 0.3, iterations=6)
    lab, n = ndimage.label(m)
    objs = ndimage.find_objects(lab)
    out = []
    for i, sl in enumerate(objs):
        area = int((lab[sl] == i + 1).sum())
        if area < 400:
            continue
        out.append((sl[1].start, sl[0].start, sl[1].stop, sl[0].stop, lab == i + 1))
    return out


def find(comps, x, y):
    """The component whose box holds (x, y)."""
    for c in comps:
        if c[0] <= x < c[2] and c[1] <= y < c[3]:
            return c
    raise SystemExit(f'no part at {x},{y}')


def premul_resize(rgb, a, scale):
    h, w = a.shape
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    pm = np.concatenate([rgb * a[..., None], a[..., None]], axis=-1)
    chans = [np.asarray(Image.fromarray(pm[..., c].astype(np.float32), mode='F').resize((nw, nh), Image.BOX), dtype=np.float32) for c in range(4)]
    pm2 = np.stack(chans, axis=-1)
    a2 = np.clip(pm2[..., 3], 0, 1)
    rgb2 = np.clip(pm2[..., :3] / np.maximum(a2[..., None], 1e-4), 0, 1)
    return rgb2, a2


def crop(rgb, a, comp, rows=(0.0, 1.0), pad=2):
    x0, y0, x1, y1, mask = comp
    aa = np.where(mask, a, 0)
    h = y1 - y0
    r0, r1 = y0 + int(h * rows[0]), y0 + int(round(h * rows[1]))
    sub_a = aa[r0:r1, x0:x1]
    ys, xs = np.nonzero(sub_a > 0.02)
    cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    cy0, cx0 = max(0, cy0 - pad), max(0, cx0 - pad)
    cy1, cx1 = min(sub_a.shape[0], cy1 + pad), min(sub_a.shape[1], cx1 + pad)
    ox, oy = x0 + cx0, r0 + cy0
    return rgb[oy:oy + cy1 - cy0, ox:ox + cx1 - cx0], sub_a[cy0:cy1, cx0:cx1], (ox, oy)


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) / 255


def mode_filter(lab, n, size):
    """Majority label in a size×size window (speckle removal)."""
    best = np.zeros(lab.shape, dtype=np.float32) - 1
    out = lab.copy()
    for v in range(n):
        c = ndimage.uniform_filter((lab == v).astype(np.float32), size=size, mode='nearest')
        m = c > best
        out[m] = v
        best[m] = c[m]
    return out


def cel(rgb, a, name, scale_px, blade_x0=None):
    """Posterise one part into material ramps. `scale_px` = master px per runtime art px (band feature size)."""
    mats = list(RAMPS)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    val = mx
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    hue = np.zeros_like(mx)
    d = np.maximum(mx - mn, 1e-4)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    lum = 0.3 * r + 0.55 * g + 0.15 * b
    m = np.full(a.shape, mats.index('iron'), dtype=np.int32)
    bright = (val > 0.55) & (sat < 0.35)
    if name == 'hood':
        m[bright | (val > 0.45)] = mats.index('ivory')
    elif name == 'halo':
        m[:] = mats.index('plate')
        m[bright & (sat < 0.25) & (val > 0.7)] = mats.index('bone')
    elif name == 'sword':
        m[:] = mats.index('steel')
    elif name.startswith(('arm', 'leg')):
        m[bright | ((val > 0.42) & (sat < 0.3))] = mats.index('plate')
    else:
        m[bright] = mats.index('bone')
    violet = (hue > 235) & (hue < 330) & (sat > 0.18) & (val > 0.12)
    m[violet & (name != 'sword')] = mats.index('cloth')
    if name == 'sword':
        m[violet & (val < 0.35)] = mats.index('steel')
    gold = (hue >= 18) & (hue < 60) & (sat > 0.38) & (val > 0.28)
    m[gold] = mats.index('gold')
    red = ((hue >= 330) | (hue < 18)) & (sat > 0.45) & (val > 0.22)
    m[red] = mats.index('red')
    ink = (val < 0.13) | ((name == 'hood') & (val < 0.3))
    m = mode_filter(m, len(mats), max(3, int(round(scale_px))))
    solid = a > 0.5
    # Luminance bands per material, from its own distribution, smoothed so a band is at least ~an art pixel wide.
    sl = ndimage.gaussian_filter(lum, sigma=scale_px * 0.45)
    band = np.zeros(a.shape, dtype=np.int32)
    for i, mat in enumerate(mats):
        sel = (m == i) & solid
        if sel.sum() < 4:
            continue
        q = np.quantile(sl[sel], HOOD_BANDS if mat == 'ivory' else BANDS)
        band[m == i] = np.digitize(sl[m == i], q)
    band = mode_filter(band, 4, max(3, int(round(scale_px * 0.8))))
    if blade_x0 is not None:
        # The blade is shaded by its cross-section, not the source's stains: a bright bevel on the lit (top) edge,
        # two flat mids, a dark fuller groove down the first two thirds and a dark lower edge.
        ys = np.arange(a.shape[0])[:, None]
        cols = np.arange(a.shape[1])
        top = np.where(solid.any(0), solid.argmax(0), 0)
        bot = np.where(solid.any(0), a.shape[0] - 1 - solid[::-1].argmax(0), 0)
        v = (ys - top[None, :]) / np.maximum(1, bot - top)[None, :]
        blade = (cols[None, :] >= blade_x0) & (m == mats.index('steel'))
        L = a.shape[1] - blade_x0
        fuller = (cols[None, :] < blade_x0 + L * 0.68) & (np.abs(v - 0.5) < 0.07)
        bb = np.where(v < 0.16, 3, np.where(v < 0.5, 2, np.where(v < 0.84, 1, 0)))
        bb = np.where(fuller, 0, bb)
        band = np.where(blade, bb, band)
    out = np.zeros_like(rgb)
    for i, mat in enumerate(mats):
        ramp = np.stack([hexrgb(h) for h in RAMPS[mat]])
        sel = m == i
        out[sel] = ramp[band[sel]]
    # Deep holes (eye sockets, gaps between plates) stay ink.
    inkm = ndimage.binary_opening(ink & solid, iterations=1)
    out[inkm] = hexrgb(INK)
    return out


def end_point(a, which):
    """Mean opaque position of the top/bottom 8 % rows (a limb's joint)."""
    ys, xs = np.nonzero(a > 0.5)
    h = ys.max() - ys.min() + 1
    if which == 'top':
        sel = ys <= ys.min() + max(2, h * 0.08)
    else:
        sel = ys >= ys.max() - max(2, h * 0.08)
    return float(xs[sel].mean()), float(ys[sel].mean())


def main(src):
    rgb, a = key(os.path.join(src, '40-hero-parts.png'))
    comps = components(a)
    srgb, sa = key(os.path.join(src, '41-hero-sword.png'))
    scomps = components(sa)
    s = MASTER / SRC_U
    parts = {}

    def add(name, comp, rows=(0.0, 1.0), pivots=None, scale=s, source=(rgb, a)):
        prgb, pa, (ox, oy) = crop(source[0], source[1], comp, rows)
        r2, a2 = premul_resize(prgb, pa, scale)
        piv = {}
        for k, (px, py) in (pivots or {}).items():
            # pivots are given in crop-local source px (callables get the cropped alpha)
            if callable(px):
                px, py = px(pa)
            piv[k] = [round(px * scale, 2), round(py * scale, 2)]
        parts[name] = {'rgb': r2, 'a': a2, 'pivots': piv}

    top = lambda pa: end_point(pa, 'top')
    bot = lambda pa: end_point(pa, 'bottom')
    T = lambda pa: (top(pa)[0], top(pa)[1] + 6)
    B = lambda pa: (bot(pa)[0], bot(pa)[1] - 6)

    hood = find(comps, 150, 200)
    # The neck sits in the bulb, left of the eyes; the tip is the top-left point.
    add('hood', hood, pivots={'neck': (lambda pa: (end_point(pa, 'bottom')[0] - 10, end_point(pa, 'bottom')[1] - 22), None),
                              'tip': (lambda pa: end_point(pa, 'top'), None)})
    torso = find(comps, 350, 200)
    add('torso', torso, pivots={'neck': (lambda pa: (top(pa)[0], top(pa)[1] + 14), None),
                                'hip': (lambda pa: (pa.shape[1] * 0.5, pa.shape[0] * 0.5), None)})
    for name, (x, y) in {'tailA': (560, 230), 'tailB': (760, 230)}.items():
        c = find(comps, x, y)
        add(name, c, pivots={'root': (lambda pa: (top(pa)[0] + 10, top(pa)[1] + 10), None),
                             'end': (lambda pa: (pa.shape[1] * 0.12, pa.shape[0] * 0.95), None)})
    # Arms (shoulder plate, elbow, gauntlet) and legs (thigh, knee, boot) split at the joint with a little overlap.
    for name, (x, y), cut in (('armA', (1140, 220), 0.5), ('armB', (150, 470), 0.5)):
        c = find(comps, x, y)
        add(name + 'U', c, rows=(0.0, cut + 0.04), pivots={'a': (T, None), 'b': (B, None)})
        add(name + 'F', c, rows=(cut - 0.06, 1.0), pivots={'a': (T, None), 'b': (lambda pa: (bot(pa)[0], bot(pa)[1] - 14), None)})
    for name, (x, y), cut in (('legA', (520, 470), 0.46), ('legB', (700, 470), 0.46)):
        c = find(comps, x, y)
        add(name + 'U', c, rows=(0.0, cut + 0.05), pivots={'a': (T, None), 'b': (B, None)})
        add(name + 'L', c, rows=(cut - 0.06, 1.0), pivots={'a': (T, None), 'b': (lambda pa: (bot(pa)[0] - 10, bot(pa)[1] - 4), None)})
    halo = find(comps, 900, 470)
    add('halo', halo, pivots={'c': (lambda pa: (pa.shape[1] / 2, pa.shape[0] / 2), None)})
    chain = find(comps, 1120, 480)
    add('chain', chain, pivots={'a': (lambda pa: (0, 0), None)})
    sword = scomps[0]
    # The grip runs from x 135 to 280 at y 348 in the source sheet; crop offsets are subtracted below.
    sx0, sy0 = sword[0], sword[1]
    prgb, pa, (ox, oy) = crop(srgb, sa, sword)
    ss = s * SWORD_SCALE
    r2, a2 = premul_resize(prgb, pa, ss)
    tipx = np.nonzero(pa > 0.5)[1].max()
    parts['sword'] = {'rgb': r2, 'a': a2, 'pivots': {
        'grip': [round((262 - ox) * ss, 2), round((348 - oy) * ss, 2)],
        'pommel': [round((168 - ox) * ss, 2), round((348 - oy) * ss, 2)],
        'guard': [round((330 - ox) * ss, 2), round((348 - oy) * ss, 2)],
        'tip': [round(tipx * ss, 2), round((348 - oy) * ss, 2)],
    }}

    # Fix pivot tuples produced by the lambdas above ((fn, None) pairs).
    for p in parts.values():
        for k, v in list(p['pivots'].items()):
            if isinstance(v, list) and len(v) == 2 and all(isinstance(t, (int, float)) for t in v):
                continue
    # Posterise every part into the material ramps (the palette is exactly the ramps plus ink).
    for n, p in parts.items():
        bx = int(p['pivots']['guard'][0] + 0.06 * MASTER) if n == 'sword' else None
        p['rgb'] = cel(p['rgb'], p['a'], n, MASTER / PALETTE_U, bx)
    palette = list(dict.fromkeys([INK] + [h for ramp in RAMPS.values() for h in ramp]))

    # Shelf-pack the parts (sorted by height) into one atlas.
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
    meta = {'master': MASTER, 'palette': palette, 'parts': {}}
    for n, (x, y, w, h) in rects.items():
        p = parts[n]
        atlas[y:y + h, x:x + w, :3] = (np.clip(p['rgb'], 0, 1) * 255 + 0.5).astype(np.uint8)
        atlas[y:y + h, x:x + w, 3] = (np.clip(p['a'], 0, 1) * 255 + 0.5).astype(np.uint8)
        meta['parts'][n] = {'rect': [x, y, w, h], 'pivots': p['pivots']}
    os.makedirs(OUT, exist_ok=True)
    atlas[atlas[..., 3] == 0, :3] = 0
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'hero.png'), optimize=True)
    with open(os.path.join(OUT, 'hero.json'), 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print('atlas', W, H, os.path.getsize(os.path.join(OUT, 'hero.png')), 'bytes;', len(palette), 'colours')
    for n, m in meta['parts'].items():
        print(n, m['rect'], m['pivots'])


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
    main(sys.argv[1])
    fx(sys.argv[1])
