// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { GameModule, Profile } from '../../contracts';
import { createGameSession, NullInput } from '../../core';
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

it('gets every other game ready for exactly what it always did', () => {
  for (const g of allGames) if (g.id !== 'seaside') {
    const asked: PropertyKey[] = [];
    const spied: GameModule = { ...g, createSim: (ctx, o) => g.createSim(ctx, new Proxy(o ?? {}, { get: (t, k) => { asked.push(k); return Reflect.get(t, k); }, has: (t, k) => { asked.push(k); return Reflect.has(t, k); }, ownKeys: (t) => { asked.push('skipMenu'); return Reflect.ownKeys(t); } })) };
    createGameSession({ game: spied, profile: profile(), input: new NullInput(), fake: {}, simOpts: { skipMenu: true } }).sim.snapshot();
    expect(asked, g.id).not.toContain('skipMenu');
  }
});
