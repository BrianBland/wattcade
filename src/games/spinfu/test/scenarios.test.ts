import { describe, expect } from 'vitest';
import type { SessionRecord } from '../../../contracts';
import { testProfile } from '../../../core';
import { defaultProfile } from '../../../progression';
import { scenarioTests } from '../../scenarioTests';
import { module as spinfu } from '../index';
import { scenarios } from '../scenarios';

const earnedBy = (r: SessionRecord) => (spinfu.achievements ?? []).filter((a) => a.check?.(testProfile(), r, [])).map((a) => a.id);

describe('Spin-Fu headless scenarios', () => {
  scenarioTests(spinfu, scenarios, {
    also: {
      // The arcade curve (PROMOTION.md §2/§5): no hard achievement without riding the cue.
      'z2-s-rank-ceiling': (_rides, { records: [record] }) => {
        const HARD = ['fu_heavyweight', 'fu_spin_doctor', 'fu_encore', 'fu_wrangler', 'fu_prime_time'];
        expect(earnedBy(record).filter((id) => HARD.includes(id))).toEqual([]);
      },
      'follow-cue-s-rank-floor': (_rides, { counters, records: [record] }) => {
        expect(earnedBy(record)).toEqual(expect.arrayContaining(['fu_heavyweight', 'fu_spin_doctor']));
        // Showstopper counts acts S-ranked on two different shows: none after a first ride.
        expect(counters['spinfu.actsS2'] ?? 0).toBe(0);
        // Every summary key an achievement reads must exist in a real ride that plays every kind of act.
        // (Prime Time reads sRankPct only past 45 active minutes, so list it explicitly too.)
        const read = new Set<string>(['sRankPct']);
        const spy: SessionRecord = { ...record, gameSummary: new Proxy(record.gameSummary, { get: (o, k) => { if (typeof k === 'string') read.add(k); return Reflect.get(o, k); } }) };
        for (const a of spinfu.achievements ?? []) { a.check?.(defaultProfile(), spy, []); a.count?.of(spy, defaultProfile()); }
        expect(read.size).toBeGreaterThan(5);
        for (const k of read) expect(record.gameSummary, k).toHaveProperty(k);
        expect(record.events.some((e) => e.type === 'boss-defeated')).toBe(true);
        expect(record.events.some((e) => e.type === 'winch-catch')).toBe(true);
        expect(Number(record.gameSummary.actsSCount)).toBeGreaterThan(20);
      },
    },
  });
});
