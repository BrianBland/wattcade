// The run director (owner: Run): turns one sim snapshot + a render time into a RunFrame. It owns the level, the
// runner, foe placement and the camera, and asks Blade's planner for the swings (strikes.ts). A blow holds the two
// bodies in it (their poses, strikes.ts and foeGore.ts); the world never stops for one. Pure (no DOM): the renderer passes
// the clock, the motion scale and the play band. A jump in the clock (cold start, seek, resume) starts over.
import type { Kind, Pace, SetPieceId, Soul } from '../../sim/types';
import { framingOf, RunCamera, type CamView } from './camera';
import { createChoreo, type Choreo } from './choreo';
import { barrierFor, crashKick, createCrash, gateAt, gateShut, type CrashView } from './crash';
import { createFodder, FODDER_HORIZON, type Fodder, type PathPt } from './fodder';
import { createLevel, type LevelStage, type RunLevel } from './level';
import { createPlacer, SOUL_REACH, standable, type Placed, type SimFoe } from './place';
import { planStrikes, deathAt, strikeOf, type Hew, type PlannedStrike, type StrikeFx } from './strikes';
import type { Level, RunFrame, Strike } from './types';
import { bladeReach, nominalX, TEASE_PUSH, TEASE_SLOW, U } from './tune';
import { topAt } from './physics';
import { DEATH, deathView, type DeathView, type Dying } from './death';
import { DODGE, DODGE_LEAD, houndsOf, slamKick, slamView, type Attack, type SlamView } from './slam';
import type { HeroPose } from './types';
import { finaleDrift, finaleHolds, finaleOf, type Ending } from './finale';
import { createStand, type StandSim, type StandView } from './stand';
import { bigBox, createArenaStage, roomView, type ArenaBoss, type ArenaStage } from './arena';
import type { WardView } from './ward';
import type { ArenaView } from '../../sim/arena';
import { DOOR_S, doorOpen, FLOOR_W, hallAt, localLevel, localOf, offTurn, seat, sectionAt, stageLevel, storeyAt, viewX, type Door, type Section } from './tower';

/** What the director reads from the sim snapshot (`State` satisfies it). */
export type DirState = {
  t: number;
  travel: number;
  velocity: number;
  enemies: readonly (SimFoe & { hit?: number; kind: Kind })[];
  fx: readonly (StrikeFx & { travel?: number })[];
  /** `start`, `len` (s) and the next stage's boss: a tower never stands between him and a boss's room. */
  stage: { index: number; theme: SetPieceId; boss?: string | null; start?: number; len?: number; nextBoss?: string | null };
  /** `settling`: inside the settle grace of a new ask (no option C penalty); `push`: a surge segment. */
  cue: { kind: Pace; on: boolean; moving: boolean; settling?: boolean; push?: boolean };
  /** The stage's boss is slain (it stays on stage only while its death plays). */
  dead?: boolean;
  /** The boss's attack (v4, `sim/boss.ts`): wind-up from `at`, the slam at `hit`, a punish window to `end`; v6 `fate`:
   *  the ride's ending closed the War Temple's fight (it stays on the road while that plays, run/finale.ts). */
  boss?: { attack?: Attack | null; id?: string; fate?: Ending } | null;
  /** Stakes (v4): the hanged beat while it plays, and the district's blind (absent fields = no death, no gate). */
  stakes?: {
    dying?: Dying | null;
    blind?: { district: number; toll: number; dealt: number; endsAt: number; state: 'open' | 'cleared' | 'failed' } | null;
    ending?: Ending | null;
    endedAt?: number | null;
  } | null;
  /** The heavy ahead or in his way, and a boss fight's room (absent in the lobby and small tests). */
  v8?: (StandSim & { arena?: ArenaView | null; exit?: Soul | null }) | null;
};
export type DirOpts = {
  /** Real seconds since the last frame (clamped by the caller). */
  dt: number;
  motion: number;
  view: CamView;
  /** Juice shake in CSS px (already × motion). */
  shakeX?: number;
  shakeY?: number;
  /** Deaths the blade doesn't present (Rite: Rip and sacrifice victims die on its beat). */
  deathAt?: (id: number) => number | undefined;
  /** 0..1 while the deciding reel crawls (Deck's `decidingOf(s).d`): the world slows and the camera pushes in. */
  tease?: number;
  /** Rite's Afterimage: hold the whole presentation (camera, foes, hero, the show clock) like a long hitstop. */
  hold?: boolean;
};
export type DirFrame = RunFrame & {
  foes: readonly Placed[];
  /** Zoom punch for the final blit (fraction). */
  punch: number;
  /** The reel tease's slow push on the hero for the final blit (fraction, × motion). */
  push: number;
  /** A boss room's change of zoom, easing out through the final blit (1 = none). */
  pull: number;
  /** Where the boss stands (boss stages), and `hit`: show-clock seconds since its last presented blow (-1 = none
   *  within 0.8 s). Its rig's shake, kneel and chips age on it. */
  boss?: { x: number; y: number; hit: number } & Partial<ArenaBoss>;
  /** The boss room. Hero, foes, boss and camera are in its local space; `room.flip` mirrors them on screen. */
  room?: ArenaStage & { ward: WardView | null };
  /** Hero, foes and camera are in local space (his way is always +x); `flip`: mirrored about `cx` on screen, in a
   *  boss room that runs left or on a tower's floor that does. */
  turn?: { cx: number; flip: boolean };
  /** The doors of a tower the mob is coming out of, in view space. */
  doors?: readonly Door[];
  /** The level in local space as he runs it, and as the mob and their dead lie on it, all floors of a tower at once
   *  (`level` is the one painted); and the walls about him in there. */
  ground?: Level;
  stage?: Level;
  walls?: { x0: number; x1: number; y: number } | null;
  /** The barrier the hero crashes through into the next district (`run/crash.ts`), in view space. */
  crash?: CrashView;
  /** The hanged death beat or the respawn drop (`run/death.ts`): the hero is drawn from `death.hero` (also `hero`). */
  death?: DeathView;
  /** A boss attack's telegraph and slam (`run/slam.ts`), and the hero's answer to it. */
  slam?: SlamView;
  /** The heavy standing in the road, for its shield (`run/standDraw.ts`); its body is in `foes`. */
  stand?: StandView & { turned?: boolean };
  /** The show clock: render time with the Afterimage's hold taken out and the reel tease's slow in it. */
  show: number;
  /** The strikes the hero actually performs: each has a body at the blade when it connects (a sim victim delivered
   *  to the blade, the boss, fodder or a breakable). `strikes` keeps the full plan (soul casts with nobody in reach,
   *  far spell victims) for the rite and the gore; the hero, the contact light, hitstop and the zoom punch use these. */
  swings: readonly Strike[];
};

/** Juice beats (render/juice.ts) for a frame: the blade's contacts at the moment they are presented (not the sim's
 *  kill time, 0.12–0.35 s earlier), plus the beats with their own timing (Rip bursts, the sacrifice, the boss, a
 *  knock-back, soul spells). Sim kills, cuts and breaks are left out: the swings present them. */
export function juiceBeats<
  F extends {
    id: number;
    at: number;
    kind: string;
    power: number;
    order?: number;
  },
>(fx: readonly F[], swings: readonly Strike[]): Array<F | { id: number; at: number; kind: string; power: number; weight: number }> {
  const out: Array<F | { id: number; at: number; kind: string; power: number; weight: number }> = [];
  for (const f of fx) if (f.kind !== 'slash' && f.kind !== 'break' && (f.kind !== 'kill' || f.order !== undefined)) out.push(f);
  for (const st of swings)
    out.push({
      id: -1 - st.id,
      at: st.contactAt,
      kind: 'swing',
      power: st.weight,
      weight: st.weight,
    });
  return out;
}

/** How wild the traversal gets for each pace: recovery flows, work blocks fly. */
export const INTENSITY: Record<Pace, number> = {
  easy: 0.15,
  warm: 0.15,
  float: 0.15,
  vo2off: 0.15,
  under: 0.2,
  tempo: 0.5,
  grind: 0.5,
  ramp: 0.6,
  pyramid: 0.6,
  spin: 0.7,
  threshold: 0.8,
  over: 0.9,
  vo2on: 1,
  sprint: 1,
};
/** The shot follows the rider's place on the road, and lets him stray this far from it (u). */
const STRAY = 3.6;
/** The shot turns to a heavy once he is this close to it (u). */
const FIGHT_AT = 4.5;
/** How far a blow of weight 2 throws the shot (CSS px; weight 3 twice that). */
const KICK_PX = 7;
/** The road eases to a stop in front of what holds him (u/s²). */
const HALT_G = 22;
/** Option C: off the cue (moving, not settling) the speedrun degrades. Slop starts after `SLOP_DELAY` s off and is full
 *  `SLOP_RAMP` s later (inside a second); back on the cue it drains at `SLOP_DRAIN` per second. */
export const SLOP_DELAY = 0.2,
  SLOP_RAMP = 0.6,
  SLOP_DRAIN = 2.5;
/** A surge held on the cue this long (s) earns a heavier swing tier (+1 weight, up to 3); slop past `SLOP_LIGHT`
 *  takes a tier off (the blade bites lighter: less hitstop, smaller smear). */
const SURGE_HEAVY = 1.2,
  SLOP_LIGHT = 0.5;
/** A district's gate goes up this long (s) before the district ends, out of view, where he will be running as it ends
 *  (early, he is held at its face until the race is decided). */
const GATE_LEAD = 3,
  GATE_W_HALF = 0.75,
  /** Half the tower it stands in, and a little (u). */
  GATE_WIDE = 2.2;
/** A missed blind's gate holds this long (s) after its district ends ("TEMPLE KEEPS ITS …"), then its shutter rolls
 *  up and he runs on under it. */
export const GATE_KEEP = 1.2;
/** A clang (the blade turned on armour off the cue) jars him back: the run checks for this long (s). */
const CLANG_S = 0.22;
/** Option C's pure state step: seconds off the cue → slop 0..1 (exported for tests). */
export function slopStep(prev: { off: number; slop: number }, cue: DirState['cue'], dt: number) {
  const off = cue.moving && !cue.on && !cue.settling;
  const offS = off ? prev.off + dt : 0;
  const want = Math.max(0, Math.min(1, (offS - SLOP_DELAY) / SLOP_RAMP));
  const slop = off ? Math.max(prev.slop, want) : cue.settling || !cue.moving ? 0 : Math.max(0, prev.slop - SLOP_DRAIN * dt);
  return { off: offS, slop };
}
/** No tower goes up with a boss or a district's gate this close (s): it is built well ahead of him, and takes him
 *  some seven seconds to climb. */
const TOWER_LEAD = 16;
/** A deck is cut at least this far (u) past the right edge of the view. */
const UNSEEN = 0.8;
/** Boss rooms: the id his cuts on the boss carry through the strike planner (never drawn), and every how many of
 *  them lands heavy (it staggers); after a blow of its own it is open, and takes a huge one this often (s). */
const BOSS_ID = 2_000_000,
  HEAVY_EVERY = 5,
  OPEN_EVERY = 0.7;
/** The hounds a boss sets on him (never the sim's). */
const PACK_ID = -9_000_000;
/** A strike is judged (swing or not) this long before its wind-up shows; a dropped one may still be taken up while
 *  this much of its wind-up is left (a kill joined it). */
const JUDGE_LEAD = 0.02,
  UPGRADE_LEFT = 0.06;
/** What the hero does with one planned strike: swing it (a body will be at the blade), and which of its victims a soul
 *  spell or an allied hound delivers where they stand instead. */
type Verdict = { swing: boolean; spell: Set<number>; bump?: number };
const SEED = 0x51ce;

export interface Director {
  frame(s: DirState, t: number, o: DirOpts): DirFrame;
  readonly level: RunLevel;
  readonly choreo: Choreo;
  /** Presentation-only fodder and breakables (run/fodder.ts). */
  readonly fodder: Fodder;
  reset(): void;
}

export function createDirector(seed = SEED): Director {
  let level: RunLevel = createLevel(seed, [{ index: 0, theme: 'bellyard' }]);
  let choreo = createChoreo(level);
  const placer = createPlacer();
  const fodder = createFodder(seed);
  const camera = new RunCamera();
  let lastT = -Infinity;
  let holdAcc = 0;
  /** The reel tease, eased (0..1, already × motion). */
  let tease = 0;
  /** The hero's own clock rate under the tease: the world's slow on the ground, full speed in the air (a slowed arc
   *  is a 0.6 s jump hanging for a second), eased so a take-off doesn't jerk. */
  let heroRate = 1;
  let pt = 0;
  let drift = 0;
  /** The ground the shot last held. */
  let camGround = 0;
  let stageIndex = -1;
  let lastFx = -1;
  let foes: Placed[] = [];
  const attacked = new Set<number>();
  let lastSwings: readonly Strike[] = [];
  const verdicts = new Map<number, Verdict>();
  /** Render time of the cold start: hits from before it have no bodies on stage to present. */
  let startT = 0;
  let cold = true;
  let show = 0;
  /** Show-clock time each heavy swing landed (the zoom punch ages on the show clock, so a freeze holds it). */
  const punchAt = new Map<number, number>();
  const crash = createCrash();
  /** The heavy in the road, and the ground (u) the run did not cover while it was held: the sim's travel scrolls
   *  on, the stage stands still, and the mob closes on him at the speed the ground would have. */
  const stand = createStand();
  let back = 0;
  /** The boss room; the cuts on the boss counted, and the last one shown landing. */
  const arena = createArenaStage(seed);
  let cuts = 0,
    bossCut = -Infinity,
    openCut = -Infinity;
  /** The attack on stage, and where he stood as it began. */
  let blowN = -1,
    blowMark = 0;
  /** In its room he fights the boss alone: what the sim keeps on the road goes under it as it lands (id → when), and
   *  nothing it brings up meanwhile comes in, or turns up out of nowhere once he is out. */
  let solo = false;
  const benched = new Set<number>(),
    crushed = new Map<number, number>();
  function alone(s: DirState, t: number, fresh: boolean): DirState {
    const shut = arena.alone || (fresh && !!s.v8?.arena);
    if (shut && !solo) for (const f of foes) if (f.id > 0 && f.reaction !== 'dead') crushed.set(f.id, t);
    solo = shut;
    if (!shut && !benched.size) return s;
    const listed = new Set(s.enemies.map((e) => e.id));
    if (shut) for (const id of listed) benched.add(id);
    for (const id of benched) if (!listed.has(id)) benched.delete(id);
    return { ...s, enemies: s.enemies.filter((e) => !benched.has(e.id)) };
  }
  const landedCuts = new Set<number>();
  /** Towers: the stretch of the run the camera is on (its x is local there). */
  const ROAD: Section = { off: 0, odd: false, cx: 0, fold: null, k: 0 };
  let sec = ROAD;
  /** Option C: seconds off the cue and the slop it built; seconds a surge has been held on the cue; the last clang. */
  let slopS = { off: 0, slop: 0 };
  /** The death being presented (kept through the respawn after Stakes clears it), and the pose it froze. */
  let dying: Dying | null = null,
    deathPose: HeroPose | null = null,
    respawned = false;
  let surgeS = 0,
    clangAt = -Infinity;
  /** v6: each foe's coming blow (sim hit time), and foes whose blow landed on him (id → until): never cut after it. */
  const atkHit = new Map<number, number>();
  const landed = new Map<number, number>();
  let armFor: LevelStage | null = null;
  /** The district whose blind gate was armed (one gate per blind). */
  let gateFor = -1;
  let gateBounce = -Infinity;
  /** It is still out of view, and moves with his line. */
  let gateRoams = false;
  /** The gate's blind as last seen (the sim drops a failed blind from its view the frame it fails). */
  let gateBlind: NonNullable<NonNullable<DirState['stakes']>['blind']> | null = null;
  /** Foe attacks (id:hit) the hero already hopped. */
  const foeDodged = new Set<string>();
  /** Render time the gate's blind failed (it holds GATE_KEEP, then lifts). */
  let gateFailT = Infinity;

  const stageOf = (s: DirState): LevelStage => ({
    index: s.stage.index,
    theme: s.stage.theme,
    ...(s.stage.boss ? { boss: s.stage.boss } : {}),
  });

  function start(s: DirState, t: number) {
    level = createLevel(seed, [stageOf(s)]);
    choreo = createChoreo(level);
    placer.reset();
    fodder.reset();
    camera.reset();
    attacked.clear();
    holdAcc = 0;
    tease = 0;
    heroRate = 1;
    pt = t;
    drift = 0;
    stageIndex = s.stage.index;
    lastFx = s.fx.length ? s.fx[s.fx.length - 1].id : -1;
    foes = [];
    lastSwings = [];
    verdicts.clear();
    startT = t;
    show = t;
    punchAt.clear();
    crash.clear();
    armFor = null;
    slopS = { off: 0, slop: 0 };
    dying = null;
    deathPose = null;
    gateFor = -1;
    gateRoams = false;
    gateBounce = -Infinity;
    gateBlind = null;
    gateFailT = Infinity;
    surgeS = 0;
    clangAt = -Infinity;
    atkHit.clear();
    landed.clear();
    stand.reset();
    arena.reset();
    cuts = 0;
    bossCut = openCut = -Infinity;
    blowN = -1;
    solo = false;
    benched.clear();
    crushed.clear();
    landedCuts.clear();
    back = 0;
    sec = ROAD;
    choreo.reset(t, nominalX(s.travel), s.cue.moving ? s.velocity * U : 0);
    camGround = choreo.pose().y;
    cold = false;
  }

  return {
    get level() {
      return level;
    },
    get choreo() {
      return choreo;
    },
    get fodder() {
      return fodder;
    },
    reset() {
      cold = true;
    },
    frame(sim, t, o) {
      const fresh = cold || t < lastT - 0.05 || t - lastT > 0.5;
      if (fresh) start(sim, t);
      const s = alone(sim, t, fresh);
      const dt = Math.max(0, Math.min(0.1, t - lastT));
      lastT = t;
      if (s.stage.index !== stageIndex) {
        stageIndex = s.stage.index;
        level.enterStage(stageOf(s));
        armFor = stageOf(s);
      }
      let nominal = nominalX(s.travel) - back;
      /** Who moves him: the run, or the duel while he is in a boss room. */
      const body = () => arena.duel ?? choreo;
      // A boss stands in the frame while it lives and while its death plays (the renderer draws it then too).
      // v6: the War Temple stays on the road after its fight while its fate plays (run/finale.ts)
      const fin = finaleOf(s, t);
      const holds = finaleHolds(s, t) && !arena.left;
      let bossOn = s.stage.boss && !(arena.left && s.v8) && (!s.dead || s.fx.some((f) => f.kind === 'boss' && t - f.at < 2.6)) ? s.stage.boss : holds ? 'archbishop' : null;
      let speed = s.cue.moving ? Math.max(0, s.velocity * U) : 0;
      const intensity = (INTENSITY[s.cue.kind] ?? 0.4) * (s.cue.on || s.cue.settling ? 1 : 0.75);
      // Option C: the cue's state branches the choreography (judged on cue state only: ERG and grade alike).
      slopS = slopStep(slopS, s.cue, dt);
      const slop = slopS.slop;
      surgeS = s.cue.push && s.cue.on && s.cue.moving ? surgeS + dt : 0;
      // (only the Afterimage stops the world: camera, parallax, foes and hero hold until its cut)
      const frozen = !!o.hold;
      // The reel tease: while the deciding reel crawls the world runs at TEASE_SLOW (the hero, the foes, the fodder,
      // the painter's clock); his run makes it up afterwards.
      const want = Math.max(0, Math.min(1, o.tease ?? 0)) * Math.max(0, Math.min(1, o.motion));
      if (!frozen) tease += (want - tease) * (1 - Math.exp(-14 * dt));
      if (tease < 1e-3 && want === 0) tease = 0;
      const slow = 1 - (1 - TEASE_SLOW) * tease;
      if (frozen) holdAcc += dt;
      else {
        show += dt * slow;
        const air = !body().pose().grounded;
        heroRate += ((air ? 1 : slow) - heroRate) * (1 - Math.exp(-(air ? 30 : 12) * dt));
        holdAcc += dt * (1 - heroRate);
      }
      pt = Math.max(pt, t - holdAcc);
      const live = foes.filter((f) => f.reaction !== 'dead');
      // Towers go up on the road ahead while no boss, gate or ending is near.
      const until = (at?: number) => (at === undefined ? Infinity : at - t);
      level.towers =
        !!s.v8 && !s.stage.boss && s.stage.theme !== 'escape' && !fin && !(s.stage.nextBoss && until((s.stage.start ?? 0) + (s.stage.len ?? 0)) < TOWER_LEAD) && until(s.stakes?.blind?.endsAt) > TOWER_LEAD;
      /** The view's half width (u), its right edge (view x), and that edge on his own stretch of the run. */
      const zoom = Math.max(1, camera.u * o.view.px || 1);
      const half = o.view.w / 2 / zoom;
      const shotX = sec.odd ? 2 * sec.cx - camera.x : camera.x;
      const edge = Math.max(viewX(sec, choreo.pose().x), shotX) + half;
      // Which floor a point of the run is on, and whether it is in the picture (the shot as painted, last frame's).
      const storey = (x: number) => storeyAt(level.folds, x);
      const seen = (x: number, y: number) => {
        return Math.abs(viewX(sectionAt(level.folds, x), x) - shotX) < half + 0.5 && y > camera.y - o.view.bottom / 2 / zoom - 2 && y < camera.y + (o.view.bottom / 2 - o.view.top) / zoom + 0.5;
      };
      const cut = (x: number, len: number, floors?: number) => seat(level.folds, x, len, { right: edge + UNSEEN, floors });
      // A marked heavy gets its ground ahead of the view, and holds the run from the moment it plants.
      const past = stand.step(
        {
          t,
          show,
          dt: dt * slow,
          frozen,
          sim: s.v8 ?? null,
          nominal,
          speed,
          heroX: choreo.pose().x,
          seat: cut,
          storey,
          seen,
          deathAt,
          contact: (id) => lastSwings.reduce((m, st) => (st.contactAt <= t && st.victims.includes(id) ? Math.max(m, st.contactAt) : m), -Infinity),
        },
        level,
        choreo,
        fresh,
        (x0, x1) => {
          fodder.clear(x0, x1);
          if (crash.view && crash.view.kind !== 'gate' && crash.view.x > x0 - 2 && crash.view.x < x1 + 2) crash.clear();
        },
      );
      if (past && !dying) choreo.dodge('hop'); // it shoulders past: he goes up and lets it through under him
      const way = crash.view;
      // A boss stage's room. He runs into it; then the ground stops and the duel has him until the fight is over.
      const stage_ = arena.step(
        {
          show,
          dt: frozen ? 0 : dt * slow,
          sim: s.v8?.arena ?? null,
          boss: s.v8?.arena ? s.stage.boss || null : bossOn,
          slain: (s.boss as { phase?: string } | null | undefined)?.phase === 'slain',
          fate: holds && fin && !s.v8?.arena ? { gone: finaleDrift(fin.ending, fin.e), falls: fin.ending === 'fallen' } : null,
          hero: body().pose(),
          view: o.view,
          seat: cut,
          cold: fresh,
          hold: !!o.hold,
          intensity,
          slop,
          brace: !!s.boss?.attack && t < s.boss.attack.hit,
          exit: way?.door ? { suit: way.suit ?? null, on: way.blind === 'cleared', state: way.at >= 0 ? 'smashed' : gateShut(way, show) || way.blind === 'cleared' ? 'shut' : 'open' } : undefined,
        },
        level,
        choreo,
        {
          mirror: (c) => {
            camera.mirror(c - sec.off);
            placer.mirror(c);
            foes = foes.map((f) => ({ ...f, x: 2 * c - f.x }));
            drift = -drift;
          },
          cut: (x0, x1) => {
            fodder.clear(x0, x1);
            if (crash.view && crash.view.x > x0 - 2 && crash.view.x < x1 + 2) crash.clear();
          },
        },
        pt,
      );
      if (stage_ === 'exit') {
        const h = arena.duel!.pose();
        arena.release();
        back += nominal - h.x;
        nominal = h.x;
        drift = 0;
        choreo.reset(pt, h.x, Math.max(speed, 6));
        // (done with before its stage ended: the road never sees it again)
        if (arena.left && s.v8) bossOn = null;
      }
      const duel = arena.duel;
      if (duel) {
        // (the ground holds still: the mob comes to where he fights at the speed the road would have brought it)
        const at = arena.mark;
        back += nominal - at;
        nominal = at;
        speed = 0;
      }
      const halt = stand.halt ?? arena.halt;
      if (halt) {
        // The road slows to a stop in front of it (he may still be on his way there: he keeps his own pace).
        const v = Math.sqrt(2 * HALT_G * Math.max(0, halt.x - nominal));
        if (v < speed) {
          const lost = Math.min((speed - v) * dt, Math.max(0, nominal - (halt.x - (speed * speed) / (2 * HALT_G))));
          back += lost;
          nominal -= lost;
          speed = v;
        }
        if (nominal > halt.x) {
          back += nominal - halt.x;
          nominal = halt.x;
          speed = 0;
        }
      }
      // A clang checks the run: the blade bounced and his arms took it.
      let plant = 1;
      if (t - clangAt < CLANG_S) plant = Math.min(plant, 0.35 + 0.65 * ((t - clangAt) / CLANG_S));
      let cap = Infinity;
      const hp = body().pose();
      const gc = duel ? null : crash.view;
      if (gateShut(gc, show) && !gateRoams && gc!.x > hp.x - 0.4) cap = Math.min(cap, gc!.x - GATE_W_HALF - 0.35);
      // A blind gate still shut when he reaches it stops him at its face (he hacks at it) until the toll resolves (a
      // missed one holds a beat, then rolls up).
      const atGate = gateShut(gc, show) && choreo.pose().grounded && choreo.pose().x > gc!.x - GATE_W_HALF - 1.4 && choreo.pose().x < gc!.x;
      // A boss's blow: on cue he answers it as it lands (a hop over a wave, a roll out from under a volley or a claw);
      // off cue he stands in it and the sim's `hurt` throws him (the knock below).
      // (in a room it answers for itself: nothing swings from the air or off its knees)
      const big = arena.boss(show);
      const able = arena.active ? !!big && !big.air && big.down < 0.3 && big.fell < 0 : true;
      const atk = bossOn && able && !dying && !s.stakes?.dying ? s.boss?.attack : null;
      const answer = atk ? DODGE[atk.kind] : null;
      // (each frame up to the slam while he is not yet clear: mid-move he tries again, and a strike that re-plans over
      // the answer gets it back)
      const cp = body().pose();
      const clear = !cp.grounded || (answer === 'roll' && (cp.move === 'roll' || cp.move === 'slide'));
      if (atk && answer && !clear && (s.cue.on || s.cue.settling) && t >= atk.hit - DODGE_LEAD[answer] && t < atk.hit) body().dodge(answer);
      // A foe's lunge on cue (Stakes v5b: unarmoured foes' blows are dodged, armoured ones parried): he hops it.
      if ((s.cue.on || s.cue.settling) && !dying && !s.stakes?.dying && !clear)
        for (const e of s.enemies) {
          const a = e.atk;
          if (!a || e.armor || e.kind === 'brute' || e.kind === 'knight' || foeDodged.has(e.id + ':' + a.hit)) continue;
          if (t >= a.hit - DODGE_LEAD.hop && t < a.hit && body().dodge('hop')) foeDodged.add(e.id + ':' + a.hit);
        }
      if (foeDodged.size > 32) foeDodged.clear();
      const hero = body().step(pt, {
        nominal,
        speed: atGate ? 0 : speed,
        intensity,
        plant: atGate ? 0 : plant,
        cap: cap < Infinity ? cap : undefined,
        slop,
        ...(halt ? { halt } : {}),
      });
      // A lunge or a leap that carries him into the face of a gate still open: he rebounds off the shutter.
      if (gc && gateShut(gc, show) && hero.x > gc.x - GATE_W_HALF - 0.2 && hero.x < gc.x + 1 && t - gateBounce > 0.35 && !dying) {
        gateBounce = t;
        clangAt = t;
        body().knock();
      }
      if (t - clangAt < CLANG_S && hero.grounded && !hero.slop) {
        hero.slop = { kind: 'recoil', k: 1 - (t - clangAt) / CLANG_S };
        hero.lean = Math.min(hero.lean, -0.3 * hero.slop.k);
      }
      if (!frozen) drift += ((duel ? 0 : hero.x - nominal) - drift) * (1 - Math.exp(-1.4 * dt));
      // The hanged beat (Stakes' `dying`): the pose freezes where it struck and the beat takes the hero over; the run
      // goes on underneath (the world keeps moving) and he respawns into it.
      const sd = s.stakes?.dying;
      if (sd && (!dying || sd.at !== dying.at)) {
        dying = sd;
        deathPose = { ...hero };
        respawned = false;
      } else if (sd && dying) dying = sd;
      const top = camera.y + (o.view.bottom / 2 - o.view.top) / zoom + 0.6;
      const death = dying && deathPose ? deathView(dying, t, deathPose, hero, top, o.motion) : null;
      if (dying && !death && t - dying.until > DEATH.respawn) {
        dying = null;
        deathPose = null;
      }
      if (death?.phase === 'respawn' && !respawned) {
        // a cut under the closed iris: the camera snaps back onto the run
        respawned = true;
        camera.reset();
        // (a failed gate goes with the cut: the new run starts on open ground)
        if (crash.view?.kind === 'gate' && crash.view.blind === 'failed') crash.clear();
      }
      // The district's blind (Stakes): its gate stands across the route where the run will reach it as the toll comes
      // due; cleared, he crashes through it; missed, it holds a beat (the Temple keeps that layer), then rolls up.
      const blind = s.stakes?.blind;
      if (blind && blind.district === gateFor) gateBlind = blind;
      if (gateRoams && (blind?.district !== gateFor || t > blind.endsAt - 0.6)) gateRoams = false;
      // (not on a first frame: the camera has no picture yet to be out of)
      const due = !fresh && blind && blind.district !== gateFor && blind.state !== 'failed' && blind.endsAt - t <= GATE_LEAD && blind.endsAt > t;
      if (due || (blind && gateFor === blind.district && gateRoams && crash.view?.kind === 'gate' && crash.view.at < 0)) {
        // It comes in with the road, never out of thin air: past the edge of the picture, where he will be running as
        // the race ends. Until it comes into view it moves with his line; from there it stands.
        const edge = Math.max(hero.x, camera.x + sec.off) + o.view.w / 2 / zoom + GATE_WIDE;
        // (a boss room's far door is the way out of the district: its gate is that)
        const door = arena.active ? arena.deck : null;
        if (door) crash.arm(gateAt(level, door.x1, s.v8?.exit ?? null, door.y, true));
        else if (due || crash.view!.x > edge + 0.6) {
          let spot: { x: number; y: number } | null = null;
          for (let q = Math.max(t, blind!.endsAt - 0.6); q <= t + 3.8; q += 0.1) {
            const at = choreo.predict(q - holdAcc);
            if (at.x < edge) continue;
            const x = offTurn(level.folds, at.x);
            spot ??= { x: Math.max(x, edge), y: at.y };
            if (!at.grounded || x !== at.x) continue;
            spot = { x, y: at.y };
            break;
          }
          spot ??= { x: offTurn(level.folds, edge), y: hero.y };
          // (on the top nearest his feet there, not a ledge over his head)
          let on: number | undefined;
          for (const q of standable(level, spot.x)) {
            const y = topAt(q, spot.x);
            if (on === undefined || Math.abs(y - spot.y) < Math.abs(on - spot.y)) on = y;
          }
          const was = due ? 'open' : crash.view!.blind;
          crash.arm(gateAt(level, spot.x, s.v8?.exit ?? null, on));
          crash.blind(was);
        }
        gateRoams = !door && crash.view!.x > edge + 0.6;
        gateFor = blind!.district;
        gateBlind = blind!;
      }
      // Gone from the sim's view at its end while still open: it failed.
      if (gateBlind && gateBlind.district === gateFor && gateBlind.state === 'open' && (!blind || blind.district !== gateFor)) {
        if (t >= gateBlind.endsAt - 1e-3) gateBlind = { ...gateBlind, state: 'failed' };
      }
      if (gateBlind?.state === 'failed' && gateBlind.district === gateFor) {
        if (gateFailT === Infinity) gateFailT = t;
        if (t - gateFailT >= GATE_KEEP) crash.lift(show);
      } else gateFailT = Infinity;
      const gb = gateBlind && gateBlind.district === gateFor ? gateBlind : null;
      if (gb) crash.blind(gb.state);
      // (the gate is the district's barrier: the stage change it closes arms no second one while it stands ahead)
      // (standing, smashed or rolled up)
      if (armFor && crash.view?.kind === 'gate' && hero.x < crash.view.x + 14) armFor = null;
      // A new stage: a barrier across the route where its first room begins, smashed when the hero gets there (a boss
      // room has its own door; what follows it waits until he is out).
      if (arena.active && s.stage.boss) armFor = null;
      if (armFor && !arena.active) {
        const b = barrierFor(level, armFor.index, hero.x, (x) => choreo.footing(x));
        if (b) {
          // (no barrier through a heavy's ground)
          if (!(halt && b.x > halt.x0 - 2 && b.x < halt.x + 6)) crash.arm(b);
          armFor = null;
        }
      }
      if (!duel) crash.step(death ? death.hero : hero, show);
      // Clipped by a foe that got through (Stakes' `hurt`), or the blade turned on armour (`clang`).
      // (in a boss room every cut the sim makes is one on the boss; the blow that breaks a plate is huge)
      const cutsNow: Hew[] = [];
      const hurt = s.fx.some((f) => f.id > lastFx && f.kind === 'hurt'); // (one blow, one reaction)
      for (const f of s.fx) {
        if (f.id <= lastFx) continue;
        if (duel && big && (f.kind === 'slash' || (f.kind === 'break' && f.power >= 3 && !f.foe))) {
          const open = !!atk && t >= atk.hit && t - openCut > OPEN_EVERY;
          if (open) openCut = t;
          cutsNow.push({ at: t, foe: BOSS_ID, weight: f.kind === 'break' || open ? 3 : ++cuts % HEAVY_EVERY ? 1 : 2, dead: false });
        }
        if (f.kind === 'hurt' && !dying) {
          // thrown away from whoever landed it (the nearest foe in its swing), never over it
          let by: Placed | undefined;
          for (const q of foes) if (q.id > 0 && q.reaction === 'attack' && (!by || Math.abs(q.x - hero.x) < Math.abs(by.x - hero.x))) by = q;
          body().knock('hurt', by && by.x < hero.x ? 1 : -1);
        } else if (f.kind === 'knock' && !dying && !hurt) body().knock();
        else if (f.kind === 'clang' || f.kind === 'block') clangAt = t; // (a parried blow jars him like a clang)
      }
      if (s.fx.length) lastFx = Math.max(lastFx, s.fx[s.fx.length - 1].id);
      // Fodder and breakables between the sim's waves: a body on the blade about every 1.5 s. Stepped before the
      // strike planner so Impact can read this frame's contacts (`fodderContacts()`).
      const viewW = o.view.w / zoom;
      // (the shot as his stretch of the run has it: he may have turned this frame)
      const on = sectionAt(level.folds, hero.x);
      const camX = (on.odd ? 2 * on.cx - shotX : shotX) + on.off;
      let hall_: [number, number] | null = null;
      for (const f of level.folds) if (f.s0 < camX + viewW / 2 + 16 && f.s1 > hero.x - 20) hall_ = [Math.min(hall_?.[0] ?? Infinity, f.s0 - 4), f.s1 + 6];
      const path: PathPt[] = [];
      for (let k = 0; k <= Math.round(FODDER_HORIZON * 30); k++) {
        const at = t + k / 30;
        const q = body().predict(at - holdAcc);
        path.push({ t: at, x: q.x, y: q.y, grounded: q.grounded });
      }
      const extras = fodder.step(
            {
              t,
              dt: frozen ? 0 : dt * slow,
              frozen,
              hero: {
                x: hero.x,
                y: hero.y,
                vx: speed > 0 ? Math.max(hero.vx, 0) : 0,
                grounded: hero.grounded,
              },
              path,
              moving: s.cue.moving && speed > 1 && !duel,
              intensity,
              simFoes: live,
              swings: lastSwings,
              viewLeft: camX - viewW / 2,
              viewRight: camX + viewW / 2,
              storey,
              hall: hall_,
              viewTop: camera.y + (o.view.bottom / 2 - o.view.top) / zoom,
              // A fodder strike the judge would not swing is no strike: that body is trampled or gives up.
              strikeOf: (id) => {
                const st = strikeOf(id);
                return st && verdicts.get(st.id)?.swing === false ? undefined : st;
              },
              deathAt: (id) => {
                const st = strikeOf(id);
                return st && verdicts.get(st.id)?.swing === false ? undefined : deathAt(id);
              },
              hold: !!atk, // (fodder steps aside only while a boss telegraphs or slams)
            },
            level,
          );
      // Swings (Blade's planner), judged: the hero swings only where a body will be at the blade. A soul cast with
      // nobody in reach, a far spell victim or a wind-up left from before a cold start is not swung at the air.
      // (the boss itself is no foe of the sim's: the planner gets a stand-in at its near side, at the height he is)
      const near: Placed[] = big ? [{ id: BOSS_ID, kind: 'brute', x: hero.x + 1.4, y: hero.y, solidId: -1, facing: -1, reaction: 'idle', reactionS: 0 }] : [];
      const strikes = planStrikes(solo ? { ...s, fx: s.fx.map((f) => (f.kind === 'boss' ? f : { ...f, kind: '' })) } : s, t, hero, extras.length || near.length ? [...foes, ...extras, ...near] : foes, cutsNow.length ? [...stand.hews, ...cutsNow] : stand.hews);
      // v6 hits that read: off cue, a foe winding up is about to land its blow. He doesn't swing at it and it doesn't
      // flinch from his cuts (the sim's survivor slashes): the wind-up connects and he is the one struck.
      // A foe the sim dropped at its own blow (it landed, or shouldered past) stays one for a moment: the blade never
      // finds it after (it barges on past him, place.ts).
      const menace = new Set<number>();
      const offCue = !(s.cue.on || s.cue.settling);
      const listed = new Set<number>();
      for (const e of s.enemies) {
        listed.add(e.id);
        const a = e.atk;
        if (a && !e.ally) atkHit.set(e.id, a.hit);
        if (a && !e.ally && offCue && t <= a.hit + 0.05) menace.add(e.id);
      }
      for (const [id, hit] of atkHit) {
        if (listed.has(id) && t <= hit + 0.3) continue;
        atkHit.delete(id);
        if (!listed.has(id) && Math.abs(t - hit) < 0.2) landed.set(id, t + 1.5);
      }
      for (const [id, until] of landed) {
        if (t > until) landed.delete(id);
        else menace.add(id);
      }
      const judge = (st: PlannedStrike): Verdict => {
        const spell = new Set<number>();
        if (st.hits.length && Math.max(...st.hits) < startT - 1e-6) return { swing: false, spell };
        if (st.boss) return { swing: !!bossOn, spell };
        const hc = body().predict(st.contactAt - holdAcc);
        const reach = bladeReach(st);
        let swing = false;
        for (const id of st.victims) {
          if (id === BOSS_ID) {
            if (arena.reaches(hc.x, reach)) swing = true;
            continue;
          }
          if (id < 0) {
            if (fodder.deliverable(id, st, hc)) swing = true;
            continue;
          }
          if (menace.has(id)) continue;
          const f = foes.find((q) => q.id === id);
          if (!f || (f.reaction === 'dead' && f.reactionS > 0.05)) continue;
          if (f.spell || f.byAlly) {
            spell.add(id);
            continue;
          }
          const far = Math.hypot(f.x - (hc.x + reach), f.y - hc.y) > SOUL_REACH;
          // A soul's far victim is the spell's (or a hound's); any other far victim is dragged in on the chain.
          if (far && (st.soul || foes.some((o) => o.ally && Math.abs(o.x - f.x) < 1.6))) {
            spell.add(id);
            continue;
          }
          swing = true;
        }
        return { swing, spell };
      };
      // A held surge swings a tier heavier; deep off the cue a tier lighter (the Afterimage's poses keep theirs).
      const bump = (surgeS >= SURGE_HEAVY ? 1 : 0) - (slop >= SLOP_LIGHT ? 1 : 0);
      // (fixed when the swing is judged, so a surge crossing the line mid wind-up doesn't change the blow it is)
      const tier = (st: Strike, b = 0): Strike => {
        if (!b || st.sever) return st;
        const weight = Math.max(1, Math.min(3, st.weight + b)) as Strike['weight'];
        return weight === st.weight ? st : { ...st, weight };
      };
      const swings: Strike[] = [];
      for (const st of strikes) {
        let v = verdicts.get(st.id);
        if (!v && t >= st.startAt - JUDGE_LEAD) verdicts.set(st.id, (v = { ...judge(st), bump }));
        else if (v && !v.swing && st.contactAt - t > UPGRADE_LEFT) {
          const again = judge(st);
          if (again.swing) verdicts.set(st.id, (v = { ...again, bump }));
        }
        // (no blows while he hangs: the beat owns him)
        // (nor at a foe whose blow is about to land on him: it reads as him being struck, not trading cuts)
        const atMenace = st.victims.length > 0 && st.victims.every((id) => menace.has(id));
        if (!v?.swing || death || (atMenace && t < st.contactAt)) continue;
        const sw = tier(st, v.bump);
        if (!st.victims.includes(BOSS_ID)) {
          swings.push(sw);
          continue;
        }
        // A cut on the boss: it gives ground from the moment the blade lands, and a heavy one staggers it.
        swings.push({ ...sw, victims: sw.victims.filter((id) => id !== BOSS_ID) });
        if (t >= st.contactAt && !landedCuts.has(st.id)) {
          landedCuts.add(st.id);
          arena.struck(show);
          // (winding up it shrugs them off: nothing hides the blow that is coming)
          if (sw.weight >= 2 && !(atk && t < atk.hit + 0.1)) bossCut = show;
        }
      }
      if (landedCuts.size > 64) for (const id of landedCuts) if (!strikes.some((st) => st.id === id)) landedCuts.delete(id);
      lastSwings = swings;
      if (verdicts.size > 96) for (const id of verdicts.keys()) if (!strikes.some((st) => st.id === id)) verdicts.delete(id);
      // The plan bent to meet a swing's victim on another tier.
      for (const st of swings) {
        if (attacked.has(st.id) || st.contactAt < t) continue;
        attacked.add(st.id);
        const sp = verdicts.get(st.id)?.spell;
        // (Fodder comes to the blade on its own; props are judged in reach or not swung.)
        const v = foes.find((f) => st.victims.includes(f.id) && f.reaction !== 'dead' && !sp?.has(f.id));
        if (v) body().attack(st.contactAt - holdAcc, v.x, v.y, st.weight);
      }
      if (attacked.size > 64) for (const id of attacked) if (!strikes.some((st) => st.id === id)) attacked.delete(id);
      const room = arena.view(show);
      foes = placer.place(
        {
          t,
          dt: dt * slow,
          travel: s.travel - back / U,
          drift,
          nominal: nominal + drift,
          frozen,
          enemies: s.enemies,
          hero,
          predict: (at) => body().predict(at - holdAcc),
          // the rite's deaths win (it only names foes it kills: Rip, sacrifice, and kills the sacrifice's frenzy makes
          // while it holds the world); nothing is yanked or lunges to the blade while the Afterimage holds
          deathAt: (id) => o.deathAt?.(id) ?? crushed.get(id) ?? deathAt(id),
          strikeOf: (id) => (o.hold || menace.has(id) ? undefined : strikeOf(id)),
          spell: (id, strike) => verdicts.get(strike)?.spell.has(id),
          viewRight: camX + viewW / 2,
          ...(level.folds.length ? { storey, seen } : {}),
          ...(duel && room ? { room } : {}),
        },
        level,
      );
      const heavy = stand.placed(t);
      if (heavy) foes.push(heavy);
      const standing = stand.view(t, show);
      let boss: DirFrame['boss'];
      if (arena.active) {
        if (big) boss = { ...big, hit: show - bossCut < 0.8 ? show - bossCut : -1 };
      }
      if (atk && atk.n !== blowN) {
        blowN = atk.n;
        blowMark = arena.mark;
      }
      const slam = atk && boss && bossOn && room ? slamView(atk, t, { front: boss.x - bigBox(bossOn).w / 2, wall: arena.wall, floor: room.y, top: bigBox(bossOn).h, mark: blowMark }) : null;
      if (slam) houndsOf(slam, blowMark).forEach((q, i) => foes.push({ id: PACK_ID - i, kind: 'hound', x: q.x, y: q.y, solidId: -1, facing: -1, reaction: 'advance', reactionS: 2 + q.s }));
      // The zoom punch peaks at contact and decays on the show clock.
      // A heavy one also throws the shot the way the blade went, and it swings back.
      let punch = 0,
        kick = 0;
      for (const st of swings) {
        if (st.weight < 2 || t < st.contactAt) continue;
        if (!punchAt.has(st.id) && t - st.contactAt < 0.2) punchAt.set(st.id, show);
        const at = punchAt.get(st.id);
        if (at === undefined) continue;
        const since = Math.max(0, show - at);
        if (since >= 0.45) continue;
        punch = Math.max(punch, 0.035 * (st.weight - 1) * Math.exp(-9 * since));
        kick -= KICK_PX * (st.weight - 1) * Math.exp(-11 * since) * Math.cos(20 * since);
      }
      for (const [id, at] of punchAt) if (show - at > 1) punchAt.delete(id);
      punch *= Math.max(0, Math.min(1, o.motion));
      kick *= Math.max(0, Math.min(1, o.motion));
      // Through the beat the shot holds where he died (he leaves out of the top); the respawn frames the run again.
      const held = death && death.phase !== 'respawn' && deathPose;
      // Towers: from here on x is local to his stretch of the run (run/tower.ts); at a turn the shot stays put.
      const shot = held ? deathPose! : hero;
      const h = sectionAt(level.folds, shot.x);
      if (h.odd !== sec.odd) camera.mirror(h.fold ? h.cx : sec.cx);
      sec = h;
      const flat = !level.folds.length;
      const L = (x: number) => (flat ? x : localOf(level.folds, h, x).x);
      const land = body().landing();
      const spot = <P extends { x: number; y: number }>(p: P | null | undefined): P | undefined => (p ? (flat ? p : { ...p, x: L(p.x) }) : undefined);
      const hall = flat ? null : hallAt(level.folds, shot.x);
      const camera_ = camera.update(
        {
          dt,
          hero: spot(shot)!,
          at: held ? L(shot.x) : L(shot.x + Math.max(-STRAY, Math.min(STRAY, nominal - shot.x))),
          speed: held ? 0 : speed,
          ...(stand.halt && heavy && !held && heavy.x - hero.x < FIGHT_AT ? { foe: L(heavy.x) } : {}),
          ground: !held && land ? land.y : shot.grounded ? shot.y : camGround,
          shakeX: (o.shakeX ?? 0) + (h.odd ? -kick : kick) + crashKick(crash.view, show, o.motion) + 0.4 * slamKick(slam, o.motion),
          shakeY: (o.shakeY ?? 0) + 0.6 * Math.abs(crashKick(crash.view, show, o.motion)) + slamKick(slam, o.motion),
          frozen,
          motion: o.motion,
          ...(hall ? { hall: { cx: hall.cx, half: FLOOR_W / 2 + 0.9, k: hall.k } } : {}),
          ...(duel && room ? { room: { x0: room.x0 - h.off, x1: room.x1 - h.off, y: room.y, ...roomView(arena.id) }, ...(boss ? { boss: { x: boss.x - h.off, y: boss.y, ...bigBox(arena.id) } } : {}) } : {}),
        },
        o.view,
      );
      // Keep the level's cache bounded.
      level.prune(hero.x - 40);
      camGround = !held && land ? land.y : shot.grounded ? shot.y : camGround;
      const { pull, lean, ...cam } = camera_;
      const all = extras.length && !duel ? [...foes, ...extras] : foes;
      const own = <P extends { x: number }>(p: P): P => (h.off ? { ...p, x: p.x - h.off } : p);
      const facing = (f: Placed): Placed => {
        const q = localOf(level.folds, h, f.x);
        if (q.dir > 0) return { ...f, x: q.x };
        return { ...f, x: q.x, facing: -f.facing as 1 | -1, ...(f.vx !== undefined ? { vx: -f.vx } : {}) };
      };
      // The doors they came in by, still open.
      const doors: Door[] = [];
      if (!flat)
        for (const f of all) {
          if (!f.door || t - f.door.at > DOOR_S || t < f.door.at) continue;
          const x = viewX(sectionAt(level.folds, f.door.x), f.door.x),
            open = doorOpen(t - f.door.at);
          const same = doors.find((d) => Math.abs(d.x - x) < 0.1 && Math.abs(d.y - f.door!.y) < 0.1);
          if (same) same.open = Math.max(same.open, open);
          else doors.push({ x, y: f.door.y, open });
        }
      const cv = crash.view;
      const dv = death && h.off ? { ...death, hero: own(death.hero), focus: own(death.focus), cord: death.cord && { ...death.cord, x0: death.cord.x0 - h.off, x1: death.cord.x1 - h.off } } : death;
      const at = standing && !flat ? localOf(level.folds, h, standing.x) : null;
      const turn = room ? { cx: room.cx - h.off, flip: room.flip } : h.fold ? { cx: h.cx, flip: h.odd } : null;
      return {
        t,
        level: flat ? level : level.view,
        ...(flat ? {} : { ground: localLevel(level, h.off), stage: stageLevel(level.view, h.odd ? h.cx : null), walls: h.fold && !h.fold.open && h.k !== (h.fold.down ? 0 : h.fold.n - 1) ? { x0: h.cx - FLOOR_W / 2, x1: h.cx + FLOOR_W / 2, y: h.fold.y[h.k] } : null }),
        hero: dv ? dv.hero : hero.cord ? { ...own(hero), cord: spot(hero.cord) } : own(hero),
        strikes,
        foes: flat ? all : all.map(facing),
        camera: cam,
        speed: Math.max(0, Math.min(1, speed / 14)),
        framing: framingOf(o.view),
        swings,
        punch,
        push: TEASE_PUSH * tease + lean,
        pull,
        show,
        ...(turn ? { turn } : {}),
        ...(doors.length ? { doors } : {}),
        ...(boss ? { boss: own(boss) } : {}),
        ...(cv ? { crash: flat ? cv : { ...cv, x: viewX(sectionAt(level.folds, cv.x), cv.x) } } : {}),
        ...(dv ? { death: dv } : {}),
        ...(slam ? { slam: h.off ? { ...slam, x0: slam.x0 - h.off, x1: slam.x1 - h.off, marks: slam.marks.map((x) => x - h.off) } : slam } : {}),
        ...(standing ? { stand: at ? { ...standing, x: at.x, turned: at.dir < 0 } : standing } : {}),
        ...(room ? { room: { ...room, x0: room.x0 - h.off, x1: room.x1 - h.off, cx: room.cx - h.off, front: room.front - h.off, ward: arena.ward(show) } } : {}),
      };
    },
  };
}
