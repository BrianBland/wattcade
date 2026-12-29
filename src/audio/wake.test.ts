import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeAudioContext } from './fakeAudio';
import { _resetAudioForTest, duckAmbient, installAudioUnlock, keepAwake, setAmbient, setSoundEnabled, unlockAudio, wakeOnPress } from './sfx';

type Ctx = ReturnType<typeof fakeAudioContext> & { onstatechange?: () => void };
const S = 1000, MIN = 60 * S;
let sfx: Ctx, music: Ctx, ride: boolean, page: { visibilityState: string }, win: EventTarget, detach: () => void;
/** The browser reports a new state. */
const becomes = (c: Ctx, state: string) => { c.state = state; c.onstatechange?.(); };
const asks = (c: Ctx) => c.resume.mock.calls.length;
/** resume() works at once from now on. */
const allow = (c: Ctx) => c.resume.mockImplementation(async () => { becomes(c, 'running'); });
/** Playing for a while, then the system takes the sound away. */
const interrupt = (c: Ctx) => { vi.advanceTimersByTime(MIN); becomes(c, 'interrupted'); };

beforeEach(() => {
  vi.useFakeTimers();
  _resetAudioForTest();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' }); vi.stubGlobal('document', page);
  win = Object.assign(new EventTarget(), { document: page });
  sfx = fakeAudioContext(); sfx.state = 'suspended'; vi.stubGlobal('AudioContext', function () { return sfx; });
  music = fakeAudioContext(); music.state = 'suspended'; ride = true; keepAwake(music as unknown as AudioContext, () => ride, true);
  detach = installAudioUnlock(win as unknown as Window);
  unlockAudio(); // the first tap
  for (const c of [sfx, music]) { c.currentTime = 5; becomes(c, 'running'); c.resume.mockClear(); }
});
afterEach(() => { detach(); _resetAudioForTest(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('sound the system took away comes back without a touch', () => {
  it('wakes as soon as the interruption is over, and leaves the sound alone while it lasts', () => {
    allow(sfx); allow(music);
    interrupt(sfx); interrupt(music);
    vi.advanceTimersByTime(5 * MIN);
    expect([asks(sfx), asks(music)]).toEqual([0, 0]); // whoever has the sound keeps it
    becomes(sfx, 'suspended'); becomes(music, 'suspended');
    expect([sfx.state, music.state]).toEqual(['running', 'running']);
    vi.advanceTimersByTime(60 * MIN);
    expect([asks(sfx), asks(music)]).toEqual([1, 1]);
  });

  it('asks again a few times when the browser refuses or never answers, then stops', () => {
    for (const answer of [() => Promise.reject(new Error('Failed to start the audio device')), () => new Promise<void>(() => {}), () => { throw new Error('not now'); }]) {
      music.resume.mockClear(); music.resume.mockImplementation(answer);
      becomes(music, 'running'); interrupt(music); becomes(music, 'suspended');
      vi.advanceTimersByTime(60 * MIN);
      expect(asks(music)).toBe(7);
    }
    allow(music); becomes(music, 'running'); interrupt(music);
    music.resume.mockClear(); music.resume.mockRejectedValueOnce(new Error('too early')).mockRejectedValueOnce(new Error('too early'));
    becomes(music, 'suspended');
    vi.advanceTimersByTime(3 * S);
    expect([music.state, asks(music)]).toEqual(['running', 3]);
  });

  it('gives up on a context that stops again every time it starts', () => {
    music.resume.mockImplementation(async () => { becomes(music, 'running'); becomes(music, 'suspended'); });
    interrupt(music); becomes(music, 'suspended');
    vi.advanceTimersByTime(60 * MIN);
    expect(asks(music)).toBe(7);
  });

  it('a second interruption soon after the first gets all its tries again', () => {
    const refuse = () => music.resume.mockImplementation(() => Promise.reject(new Error('Failed to start the audio device')));
    refuse(); interrupt(music); becomes(music, 'suspended'); vi.advanceTimersByTime(10 * S);
    becomes(music, 'running'); vi.advanceTimersByTime(4 * S); becomes(music, 'interrupted');
    music.resume.mockClear(); becomes(music, 'suspended'); vi.advanceTimersByTime(1.5 * S); allow(music); vi.advanceTimersByTime(2 * S);
    expect([music.state, asks(music)]).toEqual(['running', 3]);
  });

  it('a press asks at once, at most every 2 s, and takes the sound back only for a ride that needs it', () => {
    interrupt(sfx); interrupt(music);
    for (let t = 0; t < 10; t++) { wakeOnPress(); vi.advanceTimersByTime(S); }
    expect([asks(sfx), asks(music)]).toEqual([0, 5]);
    ride = false; wakeOnPress();
    expect(asks(music)).toBe(5);
    allow(music); ride = true; vi.advanceTimersByTime(2 * S); wakeOnPress();
    expect(music.state).toBe('running');
    const before = asks(music); vi.advanceTimersByTime(MIN); wakeOnPress();
    expect(asks(music)).toBe(before);
  });

  it('is quiet while the page is hidden and wakes when it comes back', () => {
    interrupt(sfx); interrupt(music); page.visibilityState = 'hidden';
    becomes(sfx, 'suspended'); becomes(music, 'suspended'); wakeOnPress();
    vi.advanceTimersByTime(60 * MIN);
    expect([asks(sfx), asks(music), vi.getTimerCount()]).toEqual([0, 0, 0]);
    allow(sfx); allow(music); page.visibilityState = 'visible'; win.dispatchEvent(new Event('pageshow'));
    expect([sfx.state, music.state]).toEqual(['running', 'running']);
  });

  it('stops asking when the page is hidden in the middle of it', () => {
    interrupt(music); becomes(music, 'suspended'); vi.advanceTimersByTime(S);
    expect(asks(music)).toBe(2);
    page.visibilityState = 'hidden'; vi.advanceTimersByTime(60 * MIN);
    expect([asks(music), vi.getTimerCount()]).toEqual([2, 0]);
  });

  it('a page coming back asks for the music even if iOS never said the interruption is over', () => {
    interrupt(music); allow(music); win.dispatchEvent(new Event('focus'));
    expect(music.state).toBe('running');
  });

  it('leaves muted effects and the music of a ride that is over alone', () => {
    setSoundEnabled(false); ride = false;
    interrupt(sfx); interrupt(music); becomes(sfx, 'suspended'); becomes(music, 'suspended'); wakeOnPress();
    vi.advanceTimersByTime(60 * MIN);
    expect([asks(sfx), asks(music)]).toEqual([0, 0]);
    setSoundEnabled(true); ride = true; vi.advanceTimersByTime(3 * S); wakeOnPress(); // the same moment, sound wanted
    expect([asks(sfx), asks(music)]).toEqual([1, 1]);
  });

  it('never asks for a context that has not made a sound yet', () => {
    const fresh: Ctx = fakeAudioContext(); fresh.state = 'suspended'; keepAwake(fresh as unknown as AudioContext, () => true, true);
    wakeOnPress(); win.dispatchEvent(new Event('focus')); fresh.onstatechange?.();
    vi.advanceTimersByTime(60 * MIN);
    expect(asks(fresh)).toBe(0);
  });

  it('keeps scenery silent when it wakes under music', () => {
    setAmbient('wind', 1); duckAmbient('music', true);
    const level = sfx.createGain.mock.results.at(-1)!.value.gain.setTargetAtTime;
    expect(level.mock.lastCall![0]).toBe(0);
    const set = level.mock.calls.length;
    allow(sfx); interrupt(sfx); becomes(sfx, 'suspended');
    expect([sfx.state, level.mock.calls.length]).toEqual(['running', set]);
  });

  it('costs nothing while the sound just plays', () => {
    for (let i = 0; i < 3600; i++) { wakeOnPress(); vi.advanceTimersByTime(S); }
    win.dispatchEvent(new Event('focus'));
    expect([asks(sfx), asks(music), vi.getTimerCount()]).toEqual([0, 0, 0]);
  });
});
