import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAudioForTest, claimAudioVoice, installAudioUnlock, play, unlockAudio } from './sfx';

interface MockOsc {
  type: string;
  frequency: { value: number; setValueAtTime: ReturnType<typeof vi.fn>; exponentialRampToValueAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function makeFakeAudioContext() {
  const oscs: MockOsc[] = [];
  let compressorCreated = false;
  const ctx = {
    state: 'running',
    currentTime: 1.0,
    sampleRate: 44100,
    destination: {},
    createGain: () => ({
      gain: { value: 1, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(), setTargetAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createDynamicsCompressor: () => {
      compressorCreated = true;
      return {
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
        connect: vi.fn(),
      };
    },
    createBuffer: (_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ buffer: null, loop: false, connect: vi.fn(), start: vi.fn(), stop: vi.fn() }),
    createBiquadFilter: () => ({
      type: 'bandpass',
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
      Q: { value: 1 },
      connect: vi.fn(),
    }),
    createOscillator: () => {
      const o: MockOsc = {
        type: 'sine',
        frequency: { value: 0, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscs.push(o);
      return o;
    },
    resume: vi.fn(() => Promise.resolve()),
  };
  return { ctx, oscs, didCreateCompressor: () => compressorCreated };
}

describe('shared audio/sfx voice limiter, soft compressor, and organic jitter', () => {
  const origAC = (globalThis as { AudioContext?: unknown }).AudioContext;
  let fake: ReturnType<typeof makeFakeAudioContext>;

  beforeEach(() => {
    _resetAudioForTest();
    fake = makeFakeAudioContext();
    (globalThis as { AudioContext?: unknown }).AudioContext = function () {
      return fake.ctx;
    };
  });

  afterEach(() => {
    _resetAudioForTest();
    (globalThis as { AudioContext?: unknown }).AudioContext = origAC;
  });

  it('wires a DynamicsCompressorNode master soft limiter on audio context creation', () => {
    play('uiSelect');
    expect(fake.didCreateCompressor()).toBe(true);
  });

  it('caps normal concurrent voices while allowing priority cues to bypass the normal ceiling', () => {
    let normalGranted = 0;
    for (let i = 0; i < 30; i++) {
      if (claimAudioVoice(0.5, false)) normalGranted++;
    }
    expect(normalGranted).toBe(20);
    // Normal hits should now be rejected, while priority cues (boss / milestone / UI) still get through!
    expect(claimAudioVoice(0.5, false)).toBe(false);
    expect(claimAudioVoice(0.5, true)).toBe(true);

    // Once time advances past release, normal voices reopen cleanly
    fake.ctx.currentTime += 0.6;
    expect(claimAudioVoice(0.2, false)).toBe(true);
  });

  it('applies subtle randomized pitch jitter on combat hits while keeping musical chimes strictly in tune', () => {
    const hitFreqs = new Set<number>();
    for (let i = 0; i < 8; i++) {
      fake.ctx.currentTime += 0.2;
      play('hit');
      const lastOsc = fake.oscs[fake.oscs.length - 1]!;
      const freq = lastOsc.frequency.setValueAtTime.mock.calls[0]![0] as number;
      hitFreqs.add(Math.round(freq * 100));
      expect(freq).toBeGreaterThanOrEqual(220 * 0.95);
      expect(freq).toBeLessThanOrEqual(220 * 1.05);
    }
    expect(hitFreqs.size).toBeGreaterThan(2);

    // Musical UI cue stays exact (0 default jitter)
    fake.oscs.length = 0;
    fake.ctx.currentTime += 0.2;
    play('uiMove');
    const uiFreq = fake.oscs[0]!.frequency.setValueAtTime.mock.calls[0]![0] as number;
    expect(uiFreq).toBe(1046);
  });
});

describe('audio unlock (iOS / Bluefy relaunch)', () => {
  const origAC = (globalThis as { AudioContext?: unknown }).AudioContext;
  let made: Array<ReturnType<typeof makeFakeAudioContext>>;
  const sources: Array<{ start: ReturnType<typeof vi.fn> }> = [];

  beforeEach(() => {
    _resetAudioForTest(); made = []; sources.length = 0;
    (globalThis as { AudioContext?: unknown }).AudioContext = function () {
      const f = makeFakeAudioContext();
      f.ctx.state = 'suspended';
      const mk = f.ctx.createBufferSource;
      f.ctx.createBufferSource = () => { const s = mk(); sources.push(s); return s; };
      made.push(f); return f.ctx;
    };
  });
  afterEach(() => { _resetAudioForTest(); (globalThis as { AudioContext?: unknown }).AudioContext = origAC; });

  it('resumes and starts a silent source inside the gesture, even when the context already says running', () => {
    unlockAudio();
    expect(made[0]!.ctx.resume).toHaveBeenCalledTimes(1);
    const kicked = sources.length;
    expect(kicked).toBeGreaterThan(0);
    made[0]!.ctx.state = 'running';
    unlockAudio();
    expect(made[0]!.ctx.resume).toHaveBeenCalledTimes(1); // no resume needed
    expect(sources.length).toBe(kicked + 1);              // but the output still gets kicked
  });

  it('rebuilds the graph when the browser closed the context', () => {
    unlockAudio();
    made[0]!.ctx.state = 'closed';
    unlockAudio();
    expect(made.length).toBe(2);
    made[1]!.ctx.state = 'running';
    const before = made[1]!.oscs.length;
    play('uiSelect');
    expect(made[1]!.oscs.length).toBeGreaterThan(before);
  });

  it('unlocks on touchend/click (iOS gestures) and resumes when the page is shown again', () => {
    const t = new EventTarget() as EventTarget & { document: EventTarget & { visibilityState: string } };
    t.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    const media = vi.fn();
    const detach = installAudioUnlock(t as unknown as Window, media);
    t.dispatchEvent(new Event('touchend'));
    expect(made.length).toBe(1);
    expect(media).toHaveBeenCalledTimes(1);
    t.dispatchEvent(new Event('click'));
    expect(media).toHaveBeenCalledTimes(2);
    const resumes = made[0]!.ctx.resume.mock.calls.length;
    t.document.dispatchEvent(new Event('visibilitychange'));
    expect(made[0]!.ctx.resume.mock.calls.length).toBe(resumes + 1);
    detach();
    t.dispatchEvent(new Event('click'));
    expect(media).toHaveBeenCalledTimes(2);
  });
});
