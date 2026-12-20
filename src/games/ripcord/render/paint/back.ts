// Everything behind the level: the far plate (sky, horizon and the dead god, which looms larger as the ride goes on),
// the mid plate, procedural near silhouettes, and haze between each depth. Each layer is a cached
// canvas mirrored end to end (seamless), blitted per frame at whole art pixels.
import type { Stage } from '../run/types';
import { MANIFEST, midBase, plateOf, sizeOf } from './art';
import { gradeOf } from './values';
import { NEAR_W, buildNear, nearInk } from './near';
import type { Scene } from './scenery';
import { playH, type View } from './stage';
import { CanvasCache, ctx2d, dither, makeCanvas, mix, mod, rng, type Canvas, type G } from './kit';
import { fadeFill, steppedCanvas, stops } from './light';

/** A draw hook inside the parallax (see `Backdrop.draw`). `openSky`: the mid plate is a skyline with sky above it,
 *  not a solid wall (indoor sets, the foundry, the ossuary ferry). */
export type PlateHook = (g: G, depth: 'sky' | 'wall', openSky: boolean) => void;
const WALL_MIDS = new Set(['heart']);

/** How much bigger the dead god's plate grows from the first stage to the last (in GOD_STEPS steps, each plate
 *  rebuilt crisp at its size, never scaled). */
export const GOD_GROW = 0.3;
export const GOD_STEPS = 3;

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

/** The turning points of a seamless "ping-pong" walk across a plate w px wide: forward to the right edge, back to a
 *  random point, forward again... and finally back to 0, so the strip wraps. Every turn is a mirror axis, so every
 *  join is seamless, while landmarks come round at irregular spacings instead of every 2w (review: the mid plates
 *  repeated every ~782 px). Pure; exported for the test. */
export function pingPong(w: number, seed: number, turns = 6): number[] {
  const r = rng(seed);
  const pts = [0, w];
  let at = w;
  for (let i = 0; i < turns; i++) {
    // alternate: back to a point in the left 15-60 %, forward to the right 55-100 % (segments >= 25 % of w)
    const back = i % 2 === 0;
    const next = back ? Math.round(w * (0.12 + r() * 0.45)) : Math.round(w * (0.62 + r() * 0.38));
    if (Math.abs(next - at) < w * 0.25) continue;
    pts.push(next);
    at = next;
  }
  // end walking backward into 0: either a turn or a continuation, and the wrap (forward out of 0) is a mirror axis
  pts.push(0);
  return pts;
}

function walked(src: CanvasImageSource, w: number, h: number, seed: number): Canvas {
  const pts = pingPong(w, seed);
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.abs(pts[i] - pts[i - 1]);
  const c = makeCanvas(total, h),
    g = ctx2d(c);
  g.imageSmoothingEnabled = false;
  let x = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i],
      n = Math.abs(b - a);
    if (b > a) g.drawImage(src, a, 0, n, h, x, 0, n, h);
    else {
      g.save();
      g.translate(x + n, 0);
      g.scale(-1, 1);
      g.drawImage(src, b, 0, n, h, 0, 0, n, h);
      g.restore();
    }
    x += n;
  }
  return c;
}

/** The near layer's upper reaches sit in the city's air (arches and spires soften with height, the feet stay dark),
 *  so it steps back from the stage instead of reading as a heavy flat cut-out. */
function hazed(c: Canvas, air: string): Canvas {
  const g = ctx2d(c);
  g.globalCompositeOperation = 'source-atop';
  fadeFill(
    g,
    air,
    [
      [0, 0.5],
      [0.35, 0.22],
      [0.7, 0],
      [1, 0],
    ],
    0,
    0,
    c.width,
    c.height,
    4,
  );
  g.globalCompositeOperation = 'source-over';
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

  /** `plate` draws at two depths: 'sky' between the far plate and the mid skyline, 'wall' just in front of the mid
   *  plate (Rite's Afterimage takes the sky over an open skyline, the wall where the mid plate is a solid wall). */
  draw(g: G, s: Stage, v: View, scene: Scene, progress: number, t: number, m: number, plate?: PlateHook) {
    const ph = playH(s);
    const camX = v.cx - v.ox; // camera in art px
    const camY = v.oy - v.cy;
    const { look, par } = scene;

    // --- far: sky, horizon, the god (crisp at the stage's own size; it grows a step at a time with the ride) ---
    const fm = MANIFEST.sets[scene.set].far;
    const bucket = Math.round(Math.max(0, Math.min(1, progress)) * GOD_STEPS) / GOD_STEPS;
    const grow = fm?.god ? 1 + GOD_GROW * bucket : 1;
    const fsz = sizeOf('far', scene.set, s.h, ph, grow);
    const fimg = fsz ? plateOf('far', scene.set, scene.district, fsz.w, fsz.h) : undefined;
    if (fm && fsz && fimg) {
      const W = fsz.w,
        H = fsz.h;
      const key = scene.set + scene.district + '|' + W + 'x' + H;
      const c = this.far.get(key) ?? this.far.set(key, mirrored(fimg, W, H, false));
      const [gx, gy] = fm.god ?? [0.5, 0.5];
      // the god sits high in the sky band, above the mid skyline; the plate's horizon colour fills below it
      let y0 = fm.god ? ph * 0.27 - gy * H : (s.h - H) / 2;
      y0 += camY * 0.035;
      y0 = Math.min(0, fm.god ? y0 : Math.max(s.h - H, y0));
      loop(g, c, -camX * par.far - (gx * W - s.w * 0.62), y0, s.w);
      const yb = Math.round(y0 + H);
      if (yb < s.h) {
        g.fillStyle = this.horizon(c);
        g.fillRect(0, yb, s.w, s.h - yb);
      }
    } else this.skyFill(g, s, scene);

    // cloud wisps drift across the sky (outdoor) or smoke drifts under the vault (indoor)
    // god rays fanning down from the sky (outdoor) or the clerestory (indoor), breathing slowly
    this.rays(g, s, scene, camX, t, m);

    // the district's air over the horizon, a step lighter than the far air: the far city sits back behind a veil
    // and the darker mid city in front of it separates from it (aerial perspective, iter-2 depth note)
    const fg = gradeOf(scene.district, 'far');
    const veil = fg.map ? mix(fg.air, fg.map[fg.map.length - 2], 0.3) : fg.air;
    this.band(g, veil, 0, 0.3, Math.round(ph * 0.35), Math.round(ph * 0.7), s.w);

    const openSky = look.outdoor && !WALL_MIDS.has(scene.set);
    plate?.(g, 'sky', openSky);

    // --- mid plate ---
    const mm = MANIFEST.sets[scene.set].mid;
    const msz = sizeOf('mid', scene.set, s.h, ph);
    const mimg = msz ? plateOf('mid', scene.set, scene.district, msz.w, msz.h) : undefined;
    let midBottom = ph;
    if (mm && msz && mimg) {
      const key = scene.set + scene.district + '|' + msz.h;
      const c = this.mid.get(key) ?? this.mid.set(key, walked(mimg, msz.w, msz.h, hashKey(scene.set)));
      midBottom = Math.round(ph * 1.25 + camY * 0.26);
      const y0 = midBottom - msz.h;
      loop(g, c, -camX * par.mid, y0, s.w);
      if (midBottom < s.h) {
        g.fillStyle = midBase(scene.set, scene.district);
        g.fillRect(0, midBottom, s.w, s.h - midBottom);
      }
    }
    // a thin bank of the city's air at the mid plate's foot separates it from the near architecture
    this.band(g, gradeOf(scene.district, 'mid').air, 0, 0.35, Math.round(midBottom - ph * 0.4), Math.round(ph * 0.45), s.w);
    plate?.(g, 'wall', openSky);

    // --- near silhouettes: the district's shipped strip (the roofs' poles and wires) or procedural ---
    const nsz = sizeOf('near', scene.set, s.h, ph);
    const nimg = nsz ? plateOf('near', scene.set, scene.district, nsz.w, nsz.h) : undefined;
    if (nsz && nimg) {
      const key = scene.set + scene.district + '|n' + nsz.h;
      const nc = this.near.get(key) ?? this.near.set(key, mirrored(nimg, nsz.w, nsz.h, false));
      const nb = Math.round(ph + 18 + camY * 0.52);
      loop(g, nc, -camX * par.near, nb - nsz.h, s.w);
      if (nb < s.h) {
        g.fillStyle = nearInk(look);
        g.fillRect(0, nb, s.w, s.h - nb);
      }
    } else {
      const nh = Math.round(ph * 0.92) + 40;
      const nkey = scene.district + scene.near + nh;
      const nc = this.near.get(nkey) ?? this.near.set(nkey, hazed(buildNear(look, scene.near, nh, hashKey(nkey)), gradeOf(scene.district, 'mid').air));
      const nb = Math.round(ph + 24 + camY * 0.52);
      loop(g, nc, -camX * par.near, nb - nh, s.w);
      if (nb < s.h) {
        g.fillStyle = nearInk(look);
        g.fillRect(0, nb, s.w, s.h - nb);
      }
    }
    // the drop into the dark under the level
    this.band(g, look.abyss, 0, 0.85, Math.round(ph * 0.62), s.h - Math.round(ph * 0.62), s.w);
    // the foundry's molten floor glows up out of the dark
    if (look.hot && scene.district === 'foundry') {
      const pulse = m ? 0.8 + 0.2 * Math.sin(t * 1.7) : 0.9;
      g.globalCompositeOperation = 'lighter';
      this.band(g, look.hot[1], 0, 0.42 * pulse, Math.round(ph * 0.72), s.h - Math.round(ph * 0.72), s.w);
      g.globalCompositeOperation = 'source-over';
    }
    void NEAR_W;
  }

  private rayC = new CanvasCache(4);
  /** A god ray at its final size: a soft-sided beam leaning left as it falls (0.42 px per px), fading down in three
   *  dithered bands (light.ts), drawn 1:1 so it never bands into scaled steps. */
  private ray(w: number, h: number): Canvas {
    const key = w + 'x' + h;
    const hit = this.rayC.get(key);
    if (hit) return hit;
    const lean = 0.42,
      ox = Math.ceil(h * lean);
    const fall: ReadonlyArray<readonly [number, number]> = [
      [0, 1],
      [0.55, 0.4],
      [1, 0],
    ];
    const c = steppedCanvas(w + ox + 1, h, '#ffebcd', 0.55, 3, (x, y) => {
      const px = x - ox + y * lean;
      if (px < 0 || px >= w) return 0;
      return Math.sin((Math.PI * (px + 0.5)) / w) * stops(fall, y / h);
    }, undefined, false, false);
    return this.rayC.set(key, c);
  }
  private rays(g: G, s: Stage, scene: Scene, camX: number, t: number, m: number) {
    // v4: the megacity sky is overcast rain; only the Heart's bioluminescence and the dawn throw shafts
    if (scene.district !== 'cathedral' && scene.district !== 'daybreak') return;
    const ph = playH(s);
    const col = scene.district === 'cathedral' ? 0.8 : 1;
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const breathe = m ? 0.6 + 0.4 * Math.sin(t * (0.21 + i * 0.07) + i * 2.1) : 0.8;
      const x = mod(i * 157 + 60 - camX * 0.04, s.w + 160) - 80;
      const h = Math.round(ph * (0.85 + 0.1 * i));
      const c = this.ray(14 + i * 9, h);
      g.globalAlpha = 0.2 * breathe * col;
      g.drawImage(c, Math.round(x) - Math.ceil(h * 0.42), -6);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private horizons = new WeakMap<Canvas, string>();
  /** The colour along a plate's bottom row (what continues below it). */
  private horizon(c: Canvas): string {
    let h = this.horizons.get(c);
    if (!h) {
      const d = c.getContext('2d')!.getImageData(0, c.height - 1, Math.min(64, c.width), 1).data;
      let r = 0,
        gg = 0,
        b = 0;
      const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) {
        r += d[i];
        gg += d[i + 1];
        b += d[i + 2];
      }
      h = `rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(b / n)})`;
      this.horizons.set(c, h);
    }
    return h;
  }

  /** Vertical alpha band of colour c from a0 (top) to a1 (bottom), in dithered steps. */
  private band(g: G, c: string, a0: number, a1: number, y: number, h: number, w: number) {
    if (h <= 0) return;
    fadeFill(
      g,
      c,
      [
        [0, a0],
        [1, a1],
      ],
      0,
      y,
      w,
      h,
      4,
    );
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

  dispose() {
    this.far.clear();
    this.mid.clear();
    this.near.clear();
    this.sky.clear();
    this.rayC.clear();
  }
}

export function hashKey(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
