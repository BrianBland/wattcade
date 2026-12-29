// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn() }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn() }));
import { DriveInScreen } from './DriveInScreen';
import { getDriveIn, loadDriveIn, toggleDriveIn } from './store';

let box: HTMLDivElement, video: HTMLVideoElement, loads: number, time: number, paused: boolean;
const later = (s: number) => act(async () => { await vi.advanceTimersByTimeAsync(s * 1000); });
const fire = (type: string) => act(async () => { video.dispatchEvent(new Event(type)); });
/** Seconds of picture that moves. */
const roll = async (s: number) => { for (let i = 0; i < s; i++) { time++; await later(1); } };

beforeEach(async () => {
  vi.useFakeTimers(); localStorage.clear(); loads = 0; time = 0; paused = false;
  const M = HTMLMediaElement.prototype;
  vi.spyOn(M, 'canPlayType').mockReturnValue('maybe'); vi.spyOn(M, 'play').mockResolvedValue(); vi.spyOn(M, 'pause').mockReturnValue();
  vi.spyOn(M, 'load').mockImplementation(function (this: HTMLMediaElement) { if (this.getAttribute('src')) loads++; });
  vi.spyOn(M, 'currentTime', 'get').mockImplementation(() => time); vi.spyOn(M, 'paused', 'get').mockImplementation(() => paused);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ createImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData() {} } as never);
  box = document.createElement('div'); document.body.append(box);
  loadDriveIn('rider'); toggleDriveIn();
  await act(async () => { render(<DriveInScreen api={{ current: null }} visible />, box); });
  video = box.querySelector('video')!;
});
afterEach(async () => { await act(async () => render(null, box)); box.remove(); loadDriveIn(null); vi.restoreAllMocks(); vi.useRealTimers(); });

it('loads again when the picture stands still, also when the browser said "stalled" too early or not at all', async () => {
  await fire('playing'); await roll(3); await fire('stalled'); await roll(20);
  expect(loads).toBe(1);
  await later(12);
  expect(loads).toBe(2); expect(getDriveIn().dial.id).toBe('live');
});

it('leaves a paused picture alone', async () => {
  await fire('playing'); await roll(3); paused = true; await later(60);
  expect(loads).toBe(1);
});

it('stays on a channel that has played for a drop of a minute and a half, and skips one that never did at once', async () => {
  await fire('playing'); await roll(3);
  const fail = async (s: number) => { const ch = getDriveIn().dial.id; let t = 0; for (; t < s && getDriveIn().dial.id === ch; t++) { await fire('error'); await later(1); } return t; };
  // the browser reports every load that fails; here at most one a second, while a load is under way
  const stay = async (s: number) => { for (let t = 0, seen = 0; t < s; t++) { if (loads !== seen) { seen = loads; await fire('error'); } await later(1); } };
  await stay(90);
  expect(getDriveIn().dial.id).toBe('live');
  await fire('playing'); await stay(90); expect(getDriveIn().dial.id).toBe('live');
  await stay(60); expect(getDriveIn().dial.id).not.toBe('live');   // two minutes: then on
  expect(await fail(20)).toBeLessThan(10);
});
