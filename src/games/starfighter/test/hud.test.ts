import { describe, expect, it } from 'vitest';
import { statusPresentation } from '../render/hud';
import type { SfSnapshot } from '../sim/types';

type StatusInput = Pick<SfSnapshot, 'boss' | 'bossIn' | 'upcoming' | 'drive' | 'effort' | 'quality'>;

function base(overrides: Partial<StatusInput> = {}): StatusInput {
  return {
    boss: null,
    bossIn: null,
    upcoming: null,
    drive: { level: 'cruise', speed: 22, met: true, exposed: false, rpm: null, rel: 1, dip: 0, fov: 0, tilt: 0 },
    effort: { status: 'on', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false },
    quality: 1,
    ...overrides,
  };
}

describe('statusPresentation priority and effort honesty', () => {
  it('shows spin-up prompt when on-band during an unmet Push/Burn (positive baseline)', () => {
    const view = statusPresentation(base({
      drive: { level: 'push', speed: 22, met: false, exposed: true, rpm: 92, rel: 1, dip: 0, fov: 0, tilt: 0 },
    }));
    expect(view.text).toBe('Spin up · 92 RPM · shots getting through');
    expect(view.warn).toBe(true);
  });

  it('prioritizes Keep the pedals turning over spin-up or upcoming countdown when idle/under', () => {
    const duringPush = statusPresentation(base({
      effort: { status: 'under', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false },
      drive: { level: 'push', speed: 22, met: false, exposed: true, rpm: 92, rel: 1, dip: 0, fov: 0, tilt: 0 },
      upcoming: { label: 'Burn', level: 'burn', left: 3, watts: null, rpm: 96 },
      quality: 0.2,
    }));
    expect(duringPush.text).toBe('Keep the pedals turning');
    expect(duringPush.warn).toBe(true);
  });

  it('prioritizes Ease off over routine upcoming Cruise countdown when sprinting above Zone 2', () => {
    const overTarget = statusPresentation(base({
      effort: { status: 'over', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false },
      upcoming: { label: 'Cruise', level: 'cruise', left: 5, watts: null, rpm: null },
      drive: { level: 'burn', speed: 31, met: false, exposed: false, rpm: 97, rel: 1.4, dip: 1, fov: 1, tilt: 0.05 },
    }));
    expect(overTarget.text).toBe('Ease off · back to Zone 2');
    expect(overTarget.warn).toBe(true);
  });

  it('keeps the boss header visible while surfacing under/over effort as a secondary warning', () => {
    const onTargetBoss = statusPresentation(base({
      boss: { name: 'Iron Dreadnought', stage: 'Destroy the batteries', hp: 600, maxHp: 850, left: 42 },
    }));
    expect(onTargetBoss.text).toContain('Iron Dreadnought');
    expect(onTargetBoss.bossSubWarn).toBe('');

    const idleBoss = statusPresentation(base({
      boss: { name: 'Iron Dreadnought', stage: 'Destroy the batteries', hp: 600, maxHp: 850, left: 42 },
      effort: { status: 'under', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false },
    }));
    expect(idleBoss.text).toContain('Iron Dreadnought');
    expect(idleBoss.bossSubWarn).toBe('Keep the pedals turning');
    expect(idleBoss.warn).toBe(true);
  });

  it('asks for a little more power when pedalling under target, and to keep pedalling when stopped or in ERG', () => {
    const under = base({ effort: { status: 'under', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false } });
    expect(statusPresentation(under, false).text).toBe('Keep the pedals turning');
    expect(statusPresentation(under, true).text).toBe('A little more power');
    expect(statusPresentation({ ...under, effort: { ...under.effort, erg: true } }, true).text).toBe('Keep the pedals turning');
    const boss = { ...under, boss: { name: 'Iron Dreadnought', stage: 'Destroy the batteries', hp: 600, maxHp: 850, left: 42 } };
    expect(statusPresentation(boss, true).bossSubWarn).toBe('A little more power');
    expect(statusPresentation(base({ effort: { status: 'over', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false } }), true).text).toBe('Ease off · back to Zone 2');
  });
});
