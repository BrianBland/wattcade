// The pixel-stage part of everything behind the level. The sky, the dead god, the city and the structures in front of
// it are drawn at full resolution under the stage (hires.ts). Over them the stage lays the haze that sits in front of
// the city (its foot's air bank, the drop into the dark, the foundry's glow) as smooth translucent fills (no dither),
// and the look's flat sky while a district's plates are still decoding.
import type { Stage } from '../run/types';
import { AIR } from './values';
import type { Scene } from './scenery';
import { playH, type View } from './stage';
import { CanvasCache, ctx2d, dither, makeCanvas, mod, type G } from './kit';
import { fadeFill } from './light';
import { HI, midPlace, ray, strip, type Horizon } from './hires';

/** A draw hook inside the parallax (see `Backdrop.draw`). `openSky`: the mid plate is a skyline with sky above it,
 *  not a solid wall (indoor sets). */
export type PlateHook = (g: G, depth: 'sky' | 'wall', openSky: boolean) => void;
/** The foundry floor's slow breath (still with motion off). */
const t0Pulse = (t: number, m: number) => (m ? 0.8 + 0.2 * Math.sin(t * 1.7) : 0.9);

export class Backdrop {
  private sky = new CanvasCache(3);

  /** The pixel-stage part of the backdrop. The sky, the god and the far and mid plates are drawn at full resolution
   *  under the stage (hires.ts); `hi` says they are, and the stage stays transparent there. Without them (a
   *  district whose plates are still decoding) the stage paints the look's sky as a fallback. `plate` draws at two
   *  depths: 'sky' between the far plate and the mid skyline (only here in the fallback; the painter gives Rite a
   *  layer for it in the hi-res pass), 'wall' just in front of the mid plate. */
  draw(g: G, s: Stage, v: View, scene: Scene, t: number, m: number, plate: PlateHook | undefined, hi: boolean, hz: Horizon) {
    const ph = playH(s);
    const camX = v.cx - v.ox; // camera in art px
    const camY = v.oy - v.cy;
    const { look, par } = scene;
    const openSky = look.outdoor;
    if (!hi) {
      this.skyFill(g, s, scene);
      plate?.(g, 'sky', openSky);
    }
    // god rays: only the Heart's bioluminescence and the dawn throw shafts (the megacity sky is overcast rain); first
    // on the stage, so the near layer stands in front of them
    if (scene.district === 'cathedral' || scene.district === 'daybreak') {
      const col = scene.district === 'cathedral' ? 0.8 : 1;
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const breathe = m ? 0.6 + 0.4 * Math.sin(t * (0.21 + i * 0.07) + i * 2.1) : 0.8;
        const x = mod(i * 157 + 60 - camX * 0.04, s.w + 160) - 80;
        const h = Math.round(ph * (0.85 + 0.1 * i));
        g.globalAlpha = 0.2 * breathe * col;
        g.drawImage(ray(14 + i * 9, h), Math.round(x) - Math.ceil(h * 0.42), -6);
      }
      g.restore();
    }
    plate?.(g, 'wall', openSky);

    if (!hi) {
      // the drop into the dark under the level
      this.band(g, look.abyss, 0, 0.85, Math.round(ph * 0.62), s.h - Math.round(ph * 0.62), s.w);
      return;
    }
    // over the hi-res plates: smooth translucent fills, stretched from 1-px strips (cheap: stage resolution, and the
    // stage is blitted anyway)
    g.save();
    g.imageSmoothingEnabled = true;
    const mm = HI.plates['mid-' + scene.set + '-' + scene.district];
    if (mm) {
      // a thin bank of the city's air at the mid plate's foot
      const mp = midPlace(mm, ph, camY, hz);
      g.drawImage(strip(AIR[scene.district].mid, 0, 0.12), 0, mp.bottom - ph * 0.3, s.w, ph * 0.32);
    }
    // the drop into the dark under the level: from the floor line down, so the city above it stays clear
    const dy = Math.round(hz.ground + ph * 0.02);
    g.drawImage(strip(look.abyss, 0, 0.6), 0, dy, s.w, s.h - dy);
    // the foundry's molten floor glows up out of the dark
    const gy = Math.round(hz.ground + ph * 0.04);
    if (look.hot && scene.district === 'foundry') {
      g.globalAlpha = t0Pulse(t, m);
      g.drawImage(strip(look.hot[1], 0, 0.36), 0, gy, s.w, s.h - gy);
    } else if (look.under) {
      // elsewhere the streets below do, in the colour that sets the district's own light off
      g.drawImage(strip(look.under, 0, 0.34), 0, gy, s.w, s.h - gy);
    }
    g.restore();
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
    this.sky.clear();
  }
}
