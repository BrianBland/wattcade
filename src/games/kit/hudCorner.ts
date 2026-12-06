// Pure layout helper for renderers (no DOM): how far to lift bottom-corner UI above HUD shapes that sit in a corner
// without being part of the rectangular `insets.bottom`, like the Menu button the shell keeps when a game hides its
// bar (`GameHud.chrome: 'none'`). With the full bar the corner is already inside `insets.bottom`, so this returns 0.
import type { Insets } from '../../contracts';

/**
 * Extra px (beyond `insets.bottom`) that a box spanning [x, x + w] horizontally must rise to clear every occlusion
 * that reaches the bottom edge of a `H`-tall surface and overlaps it horizontally. Add it to the box's bottom margin.
 */
export function cornerLift(insets: Insets | null | undefined, H: number, x: number, w: number): number {
  let lift = 0;
  for (const r of insets?.occlusions ?? []) {
    if (r.y + r.h < H - 1) continue; // floats above the bottom edge: not a corner shape
    if (r.x >= x + w || r.x + r.w <= x) continue; // no horizontal overlap
    lift = Math.max(lift, H - r.y - (insets?.bottom ?? 0));
  }
  return Math.max(0, Math.ceil(lift));
}

/** `cornerLift` for a box anchored `right` px from the right edge of a `W`-wide surface. */
export const cornerLiftRight = (insets: Insets | null | undefined, W: number, H: number, right: number, w: number) =>
  cornerLift(insets, H, W - right - w, w);
