import { PARENTS, SOUL_LIST } from './souls';
import type { Card, CardId, Compound, Rune, Soul } from './types';

// The RIPCORD card catalog (audit §5): data only. Aspects change what a soul's pulse does,
// mutations shape the draw wheel, relics bend hand rules, legendaries come from cracked seals.
// Effects live in build.ts and read cards by id. `short` is the card's one sentence, in plain words (≤ CARD_TEXT
// characters: two lines on a card). Power is written as the HUD shows it, ten times the sim's own count.

/** The longest line a card says. */
export const CARD_TEXT = 42;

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
const total = (s: BuildState) => SOUL_LIST.reduce((n, k) => n + s.own[k], 0);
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
  aspect('Maw', 'brood', 'Brood', ['Every 3rd Maw kill rises as an ally', 'Every 2nd Maw kill rises as an ally', 'Every Maw kill rises as an ally']),
  aspect('Maw', 'maul', 'Maul', ['Maw bites also open a bleeding wound', 'Maw bites open a wound twice as deep', 'Maw bites open a wound 3 times as deep']),
  aspect('Maw', 'herd', 'Herd', ['Maw bites wider and 25% harder', 'Maw bites wider and 50% harder', 'Maw bites wider and 75% harder']),
  aspect('Blood', 'jaws', 'Serrate', ['Every Blood kill wounds the next foe', 'Every Blood kill wounds the next foe 2×', 'Every Blood kill wounds the next foe 3×']),
  aspect('Blood', 'leech', 'Leech', ['Blood kills charge your Rite', 'Blood kills charge your Rite 50% more', 'Blood kills charge your Rite twice as much']),
  aspect('Blood', 'tide', 'Tide', ['Blood adds a wide cut that bleeds', 'Blood adds a wide cut, twice as strong', 'Blood adds a wide cut, 3 times as strong']),
  aspect('Volt', 'fork', 'Fork', ['Volt adds 2 arcs at half power', 'Volt adds 3 arcs at half power', 'Volt adds 4 arcs at half power']),
  aspect('Volt', 'magnet', 'Magnet', ['Volt hits 30% harder', 'Volt hits 60% harder', 'Volt hits 90% harder']),
  aspect('Volt', 'squall', 'Overload', ['Volt adds a wide surge', 'Volt adds a wide surge, twice as strong', 'Volt adds a 3× surge that also stuns']),
  aspect('Siren', 'echo', 'Echo', ['Siren repeats your last hit 50% harder', 'Siren repeats your last hit twice as hard', 'Siren repeats your last hit 2.5× as hard']),
  aspect('Siren', 'knell', 'Shockwave', ['Siren adds a wave that stuns', 'Siren adds a stunning wave, twice as loud', 'Siren adds a stunning wave, 3× as loud']),
  aspect('Siren', 'choir', 'Loop', ['Siren repeats your last 2 hits', 'Siren repeats your last 2 hits, louder', 'Siren repeats your last 3 hits, louder']),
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
  name: key === 'exorcise' ? 'Purge ' + soul : key === 'consecrate' ? 'Rewire to ' + soul : 'Twin ' + soul,
  short:
    key === 'exorcise' ? 'Fewer ' + soul + ' on your reels' : key === 'consecrate' ? 'Your most common soul becomes more ' + soul : 'More ' + soul + ', and it hits for +5',
  icon: key,
  rarity: 1,
  repeatable: true,
  weight: key === 'consecrate' ? 0.8 : 0.5,
  canWork:
    key === 'exorcise'
      ? // Keep at least five own teeth and two souls besides the local faction.
        (s) => s.own[soul] > 0 && total(s) >= 5 && SOUL_LIST.filter((k) => (k === soul ? s.own[k] - 1 : s.own[k]) > 0).length >= 2
      : key === 'consecrate'
        ? // Only the local faction's soul, and only while another soul has a tooth to convert.
          (s) => s.local === soul && SOUL_LIST.some((k) => k !== soul && s.own[k] > 0)
        : (s) => s.own[soul] > 0 && total(s) <= 14,
});

export const MUTATIONS: readonly CardDef[] = [
  mutation('Kennel', 'More Maw on your reels, less Blood', 0, (s) => s.own.Blood > 0),
  mutation('Copper', 'More Volt, and Volt hits also wound'),
  mutation('Spawn', 'More Maw, and a pair of Maw bites extra'),
  mutation('Amplifier', 'More Siren, and its repeats hit harder'),
  mutation('Fangs', 'More Maw, and every Maw hit bites twice'),
  mutation('Conductor', 'More Blood, and wounds call a Volt arc'),
  mutation('Broodmother', 'Every Maw kill rises as an ally', 2, has('Maw')),
  mutation('Mimic jaw', 'Maw hits also repeat your last hit', 2, has('Maw')),
  mutation('Thunder god', 'Every Volt hit strikes 3 times', 2, has('Volt')),
  mutation('Supercell', 'Every Volt hit adds 2 Maw bites', 2, has('Volt')),
  mutation('Speaker stack', 'Much more Siren, and it hits for +10'),
  mutation('Dynamo', 'Much more Volt, and it hits for +10'),
  mutation('Red tide', 'Much more Blood, and it hits for +10'),
  ...(['exorcise', 'consecrate', 'twin'] as const).flatMap((key) => SOUL_LIST.map((soul) => thinning(key, soul))),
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
const TRIGGER_RELICS: readonly CardId[] = ['patron-of-strays', 'tithe-box', 'gravedigger'];
export const RELICS: readonly CardDef[] = [
  relic('rusted-rosary', 'Rusted Prayer Chip', 'Two pair counts as a Triple'),
  relic('bent-halo', 'Bent Halo', 'Four different souls count as a Quartet', always, 2),
  relic('tithe-box', 'Tithe Box', '+10 power for every 2 tithes you hold'),
  relic('gravedigger', 'Gravedigger', '+10 power every 40 kills in a district'),
  relic('crooked-die', 'Crooked Die', 'Every reroll keeps the better of two', always, 2),
  relic('martyrs-nail', "Martyr's Nail", 'Rites hit twice as hard'),
  relic('glass-reliquary', 'Glass Coolant Jar', 'Double power, but each reroll costs two', always, 2),
  relic('patron-of-strays', 'Patron of Strays', 'Hold just one Maw: an ally joins each cut', has('Maw')),
  relic('censer-chain', 'Exhaust Chain', 'Longer chains, and every Rip hits twice'),
  relic('weathervane', 'Weathervane', 'Two pair and Rainbow hit for +10 power'),
  relic('lantern-of-ash', 'Ash Lamp', 'Hold a Siren: your relics work twice', (s) => has('Siren')(s) && TRIGGER_RELICS.some((id) => s.owned.has(id))),
  relic('debt-collector', 'Debt Collector', 'Every objective pays 2 more tithes'),
  { ...relic('splice-coil', 'Splice Coil', 'Volt and Siren fuse into Feedback'), teaches: 'Feedback' },
  { ...relic('gut-engine', 'Gut Engine', 'Maw and Volt fuse into Grinder'), teaches: 'Grinder' },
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
const HUBCAP_UNLOCK = 'archbishop-slain';
export const LEGENDARIES: readonly CardDef[] = [
  legendary('the-shepherd', 'Shepherd of Thralls', 'Armored Maw kills rise as strong allies', 'Maw', has('Maw')),
  legendary('fenrirs-collar', 'Bottomless Jaw', 'Each Maw kill makes Maw hit 2% harder', 'Maw', has('Maw')),
  legendary('the-ninth-wound', 'The Ninth Wound', 'Every 9th kill bursts for huge damage', 'Blood'),
  legendary('thunderhead', 'Thunderhead', 'A storm drone strikes with every cut', 'Volt'),
  legendary('requiem-engine', 'Dirge Engine', 'Siren hits replay your last Rite', 'Siren', has('Siren')),
  legendary('black-mass', 'Black Mass', 'Four different souls hit like a Quartet'),
  legendary('the-ripcord', 'The Ripcord', 'Every Rip throws you 3 times as far'),
  // Meta unlock: first kill of the War Temple (meta.ts sets the flag).
  legendary('hubcap-halo', 'Hubcap Halo', 'Rites keep your hand and refund a third', undefined, (s) =>
    s.unlocks.includes(HUBCAP_UNLOCK),
  ),
];
/** Leave a revealed legendary on the altar and take tithes instead. */
export const LEAVE: CardDef = {
  id: 'leave',
  kind: 'legendary',
  name: 'Leave it',
  short: 'Take 3 tithes instead',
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
  short: PARENTS[into].join(' and ') + ' fuse into ' + into,
  icon: 'tome-' + into.toLowerCase(),
  rarity: 1,
  weight: 1,
  teaches: into,
  canWork: always,
});
type RiteDef = { id: CardId; name: string; recipe: readonly Rune[]; deep?: boolean };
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
  short: r.recipe.join(', ') + ' in a row: then R',
  icon: r.id.replace(':', '-'),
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
