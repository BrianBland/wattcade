// @vitest-environment jsdom
// The panels are updated every frame, their texts change a few times a second: a text that stays is left alone, and what is
// on the page is always what panels without a memory would write.
import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { Hud } from '../render/hud';
import type { WatershedSnapshot } from '../sim/sim';

const PARTS = ['.ws-block', '.ws-stats', '.lbl span:first-child', '.lbl span:last-child', '.sg'];
const page = () => { const root = document.createElement('div'), hud = new Hud(root); return { hud, parts: () => PARTS.map((p) => root.querySelector(p)!), root }; };

describe('Watershed\'s panels', () => {
  it('show what the ride says at every step, and rewrite only texts that changed', () => {
    const { hud, parts, root } = page(), wrote = new MutationObserver(() => {}), seen = new Map<string, number>();
    let writes = 0, changes = 0, steps = 0, was = PARTS.map(() => '');
    const ride = (simOpts: Record<string, unknown>, planScale: number, seconds: number) => {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'cadence-follow' }, seed: 3, simOpts: { autopilot: true, ...simOpts } });
      s.tuning.set('watershed.planScale', planScale);
      for (let i = 0; i < seconds * 30; i++) {
        s.step(1);
        if (i % 5) continue; // a frame now and then is enough: what changes in between shows in the next
        const x = s.sim.snapshot() as WatershedSnapshot;
        if (steps++) wrote.takeRecords(); else { hud.update(x); was = parts().map((p) => p.innerHTML); wrote.observe(root, { childList: true, subtree: true, characterData: true }); }
        hud.update(x);
        const now = parts().map((p) => p.innerHTML), hit = new Set(wrote.takeRecords().map((m) => m.target));
        parts().forEach((p, k) => { writes += Number(hit.has(p)); changes += Number(now[k] !== was[k]); }); was = now;
        for (const k of [x.phase, x.level ? 'level' : '', x.jobs?.objective && x.phase === 'river' ? 'goal' : '', x.boost.active ? 'surge' : '']) if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
        if (i % 150 === 0) { const fresh = page(); fresh.hud.update(x); expect(parts().map((p) => p.outerHTML)).toEqual(fresh.parts().map((p) => p.outerHTML)); }
      }
    };
    ride({ length: 30 }, 0.1, 185);
    ride({ level: 'homecoming', skipWarmup: true }, 0.2, 130);
    for (const k of ['evaporate', 'cloud', 'rain', 'river', 'salmon', 'level', 'goal', 'surge']) expect(seen.get(k) ?? 0, k).toBeGreaterThan(20); // the rides really showed all of it
    expect(writes).toBe(changes);
    expect(writes).toBeLessThan(steps * PARTS.length / 2);
  }, 20000);
});
