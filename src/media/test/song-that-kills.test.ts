// @vitest-environment jsdom
// A song whose reading takes the page down must not do so at every visit. A rider who closes, reloads or leaves the app is not the song's fault.
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryStorage, type MediaStorage } from '../library/store';
import { makeScore } from '../synth/score';
import { scoreAnalysis } from '../synth/truth';

const RESULT = scoreAnalysis(makeScore('edm', 9, { short: true })), STOPPED = 'The app stopped twice while it was reading this song.';
const settle = async () => { for (let i = 0; i < 60; i++) await new Promise((r) => setTimeout(r, 0)); };
let visible = 'visible', storage: MediaStorage;
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visible });
const look = (v: 'visible' | 'hidden') => { visible = v; document.dispatchEvent(new Event('visibilitychange')); };
const close = () => { window.dispatchEvent(new Event('pagehide')); look('hidden'); };

/** One visit to the app: a fresh page on the same storage. Reading a song named "long…" never ends (the test then ends the visit, as a crash or by closing). */
async function visit(add: string[] = [], samePage = false) {
  if (!samePage) vi.resetModules(); visible = 'visible';
  const { MediaLibrary } = await import('../library/library'), read: string[] = [];
  const lib = new MediaLibrary({ storage, analyze: async (blob) => { const name = await blob.text(); read.push(name); if (name.startsWith('long')) await new Promise(() => {}); if (name === 'broken') throw new Error('no sound in it'); return RESULT; } });
  await lib.resume(); if (add.length) await lib.importFiles(add.map((n) => new File([n], `${n}.mp3`))); await settle();
  const song = async (title: string) => (await lib.localSongs()).find((m) => m.title === title)!;
  return { lib, read, song };
}
beforeEach(() => { close(); localStorage.clear(); storage = new MemoryStorage(); });

it('reads a song that took the page down once more, after all others, and gives it up when it does so again', async () => {
  const one = await visit(['a', 'long', 'b', 'c']); expect(one.read).toEqual(['a', 'long']); // the page dies here
  const two = await visit(); expect(two.read).toEqual(['b', 'c', 'long']); // and here
  const three = await visit(); expect(three.read).toEqual([]);
  expect(await three.song('long')).toMatchObject({ status: 'error', error: STOPPED });
  for (const t of ['a', 'b', 'c']) expect((await three.song(t)).status).toBe('ready');
  expect((await visit()).read).toEqual([]);
});

it('does not count a rider who closes or reloads the app, however often', async () => {
  await visit(['long', 'b']);
  for (let i = 0; i < 4; i++) { close(); expect((await visit()).read).toEqual(['long']); } // still first, as today
  expect(await (await visit()).song('long')).toMatchObject({ status: 'analyzing' });
});

it('does not count an app that is ended in the background, but does once the rider is back', async () => {
  await visit(['long', 'b']); look('hidden');
  expect((await visit()).read).toEqual(['long']); look('hidden'); look('visible'); // back again, then the page dies
  expect((await visit()).read).toEqual(['b', 'long']);
});

it('begins no count for a song that is first read in the background', async () => {
  const v = await visit(); look('hidden'); await v.lib.importFiles([new File(['long'], 'long.mp3'), new File(['b'], 'b.mp3')]); await settle();
  expect(v.read).toEqual(['long']); expect((await visit()).read).toEqual(['long']);
});

it('reads a song that was given up when the rider asks for it, and gives it up at once when the page dies again', async () => {
  await visit(['long', 'b']); await visit(); const v = await visit();
  const { id } = await v.song('long'); v.lib.retry(id); await settle(); expect(v.read).toEqual(['long']);
  expect(await (await visit()).song('long')).toMatchObject({ status: 'error', error: STOPPED });
});

it('starts the count anew once a song has been read', async () => {
  await visit(['long']); expect(await (await visit()).song('long')).toMatchObject({ crashes: 1 }); close();
  const { id } = (await storage.listMeta())[0]; await storage.putBlob(`audio:${id}`, new Blob(['short now']));
  const v = await visit(); expect((await v.song('long')).status).toBe('ready'); expect((await v.song('long')).crashes).toBeUndefined();
});

it('blames no song when the page dies after a song was read or could not be', async () => {
  await visit(['a', 'broken']);
  const v = await visit(['long']); expect(v.read).toEqual(['long']);
  expect(await v.song('broken')).toMatchObject({ status: 'error', error: 'no sound in it' }); expect((await v.song('a')).crashes).toBeUndefined();
});

it('blames no song when the library is opened twice in one page', async () => {
  await visit(['long', 'b']); expect((await visit([], true)).read).toEqual(['long']); // still first, not a second chance after the others
});
