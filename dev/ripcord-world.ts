// RIPCORD v3 world painter harness: scrolls a district's pixel stage with a debug camera over a sample level.
//   /dev/ripcord-world.html?district=foundry&speed=8&u=30&px=3&prog=0.5&insetB=92&manual=1
// manual=1: time moves only when a script calls window.__advance(ms) (frame-exact captures, see strip.mjs --url).
// window.__bench(n) renders n frames and returns { back, front, total } mean ms per frame and the worst frame.
import type { State } from '../src/games/ripcord/sim/game';
import type { Feature, FeatureKind, FoePlace, HeroPose, Level, LevelChunk, PropKind, RunFrame, Solid, SolidKind } from '../src/games/ripcord/render/run/types';
import { createPainter, createPixelStage } from '../src/games/ripcord/render/paint';
import { drawHero } from '../src/games/ripcord/render/rig';

const q = new URLSearchParams(location.search);
const district = q.get('district') ?? 'bellyard';
/** &next=foundry: odd chunks belong to a second district (tests the backdrop crossfade). */
const next = q.get('next');
const districtAt = (i: number) => (next && i % 2 ? next : district);
const theme = q.get('theme') ?? undefined;
const speed = Number(q.get('speed') ?? 8);
const U = Number(q.get('u') ?? 30);
const PX = Number(q.get('px') ?? 3);
const prog = Number(q.get('prog') ?? 0.4);
const insetB = Number(q.get('insetB') ?? 92);
const reduced = q.get('reducedMotion') === '1';
const X0 = Number(q.get('x0') ?? 4);
/** &freeze=1: every 30 frames the next 6 are a hitstop (RunFrame.freeze > 0, camera and hero held while frame.t runs
 *  on, as in the game); &hero=0 leaves the hero out, so a frozen frame must match the one before it exactly. */
const freezeTest = q.get('freeze') === '1';
const showHero = q.get('hero') !== '0';
/** &props=1: flame-carrying breakables (FoePlace.prop) on the floor ahead, broken as the hero runs through them, to
 *  check the painter's light pools (the harness draws no foe sprites, only a placeholder post). */
const withProps = q.get('props') === '1';
/** &level=0: no solids or features (the backdrop alone, for plate checks). */
const noLevel = q.get('level') === '0';

// ---------- a small deterministic sample level (Run's real one replaces it in the game) ----------
const CH = 24;
function hash(a: number, b: number) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function makeChunk(i: number): LevelChunk {
  if (noLevel) return { x0: i * CH, x1: i * CH + CH, solids: [], features: [], district: districtAt(i), seed: i * 7919 + 17 };
  const x0 = i * CH,
    x1 = x0 + CH;
  const R = (k: number) => hash(i + 101, k);
  const solids: Solid[] = [];
  const features: Feature[] = [];
  let id = i * 1000;
  const S = (kind: SolidKind, a: number, b: number, top: number, bottom: number, variant: number, topR?: number) =>
    solids.push({ id: id++, kind, x0: a, x1: b, top, bottom, variant, ...(topR !== undefined ? { topR } : {}) });
  const F = (kind: FeatureKind, x: number, y: number, w: number, h: number, variant = 0) =>
    features.push({ id: id++, kind, x, y, w, h, variant });
  const train = /kennel|train/.test(districtAt(i)) || theme === 'kennel';
  if (train) {
    // a row of cars with couplings and a gap or two
    let x = x0 + 0.5;
    while (x < x1 - 4) {
      const len = 6 + Math.floor(R(x) * 5);
      const e = Math.min(x1 - 0.5, x + len);
      S('car', x, e, 1.6, -0.2, Math.floor(R(x + 1) * 8));
      if (R(x + 2) < 0.4) F('chain', (x + e) / 2, 6.5, 0, 3.5);
      x = e + 1.2 + R(x + 3) * 1.6;
    }
    S('floor', x0, x1, -2.2, -40, 1);
    F('rail', x0, -2.0, CH, 0);
    return { x0, x1, solids, features, district: districtAt(i), seed: i * 7919 + 17 };
  }
  // ground with a chasm, a stair up to a wall, a ledge over the gap, a roof, a bridge, a scaffold
  const g0 = Math.round((R(1) - 0.5) * 2) * 0.5;
  const gapAt = x0 + 8 + R(2) * 4,
    gapW = 2.5 + R(3) * 2;
  S('floor', x0, gapAt, g0, -40, Math.floor(R(4) * 8));
  F('gap', gapAt, g0, gapW, 0);
  const g1 = g0 + (R(5) < 0.5 ? 1 : -1) * 0.5;
  const after = gapAt + gapW;
  S('floor', after, x1, g1, -40, Math.floor(R(6) * 8));
  // a ledge high over the chasm with a chain to swing from
  S('ledge', gapAt - 1.5, gapAt + gapW * 0.6, g0 + 2.8, g0 + 2.2, Math.floor(R(7) * 8));
  F('chain', gapAt + gapW * 0.8, g0 + 7.5, 0, 3.2);
  // a back wall with stained glass and torches
  const wx = x0 + 1 + R(8) * 3;
  S('wall', wx, wx + 4.5, g0 + 4.2, g0, Math.floor(R(9) * 8));
  F('window', wx + 1.2, g0 + 1.4, 1.1, 2.2, Math.floor(R(10) * 6));
  F('window', wx + 2.8, g0 + 1.4, 0.9, 1.9, Math.floor(R(11) * 6));
  F('torch', wx + 0.6, g0 + 1.6, 0, 0);
  F('banner', wx + 4.6, g0 + 3.9, 0.55, 1.6, 0);
  // stairs up to a roof run
  const sx = after + 1.5;
  S('stair', sx, sx + 2.4, g1, -40, 2, g1 + 1.5);
  S('roof', sx + 2.4, sx + 7, g1 + 1.5, -40, Math.floor(R(12) * 8));
  F('bell', sx + 5, g1 + 7, 0, 2.6);
  // a bridge with arches and a pillar
  const bx = sx + 7.5;
  if (bx + 5 < x1) {
    S('bridge', bx, bx + 4.5, g1 + 2.2, g1 + 0.6, Math.floor(R(13) * 8));
    S('pillar', bx + 4.6, bx + 5.3, g1 + 3.4, g1, 1);
    F('spikes', bx + 1, g1, 1.4, 0.3);
  }
  if (R(14) < 0.6) {
    const scx = x0 + 15 + R(15) * 4;
    if (scx + 3 < x1) S('scaffold', scx, scx + 3, g1 + 3.6, g1, 0);
  }
  if (/foundry/.test(districtAt(i))) F('pipe', x0 + 18, g1, 0.3, 3.5, 0);
  if (R(16) < 0.5) F('door', x0 + 20.5, g1, 0.7, 1.2, 0);
  return { x0, x1, solids, features, district: districtAt(i), seed: i * 7919 + 17 };
}
const chunkCache = new Map<number, LevelChunk>();
const chunk = (i: number) => {
  let c = chunkCache.get(i);
  if (!c) chunkCache.set(i, (c = makeChunk(i)));
  return c;
};
const level: Level = {
  span(a, b) {
    const out: LevelChunk[] = [];
    for (let i = Math.floor(a / CH); i <= Math.floor(b / CH); i++) out.push(chunk(i));
    return out;
  },
  groundAt(x) {
    let best = -Infinity;
    for (const c of this.span(x, x)) for (const s of c.solids) if (x >= s.x0 && x <= s.x1 && s.kind !== 'wall' && s.kind !== 'pillar') best = Math.max(best, s.topR === undefined ? s.top : s.top + ((s.topR - s.top) * (x - s.x0)) / (s.x1 - s.x0));
    return best;
  },
};

// ---------- the page ----------
const app = document.getElementById('app')!;
const canvas = document.createElement('canvas');
canvas.style.cssText = 'width:100%;height:100%;display:block';
app.appendChild(canvas);
const stage = createPixelStage();
const painter = createPainter({ motion: reduced ? 0 : 1 });
await painter.ready();

const fakeState = { stage: { index: Math.round(prog * 11), count: 12, districtName: district, theme: theme ?? district } } as unknown as State;
let t = 0,
  camY = 1.5,
  travel = 0,
  frameNo = 0,
  strikeT = 0;
const times = { back: 0, front: 0, n: 0, max: 0 };
let benching = false;
function frame(dt: number) {
  t += dt;
  const frozen = freezeTest && frameNo++ % 30 >= 24;
  if (!frozen) travel += dt;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const dpr = Math.min(1.5, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  if (stage.resize(w, h, PX, insetB)) painter.resize(stage.stage);
  const x = X0 + travel * speed;
  const gy = level.groundAt(x + 2);
  if (Number.isFinite(gy) && !frozen) camY += (gy + 1.6 - camY) * Math.min(1, dt * 2.5);
  const hero: HeroPose = { x, y: Number.isFinite(level.groundAt(x)) ? level.groundAt(x) : camY - 1.6, vx: speed, vy: 0, move: 'run', moveT: (travel * 2) % 1, moveS: travel % 0.5, grounded: true, lean: 0.1, spin: 0 };
  // a heavy swing lands every 1.3 s of travel (its contact flash must hold through a freeze, not fade)
  if (Math.floor(travel / 0.65) % 2) strikeT ||= t;
  else strikeT = 0;
  const foes: FoePlace[] = [];
  if (withProps) {
    const kinds: PropKind[] = ['candelabra', 'lantern', 'reliquary'];
    for (let i = 0; i < 12; i++) {
      const px = X0 + 3 + i * 2.6;
      const y = level.groundAt(px);
      if (!Number.isFinite(y)) continue;
      const broke = x > px - 0.3;
      foes.push({ id: -1 - i, kind: 'masonry', x: px, y, solidId: 0, facing: -1, reaction: broke ? 'dead' : 'idle', reactionS: broke ? (x - px + 0.3) / speed : 0, prop: kinds[i % 3] });
    }
  }
  const rf: RunFrame = {
    t,
    level,
    hero,
    strikes: strikeT ? [{ id: 1, kind: 'cleave', startAt: strikeT - 0.15, contactAt: strikeT, endAt: strikeT + 0.4, weight: 2, victims: [], soul: 'Blood' }] : [],
    foes,
    camera: { x: x + 1.2, y: camY, zoom: U * PX, shakeX: 0, shakeY: 0, roll: 0 },
    speed: Math.min(1, speed / 12),
    freeze: frozen ? 0.1 : 0,
  };
  const g = stage.begin();
  const v = stage.view(rf.camera);
  const t0 = performance.now();
  painter.back(g, rf, fakeState, v.toScreen);
  if (benching) g.getImageData(0, 0, 1, 1); // flush the GPU queue so the time is real
  const t1 = performance.now();
  // the hero, for scale (the rig placeholder until Blade lands)
  const [hx, hy] = v.toScreen(hero.x, hero.y);
  if (showHero) {
    g.save();
    g.translate(Math.round(hx), Math.round(hy));
    drawHero(g, hero, rf.strikes, rf, v.u);
    g.restore();
  }
  for (const f of foes) {
    if (f.reaction === 'dead') continue;
    const [fx, fy] = v.toScreen(f.x, f.y);
    g.fillStyle = '#d8c8a0';
    g.fillRect(Math.round(fx) - 1, Math.round(fy - v.u * (f.prop === 'candelabra' ? 0.9 : 0.5)), 3, Math.round(v.u * (f.prop === 'candelabra' ? 0.9 : 0.5)));
  }
  const t2 = performance.now();
  const t2b = performance.now();
  painter.front(g, rf, fakeState, v.toScreen);
  if (benching) g.getImageData(0, 0, 1, 1);
  const t3 = performance.now();
  const out = canvas.getContext('2d', { alpha: false })!;
  out.setTransform(dpr, 0, 0, dpr, 0, 0);
  stage.present(out, 0, 0, w, h, rf.camera, { under: (g) => painter.under?.(g) });
  // HUD inset guide
  out.fillStyle = 'rgba(10,8,20,0.82)';
  out.fillRect(0, h - insetB, w, insetB);
  times.back += t1 - t0;
  times.front += t3 - t2b;
  times.max = Math.max(times.max, t1 - t0 + t3 - t2b);
  void t2;
  times.n++;
}

(window as unknown as { __stats?: () => unknown }).__stats = () => painter.stats?.();
type W = { __advance?: (ms: number) => void; __vclock?: (ms: number) => void; __bench?: (n: number) => { back: number; front: number; total: number; worst: number }; __frames?: number };
const win = window as unknown as W;
win.__bench = (n: number) => {
  times.back = times.front = times.n = times.max = 0;
  benching = true;
  for (let i = 0; i < n; i++) frame(1 / 60);
  benching = false;
  return { back: times.back / times.n, front: times.front / times.n, total: (times.back + times.front) / times.n, worst: times.max };
};
if (q.get('manual')) {
  win.__advance = (ms) => {
    win.__vclock?.(ms);
    frame(ms / 1000);
    win.__frames = (win.__frames ?? 0) + 1;
  };
  frame(0);
} else {
  let last = performance.now();
  const loop = (now: number) => {
    frame(Math.min(0.05, (now - last) / 1000));
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
