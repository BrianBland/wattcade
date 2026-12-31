import type { RangeSource } from '../online/rolling';
import { progTime, type MixItem, type MixPlan, type PlanEntry } from '../mix/plan';
import type { SongAnalysis } from '../types';
import { cutSong, sameSound, type SongCut } from './cut';

/** From here on a song plays in pieces: decoded whole, half an hour takes a page about 2.8 GB at the start of a ride. A shorter one plays as ever. */
const LONG_S = 1800;
export const playsInPieces = (a: SongAnalysis): boolean => !!a.cut && a.durationS >= LONG_S;
/** A piece of a long song; its last one takes the rest. */
const PIECE_S = 60;
/** So far ahead a long song is decoded and handed to the audio clock: the page may be asleep that long. A song that starts, as ever. */
const AHEAD_S = 180, PRELOAD_S = 40;
/** A piece that can't be decoded is tried again after a second; after this many times its song is decoded whole. */
const TRIES = 3, AGAIN_MS = 1000;

type Window = ReturnType<RangeSource['windows']>[number];
interface Piece { e: PlanEntry; startS: number; endS: number; /** Program time. */ fromP: number; toP: number; long: boolean }
interface Song { bytes?: ArrayBuffer; cut?: SongCut; whole?: AudioBuffer; fails: number }

/**
 * Sound for a queue of the rider's own songs with a long one in it: the long one is decoded a minute at a time, or an hour of it would be 1.4 GB of raw
 * sound. The mix, its plan and every other song are as ever. The long song's file stays in memory, so nothing in the ride waits for the disk.
 */
export class SongPieces implements RangeSource {
  readonly aheadS = AHEAD_S;
  private pieces: Piece[]; private ready = new Map<Piece, Window>(); private songs = new Map<number, Song>();
  private gen = 0;
  constructor(private plan: MixPlan, items: readonly MixItem[], private ctx: Pick<BaseAudioContext, 'decodeAudioData' | 'sampleRate'>, private file: (id: string) => Promise<ArrayBuffer>) {
    this.pieces = plan.entries.flatMap((e) => {
      const { analysis } = items[e.index], { durationS } = analysis, long = playsInPieces(analysis), n = long ? Math.max(1, Math.floor(durationS / PIECE_S)) : 1;
      return Array.from({ length: n }, (_, i) => ({ startS: i * PIECE_S, endS: i < n - 1 ? (i + 1) * PIECE_S : durationS }))
        .map((s) => ({ ...s, e, long, fromP: Math.max(e.startP, progTime(e.segs, s.startS)), toP: Math.min(e.endP, progTime(e.segs, s.endS)) })).filter((s) => s.fromP < s.toP);
    }).sort((a, b) => a.fromP - b.fromP);
  }
  private at(p: number) { return this.pieces.filter((s) => s.fromP <= p && p < s.toP); }
  /** Decodes the next piece that is needed, if one is. Always in order: the player sets a song's volume from the first piece it gets. */
  async prepare(p: number): Promise<void> {
    const s = this.pieces.find((x) => p < x.toP && !this.ready.has(x)); if (!s || s.fromP >= p + (s.startS > 0 ? AHEAD_S : PRELOAD_S)) return;
    const gen = this.gen, song = this.songs.get(s.e.index) ?? { fails: 0 }; this.songs.set(s.e.index, song);
    try {
      const w = await this.decode(s, song);
      if (gen === this.gen) { this.ready.set(s, w); song.fails = 0; }
    } catch (e) { song.fails++; await new Promise((r) => setTimeout(r, AGAIN_MS)); throw e; }
  }
  private async decode(s: Piece, song: Song): Promise<Window> {
    const { startS, endS } = s, rate = this.ctx.sampleRate;
    if (s.long && !song.whole && song.fails < TRIES) {
      song.bytes ??= await this.file(s.e.id);
      song.cut ??= await this.trusted(song.bytes);
      if (song.cut) { const { data, fromS } = song.cut.piece(startS, endS, rate); return { startS, endS, bufferStartS: fromS, buffer: await this.ctx.decodeAudioData(data) }; }
    }
    if (!song.whole) { const bytes = song.bytes ?? await this.file(s.e.id); song.bytes = song.cut = undefined; song.whole = await this.ctx.decodeAudioData(bytes); }
    return { startS, endS, bufferStartS: 0, buffer: song.whole };
  }
  /** Its parts fitted together when the song was added. Do they still, at this player's rate? */
  private async trusted(bytes: ArrayBuffer): Promise<SongCut | undefined> {
    const cut = cutSong(new Uint8Array(bytes)), rate = this.ctx.sampleRate; if (!cut) return undefined;
    const second = (b: AudioBuffer, fromS: number) => { const at = Math.round((3 - fromS) * rate); return b.getChannelData(0).subarray(at, at + rate); };
    const { data, fromS } = cut.piece(3, 4, rate), [a, b] = await Promise.all([cut.opening(5), data].map((d) => this.ctx.decodeAudioData(d)));
    return sameSound(second(a, 0), second(b, fromS)) ? cut : undefined;
  }
  windows(e: PlanEntry): Window[] { return this.pieces.filter((s) => s.e === e && this.ready.has(s)).map((s) => this.ready.get(s)!); }
  /** The rider's own files don't run dry as a download may: with what sounds at `p` decoded, the music goes on, as ever. */
  readyThrough(p: number): number { return this.at(p).every((s) => this.ready.has(s)) ? this.plan.durationS : p; }
  /** The rider is at `p`: let go of what was played. */
  evict(p: number): void {
    for (const s of this.ready.keys()) if (s.toP < p - 2) this.ready.delete(s);
    for (const [i] of this.songs) if (this.plan.entries.find((e) => e.index === i)!.endP < p - 2) this.songs.delete(i);
  }
  cancel(): void { this.gen++; this.ready.clear(); this.songs.clear(); }
  dispose(): void { this.cancel(); }
  debug() { return { pieces: this.ready.size, piecesMB: Math.round([...new Set([...this.ready.values()].map((w) => w.buffer))].reduce((n, b) => n + b.length * b.numberOfChannels * 4, 0) / 1e6) }; }
}
