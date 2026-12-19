import { CATALOG, LEAVE, MOD_TEETH, SOULS, cardAt, cardDef, type BuildState, type Mod } from './cards';
import { makeOffer } from './offers';
import type {
  BuildEngine,
  BuildOptions,
  BuildView,
  Card,
  CardId,
  HandResult,
  KillEvent,
  Offer,
  OfferKind,
  Soul,
  Stage,
  Strike,
  StrikeTag,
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
export const finishers: Record<Soul, string> = { Wolf: 'Fenrir', Blood: 'Blood moon', Storm: 'Tempest', Bell: 'Requiem' };

/** One rerolled socket's draw edits: `add` grows the rider's own teeth, `remove` thins them. */
type Edit = { add?: Soul; remove?: Soul };

/** The rider's own teeth: the six base teeth, mutation teeth in the legacy order, then edits. */
export function ownTeeth(mods: readonly Mod[], edits: readonly Edit[] = []): Soul[] {
  const own: Soul[] = [...souls, 'Wolf', mods.includes('Kennel') ? 'Wolf' : 'Blood'];
  for (const mod of ['Sanctuary', 'Dynamo', 'Red tide', 'Copper', 'Litter', 'Belfry', 'Fangs', 'Conductor'] as const)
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
export function draw(wheel: readonly Soul[], rng: () => number, discard?: Soul): Soul {
  const filtered = discard ? wheel.filter((x) => x !== discard) : wheel;
  const pool = filtered.length ? filtered : wheel;
  return pool[Math.floor(rng() * pool.length)];
}

export type Hand = HandResult & { passive: string };
const passives: Record<HandResult['name'], (lead: Soul) => string> = {
  Quartet: () => 'Every pulse unleashes a swarm',
  Triple: () => 'Faster pulses • cleave',
  Rainbow: () => 'All four fire together',
  'Two pair': () => 'Both pairs fire together',
  Pair: (lead) => lead + ' hits twice as hard',
};
/**
 * The plain hand. Ties for the lead go to the most recently rolled socket (`recency`, higher is
 * newer); without rolls, to the earliest socket (Y, Z, A, B).
 */
export function resolve(slots: readonly Soul[], recency: readonly number[] = []): Hand {
  const count = (type: Soul) => slots.filter((s) => s === type).length;
  const latest = (type: Soul) => Math.max(0, ...slots.map((s, i) => (s === type ? (recency[i] ?? 0) : 0)));
  const types = Array.from(new Set(slots));
  // Stable sort: equal count and recency keep first-occurrence order.
  types.sort((a, b) => count(b) - count(a) || latest(b) - latest(a));
  const [lead, second] = types;
  const n = count(lead);
  const make = (name: HandResult['name'], strength: number, partner?: Soul): Hand => {
    const hand: Hand = { name, strength, lead, count: n, mult: 1, notes: [], passive: passives[name](lead) };
    if (partner) hand.partner = partner;
    return hand;
  };
  if (n === 4) return make('Quartet', 5);
  if (n === 3) return make('Triple', 4);
  if (n === 1) return make('Rainbow', 1);
  if (count(second) === 2) return make('Two pair', 3, second);
  return make('Pair', 2);
}

type Original = { soul: Soul; power: number };
export type BuildRules = {
  /** Banked rerolls one reroll spends. */
  rerollCost: number;
  /** Scale of each Rip detonation (length = number of detonations). */
  rip: readonly number[];
  /** Extra Rip chain capacity for combat (W1-C). */
  chainBonus: number;
};
export type Build = Omit<BuildEngine, 'hand' | 'rolled'> & {
  /** Restore a `save()` (live checkpoints). */
  load(data: unknown): void;
  /** `live` masks out spinning sockets (sim/reel.ts): they do not count until they land. */
  hand(slots: readonly Soul[], live?: readonly boolean[]): Hand;
  /** Reroll socket `index`: draws without the discard (Crooked Die keeps the better of two). */
  reroll(rng: () => number, slots: readonly Soul[], index: number): Soul;
  rolled(incoming: Soul, slots: readonly Soul[], index?: number): Strike[];
  teeth(): Soul[];
  mods(): Mod[];
  rules(): BuildRules;
  /** Pay tithes for a won objective, an elite or a Rip. Returns what was paid. */
  reward(source: 'objective' | 'elite' | 'rip', base?: number): number;
  /** A seal was cracked: its family's legendary waits for the next legendary offer. */
  crackSeal(family: Soul): void;
  /** Afterimage charge earned by cards since the last call (0..1). */
  drainCharge(): number;
  /** A short name for the build ("Storm Fork · Rusted Rosary"). */
  name(): string;
  /** What offers and `canWork` see. */
  state(): BuildState;
  /** The damage budget: the best build's kills/min stay within this × a plain build's. */
  killCeiling(): number;
  /** Owned card ids with aspect levels, for tests and reports. */
  owned(): ReadonlyArray<{ id: CardId; level: number }>;
};

/** `ban`: souls the wheel never draws (Oath of Wolves bans Blood). */
export function createBuild(o: BuildOptions & { ban?: readonly Soul[] }): Build {
  const ban = o.ban ?? [];
  const num = (k: string, d: number, lo: number, hi: number, step: number) => o.tuning.num(k, d, lo, hi, step);
  const maxStrikes = num('maxStrikes', 8, 4, 12, 1),
    relicSlots = num('relicSlots', 5, 3, 6, 1),
    offerSize = num('offerSize', 3, 2, 3, 1),
    lean = num('offerLean', 0.6, 0, 2, 0.05);
  const pupPower = num('huntPupPower', 1, 0.5, 3, 0.25),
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
    local: Soul = 'Bell',
    district = -1,
    districtKills = 0,
    kills = 0,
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
  let lastSlots: readonly Soul[] = [];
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
  function hand(slots: readonly Soul[], rec: readonly number[] = recency, held = true): Hand & { virtual?: boolean } {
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
    return h;
  }
  const strength = (slots: readonly Soul[]) => hand(slots, [0, 0, 0, 0], false).strength;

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
  const strike = (soul: Soul, power: number, source: Strike['source'], tags: readonly StrikeTag[] = []): Strike => ({
    soul,
    power,
    tags,
    source,
  });

  /**
   * One original attack and what the build adds to it. Echoes and copies replay entries of
   * `history`, which holds originals only, so nothing can echo an echo.
   */
  function expand(orig: Original, source: 'pulse' | 'roll'): Strike[] {
    const { soul, power } = orig;
    const out: Strike[] = [];
    const L = (soul: Soul, key: string) => level(soul.toLowerCase() + '-' + key);
    const previous = history.at(-1);
    if (soul === 'Bell') {
      const choir = L('Bell', 'choir');
      const echo = L('Bell', 'echo');
      const knell = L('Bell', 'knell');
      if (!previous) out.push(strike('Bell', power, source));
      else {
        const n = choir >= 2 ? 3 : choir >= 0 ? 2 : 1;
        const scale =
          1 + (echo >= 0 ? echoBoost() * (echo + 1) : 0) + (choir >= 1 ? 0.25 : 0) + (mods().includes('Belfry') ? belfryBoost() : 0);
        for (const h of history.slice(-n).reverse()) out.push(strike(h.soul, power * scale, 'echo', ['echo']));
      }
      if (knell >= 0) out.push(strike('Bell', knellPower() * (knell + 1), 'card', knell >= 2 ? ['stun', 'wide', 'armor'] : ['stun', 'wide']));
      return out;
    }
    const m = mods();
    const herd = L('Wolf', 'herd'),
      magnet = L('Storm', 'magnet');
    const lead =
      soul === 'Wolf' && herd >= 0
        ? strike('Wolf', power * (1 + herdBoost() * (herd + 1)), source, ['chain', 'wide'])
        : soul === 'Storm' && magnet >= 0
          ? strike('Storm', power * (1 + magnetBoost() * (magnet + 1)), source, ['armor'])
          : strike(soul, power, source);
    out.push(lead);
    if (soul === 'Wolf') {
      if (m.includes('Fangs')) out.push(strike('Wolf', power, 'card'));
      if (m.includes('Pack lord')) out.push(strike('Wolf', power, 'card', ['pack']), strike('Wolf', power, 'card', ['pack']));
      if (m.includes('Moon howl') && previous) out.push(strike(previous.soul, power, 'echo', ['echo']));
      const hunt = L('Wolf', 'hunt');
      for (let i = 0; i <= hunt; i++) out.push(strike('Wolf', pupPower(), 'card', ['pack']));
      const maul = L('Wolf', 'maul');
      if (maul >= 0) out.push(strike('Blood', maulPower() * (maul + 1), 'card', ['bleed']));
    }
    if (soul === 'Storm') {
      if (m.includes('Thunder god')) out.push(strike('Storm', power, 'card'), strike('Storm', power, 'card'));
      if (m.includes('Supercell')) out.push(strike('Wolf', power, 'card', ['pack']), strike('Wolf', power, 'card', ['pack']));
      if (m.includes('Copper')) out.push(strike('Blood', power, 'card', ['bleed']));
      const fork = L('Storm', 'fork');
      for (let i = 0; i < (fork >= 0 ? fork + 2 : 0); i++) out.push(strike('Storm', power * forkScale(), 'card', ['chain']));
      const squall = L('Storm', 'squall');
      if (squall >= 0) out.push(strike('Storm', squallPower() * (squall + 1), 'card', squall >= 2 ? ['wide', 'stun'] : ['wide']));
    }
    if (soul === 'Blood') {
      const tide = L('Blood', 'tide');
      if (tide >= 0) out.push(strike('Blood', tidePower() * (tide + 1), 'card', ['bleed', 'wide']));
    }
    if (out.some((s) => s.soul === 'Blood') && m.includes('Conductor')) out.push(strike('Storm', power, 'card'));
    history.push(orig);
    if (history.length > 3) history.shift();
    return out;
  }

  function pulse(slots: readonly Soul[], active: number): Strike[] {
    const h = hand(slots);
    const vane = owns('weathervane') ? 1 : 0;
    let originals: Original[];
    if (h.virtual) originals = [{ soul: h.lead, power: h.count }];
    else if (h.name === 'Rainbow') originals = slots.map((soul) => ({ soul, power: (h.strength >= 5 ? 2 : 1) + vane }));
    else if (h.name === 'Two pair') originals = [h.lead, h.partner!].map((soul) => ({ soul, power: 2 + vane }));
    else {
      const soul = slots[((active % slots.length) + slots.length) % slots.length];
      originals = [{ soul, power: soul === h.lead ? h.count : soul === h.partner ? 2 : 1 }];
    }
    // Scalers add to the first original. A Bell in hand with the Lantern repeats relic triggers.
    const lantern = owns('lantern-of-ash') && slots.includes('Bell') ? 2 : 1;
    let bonus = 0;
    if (owns('tithe-box')) bonus += Math.min(titheBoxCap(), Math.floor(tithes / titheBoxPer()));
    if (owns('gravedigger')) bonus += Math.min(graveCap(), Math.floor(districtKills / graveEvery()));
    originals[0] = { ...originals[0], power: originals[0].power + bonus * lantern };
    const out = originals.flatMap((orig) => expand(orig, 'pulse'));
    if (owns('patron-of-strays') && slots.filter((s) => s === 'Wolf').length === 1)
      for (let i = 0; i < lantern; i++) out.push(strike('Wolf', strayPower(), 'card', ['ally', 'pack']));
    if (owns('thunderhead')) out.push(strike('Storm', thunderPower(), 'card', ['chain']));
    if (owns('requiem-engine') && !requiemUsed && lastSacrifice.length && originals.some((x) => x.soul === 'Bell')) {
      requiemUsed = true;
      for (const s of lastSacrifice) out.push({ ...s, power: s.power * requiemScale(), source: 'echo', tags: [...s.tags, 'echo'] });
    }
    return cap(out.map((s) => (h.mult !== 1 ? { ...s, power: s.power * h.mult } : s)));
  }

  function rolled(incoming: Soul, slots: readonly Soul[], index?: number): Strike[] {
    if (index !== undefined && index >= 0 && index < recency.length) {
      recency = [...recency];
      recency[index] = ++serial;
    }
    return cap(expand({ soul: incoming, power: hand(slots).count }, 'roll'));
  }

  function sacrifice(slots: readonly Soul[]) {
    const h = hand(slots);
    const tie = owns('weathervane') && (h.name === 'Two pair' || h.name === 'Rainbow');
    const out: Strike[] = [strike(h.lead, 4 + h.strength, 'sacrifice', ['wide'])];
    if (h.partner) out.push(strike(h.partner, tie ? 4 + h.strength : 4, 'sacrifice', ['wide']));
    lastSacrifice = out;
    let keep = slots.map(() => false);
    if (owns('hubcap-halo')) keep = slots.map(() => true);
    else if (owns('fenrirs-collar') && !fenrirUsed && slots.every((s) => s === 'Wolf')) {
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
      out.push(strike('Blood', 2 + lastSlots.filter((s) => s === 'Blood').length, 'card', ['bleed', 'wide']));
    if (owns('the-shepherd') && e.armored && e.by === 'Wolf' && shepherdStage < shepherdPerStage()) {
      shepherdStage++;
      out.push(strike('Wolf', shepherdPower(), 'card', ['ally', 'pack']));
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

  function odds(slots: readonly Soul[]): number[] {
    const base = strength(slots);
    const pool = wheel();
    const twice = owns('crooked-die');
    return slots.map((held, i) => {
      const options = pool.filter((x) => x !== held);
      if (!options.length) return 0;
      const better = options.filter((x) => {
        const next = [...slots];
        next[i] = x;
        return strength(next) > base;
      }).length;
      const p = better / options.length;
      return twice ? 1 - (1 - p) ** 2 : p;
    });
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
      return makeOffer(kind, stage, rng, { ...state(), slots: lastSlots, seal, size: offerSize(), lean: lean() });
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
  };
  const engine: BuildEngine = build; // the §7 contract still holds
  void engine;
  return build;
}
