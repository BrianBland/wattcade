import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext } from '../../audio/fakeAudio';
import { ProgramSync } from '../clock';
import { MixEngine } from '../player/engine';
import { RollingQueue, estimatedAnalysis, type RangeSource } from '../online/rolling';
import { synthQueue } from '../synth/queue';

/** The real player on a silent audio clock, and the shell's loop at 60 frames a second. */
let engine: MixEngine;
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', async () => ({ arrayBuffer: async () => new ArrayBuffer(8) })); });
afterEach(() => { engine.dispose(); vi.useRealTimers(); vi.unstubAllGlobals(); });
function ride(latencyS: number | undefined = 0.02, clockRuns = () => true, songs = 1) {
  const base = fakeAudioContext(), source = () => { const s = base.createBufferSource(); return Object.assign(s, { playbackRate: s.gain }); };
  const ctx = { ...base, createBufferSource: source, outputLatency: latencyS as number | undefined, decodeAudioData: async () => ({ duration: 400, length: 1, numberOfChannels: 1 }) };
  engine = new MixEngine({ ctx: ctx as unknown as AudioContext, resolveUrl: async () => 'blob:song' });
  engine.load(synthQueue({ style: 'mixed', songs, seed: 1, short: songs > 1 }).plan);
  const r = {
    ctx, sim: 0, sync: new ProgramSync(),
    /** `still`: seconds before the picture moves; `apart`: the furthest it is from the heard music after that;
     *  `waits`: frames held although it had moved, the music plays and is less than a quarter second away. */
    async frames(seconds: number, stallS = 0) {
      let still = 0, apart = 0, waits = 0, moved = false;
      for (let t = 0, dt = stallS || 1 / 60; t < seconds; t += dt, dt = 1 / 60) {
        if (clockRuns()) ctx.currentTime += dt; await vi.advanceTimersByTimeAsync(dt * 1000);
        const heard = engine.positionS() === null ? null : (engine as unknown as { programNow(): number }).programNow() - (ctx.outputLatency ?? ctx.baseLatency ?? 0);
        const frameS = Math.min(0.25, dt), trim = r.sync.update(engine.positionS(), r.sim, engine.playing(), frameS);
        if (trim > 0) moved = true; else if (!moved) still += dt; else if (engine.playing() && r.sync.errS >= -0.25) waits++;
        r.sim += trim * frameS;
        if (moved && heard !== null) apart = Math.max(apart, Math.abs(r.sim - heard));
      }
      return { still, apart, waits };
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
    for (const stallS of [0.55, 0.7, 0.9]) expect((await r.frames(3, stallS)).apart).toBeLessThan(0.06);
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

describe('music clocks that misbehave: one short wait at the start, none while the ride moves', () => {
  const start = async (r: ReturnType<typeof ride>, seconds = 5) => { await engine.start(0); return r.frames(seconds); };

  for (const [name, latencyS, baseS] of [['no output delay reported', undefined, 0.01], ['no delay reported at all', undefined, undefined], ['a delay of zero', 0, 0], ['Bluetooth', 0.3, 0.01]] as const) it(name, async () => {
    const r = ride(latencyS); Object.assign(r.ctx, { outputLatency: latencyS, baseLatency: baseS });
    const s = await start(r); expect(s.still).toBeLessThan(0.1 + (latencyS ?? baseS ?? 0) + 0.05); expect(s.still).toBeGreaterThan(0.05); expect(s.apart).toBeLessThan(0.06); expect(s.waits).toBe(0);
  });

  it('a delay that is only known once sound comes out, or changes when headphones are plugged in', async () => {
    const r = ride(0); expect((await start(r, 0.5)).still).toBeLessThan(0.15);
    for (const latencyS of [0.24, 0.01, 0.2, 0.05]) { r.ctx.outputLatency = latencyS; const at = r.sim, s = await r.frames(3); expect(s.waits).toBe(0); expect(r.sim - at).toBeGreaterThan(2.8); }
  });

  it('a music clock that stops for a moment or jumps while the ride moves', async () => {
    let runs = true; const r = ride(0.02, () => runs); await start(r);
    runs = false; const stopped = await r.frames(0.2); runs = true; expect(stopped.waits).toBe(0); expect((await r.frames(5)).waits).toBe(0);
    for (const jumpS of [0.2, -0.2, 0.2]) { r.ctx.currentTime += jumpS; const at = r.sim, s = await r.frames(8); expect(s.waits).toBe(0); expect(r.sim - at).toBeGreaterThan(7.7); }
    r.ctx.currentTime -= 0.6; const back = await r.frames(8); expect(back.still).toBeLessThan(0.4); expect(back.waits).toBe(0); // far ahead: held as ever, up to a quarter second
  });

  for (const [name, jumpS] of [['goes on where it was', 0], ['has run on meanwhile', 5], ['has lost a moment', -0.2]] as const) it(`a phone call after which the clock ${name}`, async () => {
    let runs = true; const r = ride(0.02, () => runs); await start(r); const at = r.sim;
    r.ctx.state = 'interrupted'; runs = false; await r.frames(5); expect(r.sim).toBe(at); // stands still as long as the music does
    r.ctx.state = 'running'; runs = true; r.ctx.currentTime += jumpS;
    const s = await r.frames(5); expect(s.still).toBeLessThan(0.3); expect(s.waits).toBe(0); expect(r.sim - at).toBeGreaterThan(4.7);
    expect((await r.frames(3)).apart).toBeLessThan(0.06);
  });
});

it('rides through a song change with its tempo blend, and to the end of the mix, without a wait', async () => {
  const r = ride(0.2, undefined, 2), plan = synthQueue({ style: 'mixed', songs: 2, seed: 1, short: true }).plan, next = plan.entries[1];
  expect(next.startP).toBeLessThan(plan.entries[0].endP); // they overlap
  r.sim = next.startP - 3; await engine.start(r.sim);
  const s = await r.frames(plan.entries[0].endP - next.startP + 8); expect(s.waits).toBe(0); expect(s.apart).toBeLessThan(0.06); expect(r.sim).toBeGreaterThan(plan.entries[0].endP);
  engine.pause(); r.sim = plan.durationS - 4; r.sync = new ProgramSync(); await engine.start(r.sim);
  expect((await r.frames(3)).waits).toBe(0); await r.frames(2); expect(engine.getState()).toBe('ended'); expect(plan.durationS - r.sim).toBeLessThan(0.3);
});
