// @vitest-environment jsdom
// One screen at a time: the old one is taken down before the next one starts, however early that is.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { useEffect, useReducer } from 'preact/hooks';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, GameRenderer, Profile } from '../contracts';
const mocks = vi.hoisted(() => ({ log: [] as string[], pad: null as null | object }));
vi.mock('./services', () => ({
  startSession: () => ({ idle: () => new Set(), frame: () => {}, pause: () => {}, resume: () => {}, ctx: { bike: () => ({ connected: {} }) }, sim: { snapshot: () => ({}), isOver: () => false, inMenu: () => false, receive: () => {} } }),
  previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, mediaEngine: () => {}, hasConnectedController: () => false, onSystem: () => () => {}, debugActions: { panic: () => {} },
  input: { attachKeyboard: () => () => {}, attachTouch: () => () => {}, state: () => ({ held: new Set() }), attachGamepad: () => { mocks.pad = {}; return () => { mocks.pad = null; }; } }, // one poller, like InputHub
}));
vi.mock('./fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('./hud/HudLayer', () => ({ HudLayer: () => null }));
vi.mock('./screens/PauseMenu', () => ({ pauseTailStart: () => 5, PauseMenu: () => null }));
vi.mock('./game/GameIntro', () => ({ GameIntro: () => null, IntroHelp: () => null }));
vi.mock('./components/Toasts', () => ({ toast: () => {}, achievementToast: () => {} }));
vi.mock('../debug/flag', () => ({ loadFlag: () => false, saveFlag: () => {} }));
vi.mock('../audio/sfx', () => ({ duckAmbient: () => {}, play: () => {}, unlockAudio: () => {} }));
import { GameHost } from './screens/GameHost';

let container: HTMLDivElement;
beforeEach(() => {
  mocks.log = []; mocks.pad = null; container = document.createElement('div'); document.body.appendChild(container);
  vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {}); // no paint until the clean-ups' own time limit
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(async () => { await act(async () => render(null, container)); container.remove(); vi.unstubAllGlobals(); });
const settle = () => new Promise((r) => setTimeout(r, 80));

it('Preact starts a screen that renders twice before it cleans up the one it replaced', async () => { // no longer so? then useScreenEffect can go
  let again = () => {};
  const Screen = ({ name }: { name: string }) => { again = useReducer((n: number) => n + 1, 0)[1] as () => void; useEffect(() => { mocks.log.push(`${name} up`); return () => { mocks.log.push(`${name} down`); }; }, []); return null; };
  render(<Screen key="a" name="a" />, container); await settle();
  render(<Screen key="b" name="b" />, container); again(); await settle();
  expect(mocks.log).toEqual(['a up', 'b up', 'a down']);
});
it('Restart takes the old game down before the new one is built, and the new one keeps the gamepad', async () => {
  const profile = { level: 1, settings: {} } as Profile, none = () => {};
  const game = { id: 'towerdefense', title: 'Test game', loadRenderer: async () => { const n = mocks.log.length; return { mount: () => mocks.log.push(`mount ${n}`), setInsets: none, resize: none, render: none, unmount: () => mocks.log.push(`unmount ${n}`) } as unknown as GameRenderer; } } as unknown as GameModule;
  const show = (run: number) => render(<GameHost key={run} game={game} profile={{ ...profile }} onQuit={none} onAbandon={none} onRestart={none} onSave={none} />, container);
  show(1); await settle(); expect(mocks.log).toEqual(['mount 0']);
  show(2); show(2); await settle(); // the riders are read again just before a restart, which renders the new screen twice
  expect(mocks.log).toEqual(['mount 0', 'unmount 0', 'mount 2']);
  expect(mocks.pad).not.toBeNull();
});
