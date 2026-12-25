import { afterEach, describe, expect, it, vi } from 'vitest';
import { _resetAudioForTest, claimAudioVoice, duckAmbient, setSoundEnabled } from '../../../audio/sfx';
import { Announcer, chooseCall } from '../render/announcer';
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
    createGain: () => ({ gain: { value: 0, setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() }),
    createDynamicsCompressor: () => ({ threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect: vi.fn() }),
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
    const offsets = [first.start.mock.calls[0][1]];
    const takes = calls.get('PUSH')!.map(([offset]) => offset).sort();
    expect(takes.length).toBeGreaterThan(1);
    for (let i = 1; i < 3 * takes.length; i++) {
      sources[i - 1].value.onended();
      ctx.currentTime += 2;
      voice.play('PUSH!', 1);
      offsets.push(sources[i].value.start.mock.calls[0][1]);
      expect(offsets[i]).not.toBe(offsets[i - 1]);
    }
    for (let i = 0; i < offsets.length; i += takes.length) {
      expect(offsets.slice(i, i + takes.length).sort()).toEqual(takes);
    }
    expect(first.disconnect).toHaveBeenCalled();
    voice.dispose();
    expect(sources.at(-1)!.value.stop).toHaveBeenCalledOnce();
  });

  it('opens the show once, saves strike for earned hits, and picks the specific finish over a generic grade', () => {
    const curtain = [{ kind: 'curtain', seq: 1 }] as const;
    expect(chooseCall(curtain, 'intro')?.key).toBe('SPIN FU');
    expect(chooseCall(curtain, 'transition')).toBeUndefined();
    const lines = (...texts: string[]) => texts.map((text, seq) => ({ kind: 'announce' as const, seq, text }));
    expect(chooseCall(lines('STRIKE!'), 'intro')?.key).toBe('BOWLING');
    expect(chooseCall(lines('STRIKE!'), 'wave')?.key).toBe('STRIKE');
    expect(chooseCall(lines('STRIKE!'), 'wave', 1)).toBeUndefined();
    expect(chooseCall(lines('STRIKE!', 'NEW BEST!'), 'grade')?.key).toBe('NEW BEST');
    expect(chooseCall(lines('GUARD BROKEN!!', 'EMPEROR K.O.!!', 'NEW BEST!'), 'grade')?.key).toBe('EMPEROR K.O.');
    expect(chooseCall(lines('PUSH!!', 'GO FAST!'), 'wave')?.key).toBe('PUSH');
  });

  it('spaces out bowling commentary, yielding to the final stretch without losing the next cue', async () => {
    const { ctx, voice } = booth();
    await voice.sync();
    const sources = ctx.createBufferSource.mock.results;
    expect(voice.play('STRIKE!', 1)).toBeGreaterThan(0);
    sources[0].value.onended();
    ctx.currentTime = 3;
    expect(voice.play('SPARE!', 1)).toBe(0);
    ctx.currentTime = 11;
    expect(voice.play('STRIKE!', 1)).toBeGreaterThan(0);
    ctx.currentTime = 11.4;
    expect(voice.play('GO FAST!', 1)).toBeGreaterThan(0);
    expect(sources[1].value.stop).toHaveBeenCalledOnce();
    sources[1].value.onended();
    expect(voice.play('GO FAST!', 1)).toBe(0);
    sources[2].value.onended();
    ctx.currentTime = 16;
    expect(voice.play('STRIKE!', 1)).toBe(0);
    expect(voice.play('BRACE!', 1)).toBeGreaterThan(0);
  });

  it('lets a recent record stand without repeating it at the grade', async () => {
    const { ctx, voice } = booth();
    await voice.sync();
    expect(voice.play('NEW RECORD!', 1)).toBeGreaterThan(0);
    ctx.createBufferSource.mock.results[0].value.onended();
    ctx.currentTime = 4;
    expect(voice.play('NEW BEST!', 1)).toBe(0);
    ctx.currentTime = 60;
    expect(voice.play('NEW BEST!', 1)).toBeGreaterThan(0);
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
