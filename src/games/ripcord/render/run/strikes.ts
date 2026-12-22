// RIPCORD v3 strike presentation (owner: Blade). The sim resolves every hit instantly; this turns those hits into
// swings a viewer can read: a wind-up before contact (light 0.12 s, heavy 0.22 s, huge 0.35 s), a hard contact with
// hitstop on both bodies (the victim freezes longest), follow-through and recovery. Rapid sim hits are batched into one
// swing, so the hero never windmills: contacts are at least MIN_GAP apart and never lag their hit by more than BUFFER.
//
// Pure maths, no DOM. The planner keeps a little memory (which sim foe vanished where, the swings already planned) so a
// decision never changes once a swing has started; it reads only the sim's fx/enemy lists, so the same frames give the
// same plan. Run calls `planStrikes` once per render frame; Bestiary and Run time deaths with `deathAt(foeId)`.
import { fodderContacts } from './fodder';
import type { FoePlace, HeroPose, Move, Strike, StrikeKind } from './types';

type Soul = NonNullable<Strike['soul']>;
type W = Strike['weight'];
/** The sim fields the planner reads (`State['fx']` and `State['enemies']` satisfy them). */
export type StrikeFx = {
  id: number;
  at: number;
  kind: string;
  x: number;
  power: number;
  weight?: number;
  foe?: string;
  soul?: string;
  order?: number;
};
export type StrikeFoe = { id: number; x: number; kind: string; hp?: number; hit?: number; armor?: boolean; ally?: boolean };
export type StrikeState = { t: number; fx: readonly StrikeFx[]; enemies: readonly StrikeFoe[] };

/** Wind-up seconds per weight (index = weight). */
export const ANTICIPATION = [0, 0.12, 0.22, 0.35] as const;
/** Follow-through seconds after contact (the blade keeps travelling and drags the body). */
export const FOLLOW = [0, 0.12, 0.17, 0.24] as const;
/** Recovery seconds back to the carry pose (a chained swing may cut into it). */
export const RECOVER = [0, 0.16, 0.24, 0.34] as const;
/** Victim hitstop seconds per weight at full motion: the struck body flashes (its own silhouette, 1–2 frames) then
 *  holds its hurt pose this long before it recoils and comes apart. */
export const HITSTOP = [0, 0.1, 0.2, 0.28] as const;
/** Attacker hitstop seconds per weight (shorter: the blade bites, then tears on while the victim is still stuck).
 *  The whole world (camera, parallax, particles) freezes with the attacker: `freezeAt(...).world`. A light cut holds
 *  two 30 fps frames, a heavy one 4–5, a huge one 6–7 (review iter 2, #5: heavy hits freeze the whole frame). */
export const HERO_HITSTOP = [0, 0.066, 0.15, 0.22] as const;
/** A victim's death never lags its sim hit by more than this (seconds). */
export const BUFFER = 0.5;
/** Contacts are at least this far apart: at most 1 / MIN_GAP swings a second. */
export const MIN_GAP = 0.3;
/** A swing that starts this soon after the previous one ends continues its combo string. */
const CHAIN_S = 0.3;
/** A soul cast with nothing to hit only swings when the hero is free this soon. */
const CAST_SLACK = 0.12;
/** Kills that no swing reaches in time (bleeds, allies, spill) die this long after the sim kill. */
const LONE_DEATH = 0.08;
/** Forget swings and deaths this long after they end. */
const KEEP_S = 3;
/** Sim screen fractions: an allied gold hound bites foes within ALLY_BITE of itself (combat.ts), and the blade never
 *  cuts beyond BLADE_MAX (the longest normal reach plus a triple's spill). */
const ALLY_BITE = 0.045;
const BLADE_MAX = 0.58;

/** Fodder (run/fodder.ts): a light swing on a body Run sends to the blade is committed only this close to its contact
 *  (s), so a sim hit that lands first always joins that swing (within BUFFER) and never waits behind it. */
const FODDER_COMMIT = 0.32;
/** At most one fodder swing per this many seconds; the contacts in between are trampled (Run). */
export const FODDER_GAP = 0.6;
/** An upcoming fodder or breakable contact (render s): `fodderContacts()`, or a test's own list. */
export type FodderHit = { id: number; at: number; prop?: boolean };
/** v8: a cut the sim landed on the heavy holding him (run/stand.ts): a swing on its shield, or the one that breaks it. */
export type Hew = { at: number; foe: number; weight: 1 | 2 | 3; dead: boolean };

/** World units ahead of the hero's feet where each kind connects (Run can magnetise victims there). */
export const REACH: Record<StrikeKind, number> = {
  cleave: 1.35,
  sweep: 1.4,
  uppercut: 1.0,
  thrust: 1.8,
  spin: 1.3,
  plunge: 0.4,
  aerial: 1.2,
  execute: 1.5,
};
/** Blade travel direction at contact (radians, +x forward, +y up): where a victim is thrown. */
export const DIR: Record<StrikeKind, number> = {
  cleave: -1.25,
  sweep: 0.1,
  uppercut: 1.25,
  thrust: 0,
  spin: 0.35,
  plunge: -Math.PI / 2,
  aerial: -0.75,
  execute: -1.4,
};
/** How far the follow-through drags the hero's body forward (world units). */
export const LUNGE: Record<StrikeKind, number> = {
  cleave: 0.32,
  sweep: 0.26,
  uppercut: 0.18,
  thrust: 0.55,
  spin: 0.22,
  plunge: 0,
  aerial: 0.16,
  execute: 0.45,
};
const SOUL_KIND: Record<Soul, StrikeKind> = { Maw: 'sweep', Blood: 'cleave', Volt: 'thrust', Siren: 'spin' };
/** The light combo string for the greatsword: a forehand chop, a rising backhand, a flat sweep, a lunge. */
const STRING: readonly StrikeKind[] = ['cleave', 'uppercut', 'sweep', 'thrust'];
const LIGHT_FOES = new Set(['monk', 'hound', 'wraith']);
const HEAVY_FOES = new Set(['knight', 'brute']);
const AIR_MOVES = new Set<Move>(['jump', 'flip', 'double', 'fall', 'walljump', 'swing', 'dive', 'plunge']);

/** A planned swing: the seam's Strike plus what the planner needs to keep it stable. The rig also reads `form` (a
 *  fodder kick or flick instead of a full swing) and `size` (how big the victim is: 0.3 fodder … 1 a heavy foe, 1.15
 *  the boss), which scale the smear and the impact so a rat never gets a brute's crescent (review iter 3, #7). */
export type PlannedStrike = Strike & {
  dead: number[];
  /** Sim times of the hits this swing presents (tests check the buffer against them). */
  hits: number[];
  combo: number;
  reach: number;
  dir: number;
  lunge: number;
  form?: 'kick' | 'flick';
  size: number;
};
/** How fodder and breakables are struck: ground scurriers are kicked (the boot meets them at `KICK_REACH`), flyers
 *  get a rising flick of the blade, props and the hopping imp/novice a short chop. */
const KICK_REACH = 0.6;
const FLICK_REACH = 1.1;
const KICKED = new Set(['rat', 'beetle', 'doll']);
/** Victim size for the smear: fodder, a light foe, a heavy foe, the boss. */
const SIZE = { fodder: 0.3, light: 0.68, heavy: 1, boss: 1.15 } as const;

/** A swing while the planner may still grow it. `fodder`: planned for a fodder/prop contact, not a sim hit. */
type Building = PlannedStrike & { hitFoes: string[]; cast?: Soul; boss: boolean; blows: number; fodder?: boolean };

type Hit = {
  at: number;
  weight: W;
  dead: boolean;
  /** 'cast' = a soul firing (may have no victim); 'lone' = dies on its own clock (bleed, ally). */
  source: 'blade' | 'soul' | 'cast' | 'lone' | 'boss';
  soul?: Soul;
  foe?: string;
  victim?: number;
  x: number;
};

const clampW = (n: number): W => (n >= 3 ? 3 : n >= 2 ? 2 : 1);
const isSoul = (s: string | undefined): s is Soul => s === 'Maw' || s === 'Blood' || s === 'Volt' || s === 'Siren';

/** Seconds of attacker hitstop for one strike at this motion scale. */
export const heroHold = (s: Pick<Strike, 'weight'>, motion = 1) => HERO_HITSTOP[s.weight] * clamp01(motion);
/** Seconds of victim hitstop for one strike at this motion scale. */
export const foeHold = (s: Pick<Strike, 'weight'>, motion = 1) => HITSTOP[s.weight] * clamp01(motion);
function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Seconds since the strike's wind-up began, with the attacker's hitstop taken out: the clock stops at contact for
 * `heroHold` seconds, then the follow-through plays. Negative before the wind-up.
 */
export function strikeClock(s: Pick<Strike, 'startAt' | 'contactAt' | 'weight'>, now: number, motion = 1): number {
  const tau = now - s.startAt,
    c = s.contactAt - s.startAt;
  if (tau <= c) return tau;
  return Math.max(c, tau - heroHold(s, motion));
}

export type StrikePhase = { strike: Strike; part: 'wind' | 'follow' | 'recover'; k: number; clock: number };
/**
 * The strike the hero is performing at `now` (the newest one whose window holds it), with the part and 0..1 progress
 * through it. A chained swing takes over from the previous one's recovery.
 */
export function heroPhase(strikes: readonly Strike[], now: number, motion = 1): StrikePhase | null {
  for (let i = strikes.length - 1; i >= 0; i--) {
    const s = strikes[i];
    if (now < s.startAt || now >= s.endAt) continue;
    const clock = strikeClock(s, now, motion);
    const a = s.contactAt - s.startAt,
      f = FOLLOW[s.weight];
    if (clock < a) return { strike: s, part: 'wind', k: clock / a, clock };
    if (clock < a + f) return { strike: s, part: 'follow', k: (clock - a) / f, clock };
    const r = Math.max(1e-3, s.endAt - s.contactAt - heroHold(s) - f);
    return { strike: s, part: 'recover', k: Math.min(1, (clock - a - f) / r), clock };
  }
  return null;
}

/**
 * Hitstop left at `now` (seconds): the attacker's (`hero`), the victims' (`foe`, longer), the weight of the hit holding
 * them, and `world` = how long the whole presentation should stay frozen (camera, parallax, weather, particles, the
 * hero's clock): the attacker's hold. Victims keep their flash `foe - world` longer. Everything × motionScale.
 */
export function freezeAt(strikes: readonly Strike[], now: number, motion = 1): { hero: number; foe: number; weight: number; world: number } {
  let hero = 0,
    foe = 0,
    weight = 0;
  for (const s of strikes) {
    const since = now - s.contactAt;
    if (since < 0) continue;
    const h = heroHold(s, motion) - since,
      v = foeHold(s, motion) - since;
    if (v > foe) {
      foe = v;
      weight = s.weight;
    }
    if (h > hero) hero = h;
  }
  return { hero, foe, weight, world: hero };
}

export interface StrikePlanner {
  /** Plan from this frame's sim state (and Run's upcoming fodder contacts, if any). Returns the swings still relevant
   *  (ending within KEEP_S), oldest first. */
  plan(s: StrikeState, now: number, hero: HeroPose, foes: readonly FoePlace[], fodder?: readonly FodderHit[], hews?: readonly Hew[]): PlannedStrike[];
  /** Render time a sim foe dies visually (its swing's contact, or its own clock), undefined if not seen dying. */
  deathAt(foeId: number): number | undefined;
  /** The swing that hits this foe (the newest one), if any. */
  strikeOf(foeId: number): PlannedStrike | undefined;
  reset(): void;
}

export function createStrikePlanner(): StrikePlanner {
  let strikes: Building[] = [];
  let lastFx = -1,
    lastT = -Infinity,
    serial = 0,
    lastFodder = -Infinity;
  let seen = new Map<number, StrikeFoe>();
  /** Foes that left the sim list recently, waiting for their kill fx. */
  let gone: Array<StrikeFoe & { t: number }> = [];
  const deaths = new Map<number, { at: number; strike?: PlannedStrike }>(); // strike: dies at its (final) contact
  const hitBy = new Map<number, PlannedStrike>();

  function reset() {
    strikes = [];
    lastFx = -1;
    lastT = -Infinity;
    serial = 0;
    lastFodder = -Infinity;
    seen = new Map();
    gone = [];
    deaths.clear();
    hitBy.clear();
  }

  /** The vanished foe a kill fx belongs to: same kind, nearest last-seen x. */
  function claimGone(kind: string | undefined, x: number): number | undefined {
    let best = -1,
      d = 0.12;
    for (let i = 0; i < gone.length; i++) {
      const e = gone[i];
      if (kind && e.kind !== kind) continue;
      const dx = Math.abs(e.x - x);
      if (dx < d) {
        d = dx;
        best = i;
      }
    }
    if (best < 0) return undefined;
    return gone.splice(best, 1)[0].id;
  }
  /** A surviving foe hit at `at` (the sim stamps `hit` with the hit time). */
  function claimHit(s: StrikeState, at: number, x: number): number | undefined {
    let id: number | undefined,
      d = 0.15;
    for (const e of s.enemies) {
      if (e.hit !== at || e.ally) continue;
      const dx = Math.abs(e.x - x);
      if (dx < d) {
        d = dx;
        id = e.id;
      }
    }
    return id;
  }

  /** Read one frame's worth of fx (same `at`, id order) into hits. */
  function classify(s: StrikeState, group: readonly StrikeFx[], out: Hit[]) {
    const finisher = group.some((f) => f.kind === 'rip' || f.kind === 'shadow');
    const cut = group.some((f) => f.kind === 'slash');
    let soul: Soul | undefined;
    let sinceSlash: StrikeFx[] = [];
    for (let i = 0; i < group.length; i++) {
      const f = group[i];
      if (f.kind === 'spell') {
        soul = isSoul(f.soul) ? f.soul : undefined;
        if (soul && !finisher) out.push({ at: f.at, weight: f.power >= 5 ? 3 : 2, dead: false, source: 'cast', soul, x: f.x });
        sinceSlash = [];
      } else if (f.kind === 'slash') {
        soul = undefined;
        // A cut with a target (power 2) that killed nothing is a hit on a survivor (armor taking the blow).
        if (f.power >= 2 && !sinceSlash.some((k) => k.x === f.x)) {
          const victim = claimHit(s, f.at, f.x);
          const foe = victim === undefined ? undefined : s.enemies.find((e) => e.id === victim);
          out.push({ at: f.at, weight: foe?.armor || HEAVY_FOES.has(foe?.kind ?? '') ? 2 : 1, dead: false, source: 'blade', victim, foe: foe?.kind, x: f.x });
        }
        sinceSlash = [];
      } else if (f.kind === 'kill') {
        if (finisher || f.order !== undefined) continue;
        const prev = group[i - 1];
        const bled = !!prev && prev.kind === 'break' && !prev.foe && prev.x === f.x;
        // An allied gold hound's bite (a plain kill beside an ally, out of the blade's reach or in a frame the blade
        // never cut): the hound did it, so the hero must not swing at a foe 10+ u away.
        const bitten = !soul && s.enemies.some((e) => e.ally && Math.abs(e.x - f.x) < ALLY_BITE) && (!cut || f.x > BLADE_MAX);
        const victim = claimGone(f.foe, f.x);
        const w = clampW(f.weight || (f.power >= 2 || f.foe === 'brute' ? 2 : 1));
        out.push({ at: f.at, weight: w, dead: true, source: bled || bitten ? 'lone' : soul ? 'soul' : 'blade', soul, foe: f.foe, victim, x: f.x });
        sinceSlash.push(f);
      } else if (f.kind === 'break') {
        // Objective props the hero smashes (cages, mirrors) and shields split open.
        if (f.foe === 'cage' || f.foe === 'mirror') {
          const victim = claimGone(f.foe, f.x);
          out.push({ at: f.at, weight: 2, dead: true, source: 'blade', foe: f.foe, victim, x: f.x });
        } else if (f.foe && f.foe !== 'masonry' && f.weight === 2) {
          let victim: number | undefined;
          let d = 0.15;
          for (const e of s.enemies)
            if (e.kind === f.foe && !e.armor && Math.abs(e.x - f.x) < d) {
              d = Math.abs(e.x - f.x);
              victim = e.id;
            }
          out.push({ at: f.at, weight: 2, dead: false, source: 'blade', foe: f.foe, victim, x: f.x });
        }
      } else if (f.kind === 'boss') out.push({ at: f.at + 1.2, weight: 3, dead: true, source: 'boss', x: f.x });
    }
  }

  // A sim swing may cut into a fodder swing's follow-through (never its hitstop), so fodder never delays a sim victim.
  const earliestStart = (prev: PlannedStrike | undefined, w: W) =>
    prev
      ? Math.max(prev.contactAt + heroHold(prev) + ((prev as Building).fodder ? 0 : FOLLOW[prev.weight]), prev.contactAt + MIN_GAP - ANTICIPATION[w])
      : -Infinity;

  function kindFor(st: Building, hero: HeroPose, foes: readonly FoePlace[]): StrikeKind {
    if (st.boss) return 'execute';
    const air = !hero.grounded || AIR_MOVES.has(hero.move);
    const victims = foes.filter((f) => st.victims.includes(f.id));
    if (air) {
      const below = victims.some((f) => f.y < hero.y - 0.4);
      return hero.move === 'dive' || hero.move === 'plunge' || (hero.vy < -3 && below) ? 'plunge' : 'aerial';
    }
    const ahead = foes.filter((f) => f.reaction !== 'dead' && f.x > hero.x - 0.5 && f.x < hero.x + 3.2).length;
    const n = Math.max(st.victims.length, st.blows);
    if (n >= 4) return 'spin';
    if (n >= 2 || ahead >= 3) return 'sweep';
    if (st.weight >= 3 && !st.cast) return 'execute';
    // A swing right after the last one continues the string and never repeats its kind.
    const i = strikes.indexOf(st);
    const prev = i > 0 ? strikes[i - 1] : strikes[strikes.length - 1] !== st ? strikes[strikes.length - 1] : undefined;
    const repeat = (k: StrikeKind) => !!prev && prev.kind === k && st.startAt - prev.endAt < 1;
    const heavy = st.hitFoes.some((k) => HEAVY_FOES.has(k));
    const far = victims.some((f) => f.x - hero.x > 2.4);
    let k: StrikeKind;
    if (st.cast && st.combo === 0) k = SOUL_KIND[st.cast];
    else if (heavy) k = 'cleave';
    else if (far) k = 'thrust';
    else k = STRING[(st.combo + (st.cast ? 1 : 0)) % STRING.length];
    // Only light foes get launched; heavy ones are chopped.
    if (k === 'uppercut' && st.hitFoes.length && !st.hitFoes.every((f) => LIGHT_FOES.has(f))) k = 'cleave';
    for (let j = 1; repeat(k) && j < STRING.length; j++) k = STRING[(STRING.indexOf(k) + 1) % STRING.length];
    return k;
  }

  function shape(st: Building, hero: HeroPose, foes: readonly FoePlace[]) {
    st.kind = kindFor(st, hero, foes);
    st.reach = REACH[st.kind];
    st.dir = DIR[st.kind];
    st.lunge = LUNGE[st.kind];
    st.endAt = st.contactAt + heroHold(st) + FOLLOW[st.weight] + RECOVER[st.weight];
    // Bigger victims, bigger smears: the boss, then any heavy, then light foes (a pack reads a little bigger).
    const n = Math.max(st.victims.length, st.blows);
    st.size = st.boss ? SIZE.boss : st.hitFoes.some((k) => HEAVY_FOES.has(k) || k === 'cage' || k === 'mirror') ? SIZE.heavy : Math.min(SIZE.heavy, SIZE.light + 0.08 * Math.max(0, n - 1));
    delete st.form;
  }
  /** A fodder or breakable swing: a kick for ground scurriers, a flick for the rest, small smear, short reach. */
  function shapeFodder(st: Building, body: FoePlace | undefined, hero: HeroPose) {
    const air = !hero.grounded || AIR_MOVES.has(hero.move);
    const kick = !air && !!body?.fodder && KICKED.has(body.fodder);
    st.form = kick ? 'kick' : 'flick';
    st.kind = kick ? 'thrust' : body?.fodder === 'crow' ? 'uppercut' : air ? 'aerial' : 'cleave';
    st.reach = kick ? KICK_REACH : FLICK_REACH;
    st.dir = kick ? 0.55 : DIR[st.kind];
    st.lunge = 0;
    st.size = SIZE.fodder;
  }

  function newStrike(h: Hit, w: W, start: number, prev: PlannedStrike | undefined): Building {
    const contact = start + ANTICIPATION[w];
    return {
      id: ++serial,
      kind: 'cleave',
      startAt: start,
      contactAt: contact,
      endAt: contact,
      weight: w,
      victims: [],
      dead: [],
      hits: [],
      combo: prev && start - prev.endAt < CHAIN_S ? prev.combo + 1 : 0,
      reach: 0,
      dir: 0,
      lunge: 0,
      size: SIZE.light,
      hitFoes: [],
      blows: 0,
      cast: h.source === 'cast' ? h.soul : undefined,
      boss: h.source === 'boss',
      ...(h.soul ? { soul: h.soul } : {}),
    };
  }

  function addHit(st: Building, h: Hit) {
    // A sim hit joining a fodder swing that has not started makes it a real swing (shape() drops the form); one
    // joining a kick or flick already under way rides along with it rather than pop the pose mid-wind.
    st.fodder = false;
    st.hits.push(h.at);
    if (h.source !== 'cast') st.blows++;
    if (h.foe) st.hitFoes.push(h.foe);
    if (h.soul && !st.soul) st.soul = h.soul;
    if (h.victim !== undefined) {
      if (!st.victims.includes(h.victim)) st.victims.push(h.victim);
      hitBy.set(h.victim, st);
      if (h.dead) {
        st.dead.push(h.victim);
        deaths.set(h.victim, { at: st.contactAt, strike: st });
      }
    }
  }

  function place(h: Hit, now: number, hero: HeroPose, foes: readonly FoePlace[]) {
    if (h.source === 'lone') {
      // A bleed pops on its own clock; a recent Blood swing claims it as its victim.
      if (h.victim !== undefined) deaths.set(h.victim, { at: h.at + LONE_DEATH });
      return;
    }
    const last = strikes[strikes.length - 1] as Building | undefined;
    // 1) Join a swing whose contact is still ahead (rapid hits batch into one swing).
    if (last && last.contactAt >= h.at && last.contactAt - h.at <= BUFFER && !(h.source === 'boss') && !last.boss) {
      const before = last.startAt >= h.at;
      addHit(last, h);
      if (before) {
        // Not started yet: it may grow heavier (a longer wind-up) if that still starts after this hit.
        const n = Math.max(last.victims.length, last.blows);
        const want = clampW(Math.max(last.weight, h.weight) + (n >= 3 && last.weight < 3 ? 1 : 0));
        const prev = strikes[strikes.length - 2];
        if (want > last.weight) {
          // Either wind up earlier (same contact) or, if it has not started, hold the contact back (same start).
          const start = last.contactAt - ANTICIPATION[want];
          const later = last.startAt + ANTICIPATION[want];
          if (start >= h.at && start >= earliestStart(prev, want)) {
            last.weight = want;
            last.startAt = start;
          } else if (later - Math.min(...last.hits) <= BUFFER) {
            last.weight = want;
            last.contactAt = later;
          }
        }
        if (h.source === 'cast' && !last.cast && last.blows <= 1) last.cast = h.soul;
        shape(last, hero, foes);
      }
      return;
    }
    // 2) A new swing as soon as the last one's follow-through allows, as heavy as the buffer permits.
    const prev = last;
    for (let w = h.weight; w >= 1; w--) {
      const ww = w as W;
      const start = Math.max(h.at, earliestStart(prev, ww));
      if (h.source === 'cast' && h.victim === undefined && start - h.at > CAST_SLACK) return; // busy: the soul flies alone
      if (start + ANTICIPATION[ww] - h.at > BUFFER && ww > 1) continue;
      if (start + ANTICIPATION[ww] - h.at > BUFFER) break;
      // The boss's death blow lands on its own beat (the sim's crack-up), wound up in advance.
      const st = newStrike(h, ww, h.source === 'boss' ? h.at - ANTICIPATION[ww] : start, prev);
      addHit(st, h);
      shape(st, hero, foes);
      strikes.push(st);
      return;
    }
    // 3) Too busy to swing in time: the victim dies on its own clock (struck by the follow-through's spill).
    if (h.victim !== undefined && h.dead) deaths.set(h.victim, { at: h.at + LONE_DEATH });
  }

  /**
   * Light swings on fodder: a weight-1 swing whose contact is Run's contact, committed FODDER_COMMIT before it, with a
   * full wind-up, after the last swing's follow-through, at most one per FODDER_GAP. A sim hit that arrives before its
   * contact joins it (place, step 1), so fodder never delays a sim victim. Contacts it skips are trampled.
   */
  function planFodder(now: number, hero: HeroPose, foes: readonly FoePlace[], contacts: readonly FodderHit[]) {
    const W1: W = 1;
    for (const c of contacts) {
      if (c.at - now > FODDER_COMMIT) break;
      const start = c.at - ANTICIPATION[W1];
      if (start < now - 1 / 60 || hitBy.has(c.id) || deaths.has(c.id) || c.at - lastFodder < FODDER_GAP) continue;
      const last = strikes[strikes.length - 1] as Building | undefined;
      if (last && (last.contactAt > c.at - MIN_GAP || start < earliestStart(last, W1))) continue;
      const st = newStrike({ at: c.at, weight: W1, dead: true, source: 'blade', x: 0 }, W1, start, last);
      st.fodder = true;
      st.blows = 1;
      st.victims.push(c.id);
      st.dead.push(c.id);
      hitBy.set(c.id, st);
      deaths.set(c.id, { at: st.contactAt, strike: st });
      shape(st, hero, foes);
      shapeFodder(st, foes.find((f) => f.id === c.id), hero);
      strikes.push(st);
      lastFodder = c.at;
    }
  }

  function plan(s: StrikeState, now: number, hero: HeroPose, foes: readonly FoePlace[], fodder?: readonly FodderHit[], hews?: readonly Hew[]): PlannedStrike[] {
    if (s.t < lastT - 1e-6 || (s.fx.length && s.fx[s.fx.length - 1].id < lastFx)) reset();
    lastT = s.t;
    // Foes that left the list since the last frame wait (briefly) for their kill fx.
    const cur = new Map<number, StrikeFoe>();
    // A foe killed after the sim's own cull (soul strikes) stays listed with hp <= 0 for a frame: it is gone already.
    for (const e of s.enemies) if (e.hp === undefined || e.hp > 0) cur.set(e.id, e);
    for (const [id, e] of seen) if (!cur.has(id) && !e.ally) gone.push({ id, kind: e.kind, x: e.x, t: s.t });
    seen = new Map([...cur].map(([id, e]) => [id, { id, kind: e.kind, x: e.x, hit: e.hit, armor: e.armor, ally: e.ally }]));
    gone = gone.filter((g) => s.t - g.t < 0.6);
    // New fx, one sim frame (same `at`) at a time.
    const fresh = s.fx.filter((f) => f.id > lastFx);
    if (fresh.length) {
      lastFx = fresh[fresh.length - 1].id;
      const hits: Hit[] = [];
      for (let i = 0; i < fresh.length; ) {
        let j = i;
        while (j < fresh.length && fresh[j].at === fresh[i].at) j++;
        classify(s, fresh.slice(i, j), hits);
        i = j;
      }
      hits.sort((a, b) => a.at - b.at);
      for (const h of hits) place(h, now, hero, foes);
    }
    if (hews) for (const h of hews) place({ at: h.at, weight: h.weight, dead: h.dead, source: 'blade', foe: 'brute', victim: h.foe, x: 0 }, now, hero, foes);
    if (fodder?.length) planFodder(now, hero, foes, fodder);
    // Forget what ended long ago.
    if (strikes.length && strikes[0].endAt < s.t - KEEP_S) strikes = strikes.filter((st) => st.endAt >= s.t - KEEP_S);
    for (const [id, d] of deaths) if (d.at < s.t - KEEP_S) deaths.delete(id);
    for (const [id, st] of hitBy) if (st.endAt < s.t - KEEP_S) hitBy.delete(id);
    return strikes;
  }

  return {
    plan,
    deathAt: (id) => {
      const d = deaths.get(id);
      return d ? (d.strike?.contactAt ?? d.at) : undefined;
    },
    strikeOf: (id) => hitBy.get(id),
    reset,
  };
}

// The default planner behind `planStrikes`/`deathAt` (one run on screen at a time; it resets when the clock rewinds).
const shared = createStrikePlanner();
let lastPlan: readonly PlannedStrike[] = [];

/** This frame's swings from the sim state (see createStrikePlanner). Call once per render frame. */
export function planStrikes(s: StrikeState, now: number, hero: HeroPose, foes: readonly FoePlace[], hews?: readonly Hew[]): PlannedStrike[] {
  const out = shared.plan(s, now, hero, foes, fodderContacts(), hews);
  lastPlan = out;
  return out;
}
/** Render time a sim foe dies visually (key death reactions on it), from the last `planStrikes` call. */
export function deathAt(foeId: number): number | undefined {
  return shared.deathAt(foeId);
}
/** The newest swing that hits this foe, from the last `planStrikes` call. */
export function strikeOf(foeId: number): PlannedStrike | undefined {
  return shared.strikeOf(foeId);
}
/** The swings from the last `planStrikes` call. */
export function plannedStrikes(): readonly PlannedStrike[] {
  return lastPlan;
}
