import { afterEach, describe, expect, it, vi } from 'vitest';
import { _resetAudioForTest, claimAudioVoice, duckAmbient, setSoundEnabled } from '../../../audio/sfx';
import { Announcer } from '../render/announcer';
import { calls } from '../render/calls';
import { ROSTER } from '../sim/roster';

function booth() {
  const source = () => ({
    start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), onended: () => {},
  });
  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 48000,
    createBuffer: () => ({ getChannelData: () => new Float32Array(0) }),
    createGain: () => ({ gain: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }),
    createBufferSource: vi.fn(source),
    decodeAudioData: vi.fn(async () => ({})),
  };
  vi.stubGlobal('AudioContext', function () { return ctx; });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new ArrayBuffer(1))));
  return { ctx, voice: new Announcer() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  _resetAudioForTest();
});

describe('Spin-Fu announcer', () => {
  it('covers every act and twist, with distinct, non-overlapping cuts on the reel', () => {
    for (const { callout, twistLabel } of ROSTER) {
      for (const label of [callout, twistLabel]) {
        if (label) expect(calls.has(label.replace(/!+$/, '')), label).toBe(true);
      }
    }
    let end = 0;
    for (const takes of calls.values()) {
      expect(takes.length).toBeGreaterThan(0);
      for (const [offset, duration] of takes) {
        expect(offset).toBeGreaterThanOrEqual(end);
        expect(duration).toBeGreaterThan(0);
        end = offset + duration;
      }
    }
  });

  it('waits for unlock, drops stale and overlapping calls, then rotates takes', async () => {
    const { ctx, voice } = booth();
    ctx.state = 'suspended';
    await voice.sync();
    expect(fetch).not.toHaveBeenCalled();
    ctx.state = 'running';
    const loading = voice.sync();
    voice.play('FAN!', 1);
    await loading;
    await voice.sync();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
    voice.play('PUSH!!', 1);
    voice.play('CLEAR!', 1);
    const sources = ctx.createBufferSource.mock.results;
    expect(sources).toHaveLength(1);
    const first = sources[0].value;
    expect(first.start).toHaveBeenCalledWith(0.075, ...calls.get('PUSH')![0]);
    first.onended();
    expect(first.disconnect).toHaveBeenCalled();
    ctx.currentTime = 2;
    voice.play('PUSH!', 1);
    expect(sources[1].value.start).toHaveBeenCalledWith(2.075, ...calls.get('PUSH')![1]);
    voice.dispose();
    expect(sources[1].value.stop).toHaveBeenCalledOnce();
  });

  it('obeys mute, external media and the priority voice ceiling', async () => {
    const { ctx, voice } = booth();
    await voice.sync();
    voice.play('GOLD RUSH!!', 1);
    const sources = ctx.createBufferSource.mock.results;
    expect(sources).toHaveLength(1);
    duckAmbient('test', true);
    await voice.sync();
    expect(sources[0].value.stop).toHaveBeenCalledOnce();
    ctx.currentTime = 3;
    voice.play('GO FAST!', 1);
    duckAmbient('test', false);
    setSoundEnabled(false);
    voice.play('GO FAST!', 1);
    expect(sources).toHaveLength(1);
    setSoundEnabled(true);
    for (let i = 0; i < 20; i++) claimAudioVoice(5);
    voice.play('K.O.!!', 1);
    expect(sources).toHaveLength(2);
    setSoundEnabled(false);
    await voice.sync();
    expect(sources[1].value.stop).toHaveBeenCalledOnce();
    setSoundEnabled(true);
    ctx.currentTime += 2;
    for (let i = 0; i < 32; i++) claimAudioVoice(1, true);
    voice.play('NEW BEST!', 1);
    expect(sources).toHaveLength(2);
  });

  it('ignores a late decode after disposal and tolerates a missing reel', async () => {
    const { ctx, voice } = booth();
    ctx.decodeAudioData.mockImplementationOnce(async () => {
      voice.dispose();
      return {};
    });
    await voice.sync();
    expect(ctx.decodeAudioData).toHaveBeenCalledOnce();
    voice.play('GO FAST!', 1);
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    const offline = new Announcer();
    await offline.sync();
    offline.play('GO FAST!', 1);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
  });
});
