import { describe, expect, it } from 'vitest';
import { createBuild } from '../sim/build';
import type { State } from '../sim/game';
import { createOverkill, type OverkillEnd } from '../sim/overkill';
import { createStakes } from '../sim/stakes';
import type { Num } from '../sim/types';
import { LONG, ride } from './v8Ride';

// What an effort on top of the plan is worth: overkill, the vaults past a gate, the market that takes the tithes.
const num: Num = (_k, d) => () => d;

describe('RIPCORD overkill', () => {
  /** One 15 s surge asked at 230 W by a rider whose best 15 s is 400 W. */
  function surge(o: { watts?: number; rpm?: number; erg?: boolean; moving?: boolean }) {
    const m = createOverkill(num, () => 400);
    let end: OverkillEnd | null = null,
      marks: readonly number[] = [];
    const tick = (key: string, sec: number) => m.tick({ dt: 0.1, key, surge: true, sec, len: 15, moving: o.moving ?? true, erg: !!o.erg, watts: o.watts ?? 230, askW: 230, rpm: o.rpm ?? 101, cueRpm: 101 });
    for (let i = 0; i < 150; i++) {
      tick('a', i / 10);
      marks = m.view()!.marks;
    }
    end = tick('', 15);
    return { end: end!, marks };
  }
  it('pays nothing for the ask and a tier for each share of his own best', () => {
    expect(surge({}).marks).toEqual([264, 312, 360]);
    expect([230, 270, 320, 365, 410].map((watts) => surge({ watts }).end.tier)).toEqual([0, 1, 2, 3, 3]);
    expect(surge({ watts: 410 }).end.best).toBe(true);
    expect(surge({ watts: 365 }).end.best).toBe(false);
  });
  it('reads rpm over the cue in ERG, where the trainer holds the watts', () => {
    expect(surge({ erg: true, watts: 500 }).end.tier).toBe(0);
    expect([106, 107, 113, 119].map((rpm) => surge({ erg: true, rpm }).end.tier)).toEqual([0, 1, 2, 3]);
  });
  it('pays nothing for legs that stand still', () => {
    expect(surge({ watts: 400, moving: false }).end.tier).toBe(0);
  });
});

describe('RIPCORD vaults', () => {
  const run = (metres: number) => {
    const plan = (i: number, last: boolean) => ({ district: i, name: 'Gate', order: i, last, start: i * 100, endsAt: (i + 1) * 100 });
    const s = createStakes(num, [plan(0, false), plan(1, true)], { toll: () => 100, plates: ['a'] });
    for (let i = 0; i < 90; i++) {
      s.tick({ t: i, dt: 1, moving: true, on: true, settling: false, pace: 'threshold' });
      s.advance(metres / 90);
    }
    return { events: s.drain().map((e) => (e.type === 'vault' ? 'vault' + e.n : e.type)), gate: s.gate()! };
  };
  it('open one after the other past the gate, and only past it', () => {
    expect(run(99).events).not.toContain('blind-cleared');
    expect(run(99).events).not.toContain('vault2');
    expect(run(110).events).toEqual(['blind-cleared']);
    expect(run(120).events).toEqual(['blind-cleared', 'vault2']);
    expect(run(200).events).toEqual(['blind-cleared', 'vault2', 'vault3']);
    const { gate } = run(120);
    expect(Math.round(gate.ran)).toBe(120);
    expect(gate.vaults).toBe(1);
    expect(gate.marks.map(Math.round)).toEqual([115, 135]);
  });
});

describe('RIPCORD market', () => {
  const build = () => createBuild({ tuning: { num: (_k, d) => () => d }, unlocks: [] });
  const rng = () => 0.4;
  it('offers only what he can pay for, and takes the price', () => {
    const b = build();
    expect(b.offer('shop', rng)).toBeNull();
    b.reward('objective', 24);
    const stall = b.offer('shop', rng)!,
      k = stall.options.findIndex((c) => !c.id.includes(':')); // a card, not a cut of his wheels
    expect(stall.options.length).toBeGreaterThan(0);
    expect(stall.prices!.length).toBe(stall.options.length);
    expect(Math.max(...stall.prices!)).toBeLessThanOrEqual(24);
    b.buy(stall.options[k].id, stall.prices![k]);
    expect(b.view([]).cards.map((c) => c.id)).toContain(stall.options[k].id);
    expect(b.view([]).tithes).toBe(24 - stall.prices![k]);
  });
});

describe('RIPCORD payoffs in the ride', () => {
  /** Twelve minutes of the demand pilot, holding the ask or emptying himself on every surge. */
  const ridden = (o: Parameters<typeof ride>[0]) => {
    const seen = { over: new Set<number>(), vaults: new Set<number>(), stalls: 0, tithes: 0 };
    let open = false;
    const rec = ride({ minutes: 20, seed: 3, curve: true, every: 3, ...o }, (s: State) => {
      for (const f of s.fx) if (f.kind === 'overkill') seen.over.add(f.at);
        else if (f.kind === 'vault') seen.vaults.add(f.at);
      const shop = s.offer?.kind === 'shop';
      if (shop && !open) {
        seen.stalls++;
        expect(s.offer!.preselect).toBe(-1);
        expect(s.seg.pace).toBe('easy');
      }
      open = shop;
      seen.tithes = s.build.tithes;
    });
    return { ...seen, sum: rec.gameSummary };
  };
  it('an emptied surge overkills, holding the ask does not', () => {
    const ask = ridden({ autopilot: 'demand' }),
      all = ridden({ autopilot: 'demand', push: 1.75 });
    expect(ask.over.size).toBe(0);
    expect(all.over.size).toBeGreaterThanOrEqual(3);
    expect(Number(all.sum.overkills)).toBe(all.over.size);
  }, LONG);
  it('a strong hand opens vaults and the market sells in the rests; hands off, the tithes stay his', () => {
    const boost = ridden({ autopilot: 'boost' }),
      none = ridden({});
    expect(boost.vaults.size).toBeGreaterThan(none.vaults.size);
    expect(boost.stalls).toBeGreaterThanOrEqual(1);
    expect(none.stalls).toBeGreaterThanOrEqual(1);
    expect(none.sum.sets).toBe(0);
    expect(Number(boost.sum.sets)).toBeGreaterThan(0);
    expect(none.tithes).toBeGreaterThan(boost.tithes);
  }, LONG);
});

describe('RIPCORD Heirloom', () => {
  it('deals a pick of relics as the ride starts, once, to a rider who forged it', () => {
    const relicsBy = (forged: string[]) => {
      const seen = new Set<number>();
      let at = -1;
      ride({ minutes: 20, until: 80, autopilot: 'demand', forged }, (s: State) => {
        if (s.offer?.kind !== 'relic') return;
        seen.add(s.offer.at ?? -1);
        if (at < 0) at = s.t;
      });
      return { n: seen.size, at };
    };
    expect(relicsBy([]).n).toBe(0);
    const given = relicsBy(['perk:heirloom']);
    expect(given.n).toBe(1);
    expect(given.at).toBeLessThan(60);
  });
});
