import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';

// v6 card tray timing in a real ride (seed 7, follow-cue, 32 min, no presses): a tray never opens on a toll's payoff,
// never straight after another pick, and times out on `choiceS`.
describe('RIPCORD card tray: timing in the ride', () => {
  it('lets every toll play first and never stacks two trays', () => {
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7, simOpts: { minutes: 32 } });
    const opens: { at: number; kind: string }[] = [];
    const closes: number[] = [];
    const tolls: number[] = [];
    let open = false;
    let lastToll: unknown = null;
    for (let i = 0; i < 32 * 60 * 30; i++) {
      s.step(1);
      const st = s.sim.snapshot() as State & { stakes?: { last?: { at: number } | null } };
      const last = st.stakes?.last ?? null;
      if (last && last !== lastToll && (!lastToll || (lastToll as { at: number }).at !== last.at)) tolls.push(last.at);
      lastToll = last;
      if (st.offer && !open) opens.push({ at: st.t, kind: st.offer.kind });
      if (!st.offer && open) closes.push(st.t);
      open = !!st.offer;
    }
    // Positive baselines: the ride has tolls, tomes from paid tolls and stage drafts.
    expect(tolls.length).toBeGreaterThanOrEqual(5);
    expect(opens.filter((o) => o.kind === 'tome').length).toBeGreaterThanOrEqual(3);
    expect(opens.filter((o) => o.kind !== 'tome').length).toBeGreaterThanOrEqual(5);
    for (const o of opens) {
      // No tray in the 3 s after a toll resolves (its title, the gate's lift).
      for (const at of tolls) if (o.at >= at) expect(o.at - at < 3 - 1e-6, `tray at ${o.at.toFixed(2)} on the toll at ${at.toFixed(2)}`).toBe(false);
    }
    for (let k = 1; k < opens.length; k++) {
      const gap = opens[k].at - closes[k - 1];
      expect(gap, `tray at ${opens[k].at.toFixed(2)} only ${gap.toFixed(2)} s after the last`).toBeGreaterThanOrEqual(8 - 1e-6);
    }
    // Hands off, each tray times out on choiceS (10 s): a ride spends well under a minute and a half in trays.
    const spent = closes.reduce((a, c, k) => a + (c - opens[k].at), 0);
    for (let k = 0; k < closes.length; k++) expect(closes[k] - opens[k].at).toBeLessThanOrEqual(10 + 0.05);
    expect(spent).toBeLessThan(opens.length * 10 + 1);
  }, 60_000);
});
