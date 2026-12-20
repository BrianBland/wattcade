# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD v4 Bestiary: the cyber-metal foes. Keys the rider's Midjourney cutouts (green #00FF00, `mj/cut/enemy-*.png`,
cut by Astra) and the Grok sheets for what MJ has no art for, bakes each faction's colours (red belongs to the hero,
blood and danger, so faction reds go rust, magenta or hazard orange; small eye glints stay), drops specks, box-
downsamples to REF art px per world unit with a hard alpha edge, quantises each sprite to a small palette and writes
PNGs + merges their entries into src/games/ripcord/render/rig/art/foes/manifest.json. Originals stay out of the repo.

    uv run tools/ripcord-art/bestiary.py [--mj <dir with cut/>]

Kind ids stay (theme map in src/games/ripcord/NOTES.md): monk = cultist, knight = riot enforcer, brute = hydraulic
heavy, hound = cyber hound, wraith = glitch phantom, acolyte (the monk's variant) = scavenger.
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import binary_alpha, chroma, load, palette_of, quantise, resize_premul  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
OUT = os.path.join(ROOT, 'src/games/ripcord/render/rig/art/foes')
ORCH = os.path.join(ROOT, 'dev/art-lab/studies/ripcord')  # the Art Lab's (gitignored) studies
# v6 re-sprite: foes draw on the fine sprite layer (1 CSS px per art px, ~74–92 px per unit on an iPad), so every
# cutout ships above that density and the runtime only ever box-downsamples it.
REF = 128
ELITE_REF = 128
TEMPLE_REF = 112

ap = argparse.ArgumentParser()
ap.add_argument('--mj', default=os.path.join(ORCH, 'mj'))
ap.add_argument('--grok', default=os.path.join(ORCH, 'v4/bestiary'))
args = ap.parse_args()
GROK = args.grok


def hsv_arrays(rgb):
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    d = mx - mn
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    h = np.zeros_like(mx)
    nz = d > 1e-6
    rm = nz & (mx == r)
    gm = nz & (mx == g) & ~rm
    bm = nz & ~rm & ~gm
    h[rm] = ((g - b)[rm] / d[rm]) % 6
    h[gm] = (b - r)[gm] / d[gm] + 2
    h[bm] = (r - g)[bm] / d[bm] + 4
    h = (h * 60) % 360
    s = np.where(mx > 0, d / np.maximum(mx, 1e-6), 0)
    return h, s, mx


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
    h, s, v = hsv_arrays(rgb)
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
    elif kind in ('crow', 'rat', 'imp', 'doll', 'beetle', 'novice', 'gib'):
        pass  # Grok drew these in faction colours already
    out = from_hsv(out_h, out_s, out_v)
    return np.where(mask[..., None], out, rgb)


def keep_components(m, min_px, keep_frac=0.004):
    """Drop specks: 8-connected components smaller than max(min_px, keep_frac of the biggest)."""
    H, W = m.shape
    lab = np.full((H, W), -1, np.int32)
    sizes = []
    for y0 in range(H):
        row = m[y0]
        for x0 in np.nonzero(row & (lab[y0] < 0))[0]:
            if lab[y0, x0] >= 0:
                continue
            cid = len(sizes)
            stack = [(y0, x0)]
            lab[y0, x0] = cid
            n = 0
            while stack:
                y, x = stack.pop()
                n += 1
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = y + dy, x + dx
                        if 0 <= ny < H and 0 <= nx < W and m[ny, nx] and lab[ny, nx] < 0:
                            lab[ny, nx] = cid
                            stack.append((ny, nx))
            sizes.append(n)
    if not sizes:
        return m
    big = max(sizes)
    ok = np.array([n >= max(min_px, big * keep_frac) for n in sizes])
    return m & (lab >= 0) & ok[np.maximum(lab, 0)]


def bbox(m):
    ys, xs = np.nonzero(m)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def sprite(rgb, a, h_units, kind, colours=24, ref=REF, flip=False, min_px=40):
    m = keep_components(a >= 0.5, min_px)
    x0, y0, x1, y1 = bbox(m)
    rgb, a = rgb[y0:y1, x0:x1], np.where(m, a, 0)[y0:y1, x0:x1]
    if kind in HALOS:
        a = drop_halo(rgb, a, HALOS[kind])
    if flip:
        rgb, a = rgb[:, ::-1], a[:, ::-1]
    scale = h_units * ref / (y1 - y0)
    w, h = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    rgb2, a2 = resize_premul(rgb, a, w, h)
    mask = binary_alpha(a2)
    rgb2 = recolour(rgb2, mask, kind)
    pal = palette_of(rgb2, mask, colours)
    rgb2 = quantise(rgb2, pal, 0.0)
    rows = mask[int(h * 0.94):]
    xs = np.nonzero(rows)[1]
    ax = int(round(xs.mean())) if len(xs) else w // 2
    return rgb2, mask, ax


def save_png(name, rgb, mask, ax, manifest, ref=REF):
    mask = mask.astype(bool)
    h, w = mask.shape
    arr = np.zeros((h, w, 4), np.uint8)
    arr[..., :3] = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    arr[..., 3] = mask * 255
    arr[~mask, :3] = 0
    im = Image.fromarray(arr, 'RGBA')
    cols = len(np.unique(arr[mask][:, :3], axis=0)) if mask.any() else 0
    if 0 < cols <= 255:
        # quantised art: an indexed PNG with one transparent entry (3-4x smaller than RGBA, same pixels)
        uniq, inv = np.unique(arr[mask][:, :3], axis=0, return_inverse=True)
        idx = np.zeros((h, w), np.uint8)
        idx[mask] = inv.reshape(-1) + 1
        pal_img = Image.fromarray(idx, 'P')
        flat = [0, 0, 0] + [int(v) for c in uniq for v in c]
        pal_img.putpalette(flat + [0] * (768 - len(flat)))
        pal_img.info['transparency'] = 0
        pal_img.save(os.path.join(OUT, name + '.png'), optimize=True, transparency=0)
    else:
        im.save(os.path.join(OUT, name + '.png'), optimize=True)
    manifest['sprites'][name] = {'w': w, 'h': h, 'ax': ax, 'ay': h, 'ref': ref}
    print(f'{name:22s} {w:4d}x{h:<4d}')


def strip_shield(rgb, mask):
    """The enforcer with his holo riot shield shattered: the shield field (teal, the whole front panel above his boot)
    goes; the arm seen through it goes with it (it sits behind his body)."""
    h, s, v = hsv_arrays(rgb)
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
    h, s, v = hsv_arrays(rgb)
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
    lab = np.full((H, W), -1, np.int32)
    comps = []
    ys, xs = np.nonzero(m)
    for y0, x0 in zip(ys, xs):
        if lab[y0, x0] >= 0:
            continue
        cid = len(comps)
        stack = [(y0, x0)]
        lab[y0, x0] = cid
        n = sx = sy = 0
        bx0, by0, bx1, by1 = x0, y0, x0, y0
        while stack:
            y, x = stack.pop()
            n += 1
            sx += x
            sy += y
            bx0, bx1, by0, by1 = min(bx0, x), max(bx1, x), min(by0, y), max(by1, y)
            for dy in (-1, 0, 1):
                ny = y + dy
                if ny < 0 or ny >= H:
                    continue
                for dx in (-1, 0, 1):
                    nx = x + dx
                    if 0 <= nx < W and m[ny, nx] and lab[ny, nx] < 0:
                        lab[ny, nx] = cid
                        stack.append((ny, nx))
        comps.append({'id': cid, 'n': n, 'cx': sx / n / W, 'cy': sy / n / H, 'box': (bx0, by0, bx1 + 1, by1 + 1)})
    return lab, comps


def from_comps(rgb, a, lab, keep, size_u, kind, colours, ref=REF, longest=False, flip=False):
    """One sprite from the chosen components of a keyed sheet: `size_u` is its height in world units (or its longest
    side with `longest`)."""
    ids = np.array([c['id'] for c in keep])
    x0 = min(c['box'][0] for c in keep)
    y0 = min(c['box'][1] for c in keep)
    x1 = max(c['box'][2] for c in keep)
    y1 = max(c['box'][3] for c in keep)
    m = np.isin(lab[y0:y1, x0:x1], ids)
    sub, sa = rgb[y0:y1, x0:x1], np.where(m, a[y0:y1, x0:x1], 0)
    if flip:
        sub, sa = sub[:, ::-1], sa[:, ::-1]
    span = max(x1 - x0, y1 - y0) if longest else (y1 - y0)
    scale = size_u * ref / span
    w, h = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    rgb2, a2 = resize_premul(sub, sa, w, h)
    mask = binary_alpha(a2)
    if not mask.any():
        mask = a2 > 0.25
    rgb2 = recolour(rgb2, mask, kind)
    pal = palette_of(rgb2, mask, colours)
    rgb2 = quantise(rgb2, pal, 0.0)
    rows = mask[int(h * 0.94):]
    xs = np.nonzero(rows)[1]
    ax = int(round(xs.mean())) if len(xs) else w // 2
    return rgb2, mask, ax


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


def drop(name, manifest):
    manifest['sprites'].pop(name, None)
    p = os.path.join(OUT, name + '.png')
    if os.path.exists(p):
        os.remove(p)


os.makedirs(OUT, exist_ok=True)
mpath = os.path.join(OUT, 'manifest.json')
manifest = json.load(open(mpath)) if os.path.exists(mpath) else {'ref': REF, 'sprites': {}}
for kind, (src, hu, cols) in COMMONS.items():
    rgb, a = chroma(load(os.path.join(args.mj, 'cut', src + '.png')))
    out, mask, ax = sprite(rgb, a, hu, kind, cols, min_px=60 if kind != 'wraith' else 12)
    save_png(f'{kind}-idle', out, mask, ax, manifest)
    for old in (f'{kind}-attack', f'{kind}-attack-bare'):
        manifest['sprites'].pop(old, None)
        p = os.path.join(OUT, old + '.png')
        if os.path.exists(p):
            os.remove(p)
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
for kind, _ in PROPS:
    for i in range(8):
        drop(f'{kind}-p{i}', manifest)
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
         ('mirror-idle', 1.5, False), ('mirror-broken', 1.5, False), ('cables', 0.5, True), ('coolant', 0.42, False)]
rgb, a, lab, comps = sheet('scrap.png')
cells = binned(comps, [0.25, 0.5, 0.75], [0.45])
for idx, (name, size, longest) in enumerate(SCRAP):
    keep = cells[(idx % 4, idx // 4)]
    out, mask, ax = from_comps(rgb, a, lab, keep, size, name.split('-')[0], 18, longest=longest)
    save_png(name, out, mask, ax, manifest)

# ---- cyber gibs (Grok gibs.png: rows of separate debris, read left to right). Replaces the gothic parts sheet.
for old in ['tooth0', 'tooth1', 'tooth2', 'chip0', 'chip1', 'chip2', 'maskA', 'maskB', 'springA', 'springB', 'plateA', 'plateB',
            'plateC', 'shieldL', 'shieldR', 'houndHead', 'hammer'] + [f'gear{i}' for i in range(6)] + [f'bit{i}' for i in range(5)] + [f'glass{i}' for i in range(21)]:
    drop(old, manifest)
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

# ---- elites (the rider's Midjourney lineup mj/18, cut onto green by Astra: mj/cut/elite-*.png; idle poses only, the
# rig animates the blows). Ids stay: kennelmaster, market-saint = the Broker, foundry-abbot = the Foreman,
# ossuary-queen = the Scrap Queen. One source scale for all four (327 source px per unit, from the lineup's shared
# floor), flipped to face +x, at 64 px/u. Their reds leave red (the hero's, blood's and danger's) except the hot glows
# (eyes, lamps): the Kennelmaster's whip and the Queen's cables go magenta, the Broker's jets amber, the Foreman's
# furnace stays fire orange.
ELITES = [('kennelmaster', 'kennel'), ('market-saint', 'broker'), ('foundry-abbot', 'foreman'), ('ossuary-queen', 'queen')]
for name, src in ELITES:
    rgb, a = chroma(load(os.path.join(args.mj, 'cut', f'elite-{src}.png')))
    m = keep_components(a >= 0.5, 30)
    x0, y0, x1, y1 = bbox(m)
    out, mask, ax = sprite(rgb, a, (y1 - y0) / 327, 'elite-' + src, 40, ref=ELITE_REF, flip=True, min_px=30)
    save_png(name, out, mask, ax, manifest, ref=ELITE_REF)

# ---- the War Temple (mj/14, five damage states cut by Astra): a walking skull-faced cult tower. The states share one
# source scale; plating reds go oxblood rust, its glowing eyes, vents and heart stay danger red.
for old in ['archbishop', 'archLeg', 'archPipes', 'archHeart', 'archPriest']:
    drop(old, manifest)
for i in range(1, 6):
    rgb, a = chroma(load(os.path.join(args.mj, 'cut', f'boss-{i}.png')))
    m = keep_components(a >= 0.5, 80)
    x0, y0, x1, y1 = bbox(m)
    hu = 4.2 * (y1 - y0) / 1026  # boss-1's silhouette is 1026 source px tall: 4.2 u (its face stays under the HUD)
    out, mask, ax = sprite(rgb, a, hu, 'temple', 48, ref=TEMPLE_REF, min_px=80)
    save_png(f'temple-{i}', out, mask, ax, manifest, ref=TEMPLE_REF)

manifest['sprites'] = dict(sorted(manifest['sprites'].items()))
json.dump(manifest, open(mpath, 'w'), indent=1)
open(mpath, 'a').write('\n')
