// "Power bar" in Pause: riders can bring the shell's bar back in a game that draws its own HUD (chrome 'mark'). Kept per
// game on this device, like the control layout.
import type { GameChrome, GameModule } from '../../contracts';

const key = (gameId: string) => `wattcade.powerBar.${gameId}`;
export function loadPowerBar(gameId: string): boolean {
  try { return localStorage.getItem(key(gameId)) === '1'; } catch { return false; }
}
export function savePowerBar(gameId: string, on: boolean) {
  try { if (on) localStorage.setItem(key(gameId), '1'); else localStorage.removeItem(key(gameId)); } catch { /* private storage */ }
}
/** True for games that can run without the bar and let the rider choose. */
export const barOptional = (game: Pick<GameModule, 'chrome'>) => game.chrome?.hud === 'mark';
/** The chrome to draw: undefined (the full bar) when the rider asked for it. */
export const activeChrome = (game: Pick<GameModule, 'chrome'>, bar: boolean): GameChrome | undefined =>
  bar && barOptional(game) ? undefined : game.chrome;
/** Whether a corner Menu / pause mark sits top right, where the live-update chip would cover it. */
export const topRightTaken = (chrome: GameChrome | undefined) => chrome?.hud === 'mark' ? chrome.mark.corner === 'top-right'
  : chrome?.hud === 'minimal' && chrome.menu?.corner !== 'top-left';
