// Arcade card: banner art + progress line (shell calls these; keep tiny, no renderer imports).
export function progressLine(save: unknown): string | null {
  const s = save as { v?: number; best?: number; onTargetS?: number; } | undefined;
  if (!s) return null;
  if (s.v === 3) return `${Math.floor((s.onTargetS ?? 0) / 60)} groove minutes · best ${Math.round(s.best ?? 0).toLocaleString()}`;
  return s.best ? `legacy best ${Math.round(s.best).toLocaleString()}` : null;
}
