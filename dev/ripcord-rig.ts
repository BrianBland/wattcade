// RIPCORD v4 hero rig bench (Blade): loops every move and every strike kind on a test platform, drawn through the real
// drawHero into a low-res pixel stage scaled up nearest-neighbour.
//   /dev/ripcord-rig.html                      all moves, then every strike kind at each weight
//   ?mode=moves | strikes | planner            one family (planner: a sim-like kill stream through planStrikes)
//   ?move=flip  ?kind=cleave&w=2               loop one move / one strike
//   &u=36 &px=3 &vx=0 &onion=1 &slow=0.25      art px per unit, screen px per art px, run speed in strikes, onion skin
//   &label=0                                   no text overlay (art-pixel captures at px=1)
//   &bg=pink                                   the bell yard's mid-value pink sky (readability checks)
//   &form=kick|flick &size=0.3                 a fodder kick or flick, and the victim size the smear scales by
//   &rune=Maw|Blood|…|Feedback|cycle &glow=Maw,Blood   the blade's form (cycle: every form in turn, 1.6 s each) and glow
//   &slop=stumble|scramble|flail|clipped|recoil|hanged|hurt|cycle  option C's blunder poses (cycle: each for 1 s)
//   &manual=1                                  frame-exact: time moves only via window.__advance(ms) (strip.mjs)
// Keys: space pause, ←/→ step a frame, o onion skin, s slow motion.
import { drawHero, heroReady, rigOptions } from '../src/games/ripcord/render/rig';
import { bladeInput, isRune, isSoul, soulsOf, type Rune } from '../src/games/ripcord/render/rig/heroBlade';
import { ANTICIPATION, DIR, FOLLOW, REACH, RECOVER, createStrikePlanner, foeHold, freezeAt, heroHold } from '../src/games/ripcord/render/run/strikes';
import type { FoePlace, HeroPose, Level, Move, RunFrame, Strike, StrikeKind } from '../src/games/ripcord/render/run/types';

const q = new URLSearchParams(location.search);
const U = Number(q.get('u') ?? 36);
const PX = Number(q.get('px') ?? 3);
const manual = q.has('manual');
let onion = q.get('onion') === '1';
let slow = Number(q.get('slow') ?? 1);
const screen = document.querySelector<HTMLCanvasElement>('#screen')!;
const sg = screen.getContext('2d')!;
const stage = document.createElement('canvas');
const g = stage.getContext('2d')!;
const heroLayer = document.createElement('canvas');
const hg = heroLayer.getContext('2d')!;
const ghosts: HTMLCanvasElement[] = [];
let SW = 0,
  SH = 0,
  baseFloor = 0;
function resize() {
  screen.width = innerWidth;
  screen.height = innerHeight;
  SW = Math.floor(innerWidth / PX);
  SH = Math.floor(innerHeight / PX);
  stage.width = heroLayer.width = SW;
  stage.height = heroLayer.height = SH;
  baseFloor = Math.round(SH * Number(q.get('floor') ?? 0.7));
}
resize();
addEventListener('resize', resize);

// ---------- choreography ----------
type Seg = { move: Move; dur: number; label?: string };
const GRAV = 24;
const MOVES: Seg[] = [
  { move: 'run', dur: 1.4 },
  { move: 'sprint', dur: 1.2 },
  { move: 'jump', dur: 0.3, label: 'jump → flip → fall → land' },
  { move: 'flip', dur: 0.45 },
  { move: 'fall', dur: 0.25 },
  { move: 'land', dur: 0.2 },
  { move: 'roll', dur: 0.45 },
  { move: 'run', dur: 0.6 },
  { move: 'jump', dur: 0.3, label: 'jump → double kick' },
  { move: 'double', dur: 0.4 },
  { move: 'fall', dur: 0.45 },
  { move: 'land', dur: 0.18 },
  { move: 'slide', dur: 0.6 },
  { move: 'run', dur: 0.4 },
  { move: 'vault', dur: 0.4 },
  { move: 'run', dur: 0.4 },
  { move: 'wallrun', dur: 0.55 },
  { move: 'walljump', dur: 0.4 },
  { move: 'fall', dur: 0.35 },
  { move: 'ledge', dur: 0.7 },
  { move: 'run', dur: 0.4 },
  { move: 'swing', dur: 1.1 },
  { move: 'fall', dur: 0.2 },
  { move: 'dive', dur: 0.35 },
  { move: 'plunge', dur: 0.3 },
  { move: 'land', dur: 0.25 },
  { move: 'dash', dur: 0.4 },
  { move: 'grind', dur: 0.8 },
  { move: 'run', dur: 0.6 },
];
const AIR: Move[] = ['jump', 'flip', 'double', 'fall', 'walljump', 'swing', 'dive', 'plunge', 'ledge', 'wallrun', 'vault'];

/** Integrate a simple body through the segment list: x/y/v per move, so poses get honest velocities. */
function choreo(list: Seg[], t: number): HeroPose & { label: string } {
  const total = list.reduce((a, s) => a + s.dur, 0);
  let tt = ((t % total) + total) % total;
  const lap = Math.floor(t / total);
  let x = lap * 40,
    y = 0,
    vx = 6,
    vy = 0,
    spin = 0;
  let label = '';
  const dt = 1 / 240;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.label) label = s.label;
    const end = Math.min(tt, s.dur);
    // per-move entry impulses
    if (s.move === 'jump') vy = 7.5;
    if (s.move === 'double') vy = 7;
    if (s.move === 'walljump') (vy = 6.5), (vx = 5);
    if (s.move === 'vault') vy = 3.6;
    if (s.move === 'dive') (vy = -6), (vx = 9);
    if (s.move === 'plunge') (vy = -14), (vx = 0.5);
    if (s.move === 'wallrun') vy = 4.5;
    for (let k = 0; k < end; k += dt) {
      const ground = y <= 0 && vy <= 0;
      switch (s.move) {
        case 'run': vx += (6 - vx) * 0.05; break;
        case 'sprint': vx += (10 - vx) * 0.05; break;
        case 'dash': vx = 15; break;
        case 'slide': vx += (7 - vx) * 0.02; break;
        case 'roll': vx = 7; spin = (k / s.dur) * Math.PI * 2; break;
        case 'flip': spin = Math.min(1, k / s.dur) * Math.PI * 2; break;
        case 'land': vx += (4 - vx) * 0.1; break;
        case 'grind': vx = 8; break;
        case 'swing': {
          const a = Math.sin((k / s.dur) * Math.PI * 1.3 - 0.9) * 0.9;
          spin = -a * 0.6;
          vx = 5 + Math.cos(a) * 3;
          vy = Math.sin((k / s.dur) * Math.PI * 1.3) * 3;
          break;
        }
        case 'ledge': vx = k < s.dur * 0.3 ? 0 : 2; vy = k < s.dur * 0.3 ? 0 : 3.2; break;
      }
      const floats = s.move === 'swing' || s.move === 'ledge' || s.move === 'wallrun';
      if (!floats && !ground) vy -= GRAV * dt * (s.move === 'wallrun' ? 0.5 : 1);
      if (s.move === 'wallrun') vy -= GRAV * 0.35 * dt;
      x += vx * dt;
      y += vy * dt;
      if (y < 0) (y = 0), (vy = Math.max(0, vy));
    }
    if (tt <= s.dur) {
      const nxt = list[(i + 1) % list.length];
      const grounded = y <= 0.001 && !AIR.includes(s.move);
      return {
        x, y, vx, vy, move: s.move, moveT: tt / s.dur, moveS: tt, grounded, lean: 0, spin,
        next: { move: nxt.move, inS: s.dur - tt }, label: label || s.move,
      };
    }
    tt -= s.dur;
    if (s.move !== 'roll' && s.move !== 'flip' && s.move !== 'swing') spin = 0;
    if (s.move === 'roll' || s.move === 'flip') spin = 0;
  }
  return { x, y, vx, vy, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0, label: 'run' };
}

// ---------- strike reel ----------
const KINDS: StrikeKind[] = ['cleave', 'uppercut', 'sweep', 'thrust', 'spin', 'execute', 'aerial', 'plunge'];
type Demo = { kind: StrikeKind; w: 1 | 2 | 3; t0: number; dur: number; strike: Strike };
function demos(): Demo[] {
  const list: Demo[] = [];
  const kinds = q.get('kind') ? [q.get('kind') as StrikeKind] : KINDS;
  const ws = (q.get('w') ? [Number(q.get('w'))] : [1, 2, 3]) as Array<1 | 2 | 3>;
  let t = 0;
  let id = 1;
  for (const kind of kinds)
    for (const w of ws) {
      const lead = kind === 'aerial' || kind === 'plunge' ? 0.55 : 0.35;
      const startAt = t + lead;
      const contactAt = startAt + ANTICIPATION[w];
      const endAt = contactAt + heroHold({ weight: w }) + FOLLOW[w] + RECOVER[w];
      const dir = DIR[kind];
      const reach = REACH[kind];
      const form = q.get('form') ?? undefined;
      const size = q.get('size') ? Number(q.get('size')) : form ? 0.3 : undefined;
      const strike = { id: id++, kind, startAt, contactAt, endAt, weight: w, victims: [1], dead: [1], dir, reach: form === 'kick' ? 0.6 : reach, form, size } as Strike;
      const dur = endAt - t + 0.45;
      list.push({ kind, w, t0: t, dur, strike });
      t += dur;
    }
  return list;
}
const DEMOS = demos();
const DEMO_T = DEMOS.reduce((a, d) => a + d.dur, 0);

function strikeFrame(t: number) {
  const lap = Math.floor(t / DEMO_T);
  const tt = t - lap * DEMO_T;
  const d = DEMOS.find((x) => tt >= x.t0 && tt < x.t0 + x.dur) ?? DEMOS[0];
  const off = lap * DEMO_T;
  const s = { ...d.strike, startAt: d.strike.startAt + off, contactAt: d.strike.contactAt + off, endAt: d.strike.endAt + off };
  const vx = Number(q.get('vx') ?? 0);
  const air = d.kind === 'aerial' || d.kind === 'plunge';
  let y = 0,
    vy = 0;
  if (air) {
    // Jump so the contact lands at the apex (aerial) or plunge down onto the floor at contact.
    const tc = s.contactAt - t;
    if (d.kind === 'aerial') {
      const T = 0.38;
      const k = (t - (s.contactAt - T)) / (2 * T);
      if (k > 0 && k < 1) {
        y = 4 * 1.3 * k * (1 - k);
        vy = 1.3 * 4 * (1 - 2 * k) / (2 * T);
      }
    } else {
      const k = 1 - Math.max(0, Math.min(1, tc / 0.55));
      if (tc > 0) {
        y = 1.6 * (1 - k * k);
        vy = -6 * k;
      }
    }
  }
  const x = vx * t;
  const move: Move = air && y > 0.01 ? (d.kind === 'plunge' ? 'plunge' : vy > 0 ? 'jump' : 'fall') : vx > 7 ? 'sprint' : vx > 0.5 ? 'run' : 'run';
  const hero: HeroPose = { x, y, vx, vy, move, moveT: 0.5, moveS: 0.3, grounded: y <= 0.01, lean: 0, spin: 0 };
  return { hero, strikes: [s], label: `${d.kind} · weight ${d.w}`, demo: d };
}

// ---------- planner reel: a sim-like stream of kills through the real planner ----------
const planner = createStrikePlanner();
type Fx = { id: number; at: number; kind: string; x: number; power: number; weight: number; foe: string };
const STREAM: Fx[] = [];
{
  let t = 0.5,
    id = 1;
  while (t < 40) {
    // bursts of fast kills (a windmill the baseline drew as 8 swings a second) between calmer stretches
    const burst = Math.floor(t / 4) % 2 === 0;
    t += burst ? 0.13 : 0.6 + ((id * 37) % 10) / 20;
    STREAM.push({ id: id++, at: t, kind: 'kill', x: 0.3, power: id % 5 === 0 ? 2 : 1, weight: id % 5 === 0 ? 2 : 1, foe: id % 5 === 0 ? 'knight' : 'monk' });
  }
}
function plannerFrame(t: number) {
  const tt = t % 40;
  const vx = 6;
  const hero: HeroPose = { x: vx * t, y: 0, vx, vy: 0, move: 'run', moveT: 0, moveS: 0, grounded: true, lean: 0, spin: 0 };
  if (tt < 0.05) planner.reset();
  const strikes = planner.plan({ t: tt, fx: STREAM.filter((f) => f.at <= tt && tt - f.at < 2.6), enemies: [] }, tt, hero, []);
  const shifted = strikes.map((s) => ({ ...s, startAt: s.startAt + (t - tt), contactAt: s.contactAt + (t - tt), endAt: s.endAt + (t - tt) }));
  const hits = STREAM.filter((f) => f.at <= tt && tt - f.at < 1.2).length;
  return { hero, strikes: shifted, label: `planner: ${hits} sim kills in the last 1.2 s → ${strikes.filter((s) => s.contactAt <= tt && tt - s.contactAt < 1.2).length} swings` };
}

// ---------- drawing ----------
const level: Level = { span: () => [], groundAt: () => 0 };
/** drawHero cost (ms) for the frame-cost probe: window.__rigStats. */
const stats = { n: 0, total: 0, max: 0 };
(window as unknown as { __rigStats: typeof stats }).__rigStats = stats;
let camX = 0,
  camY = 0;
function frame(t: number) {
  const mode = q.get('mode') ?? 'all';
  const move = q.get('move') as Move | null;
  let hero: HeroPose,
    strikes: Strike[] = [],
    label = '',
    demo: Demo | undefined;
  const movesT = MOVES.reduce((a, s) => a + s.dur, 0);
  const useMoves = move ? true : mode === 'moves' || (mode === 'all' && t % (movesT + DEMO_T) < movesT);
  if (mode === 'planner') ({ hero, strikes, label } = plannerFrame(t));
  else if (q.get('kind') || mode === 'strikes' || (!useMoves && mode === 'all')) {
    const r = strikeFrame(mode === 'all' ? (t % (movesT + DEMO_T)) - movesT + Math.floor(t / (movesT + DEMO_T)) * DEMO_T : t);
    ({ hero, strikes, label, demo } = r);
  } else {
    const list = move ? [{ move, dur: move === 'run' || move === 'sprint' ? 2 : 0.8 }, ...(AIR.includes(move) ? [{ move: 'land' as Move, dur: 0.3 }, { move: 'run' as Move, dur: 0.5 }] : [])] : MOVES;
    const c = choreo(list, t);
    hero = c;
    label = c.label + ' · ' + c.move;
  }
  if (q.get('slop')) {
    const KINDS = ['stumble', 'scramble', 'flail', 'clipped', 'recoil', 'hanged', 'hurt'] as const;
    const kind = q.get('slop') === 'cycle' ? KINDS[Math.floor(t) % KINDS.length] : (q.get('slop') as (typeof KINDS)[number]);
    hero = { ...hero, slop: { kind, k: Math.min(1, (t % 1) * 4) } };
  }
  camX += (hero.x - camX) * (manual ? 1 : 0.25);
  if (Math.abs(hero.x - camX) > 8) camX = hero.x;
  // Follow jumps vertically (lagging, like a game camera) so airborne moves stay in frame.
  camY += (Math.max(0, hero.y - 0.6) - camY) * 0.2;
  const FLOOR = baseFloor + Math.round(camY * U);
  const fz = freezeAt(strikes, t, rigOptions.motion);
  // &halo=r,g,b: the deck's soul tease on the halo teeth, a notch per 0.3 s.
  if (q.get('halo')) {
    const c = q.get('halo')!.split(',').map(Number) as [number, number, number];
    rigOptions.haloTint = { c, k: 0.85 };
    rigOptions.haloTick = Math.floor(t / 0.3);
  }
  if (q.get('rune')) {
    const RUNES: Array<Rune | null> = [null, 'Maw', 'Blood', 'Volt', 'Siren', 'Frenzy', 'Grinder', 'Banshee', 'Feedback'];
    const r = q.get('rune') === 'cycle' ? RUNES[Math.floor(t / 1.6) % RUNES.length] : isRune(q.get('rune')) ? (q.get('rune') as Rune) : null;
    bladeInput.form = r;
    bladeInput.glow = q.get('glow') ? q.get('glow')!.split(',').filter(isSoul) : r ? soulsOf(r) : [];
  }
  const rf: RunFrame = {
    t, level, hero, strikes, foes: [] as FoePlace[], camera: { x: camX, y: 0, zoom: U * PX, shakeX: 0, shakeY: 0, roll: 0 }, speed: Math.min(1, Math.abs(hero.vx) / 12), freeze: fz.hero,
  };
  // backdrop (&bg=pink: the bell yard's mid-value pink sky, the hardest one to read him against)
  if (q.get('bg') === 'pink') {
    const sky = g.createLinearGradient(0, 0, 0, SH);
    sky.addColorStop(0, '#a75181');
    sky.addColorStop(0.6, '#ba6b8d');
    sky.addColorStop(1, '#95497d');
    g.fillStyle = sky;
    g.fillRect(0, 0, SW, SH);
    g.fillStyle = '#7d3f6c';
    for (let i = 0; i < 9; i++) g.fillRect(Math.round(((i * 53) % 97) / 97 * SW), Math.round(SH * 0.25), 6, Math.round(SH * 0.5));
  } else {
    g.fillStyle = '#2a1840';
    g.fillRect(0, 0, SW, SH);
    g.fillStyle = '#3b2356';
    for (let i = 0; i < 6; i++) g.fillRect(0, Math.round(SH * (0.1 + i * 0.09)), SW, 1);
  }
  // platform: stone tiles that scroll with the camera
  const toX = (x: number) => Math.round((x - camX) * U + SW * Number(q.get('cx') ?? 0.38));
  g.fillStyle = '#170f24';
  g.fillRect(0, FLOOR, SW, SH - FLOOR);
  g.fillStyle = '#4a3466';
  g.fillRect(0, FLOOR, SW, 2);
  g.fillStyle = '#2c1d40';
  for (let x = Math.floor(camX - 20); x < camX + 20; x++) {
    const sx = toX(x);
    g.fillRect(sx, FLOOR + 2, 1, 10);
    g.fillRect(sx + Math.round(U / 2), FLOOR + 12, 1, 10);
  }
  g.fillStyle = '#3a2952';
  g.fillRect(0, FLOOR + 12, SW, 1);
  // a dummy foe for strikes: reacts at contact (victim freeze, then flinch/launch)
  if (demo) dummy(demo, strikes[0], t, hero, toX, FLOOR);
  // hero into its own layer (for onion skin)
  hg.clearRect(0, 0, SW, SH);
  hg.save();
  hg.translate(toX(hero.x), FLOOR - Math.round(hero.y * U));
  const c0 = performance.now();
  drawHero(hg, hero, strikes, rf, U);
  const dc = performance.now() - c0;
  stats.n++;
  stats.total += dc;
  stats.max = Math.max(stats.max, dc);
  hg.restore();
  if (onion) {
    ghosts.forEach((c, i) => {
      g.globalAlpha = 0.12 + i * 0.06;
      g.drawImage(c, 0, 0);
    });
    g.globalAlpha = 1;
    const c = ghosts.length >= 4 ? ghosts.shift()! : document.createElement('canvas');
    c.width = SW;
    c.height = SH;
    c.getContext('2d')!.drawImage(heroLayer, 0, 0);
    ghosts.push(c);
  }
  g.drawImage(heroLayer, 0, 0);
  // up to the screen
  sg.imageSmoothingEnabled = false;
  sg.drawImage(stage, 0, 0, SW * PX, SH * PX);
  if (q.get('label') === '0') return;
  sg.font = '600 18px ui-monospace, monospace';
  sg.fillStyle = '#fff1ce';
  sg.fillText(label, 16, 28);
  const ph = strikes.length ? `t=${t.toFixed(2)}  freeze ${(fz.hero * 1000).toFixed(0)}/${(fz.foe * 1000).toFixed(0)} ms` : `t=${t.toFixed(2)}`;
  sg.fillStyle = '#b9a6d8';
  sg.fillText(ph, 16, 52);
}

function dummy(d: Demo, s: Strike, t: number, hero: HeroPose, toX: (x: number) => number, FLOOR: number) {
  const baseX = hero.x + (s.reach ?? 2);
  const since = t - s.contactAt;
  const hold = foeHold(s, rigOptions.motion);
  let x = baseX,
    y = 0,
    rot = 0,
    flash = false;
  if (since >= 0) {
    const tt = Math.max(0, since - hold);
    flash = since < hold + 0.05;
    const v = 4 + s.weight * 3;
    const dir = s.dir ?? 0;
    x += Math.cos(dir) * v * tt * 0.8;
    y = Math.max(0, Math.sin(dir) * v * tt + 2.5 * tt - 12 * tt * tt);
    if (dir < -0.5) y = 0;
    rot = tt * (6 + s.weight * 3);
    if (since < hold) x += (Math.round(since * 240) % 2 ? 1 : -1) / U; // victim trembles in the freeze
  }
  const sx = toX(x),
    sy = FLOOR - Math.round(y * U);
  g.save();
  g.translate(sx, sy);
  if (since >= 0 && (s.dir ?? 0) < -0.5 && since > hold) {
    // cleaved: two halves fall apart
    const tt = since - hold;
    g.fillStyle = flash ? '#ffffff' : '#d8cbb0';
    g.fillRect(-7 - Math.round(tt * 30), -Math.round(U * 0.9) + Math.round(tt * tt * 60), 6, Math.round(U * 0.9) - 2);
    g.fillRect(1 + Math.round(tt * 30), -Math.round(U * 0.9) + Math.round(tt * tt * 90), 6, Math.round(U * 0.9) - 2);
    g.restore();
    return;
  }
  g.rotate(rot);
  g.fillStyle = flash ? '#ffffff' : '#d8cbb0';
  g.fillRect(-6, -Math.round(U * 0.9), 12, Math.round(U * 0.9));
  g.fillStyle = flash ? '#ffffff' : '#7a2a3a';
  g.fillRect(-6, -Math.round(U * 0.5), 12, Math.round(U * 0.5));
  g.fillStyle = '#170f24';
  g.fillRect(-3, -Math.round(U * 0.78), 2, 2);
  g.fillRect(2, -Math.round(U * 0.78), 2, 2);
  g.restore();
  void d;
}

// ---------- clock ----------
let vt = Number(q.get('t0') ?? 0);
let paused = false;
declare global {
  interface Window {
    __advance?: (ms: number) => void;
    __rigFrame?: (t: number) => void;
  }
}
await heroReady(U);
window.__rigFrame = (t) => frame(t);
if (manual) {
  window.__advance = (ms) => {
    vt += (ms / 1000) * slow;
    frame(vt);
  };
  frame(vt);
} else {
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) vt += dt * slow;
    frame(vt);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === ' ') paused = !paused;
    if (e.key === 'ArrowRight') (paused = true), (vt += 1 / 30);
    if (e.key === 'ArrowLeft') (paused = true), (vt -= 1 / 30);
    if (e.key === 'o') onion = !onion;
    if (e.key === 's') slow = slow === 1 ? 0.25 : 1;
  });
}
