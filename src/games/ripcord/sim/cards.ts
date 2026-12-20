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

export const ASPECTS: readonly CardDef[] = [
  aspect('Maw', 'hunt', 'Hunt', ['Maw strikes bring a pup', 'Maw strikes bring 2 pups', 'Maw strikes bring 3 pups']),
  aspect('Maw', 'maul', 'Maul', ['Maw bites open wounds', 'Bites open deep wounds', 'Bites open savage wounds']),
  aspect('Maw', 'herd', 'Herd', ['Wolves herd foes into chains', 'Herding wolves hit +50%', 'Herding wolves hit +75%']),
  aspect('Blood', 'jaws', 'Jaws', ['Blood kills bite another foe', 'Blood kills bite twice', 'Blood kills bite three times']),
  aspect('Blood', 'leech', 'Leech', ['Blood kills feed Afterimage', 'Blood kills feed it more', 'Blood kills gorge Afterimage']),
  aspect('Blood', 'tide', 'Tide', ['Wounds splash to neighbours', 'Wounds splash harder', 'Wounds flood the rank']),
  aspect('Volt', 'fork', 'Fork', ['Lightning forks 3 ways', 'Lightning forks 4 ways', 'Lightning forks 5 ways']),
  aspect('Volt', 'magnet', 'Magnet', ['Lightning rips armor off', 'Lightning hits +60%', 'Lightning hits double']),
  aspect('Volt', 'squall', 'Squall', ['Gusts knock the front back', 'Gusts hit harder', 'Gales stun the rank']),
  aspect('Siren', 'echo', 'Echo', ['Echoes strike 50% harder', 'Echoes strike twice as hard', 'Echoes strike 2.5× as hard']),
  aspect('Siren', 'knell', 'Knell', ['Bells stun with a shockwave', 'Shockwaves hit harder', 'Shockwaves shatter ranks']),
  aspect('Siren', 'choir', 'Choir', ['Bells repeat your last pair', 'Choir echoes ring louder', 'Bells repeat your last three']),
];

/** Legacy mutation names, still read by combat (`Litter`) and the HUD. */
export type Mod =
  | 'Kennel'
  | 'Copper'
  | 'Litter'
  | 'Belfry'
  | 'Fangs'
  | 'Conductor'
  | 'Pack lord'
  | 'Moon howl'
  | 'Thunder god'
  | 'Supercell'
  | 'Sanctuary'
  | 'Dynamo'
  | 'Red tide';
/** Teeth a mutation adds to the rider's own wheel when taken (the legacy push order). */
export const MOD_TEETH: Readonly<Partial<Record<Mod, readonly Soul[]>>> = {
  Sanctuary: ['Siren', 'Siren'],
  Dynamo: ['Volt', 'Volt'],
  'Red tide': ['Blood', 'Blood'],
  Copper: ['Volt'],
  Litter: ['Maw'],
  Belfry: ['Siren'],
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
  name: key === 'exorcise' ? 'Exorcise ' + soul : key === 'consecrate' ? 'Consecrate' : 'Twin teeth',
  short:
    key === 'exorcise' ? 'Remove a ' + soul + ' tooth' : key === 'consecrate' ? 'Turn a tooth into ' + soul : 'Copy a ' + soul + ' tooth',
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
  mutation('Copper', '+1 Volt • Lightning wounds'),
  mutation('Litter', '+1 Maw • Pairs add pups'),
  mutation('Belfry', '+1 Siren • Echoes hit harder'),
  mutation('Fangs', '+1 Maw • Wolves bite twice'),
  mutation('Conductor', '+1 Blood • Wounds call storm'),
  mutation('Pack lord', 'Each wolf calls a pack', 2, has('Maw')),
  mutation('Moon howl', 'Maw copies your last strike', 2, has('Maw')),
  mutation('Thunder god', 'Volt strikes three times', 2, has('Volt')),
  mutation('Supercell', 'Volt also calls a pack', 2, has('Volt')),
  mutation('Sanctuary', 'Add two Siren teeth'),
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
  relic('rusted-rosary', 'Rusted Rosary', 'Two pair counts as Triple'),
  relic('bent-halo', 'Bent Halo', 'Rainbow = Quartet of rarest', always, 2),
  relic('tithe-box', 'Tithe Box', '+1 power per 2 tithes held'),
  relic('gravedigger', 'Gravedigger', '+1 power per 40 kills here'),
  relic('crooked-die', 'Crooked Die', 'Rerolls keep the better of 2', always, 2),
  relic('martyrs-nail', "Martyr's Nail", 'Sacrifice keeps last reroll'),
  relic('glass-reliquary', 'Glass Reliquary', '×2 power • rerolls cost 2', always, 2),
  relic('patron-of-strays', 'Patron of Strays', 'One Maw: a stray each pulse', has('Maw')),
  relic('censer-chain', 'Censer Chain', '+8 chain • Rip fires twice'),
  relic('weathervane', 'Weathervane', 'Tied leads both strike +1'),
  relic('lantern-of-ash', 'Lantern of Ash', 'A Siren repeats relic hits', (s) => has('Siren')(s) && TRIGGER_RELICS.some((id) => s.owned.has(id))),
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
/** Set by meta.ts on the first Archbishop kill. */
export const HUBCAP_UNLOCK = 'archbishop-slain';
export const LEGENDARIES: readonly CardDef[] = [
  legendary('the-shepherd', 'The Shepherd', 'Maw-slain brutes fight on', 'Maw', has('Maw')),
  legendary('fenrirs-collar', "Fenrir's Collar", 'Maw Quartets survive once', 'Maw', has('Maw')),
  legendary('the-ninth-wound', 'The Ninth Wound', 'Every 9th kill bursts wounds', 'Blood'),
  legendary('thunderhead', 'Thunderhead', 'A thundercloud joins pulses', 'Volt'),
  legendary('requiem-engine', 'Requiem Engine', 'Siren replays your sacrifice', 'Siren', has('Siren')),
  legendary('black-mass', 'Black Mass', 'Rainbow counts as strength 5'),
  legendary('the-ripcord', 'The Ripcord', 'Rips fire twice, 2nd doubled'),
  // Meta unlock: first kill of the Archbishop (W2-D sets the flag).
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
