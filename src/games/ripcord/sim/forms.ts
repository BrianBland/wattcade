import { isCompound, PARENTS } from './souls';
import type { Enemy, Rune, Soul, Strike } from './types';

// Strike forms (v4, pure): the hand's rune changes what an attack does, not only its power.
//   Maw   = lunging jaws: several bites on the closest foes (sustain: its kills devour).
//   Blood = a serrated line through the row ahead: everything on it opens a wound.
//   Volt  = a lightning lance: hits the nearest foe and arcs to the next one in reach, and on.
//   Siren = a sonic hammer: rings out from the hero, knocking foes back and stunning them.
// A compound blends its parents (Frenzy bites that bleed, Grinder bites that arc, Banshee rings
// that bleed, Feedback arcs that stun and shove). combat.ts applies the hits; armor rules stay there.

export type FormTuning = {
  /** Screens from the hero the jaws reach; bites per point of power. */
  mawReach: number;
  mawBites: number;
  /** Damage per point of power for a bite, an arc and a ring. */
  biteDamage: number;
  arcDamage: number;
  ringDamage: number;
  /** Length of Blood's line (screens) ahead of the first foe on it. */
  lineLen: number;
  /** Screens an arc can jump, its damage falloff per jump and its jump cap. */
  arcJump: number;
  arcFalloff: number;
  arcMax: number;
  /** Siren's ring radius (screens) and how far it throws the nearest foe back. */
  ringRadius: number;
  ringPush: number;
};
export const FORM_DEFAULTS: FormTuning = {
  mawReach: 0.55,
  mawBites: 2,
  biteDamage: 5,
  arcDamage: 2.2,
  ringDamage: 1.8,
  lineLen: 0.85,
  arcJump: 0.3,
  arcFalloff: 0.88,
  arcMax: 20,
  ringRadius: 0.7,
  ringPush: 0.06,
};

/** One foe hit by a form: damage now, a wound, a stun, a shove back (screens). */
export type FormHit = { e: Enemy; dmg: number; bleed?: boolean; stun?: boolean; push?: number };

const shapes = (form: Rune): readonly Soul[] => (isCompound(form) ? PARENTS[form] : [form]);

/**
 * Who a strike hits and how. `foes` are the live hostile, non-prop foes; `heroX` the hero's screen x.
 * `wide` adds reach (two more bites or arcs, a longer line, a wider ring). Order: nearest first.
 */
export function formHits(s: Pick<Strike, 'soul' | 'form' | 'power' | 'tags'>, foes: readonly Enemy[], heroX: number, k: FormTuning = FORM_DEFAULTS): FormHit[] {
  const power = s.power;
  const wide = s.tags.includes('wide');
  const near = foes.filter((e) => e.hp > 0).sort((a, b) => a.x - b.x || a.id - b.id);
  if (!near.length) return [];
  // A tag-only strike (no power: a stun, a wound, a thrall) keeps the plain reach: the front 20 (Maw: none), wide +2.
  if (power <= 0)
    return near.slice(0, (s.soul === 'Maw' ? 0 : 20) + (wide ? 2 : 0)).map((e) => ({ e, dmg: 0, bleed: s.soul === 'Blood' }));
  const parts = shapes(s.form ?? s.soul);
  const blend = parts.length > 1;
  const share = blend ? 0.6 : 1; // a compound's two shapes each carry 60%: a little more than one alone
  const hits = new Map<Enemy, FormHit>();
  const hit = (e: Enemy, h: Omit<FormHit, 'e'>) => {
    const prev = hits.get(e);
    if (!prev) return void hits.set(e, { e, ...h });
    prev.dmg += h.dmg;
    prev.bleed ||= h.bleed;
    prev.stun ||= h.stun;
    prev.push = Math.max(prev.push ?? 0, h.push ?? 0) || undefined;
  };
  // Blend extras: Frenzy's bites bleed, Banshee's rings bleed, Feedback's arcs stun and shove.
  const bleeds = parts.includes('Blood');
  const stuns = parts.includes('Siren');
  for (const part of parts) {
    if (part === 'Maw') {
      const bites = Math.max(1, Math.round(k.mawBites * power)) + (wide ? 2 : 0);
      for (const e of near.filter((e) => e.x - heroX <= k.mawReach + (wide ? 0.1 : 0)).slice(0, bites))
        hit(e, { dmg: power * k.biteDamage * share, bleed: blend && bleeds });
    } else if (part === 'Blood') {
      const x0 = near[0].x;
      for (const e of near.filter((e) => e.x - x0 <= k.lineLen + (wide ? 0.2 : 0)).slice(0, 20)) hit(e, { dmg: 0, bleed: true });
    } else if (part === 'Volt') {
      let at = near[0],
        dmg = power * k.arcDamage * share;
      const chain = [at];
      const max = k.arcMax + (wide ? 2 : 0);
      while (chain.length < max) {
        const next = near.find((e) => !chain.includes(e) && e.x > at.x - 1e-9 && e.x - at.x <= k.arcJump);
        if (!next) break;
        chain.push(next);
        at = next;
      }
      for (const e of chain) {
        hit(e, { dmg, stun: blend && stuns, push: blend && stuns ? k.ringPush / 2 : undefined, bleed: blend && bleeds });
        dmg *= k.arcFalloff;
      }
    } else {
      const r = k.ringRadius + (wide ? 0.15 : 0);
      for (const e of near) {
        const d = e.x - heroX;
        if (d > r) break;
        const fall = 1 - 0.5 * Math.max(0, d / r);
        hit(e, { dmg: power * k.ringDamage * fall * share, stun: true, push: k.ringPush * fall, bleed: blend && bleeds });
      }
    }
  }
  return [...hits.values()];
}

type Num = (k: string, d: number, lo: number, hi: number, step: number) => () => number;
/** The form tunables (`ripcord.mawReach`, …), read live each strike. */
export function readForms(num: Num): () => FormTuning {
  const d = FORM_DEFAULTS;
  const f = {
    mawReach: num('mawReach', d.mawReach, 0.2, 1, 0.05),
    mawBites: num('mawBites', d.mawBites, 1, 4, 0.25),
    biteDamage: num('biteDamage', d.biteDamage, 1, 10, 0.25),
    arcDamage: num('arcDamage', d.arcDamage, 0.5, 6, 0.1),
    ringDamage: num('ringDamage', d.ringDamage, 0.5, 6, 0.1),
    lineLen: num('bloodLineLen', d.lineLen, 0.2, 1.2, 0.05),
    arcJump: num('arcJump', d.arcJump, 0.1, 0.6, 0.02),
    arcFalloff: num('arcFalloff', d.arcFalloff, 0.5, 1, 0.02),
    arcMax: num('arcMax', d.arcMax, 2, 24, 1),
    ringRadius: num('ringRadius', d.ringRadius, 0.2, 1.2, 0.05),
    ringPush: num('ringPush', d.ringPush, 0, 0.15, 0.005),
  };
  return () => Object.fromEntries(Object.entries(f).map(([key, get]) => [key, get()])) as FormTuning;
}
