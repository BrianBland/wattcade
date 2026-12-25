import { describe, expect, it } from 'vitest';
import { createGameSession, NullInput, testProfile } from '../../../core';
import { module } from '../index';
import { makeWeapon, WEAPON_CLASS_NAMES, type Element, type WeaponStyle } from '../sim/loot';
import { describeWeaponDelta } from '../sim/lootOffer';
import { computeTreeMods } from '../sim/skillTree';
import { aimStrike, STRIKE_COLORS, STRIKE_SHAPE, strikePower, strikeReach, type StrikeCfg } from '../sim/strike';
import type { DungeonSnapshot } from '../sim/types';

const STYLES = Object.keys(WEAPON_CLASS_NAMES) as WeaponStyle[];
const mid = () => 0.5;
const cfg: StrikeCfg = { spinRadius: 3.5, pierceLen: 9, pierceHalf: 0.6, blastLen: 5, blastHalf: Math.PI / 4, burstRange: 7, burstRadius: 2.5 };
const foe = (id: number, x: number, y: number) => ({ id, x, y, r: 0.4 });
const ids = (a: ReturnType<typeof aimStrike<ReturnType<typeof foe>>>) => a?.hits.map((e) => e.id).sort();

describe('Strike shapes (pure)', () => {
  it('is worth about the same with every weapon family, though their shots differ widely', () => {
    const ws = STYLES.map((s) => makeWeapon(mid, 1, 0, s)), shots = ws.map((w) => w.dmg * w.count), power = ws.map(strikePower);
    expect(Math.max(...shots) / Math.min(...shots)).toBeGreaterThan(5); // the old per-shot Strike followed this
    expect(Math.max(...power) / Math.min(...power)).toBeLessThan(1.2);
    const w = makeWeapon(mid, 1, 0, 'bolt'); // shrine upgrades are already in the hero's damage: never counted twice
    expect(strikePower({ ...w, plus: 5 })).toBeCloseTo(strikePower(w), 9);
  });

  it('spin hits all around, pierce runs a line, blast fans out, burst goes off on the target', () => {
    const E = foe(1, 3, 0), behind = foe(2, -3, 0), far = foe(3, 8, 0.3), side = foe(4, 3, 2.6);
    const pool = [E, behind, far, side];
    expect(ids(aimStrike('spin', cfg, 0, 0, [E, behind, far]))).toEqual([1, 2]);
    expect(ids(aimStrike('pierce', cfg, 0, 0, pool))).toEqual([1, 3]);
    expect(ids(aimStrike('blast', cfg, 0, 0, pool))).toEqual([1, 4]);
    const burst = aimStrike('burst', cfg, 0, 0, [E, behind, far, foe(5, 5, 0)])!;
    expect(ids(burst)).toEqual([1, 5]);
    expect([burst.cx, burst.cy]).toEqual([3, 0]);
  });

  it('keeps the charge when nobody is in reach, and reach grows only where the shape does', () => {
    for (const shape of ['spin', 'pierce', 'blast', 'burst'] as const) {
      const reach = strikeReach(shape, cfg);
      expect(aimStrike(shape, cfg, 0, 0, [foe(1, reach + 0.3, 0)])).not.toBeNull(); // its edge is inside
      expect(aimStrike(shape, cfg, 0, 0, [foe(1, reach + 0.5, 0)])).toBeNull();
      expect(aimStrike(shape, cfg, 0, 0, [])).toBeNull();
    }
    expect(strikeReach('spin', cfg, 1.75)).toBeCloseTo(3.5 * 1.75);
    expect(strikeReach('burst', cfg, 1.75)).toBe(7);
    expect(ids(aimStrike('pierce', cfg, 0, 0, [foe(1, 3, 0), foe(2, 5, 1.3)]))).toEqual([1]);
    expect(ids(aimStrike('pierce', cfg, 0, 0, [foe(1, 3, 0), foe(2, 5, 1.3)], null, 1.75))).toEqual([1, 2]);
  });

  it('aims at the nearest enemy, unless an Exposed boss is also in reach', () => {
    const minion = foe(1, -2, 0), boss = foe(2, 5, 0), away = foe(3, 40, 0);
    expect(aimStrike('pierce', cfg, 0, 0, [minion, boss])!.hits[0].id).toBe(1);
    expect(aimStrike('pierce', cfg, 0, 0, [minion, boss], boss)!.hits[0].id).toBe(2);
    expect(aimStrike('pierce', cfg, 0, 0, [minion, away], away)!.hits[0].id).toBe(1);
  });

  it('Magma Slam widens Strike by the amounts its card promises', () => {
    const at = (rank: number) => computeTreeMods('grimpeur', { g_c_t3b: rank }, { cadence: 80, powerZone: 2, sprinting: false, firedUp: false, climbing: false }).strikeWiden;
    expect([at(0), at(1), at(2)]).toEqual([1, 1.45, 1.75]);
  });

  it('the loot card names the new Strike only when a swap changes it', () => {
    const w = (s: WeaponStyle) => makeWeapon(mid, 1, 0, s), texts = (a: WeaponStyle, b: WeaponStyle) => describeWeaponDelta(w(a), w(b)).map((d) => d.text);
    expect(texts('arrow', 'bolt')).toContain('STRIKE PIERCE');
    expect(texts('orb', 'bolt').some((t) => t.startsWith('STRIKE'))).toBe(false);
  });
});

/** Rides until the hero is in a fight, holding `base`/`element` (the snapshot carries the live weapon object). */
function fightWith(base: WeaponStyle, element: Element, near = 1) {
  const s = createGameSession({ game: module, profile: testProfile(), input: new NullInput(), fake: { script: 'z2' }, seed: 5, simOpts: { skipCamp: true, autopilot: true, invulnerable: true, skills: 'none' } });
  const snap = () => s.sim.snapshot() as DungeonSnapshot;
  s.step(1);
  for (let i = 0; i < 30 * 240; i++) {
    const c = snap();
    if (c.actions.find((a) => a.id === 'strike')!.usable && !c.boss && !c.frozen && c.enemies.filter((e) => Math.hypot(e.x - c.player.x, e.y - c.player.y) < 3.2).length >= near) {
      Object.assign(c.weapon, makeWeapon(mid, 1, 0, base), { element, dmg: 0.01 }); // too weak to kill, so the effects stay readable
      return { s, snap, before: snap() };
    }
    s.step(1);
  }
  throw new Error('no fight found');
}

describe('Strike follows the weapon in hand (sim)', () => {
  it('fires the right shape and colour for each shape of weapon, with the matching cue and event', () => {
    const oneEach = [...new Map(STYLES.map((s) => [STRIKE_SHAPE[s], s])).values()];
    expect(oneEach).toHaveLength(4);
    for (const base of oneEach) {
      const { s, snap } = fightWith(base, 'normal');
      s.sim.receive!({ type: 'action', id: 'strike' }); s.step(1);
      const c = snap(), fx = c.fx.find((f) => f.kind === 'strike');
      expect(fx, base).toMatchObject({ shape: STRIKE_SHAPE[base], style: base, color: STRIKE_COLORS.normal });
      expect(c.actions.find((a) => a.id === 'strike')!.ready, base).toBeLessThan(0.1);
      expect(c.cues.some((q) => q.name === 'strike'), base).toBe(true);
      const ev = s.finish().events.filter((e) => e.type === 'action').at(-1)!;
      expect(ev.data, base).toMatchObject({ id: 'strike', shape: STRIKE_SHAPE[base] });
      expect((ev.data as { hits: number }).hits, base).toBeGreaterThan(0);
    }
  });

  it('gives every element its own effect: fire and venom linger, frost slows longer, arcane gathers, storm jumps', () => {
    const run = (el: Element, seconds: number) => {
      const { s, snap, before } = fightWith('axe', el, 2);
      s.sim.receive!({ type: 'action', id: 'strike' }); s.step(1);
      const hit = snap(), hurt = hit.enemies.filter((e) => e.hurt < 0.05).map((e) => e.id);
      expect(hurt.length, el).toBeGreaterThan(0);
      const spread = (c: DungeonSnapshot) => { const near = c.enemies.filter((e) => hurt.includes(e.id)), t = near[0]; return Math.max(...near.map((e) => Math.hypot(e.x - t.x, e.y - t.y))); };
      for (const _ of hurt) hit.weapon.element = 'normal'; // later shots must not re-apply the element
      s.step(Math.round(seconds * 30));
      const later = snap().enemies.filter((e) => hurt.includes(e.id));
      return { dot: hit.enemies.some((e) => e.dot), slowLater: later.some((e) => e.slowed), chain: hit.fx.some((f) => f.kind === 'chain'), well: hit.fx.some((f) => f.kind === 'levelup' && f.color === '#c77dff'), pulled: spread(before) - spread(hit) };
    };
    const plain = run('normal', 3);
    expect(plain).toMatchObject({ dot: false, slowLater: false, chain: false, well: false });
    expect(run('fire', 0).dot).toBe(true);
    expect(run('venom', 0).dot).toBe(true);
    expect(run('frost', 3).slowLater).toBe(true);
    expect(run('storm', 0).chain).toBe(true);
    const arcane = run('arcane', 0);
    expect(arcane.well).toBe(true);
    expect(arcane.pulled).toBeGreaterThan(plain.pulled);
  });
});
