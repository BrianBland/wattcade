// The painter's light and air. Behind the actors (called from back()): volumetric shafts from stained glass, the
// light pass (pixel pools at windows, torches, candles and lamps), the hero's foot pool, prop flames and sword
// contacts. In front of them: ground fog, weather particles, fast foreground silhouettes, and the grade.
// Every light and haze is a few flat dithered bands baked at its final pixel size (light.ts), never a smooth
// gradient scaled up, and nothing additive is drawn over the actors. Per frame is blits and a few dozen rects.
import type { PropKind, RunFrame, Stage } from '../run/types';
import type { ChunkArt, Light } from './solids';
import type { Scene } from './scenery';
import { playH, type View } from './stage';
import { CanvasCache, ctx2d, hash3, line, makeCanvas, mix, mod, rect, rng, type Canvas, type G } from './kit';
import { poolCanvas, steppedCanvas, stops } from './light';
import { gradeOf } from './values';

const SOUL_LIGHT: Record<string, string> = { Maw: '#ffd576', Blood: '#ff4869', Volt: '#75f5fa', Siren: '#dca4ff' };
const FORE_W = 2048;
/** The district's colour, laid soft-light over the stage. A light hand (it was 0.14): more, and every sign on the street
 *  bends to the one hue. */
export const GRADE_K = 0.06;
/** Light of the flame-carrying breakables, like the static candles and lamps (a hot core at the flame, behind the
 *  sprite): height of the flame over the feet and radius (u), strength, colour ('glow' = the district's lamp colour;
 *  the reliquary keeps its own gold). */
const PROP_LIGHT: Partial<Record<PropKind, { y: number; r: number; k: number; c: string }>> = {
  candelabra: { y: 0.95, r: 2.2, k: 0.55, c: 'glow' },
  lantern: { y: 0.55, r: 1.9, k: 0.5, c: 'glow' },
  reliquary: { y: 0.45, r: 1.6, k: 0.42, c: '#ffd98a' },
};

export class Atmosphere {
  private glows = new CanvasCache(48);
  private misc = new CanvasCache(12);

  /** A pixel pool of light (light.ts): n flat bands with dithered seams, `hot` adds a pale core band. Radii snap to
   *  even art px so a zoom or a flicker reuses a handful of cached sprites; drawn 1:1, centred on (x, y). */
  private pool(g: G, c: string, x: number, y: number, rx: number, ry: number, n: number, hot: boolean) {
    const RX = Math.max(2, Math.round(rx / 2) * 2),
      RY = Math.max(2, Math.round(ry / 2) * 2);
    const key = c + '|' + RX + 'x' + RY + '|' + n + (hot ? 'h' : '');
    const sp = this.glows.get(key) ?? this.glows.set(key, poolCanvas({ rx: RX, ry: RY, c, core: hot ? mix(c, '#ffffff', 0.4) : undefined, n, a: 1 }));
    g.drawImage(sp, Math.round(x) - RX, Math.round(y) - RY);
  }

  /** A shaft of stained-glass light at its final size: a trapezoid widening downward, leaning right (0.45 px per px
   *  down), fading in three dithered bands with tapered sides. */
  private shaft(c: string, ww: number, hh: number): Canvas {
    const key = 'shaft' + c + ww + 'x' + hh;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const lean = 0.45;
    const fall: ReadonlyArray<readonly [number, number]> = [
      [0, 1],
      [0.6, 0.36],
      [1, 0],
    ];
    const cv = steppedCanvas(Math.ceil(ww + hh * lean) + 2, hh, c, 0.5, 3, (x, y) => {
      const t = y / hh;
      const w = (ww * (10 + 22 * t)) / 32;
      const cx = ww / 2 + y * lean;
      const side = 1 - Math.abs(x - cx) / (w / 2);
      return side <= 0 ? 0 : stops(fall, t) * Math.min(1, side * 2.2);
    });
    return this.misc.set(key, cv);
  }

  private fogStrip(scene: Scene, h: number): Canvas {
    const key = 'fog' + scene.district + h;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const W = 512;
    const r = rng(h * 31 + scene.district.length);
    // ground mist is the city's cool air, not the pink sky (it sits over the stage, which must stay dark)
    const air = mix(gradeOf(scene.district, 'mid').air, scene.look.fog, 0.35);
    const blobs: Array<[number, number, number]> = [];
    for (let i = 0; i < 22; i++) blobs.push([r() * W, h * (0.35 + r() * 0.5), 20 + r() * 50]);
    // banks of mist (wrapping at the strip's ends) over a base that thickens to the floor, in two dithered bands
    const cv = steppedCanvas(W, h, air, 0.2, 2, (x, y) => {
      let a = y > h * 0.55 ? (0.16 * (y - h * 0.55)) / (h * 0.45) : 0;
      for (const [bx, by, rad] of blobs) {
        let dx = Math.abs(x - bx);
        if (dx > W / 2) dx = W - dx;
        const d = Math.hypot(dx, y - by) / rad;
        if (d < 1) a += 0.16 * (1 - d);
      }
      return Math.min(1, a / 0.3);
    });
    return this.misc.set(key, cv);
  }

  /** Foreground silhouettes: a scrap bank along the bottom with bollards, guard rails and junk; cables (tendrils in
   *  the Heart) hanging from the top. */
  private fore(scene: Scene, s: Stage): Canvas {
    const ph = playH(s);
    const key = 'fore' + scene.district + scene.near + ph;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const H = ph,
      cv = makeCanvas(FORE_W, H),
      g = ctx2d(cv);
    const r = rng(ph * 7 + scene.near.length * 131);
    const ink = mix(scene.look.abyss, scene.look.mid[0], 0.25);
    const rim = mix(scene.look.mid[2], scene.look.fog, 0.4);
    const heart = scene.look.key === 'cathedral';
    const glow = scene.look.hot?.[1] ?? scene.look.glow;
    // a ragged bank of scrap and grit, tall enough to close the floor of the frame
    for (let x = 0; x < FORE_W; x += 2) {
      const hh = Math.max(2, Math.round(7 + 3 * Math.sin(x * 0.013) + 2 * Math.sin(x * 0.051 + 1) + r() * 2));
      rect(g, ink, x, H - hh, 2, hh);
      if (r() < 0.3) rect(g, rim, x, H - hh, 2, 1);
    }
    for (let x = 30; x < FORE_W - 40; x += 40 + r() * 160) {
      const kind = r();
      const X = Math.round(x);
      if (kind < 0.3) {
        if (heart) {
          // a rib curving up out of the floor
          for (let i = 0; i < 16; i++) rect(g, ink, X + Math.round(Math.sin(i * 0.12) * 8), H - 8 - i * 1.4, 4 - (i >> 3), 2);
          rect(g, rim, X, H - 20, 1, 8);
        } else {
          // a steel bollard with a lit cap
          const h = 12 + Math.round(r() * 8);
          rect(g, ink, X, H - h, 6, h);
          rect(g, rim, X, H - h, 1, h - 4);
          rect(g, mix(glow, ink, 0.45), X, H - h - 1, 6, 2);
        }
      } else if (kind < 0.55 && !heart) {
        // a guard rail on short posts
        const n = 3 + Math.round(r() * 4);
        for (let i = 0; i <= n; i++) rect(g, ink, X + i * 9, H - 16, 2, 16);
        rect(g, ink, X - 2, H - 17, n * 9 + 6, 4);
        rect(g, rim, X - 2, H - 17, n * 9 + 6, 1);
      } else if (kind < 0.75) {
        // a cable (a tendril in the Heart) sagging from the top
        const len = 20 + Math.round(r() * ph * 0.25);
        for (let y = 0; y < len; y += 2) rect(g, ink, X + Math.round(Math.sin(y * 0.06) * (heart ? 3 : 1)), y, 2, 2);
        if (heart) {
          rect(g, ink, X - 2, len, 6, 5);
          rect(g, mix(glow, ink, 0.4), X, len + 2, 2, 1);
        } else rect(g, ink, X - 2, len, 6, 3);
      } else {
        // a junk heap: plates, a tyre, a bent rod
        for (let i = 0; i < 18; i++) {
          const bx = X + Math.round(r() * 30),
            bw = 3 + Math.round(r() * 7),
            bh = 2 + Math.round(r() * 8);
          rect(g, ink, bx, H - 7 - bh, bw, bh + 7);
          rect(g, rim, bx, H - 7 - bh, bw, 1);
        }
        if (!heart && r() < 0.6) line(g, ink, X + 10, H - 14, X + 18 + Math.round(r() * 10), H - 26);
      }
    }
    return this.misc.set(key, cv);
  }

  /** The hero's environmental light, drawn BEHIND the actors: a warm pool on the surface under his feet and the
   *  flash of each sword contact thrown onto the stage behind the victim. The backlight behind his body and his rim
   *  light belong to the rig (Impact), so there is one of each. */
  focal(
    g: G,
    s: Stage,
    v: View,
    scene: Scene,
    frame: RunFrame,
    solids: ReadonlyArray<{ x0: number; x1: number; top: number; topR?: number }>,
    since: (at: number) => number,
    t: number,
    m: number,
    dim: (x: number, y: number) => number = () => 1,
  ) {
    const { look } = scene;
    const u = v.u;
    const h = frame.hero;
    g.globalCompositeOperation = 'lighter';
    // the surface under the hero: the highest top at or just below his feet
    let gy = -Infinity;
    for (const b of solids) {
      if (h.x < b.x0 || h.x > b.x1) continue;
      const top = b.topR === undefined ? b.top : b.top + ((b.topR - b.top) * (h.x - b.x0)) / (b.x1 - b.x0);
      if (top <= h.y + 0.15 && top > gy) gy = top;
    }
    const drop = h.y - gy;
    if (drop < 2.5) {
      const k = 1 - Math.max(0, drop) / 2.5;
      const [px, py] = v.toScreen(h.x + 0.2, gy);
      g.globalAlpha = 0.34 * k;
      this.pool(g, look.glow, px, py, u * 1.9, Math.max(3, u * 0.42), 3, false);
    }
    // breakables that carry a flame (Run's presentation-only props, drawn by Impact): their pool of light on the
    // stage behind them, in this district's light, which flares as the blade breaks them and then dies
    for (const f of frame.foes) {
      const L = f.prop ? PROP_LIGHT[f.prop] : undefined;
      if (!L) continue;
      let k = L.k;
      if (f.reaction === 'dead' || f.reaction === 'launched') {
        const s = f.reactionS;
        k = s < 0.08 ? L.k * (1 + 1.4 * (s / 0.08)) : L.k * 2.4 * Math.max(0, 1 - (s - 0.08) / 0.4);
        if (k <= 0) continue;
      } else if (m) k *= 0.88 + 0.12 * Math.sin(t * 9 + f.id * 1.7);
      const [lx, ly] = v.toScreen(f.x, f.y + L.y);
      const R = u * L.r;
      if (lx + R < 0 || lx - R > s.w || ly + R < 0 || ly - R > s.h) continue;
      g.globalAlpha = Math.min(1, k * 0.62 * dim(lx, ly));
      this.pool(g, L.c === 'glow' ? look.glow : L.c, lx, ly, R * 0.5, R * 0.5, 3, true);
    }
    // sword contacts: a small light on the stage behind the victim, only where the blade meets a body that is on
    // stage (no light on swings at air), at most 1 u across so it never re-blobs Impact's silhouette flash; it ages
    // in shown time, so it holds through the hitstop
    for (const st of frame.strikes) {
      if (!st.victims.some((id) => frame.foes.some((f) => f.id === id))) continue;
      const dt = since(st.contactAt);
      if (dt < -0.02 || dt > 0.22) continue;
      const k = (1 - Math.max(0, dt) / 0.22) * (0.22 + 0.06 * st.weight) * (m ? 1 : 0.5);
      const [cx, cy] = v.toScreen(h.x + (st.reach ?? 0.9), h.y + 0.6);
      const c = SOUL_LIGHT[st.soul ?? ''] ?? '#ffe6a0';
      const R = u * Math.min(1, 0.6 + 0.13 * st.weight);
      g.globalAlpha = Math.min(1, k * 1.2);
      this.pool(g, c, cx, cy, R, R, 2, false);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  /** `grade`: false when the painter grades the presented world at full resolution instead (painter over()). */
  draw(g: G, s: Stage, v: View, scene: Scene, frame: RunFrame, arts: readonly ChunkArt[], t: number, m: number, grade = true) {
    const ph = playH(s);
    const camX = v.cx - v.ox,
      camY = v.oy - v.cy;
    const { look } = scene;
    const u = v.u;

    void arts;
    // --- ground fog rolling past the actors' feet ---
    const fh = Math.round(ph * 0.45);
    const fog = this.fogStrip(scene, fh);
    const fy = Math.round(ph - fh + 10 + camY * 0.9);
    const fx = -camX * 1.15 - t * 6 * (m || 0.3);
    {
      const P = fog.width;
      for (let x = Math.round(mod(fx, P)) - P; x < s.w; x += P) g.drawImage(fog, x, fy);
    }

    // --- weather ---
    this.weather(g, s, scene, camX, camY, t, m, frame.speed);

    // --- foreground silhouettes, fast: pinned to the bottom of the play area (above the HUD, never under it) ---
    const fc = this.fore(scene, s);
    {
      const P = fc.width;
      const y = Math.round(ph - fc.height + 3);
      for (let x = Math.round(mod(-camX * scene.par.fore, P)) - P; x < s.w; x += P) g.drawImage(fc, x, y);
    }

    // --- grade (no vignette: its stepped rings read as circles over the sky; MJ 01 has none) ---
    if (!grade) return;
    g.globalCompositeOperation = 'soft-light';
    g.globalAlpha = GRADE_K;
    g.fillStyle = look.grade;
    g.fillRect(0, 0, s.w, s.h);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  /** Stained-glass shafts falling from the windows, drawn behind the play band (back() darkens them where the
   *  actors play), additive. */
  shafts(g: G, s: Stage, v: View, arts: readonly ChunkArt[], t: number, m: number) {
    const u = v.u;
    g.globalCompositeOperation = 'lighter';
    for (const a of arts)
      for (const [x, y, w, c] of a.shafts) {
        const [sx, sy] = v.toScreen(x, y);
        if (sx < -120 || sx > s.w + 60) continue;
        const ww = Math.max(8, Math.round(w * u * 2.2)),
          hh = Math.round(u * 5.5);
        const breathe = m ? 0.85 + 0.15 * Math.sin(t * 0.7 + x) : 1;
        g.globalAlpha = 0.24 * breathe;
        g.drawImage(this.shaft(c, ww, hh), Math.round(sx - ww * 0.15), Math.round(sy));
      }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  /** The light pass, behind the actors and over the level: a pixel pool at every window, torch, candle and lamp.
   *  Flames flicker in alpha; windows are a faint two-band spill (their panes are already lit). */
  lights(g: G, s: Stage, v: View, arts: readonly ChunkArt[], t: number, m: number, dim: (x: number, y: number) => number = () => 1) {
    g.globalCompositeOperation = 'lighter';
    for (const a of arts) for (const L of a.lights) this.light(g, L, v, s, t, m, dim);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private light(g: G, L: Light, v: View, s: Stage, t: number, m: number, dim: (x: number, y: number) => number) {
    const [x, y] = v.toScreen(L.x, L.y);
    const R = L.r * v.u;
    if (x + R < 0 || x - R > s.w || y + R < 0 || y - R > s.h) return;
    let k = L.k;
    if (m && (L.kind === 'torch' || L.kind === 'candle' || L.kind === 'lamp')) {
      const f = Math.sin(t * 11 + L.seed) * 0.5 + Math.sin(t * 17.3 + L.seed * 1.7) * 0.5;
      k *= 0.85 + 0.15 * f;
    }
    // flames throw a tight pool (a row of candles must not merge into one cloud); windows a faint wider spill
    const win = L.kind === 'window';
    g.globalAlpha = Math.min(1, k * (win ? 0.3 : 0.5) * dim(x, y));
    const r = win ? R * 0.8 : R * 0.5;
    this.pool(g, L.c, x, y, r, r, win ? 2 : 3, !win);
  }

  private weather(g: G, s: Stage, scene: Scene, camX: number, camY: number, t: number, m: number, speed: number) {
    const { look } = scene;
    const W = s.w + 40,
      H = s.h + 40;
    const kind = look.weather;
    const n = kind === 'rain' ? 90 : kind === 'motes' ? 50 : 70;
    const sp = m ? 1 : 0.25;
    for (let i = 0; i < n; i++) {
      const a = hash3(i, 1),
        b = hash3(i, 2),
        c = hash3(i, 3);
      const depth = 0.6 + c * 0.9; // parallax
      let x: number, y: number;
      switch (kind) {
        case 'rain': {
          x = mod(a * W - camX * depth - t * 90 * sp, W) - 20;
          y = mod(b * H + t * 320 * sp * depth - camY * depth, H) - 20;
          const len = Math.round(3 + depth * 3);
          g.globalAlpha = 0.25 + 0.3 * c;
          line(g, mix(look.sky[5], '#d8e4ee', 0.5), x, y, x - Math.round(len * 0.35), y + len);
          break;
        }
        case 'embers': {
          x = mod(a * W - camX * depth + Math.sin(t * 1.3 + i) * 6 * sp, W) - 20;
          y = mod(b * H - t * (20 + 30 * c) * sp - camY * depth, H) - 20;
          const fl = m ? 0.5 + 0.5 * Math.sin(t * 9 + i * 2.1) : 0.8;
          g.globalAlpha = 0.5 + 0.5 * fl;
          rect(g, c > 0.6 ? look.lit[2] : look.lit[c > 0.3 ? 0 : 1], x, y, c > 0.85 ? 2 : 1, 1);
          break;
        }
        case 'motes': {
          x = mod(a * W - camX * depth + Math.sin(t * 0.4 + i) * 10 * sp, W) - 20;
          y = mod(b * H + Math.cos(t * 0.3 + i * 1.3) * 8 * sp - camY * depth, H) - 20;
          g.globalAlpha = 0.25 + 0.35 * c;
          rect(g, mix(look.lit[2], look.fog, 0.3), x, y, 1, 1);
          break;
        }
        case 'petals': {
          x = mod(a * W - camX * depth - t * 14 * sp, W) - 20;
          y = mod(b * H + t * (10 + 12 * c) * sp - camY * depth, H) - 20;
          g.globalAlpha = 0.6;
          rect(g, c > 0.5 ? look.cloth[1] : look.lit[2], x, y, 2, 1);
          break;
        }
        default: {
          // ash: slow grey-pink flakes
          x = mod(a * W - camX * depth - t * 8 * sp + Math.sin(t * 0.8 + i) * 4 * sp, W) - 20;
          y = mod(b * H + t * (8 + 10 * c) * sp - camY * depth, H) - 20;
          g.globalAlpha = 0.35 + 0.35 * c;
          rect(g, c > 0.5 ? mix(look.bone[2], look.fog, 0.4) : look.fog, x, y, c > 0.8 ? 2 : 1, 1);
        }
      }
    }
    // wind streaks at speed
    if (speed > 0.55 && m) {
      const k = (speed - 0.55) / 0.45;
      for (let i = 0; i < 14; i++) {
        const y = Math.round(hash3(i, 9) * s.h);
        const x = mod(hash3(i, 8) * W * 2 - t * 900 - camX * 1.8, W * 2) - W * 0.5;
        g.globalAlpha = 0.18 * k;
        rect(g, look.bone[3], x, y, Math.round(18 + 30 * hash3(i, 7) * k), 1);
      }
    }
    g.globalAlpha = 1;
  }

  /** Deck's tease spotlight (see Painter.spot): darken the stage by k toward c everywhere but a pixel pool of radius
   *  r around (x, y) (stage px), whose edge steps in three dithered bands. One cached sprite + four rects. */
  spot(g: G, s: Stage, x: number, y: number, r: number, k: number, c = '#000000') {
    if (k <= 0) return;
    const R = Math.max(4, Math.round(r / 2) * 2);
    const key = 'spot' + c + R;
    const sp =
      this.glows.get(key) ??
      this.glows.set(key, steppedCanvas(R * 2 + 1, R * 2 + 1, c, 1, 3, (px, py) => Math.min(1, Math.pow(Math.hypot(px - R, py - R) / R, 1.3))));
    const X = Math.round(x) - R,
      Y = Math.round(y) - R,
      S = R * 2 + 1;
    g.save();
    g.globalAlpha = Math.min(1, k);
    g.drawImage(sp, X, Y);
    g.fillStyle = c;
    g.fillRect(0, 0, s.w, Math.max(0, Y));
    g.fillRect(0, Y + S, s.w, Math.max(0, s.h - Y - S));
    g.fillRect(0, Y, Math.max(0, X), S);
    g.fillRect(X + S, Y, Math.max(0, s.w - X - S), S);
    g.restore();
  }

  dispose() {
    this.glows.clear();
    this.misc.clear();
  }
}
