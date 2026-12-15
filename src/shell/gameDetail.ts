import type { GameModule, SessionRecord } from '../contracts';

/** What the host hands a detail panel's draw call. */
export interface GameDetailDrawOpts {
  /** Seconds since the panel opened (stays 0 under reduced motion: draw a still frame). */
  t: number;
  reducedMotion: boolean;
  /** The ride that just ended (the post-ride Summary): its events let the game highlight what this ride added. */
  ride?: SessionRecord;
}

/** A loaded detail panel: Canvas 2D art drawn into the whole box (the host brings the heading). */
export interface GameDetailPanel {
  /** Draw into a `w`×`h` CSS-pixel canvas (already DPR-scaled). `gameData` is `profile.gameData[game.id]` (may be undefined). */
  draw(g: CanvasRenderingContext2D, w: number, h: number, gameData: unknown, opts: GameDetailDrawOpts): void;
  /** Redraw every frame while open (skipped under reduced motion). */
  animated?: boolean;
  /** Fonts/assets to wait for before the first frame that matters (the host redraws when it resolves). */
  ready?(): Promise<unknown>;
}

/**
 * Optional per-game detail panel (e.g. a collection or long-goal tracker). A game module may carry it as an extra
 * `detail` field (`GameModule & { detail: GameDetail }`); the post-ride Summary shows it under the ride's stats, drawn
 * from the save as the ride ended, with that ride's record so the game can highlight what's new.
 */
export interface GameDetail {
  /** Heading, e.g. "Studio Wall". */
  label: string;
  /** Short line under the heading (e.g. "12/36 acts · 9/16 catches"); null hides it. */
  caption?(gameData: unknown): string | null;
  /** The drawing code loads when the panel is shown, so the shell bundle stays small. */
  load(): Promise<GameDetailPanel>;
}

/** The game's detail panel, if it has one. */
export function gameDetail(game: GameModule | undefined | null): GameDetail | null {
  const d = (game as { detail?: Partial<GameDetail> } | undefined | null)?.detail;
  return d && typeof d.label === 'string' && typeof d.load === 'function' ? (d as GameDetail) : null;
}

/** Canvas backing size for a CSS box at a device pixel ratio (capped at 2 to keep iPad fill rate sane). */
export function detailCanvasSize(cssW: number, cssH: number, dpr: number): { w: number; h: number; scale: number } {
  const scale = Math.max(1, Math.min(2, Number.isFinite(dpr) ? dpr : 1));
  return { w: Math.max(1, Math.round(cssW * scale)), h: Math.max(1, Math.round(cssH * scale)), scale };
}

/**
 * CSS height of the Summary's detail panel for its width: taller than wide on a phone (portrait boards stack rows),
 * a bit under half the width on a tablet, always between 320 and 520 px so it stays a compact block under the stats.
 */
export function detailPanelHeight(cssW: number): number {
  const w = Number.isFinite(cssW) && cssW > 0 ? cssW : 400;
  return Math.round(Math.max(320, Math.min(520, w < 640 ? w * 1.25 : w * 0.44)));
}
