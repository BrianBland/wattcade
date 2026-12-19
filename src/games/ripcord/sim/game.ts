import type { GameContext, GameSim, ControlHint, CoachCue } from '../../../contracts';
import { ride } from './ride';
import { trials } from './trial';
import { archbishop, buildCourse, surgeOf } from './course';
import { readTiming } from './archetypes';
import { createCombat } from './combat';
import { createBoss, type BossEvent } from './boss';
import { createAutopilot, isAutopilot, trialHooks } from './autopilot';
import { makeRng } from '../../../core/rng';
import { createBuild, finishers, sockets, souls, type Mod } from './build';
import { draftKind } from './offers';
import { cardDef } from './cards';
import type { Effect, FxKind, KillEvent, Kind, Offer, Soul, StageView, Strike } from './types';
import type { OathId } from './meta';

// Integration-owned orchestrator: the clock, input, hand and prizes. Content lives in course.ts,
// enemies in combat.ts, souls and mutations in build.ts. Wave packages change their modules and
// send call-site patches through NOTES.
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;
/** Ride options from the lobby (sim/lobby.ts) or simOpts. 12 minutes, no oath and no onboarding by default. */
export type RideOpts = {
  seed?: number;
  minutes?: 12 | 20 | 32 | 45;
  oath?: OathId;
  firstRide?: boolean;
  unlocks?: readonly string[];
  scars?: readonly string[];
  resume?: Checkpoint;
};
/** Plain data at a district boundary (live updates). The resumed ride rebuilds the course from `courseSeed`;
 *  enemies on screen, the chain and the trainer's level are not carried (they rebuild within seconds). */
export type Checkpoint = {
  v: 1;
  courseSeed: number;
  t: number;
  rev: number;
  serial: number;
  slots: Soul[];
  /** Legacy mutation names (a checkpoint without `build` restores these as cards). */
  mods: Mod[];
  history: Soul[];
  /** The build engine's save (cards, deck edits, tithes, a waiting seal). */
  build?: unknown;
  captures: Soul[];
  seal: Soul;
  prey: Soul;
  nums: Record<(typeof counters)[number], number> & { objectives?: number; setPieces?: number; knocks?: number };
  flags: { rare: boolean; tripled: boolean; dead: boolean };
};
/** Juice weight per effect (render/juice.ts): 1 tick, 2 heavy (brute/armored kills, big spells, knock), 3 huge (big rips, the sacrifice, a boss kill). */
export const weightFor = (kind: FxKind, power: number, foe?: Kind): Effect['weight'] =>
  kind === 'kill'
    ? power >= 2 || foe === 'brute' ? 2 : 1
    : kind === 'rip'
      ? power >= 10 ? 3 : 2
      : kind === 'spell'
        ? power >= 5 ? 2 : 0
        : kind === 'shadow' || kind === 'boss' || kind === 'elite'
          ? 3
          : kind === 'knock'
            ? 2
            : kind === 'break' || kind === 'detonate'
              ? 1
              : 0;
const counters = [
  'reserves', 'fill', 'shadow', 'drafts', 'score', 'rolls', 'surges', 'casts', 'rips', 'onS',
  'powers', 'quads', 'stolen', 'earned', 'kills',
] as const;

export function createSim(ctx: GameContext, opts?: RideOpts) {
  const minutes = opts?.minutes ?? 12,
    oath = opts?.oath ?? 'none',
    firstRide = !!opts?.firstRide,
    resumed = opts?.resume;
  // The 12-minute course ignores its rng, so only longer rides draw a seed (the 12-minute stream is golden).
  const courseSeed = resumed?.courseSeed ?? (minutes === 12 ? 0 : Math.floor(ctx.rng() * 2 ** 32));
  const course = buildCourse({
    minutes,
    rng: minutes === 12 ? ctx.rng : makeRng(courseSeed),
    unlocks: opts?.unlocks ?? [],
    timing: readTiming(ctx.tuning.num.bind(ctx.tuning)),
  });
  // The autopilot draws from its own fork, so a ride without it keeps the exact same stream.
  const mode = (opts as { autopilot?: unknown } | undefined)?.autopilot;
  const pilot = isAutopilot(mode) ? createAutopilot(mode, makeRng(Math.floor(ctx.rng() * 2 ** 32))) : null;
  const { duration } = course;
  const trainer = ride(ctx),
    challenges = trials(ctx);
  const num = ctx.tuning.num.bind(ctx.tuning);
  const rollS = num('rollS', 20, 10, 40, 0.5),
    chargeS = num('chargeS', 50, 20, 80, 1); // the Afterimage: about one sacrifice a minute on cue
  const earnS = num('surgeHoldS', 9, 5, 12, 0.5);
  const releaseS = num('releaseS', 1, 0.3, 3, 0.1),
    span = num('choiceS', 16, 8, 22, 1);
  const blades = num('cutsPerRev', 2, 1, 4, 1),
    warning = num('warningS', 8, 5, 10, 1);
  const ripDeadline = num('ripDeadlineS', 6, 4, 7, 0.25);
  const pulseRevs = num('pulseRevs', 3.6, 2, 7, 0.1),
    miss = num('offCueRate', 0.28, 0, 0.6, 0.01);
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05),
    rollGap = num('rollGapS', 0.44, 0.25, 0.9, 0.01);
  // Cards bend the hand and its strikes. Nothing in the build reaches the trainer.
  // Oath of Wolves: start with Kennel and draw no Blood teeth. Oaths are rules, never watts.
  const extra = opts as { build?: unknown; drafts?: unknown } | undefined; // simOpts: preset card ids, `drafts: false`
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const build = createBuild({
    rng: ctx.rng,
    tuning: ctx.tuning,
    unlocks: opts?.unlocks ?? [],
    ban: oath === 'wolves' ? ['Blood'] : [],
  });
  let where = course.at(0);
  build.enterStage(where.stage);
  if (oath === 'wolves') build.take('kennel');
  for (const id of strings(extra?.build)) build.take(id);
  // A first-ever ride opens on a Wolf pair.
  let slots = sockets.map((_, i) => (firstRide && i < 2 ? 'Wolf' : build.draw(ctx.rng, firstRide ? 'Wolf' : undefined))),
    hand = build.hand(slots);
  let tripled = false;
  let fx: Effect[] = [];
  let t = 0,
    rev = 0,
    prevRev = ctx.bike().crankRevs,
    serial = 0;
  let cue = trainer.tick(where, 0, 0);
  let reserves = 1,
    fill = 0,
    unlockAt = 0,
    lastSlot = -1,
    changedAt = -10,
    pulse = 0,
    active = -1;
  const captures: Soul[] = [];
  let placing = false,
    earned = 0,
    prey = hand.lead;
  let surge = 0,
    qualified = false,
    nextDraft = 0,
    drafts = 0;
  let seal: Soul = souls[Math.floor(ctx.rng() * souls.length)];
  let offer: Offer | null = null,
    tap: unknown,
    armed = false;
  let release = 0,
    pending = false,
    shadow = 0;
  let score = 0;
  let rolls = 0,
    surges = 0,
    casts = 0,
    rips = 0,
    onS = 0,
    powers = 0,
    quads = 0,
    stolen = 0;
  // Live checkpoints open for a few seconds after a district boundary (every fourth room on the
  // single-district cathedral). Kills before a resume are carried as a base.
  const single = course.stages.every((s) => s.district === course.stages[0].district);
  let boundary = -Infinity,
    killsBase = 0,
    slainBefore = false;
  let banner = '',
    bannerEnd = 0,
    immolation = 0;
  const say = (message: string, s = 2.1) => {
    banner = message;
    bannerEnd = t + s;
  };
  const emit = (type: string, data?: Record<string, string | number | boolean>) =>
    ctx.emit({ type: 'ripcord-' + type, data });
  // Kills feed the build's `killed` hook at the end of the frame (see settle()).
  const killed: KillEvent[] = [];
  const effect = (kind: FxKind, x: number, power = 1, soul?: Soul, foe?: Kind, extra?: Pick<Effect, 'weight' | 'order'>) =>
    fx.push({ id: ++serial, at: t, travel: combat.travel, kind, x, power, soul, foe, ...extra, weight: extra?.weight ?? weightFor(kind, power, foe) });
  /** Sim time the music bus last ducked for a hit (the sacrifice or a Rip), -1 none. */
  let mixHole = -1;
  const combat = createCombat(ctx, {
    now: () => t,
    stage: () => where.stage,
    cue: () => cue,
    id: () => ++serial,
    effect,
    score: (n) => (score += n),
    say,
    emit,
    tithe: (n) => tithe('objective', n), // a won set-piece objective (Debt Collector adds its bonus)
    chainBonus: () => build.rules().chainBonus, // Censer Chain threads more victims
  });
  // Bosses and elites (sim/boss.ts) read the cue only. `simOpts.noBoss` stubs them for tests.
  const noBoss = (opts as { noBoss?: unknown } | undefined)?.noBoss === true;
  const bossFight = createBoss(num);
  /** A blast landed: elites lose armor, an open Afterimage window strips the Archbishop ×2.5. */
  const bossHit = (power: number, base: number) => {
    if (noBoss) return;
    const extra = bossFight.hit(power, base, t);
    if (extra) combat.breakArmor(extra);
  };
  const available = () => !offer && t >= unlockAt && t < duration && cue.moving;
  const ready = () => available() && shadow >= 1;
  const canSwitch = () => available() && captures.length > 0 && slots.some((s) => s !== captures[0]);
  const usable = (index: number) =>
    available() && (placing ? captures[0] !== slots[index] : reserves >= build.rules().rerollCost);
  function apply(list: readonly Strike[]) {
    if (!list.length) return;
    killed.push(...combat.apply(list));
    for (const s of list) {
      const power = s.power * (s.scale ?? 1);
      bossHit(power, 0.011 * power);
    }
  }
  /** Feed this frame's kills to the build once. Its strikes' own kills wait for the next frame. */
  function settle() {
    for (const e of killed.splice(0)) apply(build.killed(e));
    const gain = build.drainCharge();
    if (cue.on) shadow = Math.min(1, shadow + gain);
  }
  function tithe(source: 'objective' | 'elite' | 'rip', base?: number) {
    const n = build.reward(source, base);
    if (n) effect('tithe', 0.5, n);
  }
  function discharge() {
    active = (active + 1) % slots.length;
    apply(build.pulse(slots, active));
  }
  function replace(index: number) {
    if (!usable(index)) return;
    const previous = slots[index];
    const guaranteed = placing;
    // First ride: by about minute 3 the next reroll of an off-lead socket completes a triple.
    const nudge = firstRide && !tripled && t >= 150 && hand.count === 2 && !hand.partner && previous !== hand.lead;
    const incoming = guaranteed ? captures.shift()! : nudge ? hand.lead : build.reroll(ctx.rng, slots, index);
    if (guaranteed) stolen++;
    else reserves -= build.rules().rerollCost;
    slots = [...slots];
    slots[index] = incoming;
    const strikes = build.rolled(incoming, slots, index);
    hand = build.hand(slots);
    rolls++;
    placing = false;
    if (hand.count === 4) quads++;
    if (hand.count >= 3) tripled = true;
    unlockAt = t + rollGap();
    changedAt = t;
    lastSlot = index;

    effect('roll', 0.19, index + 1, incoming);
    apply(strikes);
    emit('reroll', { index, previous, incoming, guaranteed, hand: hand.name });
    say(hand.count === 4 ? finishers[hand.lead] + ' bound' : previous + ' → ' + incoming);
  }
  function sacrifice() {
    if (!ready()) return;
    const { strength, lead } = hand;
    shadow = 0;
    casts++;
    effect('shadow', 0.25, strength, lead);
    mixHole = t;
    const burn = build.sacrifice(slots);
    apply(burn.strikes);
    killed.push(...combat.hurtAll(50));
    combat.breakArmor(0.09 * strength);
    bossHit(4 + strength, 0.09 * strength);
    // Score, armor penetration and a temporary cutting frenzy scale with the hand.
    // None buy the physical boss seal, bonus captures or a trainer shortcut.
    score += 125 * strength ** 2;
    immolation = Math.max(immolation, t + 1 + strength);
    say(finishers[lead] + ' ×' + strength, 2.6);
    emit('sacrifice', { hand: hand.name, strength, lead });
    slots = slots.map((s, i) => (burn.keep[i] ? s : build.draw(ctx.rng)));
    hand = build.hand(slots);
    if (placing && !slots.some((s) => s !== captures[0])) placing = false;
    lastSlot = -1;
    changedAt = t;
    active = -1;
    pulse = 0;
    unlockAt = t + 1.2;
  }
  function openDraft() {
    const owned = build.owned().map((c) => cardDef(c.id)?.kind);
    const kind = draftKind(where.stage, {
      aspects: owned.filter((k) => k === 'aspect').length,
      relics: owned.filter((k) => k === 'relic').length,
      drafts: drafts++,
    });
    // A legendary slot without a cracked seal, or a full relic row, falls back to another kind.
    const next =
      build.offer(kind, where.stage, ctx.rng) ?? build.offer('aspect', where.stage, ctx.rng) ?? build.offer('mutation', where.stage, ctx.rng);
    offer = next && { ...next, until: t + span() };
    armed = false;
  }
  function choose(side: number) {
    if (!offer) return;
    const card = offer.options[Math.max(0, Math.min(offer.options.length - 1, side))];
    build.take(card.id);
    effect('card', 0.22, card.rarity + 1, card.family);
    emit('card', { id: card.id, kind: offer.kind, name: card.name });
    say(card.id === 'leave' ? card.short : card.name + ' taken');
    offer = null;
    armed = false;
    unlockAt = t + rollGap();
  }
  /** Close a finish stage: pay the surge, arm the Rip and remember a cracked seal. */
  function finish(stage = where.stage) {
    const kind = surgeOf(stage);
    if (!kind) return;
    if (qualified) {
      surges++;
      score += 350;
    }
    emit('finish', { room: stage.index, earned: qualified, held: Math.round(surge * 10) / 10 });
    if (kind === 'seal' && qualified) build.crackSeal(seal);
    if (qualified) tithe('objective');
    pending = combat.chain > 0;
    release = 0;
    if (archbishop(stage) && !combat.dead) emit('escaped');
    trainer.save();
  }
  function bossEvent(e: BossEvent) {
    if (e.say) say(e.say);
    emit(e.type, e.data);
    if (e.type === 'boss-knee' || e.type === 'boss-pipe') effect('break', 0.81, 2);
    if (e.type === 'boss-slain') {
      score += 600;
      effect('elite', 0.81, 3);
      tithe('elite');
    }
  }
  function input() {
    const { pressed, paddleL, paddleR } = ctx.input();
    if (pilot && tap === undefined)
      tap = pilot({
        t,
        offer,
        slots,
        hand,
        ready: ready(),
        capture: captures[0],
        placing,
        canSwitch: canSwitch(),
        canRoll: sockets.map((_, i) => usable(i)),
      });
    const l = armed && Math.abs(paddleL) > paddle(),
      r = armed && Math.abs(paddleR) > paddle();
    if (l || r) armed = false;
    if (Math.max(Math.abs(paddleL), Math.abs(paddleR)) < paddle() / 2) armed = true;
    if (offer) {
      // Left / up / right; the paddles pick the outer cards; timeout takes the preselect.
      const last = offer.options.length - 1;
      if (pressed.has('left') || tap === 'left' || l) choose(0);
      else if (pressed.has('right') || tap === 'right' || r) choose(last);
      else if (last === 2 && (pressed.has('up') || tap === 'up')) choose(1);
      else if (t >= offer.until) choose(offer.preselect);
    } else if (l || tap === 'store') {
      if (canSwitch()) placing = !placing;
    } else if (r || tap === 'cast') sacrifice();
    else {
      const index = sockets.findIndex((b) => pressed.has(b.face) || pressed.has(b.arrow) || tap === b.face);
      if (index !== -1) replace(index);
    }
    tap = undefined;
  }
  function update(dt: number) {
    if (t >= duration) return;
    t = Math.min(duration, t + dt);
    if (duration - t < 1e-6) t = duration;
    const before = where.sec;
    const prev = where.stage;
    where = course.at(t);
    const { stage, sec } = where;
    if (stage !== prev) {
      if (stage.district !== prev.district || (single && stage.index % 4 === 0)) boundary = t;
      finish(prev);
      qualified = false;
      surge = 0;
      build.enterStage(stage);
      if (stage.draftAt !== undefined) nextDraft = t + stage.draftAt;
    }
    cue = trainer.tick(where, t, dt);
    fx = fx.filter((f) => t - f.at < 2.6);
    if (nextDraft && t >= nextDraft && extra?.drafts !== false) {
      nextDraft = 0;
      openDraft();
    }
    input();
    // Lock the advertised prize at the first warning. Rerolls before it steer the hunt.
    const huntAt = where.seg.at + where.seg.len - warning();
    if (cue.road.hunt && before < huntAt && sec >= huntAt) prey = hand.lead;
    const awakened = challenges.update(stage, sec, hand, cue, dt);
    if (awakened) {
      powers++;
      tithe('objective');
      score += awakened.strength * 160;
      reserves = Math.min(3, reserves + 1);
      immolation = Math.max(immolation, t + awakened.strength + 1);
      apply([{ soul: awakened.soul, power: 4 + awakened.strength, tags: [], source: 'trial' }]);
      emit('awaken', { soul: awakened.soul, strength: awakened.strength });
      say(awakened.soul + ' awakened • Frenzy');
    }
    if (cue.on) {
      onS += dt;
      shadow = Math.min(1, shadow + dt / chargeS());
      if (cue.push && !cue.settling) {
        surge += dt;
        if (!qualified && surge >= earnS()) {
          qualified = true;
          const sealed = surgeOf(stage) === 'seal';
          if (!sealed) {
            // A wild chip: it waits until the rider arms it (L paddle or tap). Rerolls keep working.
            captures.push(prey);
            if (oath === 'gallows') captures.push(prey); // Oath of Gallows: captures ×2
            earned++;
          }
          say(sealed ? 'Seal cracked' : prey + ' captured');
          effect('pick', 0.22);
        }
      }
    }
    const crank = ctx.bike().crankRevs;
    const turns = cue.moving ? Math.max(0, crank - prevRev) : 0;
    prevRev = crank;
    rev += turns;
    const cuts = Math.floor(rev * blades()) - Math.floor((rev - turns) * blades());
    killed.push(...combat.step(dt, turns, cuts, { hand, slots, mods: build.mods(), burning: t < immolation, qualified }));
    if (!noBoss) {
      const { seg, segSec } = where;
      const { on, settling } = cue;
      const input = { t, dt, stage, seg, segSec, on, settling, armor: combat.armor, dead: combat.dead, qualified };
      for (const e of bossFight.tick(input)) bossEvent(e);
      if (t === duration) for (const e of bossFight.end(t)) bossEvent(e);
    }
    if (pending) {
      if (cue.on) release += dt;
      if (release >= releaseS() || sec >= ripDeadline()) {
        if (release >= releaseS()) {
          rips++;
          // Censer Chain and The Ripcord detonate again; each detonation scales the hurt.
          const blasts = build.rules().rip;
          score += combat.chain * 15 * blasts.reduce((a, b) => a + b, 0);
          say('Rip ×' + combat.chain, 1.9);
          effect('rip', 0.21, combat.chain);
          emit('rip', { chain: combat.chain });
          mixHole = t;
          // Threaded victims detonate in order (fx `detonate` with `order`); the blast's kills burst
          // after them, left to right. Censer Chain and The Ripcord detonate again, each scaled.
          const first = fx.length;
          const { order, kills } = combat.release();
          killed.push(...kills);
          for (const k of blasts.slice(1)) killed.push(...combat.hurtAll(50 * k, 'rip'));
          fx.slice(first)
            .filter((f) => f.kind === 'kill')
            .sort((a, b) => a.x - b.x)
            .forEach((f, i) => (f.order = order.length + i));
          tithe('rip');
        } else say('Chain slipped');
        pending = false;
        combat.resetChain();
      }
    }
    if (cue.moving) {
      const rate = cue.on ? 1 : miss();
      if (reserves < 3 && oath !== 'gallows') {
        fill += (dt * rate) / rollS();
        if (fill >= 1) {
          fill -= 1;
          reserves++;
          effect('pick', 0.19);
        }
      }
      pulse += (turns * rate * (hand.count >= 3 ? 1.35 : 1)) / pulseRevs();
      if (pulse >= 1) {
        pulse -= 1;
        discharge();
      }
    }
    settle();
    if (t === duration) ctx.resistance.clear('ripcord');
  }
  function checkpointData(): Checkpoint {
    const n = { reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, powers, quads, stolen, earned };
    return {
      v: 1,
      courseSeed,
      t,
      rev,
      serial,
      slots: [...slots],
      mods: build.mods(),
      history: [],
      build: build.save(),
      captures: [...captures],
      seal,
      prey,
      nums: { ...n, kills: killsBase + combat.kills, ...combat.totals() },
      flags: { rare: false, tripled, dead: slainBefore || combat.dead },
    };
  }
  function restore(c: Checkpoint) {
    t = c.t;
    rev = c.rev;
    serial = c.serial;
    slots = [...c.slots];
    // An older checkpoint carries mutation names and a cracked-seal flag instead of the build.
    if (c.build) build.load(c.build);
    else {
      for (const m of c.mods) if (m !== 'Kennel' || oath !== 'wolves') build.take(m.toLowerCase().replace(/ /g, '-'));
      if (c.flags.rare) build.crackSeal(c.seal);
    }
    captures.splice(0, captures.length, ...c.captures);
    seal = c.seal;
    prey = c.prey;
    ({ reserves, fill, shadow, drafts, score, rolls, surges, casts, rips, onS, powers, quads, stolen, earned } = c.nums);
    killsBase = c.nums.kills;
    combat.carry(c.nums);
    ({ tripled } = c.flags);
    slainBefore = c.flags.dead;
    where = course.at(t);
    build.enterStage(where.stage);
    hand = build.hand(slots);
    boundary = t;
    unlockAt = t + 1;
  }
  if (resumed) restore(resumed);
  function snapshot() {
    const countdown = cue.road.left;
    const trial = challenges.current;
    const { stage, sec } = where;
    const preview = trial && sec < trial.start;
    const view: StageView = {
      index: stage.index,
      count: course.stages.length,
      piece: stage.piece,
      theme: stage.theme,
      district: stage.district,
      districtName: stage.districtName,
      name: stage.name,
      boss: stage.boss,
      start: stage.start,
      len: stage.len,
    };
    return {
      t,
      duration,
      room: stage.index,
      stage: view,
      seg: { pace: where.seg.pace, label: where.seg.label, left: cue.road.left },
      timeline: course.window(t, 120),
      surgeKind: surgeOf(stage),
      sec,
      cue,
      hooks: pilot ? trialHooks(cue.hooks, trial, sec, ctx.profile.ftp) : cue.hooks,
      rev,
      travel: combat.travel,
      velocity: combat.velocity,
      enemies: combat.enemies,
      objective: combat.objective,
      knocked: combat.knocked,
      combo: combat.combo,
      fx,
      mixHole,
      slots,
      wheel: build.teeth(),
      /** Every card's name, for the ending's build card (meta.buildName finds the mutations). */
      mods: build.view(slots).cards.map((c) => c.name),
      build: build.view(slots),
      offer,
      hand,
      trial,
      chain: combat.chain,
      pending,
      shadow,
      placing,
      canSwitch: canSwitch(),
      ready: ready(),
      reserves,
      fill,
      canRoll: sockets.map((_, i) => usable(i)),
      active,
      pulse,
      lastSlot,
      changedAt,
      armor: combat.armor,
      dead: slainBefore || combat.dead,
      kills: killsBase + combat.kills,
      oath,
      scars: opts?.scars ?? [],
      minutes,
      bossHp: combat.bossHp(),
      boss: noBoss ? null : bossFight.view(),
      score,
      prey,
      seal,
      qualified,
      capture: captures[0] as Soul | undefined,
      surge: Math.min(1, surge / earnS()),
      sealLeft: Math.max(0, Math.ceil(earnS() - surge)),
      banner: t < bannerEnd ? banner : '',
      warning: preview ? 'trial' : countdown <= warning() && cue.road.next ? (cue.road.hunt ? 'push' : 'room') : '',
      countdown: preview ? trial.start - sec : countdown,
    };
  }
  return {
    update,
    snapshot,
    isOver: () => t >= duration,
    checkpoint: () => (t - boundary > 4 || t >= duration || offer || pending || challenges.current ? null : checkpointData()),
    receive(action: unknown) {
      tap = action;
    },
    hud() {
      const controls: ControlHint[] = offer
        ? [
            ...offer.options.map((card, i, all) => ({
              button: (i === 0 ? 'left' : i === all.length - 1 ? 'right' : 'up') as ControlHint['button'],
              label: card.name,
              active: true,
            })),
            { button: 'paddles', label: 'Choose', active: true },
          ]
        : [
            ...sockets.flatMap(({ face, arrow }, i) =>
              [face, arrow].map((button) => ({
                button,
                label: placing ? 'Place ' + captures[0] : 'Reroll ' + slots[i],
                active: usable(i),
              })),
            ),
            {
              button: 'paddles',
              label:
                [canSwitch() ? 'L • ' + (placing ? 'Store' : 'Place') : '', ready() ? 'R • Sacrifice' : '']
                  .filter(Boolean)
                  .join(' / ') || 'Sacrifice',
              active: ready() || canSwitch(),
            },
          ];
      // First ride: the coach waits for the first reroll and never blocks anything.
      const cues: CoachCue[] =
        firstRide && t > 20 && t < duration && !offer && (rolls === 0 || t - changedAt < 1.2)
          ? [{ id: 'ripcord.first-reroll', kind: 'teach', priority: 1, show: { button: sockets[0].face, text: 'Reroll one soul to change the hand' }, learned: rolls > 0 }]
          : [];
      return { gears: cue.sim, controls, touchControls: [], ...(cues.length ? { cues } : {}) };
    },
    summary: () => ({
      score,
      kills: killsBase + combat.kills,
      objectives: combat.objectives.won,
      setPieces: combat.objectives.set,
      knocks: combat.knocks,
      rerolls: rolls,
      quartets: quads,
      surges,
      captures: earned,
      placed: stolen,
      awakenings: powers,
      rips,
      sacrifices: casts,
      onCue: Math.round((onS / Math.max(1, t)) * 100) + '%',
      archbishop: slainBefore || combat.dead ? 'Slain' : where.stage.index < course.stages.length - 1 ? 'Unfinished' : 'Escaped',
      build: build.name(),
      tithes: build.view(slots).tithes,
      elites: [...bossFight.slain].filter((id) => id !== 'archbishop').length,
      scars: bossFight.scarLine(),
    }),
    dispose() {
      ctx.resistance.clear('ripcord');
      ctx.resistance.useVirtualGears(false);
    },
  } satisfies GameSim;
}
