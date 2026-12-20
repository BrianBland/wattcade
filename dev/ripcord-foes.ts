// RIPCORD v3 Bestiary harness: every foe kind through every reaction on a two-tier test platform, drawn into a
// low-res pixel stage and scaled up nearest-neighbour (as the run renderer will).
//   /dev/ripcord-foes.html            showcase loop (idle → advance → attack → flinch → launched → cleaved)
//   ?manual=1                          time moves only on window.__advance(ms) (strip capture)
//   ?sheet=1                           every pose frame of every kind, for close inspection
//   ?perf=1                            15 foes + continuous deaths; window.__perf = { avg, p95, frames } ms/frame
//   ?boss=1                            the War Temple (boss=elites: the four elites) through their hit reactions
//   ?boss=1&idle=1                     the War Temple unhurt: its stomp / barrage loop
//   ...&k=0.7&atk=stomp               pin the damage (0…1) and play a sim attack event every 2.4 s
//   ...&walk=5.7                       its legs on the gait clock as if striding +x at 5.7 u/s (backing away)
//   &px=3&u=36                         screen px per art px, art px per world unit
//   &bg=lilac                          mid-lilac backdrop (value-separation check)
//   ?temple=1                          the v6 War Temple rig (render/rig/temple.ts): five damage states side by side
//   ...&anim=walk|windup|slam|recoil|break|fall|limp|strideOff|stand|blow   one anim looping (blow = windup → slam)
//   ?temple=sheet                      every anim × state at fixed seconds (a contact sheet)
//   ?fodder=1                          Run's fodder (ledge) and breakables (floor) alive, then struck down in turn
//                                      (odd ones trampled, no strike); &fodder=perf adds them to the perf count
//   ?bench=cathedral                   every kind standing beside the hero on a district's plates (ferry, market,
//                                      bellyard, cathedral, …), with each one's hit frame and hold below it
import type { FoePlace, FoeReaction, Level, LevelChunk, RunFrame, Solid, Strike, StrikeKind } from '../src/games/ripcord/render/run/types';
import type { Kind } from '../src/games/ripcord/sim/types';
import { drawFoe, drawFoeFx } from '../src/games/ripcord/render/rig';
import { gore, litter } from '../src/games/ripcord/render/rig/foe';
import type { FodderKind, PropKind } from '../src/games/ripcord/render/run/types';
import { loadFoeArt } from '../src/games/ripcord/render/rig/foeArt';
if (!q0().get('procedural')) await loadFoeArt();
function q0() { return new URLSearchParams(location.search); }
import { FRAMES, paintFoe, SPECS, type Anim, type Look } from '../src/games/ripcord/render/rig/foeKinds';
import { foeSprite, foeSpriteCount } from '../src/games/ripcord/render/rig/foeSprites';
import { drawBossRig, type BossLook } from '../src/games/ripcord/render/rig/foeBoss';
import { BossGait } from '../src/games/ripcord/render/rig/foeBossWarp';
import { drawHero, heroReady } from '../src/games/ripcord/render/rig';
import { artSprite } from '../src/games/ripcord/render/rig/foeSprites';
import { flashMode, holdMode, type ArtMode } from '../src/games/ripcord/render/rig/foeArt';
import { drawWarTemple, TEMPLE_ANIM, type TempleAnim, type TempleLook, type TempleState } from '../src/games/ripcord/render/rig/temple';
import paintManifest from '../src/games/ripcord/render/paint/art/manifest.json';

const q = new URLSearchParams(location.search);
const PX = Number(q.get('px') ?? 3);
const U = Number(q.get('u') ?? 36);
const W = innerWidth,
  H = innerHeight;
const canvas = document.getElementById('c') as HTMLCanvasElement;
canvas.width = W;
canvas.height = H;
const out = canvas.getContext('2d')!;
out.imageSmoothingEnabled = false;
const stage = document.createElement('canvas');
stage.width = Math.ceil(W / PX);
stage.height = Math.ceil(H / PX);
const g = stage.getContext('2d')!;
g.imageSmoothingEnabled = false;
const hud = document.getElementById('hud')!;

// ---------- test level: two tiers with chasms ----------
const solids: Solid[] = [
  { id: 1, kind: 'ledge', x0: -2, x1: 4.3, top: 3.3, bottom: 2.75, variant: 0 },
  { id: 2, kind: 'ledge', x0: 5.0, x1: 12.5, top: 3.3, bottom: 2.75, variant: 1 },
  { id: 3, kind: 'floor', x0: -2, x1: 3.0, top: 0, bottom: -3, variant: 2 },
  { id: 4, kind: 'floor', x0: 4.2, x1: 7.6, top: 0, bottom: -3, variant: 3 },
  { id: 5, kind: 'floor', x0: 8.6, x1: 14, top: 0, bottom: -3, variant: 4 },
];
const chunk: LevelChunk = { x0: -10, x1: 30, solids, features: [], district: 'test', seed: 1 };
const level: Level = {
  span: () => [chunk],
  groundAt: (x) => Math.max(-Infinity, ...solids.filter((s) => x >= s.x0 && x <= s.x1).map((s) => s.top)),
};
const cam = { x: 5.5, y: 2.1 };
const toStage = (x: number, y: number): [number, number] => [stage.width / 2 + (x - cam.x) * U, stage.height * 0.5 - (y - cam.y) * U];

function back() {
  const grd = g.createLinearGradient(0, 0, 0, stage.height);
  // &bg=lilac: the cathedral's mid-lilac haze (game frame 1520), where gold foes used to blur in
  const lilac = new URLSearchParams(location.search).get('bg') === 'lilac';
  grd.addColorStop(0, lilac ? '#7a4d77' : '#2a1840');
  grd.addColorStop(1, lilac ? '#5d3e67' : '#120a1f');
  g.fillStyle = grd;
  g.fillRect(0, 0, stage.width, stage.height);
  for (const s of solids) {
    const [x0, y0] = toStage(s.x0, s.top);
    const [x1, y1] = toStage(s.x1, s.bottom);
    const X0 = Math.round(x0),
      Y0 = Math.round(y0),
      w = Math.round(x1 - x0),
      h = Math.round(y1 - y0);
    g.fillStyle = '#2b2238';
    g.fillRect(X0, Y0, w, h);
    g.fillStyle = '#4a3d5e';
    g.fillRect(X0, Y0, w, 2);
    g.fillStyle = '#1a1226';
    for (let x = X0 + ((s.id * 7) % 11); x < X0 + w; x += 12) g.fillRect(x, Y0 + 3, 1, Math.min(h - 3, 8));
    for (let y = Y0 + 10; y < Y0 + h; y += 9) g.fillRect(X0, y, w, 1);
  }
}

// ---------- showcase script ----------
const LOOKS: Array<{ kind: Kind; id: number; x: number; y: number }> = [
  { kind: 'monk', id: 3, x: 1.0, y: 3.3 },
  { kind: 'monk', id: 2, x: 2.9, y: 3.3 }, // acolyte (id % 3 === 2)
  { kind: 'knight', id: 6, x: 6.0, y: 3.3 },
  { kind: 'hound', id: 9, x: 8.1, y: 3.3 },
  { kind: 'wraith', id: 12, x: 10.4, y: 3.3 },
  { kind: 'brute', id: 15, x: 1.6, y: 0 },
  { kind: 'masonry', id: 18, x: 5.2, y: 0 },
  { kind: 'cage', id: 21, x: 9.6, y: 0 },
  { kind: 'mirror', id: 24, x: 11.8, y: 0 },
];
const KINDS: StrikeKind[] = ['cleave', 'sweep', 'uppercut', 'plunge', 'thrust', 'aerial', 'spin', 'execute', 'cleave'];
const LOOP = Number(q.get('loop') ?? 4);
const STEPS: Array<[number, FoeReaction]> = [
  [0, 'idle'],
  [0.45, 'advance'],
  [1.15, 'attack'],
  [1.9, 'flinch'],
  [2.25, 'launched'],
  [2.7, 'dead'],
];
function showcase(t: number) {
  const foes: FoePlace[] = [];
  const strikes: Strike[] = [];
  LOOKS.forEach((L, i) => {
    const lt = t - i * 0.05;
    let r: FoeReaction = 'idle',
      at = 0;
    for (const [s, rr] of STEPS) if (lt >= s) [at, r] = [s, rr];
    const rs = Math.max(0, lt - at);
    let x = L.x,
      y = L.y;
    if (lt > 0.45) x -= Math.min(0.7, lt - 0.45) * 0.35;
    let vx = 0,
      vy = 0,
      spin = 0;
    if (r === 'launched') {
      vx = 1.4;
      vy = 5.5 - 20 * rs;
      x += 1.4 * rs;
      y += 5.5 * rs - 10 * rs * rs;
      spin = rs * 9;
    }
    if (r === 'dead') {
      const ls = 0.45;
      x += 1.4 * ls;
      y += Math.max(0, 5.5 * ls - 10 * ls * ls);
      vx = 1.4;
      vy = 5.5 - 20 * ls;
    }
    foes.push({ id: L.id, kind: L.kind, x, y, solidId: 0, facing: -1, reaction: r, reactionS: rs, vx, vy, spin });
    const w = (1 + (i % 3)) as 1 | 2 | 3;
    strikes.push({ id: i * 2, kind: KINDS[i], startAt: i * 0.05 + 1.7, contactAt: i * 0.05 + 1.9, endAt: i * 0.05 + 2.1, weight: 1, victims: [L.id] });
    strikes.push({ id: i * 2 + 1, kind: KINDS[i], startAt: i * 0.05 + 2.5, contactAt: i * 0.05 + 2.7, endAt: i * 0.05 + 2.9, weight: w, victims: [L.id] });
  });
  return { foes, strikes: strikes.filter((s) => s.startAt <= t) };
}

function frameAt(t: number, foes: FoePlace[], strikes: Strike[]): RunFrame {
  return {
    t,
    level,
    hero: { x: -3, y: 0, vx: 4, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 },
    strikes,
    foes,
    camera: { x: cam.x, y: cam.y, zoom: U * PX, shakeX: 0, shakeY: 0, roll: 0 },
    speed: 0.5,
    freeze: 0,
  };
}

let fxMs = 0;
function drawWorld(frame: RunFrame) {
  back();
  const t0 = performance.now();
  drawFoeFx(g, frame, U, toStage, 'back');
  for (const f of frame.foes) {
    const [sx, sy] = toStage(f.x, f.y);
    g.setTransform(1, 0, 0, 1, Math.round(sx), Math.round(sy));
    drawFoe(g, f, frame, U);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  drawFoeFx(g, frame, U, toStage, 'front');
  fxMs = performance.now() - t0;
}

function present() {
  out.imageSmoothingEnabled = false;
  out.drawImage(stage, 0, 0, stage.width * PX, stage.height * PX);
}

// ---------- sheet: every frame ----------
function sheet() {
  const looks: Look[] = ['monk', 'acolyte', 'knight', 'hound', 'wraith', 'brute', 'masonry', 'cage', 'mirror'];
  const cols: Array<[Anim, number]> = [];
  (['idle', 'walk', 'attack', 'flinch', 'launched', 'dead'] as Anim[]).forEach((a) => {
    for (let f = 0; f < FRAMES[a]; f++) if (a !== 'walk' || f % 2 === 0) cols.push([a, f]);
  });
  const cw = Math.ceil(2.1 * U),
    rh = Math.ceil(2.0 * U);
  stage.width = cw * cols.length + 8;
  stage.height = rh * looks.length + 8;
  g.fillStyle = '#1c1230';
  g.fillRect(0, 0, stage.width, stage.height);
  looks.forEach((l, r) => {
    cols.forEach(([a, f], c) => {
      const s = foeSprite(l, { anim: a, f, armor: l === 'knight', id: l === 'acolyte' ? 2 : 3 }, U, false);
      const sc = Math.min(1, (rh - 4) / s.h, (cw + 20) / s.w);
      g.fillStyle = (r + c) % 2 ? '#24183a' : '#2a1d42';
      g.fillRect(4 + c * cw, 4 + r * rh, cw, rh);
      g.drawImage(s.c, 4 + c * cw + cw / 2 - s.ax * sc, 4 + r * rh + rh - 6 - s.ay * sc, s.w * sc, s.h * sc);
    });
  });
  const scale = Math.max(1, Math.floor(Math.min(W / stage.width, H / stage.height)));
  canvas.width = stage.width * scale;
  canvas.height = stage.height * scale;
  canvas.style.width = canvas.width + 'px';
  canvas.style.height = canvas.height + 'px';
  out.imageSmoothingEnabled = false;
  out.drawImage(stage, 0, 0, canvas.width, canvas.height);
  void paintFoe;
}

// ---------- perf: 15 foes, rolling deaths ----------
const perfLooks: Kind[] = ['monk', 'monk', 'knight', 'hound', 'wraith', 'brute', 'monk', 'hound', 'knight', 'monk', 'monk', 'brute', 'hound', 'knight', 'wraith'];
function perfFrame(t: number) {
  const foes: FoePlace[] = [];
  const strikes: Strike[] = [];
  perfLooks.forEach((k, i) => {
    const cyc = 1.6;
    const lt = t + i * 0.37;
    const n = Math.floor(lt / cyc);
    const ph = lt - n * cyc;
    const id = i + n * 100;
    const r: FoeReaction = ph < 0.9 ? 'advance' : ph < 1.3 ? 'attack' : 'dead';
    const tier = i % 2 ? 3.3 : 0;
    foes.push({ id, kind: k, x: 0.6 + (i % 8) * 1.45, y: tier, solidId: 0, facing: -1, reaction: r, reactionS: r === 'dead' ? ph - 1.3 : ph % 0.9 });
    strikes.push({ id, kind: KINDS[i % KINDS.length], startAt: n * cyc - i * 0.37 + 1.1, contactAt: n * cyc - i * 0.37 + 1.3, endAt: 0, weight: (1 + (i % 3)) as 1 | 2 | 3, victims: [id] });
  });
  return { foes, strikes };
}

// ---------- boss mode ----------
const BOSSES: BossLook[] = ['archbishop', 'kennelmaster', 'ossuary-queen', 'foundry-abbot', 'market-saint'];
const WALK = Number(q.get('walk') ?? 0);
const gaits = BOSSES.map(() => new BossGait());
if (q.get('boss') && q.get('boss') !== 'elites') cam.y = 2.6;
function bossFrame(t: number) {
  back();
  const arch = q.get('boss') !== 'elites';
  const list: BossLook[] = arch ? ['archbishop'] : BOSSES.slice(1);
  const xs = arch ? [5.5] : [1.4, 4.9, 7.0, 10.2];
  list.forEach((b, i) => {
    const [sx, sy] = toStage(xs[i], 0);
    g.setTransform(1, 0, 0, 1, Math.round(sx), Math.round(sy));
    // &idle=1: unhurt and unhit, to watch the stomp / barrage loop
    const idle = q.get('idle') === '1';
    const lt = idle ? 0 : t % LOOP;
    // &k=0.7: pin the damage sweep (0 whole … 1 heart bare); &atk=stomp|barrage|pulse: a sim attack event every 2.4 s
    const k = q.get('k') ? Number(q.get('k')) : lt / LOOP;
    const atk = q.get('atk');
    const hitAt = idle ? undefined : [0.8, 1.5, 2.2, 2.7].find((h) => lt >= h && lt < h + 0.8);
    const dieAt = idle ? Infinity : LOOP - 1.0;
    drawBossRig(g, b, {
      t,
      armor: Math.max(0, 1 - k * 1.3),
      slump: Math.min(1, k * 1.2),
      hitS: hitAt === undefined ? -1 : lt - hitAt,
      phase: k > 0.45 ? 'second' : 'first',
      dying: lt > dieAt ? lt - dieAt : -1,
      facing: -1,
      knees: Math.floor(k * 4),
      kneesMax: 3,
      pipes: Math.floor(k * 5),
      pipesMax: 4,
      heart: Math.min(1, k * 1.4),
      ...(WALK ? { gait: gaits[i].update(t * WALK, t, -1) } : {}),
      ...(atk ? { attack: { kind: atk, s: t % 2.4, wind: 0.7 } } : {}),
    }, U);
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------- fodder: Run's presentation-only bodies ----------
const FODDER: FodderKind[] = ['rat', 'crow', 'imp', 'doll', 'beetle', 'novice'];
const PROPS: PropKind[] = ['urn', 'candelabra', 'crate', 'reliquary', 'skulls', 'lantern', 'pew', 'gargoyle'];
const FLOOP = 2.6;
function fodderFrame(t: number) {
  const foes: FoePlace[] = [];
  const strikes: Strike[] = [];
  const loop = Math.floor(t / FLOOP);
  const lt = t - loop * FLOOP;
  const one = (i: number, x: number, y: number, extra: { fodder?: FodderKind; prop?: PropKind }, air = false) => {
    const id = -(1 + i + loop * 100);
    const die = 1.3 + i * 0.09;
    const struck = i % 3 !== 2;
    const prop = !!extra.prop;
    let r: FoeReaction = prop ? 'idle' : lt < 0.9 ? 'advance' : 'attack';
    let rs = prop ? lt : lt < 0.9 ? lt : lt - 0.9;
    let fx = x - (prop ? 0 : Math.min(lt, die) * 0.5),
      fy = y + (air ? 0.9 - Math.min(lt, die) * 0.35 : 0);
    let vx = prop ? 0 : -3,
      vy = air ? -1.5 : 0;
    if (lt >= die) {
      r = 'dead';
      rs = lt - die;
      vx = struck ? 7 * Math.cos(-0.3) + 1.5 : 6;
      vy = struck ? 7 * Math.sin(-0.3) + 2.5 : 4;
    }
    if (struck) strikes.push({ id: -id, kind: i % 2 ? 'sweep' : 'cleave', startAt: loop * FLOOP + die - 0.12, contactAt: loop * FLOOP + die, endAt: loop * FLOOP + die + 0.4, weight: 1, victims: [id] });
    foes.push({ id, kind: prop ? 'masonry' : 'monk', x: fx, y: fy, solidId: 0, facing: -1, reaction: r, reactionS: rs, vx, vy, ...extra } as FoePlace);
  };
  FODDER.forEach((k, i) => one(i, 0.6 + i * 1.9, 3.3, { fodder: k }, k === 'crow'));
  PROPS.forEach((p, i) => one(6 + i, 0.2 + i * 1.6 + (i >= 2 ? 0.9 : 0) + (i >= 5 ? 0.6 : 0), 0, { prop: p }));
  return { foes, strikes: strikes.filter((st) => st.startAt <= t) };
}

// ---------- bench: every kind beside the hero on a district's plates ----------
const plates = import.meta.glob('../src/games/ripcord/render/paint/art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const BENCH = q.get('bench');
const benchImgs: HTMLImageElement[] = [];
if (BENCH) {
  for (const layer of ['far', 'mid']) {
    const img = new Image();
    img.src = plates[`../src/games/ripcord/render/paint/art/${layer}-${BENCH}.webp`];
    await img.decode().catch(() => undefined);
    benchImgs.push(img);
  }
  await heroReady(U);
}
function benchFrame(t: number) {
  const SW = stage.width,
    SH = stage.height;
  g.setTransform(1, 0, 0, 1, 0, 0);
  const [far, mid] = benchImgs;
  if (far?.width) {
    const k = Math.max(SW / far.width, SH / far.height);
    g.drawImage(far, 0, 0, far.width * k, far.height * k);
  }
  const set = (paintManifest.sets as Record<string, { mid?: { top?: number } }>)[BENCH!];
  if (mid?.width) {
    const k = SW / mid.width;
    g.drawImage(mid, 0, SH - mid.height * k, SW, mid.height * k);
  }
  void set;
  // a dark play band (as the game's actor band) behind each row, so the plates sit back like in play
  const rows = [Math.round(SH * 0.34), Math.round(SH * 0.66), Math.round(SH * 0.95)];
  g.fillStyle = 'rgba(8,4,14,0.35)';
  for (const y of rows) g.fillRect(0, y - 2, SW, 3);
  const hero = { x: 0, y: 0, vx: 0, vy: 0, move: 'run' as const, moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
  const rf = frameAt(t, [], []);
  const putHero = (x: number, y: number) => {
    g.setTransform(1, 0, 0, 1, Math.round(x), y);
    drawHero(g, hero, [], { ...rf, hero }, U);
  };
  const put = (name: string, x: number, y: number, mode: ArtMode = 'plain') => {
    const s = artSprite(name, U, mode);
    if (!s) return 0;
    g.setTransform(1, 0, 0, 1, Math.round(x), y);
    g.drawImage(s.c, -s.ax, -s.ay);
    return s.w;
  };
  // row 1: the hero, then the sim foes (and each one's hit frame + hold, smaller hero for scale at the end)
  let x = U * 0.7;
  putHero(x, rows[0]);
  x += U * 1.1;
  for (const n of ['monk-idle', 'acolyte-idle', 'knight-idle', 'hound-idle', 'wraith-idle', 'brute-idle', 'knight-idle-bare', 'masonry-idle', 'cage-idle', 'mirror-idle']) {
    const w = artSprite(n, U)?.w ?? 0;
    put(n, x + w / 2, rows[0]);
    x += w + U * 0.25;
  }
  putHero(x + U * 0.3, rows[0]);
  // row 2: the elites and hit modes of the big ones
  x = U * 0.6;
  for (const n of ['kennelmaster', 'ossuary-queen', 'foundry-abbot', 'market-saint']) {
    const w = artSprite(n, U)?.w ?? 0;
    put(n, x + w / 2, rows[1]);
    x += w + U * 0.2;
  }
  putHero(x + U * 0.2, rows[1]);
  x += U * 1.2;
  for (const n of ['knight-idle', 'brute-idle', 'monk-idle', 'hound-idle']) {
    for (const m of [flashMode(n), holdMode(n)] as const) {
      const w = artSprite(n, U, m)?.w ?? 0;
      put(n, x + w / 2, rows[1], m);
      x += w + U * 0.1;
    }
    x += U * 0.15;
  }
  // row 3: fodder and props beside the hero, then the War Temple at three-quarter scale
  x = U * 0.6;
  putHero(x, rows[2]);
  x += U * 0.9;
  for (const n of ['rat-idle', 'crow-idle', 'imp-idle', 'doll-idle', 'beetle-idle', 'novice-idle', 'urn', 'candelabra', 'crate', 'reliquary', 'skulls', 'lantern', 'pew', 'gargoyle']) {
    const w = artSprite(n, U)?.w ?? 0;
    put(n, x + w / 2, rows[2]);
    x += w + U * 0.15;
  }
  const arch = artSprite('temple-1', Math.round(U * 0.75));
  if (arch) {
    g.setTransform(1, 0, 0, 1, Math.round(x + arch.ax + U * 0.3), rows[2]);
    g.drawImage(arch.c, -arch.ax, -arch.ay);
    g.setTransform(1, 0, 0, 1, Math.round(x + arch.w + U * 0.9), rows[2]);
    drawHero(g, hero, [], { ...rf, hero }, Math.round(U * 0.75));
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

// ---------- v6 War Temple rig ----------
const ANIMS: TempleAnim[] = ['stand', 'walk', 'windup', 'slam', 'recoil', 'break', 'fall', 'limp', 'strideOff'];
function templeLook(state: TempleState, anim: string, tt: number): TempleLook {
  const lenOf: Record<string, number> = { windup: TEMPLE_ANIM.windup + 0.5, slam: TEMPLE_ANIM.slam + 0.6, recoil: TEMPLE_ANIM.recoil + 0.5, break: TEMPLE_ANIM.break + 0.6, fall: TEMPLE_ANIM.fallDust + 0.8, blow: TEMPLE_ANIM.windup + TEMPLE_ANIM.slam + 1 };
  const L = lenOf[anim] ?? 1e9;
  let s = tt % L;
  let a = anim as TempleAnim;
  if (anim === 'blow') {
    if (s < 0.6) a = 'stand';
    else if (s < 0.6 + TEMPLE_ANIM.windup) ((a = 'windup'), (s -= 0.6));
    else ((a = 'slam'), (s -= 0.6 + TEMPLE_ANIM.windup));
  }
  return { layers: 0, max: 0, state, anim: a, s, facing: 1, t: tt, lost: anim === 'break' ? s : undefined };
}
function templeFrame(tt: number) {
  g.fillStyle = '#1a1424';
  g.fillRect(0, 0, stage.width, stage.height);
  const sheetMode = q.get('temple') === 'sheet';
  const anims: string[] = sheetMode ? ANIMS : [q.get('anim') ?? 'walk'];
  const rows = anims.length;
  const rowH = stage.height / rows;
  const tu = sheetMode ? Math.max(6, Math.floor((rowH * 0.8) / 4.4)) : U;
  for (let r = 0; r < rows; r++) {
    const floor = Math.round(rowH * (r + 1) - (sheetMode ? 4 : stage.height * 0.12));
    g.fillStyle = '#3a2d40';
    g.fillRect(0, floor, stage.width, 2);
    for (let st = 1 as TempleState; st <= 5; st = (st + 1) as TempleState) {
      const x = Math.round(stage.width * (0.08 + (st - 1) * (sheetMode ? 0.12 : 0.19)));
      const sample = sheetMode ? ({ stand: 0.5, walk: 0.3, windup: 0.55, slam: 0.08, recoil: 0.12, break: 0.18, fall: 1.7, limp: 0.25, strideOff: 0.4 } as Record<string, number>)[anims[r]] : tt;
      g.save();
      g.translate(x, floor);
      drawWarTemple(g, templeLook(st, anims[r], sample), tu);
      g.restore();
    }
    if (sheetMode) {
      g.fillStyle = '#d8c8e0';
      g.font = '10px monospace';
      g.fillText(anims[r], stage.width * 0.66, floor - 6);
    }
  }
}

// ---------- loop ----------
type Win = { __advance?: (ms: number) => void; __vclock?: (ms: number) => void; __frames?: number; __perf?: unknown };
const w = window as unknown as Win;
let t = Number(q.get('t0') ?? 0);
let lastLoop = -1;
const costs: number[] = [];
function render() {
  if (q.get('sheet')) return sheet();
  if (q.get('temple')) {
    templeFrame(t);
    present();
    w.__frames = (w.__frames ?? 0) + 1;
    return;
  }
  if (BENCH) {
    benchFrame(t);
    present();
    w.__frames = (w.__frames ?? 0) + 1;
    return;
  }
  if (q.get('boss')) {
    bossFrame(t);
    present();
    w.__frames = (w.__frames ?? 0) + 1;
    return;
  }
  if (q.get('fodder') === '1') {
    const fr = fodderFrame(t);
    drawWorld({ ...frameAt(t, fr.foes, fr.strikes), hero: { x: -3, y: 0, vx: 4, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 } });
    present();
    w.__frames = (w.__frames ?? 0) + 1;
    return;
  }
  if (q.get('perf')) {
    const { foes, strikes } = perfFrame(t);
    if (q.get('fodder') === 'perf') {
      const fr = fodderFrame(t);
      foes.push(...fr.foes);
      strikes.push(...fr.strikes);
    }
    drawWorld(frameAt(t, foes, strikes));
    costs.push(fxMs);
    if (costs.length > 600) costs.shift();
    const sorted = [...costs].sort((a, b) => a - b);
    w.__perf = { avg: costs.reduce((a, b) => a + b, 0) / costs.length, p95: sorted[Math.floor(sorted.length * 0.95)], frames: costs.length, counts: gore.count(), sprites: foeSpriteCount() };
    hud.textContent = JSON.stringify(w.__perf);
  } else {
    const lt = t % LOOP;
    const loop = Math.floor(t / LOOP);
    if (loop !== lastLoop) {
      gore.reset();
      litter.reset();
      lastLoop = loop;
    }
    const { foes, strikes } = showcase(lt);
    drawWorld(frameAt(lt, foes, strikes));
  }
  present();
  w.__frames = (w.__frames ?? 0) + 1;
}
// warm the cache so the first captured frames do not hitch
for (const l of ['monk', 'acolyte', 'knight', 'hound', 'wraith', 'brute'] as Look[]) for (const a of ['idle', 'walk', 'attack'] as Anim[]) for (let f = 0; f < FRAMES[a]; f++) foeSprite(l, { anim: a, f, armor: l === 'knight', id: 3 }, U);
void SPECS;
if (q.get('manual')) {
  w.__advance = (ms) => {
    w.__vclock?.(ms);
    t += ms / 1000;
    render();
  };
  render();
} else {
  let last = performance.now();
  const loop = (now: number) => {
    t += Math.min(0.1, (now - last) / 1000);
    last = now;
    render();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
