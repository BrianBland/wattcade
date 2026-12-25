import { expect, it } from 'vitest';
import type { GameModule, SessionRecord } from '../contracts';
import { runHeadless, type HeadlessResult } from '../core';
import { achievementList } from '../progression/achievementList';
import { awardFrom } from '../progression/awardFrom';
import { defaultProfile } from '../progression/defaults';
import type { Scenario } from './scenario';

/** What a scenario's rides earned on a fresh profile. */
export interface Earned { ids: string[]; counters: Record<string, number>; records: SessionRecord[] }

const ridden = new Map<string, HeadlessResult>();
/** A headless ride, ridden once per test file: rides are deterministic, so the same one asked for again is the same result. */
export function rideOnce(game: GameModule, r: Pick<Scenario, 'script' | 'minutes' | 'seed' | 'simOpts' | 'media' | 'until'>): HeadlessResult {
  const o = { script: r.script, minutes: r.minutes, seed: r.seed, simOpts: r.simOpts, media: r.media }, key = `${game.id} ${JSON.stringify(o)} ${r.until ?? ''}`;
  let run = ridden.get(key);
  if (!run) ridden.set(key, run = runHeadless({ game, ...o, until: r.until }));
  return run;
}

function award(game: GameModule, rides: HeadlessResult[]): Earned {
  let profile = defaultProfile();
  const list = achievementList([game]);
  const ids: string[] = [], records: SessionRecord[] = [];
  for (const [i, ride] of rides.entries()) {
    const record: SessionRecord = { ...ride.record, id: `h${i}`, profileId: 'x', startedAt: new Date(2026, 4, 13 + i, 12).getTime() };
    const res = awardFrom(profile, record, list);
    profile = res.profile; ids.push(...res.newAchievements.map((a) => a.id)); records.push(record);
  }
  return { ids, counters: profile.counters ?? {}, records };
}

/**
 * One vitest case per scenario: the scenario's own checks, plus the achievements it must earn. A ride is the slow part
 * of the suite, so it runs once here: hang further checks of the same ride on `also`, or ask `rideOnce` for it.
 */
export function scenarioTests(game: GameModule, scenarios: Scenario[], o: {
  timeoutMs?: number; also?: Record<string, (rides: HeadlessResult[], earned: Earned) => void>;
} = {}): void {
  for (const name of Object.keys(o.also ?? {})) if (!scenarios.some((s) => s.name === name)) throw new Error(`no ${game.id} scenario '${name}'`);
  for (const sc of scenarios) it(sc.name, () => {
    const sum: Record<string, number> = {}, seeds = sc.seeds ?? [sc.seed];
    const rides = seeds.map((seed) => {
      const r = rideOnce(game, { ...sc, seed });
      expect(sc.assert(r.summary, r.stats, r), `seed ${seed}: ${JSON.stringify(r.summary)}`).toEqual([]);
      for (const [k, v] of Object.entries(r.summary)) if (typeof v === 'number') sum[k] = (sum[k] ?? 0) + v / seeds.length;
      return r;
    });
    if (sc.assertAvg) expect(sc.assertAvg(sum), JSON.stringify(sum)).toEqual([]);
    if (sc.assertRuns) expect(sc.assertRuns(rides)).toEqual([]);
    const also = o.also?.[sc.name];
    if (!sc.unlocks && !sc.counts && !also) return;
    const earned = award(game, rides);
    expect(earned.ids).toEqual(expect.arrayContaining(sc.unlocks ?? []));
    for (const k of sc.counts ?? []) expect(earned.counters[`${game.id}.${k}`] ?? 0, k).toBeGreaterThan(0);
    also?.(rides, earned);
  }, o.timeoutMs ?? 60_000);
}
