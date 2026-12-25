import { expect, it } from 'vitest';
import { MediaLibrary } from '../library/library';
import { MemoryStorage, type SongMeta } from '../library/store';
import { scoreAnalysis } from '../synth/truth';
import { makeScore } from '../synth/score';
const song: SongMeta = { id: 'youtube:BaW_jenozKc', source: 'youtube', title: 'Test', artist: 'Artist', durationS: 120,
  addedAt: 0, status: 'remote', sourceUrl: 'https://www.youtube.com/watch?v=BaW_jenozKc', credit: { text: 'via YouTube', url: 'https://youtu.be/BaW_jenozKc' } };
const analysis = scoreAnalysis(makeScore('edm', 1, { short: true }));
it('remembers streaming metadata without extracting audio or enqueueing full-file analysis', async () => {
  const storage = new MemoryStorage(); let calls = 0;
  const lib = new MediaLibrary({ storage, analyze: async () => { calls++; return analysis; } });
  await lib.rememberOnline(song); await lib.idle();
  expect(await lib.get(song.id)).toMatchObject({ status: 'remote', sourceUrl: song.sourceUrl });
  const reloaded = new MediaLibrary({ storage, analyze: async () => { calls++; return analysis; } });
  await reloaded.resume(); await reloaded.idle();
  expect(calls).toBe(0); expect(await storage.getAnalysis(song.id)).toBeUndefined();
});
