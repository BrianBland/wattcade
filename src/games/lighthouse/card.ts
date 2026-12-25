// Arcade card: banner art + progress line (shell calls these; keep tiny, no renderer imports).
interface LighthouseSaveView { buildings?: Array<string | null>; shipsDockedTotal?: number; stormsWeatheredTotal?: number }

export function progressLine(save: unknown): string | null {
  const s = save as LighthouseSaveView | undefined;
  if (!s) return null;
  const built = (s.buildings ?? []).filter(Boolean).length;
  const parts = [built ? `${built} buildings` : '', s.shipsDockedTotal ? `${s.shipsDockedTotal} ships home` : '', s.stormsWeatheredTotal ? `${s.stormsWeatheredTotal} storms` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}
