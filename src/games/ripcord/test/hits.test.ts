import { describe, expect, it } from 'vitest';
import type { ResistanceEffect } from '../../../contracts';
import { createGameSession, TuningRegistry } from '../../../core';
import { InputHub } from '../../../input';
import { module as game } from '../index';
import { createHits } from '../render/hits';
import { CATALOG } from '../sim/cards';
import type { State } from '../sim/game';
import { curveProfile, last, LONG } from './v8Ride';

// What the hand adds to his blade must count where the ride is decided: on the heavy in his way and the boss in its room.

type Out = { power: number; broken: number; hits: number; onBoss: number; loads: string };
function fight(build: string[], o: { script?: string; until?: number; from?: number } = {}): Out {
  const s = createGameSession({ game, profile: curveProfile(), input: new InputHub(), fake: { script: o.script ?? 'follow-cue' }, seed: 3, simOpts: { minutes: 32, build, drafts: false }, tuningRegistry: new TuningRegistry({ profileId: 't', storage: null }) });
  const set = s.ctx.resistance.set.bind(s.ctx.resistance);
  const sets: ResistanceEffect[] = [];
  s.ctx.resistance.set = (e: ResistanceEffect) => (sets.push(e), set(e));
  const out = { power: 0, broken: 0, hits: 0, onBoss: 0, loads: '' };
  let n = 0,
    hit = 0;
  const loads: number[] = [];
  for (let i = 0; i < (o.until ?? 530) * 30; i++) {
    sets.length = 0;
    s.step(1);
    const e = last(sets);
    if (e && i % 30 === 0) loads.push(Number((e as { value?: number }).value ?? 0));
    if (i % 5) continue;
    const v = (s.sim.snapshot() as State).v8;
    out.power += v.power;
    n++;
    if (v.hit && v.hit.n !== hit) {
      hit = v.hit.n;
      out.hits++;
      if (v.hit.on === 'boss') out.onBoss++;
    }
  }
  const sum = s.finish().gameSummary as Record<string, number>;
  return { ...out, power: out.power / n, broken: sum.heaviesBroken, loads: JSON.stringify(loads) };
}

describe('RIPCORD strikes land on what stands in his way', () => {
  const bare = fight([]);

  it('a pulse hits the heavy and the boss, and the build is what makes him strong', () => {
    expect(bare.hits).toBeGreaterThan(5);
    expect(bare.onBoss).toBeGreaterThan(1);
    const strong = fight(['thunderhead', 'thunder-god', 'volt-fork']);
    expect(strong.power).toBeGreaterThan(bare.power * 1.25);
    expect(strong.broken).toBeGreaterThan(bare.broken);
    // (and none of it is on the trainer: no soul of his sits off suit with a load of its own here)
    expect(fight(['thunderhead', 'thunder-god']).loads).toBe(bare.loads);
  }, LONG);

  it('glances off the cue, like his blade', () => {
    const off = fight([], { script: 'z2' });
    expect(bare.power).toBeGreaterThan(off.power * 1.1);
  }, LONG);

  it('every legendary that stands on its own adds something', () => {
    for (const id of ['thunderhead', 'the-ninth-wound', 'fenrirs-collar'])
      expect(fight([id]).power, CATALOG.find((c) => c.id === id)!.name).toBeGreaterThan(bare.power * 1.01);
  }, LONG);

  it('shows each blow once, as a whole number, and lets it go', () => {
    const h = createHits();
    const s = createGameSession({ game, profile: curveProfile(), input: new InputHub(), fake: { script: 'follow-cue' }, seed: 3, simOpts: { minutes: 32 } });
    const texts: string[] = [];
    const g = new Proxy({}, { get: (_, k) => (k === 'fillText' ? (x: string) => texts.push(x) : k === 'measureText' ? () => ({ width: 10 }) : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    for (let i = 0; i < 240 * 30; i++) {
      s.step(1);
      const v = s.sim.snapshot() as State;
      h.read(v.v8, v.t, v.rev);
      h.draw(g, v.v8, v.t, { x: 500, y: 400 }, 1);
    }
    expect(texts.length).toBeGreaterThan(20);
    expect(texts.every((x) => /^\d+$/.test(x))).toBe(true);
    texts.length = 0;
    const v = s.sim.snapshot() as State;
    h.draw(g, { ...v.v8, heavy: null }, v.t + 5, { x: 500, y: 400 }, 1);
    expect(texts).toEqual([]);
  }, LONG);
});
