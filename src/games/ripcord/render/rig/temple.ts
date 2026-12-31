// RIPCORD Bestiary: the War Temple (`archbishop`), a walking cult tower, hung together from its own limbs (limbs.ts; cut
// by tools/ripcord-art/limbs.py out of the rider's five paintings of it). It fights through five forms as its layers go:
// 1 to 3 it walks on two stilts, whole, cracked and torn open; 4 it kneels, hauling itself along by the one leg it has
// left; 5 it sits with its heart bared and goes on its hands. So there are three skeletons (`stilts`, `kneel`, `sit`),
// and each throws the same three blows its own way: a `stomp` comes down from high over its head, a `sweep` rakes along
// the floor, a `barrage` braces and is kicked back by every shell. Masts whip, guns recoil, its head looks about. Dying
// it shakes, its legs give, and it comes apart. Pure pose maths; foeBoss.ts draws it, foeTemple.ts its lights and smoke.
import { clamp, ease, footfall, playBeats, pointOf, type Beat, type Keys, type P2, type Placed, type Rig } from './limbs';
import { apart, dart, doing, idling, jolt, landing, reach, ticks, toward, type BodyIn, type Bones, type Goes } from './puppet';

export type TempleState = 1 | 2 | 3 | 4 | 5;
type At = Record<string, Placed>;
/** A point painted on a limb. */
type Mark = readonly [limb: string, x: number, y: number];

/** Damage-state art for `layers` stripped of `max`: whole 1, cracking 2–3, kneeling once 60 % of it is gone, its
 *  heart bared when only the heart is left. */
export function templeStateOf(layers: number, max: number): TempleState {
  if (max <= 0 || layers <= 0) return 1;
  if (layers >= max - 1) return 5;
  const k = layers / max;
  if (k >= 0.6) return 4;
  return k >= 0.3 ? 3 : 2;
}
/** The form it fights in: 1–3 standing (plates cracking with its armour), 4 kneeling once half its knees crack, 5 its
 *  heart bared from the organ loft on (`phase` second) or when its armour is all but gone. The sim's `heart` is 1 −
 *  armour, so it alone would skip the cracked and kneeling forms. */
export function templeState(p: { armor: number; slump: number; heart?: number; phase?: 'first' | 'second' }): TempleState {
  const heart = p.heart ?? 0;
  if ((p.phase === 'second' && heart >= 0.6) || heart >= 0.9) return 5;
  if (p.slump >= 0.5) return 4;
  return p.armor < 0.35 ? 3 : p.armor < 0.7 ? 2 : 1;
}

// ---------- the paintings ----------
/** One form: its rig, where its feet's middle is on its painting, and every joint there (px, as painted). `masts`,
 *  `heads`, `guns` and `wires` ride on its `trunk`. */
type Form = {
  rig: Rig<string>;
  feet: P2;
  /** How far it sinks on its legs, against the whole one: they get shorter. */
  sinks?: number;
  trunk: string;
  joint: Record<string, P2>;
  masts: string[];
  heads: string[];
  guns: string[];
  wires: string[];
  /** What others need: the middle of the plate it wears, its eyes, what it fires from, and where it smokes. */
  chest: Mark;
  eyes: Mark[];
  ports: Mark[];
  vents: Mark[];
};
const rigOf = (state: TempleState, order: string[], art?: Rig<string>['art']): Rig<string> => ({ sheet: `temple-${state}`, ref: 160, order, art });
const FORMS: Record<TempleState, Form> = {
  1: {
    rig: rigOf(1, ['shinF', 'footF', 'thighF', 'loops', 'mastA', 'mastB', 'mastC', 'tower', 'skull', 'cable', 'shinR', 'footR', 'thighR']),
    feet: [116, 672],
    trunk: 'tower',
    joint: {
      tower: [120, 330], thighF: [184, 332], shinF: [184, 492], footF: [205, 650], thighR: [64, 324], shinR: [58, 494], footR: [36, 650],
      loops: [108, 392], cable: [154, 426], mastA: [75, 99], mastB: [103, 100], mastC: [152, 114], skull: [128, 146],
    }, // prettier-ignore
    masts: ['mastA', 'mastB', 'mastC'],
    heads: ['skull'],
    guns: [],
    wires: ['loops', 'cable'],
    chest: ['tower', 140, 269],
    eyes: [['skull', 148, 137]],
    ports: [['tower', 156, 172], ['tower', 150, 208], ['tower', 154, 269]],
    vents: [['mastB', 102, 34], ['mastC', 152, 78]],
  },
  2: {
    rig: rigOf(2, ['shinR', 'footR', 'thighR', 'loops', 'mastA', 'mastB', 'mastC', 'tower', 'eyes', 'gun', 'cable', 'shinF', 'footF', 'thighF']),
    feet: [109, 655],
    sinks: 0.85,
    trunk: 'tower',
    joint: {
      tower: [90, 330], thighF: [154, 332], shinF: [166, 493], footF: [184, 630], thighR: [38, 332], shinR: [44, 497], footR: [28, 630],
      loops: [82, 406], cable: [117, 405], mastA: [93, 99], mastB: [120, 112], mastC: [134, 99], eyes: [121, 139], gun: [166, 255],
    }, // prettier-ignore
    masts: ['mastA', 'mastB', 'mastC'],
    heads: ['eyes'],
    guns: ['gun'],
    wires: ['loops', 'cable'],
    chest: ['tower', 79, 223],
    eyes: [['eyes', 141, 137], ['eyes', 152, 137], ['eyes', 161, 137]],
    ports: [['eyes', 161, 137], ['gun', 188, 256], ['tower', 132, 227]],
    vents: [['mastB', 120, 47], ['mastA', 95, 44]],
  },
  3: {
    rig: rigOf(3, ['shinR', 'footR', 'thighR', 'loops', 'mast', 'tower', 'cannon', 'horn', 'shinF', 'footF', 'thighF']),
    feet: [109, 593],
    sinks: 0.45,
    trunk: 'tower',
    joint: {
      tower: [100, 350], thighF: [136, 366], shinF: [167, 482], footF: [192, 572], thighR: [42, 404], shinR: [44, 500], footR: [42, 574],
      loops: [96, 436], mast: [122, 146], cannon: [130, 201], horn: [147, 156],
    }, // prettier-ignore
    masts: ['mast'],
    heads: ['horn'],
    guns: ['cannon'],
    wires: ['loops'],
    chest: ['tower', 61, 261],
    eyes: [['horn', 159, 139], ['tower', 137, 324]],
    ports: [['horn', 177, 151], ['cannon', 146, 200], ['tower', 137, 324]],
    vents: [['mast', 126, 30], ['tower', 42, 124]],
  },
  4: {
    rig: rigOf(4, ['strut', 'footF', 'loops', 'shank', 'thigh', 'mastA', 'mastB', 'mastC', 'tower', 'eyes', 'gun']),
    feet: [113, 473],
    trunk: 'tower',
    joint: {
      tower: [118, 352], thigh: [114, 356], shank: [30, 446], strut: [172, 372], footF: [203, 459],
      loops: [194, 336], mastA: [113, 103], mastB: [142, 104], mastC: [157, 112], eyes: [152, 180], gun: [180, 265],
    }, // prettier-ignore
    masts: ['mastA', 'mastB', 'mastC'],
    heads: ['eyes'],
    guns: ['gun'],
    wires: ['loops'],
    chest: ['tower', 104, 218],
    eyes: [['eyes', 164, 178], ['eyes', 173, 178], ['eyes', 181, 178]],
    ports: [['gun', 216, 265], ['eyes', 173, 178], ['tower', 164, 288]],
    vents: [['mastB', 142, 33], ['mastA', 114, 47]],
  },
  5: {
    // (its far arm ends at the elbow in the painting: it wears its near one's forearm and hand)
    rig: rigOf(5, ['foreF', 'handF', 'armF', 'thighF', 'shinF', 'footF', 'pipe', 'mastA', 'mastB', 'mastC', 'torso', 'skull', 'leg', 'wires', 'foreN', 'handN', 'upperN'], { foreF: 'foreN', handF: 'handN' }),
    feet: [188, 431],
    trunk: 'torso',
    joint: {
      leg: [150, 384], torso: [165, 348], thighF: [224, 360], shinF: [278, 292], footF: [324, 406], armF: [228, 206], upperN: [78, 194], foreN: [50, 290], handN: [47, 396],
      wires: [82, 230], pipe: [72, 164], mastA: [95, 126], mastB: [122, 103], mastC: [144, 98], skull: [164, 142],
    }, // prettier-ignore
    masts: ['pipe', 'mastA', 'mastB', 'mastC'],
    heads: ['skull'],
    guns: [],
    wires: ['wires'],
    chest: ['torso', 164, 267],
    eyes: [['skull', 196, 144]],
    ports: [['skull', 196, 168], ['torso', 162, 254], ['torso', 176, 310]],
    vents: [['mastB', 123, 35], ['pipe', 71, 78]],
  },
};
export const TEMPLES = [1, 2, 3, 4, 5].map((s) => FORMS[s as TempleState].rig);
export const templeRig = (state: TempleState) => FORMS[state].rig;

// ---------- the poses ----------
/** `hx`, `hy`: its hips off their place; `kn`: how far the leg it kneels on is turned about its knee; `t`: its trunk;
 *  `f`: its front foot off its place and turned, `r`: its rear foot, or the knee it kneels on; `n`, `g`: its near and far
 *  hand; `head`, `sway` (its masts), `kick` (its guns, px). */
type C = 'hx' | 'hy' | 'kn' | 't' | 'fx' | 'fy' | 'fa' | 'rx' | 'ry' | 'nx' | 'ny' | 'gx' | 'gy' | 'head' | 'sway' | 'kick';
const ZERO: Keys<C> = { hx: 0, hy: 0, kn: 0, t: 0, fx: 0, fy: 0, fa: 0, rx: 0, ry: 0, nx: 0, ny: 0, gx: 0, gy: 0, head: 0, sway: 0, kick: 0 };
type Pose = Partial<Keys<C>>;
/** How one skeleton stands and strikes. A blow: how it gathers, how far back it goes, how it lands, where it follows
 *  through to, and what it passes on the way back up. */
type Blow = readonly [gather: Pose, back: Pose, lands: Pose, through: Pose, home: Pose];
type Body = { rest: Keys<C>; stomp: Blow; /** Its near hand goes round its shoulder on its way up and down (px), not through it. */ round?: P2; sweep: Blow; braced: Pose; flung: Pose; beaten: Pose; fallen: Pose };

/** On its stilts: a crouch, so its knees have somewhere to go. */
const STILTS: Body = {
  rest: { ...ZERO, hy: 30, fx: -10, rx: 14 },
  // its front leg goes up in front of it, the whole tower leaning back off it, and comes down past its place
  stomp: [
    { hx: -34, hy: 22, t: -0.09, fx: 34, fy: -190, fa: -0.3, head: -0.22, sway: -0.08 },
    { hx: -46, hy: 6, t: -0.14, fx: 48, fy: -236, fa: -0.42, head: -0.34, sway: -0.12 },
    { hx: 34, hy: 72, t: 0.12, fx: 92, fy: 0, head: 0.3, sway: 0.34 },
    { hx: 38, hy: 64, t: 0.1, fx: 92, fy: 0, head: 0.16, sway: 0.04 },
    { hx: 14, hy: 36, t: 0.03, fx: 42, fy: -34 },
  ],
  // it goes back behind it and scythes through along the floor
  sweep: [
    { hx: 4, hy: 44, t: 0.07, fx: -150, fy: -40, fa: 0.3, head: 0.1, sway: 0.06 },
    { hx: 12, hy: 50, t: 0.11, fx: -178, fy: -58, fa: 0.4, head: 0.16, sway: 0.1 },
    { hx: -22, hy: 60, t: -0.1, fx: 74, fy: -10, fa: -0.1, head: -0.2, sway: -0.3 },
    { hx: -34, hy: 58, t: -0.16, fx: 136, fy: -36, fa: -0.35, head: -0.26, sway: -0.06 },
    { hx: -8, hy: 40, t: -0.04, fx: 56, fy: -30 },
  ],
  braced: { hx: -14, hy: 66, t: -0.09, fx: 16, rx: -16, head: -0.24, sway: -0.08 },
  flung: { hx: 0, hy: -4, t: -0.1, fx: 40, fy: -84, fa: 0.4, rx: -50, ry: -22, head: -0.3, sway: -0.2 },
  // (as low as it kneels: it changes into its kneeling form there)
  beaten: { hx: 6, hy: 178, t: 0.12, fx: 34, rx: -44, head: 0.4, sway: 0.16 },
  fallen: { hx: 10, hy: 200, t: 0.1, fx: 60, rx: -70, head: 0.5, sway: 0.2 },
};
/** On one knee: it rears about it, its other leg a strut that lifts, reaches and hauls. */
const KNEEL: Body = {
  rest: { ...ZERO },
  stomp: [
    { kn: -0.36, t: -0.12, fx: 30, fy: -96, fa: -0.3, head: -0.3, sway: -0.08 },
    { kn: -0.5, t: -0.2, fx: 40, fy: -128, fa: -0.45, head: -0.42, sway: -0.14 },
    { kn: 0.28, t: 0.15, fx: 70, fy: 0, head: 0.4, sway: 0.4 },
    { kn: 0.24, t: 0.12, fx: 70, fy: 0, head: 0.2, sway: 0.04 },
    { kn: 0.04, t: 0.03, fx: 34, fy: -22 },
  ],
  sweep: [
    { kn: -0.12, t: 0.09, fx: -70, fy: -34, fa: 0.3, head: 0.1, sway: 0.06 },
    { kn: -0.16, t: 0.13, fx: -92, fy: -44, fa: 0.4, head: 0.16, sway: 0.1 },
    { kn: 0.04, t: -0.12, fx: 60, fy: -8, fa: -0.1, head: -0.2, sway: -0.34 },
    { kn: 0, t: -0.2, fx: 112, fy: -26, fa: -0.3, head: -0.26, sway: -0.06 },
    { fx: 50, fy: -24, t: -0.05 },
  ],
  braced: { kn: 0.1, t: -0.13, fx: 20, head: -0.3, sway: -0.08 },
  flung: { kn: -0.3, t: -0.16, fx: 26, fy: -60, fa: 0.4, head: -0.3, sway: -0.2 },
  beaten: { kn: 0.42, t: 0.1, fx: 26, head: 0.5, sway: 0.14 },
  fallen: { kn: 0.55, t: 0.14, fx: 60, head: 0.6, sway: 0.2 },
};
/** Sat on its own folded leg, on its hands. */
const SIT: Body = {
  rest: { ...ZERO },
  // both fists over its head, then the whole of it thrown down on them
  stomp: [
    { t: -0.16, nx: 40, ny: -372, gx: 10, gy: -330, head: -0.2, sway: -0.06 },
    { t: -0.25, nx: 22, ny: -400, gx: -22, gy: -366, head: -0.34, sway: -0.12 },
    { hx: 16, t: 0.6, nx: 262, ny: 0, gx: 128, gy: 0, fx: 24, head: 0.02, sway: 0.34 },
    { hx: 18, t: 0.56, nx: 262, ny: 0, gx: 128, gy: 0, fx: 24, head: -0.12, sway: 0.04 },
    { hx: 6, t: 0.2, nx: 120, ny: -60, gx: 60, gy: -30 },
  ],
  round: [-140, 130],
  // its near hand goes back behind it and rakes the floor in front of it from end to end
  sweep: [
    { t: -0.1, nx: -96, ny: -120, head: -0.06, sway: -0.06 },
    { t: -0.16, nx: -118, ny: -150, head: -0.12, sway: -0.12 },
    { hx: 8, t: 0.3, nx: 176, ny: -8, gx: 26, head: 0.06, sway: 0.3 },
    { hx: 16, t: 0.5, nx: 316, ny: -8, gx: 40, head: -0.1, sway: 0.06 },
    { hx: 6, t: 0.16, nx: 130, ny: -70, gx: 14 },
  ],
  braced: { t: -0.17, nx: -14, gx: 14, head: -0.36, sway: -0.1 },
  flung: { t: -0.24, nx: -60, ny: -250, gx: 90, gy: -210, fx: 20, fy: -40, head: -0.4, sway: -0.2 },
  beaten: { hx: 6, t: 0.46, nx: 60, gx: 70, fx: 20, head: 0.44, sway: 0.16 },
  fallen: { hx: 6, t: 0.4, nx: -20, gx: 110, fx: 40, head: 0.5, sway: 0.2 },
};
const BODY: Record<TempleState, Body> = { 1: STILTS, 2: STILTS, 3: STILTS, 4: KNEEL, 5: SIT };
/** What comes after the rest of it. */
const LAG: Pose = { sway: 0.06, head: 0.03 };
/** Seconds between the shells of a volley leaving, and each one's flight (run/slam.ts). */
const SHELLS = { gap: 0.07, flight: 0.5 };
/** Dying: it shakes until its legs give, is down by `loose`, and then nothing holds it together. */
const FALL = { shakes: 0.5, loose: 1.05 };

/** A blow `s` seconds in, of `wind` seconds' warning. */
function blow({ rest, ...b }: Body, kind: string, s: number, wind: number): Keys<C> {
  if (kind === 'barrage') {
    const out = Math.max(0.12, wind - SHELLS.flight),
      k = playBeats<C>(rest, [[out - 0.06, b.braced], [wind + 0.4, b.braced], [wind + 1.1, {}]], s, LAG);
    for (let i = 0; i < 3; i++) {
      const q = s - out - SHELLS.gap * i;
      if (q < 0) continue;
      k.kick += 20 * Math.exp(-q / 0.07);
      k.hx -= 6 * Math.exp(-q / 0.12);
      k.t -= 0.035 * Math.exp(-q / 0.12);
      k.head -= 0.12 * Math.exp(-q / 0.09);
      k.sway += 0.14 * Math.exp(-q / 0.16) * Math.cos(q * 26);
    }
    return k;
  }
  const hit = wind - 0.01,
    [gather, back, lands, through, home] = kind === 'sweep' ? b.sweep : b.stomp;
  const row: Beat<C>[] = [[wind * 0.55, gather], [hit - 0.12, back], [hit, lands, 'snap'], [wind + 0.2, through], [wind + 0.5, through], [wind + 0.82, home], [wind + 1.15, {}]];
  const k = playBeats<C>(rest, row, s, LAG);
  if (kind !== 'sweep' && b.round) {
    const down = clamp((s - hit + 0.12) / 0.12);
    k.nx += b.round[0] * Math.sin(Math.PI * ease(s / (wind * 0.55))) + b.round[1] * Math.sin(Math.PI * down * down);
  }
  return k;
}

/** What it does between blows: it shifts its weight, looks about, its guns settle, and it stamps or drums a hand. */
function idle(k: Keys<C>, state: TempleState, t: number, m: number, second: boolean) {
  const w = (hz: number, at: number) => Math.sin(t * hz + at) * m,
    taps = dart(t, 4.7, 1.2, 0.8) * m;
  k.t += 0.018 * w(0.9, 0) + 0.006 * w(2.3, 1);
  k.head += 0.34 * ticks(t, 1.7, 5.3) * Math.max(0.4, m) + 0.03 * w(1.3, 0.6);
  k.sway += 0.02 * w(2.1, 0);
  k.kick += 4 * dart(t, 3.3, 0.6, 0.5) * m;
  if (state <= 3) {
    k.hx += 9 * w(0.9, 0);
    k.hy += 7 * w(1.8, 1);
    k.fy -= 44 * taps;
    k.fx += 16 * taps;
    k.fa -= 0.25 * taps;
    k.t -= 0.03 * taps;
  } else if (state === 4) {
    k.kn += 0.05 * w(1.4, 0.4);
    k.fy -= 30 * taps;
    k.fx += 14 * taps;
    k.t -= 0.03 * taps;
  } else {
    k.t += 0.03 * w(1.6, 0.2);
    k.gy -= 60 * taps;
    k.gx += 22 * taps;
    const drums = dart(t, 5.9, 3.4, 0.9) * m;
    k.ny -= 46 * drums;
    k.nx += 18 * drums;
    k.fy -= 10 * dart(t, 3.9, 2, 0.5) * m;
  }
  // (on its last plates it twitches)
  if (second && Math.sin(t * 23) > 0.86) (k.t += 0.012 * m), (k.head += 0.08 * m);
}

/** Its walk, `ph` cycles in: feet, knee and hands take turns, each planted while the rest of it goes over them. */
const STEP = 62;
function walk(k: Keys<C>, state: TempleState, ph: number, go: number, limps: boolean) {
  const [ax, ay] = footfall(ph, STEP, 78),
    [bx, by] = footfall(ph + 0.5, STEP, 78),
    pull = Math.sin(ph * Math.PI * 2),
    // (as each foot comes down the whole of it drops onto it)
    drop = Math.abs(Math.cos(ph * Math.PI * 2));
  const put = (x: C, y: C, [dx, dy]: P2, lift = 1) => {
    k[x] += dx * go;
    k[y] += dy * lift * go;
  };
  k.sway -= 0.05 * pull * go;
  if (state <= 3) {
    put('fx', 'fy', [ax, ay]);
    put('rx', 'ry', [bx, by]);
    k.hy += (4 + 12 * drop) * go;
    k.t += (0.03 + 0.022 * pull) * go;
    k.fa -= 0.3 * clamp(-ay / 78) * go;
    if (limps) {
      // (its front leg will not bend: it drops onto it and drags it along)
      const on = ease(clamp(Math.sin((ph + 0.02) * Math.PI * 2) * 1.6));
      k.fy -= ay * 0.7 * go;
      k.hy += 34 * on * go;
      k.t += (0.06 + 0.07 * on) * go;
      k.head += 0.2 * on * go;
    }
  } else if (state === 4) {
    put('fx', 'fy', [ax * 0.8, ay * 0.7]);
    // (the knee it is on only slides)
    k.rx += bx * 0.8 * go;
    k.kn -= 0.1 * pull * go;
    k.t += (0.03 + 0.06 * pull) * go;
  } else {
    put('gx', 'gy', [ax, ay]);
    put('nx', 'ny', [bx, by]);
    put('fx', 'fy', [bx * 0.5, by * 0.35]);
    k.t += (0.12 + 0.07 * pull) * go;
    k.head -= 0.1 * pull * go;
  }
}

/** Every limb of it, off its feet (px of the art, y down, facing +x). */
export function templePose(state: TempleState, p: BodyIn): At {
  const is = doing(p),
    form = FORMS[state],
    body = BODY[state];
  const k = is.swing ? blow(body, p.attack!.kind, p.attack!.s, p.attack!.wind) : { ...body.rest };
  // (on its stilts it is down on its knees half way through a beating: the rest of it is the kneeling form's)
  toward(toward(k, body.flung, is.air), body.beaten, state <= 3 ? clamp(is.down * 2) : is.down);
  const [t, m] = idling(p, is);
  idle(k, state, t, m, !!p.second);
  if (is.go > 0) walk(k, state, ((p.walk?.d ?? 0) * form.rig.ref) / (4 * STEP), is.go, p.leave === 'limp');
  k.sway += 0.12 * is.trail;
  // ---- a blow on it: its trunk is knocked back, then its head, then its masts ring ----
  const hit = jolt(p);
  if (hit) {
    k.hx -= 16 * hit(0.01);
    k.t -= 0.09 * hit(0);
    k.kn -= 0.12 * hit(0.01);
    k.head -= 0.36 * hit(0.03);
    k.sway += 0.3 * hit(0.07);
    k.kick += 9 * Math.max(0, hit(0.02));
    k.gy -= 24 * Math.max(0, hit(0.02));
  }
  const q = landing(p);
  if (q) {
    k.hy += (state <= 3 ? 84 : 0) * Math.max(0, q);
    k.kn += 0.3 * q;
    k.t += (state === 5 ? 0.24 : 0.07) * q;
    k.head += 0.4 * q;
    k.sway -= 0.24 * q;
  }
  if (p.dying >= 0) {
    k.t += 0.03 * Math.sin(p.dying * 58) * (p.dying < FALL.shakes ? is.m : 0);
    k.sway += 0.1 * Math.sin(p.dying * 47) * (p.dying < FALL.loose ? is.m : 0);
    toward(k, body.fallen, clamp((p.dying - FALL.shakes) / (FALL.loose - FALL.shakes)));
  }
  const out: At = {};
  (state <= 3 ? stand : state === 4 ? kneel : sit)(out, form, k);
  ride(out, form, k, t, m);
  return p.dying >= 0 ? apart(form.rig, out, goes(state), p.dying) : out;
}

/** From one joint of the painting to another, and one's place off its feet. */
const from = (f: Form, a: string, b: string): P2 => [f.joint[b][0] - f.joint[a][0], f.joint[b][1] - f.joint[a][1]];
const place = (f: Form, a: string): P2 => [f.joint[a][0] - f.feet[0], f.joint[a][1] - f.feet[1]];
/** Hang one limb on another where it is painted on it. */
function on(out: At, f: Form, up: string, limb: string, a = 0): Placed {
  const [x, y] = pointOf(out[up], ...from(f, up, limb));
  return (out[limb] = { x, y, a });
}
/** An arm or a leg of two bones, its end on `to`. */
function bend(out: At, f: Form, upper: string, lower: string, end: string, to: P2, knee: 1 | -1, bones: Bones = [from(f, upper, lower), from(f, lower, end)]): number {
  const down = reach(out, upper, lower, to, bones, knee);
  out[end] = { x: to[0], y: to[1], a: 0 };
  return down;
}

/** On two stilts: the tower where its hips are, each foot where it is put. */
function stand(out: At, f: Form, k: Keys<C>) {
  const [x, y] = place(f, 'tower');
  out.tower = { x: x + k.hx, y: y + k.hy * (f.sinks ?? 1), a: k.t };
  for (const [n, dx, dy, a] of [['F', k.fx, k.fy, k.fa], ['R', k.rx, k.ry, 0.4 * clamp(-k.ry / 78)]] as const) {
    on(out, f, 'tower', `thigh${n}`);
    const [ax, ay] = place(f, `foot${n}`);
    bend(out, f, `thigh${n}`, `shin${n}`, `foot${n}`, [ax + dx, ay + Math.min(0, dy)], 1);
    out[`foot${n}`].a = a;
  }
}
/** On one knee: its hips turn about it, the other leg a strut drawn out to its foot. */
function kneel(out: At, f: Form, k: Keys<C>) {
  const [x, y] = place(f, 'shank');
  out.shank = { x: x + k.rx, y, a: 0 };
  const [hx, hy] = pointOf({ ...out.shank, a: k.kn }, ...from(f, 'shank', 'thigh'));
  out.thigh = { x: hx + k.hx * 0.4, y: hy, a: k.kn };
  on(out, f, 'thigh', 'tower', k.t);
  const strut = on(out, f, 'tower', 'strut'),
    [bx, by] = from(f, 'strut', 'footF'),
    [fx, fy] = place(f, 'footF'),
    to: P2 = [fx + k.fx, fy + Math.min(0, k.fy)],
    along = Math.atan2(by, bx),
    dx = to[0] - strut.x,
    dy = to[1] - strut.y;
  strut.a = Math.atan2(dy, dx) - along;
  strut.long = [Math.max(0.55, Math.hypot(dx, dy) / Math.hypot(bx, by)), along];
  const [ex, ey] = pointOf(strut, bx * strut.long[0], by * strut.long[0]);
  out.footF = { x: ex, y: Math.min(ey, fy), a: k.fa };
}
/** Sat on its folded leg, its hands and its other foot where they are put. */
function sit(out: At, f: Form, k: Keys<C>) {
  const [x, y] = place(f, 'leg');
  out.leg = { x: x + k.hx, y, a: 0 };
  on(out, f, 'leg', 'torso', k.t);
  on(out, f, 'leg', 'thighF');
  const [ax, ay] = place(f, 'footF');
  bend(out, f, 'thighF', 'shinF', 'footF', [ax + k.fx, ay + Math.min(0, k.fy)], 1);
  const [nx, ny] = place(f, 'handN');
  on(out, f, 'torso', 'upperN');
  on(out, f, 'torso', 'armF');
  const near = Math.min(0, k.ny),
    far = Math.min(0, k.gy),
    downN = bend(out, f, 'upperN', 'foreN', 'handN', [nx + k.nx, ny + near], -1),
    // (the far one rests ahead of its raised knee; its elbow is where the painting's arm ends)
    downF = bend(out, f, 'armF', 'foreF', 'handF', [96 + k.gx, ny + far], 1, [[38, 94], from(f, 'foreN', 'handN')]);
  // (a hand in the air hangs off its arm; on the floor it lies flat)
  out.handN.a = downN * ease(clamp(-near / 90));
  out.handF.a = downF * ease(clamp(-far / 90));
}
/** What rides on its trunk: masts that whip, a head that looks about, guns that slide back when they fire, wires that swing. */
function ride(out: At, f: Form, k: Keys<C>, t: number, m: number) {
  const { a } = out[f.trunk];
  f.masts.forEach((n, i) => on(out, f, f.trunk, n, a + k.sway * (0.8 + 0.25 * i) + 0.028 * Math.sin(t * (1.9 + 0.5 * i) + i * 2) * m));
  for (const n of f.heads) on(out, f, f.trunk, n, a + 0.55 * k.head);
  for (const n of f.guns) {
    const g = on(out, f, f.trunk, n, a + 0.25 * k.head);
    [g.x, g.y] = pointOf(g, -k.kick, 0);
  }
  f.wires.forEach((n, i) => (on(out, f, f.trunk, n, 0.4 * a).bend = -90 * k.sway + 7 * Math.sin(t * (1.5 + 0.3 * i) + i) * m));
}

/** How it comes apart once its legs have given: masts thrown off it, head and guns after them, the trunk over on its face. */
const FLIES: Record<string, readonly [at: number, vx: number, vy: number, spin: number, topple?: number]> = {
  mastA: [0.02, -190, -360, -4], mastB: [0.06, 120, -460, 5], mastC: [0, 240, -380, 6], mast: [0.03, 170, -420, 4], pipe: [0, -240, -330, -5],
  skull: [0.12, 210, -340, 4], eyes: [0.05, 260, -300, 6], horn: [0, 280, -340, 7], gun: [0.08, 300, -240, -6], cannon: [0.08, 280, -280, 5],
  loops: [0.1, 40, -120, 2], cable: [0.12, 90, -100, -2], wires: [0.05, -120, -160, -3],
  tower: [0.1, 40, -30, 0.25, 1.2], torso: [0.22, 60, -60, 0.4, 0.75], leg: [0.3, -20, 0, 0], shank: [0.2, -60, -20, 0],
  thigh: [0.16, -90, -120, -0.8], strut: [0.1, 120, -200, 2], thighF: [0.06, 150, -160, 1.6], shinF: [0.02, 200, -220, 2.4], footF: [0.04, 230, -160, 3],
  thighR: [0.08, -150, -160, -1.6], shinR: [0.03, -200, -200, -2.4], footR: [0.05, -230, -150, -3],
  armF: [0.1, 160, -260, 4], foreF: [0.04, 240, -300, 5], handF: [0.02, 280, -240, 6], upperN: [0.12, -160, -260, -3], foreN: [0.05, -220, -320, -5], handN: [0.03, -260, -240, -6],
}; // prettier-ignore
const GOES = new Map<TempleState, Goes<string>>();
function goes(state: TempleState): Goes<string> {
  let g = GOES.get(state);
  if (!g) GOES.set(state, (g = Object.fromEntries(FORMS[state].rig.order.map((n) => [n, [FALL.loose + FLIES[n][0], ...FLIES[n].slice(1)]])) as unknown as Goes<string>));
  return g;
}

/** Points on it that others need, off its feet: the plate it wears, its eyes, what it fires from, where it smokes, and
 *  what its blow comes down with. */
export function templePoints(state: TempleState, at: At, kind = 'stomp'): { chest: P2; eyes: P2[]; ports: P2[]; vents: P2[]; fist: P2 } {
  const f = FORMS[state],
    of = ([n, x, y]: Mark): P2 => pointOf(at[n], x - f.joint[n][0], y - f.joint[n][1]);
  const fist = state === 5 ? (kind === 'sweep' ? at.handN : at.handF) : at.footF;
  return { chest: of(f.chest), eyes: f.eyes.map(of), ports: f.ports.map(of), vents: f.vents.map(of), fist: [fist.x, fist.y] };
}
