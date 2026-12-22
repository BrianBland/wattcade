# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""RIPCORD v5 hi-res backdrops: the far and mid plates at full resolution, graded into each district's key.

    uv run tools/ripcord-art/hires.py [--src <study>/v4/paint] [--out src/games/ripcord/render/paint/art/hi]
                                      [--preview <dir>]

The painter draws these on the full-resolution canvas UNDER the pixel stage (render/paint/hires.ts), smoothly scaled
to the device: no palette snap, no ordered dither, no checker fades (v5 art brief). So everything a plate needs is
done here, once:
- the layer split: Astra's splits of the rider's Midjourney art (astra/ = mj 01 roofs, mj 04 god, mj 07 market;
  astra2/ = mj 15 maglev, mj 16 foundry, mj 17 heart); the Scrapyard is Astra's own v8 pair (no MJ art), upscaled
  and sharpened; v9/plates = Astra's repaints of the Kennels, the Heart, the Scrapyard and the Foundry's mid layer with
  the paintings' own colours (the first splits were painted in one hue each, so no grade could bring the pops back);
- the grade, per (plate set, district): a hue and value grade, never a quantize. Neutral tones take the district's key
  ramp (a gradient map by value), bright saturated accents (lit windows, neon, signal lamps) keep most of their own
  colour and value so the plate glows like the MJ art, and saturated reds turn to the district's hue (red belongs to
  the hero, blood and danger; only the Heart keeps it). Far plates get atmospheric value compression (lower contrast,
  lighter and cooler, in the district's air); mid plates are darker and calmer so the actor tier reads in front;
- keyed (#00FF00) mid plates get a soft premultiplied alpha edge.
Output: lossy WebP (photo-like plates, quality ~70) and `hi.json` with each plate's size, the dead god's chest, the
colour that continues below it and its saturated-red share (paint.test.ts holds non-Heart plates to ~0).
Originals stay in the gitignored Art Lab study; never commit them.
"""
import argparse
import colorsys  # noqa: F401  (kept for ad-hoc checks)
import json
import os

import numpy as np
from PIL import Image, ImageFilter

from key import chroma, has_chroma, load

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
QUALITY = 70
# Shipped plate height (px): the sources' own 1120 (the Grok scrapyard is upscaled to it). The renderer scales them
# to the device (~1.1x at DPR 1.5, up to ~1.9x for a grown far plate at DPR 2).
H = 1120

# Plate sets: far / mid sources (relative to --src), the god composited onto the far plate (scale, chest x/y 0..1 in
# the plate, haze) and the god's chest in the finished far plate (None: not in view: indoor sets).
V9 = '../../v9/plates/'
SETS = {
    'roofs': {'far': 'astra/roofs-far.png', 'mid': 'astra/roofs-mid.png', 'god': (0.3, 0.22)},
    'maglev': {'far': V9 + 'kennel-far.png', 'mid': V9 + 'kennel-mid.png', 'paste': (0.62, 0.2, 0.3, 0.45), 'behind': (0.2, 0.32), 'god': (0.42, 0.24)},
    'market': {'far': 'astra/market-far.png', 'mid': 'astra/market-mid.png', 'god': None},
    # the dead god's carcass lies in the foundry hall, its ribs being cut for the furnaces (lit from the molten floor)
    'foundry': {'far': 'astra2/foundry-far.png', 'mid': V9 + 'foundry-mid.png', 'paste': (0.36, 0.55, 0.46, 0.62), 'under': '#ff7a28', 'god': (0.55, 0.46)},
    # the Scrapyard (no MJ art yet): the god's skull rising from the horizon is the landmark, so the junk sea is drawn
    # low (midScale) under its jaw. Sources are picked by `pick` from SCRAPYARD (first that exists), so a rider's MJ
    # plate drops in without code changes; see SCRAPYARD.
    'scrapyard': {'pick': 'SCRAPYARD', 'upscale': True, 'midScale': 0.68, 'farScale': 0.74},
    'heart': {'far': V9 + 'heart-far.png', 'mid': V9 + 'heart-mid.png', 'god': None},
}
# The Scrapyard's sources, best first (paths relative to --src, i.e. <study>/v4/paint). To swap in a Midjourney image:
# split it (as Astra split the others) into a full-bleed far layer (sky, the god's skull on the horizon) and a mid
# layer keyed on #00FF00 (the junk sea, solid to the bottom edge), save them as <study>/v6/scrapyard/mj-far.png and
# mj-mid.png, set the skull's centre (x, y as fractions of the far plate) on that row, and run
# `uv run tools/ripcord-art/hires.py --src <study>/v4/paint --only ossuary`. Any size works (under 1120 px tall is
# Lanczos-upscaled and sharpened). Each row: far, mid, the skull's centre in the far plate, a cool-sky tint or None.
SCRAPYARD = [
    # v9: the same scene with the concept art's mix of lights over neutral steel (Astra)
    ('../../v9/plates/scrapyard-far.png', '../../v9/plates/scrapyard-mid.png', (0.385, 0.25), None),
    # v8: Siren turf, neon violet over dead broadcast junk (Astra)
    ('../../v8/scrapyard/far-1.png', '../../v8/scrapyard/mid-2.png', (0.385, 0.25), None),
    ('../../v6/scrapyard/mj-far.png', '../../v6/scrapyard/mj-mid.png', (0.5, 0.36), None),
    # v6: Grok, 1280x720 (its largest 16:9): the skull rising from the horizon over a rust glow, a junk sea with a
    # severed robot hand, magnet cranes and an ember smelter (prompts in the study's README)
    ('../../v6/scrapyard/scrapyard-far-1.png', '../../v6/scrapyard/scrapyard-mid-2.png', (0.4, 0.24), None),
    # v4: Grok's first pass (the v5b fallback)
    ('grok/scrapyard-far.png', 'grok/scrapyard-mid.png', (0.5, 0.36), ('#3c5462', 0.55, 0.5)),
]


def pick(src, spec):
    """A set's sources: its own far/mid, or the first row of its candidate list whose files both exist."""
    if 'pick' not in spec:
        return spec
    for far, mid, god, cool in globals()[spec['pick']]:
        if os.path.exists(os.path.join(src, far)) and os.path.exists(os.path.join(src, mid)):
            out = dict(spec, far=far, mid=mid, god=god)
            if cool:
                out['cool'] = cool
            print(f'  {spec["pick"].lower()}: {far} + {mid}')
            return out
    raise FileNotFoundError(f'no {spec["pick"]} sources under {src}')


# What each district shows (paint/art.ts HOME): the roofs serve the Antenna Roofs and Daybreak.
PAIRS = [
    ('roofs', 'bellyard'),
    ('maglev', 'kennel'),
    ('market', 'market'),
    ('foundry', 'foundry'),
    ('scrapyard', 'ossuary'),
    ('heart', 'cathedral'),
    ('roofs', 'daybreak'),
]

# The grade per depth (v5b, "loosen the grade and haze"). Neutral tones take the district's key (a gradient map by
# value, `mapK`); anything with its own colour keeps it (`keepSat`: warm sky against cyan and magenta neon, lantern
# light against teal), so the key is the plate's dominant tone, never its only one. Far plates are de-hazed
# (`dehaze`: a dark-channel haze estimate, so the fogged MJ splits get their silhouettes back) and keep a lit,
# detailed value range; mid plates sit a step darker so the actor tier reads in front. Depth comes from value and
# silhouette, so the air (`airK`) is a whisper.
FAR = dict(lo=0.03, hi=0.78, gamma=1.0, mapK=0.42, keepSat=0.85, sat=1.08, airK=0.04, dehaze=0.7, local=0.35)
MID = dict(lo=0.012, hi=0.66, gamma=1.08, mapK=0.36, keepSat=0.95, sat=1.1, airK=0.0, dehaze=0.0, local=0.25)
# District keys: the ramp (dark -> light), the air, the hue saturated reds turn to (None keeps red: the Heart only).
# Dominants per the brief: Antenna Roofs teal, Maglev steel-blue/cyan, Night Market magenta, Bone Foundry sodium
# orange, Scrapyard Siren violet, the Heart crimson/violet, Daybreak pale dawn.
KEYS = {
    # Antenna Roofs (MJ 01): black steel in teal rain, the warm smog sky and the cyan, magenta and amber signs kept
    'bellyard': {
        'far': {'ramp': ['#080c0d', '#1a2829', '#344644', '#627470', '#a4b0a4', '#dfe6d8'], 'air': '#6c8c86', 'mapK': 0.24, 'hi': 0.82, 'wash': [('#d8805c', 0.45, 0, 0.5, None, 0.16), ('#d84a78', 0.45, 0.28, 0.5, 0.2, 0.18)]},
        'mid': {'ramp': ['#060809', '#141b1c', '#283130', '#434e4b', '#6e7a72'], 'air': '#1c2a29', 'mapK': 0.22, 'hi': 0.74, 'gamma': 0.96},
        'red': 'warm',
    },
    # Maglev Kennels (MJ 15): blue-grey rain over black steel, cyan signal strips; its red freight light comes up from
    # the streets and out of the open bays
    'kennel': {
        'far': {'ramp': ['#070a10', '#161f2c', '#2e3f50', '#58708a', '#98aec2', '#dbe6ee'], 'air': '#4a6484', 'hi': 0.8, 'sat': 1.08, 'mapK': 0.45, 'dehaze': 0.35, 'gamma': 0.9, 'wash': [('#3f8fb4', 0.4, 0, 0.05, None, 0.3), ('#e84a38', 0.72, 0.72, 0.52, 0.3, 0.2), ('#d04a70', 0.55, 0.2, 0.55, 0.3, 0.18)]},
        'mid': {'ramp': ['#06080c', '#121822', '#242e3a', '#404c5a', '#6a7886'], 'air': '#1a2836', 'mapK': 0.55, 'hi': 0.72, 'gamma': 0.96},
        'red': 'warm',
    },
    # Night Market (MJ 07): v6, its red neon and lanterns back (warm, a step under the hero's red) over dark timber,
    # teal searchlights in the cavern above (the complement), pink neon haze down the street
    'market': {
        'far': {'ramp': ['#06080c', '#101a22', '#1e2e3a', '#384a5a', '#6a7e8c', '#b8c4cc'], 'air': '#24303c', 'mapK': 0.22, 'sat': 1.0, 'hi': 0.78, 'wash': [('#2f9a9c', 0.35, 0, 0.1, None, 0.3), ('#e84a80', 0.7, 0.5, 0.6, 0.34, 0.24), ('#e0583c', 0.5, 0.02, 0.64, 0.24, 0.24)]},
        'mid': {'ramp': ['#0a0607', '#1a1013', '#2f1f24', '#4a363a', '#715a5c'], 'air': '#2a1218', 'mapK': 0.24, 'sat': 1.05, 'hi': 0.72, 'gamma': 1.0},
        'red': 'warm',
    },
    # Bone Foundry (MJ 16): molten orange and red, grey smoke, the teal ceiling lamps and terminals kept
    'foundry': {
        'far': {'ramp': ['#080605', '#1c1613', '#382e29', '#5e524c', '#988a80', '#dcd0c4'], 'air': '#6a5648', 'mapK': 0.4, 'sat': 0.95, 'hi': 0.78, 'wash': [('#4a9a92', 0.4, 0, 0.06, None, 0.25), ('#ff6a2c', 0.55, 0.7, 0.56, 0.4, 0.22)]},
        'mid': {'ramp': ['#070505', '#171210', '#2d2520', '#4c413a', '#7a6c60'], 'air': '#2a201a', 'mapK': 0.3, 'hi': 0.7, 'gamma': 1.0},
        'red': 'warm',
    },
    # Scrapyard (Astra v9, Siren turf): electric violet on the horizon and in the tube lights, a grey storm, and every
    # broadcast's colour among the junk
    'ossuary': {
        'far': {'ramp': ['#07060b', '#16141f', '#2d2a3c', '#524c68', '#8c84a4', '#d6d0e4'], 'air': '#544a7a', 'sat': 1.15, 'hi': 0.84, 'mapK': 0.3, 'dehaze': 0.2, 'gamma': 0.92, 'wash': [('#8a4cff', 0.7, 0, 0.6, None, 0.17), ('#d850c8', 0.55, 0.8, 0.62, 0.24, 0.2), ('#5a6ab0', 0.25, 0, 0.0, None, 0.35)]},
        'mid': {'ramp': ['#060509', '#13111b', '#262333', '#423d54', '#6c667e'], 'air': '#1f1a30', 'mapK': 0.35, 'hi': 0.78, 'sat': 1.12, 'gamma': 0.95},
        'red': 'warm',
    },
    # The Heart (MJ 17): a teal hall, crimson light round the altar (the one district that keeps red), candle and violet
    'cathedral': {
        'far': {'ramp': ['#070809', '#17191d', '#2c3036', '#4c5258', '#7e8688', '#c8d0cc'], 'air': '#3c4448', 'dehaze': 0.2, 'hi': 0.66, 'mapK': 0.2, 'sat': 1.0, 'gamma': 1.0, 'wash': [('#2f8a8c', 0.35, 0, 0.0, None, 0.26), ('#e02a44', 0.8, 0.62, 0.56, 0.22, 0.22), ('#8a2a70', 0.4, 0.12, 0.62, 0.24, 0.2)]},
        'mid': {'ramp': ['#070608', '#171419', '#2d2830', '#4a434e', '#766c78'], 'air': '#241a28', 'mapK': 0.5, 'hi': 0.68, 'gamma': 1.0},
        'red': 'dim',
    },
    # Daybreak: the roofs at a pale smog dawn: lavender above, gold and rose at the horizon
    'daybreak': {
        'far': {'ramp': ['#2c2a38', '#58546a', '#988c98', '#d8bca4', '#fbe0b8', '#fff6e4'], 'air': '#c0b4a4', 'lo': 0.12, 'hi': 0.94, 'dehaze': 0.25, 'mapK': 0.45, 'sat': 1.0, 'airK': 0.1, 'gamma': 0.9, 'wash': [('#8c9ce0', 0.55, 0, 0.0, None, 0.28), ('#ff9a90', 0.5, 0.7, 0.46, 0.4, 0.2), ('#ffc868', 0.5, 0.3, 0.56, 0.5, 0.2)]},
        'mid': {'ramp': ['#1a1a22', '#2f3038', '#4c4d54', '#73716f', '#9c9688'], 'air': '#55525a', 'lo': 0.04, 'hi': 0.72, 'mapK': 0.3, 'airK': 0.08},
        'red': 'warm',
    },
}


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) / 255.0


def luma(c):
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def rgb_to_hsv(c):
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    mx = c.max(-1)
    mn = c.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    safe = np.where(d > 1e-6, d, 1.0)
    h = np.where(mx == r, ((g - b) / safe) % 6, h)
    h = np.where(mx == g, (b - r) / safe + 2, h)
    h = np.where(mx == b, (r - g) / safe + 4, h)
    h = np.where(d > 1e-6, h * 60.0, 0.0)
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0.0)
    return h, s, mx


def hsv_to_rgb(h, s, v):
    h = (h % 360.0) / 60.0
    i = np.floor(h).astype(np.int32) % 6
    f = h - np.floor(h)
    p = v * (1 - s)
    q = v * (1 - s * f)
    t = v * (1 - s * (1 - f))
    r = np.choose(i, [v, q, p, p, t, v])
    g = np.choose(i, [t, v, v, q, p, p])
    b = np.choose(i, [p, p, t, v, v, q])
    return np.stack([r, g, b], -1)


def red_share(c, a=None):
    """Share of (opaque) pixels paint.test.ts would call saturated red: HSV hue within 18 deg of red, saturation
    >= 0.45, value >= 0.3 (the test's rule for the looks' colours)."""
    h, s, v = rgb_to_hsv(c)
    dh = np.minimum(h, 360 - h)
    red = (dh < 18) & (s >= 0.45) & (v >= 0.3)
    if a is not None:
        m = a >= 0.5
        return float(red[m].mean()) if m.any() else 0.0
    return float(red.mean())


def unred(c, to):
    """Only saturated red turns to hue `to` (keeping value and saturation): the hue band paint.test.ts calls red, with
    a soft edge, so magenta and pink neon (MJ's 320-340 deg) and amber (30-45) keep their own colour."""
    h, s, v = rgb_to_hsv(c)
    dh = (h + 180) % 360 - 180  # -180..180, red at 0
    w = (1 - smooth(19, 27, np.abs(dh))) * smooth(0.3, 0.45, s) * smooth(0.12, 0.28, v)
    diff = (to - h + 540) % 360 - 180
    h2 = h + w * diff
    return hsv_to_rgb(h2, s, v)


# v6 red policy (the rider: "pops of color like red would also really help"): backdrops carry warm reds again
# (lanterns, molten metal, signs, embers), but bright saturated pure red stays the hero's, blood's and danger's. The
# hero's reds (lining #c81c32/#f2404e, eyes #ff2a1a) sit at hue 345..9 deg, saturation >= 0.6, value
# >= 0.74 (`HERO_RED`, the rule paint.test.ts holds every plate but the Heart to). `warm_red` keeps a plate's reds
# a step warmer (hue nudged up to WARM_SHIFT toward vermilion and ember) and a step darker (whatever is still in the
# hero's hue band has its value compressed under HERO_V), so the hero's red still pops over them.
HERO_RED = (345.0, 9.0, 0.6, 0.74)
WARM_SHIFT = 3.0
HERO_V = 0.68


def hero_red_mask(c, a=None):
    h, s, v = rgb_to_hsv(c)
    lo, hi, smin, vmin = HERO_RED
    m = ((h >= lo) | (h <= hi)) & (s >= smin) & (v >= vmin)
    return m if a is None else m & (a >= 0.5)


def hero_red_share(c, a=None):
    m = hero_red_mask(c, a)
    if a is not None:
        sel = a >= 0.5
        return float(m[sel].mean()) if sel.any() else 0.0
    return float(m.mean())


def warm_red(c, shift=None):
    """Backdrop reds a step warmer and darker than the hero's (see HERO_RED). Magenta, pink (< 335 deg) and amber
    (> 22 deg) are untouched; the band between turns toward vermilion, and what stays in the hero's band dims."""
    h, s, v = rgb_to_hsv(c)
    dh = (h + 180) % 360 - 180  # -180..180, red at 0
    sw = smooth(0.25, 0.45, s)
    # the warm nudge: full from -20 to +6 deg, fading out by -28 and +20
    w = (smooth(-28, -20, dh) * (1 - smooth(6, 20, dh))) * sw
    h2 = (h + (WARM_SHIFT if shift is None else shift) * w) % 360
    dh2 = (h2 + 180) % 360 - 180
    # still in the hero's band (soft edge): compress the value over HERO_V
    band = smooth(-19, -14, dh2) * (1 - smooth(8, 12, dh2)) * smooth(0.5, 0.6, s)
    v2 = np.where(v > HERO_V, HERO_V + (v - HERO_V) * 0.15, v)
    v3 = v * (1 - band) + v2 * band
    return hsv_to_rgb(h2, s, v3)


def box(a, r):
    """Box blur of a 2-D array with radius r (separable cumulative sums; edges clamp)."""
    if r < 1:
        return a
    out = a
    for ax in (0, 1):
        n = out.shape[ax]
        pad = [(0, 0), (0, 0)]
        pad[ax] = (r + 1, r)
        cs = np.cumsum(np.pad(out, pad, mode='edge'), axis=ax)
        hi = np.take(cs, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax)
        lo = np.take(cs, np.arange(0, n), axis=ax)
        out = (hi - lo) / (2 * r + 1)
    return out


def dehaze(c, k, a=None):
    """Lift the MJ splits' fog (dark-channel prior): the haze colour is the brightest low-detail sky, the transmission
    comes from a local min of the dark channel; k (0..1) is how much of the fog to take out. Sky stays sky (t is
    floored), silhouettes and lit windows come back."""
    if k <= 0:
        return c
    dark = c.min(-1)
    # local min ~ erode: a cheap stand-in with a small box of the dark channel, biased low
    loc = np.minimum(dark, box(dark, 6))
    m = loc if a is None else np.where(a >= 0.5, loc, np.nan)
    thr = np.nanpercentile(m, 99.5)
    sel = (loc >= thr) if a is None else ((loc >= thr) & (a >= 0.5))
    A = c[sel].mean(0) if sel.any() else c.reshape(-1, 3).mean(0)
    A = np.maximum(A, 0.2)
    t = 1 - k * box(loc / A.max(), 12)
    t = np.clip(t, 0.45, 1)
    # on luma, then the pixel scaled to it: a per-channel lift clips dark silhouettes in a warm haze to pure blue
    Y, Ay = luma(c), float(luma(A))
    Yj = np.clip((Y - Ay) / t + Ay, 0, 1)
    out = c * (Yj / np.maximum(Y, 1e-4))[..., None]
    # take the haze's tint out of what was fogged, in proportion to the fog lifted
    out = out - (A - Ay)[None, None, :] * (1 - t)[..., None] * 0.25
    return np.clip(out, 0, 1)


def local_contrast(c, k, r=28):
    """Large-radius unsharp mask on luma (local contrast: silhouettes separate from what is behind them)."""
    if k <= 0:
        return c
    Y = luma(c)
    d = Y - box(Y, r)
    return np.clip(c + (k * d)[..., None], 0, 1)


def levels(c, a=None, lo_p=0.6, hi_p=99.7):
    """Stretch the plate's own black and white points (MJ splits come out milky)."""
    Y = luma(c)
    v = Y[a >= 0.5] if a is not None else Y
    lo, hi = np.percentile(v, lo_p), np.percentile(v, hi_p)
    return np.clip((c - lo) / max(1e-3, hi - lo), 0, 1)


def ramp_at(ramp, t):
    stops = np.stack([hexrgb(h) for h in ramp])
    x = np.clip(t, 0, 1) * (len(ramp) - 1)
    i = np.minimum(len(ramp) - 2, np.floor(x).astype(np.int32))
    k = (x - i)[..., None]
    return stops[i] * (1 - k) + stops[i + 1] * k


def redden(c, policy):
    """A district's red policy: 'warm' (v6, warm_red), 'dim' (the Heart: the value step only), a hue (v5: every saturated red turned to it) or None (as
    painted: the Heart)."""
    if policy is None:
        return c
    if policy == 'warm':
        return warm_red(c)
    if policy == 'dim':
        # the Heart keeps its crimson hue, a step darker than the hero's
        return warm_red(c, 0.0)
    return unred(c, policy)


def wash(c, glows):
    """Light in the air: the concept paintings' haze is never one colour (teal above, the street's red or magenta coming
    up through the rain below). Each glow is (colour, strength, x, y, rx, ry) in plate fractions (x wraps, as the plate
    loops; rx None: the whole width). It lights the fog by how much fog there is, so silhouettes stay dark in front."""
    if not glows:
        return c
    hh, ww = c.shape[:2]
    yy = np.linspace(0, 1, hh, dtype=np.float32)[:, None]
    xx = np.linspace(0, 1, ww, dtype=np.float32)[None, :]
    fog = smooth(0.06, 0.36, box(luma(c), 5))
    for col, k, x, y, rx, ry in glows:
        d = ((yy - y) / ry) ** 2
        if rx:
            dx = np.abs(xx - x)
            d = d + (np.minimum(dx, 1 - dx) / rx) ** 2
        w = (k * np.exp(-d) * (0.18 + 0.82 * fog))[..., None]
        lit = hexrgb(col) * (0.25 + 0.95 * luma(c))[..., None] / max(0.25, float(luma(hexrgb(col))) ** 0.5)
        c = c * (1 - w) + np.clip(lit, 0, 1) * w
    return np.clip(c, 0, 1)


def grade(c, layer, district, a=None):
    spec = dict(FAR if layer == 'far' else MID)
    key = KEYS[district]
    spec.update({k: v for k, v in key[layer].items() if k not in ('ramp', 'air')})
    ramp, air = key[layer]['ramp'], hexrgb(key[layer]['air'])
    c = dehaze(c, spec['dehaze'], a)
    c = levels(c, a)
    c = local_contrast(c, spec['local'])
    c = redden(c, key['red'])
    # near-black has no hue worth keeping (the de-haze leaves blue and red specks there, and `lo` would light them up)
    Y = luma(c)[..., None]
    c = Y + (c - Y) * smooth(0.03, 0.16, c.max(-1))[..., None]
    Y = luma(c)
    mx, mn = c.max(-1), c.min(-1)
    chroma_ = mx - mn
    # own colour: anything saturated (warm sky, neon, lamps, molten metal), more so when it is bright
    own = smooth(0.07, 0.28, chroma_) * (0.55 + 0.45 * smooth(0.15, 0.55, mx))
    own = (own * spec['keepSat'])[..., None]
    t = np.clip(Y, 0, 1) ** spec['gamma']
    Yc = spec['lo'] + (spec['hi'] - spec['lo']) * t
    # neutrals: the key ramp at their value (a gradient map), blended over the painted colour
    tint = ramp_at(ramp, t)
    tint = tint * (Yc / np.maximum(luma(tint), 1e-4))[..., None]
    kept = c * (Yc / np.maximum(Y, 1e-4))[..., None]
    neutral = kept * (1 - spec['mapK']) + tint * spec['mapK']
    # coloured pixels keep their colour; bright ones keep their value too (the MJ glow), dim ones take the layer's
    glow = (smooth(0.45, 0.85, mx) * spec.get('glow', 1.0))[..., None]
    col = kept * (1 - glow) + c * glow
    out = neutral * (1 - own) + col * own
    # a touch of the key in the shadows of coloured pixels too (they sit in the same light)
    out = out * (1 - 0.12 * own) + tint * (0.12 * own)
    L = luma(out)[..., None]
    out = L + (out - L) * spec['sat']
    out = out * (1 - spec['airK']) + air * spec['airK']
    out = wash(np.clip(out, 0, 1), spec.get('wash'))
    out = redden(out, key['red'])
    return np.clip(out, 0, 1)


def upscale(rgb, h):
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8))
    w = round(im.width * h / im.height)
    im = im.resize((w, h), Image.LANCZOS).filter(ImageFilter.UnsharpMask(radius=1.6, percent=60, threshold=2))
    return np.asarray(im, dtype=np.float32) / 255.0


def far_source(src, spec):
    rgb = load(os.path.join(src, spec['far']))
    if spec.get('upscale') and rgb.shape[0] < H:
        rgb = upscale(rgb, H)
    if 'cool' in spec:
        # a cool sky over a warm horizon: the upper plate takes a slate tint, fading out by `reach` of its height
        col, k, reach = spec['cool']
        yy = np.linspace(0, 1, rgb.shape[0])[:, None, None]
        w = k * (1 - smooth(0.0, reach, yy))
        L = luma(rgb)[..., None]
        tint = hexrgb(col) * (L / max(1e-3, float(luma(hexrgb(col)))))
        rgb = np.clip(rgb * (1 - w) + np.clip(tint, 0, 1) * w, 0, 1)
    if 'paste' in spec:
        # the dead god (mj 04) over the far city, hazed into its air so he sits behind the skyline's glow
        scale, gx, gy, haze = spec['paste']
        god = load(os.path.join(src, 'astra/god.png'))
        crgb, a = chroma(god)
        gh, gw = round(god.shape[0] * scale * 1.6), round(god.shape[1] * scale * 1.6)
        pm = np.concatenate([crgb * a[..., None], a[..., None]], -1)
        chans = [np.asarray(Image.fromarray(pm[..., k].astype(np.float32), 'F').resize((gw, gh), Image.LANCZOS)) for k in range(4)]
        pm = np.clip(np.stack(chans, -1), 0, 1)
        # the god's own chest sits about (0.62, 0.38) of its sheet: put it at (gx, gy) of the plate
        ox, oy = round(gx * rgb.shape[1] - 0.62 * gw), round(gy * rgb.shape[0] - 0.38 * gh)
        # the air at the god's height (the hall's smoke for the foundry, the sky for the maglev city)
        sky = rgb[max(0, round((gy - 0.2) * rgb.shape[0])): round((gy + 0.1) * rgb.shape[0])].reshape(-1, 3).mean(0) if 'under' in spec else rgb[: rgb.shape[0] // 3].reshape(-1, 3).mean(0)
        y0, y1 = max(0, oy), min(rgb.shape[0], oy + gh)
        x0, x1 = max(0, ox), min(rgb.shape[1], ox + gw)
        p = pm[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
        al = p[..., 3:4] * 0.92
        if 'behind' in spec:
            # he lies behind the city: only its lit air shows him, the silhouettes stand in front
            Yb = box(luma(rgb), 2)[y0:y1, x0:x1, None]
            al = al * smooth(*spec['behind'], Yb)
        col = p[..., :3] / np.maximum(p[..., 3:4], 1e-4)
        col = col * (1 - haze) + sky * haze
        if 'under' in spec:
            # furnace light from below: the carcass's lower half takes the floor's glow
            yy = np.linspace(0, 1, gh)[y0 - oy:y1 - oy, None, None]
            col = col + hexrgb(spec['under']) * smooth(0.35, 1.0, yy) * 0.35 * (0.3 + col)
        rgb[y0:y1, x0:x1] = rgb[y0:y1, x0:x1] * (1 - al) + col * al
    return rgb


def mid_source(src, spec):
    rgb = load(os.path.join(src, spec['mid']))
    if spec.get('upscale') and rgb.shape[0] < H:
        rgb = upscale(rgb, H)
    if not has_chroma(rgb):
        return rgb, None
    crgb, a = chroma(rgb)
    # soft but tight edge: no green fringe, no lone speckles from the key
    a = smooth(0.25, 0.75, a)
    return crgb, a


def save(path, rgb, a=None):
    arr = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    if a is not None:
        al = (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)
        arr = np.concatenate([arr, al[..., None]], -1)
        arr[al == 0, :3] = 0
        Image.fromarray(arr, 'RGBA').save(path, 'WEBP', quality=QUALITY, method=6, alpha_quality=80, exact=False)
    else:
        Image.fromarray(arr, 'RGB').save(path, 'WEBP', quality=QUALITY, method=6)
    return os.path.getsize(path)


def red_mask(c, a=None):
    h, s, v = rgb_to_hsv(c)
    dh = np.minimum(h, 360 - h)
    m = (dh < 18) & (s >= 0.45) & (v >= 0.3)
    return m if a is None else m & (a >= 0.5)


def save_unred(path, rgb, a, policy, tries=4):
    """Save, then fix what the lossy file turns into the hero's red: WebP's chroma subsampling averages neighbours, so
    an ember lamp beside a magenta sign can come back pure red at their seam. Pixels the decoded file shows in the
    hero's red (and their neighbours) are darkened a step in the source and the file saved again."""
    size = save(path, rgb, a)
    if policy is None:
        return size, rgb
    rgb = rgb.copy()
    for _ in range(tries):
        im = np.asarray(Image.open(path).convert('RGBA' if a is not None else 'RGB'), dtype=np.float32) / 255
        m = hero_red_mask(im[..., :3], im[..., 3] if a is not None else None)
        if m.mean() < 0.0003:
            break
        grow = box(m.astype(np.float32), 1) > 0
        rgb = np.where(grow[..., None], rgb * 0.84, rgb)
        size = save(path, rgb, a)
    return size, rgb


def hexof(c):
    return '#%02x%02x%02x' % tuple(int(round(float(v) * 255)) for v in np.clip(c, 0, 1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default=os.path.join(ROOT, 'dev/art-lab/studies/ripcord/v4/paint'))
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art/hi'))
    ap.add_argument('--preview', default=None, help='also write a PNG per plate and a far+mid composite here')
    ap.add_argument('--only', default=None, help='comma list of districts')
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    only = set(o.only.split(',')) if o.only else None
    manifest = {'h': H, 'plates': {}}
    mpath = os.path.join(o.out, 'hi.json')
    if only and os.path.exists(mpath):
        with open(mpath) as f:
            manifest = json.load(f)
    total = 0
    cache = {}
    for name, district in PAIRS:
        if only and district not in only:
            continue
        spec = pick(o.src, SETS[name])
        if name not in cache:
            cache[name] = (far_source(o.src, spec), mid_source(o.src, spec))
        far_rgb, (mid_rgb, mid_a) = cache[name]
        far = grade(far_rgb, 'far', district)
        mid = grade(mid_rgb, 'mid', district, mid_a)
        fkey, mkey = f'far-{name}-{district}', f'mid-{name}-{district}'
        fs, far = save_unred(os.path.join(o.out, fkey + '.webp'), far, None, KEYS[district]['red'])
        ms, mid = save_unred(os.path.join(o.out, mkey + '.webp'), mid, mid_a, KEYS[district]['red'])
        total += fs + ms
        # the red share is measured on the shipped (lossy, chroma-subsampled) files: WebP drifts hues near the line
        fs_rgb = np.asarray(Image.open(os.path.join(o.out, fkey + '.webp')).convert('RGB'), dtype=np.float32) / 255
        ms_im = np.asarray(Image.open(os.path.join(o.out, mkey + '.webp')).convert('RGBA'), dtype=np.float32) / 255
        meta_f = {'w': far.shape[1], 'h': far.shape[0], 'god': spec['god'], 'scale': spec.get('farScale', 1), 'horizon': hexof(far[-6:].reshape(-1, 3).mean(0)), 'red': round(red_share(fs_rgb), 5), 'hero': round(hero_red_share(fs_rgb), 5), 'bytes': fs}
        meta_m = {'w': mid.shape[1], 'h': mid.shape[0], 'keyed': mid_a is not None, 'scale': spec.get('midScale', 1), 'red': round(red_share(ms_im[..., :3], ms_im[..., 3] if mid_a is not None else None), 5), 'hero': round(hero_red_share(ms_im[..., :3], ms_im[..., 3] if mid_a is not None else None), 5), 'bytes': ms}
        if mid_a is not None:
            rows = np.where((mid_a >= 0.5).any(1))[0]
            meta_m['top'] = int(rows[0]) if len(rows) else 0
            # the topmost row from which every row down is fully opaque (the renderer skips the far plate under it)
            full = (ms_im[..., 3] >= 0.999).all(1)
            r = len(full)
            while r > 0 and full[r - 1]:
                r -= 1
            meta_m['solid'] = int(r)
            foot = mid_a[-24:] >= 0.5
            meta_m['base'] = hexof(mid[-24:][foot].mean(0) if foot.any() else mid[-24:].reshape(-1, 3).mean(0))
        else:
            meta_m['base'] = hexof(mid[-6:].reshape(-1, 3).mean(0))
        manifest['plates'][fkey] = meta_f
        manifest['plates'][mkey] = meta_m
        print(f'  {district:9s} far {fs / 1024:5.0f} KiB red {meta_f["red"]:.4f} hero {meta_f["hero"]:.4f}   mid {ms / 1024:5.0f} KiB red {meta_m["red"]:.4f} hero {meta_m["hero"]:.4f}')
        if o.preview:
            os.makedirs(o.preview, exist_ok=True)
            comp = far.copy()
            if mid_a is not None:
                # mid plate over the lower part of the far plate, as the painter stacks them (roughly)
                mh = round(H * 0.82)
                mw = round(mid.shape[1] * mh / mid.shape[0])
                mi = np.asarray(Image.fromarray((np.concatenate([mid, mid_a[..., None]], -1) * 255).astype(np.uint8), 'RGBA').resize((mw, mh), Image.LANCZOS), dtype=np.float32) / 255
                y0 = H - mh + round(H * 0.12)
                sub = mi[: H - y0, : comp.shape[1]]
                al = sub[..., 3:4]
                comp[y0:y0 + sub.shape[0], : sub.shape[1]] = comp[y0:y0 + sub.shape[0], : sub.shape[1]] * (1 - al) + sub[..., :3] * al
            Image.fromarray((comp * 255).astype(np.uint8)).save(os.path.join(o.preview, f'{district}.jpg'), quality=88)
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=1)
    allb = sum(p['bytes'] for p in manifest['plates'].values())
    print(f'hi-res plates: {allb / 1024:.0f} KiB in {o.out} (this run {total / 1024:.0f} KiB)')


if __name__ == '__main__':
    main()
