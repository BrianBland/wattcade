// RIPCORD v3 Rite: the sky plates (`art/sky.png`, tools/ripcord-art/rite.py from Grok's 54-sky-moons sheet, keyed and
// quantised to small pixel-art masters): the blood moon (Blood), the gold moon (Maw), and the storm-cloud bank (Volt)
// with its lightning veins on a layer of their own, lit only when a bolt strikes. `plate` scales a part to the size the
// stage draws it at (2×2 box halvings, then one smooth step), cuts the alpha hard and caches it; `level` 1..3 is a
// Bayer-dithered fade (`ditherKeep`, shared with every sprite fade). Renderer-only (canvas).
import skyUrl from './art/sky.png';
import { loadImage } from '../paint/kit';
import meta from './art/sky.json';
import { ditherCopy } from '../rig/fxAtlas';
import { CanvasCache } from '../paint/kit';
import { makeCanvas, releaseCanvas, type Canvas } from './pix';

type SkyName = keyof typeof meta.parts;
const parts = meta.parts as Record<SkyName, { rect: number[] }>;
type Ctx2 = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

class SkyAtlas {
  private img: HTMLImageElement | null = null;
  private loading: Promise<void> | null = null;
  private cache = new CanvasCache<Canvas>(24);

  get ready() {
    return !!this.img;
  }
  load(): Promise<void> {
    return (this.loading ??= loadImage(skyUrl).then((im) => {
      this.img = im;
    }));
  }
  release() {
    this.cache.clear();
  }

  /** `name` scaled to w × h stage px, hard alpha, faded to dither `level` (4 = full); null until the art loads. */
  plate(name: SkyName, w: number, h: number, level = 4): Canvas | null {
    if (!this.img) {
      void this.load();
      return null;
    }
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    const key = `${name}|${w}|${h}|${level}`;
    return this.cache.get(key) ?? this.cache.set(key, level >= 4 ? this.build(name, w, h) : ditherCopy(this.plate(name, w, h, 4)!, level));
  }

  private build(name: SkyName, w: number, h: number): Canvas {
    const [rx, ry, rw, rh] = parts[name].rect;
    let src: Canvas | HTMLImageElement = this.img!;
    let sx = rx,
      sy = ry,
      sw = rw,
      sh = rh;
    // halve while the part is more than twice the target (each halving a 2×2 box average)
    while (sw >= w * 2 && sh >= h * 2) {
      const nw = Math.ceil(sw / 2),
        nh = Math.ceil(sh / 2);
      const c = makeCanvas(nw, nh);
      const g = c.getContext('2d') as Ctx2;
      g.imageSmoothingEnabled = true;
      g.drawImage(src as CanvasImageSource, sx, sy, sw, sh, 0, 0, nw, nh);
      if (src !== this.img) releaseCanvas(src as Canvas);
      src = c;
      sx = sy = 0;
      sw = nw;
      sh = nh;
    }
    const out = makeCanvas(w, h);
    const g = out.getContext('2d', { willReadFrequently: true }) as Ctx2;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src as CanvasImageSource, sx, sy, sw, sh, 0, 0, w, h);
    if (src !== this.img) releaseCanvas(src as Canvas);
    // hard alpha: a pixel is sky art or it isn't
    const im = g.getImageData(0, 0, w, h);
    const d = im.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 128 ? 255 : 0;
    g.putImageData(im, 0, 0);
    return out;
  }
}

export const skyAtlas = new SkyAtlas();
