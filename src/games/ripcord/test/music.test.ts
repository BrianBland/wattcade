import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { makeRng } from '../../../core/rng';
import { buildCourse } from '../sim/course';
import type { State } from '../sim/game';
import { RipAudio } from '../render/audio';
import { freshFx, holeFor, MAX_FX_PER_FRAME, planGrid, score, stepAt, timeOf } from '../render/music';

// A fake shared audio graph: a clock the test advances, a voice budget like sfx.ts and a log of
// every oscillator/noise start, so RipAudio runs in Node against real snapshots.
const audio = vi.hoisted(() => {
  const st = {
    now: 0,
    muted: false,
    ducked: false,
    starts: [] as number[],
    voices: [] as number[],
    peak: 0,
    claims: 0,
  };
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    setTargetAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const node = () => ({
    connect() {},
    disconnect() {},
    gain: param(),
    frequency: param(),
    Q: param(),
    type: '',
  });
  const source = () => ({
    ...node(),
    buffer: null,
    loop: false,
    onended: null,
    start(t: number) {
      st.starts.push(t);
    },
    stop() {},
  });
  const ctx = {
    get currentTime() {
      return st.now;
    },
    createGain: node,
    createBiquadFilter: node,
    createOscillator: source,
    createBufferSource: source,
  };
  return { st, ctx };
});
vi.mock('../../../audio/sfx', () => ({
  sfxGraph: () => (audio.st.muted ? null : { ctx: audio.ctx, out: {}, noise: {} }),
  ambientDucked: () => audio.st.ducked,
  claimAudioVoice: (dur: number, priority = false) => {
    const st = audio.st;
    st.voices = st.voices.filter((end) => end > st.now);
    if (st.voices.length >= (priority ? 32 : 20)) return false;
    st.voices.push(st.now + Math.max(0.02, dur));
    st.claims++;
    st.peak = Math.max(st.peak, st.voices.length);
    return true;
  },
}));

const segments = buildCourse({ minutes: 20, rng: makeRng(3) }).stages.flatMap((st) =>
  st.segments.map((seg) => ({
    start: st.start + seg.at,
    end: st.start + seg.at + seg.len,
    pace: seg.pace,
  })),
);

describe('bar grid', () => {
  it('lands the count-in on every segment boundary, four even beats ahead', () => {
    for (const seg of segments) {
      const g = planGrid(null, seg.start, seg.end, seg.pace);
      const times = [-16, -12, -8, -4, 0].map((k) => timeOf(g, k));
      expect(times[4]).toBeCloseTo(seg.end, 9);
      for (let i = 1; i < 5; i++) expect(times[i]! - times[i - 1]!).toBeCloseTo(g.step * 4, 9);
      // The segment is a whole number of bars, so its first step is a downbeat too.
      const k = stepAt(g, seg.start);
      expect(((k % 16) + 16) % 16).toBe(0);
      expect(timeOf(g, k)).toBeCloseTo(seg.start, 6);
      expect(g.step).toBeGreaterThan(0.085);
      expect(g.step).toBeLessThan(0.15);
    }
  });

  it('keeps the grid while the end holds and plays rising ticks only in the last bar', () => {
    const g = planGrid(null, 0, 22, 'tempo');
    expect(planGrid(g, 3, 22.01, 'tempo')).toBe(g);
    const view = {
      pace: 'tempo',
      next: 'spin',
      district: 0,
      faction: 'Maw',
      boss: false,
      calm: false,
      tension: -1,
      countIn: true,
    };
    const ticks = (k: number) => score(view, g, k).filter((n) => n.wave === 'triangle' && n.dur === 0.09).length;
    expect([-16, -12, -8, -4].map(ticks)).toEqual([1, 1, 1, 1]); // baseline: the count-in bar ticks
    expect([-32, -28, -24, -20].map(ticks)).toEqual([0, 0, 0, 0]);
    expect(
      [-16, -12].map(
        (k) => score({ ...view, countIn: false }, g, k).filter((n) => n.wave === 'triangle' && n.dur === 0.09).length,
      ),
    ).toEqual([0, 0]);
  });

  it('strips recovery back and layers choir and double-time hats on the hard paces', () => {
    const g = planGrid(null, 0, 30, 'easy');
    const hats = (pace: string) =>
      Array.from({ length: 16 }, (_, i) => score({ ...base, pace }, g, -64 + i))
        .flat()
        .filter((n) => n.f === 7200).length;
    const saws = (pace: string) =>
      score({ ...base, pace }, g, -64).filter((n) => n.wave === 'sawtooth' && n.dur < 0.5).length;
    const base = {
      pace: 'easy',
      next: 'easy',
      district: 0,
      faction: 'Siren',
      boss: false,
      calm: false,
      tension: -1,
      countIn: true,
    };
    expect(hats('vo2off')).toBe(0);
    expect(hats('threshold')).toBe(8);
    expect(hats('sprint')).toBe(16);
    expect(saws('vo2on')).toBeGreaterThan(saws('tempo'));
  });

  it('caps fx per frame by rank and keeps the mix hole within 180–300 ms', () => {
    const storm = Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      at: 10,
      kind: i === 30 ? 'rip' : 'kill',
    }));
    const picked = freshFx(storm, 0, 10.05);
    expect(picked).toHaveLength(MAX_FX_PER_FRAME);
    expect(picked[0]!.kind).toBe('rip');
    expect(freshFx(storm, 40, 10.05)).toHaveLength(0);
    for (const [k, p] of [
      ['rip', 1],
      ['rip', 30],
      ['shadow', 1],
      ['shadow', 5],
    ] as const) {
      expect(holeFor(k, p)).toBeGreaterThanOrEqual(0.18);
      expect(holeFor(k, p)).toBeLessThanOrEqual(0.3);
    }
  });
});

describe('RipAudio on a real ride', () => {
  beforeEach(() => {
    Object.assign(audio.st, {
      now: 0,
      muted: false,
      ducked: false,
      starts: [],
      voices: [],
      peak: 0,
      claims: 0,
    });
  });
  const ride = (opts?: Record<string, unknown>) =>
    createGameSession({
      game,
      input: new InputHub(),
      profile: testProfile(),
      fake: { script: 'follow-cue' },
      simOpts: { minutes: 20, ...opts },
    });

  it('stays inside the voice budget through a sacrifice-autopilot fx storm', () => {
    const s = ride({ autopilot: 'sacrifice' });
    const a = new RipAudio();
    let fx = 0;
    let perFrame = 0;
    for (let f = 0; f < 30 * 60 * 6; f++) {
      s.step(1);
      audio.st.now += 1 / 30;
      const before = audio.st.claims;
      const snap = s.sim.snapshot() as State;
      fx += snap.fx.filter((e) => e.at === snap.t).length;
      a.tick(snap);
      perFrame = Math.max(perFrame, audio.st.claims - before);
    }
    a.dispose();
    expect(fx).toBeGreaterThan(200); // baseline: the storm really happened
    expect(audio.st.claims).toBeGreaterThan(500);
    expect(audio.st.peak).toBeLessThanOrEqual(20); // the normal ceiling: music never crowds out priority cues
    expect(perFrame).toBeLessThanOrEqual(MAX_FX_PER_FRAME + 4); // the sim's effects, plus the reels', the room's and the music's own
  });

  it('counts into the segment change on the beat and stops new notes when muted', () => {
    // The first change of effort after 60 s.
    const look = ride();
    look.step(60 * 30);
    const pace = () => (look.sim.snapshot() as State).seg.pace;
    const from = pace();
    while (pace() === from) look.step(1);
    const change = (look.sim.snapshot() as State).t;
    expect(change).toBeLessThan(300);
    const s = ride();
    const a = new RipAudio();
    s.step(Math.round((change - 66) * 30));
    for (let f = 0; f < 30 * 70; f++) {
      s.step(1);
      audio.st.now = (s.sim.snapshot() as State).t;
      a.tick(s.sim.snapshot() as State);
    }
    // Clock and sim time match here, so a note started then is the downbeat of the change.
    expect(audio.st.starts.some((t) => Math.abs(t - change) < 0.05)).toBe(true);
    const n = audio.st.starts.length;
    expect(n).toBeGreaterThan(100);
    audio.st.muted = true;
    for (let f = 0; f < 30 * 10; f++) {
      s.step(1);
      audio.st.now = (s.sim.snapshot() as State).t;
      a.tick(s.sim.snapshot() as State);
    }
    expect(audio.st.starts.length).toBe(n);
    a.dispose();
  });
});
