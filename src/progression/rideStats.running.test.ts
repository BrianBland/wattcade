import { describe, expect, it } from 'vitest';
import type { BikeState, SessionSample, TrainerCommand } from '../contracts';
import { SessionRecorder } from '../core/recorder';
import { activeSeconds, speedFor, variabilityIndex, virtualRide } from './rideStats';

/** The totals written the plain way, over the whole ride: what the running ones must equal to the last bit. */
function plain(samples: readonly SessionSample[], kg: number) {
  let m = 0, climb = 0, sum = 0, acc4 = 0, n = 0;
  for (const s of samples) {
    const grade = s.mode === 'sim' && s.grade != null ? s.grade : 0, v = speedFor(Math.max(0, s.power), grade, kg);
    m += v; if (grade > 0) climb += v * grade / 100;
  }
  const ps = samples.filter((s) => s.cadence > 20).map((s) => s.power), avg = ps.reduce((a, b) => a + b, 0) / ps.length;
  ps.forEach((p, i) => { sum += p; if (i >= 30) sum -= ps[i - 30]; if (i >= 29) { acc4 += (sum / 30) ** 4; n++; } });
  return { km: m / 1000, climbM: climb, active: ps.length, vi: ps.length < 60 || avg <= 0 ? 0 : (acc4 / n) ** 0.25 / avg };
}
const now = (samples: SessionSample[], kg: number) =>
  ({ ...virtualRide(samples, kg), active: activeSeconds({ samples } as Parameters<typeof activeSeconds>[0]), vi: variabilityIndex(samples) });

/** Uneven riding on rolling grades, with a minute's strap dropout and a minute's trainer dropout, through the app's recorder. */
function rider(seed: number) {
  const rec = new SessionRecorder(); let t = 0, x = seed;
  return { samples: rec.samples, ride(seconds: number) {
    for (; seconds > 0; seconds--, t++) {
      x = (x * 1103515245 + 12345) % 2147483648;
      const gone = t >= 200 && t < 260, mode = t % 900 < 700 ? 'sim' : 'erg';
      const raw = { power: gone ? 0 : 90 + x % 217, cadence: gone ? 0 : 15 + x % 83, hr: t >= 100 && t < 160 ? null : 140 };
      rec.tick(1, { raw, effortZone: 2, trainerMode: mode } as BikeState, (mode === 'sim' ? { mode, gradePct: (x % 97) / 7 - 5 } : null) as TrainerCommand | null, 0);
    }
  } };
}

describe('ride totals that carry on during a ride', () => {
  it('equal a full count at every 10 s check, for two rides in turns', () => {
    const a = rider(1), b = rider(2);
    for (let i = 0; i < 100; i++) for (const r of [a, b]) { r.ride(10); expect(now(r.samples, 75)).toEqual(plain(r.samples, 75)); }
    expect(plain(a.samples, 75).climbM).toBeGreaterThan(0); expect(plain(a.samples, 75).vi).toBeGreaterThan(1);
    expect(now(structuredClone(a.samples), 75)).toEqual(now(a.samples, 75)); // as read back from the database
  });

  it('read only the samples added since the last check', () => {
    let reads = 0;
    const counted = (s: SessionSample): SessionSample => ({ ...s, get power() { reads++; return s.power; } });
    const r = rider(3); r.ride(1200);
    const samples = r.samples.slice(0, 1190).map(counted);
    now(samples, 75); expect(reads).toBeGreaterThan(1190); // the first check does read the ride
    samples.push(...r.samples.slice(1190).map(counted)); reads = 0;
    now(samples, 75); expect(reads).toBeGreaterThan(0); expect(reads).toBeLessThan(100);
  });

  it('start over when the ride is not the one counted before', () => {
    const { samples, ride } = rider(4), check = (kg = 75) => expect(now(samples, kg)).toEqual(plain(samples, kg));
    ride(300); check(); check(90); check(); // another weight, and back
    samples.length = 150; check(); // shorter
    samples[149].power += 100; check(); // last counted sample edited...
    samples[149] = { ...samples[149], cadence: 0 }; check(); // ...or replaced
    samples.length = 0; check(); ride(300); check(); // emptied and ridden again
  });
});
