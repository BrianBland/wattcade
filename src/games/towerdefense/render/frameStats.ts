// Frame-time telemetry for a ride (game-feel item 6): how smooth the frames actually were, not just the average.
// Constant memory over a ride of any length: frame times go into a 0.5 ms histogram (percentiles from it), long frames
// are counted, and the ride is cut into 5-minute blocks of average fps so a hot device's slow fade shows. Named hitches
// (a tower or alien pool built mid-ride) are kept with their cost. Pure: the renderer feeds it real milliseconds.

/** histogram resolution and range: frames slower than the last bucket land in it */
const BIN_MS = 0.5, BINS = 500;
/** a frame this slow is a visible stutter at 60 Hz (three missed vsyncs) */
export const LONG_MS = 50;
/** seconds per fps block (thermal fade shows block to block) */
export const BLOCK_S = 300;
/** gaps longer than this (a background tab, a paused ride) are not frames */
const GAP_MS = 1000;

export interface FrameReport {
  frames: number; seconds: number;
  /** frame time percentiles (ms) */
  p50: number; p90: number; p99: number; worst: number;
  /** fps of the slowest 1% of frames (1000 / p99) */
  low1: number; avgFps: number;
  /** frames over LONG_MS */
  long: number;
  /** average fps of each BLOCK_S of riding, in order */
  blocks: number[];
  /** named slow work during the ride, slowest first (at most 8) */
  hitches: Array<{ what: string; ms: number; at: number }>;
}

export class FrameStats {
  private hist = new Uint32Array(BINS);
  private n = 0; private ms = 0; private worst = 0; private long = 0;
  private blocks: Array<{ frames: number; ms: number }> = [];
  private hitches: Array<{ what: string; ms: number; at: number }> = [];

  /** one frame took `ms` (wall time since the last one) */
  add(ms: number) {
    if (!(ms > 0) || ms > GAP_MS) return;
    this.n++; this.ms += ms; this.worst = Math.max(this.worst, ms);
    if (ms > LONG_MS) this.long++;
    this.hist[Math.min(BINS - 1, Math.floor(ms / BIN_MS))]++;
    let b = this.blocks[this.blocks.length - 1];
    if (!b || b.ms >= BLOCK_S * 1000) { b = { frames: 0, ms: 0 }; this.blocks.push(b); }
    b.frames++; b.ms += ms;
  }
  /** slow work with a name (e.g. 'tower: tesla'), `at` seconds into the ride */
  mark(what: string, ms: number, at: number) {
    this.hitches.push({ what, ms, at });
    this.hitches.sort((a, b) => b.ms - a.ms);
    if (this.hitches.length > 8) this.hitches.length = 8;
  }
  get frames() { return this.n; }
  reset() { this.hist.fill(0); this.n = this.ms = this.worst = this.long = 0; this.blocks = []; this.hitches = []; }

  private pct(q: number): number {
    if (!this.n) return 0;
    const want = Math.ceil(q * this.n); let acc = 0;
    for (let i = 0; i < BINS; i++) { acc += this.hist[i]; if (acc >= want) return (i + 1) * BIN_MS; }
    return BINS * BIN_MS;
  }
  report(): FrameReport {
    const p99 = this.pct(0.99), r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      frames: this.n, seconds: Math.round(this.ms / 1000),
      p50: this.pct(0.5), p90: this.pct(0.9), p99, worst: r1(this.worst),
      low1: p99 ? r1(1000 / p99) : 0, avgFps: this.ms ? r1(this.n * 1000 / this.ms) : 0, long: this.long,
      // a last block shorter than a minute says little
      blocks: this.blocks.filter((b, i) => i === 0 || b.ms >= 60_000).map((b) => r1(b.frames * 1000 / b.ms)),
      hitches: this.hitches.map((h) => ({ ...h, ms: Math.round(h.ms) })),
    };
  }
}

/** one line for the results screen */
export function reportLine(r: FrameReport): string {
  if (!r.frames) return '';
  const fade = r.blocks.length > 1 ? ` · ${r.blocks.map((b) => Math.round(b)).join('→')} fps by 5 min` : '';
  return `Frames: ${Math.round(r.avgFps)} fps avg · 1% low ${Math.round(r.low1)} fps · p99 ${r.p99} ms · ${r.long} long${fade}`;
}
