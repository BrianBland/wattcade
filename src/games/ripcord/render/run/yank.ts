// The chain yank: a blade victim too far away to lunge (the immolation frenzy and the mirror twin cut across the
// whole screen) is dragged in on the hero's chain, so every death on screen has a visible cause. Pixel links from
// the hero's off hand to the victim, sagging while slack and drawn taut as it snaps in.
import type { DirFrame } from './director';

const LINK = 0.17; // u between links
const IRON = '#3a2c22',
  GOLD = '#d9b25c',
  HOT = '#fff1c2';

/** The stage rectangle a chain may live in (art px): the actors' clip, above the deck. */
export type YankClip = { x: number; y: number; w: number; h: number };

/** True when a yank from (ax, ay) to (bx, by) is drawn: both ends (and the sag between) inside the world's clip. A
 *  victim below the band or off screen is not chained: a line running down into the HUD deck reads as a glitch. */
export function yankShows(ax: number, ay: number, bx: number, by: number, sag: number, clip: YankClip) {
  const inX = (x: number) => x >= clip.x + 1 && x <= clip.x + clip.w - 1;
  const bottom = clip.y + clip.h - 2;
  return inX(ax) && inX(bx) && ay >= clip.y && by >= clip.y && Math.max(ay, by) + sag <= bottom;
}

/** Draw every live yank into the pixel stage (art px), after the actors. */
export function drawYanks(g: CanvasRenderingContext2D, frame: DirFrame, u: number, toScreen: (x: number, y: number) => [number, number], clip: YankClip) {
  const h = frame.hero;
  for (const f of frame.foes) {
    if (!f.yank) continue;
    const [ax, ay] = toScreen(h.x + 0.22, h.y + 0.62);
    const [bx, by] = toScreen(f.x - 0.1, f.y + 0.55);
    const dx = bx - ax,
      dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 2) continue;
    // Slack while far, taut once it is reeled in close.
    const sag = Math.min(0.5 * u, len * 0.08);
    if (!yankShows(ax, ay, bx, by, sag, clip)) continue;
    const n = Math.max(2, Math.round(len / (LINK * u)));
    const s = Math.max(1, Math.round(u / 16));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      const x = Math.round(ax + dx * k);
      const y = Math.round(ay + dy * k + sag * 4 * k * (1 - k));
      g.fillStyle = IRON;
      g.fillRect(x - s, y - s, 3 * s, 3 * s);
      g.fillStyle = i % 2 ? GOLD : HOT;
      g.fillRect(x, y, s, s);
      if (i % 2 === 0) g.fillRect(x - s, y, s, s);
    }
  }
}
