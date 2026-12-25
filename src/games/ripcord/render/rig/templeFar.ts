// RIPCORD v5b Stakes / v6 Bestiary: the War Temple on the horizon. Between its fights the god you are stripping walks
// the skyline behind the city: the same jointed rig as the boss (temple.ts) at the far scale, hazed by the sky. Every
// paid blind takes a layer, so it cracks, kneels and finally bares its heart as the ride goes on, and the toll that
// strips one tears its plate off up there (its fate plays on the road: run/finale.ts). Drawn in the painter's sky slot
// (between the far plate and the mid skyline), so the city's roofs stand in front of its legs.
import { drawWarTemple, TEMPLE_H, templeStateOf } from './temple';

type G = CanvasRenderingContext2D;
export type FarTemple = { layers: number; max: number; stripped: readonly string[] };

/** One step every 1.1 s, a 1-px bob on each footfall. */
export const farBob = (t: number, motion = 1) => ((t / 1.1) % 1 < 0.5 ? Math.max(0, Math.min(1, motion)) : 0);

/** Silhouette height on the stage (art px) for a play-area height: a giant behind the city. */
const farHeight = (ph: number) => Math.round(ph * 0.46);
/** Its feet's screen x (share of the stage width). */
const FAR_X = 0.74;
/** Where its feet stand: down behind the mid city's roofs (on the horizon itself they hung in the open sky wherever
 *  the city has a gap). */
export const farFoot = (horizon: number, ground: number, ph: number) => horizon + Math.min((ground - horizon) * 0.45, ph * 0.12);

/** The district's air hazes it (atmospheric depth): `haze` laid over the art at FAR_HAZE, so it reads as the same War Temple, a dark giant far off in any district's weather. */
const HAZE = '#1a1424';
const FAR_HAZE = 0.86;
const FAR_ALPHA = 0.85;
let buf: HTMLCanvasElement | null = null;

/** The horizon Temple into the painter's sky slot: the War Temple's own rig (temple.ts) at the far scale, hazed. `foot`
 *  the stage y its feet stand on (farFoot), `top` the highest its head may reach (under the timeline strip), `t` the show
 *  clock, `lost` seconds since a paid toll stripped a layer (its plate tears off; < 0 none), `haze` the district's air. */
export function drawFarTemple(g: G, sw: number, ph: number, foot: number, top: number, temple: FarTemple, t: number, motion: number, lost = -1, haze = HAZE): void {
  const H = farHeight(ph);
  if (H < 8 || typeof document === 'undefined') return;
  const state = templeStateOf(temple.stripped.length, temple.max);
  const fu = Math.max(4, Math.round(H / TEMPLE_H));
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
  drawWarTemple(b, { state, anim: 'walk', s: t, facing: -1, t, gait: t * 0.5, motion, lost: lost >= 0 && lost < 1 ? lost : undefined }, fu);
  b.restore();
  b.globalCompositeOperation = 'source-atop';
  b.globalAlpha = FAR_HAZE;
  b.fillStyle = haze;
  b.fillRect(0, 0, bw, bh);
  b.globalAlpha = 1;
  b.globalCompositeOperation = 'source-over';
  const fx = Math.round(sw * FAR_X);
  const fy = Math.round(Math.max(foot, top + H) + farBob(t, motion));
  g.save();
  g.globalAlpha = FAR_ALPHA;
  g.imageSmoothingEnabled = false;
  g.drawImage(buf, 0, 0, bw, bh, fx - Math.round(bw / 2), fy - bh + 1, bw, bh);
  g.restore();
}

/** Drop the cached silhouettes (unmount, or a resize that changes the size). */
export function releaseFarTemple(): void {
  if (buf) buf.width = buf.height = 0;
  buf = null;
}
