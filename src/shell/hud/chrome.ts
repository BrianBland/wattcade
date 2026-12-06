// Pure: how much of the instrument bar a ride shows (GameHud.chrome + the rider's Pause choice), whether the rider is
// off the target the bar would show, and the peek timer that slides the bar back in while they stay off it.
import type { BikeState, GameHud, PowerBarPref } from '../../contracts';
import { cadenceStatus } from './zoneMath';
import type { ZoneView } from './ZoneWidget';

/** Off target this long before the bar slides back in. */
export const PEEK_IN_S = 5;
/** Back on target this long before it slides away again. */
export const PEEK_OUT_S = 3;

export interface ChromeMode {
  /** The bar is hidden (the corner Menu button stays). */
  hidden: boolean;
  /** Drifting off target brings it back for a while ('never' turns this off: the rider asked for no bar). */
  peeks: boolean;
}

/** The game's wish, overridden by the rider's per-game Pause choice. */
export function chromeMode(game: GameHud['chrome'], pref: PowerBarPref | undefined): ChromeMode {
  if (pref === 'always') return { hidden: false, peeks: false };
  if (pref === 'never') return { hidden: true, peeks: false };
  const hidden = game === 'none';
  return { hidden, peeks: hidden };
}

/** True while the rider is outside a target the bar shows: the zone band, or the cadence band. Unknown readings are never off. */
export function offTarget(view: ZoneView, hud: GameHud, bike: Pick<BikeState, 'cadence3s' | 'hr5s'>): boolean {
  const t = hud.targetZone;
  const zoneKnown = view.source !== 'hr' || bike.hr5s != null;
  if (t && zoneKnown && (view.pos.zone < t.min || view.pos.zone > t.max)) return true;
  const cad = cadenceStatus(bike.cadence3s, hud.targetCadence);
  return cad === 'low' || cad === 'high';
}

/** Hysteresis for the bar's return: in after PEEK_IN_S off target, out after PEEK_OUT_S back on. */
export class ChromePeek {
  private off = 0; private on = 0; private showing = false;
  constructor(private inS = PEEK_IN_S, private outS = PEEK_OUT_S) {}
  get visible() { return this.showing; }
  tick(dtS: number, isOff: boolean): boolean {
    if (isOff) { this.off += dtS; this.on = 0; if (this.off >= this.inS) this.showing = true; }
    else { this.on += dtS; this.off = 0; if (this.on >= this.outS) this.showing = false; }
    return this.showing;
  }
  reset() { this.off = 0; this.on = 0; this.showing = false; }
}

/** The returning bar is one short pill (zone rail, power, cadence) in the bottom row, never a band above it. */
export const PEEK_PILL_MIN = 200;
export const PEEK_PILL_MAX = 420;

/** Where the pill sits, in px from the HUD's left edge; `above` when the row has no room beside its buttons. */
export interface PeekSlot { left: number; width: number; above: boolean }

/**
 * Pure: place the pill in the bottom row beside any floating buttons. The row runs from rowL to rowR (the corner Menu
 * button already excluded); `float` is the floating button row's horizontal extent. The pill takes the wider free span,
 * as close to the middle of the screen as that span allows. Only when neither span fits PEEK_PILL_MIN does it sit one
 * row up, centred.
 */
export function peekSlot(hostW: number, rowL: number, rowR: number, float?: { l: number; r: number }, gap = 8): PeekSlot {
  const spans: [number, number][] = float ? [[rowL, float.l - gap], [float.r + gap, rowR]] : [[rowL, rowR]];
  const [a, b] = spans.reduce((best, s) => (s[1] - s[0] > best[1] - best[0] ? s : best));
  if (b - a >= PEEK_PILL_MIN) {
    const width = Math.floor(Math.min(PEEK_PILL_MAX, b - a));
    const left = Math.min(b - width, Math.max(a, hostW / 2 - width / 2));
    return { left: Math.round(left), width, above: false };
  }
  const width = Math.max(0, Math.floor(Math.min(PEEK_PILL_MAX, rowR - rowL)));
  return { left: Math.round(rowL + (rowR - rowL - width) / 2), width, above: true };
}
