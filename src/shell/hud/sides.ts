// Steering by the sides of the screen (MarkHud): which side a touch is on, and how often each has been used.
export type Side = 'left' | 'right';
/** After this many presses a side's chevron has done its job. */
export const SIDE_LESSONS = 4;

/** Width of a steering strip when only the edges steer. */
export const edgeWidth = (w: number) => Math.min(130, Math.max(72, w * 0.12));

/** The side a touch at (x, y) steers, or null. With `edges`, only the outer strips count, below the game's top HUD. */
export function sideAt(x: number, y: number, w: number, h: number, edges: boolean): Side | null {
  if (!edges) return x < w / 2 ? 'left' : 'right';
  if (y < h * 0.3) return null;
  const e = edgeWidth(w);
  return x <= e ? 'left' : x >= w - e ? 'right' : null;
}

const key = (gameId: string) => `wattcade.sideUses.${gameId}`;
export function loadSideUses(gameId: string): Record<Side, number> {
  try {
    const v = JSON.parse(localStorage.getItem(key(gameId)) ?? '{}');
    return { left: Number(v?.left) || 0, right: Number(v?.right) || 0 };
  } catch { return { left: 0, right: 0 }; }
}
export function saveSideUses(gameId: string, uses: Record<Side, number>) {
  try { localStorage.setItem(key(gameId), JSON.stringify(uses)); } catch { /* private storage */ }
}
