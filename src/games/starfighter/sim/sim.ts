import type { Button, ControlHint, GameContext, GameHud, GameSim, MediaTimeline } from '../../../contracts';
import { fastCadence } from '../../../core/feel';
import { after, clamp, createDirector } from './director';
import { createDrive, DRIVE, rank, DRIVES, spanDistance, timeAtDistance, type Drive, type DriveSpan } from './drive';
import { craftName, escortAvailable, gunshipAvailable, strikerAvailable, migrateSave } from './save';
import { WEAPON, missileCount, spread, arcChain, arcHops, flakAim, inBurst, railCount, DAMAGE } from './weapons';
import { arsenalTier, craftLevel, CRAFTS, MAX_LEVEL, perks, rewardFor, TIER_NAMES, WING_OFFSETS } from './progression';
import { MAX_ENEMIES, MAX_BOLTS, FIRE_EVERY, eliteEntry, groupOf, entryFor, advanceEntry, inCombat, bulletPattern, wallPattern, firesInFormation } from './encounters';
import { SECTORS } from './content';
import { newRoute, holdRoute, commandMove, movePending, missDistance, routeX, laneX, choreograph, moveActivity, ROUTE, FLANK, stationX } from './flight';
import { createWeave } from './weave';
import { createSegmenter, gradeSegment, isOpenBiome, type Segment } from './segments';
import { WorldRoute, planTurns, toLocal, toWorld } from './route';
import { mulberry } from './rng';
import type { ArcView, BeamView, CraftId, EnemyView, RailView, ShellView, SfSnapshot, ShotView, BoltView, FxView, LaserView } from './types';
export type { SfSnapshot } from './types';
export const H = 100, SHIP_Y = 84;
/** Tempo Striker on gears (no ERG): power band [floor, ceiling] as FTP fractions per drive level. */
export const STRIKER_SIM: Record<Drive, [number, number]> = { cruise: [0.6, 0.8], push: [0.7, 0.86], burn: [0.8, 0.95] };
export interface SfOpts { autopilot?: boolean; skipHangar?: boolean; craft?: CraftId; endless?: boolean; /** Harness bot that targets elite wings like an attentive rider. */ smartTarget?: boolean }

export function createSfSim(ctx: GameContext, opts: SfOpts = {}): GameSim {
  const tun = {
    floor: ctx.tuning.num('cruiseFloor', 0.56, 0.4, 0.7, 0.01), ceiling: ctx.tuning.num('cruiseCeiling', 0.75, 0.7, 0.9, 0.01),
    cadence: ctx.tuning.num('minCadence', 55, 35, 75, 1), grace: ctx.tuning.num('underGraceS', 3, 1, 10, 0.5),
    start: ctx.tuning.num('startGraceS', 10, 3, 20, 1), bossEvery: ctx.tuning.num('bossEveryS', 360, 40, 600, 10),
    firstBoss: ctx.tuning.num('firstBossS', 150, 40, 360, 10),
    bossHull: ctx.tuning.num('bossHull', 850, 50, 4000, 50),
    bossTime: ctx.tuning.num('bossTimeoutS', 75, 30, 120, 5), chargeS: ctx.tuning.num('novaChargeS', 90, 10, 180, 5),
    coverS: ctx.tuning.num('novaCoverS', 20, 5, 40, 1), rejoinS: ctx.tuning.num('rejoinS', 8, 3, 20, 1),
    recovery: ctx.tuning.num('recoveryFtp', 0.5, 0.3, 0.56, 0.01), settle: ctx.tuning.num('ergSettleS', 6, 2, 12, 1),
    earnS: ctx.tuning.num('salvageEveryS', 12, 3, 30, 1),
    // Drive: the ride swells with the music (cruise / push / burn). Speeds in ground units/s; the Cruiser's push and
    // burn add a little resistance and ask for a faster spin than the rider's own cruise cadence; the Escort's ERG steps.
    drive: ctx.tuning.num('drive', 1, 0, 1, 1, 'Music drive: 0 = always cruise'),
    speedCruise: ctx.tuning.num('speedCruise', 22, 12, 40, 1), speedPush: ctx.tuning.num('speedPush', 31, 15, 60, 1), speedBurn: ctx.tuning.num('speedBurn', 42, 15, 80, 1),
    // A gentle headwind, as a small extra grade (the rider shifts down to keep the spin).
    windPush: ctx.tuning.num('headwindPushPct', 0.3, 0, 2, 0.1), windBurn: ctx.tuning.num('headwindBurnPct', 0.6, 0, 3, 0.1),
    dip: ctx.tuning.num('burnDip', 4, 0, 12, 0.5, 'Terrain rise toward the ship at full burn speed (push gets 40%)'), fovAdd: ctx.tuning.num('burnFov', 3, 0, 10, 0.5, 'Extra field of view (degrees) at full burn speed'),
    tilt: ctx.tuning.num('burnTilt', 0.17, 0, 0.4, 0.01, 'Camera drops toward the play plane at full burn speed (fraction of its height)'),
    passScale: ctx.tuning.num('drivePassScale', 0.6, 0, 1, 0.05, 'How much of the extra drive speed air enemies pass with (1 = all)'),
    exposure: ctx.tuning.num('driveExposure', 0.35, 0, 1, 0.05, 'Share of enemy volleys left aimed at a rider missing a push/burn (below the power band = all)'),
    driveGrace: ctx.tuning.num('driveGraceS', 4, 0, 15, 0.5, 'Seconds to spin up into a push/burn before fire connects'),
    surgeS: ctx.tuning.num('driveSurgeS', 6, 0, 20, 0.5, 'Seconds after a push/burn starts in which a power overshoot is forgiven (time to find the gear)'),
    surgeRoom: ctx.tuning.num('driveSurgeFtp', 0.12, 0, 0.3, 0.01, 'How far over the band (FTP fraction) that spin-up overshoot may go'),
    holdS: ctx.tuning.num('driveMinHoldS', DRIVE.minHoldS, 5, 60, 1, 'Seconds a drive level holds before the ride may step up, so push/cruise cannot flip every phrase (builds and drops may cut in)'),
    maxBurn: ctx.tuning.num('driveMaxBurnS', DRIVE.maxBurnS, 20, 180, 5, 'Longest burn (s) before it eases to a push'),
    burnRest: ctx.tuning.num('driveBurnRestS', DRIVE.burnRestS, 0, 120, 5, 'Seconds out of a burn before the next one'),
    pushZ: ctx.tuning.num('drivePushZ', DRIVE.pushZ, -0.5, 1.5, 0.05, 'Phrase energy (z-score vs. the song around it) that asks for a push'),
    burnZ: ctx.tuning.num('driveBurnZ', DRIVE.burnZ, 0.2, 2.5, 0.05, 'Phrase energy (z-score) that asks for a burn'),
    dropBias: ctx.tuning.num('driveDropBias', DRIVE.dropBias, 0, 1.5, 0.05, 'Extra z-score a drop phrase gets toward push/burn'),
    cadLo: ctx.tuning.num('cadenceFloor', 60, 40, 90, 1, 'Lowest learned cruise cadence (rpm): a grinder\'s spin ask builds on their own rpm down to here'),
    cadHi: ctx.tuning.num('cadenceCeiling', 98, 80, 120, 1, 'Highest learned cruise cadence (rpm)'),
    cadLearn: ctx.tuning.num('cadenceLearnS', 90, 10, 300, 5, 'Slowest averaging time (s) for the rider\'s own cruise cadence; the first minute learns faster'),
    // Tempo Striker: the harder ride (ERG targets; on gears it uses STRIKER_SIM bands).
    strikerCruise: ctx.tuning.num('strikerCruiseFtp', 0.68, 0.56, 0.8, 0.01), strikerPush: ctx.tuning.num('strikerPushFtp', 0.78, 0.6, 0.9, 0.01), strikerBurn: ctx.tuning.num('strikerBurnFtp', 0.88, 0.6, 1, 0.01),
    rpmPush: ctx.tuning.num('rpmPush', 4, 0, 15, 1), rpmBurn: ctx.tuning.num('rpmBurn', 8, 0, 20, 1),
    // Staccato Gunship: the spin craft. Extra RPM over the Cruiser's ask in pushes and burns, on light gears (no headwind).
    spinPush: ctx.tuning.num('gunshipSpinPush', 4, 0, 15, 1), spinBurn: ctx.tuning.num('gunshipSpinBurn', 8, 0, 20, 1),
    ergPush: ctx.tuning.num('ergPushFtp', 0.66, 0.56, 0.75, 0.01), ergBurn: ctx.tuning.num('ergBurnFtp', 0.7, 0.56, 0.8, 0.01), ergCruise: ctx.tuning.num('ergCruiseFtp', 0.62, 0.5, 0.7, 0.01),
    // Playtesting: 1 unlocks every craft at max level; pace speeds up in-ride arsenal growth.
    // Evasive roll: a rider's flank move starts at once, flies fast, and rolls through enemy fire untouched.
    evadeS: ctx.tuning.num('evadeRollS', 0.4, 0.2, 1.2, 0.02, 'Seconds for a rider flank move (one flank; two flanks take ~45% longer)'),
    evadeCool: ctx.tuning.num('evadeCooldownS', 0.5, 0, 3, 0.05, 'After an evasive roll, seconds before the next move protects again'),
    cadSmooth: ctx.tuning.num('cadenceSmoothS', 0.35, 0.1, 1.5, 0.05, 'Fast cadence smoothing (s) for responsive spin-up detection'),
    shake: ctx.tuning.num('cameraShake', 1, 0, 2, 0.1, 'Camera impact shake scale (0 = off; suppressed by Reduced Motion)'),
    tester: ctx.tuning.num('testerUnlockAll', 0, 0, 1, 1), tierLock: ctx.tuning.num('tierLockScale', 0.95, 0.7, 1, 0.01), weave: ctx.tuning.num('weave', 1, 0, 1.5, 0.05, 'Music-locked sway of the ship around its lane (0 = lane changes only)'), pace: ctx.tuning.num('arsenalPace', 1, 0.25, 20, 0.25),
  };
  const timeline: MediaTimeline | undefined = ctx.media?.timeline;
  const director = createDirector(timeline);
  const save = migrateSave(ctx.load<Record<string, unknown>>());
  const ergAvailable = ctx.trainerCapabilities?.()?.erg === true;
  let craft: CraftId = opts.craft ?? save.craft;
  if (craft === 'escort' && (!(tun.tester() >= 1 || escortAvailable(save)) || !ergAvailable)) craft = 'cruiser';
  if (craft === 'striker' && !(tun.tester() >= 1 || strikerAvailable(save))) craft = 'cruiser';
  if (craft === 'gunship' && !(tun.tester() >= 1 || gunshipAvailable(save))) craft = 'cruiser';
  const weapon = () => WEAPON[craft];
  let menu = !opts.autopilot && !opts.skipHangar, menuT = 0, started = false, done = false;
  let t = 0, p = 0, id = 0, score = 0, kills = 0, combo = 0, maxCombo = 0, deaths = 0, bosses = 0, escaped = 0, sector = 1;
  let hull = 100, shield = 100, quality = 1, underS = 0, charge = 0, coverLeft = 0, rejoinLeft = 0;
  let onTargetS = 0, salvage = 0, earned = 0, gunLevel = 1, banner = '', bannerUntil = 0;
  let x = 0, shipY = SHIP_Y, bank = 0, dodge = 0, absorbed = 0, selectedId: number | null = null;
  let volleyAt = -99, volleys = 0, dodges = 0, beatCount = 0, railSide = 1;
  const segmenter = createSegmenter(timeline, tun.bossEvery, tun.firstBoss, { endless: opts.endless });
  let finalSeg = false, plannedSeg = -1, lastTitle = '', seg: Segment | null = null, segBase = { t: 0, onTargetS: 0, clearKilled: 0, clearTotal: 0, perfects: 0, airResolved: 0, eliteCleared: 0, eliteSeen: 0 };
  let segBoss: 'defeated' | 'escaped' | null = null, bossDone = false, airResolved = 0, scorecard: SfSnapshot['scorecard'] = null; const grades: string[] = [];
  // World route: s = route distance at the ship's route point. Straight in carrier/canyon; gentle arcs in city/ocean.
  const world = new WorldRoute(), routeS = () => 126 + dist;
  /** Ground speed and route distance flown; `switchS` = smoothed forecast route distance of the next biome switch. */
  let speed = 22, dist = 0, switchS = -1;
  /** Drive pace (speed without the breather's catch-up): how fast air enemies close and pass. */
  let pace = 22;
  let curFrame: SfSnapshot['frames']['cur'] = { x: 0, z: 0, h: 0, s: 126, biome: 0, seed: 1 };
  const route = newRoute(), weaveAt = createWeave(timeline); let pOff = 0, shipV = 0, lift = 0, lastRoll = -99;
  let roll: SfSnapshot['roll'] = null;
  // The sway is part of the route (a pure function of time), so choreographed fire is authored around it too.
  // Soft-capped so the flanks stay distinct.
  route.weave = tt => { if (!tun.weave()) return 0; const w = weaveAt.at(tt + pOff, moveActivity(route, tt)) * tun.weave(); return 7 * Math.tanh(w / 7); };
  /** Flank station (-1 left, 0 centre, 1 right) the ship holds or is heading for, and the hands-off pilot's state. */
  /** Next swing peak (else beat) at or after sim time `at`. */
  const peakAfterSim = (at: number) => { if (!tun.weave()) return beatAfter(at); const q = weaveAt.peakAfter(at + pOff) - pOff; return q >= at && q - at < 2.5 ? q : beatAfter(at); };
  let strikeRun: { from: number; until: number; hit: Set<number> } | null = null, strikeHits = 0;
  /** What the renderer draws: the span swept by the latest strike (kept briefly after it ends to fade). */
  let strikeTrail: SfSnapshot['strike'] = null;
  let station = 0, lastInputT = -99, pilotBars = 0, hotFlank = 0, lastFlank = 0;
  /** Evasive roll window (sim time): enemy fire passes through the ship while t < evadeUntil. */
  let evadeFrom = -99, evadeUntil = -99, evades = 0, evaded = 0;
  const stationOf = (sx: number) => clamp(Math.round(sx / FLANK.x), -1, 1);
  const beams: BeamView[] = [];
  let prevX = 0, grazed = 0;
  // Formation bookkeeping: an enemy resolves when it dies (kill) or passes the ship (escape).
  const squads = new Map<number, { total: number; killed: number; left: number; elite?: boolean }>();
  let elitePursuitUntil = -99;
  let selectedGroup: number | null = null, eliteHint: -1 | 0 | 1 = 0, eliteSeen = 0, eliteCleared = 0, airFormations = 0;
  let clearKilled = 0, clearTotal = 0, perfects = 0, lastClear: SfSnapshot['clear']['last'] = null;
  let wall: { id: number; at: number } | null = null, lastWall = -99;
  /** Next beat at or after sim time `at`, mapped through the media clock offset. */
  /** Next bar line at or after sim time `at` (beat fallback without downbeats). */
  const barAfter = (at: number) => { const d = timeline?.downbeats; if (!d?.length) return beatAfter(at); const b = d[after(d, at - t + p - 1e-6)]; return b !== undefined && b - p + t - at < 3 ? b - p + t : at; };
  const beatAfter = (at: number) => { const beats = timeline?.beats; if (!beats?.length) return at; const b = beats[after(beats, at - t + p - 1e-6)]; return b !== undefined && b - p + t - at < 0.8 ? b - p + t : at; };
  const locks: number[] = [], lasers: LaserView[] = [], arcs: ArcView[] = [], rails: RailView[] = [], shells: ShellView[] = [];
  let groundIn = 8, formations = 0, bulletsFired = 0, groundKills = 0;
  let fireIn = 0, spawnIn = 2, lastSpawn = -99, encounter = 0, bossAt: number | null = null;
  let bossStart = 0, boss: EnemyView | null = null, targetFtp = 0.65, settleLeft = tun.start(), lastWanted = 0.65;
  let music = director.step(0), rapid = false;
  // Drive commits phrase by phrase; the segment's breather always cruises.
  const calmFrom = (q: number) => seg && q < seg.t1 && seg.t1 - seg.t0 > 60 ? seg.t1 - 14 : Infinity;
  const drive = createDrive(timeline, calmFrom, () => ({ minHoldS: tun.holdS(), maxBurnS: tun.maxBurn(), burnRestS: tun.burnRest(), pushZ: tun.pushZ(), burnZ: tun.burnZ(), dropBias: tun.dropBias() }));
  let driveNow: ReturnType<typeof drive.step> = { level: 'cruise', next: null, changed: false, span: { t0: 0, t1: 0, level: 'cruise' } };
  /** Effective level (protection and the breather cruise), whether its demand is met, and the Cruiser's spin ask. */
  let level: Drive = 'cruise', driveMet = true, rpmAsk: number | null = null, cadBase = 88, cadFast = 0;
  /** Previous frame's level, the spin-up overshoot window after a rise, and seconds of cruise cadence learned so far. */
  let prevLevel: Drive = 'cruise', surgeLeft = 0, cadLearnS = 0;
  /** Missing a push/burn (after a short grace) leaves some volleys aimed: hits, but fewer than riding below the band. */
  let missS = 0, exposed = false, driveHits = 0, hits = 0;
  let burn: { t: number; kills: number; elites: number; held: number; total: number } | null = null, burnS = 0, burnHeldS = 0, burns = 0;
  const levelSpeed = (d: Drive) => d === 'burn' ? tun.speedBurn() : d === 'push' ? tun.speedPush() : tun.speedCruise();
  /** How often this rider has held each drive lately (forecasts expect what they actually do). */
  const held = { push: 1, burn: 1 };
  const expectSpeed = (d: Drive) => d === 'cruise' ? levelSpeed(d) : levelSpeed(DRIVES[rank(d) - 1]) + held[d] * (levelSpeed(d) - levelSpeed(DRIVES[rank(d) - 1]));
  const ergFor = (d: Drive) => craft === 'striker' ? (d === 'burn' ? tun.strikerBurn() : d === 'push' ? tun.strikerPush() : tun.strikerCruise())
    : d === 'burn' ? tun.ergBurn() : d === 'push' ? tun.ergPush() : tun.ergCruise();
  /** Spin ask over the rider's own cruising cadence: the Striker asks a little more, the Gunship (the spin craft) a lot more. */
  const spinAsk = (d: Drive) => Math.min(118, Math.round(cadBase) + (d === 'burn' ? tun.rpmBurn() : tun.rpmPush())
    + (craft === 'striker' ? (d === 'burn' ? 2 : 1) : craft === 'gunship' ? (d === 'burn' ? tun.spinBurn() : tun.spinPush()) : 0));
  /** Expected distance from now to program time `until`, if the rider meets every announced drive. */
  const aheadSpans = (until: number): DriveSpan[] => until > p ? drive.forecast(p, until) : [];
  let effort: SfSnapshot['effort'] = { status: 'settling', targetWatts: 130, floorWatts: 112, ceilingWatts: 150, erg: false };
  const enemies: EnemyView[] = [], shots: ShotView[] = [], bolts: BoltView[] = [], fx: FxView[] = [];
  const actions: Array<{ type: string; craft?: CraftId; direction?: number }> = [];
  let savedOn = 0, savedKills = 0, savedBosses = 0, saveAt = 0;
  const emit = (type: string, data?: Record<string, number | string | boolean>) => ctx.emit({ type, data });
  const announce = (text: string) => { banner = text; bannerUntil = t + 4; };
  const effect = (kind: FxView['kind'], ex: number, ey: number, size = 1, ground = false) => fx.push({ id: ++id, kind, x: ex, y: ey, at: t, size, ground, ...(ground ? { s: routeS() } : {}) });
  const persist = () => {
    const gained = Math.max(0, onTargetS - savedOn);
    save.onTargetS += gained; save.craftS[craft] += gained; savedOn = onTargetS;
    if (!save.unlocked.includes('escort') && escortAvailable(save)) save.unlocked.push('escort');
    if (!save.unlocked.includes('striker') && strikerAvailable(save)) save.unlocked.push('striker');
    if (!save.unlocked.includes('gunship') && gunshipAvailable(save)) save.unlocked.push('gunship');
    save.totals.kills += kills - savedKills; savedKills = kills;
    save.totals.bosses += bosses - savedBosses; savedBosses = bosses;
    save.best = Math.max(save.best, Math.round(score)); save.craft = craft;
    ctx.save(structuredClone(save)); saveAt = t;
  };
  const launch = () => {
    if (started) return; menu = false; started = true; save.runs++;
    ctx.resistance.useVirtualGears(gears()); persist(); // both hoods' shifters change gear
    announce(`${craftName(craft)} · hold the groove`);
  };
  const pendingS = (c: CraftId) => save.craftS[c] + (c === craft && started ? Math.max(0, onTargetS - savedOn) : 0);
  const tester = () => tun.tester() >= 1;
  const unlockCheck = () => tester() || escortAvailable({ ...save, craftS: { ...save.craftS, cruiser: pendingS('cruiser') } });
  const pendingSave = () => ({ ...save, craftS: { cruiser: pendingS('cruiser'), gunship: pendingS('gunship'), escort: pendingS('escort'), striker: pendingS('striker') } });
  /** Unlocked so far: the Gunship at Cruiser 2, the Escort at Cruiser 3, the Striker at Cruiser 5 / Escort 3. */
  const unlockedCraft = (c: CraftId) => c === 'cruiser' || (c === 'escort' ? unlockCheck() : tester() || (c === 'gunship' ? gunshipAvailable(pendingSave()) : strikerAvailable(pendingSave())));
  /** Craft the rider may fly now: unlocked, and the Escort needs ERG. */
  const canFly = (c: CraftId) => unlockedCraft(c) && (c !== 'escort' || ergAvailable);
  /** The Striker lets the trainer hold its harder watts when it can; otherwise it rides on gears like the Cruiser. */
  /** The live difficulty: Pause can change it mid-ride, and the trainer's ERG watts already follow it. */
  const difficulty = () => ctx.resistance.difficulty?.() ?? ctx.profile.settings.difficulty;
  const ergCraft = () => craft === 'escort' || craft === 'striker' && ergAvailable;
  const gears = () => !ergCraft();
  const levelOf = (c: CraftId) => tester() ? MAX_LEVEL : craftLevel(pendingS(c)).level;
  let rideLevel = 0, pk = perks(craft, levelOf(craft));
  let tierWaitFrom = -1, amp = 0.5, ampMean = 0.5;
  let perfectStreak = 0, fullLockAt = -99, heavyIn = 3, eatIn = 0, eaten = 0, lastBeam = -99;
  const kill = (e: EnemyView) => {
    effect('boom', e.x, e.y, e.kind==='boss'?3:e.kind==='armor'||e.ground?1.5:1, e.ground); if(e.ground) groundKills++; kills++; combo++; maxCombo = Math.max(maxCombo, combo);
    score += e.kind === 'boss' ? 5000 : e.elite ? 500 : e.kind === 'armor' ? 180 : 100;
    if (e.parentId && boss?.id === e.parentId) boss.hp -= boss.maxHp * 0.15;
    if (e.kind === 'boss') {
      for (const mount of enemies) if (mount.parentId === e.id) { effect('boom',mount.x,mount.y); mount.hp=-1; mount.y=SHIP_Y; }
      bosses++; emit('bossDefeated', { sector }); sector++; boss = null; bossAt = null; segBoss = 'defeated'; announce('Flagship destroyed'); }
    emit('enemyKilled');
  };
  const nova = () => {
    if (!started || done || charge < 100 || coverLeft > 0 || rejoinLeft > 0) return;
    charge = 0; coverLeft = tun.coverS(); settleLeft = tun.settle();
    // Escort Nova is a shield burst: it eats every bullet for score and staggers enemies; Cruiser Nova clears them.
    if (craft === 'escort') { score += bolts.length * 10; eaten += bolts.length; }
    bolts.length = 0; beams.length = 0;
    for (const e of enemies) if(inCombat(e)) e.hp -= e.kind === 'boss' ? 180 : craft === 'escort' ? e.maxHp * 0.6 : e.hp;
    effect('nova', x, SHIP_Y); emit('nova'); announce('Nova · escort cover, take a breather');
  };
  const hurt = (amount: number) => {
    if (coverLeft > 0 || rejoinLeft > 0 || t < tun.start()) return;
    hits++; combo = 0; const blocked = Math.min(shield, amount); shield -= blocked; hull -= amount - blocked;
    if (hull <= 0) {
      deaths++; rejoinLeft = tun.rejoinS(); hull = 100; shield = 100; bolts.length = 0; beams.length = 0;
      for (const e of enemies) if (e.kind !== 'boss') { e.hp = -1; e.y = SHIP_Y; }
      emit('shipLost'); announce('Regrouping · easy spin, squadron returning'); persist();
    }
  };
  /** A wing flies down one flank: 5–6 fighters six units apart (it fits the flank), entering from ahead or that side. */
  const spawnWing = (fl: number, size: number, kind: EnemyView['kind'], elite = false) => {
    const pattern = formations++ % 3, center = stationX(fl) + (ctx.rng() - 0.5) * 4;
    if (size <= 0) return;
    squads.set(formations, { total: size, killed: 0, left: size, elite });
    // Gunner and armour formations put lancers on their edges: they fire telegraphed beams on a bar line.
    const lancerAt = (i: number) => !elite && (kind === 'gunner' || kind === 'armor') && size >= 4 && (i === 0 || i === size - 1);
    for (let i = 0; i < size; i++) {
      const hp = elite ? 26 : kind === 'armor' ? 54 : kind === 'gunner' ? 36 : 26;
      const entry = elite ? eliteEntry(i, stationX(fl)) : entryFor(i, size, pattern, center, 6, fl);
      entry.duration /= 0.6 + 0.4 * rel();
      enemies.push({ id: ++id, kind: elite ? 'weaver' : kind, elite, x: entry.fromX, y: entry.fromY, entry, formation: formations,
        hp, maxHp: hp, age: 0, fireAt: !elite && firesInFormation(kind, i) && !lancerAt(i) ? 4 + i * 0.2 : 1e9, bossStyle: 0,
        ...(lancerAt(i) ? { lancer: true, beamReadyAt: 0 } : {}) });
    }
  };
  const spawn = () => {
    const recovery = music.kind === 'break' || music.kind === 'outro';
    const room = Math.max(0, Math.min(MAX_ENEMIES - enemies.length, 60 - enemies.filter(e => !e.ground && !e.passing).length));
    const kind: EnemyView['kind'] = music.kind === 'build' ? 'armor' : music.kind === 'drop' ? 'weaver' : encounter % 3 === 2 ? 'gunner' : 'drone';
    // Each phrase has a hot flank where most wings come; the others get some too, so choosing a flank matters.
    const fl = ctx.rng() < 0.6 ? hotFlank : ([-1, 0, 1].filter(f => f !== hotFlank)[ctx.rng() < 0.5 ? 0 : 1]);
    lastFlank = fl;
    // About once a minute (every eighth wing outside calm sections and flagship fights) an elite wing dives down a flank.
    if (!recovery && !boss && ++airFormations % 8 === 0) {
      const ef = [-1, 0, 1].filter(f => f !== station)[ctx.rng() < 0.5 ? 0 : 1];
      spawnWing(ef, Math.min(room, 5), 'weaver', true); return;
    }
    const size = Math.min(room, recovery ? 5 : level === 'cruise' ? 5 + Math.floor(music.intensity * 1.99) : 6);
    spawnWing(fl, size, kind);
    // Swarms grow with the drive: a burn sends a second wing down another flank at the same time.
    if (level === 'burn' && !recovery) {
      const other = [-1, 0, 1].filter(f => f !== fl)[ctx.rng() < 0.5 ? 0 : 1];
      spawnWing(other, Math.min(Math.max(0, room - size), 5 + Math.floor(music.intensity * 1.99)), kind);
    }
  };
  const spawnGround = () => {
    const squad = ++formations, n = Math.min(3, MAX_ENEMIES - enemies.length), gfl = Math.floor(ctx.rng() * 3) - 1;
    if (n > 0) squads.set(squad, { total: n, killed: 0, left: n });
    for(let i=0;i<n;i++) {
      const kind=i===1?'tank':'turret', toX=stationX(gfl)+(i-1)*7+(ctx.rng()-0.5)*3;
      const hp=kind==='tank'?64:48;
      // No entry glide: ground units ride the terrain from the horizon at exactly the scroll speed.
      const w=toWorld(world.pose(routeS()),toX,SHIP_Y-(-300-i*9));
      enemies.push({id:++id,kind,ground:true,formation:squad,x:toX,y:-300-i*9,wx:w.x,wz:w.z,
        hp,maxHp:hp,age:0,fireAt:(240+i*9)/Math.max(12,speed)+0.8+i*0.3,bossStyle:0});
    }
  };
  const targetable = () => enemies.filter(inCombat).sort((a, b) => a.x - b.x || a.id - b.id);
  /** Formations in combat, keyed by group (boss batteries group with their flagship). */
  /**
   * Move one flank left or right (rider or pilot).
   * Rider: an evasive roll. It starts this frame (cutting any running move short), takes `evadeRollS` per flank, and
   * for its length (plus a beat of grace) enemy shots and beams pass through the ship. Pressing toward the edge you are
   * on is a quick jink out and back, also rolled. A short cooldown keeps mashing from becoming permanent cover; the move
   * itself is always immediate.
   * Pilot: unchanged and musical; it starts on a swing peak and glides for whole beats by drive.
   * Either way, shots already flying at the new line are spent as grazes for an on-band rider.
   */
  const flankMove = (dir: number, rider = true) => {
    if (!started || done) return;
    const target = clamp(station + dir, -1, 1);
    if (rider) {
      lastInputT = t;
      const base = tun.evadeS(), from = laneX(route, t);
      let dur: number, began: number;
      if (target === station) {
        // Jink: out toward the edge and straight back.
        const out = base * 0.4, back = base * 0.6;
        began = commandMove(route, t, out, stationX(station) + Math.sign(dir) * FLANK.lean * 1.5, true);
        commandMove(route, began + out, back, stationX(station)); dur = out + back; emit('lean');
      } else {
        station = target;
        dur = base * (0.55 + 0.45 * Math.min(2, Math.abs(stationX(station) - from) / FLANK.x));
        began = commandMove(route, t, dur, stationX(station), true);
        emit('flank', { station, rider });
      }
      // Each new roll protects only once the last one has cooled down; within the cooldown it is a plain fast slide.
      // A quick second press (on to the far flank) extends the roll it chains from.
      const chaining = t < evadeUntil && t - evadeFrom < base;
      if (chaining || t >= evadeUntil + tun.evadeCool()) {
        if (!chaining) { evadeFrom = began; evades++; }
        evadeUntil = began + dur + 0.12;
        roll = { at: began, dur, dir: dir > 0 ? -1 : 1 }; lastRoll = t; emit('evade', { dir });
      }
      if (craft === 'striker' && level !== 'cruise') { strikeRun = { from: began, until: began + dur, hit: new Set() }; strikeTrail = null; }
      reauthor(); return;
    }
    // The pilot waits for a swing peak so its moves land in the sway.
    const bl = weaveAt.beatLen(p), startAt = peakAfterSim(t + 0.05);
    if (target === station) return;
    station = target;
    const running = route.moves.find(m => m.start < startAt && m.end > startAt && m.to !== m.from), at = running ? running.end : startAt;
    const stations = Math.max(1, Math.round(Math.abs(stationX(station) - laneX(route, at)) / FLANK.x));
    // It lands on a swing peak (the sway resumes from rest), at most a little longer than its whole beats.
    // At least ~1.1 s per flank so the hop stays a glide (lateral speed under ~45 units/s) at fast tempos.
    const beats = Math.max(level === 'cruise' ? 4 : 2, Math.ceil(1.1 / bl)) * stations, endAt = peakAfterSim(at + beats * bl - 0.15), dur = endAt > at + beats * bl * 0.8 && endAt < at + beats * bl * 1.8 ? endAt - at : beats * bl;
    const began = commandMove(route, startAt, dur, stationX(station));
    // Striker signature: a flank move in a push or burn is a strike, rolled, hitting everything it passes under.
    if (craft === 'striker' && level !== 'cruise') { strikeRun = { from: began, until: began + dur, hit: new Set() }; strikeTrail = null; }
    if ((level === 'burn' || craft === 'striker' && level === 'push') && tun.weave() && quality >= 0.8 && Math.max(cadFast, ctx.bike().cadence3s) >= tun.cadence()) { roll = { at: began, dur, dir: dir > 0 ? -1 : 1 }; lastRoll = t; emit('barrelRoll'); }
    emit('flank', { station, rider }); reauthor();
  };
  const goTo = (st: number, rider = true) => { for (let k = 0; k < 2 && station !== st; k++) flankMove(Math.sign(st - station), rider); };
  /** After a route change: shots and warned beams that would now connect with an on-band ship are spent as grazes. */
  const reauthor = () => {
    if (!(quality >= 0.8 && Math.max(cadFast, ctx.bike().cadence3s) >= tun.cadence())) return;
    for (const b of bolts) if (!b.open && b.vy > 0.5 && !b.evaded && missDistance(route, t, b.x, b.y, b, SHIP_Y) < ROUTE.clearance) { effect('graze', b.x, b.y); b.y = 200; }
    for (let i = beams.length - 1; i >= 0; i--) { const bm = beams[i]; if (!bm.fired && !bm.open && [0, 0.08, 0.16, 0.24].some(d => Math.abs(routeX(route, bm.fireAt + d) - bm.x) < ROUTE.clearance)) beams.splice(i, 1); }
  };
  const paddleArmed = { L: true, R: true };
  /** Where an enemy is headed (entering wings report their slot), for the pilot and the elite cue. */
  const aimX = (e: EnemyView) => e.entry && e.age < e.entry.duration ? e.entry.toX : e.x;
  /** Hands-off pilot: the busiest flank of ordinary enemies arriving or in range (the harness bot also chases elites). */
  const pilotPick = () => {
    const score = [-1, 0, 1].map(st => enemies.reduce((a, e) => a + (e.hp > 0 && !e.passing && !e.resolved && e.y > -80 && e.y < SHIP_Y - 12 && Math.abs(aimX(e) - stationX(st)) <= FLANK.reach
      ? (e.elite ? (opts.smartTarget ? 8 : 0) : e.parentId ? 3 : e.kind === 'boss' ? (enemies.some(m => m.parentId === e.id && m.hp > 0) ? 0 : 3) : 1) : 0), 0));
    const best = [-1, 0, 1].reduce((b, st) => score[st + 1] > score[b + 1] ? st : b, station);
    return score[best + 1] > score[station + 1] * 1.25 + 1 ? best : station;
  };
  /** Count an enemy toward its formation once: when it dies, or when it gets past the ship. */
  const resolve = (e: EnemyView, killedIt: boolean) => {
    e.resolved = true;
    const squad = e.formation !== undefined ? squads.get(e.formation) : undefined;
    if (squad) {
      if (killedIt) squad.killed++;
      if (--squad.left <= 0 && squad.elite) {
        // Elites are a bonus for attentive riders: letting them go never lowers the clear rate.
        squads.delete(e.formation!); eliteSeen++;
        if (squad.killed === squad.total) {
          eliteCleared++; score += 700 * squad.total; if (coverLeft <= 0) charge = Math.min(100, charge + 25);
          effect('perfect', e.x, e.y, 2.5); emit('eliteCleared'); announce('Elite wing down · Nova charged');
        }
      } else if (squad.left <= 0) {
        squads.delete(e.formation!); clearKilled += squad.killed; clearTotal += squad.total;
        const perfect = squad.killed === squad.total && squad.total >= 5 && !e.ground;
        lastClear = { pct: Math.round(squad.killed / squad.total * 100), perfect, at: t };
        if (perfect) {
          perfectStreak++; perfects++; score += Math.round(60 * squad.total * (1 + 0.5 * Math.min(4, perfectStreak - 1)));
          effect('perfect', e.x, e.y, 2, e.ground); emit('formationPerfect', { size: squad.total, streak: perfectStreak });
        } else if (!e.ground && squad.total >= 5 && t > elitePursuitUntil) perfectStreak = 0;
        if (!e.ground && squad.total >= 5) airResolved++;
      }
    }
  };
  const shot = (sx: number, kind: ShotView['kind'], target: EnemyView | undefined, damage: number) => {
    const ey = shipY - 5, dy = (target?.y ?? -20) - ey, dx = (target?.x ?? sx) - sx, d = Math.hypot(dx, dy) || 1;
    shots.push({ id: ++id, x: sx, y: ey, vx: dx / d * 105, vy: dy / d * 105, damage, kind, tier: gunLevel });
  };
  if (!menu) launch();
  const hooks = (): SfSnapshot['hooks'] => ({ powerFtp: craft === 'escort' ? targetFtp : protectedTarget(), cadence: rpmAsk !== null ? rpmAsk + 3 : Math.round(cadBase), boss: !!boss, drive: level });
  return {
    inMenu: () => menu, isOver: () => done,
    receive(a: unknown) {
      if (a && typeof a === 'object' && 'type' in a) actions.push(a as { type: string; craft?: CraftId; direction?: number });
    },
    update(dt) {
      if (done) return;
      const bike = ctx.bike(), pressed = ctx.input().pressed;
      // Fast-smoothed instantaneous cadence responds to spin-ups within ~0.35s instead of waiting on the 3s average.
      cadFast = fastCadence(cadFast, bike.raw.cadence, dt, tun.cadSmooth());
      const liveCadence = Math.max(cadFast, bike.cadence3s);
      if (menu) {
        // Left / up go back through the flyable craft, right / down forward.
        const step = pressed.has('left') || pressed.has('up') ? -1 : pressed.has('right') || pressed.has('down') ? 1 : 0;
        if (step) { const list = CRAFTS.filter(canFly), i = list.indexOf(craft); craft = list[(i + step + list.length) % list.length] ?? craft; }
        if (pressed.has('a') || pressed.has('b')) actions.push({ type: 'launch' });
        for (const a of actions.splice(0)) {
          if (a.type === 'craft' && a.craft && CRAFTS.includes(a.craft) && canFly(a.craft)) craft = a.craft;
          if (a.type === 'launch') launch();
        }
        if (liveCadence > 30) menuT += dt;
        if (menuT >= 20) launch();
        return;
      }
      t += dt; p = ctx.media ? ctx.media.positionS() : t;
      music = director.step(p);
      amp += (music.intensity - amp) * (1 - Math.exp(-dt / 1.5)); ampMean += (music.intensity - ampMean) * (1 - Math.exp(-dt / 60));
      // Relative to the track's recent level: quiet passages hit softer, loud ones harder, with the same power on average.
      const ampMul = clamp(1 + 0.9 * (amp - ampMean), 0.7, 1.35);
      coverLeft = Math.max(0, coverLeft - dt); rejoinLeft = Math.max(0, rejoinLeft - dt);
      if (pressed.has('a') || pressed.has('y') || pressed.has('powerUpR')) nova();
      // Retarget: arrow keys / d-pad, or a firm squeeze of an analog paddle (re-arms when it relaxes).
      const input = ctx.input();
      if (pressed.has('left') || paddleArmed.L && input.paddleL > 0.6) flankMove(-1);
      if (pressed.has('right') || paddleArmed.R && input.paddleR > 0.6) flankMove(1);
      paddleArmed.L = input.paddleL > 0.6 ? false : input.paddleL < 0.3 ? true : paddleArmed.L;
      paddleArmed.R = input.paddleR > 0.6 ? false : input.paddleR < 0.3 ? true : paddleArmed.R;
      // Z / left power: snap to an elite or the flagship.
      if (pressed.has('z') || pressed.has('powerUpL')) actions.push({ type: 'snap' });
      for (const a of actions.splice(0)) {
        if (a.type === 'nova') nova();
        if (a.type === 'target' || a.type === 'flank') flankMove(Math.sign(a.direction ?? 1) || 1);
        // Z / left power: dive to the flank of an incoming elite wing.
        if (a.type === 'snap') { const el = enemies.find(e => e.elite && e.hp > 0 && !e.passing); if (el) goTo(stationOf(aimX(el))); }
      }
      const protectedRide = coverLeft > 0 || rejoinLeft > 0;
      const erg = ergCraft(), striker = craft === 'striker';
      // Drive level for this moment: protection and the breather always cruise.
      driveNow = drive.step(p);
      const breatherNow = !!seg && seg.t1 - seg.t0 > 60 && p >= seg.t1 - 14;
      level = protectedRide || breatherNow || !started || !tun.drive() ? 'cruise' : driveNow.level;
      const calmSection = music.kind === 'break' || music.kind === 'outro';
      const wanted = protectedRide ? tun.recovery() : erg ? (level === 'cruise' && calmSection ? (striker ? 0.6 : 0.56) : ergFor(level)) : 0.65;
      if (Math.abs(wanted - lastWanted) > 0.005) { settleLeft = tun.settle(); lastWanted = wanted; }
      targetFtp += (wanted - targetFtp) * (1 - Math.exp(-dt / 2.5));
      const scaled = erg ? Math.min(ctx.profile.settings.ergCapFtpFraction, Math.max(60 / ctx.profile.ftp, targetFtp * difficulty())) : 0.65;
      // The Cruiser's band lifts a little with the drive (it stays conversational); the Striker's on gears lifts hard.
      const lift0 = erg ? 0 : rank(level), sBand = STRIKER_SIM[level];
      const floor = protectedRide ? 0 : erg ? scaled * 0.85 : striker ? sBand[0] : tun.floor() + lift0 * 0.02;
      const ceiling = protectedRide ? 0 : erg ? scaled * 1.15 : striker ? sBand[1] : tun.ceiling() + lift0 * 0.015;
      const pedalling = liveCadence >= tun.cadence();
      const under = !pedalling || bike.ftpFraction < floor;
      // Spinning up into a push/burn overshoots the band for a few seconds before the gear is found: forgiven, briefly.
      if (rank(level) > rank(prevLevel)) surgeLeft = tun.surgeS();
      surgeLeft = level === 'cruise' ? 0 : Math.max(0, surgeLeft - dt);
      const over = ceiling > 0 && bike.ftpFraction > ceiling + (surgeLeft > 0 ? tun.surgeRoom() : 0);
      settleLeft = Math.max(0, settleLeft - dt);
      const settling = t < tun.start() || erg && settleLeft > 0 && pedalling;
      const ok = !under && !over && !protectedRide && !settling;
      underS = under && !protectedRide && !settling ? underS + dt : 0;
      const desiredQuality = protectedRide ? (pedalling ? 1 : 0.3) : underS > tun.grace() ? clamp(1 - (underS - tun.grace()) / 8, 0, 1) : 1;
      quality += (desiredQuality - quality) * (1 - Math.exp(-dt / 1.5));
      effort = { status: protectedRide ? 'recover' : settling ? 'settling' : under ? 'under' : over ? 'over' : 'on',
        targetWatts: Math.round(scaled * ctx.profile.ftp), floorWatts: Math.round(floor * ctx.profile.ftp), ceilingWatts: Math.round(ceiling * ctx.profile.ftp), erg };
      if (erg) ctx.resistance.set({ id: 'squadron', mode: 'erg', ftpFraction: targetFtp });
      else ctx.resistance.set({ id: 'squadron', mode: 'sim', gradePct: (level === 'burn' ? tun.windBurn() : level === 'push' ? tun.windPush() : 0) * (striker ? 2 : craft === 'gunship' ? 0 : 1) });
      // The spin ask is relative to the rider's own cruising cadence (learned slowly while cruising); the Escort has none.
      if (craft !== 'escort' && level === 'cruise' && pedalling && !protectedRide && t > tun.start()) {
        // A running mean at first (the first push already fits this rider), then a slow average.
        cadLearnS += dt; cadBase = clamp(cadBase + (bike.cadence3s - cadBase) * (1 - Math.exp(-dt / clamp(cadLearnS, 3, tun.cadLearn()))), tun.cadLo(), Math.max(tun.cadLo(), tun.cadHi()));
      }
      rpmAsk = craft !== 'escort' && level !== 'cruise' ? spinAsk(level) : null;
      driveMet = level === 'cruise' || pedalling && !under && (rpmAsk === null || liveCadence >= rpmAsk - 2);
      if (level !== 'cruise') held[level] += (Number(driveMet) - held[level]) * (1 - Math.exp(-dt / 20));
      missS = level !== 'cruise' && !driveMet ? missS + dt : 0; exposed = missS > tun.driveGrace();
      // Ground speed: earned. Missing a push or burn falls back one level; cruising speed never depends on effort.
      const want = levelSpeed(driveMet ? level : DRIVES[Math.max(0, rank(level) - 1)]);
      let targetSpeed = want;
      // In the breather, ease the speed so the ship reaches the next place exactly as the song changes.
      if (breatherNow && switchS > 0 && seg && !finalSeg) targetSpeed = clamp((switchS - routeS()) / Math.max(0.5, seg.t1 - p), tun.speedCruise() * 0.7, tun.speedCruise() * 1.8);
      speed += (targetSpeed - speed) * (1 - Math.exp(-dt / (targetSpeed > speed ? 1.2 : 2)));
      pace += (want - pace) * (1 - Math.exp(-dt / (want > pace ? 1.2 : 2)));
      dist += speed * dt;
      // Any change into a push/burn is called out, including coming out of Nova cover or a regroup mid-phrase.
      if (level !== prevLevel) {
        const wTxt = erg ? `${Math.round(ergFor(level) * ctx.profile.ftp * difficulty())} W` : rpmAsk ? `spin up · ${rpmAsk} RPM` : '';
        // A re-entry off the phrase line never talks over a banner raised this second (new airspace, a song title).
        if (level !== 'cruise') { if (driveNow.changed || t > bannerUntil - 3) announce(`${level === 'burn' ? 'Burn' : 'Push'}${wTxt ? ` · ${wTxt}` : ''}`); emit('drive', { level }); }
      }
      prevLevel = level;
      // Burn tally: a short shout as it ends (not a scorecard).
      if (level === 'burn') {
        if (!burn) { burn = { t, kills, elites: eliteCleared, held: 0, total: 0 }; burns++; }
        burn.total += dt; burnS += dt; if (driveMet) { burn.held += dt; burnHeldS += dt; }
      } else if (burn) {
        const down = kills - burn.kills, el = eliteCleared - burn.elites, held = Math.round(burn.held / Math.max(1e-6, burn.total) * 100);
        if (burn.total > 6) { announce(`Burn · ${down} down${el ? ` · ${el} elite wing${el > 1 ? 's' : ''}` : ''} · ${held}% speed`); emit('burnDone', { kills: down, elites: el, held }); }
        burn = null;
      }
      if (ok) {
        onTargetS += dt; charge = Math.min(100, charge + dt * 100 / tun.chargeS());
        earned += dt; while (earned >= tun.earnS()) { earned -= tun.earnS(); salvage += 10; score += 25; }
      }
      // Craft level (persistent) can rise mid-ride; its perks apply at once.
      const craftLvl = levelOf(craft);
      if (craftLvl !== rideLevel) {
        if (rideLevel) { announce(`${craftName(craft)} level ${craftLvl} · ${rewardFor(craft, craftLvl)}`); effect('upgrade', x, SHIP_Y); emit('craftLevel', { level: craftLvl }); }
        rideLevel = craftLvl; pk = perks(craft, craftLvl);
      }
      // A new tier unfolds on the next bar line (bounded wait), so the upgrade lands with the music.
      const newLevel = arsenalTier(onTargetS, pk.arsenalCap, tun.pace());
      if (newLevel > gunLevel && tierWaitFrom < 0) tierWaitFrom = t;
      if (newLevel > gunLevel && (music.downbeat || music.phrase || !timeline?.downbeats.length || t - tierWaitFrom > 2.5)) { tierWaitFrom = -1; gunLevel = newLevel; announce(`Arsenal ${gunLevel} · ${TIER_NAMES[gunLevel]}`); effect('upgrade', x, SHIP_Y); emit('gunUpgrade', { level: gunLevel }); }
      // Burning at full speed: rapid fire.
      rapid = level === 'burn' && driveMet;
      // Choreographed flight: follow the scheduled route; a sloppy pilot lags it and loses the authored misses.
      const alert = pedalling ? quality : 0;
      pOff = p - t; holdRoute(route, t);
      // Each phrase picks a hot flank. Without rider input for a phrase, the pilot flies to the busiest flank every few bars.
      if (music.phrase) hotFlank = Math.floor(ctx.rng() * 3) - 1;
      if (music.downbeat || !timeline?.downbeats.length && music.phrase) pilotBars++;
      if (pilotBars >= (opts.smartTarget ? 1 : 4) && t - lastInputT > 16 && !movePending(route, t) && !protectedRide) { pilotBars = 0; const best = pilotPick(); if (best !== station) goTo(best, false); }
      const routeNow = routeX(route, t), routeV = (routeNow - routeX(route, t - dt)) / Math.max(dt, 1e-3);
      // On target the ship tracks the choreographed route exactly. Below target it gets sloppy: the weave runs late and
      // smaller, a lazy wobble creeps in, and a loose spring overshoots — and fire is no longer authored to miss it.
      const slop = clamp(1 - alert / 0.8, 0, 1), moving = moveActivity(route, t);
      if (slop <= 0) { x += routeV * dt + (routeNow - x) * (1 - Math.exp(-dt * 14)); shipV = routeV; }
      else {
        const late = t - 0.22 * slop, wob = (Math.sin(t * 2.3) * 0.6 + Math.sin(t * 0.9 + 1) * 0.4) * 5 * slop;
        const target = laneX(route, t) + (route.weave ? route.weave(late) : 0) * (1 - 0.35 * slop) + wob, k = 60, c = 2 * Math.sqrt(k) * (1 - 0.6 * slop);
        shipV += (k * (target - x) - c * shipV) * dt; x += shipV * dt;
      }
      const liftOn = tun.weave() ? weaveAt.lift(p, moving) * tun.weave() : 0;
      // An evasive roll also ducks under the fire (visual only: the ship stays on its row).
      const evading = t < evadeUntil ? Math.sin(Math.PI * clamp((t - evadeFrom) / Math.max(0.1, evadeUntil - evadeFrom), 0, 1)) : 0;
      lift += ((liftOn * (1 - slop) + Math.sin(t * 1.3) * 0.8 * slop - 2.5 * evading) - lift) * (1 - Math.exp(-dt * 12));
      // Now and then, a barrel roll on a drop's phrase start (two beats, landing on the beat; on target only).
      if (music.phrase && music.kind === 'drop' && slop <= 0 && t - lastRoll > 35 && tun.weave() && ((Math.sin(Math.round(p) * 12.9898) * 43758.5453) % 1 + 1) % 1 < 0.6) {
        lastRoll = t; roll = { at: t, dur: 2 * weaveAt.beatLen(p), dir: shipV >= 0 ? -1 : 1 }; emit('barrelRoll');
      }
      const vx = (x - prevX) / Math.max(dt, 1e-3); prevX = x;
      dodge += (clamp(Math.abs(vx) / 30, 0, 1) - dodge) * (1 - Math.exp(-dt * 4));
      shipY = SHIP_Y - dodge * 1.5;
      bank += (clamp(vx * -0.016, -0.5, 0.5) - bank) * (1 - Math.exp(-dt * 6));
      if (music.phrase) encounter++;
      // Segments: one place per song (mixes split at seams). One flagship each; a breather and scorecard at the end.
      // Set up each segment once, keyed by its index: snapshot() may consult the segmenter before the first update, which
      // used to swallow the first segment's change (the first song always drew the carrier).
      const at = segmenter.at(p); seg = at.segment;
      if (seg.index !== plannedSeg) {
        plannedSeg = seg.index;
        segBase = { t, onTargetS, clearKilled, clearTotal, perfects, airResolved, eliteCleared, eliteSeen };
        segBoss = null; bossDone = false; bossAt = null; scorecard = null;
        // Name the song only when it changes: a mix split into several places keeps playing the same track.
        if (seg.index > 0) announce(seg.title && seg.part === 0 && seg.title !== lastTitle ? `Now entering · ${seg.title}` : 'New airspace');
        lastTitle = seg.title;
        // Plan this segment's path: turns only over open city/ocean, starting on phrases.
        // Distances ahead come from the drive forecast (turns are scenery: a rider below the drive just meets them late).
        const spans = aheadSpans(seg.t1), sNow = routeS(), sEnd = sNow + spanDistance(spans, expectSpeed), phrases = timeline?.phrases ?? [];
        const distTo = (q: number) => spanDistance(spans.filter(x => x.t0 < q).map(x => ({ ...x, t1: Math.min(x.t1, q) })), expectSpeed);
        const snap = (s: number) => { if (!phrases.length || !spans.length) return s; const pp = timeAtDistance(spans, expectSpeed, s - sNow), ph = phrases[after(phrases, pp - 1e-6)]; return ph === undefined ? s : sNow + distTo(ph); };
        planTurns(world, sNow, sEnd, isOpenBiome(seg.biome), mulberry(seg.seed ^ 0x7e11), snap);
        const o = world.pose(sNow); curFrame = { ...o, s: sNow, biome: seg.biome, seed: seg.seed }; switchS = -1;
      }
      // The set's last place has no next one: no seam ahead, and the breather keeps its own speed.
      finalSeg = !segmenter.peek();
      // Where the next place starts: forecast from the drive, gliding (never jumping) as the rider's speed differs.
      { const target = routeS() + spanDistance(aheadSpans(seg.t1), expectSpeed);
        switchS = switchS < 0 ? target : switchS + clamp(target - switchS, -6 * dt, 6 * dt); }
      // No new enemies for the last 14 s, so the sky has emptied by the time the scorecard shows (last 6 s).
      const breather = seg.t1 - seg.t0 > 60 && p >= seg.t1 - 14;
      if (breather && !scorecard && p >= seg.t1 - 6 && t - segBase.t > 30) {
        const elapsed = Math.max(1, t - segBase.t - (segBase.t < tun.start() ? tun.start() : 0)), total = clearTotal - segBase.clearTotal, airs = airResolved - segBase.airResolved, es = eliteSeen - segBase.eliteSeen;
        const stats = { onTargetFrac: (onTargetS - segBase.onTargetS) / elapsed, clearRate: total ? (clearKilled - segBase.clearKilled) / total : 0,
          perfectFrac: airs ? (perfects - segBase.perfects) / airs : 0, eliteFrac: es ? (eliteCleared - segBase.eliteCleared) / es : null, boss: segBoss };
        const g = gradeSegment(stats); grades.push(g.grade);
        scorecard = { title: seg.title || 'Airspace cleared', grade: g.grade, score: g.score, clearPct: Math.round(stats.clearRate * 100), onTargetPct: Math.round(Math.min(1, stats.onTargetFrac) * 100),
          perfects: perfects - segBase.perfects, elites: es ? `${eliteCleared - segBase.eliteCleared}/${es}` : '–', boss: segBoss === 'defeated' ? 'Destroyed' : segBoss === 'escaped' ? 'Escaped' : '–', at: t };
        emit('segmentGrade', { grade: g.grade, score: g.score });
      }
      if (!boss && !bossDone && bossAt === null && seg.bossAt !== null && p >= seg.bossAt - 8 && p < seg.t1 - Math.min(60, (seg.t1 - seg.t0) * 0.3)) bossAt = Math.max(seg.bossAt, p + 1);
      if (!boss && bossAt !== null && p >= bossAt) {
        bossDone = true;
        const hp = tun.bossHull() + (sector - 1) * 100;
        boss = { id: ++id, kind: 'boss', x: 0, y: -500, entry:{fromX:0,fromY:-500,toX:0,toY:14,duration:7}, hp, maxHp: hp, age: 0, fireAt: 2, bossStyle: (sector - 1) % 5 };
        enemies.push(boss);
        for (const mountX of [-15,0,15]) {
          const hp = Math.max(24, tun.bossHull()*0.1);
          enemies.push({id:++id,kind:'turret',parentId:boss.id,mountX,x:mountX,y:-496,hp,maxHp:hp,age:0,fireAt:3,bossStyle:0});
        }
        bossStart = p; announce(`${SECTORS[(sector - 1) % 5].name} · flagship inbound`); emit('bossArrived');
      }
      // The flagship leaves in time for the breather if it outlasts its fight window.
      if (boss && (p - bossStart >= tun.bossTime() || seg.t1 - seg.t0 > 60 && p >= seg.t1 - 14)) {
        const i = enemies.indexOf(boss); if (i >= 0) enemies.splice(i, 1);
        for(let i=enemies.length-1;i>=0;i--) if(enemies[i].parentId===boss.id) enemies.splice(i,1);
        escaped++; sector++; boss = null; bossAt = null; segBoss = 'escaped'; emit('bossEscaped'); announce('Flagship escaped · back to cruise');
      }
      if (!wall && !protectedRide && !breather && (music.kind === 'build' || music.kind === 'drop') && music.downbeat && t - lastWall > 7) {
        const shooter = enemies.filter(e => inCombat(e) && !e.ground && !e.parentId && e.kind !== 'boss' && e.y > -20 && e.y < 35)
          // A wing one flank over, not already under your locks, fires it across your line.
          .sort((a, b) => Number(locks.includes(a.id)) - Number(locks.includes(b.id)) || Math.abs(Math.abs(a.x - x) - FLANK.x) - Math.abs(Math.abs(b.x - x) - FLANK.x))[0];
        if (shooter) { wall = { id: shooter.id, at: t + 0.6 }; lastWall = t; }
      }
      spawnIn -= dt;
      // Faster drive, faster arrivals: formations come more often and pass sooner.
      const gap = boss ? 7 : [2.6, 2.2, 1.8][rank(level)];
      if (((music.downbeat || music.phrase || !timeline?.downbeats.length && music.beat) && p - lastSpawn > gap || spawnIn <= 0) && !protectedRide && !breather) {
        spawn(); lastSpawn = p; spawnIn = boss ? 8 : [4, 3.4, 2.8][rank(level)];
      }
      groundIn-=dt;
      if(groundIn<=0 && !protectedRide && !breather) {spawnGround();groundIn=12;}
      // Where you fly is what you hit: locks fill your own flank first (flagship parts leading), then spill a little
      // into the next one. Elites only lock from their own flank.
      const candidates = targetable(), lx = laneX(route, t), dxOf = (e: EnemyView) => Math.abs(e.x - lx);
      const own = candidates.filter(e => dxOf(e) <= FLANK.reach).sort((a, b) => Number(!!b.parentId || b.kind === 'boss') - Number(!!a.parentId || a.kind === 'boss') || b.y - a.y);
      const spill = candidates.filter(e => !e.elite && dxOf(e) > FLANK.reach && dxOf(e) <= FLANK.spill).sort((a, b) => dxOf(a) - dxOf(b) || b.y - a.y);
      selectedId = own[0]?.id ?? null; selectedGroup = own[0] ? groupOf(own[0]) : null;
      if (own.some(e => e.elite)) elitePursuitUntil = t + 6;
      const elite = enemies.find(e => e.elite && e.hp > 0 && !e.passing && e.y > -200);
      eliteHint = elite ? (Math.sign(stationOf(aimX(elite)) - station) || 0) as -1 | 0 | 1 : 0;
      // Beat weapons: every craft fires its signature weapon on the music's grid (no painting, no waiting for a volley).
      if (music.beat) beatCount++;
      const barLine = music.downbeat || !timeline?.downbeats.length && music.beat && beatCount % 4 === 1;
      const onBeat = music.beat || barLine, steadyFire = pedalling && quality >= 0.8, aimed = [...own, ...spill];
      if (steadyFire && aimed.length) {
        const kind = weapon();
        if (kind === 'missiles' && onBeat) {
          // Cruiser: missiles at the next targets on each beat, a gold salvo on the bar line; all land on the next beat.
          const n = missileCount(gunLevel, barLine, pk.salvo), aim = spread(aimed, n), hitAt = impactAt();
          const full = barLine && new Set(aim).size >= Math.min(3, n);
          if (full) { fullLockAt = t; score += 25 * n; effect('volley', x, shipY); emit('fullLock', { locks: n }); }
          aim.forEach((e, i) => {
            lasers.push({ id: ++id, targetId: e.id, sx: x, sy: shipY - 3, x: e.x, y: e.y, at: t + i * 0.03, hitAt, height: e.ground ? -3.5 : e.kind === 'boss' ? 13 : 12,
              side: (i % 2 ? 1 : -1) * (8 + (i >> 1) * 3), damage: DAMAGE.missile(gunLevel) * (full ? 1.5 : 1) * ampMul, hit: false, tier: gunLevel, full, amp });
            emit('lockAcquired', { target: e.id, count: i + 1 });
          });
          emit('lockVolley', { locks: n }); volleys++; if (barLine) volleyAt = t;
        } else if (kind === 'arc' && onBeat) {
          // Escort: arc lightning strikes the lead target on each beat and jumps through its neighbours (one more on the bar).
          const chain = arcChain(aimed[0], candidates, arcHops(gunLevel) + (barLine ? 1 : 0), 16), pts = [x, shipY - 3, 11];
          chain.forEach((e, hop) => { e.hp -= DAMAGE.arc(gunLevel, hop) * ampMul * armour(e); pts.push(e.x, e.y, e.ground ? -3.5 : e.kind === 'boss' ? 13 : 12); effect('intercept', e.x, e.y, 0.8); });
          arcs.push({ id: ++id, at: t, pts, tier: gunLevel, ...(barLine ? { major: true } : {}) }); emit('arc', { hops: chain.length }); volleys++; if (barLine) volleyAt = t;
        } else if (kind === 'rail' && music.eighth) {
          // Striker: twin rails fire instantly on every eighth note, alternating cannons.
          spread(aimed, railCount(gunLevel, pk.salvo)).forEach(e => {
            railSide = -railSide; e.hp -= DAMAGE.rail(gunLevel) * ampMul * armour(e); effect('intercept', e.x, e.y, 0.7);
            rails.push({ id: ++id, at: t, sx: x + railSide * 1.8, sy: shipY - 4, x: e.x, y: e.y, height: e.ground ? -3.5 : e.kind === 'boss' ? 13 : 12, tier: gunLevel });
          });
          emit('rail'); volleys++; if (barLine) volleyAt = t;
        } else if (kind === 'flak' && onBeat) {
          // Gunship: a flak shell on each beat (more on the bar line) at the thickest cluster; it bursts on the next beat.
          const hitAt = impactAt(), radius = pk.flakRadius; let pool = own.length ? own : spill;
          for (let k = 0; k < 1 + (barLine ? 1 + pk.salvo : 0); k++) {
            const a = flakAim(pool, radius) ?? aimed[0];
            shells.push({ id: ++id, targetId: a.id, sx: x, sy: shipY - 3, x: a.x, y: a.y, height: a.ground ? -3.5 : a.kind === 'boss' ? 13 : 12, at: t, hitAt, radius, tier: gunLevel, hit: false });
            const rest = pool.filter(e => Math.hypot(e.x - a.x, e.y - a.y) > radius); pool = rest.length ? rest : aimed;
          }
          emit('flakFired'); volleys++; if (barLine) volleyAt = t;
        }
      }
      // Lock rings: targets with missiles or shells still in flight.
      locks.length = 0;
      for (const l of lasers) if (!l.hit && !l.heavy && locks.length < lockCapacity()) locks.push(l.targetId);
      for (const sh of shells) if (!sh.hit && locks.length < lockCapacity()) locks.push(sh.targetId);
      fireIn -= dt;
      if ((fireIn <= 0 || (music.beat || music.hit) && fireIn < 0.15) && quality > 0.05 && pedalling) {
        const targets = [...own, ...spill], bossNear = !!boss && inCombat(boss) && dxOf(boss) <= FLANK.spill;
        const n = Math.min(3, gunLevel) + (craft === 'escort' ? 0 : 1);
        for (let i = 0; i < n; i++) shot(x + (i - (n - 1) / 2) * 2.3, 'pulse', bossNear && i >= 2 ? boss! : targets[i % Math.max(1, targets.length)], (2 + gunLevel * 0.5) * ampMul);

        for (let i = 0; i < pk.wingmen; i++) shot(x + WING_OFFSETS[i], 'wing', targets[i % Math.max(1, targets.length)], 2.5);
        fireIn = (rapid ? 0.2 : 0.45) / Math.max(0.1, quality) / clamp(1 + 0.5 * (amp - ampMean), 0.8, 1.2);
      }
      const steady = pedalling && quality >= 0.8;
      // Heavy escort (craft level 7): a homing missile from behind the ship at the toughest target, on the beat.
      heavyIn -= dt;
      if (pk.heavy && steady && heavyIn <= 0 && (music.beat || heavyIn < -0.6) && own.length + spill.length) {
        const target = [...own, ...spill].sort((a, b) => Number(!!b.parentId) - Number(!!a.parentId) || b.hp - a.hp)[0];
        lasers.push({ id: ++id, targetId: target.id, sx: x, sy: shipY + 6, x: target.x, y: target.y, at: t, hitAt: impactAt(), height: target.ground ? -3.5 : 12, side: 22, damage: 40, hit: false, tier: gunLevel, heavy: true });
        heavyIn = 3.2;
      }
      if (strikeRun && t > strikeRun.until + 0.1) strikeRun = null;
      if (strikeRun && t >= strikeRun.from && steady) {
        if (!strikeTrail) strikeTrail = { x0: x, x1: x, from: strikeRun.from, until: strikeRun.until };
        strikeTrail.x1 = x;
        for (const e of enemies) if (inCombat(e) && !strikeRun.hit.has(e.id) && Math.abs(e.x - x) < pk.strikeWidth) {
          strikeRun.hit.add(e.id); strikeHits++; score += 20;
          e.hp -= (40 + gunLevel * 8) * pk.strike * ampMul * (e.kind === 'boss' ? (enemies.some(m => m.parentId === e.id && m.hp > 0) ? 0.2 : 0.65) : 1);
          effect('strike', e.x, e.y, 1.6); emit('strike'); // the slash marks the hit; no extra flash (a column of hits would flare)
        }
      }
      if (craft === 'escort' && steady) {
        // Escort signature 1: wingmen shoot down nearby bullets for score.
        eatIn -= dt;
        if (eatIn <= 0) {
          eatIn = 0.5;
          for (let i = 0; i < pk.wingmen; i++) {
            const wx = x + WING_OFFSETS[i];
            let best = -1, bestD = pk.interceptRange;
            bolts.forEach((b, j) => { const d = Math.hypot(b.x - wx, b.y - SHIP_Y); if (b.vy > 0 && b.y < SHIP_Y - 2 && d < bestD) { bestD = d; best = j; } });
            if (best >= 0) { const b = bolts[best]; effect('intercept', b.x, b.y); b.y = 200; score += 10; eaten++; }
          }
        }
        // Escort signature 2: a wide beam sweeps up the ship's lane on each phrase.
        if ((music.phrase || !timeline?.phrases.length && t - lastBeam >= 16) && t - lastBeam > 4) {
          lastBeam = t; effect('beam', x, SHIP_Y, pk.beamWidth); emit('beam');
          for (const e of enemies) if (inCombat(e) && Math.abs(e.x - x) < pk.beamWidth) {
            e.hp -= (45 + gunLevel * 6) * (e.kind === 'boss' ? (enemies.some(m => m.parentId === e.id && m.hp > 0) ? 0.2 : 0.65) : 1);
            effect('intercept', e.x, e.y);
          }
        }
      }
      for (const e of enemies) {
        if (e.hp <= 0) continue;
        e.age += dt;
        const oldX=e.x, oldY=e.y;
        if (e.ground && e.wx !== undefined) {
          // World-anchored: follow the ground as it scrolls and swings beneath the ship.
          const l = toLocal(world.pose(routeS()), e.wx, e.wz!); e.x = l.lx; e.y = SHIP_Y - l.ahead;
          if (e.passing) { if (e.y > 140 || Math.abs(e.x) > 110) { e.hp = -1; e.fled = true; } continue; }
        }
        if (e.passing) {
          // Escaped enemies peel away around the ship and leave the screen instead of vanishing beside it.
          e.y += dt * (e.ground ? speed : (24 + Math.min(20, (e.y - SHIP_Y) * 0.8)) * rel());
          if (!e.ground) e.x += (e.x >= x ? 1 : -1) * dt * 16;
          e.heading = Math.atan2(e.x - oldX, e.y - oldY);
          if (e.y > 140 || Math.abs(e.x) > 110) { e.hp = -1; e.fled = true; }
          continue;
        }
        if (e.parentId) { if (!boss || boss.id !== e.parentId) { e.hp=-1;e.y=SHIP_Y;continue; } e.x=boss.x+(e.mountX??0);e.y=boss.y+4; }
        else if(!advanceEntry(e)) {
          if (e.elite) e.y += dt * 14 * rel();
          else
          if(e.kind==='boss') {e.x=Math.sin((e.age-7)*(0.3+e.bossStyle*0.08))*8;e.y=16+Math.sin((e.age-7)*0.4)*3;}
          else if(!e.ground){e.y+=dt*(e.kind==='armor'?7:10)*rel();if(e.kind==='weaver')e.x+=Math.cos(e.age*1.4+e.id)*dt*9;else if(e.kind==='tank')e.x+=Math.sin(e.age*0.6)*dt*2;}
        }
        e.heading=Math.atan2(e.x-oldX,e.y-oldY);
        if (wall?.id === e.id) {
          e.warn = 1;
          if (!inCombat(e)) wall = null;
          else if (t >= wall.at && (music.beat || t >= wall.at + 0.5)) {
            const raw = wallPattern(e, x, shipY);
            for (const shot of alert >= 0.8 ? choreograph(route, t, e.x, e.y, raw, SHIP_Y, true) : raw) {
              if (bolts.length >= MAX_BOLTS) break;
              bolts.push({ id: ++id, x: e.x, y: e.y, height: 12, wall: true, ...shot }); bulletsFired++;
            }
            wall = null; e.fireAt = Math.max(e.fireAt, e.age + 1.5); emit('wall');
          }
        } else if (e.lancer) {
          // Lancer: warn about a bar ahead, fire on the bar line. On target, a beam that would cross the route is held back.
          const owned = beams.find(b => b.ownerId === e.id && t < b.until);
          e.warn = owned ? clamp((t - owned.warnAt) / Math.max(0.1, owned.fireAt - owned.warnAt), 0, 1) : 0;
          if (!owned && inCombat(e) && (!e.entry || e.age >= e.entry.duration) && e.age >= (e.beamReadyAt ?? 0) && e.y > -15 && e.y < 40) {
            let fireAt = barAfter(t + 1);
            if (beams.some(b => Math.abs(b.fireAt - fireAt) < 0.05)) fireAt = beatAfter(fireAt + 0.05); // a second lancer takes the next beat
            const open = alert >= 0.8 && exposed && ctx.rng() < tun.exposure();
            const safe = alert < 0.8 || open || [0, 0.08, 0.16, 0.24].every(d => Math.abs(routeX(route, fireAt + d) - e.x) >= ROUTE.clearance);
            if (safe) { beams.push({ id: ++id, ownerId: e.id, x: e.x, y: e.y, warnAt: t, fireAt, until: fireAt + 0.25, ...(open ? { open: true } : {}) }); e.beamReadyAt = e.age + (fireAt - t) + 3.5; emit('beamWarn'); }
            else e.beamReadyAt = e.age + 0.5;
          }
        } else e.warn = e.fireAt < 1e8 && inCombat(e) ? clamp(1 - (e.fireAt - e.age) / 0.6, 0, 1) : 0;
        // Volleys land on the beat (bounded wait), and calm sections fire less.
        if (wall?.id !== e.id && inCombat(e) && e.age >= e.fireAt && (music.beat || e.age >= e.fireAt + 0.7)) {
          // Calm sections fire less; faster drives bring more enemies, each firing a little less.
          e.fireAt=e.age+FIRE_EVERY[e.kind]*(music.kind==='break'||music.kind==='outro'?1.6:1)*[1,1.15,1.35][rank(level)]; e.warn=0;
          const raw=bulletPattern(e,x,shipY);
          // On target, fire is authored around the route: shots graze past, or leave a gate the ship flies through.
          // Missing the drive, some volleys stay aimed and can connect (fewer than below the band).
          const open=alert>=0.8&&exposed&&ctx.rng()<tun.exposure();
          const pattern=alert>=0.8&&!open?choreograph(route,t,e.x,e.y,raw,SHIP_Y):raw;
          for(const shot of pattern) {
            if(bolts.length>=MAX_BOLTS) break;
            bolts.push({id:++id,x:e.x,y:e.y,height:e.ground?-2.5:12,...shot,...(open?{open:true}:{})});bulletsFired++;
          }
        }
        if (e.y >= SHIP_Y) {
          // Under target, living fighters ram the ship (and burst). Otherwise they get past and fly on.
          if (!e.ground && !(quality >= 0.8 && pedalling)) { hurt(e.kind === 'armor' ? 20 : 12); effect('boom', e.x, e.y); e.hp = -1; }
          else { e.passing = true; if (!e.ground) combo = 0; resolve(e, false); }
        }
      }
      for (const s of shots) {
        s.x += s.vx * dt; s.y += s.vy * dt;
        const hit = enemies.find(e => inCombat(e) && Math.hypot(e.x - s.x, e.y - s.y) < (e.kind === 'boss' ? 10 : 4));
        if (hit) { hit.hp -= s.damage * (hit.kind === 'boss' ? 0.1 : 1); s.y = -200; }
      }
      for (const laser of lasers) {
        // A target that already got past (fast ground scroll in a burn) is missed, not killed beside the ship.
        const e = enemies.find(e => e.id === laser.targetId && e.hp > 0 && !e.passing);
        if (e && !laser.hit) { laser.x = e.x; laser.y = e.y; }
        if (!laser.hit && t >= laser.hitAt) {
          laser.hit = true;
          if (e) { e.hp -= laser.damage * (e.kind === 'boss' ? (enemies.some(m=>m.parentId===e.id && m.hp>0) ? 0.2 : 0.65) : 1); effect('intercept', e.x, e.y, laser.heavy ? 2 : 1 + laser.tier * 0.15 + (laser.full ? 0.4 : 0)); }
        }
      }
      for (let i = lasers.length - 1; i >= 0; i--) if (t - lasers[i].hitAt > 0.8) lasers.splice(i, 1);
      for (const sh of shells) {
        const e = enemies.find(e => e.id === sh.targetId && e.hp > 0 && !e.passing);
        if (e && !sh.hit) { sh.x = e.x; sh.y = e.y; }
        if (!sh.hit && t >= sh.hitAt) {
          // The burst catches everything at its altitude (air or ground) within the radius.
          sh.hit = true; const ground = sh.height < 0;
          for (const v of inBurst(enemies.filter(v => inCombat(v) && !!v.ground === ground), sh.x, sh.y, sh.radius)) v.hp -= DAMAGE.flak(sh.tier) * armour(v);
          effect('flak', sh.x, sh.y, sh.radius / 6.5, ground); emit('flakBurst');
        }
      }
      for (let i = shells.length - 1; i >= 0; i--) if (t - shells[i].hitAt > 0.8) shells.splice(i, 1);
      for (let i = arcs.length - 1; i >= 0; i--) if (t - arcs[i].at > 0.4) arcs.splice(i, 1);
      for (let i = rails.length - 1; i >= 0; i--) if (t - rails[i].at > 0.3) rails.splice(i, 1);
      for (let i = beams.length - 1; i >= 0; i--) {
        // A ship loss mid-loop (hurt) clears every beam.
        const b = beams[i]; if (!b) continue;
        const owner = enemies.find(e => e.id === b.ownerId && e.hp > 0 && !e.passing);
        // Killing a lancer during its warning cancels the beam.
        if (!b.fired && !owner) { beams.splice(i, 1); continue; }
        if (owner) b.y = owner.y;
        if (!b.fired && t >= b.fireAt) {
          b.fired = true; emit('beam');
          const gap = Math.abs(x - b.x);
          if (gap < 4.7 && t < evadeUntil) { evaded++; dodges++; score += 15; effect('graze', b.x + Math.sign(x - b.x) * 1.5, shipY); }
          else if (gap < 4.7) { if (alert >= 0.8 && !b.open) { absorbed++; effect('intercept', x, shipY); } else { if (b.open && alert >= 0.8) driveHits++; hurt(14); } }
          else if (gap < ROUTE.graze + 3 && alert >= 0.8) { grazed++; dodges++; score += 15; effect('graze', b.x + Math.sign(x - b.x) * 1.5, shipY); }
        }
        if (t > b.until + 0.3) beams.splice(i, 1);
      }
      for (const b of bolts) {
        b.x += b.vx * dt; b.y += b.vy * dt; b.height+=(10-b.height)*(1-Math.exp(-dt*5));
        if (!b.grazed && Math.abs(b.y - shipY) < 3 && Math.abs(b.x - x) < ROUTE.graze && Math.abs(b.x - x) >= 3.5) {
          b.grazed = true; if (alert >= 0.8) { grazed++; dodges++; score += 5; effect('graze', b.x, b.y); emit('autoDodge'); }
        }
        if (Math.hypot(b.x - x, b.y - shipY) < 3.5) {
          // Rolling: the shot passes through (it keeps flying, so it reads as a near miss, not a block).
          if (t < evadeUntil || b.evaded) { if (!b.evaded) { b.evaded = true; evaded++; dodges++; score += 10; effect('graze', b.x, b.y); } continue; }
          if (quality >= (craft === 'escort' ? 0.65 : 0.8) && pedalling && !b.open) { effect('intercept', b.x, b.y); absorbed++; }
          else { if (b.open && quality >= 0.8 && pedalling) driveHits++; hurt(8); }
          b.y = 200;
        }
      }
      for (let i = enemies.length - 1; i >= 0; i--) if (enemies[i].hp <= 0) {
        const e = enemies[i], killedIt = e.y < SHIP_Y && !e.fled && !e.passing;
        if (killedIt) kill(e); else if (!e.fled && !e.passing) combo = 0;
        if (!e.resolved) resolve(e, killedIt);
        enemies.splice(i, 1);
      }
      for (let i = shots.length - 1; i >= 0; i--) if (shots[i].y < -30 || Math.abs(shots[i].x) > 70) shots.splice(i, 1);
      for (let i = bolts.length - 1; i >= 0; i--) if (bolts[i].y > 120 || bolts[i].y < -100 || Math.abs(bolts[i].x) > 100) bolts.splice(i, 1);
      // Blasts stay a little longer so their smoke can thin out (a flagship's chain lasts about four seconds).
      for (let i = fx.length - 1; i >= 0; i--) if (t - fx[i].at > (fx[i].kind !== 'boom' ? 1.6 : (fx[i].size ?? 1) >= 2.5 ? 4.3 : 3)) fx.splice(i, 1);
      if (quality > 0.8 && pedalling) shield = Math.min(100, shield + dt * 3);
      if (t - saveAt > 30) persist();
      if (!opts.endless && timeline && p >= timeline.durationS) { done = true; emit('setDone'); persist(); ctx.resistance.clear('squadron'); }
      ctx.debug('quality', quality); ctx.debug('craft', craft);
    },
    hooks,
    snapshot(): SfSnapshot {
      const theme = (sector - 1) % 5;
      const bi = timeline?.beats.length ? after(timeline.beats, p) - 1 : Math.floor(p / 0.6), bk = Math.round(p * (timeline?.hz ?? 10));
      // Meter level per band: a quarter from the band envelope, the rest from decaying onset hits (headroom for peaks).
      const ons = timeline?.onsets ?? [];
      const hits = [0, 0, 0]; for (let i = Math.max(0, onsetIndex(p) - 40); i < ons.length && ons[i].t <= p; i++) { const o = ons[i], age = p - o.t; if (age <= 0.45) hits[o.band] = Math.max(hits[o.band], o.s * Math.exp(-age * 7)); }
      const band = (j: 0 | 1 | 2) => clamp((timeline?.bands[j]?.[bk] ?? music.intensity) * 0.25 + hits[j] * 0.62, 0, 1);
      return { t, bar: music.barPulse, beatIndex: bi, bands: [band(0), band(1), band(2)], selectedGroup, eliteHint, station: station as -1 | 0 | 1, elites: { cleared: eliteCleared, seen: eliteSeen }, phase: menu ? 'hangar' : 'run', done, craft, escortUnlocked: unlockCheck(), ergAvailable, tester: tester(),
        crafts: Object.fromEntries(CRAFTS.map(c => { const info = craftLevel(pendingS(c)), level = levelOf(c);
          return [c, { level, progress: tester() ? 1 : info.progress, next: level < MAX_LEVEL ? rewardFor(c, level + 1) : null,
            minutesToNext: tester() || info.nextAtS === null ? null : Math.max(1, Math.ceil((info.nextAtS - pendingS(c)) / 60)),
            unlocked: unlockedCraft(c), arsenalCap: perks(c, level).arsenalCap }]; })) as SfSnapshot['crafts'],
        heavy: pk.heavy, ace: pk.ace, amp, lift, pattern: weaveAt.pattern(p), roll, evade: t < evadeUntil ? Math.max(0.05, Math.sin(Math.PI * clamp((t - evadeFrom) / Math.max(0.1, evadeUntil - evadeFrom), 0, 1))) : 0, evadeAt: evadeFrom, fullLock: Math.max(0, 1 - (t - fullLockAt) / 1.2), eaten,
        menuLeft: Math.max(0, 20 - menuT), sector, sectorName: SECTORS[theme].name, section: music.kind, intensity: music.intensity, beat: music.beatPulse,
        song: music.song, shipX: x, shipY, bank, dodge, hull, shield, quality, effort,
        upcoming: driveNow.next && started && !(coverLeft > 0 || rejoinLeft > 0) ? { label: driveNow.next.level === 'burn' ? 'Burn' : driveNow.next.level === 'push' ? 'Push' : 'Cruise', level: driveNow.next.level, left: Math.max(0, driveNow.next.at - p),
          watts: ergCraft() ? Math.round(Math.min(ctx.profile.settings.ergCapFtpFraction, ergFor(driveNow.next.level) * difficulty()) * ctx.profile.ftp) : null,
          rpm: craft !== 'escort' && driveNow.next.level !== 'cruise' ? spinAsk(driveNow.next.level) : null } : null,
        drive: { level, speed, met: driveMet, exposed, rpm: rpmAsk, rel: rel(), ...(() => { const u = clamp((pace - tun.speedCruise()) / Math.max(1, tun.speedBurn() - tun.speedCruise()), 0, 1); return { dip: tun.dip() * u, fov: tun.fovAdd() * u, tilt: tun.tilt() * u }; })() }, charge, coverLeft, rejoinLeft, gunLevel, wingmen: pk.wingmen, missiles: pk.heavy,
        score: Math.round(score), kills, salvage, combo, deaths, selectedId, locks: [...locks], lockCapacity: lockCapacity(), lockProgress: clamp(1 - music.beatPulse, 0, 1), volleyFlash: Math.max(0, 1 - (t - volleyAt) / 0.8), lasers, weapon: weapon(), arcs, rails, shells, enemies, shots, bolts, fx, beams,
        boss: boss ? { stage: enemies.some(e=>e.parentId===boss!.id && e.hp>0) ? 'Destroy the batteries' : 'Reactor exposed', name: ['Iron Dreadnought', 'Hive Carrier', 'Twin Lancer', 'Spiral Core', 'The Maw'][boss.bossStyle], hp: boss.hp, maxHp: boss.maxHp, left: Math.max(0, tun.bossTime() - (p - bossStart)) } : null,
        bossIn: !boss && bossAt !== null ? Math.max(0, bossAt - p) : null,
        clear: { rate: clearTotal ? clearKilled / clearTotal : 0, perfects, streak: perfectStreak, last: lastClear },
        ...(() => { const s = routeS(), pose = world.pose(s), cur = seg ?? segmenter.at(p).segment, next = segmenter.peek(), sw = !next ? s + 1e5 : switchS > 0 ? switchS : s + Math.max(0, cur.t1 - p) * speed, np = world.pose(sw);
          // Samples at fixed route distances (multiples of 30) from behind the camera to past the haze, so the city's
          // "near the route" test never flickers as the ship moves. The ends sit well outside the view (even where the
          // route curls back) so samples joining or leaving never move a ship's route clearance on screen.
          const ahead: number[] = []; for (let q = Math.floor((s - 420) / 30) * 30; q <= s + 1500; q += 30) { const w = world.pose(q); ahead.push(w.x, w.z); }
          return { world: { ...pose, turn: world.curvature(s) * speed, s }, routeAhead: ahead,
            frames: { cur: curFrame, next: { ...np, s: sw, biome: next?.biome ?? cur.biome, seed: next?.seed ?? cur.seed } } }; })(),
        segment: (() => { const cur = seg ?? segmenter.at(p).segment, next = segmenter.peek();
          return { index: cur.index, title: cur.title, biome: cur.biome, seed: cur.seed, nextBiome: next?.biome ?? cur.biome, nextSeed: next?.seed ?? cur.seed, switchIn: Math.max(0, cur.t1 - p), breather: cur.t1 - cur.t0 > 60 && p >= cur.t1 - 14 }; })(),
        scorecard,
        banner: t < bannerUntil ? banner : '', strike: strikeTrail && t - strikeTrail.until < 0.6 ? { ...strikeTrail } : null, shakeScale: tun.shake(), hooks: hooks() };
    },
    hud(): GameHud {
      const hard = craft === 'striker' && level !== 'cruise' && coverLeft <= 0 && rejoinLeft <= 0;
      const touchControls: Button[] = menu ? [] : ['left', 'right', ...(novaReady() ? ['a' as const] : []), ...(eliteHint !== 0 ? ['z' as const] : [])];
      return { gears: gears(), touchControls, targetZone: { min: coverLeft > 0 || rejoinLeft > 0 ? 1 : hard ? 3 : 2, max: hard ? 3 : 2, source: 'power', label: menu ? 'Choose your craft' : effort.status === 'recover' ? 'Easy spin' : level === 'burn' ? 'Burn' : level === 'push' ? 'Push' : 'Hold Zone 2' },
        ...(rpmAsk !== null ? { targetCadence: { min: rpmAsk, max: rpmAsk + 15, label: level === 'burn' ? 'Burn · spin up' : 'Push · spin up' } } : {}),
        ...(menu ? { playControls: flightControls() } : {}),
        controls: menu ? [{ button: 'dpad', label: 'Craft' }, { button: 'a', label: 'Launch' }] : flightControls() };
    },
    summary: () => ({ score: Math.round(score), kills, bossesDefeated: bosses, bossesEscaped: escaped, sector, sectorsCleared: bosses, deaths, maxCombo, scrap: salvage, powerUps: gunLevel - 1, gunLevel, onTargetS: Math.round(onTargetS), craft, volleys, dodges, grazes: grazed, absorbed, perfects, clearPct: clearTotal ? Math.round(clearKilled / clearTotal * 100) : 0, clearKilled, clearTotal, formations, bulletsFired, groundKills, goldens: gunLevel - 1, craftLevel: levelOf(craft), eaten, elitesCleared: eliteCleared, elitesSeen: eliteSeen, grades: grades.join(''), strikeHits, evades, evaded, burns, burnS: Math.round(burnS), hits, driveHits, burnHeldPct: burnS ? Math.round(burnHeldS / burnS * 100) : 0, distance: Math.round(dist), bestGrade: ['S', 'A', 'B', 'C', 'D'].find(g => grades.includes(g)) ?? '' }),
    dispose() { persist(); ctx.resistance.clear('squadron'); ctx.resistance.useVirtualGears(true); },
  };
  /** Gameplay mapping (also taught on the controls card while the hangar is open). */
  function flightControls(): ControlHint[] {
    return [
      ...(gears() ? [{ button: 'shiftersL' as const, label: 'Gears' }, { button: 'shiftersR' as const, label: 'Gears' }] : []),
      { button: 'left', label: 'Flank ◀' }, { button: 'right', label: 'Flank ▶' },
      { button: 'paddles', label: 'Flank ◀ ▶' }, { button: 'z', label: 'Elite flank', active: eliteHint !== 0 },
      { button: 'a', label: 'Nova', active: novaReady(),
        cooldown: { fill: Math.min(1, charge / 100), ready: charge >= 100 },
        ...(coverLeft > 0 ? { indicator: { status: `Cover ${Math.ceil(coverLeft)}s` } } : rejoinLeft > 0 ? { indicator: { status: `Rejoin ${Math.ceil(rejoinLeft)}s` } } : {}) }];
  }
  /** Nova fires only when charged and no cover/rejoin is already running. */
  function novaReady(): boolean { return charge >= 100 && coverLeft <= 0 && rejoinLeft <= 0; }
  /** Each arsenal tier paints locks faster: in-ride growth is what lets a rider clear whole formations. */
  /** Impact time for a volley fired now: the next beat when it is a natural flight time away. */
  function impactAt() { const nb = timeline?.beats.length ? beatAfter(t + 0.35) : t + 0.52; return nb - t <= 0.95 && nb > t + 0.3 ? nb : t + 0.52; }
  /** Damage taken by an enemy: a flagship shrugs most off while its batteries stand. */
  function armour(e: EnemyView) { return e.kind === 'boss' ? (enemies.some(m => m.parentId === e.id && m.hp > 0) ? 0.2 : 0.65) : 1; }
  /** Index of the first onset after program time q (binary search). */
  function onsetIndex(q: number) { const o = timeline?.onsets ?? []; let lo = 0, hi = o.length; while (lo < hi) { const m = (lo + hi) >>> 1; if (o[m].t <= q) lo = m + 1; else hi = m; } return lo; }
  /** Lock rings shown at once: a bar-line salvo plus the beat after it (missiles), else a couple of shells. */
  function lockCapacity() { return weapon() === 'missiles' ? missileCount(gunLevel, true, pk.salvo) + missileCount(gunLevel, false) : weapon() === 'flak' ? 4 + pk.salvo : 0; }
  /** Speed relative to cruising: air enemies close and pass faster as the ship speeds up. */
  function rel() { return 1 + (clamp(pace / tun.speedCruise(), 0.5, 3) - 1) * tun.passScale(); }
  function protectedTarget() { return coverLeft > 0 || rejoinLeft > 0 ? tun.recovery() : 0.65; }
}
