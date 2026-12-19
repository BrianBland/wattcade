import type { GameModule } from '../../contracts';
import { achievements } from './achievements';
import { createDungeonSim, type DungeonOpts } from './sim/sim';
import { drawCard, progressLine } from './card';

export const module: GameModule = {
  achievements,
  id: 'dungeon',
  // 3: Hero Archetypes and 3-branch Diablo skill trees
  snapshotFormat: 3,
  accent: '#b26bff',
  title: 'Purgatour',
  blurb: 'Pedal-powered dungeon crawl: your hero fights on its own and your watts hit harder. Pick a rider type to shape the workout, grow 3 skill trees, and sprint to break bosses.',
  progressLine, drawCard,
  tags: ['zone2', 'intervals', 'sprint', 'erg'],
  createSim(ctx, opts) {
    return createDungeonSim(ctx, opts as DungeonOpts | undefined);
  },
  async loadRenderer() {
    const m = await import('./render/renderer');
    return m.createRenderer();
  },
};
