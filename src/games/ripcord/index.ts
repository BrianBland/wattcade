import type { GameModule } from '../../contracts';
import type { SummaryDisplay } from '../../shell/summaryDisplay';
import { createRipcord } from './sim/lobby';
import { progressLine } from './sim/meta';
import { drawCard } from './card';

// The summary key keeps its old id (goldens, achievements); the rider reads the boss's cyber-metal name.
const summaryDisplay: SummaryDisplay = { archbishop: { label: 'War Temple' }, ending: { label: "Temple's fate" } };

export const module: GameModule & { summaryDisplay: SummaryDisplay } = {
  summaryDisplay,
  id: 'ripcord',
  title: 'RIPCORD',
  accent: '#ff405e',
  tags: ['intervals', 'sprint'],
  // Its own ask shows live watts and cadence against the target, so the shell's bar would only cost the world a strip
  // of screen: one small corner button is left (pause; heart rate and recent effort are in there).
  chrome: { hud: 'minimal', menu: { background: 'rgba(7,9,13,.62)', color: '#e9e2d0', ink: 'rgba(7,9,13,.55)', label: '', radius: 4 } },
  snapshotFormat: 7, // 6: v4 souls (Rune slots, hand.form/glow, reel burn/fuse, tomes, rite, codex) and stakes; 7: foe `atk`, block/dodge fx, stakes temple/ending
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
