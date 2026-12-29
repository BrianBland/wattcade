// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHANNELS } from './channels';
import { channelPlays, flipChannel, getDriveIn, loadDriveIn, skipBadChannel, subscribeDriveIn, toggleDriveIn } from './store';

/** The screen's side of the deal: whatever is on the dial is tried, and fails 4 s later unless it `works`. */
let works: (id: string) => boolean, tried: string[], stop: () => void, playing: string | null;
beforeEach(() => {
  vi.useFakeTimers(); localStorage.clear();
  tried = []; playing = null;
  let on = '', timer: ReturnType<typeof setTimeout>;
  const screen = () => {
    const { on: active, dial, tries } = getDriveIn(), key = `${active}:${dial.id}:${tries}`;
    if (key === on) return;
    on = key; clearTimeout(timer); playing = null;
    if (!active) return;
    tried.push(dial.id);
    timer = setTimeout(() => { if (works(dial.id)) { playing = dial.id; channelPlays(); } else skipBadChannel(); }, 4000);
  };
  const off = subscribeDriveIn(screen);
  stop = () => { off(); clearTimeout(timer); };
  loadDriveIn('rider');
});
afterEach(() => { stop(); loadDriveIn(null); vi.useRealTimers(); });

const wait = (s: number) => vi.advanceTimersByTime(s * 1000);
const up = () => true, down = () => false;

it('goes back to the rider\'s channel by itself after a drop, however long', () => {
  works = up; toggleDriveIn(); wait(5); flipChannel(1); flipChannel(1); wait(5);
  expect(playing).toBe('animals');
  for (const s of [60, 90, 600]) {
    works = down; skipBadChannel(); wait(s);
    expect(playing).toBeNull();
    works = up; wait(25);
    expect(playing).toBe('animals');
    expect(getDriveIn().dial.bad).toEqual([]);   // every channel is back on the dial
  }
});

it('moves on when the rider\'s channel ended during the drop', () => {
  works = up; toggleDriveIn(); wait(5);
  works = down; skipBadChannel(); wait(100);
  works = (id) => id !== 'live'; wait(40);
  expect(playing).toBe('comedy'); expect(getDriveIn().dial.bad).toEqual(['live']);
  const { flips } = getDriveIn(); wait(300);
  expect(getDriveIn().flips).toBe(flips); expect(playing).toBe('comedy');
});

it('tries one channel at a time while the line is down, without flipping through them', () => {
  works = down; toggleDriveIn(); wait(4 * CHANNELS.length);
  const { flips } = getDriveIn();
  expect(tried).toEqual(CHANNELS.map((c) => c.id));
  tried.length = 0; wait(600);
  expect(getDriveIn().flips).toBe(flips);
  expect(tried.length).toBeGreaterThan(20); expect(tried.length).toBeLessThan(40);
  expect(new Set(tried).size).toBe(CHANNELS.length);
});

it('keeps skipping a channel that was dead before the drop', () => {
  works = (id) => id !== 'comedy'; toggleDriveIn(); wait(5); flipChannel(1); wait(9);
  expect(playing).toBe('animals');
  works = down; skipBadChannel(); tried.length = 0; wait(600);
  expect(tried.length).toBeGreaterThan(20); expect(tried).not.toContain('comedy');
  works = (id) => id !== 'comedy'; wait(25);
  expect(playing).toBe('animals'); expect(getDriveIn().dial.bad).toEqual(['comedy']);
});

it('goes on at once when the rider presses Next or Previous', () => {
  works = down; toggleDriveIn(); wait(300 + 4 * CHANNELS.length);
  const { dial, flips } = getDriveIn(), i = CHANNELS.findIndex((c) => c.id === dial.id), n = CHANNELS.length;
  works = up; tried.length = 0; flipChannel(1);
  const chosen = CHANNELS[(i + 1) % n].id;
  expect(tried).toEqual([chosen]); expect(getDriveIn().flips).toBe(flips + 1);
  wait(4); expect(playing).toBe(chosen);   // the one they chose, not the one from before
  flipChannel(-1); wait(4); expect(playing).toBe(dial.id);
});

it('stops trying when the Drive-In is off', () => {
  works = down; toggleDriveIn(); wait(200); toggleDriveIn(); tried.length = 0; wait(600);
  expect(tried).toEqual([]);
});
