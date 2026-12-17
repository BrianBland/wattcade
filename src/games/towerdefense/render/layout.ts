// Foreground boxes in CSS pixels. UI stays above UH; the field may use the space between HUD components.
import type { Insets, HudOcclusion } from '../../../contracts';
import { FIELD_H, FIELD_W } from '../sim/road';
import { LEVEL_0, levelGeometry, type TdLevel } from '../sim/level';
import { fieldRect, toScreen, type FieldView } from './fieldView';

export interface Box { x: number; y: number; w: number; h: number }
export interface TdLayout {
  UH: number; wide: boolean; u: number;
  /** Landscape status stays at upper left, with brood/forecast above the controls at lower left. */
  column: boolean;
  field: FieldView;
  /** The HUD-clear play box the field sits in (the 3D view fills it). */
  area: Box;
  status: Box; current: Box; workshop: Box; brood: Box; garage: Box;
  /** Persistent landscape objective/crew card; compact screens keep the transient field announcements. */
  objective: Box | null;
  /** Standalone renderer fallback only; the shell supplies controls in normal play. */
  dock: { construct: Box; workshop: Box; actions: Box[] };
  banner: { x: number; y: number; w: number };
  /** The boss health bar: full width along the top of the field area. */
  bossBar: Box;
}
/** World units of hive kept visible beyond the spawn edge in landscape, so the enemy side reads. */
export const HIVE_SHOW = 20;

export function layout(W: number, H: number, inset: number | Insets, hudControls = false, level: TdLevel = LEVEL_0): TdLayout {
  const shape = typeof inset === 'number' ? undefined : inset.occlusions;
  // The reserved CSS envelope is intentionally conservative. Only shaped renderers use actual coverage.
  const insetB = shape ? Math.max(0, ...shape.map(b => H - b.y)) : typeof inset === 'number' ? inset : inset.bottom;
  const UH = Math.max(0, H - Math.max(0, insetB));
  const u = Math.max(0.7, Math.min(1.5, Math.min(W, UH) / 640));
  const pad = Math.min(12, W / 30, UH / 30);
  const wide = W >= 760 && W > UH;
  const column = wide && UH >= 200;
  const short = UH < 400;
  const gap = 6, actionH = Math.min(62, Math.max(44, UH * 0.1)), buildH = 44;
  const dockTop = UH - pad - actionH - gap - buildH;
  const workshopW = Math.min(140, W * 0.3), buildW = W - 2 * pad - gap - workshopW;
  const aw = (W - 2 * pad - 2 * gap) / 3;
  const dock = {
    construct: { x: pad, y: dockTop, w: buildW, h: buildH },
    workshop: { x: pad + buildW + gap, y: dockTop, w: workshopW, h: buildH },
    actions: [0, 1, 2].map(i => ({ x: pad + i * (aw + gap), y: dockTop + buildH + gap, w: aw, h: actionH })),
  };
  const bottom = hudControls ? UH : dockTop;
  let status: Box, current: Box, area: Box;
  if (column) {
    // Balance the landscape column between the top status and lower brood/forecast.
    // The field keeps its full height to the right; short screens naturally close the gap.
    const colW = Math.round(Math.max(220, Math.min(300, W * 0.24)));
    status = { x: pad, y: pad, w: colW, h: Math.min(150, (bottom - 3 * pad) * 0.45) };
    // The weapon card (power guide) grows to 232 px when the objective card above it keeps 250 px for its radar;
    // when the column is too short for the objective card (so the horizontal radar lives inside current), let current
    // expand cleanly up to the midpoint so brood + tier + guide + radar never clip or overflow.
    const freeCol = bottom - 3 * pad - status.h;
    const withObj = freeCol - pad - 250;
    const belowMid = Math.max(154, bottom - pad - (UH / 2 + 2));
    const currentH = withObj >= 154
      ? Math.min(232, withObj, freeCol)
      : Math.min(232, belowMid, freeCol);
    current = { x: pad, y: bottom - pad - currentH, w: colW, h: currentH };
    area = { x: 2 * pad + colW, y: pad, w: Math.max(0, W - 3 * pad - colW), h: Math.max(0, bottom - 2 * pad) };
  } else {
    const statusH = Math.min(short ? 48 : 64, UH * 0.19);
    const currentH = Math.min(W < 560 ? 174 : 124, UH * 0.28);
    status = { x: pad, y: pad, w: W - 2 * pad, h: statusH };
    current = { x: pad, y: status.y + status.h + pad, w: W - 2 * pad, h: currentH };
    const top = current.y + current.h + pad;
    area = { x: pad, y: top, w: W - 2 * pad, h: Math.max(0, bottom - pad - top) };
  }
  // One uniform scale. Turned: the turret sits at the area's left and some hive shows on the right.
  // Upright: the turret sits just above the HUD, the spawn edge just under the status rows.
  const turned = wide;
  const k = Math.max(0.01, turned ? Math.min(area.h / FIELD_W, area.w / (FIELD_H + HIVE_SHOW)) : Math.min(area.w / FIELD_W, area.h / FIELD_H));
  let field: FieldView = turned
    ? { x: area.x, y: area.y + (area.h - FIELD_W * k) / 2, k, turned }
    : { x: area.x + (area.w - FIELD_W * k) / 2, y: area.y + area.h - FIELD_H * k, k, turned };
  if (hudControls && shape?.length) {
    // The end of the road is narrow: the turret fits between the hoods even when the painting's
    // empty lower corners extend beneath them. Keep the entire walking/flying route and every
    // build pad clear. Try the largest field first, falling back to the rectangular layout.
    const extra = Math.max(0, Math.max(...shape.map(b => b.y)) - UH);
    for (let step = 0; step < 96; step++) {
      const h = area.h + extra * (1 - step / 96);
      const scale = Math.max(0.01, turned ? Math.min(h / FIELD_W, area.w / (FIELD_H + HIVE_SHOW)) : Math.min(area.w / FIELD_W, h / FIELD_H));
      if (scale <= field.k + 0.001) break;
      const candidate: FieldView = turned
        ? { x: area.x, y: area.y + (h - FIELD_W * scale) / 2, k: scale, turned }
        : { x: area.x + (area.w - FIELD_W * scale) / 2, y: area.y + h - FIELD_H * scale, k: scale, turned };
      if (fieldClearsHud(candidate, shape, level)) { field = candidate; break; }
    }
  }
  // Announcements and menus share the free region over the field, never the status rows or dock.
  const bw = Math.min(area.w, 520), bh = Math.min(area.h, 280);
  const brood = { x: area.x + (area.w - bw) / 2, y: area.y + (area.h - bh) / 2, w: bw, h: bh };
  const ww = Math.min(area.w, 480);
  const workshop = { x: area.x + (area.w - ww) / 2, y: area.y, w: ww, h: area.h };
  // landscape menus spread wider, so the campaign grid and its preview sit side by side
  const gw = Math.min(W - 2 * pad, (field.turned ? 980 : 620) * u);
  const objectiveH = current.y - status.y - status.h - 2 * pad;
  const objective = column && objectiveH >= 240
    ? { x: status.x, y: status.y + status.h + pad, w: status.w, h: objectiveH }
    : null;
  return {
    UH, wide, u, column, field, area, status, current, dock, workshop, brood, objective,
    banner: { x: area.x + area.w / 2, y: area.y + area.h / 2, w: area.w },
    bossBar: { x: area.x, y: area.y, w: area.w, h: Math.min(44, Math.max(30, 38 * u)) },
    garage: { x: (W - gw) / 2, y: pad, w: gw, h: Math.max(0, UH - 2 * pad) },
  };
}

/**
 * Whether a layout made for an earlier HUD still fits a new one on the same surface. The build menu changes the
 * shell HUD (no touch weapon keys, different hints), and re-laying the field for it would move the whole
 * battlefield under the menu; the renderer keeps the earlier layout while the new HUD is no taller and stays
 * clear of every combat sprite.
 */
export function layoutStillFits(prev: TdLayout, W: number, H: number, inset: number | Insets, level: TdLevel = LEVEL_0): boolean {
  const shape = typeof inset === 'number' ? undefined : inset.occlusions;
  const insetB = shape ? Math.max(0, ...shape.map(b => H - b.y)) : typeof inset === 'number' ? inset : inset.bottom;
  if (H - Math.max(0, insetB) < prev.UH - 0.5) return false;
  return !shape?.length || fieldClearsHud(prev.field, shape, level);
}

/** The field rectangle as a Box (tests and hit areas). */
export const fieldBox = (L: TdLayout): Box => fieldRect(L.field);

// Sprite clearance is deliberately broader than the painted road and pad discs (including bosses,
// upright tower heads and gliders). These points describe play focus, not full-bleed ground art.
const focusCache = new WeakMap<TdLevel, Array<{ x: number; y: number; r: number }>>();
function focusOf(level: TdLevel) {
  let focus = focusCache.get(level);
  if (focus) return focus;
  const T = level.turret;
  focus = [
    ...levelGeometry(level).roads.flat().filter(p => p.y >= level.spawnY).map(p => ({ ...p, r: 8 })),
    ...level.pads.map(p => ({ x: p.x, y: p.y, r: 9 })),
    { ...T, r: level.turretR },
    ...level.flyerSpawns.flatMap(spawn => Array.from({ length: 25 }, (_, i) => ({
      x: spawn.x + (T.x - spawn.x) * i / 24, y: spawn.y + (T.y - spawn.y) * i / 24, r: 7,
    }))),
  ];
  focusCache.set(level, focus);
  return focus;
}

/** True when all combat sprites fit clear of the actual HUD components (with a 4px gutter). */
export function fieldClearsHud(view: FieldView, shape: readonly HudOcclusion[], level: TdLevel = LEVEL_0): boolean {
  return focusOf(level).every(p => {
    const q = toScreen(view, p), radius = p.r * view.k + 4;
    return shape.every(b => {
      const dx = Math.max(b.x - q.x, 0, q.x - b.x - b.w), dy = Math.max(b.y - q.y, 0, q.y - b.y - b.h);
      return dx * dx + dy * dy >= radius * radius;
    });
  });
}

/** Peak scale of the boss name card's slam-in. */
export const BOSS_CARD_SLAM = 1.35;
/**
 * Boss name card placement: centred on the free area over the field (L.banner), never the full canvas,
 * so landscape's left status column cannot cover its first letters. `fit` shrinks the text so the
 * widest line, at the slam-in peak, stays inside 94% of that area.
 */
export function bossCard(L: TdLayout, titleW: number, subW: number): { x: number; y: number; fit: number } {
  const widest = Math.max(1, titleW, subW) * BOSS_CARD_SLAM;
  return { x: L.banner.x, y: L.banner.y, fit: Math.min(1, (L.banner.w * 0.94) / widest) };
}
