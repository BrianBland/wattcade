import { expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { extractRange, search, type Provider } from './service';
import { SavedLookups } from './savedLookups';

// A pasted link is looked up to show the song. The first piece uses that lookup instead of making the same one again.
const NOW = 1_800_000_000_000, HOUR = 3600000, page = 'https://www.youtube.com/watch?v=BaW_jenozKc';
const info = (over: object = {}) => ({ id: 'BaW_jenozKc', title: 'Song', duration: 240, protocol: 'https', ext: 'webm', vcodec: 'none', is_live: false, url: `https://a.example/pasted?expire=${NOW / 1000 + 6 * 3600}`, ...over });
/** Saved lookups with a pretend yt-dlp and ffmpeg. `from`: the address each piece was cut from, or 'yt-dlp'. */
function rig() {
  const r = { now: NOW, lookups: 0, dead: false, from: [] as string[], asked: [] as string[][],
    paste: (over: object = {}, url = 'https://youtu.be/BaW_jenozKc?t=9', provider: Provider = 'youtube') => search(provider, url, async (args) => { r.asked.push(args); return JSON.stringify(info(over)); }, saved),
    find: () => search('youtube', 'song', async () => JSON.stringify({ entries: [info()] }), saved),
    piece: (startS = 0, url = page) => extractRange(url, startS, 32, async (args) => { r.from.push('yt-dlp'); await writeFile(join(dirname(args[args.indexOf('-o') + 1]), 'track.wav'), 'x'); return ''; }, undefined, saved) };
  const saved = new SavedLookups(async () => { r.lookups++; return JSON.stringify(info({ url: `https://a.example/own${r.lookups}` })); }, async (args) => {
    if (args.includes('-t')) { if (r.dead) throw new Error('403'); r.from.push(args[args.indexOf('-i') + 1].slice(18).split('?')[0]); }
    await writeFile(args.at(-1)!.replace('file:', ''), Buffer.alloc(32 * 44100 * 4));
  }, () => r.now);
  return r;
}

it('plays a pasted link without looking it up a second time', async () => {
  const r = rig(); expect(await r.paste()).toMatchObject([{ pageUrl: page, durationS: 240 }]);
  for (const start of [0, 28, 58]) await r.piece(start);
  expect(r.from).toEqual(['pasted', 'pasted', 'pasted']); expect(r.lookups).toBe(0);
  expect(r.asked[0].slice(-6)).toEqual(['-f', 'bestaudio/best', '--dump-single-json', '--skip-download', '--', page]); // the format the pieces are cut from
  await r.paste({ url: 'https://a.example/cloud', webpage_url: 'https://soundcloud.com/a/b', protocol: 'm3u8_native', ext: 'm4a' }, 'https://soundcloud.com/a/b?in=x', 'soundcloud');
  await r.piece(0, 'https://soundcloud.com/a/b'); expect(r.from.at(-1)).toBe('cloud'); expect(r.lookups).toBe(0);
});
it('does not use it past the expiry of its address, nor instead of a lookup that is still good', async () => {
  const r = rig(); await r.paste(); r.now += 4.4 * HOUR; await r.piece(); expect(r.lookups).toBe(0);
  r.now += 0.2 * HOUR; await r.piece(); await r.paste(); await r.piece(28);
  expect(r.from).toEqual(['pasted', 'own1', 'own1']);
});
it('an address that has died by the first piece: that piece goes to yt-dlp, the next ones to a new lookup', async () => {
  const r = rig(); await r.paste(); r.dead = true; await r.piece(); r.dead = false; await r.piece(28); await r.piece(58);
  expect(r.from).toEqual(['yt-dlp', 'own1', 'own1']);
});
it('keeps nothing from a text search, a refused link or a song yt-dlp has to handle', async () => {
  const r = rig(); await r.find(); await expect(r.paste({ is_live: true })).rejects.toThrow('live'); await r.paste({ ext: 'mp4' });
  await r.piece(); expect(r.from).toEqual(['own1']);
});
