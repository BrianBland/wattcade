import type { GameContext, GameSim } from '../../../contracts';
import { climb, duration, finishRooms, ride } from './ride';
import { resolve, bestThird, strikes, type Mod, type Move, type Soul } from './wheel';

type Enemy = { id: number; x: number; hp: number; armor: boolean; hit: number; bleed: number };
type Effect = {
  id: number;
  at: number;
  x: number;
  kind: 'kill' | 'slash' | 'roll' | 'spell' | 'rip' | 'shadow' | 'boss' | 'pick' | 'break';
  soul?: Soul;
  power: number;
};
type Draft = { options: [Mod, Mod]; until: number; rare: boolean };
export type State = ReturnType<ReturnType<typeof createSim>['snapshot']>;

export function createSim(ctx: GameContext) {
  const trainer = ride(ctx);
  const num = ctx.tuning.num.bind(ctx.tuning);
  const drawS = num('drawS', 5.6, 4, 7, 0.1),
    chargeS = num('chargeS', 48, 20, 80, 1);
  const earnS = num('surgeHoldS', 9, 5, 12, 0.5),
    bossS = num('bossHoldS', 79, 45, 98, 1);
  const releaseS = num('releaseS', 1, 0.3, 3, 0.1),
    span = num('choiceS', 16, 8, 22, 1);
  const blades = num('cutsPerRev', 2, 1, 4, 1),
    warning = num('warningS', 8, 5, 10, 1);
  const approach = num('approachPerRev', 0.105, 0.06, 0.18, 0.005);
  const ripDeadline = num('ripDeadlineS', 6, 4, 7, 0.25);
  const drawMiss = num('missedDrawRate', 0.52, 0.1, 0.9, 0.01);
  const paddle = num('paddle', 0.55, 0.3, 0.9, 0.05);
  const wheel: Soul[] = ['Wolf', 'Wolf', 'Blood', 'Blood', 'Storm', 'Bell'];
  const mods: Mod[] = [],
    history: Soul[] = [];
  let slots: Soul[] = [],
    enemies: Enemy[] = [],
    fx: Effect[] = [];
  let t = 0,
    room = 0,
    sec = 0,
    rev = 0,
    prevRev = ctx.bike().crankRevs,
    spawn = 0,
    serial = 0;
  let cue = trainer.tick(0, 0, 0, 0);
  let draw = 0,
    opening = 0,
    chase = false,
    nextLock = 0,
    surge = 0,
    qualified = false;
  let spare: Soul | undefined;
  let bonus: Soul | undefined,
    revealAt = 0,
    nextDraft = 0,
    rare = false;
  const seal = ctx.rng() < 0.5 ? 'Wolf' : 'Storm';
  let draft: Draft | null = null,
    tap: unknown,
    armed = false;
  let chain = 0,
    release = 0,
    pending = false,
    shadow = 0,
    record: Move | null = null;
  let bossWork = 0,
    armor = 1,
    dead = false,
    score = 0,
    kills = 0;
  let triples = 0,
    rolls = 0,
    surges = 0,
    casts = 0,
    manual = 0,
    rips = 0,
    onS = 0,
    bonusRolls = 0;
  let banner = '',
    bannerEnd = 0,
    litterUntil = 0;
  const say = (message: string, s = 2.1) => {
    banner = message;
    bannerEnd = t + s;
  };
  const emit = (type: string, data?: Record<string, string | number | boolean>) =>
    ctx.emit({ type: 'ripcord-' + type, data });
  const effect = (kind: Effect['kind'], x: number, power = 1, soul?: Soul) =>
    fx.push({ id: ++serial, at: t, kind, x, power, soul });
  const pick = () => wheel[Math.floor(ctx.rng() * wheel.length)];
  const boss = () => room === 9 || room === 10;
  const ready = () => shadow >= 1 && !draft && t < duration;
  function hurt(e: Enemy, n: number) {
    if (e.hp <= 0) return;
    e.hp -= n;
    e.hit = t;
    if (e.hp <= 0) {
      kills++;
      score += e.armor ? 35 : 10;
      if (climb(room) && cue.on) chain++;
      effect('kill', e.x, e.armor ? 2 : 1);
    }
  }
  function blast(soul: Soul, power: number) {
    effect('spell', 0.21, power, soul);
    let left = soul === 'Wolf' ? 2 * power : 20;
    for (const e of enemies) {
      if (e.hp <= 0 || left <= 0) continue;
      if (soul === 'Blood') e.bleed = t + 0.43;
      else hurt(e, power * (soul === 'Wolf' ? 5 : 2));
      left--;
    }
    if (boss()) armor = Math.max(0, armor - 0.014 * power);
    score += power * 15;
  }
  function roll(soul: Soul) {
    rolls++;
    effect('roll', 0.2, (slots.length % 3) + 1, soul);
    for (const hit of strikes(soul, mods, history)) blast(hit, 1);
    if (soul !== 'Bell') {
      history.push(soul);
      if (history.length > 2) history.shift();
    }
  }
  function land(soul: Soul) {
    if (slots.length === 3) slots = [];
    slots.push(soul);
    if (slots.length !== 3) {
      if (!record || record.rank === 1) record = { soul, rank: 1 };
      return;
    }

    const move = resolve(slots);
    if (!record || record.rank <= move.rank) record = move;
    if (move.rank === 3) {
      triples++;
      score += 400;
      say({ Wolf: 'Pack unleashed', Blood: 'Blood moon', Storm: 'Tempest', Bell: 'Requiem' }[move.soul], 2.6);
      emit('triple', { soul: move.soul });
    } else if (move.rank === 2) say(move.soul + ' pair', 1.35);
    else say('Chimera', 1.25);
    if (move.rank === 1) {
      for (const s of slots) blast(s, mods.includes('Black mass') ? 2 : 1);
    } else {
      if (move.soul === 'Wolf' && mods.includes('Litter')) litterUntil = t + drawS();
      if (move.soul === 'Bell') for (const s of history.slice(-move.rank)) blast(s, 2);
      blast(move.soul, move.rank === 3 ? 6 : 2);
    }
  }
  function cast(auto: boolean) {
    if (!ready()) return;
    const move = record ?? { soul: 'Bell', rank: 1 };
    shadow = 0;
    casts++;
    if (!auto) manual++;
    effect('shadow', 0.3, move.rank, move.soul);
    blast(move.soul, 5 + move.rank);
    if (boss()) armor = Math.max(0, armor - 0.35);
    for (const e of enemies) hurt(e, 20);
    emit('shadow', { auto, soul: move.soul });
    record = null;
    say('Afterimage', 1.5);
  }
  function openDraft() {
    const legendary: Mod =
      seal === 'Wolf' ? (ctx.rng() < 0.5 ? 'Pack lord' : 'Moon howl') : ctx.rng() < 0.5 ? 'Thunder god' : 'Supercell';
    const options: [Mod, Mod] =
      room === 3
        ? ['Kennel', 'Copper']
        : room === 5
          ? ['Litter', 'Choir']
          : [mods.includes('Kennel') ? 'Fangs' : 'Conductor', rare ? legendary : 'Black mass'];
    draft = { options, until: t + span(), rare };
    armed = false;
  }
  function choose(side: number) {
    if (!draft) return;
    const mod = draft.options[side];
    mods.push(mod);
    if (mod === 'Kennel') wheel[2] = 'Wolf';
    effect('pick', 0.22);
    emit('mutation', { mod });
    say(mod + ' equipped');
    draft = null;
  }
  function finish(previous: number) {
    if (!finishRooms.includes(previous)) return;
    if (qualified) {
      surges++;
      score += 350;
    }
    emit('finish', { room: previous, earned: qualified, held: Math.round(surge * 10) / 10 });
    if (previous === 7) rare = qualified;
    else if (chase && slots.length === 2) {
      const first = pick();
      roll(first);
      if (qualified) {
        bonus = pick();
        bonusRolls++;
        revealAt = t + 1.25;
        slots.push(first);
        say('Bonus roll…', 1.25);
      } else land(first);
    }
    pending = chain > 0;
    release = 0;
    nextDraft = t + 7;
    draw = 0;
    chase = false;
    nextLock = 0;
    if (previous === 10 && !dead) emit('escaped');
    trainer.save();
  }
  function combat(dt: number, turns: number) {
    const cuts = Math.floor(rev * blades()) - Math.floor((rev - turns) * blades());

    spawn -= turns;
    if (spawn <= 0 && turns > 0) {
      const heavy = room === 4 || room === 7 || boss();
      const shield = heavy && ctx.rng() < 0.48;
      const hp = shield ? 5 : room === 1 ? 1 : 2;
      enemies.push({ id: ++serial, x: boss() ? 0.71 : 1.04, hp, armor: shield, hit: -1, bleed: 0 });
      spawn = (room === 5 || room === 11 ? 1.55 : heavy ? 0.79 : 1.08) * (0.8 + ctx.rng() * 0.55);
    }
    for (const e of enemies) {
      e.x -= turns * approach();
      if (e.bleed && t >= e.bleed) {
        effect('break', e.x);
        hurt(e, 10);
      }
      if (e.x < 0.1 && e.hp > 0) e.hp = 0;
    }
    if (cuts > 0) {
      const range = cue.on ? 0.52 : 0.38;
      const target = enemies.find((e) => e.x < range && e.hp > 0);
      if (target) hurt(target, cue.on ? 2 : 1);
      if (room === 6) for (const e of enemies) if (e.x > 0.55 && e.x < 0.79) hurt(e, 2);
      if (litterUntil > t) blast('Wolf', 1);
      effect('slash', target?.x ?? 0.34, target ? 2 : 1);
      if (boss() && cue.on) armor = Math.max(0, armor - 0.002);
    }
    enemies = enemies.filter((e) => e.hp > 0);
    if (boss() && cue.on && !dead) {
      bossWork += dt;
      if (bossWork >= bossS() && armor <= 0 && room === 10 && sec >= 45) {
        dead = true;
        score += 2000;
        effect('boss', 0.81, 6);
        say('Archbishop slain', 4);
        emit('boss');
      }
    }
  }
  function update(dt: number) {
    if (t >= duration) return;
    t = Math.min(duration, t + dt);
    if (duration - t < 1e-6) t = duration;
    const next = Math.min(11, Math.floor((t + 1e-6) / 60));
    sec = Math.max(0, t - next * 60);
    if (next !== room) {
      finish(room);
      room = next;
      qualified = false;
      surge = 0;
      if (room === 3) nextDraft = t + 3;
    }
    cue = trainer.tick(room, sec, t, dt);
    fx = fx.filter((f) => t - f.at < 2.6);
    const input = ctx.input();
    if (nextDraft && t >= nextDraft) {
      nextDraft = 0;
      if (room !== 11) openDraft();
    }
    if (draft) {
      const left = input.paddleL,
        right = input.paddleR;
      if (input.pressed.has('left') || tap === 'left' || (armed && left > paddle())) choose(0);
      else if (input.pressed.has('right') || tap === 'right' || (armed && right > paddle())) choose(1);
      else if (t >= draft.until) choose(draft.rare ? 1 : 0);
      else if (Math.max(left, right) < paddle() / 2) armed = true;
    } else if (input.pressed.has('a') || tap === 'cast') cast(false);
    tap = undefined;
    if (cue.on) {
      onS += dt;
      shadow = Math.min(1, shadow + dt / chargeS());
      if (cue.kind === 'push' && !cue.settling) {
        surge += dt;
        if (!qualified && surge >= earnS()) {
          qualified = true;
          say(room === 7 ? 'Seal cracked' : 'Bonus earned');
          effect('pick', 0.22);
        }
      }
    }
    if (sec >= 42 && sec < 42 + dt && finishRooms.includes(room)) cast(true);
    if (room === 11 && sec > 55) cast(true);
    const crank = ctx.bike().crankRevs;
    const turns = cue.moving ? Math.max(0, crank - prevRev) : 0;
    prevRev = crank;
    rev += turns;
    combat(dt, turns);
    if (bonus && t >= revealAt) {
      const first = slots.pop()!;
      roll(bonus);
      const winner = bestThird(slots, first, bonus);
      spare = winner === first ? bonus : first;
      land(winner);
      bonus = undefined;
    }
    if (pending && !bonus) {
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
    if ((room === 4 || room === 10) && sec >= 33) {
      // Two special prey before a chase, clearly separate from the random third draw.
      if (!chase) {
        chase = true;
        slots = [];
        draw = 0;
      }
      if (cue.moving && nextLock < 2 && sec >= 33 + 6 * nextLock) {
        const lock: Soul = room === 4 ? 'Wolf' : (slots[0] ?? pick());
        roll(lock);
        land(lock);
        nextLock++;
      }
    } else if (cue.moving && !draft && !bonus) {
      draw += dt * (cue.on ? 1 : drawMiss());
      if (draw >= drawS()) {
        draw = 0;
        const soul = opening++ < 2 ? 'Wolf' : pick();
        roll(soul);
        land(soul);
      }
    }
    if (t === duration) ctx.resistance.clear('ripcord');
  }
  function snapshot() {
    const toPush = finishRooms.includes(room) && sec < 45;
    const countdown = toPush ? 45 - sec : 60 - sec;
    return {
      t,
      room,
      sec,
      cue,
      hooks: cue.hooks,
      rev,
      enemies,
      fx,
      slots,
      wheel,
      mods,
      draft,
      chain,
      pending,
      shadow,
      record,
      ready: ready(),
      rollFill: chase ? Math.min(1, surge / earnS()) : draw / drawS(),
      armor,
      dead,
      bossHp: dead ? 0 : Math.max(0.05, 1 - bossWork / bossS()),
      score,
      spare: spare && t < revealAt + 2.2 ? spare : undefined,
      bonus: !!bonus,
      seal,
      qualified,
      surge: Math.min(1, surge / earnS()),
      banner: t < bannerEnd ? banner : '',
      warning: countdown <= warning() && room < 11 ? (toPush ? 'push' : 'room') : '',
      countdown,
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
      return {
        gears: cue.sim,
        controls: draft
          ? [
              { button: 'left', label: draft.options[0], active: true },
              { button: 'right', label: draft.options[1], active: true },
            ]
          : [{ button: 'a', label: 'Afterimage', active: ready(), cooldown: { fill: shadow, ready: ready() } }],
        touchControls: [], // Full-size direct canvas targets for both the cast and the draft.
      };
    },
    summary: () => ({
      score,
      kills,
      rolls,
      triples,
      surges,
      bonusRolls,
      rips,
      casts,
      manual,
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
