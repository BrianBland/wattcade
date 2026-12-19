import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { JuiceEngine, KILL_POP_WINDOW_S, REDUCED_FLASH, invulnAlpha } from '../render/juice';
import type { DungeonSnapshot } from '../sim/types';

function baseSnap(): DungeonSnapshot {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true } });
  s.step(5);
  return { ...(s.sim.snapshot() as DungeonSnapshot), enemies: [] };
}
const foe = (id: number, hp: number, kind = 'chaser') => ({ id, kind, x: 5, y: 5, r: 0.4, hp, maxHp: 100, face: 1, hurt: 9, slowed: false, dot: false, tell: 0, variant: 0, shieldFrac: 0 }) as unknown as DungeonSnapshot['enemies'][number];
const DT = 1 / 60;
/** Feed frames: each entry is that frame's enemy list. Returns the last snapshot. */
function play(j: JuiceEngine, base: DungeonSnapshot, frames: Array<DungeonSnapshot['enemies']>, over: Partial<DungeonSnapshot> = {}) {
  let snap = base;
  frames.forEach((enemies, i) => { snap = { ...base, ...over, t: base.t + DT * (i + 1), enemies }; j.update(snap, DT); });
  return snap;
}

describe('Purgatour kill pop', () => {
  it('pops a ring of shards where a freshly hit enemy vanished', () => {
    const base = baseSnap(), j = new JuiceEngine();
    play(j, base, [[foe(7, 100)], [foe(7, 40)]]);
    const sparks = j.particles.length;
    expect(sparks).toBeGreaterThan(0); // the hit itself sparked
    play(j, { ...base, t: base.t + 2 * DT }, [[]]);
    expect(j.particles.length).toBeGreaterThanOrEqual(sparks + 7);
    for (const p of j.particles) { expect(Number.isFinite(p.x + p.y + p.vx + p.vy)).toBe(true); expect(p.screen).toBe(false); }
  });

  it('stays quiet for an untouched despawn, a stale hit, a floor change and a boss', () => {
    const base = baseSnap();
    const untouched = new JuiceEngine();
    play(untouched, base, [[foe(7, 100)], [foe(7, 100)], []]);
    expect(untouched.particles.length).toBe(0);

    const stale = new JuiceEngine();
    const wait = Math.ceil((KILL_POP_WINDOW_S + 0.6) / DT); // past the window and the hit sparks' life
    play(stale, base, [[foe(7, 100)], [foe(7, 40)], ...Array.from({ length: wait }, () => [foe(7, 40)]), []]);
    expect(stale.particles.length).toBe(0);

    const stairs = new JuiceEngine();
    play(stairs, base, [[foe(7, 100)], [foe(7, 40)]]);
    const before = stairs.particles.length;
    play(stairs, { ...base, t: base.t + 2 * DT }, [[]], { floor: base.floor + 1 });
    expect(stairs.particles.length).toBeLessThanOrEqual(before);

    const boss = new JuiceEngine();
    play(boss, base, [[foe(7, 100, 'boss')], [foe(7, 40, 'boss')]]);
    const b0 = boss.particles.length;
    play(boss, { ...base, t: base.t + 2 * DT }, [[]]);
    expect(boss.particles.length).toBeLessThanOrEqual(b0);
  });

  it('keeps particles bounded and recycled through a long mob clear', () => {
    const base = baseSnap(), j = new JuiceEngine();
    const frames: Array<DungeonSnapshot['enemies']> = [];
    for (let i = 0; i < 600; i++) { const id = 100 + (i >> 1); frames.push(i & 1 ? [foe(id, 10), foe(id + 1, 100)] : [foe(id, 100)]); }
    play(j, base, frames);
    expect(j.particles.length).toBeGreaterThan(0);
    expect(j.particles.length).toBeLessThanOrEqual(96);
    expect(new Set(j.particles).size).toBe(j.particles.length); // no slot shared by two live particles
  });
});

describe('Purgatour reduced-motion juice', () => {
  const hit = (j: JuiceEngine) => {
    const base = baseSnap();
    play(j, base, [[foe(7, 100)]], { player: { ...base.player, hurt: 9 } });
    play(j, { ...base, t: base.t + DT }, [[foe(7, 40)]], { player: { ...base.player, hurt: 0.01 } });
  };
  it('shoves a hit enemy and flashes the edge by default', () => {
    const j = new JuiceEngine(); hit(j);
    const r = j.recoilOf(7);
    expect(Math.hypot(r.dx, r.dy)).toBeGreaterThan(0.05);
    expect(j.edgeFlash!.alpha).toBeGreaterThan(0.25);
  });
  it('drops the shove and softens the flash under reduced motion, keeping the sparks', () => {
    const full = new JuiceEngine(); hit(full);
    const j = new JuiceEngine(); j.reduced = true; hit(j);
    expect(j.recoilOf(7)).toEqual({ dx: 0, dy: 0 });
    expect(j.edgeFlash!.alpha).toBeGreaterThan(0);
    expect(j.edgeFlash!.alpha).toBeLessThan(full.edgeFlash!.alpha * (REDUCED_FLASH + 0.1));
    expect(j.particles.length).toBe(full.particles.length);
  });
  it('blinks the invulnerable hero by default and holds a steady ghost under reduced motion', () => {
    const blink = new Set<number>(), steady = new Set<number>();
    for (let i = 0; i < 60; i++) { blink.add(invulnAlpha(i / 60, false)); steady.add(invulnAlpha(i / 60, true)); }
    expect(blink.size).toBe(2);
    expect(steady.size).toBe(1);
    expect([...steady][0]).toBeGreaterThan(0.4);
    expect([...steady][0]).toBeLessThan(1);
  });
});
