import type { Card, CardId, Soul } from './types';

// The RIPCORD card catalog (audit §5): data only. Aspects change what a soul's pulse does,
// mutations shape the draw wheel, relics bend hand rules, legendaries come from cracked seals.
// Effects live in build.ts and read cards by id. `short` is the ≤ 28-char line on the card.

export const SOULS = ['Wolf', 'Blood', 'Storm', 'Bell'] as const satisfies readonly Soul[];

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
  aspect('Wolf', 'hunt', 'Hunt', ['Wolf strikes bring a pup', 'Wolf strikes bring 2 pups', 'Wolf strikes bring 3 pups']),
  aspect('Wolf', 'maul', 'Maul', ['Wolf bites open wounds', 'Bites open deep wounds', 'Bites open savage wounds']),
  aspect('Wolf', 'herd', 'Herd', ['Wolves herd foes into chains', 'Herding wolves hit +50%', 'Herding wolves hit +75%']),
  aspect('Blood', 'jaws', 'Jaws', ['Blood kills bite another foe', 'Blood kills bite twice', 'Blood kills bite three times']),
  aspect('Blood', 'leech', 'Leech', ['Blood kills feed Afterimage', 'Blood kills feed it more', 'Blood kills gorge Afterimage']),
  aspect('Blood', 'tide', 'Tide', ['Wounds splash to neighbours', 'Wounds splash harder', 'Wounds flood the rank']),
  aspect('Storm', 'fork', 'Fork', ['Lightning forks 3 ways', 'Lightning forks 4 ways', 'Lightning forks 5 ways']),
  aspect('Storm', 'magnet', 'Magnet', ['Lightning rips armor off', 'Lightning hits +60%', 'Lightning hits double']),
  aspect('Storm', 'squall', 'Squall', ['Gusts knock the front back', 'Gusts hit harder', 'Gales stun the rank']),
  aspect('Bell', 'echo', 'Echo', ['Echoes strike 50% harder', 'Echoes strike twice as hard', 'Echoes strike 2.5× as hard']),
  aspect('Bell', 'knell', 'Knell', ['Bells stun with a shockwave', 'Shockwaves hit harder', 'Shockwaves shatter ranks']),
  aspect('Bell', 'choir', 'Choir', ['Bells repeat your last pair', 'Choir echoes ring louder', 'Bells repeat your last three']),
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
  Sanctuary: ['Bell', 'Bell'],
  Dynamo: ['Storm', 'Storm'],
  'Red tide': ['Blood', 'Blood'],
  Copper: ['Storm'],
  Litter: ['Wolf'],
  Belfry: ['Bell'],
  Fangs: ['Wolf'],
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
  mutation('Kennel', 'Trade a Blood tooth for Wolf', 0, (s) => s.own.Blood > 0),
  mutation('Copper', '+1 Storm • Lightning wounds'),
  mutation('Litter', '+1 Wolf • Pairs add pups'),
  mutation('Belfry', '+1 Bell • Echoes hit harder'),
  mutation('Fangs', '+1 Wolf • Wolves bite twice'),
  mutation('Conductor', '+1 Blood • Wounds call storm'),
  mutation('Pack lord', 'Each wolf calls a pack', 2, has('Wolf')),
  mutation('Moon howl', 'Wolf copies your last strike', 2, has('Wolf')),
  mutation('Thunder god', 'Storm strikes three times', 2, has('Storm')),
  mutation('Supercell', 'Storm also calls a pack', 2, has('Storm')),
  mutation('Sanctuary', 'Add two Bell teeth'),
  mutation('Dynamo', 'Add two Storm teeth'),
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
  relic('patron-of-strays', 'Patron of Strays', 'One Wolf: a stray each pulse', has('Wolf')),
  relic('censer-chain', 'Censer Chain', '+8 chain • Rip fires twice'),
  relic('weathervane', 'Weathervane', 'Tied leads both strike +1'),
  relic('lantern-of-ash', 'Lantern of Ash', 'A Bell repeats relic hits', (s) => has('Bell')(s) && TRIGGER_RELICS.some((id) => s.owned.has(id))),
  relic('debt-collector', 'Debt Collector', 'Objectives pay +2 tithes'),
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
  legendary('the-shepherd', 'The Shepherd', 'Wolf-slain brutes fight on', 'Wolf', has('Wolf')),
  legendary('fenrirs-collar', "Fenrir's Collar", 'Wolf Quartets survive once', 'Wolf', has('Wolf')),
  legendary('the-ninth-wound', 'The Ninth Wound', 'Every 9th kill bursts wounds', 'Blood'),
  legendary('thunderhead', 'Thunderhead', 'A thundercloud joins pulses', 'Storm'),
  legendary('requiem-engine', 'Requiem Engine', 'Bell replays your sacrifice', 'Bell', has('Bell')),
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

export const CATALOG: readonly CardDef[] = [...ASPECTS, ...MUTATIONS, ...RELICS, ...LEGENDARIES];
const byId = new Map<CardId, CardDef>([...CATALOG, LEAVE].map((c) => [c.id, c]));
export const cardDef = (id: CardId) => byId.get(id);
/** The card as offered or held at an aspect level (0 common, 1 rare, 2 epic). */
export function cardAt(def: CardDef, level = 0): Card {
  const { id, kind, family, name, short, icon, rarity } = def;
  const card: Card = def.lines
    ? { id, kind, name: name + ['', ' II', ' III'][level], short: def.lines[level], icon, rarity: level as 0 | 1 | 2 }
    : { id, kind, name, short, icon, rarity };
  if (family) card.family = family;
  return card;
}
