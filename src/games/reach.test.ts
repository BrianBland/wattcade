import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { importGraph } from '../../scripts/cards-key';
import { ARCADE_IDS } from './ids';
import { games } from './registry';

// `vitest --changed` (npm run check:fast) follows imports. One import of the registry from the ride-test helper once made
// every game's change rerun every other game's rides.
it('ride tests load only their own game', () => {
  const reached = importGraph([resolve('src/games/scenarioTests.ts')], () => false);
  expect(reached).toContain(resolve('src/progression/awardFrom.ts'));
  expect(reached).not.toContain(resolve('src/games/registry.ts'));
});

it('ARCADE_IDS are the finished games', () => expect(games.map((g) => g.id)).toEqual([...ARCADE_IDS]));
