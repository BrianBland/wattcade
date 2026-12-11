import { describe, expect, it } from 'vitest';
import type { Button, InputState, Profile } from '../../../contracts';
import { createGameSession, runHeadless, testProfile, type InputSource } from '../../../core';
import { module } from '../index';
import { scenarios } from '../scenarios';
import { SPECIALS } from '../sim/data';
import { equivalence, fmtJ, genCost, kardashev, DEFAULT_ECON } from '../sim/econ';
import type { HamsterSave, HamsterSnapshot } from '../sim/sim';
import { burstEventCopy } from '../render/renderer';

class Pad implements InputSource {
  private queue: Button[] = [];
  private s: InputState = { held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 0, source: 'script' };
  press(b: Button) { this.queue.push(b); }
  beginTick() { this.s = { ...this.s, pressed: new Set(this.queue.splice(0, 1)) }; }
  state() { return this.s; }
}
function session(opts: { gameData?: unknown; simOpts?: Record<string, unknown>; script?: string } = {}) {
  const pad = new Pad();
  const profile = testProfile({ gameData: opts.gameData ? { hamster: opts.gameData } : {} });
  let saved: unknown;
  const s = createGameSession({ game: module, profile, input: pad, seed: 3, fake: { script: opts.script ?? 'z2' }, simOpts: opts.simOpts, onSave: (d) => { saved = d; } });
  return { s, pad, snap: () => s.sim.snapshot() as HamsterSnapshot, saved: () => saved as HamsterSave };
}
const secs = (n: number) => Math.round(n * 30);

describe('hamster econ', () => {
  it('formats and rates', () => {
    expect(fmtJ(0)).toBe('0 J');
    expect(fmtJ(1500)).toBe('1.50 kJ');
    expect(fmtJ(3.8e26)).toBe('380 YJ');
    expect(fmtJ(2e40)).toMatch(/e40 J$/);
    expect(kardashev(1e6)).toBeCloseTo(0);
    expect(kardashev(1e26)).toBeCloseTo(2);
    expect(equivalence(2000)).toBe('≈ 2.0 toasters');
    expect(genCost(DEFAULT_ECON, 0, 0, 10)).toBeCloseTo(450 * (1.22 ** 10 - 1) / 0.22);
  });
});

describe('hamster sim', () => {
  it('jumps to the newest revealed generator without buying or moving another tab', () => {
    const { s, pad, snap } = session({ gameData: { v: 1, gens: [20, 5, 1], bank: 1e7, unlocks: ['upgrades'] } });
    s.step(secs(5)); pad.press('up'); s.step(1);
    const newest = snap().items.filter(it => !it.locked).length - 1;
    expect(snap().row).toBeLessThan(newest);
    const owned = snap().totalOwned, buySeq = snap().buySeq;
    s.sim.receive!({ type: 'latest' }); s.step(1);
    expect(snap().row).toBe(newest); expect(snap().totalOwned).toBe(owned); expect(snap().buySeq).toBe(buySeq);
    s.sim.receive!({ type: 'tab', i: 1 }); s.step(1);
    const row = snap().row;
    s.sim.receive!({ type: 'latest' }); s.step(1);
    expect(snap().tab).toBe('upgrades'); expect(snap().row).toBe(row);
  });
  it('keeps native row purchases and tab selection usable without duplicated touch buttons', () => {
    const { s, snap } = session({ gameData: { v: 1, gens: [0], bank: 0, unlocks: ['upgrades'] } }); s.step(secs(10));
    expect(s.sim.hud!().touchControls).not.toContain('a');
    const owned = snap().gens[0].owned;
    s.sim.receive!({ type: 'row', i: 0 }); s.step(1);
    expect(snap().gens[0].owned).toBe(owned + 1);
    const i = snap().tabs.findIndex(t => t.id === 'upgrades');
    s.sim.receive!({ type: 'tab', i }); s.step(1);
    expect(snap().tab).toBe('upgrades');
    expect(s.sim.hud!().touchControls).not.toContain('b');
    expect(s.sim.hud!().controls!.find(c => c.button === 'a')).toBeDefined();
  });
  it('pedaling earns energy; A buys a hamster; hamsters need cadence', () => {
    const { s, pad, snap } = session();
    s.step(secs(10));
    expect(snap().bank).toBeGreaterThan(400);
    pad.press('a'); s.step(1);
    expect(snap().gens[0].owned).toBe(1);
    expect(snap().hamRate).toBeGreaterThan(0);
  });
  it('idle: hamsters refuse to run without you', () => {
    const { s, snap } = session({ script: 'idle', gameData: { v: 1, gens: [50], bank: 0 } });
    s.step(secs(30));
    expect(snap().rate).toBe(0);
    expect(snap().unionOn).toBe(false);
  });
  it('fast cadence wakes hamsters within 0.5 s of pedaling instead of waiting on 3 s cadence smoothing', () => {
    const { s, snap } = session({ script: 'idle', gameData: { v: 1, gens: [10], bank: 0 } });
    s.step(secs(5));
    expect(snap().unionOn).toBe(false);
    // Start pedaling abruptly from 0 -> 85 rpm: cadence3s lags behind, but fastCadence wakes unionOn quickly.
    s.fakeBike!.useScript({ name: 'go', description: '', cadence: () => 85, powerFtp: () => 0.65 });
    s.step(secs(0.5));
    expect(s.ctx.bike().cadence3s).toBeLessThan(35);
    expect(snap().unionOn).toBe(true);
    expect(snap().cadence).toBeGreaterThanOrEqual(35);
    expect(snap().hamRate).toBeGreaterThan(0);
  });
  it('Mind-Numbing builds in steady Z2', () => {
    const { s, snap } = session();
    s.step(secs(240));
    expect(snap().mono).toBeGreaterThan(1.8);
  });
  it('saves and restores the empire', () => {
    const a = session({ simOpts: { preset: { gens: [5, 2] } } });
    a.s.step(secs(5)); a.s.sim.dispose?.();
    const save = a.saved();
    expect(save.gens.slice(0, 2)).toEqual([5, 2]);
    const b = session({ gameData: save });
    expect(b.snap().gens[0].owned).toBe(5);
    expect(b.snap().tabs.map((t) => t.id)).toContain('market');
  });
  it('black market: injecting seeds boosts output', () => {
    const { s, pad, snap } = session({ gameData: { v: 1, gens: [10, 5], bank: 1e6, unlocks: ['market', 'upgrades'] } });
    s.step(secs(5));
    const before = snap().rate;
    pad.press('right'); pad.press('right'); s.step(3);
    expect(snap().tab).toBe('market');
    pad.press('a'); s.step(secs(1));
    expect(snap().effects.some((e) => e.id === 'seeds')).toBe(true);
    expect(snap().rate).toBeGreaterThan(before * 1.3);
  });
  it('reincarnation needs a double press and grants seeds', () => {
    const { s, pad, snap } = session({ gameData: { v: 1, gens: [10], bank: 0, life: 8e27, unlocks: ['rebirth'] } });
    s.step(2);
    const idx = snap().tabs.findIndex((t) => t.id === 'rebirth');
    for (let i = 0; i < idx; i++) pad.press('right');
    s.step(idx + 1);
    pad.press('a'); s.step(2);
    expect(snap().armed).toBe(true);
    pad.press('a'); s.step(2);
    expect(snap().seeds).toBe(2);
    expect(snap().gens[0].owned).toBe(0);
  });
});

describe('buy ×10 price', () => {
  it('quotes what B actually charges, and only says affordable when it is', () => {
    const { s, pad, snap } = session({ gameData: { v: 1, gens: [3], bank: 1e7, upg: ['sp:wholesale'] } });
    s.step(1);
    s.sim.receive!({ type: 'tab', i: 0 }); s.step(1);
    if (snap().row !== 0) { s.sim.receive!({ type: 'row', i: 0 }); s.step(1); }
    const owned = snap().gens[0].owned;
    const ten = snap().items[0].ten!;
    expect(ten.cost).toBeCloseTo(genCost(DEFAULT_ECON, 0, owned, 10, 0.9));
    expect(ten.can).toBe(true);
    const bank = snap().bank;
    pad.press('b'); s.step(1);
    expect(snap().gens[0].owned).toBe(owned + 10);
    expect(bank - snap().bank).toBeCloseTo(ten.cost, -2); // less the energy earned that tick
    const poor = session({ gameData: { v: 1, gens: [3], bank: 0 } });
    poor.s.step(1);
    expect(poor.snap().items[0].ten!.can).toBe(false);
  });
});

describe('wholesale seed contract', () => {
  it('retires Middle Manager and offers Wholesale Seed Contract in era 1', () => {
    expect(SPECIALS.map((sp) => sp.id)).not.toContain('manager');
    expect(SPECIALS.find((sp) => sp.id === 'wholesale')).toMatchObject({ era: 1 });
    const { s, snap } = session({ script: 'idle', gameData: { v: 1, gens: [1, 0, 0, 1], bank: 1e12, unlocks: ['upgrades'] } });
    s.step(2);
    s.sim.receive!({ type: 'tab', i: snap().tabs.findIndex((t) => t.id === 'upgrades') }); s.step(1);
    const names = snap().items.map((it) => it.name);
    expect(names).not.toContain('Middle Manager Hamster');
    expect(names).toContain('Wholesale Seed Contract');
  });

  it('discounts only ×10 generator buys, not singles', () => {
    const owned = 10;
    const { s, pad, snap } = session({
      script: 'idle',
      gameData: { v: 1, gens: [owned], bank: 1e7, upg: ['sp:wholesale'] },
    });
    s.step(1);
    // Newest revealed row is not gen 0; select hamsters without buying.
    if (snap().row !== 0) { s.sim.receive!({ type: 'row', i: 0 }); s.step(1); }
    expect(snap().row).toBe(0);

    const beforeA = snap().bank;
    pad.press('a'); s.step(1);
    expect(snap().gens[0].owned).toBe(owned + 1);
    expect(beforeA - snap().bank).toBeCloseTo(genCost(DEFAULT_ECON, 0, owned, 1), 6);

    const ownedAfter = snap().gens[0].owned;
    const beforeB = snap().bank;
    pad.press('b'); s.step(1);
    expect(snap().gens[0].owned).toBe(ownedAfter + 10);
    expect(beforeB - snap().bank).toBeCloseTo(genCost(DEFAULT_ECON, 0, ownedAfter, 10) * 0.9, 6);
  });

  it('×10 generator buys stay full price without the contract', () => {
    const owned = 10;
    const { s, pad, snap } = session({ script: 'idle', gameData: { v: 1, gens: [owned], bank: 1e7 } });
    s.step(1);
    if (snap().row !== 0) { s.sim.receive!({ type: 'row', i: 0 }); s.step(1); }
    const before = snap().bank;
    pad.press('b'); s.step(1);
    expect(snap().gens[0].owned).toBe(owned + 10);
    expect(before - snap().bank).toBeCloseTo(genCost(DEFAULT_ECON, 0, owned, 10), 6);
  });

  it('loads a legacy sp:manager save, drops the key, and does not autobuy generators', () => {
    const gens = [20, 5, 2, 1];
    const { s, snap, saved } = session({
      script: 'idle',
      gameData: { v: 1, gens, bank: 1e12, upg: ['sp:manager', 'sp:zen'], unlocks: ['upgrades'] },
    });
    s.step(secs(8)); // several autoBuy ticks (every 2 s)
    expect(snap().gens.slice(0, gens.length).map((g) => g.owned)).toEqual(gens);
    s.sim.dispose?.();
    expect(saved().upg).not.toContain('sp:manager');
    expect(saved().upg).toContain('sp:zen');
  });
});

describe('hamster zone & cadence targets', () => {
  const rider = (cadence: number, ftp: number) => ({ name: 't', description: '', cadence: () => cadence, powerFtp: () => ftp });
  function ride(cadence: number, ftp: number, hr: number | null, unlocks: string[], power?: Profile['power']) {
    const events: string[] = [];
    const profile = testProfile({ gameData: { hamster: { v: 1, gens: [10], bank: 0, unlocks } }, ...(power ? { power } : {}) });
    const s = createGameSession({ game: module, profile, input: new Pad(), seed: 3, fake: { script: 'idle' }, onEmit: (e) => events.push(`${e.type}:${(e.data as any)?.completed ?? ''}`) });
    s.fakeBike!.useScript(rider(cadence, ftp));
    s.fakeBike!.manual.hr = hr;
    return { s, events, snap: () => s.sim.snapshot() as HamsterSnapshot };
  }
  it('golden hamster is judged on power even when HR sits in Z1', () => {
    const { s, events, snap } = ride(90, 1.0, 100, ['golden']);
    let sawPowerTarget = false;
    for (let i = 0; i < 70 && !events.includes('goldenHamster:'); i++) {
      s.step(secs(1));
      if (snap().golden) {
        expect(s.ctx.bike().effortZone).toBe(1); // HR zone: nowhere near Z4
        sawPowerTarget ||= s.sim.hud!().targetZone?.source === 'power';
      }
    }
    expect(sawPowerTarget).toBe(true);
    expect(events).toContain('goldenHamster:');
  });
  it('with a power profile, the golden hamster asks for a real sprint (personal watts)', () => {
    const effort = (w: number) => ({ allTime: { w, at: 1, gameId: 'x' }, recent: [{ w, at: 1, gameId: 'x' }] });
    const sprinter: Profile['power'] = { v: 1, rides: 1, lastRideAt: 1, bests: { '5': effort(700), '15': effort(600) } };
    const go = (ftp: number) => {
      const r = ride(90, ftp, 100, ['golden'], sprinter);
      let label = '';
      for (let i = 0; i < 70 && !r.events.includes('goldenHamster:'); i++) { r.s.step(secs(1)); if (r.snap().golden) label = r.s.sim.hud!().targetZone?.label ?? label; }
      return { caught: r.events.includes('goldenHamster:'), label };
    };
    const easy = go(1.0); // Z4 was enough before; not for this sprinter (target capped at 1.6 FTP = 320 W)
    expect(easy.caught).toBe(false);
    expect(easy.label).toContain('320 W+');
    expect(go(1.7).caught).toBe(true);
  });
  it('golden event snapshot and card copy reflect personal watt targets and live on-target status', () => {
    const effort = (w: number) => ({ allTime: { w, at: 1, gameId: 'x' }, recent: [{ w, at: 1, gameId: 'x' }] });
    const sprinter: Profile['power'] = { v: 1, rides: 1, lastRideAt: 1, bests: { '5': effort(700), '15': effort(600) } };
    // Positive baseline without a power profile: Z4 (1.0 FTP) counts as on-target with Z4+ copy.
    const base = ride(90, 1.0, 100, ['golden']);
    base.s.step(secs(42));
    const baseG = base.snap().golden!;
    expect(baseG).toBeTruthy();
    expect(baseG.targetW).toBeNull();
    expect(baseG.active).toBe(true);
    expect(burstEventCopy('golden', baseG, base.snap().hardZone)).toMatchObject({ onTarget: true });
    expect(burstEventCopy('golden', { ...baseG, active: false }, 2).sub).toContain('Power Z4+');

    // With sprinter power profile: Z4 (1.0 FTP = 200 W) is NOT on target for 320 W+, so card shows 320 W+ instead of ON TARGET!
    const below = ride(90, 1.0, 100, ['golden'], sprinter);
    below.s.step(secs(42));
    const belowG = below.snap().golden!;
    expect(below.snap().hardZone).toBe(4);
    expect(belowG.targetW).toBe(320);
    expect(belowG.active).toBe(false);
    const belowCard = burstEventCopy('golden', belowG, below.snap().hardZone);
    expect(belowCard.onTarget).toBe(false);
    expect(belowCard.sub).toContain('320 W+');
    expect(belowCard.sub).toContain('0/6s');

    // Above personal target (1.7 FTP = 340 W): onTarget flips true and progress advances.
    const above = ride(90, 1.7, 100, ['golden'], sprinter);
    above.s.step(secs(42));
    const aboveG = above.snap().golden!;
    expect(aboveG.targetW).toBe(320);
    expect(aboveG.active).toBe(true);
    const aboveCard = burstEventCopy('golden', aboveG, above.snap().hardZone);
    expect(aboveCard.onTarget).toBe(true);
    expect(aboveCard.sub).toContain('ON TARGET');
  });
  it('the Z2 grind keeps the profile zone source', () => {
    const { s } = ride(90, 0.65, 130, []);
    s.step(secs(5));
    expect(s.sim.hud!().targetZone).toMatchObject({ min: 2, max: 2 });
    expect(s.sim.hud!().targetZone?.source).toBeUndefined();
  });
  it('spin class: high cadence aces it, low cadence does not', () => {
    const fast = ride(100, 0.6, null, ['spin']);
    fast.s.step(secs(400));
    expect(fast.events).toContain('spinClass:true');
    const slow = ride(80, 0.6, null, ['spin']);
    let tc: unknown;
    for (let i = 0; i < 400 && !slow.events.some((e) => e.startsWith('spinClass')); i++) { slow.s.step(secs(1)); if (slow.snap().spin) tc = slow.s.sim.hud!().targetCadence; }
    expect(tc).toMatchObject({ min: 95 });
    expect(slow.events).toContain('spinClass:false');
    expect(slow.events).not.toContain('spinClass:true');
  });
});

describe('hamster scenarios (runHeadless)', () => {
  for (const sc of scenarios) {
    it(sc.name, () => {
      const r = runHeadless({ game: module, script: sc.script, minutes: sc.minutes, seed: sc.seed, simOpts: sc.simOpts });
      expect(sc.assert(r.summary, r.stats, r), JSON.stringify(r.summary)).toEqual([]);
    }, 60_000);
  }
  it('is deterministic', () => {
    const a = runHeadless({ game: module, script: 'mash', minutes: 5, seed: 9, simOpts: { autopilot: true } }).summary;
    const b = runHeadless({ game: module, script: 'mash', minutes: 5, seed: 9, simOpts: { autopilot: true } }).summary;
    expect(a).toEqual(b);
  });
});
