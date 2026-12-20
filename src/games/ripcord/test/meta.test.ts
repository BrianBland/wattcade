import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { awards, beginRide, emptyMeta, grant, oaths, readMeta, sight, buildName } from '../sim/meta';
import type { Resume } from '../sim/lobby';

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
    let m = beginRide(emptyMeta(), 32, 'none');
    m = grant(m, m.ride!.id, 'slain:archbishop', awards.slain('archbishop'));
    expect(m.unlocks).toContain('archbishop-slain');
    expect(m.k).toBeUndefined(); // no load/watt field moved
    expect(sight(m, ['Copper']).codex).toEqual(['Copper']);
    // Identical trainer commands with and without every unlock on the same seed.
    const plain = session({ minutes: 12 }),
      unlocked = session({ minutes: 12, unlocks: ['archbishop-slain', 'seen:Copper', 'seen:Dynamo'] });
    plain.step(30 * 300);
    unlocked.step(30 * 300);
    expect(unlocked.mixer.debug()).toEqual(plain.mixer.debug());
    expect(plain.sim.summary().kills).toBeGreaterThan(0);
  }, 30_000);

  it('grants each award once per ride', () => {
    let m = beginRide(emptyMeta(), 20, 'none');
    for (let i = 0; i < 3; i++) m = grant(m, m.ride!.id, 'slain:archbishop', awards.slain('archbishop'));
    expect(m.bossesSlain).toBe(1);
    const next = beginRide(m, 20, 'none');
    expect(grant(next, next.ride!.id, 'slain:archbishop', awards.slain('archbishop')).bossesSlain).toBe(2);
  });

  it('unlocks oaths over rides: none at first', () => {
    expect(oaths(emptyMeta()).filter((o) => o.ready).map((o) => o.id)).toEqual(['none']);
    expect(oaths({ ...emptyMeta(), finished: 1 }).find((o) => o.id === 'wolves')!.ready).toBe(true);
    expect(oaths({ ...emptyMeta(), bossesSlain: 1 }).find((o) => o.id === 'gallows')!.ready).toBe(true);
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

  it('skips the lobby when simOpts.minutes is given', () => {
    expect(session({ minutes: 12 }).sim.inMenu!()).toBe(false);
  });

  it('remembers the last oath and counts a ride when it starts', () => {
    const saves: unknown[] = [];
    const s = session(undefined, { ripcord: { rides: 2, finished: 2, lastOath: 'wolves', lastMinutes: 12 } }, saves);
    expect((s.sim.snapshot() as { oaths: { id: string }[]; oath: number }).oath).toBe(1);
    s.step(30 * 20);
    expect(s.sim.inMenu!()).toBe(false);
    expect(readMeta(saves.at(-1)).rides).toBe(3);
    expect((s.sim.snapshot() as { mods: string[] }).mods).toContain('Kennel'); // Oath of the Maw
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
  }, 60_000);

  it('a first ride opens on a Maw pair and asks for the first reroll without blocking', () => {
    const s = session({ minutes: 12, firstRide: true });
    expect((s.sim.snapshot() as { slots: string[] }).slots.slice(0, 2)).toEqual(['Maw', 'Maw']);
    s.step(30 * 30);
    expect(s.sim.hud!().cues?.[0]?.id).toBe('ripcord.first-reroll');
    expect(session({ minutes: 12 }).sim.hud!().cues).toBeUndefined();
  });
});
