// RIPCORD v5b Stakes / v6 Bestiary: the War Temple on the horizon. Between its fights the god you are stripping walks
// the skyline behind the city: the same jointed rig as the boss (temple.ts) at the far scale, hazed by the sky. Every
// paid blind takes a layer, so it cracks, kneels and finally bares its heart as the ride goes on, and the toll that
// strips one tears its plate off up there. At daybreak it plays the ride's ending: it FALLS (shudders, buckles, topples
// behind the roofs, dust), LIMPS AWAY on its cracked leg or STRIDES AWAY whole into the haze. Drawn in the painter's sky
// slot (between the far plate and the mid skyline), so the city's roofs stand in front of its legs. Pure beat maths is
// exported for tests.
import { drawWarTemple, TEMPLE_H, templeStateOf, type TempleAnim } from './temple';

type G = CanvasRenderingContext2D;
export type Ending = 'fallen' | 'crippled' | 'whole';
export type FarTemple = { layers: number; max: number; stripped: readonly string[] };

/** Damage-state art for a Temple with `stripped` of `max` layers gone: whole 1, cracking 2–3, kneeling once
 *  `crippled` of it is stripped, its heart bared when only the heart is left. */
export const farState = templeStateOf;

/** Seconds each ending beat plays (after the finale gate's outcome title). */
export const FAR_ENDING_S: Record<Ending, number> = { fallen: 4.2, crippled: 9, whole: 8 };
/** The beat waits this long after the ending is decided (the finale gate's keep/strip title reads first). */
export const FAR_ENDING_DELAY = 1.2;

/** The silhouette's pose `e` seconds into an ending beat (e < 0: still walking the horizon). dx in silhouette
 *  heights (+ = right), sink in heights (+ = down behind the roofs), tilt in radians, scale and alpha 0..1. */
export type FarPose = { dx: number; sink: number; tilt: number; scale: number; alpha: number; bob: number; shake: number };
export function farPose(ending: Ending | null, e: number, t: number, motion = 1): FarPose {
  const m = Math.max(0, Math.min(1, motion));
  // the stride on the horizon: one step every 1.1 s, a 1-px bob on each footfall
  const stepT = (t / 1.1) % 1;
  const walk: FarPose = { dx: 0, sink: 0, tilt: 0, scale: 1, alpha: 1, bob: m * (stepT < 0.5 ? 1 : 0), shake: 0 };
  if (!ending || e < 0) return walk;
  const L = FAR_ENDING_S[ending];
  const k = Math.min(1, e / L);
  if (ending === 'fallen') {
    // shudders for 0.8 s, then topples toward the hero's road and sinks behind the city
    if (e < 0.8) return { ...walk, bob: 0, shake: m * (Math.floor(e * 12) % 2 ? 1 : -1) };
    const f = Math.min(1, (e - 0.8) / (L - 0.8));
    const ease = f * f;
    return { dx: 0.25 * ease, sink: 1.1 * ease, tilt: 1.25 * ease, scale: 1, alpha: f > 0.85 ? (1 - f) / 0.15 : 1, bob: 0, shake: 0 };
  }
  if (ending === 'crippled') {
    // lurches off to the right on its cracked legs: a step every 1.4 s, a deep dip and a list on the bad side
    const s = (e / 1.4) % 1;
    const dip = s < 0.4 ? Math.sin((s / 0.4) * Math.PI) : 0;
    return { dx: 1.9 * k, sink: 0.04 * dip, tilt: 0.06 + 0.1 * dip * m, scale: 1 - 0.15 * k, alpha: k > 0.8 ? (1 - k) / 0.2 : 1, bob: 0, shake: 0 };
  }
  // whole: strides away, receding into the haze
  return { ...walk, dx: 1.4 * k, scale: 1 - 0.45 * k, alpha: k > 0.7 ? (1 - k) / 0.3 : 1 };
}

/** Whether the horizon Temple draws: not while the War Temple itself is in the fight, and not after its beat. */
export function farShows(fighting: boolean, ending: Ending | null, e: number): boolean {
  if (fighting) return false;
  return !ending || e < FAR_ENDING_S[ending];
}

/** Silhouette height on the stage (art px) for a play-area height: a giant behind the city. */
export const farHeight = (ph: number) => Math.round(ph * 0.46);
/** Its feet's screen x (share of the stage width). */
export const FAR_X = 0.74;
/** Where its feet stand: down behind the mid city's roofs (on the horizon itself they hung in the open sky wherever
 *  the city has a gap), or, once its fate is decided, among the dawn city's streets (between horizon and floor, the near roofs cover
 *  them) and a size larger, so the ending beat plays in front of the mid plate. */
export function farFoot(horizon: number, ground: number, ph: number, near: boolean): number {
  return near ? horizon + (ground - horizon) * 0.55 : horizon + Math.min((ground - horizon) * 0.45, ph * 0.12);
}
export const FAR_NEAR_SCALE = 1;

/** The district's air hazes it (atmospheric depth): `haze` laid over the art at FAR_HAZE (FAR_NEAR_HAZE once it walks
 *  among the dawn streets), so it reads as the same War Temple, a dark giant far off in any district's weather. */
const HAZE = '#1a1424';
const FAR_HAZE = 0.86;
const FAR_NEAR_HAZE = 0.28;
const FAR_ALPHA = 0.85;
/** The anim the skyline giant plays (temple.ts): striding the horizon, then its ending: FALL, LIMP or STRIDE OFF. */
export function farAnim(ending: Ending | null, e: number): TempleAnim {
  if (!ending || e < 0) return 'walk';
  return ending === 'fallen' ? 'fall' : ending === 'crippled' ? 'limp' : 'strideOff';
}
let buf: HTMLCanvasElement | null = null;

/** The horizon Temple into the painter's sky slot: the War Temple's own rig (temple.ts) at the far scale, hazed. `u` is
 *  the stage's art px per unit (unused: the far scale comes from its height), `foot` the stage y its feet stand on
 *  (farFoot), `top` the highest its head may reach (under the timeline strip), `t` the show clock, `e` seconds into the
 *  ending beat (negative before), `lost` seconds since a paid toll stripped a layer (its plate tears off; < 0 none),
 *  `haze` the district's air. */
export function drawFarTemple(g: G, sw: number, ph: number, foot: number, top: number, u: number, temple: FarTemple, ending: Ending | null, e: number, t: number, motion: number, near = false, lost = -1, haze = HAZE): void {
  void u;
  const H = Math.round(farHeight(ph) * (near ? FAR_NEAR_SCALE : 1));
  if (H < 8 || typeof document === 'undefined') return;
  const state = farState(temple.stripped.length, temple.max);
  const p = farPose(ending, e, t, motion);
  if (p.alpha <= 0.02) return;
  const anim = farAnim(ending, e);
  const fu = Math.max(4, Math.round((H * p.scale) / TEMPLE_H));
  // it faces back down the road at the hero; leaving (limping or walking away), it turns its back
  const face: 1 | -1 = ending && ending !== 'fallen' && e >= 0 ? 1 : -1;
  // a buffer wide enough for it lying full length either way (the fall)
  const bw = Math.ceil(fu * TEMPLE_H * 2.6),
    bh = Math.ceil(fu * TEMPLE_H * 1.25);
  if (!buf) buf = document.createElement('canvas');
  if (buf.width < bw || buf.height < bh) {
    buf.width = Math.max(buf.width, bw);
    buf.height = Math.max(buf.height, bh);
  }
  const b = buf.getContext('2d')!;
  b.setTransform(1, 0, 0, 1, 0, 0);
  b.clearRect(0, 0, bw, bh);
  b.imageSmoothingEnabled = false;
  b.save();
  b.translate(Math.round(bw / 2), bh - 1);
  const s = Math.max(0, e);
  drawWarTemple(b, { layers: temple.stripped.length, max: temple.max, state, anim, s: anim === 'walk' ? t : s, facing: face, t, gait: anim === 'walk' ? t * 0.5 : undefined, motion, lost: lost >= 0 && lost < 1 ? lost : undefined }, fu);
  b.restore();
  b.globalCompositeOperation = 'source-atop';
  b.globalAlpha = near ? FAR_NEAR_HAZE : FAR_HAZE;
  b.fillStyle = haze;
  b.fillRect(0, 0, bw, bh);
  b.globalAlpha = 1;
  b.globalCompositeOperation = 'source-over';
  // where its feet stand: the rig falls by itself, so the fallen beat keeps it in place (it lies behind the roofs)
  const fallen = ending === 'fallen';
  const fx = Math.round(sw * FAR_X + (fallen ? 0 : p.dx * H) + (fallen ? 0 : p.shake));
  const fy = Math.round(Math.max(foot, top + H) + (fallen ? 0 : p.sink * H) + (anim === 'walk' ? p.bob : 0));
  g.save();
  g.globalAlpha = Math.max(0, Math.min(1, p.alpha)) * FAR_ALPHA;
  g.imageSmoothingEnabled = false;
  g.drawImage(buf, 0, 0, bw, bh, fx - Math.round(bw / 2), fy - bh + 1, bw, bh);
  g.restore();
}

/** Drop the cached silhouettes (unmount, or a resize that changes the size). */
export function releaseFarTemple(): void {
  if (buf) buf.width = buf.height = 0;
  buf = null;
}
