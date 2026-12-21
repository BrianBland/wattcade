import type { GameContext } from '../../../contracts';
import type { Hand, Mod } from './build';
import { climbs } from './course';
import { formHits, readForms } from './forms';
import { createObjective, objectiveSpecs, type CueView, type Machine, type ObjectiveEvent } from './setpieces';
import type { Effect, Enemy, FxKind, KillEvent, Kind, Objective, Pace, Rune, SetPieceId, Soul, Stage, Strike } from './types';

// Enemies, spawning, damage, threat, the kill chain and set-piece objectives (audit W1-C).
// One frame runs tick (move, spawn, threat, objective) → blade (cuts) → apply (strikes).
// Nothing here touches the trainer: kills, knockbacks and objectives never change the load.

type Roster = {
  mix: readonly Kind[];
  /** Spawn interval multiplier on `spawnS` (stage time, never travel). */
  every?: number;
  /** An objective prop or hazard on its own clock. */
  prop?: { kind: Kind; everyS: number };
  /** Monks here carry shields (the procession's shield monks). */
  shields?: boolean;
  fragile?: boolean;
  /** The twin in the mirror hall cuts a second lane. */
  twin?: boolean;
};
/** Rosters per set piece. Pieces without a row borrow the bell yard. */
const rosters: Partial<Record<SetPieceId, Roster>> = {
  bellyard: { mix: ['monk', 'monk', 'hound'], every: 1.3 },
  rooftops: { mix: ['monk', 'wraith', 'knight'], fragile: true },
  kennel: { mix: ['hound', 'hound', 'knight'], prop: { kind: 'cage', everyS: 8 } },
  market: { mix: ['brute', 'monk'], every: 1.6 },
  procession: { mix: ['monk', 'monk', 'knight', 'hound'], shields: true },
  ferry: { mix: ['wraith', 'monk'], every: 1.6 },
  mirror: { mix: ['hound', 'wraith', 'knight'], prop: { kind: 'mirror', everyS: 6 }, twin: true },
  foundry: { mix: ['brute', 'knight', 'monk'] },
  censer: { mix: ['monk', 'wraith'], every: 1.3 },
  organ: { mix: ['monk', 'wraith', 'brute'] },
  counterweight: { mix: ['knight', 'hound', 'monk'] },
  choir: { mix: ['wraith', 'monk', 'knight'] },
  elite: { mix: ['knight', 'brute'] },
  archbishop: { mix: ['knight', 'wraith'] },
  nave: { mix: ['hound', 'brute'], prop: { kind: 'masonry', everyS: 6 } },
  escape: { mix: ['hound', 'monk', 'wraith'], every: 1.6 },
};
/** The soul that cuts through each armored kind. */
const weakness: Partial<Record<Kind, Soul>> = { knight: 'Siren', brute: 'Blood', monk: 'Volt' };
/** Objective props and hazards: no blade or soul hurts them. */
const props: readonly Kind[] = ['cage', 'mirror', 'masonry'];
/** Recovery paces never field armor: easy stages ask nothing of the legs. */
const restful: readonly Pace[] = ['easy', 'float', 'vo2off'];
/** Paces that scroll faster or slower (visual travel only). */
const rushing: readonly string[] = ['push', 'spin', 'sprint', 'vo2on'];
const resting: readonly string[] = ['easy', 'float', 'vo2off'];
const HERO_X = 0.09;
/** The ride's own forgiveness: on cue, or inside its settle grace after a segment change. */
const graced = (cue: CueView) => cue.on || (cue.settling && cue.moving);

/** The cue fields combat reads: the ride's own judgment, plus its kind for scroll speed. */
export type CombatCue = CueView & { kind: string; push?: boolean };
export type CombatHost = {
  now(): number;
  stage(): Stage;
  cue(): CombatCue;
  id(): number;
  effect(kind: FxKind, x: number, power?: number, soul?: Soul, foe?: Kind, extra?: Partial<Pick<Effect, 'weight' | 'order' | 'rune'>>): void;
  score(n: number): void;
  say(message: string, s?: number): void;
  emit(type: string, data?: Record<string, string | number | boolean>): void;
  /** A won objective pays tithes. game.ts wires this to the build engine (W1-B owns tithes). */
  tithe?(n: number, piece: SetPieceId): void;
  /** Extra chain links from the build (Censer Chain). */
  chainBonus?(): number;
  /** A foe's attack landed on the hero (stakes: health). */
  landed?(e: Enemy): void;
  /** Off cue, would a blow hurt now (`hit`), barge past him just after a hit (`gap`), or be blocked (`safe`: recovery,
   *  settling, standstill, respawn grace)? Stakes' fairness gates. */
  exposure?(): 'hit' | 'gap' | 'safe';
  /** Damage a foe took, overkill included (stakes: the district's blind caps each hit). */
  dealt?(n: number, by: By): void;
  /** Can the War Temple fall to the final chase's blow? Rides with blinds say no: there its fate is the ending
   *  (sim/stakes.ts), decided when its district ends. Absent = yes (the 12-minute cathedral). */
  mortal?(): boolean;
  /** v8 retires per-kind armour weaknesses: every soul strike breaks armour. Absent = no. */
  anyPierce?(): boolean;
  /** v8: foes draw from their own stream, so a press (a wheel draw) never changes the next enemy. Absent = ctx.rng. */
  rng?: () => number;
};
export type Frame = { hand: Hand; slots: readonly Rune[]; mods: readonly Mod[]; burning: boolean; qualified: boolean };
type Victim = { id: number; kind: Kind; x: number };
type By = KillEvent['by'];

export function createCombat(ctx: GameContext, host: CombatHost) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const rand = host.rng ?? ctx.rng;
  const bossS = num('bossHoldS', 79, 45, 98, 1);
  const speed = num('screensPerRev', 0.29, 0.15, 0.5, 0.01);
  const spawnS = num('spawnS', 1.15, 0.5, 3, 0.05, 'Seconds of stage time between foes');
  const maxFoes = num('maxFoes', 16, 6, 24, 1);
  const cutDamage = num('cutDamage', 3, 1, 8, 0.5);
  const offCue = num('offCueCutPower', 0.35, 0, 1, 0.05, 'Off-cue cuts deal this share and never break armor');
  const knockCooldown = num('knockCooldownS', 3, 1, 8, 0.25);
  const knockPush = num('knockPushX', 0.1, 0, 0.3, 0.01, 'Screens the hero is thrown back');
  const chainCap = num('chainCap', 24, 6, 40, 1);
  const ripDamage = num('ripDamage', 50, 10, 100, 5);
  const settle = num('settleS', 2.5, 1, 4, 0.1); // the ride's grace (same key as ride.ts)
  const fill = num('objectiveFill', 0.7, 0.4, 0.9, 0.05, 'Most of the eligible time one objective may ask for');
  const tithes = num('objectiveTithes', 3, 0, 10, 1);
  const prize = num('objectiveScore', 500, 0, 2000, 50);
  const allyDamage = num('allyDamage', 6, 1, 12, 1),
    allySpeed = num('allySpeed', 0.55, 0.2, 1.2, 0.05);
  const pipeDamage = num('pipeDamage', 8, 1, 20, 1);
  const comboCap = num('comboCap', 20, 5, 60, 1);
  const stunS = num('stunS', 0.6, 0.2, 1.5, 0.05, 'A stun strike holds foes this long');
  const maxAllies = num('maxAllies', 3, 0, 6, 1);
  const stagger = num('staggerX', 0.04, 0, 0.1, 0.005, 'On-cue cuts shove an armored foe back');
  const forms = readForms(num); // v4 strike shapes (sim/forms.ts, Souls)
  const clangGap = num('clangGapS', 0.2, 0, 1, 0.05, 'Fewest seconds between two clangs off armor');
  const attackX = num('foeAttackX', 0.2, 0.1, 0.4, 0.01, 'Screens from the hero where a foe starts its wind-up'),
    windupS = num('foeWindupS', 0.5, 0.2, 1.2, 0.05, "Seconds from a foe's wind-up to its blow"),
    attackGap = num('foeAttackGapS', 0.9, 0.2, 3, 0.05, 'Seconds a foe waits to wind up again after a blocked attack'),
    parryPush = num('parryPushX', 0.05, 0, 0.2, 0.01, 'Screens a blocked or dodged foe is thrown back');
  /** Foes close on the hero to here and hold while they attack (screens past HERO_X). */
  const HOLD = 0.03;
  const unitS = Object.fromEntries(
    Object.entries(objectiveSpecs).map(([piece, spec]) => [piece, num(piece + 'UnitS', spec.unitS, 2, 30, 0.5)]),
  ) as Partial<Record<SetPieceId, () => number>>;

  let enemies: Enemy[] = [];
  let threaded: Victim[] = [];
  let travel = 0,
    velocity = 0,
    spawnClock = 0,
    propClock = 0,
    kills = 0,
    knocks = 0,
    escaped = 0,
    blocks = 0,
    combo = 0,
    knocked = -1,
    armor = 1,
    bossWork = 0,
    dead = false,
    clangAt = -Infinity,
    won = 0,
    set = 0;
  let current: Stage | null = null;
  let machine: Machine | null = null;
  // Elites (sim/boss.ts) fight on their own; only the Archbishop uses combat's armor and death.
  const boss = () => !dead && host.stage().boss === 'archbishop';
  const hostile = (e: Enemy) => !e.ally && e.hp > 0;
  const isProp = (e: Enemy) => props.includes(e.kind);
  const cap = () => chainCap() + Math.max(0, host.chainBonus?.() ?? 0);
  /** Stunned foe ids → sim time the stun ends (strike tag `stun`). */
  const stunned = new Map<number, number>();

  function enterStage(stage: Stage) {
    if (machine) resolve(machine.close());
    current = stage;
    // Boss stages keep the boss's own meters (armor, wounds, the final push) as their objective
    // until W2-A turns them into phases; the `archbishop`/`elite` specs are ready for that.
    const spec = stage.boss ? undefined : objectiveSpecs[stage.piece];
    machine = spec ? createObjective(stage.piece, stage, spec, unitS[stage.piece]!(), fill(), settle()) : null;
    if (machine) set++;
    spawnClock = 1.2;
    propClock = 2.5;
  }

  /** Damage one foe. Armor turns away blades off cue and souls that don't match, and so does a foe's guard while it
   *  winds up (v5b: off cue its blow comes through). */
  function hurt(e: Enemy, n: number, by: By = 'blade', pierce = false): KillEvent | null {
    if (!hostile(e) || isProp(e) || n <= 0) return null;
    if ((e.armor || e.atk) && !pierce) return null;
    const armored = e.armor;
    host.dealt?.(n, by);
    e.hp -= n;
    e.hit = host.now();
    if (e.hp > 0) return null;
    kills++;
    combo++;
    const bonus = 1 + Math.min(combo, comboCap()) / comboCap();
    host.score(Math.round((armored ? 35 : 10) * bonus));
    const thread = by !== 'rip' && threaded.length < cap() && host.cue().on && (climbs(host.stage()) || !!e.threaded);
    if (thread) threaded.push({ id: e.id, kind: e.kind, x: e.x });
    host.effect('kill', e.x, armored ? 2 : 1, undefined, e.kind, { weight: armored ? 2 : 1 });
    return { id: e.id, kind: e.kind, x: e.x, armored, by, threaded: thread };
  }
  const soulPierces = (e: Enemy, s: Strike) =>
    s.tags.includes('armor') || s.source === 'sacrifice' || s.source === 'trial' || weakness[e.kind] === s.soul || !!host.anyPierce?.();

  /** Soul strikes take their form's shape (sim/forms.ts): Maw bites close, Blood wounds a line, Volt arcs, Siren rings. */
  function apply(strikes: readonly Strike[]): KillEvent[] {
    const out: KillEvent[] = [];
    for (const s of strikes) {
      const power = s.power * (s.scale ?? 1);
      if (power > 0) host.effect('spell', 0.21, power, s.soul, undefined, s.form && s.form !== s.soul ? { rune: s.form } : undefined);
      // Tags: `wide` widens the form, `bleed` opens a wound, `stun` holds foes, `ally` raises a thrall (or frees a hound).
      const tag = (t: Strike['tags'][number]) => s.tags.includes(t);
      const foes = enemies.filter((e) => hostile(e) && !isProp(e));
      for (const h of formHits({ ...s, power }, foes, HERO_X, forms())) {
        const e = h.e;
        const pierce = soulPierces(e, s);
        const open = !e.armor || pierce;
        if (h.dmg > 0) {
          const k = hurt(e, h.dmg, s.soul, pierce);
          if (k) out.push(k);
          else if ((h.bleed || tag('bleed')) && open && !e.bleed) e.bleed = host.now() + 0.35;
        } else if (h.bleed && open) e.bleed = host.now() + 0.35;
        if (e.hp > 0 && (h.stun || tag('stun'))) stunned.set(e.id, host.now() + stunS());
        if (e.hp > 0 && h.push && open) e.x += h.push;
      }
      if (tag('ally') && enemies.filter((e) => e.ally && e.hp > 0).length < maxAllies()) {
        enemies.push({ id: host.id(), x: 0.12, hp: 2, armor: false, hit: -1, bleed: 0, kind: s.thrall ?? 'hound', ally: true });
        if (s.thrall) host.effect('thrall', 0.12, 1, 'Maw', s.thrall);
      }
      if (boss()) armor = Math.max(0, armor - 0.011 * power);
      host.score(Math.round(power * 15));
    }
    return out;
  }

  function spawn(stage: Stage, pace: Pace) {
    const roster = rosters[stage.piece] ?? rosters.bellyard!;
    const kind = roster.mix[Math.floor(rand() * roster.mix.length)];
    const shield = !restful.includes(pace) && (kind === 'knight' || kind === 'brute' || (kind === 'monk' && !!roster.shields));
    const hp = shield ? 5 : roster.fragile ? 1 : 2;
    enemies.push({ id: host.id(), x: boss() ? 0.7 : 1.045, hp, armor: shield, hit: -1, bleed: 0, kind });
  }
  function spawnProp(kind: Kind) {
    // Masonry crashes down mid-screen; cages and mirrors roll in from the right.
    const x = kind === 'masonry' ? 0.78 + rand() * 0.15 : 1.045;
    enemies.push({ id: host.id(), x, hp: 1, armor: true, hit: -1, bleed: 0, kind });
  }

  /** The hero is thrown back: the ground ahead opens up and the combo resets. */
  function knock(t: number, by: Kind) {
    knocked = t;
    knocks++;
    combo = 0;
    for (const e of enemies) if (!e.ally) e.x += knockPush();
    host.effect('knock', HERO_X + 0.03, 2, undefined, by, { weight: 2 });
    host.emit('knock', { foe: by });
  }

  /** A unit of the objective acts on the world. */
  function act(ev: ObjectiveEvent, stage: Stage, f: Frame | null) {
    const front = (kind: Kind, pred: (e: Enemy) => boolean = () => true) =>
      enemies.filter((e) => hostile(e) && e.kind === kind && pred(e)).sort((a, b) => a.x - b.x)[0];
    if (ev.type === 'unit') {
      const last = machine && ev.index + 1 >= machine.units;
      let x = 0.5;
      if (ev.link === 'shield') {
        const monk = front('monk', (e) => e.armor) ?? front('knight', (e) => e.armor);
        if (monk) {
          monk.armor = false;
          monk.hp = 2;
          monk.threaded = true; // open monks join the chain
          x = monk.x;
          host.effect('break', x, 2, 'Volt', monk.kind, { weight: 2 });
        }
      } else if (ev.link === 'cage' || ev.link === 'mirror') {
        const prop = front(ev.link);
        if (prop) {
          x = prop.x;
          prop.hp = 0;
          host.effect('break', x, 2, undefined, prop.kind, { weight: 2 });
        }
        if (ev.link === 'cage') {
          const pack = f && f.hand.lead === 'Maw' && f.hand.count >= 2 ? 3 : 2;
          for (let i = 0; i < pack; i++)
            enemies.push({ id: host.id(), x: Math.min(x, 0.6) - i * 0.04, hp: 2, armor: false, hit: -1, bleed: 0, kind: 'hound', ally: true });
        }
      }
      host.effect('objective', x, ev.index + 1, undefined, undefined, { weight: last ? 3 : 1 });
    } else if (ev.type === 'fire') {
      host.effect('objective', 0.6, ev.index + 1, 'Blood', undefined, { weight: 2 });
      for (const e of enemies) hurt(e, pipeDamage(), 'Blood', true);
    } else if (ev.type === 'slip') host.effect('break', 0.3, 1, undefined, undefined, { weight: 1 });
    else if (ev.type === 'won') {
      won++;
      host.score(prize());
      host.tithe?.(tithes(), stage.piece);
      host.say(objectiveSpecs[stage.piece]!.verb + ' • done', 2.2);
      host.emit('objective', { piece: stage.piece, won: true });
    } else if (ev.type === 'missed') host.emit('objective', { piece: stage.piece, won: false });
  }
  function resolve(events: readonly ObjectiveEvent[], f: Frame | null = null) {
    if (current) for (const ev of events) act(ev, current, f);
  }

  /** Move, spawn on stage time, bleed, threat and objective progress. */
  function tick(dt: number, turns: number, cue: CombatCue, stage: Stage, sec: number, f: Frame | null = null): KillEvent[] {
    if (stage !== current) enterStage(stage);
    const out: KillEvent[] = [];
    const t = host.now();
    const seg = stage.segments.find((s) => sec + 1e-6 >= s.at && sec < s.at + s.len - 1e-6) ?? stage.segments[0];
    const advance = turns * speed() * (rushing.includes(cue.kind) || cue.push ? 1.28 : resting.includes(cue.kind) ? 0.83 : 1);
    travel += advance;
    velocity = dt > 0 ? advance / dt : 0;
    // Foes arrive by stage time while the rider moves: spinning faster doesn't farm.
    if (cue.moving) {
      const roster = rosters[stage.piece] ?? rosters.bellyard!;
      spawnClock -= dt;
      if (spawnClock <= 0) {
        if (enemies.filter(hostile).length < maxFoes()) spawn(stage, seg.pace);
        spawnClock = spawnS() * (roster.every ?? 1) * (0.85 + rand() * 0.3);
      }
      if (roster.prop) {
        propClock -= dt;
        if (propClock <= 0) {
          spawnProp(roster.prop.kind);
          propClock = roster.prop.everyS;
        }
      }
    }
    for (const e of enemies) {
      if (e.ally) {
        e.x += allySpeed() * dt;
        const foe = enemies.find((o) => hostile(o) && !isProp(o) && Math.abs(o.x - e.x) < 0.04);
        if (foe) {
          const k = hurt(foe, allyDamage(), 'Maw', true);
          if (k) out.push(k);
          e.hp--;
        }
        if (e.x > 1.05) e.hp = 0;
        continue;
      }
      const held = stunned.get(e.id);
      if (held !== undefined && t >= held) stunned.delete(e.id);
      // A stunned foe freezes: it stops closing on the hero until the stun ends.
      if (held === undefined || t >= held) e.x -= advance * (e.kind === 'hound' ? 1.18 : 1);
      if (e.bleed && t >= e.bleed && e.hp > 0) {
        e.bleed = 0;
        host.effect('break', e.x);
        const k = hurt(e, 10, 'Blood', true);
        if (k) out.push(k);
      }
    }
    // Threat (v5b): a foe that closes to `attackX` winds up (`atk`), holding just short of him, and its blow resolves at
    // `hit`. On cue (or settling, recovering, standing still) he blocks an armoured blow or sidesteps a lunge and throws
    // the foe back; off cue it lands (health through stakes, a knock) and the foe barges past (within `hurtGapS` of the
    // last hit it only barges past). Props roll past; falling
    // masonry is vaulted on cue and knocks him off it (no health: it has no wind-up).
    for (const e of enemies) {
      if (!hostile(e)) continue;
      if (isProp(e)) {
        if (e.x >= HERO_X) continue;
        e.hp = 0;
        if (e.kind === 'cage' || e.kind === 'mirror') continue;
        if (graced(cue)) host.effect('break', HERO_X + 0.02, 1, undefined, 'masonry', { weight: 1 });
        else if (cue.moving && t - knocked >= knockCooldown()) knock(t, e.kind);
        continue;
      }
      const held = stunned.has(e.id);
      if (e.atk && held) e.atk = undefined;
      if (!e.atk && !held && cue.moving && e.x < attackX() && t >= (e.rest ?? -Infinity)) e.atk = { at: t, hit: t + windupS() };
      e.x = Math.max(e.x, HERO_X + HOLD);
      if (!e.atk || t + 1e-9 < e.atk.hit) continue;
      e.atk = undefined;
      const exposure = graced(cue) ? 'safe' : (host.exposure?.() ?? 'hit');
      if (exposure === 'safe') {
        const block = e.armor || e.kind === 'brute' || e.kind === 'knight';
        host.effect(block ? 'block' : 'dodge', e.x, 1, undefined, e.kind, { weight: block ? 1 : 0 });
        blocks++;
        e.rest = t + attackGap();
        e.x += parryPush();
        continue;
      }
      // Off cue it gets through: just after a hit it shoulders past him; otherwise the blow lands.
      e.hp = 0;
      escaped++;
      if (exposure === 'gap') continue;
      host.landed?.(e);
      if (t - knocked >= knockCooldown()) knock(t, e.kind);
    }
    if (machine) resolve(machine.tick(dt, sec, cue), f);
    return out;
  }

  /** Crank-driven cuts. Off cue they lose most of their bite and never break armor. */
  function blade(cuts: number, cue: CombatCue, f: Frame): KillEvent[] {
    const out: KillEvent[] = [];
    if (cuts <= 0) return out;
    const stage = host.stage();
    const roster = rosters[stage.piece] ?? rosters.bellyard!;
    const sharp = graced(cue);
    const pierce = sharp || f.burning;
    const power = pierce ? 1 : offCue();
    const reach = f.burning ? 0.72 : sharp ? 0.44 : 0.34;
    const push = (k: KillEvent | null) => k && out.push(k);
    for (let c = 0; c < cuts; c++) {
      let target: Enemy | undefined;
      for (const e of enemies) if (e.x < reach && hostile(e) && !isProp(e) && (!target || e.x < target.x)) target = e;
      if (target) {
        // Off cue the blade glances off armor or a guard: a clang the renderer sparks (option C).
        if ((target.armor || target.atk) && !pierce && host.now() - clangAt >= clangGap()) {
          clangAt = host.now();
          host.effect('clang', target.x, 1, undefined, target.kind, { weight: 0 });
        }
        push(hurt(target, cutDamage() * power, 'blade', pierce));
        if (target.hp > 0 && target.armor && pierce) target.x += stagger();
      }
      for (const e of enemies) {
        if (roster.twin && e.x > 0.55 && e.x < 0.79) push(hurt(e, 2 * power, 'blade', pierce));
        if (f.burning || (f.hand.count >= 3 && e.x < reach + 0.12)) push(hurt(e, f.burning ? 8 : power, 'blade', pierce));
      }
      if (f.mods.includes('Spawn') && f.slots.filter((x) => x === 'Maw').length >= 2 && target)
        out.push(...apply([{ soul: 'Maw', power: 1, tags: [], source: 'card' }]));
      host.effect('slash', target?.x ?? 0.34, target ? 2 : 1);
      if (boss() && cue.on) armor = Math.max(0, armor - 0.002);
    }
    return out;
  }

  function bossFrame(dt: number, cue: CombatCue, f: Frame) {
    if (!boss() || !cue.on) return;
    bossWork += dt;
    // Only the final chase's surge can land the killing blow.
    if (bossWork >= bossS() && armor <= 0 && f.qualified && (host.mortal?.() ?? true)) {
      dead = true;
      host.score(2000);
      host.effect('boss', 0.81, 6, undefined, undefined, { weight: 3 });
      host.say('War Temple slain', 3);
      host.emit('boss');
    }
  }

  /** One combat frame in the original order: tick, blade, then the boss clock. */
  function step(dt: number, turns: number, cuts: number, f: Frame): KillEvent[] {
    const cue = host.cue(),
      stage = host.stage();
    const sec = Math.max(0, host.now() - stage.start);
    const out = tick(dt, turns, cue, stage, sec, f);
    out.push(...blade(cuts, cue, f));
    enemies = enemies.filter((e) => e.hp > 0);
    for (const id of stunned.keys()) if (!enemies.some((e) => e.id === id)) stunned.delete(id);
    bossFrame(dt, cue, f);
    return out;
  }

  function hurtAll(n: number, by: By = 'sacrifice'): KillEvent[] {
    const out: KillEvent[] = [];
    for (const e of enemies) {
      const k = hurt(e, n, by, true);
      if (k) out.push(k);
    }
    // Masonry crumbles under a finisher. Cages and mirrors are objective props and stay.
    for (const e of enemies) if (e.kind === 'masonry') e.hp = 0;
    return out;
  }

  /** Cash out the chain: threaded victims detonate in order, then the blast hits the screen. */
  function release(): { order: readonly number[]; kills: KillEvent[] } {
    const victims = threaded;
    threaded = [];
    victims.forEach((v, i) =>
      host.effect('detonate', v.x, i + 1, 'Blood', v.kind, { weight: i === victims.length - 1 ? 3 : 1, order: i }),
    );
    return { order: victims.map((v) => v.id), kills: hurtAll(ripDamage(), 'rip') };
  }

  return {
    enterStage,
    tick,
    blade,
    apply,
    release,
    step,
    hurt,
    /** One soul blast (today's pulse path). W1-B's strikes go through `apply`. */
    blast(soul: Soul, power: number) {
      return apply([{ soul, power, tags: [], source: 'pulse' }]);
    },
    boss,
    /** Damage everything on screen (sacrifice). */
    hurtAll,
    breakArmor(n: number) {
      if (boss()) armor = Math.max(0, armor - n);
    },
    resetChain() {
      threaded = [];
    },
    /** The chain's current cap (chainCap plus Censer Chain's links). */
    get chainCap() {
      return cap();
    },
    get enemies(): readonly Enemy[] {
      return enemies;
    },
    get objective(): Objective | null {
      return machine ? machine.view() : null;
    },
    get travel() {
      return travel;
    },
    get velocity() {
      return velocity;
    },
    get chain() {
      return threaded.length;
    },
    get combo() {
      return combo;
    },
    get knocked() {
      return knocked;
    },
    get knocks() {
      return knocks;
    },
    get escaped() {
      return escaped;
    },
    /** Attacks blocked or dodged on cue. */
    get blocks() {
      return blocks;
    },
    get kills() {
      return kills;
    },
    /** Objectives won, and set pieces that asked for one. */
    get objectives() {
      return { won, set };
    },
    /** Totals for a live checkpoint: the current stage is re-entered (and re-counted) on resume. */
    totals: () => ({ objectives: won - (machine?.state === 'won' ? 1 : 0), setPieces: set - (machine ? 1 : 0), knocks }),
    carry(c: { objectives?: number; setPieces?: number; knocks?: number }) {
      won += c.objectives ?? 0;
      set += c.setPieces ?? 0;
      knocks += c.knocks ?? 0;
    },
    get armor() {
      return armor;
    },
    get dead() {
      return dead;
    },
    bossHp: () => (dead ? 0 : Math.max(0, 1 - bossWork / bossS())),
  };
}
