import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { ProgramSync } from '../clock';
import { MixEngine } from '../player/engine';
import { RollingQueue, estimatedAnalysis, type RangeSource } from '../online/rolling';
import { synthQueue } from '../synth/queue';

/** The real player on a silent audio clock, and the shell's loop at 60 frames a second. `rows`: picture minus heard music. */
let engine: MixEngine;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(8) })); });
afterEach(() => { engine.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });
function ride(latencyS = 0.02, clockRuns = () => true) {
  const base = fakeAudioContext(), source = () => { const s = base.createBufferSource(); return Object.assign(s, { playbackRate: s.gain }); };
  const ctx = { ...base, createBufferSource: source, outputLatency: latencyS, decodeAudioData: async () => ({ duration: 400, length: 1, numberOfChannels: 1 }) };
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => 'blob:song' });
  engine.load(synthQueue({ style: 'edm', songs: 1, seed: 1 }).plan);
  const r = {
    ctx, sim: 0, sync: new ProgramSync(),
    /** Seconds the picture stands still, and the furthest it is from the heard music once it moves. */
    async frames(seconds: number, stallS = 0) {
      let still = 0, apart = 0, moved = false;
      for (let t = 0, dt = stallS || 1 / 60; t < seconds; t += dt, dt = 1 / 60) {
        if (clockRuns()) ctx.currentTime += dt; await vi.advanceTimersByTimeAsync(dt * 1000);
        const heard = engine.positionS() === null ? null : (engine as unknown as { programNow(): number }).programNow() - latencyS;
        const frameS = Math.min(0.25, dt), trim = r.sync.update(engine.positionS(), r.sim, engine.playing(), frameS);
        if (trim > 0) moved = true; else if (!moved) still += dt;
        r.sim += trim * frameS;
        if (moved && heard !== null) apart = Math.max(apart, Math.abs(r.sim - heard));
      }
      return { still, apart };
    },
  };
  return r;
}

describe('the ride waits for the music it goes with', () => {
  for (const latencyS of [0.02, 0.2, 0.4]) {
    it(`starts and goes on after a pause on the beat, with ${latencyS * 1000} ms of output delay`, async () => {
      const r = ride(latencyS); await engine.start(0);
      const start = await r.frames(5);
      expect(start.apart).toBeLessThan(0.06); expect(start.still).toBeLessThan(0.1 + latencyS + 0.05);
      engine.pause(); const at = r.sim; await vi.advanceTimersByTimeAsync(3000); r.ctx.currentTime += 3;
      r.sync = new ProgramSync(); engine.resume(); // what Resume does
      const resume = await r.frames(5);
      expect(resume.apart).toBeLessThan(0.06); expect(resume.still).toBeLessThan(0.2);
      expect(r.sim - at).toBeGreaterThan(4.7);
    });
  }

  it('is level at once after a stall too short to need several fast frames', async () => {
    const r = ride(); await engine.start(0); await r.frames(5);
    for (const stallS of [0.35, 0.45, 0.6, 0.7, 0.9]) expect((await r.frames(3, stallS)).apart).toBeLessThan(0.06);
  });
});

it('waits for streamed music that ran dry, and is level when it goes on', async () => {
  const r = ride(0.2); let through = 180;
  const ranges = { prepare: async () => {}, windows: () => [], readyThrough: () => through, evict() {}, cancel() {}, dispose() {}, debug: () => ({}) } as unknown as RangeSource;
  engine.load(new RollingQueue([{ id: 'stream', title: '', artist: '', analysis: estimatedAnalysis(600) }], 'continuous', 180, async () => { throw new Error('unused'); }).plan, ranges);
  await engine.start(0); expect((await r.frames(5)).apart).toBeLessThan(0.06);
  through = 60; await r.frames(1); expect(engine.getState()).toBe('buffering');
  const at = r.sim; await r.frames(20); expect(r.sim).toBe(at); // the ride waits as long as the music does
  through = 300; const on = await r.frames(5); expect(on.apart).toBeLessThan(0.06); expect(r.sim - at).toBeGreaterThan(4);
});

describe('music that does not come', () => {
  it('waits a second for a music clock that stands still, then goes as far ahead as it ever did', async () => {
    const r = ride(0.02, () => false); await engine.start(0);
    expect(engine.playing()).toBe(true); // it says it plays
    expect((await r.frames(0.9)).still).toBeCloseTo(0.9, 1); expect(r.sim).toBe(0);
    await r.frames(1); expect(r.sim).toBeGreaterThan(0.24);
  });
  it('waits a second at most after a pause too', async () => {
    let runs = true; const r = ride(0.02, () => runs); await engine.start(0); await r.frames(3);
    engine.pause(); runs = false; r.sync = new ProgramSync(); engine.resume();
    expect((await r.frames(3)).still).toBeLessThan(1.1);
  });
});
