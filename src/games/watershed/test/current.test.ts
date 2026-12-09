import { describe, expect, it } from 'vitest';
import type { Button } from '../../../contracts';
import { DEFAULT_WATER, Water } from '../sim/water';
import { makeTerrain, NX } from '../sim/terrain';

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** Columns at row `row` holding water, grouped into runs. */
function wetRuns(w: Float32Array, row: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < NX; i++) if (w[row * NX + i] > 0.15) { const last = out[out.length - 1]; if (last && i <= last[1] + 2) last[1] = i; else out.push([i, i]); }
  return out;
}

describe('watershed current marker', () => {
  // seed 1's first ridge has saddles at x ≈ 23, 51, 72; a spring in the middle crosses at the middle one
  it('pulling at the first ridge steers a centred spring through the far-left saddle', () => {
    const t = makeTerrain(7919), w = new Water(t, rng(1));
    w.settle(DEFAULT_WATER);
    const left = t.saddles.filter((s) => s.ridge === t.ridges[0]).reduce((a, s) => (s.x < a.x ? s : a));
    for (let k = 0; k < 100 * 30; k++) {
      w.step(1 / 30, { flow: 13, dropVol: 0.6, speed: 2, sourceX: NX / 2, spread: 1, erodeMul: 1.6,
        pull: { x: left.x, y: t.ridges[0] - 4, r: 8, reach: 30, k: 3, max: 10 } }, DEFAULT_WATER);
    }
    const runs = wetRuns(w.w, t.ridges[0] + 3);
    expect(runs.some(([a, b]) => a <= left.x + 3 && b >= left.x - 3)).toBe(true);
    expect(runs.every(([a]) => a < left.x + 10)).toBe(true);   // and only there
  }, 60000);
});

describe('watershed current heading', () => {
  /** A ride where a rider turns the current toward column `target` (−1 = hands off); returns ridge-1 wet columns. */
  async function ride(target: number) {
    const { createGameSession, testProfile } = await import('../../../core');
    const { module } = await import('../index');
    type Snap = { current: { x: number; head: number } | null; ridges: number[]; nx: number; w: Float32Array };
    let snap: (() => Snap) | null = null;
    const held = new Set<Button>();
    const input = {
      s: { held, pressed: new Set<Button>(), released: new Set<Button>(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' as const },
      beginTick() {
        held.clear();
        const c = snap?.().current;
        if (!c || target < 0) return;
        // aim a few rows ahead at the target; screen right = −x, so 'left' turns toward +x
        const e = Math.atan2(target - c.x, 10) - c.head;
        if (e > 0.08) held.add('left'); else if (e < -0.08) held.add('right');
      },
      state() { return this.s; },
    };
    const s = createGameSession({ game: module, profile: testProfile(), input, fake: { script: 'grind' }, seed: 1, simOpts: { length: 20, skipWarmup: true } });
    snap = () => s.sim.snapshot() as unknown as Snap;
    s.step(3 * 60 * 30);
    const sn = snap(), j = sn.ridges[0] + 3, wet: number[] = [];
    for (let i = 0; i < sn.nx; i++) if (sn.w[j * sn.nx + i] > 0.3) wet.push(i);
    s.sim.dispose?.();
    return wet;
  }
  // seed 1's first ridge notches sit at x ≈ 30, 50, 73; left alone the river takes the middle one
  it('turning the current toward the far notch routes the river through it', async () => {
    const free = await ride(-1);
    expect(free.some((i) => Math.abs(i - 50) <= 2)).toBe(true);
    expect(free.some((i) => Math.abs(i - 73) <= 2)).toBe(false);
    const steered = await ride(73);
    expect(steered.some((i) => Math.abs(i - 73) <= 2)).toBe(true);
    expect(steered.every((i) => Math.abs(i - 50) > 3)).toBe(true);
  }, 120000);
});
