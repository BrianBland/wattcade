import type { GameModule } from '../../contracts';
import { achievements } from './achievements';
import { createTdSim, type TdOpts } from './sim/sim';
import { progressLine } from './card';

export const module: GameModule = {
  achievements,
  id: 'towerdefense',
  accent: '#00f0ff',
  title: 'Dynamo Defense',
  // Unified bottom cockpit shows live watts, cadence, tier ladder, weapon buttons and radar;
  // minimal chrome drops the shell's bottom bar and keeps one brass corner Menu button + Coach captions.
  chrome: {
    hud: 'minimal',
    menu: { background: '#201a13ee', color: '#ffdb8e', ink: '#6e5130', label: '', radius: 5 },
  },
  liveCheckpoint: 'in the Garage, between runs',
  blurb: 'Your pedaling powers the base. Shift tiers to set the effort, swap weapons to match the aliens on the radar, build towers, and sprint for Overdrive.',
  progressLine,
  tags: ['sprint', 'intervals'],
  createSim(ctx, opts) {
    return createTdSim(ctx, opts as TdOpts | undefined);
  },
  loadRenderer() {
    // The renderer opens the battlefield itself. It is asked for here too, so that failing to fetch it (a TypeError) fails this load.
    const battlefield = import('./render3d/world').catch((e: unknown) => { if (e instanceof TypeError) throw e; });
    return Promise.all([import('./render/renderer'), battlefield]).then(([m]) => new m.TdRenderer());
  },
};
