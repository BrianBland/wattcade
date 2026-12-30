// Boss arena, staged (owner: Run). The sim runs the fight as a race across a room (sim/arena.ts); this builds the
// room. When a boss stage starts a flat deck is cut into the level ahead of the view, the hero runs in and the ground
// stops: the camera holds the whole room, a door shuts at each end, and the boss (drawn far bigger than on the road)
// drops in. He drives it toward the lit door as the race goes; a broken plate slams it into the door and leaves it
// down while the window is open; then it leaps over his head, he dives under it, and the fight runs back the other way.
// The boss is always toward +x here (LOCAL space). `flip` says the fight runs left, and the renderer mirrors the actors
// about the room's middle, so two-way running needs no second set of moves; at a turn every stored position is reflected
// once (`mirror`). Pure: no DOM, no canvas (arenaDraw.ts paints the doors and the floor).
import type { ArenaView } from '../../sim/arena';
import type { Soul } from '../../sim/types';
import { baseU, type CamView } from './camera';
import type { Choreo, Halt } from './choreo';
import { createDuel, type Duel } from './duel';
import type { RunLevel } from './level';
import { ease } from './physics';
import { deckAt } from './stand';
import { BURST, type WardView } from './ward';
import type { HeroPose } from './types';

/** How much bigger a boss stands in a room than on the road: an elite over five times his height, the War Temple over six. */
export const bossScale = (id: string) => (id === 'archbishop' ? 1.9 : 2.6);
/** What the road's camera keeps of a boss (u), and a boss's own body in a room (its cutout, scaled). */
export const roadBox = (id: string) => (id === 'archbishop' ? { w: 4.6, h: 4.3 } : { w: 1.8, h: 2.5 });
export const bigBox = (id: string) => {
  const b = id === 'archbishop' ? { w: 1.7, h: 4.2 } : { w: 1.7, h: 2.5 },
    k = bossScale(id);
  return { w: b.w * k, h: b.h * k };
};
/** The least room a fight needs besides the boss's width (u): him, his run-up and the ground it is driven over; and
 *  the widest room (a very wide screen shows street past the doors). */
const PLAY = 8,
  ROOM_MAX = 21;
/** The deck runs on this far past each door (u). */
const SILL = 1.6;
/** Open air over the deck (u): the boss leaps through it. */
const HEAD = 18;
/** His feet to the boss's front edge while he presses (u), the wall behind him, and the ground he keeps at the start. */
const PRESS_GAP = 0.62,
  WALL_GAP = 0.55,
  START_ROOM = 2.5;
/** Seconds: the boss's drop in, its leap across, a door shutting. */
export const DROP_S = 0.5,
  LEAP_S = 0.95,
  DOOR_S = 0.28;
/** The leap's height (u). It turns the room round this far into it, as it passes over his head. */
const LEAP_H = 3.6,
  TURN_AT = 0.55;
/** The finisher: he drives it from end to end in this long (s), then it leaps back over him. */
const LAP_S = 2.1,
  LAP_REST = 0.3;
/** How long the end plays before he runs on (s): an elite cut down, or a boss that gets away. */
const FALL_S = 1.7,
  FLEE_S = 0.7;

/** What the camera shows of a fight: units of height, and the least width. */
export const roomView = (id: string) => ({ viewH: bigBox(id).h + 2.4, viewW: bigBox(id).w + PLAY - 1 });
/** The room's width for a view that shows `viewW` units across (u). */
export const roomW = (viewW: number, id: string) => Math.max(bigBox(id).w + PLAY, Math.min(ROOM_MAX, viewW - 2.7));

export type ArenaIn = {
  /** The show clock and its step (0 while a hitstop holds the stage). */
  show: number;
  dt: number;
  sim: ArenaView | null;
  /** The boss on stage (its id), or null: the fight is over. `slain`: the finisher killed it, before its stage ends. */
  boss: string | null;
  slain: boolean;
  /** The War Temple's fate is playing: how far it has walked off (u), or that it falls where it stands. */
  fate: { gone: number; falls: boolean } | null;
  /** The hero, in the space he is in now (local while he fights). */
  hero: HeroPose;
  view: CamView;
  /** Where `len` u of open road can be cut out of sight at or after `x`. */
  seat(x: number, len: number): number;
  /** No run-up (a seek landed mid-fight): he stands in the room at once. */
  cold: boolean;
  /** The Rite holds the stage: no turn starts under it. */
  hold: boolean;
  intensity: number;
  slop: number;
  /** It is winding up: he keeps his feet, ready for it. */
  brace: boolean;
  /** The district's gate is this room's far door: the suit of the next street, lit once he has made the race. */
  exit?: { suit: Soul | null; on: boolean; state: 'shut' | 'smashed' | 'open' };
};
export type ArenaEvents = {
  /** The fight turned round: reflect every stored position about this x. */
  mirror(c: number): void;
  /** The deck is cut here: clear what stood on it. */
  cut(x0: number, x1: number): void;
};
/** What the renderer and the camera read (world space; `flip` mirrors the actors about `cx`). */
export type ArenaStage = {
  x0: number;
  x1: number;
  y: number;
  cx: number;
  flip: boolean;
  /** Each door, 0 open … 1 shut: left, right. */
  doors: readonly [number, number];
  /** The boss's near edge: the lit floor runs from it to the door it is driven to. */
  front: number;
  /** That door (+1 right), and the suit lit there. */
  to: 1 | -1;
  suit: Soul | null;
  /** The way out of the district, when its gate is this room's far door: the next suit, lit once he made the race. */
  exit?: { suit: Soul | null; on: boolean };
  /** 'done' before the boss is in and once the fight is over: nothing is lit. */
  phase: ArenaView['phase'];
  /** Show-clock seconds since it last hit a door (and which), and since it last landed; big when never. */
  crash: number;
  crashAt: 1 | -1;
  land: number;
};
/** The boss in local space. `down`: 0..1 on its knees; `air`: leaping; `fell`: seconds into its cleave here, or -1. */
export type ArenaBoss = { x: number; y: number; scale: number; down: number; air: boolean; fell: number };

type Room = {
  id: string;
  x0: number;
  x1: number;
  y: number;
  halt: Halt;
  stage: 'ahead' | 'fight' | 'over';
  flip: boolean;
  /** How far across it stands, as shown (0..1 of the ground it can be driven over), and its world x. */
  at: number;
  bossX: number;
  lift: number;
  act: 'drop' | 'leap' | 'away' | 'fall' | null;
  actAt: number;
  /** World x a leap starts from and comes down at, and whether the room has turned under it. */
  fromX: number;
  toX: number;
  turned: boolean;
  /** Beaten into the door while the window is open, and how far down it is drawn (0..1). */
  downed: boolean;
  down: number;
  broken: number;
  chase: boolean;
  lapAt: number;
  doors: [number, number];
  exit?: ArenaIn['exit'];
  crash: number;
  crashAt: 1 | -1;
  land: number;
  hit: number;
  /** Show-clock time the last plate burst (its suit, and where), and the next one was raised. */
  burst: { at: number; suit: Soul | null };
  raised: number;
  last: ArenaView;
  /** The War Temple's fate played here; it walked out of the room. */
  fated: boolean;
  gone: boolean;
};

const brokenOf = (s: ArenaView) => s.plates.filter((q) => q.state === 'broken').length;
const pendingOf = (s: ArenaView) => s.plates.some((q) => q.state === 'pending');

export function createArenaStage(seed: number) {
  let room: Room | null = null;
  let duel: Duel | null = null;
  let left = false;
  let spent = false;
  let at = 0;

  const cx = (r: Room) => (r.x0 + r.x1) / 2;
  /** World x ↔ local x (its own inverse). */
  const flipX = (r: Room, x: number) => (r.flip ? 2 * cx(r) - x : x);
  /** Local x of its feet `k` of the way across, and where he stands to cut it from there. */
  const spot = (r: Room, k: number) => {
    const w = bigBox(r.id).w,
      a = r.x0 + WALL_GAP + START_ROOM + w / 2;
    return a + (r.x1 - w * 0.4 - a) * k;
  };
  const mark = (r: Room, x: number) => Math.max(r.x0 + WALL_GAP, x - bigBox(r.id).w / 2 - PRESS_GAP);

  function arm(p: ArenaIn, s: ArenaView, id: string, level: RunLevel, choreo: Choreo, on: ArenaEvents) {
    const v = { ...p.view, ...roomView(id) };
    const W = roomW(v.w / (baseU(v) * v.px), id);
    let x0 = p.cold ? p.hero.x - WALL_GAP - START_ROOM / 2 : p.seat(p.hero.x, W + 2 * SILL) + SILL;
    let foot = p.cold ? { x: p.hero.x, y: p.hero.y } : choreo.footing(x0 - SILL - 0.3);
    for (let k = 0; !foot && k < 8; k++) foot = choreo.footing((x0 = p.seat(x0 - SILL + 2, W + 2 * SILL) + SILL) - SILL - 0.3);
    if (!foot) return;
    const x1 = x0 + W;
    const { y, like } = deckAt(level, x0 - SILL, x1 + SILL, foot);
    // (deep enough to look built, whatever ledge it was cut from)
    level.clearing(x0 - SILL, x1 + SILL, y, { head: HEAD, like: like && { ...like, bottom: Math.min(like.bottom, y - 3) } });
    on.cut(x0 - SILL, x1 + SILL);
    if (!p.cold) choreo.replan(x0 - SILL - 0.3);
    left = false;
    room = {
      id,
      x0,
      x1,
      y,
      halt: { x: x0 + WALL_GAP + START_ROOM, x0: x0 - SILL, y },
      stage: 'ahead',
      flip: false,
      at: 0,
      bossX: 0,
      lift: 0,
      act: null,
      actAt: 0,
      fromX: 0,
      toX: 0,
      turned: false,
      downed: false,
      down: 0,
      broken: brokenOf(s),
      chase: false,
      lapAt: 0,
      doors: [0, 1],
      crash: -Infinity,
      crashAt: 1,
      land: -Infinity,
      hit: -Infinity,
      burst: { at: -Infinity, suit: null },
      raised: -Infinity,
      last: s,
      fated: false,
      gone: false,
    };
  }
  function start(r: Room, act: Room['act'], show: number, toX = r.bossX) {
    Object.assign(r, { act, actAt: show, fromX: r.bossX, toX, turned: false });
  }
  function turn(r: Room, on: ArenaEvents) {
    r.flip = !r.flip;
    duel?.mirror(cx(r));
    on.mirror(cx(r));
  }
  /** Where the race says it should stand (0..1 across) and which way the fight runs. */
  function want(r: Room, s: ArenaView | null, show: number): { k: number; flip: boolean } {
    const here = { k: r.at, flip: r.flip };
    if (!s) return here;
    if (s.phase === 'chase') {
      // The finisher: end to end and back, as fast as he can drive it.
      if (!r.chase) {
        r.chase = true;
        // (beaten into the door already: the first lap starts with its leap)
        r.lapAt = r.at > 0.6 ? -Infinity : show;
      }
      if (show - r.lapAt > LAP_S + LAP_REST) return { k: 1, flip: !r.flip };
      return { k: Math.max(r.at, ease((show - r.lapAt) / LAP_S)), flip: r.flip };
    }
    r.chase = false;
    if (r.downed) return { k: 1, flip: r.flip };
    // (no plate left to race for: it holds where it is until the finisher)
    if (!pendingOf(s)) return here;
    return { k: Math.max(0, Math.min(1, s.progress)), flip: s.dir < 0 };
  }
  /** It has the stage: stand it at `r.at`, give ground to his blows, walk off to its fate. */
  function stand(r: Room, p: ArenaIn, k: number) {
    const was = r.at;
    if (p.fate) {
      // His last blows drive it to the far door: it leaves by it, or falls (toward him) with the room to do it in.
      r.at = Math.min(1, was + 1.1 * p.dt);
      r.bossX = flipX(r, spot(r, r.at) + p.fate.gone);
      if (p.fate.gone > 0 && flipX(r, r.bossX) > r.x1 + bigBox(r.id).w * 0.35) r.gone = left = true;
      return;
    }
    if (r.downed) r.at = Math.min(1, was + 3.2 * p.dt);
    else {
      // It gives way as a blow lands, and is never left far behind the race.
      const lag = Math.abs(k - was);
      const rate = r.chase ? 30 : (p.show - r.hit < 0.2 ? 9 : 0.8) + 40 * Math.max(0, lag - 0.05);
      r.at += (k - was) * (1 - Math.exp(-rate * p.dt));
    }
    if (r.at > 0.985 && was <= 0.985) {
      r.crash = p.show;
      r.crashAt = r.flip ? -1 : 1;
    }
    r.bossX = flipX(r, spot(r, r.at));
  }

  return {
    /** His moves while he fights in the room (null on the road). */
    get duel(): Duel | null {
      return duel;
    },
    /** A room is ahead of him or he is in it. */
    get active() {
      return !!room && room.stage !== 'over';
    },
    /** He is alone with it: it has landed, on whatever stood there. */
    get alone() {
      return room?.stage === 'fight' && room.act !== 'drop';
    },
    /** The wall behind him (local x). */
    get wall(): number {
      return room ? room.x0 + WALL_GAP : 0;
    },
    /** Where he stands to fight (local x), and whose room it is. */
    get mark(): number {
      return at;
    },
    get id(): string {
      return room?.id ?? '';
    },
    /** Its deck, for what else has to stand on it (the district's gate goes up in the far door). */
    get deck(): { x1: number; y: number } | null {
      return room && { x1: room.x1, y: room.y };
    },
    /** He runs up to this and no further until the room takes him. */
    get halt(): Halt | undefined {
      return room?.stage === 'ahead' ? room.halt : undefined;
    },
    /** The boss is done with (the Temple walked out to its fate, an elite was cut down before its stage ended): the
     *  road does not stage it again. */
    get left() {
      return left;
    },
    reset() {
      room = duel = null;
      left = spent = false;
    },
    /** One frame, before the hero moves. 'enter': the duel has him from now; 'exit': he runs on (from world x `outX`). */
    step(p: ArenaIn, level: RunLevel, choreo: Choreo, on: ArenaEvents, clock: number): 'enter' | 'exit' | null {
      let out: 'enter' | null = null;
      if (!p.boss) spent = false;
      if (p.sim && p.boss && !spent && (!room || (room.stage === 'over' && p.hero.x > room.x1 + 8))) arm(p, p.sim, p.boss, level, choreo, on);
      const r = room;
      if (!r) return null;
      r.exit = p.exit;
      if (r.stage === 'over') {
        r.doors[1] = p.exit?.state === 'shut' ? 1 : p.exit?.state === 'smashed' ? 0 : Math.max(0, r.doors[1] - p.dt / DOOR_S);
        if (p.hero.x > r.x1 + 16) room = null;
        return null;
      }
      const s = p.sim;
      if (s) r.last = s;
      if (r.stage === 'ahead') {
        if (!s) {
          room = null; // (the stage ended before he got there)
          return null;
        }
        if (!p.cold && !(p.hero.grounded && p.hero.x > r.x0 + 0.6 && Math.abs(p.hero.y - r.y) < 0.08)) return null;
        r.stage = 'fight';
        out = 'enter';
        duel = createDuel(seed + Math.round(r.x0));
        if (p.cold) {
          r.flip = s.dir < 0;
          r.at = Math.max(0, Math.min(1, s.progress));
          r.doors = [1, 1];
          if (s.phase === 'expose' && r.broken) {
            // (mid-window it is still down at the last plate's door)
            if (pendingOf(s)) r.flip = !r.flip;
            r.downed = true;
            r.at = r.down = 1;
          }
        }
        r.bossX = flipX(r, spot(r, r.at));
        const home = (at = mark(r, spot(r, r.at)));
        duel.aim({ home, wall: r.x0 + WALL_GAP, y: r.y, intensity: p.intensity, slop: p.slop });
        duel.enter(clock, p.cold ? { ...p.hero, x: home, y: r.y } : p.hero);
        if (!p.cold) start(r, 'drop', p.show);
      }
      // ---- the plates, and the end ----
      if (s) {
        if (brokenOf(s) > r.broken) {
          r.burst = { at: p.show, suit: s.plates[r.broken]?.suit ?? s.suit };
          r.broken = brokenOf(s);
          r.downed = true;
        }
        if (s.phase !== 'expose') r.downed = false;
      }
      if (p.fate) r.fated = true;
      const slain = p.slain && r.id !== 'archbishop' && r.act !== 'leap';
      const over = (!p.boss && !p.fate) || slain || r.act === 'fall';
      if (over && !r.fated && r.act !== 'fall' && r.act !== 'away') {
        // The finisher (or every plate broken) cuts it down where it stands (the Temple only at the ride's end); else it
        // gets away.
        r.bossX = flipX(r, spot(r, r.at));
        start(r, slain || (r.last.plates.every((q) => q.state === 'broken') && r.id !== 'archbishop') ? 'fall' : 'away', p.show);
      }
      const e = p.show - r.actAt;
      if (r.gone || (over && (r.fated || (r.act === 'fall' && e > FALL_S) || (r.act === 'away' && e > FLEE_S)))) {
        if (r.flip) turn(r, on);
        r.stage = 'over';
        spent = left = !!p.boss || r.gone;
        return 'exit';
      }
      // ---- where it is ----
      const w = want(r, s, p.show);
      if (!r.act && !p.fate && !over && w.flip !== r.flip && !p.hold && p.dt > 0) {
        // It leaps over him to the other side: he dives under it, and the fight runs back.
        r.at = s?.phase === 'chase' ? 0.12 : Math.max(0, Math.min(1, s?.progress ?? 0));
        r.downed = false;
        const land = 2 * cx(r) - spot(r, r.at); // (its new place, seen from this side)
        start(r, 'leap', p.show, flipX(r, land));
        duel?.cross(2 * cx(r) - mark(r, spot(r, r.at)), LEAP_S);
      }
      r.lift = 0;
      if (r.act === 'drop') {
        const k = Math.min(1, e / DROP_S);
        r.lift = (1 - k * k) * (bigBox(r.id).h + 9);
        if (k >= 1) {
          r.act = null;
          r.land = r.raised = p.show;
        }
      } else if (r.act === 'leap') {
        const k = Math.min(1, (p.show - r.actAt) / LEAP_S),
          q = Math.max(0, (k - 0.14) / 0.86); // (a crouch, then the arc)
        r.bossX = r.fromX + (r.toX - r.fromX) * q;
        r.lift = 4 * q * (1 - q) * LEAP_H;
        if (!r.turned && k >= TURN_AT) {
          r.turned = true;
          turn(r, on);
        }
        if (k >= 1) {
          r.act = null;
          r.land = r.lapAt = r.raised = p.show;
        }
      } else if (r.act === 'away') {
        const k = e / FLEE_S;
        r.lift = k * k * (bigBox(r.id).h + 12);
      } else if (r.act !== 'fall') stand(r, p, w.k);
      const kneel = r.downed && r.at > 0.9 && !r.act ? 1 : 0;
      r.down += (kneel - r.down) * (1 - Math.exp(-12 * p.dt));
      // The door shuts behind him; the one the Temple leaves by lets it out.
      const v = p.dt / DOOR_S,
        out1 = p.fate && p.fate.gone > 0 ? (r.flip ? 0 : 1) : -1;
      r.doors = [0, 1].map((i) => Math.max(0, Math.min(1, r.doors[i] + (i === out1 ? -v : v)))) as [number, number];
      // ---- his mark ----
      // Leaning in on him off the cue it takes his ground; walking to its fate, he lets it go.
      if (!(r.act === 'leap' && !r.turned)) {
        const lost = s && s.progress < 0 ? Math.min(1, -s.progress / 0.2) * (START_ROOM - 0.4) : 0;
        const home = p.fate ? (p.fate.falls ? 0 : mark(r, spot(r, r.at)) - 1.2) : mark(r, r.act === 'leap' ? spot(r, r.at) : flipX(r, r.bossX)) - lost;
        at = Math.max(r.x0 + WALL_GAP, home);
        duel?.aim({ home: at, wall: r.x0 + WALL_GAP, y: r.y, intensity: p.fate || over ? 0 : p.intensity, slop: p.slop, brace: p.brace });
      }
      return out;
    },
    /** The duel hands him back to the run. */
    release() {
      duel = null;
    },
    /** A blow of his landed on it (show clock). */
    struck(show: number) {
      if (!room) return;
      room.hit = Math.max(room.hit, show);
    },
    boss(show: number): ArenaBoss | null {
      const r = room;
      if (!r || r.stage !== 'fight' || r.gone) return null;
      return { x: flipX(r, r.bossX), y: r.y + r.lift, scale: bossScale(r.id), down: r.down, air: r.lift > 0.02, fell: r.act === 'fall' ? show - r.actAt : -1 };
    },
    /** Would a blade reaching `reach` ahead of feet at local x find it? */
    reaches(x: number, reach: number): boolean {
      const r = room;
      if (!r || r.stage !== 'fight' || r.gone || r.lift > 1.5 || r.act === 'fall') return false;
      const near = flipX(r, r.bossX) - bigBox(r.id).w / 2;
      return x + reach > near && x < near + bigBox(r.id).w;
    },
    /** The plate it wears, or that plate bursting. */
    ward(show: number): WardView | null {
      const r = room;
      if (!r || r.stage !== 'fight' || r.gone || r.fated) return null;
      const base = { hitS: show - r.hit, upS: show - r.raised, burstS: show - r.burst.at };
      if (base.burstS < BURST) return { ...base, suit: r.burst.suit, left: 0 };
      const next = r.last.plates[r.last.plate];
      if (r.act || r.downed || r.chase || next?.state !== 'pending' || r.last.dir < 0 !== r.flip) return null;
      return { ...base, suit: next.suit, left: Math.max(0.02, 1 - r.at) };
    },
    view(show: number): ArenaStage | null {
      const r = room;
      if (!r) return null;
      return {
        x0: r.x0,
        x1: r.x1,
        y: r.y,
        cx: cx(r),
        flip: r.flip,
        doors: r.doors,
        ...(r.exit ? { exit: r.exit } : {}),
        front: r.bossX - (r.flip ? -1 : 1) * bigBox(r.id).w * 0.3,
        to: r.flip ? -1 : 1,
        suit: r.last.suit,
        phase: r.stage !== 'fight' || r.fated || r.act === 'drop' || r.act === 'fall' || r.act === 'away' ? 'done' : r.last.phase,
        crash: show - r.crash,
        crashAt: r.crashAt,
        land: show - r.land,
      };
    },
  };
}
