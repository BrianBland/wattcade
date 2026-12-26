// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../../contracts';
import { allGames } from '../../games/registry';
import { defaultProfile } from '../../progression';

vi.mock('../services', () => ({ hasConnectedController: () => false, input: { state: () => ({ held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0 }) } }));
import { cancelPrewarm, prewarmGame } from './prewarm';

afterEach(cancelPrewarm);
const profile = (gameData: Profile['gameData'] = {}): Profile => ({ ...defaultProfile('R'), id: 'p1', gameData });
/** `game` with a renderer that only remembers what it is asked to get ready for. */
const watched = (game: GameModule, seen: unknown[]) => ({ ...game, loadRenderer: async () => ({ mount() {}, render() {}, unmount() {}, prepare: async (s: unknown) => { seen.push(structuredClone(s)); } }) }) as unknown as GameModule;
const seaside = allGames.find((g) => g.id === 'seaside')!;

it('gets the saved place ready behind Seaside\'s menu, and changes nothing in the save', async () => {
  const save = { v: 1, rides: 0, chapterSelect: false, checkpoint: { sceneId: 'shop1', progress: 0.1 }, coins: 42 }, p = profile({ seaside: save }), before = structuredClone(p), seen: Array<{ menu: unknown; sceneId: string }> = [];
  await prewarmGame(watched(seaside, seen), p);
  expect(seen).toHaveLength(1);
  expect(seen[0].menu).toBeNull();
  expect(seen[0].sceneId).toBe('shop1');
  expect(p).toEqual(before);
});

it('starts every other game with exactly the options it always got', async () => {
  const got: Record<string, unknown[]> = {};
  for (const g of allGames) {
    got[g.id] = [];
    await prewarmGame({ ...watched(g, []), createSim: (_, o) => { got[g.id].push(o); throw new Error('seen'); } }, profile());
  }
  const { seaside: ours, ...others } = got;
  expect(ours).toEqual([{ seed: expect.any(Number), skipMenu: true }]);
  expect(Object.keys(others).length).toBeGreaterThan(10);
  for (const [id, os] of Object.entries(others)) expect(os, id).toEqual([{ seed: expect.any(Number) }]);
});
