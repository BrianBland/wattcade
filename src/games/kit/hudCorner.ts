// Pure layout helper for renderers (no DOM): how far to lift UI along the bottom edge above the shapes the shell keeps in
// a corner while a game draws its own HUD (`GameChrome` 'mark': the pause mark, and gear keys on touch). With the full
// bar those are already inside `insets.bottom`, so this returns 0.
import type { Insets } from '../../contracts';

/** Extra px, beyond `insets.bottom`, that a box spanning [x, x + w] must rise on an `H`-tall surface to clear them. */
export function cornerLift(insets: Insets | null | undefined, H: number, x: number, w: number): number {
  let lift = 0;
  for (const r of insets?.occlusions ?? []) {
    if (r.y < H / 2 || r.x >= x + w || r.x + r.w <= x) continue; // a top corner, or clear of it sideways
    lift = Math.max(lift, H - r.y - (insets?.bottom ?? 0));
  }
  return Math.ceil(lift);
}
