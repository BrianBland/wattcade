import { CATALOG, LEAVE, MOD_TEETH, SOULS, cardAt, cardDef, type BuildState, type Mod } from './cards';
import { makeOffer } from './offers';
import { isCompound, parentsOf, PARENTS, recipeAt, soulCounts } from './souls';
import type {
  BuildEngine,
  BuildOptions,
  BuildView,
  Card,
  CardId,
  Compound,
  HandResult,
  KillEvent,
  Offer,
  OfferKind,
  Rune,
  Soul,
  Stage,
  Strike,
  StrikeTag,
  Tome,
} from './types';

// The build engine (audit §5, W1-B): souls, teeth, hands, strikes and the cards that bend them.
// Pure and deterministic: randomness comes only from the rng passed in. Nothing here can reach
// the trainer, so two builds on the same ride produce the same trainer commands.

export type { Soul, Mod };
export const souls = SOULS;
export const sockets = [
  { face: 'y', arrow: 'up' },
  { face: 'z', arrow: 'left' },
  { face: 'a', arrow: 'right' },
  { face: 'b', arrow: 'down' },
] as const;
/** Legacy mutation lines, for the HUD. */
export const mutations: Record<Mod, string> = Object.fromEntries(
  CATALOG.filter((c) => c.kind === 'mutation' && !c.repeatable).map((c) => [c.name, c.short]),
) as Record<Mod, string>;
export const finishers: Record<Soul, string> = { Maw: 'Devour', Blood: 'Blood moon', Volt: 'Overload', Siren: 'Shatter' };

/** One rerolled socket's draw edits: `add` grows the rider's own teeth, `remove` thins them. */
type Edit = { add?: Soul; remove?: Soul };

/** The rider's own teeth: the six base teeth, mutation teeth in the legacy order, then edits. */
export function ownTeeth(mods: readonly Mod[], edits: readonly Edit[] = []): Soul[] {
  const own: Soul[] = [...souls, 'Maw', mods.includes('Kennel') ? 'Maw' : 'Blood'];
  for (const mod of ['Speaker stack', 'Dynamo', 'Red tide', 'Copper', 'Spawn', 'Amplifier', 'Fangs', 'Conductor'] as const)
    if (mods.includes(mod)) own.push(...MOD_TEETH[mod]!);
  for (const e of edits) {
    if (e.remove) {
      const i = own.lastIndexOf(e.remove);
      if (i >= 0) own.splice(i, 1);
    }
    if (e.add) own.push(e.add);
  }
  return own;
}
/** The draw wheel in the legacy order: own base teeth, the stage's two local teeth, the rest. */
export function teeth(local: Soul, mods: readonly Mod[], edits: readonly Edit[] = []): Soul[] {
  const own = ownTeeth(mods, edits);
  return [...own.slice(0, 6), local, local, ...own.slice(6)];
}
export function draw(wheel: readonly Soul[], rng: () => number, discard?: Rune): Soul {
  const filtered = discard ? wheel.filter((x) => x !== discard) : wheel;
  const pool = filtered.length ? filtered : wheel;
  return pool[Math.floor(rng() * pool.length)];
}

/** `form` drives the blade's shape and the strikes' (sim/forms.ts), `glow` its colours (0–2 souls). */
export type Hand = HandResult & { passive: string; form: Rune | null; glow: Soul[] };
const passives: Record<HandResult['name'], (lead: Soul) => string> = {
  Quartet: () => 'Every pulse unleashes a swarm',
  Triple: () => 'Faster pulses • cleave',
  Rainbow: () => 'All four fire together',
  'Two pair': () => 'Both pairs fire together',
  Pair: (lead) => lead + ' hits twice as hard',
};
/**
 * The blade's form: a compound carrying the lead (its other parent strongest first), else the lead.
 * A compound wears both parents' colours.
 */
export function formFor(slots: readonly Rune[], lead: Soul): Rune {
  const n = soulCounts(slots);
  let best: Rune = lead,
    score = -1;
  for (const r of slots)
    if (isCompound(r) && PARENTS[r].includes(lead)) {
      const other = PARENTS[r].find((p) => p !== lead)!;
      if (n[other] > score) {
        score = n[other];
        best = r;
      }
    }
  return best;
}
/** The soul a rune strikes with: the lead when it carries it, else its first parent. */
export const primaryOf = (r: Rune, lead?: Soul): Soul => {
  const ps = parentsOf(r);
  return lead && ps.includes(lead) ? lead : ps[0];
};

/**
 * The plain hand. A compound socket counts for both its parents. Ties for the lead go to the most
 * recently rolled socket (`recency`, higher is newer); without rolls, to the earliest socket (Y, Z, A, B).
 */
export function resolve(slots: readonly Rune[], recency: readonly number[] = []): Hand {
  const counts = soulCounts(slots);
  const count = (type: Soul) => counts[type];
  const latest = (type: Soul) => Math.max(0, ...slots.map((s, i) => (parentsOf(s).includes(type) ? (recency[i] ?? 0) : 0)));
  const types = Array.from(new Set(slots.flatMap(parentsOf)));
  // Stable sort: equal count and recency keep first-occurrence order.
  types.sort((a, b) => count(b) - count(a) || latest(b) - latest(a));
  const [lead, second] = types;
  const n = Math.min(4, count(lead));
  const make = (name: HandResult['name'], strength: number, partner?: Soul): Hand => {
    const form = formFor(slots, lead);
    const hand: Hand = { name, strength, lead, count: n, mult: 1, notes: [], passive: passives[name](lead), form, glow: [...parentsOf(form)] };
    if (partner) hand.partner = partner;
    return hand;
  };
  if (n === 4) return make('Quartet', 5);
  if (n === 3) return make('Triple', 4);
  if (n === 1) return make('Rainbow', 1);
  if (second && count(second) >= 2) return make('Two pair', 3, second);
  return make('Pair', 2);
}

type Original = { soul: Soul; power: number; form?: Rune };
export type BuildRules = {
  /** Banked rerolls one reroll spends. */
  rerollCost: number;
  /** Scale of each Rip detonation (length = number of detonations). */
  rip: readonly number[];
  /** Extra Rip chain capacity for combat (W1-C). */
  chainBonus: number;
};
export type Build = Omit<BuildEngine, 'hand' | 'rolled'> & {
  /** v8 arena: the wheel's two local teeth switch to a plate's suit at its bell (nothing else about the stage resets). */
  setLocal(soul: Soul): void;
  /** Restore a `save()` (live checkpoints). */
  load(data: unknown): void;
  /** `live` masks out spinning sockets (sim/reel.ts): they do not count until they land. */
  hand(slots: readonly Rune[], live?: readonly boolean[]): Hand;
  /** Reroll socket `index`: draws without the discard (Crooked Die keeps the better of two). */
  reroll(rng: () => number, slots: readonly Rune[], index: number): Soul;
  rolled(incoming: Rune, slots: readonly Rune[], index?: number): Strike[];
  teeth(): Soul[];
  mods(): Mod[];
  rules(): BuildRules;
  /** Pay tithes for a won objective, an elite or a Rip. Returns what was paid. */
  reward(source: 'objective' | 'elite' | 'rip', base?: number): number;
  /** A seal was cracked: its family's legendary waits for the next legendary offer. */
  crackSeal(family: Soul): void;
  /** Afterimage charge earned by cards since the last call (0..1). */
  drainCharge(): number;
  /** A short name for the build ("Volt Fork · Rusted Rosary"). */
  name(): string;
  /** What offers and `canWork` see. */
  state(): BuildState;
  /** The damage budget: the best build's kills/min stay within this × a plain build's. */
  killCeiling(): number;
  /** Owned card ids with aspect levels, for tests and reports. */
  owned(): ReadonlyArray<{ id: CardId; level: number }>;
  /** v4: tomes held this run (fusions and Rites), in the order read. */
  tomes(): Tome[];
  /** v4: compounds this run can fuse (tomes and fusion relics). */
  learned(): ReadonlySet<Compound>;
  /** v4: the held Rite whose recipe sits clockwise in the landed sockets, else null. */
  rite(slots: readonly Rune[], live?: readonly boolean[]): Tome | null;
  /** v4: a Rite's finisher strikes for a hand (sim/cards.ts RITES). */
  riteStrikes(id: CardId, hand: Hand): Strike[];
  /**
   * v4 death (Stakes calls it): the run ends. Drops cards, relics, aspects, mutations, deck edits,
   * tithes and tomes and returns the read tome ids for the codex. Ride counters (kills) stay.
   */
  wipe(): CardId[];
};

/** `ban`: souls the wheel never draws (the Oath of the Maw bans Blood). */
export function createBuild(o: BuildOptions & { ban?: readonly Soul[] }): Build {
  const ban = o.ban ?? [];
  const num = (k: string, d: number, lo: number, hi: number, step: number) => o.tuning.num(k, d, lo, hi, step);
  const maxStrikes = num('maxStrikes', 8, 4, 12, 1),
    relicSlots = num('relicSlots', 5, 3, 6, 1),
    offerSize = num('offerSize', 3, 2, 3, 1),
    lean = num('offerLean', 0.6, 0, 2, 0.05);
  const broodEvery = num('broodEvery', 3, 1, 6, 1),
    maulPower = num('maulPower', 1, 0.5, 3, 0.25),
    herdBoost = num('herdBoost', 0.25, 0, 1, 0.05),
    jawsPower = num('jawsPower', 1, 0.5, 3, 0.25),
    leechGain = num('leechCharge', 0.02, 0, 0.06, 0.005),
    leechCap = num('leechStageCap', 0.25, 0, 0.6, 0.05),
    tidePower = num('tidePower', 1, 0.5, 3, 0.25),
    forkScale = num('forkScale', 0.5, 0.25, 1, 0.05),
    magnetBoost = num('magnetBoost', 0.3, 0, 1, 0.05),
    squallPower = num('squallPower', 1, 0.5, 3, 0.25),
    echoBoost = num('echoBoost', 0.5, 0, 1.5, 0.05),
    knellPower = num('knellPower', 1, 0.5, 3, 0.25),
    belfryBoost = num('belfryBoost', 0.5, 0, 1.5, 0.05);
  const glassMult = num('glassMult', 2, 1, 3, 0.25),
    titheBoxPer = num('titheBoxPer', 2, 1, 5, 1),
    titheBoxCap = num('titheBoxCap', 3, 1, 6, 1),
    graveEvery = num('graveKills', 40, 10, 100, 5),
    graveCap = num('graveCap', 4, 1, 8, 1),
    strayPower = num('strayPower', 1, 0.5, 3, 0.25),
    censerChain = num('censerChain', 8, 0, 16, 1);
  const shepherdPower = num('shepherdPower', 3, 1, 6, 0.5),
    shepherdPerStage = num('shepherdPerStage', 3, 1, 6, 1),
    ninthEvery = num('ninthKills', 9, 5, 20, 1),
    thunderPower = num('thunderheadPower', 1, 0.5, 3, 0.25),
    requiemScale = num('requiemScale', 1 / 3, 0.1, 1, 0.05),
    ripcordScale = num('ripcordScale', 2, 1, 3, 0.25);
  const titheObjective = num('titheObjective', 2, 0, 6, 1),
    titheElite = num('titheElite', 2, 0, 6, 1),
    titheRip = num('titheRip', 1, 0, 4, 1),
    debtBonus = num('debtCollector', 2, 0, 6, 1),
    leaveTithes = num('leaveTithes', 3, 0, 8, 1),
    killCeiling = num('buildKillCeiling', 1.5, 1, 3, 0.05);

  const levels = new Map<CardId, number>(); // owned non-repeatable cards → aspect level (0 for others)
  const taken: CardId[] = []; // every take in order, including repeatable thinning
  const edits: Edit[] = [];
  let tithes = 0,
    local: Soul = 'Siren',
    district = -1,
    districtKills = 0,
    kills = 0,
    devours = 0,
    charge = 0,
    leechStage = 0,
    shepherdStage = 0,
    requiemUsed = false,
    fenrirUsed = false,
    seal: Soul | null = null,
    serial = 0;
  let recency = [0, 0, 0, 0];
  let history: Original[] = [];
  let lastSacrifice: Strike[] = [];
  let lastSlots: readonly Rune[] = [];
  let viewKey = '',
    viewed: BuildView | null = null;

  // Derived views recompute only after a take or a stage change (snapshots read them every frame).
  let version = 0;
  const memo = <T>(f: () => T) => {
    let at = -1,
      value: T;
    return () => {
      if (at !== version) {
        value = f();
        at = version;
      }
      return value;
    };
  };
  const owns = (id: CardId) => levels.has(id);
  const level = (id: CardId) => levels.get(id) ?? -1;
  const aspectOf = (soul: Soul) => {
    const id = [...levels.keys()].find((k) => cardDef(k)?.kind === 'aspect' && cardDef(k)?.family === soul);
    return id ? { id, level: levels.get(id)! } : undefined;
  };
  const mods = memo(() => taken.filter((id) => cardDef(id)?.kind === 'mutation' && !cardDef(id)!.repeatable).map((id) => cardDef(id)!.name as Mod));
  const wheel = memo(() => teeth(local, mods(), edits).filter((s) => !ban.includes(s)));
  const ownCounts = memo(() => {
    const own = ownTeeth(mods(), edits).filter((s) => !ban.includes(s));
    return Object.fromEntries(souls.map((s) => [s, own.filter((x) => x === s).length])) as Record<Soul, number>;
  });
  const relics = memo(() => [...levels.keys()].filter((id) => cardDef(id)?.kind === 'relic'));
  const state = (): BuildState => ({
    own: ownCounts(),
    local,
    aspects: Object.fromEntries(souls.flatMap((s) => (aspectOf(s) ? [[s, aspectOf(s)!]] : []))),
    owned: new Set(levels.keys()),
    relics: relics().length,
    relicSlots: relicSlots(),
    unlocks: o.unlocks,
  });

  /** Hand rank with relic and legendary rules applied. */
  function hand(slots: readonly Rune[], rec: readonly number[] = recency, held = true): Hand & { virtual?: boolean } {
    if (held) lastSlots = slots;
    const h: Hand & { virtual?: boolean } = { ...resolve(slots, rec) };
    const notes: string[] = [];
    if (h.name === 'Two pair' && owns('rusted-rosary')) {
      Object.assign(h, { name: 'Triple', strength: 4, count: 3, passive: passives.Triple(h.lead) });
      notes.push('Rusted Rosary');
    }
    if (h.name === 'Rainbow' && owns('bent-halo')) {
      const pool = wheel();
      const rarest = [...souls].sort((a, b) => pool.filter((x) => x === a).length - pool.filter((x) => x === b).length)[0];
      Object.assign(h, { name: 'Quartet', strength: 5, count: 4, lead: rarest, virtual: true, passive: passives.Quartet(rarest) });
      delete h.partner;
      notes.push('Bent Halo');
    } else if (h.name === 'Rainbow' && owns('black-mass')) {
      h.strength = 5;
      notes.push('Black Mass');
    }
    if (owns('glass-reliquary')) {
      h.mult = glassMult();
      notes.push('Glass Reliquary');
    }
    h.notes = notes;
    if (h.virtual) Object.assign(h, { form: h.lead, glow: [h.lead] });
    else if (h.lead !== resolve(slots, rec).lead) Object.assign(h, { form: formFor(slots, h.lead), glow: [...parentsOf(formFor(slots, h.lead))] });
    return h;
  }
  const strength = (slots: readonly Rune[]) => hand(slots, [0, 0, 0, 0], false).strength;

  /** Keep at most maxStrikes: the overflow merges into one larger strike. */
  function cap(list: Strike[]): Strike[] {
    const max = Math.max(1, Math.round(maxStrikes()));
    if (list.length <= max) return list;
    const keep = list.slice(0, max - 1),
      rest = list.slice(max - 1);
    const tags = Array.from(new Set(rest.flatMap((s) => s.tags)));
    const power = rest.reduce((n, s) => n + s.power * (s.scale ?? 1), 0);
    const bySoul = souls.map((s) => rest.filter((r) => r.soul === s).length);
    const soul = souls[bySoul.indexOf(Math.max(...bySoul))];
    return [...keep, { soul, power, tags, source: 'card' }];
  }
  const strike = (soul: Soul, power: number, source: Strike['source'], tags: readonly StrikeTag[] = [], form?: Rune): Strike =>
    form && form !== soul ? { soul, power, tags, source, form } : { soul, power, tags, source };

  /**
   * One original attack and what the build adds to it. Echoes and copies replay entries of
   * `history`, which holds originals only, so nothing can echo an echo.
   */
  function expand(orig: Original, source: 'pulse' | 'roll'): Strike[] {
    const { soul, power, form } = orig;
    const out: Strike[] = [];
    const L = (soul: Soul, key: string) => level(soul.toLowerCase() + '-' + key);
    const previous = history.at(-1);
    if (soul === 'Siren') {
      const choir = L('Siren', 'choir');
      const echo = L('Siren', 'echo');
      const knell = L('Siren', 'knell');
      if (!previous) out.push(strike('Siren', power, source, [], form));
      else {
        const n = choir >= 2 ? 3 : choir >= 0 ? 2 : 1;
        const scale =
          1 + (echo >= 0 ? echoBoost() * (echo + 1) : 0) + (choir >= 1 ? 0.25 : 0) + (mods().includes('Amplifier') ? belfryBoost() : 0);
        for (const h of history.slice(-n).reverse()) out.push(strike(h.soul, power * scale, 'echo', ['echo'], h.form));
      }
      if (knell >= 0) out.push(strike('Siren', knellPower() * (knell + 1), 'card', knell >= 2 ? ['stun', 'wide', 'armor'] : ['stun', 'wide']));
      return out;
    }
    const m = mods();
    const herd = L('Maw', 'herd'),
      magnet = L('Volt', 'magnet');
    const lead =
      soul === 'Maw' && herd >= 0
        ? strike('Maw', power * (1 + herdBoost() * (herd + 1)), source, ['chain', 'wide'], form)
        : soul === 'Volt' && magnet >= 0
          ? strike('Volt', power * (1 + magnetBoost() * (magnet + 1)), source, ['armor'], form)
          : strike(soul, power, source, [], form);
    out.push(lead);
    if (soul === 'Maw') {
      if (m.includes('Fangs')) out.push(strike('Maw', power, 'card'));
      if (m.includes('Mimic jaw') && previous) out.push(strike(previous.soul, power, 'echo', ['echo'], previous.form));
      const maul = L('Maw', 'maul');
      if (maul >= 0) out.push(strike('Blood', maulPower() * (maul + 1), 'card', ['bleed']));
    }
    if (soul === 'Volt') {
      if (m.includes('Thunder god')) out.push(strike('Volt', power, 'card'), strike('Volt', power, 'card'));
      if (m.includes('Supercell')) out.push(strike('Maw', power, 'card', ['pack']), strike('Maw', power, 'card', ['pack']));
      if (m.includes('Copper')) out.push(strike('Blood', power, 'card', ['bleed']));
      const fork = L('Volt', 'fork');
      for (let i = 0; i < (fork >= 0 ? fork + 2 : 0); i++) out.push(strike('Volt', power * forkScale(), 'card', ['chain']));
      const squall = L('Volt', 'squall');
      if (squall >= 0) out.push(strike('Volt', squallPower() * (squall + 1), 'card', squall >= 2 ? ['wide', 'stun'] : ['wide']));
    }
    if (soul === 'Blood') {
      const tide = L('Blood', 'tide');
      if (tide >= 0) out.push(strike('Blood', tidePower() * (tide + 1), 'card', ['bleed', 'wide']));
    }
    if (out.some((s) => s.soul === 'Blood') && m.includes('Conductor')) out.push(strike('Volt', power, 'card'));
    history.push(orig);
    if (history.length > 3) history.shift();
    return out;
  }

  function pulse(slots: readonly Rune[], active: number): Strike[] {
    const h = hand(slots);
    const vane = owns('weathervane') ? 1 : 0;
    const form = (soul: Soul) => (h.form && parentsOf(h.form).includes(soul) ? h.form : undefined);
    let originals: Original[];
    if (h.virtual) originals = [{ soul: h.lead, power: h.count }];
    else if (h.name === 'Rainbow') originals = slots.map((r) => ({ soul: primaryOf(r), power: (h.strength >= 5 ? 2 : 1) + vane, form: r }));
    else if (h.name === 'Two pair') originals = [h.lead, h.partner!].map((soul) => ({ soul, power: 2 + vane, form: form(soul) }));
    else {
      const rune = slots[((active % slots.length) + slots.length) % slots.length];
      const soul = primaryOf(rune, h.lead);
      originals = [{ soul, power: soul === h.lead ? h.count : soul === h.partner ? 2 : 1, form: rune }];
    }
    // Scalers add to the first original. A Siren in hand with the Lantern repeats relic triggers.
    const counts = soulCounts(slots);
    const lantern = owns('lantern-of-ash') && counts.Siren > 0 ? 2 : 1;
    let bonus = 0;
    if (owns('tithe-box')) bonus += Math.min(titheBoxCap(), Math.floor(tithes / titheBoxPer()));
    if (owns('gravedigger')) bonus += Math.min(graveCap(), Math.floor(districtKills / graveEvery()));
    originals[0] = { ...originals[0], power: originals[0].power + bonus * lantern };
    const out = originals.flatMap((orig) => expand(orig, 'pulse'));
    if (owns('patron-of-strays') && counts.Maw === 1)
      for (let i = 0; i < lantern; i++) out.push(strike('Maw', strayPower(), 'card', ['ally', 'pack']));
    if (owns('thunderhead')) out.push(strike('Volt', thunderPower(), 'card', ['chain']));
    if (owns('requiem-engine') && !requiemUsed && lastSacrifice.length && originals.some((x) => x.soul === 'Siren')) {
      requiemUsed = true;
      for (const s of lastSacrifice) out.push({ ...s, power: s.power * requiemScale(), source: 'echo', tags: [...s.tags, 'echo'] });
    }
    return cap(out.map((s) => (h.mult !== 1 ? { ...s, power: s.power * h.mult } : s)));
  }

  function rolled(incoming: Rune, slots: readonly Rune[], index?: number): Strike[] {
    if (index !== undefined && index >= 0 && index < recency.length) {
      recency = [...recency];
      recency[index] = ++serial;
    }
    const h = hand(slots);
    return cap(expand({ soul: primaryOf(incoming, h.lead), power: h.count, form: incoming }, 'roll'));
  }

  function sacrifice(slots: readonly Rune[]) {
    const h = hand(slots);
    const tie = owns('weathervane') && (h.name === 'Two pair' || h.name === 'Rainbow');
    const out: Strike[] = [strike(h.lead, 4 + h.strength, 'sacrifice', ['wide'])];
    if (h.partner) out.push(strike(h.partner, tie ? 4 + h.strength : 4, 'sacrifice', ['wide']));
    lastSacrifice = out;
    let keep = slots.map(() => false);
    if (owns('hubcap-halo')) keep = slots.map(() => true);
    else if (owns('fenrirs-collar') && !fenrirUsed && slots.every((s) => parentsOf(s).includes('Maw'))) {
      fenrirUsed = true;
      keep = slots.map(() => true);
    } else if (owns('martyrs-nail')) {
      const newest = Math.max(...recency);
      if (newest > 0) keep[recency.indexOf(newest)] = true;
    }
    recency = recency.map((r, i) => (keep[i] ? r : 0));
    return { strikes: cap(out), keep };
  }

  function killed(e: KillEvent): Strike[] {
    kills++;
    districtKills++;
    const out: Strike[] = [];
    if (e.by === 'Blood') {
      const jaws = level('blood-jaws');
      for (let i = 0; i <= jaws; i++) out.push(strike('Blood', jawsPower(), 'card', ['bleed']));
      const leech = level('blood-leech');
      if (leech >= 0 && leechStage < leechCap()) {
        const gain = Math.min(leechCap() - leechStage, leechGain() * (1 + leech * 0.5));
        leechStage += gain;
        charge += gain;
      }
    }
    if (owns('the-ninth-wound') && kills % Math.round(ninthEvery()) === 0)
      out.push(strike('Blood', 2 + soulCounts(lastSlots).Blood, 'card', ['bleed', 'wide']));
    // The devour family: Maw kills rise as cult thralls (combat caps them with `maxAllies`).
    if (e.by === 'Maw') {
      devours++;
      const brood = level('maw-brood');
      const every = mods().includes('Broodmother') ? 1 : brood >= 0 ? Math.max(1, Math.round(broodEvery()) - brood) : 0;
      if (owns('the-shepherd') && e.armored && shepherdStage < shepherdPerStage()) {
        shepherdStage++;
        out.push({ ...strike('Maw', shepherdPower(), 'card', ['ally', 'pack']), thrall: e.kind });
      } else if (every && devours % every === 0) out.push({ ...strike('Maw', 0, 'card', ['ally']), thrall: e.kind });
    }
    return cap(out);
  }

  function take(id: CardId) {
    const def = cardDef(id);
    if (!def) return;
    version++;
    if (def.id === LEAVE.id) {
      tithes += leaveTithes();
      seal = null;
      return;
    }
    if (def.kind === 'legendary') seal = null;
    taken.push(id);
    if (def.repeatable) {
      const soul = def.family!;
      if (id.startsWith('exorcise:')) edits.push({ remove: soul });
      else if (id.startsWith('twin:')) edits.push({ add: soul });
      else {
        // Consecrate: the most common other own tooth becomes this soul.
        const own = ownCounts();
        const from = souls.filter((s) => s !== soul).sort((a, b) => own[b] - own[a])[0];
        if (own[from] > 0) edits.push({ remove: from, add: soul });
      }
      return;
    }
    if (def.kind === 'aspect') {
      const held = aspectOf(def.family!);
      if (held && held.id !== id) return; // one aspect per family
      levels.set(id, held ? Math.min(2, held.level + 1) : 0);
      return;
    }
    if (owns(id)) return;
    if (def.kind === 'relic' && relics().length >= relicSlots()) return;
    levels.set(id, 0);
  }

  function odds(slots: readonly Rune[]): number[] {
    const base = strength(slots);
    const pool = wheel();
    const twice = owns('crooked-die');
    return slots.map((held, i) => {
      const options = pool.filter((x) => x !== held);
      if (!options.length) return 0;
      const better = options.filter((x) => {
        const next: Rune[] = [...slots];
        next[i] = x;
        return strength(next) > base;
      }).length;
      const p = better / options.length;
      return twice ? 1 - (1 - p) ** 2 : p;
    });
  }

  const tomeIds = () => taken.filter((id) => cardDef(id)?.kind === 'tome');
  const learned = memo(() => new Set([...levels.keys()].flatMap((id) => (cardDef(id)?.teaches ? [cardDef(id)!.teaches!] : []))));
  const tomes = memo((): Tome[] =>
    tomeIds().map((id) => {
      const d = cardDef(id)!;
      const t: Tome = { id, name: d.name, kind: d.recipe ? 'rite' : 'fusion' };
      if (d.recipe) t.recipe = [...d.recipe];
      if (d.teaches) t.teaches = d.teaches;
      return t;
    }),
  );
  const ritePower = num('ritePower', 6, 2, 12, 0.5),
    riteThralls = num('riteThralls', 3, 0, 6, 1);
  function riteStrikes(id: CardId, h: Hand): Strike[] {
    const p = ritePower() + h.strength;
    const big: StrikeTag[] = ['wide', 'armor'];
    const thrall = (n: number) => Array.from({ length: n }, (): Strike => ({ soul: 'Maw', power: 0, tags: ['ally'], source: 'rite', thrall: 'monk' }));
    switch (id) {
      case 'rite:gorge':
        return [strike('Maw', p, 'rite', big, 'Frenzy'), strike('Maw', p, 'rite', big, 'Maw'), ...thrall(Math.round(riteThralls()))];
      case 'rite:dead-signal':
        return [strike('Volt', p, 'rite', [...big, 'stun'], 'Feedback'), strike('Siren', p, 'rite', [...big, 'stun'], 'Siren')];
      case 'rite:schism':
        return [strike('Maw', p + 2, 'rite', big, 'Maw'), strike('Siren', p + 2, 'rite', [...big, 'stun'], 'Siren')];
      case 'rite:short':
        return [strike('Blood', p + 2, 'rite', [...big, 'bleed'], 'Blood'), strike('Volt', p + 2, 'rite', big, 'Volt')];
      case 'rite:red-choir':
        return [strike('Blood', p, 'rite', [...big, 'bleed', 'stun'], 'Banshee'), strike('Siren', p, 'rite', [...big, 'stun'], 'Banshee')];
      case 'rite:teeth':
        return [strike('Maw', p + 1, 'rite', big, 'Grinder'), strike('Volt', p + 1, 'rite', big, 'Grinder'), ...thrall(1)];
      default:
        return [strike(h.lead, 4 + h.strength, 'sacrifice', ['wide'])];
    }
  }
  function wipe(): CardId[] {
    const read = tomeIds();
    version++;
    levels.clear();
    taken.splice(0);
    edits.splice(0);
    tithes = 0;
    charge = 0;
    seal = null;
    history = [];
    lastSacrifice = [];
    recency = [0, 0, 0, 0];
    return read;
  }

  const ownedCards = (): Card[] =>
    [...levels.entries()].map(([id, lv]) => cardAt(cardDef(id)!, lv));

  const build: Build = {
    hand: (slots, live) =>
      live && live.some((v) => !v) ? hand(slots.filter((_, i) => live[i]), recency.filter((_, i) => live[i])) : hand(slots),
    draw: (rng, discard) => draw(wheel(), rng, discard),
    reroll(rng, slots, index) {
      const pool = wheel();
      const first = draw(pool, rng, slots[index]);
      if (!owns('crooked-die')) return first;
      const second = draw(pool, rng, slots[index]);
      const with_ = (s: Soul) => strength(slots.map((x, i) => (i === index ? s : x)));
      return with_(second) > with_(first) ? second : first;
    },
    pulse,
    rolled,
    sacrifice,
    killed,
    offer(kind: OfferKind, stage: Stage, rng: () => number): Offer | null {
      return makeOffer(kind, stage, rng, { ...state(), slots: lastSlots, seal, size: offerSize(), lean: lean(), learned: learned() });
    },
    take,
    load(data) {
      const d = data as Partial<{ taken: CardId[]; levels: [CardId, number][]; edits: Edit[]; tithes: number; kills: number; districtKills: number; district: number; seal: Soul | null }>;
      version++;
      levels.clear();
      for (const [id, lv] of d.levels ?? []) if (cardDef(id)) levels.set(id, lv);
      taken.splice(0, taken.length, ...(d.taken ?? []).filter((id) => cardDef(id)));
      edits.splice(0, edits.length, ...(d.edits ?? []));
      tithes = d.tithes ?? 0;
      kills = d.kills ?? 0;
      districtKills = d.districtKills ?? 0;
      district = d.district ?? -1;
      seal = d.seal ?? null;
    },
    earn(n) {
      tithes += Math.max(0, Math.round(n));
    },
    spend(n) {
      if (n < 0 || n > tithes) return false;
      tithes -= n;
      return true;
    },
    reward(source, base) {
      const pay = base ?? (source === 'objective' ? titheObjective() : source === 'elite' ? titheElite() : titheRip());
      const n = Math.max(0, Math.round(pay)) + (source === 'objective' && owns('debt-collector') ? debtBonus() : 0);
      tithes += n;
      return n;
    },
    crackSeal(family) {
      seal = family;
    },
    setLocal(soul: Soul) {
      if (soul === local) return;
      version++;
      local = soul;
    },
    enterStage(stage) {
      version++;
      local = stage.faction;
      if (stage.district !== district) {
        district = stage.district;
        districtKills = 0;
      }
      leechStage = 0;
      shepherdStage = 0;
      requiemUsed = false;
      fenrirUsed = false;
    },
    view(slots): BuildView {
      const key = version + '|' + tithes + '|' + slots.join();
      if (viewKey === key && viewed) return viewed;
      viewKey = key;
      const pool = wheel();
      return (viewed = {
        cards: ownedCards().map(({ id, name, short, icon, rarity, family, kind }) =>
          family ? { id, name, short, icon, rarity, family, kind } : { id, name, short, icon, rarity, kind },
        ),
        teeth: Object.fromEntries(souls.map((s) => [s, pool.filter((x) => x === s).length])) as Record<Soul, number>,
        tithes,
        odds: odds(slots),
      });
    },
    save: () => ({
      taken: [...taken],
      levels: [...levels.entries()],
      edits: edits.map((e) => ({ ...e })),
      tithes,
      kills,
      districtKills,
      district,
      seal,
    }),
    teeth: wheel,
    mods,
    rules: () => ({
      rerollCost: owns('glass-reliquary') ? 2 : 1,
      rip: [1, ...(owns('censer-chain') ? [1] : []), ...(owns('the-ripcord') ? [ripcordScale()] : [])],
      chainBonus: owns('censer-chain') ? censerChain() : 0,
    }),
    drainCharge() {
      const n = charge;
      charge = 0;
      return n;
    },
    name() {
      const aspects = souls.flatMap((s) => {
        const a = aspectOf(s);
        return a ? [s + ' ' + cardDef(a.id)!.name + ['', ' II', ' III'][a.level]] : [];
      });
      const rest = [...levels.keys()].filter((id) => cardDef(id)!.kind !== 'aspect').map((id) => cardDef(id)!.name);
      return [...aspects, ...rest].join(' · ') || 'None';
    },
    state,
    killCeiling,
    owned: () => [...levels.entries()].map(([id, lv]) => ({ id, level: lv })),
    tomes,
    learned,
    rite(slots, live) {
      for (const t of tomes()) if (t.recipe && recipeAt(slots, t.recipe, live) >= 0) return t;
      return null;
    },
    riteStrikes,
    wipe,
  };
  const engine: BuildEngine = build; // the §7 contract still holds
  void engine;
  return build;
}
