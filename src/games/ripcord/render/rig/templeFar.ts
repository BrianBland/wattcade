// RIPCORD v5b Stakes: the War Temple on the horizon. Between its fights the god you are stripping walks the skyline
// behind the city, a dark silhouette cut from its own damage-state art (temple-1..5): every paid blind takes a layer,
// so it cracks, kneels and finally bares its heart as the ride goes on. At daybreak it plays the ride's ending: it
// FALLS (shudders, topples behind the roofs, dust), LIMPS AWAY (lurching off on its cracked legs) or WALKS AWAY whole
// (striding off and fading into the haze). Drawn in the painter's sky slot (between the far plate and the mid skyline),
// so the city's roofs stand in front of its legs. Pure beat math is exported for tests.
import { artSprite } from './foeSprites';

type G = CanvasRenderingContext2D;
export type Ending = 'fallen' | 'crippled' | 'whole';
export type FarTemple = { layers: number; max: number; stripped: readonly string[] };

/** Damage-state art for a Temple with `stripped` of `max` layers gone: whole 1, cracking 2–3, kneeling once
 *  `crippled` of it is stripped, its heart bared when only the heart is left. */
export function farState(stripped: number, max: number, crippled = 0.6): 1 | 2 | 3 | 4 | 5 {
  if (max <= 0 || stripped <= 0) return 1;
  if (stripped >= max - 1) return 5;
  const k = stripped / max;
  if (k >= crippled) return 4;
  return k >= 0.3 ? 3 : 2;
}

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
export const farHeight = (ph: number) => Math.round(ph * 0.34);
/** Its feet's screen x (share of the stage width). */
export const FAR_X = 0.74;
/** Where its feet stand: on the skyline behind the city (a little above the horizon, so its legs clear more roofs),
 *  or, once its fate is decided, among the dawn city's streets (between horizon and floor, the near roofs cover
 *  them) and a size larger, so the ending beat plays in front of the mid plate. */
export function farFoot(horizon: number, ground: number, ph: number, near: boolean): number {
  return near ? horizon + (ground - horizon) * 0.55 : horizon - ph * 0.05;
}
export const FAR_NEAR_SCALE = 1.3;

/** Flat and dark, drawn see-through (FAR_ALPHA) so the district's own sky hazes it in any palette. */
const SIL = '#0c0a12';
/** foeTemple's cannon ports on its face (fractions of the sprite, facing +x). */
const FAR_PORTS: ReadonlyArray<readonly [number, number]> = [
  [0.9, 0.3],
  [0.94, 0.37],
  [0.9, 0.44],
];
const FAR_ALPHA = 0.62;
const FAR_NEAR_ALPHA = 0.9;
/** The dawn's rim on its crown once it walks in front of the city. */
const RIM = '#e8a868';
const cache = new Map<string, HTMLCanvasElement>();
function silhouette(state: number, u: number, h: number, rim: boolean): HTMLCanvasElement | null {
  const key = `${state}|${h}|${rim ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spr = artSprite(`temple-${state}`, u) ?? artSprite('temple-1', u);
  if (!spr || spr.h <= 0) return null;
  const w = Math.max(1, Math.round((spr.w * h) / spr.h));
  const flat = (col: string) => {
    const c = document.createElement('canvas');
    c.width = w + 1;
    c.height = h + 1;
    const cg = c.getContext('2d')!;
    cg.imageSmoothingEnabled = false;
    cg.drawImage(spr.c, 1, 1, w, h);
    cg.globalCompositeOperation = 'source-atop';
    cg.fillStyle = col;
    cg.fillRect(0, 0, w + 1, h + 1);
    return c;
  };
  const c = flat(SIL);
  if (rim) {
    // the dawn catches its crown and its back (the cutout's -x side, up-left): a 1-px warm rim where the shape
    // shifted down-right uncovers it
    const r = flat(RIM),
      cg = c.getContext('2d')!;
    cg.globalCompositeOperation = 'destination-over';
    cg.drawImage(r, -1, -1);
    cg.globalCompositeOperation = 'source-over';
    r.width = r.height = 0;
  }
  if (cache.size >= 12) releaseFarTemple();
  cache.set(key, c);
  return c;
}

/** The horizon Temple into the painter's sky slot. `u` is the stage's art px per unit (the art's cache scale),
 *  `foot` the stage y its feet stand on (farFoot), `top` the highest its head may reach (under the timeline strip), `t` the show clock, `e` seconds into the ending beat (negative before). */
export function drawFarTemple(g: G, sw: number, ph: number, foot: number, top: number, u: number, temple: FarTemple, ending: Ending | null, e: number, t: number, motion: number, near = false): void {
  const H = Math.round(farHeight(ph) * (near ? FAR_NEAR_SCALE : 1));
  if (H < 8) return;
  const state = ending === 'fallen' && e >= 0 ? 5 : farState(temple.stripped.length, temple.max);
  const c = silhouette(state, u, H, near);
  if (!c) return;
  const p = farPose(ending, e, t, motion);
  if (p.alpha <= 0.02) return;
  const s = p.scale;
  const w = Math.round(c.width * s),
    h = Math.round(c.height * s);
  const fx = Math.round(sw * FAR_X + p.dx * H + p.shake);
  const fy = Math.round(Math.max(foot, top + H) + p.sink * H + p.bob);
  g.save();
  g.globalAlpha = Math.max(0, Math.min(1, p.alpha)) * (near ? FAR_NEAR_ALPHA : FAR_ALPHA);
  g.imageSmoothingEnabled = false;
  g.translate(fx, fy);
  if (p.tilt) g.rotate(p.tilt);
  // it faces back down the road at the hero; leaving (limping or walking away), it turns its back
  const face = ending && ending !== 'fallen' && e >= 0 ? 1 : -1;
  g.scale(face, 1);
  g.drawImage(c, -Math.round(w / 2), -h, w, h);
  // its face's cannon ports smoulder (the cutout faces +x), so the shape on the skyline is watching you
  if (state <= 3) {
    const a = g.globalAlpha;
    g.globalAlpha = Math.min(1, a * 1.5) * (motion ? 0.75 + 0.25 * Math.sin(t * 1.3) : 0.85);
    g.fillStyle = '#ff5a3c';
    for (const [px, py] of FAR_PORTS) g.fillRect(Math.round(-w / 2 + w * px) - 1, Math.round(-h + h * py), 1, 1);
    g.globalAlpha = a;
  }
  // its heart, bared (state 5): a slow red throb where the art's heart sits
  if (state === 5) {
    const beat = motion ? 0.5 + 0.5 * Math.sin(t * 5) : 0.7;
    g.globalAlpha *= 0.5 + 0.5 * beat;
    g.fillStyle = '#ff3054';
    const hx = Math.round(-w / 2 + w * 0.55),
      hy = Math.round(-h + h * 0.57);
    g.fillRect(hx - 1, hy - 1, 2, 2);
  }
  g.restore();
  // fallen: dust rising where it went down behind the roofs
  if (ending === 'fallen' && e > 1.6 && e < FAR_ENDING_S.fallen) {
    const d = (e - 1.6) / (FAR_ENDING_S.fallen - 1.6);
    g.save();
    g.globalAlpha = 0.5 * (1 - d);
    g.fillStyle = '#b09484';
    for (let i = 0; i < 9; i++) {
      const x = Math.round(sw * FAR_X + H * (0.1 + 0.06 * i) - H * 0.2);
      const y = Math.round(Math.max(foot, top + H) - d * H * (0.2 + ((i * 37) % 10) / 30));
      const r = Math.max(1, Math.round(H * 0.05 * (0.6 + d)));
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.restore();
  }
}

/** Drop the cached silhouettes (unmount, or a resize that changes the size). */
export function releaseFarTemple(): void {
  for (const c of cache.values()) c.width = c.height = 0;
  cache.clear();
}
