import type { Insets } from '../../contracts';

/** HudLayer announces changes which do not resize the conservative CSS HUD envelope. */
export const HUD_LAYOUT_EVENT = 'wattcade:hud-layout';

/** Rectangles of `els` in the surface's own pixels, clipped to it. */
function shapes(surface: HTMLElement, els: Element[]) {
  const area = surface.getBoundingClientRect();
  return els.flatMap(child => {
    const r = child.getBoundingClientRect();
    const x = Math.max(0, r.left - area.left), y = Math.max(0, r.top - area.top);
    const right = Math.min(area.width, r.right - area.left), end = Math.min(area.height, r.bottom - area.top);
    return right > x && end > y ? [{ x, y, w: right - x, h: end - y }] : [];
  });
}

/** Keep the old rectangular inset for existing games; opt-in games also get the occupied shape. */
export function readHudInsets(surface: HTMLElement | null, probe: HTMLElement | null): Insets {
  const bottom = probe?.offsetHeight ?? 0;
  const insets: Insets = { top: 0, right: 0, left: 0, bottom };
  if (!surface) return insets;
  const mark = document.querySelector('.ride-hud.is-mark');
  if (mark) return { ...insets, occlusions: shapes(surface, [...mark.querySelectorAll('[data-hud-occlusion]')]) }; // corners only: nothing across the bottom
  if (!bottom) return insets;
  const host = document.querySelector('.hud')?.closest('.ride-hud');
  if (!host) return insets; // first HUD frame has not mounted yet
  const area = surface.getBoundingClientRect();
  if (!area.width || !area.height) return insets;
  insets.occlusions = shapes(surface, [...host.querySelectorAll('[data-hud-occlusion]')]);
  insets.bottom = Math.max(bottom, ...insets.occlusions.map(r => area.height - r.y));
  return insets;
}
