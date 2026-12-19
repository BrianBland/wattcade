// Spin-Fu deterministic simulation supporting both 360° Orbit Defense waves
// and Continuous Conveyor-Belt Sprint waves (Buzzsaw Logs, Office Shredder, Cheese Grater).
// Pure TypeScript: no DOM, no Three.js, no Preact, no Math.random/Date.now.
import type { GameContext, GameHud, GameSim, Seconds } from '../../../contracts';
import { fastCadence, motionScale } from '../../../core/feel';
import { createDirectorState, pickNextWave, type DirectorState } from './director';
import { canObserve, DEFAULT_CALIB, levelForWave, observeK, priorK } from './resistance';
import {
  BALANCE_MAX_STACK,
  TUG_PIT_HALF,
  TUG_RIDER_HOME_X,
  TUG_RIVAL_HOME_X,
  TUG_TRAVEL,
  climbLoadY,
  FACTORY_GLOVE_R,
  FACTORY_PRESS_X,
  FACTORY_RIVAL_GATE_X,
  FACTORY_RIVAL_X,
  PAIRING_BY_ID,
  ROSTER,
  surgeOrbitRadius,
} from './roster';
import type {
  AudioCue,
  AudioCueKind,
  CrowdReaction,
  CueFix,
  CueState,
  DebrisKind,
  DebrisState,
  EnemyId,
  EnemyState,
  ExertionState,
  FaceSplatterKind,
  FloorMessItem,
  HitStyle,
  ImpactEvent,
  ImpactStyle,
  MessKind,
  MoveStyle,
  ShowPhase,
  SpinFuCheckpoint,
  SpinFuOpts,
  SpinFuSave,
  SpinFuSnapshot,
  WavePairing,
  WaveRank,
} from './types';

const TWO_PI = Math.PI * 2;
const ARENA_SPAWN_R = 11.2;
const RIDER_HIT_R = 1.05;
const INTRO_DUR_S = 2.4;
const GRADE_DUR_S = 1.75;
const TRANSITION_DUR_S = 2.85;
const TELEGRAPH_DUR_S = 3.6;
const MAX_ENEMIES = 44;
const MAX_DEBRIS = 150;
const MAX_IMPACTS = 16;
const MAX_MESS = 44;
const MAX_AUDIO_CUES = 32;

const RANK_LABELS: Record<WaveRank, string> = {
  S: 'S-RANK!!',
  A: 'SUPER!!',
  B: 'GREAT!',
  C: 'CLEAR!',
};

const RANK_BONUS: Record<WaveRank, number> = { S: 500, A: 300, B: 150, C: 75 };
const RANK_ORDER: Record<WaveRank, number> = { S: 3, A: 2, B: 1, C: 0 };
function worseRank(a: WaveRank, b: WaveRank): WaveRank {
  return RANK_ORDER[a] <= RANK_ORDER[b] ? a : b;
}

const CONFETTI_COLORS = ['#ff3b6b', '#ffd836', '#2de2a6', '#4bc6ff', '#c75bff', '#ff8a2b'];
const BALLOON_COLORS = ['#ff3b6b', '#00d9ff', '#b4ff39', '#ff9900', '#c75bff'];
// Juicy Fruit palette: Watermelon crimson, Pineapple gold, Navel Orange tangerine, Strawberry ruby
const VEGGIE_COLORS = ['#ff2b55', '#ffd026', '#ff7b1a', '#ff1f4c'];
const LOADING_QUIPS = [
  'DOWNLOADING MORE DUCKS...',
  'BUFFERING FUN...',
  'GENERATING FRESH BUTTS...',
  'FLOPPING POOL NOODLES...',
  'SQUEEZING EXTRA JUICE...',
  'INSERT WATTS TO CONTINUE...',
  'ALMOST LOADED — KEEP SPINNING!',
] as const;
const LAUNDRY_QUIPS = [
  'SORTING MYSTERY SOCKS...',
  'ADDING EXTRA SUDS...',
  'TUMBLING RUBBER DUCKS...',
  'GENTLE RINSE CYCLE...',
  'FLUFFING BEACH TOWELS...',
  'SPIN-DRYING TO PERFECTION...',
] as const;
const VINYL_QUIPS = [
  'DROPPING THE NEEDLE...',
  'WARM ANALOG GROOVES...',
  'CRUISING AT 76 RPM...',
  'LAYING DOWN THE FUNK...',
  'SMOOTH STUDIO VIBES...',
  'PRESSING PLATINUM WAX...',
] as const;
/** Callouts for landmark storeys on the Piano Hoist skyscraper (matches the window gags in render/skyscraper.ts). */
const CLIMB_FLOOR_WORDS: Readonly<Record<number, string>> = {
  3: 'ABOVE THE TREES!!',
  5: 'DISCO FLOOR!!',
  9: 'KONG SPOTTED!!',
  12: 'CLOUD LEVEL!!',
  21: 'PENTHOUSE!!',
};

const CABLECAR_QUIPS = [
  'GLIDING UP PINE RIDGE...',
  'PASSING SQUIRREL STATION...',
  'FRESH MOUNTAIN AIR...',
  'BREWING ALPINE COCOA...',
  'SCENIC SUMMIT VIEW...',
  'COASTING TO THE PEAK...',
] as const;

function moveStyleFor(kind: EnemyId, isBoss: boolean): MoveStyle {
  if (isBoss) return 'boss';
  switch (kind) {
    case 'balloon_animals':
    case 'ducks':
    case 'dust_bunnies':
      return 'hop';
    case 'airplanes':
      return 'swoop';
    case 'butts':
    case 'boots':
      return 'waddle';
    case 'vending':
    case 'piggy_banks':
      return 'stomp';
    default:
      return 'march';
  }
}

function messKindFor(p: WavePairing): MessKind {
  if (p.messKind) return p.messKind;
  switch (p.enemy.id) {
    case 'logs':
      return 'sawdust';
    case 'paperwork':
      return 'paper';
    case 'cheese':
      return 'cheese';
    case 'veggies':
      return 'juice';
    case 'dust_bunnies':
      return 'dust';
    case 'pins':
      return 'chalk';
    case 'boots':
      return 'mud';
    default:
      return 'confetti';
  }
}

function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r;
}

/** Distance from point (px, pz) to the segment (ax, az)-(bx, bz). */
function segmentPointDist(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const u = len2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return Math.hypot(ax + dx * u - px, az + dz * u - pz);
}

function inSweptArc(a0: number, sweep: number, target: number, pad: number): boolean {
  const rel = wrapAngle(target - (a0 - pad));
  return rel <= Math.min(TWO_PI, Math.max(0, sweep) + pad * 2);
}

export function createSpinFuSim(ctx: GameContext, opts?: SpinFuOpts): GameSim {
  const tun = {
    spinRatio: ctx.tuning.num('spinRatio', 1.0, 0.25, 2.0, 0.05, 'Weapon revolutions per crank revolution (1.0 = 1:1 mirror)'),
    durationScale: ctx.tuning.num('durationScale', 1.0, 0.4, 1.8, 0.1, 'Multiplier on wave lengths'),
    intensityScale: ctx.tuning.num('intensityScale', 1.0, 0.65, 1.35, 0.05, 'Multiplier on target FTP across all waves'),
    spawnRate: ctx.tuning.num('spawnRate', 1.0, 0.5, 1.6, 0.1, 'Enemy wave density multiplier'),
    priorLevel: ctx.tuning.num('priorLevelPct', DEFAULT_CALIB.priorLevelPct, 10, 50, 1, 'Initial resistance % for 78% FTP at 85 RPM'),
    alpha: ctx.tuning.num('cadenceAlpha', DEFAULT_CALIB.alpha, 1.0, 2.0, 0.05, 'Trainer cadence-to-power exponent'),
    calTauS: ctx.tuning.num('calTauS', DEFAULT_CALIB.tauS, 5, 45, 1, 'Seconds to learn trainer resistance calibration'),
    shakeScale: ctx.tuning.num('shakeScale', 1.0, 0, 1.5, 0.1, 'Camera shake scale (0 for reduced motion comfort)'),
    spinUpGraceS: ctx.tuning.num('spinUpGraceS', 3.5, 0, 8, 0.5, 'Seconds at wave start to spin up/down before penalties apply'),
    loadingBreakS: ctx.tuning.num('loadingBreakS', 900, 60, 1800, 60, 'Active seconds between 4th-wall LOADING MORE GAME intermissions'),
    surgeRpmDelta: ctx.tuning.num('surgeRpmDelta', 12, 6, 24, 1, 'RPM above cue needed to whip weapon into the outer golden surge ring'),
    surgeFtpMult: ctx.tuning.num('surgeFtpMult', 1.22, 1.1, 1.5, 0.02, 'Target FTP multiplier needed to whip weapon into the outer golden surge ring'),
    streakGoldInterval: ctx.tuning.num('streakGoldInterval', 6, 3, 12, 1, 'Clean streak cuts or bites required to earn a golden streak target'),
    factoryRivalSpin: ctx.tuning.num('factoryRivalSpin', 4.6, 2, 9, 0.2, 'Factory siege: rival glove spin (rad/s) on swarm stages'),
    factoryHeavyRivalSpin: ctx.tuning.num('factoryHeavyRivalSpin', 3.8, 2, 9, 0.2, 'Factory siege: rival glove spin (rad/s) on heavy/boss stages'),
    balanceEncoreMaxS: ctx.tuning.num('balanceEncoreMaxS', 60, 0, 180, 5, 'Tightrope: longest overtime encore once the normal wave time is up (ends earlier when the last plate falls)'),
    balanceEncoreRampS: ctx.tuning.num('balanceEncoreRampS', 12, 2, 120, 1, 'Tightrope: encore seconds per extra step of difficulty'),
    balanceEncoreGust: ctx.tuning.num('balanceEncoreGust', 0.4, 0, 1, 0.02, 'Tightrope: extra gust push in the encore (an uncountered gust knocks plates off)'),
    balanceEncoreJitter: ctx.tuning.num('balanceEncoreJitter', 0.034, 0, 0.1, 0.002, 'Tightrope: unpredictable platter wobble added per encore second (so nobody balances forever)'),
    balanceRamp: ctx.tuning.num('balanceRamp', 1, 0, 2, 0.1, 'Tightrope: how fast the act gets harder (narrower sweet spot, stronger sway and gusts)'),
    factoryGuardBreakS: ctx.tuning.num('factoryGuardBreakS', 3.2, 1, 6, 0.2, 'Factory siege: seconds the rival stays stunned after its guard breaks'),
    factoryLaneRivalSpin: ctx.tuning.num('factoryLaneRivalSpin', 2.4, 1, 8, 0.2, 'Duck tug-of-war: rival glove spin (rad/s)'),
    factoryLaneRivalGapS: ctx.tuning.num('factoryLaneRivalGapS', 1.0, 0.5, 2.5, 0.05, 'Duck tug-of-war: seconds between rival ducks at wave start'),
    factoryLaneRivalMinGapS: ctx.tuning.num('factoryLaneRivalMinGapS', 0.85, 0.4, 2, 0.02, 'Duck tug-of-war: fastest rival duck spawn gap late in the wave'),
    factoryLaneRivalSpeed: ctx.tuning.num('factoryLaneRivalSpeed', 0.85, 0.4, 1.5, 0.05, 'Duck tug-of-war: rival duck speed relative to yours'),
    factoryLanePressureDps: ctx.tuning.num('factoryLanePressureDps', 0.012, 0.004, 0.12, 0.002, 'Duck tug-of-war: tower damage per second with your front line at the rival gate'),
    tugRate: ctx.tuning.num('tugRate', 0.8, 0.1, 2, 0.05, 'Rope tug: rope travel per second per unit of pull difference'),
    tugRivalPull: ctx.tuning.num('tugRivalPull', 0.8, 0.4, 1.4, 0.02, 'Rope tug: rival steady pull (your pull is ~1 at target power and cue cadence)'),
    tugHeavePull: ctx.tuning.num('tugHeavePull', 1.32, 0.8, 2, 0.02, 'Rope tug: rival pull during a HEAVE (answer it with a surge)'),
    tugHeaveGapS: ctx.tuning.num('tugHeaveGapS', 7.5, 3, 20, 0.5, 'Rope tug: seconds between rival heaves'),
    tugHeaveS: ctx.tuning.num('tugHeaveS', 2.4, 0.5, 5, 0.1, 'Rope tug: length of a rival heave'),
    tugFoeStep: ctx.tuning.num('tugFoeStep', 0.05, 0, 0.15, 0.0025, 'Rope tug: extra steady pull for each bigger foe (ducks → piggy banks → Duckzilla → golden Duckzilla)'),
    factoryLaneTowerDmg: ctx.tuning.num('factoryLaneTowerDmg', 0.08, 0.01, 0.2, 0.005, 'Duck tug-of-war: tower damage per duck that reaches the rival'),
    // On-cue grading (PROMOTION.md §3): the show judges effort, not just pedalling.
    cueEasyCap: ctx.tuning.num('cueEasyCap', 1.3, 1, 2, 0.05, 'On cue: feather waves are on cue up to this multiple of the target power (rewards easing off)'),
    cuePowerFrac: ctx.tuning.num('cuePowerFrac', 0.8, 0.5, 1.1, 0.01, 'On cue: cruise and swarm waves need at least this share of the target power'),
    cueHeavyFrac: ctx.tuning.num('cueHeavyFrac', 0.9, 0.5, 1.1, 0.01, 'On cue: heavy, sprint and boss waves need at least this share of the target power'),
    cueGraceS: ctx.tuning.num('cueGraceS', 2.5, 0, 8, 0.5, 'On cue: seconds not judged after each cue change (wave start, tempo shift)'),
    cueDropoutS: ctx.tuning.num('cueDropoutS', 1, 0, 3, 0.1, 'On cue: off-cue blips shorter than this still count as on cue (BLE dropouts)'),
    sprintCueRpm: ctx.tuning.num('sprintCueRpm', 95, 70, 130, 1, 'On cue (ERG-only trainers): sprint waves need at least this cadence, since ERG holds the watts'),
    rankCueS: ctx.tuning.num('rankCueS', 0.8, 0, 1, 0.01, 'Wave rank: on-cue share needed for an S'),
    rankCueA: ctx.tuning.num('rankCueA', 0.6, 0, 1, 0.01, 'Wave rank: on-cue share needed for an A'),
    rankCueB: ctx.tuning.num('rankCueB', 0.35, 0, 1, 0.01, 'Wave rank: on-cue share needed for a B'),
    bossEffortMin: ctx.tuning.num('bossEffortMin', 0.45, 0.1, 1, 0.05, 'Bosses: least damage multiplier (effort = power / target, ERG: cadence / cue)'),
    bossEffortMax: ctx.tuning.num('bossEffortMax', 1.0, 1, 2, 0.05, 'Bosses: most damage multiplier (1 = riding over the target earns nothing extra)'),
    bossEffortPow: ctx.tuning.num('bossEffortPow', 2, 1, 3, 0.25, 'Bosses: damage scales with effort to this power (2 = riding at 70% of the target deals about half damage)'),
    bossHpScale: ctx.tuning.num('bossHpScale', 1.3, 0.5, 3, 0.05, 'Bosses: orbit boss HP multiplier (with effort-scaled damage, sets how hard a KO is)'),
    bossSiegeKoCuts: ctx.tuning.num('bossSiegeKoCuts', 7, 2, 12, 0.5, 'Rival Mech boss: effort-weighted breaches (cuts × effort) that KO it by the buzzer'),
    bossChompKoCuts: ctx.tuning.num('bossChompKoCuts', 50, 4, 80, 1, 'Gator King boss: effort-weighted chomps (cuts × effort) that KO it by the buzzer'),
    comboOffCueS: ctx.tuning.num('comboOffCueS', 3, 1, 10, 0.5, 'Seconds off cue that break the combo'),
    // Cue calls (PROMOTION.md §5, tuned 2026-12-13): moments where the cue itself asks for a surge.
    cueCallGraceS: ctx.tuning.num('cueCallGraceS', 1.2, 0, 4, 0.1, 'On cue: seconds not judged when a cue call (HEAVE!, PUSH!!) starts or ends'),
    surgeRunnerGapS: ctx.tuning.num('surgeRunnerGapS', 35, 6, 90, 1, 'Orbit: least seconds between SURGE! calls (each brings one Golden Surge Runner)'),
    surgeRunnerGapJitterS: ctx.tuning.num('surgeRunnerGapJitterS', 10, 0, 30, 1, 'Orbit: random extra seconds between SURGE! calls'),
    tugAnswerFtp: ctx.tuning.num('tugAnswerFtp', 1.3, 1, 1.8, 0.02, 'Rope tug: power the HEAVE! call asks for, as a multiple of the stage target'),
    tugAnswerRpm: ctx.tuning.num('tugAnswerRpm', 14, 4, 30, 1, 'Rope tug (ERG-only): rpm over the cue the HEAVE! call asks for'),
    tugHoldS: ctx.tuning.num('tugHoldS', 0.8, 0.2, 5, 0.1, 'Rope tug: your pull follows your effort over about this many seconds (spikes count less than held power)'),
    tugPullMax: ctx.tuning.num('tugPullMax', 1.35, 1, 2, 0.05, 'Rope tug: most pull (effort = power / target) a surge can add'),
    tugSlip: ctx.tuning.num('tugSlip', 0.6, 0.2, 1, 0.05, 'Rope tug: pull multiplier while spinning out over the grind band'),
    tugErgGain: ctx.tuning.num('tugErgGain', 1.6, 1, 3, 0.1, 'Rope tug (ERG-only): pull gained per unit of cadence over the cue (ERG holds the watts)'),
    lanePushGapS: ctx.tuning.num('lanePushGapS', 7, 3, 20, 0.5, 'Duck tug-of-war: least seconds between PUSH!! calls'),
    lanePushJitterS: ctx.tuning.num('lanePushJitterS', 3, 0, 10, 0.5, 'Duck tug-of-war: random extra seconds between PUSH!! calls'),
    lanePushS: ctx.tuning.num('lanePushS', 6, 2, 12, 0.5, 'Duck tug-of-war: length of a PUSH!! call (megas only stamp during one)'),
    lanePushFtp: ctx.tuning.num('lanePushFtp', 1.3, 1.05, 1.8, 0.02, 'Duck tug-of-war: power the PUSH!! call asks for, as a multiple of the stage target'),
    balanceCueTol: ctx.tuning.num('balanceCueTol', 8, 3, 20, 1, 'Tightrope: rpm either side of the lean cue that counts as on cue'),
    balanceCueGain: ctx.tuning.num('balanceCueGain', 1, 0, 1.5, 0.05, 'Tightrope: share of the sway and gusts the lean cue counters (1 = all of the visible push)'),
    // Backstage lobby (the Studio Wall before the show): the rider starts the show by pedalling (or A / Start show).
    lobbyStartRpm: ctx.tuning.num('lobbyStartRpm', 50, 20, 90, 1, 'Backstage: cadence that fills the start meter'),
    lobbyStartS: ctx.tuning.num('lobbyStartS', 10, 0.5, 20, 0.5, 'Backstage: seconds of pedalling at the start cadence that begin the show'),
    lobbyFirstStartS: ctx.tuning.num('lobbyFirstStartS', 4, 0.5, 20, 0.5, "Backstage: the same on a rider's first show (a short welcome card, nothing on the wall yet)"),
  };

  const saved = ctx.load<SpinFuSave>() ?? {
    v: 1,
    bestScore: 0,
    bestWaves: 0,
    bestCombo: 0,
    totalKos: 0,
    bossesDefeated: 0,
  };
  const pairingBests: Record<string, number> = { ...(saved.pairingBests ?? {}) };
  const discoveredSecrets = new Set<string>(saved.discoveredSecrets ?? []);
  const pairingsCleared = new Set<string>(saved.pairingsCleared ?? []);
  const caughtSpecies = new Set<string>(saved.caughtSpecies ?? []);
  // Lifetime sets (achievements read their sizes with `max`, so re-adding after a checkpoint/resume never double counts).
  const actsS = new Set<string>(saved.actsS ?? []);
  const actsS2 = new Set<string>(saved.actsS2 ?? []);
  // Acts first S-ranked on this show (carried through live checkpoints): only an S on a later show adds to actsS2.
  const actsSNewRide = new Set<string>(opts?.resume?.actsSNewRide ?? []);
  const bossesBeaten = new Set<string>(saved.bossesBeaten ?? []);

  const calibTuning = () => ({
    ...DEFAULT_CALIB,
    priorLevelPct: tun.priorLevel(),
    alpha: tun.alpha(),
    tauS: tun.calTauS(),
  });
  const k0 = priorK(calibTuning());

  const resume = opts?.resume;
  const director: DirectorState = resume
    ? {
        inWarmup: resume.inWarmup,
        warmupStep: resume.warmupStep,
        actIndex: resume.actIndex,
        actStep: resume.actStep,
        recentIds: [...resume.recentIds],
        recentModes: [],
        playCounts: resume.playCounts ? { ...resume.playCounts } : {},
      }
    : createDirectorState();

  let calK = resume?.calK ?? (saved.calK && saved.calK > 0 ? saved.calK : k0);
  let t = 0;
  let simTick = 0;
  let waveNumber = resume?.waveNumber ?? 0;
  let episodeNumber = resume?.episodeNumber ?? 1;
  let score = resume?.score ?? 0;
  let totalKos = resume?.totalKos ?? 0;
  let totalBonks = resume?.totalBonks ?? 0;
  let wavesCleared = resume?.wavesCleared ?? 0;
  let sRanks = resume?.sRanks ?? 0;
  let bossesDefeated = resume?.bossesDefeated ?? 0;
  let combo = 0;
  let bestCombo = resume?.bestCombo ?? 0;
  // Ride stats for achievements (docs/spinfu/PROMOTION.md §4); carried through live checkpoints.
  let heavyS = resume?.heavyS ?? 0;
  let spinS = resume?.spinS ?? 0;
  let sprintS = resume?.sprintS ?? 0;
  let surgeKos = resume?.surgeKos ?? 0;
  let guardBreaks = resume?.guardBreaks ?? 0;
  let bestEncoreS = resume?.bestEncoreS ?? 0;
  let tugBestFoe = resume?.tugBestFoe ?? 0;
  // Acts started this ride: niche stats only reach the summary when their act was played.
  const playedActs = new Set<string>(resume?.playedActs ?? []);
  // A live swap disposes the old sim first, which already banked this ride's KOs/boss KOs into the save:
  // take them back out of the baseline so the resumed sim doesn't add them twice.
  const baseTotalKos = Math.max(0, (saved.totalKos ?? 0) - (resume?.totalKos ?? 0));
  const baseBossesDefeated = Math.max(0, (saved.bossesDefeated ?? 0) - (resume?.bossesDefeated ?? 0));
  let hype = resume?.hype ?? 45;
  let ratingsPct = resume?.ratingsPct ?? 72;

  let phase: ShowPhase = 'intro';
  let phaseT = 0;
  let phaseDuration = INTRO_DUR_S;
  let waveDuration = 45;
  let waveKos = 0;
  let waveBonks = 0;
  let lastSpurtAnnounced = false;
  let feverWasOn = false;
  let midRushTriggered = false;
  let midRushRemainingS = 0;
  let midRushLabel = '';
  let subPhase: 'main' | 'telegraph' | 'frenzy' = 'main';
  let telegraphRemainingS = 0;
  let countInBeat = 0;
  let megaTargetSpawned = false;
  let goldenSpawnTimer = 8.5;
  let conveyorSpawnCount = 0;
  let cleanStreak = 0;
  let pendingStreakGold = 0;
  let pendingBigCatch = false;
  let surgeReach = 0;

  let currentPairing: WavePairing = ROSTER[0]!;
  let forcedFirstPairing = opts?.pairing && PAIRING_BY_ID[opts.pairing] ? opts.pairing : undefined;
  let pendingWave: { pairing: WavePairing; durationS: number; episodeNumber: number } | null = null;
  let transitionSwapped = true;
  let announcedThisWave = false;
  let sinceLoadingBreakS = resume?.sinceLoadingBreakS ?? 0;

  let currentLevelPct = 14;
  let targetLevelPct = 14;
  let levelSteadyS = 0;
  let lastAppliedLevel = -1;

  let lastCrankRevs = ctx.bike().crankRevs;
  let liveRpm = ctx.bike().raw.cadence || ctx.bike().cadence3s;
  let weaponAngle = 0;
  let weaponRecoil = 0;
  let weaponHeat = 0;
  let weaponDropY = 0;
  let weaponVisible = false;
  let riderDropY = 14;
  let riderLanded = false;
  let landSquash = 1;
  let landSquashVel = 0;
  let faceSplatterS = 0;
  let faceSplatterKind: FaceSplatterKind = 'none';
  let spinSpeedRpm = 0;

  let bonkedS = 0;
  let clingRecoverS = 0;
  let shockwaveT = 0;
  let happyS = 0;
  let exertionState: ExertionState = 'sweet';

  // Continuous Linear Mode state (Conveyor Front-Wheel Sprint, Gator Chomp, Harbor Winch, 4th-Wall Loading!)
  let beltOffset = 0;
  let beltSpeed = 0;
  let conveyorCuts = 0;
  let conveyorCutProgress = 0;
  let conveyorJamPct = 0;
  let jawOpen = 0.25;
  let jawSnapTimer = 0;
  let jawChatter = false;
  let winchProgress = 0.12;
  let winchTension = 0;
  let winchCatchIdx = 0;
  let loadingPct = 0;
  let loadingStatus: string = LOADING_QUIPS[0];
  let loadingStalled = false;
  let loadingPacketAccum = 0;
  let rivalAngle = 0;
  let rivalBonkedS = 0;
  let rivalFlinchS = 0;
  let rivalGuard = 1;
  let rivalSpawnCd = 0;
  let rivalSpawnCount = 0;
  let rivalBlocks = 0;
  let factoryWordCd = 0;
  let laneJams = 0;
  let laneClashWins = 0;
  let laneFront = 0;
  // Rope tug-of-war state (see updateRopeTug).
  let tugPos = 0;
  let tugVel = 0;
  let tugHeave: 0 | 1 | 2 = 0;
  let tugHeaveT = 0;
  let tugHeaveCd = 0;
  let tugSplash: 'rival' | 'rider' | null = null;
  let tugResetS = 0;
  let tugRiderForce = 0;
  let tugRivalForce = 0;
  let tugLosses = 0;
  let tugCreakAccum = 0;
  let tugSlipWordCd = 0;
  // Duck tug-of-war PUSH!! calls (megas only stamp during one).
  let lanePushLeftS = 0;
  let lanePushCd = 0;
  let factoryCharge = 0;
  let factoryPowerAccum = 0;
  let factoryPowerSamples = 0;
  let balanceTilt = 0;
  let balanceHoldS = 0;
  let balanceStack = 1;
  let balanceWobbleCd = 0;
  let balanceEncore = false;
  let balanceBaseS = 45;
  let balanceSweet = 0.48;
  let balanceJitter = 0;
  let balanceJitterTarget = 0;
  let balanceJitterT = 0;
  /** The part of the platter sway a rider can see coming (sine sway + gusts); the lean cue counters it. */
  let balanceVisibleSway = 0;
  let windDir: -1 | 0 | 1 = 0;
  let windTimer = 7.5;
  let windFlip = 1;
  let grooveLocked = false;
  let grooveAnnounced = false;
  let laundryPhase: 'wash' | 'rinse' | 'spin_dry' = 'wash';
  let launchCharge = 0;
  let launchFlight = 0;
  let launchReloadS = 0;
  let launchShotIndex = 0;
  let bossBombTimer = 6.5;
  let climbHeight = 0.08;
  let climbSlipping = false;
  let climbPulleyAccum = 0;
  let climbSlipCueCd = 0;
  let sawdustEmitAccum = 0;
  let paperShedAccum = 0;
  let facePeltAccum = 0;
  let dustTrailAccum = 0;
  let beatRecordThisWave = false;
  interface WinchCatchDef {
    id: string;
    label: string;
    tier: 'common' | 'uncommon' | 'rare';
    weight: number;
    pullMass: number;
    rotY: number;
    scale: number;
    debrisKind: DebrisKind;
    debrisColors: readonly string[];
  }
  const WINCH_CATCH_CATALOG: readonly WinchCatchDef[] = [
    // Common (~56% total)
    { id: 'giant_boot', label: 'GIANT BOOT', tier: 'common', weight: 10, pullMass: 0.92, rotY: Math.PI * 0.3, scale: 1.05, debrisKind: 'kelp', debrisColors: ['#2d8a4e', '#46b566'] },
    { id: 'bluefin_tuna', label: 'BLUEFIN TUNA', tier: 'common', weight: 12, pullMass: 1.0, rotY: Math.PI * 0.5, scale: 1.12, debrisKind: 'water_drop', debrisColors: ['#38e8ff', '#ffffff', '#1e78d4'] },
    { id: 'king_crab', label: 'GRUMPY KING CRAB', tier: 'common', weight: 11, pullMass: 0.96, rotY: 0.15, scale: 1.08, debrisKind: 'bubble', debrisColors: ['#ff4242', '#ffd836', '#ffffff'] },
    { id: 'ship_anchor', label: 'SHIP ANCHOR', tier: 'common', weight: 10, pullMass: 1.15, rotY: 0.25, scale: 1.08, debrisKind: 'sparkle', debrisColors: ['#cfd8e6', '#7ceeff'] },
    { id: 'shopping_cart', label: 'SHOPPING CART', tier: 'common', weight: 9, pullMass: 1.04, rotY: 0.35, scale: 1.05, debrisKind: 'kelp', debrisColors: ['#2d8a4e', '#e8f2ff'] },
    { id: 'barnacle_tire', label: 'BARNACLE TIRE', tier: 'common', weight: 9, pullMass: 0.94, rotY: 0.3, scale: 1.05, debrisKind: 'bubble', debrisColors: ['#ff6b2b', '#7ceeff'] },
    // Uncommon & Spin-Fu Universe Crossovers (~36% total)
    { id: 'treasure_chest', label: 'TREASURE CHEST', tier: 'uncommon', weight: 7, pullMass: 1.12, rotY: 0.22, scale: 1.16, debrisKind: 'coin', debrisColors: ['#ffd836', '#fff599', '#ff1f4b'] },
    { id: 'grand_piano', label: 'GRAND PIANO', tier: 'uncommon', weight: 5, pullMass: 1.22, rotY: 0.28, scale: 1.12, debrisKind: 'star', debrisColors: ['#ffffff', '#ffd836'] },
    { id: 'soggy_vending', label: 'SUNKEN VENDING', tier: 'uncommon', weight: 6, pullMass: 1.18, rotY: 0.24, scale: 1.12, debrisKind: 'can', debrisColors: ['#ff2e55', '#29b6ff', '#4ce85c', '#ffd836'] },
    { id: 'scuba_duck', label: 'SCUBA DUCK', tier: 'uncommon', weight: 6, pullMass: 0.98, rotY: 0.32, scale: 1.15, debrisKind: 'bubble', debrisColors: ['#ffd836', '#00f0ff', '#ffffff'] },
    { id: 'frozen_salmon', label: 'MEGA SALMON', tier: 'uncommon', weight: 6, pullMass: 1.08, rotY: Math.PI * 0.5, scale: 1.18, debrisKind: 'shard', debrisColors: ['#b8f2ff', '#4bc6ff', '#ffffff'] },
    { id: 'piranha_barrel', label: 'PIRANHA BARREL', tier: 'uncommon', weight: 5, pullMass: 1.12, rotY: 0.2, scale: 1.1, debrisKind: 'fish_bone', debrisColors: ['#ffffff', '#ff3b5c', '#38e8ff'] },
    { id: 'sunken_clock', label: 'SUNKEN ALARM', tier: 'uncommon', weight: 5, pullMass: 1.05, rotY: 0.22, scale: 1.12, debrisKind: 'bell', debrisColors: ['#ffd836', '#ff2e44'] },
    { id: 'tax_cabinet', label: 'TAX CABINET', tier: 'uncommon', weight: 5, pullMass: 1.16, rotY: 0.25, scale: 1.12, debrisKind: 'paper_sheet', debrisColors: ['#ffffff', '#fffbe6', '#ffe8ec'] },
    // Rare / Legendary (~1.9% total, ~1% each: about one ride in nine lands a given rare; tuned 2026-12-13)
    { id: 'mystery_ufo', label: 'MYSTERY UFO', tier: 'rare', weight: 1.0, pullMass: 1.24, rotY: 0.25, scale: 1.22, debrisKind: 'star', debrisColors: ['#66ff33', '#00f0ff', '#ffd836'] },
    { id: 'yellow_sub', label: 'YELLOW SUBMARINE', tier: 'rare', weight: 1.0, pullMass: 1.22, rotY: Math.PI * 0.5, scale: 1.2, debrisKind: 'bubble', debrisColors: ['#ffd836', '#ff3b5c', '#00f0ff'] },
  ];
  let currentWinchVariant = 0;
  let lastWinchVariant = -1;
  let forcedFirstWinchCatch = opts?.winchCatch;

  function activeCadenceBand(): { cueRpm: number; rpmMin: number; rpmMax?: number } {
    const p = currentPairing;
    if (p.structure === 'double_time' && (subPhase === 'telegraph' || subPhase === 'frenzy')) {
      // Lift upper cap IMMEDIATELY on telegraph so speeding up early is never penalized!
      return {
        cueRpm: p.sprintCueRpm ?? Math.round(p.cueRpm * 1.18),
        rpmMin: p.sprintRpmMin ?? Math.round(p.rpmMin * 1.18),
        rpmMax: undefined,
      };
    }
    return { cueRpm: p.cueRpm, rpmMin: p.rpmMin, rpmMax: p.rpmMax };
  }

  // ---------------------------------------------------------------- On-cue meter (PROMOTION.md §3.1)
  // Each tick of a wave's active part judges whether the rider is riding the cue: cadence band and power by class.
  // ERG-only trainers hold the watts, so there the meter judges cadence alone.
  type CueRule = 'easy' | 'band' | 'spin' | 'heavy' | 'sprint';
  interface CueSpec {
    rule: CueRule;
    lo?: number;
    hi?: number;
    cueRpm: number;
    powerMin?: number;
    powerMax?: number;
    erg: boolean;
  }
  function ergOnlyTrainer(): boolean {
    const caps = ctx.trainerCapabilities?.();
    return Boolean(caps && caps.resistance === false && caps.erg === true);
  }
  /** The rider's live difficulty. The mixer scales our resistance level (and ERG watts) by it, so watts are judged at /d. */
  function difficulty(): number {
    const d = ctx.resistance.difficulty?.() ?? ctx.profile.settings?.difficulty ?? 1;
    return Number.isFinite(d) && d > 0 ? Math.max(0.5, Math.min(1.5, d)) : 1;
  }
  /** Power as a share of FTP at difficulty 1: what every target, cue and calibration in this game compares against. */
  function effortFtp(bike: { ftpFraction: number }): number {
    return bike.ftpFraction / difficulty();
  }
  function waveTargetFtpNow(): number {
    return Math.max(0.35, currentPairing.targetFtp * tun.intensityScale());
  }
  function cueRule(): CueRule {
    switch (currentPairing.weightClass) {
      case 'feather': return 'easy';
      case 'cruise': return 'band';
      case 'swarm': return 'spin';
      case 'heavy': return 'heavy';
      case 'sprint': return 'sprint';
      // Boss sub-phases: a capped band is a grind (heavy rules), an open-ended one a sprint.
      default: return activeCadenceBand().rpmMax !== undefined ? 'heavy' : 'sprint';
    }
  }
  /**
   * A cue call: a moment where the cue asks for a surge (PROMOTION.md §5, tuned 2026-12-13). Grade/resistance riders
   * answer with power (`ftpMult` × target), ERG-only riders with cadence (`rpm`). Judged calls (HEAVE!, PUSH!!) are
   * part of the on-cue spec; an optional one (SURGE! for a Golden Surge Runner) only lifts the band so answering it
   * never reads as off cue.
   */
  interface CueCall {
    word: string;
    ftpMult: number;
    rpm: number;
    rpmLo: number;
    /** ERG-only cap while the call is live (absent = open-ended). */
    rpmHi?: number;
    judged: boolean;
  }
  /** A Golden Surge Runner is orbiting out on the rim (its SURGE! call is live until it starts to flee). */
  function surgeCallLive(): boolean {
    return enemies.some((e) => e.isGolden && e.orbitLife > 1.1 && e.state === 'approach');
  }
  function cueCall(): CueCall | null {
    if (phase !== 'wave' || subPhase === 'telegraph') return null;
    const p = currentPairing;
    if (p.mode === 'tug') {
      if (tugResetS > 0 || tugHeave === 0) return null;
      const rpm = p.cueRpm + Math.round(tun.tugAnswerRpm());
      return { word: 'HEAVE!', ftpMult: tun.tugAnswerFtp(), rpm, rpmLo: rpm - 4, rpmHi: rpm + 6, judged: true };
    }
    if (p.id === 'duck_lanewar') {
      if (lanePushLeftS <= 0) return null;
      const rpm = p.sprintCueRpm ?? p.cueRpm + 14;
      return { word: 'PUSH!!', ftpMult: tun.lanePushFtp(), rpm, rpmLo: p.sprintRpmMin ?? rpm - 6, judged: true };
    }
    if (p.mode === 'orbit' && surgeCallLive()) {
      const delta = Math.max(6, tun.surgeRpmDelta());
      const rpm = activeCadenceBand().cueRpm + delta + 2;
      return { word: 'SURGE!', ftpMult: Math.max(1.1, tun.surgeFtpMult()) + 0.04, rpm, rpmLo: rpm - 4, judged: false };
    }
    return null;
  }
  /** Tightrope lean cue: the cadence that counters the visible sway and gusts (tilt = (rpm - cue) / 22 + sway). */
  function balanceLeanRpm(): number {
    const band = activeCadenceBand();
    const lean = band.cueRpm - 22 * balanceVisibleSway * tun.balanceCueGain();
    return Math.round(Math.max(band.rpmMin - 16, Math.min((band.rpmMax ?? band.cueRpm + 20) + 16, lean)));
  }
  function cueSpec(): CueSpec {
    const base = baseCueSpec();
    const call = cueCall();
    if (call) {
      if (base.erg) {
        if (call.judged) return { ...base, lo: call.rpmLo, hi: call.rpmHi, cueRpm: call.rpm };
        // Optional surge: lift the cap so answering it never reads as spinning out.
        return { ...base, ...(base.hi !== undefined ? { hi: Math.max(base.hi, call.rpm + 8) } : {}), cueRpm: base.cueRpm };
      }
      if (call.judged) return { ...base, powerMin: waveTargetFtpNow() * call.ftpMult * tun.cueHeavyFrac() };
      return base;
    }
    if (currentPairing.mode === 'balance' && phase === 'wave') {
      // Lean against the sway: the cue moves with the gusts so a rider who reads them can keep the platter level.
      const lean = balanceLeanRpm();
      const tol = Math.round(tun.balanceCueTol());
      return { ...base, lo: lean - tol, hi: lean + tol, cueRpm: lean };
    }
    return base;
  }
  /** Judge key: what counts as a cue change (grace). Moving cues (the tightrope lean) key on the gust, not the rpm. */
  function cueKeyOf(spec: CueSpec): string {
    const call = cueCall();
    if (currentPairing.mode === 'balance') return `bal|${windDir}|${balanceEncore ? 1 : 0}`;
    return `${spec.rule}|${call?.judged ? call.word : ''}|${spec.lo ?? ''}|${spec.hi ?? ''}|${spec.powerMin?.toFixed(3) ?? ''}|${spec.powerMax?.toFixed(3) ?? ''}`;
  }
  function baseCueSpec(): CueSpec {
    const band = activeCadenceBand();
    const rule = cueRule();
    const target = waveTargetFtpNow();
    if (ergOnlyTrainer()) {
      if (rule === 'spin') return { rule, lo: band.rpmMin, cueRpm: band.cueRpm, erg: true };
      if (rule === 'sprint') {
        // A rhythm-capped act (e.g. Gator Act 1) keeps the raised floor under its ceiling.
        const cap = band.rpmMax;
        const lo = Math.min(Math.max(band.rpmMin, Math.round(tun.sprintCueRpm())), cap !== undefined ? cap - 4 : Infinity);
        const cueRpm = cap !== undefined ? Math.min(Math.max(band.cueRpm, lo + 2), cap - 1) : Math.max(band.cueRpm, lo + 5);
        return { rule, lo, cueRpm, erg: true };
      }
      return { rule, lo: band.rpmMin, hi: band.rpmMax, cueRpm: band.cueRpm, erg: true };
    }
    switch (rule) {
      case 'easy':
        return { rule, lo: band.rpmMin, hi: band.rpmMax, cueRpm: band.cueRpm, powerMax: target * tun.cueEasyCap(), erg: false };
      case 'band':
        return { rule, lo: band.rpmMin, hi: band.rpmMax, cueRpm: band.cueRpm, powerMin: target * tun.cuePowerFrac(), erg: false };
      case 'spin':
        return { rule, lo: band.rpmMin, cueRpm: band.cueRpm, powerMin: target * tun.cuePowerFrac(), erg: false };
      case 'heavy':
        return { rule, hi: band.rpmMax, cueRpm: band.cueRpm, powerMin: target * tun.cueHeavyFrac(), erg: false };
      case 'sprint':
        return { rule, lo: band.rpmMin, cueRpm: band.cueRpm, powerMin: target * tun.cueHeavyFrac(), erg: false };
    }
  }
  function cueFixFor(spec: CueSpec, rpm: number, ftp: number): CueFix {
    if (spec.lo !== undefined && rpm < spec.lo) return 'spin_up';
    if (spec.hi !== undefined && rpm > spec.hi) return spec.rule === 'heavy' ? 'grind' : 'slow_down';
    if (spec.powerMin !== undefined && ftp < spec.powerMin) return 'push';
    if (spec.powerMax !== undefined && ftp > spec.powerMax) return 'ease_off';
    return 'none';
  }
  /** Boss effort multiplier: power / target (ERG-only: cadence / cue), clamped. */
  function bossEffort(rpm: number, ftp: number): number {
    const raw = ergOnlyTrainer() ? rpm / Math.max(1, activeCadenceBand().cueRpm) : ftp / waveTargetFtpNow();
    const eff = Math.pow(Math.max(0, Number.isFinite(raw) ? raw : 0), tun.bossEffortPow());
    return Math.max(tun.bossEffortMin(), Math.min(tun.bossEffortMax(), eff));
  }
  function bossEffortMean(): number {
    return bossEffortT > 0 ? bossEffortSum / bossEffortT : tun.bossEffortMin();
  }
  let cueRpmLive = 0;
  let cueKey = '';
  let cueBaseKey = '';
  let cueGraceLeftS = 0;
  let cueOnS = 0;
  let cueJudgedS = 0;
  let cueOffStreakS = 0;
  let cueComboBroken = false;
  let cueStateNow: CueState['state'] = 'grace';
  let cueFixNow: CueFix = 'none';
  let cueActive = false;
  /** The spec this tick's fix was judged against: the snapshot shows it so the dial and the sticker always agree. */
  let cueSpecJudged: CueSpec | null = null;
  let cueCallJudged: CueCall | null = null;
  // Mean effort over boss-wave active time (non-orbit bosses fall to cuts × effort).
  let bossEffortSum = 0;
  let bossEffortT = 0;
  let cueSum = resume?.cueSum ?? 0;
  let cueWaves = resume?.cueWaves ?? 0;
  function waveCuePct(): number {
    return cueJudgedS > 0 ? Math.max(0, Math.min(1, cueOnS / cueJudgedS)) : 1;
  }
  function resetWaveCue(): void {
    cueKey = '';
    cueBaseKey = '';
    cueGraceLeftS = 0;
    cueOnS = 0;
    cueJudgedS = 0;
    cueOffStreakS = 0;
    cueComboBroken = false;
    cueStateNow = 'grace';
    cueFixNow = 'none';
    cueActive = false;
    cueSpecJudged = null;
    cueCallJudged = null;
    bossEffortSum = 0;
    bossEffortT = 0;
  }
  function judgeCue(dt: Seconds, ftp: number): void {
    cueActive = true;
    const spec = cueSpec();
    cueSpecJudged = spec;
    cueCallJudged = cueCall();
    const base = baseCueSpec();
    const baseKey = `${base.rule}|${base.lo ?? ''}|${base.hi ?? ''}|${base.powerMin?.toFixed(3) ?? ''}|${base.powerMax?.toFixed(3) ?? ''}`;
    const key = cueKeyOf(spec);
    if (baseKey !== cueBaseKey) {
      // The wave's own cue changed (wave start, tempo shift): full grace.
      cueBaseKey = baseKey;
      cueKey = key;
      cueGraceLeftS = tun.cueGraceS();
      cueOffStreakS = 0;
    } else if (key !== cueKey) {
      // A call started or ended (HEAVE!, PUSH!!, a gust): a short reaction window.
      cueKey = key;
      cueGraceLeftS = Math.max(cueGraceLeftS, tun.cueCallGraceS());
      cueOffStreakS = 0;
    }
    const fix = cueFixFor(spec, cueRpmLive, ftp);
    cueFixNow = fix;
    if (currentPairing.weightClass === 'boss') {
      bossEffortSum += bossEffort(cueRpmLive, ftp) * dt;
      bossEffortT += dt;
    }
    if (cueGraceLeftS > 0) {
      cueGraceLeftS = Math.max(0, cueGraceLeftS - dt);
      cueStateNow = 'grace';
      return;
    }
    cueJudgedS += dt;
    if (fix === 'none') {
      cueOnS += dt;
      cueOffStreakS = 0;
      cueComboBroken = false;
      cueStateNow = 'on';
      return;
    }
    const prevStreak = cueOffStreakS;
    cueOffStreakS += dt;
    const dropout = tun.cueDropoutS();
    if (cueOffStreakS < dropout) {
      // A short blip (BLE dropout, a missed packet) still counts as on cue.
      cueOnS += dt;
      cueStateNow = 'grace';
      return;
    }
    // The blip turned into real off-cue riding: take back the time it was given.
    if (prevStreak < dropout) cueOnS = Math.max(0, cueOnS - prevStreak);
    cueStateNow = 'off';
    if (cueOffStreakS > tun.comboOffCueS()) {
      // Off cue too long: the combo breaks (like a bonk) and can't rebuild until the rider is back on cue.
      if (!cueComboBroken && combo > 0) pushCrowd('oof', 2.0);
      cueComboBroken = true;
      combo = 0;
    }
  }

  let turntableAngle = 0;
  let turntableStart = 0;
  let turntableTarget = 0;
  let curtainClose = 0;
  let propPop = 1;
  let cameraShake = 0;
  let cameraZoomPunch = 0;
  let hitstopS = 0;
  let impactFrameS = 0;
  let impactFrameColor = '#fff7cc';
  let lastRankStamp: SpinFuSnapshot['banner']['stamp'] | undefined;

  function triggerImpactFrame(durS: number, color: string): void {
    impactFrameS = Math.max(impactFrameS, durS);
    impactFrameColor = color;
  }

  let nextEntityId = 1;
  let nextDebrisId = 1;
  let nextImpactId = 1;
  let nextMessId = 1;
  let nextClusterId = 1;
  const clusters = new Map<number, { total: number; alive: number; passes: number; lastPassTick: number }>();

  let enemies: EnemyState[] = [];
  let debris: DebrisState[] = [];
  let impacts: ImpactEvent[] = [];
  let mess: FloorMessItem[] = [];
  let spawnTimer = 0.5;
  let congaAngle = 0;
  let bossSpawned = false;
  let bossDefeatedThisWave = false;

  let cueSeq = 0;
  const audioCues: AudioCue[] = [];
  let crowdCooldownS = 0;
  let saveTimerS = 0;

  ctx.resistance.useVirtualGears(false);

  function pushCue(kind: AudioCueKind, extra: Partial<Omit<AudioCue, 'seq' | 'kind'>> = {}): void {
    audioCues.push({ seq: ++cueSeq, kind, ...extra });
    if (audioCues.length > MAX_AUDIO_CUES) audioCues.shift();
  }

  function pushCrowd(crowd: CrowdReaction, minCooldown = 2.0): void {
    if (crowdCooldownS > 0) return;
    crowdCooldownS = minCooldown;
    pushCue('crowd', { crowd });
  }

  const CONVEYOR_Z = 1.45;

  function spawnFloorMess(x: number, z: number, color: string, radiusScale = 1): void {
    if (Math.hypot(x, z) > 10.6) return;
    if (mess.length >= MAX_MESS) mess.shift();
    mess.push({
      id: nextMessId++,
      kind: messKindFor(currentPairing),
      x: x + (ctx.rng() - 0.5) * 0.7,
      z: z + (ctx.rng() - 0.5) * 0.7,
      r: (0.42 + ctx.rng() * 0.44) * radiusScale,
      rot: ctx.rng() * TWO_PI,
      color,
    });
  }

  function spawnImpact(
    x: number,
    y: number,
    z: number,
    style: ImpactStyle,
    color: string,
    opts: { word?: string; accent?: string; ringRadius?: number; size?: number; maxLife?: number } = {},
  ): void {
    // Prevent overlapping crash bangs from stacking into visual clutter (max 1 active non-word crash)
    if (style === 'crash' && !opts.word) {
      const crowded = impacts.some((im) => im.style === 'crash' && !im.word && im.life < 0.24);
      if (crowded) return;
    }
    if (impacts.length >= MAX_IMPACTS) impacts.shift();
    impacts.push({
      id: nextImpactId++,
      x,
      y,
      z,
      style,
      word: opts.word,
      color,
      accent: opts.accent ?? '#fff566',
      life: 0,
      maxLife: opts.maxLife ?? (opts.word ? 0.68 : style === 'crash' ? 0.3 : 0.4),
      ringRadius: opts.ringRadius ?? 1.4,
      size: opts.size ?? (opts.word ? 1.2 : style === 'crash' ? 0.72 : 0.9),
      seed: ctx.rng(),
    });
  }

  function spawnDebrisBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    kind: DebrisKind,
    colors: readonly string[],
    speed = 5.5,
    sizeScale = 1,
    dirBias?: { vx: number; vz: number },
  ): void {
    for (let i = 0; i < count; i++) {
      if (debris.length >= MAX_DEBRIS) debris.shift();
      const ang = ctx.rng() * TWO_PI;
      const spd = speed * (0.45 + ctx.rng() * 0.9);
      debris.push({
        id: nextDebrisId++,
        kind,
        x,
        y,
        z,
        vx: Math.cos(ang) * spd + (dirBias?.vx ?? 0),
        vy: 3.4 + ctx.rng() * 5.6,
        vz: Math.sin(ang) * spd + (dirBias?.vz ?? 0),
        rot: ctx.rng() * TWO_PI,
        rotV: (ctx.rng() - 0.5) * 16,
        size: (0.2 + ctx.rng() * 0.24) * sizeScale,
        color: colors[Math.floor(ctx.rng() * colors.length) % colors.length]!,
        life: 0,
        maxLife: 0.75 + ctx.rng() * 0.7,
      });
    }
  }

  function computeWaveTargetLevel(p: WavePairing): number {
    const tFtp = Math.max(0.35, Math.min(1.45, p.targetFtp * tun.intensityScale()));
    return levelForWave(tFtp, p.cueRpm, p.weightClass, calK, calibTuning());
  }

  function applyTrainerCommand(levelPct: number, p: WavePairing): void {
    const caps = ctx.trainerCapabilities?.();
    const useErgFallback = caps && caps.resistance === false && caps.erg === true;
    if (useErgFallback) {
      const ftpF = Math.max(0.4, Math.min(1.45, p.targetFtp * tun.intensityScale()));
      ctx.resistance.set({ id: 'spinfu', mode: 'erg', ftpFraction: +ftpF.toFixed(3) });
    } else {
      const rounded = Math.round(levelPct * 2) / 2;
      if (Math.abs(rounded - lastAppliedLevel) >= 0.5 || lastAppliedLevel < 0) {
        lastAppliedLevel = rounded;
        ctx.resistance.set({ id: 'spinfu', mode: 'resistance', levelPct: rounded });
      }
    }
  }

  function seedConveyorLine(): void {
    // Pre-populate the left conveyor belt so logs/stacks/cheese are immediately visible (earned gold comes from clean streaks!)
    const def = currentPairing.enemy;
    const spacing = 2.75;
    conveyorSpawnCount = 0;
    for (let i = 0; i < 4; i++) {
      conveyorSpawnCount++;
      enemies.push({
        id: nextEntityId++,
        kind: def.id,
        variant: Math.floor(ctx.rng() * Math.max(1, def.variants)),
        x: -2.0 - i * spacing,
        z: CONVEYOR_Z,
        y: 0.52,
        r: def.radius,
        hp: def.hp,
        maxHp: def.hp,
        facing: 0,
        wobble: ctx.rng() * TWO_PI,
        state: 'approach',
        deathMode: def.deathMode,
        moveStyle: 'march',
        isGolden: false,
        orbitAngle: 0,
        orbitLife: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        spinV: 0,
        rotY: Math.PI / 2,
        rotX: 0,
        scale: 0.94 + ctx.rng() * 0.14,
        squash: 1,
        blush: 0,
        hitFlash: 0,
        hitCooldown: 0,
        armorStage: 1,
        scrubbed: false,
        knockLife: 0,
        clingAngle: 0,
        isBoss: false,
        clusterId: 0,
      });
    }
  }

  function seedChompLine(): void {
    const def = currentPairing.enemy;
    conveyorSpawnCount = 0;
    for (let i = 0; i < 4; i++) {
      conveyorSpawnCount++;
      enemies.push({
        id: nextEntityId++,
        kind: 'piranhas',
        variant: i % Math.max(1, def.variants),
        x: -3.2 - i * 2.9,
        z: CONVEYOR_Z,
        y: 0.55,
        r: def.radius,
        hp: 1,
        maxHp: 1,
        facing: 0,
        wobble: ctx.rng() * TWO_PI,
        state: 'approach',
        deathMode: 'pop',
        moveStyle: 'hop',
        isGolden: false,
        orbitAngle: 0,
        orbitLife: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        spinV: 0,
        rotY: Math.PI / 2,
        rotX: 0,
        scale: 0.95 + ctx.rng() * 0.16,
        squash: 1,
        blush: 0,
        hitFlash: 0,
        hitCooldown: 0,
        armorStage: 1,
        scrubbed: false,
        knockLife: 0,
        clingAngle: 0,
        isBoss: false,
        clusterId: 0,
      });
    }
  }

  function pickWinchCatchIndex(isBigOne = false): number {
    if (forcedFirstWinchCatch) {
      const idx = WINCH_CATCH_CATALOG.findIndex((c) => c.id === forcedFirstWinchCatch);
      forcedFirstWinchCatch = undefined;
      if (idx >= 0) return idx;
    }
    if (isBigOne) {
      // Pick an oversized uncommon showpiece (Treasure Chest, Grand Piano, Sunken Vending, etc.) so Rare UFO/Sub stay genuinely rare!
      const showpieces = WINCH_CATCH_CATALOG.map((c, idx) => ({ c, idx })).filter(
        ({ c, idx }) => idx !== lastWinchVariant && c.tier === 'uncommon',
      );
      if (showpieces.length > 0) {
        return showpieces[Math.floor(ctx.rng() * showpieces.length) % showpieces.length]!.idx;
      }
    }
    let totalW = 0;
    const weights: number[] = [];
    for (let i = 0; i < WINCH_CATCH_CATALOG.length; i++) {
      const c = WINCH_CATCH_CATALOG[i]!;
      const w = i === lastWinchVariant ? c.weight * 0.05 : c.weight;
      weights.push(w);
      totalW += w;
    }
    let r = ctx.rng() * totalW;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return i;
    }
    return 0;
  }

  function spawnWinchCatch(isBigOne = false): void {
    const variant = pickWinchCatchIndex(isBigOne);
    currentWinchVariant = variant;
    lastWinchVariant = variant;
    const def = WINCH_CATCH_CATALOG[variant]!;
    const isRare = def.tier === 'rare';
    const gold = isBigOne || isRare;
    winchProgress = 0.14;
    enemies.push({
      id: nextEntityId++,
      kind: 'sea_catch',
      variant,
      x: -8.2,
      z: CONVEYOR_Z,
      y: 0.32,
      r: 1.15,
      hp: 1,
      maxHp: 1,
      facing: 0,
      wobble: ctx.rng() * TWO_PI,
      state: 'approach',
      deathMode: 'launch',
      moveStyle: 'march',
      isGolden: gold,
      orbitAngle: 0,
      orbitLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinV: 0,
      rotY: def.rotY,
      rotX: 0,
      scale: isBigOne ? def.scale * 1.16 : def.scale,
      squash: 1,
      blush: 0,
      hitFlash: 0,
      hitCooldown: 0,
      armorStage: 1,
      scrubbed: false,
      knockLife: 0,
      clingAngle: 0,
      isBoss: false,
      clusterId: 0,
    });
  }

  function checkLinearRecordMilestone(x: number, y: number, z: number): void {
    const prevBest = pairingBests[currentPairing.id] ?? 0;
    if (!beatRecordThisWave && prevBest > 0 && conveyorCuts > prevBest) {
      beatRecordThisWave = true;
      triggerImpactFrame(0.055, '#ffd836');
      cameraZoomPunch = Math.max(cameraZoomPunch, 0.55);
      spawnImpact(x, y + 0.6, z, 'sparkle', '#38f2ff', {
        word: 'NEW RECORD!!',
        accent: '#fff566',
        ringRadius: 2.6,
        size: 1.28,
      });
      spawnDebrisBurst(x, y + 0.4, z, 12, 'star', ['#38f2ff', '#ffd836', '#ffffff'], 6.8, 1.2);
      pushCue('golden', { combo, rpm: Math.round(spinSpeedRpm) });
      pushCue('announce', { text: 'NEW RECORD!', intensity: 0.95 });
      pushCrowd('cheer', 1.0);
    }
  }

  function applyWaveState(pick: { pairing: WavePairing; durationS: number; episodeNumber: number }): void {
    currentPairing = pick.pairing;
    waveNumber++;
    episodeNumber = pick.episodeNumber;
    waveDuration = pick.durationS;
    waveKos = 0;
    waveBonks = 0;
    conveyorCuts = 0;
    conveyorCutProgress = 0;
    conveyorJamPct = 0;
    jawOpen = 0.25;
    jawSnapTimer = 0;
    jawChatter = false;
    winchProgress = 0.14;
    winchTension = 0;
    winchCatchIdx = 0;
    loadingPct = 0;
    loadingStatus = LOADING_QUIPS[0];
    loadingStalled = false;
    loadingPacketAccum = 0;
    rivalAngle = 0;
    rivalBonkedS = 0;
    rivalFlinchS = 0;
    rivalGuard = 1;
    rivalSpawnCd = 1.2;
    rivalSpawnCount = 0;
    rivalBlocks = 0;
    factoryWordCd = 0;
    laneJams = 0;
    laneClashWins = 0;
    laneFront = 0;
    tugPos = 0;
    tugVel = 0;
    tugHeave = 0;
    tugHeaveT = 0;
    tugHeaveCd = 6;
    tugSplash = null;
    tugResetS = 0;
    tugRiderForce = 0;
    tugRivalForce = 0;
    tugLosses = 0;
    tugCreakAccum = 0;
    tugSlipWordCd = 0;
    lanePushLeftS = 0;
    lanePushCd = 6.5;
    factoryCharge = 0;
    factoryPowerAccum = 0;
    factoryPowerSamples = 0;
    balanceTilt = 0;
    balanceHoldS = 0;
    balanceStack = 1;
    balanceWobbleCd = 0;
    balanceEncore = false;
    balanceBaseS = pick.durationS;
    balanceSweet = 0.48;
    balanceJitter = 0;
    balanceJitterTarget = 0;
    balanceJitterT = 0;
    balanceVisibleSway = 0;
    windDir = 0;
    windTimer = 8.0;
    windFlip = 1;
    grooveLocked = false;
    grooveAnnounced = false;
    laundryPhase = 'wash';
    launchCharge = 0;
    launchFlight = 0;
    launchReloadS = 0;
    launchShotIndex = 0;
    bossBombTimer = 4.2;
    climbHeight = 0.08;
    climbSlipping = false;
    climbPulleyAccum = 0;
    climbSlipCueCd = 0;
    beltSpeed = 0;
    beatRecordThisWave = false;
    lastSpurtAnnounced = false;
    midRushTriggered = false;
    midRushRemainingS = 0;
    midRushLabel = '';
    subPhase = 'main';
    telegraphRemainingS = 0;
    countInBeat = 0;
    megaTargetSpawned = false;
    // First SURGE! call lands anywhere from 8 s in to one full gap, so short acts don't all get one.
    goldenSpawnTimer = 8 + ctx.rng() * Math.max(0, tun.surgeRunnerGapS() - 8);
    cleanStreak = 0;
    pendingStreakGold = 0;
    pendingBigCatch = false;
    surgeReach = 0;
    bossSpawned = false;
    bossDefeatedThisWave = false;
    resetWaveCue();
    spawnTimer = 0.45;
    congaAngle = ctx.rng() * TWO_PI;
    enemies = [];
    mess = [];
    clusters.clear();
    lastRankStamp = undefined;
    weaponDropY = 0;
    weaponVisible = false;
    riderDropY = 14;
    riderLanded = false;
    landSquash = 1;
    landSquashVel = 0;
    faceSplatterS = 0;
    faceSplatterKind = 'none';
    paperShedAccum = 0;
    facePeltAccum = 0;
    dustTrailAccum = 0;

    if (currentPairing.mode === 'conveyor') {
      seedConveyorLine();
    } else if (currentPairing.mode === 'chomp') {
      seedChompLine();
    } else if (currentPairing.mode === 'winch') {
      spawnWinchCatch(false);
    } else if (currentPairing.mode === 'launcher') {
      seedLauncherPins();
    } else if (currentPairing.mode === 'climb') {
      spawnClimbPiano();
    }

    targetLevelPct = computeWaveTargetLevel(currentPairing);
    playedActs.add(currentPairing.id);
    ctx.emit({
      type: 'wave-start',
      data: {
        wave: waveNumber,
        pairing: currentPairing.id,
        mode: currentPairing.mode,
        weightClass: currentPairing.weightClass,
        durationS: waveDuration,
      },
    });
  }

  function startNewWave(isFirst: boolean): void {
    const pick = pickNextWave(director, ctx.rng, tun.durationScale(), forcedFirstPairing);
    forcedFirstPairing = undefined;

    announcedThisWave = false;
    if (isFirst) {
      pendingWave = null;
      transitionSwapped = true;
      applyWaveState(pick);
      currentLevelPct = targetLevelPct;
      phase = 'intro';
      phaseT = 0;
      phaseDuration = INTRO_DUR_S;
      curtainClose = 1;
      propPop = 0.25;
      applyTrainerCommand(currentLevelPct, currentPairing);
    } else {
      // Keep the outgoing stage visible until curtains sweep 100% shut, then swap behind closed curtains!
      pendingWave = pick;
      transitionSwapped = false;
      lastRankStamp = undefined;
      phase = 'transition';
      phaseT = 0;
      phaseDuration = TRANSITION_DUR_S;
      curtainClose = 0;
      turntableStart = turntableAngle;
      const useTurntableSpin = currentPairing.mode === 'orbit' || pick.pairing.mode === 'orbit';
      turntableTarget = useTurntableSpin ? turntableAngle + Math.PI : turntableAngle;
      pushCue('curtain');
    }
  }

  function persistSave(): void {
    const next: SpinFuSave = {
      v: 1,
      bestScore: Math.max(saved.bestScore ?? 0, Math.round(score)),
      bestWaves: Math.max(saved.bestWaves ?? 0, wavesCleared),
      bestCombo: Math.max(saved.bestCombo ?? 0, bestCombo),
      totalKos: baseTotalKos + totalKos,
      bossesDefeated: baseBossesDefeated + bossesDefeated,
      calK: +calK.toFixed(5),
      pairingBests: { ...pairingBests },
      discoveredSecrets: [...discoveredSecrets],
      pairingsCleared: [...pairingsCleared],
      caughtSpecies: [...caughtSpecies],
      actsS: [...actsS],
      actsS2: [...actsS2],
      bossesBeaten: [...bossesBeaten],
    };
    ctx.save(next);
  }

  function spawnEnemyAt(
    angle: number,
    radiusOffset = 0,
    isBossMinion = false,
    clusterId = 0,
    isGolden = false,
  ): void {
    if (enemies.length >= MAX_ENEMIES) return;
    const def = currentPairing.enemy;
    const isBoss = Boolean(def.isBoss) && !isBossMinion && !isGolden;
    // Golden Surge Runners always glide in visibly from the outer arena rim (never popping inside weapon reach!)
    const rSpawn = ARENA_SPAWN_R + radiusOffset;
    const variant = Math.floor(ctx.rng() * Math.max(1, def.variants));
    const hp = isBoss
      ? Math.round(def.hp * tun.bossHpScale() * (1 + Math.min(0.4, (episodeNumber - 1) * 0.1)))
      : isBossMinion || isGolden
        ? 1
        : def.hp;
    const kind = isBossMinion
      ? (currentPairing.enemy.id === 'duckzilla' ? 'ducks' : 'clocks')
      : def.id;

    if (clusterId > 0) {
      const c = clusters.get(clusterId);
      if (c) {
        c.total++;
        c.alive++;
      } else {
        clusters.set(clusterId, { total: 1, alive: 1, passes: 0, lastPassTick: -999 });
      }
    }

    const sx = Math.cos(angle) * rSpawn;
    const sz = Math.sin(angle) * rSpawn;
    enemies.push({
      id: nextEntityId++,
      kind,
      variant,
      x: sx,
      z: sz,
      y: kind === 'airplanes' ? 1.05 + ctx.rng() * 0.45 : isGolden ? 0.55 : 0,
      r: isBoss ? def.radius : isBossMinion ? 0.56 : isGolden ? def.radius * 1.18 : def.radius,
      hp,
      maxHp: hp,
      facing: angle + Math.PI,
      wobble: ctx.rng() * TWO_PI,
      state: 'approach',
      deathMode: isBossMinion ? 'launch' : def.deathMode,
      moveStyle: def.moveStyle ?? moveStyleFor(kind, isBoss),
      isGolden,
      orbitAngle: angle,
      orbitLife: isGolden ? 9.5 : 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinV: 0,
      rotY: Math.atan2(-Math.cos(angle), -Math.sin(angle)),
      rotX: 0,
      scale: isBoss ? 1.0 : isGolden ? 1.18 : 0.92 + ctx.rng() * 0.18,
      squash: 1,
      blush: 0,
      hitFlash: 0,
      hitCooldown: isGolden ? 0.65 : 0,
      armorStage: isBoss ? 3 : hp > 1 ? 2 : 1,
      scrubbed: false,
      knockLife: 0,
      clingAngle: angle,
      isBoss,
      clusterId,
    });
    if (isGolden) {
      spawnDebrisBurst(sx * 0.85, 1.1, sz * 0.85, 8, 'sparkle', ['#ffd836', '#fff599', '#ffffff'], 4.5, 1.1);
    }
  }

  function updateSpawning(dt: Seconds): void {
    const def = currentPairing.enemy;
    const density = tun.spawnRate() * (1 + Math.min(0.35, (episodeNumber - 1) * 0.06));
    const lastSpurtBoost = waveDuration - phaseT <= 8 ? 1.35 : 1.0;
    const rushBoost = midRushRemainingS > 0 ? 1.32 : 1.0;

    // Periodic Golden Surge Runner gliding in from the outer rim to orbit cleanly OUTSIDE cruise reach!
    // Never spawn on 'feather' recovery waves (keep Z1-Z2 recovery chill — no sprint bait!).
    if (!def.isBoss && currentPairing.weightClass !== 'feather') {
      goldenSpawnTimer -= dt * (midRushRemainingS > 0 ? 1.8 : 1);
      if (goldenSpawnTimer <= 0) {
        // Each runner is a SURGE! call (cueCall): rare enough that catching them is a choice to surge, not luck.
        goldenSpawnTimer = midRushRemainingS > 0 ? 5.2 : tun.surgeRunnerGapS() + ctx.rng() * tun.surgeRunnerGapJitterS();
        const alreadyGold = enemies.some((e) => e.isGolden && e.orbitLife > 0 && e.state === 'approach');
        if (!alreadyGold) {
          spawnEnemyAt(wrapAngle(weaponAngle + Math.PI * 0.85), 0, false, 0, true);
        }
      }
    }

    if (def.isBoss) {
      if (!bossSpawned) {
        bossSpawned = true;
        spawnEnemyAt(ctx.rng() * TWO_PI, -0.5, false);
      }
      spawnTimer -= dt * density;
      if (spawnTimer <= 0 && !bossDefeatedThisWave) {
        spawnTimer = 2.1;
        const base = ctx.rng() * TWO_PI;
        spawnEnemyAt(base, 0, true);
        spawnEnemyAt(base + Math.PI, 0.6, true);
      }
      return;
    }

    spawnTimer -= dt * density * lastSpurtBoost * rushBoost;
    if (spawnTimer > 0) return;

    switch (def.formation) {
      case 'drift': {
        spawnTimer = 1.15;
        const a = ctx.rng() * TWO_PI;
        spawnEnemyAt(a, 0);
        if (ctx.rng() < 0.45) spawnEnemyAt(a + 0.42, 1.1);
        break;
      }
      case 'swarm_ring': {
        spawnTimer = 0.78;
        const base = ctx.rng() * TWO_PI;
        const count = 3 + (ctx.rng() < 0.4 ? 1 : 0);
        for (let i = 0; i < count; i++) {
          spawnEnemyAt(base + (i * TWO_PI) / count + (ctx.rng() - 0.5) * 0.25, ctx.rng() * 1.4);
        }
        break;
      }
      case 'conga': {
        spawnTimer = 0.95;
        congaAngle = wrapAngle(congaAngle + 0.55);
        spawnEnemyAt(congaAngle, 0);
        spawnEnemyAt(congaAngle + 0.14, 1.25);
        break;
      }
      case 'march': {
        spawnTimer = 1.05;
        const base = ctx.rng() * TWO_PI;
        spawnEnemyAt(base - 0.18, 0);
        spawnEnemyAt(base + 0.18, 0.5);
        break;
      }
      case 'phalanx': {
        spawnTimer = 2.4;
        const base = ctx.rng() * TWO_PI;
        const cid = nextClusterId++;
        spawnEnemyAt(base, 0, false, cid);
        spawnEnemyAt(base - 0.1, 0.95, false, cid);
        spawnEnemyAt(base + 0.1, 0.95, false, cid);
        spawnEnemyAt(base - 0.19, 1.9, false, cid);
        spawnEnemyAt(base, 1.9, false, cid);
        spawnEnemyAt(base + 0.19, 1.9, false, cid);
        break;
      }
      case 'wedge': {
        spawnTimer = 1.75;
        const base = ctx.rng() * TWO_PI;
        spawnEnemyAt(base, 0);
        spawnEnemyAt(base + 0.24, 1.3);
        if (ctx.rng() < 0.5) spawnEnemyAt(base - 0.24, 1.3);
        break;
      }
      default:
        spawnTimer = 1.1;
        spawnEnemyAt(ctx.rng() * TWO_PI, 0);
        break;
    }
  }

  /** Continuous Front-Wheel Bike Conveyor Sprint physics (Sawmill Logs, Office Paperwork, Swiss Cheese)! */
  function updateConveyorSprint(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const def = currentPairing.enemy;
    const w = currentPairing.weapon;
    const turboBoost = midRushRemainingS > 0 ? 1.34 : 1.0;

    // Belt always rolls steadily toward your front-wheel bike — pedal harder to accelerate feed & shred faster!
    const targetBelt = (1.65 + (cadence / 44) + ftpFraction * 2.15) * turboBoost;
    beltSpeed += (targetBelt - beltSpeed) * Math.min(1, dt * 6);
    beltOffset = (beltOffset + beltSpeed * dt) % 1.0;

    // Keep conveyor fed on the left!
    const approaching = enemies.filter((e) => e.state === 'approach').sort((a, b) => b.x - a.x);
    const tailX = approaching.length > 0 ? approaching[approaching.length - 1]!.x : -12;
    if (approaching.length < 6 && tailX > -9.2) {
      conveyorSpawnCount++;
      const isGolden = pendingStreakGold > 0;
      if (isGolden) pendingStreakGold--;
      enemies.push({
        id: nextEntityId++,
        kind: def.id,
        variant: Math.floor(ctx.rng() * Math.max(1, def.variants)),
        x: Math.min(-10.8, tailX - 2.65),
        z: CONVEYOR_Z,
        y: 0.52,
        r: def.radius,
        hp: def.hp,
        maxHp: def.hp,
        facing: 0,
        wobble: ctx.rng() * TWO_PI,
        state: 'approach',
        deathMode: def.deathMode,
        moveStyle: 'march',
        isGolden,
        orbitAngle: 0,
        orbitLife: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        spinV: 0,
        rotY: Math.PI / 2,
        rotX: 0,
        scale: isGolden ? 1.14 : 0.94 + ctx.rng() * 0.14,
        squash: 1,
        blush: 0,
        hitFlash: 0,
        hitCooldown: 0,
        armorStage: 1,
        scrubbed: false,
        knockLife: 0,
        clingAngle: 0,
        isBoss: false,
        clusterId: 0,
      });
    }

    // Paper stacks riding the Office Shredder belt periodically shed loose fluttering sheets off the belt!
    if (def.id === 'paperwork' && approaching.length > 0) {
      paperShedAccum += dt * (2.6 + beltSpeed * 0.45);
      while (paperShedAccum >= 1) {
        paperShedAccum -= 1;
        const src = approaching[Math.floor(ctx.rng() * approaching.length)]!;
        const side = ctx.rng() < 0.5 ? -1 : 1;
        spawnDebrisBurst(
          src.x + (ctx.rng() - 0.5) * 0.45,
          1.32 + ctx.rng() * 0.28,
          CONVEYOR_Z + (ctx.rng() - 0.5) * 0.45,
          1,
          'paper_sheet',
          ['#ffffff', '#fffbe6', '#ffe8ec'],
          2.4,
          1.15,
          { vx: 0.45 + ctx.rng() * 1.1, vz: side * (1.85 + ctx.rng() * 1.6) },
        );
        if (ctx.rng() < 0.55) {
          spawnFloorMess(
            src.x + (ctx.rng() - 0.5) * 1.4,
            CONVEYOR_Z + side * (1.25 + ctx.rng() * 1.5),
            '#ffffff',
            0.84,
          );
        }
      }
    }

    // Rider sits directly on the conveyor path at x = +2.65; giant front-wheel tool sits at x = +0.55!
    const bladeX = -0.35;
    let activeCutProgress = 0;
    let itemPressing = false;

    for (let i = 0; i < approaching.length; i++) {
      const e = approaching[i]!;
      e.hitFlash = Math.max(0, e.hitFlash - dt * 6);
      const ahead = i > 0 ? approaching[i - 1]! : null;
      const stopX = ahead ? Math.min(bladeX, ahead.x - 2.4) : bladeX;

      if (e.x < stopX) {
        e.x = Math.min(stopX, e.x + beltSpeed * dt);
      }

      // Lead item is pressed right into your bike's spinning front-wheel saw / shredder / grater!
      if (i === 0 && e.x >= bladeX - 0.14) {
        itemPressing = true;
        e.wobble += dt * (24 + cadence * 0.35);

        // Stage-tuned output check: require real cadence or wattage for this conveyor stage!
        const band = activeCadenceBand();
        const paceRatio = Math.max(
          cadence / Math.max(1, band.rpmMin),
          ftpFraction / Math.max(0.2, currentPairing.targetFtp * 0.85),
        );
        const enoughOutput = paceRatio >= 0.90;
        const inSpinUpGrace = phaseT < tun.spinUpGraceS();
        const splatterKind: FaceSplatterKind =
          e.kind === 'paperwork' ? 'paper' : e.kind === 'cheese' ? 'cheese' : 'sawdust';

        if (!enoughOutput && !inSpinUpGrace) {
          conveyorJamPct = Math.min(1, conveyorJamPct + dt * 0.52);

          // Periodically scatter loose paperwork / bark chips / cheddar blobs straight onto the rider's face!
          facePeltAccum += dt * (1.15 + (1 - Math.min(0.9, paceRatio)) * 0.85);
          if (facePeltAccum >= 1) {
            facePeltAccum -= 1;
            faceSplatterKind = splatterKind;
            faceSplatterS = Math.max(faceSplatterS, 2.2);
            bonkedS = Math.max(bonkedS, 0.45);
            landSquash = Math.min(landSquash, 0.76);
            landSquashVel = -2.0;
            cameraShake = Math.max(cameraShake, 0.18);
            if (e.kind === 'paperwork') {
              spawnDebrisBurst(0.45, 1.38, CONVEYOR_Z, 4, 'paper_sheet', ['#ffffff', '#fffbe6', '#ffe0e8'], 2.4, 1.25, { vx: 5.5, vz: 0 });
              spawnDebrisBurst(0.45, 1.3, CONVEYOR_Z, 4, 'paper_strip', ['#ffffff', '#ff3b5c', '#ffe066'], 2.8, 1.1, { vx: 5.0, vz: 0 });
              pushCue('hit', { hitStyle: 'slap', combo: 0, rpm: Math.round(spinSpeedRpm) });
            } else if (e.kind === 'logs') {
              spawnDebrisBurst(0.45, 1.35, CONVEYOR_Z, 4, 'bark_chip', ['#7a451c', '#a86a34', '#d9a04e'], 2.6, 1.2, { vx: 5.4, vz: 0 });
              spawnDebrisBurst(0.45, 1.3, CONVEYOR_Z, 5, 'sawdust', ['#f5cc7a', '#fff0c2'], 2.8, 1.0, { vx: 5.1, vz: 0 });
              pushCue('hit', { hitStyle: 'saw', combo: 0, rpm: Math.round(spinSpeedRpm) });
            } else {
              spawnDebrisBurst(0.45, 1.35, CONVEYOR_Z, 6, 'cheese_shred', ['#ffe033', '#ffb700', '#fff599'], 2.6, 1.2, { vx: 5.3, vz: 0 });
              pushCue('hit', { hitStyle: 'grate', combo: 0, rpm: Math.round(spinSpeedRpm) });
            }
          }

          if (conveyorJamPct >= 1) {
            conveyorJamPct = 0;
            waveBonks++;
            totalBonks++;
            combo = 0;
            cleanStreak = 0;
            bonkedS = 1.35;
            landSquash = 0.64;
            landSquashVel = -2.4;
            faceSplatterKind = splatterKind;
            faceSplatterS = Math.max(faceSplatterS, 2.8);
            hype = Math.max(10, hype - 10);
            ratingsPct = Math.max(52, ratingsPct - 3);
            cameraShake = Math.max(cameraShake, 0.42);

            // Stack explodes straight into the cyclist's face with scattering debris!
            e.state = 'knocked';
            e.knockLife = 0;
            e.vx = 6.5;
            e.vy = 4.6;
            e.vz = (ctx.rng() - 0.5) * 4.5;
            e.spinV = 16;

            if (e.kind === 'paperwork') {
              spawnDebrisBurst(1.9, 1.9, CONVEYOR_Z, 12, 'paper_sheet', ['#ffffff', '#fffbe6', '#ffe0e8'], 4.2, 1.3, { vx: 3.4, vz: 0 });
              spawnDebrisBurst(2.2, 1.95, CONVEYOR_Z, 16, 'paper_strip', ['#ffffff', '#ff3b5c', '#fff2a6'], 6.2, 1.35, { vx: 3.1, vz: 0 });
            } else if (e.kind === 'cheese') {
              spawnDebrisBurst(2.25, 1.95, CONVEYOR_Z, 24, 'cheese_shred', ['#ffe033', '#ffc800', '#fff599'], 6.6, 1.4, { vx: 3.1, vz: 0 });
            } else {
              spawnDebrisBurst(2.1, 1.95, CONVEYOR_Z, 10, 'bark_chip', ['#7a451c', '#a86a34', '#d9a04e'], 5.8, 1.3, { vx: 3.2, vz: 0 });
              spawnDebrisBurst(2.25, 1.95, CONVEYOR_Z, 16, 'sawdust', ['#d9a04e', '#f5cc7a', '#fff0c2'], 6.6, 1.35, { vx: 3.1, vz: 0 });
            }
            spawnImpact(2.65, 2.75, CONVEYOR_Z, 'crash', '#ff3b5c', {
              word: e.kind === 'paperwork' ? 'PAPER JAM!' : e.kind === 'cheese' ? 'CHEESE JAM!' : 'SAW JAM!',
              ringRadius: 1.9,
              size: 0.98,
            });
            pushCue('bonk');
            pushCrowd('oof', 2.2);
            continue;
          }
        } else {
          conveyorJamPct = Math.max(0, conveyorJamPct - dt * 2.2);
          facePeltAccum = Math.max(0, facePeltAccum - dt * 1.4);
        }

        const cutPower = (dRevs * 2.4 + dt * (cadence / 90) * 0.45) * (0.55 + ftpFraction * 0.95) * turboBoost;
        if (cutPower > 0.001) {
          e.hp -= cutPower;
          e.hitFlash = 0.7;
          activeCutProgress = Math.max(0, Math.min(1, 1 - e.hp / Math.max(0.1, e.maxHp)));

          sawdustEmitAccum += dt * (8 + cadence * 0.16);
          if (sawdustEmitAccum >= 1) {
            sawdustEmitAccum -= 1;
            if (e.kind === 'logs') {
              spawnDebrisBurst(0.45, 1.1, CONVEYOR_Z, 2, 'sawdust', e.isGolden ? ['#ffe033', '#fff6a6'] : ['#f5cc7a', '#d9a04e', '#fff0c2'], 4.2, 0.9, { vx: 2.8, vz: 0 });
            } else if (e.kind === 'paperwork') {
              spawnDebrisBurst(0.45, 1.1, CONVEYOR_Z, 3, 'paper_strip', e.isGolden ? ['#ffe033', '#ffffff'] : ['#ffffff', '#ff4d6d', '#ffe066'], 4.8, 0.95, { vx: 3.2, vz: 0 });
            } else {
              spawnDebrisBurst(0.45, 1.1, CONVEYOR_Z, 3, 'cheese_shred', ['#ffe033', '#ffc800', '#fff599'], 4.5, 0.9, { vx: 3.0, vz: 0 });
            }
          }

          if (e.hp <= 0) {
            const isMega = e.scale >= 1.35;
            conveyorJamPct = 0;
            conveyorCuts += isMega ? 3 : e.isGolden ? 2 : 1;
            checkLinearRecordMilestone(0.5, 1.65, CONVEYOR_Z);
            waveKos++;
            totalKos++;
            combo++;
            cleanStreak++;
            const streakInterval = Math.max(3, Math.round(tun.streakGoldInterval()));
            if (cleanStreak % streakInterval === 0) {
              pendingStreakGold++;
            }
            if (combo > bestCombo) bestCombo = combo;
            const mult = 1 + Math.min(3, Math.floor(combo / 8) * 0.5);
            score += Math.round((isMega ? 360 : e.isGolden ? 180 : 60) * mult);
            hype = Math.min(100, hype + (isMega ? 16 : e.isGolden ? 9 : 4.5));
            ratingsPct = Math.min(100, ratingsPct + (isMega ? 2.5 : 0.8));
            happyS = Math.max(happyS, isMega ? 0.95 : e.isGolden ? 0.75 : 0.4);
            cameraShake = Math.max(cameraShake, isMega ? 0.44 : e.isGolden ? 0.28 : 0.16);
            if (isMega) {
              cameraZoomPunch = Math.max(cameraZoomPunch, 0.8);
              hitstopS = Math.max(hitstopS, 0.045);
              triggerImpactFrame(0.065, '#ffd836');
              landSquashVel = 3.2;
            } else if (e.isGolden) {
              cameraZoomPunch = Math.max(cameraZoomPunch, 0.55);
            }

            e.state = 'knocked';
            e.knockLife = 0;
            e.vx = 8.5 + ctx.rng() * 3.5;
            e.vy = 5.8 + ctx.rng() * 2.5;
            e.vz = -(2.4 + ctx.rng() * 3.2);
            e.spinV = (ctx.rng() < 0.5 ? -1 : 1) * 14;

            if (e.kind === 'logs') {
              spawnDebrisBurst(0.55, 1.1, CONVEYOR_Z, 2, 'log_half', e.isGolden ? ['#ffd836', '#fff299'] : ['#a86a34', '#f2cf8d'], 5.2, 0.36, { vx: 4.5, vz: -2.4 });
              spawnDebrisBurst(0.45, 1.15, CONVEYOR_Z, 8, 'sawdust', ['#f5cc7a', '#fff0c2', '#d9a04e'], 6.2, 0.28, { vx: 3.2, vz: 0 });
              spawnFloorMess(2.8 + ctx.rng() * 4.5, CONVEYOR_Z + (ctx.rng() - 0.5) * 3.8, '#e6b86a', 1.15);
            } else if (e.kind === 'paperwork') {
              spawnDebrisBurst(0.5, 1.15, CONVEYOR_Z, isMega ? 20 : 12, 'paper_strip', ['#ffffff', '#ff3b5c', '#4bc6ff', '#ffe033'], 6.8, 1.15, { vx: 3.8, vz: 0 });
              spawnFloorMess(2.6 + ctx.rng() * 4.5, CONVEYOR_Z + (ctx.rng() - 0.5) * 3.8, '#ffffff', 1.0);
            } else {
              spawnDebrisBurst(0.5, 1.05, CONVEYOR_Z, 12, 'cheese_shred', ['#ffe033', '#ffb700', '#fff699'], 6.4, 1.2, { vx: 3.6, vz: 0 });
              spawnFloorMess(2.6 + ctx.rng() * 4.5, CONVEYOR_Z + (ctx.rng() - 0.5) * 3.8, '#ffd836', 1.1);
            }

            if (e.isGolden) {
              spawnDebrisBurst(0.5, 1.4, CONVEYOR_Z, isMega ? 16 : 10, 'coin', ['#ffd836', '#fff599'], 6.8, 1.2);
              spawnImpact(0.5, 1.6, CONVEYOR_Z, 'sparkle', '#ffd836', {
                word: isMega ? 'AUDITED!!' : 'STREAK GOLD!!',
                accent: '#ffffff',
                ringRadius: isMega ? 2.8 : 2.3,
                size: isMega ? 1.35 : 1.2,
              });
              pushCue('golden', { combo, rpm: Math.round(spinSpeedRpm) });
              pushCrowd('cheer', 2.0);
            } else {
              spawnImpact(0.5, 1.4, CONVEYOR_Z, w.impactStyle, w.accent, {
                accent: '#ffffff',
                ringRadius: 1.7,
                size: 1.05,
              });
              pushCue('ko', { hitStyle: w.hitStyle, combo, rpm: Math.round(spinSpeedRpm) });
            }
            if (conveyorCuts % 10 === 0) {
              pushCrowd('cheer', 2.5);
            }
          }
        }
      }
    }

    if (!itemPressing) {
      conveyorJamPct = Math.max(0, conveyorJamPct - dt * 1.8);
      facePeltAccum = Math.max(0, facePeltAccum - dt * 1.0);
    }
    conveyorCutProgress = activeCutProgress;
  }

  /**
   * Rhythm-Heaven 2-Act Animatronic Alligator Bike vs. Leaping Piranhas!
   * - Act 1 (80–98 RPM): every bite requires a real 1:1 jaw snap! Inside the band, approaching fish subtly
   *   phase-assist onto your downstroke snap; too slow (< 80 RPM) lets fish slip past the open jaws;
   *   too fast (> 98 RPM) chatters the jaws shut early so fish BONK off the closed snout ("TOO FAST!").
   * - 2s Telegraph Breath Gap: stops spawning so Act 1 clears cleanly, lifts upper RPM cap IMMEDIATELY,
   *   and counts in 1-2-3-4 to the uncapped Act 2 FEEDING FRENZY!! (102+ RPM).
   */
  function updateChompSprint(
    dt: Seconds,
    prevAngle: number,
    dAngle: number,
    cadence: number,
    _ftpFraction: number,
  ): void {
    const def = currentPairing.enemy;
    const band = activeCadenceBand();
    const inFrenzy = subPhase === 'frenzy';
    const inTelegraph = subPhase === 'telegraph';

    // Fixed steady river speed per act so rhythm stays crisp & readable (never rubber-bands with bad cadence!)
    const targetRiver = inFrenzy ? 6.15 : inTelegraph ? 5.25 : 4.55;
    beltSpeed += (targetRiver - beltSpeed) * Math.min(1, dt * 6);
    beltOffset = (beltOffset + beltSpeed * dt) % 1.0;

    // Cadence-band evaluation: Act 1 enforces [rpmMin, rpmMax] after spin-up grace; telegraph & Act 2 lift upper cap!
    const inSpinUpGrace = phaseT < tun.spinUpGraceS();
    const tooFast =
      !inSpinUpGrace && subPhase === 'main' && band.rpmMax !== undefined && cadence > band.rpmMax + 4;
    const inBand = cadence >= band.rpmMin - 3 && !tooFast;
    jawChatter = tooFast;

    // 1:1 Mechanical crank-to-jaw coupling (when over-spinning in Act 1, jaws visibly clack nervously instead of freezing!)
    jawSnapTimer = Math.max(0, jawSnapTimer - dt);
    const snapAngle = Math.PI * 1.5;
    if (tooFast) {
      jawOpen = 0.18 + Math.abs(Math.sin(t * 28)) * 0.34;
      jawSnapTimer = 0;
    } else {
      jawOpen = Math.pow(Math.max(0, 0.5 + 0.5 * Math.sin(weaponAngle)), 0.92);
      // Detect crossing the bite-close angle (3*PI/2 = bottom of sine -> real SNAP!)
      if (dAngle > 0.005 && inSweptArc(prevAngle, dAngle, snapAngle, 0.28)) {
        jawSnapTimer = 0.28;
        if (cadence >= 35) {
          pushCue('hit', { hitStyle: 'chomp', combo, rpm: Math.round(spinSpeedRpm) });
        }
      }
    }

    // Periodic river spray into the visor if rider lets cadence sag below the floor (skip during grace/telegraph)!
    if (!inTelegraph && !inSpinUpGrace && cadence < band.rpmMin * 0.88) {
      facePeltAccum += dt * 0.85;
      if (facePeltAccum >= 1) {
        facePeltAccum -= 1;
        faceSplatterKind = 'water';
        faceSplatterS = Math.max(faceSplatterS, 1.9);
        spawnDebrisBurst(0.25, 1.25, CONVEYOR_Z, 8, 'water_drop', ['#7ceeff', '#ffffff', '#29d4ff'], 2.8, 1.15, { vx: 5.2, vz: 0 });
      }
    } else {
      facePeltAccum = Math.max(0, facePeltAccum - dt * 1.2);
    }

    // Keep river rapids fed with rhythmic leaping piranhas — PAUSE spawning during the 2s telegraph breath gap!
    const approaching = enemies.filter((e) => e.state === 'approach').sort((a, b) => b.x - a.x);
    const tailX = approaching.length > 0 ? approaching[approaching.length - 1]!.x : -12;
    const desiredSpacing = inFrenzy ? 2.15 : 3.05;
    if (!inTelegraph && approaching.length < 6 && tailX > -9.2) {
      conveyorSpawnCount++;
      const isGolden = pendingStreakGold > 0;
      if (isGolden) pendingStreakGold--;
      enemies.push({
        id: nextEntityId++,
        kind: 'piranhas',
        variant: conveyorSpawnCount % Math.max(1, def.variants),
        x: Math.min(-10.8, tailX - desiredSpacing),
        z: CONVEYOR_Z,
        y: 0.55,
        r: def.radius,
        hp: 1,
        maxHp: 1,
        facing: 0,
        wobble: ctx.rng() * TWO_PI,
        state: 'approach',
        deathMode: 'pop',
        moveStyle: 'hop',
        isGolden,
        orbitAngle: 0,
        orbitLife: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        spinV: 0,
        rotY: Math.PI / 2,
        rotX: 0,
        scale: isGolden ? 1.2 : 0.94 + ctx.rng() * 0.16,
        squash: 1,
        blush: 0,
        hitFlash: 0,
        hitCooldown: 0,
        armorStage: 1,
        scrubbed: false,
        knockLife: 0,
        clingAngle: 0,
        isBoss: false,
        clusterId: 0,
      });
    }

    const angVel = Math.max(1, (cadence / 60) * TWO_PI * tun.spinRatio());
    const timeToNextSnap = wrapAngle(snapAngle - weaponAngle) / angVel;
    const revPeriod = TWO_PI / angVel;

    for (const e of approaching) {
      e.wobble += dt * (inFrenzy ? 18 : 14);
      let stepX = beltSpeed * dt;

      // Subtle Rhythm-Heaven phase-assist ONLY when rider holds the target cadence band:
      // smoothly aligns approaching fish to dive dead-center onto your closing jaw stroke (works great on 1–2 Hz BLE trainers!)
      if (inBand && e.x >= -6.2 && e.x <= -0.95) {
        const distToMouth = 0.2 - e.x;
        const arrivalS = distToMouth / Math.max(1, beltSpeed);
        const k = Math.max(0, Math.round((arrivalS - timeToNextSnap) / revPeriod));
        const targetS = timeToNextSnap + k * revPeriod;
        const phaseErr = arrivalS - targetS; // >0 = arriving late -> speed up slightly; <0 = early -> ease slightly
        const nudge = Math.max(-1.45, Math.min(1.45, phaseErr * 4.5));
        stepX = Math.max(2.0, beltSpeed + nudge) * dt;
      }
      e.x += stepX;

      // Once a piranha crosses x = -4.5, it LEAPS out of the rapids in an arc diving straight into the open gator jaws!
      if (e.x >= -4.5 && e.x <= 1.25) {
        const leapU = Math.max(0, Math.min(1, (e.x + 4.5) / 5.75));
        e.y = 0.58 + Math.sin(leapU * Math.PI) * 1.38;
        e.rotX = -(0.5 - leapU) * 1.0; // nose pitches up on launch, dives straight between the jaws!
      } else {
        e.y = 0.55 + Math.sin(e.wobble) * 0.12;
        e.rotX = 0;
      }

      // Over-spinning in Act 1 -> jaws chatter shut early, fish BONKS right off the closed alligator snout!
      if (tooFast && e.x >= -0.9 && e.x <= 0.45) {
        e.state = 'knocked';
        e.knockLife = 0;
        e.vx = -4.2;
        e.vy = 7.4;
        e.vz = (ctx.rng() - 0.5) * 3.5;
        e.spinV = -16;
        waveBonks++;
        totalBonks++;
        combo = 0;
        cleanStreak = 0;
        bonkedS = 0.9;
        landSquash = Math.min(landSquash, 0.78);
        landSquashVel = -1.8;
        faceSplatterKind = 'water';
        faceSplatterS = Math.max(faceSplatterS, 2.0);
        hype = Math.max(10, hype - 8);
        cameraShake = Math.max(cameraShake, 0.28);
        spawnDebrisBurst(-0.35, 1.55, CONVEYOR_Z, 8, 'water_drop', ['#7ceeff', '#ffffff'], 5.2, 1.1);
        spawnDebrisBurst(-0.35, 1.55, CONVEYOR_Z, 5, 'star', ['#ffd836', '#ffffff'], 4.8, 0.9);
        spawnImpact(-0.2, 2.25, CONVEYOR_Z, 'crash', '#ff9500', { word: 'TOO FAST!', ringRadius: 1.6, size: 0.95 });
        pushCue('bonk');
        pushCrowd('oof', 2.0);
        continue;
      }

      // Authentic 1:1 bite ONLY — every single fish must be caught by a real jaw snap (no ghost throat-catch)!
      const snappedInMouth = jawSnapTimer > 0 && e.x >= -0.85 && e.x <= 1.22;
      if (snappedInMouth) {
        conveyorCuts += e.isGolden ? 2 : 1;
        checkLinearRecordMilestone(0.15, 1.9, CONVEYOR_Z);
        waveKos++;
        totalKos++;
        combo++;
        cleanStreak++;
        const streakInterval = Math.max(3, Math.round(tun.streakGoldInterval()));
        if (cleanStreak % streakInterval === 0) {
          pendingStreakGold++;
        }
        if (combo > bestCombo) bestCombo = combo;
        const mult = (inFrenzy ? 1.5 : 1) * (1 + Math.min(3, Math.floor(combo / 8) * 0.5));
        score += Math.round((e.isGolden ? 200 : 65) * mult);
        hype = Math.min(100, hype + (e.isGolden ? 10 : 4.5));
        ratingsPct = Math.min(100, ratingsPct + 0.8);
        happyS = Math.max(happyS, e.isGolden ? 0.8 : 0.45);
        cameraShake = Math.max(cameraShake, e.isGolden ? 0.3 : 0.18);
        if (e.isGolden) cameraZoomPunch = Math.max(cameraZoomPunch, 0.58);
        else if (combo % 5 === 0) cameraZoomPunch = Math.max(cameraZoomPunch, 0.24);

        e.state = 'knocked';
        e.knockLife = 0;
        e.vx = 2.0;
        e.vy = 3.0;
        e.vz = 0;

        spawnDebrisBurst(0.15, 1.45, CONVEYOR_Z, 8, 'water_drop', ['#7ceeff', '#ffffff', '#29d4ff'], 5.8, 1.15);
        spawnDebrisBurst(0.25, 1.4, CONVEYOR_Z, 3, 'fish_bone', ['#ffffff', '#e8f5ff'], 6.2, 1.25, { vx: 3.2, vz: 0 });
        if (e.isGolden) {
          spawnDebrisBurst(0.15, 1.6, CONVEYOR_Z, 12, 'coin', ['#ffd836', '#fff599'], 7.0, 1.2);
          spawnImpact(0.15, 2.05, CONVEYOR_Z, 'sparkle', '#ffd836', {
            word: 'STREAK GOLD!!',
            accent: '#ffffff',
            ringRadius: 2.3,
            size: 1.25,
          });
          pushCue('golden', { combo, rpm: Math.round(spinSpeedRpm) });
          pushCrowd('cheer', 2.0);
        } else {
          spawnImpact(0.15, 1.65, CONVEYOR_Z, 'splash', '#4de6ff', {
            word: combo % 5 === 0 ? 'CHOMP!!' : undefined,
            accent: '#7ceeff',
            ringRadius: 1.8,
            size: 1.05,
          });
          pushCue('ko', { hitStyle: 'chomp', combo, rpm: Math.round(spinSpeedRpm) });
        }
        continue;
      }

      // Missed a leaping piranha (too slow / missed bite!) -> it slips through & splashes the cyclist's visor!
      if (e.x > 1.48) {
        e.state = 'knocked';
        e.knockLife = 0;
        e.vx = 6.5;
        e.vy = 6.2;
        e.vz = (ctx.rng() - 0.5) * 4;
        e.spinV = 15;
        waveBonks++;
        totalBonks++;
        combo = 0;
        cleanStreak = 0;
        bonkedS = 1.2;
        landSquash = Math.min(landSquash, 0.72);
        landSquashVel = -2.0;
        faceSplatterKind = 'water';
        faceSplatterS = Math.max(faceSplatterS, 2.4);
        hype = Math.max(10, hype - 10);
        cameraShake = Math.max(cameraShake, 0.35);
        spawnDebrisBurst(2.4, 1.9, CONVEYOR_Z, 12, 'water_drop', ['#7ceeff', '#ffffff'], 5.5, 1.15);
        spawnImpact(2.55, 2.55, CONVEYOR_Z, 'crash', '#ff3b5c', { word: 'YOWCH!', ringRadius: 1.6, size: 0.95 });
        pushCue('bonk');
        pushCrowd('oof', 2.2);
      }
    }
  }

  /** High-Torque Harbor Winch Tug-of-War (heavy watts haul absurd ocean catches onto the pier!) */
  function updateWinchTug(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const turboBoost = midRushRemainingS > 0 ? 1.28 : 1.0;
    beltOffset = (beltOffset + dt * (0.35 + winchTension * 0.45)) % 1.0;

    let catchItem = enemies.find((e) => e.state === 'approach');
    if (!catchItem) {
      const big = pendingBigCatch;
      pendingBigCatch = false;
      spawnWinchCatch(big);
      catchItem = enemies.find((e) => e.state === 'approach')!;
    }

    // Chewy ~4s heavy-torque tug-of-war: catch pulls back toward the deep ocean; power & cranking reel it in!
    const catchDef = WINCH_CATCH_CATALOG[catchItem.variant % WINCH_CATCH_CATALOG.length]!;
    const underPaced = ftpFraction < currentPairing.targetFtp * 0.72 && cadence < currentPairing.rpmMin * 0.85;
    const catchResistance = 0.088 * catchDef.pullMass;
    const riderPull = (dRevs * 0.145 + ftpFraction * 0.175 * dt + (cadence / 120) * 0.04 * dt) * turboBoost;
    const netStep = riderPull - (underPaced ? catchResistance * 1.18 : catchResistance * 0.55) * dt;
    winchProgress = Math.max(0.08, Math.min(1.02, winchProgress + netStep));
    winchTension = Math.max(0, Math.min(1, ftpFraction * 0.72 + (cadence / 95) * 0.35));

    // When slipping under load, the heavy catch yanks back and flings wet green kelp & sea spray onto your visor!
    if (underPaced) {
      facePeltAccum += dt * 1.05;
      if (facePeltAccum >= 1) {
        facePeltAccum -= 1;
        faceSplatterKind = 'kelp';
        faceSplatterS = Math.max(faceSplatterS, 2.2);
        bonkedS = Math.max(bonkedS, 0.45);
        landSquash = Math.min(landSquash, 0.78);
        landSquashVel = -1.8;
        cameraShake = Math.max(cameraShake, 0.18);
        spawnDebrisBurst(0.25, 1.35, CONVEYOR_Z, 5, 'kelp', ['#2d8a4e', '#46b566', '#1e5c33'], 2.8, 1.25, { vx: 5.2, vz: 0 });
        spawnDebrisBurst(0.25, 1.3, CONVEYOR_Z, 7, 'water_drop', ['#7ceeff', '#ffffff'], 3.2, 1.1, { vx: 5.0, vz: 0 });
      }
    } else {
      facePeltAccum = Math.max(0, facePeltAccum - dt * 1.4);
    }

    // Keep dramatic visible stretch of taut 3D braided rope (-7.8 -> -1.45), lifting the catch out of the water!
    catchItem.x = -7.8 + winchProgress * 6.35;
    catchItem.y = 0.18 + Math.max(0, winchProgress - 0.35) * 1.9 + Math.sin(t * 7) * 0.12;
    catchItem.wobble += dt * (8 + winchTension * 14);

    // Rhythmic winch ratchet clicks, golden sparks & sea spray while hauling!
    sawdustEmitAccum += dt * (2.6 + winchTension * 4.5);
    if (sawdustEmitAccum >= 1 && cadence >= 28) {
      sawdustEmitAccum -= 1;
      spawnDebrisBurst(catchItem.x, 0.6, CONVEYOR_Z, 2, 'water_drop', ['#7ceeff', '#ffffff'], 4.2, 1.0, { vx: -1.6, vz: 0 });
      if (winchTension > 0.65) {
        spawnDebrisBurst(0.55, 1.55, CONVEYOR_Z, 1, 'sparkle', ['#ffd836', '#ffffff'], 3.8, 0.7);
      }
      pushCue('hit', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
    }

    if (winchProgress >= 1.0) {
      const isRare = catchDef.tier === 'rare';
      const isUncommon = catchDef.tier === 'uncommon';
      const isNewSpecies = !caughtSpecies.has(catchDef.id);
      caughtSpecies.add(catchDef.id);
      ctx.emit({ type: 'winch-catch', data: { species: catchDef.id, tier: catchDef.tier, wave: waveNumber, first: isNewSpecies } });
      conveyorCuts++;
      checkLinearRecordMilestone(-0.4, 2.0, CONVEYOR_Z);
      winchCatchIdx++;
      waveKos++;
      totalKos++;
      combo++;
      if (combo > bestCombo) bestCombo = combo;
      score += isRare ? 900 : isUncommon ? 520 : 320;
      if (isNewSpecies) score += 150;
      hype = Math.min(100, hype + (isRare ? 24 : isUncommon ? 18 : 14));
      ratingsPct = Math.min(100, ratingsPct + (isRare ? 5.0 : 3.0));
      happyS = Math.max(happyS, isRare ? 1.2 : 0.95);
      cameraShake = Math.max(cameraShake, isRare ? 0.56 : 0.44);
      cameraZoomPunch = Math.max(cameraZoomPunch, isRare ? 0.95 : 0.78);
      hitstopS = Math.max(hitstopS, isRare ? 0.06 : 0.05);
      const flashCol = isRare ? '#ff3bff' : isUncommon ? '#ffd836' : '#38e8ff';
      triggerImpactFrame(isRare ? 0.075 : 0.065, flashCol);

      if (catchDef.id === 'mystery_ufo') {
        discoveredSecrets.add('harbor_ufo');
        ctx.emit({ type: 'secret-catch', data: { secret: 'harbor_ufo', wave: waveNumber } });
        pushCue('announce', { text: 'SECRET UFO!!', intensity: 1 });
      } else if (catchDef.id === 'yellow_sub') {
        discoveredSecrets.add('harbor_sub');
        ctx.emit({ type: 'secret-catch', data: { secret: 'harbor_sub', wave: waveNumber } });
        pushCue('announce', { text: 'LEGENDARY SUB!!', intensity: 1 });
      }

      // Fling the landed catch triumphantly over the dock!
      catchItem.state = 'knocked';
      catchItem.knockLife = 0;
      catchItem.vx = 7.2;
      catchItem.vy = 9.4;
      catchItem.vz = -4.2;
      catchItem.spinV = 11;

      spawnDebrisBurst(-0.6, 1.5, CONVEYOR_Z, 14, 'water_drop', ['#7ceeff', '#ffffff', '#29d4ff'], 7.2, 1.25);
      spawnDebrisBurst(-0.6, 1.7, CONVEYOR_Z, isRare ? 16 : 11, catchDef.debrisKind, catchDef.debrisColors, 7.2, 1.2);
      if (isRare || isUncommon) {
        spawnDebrisBurst(-0.6, 1.85, CONVEYOR_Z, isRare ? 16 : 10, 'coin', ['#ffd836', '#fff599'], 7.4, 1.2);
      }
      const word = isRare
        ? catchDef.id === 'mystery_ufo'
          ? 'SECRET CATCH!!'
          : 'LEGENDARY!!'
        : isNewSpecies && caughtSpecies.size > 1
          ? 'NEW CATCH!!'
          : isUncommon
            ? 'JACKPOT!!'
            : 'LANDED!!';
      spawnImpact(-0.4, 2.05, CONVEYOR_Z, 'crash', flashCol, {
        word,
        accent: '#ffffff',
        ringRadius: isRare ? 3.2 : 2.6,
        size: isRare ? 1.45 : 1.3,
      });
      pushCue(isRare || isUncommon ? 'golden' : 'ko', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
      pushCrowd('cheer', 1.8);

      // Hook the next weighted catch (only THE BIG ONE!! or natural rares glow gold)!
      const nextBig = pendingBigCatch;
      pendingBigCatch = false;
      spawnWinchCatch(nextBig);
    }
  }

  /**
   * Chill Recovery Break rides (`loading_buffer`, `laundry_spin`, `vinyl_dj`):
   * Gentle, zero-bonk recovery pedaling spins the 3D Dynamo / Washing Drum / Vinyl Deck & fills progress 0 -> 100%!
   */
  function updateLoadingBreak(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const isLaundry = currentPairing.id === 'laundry_spin';
    const isVinyl = currentPairing.id === 'vinyl_dj';
    const isCable = currentPairing.id === 'sky_cablecar';
    const quips = isLaundry ? LAUNDRY_QUIPS : isVinyl ? VINYL_QUIPS : isCable ? CABLECAR_QUIPS : LOADING_QUIPS;
    const accentCol = isLaundry ? '#4de6ff' : isVinyl ? '#ff4da6' : isCable ? '#39d98a' : '#00f0ff';
    const doneWord = isLaundry
      ? 'SPARKLING CLEAN!!'
      : isVinyl
        ? 'PLATINUM MIX!!'
        : isCable
          ? 'SUMMIT REACHED!!'
          : 'GAME LOADED!!';
    const stallText = isLaundry
      ? 'CYCLE PAUSED — PEDAL!!'
      : isVinyl
        ? 'RECORD SLOW — KEEP GROOVING!!'
        : isCable
          ? 'CABLE PAUSED — PEDAL!!'
          : 'CONNECTION SLOW — PEDAL!!';

    const inSpinUpGrace = phaseT < tun.spinUpGraceS();
    const active = cadence >= 36 || dRevs > 0.008;
    loadingStalled = !inSpinUpGrace && !active && loadingPct < 100;

    // Gentle chill pacing so cruising at 65–82 RPM fills 0 -> 100% cleanly within ~28-34s!
    const pace = Math.max(cadence / Math.max(1, currentPairing.cueRpm), ftpFraction / Math.max(0.25, currentPairing.targetFtp));
    // Vinyl DJ 33⅓ RPM Groove-Lock sweet spot (70–88 RPM) awards smooth golden bonus + extra flow!
    if (isVinyl) {
      const nowLocked = active && cadence >= 70 && cadence <= 88;
      grooveLocked = nowLocked;
      if (nowLocked && !grooveAnnounced && loadingPct >= 15) {
        grooveAnnounced = true;
        score += 180;
        spawnImpact(-1.8, 2.7, CONVEYOR_Z, 'sparkle', '#ffd836', {
          word: 'GROOVE LOCK!!',
          accent: '#ff4da6',
          ringRadius: 2.3,
          size: 1.2,
        });
        pushCue('golden', { hitStyle: 'vinyl_groove', combo, rpm: Math.round(spinSpeedRpm) });
      }
    } else {
      grooveLocked = false;
    }

    const grooveMult = isVinyl && grooveLocked ? 1.2 : 1.0;
    const fillRate = active ? (2.15 + Math.min(1.65, pace * 1.05)) * grooveMult : 0;
    const prevBucket = Math.floor(loadingPct / 10);
    loadingPct = Math.min(100, loadingPct + fillRate * dt);
    conveyorCuts = Math.round(loadingPct);

    // Laundry Spin Cycle 3-stage progression: WASH (0-40%) -> RINSE (40-75%) -> SPIN DRY!! (75-100%)
    if (isLaundry) {
      const nextPhase: 'wash' | 'rinse' | 'spin_dry' =
        loadingPct >= 75 ? 'spin_dry' : loadingPct >= 40 ? 'rinse' : 'wash';
      if (nextPhase !== laundryPhase) {
        laundryPhase = nextPhase;
        const pWord = nextPhase === 'spin_dry' ? 'SPIN DRY!!' : 'RINSE CYCLE!!';
        spawnDebrisBurst(-1.8, 2.0, CONVEYOR_Z, nextPhase === 'spin_dry' ? 16 : 10, 'bubble', ['#aef7ff', '#ffffff', '#4de6ff'], 6.5, 1.3);
        spawnImpact(-1.8, 2.6, CONVEYOR_Z, 'splash', '#4de6ff', {
          word: pWord,
          accent: '#ffffff',
          ringRadius: 2.4,
          size: 1.25,
        });
        pushCue('hit', { hitStyle: 'bubble_pop', combo: combo + 2, rpm: Math.round(spinSpeedRpm) });
      }
    }

    const spinDryBoost = isLaundry && laundryPhase === 'spin_dry' ? 1.65 : 1.0;
    beltSpeed = active ? (2.0 + pace * 2.2) * spinDryBoost : 0.25;
    beltOffset = (beltOffset + beltSpeed * dt) % 1.0;

    if (loadingStalled) {
      loadingStatus = stallText;
    } else if (loadingPct >= 99.5) {
      loadingStatus = doneWord;
    } else if (isLaundry) {
      const phasePrefix =
        laundryPhase === 'spin_dry' ? 'SPIN DRY!! ' : laundryPhase === 'rinse' ? 'RINSE CYCLE — ' : 'WASH CYCLE — ';
      const idx = Math.min(quips.length - 1, Math.floor((loadingPct / 100) * quips.length));
      loadingStatus = `${phasePrefix}${quips[idx]!}`;
    } else if (isVinyl && grooveLocked) {
      loadingStatus = '33⅓ RPM GROOVE LOCKED!!';
    } else {
      const idx = Math.min(quips.length - 1, Math.floor((loadingPct / 100) * quips.length));
      loadingStatus = quips[idx]!;
    }

    // Stream themed particles (data_bit for Loading, soap bubbles for Laundry, neon stars for Vinyl DJ)!
    if (active && loadingPct < 100) {
      const particleRate = (4.0 + pace * 3.5) * (isLaundry && laundryPhase === 'spin_dry' ? 1.9 : isVinyl && grooveLocked ? 1.45 : 1.0);
      loadingPacketAccum += dt * particleRate;
      while (loadingPacketAccum >= 1) {
        loadingPacketAccum -= 1;
        if (isCable) {
          // Snowflakes streaming downhill past the climbing gondola.
          spawnDebrisBurst(-7 + ctx.rng() * 12, 7.5 + ctx.rng() * 1.5, CONVEYOR_Z + (ctx.rng() - 0.5) * 3, 1, 'feather', ['#ffffff', '#e8f6ff'], 0.8, 1.6, {
            vx: 2.2 + ctx.rng() * 1.5,
            vz: (ctx.rng() - 0.5) * 0.6,
          });
          continue;
        }
        const pKind: DebrisKind = isLaundry ? 'bubble' : isVinyl ? 'star' : 'data_bit';
        const pCols = isLaundry
          ? ['#aef7ff', '#ffffff', '#66e0ff']
          : isVinyl
            ? ['#ff4da6', '#ffd836', '#c75bff']
            : ['#00f0ff', '#ffd836', '#39ff7a', '#ff49d1'];
        spawnDebrisBurst(
          0.6,
          1.55 + (ctx.rng() - 0.5) * 0.45,
          CONVEYOR_Z + (ctx.rng() - 0.5) * 0.5,
          1,
          pKind,
          pCols,
          1.5,
          1.15,
          { vx: -5.4 - ctx.rng() * 2.0, vz: (ctx.rng() - 0.5) * 0.8 },
        );
      }
    }

    const nextBucket = Math.floor(loadingPct / 10);
    if (nextBucket > prevBucket && nextBucket < 10) {
      waveKos++;
      totalKos++;
      combo++;
      if (combo > bestCombo) bestCombo = combo;
      score += 80;
      hype = Math.min(100, hype + 4);
      ratingsPct = Math.min(100, ratingsPct + 0.8);
      spawnImpact(-2.2, 2.5, CONVEYOR_Z, isLaundry ? 'splash' : 'sparkle', accentCol, {
        word: `${nextBucket * 10}%`,
        accent: '#ffd836',
        ringRadius: 1.8,
        size: 1.0,
      });
      pushCue('hit', { hitStyle: currentPairing.weapon.hitStyle, combo, rpm: Math.round(spinSpeedRpm) });
    }

    if (loadingPct >= 100) {
      waveKos += 5;
      totalKos += 5;
      score += 600;
      hype = Math.min(100, hype + 18);
      ratingsPct = Math.min(100, ratingsPct + 4);
      cameraShake = Math.max(cameraShake, 0.32);
      cameraZoomPunch = Math.max(cameraZoomPunch, 0.68);
      triggerImpactFrame(0.055, accentCol);
      spawnDebrisBurst(-1.5, 2.3, CONVEYOR_Z, 22, 'confetti', CONFETTI_COLORS, 7.8, 1.3);
      spawnImpact(-1.5, 2.7, CONVEYOR_Z, 'crash', accentCol, {
        word: doneWord,
        accent: '#ffd836',
        ringRadius: 3.2,
        size: 1.4,
      });
      pushCue('golden', { combo, rpm: Math.round(spinSpeedRpm) });
      pushCue('announce', { text: doneWord, intensity: 1 });
      pushCrowd('cheer', 2.0);
      finishWave();
    }
  }

  function makeFactoryUnit(side: 'player' | 'rival', x: number, lane: number, isMega: boolean, isHeavy: boolean): EnemyState {
    const def = currentPairing.enemy;
    const inFrenzy = subPhase === 'frenzy' || midRushRemainingS > 0;
    // Tug-of-war units brawl over several bumps so the front line is visible; siege units die to one swat.
    const hp = currentPairing.id === 'duck_lanewar' ? (isMega ? 5 : 3) : isMega ? 2 : 1;
    return {
      id: nextEntityId++,
      kind: def.id,
      variant: conveyorSpawnCount % Math.max(1, def.variants),
      x,
      z: CONVEYOR_Z + (isHeavy ? 0 : lane * 0.42),
      y: 0.48,
      r: def.radius * (isMega ? 1.25 : 0.9),
      hp,
      maxHp: hp,
      facing: 0,
      wobble: ctx.rng() * TWO_PI,
      state: 'approach',
      deathMode: def.deathMode,
      moveStyle: isHeavy ? 'stomp' : 'hop',
      isGolden: side === 'player' && isMega,
      orbitAngle: 0,
      orbitLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinV: 0,
      rotY: side === 'rival' ? -Math.PI / 2 : Math.PI / 2,
      rotX: 0,
      scale: isHeavy ? (isMega ? 1.32 : 0.78) : inFrenzy ? 1.02 : 0.92,
      squash: 0.65, // snappy factory stamp-out pop!
      blush: 0,
      hitFlash: 0,
      hitCooldown: 0,
      armorStage: 1,
      scrubbed: false,
      knockLife: 0,
      clingAngle: 0,
      isBoss: false,
      clusterId: 0,
      side,
    };
  }

  function knockFactoryUnit(e: EnemyState, dir: -1 | 1): void {
    e.state = 'knocked';
    e.knockLife = 0;
    e.vx = dir * (5 + ctx.rng() * 1.5);
    e.vy = 7.2 + ctx.rng() * 1.6;
    e.vz = (ctx.rng() - 0.5) * 5.0;
    e.spinV = dir * 14;
  }

  /**
   * Inverted Factory Siege (`factory_ducks`, `factory_vending`, `factory_butts`, `boss_rival_mech`) and the
   * Duck Tug-of-War lane battle (`duck_lanewar`).
   * You pedal a stamping press on the LEFT that sends units down a long belt toward a Rival Cyclist on the RIGHT.
   * The rival sweeps a glove arc that can swat several units per pass and has a guard meter: breaches wear it
   * down, and only a broken guard stuns the rival (big payoff) — so it keeps fighting back instead of being
   * bonked by every unit. In the tug-of-war the rival also stamps its own units; they clash with yours mid-belt
   * and your output pushes the front line until the rival's tower falls.
   */
  function updateFactorySiege(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const isBossSiege = currentPairing.weightClass === 'boss';
    const isHeavy = currentPairing.weightClass === 'heavy' || isBossSiege;
    const isLaneWar = currentPairing.id === 'duck_lanewar';
    const def = currentPairing.enemy;
    const inFrenzy = subPhase === 'frenzy' || midRushRemainingS > 0;

    rivalBonkedS = Math.max(0, rivalBonkedS - dt);
    rivalFlinchS = Math.max(0, rivalFlinchS - dt);
    factoryWordCd = Math.max(0, factoryWordCd - dt);
    if (!isLaneWar && rivalBonkedS <= 0 && rivalGuard <= 0) {
      rivalGuard = 1;
      spawnImpact(FACTORY_RIVAL_X, 2.6, CONVEYOR_Z, 'sparkle', '#ff3b5c', { word: 'GUARD UP!', accent: '#ffffff', ringRadius: 1.8, size: 0.95 });
    }
    // The rival pedals harder as its guard drops; a broken guard (stars) slows it right down.
    const baseSpin = isLaneWar ? tun.factoryLaneRivalSpin() : isHeavy ? tun.factoryHeavyRivalSpin() : tun.factoryRivalSpin();
    const rivalSpinRate =
      rivalBonkedS > 0 ? 1.0 : rivalFlinchS > 0 ? baseSpin * 0.45 : baseSpin * (1 + (1 - rivalGuard) * 0.55);
    const prevRivalAngle = rivalAngle;
    rivalAngle = wrapAngle(rivalAngle + dt * rivalSpinRate);

    const active = cadence >= 28 || dRevs > 0.008;
    beltSpeed = active ? 2.6 + Math.min(3.4, (cadence / 90) * 2.2) : 0.6;
    beltOffset = (beltOffset - beltSpeed * dt + 10) % 1.0;

    // Charge factory stamp press: swarm rewards high RPM (superlinear flood!); heavy rewards high wattage!
    if (active) {
      const cadenceRate = Math.max(0.45, Math.pow(cadence / 78, 1.55) * (inFrenzy ? 1.35 : 1.0) * 1.18);
      const chargeRate = isHeavy
        ? 0.24 + Math.min(0.62, ftpFraction * 0.42) + (cadence / 180) * 0.14
        : isLaneWar
          ? // Grade parity: torque riders push the line too, not only spinners.
            Math.max(cadenceRate, (ftpFraction / Math.max(0.3, currentPairing.targetFtp)) * 1.15)
          : cadenceRate;
      factoryCharge += chargeRate * dt;
      factoryPowerAccum += ftpFraction;
      factoryPowerSamples++;
    }

    if (factoryCharge >= 1.0) {
      factoryCharge -= 1.0;
      const avgFtp = factoryPowerSamples > 0 ? factoryPowerAccum / factoryPowerSamples : ftpFraction;
      factoryPowerAccum = 0;
      factoryPowerSamples = 0;
      // Mega units: heavy stages on wattage; the tug-of-war only on a PUSH!! call answered with a surge
      // (grade: power, ERG-only: cadence), so the cue decides when surging pays.
      const call = isLaneWar ? cueCall() : null;
      const isMega = isLaneWar
        ? !!call &&
          (ergOnlyTrainer() ? cadence >= call.rpmLo : avgFtp >= waveTargetFtpNow() * call.ftpMult * tun.cueHeavyFrac())
        : isHeavy && avgFtp >= currentPairing.targetFtp * (inFrenzy ? 0.76 : 0.84);
      conveyorSpawnCount++;
      if (enemies.length < MAX_ENEMIES) {
        enemies.push(makeFactoryUnit('player', FACTORY_PRESS_X, (conveyorSpawnCount % 3) - 1, isMega, isHeavy));
        spawnDebrisBurst(FACTORY_PRESS_X, 1.05, CONVEYOR_Z, isMega ? 8 : 4, 'sparkle', ['#ffd836', '#ffffff'], 4.2, 0.9);
        pushCue('hit', { hitStyle: 'stamp', combo, rpm: Math.round(spinSpeedRpm) });
      }
    }

    // Tug-of-war PUSH!! calls: the cue asks for a surge; megas only stamp while one is live.
    if (isLaneWar && phaseT > tun.spinUpGraceS()) {
      if (lanePushLeftS > 0) {
        lanePushLeftS = Math.max(0, lanePushLeftS - dt);
      } else {
        lanePushCd -= dt;
        if (lanePushCd <= 0 && waveDuration - phaseT > tun.lanePushS()) {
          lanePushLeftS = tun.lanePushS();
          lanePushCd = tun.lanePushGapS() + ctx.rng() * tun.lanePushJitterS();
          spawnImpact(FACTORY_PRESS_X + 1.5, 2.6, CONVEYOR_Z, 'crash', '#ffd836', { word: 'PUSH!!', accent: '#ff3b5c', ringRadius: 2.0, size: 1.15 });
          pushCue('announce', { text: 'PUSH!!', intensity: 0.85 });
          pushCrowd('ooh', 1.5);
        }
      }
    }
    // Tug-of-war: the rival stamps its own units on a steady, slowly quickening beat.
    if (isLaneWar && phaseT > tun.spinUpGraceS()) {
      rivalSpawnCd -= dt;
      if (rivalSpawnCd <= 0) {
        // It gets desperate (spawns faster) once its tower is under half.
        const desperate = rivalGuard < 0.5 ? 0.9 : 1;
        rivalSpawnCd = Math.max(tun.factoryLaneRivalMinGapS(), tun.factoryLaneRivalGapS() - phaseT * 0.006) * desperate;
        rivalSpawnCount++;
        if (enemies.length < MAX_ENEMIES) {
          const mega = rivalSpawnCount % 7 === 0;
          enemies.push(makeFactoryUnit('rival', FACTORY_RIVAL_GATE_X, (rivalSpawnCount % 3) - 1, mega, false));
          spawnDebrisBurst(FACTORY_RIVAL_GATE_X, 1.05, CONVEYOR_Z, 3, 'sparkle', ['#ff3b5c', '#ffffff'], 3.6, 0.8);
        }
      }
    }

    // Tug-of-war pressure: the closer your front line sits to the rival's gate, the faster its tower crumbles.
    if (isLaneWar) {
      let front = -Infinity;
      for (const e of enemies) if (e.state === 'approach' && e.side !== 'rival' && e.x > front) front = e.x;
      const mid = (FACTORY_PRESS_X + FACTORY_RIVAL_GATE_X) / 2;
      laneFront = Number.isFinite(front) ? front : FACTORY_PRESS_X;
      const pressure = Math.max(0, Math.min(1, (laneFront - mid) / (FACTORY_RIVAL_GATE_X - 0.6 - mid)));
      if (rivalBonkedS <= 0 && pressure > 0) {
        rivalGuard = Math.max(0, rivalGuard - dt * tun.factoryLanePressureDps() * pressure);
        if (rivalGuard <= 0) {
          rivalBonkedS = 3;
          score += 600;
          hype = Math.min(100, hype + 18);
          ratingsPct = Math.min(100, ratingsPct + 4);
          happyS = Math.max(happyS, 1);
          cameraShake = Math.max(cameraShake, 0.55);
          cameraZoomPunch = Math.max(cameraZoomPunch, 0.9);
          hitstopS = Math.max(hitstopS, 0.06);
          triggerImpactFrame(0.07, '#ffd836');
          spawnDebrisBurst(FACTORY_RIVAL_X, 1.8, CONVEYOR_Z, 22, 'confetti', CONFETTI_COLORS, 8.4, 1.3);
          spawnImpact(FACTORY_RIVAL_X, 2.8, CONVEYOR_Z, 'crash', '#ffd836', { word: 'OVERPOWERED!!', accent: '#ff3b5c', ringRadius: 3.4, size: 1.5 });
          pushCue('announce', { text: 'OVERPOWERED!!', intensity: 1 });
          pushCrowd('cheer', 0.5);
          for (const o of enemies) if (o.state === 'approach' && o.side === 'rival') knockFactoryUnit(o, 1);
          finishWave();
          return;
        }
      }
    }

    // Glove position this tick and last tick (for a swept hit test, so fast spins never tunnel through units).
    const gx0 = FACTORY_RIVAL_X + Math.cos(prevRivalAngle) * FACTORY_GLOVE_R;
    const gz0 = CONVEYOR_Z + Math.sin(prevRivalAngle) * FACTORY_GLOVE_R;
    const gx1 = FACTORY_RIVAL_X + Math.cos(rivalAngle) * FACTORY_GLOVE_R;
    const gz1 = CONVEYOR_Z + Math.sin(rivalAngle) * FACTORY_GLOVE_R;
    const gloveLive = rivalBonkedS <= 0;

    for (const e of enemies) {
      if (e.state !== 'approach') continue;
      const isRivalUnit = e.side === 'rival';
      e.hitCooldown = Math.max(0, e.hitCooldown - dt);
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      e.squash += (1 - e.squash) * Math.min(1, dt * 8);
      e.wobble += dt * (isHeavy ? 8 : 13);
      const speed = def.speed * (isRivalUnit ? tun.factoryLaneRivalSpeed() : e.isGolden ? 1.05 : 1.0);
      let step = (isRivalUnit ? -speed : speed) * dt;
      if (isLaneWar) {
        // Recoil after a bump, and queue up behind the unit ahead in the same lane (creep-wave look).
        if (e.hitCooldown > 0.15) step = 0;
        for (const o of enemies) {
          if (o === e || o.state !== 'approach' || o.side !== e.side || Math.abs(o.z - e.z) > 0.3) continue;
          const gap = isRivalUnit ? e.x - o.x : o.x - e.x;
          if (gap > 0 && gap < 1.05) step = 0;
        }
      }
      e.x += step;
      e.y = 0.48 + (isHeavy ? Math.max(0, Math.sin(e.wobble)) * 0.14 : Math.abs(Math.sin(e.wobble)) * 0.35);

      if (isRivalUnit) {
        // Rival unit reached your press: it jams the stamp (setback, never a game over).
        if (e.x <= FACTORY_PRESS_X + 0.4) {
          knockFactoryUnit(e, 1);
          factoryCharge = Math.max(0, factoryCharge - 0.35);
          laneJams++;
          combo = 0;
          cameraShake = Math.max(cameraShake, 0.22);
          if (factoryWordCd <= 0) {
            factoryWordCd = 0.8;
            spawnImpact(FACTORY_PRESS_X, 2.0, CONVEYOR_Z, 'crash', '#ff3b5c', { word: 'JAMMED!', accent: '#ffffff', ringRadius: 1.6, size: 0.95 });
          }
          pushCue('bonk');
        }
        continue;
      }

      // Lane clash: your unit meets a rival unit on the belt and both take a hit.
      if (isLaneWar) {
        for (const o of enemies) {
          if (o.state !== 'approach' || o.side !== 'rival' || o.hitCooldown > 0) continue;
          if (Math.abs(o.x - e.x) > (o.r + e.r) * 0.95 || Math.abs(o.z - e.z) > 1.0) continue;
          e.hp -= 1;
          o.hp -= 1;
          e.hitFlash = 1;
          o.hitFlash = 1;
          e.hitCooldown = 0.38;
          o.hitCooldown = 0.38;
          const mx = (e.x + o.x) / 2;
          spawnDebrisBurst(mx, 1.0, e.z, 4, 'feather', ['#ffffff', '#ffe02e', '#ff3b5c'], 4.2, 0.8);
          if (o.hp <= 0) {
            knockFactoryUnit(o, 1);
            laneClashWins++;
            score += 40;
          } else {
            o.x += 0.4;
            o.squash = 0.7;
          }
          if (e.hp <= 0) {
            knockFactoryUnit(e, -1);
          } else {
            e.x -= 0.4;
            e.squash = 0.7;
          }
          if (factoryWordCd <= 0) {
            factoryWordCd = 0.7;
            spawnImpact(mx, 1.8, e.z, 'slap', '#ffd836', { word: 'CLASH!', accent: '#ff3b5c', ringRadius: 1.2, size: 0.8 });
          }
          pushCue('hit', { hitStyle: 'boing', combo, rpm: Math.round(spinSpeedRpm) });
          break;
        }
        if (e.state !== 'approach') continue;
      }

      // The rival's glove sweeps across the front of its arena and swats whatever it passes.
      if (gloveLive && e.hitCooldown <= 0 && e.x >= FACTORY_RIVAL_X - FACTORY_GLOVE_R - 0.9) {
        const reach = e.r + 0.75;
        if (segmentPointDist(gx0, gz0, gx1, gz1, e.x, e.z) <= reach) {
          e.hitCooldown = 0.5;
          e.hp -= isLaneWar ? 3 : 1;
          e.hitFlash = 1;
          if (e.hp <= 0) {
            knockFactoryUnit(e, -1);
            rivalBlocks++;
            if (factoryWordCd <= 0) {
              factoryWordCd = 0.6;
              spawnImpact(e.x, 1.35, e.z, isHeavy ? 'slash' : 'slap', '#ff3b5c', { word: 'BLOCKED!', accent: '#ffffff', ringRadius: 1.5, size: 0.9 });
            }
            pushCue('bonk');
            continue;
          }
          // Armored Mega Unit shrugs off the rival's weapon and keeps barreling forward!
          e.squash = 0.68;
          cameraShake = Math.max(cameraShake, 0.2);
          spawnDebrisBurst(e.x, 1.2, e.z, 6, 'can', ['#ff2e55', '#29b6ff', '#ffd836'], 5.8, 1.0);
          spawnImpact(e.x, 1.5, e.z, 'sparkle', '#ffd836', { word: 'ARMOR!!', accent: '#ffffff', ringRadius: 1.9, size: 1.05 });
          pushCue('hit', { hitStyle: 'clang', combo, rpm: Math.round(spinSpeedRpm) });
        }
      }

      // BREACHED!! The unit got past the glove and smashed into the rival.
      if (e.x >= FACTORY_RIVAL_X - 0.5) {
        knockFactoryUnit(e, 1);
        conveyorCuts++;
        checkLinearRecordMilestone(FACTORY_RIVAL_X, 2.2, CONVEYOR_Z);
        waveKos++;
        totalKos++;
        combo++;
        if (combo > bestCombo) bestCombo = combo;
        const stunned = rivalBonkedS > 0;
        score += (e.isGolden ? 420 : 240) + (stunned ? 120 : 0);
        hype = Math.min(100, hype + 8);
        ratingsPct = Math.min(100, ratingsPct + 1.6);
        happyS = Math.max(happyS, 0.6);
        if (!stunned) {
          const dmg = isLaneWar
            ? (e.isGolden ? 1.4 : 1) * tun.factoryLaneTowerDmg()
            : (isHeavy ? (e.isGolden ? 0.34 : 0.22) : 0.085) * (inFrenzy ? 1.2 : 1);
          rivalGuard = Math.max(0, rivalGuard - dmg);
          rivalFlinchS = 0.18;
        }
        cameraShake = Math.max(cameraShake, isHeavy ? 0.4 : 0.18);
        cameraZoomPunch = Math.max(cameraZoomPunch, isHeavy ? 0.6 : 0.25);
        spawnDebrisBurst(FACTORY_RIVAL_X, 1.45, CONVEYOR_Z, 6, 'star', ['#ffd836', '#ff3b7d', '#ffffff'], 6.2, 1.0);
        spawnDebrisBurst(FACTORY_RIVAL_X, 1.6, CONVEYOR_Z, 5, 'coin', ['#ffd836', '#fff599'], 5.8, 1.0);
        const bossWord =
          isBossSiege && (conveyorCuts === 3 || conveyorCuts === 6)
            ? 'SHIELD CRACKED!!'
            : isBossSiege && conveyorCuts >= 8
              ? 'EMPEROR K.O.!!'
              : null;
        if (bossWord || factoryWordCd <= 0) {
          factoryWordCd = 0.45;
          spawnImpact(FACTORY_RIVAL_X, 2.1, CONVEYOR_Z, 'crash', '#ffd836', {
            word: bossWord ?? (isHeavy ? 'CRUSHED!!' : 'BREACHED!!'),
            accent: '#ff3b7d',
            ringRadius: isBossSiege ? 3.4 : 2.2,
            size: isBossSiege ? 1.5 : 1.1,
          });
        }
        if (bossWord === 'SHIELD CRACKED!!') {
          pushCue('boss_phase');
        } else {
          pushCue('golden', { hitStyle: isHeavy ? 'smash' : 'boing', combo, rpm: Math.round(spinSpeedRpm) });
        }
        pushCrowd('cheer', 1.6);

        // Guard (or tower) broken: the big payoff moment.
        if (!stunned && rivalGuard <= 0) {
          rivalBonkedS = isLaneWar ? 3 : tun.factoryGuardBreakS();
          score += 600;
          hype = Math.min(100, hype + 18);
          ratingsPct = Math.min(100, ratingsPct + 4);
          happyS = Math.max(happyS, 1);
          cameraShake = Math.max(cameraShake, 0.55);
          cameraZoomPunch = Math.max(cameraZoomPunch, 0.9);
          hitstopS = Math.max(hitstopS, 0.06);
          triggerImpactFrame(0.07, '#ffd836');
          spawnDebrisBurst(FACTORY_RIVAL_X, 1.8, CONVEYOR_Z, 22, 'confetti', CONFETTI_COLORS, 8.4, 1.3);
          const word = isLaneWar ? 'OVERPOWERED!!' : 'GUARD BROKEN!!';
          if (!isLaneWar) guardBreaks++;
          spawnImpact(FACTORY_RIVAL_X, 2.8, CONVEYOR_Z, 'crash', '#ffd836', { word, accent: '#ff3b5c', ringRadius: 3.4, size: 1.5 });
          pushCue('announce', { text: word, intensity: 1 });
          pushCrowd('cheer', 0.5);
          if (isLaneWar) {
            // The rival's tower is down: clear its units off the belt and bank the win.
            for (const o of enemies) if (o.state === 'approach' && o.side === 'rival') knockFactoryUnit(o, 1);
            finishWave();
            return;
          }
        }
        if (isBossSiege && conveyorCuts * bossEffortMean() >= 8 && !bossDefeatedThisWave) {
          markBossDefeated();
          pushCue('announce', { text: 'EMPEROR K.O.!!', intensity: 1 });
          finishWave();
          return;
        }
      }
    }
  }

  function seedLauncherPins(): void {
    const setup = launchShotIndex % 3;
    const makeTarget = (
      kind: EnemyId,
      px: number,
      dz: number,
      scale: number,
      variant: number,
    ): EnemyState => ({
      id: nextEntityId++,
      kind,
      variant,
      x: px,
      z: CONVEYOR_Z + dz,
      y: 0.35,
      r: 0.55 * scale,
      hp: 1,
      maxHp: 1,
      facing: Math.PI,
      wobble: ctx.rng() * TWO_PI,
      state: 'approach',
      deathMode: 'launch',
      moveStyle: 'march',
      isGolden: midRushRemainingS > 0,
      orbitAngle: 0,
      orbitLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinV: 0,
      rotY: -Math.PI / 2,
      rotX: 0,
      scale,
      squash: 0.72,
      blush: 0,
      hitFlash: 0,
      hitCooldown: 0,
      armorStage: 1,
      scrubbed: false,
      knockLife: 0,
      clingAngle: 0,
      isBoss: false,
      clusterId: 0,
    });

    if (currentPairing.id === 'slingshot_balloons') {
      // Rapid-Fire Swarm Balloon Blitz: 7 festive rainbow balloon targets!
      const coords = [
        [3.95, 0, 0],
        [4.45, -0.78, 1],
        [4.45, 0.78, 2],
        [4.95, -1.25, 3],
        [4.95, 0, 4],
        [4.95, 1.25, 0],
        [5.45, 0, 1],
      ] as const;
      for (const [px, dz, v] of coords) {
        if (enemies.length >= MAX_ENEMIES) break;
        enemies.push(makeTarget('balloon_animals', px, dz, 1.0, (v + launchShotIndex) % 5));
      }
      return;
    }

    if (setup === 1) {
      // Setup 2: 3-Machine Retro Soda Vending Pyramid!
      const coords = [
        [4.15, 0, 0],
        [5.05, -0.82, 1],
        [5.05, 0.82, 2],
      ] as const;
      for (const [px, dz, v] of coords) {
        if (enemies.length >= MAX_ENEMIES) break;
        enemies.push(makeTarget('vending', px, dz, 0.78, v));
      }
      return;
    }

    if (setup === 2) {
      // Setup 3: Cardboard Duckzilla Target flanked by rubber ducks!
      if (enemies.length < MAX_ENEMIES) enemies.push(makeTarget('duckzilla', 4.75, 0, 0.68, 0));
      for (const [px, dz, v] of [[4.05, -0.85, 0], [4.05, 0.85, 1]] as const) {
        if (enemies.length >= MAX_ENEMIES) break;
        enemies.push(makeTarget('ducks', px, dz, 1.0, v));
      }
      return;
    }

    // Setup 1: Classic 6-Pin Bowling Pyramid!
    const coords = [
      [3.9, 0],
      [4.55, -0.58],
      [4.55, 0.58],
      [5.2, -1.12],
      [5.2, 0],
      [5.2, 1.12],
    ] as const;
    for (const [px, dz] of coords) {
      if (enemies.length >= MAX_ENEMIES) break;
      enemies.push(makeTarget('pins', px, dz, 1.05, 0));
    }
  }

  function spawnClimbPiano(): void {
    const isEspresso = currentPairing.id === 'espresso_press';
    // Hoist the detailed 3D Grand Piano (piano_hoist) or gleaming Cafe Espresso Cart (espresso_press)!
    const pianoVariant = WINCH_CATCH_CATALOG.findIndex((c) => c.id === 'grand_piano');
    enemies = enemies.filter((e) => e.state === 'knocked');
    enemies.push({
      id: nextEntityId++,
      kind: isEspresso ? 'vending' : 'sea_catch',
      variant: isEspresso ? 2 : pianoVariant >= 0 ? pianoVariant : 7,
      x: -2.35,
      z: CONVEYOR_Z,
      y: 0.45,
      r: isEspresso ? 0.92 : 1.05,
      hp: 1,
      maxHp: 1,
      facing: 0,
      wobble: 0,
      state: 'approach',
      deathMode: 'launch',
      moveStyle: 'stomp',
      isGolden: false,
      orbitAngle: 0,
      orbitLife: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinV: 0,
      rotY: isEspresso ? 0.45 : 0.28,
      rotX: 0,
      scale: isEspresso ? 0.95 : 1.15,
      squash: 1,
      blush: 0,
      hitFlash: 0,
      hitCooldown: 0,
      armorStage: 1,
      scrubbed: false,
      knockLife: 0,
      clingAngle: 0,
      isBoss: false,
      clusterId: 0,
    });
  }

  /**
   * Waiter on a Bike Tightrope (`waiter_tightrope`):
   * Steady Z2/Z3 precision cadence (76–94 RPM) keeps the towering dinner platter dead-level on the circus high-wire!
   */
  function updateBalanceTightrope(dt: Seconds, dRevs: number, cadence: number, _ftpFraction: number): void {
    const band = activeCadenceBand();
    const targetMid = band.cueRpm;
    const inSpinUpGrace = phaseT < tun.spinUpGraceS();
    balanceWobbleCd = Math.max(0, balanceWobbleCd - dt);
    // The act gets harder the longer it runs: 0 at the start, 1 when the normal wave time is up, then +1 every
    // `balanceEncoreRampS` of encore, so gusts eventually beat a rider who doesn't counter them with cadence.
    const mainRamp = Math.min(1, phaseT / Math.max(1, balanceBaseS));
    const encoreS = balanceEncore ? Math.max(0, phaseT - balanceBaseS) : 0;
    if (encoreS > bestEncoreS) bestEncoreS = encoreS;
    const encoreRamp = encoreS / tun.balanceEncoreRampS();
    const ramp = Math.min(9, (mainRamp + encoreRamp) * tun.balanceRamp());
    balanceSweet = Math.max(0.1, 0.48 - ramp * 0.06);
    const dropAt = Math.max(0.24, 0.82 - ramp * 0.07);
    // Encore wobble: a random lurch picked every ~0.6 s that grows with encore time. Reaction lag means even a
    // rider who counters every gust perfectly eventually loses the platter.
    balanceJitterT -= dt;
    if (balanceJitterT <= 0) {
      balanceJitterT = 0.45 + ctx.rng() * 0.35;
      balanceJitterTarget = (ctx.rng() * 2 - 1) * encoreS * tun.balanceEncoreJitter();
    }
    balanceJitter += (balanceJitterTarget - balanceJitter) * Math.min(1, dt * 3);

    beltSpeed = cadence >= 25 ? 1.8 + (cadence / 90) * 1.8 : 0.3;
    beltOffset = (beltOffset + beltSpeed * dt) % 1.0;

    // Mid-wave Circus Wind Gusts! Gently nudges tray tilt left/right so the rider shifts cadence ±5 RPM to counter!
    if (!inSpinUpGrace) {
      windTimer -= dt;
      if (windTimer <= 0) {
        if (windDir === 0) {
          windDir = (windFlip > 0 ? 1 : -1) as -1 | 1;
          windFlip = -windFlip;
          windTimer = balanceEncore ? 4 + ctx.rng() * 2.5 : 5.5;
          spawnImpact(0, 3.8, CONVEYOR_Z, 'wind', '#7ceeff', {
            word: windDir < 0 ? '← CIRCUS GUST!!' : 'CIRCUS GUST!! →',
            accent: '#ffffff',
            ringRadius: 2.3,
            size: 1.15,
          });
          pushCue('hit', { hitStyle: 'gust', combo, rpm: Math.round(spinSpeedRpm) });
        } else {
          windDir = 0;
          windTimer = (currentPairing.id === 'tightrope_teacups' ? 4.4 : 6.5) * Math.max(0.45, 1 - ramp * 0.15);
        }
      }
      if (windDir !== 0 && Math.floor(t * 8) !== Math.floor((t - dt) * 8)) {
        spawnDebrisBurst(-windDir * 5.2, 2.8 + (ctx.rng() - 0.5) * 1.4, CONVEYOR_Z, 1, 'feather', ['#ffffff', '#aef7ff'], 2.4, 0.9, {
          vx: windDir * 8.5,
          vz: 0,
        });
      }
    }

    // Target tilt: negative = too slow (leaning left), positive = too fast (leaning right), 0 = dead-center!
    // The sine sway and gusts are visible (the lean cue counters them, see balanceLeanRpm); the encore jitter isn't.
    balanceVisibleSway = Math.sin(t * (1.7 + Math.min(4, ramp) * 0.5)) * (0.1 + ramp * 0.05) + windDir * (0.22 + ramp * 0.07 + (balanceEncore ? tun.balanceEncoreGust() : 0));
    const sway = balanceVisibleSway + balanceJitter;
    const rawTilt = inSpinUpGrace
      ? sway * 0.4
      : Math.max(-1, Math.min(1, (cadence - targetMid) / 22 + sway));
    balanceTilt += (rawTilt - balanceTilt) * Math.min(1, dt * 4.5);

    const inSweet = Math.abs(balanceTilt) <= balanceSweet && (cadence >= band.rpmMin - 4 || dRevs > 0.01);
    if (inSweet) {
      balanceHoldS += dt;
      sawdustEmitAccum += dt * 3.2;
      if (sawdustEmitAccum >= 1) {
        sawdustEmitAccum -= 1;
        spawnDebrisBurst(0, 3.2 + balanceStack * 0.22, CONVEYOR_Z, 1, 'sparkle', ['#ffd836', '#ffffff'], 2.4, 0.8);
      }
      // Every 3.4s of smooth tightrope balance stacks another fancy course!
      // Encore courses take longer to earn, so a slipping act can't simply re-stack its way out.
      const holdForCourse = 3.4 * (1 + encoreRamp);
      if (balanceHoldS >= holdForCourse) {
        balanceHoldS -= holdForCourse;
        balanceStack = Math.min(balanceEncore ? BALANCE_MAX_STACK : 6, balanceStack + 1);
        conveyorCuts++;
        checkLinearRecordMilestone(0, 3.3, CONVEYOR_Z);
        waveKos++;
        totalKos++;
        combo++;
        if (combo > bestCombo) bestCombo = combo;
        score += 240 + balanceStack * 40;
        hype = Math.min(100, hype + 10);
        ratingsPct = Math.min(100, ratingsPct + 2.2);
        happyS = Math.max(happyS, 0.85);
        cameraZoomPunch = Math.max(cameraZoomPunch, 0.38);
        spawnDebrisBurst(0, 3.3, CONVEYOR_Z, 10, 'star', ['#ffd836', '#ffffff', '#ff4da6'], 5.8, 1.1);
        spawnImpact(0, 3.4, CONVEYOR_Z, 'sparkle', '#ffd836', {
          word: balanceStack >= 5 ? 'PERFECT BALANCE!!' : 'COURSE UP!!',
          accent: '#ffffff',
          ringRadius: 2.2,
          size: 1.15,
        });
        pushCue('golden', { hitStyle: 'clang', combo, rpm: Math.round(spinSpeedRpm) });
        pushCrowd('applause', 1.8);
      }
    } else if (!inSpinUpGrace && Math.abs(balanceTilt) >= dropAt && balanceWobbleCd <= 0) {
      // Strayed too far slow or fast — a porcelain plate tumbles off with comedy clatter (no Game Over!)
      balanceWobbleCd = balanceEncore ? 1.0 : 2.1;
      balanceHoldS = Math.max(0, balanceHoldS - 1.2);
      // Main act: the last plate is glued on (no game over). Encore: drop the last one and the act is over.
      balanceStack = Math.max(balanceEncore ? 0 : 1, balanceStack - 1);
      combo = 0;
      bonkedS = Math.max(bonkedS, 0.45);
      cameraShake = Math.max(cameraShake, 0.25);
      const side = balanceTilt < 0 ? -1 : 1;
      spawnDebrisBurst(side * 0.65, 3.1, CONVEYOR_Z, 8, 'shard', ['#ffffff', '#e8f2ff', '#ffd836'], 6.2, 1.1, {
        vx: side * 4.5,
        vz: 0,
      });
      spawnImpact(side * 0.5, 3.2, CONVEYOR_Z, 'crash', '#ff5c26', {
        word: balanceTilt < 0 ? 'TOO SLOW!!' : 'TOO FAST!!',
        accent: '#ffffff',
        ringRadius: 1.8,
        size: 1.0,
      });
      pushCue('hit', { hitStyle: 'plate_smash', combo: 0, rpm: Math.round(spinSpeedRpm) });
      pushCue('bonk');
      pushCrowd('oof', 1.4);
      if (balanceEncore && balanceStack <= 0) {
        spawnImpact(0, 3.6, CONVEYOR_Z, 'crash', '#ff3b5c', { word: 'PLATTER DOWN!!', accent: '#ffffff', ringRadius: 2.6, size: 1.3 });
        pushCrowd('applause', 1.2);
        finishWave();
      }
    }
  }

  /** Normal wave time is up on the tightrope: with plates still up, the show goes on until they fall. */
  function startBalanceEncore(): boolean {
    if (balanceEncore || balanceStack < 2 || tun.balanceEncoreMaxS() <= 0) return false;
    balanceEncore = true;
    waveDuration = phaseT + tun.balanceEncoreMaxS();
    phaseDuration = waveDuration;
    spawnImpact(0, 3.8, CONVEYOR_Z, 'sparkle', '#ffd836', { word: 'ENCORE!! KEEP THEM UP!', accent: '#ffffff', ringRadius: 2.6, size: 1.25 });
    pushCue('announce', { text: 'ENCORE!', intensity: 0.9 });
    pushCrowd('cheer', 1.6);
    return true;
  }

  /**
   * Bike-Powered Carnival Slingshot (`bike_slingshot`):
   * Pedal hard to draw the elastic slingshot bands 0 -> 100%, auto-launching giant comic projectiles downrange into bowling pins!
   */
  function updateBikeLauncher(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const turboBoost = midRushRemainingS > 0 ? 1.3 : 1.0;

    if (launchReloadS > 0) {
      launchReloadS = Math.max(0, launchReloadS - dt);
      if (launchReloadS <= 0) {
        seedLauncherPins();
      }
      return;
    }

    if (launchFlight > 0) {
      launchFlight = Math.min(1, launchFlight + dt * 2.1);
      if (launchFlight >= 1) {
        // BOOM!! Giant projectile obliterates the pin cluster on the right (x ≈ +4.6)!
        launchFlight = 0;
        launchCharge = 0;
        launchReloadS = 0.85;
        launchShotIndex++;
        conveyorCuts++;
        checkLinearRecordMilestone(4.6, 2.1, CONVEYOR_Z);
        waveKos += 6;
        totalKos += 6;
        combo++;
        if (combo > bestCombo) bestCombo = combo;
        score += midRushRemainingS > 0 ? 640 : 420;
        hype = Math.min(100, hype + 18);
        ratingsPct = Math.min(100, ratingsPct + 3.5);
        happyS = Math.max(happyS, 0.95);
        cameraShake = Math.max(cameraShake, 0.52);
        cameraZoomPunch = Math.max(cameraZoomPunch, 0.85);
        hitstopS = Math.max(hitstopS, 0.05);
        triggerImpactFrame(0.065, '#ffd836');
        for (const e of enemies) {
          if (e.state === 'approach') {
            e.state = 'knocked';
            e.knockLife = 0;
            e.vx = 9 + ctx.rng() * 5;
            e.vy = 8.5 + ctx.rng() * 4.5;
            e.vz = (ctx.rng() - 0.5) * 9;
            e.spinV = (ctx.rng() < 0.5 ? -1 : 1) * 18;
          }
        }
        spawnDebrisBurst(4.6, 1.4, CONVEYOR_Z, 18, 'confetti', CONFETTI_COLORS, 9.2, 1.25);
        spawnDebrisBurst(4.6, 1.6, CONVEYOR_Z, 10, 'star', ['#ffd836', '#ff3b7d', '#ffffff'], 7.6, 1.15);
        spawnImpact(4.6, 2.2, CONVEYOR_Z, 'crash', '#ffd836', {
          word: midRushRemainingS > 0 ? 'MEGA SHOT!!' : 'STRIKE!!',
          accent: '#ff3b5c',
          ringRadius: 3.4,
          size: 1.45,
        });
        pushCue('golden', { hitStyle: 'strike', combo, rpm: Math.round(spinSpeedRpm) });
        pushCrowd('cheer', 1.8);
      }
      return;
    }

    // Wind back the slingshot elastic bands on active pedaling!
    const active = cadence >= 30 || dRevs > 0.008;
    if (active) {
      const swarmMult = currentPairing.weightClass === 'swarm' ? 1.45 : 1.0;
      const chargeRate = (0.14 + (cadence / 100) * 0.16 + ftpFraction * 0.12) * turboBoost * swarmMult;
      launchCharge = Math.min(1, launchCharge + chargeRate * dt);
      sawdustEmitAccum += dt * (2.5 + launchCharge * 4.5);
      if (sawdustEmitAccum >= 1) {
        sawdustEmitAccum -= 1;
        spawnDebrisBurst(-2.4, 1.5, CONVEYOR_Z, 1, 'sparkle', ['#ffd836', '#ff5c26'], 3.2, 0.75);
        pushCue('hit', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
      }
      if (launchCharge >= 1) {
        // AUTO-FIRE!!
        launchFlight = 0.02;
        cameraShake = Math.max(cameraShake, 0.22);
        spawnImpact(-1.8, 2.1, CONVEYOR_Z, 'wind', '#00f0ff', {
          word: 'FIRE!!',
          accent: '#ffd836',
          ringRadius: 2.0,
          size: 1.1,
        });
        pushCue('hit', { hitStyle: 'twang', combo, rpm: Math.round(spinSpeedRpm) });
      }
    } else {
      // Elastic tension relaxes gently if you coast completely
      launchCharge = Math.max(0, launchCharge - dt * 0.12);
    }
  }

  /**
   * Bike-Powered Piano Hoist Climb (`piano_hoist`):
   * Heavy torque grind hauling a dangling Grand Piano vertically up a cartoon apartment tower!
   */
  /** Rope tug foes, one bigger per round you win (the last one repeats). */
  const TUG_FOES = [
    { heave: 'QUACK-HEAVE!!', splash: 'DUCK PILE-UP!!', next: 'NEXT UP: PIGGY BANKS!' },
    { heave: 'OINK-HEAVE!!', splash: 'PIGS IN MUD!! (THEY LOVE IT)', next: 'NEXT UP: DUCKZILLA!!' },
    { heave: 'KAIJU HEAVE!!', splash: 'DUCKZILLA DOWN!!', next: 'GOLDEN DUCKZILLA?!' },
    { heave: 'GOLDEN HEAVE!!', splash: 'SOLID GOLD MUD BATH!!', next: 'IT CAME BACK!!' },
  ] as const;
  const tugFoe = (): number => Math.min(TUG_FOES.length - 1, conveyorCuts);

  /**
   * Rope Tug-of-War (`rope_tug`): you pull a rope over a county-fair mud pit against an escalating card of foes
   * (rubber-duck conga → piggy-bank team → Duckzilla → golden Duckzilla). Your pull mixes power
   * (vs. the stage target) with cadence (vs. the cue), so ERG riders can still surge with cadence. The rival pulls
   * steadily and telegraphs HEAVEs. Drag the foe into the pit to win a round (a bigger foe steps up); get dragged
   * in and you eat mud (no game over).
   */
  function updateRopeTug(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const inSpinUpGrace = phaseT < tun.spinUpGraceS();
    beltSpeed = 0;
    rivalAngle = wrapAngle(rivalAngle + dt * (4 + tugRivalForce * 6 + (tugHeave === 2 ? 5 : 0)));

    if (tugResetS > 0) {
      // Between rounds: the loser climbs out of the mud while the rope eases back to the middle.
      tugResetS = Math.max(0, tugResetS - dt);
      tugPos += (0 - tugPos) * Math.min(1, dt * 1.6);
      tugVel = 0;
      // The rider keeps pulling between rounds (held effort carries into the next round); only the rival resets.
      tugRivalForce = 0;
      winchTension = Math.max(0, winchTension - dt * 2);
      if (tugResetS === 0) {
        const wonLast = tugSplash === 'rival';
        tugSplash = null;
        tugPos = 0;
        tugHeaveCd = Math.max(tugHeaveCd, 3);
        const intro = wonLast && conveyorCuts > 0 ? TUG_FOES[Math.min(TUG_FOES.length - 1, conveyorCuts - 1)]!.next : 'PULL!';
        spawnImpact(0, 3.2, CONVEYOR_Z, 'sparkle', '#ffd836', { word: intro, accent: '#ffffff', ringRadius: 1.8, size: 1.1 });
        pushCue('announce', { text: 'PULL!', intensity: 0.7 });
      }
      return;
    }

    // Rider pull = held effort: power / target (ERG-only: cadence over the cue, since ERG holds the watts), capped at
    // `tugPullMax` and followed over `tugHoldS`, so a brief spike counts for less than power held through a HEAVE.
    // Spinning out over the grind band slips the rope (heavy act: shift up and grind).
    const erg = ergOnlyTrainer();
    const pedaling = cadence >= 20 || dRevs > 0.004;
    const cap = cueSpec().hi;
    const slipping = pedaling && cap !== undefined && cadence > cap + 2;
    // ERG-only (ERG holds the target watts): riding the band is a full on-target pull; cadence over the cue only
    // counts as a surge while the HEAVE! call is live.
    const ergCue = currentPairing.cueRpm;
    const effortRaw = erg
      ? tugHeave > 0
        ? 1 + (cadence / Math.max(30, ergCue) - 1) * tun.tugErgGain()
        : cadence >= currentPairing.rpmMin ? 1.03 : 1.03 * cadence / Math.max(30, currentPairing.rpmMin)
      : ftpFraction / waveTargetFtpNow();
    const effort = !pedaling ? 0 : slipping ? Math.min(1, Math.max(0, effortRaw)) * tun.tugSlip() : Math.max(0, Math.min(tun.tugPullMax(), effortRaw));
    tugRiderForce += (effort - tugRiderForce) * (1 - Math.exp(-dt / Math.max(0.05, tun.tugHoldS())));
    tugSlipWordCd = Math.max(0, tugSlipWordCd - dt);
    if (slipping && tugSlipWordCd <= 0 && !inSpinUpGrace) {
      tugSlipWordCd = 3.5;
      spawnImpact(TUG_RIDER_HOME_X + tugPos * TUG_TRAVEL, 2.6, CONVEYOR_Z, 'slap', '#ff9500', { word: 'SLIPPING! GRIND!', accent: '#ffffff', ringRadius: 1.4, size: 0.9 });
    }

    // Rival heaves: wind-up telegraph (1.4 s) -> heave -> recover.
    if (!inSpinUpGrace) {
      if (tugHeave === 0) {
        tugHeaveCd -= dt;
        if (tugHeaveCd <= 0) {
          tugHeave = 1;
          tugHeaveT = 1.4;
          spawnImpact(TUG_RIVAL_HOME_X, 3.4, CONVEYOR_Z, 'crash', '#ff9500', { word: 'BRACE!', accent: '#ffffff', ringRadius: 1.6, size: 1.0 });
          pushCue('announce', { text: 'BRACE!', intensity: 0.75 });
          pushCrowd('ooh', 1.5);
        }
      } else {
        tugHeaveT -= dt;
        if (tugHeaveT <= 0) {
          if (tugHeave === 1) {
            tugHeave = 2;
            tugHeaveT = tun.tugHeaveS();
            cameraShake = Math.max(cameraShake, 0.22);
            spawnImpact(TUG_RIVAL_HOME_X + tugPos * TUG_TRAVEL, 3.0, CONVEYOR_Z, 'slap', '#ff3b5c', {
              word: TUG_FOES[tugFoe()]!.heave,
              accent: '#ffffff',
              ringRadius: 2.0,
              size: 1.25,
            });
            pushCue('hit', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
          } else {
            tugHeave = 0;
            tugHeaveCd = tun.tugHeaveGapS() * (0.8 + ctx.rng() * 0.4);
          }
        }
      }
    }
    const foeBonus = tugFoe() * tun.tugFoeStep();
    const steady = tun.tugRivalPull() + foeBonus;
    const heaving = tugHeave === 2 ? tun.tugHeavePull() + foeBonus : tugHeave === 1 ? steady * 0.9 : steady;
    tugRivalForce = inSpinUpGrace ? Math.min(heaving, tugRiderForce) : heaving + Math.sin(t * 2.3) * 0.03;

    // Rope travel: the bigger pull wins ground; a little inertia so it reads as heavy.
    const target = (tugRivalForce - tugRiderForce) * tun.tugRate();
    tugVel += (target - tugVel) * Math.min(1, dt * 3);
    tugPos = Math.max(-1, Math.min(1, tugPos + tugVel * dt));
    winchTension = Math.max(0, Math.min(1, (tugRiderForce + tugRivalForce) * 0.42));

    // Creaks, rope strain and mud flecks from the rear wheels while the rope is tight.
    tugCreakAccum += dt * (1.5 + winchTension * 3);
    if (tugCreakAccum >= 1 && pedaling) {
      tugCreakAccum -= 1;
      const riderRearX = -TUG_RIVAL_HOME_X + tugPos * TUG_TRAVEL + 0.85;
      spawnDebrisBurst(riderRearX - 1.6, 0.25, CONVEYOR_Z, 1, 'mud', ['#5c3a21', '#7a5030'], 2.2, 0.7, { vx: -2.5, vz: 0 });
      if (Math.abs(tugVel) > 0.06) pushCue('hit', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
    }

    if (tugPos <= -1) {
      // The foe slides into the pit: round won!
      const foe = tugFoe();
      const splashWord = TUG_FOES[foe]!.splash;
      tugBestFoe = Math.max(tugBestFoe, foe + 1);
      conveyorCuts++;
      checkLinearRecordMilestone(TUG_PIT_HALF * 0.3, 2.4, CONVEYOR_Z);
      waveKos++;
      totalKos++;
      combo++;
      if (combo > bestCombo) bestCombo = combo;
      score += 420 + conveyorCuts * 80;
      hype = Math.min(100, hype + 16);
      ratingsPct = Math.min(100, ratingsPct + 3.5);
      happyS = Math.max(happyS, 1.1);
      cameraShake = Math.max(cameraShake, 0.4);
      cameraZoomPunch = Math.max(cameraZoomPunch, 0.7);
      hitstopS = Math.max(hitstopS, 0.05);
      triggerImpactFrame(0.06, '#ffd836');
      spawnDebrisBurst(TUG_PIT_HALF * 0.4, 0.5, CONVEYOR_Z, 18, 'mud', ['#5c3a21', '#3d2514', '#7a5030'], 7.5, 1.3);
      spawnFloorMess(TUG_PIT_HALF * 0.4, CONVEYOR_Z + 1.2, '#5c3a21', 1.3);
      spawnImpact(TUG_PIT_HALF * 0.4, 2.6, CONVEYOR_Z, 'splash', '#8a5a33', {
        word: splashWord,
        accent: '#ffffff',
        ringRadius: 2.6,
        size: 1.35,
      });
      pushCue('golden', { hitStyle: 'bubble_pop', combo, rpm: Math.round(spinSpeedRpm) });
      pushCrowd('cheer', 1.2);
      tugSplash = 'rival';
      tugResetS = 2.8;
      tugHeave = 0;
    } else if (tugPos >= 1) {
      // You get dragged in: mud in the face, rope resets. No game over.
      tugLosses++;
      combo = 0;
      bonkedS = Math.max(bonkedS, 0.6);
      cameraShake = Math.max(cameraShake, 0.35);
      faceSplatterKind = 'mud';
      faceSplatterS = Math.max(faceSplatterS, 2.6);
      spawnDebrisBurst(-TUG_PIT_HALF * 0.4, 0.5, CONVEYOR_Z, 16, 'mud', ['#5c3a21', '#3d2514', '#7a5030'], 7, 1.25);
      spawnFloorMess(-TUG_PIT_HALF * 0.4, CONVEYOR_Z + 1.2, '#5c3a21', 1.2);
      spawnImpact(-TUG_PIT_HALF * 0.4, 2.6, CONVEYOR_Z, 'crash', '#8a5a33', { word: 'FACEFUL OF MUD!!', accent: '#ffffff', ringRadius: 2.2, size: 1.2 });
      pushCue('bonk');
      pushCrowd('oof', 1.2);
      tugSplash = 'rider';
      tugResetS = 2.8;
      tugHeave = 0;
    }
  }

  function updatePianoHoist(dt: Seconds, dRevs: number, cadence: number, ftpFraction: number): void {
    const piano = enemies.find((e) => e.state === 'approach');
    if (!piano) {
      spawnClimbPiano();
      return;
    }

    const inSpinUpGrace = phaseT < tun.spinUpGraceS();
    const pullPower = Math.max(ftpFraction / Math.max(0.4, currentPairing.targetFtp), cadence / 78 * 0.72);
    const active = cadence >= 24 || dRevs > 0.006;
    climbSlipCueCd = Math.max(0, climbSlipCueCd - dt);

    if (active && pullPower >= 0.45) {
      climbSlipping = false;
      const climbRate = 0.12 + Math.min(0.28, pullPower * 0.16);
      climbHeight = Math.min(1, climbHeight + climbRate * dt);
      winchTension = Math.min(1, 0.35 + pullPower * 0.55);
      climbPulleyAccum += dt * (2.4 + pullPower * 3.5);
      if (climbPulleyAccum >= 1) {
        climbPulleyAccum -= 1;
        spawnDebrisBurst(0.55, 1.55, CONVEYOR_Z, 1, 'sparkle', ['#ffd836', '#ffffff'], 3.2, 0.7);
        pushCue('hit', { hitStyle: 'reel', combo, rpm: Math.round(spinSpeedRpm) });
      }
    } else {
      // Floors already reached are kept (the load catches on that floor's ledge); only the current storey slips.
      climbSlipping = !inSpinUpGrace && climbHeight > 0.02;
      winchTension = Math.max(0.1, winchTension - dt * 1.4);
      if (climbSlipping) {
        climbHeight = Math.max(0, climbHeight - dt * 0.14);
        if (climbSlipCueCd <= 0) {
          climbSlipCueCd = 1.45;
          pushCue('hit', { hitStyle: 'piano_slip', combo, rpm: Math.round(spinSpeedRpm) });
        }
      }
    }

    // The load keeps rising storey after storey up the skyscraper (render/skyscraper.ts draws the tower).
    piano.x = -2.35 + Math.sin(t * 3.4) * (climbSlipping ? 0.22 : 0.08);
    piano.y = climbLoadY(conveyorCuts, climbHeight);
    piano.wobble += dt * (climbSlipping ? 14 : 6);

    if (climbHeight >= 1.0) {
      conveyorCuts++;
      const py = climbLoadY(conveyorCuts, 0);
      const floorWord = CLIMB_FLOOR_WORDS[conveyorCuts] ?? `FLOOR ${conveyorCuts}!!`;
      checkLinearRecordMilestone(-2.2, py + 1.2, CONVEYOR_Z);
      waveKos++;
      totalKos++;
      combo++;
      if (combo > bestCombo) bestCombo = combo;
      score += 360 + conveyorCuts * 60;
      hype = Math.min(100, hype + 16);
      ratingsPct = Math.min(100, ratingsPct + 3.2);
      happyS = Math.max(happyS, 0.9);
      cameraShake = Math.max(cameraShake, 0.38);
      cameraZoomPunch = Math.max(cameraZoomPunch, 0.72);
      hitstopS = Math.max(hitstopS, 0.045);
      triggerImpactFrame(0.055, '#ffd836');
      spawnDebrisBurst(-2.35, py + 1.4, CONVEYOR_Z, 14, 'star', ['#ffd836', '#ffffff', '#7ceeff'], 7.4, 1.2);
      spawnDebrisBurst(-2.35, py + 1.2, CONVEYOR_Z, 12, 'confetti', CONFETTI_COLORS, 7.2, 1.15);
      // The callout pops out to the open-sky side of the load so it never covers the piano.
      spawnImpact(1.4, py + 1.2, CONVEYOR_Z, 'crash', '#ffd836', {
        word: floorWord,
        accent: '#7ceeff',
        ringRadius: 2.8,
        size: 1.35,
      });
      pushCue('golden', { hitStyle: 'clang', combo, rpm: Math.round(spinSpeedRpm) });
      pushCrowd('cheer', 1.8);
      climbHeight = 0;
    }
  }

  function defeatEnemy(
    e: EnemyState,
    knockDirX: number,
    knockDirZ: number,
    hitStyle: HitStyle,
    knockPower: number,
  ): void {
    e.state = 'knocked';
    e.knockLife = 0;
    const speed = knockPower * (0.88 + ctx.rng() * 0.35);
    e.vx = knockDirX * speed;
    e.vz = knockDirZ * speed;
    e.spinV = (ctx.rng() < 0.5 ? -1 : 1) * (10 + ctx.rng() * 12);

    if (e.deathMode === 'pop' && !e.isBoss) {
      e.vx *= 0.25;
      e.vz *= 0.25;
      e.vy = 2.0;
      e.squash = 1.48;
    } else if (e.deathMode === 'slice') {
      e.vx *= 0.15;
      e.vz *= 0.15;
      e.vy = 1.0;
    } else if (e.deathMode === 'spank') {
      e.blush = 1;
      e.squash = 0.42;
      e.vy = 10.8;
      e.spinV = (ctx.rng() < 0.5 ? -1 : 1) * 18;
    } else if (e.deathMode === 'flatten') {
      e.squash = 0.15;
      e.vy = 8.2;
    } else if (e.deathMode === 'vortex') {
      e.vy = 7.4;
      e.spinV = 16;
    } else if (e.deathMode === 'scrub') {
      e.scrubbed = true;
      e.vy = 4.5;
    } else {
      e.vy = hitStyle === 'strike' || hitStyle === 'boss_blast' ? 7.8 : hitStyle === 'boing' ? 9.2 : 6.0;
    }

    waveKos++;
    totalKos++;
    if (e.isGolden && e.orbitLife > 0) surgeKos++;
    combo++;
    if (combo > bestCombo) bestCombo = combo;
    const mult = 1 + Math.min(3, Math.floor(combo / 10) * 0.5);
    const goldPts = e.orbitLife > 0 ? 350 : e.maxHp > 1 ? 320 : 250;
    score += Math.round((e.isBoss ? 1200 : e.isGolden ? goldPts : 25) * mult);
    hype = Math.min(100, hype + (e.isBoss ? 25 : e.isGolden ? 12 : 2.8));
    ratingsPct = Math.min(100, ratingsPct + (e.isBoss ? 8 : e.isGolden ? 2.5 : 0.45));
    happyS = Math.max(happyS, e.isGolden ? 0.9 : 0.5);

    const w = currentPairing.weapon;
    const impactColor = e.isGolden
      ? '#ffd836'
      : hitStyle === 'slap'
        ? '#ff4da6'
        : hitStyle === 'pop'
          ? BALLOON_COLORS[e.variant % BALLOON_COLORS.length]!
          : hitStyle === 'slice'
            ? VEGGIE_COLORS[e.variant % VEGGIE_COLORS.length]!
            : hitStyle === 'strike'
              ? '#38e8ff'
              : hitStyle === 'fish'
                ? '#5cd6ff'
                : hitStyle === 'clang'
                  ? '#ffbf36'
                  : hitStyle === 'smash'
                    ? '#ff5a2b'
                    : w.accent;

    let clusterWord: string | undefined;
    if (e.clusterId > 0) {
      const cl = clusters.get(e.clusterId);
      if (cl) {
        if (simTick - cl.lastPassTick > 10) cl.passes++;
        cl.lastPassTick = simTick;
        cl.alive = Math.max(0, cl.alive - 1);
        if (cl.alive === 0 && cl.total >= 3) {
          clusters.delete(e.clusterId);
          if (cl.passes <= 1) {
            clusterWord = 'STRIKE!!';
            score += 250;
            hitstopS = Math.max(hitstopS, 0.05);
            cameraZoomPunch = Math.max(cameraZoomPunch, 0.8);
            triggerImpactFrame(0.06, '#38e8ff');
            pushCue('announce', { text: 'STRIKE!', intensity: 1 });
            pushCrowd('cheer', 1.8);
          } else {
            clusterWord = 'SPARE!';
            score += 125;
            cameraZoomPunch = Math.max(cameraZoomPunch, 0.45);
            pushCue('announce', { text: 'SPARE!', intensity: 0.85 });
            pushCrowd('applause', 1.8);
          }
        }
      }
    }

    const calloutWord = e.isBoss
      ? 'K.O.!!'
      : e.isGolden && currentPairing.weightClass === 'boss'
        ? 'COUNTER!!'
        : e.isGolden && e.orbitLife > 0
          ? 'SURGE GOLD!!'
          : e.isGolden && e.maxHp > 1
            ? 'MEGA GOLD!!'
            : e.isGolden
              ? 'GOLD!!'
              : clusterWord;
    if (e.isGolden) {
      cameraZoomPunch = Math.max(cameraZoomPunch, 0.65);
      spawnDebrisBurst(e.x, 1.1, e.z, 14, 'coin', ['#ffd836', '#fff599'], 7.6, 1.25);
      // Boss Counter-Hit: swatting a boss's lobbed bomb blasts bonus damage straight back into the boss!
      if (currentPairing.weightClass === 'boss' && !e.isBoss && !bossDefeatedThisWave) {
        const activeBoss = enemies.find((b) => b.isBoss && b.state === 'approach');
        if (activeBoss) {
          activeBoss.hp -= 2 * bossEffort(cueRpmLive, effortFtp(ctx.bike()));
          activeBoss.hitFlash = 1;
          activeBoss.squash = 0.68;
          score += 350;
          spawnImpact(activeBoss.x, 2.4, activeBoss.z, 'crash', '#ffd836', {
            word: 'COUNTER -2!!',
            accent: '#ff3b7d',
            ringRadius: 2.9,
            size: 1.35,
          });
          if (activeBoss.hp <= 0) {
            defeatEnemy(activeBoss, activeBoss.x / Math.max(0.1, Math.hypot(activeBoss.x, activeBoss.z)), activeBoss.z / Math.max(0.1, Math.hypot(activeBoss.x, activeBoss.z)), 'boss_blast', 24);
          }
        }
      }
    }

    spawnImpact(
      e.x,
      e.isBoss ? 2.2 : 1.0,
      e.z,
      e.isGolden ? 'sparkle' : clusterWord || e.isBoss ? 'crash' : w.impactStyle,
      impactColor,
      {
        word: calloutWord,
        accent: hitStyle === 'fish' ? '#e8fbff' : hitStyle === 'slap' ? '#fff0f7' : hitStyle === 'slice' ? '#ffffff' : '#fff566',
        ringRadius: e.isBoss ? 3.8 : e.isGolden ? 2.4 : clusterWord ? 2.7 : currentPairing.weightClass === 'heavy' ? 1.85 : 1.4,
        size: e.isBoss ? 1.65 : e.isGolden ? 1.3 : clusterWord ? 1.35 : w.impactStyle === 'crash' ? 0.72 : 0.95,
      },
    );

    // Rich enemy-specific comedy debris bursts + temporary floor mess!
    if (e.kind === 'balloon_animals') {
      const col = BALLOON_COLORS[e.variant % BALLOON_COLORS.length]!;
      spawnDebrisBurst(e.x, 0.85, e.z, 12, 'rubber', [col, '#ffffff'], 8.2, 1.2);
      spawnDebrisBurst(e.x, 0.9, e.z, 7, 'confetti', [col, '#ffd836', '#ffffff'], 6.8);
      spawnFloorMess(e.x, e.z, col, 0.9);
    } else if (e.kind === 'veggies') {
      // Juicy twin opposing fruit halves + bursting juice droplets + glossy floor splatter puddles!
      const col = VEGGIE_COLORS[e.variant % VEGGIE_COLORS.length]!;
      const perpX = -knockDirZ;
      const perpZ = knockDirX;
      // Fruit-true pieces: melon halves keep their rind; pineapples split lengthwise or into rings (alternating).
      const fruit = e.variant % 4;
      const pieceKind: DebrisKind =
        fruit === 0 ? 'melon_half' : fruit === 1 ? (e.id % 2 === 0 ? 'pineapple_ring' : 'pineapple_half') : 'slice';
      const pieceScale = fruit === 0 ? 1.4 : fruit === 1 ? (pieceKind === 'pineapple_ring' ? 1.15 : 1.3) : 0.78;
      const offsets = pieceKind === 'pineapple_ring' ? [-1, 0, 1] : [1, -1];
      for (const side of offsets) {
        spawnDebrisBurst(e.x + perpX * 0.22 * side, 0.82, e.z + perpZ * 0.22 * side, 1, pieceKind, [col], 2.2, pieceScale, {
          vx: knockDirX * 4.5 + perpX * 4.8 * side,
          vz: knockDirZ * 4.5 + perpZ * 4.8 * side,
        });
      }
      spawnDebrisBurst(e.x, 0.9, e.z, 14, 'juice_drop', [col, '#ffffff', '#fff275'], 7.6, 1.25);
      spawnFloorMess(e.x, e.z, col, 1.45);
      spawnFloorMess(e.x + (ctx.rng() - 0.5) * 1.15, e.z + (ctx.rng() - 0.5) * 1.15, col, 0.85);
    } else if (e.kind === 'butts') {
      spawnDebrisBurst(e.x, 0.9, e.z, 7, 'star', ['#ff4da6', '#ffd836', '#ffffff'], 7.2, 1.15);
      spawnFloorMess(e.x, e.z, '#ff69b4', 0.8);
    } else if (e.kind === 'piggy_banks') {
      spawnDebrisBurst(e.x, 0.95, e.z, 12, 'coin', ['#ffd836', '#fff275'], 7.5, 1.2);
      spawnDebrisBurst(e.x, 0.85, e.z, 6, 'shard', ['#ff82b8', '#c8d4e6'], 6.8, 1.1);
      spawnFloorMess(e.x, e.z, '#ffd836', 0.95);
    } else if (e.kind === 'vending') {
      spawnDebrisBurst(e.x, 1.0, e.z, 10, 'can', ['#ff2e55', '#29b6ff', '#4ce85c', '#ffd836'], 7.6, 1.15);
      spawnDebrisBurst(e.x, 1.1, e.z, 6, 'star', ['#ffd836', '#ffffff'], 5.5);
      spawnFloorMess(e.x, e.z, '#29b6ff', 1.1);
    } else if (e.kind === 'clocks') {
      spawnDebrisBurst(e.x, 0.95, e.z, 3, 'bell', ['#ffd836'], 6.8, 1.25);
      spawnDebrisBurst(e.x, 0.9, e.z, 6, 'star', ['#ff9436', '#ffffff'], 5.8);
    } else if (e.kind === 'boots') {
      spawnDebrisBurst(e.x, 0.45, e.z, 6, 'mud', ['#4a2d18', '#6e472b'], 5.2);
      spawnDebrisBurst(e.x, 0.9, e.z, 9, 'bubble', ['#9ef6ff', '#ffffff'], 4.8, 1.25);
      spawnFloorMess(e.x, e.z, '#5c3a21', 1.0);
    } else if (e.kind === 'dust_bunnies') {
      spawnDebrisBurst(e.x, 0.85, e.z, 10, 'dust_puff', ['#b8b0a4', '#948c82', '#d6cfc4', '#e8e2d8'], 4.8, 1.35);
      spawnDebrisBurst(e.x, 0.9, e.z, 4, 'feather', ['#ff9ae8', '#fff099', '#ffffff'], 5.2, 1.0);
      spawnFloorMess(e.x, e.z, '#c8c0b4', 0.9);
    } else if (e.kind === 'airplanes') {
      spawnDebrisBurst(e.x, 0.9, e.z, 8, 'feather', ['#ffffff', '#ffe57f', '#9ee8ff'], 5.5, 1.1);
      spawnFloorMess(e.x, e.z, '#fff0c2', 0.8);
    } else if (e.kind === 'pins') {
      spawnDebrisBurst(e.x, 0.9, e.z, 5, 'star', ['#ffffff', '#ff2442', '#00f0ff'], 6.8, 1.1);
      spawnFloorMess(e.x, e.z, '#d9f7ff', 0.85);
    } else {
      spawnDebrisBurst(e.x, 0.85, e.z, 7, 'confetti', CONFETTI_COLORS, 6.2);
      spawnFloorMess(e.x, e.z, CONFETTI_COLORS[e.variant % CONFETTI_COLORS.length]!, 0.9);
    }

    if (e.isGolden) {
      pushCue('golden', { combo, rpm: Math.round(spinSpeedRpm) });
      pushCrowd('cheer', 2.0);
    } else {
      pushCue('ko', { hitStyle, combo, rpm: Math.round(spinSpeedRpm) });
    }

    if (combo === 15 || combo === 30 || combo === 50 || (combo > 50 && combo % 30 === 0)) {
      pushCrowd('cheer', 3.5);
    }

    if (e.isBoss) {
      markBossDefeated();
      cameraShake = Math.max(cameraShake, 0.95);
      cameraZoomPunch = Math.max(cameraZoomPunch, 1.0);
      hitstopS = Math.max(hitstopS, 0.065);
      triggerImpactFrame(0.085, '#fff566');
      spawnDebrisBurst(e.x, 1.5, e.z, 26, 'confetti', CONFETTI_COLORS, 10.0, 1.3);
      spawnDebrisBurst(e.x, 1.8, e.z, 12, 'coin', ['#ffd836'], 8.5, 1.25);
      pushCue('announce', { text: 'K.O.!!', intensity: 1 });
      pushCrowd('cheer', 0.5);
      finishWave();
    }
  }

  /** Boss KO bookkeeping: `boss` is always the pairing id (boss_duckzilla, boss_clutter, boss_rival_mech, boss_gator_king). */
  function markBossDefeated(): void {
    bossDefeatedThisWave = true;
    bossesDefeated++;
    bossesBeaten.add(currentPairing.id);
    ctx.emit({ type: 'boss-defeated', data: { wave: waveNumber, boss: currentPairing.id } });
  }

  function finishWave(): void {
    wavesCleared++;
    pairingsCleared.add(currentPairing.id);
    if (
      currentPairing.weightClass === 'boss' &&
      currentPairing.mode !== 'orbit' &&
      !bossDefeatedThisWave &&
      // Bosses take the effort they ask for: cuts and KOs count × the wave's mean effort.
      conveyorCuts * bossEffortMean() >= (currentPairing.mode === 'chomp' ? tun.bossChompKoCuts() : tun.bossSiegeKoCuts())
    ) {
      markBossDefeated();
    }
    const isLinear = currentPairing.mode !== 'orbit';
    const waveMetric = isLinear ? conveyorCuts : waveKos;
    const prevBest = pairingBests[currentPairing.id] ?? 0;
    const isNewBest = currentPairing.mode !== 'loading' && waveMetric > prevBest && waveMetric >= 3;
    if (waveMetric > prevBest) {
      pairingBests[currentPairing.id] = waveMetric;
    }

    const modeRank: WaveRank =
      currentPairing.mode === 'loading'
        ? loadingPct >= 99.5
          ? 'S'
          : loadingPct >= 80
            ? 'A'
            : loadingPct >= 50
              ? 'B'
              : 'C'
        : currentPairing.mode === 'tug'
          ? conveyorCuts >= 4 && tugLosses === 0
            ? 'S'
            : conveyorCuts >= 3
              ? 'A'
              : conveyorCuts >= 1
                ? 'B'
                : 'C'
        : currentPairing.mode === 'winch'
          ? conveyorCuts >= 5
            ? 'S'
            : conveyorCuts >= 3
              ? 'A'
              : conveyorCuts >= 2
                ? 'B'
                : 'C'
          : currentPairing.mode === 'factory' || currentPairing.mode === 'balance' || currentPairing.mode === 'launcher' || currentPairing.mode === 'climb'
            ? conveyorCuts >= 6
              ? 'S'
              : conveyorCuts >= 4
                ? 'A'
                : conveyorCuts >= 2
                  ? 'B'
                  : 'C'
            : isLinear
              ? conveyorCuts >= 14
                ? 'S'
                : conveyorCuts >= 9
                  ? 'A'
                  : conveyorCuts >= 4
                    ? 'B'
                    : 'C'
              : waveBonks === 0 && (waveKos >= 8 || bossDefeatedThisWave)
                ? 'S'
                : waveBonks <= 2
                  ? 'A'
                  : waveBonks <= 5
                    ? 'B'
                    : 'C';

    // Rank = min(mode rank, cue rank): S needs the rider on cue for rankCueS of the judged time.
    const cuePct = waveCuePct();
    const cueRank: WaveRank =
      cuePct >= tun.rankCueS() ? 'S' : cuePct >= tun.rankCueA() ? 'A' : cuePct >= tun.rankCueB() ? 'B' : 'C';
    // A boss still standing at the buzzer bows out: the wave clears, no KO, at most an A.
    const bossBowed = currentPairing.weightClass === 'boss' && !bossDefeatedThisWave;
    let rank = worseRank(modeRank, cueRank);
    if (bossBowed) rank = worseRank(rank, 'A');
    cueSum += cuePct;
    cueWaves++;

    let newSeal = 0;
    if (rank === 'S') {
      sRanks++;
      const id = currentPairing.id;
      if (!actsS.has(id)) {
        actsS.add(id);
        actsSNewRide.add(id);
        newSeal = 1;
      } else if (!actsSNewRide.has(id)) {
        if (!actsS2.has(id)) newSeal = 2;
        actsS2.add(id);
      }
      if (currentPairing.weightClass === 'heavy') heavyS++;
      else if (currentPairing.weightClass === 'sprint' || currentPairing.weightClass === 'swarm') {
        spinS++;
        if (currentPairing.weightClass === 'sprint') sprintS++;
      }
    }
    const bonus = RANK_BONUS[rank] + (isNewBest ? 200 : 0);
    score += bonus;
    if (rank === 'S' || rank === 'A') {
      hype = Math.min(100, hype + 14);
      ratingsPct = Math.min(100, ratingsPct + 5);
    } else {
      ratingsPct = Math.max(55, ratingsPct - 2);
    }

    lastRankStamp = {
      rank,
      label: isLinear ? `${conveyorCuts} ${currentPairing.sprintUnit ?? 'CUT'}!` : RANK_LABELS[rank],
      koCount: waveKos,
      bonks: waveBonks,
      bonus,
      isNewBest,
      unitLabel: isLinear ? currentPairing.sprintUnit : 'KOs',
      cuePct: +cuePct.toFixed(3),
      ...(bossBowed ? { bossBowed: true } : {}),
    };

    for (const e of enemies) {
      if (e.state !== 'knocked') {
        const len = Math.hypot(e.x, e.z) || 1;
        e.state = 'knocked';
        e.deathMode = 'launch';
        e.vx = (e.x / len) * 14;
        e.vz = (e.z / len) * 14;
        e.vy = 6.5;
        e.spinV = 10;
        e.knockLife = 0;
      }
    }

    spawnDebrisBurst(0, 1.5, 0, 22, 'confetti', CONFETTI_COLORS, 8.5, 1.2);
    pushCue('rank', { rank });
    pushCue('announce', {
      text: bossBowed ? 'SEE YOU NEXT ACT!' : isNewBest ? 'NEW BEST!' : rank === 'S' ? 'PERFECT!' : rank === 'A' ? 'SUPER!' : 'CLEAR!',
      intensity: 0.9,
    });
    pushCue('crowd', { crowd: rank === 'S' || rank === 'A' || isNewBest ? 'cheer' : 'applause' });

    ctx.emit({
      type: 'wave-clear',
      data: {
        wave: waveNumber,
        pairing: currentPairing.id,
        mode: currentPairing.mode,
        weightClass: currentPairing.weightClass,
        rank,
        modeRank,
        // Which Studio Wall seal this S added (1 = first S, 2 = S on a second show; 0 = none): the summary highlights them.
        newSeal,
        cuePct: +cuePct.toFixed(3),
        kos: waveKos,
        bonks: waveBonks,
        score: Math.round(score),
      },
    });

    phase = 'grade';
    phaseT = 0;
    phaseDuration = GRADE_DUR_S;
    persistSave();
  }

  startNewWave(true);

  // Backstage lobby (PROMOTION.md §7 item 7): a fresh show opens on the Studio Wall with the curtains shut, the first
  // act already picked behind them, and no resistance until the rider pedals (or presses A). Resume skips it.
  const lobbyWall = {
    actsS: [...actsS],
    actsS2: [...actsS2],
    pairingsCleared: [...pairingsCleared],
    caughtSpecies: [...caughtSpecies],
  };
  const lobbyFirst = !resume && pairingsCleared.size === 0 && caughtSpecies.size === 0 && actsS.size === 0 && (saved.bestWaves ?? 0) === 0;
  let lobbyT = 0;
  let lobbyHoldS = 0;
  let lobbyRpm = 0;
  if (!resume && opts?.backstage !== false) {
    phase = 'lobby';
    ctx.resistance.clear('spinfu');
    lastAppliedLevel = -1;
  }

  function lobbyStartS(): number {
    return Math.max(0.1, lobbyFirst ? tun.lobbyFirstStartS() : tun.lobbyStartS());
  }

  /** Backstage: the start meter fills while the rider spins at lobbyStartRpm or more (drains twice as fast), A starts at once. */
  function updateLobby(dt: Seconds): void {
    const bike = ctx.bike();
    lobbyT += dt;
    lastCrankRevs = bike.crankRevs;
    lobbyRpm = fastCadence(lobbyRpm, bike.raw.cadence > 0 ? bike.raw.cadence : 0, dt);
    liveRpm = lobbyRpm;
    cueRpmLive = lobbyRpm;
    ctx.resistance.clear('spinfu');
    lobbyHoldS = lobbyRpm >= tun.lobbyStartRpm()
      ? Math.min(lobbyStartS(), lobbyHoldS + dt)
      : Math.max(0, lobbyHoldS - dt * 2);
    if (lobbyHoldS >= lobbyStartS() || ctx.input().pressed.has('a')) startShow();
  }

  function startShow(): void {
    phase = 'intro';
    phaseT = 0;
    phaseDuration = INTRO_DUR_S;
    curtainClose = 1;
    lastAppliedLevel = -1;
    applyTrainerCommand(currentLevelPct, currentPairing);
    pushCue('curtain');
  }

  function currentWeaponReach(cadence: number, ftpF: number): number {
    const w = currentPairing.weapon;
    const speedFactor = Math.max(0, Math.min(1, (cadence - 50) / 60));
    const powerFactor = Math.max(0, Math.min(1, ftpF / 1.12));
    // Keep steady-cruise reach cleanly inside surgeOrbitRadius(w) so orbiting Golden Surge Runners
    // require an intentional cadence OR power surge to whip the weapon outward and snag them!
    const cruiseExtend = Math.min(0.28, w.centrifugalReach * 0.5) * Math.max(speedFactor, powerFactor);
    const feverBonus = weaponHeat >= 0.72 ? 0.12 : 0;
    const surgeExtend = surgeReach * 1.48;
    return w.orbitRadius + cruiseExtend + feverBonus + surgeExtend;
  }

  function update(dt: Seconds): void {
    if (phase === 'lobby') {
      updateLobby(dt);
      return;
    }
    const bike = ctx.bike();
    const effort = effortFtp(bike);
    simTick++;
    t += dt;
    phaseT += dt;
    crowdCooldownS = Math.max(0, crowdCooldownS - dt);
    cameraShake = Math.max(0, cameraShake - dt * 2.4);
    cameraZoomPunch = Math.max(0, cameraZoomPunch - dt * 2.6);
    impactFrameS = Math.max(0, impactFrameS - dt);
    bonkedS = Math.max(0, bonkedS - dt);
    shockwaveT = Math.max(0, shockwaveT - dt);
    happyS = Math.max(0, happyS - dt);
    weaponRecoil *= Math.exp(-dt * 14);
    // Underdamped harmonic spring for juicy Disney squash-and-stretch rebound overshoot!
    if (riderDropY <= 0.05) {
      const kSpring = 215;
      const damping = 13.5;
      landSquashVel += ((1 - landSquash) * kSpring - landSquashVel * damping) * dt;
      landSquash = Math.max(0.46, Math.min(1.44, landSquash + landSquashVel * dt));
    }
    if (faceSplatterS > 0) {
      const clearRate =
        bike.cadence3s >= currentPairing.rpmMin * 0.9 || effortFtp(bike) >= currentPairing.targetFtp * 0.85
          ? 2.4
          : 0.75;
      faceSplatterS = Math.max(0, faceSplatterS - dt * clearRate);
      if (faceSplatterS <= 0.01) {
        faceSplatterS = 0;
        faceSplatterKind = 'none';
      }
    }

    const dRevs = Math.max(0, bike.crankRevs - lastCrankRevs);
    lastCrankRevs = bike.crankRevs;
    const prevAngle = weaponAngle;
    const dAngle = dRevs * TWO_PI * tun.spinRatio();
    weaponAngle = wrapAngle(weaponAngle + dAngle);
    const instRpm = (dRevs / Math.max(1e-4, dt)) * 60;
    // Point-in-time cadence: prefer instantaneous bike.raw.cadence (with fast 80ms smoothing against single-packet dips)
    // instead of 3-second rolling cadence3s so spinning up/down feels immediately responsive!
    const rawCad = bike.raw.cadence > 0 ? bike.raw.cadence : instRpm > 0 ? instRpm : 0;
    liveRpm += (rawCad - liveRpm) * Math.min(1, dt * 12);
    cueRpmLive = fastCadence(cueRpmLive, bike.raw.cadence > 0 ? bike.raw.cadence : rawCad, dt);
    spinSpeedRpm += (Math.max(liveRpm, instRpm) - spinSpeedRpm) * Math.min(1, dt * 10);

    // Smooth intentional centrifugal surge reach (ERG + Grade parity: triggers on +RPM surge OR +FTP/sprint surge!)
    const surgeBand = activeCadenceBand();
    const surgeDelta = Math.max(6, tun.surgeRpmDelta());
    const surgeCadStart = surgeBand.cueRpm + surgeDelta * 0.45;
    // ERG-only riders surge with cadence (ERG holds the watts), but spinning out far past the call doesn't count;
    // grade/resistance riders surge with power (spinning out over a grind band isn't a surge).
    const ergSurge = ergOnlyTrainer();
    const cadenceSurge = !ergSurge || liveRpm > surgeBand.cueRpm + surgeDelta * 1.6
      ? 0
      : Math.max(0, Math.min(1, (liveRpm - surgeCadStart) / (surgeDelta * 0.55)));
    const waveTargetFtp = Math.max(0.35, currentPairing.targetFtp * tun.intensityScale());
    const surgeMult = Math.max(1.1, tun.surgeFtpMult());
    const surgeFtpStart = waveTargetFtp * (1 + (surgeMult - 1) * 0.45);
    const surgeFtpSpan = Math.max(0.05, waveTargetFtp * (surgeMult - 1) * 0.55);
    const powerSurge = ergSurge
      ? 0
      : Math.max(Math.max(0, Math.min(1, (effortFtp(bike) - surgeFtpStart) / surgeFtpSpan)), bike.sprinting ? 0.92 : 0);
    const targetSurge =
      phase === 'wave' && currentPairing.mode === 'orbit' ? Math.max(cadenceSurge, powerSurge) : 0;
    surgeReach += (targetSurge - surgeReach) * Math.min(1, dt * (targetSurge > surgeReach ? 7.5 : 4.2));

    const linearRiderX = (m: WavePairing['mode']): number =>
      m === 'orbit' || m === 'balance' ? 0 : m === 'factory' ? -4.35 : m === 'launcher' ? -4.2 : 2.65;
    const riderX = linearRiderX(currentPairing.mode);
    const riderZ = currentPairing.mode === 'orbit' ? 0 : CONVEYOR_Z;

    if (phase === 'transition') {
      const u = Math.min(1, phaseT / Math.max(0.1, phaseDuration));

      // 1) Curtains sweep CLOSED (0 -> 0.32) over outgoing stage, 2) hold CLOSED (0.32 -> 0.46) to swap & spin,
      // 3) sweep OPEN (0.46 -> 0.72) with turntable settling + rider dropping, 4) announce action (0.74 -> 1.0)!
      const smoothU = u * u * (3 - 2 * u);
      turntableAngle = turntableStart + (turntableTarget - turntableStart) * smoothU;
      curtainClose =
        u < 0.32 ? u / 0.32 : u < 0.46 ? 1 : u < 0.72 ? Math.max(0, (0.72 - u) / 0.26) : 0;

      // Swap stage ONLY while curtains are 100% closed (u >= 0.34)!
      if (!transitionSwapped && u >= 0.34 && pendingWave) {
        transitionSwapped = true;
        const nextPick = pendingWave;
        pendingWave = null;
        applyWaveState(nextPick);
      }

      if (transitionSwapped) {
        currentLevelPct += (targetLevelPct - currentLevelPct) * Math.min(1, dt * 3.5);
        applyTrainerCommand(currentLevelPct, currentPairing);
        levelSteadyS = 0;
      }

      propPop = u < 0.32 ? Math.max(0, 1 - u / 0.3) : u < 0.46 ? 0 : Math.min(1, (u - 0.46) / 0.28);

      // Keep weapons & rider completely hidden while curtains close & swap — zero floating weapons!
      if (u < 0.50) {
        weaponVisible = false;
        riderDropY = 16;
        weaponDropY = 0;
        landSquash = 1.25;
        landSquashVel = 0;
      } else {
        // Right as the curtains sweep open on the fresh stage, drop the rider + bike + mounted weapon into center!
        weaponVisible = true;
        weaponDropY = 0;
        const dropU = Math.max(0, Math.min(1, (u - 0.50) / 0.24));
        const prevY = riderDropY;
        const dropRiderX = linearRiderX(currentPairing.mode);
        const dropRiderZ = currentPairing.mode === 'orbit' ? 0 : CONVEYOR_Z;
        riderDropY = dropU < 1 ? (1 - dropU * dropU) * 14 : 0;
        if (dropU < 1) {
          const fallSpeed = Math.max(0, (prevY - riderDropY) / Math.max(1e-4, dt));
          landSquash = 1 + Math.min(0.38, fallSpeed * 0.011);
          landSquashVel = 0;
        }
        if (dropU >= 1 && !riderLanded) {
          riderLanded = true;
          landSquash = 0.56;
          landSquashVel = 1.4;
          cameraShake = Math.max(cameraShake, 0.32);
          spawnDebrisBurst(dropRiderX, 0.28, dropRiderZ, 12, 'dust_puff', ['#f2eee6', '#d9d2c5', '#ffffff'], 4.6, 1.2);
          pushCue('weapon_drop');
        }
      }

      // Announce the new action AFTER curtains finish reopening and the rider has landed!
      if (transitionSwapped && !announcedThisWave && u >= 0.74) {
        announcedThisWave = true;
        pushCue('announce', { text: currentPairing.callout, intensity: currentPairing.enemy.isBoss ? 1 : 0.8 });
        pushCue('crowd', { crowd: currentPairing.crowdIntro });
      }

      if (phaseT >= phaseDuration) {
        if (!transitionSwapped && pendingWave) {
          transitionSwapped = true;
          const nextPick = pendingWave;
          pendingWave = null;
          applyWaveState(nextPick);
        }
        if (!announcedThisWave) {
          announcedThisWave = true;
          pushCue('announce', { text: currentPairing.callout, intensity: currentPairing.enemy.isBoss ? 1 : 0.8 });
          pushCue('crowd', { crowd: currentPairing.crowdIntro });
        }
        currentLevelPct = targetLevelPct;
        applyTrainerCommand(currentLevelPct, currentPairing);
        turntableAngle = turntableTarget;
        curtainClose = 0;
        propPop = 1;
        weaponDropY = 0;
        riderDropY = 0;
        riderLanded = true;
        weaponVisible = true;
        phase = 'wave';
        phaseT = 0;
        phaseDuration = waveDuration;
      }
    } else if (phase === 'intro') {
      const u = Math.min(1, phaseT / Math.max(0.1, phaseDuration));
      curtainClose = Math.max(0, 1 - u / 0.36);
      propPop = Math.min(1, 0.2 + u * 1.45);
      weaponDropY = 0;
      if (u < 0.14) {
        weaponVisible = false;
        riderDropY = 14;
        landSquash = 1.25;
        landSquashVel = 0;
      } else {
        weaponVisible = true;
        const dropU = Math.max(0, Math.min(1, (u - 0.14) / 0.42));
        const prevY = riderDropY;
        riderDropY = dropU < 1 ? (1 - dropU * dropU) * 14 : 0;
        if (dropU < 1) {
          const fallSpeed = Math.max(0, (prevY - riderDropY) / Math.max(1e-4, dt));
          landSquash = 1 + Math.min(0.38, fallSpeed * 0.012);
          landSquashVel = 0;
        }
        if (dropU >= 1 && !riderLanded) {
          riderLanded = true;
          landSquash = 0.56;
          landSquashVel = 1.4;
          cameraShake = Math.max(cameraShake, 0.32);
          spawnDebrisBurst(riderX, 0.28, riderZ, 12, 'dust_puff', ['#f2eee6', '#d9d2c5', '#ffffff'], 4.6, 1.2);
          pushCue('weapon_drop');
        }
      }
      // Announce the opening stage action right after curtains open & rider drops!
      if (!announcedThisWave && u >= 0.56) {
        announcedThisWave = true;
        pushCue('announce', { text: currentPairing.callout, intensity: currentPairing.enemy.isBoss ? 1 : 0.8 });
        pushCue('crowd', { crowd: currentPairing.crowdIntro });
      }
      applyTrainerCommand(currentLevelPct, currentPairing);
      if (phaseT >= phaseDuration) {
        if (!announcedThisWave) {
          announcedThisWave = true;
          pushCue('announce', { text: currentPairing.callout, intensity: currentPairing.enemy.isBoss ? 1 : 0.8 });
          pushCue('crowd', { crowd: currentPairing.crowdIntro });
        }
        weaponDropY = 0;
        riderDropY = 0;
        riderLanded = true;
        weaponVisible = true;
        curtainClose = 0;
        propPop = 1;
        phase = 'wave';
        phaseT = 0;
        phaseDuration = waveDuration;
      }
    } else if (phase === 'grade') {
      weaponVisible = true;
      riderDropY = 0;
      weaponDropY = 0;
      if (phaseT >= phaseDuration) {
        startNewWave(false);
      }
    } else if (phase === 'wave') {
      weaponVisible = true;
      riderDropY = 0;
      weaponDropY = 0;
      if (currentPairing.mode !== 'loading') {
        sinceLoadingBreakS += dt;
      }
      if (Math.abs(currentLevelPct - targetLevelPct) > 0.2) {
        currentLevelPct += (targetLevelPct - currentLevelPct) * Math.min(1, dt * 4);
        applyTrainerCommand(currentLevelPct, currentPairing);
        levelSteadyS = 0;
      } else {
        levelSteadyS += dt;
        const caps = ctx.trainerCapabilities?.();
        const inResistance = !(caps && caps.resistance === false && caps.erg === true);
        // Learn the trainer at difficulty 1: the mixer scales our level by the rider's difficulty, so divide it back out
        // (otherwise calibration "corrects" the difficulty away and the cue judges unscaled watts).
        if (inResistance && canObserve(currentLevelPct, bike.cadence3s, effortFtp(bike), levelSteadyS)) {
          calK = observeK(calK, k0, currentLevelPct, bike.cadence3s, effortFtp(bike), dt, calibTuning());
        }
      }

      const band = activeCadenceBand();
      const inCadence = liveRpm >= band.rpmMin - 4;
      const inPower = effortFtp(bike) >= currentPairing.targetFtp * 0.78;
      const heatRate = inCadence && inPower ? 0.24 : inCadence || inPower ? 0.08 : -0.14;
      weaponHeat = Math.max(0, Math.min(1, weaponHeat + heatRate * dt));
      const feverOn = weaponHeat >= 0.78;
      exertionState = feverOn ? 'fever' : inCadence || inPower ? 'sweet' : 'under';
      if (feverOn && !feverWasOn) {
        pushCue('fever');
        pushCrowd('cheer', 3.0);
      }
      feverWasOn = feverOn;

      const remainingS = waveDuration - phaseT;
      const struct = currentPairing.structure;

      // Meta-variance wave structures: each archetype has its own pacing arc!
      if (struct === 'double_time') {
        // 2-Act Rhythm-Heaven Tempo Shift:
        // Steady Act 1 -> 3.6s Telegraph Breath Gap (upper cap lifts IMMEDIATELY + 4-beat count-in!) -> Uncapped Act 2 Sprint!
        if (subPhase === 'main' && !midRushTriggered && waveDuration >= 18 && remainingS <= 12.8) {
          midRushTriggered = true;
          subPhase = 'telegraph';
          telegraphRemainingS = TELEGRAPH_DUR_S;
          countInBeat = 1;
          midRushLabel = currentPairing.twistLabel ?? 'DOUBLE TIME!!';
          pushCue('count_in', { beat: 1, rpm: activeCadenceBand().cueRpm });
          pushCrowd('ooh', 1.2);
        } else if (subPhase === 'telegraph') {
          telegraphRemainingS = Math.max(0, telegraphRemainingS - dt);
          const beatStep = TELEGRAPH_DUR_S / 4;
          const nextBeat = Math.min(4, Math.floor((TELEGRAPH_DUR_S - telegraphRemainingS) / beatStep) + 1);
          if (nextBeat > countInBeat) {
            countInBeat = nextBeat;
            pushCue('count_in', { beat: countInBeat, rpm: activeCadenceBand().cueRpm });
          }
          if (telegraphRemainingS <= 0) {
            subPhase = 'frenzy';
            midRushRemainingS = Math.max(6.0, remainingS);
            pushCue('mid_rush', { text: midRushLabel });
            pushCrowd('cheer', 1.2);
            // Pre-stage a tight school far upstream so Act 2 bursts visibly into view on beat 1 (lead fish glows gold if earned by Act 1 streak!)
            if (currentPairing.mode === 'chomp') {
              const def = currentPairing.enemy;
              const earnedAct1Gold = cleanStreak >= 4;
              for (let k = 0; k < 3; k++) {
                conveyorSpawnCount++;
                const isGoldFish = earnedAct1Gold && k === 2;
                enemies.push({
                  id: nextEntityId++,
                  kind: 'piranhas',
                  variant: conveyorSpawnCount % Math.max(1, def.variants),
                  x: -8.8 - k * 2.1,
                  z: CONVEYOR_Z,
                  y: 0.55,
                  r: def.radius,
                  hp: 1,
                  maxHp: 1,
                  facing: 0,
                  wobble: ctx.rng() * TWO_PI,
                  state: 'approach',
                  deathMode: 'pop',
                  moveStyle: 'hop',
                  isGolden: isGoldFish,
                  orbitAngle: 0,
                  orbitLife: 0,
                  vx: 0,
                  vy: 0,
                  vz: 0,
                  spinV: 0,
                  rotY: Math.PI / 2,
                  rotX: 0,
                  scale: isGoldFish ? 1.22 : 1.0,
                  squash: 1,
                  blush: 0,
                  hitFlash: 0,
                  hitCooldown: 0,
                  armorStage: 1,
                  scrubbed: false,
                  knockLife: 0,
                  clingAngle: 0,
                  isBoss: false,
                  clusterId: 0,
                });
              }
            }
          }
        } else if (subPhase === 'frenzy') {
          midRushRemainingS = Math.max(0, remainingS);
        }
      } else if (struct === 'mega_target') {
        // Brief high-torque Mega-Target showdown ("BOSS AUDIT!!", "THE BIG ONE!!", "GOLD VAULT!!", "MEGA VENDER!!")
        if (midRushRemainingS > 0) {
          midRushRemainingS = Math.max(0, midRushRemainingS - dt);
        } else if (!megaTargetSpawned && waveDuration >= 18 && phaseT >= waveDuration * 0.45) {
          megaTargetSpawned = true;
          midRushTriggered = true;
          midRushRemainingS = 6.5;
          midRushLabel = currentPairing.twistLabel ?? 'MEGA TARGET!!';
          pushCue('mid_rush', { text: midRushLabel });
          pushCrowd('gasp', 1.2);

          if (currentPairing.mode === 'conveyor') {
            const def = currentPairing.enemy;
            const approaching = enemies.filter((e) => e.state === 'approach').sort((a, b) => a.x - b.x);
            const tailX = approaching.length > 0 ? approaching[0]!.x : -6.5;
            enemies.push({
              id: nextEntityId++,
              kind: def.id,
              variant: 0,
              x: Math.min(-8.4, tailX - 2.65),
              z: CONVEYOR_Z,
              y: 0.52,
              r: def.radius * 1.28,
              hp: def.hp * 2.5,
              maxHp: def.hp * 2.5,
              facing: 0,
              wobble: 0,
              state: 'approach',
              deathMode: def.deathMode,
              moveStyle: 'march',
              isGolden: true,
              orbitAngle: 0,
              orbitLife: 0,
              vx: 0,
              vy: 0,
              vz: 0,
              spinV: 0,
              rotY: Math.PI / 2,
              rotX: 0,
              scale: 1.46,
              squash: 1,
              blush: 0,
              hitFlash: 0,
              hitCooldown: 0,
              armorStage: 1,
              scrubbed: false,
              knockLife: 0,
              clingAngle: 0,
              isBoss: false,
              clusterId: 0,
            });
          } else if (currentPairing.mode === 'winch') {
            // Queue THE BIG ONE!! so the next fresh catch hooked from the deep is a gleaming golden showpiece (no mid-haul morph!)
            pendingBigCatch = true;
          } else if (currentPairing.mode === 'orbit') {
            // Heavy orbit wave spawns a giant golden armored Mega Target marching straight in!
            const def = currentPairing.enemy;
            const a = wrapAngle(weaponAngle + Math.PI);
            enemies.push({
              id: nextEntityId++,
              kind: def.id,
              variant: 0,
              x: Math.cos(a) * ARENA_SPAWN_R,
              z: Math.sin(a) * ARENA_SPAWN_R,
              y: 0,
              r: def.radius * 1.35,
              hp: Math.max(3, def.hp * 2),
              maxHp: Math.max(3, def.hp * 2),
              facing: a + Math.PI,
              wobble: 0,
              state: 'approach',
              deathMode: def.deathMode,
              moveStyle: 'stomp',
              isGolden: true,
              orbitAngle: 0,
              orbitLife: 0,
              vx: 0,
              vy: 0,
              vz: 0,
              spinV: 0,
              rotY: Math.atan2(-Math.cos(a), -Math.sin(a)),
              rotX: 0,
              scale: 1.48,
              squash: 1,
              blush: 0,
              hitFlash: 0,
              hitCooldown: 0,
              armorStage: 2,
              scrubbed: false,
              knockLife: 0,
              clingAngle: a,
              isBoss: false,
              clusterId: 0,
            });
          }
        }
      } else if (struct === 'gold_rush') {
        // Classic 6.5-second Golden Surge Target rush!
        if (midRushRemainingS > 0) {
          midRushRemainingS = Math.max(0, midRushRemainingS - dt);
        } else if (!midRushTriggered && waveDuration >= 24 && phaseT >= waveDuration * 0.48) {
          midRushTriggered = true;
          midRushRemainingS = 6.5;
          midRushLabel = currentPairing.twistLabel ?? 'GOLD RUSH!!';
          pushCue('mid_rush', { text: midRushLabel });
          pushCrowd('ooh', 1.2);
          if (currentPairing.mode === 'orbit') {
            spawnEnemyAt(wrapAngle(weaponAngle + Math.PI * 0.8), 0, false, 0, true);
          }
        }
      }

      if (
        !lastSpurtAnnounced &&
        currentPairing.mode !== 'loading' &&
        currentPairing.weightClass !== 'feather' &&
        struct !== 'double_time' &&
        remainingS <= 8 &&
        remainingS > 0
      ) {
        lastSpurtAnnounced = true;
        pushCue('last_spurt');
        pushCue('announce', { text: 'GO FAST!', intensity: 1 });
        pushCrowd('ooh', 1.0);
      }

      if (subPhase === 'telegraph') {
        // The count-in is a breather to change tempo: not judged.
        cueActive = false;
        cueStateNow = 'grace';
      } else {
        judgeCue(dt, effort);
      }

      if (hitstopS > 0) {
        hitstopS = Math.max(0, hitstopS - dt);
      } else if (currentPairing.mode === 'conveyor') {
        updateConveyorSprint(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'chomp') {
        updateChompSprint(dt, prevAngle, dAngle, liveRpm, effort);
      } else if (currentPairing.mode === 'winch') {
        updateWinchTug(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'loading') {
        updateLoadingBreak(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'factory') {
        updateFactorySiege(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'balance') {
        updateBalanceTightrope(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'launcher') {
        updateBikeLauncher(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'climb') {
        updatePianoHoist(dt, dRevs, liveRpm, effort);
      } else if (currentPairing.mode === 'tug') {
        updateRopeTug(dt, dRevs, liveRpm, effort);
      } else {
        updateSpawning(dt);
        updateCombat(dt, prevAngle, dAngle, liveRpm, effort);
      }

      if (phase === 'wave' && phaseT >= waveDuration) {
        if (!(currentPairing.mode === 'balance' && startBalanceEncore())) finishWave();
      }
    }

    updateKnockedAndDebris(dt);

    saveTimerS += dt;
    if (saveTimerS >= 20) {
      saveTimerS = 0;
      persistSave();
    }

    ctx.debug('wave', `${waveNumber} (${currentPairing.id})`);
    ctx.debug('mode', currentPairing.mode);
    ctx.debug('locale', currentPairing.locale);
    ctx.debug('phase', phase);
    ctx.debug('levelPct', +currentLevelPct.toFixed(1));
  }

  function updateCombat(
    dt: Seconds,
    prevAngle: number,
    dAngle: number,
    cadence: number,
    ftpFraction: number,
  ): void {
    const w = currentPairing.weapon;
    const band = activeCadenceBand();
    const reach = currentWeaponReach(cadence, ftpFraction);
    const inSpinUpGrace = phaseT < Math.min(2.6, tun.spinUpGraceS());
    // When spinning at/near target cadence, anchor hitMinR close to the rider so centrifugal reach never opens an un-hittable dead zone!
    // When grinding well BELOW target cadence (after spin-up grace), tighten the capture band so foes can slip past a slow weapon!
    const cadenceDeficit = inSpinUpGrace ? 0 : Math.max(0, (band.rpmMin - 6 - cadence) / Math.max(20, band.rpmMin));
    const fullInnerR = Math.max(1.05, Math.min(w.orbitRadius - w.headRadius * 1.15, 1.55));
    const slowInnerR = Math.max(1.35, reach - w.headRadius * 0.55);
    const hitMinR = fullInnerR + (slowInnerR - fullInnerR) * Math.min(1, cadenceDeficit * 2.2);
    const hitMaxR = reach + w.headRadius * (1.05 - Math.min(0.45, cadenceDeficit * 1.1));
    const angularSweep = Math.max(0.02, dAngle);
    const isMoving = cadence >= 18 || dAngle > 0.008;

    let clingCount = 0;

    // Dust bunnies leave dust trails; muddy boots leave muddy footprints; frozen salmon sheds icy frost glints!
    if (currentPairing.enemy.id === 'dust_bunnies') {
      const liveBunnies = enemies.filter((e) => e.state === 'approach' && e.kind === 'dust_bunnies');
      if (liveBunnies.length > 0) {
        dustTrailAccum += dt * (4.2 + liveBunnies.length * 0.75);
        while (dustTrailAccum >= 1) {
          dustTrailAccum -= 1;
          const b = liveBunnies[Math.floor(ctx.rng() * liveBunnies.length)]!;
          const bd = Math.hypot(b.x, b.z) || 1;
          const tx = b.x + (b.x / bd) * 0.42 + (ctx.rng() - 0.5) * 0.25;
          const tz = b.z + (b.z / bd) * 0.42 + (ctx.rng() - 0.5) * 0.25;
          spawnDebrisBurst(tx, 0.22 + ctx.rng() * 0.28, tz, 2, 'dust_puff', ['#c2b9ac', '#a69d91', '#ded8ce'], 1.2, 0.95);
          if (ctx.rng() < 0.65) {
            spawnFloorMess(tx, tz, '#c4bbb0', 0.62 + ctx.rng() * 0.22);
          }
        }
      }
    } else if (currentPairing.enemy.id === 'boots') {
      const liveBoots = enemies.filter((e) => e.state === 'approach' && e.kind === 'boots');
      if (liveBoots.length > 0) {
        dustTrailAccum += dt * (3.2 + liveBoots.length * 0.55);
        while (dustTrailAccum >= 1) {
          dustTrailAccum -= 1;
          const b = liveBoots[Math.floor(ctx.rng() * liveBoots.length)]!;
          const bd = Math.hypot(b.x, b.z) || 1;
          const tx = b.x + (b.x / bd) * 0.45 + (ctx.rng() - 0.5) * 0.2;
          const tz = b.z + (b.z / bd) * 0.45 + (ctx.rng() - 0.5) * 0.2;
          spawnDebrisBurst(tx, 0.16, tz, 1, 'mud', ['#5c3a21', '#3d2514'], 1.4, 0.85);
          if (ctx.rng() < 0.7) {
            spawnFloorMess(tx, tz, '#5c3a21', 0.58 + ctx.rng() * 0.22);
          }
        }
      }
    } else if (currentPairing.weapon.id === 'salmon' && isMoving) {
      dustTrailAccum += dt * (4.5 + (cadence / 80) * 3.5);
      while (dustTrailAccum >= 1) {
        dustTrailAccum -= 1;
        const fx = Math.cos(weaponAngle) * reach;
        const fz = Math.sin(weaponAngle) * reach;
        spawnDebrisBurst(fx, 0.78, fz, 1, 'shard', ['#d9f8ff', '#8ce8ff', '#ffffff'], 2.4, 0.72);
      }
    }

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i]!;
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      e.hitCooldown = Math.max(0, e.hitCooldown - dt);
      if (e.state !== 'knocked') e.squash += (1 - e.squash) * Math.min(1, dt * 8);

      if (e.state === 'knocked') continue;

      if (e.state === 'cling') {
        clingCount++;
        e.clingAngle = wrapAngle(e.clingAngle + dt * 2.4);
        e.x = Math.cos(e.clingAngle) * 1.1;
        e.z = Math.sin(e.clingAngle) * 1.1;
        e.wobble += dt * 16;
        continue;
      }

      const dist = Math.hypot(e.x, e.z) || 0.001;
      const nx = -e.x / dist;
      const nz = -e.z / dist;
      const tangentX = -nz;
      const tangentZ = nx;
      const speedMult = e.isBoss ? 1.0 : 1 + Math.min(0.25, (episodeNumber - 1) * 0.05);
      // During the opening spin-up grace window, hold enemies gently outside the inner ring so riders can spin up!
      const graceSlow = inSpinUpGrace && dist < hitMaxR + 1.2 ? 0.28 : 1.0;
      const underPaceBoost = !e.isBoss && cadenceDeficit > 0.08 ? 1 + Math.min(0.65, cadenceDeficit * 1.8) : 1.0;
      const baseSpeed =
        !e.isBoss && e.isGolden && currentPairing.weightClass === 'boss'
          ? Math.max(2.6, currentPairing.enemy.speed * 2.1)
          : currentPairing.enemy.speed * speedMult * graceSlow * underPaceBoost;

      // Golden Surge Runners glide in visibly from the outer rim to orbit cleanly OUTSIDE cruise reach!
      // Only orbiting surge runners (orbitLife > 0) use this branch — marching Heavy Mega-Targets & Boss Counter Bombs use standard approach!
      if (e.isGolden && e.orbitLife > 0) {
        e.orbitLife -= dt;
        e.orbitAngle = wrapAngle(e.orbitAngle + dt * 0.92);
        // GOLD RUSH!! (gold_rush acts) brings the runners down into reach for everyone; otherwise they orbit out where only a surge reaches.
        const goldRush = currentPairing.structure === 'gold_rush' && midRushRemainingS > 0;
        const targetOrbitR = goldRush ? w.orbitRadius + 0.1 : surgeOrbitRadius(w);
        const nextR =
          e.orbitLife < 1.1
            ? dist + 7.2 * dt
            : dist > targetOrbitR
              ? Math.max(targetOrbitR, dist - 5.8 * dt)
              : targetOrbitR;
        e.x = Math.cos(e.orbitAngle) * nextR;
        e.z = Math.sin(e.orbitAngle) * nextR;
        e.y = 0.55 + Math.sin(e.wobble * 1.5) * 0.28;
        e.rotY = -e.orbitAngle;
        e.wobble += dt * 9;
        if (e.orbitLife <= 0 || nextR > ARENA_SPAWN_R + 1.8) {
          enemies.splice(i, 1);
          continue;
        }
      } else if (e.isBoss) {
        const desiredDist = Math.max(2.6, reach - 0.25);
        const radialStep = dist > desiredDist ? baseSpeed : -0.35;
        e.x += (nx * radialStep + tangentX * 1.25) * dt;
        e.z += (nz * radialStep + tangentZ * 1.25) * dt;
        e.rotY = Math.atan2(nx, nz);
        e.wobble += dt * 7;
        // Telegraphed Boss Lob: every ~7.5s the boss hurls a golden Quack-Bomb / Clutter-Bomb out to an outer lob arc
        // so the rider sees "SWAT IT BACK!!" and watches it bounce in from outside weapon reach to counter-hit!
        bossBombTimer -= dt;
        if (bossBombTimer <= 0 && enemies.length < MAX_ENEMIES) {
          bossBombTimer = 7.5;
          const bAng = Math.atan2(e.z, e.x);
          const lobAngle = wrapAngle(bAng + 0.55);
          const lobR = Math.min(9.4, Math.max(dist + 2.8, 8.2));
          const bx = Math.cos(lobAngle) * lobR;
          const bz = Math.sin(lobAngle) * lobR;
          const bombKind: EnemyId = e.kind === 'duckzilla' ? 'ducks' : 'clocks';
          enemies.push({
            id: nextEntityId++,
            kind: bombKind,
            variant: 0,
            x: bx,
            z: bz,
            y: 2.4,
            r: 0.72,
            hp: 1,
            maxHp: 1,
            facing: lobAngle + Math.PI,
            wobble: 0,
            state: 'approach',
            deathMode: 'launch',
            moveStyle: 'hop',
            isGolden: true,
            orbitAngle: 0,
            orbitLife: 0,
            vx: 0,
            vy: 0,
            vz: 0,
            spinV: 0,
            rotY: Math.atan2(-Math.cos(lobAngle), -Math.sin(lobAngle)),
            rotX: 0,
            scale: 1.28,
            squash: 0.75,
            blush: 0,
            hitFlash: 0,
            hitCooldown: 0.75,
            armorStage: 1,
            scrubbed: false,
            knockLife: 0,
            clingAngle: 0,
            isBoss: false,
            clusterId: 0,
          });
          spawnDebrisBurst(bx, 2.2, bz, 8, 'sparkle', ['#ffd836', '#ff3b7d', '#ffffff'], 5.2, 1.15);
          spawnImpact(e.x, 2.5, e.z, 'wind', '#ffd836', {
            word: 'SWAT IT BACK!!',
            accent: '#ff3b7d',
            ringRadius: 2.4,
            size: 1.2,
          });
          pushCue('mid_rush');
        }
      } else {
        // Distinct Katamari enemy movement personalities!
        switch (e.moveStyle) {
          case 'hop': {
            e.wobble += dt * 9.5;
            const hopPhase = Math.abs(Math.sin(e.wobble));
            const zig = Math.cos(e.wobble * 0.5) * 1.15;
            e.x += (nx * baseSpeed * (0.7 + hopPhase * 0.6) + tangentX * zig) * dt;
            e.z += (nz * baseSpeed * (0.7 + hopPhase * 0.6) + tangentZ * zig) * dt;
            e.y = Math.max(hopPhase * 0.68, e.y - dt * 2.2);
            break;
          }
          case 'swoop': {
            e.wobble += dt * 6.5;
            const bank = Math.sin(e.wobble * 0.65) * 2.15;
            e.x += (nx * baseSpeed + tangentX * bank) * dt;
            e.z += (nz * baseSpeed + tangentZ * bank) * dt;
            e.y = 1.15 + Math.sin(e.wobble) * 0.35;
            break;
          }
          case 'waddle': {
            e.wobble += dt * 11;
            const scoot = 0.55 + Math.abs(Math.sin(e.wobble)) * 0.85;
            const sway = Math.cos(e.wobble) * 0.65;
            e.x += (nx * baseSpeed * scoot + tangentX * sway) * dt;
            e.z += (nz * baseSpeed * scoot + tangentZ * sway) * dt;
            break;
          }
          case 'stomp': {
            e.wobble += dt * 5.8;
            const stride = Math.sin(e.wobble) > -0.15 ? 1.28 : 0.25;
            e.x += nx * baseSpeed * stride * dt;
            e.z += nz * baseSpeed * stride * dt;
            e.y = Math.max(0, Math.sin(e.wobble)) * 0.22;
            break;
          }
          default: {
            e.wobble += dt * (currentPairing.weightClass === 'swarm' ? 12 : 8.5);
            e.x += nx * baseSpeed * dt;
            e.z += nz * baseSpeed * dt;
            break;
          }
        }
        // Cheeky joggers back up BUTT-FIRST toward the rider, angled into the oncoming spanking hand's sweep!
        e.rotY = e.kind === 'butts' ? Math.atan2(-nx, -nz) + 0.38 : Math.atan2(nx, nz);
      }

      if (isMoving && e.hitCooldown <= 0) {
        const newDist = Math.hypot(e.x, e.z);
        if (newDist + e.r * 0.72 >= hitMinR && newDist - e.r * 0.72 <= hitMaxR) {
          const enemyAng = wrapAngle(Math.atan2(e.z, e.x));
          const pad = Math.atan2(w.headRadius * 0.92 + e.r * 0.72, Math.max(1.4, newDist));
          let hit = false;
          for (let h = 0; h < w.headCount; h++) {
            const headStart = wrapAngle(prevAngle + (h * TWO_PI) / w.headCount);
            if (inSweptArc(headStart, angularSweep, enemyAng, pad)) {
              hit = true;
              break;
            }
          }

          if (hit) {
            handleWeaponImpact(e, newDist, ftpFraction);
            continue;
          }
        }
      }

      const dCenter = Math.hypot(e.x, e.z);
      if (!inSpinUpGrace && !e.isBoss && !(e.isGolden && e.orbitLife > 0) && dCenter <= RIDER_HIT_R + e.r * 0.45) {
        e.state = 'cling';
        e.clingAngle = Math.atan2(e.z, e.x);
        if (e.clusterId > 0) {
          const cl = clusters.get(e.clusterId);
          if (cl) cl.alive = Math.max(0, cl.alive - 1);
          e.clusterId = 0;
        }
        waveBonks++;
        totalBonks++;
        combo = 0;
        bonkedS = 1.4;
        landSquash = 0.68;
        landSquashVel = -2.2;
        hype = Math.max(10, hype - 12);
        ratingsPct = Math.max(52, ratingsPct - 3.5);
        cameraShake = Math.max(cameraShake, 0.35);
        spawnImpact(0, 1.8, 0, 'crash', '#ff3b5c', { word: 'OOF!', ringRadius: 1.4, size: 0.9 });
        pushCue('bonk');
        pushCrowd(waveBonks % 2 === 1 ? 'oof' : 'boo', 2.4);
      }
    }

    if (clingCount > 0) {
      if (cadence >= 35) {
        clingRecoverS += dt;
        if (clingRecoverS >= 0.55) {
          clingRecoverS = 0;
          shockwaveT = 0.65;
          cameraShake = Math.max(cameraShake, 0.45);
          spawnImpact(0, 1.8, 0, 'crash', '#4de6ff', { word: 'BLAST!', ringRadius: 3.4, size: 1.1 });
          pushCue('shockwave');
          pushCrowd('ooh', 2.0);
          for (const e of enemies) {
            if (e.state === 'cling') {
              const ang = e.clingAngle;
              e.state = 'knocked';
              e.deathMode = 'launch';
              e.vx = Math.cos(ang) * 14;
              e.vz = Math.sin(ang) * 14;
              e.vy = 6.5;
              e.spinV = 12;
              e.knockLife = 0;
            }
          }
          spawnDebrisBurst(0, 1.0, 0, 10, 'star', ['#ffd836', '#4de6ff'], 6.5);
        }
      } else {
        clingRecoverS = Math.max(0, clingRecoverS - dt * 0.5);
      }
    } else {
      clingRecoverS = 0;
    }
  }

  function handleWeaponImpact(e: EnemyState, dist: number, ftpFraction: number): void {
    const w = currentPairing.weapon;
    const def = currentPairing.enemy;

    const threshold = def.armorThreshold ?? 0;
    const strongHit =
      (e.isGolden && e.maxHp <= 1) ||
      threshold <= 0 ||
      ftpFraction >= threshold * 0.9 * tun.intensityScale() ||
      weaponHeat >= 0.78;

    const dmg = e.isBoss
      ? (ftpFraction >= currentPairing.targetFtp * 0.85 ? 2 : 1) * bossEffort(cueRpmLive, ftpFraction)
      : e.isGolden && e.maxHp > 2
        ? strongHit
          ? 2
          : 1
        : strongHit
          ? Math.max(1, e.maxHp)
          : 1;

    e.hp -= dmg;
    e.hitFlash = 1;
    e.hitCooldown = e.isBoss ? 0.42 : 0.28;
    e.squash = w.weightClass === 'heavy' || w.weightClass === 'boss' ? 0.44 : 0.58;
    weaponRecoil = Math.min(0.54, weaponRecoil + (w.weightClass === 'heavy' || w.weightClass === 'boss' ? 0.34 : 0.08));

    const outX = e.x / Math.max(0.01, dist);
    const outZ = e.z / Math.max(0.01, dist);
    const tanX = -outZ;
    const tanZ = outX;
    const dirX = outX * 0.72 + tanX * 0.69;
    const dirZ = outZ * 0.72 + tanZ * 0.69;

    if (e.hp <= 0) {
      if (w.hitstopS > 0) hitstopS = Math.max(hitstopS, w.hitstopS);
      cameraShake = Math.max(cameraShake, w.weightClass === 'heavy' || w.weightClass === 'boss' ? 0.48 : 0.14);
      defeatEnemy(e, dirX, dirZ, w.hitStyle, w.knockback);

      if (!e.isGolden && (w.hitStyle === 'strike' || w.hitStyle === 'smash' || w.hitStyle === 'fish')) {
        const maxChain = w.hitStyle === 'strike' ? (strongHit ? 5 : 3) : 3;
        const chainR = w.hitStyle === 'strike' ? (strongHit ? 2.75 : 2.15) : 2.3;
        let chained = 0;
        for (const other of enemies) {
          if (other === e || other.state !== 'approach' || other.isBoss || other.isGolden) continue;
          const d = Math.hypot(other.x - e.x, other.z - e.z);
          if (d < chainR && chained < maxChain) {
            chained++;
            other.hp = 0;
            const ox = (other.x - e.x) / Math.max(0.01, d);
            const oz = (other.z - e.z) / Math.max(0.01, d);
            defeatEnemy(other, ox * 0.7 + dirX * 0.3, oz * 0.7 + dirZ * 0.3, w.hitStyle, w.knockback * 0.85);
          }
        }
        if (chained >= 2) {
          hitstopS = Math.max(hitstopS, 0.048);
          triggerImpactFrame(0.052, w.hitStyle === 'strike' ? '#38e8ff' : '#ff9500');
        }
      }
    } else {
      e.x += outX * (e.isBoss ? 1.15 : 1.7);
      e.z += outZ * (e.isBoss ? 1.15 : 1.7);
      cameraShake = Math.max(cameraShake, e.isBoss ? 0.35 : 0.18);
      spawnImpact(e.x, e.isBoss ? 2.0 : 1.0, e.z, 'sparkle', '#ffd836', {
        accent: '#ffffff',
        ringRadius: 1.3,
        size: 0.8,
      });
      pushCue('hit', { hitStyle: w.hitStyle, combo, rpm: Math.round(spinSpeedRpm) });
      spawnDebrisBurst(e.x, 1.0, e.z, 5, 'star', ['#ffd836', '#ffffff'], 4.8);
      if (e.kind === 'piggy_banks') {
        spawnDebrisBurst(e.x, 1.05, e.z, 6, 'coin', ['#ffd836', '#fff599'], 6.2, 1.05);
      } else if (e.kind === 'vending') {
        spawnDebrisBurst(e.x, 1.15, e.z, 5, 'can', ['#ff2e55', '#29b6ff', '#4ce85c', '#ffd836'], 6.4, 1.05);
      }

      if (e.isBoss) {
        const nextStage = e.hp <= e.maxHp * 0.34 ? 1 : e.hp <= e.maxHp * 0.67 ? 2 : 3;
        if (nextStage < e.armorStage) {
          e.armorStage = nextStage;
          hitstopS = Math.max(hitstopS, 0.055);
          cameraZoomPunch = Math.max(cameraZoomPunch, 0.85);
          triggerImpactFrame(0.062, '#ff3b5c');
          const propKind: DebrisKind = nextStage === 2 ? 'shades' : 'floatie';
          const stageWord = nextStage === 2 ? 'SHADES OFF!' : 'POPPED!!';
          spawnDebrisBurst(e.x, 2.2, e.z, 1, propKind, ['#111111', '#ff3b8d'], 7.2, 1.3);
          spawnDebrisBurst(e.x, 1.8, e.z, 14, 'confetti', CONFETTI_COLORS, 7.8);
          spawnImpact(e.x, 2.8, e.z, 'crash', '#ff3b5c', { word: stageWord, ringRadius: 3.2, size: 1.35 });
          pushCue('boss_phase');
          pushCrowd('ooh', 1.2);
        }
      }
    }
  }

  function updateKnockedAndDebris(dt: Seconds): void {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i]!;
      if (e.state !== 'knocked') continue;
      e.knockLife += dt;

      if ((e.deathMode === 'pop' || e.deathMode === 'slice') && !e.isBoss && currentPairing.mode === 'orbit') {
        e.scale *= 1 + dt * 5;
        if (e.knockLife >= 0.08) enemies.splice(i, 1);
        continue;
      }

      if ((currentPairing.mode === 'conveyor' || currentPairing.mode === 'chomp') && (e.deathMode === 'slice' || e.deathMode === 'pop') && e.vx >= 0) {
        if (e.knockLife >= 0.07) {
          enemies.splice(i, 1);
          continue;
        }
      }

      if (e.deathMode === 'vortex') {
        const a = Math.atan2(e.z, e.x) + dt * 5.2;
        const r = Math.hypot(e.x, e.z) + dt * 6.0;
        e.x = Math.cos(a) * r;
        e.z = Math.sin(a) * r;
        e.y += e.vy * dt;
        e.rotY += e.spinV * dt;
        e.rotX += dt * 4;
      } else {
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        e.y += e.vy * dt;
        e.vy -= 18 * dt;
        if (e.y < 0 && Math.hypot(e.x, e.z) < 10.5) {
          e.y = 0;
          e.vy = Math.abs(e.vy) * 0.48;
          // Cartoon pancake squash right on the floor bounce!
          e.squash = Math.min(e.squash, 0.46);
        } else if (e.deathMode !== 'flatten') {
          e.squash += (1 - e.squash) * Math.min(1, dt * 10);
        }
        e.rotY += e.spinV * dt;
        e.rotX += e.spinV * 0.72 * dt;
      }

      if (e.knockLife > 1.35 || Math.hypot(e.x, e.z) > 22) {
        enemies.splice(i, 1);
      }
    }

    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i]!;
      d.life += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const g =
        d.kind === 'data_bit'
          ? 0.6
          : d.kind === 'dust_puff'
            ? 1.8
            : d.kind === 'bubble' || d.kind === 'feather' || d.kind === 'paper_strip' || d.kind === 'paper_sheet'
              ? 3.8
              : d.kind === 'juice_drop'
                ? 11.5
                : d.kind === 'bark_chip' || d.kind === 'kelp'
                  ? 12.5
                  : 16;
      d.vy -= g * dt;
      if (d.kind === 'paper_sheet') {
        // Gentle lateral flutter as loose office sheets drift to the floor!
        d.x += Math.sin(d.life * 8 + d.id) * 0.85 * dt;
      }
      if (d.y < 0.08) {
        d.y = 0.08;
        d.vy = Math.abs(d.vy) * (d.kind === 'paper_sheet' || d.kind === 'dust_puff' ? 0.12 : 0.38);
        d.vx *= 0.82;
        d.vz *= 0.82;
      }
      d.rot += d.rotV * dt;
      if (d.life >= d.maxLife) debris.splice(i, 1);
    }

    for (let i = impacts.length - 1; i >= 0; i--) {
      const im = impacts[i]!;
      im.life += dt;
      if (im.life >= im.maxLife) impacts.splice(i, 1);
    }
  }

  function hud(): GameHud {
    if (phase === 'lobby') {
      return {
        targetZone: { min: 1, max: 2, label: 'Backstage · pedal to start' },
        targetCadence: { min: tun.lobbyStartRpm(), label: 'Pedal to start' },
        controls: [{ button: 'a', label: 'Start the show', shortLabel: 'Start show' }],
        // The show itself has no buttons: the controls card stays the same as before the lobby.
        playControls: [],
        touchControls: ['a'],
        gears: false,
      };
    }
    const p = currentPairing;
    const band = activeCadenceBand();
    const cue = cueSpec();
    const call = cueCall();
    return {
      targetZone: {
        min: p.zoneMin,
        max: p.zoneMax,
        label: p.callout.replace(/!+$/, ''),
        source: 'power',
      },
      // The cue the meter judges (ERG-only sprints raise the floor to sprintCueRpm).
      targetCadence: {
        min: cue.lo ?? band.rpmMin,
        // The judged cap (a call or the tightrope lean moves it), else the act's own rhythm ceiling.
        ...((cue.hi ?? band.rpmMax) !== undefined ? { max: cue.hi ?? band.rpmMax } : {}),
        label: call ? call.word.replace(/!+$/, '') : subPhase === 'telegraph' || subPhase === 'frenzy' ? (p.twistLabel ?? p.callout) : p.callout,
      },
      controls: [],
      touchControls: [],
      gears: false,
    };
  }

  function snapshot(): SpinFuSnapshot {
    const bike = ctx.bike();
    const w = currentPairing.weapon;
    const band = activeCadenceBand();
    const reach = currentWeaponReach(liveRpm, effortFtp(bike));
    const judged = cueActive && cueSpecJudged !== null;
    const cueNow = judged ? cueSpecJudged! : cueSpec();
    const callNow = judged ? cueCallJudged : cueCall();
    // Show rank stamp during grade, and show the new action callout ONLY AFTER curtains have opened & announced!
    const showBanner =
      phase === 'grade' ||
      ((phase === 'intro' || phase === 'transition') && announcedThisWave);
    const rawU = Math.min(1, phaseT / Math.max(0.01, phaseDuration));
    const bannerProgress =
      phase === 'transition'
        ? Math.max(0, Math.min(1, (rawU - 0.74) / 0.26))
        : phase === 'intro'
          ? Math.max(0, Math.min(1, (rawU - 0.56) / 0.44))
          : rawU;

    return {
      t,
      phase,
      phaseT,
      phaseDuration,
      ...(phase === 'lobby'
        ? {
            lobby: {
              t: +lobbyT.toFixed(3),
              fill: +(lobbyHoldS / lobbyStartS()).toFixed(3),
              rpm: +lobbyRpm.toFixed(1),
              minRpm: tun.lobbyStartRpm(),
              first: lobbyFirst,
              wall: lobbyWall,
            },
          }
        : {}),
      waveNumber,
      episodeNumber,
      pairingId: currentPairing.id,
      waveMode: currentPairing.mode,
      weightClass: currentPairing.weightClass,
      locale: currentPairing.locale,
      bestWaveRecord: pairingBests[currentPairing.id] ?? 0,
      midRush: {
        active: phase === 'wave' && midRushRemainingS > 0,
        telegraph: phase === 'wave' && subPhase === 'telegraph',
        beat: phase === 'wave' && subPhase === 'telegraph' ? countInBeat : 0,
        label: midRushLabel,
        remainingS: +(subPhase === 'telegraph' ? telegraphRemainingS : midRushRemainingS).toFixed(1),
      },
      weapon: {
        id: w.id,
        name: w.name,
        weightClass: w.weightClass,
        angle: weaponAngle,
        recoil: weaponRecoil,
        reach,
        headCount: w.headCount,
        headRadius: w.headRadius,
        heat: weaponHeat,
        fever: weaponHeat >= 0.78,
        visible: weaponVisible,
        dropY: weaponDropY,
        color: w.color,
        accent: w.accent,
        spinRpm: spinSpeedRpm,
        cueRpm: band.cueRpm,
        rpmMin: band.rpmMin,
        rpmMax: band.rpmMax,
      },
      conveyor: {
        active: currentPairing.mode !== 'orbit',
        mode: currentPairing.mode,
        beltOffset,
        beltSpeed,
        cuts: conveyorCuts,
        cutProgress: conveyorCutProgress,
        jamPct: +conveyorJamPct.toFixed(3),
        jawOpen: +jawOpen.toFixed(3),
        jawChatter,
        frenzy: subPhase === 'telegraph' || subPhase === 'frenzy',
        winchProgress: +winchProgress.toFixed(3),
        winchTension: +winchTension.toFixed(3),
        winchCatchLabel: WINCH_CATCH_CATALOG[currentWinchVariant]?.label ?? 'BIG CATCH',
        winchCatchId: WINCH_CATCH_CATALOG[currentWinchVariant]?.id,
        winchCatchTier: WINCH_CATCH_CATALOG[currentWinchVariant]?.tier,
        loadingPct: +loadingPct.toFixed(1),
        loadingStatus,
        loadingStalled,
        rivalAngle: +rivalAngle.toFixed(3),
        rivalBonkedS: +rivalBonkedS.toFixed(2),
        rivalGuard: +rivalGuard.toFixed(3),
        laneFront: +laneFront.toFixed(2),
        tugPos: +tugPos.toFixed(3),
        tugHeave,
        tugSplash,
        tugResetS: +tugResetS.toFixed(2),
        tugRiderForce: +tugRiderForce.toFixed(3),
        tugRivalForce: +tugRivalForce.toFixed(3),
        tugLosses,
        tugFoe: tugSplash === 'rival' ? Math.min(3, Math.max(0, conveyorCuts - 1)) : tugFoe(),
        factoryCharge: +Math.min(1, factoryCharge).toFixed(3),
        balanceTilt: +balanceTilt.toFixed(3),
        balanceStack,
        balanceSweet: +balanceSweet.toFixed(3),
        balanceEncore,
        windDir,
        grooveLocked,
        laundryPhase,
        launchCharge: +launchCharge.toFixed(3),
        launchFlight: +launchFlight.toFixed(3),
        launchShotIndex,
        climbHeight: +climbHeight.toFixed(3),
        climbSlipping,
        unitLabel: currentPairing.sprintUnit ?? 'CUT',
      },
      rider: {
        crankRevs: bike.crankRevs,
        dropY: +riderDropY.toFixed(3),
        landSquash: +landSquash.toFixed(3),
        faceSplatterS: +faceSplatterS.toFixed(2),
        faceSplatterKind,
        exertionState,
        bonkedS,
        clingCount: enemies.filter((e) => e.state === 'cling').length,
        shockwaveT,
        happyS,
        combo,
        bestCombo,
        score: Math.round(score),
        totalKos,
        totalBonks,
        wavesCleared,
        sRanks,
        bossesDefeated,
      },
      studio: {
        turntableAngle,
        curtainClose,
        propPop,
        hype,
        ratingsPct: Math.round(ratingsPct),
        lastSpurt: phase === 'wave' && waveDuration - phaseT <= 8 && currentPairing.weightClass !== 'feather',
        cameraShake: +(cameraShake * tun.shakeScale() * motionScale(ctx.profile)).toFixed(3),
        cameraZoomPunch: +(cameraZoomPunch * Math.min(1, 0.35 + tun.shakeScale() * 0.65) * motionScale(ctx.profile)).toFixed(3),
        hitstopS,
        impactFrameS: +(impactFrameS * motionScale(ctx.profile)).toFixed(3),
        impactFrameColor,
        resistanceLevelPct: +currentLevelPct.toFixed(1),
        targetFtp: +(currentPairing.targetFtp * tun.intensityScale()).toFixed(2),
      },
      banner: {
        visible: showBanner,
        callout: currentPairing.callout,
        accent: w.accent,
        isBoss: Boolean(currentPairing.enemy.isBoss),
        progress: bannerProgress,
        stamp: phase === 'grade' ? lastRankStamp : undefined,
      },
      enemies: enemies.map((e) => ({ ...e })),
      debris: debris.map((d) => ({ ...d })),
      impacts: impacts.map((im) => ({ ...im })),
      mess: mess.map((m) => ({ ...m })),
      audioCues: audioCues.map((c) => ({ ...c })),
      cue: {
        active: phase === 'wave' && cueActive,
        state: cueStateNow,
        fix: cueFixNow,
        // Unrounded: the dial colours each gauge from these, so they must compare exactly as the judge did.
        rpm: cueRpmLive,
        ...(cueNow.lo !== undefined ? { lo: cueNow.lo } : {}),
        ...(cueNow.hi !== undefined ? { hi: cueNow.hi } : {}),
        cueRpm: cueNow.cueRpm,
        ...(cueNow.powerMin !== undefined ? { powerMin: cueNow.powerMin } : {}),
        ...(cueNow.powerMax !== undefined ? { powerMax: cueNow.powerMax } : {}),
        ftp: effortFtp(bike),
        watts: Math.round(bike.power3s),
        pct: +waveCuePct().toFixed(3),
        erg: cueNow.erg,
        ...(callNow ? { call: callNow.word, callJudged: callNow.judged, callFtp: +(waveTargetFtpNow() * callNow.ftpMult).toFixed(3) } : {}),
      },
      hooks: phase === 'lobby' ? { cadence: 85, powerFtp: 0.5, seg: currentPairing.weightClass, shielded: false } : {
        // What the cue asks for right now, including calls (HEAVE!, PUSH!!, SURGE!) and the tightrope lean.
        cadence: callNow && cueNow.erg ? callNow.rpm : cueNow.cueRpm,
        // Real watts (× difficulty): the mixer scaled the resistance, so that's what the cue now asks for.
        powerFtp: +(currentPairing.targetFtp * tun.intensityScale() * (callNow ? callNow.ftpMult : 1) * difficulty()).toFixed(2),
        seg: currentPairing.weightClass,
        shielded: currentPairing.weightClass === 'boss' || currentPairing.weightClass === 'sprint',
      },
    };
  }

  function checkpoint(): SpinFuCheckpoint | null {
    if (phase !== 'transition') return null;
    return {
      waveNumber,
      episodeNumber,
      score: Math.round(score),
      totalKos,
      totalBonks,
      wavesCleared,
      sRanks,
      bossesDefeated,
      bestCombo,
      hype,
      ratingsPct,
      calK,
      recentIds: [...director.recentIds],
      playCounts: { ...director.playCounts },
      actIndex: director.actIndex,
      actStep: director.actStep,
      inWarmup: director.inWarmup,
      warmupStep: director.warmupStep,
      sinceLoadingBreakS: Math.round(sinceLoadingBreakS),
      cueSum: +cueSum.toFixed(4),
      cueWaves,
      heavyS,
      spinS,
      sprintS,
      surgeKos,
      guardBreaks,
      bestEncoreS: +bestEncoreS.toFixed(2),
      tugBestFoe,
      playedActs: [...playedActs],
      actsSNewRide: [...actsSNewRide],
    };
  }

  /** True when an act matching `pred` started this ride. */
  const played = (pred: (p: WavePairing) => boolean): boolean => [...playedActs].some((id) => {
    const p = PAIRING_BY_ID[id];
    return !!p && pred(p);
  });

  /**
   * The Summary screen lists every key in order (docs/spinfu/PROMOTION.md §7.4): the headline grades first, then
   * act-specific bests only when that act was played. Achievements read these keys (achievements.ts); a missing
   * key reads as 0, so a skipped act-specific key means the same as 0.
   */
  function summary(): Record<string, number | string> {
    const out: Record<string, number | string> = {
      score: Math.round(score),
      sRankPct: wavesCleared > 0 ? Math.round((100 * sRanks) / wavesCleared) : 0,
      cuePct: cueWaves > 0 ? Math.round((100 * cueSum) / cueWaves) : 0,
      waves: wavesCleared,
      bosses: bossesDefeated,
    };
    if (played((p) => p.mode === 'balance')) out.bestEncoreS = Math.round(bestEncoreS);
    if (played((p) => p.mode === 'tug')) out.tugBestFoe = tugBestFoe;
    if (played((p) => p.mode === 'factory' && p.id !== 'duck_lanewar')) out.guardBreaks = guardBreaks;
    Object.assign(out, {
      sRanks,
      heavyS,
      spinS,
      sprintS,
      surgeKos,
      kos: totalKos,
      bestCombo,
      ratings: `${Math.round(ratingsPct)}%`,
      // Lifetime sets from the save, as the ride ends (achievements take the max, so each counts once).
      actsSCount: actsS.size,
      actsS2Count: actsS2.size,
      bossesBeatenCount: bossesBeaten.size,
      speciesCount: caughtSpecies.size,
    });
    return out;
  }

  function dispose(): void {
    persistSave();
    ctx.resistance.clear('spinfu');
  }

  return {
    update,
    hud,
    snapshot,
    isOver: () => false,
    // Pre-ride lobby only: never true once the show has started (Pause would abandon the workout).
    inMenu: () => phase === 'lobby',
    checkpoint,
    summary,
    dispose,
  };
}
