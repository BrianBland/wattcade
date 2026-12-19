import { describe, expect, it } from 'vitest';
import type { FoePlace, Level, RunFrame, Solid, Strike } from '../run/types';
import { resample, SHIELDS, splitRGBA, stripShield, type Raw } from './foeArt';
import { RECIPES, procOf } from './foeBits';
import { floorUnder, Gore, wallAt } from './foeGore';
import { FRAMES, paintFoe, SPECS, type Anim, type Look } from './foeKinds';
import { M, Pix } from './foePix';

const solids: Solid[] = [
  { id: 1, kind: 'floor', x0: -5, x1: 5, top: 0, bottom: -2, variant: 0 },
  { id: 2, kind: 'ledge', x0: 1, x1: 3, top: 2, bottom: 1.6, variant: 0 },
  { id: 3, kind: 'wall', x0: 5, x1: 6, top: 6, bottom: -2, variant: 0 },
];
const level: Level = { span: () => [{ x0: -50, x1: 50, solids, features: [], district: 't', seed: 1 }], groundAt: () => 0 };
const frame = (t: number, strikes: Strike[] = [], freeze = 0): RunFrame => ({
  t,
  level,
  hero: { x: -2, y: 0, vx: 0, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 },
  strikes,
  foes: [],
  camera: { x: 0, y: 1, zoom: 100, shakeX: 0, shakeY: 0, roll: 0 },
  speed: 0,
  freeze,
});
const foe = (id: number, kind: FoePlace['kind'], reaction: FoePlace['reaction'] = 'dead'): FoePlace => ({ id, kind, x: 0, y: 0, solidId: 1, facing: -1, reaction, reactionS: 0 });

describe('pixel rasteriser', () => {
  it('fills, shades and outlines a part', () => {
    const p = new Pix(20, 20, 10, 18, 10);
    p.next().oval(M.gold, 0, -0.8, 0.5, 0.5);
    expect(p.filled()).toBeGreaterThan(50);
    const rgba = p.finish();
    // a pixel just outside the disc is the gold ramp's outline colour, the centre is not
    const at = (x: number, y: number) => [rgba[(y * 20 + x) * 4], rgba[(y * 20 + x) * 4 + 3]];
    expect(at(10, 10)[1]).toBe(255);
    expect(at(10, 4)).toEqual([0x2a, 255]); // top outline (row above the disc)
    expect(at(0, 0)[1]).toBe(0);
  });
  it('splits along a cut and paints the gore face', () => {
    const p = new Pix(20, 20, 10, 20, 10);
    p.next().rect(M.porc, -0.5, -2, 1, 2);
    const top = p.split(0, -1, 10, 10, 1);
    const bot = p.split(0, -1, 10, 10, -1);
    expect(top.n + bot.n).toBe(p.filled());
    expect(top.py).toBeLessThan(10);
    expect(bot.py).toBeGreaterThan(10);
    const faces = [M.blood, M.gold];
    expect(faces).toContain(top.pix.mat[9 * 20 + 10]);
  });
  it('every look paints every animation frame inside its box', () => {
    for (const look of Object.keys(SPECS) as Look[])
      for (const anim of Object.keys(FRAMES) as Anim[])
        for (let f = 0; f < FRAMES[anim]; f++) {
          const p = paintFoe(look, { anim, f, armor: true, id: 3 }, 32);
          expect(p.filled(), `${look} ${anim} ${f}`).toBeGreaterThan(200);
          let edge = 0;
          for (let x = 0; x < p.w; x++) edge += (p.mat[x] ? 1 : 0) + (p.mat[(p.h - 1) * p.w + x] ? 1 : 0);
          for (let y = 0; y < p.h; y++) edge += (p.mat[y * p.w] ? 1 : 0) + (p.mat[y * p.w + p.w - 1] ? 1 : 0);
          expect(edge, `${look} ${anim} ${f} touches the box edge`).toBeLessThan(12);
        }
  });
});

describe('cutout resampling', () => {
  const raw: Raw = { data: new Uint8ClampedArray(40 * 40 * 4), w: 40, h: 40, ax: 20, ay: 40, ref: 40, cx: 20 };
  for (let y = 10; y < 40; y++)
    for (let x = 10; x < 30; x++) raw.data.set([200, 100, 50, 255], (y * 40 + x) * 4);
  it('downsamples with a hard alpha edge and a 1-px outline', () => {
    const r = resample(raw, 0.5);
    expect(r.w).toBe(22);
    const alphas = new Set<number>();
    for (let i = 3; i < r.data.length; i += 4) alphas.add(r.data[i]);
    expect([...alphas].sort()).toEqual([0, 254, 255]);
    expect(r.ay).toBe(21);
  });
  it('flash paints the body white, its own silhouette with a dark ink edge (never a pale blob)', () => {
    const r = resample(raw, 0.5, 'flash');
    const k = (15 * r.w + 10) * 4;
    expect([r.data[k], r.data[k + 3]]).toEqual([255, 255]);
    // the outline stays ink-dark around the white body
    let edge = -1;
    for (let x = 0; x < r.w; x++) if (r.data[(15 * r.w + x) * 4 + 3] === 254) {
      edge = (15 * r.w + x) * 4;
      break;
    }
    expect(edge).toBeGreaterThanOrEqual(0);
    expect(r.data[edge] + r.data[edge + 1] + r.data[edge + 2]).toBeLessThan(90);
  });
  it('strikes the templar shield off: the overhang goes, the body behind is refilled from his own plate', () => {
    const W = 100,
      H = 125;
    const k: Raw = { data: new Uint8ClampedArray(W * H * 4), w: W, h: H, ax: 40, ay: H, ref: 96, cx: 40 };
    for (let i = 0; i < W * H; i++) k.data.set([200, 150, 60, 255], i * 4);
    k.data.set([10, 200, 10, 255], (60 * W + 60) * 4); // a marked pixel outside the shield
    const bare = stripShield(k, SHIELDS['knight-idle']);
    const at = (x: number, y: number) => Array.from(bare.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
    expect(at(5, 60)[3]).toBe(0); // overhang cleared
    expect(at(30, 60)).toEqual([156, 111, 48, 255]); // body: plate from 18 px along, shaded
    expect(at(60, 60)).toEqual([10, 200, 10, 255]); // outside the shield untouched
    expect(at(30, 30)).toEqual([200, 150, 60, 255]); // above the shield untouched
    expect(k.data[(60 * W + 5) * 4 + 3]).toBe(255); // the source raw is not mutated
  });
  it('gives each faction its own palette and rim from the same tan source', () => {
    // one tan block, resampled plain under each faction name (no name: the shared rose rim, the baseline)
    const tan: Raw = { data: new Uint8ClampedArray(8 * 8 * 4), w: 8, h: 8, ax: 4, ay: 8, ref: 8, cx: 4 };
    for (let i = 0; i < 64; i++) tan.data.set([196, 160, 104, 255], i * 4);
    const px = (name: string, x: number, y: number) => {
      const r = resample(tan, 1, 'plain', true, name);
      return [...r.data.subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 3)];
    };
    const sat = (c: number[]) => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
    const base = px('', 4, 4);
    expect(sat(base)).toBeGreaterThan(0.4); // the untoned source stays warm tan
    expect(sat(px('monk-idle', 4, 4))).toBeLessThan(0.15); // porcelain
    expect(sat(px('hound-idle', 4, 4))).toBeLessThan(0.2); // cold iron
    const lilac = px('acolyte-idle', 4, 4);
    expect(lilac[2]).toBeGreaterThan(lilac[1] + 20); // lilac smoke
    const bronze = px('brute-idle', 4, 4);
    expect(bronze[2]).toBeLessThan(base[2]); // deeper than the gold
    // the rim on the top edge follows the faction: the hound's is cold, the shared one rose
    const rimBase = px('', 4, 1),
      rimHound = px('hound-idle', 4, 1);
    expect(rimHound[2]).toBeGreaterThan(rimHound[0]);
    expect(rimBase[0]).toBeGreaterThan(rimBase[2]);
    // the hit frames stay the shared white and hurt pink whatever the faction
    expect(resample(tan, 1, 'flash', true, 'hound-idle').data).toEqual(resample(tan, 1, 'flash').data);
  });
  it('splits with a centroid on the kept side', () => {
    const r = resample(raw, 1, 'plain', false);
    const up = splitRGBA(r.data, r.w, r.h, 20, 25, 0, -1, 1);
    const dn = splitRGBA(r.data, r.w, r.h, 20, 25, 0, -1, -1);
    expect(up.py).toBeLessThan(25);
    expect(dn.py).toBeGreaterThan(25);
  });
});

describe('gore world', () => {
  it('flashes through the hold, recoils, then cleaves halves that fly, land and splatter decals', () => {
    const g = new Gore();
    const st: Strike = { id: 1, kind: 'sweep', startAt: 0, contactAt: 0, endAt: 0.3, weight: 3, victims: [7] };
    g.kill(foe(7, 'monk'), frame(0, [st], 0.21), false, 32);
    // the body is still whole: the white flash holds through the victim's hitstop, then the recoil
    expect(g.count().bodies).toBe(0);
    expect(g.isDying(7)).toBe(true);
    g.advance(frame(0.1, [st], 0.11));
    expect(g.count().bodies).toBe(0);
    g.advance(frame(0.25, [st]));
    expect(g.isDying(7)).toBe(true); // the hurt pose holds through the victim's hitstop
    g.advance(frame(0.36, [st]));
    expect(g.isDying(7)).toBe(true); // recoiling
    g.advance(frame(0.45, [st]));
    expect(g.isDying(7)).toBe(false);
    expect(g.count().bodies).toBe(2);
    expect(g.count().pieces).toBeGreaterThan(5);
    const top = g.bodies[0];
    expect(top.vx).toBeGreaterThan(2); // flies away from the hero (on the left)
    for (let i = 1; i <= 180; i++) g.advance(frame(0.45 + i / 60));
    expect(g.count().decals).toBeGreaterThan(3);
    for (const b of g.bodies) expect(b.y).toBeGreaterThanOrEqual(-0.05); // never through the floor
    expect(g.decals.every((d) => d.solid >= 1 && d.solid <= 3)).toBe(true);
  });
  it('shatter kinds have no halves; heavier strikes throw more', () => {
    const g = new Gore();
    g.kill(foe(1, 'wraith'), frame(0), false, 32);
    g.advance(frame(0.2));
    expect(g.bodies.filter((b) => !b.pop).length).toBe(0);
    expect(g.count().pieces).toBeGreaterThan(5);
    const light = new Gore(),
      heavy = new Gore();
    light.kill(foe(2, 'monk'), frame(0, [{ id: 1, kind: 'cleave', startAt: 0, contactAt: 0, endAt: 0, weight: 1, victims: [2] }]), false, 32);
    heavy.kill(foe(2, 'monk'), frame(0, [{ id: 1, kind: 'cleave', startAt: 0, contactAt: 0, endAt: 0, weight: 3, victims: [2] }]), false, 32);
    expect(heavy.count().drops).toBeGreaterThan(light.count().drops);
  });
  it('freezes during hitstop and stays bounded under a massacre', () => {
    const g = new Gore();
    g.kill(foe(3, 'knight'), frame(0), true, 32);
    g.advance(frame(0.04));
    g.advance(frame(0.06));
    const x0 = g.bodies[0].x;
    g.advance(frame(0.1, [], 0.1));
    expect(g.bodies[0].x).toBe(x0);
    for (let i = 0; i < 400; i++) {
      g.kill(foe(100 + i, (['monk', 'hound', 'brute', 'knight'] as const)[i % 4]), frame(i * 0.02), i % 2 === 0, 32);
      g.advance(frame(i * 0.02 + 0.01));
    }
    const c = g.count();
    expect(c.bodies).toBeLessThanOrEqual(40 + 2);
    expect(c.pieces).toBeLessThanOrEqual(170);
    expect(c.drops).toBeLessThanOrEqual(420);
    expect(c.decals).toBeLessThanOrEqual(280);
  });
  it('launches heavies whole into walls: they bounce back and lie on the floor as corpses', () => {
    const g = new Gore();
    const st: Strike = { id: 1, kind: 'sweep', startAt: 0, contactAt: 0, endAt: 0.3, weight: 3, victims: [4] };
    // a brute a step from the wall, struck from the left
    g.kill({ ...foe(4, 'brute'), x: 3.6 }, frame(0, [st]), false, 32);
    for (let i = 1; i <= 240; i++) g.advance(frame(i / 60, [st]));
    const body = g.bodies.find((b) => b.whole);
    expect(body).toBeDefined();
    expect(body!.x).toBeLessThan(5); // never inside the wall
    expect(body!.rest).toBe(true);
    expect(Math.abs(Math.sin(body!.a))).toBeCloseTo(1, 3); // lying on its side, not standing
    expect(g.decals.some((d) => d.vert && d.solid === 3)).toBe(true); // a smear down the wall
    // a whole heavy struck by a chop splits open when it slams into stone
    const c = new Gore();
    c.kill({ ...foe(5, 'knight'), x: 3.6 }, frame(0, [{ ...st, kind: 'cleave', victims: [5] }]), false, 32);
    for (let i = 1; i <= 120; i++) c.advance(frame(i / 60));
    expect(c.bodies.some((b) => b.whole)).toBe(false);
    expect(c.bodies.length).toBe(2);
  });
  it('keeps corpses on the platform for seconds', () => {
    const g = new Gore();
    const st: Strike = { id: 1, kind: 'cleave', startAt: 0, contactAt: 0, endAt: 0.3, weight: 1, victims: [9] };
    g.kill({ ...foe(9, 'monk'), x: -1 }, frame(0, [st]), false, 32);
    for (let i = 1; i <= 60 * 4; i++) g.advance(frame(i / 60));
    expect(g.bodies.length).toBe(2);
    expect(g.bodies.every((b) => b.rest && b.y > -0.05)).toBe(true);
  });
  it('finds walls by their sides, not the floor under a body', () => {
    expect(wallAt(level, 5.5, 1, 0.5)?.id).toBe(3);
    expect(wallAt(level, 0, 0.3, 0)).toBeNull(); // standing on the floor is not a wall
    expect(wallAt(level, 2, 1.8, 1)?.id).toBe(2); // the ledge's face
  });
  it('finds the floor below, not the ledge above', () => {
    expect(floorUnder(level, 2, 1)?.id).toBe(1);
    expect(floorUnder(level, 2, 2.5)?.id).toBe(2);
    expect(floorUnder(level, 9, 5)).toBeNull();
  });
  it('every recipe piece has a procedural stand-in', () => {
    for (const r of Object.values(RECIPES)) for (const [n] of r.bits) expect(procOf(n)).toBeTruthy();
  });
});

describe('boss pose', () => {
  it('loops the Archbishop through idle, a rising telegraph and the toll', async () => {
    const { archCycle, ARCH_CYCLE } = await import('./foeBoss');
    const T = ARCH_CYCLE.idle + ARCH_CYCLE.rear + ARCH_CYCLE.toll;
    expect(archCycle(1)).toEqual({ rear: 0, toll: -1 });
    const mid = archCycle(ARCH_CYCLE.idle + ARCH_CYCLE.rear * 0.5);
    expect(mid.rear).toBeGreaterThan(0.3);
    expect(mid.toll).toBe(-1);
    const toll = archCycle(ARCH_CYCLE.idle + ARCH_CYCLE.rear + 0.2);
    expect(toll.rear).toBe(0);
    expect(toll.toll).toBeCloseTo(0.2);
    expect(archCycle(1 + T * 3)).toEqual(archCycle(1));
  });
  it('steps its legs with its world motion, holds them in hitstop and drops teleports', async () => {
    const { BossGait, GAIT } = await import('./foeBossWarp');
    const g = new BossGait();
    // backing away (+x while facing -x) at 5 u/s for a second: the cycle runs backward at speed/stride
    for (let i = 0; i <= 60; i++) g.update(i * (5 / 60), i / 60, -1);
    expect(g.phase).toBeLessThan(-(5 / GAIT.stride) * 0.7);
    // a hitstop: the show clock stops while the director still nudges x; the legs hold
    const held = g.phase;
    for (let i = 0; i < 6; i++) g.update(5 + i * 0.1, 1, -1);
    expect(g.phase).toBe(held);
    // a teleport (a new stage) is dropped, not a huge step
    g.update(40, 1 + 1 / 60, -1);
    expect(Math.abs(g.phase - held)).toBeLessThan(0.1);
    // standing still: a slow shuffle in place, never frozen
    const s = new BossGait();
    for (let i = 0; i <= 60; i++) s.update(3, i / 60, -1);
    expect(s.phase).toBeCloseTo(GAIT.idleHz, 1);
  });
  it('warps the leg band: identity at rest, lifted feet leave the ground, the rear stretches the legs', async () => {
    const { legWarp } = await import('./foeBossWarp');
    const W = 40,
      split = 10,
      legH = 20;
    const src = new Uint8ClampedArray(W * (split + legH) * 4);
    for (let y = split; y < split + legH; y++) for (let x = 0; x < W; x++) src.set([x * 5, y * 5, 7, 255], (y * W + x) * 4);
    const pad = 4,
      ow = W + pad * 2,
      oh = legH + 10;
    const out = new Uint8ClampedArray(ow * oh * 4);
    const rest = { phase: 0.25, amp: 0, lift: 0, sink: 0, rise: 0, tilt: 0, tuck: 0 };
    const at = (x: number, y: number) => [...out.subarray((y * ow + x) * 4, (y * ow + x) * 4 + 4)];
    legWarp(src, W, split, legH, rest, out, ow, oh, pad);
    // at rest the bottom row is the band's bottom row, 1:1 (the column reaches one px higher: the overlap)
    expect(at(pad + 7, oh - 1)).toEqual([35, (split + legH - 1) * 5, 7, 255]);
    expect(at(pad + 7, oh - 1 - legH)[3]).toBe(255);
    expect(at(pad + 7, oh - 2 - legH)[3]).toBe(0);
    // phase 0: group A (legs 1, 3, 5) lifts; leg 1's column (x 10 %) is off the ground, leg 2's (25 %) is planted
    legWarp(src, W, split, legH, { ...rest, phase: 0, lift: 4 }, out, ow, oh, pad);
    expect(at(pad + 4, oh - 1)[3]).toBe(0);
    expect(at(pad + 10, oh - 1)[3]).toBe(255);
    // rearing: every column reaches higher, the front (left) most
    legWarp(src, W, split, legH, { ...rest, rise: 4, tilt: 4 }, out, ow, oh, pad);
    const top = (x: number) => {
      for (let y = 0; y < oh; y++) if (at(x, y)[3]) return y;
      return oh;
    };
    expect(top(pad + 2)).toBeLessThan(top(pad + W - 3));
    expect(top(pad + W - 3)).toBeLessThan(oh - 1 - legH);
  });
  it('cuts the bell out at its crown and swings it wider through the telegraph, then clangs', async () => {
    const { inBell, bellAngle, BELL_PIVOT } = await import('./foeBossWarp');
    expect(inBell(187 / 221, 60 / 205)).toBe(true); // the bell's body
    expect(inBell(169 / 221, 45 / 205)).toBe(false); // the frame's left post
    expect(inBell(120 / 221, 100 / 205)).toBe(false); // the heart
    expect(BELL_PIVOT[1]).toBeLessThan(45 / 205);
    const peak = (rear: number) => Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(bellAngle(i / 100, rear, -1))));
    expect(peak(1)).toBeGreaterThan(peak(0) * 4);
    expect(Math.abs(bellAngle(0, 0, 0))).toBeGreaterThan(0.3); // the clang snaps it over
    expect(Math.abs(bellAngle(0, 0, 0.45))).toBeLessThan(0.05); // and it rings down
  });
  it('maps the sim view: hits fade, death and flight clocks start at their stamps', async () => {
    const { bossPoseOf } = await import('./foeBoss');
    const v = { id: 'archbishop', phase: 'second', armor: 0.4, knees: 2, kneesMax: 3, slump: 0.5, climb: 0, pipes: 1, pipesMax: 4, window: -1, windowMult: 1, heart: 0.6, slainAt: 10, fledAt: -1, phaseAt: 0, sealWon: false, verb: '', scars: [] } as const;
    const p = bossPoseOf({ ...v, scars: [] }, 12, 11.9);
    expect(p.hitS).toBeCloseTo(0.1);
    expect(p.dying).toBeCloseTo(2);
    expect(p.phase).toBe('second');
    expect(bossPoseOf({ ...v, scars: [] }, 12, 5).hitS).toBe(-1);
    // the loop runs on the clock it is given (the show clock in game), the hit and death clocks on sim time
    const q = bossPoseOf({ ...v, scars: [] }, 12, 11.9, -1, 7.5);
    expect(q.t).toBe(7.5);
    expect(q.hitS).toBeCloseTo(0.1);
  });
});
