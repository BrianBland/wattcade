# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26"]
# ///
"""Shared RIPCORD art helpers for turning Grok originals into shipped pixel art (Paint, Blade and Bestiary use them).

    # in a sibling script run with `uv run tools/ripcord-art/<name>.py` (the script's folder is on sys.path):
    from key import load, chroma, has_chroma, resize_premul, resize_rgb, binary_alpha, palette_of, quantise, save

- load(path) -> float RGB HxWx3 in 0..1
- chroma(rgb) -> (despilled rgb, alpha) for #00FF00 backgrounds; has_chroma(rgb) says whether a plate is keyed
- resize_premul(rgb, a, w, h): area downscale with premultiplied alpha (no green fringe); resize_rgb for opaque art
- binary_alpha(a): hard pixel-art edges (>= 0.5), lone pixels dropped, pinholes filled
- palette_of(rgb, mask, n): adaptive median-cut palette of the opaque pixels; quantise(rgb, pal, spread): nearest
  palette colour after a 4x4 ordered-dither offset (spread ~0.03-0.06)
- save(path, rgb, alpha=None, lossless=True, quality=90): WebP (lossless for hard-edged art, lossy for soft skies)
"""
import os

import numpy as np
from PIL import Image

BAYER4 = (np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], dtype=np.float32) + 0.5) / 16 - 0.5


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
