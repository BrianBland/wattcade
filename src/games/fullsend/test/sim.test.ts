import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, runHeadless, SCRIPTS, testProfile } from '../../../core';
import type { InputState } from '../../../contracts';
import { module } from '../index';
import { scenarios } from '../scenarios';
import { scenarioTests } from '../../scenarioTests';
import { landingGrade, leapRange, loopExit, loopRadius, medalFor, smashCount, targetSpeed } from '../sim/physics';
import { TOURS, weekOf, weeklyTour } from '../sim/tour';
import { flipName, hazardY, leapHazards, type FullSendSnapshot } from '../sim/sim';
import { updatePowerProfile } from '../../../progression/powerProfile';

describe('scenarios via runHeadless', () => {
  scenarioTests(module, scenarios);
  it('is deterministic', () => {
    const a = runHeadless({ game: module, script: 'mash', minutes: 8, seed: 9, simOpts: { tour: 'quick' } });
    const b = runHeadless({ game: module, script: 'mash', minutes: 8, seed: 9, simOpts: { tour: 'quick' } });
    expect(a.summary).toEqual(b.summary);
  });
});

describe('physics', () => {
  const g = 40, v = targetSpeed(1.1, 200 / 3.6);
  it('a leap gap sized for bronze is cleared at bronze speed', () => {
    const gap = leapRange(v, 35, g);
    expect(leapRange(v * 1.01, 35, g)).toBeGreaterThan(gap);
    expect(leapRange(v * 0.95, 35, g)).toBeLessThan(gap);
  });
  it('a loop sized for a speed is completed at that speed and not below', () => {
    const R = loopRadius(v, g);
    expect(loopExit(v, R, g)).toBeNull();
    const off = loopExit(v * 0.9, R, g)!;
    expect(off.slide).toBe(false);
    expect(off.angle).toBeGreaterThan(Math.PI / 2);
    expect(off.angle).toBeLessThan(Math.PI);
    expect(loopExit(v * 0.5, R, g)!.slide).toBe(true);
  });
  it('medals and smash counts rise with power', () => {
    const th = [1.2, 1.5, 1.8] as const;
    expect([1.0, 1.25, 1.6, 2].map((f) => medalFor(f, th))).toEqual([0, 1, 2, 3]);
    expect(smashCount(1.8, th, 10)).toBe(10);
    expect(smashCount(1.5, th, 10)).toBeGreaterThan(smashCount(1.2, th, 10));
    expect(smashCount(0.5, th, 10)).toBe(0);
  });
});

describe('tours', () => {
  it('end with a finale and stay near their advertised length', () => {
    for (const t of Object.values(TOURS)) {
      expect(t.sets.at(-1)!.finale).toBe(true);
      const total = t.warmupS + t.cooldownS + t.sets.reduce((a, s) => a + 20 + s.effortS + 5 + s.recoveryS, 0);
      expect(total / 60).toBeLessThan(t.id === 'quick' ? 20 : 31);
    }
  });
});

import { bumpAt, bumpH, takesOff } from '../sim/track';
describe('bumps (Line Rider hops)', () => {
  it('are continuous and come back to the road', () => {
    for (let x = 0; x < 20000; x += 0.25) expect(Math.abs(bumpH(x + 0.25, 7) - bumpH(x, 7))).toBeLessThan(0.6);
    const b = [...Array(200).keys()].map((k) => bumpAt(k * 140 + 70, 7)).find((q) => q?.kind === 'kicker')!;
    expect(bumpH(b.x0 - 0.01, 7)).toBe(0);
    expect(bumpH(b.x0 + b.len + 0.01, 7)).toBe(0);
    expect(bumpH(b.x0 + b.up, 7)).toBeCloseTo(b.h, 5);
  });
  it('fast riders take off over a crest that slow riders roll over', () => {
    const curv = -0.03; // 1/m, a roller crest
    expect(takesOff(40, curv, 30)).toBe(true);
    expect(takesOff(20, curv, 30)).toBe(false);
  });
  it('a Z2 cruise already gets airtime, a faster cruise gets more', () => {
    const z2 = runHeadless({ game: module, script: 'z2', minutes: 6, seed: 4, simOpts: { tour: 'quick' } }).summary;
    expect(Number(z2.hops)).toBeGreaterThan(10);
    expect(Number(z2.longestHopS)).toBeGreaterThan(0.4);
  });
});

describe('steering and landings', () => {
  const deg = (d: number) => (d * Math.PI) / 180;
  it('grades a landing by how far the bike is from the slope', () => {
    expect(landingGrade(deg(5))).toBe('perfect');
    expect(landingGrade(deg(-12))).toBe('good');
    expect(landingGrade(deg(20))).toBe('ok');
    expect(landingGrade(deg(-35))).toBe('bad');
  });
  it('hands-off riding never crashes and earns no flow; good steering is faster for the same watts', () => {
    const run = (autolean: boolean) => runHeadless({ game: module, script: 'z2', minutes: 10, seed: 3, simOpts: { tour: 'quick', autolean } }).summary;
    const hands = run(false), steer = run(true);
    expect(Number(hands.badLandings)).toBe(0);
    expect(Number(hands.flowPeakPct)).toBeLessThan(15);
    expect(Number(steer.perfectLandings)).toBeGreaterThan(20);
    expect(Number(steer.flowPeakPct)).toBeGreaterThanOrEqual(20);
    expect(Number(steer.distanceKm)).toBeGreaterThan(Number(hands.distanceKm) * 1.08);
  });
  it('holding a hard forward lean crashes landings, which bounce and cost speed', () => {
    const lean: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 1, paddleIdleS: 0, source: 'script' };
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => lean }, fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): { mode: string; v: number; landGrade: string | null } }).snapshot();
    let bad = 0, lost = 0, prevV = 0, prevMode = '';
    for (let i = 0; i < 60 * 240; i++) {
      s.step(1);
      const q = snap();
      if (prevMode === 'hop' && q.landGrade === 'bad' && q.v < prevV * 0.9) { bad++; lost += 1 - q.v / prevV; }
      prevV = q.v; prevMode = q.mode;
    }
    expect(bad).toBeGreaterThan(3);
    expect(lost / bad).toBeGreaterThan(0.12);
  });
});

describe('leaps', () => {
  it('pit hazards peak right on your arc, so holding your line gets you hit', () => {
    const vx = 50, vy0 = 35, g = 28, len = 120;
    for (const z of leapHazards(3, 0, len, vx, vy0, g, 5)) {
      const tx = z.x / vx, arc = vy0 * tx - (g * tx * tx) / 2;
      expect(Math.abs(hazardY(z, tx) - arc)).toBeLessThan(2);
      expect(z.x).toBeGreaterThan(len * 0.15); expect(z.x).toBeLessThan(len * 0.85);
    }
  });
  it('steering round the hazards (the pilot dodges) gets hit less than riding hands-off', () => {
    const run = (autolean: boolean) => Number(runHeadless({ game: module, script: 'hook-responsive', minutes: 14, seed: 3, simOpts: { tour: 'classic', forks: 'alternate', autolean } }).summary.scorched);
    expect(run(true)).toBeLessThan(Math.max(1, run(false)));
  });
});

describe('loops: pedal round', () => {
  const toLoop = () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'classic', forks: 'main' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 30 && !(snap().mode === 'loop'); i++) s.step(1);
    return { s, snap };
  };
  const finish = (r: ReturnType<typeof toLoop>) => { for (let i = 0; i < 30 * 30 && r.snap().phase === 'payoff' && r.snap().piece?.medal === -1; i++) r.s.step(1); return r.snap().results.at(-1)!; };
  it('keep pedalling hard and you get all the way round', () => {
    const r = toLoop(); expect(r.snap().mode).toBe('loop');
    expect(r.snap().piece!.len).toBeGreaterThan(20); // a big loop
    expect(finish(r).detail).toBe('pedalled round');
  });
  it('ease off once the sprint ends and the sprint you rode still carries you round', () => {
    const r = toLoop();
    const fb = r.s.fakeBike!; fb.script = null; fb.manual = { cadence: 85, power: 120, hr: null }; // a recovery spin
    expect(finish(r).detail).toBe('pedalled round');
  });
  it('a sprint that missed and no pedalling in the loop: you fall off or roll back', () => {
    SCRIPTS['weak-loop'] = { name: 'weak-loop', description: '0.8 FTP sprints, then nothing', usesHooks: true, cadence: () => 80,
      powerFtp: (_t, e) => ((e.hooks as { shielded?: boolean } | undefined)?.shielded ? 0.8 : 0.5) };
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'weak-loop' }, simOpts: { tour: 'classic', forks: 'main' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 30 && !(snap().mode === 'loop'); i++) s.step(1);
    expect(snap().mode).toBe('loop');
    const fb = s.fakeBike!; fb.script = null; fb.manual = { cadence: 0, power: 0, hr: null };
    for (let i = 0; i < 30 * 30 && snap().phase === 'payoff' && snap().piece?.medal === -1; i++) s.step(1);
    const res = snap().results.at(-1)!;
    expect(res.medal).toBe(0); expect(res.detail).not.toBe('pedalled round');
  });
});

describe('outrun: duck into the cave', () => {
  it('you slip inside, the chaser slams into the mouth, and you coast to a stop in the dark', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'quick', forks: 'main' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 30 && !(snap().piece?.kind === 'outrun' && snap().phase === 'payoff'); i++) s.step(1);
    const mouth = snap().piece!.x0;
    expect(snap().piece!.len).toBeGreaterThan(20);
    expect(Math.abs(snap().x - mouth)).toBeLessThan(4); // the sprint ends at the cave mouth
    for (let i = 0; i < 30 * 10 && snap().phase === 'payoff'; i++) s.step(1);
    const p = snap().piece!;
    expect(p.crashAt).toBeGreaterThan(0);
    expect(snap().x).toBeGreaterThan(mouth + 5); // inside
    expect(snap().x).toBeLessThan(mouth + p.len); // and still in the dark
  });
});

describe('outrun: the chaser is fair against your own bests', () => {
  SCRIPTS['even-fs'] = { name: 'even-fs', description: '1.6 FTP sprints', usesHooks: true, cadence: () => 90,
    powerFtp: (_t, e) => ((e.hooks as { shielded?: boolean } | undefined)?.shielded ? 1.6 : 0.6) };
  SCRIPTS['weak-fs'] = { name: 'weak-fs', description: '1.0 FTP sprints', usesHooks: true, cadence: () => 90,
    powerFtp: (_t, e) => ((e.hooks as { shielded?: boolean } | undefined)?.shielded ? 1.0 : 0.6) };
  const outrun = (store: { data?: unknown }, script: string) => {
    const prof = testProfile();
    (prof as { gameData?: Record<string, unknown> }).gameData = store.data ? { fullsend: store.data } : {};
    const s = createGameSession({ game: module, profile: prof, input: new NullInput(), fake: { script }, simOpts: { tour: 'quick', forks: 'main' }, seed: 3, onSave: (d) => { store.data = d; } });
    while (!s.sim.isOver()) s.step(300);
    return (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot().results.find((r) => r.kind === 'outrun')!;
  };
  it('matching your best off a recovery spin keeps you clear', () => {
    const store: { data?: unknown } = {};
    outrun(store, 'even-fs');
    const again = outrun(store, 'even-fs'); // now the chaser runs at your personal bronze pace
    expect(again.detail).toMatch(/clear/); expect(again.medal).toBe(3);
  });
  it('falling well short gets you caught, but a catch is a stumble, not a spiral', () => {
    const store: { data?: unknown } = {};
    outrun(store, 'even-fs');
    const weak = outrun(store, 'weak-fs');
    expect(weak.detail).toMatch(/caught/);
    expect(Number(/caught (\d+)/.exec(weak.detail)![1])).toBeLessThanOrEqual(8);
  });
});

describe('flips', () => {
  it('holding a full lean in a long hop tucks into a flip; a clean landing counts it, with flow', () => {
    const lean: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 1, paddleR: 0, paddleIdleS: 0, source: 'script' };
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => lean }, fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    let maxSpin = 0, named = '';
    for (let i = 0; i < 30 * 600; i++) { s.step(1); const q = snap(); maxSpin = Math.max(maxSpin, Math.abs(q.spun)); if (q.flip) named = q.flip.name; }
    expect(maxSpin).toBeGreaterThan(2 * Math.PI); // a held lean really does go all the way round
    expect(flipName(2, true)).toBe('Double Backflip'); expect(flipName(1, false)).toBe('Frontflip');
    const flips = Number(s.sim.summary().flips);
    if (flips > 0) expect(named).toMatch(/Backflip/);
  });
});

describe('altitude: momentum takes you up to the sky islands and the moon', () => {
  it('a rider who keeps their flow up and flies the rings launches to the sky, then the moon, falls into the sea and breaches back', () => {
    const r = runHeadless({ game: module, script: 'cadence-follow', minutes: 32, seed: 3, simOpts: { tour: 'classic', autolean: true, autojet: true } });
    const sm = r.summary;
    expect(Number(sm.skyVisits)).toBeGreaterThanOrEqual(1);
    expect(Number(sm.moonVisits)).toBeGreaterThanOrEqual(1);
    expect(Number(sm.splashdowns)).toBeGreaterThanOrEqual(1);
    const order = r.events.filter((e) => e.type === 'launch').map((e) => (e.data as { to: string }).to);
    const m = order.indexOf('moon');
    expect(order[m - 1]).toBe('sky'); expect(order.slice(m, m + 3)).toEqual(['moon', 'sea', 'ground']); // thrown off the moon, then the breach out of the sea
  });
  it('the moon is rare: clean landings alone take you to the sky but not the moon (it needs rings up there)', () => {
    const r = runHeadless({ game: module, script: 'z2', minutes: 10, seed: 3, simOpts: { tour: 'quick', autolean: true } });
    expect(Number(r.summary.skyVisits)).toBeGreaterThanOrEqual(1);
    expect(Number(r.summary.moonVisits)).toBe(0);
  });
  it('lean back as you fall and you glide down to the road instead of the sea', () => {
    const r = runHeadless({ game: module, script: 'cadence-follow', minutes: 10, seed: 3, simOpts: { tour: 'quick', autolean: true, autojet: true, glide: true } });
    expect(Number(r.summary.touchdowns)).toBeGreaterThanOrEqual(1);
    expect(r.events.some((e) => e.type === 'glide')).toBe(true);
    expect(Number(r.summary.splashdowns)).toBe(0);
  });
  it.each([['left', 'touchdowns', 'splashdowns'], ['right', 'splashdowns', 'touchdowns']] as const)('while the glide tip shows, holding %s ends the fall in %s', (button, hit, miss) => {
    const idle = new NullInput(), held: InputState = { ...idle.state(), held: new Set([button]) };
    const tipped = () => !!s.sim.hud!().cues?.some((c) => c.id === 'fs.glide');
    const s = createGameSession({
      game: module, profile: testProfile(), fake: { script: 'cadence-follow' }, seed: 3, simOpts: { tour: 'quick', autolean: true, autojet: true },
      input: { beginTick() {}, state: () => (tipped() ? held : idle.state()) },
    });
    s.step(30 * 60 * 10);
    const sm = s.sim.summary();
    expect(Number(sm[hit])).toBeGreaterThanOrEqual(1);
    expect(Number(sm[miss])).toBe(0);
  });
  it('a hands-off rider stays on the road', () => {
    const sm = runHeadless({ game: module, script: 'z2', minutes: 10, seed: 3, simOpts: { tour: 'quick' } }).summary;
    expect(Number(sm.skyVisits)).toBe(0);
    expect(Number(sm.peakAltM)).toBeLessThan(30);
  });
});

describe('mega ramp', () => {
  it('a full lift meter puts a mega ramp ahead, and you go up a layer off its lip (not off a random bump)', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { tour: 'quick', autolean: true }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 10 && snap().mega === null; i++) s.step(1);
    const lip = snap().mega!, x0 = snap().x;
    expect(lip - x0).toBeGreaterThan(150); // it shows up well ahead, so you see it coming
    let launchX = NaN;
    for (let i = 0; i < 30 * 30 && Number.isNaN(launchX); i++) { s.step(1); if (snap().toTier) launchX = snap().x; }
    expect(Math.abs(launchX - lip)).toBeLessThan(3);
  });
});

describe('jet, rings and stars up high', () => {
  it('a rider who jets (spinning above the cadence line) to the rings catches them', () => {
    const sm = runHeadless({ game: module, script: 'cadence-follow', minutes: 10, seed: 3, simOpts: { tour: 'quick', autolean: true, autojet: true } }).summary;
    expect(Number(sm.jetS)).toBeGreaterThan(2);
    expect(Number(sm.rings)).toBeGreaterThanOrEqual(3);
    expect(Number(sm.stars)).toBeGreaterThanOrEqual(1);
  });
  it('holding the jet at an ordinary cadence does nothing (it never asks for threshold power in a recovery)', () => {
    const jetIn: InputState = { held: new Set(['b']), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => jetIn }, fake: { script: 'z2' }, simOpts: { tour: 'quick', autolean: true }, seed: 3 });
    let weak = 0;
    for (let i = 0; i < 30 * 300; i++) { s.step(1); if ((s.sim as unknown as { snapshot(): { jet: string | null } }).snapshot().jet === 'weak') weak++; }
    expect(weak).toBeGreaterThan(0);
    expect(Number(s.sim.summary().jetS)).toBe(0);
  });
});

describe('forks: pick your route', () => {
  it('every set has an alternative branch with the same sprint length', () => {
    for (const t of Object.values(TOURS)) for (const s of t.sets) {
      expect(s.alt).toBeTruthy();
      expect(s.alt!.kind !== s.kind || s.alt!.biome !== s.biome).toBe(true);
    }
  });
  it('taking the other branch changes the set pieces and scenery, not the sprint lengths', () => {
    const run = (forks: 'main' | 'alt') => runHeadless({ game: module, script: 'hook-responsive', minutes: 22, seed: 5, simOpts: { tour: 'quick', forks } });
    const a = run('main'), b = run('alt');
    expect(a.summary.altRoutes).toBe(0);
    expect(b.summary.altRoutes).toBe(5);
    const kinds = (r: typeof a) => r.events.filter((e) => e.type === 'setPiece').map((e) => (e.data as { kind: string }).kind);
    expect(kinds(a)).toEqual(TOURS.quick.sets.map((s) => s.kind));
    expect(kinds(b)).toEqual(TOURS.quick.sets.map((s) => s.alt!.kind));
    expect(a.isOver && b.isOver).toBe(true); // (payoff animations differ in length, sprints don't)
  });
  it('a forced route (forks simOpt) publishes no fork in the snapshot; an open one does (baseline)', () => {
    const seen = (simOpts: Record<string, unknown>) => {
      const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts, seed: 3 });
      let n = 0;
      while ((s.sim.snapshot() as FullSendSnapshot).phase === 'warmup') { s.step(30); if ((s.sim.snapshot() as FullSendSnapshot).fork) n++; }
      return n;
    };
    expect(seen({ tour: 'quick' })).toBeGreaterThan(0);
    expect(seen({ tour: 'quick', forks: 'alt' })).toBe(0);
  });
  it('pressing right while the fork is open takes the other branch', () => {
    const right: InputState = { held: new Set(), pressed: new Set(['right']), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => right }, fake: { script: 'z2' }, simOpts: { tour: 'quick' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): { fork: { pick: number } | null; phase: string; piece: { kind: string } | null } }).snapshot();
    let sawFork = false;
    while (snap().phase === 'warmup') { s.step(30); if (snap().fork) { sawFork = true; expect(snap().fork!.pick).toBe(1); } }
    expect(sawFork).toBe(true);
    expect(snap().piece?.kind).toBe(TOURS.quick.sets[0].alt!.kind);
  });
});

describe('hud honesty', () => {
  const none: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  type Q = { phase: string; mode: string; tier: string; toTier: string | null; fork: unknown };
  const mk = (simOpts: Record<string, unknown>) => {
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => none }, fake: { script: 'z2' }, simOpts, seed: 3 });
    return { s, snap: () => (s.sim as unknown as { snapshot(): Q }).snapshot() };
  };
  it('the route buttons show only on the road while the fork is open; in the air ◀ ▶ are lean', () => {
    const { s, snap } = mk({ tour: 'quick' });
    let road = 0, air = 0;
    while (snap().phase === 'warmup') {
      s.step(1);
      const q = snap(), left = s.sim.hud!().controls!.find((c) => c.button === 'left')!;
      if (q.phase !== 'warmup' || !q.fork) { expect(left.shortLabel).toBe('Back'); continue; }
      if (q.mode === 'road') { road++; expect(left.shortLabel).toBe('Route ◀'); }
      else if (q.mode === 'hop') { air++; expect(left.shortLabel).toBe('Back'); expect(left.active).toBe(true); }
    }
    expect(road).toBeGreaterThan(0);
    expect(air).toBeGreaterThan(0);
  });
  it('the jet button is offered only where the jet can fire (up high, outside sprints)', () => {
    const { s, snap } = mk({ tour: 'quick', autolean: true });
    let on = 0, off = 0;
    for (let i = 0; i < 30 * 60 * 12; i++) {
      s.step(1);
      const q = snap(), h = s.sim.hud!(), can = (q.tier === 'sky' || q.tier === 'moon') && !q.toTier && (q.mode === 'road' || q.mode === 'hop') && q.phase !== 'effort' && q.phase !== 'payoff';
      expect(h.touchControls!.includes('b')).toBe(can);
      expect(!!h.controls!.find((c) => c.button === 'b')!.active).toBe(can);
      if (can) on++; else off++;
    }
    expect(on).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(0);
  });
  it('the warm-up ends with a build to tempo before the first sprint', () => {
    const { s, snap } = mk({ tour: 'quick' });
    const labels: string[] = [];
    let buildTicks = 0;
    while (snap().phase === 'warmup') {
      const z = s.sim.hud!().targetZone!;
      if (labels.at(-1) !== z.label) labels.push(z.label!);
      if (z.label === 'Warm-up: build') { buildTicks++; expect([z.min, z.max]).toEqual([2, 3]); } else expect(z.max).toBe(2);
      s.step(1);
    }
    expect(labels).toEqual(['Warm-up', 'Warm-up: build']);
    expect(buildTicks).toBeGreaterThan(30 * 60);
  });
  it('the last seconds of every approach ask for cadence, and only then', () => {
    const { s, snap } = mk({ tour: 'quick' });
    let asked = 0, early = 0, approaches = 0, prev = '';
    for (let i = 0; i < 30 * 60 * 12; i++) {
      s.step(1);
      const q = snap() as Q & { next: { inS: number } | null }, h = s.sim.hud!();
      if (q.phase === 'approach' && prev !== 'approach') approaches++;
      prev = q.phase;
      if (q.phase !== 'approach') { if (h.targetCadence) expect(h.targetCadence.label).not.toBe('Spin up'); continue; }
      if (h.targetCadence) { asked++; expect(h.targetCadence.min).toBe(90); expect(q.next!.inS).toBeLessThanOrEqual(8.001); } else { early++; expect(q.next!.inS).toBeGreaterThan(7.9); }
    }
    expect(approaches).toBeGreaterThanOrEqual(3);
    expect(asked).toBeGreaterThan(approaches * 7 * 30);
    expect(early).toBeGreaterThan(asked);
  });
});

describe('recoveries fit the tour', () => {
  const rests = (tour: string) => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, simOpts: { tour }, seed: 3 });
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 60 * 14 && !s.sim.isOver(); i++) {
      s.step(1);
      if ((s.sim.snapshot() as FullSendSnapshot).phase !== 'recovery') continue;
      const h = s.sim.hud!();
      seen.add(`${h.targetZone!.label}:${h.targetZone!.max}:${h.targetCadence ? `${h.targetCadence.label ?? ""}${h.targetCadence.min}` : '-'}`);
    }
    return [...seen];
  };
  it('a mixed tour recovers in zone 1-2 (baseline), full rest caps at zone 1, short rest asks to keep spinning', () => {
    expect(rests('quick')).toEqual(['Recover:2:-']);
    expect(rests('punch')).toEqual(['Full rest:1:-']);
    expect(rests('repeat')).toEqual(['Recover:2:Keep spinning80']);
  });
});

describe('ERG-only trainers', () => {
  const none: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  const ride = (caps: Record<string, boolean> | null) => {
    const s = createGameSession({ game: module, profile: testProfile(), input: { beginTick() {}, state: () => none }, fake: { script: 'sprints' }, simOpts: { tour: 'quick' }, seed: 3 });
    if (caps) (s.ctx as { trainerCapabilities?: () => unknown }).trainerCapabilities = () => caps;
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    const modes = new Set<string>(); let effortW = 0, cruiseW = 0, airW = 0;
    for (let i = 0; i < 30 * 60 * 12; i++) {
      s.step(1);
      const c = s.mixer.compute(), q = snap();
      modes.add(c.mode);
      if (c.mode !== 'erg') continue;
      if (q.phase === 'effort' && q.piece) { effortW = c.watts; expect(c.watts).toBeCloseTo(Math.min(q.piece.th[1] * 1.02, 1.5) * testProfile().ftp, -1); }
      else if (q.phase === 'recovery' && q.mode === 'road') cruiseW = c.watts;
      else if (q.phase === 'payoff' && q.mode === 'air') airW = c.watts;
    }
    return { modes, effortW, cruiseW, airW };
  };
  it('a smart trainer with sim mode still rides grades (baseline)', () => {
    const r = ride({ erg: true, resistance: true, sim: true });
    expect([...r.modes]).toEqual(['sim']);
  });
  it('an ERG-only trainer gets an easy target, raised to the silver zone at GO', () => {
    const r = ride({ erg: true, resistance: false, sim: false });
    expect([...r.modes]).toEqual(['erg']);
    expect(r.cruiseW).toBeCloseTo(0.55 * testProfile().ftp, -1);
    expect(r.effortW).toBeGreaterThan(r.cruiseW * 1.4);
  });
  it('an ERG-only trainer eases the target in a payoff flight, like the airtime grade', () => {
    const r = ride({ erg: true, resistance: false, sim: false });
    expect(r.cruiseW).toBeCloseTo(0.55 * testProfile().ftp, -1); // baseline: cruising holds the easy target
    expect(r.airW).toBeCloseTo(0.4 * testProfile().ftp, -1);
  });
});

describe('setup screen and saves', () => {
  const mkCtxSession = (store: { data?: unknown }, simOpts: Record<string, unknown>, input?: { beginTick(): void; state(): InputState }) => {
    const prof = testProfile();
    (prof as { gameData?: Record<string, unknown> }).gameData = store.data ? { fullsend: store.data } : {};
    return createGameSession({ game: module, profile: prof, input: input ?? { beginTick() {}, state: () => idle }, fake: { script: 'hook-responsive' }, simOpts, seed: 3, onSave: (d) => { store.data = d; } });
  };
  const idle: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  it('waits in the menu, ◀ ▶ picks the tour, A starts, and the choice is saved', () => {
    let st: InputState = idle;
    const store: { data?: unknown } = {};
    const s = mkCtxSession(store, {}, { beginTick() {}, state: () => st });
    const snap = () => (s.sim as unknown as { snapshot(): { menu: { tour: string } | null; tourName: string } }).snapshot();
    s.step(10);
    expect(s.sim.inMenu?.()).toBe(true);
    const first = snap().menu!.tour;
    st = { ...idle, pressed: new Set(['right']) }; s.step(1); st = idle; s.step(1);
    expect(snap().menu!.tour).not.toBe(first);
    st = { ...idle, pressed: new Set(['a']) }; s.step(1); st = idle; s.step(1);
    expect(s.sim.inMenu?.()).toBe(false);
    expect((store.data as { lastTour: string }).lastTour).not.toBe(first);
  });
  it('a finished ride saves the best result per tour and the progress line shows it', () => {
    const store: { data?: unknown } = {};
    const s = mkCtxSession(store, { tour: 'quick' });
    while (!s.sim.isOver()) s.step(300);
    const sv = store.data as { best: Record<string, { golds: number }>; rides: number };
    expect(sv.rides).toBe(1);
    expect(sv.best.quick.golds).toBeGreaterThanOrEqual(2);
    expect(module.progressLine!(sv)).toMatch(/Quick Send: \d+ gold/);
  });
});

describe('sprint scoring: the whole interval counts', () => {
  /** A rider who sprints at `f(secondsIntoSprint, setIndex)` FTP during each sprint window and rides 0.6 FTP otherwise. */
  const shaped = (name: string, f: (s: number, i: number) => number) => {
    let st = -1, n = -1, was = false;
    SCRIPTS[name] = { name, description: name, usesHooks: true, cadence: () => 90,
      powerFtp: (t, e) => { const h = (e.hooks ?? {}) as { shielded?: boolean }; if (h.shielded) { if (!was) { st = t; n++; } was = true; return f(t - st, n); } was = false; return 0.6; } };
    return name;
  };
  const eff = TOURS.quick.sets.map((q) => q.effortS);
  const medalsOf = (script: string) => runHeadless({ game: module, script, minutes: 22, seed: 5, simOpts: { tour: 'quick', forks: 'main' } })
    .events.filter((e) => e.type === 'setPiece').map((e) => Number((e.data as { medal: number }).medal));
  it('a late 5 s kick after soft-pedalling no longer wins the 15–25 s set pieces', () => {
    const m = medalsOf(shaped('fs-backload', (s, i) => (s > eff[i] - 5 ? 2.2 : 0.6)));
    expect(m[1]).toBeLessThan(3); expect(m[3]).toBeLessThan(3); expect(m[4]).toBeLessThan(3);
  });
  it('going all out from GO and dying at the end does the work (bronze) but is not a sustained gold', () => {
    const m = medalsOf(shaped('fs-frontload', (s, i) => (s < eff[i] - 5 ? 2.2 : 0.9)));
    expect(m[1]).toBe(1); expect(m[4]).toBe(1);
  });
  it('holding the gold zone steadily for the whole sprint wins gold, even with the mean only just over the line', () => {
    const m = medalsOf(shaped('fs-steady', () => 1.75));
    expect(m.filter((x) => x === 3).length).toBeGreaterThanOrEqual(3); // (a 20 s piece guessed from a 25 s best asks a little more)
  });
});

describe('personal targets', () => {
  SCRIPTS['beginner-fs'] = { name: 'beginner-fs', description: '1.1 FTP sprints', usesHooks: true, cadence: () => 90,
    powerFtp: (_t, e) => ((e.hooks as { shielded?: boolean } | undefined)?.shielded ? 1.1 : 0.6) };
  const ride = (store: { data?: unknown }, script: string, difficulty = 1) => {
    const prof = testProfile();
    (prof as { gameData?: Record<string, unknown> }).gameData = store.data ? { fullsend: store.data } : {};
    (prof.settings as { difficulty: number }).difficulty = difficulty;
    const s = createGameSession({ game: module, profile: prof, input: new NullInput(), fake: { script }, simOpts: { tour: 'quick', forks: 'main' }, seed: 3, onSave: (d) => { store.data = d; } });
    while (!s.sim.isOver()) s.step(300);
    return { sm: s.sim.summary(), save: store.data as { pb: Record<string, number>; ghost?: Record<string, number[]> } };
  };
  it('after a ride your bests set the targets: a strong rider has to keep riding near them for gold', () => {
    const store: { data?: unknown } = {};
    const first = ride(store, 'hook-responsive');
    expect(Number(first.sm.gold)).toBeGreaterThanOrEqual(2);
    expect(Object.keys(first.save.pb).length).toBeGreaterThanOrEqual(4);
    expect(first.save.ghost?.quick?.length).toBeGreaterThan(600); // the best run is saved as a ghost
    const lazy = ride(store, 'beginner-fs');
    expect(Number(lazy.sm.gold)).toBe(0); // 1.1 FTP is far below this rider's bests now
  });
  it('a new rider at 1.1 FTP medals more once targets are their own', () => {
    const store: { data?: unknown } = {};
    const a = ride(store, 'beginner-fs'), b = ride(store, 'beginner-fs');
    const pts = (s: Record<string, number | string>) => Number(s.gold) * 3 + Number(s.silver) * 2 + Number(s.bronze);
    expect(pts(b.sm)).toBeGreaterThan(pts(a.sm));
    expect(Number(b.sm.missed)).toBeLessThan(Number(a.sm.missed));
  });
  it('a dive ridden fast surfaces early, so its power counts for less toward the full-length best', () => {
    const store: { data?: unknown } = {};
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'classic', forks: 'main' }, seed: 3, onSave: (d) => { store.data = d; } });
    while (!s.sim.isOver()) s.step(300);
    const sus = (store.data as { sus: Record<string, number> }).sus;
    expect(sus['60']).toBeGreaterThan(1.3); // the 60 s chase runs its full length: what you held is what counts
    expect(sus['45']).toBeLessThan(sus['60'] * 0.98); // the 45 s dive was over well inside 45 s
    expect(sus['45']).toBeGreaterThan(sus['60'] * 0.85);
  });
  it('zones come from what you sustained: ride the same way again and it is gold, ease off 10 % and it is not', () => {
    const fade = (k: number) => (_t: number, e: { hooks?: unknown }) => {
      const h = (e.hooks ?? {}) as { shielded?: boolean };
      return h.shielded ? k * 1.8 : 0.6;
    };
    SCRIPTS['steady-fs'] = { name: 'steady-fs', description: '1.8 FTP', usesHooks: true, cadence: () => 90, powerFtp: fade(1) };
    SCRIPTS['steady90-fs'] = { name: 'steady90-fs', description: '1.62 FTP', usesHooks: true, cadence: () => 90, powerFtp: fade(0.9) };
    const store: { data?: unknown } = {};
    ride(store, 'steady-fs');
    expect(Object.keys((store.data as { sus: Record<string, number> }).sus).length).toBeGreaterThanOrEqual(4);
    expect(Number(ride(store, 'steady-fs').sm.gold)).toBe(5);
    const easy = ride(store, 'steady90-fs').sm;
    expect(Number(easy.gold)).toBe(0); expect(Number(easy.silver) + Number(easy.bronze)).toBeGreaterThanOrEqual(4);
  });
});

describe('tours with a purpose, and the weekly tour', () => {
  it('every tour says what it trains', () => {
    for (const t of Object.values(TOURS)) { expect(t.intent.focus.length).toBeGreaterThan(3); expect(t.intent.why.length).toBeGreaterThan(10); }
    expect(TOURS.punch.sets.every((q) => q.effortS <= 12 && (q.finale || q.recoveryS >= 150))).toBe(true); // short and full rest
    expect(TOURS.repeat.sets.every((q) => q.effortS === 30 && (q.finale || q.recoveryS <= 75))).toBe(true); // short rest
  });
  it('the weekly tour is the same all week, changes next week, and rotates its focus', () => {
    expect(weeklyTour(2970)).toEqual(weeklyTour(2970));
    expect(JSON.stringify(weeklyTour(2971).sets)).not.toBe(JSON.stringify(weeklyTour(2970).sets));
    expect(new Set([2970, 2971, 2972].map((w) => weeklyTour(w).intent.focus)).size).toBe(3);
    expect(weekOf(20423)).toBe(weekOf(20429)); expect(weekOf(20430)).toBe(weekOf(20429) + 1); // Monday to Sunday
    for (const w of [2970, 2971, 2972]) for (const q of weeklyTour(w).sets) if (q.kind === 'dive') expect(['underwater', 'marsh']).toContain(q.biome);
  });
  it("this week's ride is raced against last week's", () => {
    const store: { data?: unknown } = {};
    const ride = (week: number) => {
      const prof = testProfile();
      (prof as { gameData?: Record<string, unknown> }).gameData = store.data ? { fullsend: store.data } : {};
      const s = createGameSession({ game: module, profile: prof, input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'weekly', week, forks: 'main' }, seed: 3, onSave: (d) => { store.data = d; } });
      while (!s.sim.isOver()) s.step(300);
      return (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    };
    const a = ride(2970);
    expect(a.lastWeekScore).toBe(0);
    const b = ride(2971);
    expect(b.lastWeekScore).toBe(a.score);
    const save = store.data as { weeks: Array<{ week: number }>; best: Record<string, unknown> };
    expect(save.weeks.map((w) => w.week)).toEqual([2970, 2971]);
    expect(Object.keys(save.best)).toEqual(['weekly-2971']); // only this week's weekly best is kept
  });
});

describe('coaching: heart-rate paced rests and a first-ride calibration', () => {
  const run = (tour: string, hr: number | null) => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour, forks: 'main' }, seed: 3 });
    if (hr !== null) { s.bikeStore.setConnected({ hr: true }); s.fakeBike!.manual.hr = hr; }
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    let waited = false;
    for (let i = 0; i < 30 * 60 * 30 && !(snap().phase === 'approach' && snap().setIndex === 1); i++) { s.step(1); if (snap().hrWait) waited = true; }
    return { t: snap().t, waited };
  };
  it('with a heart-rate strap, the next sprint waits (a while) for your heart rate to come down', () => {
    const calm = run('quick', 120), high = run('quick', 175);
    expect(calm.waited).toBe(false); expect(high.waited).toBe(true);
    expect(high.t - calm.t).toBeGreaterThan(30); expect(high.t - calm.t).toBeLessThan(75); // capped
  });
  it('short-rest tours never wait: the short rest is the workout', () => {
    expect(run('repeat', 175).waited).toBe(false);
  });
  it('on a first ride the first sprint sets the zones for the rest of the ride', () => {
    const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'quick', forks: 'main' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 10 && !(snap().phase === 'approach'); i++) s.step(1);
    expect(snap().calibrating).toBe(true);
    for (let i = 0; i < 30 * 60 * 10 && !(snap().phase === 'approach' && snap().setIndex === 1); i++) s.step(1);
    expect(snap().calibrating).toBe(false);
    expect(snap().piece!.th).not.toEqual([1.1, 1.25, 1.5]); // the leap's default zones are replaced by your own
  });
});

describe('zones from the shared power profile', () => {
  const ftp = testProfile().ftp;
  /** A rider whose power profile (from another game) holds a hard 30 s at `sprintFtp` × FTP, with 5 s at 1.3 × that. */
  const withProfile = (sprintFtp: number) => {
    const w = (f: number, n: number) => Array(n).fill(Math.round(f * ftp));
    const watts = [...w(0.6, 300), ...w(sprintFtp, 25), ...w(sprintFtp * 1.3, 5), ...w(0.6, 120)];
    const rec = { id: 'x', profileId: 'p', gameId: 'warmup', startedAt: 1_700_000_000_000, durationS: watts.length, events: [], gameSummary: {},
      samples: watts.map((power, i) => ({ t: i + 1, power, cadence: 90, hr: null, grade: null, mode: 'sim' as const })),
      stats: { avgPower: 0, maxPower: 0, kj: 0, avgHr: null, zoneSeconds: [0, 0, 0, 0, 0], sprints: 1 } };
    return { ...testProfile(), power: updatePowerProfile(undefined, rec).power };
  };
  const firstPiece = (profile: ReturnType<typeof testProfile>) => {
    const s = createGameSession({ game: module, profile, input: new NullInput(), fake: { script: 'hook-responsive' }, simOpts: { tour: 'quick', forks: 'main' }, seed: 3 });
    const snap = () => (s.sim as unknown as { snapshot(): FullSendSnapshot }).snapshot();
    for (let i = 0; i < 30 * 60 * 10 && !(snap().phase === 'approach'); i++) s.step(1);
    return snap();
  };
  it('a hard sprint ridden in any game skips the calibration and sets the zones on the first ride', () => {
    const a = firstPiece(withProfile(1.6)), b = firstPiece(withProfile(2.0));
    expect(a.calibrating).toBe(false);
    expect(b.piece!.th[2]).toBeGreaterThan(a.piece!.th[2]); // a stronger profile means a higher gold zone
  });
  it('an easy ride in the profile is not a sprint: the calibration still runs', () => {
    expect(firstPiece(withProfile(0.9)).calibrating).toBe(true);
  });
});

describe('a tour only counts if you ride it', () => {
  it('sitting still to the end finishes the session but not the tour', () => {
    const r = runHeadless({ game: module, script: 'idle', minutes: 22, seed: 7, simOpts: { tour: 'quick' } });
    expect(r.isOver).toBe(true);
    expect(r.events.some((e) => e.type === 'tourComplete')).toBe(false);
  });
});

describe('set pieces stay in the scenery you picked', () => {
  it('up high when a set is due, you come back down first: the piece is in its own biome', () => {
    const r = runHeadless({ game: module, script: 'hook-responsive', minutes: 32, seed: 3, simOpts: { tour: 'classic', forks: 'main', autolean: true } });
    const biomes = r.events.filter((e) => e.type === 'setPiece').map((e) => (e.data as { biome: string }).biome);
    expect(biomes).toEqual(TOURS.classic.sets.map((q) => q.biome));
    expect(Number(r.summary.skyVisits)).toBeGreaterThanOrEqual(1);
  });
  it('a medal pushes the lift meter, but a hands-off rider still never reaches the sky', () => {
    const sm = runHeadless({ game: module, script: 'hook-responsive', minutes: 22, seed: 3, simOpts: { tour: 'quick' } }).summary;
    expect(Number(sm.gold)).toBeGreaterThanOrEqual(2);
    expect(Number(sm.skyVisits)).toBe(0);
  });
});
