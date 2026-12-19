// Everything behind the level: the far plate (sky, horizon and the dead god, which looms larger as the ride goes on),
// drifting cloud wisps, the mid plate, procedural near silhouettes, and haze between each depth. Each layer is a cached
// canvas mirrored end to end (seamless), blitted per frame at whole art pixels.
import type { Stage } from '../run/types';
import { MANIFEST, farOf, midOf } from './art';
import { NEAR_W, buildNear, nearInk } from './near';
import type { Scene } from './scenery';
import { playH, type View } from './stage';
import { CanvasCache, ctx2d, dither, makeCanvas, mix, mod, rgba, rng, type Canvas, type G } from './kit';

/** How much bigger the dead god's plate grows from the first stage to the last. */
export const GOD_GROW = 0.42;

function mirrored(src: CanvasImageSource, w: number, h: number, smooth: boolean): Canvas {
  const c = makeCanvas(w * 2, h),
    g = ctx2d(c);
  g.imageSmoothingEnabled = smooth;
  if (smooth) g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  g.save();
  g.translate(w * 2, 0);
  g.scale(-1, 1);
  g.drawImage(src, 0, 0, w, h);
  g.restore();
  return c;
}

/** Blit a horizontally looping canvas at scroll offset x (art px), top y. */
function loop(g: G, c: Canvas, x: number, y: number, W: number) {
  const P = c.width;
  let sx = Math.round(mod(x, P)) - P;
  for (; sx < W; sx += P) if (sx + P > 0) g.drawImage(c, sx, Math.round(y));
}

export class Backdrop {
  private far = new CanvasCache(3);
  private mid = new CanvasCache(3);
  private near = new CanvasCache(3);
  private sky = new CanvasCache(3);
  private clouds = new CanvasCache(3);

  draw(g: G, s: Stage, v: View, scene: Scene, progress: number, t: number, m: number) {
    const ph = playH(s);
    const camX = v.cx - v.ox; // camera in art px
    const camY = v.oy - v.cy;
    const { look, par } = scene;

    // --- far: sky, horizon, the god ---
    const fm = MANIFEST.sets[scene.set].far;
    const fimg = farOf(scene.set);
    if (fm && fimg) {
      const bucket = Math.round(progress * 6) / 6;
      const grow = fm.god ? 1 + GOD_GROW * bucket : 1;
      const k = ((s.h * 1.12) / fm.h) * grow;
      const W = Math.round(fm.w * k),
        H = Math.round(fm.h * k);
      const key = scene.set + '|' + W + 'x' + H;
      const c = this.far.get(key) ?? this.far.set(key, mirrored(fimg, W, H, true));
      const [gx, gy] = fm.god ?? [0.5, 0.5];
      let y0 = fm.god ? ph * 0.34 - gy * H : (s.h - H) / 2;
      y0 += camY * 0.035;
      y0 = Math.min(0, Math.max(s.h - H, y0));
      loop(g, c, -camX * par.far - (gx * W - s.w * 0.6), y0, s.w);
    } else this.skyFill(g, s, scene);

    // cloud wisps drift across the sky (outdoor) or smoke drifts under the vault (indoor)
    if (scene.look.outdoor) {
      const cl = this.cloudStrip(scene, s);
      g.globalAlpha = 0.5;
      loop(g, cl, -camX * (par.far + 0.02) - t * 4 * (m || 0.3), ph * 0.06 + camY * 0.05, s.w);
      g.globalAlpha = 1;
    }

    // haze over the horizon
    this.band(g, look.fog, 0, 0.32, Math.round(ph * 0.3), Math.round(ph * 0.75), s.w);

    // --- mid plate ---
    const mm = MANIFEST.sets[scene.set].mid;
    const mimg = midOf(scene.set);
    let midBottom = ph;
    if (mm && mimg) {
      const key = scene.set;
      const c = this.mid.get(key) ?? this.mid.set(key, mirrored(mimg, mm.w, mm.h, false));
      midBottom = Math.round(ph + ph * 0.06 + camY * 0.26);
      const y0 = midBottom - mm.h;
      loop(g, c, -camX * par.mid, y0, s.w);
      if (midBottom < s.h) {
        g.fillStyle = mm.base;
        g.fillRect(0, midBottom, s.w, s.h - midBottom);
      }
      // aerial perspective: the mid plate sits in the district's air
      g.fillStyle = rgba(look.fog, 0.16);
      g.fillRect(0, Math.max(0, y0), s.w, s.h - Math.max(0, y0));
    }
    this.band(g, look.fog, 0, 0.3, Math.round(midBottom - ph * 0.45), Math.round(ph * 0.5), s.w);

    // --- near silhouettes ---
    const nh = Math.round(ph * 0.92) + 40;
    const nkey = scene.district + scene.near + nh;
    const nc = this.near.get(nkey) ?? this.near.set(nkey, buildNear(look, scene.near, nh, hashKey(nkey)));
    const nb = Math.round(ph + 24 + camY * 0.52);
    loop(g, nc, -camX * par.near, nb - nh, s.w);
    if (nb < s.h) {
      g.fillStyle = nearInk(look);
      g.fillRect(0, nb, s.w, s.h - nb);
    }
    // the near layer stands in thinner air than the mid plate, but still in it
    g.fillStyle = rgba(look.fog, 0.1);
    g.fillRect(0, 0, s.w, s.h);
    // the drop into the dark under the level
    this.band(g, look.abyss, 0, 0.85, Math.round(ph * 0.62), s.h - Math.round(ph * 0.62), s.w);
    void NEAR_W;
  }

  /** Vertical alpha band of colour c from a0 (top) to a1 (bottom). */
  private band(g: G, c: string, a0: number, a1: number, y: number, h: number, w: number) {
    if (h <= 0) return;
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, rgba(c, a0));
    gr.addColorStop(1, rgba(c, a1));
    g.fillStyle = gr;
    g.fillRect(0, y, w, h);
  }

  private skyFill(g: G, s: Stage, scene: Scene) {
    const key = scene.district + s.w + 'x' + s.h;
    let c = this.sky.get(key);
    if (!c) {
      c = makeCanvas(s.w, s.h);
      const cg = ctx2d(c);
      const stops = scene.look.sky;
      const n = stops.length - 1;
      for (let i = 0; i < n; i++) {
        const y0 = Math.round((s.h * i) / n),
          y1 = Math.round((s.h * (i + 1)) / n);
        cg.fillStyle = stops[i];
        cg.fillRect(0, y0, s.w, y1 - y0);
        // dithered transition into the next stop
        for (let b = 0; b < 4; b++)
          dither(cg, stops[i + 1], (b + 1) / 5, 0, y0 + Math.round(((y1 - y0) * (b + 1)) / 5), s.w, Math.ceil((y1 - y0) / 5));
      }
      this.sky.set(key, c);
    }
    g.drawImage(c, 0, 0);
  }

  private cloudStrip(scene: Scene, s: Stage): Canvas {
    const key = scene.district + s.h;
    const hit = this.clouds.get(key);
    if (hit) return hit;
    const W = 768,
      H = Math.round(s.h * 0.5);
    const c = makeCanvas(W, H),
      g = ctx2d(c);
    const r = rng(hashKey(key));
    const [shadow, body, rim] = scene.look.cloud;
    for (let i = 0; i < 26; i++) {
      const cx = r() * W,
        cy = H * (0.1 + r() * 0.75),
        len = 30 + r() * 120,
        th = 2 + Math.round(r() * 4);
      for (const dx of [0, -W, W]) {
        // a long thin wisp: body with a rim on top and shadow below, ragged ends
        for (let x = 0; x < len; x++) {
          const k = Math.sin((x / len) * Math.PI);
          const hh = Math.max(1, Math.round(th * k + (r() < 0.2 ? 1 : 0)));
          const X = Math.round(cx + x + dx),
            Y = Math.round(cy + Math.sin(x * 0.05 + i) * 2);
          g.fillStyle = shadow;
          g.fillRect(X, Y + 1, 1, hh);
          g.fillStyle = body;
          g.fillRect(X, Y, 1, Math.max(1, hh - 1));
          if (k > 0.35 && (x + i) % 3) {
            g.fillStyle = rim;
            g.fillRect(X, Y - 1, 1, 1);
          }
        }
      }
    }
    return this.clouds.set(key, c);
  }

  dispose() {
    this.far.clear();
    this.mid.clear();
    this.near.clear();
    this.sky.clear();
    this.clouds.clear();
  }
}

export function hashKey(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
