import { LEVEL_0 } from '../sim/level';
import { CAMPAIGN } from '../sim/campaign';
import { levelFor } from '../sim/levelCache';
import { describe, it, expect } from 'vitest';
import { createGameSession, testProfile } from '../../../core';
import type { Button, InputState } from '../../../contracts';
import { module } from '../index';
import { chooseTarget, stepTarget, targetQueue, type TargetCand, type TargetOpts } from '../sim/targeting';
import type { TdSnapshot } from '../sim/types';
import { Pad } from './pad';

const snap = (s: { sim: { snapshot(): unknown } }) => s.sim.snapshot() as TdSnapshot;
const cand = (id: number, eta: number, element: TargetCand['element'] = 'blue', o: Partial<TargetCand> = {}): TargetCand =>
  ({ id, element, eta, dist: 4 * eta + 8, flying: false, ...o });
const opts = (o: Partial<TargetOpts> = {}): TargetOpts => ({ element: 'blue', reach: 999, groundOnly: false, lock: null, current: 0, stickS: 3, ...o });

describe('turret targeting (pure)', () => {
  it('takes the soonest-arriving alien of the brood colour', () => {
    const cs = [cand(1, 30), cand(2, 12), cand(3, 5, 'red'), cand(4, 40)];
    expect(chooseTarget(cs, opts())).toBe(2); // the red one arrives first but the Gatling doesn't beat it
  });
  it('falls back to any colour rather than idling, and returns 0 with nothing in reach', () => {
    expect(chooseTarget([cand(1, 10, 'red')], opts())).toBe(1);
    expect(chooseTarget([cand(1, 30)], opts({ reach: 20 }))).toBe(0);
    expect(chooseTarget([], opts())).toBe(0);
  });
  it('lobbed fireballs ignore Gliders', () => {
    const cs = [cand(1, 3, 'red', { flying: true }), cand(2, 9, 'red')];
    expect(chooseTarget(cs, opts({ element: 'red' }))).toBe(1);
    expect(chooseTarget(cs, opts({ element: 'red', groundOnly: true }))).toBe(2);
    expect(targetQueue(cs, { reach: 999, groundOnly: true }).map((c) => c.id)).toEqual([2]);
  });
  it('a lock overrides the choice while its alien is in reach; stepping walks the queue', () => {
    const cs = [cand(1, 5), cand(2, 10), cand(3, 20)];
    expect(chooseTarget(cs, opts({ lock: { id: 3, k: 1 } }))).toBe(3);
    expect(chooseTarget(cs, opts({ lock: { id: 9, k: 1 } }))).toBe(1); // a dead lock changes nothing
    const q = { reach: 999, groundOnly: false };
    expect(stepTarget(cs, q, 1, 1)).toBe(2);
    expect(stepTarget(cs, q, 2, 1)).toBe(3);
    expect(stepTarget(cs, q, 3, 1)).toBe(3); // the ends stay put
    expect(stepTarget(cs, q, 2, -1)).toBe(1);
    expect(stepTarget(cs, q, 1, -1)).toBe(1);
    expect(stepTarget([], q, 1, 1)).toBe(0);
  });
  it('sticks with its target unless a better one arrives clearly sooner', () => {
    const cs = [cand(1, 12), cand(2, 10)];
    expect(chooseTarget(cs, opts())).toBe(2);
    expect(chooseTarget(cs, opts({ current: 1 }))).toBe(1);
    expect(chooseTarget([cand(1, 20), cand(2, 10)], opts({ current: 1 }))).toBe(2);
  });
});

const session = (input: Pad | { beginTick(): void; state(): InputState }, script = 'z2') =>
  createGameSession({ game: module, profile: testProfile(), input, fake: { script }, seed: 2, simOpts: { skipGarage: true, level: LEVEL_0 } });
/** Steps until the turret mounts the Gatling. */
function toGatlingWave(s: ReturnType<typeof session>) {
  s.step(1);
  for (let i = 0; i < 30 * 60 * 10 && !(snap(s).weapon === 'gatling' && snap(s).lull === 0); i++) s.step(1);
  expect(snap(s).weapon).toBe('gatling');
}

it('turns its barrel to aliens on both routes of a fork, which reach the turret from beside it', () => {
  const level = levelFor(CAMPAIGN.find((c) => c.roadStyle === 'fork')!);
  const s = createGameSession({ game: module, profile: testProfile(), input: new Pad(), fake: { script: 'idle' }, seed: 2, simOpts: { skipGarage: true, level, baseHp: 1e6 } });
  const aimedAt = new Set<number>(); // routes whose last stretch, past 86° to one side, the turret aimed along
  for (let i = 0; i < 30 * 240 && aimedAt.size < 2; i++) {
    s.step(1);
    const v = snap(s), e = v.enemies.find((x) => x.id === v.targetId);
    if (e && !e.flying && Math.abs(e.angle) > 1.5 && Math.abs(v.aimAngle - e.angle) < 0.1) aimedAt.add(e.lane!);
  }
  expect([...aimedAt].sort()).toEqual([0, 1]);
});

describe('input map (#120)', () => {
  it('all four shifters step the intensity tier on both hoods and trigger no game action', () => {
    const pad = new Pad(), ref = session(new Pad()), s = session(pad);
    toGatlingWave(s); toGatlingWave(ref);
    const g0 = s.mixer.gear, t0 = snap(s).tier;
    for (const b of ['shiftUpL', 'shiftUpR', 'shiftUpR', 'shiftDnL'] as Button[]) { pad.tap(b); s.step(1); ref.step(1); }
    expect(snap(s).tier).toBe(t0 + 2);
    expect(s.mixer.gear).toBe(g0); // the game is the gearbox: no trainer gear moves in a run
    const a = snap(s), b = snap(ref);
    expect(a.lock).toBe(b.lock); expect(a.workshop).toBe(null); expect(a.weapon).toBe(b.weapon);
    const hud = s.sim.hud!();
    expect(hud.gears).toBe(false);
    const hints = new Map(hud.controls!.map((c) => [c.button, c.label]));
    expect(hints.get('shiftersL')).toBe('Tier III'); expect(hints.get('shiftersR')).toBe('Tier III');
    expect(hints.get('paddles')).toBe('Step target');
    expect(hints.get('a')).toBe('Build menu at the selected pad'); expect(hints.get('dpad')).toBe('Select a pad');
    expect(hints.get('y')).toBe('Mount the Gatling'); expect(hints.get('z')).toBe('Mount the Fireball'); expect(hints.get('b')).toBe('Mount the Railgun');
  });
  it('the paddles step a target lock along the queue; it decays, and a held paddle keeps it fresh', () => {
    const pad = new Pad(), s = session(pad, 'idle'); // a rider at rest: the turret doesn't fire, so locked aliens live on
    let n = 0; // wait for a few aliens on the field, with one in the turret's reach
    while (!(snap(s).enemies.length >= 3 && snap(s).targetId > 0) && n++ < 30 * 240) s.step(1);
    pad.paddleR = 1; s.step(1); pad.paddleR = 0; s.step(1);
    const first = snap(s).lock;
    expect(first?.id).toBeGreaterThan(0);
    expect(snap(s).targetId).toBe(first!.id);
    pad.paddleL = 1; s.step(1); pad.paddleL = 0; s.step(1);
    expect(snap(s).lock?.id).toBeGreaterThan(0);
    const k0 = snap(s).lock!.k;
    s.step(30 * 2);
    if (snap(s).lock) expect(snap(s).lock!.k).toBeLessThan(k0);
    s.step(30 * 5);
    expect(snap(s).lock).toBe(null);
    while (!(snap(s).enemies.length >= 2 && snap(s).targetId > 0) && n++ < 30 * 480) s.step(1);
    pad.paddleR = 1; s.step(1);
    const held = snap(s).lock;
    expect(held?.id).toBeGreaterThan(0);
    s.step(30 * 2);
    if (snap(s).enemies.some((e) => e.id === held!.id)) expect(snap(s).lock?.k).toBeCloseTo(1, 1); // a held paddle keeps it fresh
    pad.paddleR = 0; s.step(1);
  });
  it('with no input but pedalling, the turret engages every wave', () => {
    const s = session({ beginTick() {}, state: () => ({ held: new Set(), pressed: new Set(), released: new Set(), paddleL: 0, paddleR: 0, paddleIdleS: 99, source: 'script' }) });
    const engaged = new Map<number, boolean>();
    for (let i = 0; i < 30 * 60 * 20; i += 10) {
      s.step(10);
      const v = snap(s);
      if (v.lull > 0 || !v.enemies.length) continue;
      engaged.set(v.wave, (engaged.get(v.wave) ?? false) || v.targetId > 0);
    }
    expect(engaged.size).toBeGreaterThanOrEqual(6); // a rider who never shifts stays in tier I
    expect([...engaged].filter(([, e]) => !e)).toEqual([]);
    expect(Number(s.sim.summary().turretKills)).toBeGreaterThan(100);
  });
});
