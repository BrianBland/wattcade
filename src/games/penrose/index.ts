import type { GameModule } from '../../contracts';
import { createPenroseSim } from './sim/sim';
import type { PenroseSave } from './sim/types';
import { drawCard } from './card';
import { achievements } from './achievements';

export const module: GameModule = {
  id: 'penrose',
  accent: '#c9b6ff',
  title: 'Penrose Pedals',
  blurb: 'Impossible roads and machines you drive with your legs. Turn the world until two roads meet, and the wheel rides across.',
  tags: ['zone2'],
  snapshotFormat: 3, // 3: a hidden reflection road is marked by isReflection alone
  liveCheckpoint: 'on a holding loop',
  achievements,
  drawCard,
  progressLine(save) {
    const s = save as Partial<PenroseSave> | undefined;
    const n = Array.isArray(s?.done) ? s.done.length : 0;
    return n ? `${n} level${n === 1 ? '' : 's'} solved` : null;
  },
  createSim(ctx, opts) {
    return createPenroseSim(ctx, opts as Record<string, unknown> | undefined);
  },
  async loadRenderer() {
    const { PenroseRenderer } = await import('./render/renderer');
    return new PenroseRenderer();
  },
};
