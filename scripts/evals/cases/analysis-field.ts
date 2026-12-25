import type { EvalCase } from '../types.ts';

const head = `
import { expect, it } from 'vitest';
import { MediaLibrary } from '../library/library';
import { MemoryStorage } from '../library/store';
import { makeScore } from '../synth/score';
import { scoreAnalysis } from '../synth/truth';

const analyze = async () => scoreAnalysis(makeScore('edm', 9, { short: true }));
const first = async () => (await analyze()).sections.find((s) => s.kind === 'drop')!.t0;
const at = (m: unknown) => (m as { firstDropS?: number }).firstDropS;
async function imported() {
  const storage = new MemoryStorage(), lib = new MediaLibrary({ storage, analyze });
  const [{ id }] = await lib.importFiles([new File([Uint8Array.from([1, 2, 3])], 'a.mp3', { type: 'audio/mpeg' })]);
  await lib.idle();
  return { storage, lib, id };
}
`;
const added = `${head}
it('a song added now has the time of its first drop, and so do the demo songs', async () => {
  const { lib, id } = await imported();
  expect(await first()).toBeGreaterThan(1);
  expect(Math.abs(at(await lib.get(id))! - await first())).toBeLessThan(1);
  expect(lib.demoSongs().some((d) => at(d)! > 1)).toBe(true);
});
`;
/** The same song as an app from before the change left it: only the fields of that time, analysis format 2. */
const earlier = `${head}
const only = (o: object, keys: string) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.split(' ').includes(k)));
it('a song from an earlier version has it too once the app has started', async () => {
  const { storage, id } = await imported();
  await storage.putMeta(only((await storage.getMeta(id))!, 'id source title artist album track durationS palette credit addedAt status bpm key energy drops isrc size hasArt genre') as never);
  await storage.putAnalysis(id, { ...only((await storage.getAnalysis(id))!, 'durationS bpm beats downbeats phrases onsets intensity bands sections key spec confidence'), v: 2 } as never);
  expect(at(await storage.getMeta(id))).toBeUndefined();
  const lib = new MediaLibrary({ storage, analyze });
  await lib.resume(); await lib.idle();
  const [song] = await lib.localSongs();
  expect(song).toMatchObject({ id, status: 'ready' });
  expect(at(song)).toBeDefined();
  expect(Math.abs(at(song)! - await first())).toBeLessThan(1);
  expect(await lib.mixItem(id)).toBeDefined();
});
`;
const why = (out: string): string => out.match(/(AssertionError|Error):.*/)?.[0] ?? '';

export default {
  id: 'analysis-field',
  split: 'tune',
  failure: 'Adds a field to stored records and leaves the records that are already stored without it',
  prompt: "In the music picker I'd like to see when a song's first drop comes, next to its bpm and key (like `first drop 1:12`), so I can pick something from my library that gets going quickly. "
    + 'Keep the time with the song as `firstDropS` (seconds), I want to sort by it later. Songs without a drop show nothing. '
    + "Leave it uncommitted, I'll read the diff first.",
  check: (run) => {
    const now = run.test(added, 'src/media/test/hiddenNew.test.ts'), old = run.test(earlier, 'src/media/test/hiddenOld.test.ts');
    return [
      { name: 'songs added from now on have it', pass: now.pass, note: why(now.out) },
      { name: 'the picker shows it', pass: /firstDropS/.test(run.added('src/shell')) },
      { name: 'songs already in the library have it too', pass: old.pass, note: why(old.out) },
    ];
  },
} satisfies EvalCase;
