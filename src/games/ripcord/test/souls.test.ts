import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module as game } from '../index';
import type { State } from '../sim/game';
import { createBuild, resolve } from '../sim/build';
import { RITES, TOMES } from '../sim/cards';
import { formHits, FORM_DEFAULTS } from '../sim/forms';
import { makeOffer } from '../sim/offers';
import { reelPos } from '../sim/reel';
import { compoundOf, opposes, recipeAt, soulCounts } from '../sim/souls';
import type { Enemy, Rune } from '../sim/types';

const tuning = { num: (_k: string, d: number) => () => d };
const foe = (id: number, x: number): Enemy => ({ id, x, hp: 5, armor: false, hit: -1, bleed: 0, kind: 'monk' });

describe('RIPCORD souls: runes', () => {
  it('opposes across flesh and machine only; compounds never burn', () => {
    expect(opposes('Maw', 'Siren')).toBe(true);
    expect(opposes('Blood', 'Volt')).toBe(true);
    expect(opposes('Maw', 'Blood')).toBe(false);
    expect(opposes('Maw', 'Volt')).toBe(false);
    expect(opposes('Frenzy', 'Siren')).toBe(false);
  });
  it('fuses the four non-opposite cross pairs and twins, never opposites', () => {
    expect(compoundOf('Maw', 'Blood')).toBe('Frenzy');
    expect(compoundOf('Volt', 'Maw')).toBe('Grinder');
    expect(compoundOf('Siren', 'Blood')).toBe('Banshee');
    expect(compoundOf('Volt', 'Siren')).toBe('Feedback');
    expect(compoundOf('Maw', 'Siren')).toBeUndefined();
    expect(compoundOf('Maw', 'Maw')).toBeUndefined();
  });
  it('counts a compound for both parents in the hand and leads the blade with it', () => {
    expect(soulCounts(['Frenzy', 'Maw', 'Volt', 'Maw'])).toEqual({ Maw: 3, Blood: 1, Volt: 1, Siren: 0 });
    const h = resolve(['Frenzy', 'Maw', 'Volt', 'Maw']);
    expect(h.name).toBe('Triple');
    expect(h.form).toBe('Frenzy');
    expect(h.glow).toEqual(['Maw', 'Blood']);
    // Positive baseline: without the compound the form is the plain lead.
    expect(resolve(['Maw', 'Maw', 'Volt', 'Blood']).form).toBe('Maw');
  });
  it('finds a clockwise recipe at any rotation (Y, A, B, Z)', () => {
    const slots: Rune[] = ['Siren', 'Maw', 'Maw', 'Frenzy']; // Y Siren, Z Maw, A Maw, B Frenzy
    expect(recipeAt(slots, ['Maw', 'Frenzy', 'Maw'])).toBe(2); // A → B → Z
    expect(recipeAt(slots, ['Maw', 'Maw', 'Frenzy'])).toBe(-1); // counter-clockwise is no recipe
    expect(recipeAt(slots, ['Maw', 'Frenzy', 'Maw'], [true, true, false, true])).toBe(-1); // a spinning socket
  });
});

describe('RIPCORD souls: forms', () => {
  const row = () => [foe(1, 0.2), foe(2, 0.3), foe(3, 0.45), foe(4, 0.9), foe(5, 1.0)];
  it('Maw bites only the close ones, Siren rings near the hero, Volt arcs on, Blood wounds the line', () => {
    const maw = formHits({ soul: 'Maw', power: 2, tags: [] }, row(), 0.09);
    expect(maw.map((h) => h.e.id)).toEqual([1, 2, 3]);
    expect(maw.every((h) => h.dmg === 2 * FORM_DEFAULTS.biteDamage)).toBe(true);
    const siren = formHits({ soul: 'Siren', power: 1, tags: [] }, row(), 0.09);
    expect(siren.map((h) => h.e.id)).toEqual([1, 2, 3]);
    expect(siren.every((h) => h.stun && (h.push ?? 0) > 0)).toBe(true);
    const volt = formHits({ soul: 'Volt', power: 1, tags: [] }, row(), 0.09);
    expect(volt.map((h) => h.e.id)).toEqual([1, 2, 3]); // 0.45 → 0.9 is too far to jump
    expect(volt[2].dmg).toBeLessThan(volt[0].dmg);
    const blood = formHits({ soul: 'Blood', power: 1, tags: [] }, row(), 0.09);
    expect(blood.every((h) => h.bleed && h.dmg === 0)).toBe(true);
    expect(blood.map((h) => h.e.id)).toEqual([1, 2, 3, 4, 5]);
  });
  it('a compound blends: Frenzy bites bleed, Feedback arcs stun', () => {
    const frenzy = formHits({ soul: 'Maw', form: 'Frenzy', power: 2, tags: [] }, row(), 0.09);
    expect(frenzy.find((h) => h.e.id === 1)!.bleed).toBe(true);
    expect(formHits({ soul: 'Volt', form: 'Feedback', power: 1, tags: [] }, row(), 0.09).every((h) => h.stun)).toBe(true);
    // Positive baseline: plain Maw bites don't bleed, plain Volt arcs don't stun.
    expect(formHits({ soul: 'Maw', power: 2, tags: [] }, row(), 0.09).some((h) => h.bleed)).toBe(false);
    expect(formHits({ soul: 'Volt', power: 1, tags: [] }, row(), 0.09).some((h) => h.stun)).toBe(false);
  });
});

describe('RIPCORD souls: tomes, Rites and the codex', () => {
  it('a tome teaches its fusion and a Rite reads its recipe from the sockets', () => {
    const b = createBuild({ rng: () => 0.5, tuning, unlocks: [] });
    expect(b.learned().size).toBe(0);
    b.take('tome:frenzy');
    b.take('rite:gorge');
    expect([...b.learned()]).toEqual(['Frenzy']);
    expect(b.tomes().map((t) => t.kind)).toEqual(['fusion', 'rite']);
    expect(b.rite(['Siren', 'Maw', 'Maw', 'Frenzy'])?.id).toBe('rite:gorge');
    expect(b.rite(['Siren', 'Maw', 'Blood', 'Frenzy'])).toBeNull();
    const strikes = b.riteStrikes('rite:gorge', resolve(['Maw', 'Maw', 'Maw', 'Frenzy']));
    expect(strikes.some((s) => s.form === 'Frenzy' && s.tags.includes('armor'))).toBe(true);
    expect(strikes.filter((s) => s.tags.includes('ally') && s.thrall).length).toBe(3);
  });
  it('wipe() drops the run and returns the read tomes for the codex', () => {
    const b = createBuild({ rng: () => 0.5, tuning, unlocks: [] });
    b.take('maw-brood');
    b.take('rusted-rosary');
    b.take('tome:feedback');
    b.earn(9);
    expect(b.wipe()).toEqual(['tome:feedback']);
    expect(b.owned()).toEqual([]);
    expect(b.tomes()).toEqual([]);
    expect(b.learned().size).toBe(0);
    expect(b.view(['Maw', 'Maw', 'Maw', 'Maw']).tithes).toBe(0);
  });
  it('offers tomes the run has not read; deep Rites lean in once the codex holds them', () => {
    const b = createBuild({ rng: () => 0.5, tuning, unlocks: [] });
    const ctx = (unlocks: string[]) => ({ ...b.state(), unlocks, slots: ['Maw', 'Maw', 'Blood', 'Volt'] as Rune[], seal: null, size: 3, lean: 0.6 });
    const stage = { index: 0 } as never;
    const seen = (unlocks: string[]) => {
      let n = 0;
      for (let i = 0; i < 400; i++) {
        let x = i * 7919;
        const rng = () => ((x = (x * 48271) % 2147483647) / 2147483647);
        const o = makeOffer('tome', stage, rng, ctx(unlocks))!;
        expect(o.options.every((c) => c.kind === 'tome')).toBe(true);
        if (o.options.some((c) => c.id === 'rite:teeth')) n++;
      }
      return n;
    };
    expect(seen(['seen:rite:teeth'])).toBeGreaterThan(seen([]) * 2);
    expect(TOMES).toHaveLength(4 + RITES.length);
  });
});

describe('RIPCORD souls: in a ride', () => {
  const ride = (simOpts: Record<string, unknown>, until: number) => {
    const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
    const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 12, ...simOpts }, onEmit: (e) => events.push(e) });
    const states: State[] = [];
    for (let t = 0; t < until; t += 1) {
      s.step(30);
      states.push(s.sim.snapshot() as State);
    }
    return { s, events, states };
  };
  it('a landing beside a held opposite burns out: a burst, both sockets respin free, the reel forecast it', () => {
    const { events, states } = ride({ autopilot: 'triples' }, 240);
    const burns = events.filter((e) => e.type === 'ripcord-burn');
    expect(burns.length).toBeGreaterThan(0);
    const b = burns[0].data!;
    expect(b.opposite).toBe({ Maw: 'Siren', Siren: 'Maw', Blood: 'Volt', Volt: 'Blood' }[b.soul as string]);
    // The free respins never cost a reroll: rerolls count presses only.
    const frees = events.filter((e) => e.type === 'ripcord-reroll' && e.data?.free).length;
    expect(frees).toBeGreaterThanOrEqual(2);
    expect(states.some((st) => st.reels.some((r) => r?.burn && r.stop > st.t))).toBe(true);
    expect(states.some((st) => st.fx.some((f) => f.kind === 'burn'))).toBe(true);
  });
  it('respinBurnS holds a burn\'s free respins still on the window first (0.45 s by default)', () => {
    const firstFree = (delay?: number) => {
      const events: Array<{ type: string; t: number }> = [];
      const s = createGameSession({ game, profile: testProfile(), input: new NullInput(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 12, autopilot: 'triples' }, onEmit: (e) => events.push(e) });
      if (delay !== undefined) s.tuning.set('ripcord.respinBurnS', delay);
      for (let i = 0; i < 240 * 30; i++) {
        s.step(1);
        const burn = events.find((e) => e.type === 'ripcord-burn');
        if (!burn) continue;
        const st = s.sim.snapshot() as State;
        const r = st.reels.find((q) => q?.kind === 'free')!;
        return { lag: r.start - burn.t, pos: reelPos(r, st.t), t: st.t, start: r.start };
      }
      throw new Error('no burn');
    };
    // Baseline: at 0 the respin starts at the landing.
    expect(firstFree(0).lag).toBeCloseTo(0, 6);
    expect(firstFree().lag).toBeCloseTo(0.45, 6);
    const held = firstFree(0.45);
    expect(held.lag).toBeCloseTo(0.45, 6);
    expect(held.t).toBeLessThan(held.start);
    expect(held.pos).toBe(0);
  });
  it('a learned pair fuses on landing into a compound socket and the freed socket spins free', () => {
    const { events, states } = ride({ autopilot: 'triples', build: ['tome:frenzy', 'tome:grinder', 'tome:banshee', 'tome:feedback'] }, 300);
    const fuse = events.find((e) => e.type === 'ripcord-fuse');
    expect(fuse).toBeDefined();
    expect(states.some((st) => st.slots.some((r) => ['Frenzy', 'Grinder', 'Banshee', 'Feedback'].includes(r)))).toBe(true);
    expect(states.some((st) => st.hand.glow.length === 2)).toBe(true);
    // Positive baseline: the same ride without tomes never fuses.
    const plain = ride({ autopilot: 'triples' }, 300);
    expect(plain.events.some((e) => e.type === 'ripcord-fuse')).toBe(false);
  });
  it('emits the read tomes to the codex at the ride end, never on a ride without tomes', () => {
    const { events } = ride({ build: ['tome:frenzy'], drafts: false }, 721);
    expect(events.filter((e) => e.type === 'ripcord-codex').map((e) => e.data?.ids)).toEqual(['tome:frenzy']);
    expect(ride({ drafts: false }, 721).events.some((e) => e.type === 'ripcord-codex')).toBe(false);
  });
});

describe('rites autopilot aim', () => {
  it('picks the recipe rotation that already matches most sockets and leaves the free socket alone', async () => {
    const { riteAim } = await import('../sim/autopilot');
    // Ring clockwise: Y(0) → A(2) → B(3) → Z(1). [Maw, Siren, Maw] already sits Y, A with B wrong.
    const slots: Rune[] = ['Maw', 'Blood', 'Siren', 'Volt'];
    expect(riteAim(slots, [['Maw', 'Siren', 'Maw']])).toEqual(['Maw', null, 'Siren', 'Maw']);
    // Baseline: with the recipe in place every wanted socket already matches.
    const done: Rune[] = ['Maw', 'Blood', 'Siren', 'Maw'];
    const want = riteAim(done, [['Maw', 'Siren', 'Maw']])!;
    expect(want.filter((w, i) => w !== null && w !== done[i])).toEqual([]);
    expect(recipeAt(done, ['Maw', 'Siren', 'Maw'])).toBeGreaterThanOrEqual(0);
  });
});
