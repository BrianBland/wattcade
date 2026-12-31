# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD v4 Bestiary: the cyber-metal foes. Keys the rider's Midjourney cutouts (green #00FF00, `mj/cut/enemy-*.png`,
cut by Astra, who also painted the bosses' attack poses) and the Grok sheets for what MJ has no art for, bakes each faction's colours (red belongs to the hero,
blood and danger, so faction reds go rust, magenta or hazard orange; small eye glints stay), drops specks, box-
downsamples to REF art px per world unit with a hard alpha edge, quantises each sprite to a small palette and writes
PNGs + merges their entries into src/games/ripcord/render/rig/art/foes/manifest.json. Originals stay out of the repo.

    uv run tools/ripcord-art/bestiary.py [--mj <dir with cut/>]

Kind ids stay (theme map in src/games/ripcord/NOTES.md): monk = cultist, knight = riot enforcer, brute = hydraulic
heavy, hound = cyber hound, wraith = glitch phantom, acolyte (the monk's variant) = scavenger.
"""
import argparse
import glob
import json
import os
import re

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

from key import binary_alpha, chroma, load, palette_of, quantise, resize_premul, rgb_to_hsv
from limbs import RIGS, cut_limbs

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'src/games/ripcord/render/rig/art/foes')
ORCH = os.path.join(ROOT, 'dev/art-lab/studies/ripcord')  # the Art Lab's (gitignored) studies
# v6 re-sprite: foes draw on the fine sprite layer (1 CSS px per art px, ~74–92 px per unit on an iPad), so every
# cutout ships above that density and the runtime only ever box-downsamples it.
REF = 128
ELITE_REF = 224
TEMPLE_REF = 160

ap = argparse.ArgumentParser()
ap.add_argument('--mj', default=os.path.join(ORCH, 'mj'))
ap.add_argument('--grok', default=os.path.join(ORCH, 'v4/bestiary'))
args = ap.parse_args()
GROK = args.grok


def from_hsv(h, s, v):
    h = (h % 360) / 60
    k = lambda n: (n + h) % 6  # noqa: E731
    f = lambda n: v - v * s * np.clip(np.minimum(k(n), 4 - k(n)), 0, 1)  # noqa: E731
    return np.stack([f(5), f(3), f(1)], -1)


def in_hue(h, a, b):
    return (h >= a) & (h < b) if a <= b else (h >= a) | (h < b)


def recolour(rgb, mask, kind):
    """Bake the faction palette (rgb float HxWx3, mask = opaque). Returns new rgb."""
    H, W = mask.shape
    h, s, v = rgb_to_hsv(rgb)
    yy, xx = np.mgrid[0:H, 0:W]
    fy, fx = yy / H, xx / W
    red = in_hue(h, 340, 22) & (s > 0.38) & (v > 0.22)
    glow = red & (v > 0.82) & (s > 0.6)
    out_h, out_s, out_v = h.copy(), s.copy(), v.copy()

    def setp(m, hue=None, sat=None, val=None):
        if hue is not None:
            out_h[m] = hue if np.isscalar(hue) else hue[m]
        if sat is not None:
            out_s[m] = sat if np.isscalar(sat) else sat[m]
        if val is not None:
            out_v[m] = val if np.isscalar(val) else val[m]

    if kind == 'brute':  # hydraulic heavy: burnt rust-orange plate with hazard-orange lights (v6: it was mud brown),
        # a step off the hero's pure red; the visor glint stays
        eye = glow & (fx > 0.72) & (fy < 0.35)
        m = red & ~eye
        setp(m, 14, np.clip(s, 0.58, 0.8), v * 0.9)
        warm = in_hue(h, 22, 45) & (s > 0.3) & ~eye
        setp(warm, 22, np.clip(s, 0.55, 0.85), v * 0.92)
    elif kind == 'acolyte':  # scavenger: rust and khaki; the laser eye stays
        eye = glow & (fx > 0.3) & (fx < 0.6) & (fy < 0.3)
        m = red & ~eye
        setp(m, 17, np.clip(s, 0.6, 0.88), v * 0.94)  # a hazard-orange chainsaw and rust plate
    elif kind == 'wraith':  # glitch phantom: the red body goes magenta, a cyan band through it
        m = red | (in_hue(h, 0, 30) & (s > 0.5))
        band = ((yy // 3) % 7 == 0) | ((yy // 5) % 11 == 3)
        setp(m & ~band, 318, np.clip(s, 0.55, 0.9), np.minimum(1, v * 1.02))
        setp(m & band, 186, 0.75, np.minimum(1, v * 1.05))
    elif kind == 'monk':  # cultist: bone and magenta cables; red canisters go magenta, the eyes stay
        eye = glow & (fx > 0.45) & (fy < 0.28)
        setp(red & ~eye, 322, np.clip(s, 0.5, 0.85), v)
    elif kind == 'hound':  # gunmetal and cyan: its magenta cables go teal, the eye stays
        eye = glow & (fx > 0.8) & (fy < 0.4)
        mag = in_hue(h, 285, 345) & (s > 0.3)
        setp(mag, 188, np.clip(s * 0.8, 0.3, 0.8), v * 0.9)
        setp(red & ~eye & ~mag, 196, 0.3, v * 0.6)
    elif kind == 'knight':  # enforcer: hazard yellow + teal shield; red gear goes hazard orange, the visor stays
        eye = glow & (fy < 0.3)
        setp(red & ~eye, 30, np.clip(s, 0.6, 0.9), v)
        yel = in_hue(h, 28, 62) & (s > 0.3) & (v > 0.3)
        setp(yel, 46, np.clip(s * 1.15, 0.6, 0.9), np.minimum(1, v * 1.12))
        # the holo shield: a deep, see-through teal a step under the hero's values (v6: the mint slab was the brightest
        # thing on stage); only its scan lines and rim keep a brighter teal
        teal = in_hue(h, 140, 215) & (s > 0.12) & (fx > 0.5)
        scan = teal & ((yy % 6) == 0)
        setp(teal & ~scan, 182, np.clip(s * 1.1, 0.45, 0.8), np.clip(v * 0.58, 0.16, 0.5))
        setp(scan, 178, 0.55, np.clip(v * 0.8, 0.3, 0.66))
    elif kind == 'temple':
        # v6: its war-red plating stays a deep crimson (a step darker than the hero's red, never brown); eyes, vents and
        # the heart keep their hot danger red; the grey plate loses the scenery's mint cast
        setp(red & ~glow, 356, np.clip(s * 0.95, 0.55, 0.85), np.clip(v * 0.8, 0.18, 0.66))
        setp(in_hue(h, 70, 230), None, s * 0.3, None)
    elif kind.startswith('elite-'):
        hue = {'elite-kennel': 318, 'elite-queen': 318, 'elite-broker': 34, 'elite-foreman': 22}[kind]
        m = red & ~glow
        if kind == 'elite-broker':
            m &= in_hue(h, 352, 22)  # its pink holo tray stays pink
        setp(m, hue, np.clip(s, 0.45, 0.9), v)
    # the fodder, gibs and props pass through: Grok drew them in faction colours already
    out = from_hsv(out_h, out_s, out_v)
    return np.where(mask[..., None], out, rgb)


def keep_components(m, min_px, keep_frac=0.004):
    """Drop specks: 8-connected components smaller than max(min_px, keep_frac of the biggest)."""
    lab, _ = ndimage.label(m, np.ones((3, 3)))
    n = np.bincount(lab.ravel())
    n[0] = 0
    return m & (n >= max(min_px, n.max() * keep_frac))[lab]


def bbox(m):
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def bake(rgb, a, w, h, kind, colours):
    """Down to w x h art px, faction colours baked in, palette snapped: (rgb, mask, x of the feet)."""
    rgb, a = resize_premul(rgb, a, w, h)
    mask = binary_alpha(a)
    rgb = recolour(rgb, mask, kind)
    rgb = quantise(rgb, palette_of(rgb, mask, colours), 0.0)
    xs = np.nonzero(mask[int(h * 0.94):])[1]
    return rgb, mask, int(round(xs.mean())) if len(xs) else w // 2


def sprite(rgb, a, h_units, kind, colours, ref=REF, flip=False, min_px=40):
    m = keep_components(a >= 0.5, min_px)
    x0, y0, x1, y1 = bbox(m)
    rgb, a = rgb[y0:y1, x0:x1], np.where(m, a, 0)[y0:y1, x0:x1]
    if kind in HALOS:
        a = drop_halo(rgb, a, HALOS[kind])
    if flip:
        rgb, a = rgb[:, ::-1], a[:, ::-1]
    scale = h_units * ref / (y1 - y0)
    w, h = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    return bake(rgb, a, w, h, kind, colours)


def save_png(name, rgb, mask, ax, manifest, ref=REF):
    h, w = save_indexed(name, rgb, mask)
    manifest['sprites'][name] = {'w': w, 'h': h, 'ax': ax, 'ay': h, 'ref': ref}


def save_indexed(name, rgb, mask):
    mask = mask.astype(bool)
    h, w = mask.shape
    arr = np.zeros((h, w, 4), np.uint8)
    arr[..., :3] = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    arr[..., 3] = mask * 255
    arr[~mask, :3] = 0
    # quantised art: an indexed PNG with one transparent entry (3-4x smaller than RGBA, same pixels)
    uniq, inv = np.unique(arr[mask][:, :3], axis=0, return_inverse=True)
    idx = np.zeros((h, w), np.uint8)
    idx[mask] = inv.reshape(-1) + 1
    pal_img = Image.fromarray(idx, 'P')
    flat = [0, 0, 0] + [int(v) for c in uniq for v in c]
    pal_img.putpalette(flat + [0] * (768 - len(flat)))
    pal_img.info['transparency'] = 0
    pal_img.save(os.path.join(OUT, name + '.png'), optimize=True, transparency=0)
    print(f'{name:22s} {w:4d}x{h:<4d}')
    return h, w


def strip_shield(rgb, mask):
    """The enforcer with his holo riot shield shattered: the shield field (teal, the whole front panel above his boot)
    goes; the arm seen through it goes with it (it sits behind his body)."""
    h, s, v = rgb_to_hsv(rgb)
    H, W = mask.shape
    yy, xx = np.mgrid[0:H, 0:W]
    teal = in_hue(h, 140, 215) & (s > 0.12)
    shield = mask & (xx > 0.53 * W) & ((teal & (yy < 0.66 * H)) | ((xx > 0.6 * W) & (yy < 0.66 * H)))
    # below the knee his leg shows through the field: it keeps its shape, de-tinted to the dark plate it is
    leg = mask & teal & (v < 0.62) & (yy >= 0.66 * H) & (xx > 0.53 * W) & (xx < 0.74 * W)
    lum = (rgb * [0.3, 0.59, 0.11]).sum(-1, keepdims=True)
    rgb = np.where(leg[..., None], lum * np.array([0.5, 0.5, 0.42]), rgb)
    shield |= mask & teal & (yy >= 0.66 * H) & ~leg
    return rgb, keep_components(binary_alpha((mask & ~shield).astype(np.float32)), 12, 0.02)


def drop_halo(rgb, a, box):
    """Soft glow halos the MJ art paints round lights (pale, low-saturation, bright) go to background inside `box`
    (fractions x0, y0, x1, y1 of the crop): the light itself stays."""
    H, W = a.shape
    h, s, v = rgb_to_hsv(rgb)
    x0, y0, x1, y1 = (int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H))
    halo = np.zeros_like(a, dtype=bool)
    halo[y0:y1, x0:x1] = True
    halo &= (v > 0.55) & (s < 0.5)
    return np.where(halo, 0, a)


HALOS = {'brute': (0.6, 0.1, 1.0, 0.45)}

COMMONS = {
    # kind: (cutout, height in world units, colours)
    'monk': ('enemy-cultist', 1.18, 32),
    'knight': ('enemy-enforcer', 1.3, 32),
    'brute': ('enemy-heavy', 1.85, 36),
    'hound': ('enemy-hound', 0.84, 32),
    'wraith': ('enemy-phantom', 1.34, 24),
    'acolyte': ('enemy-scavenger', 1.22, 32),
}

def label(m):
    """8-connected components of a bool mask: (labels, list of dicts with n, bbox, centroid)."""
    H, W = m.shape
    lab, count = ndimage.label(m, np.ones((3, 3)))
    ids = range(1, count + 1)
    n = np.bincount(lab.ravel())
    centres = ndimage.center_of_mass(m, lab, ids)
    comps = []
    for i, (cy, cx), (ys, xs) in zip(ids, centres, ndimage.find_objects(lab)):
        comps.append({'id': i, 'n': n[i], 'cx': cx / W, 'cy': cy / H, 'box': (xs.start, ys.start, xs.stop, ys.stop)})
    return lab, comps


def from_comps(rgb, a, lab, keep, size_u, kind, colours, ref=REF, longest=False):
    """One sprite from the chosen components of a keyed sheet: `size_u` is its height in world units (or its longest
    side with `longest`)."""
    ids = np.array([c['id'] for c in keep])
    x0 = min(c['box'][0] for c in keep)
    y0 = min(c['box'][1] for c in keep)
    x1 = max(c['box'][2] for c in keep)
    y1 = max(c['box'][3] for c in keep)
    m = np.isin(lab[y0:y1, x0:x1], ids)
    sub, sa = rgb[y0:y1, x0:x1], np.where(m, a[y0:y1, x0:x1], 0)
    span = max(x1 - x0, y1 - y0) if longest else (y1 - y0)
    scale = size_u * ref / span
    w, h = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    return bake(sub, sa, w, h, kind, colours)


def sheet(name, min_n=30):
    rgb, a = chroma(load(os.path.join(GROK, name)))
    lab, comps = label(a >= 0.5)
    return rgb, a, lab, [c for c in comps if c['n'] >= min_n]


def binned(comps, xs, ys):
    """comps grouped into grid cells by centroid: xs/ys are the inner boundaries (fractions)."""
    cells = {}
    for c in comps:
        i = sum(c['cx'] >= b for b in xs)
        j = sum(c['cy'] >= b for b in ys)
        cells.setdefault((i, j), []).append(c)
    return cells


os.makedirs(OUT, exist_ok=True)
for old in glob.glob(os.path.join(OUT, '*.png')):  # every cutout is made again below; none lingers
    os.remove(old)
manifest = {'sprites': {}, 'limbs': {}}
for kind, (src, hu, cols) in COMMONS.items():
    rgb, a = chroma(load(os.path.join(args.mj, 'cut', src + '.png')))
    out, mask, ax = sprite(rgb, a, hu, kind, cols, min_px=60 if kind != 'wraith' else 12)
    save_png(f'{kind}-idle', out, mask, ax, manifest)
    if kind == 'knight':
        bare, bm = strip_shield(out, mask)
        save_png('knight-idle-bare', bare, bm, ax, manifest)

# ---- fodder (Grok fodder.png: idle row over the attack/hop row). Run's fodder ids stay: rat = scrap rat-bot, crow =
# rotor drone, imp = spark gremlin, doll = walker drone, beetle = crawler mine, novice = scavenger kid.
FODDER = [('rat', 0.5), ('crow', 0.5), ('imp', 0.62), ('doll', 0.66), ('beetle', 0.42), ('novice', 0.64)]
rgb, a, lab, comps = sheet('fodder.png')
cells = binned(comps, [0.214, 0.36, 0.504, 0.646, 0.79], [0.48])
for i, (kind, hu) in enumerate(FODDER):
    idle = cells[(i, 0)]
    top = min(c['box'][1] for c in idle)
    bot = max(c['box'][3] for c in idle)
    for j, frame in enumerate(('idle', 'attack')):
        keep = cells[(i, j)]
        # the attack frame keeps the idle frame's scale (its height in source px, not its own)
        k_h = hu * (max(c['box'][3] for c in keep) - min(c['box'][1] for c in keep)) / (bot - top)
        out, mask, ax = from_comps(rgb, a, lab, keep, k_h, kind, 16)
        save_png(f'{kind}-{frame}', out, mask, ax, manifest)

# ---- breakables (Grok props.png, 4x2 cells: the biggest component is the intact prop, the rest its pieces). Run's
# prop ids stay: urn = oil drum, candelabra = neon lamp post, crate = hazard crate, reliquary = loot terminal, skulls =
# scrap heap, lantern = caged work lamp, pew = jersey barrier, gargoyle = auto-turret.
PROPS = [('urn', 0.56), ('candelabra', 0.86), ('crate', 0.56), ('reliquary', 0.56), ('skulls', 0.56), ('lantern', 0.58), ('pew', 0.52), ('gargoyle', 0.72)]
rgb, a, lab, comps = sheet('props.png')
cells = binned(comps, [0.243, 0.493, 0.739], [0.5])
for idx, (kind, hu) in enumerate(PROPS):
    cell = sorted(cells[(idx % 4, idx // 4)], key=lambda c: -c['n'])
    intact = cell[0]
    span = intact['box'][3] - intact['box'][1]
    out, mask, ax = from_comps(rgb, a, lab, [intact], hu, kind, 16)
    save_png(kind, out, mask, ax, manifest)
    for i, c in enumerate([c for c in cell[1:] if c['n'] >= 150][:7]):
        k_h = hu * (c['box'][3] - c['box'][1]) / span
        out, mask, ax = from_comps(rgb, a, lab, [c], k_h, kind, 10)
        save_png(f'{kind}-p{i}', out, mask, ax, manifest)

# ---- the sim's props (Grok scrap.png, 4x2): masonry = falling scrap girder, cage = kennel crate, mirror = holo panel,
# each with its broken state as a death piece; hull plate, cables and the coolant canister are debris.
SCRAP = [('masonry-idle', 1.1, True), ('hull', 0.7, True), ('cage-idle', 1.05, False), ('cage-broken', 1.05, False),
         ('mirror-idle', 1.5, False), None, None, None]  # None: a cell of the sheet no foe uses
rgb, a, lab, comps = sheet('scrap.png')
cells = binned(comps, [0.25, 0.5, 0.75], [0.45])
for idx, cell in enumerate(SCRAP):
    if not cell:
        continue
    name, size, longest = cell
    keep = cells[(idx % 4, idx // 4)]
    out, mask, ax = from_comps(rgb, a, lab, keep, size, name.split('-')[0], 18, longest=longest)
    save_png(name, out, mask, ax, manifest)

# ---- cyber gibs (Grok gibs.png: rows of separate debris, read left to right).
GIBS = [
    [('plate', 6, 0.17), ('gear', 3, 0.12)],
    [('gear', 3, 0.12), ('cable', 4, 0.17), ('board', 2, 0.1)],
    [('board', 2, 0.1), ('lens', 3, 0.09), ('servo', 2, 0.13), ('hand', 2, 0.15)],
    [('visor', 2, 0.2), ('skull', 2, 0.17), ('spring', 3, 0.1)],
]
rgb, a, lab, comps = sheet('gibs.png', 60)
rows = binned(comps, [], [0.18, 0.33, 0.49])
count = {}
for r, spec in enumerate(GIBS):
    row = sorted(rows[(0, r)], key=lambda c: c['cx'])
    want = sum(n for _, n, _ in spec)
    assert len(row) == want, f'gibs row {r}: {len(row)} components, want {want}'
    it = iter(row)
    for base, n, size in spec:
        for _ in range(n):
            i = count.get(base, 0)
            count[base] = i + 1
            out, mask, ax = from_comps(rgb, a, lab, [next(it)], size, 'gib', 10, longest=True)
            save_png(f'{base}{i}', out, mask, ax, manifest)

# ---- elites (the rider's Midjourney lineup mj/18, cut onto green by Astra: mj/cut/elite-*.png; the wind-up and the
# strike painted to match by Astra: mj/cut2). Ids stay: kennelmaster, market-saint = the Broker, foundry-abbot = the
# Foreman, ossuary-queen = the Scrap Queen. One source scale for all four (327 source px per unit, from the lineup's
# shared floor), flipped to face +x, at the density a boss room draws them (2.6x a road foe's). Their reds leave red (the
# hero's, blood's and danger's) except the hot glows (eyes, lamps): the Kennelmaster's whip and the Queen's cables go
# magenta, the Broker's jets amber, the Foreman's furnace stays fire orange.
ELITE_PX = 327


def plated(rgb, a, box):
    """The Scrap Queen wears a dark breastplate: the pale skin inside `box` (fractions of her cutout) goes to gunmetal."""
    H, W = a.shape
    x0, y0, x1, y1 = (int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H))
    h, s, v = rgb_to_hsv(rgb)
    m = np.zeros((H, W), bool)
    m[y0:y1, x0:x1] = True
    m &= in_hue(h, 10, 75) & (v > 0.2)
    steel = from_hsv(np.full_like(h, 262.0), np.full_like(s, 0.2), v * 0.42)
    return np.where(m[..., None], steel, rgb)


def cut_out(a, poly):
    """Only what lies inside a polygon (source px)."""
    H, W = a.shape
    img = Image.new('L', (W, H), 0)
    ImageDraw.Draw(img).polygon([tuple(p) for p in poly], fill=255)
    return np.where(np.asarray(img) > 0, a, 0)


# name, source, x of its feet in the trimmed cutout; per pose: its scale to the idle's and the x of the same feet there
# (so a change of pose never slides it); `plate`: her breastplate per pose; `dog`: the hound at its heel, cut out to sit
# there while its master swings.
ELITES = [
    ('kennelmaster', 'kennel', 165, {'windup': (0.43, 800), 'strike': (0.43, 1966)}, {},
     [(147, 622), (176, 575), (202, 595), (246, 582), (319, 580), (333, 595), (385, 655), (403, 673), (432, 713), (507, 677), (509, 749), (304, 749), (348, 730), (290, 699), (275, 692), (257, 688), (249, 724), (202, 721), (198, 684), (173, 682), (180, 633)]),
    ('market-saint', 'broker', 244, {'windup': (0.56, 562), 'strike': (0.56, 1119)}, {}, None),
    ('foundry-abbot', 'foreman', 287, {'windup': (0.43, 632), 'strike': (0.43, 1445)}, {},
     [(536, 623), (594, 584), (620, 575), (634, 550), (656, 550), (671, 597), (675, 645), (697, 729), (733, 747), (711, 674), (737, 714), (737, 791), (719, 826), (554, 826), (587, 805), (554, 776), (562, 747), (569, 692), (558, 685), (543, 630)]),
    # (her blow is painted smaller than the rest of her: 0.73 of it)
    ('ossuary-queen', 'queen', 218, {'windup': (0.43, 462), 'strike': (0.585, 1364)},
     {'idle': (0.41, 0.33, 0.63, 0.44), 'windup': (0.56, 0.26, 0.79, 0.47), 'strike': (0.6, 0.38, 0.8, 0.57)}, None),
]


def trimmed(path, min_px):
    rgb, a = chroma(load(path))
    m = keep_components(a >= 0.5, min_px)
    x0, y0, x1, y1 = bbox(m)
    return rgb[y0:y1, x0:x1], np.where(m, a, 0)[y0:y1, x0:x1]


for name, src, feet, poses, plate, dog in ELITES:
    kind = 'elite-' + src
    baked = {}

    def bake_elite(rgb, a, k):
        H, W = a.shape
        q = k * ELITE_REF / ELITE_PX
        return bake(rgb[:, ::-1], a[:, ::-1], round(W * q), round(H * q), kind, 56)

    rgb, a = trimmed(os.path.join(args.mj, 'cut', f'elite-{src}.png'), 30)
    W = a.shape[1]
    if 'idle' in plate:
        rgb = plated(rgb, a, plate['idle'])
    out, mask, ax = bake_elite(rgb, a, 1)
    baked['idle'] = out, mask
    if name not in RIGS:
        save_png(name, out, mask, ax, manifest, ref=ELITE_REF)
    q = ELITE_REF / ELITE_PX
    lead = (W - feet) * q - ax  # how far its feet stand ahead of the anchor
    if dog:
        da = cut_out(a, dog)
        xs = np.nonzero((da >= 0.5).any(0))[0]
        ys = np.nonzero((da >= 0.5).any(1))[0]
        x0, x1, y0, y1 = xs[0], xs[-1] + 1, ys[0], ys[-1] + 1
        out, mask, _ = bake_elite(rgb[y0:y1, x0:x1], da[y0:y1, x0:x1], 1)
        baked['dog'] = out, mask
        if name not in RIGS:
            save_png(f'{name}-dog', out, mask, round(ax - (W - x1) * q), manifest, ref=ELITE_REF)
    for pose, (k, at) in poses.items():
        rgb, a = trimmed(os.path.join(args.mj, 'cut2', f'{src}-{pose}.png'), 120)
        if pose in plate:
            rgb = plated(rgb, a, plate[pose])
        out, mask, _ = bake_elite(rgb, a, k)
        baked[pose] = out, mask
        if name not in RIGS:
            save_png(f'{name}-{pose}', out, mask, round((a.shape[1] - at) * k * q - lead), manifest, ref=ELITE_REF)
    if name in RIGS:  # it moves limb by limb (limbs.py): one sheet of them ships in place of its paintings
        out, mask, at = cut_limbs(RIGS[name], baked)
        save_indexed(f'{name}-limbs', out, mask)
        manifest['limbs'][name] = {'ref': ELITE_REF, 'at': at}

# ---- the War Temple (mj/14, five damage states finished and cut by Astra: mj/cut2): a walking skull-faced cult tower. The
# states share one source scale; plating reds go deep crimson, its glowing eyes, vents and heart stay danger red.
for i in range(1, 6):
    rgb, a = trimmed(os.path.join(args.mj, 'cut2', f'temple-{i}.png'), 200)
    q = 4.2 * TEMPLE_REF / 1620  # temple-1 is 1620 source px tall: 4.2 u (its face stays under the HUD)
    out, mask, ax = bake(rgb[:, ::-1], a[:, ::-1], round(a.shape[1] * q), round(a.shape[0] * q), 'temple', 56)
    save_png(f'temple-{i}', out, mask, ax, manifest, ref=TEMPLE_REF)

manifest['sprites'] = dict(sorted(manifest['sprites'].items()))
with open(os.path.join(OUT, 'manifest.json'), 'w') as f:
    # (a limb's six numbers stay on its line)
    f.write(re.sub(r'\[\s+([-\d,\s]+?)\s+\]', lambda m: '[' + ' '.join(m[1].split()) + ']', json.dumps(manifest, indent=1)))
    f.write('\n')
