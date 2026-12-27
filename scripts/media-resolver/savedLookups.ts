import { spawn } from 'node:child_process';
import { rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { MAX_STREAM_DURATION_S } from '../../src/media/online/limits';

/**
 * One yt-dlp lookup per song, shared by all its pieces. Looking a song up takes seconds and always arrives at the same
 * audio address; cutting a piece from that address takes a fraction of one. The pieces are cut with the same two ffmpeg
 * steps yt-dlp runs, so they are the same files byte for byte. Whatever goes wrong here is left to yt-dlp (`cut` says false).
 * Addresses are signed: they come from yt-dlp only, stay in memory, and never reach a log or an error text.
 */
interface Source {
  address: string; headers: string; ext: string; container: string; durationS: number; readyAt: number; goodUntil: number;
  /** Size of the audio file, and the most bytes the source sends at full speed for one request (YouTube: 10 MB). */
  bytes: number; maxRequest: number;
}
interface Song { ready: Promise<void>; stop: AbortController; waiting: number; source: Source | null; until: number; worked: boolean }
/** Asks yt-dlp for the song's best audio format, as JSON. */
type Lookup = (url: string, timeoutMs: number, signal: AbortSignal) => Promise<string>;
type RunFfmpeg = (args: string[], timeoutMs: number, signal?: AbortSignal) => Promise<void>;

const MAX_SONGS = 200, MINUTE = 60000;
/** How long an address is trusted that names no expiry, and at most. */
const UNKNOWN_EXPIRY = 30 * MINUTE, MAX_AGE = 300 * MINUTE;
/** How long a song that can't be cut this way is left to yt-dlp. */
const LEAVE_IT = 10 * MINUTE;
const BYTES_PER_S = 44100 * 4;
/** yt-dlp's file format for each audio extension it downloads over plain HTTPS. */
const CONTAINERS: Record<string, string> = { webm: 'webm', m4a: 'ipod', mp3: 'mp3' };

/** What a lookup says about the song's audio, or null if yt-dlp has to handle this song itself. */
export function readLookup(json: string, now: number): Source | null {
  let t: any;
  try { t = JSON.parse(json); } catch { return null; }
  // The same conditions as `--match-filters` in service.ts: yt-dlp prints a song it would refuse to download.
  if (!(t?.duration > 0 && t.duration <= MAX_STREAM_DURATION_S) || t.is_live || t.has_drm) return null;
  const container = String(t.protocol).startsWith('m3u8') ? 'mp4' : t.protocol === 'https' ? CONTAINERS[t.ext] : undefined;
  if (!container || !/^\w{2,5}$/.test(t.ext) || t.vcodec !== 'none' || t.cookies || !String(t.url).startsWith('https://')) return null;
  const expiresIn = Number(/[?&/]expires?[=/](\d{10})\b/i.exec(t.url)?.[1]) * 1000 - now;
  return { address: t.url, headers: Object.entries(t.http_headers ?? {}).map(([k, v]) => `${k}: ${v}\r\n`).join(''), ext: t.ext, container,
    durationS: t.duration, bytes: Number(t.filesize) || 0, maxRequest: Number(t.downloader_options?.http_chunk_size) || Infinity, readyAt: (Number(t.available_at) || 0) * 1000,
    goodUntil: now + (Number.isNaN(expiresIn) ? UNKNOWN_EXPIRY : Math.min(MAX_AGE, expiresIn * 0.75)) };
}

/** Its output is thrown away: ffmpeg prints the addresses it opens. Settles once the process is gone, so its files can go too. */
const runFfmpeg: RunFfmpeg = (args, timeout, signal) => new Promise((resolve, reject) => {
  const failed = () => reject(new Error('ffmpeg could not cut this piece.'));
  const child = spawn('ffmpeg', ['-nostdin', ...args], { stdio: 'ignore', timeout, signal, killSignal: 'SIGKILL' });
  child.on('error', () => { if (child.pid === undefined) failed(); });
  child.on('close', (code) => { if (code === 0) resolve(); else failed(); });
});

const cancelled = () => new Error('Extraction was cancelled.');
/** `work`, but a request whose browser hung up stops waiting for it. */
function unlessCancelled(work: Promise<void>, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(cancelled());
    if (signal?.aborted) stop();
    signal?.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal?.removeEventListener('abort', stop));
  });
}

export class SavedLookups {
  private songs = new Map<string, Song>();
  constructor(private lookup: Lookup, private ffmpeg: RunFfmpeg = runFfmpeg, private now: () => number = Date.now) {}

  /**
   * Writes the piece to `dir`/track.wav, or says false: then yt-dlp has to. `url` is a checked track page, `left` the time
   * the whole request still has. Fails only as yt-dlp would have: a lookup that fails, or a request that was cancelled.
   */
  async cut(url: string, startS: number, durationS: number, dir: string, left: () => number, signal?: AbortSignal): Promise<boolean> {
    const song = await this.find(url, left, signal), s = song.source;
    if (!s) return false;
    const endS = Math.min(startS + durationS, s.durationS), lengthS = endS - startS;
    if (lengthS <= 0) return false;
    const download = join(dir, `cut.${s.ext}`), wav = join(dir, 'cut.wav');
    try {
      const wait = s.readyAt - this.now();
      if (wait > 0) await sleep(Math.min(wait, left()), undefined, { signal });
      // ffmpeg asks for everything up to the end of the file. In a long mix that is more than the source sends at full speed: it
      // then sends about twice as fast as the music plays, 25 s for one piece. So stop half a request past where the piece should end.
      const bound = s.bytes > s.maxRequest ? ['-end_offset', String(Math.min(s.bytes, Math.round(s.bytes * endS / s.durationS + s.maxRequest / 2)))] : [];
      // No `-c copy`: yt-dlp's `--force-keyframes-at-cuts` encodes the piece again at this point, and so does this.
      await this.ffmpeg(['-protocol_whitelist', 'https,tls,tcp', '-rw_timeout', '15000000', ...bound, ...(s.headers ? ['-headers', s.headers] : []),
        ...(startS ? ['-ss', String(startS)] : []), '-t', String(lengthS), '-i', s.address, '-f', s.container, `file:${download}`], left(), signal);
      await this.ffmpeg(['-i', `file:${download}`, '-vn', '-ar', '44100', '-ac', '2', `file:${wav}`], left(), signal);
      // A connection lost halfway (or a bound that was too early) leaves a short file, not an error. Only the end of a song may come a little early.
      const slackS = endS > s.durationS - 5 ? 5 : 0.5;
      if ((await stat(wav)).size < (lengthS - slackS) * BYTES_PER_S) throw new Error('The piece is too short.');
      await rename(wav, join(dir, 'track.wav'));
      song.worked = true;
      return true;
    } catch {
      if (signal?.aborted) throw cancelled();
      if (this.songs.get(url) === song) {
        // An address that used to work has died: look the song up again next time. One that never worked: leave it be.
        if (song.worked) this.songs.delete(url);
        else { song.source = null; song.until = this.now() + LEAVE_IT; }
      }
      return false;
    }
  }

  /** The song's saved lookup, the one already on its way, or a new one. It is stopped once nobody waits for it any more. */
  private async find(url: string, left: () => number, signal?: AbortSignal): Promise<Song> {
    let song = this.songs.get(url);
    if (!song || song.until <= this.now()) song = this.start(url, left());
    song.waiting++;
    try { await unlessCancelled(song.ready, signal); return song; }
    finally {
      if (--song.waiting === 0 && song.until === Infinity) { song.stop.abort(); this.drop(url, song); }
    }
  }

  /** A lookup somebody else made (to show the song behind a pasted link) saves the first piece its own. If its address has died by then, the next piece looks the song up afresh. */
  keep(url: string, json: string): void {
    const source = readLookup(json, this.now()), known = this.songs.get(url);
    if (source && !(known && known.until > this.now())) this.put(url, { ready: Promise.resolve(), stop: new AbortController(), waiting: 0, source, until: source.goodUntil, worked: true });
  }

  private start(url: string, timeoutMs: number): Song {
    const stop = new AbortController();
    const song: Song = { stop, waiting: 0, source: null, until: Infinity, worked: false,
      ready: this.lookup(url, timeoutMs, stop.signal).then((json) => {
        song.source = readLookup(json, this.now());
        song.until = song.source?.goodUntil ?? this.now() + LEAVE_IT;
      }) };
    song.ready.catch(() => this.drop(url, song));
    this.put(url, song);
    return song;
  }

  private put(url: string, song: Song): void {
    this.songs.delete(url);
    if (this.songs.size >= MAX_SONGS) this.songs.delete(this.songs.keys().next().value!);
    this.songs.set(url, song);
  }

  private drop(url: string, song: Song): void { if (this.songs.get(url) === song) this.songs.delete(url); }
}
