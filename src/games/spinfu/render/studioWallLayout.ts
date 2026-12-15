// Studio Wall (PROMOTION.md §7 item 7): pure state + layout math for the long-goal tracker drawn by render/studioWall.ts
// backstage before a show (the lobby) and on the post-ride Summary. No DOM. Design: Art Lab study spinfu/studio-wall r2a.
import { AQUARIUM } from '../achievements';
import { ROSTER } from '../sim/roster';
import type { SpinFuSave, WeightClass } from '../sim/types';
import type { Box } from './layout';

/** unseen: never cleared · cleared: played, no S · S1: S on one show · S2: S on two different shows (Showstopper). */
export type ActState = 'unseen' | 'cleared' | 'S1' | 'S2';
export interface WallAct { id: string; wc: WeightClass; callout: string; locale: string; state: ActState }
export interface WallCatch { id: string; rare: boolean; caught: boolean }
export interface WallState { acts: WallAct[]; catches: WallCatch[]; s2: number; s1: number; caught: number }

/** Row order on the wall: the recovery classes first, the boss row last. */
export const WALL_CLASSES: readonly WeightClass[] = ['feather', 'swarm', 'cruise', 'heavy', 'sprint', 'boss'];
const RARES = new Set(['mystery_ufo', 'yellow_sub']);

const ids = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** What the wall shows for a save (tolerates old/partial/garbage saves). */
export function wallState(raw: unknown): WallState {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SpinFuSave>;
  const s2 = ids(s.actsS2), s1 = ids(s.actsS), cleared = ids(s.pairingsCleared), caught = ids(s.caughtSpecies);
  const acts = WALL_CLASSES.flatMap((wc) => ROSTER.filter((p) => p.weightClass === wc).map((p): WallAct => ({
    id: p.id, wc, callout: p.callout, locale: p.locale.replace(/_/g, ' ').toUpperCase(),
    state: s2.has(p.id) ? 'S2' : s1.has(p.id) ? 'S1' : cleared.has(p.id) ? 'cleared' : 'unseen',
  })));
  const catches = AQUARIUM.map((id): WallCatch => ({ id, rare: RARES.has(id), caught: caught.has(id) }));
  return {
    acts, catches,
    s2: acts.filter((a) => a.state === 'S2').length,
    s1: acts.filter((a) => a.state === 'S1').length,
    caught: catches.filter((c) => c.caught).length,
  };
}

/** What one ride added to the wall (the Summary highlights it): act id → the seal it earned (1st / 2nd show), new catches. */
export interface WallHighlight { acts: Map<string, 1 | 2>; catches: Set<string> }

/** Read a ride's highlights from its events (`wave-clear.newSeal`, `winch-catch.first`); tolerates any record. */
export function rideHighlights(ride: unknown): WallHighlight {
  const out: WallHighlight = { acts: new Map(), catches: new Set() };
  const events = (ride as { events?: unknown } | null | undefined)?.events;
  if (!Array.isArray(events)) return out;
  for (const e of events as Array<{ type?: unknown; data?: Record<string, unknown> } | null>) {
    const d = e?.data;
    if (!d) continue;
    if (e.type === 'wave-clear' && typeof d.pairing === 'string' && (d.newSeal === 1 || d.newSeal === 2)) {
      out.acts.set(d.pairing, Math.max(out.acts.get(d.pairing) ?? 0, d.newSeal) as 1 | 2);
    } else if (e.type === 'winch-catch' && d.first === true && typeof d.species === 'string') {
      out.catches.add(d.species);
    }
  }
  return out;
}

/** Backstage (the lobby before a show): a title strip, the wall, and the pedal-to-start bar, all inside `safe`. */
export interface BackstageLayout { title: Box; wall: Box; prompt: Box; u: number }

/** `safe` is the render surface minus the shell HUD insets; nothing is laid out outside it. */
export function backstageLayout(safe: Box): BackstageLayout {
  const u = clamp(Math.min(safe.w / 1180, safe.h / 700), 0.62, 1.3);
  const pad = Math.round(clamp(Math.min(safe.w, safe.h) * 0.025, 8, 20));
  const gap = Math.round(8 * u);
  const titleH = Math.round(clamp(safe.h * 0.07, 32, 58));
  const promptH = Math.round(clamp(safe.h * 0.12, 62, 100));
  const title = { x: safe.x + pad, y: safe.y + pad, w: Math.max(1, safe.w - pad * 2), h: titleH };
  const prompt = { x: safe.x + pad, y: safe.y + safe.h - pad - promptH, w: Math.max(1, safe.w - pad * 2), h: promptH };
  const wallY = title.y + titleH + gap;
  const wall = { x: safe.x + Math.max(0, pad - 8), y: wallY, w: Math.max(1, safe.w - Math.max(0, pad - 8) * 2), h: Math.max(1, prompt.y - gap - wallY) };
  return { title, wall, prompt, u };
}

export interface WallRow { wc: WeightClass; label: Box; posters: Box[] }
export interface WallLayout {
  portrait: boolean;
  /** Posters too small for the locale line and full seals (phone): callout only, seal pips. */
  compact: boolean;
  /** Type/stroke scale against the study's reference boards (phone 402 wide, iPad 1180×732). */
  u: number;
  showstopper: Box;
  aquarium: Box;
  rows: WallRow[];
  tank: Box;
  tankCols: number;
  /** One cell per AQUARIUM catch, in order, inside the tank. */
  cells: Box[];
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Every box inside (0,0,w,h); the host already keeps the box above the riding HUD. */
export function studioWallLayout(w: number, h: number, rowSizes: readonly number[] = WALL_CLASSES.map((wc) => ROSTER.filter((p) => p.weightClass === wc).length)): WallLayout {
  const W = Math.max(240, w), H = Math.max(240, h);
  const perRow = Math.max(1, ...rowSizes);
  const n = rowSizes.length;
  const portrait = H > W * 0.9;
  if (portrait) {
    // chips on top, rows by class (label line over 8 posters), an 8×2 tank across the bottom
    const u = clamp(Math.min(W / 402, H / 520), 0.75, 2);
    const pad = Math.round(8 * u), gap = Math.max(3, Math.round(4 * u)), chipH = Math.round(38 * u);
    const chipW = W - pad * 3;
    const showstopper = { x: pad, y: pad, w: chipW * 0.56, h: chipH };
    const aquarium = { x: pad * 2 + chipW * 0.56, y: pad, w: chipW * 0.44, h: chipH };
    const tankCols = 8;
    const tankW = W - pad * 2 - 4;
    const tankH = Math.round(clamp(H * 0.21, 92, Math.min(132 * u, (tankW / tankCols) * 2 + 24)));
    const tank = { x: pad + 2, y: H - pad - tankH, w: tankW, h: tankH };
    const rowsTop = pad + chipH + Math.round(10 * u);
    const rowsBot = tank.y - Math.round(10 * u);
    const rowH = (rowsBot - rowsTop) / n;
    const labelH = Math.round(19 * u);
    const tw = (W - pad * 2 - gap * (perRow - 1)) / perRow;
    const ph = Math.max(12, rowH - labelH - Math.round(6 * u));
    const rows = rowSizes.map((count, r): WallRow => {
      const y = rowsTop + r * rowH;
      return {
        wc: WALL_CLASSES[r] ?? 'feather',
        label: { x: pad, y, w: W - pad * 2, h: labelH },
        posters: Array.from({ length: count }, (_, i) => ({ x: pad + i * (tw + gap), y: y + labelH, w: tw, h: ph })),
      };
    });
    return { portrait, compact: tw < 64 || ph < 48, u, showstopper, aquarium, rows, tank, tankCols, cells: tankCells(tank, tankCols, true) };
  }
  // landscape: chips on top, class label column + posters on the left, a tall 2×8 tank on the right
  const u = clamp(Math.min(W / 1180, H / 732), 0.5, 1.4);
  const pad = Math.round(20 * u), chipH = Math.round(50 * u);
  const tankW = Math.round(clamp(W * 0.23, 150, 300 * u));
  const tankX = W - pad - tankW;
  const showstopper = { x: pad, y: Math.max(4, pad - 6), w: Math.min(330 * u, tankX - pad * 2), h: chipH };
  const aquarium = { x: tankX, y: showstopper.y, w: tankW, h: chipH };
  const top = showstopper.y + chipH + Math.round(10 * u);
  const labelW = Math.round(112 * u);
  const gap = Math.round(10 * u), rowGap = Math.round(10 * u);
  const rowH = (H - top - pad - rowGap * (n - 1)) / n;
  const tw = (tankX - pad * 2 - labelW - gap * perRow) / perRow;
  const rows = rowSizes.map((count, r): WallRow => {
    const y = top + r * (rowH + rowGap);
    return {
      wc: WALL_CLASSES[r] ?? 'feather',
      label: { x: pad, y, w: labelW, h: rowH },
      posters: Array.from({ length: count }, (_, i) => ({ x: pad + labelW + i * (tw + gap), y, w: tw, h: rowH })),
    };
  });
  const tank = { x: tankX, y: top, w: tankW, h: H - top - pad };
  return { portrait, compact: tw < 64 || rowH < 48, u, showstopper, aquarium, rows, tank, tankCols: 2, cells: tankCells(tank, 2, false) };
}

/** Catch cells inside the tank: below a small top margin, above the sand. */
function tankCells(tank: Box, cols: number, compact: boolean): Box[] {
  const rows = Math.ceil(AQUARIUM.length / cols);
  const padT = compact ? 4 : 10;
  const padB = tankSand(tank, compact) * 0.6;
  const cw = tank.w / cols, ch = (tank.h - padT - padB) / rows;
  return AQUARIUM.map((_, i) => ({ x: tank.x + cw * (i % cols), y: tank.y + padT + ch * Math.floor(i / cols), w: cw, h: ch }));
}

/** Sand depth at the bottom of the tank. */
export function tankSand(tank: Box, compact: boolean): number {
  return compact ? 10 : Math.min(26, tank.h * 0.05);
}
