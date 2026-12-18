// Pure simulation types for Spin-Fu. No DOM, no Three.js, no Preact.

export type WeightClass = 'feather' | 'swarm' | 'cruise' | 'heavy' | 'boss' | 'sprint';

export type WaveMode = 'orbit' | 'conveyor' | 'chomp' | 'winch' | 'loading' | 'factory' | 'balance' | 'launcher' | 'climb' | 'tug';

export type WeaponId =
  | 'fans'
  | 'noodles'
  | 'dusters'
  | 'tacks'
  | 'knives'
  | 'gloves'
  | 'pans'
  | 'toothbrushes'
  | 'bowling'
  | 'salmon'
  | 'mallet'
  | 'pinata_bat'
  | 'wrecking_ball'
  | 'buzzsaw'
  | 'shredder'
  | 'grater'
  | 'gator_jaw'
  | 'winch'
  | 'loading_crank'
  | 'laundry_drum'
  | 'vinyl_deck'
  | 'factory_belt'
  | 'factory_press'
  | 'waiter_tray'
  | 'slingshot'
  | 'piano_pulley';

export type EnemyId =
  | 'airplanes'
  | 'ducks'
  | 'dust_bunnies'
  | 'balloon_animals'
  | 'veggies'
  | 'butts'
  | 'clocks'
  | 'boots'
  | 'pins'
  | 'piggy_banks'
  | 'vending'
  | 'duckzilla'
  | 'clutter_king'
  | 'logs'
  | 'paperwork'
  | 'cheese'
  | 'piranhas'
  | 'sea_catch'
  | 'data_packets';

export type HitStyle =
  | 'gust'
  | 'boing'
  | 'tickle'
  | 'pop'
  | 'slice'
  | 'slap'
  | 'clang'
  | 'scrub'
  | 'strike'
  | 'fish'
  | 'smash'
  | 'boss_blast'
  | 'saw'
  | 'shred'
  | 'grate'
  | 'chomp'
  | 'reel'
  | 'stamp'
  | 'plate_smash'
  | 'twang'
  | 'piano_slip'
  | 'bubble_pop'
  | 'vinyl_groove';

/** Tailored visual hit effect so cartoon bangs are used selectively, never spammed on pops/slices/gusts! */
export type ImpactStyle = 'pop_ring' | 'slash' | 'wind' | 'sparkle' | 'splash' | 'slap' | 'crash';

export type DeathMode = 'pop' | 'slice' | 'spank' | 'flatten' | 'launch' | 'vortex' | 'scrub';

export type MoveStyle = 'hop' | 'swoop' | 'waddle' | 'stomp' | 'march' | 'boss';

export type MessKind = 'confetti' | 'juice' | 'chalk' | 'sawdust' | 'paper' | 'cheese' | 'mud' | 'dust';

export type ExertionState = 'under' | 'sweet' | 'fever';

export type FormationKind = 'drift' | 'swarm_ring' | 'conga' | 'march' | 'wedge' | 'phalanx' | 'boss' | 'conveyor';

export type LocaleId =
  | 'courtyard'
  | 'poolside'
  | 'living_room'
  | 'carnival'
  | 'kitchen'
  | 'gameshow'
  | 'cityscape'
  | 'alley'
  | 'harbor'
  | 'sawmill'
  | 'office'
  | 'swamp'
  | 'loading_screen'
  | 'laundry'
  | 'lounge'
  | 'factory'
  | 'bigtop'
  | 'range'
  | 'tower'
  | 'alpine'
  | 'fair';

/** `lobby`: backstage before the show (the Studio Wall; `inMenu()`), only on a fresh start. */
export type ShowPhase = 'lobby' | 'intro' | 'wave' | 'grade' | 'transition';

/** Backstage lobby (snapshot `lobby`, only while `phase === 'lobby'`): the Studio Wall and the pedal-to-start meter. */
export interface SpinFuLobby {
  /** Seconds backstage (the renderer's animation clock while the show hasn't started). */
  t: number;
  /** Start meter 0..1: fills while the rider spins at `minRpm` or more, drains when they stop. */
  fill: number;
  /** Smoothed live cadence. */
  rpm: number;
  minRpm: number;
  /** First show ever (nothing on the wall yet): a simple welcome card instead of the wall. */
  first: boolean;
  /** The save's wall fields as the show starts (what render/studioWall.ts draws). */
  wall: Pick<SpinFuSave, 'actsS' | 'actsS2' | 'pairingsCleared' | 'caughtSpecies'>;
}

export type WaveRank = 'S' | 'A' | 'B' | 'C';

export type CrowdReaction = 'ooh' | 'ah' | 'cheer' | 'boo' | 'oof' | 'gasp' | 'applause';

export type WaveStructure = 'steady' | 'gold_rush' | 'double_time' | 'mega_target' | 'boss';

export type AudioCueKind =
  | 'announce'
  | 'hit'
  | 'ko'
  | 'bonk'
  | 'shockwave'
  | 'crowd'
  | 'curtain'
  | 'weapon_drop'
  | 'rank'
  | 'last_spurt'
  | 'fever'
  | 'boss_phase'
  | 'golden'
  | 'mid_rush'
  | 'count_in';

export interface AudioCue {
  seq: number;
  kind: AudioCueKind;
  text?: string;
  hitStyle?: HitStyle;
  crowd?: CrowdReaction;
  combo?: number;
  rank?: WaveRank;
  intensity?: number;
  rpm?: number;
  beat?: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  weightClass: WeightClass;
  headCount: number;
  orbitRadius: number;
  headRadius: number;
  centrifugalReach: number;
  knockback: number;
  hitStyle: HitStyle;
  impactStyle: ImpactStyle;
  hitstopS: number;
  color: string;
  accent: string;
}

export interface EnemyDef {
  id: EnemyId;
  name: string;
  hp: number;
  speed: number;
  radius: number;
  mass: number;
  formation: FormationKind;
  variants: number;
  deathMode: DeathMode;
  moveStyle?: MoveStyle;
  isBoss?: boolean;
  armorThreshold?: number;
}

export interface WavePairing {
  id: string;
  mode: WaveMode;
  weightClass: WeightClass;
  /** Structural pacing archetype so stages have genuine meta-variance instead of identical mid-wave twists. */
  structure: WaveStructure;
  weapon: WeaponDef;
  enemy: EnemyDef;
  durationMinS: number;
  durationMaxS: number;
  targetFtp: number;
  cueRpm: number;
  rpmMin: number;
  rpmMax?: number;
  /** Act-2 target cadence for 'double_time' waves (uncapped high-cadence final sprint after a 2s telegraph gap). */
  sprintCueRpm?: number;
  sprintRpmMin?: number;
  /** Custom ribbon callout when this wave's structural twist activates (e.g. "FEEDING FRENZY!!", "AUDIT STACK!!"). */
  twistLabel?: string;
  zoneMin: 1 | 2 | 3 | 4 | 5;
  zoneMax: 1 | 2 | 3 | 4 | 5;
  /** Short 1–2 word WarioWare action command (e.g. "SPANK!", "POP!", "SAW IT!", "CHOMP!", "REEL IT!"). */
  callout: string;
  /** Short unit label for continuous sprints/chomp/winch (e.g. "LOGS", "STACKS", "FISH", "CATCHES"). */
  sprintUnit?: string;
  messKind?: MessKind;
  locale: LocaleId;
  crowdIntro: CrowdReaction;
}

export interface EnemyState {
  id: number;
  kind: EnemyId;
  variant: number;
  x: number;
  z: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  facing: number;
  wobble: number;
  state: 'approach' | 'cling' | 'knocked';
  deathMode: DeathMode;
  moveStyle: MoveStyle;
  isGolden: boolean;
  orbitAngle: number;
  orbitLife: number;
  vx: number;
  vy: number;
  vz: number;
  spinV: number;
  rotY: number;
  rotX: number;
  scale: number;
  squash: number;
  blush: number;
  hitFlash: number;
  hitCooldown: number;
  armorStage: number;
  scrubbed: boolean;
  knockLife: number;
  clingAngle: number;
  isBoss: boolean;
  clusterId: number;
  /** Factory tug-of-war: which press stamped this unit (absent = player / not a factory unit). */
  side?: 'player' | 'rival';
}

export interface FloorMessItem {
  id: number;
  kind: MessKind;
  x: number;
  z: number;
  r: number;
  rot: number;
  color: string;
}

export interface MidRushState {
  active: boolean;
  telegraph: boolean;
  beat: number;
  label: string;
  remainingS: number;
}

export type FaceSplatterKind = 'none' | 'paper' | 'sawdust' | 'cheese' | 'water' | 'kelp' | 'mud';

export type DebrisKind =
  | 'confetti'
  | 'coin'
  | 'can'
  | 'slice'
  | 'bubble'
  | 'sparkle'
  | 'star'
  | 'feather'
  | 'rubber'
  | 'bell'
  | 'mud'
  | 'shard'
  | 'shades'
  | 'floatie'
  | 'sawdust'
  | 'log_half'
  | 'paper_strip'
  | 'paper_sheet'
  | 'bark_chip'
  | 'cheese_shred'
  | 'fish_bone'
  | 'water_drop'
  | 'kelp'
  | 'dust_puff'
  | 'juice_drop'
  | 'data_bit'
  | 'melon_half'
  | 'pineapple_half'
  | 'pineapple_ring';

export interface DebrisState {
  id: number;
  kind: DebrisKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  rotV: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface ImpactEvent {
  id: number;
  x: number;
  y: number;
  z: number;
  style: ImpactStyle;
  /** Optional callout text (only for special moments like STRIKE!!, SPARE!, GOLD!!, CHOMP!!, LANDED!!, K.O.!!). */
  word?: string;
  color: string;
  accent: string;
  life: number;
  maxLife: number;
  ringRadius: number;
  size: number;
  seed: number;
}

export interface BannerState {
  visible: boolean;
  callout: string;
  accent: string;
  isBoss: boolean;
  progress: number;
  stamp?: {
    rank: WaveRank;
    label: string;
    koCount: number;
    bonks: number;
    bonus: number;
    isNewBest?: boolean;
    unitLabel?: string;
    /** 0..1 share of the wave's judged time spent on cue (caps the rank, shown as "ON CUE 82%"). */
    cuePct?: number;
    /** The boss was still standing at the buzzer and bowed out ("SEE YOU NEXT ACT!"). */
    bossBowed?: boolean;
  };
}

/** What the rider must change to get back on cue. */
/** What the rider should change. `grind` = heavy act spun out: shift up, lower rpm, more force. */
export type CueFix = 'none' | 'spin_up' | 'slow_down' | 'grind' | 'push' | 'ease_off';

/** Live on-cue meter (PROMOTION.md §3.1). */
export interface CueState {
  /** True during a wave's active part (not the telegraph, count-in or curtains). */
  active: boolean;
  /** on = judged on cue; grace = not judged (just after a cue change) or a short dropout; off = judged off cue. */
  state: 'on' | 'grace' | 'off';
  fix: CueFix;
  /** Live (fast-smoothed) cadence the meter judges. */
  rpm: number;
  /** Cadence band that counts (lo/hi absent = open-ended). */
  lo?: number;
  hi?: number;
  cueRpm: number;
  /** Power the rider is judged against (FTP fractions); absent = not judged on power (e.g. ERG-only). */
  powerMin?: number;
  powerMax?: number;
  /** Live power the meter judges, in the same units as powerMin/powerMax (FTP fraction at difficulty 1). */
  ftp?: number;
  /** Live power in watts (power3s) for the dial's readout. */
  watts?: number;
  /** Running on-cue share of this wave's judged time, 0..1. */
  pct: number;
  /** Trainer is ERG-only: the meter judges cadence alone. */
  erg: boolean;
  /** A live cue call (HEAVE!, PUSH!!, SURGE!): the cue is asking for a surge right now. */
  call?: string;
  /** The call changes what's judged (HEAVE!, PUSH!!); false = optional (SURGE!), shown as a gold tick, not the sticker. */
  callJudged?: boolean;
  /** Power the call asks for (same units as `ftp`). */
  callFtp?: number;
}

export interface ConveyorState {
  active: boolean;
  mode: WaveMode;
  beltOffset: number;
  beltSpeed: number;
  cuts: number;
  /** 0..1 progress chewing through the item currently touching the front-wheel cutter. */
  cutProgress: number;
  /** 0..1 paper-jam / face-pelt warning when output drops too low while an item presses the front wheel. */
  jamPct: number;
  /** 0..1 animatronic alligator jaw open angle (1 full open->snap cycle per crank rev!). */
  jawOpen: number;
  /** True when over-spinning above Act-1 rhythm cadence ceiling so alligator jaws visibly chatter shut! */
  jawChatter: boolean;
  /** True during Rhythm Heaven telegraph / Feeding Frenzy final sprint (golden eyes & faster whitewater!). */
  frenzy: boolean;
  /** 0..1 harbor winch progress hauling the current giant catch onto the deck. */
  winchProgress: number;
  /** 0..1 harbor winch rope tension glow. */
  winchTension: number;
  /** Current catch label on harbor winch waves. */
  winchCatchLabel: string;
  /** Current catch species ID on harbor winch waves. */
  winchCatchId?: string;
  /** Rarity tier of the current harbor winch catch. */
  winchCatchTier?: 'common' | 'uncommon' | 'rare';
  /** 0..100 progress bar for the 4th-wall "LOADING MORE GAME..." stage. */
  loadingPct: number;
  /** Cheeky rotating status quip during the 4th-wall loading stage. */
  loadingStatus: string;
  /** True when pedaling stalls during a chill break stage ("BUFFERING... PEDAL!"). */
  loadingStalled: boolean;
  /** Inverted Factory Siege: rival cyclist's spinning defensive weapon angle (rad). */
  rivalAngle?: number;
  /** Inverted Factory Siege: seconds remaining on rival cyclist's bonk stars/squash. */
  rivalBonkedS?: number;
  /** Inverted Factory Siege: 0..1 rival guard (tug-of-war: tower HP); breaking it stuns the rival. */
  rivalGuard?: number;
  /** Duck tug-of-war: world X of your foremost duck (the front line). */
  laneFront?: number;
  /** Rope tug-of-war: rope offset -1 (rival dragged into the mud, you win the round) .. +1 (you're in the mud). */
  tugPos?: number;
  /** Rope tug-of-war: 0 calm, 1 rival winding up a heave (telegraph), 2 rival heaving. */
  tugHeave?: 0 | 1 | 2;
  /** Rope tug-of-war: who is in the mud during the between-rounds reset. */
  tugSplash?: 'rival' | 'rider' | null;
  /** Rope tug-of-war: seconds left in the between-rounds reset (0 while pulling). */
  tugResetS?: number;
  /** Rope tug-of-war: your pull vs. the rival's (same units; whoever is bigger gains rope). */
  tugRiderForce?: number;
  tugRivalForce?: number;
  /** Rope tug-of-war: who's on the other end (0 rubber-duck conga, 1 piggy-bank team, 2 Duckzilla, 3 golden Duckzilla). */
  tugFoe?: number;
  /** Rope tug-of-war: rounds lost (rounds won are `cuts`). */
  tugLosses?: number;
  /** Inverted Factory Siege: 0..1 factory stamping press charge progress. */
  factoryCharge?: number;
  /** Waiter Tightrope Balance: -1 (too slow/left) .. 0 (level) .. +1 (too fast/right) tray tilt. */
  balanceTilt?: number;
  /** Waiter Tightrope Balance: number of stacked dinner courses currently balanced on the platter. */
  balanceStack?: number;
  /** Waiter Tightrope Balance: current sweet-spot half-width on the -1..1 tilt scale (narrows as the act goes on). */
  balanceSweet?: number;
  /** Waiter Tightrope Balance: overtime encore — runs until the last plate falls (or the encore cap). */
  balanceEncore?: boolean;
  /** Waiter Tightrope Balance: active circus crosswind gust (-1 left, 0 calm, +1 right). */
  windDir?: -1 | 0 | 1;
  /** Vinyl DJ Chill Break: true when pedaling inside the golden 33⅓ RPM Groove-Lock sweet spot. */
  grooveLocked?: boolean;
  /** Laundry Spin Cycle: current 3-stage wash phase. */
  laundryPhase?: 'wash' | 'rinse' | 'spin_dry';
  /** Bike Slingshot Launcher: 0..1 elastic draw charge progress. */
  launchCharge?: number;
  /** Bike Slingshot Launcher: 0 when charging, 0..1 flight arc progress toward the target pins. */
  launchFlight?: number;
  /** Bike Slingshot Launcher: shot counter cycling 5 projectiles & 3 target setups. */
  launchShotIndex?: number;
  /** Bike Piano Hoist: 0..1 vertical climb progress toward the next floor. */
  climbHeight?: number;
  /** Bike Piano Hoist: true when gravity is pulling the grand piano downward on low effort. */
  climbSlipping?: boolean;
  unitLabel: string;
}

export interface SpinFuSnapshot {
  t: number;
  phase: ShowPhase;
  phaseT: number;
  phaseDuration: number;
  /** Present only backstage (`phase === 'lobby'`). */
  lobby?: SpinFuLobby;
  waveNumber: number;
  episodeNumber: number;
  pairingId: string;
  waveMode: WaveMode;
  weightClass: WeightClass;
  locale: LocaleId;
  bestWaveRecord: number;
  midRush: MidRushState;
  weapon: {
    id: WeaponId;
    name: string;
    weightClass: WeightClass;
    angle: number;
    recoil: number;
    reach: number;
    headCount: number;
    headRadius: number;
    heat: number;
    fever: boolean;
    visible: boolean;
    dropY: number;
    color: string;
    accent: string;
    spinRpm: number;
    cueRpm: number;
    rpmMin: number;
    rpmMax?: number;
  };
  conveyor: ConveyorState;
  rider: {
    crankRevs: number;
    dropY: number;
    landSquash: number;
    faceSplatterS: number;
    faceSplatterKind: FaceSplatterKind;
    exertionState: ExertionState;
    bonkedS: number;
    clingCount: number;
    shockwaveT: number;
    happyS: number;
    combo: number;
    bestCombo: number;
    score: number;
    totalKos: number;
    totalBonks: number;
    wavesCleared: number;
    sRanks: number;
    bossesDefeated: number;
  };
  studio: {
    turntableAngle: number;
    curtainClose: number;
    propPop: number;
    hype: number;
    ratingsPct: number;
    lastSpurt: boolean;
    cameraShake: number;
    cameraZoomPunch: number;
    hitstopS: number;
    impactFrameS: number;
    impactFrameColor: string;
    resistanceLevelPct: number;
    targetFtp: number;
  };
  banner: BannerState;
  enemies: EnemyState[];
  debris: DebrisState[];
  impacts: ImpactEvent[];
  mess: FloorMessItem[];
  audioCues: AudioCue[];
  /** Live on-cue meter; absent in older sims. */
  cue?: CueState;
  hooks: {
    cadence: number;
    powerFtp: number;
    seg: WeightClass;
    shielded: boolean;
  };
}

export interface SpinFuSave {
  v: 1;
  bestScore: number;
  bestWaves: number;
  bestCombo: number;
  totalKos: number;
  bossesDefeated: number;
  calK?: number;
  pairingBests?: Record<string, number>;
  discoveredSecrets?: string[];
  pairingsCleared?: string[];
  caughtSpecies?: string[];
  /** Pairing ids ever S-ranked (the Studio Wall). */
  actsS?: string[];
  /** Pairing ids S-ranked on at least two different shows (Showstopper). */
  actsS2?: string[];
  /** Boss pairing ids ever KO'd (Boss Rush). */
  bossesBeaten?: string[];
}

export interface SpinFuCheckpoint {
  waveNumber: number;
  episodeNumber: number;
  score: number;
  totalKos: number;
  totalBonks: number;
  wavesCleared: number;
  sRanks: number;
  bossesDefeated: number;
  bestCombo: number;
  hype: number;
  ratingsPct: number;
  calK: number;
  recentIds: string[];
  playCounts?: Record<string, number>;
  actIndex: number;
  actStep: number;
  inWarmup: boolean;
  warmupStep: number;
  sinceLoadingBreakS?: number;
  /** Sum of graded waves' on-cue shares and how many waves were graded (for the ride's mean on-cue %). */
  cueSum?: number;
  cueWaves?: number;
  /** Ride stats for achievements (PROMOTION.md §4). */
  heavyS?: number;
  spinS?: number;
  /** S ranks on sprint waves (a subset of spinS). */
  sprintS?: number;
  surgeKos?: number;
  guardBreaks?: number;
  bestEncoreS?: number;
  tugBestFoe?: number;
  /** Pairing ids started this ride (act-specific summary keys show only for played acts). */
  playedActs?: string[];
  /** Pairing ids first S-ranked this ride (a second S on the same show doesn't count toward actsS2). */
  actsSNewRide?: string[];
}

export interface SpinFuOpts {
  seed?: number;
  pairing?: string;
  winchCatch?: string;
  /** Resume from a live checkpoint (skips the backstage lobby). */
  resume?: SpinFuCheckpoint;
  /**
   * Backstage lobby before the show (default true). False starts the curtains at once (card clips, timing tests).
   * (Not `lobby`: the shell passes `simOpts.lobby` for the overworld hand-off.)
   */
  backstage?: boolean;
}
