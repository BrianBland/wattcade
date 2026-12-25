// Procedural sprites for Dynamo Defense. All sizes are in field units scaled by `k` (px per unit).
import type { Element, TowerKind, Weapon } from '../sim/defs';

export const COL: Record<Element | 'gold', string> = { blue: '#4aa8ff', red: '#f0602e', purple: '#d83c9e', gold: '#ffd24a' };
export const LIGHT: Record<Element | 'gold', string> = { blue: '#bfe0ff', red: '#ffc8b0', purple: '#ffc4e6', gold: '#fff2b0' };
export const WEAPON_COLOR: Record<Weapon, string> = { gatling: COL.blue, flame: COL.red, rail: COL.purple };

/** `#rgb` / `#rrggbb` -> `rgba(...)` with alpha `a` (anything else is returned unchanged). */
function rgba(color: string, a: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return color;
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}

const glowCache = new Map<string, HTMLCanvasElement>();
/** Soft radial glow sprite (cached per colour). Draw with drawImage scaled to 2r. */
function glow(color: string): HTMLCanvasElement {
  let c = glowCache.get(color);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, rgba(color, 1)); gr.addColorStop(0.35, rgba(color, 0.67)); gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glowCache.set(color, c);
  return c;
}
export function glowAt(g: CanvasRenderingContext2D, color: string, x: number, y: number, r: number, a = 1) {
  if (r <= 0 || a <= 0) return;
  g.globalAlpha = Math.min(1, a); g.drawImage(glow(color), x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
}

/** The neutral Mortar's colour: a hazard-lamp lemon, paler and greener than the boss gold and the brass trim. */
const MORTAR_COL = '#f4e65c';
/** One colour per tower kind, shared by range rings, pad lights and the workshop menu. */
export const TOWER_ICON_COLOR: Record<TowerKind, string> = { tesla: COL.blue, flamer: COL.red, lens: COL.purple, mortar: MORTAR_COL };
