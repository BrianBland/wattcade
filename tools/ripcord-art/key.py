# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""Shared RIPCORD art helpers for turning Grok originals into shipped pixel art (Paint, Blade and Bestiary use them).

    # in a sibling script run with `uv run tools/ripcord-art/<name>.py` (the script's folder is on sys.path):
    from key import load, chroma, has_chroma, resize_premul, resize_rgb, binary_alpha, palette_of, quantise, save, save_png

- load(path) -> float RGB HxWx3 in 0..1
- chroma(rgb) -> (despilled rgb, alpha) for #00FF00 backgrounds; has_chroma(rgb) says whether a plate is keyed
- resize_premul(rgb, a, w, h): area downscale with premultiplied alpha (no green fringe); resize_rgb for opaque art
- binary_alpha(a): hard pixel-art edges (>= 0.5), lone pixels dropped, pinholes filled
- palette_of(rgb, mask, n): adaptive median-cut palette of the opaque pixels; quantise(rgb, pal, spread): nearest
  palette colour after a 4x4 ordered-dither offset (spread ~0.03-0.06)
- save(path, rgb, alpha=None, lossless=True, quality=90): WebP (lossless for hard-edged art, lossy for soft skies)
- save_png(path, rgba): the same pixels as a palette PNG when they have at most 256 colours, else an RGBA PNG
"""
import io
import json
import os

import numpy as np
from PIL import Image

BAYER4 = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], dtype=np.float32) + 0.5) / 16 - 0.5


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


def load(path):
    im = Image.open(path).convert('RGB')
    return np.asarray(im, dtype=np.float32) / 255.0


def chroma(rgb):
    """Alpha from green dominance, despilled colour. rgb float HxWx3."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    key = g - np.maximum(r, b)
    # pure key ~ 1.0; anti-aliased edge 0.15..0.55; real content (moss, glass) rarely above 0.12
    a = np.clip((0.5 - key) / (0.5 - 0.16), 0.0, 1.0)
    out = rgb.copy()
    spill = np.maximum(0.0, g - np.maximum(r, b) * 1.02)
    out[..., 1] = g - spill * (a < 1)  # despill only where keyed
    out[..., 1] = np.where(a < 0.999, np.minimum(out[..., 1], np.maximum(r, b)), out[..., 1])
    return out, a


def has_chroma(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    return float(((g > 0.8) & (r < 0.25) & (b < 0.25)).mean()) > 0.02


def resize_premul(rgb, a, w, h):
    """Area downscale with premultiplied alpha (keyed green never bleeds into edges)."""
    pm = np.concatenate([rgb * a[..., None], a[..., None]], axis=-1)
    chans = []
    for c in range(4):
        im = Image.fromarray(pm[..., c].astype(np.float32), mode='F')
        chans.append(np.asarray(im.resize((w, h), Image.BOX), dtype=np.float32))
    pm2 = np.stack(chans, axis=-1)
    a2 = pm2[..., 3]
    rgb2 = pm2[..., :3] / np.maximum(a2[..., None], 1e-4)
    return np.clip(rgb2, 0, 1), np.clip(a2, 0, 1)


def resize_rgb(rgb, w, h, flt=Image.BOX):
    im = Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.resize((w, h), flt), dtype=np.float32) / 255.0


def binary_alpha(a):
    m = a >= 0.5
    # drop lone pixels (fewer than 2 opaque 4-neighbours) and fill lone holes
    n = np.zeros(m.shape, dtype=np.int32)
    n[1:, :] += m[:-1, :]
    n[:-1, :] += m[1:, :]
    n[:, 1:] += m[:, :-1]
    n[:, :-1] += m[:, 1:]
    m = np.where(m & (n < 2), False, m)
    m = np.where(~m & (n >= 4), True, m)
    return m


def palette_of(rgb, mask, n):
    pts = rgb[mask] if mask is not None else rgb.reshape(-1, 3)
    if len(pts) == 0:
        return np.zeros((1, 3), dtype=np.float32)
    side = int(np.ceil(np.sqrt(len(pts))))
    pad = np.zeros((side * side, 3), dtype=np.float32)
    pad[: len(pts)] = pts
    pad[len(pts):] = pts[0]
    im = Image.fromarray((pad.reshape(side, side, 3) * 255).astype(np.uint8))
    q = im.quantize(colors=n, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    pal = np.array(q.getpalette()[: n * 3], dtype=np.float32).reshape(-1, 3) / 255.0
    used = np.unique(np.asarray(q))
    return pal[used]


def quantise(rgb, pal, spread):
    """Nearest palette colour after a 4x4 ordered-dither offset of `spread` (0..1 units)."""
    h, w, _ = rgb.shape
    by = np.tile(BAYER4, (h // 4 + 1, w // 4 + 1))[:h, :w]
    x = rgb + by[..., None] * spread
    flat = x.reshape(-1, 3)
    out = np.empty_like(flat)
    step = 65536
    for i in range(0, len(flat), step):
        d = ((flat[i:i + step, None, :] - pal[None, :, :]) ** 2).sum(-1)
        out[i:i + step] = pal[d.argmin(1)]
    return out.reshape(h, w, 3)


def save(path, rgb, alpha=None, lossless=True, quality=90):
    arr = (np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)
    if alpha is not None:
        arr = np.concatenate([arr, (alpha.astype(np.uint8) * 255)[..., None]], axis=-1)
        arr[alpha == 0, :3] = 0
        im = Image.fromarray(arr, 'RGBA')
    else:
        im = Image.fromarray(arr, 'RGB')
    if lossless:
        im.save(path, 'WEBP', lossless=True, quality=100, method=6, exact=False)
    else:
        im.save(path, 'WEBP', quality=quality, method=6)
    return os.path.getsize(path)


def save_png(path, rgba):
    """uint8 HxWx4 -> PNG. Up to 256 distinct RGBA colours go into a palette with a tRNS table (under half the bytes),
    kept only if it decodes to the very same RGBA; otherwise a plain RGBA PNG."""
    # as 0xAABBGGRR numbers the colours sort by alpha, so tRNS lists only the ones that are not opaque
    colours, idx = np.unique(rgba.view('<u4'), return_inverse=True)
    if len(colours) <= 256:
        pal = colours.view(np.uint8).reshape(-1, 4)
        im = Image.fromarray(idx.reshape(rgba.shape[:2]).astype(np.uint8))
        im.putpalette(pal[:, :3].tobytes())
        buf = io.BytesIO()
        im.save(buf, 'PNG', optimize=True, transparency=pal[pal[:, 3] < 255, 3].tobytes())
        if np.array_equal(np.asarray(Image.open(buf).convert('RGBA')), rgba):
            with open(path, 'wb') as f:
                f.write(buf.getvalue())
            return
    Image.fromarray(rgba, 'RGBA').save(path, optimize=True)


def pack_atlas(parts, width, colours, master, path):
    """Shelf-pack {name: {rgb, a, pivots}} into path.png + path.json with one shared palette. Returns (atlas, meta)."""
    pal = palette_of(np.concatenate([p['rgb'][p['a'] >= 0.4] for p in parts.values()]), None, colours)
    x = y = shelf = 0
    rects = {}
    for n in sorted(parts, key=lambda k: -parts[k]['a'].shape[0]):
        h, w = parts[n]['a'].shape
        if x + w + 1 > width:
            x, y, shelf = 0, y + shelf + 1, 0
        rects[n] = (x, y, w, h)
        x += w + 1
        shelf = max(shelf, h)
    atlas = np.zeros((y + shelf, width, 4), dtype=np.uint8)
    meta = {'master': master, 'parts': {}}
    for n, (x, y, w, h) in rects.items():
        p = parts[n]
        atlas[y:y + h, x:x + w, :3] = (quantise(p['rgb'], pal, 0.0) * 255 + 0.5).astype(np.uint8)
        # Eight alpha levels are plenty for the runtime threshold and keep the PNG small.
        atlas[y:y + h, x:x + w, 3] = (np.round(p['a'] * 7) / 7 * 255 + 0.5).astype(np.uint8)
        meta['parts'][n] = {'rect': [x, y, w, h], 'pivots': {k: [round(c, 2) for c in v] for k, v in p['pivots'].items()}}
        print(' ', n, meta['parts'][n])
    atlas[atlas[..., 3] == 0, :3] = 0
    save_png(path + '.png', atlas)
    with open(path + '.json', 'w') as f:
        json.dump(meta, f, separators=(',', ':'))
    print(path, atlas.shape, os.path.getsize(path + '.png'), 'bytes')
    return atlas, meta
