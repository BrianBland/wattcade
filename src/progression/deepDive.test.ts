import { expect, it } from 'vitest';
import type { SessionRecord } from '../contracts';
import { runHeadless } from '../core';
import { module as dungeon } from '../games/dungeon';
import { awardSession, defaultProfile } from './index';

// What real rides unlock is checked where they are ridden: `unlocks` / `counts` in each game's scenarios.ts.
it('a deep dungeon dive unlocks Delver and Curse Breaker', () => {
  const r = runHeadless({ game: dungeon, script: 'z2', minutes: 3, seed: 1 }).record;
  const record: SessionRecord = {
    ...r, id: 'h', profileId: 'x', startedAt: new Date(2026, 4, 13, 12).getTime(),
    gameSummary: { 'Deepest floor': 10, 'Curses survived': 6, 'Bosses slain': 9, Deaths: 1 },
    events: [{ t: 120, type: 'bossDefeated', data: { floor: 10 } }],
  };
  expect(awardSession(defaultProfile(), record).newAchievements.map((a) => a.id)).toEqual(expect.arrayContaining(['dg_floor5', 'dg_curses']));
});
