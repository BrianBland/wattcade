import { PARENTS } from './souls';
import type { Card, CardId, Compound, Rune, Soul } from './types';

// The RIPCORD card catalog (audit §5): data only. Aspects change what a soul's pulse does,
// mutations shape the draw wheel, relics bend hand rules, legendaries come from cracked seals.
// Effects live in build.ts and read cards by id. `short` is the ≤ 28-char line on the card.

export const SOULS = ['Maw', 'Blood', 'Volt', 'Siren'] as const satisfies readonly Soul[];

/** What `canWork` sees: the build at offer time. */
export type BuildState = {
  /** The rider's own teeth, without the stage's two local teeth. */
  own: Readonly<Record<Soul, number>>;
  local: Soul;
  aspects: Readonly<Partial<Record<Soul, { id: CardId; level: number }>>>;
  owned: ReadonlySet<CardId>;
  relics: number;
  relicSlots: number;
  unlocks: readonly string[];
};
export type CardDef = Card & {
  /** Aspects: the card line per level (common, rare, epic). */
  lines?: readonly [string, string, string];
  /** Mutations that can be taken more than once (deck thinning). */
  repeatable?: boolean;
  /** Offer weight before synergy (rarer cards show up less). */
  weight: number;
  canWork(s: BuildState): boolean;
};

const always = () => true;
const total = (s: BuildState) => SOULS.reduce((n, k) => n + s.own[k], 0);
const has = (soul: Soul) => (s: BuildState) => s.own[soul] > 0 || s.local === soul;
const aspect = (
  family: Soul,
  key: string,
  name: string,
  lines: readonly [string, string, string],
): CardDef => ({
  id: family.toLowerCase() + '-' + key,
  kind: 'aspect',
  family,
  name,
  short: lines[0],
  lines,
  icon: family.toLowerCase() + '-' + key,
  rarity: 0,
  weight: 1,
  canWork: has(family),
});

// v4 cyber-metal text. Maw is the devour family (sustain, thralls), Blood wounds over time, Volt chains, Siren
// controls the crowd. Ids keep their keys where only the name changed (`blood-jaws` is Serrate).
export const ASPECTS: readonly CardDef[] = [
  aspect('Maw', 'brood', 'Brood', ['Every 3rd devour rises', 'Every other devour rises', 'Every devour rises']),
  aspect('Maw', 'maul', 'Maul', ['Bites tear open wounds', 'Bites tear deep wounds', 'Bites tear savage wounds']),
  aspect('Maw', 'herd', 'Herd', ['Jaws drag foes in chains', 'Dragging jaws hit +50%', 'Dragging jaws hit +75%']),
  aspect('Blood', 'jaws', 'Serrate', ['Blood kills saw another foe', 'Blood kills saw twice', 'Blood kills saw thrice']),
  aspect('Blood', 'leech', 'Leech', ['Blood kills feed Afterimage', 'Blood kills feed it more', 'Blood kills gorge Afterimage']),
  aspect('Blood', 'tide', 'Tide', ['Wounds splash to neighbours', 'Wounds splash harder', 'Wounds flood the rank']),
  aspect('Volt', 'fork', 'Fork', ['Arcs fork 3 ways', 'Arcs fork 4 ways', 'Arcs fork 5 ways']),
  aspect('Volt', 'magnet', 'Magnet', ['Arcs rip armor off', 'Arcs hit +60%', 'Arcs hit double']),
  aspect('Volt', 'squall', 'Overload', ['Surges shove the front back', 'Surges hit harder', 'Surges stun the rank']),
  aspect('Siren', 'echo', 'Echo', ['Echoes strike 50% harder', 'Echoes strike twice as hard', 'Echoes strike 2.5× as hard']),
  aspect('Siren', 'knell', 'Shockwave', ['Sirens stun in a shockwave', 'Shockwaves hit harder', 'Shockwaves shatter ranks']),
  aspect('Siren', 'choir', 'Loop', ['Sirens loop your last pair', 'Loops play louder', 'Sirens loop your last three']),
];

/** Mutation names, read by combat (`Spawn`), the HUD and the build's teeth. */
export type Mod =
  | 'Kennel'
  | 'Copper'
  | 'Spawn'
  | 'Amplifier'
  | 'Fangs'
  | 'Conductor'
  | 'Broodmother'
  | 'Mimic jaw'
  | 'Thunder god'
  | 'Supercell'
  | 'Speaker stack'
  | 'Dynamo'
  | 'Red tide';
/** Teeth a mutation adds to the rider's own wheel when taken (the legacy push order). */
export const MOD_TEETH: Readonly<Partial<Record<Mod, readonly Soul[]>>> = {
  'Speaker stack': ['Siren', 'Siren'],
  Dynamo: ['Volt', 'Volt'],
  'Red tide': ['Blood', 'Blood'],
  Copper: ['Volt'],
  Spawn: ['Maw'],
  Amplifier: ['Siren'],
  Fangs: ['Maw'],
  Conductor: ['Blood'],
};
const mutation = (name: Mod, short: string, rarity: 0 | 1 | 2 = 0, canWork: CardDef['canWork'] = always): CardDef => ({
  id: name.toLowerCase().replace(/ /g, '-'),
  kind: 'mutation',
  name,
  short,
  icon: name.toLowerCase().replace(/ /g, '-'),
  rarity,
  weight: rarity === 2 ? 0.45 : 1,
  canWork,
});
const thinning = (key: 'exorcise' | 'consecrate' | 'twin', soul: Soul): CardDef => ({
  id: key + ':' + soul,
  kind: 'mutation',
  family: soul,
  name: key === 'exorcise' ? 'Purge ' + soul : key === 'consecrate' ? 'Rewire' : 'Twin teeth',
  short:
    key === 'exorcise' ? 'Remove a ' + soul + ' tooth' : key === 'consecrate' ? 'Rewire a tooth into ' + soul : 'Copy a ' + soul + ' tooth',
  icon: key,
  rarity: 1,
  repeatable: true,
  weight: key === 'consecrate' ? 0.8 : 0.5,
  canWork:
    key === 'exorcise'
      ? // Keep at least five own teeth and two souls besides the local faction.
        (s) => s.own[soul] > 0 && total(s) >= 5 && SOULS.filter((k) => (k === soul ? s.own[k] - 1 : s.own[k]) > 0).length >= 2
      : key === 'consecrate'
        ? // Only the local faction's soul, and only while another soul has a tooth to convert.
          (s) => s.local === soul && SOULS.some((k) => k !== soul && s.own[k] > 0)
        : (s) => s.own[soul] > 0 && total(s) <= 14,
});

export const MUTATIONS: readonly CardDef[] = [
  mutation('Kennel', 'Trade a Blood tooth for Maw', 0, (s) => s.own.Blood > 0),
  mutation('Copper', '+1 Volt • Arcs wound'),
  mutation('Spawn', '+1 Maw • Maw pairs bite cuts'),
  mutation('Amplifier', '+1 Siren • Echoes hit harder'),
  mutation('Fangs', '+1 Maw • Jaws bite twice'),
  mutation('Conductor', '+1 Blood • Wounds call arcs'),
  mutation('Broodmother', 'Devours raise thralls', 2, has('Maw')),
  mutation('Mimic jaw', 'Maw copies your last strike', 2, has('Maw')),
  mutation('Thunder god', 'Volt strikes three times', 2, has('Volt')),
  mutation('Supercell', 'Volt arcs also bite', 2, has('Volt')),
  mutation('Speaker stack', 'Add two Siren teeth'),
  mutation('Dynamo', 'Add two Volt teeth'),
  mutation('Red tide', 'Add two Blood teeth'),
  ...(['exorcise', 'consecrate', 'twin'] as const).flatMap((key) => SOULS.map((soul) => thinning(key, soul))),
];

const relic = (id: string, name: string, short: string, canWork: CardDef['canWork'] = always, rarity: 1 | 2 = 1): CardDef => ({
  id,
  kind: 'relic',
  name,
  short,
  icon: id,
  rarity,
  weight: rarity === 2 ? 0.6 : 1,
  canWork,
});
/** Relics that fire their own triggers (the Lantern repeats them). */
export const TRIGGER_RELICS: readonly CardId[] = ['patron-of-strays', 'tithe-box', 'gravedigger'];
export const RELICS: readonly CardDef[] = [
  relic('rusted-rosary', 'Rusted Prayer Chip', 'Two pair counts as Triple'),
  relic('bent-halo', 'Bent Halo', 'Rainbow = Quartet of rarest', always, 2),
  relic('tithe-box', 'Tithe Box', '+1 power per 2 tithes held'),
  relic('gravedigger', 'Gravedigger', '+1 power per 40 kills here'),
  relic('crooked-die', 'Crooked Die', 'Rerolls keep the better of 2', always, 2),
  relic('martyrs-nail', "Martyr's Nail", 'Sacrifice keeps last reroll'),
  relic('glass-reliquary', 'Glass Coolant Jar', '×2 power • rerolls cost 2', always, 2),
  relic('patron-of-strays', 'Patron of Strays', 'One Maw: a thrall each pulse', has('Maw')),
  relic('censer-chain', 'Exhaust Chain', '+8 chain • Rip fires twice'),
  relic('weathervane', 'Weathervane', 'Tied leads both strike +1'),
  relic('lantern-of-ash', 'Ash Lamp', 'A Siren repeats relic hits', (s) => has('Siren')(s) && TRIGGER_RELICS.some((id) => s.owned.has(id))),
  relic('debt-collector', 'Debt Collector', 'Objectives pay +2 tithes'),
  { ...relic('splice-coil', 'Splice Coil', 'Volt + Siren fuse: Feedback'), teaches: 'Feedback' },
  { ...relic('gut-engine', 'Gut Engine', 'Maw + Volt fuse: Grinder'), teaches: 'Grinder' },
];

const legendary = (id: string, name: string, short: string, family?: Soul, canWork: CardDef['canWork'] = always): CardDef => ({
  id,
  kind: 'legendary',
  family,
  name,
  short,
  icon: id,
  rarity: 3,
  weight: family ? 2 : 1,
  canWork,
});
/** Set by meta.ts on the first War Temple kill (the boss id stays `archbishop`). */
export const HUBCAP_UNLOCK = 'archbishop-slain';
export const LEGENDARIES: readonly CardDef[] = [
  legendary('the-shepherd', 'Shepherd of Thralls', 'Devoured armor rises strong', 'Maw', has('Maw')),
  legendary('fenrirs-collar', 'Bottomless Jaw', 'Full Maw hand: survive once', 'Maw', has('Maw')),
  legendary('the-ninth-wound', 'The Ninth Wound', 'Every 9th kill bursts wounds', 'Blood'),
  legendary('thunderhead', 'Thunderhead', 'A storm drone joins pulses', 'Volt'),
  legendary('requiem-engine', 'Dirge Engine', 'Siren replays your sacrifice', 'Siren', has('Siren')),
  legendary('black-mass', 'Black Mass', 'Rainbow counts as strength 5'),
  legendary('the-ripcord', 'The Ripcord', 'Rips fire twice, 2nd doubled'),
  // Meta unlock: first kill of the War Temple (W2-D sets the flag).
  legendary('hubcap-halo', 'Hubcap Halo', 'Sacrifice keeps your hand', undefined, (s) =>
    s.unlocks.includes(HUBCAP_UNLOCK),
  ),
];
/** Leave a revealed legendary on the altar and take tithes instead. */
export const LEAVE: CardDef = {
  id: 'leave',
  kind: 'legendary',
  name: 'Leave it',
  short: '+3 tithes instead',
  icon: 'leave',
  rarity: 0,
  weight: 0,
  canWork: always,
};

// ---------- tomes (v4) ----------
// Fusion tomes teach one fusion for the run. Rite tomes give a clockwise recipe around the diamond;
// while it sits in the sockets, R casts the Rite instead of the plain finisher. Read tomes enter the
// persistent codex (meta.ts) at death and at the ride's end; `deep` Rites only turn up once read.
const fusionTome = (into: Compound, name: string): CardDef => ({
  id: 'tome:' + into.toLowerCase(),
  kind: 'tome',
  name,
  short: PARENTS[into].join(' + ') + ' fuse: ' + into,
  icon: 'tome-' + into.toLowerCase(),
  rarity: 1,
  weight: 1,
  teaches: into,
  canWork: always,
});
export type RiteDef = { id: CardId; name: string; recipe: readonly Rune[]; deep?: boolean };
export const RITES: readonly RiteDef[] = [
  { id: 'rite:gorge', name: 'Rite of Gorging', recipe: ['Maw', 'Frenzy', 'Maw'] },
  { id: 'rite:dead-signal', name: 'Dead Signal', recipe: ['Volt', 'Feedback', 'Siren'] },
  { id: 'rite:schism', name: 'Schism', recipe: ['Maw', 'Siren', 'Maw'] },
  { id: 'rite:short', name: 'Short Circuit', recipe: ['Blood', 'Volt', 'Blood'] },
  { id: 'rite:red-choir', name: 'Red Choir', recipe: ['Blood', 'Banshee', 'Siren'], deep: true },
  { id: 'rite:teeth', name: 'Rite of Teeth', recipe: ['Grinder', 'Maw', 'Grinder'], deep: true },
];
const riteTome = (r: RiteDef): CardDef => ({
  id: r.id,
  kind: 'tome',
  name: r.name,
  short: 'Rite: ' + r.recipe.join(' '),
  icon: 'tome-rite',
  rarity: r.deep ? 2 : 1,
  weight: r.deep ? 0.2 : 0.7,
  recipe: r.recipe,
  canWork: always,
});
export const TOMES: readonly CardDef[] = [
  fusionTome('Frenzy', 'Tome of Frenzy'),
  fusionTome('Grinder', 'Tome of the Grinder'),
  fusionTome('Banshee', 'Tome of the Banshee'),
  fusionTome('Feedback', 'Tome of Feedback'),
  ...RITES.map(riteTome),
];
export const riteDef = (id: CardId) => RITES.find((r) => r.id === id);

export const CATALOG: readonly CardDef[] = [...ASPECTS, ...MUTATIONS, ...RELICS, ...LEGENDARIES, ...TOMES];
const byId = new Map<CardId, CardDef>([...CATALOG, LEAVE].map((c) => [c.id, c]));
export const cardDef = (id: CardId) => byId.get(id);
/** The card as offered or held at an aspect level (0 common, 1 rare, 2 epic). */
export function cardAt(def: CardDef, level = 0): Card {
  const { id, kind, family, name, short, icon, rarity } = def;
  const card: Card = def.lines
    ? { id, kind, name: name + ['', ' II', ' III'][level], short: def.lines[level], icon, rarity: level as 0 | 1 | 2 }
    : { id, kind, name, short, icon, rarity };
  if (family) card.family = family;
  if (def.teaches) card.teaches = def.teaches;
  if (def.recipe) card.recipe = def.recipe;
  return card;
}
