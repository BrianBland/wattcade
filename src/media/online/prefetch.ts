import { measureMediaSync, type MediaTimings } from './timing';
import { orderedPipeline } from './ordered';
import { STREAM_RESUME_LEAD_S } from './buffer';
import { CROSSFADE_S } from '../mix/plan';
import type { SongMeta } from '../library/store';
import type { SongAnalysis } from '../types';
import { CHUNK_S, CONTEXT_S, estimatedAnalysis, mergeWindow, type SeedWindow } from './rolling';

/**
 * Picker-time preview analysis for queued streamed songs (memory only; never persisted). At Start, `seeds()` hands the
 * per-window analysis and bounded decoded audio to the ride's RollingQueue.
 * At most two fetches at a time, with analysis committed in order; the first queued streamed track gets `firstTrackWindows`, the rest one window each.
 */
type PreviewState = 'waiting' | 'loading' | 'partial' | 'complete' | 'busy' | 'error';
export interface PartialPreview {
  id: string; durationS: number; state: PreviewState;
  /** Contiguous analyzed span from 0 s. */
  coveredS: number;
  /** Merged analysis; only [0, coveredS) is real. confidence stays 'metadata'. */
  analysis: SongAnalysis;
  windows: SeedWindow[];
  error?: string;
}
/**
 * Fetch `durationS` seconds of the song from `startS`, then (in order, with the tempo so far) analyze them; times in the
 * result are relative to `startS`, in the ride's own window format.
 */
type PreviewLoader = (song: SongMeta, startS: number, durationS: number, signal: AbortSignal) =>
  Promise<(hint?: { bpm: number }) => Promise<Pick<SeedWindow, 'analysis' | 'beats' | 'buffer'>>>;

const isBusyError = (e: unknown) => (e as { status?: number })?.status === 429 || /busy/i.test(e instanceof Error ? e.message : String(e));

export interface PrefetchOptions {
  load: PreviewLoader;
  timings?: MediaTimings;
  concurrency?: 1 | 2;
  onChange?: () => void;
  firstTrackWindows?: number;
  maxAudioBytes?: number;
  retryMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (h: unknown) => void;
}

export class PreviewPrefetch {
  private queue: readonly SongMeta[] = [];
  private songs: SongMeta[] = [];
  private previews = new Map<string, PartialPreview>();
  private paused = false; private closed = false; private handingOff = false;
  private running: { id: string; endS: number; controller: AbortController } | null = null;
  private pending: Promise<void> | null = null;
  private retry: unknown = null;
  private readonly firstN: number; private readonly retryMs: number;
  private readonly setT: NonNullable<PrefetchOptions['setTimer']>; private readonly clearT: NonNullable<PrefetchOptions['clearTimer']>;
  constructor(private o: PrefetchOptions) {
    this.firstN = Math.max(1, o.firstTrackWindows ?? 3); this.retryMs = o.retryMs ?? 4000;
    this.setT = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms)); this.clearT = o.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }
  get(id: string): PartialPreview | undefined { return this.previews.get(id); }
  /** Windows per song id, in song order. */
  seeds(): Map<string, SeedWindow[]> {
    return new Map([...this.previews].filter(([, p]) => p.windows.length).map(([id, p]) => [id, p.windows]));
  }
  /**
   * Stop scheduling and transfer the in-flight window too, rather than aborting and downloading it again. Unless the ride can
   * start without it: then it is let go, and the ride asks for it in its turn, as for every other window of that song.
   */
  async takeSeeds(): Promise<Map<string, SeedWindow[]>> {
    this.handingOff = true;
    if (!this.canSpare()) await this.pending;
    const seeds = this.seeds();
    this.cancel();
    return seeds;
  }
  /** The ride has what it needs to start, and the window in flight belongs to a song beyond the whole buffer it keeps while riding. */
  private canSpare(): boolean {
    let at = 0; // the earliest this song can start in the mix
    for (const m of this.queue) {
      if (at >= this.firstN * CHUNK_S) return true;
      if (m.id === this.running?.id) return false;
      const p = this.previews.get(m.id); // none: a song on this device
      if (p && p.coveredS < Math.min(m.durationS, STREAM_RESUME_LEAD_S - at)) return false;
      at += Math.max(0, m.durationS - CROSSFADE_S);
    }
    return false;
  }
  /** Progress of the active preparation batch, including windows already committed for this song. */
  progress(): { readyS: number; targetS: number } | null {
    if (!this.running) return null;
    return { readyS: this.previews.get(this.running.id)?.coveredS ?? 0, targetS: this.running.endS };
  }

  /** The current queue (in order). Only streamed songs (with sourceUrl) are prefetched; removed songs are dropped from memory. */
  setQueue(queue: readonly SongMeta[]) {
    if (this.closed) return;
    const seen = new Set<string>(); this.queue = queue;
    this.songs = queue.filter((m) => !!m.sourceUrl && m.durationS > 0 && !seen.has(m.id) && !!seen.add(m.id));
    for (const id of [...this.previews.keys()]) if (!seen.has(id)) this.previews.delete(id);
    if (this.running && !seen.has(this.running.id)) this.abortRunning();
    for (const m of this.songs) if (!this.previews.has(m.id)) this.previews.set(m.id, {
      id: m.id, durationS: m.durationS, state: 'waiting', coveredS: 0, analysis: estimatedAnalysis(m.durationS), windows: [] });
    this.changed(); this.pump();
  }
  /** Pause while a search runs (the resolver allows two jobs). Resuming continues where it left off. */
  pause(on: boolean) { if (this.closed) return; this.paused = on; if (on) this.abortRunning(); else this.pump(); }
  /** Start pressed / picker closed: stop everything and free memory. */
  cancel() { this.closed = true; this.abortRunning(); if (this.retry) { this.clearT(this.retry); this.retry = null; } this.previews.clear(); }

  private abortRunning() {
    if (!this.running) return;
    const p = this.previews.get(this.running.id);
    if (p && p.state === 'loading') p.state = p.coveredS > 0 ? 'partial' : 'waiting';
    this.running.controller.abort(); this.running = null; this.changed();
  }
  private changed() { this.o.onChange?.(); }
  private wantWindows(i: number, m: SongMeta) { return Math.min(Math.ceil(m.durationS / CHUNK_S - 1e-6), i === 0 ? this.firstN : 1); }
  /** Next (song, window) to fetch, in queue order: the first track's opening buffer, then one window per later track. */
  private next(): { song: SongMeta; index: number } | null {
    for (const [i, song] of this.songs.entries()) {
      const p = this.previews.get(song.id)!;
      if (p.state !== 'error' && p.windows.length < this.wantWindows(i, song)) return { song, index: p.windows.length };
    }
    return null;
  }
  private pump() {
    if (this.closed || this.handingOff || this.paused || this.running || this.retry) return;
    const job = this.next(); if (!job) return;
    const { song, index } = job, p = this.previews.get(song.id)!;
    const songIndex = this.songs.findIndex(m => m.id === song.id);
    const count = this.wantWindows(songIndex, song) - index;
    const batch = Array.from({ length: count }, (_, i) => {
      const start = (index + i) * CHUNK_S, end = Math.min(song.durationS, start + CHUNK_S);
      const bufferStart = Math.max(0, start - CONTEXT_S), bufferEnd = Math.min(song.durationS, end + CONTEXT_S);
      return { start, end, bufferStart, bufferEnd };
    });
    const controller = new AbortController(); this.running = { id: song.id, endS: p.coveredS, controller };
    p.state = 'loading'; p.error = undefined; this.changed();
    const hint = () => p.analysis.bpm > 0 ? { bpm: p.analysis.bpm } : undefined;
    let cursor = 0;
    this.pending = orderedPipeline({
      concurrency: this.o.concurrency ?? 1, signal: controller.signal,
      canSchedule: () => !this.handingOff && !this.paused && !this.closed,
      next: () => {
        const w = batch[cursor++];
        if (w && this.running?.controller === controller) this.running.endS = w.end;
        return w ?? null;
      },
      load: w => this.o.load(song, w.bufferStart, w.bufferEnd - w.bufferStart, controller.signal),
      consume: async ({ start, end, bufferStart }, loaded) => {
        if (this.running?.controller !== controller || this.previews.get(song.id) !== p) return;
        const { analysis, beats, buffer } = await loaded(hint());
        if (this.running?.controller !== controller || this.previews.get(song.id) !== p) return;
        measureMediaSync(this.o.timings, 'commit', () => mergeWindow(p.analysis, analysis, bufferStart, start, end, beats));
        const retainedBytes = [...this.previews.values()].reduce((sum, preview) => sum + preview.windows.reduce((n, w) => n + (w.buffer ? w.buffer.length * w.buffer.numberOfChannels * 4 : 0), 0), 0);
        const keepAudio = buffer && retainedBytes + buffer.length * buffer.numberOfChannels * 4 <= (this.o.maxAudioBytes ?? 128 * 1024 * 1024);
        p.windows.push({ startS: start, endS: end, bufferStartS: bufferStart, analysis, beats, ...(keepAudio ? { buffer } : {}) });
        p.coveredS = end;
        this.changed();
      },
    }).then(() => {
      if (this.running?.controller !== controller) return;
      this.running = null;
      p.state = p.coveredS >= song.durationS - 1e-6 ? 'complete' : 'partial';
      this.changed(); this.pump();
    }).catch((e) => {
      if (this.running?.controller !== controller) return;
      this.running = null; controller.abort();
      if (isBusyError(e)) {
        p.state = 'busy';
        this.retry = this.setT(() => { this.retry = null; if (p.state === 'busy') p.state = p.coveredS ? 'partial' : 'waiting'; this.pump(); }, this.retryMs);
      } else { p.state = 'error'; p.error = e instanceof Error ? e.message : String(e); this.pump(); }
      this.changed();
    });
  }
}
