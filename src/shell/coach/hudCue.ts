// Pure: how the HUD shows the Coach's active cue. A pulse on the named control (action chips, touch keys and the
// legend all carry `data-control`), a pulse on the zone rail, and the fallback caption chip naming the button by glyph.
import type { Button, ControlTarget } from '../../contracts';
import { controlGlyph } from '../controlGlyphs';
import type { CoachShow } from './coach';

/** The `data-control` ids a target lights up. */
export function coachTargets(t: ControlTarget): Button[] {
  switch (t) {
    case 'dpad': return ['up', 'down', 'left', 'right'];
    case 'shiftersL': return ['shiftUpL', 'shiftDnL'];
    case 'shiftersR': return ['shiftUpR', 'shiftDnR'];
    case 'paddles': return [];
    default: return [t];
  }
}

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|[a-z]+|(rgb|hsl)a?\([0-9.,%\s]+\))$/i;

/** Scoped rules for the HUD's `<style>`: which keys pulse, in which colour. Empty when nothing to pulse. */
export function coachCss(show: CoachShow | null, scope = '.ride-hud'): string {
  const s = show?.cue.show; if (!s) return '';
  const tint = s.tint && SAFE_COLOR.test(s.tint) ? s.tint : s.button ? controlGlyph(s.button).color : '#ffd24a';
  const rules: string[] = [];
  const keys = s.button ? coachTargets(s.button) : [];
  if (keys.length) rules.push(`${keys.map((k) => `${scope} [data-control="${k}"]`).join(',')}{--coach-color:${tint};animation:coach-pulse 1.1s ease-in-out infinite;position:relative;z-index:1}`);
  if (s.zone) rules.push(`${scope} .zw-bar{--coach-color:${tint};animation:coach-pulse 1.1s ease-in-out infinite}`);
  return rules.join('\n');
}

/** The caption chip, or null when the Coach keeps this showing wordless. */
export function coachCaption(show: CoachShow | null): { text: string; glyph?: { glyph: string; color: string } } | null {
  const s = show?.cue.show;
  if (!show?.caption || !s?.text) return null;
  return { text: s.text, ...(s.button ? { glyph: controlGlyph(s.button) } : {}) };
}
