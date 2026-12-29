// @vitest-environment jsdom
// The app when a ride can't be saved now: it says so once and goes on, and a ride that is saved later is credited then.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile, SessionRecord } from '../contracts';

const m = vi.hoisted(() => ({ entered: () => {}, fails: true, said: [] as string[], warmup: null as unknown, run: 0, late: [] as unknown[] }));
const rider = { id: 'rider', level: 1, xp: 10, settings: {} } as unknown as Profile;
const credit = (xp: number): Credit => ({ record: { durationS: 600, startedAt: xp } as SessionRecord, award: { xpGained: xp, newItems: [], picks: 0 } as unknown as Credit['award'], profile: { ...rider, xp } });
const save = async () => { if (m.fails) throw new RideWaits(); for (const c of m.late.splice(0)) lateRide(c as Credit); return credit(300); };
vi.mock('./services', () => ({ restoreSavedSetup: async () => {}, listProfiles: async () => [], lastProfileId: async () => null, takePendingRide: () => null, bindDebugInput: () => () => {},
  rememberProfile: vi.fn(), unlockMedia: () => {}, WARMUP_CREDIT_S: 120, lobbySession: () => null, captureLobbyFrame: () => {}, stopLobby: () => m.warmup, abandonSession: () => {}, lobbyIsReal: () => !!m.warmup, lobbyActiveSeconds: () => 600,
  finishSession: () => save(), creditRide: (r: SessionRecord | null) => save().then((c) => r && c) }));
vi.mock('./drivein/store', () => ({ handleChannelPress: () => false, loadDriveIn: () => {}, setDriveInVisible: () => {} }));
vi.mock('./menuInput', () => ({ setMenuGate: () => {} }));
vi.mock('../audio/sfx', () => ({ play: () => {}, unlockAudio: () => {}, installAudioUnlock: () => () => {} }));
vi.mock('./game/prewarm', () => ({ prewarmGame: async () => ({}), cancelPrewarm: () => {} }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: ({ onEntered }: { onEntered: () => void }) => { m.entered = onEntered; return null; } }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));
vi.mock('./components/FullscreenButton', () => ({ FullscreenButton: () => null }));
vi.mock('./components/Toasts', () => ({ Toasts: () => null, toast: (t: string) => { m.said.push(t); } }));
vi.mock('./screens/Connect', () => ({ Connect: ({ onDone }: { onDone: () => void }) => <button onClick={onDone}>go on</button> }));
vi.mock('./screens/ProfilePicker', () => ({ ProfilePicker: ({ onPick }: { onPick: (p: Profile) => void }) => <button onClick={() => onPick(rider)}>rider</button> }));
vi.mock('./screens/ArcadeMenu', () => ({ ArcadeMenu: ({ onPlay, onEndRide, profile }: { onPlay: (g: GameModule) => void; onEndRide: () => void; profile: Profile }) => <><i>{profile.xp} XP</i><button onClick={() => onPlay({ id: 'penrose', title: 'A game' } as GameModule)}>play</button><button onClick={onEndRide}>end warm-up</button></> }));
vi.mock('./screens/EntryChip', () => ({ EntryChip: () => null }));
vi.mock('./screens/GameHost', async () => { const { useState } = await import('preact/hooks'); return { GameHost: ({ onQuit, onRestart }: { onQuit: () => void; onRestart: () => void }) => { const [run] = useState(() => ++m.run); return <><i>ride {run}</i><button onClick={onQuit}>end ride</button><button onClick={onRestart}>restart</button></>; } }; });
vi.mock('./screens/Summary', () => ({ Summary: ({ award }: { award: { xpGained: number } }) => <i>summary {award.xpGained}</i> }));
import { App } from './App';
import { lateRide, RideWaits, waiting, type Credit } from './saveAgain';

let host: HTMLElement;
const SAID = 'Ride not saved yet · keep the app open, it is saved with your next one';
const shown = async (text: string) => { for (let i = 0; i < 150 && !host.textContent!.includes(text); i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); expect(host.textContent).toContain(text); };
const tap = async (label: string) => { await shown(label); await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === label)!.click(); }); };
const enter = async () => { await tap('play'); await act(async () => { m.entered(); }); };
beforeEach(async () => {
  m.fails = true; m.said = []; m.run = 0; m.warmup = null; m.late = []; waiting.length = 0;
  host = document.createElement('div'); document.body.append(host); await act(async () => render(<App />, host));
  await tap('go on'); await tap('rider');
});
afterEach(async () => { await act(async () => render(null, host)); host.remove(); });

it('End ride goes to the menu, without XP and with one message', async () => {
  await enter(); await tap('end ride'); await shown('play');
  expect(host.textContent).toContain('10 XP'); expect(m.said).toEqual([SAID]);
});
it('Restart starts the next ride; ending that one credits both', async () => {
  await enter(); await shown('ride 1'); await tap('restart'); await shown('ride 2'); expect(m.said).toEqual([SAID]);
  m.fails = false; m.late = [credit(200)]; await tap('end ride'); await shown('summary 300');
  expect(m.said.slice(1)).toEqual(['Saved your earlier ride: 10:00 · +200 XP']);
});
it('a warm-up that can not be saved does not keep the rider out of the game', async () => {
  m.warmup = { durationS: 600 }; await enter(); await shown('ride 1'); expect(m.said).toEqual([SAID]);
});
it('End ride on the menu leads on, and tries again with rides that wait, also when there is no new one', async () => {
  m.warmup = { durationS: 600 }; await tap('end warm-up'); await shown('rider'); expect(m.said).toEqual([SAID]);
  await tap('rider'); m.warmup = null; m.fails = false; m.late = [credit(200)]; waiting.push({ record: {} as SessionRecord, real: true });
  await tap('end warm-up'); await shown('rider'); expect(m.said.slice(1)).toEqual(['Saved your earlier ride: 10:00 · +200 XP']);
});
