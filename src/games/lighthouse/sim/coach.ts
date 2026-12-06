// Keeper's Light's build nudge as Coach cues (src/shell/coach). The sim lists a cue while the rider is watching and
// something is affordable; the shell's Coach decides whether the rider sees it (its gaps, cooldowns, mastery and the
// rider's Tips setting replace the old 45 s toast). Pure and deterministic. No DOM, no rng.
import type { CoachCue } from '../../../contracts';

export const BUILD_CUE = 'lh.build';
export const DECOR_CUE = 'lh.decorate';
/** How long `learned: true` stays listed so the shell's ~10 Hz Coach sees it. */
export const LEARNED_HOLD_S = 1.2;
/** Gold for building, pink for decorating (the old toasts' colours). */
export const BUILD_TINT = '#ffd84a', DECOR_TINT = '#ffb3e6';

/** What the build menu would open on, and where: the plot the world glows on (-1 = the lighthouse). */
export interface BuildSuggestion { row: string; name: string; plot: number }

/** The caption, 8 words at most and naming no button (the Coach shows the A glyph beside it). */
export function buildText(s: BuildSuggestion): string {
  return s.row === 'upgrade' ? `Upgrade your ${s.name}` : s.row === 'lens' ? 'Upgrade the lighthouse lens' : `You can build a ${s.name}`;
}

export interface LhCoachView {
  t: number;
  /** Watching (no menu open) and a rider, not the autopilot. */
  watching: boolean;
  build: BuildSuggestion | null;
  /** Nothing to build, but coin to spare and something to decorate with. */
  decor: boolean;
}

export class LhCoach {
  private builtUntil = -Infinity;
  private decoratedUntil = -Infinity;
  /** The rider built, upgraded or raised the lens from the build menu (the autopilot never calls this). */
  built(t: number) { this.builtUntil = t + LEARNED_HOLD_S; }
  /** The rider bought a decoration. */
  decorated(t: number) { this.decoratedUntil = t + LEARNED_HOLD_S; }

  cues(v: LhCoachView): CoachCue[] {
    const out: CoachCue[] = [];
    if (v.t < this.builtUntil) out.push({ id: BUILD_CUE, kind: 'nudge', priority: 1, learned: true });
    else if (v.watching && v.build) out.push({ id: BUILD_CUE, kind: 'nudge', priority: 1, show: { button: 'a', tint: BUILD_TINT, text: buildText(v.build) } });
    if (v.t < this.decoratedUntil) out.push({ id: DECOR_CUE, kind: 'nudge', priority: 1, learned: true });
    else if (v.watching && !v.build && v.decor) out.push({ id: DECOR_CUE, kind: 'nudge', priority: 1, show: { button: 'a', tint: DECOR_TINT, text: 'Coin to spare: decorate the town' } });
    return out;
  }
}
