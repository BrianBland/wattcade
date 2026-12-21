# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD painted-parts hero atlas (the shipped hero): Astra's painted side-view parts, posed at runtime by
render/rig/heroMj.ts from the game's own skeleton (heroPose.ts).

    uv run tools/ripcord-art/hero_mj.py [v2|v1|<astra parts dir>] [--mj <mj/cut dir>] [--studies <hero-bakeoff dir>]

Writes src/games/ripcord/render/rig/art/hero-mj.webp + hero-mj.json. Nothing it reads is committed:
- The Astra export (default `v2`): `<studies>/astra-v2/` (or `astra-v1-parts/` for `v1`), i.e. `parts/*.png` plus
  `parts.json` (pivot, parent, z, side, scale, axis per part) and `pose.py` (the attach points used below: legs at the
  hip ±6 px, the coat at (-38.5, -32), the shoulders at (-30, -131) near and (24, -129) far, thigh 123 px and shin
  134 px, all in the 1536×608 cell). Astra (Codex, image generator) painted them from the MJ idle/stride cutouts; see
  the export's NOTES.md for its prompt and method. `<studies>` defaults to dev/art-lab/studies/ripcord/hero-bakeoff
  (gitignored art-lab scratch, docs/ART_LAB.md).
- The MJ sword forms (Maw jaws ×3, Blood saw, Volt lance, Siren hammer) keyed from `mj/cut/{maw-*,sword-*}.png`
  (default dev/art-lab/studies/ripcord/mj/cut).

Full painted colour (no palette snap). Every part is resampled once (premultiplied box filter) to MJM px per hero
height, about 2× the fine sprite layer's ≈105 CSS px hero, so a dpr-2 screen draws it near 1:1. The leg chain is
scaled so thigh + shin = the rig's (heroPose.ts RIG), the rest of the body by the same factor. The painted boot puts the
ankle `lift` u above the sole where the rig has RIG.sole, so the runtime raises the body by the difference.

Blades are stored pointing +x from the grip (the runtime's sword angle convention): Astra's cleaver is turned 180°
(its art points left), the forms are already right-facing. Each blade also gets a `<name>Glow` mask (white, alpha =
how emissive the pixel is): the runtime keeps the base close to bare steel and paints the mask in the hand's soul
colours, so the lead soul reads on the blade; the mask also carries a lit edge and a baked bloom, so the glow costs no
extra runtime pass. The `smear` is a generated grey crescent in the blade's frame, tinted by the runtime.

At this size Astra's painting averages into brown noise, so the parts are regraded (`grade`: near-black coat, clean
crimson, edges back), the far limbs shaded (`FAR_LIGHT`), and the hood and skull cut out as their own larger part
(`HOOD`, `HOOD_SCALE`), its flat top raised into a peak (`crest`) and the skull returned to ivory (`bone`).
"""
import argparse
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

sys.path.insert(0, os.path.dirname(__file__))
from key import chroma  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rig', 'art')
STUDIES = os.path.join(ROOT, 'dev', 'art-lab', 'studies', 'ripcord', 'hero-bakeoff')
MJ_CUT = os.path.join(ROOT, 'dev', 'art-lab', 'studies', 'ripcord', 'mj', 'cut')
# Atlas px per hero height (u). The fine layer draws him at heroU(u) ≈ 105 CSS px per u, × MJ_SCALE 1.22, × 2 for dpr 2
# ≈ 256 device px, so the parts land about 1:1 (224 was drawn enlarged, i.e. soft).
MJM = 264.0
# heroPose.ts RIG (test/heroMj.test.ts checks the JSON against it).
RIG = {'thigh': 0.225, 'shin': 0.245, 'sole': 0.03, 'blade': 1.452, 'pommel': 0.141}
# pose.py's attach points and bone lengths, in cell px.
POSE = {'thigh': 123.0, 'shin': 134.0, 'hipN': (6, 2), 'hipF': (-6, 1), 'coat': (-38.5, -32), 'shoulderN': (-30, -131), 'shoulderF': (24, -129)}
# The hood and skull are their own part (drawn behind the coat's collar), so the head can stay up when the body leans and
# read at 2-3 m: cut from the body along this outline (body.png px), hung from NECK and drawn HOOD_SCALE larger.
HOOD = [(60, 215), (60, 60), (520, 60), (570, 150), (570, 185), (500, 190), (482, 246), (452, 236), (428, 238), (404, 226), (340, 206), (250, 198), (238, 184), (196, 184), (120, 215)]
NECK = (392, 232)
HOOD_SCALE = 1.3
# The cleaver's thickness relative to Astra's scale (its blade is stretched to the rig's length, not thickened).
BLADE_THICK = 1.0
# The slash trail: its outer edge in blades from the hand, how far back it sweeps (rad) and its thickness at the blade.
SMEAR_REACH = 1.05
SMEAR_SPAN = 1.75
SMEAR_THICK = 0.46
# Far limbs stand in his own shadow: this share of their light, a little cooler, so the two legs never merge.
FAR_LIGHT = (0.5, 0.52, 0.64)
# Where the cleaver's housing starts (Astra art x, before the turn): blade to the left, housing + grip to the right.
BLADE_GUARD = {'astra-v2': 530, 'astra-v1-parts': 530}


def src_tag(src):
    return os.path.basename(os.path.normpath(src))
# Room round a blade's glow mask for its bloom (px).
GLOW_PAD = 14
# Bare blade: the painted glow kept at this share over cold steel. Low, so a dead blade is plainly iron and a lit one
# shows its soul's colour clean (at 0.28 the red paint made the bare blade pink and dirtied Volt and Siren).
BARE_KEEP = 0.06


def load_rgba(path):
    im = Image.open(path).convert('RGBA')
    a = np.asarray(im, np.float32) / 255
    return a[..., :3], a[..., 3]


def premul(rgb, a):
    return np.concatenate([rgb * a[..., None], a[..., None]], -1)


def unpremul(pm):
    a = np.clip(pm[..., 3], 0, 1)
    return np.clip(pm[..., :3] / np.maximum(a[..., None], 1e-4), 0, 1), a


def resample(rgb, a, sx, sy):
    """Premultiplied resize by (sx, sy): a box filter going down, bicubic going up."""
    h, w = a.shape
    nw, nh = max(1, round(w * sx)), max(1, round(h * sy))
    pm = premul(rgb, a)
    flt = Image.BOX if sx < 1 and sy < 1 else Image.BICUBIC
    ch = [np.asarray(Image.fromarray(pm[..., c].astype(np.float32), mode='F').resize((nw, nh), flt), np.float32) for c in range(4)]
    return unpremul(np.clip(np.stack(ch, -1), 0, None)) + ((nw / w, nh / h),)


def rotate(rgb, a, deg, pivot):
    """Rotate clockwise (y down) by `deg` about `pivot`, expanding the canvas; returns rgb, a and the new pivot."""
    h, w = a.shape
    pm = premul(rgb, a)
    # PIL rotates counter-clockwise for positive angles.
    ch = [Image.fromarray(pm[..., c].astype(np.float32), mode='F').rotate(-deg, Image.BICUBIC, expand=True) for c in range(4)]
    nw, nh = ch[0].size
    out = unpremul(np.clip(np.stack([np.asarray(c, np.float32) for c in ch], -1), 0, None))
    # Pivot: rotate about the old centre, then shift to the new centre.
    t = math.radians(deg)
    px, py = pivot[0] - w / 2, pivot[1] - h / 2
    return out[0], out[1], (nw / 2 + px * math.cos(t) - py * math.sin(t), nh / 2 + px * math.sin(t) + py * math.cos(t))


def crop(rgb, a, pivot, pad=2):
    ys, xs = np.nonzero(a > 0.012)
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad)
    x1, y1 = min(a.shape[1], xs.max() + pad + 1), min(a.shape[0], ys.max() + pad + 1)
    return rgb[y0:y1, x0:x1], a[y0:y1, x0:x1], (pivot[0] - x0, pivot[1] - y0)


def hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = np.maximum(mx - mn, 1e-4)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return hue, sat, mx


def smoothstep(e0, e1, x):
    k = np.clip((x - e0) / (e1 - e0), 0, 1)
    return k * k * (3 - 2 * k)


def split_glow(rgb, a, grip_x, glow_hue):
    """Base (the emissive pixels pulled toward brushed steel) and glow mask (white, alpha = emissive share) for a blade
    pointing +x from `grip_x`. `glow_hue(hue, sat, val)` scores each pixel 0..1."""
    hue, sat, val = hsv(rgb)
    cols = np.arange(a.shape[1])[None, :]
    g = glow_hue(hue, sat, val) * (cols > grip_x) * (a > 0.05)
    lum = 0.3 * rgb[..., 0] + 0.55 * rgb[..., 1] + 0.15 * rgb[..., 2]
    steel = np.clip(np.stack([lum * 0.95 + 0.08, lum * 0.98 + 0.08, lum * 1.05 + 0.1], -1), 0, 1)
    keep = g[..., None] * (1 - BARE_KEEP)
    base = rgb * (1 - keep) + steel * keep
    # The mask's colour: the painted value lifted, so a multiply by the soul colour reads as light.
    m = np.clip(0.55 + val * 0.6, 0, 1)
    glow_rgb = np.stack([m, m, m], -1)
    P = GLOW_PAD
    mask, edge = light_edges(np.pad(g, P), np.pad(a, P), grip_x + P)
    glow_rgb = np.pad(glow_rgb * (a > 0.3)[..., None], ((P, P), (P, P), (0, 0)))
    return base, np.maximum(glow_rgb, np.maximum(edge, 0.82)[..., None]), mask


def pad_glow(rgb, a, pivot):
    return rgb, a, (pivot[0] + GLOW_PAD, pivot[1] + GLOW_PAD)


def grade(rgb, a):
    """The coat toward the reference's near-black: browns lose their warmth and drop in value, the crimson, the bone and
    the brass highlights stay, and the shapes the 6× reduction averaged away get their edges back (unsharp)."""
    pm = np.stack([ndi.gaussian_filter(rgb[..., c] * a, 1.3) for c in range(3)], -1) / np.maximum(ndi.gaussian_filter(a, 1.3), 1e-3)[..., None]
    rgb = np.clip(rgb + (rgb - pm) * 0.6, 0, 1)
    hue, sat, val = hsv(rgb)
    red = smoothstep(0.5, 0.72, sat) * (((hue >= 338) | (hue < 13)).astype(np.float32)) * smoothstep(0.2, 0.36, val)
    bright = smoothstep(0.5, 0.72, val)
    cloth = np.clip(1 - red - bright, 0, 1)[..., None]
    lum = (0.3 * rgb[..., 0] + 0.55 * rgb[..., 1] + 0.15 * rgb[..., 2])[..., None]
    dark = np.power(np.clip(lum, 0, 1), 1.18) * np.array([0.92, 0.84, 1.06]) * 0.95 + (rgb - lum) * 0.42
    out = rgb * (1 - cloth) + dark * cloth
    hot = np.clip(rgb * np.array([1.16, 0.86, 0.96]) + np.array([0.05, 0, 0]), 0, 1)
    out = out * (1 - red[..., None]) + hot * red[..., None]
    return np.clip(out, 0, 1)


def bone(rgb, a, eye):
    """The skull back to ivory: Astra's red bloom from the socket covers most of the face, which at game size left a red
    smudge where the mask should be the brightest thing on him. The socket itself stays red (the runtime lights it)."""
    h, w = a.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    dx, dy = (x - eye[0]), (y - eye[1])
    face = np.exp(-(((dx - 0.5) / 7.5) ** 2 + ((dy - 5.0) / 11.0) ** 2) ** 2)
    socket = np.exp(-(((dx - 0.4) / 3.0) ** 2 + (dy / 2.6) ** 2) ** 2)
    # the green channel holds the bone's modelling (the bloom is red): teeth, cheek and nose keep their darks
    g = rgb[..., 1]
    k = (face * smoothstep(0.12, 0.3, g))[..., None]
    ivory = np.clip((0.1 + 1.12 * smoothstep(0.1, 0.85, g))[..., None] * np.array([1.0, 0.92, 0.78]), 0, 1)
    out = rgb * (1 - k) + ivory * k
    return out * (1 - socket[..., None]) + np.array([0.3, 0.02, 0.03]) * socket[..., None]


def crest(rgb, a):
    """The painted hood is flat on top, which reads as a hat's brim at game size: raise it into a peak over the brow
    (the paint above the eye line stretched up, most at the front)."""
    h, w = a.shape
    up = 40
    pm = np.pad(premul(rgb, a), ((up, 0), (0, 0), (0, 0)))
    y, x = np.mgrid[0:h + up, 0:w].astype(np.float32)
    u = np.clip((x - 170) / (505 - 170), 0, 1)
    bump = 34 * np.clip(np.sin(np.pi * u ** 1.35), 0, 1) ** 0.9
    top, base = 85 + up, 165 + up
    # each column's top edge moves from `top` to `top - bump`; the eye line and below stay
    src = np.where(y < base, base - (base - y) * (base - top) / (base - top + bump), y)
    out = np.stack([ndi.map_coordinates(pm[..., c], [src, x], order=1) for c in range(4)], -1)
    r2, a2 = unpremul(out)
    return r2, a2, up


def light_edges(g, a, grip_x):
    """A blade's glow mask: its painted emissive pixels, plus a lit edge all along the blade past the housing and a soft
    bloom outside it, so every form (the Maw's black jaws too) carries the lead soul's colour. Returns (mask, light)."""
    h, w = a.shape
    x = (np.arange(w) - grip_x) / max(1, w - grip_x)
    along = smoothstep(0.2, 0.42, x)[None, :]
    solid = (a > 0.5).astype(np.float32)
    # the outer outline only (the gaps between teeth are lit by the bloom, not outlined tooth by tooth)
    closed = ndi.binary_closing(np.pad(solid, 12) > 0, iterations=9)[12:-12, 12:-12]
    depth = ndi.distance_transform_edt(np.pad(closed, 1))[1:-1, 1:-1]
    edge = np.clip(3.2 - depth, 0, 1) * solid * (depth > 0)
    bloom = ndi.gaussian_filter(np.maximum(g * a, edge) * along, 4.5) * 1.5
    mask = np.maximum(np.maximum(g * a, edge * along * 0.95), np.clip(bloom, 0, 0.5) * along)
    return mask, edge * along


def red_glow(hue, sat, val):
    return smoothstep(0.25, 0.5, sat) * smoothstep(0.22, 0.4, val) * (((hue >= 300) | (hue < 16)).astype(np.float32))


class Atlas:
    def __init__(self):
        self.parts = {}

    def add(self, name, rgb, a, pivot, **meta):
        rgb, a, pivot = crop(rgb, a, pivot)
        self.parts[name] = {'rgb': rgb, 'a': a, 'pivot': [round(float(pivot[0]), 2), round(float(pivot[1]), 2)], **meta}

    def pack(self, width=1024):
        names = sorted(self.parts, key=lambda n: -self.parts[n]['a'].shape[0])
        x = y = shelf = 0
        rects = {}
        for n in names:
            h, w = self.parts[n]['a'].shape
            if x + w + 2 > width:
                x, y, shelf = 0, y + shelf + 2, 0
            rects[n] = (x, y, w, h)
            x += w + 2
            shelf = max(shelf, h)
        H = y + shelf
        img = np.zeros((H, width, 4), np.float32)
        for n, (x, y, w, h) in rects.items():
            p = self.parts[n]
            img[y:y + h, x:x + w, :3] = p['rgb']
            img[y:y + h, x:x + w, 3] = p['a']
        return img, rects


def slash_trail():
    """The slash trail, in the blade's frame (the blade along +x, the trail behind it at negative angles): a crescent as
    thick as SMEAR_THICK at the blade and nothing at its tail, a hot outer edge, and speed streaks along the arc in four
    flat steps like the rest of the paint. Grey, so the runtime tints it with the lead soul."""
    R = SMEAR_REACH * RIG['blade'] * MJM
    n = int(R) + 6
    y, x = np.mgrid[-n:n, -n:n].astype(np.float32)
    r = np.hypot(x, y) / R
    th = -np.arctan2(y, x)  # 0 at the blade, growing back along the trail
    k = np.clip(th / SMEAR_SPAN, 0, 1)
    inside = (th >= -0.02) & (th <= SMEAR_SPAN)
    thick = SMEAR_THICK * (1 - k) ** 1.15
    depth = (1 - r) / np.maximum(thick, 1e-3)  # 0 on the outer edge, 1 on the inner
    rng = np.random.default_rng(7)
    rows = 64
    streak = ndi.gaussian_filter1d(rng.random(rows), 0.8)
    streak = (streak - streak.min()) / (streak.max() - streak.min())
    reach = 0.45 + 0.55 * ndi.gaussian_filter1d(rng.random(rows), 0.7)
    row = np.clip(((1 - r) / SMEAR_THICK * rows).astype(int), 0, rows - 1)
    body = (1 - np.clip(depth, 0, 1)) ** 0.75 * (0.45 + 0.55 * streak[row])
    fade = np.clip((reach[row] - k) / 0.3, 0, 1)
    rim = np.clip(1 - np.abs(r - 0.985) * R / 3.0, 0, 1) * (1 - k) ** 0.5
    v = np.maximum(body * fade, rim) * inside * (r <= 1.0) * (depth <= 1.0) * (1 - 0.75 * k)
    v = np.round(v * 5) / 5 * 0.85 + v * 0.15
    light = np.clip(0.55 + 0.6 * v, 0, 1)
    return np.stack([light] * 3, -1), np.clip(v * 1.7, 0, 1), (n, n)


def body_parts(src, atlas):
    meta = json.load(open(os.path.join(src, 'parts.json')))
    parts = meta['parts']
    img = {n: load_rgba(os.path.join(src, p['file'])) for n, p in parts.items()}

    def sc(n):
        s = parts[n]['scale']
        return (s, s) if isinstance(s, (int, float)) else tuple(s)

    # Units: thigh + shin (pose.py's 123 + 134 cell px) = the rig's.
    K = (RIG['thigh'] + RIG['shin']) / (POSE['thigh'] + POSE['shin'])
    # The boot: ankle pivot to the lowest painted pixel.
    fa = img['near_foot'][1]
    foot_h = (np.nonzero((fa > 0.5).any(1))[0].max() - parts['near_foot']['pivot'][1]) * sc('near_foot')[1] * K
    ba = img['body'][1]
    body_top = (parts['body']['pivot'][1] - np.nonzero((ba > 0.5).any(1))[0].min()) * sc('body')[1] * K
    out = {'K': K, 'footH': round(foot_h, 4), 'lift': round(foot_h - RIG['sole'], 4), 'height': round(RIG['thigh'] + RIG['shin'] + foot_h + body_top, 4)}
    rel = lambda p: [round(p[0] * K, 4), round(p[1] * K, 4)]
    out['joints'] = {k: rel(POSE[k]) for k in ('hipN', 'hipF', 'coat', 'shoulderN', 'shoulderF')}
    if 'body' in parts:
        # the hood and skull leave the body
        rgb, a = img['body']
        m = Image.new('L', (a.shape[1], a.shape[0]), 0)
        ImageDraw.Draw(m).polygon(HOOD, fill=255)
        m = np.asarray(m, np.float32) / 255
        b = parts['body']
        sx, sy = sc('body')
        hr, ha, up = crest(rgb, a * m)
        img['hood'] = (hr, ha)
        img['body'] = (rgb, a * (1 - m))
        out['joints']['neck'] = rel(((NECK[0] - b['pivot'][0]) * sx, (NECK[1] - b['pivot'][1]) * sy))
        ex, ey = b.pop('eye')
        parts['hood'] = {'pivot': [NECK[0], NECK[1] + up], 'z': 29, 'side': 'center', 'scale': [sx * HOOD_SCALE, sy * HOOD_SCALE], 'eye': [ex, ey + up]}
    for n, p in parts.items():
        if n in ('blade', 'smear'):
            continue
        rgb, a = img[n]
        sx, sy = sc(n)
        f = K * MJM
        r2, a2, (kx, ky) = resample(rgb, a, sx * f, sy * f)
        r2 = grade(r2, a2)
        if n == 'hood':
            r2 = bone(r2, a2, (p['eye'][0] * kx, p['eye'][1] * ky))
        if p['side'] == 'far' and n != 'lining':
            r2 = r2 * np.array(FAR_LIGHT, np.float32)
        piv = (p['pivot'][0] * kx, p['pivot'][1] * ky)
        extra = {'z': p['z'], 'side': p['side']}
        if 'axis' in p:
            extra['axis'] = [round(p['axis'][0] * kx, 2), round(p['axis'][1] * ky, 2)]
        if 'eye' in p:
            extra['eye'] = [round((p['eye'][0] - p['pivot'][0]) * sx * K, 4), round((p['eye'][1] - p['pivot'][1]) * sy * K, 4)]
        atlas.add(n, r2, a2, piv, **extra)
    # Astra's cleaver: turned 180° to point +x. The blade past the guard is stretched to the rig's length (grip to tip:
    # the smear, the reach and the impacts are sized for it); the housing, grip and hooked pommel keep Astra's scale.
    if 'blade' in parts:
        p = parts['blade']
        rgb, a = img['blade']
        cols = np.nonzero((a > 0.5).any(0))[0]
        tip_x = cols.min()
        gx = BLADE_GUARD.get(src_tag(src), 530)
        s_art = p['scale'] * K * MJM
        s_th = s_art * BLADE_THICK
        s_blade = (RIG['blade'] * MJM - (p['pivot'][0] - gx) * s_art) / (gx - tip_x)
        rb, ab, (kbx, kby) = resample(rgb[:, :gx], a[:, :gx], s_blade, s_th)
        rh, ah, (khx, _) = resample(rgb[:, gx:], a[:, gx:], s_art, s_th)
        hh = min(ab.shape[0], ah.shape[0])
        r2 = np.concatenate([rb[:hh], rh[:hh]], 1)
        a2 = np.concatenate([ab[:hh], ah[:hh]], 1)
        piv_x = ab.shape[1] + (p['pivot'][0] - gx) * khx
        piv_y = p['pivot'][1] * kby
        r2, a2 = r2[::-1, ::-1].copy(), a2[::-1, ::-1].copy()
        h, w = a2.shape
        piv = (w - piv_x, h - piv_y)
        base, grgb, ga = split_glow(r2, a2, piv[0] + 0.02 * MJM, red_glow)
        atlas.add('sword', base, a2, piv, z=p['z'], kind='blade')
        atlas.add('swordGlow', *pad_glow(grgb, ga, piv), kind='glow')
        atlas.add('smear', *slash_trail(), kind='smear')
    return out


# The MJ forms: file, grip, tip x, length, glow test, thickness.
def form_glow(kind):
    def f(hue, sat, val):
        if kind == 'maw':
            return smoothstep(0.3, 0.55, sat) * smoothstep(0.3, 0.5, val) * (((hue >= 330) | (hue < 50)).astype(np.float32))
        if kind == 'blood':
            return smoothstep(0.3, 0.55, sat) * smoothstep(0.25, 0.45, val) * (((hue >= 330) | (hue < 25)).astype(np.float32))
        if kind == 'volt':
            cyan = ((hue >= 160) & (hue < 215)).astype(np.float32) * smoothstep(0.25, 0.5, sat) * smoothstep(0.4, 0.6, val)
            return np.maximum(cyan, smoothstep(0.7, 0.9, val) * (sat < 0.3))
        return smoothstep(0.25, 0.5, sat) * smoothstep(0.4, 0.6, val) * (((hue >= 280) | (hue < 14)).astype(np.float32))
    return f


FORMS = [
    ('swordMaw0', 'maw-closed.png', (300, 205), 1900, 1.08, 'maw', 0.85),
    ('swordMaw1', 'maw-opening.png', (300, 180), 1900, 1.08, 'maw', 0.85),
    ('swordMaw2', 'maw-biting.png', (300, 193), 1900, 1.08, 'maw', 0.85),
    ('swordBlood', 'sword-blood.png', (300, 115), 1928, 1.0, 'blood', 1.2),
    ('swordVolt', 'sword-volt.png', (300, 132), 1845, 1.0, 'volt', 1.2),
    ('swordSiren', 'sword-siren.png', (300, 123), 1568, 0.92, 'siren', 1.1),
]


def form_parts(cut, atlas):
    for name, file, grip, tip_x, length, kind, thick in FORMS:
        rgb = np.asarray(Image.open(os.path.join(cut, file)).convert('RGB'), np.float32) / 255
        rgb, a = chroma(rgb)
        s = RIG['blade'] * length * MJM / (tip_x - grip[0])
        r2, a2, (kx, ky) = resample(rgb, a, s, s * thick)
        piv = (grip[0] * kx, grip[1] * ky)
        base, grgb, ga = split_glow(r2, a2, piv[0] + 0.05 * MJM, form_glow(kind))
        atlas.add(name, base, a2, piv, kind='blade')
        atlas.add(name + 'Glow', *pad_glow(grgb, ga, piv), kind='glow')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src', nargs='?', default='v2', help="v2 (default), v1, or an Astra parts folder")
    ap.add_argument('--studies', default=STUDIES)
    ap.add_argument('--mj', default=MJ_CUT)
    ap.add_argument('--quality', type=int, default=88)
    args = ap.parse_args()
    src = {'v2': os.path.join(args.studies, 'astra-v2'), 'v1': os.path.join(args.studies, 'astra-v1-parts')}.get(args.src, args.src)
    atlas = Atlas()
    body = body_parts(src, atlas)
    form_parts(args.mj, atlas)
    img, rects = atlas.pack()
    rgba = (np.concatenate([img[..., :3], img[..., 3:]], -1) * 255 + 0.5).clip(0, 255).astype(np.uint8)
    rgba[rgba[..., 3] == 0, :3] = 0
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, 'hero-mj.webp')
    Image.fromarray(rgba, 'RGBA').save(path, 'WEBP', quality=args.quality, alpha_quality=100, method=6, exact=False)
    meta = {
        'master': MJM,
        'source': os.path.basename(os.path.normpath(src)),
        'rig': RIG,
        **{k: v for k, v in body.items() if k != 'K'},
        'parts': {n: {'rect': list(rects[n]), **{k: v for k, v in p.items() if k not in ('rgb', 'a')}} for n, p in atlas.parts.items()},
    }
    with open(os.path.join(OUT, 'hero-mj.json'), 'w') as fh:
        json.dump(meta, fh, separators=(',', ':'))
    print('atlas', img.shape[1], img.shape[0], os.path.getsize(path), 'bytes from', src)
    print('height', body['height'], 'lift', body['lift'])
    for n, r in rects.items():
        print(' ', n, r)


if __name__ == '__main__':
    main()
