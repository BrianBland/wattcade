import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile, TimelineInput } from '../../../core';
import { module } from '../index';
import { padCover, suggestBuild, type ConstructionState } from '../sim/construction';
import { LEVEL_0, levelGeometry } from '../sim/level';
const PAD_COVER = padCover(levelGeometry(LEVEL_0));
import { BASE_PAD, PADS, towerUpgradeCost } from '../sim/defs';
import type { TdSnapshot } from '../sim/types';

const snap = (s: ReturnType<typeof createGameSession>) => s.sim.snapshot() as TdSnapshot;
const forecast = () => ({ blue: 0, red: 0, purple: 0, prism: 0, gold: 0, air: 0 });
const state = (patch: Partial<ConstructionState> = {}): ConstructionState => ({
  brood: 'blue', counts: { ...forecast(), red: 6 }, towers: [],
  scrap: 1000, costMult: 1, baseHp: 100, baseMaxHp: 100, repairCost: 42, ...patch,
});
function session(input = new TimelineInput(), extra: Record<string, unknown> = {}, profile = testProfile()) {
  const s = createGameSession({ game: module, profile, input, fake: { script: 'z2' }, seed: 1, simOpts: { stars: 99, skipGarage: true, level: LEVEL_0, ...extra } });
  s.tuning.set('towerdefense.commitGuardS', 0); // these tests press faster than a person; the guard has its own test
  return s;
}

describe('build bot recommendation (headless only)', () => {
  it('covers the off-colour heavies from the pad that sees the most road, without spending beyond scrap', () => {
    const s = state({ scrap: 80 }), a = suggestBuild(s)!;
    expect(a.tower).toBe('flamer'); expect(a.cost).toBeLessThanOrEqual(s.scrap);
    expect(PAD_COVER.flamer[a.pad]).toBe(Math.max(...PAD_COVER.flamer));
    expect(suggestBuild(state({ scrap: 59 }))).toBeNull();
    expect(suggestBuild(s)).toEqual(a);
  });
  it('quotes every level in a funded upgrade order, and offers repairs for a damaged base', () => {
    const towers = PADS.map(p => ({ pad: p.id, kind: 'tesla' as const, level: 1 }));
    const a = suggestBuild(state({ towers, scrap: 400 }))!;
    expect(a.targetLevel).toBe(3); expect(a.cost).toBe(towerUpgradeCost('tesla', 1) + towerUpgradeCost('tesla', 2));
    expect(suggestBuild(state({ baseHp: 20 }))?.kind).toBe('repair');
  });
});

describe('construction input and persistence', () => {
  it('A opens Construction; nothing is bought until the rider picks a row', () => {
    const s = session(new TimelineInput([{ t: 0.2, press: 'a' }, { t: 0.3, release: 'a' }])); s.step(10);
    expect(snap(s).workshop).not.toBeNull(); expect(snap(s).towers).toHaveLength(0);
    s.sim.receive!({ type: 'construct' }); s.step(1);
    expect(snap(s).towers).toHaveLength(0);
  });
  it('a rider builds and upgrades as often as scrap allows in one lull; a stale menu row cannot buy twice', () => {
    const s = session(); s.tuning.set('towerdefense.startScrap', 1000); s.step(1);
    s.sim.receive!({ type: 'pad', pad: 1 }); s.step(1);
    const ws = snap(s).workshop!;
    s.sim.receive!({ type: 'row', row: 0, pad: 1, revision: ws.revision });
    s.sim.receive!({ type: 'row', row: 0, pad: 1, revision: ws.revision }); s.step(1);
    expect(snap(s).towers).toHaveLength(1); expect(snap(s).towers[0].level).toBe(1);
    s.sim.receive!({ type: 'row', row: 0, pad: 1, revision: ws.revision }); s.step(1);
    expect(snap(s).towers[0].level).toBe(1);
    const up = snap(s).workshop!;
    expect(up.rows[0].kind).toBe('upgrade');
    s.sim.receive!({ type: 'row', row: 0, pad: 1, revision: up.revision }); s.step(1);
    expect(snap(s).towers[0].level).toBe(2);
    s.sim.receive!({ type: 'pad', pad: 2 }); s.step(1);
    s.sim.receive!({ type: 'row', row: 0, pad: 2, revision: snap(s).workshop!.revision }); s.step(1);
    expect(snap(s).towers).toHaveLength(2);
    expect(snap(s).lull).toBeGreaterThan(0);
  });
  it('nothing builds itself for a rider; the headless build bot spends as the flow starts', () => {
    const rider = session(new NullInput()); rider.step(30 * 50); expect(snap(rider).towers).toHaveLength(0);
    const bot = session(new NullInput(), { botBuild: true }); bot.step(1);
    bot.step(30 * 14); expect(snap(bot).towers).toHaveLength(0); // the 15 s first lull
    bot.step(30 * 2); expect(snap(bot).towers.length).toBeGreaterThan(0);
  });
  it('controller navigation reaches repairs', () => {
    const s = session(); s.step(1); s.sim.receive!({ type: 'pad', pad: BASE_PAD }); s.step(1);
    expect(snap(s).workshop!.rows.map((r) => r.kind)).toEqual(['repair']);
  });
  it('rejects fractional and non-finite pad and row indices', () => {
    const s = session(); s.step(1);
    for (const pad of [NaN, Infinity, 0.5, BASE_PAD + 1]) s.sim.receive!({ type: 'pad', pad });
    s.step(1); expect(snap(s).workshop).toBeNull();
    s.sim.receive!({ type: 'pad', pad: 1 }); s.step(1);
    for (const row of [NaN, Infinity, 0.5, -1, 100]) s.sim.receive!({ type: 'row', row });
    s.step(1); expect(snap(s).towers).toHaveLength(0);
  });
});
