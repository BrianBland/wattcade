// Arcade card: banner art + progress line (shell calls these; keep tiny, no renderer imports).
import type { DungeonSave } from './sim/sim';

export function progressLine(save: unknown): string | null {
  const s = save as DungeonSave | undefined;
  if (!s || !(s.runs || s.bestFloor)) return null;
  return [s.bestFloor ? `Best floor ${s.bestFloor}` : '', s.bank ? `${Math.round(s.bank).toLocaleString()} coins` : '', s.runs ? `${s.runs} runs` : ''].filter(Boolean).join(' · ');
}
