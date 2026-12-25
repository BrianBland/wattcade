import type { QueueMode } from '../types';

/** Persisted queue schema. Anything without `v === QUEUE_SCHEMA` is ignored and cleared (no migration, owner decision). */
export const QUEUE_SCHEMA = 2;

export type TrackOrigin = { kind: 'manual' };
/** Provenance is per queue entry: the same song may be queued from a playlist and by hand. */
export interface QueueEntry { songId: string; origin: TrackOrigin }

export interface PersistedQueue { v: typeof QUEUE_SCHEMA; entries: QueueEntry[]; mode: QueueMode }
