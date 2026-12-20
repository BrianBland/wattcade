# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD canon hero atlas (Blade, v4): the hooded skull-mask executioner with the segmented cleaver.

    uv run tools/ripcord-art/hero.py <mj/cut dir>   # hero-front.png, hero-idle.png, maw-*.png, sword-*.png

Writes src/games/ripcord/render/rig/art/hero.png + hero.json: every part at MASTER px per world unit with its pivots,
a material per colour (`ramps`) and one shared palette. The Midjourney cutouts (dev/art-lab/studies/ripcord/mj/cut,
gitignored) are reference art and never committed.

- The body parts are painted here, shape by shape, from the canon sheets (02, 11): a hood over a bone skull mask with
  glowing red eyes, a tattered black coat with a crimson lining, sleeves ending in red skeletal hands, skeletal cyber
  legs with red joints and claw feet. At the stage's 45-55 art px per hero the cutouts' own limbs and heads posterise
  into noise (glow smears, sleeves fused to the coat), so the silhouettes are drawn clean and only the coat's surface
  is taken from the cutouts (its folds and tatters, `coat_texture`).
- The swords are keyed from the cutouts: the canon cleaver (hero-front, rotated level), the Maw jaws in three states
  (12: closed, opening, biting), the Blood saw, the Volt lance and the Siren hammer (03). Their emissive parts go to
  the `glow` ramp, a marker the runtime recolours in the hand's soul colours (bare steel when nothing glows); hazard
  orange stays orange.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, os.path.dirname(__file__))
from key import chroma  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'rig', 'art')
MASTER = 224.0
# Supersampling for painted shapes (coverage → soft alpha the runtime box filter and alpha cut turn into hard edges).
SS = 4
# Rig lengths in hero heights (render/rig/heroPose.ts RIG must agree: test/heroArt.test.ts).
RIG = {'thigh': 0.225, 'shin': 0.245, 'sole': 0.03, 'upper': 0.2, 'fore': 0.2, 'torso': 0.23, 'blade': 1.452, 'pommel': 0.141}
# The head drawn larger than life: at 2-3 m on an iPad the skull mask and its eyes are the read.
HEAD = 1.14
# Runtime u the cel bands are sized for (art px per unit).
PALETTE_U = 100.0

INK = '#120c18'
# Cel ramps, dark to light, one per material; the ramps plus ink are the whole palette. Value structure: the bone mask
# is the brightest thing on him, then the eyes; the coat is near-black with a crimson lining; red belongs to him (the
# lining, the joints, the eyes); hazard orange and the soul glow belong to the sword.
RAMPS = {
    'bone': ['#8a7a72', '#d2c6b6', '#f2eadc', '#fffcf4'],
    'coat': ['#100b0e', '#22191c', '#382b2d', '#594844'],
    'lining': ['#4a0612', '#8a1022', '#c81c32', '#f2404e'],
    'iron': ['#0d0d12', '#1d1c23', '#33313a', '#4f4c56'],
    'steel': ['#2a2831', '#4a4752', '#79747e', '#bab4b9'],
    'hazard': ['#5c2608', '#a64a0c', '#f07c14', '#ffb54a'],
    # Marker ramp (saturated green appears nowhere else): the runtime paints these pixels in the soul glow, or steel.
    'glow': ['#0c4016', '#1e7e2e', '#40c656', '#aaffb6'],
    'eye': ['#a00e18', '#ff2a1a', '#ff8c48', '#ffe4a2'],
}
MATS = list(RAMPS)
M = {m: i for i, m in enumerate(MATS)}


def hexrgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32) / 255


# ---------------------------------------------------------------- painted parts
class Paint:
    """A part canvas in world units (y down) at MASTER px per unit: shapes write a material and a cel band where they
    cover more than half a master pixel, and the union of their coverage is the alpha."""

    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0 = x0, y0
        self.w = int(math.ceil((x1 - x0) * MASTER)) + 4
        self.h = int(math.ceil((y1 - y0) * MASTER)) + 4
        self.a = np.zeros((self.h, self.w), np.float32)
        self.mat = np.zeros((self.h, self.w), np.int32)
        self.band = np.zeros((self.h, self.w), np.int32)
        ys, xs = np.mgrid[0:self.h, 0:self.w]
        self.X = (xs + 0.5 - 2) / MASTER + x0
        self.Y = (ys + 0.5 - 2) / MASTER + y0

    def px(self, x, y):
        return ((x - self.x0) * MASTER + 2) * SS, ((y - self.y0) * MASTER + 2) * SS

    def _cover(self, draw):
        im = Image.new('L', (self.w * SS, self.h * SS), 0)
        draw(ImageDraw.Draw(im))
        cov = np.asarray(im.resize((self.w, self.h), Image.BOX), np.float32) / 255
        return cov

    def _put(self, cov, mat, band):
        m = cov > 0.5
        self.a = np.maximum(self.a, cov)
        self.mat[m] = M[mat]
        b = band(self.X, self.Y) if callable(band) else np.full(cov.shape, band)
        self.band[m] = np.clip(np.asarray(b, np.int32), 0, 3)[m] if np.ndim(b) else band

    def poly(self, pts, mat, band):
        self._put(self._cover(lambda d: d.polygon([self.px(x, y) for x, y in pts], fill=255)), mat, band)

    def ellipse(self, cx, cy, rx, ry, mat, band):
        x0, y0 = self.px(cx - rx, cy - ry)
        x1, y1 = self.px(cx + rx, cy + ry)
        self._put(self._cover(lambda d: d.ellipse([x0, y0, x1, y1], fill=255)), mat, band)

    def line(self, pts, width, mat, band):
        w = max(1, int(round(width * MASTER * SS)))
        def draw(d):
            d.line([self.px(x, y) for x, y in pts], fill=255, width=w, joint='curve')
            for x, y in pts:
                cx, cy = self.px(x, y)
                d.ellipse([cx - w / 2, cy - w / 2, cx + w / 2, cy + w / 2], fill=255)
        self._put(self._cover(draw), mat, band)

    def pivot(self, x, y):
        return [round((x - self.x0) * MASTER + 2, 2), round((y - self.y0) * MASTER + 2, 2)]

    def part(self, pivots):
        return {'mat': self.mat.copy(), 'band': self.band.copy(), 'a': self.a.copy(), 'pivots': {k: self.pivot(*v) for k, v in pivots.items()}}


def shade(lx=-0.6, ly=-0.8, base=1.5, k=6.0, cx=0.0, cy=0.0, tex=None, tk=0.0):
    """A band field lit from (lx, ly): +k per unit toward the light, plus an optional texture (zero-mean, unit spread)."""
    def f(X, Y):
        v = base + k * (-(X - cx) * lx - (Y - cy) * ly)
        if tex is not None:
            v = v + tk * tex(X, Y)
        return np.floor(v)
    return f


def coat_texture(src):
    """Zero-mean luminance of the idle sheet's front coat panel (folds, seams, tatters), tiled over unit space."""
    rgb, a = chroma(np.asarray(Image.open(os.path.join(src, 'hero-idle.png')).convert('RGB'), np.float32) / 255)
    patch = rgb[260:540, 350:435]
    lum = 0.3 * patch[..., 0] + 0.55 * patch[..., 1] + 0.15 * patch[..., 2]
    lum = ndimage.gaussian_filter(lum, 2.0)
    lum = (lum - lum.mean()) / max(1e-4, lum.std())
    h, w = lum.shape
    per = 500.0  # source px per hero height

    def tex(X, Y):
        xi = (np.floor(X * per).astype(int) % w)
        yi = (np.floor(Y * per).astype(int) % h)
        return lum[yi, xi]
    return tex


def paint_body(src):
    """v6: the canon at ~2x the art pixels (the fine sprite layer draws him ~100 art px tall): a peaked, ragged hood
    with a crimson rim round a bone skull (brow, sockets with glowing red eyes, nasal notch, a row of teeth), a
    charcoal greatcoat with a high collar, crimson lapel and lining, brass buttons, a harness and a hazard buckle,
    sleeves ending in red skeletal hands, red skeletal cyber legs with iron pistons and claw feet (MJ 02/11)."""
    tex = coat_texture(src)
    parts = {}

    # Head: pivot at the neck, facing +x.
    K = HEAD
    p = Paint(-0.17 * K, -0.33 * K, 0.15 * K, 0.07 * K)
    S = lambda pts: [(x * K, y * K) for x, y in pts]
    hood = [(-0.112, 0.05), (-0.132, 0.0), (-0.148, -0.06), (-0.156, -0.13), (-0.142, -0.2), (-0.11, -0.255),
            (-0.07, -0.29), (-0.035, -0.318), (-0.012, -0.31), (0.02, -0.29), (0.06, -0.262), (0.092, -0.22),
            (0.114, -0.165), (0.124, -0.1), (0.118, -0.03), (0.098, 0.02), (0.06, 0.05), (0.0, 0.058)]
    p.poly(S(hood), 'coat', shade(base=2.0, k=7 / K, cy=-0.13 * K, tex=tex, tk=0.28))
    # ragged drape at the back of the hood and a seam over the crown
    for x0, y0, x1, y1 in ((-0.148, -0.02, -0.17, 0.04), (-0.14, 0.02, -0.15, 0.07), (-0.12, 0.04, -0.118, 0.075)):
        p.poly(S([(x0, y0 - 0.03), (x0 + 0.02, y0), (x1, y1)]), 'coat', 1)
    p.line(S([(-0.03, -0.31), (-0.08, -0.22), (-0.11, -0.12), (-0.11, -0.02)]), 0.006 * K, 'coat', 0)
    p.line(S([(-0.012, -0.305), (0.05, -0.262), (0.09, -0.21)]), 0.007 * K, 'coat', 3)
    # crimson rim round the opening, then the shadowed hollow
    p.ellipse(0.052 * K, -0.118 * K, 0.072 * K, 0.104 * K, 'lining', shade(base=2.4, k=10 / K, cx=0.05 * K, cy=-0.118 * K))
    p.ellipse(0.058 * K, -0.114 * K, 0.06 * K, 0.092 * K, 'coat', 0)
    # skull: cranium, brow ridge, cheekbones, upper jaw with a row of teeth, the lower jaw in shadow
    p.ellipse(0.06 * K, -0.132 * K, 0.052 * K, 0.054 * K, 'bone', shade(base=2.6, k=11 / K, cx=0.06 * K, cy=-0.14 * K))
    p.poly(S([(0.016, -0.118), (0.106, -0.118), (0.1, -0.07), (0.078, -0.054), (0.04, -0.054), (0.022, -0.07)]), 'bone', shade(base=2.0, k=9 / K, cx=0.06 * K, cy=-0.09 * K))
    p.poly(S([(0.03, -0.062), (0.094, -0.062), (0.088, -0.034), (0.07, -0.026), (0.046, -0.026), (0.034, -0.036)]), 'bone', 1)
    p.line(S([(0.028, -0.062), (0.096, -0.062)]), 0.006 * K, 'coat', 0)
    for x in (0.04, 0.051, 0.062, 0.073, 0.084):
        p.line(S([(x, -0.072), (x, -0.052)]), 0.004 * K, 'coat', 0)
    p.line(S([(0.022, -0.152), (0.104, -0.152)]), 0.005 * K, 'bone', 3)
    p.poly(S([(0.063, -0.104), (0.072, -0.084), (0.055, -0.084)]), 'coat', 0)
    p.line(S([(0.034, -0.168), (0.052, -0.176)]), 0.004 * K, 'bone', 1)
    # sockets glowing red, a hot core; the far eye a touch smaller and lower
    p.ellipse(0.084 * K, -0.128 * K, 0.026 * K, 0.022 * K, 'coat', 0)
    p.ellipse(0.085 * K, -0.128 * K, 0.019 * K, 0.016 * K, 'eye', 1)
    p.ellipse(0.087 * K, -0.129 * K, 0.009 * K, 0.008 * K, 'eye', 3)
    p.ellipse(0.04 * K, -0.125 * K, 0.021 * K, 0.019 * K, 'coat', 0)
    p.ellipse(0.042 * K, -0.125 * K, 0.015 * K, 0.013 * K, 'eye', 1)
    p.ellipse(0.044 * K, -0.126 * K, 0.007 * K, 0.006 * K, 'eye', 2)
    parts['hood'] = p.part({'neck': (0.0, 0.0), 'tip': (-0.035 * K, -0.31 * K)})

    # Torso (coat from the hip to a high collar): pivot at the hip, the neck above it.
    t = RIG['torso']
    p = Paint(-0.14, -t - 0.08, 0.14, 0.11)
    coat = [(-0.094, 0.1), (-0.104, -0.02), (-0.112, -0.12), (-0.106, -0.2), (-0.08, -t - 0.03), (-0.04, -t - 0.06),
            (0.0, -t - 0.07), (0.04, -t - 0.045), (0.08, -t + 0.0), (0.104, -t + 0.06), (0.104, -0.1), (0.094, 0.0), (0.1, 0.1)]
    p.poly(coat, 'coat', shade(base=1.8, k=6, cy=-0.1, tex=tex, tk=0.28))
    # popped collar at the back of the neck (lining inside)
    p.poly([(-0.07, -t - 0.02), (-0.05, -t - 0.075), (-0.01, -t - 0.08), (0.0, -t - 0.04)], 'lining', 1)
    p.poly([(-0.06, -t - 0.01), (-0.04, -t - 0.07), (-0.02, -t - 0.07), (-0.02, -t - 0.02)], 'coat', 2)
    # the open front: grey shirt, a red sash across it, harness straps with steel buckles
    p.poly([(0.026, -t + 0.0), (0.074, -t + 0.025), (0.088, -0.08), (0.076, 0.03), (0.036, 0.042)], 'steel', shade(base=0.9, k=5, cx=0.05, cy=-0.1))
    p.line([(0.032, -t + 0.02), (0.08, -0.12)], 0.016, 'lining', 2)
    p.line([(0.036, -0.15), (0.084, -0.09)], 0.01, 'lining', 1)
    for y0 in (-0.17, -0.1):
        p.line([(0.03, y0), (0.084, y0 - 0.03)], 0.012, 'iron', 2)
        p.ellipse(0.06, y0 - 0.016, 0.008, 0.007, 'steel', 3)
    # crimson lapel down the opening
    p.line([(0.028, -t - 0.01), (0.03, 0.06)], 0.02, 'lining', shade(base=2.5, k=5))
    p.poly([(-0.02, -t - 0.05), (0.034, -t - 0.03), (0.032, -t + 0.04)], 'lining', 2)
    # belt with a hazard buckle and a pouch
    p.line([(-0.104, 0.004), (0.094, 0.004)], 0.03, 'iron', 1)
    p.line([(-0.104, -0.008), (0.094, -0.008)], 0.005, 'iron', 3)
    p.poly([(0.05, -0.012), (0.074, -0.012), (0.074, 0.02), (0.05, 0.02)], 'hazard', 2)
    p.poly([(0.056, -0.006), (0.068, -0.006), (0.068, 0.014), (0.056, 0.014)], 'hazard', 0)
    p.poly([(-0.07, 0.012), (-0.034, 0.012), (-0.036, 0.05), (-0.068, 0.05)], 'iron', 2)
    # brass buttons (two rows) and a breast-pocket flap
    for x0, y0 in ((0.0, -0.17), (0.002, -0.11), (0.004, -0.05), (-0.05, -0.17), (-0.05, -0.11)):
        p.ellipse(x0, y0, 0.009, 0.009, 'hazard', 3)
        p.ellipse(x0 + 0.002, y0 + 0.002, 0.004, 0.004, 'hazard', 1)
    p.poly([(-0.08, -0.2), (-0.03, -0.2), (-0.034, -0.18), (-0.078, -0.18)], 'coat', 3)
    p.line([(-0.09, -0.06), (-0.086, 0.09)], 0.006, 'coat', 0)
    parts['torso'] = p.part({'neck': (0.0, -t), 'hip': (0.0, 0.0)})

    # Coat tails on the cape ropes (heroSecondary): an upper back panel and a lower one with a ragged hem. The runtime
    # also draws them in the lining (shade 2): the coat's red inside, the big read of MJ 02/11.
    def tail(name, length, w0, w1, torn, seed):
        rng = np.random.default_rng(seed)
        p = Paint(-w1 * 0.75, -0.02, w1 * 0.75, length + 0.1)
        pts = [(-w0 / 2, 0.0), (w0 / 2, 0.0), (w1 / 2, length)]
        n = 13 if torn else 5
        for i in range(1, n):
            x = w1 / 2 - w1 * i / n
            if torn:
                pts.append((x, length + (rng.uniform(0.03, 0.09) if i % 2 else rng.uniform(-0.04, 0.0))))
            else:
                pts.append((x, length + rng.uniform(-0.01, 0.02)))
        pts.append((-w1 / 2, length))
        p.poly(pts, 'coat', shade(base=1.7, k=5, cy=length / 2, tex=tex, tk=0.28))
        # seams and fold lines down the panel, a rivet row near the top
        p.line([(0.0, 0.03), (w1 * 0.08, length * 0.92)], 0.007, 'coat', 0)
        p.line([(-w0 * 0.3, 0.05), (-w1 * 0.32, length * 0.85)], 0.005, 'coat', 0)
        p.line([(w0 * 0.3, 0.05), (w1 * 0.3, length * 0.8)], 0.005, 'coat', 3)
        for x in (-w0 * 0.3, 0.0, w0 * 0.3):
            p.ellipse(x, 0.03, 0.006, 0.006, 'iron', 3)
        return p.part({'root': (0.0, 0.02), 'end': (0.0, length)})
    parts['tailA'] = tail('tailA', 0.44, 0.14, 0.19, False, 3)
    parts['tailB'] = tail('tailB', 0.47, 0.17, 0.24, True, 7)

    # Arms: a sleeve with a shoulder cap and fold lines; the forearm sleeve flaring to a crimson cuff; a red skeletal
    # hand past the wrist (carpals, four segmented fingers, a thumb).
    u, f = RIG['upper'], RIG['fore']
    p = Paint(-0.065, -0.05, 0.065, u + 0.04)
    p.poly([(-0.047, -0.012), (0.047, -0.012), (0.042, u + 0.02), (-0.038, u + 0.02)], 'coat', shade(base=1.8, k=6, cy=u / 2, tex=tex, tk=0.28))
    p.ellipse(0.0, 0.0, 0.05, 0.036, 'coat', 2)
    p.line([(-0.03, 0.03), (-0.024, u - 0.03)], 0.005, 'coat', 0)
    p.line([(0.02, 0.07), (0.03, 0.11)], 0.005, 'coat', 0)
    p.ellipse(0.018, 0.0, 0.007, 0.007, 'hazard', 3)
    parts['armU'] = p.part({'a': (0.0, 0.0), 'b': (0.0, u)})
    p = Paint(-0.075, -0.035, 0.075, f + 0.105)
    p.poly([(-0.037, -0.01), (0.037, -0.01), (0.05, f - 0.02), (-0.048, f - 0.02)], 'coat', shade(base=1.7, k=6, cy=f / 2, tex=tex, tk=0.28))
    p.line([(-0.02, 0.04), (-0.03, f - 0.05)], 0.005, 'coat', 0)
    p.poly([(-0.052, f - 0.055), (0.052, f - 0.055), (0.054, f - 0.012), (-0.054, f - 0.012)], 'lining', shade(base=2.0, k=6, cy=f - 0.03))
    p.line([(-0.052, f - 0.05), (0.052, f - 0.05)], 0.004, 'lining', 3)
    # hand: carpal block, knuckles, segmented fingers, a thumb
    p.poly([(-0.024, f - 0.014), (0.024, f - 0.014), (0.028, f + 0.026), (-0.02, f + 0.03)], 'lining', 2)
    for i, x in enumerate((-0.016, -0.005, 0.006, 0.017)):
        p.line([(x, f + 0.026), (x + 0.002, f + 0.046)], 0.0075, 'lining', 2)
        p.line([(x + 0.002, f + 0.048), (x + 0.004, f + 0.066)], 0.0065, 'lining', 1)
        p.ellipse(x, f + 0.027, 0.005, 0.005, 'bone', 2)
        p.ellipse(x + 0.002, f + 0.047, 0.0035, 0.0035, 'bone', 1)
    p.line([(0.024, f + 0.004), (0.036, f + 0.026), (0.04, f + 0.044)], 0.008, 'lining', 2)
    parts['armF'] = p.part({'a': (0.0, 0.0), 'b': (0.0, f)})

    # Legs: red skeletal cyber legs. Thigh: a red bone with an iron piston beside it, an iron hip joint with a red core.
    # Shin: an iron knee cap over a red joint, a red bone with a steel rod, a red ankle and an iron claw foot (two toes
    # forward with red tips, a heel spur) whose sole sits `sole` below.
    th, sh, so = RIG['thigh'], RIG['shin'], RIG['sole']
    p = Paint(-0.055, -0.045, 0.055, th + 0.045)
    p.line([(0.0, 0.0), (0.0, th)], 0.026, 'lining', shade(base=1.8, k=9))
    p.line([(0.006, 0.02), (0.006, th - 0.02)], 0.006, 'lining', 3)
    p.line([(-0.02, 0.035), (-0.018, th - 0.05)], 0.012, 'iron', 2)
    p.line([(-0.019, 0.045), (-0.018, th - 0.07)], 0.004, 'steel', 3)
    p.ellipse(0.0, 0.0, 0.032, 0.032, 'iron', shade(base=1.6, k=14))
    p.ellipse(0.0, 0.0, 0.016, 0.016, 'lining', 3)
    parts['legU'] = p.part({'a': (0.0, 0.0), 'b': (0.0, th)})
    p = Paint(-0.085, -0.045, 0.14, sh + so + 0.025)
    p.line([(0.0, 0.0), (0.004, sh)], 0.022, 'lining', shade(base=1.8, k=9))
    p.line([(0.006, 0.02), (0.009, sh - 0.02)], 0.005, 'lining', 3)
    p.line([(0.018, 0.04), (0.02, sh - 0.05)], 0.008, 'steel', 1)
    p.ellipse(0.0, 0.0, 0.03, 0.03, 'lining', shade(base=2.0, k=14))
    p.poly([(-0.01, -0.03), (0.032, -0.022), (0.03, 0.02), (0.006, 0.026)], 'iron', shade(base=1.8, k=12))
    p.ellipse(0.004, sh, 0.02, 0.02, 'lining', 2)
    p.ellipse(0.004, sh, 0.008, 0.008, 'iron', 3)
    p.poly([(-0.012, sh), (0.03, sh + 0.004), (0.1, sh + so - 0.006), (0.106, sh + so), (0.03, sh + so), (-0.022, sh + so - 0.002)], 'iron', shade(base=1.7, k=12, cy=sh))
    p.poly([(0.064, sh + so - 0.014), (0.122, sh + so - 0.005), (0.116, sh + so + 0.004), (0.064, sh + so)], 'lining', 2)
    p.poly([(0.03, sh + so - 0.01), (0.07, sh + so - 0.004), (0.066, sh + so + 0.004), (0.03, sh + so)], 'lining', 1)
    p.poly([(-0.014, sh + 0.006), (-0.054, sh + so + 0.002), (-0.022, sh + so)], 'iron', 2)
    parts['legL'] = p.part({'a': (0.0, 0.0), 'b': (0.004, sh)})
    return parts


# ---------------------------------------------------------------- keyed swords
def key_cut(path):
    rgb = np.asarray(Image.open(path).convert('RGB'), np.float32) / 255
    return chroma(rgb)


def premul_resize(rgb, a, scale):
    h, w = a.shape
    nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
    pm = np.concatenate([rgb * a[..., None], a[..., None]], axis=-1)
    chans = [np.asarray(Image.fromarray(pm[..., c].astype(np.float32), mode='F').resize((nw, nh), Image.BOX), np.float32) for c in range(4)]
    pm2 = np.stack(chans, axis=-1)
    a2 = np.clip(pm2[..., 3], 0, 1)
    return np.clip(pm2[..., :3] / np.maximum(a2[..., None], 1e-4), 0, 1), a2


def mode_filter(lab, n, size):
    best = np.full(lab.shape, -1.0, np.float32)
    out = lab.copy()
    for v in range(n):
        c = ndimage.uniform_filter((lab == v).astype(np.float32), size=size, mode='nearest')
        m = c > best
        out[m] = v
        best[m] = c[m]
    return out


def classify_sword(rgb, a, form, guard_x):
    """Materials for a keyed sword at master scale: hazard orange, the glowing parts (per form), bone teeth, red
    accents, steel by value; hilt clutter left of the guard is iron."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = np.where(mx > 1e-4, (mx - mn) / np.maximum(mx, 1e-4), 0)
    d = np.maximum(mx - mn, 1e-4)
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    m = np.full(a.shape, M['steel'], np.int32)
    m[mx < 0.2] = M['iron']
    red = ((hue >= 335) | (hue < 14)) & (sat > 0.45) & (mx > 0.3)
    pink = ((hue >= 300) | (hue < 14)) & (sat > 0.2) & (mx > 0.6)
    orange = (hue >= 14) & (hue < 48) & (sat > 0.55) & (mx > 0.42)
    cyan = (hue >= 160) & (hue < 215) & (sat > 0.35) & (mx > 0.45)
    magenta = (hue >= 280) & (hue < 345) & (sat > 0.3) & (mx > 0.45)
    pale = (sat < 0.28) & (mx > 0.62)
    gum = (hue >= 290) & (hue < 350) & (sat > 0.2) & (mx > 0.16) & (mx < 0.5)
    m[orange] = M['hazard']
    cols = np.arange(a.shape[1])[None, :]
    blade = cols >= guard_x
    if form == 'base':
        m[(red | pink) & blade] = M['glow']
    elif form.startswith('maw'):
        m[pale & blade] = M['bone']
        m[gum & blade] = M['glow']
        m[red & blade] = M['lining']
        # The throat between the jaws (the dark gap behind the teeth) and the red tips are lit: the jaws glow amber.
        solid = a > 0.5
        top = np.where(solid.any(0), solid.argmax(0), 0)
        bot = np.where(solid.any(0), a.shape[0] - 1 - solid[::-1].argmax(0), 0)
        v = (np.arange(a.shape[0])[:, None] - top[None, :]) / np.maximum(1, bot - top)[None, :]
        throat = (mx < 0.16) & (v > 0.3) & (v < 0.78) & (cols > guard_x + (a.shape[1] - guard_x) * 0.22)
        m[throat & solid] = M['glow']
        m[red & blade] = M['glow']
        if form == 'maw2':
            m[((hue >= 14) & (hue < 70) & (sat > 0.45) & (mx > 0.55)) & blade & (cols < a.shape[1] * 0.75)] = M['glow']
    elif form == 'blood':
        m[(red | pink | ((hue >= 345) | (hue < 25)) & (sat > 0.5) & (mx > 0.25)) & blade] = M['glow']
    elif form == 'volt':
        m[cyan & blade] = M['glow']
        m[pale & blade & (cols > guard_x + 20)] = M['glow']
    elif form == 'siren':
        m[(magenta | pink) & blade] = M['glow']
    m[(m == M['glow']) & ~blade] = M['iron']
    m[(m == M['lining']) & ~blade] = M['iron']
    return m


def sword_part(src, file, form, grip, pommel_end, guard, tip, length=1.0, crop_poly=None, rotate=0.0, blade_x=None, thick=1.0):
    rgb, a = key_cut(os.path.join(src, file))
    if rotate:
        h, w = a.shape
        rgba = np.concatenate([rgb * a[..., None], a[..., None]], -1)
        chans = [np.asarray(Image.fromarray(rgba[..., c].astype(np.float32), mode='F').rotate(rotate, Image.BILINEAR, expand=True), np.float32) for c in range(4)]
        pm = np.stack(chans, -1)
        a = np.clip(pm[..., 3], 0, 1)
        rgb = np.clip(pm[..., :3] / np.maximum(a[..., None], 1e-4), 0, 1)
    if crop_poly is not None:
        im = Image.new('L', (a.shape[1], a.shape[0]), 0)
        ImageDraw.Draw(im).polygon(crop_poly, fill=255)
        a = a * (np.asarray(im, np.float32) / 255)
    ys, xs = np.nonzero(a > 0.05)
    x0, y0, x1, y1 = max(0, xs.min() - 2), max(0, ys.min() - 2), xs.max() + 3, ys.max() + 3
    x0 = min(x0, int(pommel_end[0]) - 2)
    rgb, a = rgb[y0:y1, x0:x1], a[y0:y1, x0:x1]
    s = RIG['blade'] * length * MASTER / (tip[0] - grip[0])
    r2, a2 = premul_resize(rgb, a, s)
    gx, gy = (grip[0] - x0) * s, (grip[1] - y0) * s
    if thick != 1.0:
        # The 03 forms are drawn long and thin; at 45-55 art px per hero they would be 3 px wires beside the cleaver,
        # so they are thickened (about the grip line) to the cleaver's weight.
        h, w = a2.shape
        nh = max(1, round(h * thick))
        pm = np.concatenate([r2 * a2[..., None], a2[..., None]], -1)
        pm = np.stack([np.asarray(Image.fromarray(pm[..., c].astype(np.float32), mode='F').resize((w, nh), Image.BILINEAR), np.float32) for c in range(4)], -1)
        a2 = np.clip(pm[..., 3], 0, 1)
        r2 = np.clip(pm[..., :3] / np.maximum(a2[..., None], 1e-4), 0, 1)
        gy *= nh / h
    mat = classify_sword(r2, a2, form, int((guard[0] - x0) * s))
    mat = mode_filter(mat, len(MATS), 3)
    lum = ndimage.gaussian_filter(0.3 * r2[..., 0] + 0.55 * r2[..., 1] + 0.15 * r2[..., 2], MASTER / PALETTE_U * 0.4)
    band = np.zeros(a2.shape, np.int32)
    for i in range(len(MATS)):
        sel = (mat == i) & (a2 > 0.5)
        if sel.sum() < 4:
            continue
        q = np.quantile(lum[sel], (0.2, 0.55, 0.86))
        band[mat == i] = np.digitize(lum[mat == i], q)
    band = mode_filter(band, 4, 3)
    # The glow reads as light: its top band never goes dark, so a lit blade glows across its whole edge.
    band[mat == M['glow']] = np.maximum(band[mat == M['glow']], 1)
    if form == 'base':
        # The cleaver's blade is shaded by its cross-section, not the source's glow smears: a bright bevel along the
        # spine, a flat face, a dark fuller groove, then the edge band (the glow marker: bare steel at rest, the soul's
        # colour when lit) hottest at the edge. The source's darkest marks stay as seams between the segments.
        bx = int((blade_x - x0) * s)
        solid = a2 > 0.5
        cols = np.arange(a2.shape[1])
        top = np.where(solid.any(0), solid.argmax(0), 0)
        bot = np.where(solid.any(0), a2.shape[0] - 1 - solid[::-1].argmax(0), 0)
        ys = np.arange(a2.shape[0])[:, None]
        v = (ys - top[None, :]) / np.maximum(1, bot - top)[None, :]
        zone = (cols[None, :] >= bx) & solid & (mat != M['hazard'])
        seam = zone & (r2.max(-1) < 0.13) & (v > 0.1) & (v < 0.6)
        mm = np.where(v < 0.58, M['steel'], M['glow'])
        bb = np.select([v < 0.1, v < 0.44, v < 0.52, v < 0.58, v < 0.7, v < 0.9], [3, 1, 0, 2, 1, 2], 3)
        mat = np.where(zone, mm, mat)
        band = np.where(zone, bb, band)
        # segment seams: a dark notch every ~0.18 u down the face where the source has one nearby
        mat = np.where(seam, M['iron'], mat)
        band = np.where(seam, 1, band)
    piv = {
        'grip': [round(gx, 2), round(gy, 2)],
        'pommel': [round(gx - RIG['pommel'] * MASTER, 2), round(gy, 2)],
        'guard': [round((guard[0] - x0) * s, 2), round(gy, 2)],
        'tip': [round(gx + RIG['blade'] * length * MASTER, 2), round(gy, 2)],
    }
    return {'mat': mat, 'band': band, 'a': a2, 'pivots': piv}


def swords(src):
    out = {}
    # The canon cleaver from hero-front, rotated level (its hilt was at 24.6° down to the right); the polygon keeps the
    # sword and leaves the coat and legs behind it.
    poly = [(110, 468), (272, 468), (272, 440), (832, 438), (832, 532), (720, 541), (452, 549), (356, 572), (244, 572), (238, 502), (110, 502)]
    out['sword'] = sword_part(src, 'hero-front.png', 'base', grip=(250, 485), pommel_end=(118, 485), guard=(285, 485), tip=(825, 485), crop_poly=poly, rotate=24.6, blade_x=452)
    for i, f in enumerate(('maw-closed.png', 'maw-opening.png', 'maw-biting.png')):
        gy = (205, 180, 193)[i]
        out[f'swordMaw{i}'] = sword_part(src, f, f'maw{i}', grip=(300, gy), pommel_end=(40, gy), guard=(380, gy), tip=(1900, gy), length=1.08)
    out['swordBlood'] = sword_part(src, 'sword-blood.png', 'blood', grip=(300, 115), pommel_end=(40, 115), guard=(345, 115), tip=(1928, 115), thick=2.2)
    out['swordVolt'] = sword_part(src, 'sword-volt.png', 'volt', grip=(300, 132), pommel_end=(40, 132), guard=(345, 132), tip=(1845, 132), thick=2.2)
    out['swordSiren'] = sword_part(src, 'sword-siren.png', 'siren', grip=(300, 123), pommel_end=(40, 123), guard=(340, 123), tip=(1568, 123), length=0.92, thick=1.8)
    return out


def main(src):
    parts = paint_body(src)
    parts.update(swords(src))
    ramps = {m: np.stack([hexrgb(h) for h in RAMPS[m]]) for m in MATS}
    palette = list(dict.fromkeys([INK] + [h for m in MATS for h in RAMPS[m]]))
    names = sorted(parts, key=lambda n: -parts[n]['a'].shape[0])
    W = 1024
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
    atlas = np.zeros((H, W, 4), np.uint8)
    meta = {'master': MASTER, 'rig': RIG, 'palette': palette, 'ramps': RAMPS, 'parts': {}}
    for n, (x, y, w, h) in rects.items():
        p = parts[n]
        rgb = np.zeros((h, w, 3), np.float32)
        for i, m in enumerate(MATS):
            sel = p['mat'] == i
            rgb[sel] = ramps[m][p['band'][sel]]
        atlas[y:y + h, x:x + w, :3] = (rgb * 255 + 0.5).astype(np.uint8)
        # Eight alpha levels keep the PNG small and are plenty for the runtime's alpha cut.
        atlas[y:y + h, x:x + w, 3] = (np.round(np.clip(p['a'], 0, 1) * 7) / 7 * 255 + 0.5).astype(np.uint8)
        meta['parts'][n] = {'rect': [x, y, w, h], 'pivots': p['pivots']}
    atlas[atlas[..., 3] == 0, :3] = 0
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'hero.png'), optimize=True)
    with open(os.path.join(OUT, 'hero.json'), 'w') as fh:
        json.dump(meta, fh, separators=(',', ':'))
    print('atlas', W, H, os.path.getsize(os.path.join(OUT, 'hero.png')), 'bytes;', len(palette), 'colours')
    for n, m in meta['parts'].items():
        print(' ', n, m['rect'])


if __name__ == '__main__':
    main(sys.argv[1])
