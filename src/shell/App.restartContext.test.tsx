// @vitest-environment jsdom
// The real App and GameHost, opened with ?quickrestart: a Restart hands the game's graphics context to the new ride, and every
// way out gives it back. Without it, each ride has a context of its own.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { GameModule, Profile } from '../contracts';

const m = vi.hoisted(() => ({ entered: () => {}, session: { idle: () => new Set(), frame: () => {}, pause: () => {}, resume: () => {}, ctx: { bike: () => ({}) }, sim: { snapshot: () => ({}), isOver: () => false, inMenu: () => false, receive: () => {} } } }));
vi.mock('./services', () => ({ restoreSavedSetup: async () => {}, listProfiles: async () => [], lastProfileId: async () => null, takePendingRide: () => null, bindDebugInput: () => () => {},
  rememberProfile: vi.fn(), unlockMedia: () => {}, WARMUP_CREDIT_S: 120, lobbySession: () => null, captureLobbyFrame: () => {}, stopLobby: () => null, abandonSession: () => {},
  finishSession: async (profile: Profile) => ({ profile, record: {}, award: { xpGained: 1 } }), saveSettings: async () => {},
  startSession: () => m.session, mediaEngine: () => {}, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, hasConnectedController: () => false, onSystem: () => () => {}, debugActions: { panic: () => {} },
  input: { attachKeyboard: () => () => {}, attachGamepad: () => () => {}, attachTouch: () => () => {}, state: () => ({ held: new Set() }) } }));
vi.mock('./drivein/store', () => ({ handleChannelPress: () => false, loadDriveIn: () => {}, setDriveInVisible: () => {} }));
vi.mock('./menuInput', () => ({ setMenuGate: () => {} }));
vi.mock('../audio/sfx', () => ({ play: () => {}, duckAmbient: () => {}, unlockAudio: () => {}, installAudioUnlock: () => () => {} }));
vi.mock('./game/prewarm', () => ({ prewarmGame: async () => ({}), cancelPrewarm: () => {}, takeWarmGame: () => null }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: ({ onEntered }: { onEntered: () => void }) => { m.entered = onEntered; return null; } }));
vi.mock('./fakeKeysDom', () => ({ attachFakeKeys: () => () => {} }));
vi.mock('./hud/HudLayer', () => ({ HudLayer: ({ onControls }: { onControls: () => void }) => <button onClick={onControls}>pause</button>, PauseHistory: () => null }));
vi.mock('./game/GameIntro', () => ({ GameIntro: ({ onStart, onBack }: { onStart: () => void; onBack: () => void }) => <><button onClick={onStart}>start</button><button onClick={onBack}>leave</button></>, IntroHelp: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>close help</button> }));
vi.mock('./game/controlsSeen', async (real) => ({ ...await real<object>(), needsControls: () => true })); // the card, with its way back, on every start
vi.mock('./screens/PauseMenu', () => ({ pauseTailStart: () => 5, PauseMenu: ({ onRestart }: { onRestart: () => void }) => <button onClick={onRestart}>restart</button> }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));
vi.mock('./components/FullscreenButton', () => ({ FullscreenButton: () => null }));
vi.mock('./components/Toasts', () => ({ Toasts: () => null, toast: () => {}, achievementToast: () => {} }));
vi.mock('./screens/Connect', () => ({ Connect: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>go on</button> }));
vi.mock('./screens/ProfilePicker', () => ({ ProfilePicker: ({ onPick }: { onPick: (p: Profile) => void }) => <button onClick={() => onPick({ id: 'rider', level: 1, lastPlayed: {}, gameData: {}, settings: {} } as unknown as Profile)}>go on</button> }));
const rides: { gl: FakeGl; canvas: HTMLCanvasElement }[] = [];
const game = { id: 'lighthouse', title: 'A game', loadRenderer: async () => {
  let r: THREE.WebGLRenderer | undefined;
  return { mount: (el: HTMLElement) => { r = openRenderer('lighthouse', {}, (o) => new THREE.WebGLRenderer(o)); el.append(r.domElement); rides.push({ gl: r.getContext() as unknown as FakeGl, canvas: r.domElement }); }, render: () => {}, unmount: () => releaseRenderer(r) };
} } as unknown as GameModule;
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay }: { onPlay: (g: GameModule) => void }) => <button onClick={() => onPlay(game)}>play</button> }));
vi.mock('./screens/EntryChip', () => ({ EntryChip: () => null }));
import { App } from './App';
import { releaseRenderer } from '../games/kit/dispose';
import { openRenderer } from '../games/kit/keptContext';
import { fakeGl, type FakeGl } from '../games/kit/testGl';

let host: HTMLElement;
const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
const shown = (label: string) => act(async () => { await vi.waitFor(() => expect(buttons()).toContain(label)); });
const tap = async (label: string) => { await shown(label); await act(async () => { host.querySelectorAll('button')[buttons().indexOf(label)]!.click(); }); };
beforeEach(async () => {
  history.replaceState(null, '', '/?quickrestart');
  rides.length = 0; const of = new WeakMap<HTMLCanvasElement, FakeGl>();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) { if (!of.has(this)) of.set(this, fakeGl(this)); return of.get(this)!; } as never;
  vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {}); vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.createElement('div'); document.body.append(host); await act(async () => render(<App />, host));
  for (const b of ['go on', 'go on', 'play']) await tap(b);
  await act(async () => { m.entered(); });
});
afterEach(async () => { await act(async () => render(null, host)); host.remove(); vi.unstubAllGlobals(); });

it('Restart draws on in the context it has; leaving for the menu gives it back at once', async () => {
  for (const b of ['start', 'pause', 'close help', 'restart']) await tap(b);
  await act(async () => { await vi.waitFor(() => expect(rides).toHaveLength(2)); });
  const [a, b] = rides as [typeof rides[0], typeof rides[0]];
  expect(b.gl === a.gl).toBe(true); expect(b.gl.lost).toBe(false); expect(b.canvas.isConnected).toBe(true);
  await tap('leave');
  await shown('play');
  expect(b.gl.lost).toBe(true); expect([b.canvas.width, b.canvas.isConnected]).toEqual([1, false]);
});

it('without ?quickrestart, a Restart ends one context and makes another', async () => {
  history.replaceState(null, '', '/');
  for (const b of ['start', 'pause', 'close help', 'restart']) await tap(b);
  await act(async () => { await vi.waitFor(() => expect(rides).toHaveLength(2)); });
  const [a, b] = rides as [typeof rides[0], typeof rides[0]];
  expect(b.gl === a.gl).toBe(false); expect(b.gl.lost).toBe(false); expect(b.canvas.isConnected).toBe(true);
  expect(a.gl.lost).toBe(true); expect([a.canvas.width, a.canvas.isConnected]).toEqual([1, false]);
});
