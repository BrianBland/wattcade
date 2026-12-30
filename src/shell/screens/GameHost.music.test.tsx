// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../../contracts';
import type { MediaRun } from '../types';
/** A music ride in the shell: `heard` is where the music is, `picture` where the ride is (it moves with session.frame). */
const m = vi.hoisted(() => {
  const s = { heard: 0, picture: 0, trim: 1 as number | null, state: 'playing', system: null as null | ((a: string) => void), raf: null as null | FrameRequestCallback };
  const session = {
    frame: vi.fn((dt: number) => { s.picture += dt * (s.trim ?? 1); }), idle: vi.fn(() => new Set()), pause: vi.fn(), resume: vi.fn(), ctx: { bike: () => ({}) },
    sim: { snapshot: () => ({}), isOver: () => false, receive: vi.fn() }, media: { positionS: () => s.picture, setTrim: (k: number | null) => { s.trim = k; } },
  };
  const engine = { load: vi.fn(), setVolume: vi.fn(), preload: vi.fn(), stop: vi.fn(), setFx: vi.fn(), debug: () => ({}), bufferProgress: () => null, start: vi.fn(async () => {}), pause: vi.fn(), resume: vi.fn(),
    getState: () => s.state, playing: () => s.state === 'playing', positionS: () => (s.state === 'starting' ? null : Math.max(0, s.heard)) };
  return { s, session, engine };
});
vi.mock('../services', () => ({ startSession: () => m.session, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: () => m.engine, hasConnectedController: () => false, onSystem: (fn: (a: string) => void) => { m.s.system = fn; return () => {}; }, debugActions: { panic: vi.fn() }, input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({}) } }));
vi.mock('../fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('../hud/HudLayer', () => ({ HudLayer: () => null, PauseHistory: () => null }));
vi.mock('./PauseMenu', () => ({ pauseTailStart: () => 5, PauseMenu: () => null }));
vi.mock('../game/GameIntro', () => ({ GameIntro: ({ onStart }: { onStart: () => void }) => h('button', { onClick: onStart }, 'Start game'), IntroHelp: () => null }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn(), achievementToast: vi.fn() }));
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn(), unlockAudio: vi.fn() }));
import { GameHost } from './GameHost';

let container: HTMLDivElement, now = 0; const draw = vi.fn();
/** Runs the shell's loop; the music plays on by `music` seconds a second. */
const frames = (n: number, dt = 1 / 60, music = 1) => act(async () => { for (let i = 0; i < n; i++) { now += dt * 1000; m.s.heard += dt * music; m.s.raf!(now); } });
beforeEach(async () => {
  vi.clearAllMocks(); Object.assign(m.s, { heard: -0.12, picture: 0, trim: 1, state: 'playing', raf: null });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { m.s.raf = cb; return 1; }); vi.stubGlobal('cancelAnimationFrame', vi.fn()); vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  container = document.createElement('div'); document.body.appendChild(container);
  const renderer = { mount: vi.fn(), render: draw, unmount: vi.fn() } as unknown as GameRenderer, game = { id: 'cadenza', title: 'Cadenza', loadRenderer: async () => renderer } as unknown as GameModule;
  await act(async () => { render(<GameHost game={game} profile={{ level: 1, settings: {} } as Profile} media={{ timeline: {}, plan: {} } as unknown as MediaRun} onQuit={() => {}} onAbandon={() => {}} onRestart={() => {}} onSave={() => {}} />, container); });
  await act(async () => { await vi.waitFor(() => expect(m.s.raf).not.toBeNull()); }); // loaded
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click()); now = performance.now();
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.unstubAllGlobals(); });

it('starts and resumes the ride on the music, not before it', async () => {
  await frames(6); expect(m.s.picture).toBe(0); // the music is still in its headroom: nothing is heard yet
  await frames(60); expect(Math.abs(m.s.picture - m.s.heard)).toBeLessThan(0.03);
  await act(async () => m.s.system!('pause')); await frames(10, 1 / 60, 0); const at = m.s.picture;
  m.s.heard -= 0.1; await act(async () => m.s.system!('pause')); // the player starts again a little before where it stopped
  draw.mockClear(); m.session.idle.mockClear();
  await frames(4); expect(m.s.picture).toBe(at); expect(m.session.idle).toHaveBeenCalledTimes(4); expect(draw).toHaveBeenCalledTimes(4); // the ride waits; bike, trainer and drawing go on
  await frames(60); expect(Math.abs(m.s.picture - m.s.heard)).toBeLessThan(0.03); expect(m.s.picture).toBeGreaterThan(at + 0.9);
});

it('plays out exactly the missing time after a stall of one long frame', async () => {
  await frames(120); m.s.heard += 0.7 - 1 / 60; await frames(1); await frames(1, 0.25, 0); // the browser reports the long frame one picture late
  expect(m.s.picture - m.s.heard).toBeLessThan(0.03); await frames(30); expect(Math.abs(m.s.picture - m.s.heard)).toBeLessThan(0.05);
});

it('keeps Pause working while the music has not come', async () => {
  m.s.state = 'starting'; await frames(120); expect(m.s.picture).toBe(0);
  expect(container.textContent).toContain('Preparing music');
  await act(async () => m.s.system!('pause')); expect(m.session.pause).toHaveBeenCalled();
  await act(async () => m.s.system!('pause')); m.s.state = 'playing'; await frames(60); expect(m.s.picture).toBeGreaterThan(0.5);
});
