// RIPCORD Bestiary: how an elite throws its weight into a blow. Each of the sim's attacks (sim/boss.ts) is one motion of
// its whole cutout: it draws back over the first two thirds of the wind-up and holds there (the held pose is the
// warning), then snaps through as the blow lands and hangs in it (the opening) before it stands up again. Pure: offsets in
// the boss's own units (it stands 2.5 high), forward positive.
export type BossMove = { dx: number; lift: number; lean: number; sx: number; sy: number };
/** The painting it wears: standing, drawn back over the wind-up, or thrown into the blow. */
export type BossStance = 'idle' | 'windup' | 'strike';
type Blow = {
  /** The draw-back: lean, step and crouch. */
  rear: number;
  back: number;
  crouch: number;
  /** How high it leaps (0: it keeps its feet). */
  leap: number;
  /** The blow: lean, reach, and how long it hangs in it (s). */
  lean: number;
  reach: number;
  hang: number;
};
const BLOWS: Record<string, Blow> = {
  stomp: { rear: 0.08, back: 0.08, crouch: 0.2, leap: 1.05, lean: 0.12, reach: 0.34, hang: 0.4 },
  slag: { rear: 0.34, back: 0.22, crouch: 0.06, leap: 0, lean: 0.42, reach: 0.34, hang: 0.3 },
  sweep: { rear: 0.3, back: 0.28, crouch: 0.1, leap: 0, lean: 0.42, reach: 0.46, hang: 0.26 },
  whip: { rear: 0.34, back: 0.28, crouch: 0.04, leap: 0, lean: 0.38, reach: 0.36, hang: 0.2 },
  loose: { rear: 0.22, back: 0.14, crouch: 0.03, leap: 0, lean: 0.32, reach: 0.2, hang: 0.34 },
  barrage: { rear: 0.18, back: 0.1, crouch: 0.12, leap: 0, lean: -0.1, reach: -0.12, hang: 0.45 },
  grab: { rear: 0.22, back: 0.4, crouch: 0.14, leap: 0, lean: 0.36, reach: 0.62, hang: 0.24 },
};
/** Seconds: a swing starts this long before it lands and is through this long after; it stands up over `RISE`. */
const PRE = 0.06,
  SNAP = 0.05,
  RISE = 0.4;
/** Seconds of gathering itself, standing, before it draws back (never more than a quarter of the wind-up). */
const DRAW = 0.14;
/** Its stance `s` seconds into an attack, and how long it has held it. */
export function stanceAt(kind: string, s: number, wind: number): { stance: BossStance; held: number } {
  const b = BLOWS[kind] ?? BLOWS.stomp,
    draw = Math.min(DRAW, wind * 0.25),
    hit = wind - PRE,
    up = wind + SNAP + b.hang + RISE * 0.35;
  if (s < draw || s >= up) return { stance: 'idle', held: s < draw ? 1 : s - up };
  return s < hit ? { stance: 'windup', held: s - draw } : { stance: 'strike', held: s - hit };
}
const REST: BossMove = { dx: 0, lift: 0, lean: 0, sx: 1, sy: 1 };
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (k: number) => k * k * (3 - 2 * k);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/** `s` seconds into an attack that winds up for `wind` seconds; `m` scales it (reduced motion). */
export function blowMove(kind: string, s: number, wind: number, m = 1): BossMove {
  const b = BLOWS[kind] ?? BLOWS.stomp;
  if (s < 0 || s > wind + SNAP + b.hang + RISE) return REST;
  let dx: number,
    lift = 0,
    lean: number,
    sq: number; // (its squash: 1 = crouched all the way)
  if (b.leap && s < wind) {
    // down on its haunches, then up; it hangs at the top and drops like a hammer
    const up = clamp((s / wind - 0.46) / 0.54),
      c = smooth(clamp(s / wind / 0.4));
    lift = b.leap * (up < 0.55 ? 1 - (1 - up / 0.55) ** 2 : 1 - ((up - 0.55) / 0.45) ** 3);
    dx = mix(-b.back * c, b.reach, smooth(up));
    lean = mix(-b.rear * c, b.lean, up);
    sq = up > 0 ? -0.35 * Math.sin(Math.PI * up) + 1 - clamp(up * 5) : c;
  } else if (s < wind - PRE) {
    const r = smooth(clamp(s / wind / 0.62));
    const held = clamp((s / wind - 0.62) / 0.2);
    dx = -b.back * r;
    lean = -b.rear * r + 0.012 * held * Math.sin(s * 55); // (it strains against it)
    sq = r;
  } else {
    const a = s - wind;
    const k = b.leap ? 1 : clamp((a + PRE) / (PRE + SNAP)),
      up = smooth(clamp((a - SNAP - b.hang) / RISE));
    dx = mix(mix(-b.back, b.reach, k), 0, up);
    lean = mix(mix(-b.rear, b.lean, k), 0, up);
    // (landing it goes flat, then takes its weight back)
    sq = b.leap ? 1.15 * (1 - up) : mix(1 - k, 0.35, k) * (1 - up);
  }
  return { dx: dx * m, lift: lift * m, lean: lean * m, sx: 1 + 0.5 * b.crouch * sq, sy: 1 - b.crouch * sq };
}
