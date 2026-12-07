// Dynamo's wrong-weapon nudge (the shell's Coach decides whether the rider sees it). Pure and deterministic: it keeps
// the turret's recent hits on each brood and the rider's mounts, against sim time. No DOM, no rng.
import type { Button, CoachCue } from '../../../contracts';
import { ELEMENTS, ELEMENT_NAME, WEAPON_NAME, type Element, type Weapon } from './defs';

export const WEAPON_MATCH_CUE = 'td.weapon-match';
/** Face buttons that mount each weapon (Y / B / Z). */
export const WEAPON_BUTTON: Record<Weapon, Button> = { gatling: 'y', flame: 'z', rail: 'b' };
/** Brood colours for the pulse (match the renderer's theme). */
export const BROOD_TINT: Record<Element, string> = { blue: '#5cc8ff', red: '#ff7040', purple: '#ec4cb0' };

export interface WeaponCoachTuning {
  /** Turret hits remembered per brood (since the current weapon was mounted). */
  windowHits(): number;
  /** Fewest of those before the nudge can fire. */
  minHits(): number;
  /** Share of them resisted that makes it a mistake. */
  resistedShare(): number;
  /** A rider's mount of the counter this soon after the lead brood changes counts as knowing the matchup. */
  learnS(): number;
}
/** How long `learned: true` stays listed so the shell's ~10 Hz Coach sees it. */
export const LEARNED_HOLD_S = 1.2;

export interface WeaponCoachView {
  t: number;
  /** The brood the turret should answer now: a live boss's colour, else the radar's lead (null = nothing coming). */
  target: Element | null;
  weapon: Weapon;
  /** Mounting in progress, menu open, loading, or bots choosing: no nudge. */
  quiet: boolean;
  strongVs(el: Element): Weapon;
  mult(w: Weapon, el: Element): number;
}

export class WeaponCoach {
  private hits: Record<Element, boolean[]> = { blue: [], red: [], purple: [] };
  private lead: Element | null = null;
  private leadAt = -Infinity;
  private learnedUntil = -Infinity;
  /** Turret hits this session, and those a brood resisted (summary numbers: the share should fall as riders learn). */
  turretHits = 0; resistedHits = 0;

  constructor(private T: WeaponCoachTuning) {}

  /** A new run (or weapon): forget the evidence. */
  reset() { for (const e of ELEMENTS) this.hits[e] = []; }
  restart() { this.reset(); this.lead = null; this.leadAt = -Infinity; this.learnedUntil = -Infinity; }

  /** A turret hit on a brood (`resisted` = its matchup is under x1). */
  hit(el: Element, resisted: boolean) {
    const ring = this.hits[el];
    ring.push(resisted);
    const n = Math.max(1, Math.round(this.T.windowHits()));
    if (ring.length > n) ring.splice(0, ring.length - n);
    this.turretHits++;
    if (resisted) this.resistedHits++;
  }

  /** Called as the radar refreshes: remembers when the brood to answer changed. */
  observe(t: number, target: Element | null) {
    if (target && target !== this.lead) { this.lead = target; this.leadAt = t; }
  }

  /** The mistake, if it is happening now: the counter weapon for `target` and its brood. */
  wrong(v: WeaponCoachView): { el: Element; strong: Weapon } | null {
    if (v.quiet || !v.target) return null;
    const el = v.target, strong = v.strongVs(el);
    if (strong === v.weapon || v.mult(v.weapon, el) >= 0.999) return null; // only a weapon the brood resists
    const ring = this.hits[el];
    if (ring.length < Math.max(1, this.T.minHits())) return null;
    return ring.filter(Boolean).length / ring.length >= this.T.resistedShare() ? { el, strong } : null;
  }

  /**
   * The rider mounted `w` (bots don't count). Mounting the counter for the brood in charge counts as the right
   * thing when it answers a fresh lead or the mistake in progress. Call before the mount changes `v.weapon`.
   */
  mounted(w: Weapon, v: WeaponCoachView) {
    const target = v.target;
    if (target && w === v.strongVs(target) && w !== v.weapon && (this.wrong(v) || v.t - this.leadAt <= this.T.learnS())) this.learnedUntil = v.t + LEARNED_HOLD_S;
    this.reset();
  }

  /** `hud().cues` for this lesson. */
  cues(v: WeaponCoachView): CoachCue[] {
    if (v.t < this.learnedUntil) return [{ id: WEAPON_MATCH_CUE, kind: 'nudge', priority: 3, learned: true }];
    const w = this.wrong(v);
    if (!w) return [];
    return [{ id: WEAPON_MATCH_CUE, kind: 'nudge', priority: 3,
      show: { button: WEAPON_BUTTON[w.strong], tint: BROOD_TINT[w.el], text: `${cap(ELEMENT_NAME[w.el])} leads · mount the ${WEAPON_NAME[w.strong]}` } }];
  }
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
