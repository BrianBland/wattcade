import type { Insets } from '../../contracts';

/** HudLayer announces changes which do not resize the conservative CSS HUD envelope. */
export const HUD_LAYOUT_EVENT = 'wattcade:hud-layout';

/**
 * Keep the old rectangular inset for existing games; opt-in games also get the occupied shape. An element marked
 * `data-hud-occlusion="corner"` (the corner Menu button a game with `chrome: 'none'` keeps) is listed in the shape but
 * left out of the rectangular `bottom`, so hiding the bar really frees the bottom edge; games keep their bottom-right
 * UI clear of it with `games/kit/hudCorner.ts`.
 */
export function readHudInsets(surface: HTMLElement | null, probe: HTMLElement | null): Insets {
  const bottom = probe?.offsetHeight ?? 0;
  const insets: Insets = { top: 0, right: 0, left: 0, bottom };
  if (!surface) return insets;
  const hud = document.querySelector('.hud');
  if (!hud) return insets; // first HUD frame has not mounted yet
  const host = hud.closest('.ride-hud');
  if (!bottom && !host) return insets; // the warmup HUD is hidden
  const area = surface.getBoundingClientRect();
  if (!area.width || !area.height) return insets;
  const occupied = host ? [...host.querySelectorAll('[data-hud-occlusion]')]
    : hud.classList.contains('hud-ribbon') ? [hud] : [...hud.children];
  const corner: boolean[] = [];
  insets.occlusions = occupied.flatMap(child => {
    const r = child.getBoundingClientRect();
    const x = Math.max(0, r.left - area.left), y = Math.max(0, r.top - area.top);
    const right = Math.min(area.width, r.right - area.left), end = Math.min(area.height, r.bottom - area.top);
    if (!(right > x && end > y)) return [];
    corner.push(child.getAttribute('data-hud-occlusion') === 'corner');
    return [{ x, y, w: right - x, h: end - y }];
  });
  if (host) insets.bottom = Math.max(bottom, ...insets.occlusions.filter((_, i) => !corner[i]).map(r => area.height - r.y));
  return insets;
}
