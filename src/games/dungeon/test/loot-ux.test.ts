import { describe, expect, it } from 'vitest';
import { createGameSession, makeRng, testProfile, TuningRegistry } from '../../../core';
import { PadInput } from './padInput';
import { module } from '../index';
import { makeGear, makeUnique, makeWeapon, starterWeapon } from '../sim/loot';
import { describeGearDelta, describeWeaponDelta, evaluateLootOffer } from '../sim/lootOffer';
import type { DungeonSnapshot } from '../sim/types';

describe('lootOffer (pure)', () => {
  it('computes stat deltas for weapons and gear', () => {
    const base = starterWeapon();
    const strong = makeWeapon(makeRng(7), 5, 3, 'arrow');
    const deltas = describeWeaponDelta(strong, base);
    expect(deltas.some((d) => d.text.startsWith('PWR +') && d.tone === 'good')).toBe(true);

    const g0 = makeGear(makeRng(3), 1, 0, 'armor');
    const g1 = makeGear(makeRng(4), 6, 3, 'armor');
    const gd = describeGearDelta(g1, g0);
    expect(gd.some((d) => d.text.startsWith('HP +') && d.tone === 'good')).toBe(true);
  });

  it('defaults upgrades to equip, interesting sidegrades/uniques to drop, and auto-sells weak trash', () => {
    const cur = makeWeapon(makeRng(9), 6, 3, 'bolt');
    const upg = makeWeapon(makeRng(10), 8, 4, 'bolt');
    const junk = makeWeapon(makeRng(11), 1, 0, 'bolt');
    const uniq = makeUnique(makeRng(12), 4);

    const upgOffer = evaluateLootOffer(upg, cur, 50, 'rouleur');
    expect(upgOffer?.defaultChoice).toBe('equip');

    expect(evaluateLootOffer(junk, cur, 10, 'rouleur')).toBeNull();

    const uniqOffer = evaluateLootOffer(uniq, upg, 80, 'rouleur');
    expect(uniqOffer).not.toBeNull();
    expect(uniqOffer!.deltas.length).toBeGreaterThan(0);
  });
});

describe('Loot Choice UX & contextual Y (sim)', () => {
  function setupHuman(seed = 5) {
    const reg = new TuningRegistry({ profileId: `loot-ux-${seed}` });
    reg.applyDefaults('dungeon', { itemDropPct: { d: 100 }, lootPromptS: { d: 4 } });
    const pad = new PadInput();
    const s = createGameSession({ game: module, profile: testProfile(), input: pad, fake: { script: 'z2' }, seed, simOpts: { skipCamp: true, invulnerable: true }, tuningRegistry: reg });
    return { s, pad, snap: () => s.sim.snapshot() as DungeonSnapshot };
  }

  it('opens a non-blocking Loot Choice card with stat deltas, switches Y HUD label, and lets Y flip the default choice', () => {
    const { s, pad, snap } = setupHuman(5);
    let offer: NonNullable<DungeonSnapshot['lootOffer']> | null = null;
    for (let i = 0; i < 30 * 120 && !offer; i++) {
      s.step(1);
      offer = snap().lootOffer ?? null;
    }
    expect(offer).not.toBeNull();
    expect(offer!.deltas.length).toBeGreaterThan(0);
    expect(offer!.leftS).toBeGreaterThan(0);

    // Contextual Y button reflects the opposite of the default choice
    const hudY = s.sim.hud!().controls!.find((c) => c.button === 'y')!;
    expect(hudY.active).toBe(true);
    expect(hudY.shortLabel).toBe(offer!.defaultChoice === 'equip' ? 'Drop' : 'Equip');

    const coinsBefore = snap().player.coins;
    const defEquip = offer!.defaultChoice === 'equip';

    // Pressing Y chooses the alternate (non-default) option and closes the offer without firing Rally
    pad.press('y');
    s.step(1);
    expect(snap().lootOffer).toBeNull();
    expect(snap().player.rallied).toBe(false);
    if (defEquip) expect(snap().player.coins).toBeGreaterThan(coinsBefore);
  });

  it('automatically takes the default choice when the countdown expires, and accepts direct touch lootChoice', () => {
    const { s, snap } = setupHuman(7);
    let offer: NonNullable<DungeonSnapshot['lootOffer']> | null = null;
    for (let i = 0; i < 30 * 120 && !offer; i++) {
      s.step(1);
      offer = snap().lootOffer ?? null;
    }
    expect(offer).not.toBeNull();
    const offerId = offer!.id;

    // Wait out the 4 s countdown -> auto-resolves
    s.step(30 * 5);
    expect(snap().lootOffer?.id).not.toBe(offerId);

    // Wait for next offer and resolve via direct receive({ type: 'lootChoice' })
    let offer2: NonNullable<DungeonSnapshot['lootOffer']> | null = null;
    for (let i = 0; i < 30 * 120 && !offer2; i++) {
      s.step(1);
      offer2 = snap().lootOffer ?? null;
    }
    expect(offer2).not.toBeNull();
    s.sim.receive?.({ type: 'lootChoice', choice: 'drop' });
    s.step(1);
    expect(snap().lootOffer).toBeNull();
  });
});
