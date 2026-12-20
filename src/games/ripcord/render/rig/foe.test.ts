import { describe, expect, it } from 'vitest';
import type { FoePlace, Level, RunFrame, Solid, Strike } from '../run/types';
import { FINE_SCALE, flashMode, holdMode, hsv, quantise, resample, splitRGBA, VALUE_CAP, type Raw } from './foeArt';
import { RECIPES, procOf } from './foeBits';
import { floorUnder, Gore, wallAt } from './foeGore';
import { FRAMES, paintFoe, SPECS, type Anim, type Look } from './foeKinds';
import { M, Pix } from './foePix';
import { bossHitMode, bossPoseOf, tintFrames } from './foeBoss';
import type { BossView } from '../../sim/boss';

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
  it('gives each faction its own palette, none in the hero\'s colours or violet', () => {
    // one tan block and one violet block, resampled plain under each faction name (no name: the untoned baseline)
    const block = (c: number[]): Raw => {
      const r: Raw = { data: new Uint8ClampedArray(8 * 8 * 4), w: 8, h: 8, ax: 4, ay: 8, ref: 8, cx: 4 };
      for (let i = 0; i < 64; i++) r.data.set([...c, 255], i * 4);
      return r;
    };
    const tan = block([196, 160, 104]),
      violet = block([120, 70, 170]);
    const px = (src: Raw, name: string, x: number, y: number) => {
      const r = resample(src, 1, 'plain', true, name);
      return [...r.data.subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 3)];
    };
    const base = px(tan, '', 4, 4);
    expect(hsv(base)[1]).toBeGreaterThan(0.4); // the untoned source stays warm tan
    // v4: the commons' colours are baked into their cutouts (bestiary.py), so the runtime keeps them
    expect(hsv(px(tan, 'brute-idle', 4, 4))[0]).toBeCloseTo(hsv(base)[0], -1);
    // Siren's violet never survives on a foe, fodder or prop; the cultists' magenta cables do
    for (const name of ['monk-idle', 'acolyte-idle', 'knight-idle', 'hound-idle', 'wraith-idle', 'brute-idle', 'novice-idle', 'rat-idle', 'reliquary', 'archbishop']) {
      const [h, sat] = hsv(px(violet, name, 4, 4));
      expect(sat > 0.15 && h >= 250 && h < 298, name).toBe(false);
    }
    const magenta = block([200, 40, 150]);
    const cab = hsv(px(magenta, 'monk-idle', 4, 4));
    expect(cab[0] > 300 && cab[1] > 0.4).toBe(true);
    // the rim on the top edge follows the faction: the hound's is cold
    const rimHound = px(tan, 'hound-idle', 4, 1);
    const bodyHound = px(tan, 'hound-idle', 4, 4);
    expect(rimHound[2] - rimHound[0]).toBeGreaterThan(bodyHound[2] - bodyHound[0] + 20);
    // the small body's white hit frame is the same whatever the faction
    expect(resample(tan, 1, 'flash', true, 'hound-idle').data).toEqual(resample(tan, 1, 'flash').data);
  });
  it('keeps every foe below the hero\'s ivory hood', () => {
    const white: Raw = { data: new Uint8ClampedArray(10 * 10 * 4), w: 10, h: 10, ax: 5, ay: 10, ref: 10, cx: 5 };
    for (let i = 0; i < 100; i++) white.data.set([250, 248, 240, 255], i * 4);
    const L = (d: Uint8ClampedArray, k: number) => d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11;
    for (const name of ['', 'monk-idle', 'acolyte-idle', 'knight-idle', 'brute-idle', 'market-saint', 'doll-idle', 'imp-idle']) {
      const r = resample(white, 1, 'plain', true, name);
      let max = 0;
      for (let k = 0; k < r.data.length; k += 4) if (r.data[k + 3] === 255) max = Math.max(max, L(r.data, k));
      expect(max, name).toBeLessThanOrEqual(VALUE_CAP + 18);
    }
  });
  it('flashes big bodies as a lighter tint inside a white outline, small ones white', () => {
    expect(flashMode('brute-idle')).toBe('tint');
    expect(flashMode('temple-1')).toBe('tint');
    expect(flashMode('rat-idle')).toBe('flash');
    expect(holdMode('knight-idle')).toBe('edge');
    const r = resample(raw, 0.5, 'tint', true, 'brute-idle'),
      p = resample(raw, 0.5, 'plain', true, 'brute-idle');
    const k = (15 * r.w + 10) * 4;
    const L = (d: Uint8ClampedArray, i: number) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11;
    expect(L(r.data, k)).toBeGreaterThan(L(p.data, k) + 20); // lighter than plain
    expect(L(r.data, k)).toBeLessThan(225); // but never the white blob
    let edge = -1;
    for (let x = 0; x < r.w; x++) if (r.data[(15 * r.w + x) * 4 + 3] === 254) {
      edge = (15 * r.w + x) * 4;
      break;
    }
    expect(L(r.data, edge)).toBeGreaterThan(230); // the white outline
  });
  it('quantises a soft gradient to a few crisp ramps', () => {
    const g: Raw = { data: new Uint8ClampedArray(30 * 30 * 4), w: 30, h: 30, ax: 15, ay: 30, ref: 30, cx: 15 };
    for (let y = 0; y < 30; y++) for (let x = 0; x < 30; x++) g.data.set([60 + x * 4, 50 + y * 3, 40 + x * 2, 255], (y * 30 + x) * 4);
    // the coarse PX-2 stage path (below FINE_SCALE) blends and re-quantises
    const soft = resample(g, 0.4, 'plain', false);
    const cols = new Set<string>();
    for (let k = 0; k < soft.data.length; k += 4) if (soft.data[k + 3] === 255) cols.add(soft.data.subarray(k, k + 3).join());
    // the inner body (before the rim) is a handful of ramps, not 900 shades
    expect(cols.size).toBeLessThan(40);
    const flat = new Uint8ClampedArray(soft.data);
    quantise(flat, 6);
    const c2 = new Set<string>();
    for (let k = 0; k < flat.length; k += 4) if (flat[k + 3] === 255) c2.add(flat.subarray(k, k + 3).join());
    expect(c2.size).toBeLessThanOrEqual(6);
  });
  it('keeps baked palette art crisp on the fine sprite layer (majority vote, no blends)', () => {
    // a 4-colour checker of 2x2 blocks: blending would mint in-between shades, the vote keeps the four
    const pal = [[40, 30, 60], [120, 60, 50], [70, 140, 150], [180, 170, 150]];
    const g: Raw = { data: new Uint8ClampedArray(40 * 40 * 4), w: 40, h: 40, ax: 20, ay: 40, ref: 40, cx: 20 };
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) g.data.set([...pal[((x >> 2) + (y >> 2)) % 4], 255], (y * 40 + x) * 4);
    const count = (scale: number) => {
      const r = resample(g, scale, 'flash', false); // flash: no tone, rim or contrast (only the vote/blend shows)
      const c = new Set<string>();
      for (let k = 0; k < r.data.length; k += 4) if (r.data[k + 3] === 255) c.add(r.data.subarray(k, k + 3).join());
      return c.size;
    };
    expect(FINE_SCALE).toBeLessThanOrEqual(0.6);
    expect(count(0.6)).toBeLessThanOrEqual(2); // flash maps every colour to one of two whites: no blend survives
    const plainFine = resample(g, 0.6, 'plain', false, 'monk-idle');
    const c = new Set<string>();
    for (let k = 0; k < plainFine.data.length; k += 4) if (plainFine.data[k + 3] === 255) c.add(plainFine.data.subarray(k, k + 3).join());
    // four source colours (+ their rim-lit and shadow-line variants), never a smear of blends
    expect(c.size).toBeLessThanOrEqual(12);
    expect(c.size).toBeGreaterThanOrEqual(4);
  });
  it('paints the hound\'s red eye 2 px wide with a hot core', () => {
    const W = 40,
      H = 24;
    const hd: Raw = { data: new Uint8ClampedArray(W * H * 4), w: W, h: H, ax: 20, ay: H, ref: 40, cx: 20 };
    for (let i = 0; i < W * H; i++) hd.data.set([70, 72, 80, 255], i * 4);
    hd.data.set([220, 30, 40, 255], (6 * W + 32) * 4); // a single red source pixel in the head
    const r = resample(hd, 1, 'plain', true, 'hound-idle');
    const at = (x: number, y: number) => [...r.data.subarray((y * r.w + x) * 4, (y * r.w + x) * 4 + 3)];
    expect(at(33, 7)).toEqual([255, 210, 190]);
    expect(at(32, 7)[0]).toBe(255);
    // a plain iron body elsewhere is untouched by the eye
    const none = resample(hd, 1, 'plain', true, 'brute-idle');
    expect([...none.data.subarray((7 * none.w + 33) * 4, (7 * none.w + 33) * 4 + 3)]).not.toEqual([255, 210, 190]);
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
  it('a clang throws sparks off the plate facing the hero, never blood; a thrall rises in embers', () => {
    const g = new Gore();
    const k = foe(1, 'knight', 'idle');
    g.clang(k, frame(0));
    expect(g.drops.length).toBeGreaterThan(5);
    expect(g.drops.every((d) => d.fluid === 4)).toBe(true);
    // thrown back toward the hero (who stands at -x)
    expect(g.drops.filter((d) => d.vx < 0).length).toBeGreaterThan(g.drops.length / 2);
    const r = new Gore();
    r.rise(foe(2, 'monk', 'idle'));
    expect(r.drops.length).toBeGreaterThan(5);
    expect(r.drops.every((d) => d.vy > 0 && d.fluid === 4)).toBe(true); // embers lift
  });
  it('shatter kinds have no halves; heavier strikes throw more', () => {
    const g = new Gore();
    g.kill(foe(1, 'mirror'), frame(0), false, 32);
    g.advance(frame(0.2));
    // a holo panel glitches out whole: one tearing body, no halves, its boards and frame thrown
    expect(g.bodies.filter((b) => !b.pop && !b.glitch).length).toBe(0);
    expect(g.bodies.filter((b) => b.glitch).length).toBe(1);
    expect(g.count().pieces).toBeGreaterThan(3);
    expect(g.drops.some((d) => d.fluid === 2)).toBe(true); // glitch blocks
    for (let t = 0.2; t < 0.9; t += 1 / 30) g.advance(frame(t));
    expect(g.bodies.filter((b) => b.glitch).length).toBe(0); // gone after GLITCH_S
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
  it('blood falling past a ledge end leaves a few short smears, not a red guide line down the face', () => {
    // iter3 #10: drops falling into a chasm past a deck's end face each smeared a new 7 px streak, stacked into one
    // solid 2 px red line from the deck down the whole face (420 s, seed 3 at 875 s).
    // a gap 1.2 u wide between two decks: what the blade throws across falls into it and splashes the far deck's face
    const deck: Solid[] = [
      { id: 2, kind: 'floor', x0: -8, x1: 0, top: 0, bottom: -8, variant: 0 },
      { id: 1, kind: 'floor', x0: 1.2, x1: 12, top: 0, bottom: -8, variant: 0 },
      { id: 3, kind: 'floor', x0: -8, x1: 12, top: -8, bottom: -10, variant: 0 },
    ];
    const lvl: Level = { span: () => [{ x0: -50, x1: 50, solids: deck, features: [], district: 't', seed: 1 }], groundAt: () => 0 };
    const at = (t: number, strikes: Strike[] = []): RunFrame => ({ ...frame(t, strikes), level: lvl, hero: { ...frame(t).hero, x: -1.6, y: 0 } });
    const g = new Gore();
    let t = 0;
    for (let k = 0; k < 16; k++) {
      const st: Strike = { id: k + 1, kind: 'sweep', startAt: t, contactAt: t, endAt: t + 0.3, weight: k % 2 ? 3 : 2, victims: [k + 1] };
      // struck at the near deck's end: halves and drops fly over the gap and rain down the far face
      g.kill({ ...foe(k + 1, k % 2 ? 'monk' : 'brute'), x: -0.3, solidId: 2 }, at(t, [st]), false, 32);
      for (let i = 0; i < 90; i++) g.advance(at((t += 1 / 60), [st]));
    }
    const face = g.decals.filter((d) => d.vert && d.solid === 1 && Math.abs(d.x - 1.2) < 0.05).sort((a, b) => a.y - b.y);
    // a few separate splashes, each at most 10 art px long (smear + drip) and well apart, never a column
    expect(face.length).toBeGreaterThan(0);
    expect(face.length).toBeLessThanOrEqual(3);
    for (const d of face) expect(d.w + (d.drip ? d.drip * 2 + 1 : 0)).toBeLessThanOrEqual(10);
    for (let i = 1; i < face.length; i++) expect(face[i].y - face[i - 1].y).toBeGreaterThan(0.7);
    // not vacuous: the blood did land (on the deck and the far floor)
    expect(g.decals.length).toBeGreaterThan(10);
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
  it('loops the War Temple through stomp and barrage standing, barrage kneeling and pulse with its heart bare', async () => {
    const { templeCycle, templeState, TEMPLE_ATTACK } = await import('./foeTemple');
    expect(templeState({ armor: 1, slump: 0, heart: 0 })).toBe(1);
    expect(templeState({ armor: 0.5, slump: 0, heart: 0 })).toBe(2);
    expect(templeState({ armor: 0.2, slump: 0.1, heart: 0 })).toBe(3);
    expect(templeState({ armor: 0.3, slump: 0.25, heart: 0.7 })).toBe(3); // the sim's heart is 1 - armor: still standing
    expect(templeState({ armor: 0.2, slump: 0.6, heart: 0.8 })).toBe(4);
    expect(templeState({ armor: 0.2, slump: 0.6, heart: 0.8, phase: 'second' })).toBe(5);
    expect(templeState({ armor: 0.05, slump: 0.25, heart: 0.95 })).toBe(5);
    expect(templeCycle(1, 1)).toBeNull(); // idle first
    const st = TEMPLE_ATTACK.stomp;
    expect(templeCycle(1, 2.3)).toEqual({ kind: 'stomp', s: expect.closeTo(0.3) });
    const T = 2 + st.wind + st.act + 1.5 + TEMPLE_ATTACK.barrage.wind + TEMPLE_ATTACK.barrage.act;
    expect(templeCycle(1, 2 + st.wind + st.act + 1.6)?.kind).toBe('barrage');
    expect(templeCycle(1, 2.3 + T * 3)?.kind).toBe('stomp');
    expect(templeCycle(4, 2.0)?.kind).toBe('barrage');
    expect(templeCycle(5, 1.4)?.kind).toBe('pulse');
  });
  it('plays the sim\'s attack event when it sends one, and only for the attack\'s length', async () => {
    const { templeAttackOf, TEMPLE_ATTACK } = await import('./foeTemple');
    const v = { id: 'archbishop', armor: 1, slump: 0, phase: 'first', slainAt: -1, fledAt: -1, knees: 0, kneesMax: 3, pipes: 0, pipesMax: 4, heart: 0, attack: { kind: 'barrage', n: 1, at: 9.5, hit: 10.2, end: 11.4 } } as unknown as BossView;
    const p = bossPoseOf(v, 10, -1, -1, 1); // the show clock alone would be idle
    expect(p.attack).toEqual({ kind: 'barrage', s: expect.closeTo(0.5), wind: expect.closeTo(0.7) });
    // the sim's 0.7 s wind-up plays on the art's telegraph, so the volley leaves on the sim's slam
    expect(templeAttackOf(p, 1)).toEqual({ kind: 'barrage', s: expect.closeTo((0.5 / 0.7) * TEMPLE_ATTACK.barrage.wind) });
    expect(templeAttackOf(bossPoseOf(v, 10.2, -1, -1, 1), 1)?.s).toBeCloseTo(TEMPLE_ATTACK.barrage.wind);
    const late = bossPoseOf(v, 10.2 + TEMPLE_ATTACK.barrage.act + 0.05, -1, -1, 1);
    expect(late.attack).toBeDefined(); // the punish window is still open
    expect(templeAttackOf(late, 1)).toBeNull(); // but the volley is over
    expect(bossPoseOf(v, 11.5, -1, -1, 1).attack).toBeUndefined();
    // a sweep is the heart's pulse once it kneels
    const sw = { ...v, attack: { kind: 'sweep', n: 2, at: 9.5, hit: 10.2, end: 11.4 } } as unknown as BossView;
    expect(templeAttackOf(bossPoseOf(sw, 10, -1, -1, 1), 5)?.kind).toBe('pulse');
    expect(templeAttackOf(bossPoseOf(sw, 10, -1, -1, 1), 1)?.kind).toBe('stomp');
    // no event: the render-side loop (baseline: the same pose without it is not stuck idle)
    const { attack: _a, ...bare } = v as unknown as Record<string, unknown>;
    expect(bossPoseOf(bare as unknown as BossView, 10, -1, -1, 1).attack).toBeUndefined();
    expect(templeAttackOf(bossPoseOf(bare as unknown as BossView, 10, -1, -1, 2.3), 1)?.kind).toBe('stomp');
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

describe('boss pose', () => {
  it('holds the blow\'s stagger through a hitstop (show clock) while the tint stays one real frame', () => {
    const v = { armor: 1, slump: 0, phase: 'first', slainAt: -1, fledAt: -1, knees: 0, kneesMax: 3, pipes: 0, pipesMax: 4, heart: 0 } as unknown as BossView;
    // the blow lands at t = 10 with the show clock at 8; the show clock then stops for 0.2 s of hitstop
    const a = bossPoseOf(v, 10.0, 10, -1, 8.0);
    const b = bossPoseOf(v, 10.2, 10, -1, 8.0);
    expect(a.hitS).toBe(0);
    expect(b.hitS).toBe(0); // frozen with the stage
    expect(b.flashS).toBeCloseTo(0.2); // the tint frame is long over
    // and it resumes when the show clock moves again (baseline: it is not stuck at zero)
    expect(bossPoseOf(v, 10.3, 10, -1, 8.1).hitS).toBeCloseTo(0.1);
    expect(bossPoseOf(v, 10.3, -1, -1, 8.1).hitS).toBe(-1);
  });
});

describe('boss hit modes', () => {
  it('tints one frame only, even when the renderer has no flash clock (v5b #8: the bleached Broker)', () => {
    // baseline: the very first frame of a blow is the lighter tint
    expect(bossHitMode({ hitS: 0, flashS: -1 }, 1)).toBe('tint');
    // the renderer passes flashS -1 (unknown): 0.1 s into the blow it is the pale-outline hold, not the tint
    expect(bossHitMode({ hitS: 0.1, flashS: -1 }, 1)).toBe('edge');
    expect(bossHitMode({ hitS: 0.5, flashS: -1 }, 1)).toBe('plain');
    // a known flash clock wins: frozen show clock, real time moved on
    expect(bossHitMode({ hitS: 0, flashS: 0.2 }, 1)).toBe('edge');
    expect(bossHitMode({ hitS: 0, flashS: -1 }, 0)).toBe('plain');
    // a frozen show clock (hitS held at 0): only the first drawn frame of the blow is the tint
    const seq = [0, 0, 0, 0.1, 0].map((h) => bossHitMode({ hitS: h, flashS: -1 }, 1, tintFrames('t', h)));
    expect(seq).toEqual(['tint', 'edge', 'edge', 'edge', 'tint']); // a new blow (hitS fell back) tints again
  });
});
