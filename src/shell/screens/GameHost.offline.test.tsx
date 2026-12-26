// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../../contracts';
const mocks = vi.hoisted(() => ({
  session: { frame: vi.fn(), idle: vi.fn(() => new Set()), pause: vi.fn(), resume: vi.fn(), ctx: { bike: () => ({}) }, sim: { snapshot: () => ({}), isOver: () => false, inMenu: () => false, menuActions: () => [], receive: vi.fn() } },
}));
vi.mock('../services', () => ({ startSession: () => mocks.session, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: vi.fn(), hasConnectedController: () => false, onSystem: () => () => {}, debugActions: { panic: vi.fn() }, input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({}) } }));
vi.mock('../fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('../hud/HudLayer', () => ({ HudLayer: () => null }));
vi.mock('../components/Toasts', () => ({ toast: vi.fn(), achievementToast: vi.fn() }));
vi.mock('../../audio/sfx', () => ({ duckAmbient: vi.fn(), play: vi.fn(), unlockAudio: vi.fn() }));
import { NoConnection } from '../../live/client';
import { GameHost } from './GameHost';

let container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  container = document.createElement('div'); document.body.appendChild(container);
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const later = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it('waits for the connection, says so, and starts by itself; leaving ends the waiting', async () => {
  let up = false; const renderer = { mount: vi.fn(), render: vi.fn(), unmount: vi.fn() };
  const loadRenderer = vi.fn(async () => { if (!up) throw new NoConnection("Dynamo Defense couldn't load: no connection."); return renderer; });
  const game = { id: 'towerdefense', title: 'Dynamo Defense', loadRenderer } as unknown as GameModule;
  const open = () => act(async () => { render(<GameHost game={game} profile={{ level: 1, settings: {} } as unknown as Profile} onQuit={() => {}} onAbandon={() => {}} onRestart={() => {}} onSave={() => {}} />, container); });
  await open(); await later(20_000);
  expect(container.textContent).toContain('No connection. Your ride starts when it is back.');
  expect(container.textContent).not.toContain('Could not start the ride');
  up = true; await later(5000);
  expect(renderer.mount).toHaveBeenCalledTimes(1); expect(container.textContent).toContain('Start ride');
  await act(async () => render(null, container));

  up = false; loadRenderer.mockClear(); await open(); await later(4000);
  expect(loadRenderer.mock.calls.length).toBeGreaterThan(1);
  await act(async () => render(null, container)); loadRenderer.mockClear(); await later(60_000);
  expect(loadRenderer).not.toHaveBeenCalled(); expect(renderer.mount).toHaveBeenCalledTimes(1);
});
