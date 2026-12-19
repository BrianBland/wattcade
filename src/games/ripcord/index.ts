import type { GameModule } from '../../contracts';
import { createSim } from './sim/game';
import { drawCard } from './card';

export const module: GameModule = {
  id: 'ripcord',
  title: 'RIPCORD',
  accent: '#ff405e',
  tags: ['intervals', 'sprint'],
  snapshotFormat: 2,
  blurb:
    '12 minutes to slay the Archbishop. Each button rerolls its matching soul. Keep the hand for repeated attacks or squeeze the right paddle to sacrifice all four for a finisher.',
  createSim,
  drawCard,
  async loadRenderer() {
    const { Renderer } = await import('./render/renderer');
    return new Renderer();
  },
};
