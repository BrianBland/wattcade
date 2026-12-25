import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext } from './fakeAudio';
import { _resetAudioForTest, claimAudioVoice, installAudioUnlock, play, unlockAudio } from './sfx';

afterEach(() => { vi.unstubAllGlobals(); _resetAudioForTest(); });

describe('shared audio/sfx voice limiter, soft compressor, and organic jitter', () => {
  let ctx: ReturnType<typeof fakeAudioContext>;

  beforeEach(() => {
    ctx = fakeAudioContext(); ctx.currentTime = 1;
    vi.stubGlobal('AudioContext', function () { return ctx; });
  });

  it('wires a DynamicsCompressorNode master soft limiter on audio context creation', () => {
    play('uiSelect');
    expect(ctx.createDynamicsCompressor).toHaveBeenCalled();
  });

  it('caps normal concurrent voices while allowing priority cues to bypass the normal ceiling', () => {
    let normalGranted = 0;
    for (let i = 0; i < 30; i++) {
      if (claimAudioVoice(0.5, false)) normalGranted++;
    }
    expect(normalGranted).toBe(20);
    expect(claimAudioVoice(0.5, false)).toBe(false);
    expect(claimAudioVoice(0.5, true)).toBe(true);

    // Once time advances past release, normal voices reopen cleanly
    ctx.currentTime += 0.6;
    expect(claimAudioVoice(0.2, false)).toBe(true);
  });

  it('applies subtle randomized pitch jitter on combat hits while keeping musical chimes strictly in tune', () => {
    const hitFreqs = new Set<number>();
    for (let i = 0; i < 8; i++) {
      ctx.currentTime += 0.2;
      play('hit');
      const lastOsc = ctx.createOscillator.mock.results.at(-1)!.value;
      const freq = lastOsc.frequency.setValueAtTime.mock.calls[0]![0] as number;
      hitFreqs.add(Math.round(freq * 100));
      expect(freq).toBeGreaterThanOrEqual(220 * 0.95);
      expect(freq).toBeLessThanOrEqual(220 * 1.05);
    }
    expect(hitFreqs.size).toBeGreaterThan(2);

    // Musical UI cue stays exact (0 default jitter)
    ctx.createOscillator.mockClear();
    ctx.currentTime += 0.2;
    play('uiMove');
    const uiFreq = ctx.createOscillator.mock.results[0]!.value.frequency.setValueAtTime.mock.calls[0]![0] as number;
    expect(uiFreq).toBe(1046);
  });
});

describe('audio unlock (iOS / Bluefy relaunch)', () => {
  let made: Array<ReturnType<typeof fakeAudioContext>>;
  const kicks = () => made[0]!.createBufferSource.mock.calls.length;

  beforeEach(() => {
    made = [];
    vi.stubGlobal('AudioContext', function () {
      const f = fakeAudioContext();
      f.state = 'suspended';
      made.push(f); return f;
    });
  });

  it('resumes and starts a silent source inside the gesture, even when the context already says running', () => {
    unlockAudio();
    expect(made[0]!.resume).toHaveBeenCalledTimes(1);
    const kicked = kicks();
    expect(kicked).toBeGreaterThan(0);
    made[0]!.state = 'running';
    unlockAudio();
    expect(made[0]!.resume).toHaveBeenCalledTimes(1); // no resume needed
    expect(kicks()).toBe(kicked + 1);              // but the output still gets kicked
  });

  it('rebuilds the graph when the browser closed the context', () => {
    unlockAudio();
    made[0]!.state = 'closed';
    unlockAudio();
    expect(made.length).toBe(2);
    made[1]!.state = 'running';
    const before = made[1]!.createOscillator.mock.calls.length;
    play('uiSelect');
    expect(made[1]!.createOscillator.mock.calls.length).toBeGreaterThan(before);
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
    const resumes = made[0]!.resume.mock.calls.length;
    t.document.dispatchEvent(new Event('visibilitychange'));
    expect(made[0]!.resume.mock.calls.length).toBe(resumes + 1);
    detach();
    t.dispatchEvent(new Event('click'));
    expect(media).toHaveBeenCalledTimes(2);
  });
});
