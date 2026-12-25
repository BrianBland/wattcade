// @vitest-environment jsdom
// The ride's draw loop skips pictures only for games that ask for it (GameRenderer.still).
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../../contracts';
const mocks = vi.hoisted(() => {
  const bike = { t: 0, connected: { trainer: true, hr: false, controller: false } };
  const state = { acc: 0, over: false, menu: false };
  return {
    bike, state, raf: vi.fn((_cb: FrameRequestCallback) => 1), system: null as null | ((a: string) => void), resized: null as null | (() => void),
    session: {
      frame: vi.fn((dt: number) => { for (state.acc += dt; state.acc >= 1 / 30 - 1e-6; state.acc -= 1 / 30) bike.t += 1 / 30; }),
      idle: vi.fn(() => new Set()), pause: vi.fn(), resume: vi.fn(), ctx: { bike: () => bike },
      sim: { snapshot: () => ({}), isOver: () => state.over, inMenu: () => state.menu, receive: vi.fn() },
    },
  };
});
vi.mock('../services', () => ({ startSession: () => mocks.session, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: vi.fn(), hasConnectedController: () => false, onSystem: (fn: (a: string) => void) => { mocks.system = fn; return () => {}; }, debugActions: { panic: vi.fn() }, input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({ held: new Set(), paddleL: 0, paddleR: 0 }) } }));
vi.mock('../fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('../hud/HudLayer', () => ({ HudLayer: () => null }));
vi.mock('./PauseMenu', () => ({ pauseTailStart: () => 5, PauseMenu: () => null }));
vi.mock('../game/GameIntro', () => ({ GameIntro: ({ onStart }: { onStart: () => void }) => h('button', { onClick: onStart }, 'Start game'), IntroHelp: () => null }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn(), achievementToast: vi.fn() }));
vi.mock('../../debug/flag', () => ({ loadFlag: () => false, saveFlag: vi.fn() }));
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn(), unlockAudio: vi.fn() }));
import { GameHost } from './GameHost';
import { HUD_LAYOUT_EVENT } from '../hud/insets';

let container: HTMLDivElement, renderer: GameRenderer, now: number;
beforeEach(() => {
  vi.clearAllMocks(); mocks.bike.t = 0; mocks.state.acc = 0; mocks.state.over = mocks.state.menu = false; now = performance.now();
  vi.stubGlobal('requestAnimationFrame', mocks.raf); vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { mocks.resized = cb; } observe() {} disconnect() {} });
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.unstubAllGlobals(); });

/** Runs `n` refreshes at 60 Hz and returns how many of them drew. */
async function refresh(n: number) {
  const draws = vi.mocked(renderer.render).mock.calls.length;
  await act(async () => { for (let i = 0; i < n; i++) (mocks.raf.mock.calls.at(-1)![0])(now += 1000 / 60); });
  return vi.mocked(renderer.render).mock.calls.length - draws;
}
async function start(still?: GameRenderer['still']) {
  renderer = { mount: vi.fn(), setInsets: vi.fn(), resize: vi.fn(), render: vi.fn(), unmount: vi.fn(), ...(still ? { still } : {}) };
  const game = { id: 'towerdefense', title: 'Test game', loadRenderer: async () => renderer } as unknown as GameModule;
  await act(async () => { render(<GameHost game={game} profile={{ level: 1, settings: {} } as Profile} onQuit={() => {}} onAbandon={() => {}} onRestart={() => {}} onSave={() => {}} />, container); });
  await vi.waitFor(() => expect(mocks.raf).toHaveBeenCalled());
  expect(await refresh(30)).toBe(30); // the controls card: every refresh, whatever the game asks for
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  await refresh(2);
}
const pause = () => act(async () => mocks.system!('pause'));

it('draws a game that asks for nothing at every refresh, riding and paused', async () => {
  await start();
  expect(await refresh(120)).toBe(120);
  await pause(); expect(await refresh(600)).toBe(600);
});
it("draws a 'steps' game once per step and keeps the sim's own pace", async () => {
  await start('steps');
  mocks.session.frame.mockClear();
  expect(await refresh(120)).toBe(60);
  expect(mocks.session.frame).toHaveBeenCalledTimes(120); // the sim is still asked every refresh
});
it('draws a paused game ten times a second once it has settled, and at once on resume', async () => {
  await start('paused');
  expect(await refresh(120)).toBe(120);
  await pause(); expect(await refresh(180)).toBe(180);
  expect(await refresh(600)).toBe(100);
  mocks.session.frame.mockClear(); await pause(); expect(await refresh(60)).toBe(60);
  expect(Math.max(...mocks.session.frame.mock.calls.map(([dt]) => dt))).toBeLessThan(0.02); // no longer step than a refresh
});
it.each<[string, () => void]>([
  ['a new HUD layout', () => window.dispatchEvent(new Event(HUD_LAYOUT_EVENT))],
  ['a resize', () => mocks.resized!()],
  ['a restored graphics context', () => container.querySelector('.mount')!.appendChild(document.createElement('canvas')).dispatchEvent(new Event('webglcontextrestored'))],
  ['a touch', () => container.querySelector('.mount')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
])('redraws a paused game at the next refresh after %s', async (_, change) => {
  await start('paused'); await pause(); await refresh(240);
  while (!(await refresh(1))) { /* up to a picture, so the next is not due by itself */ }
  expect(await refresh(1)).toBe(0);
  change();
  expect(await refresh(100)).toBe(100);
});
it("slows down over a pause in the game's own menu, but not in the menu itself", async () => {
  mocks.state.menu = true; await start('steps');
  expect(await refresh(60)).toBe(60);
  await pause(); expect(await refresh(180)).toBe(180); expect(await refresh(600)).toBe(100);
  await pause(); expect(await refresh(60)).toBe(60);
});
it('draws the ending at every refresh', async () => {
  await start('steps'); mocks.state.over = true;
  expect(await refresh(40)).toBe(40);
});
