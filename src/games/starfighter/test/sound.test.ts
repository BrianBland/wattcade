import { describe, expect, it } from 'vitest';
import { COMBO_LOSS_MIN, killPitch, rideCues } from '../render/sound';

type S = Parameters<typeof rideCues>[0];
const drive = (level: S['drive']['level'], exposed = false) => ({ level, exposed }) as S['drive'];
const eff = (status: S['effort']['status']) => ({ status, targetWatts: 150, floorWatts: 120, ceilingWatts: 190, erg: false }) as S['effort'];
const base = (o: Partial<S> = {}): S => ({ phase: 'run', upcoming: null, drive: drive('cruise'), effort: eff('on'), boss: null, bossIn: null, charge: 0, coverLeft: 0, rejoinLeft: 0, gunLevel: 1, combo: 0, ...o });
const up = (level: S['drive']['level'], left: number) => ({ label: level, level, left, watts: null, rpm: null }) as NonNullable<S['upcoming']>;
const names = (a: S, b: S) => rideCues(a, b).map(c => c.name);

describe('squadron ride cues', () => {
  it('is silent while nothing changes, and in the hangar', () => {
    expect(names(base(), base())).toEqual([]);
    expect(names(base({ phase: 'hangar' }), base({ phase: 'hangar', gunLevel: 3, bossIn: 8 }))).toEqual([]);
    const held = base({ upcoming: up('push', 5), drive: drive('burn', true), bossIn: 3, charge: 100 });
    expect(names(held, { ...held, upcoming: up('push', 4.9), bossIn: 2.9 })).toEqual([]);
  });
  it('announces a push or burn once, higher for a burn, and never a return to cruise', () => {
    const push = rideCues(base(), base({ upcoming: up('push', 8) })), burn = rideCues(base(), base({ upcoming: up('burn', 8) }));
    expect(push.map(c => c.name)).toEqual(['uiWake']);
    expect(burn[0].pitch!).toBeGreaterThan(push[0].pitch!);
    expect(names(base(), base({ upcoming: up('cruise', 8) }))).toEqual([]);
    expect(names(base({ upcoming: up('push', 0.1) }), base({ upcoming: up('push', 8) }))).toEqual(['uiWake']);
  });
  it('marks each drive change', () => {
    expect(names(base(), base({ drive: drive('push') }))).toEqual(['surge']);
    expect(names(base({ drive: drive('push') }), base({ drive: drive('burn') }))).toEqual(['overdrive']);
    expect(names(base({ drive: drive('burn') }), base({ drive: drive('push') }))).toEqual(['chime']);
    expect(names(base({ drive: drive('burn') }), base())).toEqual(['chime']);
  });
  it('warns on exposure, flagships, Nova ready and arsenal growth', () => {
    expect(names(base({ drive: drive('push') }), base({ drive: drive('push', true) }))).toEqual(['alarm']);
    expect(names(base(), base({ bossIn: 8 }))).toEqual(['siren']);
    expect(names(base({ bossIn: 0.1 }), base({ boss: { name: 'x', stage: 'y', hp: 1, maxHp: 1, left: 60 } }))).toEqual(['bossStart']);
    expect(names(base({ charge: 99.9 }), base({ charge: 100 }))).toEqual(['railReady']);
    expect(names(base({ charge: 100, coverLeft: 5 }), base({ charge: 100, coverLeft: 5 }))).toEqual([]);
    expect(names(base(), base({ gunLevel: 2 }))).toEqual(['upgrade']);
  });
  it('eases off with a gentle falling tone, rate-limited, and marks the regroup and rejoin', () => {
    const over = rideCues(base(), base({ effort: eff('over') }));
    expect(over.map(c => c.name)).toEqual(['uiBack']);
    expect(over[0].pitch!).toBeLessThan(1);
    expect(over[0].minGapS!).toBeGreaterThanOrEqual(4);
    expect(names(base({ effort: eff('over') }), base({ effort: eff('over') }))).toEqual([]);
    expect(names(base({ effort: eff('over') }), base())).toEqual([]);
    expect(names(base(), base({ rejoinLeft: 8 }))).toEqual(['horn']);
    expect(names(base({ rejoinLeft: 8 }), base({ rejoinLeft: 7.9 }))).toEqual([]);
    expect(names(base({ rejoinLeft: 0.05 }), base())).toEqual(['equip']);
  });
  it('drops a soft rate-limited falling tick when a real kill chain breaks', () => {
    const lost = rideCues(base({ combo: COMBO_LOSS_MIN }), base({ combo: 0 }));
    expect(lost.map(c => c.name)).toEqual(['plop']);
    expect(lost[0].pitch!).toBeLessThan(1);
    expect(lost[0].vol).toBeLessThanOrEqual(0.4);
    expect(lost[0].minGapS!).toBeGreaterThanOrEqual(2);
    expect(names(base({ combo: COMBO_LOSS_MIN - 1 }), base({ combo: 0 }))).toEqual([]);
    expect(names(base({ combo: 5 }), base({ combo: 6 }))).toEqual([]);
    expect(names(base({ phase: 'hangar', combo: 9 }), base({ phase: 'hangar', combo: 0 }))).toEqual([]);
  });
  it('steps kill pitch up a consonant scale with the combo, capped', () => {
    expect(killPitch(0)).toBe(1);
    expect(killPitch(1)).toBe(1);
    for (let c = 1; c < 8; c++) expect(killPitch(c + 1)).toBeGreaterThan(killPitch(c));
    expect(killPitch(8)).toBeCloseTo(2 ** (16 / 12));
    expect(killPitch(99)).toBe(killPitch(8));
  });
});
