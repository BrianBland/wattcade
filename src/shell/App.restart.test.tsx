// @vitest-environment jsdom
// The real App and GameHost: only a Restart tells the player that the same music is about to start again.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';

const m = vi.hoisted(() => {
  const log: string[] = [], engine = { load: () => log.push('load'), preload: () => {}, setVolume: () => {}, setFx: () => {}, start: async () => {}, pause: () => {}, resume: () => {}, getState: () => 'playing', stop: (again?: boolean) => log.push(again ? 'stop, again' : 'stop') };
  return { log, engine, entered: () => {}, session: { idle: () => new Set(), frame: () => {}, pause: () => {}, resume: () => {}, media: {}, ctx: { bike: () => ({}) }, sim: { snapshot: () => ({}), isOver: () => false, inMenu: () => false, receive: () => {} } } };
});
vi.mock('./services', () => ({ restoreSavedSetup: async () => {}, listProfiles: async () => [], lastProfileId: async () => null, takePendingRide: () => null, bindDebugInput: () => () => {},
  rememberProfile: vi.fn(), unlockMedia: () => {}, WARMUP_CREDIT_S: 120, lobbySession: () => null, captureLobbyFrame: () => {}, stopLobby: () => null, abandonSession: () => {},
  finishSession: async (profile: Profile) => ({ profile, record: {}, award: { xpGained: 1 } }), saveSettings: async () => {},
  startSession: () => m.session, mediaEngine: () => m.engine, previewAward: () => null, takeLobbyFrame: () => null, getFake: () => false, activeSession: () => null, hasConnectedController: () => false, onSystem: () => () => {}, debugActions: { panic: () => {} },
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
const game = { id: 'cadenza', title: 'Cadenza', requires: { media: ['pcm'] }, loadRenderer: async () => ({ mount: () => {}, render: () => {}, unmount: () => m.log.push('unmount') }) } as unknown as GameModule;
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay }: { onPlay: (g: GameModule) => void }) => <button onClick={() => onPlay(game)}>play</button> }));
vi.mock('./media/MediaPicker', () => ({ MediaPicker: ({ onStart }: { onStart: (r: unknown) => void }) => <button onClick={() => onStart({ plan: {}, timeline: {} })}>own songs</button> }));
vi.mock('./screens/EntryChip', () => ({ EntryChip: () => null }));
import { App } from './App';

let host: HTMLElement;
const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
const shown = (label: string) => act(async () => { await vi.waitFor(() => expect(buttons()).toContain(label)); });
const tap = async (label: string) => { await shown(label); await act(async () => { host.querySelectorAll('button')[buttons().indexOf(label)]!.click(); }); };
beforeEach(async () => {
  m.log.length = 0; vi.stubGlobal('requestAnimationFrame', () => 1); vi.stubGlobal('cancelAnimationFrame', () => {}); vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.createElement('div'); document.body.append(host); await act(async () => render(<App />, host));
  for (const b of ['go on', 'go on', 'play', 'own songs']) await tap(b);
  await act(async () => { m.entered(); });
});
afterEach(async () => { await act(async () => render(null, host)); host.remove(); vi.unstubAllGlobals(); });

it('Restart keeps the music for the new ride; leaving for the menu lets it go', async () => {
  for (const b of ['start', 'pause', 'close help', 'restart']) await tap(b);
  await act(async () => { await vi.waitFor(() => expect(m.log.filter((x) => x === 'load')).toHaveLength(2)); });
  expect(m.log.filter((x) => x.startsWith('stop'))).toEqual(['stop, again']);
  await tap('leave');
  await shown('play');
  expect(m.log.filter((x) => x.startsWith('stop'))).toEqual(['stop, again', 'stop']);
});
