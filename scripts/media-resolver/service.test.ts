import { describe, expect, it } from 'vitest';
import { writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { extractRange, mapTrack, search, trackUrl, type RunExtractor } from './service';

const id = 'BaW_jenozKc';
describe('audio resolver', () => {
  it('normalizes supported track URLs and rejects other destinations/playlists', () => {
    expect(trackUrl(`https://youtu.be/${id}?t=5`).url).toBe(`https://www.youtube.com/watch?v=${id}`);
    expect(trackUrl('https://soundcloud.com/artist/song?in=album').url).toBe('https://soundcloud.com/artist/song');
    for (const url of ['http://youtube.com/watch?v=' + id, 'https://youtube.com.evil.test/watch?v=' + id,
      'https://localhost/audio', 'https://youtube.com/playlist?list=abc', 'https://soundcloud.com/a/sets',
      'https://user:pass@soundcloud.com/a/b', 'https://soundcloud.com:8080/a/b']) expect(() => trackUrl(url)).toThrow();
  });
  it('filters live/DRM/long/malformed results and safely passes searches as one argument', async () => {
    const t = { id, title: 'A song', uploader: 'Artist', duration: 120 };
    expect(mapTrack(t, 'youtube')).toMatchObject({ id: `youtube:${id}`, artist: 'Artist' });
    for (const over of [{ is_live: true }, { has_drm: true }, { duration: 43201 }, { duration: null }, { id: 'bad' }])
      expect(mapTrack({ ...t, ...over }, 'youtube')).toBeNull();
    const calls: string[][] = [];
    const run: RunExtractor = async (args) => { calls.push(args); return JSON.stringify({ entries: [t, { ...t, is_live: true }] }); };
    expect(await search('youtube', 'song; $(echo nope)', run)).toHaveLength(1);
    expect(calls[0].at(-1)).toBe('ytsearch10:song; $(echo nope)');
    expect(calls[0].at(-2)).toBe('--');
    await expect(search('soundcloud', `https://youtu.be/${id}`, run)).rejects.toThrow('matching');
  });
});

it('extracts bounded exact audio windows and cleans up after range failures', async () => {
  let dir = '';
  const run: RunExtractor = async (args) => {
    dir = dirname(args[args.indexOf('-o') + 1]);
    expect(args[args.indexOf('--download-sections') + 1]).toBe('*28-62');
    expect(args).toContain('--force-keyframes-at-cuts');
    expect(args[args.indexOf('--audio-format') + 1]).toBe('wav');
    expect(args).not.toContain('--recode-video');
    await writeFile(join(dir, 'track.wav'), Buffer.from('WAV')); return '';
  };
  expect((await extractRange(`https://youtu.be/${id}`, 28, 34, run)).toString()).toBe('WAV');
  await expect(access(dir)).rejects.toThrow();
  for (const [start, duration] of [[-1, 30], [0, 41], [0, 0], [43200, 30], [NaN, 1]]) await expect(extractRange(`https://youtu.be/${id}`, start, duration, run)).rejects.toThrow('range');
  await expect(extractRange(`https://youtu.be/${id}`, 28, 34, async (args) => { dir = dirname(args[args.indexOf('-o') + 1]); throw new Error('timeout'); })).rejects.toThrow('timeout');
  await expect(access(dir)).rejects.toThrow();
});

it('packs the same 44.1 kHz stereo WAV into 16-bit FLAC when asked, and never passes one format off as the other', async () => {
  const argsFor = async (format?: 'flac') => {
    let args: string[] = [];
    await extractRange(`https://youtu.be/${id}`, 28, 34, async (a) => { args = a; await writeFile(join(dirname(a[a.indexOf('-o') + 1]), `track.${format ?? 'wav'}`), 'audio'); return ''; }, undefined, format);
    return args.filter((_, i) => args[i - 1] !== '-o');
  };
  const wav = await argsFor(), flac = await argsFor('flac');
  expect(wav).toContain('ExtractAudio+ffmpeg_o:-ar 44100 -ac 2');
  const at = flac.indexOf('--recode-video');
  expect(flac.slice(at, at + 4)).toEqual(['--recode-video', 'flac', '--postprocessor-args', 'VideoConvertor+ffmpeg_o:-sample_fmt s16']);
  expect([...flac.slice(0, at), ...flac.slice(at + 4)]).toEqual(wav);
  const onlyWav: RunExtractor = async (a) => { await writeFile(join(dirname(a[a.indexOf('-o') + 1]), 'track.wav'), 'WAV'); return ''; };
  await expect(extractRange(`https://youtu.be/${id}`, 28, 34, onlyWav, undefined, 'flac')).rejects.toThrow('did not produce');
});

it('explains why a direct long mixtape or a search with only filtered results cannot be queued', async () => {
  const mix = { id: '412AHrISlqg', title: 'Lane 8 Fall mixtape', duration: 4 * 3600 };
  expect(await search('youtube', `https://www.youtube.com/watch?v=${mix.id}`, async () => JSON.stringify(mix))).toMatchObject([{ durationS: 14400 }]);
  const long = { ...mix, duration: 13 * 3600 };
  await expect(search('youtube', `https://www.youtube.com/watch?v=${long.id}`, async () => JSON.stringify(long))).rejects.toThrow('780 minutes');
  await expect(search('youtube', 'mixtape', async () => JSON.stringify({ entries: [long, { ...long, id, duration: null }] }))).rejects.toThrow('12-hour limit');
  await expect(search('soundcloud', 'song', async () => JSON.stringify({ entries: [{ id: '123', title: 'Song', webpage_url: 'https://soundcloud.com/artist/song', duration: null }] }))).rejects.toThrow('usable track duration');
});
it('distinguishes genuinely empty searches and keeps valid songs when other results are filtered', async () => {
  expect(await search('youtube', 'unknown', async () => JSON.stringify({ entries: [] }))).toEqual([]);
  const t = { id, title: 'Song', duration: 120 };
  expect(await search('youtube', 'song', async () => JSON.stringify({ entries: [null, t, { ...t, duration: 43201 }] }))).toHaveLength(1);
  await expect(search('youtube', 'song', async () => JSON.stringify({ entries: {} }))).rejects.toThrow('invalid search response');
  await expect(search('youtube', `https://youtu.be/${id}`, async () => JSON.stringify({ ...t, is_live: true }))).rejects.toThrow('live or upcoming');
});

it('extracts late windows in a four-hour mix without rejecting the full source file size', async () => {
  const run: RunExtractor = async (args) => {
    expect(args[args.indexOf('--download-sections') + 1]).toBe('*14368-14400');
    expect(args).not.toContain('--max-filesize');
    expect(args[args.indexOf('--match-filters') + 1]).toContain('43200');
    await writeFile(join(dirname(args[args.indexOf('-o') + 1]), 'track.wav'), Buffer.from('late WAV')); return '';
  };
  expect((await extractRange(`https://youtu.be/${id}`, 14368, 32, run)).toString()).toBe('late WAV');
});

it('passes range cancellation through to the extractor and cleans its temporary directory', async () => {
  const abort = new AbortController(); let dir = '';
  const task = extractRange(`https://youtu.be/${id}`, 0, 32, async (args, _timeout, signal) => {
    dir = dirname(args[args.indexOf('-o') + 1]); expect(signal).toBe(abort.signal);
    abort.abort(); signal!.throwIfAborted(); return '';
  }, abort.signal);
  await expect(task).rejects.toThrow(); await expect(access(dir)).rejects.toThrow();
});
