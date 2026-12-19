import type { GameContext } from '../../../contracts';
import type { Hand, Mod } from './build';
import { climbs } from './course';
import type { RideCue } from './ride';
import type { Enemy, FxKind, Kind, SetPieceId, Soul, Stage } from './types';

// Enemies, spawning, damage and the kill chain. W1-C grows this toward the §7 `Combat` interface
// (tick/blade/apply/release); today `step` keeps the original order of one combat frame.

/** Spawn mix per set piece. Pieces without a row borrow the opening mix. */
const groups: Partial<Record<SetPieceId, readonly Kind[]>> = {
  bellyard: ['monk', 'monk', 'hound'],
  rooftops: ['monk', 'wraith'],
  kennel: ['hound', 'hound', 'knight'],
  market: ['brute', 'monk'],
  procession: ['knight', 'knight', 'brute'],
  ferry: ['wraith', 'monk'],
  mirror: ['hound', 'wraith'],
  foundry: ['brute', 'knight'],
  censer: ['monk', 'wraith'],
  archbishop: ['knight', 'wraith'],
  nave: ['hound', 'brute'],
  escape: ['hound', 'monk', 'wraith'],
};
/** Fragile fodder (1 HP) on this piece. */
const fragile: readonly SetPieceId[] = ['rooftops'];
/** Sparser waves on recovery pieces that need breathing room. */
const sparse: readonly SetPieceId[] = ['ferry', 'escape'];
/** The twin in the mirror hall cuts a second lane. */
const twin: readonly SetPieceId[] = ['mirror'];

export type CombatHost = {
  now(): number;
  stage(): Stage;
  cue(): RideCue;
  id(): number;
  effect(kind: FxKind, x: number, power?: number, soul?: Soul, foe?: Kind): void;
  score(n: number): void;
  say(message: string, s?: number): void;
  emit(type: string, data?: Record<string, string | number | boolean>): void;
};
export type Frame = { hand: Hand; slots: readonly Soul[]; mods: readonly Mod[]; burning: boolean; qualified: boolean };

export function createCombat(ctx: GameContext, host: CombatHost) {
  const num = ctx.tuning.num.bind(ctx.tuning);
  const bossS = num('bossHoldS', 79, 45, 98, 1);
  const speed = num('screensPerRev', 0.29, 0.15, 0.5, 0.01),
    spacing = num('enemySpacing', 0.18, 0.11, 0.3, 0.01);
  let enemies: Enemy[] = [];
  let travel = 0,
    velocity = 0,
    spawn = 0,
    chain = 0,
    kills = 0,
    armor = 1,
    bossWork = 0,
    dead = false;
  const boss = () => !dead && !!host.stage().boss;
  function hurt(e: Enemy, n: number) {
    if (e.hp <= 0) return;
    e.hp -= n;
    e.hit = host.now();
    if (e.hp <= 0) {
      kills++;
      host.score(e.armor ? 35 : 10);
      if (climbs(host.stage()) && host.cue().on) chain++;
      host.effect('kill', e.x, e.armor ? 2 : 1, undefined, e.kind);
    }
  }
  function blast(soul: Soul, power: number) {
    host.effect('spell', 0.21, power, soul);
    let left = soul === 'Wolf' ? 2 * power : 20;
    for (const e of enemies) {
      if (e.hp <= 0 || left <= 0) continue;
      if (soul === 'Blood') e.bleed = host.now() + 0.35;
      else hurt(e, power * (soul === 'Wolf' ? 5 : 2));
      left--;
    }
    if (boss()) armor = Math.max(0, armor - 0.011 * power);
    host.score(power * 15);
  }
  function step(dt: number, turns: number, cuts: number, f: Frame) {
    const cue = host.cue(),
      stage = host.stage(),
      t = host.now();
    const rush = cue.kind === 'push' || cue.kind === 'spin';
    const advance = turns * speed() * (rush ? 1.28 : cue.kind === 'easy' ? 0.83 : 1);
    travel += advance;
    velocity = advance / dt;
    spawn -= advance;
    if (spawn <= 0 && turns > 0) {
      const group = groups[stage.piece] ?? groups.bellyard!;
      const kind = group[Math.floor(ctx.rng() * group.length)];
      const shield = kind === 'knight' || kind === 'brute';
      const hp = shield ? 5 : fragile.includes(stage.piece) ? 1 : 2;
      enemies.push({ id: host.id(), x: boss() ? 0.7 : 1.045, hp, armor: shield, hit: -1, bleed: 0, kind });
      spawn = spacing() * (sparse.includes(stage.piece) ? 1.4 : rush ? 0.8 : 1) * (0.9 + ctx.rng() * 0.5);
    }
    for (const e of enemies) {
      e.x -= advance * (e.kind === 'hound' ? 1.18 : 1);
      if (e.bleed && t >= e.bleed) {
        host.effect('break', e.x);
        hurt(e, 10);
      }
      if (e.x < 0.09) e.hp = 0;
    }
    if (cuts > 0) {
      const reach = f.burning ? 0.72 : cue.on ? 0.44 : 0.34;
      const target = enemies.find((e) => e.x < reach && e.hp > 0);
      if (target) hurt(target, cue.on ? 3 : 1);
      for (const e of enemies) {
        if (twin.includes(stage.piece) && e.x > 0.55 && e.x < 0.79) hurt(e, 2);
        if (f.burning || (f.hand.count >= 3 && e.x < reach + 0.12)) hurt(e, f.burning ? 8 : 1);
      }
      if (f.mods.includes('Litter') && f.slots.filter((x) => x === 'Wolf').length >= 2 && target) blast('Wolf', 1);
      host.effect('slash', target?.x ?? 0.34, target ? 2 : 1);
      if (boss() && cue.on) armor = Math.max(0, armor - 0.002);
    }
    enemies = enemies.filter((e) => e.hp > 0);
    if (boss() && cue.on) {
      bossWork += dt;
      // Only the final chase's surge can land the killing blow.
      if (bossWork >= bossS() && armor <= 0 && f.qualified) {
        dead = true;
        host.score(2000);
        host.effect('boss', 0.81, 6);
        host.say('Archbishop slain', 3);
        host.emit('boss');
      }
    }
  }
  return {
    step,
    hurt,
    blast,
    boss,
    /** Damage everything on screen (Rip and sacrifice). */
    hurtAll(n: number) {
      for (const e of enemies) hurt(e, n);
    },
    breakArmor(n: number) {
      if (boss()) armor = Math.max(0, armor - n);
    },
    resetChain() {
      chain = 0;
    },
    get enemies(): readonly Enemy[] {
      return enemies;
    },
    get travel() {
      return travel;
    },
    get velocity() {
      return velocity;
    },
    get chain() {
      return chain;
    },
    get kills() {
      return kills;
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
