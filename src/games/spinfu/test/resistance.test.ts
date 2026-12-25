import { describe, expect, it } from 'vitest';
import { canObserve, DEFAULT_CALIB, observeK, priorK, REF_FTP, REF_RPM } from '../../../core/resistanceCal';
import { levelForWave } from '../sim/resistance';

describe('Spin-Fu calibrated resistance model', () => {
  it('prior places reference effort at priorLevelPct', () => {
    const k0 = priorK(DEFAULT_CALIB);
    const lvl = levelForWave(REF_FTP, REF_RPM, 'cruise', k0, DEFAULT_CALIB);
    expect(lvl).toBeCloseTo(DEFAULT_CALIB.priorLevelPct, 0);
  });

  it('gives genuinely lighter brake for high-cadence swarm vs heavy low-cadence grind', () => {
    const k = priorK(DEFAULT_CALIB);
    const feather = levelForWave(0.54, 84, 'feather', k);
    const swarm = levelForWave(0.80, 106, 'swarm', k);
    const cruise = levelForWave(0.78, 88, 'cruise', k);
    const heavy = levelForWave(1.05, 66, 'heavy', k);

    expect(feather).toBeLessThan(swarm);
    expect(swarm).toBeLessThan(heavy);
    expect(cruise).toBeLessThan(heavy);
    expect(heavy - swarm).toBeGreaterThanOrEqual(20);
  });

  it('converges k toward a stiffer or softer trainer from steady observations', () => {
    const k0 = priorK(DEFAULT_CALIB);
    // Synthetic trainer that is 1.5x stiffer than prior
    const trueK = k0 * 1.5;
    let k = k0;
    const lvl = 25;
    const rpm = 90;
    const trueFtp = trueK * lvl * Math.pow(rpm / REF_RPM, DEFAULT_CALIB.alpha);

    expect(canObserve(lvl, rpm, trueFtp, 1.0)).toBe(false);
    expect(canObserve(lvl, rpm, trueFtp, 5.0)).toBe(true);
    expect(canObserve(lvl, 30, trueFtp, 5.0)).toBe(false);

    for (let i = 0; i < 90; i++) {
      k = observeK(k, k0, lvl, rpm, trueFtp, 1, DEFAULT_CALIB);
    }
    expect(k).toBeCloseTo(trueK, 3);
  });
});
