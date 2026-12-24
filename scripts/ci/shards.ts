import timings from './test-timings.json' with { type: 'json' };

/** What a file costs beyond its tests: a fresh process, imports, maybe jsdom. */
const OVERHEAD_MS = 1200;
/** Guess for a file without a recorded time (new, renamed, or too short to record). */
const UNKNOWN_MS = 400;

/** Recorded time of a test file (repo-relative path) on a CI runner; undefined if it has none. */
export const recordedMs = (path: string): number | undefined => (timings.files as Record<string, number>)[path];

/**
 * Split test files over `count` machines so they finish together: the recorded ones longest first, each to the least
 * loaded; then the short ones fill the machines up in path order, so files that import the same modules mostly share a
 * machine (each has to transform them once). Every machine works this out for itself, so it depends on nothing but the
 * list of files and the committed timings.
 * A stale or missing timing only makes the split less even; no file is ever left out or run twice.
 */
export function balance(paths: readonly string[], count: number, ms: (path: string) => number | undefined = recordedMs): string[][] {
  const cost = (p: string) => OVERHEAD_MS + (ms(p) ?? UNKNOWN_MS);
  const load = new Array<number>(count).fill(0), shards: string[][] = Array.from({ length: count }, () => []);
  const sorted = [...paths].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1)), even = paths.reduce((a, p) => a + cost(p), 0) / count;
  const add = (k: number, p: string) => { shards[k].push(p); load[k] += cost(p); };
  for (const p of sorted) if (ms(p) !== undefined) add(load.indexOf(Math.min(...load)), p);
  let k = 0;
  for (const p of sorted) if (ms(p) === undefined) {
    while (k < count - 1 && load[k] + cost(p) / 2 > even) k++;
    add(k, p);
  }
  return shards;
}
