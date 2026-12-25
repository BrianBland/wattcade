import type { GameModule } from '../../contracts';
import type { GameDetail } from '../../shell/gameDetail';
import type { SummaryDisplay } from '../../shell/summaryDisplay';
import { achievements, AQUARIUM } from './achievements';
import { drawCard } from './card';
import { ROSTER } from './sim/roster';
import { createSpinFuSim } from './sim/sim';
import type { SpinFuOpts, SpinFuSave } from './sim/types';

/** Post-ride summary: readable labels/formats; lifetime counts and the ratings meter stay in summary() for achievements only. */
const summaryDisplay: SummaryDisplay = {
  score: { label: 'Score' },
  sRankPct: { label: 'S-rank waves', format: 'percent' },
  cuePct: { label: 'On cue', format: 'percent' },
  waves: { label: 'Waves' },
  bosses: { label: "Bosses KO'd" },
  bestEncoreS: { label: 'Best encore', format: 'seconds' },
  tugBestFoe: { label: 'Tug-of-war best', format: 'enum', names: ['None', 'Ducks', 'Piggy banks', 'Duckzilla', 'Golden Duckzilla'] },
  guardBreaks: { label: 'Guard breaks' },
  sRanks: { hidden: true },
  heavyS: { label: 'Heavy S' },
  spinS: { label: 'Spin S' },
  sprintS: { label: 'Sprint S' },
  surgeKos: { label: 'Surge runners' },
  kos: { label: 'KOs' },
  bestCombo: { label: 'Best combo' },
  actsSCount: { hidden: true },
  bossesBeatenCount: { hidden: true },
  speciesCount: { hidden: true },
  actsS2Count: { hidden: true },
};

/** Post-ride Summary panel: the Studio Wall (Showstopper acts + Full Aquarium) with what the show added highlighted. The
 * same wall opens every show backstage (sim `lobby` phase, render/backstage.ts). Drawn by render/studioWall.ts, loaded lazily. */
const detail: GameDetail = {
  label: 'Studio Wall',
  async load() {
    const { studioWallPanel } = await import('./render/studioWall');
    return studioWallPanel;
  },
};

export const module: GameModule & { summaryDisplay: SummaryDisplay; detail: GameDetail } = {
  summaryDisplay,
  detail,
  id: 'spinfu',
  title: 'Spin-Fu',
  accent: '#ff3b7d',
  blurb:
    'Wacky Japanese game-show workout! Your bike wheel spins absurd weapons 1:1 with your pedals—light gear to slice fast, heavy gear to smash big. Zero buttons, endless show.',
  tags: ['intervals', 'sprint'],
  snapshotFormat: 20, // 20: weapons have one head (weapon.headCount is gone)
  // The cue meter (rpm dial + power tube + sticker) guides every effort, so the shell's instrument bar would only
  // duplicate it: keep a show-styled corner Menu button instead (font loaded by render/fonts.ts).
  chrome: {
    hud: 'minimal',
    menu: {
      background: '#ff3b7d', color: '#ffffff', ink: '#120821',
      font: 'italic 800 21px/1 "SF Display", Impact, "Arial Narrow", sans-serif',
      skewDeg: -8, radius: 4,
    },
  },
  liveCheckpoint: 'between waves',
  achievements,
  drawCard,
  progressLine(raw) {
    const s = raw as Partial<SpinFuSave> | undefined;
    if (!s?.bestWaves && !s?.bestScore) return null;
    // Showstopper progress (acts S-ranked on two different shows) and the Full Aquarium, as on the Studio Wall.
    const showstopper = new Set(s.actsS2 ?? []).size;
    const catches = new Set((s.caughtSpecies ?? []).filter((id) => (AQUARIUM as readonly string[]).includes(id))).size;
    const secrets = s.discoveredSecrets?.length ?? 0;
    return `Best ${s.bestWaves ?? 0} waves · ${(s.bestScore ?? 0).toLocaleString()} pts · ${showstopper}/${ROSTER.length} acts · ${catches}/${AQUARIUM.length} catches${secrets > 0 ? ` · ★${secrets}` : ''}`;
  },
  createSim(ctx, opts) {
    return createSpinFuSim(ctx, opts as SpinFuOpts | undefined);
  },
  async loadRenderer() {
    const { SpinFuRenderer } = await import('./render/renderer');
    return new SpinFuRenderer();
  },
};
