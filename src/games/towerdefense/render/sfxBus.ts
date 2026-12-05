// The renderer's one-shot sounds go through this bus (game-feel item 8): within a frame the most important ones play
// first and at most MAX_VOICES start, so a boss death is never lost under forty Gatling pellets; and each repeated
// combat sound gets a small random pitch so a stream of the same hit doesn't sound like a machine gun of one sample.
// Musical stings and UI sounds keep their pitch. Rate limits (minGapS) still apply in sfx.ts.
import type { SfxName } from '../../../audio/sfx';

/** one-shots that may start in one frame */
export const MAX_VOICES = 4;
/** ± fraction of pitch a combat sound varies by */
export const JITTER = 0.07;

/** how much a sound matters when the frame is crowded (higher plays first); unlisted sounds are 3 */
export const PRIORITY: Partial<Record<SfxName, number>> = {
  // the rider's own inputs and menus: always
  uiMove: 10, uiSelect: 10, uiBack: 10, deny: 10, swap: 10, go: 10, buy: 10,
  // the big moments
  bossDie: 9, bossStart: 9, gameOver: 9, lampOut: 9, payoffSting: 9, overdrive: 9, roar: 8, rumble: 8,
  alarm: 8, hurt: 8, railShot: 8, railReady: 7, hiveHorn: 7, waveClearTd: 7, rivetBuild: 7, boltOn: 7, coin: 6, potion: 6, clank: 6,
  // impacts
  explode: 5, mortarThump: 5, ignite: 5, chitinCrunchBig: 5,
  // the stream
  teslaCrack: 4, prismBeam: 4, chitinCrunch: 3, shoot: 2,
};
/** sounds that keep their exact pitch (musical stings, UI) */
const FIXED = new Set<SfxName>(['uiMove', 'uiSelect', 'uiBack', 'deny', 'go', 'buy', 'coin', 'hiveHorn', 'waveClearTd', 'payoffSting', 'railReady', 'bossStart', 'bossDie', 'gameOver', 'lampOut', 'overdrive', 'alarm', 'swap']);

export interface SfxReq { name: SfxName; vol?: number; minGapS?: number; pitch?: number; prio: number; order: number }

/** which requests play: highest priority first (then the order asked), one per name, at most `max` */
export function pickVoices(reqs: readonly SfxReq[], max = MAX_VOICES): SfxReq[] {
  const best = new Map<SfxName, SfxReq>();
  for (const r of reqs) { const b = best.get(r.name); if (!b || (r.vol ?? 1) > (b.vol ?? 1)) best.set(r.name, b ? { ...r, order: b.order } : r); }
  return [...best.values()].sort((a, b) => b.prio - a.prio || a.order - b.order).slice(0, max);
}
/** the pitch a sound plays at: its own, varied by ±JITTER unless it is a fixed one; `r` in 0..1 */
export function jitterPitch(name: SfxName, pitch: number | undefined, r: number): number {
  const p = pitch ?? 1;
  return FIXED.has(name) ? p : p * (1 + (r * 2 - 1) * JITTER);
}

export class SfxBus {
  private reqs: SfxReq[] = [];
  constructor(private out: (name: SfxName, opts: { vol?: number; minGapS?: number; pitch?: number }) => void, private rand: () => number = Math.random) {}
  /** ask for a sound this frame */
  want(name: SfxName, opts: { vol?: number; minGapS?: number; pitch?: number } = {}, prio = PRIORITY[name] ?? 3) {
    this.reqs.push({ name, ...opts, prio, order: this.reqs.length });
  }
  /** play this frame's sounds (call once a frame) */
  flush() {
    if (!this.reqs.length) return;
    for (const r of pickVoices(this.reqs)) this.out(r.name, { vol: r.vol, minGapS: r.minGapS, pitch: jitterPitch(r.name, r.pitch, this.rand()) });
    this.reqs.length = 0;
  }
}
