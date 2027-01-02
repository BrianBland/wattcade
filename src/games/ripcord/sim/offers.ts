import { ASPECTS, LEAVE, LEGENDARIES, MUTATIONS, RELICS, TOMES, cardAt, riteDef, type BuildState, type CardDef } from './cards';
import { isCompound, PARENTS, SOUL_LIST, soulCounts } from './souls';
import type { Card, Offer, OfferKind, Rune, Soul, Stage } from './types';

// Draft offers (audit §5): up to three options (left / up / right), each one that can work in
// this build and none the rider already owns. Legendaries come only from a cracked seal and are
// take-or-leave. The preselect, which wins on timeout, is the best fit for the current build.

type OfferContext = BuildState & {
  /** Souls in the current hand, for synergy. */
  slots: readonly Rune[];
  /** A cracked seal's family waiting for its reveal, else null. */
  seal: Soul | null;
  /** Tunables: offer size and how strongly offers lean into the build. */
  size: number;
  lean: number;
  /** Compounds the run has learned (tomes, fusion relics). */
  learned?: ReadonlySet<string>;
  /** The market: tithes held, and a card's price by rarity. */
  purse?: number;
  prices?: readonly [number, number, number, number];
};

type Option = { card: Card; fit: number };

/** Weighted draw without replacement. Deterministic for a given rng stream. */
function sample(list: Option[], n: number, rng: () => number, distinct?: (o: Option) => string): Option[] {
  const out: Option[] = [];
  let pool = list.slice();
  while (out.length < n && pool.length) {
    const sum = pool.reduce((s, o) => s + o.fit, 0);
    let r = rng() * sum;
    let i = 0;
    while (i < pool.length - 1 && (r -= pool[i].fit) >= 0) i++;
    const pick = pool[i];
    out.push(pick);
    const key = distinct?.(pick);
    pool = pool.filter((o, j) => j !== i && (key === undefined || distinct!(o) !== key));
    // If distinct families ran out, allow repeats rather than a short offer.
    if (!pool.length && out.length < n && key !== undefined)
      pool = list.filter((o) => !out.some((p) => p.card.id === o.card.id));
  }
  return out;
}

/** How much a family matters to the rider right now: held sockets, own teeth, local faction. */
function affinity(c: OfferContext, soul: Soul | undefined) {
  if (!soul) return 1;
  const held = soulCounts(c.slots)[soul];
  const teeth = c.own[soul];
  return 1 + c.lean * (held * 0.5 + teeth * 0.15 + (c.aspects[soul] ? 1 : 0)) + (c.local === soul ? 0.25 : 0);
}

function aspectOptions(c: OfferContext): Option[] {
  const out: Option[] = [];
  for (const soul of SOUL_LIST) {
    const held = c.aspects[soul];
    if (held) {
      // The slot is taken: offer its upgrade until epic.
      const def = ASPECTS.find((a) => a.id === held.id)!;
      if (held.level < 2 && def.canWork(c)) out.push({ card: cardAt(def, held.level + 1), fit: 1.3 * affinity(c, soul) });
    } else
      for (const def of ASPECTS.filter((a) => a.family === soul && a.canWork(c)))
        out.push({ card: cardAt(def), fit: def.weight * affinity(c, soul) });
  }
  return out;
}

function plain(defs: readonly CardDef[], c: OfferContext): Option[] {
  return defs
    .filter((d) => d.canWork(c) && (d.repeatable || !c.owned.has(d.id)) && !c.unlocks.includes('locked:' + d.id))
    .map((d) => ({ card: cardAt(d), fit: d.weight * affinity(c, d.family) }));
}

function finish(kind: OfferKind, options: Option[]): Offer | null {
  if (options.length < 2) return null;
  let preselect = 0;
  options.forEach((o, i) => {
    if (o.fit > options[preselect].fit) preselect = i;
  });
  return { kind, options: options.map((o) => o.card), preselect, until: 0 };
}

/**
 * Tome options: unread fusions lean toward the souls the rider holds; Rites whose compounds are not
 * learned yet weigh less; deep Rites turn up only rarely until the codex holds them (`seen:` unlock).
 */
function tomeOptions(c: OfferContext): Option[] {
  const learned = c.learned ?? new Set<string>();
  return TOMES.filter((d) => !c.owned.has(d.id) && !(d.teaches && learned.has(d.teaches))).map((d) => {
    let fit = d.weight;
    // (only a light lean: with a full one the two souls with the most teeth, Maw and Blood, taught every rider Frenzy)
    if (d.teaches) fit *= ((affinity(c, PARENTS[d.teaches][0]) + affinity(c, PARENTS[d.teaches][1])) / 2) ** 0.3;
    else {
      const rite = riteDef(d.id)!;
      const missing = rite.recipe.filter((r) => isCompound(r) && !learned.has(r)).length;
      fit *= missing ? 0.35 : 1.4;
      if (rite.deep && c.unlocks.includes('seen:' + d.id)) fit *= 4;
    }
    return { card: cardAt(d), fit };
  });
}

export function makeOffer(kind: OfferKind, rng: () => number, c: OfferContext): Offer | null {
  const n = Math.max(2, Math.min(3, Math.round(c.size)));
  if (kind === 'legendary') {
    // A surprise: the seal showed only its family. Its family's legendaries weigh 2, the
    // family-less ones 0.5 each (they can follow any seal), other families' never.
    if (!c.seal) return null;
    const pool = plain(LEGENDARIES, c).map((o) => ({ ...o, fit: o.card.family ? (o.card.family === c.seal ? 2 : 0) : 0.5 }));
    const [pick] = sample(
      pool.filter((o) => o.fit > 0),
      1,
      rng,
    );
    if (!pick) return null;
    return { kind, options: [pick.card, cardAt(LEAVE)], preselect: 0, until: 0 };
  }
  if (kind === 'aspect') return finish(kind, sample(aspectOptions(c), n, rng, (o) => o.card.family ?? o.card.id));
  if (kind === 'tome') return finish(kind, sample(tomeOptions(c), n, rng));
  if (kind === 'relic') return c.relics >= c.relicSlots ? null : finish(kind, sample(plain(RELICS, c), n, rng));
  if (kind === 'mutation') {
    // At most one card per thinning verb, so a draft is never three Exorcises.
    const verb = (o: Option) => (o.card.id.includes(':') ? o.card.id.split(':')[0] : o.card.id);
    return finish(kind, sample(plain(MUTATIONS, c), n, rng, verb));
  }
  if (kind === 'shop') {
    // The market: only what he can pay for, one of each kind (an aspect's next level, a mutation, a relic, a legendary).
    const price = (card: Card) => c.prices?.[card.rarity] ?? 0;
    const upgrades = aspectOptions(c).filter((o) => c.owned.has(o.card.id));
    const pool = [...upgrades, ...plain(MUTATIONS, c), ...(c.relics < c.relicSlots ? plain(RELICS, c) : []), ...plain(LEGENDARIES, c)].filter((o) => price(o.card) <= (c.purse ?? 0));
    const options = sample(pool, n, rng, (o) => o.card.kind);
    if (options.length < 2) return null;
    return { kind, options: options.map((o) => o.card), prices: options.map((o) => price(o.card)), preselect: -1, until: 0 };
  }
  return null;
}

/**
 * The kind of a draft slot. The course's `offer` wins for legendary and shop slots. A generic draft
 * gives the first aspect (the build gets a name), then the first relic, then the course's kind or
 * a rotation, the way the first Hades rooms are always boons.
 */
export function draftKind(stage: Stage, c: { aspects: number; relics: number; drafts: number }): OfferKind {
  if (stage.offer === 'legendary') return stage.offer;
  if (!c.aspects) return 'aspect';
  if (!c.relics) return 'relic';
  return stage.offer ?? (['aspect', 'mutation', 'relic'] as const)[c.drafts % 3];
}
