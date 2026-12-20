# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD v4 soul sigils (Deck). Turns Astra's green-screen cutouts of the rider's Midjourney sheet (mj/10-sigils.png ->
mj/cut/sigil-*.png) into one small pixel atlas the reels, the hand, the cards and the icons share.

    uv run tools/ripcord-art/sigils.py <dir with sigil-*.png> [preview.png]

For each sigil: key the green, find the socket's screen (the disc inside the iron ring), lift the glyph off the screen
(colour distance from the screen's own median, closed, holes filled, specks dropped), then repaint it in the soul
colour rule: every pixel goes onto a five-step ramp of its soul's colour by its brightness (ink-deep, shade, body,
light, ivory). A compound wears its two parents: a per-sigil rule picks which parent each pixel belongs to (Frenzy:
the blood is Blood, the jaws Maw; Grinder: the arcs are Volt, the jaws Maw; Banshee: the face is Blood, the waveform
Siren; Feedback: the bolt is Volt, the waveform Siren). The glyph is boxed down to MASTER px with premultiplied alpha,
cut to a hard edge and snapped to its ramps with no dither (the renderer boxes it down again to the socket size and
snaps to the same palette, so it stays one pixel style at any size).

Writes src/games/ripcord/render/sigils/sigils.png (8 cells of MASTER x MASTER in ORDER) + sigils.json (master, order,
per-sigil palette). The MJ originals and cutouts are reference art and are never committed.
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from key import chroma, load, resize_premul  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'src', 'games', 'ripcord', 'render', 'sigils')
MASTER = 48
ORDER = ['Maw', 'Blood', 'Volt', 'Siren', 'Frenzy', 'Grinder', 'Banshee', 'Feedback']

INK = (0x0c, 0x0a, 0x10)
IVORY = (0xff, 0xf4, 0xdc)
SOUL = {'Maw': (0xff, 0xa6, 0x30), 'Blood': (0xe8, 0x20, 0x3a), 'Volt': (0x45, 0xf0, 0xff), 'Siren': (0xb4, 0x5c, 0xff)}
PARENTS = {'Frenzy': ('Maw', 'Blood'), 'Grinder': ('Maw', 'Volt'), 'Banshee': ('Blood', 'Siren'), 'Feedback': ('Volt', 'Siren')}

# Per sigil: screen radius as a share of the ring's (crop), the glyph threshold (colour distance from the screen), and
# how much of the glyph's darkest brightness range to drop to ink.
TUNE = {
    'Maw': dict(r=0.66, thr=0.20),
    'Blood': dict(r=0.62, thr=0.20, open=6, largest=True),
    'Volt': dict(r=0.56, thr=0.30, largest=True),
    'Siren': dict(r=0.62, thr=0.22),
    'Frenzy': dict(r=0.70, thr=0.20, pale=0.5),
    'Grinder': dict(r=0.70, thr=0.20, pale=0.5),
    'Banshee': dict(r=0.66, thr=0.24),
    'Feedback': dict(r=0.68, thr=0.24),
}


def mix(a, b, k):
    return tuple(a[i] + (b[i] - a[i]) * k for i in range(3))


def ramp(c):
    """Five steps dark -> light: deep, shade, body, light, ivory-hot."""
    return [mix(c, INK, 0.72), mix(c, INK, 0.42), c, mix(c, IVORY, 0.45), mix(c, IVORY, 0.82)]


def lum(rgb):
    return rgb[..., 0] * 0.3 + rgb[..., 1] * 0.55 + rgb[..., 2] * 0.15


def sat(rgb):
    mx, mn = rgb.max(-1), rgb.min(-1)
    return (mx - mn) / np.maximum(mx, 1e-4)


def glyph(rgb, a, name):
    """The glyph's colour, mask and a 0/1 parent map (1 = the compound's second parent) on the cropped screen."""
    ys, xs = np.nonzero(a > 0.5)
    cy, cx = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
    R = min(ys.max() - ys.min(), xs.max() - xs.min()) / 2
    t = TUNE[name]
    r = R * t['r']
    y0, y1, x0, x1 = int(cy - r), int(cy + r), int(cx - r), int(cx + r)
    rgb = rgb[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]
    d = np.hypot(yy - cy, xx - cx) / r
    inside = d < 1
    blur = ndimage.uniform_filter(rgb, size=(5, 5, 1))
    ring = (d > 0.86) & (d < 1)
    bg = np.median(blur[ring], axis=0)
    dist = np.sqrt(((blur - bg) ** 2).sum(-1))
    m = inside & (dist > t['thr']) & (lum(blur) > lum(bg[None, None, :])[0, 0] - 0.02)
    m = ndimage.binary_opening(m, iterations=t.get('open', 3))
    m = ndimage.binary_closing(m, iterations=4)
    m = ndimage.binary_fill_holes(m)
    lab, n = ndimage.label(m)
    if n:
        sizes = ndimage.sum(m, lab, range(1, n + 1))
        keep = [i + 1 for i, s in enumerate(sizes) if s > 0.05 * m.sum()]
        if t.get('largest'):
            keep = [int(np.argmax(sizes)) + 1]
        m = np.isin(lab, keep)
    if 'band' in t:  # keep only a horizontal band of the glyph (Maw: the grin, the teeth read at socket size)
        ys = np.nonzero(m.any(1))[0]
        a0, a1 = ys.min() + t['band'][0] * np.ptp(ys), ys.min() + t['band'][1] * np.ptp(ys)
        rows = np.arange(m.shape[0])[:, None]
        m = m & (rows >= a0) & (rows <= a1)
    # Second-parent map for compounds.
    side = np.zeros(m.shape, dtype=np.float32)
    s, L = sat(blur), lum(blur)
    if name == 'Frenzy':  # blood (saturated red) is Blood
        side = ((blur[..., 0] > blur[..., 1] * 2.2) & (s > 0.55)).astype(np.float32)
    elif name == 'Grinder':  # arcs (cyan / white-hot blue) are Volt
        side = ((blur[..., 2] > blur[..., 0] * 1.05) & (L > 0.35)).astype(np.float32)
    elif name == 'Banshee':  # the face is Blood, the waveform round it Siren
        side = ((np.abs(xx - cx) / r) > 0.34).astype(np.float32)
    elif name == 'Feedback':  # the white bolt is Volt (first parent), the waveform Siren
        side = 1.0 - ((s < 0.35) & (L > 0.6)).astype(np.float32)
    side = ndimage.uniform_filter(side, size=7)
    return rgb, m.astype(np.float32), side


def jaw(name):
    """Maw's grin, simplified by hand from mj/10 (the painted jaw plates boxed down to a burger at socket size): a
    plated head, a seam, two lit eye slits, an ink mouth with big ivory fangs top and bottom. Grinder adds two cyan
    arcs across the plates. Returns (step map 0..4 or -1 for ink, mask, second-parent map) at S x S."""
    from PIL import ImageDraw
    U = 8
    S = MASTER * U
    def layer():
        return Image.new('L', (S, S), 0)
    def P(*xy):
        return [(x * U, y * U) for x, y in zip(xy[::2], xy[1::2])]
    head, lit, dark, mouth, teeth, eyes, arcs, arcHot = (layer() for _ in range(8))
    ImageDraw.Draw(head).rounded_rectangle([3 * U, 7 * U, 45 * U, 41 * U], radius=11 * U, fill=255)
    ImageDraw.Draw(lit).rounded_rectangle([5 * U, 8 * U, 43 * U, 15 * U], radius=6 * U, fill=255)
    d = ImageDraw.Draw(dark)
    d.rounded_rectangle([5 * U, 34 * U, 43 * U, 41 * U], radius=6 * U, fill=255)
    d.rectangle([23 * U, 7 * U, 25 * U, 18 * U], fill=255)  # the seam
    ImageDraw.Draw(mouth).polygon(P(4, 24, 12, 19, 24, 18, 36, 19, 44, 24, 36, 32, 24, 34, 12, 32), fill=255)
    td = ImageDraw.Draw(teeth)
    for x in (8, 14.5, 21, 27.5, 34, 40):  # upper fangs hang from the lip
        top = 18.4 + 0.9 * abs(x - 24) / 6
        td.polygon(P(x - 3, top, x + 3, top, x, top + 7.5), fill=255)
    for x in (11, 17.5, 24, 30.5, 37):  # lower fangs rise between them
        bot = 33.6 - 0.9 * abs(x - 24) / 6
        td.polygon(P(x - 3, bot, x + 3, bot, x, bot - 6.5), fill=255)
    ed = ImageDraw.Draw(eyes)
    ed.polygon(P(12, 12, 19, 13, 18, 15, 12, 14), fill=255)
    ed.polygon(P(36, 12, 29, 13, 30, 15, 36, 14), fill=255)
    blood = layer()
    if name == 'Frenzy':  # the jaws drink: blood floods the lower plate and runs off it in drips
        bd = ImageDraw.Draw(blood)
        bd.polygon(P(3, 30, 12, 33, 24, 35, 36, 33, 45, 30, 45, 38, 41, 41, 7, 41, 3, 38), fill=255)
        for x, ln in ((9, 5), (17, 8), (26, 6), (34, 9), (41, 4)):
            bd.rounded_rectangle([(x - 1.6) * U, 38 * U, (x + 1.6) * U, (41 + ln) * U], radius=int(1.6 * U), fill=255)
        bd.ellipse([3 * U, 6 * U, 11 * U, 12 * U], fill=255)
        bd.ellipse([38 * U, 8 * U, 44 * U, 13 * U], fill=255)
    if name == 'Grinder':
        ad, hd = ImageDraw.Draw(arcs), ImageDraw.Draw(arcHot)
        for pts in ((0, 10, 8, 14, 12, 9, 19, 13, 22, 9), (48, 30, 42, 33, 39, 29, 33, 36, 30, 33), (2, 40, 8, 36, 13, 42)):
            ad.line(P(*pts), fill=255, width=int(3.4 * U), joint='curve')
            hd.line(P(*pts), fill=255, width=int(1.3 * U), joint='curve')
    A = lambda im: np.asarray(im, dtype=np.float32) / 255 > 0.5  # noqa: E731
    head, lit, dark, mouth, teeth, eyes, arcs, arcHot, blood = map(A, (head, lit, dark, mouth, teeth, eyes, arcs, arcHot, blood))
    step = np.full((S, S), 2, dtype=np.int32)
    step[lit] = 3
    step[dark] = 1
    step[mouth] = -1
    step[teeth & mouth] = 4
    step[eyes] = 4
    side = np.zeros((S, S), dtype=np.float32)
    step[arcs] = 2
    step[arcHot] = 4
    side[arcs] = 1
    if name == 'Frenzy':
        wet = blood & ~(teeth & mouth)
        step[wet] = 2
        step[wet & (np.roll(blood, 2 * U, axis=0) == 0)] = 3  # a lit rim along the top of each run
        step[teeth & mouth & blood] = 1  # bloodied fang tips
        side[blood] = 1
        side[teeth & mouth & ~blood] = 0
    return step, (head | arcs | blood).astype(np.float32), side


def repaint(rgb, mask, side, name, step=None):
    """Glyph pixels -> their parent's ramp by normalised brightness (or a given step map, -1 = ink). Returns rgb and
    the palette used."""
    parents = PARENTS.get(name, (name, name))
    ra, rb = ramp(SOUL[parents[0]]), ramp(SOUL[parents[1]])
    if step is not None:
        out = np.zeros(step.shape + (3,), dtype=np.float32)
        out[...] = np.array(INK, dtype=np.float32) / 255
        for k in range(5):
            pick = np.where((side > 0.5)[..., None], np.array(rb[k]) / 255, np.array(ra[k]) / 255)
            out = np.where((step == k)[..., None], pick, out)
        return out, sorted(set(ra + rb + [INK]))
    # Flatten the painted texture first: at socket size it only reads as noise. A median over ~2 master px.
    sel = mask > 0.5
    ys, xs = np.nonzero(sel)
    k = max(3, int(round(max(np.ptp(ys), np.ptp(xs)) / MASTER * 2.2)) | 1)
    L = ndimage.median_filter(lum(rgb), size=k)
    lo, hi = np.percentile(L[sel], 6), np.percentile(L[sel], 97)
    v = np.clip((L - lo) / max(1e-3, hi - lo), 0, 1)
    # Bias toward the body tone: most of the glyph reads as its soul colour, extremes go deep or ivory.
    step = np.digitize(v, [0.14, 0.36, 0.74, 0.93])
    # Pale, unsaturated paint (teeth, the white-hot bolt) is ivory; the darkest (a mouth, a gap) is ink, so the
    # glyph keeps its big value shapes at socket size.
    sm = ndimage.median_filter(sat(rgb), size=k)
    step = np.where((sm < TUNE[name].get('pale', 0.32)) & (v > 0.5), 4, step)
    out = np.zeros(rgb.shape, dtype=np.float32)
    out[...] = np.array(INK, dtype=np.float32) / 255
    for k in range(5):
        ca, cb = np.array(ra[k]) / 255, np.array(rb[k]) / 255
        pick = np.where((side > 0.5)[..., None], cb, ca)
        out = np.where((step == k)[..., None], pick, out)
    out = np.where((v < 0.07)[..., None], np.array(INK, dtype=np.float32) / 255, out)
    pal = sorted(set(ra + rb + [INK]))
    return out, pal


def build(src, preview=None):
    os.makedirs(OUT, exist_ok=True)
    atlas = np.zeros((MASTER, MASTER * len(ORDER), 4), dtype=np.uint8)
    meta = {'master': MASTER, 'order': ORDER, 'palettes': {}}
    for i, name in enumerate(ORDER):
        if name in ('Maw', 'Grinder', 'Frenzy'):
            step, m, side = jaw(name)
            col, pal = repaint(None, m, side, name, step)
            g = col
        else:
            rgb, a = chroma(load(os.path.join(src, f'sigil-{name.lower()}.png')))
            g, m, side = glyph(rgb, a, name)
            col, pal = repaint(g, m, side, name)
        # Square box around the glyph with a margin, then down to MASTER (1 px kept free for the outline).
        ys, xs = np.nonzero(m > 0.5)
        cy, cx = (ys.min() + ys.max()) / 2, (xs.min() + xs.max()) / 2
        half = max(ys.max() - ys.min(), xs.max() - xs.min()) / 2 * (MASTER / (MASTER - 4))
        y0, x0 = int(round(cy - half)), int(round(cx - half))
        n = int(round(half * 2))
        pad = np.zeros((n, n, 3), dtype=np.float32)
        pm = np.zeros((n, n), dtype=np.float32)
        sy0, sx0 = max(0, y0), max(0, x0)
        sy1, sx1 = min(g.shape[0], y0 + n), min(g.shape[1], x0 + n)
        pad[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = col[sy0:sy1, sx0:sx1]
        pm[sy0 - y0:sy1 - y0, sx0 - x0:sx1 - x0] = m[sy0:sy1, sx0:sx1]
        small, sa = resize_premul(pad, pm, MASTER, MASTER)
        hard = sa >= 0.5
        lab, nl = ndimage.label(hard)
        if nl:
            sizes = ndimage.sum(hard, lab, range(1, nl + 1))
            hard = np.isin(lab, [j + 1 for j, z in enumerate(sizes) if z >= max(10, 0.03 * hard.sum())])
        P = np.array(pal, dtype=np.float32) / 255
        d = ((small[..., None, :] - P[None, None]) ** 2).sum(-1)
        snapped = P[d.argmin(-1)]
        cell = np.zeros((MASTER, MASTER, 4), dtype=np.uint8)
        cell[..., :3] = (snapped * 255 + 0.5).astype(np.uint8)
        cell[..., 3] = hard * 255
        cell[~hard, :3] = 0
        atlas[:, i * MASTER:(i + 1) * MASTER] = cell
        meta['palettes'][name] = ['#%02x%02x%02x' % tuple(int(round(v)) for v in c) for c in pal]
    Image.fromarray(atlas, 'RGBA').save(os.path.join(OUT, 'sigils.png'), optimize=True)
    with open(os.path.join(OUT, 'sigils.json'), 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')
    print('wrote', os.path.join(OUT, 'sigils.png'), os.path.getsize(os.path.join(OUT, 'sigils.png')), 'bytes')
    if preview:
        # Each sigil at the master and boxed down to 28 and 20 px (the drum size), scaled x4 nearest on the deck iron.
        im = Image.fromarray(atlas, 'RGBA')
        rows = []
        for s in (MASTER, 28, 20):
            row = Image.new('RGBA', (len(ORDER) * (MASTER + 8) * 4, (MASTER + 8) * 4), (27, 18, 48, 255))
            for i in range(len(ORDER)):
                c = im.crop((i * MASTER, 0, (i + 1) * MASTER, MASTER)).resize((s, s), Image.BOX)
                c = c.resize((s * 4, s * 4), Image.NEAREST)
                row.alpha_composite(c, (i * (MASTER + 8) * 4 + 16, 16))
            rows.append(row)
        sheet = Image.new('RGBA', (rows[0].width, sum(r.height for r in rows)))
        y = 0
        for r in rows:
            sheet.alpha_composite(r, (0, y))
            y += r.height
        sheet.convert('RGB').save(preview)
        print('preview', preview)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
