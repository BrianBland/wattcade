import type { QueueMode } from '../types';
import { QUEUE_SCHEMA, type PersistedQueue, type QueueEntry, type TrackOrigin } from './types';

const MODES: readonly QueueMode[] = ['continuous', 'automix', 'crossfade'];
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const isOrigin = (o: unknown): o is TrackOrigin => isObj(o) && o.kind === 'manual';
const isEntry = (e: unknown): e is QueueEntry => isObj(e) && typeof e.songId === 'string' && !!e.songId && isOrigin(e.origin);

export const queueIds = (q: readonly QueueEntry[]): string[] => q.map((e) => e.songId);
export const queueStorageKey = (profileId: string) => `wattcade.media.queue.${profileId}`;

/** Parse a stored queue; returns null for missing, old (pre-v2) or malformed data. */
export function parsePersistedQueue(raw: string | null): PersistedQueue | null {
  if (!raw) return null;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!isObj(v) || v.v !== QUEUE_SCHEMA || !Array.isArray(v.entries) || !MODES.includes(v.mode)) return null;
  return { v: QUEUE_SCHEMA, entries: v.entries.filter(isEntry), mode: v.mode };
}
export const serializeQueue = (entries: readonly QueueEntry[], mode: QueueMode): string =>
  JSON.stringify({ v: QUEUE_SCHEMA, entries: [...entries], mode } satisfies PersistedQueue);

/** Read the profile's queue from a Storage; unrecognised data (incl. the old `{ids, mode}`) is cleared. */
export function loadQueue(storage: Pick<Storage, 'getItem' | 'removeItem'>, profileId: string): PersistedQueue {
  const key = queueStorageKey(profileId), raw = storage.getItem(key);
  const q = parsePersistedQueue(raw);
  if (!q && raw !== null) storage.removeItem(key);
  return q ?? { v: QUEUE_SCHEMA, entries: [], mode: 'automix' };
}
