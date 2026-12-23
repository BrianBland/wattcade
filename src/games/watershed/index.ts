import type { GameModule } from '../../contracts';
import { achievements } from './achievements';
import { createWatershedSim, type WatershedOpts } from './sim/sim';
import { drawCard, progressLine } from './card';

export const module: GameModule = {
  achievements,
  id: 'watershed',
  accent: '#2de2a6',
  title: 'Watershed',
  blurb: 'You are the river. ERG sets how much water you are; your cadence decides if it carves gorges or races silt to the sea.',
  progressLine, drawCard,
  tags: ['erg', 'intervals'],
  requires: { erg: true },
  chrome: {
    hud: 'mark',
    mark: { color: '#fff', edge: '#0f3a2c', radius: 4 },
    sides: { left: 'left', right: 'right', edges: true }, // dragging the middle moves the camera
  },
  createSim(ctx, opts) {
    return createWatershedSim(ctx, opts as WatershedOpts | undefined);
  },
  async loadRenderer() {
    const { WatershedRenderer } = await import('./render/renderer');
    return new WatershedRenderer();
  },
};
