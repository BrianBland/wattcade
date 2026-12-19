import type { GameContext, GameSim, ControlHint } from '../../../contracts';
import { ride } from './ride';
import { trials } from './trial';
import { buildCourse, surgeOf } from './course';
import { createCombat } from './combat';
import { createAutopilot, isAutopilot, trialHooks } from './autopilot';
import { makeRng } from '../../../core/rng';
import { resolve, strikes, teeth, draw, draftOptions, finishers, sockets, type Mod } from './build';
import type { Effect, FxKind, Kind, Soul, StageView } from './types';

// Integration-owned orchestrator: the clock, input, hand and prizes. Content lives in course.ts,
// enemies in combat.ts, souls and mutations in build.ts. Wave packages change their modules and
// send call-site patches through NOTES.
type Draft = { options: [Mod, Mod]; until: number; rare: boolean };
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;

export function createSim(ctx: GameContext, opts?: { seed?: number }) {
  const course = buildCourse({ minutes: 12, rng: ctx.rng, unlocks: [] });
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
  const mods: Mod[] = [],
    history: Soul[] = [];
  let where = course.at(0);
  let wheel = teeth(where.stage.faction, mods);
  let slots = sockets.map(() => draw(wheel, ctx.rng)),
    hand = resolve(slots);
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
    drafts = 0,
    rare = false;
  const seal = ctx.rng() < 0.5 ? 'Wolf' : 'Storm';
  let draft: Draft | null = null,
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
  let banner = '',
    bannerEnd = 0,
    immolation = 0;
  const say = (message: string, s = 2.1) => {
    banner = message;
    bannerEnd = t + s;
  };
  const emit = (type: string, data?: Record<string, string | number | boolean>) =>
    ctx.emit({ type: 'ripcord-' + type, data });
  const effect = (kind: FxKind, x: number, power = 1, soul?: Soul, foe?: Kind) =>
    fx.push({ id: ++serial, at: t, travel: combat.travel, kind, x, power, soul, foe, weight: 0 });
  const combat = createCombat(ctx, {
    now: () => t,
    stage: () => where.stage,
    cue: () => cue,
    id: () => ++serial,
    effect,
    score: (n) => (score += n),
    say,
    emit,
  });
  const available = () => !draft && t >= unlockAt && t < duration && cue.moving;
  const ready = () => available() && shadow >= 1;
  const canSwitch = () => available() && captures.length > 0 && slots.some((s) => s !== captures[0]);
  const usable = (index: number) => available() && (placing ? captures[0] !== slots[index] : reserves > 0);
  function fire(soul: Soul, power = 1) {
    for (const hit of strikes(soul, mods, history)) combat.blast(hit, power);
    if (soul !== 'Bell') {
      history.push(soul);
      if (history.length > 2) history.shift();
    }
  }
  function discharge() {
    active = (active + 1) % slots.length;
    const soul = slots[active];
    if (hand.name === 'Rainbow') {
      for (const symbol of slots) fire(symbol, mods.includes('Black mass') ? 2 : 1);
    } else if (hand.partner) {
      fire(hand.lead, 2);
      fire(hand.partner, 2);
    } else fire(soul, soul === hand.lead ? hand.count : 1);
  }
  function replace(index: number) {
    if (!usable(index)) return;
    const previous = slots[index];
    const guaranteed = placing;
    const incoming = guaranteed ? captures.shift()! : draw(wheel, ctx.rng, previous);
    if (guaranteed) stolen++;
    else reserves--;
    slots = [...slots];
    slots[index] = incoming;
    hand = resolve(slots);
    rolls++;
    placing = false;
    if (hand.count === 4) quads++;
    unlockAt = t + rollGap();
    changedAt = t;
    lastSlot = index;

    effect('roll', 0.19, index + 1, incoming);
    fire(incoming, hand.count);
    emit('reroll', { index, previous, incoming, guaranteed, hand: hand.name });
    say(hand.count === 4 ? finishers[hand.lead] + ' bound' : previous + ' → ' + incoming);
  }
  function sacrifice() {
    if (!ready()) return;
    const { strength, lead, partner } = hand;
    shadow = 0;
    casts++;
    effect('shadow', 0.25, strength, lead);
    combat.blast(lead, 4 + strength);
    if (partner) combat.blast(partner, 4);
    combat.hurtAll(50);
    combat.breakArmor(0.09 * strength);
    // Score, armor penetration and a temporary cutting frenzy scale with the hand.
    // None buy the physical boss seal, bonus captures or a trainer shortcut.
    score += 125 * strength ** 2;
    immolation = Math.max(immolation, t + 1 + strength);
    say(finishers[lead] + ' ×' + strength, 2.6);
    emit('sacrifice', { hand: hand.name, strength, lead });
    slots = sockets.map(() => draw(wheel, ctx.rng));
    hand = resolve(slots);
    if (placing && !slots.some((s) => s !== captures[0])) placing = false;
    lastSlot = -1;
    changedAt = t;
    active = -1;
    pulse = 0;
    unlockAt = t + 1.2;
  }
  function openDraft() {
    const options = draftOptions(drafts++, mods, ctx.rng, rare, seal);
    draft = { options, until: t + span(), rare };
    armed = false;
  }
  function choose(side: number) {
    if (!draft) return;
    const mod = draft.options[side];
    mods.push(mod);
    wheel = teeth(where.stage.faction, mods);
    effect('pick', 0.22);
    emit('mutation', { mod });
    say(mod + ' equipped');
    draft = null;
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
    if (kind === 'seal') rare = qualified;
    pending = combat.chain > 0;
    release = 0;
    if (stage.boss && !combat.dead) emit('escaped');
    trainer.save();
  }
  function input() {
    const { pressed, paddleL, paddleR } = ctx.input();
    if (pilot && tap === undefined)
      tap = pilot({
        t,
        draft,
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
    if (draft) {
      if (pressed.has('left') || tap === 'left' || l) choose(0);
      else if (pressed.has('right') || tap === 'right' || r) choose(1);
      else if (t >= draft.until) choose(draft.rare ? 1 : 0);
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
      finish(prev);
      qualified = false;
      surge = 0;
      wheel = teeth(stage.faction, mods);
      if (stage.draftAt !== undefined) nextDraft = t + stage.draftAt;
    }
    cue = trainer.tick(where, t, dt);
    fx = fx.filter((f) => t - f.at < 2.6);
    if (nextDraft && t >= nextDraft) {
      nextDraft = 0;
      openDraft();
    }
    input();
    // Lock the advertised prize at the first warning. Rerolls before it steer the hunt.
    if (cue.road.hunt && before < 45 - warning() && sec >= 45 - warning()) prey = hand.lead;
    const awakened = challenges.update(stage, sec, hand, cue, dt);
    if (awakened) {
      powers++;
      score += awakened.strength * 160;
      reserves = Math.min(3, reserves + 1);
      immolation = Math.max(immolation, t + awakened.strength + 1);
      combat.blast(awakened.soul, 4 + awakened.strength);
      emit('awaken', { soul: awakened.soul, strength: awakened.strength });
      say(awakened.soul + ' awakened • Frenzy');
    }
    if (cue.on) {
      onS += dt;
      shadow = Math.min(1, shadow + dt / chargeS());
      if (cue.kind === 'push' && !cue.settling) {
        surge += dt;
        if (!qualified && surge >= earnS()) {
          qualified = true;
          const sealed = surgeOf(stage) === 'seal';
          if (!sealed) {
            // A wild chip: it waits until the rider arms it (L paddle or tap). Rerolls keep working.
            captures.push(prey);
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
    combat.step(dt, turns, cuts, { hand, slots, mods, burning: t < immolation, qualified });
    if (pending) {
      if (cue.on) release += dt;
      if (release >= releaseS() || sec >= ripDeadline()) {
        if (release >= releaseS()) {
          rips++;
          score += combat.chain * 15;
          say('Rip ×' + combat.chain, 1.9);
          effect('rip', 0.21, combat.chain);
          combat.hurtAll(50);
          emit('rip', { chain: combat.chain });
        } else say('Chain slipped');
        pending = false;
        combat.resetChain();
      }
    }
    if (cue.moving) {
      const rate = cue.on ? 1 : miss();
      if (reserves < 3) {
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
    if (t === duration) ctx.resistance.clear('ripcord');
  }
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
      surgeKind: surgeOf(stage),
      sec,
      cue,
      hooks: pilot ? trialHooks(cue.hooks, trial, sec, ctx.profile.ftp) : cue.hooks,
      rev,
      travel: combat.travel,
      velocity: combat.velocity,
      enemies: combat.enemies,
      fx,
      slots,
      wheel,
      mods,
      draft,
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
      dead: combat.dead,
      bossHp: combat.bossHp(),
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
    receive(action: unknown) {
      tap = action;
    },
    hud() {
      const controls: ControlHint[] = draft
        ? [
            { button: 'left', label: draft.options[0], active: true },
            { button: 'right', label: draft.options[1], active: true },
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
      return { gears: cue.sim, controls, touchControls: [] };
    },
    summary: () => ({
      score,
      kills: combat.kills,
      rerolls: rolls,
      quartets: quads,
      surges,
      captures: earned,
      placed: stolen,
      awakenings: powers,
      rips,
      sacrifices: casts,
      onCue: Math.round((onS / Math.max(1, t)) * 100) + '%',
      archbishop: combat.dead ? 'Slain' : where.stage.index < course.stages.length - 1 ? 'Unfinished' : 'Escaped',
      build: mods.join(' · ') || 'None',
    }),
    dispose() {
      ctx.resistance.clear('ripcord');
      ctx.resistance.useVirtualGears(false);
    },
  } satisfies GameSim;
}
