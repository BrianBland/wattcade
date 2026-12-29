// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../contracts';

const m = vi.hoisted(() => ({ ready: vi.fn(), drop: vi.fn(), entered: () => {} }));
vi.mock('./services', () => ({ restoreSavedSetup: async () => {}, listProfiles: async () => [], lastProfileId: async () => null, takePendingRide: () => null, bindDebugInput: () => () => {},
  rememberProfile: vi.fn(), unlockMedia: () => {}, WARMUP_CREDIT_S: 120, lobbySession: () => null, captureLobbyFrame: () => {}, stopLobby: () => null, abandonSession: () => {}, readyMusic: m.ready, dropMusic: m.drop }));
vi.mock('./drivein/store', () => ({ handleChannelPress: () => false, loadDriveIn: () => {}, setDriveInVisible: () => {} }));
vi.mock('./menuInput', () => ({ setMenuGate: () => {} }));
vi.mock('../audio/sfx', () => ({ play: () => {}, installAudioUnlock: () => () => {} }));
vi.mock('./game/prewarm', () => ({ prewarmGame: async () => ({}), cancelPrewarm: () => {} }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: ({ onEntered }: { onEntered: () => void }) => { m.entered = onEntered; return null; } }));
vi.mock('./screens/GameHost', () => ({ GameHost: ({ onAbandon }: { onAbandon: () => void }) => <button onClick={onAbandon}>leave the game</button> }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));
vi.mock('./components/FullscreenButton', () => ({ FullscreenButton: () => null }));
vi.mock('./components/Toasts', () => ({ Toasts: () => null, toast: () => {} }));
vi.mock('./screens/Connect', () => ({ Connect: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>go on</button> }));
vi.mock('./screens/ProfilePicker', () => ({ ProfilePicker: ({ onPick }: { onPick: (p: Profile) => void }) => <button onClick={() => onPick({ id: 'rider' } as Profile)}>go on</button> }));
const game = { id: 'cadenza', title: 'Cadenza', requires: { media: ['pcm'] } } as unknown as GameModule;
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay }: { onPlay: (g: GameModule) => void }) => <button onClick={() => onPlay(game)}>play</button> }));
const online = { rolling: {} }, songs = {};
vi.mock('./media/MediaPicker', () => ({ MediaPicker: ({ onStart }: { onStart: (r: unknown) => void }) => <><button onClick={() => onStart(online)}>online mix</button><button onClick={() => onStart(songs)}>own songs</button></> }));
vi.mock('./screens/EntryChip', () => ({ EntryChip: ({ onCancel }: { onCancel: () => void }) => <button onClick={onCancel}>cancel</button> }));
import { App } from './App';

let host: HTMLElement;
const tap = (label: string) => act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click(); });
beforeEach(async () => { vi.clearAllMocks(); host = document.createElement('div'); document.body.append(host); await act(async () => render(<App />, host)); await tap('go on'); await tap('go on'); await tap('play'); });
afterEach(async () => { await act(async () => render(null, host)); host.remove(); });

it('an online mix downloads from Start on, once, and goes on into the game', async () => {
  await tap('online mix');
  expect(m.ready.mock.calls).toEqual([[online]]);
  await act(async () => { m.entered(); });
  expect(host.textContent).toContain('leave the game');
  expect([m.ready.mock.calls.length, m.drop.mock.calls.length]).toEqual([1, 0]);
  await tap('leave the game'); // also stops it for a game that failed to load and never got to its own stop
  expect([m.ready.mock.calls.length, m.drop.mock.calls.length]).toEqual([1, 1]);
});
it('cancelling, or the app going away, stops it', async () => {
  await tap('online mix'); await tap('cancel');
  expect(m.drop).toHaveBeenCalledTimes(1);
  await tap('play'); await tap('online mix'); await act(async () => render(null, host));
  expect(m.drop).toHaveBeenCalledTimes(2);
});
it("the rider's own songs load as before", async () => {
  await tap('own songs'); await tap('cancel');
  expect([m.ready.mock.calls.length, m.drop.mock.calls.length]).toEqual([0, 0]);
});
