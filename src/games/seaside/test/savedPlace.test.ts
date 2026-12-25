// A saved ride is drawn ahead of time behind the menu. Nothing of that may be heard in the lobby, or seen by a rider who
// picks another chapter.
import { expect, it, vi } from 'vitest';
const sfx = vi.hoisted(() => ({ beds: vi.fn(), voices: vi.fn() }));
vi.mock('../../../audio/sfx', async (load) => ({ ...(await load<object>()), sfxGraph: () => ({ ctx: { currentTime: 0 } }), setAmbient: sfx.beds, stopAmbient: () => {}, play: () => {} }));
vi.mock('../../../audio/voices', () => ({ setVoice: sfx.voices, stopVoices: () => {} }));
import { createGameSession, NullInput, testProfile } from '../../../core';
import type { Profile } from '../../../contracts';
import { module } from '../index';
import { SeasideRenderer } from '../render/renderer';
import { SeasideSound } from '../render/sound';
import type { SeasideSnapshot } from '../sim/types';

const saved = (sceneId: string, progress: number): Profile => ({ ...testProfile(), gameData: { seaside: { v: 1, rides: 0, chapterSelect: true, checkpoint: { sceneId, progress } } } });
const session = (p: Profile, simOpts?: Record<string, unknown>) => createGameSession({ game: module, profile: p, input: new NullInput(), fake: {}, ...(simOpts ? { simOpts } : {}) });
const snap = (s: ReturnType<typeof session>) => s.sim.snapshot() as SeasideSnapshot;

/** How loud everything is after one update. */
const heard = () => [...sfx.beds.mock.calls.map((c) => c[1] as number), ...sfx.voices.mock.calls.map((c) => (c[1] as { gain: number }).gain)].filter((v) => v > 0).length;

it('plays nothing of a saved shop while the rider is still in the lobby', () => {
  const s = session(saved('shop1', 0.1), { skipMenu: true }), sound = new SeasideSound();
  expect(snap(s).shop).not.toBeNull();
  sound.update(snap(s), null, 0, 0);
  expect(heard()).toBe(0);
  s.step(2);
  sound.update(snap(s), null, 0.05, 0.05);
  expect(heard()).toBeGreaterThan(0); // in the shop itself Lou's radio plays
  sfx.beds.mockClear(); sfx.voices.mockClear();
  sound.update(snap(s), null, 0, 0.05);
  expect(heard()).toBeGreaterThan(0); // also while paused, as ever
});

/** What the renderer does with its world when the ride drawn ahead (`at`) is followed by line `pick` of the menu: 'kept' or 'from nothing'. */
function leaving(at: [string, number], pick: number) {
  const r = new SeasideRenderer() as unknown as { leaveMenu(s: SeasideSnapshot): void; dropSets(): void; ensureView(w: string): unknown; view: unknown };
  const calls: string[] = [];
  r.view = { setWorld: (_: unknown, anew: boolean) => calls.push(anew ? 'from nothing' : 'kept') };
  r.dropSets = () => { calls.push('sets dropped'); };
  r.leaveMenu(snap(session(saved(...at), { skipMenu: true }))); // the frame drawn ahead
  const s = session(saved(...at));
  for (let i = 0; i < 5; i++) { s.step(1); r.leaveMenu(snap(s)); }
  expect(snap(s).menu).not.toBeNull();
  s.sim.receive!({ type: 'menu', index: pick }); s.step(1);
  expect(snap(s).menu).toBeNull();
  r.leaveMenu(snap(s)); r.ensureView('coast');
  for (let i = 0; i < 100; i++) { s.step(1); r.leaveMenu(snap(s)); }
  r.ensureView('coast');
  return calls;
}

it('keeps what was drawn ahead when the rider continues, and starts from nothing when they pick another place', () => {
  expect(leaving(['highway', 0.5], 0)).toEqual(['kept', 'kept']);
  expect(leaving(['eyesOpen', 0.4], 0)).toEqual(['kept', 'kept']);
  expect(leaving(['highway', 0.5], 1)).toEqual(['sets dropped', 'from nothing', 'kept']); // Morning, from the top
  expect(leaving(['eyesOpen', 0.4], 2)).toEqual(['sets dropped', 'from nothing', 'kept']); // the same scene from its start
});
