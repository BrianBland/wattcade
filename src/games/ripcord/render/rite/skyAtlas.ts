// RIPCORD v3 Rite: the sky plates (`art/sky.png`, tools/ripcord-art/rite.py from Grok's 54-sky-moons sheet, keyed and
// quantised to small pixel-art masters): the blood moon (Blood), the gold moon (Wolf), and the storm-cloud bank (Storm)
// with its lightning veins on a layer of their own, lit only when a bolt strikes. `plate` scales a part to the size the
// stage draws it at (2×2 box halvings, then one smooth step), cuts the alpha hard and caches it; `level` 1..3 is a
// Bayer-dithered fade (`ditherKeep`, shared with every sprite fade). Renderer-only (canvas).
import skyUrl from './art/sky.png';
import meta from './art/sky.json';
import { ditherKeep } from '../rig/fxAtlas';
import { makeCanvas, releaseCanvas, type Canvas } from './pix';

export type SkyName = keyof typeof meta.parts;
const parts = meta.parts as Record<SkyName, { rect: number[] }>;
const MAX_CACHED = 24;
type Ctx2 = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

class SkyAtlas {
  private img: HTMLImageElement | null = null;
  private loading: Promise<void> | null = null;
  private cache = new Map<string, Canvas>();

  get ready() {
    return !!this.img;
  }
  get size() {
    return this.cache.size;
  }
  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = new Promise<void>((ok) => {
      if (typeof Image === 'undefined') return ok();
      const im = new Image();
      im.onload = () => {
        this.img = im;
        ok();
      };
      im.onerror = () => ok();
      im.src = skyUrl;
    });
    return this.loading;
  }
  release() {
    for (const c of this.cache.values()) releaseCanvas(c);
    this.cache.clear();
  }
  /** The part's master aspect (h / w). */
  aspect(name: SkyName) {
    const r = parts[name].rect;
    return r[3] / r[2];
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
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const out = level >= 4 ? this.build(name, w, h) : this.fade(this.plate(name, w, h, 4)!, level);
    this.cache.set(key, out);
    while (this.cache.size > MAX_CACHED) {
      const k = this.cache.keys().next().value as string;
      releaseCanvas(this.cache.get(k));
      this.cache.delete(k);
    }
    return out;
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

  private fade(full: Canvas, level: number): Canvas {
    const w = full.width,
      h = full.height;
    const out = makeCanvas(w, h);
    const g = out.getContext('2d', { willReadFrequently: true }) as Ctx2;
    g.drawImage(full as CanvasImageSource, 0, 0);
    const im = g.getImageData(0, 0, w, h);
    const d = im.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!ditherKeep(x, y, level)) d[(y * w + x) * 4 + 3] = 0;
    g.putImageData(im, 0, 0);
    return out;
  }
}

export const skyAtlas = new SkyAtlas();
