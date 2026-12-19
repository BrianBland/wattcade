import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { getGame } from '../../registry';
import type { FoePlace, HeroPose } from '../render/run/types';
import {
  ANTICIPATION,
  BUFFER,
  FODDER_GAP,
  MIN_GAP,
  createStrikePlanner,
  foeHold,
  freezeAt,
  heroHold,
  heroPhase,
  strikeClock,
  type FodderHit,
  type PlannedStrike,
  type StrikeFx,
  type StrikeFoe,
} from '../render/run/strikes';

const hero = (over: Partial<HeroPose> = {}): HeroPose => ({
  x: 0, y: 0, vx: 6, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0, ...over,
});

/** Feed a synthetic fx stream frame by frame at 60 Hz, the way the renderer would. */
function replay(fx: StrikeFx[], until: number, pose = hero(), enemies: (t: number) => StrikeFoe[] = () => []) {
  const p = createStrikePlanner();
  const all = new Map<number, PlannedStrike>();
  for (let i = 0; i <= Math.round(until * 60); i++) {
    const t = i / 60;
    const live = fx.filter((f) => f.at <= t + 1e-9 && t - f.at < 2.6);
    for (const s of p.plan({ t, fx: live, enemies: enemies(t) }, t, pose, [])) all.set(s.id, s);
  }
  return { p, out: [...all.values()].sort((a, b) => a.id - b.id) };
}

function checkInvariants(strikes: readonly PlannedStrike[]) {
  for (const s of strikes) {
    // No swing has less than its wind-up.
    expect(s.contactAt - s.startAt).toBeGreaterThanOrEqual(ANTICIPATION[s.weight] - 1e-9);
    expect(s.endAt).toBeGreaterThan(s.contactAt);
    // Contact never lags (or precedes) the sim hits it presents by more than the buffer.
    for (const h of s.hits) {
      expect(s.contactAt - h).toBeGreaterThanOrEqual(-1e-9);
      expect(s.contactAt - h).toBeLessThanOrEqual(BUFFER + 1e-9);
    }
  }
  for (let i = 1; i < strikes.length; i++) {
    expect(strikes[i].contactAt - strikes[i - 1].contactAt).toBeGreaterThanOrEqual(MIN_GAP - 1e-9);
    expect(strikes[i].startAt).toBeGreaterThanOrEqual(strikes[i - 1].contactAt);
  }
  // At most ceil(1 / MIN_GAP) contacts in any one-second window.
  for (const s of strikes) {
    const n = strikes.filter((o) => o.contactAt >= s.contactAt && o.contactAt < s.contactAt + 1).length;
    expect(n).toBeLessThanOrEqual(Math.ceil(1 / MIN_GAP));
  }
}

describe('ripcord strike planner', () => {
  it('batches a windmill of sim kills into readable swings', () => {
    // A kill every 130 ms for three seconds (the baseline swung on each one).
    const fx: StrikeFx[] = [];
    for (let i = 0; i < 24; i++) fx.push({ id: i + 1, at: 1 + i * 0.13, kind: 'kill', x: 0.3, power: 1, weight: 1, foe: 'monk' });
    const { out } = replay(fx, 6);
    checkInvariants(out);
    expect(out.length).toBeGreaterThan(4);
    expect(out.length).toBeLessThan(24 / 2);
    expect(out.reduce((n, s) => n + s.hits.length, 0)).toBe(24); // every kill presented by a swing
  });

  it('gives heavy and huge hits longer wind-ups and spaces them out', () => {
    const fx: StrikeFx[] = [
      { id: 1, at: 1, kind: 'kill', x: 0.3, power: 2, weight: 2, foe: 'knight' },
      { id: 2, at: 3, kind: 'spell', x: 0.21, power: 6, weight: 2, soul: 'Storm' },
      { id: 3, at: 3, kind: 'kill', x: 0.5, power: 1, weight: 1, foe: 'monk' },
      { id: 4, at: 5, kind: 'kill', x: 0.3, power: 1, weight: 1, foe: 'monk' },
    ];
    const { out } = replay(fx, 7);
    checkInvariants(out);
    expect(out.map((s) => s.weight)).toEqual([2, 3, 1]);
    expect(out[0].kind).toBe('cleave'); // armored: an overhead chop
    expect(out[1].kind).toBe('thrust'); // Storm's lance
    expect(out[1].soul).toBe('Storm');
    expect(out[1].contactAt - out[1].startAt).toBeCloseTo(ANTICIPATION[3], 6);
  });

  it('picks aerial and plunge strikes in the air, sweeps and spins into packs', () => {
    const kill = (id: number, at: number, x = 0.3): StrikeFx => ({ id, at, kind: 'kill', x, power: 1, weight: 1, foe: 'monk' });
    expect(replay([kill(1, 1)], 2, hero({ grounded: false, move: 'flip', vy: 2 })).out[0].kind).toBe('aerial');
    expect(replay([kill(1, 1)], 2, hero({ grounded: false, move: 'dive', vy: -9 })).out[0].kind).toBe('plunge');
    const pack = [kill(1, 1, 0.3), kill(2, 1, 0.32), kill(3, 1, 0.34), kill(4, 1, 0.36)];
    const spin = replay(pack, 2).out;
    expect(spin).toHaveLength(1);
    expect(spin[0].kind).toBe('spin');
    expect(spin[0].weight).toBeGreaterThanOrEqual(2); // a pack hits harder
    expect(replay(pack.slice(0, 2), 2).out[0].kind).toBe('sweep');
    // A light combo string changes kind swing to swing.
    const string = replay([kill(1, 1), kill(2, 1.35), kill(3, 1.7)], 3).out.map((s) => s.kind);
    expect(new Set(string).size).toBe(3);
  });

  it('names its victims from the sim enemy list and times their deaths on contact', () => {
    // Two monks; the first is cut down at 1.0, the second (armored) takes a hit at 1.5 and survives.
    const fx: StrikeFx[] = [
      { id: 1, at: 1, kind: 'kill', x: 0.3, power: 1, weight: 1, foe: 'monk' },
      { id: 2, at: 1, kind: 'slash', x: 0.3, power: 2 },
      { id: 3, at: 1.5, kind: 'slash', x: 0.35, power: 2 },
    ];
    const enemies = (t: number): StrikeFoe[] => [
      ...(t < 1 ? [{ id: 7, x: 0.31, kind: 'monk', hit: -1 }] : []),
      { id: 8, x: 0.39, kind: 'knight', armor: true, hit: t >= 1.5 - 1e-9 ? 1.5 : -1 },
    ];
    const { p, out } = replay(fx, 3, hero(), enemies);
    expect(out).toHaveLength(2);
    expect(out[0].victims).toEqual([7]);
    expect(out[0].dead).toEqual([7]);
    expect(p.deathAt(7)).toBe(out[0].contactAt);
    expect(out[1].victims).toEqual([8]);
    expect(out[1].dead).toEqual([]);
    expect(out[1].weight).toBe(2); // armor rings heavy
    expect(p.deathAt(8)).toBeUndefined();
    expect(p.strikeOf(8)).toBe(out[1]);
  });

  it("leaves an allied hound's kills to the hound (no swing at a far foe)", () => {
    const fx: StrikeFx[] = [{ id: 1, at: 1, kind: 'kill', x: 0.7, power: 1, weight: 1, foe: 'monk' }];
    const enemies = (t: number): StrikeFoe[] => [
      ...(t < 1 ? [{ id: 5, x: 0.7, kind: 'monk', hit: -1 }] : []),
      { id: 6, x: 0.69, kind: 'hound', ally: true, hit: -1 },
    ];
    const { p, out } = replay(fx, 2, hero(), enemies);
    expect(out).toHaveLength(0);
    expect(p.deathAt(5)).toBeGreaterThan(1);
    expect(p.deathAt(5)).toBeLessThan(1.2);
  });
  it('gives fodder light swings of its own, at most one per gap, never on a sim kill', () => {
    // Run publishes contacts ahead (the same list every frame until they die); the planner commits close to each.
    const contacts: FodderHit[] = [
      { id: -1, at: 1.0 },
      { id: -2, at: 1.3 }, // too soon after -1: trampled
      { id: -3, at: 2.0, prop: true },
    ];
    const p = createStrikePlanner();
    const all = new Map<number, PlannedStrike>();
    let seenAt = Infinity;
    for (let i = 0; i <= 180; i++) {
      const t = i / 60;
      const live = contacts.filter((c) => c.at > t);
      for (const st of p.plan({ t, fx: [], enemies: [] }, t, hero(), [], live)) {
        if (!all.has(st.id) && st.victims.includes(-1)) seenAt = t;
        all.set(st.id, st);
      }
    }
    const out = [...all.values()];
    expect(out.map((s) => s.victims)).toEqual([[-1], [-3]]);
    for (const s of out) {
      expect(s.weight).toBe(1);
      expect(s.dead).toEqual(s.victims);
      expect(s.contactAt - s.startAt).toBeCloseTo(ANTICIPATION[1], 9);
    }
    expect(out[0].contactAt).toBe(1.0);
    expect(p.deathAt(-1)).toBe(1.0);
    expect(p.deathAt(-2)).toBeUndefined();
    expect(p.strikeOf(-3)).toBe(out[1]);
    // Committed shortly before its wind-up, not as soon as it was published.
    expect(seenAt).toBeGreaterThan(1.0 - 0.4);
    expect(seenAt).toBeLessThanOrEqual(out[0].startAt);
    expect(out[1].contactAt - out[0].contactAt).toBeGreaterThanOrEqual(FODDER_GAP);
    checkInvariants(out);
  });

  it('kicks ground scurriers and flicks at the rest, with small smears; real foes get bigger ones', () => {
    const body = (id: number, over: Partial<FoePlace>): FoePlace => ({ id, kind: 'monk', x: 1, y: 0, solidId: 0, facing: -1, reaction: 'idle', reactionS: 0, ...over }) as FoePlace;
    const foes = [body(-1, { fodder: 'rat' }), body(-2, { fodder: 'crow', y: 1 }), body(-3, { prop: 'urn' } as Partial<FoePlace>)];
    const contacts: FodderHit[] = [
      { id: -1, at: 1.0 },
      { id: -2, at: 2.0 },
      { id: -3, at: 3.0, prop: true },
    ];
    const p = createStrikePlanner();
    const all = new Map<number, PlannedStrike>();
    for (let i = 0; i <= 240; i++) {
      const t = i / 60;
      for (const st of p.plan({ t, fx: [], enemies: [] }, t, hero(), foes, contacts.filter((c) => c.at > t))) all.set(st.id, st);
    }
    const out = [...all.values()];
    expect(out.map((s) => [s.victims[0], s.form])).toEqual([
      [-1, 'kick'],
      [-2, 'flick'],
      [-3, 'flick'],
    ]);
    for (const s of out) expect(s.size).toBeLessThan(0.5);
    expect(out[0].reach).toBeLessThan(out[1].reach); // a kick lands closer than a blade flick
    // Baseline: a sim kill on a real foe is a full swing with a bigger smear.
    const { out: real } = replay([{ id: 1, at: 0.5, kind: 'kill', x: 0.3, power: 1, weight: 2, foe: 'monk' }], 2);
    expect(real.length).toBeGreaterThan(0);
    for (const s of real) {
      expect(s.form).toBeUndefined();
      expect(s.size).toBeGreaterThanOrEqual(0.68);
    }
  });

  it('never makes a sim kill wait behind a fodder swing', () => {
    // A monk is cut down in the sim at 0.95, during the fodder swing's wind-up (contact 1.0), and a heavy kill lands
    // just after the fodder contact.
    const fx: StrikeFx[] = [
      { id: 1, at: 0.95, kind: 'kill', x: 0.3, power: 1, weight: 1, foe: 'monk' },
      { id: 2, at: 1.04, kind: 'kill', x: 0.32, power: 3, weight: 3, foe: 'brute' },
    ];
    const enemies = (t: number): StrikeFoe[] => [
      ...(t < 0.95 ? [{ id: 7, x: 0.3, kind: 'monk', hit: -1 }] : []),
      ...(t < 1.04 ? [{ id: 9, x: 0.32, kind: 'brute', hit: -1 }] : []),
    ];
    const p = createStrikePlanner();
    const all = new Map<number, PlannedStrike>();
    for (let i = 0; i <= 150; i++) {
      const t = i / 60;
      const live = fx.filter((f) => f.at <= t + 1e-9);
      const fodder = [{ id: -1, at: 1.0 }].filter((c) => c.at > t);
      for (const st of p.plan({ t, fx: live, enemies: enemies(t) }, t, hero(), [], fodder)) all.set(st.id, st);
    }
    const out = [...all.values()];
    // The monk joins the fodder swing (one contact kills both) ...
    expect(out[0].victims).toEqual([-1, 7]);
    expect(p.deathAt(7)).toBe(1.0);
    // ... and the brute keeps its full weight inside the buffer.
    const brute = out.find((s) => s.victims.includes(9))!;
    expect(brute.weight).toBe(3);
    expect(p.deathAt(9)! - 1.04).toBeLessThanOrEqual(BUFFER + 1e-9);
    checkInvariants(out);
  });

  it('holds both bodies on contact, the victim longest, and only with motion', () => {
    const s = { id: 1, kind: 'cleave' as const, startAt: 0, contactAt: 0.22, endAt: 0.8, weight: 2 as const, victims: [] };
    const f = freezeAt([s], 0.23, 1);
    expect(f.foe).toBeGreaterThan(f.hero);
    expect(f.world).toBe(f.hero);
    // Review floor: a light hit holds >= 2 frames at 30 fps; the WORLD freezes 4–6 frames on a heavy hit and 6–8 on a
    // huge one (review iter 2, #5); the victim holds its hurt pose a little longer.
    expect(foeHold({ weight: 1 })).toBeGreaterThanOrEqual(0.066);
    expect(heroHold({ weight: 1 })).toBeGreaterThanOrEqual(0.066);
    expect(heroHold({ weight: 2 })).toBeGreaterThanOrEqual(4 / 30);
    expect(heroHold({ weight: 2 })).toBeLessThanOrEqual(6 / 30);
    expect(heroHold({ weight: 3 })).toBeGreaterThanOrEqual(6 / 30);
    expect(heroHold({ weight: 3 })).toBeLessThanOrEqual(8 / 30);
    for (const w of [1, 2, 3] as const) expect(heroHold({ weight: w })).toBeLessThan(foeHold({ weight: w }));
    expect(foeHold({ weight: 3 }, 0.5)).toBeCloseTo(foeHold({ weight: 3 }) / 2, 6);
    expect(freezeAt([s], 0.23, 0)).toEqual({ hero: 0, foe: 0, weight: 0, world: 0 });
    // The attacker's clock stops at contact for its share of the hold, then follow-through plays.
    expect(strikeClock(s, 0.25, 1)).toBeCloseTo(0.22, 6);
    expect(strikeClock(s, 0.4, 1)).toBeGreaterThan(0.22);
    let last = -1;
    for (let t = 0; t < 0.8; t += 0.005) {
      const c = strikeClock(s, t, 1);
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
    expect(heroPhase([s], 0.1)?.part).toBe('wind');
    expect(heroPhase([s], 0.3)?.part).toBe('follow');
    expect(heroPhase([s], 0.7)?.part).toBe('recover');
    expect(heroPhase([s], 0.9)).toBeNull();
  });

  it('plans a real ride deterministically within its budget', () => {
    const run = () => {
      const game = getGame('ripcord')!;
      const session = createGameSession({
        game, profile: testProfile({ color: '#f0f' }), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 7,
        simOpts: { minutes: 12, autopilot: 'triples' },
      });
      session.step(30 * 200);
      const p = createStrikePlanner();
      const all = new Map<number, PlannedStrike>();
      let kills = 0;
      const seenKill = new Set<number>();
      const vanished = new Set<number>();
      let alive = new Set<number>();
      for (let f = 0; f < 30 * 40; f++) {
        session.step(1);
        const s = session.sim.snapshot() as unknown as { t: number; fx: StrikeFx[]; enemies: StrikeFoe[] };
        const foes: FoePlace[] = [];
        for (const st of p.plan(s, s.t, hero({ x: s.t * 6 }), foes)) all.set(st.id, st);
        for (const k of s.fx) if (k.kind === 'kill' && k.order === undefined && !seenKill.has(k.id)) (seenKill.add(k.id), kills++);
        const now = new Set(s.enemies.map((e) => e.id));
        for (const id of alive) if (!now.has(id) && p.deathAt(id) !== undefined) vanished.add(id);
        alive = now;
      }
      const named = vanished.size;
      return { strikes: [...all.values()], kills, named };
    };
    const a = run();
    const b = run();
    checkInvariants(a.strikes);
    expect(a.strikes.length).toBeGreaterThan(10);
    expect(a.strikes.length / 40).toBeLessThan(1 / MIN_GAP);
    // Most blade kills name their sim victim (bleeds and finishers die on their own clocks).
    expect(a.named).toBeGreaterThan(a.kills * 0.5);
    expect(b.strikes.map((s) => [s.kind, s.startAt, s.contactAt, s.weight, s.victims.join()])).toEqual(
      a.strikes.map((s) => [s.kind, s.startAt, s.contactAt, s.weight, s.victims.join()]),
    );
  });
});
