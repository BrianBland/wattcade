import { describe, expect, it } from 'vitest';
import type { Button } from '../../../contracts';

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
