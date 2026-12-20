# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD v5 soul sigils (Hi-res Icons). Turns the green-screen cutouts of the rider's Midjourney sheet
(mj/10-sigils.png -> mj/cut/sigil-*.png) into one hi-res atlas the reels, the hand, the Rite chips, the cards, the
badges, the ride card and the lobby share. No palette snap and no dither: the renderer scales a cell smoothly to the
device pixels it needs.

    uv run tools/ripcord-art/sigils.py <dir with sigil-*.png> [preview.png]

Two rows of CELL x CELL cells, one column per sigil in ORDER:

- Row 0, "detail" (cards, the lobby, the finisher dial, anything ~64 CSS px and up): the MJ socket itself. Key the
  green, fit the oval socket to a circle, grade it to the soul colour rule (a hue rotation for the painted light plus a
  gentle gradient map on the screen, so Maw's red-orange plates turn amber and Siren's magenta turns violet; a compound
  wears both parents by region), lift the local contrast a little so the riveted bezel and the inner detail survive
  the downscale, and ring it in a soft halo of its colour.
- Row 1, "bold" (the reels, the hand, Rite chips and small badges): simplified by design, not by box-filtering. The
  same MJ bezel, radially squeezed thinner so the screen gets the room, around a dark screen in the soul's tone and one
  bold glyph drawn here from the MJ subject: an open jaw (Maw: two plated jaws, a lit throat and big fangs, so it reads
  as a jaw and never a coin), a barbed drop (Blood), a bolt in its circuit ring (Volt), a speaker cone and its waves
  (Siren), and the compounds built from their parents' glyphs. Ink outline, a lit top, an ivory core and a glow.

Writes src/games/ripcord/render/sigils/sigils.webp + sigils.json (cell, order, tiers, the bold tier's ceiling in CSS
px, per-sigil colours). The MJ originals and cutouts are reference art and are never committed.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import chroma, load  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'sigils')
CELL = 192
ORDER = ['Maw', 'Blood', 'Volt', 'Siren', 'Frenzy', 'Grinder', 'Banshee', 'Feedback']
TIERS = ['detail', 'bold']
# Below this many CSS px the renderer draws the bold tier (a reel's drum is ~45-60 CSS px on an iPad).
BOLD_BELOW = 72
# The disc fills this share of a cell; the rest is the halo.
DISC = 0.94

INK = np.array([0x0c, 0x0a, 0x10]) / 255
IVORY = np.array([0xff, 0xf4, 0xdc]) / 255
HEX = {'Maw': '#ffa630', 'Blood': '#e8203a', 'Volt': '#45f0ff', 'Siren': '#b45cff'}
SOUL = {k: np.array([int(v[i:i + 2], 16) for i in (1, 3, 5)]) / 255 for k, v in HEX.items()}
PARENTS = {'Frenzy': ('Maw', 'Blood'), 'Grinder': ('Maw', 'Volt'), 'Banshee': ('Blood', 'Siren'), 'Feedback': ('Volt', 'Siren')}


def parents(name):
    return PARENTS.get(name, (name, name))


# ----------------------------------------------------------------------------------------------- colour helpers

def lum(rgb):
    return rgb[..., 0] * 0.3 + rgb[..., 1] * 0.55 + rgb[..., 2] * 0.15


def rgb2hsv(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    nz = d > 1e-6
    hr = nz & (mx == r)
    hg = nz & (mx == g) & ~hr
    hb = nz & ~hr & ~hg
    h[hr] = ((g - b)[hr] / d[hr]) % 6
    h[hg] = (b - r)[hg] / d[hg] + 2
    h[hb] = (r - g)[hb] / d[hb] + 4
    return h / 6, np.where(mx > 0, d / np.maximum(mx, 1e-6), 0), mx


def hsv2rgb(h, s, v):
    h6 = (h % 1) * 6
    i = np.floor(h6).astype(int) % 6
    f = h6 - np.floor(h6)
    p, q, t = v * (1 - s), v * (1 - s * f), v * (1 - s * (1 - f))
    out = np.stack([v, v, v], -1)
    for k, (a, b, c) in enumerate([(v, t, p), (q, v, p), (p, v, t), (p, q, v), (t, p, v), (v, p, q)]):
        m = i == k
        out[m] = np.stack([a[m], b[m], c[m]], -1)
    return out


def hue_of(c):
    return rgb2hsv(np.array(c, dtype=np.float64)[None, None])[0][0, 0]


def gradmap(L, c):
    """Ink -> soul colour -> ivory by luminance (continuous, never a quantize)."""
    L = np.clip(L, 0, 1)[..., None]
    lo = INK + (c - INK) * np.clip(L / 0.55, 0, 1)
    hi = c + (IVORY - c) * np.clip((L - 0.55) / 0.45, 0, 1)
    return np.where(L < 0.55, lo, hi)


def blur(a, s):
    return ndimage.gaussian_filter(a, sigma=(s, s) + ((0,) if a.ndim == 3 else ()))


def over(dst_rgb, dst_a, src_rgb, src_a):
    """Straight-alpha 'source-over'."""
    sa = src_a[..., None]
    da = dst_a[..., None]
    oa = sa + da * (1 - sa)
    rgb = (src_rgb * sa + dst_rgb * da * (1 - sa)) / np.maximum(oa, 1e-6)
    return rgb, oa[..., 0]


def down(rgb, a, n):
    """Premultiplied Lanczos downscale to n x n."""
    pm = np.concatenate([rgb * a[..., None], a[..., None]], -1)
    ch = [np.asarray(Image.fromarray(pm[..., c].astype(np.float32), 'F').resize((n, n), Image.LANCZOS)) for c in range(4)]
    pm2 = np.stack(ch, -1)
    a2 = np.clip(pm2[..., 3], 0, 1)
    return np.clip(pm2[..., :3] / np.maximum(a2[..., None], 1e-4), 0, 1), a2


# ----------------------------------------------------------------------------------------------- the MJ socket

S = 768  # working size of a disc (4 x the cell)


def socket(src, name):
    """The MJ socket fitted to a circle of diameter S: (rgb, alpha, normalised radius map)."""
    rgb, a = chroma(load(os.path.join(src, f'sigil-{name.lower()}.png')))
    ys, xs = np.nonzero(a > 0.5)
    cy, cx = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
    ry, rx = (ys.max() - ys.min()) / 2, (xs.max() - xs.min()) / 2
    # Sample the oval onto a circle (the sheet's sockets are a little taller than wide).
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    u, v = (xx + 0.5) / S * 2 - 1, (yy + 0.5) / S * 2 - 1
    sx, sy = cx + u * rx * 0.985, cy + v * ry * 0.985
    out = np.stack([ndimage.map_coordinates(rgb[..., c], [sy, sx], order=3, mode='nearest') for c in range(3)], -1)
    d = np.hypot(u, v)
    alpha = np.clip((1 - d) * S / 2 / 1.5, 0, 1)  # a clean AA edge (the cutout's own edge carries rim shadow)
    return np.clip(out, 0, 1), alpha, d


def regions(rgb, d, name):
    """Second-parent map for a compound (1 = second parent), smoothed."""
    h, s, v = rgb2hsv(rgb)
    L = lum(rgb)
    n = rgb.shape[0]
    yy, xx = np.mgrid[0:n, 0:n] / n * 2 - 1
    side = np.zeros(rgb.shape[:2])
    if name == 'Frenzy':  # saturated red paint is the blood
        side = ((rgb[..., 0] > rgb[..., 1] * 2.0) & (s > 0.5) & (v > 0.25)).astype(float)
    elif name == 'Grinder':  # cyan and white-hot blue arcs, and the teal screen, are Volt
        side = ((rgb[..., 2] > rgb[..., 0] * 1.08) | ((L > 0.8) & (rgb[..., 2] >= rgb[..., 0]))).astype(float)
    elif name == 'Banshee':  # the face (a centre oval) is Blood, the waveform round it Siren
        face = ((xx / 0.30) ** 2 + ((yy + 0.08) / 0.50) ** 2) < 1
        side = (~face).astype(float)
    elif name == 'Feedback':  # the white-hot bolt is Volt, the waveform Siren
        side = 1.0 - ((s < 0.35) & (L > 0.55) & (d < 0.78)).astype(float)
        side = np.minimum(side, 1.0 - ndimage.binary_dilation(side < 0.5, iterations=6))
    return np.clip(blur(side, 3), 0, 1)


def grade(rgb, d, name):
    """The soul colour rule on the MJ paint: rotate the painted light's hue onto the soul colour (per region for a
    compound), gradient-map the screen softly toward it, keep the bezel's steel (cooled a touch)."""
    h, s, v = rgb2hsv(rgb)
    pa, pb = parents(name)
    side = regions(rgb, d, name) if name in PARENTS else np.zeros(rgb.shape[:2])
    screen = np.clip((0.80 - d) / 0.03, 0, 1)
    # Each painted hue goes to its region's soul hue, keeping a little of its own spread (warm highlights, etc.).
    src = np.median(h[(s > 0.45) & (v > 0.35) & (d < 0.8) & (side < 0.5)]) if name in ('Maw', 'Siren', 'Banshee') else None
    out = rgb.copy()
    for k, soul in ((0, pa), (1, pb)):
        w = (side if k else 1 - side)
        th = hue_of(SOUL[soul])
        dh = ((h - th + 0.5) % 1) - 0.5
        nh = th + dh * (0.1 if name in PARENTS else 0.25)  # pull every hue most of the way onto the soul's
        if src is not None and k == 0:
            nh = th + (((h - src + 0.5) % 1) - 0.5) * 0.3
        ns = np.clip(s * 1.08, 0, 1)
        rot = hsv2rgb(nh, ns, v)
        # Grey metal (Frenzy's and Grinder's jaws) takes the parent's colour by luminance on the screen only.
        gm = gradmap(lum(rgb) * 1.05, SOUL[soul])
        grey = np.clip((0.35 - s) / 0.25, 0, 1)
        k_map = (0.25 + 0.45 * grey) * screen
        if name in PARENTS and k == 0:
            k_map = (0.35 + 0.45 * grey) * screen
        col = rot * (1 - k_map[..., None]) + gm * k_map[..., None]
        # The bezel: painted light (LEDs, the inner glow ring) rotates, bare steel stays steel.
        bez = np.where((s > 0.35)[..., None], rot, rgb * np.array([0.96, 0.99, 1.04]))
        col = col * screen[..., None] + bez * (1 - screen[..., None])
        out = out * (1 - w[..., None]) + col * w[..., None]
    # Local contrast: an unsharp mask at the scale the reel shrinks to keeps rivets, plates and fangs apart.
    out = np.clip(out + (out - blur(out, 6)) * 0.55, 0, 1)
    return out


def detail(src, name):
    rgb, a, d = socket(src, name)
    return grade(rgb, d, name), a


# ----------------------------------------------------------------------------------------------- the bold tier

SS = 4  # supersampling for vector masks (on the S-sized disc)
INNER = 0.86  # the bold screen's radius (the MJ screen sits at ~0.79)
GROW = 1.07  # the bold glyphs' scale on the screen


def squeeze_bezel(rgb, a):
    """The MJ bezel, radially squeezed from [0.79, 1] to [INNER, 1]; the screen inside left for the bold glyph."""
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    u, v = (xx + 0.5) / S * 2 - 1, (yy + 0.5) / S * 2 - 1
    d = np.hypot(u, v)
    src_d = 0.79 + (d - INNER) / (1 - INNER) * (1 - 0.79)
    k = np.where(d > 1e-6, src_d / np.maximum(d, 1e-6), 1)
    sx, sy = ((u * k + 1) / 2 * S - 0.5), ((v * k + 1) / 2 * S - 0.5)
    out = np.stack([ndimage.map_coordinates(rgb[..., c], [sy, sx], order=1, mode='nearest') for c in range(3)], -1)
    return out, d


def mask(draw_fn):
    """A float mask at S x S from a draw function on a (S*SS)^2 canvas in unit coords (-1..1 across the disc)."""
    n = S * SS
    im = Image.new('L', (n, n), 0)
    dr = ImageDraw.Draw(im)

    def P(pts):
        return [((x * GROW + 1) / 2 * n, (y * GROW + 1) / 2 * n) for x, y in pts]

    def W(w):
        return max(1, int(round(w * GROW / 2 * n)))

    draw_fn(dr, P, W)
    return np.asarray(im.resize((S, S), Image.BOX), dtype=np.float64) / 255


def ellipse(dr, P, cx, cy, rx, ry, fill=255):
    (x0, y0), (x1, y1) = P([(cx - rx, cy - ry), (cx + rx, cy + ry)])
    dr.ellipse([x0, y0, x1, y1], fill=fill)


def arc_band(dr, P, W, cx, cy, r, a0, a1, w):
    (x0, y0), (x1, y1) = P([(cx - r, cy - r), (cx + r, cy + r)])
    dr.arc([x0, y0, x1, y1], a0, a1, fill=255, width=W(w))


class Glyph:
    """Layers of one bold glyph: masks with a soul and a tone (0 ink .. 1 body .. 2 ivory core)."""

    def __init__(self):
        self.layers = []  # (mask, soul, kind) kind: 'body' | 'dark' | 'hot' | 'ink'

    def add(self, m, soul, kind='body'):
        self.layers.append((m, soul, kind))
        return m


def jaw_glyph(g, soul, cx=0.0, cy=0.0, s=1.0, bloodied=False):
    """Maw's open jaw (front view): a plated upper jaw with a seam and two eye slits, a narrower mandible hinged open
    below it on two pistons, a lit throat between them, three long fangs and two short ones in each lip with the
    throat's light between them. The gap is the read: a jaw, never a coin."""
    def T(pts):
        return [(cx + x * s, cy + y * s) for x, y in pts]
    up = [(-0.66, -0.10), (-0.50, -0.15), (-0.25, -0.20), (0.0, -0.215), (0.25, -0.20), (0.50, -0.15), (0.66, -0.10)]
    lo = [(-0.50, 0.21), (-0.25, 0.25), (0.0, 0.26), (0.25, 0.25), (0.50, 0.21)]
    upper = mask(lambda dr, P, W: dr.polygon(P(T([(-0.56, -0.46), (-0.34, -0.64), (0.34, -0.64), (0.56, -0.46),
                                                   (0.68, -0.30)] + up[::-1] + [(-0.68, -0.30)])), fill=255))
    lower = mask(lambda dr, P, W: dr.polygon(P(T(lo + [(0.46, 0.44), (0.22, 0.58), (-0.22, 0.58), (-0.46, 0.44)])), fill=255))
    throat = mask(lambda dr, P, W: dr.polygon(P(T(up[1:-1] + [(0.50, 0.23), (0.25, 0.27), (0, 0.28), (-0.25, 0.27),
                                                                (-0.50, 0.23)])), fill=255))
    pistons = mask(lambda dr, P, W: [dr.line(P(T([(sx * 0.60, -0.16), (sx * 0.50, 0.24)])), fill=255, width=W(0.09 * s))
                                     for sx in (-1, 1)])

    def fangs(dr, P, W):
        for x, ln, w in ((-0.40, 0.20, 0.10), (-0.13, 0.27, 0.115), (0.13, 0.27, 0.115), (0.40, 0.20, 0.10)):
            y = -0.215 + 0.06 * (abs(x) / 0.5) ** 2  # upper fangs hang from the lip
            dr.polygon(P(T([(x - w, y - 0.02), (x + w, y - 0.02), (x * 0.96, y + ln)])), fill=255)
        for x, ln, w in ((-0.27, 0.17, 0.09), (0.0, 0.15, 0.08), (0.27, 0.17, 0.09)):
            y = 0.26 - 0.05 * (abs(x) / 0.5) ** 2  # lower fangs rise between them
            dr.polygon(P(T([(x - w, y + 0.02), (x + w, y + 0.02), (x, y - ln)])), fill=255)
    teeth = mask(fangs)
    seam = mask(lambda dr, P, W: dr.line(P(T([(0, -0.64), (0, -0.44)])), fill=255, width=W(0.05 * s)))
    plate = mask(lambda dr, P, W: dr.line(P(T([(-0.40, 0.42), (0.40, 0.42)])), fill=255, width=W(0.04 * s)))
    eyes = mask(lambda dr, P, W: (dr.polygon(P(T([(-0.44, -0.44), (-0.14, -0.38), (-0.17, -0.29), (-0.44, -0.35)])), fill=255),
                                  dr.polygon(P(T([(0.44, -0.44), (0.14, -0.38), (0.17, -0.29), (0.44, -0.35)])), fill=255)))
    g.add(throat, soul, 'throat')
    g.add(pistons * (1 - throat * 0), soul, 'wire')
    g.add(np.maximum(upper, lower), soul, 'body')
    g.add(np.clip(seam + plate, 0, 1) * np.maximum(upper, lower), soul, 'dark')
    g.add(teeth, 'Blood' if bloodied else soul, 'tooth')
    g.add(eyes, soul, 'hot')
    return np.maximum(np.maximum(upper, lower), throat)


def build_glyph(name):
    g = Glyph()
    pa, pb = parents(name)
    if name == 'Maw':
        jaw_glyph(g, 'Maw')
    elif name == 'Frenzy':
        jaw_glyph(g, 'Maw', cy=-0.05, s=0.95, bloodied=True)
        # The jaw drinks: blood wets the lower lip and runs off the chin in drips.
        def blood(dr, P, W):
            dr.polygon(P([(-0.50, 0.15), (-0.25, 0.20), (0.0, 0.22), (0.25, 0.20), (0.50, 0.15), (0.48, 0.27),
                          (0.30, 0.31), (0.12, 0.36), (-0.06, 0.30), (-0.30, 0.33), (-0.48, 0.27)]), fill=255)
            for x, y0, ln in ((-0.33, 0.30, 0.30), (-0.05, 0.30, 0.42), (0.20, 0.33, 0.30), (0.40, 0.28, 0.18)):
                dr.line(P([(x, y0), (x, y0 + ln)]), fill=255, width=W(0.075))
                ellipse(dr, P, x, y0 + ln, 0.055, 0.065)
        g.add(mask(blood), 'Blood', 'blood')
    elif name == 'Grinder':
        jaw_glyph(g, 'Maw')

        def arcs(dr, P, W):
            for pts in (((-0.78, -0.30), (-0.52, -0.16), (-0.40, -0.40), (-0.18, -0.24)),
                        ((0.80, 0.10), (0.58, 0.28), (0.44, 0.10), (0.24, 0.40)),
                        ((-0.70, 0.40), (-0.46, 0.30), (-0.34, 0.56))):
                dr.line(P(pts), fill=255, width=W(0.10), joint='curve')
        a = mask(arcs)
        g.add(a, 'Volt', 'arc')
    elif name == 'Blood':
        def drop(dr, P, W):
            pts = []
            for i in range(64):  # a teardrop: a circle pulled to a point
                t = i / 64 * 2 * np.pi
                x = 0.46 * np.sin(t)
                y = 0.18 - 0.46 * np.cos(t)
                if np.cos(t) < 0:
                    y = 0.18 - 0.46 * np.cos(t)
                else:
                    y = 0.18 - (0.46 + 0.42 * np.cos(t) ** 1.6) * np.cos(t)
                    x = 0.46 * np.sin(t) * (1 - 0.55 * np.cos(t) ** 2)
                pts.append((x, y))
            dr.polygon(P(pts), fill=255)
        dm = g.add(mask(drop), 'Blood', 'body')
        # Barbed wire across it: a dark band with spikes.
        def wire(dr, P, W):
            dr.line(P([(-0.66, 0.02), (0.66, 0.22)]), fill=255, width=W(0.07))
            for x in (-0.48, -0.16, 0.16, 0.48):
                y = 0.02 + (x + 0.66) / 1.32 * 0.20
                dr.polygon(P([(x - 0.06, y), (x + 0.06, y), (x + 0.02, y - 0.15)]), fill=255)
                dr.polygon(P([(x - 0.06, y), (x + 0.06, y), (x - 0.02, y + 0.15)]), fill=255)
        g.add(mask(wire), 'Blood', 'wire')
        hl = mask(lambda dr, P, W: dr.arc(list(sum(P([(-0.40, -0.06), (0.24, 0.56)]), ())), 120, 200, fill=255, width=W(0.06)))
        g.add(hl * dm, 'Blood', 'hot')
    elif name == 'Volt':
        ring = mask(lambda dr, P, W: arc_band(dr, P, W, 0, 0, 0.66, 0, 360, 0.06))
        ticks = mask(lambda dr, P, W: [dr.line(P([(0.66 * np.cos(t), 0.66 * np.sin(t)), (0.78 * np.cos(t), 0.78 * np.sin(t))]),
                                               fill=255, width=W(0.05)) for t in np.linspace(0, 2 * np.pi, 9)[:-1] + np.pi / 8])
        g.add(np.maximum(ring, ticks), 'Volt', 'line')
        bolt = mask(lambda dr, P, W: dr.polygon(P([(0.10, -0.68), (-0.34, 0.06), (-0.04, 0.06), (-0.16, 0.70), (0.34, -0.10),
                                                    (0.04, -0.10), (0.24, -0.68)]), fill=255))
        g.add(bolt, 'Volt', 'bolt')
    elif name == 'Siren':
        cone = mask(lambda dr, P, W: (dr.polygon(P([(-0.62, -0.18), (-0.38, -0.18), (0.04, -0.54), (0.04, 0.54), (-0.38, 0.18),
                                                     (-0.62, 0.18)]), fill=255)))
        g.add(cone, 'Siren', 'body')
        g.add(mask(lambda dr, P, W: dr.line(P([(-0.38, -0.17), (-0.38, 0.17)]), fill=255, width=W(0.05))) * cone, 'Siren', 'dark')
        waves = mask(lambda dr, P, W: [arc_band(dr, P, W, -0.02, 0, r, -48, 48, 0.10) for r in (0.28, 0.48, 0.68)])
        g.add(waves, 'Siren', 'line')
    elif name == 'Banshee':
        def bars(dr, P, W):
            for i in range(9):
                x = 0.40 + i * 0.05
                hgt = [0.30, 0.46, 0.22, 0.40, 0.18, 0.30, 0.12, 0.20, 0.08][i]
                for sx in (-1, 1):
                    dr.line(P([(sx * x, -hgt), (sx * x, hgt)]), fill=255, width=W(0.034))
        g.add(mask(bars), 'Siren', 'line')
        head = mask(lambda dr, P, W: (ellipse(dr, P, 0, -0.22, 0.33, 0.36),
                                      dr.polygon(P([(-0.31, -0.18), (0.31, -0.18), (0.24, 0.30), (0.12, 0.54), (-0.12, 0.54),
                                                    (-0.24, 0.30)]), fill=255)))
        g.add(head, 'Blood', 'body')
        holes = mask(lambda dr, P, W: (dr.polygon(P([(-0.26, -0.24), (-0.05, -0.16), (-0.08, -0.04), (-0.24, -0.10)]), fill=255),
                                       dr.polygon(P([(0.26, -0.24), (0.05, -0.16), (0.08, -0.04), (0.24, -0.10)]), fill=255),
                                       ellipse(dr, P, 0, 0.24, 0.13, 0.22)))
        g.add(holes, 'Blood', 'throat')
        g.add(mask(lambda dr, P, W: (ellipse(dr, P, -0.15, -0.12, 0.04, 0.035), ellipse(dr, P, 0.15, -0.12, 0.04, 0.035))), 'Blood', 'hot')
    elif name == 'Feedback':
        def wave(dr, P, W):
            for i in range(-13, 14):
                x = i * 0.05
                env = max(0.0, 1 - abs(x) / 0.70)
                hgt = 0.06 + 0.52 * env * (0.6 + 0.4 * np.cos(i * 1.7) ** 2)
                dr.line(P([(x, -hgt), (x, hgt)]), fill=255, width=W(0.032))
        g.add(mask(wave), 'Siren', 'line')
        bolt = mask(lambda dr, P, W: dr.line(P([(0.02, -0.74), (-0.12, -0.36), (0.10, -0.18), (-0.10, 0.12), (0.10, 0.30),
                                                (-0.06, 0.74)]), fill=255, width=W(0.11), joint='curve'))
        g.add(bolt, 'Volt', 'bolt')
    return g


def bold(src, name):
    rgb, a, d = socket(src, name)
    graded = grade(rgb, d, name)
    bez, d = squeeze_bezel(graded, a)
    pa, pb = parents(name)
    tone = SOUL[pb if name in PARENTS else pa]
    # The screen: dark in the soul's tone, lit from the centre, with a bright inner rim (the MJ screen's glow ring).
    scr = INK + (tone - INK) * (0.10 + 0.20 * np.clip(1 - d / INNER, 0, 1) ** 1.5)[..., None]
    rim = np.clip(1 - np.abs(d - INNER + 0.012) / 0.018, 0, 1)
    scr = scr + (tone - scr) * (rim * 0.9)[..., None]
    inside = np.clip((INNER - d) * S / 2 / 1.5, 0, 1)
    out = scr * inside[..., None] + bez * (1 - inside[..., None])
    g = build_glyph(name)
    # Glow: every bright layer's colour, blurred, added under the glyph.
    glow = np.zeros_like(out)
    union = np.zeros(out.shape[:2])
    for m, soul, kind in g.layers:
        if kind in ('dark', 'hot'):
            continue
        union = np.maximum(union, m)
        if kind in ('throat',):
            continue
        c = SOUL[soul]
        glow += blur(m, 16)[..., None] * c * 1.1 + blur(m, 5)[..., None] * c * 0.5
    out = out + glow * inside[..., None]
    # Ink outline round everything (the read on any drum).
    edge = np.clip(ndimage.grey_dilation(union, size=(15, 15)) - union * 0, 0, 1)
    out = out * (1 - (edge * inside * 0.92)[..., None]) + INK * (edge * inside * 0.92)[..., None]
    yy = np.mgrid[0:S, 0:S][0] / S * 2 - 1
    for m, soul, kind in g.layers:
        c = SOUL[soul]
        if kind == 'body':  # a lit top, body, a shaded foot, a bright top edge
            shade = np.clip(0.5 - yy * 0.9, 0, 1)
            col = c * (0.55 + 0.45 * shade)[..., None] + (IVORY - c) * (np.clip(-yy - 0.2, 0, 1) * 0.35)[..., None]
            top = np.clip(m - np.roll(m, 10, axis=0), 0, 1)
            col = col + (IVORY - col) * (top * 0.6)[..., None]
        elif kind == 'dark':
            col = c * 0.30 + INK * 0.7
        elif kind == 'throat':  # a dark mouth (the fangs read against it) with an ember deep in the throat
            core = blur(m, 30)
            col = INK * 0.88 + c * 0.12
            col = col + (c * 0.75 - col) * (np.clip(core * 2.2 - 1.25, 0, 1) ** 1.2)[..., None]
        elif kind == 'tooth':  # ivory fangs, tinted toward the soul at the root
            col = IVORY * (0.80 + 0.2 * np.clip(-yy, 0, 1))[..., None] + c * 0.0
            if soul == 'Blood':
                col = IVORY * 0.6 + c * 0.4
        elif kind == 'hot':
            col = IVORY * 0.55 + c * 0.45 + 0.2
        elif kind == 'blood':  # wet: body red, a lit rim along the top of each run
            top = np.clip(m - np.roll(m, 8, axis=0), 0, 1)
            col = c * (0.85 - 0.25 * np.clip(yy, 0, 1))[..., None] + (IVORY - c) * (top * 0.5)[..., None]
        elif kind == 'wire':
            col = INK * 0.55 + np.array([0.55, 0.55, 0.6]) * 0.45
        elif kind in ('line', 'arc', 'bolt'):  # glowing strokes: an ivory core in a coloured sleeve
            core = np.clip(ndimage.grey_erosion(m, size=(9, 9)), 0, 1)
            col = c + (IVORY - c) * (core * (0.85 if kind == 'bolt' else 0.55))[..., None]
        else:
            col = c
        k = (m * inside)[..., None]
        out = out * (1 - k) + np.clip(col, 0, 1) * k
    return np.clip(out, 0, 1), a


# ----------------------------------------------------------------------------------------------- cells, atlas

def cell(rgb, a, name):
    """A disc (S x S) down to a CELL cell: the disc at DISC of the cell, a soft halo of its colour round it."""
    n = int(round(CELL * DISC))
    small, sa = down(rgb, a, n)
    pad = (CELL - n) // 2
    C = np.zeros((CELL, CELL, 3))
    A = np.zeros((CELL, CELL))
    C[pad:pad + n, pad:pad + n] = small
    A[pad:pad + n, pad:pad + n] = sa
    pa, pb = parents(name)
    halo = blur(A, CELL * 0.022) * 0.55
    hc = np.ones((CELL, CELL, 3)) * ((SOUL[pa] + SOUL[pb]) / 2)
    rgb2, a2 = over(hc, halo * (1 - A), C, A)
    return rgb2, a2


def stats(atlas):
    """Measured from the shipped (lossy) atlas, for the tests: per tier and sigil, each soul colour's share of the
    screen's saturated, lit pixels (within 22 degrees of its hue), and the bold screen's dark and ivory shares (Maw's
    open mouth and fangs)."""
    out = {}
    yy, xx = np.mgrid[0:CELL, 0:CELL]
    d = np.hypot(yy + 0.5 - CELL / 2, xx + 0.5 - CELL / 2) / (CELL * DISC / 2)
    for t, tier in enumerate(TIERS):
        out[tier] = {}
        for i, name in enumerate(ORDER):
            c = atlas[t * CELL:(t + 1) * CELL, i * CELL:(i + 1) * CELL]
            scr = d < (INNER if tier == 'bold' else 0.78) - 0.03
            h, s, v = rgb2hsv(c[..., :3])
            lit = scr & (s > 0.4) & (v > 0.35)
            share = {}
            for soul, col in SOUL.items():
                dh = np.abs(((h - hue_of(col) + 0.5) % 1) - 0.5) * 360
                share[soul] = round(float((lit & (dh < 22)).sum() / max(1, lit.sum())), 3)
            L = lum(c[..., :3])
            out[tier][name] = {'hues': share, 'dark': round(float((scr & (L < 0.12)).sum() / scr.sum()), 3),
                               'ivory': round(float((scr & (L > 0.8) & (s < 0.35)).sum() / scr.sum()), 3)}
    return out


def build(src, preview=None):
    os.makedirs(OUT, exist_ok=True)
    atlas = np.zeros((CELL * len(TIERS), CELL * len(ORDER), 4), dtype=np.float64)
    for i, name in enumerate(ORDER):
        for t, fn in enumerate((detail, bold)):
            rgb, a = fn(src, name)
            c, ca = cell(rgb, a, name)
            atlas[t * CELL:(t + 1) * CELL, i * CELL:(i + 1) * CELL, :3] = c
            atlas[t * CELL:(t + 1) * CELL, i * CELL:(i + 1) * CELL, 3] = ca
        print('built', name)
    a8 = (np.clip(atlas, 0, 1) * 255 + 0.5).astype(np.uint8)
    a8[a8[..., 3] == 0, :3] = 0
    im = Image.fromarray(a8, 'RGBA')
    path = os.path.join(OUT, 'sigils.webp')
    im.save(path, 'WEBP', quality=88, method=6, alpha_quality=90)
    old = os.path.join(OUT, 'sigils.png')
    if os.path.exists(old):
        os.remove(old)
    meta = {'cell': CELL, 'order': ORDER, 'tiers': TIERS, 'boldBelow': BOLD_BELOW, 'disc': DISC, 'screen': INNER, 'colors': HEX,
            'stats': stats(np.asarray(Image.open(path).convert('RGBA'), dtype=np.float64) / 255)}
    with open(os.path.join(OUT, 'sigils.json'), 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')
    print('wrote', path, os.path.getsize(path), 'bytes')
    if preview:
        im.save(preview)
        print('preview', preview)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
