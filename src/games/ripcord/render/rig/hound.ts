// RIPCORD Bestiary: the hound at an elite's heel (the Foreman's, the Kennelmaster's), three limbs of its own: its body,
// its head and its jaw. It breathes, looks about and snarls; it lopes after its master as he walks, stays on the floor
// when he leaps, barks as he swings and cowers when he is beaten. Pure pose maths.
import { clamp, ease, mix, pointOf, type Placed } from './limbs';
import { dart, ticks, type BodyIn, type Doing } from './puppet';

export type HoundLimb = 'dog' | 'dogHead' | 'dogJaw';
/** Where its head and jaw hang on its body, as painted (px off its feet). */
export type HoundArt = { head: readonly [number, number]; jaw: readonly [number, number]; at: number };

/** `floor`: how far under its master's feet the floor is (px). */
export function hound(out: Record<HoundLimb, Placed>, p: BodyIn, is: Doing, art: HoundArt, floor: number): void {
  const t = p.t,
    m = Math.max(0.3, is.m);
  // it barks through his wind-up, three times, and growls between blows
  const s = p.attack && is.swing ? p.attack.s : -1,
    bark = s >= 0 ? Math.max(0, Math.sin(s * 15)) * clamp(1.6 - s) : 0,
    growl = dart(t, 5.3, 1.1, 1.5);
  const lope = ((p.walk?.d ?? 0) * Math.PI * 2) / 1.3,
    hop = is.walks * Math.abs(Math.sin(lope / 2)),
    low = ease(is.down);
  const body = { x: art.at + 5 * is.walks * Math.sin(lope), y: floor - 26 * hop, a: 0.1 * is.walks * Math.sin(lope) - 0.03 * bark + 0.05 * low };
  const breath = 1 + (0.012 + 0.02 * low) * Math.sin(t * (4 + 5 * low)) * m - 0.06 * low;
  out.dog = { ...body, long: [breath, Math.PI / 2] };
  const [hx, hy] = pointOf(body, art.head[0], art.head[1] * breath);
  const nod = 0.16 * ticks(t, 1.4, 5.1) * m + 0.04 * Math.sin(t * 2.1) * m;
  out.dogHead = { x: hx, y: hy, a: body.a + mix(nod - 0.1 * growl - 0.22 * bark, 0.42, low) };
  const [jx, jy] = pointOf(out.dogHead, art.jaw[0] - art.head[0], art.jaw[1] - art.head[1]);
  // (painted wide open: it shuts most of the way at rest)
  out.dogJaw = { x: jx, y: jy, a: out.dogHead.a - 0.34 * (1 - clamp(bark + 0.55 * growl * (0.6 + 0.4 * Math.sin(t * 30)))) };
}
