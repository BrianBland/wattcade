import { describe, expect, it } from 'vitest';
import { loadQueue, parsePersistedQueue, serializeQueue, type QueueEntry, type TrackOrigin } from './index';

const manual: TrackOrigin = { kind: 'manual' };
const q = (...ids: string[]): QueueEntry[] => ids.map((songId) => ({ songId, origin: manual }));
describe('persisted queue v2', () => {
  const mem = (init: Record<string, string>) => { const m = new Map(Object.entries(init)); return { m, getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k) }; };
  it('round-trips v2 and drops malformed entries', () => {
    const raw = serializeQueue(q('local:a', 'youtube:1'), 'crossfade');
    expect(parsePersistedQueue(raw)).toEqual({ v: 2, entries: q('local:a', 'youtube:1'), mode: 'crossfade' });
    expect(parsePersistedQueue(JSON.stringify({ v: 2, mode: 'automix', entries: [{ songId: 'x', origin: { kind: 'bogus' } }, { songId: '', origin: manual }, 7] }))!.entries).toEqual([]);
  });
  it('ignores and clears old {ids, mode} data and garbage, with no migration', () => {
    for (const raw of [JSON.stringify({ ids: ['local:a'], mode: 'automix' }), '{bad', JSON.stringify({ v: 3, entries: [], mode: 'automix' }), JSON.stringify({ v: 2, entries: [], mode: 'disco' })]) {
      const s = mem({ 'wattcade.media.queue.p1': raw });
      expect(loadQueue(s, 'p1')).toEqual({ v: 2, entries: [], mode: 'automix' });
      expect(s.m.has('wattcade.media.queue.p1')).toBe(false);
    }
    const s = mem({ 'wattcade.media.queue.p1': serializeQueue(q('local:a'), 'continuous') });
    expect(loadQueue(s, 'p1').entries).toEqual(q('local:a')); expect(s.m.size).toBe(1);
    expect(loadQueue(mem({}), 'p1').entries).toEqual([]);
  });
});
