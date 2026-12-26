// A ride is not lost when its page ends before it does (memory, a crash, the app swiped away, an empty battery): while it goes on
// a copy is kept in localStorage, and the next launch credits it. The running warm-up has an entry, and so has each ride in a game
// and each ended ride that is not saved yet, so they can wait together. The page that rides holds a lock named after the ride for
// as long as it lives, and a ride is only taken under that lock: a second tab never takes one that still goes on.
import type { SessionRecord } from '../contracts';

const WARMUP = 'wattcade.pendingRide', keyOf = (id: string) => `${WARMUP}.${id}`;
/** Samples and events are only added to. Each time there are this many new ones they go into a part (`<entry>/0`, `/1`, ...) that is
 *  not written again, so a checkpoint costs the same after an hour (0.4 to 3 MB in all) as at the start. */
const PART = 300;
type Part = Pick<SessionRecord, 'samples' | 'events'>;
type Entry = SessionRecord & { parts?: number };

/** Runs `job` when no other page (and nothing here) holds the ride; at once where there are no Web Locks. */
function locked(id: string, job: () => Promise<unknown>): void {
  const locks = globalThis.navigator?.locks;
  void (locks ? locks.request(keyOf(id), job) : job()).catch((e: unknown) => console.warn('kept ride', e));
}
const held = new Set<string>();
/** Bytes the copies may take of the 5.2 million that a browser gives the app: settings, the music queue and more are kept there too. */
const MOST = 4_000_000, sizes = new Map<string, number>();
const sizeOf = (value: string): number => (/[^\0-\xff]/.test(value) ? 2 : 1) * value.length; // in WebKit one such letter doubles the whole value
function write(key: string, value: string): void {
  const size = sizeOf(value); let all = size;
  for (const [k, n] of sizes) if (k !== key) all += n;
  if (all > MOST) throw new Error('no room left for more of the ride');
  localStorage.setItem(key, value); sizes.set(key, size);
}
/** How long the ride was at the last copy, and how many parts there are, with how many samples and events. */
interface Copied { durationS: number; parts: number; samples: number; events: number }
/** Entries of this page. */
const mine = new Map<string, Copied>();

function keep(key: string, ride: SessionRecord): void {
  if (!held.has(ride.id)) { held.add(ride.id); locked(ride.id, () => new Promise(() => {})); } // until the page is gone
  const at = mine.get(key) ?? { durationS: 0, parts: 0, samples: 0, events: 0 };
  mine.set(key, at); if (at.durationS === ride.durationS) return; // nothing was ridden since
  let rest: Part = { samples: ride.samples.slice(at.samples), events: ride.events.slice(at.events) };
  try {
    if (rest.samples.length + rest.events.length > PART) {
      write(`${key}/${at.parts}`, JSON.stringify(rest));
      at.parts++; at.samples = ride.samples.length; at.events = ride.events.length; rest = { samples: [], events: [] };
    }
    write(key, JSON.stringify({ ...ride, ...rest, parts: at.parts } satisfies Entry)); at.durationS = ride.durationS;
  } catch { /* full, enough kept, or unavailable: the copy before this one stays, and knows only its own parts */ }
}
function drop(key: string): void {
  mine.delete(key); for (const k of [...sizes.keys()]) if (k === key || k.startsWith(`${key}/`)) sizes.delete(k);
  try { localStorage.removeItem(key); for (const k of Object.keys(localStorage)) if (k.startsWith(`${key}/`)) localStorage.removeItem(k); } catch { /* unavailable */ }
}
/** Keep the ride as it stands now, in place of its earlier copy. Drop it once it is saved, or not wanted. */
export const keepRide = (ride: SessionRecord): void => keep(keyOf(ride.id), ride), dropRide = (id: string): void => drop(keyOf(id));
export const keepWarmup = (ride: SessionRecord): void => keep(WARMUP, ride);
/** Only this page's: one that an earlier page left may still wait for its credit. */
export const dropWarmup = (): void => { if (mine.has(WARMUP)) drop(WARMUP); };

function read(key: string): { ride: SessionRecord; at: Copied } | null {
  const get = (k: string) => { const value = localStorage.getItem(k) ?? 'null'; sizes.set(k, sizeOf(value)); return JSON.parse(value) as unknown; };
  try {
    const entry = get(key) as Entry | null;
    if (!entry || typeof entry.id !== 'string' || typeof entry.profileId !== 'string' || !Array.isArray(entry.samples)) return null;
    const { parts = 0, ...ride } = entry, done = Array.from({ length: parts }, (_, i) => get(`${key}/${i}`) as Part | null);
    const samples = done.flatMap((p) => p?.samples ?? []), events = done.flatMap((p) => p?.events ?? []);
    return { ride: { ...ride, samples: [...samples, ...ride.samples], events: [...events, ...ride.events] }, at: { durationS: ride.durationS, parts, samples: samples.length, events: events.length } };
  } catch { return null; }
}
/** Hand the rides that earlier pages left to `credit`, one at a time, oldest first. It keeps each (`keepRide`) until it is saved. */
export function takePendingRide(credit: (ride: SessionRecord) => Promise<unknown>): void {
  const found: { key: string; id: string; startedAt: number }[] = []; let turn: Promise<unknown> = Promise.resolve();
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.includes('/') || !(key === WARMUP || key.startsWith(keyOf('')))) continue;
      const ride = read(key)?.ride;
      if (ride) found.push({ key, id: ride.id, startedAt: ride.startedAt }); else drop(key);
    }
  } catch { /* unavailable */ }
  for (const { key, id } of found.sort((a, b) => a.startedAt - b.startedAt)) locked(id, () => {
    const done = turn.then(() => {
      const kept = read(key);
      if (kept?.ride.id !== id) return; // its page has saved it after all
      if (key === WARMUP) drop(key); else mine.set(key, kept.at); // a warm-up moves to an entry of its own, any other stays where it is
      return credit(kept.ride);
    });
    turn = done.catch(() => {});
    return done;
  });
}
