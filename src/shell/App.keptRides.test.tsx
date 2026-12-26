// @vitest-environment jsdom
// At launch the app credits each ride that an earlier page left, and says so.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import type { Profile, SessionRecord } from '../contracts';

const m = vi.hoisted(() => ({ kept: [] as unknown[], fails: false, said: [] as string[] }));
vi.mock('./services', () => ({ restoreSavedSetup: async () => {}, listProfiles: async () => [], lastProfileId: async () => null, bindDebugInput: () => () => {}, unlockMedia: () => {},
  takePendingRide: async (credit: (r: SessionRecord) => Promise<unknown>) => { for (const r of m.kept) await credit(r as SessionRecord); },
  creditRide: async (record: SessionRecord): Promise<Credit> => { if (m.fails) throw new RideWaits(); return { record, award: { xpGained: record.durationS / 2 } as Credit['award'], profile: { id: 'rider' } as Profile }; } }));
vi.mock('../audio/sfx', () => ({ play: () => {}, unlockAudio: () => {}, installAudioUnlock: () => () => {} }));
vi.mock('./drivein/store', () => ({ handleChannelPress: () => false, loadDriveIn: () => {}, setDriveInVisible: () => {} }));
vi.mock('./warmup/WarmupStage', () => ({ WarmupStage: () => null }));
vi.mock('../debug/DebugOverlay', () => ({ DebugOverlay: () => null }));
vi.mock('./components/FullscreenButton', () => ({ FullscreenButton: () => null }));
vi.mock('./components/Toasts', () => ({ Toasts: () => null, toast: (t: string) => { m.said.push(t); } }));
vi.mock('./screens/Connect', () => ({ Connect: () => null }));
import { App } from './App';
import { RideWaits, type Credit } from './saveAgain';

const host = document.createElement('div');
const launch = async () => { m.said = []; await act(async () => render(<App />, host)); await act(async () => { await new Promise((r) => setTimeout(r, 20)); }); }; // effects run as the first act ends
afterEach(async () => { await act(async () => render(null, host)); });

it('a warm-up and a game', async () => {
  m.kept = [{ durationS: 300 }, { durationS: 1500 }]; await launch();
  expect(m.said).toEqual(['Saved your last ride: 5:00 · +150 XP', 'Saved your last ride: 25:00 · +750 XP']);
});
it('one that can not be saved now does not hold up the app', async () => {
  m.kept = [{ durationS: 300 }]; m.fails = true; await launch();
  expect(m.said).toEqual(['Ride not saved yet · keep the app open, it is saved with your next one']);
});
