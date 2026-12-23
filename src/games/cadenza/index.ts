import type { GameModule } from '../../contracts';
import { achievements } from './achievements';
import { createCadenzaSim, type CadenzaOpts } from './sim/sim';
import { drawCard, mediaPreview, progressLine } from './card';

export const module: GameModule = {
  achievements,
  id: 'cadenza',
  accent: '#ff2bd6',
  title: 'Cadenza',
  blurb: 'Ride your music. Builds climb, drops dive into sprints; steer through the beat and keep your shield up with your legs.',
  progressLine, drawCard, mediaPreview,
  tags: ['intervals', 'sprint'],
  requires: { media: ['pcm'] },
  chrome: {
    hud: 'mark',
    mark: { color: '#fff', edge: '#2b3cff', slantDeg: -12, radius: 1, font: "italic 900 26px/1 'Eurostile','Michroma','Orbitron','Avenir Next Condensed','Arial Narrow',sans-serif" },
    sides: { left: 'z', right: 'a' },
  },
  createSim(ctx, opts) {
    return createCadenzaSim(ctx, opts as CadenzaOpts | undefined);
  },
  async loadRenderer() {
    const { CadenzaRenderer } = await import('./render/renderer');
    return new CadenzaRenderer();
  },
};
