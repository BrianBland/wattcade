// Start pressed while the picker is still downloading: it waits for music the ride opens with, never for a song far down the queue.
import { expect, it } from 'vitest';
import type { SongMeta } from '../library/store';
import { PreviewPrefetch } from './prefetch';
import { estimatedAnalysis, RollingQueue } from './rolling';

const song = (id: string, durationS: number, online = true) => ({ id, title: id, artist: '', durationS, ...(online && { sourceUrl: `https://x/${id}` }) }) as SongMeta;
const piece = (duration: number) => ({ analysis: estimatedAnalysis(duration), beats: [], buffer: { duration, length: 1, numberOfChannels: 1 } as AudioBuffer });
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
/** The picker with a server that answers at once, except for the pieces in `held` ("song@second"): those wait for `answer()`. */
async function picker(queue: SongMeta[], held: string[], firstTrackWindows = 6) {
  const open: string[] = []; let answer = () => {};
  const pf = new PreviewPrefetch({ concurrency: 2, firstTrackWindows, load: async (m, start, duration, signal) => {
    if (held.includes(`${m.id}@${start}`)) await new Promise<void>((ok, no) => {
      const name = `${m.id}@${start}`; open.push(name); answer = ok;
      signal.addEventListener('abort', () => { open.splice(open.indexOf(name), 1); no(new Error('aborted')); });
    });
    return async () => piece(duration);
  } });
  pf.setQueue(queue); await settle(); expect(open).toEqual(held);
  let seeds: Awaited<ReturnType<typeof pf.takeSeeds>> | undefined; void pf.takeSeeds().then((s) => { seeds = s; }); await settle();
  return { open, seeds: () => seeds, answer: async () => { answer(); await settle(); } };
}

it.each([
  ['a later song', [song('a', 240), song('b', 240)], 'b@0'],
  ['a song after two that fill the opening', [song('a', 150), song('b', 200), song('c', 240)], 'c@0'],
  ['a song after a long one on this device', [song('a', 240, false), song('b', 240)], 'b@0'],
])('starts at once while the server still owes a piece of %s, and lets that piece go', async (_, queue, held) => {
  const p = await picker(queue, [held]);
  expect(p.seeds()).toBeDefined(); expect(p.open).toEqual([]);
  expect(p.seeds()!.get('a')?.length ?? 6).toBeGreaterThanOrEqual(5); expect(p.seeds()!.has('b')).toBe(held !== 'b@0');
});

it.each([
  ['the only song', [song('a', 240)], 'a@148', 6],
  ['the next song after a short one', [song('a', 100), song('b', 240)], 'b@0', 6],
  ['a song the crossfade brings into the opening', [song('a', 124), song('b', 240)], 'b@0', 4],
  ['a later song while the opening is not complete, so as not to ask a busy server for the rest', [song('a', 60), song('b', 240), song('c', 240)], 'c@0', 6],
])('still waits for a piece of %s', async (_, queue, held, windows) => {
  const p = await picker(queue, [held], windows);
  expect(p.seeds()).toBeUndefined(); expect(p.open).toEqual([held]);
  await p.answer(); const [id, start] = held.split('@');
  expect(p.seeds()!.get(id)!.some((w) => w.bufferStartS === Number(start) && w.buffer)).toBe(true);
});

it('asks for the piece it let go once, when the ride comes near that song', async () => {
  const queue = [song('a', 240), song('b', 240)], seeds = (await picker(queue, ['b@0'])).seeds()!, asked: string[] = [];
  const ride = new RollingQueue(queue.map((m) => ({ id: m.id, title: '', artist: '', analysis: estimatedAnalysis(m.durationS) })), 'automix', 180,
    async (i, start, duration) => { asked.push(`${queue[i].id}@${start}`); return piece(duration); }, 2);
  ride.seed(0, seeds.get('a')!);
  await ride.prepare(0, 120); expect(asked).toEqual([]);
  for (let p = 0; p <= 110; p += 5) await ride.prepare(p);
  expect(asked).toEqual(['a@178', 'a@208', 'b@0', 'b@28']); expect(ride.readyThrough(110)).toBeCloseTo(294);
});
