// Regenerate the maps bundled with Dynamo Defense when the generator or the opening rides change.
import { writeFileSync } from 'node:fs';
import { CAMPAIGN, endlessMap, quickRide } from '../src/games/towerdefense/sim/campaign';
import { quickGrounds } from '../src/games/towerdefense/sim/unlocks';
import { generateLevel } from '../src/games/towerdefense/sim/generator';
import { specKey } from '../src/games/towerdefense/sim/baked';

function bake(file: string, specs: readonly ReturnType<typeof endlessMap>[]) {
  const maps = Object.fromEntries(specs.map(s => [
    specKey(s), { ...generateLevel(s.seed, { style: s.roadStyle, ground: s.ground, pads: s.pads }).level, name: s.name },
  ]));
  writeFileSync(new URL('../src/games/towerdefense/sim/' + file, import.meta.url), JSON.stringify(maps) + '\n');
}

bake('campaignLevels.json', CAMPAIGN);
const grounds = quickGrounds(0);
bake('starterLevels.json', [quickRide(1, 20, grounds), endlessMap(1, grounds)]);
