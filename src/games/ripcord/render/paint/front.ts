// Everything in front of the actors: volumetric shafts from stained glass, the dynamic light pass (additive glows at
// windows, torches, candles, lamps and sword contacts), ground fog, weather particles, fast foreground silhouettes,
// and the colour grade with a vignette. Glow sprites and fog are cached; per frame is blits and a few dozen rects.
import type { PropKind, RunFrame, Stage } from '../run/types';
import type { ChunkArt, Light } from './solids';
import type { Scene } from './scenery';
import { playH, type View } from './stage';
import { CanvasCache, ctx2d, hash3, line, makeCanvas, mix, mod, rect, rgba, rng, type Canvas, type G } from './kit';
import { gradeOf } from './values';

const SOUL_LIGHT: Record<string, string> = { Wolf: '#ffd576', Blood: '#ff4869', Storm: '#75f5fa', Bell: '#dca4ff' };
const FORE_W = 2048;
/** Light of the flame-carrying breakables, like the static candles and lamps (a hot core at the flame, behind the
 *  sprite): height of the flame over the feet and radius (u), strength, colour ('glow' = the district's lamp colour;
 *  the reliquary keeps its own gold). */
const PROP_LIGHT: Partial<Record<PropKind, { y: number; r: number; k: number; c: string }>> = {
  candelabra: { y: 0.95, r: 2.2, k: 0.55, c: 'glow' },
  lantern: { y: 0.55, r: 1.9, k: 0.5, c: 'glow' },
  reliquary: { y: 0.45, r: 1.6, k: 0.42, c: '#ffd98a' },
};

export class Atmosphere {
  private glows = new CanvasCache(24);
  private misc = new CanvasCache(12);

  /** Additive glow sprite: a soft disc of colour c, radius 32 px (scaled at draw); `soft` has no hot core. */
  private glow(c: string, soft = false): Canvas {
    const key = c + (soft ? 's' : '');
    const hit = this.glows.get(key);
    if (hit) return hit;
    const S = 64,
      cv = makeCanvas(S, S),
      g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    // a window's own glass is already lit, so its glow is hollow: it spills round the frame and onto the wall
    // without washing the colour out of the panes
    gr.addColorStop(0, soft ? rgba(c, 0.06) : rgba(mix(c, '#ffffff', 0.35), 0.9));
    gr.addColorStop(soft ? 0.26 : 0.18, rgba(c, soft ? 0.34 : 0.55));
    gr.addColorStop(0.5, rgba(c, 0.16));
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
    return this.glows.set(key, cv);
  }

  private shaft(c: string): Canvas {
    const key = 'shaft' + c;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const W = 32,
      H = 128,
      cv = makeCanvas(W, H),
      g = cv.getContext('2d')!;
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, rgba(c, 0.5));
    gr.addColorStop(0.6, rgba(c, 0.18));
    gr.addColorStop(1, rgba(c, 0));
    g.fillStyle = gr;
    // a trapezoid widening downward with soft sides
    for (let y = 0; y < H; y++) {
      const w = 10 + (y / H) * 22;
      g.globalAlpha = 1;
      g.fillRect(W / 2 - w / 2, y, w, 1);
    }
    return this.misc.set(key, cv);
  }

  private fogStrip(scene: Scene, h: number): Canvas {
    const key = 'fog' + scene.district + h;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const W = 512,
      cv = makeCanvas(W, h),
      g = cv.getContext('2d')!;
    const r = rng(h * 31 + scene.district.length);
    // ground mist is the city's cool air, not the pink sky (it sits over the stage, which must stay dark)
    const air = mix(gradeOf(scene.district, 'mid').air, scene.look.fog, 0.35);
    for (let i = 0; i < 22; i++) {
      const x = r() * W,
        y = h * (0.35 + r() * 0.5),
        rad = 20 + r() * 50;
      for (const dx of [0, -W, W]) {
        const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, rad);
        gr.addColorStop(0, rgba(air, 0.16));
        gr.addColorStop(1, rgba(air, 0));
        g.fillStyle = gr;
        g.fillRect(x + dx - rad, y - rad, rad * 2, rad * 2);
      }
    }
    const base = g.createLinearGradient(0, h * 0.55, 0, h);
    base.addColorStop(0, rgba(air, 0));
    base.addColorStop(1, rgba(air, 0.16));
    g.fillStyle = base;
    g.fillRect(0, 0, W, h);
    return this.misc.set(key, cv);
  }

  /** Foreground silhouettes: rubble, railings and grave markers along the bottom, chains and vines from the top. */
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
    // a ragged bottom bank
    for (let x = 0; x < FORE_W; x += 2) {
      const hh = Math.max(1, Math.round(4 + 3 * Math.sin(x * 0.013) + 2 * Math.sin(x * 0.051 + 1) + r() * 2));
      rect(g, ink, x, H - hh, 2, hh);
      if (r() < 0.3) rect(g, rim, x, H - hh, 2, 1);
    }
    for (let x = 30; x < FORE_W - 40; x += 40 + r() * 160) {
      const kind = r();
      const X = Math.round(x);
      if (kind < 0.3) {
        // grave marker / broken post
        const h = 10 + Math.round(r() * 10);
        rect(g, ink, X, H - h, 7, h);
        rect(g, ink, X - 3, H - h + 4, 13, 3);
        rect(g, rim, X, H - h, 1, h - 6);
      } else if (kind < 0.55) {
        // iron railing
        const n = 4 + Math.round(r() * 6);
        for (let i = 0; i < n; i++) {
          rect(g, ink, X + i * 5, H - 15, 2, 15);
          rect(g, ink, X + i * 5, H - 18, 2, 2);
          rect(g, rim, X + i * 5, H - 18, 1, 1);
        }
        rect(g, ink, X, H - 12, n * 5, 2);
      } else if (kind < 0.75) {
        // hanging chain from the top
        const len = 20 + Math.round(r() * ph * 0.25);
        for (let y = 0; y < len; y += 3) rect(g, ink, X + (y % 6 ? 0 : -1), y, y % 6 ? 1 : 3, 3);
        rect(g, ink, X - 2, len, 5, 4);
      } else {
        // a rubble heap
        for (let i = 0; i < 18; i++) {
          const bx = X + Math.round(r() * 30),
            bw = 3 + Math.round(r() * 7),
            bh = 2 + Math.round(r() * 8);
          rect(g, ink, bx, H - 5 - bh, bw, bh + 5);
          rect(g, rim, bx, H - 5 - bh, bw, 1);
        }
      }
    }
    return this.misc.set(key, cv);
  }

  private vignette(s: Stage): Canvas {
    const key = 'vig' + s.w + 'x' + s.h;
    const hit = this.misc.get(key);
    if (hit) return hit;
    const cv = makeCanvas(s.w, s.h),
      g = cv.getContext('2d')!;
    const ph = playH(s);
    const gr = g.createRadialGradient(s.w / 2, ph * 0.48, Math.min(s.w, ph) * 0.35, s.w / 2, ph * 0.48, Math.max(s.w, s.h) * 0.75);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.62)');
    g.fillStyle = gr;
    g.fillRect(0, 0, s.w, s.h);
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
      const RX = u * 1.9,
        RY = Math.max(3, u * 0.42);
      g.globalAlpha = 0.42 * k;
      g.drawImage(this.glow(look.glow, true), px - RX, py - RY, RX * 2, RY * 2);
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
      g.globalAlpha = Math.min(1, k);
      g.drawImage(this.glow(L.c === 'glow' ? look.glow : L.c), lx - R, ly - R, R * 2, R * 2);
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
      g.globalAlpha = Math.min(1, k);
      g.drawImage(this.glow(c, true), cx - R, cy - R, R * 2, R * 2);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  draw(g: G, s: Stage, v: View, scene: Scene, frame: RunFrame, arts: readonly ChunkArt[], t: number, m: number) {
    const ph = playH(s);
    const camX = v.cx - v.ox,
      camY = v.oy - v.cy;
    const { look } = scene;
    const u = v.u;

    // --- volumetric shafts and the light pass (additive) ---
    g.globalCompositeOperation = 'lighter';
    for (const a of arts)
      for (const [x, y, w, c] of a.shafts) {
        const [sx, sy] = v.toScreen(x, y);
        if (sx < -120 || sx > s.w + 60) continue;
        const sh = this.shaft(c);
        const ww = Math.max(8, w * u * 2.2),
          hh = u * 5.5;
        const breathe = m ? 0.85 + 0.15 * Math.sin(t * 0.7 + x) : 1;
        g.globalAlpha = 0.24 * breathe;
        g.setTransform(1, 0, 0.45, 1, sx - ww * 0.15, sy);
        g.drawImage(sh, 0, 0, ww, hh);
        g.setTransform(1, 0, 0, 1, 0, 0);
      }
    for (const a of arts) for (const L of a.lights) this.light(g, L, v, s, t, m);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';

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

    // --- grade + vignette ---
    g.globalCompositeOperation = 'soft-light';
    g.globalAlpha = 0.14;
    g.fillStyle = look.grade;
    g.fillRect(0, 0, s.w, s.h);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.drawImage(this.vignette(s), 0, 0);
  }

  private light(g: G, L: Light, v: View, s: Stage, t: number, m: number) {
    const [x, y] = v.toScreen(L.x, L.y);
    const R = L.r * v.u;
    if (x + R < 0 || x - R > s.w || y + R < 0 || y - R > s.h) return;
    let k = L.k;
    if (m && (L.kind === 'torch' || L.kind === 'candle' || L.kind === 'lamp')) {
      const f = Math.sin(t * 11 + L.seed) * 0.5 + Math.sin(t * 17.3 + L.seed * 1.7) * 0.5;
      k *= 0.85 + 0.15 * f;
    }
    g.globalAlpha = Math.min(1, k * (L.kind === 'window' ? 0.55 : 0.8));
    g.drawImage(this.glow(L.c, L.kind === 'window'), x - R, y - R, R * 2, R * 2);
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
          line(g, look.lit[1], x, y, x - Math.round(len * 0.35), y + len);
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

  dispose() {
    this.glows.clear();
    this.misc.clear();
  }
}
