import type { GameModule } from '../../contracts';
import type { SummaryDisplay } from '../../shell/summaryDisplay';
import { createRipcord } from './sim/lobby';
import { progressLine } from './sim/meta';

// The summary key keeps its old id (goldens, achievements); the rider reads the boss's cyber-metal name.
const hidden = { hidden: true };
const summaryDisplay: SummaryDisplay = {
  ending: { label: 'War Temple' },
  gates: { label: 'Gates made' },
  vaults: { label: 'Vaults opened' },
  heaviesBroken: { label: 'Heavies broken' },
  sacrifices: { label: 'Rites cast' },
  overkills: { label: 'Overkills' },
  strainKj: { label: 'Extra work, kJ' },
  onCue: { label: 'On cue' },
  deaths: { label: 'Times hanged' },
  ...Object.fromEntries(
    (
      'archbishop objectives setPieces knocks rerolls surges captures wilds godslayers bestSurge sets bought platesBroken fusions rites devours tithes elites scars runs blinds plates elitePlates heavies slips strainS strainPeak minutes'
    ).split(' ').map((k) => [k, hidden]),
  ),
};

export const module: GameModule & { summaryDisplay: SummaryDisplay } = {
  summaryDisplay,
  id: 'ripcord',
  title: 'RIPCORD',
  accent: '#ff405e',
  tags: ['intervals', 'sprint'],
  // Its own ask shows live watts and cadence against the target, so the shell's bar would only cost the world a strip
  // of screen: one small corner button is left (pause; heart rate and recent effort are in there).
  chrome: { hud: 'minimal', menu: { background: 'rgba(7,9,13,.62)', color: '#e9e2d0', ink: 'rgba(7,9,13,.55)', label: '', radius: 4 } },
  snapshotFormat: 11, // 8: one rule set (v8 always there; burns, dread, trials and the old toll fields gone)
  liveCheckpoint: 'at the next district',
  progressLine,
  blurb:
    "Run a dying megacity on your legs for 20, 32 or 45 minutes. Roll the soul each street asks for and he hits harder; roll wrong and you ride heavier. Beat the clock to every gate, break the bosses, bring down the War Temple.",
  createSim: createRipcord,
  async loadRenderer() {
    const { Renderer } = await import('./render/renderer');
    return new Renderer();
  },
};
