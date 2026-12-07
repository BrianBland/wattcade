import type { GameModule } from '../../contracts';
import { achievements } from './achievements';
import { drawCard } from './card';
import { ROSTER } from './sim/roster';
import { createSpinFuSim } from './sim/sim';
import type { SpinFuOpts, SpinFuSave } from './sim/types';

export const module: GameModule = {
  id: 'spinfu',
  title: 'Spin-Fu',
  accent: '#ff3b7d',
  blurb:
    'Wacky Japanese game-show workout! Your bike wheel spins absurd weapons 1:1 with your pedals—light gear to slice fast, heavy gear to smash big. Zero buttons, endless show.',
  tags: ['intervals', 'sprint'],
  snapshotFormat: 16,
  liveCheckpoint: 'between waves',
  achievements,
  drawCard,
  progressLine(raw) {
    const s = raw as Partial<SpinFuSave> | undefined;
    if (!s?.bestWaves && !s?.bestScore) return null;
    const cleared = s.pairingsCleared?.length ?? 0;
    const secrets = s.discoveredSecrets?.length ?? 0;
    const catches = s.caughtSpecies?.length ?? 0;
    const meta =
      cleared > 0
        ? ` · ${cleared}/${ROSTER.length} acts${catches > 0 ? ` · ${catches} catches` : ''}${secrets > 0 ? ` · ★${secrets}` : ''}`
        : '';
    return `Best ${s.bestWaves ?? 0} waves · ${(s.bestScore ?? 0).toLocaleString()} pts${meta}`;
  },
  createSim(ctx, opts) {
    return createSpinFuSim(ctx, opts as SpinFuOpts | undefined);
  },
  async loadRenderer() {
    const { SpinFuRenderer } = await import('./render/renderer');
    return new SpinFuRenderer();
  },
};
