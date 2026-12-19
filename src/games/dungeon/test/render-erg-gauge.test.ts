import { describe, expect, it } from 'vitest';
import { ergGaugeSpec, type ErgGaugeSpec } from '../render/ergGauge';

const out = (): ErgGaugeSpec => ({ fill: 0, alpha: 0, color: '', resting: false });

describe('Purgatour ERG surge gauge', () => {
  it('hides when the field is null or missing (Grade mode, older sims)', () => {
    expect(ergGaugeSpec(null, 0, false, out())).toBeNull();
    expect(ergGaugeSpec(undefined, 0, false, out())).toBeNull();
    expect(ergGaugeSpec({ frac: 0.5, cdLeft: 0, armed: true }, 0, false, out())).not.toBeNull(); // positive baseline
  });
  it('fills with frac, clamped and finite', () => {
    expect(ergGaugeSpec({ frac: 0.5, cdLeft: 0, armed: true }, 0, false, out())!.fill).toBe(0.5);
    expect(ergGaugeSpec({ frac: 3, cdLeft: 0, armed: true }, 0, false, out())!.fill).toBe(1);
    expect(ergGaugeSpec({ frac: NaN, cdLeft: 0, armed: true }, 0, false, out())!.fill).toBe(0);
  });
  it('dims and empties while resting', () => {
    const filling = ergGaugeSpec({ frac: 0.6, cdLeft: 0, armed: true }, 0, false, out())!;
    const rest = ergGaugeSpec({ frac: 0, cdLeft: 20, armed: false }, 0, false, out())!;
    expect(rest.resting).toBe(true);
    expect(rest.fill).toBe(0);
    expect(rest.alpha).toBeLessThan(filling.alpha);
  });
  it('holds a steady alpha under reduced motion near full', () => {
    const a = new Set<number>(), r = new Set<number>();
    for (let i = 0; i < 30; i++) {
      a.add(ergGaugeSpec({ frac: 0.9, cdLeft: 0, armed: true }, i * 0.05, false, out())!.alpha);
      r.add(ergGaugeSpec({ frac: 0.9, cdLeft: 0, armed: true }, i * 0.05, true, out())!.alpha);
    }
    expect(a.size).toBeGreaterThan(1);
    expect(r.size).toBe(1);
  });
});

describe('Purgatour boss wind-up ring', () => {
  it('fills from 0 to 1 as the strike nears, finite on bad input', async () => {
    const { windupFrac } = await import('../render/combatFx');
    expect(windupFrac(2, 2)).toBe(0);
    expect(windupFrac(1, 2)).toBe(0.5);
    expect(windupFrac(0, 2)).toBe(1);
    expect(windupFrac(-1, 2)).toBe(1);
    expect(windupFrac(NaN, 2)).toBe(0);
    expect(windupFrac(1, 0)).toBe(0);
  });
});
