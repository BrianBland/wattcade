import type { Profile, SessionRecord, SessionSample } from '../contracts';

/** Default headless/test profile (FTP 200, maxHr 185, 75 kg). */
export function testProfile(over: Partial<Profile> = {}): Profile {
  return {
    id: 'test', name: 'Test', color: '#4af', ftp: 200, maxHr: 185, weightKg: 75,
    xp: 0, level: 1, achievements: [],
    lifetime: { kj: 0, seconds: 0, sessions: 0, sprints: 0 },
    gameData: {}, lastPlayed: {}, createdAt: 0,
    settings: {
      difficulty: 1, zoneSource: 'auto', aimMode: 'rotate', paddleDeadzone: 15,
      maxGradePct: 12, ergCapFtpFraction: 1.5,
    },
    ...over,
  };
}

/** `n` seconds of steady riding, one sample a second. */
export const testSamples = (n: number, power = 150, cadence = 85): SessionSample[] => Array.from({ length: n }, (_, t) => ({ t, power, cadence, hr: null, grade: null, mode: 'erg' }));

/** A finished ride's record, for tests: 10 minutes with nothing in them unless given. */
export const testRecord = (over: Partial<SessionRecord> = {}, stats: Partial<SessionRecord['stats']> = {}): SessionRecord => ({
  id: 'r', profileId: 'x', gameId: 'dungeon', startedAt: 0, durationS: 600, samples: [], events: [], gameSummary: {}, ...over,
  stats: { avgPower: 150, maxPower: 200, kj: 90, avgHr: null, zoneSeconds: [0, 0, 0, 0, 0], sprints: 0, ...stats },
});
