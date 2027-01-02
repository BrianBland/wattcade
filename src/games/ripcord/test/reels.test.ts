import { describe, expect, it } from 'vitest';
import { createGameSession, testProfile, DataHub } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { resolve } from '../sim/build';
import type { State } from '../sim/game';
import { anticipation, brakeAt, passTimes, reelPos, reelSpeed, runesFor, stripFor, timeAt, type Reel } from '../sim/reel';
import type { Soul } from '../sim/types';

const SOULS: Soul[] = ['Maw', 'Blood', 'Volt', 'Siren'];
const reel = (over: Partial<Reel> = {}): Reel => ({
  id: 1,
  index: 0,
  kind: 'roll',
  start: 10,
  stop: 10.9,
  strip: [],
  land: runesFor(0.9),
  stake: 0,
  ...over,
});

describe('RIPCORD reel math', () => {
  it('kicks back, blurs, then crawls into the stop and lands exactly on the outcome', () => {
    const r = reel();
    expect(reelPos(r, r.start)).toBe(0);
    expect(reelPos(r, r.start + 0.035)).toBeLessThan(-0.05); // the lever-pull jolt back
    expect(reelPos(r, r.stop)).toBeCloseTo(r.land, 9);
    expect(reelPos(r, r.stop + 5)).toBeCloseTo(r.land, 9);
    let last = -1,
      peak = 0;
    // The kick is visible: it holds the strip back for 4–5 frames at 30 fps.
    expect(timeAt(r, 0.01) - r.start).toBeGreaterThan(0.12);
    for (let t = timeAt(r, 0.01); t <= r.stop; t += 0.01) {
      const p = reelPos(r, t);
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
      peak = Math.max(peak, reelSpeed(r, t));
    }
    // A blur, but about half a rune per 30 fps frame, so each rune stays a smeared rune shape.
    expect(peak).toBeGreaterThan(12);
    expect(peak).toBeLessThan(20);
    expect(reelSpeed(r, r.stop - 0.01)).toBeLessThan(4); // every late rune is readable
    for (const p of [1, 5, r.land - 1]) expect(reelPos(r, timeAt(r, p))).toBeCloseTo(p, 6);
  });

  it('ticks once per rune, the gaps widening toward the stop', () => {
    const r = reel();
    const ticks = passTimes(r);
    expect(ticks).toHaveLength(r.land);
    expect(ticks.at(-1)).toBe(r.stop);
    for (let i = 3; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1]).toBeGreaterThan(ticks[i - 1] - ticks[i - 2] - 1e-6);
    // The last rune perceptibly crawls in (about a fifth of a second), the first ones are a blur.
    expect(ticks.at(-1)! - ticks.at(-2)!).toBeGreaterThan(0.17);
    expect(ticks[2] - ticks[1]).toBeLessThan(0.08);
  });

  it('a plain reroll spins (a held blur), never a flip; every kick lasts four frames', () => {
    const frames = (d: number, stake: 0 | 3 | 4 = 0) => {
      const r = reel({ stop: 10 + d, land: runesFor(d, stake), stake });
      const v: number[] = [];
      for (let t = 10; t < r.stop; t += 1 / 30) v.push(reelSpeed(r, t));
      return v;
    };
    const plain = frames(0.9);
    // Iter 3 held top speed for 5 frames: it read as a flip. Now the blur holds about 12.
    expect(plain.filter((v) => v > 14).length).toBeGreaterThanOrEqual(10);
    // Straight from the kick into the blur: at most one frame between the kick and top speed.
    const firstFwd = plain.findIndex((v) => v > 0);
    expect(plain[firstFwd + 1]).toBeGreaterThan(14);
    // The kick back reads on a reroll and on the shortest jackpot spin.
    for (const d of [0.9, 0.45]) expect(frames(d).filter((v) => v < 0).length).toBeGreaterThanOrEqual(4);
  });

  it('crawls longer and slower when the reel can complete a set', () => {
    const lastThree = (stake: 0 | 3 | 4, d: number) => {
      const r = reel({ stop: 10 + d, land: runesFor(d, stake), stake });
      const ticks = passTimes(r);
      return r.stop - ticks.at(-4)!;
    };
    expect(lastThree(0, 0.9)).toBeLessThan(0.5);
    expect(lastThree(3, 1.45)).toBeGreaterThan(0.6);
    // The deciding reel's crawl (brake to stop) is a held breath: about a second on a quartet.
    const quad = reel({ stop: 11.75, land: runesFor(1.75, 4), stake: 4 });
    expect(quad.stop - brakeAt(quad)).toBeGreaterThan(1);
    expect(lastThree(4, 1.75)).toBeGreaterThan(lastThree(3, 1.45));
  });

  it('teases only when a triple or quartet is in play and never on the discard', () => {
    expect(anticipation(['Maw', 'Maw', 'Volt'], 'Siren', SOULS)).toEqual({ stake: 3, match: 'Maw' });
    expect(anticipation(['Maw', 'Maw', 'Maw'], 'Volt', SOULS)).toEqual({ stake: 4, match: 'Maw' });
    expect(anticipation(['Maw', 'Maw', 'Volt'], 'Maw', SOULS)).toEqual({ stake: 0 }); // breaking the pair
    expect(anticipation(['Maw', 'Volt', 'Siren'], 'Blood', SOULS)).toEqual({ stake: 0 }); // a pair is always one away
    expect(anticipation(['Maw', 'Maw', 'Volt'], 'Siren', ['Volt', 'Siren', 'Blood'])).toEqual({ stake: 0 }); // banned
  });

  it('builds strips from the left soul to the outcome with near-misses on a tease', () => {
    for (let id = 1; id < 60; id++) {
      const land = 10 + (id % 9);
      const match = id % 3 ? ('Maw' as Soul) : undefined;
      const target = SOULS[id % 4];
      const strip = stripFor({ id, from: 'Siren', target, land, pool: SOULS, match });
      expect(strip).toHaveLength(land + 2);
      expect(strip[0]).toBe('Siren');
      expect(strip[land]).toBe(target);
      for (let i = 1; i < strip.length; i++) expect(strip[i], 'no repeated neighbours').not.toBe(strip[i - 1]);
      if (match && target !== match) {
        expect(strip[land - 1]).toBe(match); // passes just before the stop
        expect(strip[land + 1]).toBe(match); // peeks in the bounce
      } else if (match) {
        expect(strip[land - 1]).not.toBe(match);
        expect(strip[land + 1]).not.toBe(match);
        expect(strip[land - 4]).toBe(match); // flies by once a few runes early
      }
      expect(stripFor({ id, from: 'Siren', target, land, pool: SOULS, match })).toEqual(strip);
    }
  });
});

describe('RIPCORD reels in the sim', () => {
  function play(simOpts: Record<string, unknown>, seed = 7, erg = false) {
    const dataHub = new DataHub();
    if (erg) dataHub.capabilities = () => ({ erg: true, resistance: false, sim: false });
    const events: Array<{ t: number; type: string; data?: Record<string, unknown> }> = [];
    const session = createGameSession({
      game,
      profile: testProfile(),
      input: new InputHub(),
      seed,
      fake: { script: 'follow-cue' },
      simOpts: { minutes: 20, ...simOpts },
      onEmit: (e) => events.push(e as (typeof events)[number]),
      ...(erg ? { dataHub } : {}),
    });
    const state = () => session.sim.snapshot() as State;
    return { session, state, events };
  }

  it('spins a reroll for reelS before it counts, and ignores presses on a spinning socket', () => {
    const { session, state, events } = play({ taps: [[60, 'a']] });
    session.step(60 * 30 + 2);
    const s = state();
    const r = s.reels[2]!;
    expect(r).toBeTruthy();
    expect(r.kind).toBe('roll');
    expect(s.canRoll[2]).toBe(false);
    expect(r.stop - r.start).toBeGreaterThanOrEqual(0.9 - 1e-9);
    expect(r.strip[0]).toBe(s.slots[2]); // still shows the soul it left
    const reserves = s.reserves;
    session.step(8);
    session.sim.receive?.('a'); // a second press lands on the spinning socket
    session.step(2);
    expect(state().reels[2]!.id).toBe(r.id);
    expect(state().reserves).toBe(reserves);
    expect(events.filter((e) => e.type === 'ripcord-reroll')).toHaveLength(0);
    session.step(Math.ceil((r.stop - state().t) * 30) + 1);
    const after = state();
    expect(after.slots[2]).toBe(r.strip[r.land]);
    const rolled = events.filter((e) => e.type === 'ripcord-reroll');
    expect(rolled).toHaveLength(1);
    expect(rolled[0].t).toBeGreaterThanOrEqual(r.stop - 1e-6);
    expect(rolled[0].data?.incoming).toBe(r.strip[r.land]);
    expect(after.canRoll[2]).toBe(after.reserves >= 1);
  });

  it('is deterministic: same taps, same strips, stops and events', () => {
    const run = () => {
      const p = play({ taps: [[60, 'y'], [60.5, 'z'], [61, 'b']] });
      p.session.step(64 * 30);
      return { reels: p.state().reels, events: p.events };
    };
    expect(run()).toEqual(run());
  });

  it('staggers quick rerolls so they stop in press order', () => {
    const { session, state } = play({ taps: [[60, 'z'], [60.5, 'y'], [61, 'a']] });
    session.step(61 * 30 + 3);
    const [y, z, a] = [state().reels[0]!, state().reels[1]!, state().reels[2]!];
    expect(y.stop - z.stop).toBeGreaterThanOrEqual(0.3 - 1e-9);
    expect(a.stop - y.stop).toBeGreaterThanOrEqual(0.3 - 1e-9);
  });

  it('spins longer with near-misses when the reel can complete a triple', () => {
    // A first ride opens on a Maw pair in Y and Z; A and B never start as Maw.
    const { session, state } = play({ firstRide: true, taps: [[60, 'a']] });
    session.step(60 * 30 + 2);
    const r = state().reels[2]!;
    expect(state().slots.slice(0, 2)).toEqual(['Maw', 'Maw']);
    expect(r.stake).toBe(3);
    expect(r.match).toBe('Maw');
    expect(r.stop - r.start).toBeCloseTo(0.9 + 0.55, 6);
    if (r.strip[r.land] !== 'Maw') expect(r.strip[r.land - 1]).toBe('Maw');
    // Every reel follows the same rule: no set in play (or only on the discard), no tease.
    let plainSeen = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const p = play({ taps: [[60, 'y']] }, seed);
      p.session.step(60 * 30 + 2);
      const q = p.state().reels[0]!;
      const want = anticipation(p.state().slots.slice(1), p.state().slots[0], SOULS);
      expect(q.stake).toBe(want.stake);
      expect(q.stop - q.start).toBeCloseTo(0.9 + (want.stake === 4 ? 0.85 : want.stake === 3 ? 0.55 : 0), 6);
      if (!want.stake) plainSeen++;
    }
    expect(plainSeen).toBeGreaterThan(0);
  });

  it('combat and the hand ignore spinning sockets', () => {
    const { session, state } = play({ taps: [[150, 'y']] });
    session.step(149 * 30);
    // Fast pulses and a long reel, so the drum discharges while Y spins.
    session.tuning.set('ripcord.pulseRevs', 2);
    session.tuning.set('ripcord.reelS', 1.6);
    session.step(30 + 2);
    const r = state().reels[0]!;
    expect(r.stop - r.start).toBeGreaterThanOrEqual(1.6 - 1e-9);
    let fired = 0,
      prev = state().active;
    while (state().t < r.stop - 0.05) {
      const s = state();
      expect(s.hand).toMatchObject({ ...resolve(s.slots.slice(1)), notes: expect.any(Array) });
      if (s.active !== prev) {
        fired++;
        expect(s.active, 'a spinning socket never fires').not.toBe(0);
        prev = s.active;
      }
      session.step(1);
    }
    expect(fired, 'the drum kept firing the other three').toBeGreaterThan(0);
    session.step(90); // (landed, and whatever it fused into)
    expect(state().hand.count).toBe(resolve(state().slots).count);
  });

  it('the sacrifice spins every reel up, lands them left to right, then fires the finisher', () => {
    for (const seed of [7, 3, 11]) {
      // (an ERG rider on cue earns a small Rite without a press)
      const { session, state } = play({}, seed, true);
      session.tuning.set('ripcord.v8RiteFtpS', 2);
      while (!state().ready && state().t < 900) session.step(3);
      expect(state().ready).toBe(true);
      const lead = state().hand.lead;
      session.sim.receive?.('cast');
      session.step(1);
      const s = state();
      const at = s.t;
      expect(s.jackpot).toMatchObject({ lead });
      expect(s.reels.every((r) => r?.kind === 'jackpot' && r.stop > at)).toBe(true);
      expect(s.hand.count).toBe(0); // dormant: every reel spins
      expect(s.fx.some((f) => f.kind === 'shadow')).toBe(false);
      const order = [1, 0, 3, 2].map((i) => s.reels[i]!);
      for (let k = 1; k < 4; k++) expect(order[k].stop).toBeGreaterThan(order[k - 1].stop);
      // Only the deciding reel may tease, and every reel lands before the fire.
      for (const r of order.slice(0, 3)) expect(r.stop - at).toBeCloseTo(0.45 + 0.18 * order.indexOf(r), 6);
      expect(s.jackpot!.fire).toBeGreaterThan(order[3].stop);
      while (!state().fx.some((f) => f.kind === 'shadow')) {
        if (state().t < s.jackpot!.fire - 1e-6) expect(state().jackpot).toBeTruthy();
        session.step(1);
      }
      const fired = state().t - at;
      const tease = order[3].stake ? 0.3 : 0;
      expect(fired).toBeGreaterThan(1);
      expect(fired).toBeLessThan(1.2 + tease + 1 / 30); // press → finisher: 1.14 s, 1.44 with a tease
      expect(state().fx.find((f) => f.kind === 'shadow')!.soul).toBe(lead);
      expect(state().reels.map((r) => r!.strip[r!.land])).toEqual(state().slots);
      expect(state().hand.count).toBeGreaterThan(0); // the new hand is live when the finisher fires
    }
  });
});

describe('RIPCORD reel audio', () => {
  it('ticks per rune (thinned in the blur), clunks on the stop and chords a completed set', async () => {
    const { reelNotes } = await import('../render/reelAudio');
    const land = runesFor(1.45);
    const r = reel({ stop: 11.45, land, stake: 3, match: 'Maw', strip: stripFor({ id: 3, from: 'Siren', target: 'Maw', land, pool: SOULS, match: 'Maw' }) });
    const plain = reelNotes({ ...r, stake: 0 }, r.start, 1);
    const ticks = plain.filter((n) => n.wave === 'noise' && n.q === 9).map((n) => n.at!);
    expect(ticks.length).toBeGreaterThan(8);
    expect(ticks.length).toBeLessThan(land);
    for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1]).toBeGreaterThanOrEqual(0.03 - 1e-9);
    const chord = (n: number) => reelNotes(r, r.start, n).filter((x) => x.wave === 'triangle' && (x.at ?? 0) > r.stop - r.start).length;
    expect(chord(1)).toBe(0);
    expect(chord(3)).toBeGreaterThan(chord(2));
    expect(chord(4)).toBeGreaterThan(chord(3));
    // Anticipation adds the rising tension tone; a reel heard late drops its past ticks.
    expect(reelNotes(r, r.start, 1).some((n) => n.wave === 'sawtooth' && n.to! > n.f)).toBe(true);
    expect(reelNotes(r, r.start + 1, 1).every((n) => (n.at ?? 0) >= 0)).toBe(true);
  });
});

describe('RIPCORD draft deal', () => {
  it('deals the cards face down from the deck, flips them in turn and is done by DEAL_S', async () => {
    const { dealOf, DEAL_S } = await import('../render/hud');
    for (const i of [0, 1, 2]) {
      expect(dealOf(0, i, 1)).toMatchObject({ fly: 0, alpha: 0 });
      expect(dealOf(DEAL_S, i, 1)).toEqual({ fly: 1, flip: 1, alpha: 1 });
      expect(dealOf(0.3, i, 0).fly).toBe(1); // no flight without motion, only a fade
    }
    expect(dealOf(0.5, 0, 1).flip).toBeGreaterThan(dealOf(0.5, 2, 1).flip); // left first
  });
});

describe('RIPCORD reel payoff (deck v3 iter 3)', () => {
  const spun = (over: Partial<Reel>): Reel => {
    const land = runesFor(1.45, 3);
    const r = reel({ stop: 11.45, land, stake: 3, match: 'Maw', ...over });
    return { ...r, strip: stripFor({ id: r.id, from: 'Siren', target: (over.strip?.[0] as Soul) ?? 'Maw', land, pool: SOULS, match: r.match }) };
  };
  it('lands a tease as a hit (a set it completed) or a miss, and escalates by set size', async () => {
    const { landingOf, payoffTier, decidingOf, LET_GO_S } = await import('../render/reels');
    const hit = spun({ strip: ['Maw'] });
    const s = { t: hit.stop + 0.1, reels: [null, null, hit, null], slots: ['Maw', 'Maw', 'Maw', 'Volt'] as Soul[] };
    const l = landingOf(s)!;
    expect(l).toMatchObject({ kind: 'hit', soul: 'Maw', size: 3 });
    expect(l.sockets.sort()).toEqual([0, 1, 2]);
    expect(payoffTier(l)).toBe(2);
    const miss = spun({ strip: ['Siren'] });
    const m = landingOf({ t: miss.stop + 0.1, reels: [null, null, miss, null], slots: ['Maw', 'Maw', 'Siren', 'Volt'] as Soul[] })!;
    expect(m.kind).toBe('miss');
    expect(payoffTier(m)).toBe(0);
    // The tease's focus is up through the crawl and lets go right after the landing: no dim-out.
    expect(decidingOf({ t: hit.stop - 0.2, reels: s.reels })?.d).toBe(1);
    expect(decidingOf({ t: hit.stop + LET_GO_S + 0.01, reels: s.reels })).toBeNull();
  });
  it('bursts coins up out of the matched windows, deterministic and gone by the end', async () => {
    const { landingOf } = await import('../render/reels');
    const { coinsOf, payoffS } = await import('../render/reelWorld');
    const hit = spun({ strip: ['Maw'] });
    const slots = ['Maw', 'Maw', 'Maw', 'Volt'] as Soul[];
    const wins = { 0: { x: 0, y: 200, w: 30 }, 1: { x: 40, y: 200, w: 30 }, 2: { x: 80, y: 200, w: 30 } };
    const at = (age: number) => coinsOf(landingOf({ t: hit.stop + age, reels: [null, null, hit, null], slots })!, wins);
    const early = at(0.25);
    expect(early.length).toBeGreaterThan(12);
    expect(early.every((c) => c.y < 200)).toBe(true); // up into the world band
    expect(at(0.25)).toEqual(early);
    expect(at(payoffS(2))).toEqual([]);
    // Coins stay near the deck (a little way into the world band), and a bigger hand throws more, higher.
    expect(Math.min(...early.map((c) => c.y))).toBeGreaterThan(200 - 120);
    const pair = spun({ strip: ['Maw'] });
    const pairCoins = coinsOf(landingOf({ t: pair.stop + 0.25, reels: [null, null, pair, null], slots: ['Maw', 'Volt', 'Maw', 'Siren'] as Soul[] })!, wins);
    expect(pairCoins.length).toBeGreaterThan(0);
    expect(pairCoins.length).toBeLessThan(early.length / 2);
  });
  it('teases on the hero halo: tint and a notch per rune, a flash and motes on a set, grey on a miss', async () => {
    const { landingOf } = await import('../render/reels');
    const { haloDrive, motesOf, deckWashK, haloHoldS } = await import('../render/reelWorld');
    const slots = ['Maw', 'Maw', 'Maw', 'Volt'] as Soul[];
    const hit = spun({ strip: ['Maw'] });
    const reels = [null, null, hit, null];
    // Crawling: the halo glows the match's colour and ticks once per rune that passes.
    const pt = passTimes(hit);
    const a = haloDrive({ t: pt.at(-3)! - 0.01, reels, slots }, 1);
    const b = haloDrive({ t: pt.at(-2)! + 0.01, reels, slots }, 1);
    expect(a.tint?.k).toBeGreaterThan(0.5);
    expect(a.tick).not.toBeNull();
    expect(b.tick!).toBeGreaterThan(a.tick!);
    // Reduced motion keeps the tint, drops the ratchet.
    expect(haloDrive({ t: hit.stop - 0.3, reels, slots }, 0)).toMatchObject({ tick: null });
    // Landed: ivory-hot teeth, then the soul colour lets go.
    const land = haloDrive({ t: hit.stop + 0.01, reels, slots }, 1);
    expect(land.tint!.k).toBe(1);
    expect(land.tint!.c[2]).toBeGreaterThan(0x30 + 60); // Maw amber (blue 0x30) pushed toward ivory
    expect(haloDrive({ t: hit.stop + haloHoldS(2) + 0.02, reels, slots }, 1).tint).toBeNull();
    // Motes burst off the halo, more for a bigger hand; none on a miss.
    const L = landingOf({ t: hit.stop + 0.15, reels, slots })!;
    const motes = motesOf(L, { x: 100, y: 100, r: 8 });
    expect(motes.length).toBeGreaterThan(5);
    expect(motes.every((m) => Math.hypot(m.x - 100, m.y - 100) < 60)).toBe(true);
    const miss = spun({ strip: ['Siren'] });
    const mreels = [null, null, miss, null];
    const mslots = ['Maw', 'Maw', 'Siren', 'Volt'] as Soul[];
    const mland = landingOf({ t: miss.stop + 0.1, reels: mreels, slots: mslots })!;
    expect(motesOf(mland, { x: 0, y: 0, r: 8 })).toEqual([]);
    expect(haloDrive({ t: miss.stop + 0.1, reels: mreels, slots: mslots }, 1).tint?.k).toBeGreaterThan(0);
    // The deck wash rises over three frames and stays small (photosensitivity), bigger for a bigger set.
    const w0 = deckWashK(landingOf({ t: hit.stop + 0.001, reels, slots }), 1);
    const w1 = deckWashK(landingOf({ t: hit.stop + 0.08, reels, slots }), 1);
    expect(w0).toBeLessThan(0.05);
    expect(w1).toBeGreaterThan(w0);
    expect(w1).toBeLessThan(0.35);
  });
  it('the HUD clock runs between ticks but never shows a landing before the sim', async () => {
    const { hudTime } = await import('../render/hud');
    const r = reel({ stop: 10.02 });
    expect(hudTime({ t: 10, reels: [r] }, 10.015)).toBeCloseTo(10.015, 9);
    expect(hudTime({ t: 10, reels: [r] }, 10.03)).toBeLessThan(10.02);
    expect(hudTime({ t: 10.03, reels: [r] }, 10.05)).toBeCloseTo(10.05, 9);
  });
});
