// Shared RIPCORD types (audit §7). Wave 0 created this file so parallel packages compile against
// one set of shapes. Changes go through the orchestrator. Some types are not used yet.

export type Soul = 'Maw' | 'Blood' | 'Volt' | 'Siren';
/** Two adjacent souls of a learned pair fused into one socket (v4, sim/souls.ts). */
export type Compound = 'Frenzy' | 'Grinder' | 'Banshee' | 'Feedback';
/** What a socket holds: a soul or a compound (snapshot.slots). */
export type Rune = Soul | Compound;
/** A tome held this run: a fusion it teaches, or a Rite's clockwise recipe around the diamond. */
export type Tome = { id: string; name: string; kind: 'fusion' | 'rite'; recipe?: Rune[]; teaches?: Compound };
export type Kind = 'monk' | 'hound' | 'knight' | 'wraith' | 'brute' | 'masonry' | 'cage' | 'mirror';
export type Pace =
  | 'easy'
  | 'warm'
  | 'tempo'
  | 'threshold'
  | 'vo2on'
  | 'vo2off'
  | 'sprint'
  | 'float'
  | 'grind'
  | 'spin'
  | 'over'
  | 'under'
  | 'ramp'
  | 'pyramid';
export type SetPieceId =
  | 'bellyard'
  | 'procession'
  | 'kennel'
  | 'foundry'
  | 'organ'
  | 'rooftops'
  | 'counterweight'
  | 'ferry'
  | 'market'
  | 'mirror'
  | 'censer'
  | 'nave'
  | 'choir'
  | 'elite'
  | 'archbishop'
  | 'escape';
export type BossId = 'kennelmaster' | 'ossuary-queen' | 'foundry-abbot' | 'market-saint' | 'archbishop';
export type SurgeKind = 'capture' | 'seal' | 'boss';
export type OfferKind = 'aspect' | 'mutation' | 'relic' | 'legendary' | 'shop' | 'tome';

export type Segment = { at: number; len: number; pace: Pace; label: string; surge?: SurgeKind };
export type Stage = {
  index: number;
  start: number; // seconds from ride start
  len: number; // 60 or 120
  /** Display name. Not in the §7 draft: the snapshot's stage.name needs a source. */
  name: string;
  district: number;
  districtName: string;
  piece: SetPieceId;
  faction: Soul;
  theme: SetPieceId; // lets W2-C reskin (e.g. elite in foundry). Renderers key their look on this.
  segments: readonly Segment[]; // contiguous, cover [0, len)
  trialAt?: number;
  draftAt?: number;
  offer?: OfferKind;
  boss?: BossId;
};
export type CourseAt = {
  stage: Stage;
  sec: number;
  seg: Segment;
  segSec: number;
  next?: { stage: Stage; seg: Segment; inS: number };
};
export type CourseWindow = Array<{ start: number; end: number; pace: Pace; label: string; surge?: SurgeKind }>;
export interface Course {
  readonly duration: number;
  readonly stages: readonly Stage[];
  at(t: number): CourseAt;
  window(t: number, aheadS: number): CourseWindow;
}
export type CourseOptions = { minutes: 12 | 20 | 32 | 45; rng: () => number; unlocks: readonly string[] };

// ---------- ride cue (target shape; sim/ride.ts still returns RideCue until W1-A migrates kind) ----------
export type Cue = {
  kind: Pace;
  on: boolean;
  fix: '' | 'Pedal' | 'Slow spin' | 'Spin up' | 'Ease off' | 'Push';
  rpm: number;
  low: number;
  high: number | null;
  minW: number;
  maxW: number;
  moving: boolean;
  settling: boolean;
  erg: boolean;
  sim: boolean;
  nextRpm: number | null;
  hooks: { powerFtp: number; cadence: number };
};

// ---------- build (sim/build.ts, sim/cards.ts, sim/offers.ts) ----------
export type CardId = string;
export type IconId = string; // drawn by render/icons in W1-E (fallback: rune + letter)
export type Card = {
  id: CardId;
  kind: 'aspect' | 'mutation' | 'relic' | 'legendary' | 'duo' | 'curse' | 'tome';
  family?: Soul;
  /** Tomes and fusion relics: the compound it teaches. */
  teaches?: Compound;
  /** Rite tomes: the clockwise recipe that readies the Rite. */
  recipe?: readonly Rune[];
  name: string;
  short: string /* ≤ 28 chars */;
  icon: IconId;
  rarity: 0 | 1 | 2 | 3;
};
export type StrikeTag = 'bleed' | 'chain' | 'pack' | 'echo' | 'armor' | 'ally' | 'wide' | 'stun';
export type Strike = {
  soul: Soul;
  power: number;
  tags: readonly StrikeTag[];
  source: 'pulse' | 'roll' | 'echo' | 'card' | 'sacrifice' | 'trial' | 'rip' | 'rite' | 'burn';
  scale?: number;
  /** The attack's shape (sim/forms.ts) and what the renderer draws; defaults to `soul`. */
  form?: Rune;
  /** With the `ally` tag: the devoured foe that rises as a thrall (default a chrome hound). */
  thrall?: Kind;
};
export type HandResult = {
  name: 'Rainbow' | 'Pair' | 'Two pair' | 'Triple' | 'Quartet';
  strength: number;
  lead: Soul;
  partner?: Soul;
  count: number;
  mult: number;
  notes: readonly string[];
};
export type KillEvent = {
  id: number;
  kind: Kind;
  x: number;
  armored: boolean;
  by: Soul | 'blade' | 'rip' | 'sacrifice';
  threaded: boolean;
};
export type Offer = {
  kind: OfferKind;
  options: readonly Card[] /* 2–3 */;
  preselect: number;
  until: number;
  /** Sim time the offer opened (the HUD deals the cards from it). */
  at?: number;
  price?: readonly number[];
};
export type BuildView = {
  cards: ReadonlyArray<Pick<Card, 'id' | 'name' | 'short' | 'icon' | 'rarity' | 'family' | 'kind'>>;
  teeth: Record<Soul, number>;
  tithes: number;
  odds: readonly number[] /* per socket, 0..1 chance to improve hand */;
};
export interface BuildEngine {
  hand(slots: readonly Rune[]): HandResult;
  draw(rng: () => number, discard?: Soul): Soul;
  pulse(slots: readonly Rune[], active: number): Strike[]; // ≤ maxStrikes; overflow merged
  rolled(incoming: Rune, slots: readonly Rune[]): Strike[];
  sacrifice(slots: readonly Rune[]): { strikes: Strike[]; keep: readonly boolean[] };
  killed(e: KillEvent): Strike[]; // bounded, never recursive
  offer(kind: OfferKind, stage: Stage, rng: () => number): Offer | null;
  take(id: CardId): void;
  earn(tithes: number): void;
  spend(tithes: number): boolean;
  enterStage(stage: Stage): void; // district-scoped counters
  view(slots: readonly Rune[]): BuildView;
  save(): unknown; // plain data for checkpoint (W2-D)
}
export type BuildOptions = {
  rng: () => number;
  tuning: { num(k: string, d: number, lo: number, hi: number, step: number): () => number };
  unlocks: readonly string[];
};

// ---------- combat (sim/combat.ts, sim/setpieces.ts) ----------
export type Enemy = {
  id: number;
  x: number;
  hp: number;
  armor: boolean;
  hit: number;
  bleed: number;
  kind: Kind;
  ally?: boolean;
  threaded?: boolean;
  /** v5b: its attack, winding up from `at` (sim s) and connecting at `hit` (on cue blocked or dodged, off cue it lands). */
  atk?: { at: number; hit: number };
  /** v5b: sim time it may wind up again after a blocked attack. */
  rest?: number;
};
export type Objective = {
  piece: SetPieceId;
  verb: string /* ≤ 18 chars, e.g. 'Split shields' */;
  progress: number;
  count?: readonly [number, number];
  state: 'idle' | 'active' | 'won' | 'missed';
};
export interface Combat {
  enterStage(stage: Stage): void;
  tick(dt: number, turns: number, cue: Cue, stage: Stage, segSec: number): KillEvent[];
  blade(cuts: number, cue: Cue, hand: HandResult): KillEvent[];
  apply(strikes: readonly Strike[]): KillEvent[];
  release(): { order: readonly number[] /* enemy ids, detonation order */; kills: KillEvent[] };
  readonly enemies: readonly Enemy[];
  readonly objective: Objective | null;
  readonly chain: number; // ≤ chainCap
  readonly knocked: number; // sim time of last knockback, -1 if none
}

// ---------- fx (render contract) ----------
export type FxKind =
  | 'kill'
  | 'slash'
  | 'roll'
  | 'spell'
  | 'rip'
  | 'shadow'
  | 'boss'
  | 'pick'
  | 'break'
  | 'knock'
  | 'objective'
  | 'card'
  | 'trial'
  | 'tithe'
  | 'elite'
  | 'detonate'
  // v4 souls: an opposite burns out, a learned pair fuses, a Maw kill devours (heal, thrall), a Rite is cast
  | 'burn'
  | 'fuse'
  | 'devour'
  | 'heal'
  | 'thrall'
  | 'rite'
  // v4 Stakes: a blade turned by armour off cue, health lost, the hanged death and the new run, a blind's end.
  | 'clang'
  | 'hurt'
  | 'death'
  | 'respawn'
  | 'blind-cleared'
  | 'blind-failed'
  // v5b: a foe's or a boss's attack answered on cue (an armoured blow blocked, a lunge or a slam dodged).
  | 'block'
  | 'dodge'
  // v5b: the War Temple's fate is decided (snapshot.stakes.ending) as its district ends.
  | 'ending';
export type Effect = {
  id: number;
  at: number;
  travel: number;
  x: number;
  kind: FxKind;
  soul?: Soul;
  power: number;
  foe?: Kind;
  weight: 0 | 1 | 2 | 3; // juice: 0 none · 1 tick · 2 hitstop 45 ms · 3 hitstop 90 ms + flash (W1-D sets it; 0 for now)
  order?: number; // detonation index for chain release
  /** v4: the rune involved (a compound for `fuse`, the strike's form for `spell`). */
  rune?: Rune;
};

// ---------- snapshot additions (snapshotFormat 3) ----------
// Existing fields stay unless noted. `room` is kept as stage.index for one wave, `draft` is replaced by `offer`.
export type StageView = {
  index: number;
  count: number;
  piece: SetPieceId;
  theme: SetPieceId;
  district: number;
  districtName: string;
  name: string;
  boss?: BossId;
  /** v8: the boss of the stage after this one (the renderer keeps the road to its room open). */
  nextBoss?: BossId;
  start: number;
  len: number;
};
export type SnapshotV3Extra = {
  stage: StageView;
  seg: { pace: Pace; label: string; left: number };
  timeline: CourseWindow; // next 120 s
  objective: Objective | null;
  build: BuildView;
  offer: Offer | null;
  capture: Soul | null; // wild chip; never blocks rerolls
  mixHole: number; // sim time a mix hole starts (rip/sacrifice), -1 none
  coach: string | null; // set by sim from state, ≤ 24 chars
};
/** v8 pilots: `demand` rolls toward the Demand and takes no aspects; `boost` drafts one suit and holds Strain;
 *  `boost-slip` drafts the same but rides only the plan (it auto-slips). */
export type Autopilot = 'triples' | 'random' | 'sacrifice' | 'rites' | 'demand' | 'boost' | 'boost-slip';
