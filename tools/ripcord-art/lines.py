# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""RIPCORD: the distant skyline of each district, between its dead god and its city. It is the city's own plate at half
the size, lost in the air of the far plate behind it, its foot fading into the mist. Run it after hires.py (it reads the
shipped plates).

    uv run tools/ripcord-art/lines.py [--out src/games/ripcord/render/paint/art/hi] [--only a,b]

Output: `line-<set>-<district>.webp` and `lines` in hi.json.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
W = 1000
HAZE = 0.6  # the share of the air over the city's own colours
FOOT = (0.55, 0.95)  # it fades out over these rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=os.path.join(ROOT, 'src/games/ripcord/render/paint/art/hi'))
    ap.add_argument('--only', default=None)
    o = ap.parse_args()
    mpath = os.path.join(o.out, 'hi.json')
    with open(mpath) as f:
        manifest = json.load(f)
    lines = manifest.setdefault('lines', {})
    for k in [k[4:] for k in manifest['plates'] if k.startswith('mid-')]:
        if o.only and k.split('-')[1] not in o.only.split(','):
            continue
        mid = Image.open(os.path.join(o.out, f'mid-{k}.webp')).convert('RGBA')
        far = np.asarray(Image.open(os.path.join(o.out, f'far-{k}.webp')).convert('RGB'), dtype=np.float32) / 255
        h = round(mid.height * W / mid.width)
        im = np.asarray(mid, dtype=np.float32) / 255
        pm = np.concatenate([im[..., :3] * im[..., 3:], im[..., 3:]], -1)
        pm = np.asarray(Image.fromarray((pm * 255 + 0.5).astype(np.uint8), 'RGBA').resize((W, h), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.8)), dtype=np.float32) / 255
        a = pm[..., 3:]
        c = np.where(a > 0.004, pm[..., :3] / np.maximum(a, 0.004), 0)
        # the air it stands in: the far plate's own at the height of its roofs, a little under it in value
        n = far.shape[0]
        air = far[round(n * 0.3):round(n * 0.62)].reshape(-1, 3).mean(0)
        lum = (c @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
        c = c * 0.65 + lum * 0.35
        c = c * (1 - HAZE) + air * 0.86 * HAZE
        y = np.linspace(0, 1, h, dtype=np.float32)
        t = np.clip((y - FOOT[0]) / (FOOT[1] - FOOT[0]), 0, 1)
        a = a * (1 - t * t * (3 - 2 * t))[:, None, None]
        rows = np.where((a[..., 0] >= 0.5).any(1))[0]
        out = Image.fromarray((np.clip(np.concatenate([c, a], -1), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
        path = os.path.join(o.out, f'line-{k}.webp')
        out.save(path, 'WEBP', quality=62, method=6, alpha_quality=70)
        lines[k] = {'w': W, 'h': h, 'top': int(rows[0]), 'foot': round(h * FOOT[1]), 'bytes': os.path.getsize(path)}
        print(f'  {k:18s} {W}x{h} {os.path.getsize(path) / 1024:.0f} KiB')
    with open(mpath, 'w') as f:
        json.dump(manifest, f, indent=1)


if __name__ == '__main__':
    main()
