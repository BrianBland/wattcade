import { expect, it } from 'vitest';
import { access, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { extractRange, type RunExtractor } from './service';
import { readLookup, SavedLookups } from './savedLookups';

const page = (id = 'BaW_jenozKc') => `https://www.youtube.com/watch?v=${id}`;
const NOW = 1_800_000_000_000, HOUR = 3600000, SECRET = 'sig=SECRET';
const info = (over: object = {}) => JSON.stringify({ duration: 240, protocol: 'https', ext: 'webm', vcodec: 'none', is_live: false,
  url: `https://r1.example.com/play?expire=${NOW / 1000 + 6 * 3600}&${SECRET}`, http_headers: { 'User-Agent': 'UA', Accept: '*/*' }, ...over });

/** A server's worth of saved lookups with a pretend yt-dlp and ffmpeg. `ffmpeg` says how many seconds of audio come out, or fails. */
function rig(answer: (url: string, signal: AbortSignal) => string | Promise<string> = () => info()) {
  const r = { now: NOW, lookups: [] as string[], steps: [] as string[][], ytDlp: 0, dirs: new Set<string>(),
    ffmpeg: (args: string[]): number => Number(args[args.indexOf('-t') + 1]),
    piece: (startS = 0, durationS = 32, url = page(), signal?: AbortSignal, format?: 'flac') => extractRange(url, startS, durationS, run, signal, format, saved).then(String) };
  let seconds = 0;
  const saved = new SavedLookups(async (url, _ms, signal) => { r.lookups.push(url); return answer(url, signal); }, async (args) => {
    r.steps.push(args);
    const out = args.at(-1)!.replace('file:', ''); r.dirs.add(dirname(out));
    if (args.includes('-t')) { seconds = r.ffmpeg(args); await writeFile(out, 'download'); }
    else await writeFile(out, Buffer.alloc(Math.round(seconds * 44100) * 4, 'c'));
  }, () => r.now);
  const run: RunExtractor = async (args) => {
    r.ytDlp++; expect(args).toContain('--download-sections');
    const dir = dirname(args[args.indexOf('-o') + 1]); r.dirs.add(dir); await writeFile(join(dir, 'track.wav'), 'yt-dlp'); return '';
  };
  return r;
}
const cut = expect.stringMatching(/^c+$/);

it('looks a song up once for all its pieces, also when two are asked for at the same moment', async () => {
  const r = rig();
  expect(await Promise.all([r.piece(0), r.piece(28, 34)])).toEqual([cut, cut]);
  for (const start of [58, 88, 118, 148]) expect(await r.piece(start, 34)).toEqual(cut);
  expect(r.lookups).toEqual([page()]);
  await r.piece(0, 32, 'https://youtu.be/412AHrISlqg?t=9'); await r.piece(28, 34, page('412AHrISlqg'));
  expect(r.lookups).toEqual([page(), page('412AHrISlqg')]);
  expect(r.ytDlp).toBe(0);
  for (const dir of r.dirs) await expect(access(dir)).rejects.toThrow();
});

it('cuts with the two ffmpeg steps yt-dlp runs, on HTTPS only, and ends with the song', async () => {
  const r = rig(); await r.piece(28, 34); await r.piece(0, 32); await r.piece(210, 34);
  const [first, second] = r.steps.map((s) => s.map((a) => a.replace(/file:.*\//, '')));
  expect(first).toEqual(['-protocol_whitelist', 'https,tls,tcp', '-rw_timeout', '15000000', '-headers', 'User-Agent: UA\r\nAccept: */*\r\n',
    '-ss', '28', '-t', '34', '-i', JSON.parse(info()).url, '-f', 'webm', 'cut.webm']);
  expect(second).toEqual(['-i', 'cut.webm', '-vn', '-ar', '44100', '-ac', '2', 'cut.wav']);
  expect(r.steps[2]).not.toContain('-ss');
  expect(r.steps[4].slice(6, 10)).toEqual(['-ss', '210', '-t', '30']);
  expect(readLookup(info({ protocol: 'm3u8_native', ext: 'm4a' }), NOW)?.container).toBe('mp4');
  expect(readLookup(info({ ext: 'm4a' }), NOW)?.container).toBe('ipod');
});

it('packs FLAC from the WAV with yt-dlp\'s third step when the app asks for it, and leaves it to yt-dlp as FLAC', async () => {
  const r = rig(); expect(await r.piece(28, 34, page(), undefined, 'flac')).toEqual(cut);
  expect(r.steps[2].map((a) => a.replace(/file:.*\//, ''))).toEqual(['-i', 'cut.wav', '-map', '0', '-dn', '-ignore_unknown', '-sample_fmt', 's16', 'cut.flac']);
  expect(r.lookups).toHaveLength(1); expect(r.ytDlp).toBe(0);
});

it('asks for a long file in requests the source sends at full speed, and for a short one as yt-dlp does', async () => {
  const bound = async (over: object, startS: number) => {
    const r = rig(() => info({ downloader_options: { http_chunk_size: 10e6 }, ...over })); await r.piece(startS, 34);
    const at = r.steps[0].indexOf('-end_offset'); return at < 0 ? null : Number(r.steps[0][at + 1]);
  };
  const mix = { duration: 5000, filesize: 90e6 };
  expect(await bound(mix, 966)).toBe(18e6 + 5e6);
  expect(await bound(mix, 4966)).toBe(90e6);
  expect(await bound({ filesize: 4e6 }, 28)).toBeNull();
  expect(await bound({ ...mix, filesize: null }, 966)).toBeNull();
  expect(await bound({ ...mix, downloader_options: null }, 966)).toBeNull();
});

it('leaves a piece to yt-dlp once when a saved address dies, then looks the song up again', async () => {
  let n = 0, dead = '';
  const r = rig(() => info({ url: `https://a.example/${++n}?${SECRET}` })), good = r.ffmpeg;
  r.ffmpeg = (args) => { if (args[args.indexOf('-i') + 1] === dead) throw new Error(`403 for ${dead}`); return good(args); };
  await r.piece(0); dead = `https://a.example/1?${SECRET}`;
  expect(await r.piece(28, 34)).toBe('yt-dlp');
  expect(await r.piece(58, 34)).toEqual(cut);
  expect([r.lookups.length, r.ytDlp]).toEqual([2, 1]);
});

it('leaves a song it could never cut to yt-dlp for ten minutes, without looking it up for every piece', async () => {
  const r = rig(), good = r.ffmpeg; r.ffmpeg = () => { throw new Error('unknown format'); };
  for (const start of [0, 28, 58]) expect(await r.piece(start)).toBe('yt-dlp');
  expect([r.lookups.length, r.steps.length, r.ytDlp]).toEqual([1, 1, 3]);
  r.ffmpeg = good; r.now += HOUR / 6; expect(await r.piece(88)).toEqual(cut);
});

it('does not pass off a piece cut short by a lost connection as a whole one; only the end of a song may be a little early', async () => {
  const r = rig(), good = r.ffmpeg; await r.piece(0);
  r.ffmpeg = () => 11; expect(await r.piece(28, 34)).toBe('yt-dlp');
  r.ffmpeg = good; await r.piece(58, 34);
  r.ffmpeg = () => 28; expect(await r.piece(208, 34)).toEqual(cut);
});

it('trusts an address for well under its own expiry, or half an hour if it names none, and keeps a limited number', async () => {
  const good = (url: string) => (readLookup(info({ url }), NOW)!.goodUntil - NOW) / HOUR;
  expect(good(`https://a.example/x?expire=${NOW / 1000 + 6 * 3600}`)).toBe(4.5);
  expect(good(`https://a.example/x.m3u8?expires=${NOW / 1000 + 7200}&Policy=x`)).toBe(1.5);
  expect(good(`https://a.example/expire/${NOW / 1000 + 48 * 3600}/x`)).toBe(5);
  expect(good('https://a.example/x')).toBe(0.5);
  const r = rig(); await r.piece(); r.now += 4.4 * HOUR; await r.piece(); expect(r.lookups).toHaveLength(1);
  r.now += 0.2 * HOUR; await r.piece(); expect(r.lookups).toHaveLength(2);
  for (let i = 0; i < 200; i++) await r.piece(0, 32, page(`song${String(i).padStart(7, '0')}`));
  await r.piece(); expect(r.lookups).toHaveLength(203);
});

it('keeps the limits: live, protected, endless and overlong tracks and unusual sources stay with yt-dlp', async () => {
  for (const over of [{ is_live: true }, { has_drm: true }, { duration: null }, { duration: 43201 }, { ext: 'mp4' }, { vcodec: 'h264' }, { protocol: 'http_dash_segments' },
    { url: 'http://r1.example.com/play' }, { url: 'file:///etc/passwd' }, { cookies: 'a=b' }]) {
    const r = rig(() => info(over)); expect([await r.piece(0), await r.piece(28), r.steps, r.lookups.length]).toEqual(['yt-dlp', 'yt-dlp', [], 1]);
  }
  const r = rig(() => 'null'); expect(await r.piece()).toBe('yt-dlp');
  await expect(r.piece(0, 41)).rejects.toThrow('range'); await expect(r.piece(0, 32, 'https://localhost/a')).rejects.toThrow('supported');
  expect(r.lookups).toHaveLength(1);
});

it('reports a failed lookup in yt-dlp\'s own words, does not try twice, and asks again next time', async () => {
  let works = false;
  const r = rig(async () => { await new Promise((next) => setTimeout(next, 50)); if (!works) throw new Error('yt-dlp is missing.'); return info(); });
  for (const result of await Promise.allSettled([r.piece(0), r.piece(28)])) expect(result).toMatchObject({ reason: { message: 'yt-dlp is missing.' } });
  expect([r.lookups.length, r.ytDlp]).toEqual([1, 0]);
  works = true; expect(await r.piece(0)).toEqual(cut);
});

it('stops a lookup when the last browser waiting for it hangs up, not before', async () => {
  let done!: (json: string) => void, signal!: AbortSignal;
  const r = rig((_url, s) => { signal = s; return new Promise((resolve, reject) => { done = resolve; s.addEventListener('abort', () => reject(new Error('stopped'))); }); });
  const a = new AbortController(), b = new AbortController(), settled = (p: Promise<string>) => p.catch((e: Error) => e.message);
  const one = settled(r.piece(0, 32, page(), a.signal)), two = settled(r.piece(28, 34, page(), b.signal));
  await expect.poll(() => r.lookups.length).toBe(1); await new Promise((next) => setTimeout(next, 20));
  a.abort(); expect(await one).toBe('Extraction was cancelled.'); expect(signal.aborted).toBe(false);
  b.abort(); expect(await two).toBe('Extraction was cancelled.'); expect(signal.aborted).toBe(true);
  const three = r.piece(0); await expect.poll(() => r.lookups.length).toBe(2); done(info()); expect(await three).toEqual(cut);
  expect(r.ytDlp).toBe(0);
});

it('stops at a hang-up during the cut, without yt-dlp and without leaving files', async () => {
  const r = rig(), abort = new AbortController(); r.ffmpeg = () => { abort.abort(); throw new Error('killed'); };
  await expect(r.piece(0, 32, page(), abort.signal)).rejects.toThrow('Extraction was cancelled.');
  expect(r.ytDlp).toBe(0); for (const dir of r.dirs) await expect(access(dir)).rejects.toThrow();
});
