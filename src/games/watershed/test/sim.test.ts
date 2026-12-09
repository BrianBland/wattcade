import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { module } from '../index';
import { makePlan, PLAN, PLAN_MINUTES, planAt, planMinutes, RIDE_LENGTHS } from '../sim/plan';
import { makeTerrain, NX, NY, SEA } from '../sim/terrain';
import { Jobs } from '../sim/objectives';
import { LEVELS, levelPlan } from '../sim/levels';
import { DEFAULT_WATER, Water, type Emit } from '../sim/water';
import { makeRng } from '../../../core';

const emit = (o: Partial<Emit> = {}): Emit => ({ flow: 12, dropVol: 0.35, speed: 4, sourceX: NX / 2, spread: 2, erodeMul: 1, ...o });
const sum = (a: Float32Array) => a.reduce((s, v) => s + v, 0);

describe('watershed plan', () => {
  it('is a 45 minute ride', () => { expect(PLAN_MINUTES).toBe(45); });
  it('planAt walks the blocks and ramps ERG', () => {
    expect(planAt(0).ftp).toBeCloseTo(PLAN[0].ftpFrom);
    expect(planAt(PLAN[0].minutes * 30).ftp).toBeCloseTo((PLAN[0].ftpFrom + PLAN[0].ftpTo) / 2);
    expect(planAt(PLAN[0].minutes * 60 + 1).block.name).toBe(PLAN[1].name);
    expect(planAt(46 * 60).done).toBe(true);
    for (const b of PLAN) { expect(b.ftpFrom).toBeLessThanOrEqual(1); expect(b.ftpTo).toBeGreaterThanOrEqual(0.4); }
  });
});

describe('watershed terrain', () => {
  it('falls from the spring to the sea and is deterministic', () => {
    const a = makeTerrain(5), b = makeTerrain(5);
    expect(a.h).toEqual(b.h);
    expect(a.h[2 * NX + NX / 2]).toBeGreaterThan(15);
    expect(a.h[(NY - 2) * NX + NX / 2]).toBeLessThan(SEA);
  });
});

describe('watershed water', () => {
  it('conserves soil: eroded = deposited + suspended + carried to sea (thermal moves soil but conserves it)', () => {
    const t = makeTerrain(3), w = new Water(t, makeRng(1));
    const before = sum(t.h);
    for (let i = 0; i < 30 * 60; i++) w.step(1 / 30, emit(), DEFAULT_WATER);
    const after = sum(t.h);
    expect(w.stats.eroded).toBeGreaterThan(10);
    expect(after - before).toBeCloseTo(-(w.suspended() + w.stats.toSea), 0);
  }, 60_000);
  it('water runs downhill to the sea', () => {
    const t = makeTerrain(3), w = new Water(t, makeRng(1));
    for (let i = 0; i < 30 * 100; i++) w.step(1 / 30, emit(), DEFAULT_WATER);
    let maxY = 0; for (let q = 0; q < w.n; q++) maxY = Math.max(maxY, w.y[q]);
    expect(maxY).toBeGreaterThan(t.coastY);
  }, 60_000);
  it('heavy parcels dig deeper near the spring than light ones (same flow)', () => {
    const cut = (dropVol: number, speed: number) => {
      const t = makeTerrain(3), w = new Water(t, makeRng(1));
      for (let i = 0; i < 30 * 60; i++) w.step(1 / 30, emit({ dropVol, speed }), DEFAULT_WATER);
      let d = 0; for (let k = 0; k < t.h.length; k++) d = Math.max(d, t.h0[k] - t.h[k]);
      return d;
    };
    expect(cut(0.6, 2)).toBeGreaterThan(cut(0.2, 9));
  }, 60_000);
  it('never exceeds the particle cap and never cuts below bedrock floor', () => {
    const t = makeTerrain(3), w = new Water(t, makeRng(1), 500);
    for (let i = 0; i < 30 * 60; i++) w.step(1 / 30, emit({ flow: 40, dropVol: 0.1 }), DEFAULT_WATER);
    expect(w.n).toBeLessThanOrEqual(500);
    expect(Math.min(...t.h)).toBeGreaterThanOrEqual(-8.5);
  }, 60_000); // 60 s of water at the particle cap: ~1.9 s locally
});

describe('watershed sim', () => {
  it('is deterministic and sends ERG', () => {
    const a = runHeadless({ game: module, script: 'cadence-follow', minutes: 1, seed: 4 });
    const b = runHeadless({ game: module, script: 'cadence-follow', minutes: 1, seed: 4 });
    expect(a.summary).toEqual(b.summary);
    expect(a.mixerCommands.some((c) => c.mode === 'erg')).toBe(true);
    expect(a.mixerCommands.every((c) => c.mode !== 'sim' || c.gradePct === 0)).toBe(true);
  }, 60_000);
  it('idle makes no water', () => {
    const r = runHeadless({ game: module, script: 'idle', minutes: 2, seed: 1 });
    expect(r.summary.parcels).toBe(0);
  });
});

// The 46-min autopilot achievement ride lives in scenarios.ts ('full ride'), run by `npm run sim:all`.

describe('watershed ride length', () => {
  it('makePlan fits every offered length, keeps the story, and 45 is the original plan', () => {
    for (const L of RIDE_LENGTHS) {
      const p = makePlan(L);
      expect(p.reduce((a, b) => a + b.minutes, 0)).toBeCloseTo(L);
      expect(p.map((b) => b.phase).filter((x, i, a) => a.indexOf(x) === i)).toEqual(['evaporate', 'cloud', 'rain', 'river', 'salmon']);
      expect(p.every((b) => b.minutes >= 1)).toBe(true);
      expect(p.filter((b) => b.job === 'village').length).toBe(L <= 20 ? 1 : L <= 30 ? 2 : L <= 45 ? 3 : 4);
    }
    expect(makePlan(45)).toEqual(PLAN);
  });
  it('waits in the pre-game menu until A (or a tap), then rides the chosen length', async () => {
    const { createGameSession, TimelineInput, testProfile } = await import('../../../core');
    const s = createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([{ t: 1, press: 'right' }, { t: 1.2, release: 'right' }]), fake: { script: 'z2' }, seed: 3 });
    s.step(30);
    expect(s.sim.inMenu?.()).toBe(true);
    s.sim.receive?.({ type: 'length', minutes: 20 });
    s.sim.receive?.({ type: 'start' });
    s.step(2);
    expect(s.sim.inMenu?.()).toBe(false);
    expect((s.sim.snapshot() as { rideS: number }).rideS).toBe(20 * 60);
    expect(s.sim.isOver()).toBe(false);
  });
  it('skipping the warm-up drops evaporation and cloud, and nothing else', () => {
    for (const L of RIDE_LENGTHS) {
      const full = makePlan(L), skip = makePlan(L, true);
      expect(skip[0].phase).toBe('rain');
      expect(skip).toEqual(full.filter((b) => b.phase !== 'evaporate' && b.phase !== 'cloud'));
      expect(planMinutes(skip)).toBeLessThan(L);
    }
  });
  it('Y in the menu skips the warm-up: the ride starts raining from a ready-made cloud', async () => {
    const { createGameSession, TimelineInput, testProfile } = await import('../../../core');
    const s = createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([{ t: 1, press: 'y' }, { t: 1.2, release: 'y' }, { t: 2, press: 'a' }, { t: 2.2, release: 'a' }]), fake: { script: 'z2' }, seed: 3 });
    s.step(45);
    type Snap = { menu: { skipWarmup: boolean; options: Array<{ length: number; minutes: number }> } | null; rideS: number; phase: string; sky: { size: number } };
    const m = (s.sim.snapshot() as Snap).menu!;
    expect(m.skipWarmup).toBe(true);
    expect(m.options.every((o) => o.minutes < o.length)).toBe(true);
    s.step(30);
    const snap = s.sim.snapshot() as Snap;
    expect(s.sim.inMenu?.()).toBe(false);
    expect(snap.phase).toBe('rain');
    expect(snap.rideS).toBe(planMinutes(levelPlan(LEVELS[0], true)) * 60);   // a new rider starts on campaign level 1
    expect(snap.sky.size).toBeGreaterThan(50);
  });
  it('a tap toggles the warm-up too', async () => {
    const { createGameSession, NullInput, testProfile } = await import('../../../core');
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
    s.sim.receive?.({ type: 'warmup', skip: true });
    s.sim.receive?.({ type: 'length', minutes: 30 });
    s.sim.receive?.({ type: 'start' });
    s.step(2);
    expect((s.sim.snapshot() as { phase: string; rideS: number }).phase).toBe('rain');
    expect((s.sim.snapshot() as { rideS: number }).rideS).toBe(planMinutes(makePlan(30, true)) * 60);
  });
  it('auto-starts after 25 s in the menu', async () => {
    const { createGameSession, NullInput, testProfile } = await import('../../../core');
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
    s.step(24 * 30); expect(s.sim.inMenu?.()).toBe(true);
    s.step(2 * 30); expect(s.sim.inMenu?.()).toBe(false);
  });
  it('hides virtual touch hoods on the tappable menu and publishes active play touchControls once started', async () => {
    const { createGameSession, NullInput, testProfile } = await import('../../../core');
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 3 });
    expect(s.sim.inMenu?.()).toBe(true);
    expect(s.sim.hud!().touchControls).toEqual([]);
    s.sim.receive?.({ type: 'start' });
    s.step(2);
    expect(s.sim.inMenu?.()).toBe(false);
    expect(s.sim.hud!().touchControls).toEqual(['left', 'right', 'y']);   // no A outside gate levels: the boost is a cadence surge
  });
  it('places all crop fields dry above sea level and non-overlapping across terrain seeds', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const t = makeTerrain(seed);
      const jobs = new Jobs(t);
      expect(jobs.fields.length).toBe(5);
      for (let a = 0; a < jobs.fields.length; a++) {
        const f = jobs.fields[a];
        for (const dy of [-f.r, 0, f.r]) for (const dx of [-f.r, 0, f.r]) {
          const i = Math.min(t.nx - 1, Math.max(0, Math.round(f.x + dx)));
          const j = Math.min(t.ny - 1, Math.max(0, Math.round(f.y + dy)));
          expect(t.h[j * t.nx + i], `seed ${seed} field ${a} corner (${i},${j})`).toBeGreaterThanOrEqual(SEA + 0.3);
        }
        expect(Math.hypot(f.x - jobs.village.x, f.y - jobs.village.y)).toBeGreaterThanOrEqual(jobs.village.r + f.r);
        for (let b = a + 1; b < jobs.fields.length; b++) {
          const g = jobs.fields[b];
          expect(Math.abs(f.x - g.x) >= f.r + g.r || Math.abs(f.y - g.y) >= f.r + g.r, `seed ${seed} fields ${a}/${b}`).toBe(true);
        }
      }
    }
  });
  it('tracks rapid cadence jumps via fastCadence instead of lagging behind cadence3s, and surges on a cadence jump, not a button', async () => {
    const { createGameSession, DataHub, NullInput, TimelineInput, testProfile } = await import('../../../core');
    const hub = new DataHub();
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), dataHub: hub, fake: false, seed: 3, simOpts: { level: 'first-spring', skipWarmup: true } });
    // Hold 65 rpm for 4 s so both cadence3s and fastCadence settle at 65 rpm
    for (let k = 0; k < 4 * 30; k++) {
      hub.store.ingestTrainer({ power: 160, cadence: 65, speedKph: 28 });
      s.step(1);
    }
    expect((s.sim.snapshot() as { cadence: number }).cadence).toBeCloseTo(65, 0);
    // Sudden sprint jump to 105 rpm for 0.5 s (15 ticks)
    for (let k = 0; k < 15; k++) {
      hub.store.ingestTrainer({ power: 200, cadence: 105, speedKph: 34 });
      s.step(1);
    }
    const bike3s = s.bikeStore.get().cadence3s;
    const simCad = (s.sim.snapshot() as { cadence: number }).cadence;
    expect(bike3s).toBeLessThan(80);        // positive baseline: 3s average is still lagging badly
    expect(simCad).toBeGreaterThan(92);     // fastCadence (tau=0.35 s) already climbed past 92 rpm
    s.sim.dispose?.();

    // The boost is a cadence surge, not a button: A does nothing outside gate levels; spinning up past your recent
    // cadence + surgeRpm sets it off, it lasts while you hold it (up to boostDuration), easing off ends it
    const surgeRide = () => {
      const h = new DataHub();
      const sess = createGameSession({ game: module, profile: testProfile(), input: new TimelineInput([{ t: 7, press: 'a' }, { t: 7.2, release: 'a' }]), dataHub: h, fake: false, seed: 3, simOpts: { menu: false, skipWarmup: true } });
      const ride = (rpm: number, sec: number) => { for (let k = 0; k < sec * 30; k++) { h.store.ingestTrainer({ power: 160, cadence: rpm, speedKph: 28 }); sess.step(1); } };
      const boost = () => (sess.sim.snapshot() as { boost: { active: boolean; ready: boolean; at: number } }).boost;
      return { sess, ride, boost };
    };
    const a = surgeRide();
    a.ride(75, 8);                                   // settled: armed, and the A press at 7 s set nothing off
    expect(a.boost().ready).toBe(true);
    expect(a.boost().active).toBe(false);
    expect(a.boost().at).toBeCloseTo(75 + 12, 0);
    a.ride(92, 1);                                   // surge
    expect(a.boost().active).toBe(true);
    expect(a.boost().ready).toBe(false);
    a.ride(75, 1);                                   // easing off ends it early
    expect(a.boost().active).toBe(false);
    a.sess.sim.dispose?.();
    // duration comes from ctx.tuning
    const b2 = surgeRide();
    b2.sess.tuning.set('watershed.boostDuration', 6);
    b2.ride(75, 8); b2.ride(92, 5);
    expect(b2.boost().active).toBe(true);            // the default 4 s surge would have ended
    b2.ride(92, 2);
    expect(b2.boost().active).toBe(false);           // capped, and holding the high cadence doesn't re-arm it
    b2.sess.sim.dispose?.();
  });
});
