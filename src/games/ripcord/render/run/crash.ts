// Crash-through (owner: Run): no curtains between stages. Where the next stage's ground begins a steel shutter stands
// across the road, and at the end of a district its gate; the hero bursts through both, the camera kicks, and their
// pieces fly ahead of him (gateDraw.ts). Where they stand and when they break, on the show clock.
import type { Soul } from '../../sim/types';
import { CHUNK, type RunLevel } from './level';

type CrashKind = 'shutter' | 'gate';
/** What the director hands the renderer: the barrier (world u), and when it broke (show clock, -1 = intact). */
export type CrashView = {
  kind: CrashKind;
  x: number;
  y0: number;
  y1: number;
  at: number;
  hitY: number;
  seed: number;
  /** A district's gate, and how the race to it ended (cleared: he crashes through; failed: it holds a beat, then its
   *  shutter lifts and he runs on under it). Undefined for a stage's shutter. */
  blind?: 'open' | 'cleared' | 'failed';
  /** Show-clock time a failed gate's shutter started to lift (absent: down). */
  liftAt?: number;
  /** The suit of the street it opens onto. */
  suit?: Soul | null;
  /** How far under its feet the ground is at its left and right leg (u). */
  legs?: readonly [number, number];
  /** It is a boss room's own far door (arenaDraw.ts draws that). */
  door?: boolean;
};

/** Camera kick (CSS px) at the smash, at full motion. */
const CRASH_KICK = 7;
/** Seconds a failed gate's shutter takes to roll up into its lintel (in 4 steps). */
const GATE_LIFT_S = 0.5;
/** How far a failed gate's shutter has rolled up (0 down … 1 open) at show time `show`. */
export const liftOf = (v: Pick<CrashView, 'liftAt'> | null | undefined, show: number) =>
  v?.liftAt === undefined ? 0 : Math.min(1, Math.max(0, Math.ceil(((show - v.liftAt) / GATE_LIFT_S) * 4) / 4));
/** The gate still bars the way: open (the toll is still being paid) or failed and not yet rolled up past his head. */
export const gateShut = (v: CrashView | null | undefined, show: number) =>
  !!v && v.kind === 'gate' && v.at < 0 && (v.blind === 'open' || (v.blind === 'failed' && liftOf(v, show) < 0.75));

/** The shutter where stage `index` begins, ahead of x, on the ground he will be running on there (`footing`: the
 *  runner's; null if that ground is not in reach yet). */
export function barrierFor(level: RunLevel, index: number, fromX: number, footing: (x: number) => { x: number; y: number } | null): CrashView | null {
  const i0 = Math.floor(fromX / CHUNK) + 1;
  for (let i = i0; i < i0 + 6; i++) {
    if (level.stageAt(i * CHUNK + 0.5).index !== index) continue;
    const seam = i * CHUNK,
      at = footing(seam);
    // (it begins over a gap: at the near side of it)
    const on = at && at.x < seam - 0.05 ? footing(at.x - 1.3) : at;
    return on && standing(level, 'shutter', on.x, on.y);
  }
  return null;
}

/** Where its legs stand, either side of the way through (u). */
const GATE_LEG = 1.2;
function standing(level: RunLevel, kind: CrashKind, x: number, base: number): CrashView {
  const under = (at: number) => {
    const y = level.groundAt(at);
    return Number.isFinite(y) ? Math.max(0, base - y) : 9;
  };
  return { kind, x, y0: base, y1: base + 2.7, at: -1, hitY: base + 0.6, seed: Math.floor(x), legs: [under(x - GATE_LEG), under(x + GATE_LEG)] };
}
/** A district's gate at x, standing on `on` (the top of the hero's tier there; default the level's ground at x). */
export function gateAt(level: RunLevel, x: number, suit: Soul | null, on?: number, door = false): CrashView {
  const ground = on ?? level.groundAt(x);
  return { ...standing(level, 'gate', x, Number.isFinite(ground) ? ground : 0), blind: 'open', suit, ...(door ? { door } : {}) };
}

/** Tracks the armed barrier; `step` breaks it when the hero reaches it. */
export function createCrash() {
  let view: CrashView | null = null;
  return {
    get view() {
      return view;
    },
    arm(v: CrashView | null) {
      view = v;
    },
    /** How the race to a standing gate has gone. */
    blind(state: CrashView['blind']) {
      if (view?.kind === 'gate' && view.at < 0 && view.blind !== state) view = { ...view, blind: state };
    },
    /** A failed gate's shutter rolls up into its lintel (the Temple kept its layer; the run goes on). */
    lift(show: number) {
      if (view?.kind === 'gate' && view.at < 0 && view.blind === 'failed' && view.liftAt === undefined) view = { ...view, liftAt: show };
    },
    clear() {
      view = null;
    },
    step(hero: { x: number; y: number }, show: number) {
      if (!view) return;
      // (over a shutter on a leap, he leaves it standing)
      const meets = view.kind === 'gate' || hero.y < view.y1 - 0.4;
      if (view.at < 0 && view.blind !== 'failed' && view.blind !== 'open' && meets && hero.x + 0.35 >= view.x - 0.75 && hero.x < view.x + 0.75) {
        view = { ...view, at: show, hitY: Math.max(view.y0 + 0.4, Math.min(view.y1 - 0.4, hero.y + 0.55)) };
        return;
      }
      // Gone once it is well behind the hero.
      if (hero.x - view.x > 14) view = null;
    },
  };
}

/** Camera kick (CSS px, × motion) this long after the smash. */
export function crashKick(v: CrashView | null | undefined, show: number, motion: number): number {
  if (!v || v.at < 0 || motion <= 0) return 0;
  const k = show - v.at;
  if (k < 0 || k > 0.3) return 0;
  return CRASH_KICK * motion * (1 - k / 0.3) * (Math.floor(k * 40) % 2 ? -1 : 1);
}
