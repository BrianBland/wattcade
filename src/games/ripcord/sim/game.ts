import type { GameContext, GameSim, ControlHint } from '../../../contracts';
import { climb, duration, finishRooms, ride } from './ride';
import { trials } from './trial';
import { resolve, strikes, teeth, draw, finishers, sockets, type Mod, type Soul } from './wheel';

type Kind = 'monk' | 'hound' | 'knight' | 'wraith' | 'brute';
type Enemy = { id: number; x: number; hp: number; armor: boolean; hit: number; bleed: number; kind: Kind };
type Effect = {
  id: number;
  at: number;
  travel: number;
  x: number;
  kind: 'kill' | 'slash' | 'roll' | 'spell' | 'rip' | 'shadow' | 'boss' | 'pick' | 'break';
  soul?: Soul;
  power: number;
  foe?: Kind;
};
type Draft = { options: [Mod, Mod]; until: number; rare: boolean };
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;
const groups: Kind[][] = [
  ['monk', 'monk', 'hound'],
  ['monk', 'wraith'],
  ['hound', 'hound', 'knight'],
  ['brute', 'monk'],
  ['knight', 'knight', 'brute'],
  ['wraith', 'monk'],
  ['hound', 'wraith'],
  ['brute', 'knight'],
  ['monk', 'wraith'],
  ['knight', 'wraith'],
  ['hound', 'brute'],
  ['hound', 'monk', 'wraith'],
];
export function createSim(ctx: GameContext) {
  const trainer = ride(ctx),
    challenges = trials(ctx);
  const num = ctx.tuning.num.bind(ctx.tuning);
  const rollS = num('rollS', 20, 10, 40, 0.5),
    chargeS = num('chargeS', 32, 20, 80, 1);
  const earnS = num('surgeHoldS', 9, 5, 12, 0.5),
    bossS = num('bossHoldS', 79, 45, 98, 1);
  const releaseS = num('releaseS', 1, 0.3, 3, 0.1),
    span = num('choiceS', 16, 8, 22, 1);
  const blades = num('cutsPerRev', 2, 1, 4, 1),
    warning = num('warningS', 8, 5, 10, 1);
  const speed = num('screensPerRev', 0.29, 0.15, 0.5, 0.01),
    spacing = num('enemySpacing', 0.18, 0.11, 0.3, 0.01);
  const ripDeadline = num('ripDeadlineS', 6, 4, 7, 0.25);
  const pulseRevs = num('pulseRevs', 3.6, 2, 7, 0.1),
    miss = num('offCueRate', 0.28, 0, 0.6, 0.01);
  const paddle = num('paddle', 0.6, 0.3, 0.9, 0.05),
    rollGap = num('rollGapS', 0.44, 0.25, 0.9, 0.01);
  const mods: Mod[] = [],
    history: Soul[] = [];
  let wheel = teeth(0, mods);
  let slots = sockets.map(() => draw(wheel, ctx.rng)),
    hand = resolve(slots);
  let enemies: Enemy[] = [],
    fx: Effect[] = [];
  let t = 0,
    room = 0,
    sec = 0,
    rev = 0,
    prevRev = ctx.bike().crankRevs,
    travel = 0,
    velocity = 0,
    spawn = 0,
    serial = 0;
  let cue = trainer.tick(0, 0, 0, 0);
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
    rare = false;
  const seal = ctx.rng() < 0.5 ? 'Wolf' : 'Storm';
  let draft: Draft | null = null,
    tap: unknown,
    armed = false;
  let chain = 0,
    release = 0,
    pending = false,
    shadow = 0;
  let bossWork = 0,
    armor = 1,
    dead = false,
    score = 0,
    kills = 0;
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
  const effect = (kind: Effect['kind'], x: number, power = 1, soul?: Soul, foe?: Kind) =>
    fx.push({ id: ++serial, at: t, travel, kind, x, power, soul, foe });
  const boss = () => !dead && (room === 9 || room === 10);
  const available = () => !draft && t >= unlockAt && t < duration && cue.moving;
  const ready = () => available() && shadow >= 1;
  const canSwitch = () => available() && captures.length > 0 && slots.some((s) => s !== captures[0]);
  const usable = (index: number) => available() && (placing ? captures[0] !== slots[index] : reserves > 0);
  function hurt(e: Enemy, n: number) {
    if (e.hp <= 0) return;
    e.hp -= n;
    e.hit = t;
    if (e.hp <= 0) {
      kills++;
      score += e.armor ? 35 : 10;
      if (climb(room) && cue.on) chain++;
      effect('kill', e.x, e.armor ? 2 : 1, undefined, e.kind);
    }
  }
  function blast(soul: Soul, power: number) {
    effect('spell', 0.21, power, soul);
    let left = soul === 'Wolf' ? 2 * power : 20;
    for (const e of enemies) {
      if (e.hp <= 0 || left <= 0) continue;
      if (soul === 'Blood') e.bleed = t + 0.35;
      else hurt(e, power * (soul === 'Wolf' ? 5 : 2));
      left--;
    }
    if (boss()) armor = Math.max(0, armor - 0.011 * power);
    score += power * 15;
  }
  function fire(soul: Soul, power = 1) {
    for (const hit of strikes(soul, mods, history)) blast(hit, power);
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
    blast(lead, 4 + strength);
    if (partner) blast(partner, 4);
    for (const e of enemies) hurt(e, 50);
    if (boss()) armor = Math.max(0, armor - 0.09 * strength);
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
    const legendary: Mod =
      seal === 'Wolf' ? (ctx.rng() < 0.5 ? 'Pack lord' : 'Moon howl') : ctx.rng() < 0.5 ? 'Thunder god' : 'Supercell';
    const options: [Mod, Mod] =
      room === 3
        ? ['Kennel', ctx.rng() < 0.5 ? 'Copper' : 'Dynamo']
        : room === 5
          ? [mods.includes('Kennel') ? 'Litter' : 'Red tide', ctx.rng() < 0.5 ? 'Choir' : 'Sanctuary']
          : [mods.includes('Kennel') ? 'Fangs' : 'Conductor', rare ? legendary : 'Black mass'];
    draft = { options, until: t + span(), rare };
    armed = false;
  }
  function choose(side: number) {
    if (!draft) return;
    const mod = draft.options[side];
    mods.push(mod);
    wheel = teeth(room, mods);
    effect('pick', 0.22);
    emit('mutation', { mod });
    say(mod + ' equipped');
    draft = null;
    armed = false;
    unlockAt = t + rollGap();
  }
  function finish(previous: number) {
    if (!finishRooms.includes(previous)) return;
    if (qualified) {
      surges++;
      score += 350;
    }
    emit('finish', { room: previous, earned: qualified, held: Math.round(surge * 10) / 10 });
    if (previous === 7) rare = qualified;
    pending = chain > 0;
    release = 0;
    nextDraft = t + 7;
    if (previous === 10 && !dead) emit('escaped');
    trainer.save();
  }
  function combat(dt: number, turns: number) {
    const cuts = Math.floor(rev * blades()) - Math.floor((rev - turns) * blades());
    const rush = cue.kind === 'push' || cue.kind === 'spin';
    const step = turns * speed() * (rush ? 1.28 : cue.kind === 'easy' ? 0.83 : 1);
    travel += step;
    velocity = step / dt;
    spawn -= step;
    if (spawn <= 0 && turns > 0) {
      const group = groups[room];
      const kind = group[Math.floor(ctx.rng() * group.length)];
      const shield = kind === 'knight' || kind === 'brute';
      const hp = shield ? 5 : room === 1 ? 1 : 2;
      enemies.push({ id: ++serial, x: boss() ? 0.7 : 1.045, hp, armor: shield, hit: -1, bleed: 0, kind });
      spawn = spacing() * (room === 5 || room === 11 ? 1.4 : rush ? 0.8 : 1) * (0.9 + ctx.rng() * 0.5);
    }
    for (const e of enemies) {
      e.x -= step * (e.kind === 'hound' ? 1.18 : 1);
      if (e.bleed && t >= e.bleed) {
        effect('break', e.x);
        hurt(e, 10);
      }
      if (e.x < 0.09) e.hp = 0;
    }
    if (cuts > 0) {
      const burning = t < immolation;
      const reach = burning ? 0.72 : cue.on ? 0.44 : 0.34;
      const target = enemies.find((e) => e.x < reach && e.hp > 0);
      if (target) hurt(target, cue.on ? 3 : 1);
      for (const e of enemies) {
        if (room === 6 && e.x > 0.55 && e.x < 0.79) hurt(e, 2);
        if (burning || (hand.count >= 3 && e.x < reach + 0.12)) hurt(e, burning ? 8 : 1);
      }
      if (mods.includes('Litter') && slots.filter((x) => x === 'Wolf').length >= 2 && target) blast('Wolf', 1);
      effect('slash', target?.x ?? 0.34, target ? 2 : 1);
      if (boss() && cue.on) armor = Math.max(0, armor - 0.002);
    }
    enemies = enemies.filter((e) => e.hp > 0);
    if (boss() && cue.on) {
      bossWork += dt;
      if (bossWork >= bossS() && armor <= 0 && room === 10 && qualified) {
        dead = true;
        score += 2000;
        effect('boss', 0.81, 6);
        say('Archbishop slain', 3);
        emit('boss');
      }
    }
  }
  function input() {
    const { pressed, paddleL, paddleR } = ctx.input();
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
    const next = Math.min(11, Math.floor((t + 1e-6) / 60));
    const before = sec;
    sec = Math.max(0, t - next * 60);
    if (next !== room) {
      finish(room);
      room = next;
      qualified = false;
      surge = 0;
      wheel = teeth(room, mods);
      if (room === 3) nextDraft = t + 3;
    }
    cue = trainer.tick(room, sec, t, dt);
    fx = fx.filter((f) => t - f.at < 2.6);
    if (nextDraft && t >= nextDraft) {
      nextDraft = 0;
      if (room !== 11) openDraft();
    }
    input();
    // Lock the advertised prize at the first warning. Rerolls before it steer the hunt.
    if (cue.road.hunt && before < 45 - warning() && sec >= 45 - warning()) prey = hand.lead;
    const awakened = challenges.update(room, sec, hand, cue, dt);
    if (awakened) {
      powers++;
      score += awakened.strength * 160;
      reserves = Math.min(3, reserves + 1);
      immolation = Math.max(immolation, t + awakened.strength + 1);
      blast(awakened.soul, 4 + awakened.strength);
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
          if (room !== 7) {
            captures.push(prey);
            earned++;
            if (captures.length === 1) placing = slots.some((s) => s !== prey);
          }
          say(room === 7 ? 'Seal cracked' : prey + ' captured');
          effect('pick', 0.22);
        }
      }
    }
    const crank = ctx.bike().crankRevs;
    const turns = cue.moving ? Math.max(0, crank - prevRev) : 0;
    prevRev = crank;
    rev += turns;
    combat(dt, turns);
    if (pending) {
      if (cue.on) release += dt;
      if (release >= releaseS() || sec >= ripDeadline()) {
        if (release >= releaseS()) {
          rips++;
          score += chain * 15;
          say('Rip ×' + chain, 1.9);
          effect('rip', 0.21, chain);
          for (const e of enemies) hurt(e, 50);
          emit('rip', { chain });
        } else say('Chain slipped');
        pending = false;
        chain = 0;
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
    const preview = trial && sec < trial.start;
    return {
      t,
      room,
      sec,
      cue,
      hooks: cue.hooks,
      rev,
      travel,
      velocity,
      enemies,
      fx,
      slots,
      wheel,
      mods,
      draft,
      hand,
      trial,
      chain,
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
      armor,
      dead,
      bossHp: dead ? 0 : Math.max(0, 1 - bossWork / bossS()),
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
      kills,
      rerolls: rolls,
      quartets: quads,
      surges,
      captures: earned,
      placed: stolen,
      awakenings: powers,
      rips,
      sacrifices: casts,
      onCue: Math.round((onS / Math.max(1, t)) * 100) + '%',
      archbishop: dead ? 'Slain' : room < 11 ? 'Unfinished' : 'Escaped',
      build: mods.join(' · ') || 'None',
    }),
    dispose() {
      ctx.resistance.clear('ripcord');
      ctx.resistance.useVirtualGears(false);
    },
  } satisfies GameSim;
}
