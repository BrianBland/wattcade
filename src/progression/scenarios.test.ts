import { describe, expect, it } from 'vitest';
import type { SessionRecord } from '../contracts';
import { FIXED_DT } from '../contracts';
import { createGameSession, resolveMedia, SCRIPTS, testProfile, TimelineInput, type HeadlessOpts } from '../core';
import { getGame } from '../games/registry';
import { awardSession, defaultProfile } from './index';

/**
 * Real headless rides must unlock the game achievements they obviously earn. This guards the summary keys and
 * event names the achievements read against renames in the sims.
 */
// Each (game, scenario) ride is deterministic, so run it once and share it between the unlock and counter checks.
type Ride = { ids: string[]; counters: Record<string, number>; records: SessionRecord[] };
const rides = new Map<string, Promise<Ride>>();
/** Keep the real recording, including cadence samples used by award eligibility. */
function recordedRide(o: Omit<HeadlessOpts, 'tuning'>): SessionRecord {
  const session = createGameSession({
    game: o.game, profile: testProfile(), input: new TimelineInput(SCRIPTS[o.script].input),
    fake: { script: o.script }, seed: o.seed, simOpts: o.simOpts, media: resolveMedia(o.media, o.game),
  });
  for (let i = 0; i < Math.round(o.minutes * 60 / FIXED_DT) && !session.sim.isOver(); i++) session.step(1);
  return session.finish();
}

function ride(gameId: string, scenarioName: string): Promise<Ride> {
  const key = `${gameId}/${scenarioName}`;
  if (!rides.has(key)) rides.set(key, rideOnce(gameId, scenarioName));
  return rides.get(key)!;
}
async function rideOnce(gameId: string, scenarioName: string): Promise<Ride> {
  const game = getGame(gameId)!;
  const { scenarios } = await import(`../games/${gameId}/scenarios.ts`) as { scenarios: Array<{ name: string; script: string; minutes: number; seed: number; seeds?: number[]; simOpts?: Record<string, unknown>; media?: never }> };
  const sc = scenarios.find((s) => s.name === scenarioName)!;
  // multi-seed scenarios count as consecutive rides on one profile (tallies add up; robust to one unlucky seed)
  let profile = defaultProfile(); const ids: string[] = []; const records: SessionRecord[] = [];
  for (const [i, seed] of (sc.seeds ?? [sc.seed]).entries()) {
    const r = recordedRide({ game, script: sc.script, minutes: sc.minutes, seed, simOpts: sc.simOpts, media: sc.media });
    const record: SessionRecord = {
      ...r, id: `h${i}`, profileId: 'x', startedAt: new Date(2026, 4, 13 + i, 12).getTime(),
    };
    const res = awardSession(profile, record); profile = res.profile; ids.push(...res.newAchievements.map((a) => a.id));
    records.push(record);
  }
  return { ids, counters: profile.counters ?? {}, records };
}
const unlocked = async (gameId: string, scenarioName: string) => (await ride(gameId, scenarioName)).ids;
/** Lifetime tallies the ride moved (they unlock over many rides, so check the counter instead). */
async function counted(gameId: string, scenarioName: string, keys: string[]) {
  const { counters } = await ride(gameId, scenarioName);
  for (const k of keys) expect(counters[`${gameId}.${k}`] ?? 0, k).toBeGreaterThan(0);
}

// Each test runs a full headless ride (up to ~2.3 s locally), so give them room on slow CI runners.
const RIDE_TIMEOUT = 90_000; // a dungeon hour takes 19-37 s on CI

describe('headless rides unlock game achievements', () => {
  it('dungeon hour', async () => {
    // Lifetime tallies and boss-clear depth advance even when no new reward unlocks.
    await counted('dungeon', 'action-hour', ['bosses', 'kills', 'bestClearedFloor']);
    await counted('dungeon', 'z2-hour', ['bosses', 'kills', 'bestClearedFloor']);
  }, RIDE_TIMEOUT);
  it('a deep dungeon dive unlocks Delver and Curse Breaker', () => {
    const r = recordedRide({ game: getGame('dungeon')!, script: 'z2', minutes: 3, seed: 1 });
    const record: SessionRecord = {
      ...r, id: 'h', profileId: 'x', startedAt: new Date(2026, 4, 13, 12).getTime(),
      gameSummary: { 'Deepest floor': 10, 'Curses survived': 6, 'Bosses slain': 9, Deaths: 1 },
      events: [{ t: 120, type: 'bossDefeated', data: { floor: 10 } }],
    };
    expect(awardSession(defaultProfile(), record).newAchievements.map((a) => a.id)).toEqual(expect.arrayContaining(['dg_floor5', 'dg_curses']));
  });
  it('dungeon sprints find uniques', async () => {
    await counted('dungeon', 'sprints-boss', ['uniques']);
  }, RIDE_TIMEOUT);
  it('lighthouse storms', async () => {
    await counted('lighthouse', 'storm-ready', ['storms', 'docked', 'windups']);
  }, RIDE_TIMEOUT);
  it('dynamo defense', async () => {
    // Deep fixture opts into combat actions and a reinforced base; survival is tested by the game's passive scenarios.
    // An ignition chain of 3 is luck on a 40 min ride now that the Mortar takes neutral kills; achievements.test covers Kindling.
    expect(await unlocked('towerdefense', 'surge-ready-deep')).toEqual(expect.arrayContaining(['td_overbuilt']));
    await counted('towerdefense', 'surge-ready-deep', ['bosses', 'kills', 'switches', 'strongKills', 'scrap']);
  }, RIDE_TIMEOUT);
  it('sprocket squadron', async () => {
    expect(await unlocked('starfighter', 'z2-half-hour')).toContain('sf_maw');
    await counted('starfighter', 'z2-half-hour', ['bosses', 'kills']);
  }, RIDE_TIMEOUT);
  it('hamstergrid clinical trial', async () => {
    expect(await unlocked('hamster', 'clinical-trial')).toEqual(expect.arrayContaining(['hm_era3', 'hm_era4']));
    await counted('hamster', 'clinical-trial', ['trials']);
  }, RIDE_TIMEOUT);
  it('hamstergrid golden chaser', async () => {
    await counted('hamster', 'golden-chaser', ['goldens']);
  }, RIDE_TIMEOUT);
  it('hamstergrid strike breaker', async () => {
    await counted('hamster', 'strike-breaker', ['strikes']);
  }, RIDE_TIMEOUT);
  it('warm-up', async () => {
    expect(await unlocked('warmup', 'z2 rolls along')).toContain('wu_tourist');
  }, RIDE_TIMEOUT);
  it('cadenza', async () => {
    expect(await unlocked('cadenza', 'autopilot rides an automixed EDM set')).toEqual(expect.arrayContaining(['cz_first', 'cz_overdrive']));
    await counted('cadenza', 'autopilot rides an automixed EDM set', ['cleanZones', 'songs']);
  }, RIDE_TIMEOUT);
  it('full send', async () => {
    expect(await unlocked('fullsend', 'sprinting every set piece earns medals')).toEqual(expect.arrayContaining(['fs_first_tour', 'fs_loop']));
    await counted('fullsend', 'sprinting every set piece earns medals', ['golds', 'hours']);
  }, RIDE_TIMEOUT);
  it('spin-fu', async () => {
    const SC = 'follow-cue-s-rank-floor';
    expect(await unlocked('spinfu', SC)).toEqual(expect.arrayContaining(['fu_premiere', 'fu_quack_down']));
    await counted('spinfu', SC, ['guardBreaks', 'bossesBeaten', 'surgeKos', 'kos', 'species']);
    // Showstopper counts acts S-ranked on two different shows: none after a first ride.
    expect((await ride('spinfu', SC)).counters['spinfu.actsS2'] ?? 0).toBe(0);
    // Every summary key an achievement reads must exist in a real ride that plays every kind of act.
    // (Prime Time reads sRankPct only past 45 active minutes, so list it explicitly too.)
    const [record] = (await ride('spinfu', SC)).records;
    const read = new Set<string>(['sRankPct']);
    const spy: SessionRecord = { ...record, gameSummary: new Proxy(record.gameSummary, { get: (o, k) => { if (typeof k === 'string') read.add(k); return Reflect.get(o, k); } }) };
    for (const a of getGame('spinfu')!.achievements ?? []) { a.check?.(defaultProfile(), spy, []); a.count?.of(spy, defaultProfile()); }
    expect(read.size).toBeGreaterThan(5);
    for (const k of read) expect(record.gameSummary, k).toHaveProperty(k);
    expect(record.events.some((e) => e.type === 'boss-defeated')).toBe(true);
    expect(record.events.some((e) => e.type === 'winch-catch')).toBe(true);
    expect(Number(record.gameSummary.actsSCount)).toBeGreaterThan(20);
  }, RIDE_TIMEOUT);
});
