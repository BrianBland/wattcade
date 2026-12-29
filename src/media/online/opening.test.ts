import { expect, it, vi } from 'vitest';
import type { SongMeta } from '../library/store';
import { MixOpening } from './opening';

const song = (id: string, durationS = 1800) => ({ id, durationS, sourceUrl: `https://example.com/${id}` }) as SongMeta;
/** A media server that counts, and a decoder that empties what it is given, as the browser's does. `cuts`: seconds missing at the end. */
function setup() {
  const opening = new MixOpening(), asked: string[] = [], line = { cuts: 0, broken: false };
  const decode = async (data: ArrayBuffer) => {
    const [duration] = new Float32Array(structuredClone(data, { transfer: [data] })); if (!(duration > 0)) throw new Error('not audio');
    return { duration } as AudioBuffer;
  };
  const get = (s: SongMeta, startS: number, durationS = 32) => opening.piece(s, startS, durationS, decode, (d) => {
    asked.push(`${s.id}@${startS}`); return d(new Float32Array([line.broken ? -1 : durationS - line.cuts]).buffer);
  });
  return { opening, asked, line, get };
}

it('hands a piece out as often as it is needed, and downloads it once', async () => {
  const { opening, asked, get } = setup(), a = song('a'); opening.mix([a], 180);
  for (let i = 0; i < 4; i++) expect((await get(a, 28)).duration).toBe(32);
  expect(asked).toEqual(['a@28']);
});
it('keeps the first seconds of the mix, also where a short song ends inside them, and nothing after', async () => {
  const { opening, asked, get } = setup(), a = song('a', 100), b = song('b'), c = song('c'); opening.mix([a, b, c], 180);
  const pieces: Array<[SongMeta, number]> = [[a, 0], [a, 88], [b, 0], [b, 58], [b, 88], [b, 600], [c, 0]];
  for (const [s, t] of [...pieces, ...pieces]) await get(s, t);
  expect(asked.slice(pieces.length)).toEqual(['b@88', 'b@600', 'c@0']);
});
it('never keeps a piece that stops short or does not decode, so the next try downloads it', async () => {
  const { opening, asked, line, get } = setup(), a = song('a'); opening.mix([a], 180);
  line.broken = true; await expect(get(a, 0)).rejects.toThrow('not audio');
  line.broken = false; line.cuts = 10; expect((await get(a, 0)).duration).toBe(22);
  line.cuts = 0; expect((await get(a, 0)).duration).toBe(32); await get(a, 0);
  expect(asked).toHaveLength(3);
});
it('downloads again when the browser has lost what was kept', async () => {
  const { opening, asked, get } = setup(), a = song('a'); opening.mix([a], 180); await get(a, 0);
  const read = vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValueOnce(new DOMException('gone', 'NotReadableError'));
  expect((await get(a, 0)).duration).toBe(32); read.mockRestore(); await get(a, 0);
  expect(asked).toEqual(['a@0', 'a@0']);
});
it('forgets a mix once another takes its place, with what was still on its way for it', async () => {
  const { opening, asked, get } = setup(), a = song('a'), b = song('b'); opening.mix([a], 180); await get(a, 0);
  const late = get(a, 28); opening.mix([b], 180); await late; await get(b, 0);
  opening.mix([a, b], 180); await get(a, 0); await get(a, 28);
  opening.clear(); await get(a, 0);
  expect(asked).toEqual(['a@0', 'a@28', 'b@0', 'a@0', 'a@28', 'a@0']);
});
