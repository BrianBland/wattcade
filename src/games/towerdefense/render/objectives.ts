import type { FlowStage, TdSnapshot } from '../sim/types';

/** The rider-facing name of each flow stage (the code's build/peak/trough are internal words). */
export const STAGE_NAME: Record<FlowStage, string> = { 'warm-up': 'Warm-up', build: 'Rising wave', peak: 'Heavy wave', boss: 'Boss wave', trough: 'Light wave' };

/** Where the ride is, for labels: "Round 2/4 · Heavy wave". */
export function flowLabel(s: TdSnapshot): string {
  const f = s.flow;
  if (!f) return '';
  return f.stage === 'warm-up' ? 'Warm-up' : `Round ${f.set}${f.sets ? `/${f.sets}` : ''} · ${STAGE_NAME[f.stage]}`;
}
