import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { awards, beginRide, emptyMeta, forge, grant, readMeta, sight, buildName, unlockList } from '../sim/meta';
import { bountiesFor, bountyAt } from '../sim/bounties';
import { deepen, DEPTHS, FORGE, lockedCards, MAX_DEPTH, stall, stallOffer } from '../sim/forge';
import { CARD_TEXT, cardDef } from '../sim/cards';
import type { LobbyView, Resume } from '../sim/lobby';

const session = (simOpts?: Record<string, unknown>, gameData: Record<string, unknown> = {}, saves: unknown[] = []) =>
  createGameSession({
    game,
    profile: testProfile({ gameData }),
    input: new InputHub(),
    seed: 11,
    fake: { script: 'follow-cue' },
    simOpts,
    onSave: (d) => saves.push(d),
  });

describe('meta rules', () => {
  it('unlocks add options, never stats', () => {
    let m = beginRide(emptyMeta(), 32);
    m = grant(m, m.ride!.id, 'slain:archbishop', awards.slain('archbishop'));
    expect(m.unlocks).toContain('archbishop-slain');
    expect(m.k).toBeUndefined(); // no load/watt field moved
    expect(sight(m, ['Copper']).codex).toEqual(['Copper']);
    // Identical trainer commands with and without every unlock on the same seed.
    const plain = session({ minutes: 20 }),
      unlocked = session({ minutes: 20, unlocks: ['archbishop-slain', 'seen:Copper', 'seen:Dynamo'] });
    plain.step(30 * 300);
    unlocked.step(30 * 300);
    expect(unlocked.mixer.debug()).toEqual(plain.mixer.debug());
    expect(plain.sim.summary().kills).toBeGreaterThan(0);
  }, 30_000);

  it('grants each award once per ride', () => {
    let m = beginRide(emptyMeta(), 20);
    for (let i = 0; i < 3; i++) m = grant(m, m.ride!.id, 'slain:archbishop', awards.slain('archbishop'));
    expect(m.bossesSlain).toBe(1);
    const next = beginRide(m, 20);
    expect(grant(next, next.ride!.id, 'slain:archbishop', awards.slain('archbishop')).bossesSlain).toBe(2);
  });

  it('opens the next Depth only when the War Temple falls at the deepest one', () => {
    const fell = (m = emptyMeta(), depth = 0) => awards.slain('archbishop', depth)(m);
    expect(emptyMeta().depth).toBe(0);
    expect(fell().depth).toBe(1);
    expect(fell(fell(), 0).depth).toBe(1); // the same Depth again opens nothing
    expect(fell(fell(), 1).depth).toBe(2);
    expect(fell({ ...emptyMeta(), depth: MAX_DEPTH }, MAX_DEPTH).depth).toBe(MAX_DEPTH);
    expect(readMeta({ rides: 3, bossesSlain: 2 }).depth).toBe(1); // a save from before the Depths
  });

  it('reads the legacy calibration record and names builds', () => {
    expect(readMeta({ k: 3 }).k).toBe(3);
    expect(readMeta({ k: 3 }).rides).toBe(0);
    expect(buildName(['Copper'], { name: 'Triple', lead: 'Maw' })).toBe('Electrified Brood');
    expect(buildName([], { name: 'Quartet', lead: 'Siren' })).toBe('Absolute Static');
  });
});

describe('lobby', () => {
  it('is a menu only before the ride, and never again once pedaling starts', () => {
    const s = session();
    expect(s.sim.inMenu!()).toBe(true);
    expect((s.sim.snapshot() as { phase?: string }).phase).toBe('lobby');
    let started = -1;
    for (let i = 0; i < 30 * 120; i++) {
      s.step(1);
      const menu = s.sim.inMenu!();
      if (!menu && started < 0) started = i;
      if (started >= 0) expect(menu).toBe(false);
    }
    expect(started).toBeGreaterThan(0);
    expect(started).toBeLessThan(30 * 30); // ~10 s of spinning starts it
    expect((s.sim.snapshot() as { phase?: string }).phase).toBeUndefined();
  }, 30_000);

  it('shows the codex size in the lobby (tomes only), zero at first', () => {
    expect((session().sim.snapshot() as { codex: number }).codex).toBe(0);
    const s = session(undefined, { ripcord: { codex: ['tome:frenzy', 'rite:schism', 'maw-brood'] } });
    expect((s.sim.snapshot() as { codex: number }).codex).toBe(2);
  });

  it('shows a new rider the ride and nothing else, and a row for each thing he has opened', () => {
    const rows = (save?: Record<string, unknown>) => (session(undefined, save ? { ripcord: save } : {}).sim.snapshot() as LobbyView).rows;
    expect(rows()).toEqual(['ride']);
    expect(rows({ rides: 1 })).toEqual(['ride', 'forge']);
    expect(rows({ rides: 4, bossesSlain: 1, forged: ['patron:Volt'] })).toEqual(['ride', 'patron', 'depth', 'forge']);
  });

  it('remembers the last choices, buys at the Forge, and rides with what was picked', () => {
    const saves: unknown[] = [];
    const s = session(undefined, { ripcord: { rides: 2, finished: 2, bossesSlain: 1, lastPatron: 'Maw', forged: ['patron:Volt', 'patron:Maw'], ichor: 40, lastMinutes: 20 } }, saves);
    const view = () => s.sim.snapshot() as LobbyView;
    expect(view()).toMatchObject({ choice: 0, patron: 2, depth: 0, ichor: 40 });
    const act = (a: unknown) => (s.sim.receive!(a), s.step(1));
    act({ row: 'depth', to: 1 });
    act({ row: 'depth', to: 4 }); // not open yet: as deep as he may go
    expect(view().depth).toBe(1);
    const piece = view().stall[0];
    act({ row: 'forge', to: 0 }); // the cursor first,
    expect(view().ichor).toBe(40);
    act({ row: 'forge', to: 0 }); // then the hammer
    expect(view().ichor).toBe(40 - piece.price);
    expect(view().stall.map((i) => i.id)).not.toContain(piece.id);
    s.step(30 * 20);
    expect(s.sim.inMenu!()).toBe(false);
    const meta = readMeta(saves.at(-1));
    expect(meta).toMatchObject({ rides: 3, lastPatron: 'Maw', lastDepth: 1, depth: 1 });
    expect(meta.forged).toContain(piece.id);
    const st = s.sim.snapshot() as { patron: string; depth: number; build: { cards: { id: string }[] } };
    expect(st).toMatchObject({ patron: 'Maw', depth: 1 });
    expect(st.build.cards.map((c) => c.id)).toContain('maw-brood');
  });
});

describe('the Forge', () => {
  it('sells real cards, each once, and never on credit', () => {
    for (const i of FORGE) if (i.card) expect(cardDef(i.card), i.id).toBeTruthy();
    for (const i of FORGE) expect(i.short.length, i.short).toBeLessThanOrEqual(CARD_TEXT);
    expect(new Set(FORGE.map((i) => i.id)).size).toBe(FORGE.length);
    const rich = { ...emptyMeta(), ichor: 30 };
    const die = forge(rich, 'card:crooked-die');
    expect(die.forged).toEqual(['card:crooked-die']);
    expect(die.ichor).toBe(10);
    expect(forge(die, 'card:crooked-die')).toBe(die);
    expect(forge(die, 'card:black-mass')).toBe(die);
    expect(stallOffer(die.forged, die.ichor)).toMatchObject({ kind: 'forge', preselect: -1, purse: 10 });
  });
  it('lays out one piece of each lane and runs dry only when all is made', () => {
    let forged: string[] = [];
    expect(stall(forged).map((i) => i.lane)).toEqual(['card', 'perk', 'patron']);
    for (let n = FORGE.length; n > 0; n--) {
      expect(stall(forged).length).toBe(Math.min(3, n));
      forged = [...forged, stall(forged).at(-1)!.id];
    }
    expect(stall(forged)).toEqual([]);
    expect(lockedCards(forged)).toEqual([]);
  });
  it('keeps locked cards out of every draft until they are forged', () => {
    const offered = (forged: string[]) => {
      const seen = new Set<string>();
      for (const seed of [1, 2, 3]) {
        const s = session({ minutes: 20, autopilot: 'random', seed, unlocks: unlockList({ ...emptyMeta(), forged }) });
        for (let i = 0; i < 20 * 60 * 2; i++) {
          s.step(15);
          const o = (s.sim.snapshot() as { offer: { options: { id: string }[] } | null }).offer;
          for (const c of o?.options ?? []) seen.add(c.id);
        }
      }
      return [...seen].filter((id) => lockedCards([]).includes(id));
    };
    expect(offered([])).toEqual([]);
    expect(offered(FORGE.map((i) => i.id)).length).toBeGreaterThan(0);
  }, 30_000);
});

describe('the Depths', () => {
  it('stack their rules on real tunables and never touch the trainer', () => {
    const asked = new Map<string, number>();
    const s = session({ minutes: 20 });
    s.step(1);
    const known = new Set(s.tuning.list().map((e) => e.key.replace('ripcord.', '')));
    for (const d of DEPTHS) for (const k of Object.keys(d.by)) expect(known, k).toContain(k);
    const num = deepen((k, d) => () => (asked.set(k, d), d), MAX_DEPTH);
    expect(num('v8ArenaShare', 1, 0, 9)()).toBeCloseTo(1.08 * 1.1);
    expect(num('v8HeavyHp', 10, 0, 99)()).toBeCloseTo(12.5);
    expect(num('pulseRevs', 3.6, 1, 9)()).toBe(3.6);
    const plain = session({ minutes: 20 }),
      deep = session({ minutes: 20, depth: MAX_DEPTH });
    plain.step(30 * 300);
    deep.step(30 * 300);
    expect(deep.mixer.debug()).toEqual(plain.mixer.debug());
  }, 30_000);
});

describe('bounties', () => {
  it('are three different asks, repeatable for a ride, turning over ride by ride', () => {
    const keys = (id: number) => bountiesFor(id, 32).map((b) => b.key);
    expect(bountiesFor(7, 32)).toEqual(bountiesFor(7, 32));
    for (let id = 1; id < 40; id++) expect(new Set(keys(id)).size).toBe(3);
    // every ask turns up within eight rides
    expect(new Set(Array.from({ length: 8 }, (_, i) => keys(i + 4)).flat()).size).toBe(12);
    expect(bountiesFor(3, 45)[0].need).toBeGreaterThanOrEqual(bountiesFor(3, 20)[0].need);
  });
  it('are judged on counters every ride reports', () => {
    const sum = session({ minutes: 20 }).sim.summary();
    for (let id = 0; id < 12; id++) for (const b of bountiesFor(id, 20)) expect(sum, b.key).toHaveProperty(b.key);
    expect(bountyAt({ key: 'vaults', text: '', need: 3 }, { vaults: 9 })).toBe(3);
  });
});

describe('checkpoint', () => {
  // Rides through the lobby (32 minutes by default), swaps the sim at the first checkpoint after
  // 4 minutes, finishes.
  function swapRide() {
    const saves: unknown[] = [];
    const s = session(undefined, {}, saves);
    let cp: Resume | null = null;
    for (let i = 0; i < 30 * 60 * 34 && !s.sim.isOver(); i++) {
      s.step(1);
      const c = s.sim.checkpoint!() as Resume | null;
      if (!cp && c && 'meta' in c && c.ride.t > 240) {
        cp = c;
        s.swapSim(game, c);
      }
    }
    return { s, cp, meta: readMeta(saves.at(-1)) };
  }

  it('resumes deterministically and grants awards once across the resume', () => {
    const a = swapRide(),
      b = swapRide();
    expect(a.cp).not.toBeNull();
    expect(a.s.sim.isOver()).toBe(true);
    expect(a.s.sim.summary()).toEqual(b.s.sim.summary());
    expect(a.s.sim.inMenu!()).toBe(false);
    const sum = a.s.sim.summary();
    expect(Number(sum.kills)).toBeGreaterThanOrEqual(Number((a.cp as { ride: { nums: { kills: number } } }).ride.nums.kills));
    expect(a.meta.rides).toBe(1);
    expect(a.meta.finished).toBe(1);
    expect(a.meta.bossesSlain).toBe(sum.archbishop === 'Slain' ? 1 : 0);
    expect(a.meta.ride!.awards.filter((k) => k === 'finished')).toHaveLength(1);
    // Ichor: every gate paid once, whichever side of the swap it fell on.
    expect(a.meta.ride!.spoils.gates).toBe(2 * Number(String(sum.gates).split('/')[0]));
    expect(a.meta.ichor).toBeGreaterThan(0);
  }, 60_000);

  it('a first ride opens on a Maw pair and asks for the first reroll without blocking', () => {
    const s = session({ minutes: 20, firstRide: true });
    expect((s.sim.snapshot() as { slots: string[] }).slots.slice(0, 2)).toEqual(['Maw', 'Maw']);
    s.step(30 * 30);
    expect(s.sim.hud!().cues?.[0]?.id).toBe('ripcord.first-reroll');
    expect(session({ minutes: 20 }).sim.hud!().cues).toBeUndefined();
  });
});
