// Render-side game feel for Ripcord: hitstop and camera trauma, driven by effect weight.
// Pure and stateless: juiceFrame() replays the core/feel hitstop and trauma models over the
// short effect window, so a single captured frame looks the same as a live one. Hitstop only
// holds the render interpolation (the sim keeps running); everything scales with motion.
import { createHitstop, createTrauma, damp } from '../../../core/feel';
import { CUT } from './rite/afterimage';
import { ripBurstAt } from './rite/chain';

/** The fields juice reads. `weight` and `order` come from the sim once it sends them. */
export type JuiceFx = {
  id: number;
  at: number;
  kind: string;
  power: number;
  x?: number;
  foe?: string;
  weight?: number;
  order?: number;
};
export type Juice = { dx: number; dy: number; hold: number; flash: number };

/** Hold seconds per weight: 0 none · 1 one frame · 2 45 ms · 3 90 ms. */
export const HOLD = [0, 1 / 60, 0.045, 0.09] as const;
/** Trauma added per weight (shake is trauma², so small hits stay subtle). */
export const TRAUMA = [0, 0, 0.25, 0.6] as const;
/** Peak shake in design units at trauma 1. */
export const SHAKE = 24;
/** Screen flash for weight 3 (not the sacrifice: its split is a colour flood out of ink), one frame. */
const FLASH_S = 1 / 30;
const DECAY = 1.8;
const WINDOW = 2.6;
const NONE: Juice = { dx: 0, dy: 0, hold: 0, flash: 0 };

/**
 * Weight of an effect. Uses the sim's `weight` when it sets one (non-zero), else derives it
 * from the kind and power the sim already sends (see the CONTRACT-REQUEST in NOTES.md).
 */
export function weightOf(f: JuiceFx): number {
  if (f.weight) return Math.max(0, Math.min(3, Math.round(f.weight)));
  switch (f.kind) {
    case 'kill':
      return f.power >= 2 || f.foe === 'brute' ? 2 : 1;
    case 'break':
    case 'detonate':
      return 1;
    case 'spell':
      return f.power >= 5 ? 2 : 0;
    case 'rip':
      return f.power >= 10 ? 3 : 2;
    case 'knock':
      return 2;
    case 'shadow':
    case 'boss':
      return 3;
  }
  return 0;
}

/**
 * When the effect's impact lands on screen. Most land when spawned. The boss bursts after its 1.2 s
 * crack-up, the sacrifice on the Afterimage's cut, and a Rip's detonations as its chain reaches each one.
 */
export function impactAt(f: JuiceFx): number {
  if (f.kind === 'boss') return f.at + 1.2;
  if (f.kind === 'shadow') return f.at + CUT;
  if ((f.kind === 'detonate' || f.kind === 'kill') && f.order !== undefined) return ripBurstAt(f.at, f.order);
  return f.at;
}

/**
 * Camera offset, render hold and flash for this instant. `t` is the interpolated render time.
 * `hold` is how far the render clock should lag behind `t` to freeze on the impact frame.
 */
export function juiceFrame(s: { t: number; fx: readonly JuiceFx[] }, motion: number): Juice {
  const m = Math.max(0, Math.min(1, motion));
  if (m <= 0 || !s.fx.length) return NONE;
  // Impacts in time order (the boss and sacrifice land later than they spawn).
  const hits: Array<{ at: number; w: number; flash: boolean }> = [];
  for (const f of s.fx) {
    const w = weightOf(f);
    if (!w) continue;
    const at = impactAt(f);
    if (at > s.t || s.t - at > WINDOW) continue;
    // the sacrifice's split floods colour back into an ink-dark world: a white frame there is a whiteout
    hits.push({ at, w, flash: f.kind !== 'shadow' });
  }
  if (!hits.length) return NONE;
  hits.sort((a, b) => a.at - b.at);
  const stop = createHitstop(),
    shake = createTrauma(DECAY);
  let clock = hits[0].at,
    start = clock,
    flash = 0;
  for (const h of hits) {
    const dt = h.at - clock;
    stop.tick(dt);
    shake.tick(dt);
    clock = h.at;
    if (stop.remaining() <= 0) start = h.at;
    stop.trigger(HOLD[h.w] * m);
    shake.add(TRAUMA[h.w]);
    if (h.w >= 3 && h.flash && s.t - h.at < FLASH_S) flash = 1;
  }
  const rest = s.t - clock;
  stop.tick(rest);
  shake.tick(rest);
  const hold = stop.remaining() > 0 ? Math.min(0.12, s.t - start) : 0;
  const o = shake.offset(s.t, SHAKE * m);
  return { dx: o.x, dy: o.y, hold, flash: flash * m };
}

/**
 * Live wrapper: a hold starts instantly, and afterwards the render clock catches up over
 * ~100 ms instead of jumping, so the freeze reads as weight rather than a dropped frame.
 */
export class JuiceCamera {
  private lag = 0;
  private last = -1;
  frame(s: { t: number; fx: readonly JuiceFx[] }, motion: number, nowS: number): Juice {
    const j = juiceFrame(s, motion);
    const dt = this.last < 0 ? 1 : Math.max(0, Math.min(0.1, nowS - this.last));
    this.last = nowS;
    this.lag = j.hold >= this.lag ? j.hold : damp(this.lag, j.hold, 28, dt);
    if (this.lag < 1e-4) this.lag = 0;
    return { ...j, hold: this.lag };
  }
}
