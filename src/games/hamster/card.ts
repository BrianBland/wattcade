// Arcade card: banner art + progress line (shell calls these; keep tiny, no renderer imports).
import { fmtJ } from './sim/econ';
import type { HamsterSave } from './sim/sim';

export function progressLine(save: unknown): string | null {
  const s = save as Partial<HamsterSave> | undefined;
  if (!s || !s.life) return null;
  return [`${fmtJ(s.life)} lifetime`, s.rebirths ? `${s.rebirths} rebirths` : ''].filter(Boolean).join(' · ');
}
