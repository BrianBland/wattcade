import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetAudioForTest, claimAudioVoice, play } from './sfx';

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
    resume: vi.fn(),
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
