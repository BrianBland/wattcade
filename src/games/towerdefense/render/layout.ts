// Foreground boxes in CSS pixels. UI stays above UH; the field may use the space between HUD components.
import type { Insets, HudOcclusion } from '../../../contracts';
import { FIELD_H, FIELD_W } from '../sim/road';
import { LEVEL_0, levelGeometry, type TdLevel } from '../sim/level';
import { fieldRect, toScreen, type FieldView } from './fieldView';

export interface Box { x: number; y: number; w: number; h: number }
export interface TdLayout {
  UH: number; wide: boolean; u: number;
  /** Compact single-height cockpit mode (false on narrow phone portrait where cockpit stacks into two rows). */
  column: boolean;
  /** Short viewport (phone landscape) where cockpit and top pills tighten slightly. */
  short: boolean;
  field: FieldView;
  /** The HUD-clear play box the field sits in (the 3D camera fits the whole map inside it). */
  area: Box;
  /** Top-left floating status pill (round, base HP, scrap). */
  status: Box;
  /** Top-right floating ride telemetry & pause/menu pill (HR, ride time, Menu). */
  ride: Box;
  /** Bottom floating unified brass cockpit (weapons, watts/RPM + tier ladder, enemy radar). */
  current: Box;
  workshop: Box; brood: Box; garage: Box;
  /** Kept null in the unified cockpit layout (announcements use transient field banners & boss bar). */
  objective: Box | null;
  /** Legacy fallback dock boxes kept populated inside UH for layout contract compatibility. */
  dock: { construct: Box; workshop: Box; actions: Box[] };
  banner: { x: number; y: number; w: number };
  /** The boss health bar: nestled between the top pills on wide screens, or along the top of the field area. */
  bossBar: Box;
}
/** World units of hive kept visible beyond the spawn edge in landscape, so the enemy side reads. */
export const HIVE_SHOW = 20;

export function layout(W: number, H: number, inset: number | Insets, _hudControls = false, level: TdLevel = LEVEL_0): TdLayout {
  const shape = typeof inset === 'number' ? undefined : inset.occlusions;
  // The reserved CSS envelope is intentionally conservative. Only shaped renderers use actual coverage.
  const insetB = shape ? Math.max(0, ...shape.map(b => H - b.y)) : typeof inset === 'number' ? inset : inset.bottom;
  const UH = Math.max(0, H - Math.max(0, insetB));
  const u = Math.max(0.7, Math.min(1.5, Math.min(W, UH) / 640));
  const pad = Math.round(Math.min(10, W / 40, UH / 40));
  const wide = W >= 700 && W > UH;
  const short = UH < 460;
  // Unified horizontal cockpit on tablets, desktops and phone landscape; 2-row stacked cockpit on narrow phone portrait.
  const column = W >= 680;
  const topH = short ? 36 : 44;
  // Reserve top-right corner space for the shell's minimal-chrome Menu button (55×44 + pad gap).
  const menuClear = 65;
  const rideW = Math.round(Math.min(W < 560 ? 104 : 132, Math.max(88, (W - 3 * pad - menuClear) * 0.34)));
  const statusW = Math.round(Math.min(360, Math.max(120, W - 3 * pad - menuClear - rideW)));
  const status: Box = { x: pad, y: pad, w: statusW, h: topH };
  const ride: Box = { x: Math.max(status.x + status.w + pad, W - pad - menuClear - rideW), y: pad, w: rideW, h: topH };

  // Bottom floating unified brass cockpit (strictly aligned 3-bay dock on W>=680, 2-row dock on narrow portrait).
  const dockW = column ? Math.round(Math.min(1000, Math.max(0, W - 2 * pad))) : Math.max(0, W - 2 * pad);
  const wantDockH = column ? (short ? 68 : 82) : Math.round(Math.min(136, Math.max(116, UH * 0.2)));
  const maxDockH = Math.max(44, UH - status.y - status.h - 3 * pad);
  const dockH = Math.min(wantDockH, maxDockH);
  const current: Box = {
    x: column ? Math.round((W - dockW) / 2) : pad,
    y: Math.max(status.y + status.h + pad, UH - pad - dockH),
    w: dockW,
    h: dockH,
  };

  // Full-width HUD-clear play area between the top pills and the bottom cockpit.
  const areaTop = status.y + status.h + pad;
  const areaBot = Math.max(areaTop, current.y - pad);
  const area: Box = { x: pad, y: areaTop, w: Math.max(0, W - 2 * pad), h: Math.max(0, areaBot - areaTop) };

  // Keep legacy dock geometry cleanly tucked inside current so callers/tests inspecting L.dock stay within bounds.
  const aw = Math.max(0, (current.w - 12) / 3);
  const dock = {
    construct: { x: current.x, y: current.y, w: Math.round(current.w * 0.7), h: Math.min(44, current.h) },
    workshop: { x: current.x + Math.round(current.w * 0.72), y: current.y, w: Math.round(current.w * 0.28), h: Math.min(44, current.h) },
    actions: [0, 1, 2].map(i => ({ x: current.x + i * (aw + 6), y: current.y, w: aw, h: Math.min(44, current.h) })),
  };

  // One uniform scale. Turned: the turret sits at the area's left and the hive shows on the right.
  const turned = wide;
  const k = Math.max(0.01, turned ? Math.min(area.h / FIELD_W, area.w / (FIELD_H + HIVE_SHOW)) : Math.min(area.w / FIELD_W, area.h / FIELD_H));
  const field: FieldView = turned
    ? { x: area.x + (area.w - (FIELD_H + HIVE_SHOW) * k) / 2, y: area.y + (area.h - FIELD_W * k) / 2, k, turned }
    : { x: area.x + (area.w - FIELD_W * k) / 2, y: area.y + area.h - FIELD_H * k, k, turned };
  // Announcements and menus share the free play area, never overlapping the top pills or bottom cockpit.
  const bw = Math.min(area.w, 520), bh = Math.min(area.h, 240);
  const brood = { x: area.x + (area.w - bw) / 2, y: area.y + (area.h - bh) / 2, w: bw, h: bh };
  const ww = Math.min(area.w, 480);
  const workshop = { x: area.x + (area.w - ww) / 2, y: area.y, w: ww, h: area.h };
  const gw = Math.min(W - 2 * pad, (field.turned ? 980 : 620) * u);
  const topGap = ride.x - (status.x + status.w) - 2 * pad;
  const bossW = Math.min(460, topGap);
  const bossBar: Box = topGap >= 240
    ? { x: Math.round(status.x + status.w + pad + (topGap - bossW) / 2), y: pad, w: bossW, h: topH }
    : { x: area.x, y: area.y, w: area.w, h: Math.min(38, Math.max(28, 34 * u)) };
  return {
    UH, wide, u, column, short, field, area, status, ride, current, dock, workshop, brood, objective: null,
    banner: { x: area.x + area.w / 2, y: area.y + area.h / 2, w: area.w },
    bossBar,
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
