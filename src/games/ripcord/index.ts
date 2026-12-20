import type { GameModule } from '../../contracts';
import { createRipcord } from './sim/lobby';
import { progressLine } from './sim/meta';
import { drawCard } from './card';

export const module: GameModule = {
  id: 'ripcord',
  title: 'RIPCORD',
  accent: '#ff405e',
  tags: ['intervals', 'sprint'],
  snapshotFormat: 6, // 6: v4 souls (Rune slots, hand.form/glow, reel burn/fuse, tomes, rite, codex) and stakes
  liveCheckpoint: 'at the next district',
  progressLine,
  blurb:
    "Ride 20, 32 or 45 minutes through the dead god's city, pay each district's toll, then topple the War Temple. Each button rerolls its matching soul. Keep the hand for repeated attacks or squeeze the right paddle to sacrifice all four for a finisher.",
  createSim: createRipcord,
  drawCard,
  async loadRenderer() {
    const { Renderer } = await import('./render/renderer');
    return new Renderer();
  },
};
