import { describe, expect, it } from 'vitest';
import { templeAnimOf, templeState } from '../rig/foeTemple';
import type { BossPose } from '../rig/foeBoss';
import { FINALE_DELAY, FINALE_S, finaleDrift, finaleHolds, finaleLight, finaleOf, finalePose, rgba, templeLook, type Ending } from './finale';

const temple = (stripped: number, max = 6) => ({ layers: max - stripped, max, stripped: Array.from({ length: stripped }, (_, i) => 'l' + i) });
const at = (ending: Ending | null, t: number, fate = true) => ({
  t,
  stakes: { ending, endedAt: ending ? 1800 : null, temple: temple(6) },
  boss: { id: 'archbishop', ...(fate && ending ? { fate: ending } : {}) },
});

describe('RIPCORD finale: the War Temple plays its fate', () => {
  it('waits for the finale gate, then holds the giant on the road for its beat', () => {
    expect(finaleOf(at(null, 1801))).toBeNull();
    expect(finaleOf(at('fallen', 1800))!.e).toBeCloseTo(-FINALE_DELAY);
    for (const e of ['fallen', 'crippled', 'whole'] as const) {
      expect(finaleHolds(at(e, 1801))).toBe(true); // positive baseline
      expect(finaleHolds(at(e, 1800 + FINALE_DELAY + FINALE_S[e] + 0.1))).toBe(false);
      expect(finaleHolds(at(e, 1801, false))).toBe(false); // only the sim's concluded War Temple
    }
  });
  it('falls where it stands, limps off slowly, strides off fast, from a standstill', () => {
    expect(finaleDrift('fallen', 3)).toBe(0);
    expect(finaleDrift('crippled', 0)).toBe(0);
    expect(finaleDrift('crippled', 0.1)).toBeLessThan(0.02);
    expect(finaleDrift('crippled', 5)).toBeGreaterThan(4);
    expect(finaleDrift('whole', 5)).toBeGreaterThan(finaleDrift('crippled', 5) * 2);
    expect(finalePose('fallen', 1)).toMatchObject({ dying: 1, fled: -1, facing: -1 });
    expect(finalePose('crippled', 1)).toMatchObject({ dying: -1, fled: 1, facing: 1, leave: 'limp' });
    expect(finalePose('whole', 1)).toMatchObject({ dying: -1, fled: 1, facing: 1, leave: 'strideOff' });
    expect(finalePose('fallen', -0.5)).toMatchObject({ dying: -1, fled: -1, facing: -1 });
    // the poses reach the jointed rig as its fall, limp and stride off (a sim attack mid-swing never overrides them)
    const base: BossPose = { t: 10, armor: 0.5, slump: 0, hitS: -1, phase: 'second', dying: -1, facing: -1, attack: { kind: 'stomp', s: 0.3, wind: 0.6 } };
    const anim = (k: Ending) => templeAnimOf({ ...base, ...finalePose(k, 2) }, 3).anim;
    expect(templeAnimOf(base, 3).anim).toBe('windup');
    expect([anim('fallen'), anim('crippled'), anim('whole')]).toEqual(['fall', 'limp', 'strideOff']);
  });
  it('carries the layers the ride kept: its heart bares only from the stakes, never from the chase alone', () => {
    // combat's chase pose bares the heart (phase second, heart 0.7): the cathedral keeps that
    const chase = { armor: 1, slump: 0, heart: 0.7, phase: 'second' as const };
    expect(templeState(chase)).toBe(5); // positive baseline
    expect(templeLook(null, chase)).toBe(chase);
    expect(templeState({ ...chase, ...templeLook({ temple: temple(0) }, chase) })).toBe(1); // kept every layer: whole
    expect(templeState({ ...chase, ...templeLook({ temple: temple(2) }, chase) })).toBe(3);
    expect(templeState({ ...chase, ...templeLook({ temple: temple(4) }, chase) })).toBe(4);
    expect(templeState({ ...chase, ...templeLook({ temple: temple(5) }, chase) })).toBe(5); // only the heart left
    // the fight's own toll bares it as it fills
    const fight = (dealt: number) => templeState({ ...chase, ...templeLook({ temple: temple(0), blind: { layer: 'heart', dealt, toll: 100 } }, chase) });
    expect(fight(50)).toBe(1);
    expect(fight(95)).toBe(5);
  });
  it('brings in its light slowly and holds it', () => {
    expect(finaleLight('fallen', -1)).toBe(0);
    expect(finaleLight('fallen', 0.5)).toBeLessThan(0.1);
    expect(finaleLight('whole', 10)).toBe(1);
    expect(finaleLight(null, 10)).toBe(0);
  });
  it('converts the washes\' hex colours for the seamless sky gradient', () => {
    expect(rgba('#ffc070', 0.6)).toBe('rgba(255,192,112,0.6)');
    expect(rgba('#000000', 1)).toBe('rgba(0,0,0,1)');
  });
});
