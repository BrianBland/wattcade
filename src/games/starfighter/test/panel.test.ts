// @vitest-environment jsdom
// The panel is updated every frame, its text changes a few times a second: a text that stays is left alone, and what is on
// the page is always what a panel without a memory would write.
import { describe, expect, it } from 'vitest';
import { synthTimeline } from '../../../media/synth/queue';
import { SquadronHud } from '../render/hud';
import { rig } from './rig';

const PARTS = ['.sq-title', '.sq-stats', '.sq-status', '.sq-song'];
const html = (hud: SquadronHud) => PARTS.map((p) => hud.root.querySelector(p)!.outerHTML);

describe('Squadron\'s panel', () => {
  it('shows what the ride says at every step, and rewrites only texts that changed', () => {
    // a song whose flagship arrives early (130 s)
    const { s, snap } = rig({ endless: true, autopilot: true }, 'sprints', synthTimeline({ style: 'rock', songs: 2, seed: 24 }));
    const hud = new SquadronHud(), seen = { boss: 0, elite: 0, push: 0, under: 0 }, wrote = new MutationObserver(() => {});
    let writes = 0, changes = 0, steps = 0, was: string[] = PARTS.map(() => '');
    wrote.observe(hud.root, { childList: true, subtree: true });
    for (let i = 0; i < 30 * 155; i++) {
      s.step(1);
      if (i % 11) continue; // a frame now and then is enough: what changes in between shows in the next
      const x = snap(), pedalling = s.bikeStore.get().raw.cadence >= 5;
      hud.update(x, pedalling); steps++;
      const parts = PARTS.map((p) => hud.root.querySelector(p)!), now = parts.map((p) => p.innerHTML), hit = new Set(wrote.takeRecords().map((m) => m.target));
      parts.forEach((p, k) => { writes += Number(hit.has(p)); changes += Number(now[k] !== was[k]); }); was = now;
      seen.boss += Number(!!x.boss); seen.elite += Number(!!x.eliteHint); seen.push += Number(x.drive.level !== 'cruise'); seen.under += Number(x.effort.status === 'under');
      if (i % 110 === 0) { const fresh = new SquadronHud(); fresh.update(x, pedalling); expect(html(hud)).toEqual(html(fresh)); }
    }
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(20); // the ride really showed all of it
    expect(writes).toBe(changes);
    expect(writes).toBeLessThan(steps * PARTS.length / 2);
  }, 20000);
});
