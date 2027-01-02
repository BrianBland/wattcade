// What his blows are worth, where they land. Every cut and every strike of the hand's that lands on a heavy or a boss
// throws its number off it (sim/v8.ts `hit` and the heavy's own cuts), and a heavy carries its guard and the time it
// has left over its head: the race he is in, read off the foe and not off the HUD. Design units; `mark` is where the foe
// stands on screen this frame (renderer.ts, like `heroFocus`).
import type { Soul } from '../sim/types';
import type { V8View } from '../sim/v8';
import { ivory } from './art';
import { outlined } from './hudKit';
import { IRON, mix } from './reelsArt';
import { colorOf } from './sigils';
import { shownHit } from './v8View';

type G = CanvasRenderingContext2D;
export type FoeMark = { x: number; y: number };

type Float = { at: number; text: string; soul: Soul | null; size: number; dx: number; dy: number; lane: number };
const LIFE = 0.85,
  MAX = 14;

export function createHits() {
  let floats: Float[] = [];
  let last = { t: -1, hit: 0, heavy: 0, landed: 0, cuts: 0 };
  let lane = 0;
  const add = (t: number, n: number, soul: Soul | null, size: number) => {
    lane = (lane + 1) % 5;
    floats.push({ at: t, text: String(shownHit(n)), soul, size, dx: 0, dy: 0, lane });
    if (floats.length > MAX) floats = floats.slice(-MAX);
  };
  return {
    /** Read this frame's blows. `rev`: the ride's crank turns (his cuts on a boss land on them). */
    read(v: V8View, t: number, rev: number, cutsPerRev = 2) {
      const now = { t, hit: v.hit?.n ?? 0, heavy: v.heavy?.id ?? 0, landed: v.heavy?.landed ?? 0, cuts: Math.floor(rev * cutsPerRev) };
      const was = last;
      last = now;
      if (t < was.t) floats = [];
      if (was.t < 0 || t < was.t || t - was.t > 0.5) return;
      floats = floats.filter((f) => t - f.at < LIFE);
      if (now.heavy && now.heavy === was.heavy && now.landed > was.landed) add(t, v.edge, null, 20);
      else if (v.arena?.phase === 'assault' && now.cuts > was.cuts && now.cuts % 2 === 0) add(t, v.edge, null, 20);
      if (v.hit && now.hit !== was.hit) add(t, v.hit.damage, v.hit.soul, v.hit.big ? 40 : 30);
    },
    draw(g: G, v: V8View, t: number, mark: FoeMark | null, motion: number) {
      if (!mark) return;
      const h = v.heavy;
      if (h) {
        // Its guard, and under it the seconds he has to break it.
        const w = 74,
          x = Math.round(mark.x - w / 2),
          y = Math.round(mark.y - 30),
          left = Math.max(0, Math.min(1, (h.until - t) / Math.max(0.1, h.until - h.at)));
        g.fillStyle = IRON[0];
        g.fillRect(x - 2, y - 2, w + 4, 13);
        g.fillStyle = h.suit ? colorOf(h.suit) : ivory;
        g.fillRect(x, y, Math.round(w * Math.max(0, h.hp / h.max)), 6);
        g.fillStyle = ivory;
        g.fillRect(x, y + 7, Math.round(w * left), 2);
      }
      for (const f of floats) {
        const a = (t - f.at) / LIFE;
        if (a < 0 || a >= 1) continue;
        const rise = motion > 0 ? 1 - (1 - a) ** 2 : 0.35,
          side = (f.lane - 2) * (f.size > 24 ? 9 : 15),
          x = mark.x + side * (motion > 0 ? 0.6 + 1.1 * rise : 1),
          y = mark.y + 26 - rise * (f.size > 24 ? 78 : 44);
        const punch = motion > 0 && a < 0.16 ? 1 + 0.5 * (1 - a / 0.16) : 1;
        g.save();
        g.globalAlpha = a > 0.7 ? (1 - a) / 0.3 : 1;
        g.translate(x, y);
        g.scale(punch, punch);
        outlined(g, f.text, 0, 0, f.size, f.soul ? mix(colorOf(f.soul), '#ffffff', 0.35) : ivory, 120);
        g.restore();
      }
    },
  };
}
