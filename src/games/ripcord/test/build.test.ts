import { describe, expect, it } from 'vitest';
import { runHeadless } from '../../../core';
import { makeRng } from '../../../core/rng';
import { module as game } from '../index';
import { createBuild, sockets, type Build } from '../sim/build';
import { CATALOG, cardDef } from '../sim/cards';
import { cathedralCourse } from '../sim/course';
import { draftKind } from '../sim/offers';
import type { KillEvent, OfferKind, Soul, Strike } from '../sim/types';

const tuning = { num: (_k: string, d: number) => () => d };
const make = (rng: () => number = () => 0.5, unlocks: string[] = []) => createBuild({ rng, tuning, unlocks });
const stages = cathedralCourse.stages;
const kill = (by: KillEvent['by'], armored = false): KillEvent => ({ id: 1, kind: 'monk', x: 0.5, armored, by, threaded: false });
const MAX = 8;

function checkStrikes(list: readonly Strike[]) {
  expect(list.length).toBeLessThanOrEqual(MAX);
  for (const s of list) {
    expect(Number.isFinite(s.power)).toBe(true);
    expect(s.power).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(s.scale ?? 1)).toBe(true);
  }
}

describe('RIPCORD build engine', () => {
  it('gives lead ties to the most recently rolled socket, else the earliest', () => {
    const b = make();
    const slots: Soul[] = ['Maw', 'Volt', 'Maw', 'Volt'];
    expect(b.hand(slots).lead).toBe('Maw');
    b.rolled('Volt', slots, 3);
    expect(b.hand(slots)).toMatchObject({ name: 'Two pair', lead: 'Volt', partner: 'Maw' });
    b.rolled('Maw', slots, 0);
    expect(b.hand(slots).lead).toBe('Maw');
    expect(b.hand(['Siren', 'Maw', 'Volt', 'Blood']).lead).toBe('Siren'); // rainbow: the last rolled socket (Y)
    expect(make().hand(['Siren', 'Maw', 'Volt', 'Blood']).lead).toBe('Siren'); // no rolls: the earliest socket
  });
  it('bends hand rules with relics and legendaries', () => {
    const b = make();
    expect(b.hand(['Maw', 'Maw', 'Siren', 'Siren'])).toMatchObject({ name: 'Two pair', strength: 3 });
    b.take('rusted-rosary');
    expect(b.hand(['Maw', 'Maw', 'Siren', 'Siren'])).toMatchObject({ name: 'Triple', strength: 4, count: 3 });
    expect(b.hand(['Maw', 'Blood', 'Volt', 'Siren']).strength).toBe(1);
    b.take('black-mass');
    expect(b.hand(['Maw', 'Blood', 'Volt', 'Siren']).strength).toBe(5);
    b.take('bent-halo');
    b.enterStage(stages[0]); // local Siren: Volt is the rarest soul on the wheel
    expect(b.hand(['Maw', 'Blood', 'Volt', 'Siren'])).toMatchObject({ name: 'Quartet', lead: 'Volt', count: 4 });
    b.take('glass-reliquary');
    expect(b.hand(['Maw', 'Maw', 'Maw', 'Siren']).mult).toBe(2);
    expect(b.rules().rerollCost).toBe(2);
  });
  it('reports the exact odds that a reroll improves the hand', () => {
    const b = make();
    b.enterStage(stages[0]);
    const slots: Soul[] = ['Maw', 'Maw', 'Volt', 'Siren'];
    const wheel = b.teeth();
    const odds = b.view(slots).odds;
    slots.forEach((held, i) => {
      const pool = wheel.filter((x) => x !== held);
      const base = b.hand(slots).strength;
      const better = pool.filter((x) => b.hand(slots.map((s, j) => (j === i ? x : s))).strength > base).length;
      expect(odds[i]).toBeCloseTo(better / pool.length);
    });
    // A Maw socket can only improve to Two pair by drawing Volt or Siren.
    expect(odds[2]).toBeGreaterThan(0);
    b.take('crooked-die');
    const twice = b.view(slots).odds;
    expect(twice[2]).toBeCloseTo(1 - (1 - odds[2]) ** 2);
  });
  it('caps strikes per pulse and merges the overflow into one larger strike', () => {
    const b = make();
    for (const id of ['volt-fork', 'volt-fork', 'volt-fork', 'thunder-god', 'supercell', 'copper', 'thunderhead', 'volt-squall'])
      b.take(id);
    const plain = make();
    const quartet: Soul[] = ['Volt', 'Volt', 'Volt', 'Volt'];
    expect(plain.pulse(quartet, 0)).toHaveLength(1);
    const list = b.pulse(quartet, 0);
    expect(list).toHaveLength(MAX);
    // The lead + Thunder god (2) + Supercell (2) + Copper + Fork III (4) + Overload + Thunderhead = 12 before merging.
    expect(list.reduce((n, s) => n + s.power, 0)).toBeGreaterThan(plain.pulse(quartet, 0)[0].power);
  });
  it('never echoes an echo', () => {
    const b = make();
    b.take('siren-choir');
    b.take('siren-choir');
    b.take('siren-choir');
    b.take('mimic-jaw');
    const bells: Soul[] = ['Siren', 'Siren', 'Siren', 'Siren'];
    for (let i = 0; i < 20; i++) expect(b.pulse(bells, i).every((s) => s.soul === 'Siren' && s.source !== 'echo')).toBe(true);
    b.rolled('Maw', ['Maw', 'Siren', 'Siren', 'Siren'], 0);
    for (let i = 0; i < 20; i++) {
      const echoes = b.pulse(bells, i).filter((s) => s.source === 'echo');
      expect(echoes.length).toBeGreaterThan(0);
      expect(echoes.length).toBeLessThanOrEqual(3);
      expect(echoes.every((s) => s.soul === 'Maw')).toBe(true);
    }
  });
  it('keeps sockets through a sacrifice only with the right cards', () => {
    const slots: Soul[] = ['Maw', 'Maw', 'Maw', 'Maw'];
    expect(make().sacrifice(slots).keep).toEqual([false, false, false, false]);
    const nail = make();
    nail.take('martyrs-nail');
    nail.rolled('Maw', slots, 2);
    expect(nail.sacrifice(slots).keep).toEqual([false, false, true, false]);
    const collar = make();
    collar.take('fenrirs-collar');
    collar.enterStage(stages[1]);
    expect(collar.sacrifice(slots).keep).toEqual([true, true, true, true]);
    expect(collar.sacrifice(slots).keep).toEqual([false, false, false, false]); // once per stage
    collar.enterStage(stages[2]);
    expect(collar.sacrifice(slots).keep.every(Boolean)).toBe(true);
    const halo = make();
    halo.take('hubcap-halo');
    expect(halo.sacrifice(['Maw', 'Siren', 'Volt', 'Blood']).keep.every(Boolean)).toBe(true);
  });
  it('pays tithes for objectives, elites and Rips, never per kill', () => {
    const b = make();
    for (let i = 0; i < 50; i++) b.killed(kill('blade'));
    expect(b.view([]).tithes).toBe(0);
    expect(b.reward('objective')).toBe(2);
    expect(b.reward('rip')).toBe(1);
    expect(b.reward('elite')).toBe(2);
    b.take('debt-collector');
    expect(b.reward('objective')).toBe(4);
    expect(b.spend(100)).toBe(false);
    expect(b.spend(3)).toBe(true);
    expect(b.view([]).tithes).toBe(6);
    b.earn(2);
    expect(b.view([]).tithes).toBe(8);
  });
  it('feeds kill hooks: Jaws bites, Leech charges (capped), the Ninth Wound bursts', () => {
    const b = make();
    expect(b.killed(kill('Blood'))).toEqual([]);
    b.take('blood-jaws');
    b.take('blood-jaws');
    expect(b.killed(kill('Blood'))).toHaveLength(2);
    expect(b.killed(kill('Maw'))).toHaveLength(0);
    const leech = make();
    leech.take('blood-leech');
    for (let i = 0; i < 100; i++) leech.killed(kill('Blood'));
    expect(leech.drainCharge()).toBeCloseTo(0.25);
    expect(leech.drainCharge()).toBe(0);
    const ninth = make();
    ninth.take('the-ninth-wound');
    const bursts = Array.from({ length: 27 }, () => ninth.killed(kill('blade')).length).filter(Boolean);
    expect(bursts).toHaveLength(3);
  });
  it('reveals a legendary only from a cracked seal, take or leave', () => {
    const b = make(makeRng(4));
    expect(b.offer('legendary', stages[8], makeRng(1))).toBeNull();
    for (let i = 0; i < 40; i++) {
      const fresh = make();
      fresh.crackSeal('Volt');
      const o = fresh.offer('legendary', stages[8], makeRng(i))!;
      expect(o.options.map((c) => c.id)).toContain('leave');
      expect(o.options).toHaveLength(2);
      expect(o.preselect).toBe(0);
      expect([undefined, 'Volt']).toContain(o.options[0].family);
      expect(o.options[0].id).not.toBe('hubcap-halo');
    }
    const ids = new Set(
      Array.from({ length: 80 }, (_, i) => {
        const fresh = make(undefined, ['archbishop-slain']);
        fresh.crackSeal('Siren');
        return fresh.offer('legendary', stages[8], makeRng(i))!.options[0].id;
      }),
    );
    expect(ids.has('hubcap-halo')).toBe(true);
    const leave = make();
    leave.crackSeal('Maw');
    leave.take('leave');
    expect(leave.view([]).tithes).toBe(3);
    expect(leave.offer('legendary', stages[8], makeRng(1))).toBeNull();
  });
  it('names the build with its first aspect, then a relic', () => {
    expect(draftKind(stages[3], { aspects: 0, relics: 0, drafts: 0 })).toBe('aspect');
    expect(draftKind(stages[3], { aspects: 1, relics: 0, drafts: 1 })).toBe('relic');
    expect(draftKind(stages[3], { aspects: 1, relics: 1, drafts: 2 })).toBe('mutation');
    expect(draftKind(stages[8], { aspects: 0, relics: 0, drafts: 2 })).toBe('legendary');
  });

  it('holds its safety rails over 500 random builds', { timeout: 60_000 }, () => {
    const ids = CATALOG.map((c) => c.id);
    const kinds: OfferKind[] = ['aspect', 'mutation', 'relic', 'legendary', 'shop'];
    let offers = 0;
    for (let n = 0; n < 500; n++) {
      const rng = makeRng(1000 + n);
      const pick = <T>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
      const b: Build = make(rng, rng() < 0.3 ? ['archbishop-slain'] : []);
      let stage = pick(stages);
      b.enterStage(stage);
      for (let i = Math.floor(rng() * 12); i >= 0; i--) b.take(pick(ids));
      let slots = sockets.map(() => b.draw(rng));
      for (let step = 0; step < 60; step++) {
        const op = rng();
        if (op < 0.35) checkStrikes(b.pulse(slots, step));
        else if (op < 0.55) {
          const i = Math.floor(rng() * 4);
          slots = [...slots];
          slots[i] = b.reroll(rng, slots, i);
          checkStrikes(b.rolled(slots[i], slots, i));
        } else if (op < 0.7) checkStrikes(b.killed(kill(pick(['Maw', 'Blood', 'Volt', 'Siren', 'blade', 'rip'] as const), rng() < 0.3)));
        else if (op < 0.75) {
          const burn = b.sacrifice(slots);
          checkStrikes(burn.strikes);
          slots = slots.map((s, i) => (burn.keep[i] ? s : b.draw(rng)));
        } else if (op < 0.92) {
          const state = b.state();
          const owned = new Set(b.owned().map((c) => c.id));
          const o = b.offer(pick(kinds), stage, rng);
          if (!o) continue;
          offers++;
          expect(o.options.length).toBeGreaterThanOrEqual(2);
          expect(o.options.length).toBeLessThanOrEqual(3);
          expect(o.preselect).toBeLessThan(o.options.length);
          expect(new Set(o.options.map((c) => c.id)).size).toBe(o.options.length);
          for (const card of o.options) {
            const def = cardDef(card.id)!;
            expect(def.canWork(state), card.id).toBe(true);
            expect(card.short.length).toBeLessThanOrEqual(28);
            // Owned cards come back only as aspect upgrades or repeatable thinning.
            if (owned.has(card.id)) expect(def.kind === 'aspect' || !!def.repeatable).toBe(true);
          }
          if (rng() < 0.6) b.take(pick(o.options).id);
        } else {
          stage = pick(stages);
          b.enterStage(stage);
          if (rng() < 0.3) b.crackSeal(pick(['Maw', 'Blood', 'Volt', 'Siren'] as const));
        }
      }
      const view = b.view(slots);
      expect(view.odds).toHaveLength(4);
      for (const p of view.odds) expect(p >= 0 && p <= 1).toBe(true);
      expect(Object.values(view.teeth).reduce((a, c) => a + c, 0)).toBeGreaterThanOrEqual(5);
      expect(b.owned().filter((c) => cardDef(c.id)!.kind === 'relic').length).toBeLessThanOrEqual(5);
      expect(JSON.parse(JSON.stringify(b.save()))).toEqual(b.save());
    }
    expect(offers).toBeGreaterThan(1000);
  });

  it('never changes trainer commands: every card, in random builds', { timeout: 60_000 }, () => {
    const rng = makeRng(99), pool = CATALOG.map((c) => c.id), builds: string[][] = Array.from({ length: 8 }, () => []);
    for (let n = 0; pool.length; n++) builds[n % builds.length].push(...pool.splice(Math.floor(rng() * pool.length), 1));
    const base = runHeadless({ game, script: 'follow-cue', minutes: 12, seed: 3, simOpts: { minutes: 12 } });
    for (const [n, build] of builds.entries()) {
      const autopilot = (['triples', 'random', 'sacrifice', undefined] as const)[n % 4];
      const run = runHeadless({ game, script: 'follow-cue', minutes: 12, seed: 3, simOpts: { minutes: 12, build, autopilot } });
      expect(run.mixerCommands, build.join(' ')).toEqual(base.mixerCommands);
    }
  });

  it('keeps the best build within the kill budget', { timeout: 60_000 }, () => {
    const ceiling = make().killCeiling();
    const plain = Number(runHeadless({ game, script: 'follow-cue', minutes: 12, seed: 3, simOpts: { minutes: 12, drafts: false } }).summary.kills);
    const strong = [
      ['maw-brood', 'maw-brood', 'maw-brood', 'broodmother', 'fangs', 'glass-reliquary', 'thunderhead', 'patron-of-strays'],
      ['volt-fork', 'volt-fork', 'volt-fork', 'thunder-god', 'dynamo', 'glass-reliquary', 'black-mass', 'tithe-box'],
      ['blood-jaws', 'blood-jaws', 'blood-jaws', 'red-tide', 'the-ninth-wound', 'glass-reliquary', 'gravedigger'],
      ['siren-choir', 'siren-choir', 'siren-choir', 'speaker-stack', 'amplifier', 'glass-reliquary', 'requiem-engine', 'weathervane'],
    ];
    let best = 0;
    for (const build of strong)
      for (const autopilot of [undefined, 'triples'] as const) {
        const kills = Number(runHeadless({ game, script: 'follow-cue', minutes: 12, seed: 3, simOpts: { minutes: 12, build, autopilot, drafts: false } }).summary.kills);
        best = Math.max(best, kills);
      }
    console.log(`kill budget: plain ${plain}, best ${best} (${(best / plain).toFixed(2)}×, ceiling ${ceiling}×)`);
    expect(best).toBeGreaterThan(0);
    expect(best).toBeLessThanOrEqual(ceiling * plain);
  });

  it('spreads autopilot builds over the seeds (pick rates and build names)', { timeout: 120_000 }, () => {
    const SEEDS = 40;
    const builds: string[][] = [];
    const names = new Map<string, number>();
    for (let seed = 1; seed <= SEEDS; seed++) {
      const run = runHeadless({ game, script: 'follow-cue', minutes: 12, seed, simOpts: { minutes: 12, autopilot: 'triples' } });
      const ids = run.events.filter((e) => e.type === 'ripcord-card').map((e) => String(e.data?.id)).filter((id) => id !== 'leave');
      builds.push(Array.from(new Set(ids)));
      const name = String(run.summary.build);
      names.set(name, (names.get(name) ?? 0) + 1);
    }
    const rate = new Map<string, number>();
    for (const b of builds) for (const id of b) rate.set(id, (rate.get(id) ?? 0) + 1);
    const rows = [...rate.entries()].sort((a, b) => b[1] - a[1]);
    const families = new Map<string, number>();
    for (const b of builds) {
      const key = b.filter((id) => cardDef(id)!.kind === 'aspect').map((id) => cardDef(id)!.family).join('+') || 'none';
      families.set(key, (families.get(key) ?? 0) + 1);
    }
    console.log(
      [`pick rate over ${SEEDS} autopilot builds (final builds holding the card):`]
        .concat(rows.map(([id, n]) => `  ${String(n).padStart(3)}  ${cardDef(id)!.name} (${cardDef(id)!.kind})`))
        .concat([`distinct builds: ${names.size}/${SEEDS}, aspect families: ${[...families.entries()].map(([k, n]) => k + ' ' + n).join(', ')}`])
        .join('\n'),
    );
    expect(builds.every((b) => b.length >= 2)).toBe(true);
    for (const [id, n] of rows) expect(n, cardDef(id)!.name).toBeLessThanOrEqual(SEEDS * 0.35);
    expect(names.size).toBeGreaterThanOrEqual(SEEDS * 0.75);
  });
});
