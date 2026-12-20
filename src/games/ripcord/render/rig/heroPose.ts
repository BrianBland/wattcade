// RIPCORD v3 hero skeleton (owner: Blade). Pure maths: from the run's HeroPose and the strike the hero is performing,
// compute every joint of the executioner, his sword and the anchors his coat tails and ripcord hang from. No DOM.
//
// Rig space: world units (1 = hero height), origin at the feet, +x forward, +y DOWN (the drawing convention).
// Angles: 0 = +x, +π/2 = down (clockwise on screen). Limbs are solved with two-bone IK from hand/foot targets; the
// sword is a rigid body (~1.8 hero heights, see SWORD_SCALE in tools/ripcord-art/hero.py) gripped at its handle, the
// far hand on the pommel when both hands hold it. Sword angles behind him are authored as π ± x so blends between
// poses swing the short way round (see `near`).
import type { HeroPose, Move, SlopKind, Strike, StrikeKind } from '../run/types';
import { FOLLOW, LUNGE, RECOVER } from '../run/strikes';

/** Bone lengths and anchors of the canon hero (tools/ripcord-art/hero.py RIG paints the parts to them), in hero heights:
 *  long skeletal legs under a long coat, the hip at half his height, the hooded skull on top. */
export const RIG = {
  thigh: 0.225,
  shin: 0.245,
  /** Ankle pivot above the claw foot's sole. */
  sole: 0.03,
  upper: 0.2,
  fore: 0.2,
  torso: 0.23,
  /** Neck to the hood's peak. */
  hood: 0.3,
  /** Grip (front hand) to blade tip, and to the pommel hand. */
  blade: 1.452,
  pommel: 0.141,
  hipY: -0.488,
};
const PI = Math.PI;
const TAU = PI * 2;
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => {
  k = clamp(k);
  return k * k * (3 - 2 * k);
};
/** `a` shifted by whole turns to lie within π of `ref` (so a blend from `ref` to it takes the short way round). */
export const near = (a: number, ref: number) => a + Math.round((ref - a) / (Math.PI * 2)) * Math.PI * 2;
/**
 * `to` unwrapped for a swing from `from`: the short way round, unless that path would drive a grounded blade
 * straight down through the floor, in which case it goes up and over instead.
 */
export function swingTo(from: number, to: number, grounded: boolean) {
  const c = near(to, from);
  if (!grounded) return c;
  const lo = Math.min(from, c),
    hi = Math.max(from, c);
  const down = Math.PI / 2 + Math.ceil((lo - Math.PI / 2) / (Math.PI * 2)) * Math.PI * 2;
  return down > lo + 0.05 && down < hi - 0.05 ? c + (c > from ? -1 : 1) * Math.PI * 2 : c;
}
const easeOut = (k: number) => 1 - (1 - clamp(k)) ** 3;
const easeIn = (k: number) => clamp(k) ** 2.2;
/** Overshoot then settle (follow-through): 0 → 1 with a ~6 % overshoot. */
const backOut = (k: number) => {
  k = clamp(k);
  const c = 1.4;
  return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
};

/** A keyable pose: every field blends linearly. Positions in rig space; grip/free relative to the neck. */
export type Pose = {
  hipX: number;
  hipY: number;
  /** Torso lean (+ forward). */
  lean: number;
  /** Hood tilt relative to the torso (+ forward). */
  head: number;
  /** Ankle targets, near and far leg. */
  fnX: number;
  fnY: number;
  ffX: number;
  ffY: number;
  /** Front-hand grip target relative to the neck. */
  gX: number;
  gY: number;
  /** Sword angle (unwrapped: the swing direction is the sign of the change). */
  sword: number;
  /** 1 = both hands on the grip, 0 = far hand free. */
  hands: number;
  /** Free far-hand target relative to the neck. */
  hX: number;
  hY: number;
  /** Whole-body rotation (rad, + forward) about the hips. */
  spin: number;
  /** Shoulder twist about the spine: -1 wound back (the sword shoulder behind the neck, the chest turned away), +1
   *  unwound through the swing (the sword shoulder driven forward). The 2D read of a torso rotation. */
  twist: number;
  /** The same for the hips (they lead the shoulders: open first, so the body swings the sword). */
  hipTw: number;
  /** Knee bend direction: +1 knees forward (running), -1 back (kneeling kick). */
  knee: number;
  /** Cape billow/lift 0..1 (air, speed) for the secondary sim. */
  billow: number;
};
const KEYS = Object.keys({
  hipX: 0, hipY: 0, lean: 0, head: 0, fnX: 0, fnY: 0, ffX: 0, ffY: 0, gX: 0, gY: 0, sword: 0, hands: 0, hX: 0, hY: 0, spin: 0, twist: 0, hipTw: 0, knee: 0, billow: 0,
} satisfies Pose) as (keyof Pose)[];

export function blendPose(a: Pose, b: Pose, k: number, out: Pose = { ...a }): Pose {
  for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

const STAND: Pose = {
  hipX: 0, hipY: RIG.hipY, lean: 0.05, head: -0.05, fnX: 0.1, fnY: -RIG.sole, ffX: -0.1, ffY: -RIG.sole,
  gX: -0.12, gY: 0.32, sword: PI - 0.16, hands: 0, hX: 0.06, hY: 0.3, spin: 0, twist: 0, hipTw: 0, knee: 1, billow: 0.1,
};

/** Sword angle pointing back with its tip `h` above the ground from a grip at absolute height `gy` (y down). */
function trail(gy: number, h: number) {
  const s = clamp((-gy - h) / RIG.blade, -1, 1);
  return PI - Math.asin(s);
}

/** Two-bone IK: the middle joint for a chain rooted at (ax, ay) reaching (bx, by); bend +1 bends toward +x. */
export function ik(ax: number, ay: number, bx: number, by: number, l1: number, l2: number, bend: number): [number, number, number, number] {
  let dx = bx - ax,
    dy = by - ay;
  let d = Math.hypot(dx, dy);
  const reach = (l1 + l2) * 0.999;
  if (d > reach) {
    dx *= reach / d;
    dy *= reach / d;
    d = reach;
  }
  d = Math.max(d, Math.abs(l1 - l2) + 1e-4);
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const a = Math.atan2(dy, dx) - bend * Math.acos(c);
  return [ax + Math.cos(a) * l1, ay + Math.sin(a) * l1, ax + dx, ay + dy];
}

// ---------- locomotion ----------
const STRIDE: Partial<Record<Move, number>> = { run: 1.35, sprint: 1.9, wallrun: 1.5, dash: 2.2 };
const STANCE: Partial<Record<Move, number>> = { run: 0.4, sprint: 0.33, wallrun: 0.36, dash: 0.3 };

/** Run/sprint legs and body from distance travelled: planted feet slide back at exactly ground speed. */
function runPose(move: Move, dist: number, speed: number): Pose {
  const sprint = move === 'sprint' || move === 'dash';
  const stride = STRIDE[move] ?? 1.35;
  const s = STANCE[move] ?? 0.4;
  const phi = (((dist / stride) % 1) + 1) % 1;
  const step = stride * s;
  const lift = sprint ? 0.24 : 0.18;
  const foot = (off: number): [number, number] => {
    const p = (phi + off) % 1;
    if (p < s) return [0.05 + step * (0.5 - p / s), -RIG.sole];
    const q = (p - s) / (1 - s);
    // Heel flicks up behind early in the swing, the knee drives forward late.
    const x = 0.05 - step * 0.5 + step * smooth(q) - 0.16 * Math.sin(PI * Math.min(1, q * 1.7)) * (1 - q) + 0.06 * Math.sin(PI * q) * q;
    const y = -RIG.sole - lift * Math.sin(PI * q) ** 0.8 - 0.05 * Math.sin(PI * Math.min(1, q * 2));
    return [x, y];
  };
  const [nx, ny] = foot(0);
  const [fx, fy] = foot(0.5);
  // Lowest at mid-stance of either foot (weight absorbed), highest in flight.
  const c = Math.cos(4 * PI * (phi - s / 2));
  const amp = sprint ? 0.032 : 0.026;
  const lean = (sprint ? 0.42 : 0.24) + 0.04 * c + 0.06 * clamp(speed / 12 - 0.5, 0, 1);
  const hipY = RIG.hipY + amp + amp * c + (sprint ? 0.03 : 0.012);
  // Carry: on a run the blade rests on his shoulder and bounces a beat late with each footfall; on a sprint it drops
  // and drags behind, the tip grinding the ground (sparks).
  const late = Math.cos(4 * PI * (phi - s / 2 - 0.14));
  let gX: number, gY: number, sword: number;
  if (sprint) {
    gX = -0.17 - 0.03 * Math.sin(2 * PI * phi);
    gY = 0.36 + 0.015 * late;
    sword = trail(RIG.hipY - RIG.torso + gY, 0);
  } else {
    gX = 0.1 + 0.015 * Math.sin(2 * PI * phi);
    gY = 0.1 + 0.012 * late;
    sword = PI + 0.62 + 0.05 * late;
  }
  return {
    hipX: 0.02 + 0.03 * Math.sin(4 * PI * phi), hipY, lean, head: -lean * 0.55 + 0.03 * c,
    fnX: nx, fnY: ny, ffX: fx, ffY: fy,
    gX, gY, sword, hands: 0,
    // The free arm pumps opposite the near leg.
    hX: 0.08 + 0.16 * Math.cos(2 * PI * phi), hY: 0.24 - 0.06 * Math.sin(2 * PI * phi), spin: 0, twist: 0, hipTw: 0, knee: 1, billow: sprint ? 0.9 : 0.6,
  };
}

/** Keyed air/traversal poses (pose at moveT). */
function airPose(hero: HeroPose): Pose {
  const k = clamp(hero.moveT);
  const up = hero.vy > 0;
  const base: Pose = { ...STAND, billow: 1 };
  switch (hero.move) {
    case 'jump': {
      // Push-off stretch, then knees tuck as he rises; the sword swings up behind, two-handed, ready.
      const tuck = smooth(k * 1.6);
      return {
        ...base, hipY: RIG.hipY - 0.02, lean: mix(0.35, 0.15, tuck), head: -0.15,
        fnX: mix(0.02, 0.16, tuck), fnY: mix(-0.0, -0.24, tuck), ffX: mix(-0.22, -0.02, tuck), ffY: mix(-0.06, -0.16, tuck),
        gX: mix(-0.1, -0.12, tuck), gY: mix(0.22, -0.18, tuck), sword: mix(trail(-0.2, 0.2), PI + 0.89, tuck), hands: tuck,
        hX: 0.1, hY: 0.1, knee: 1,
      };
    }
    case 'flip':
    case 'roll': {
      // Tight tuck: knees to chest, the blade along his back (the flip turns it into a buzzsaw).
      const t = smooth(Math.min(1, k * 4)) * (1 - smooth((k - 0.82) * 5.5));
      return {
        ...base, hipY: mix(RIG.hipY, RIG.hipY + 0.12, t), lean: mix(0.2, 0.9, t), head: mix(-0.1, 0.3, t),
        fnX: mix(0.1, 0.18, t), fnY: mix(-0.1, -0.36, t), ffX: mix(-0.06, 0.1, t), ffY: mix(-0.06, -0.3, t),
        gX: mix(-0.1, 0.06, t), gY: mix(0.2, 0.1, t), sword: mix(trail(-0.2, 0.2), PI + 0.35, t), hands: t,
        hX: 0.12, hY: 0.1, knee: 1,
      };
    }
    case 'double': {
      // A scissor kick pops him higher: the near leg stamps down, the far knee drives up, arms fling up.
      const kick = Math.sin(PI * clamp(k * 1.8));
      return {
        ...base, hipY: RIG.hipY - 0.02, lean: 0.1 - 0.15 * kick, head: -0.2,
        fnX: mix(0.12, 0.06, kick), fnY: mix(-0.2, 0.02, kick), ffX: mix(-0.04, 0.18, kick), ffY: mix(-0.2, -0.34, kick),
        gX: -0.06, gY: mix(-0.1, -0.3, kick), sword: mix(PI + 0.84, PI + 1.24, kick), hands: 1, hX: 0.1, hY: -0.2, knee: 1,
      };
    }
    case 'fall':
    case 'walljump': {
      // Falling: legs reach down for the landing, one knee up, the sword held out behind for balance.
      const reach = up ? 0.3 : smooth(clamp(-hero.vy / 9));
      const fall: Pose = {
        ...base, hipY: RIG.hipY, lean: mix(0.15, 0.05, reach), head: -0.12,
        fnX: mix(0.14, 0.1, reach), fnY: mix(-0.2, -0.04, reach), ffX: mix(-0.06, -0.14, reach), ffY: mix(-0.24, -0.1, reach),
        gX: -0.18, gY: mix(0.05, 0.12, reach), sword: mix(PI + 0.54, PI + 0.5, reach), hands: 0, hX: 0.14, hY: -0.12, knee: 1,
      };
      if (hero.move !== 'walljump' || k > 0.7) return fall;
      // Push off the wall: legs extend back toward it, body arched, the blade swung up over his head; then he
      // settles into the fall.
      const p = smooth(k / 0.45);
      const push: Pose = {
        ...base, hipY: RIG.hipY, lean: mix(-0.3, 0.25, p), head: -0.2,
        fnX: mix(-0.25, -0.05, p), fnY: mix(-0.12, -0.18, p), ffX: mix(-0.3, -0.12, p), ffY: mix(-0.02, -0.1, p),
        gX: 0.1, gY: 0.0, sword: mix(PI + 2.64, PI + 1.54, p), hands: 1, hX: 0.2, hY: -0.1, knee: 1,
      };
      return blendPose(push, fall, smooth((k - 0.45) / 0.25));
    }
    case 'dive': {
      // Head-first lance: body stretched toward the target, sword driven ahead, legs trailing.
      return {
        ...base, hipY: RIG.hipY, lean: 1.0, head: 0.25, fnX: -0.22, fnY: -0.12, ffX: -0.3, ffY: -0.02,
        gX: 0.22, gY: 0.12, sword: 0.85, hands: 1, hX: 0.2, hY: 0.1, knee: 1,
      };
    }
    case 'plunge': {
      return {
        ...base, hipY: RIG.hipY - 0.04, lean: 0.05, head: 0.1, fnX: 0.12, fnY: -0.3, ffX: -0.06, ffY: -0.26,
        gX: 0.08, gY: -0.08, sword: PI / 2, hands: 1, hX: 0.06, hY: -0.06, knee: 1,
      };
    }
    case 'swing': {
      // Hanging from a chain by the free hand; legs lag the pendulum, the sword trails one-handed.
      const lag = Math.sin(hero.moveS * 5.5) * 0.15;
      return {
        ...base, hipY: RIG.hipY + 0.02, lean: -0.05, head: -0.1, fnX: 0.08 + lag, fnY: -0.06, ffX: -0.06 + lag * 1.3, ffY: -0.12,
        gX: -0.14, gY: 0.3, sword: PI + 0.9, hands: 0, hX: 0.04, hY: -0.42, knee: 1,
      };
    }
    case 'ledge': {
      // Catch (hang under the free hand), then haul a knee up onto the ledge.
      const pull = smooth((k - 0.3) / 0.7);
      return {
        ...base, hipY: mix(RIG.hipY + 0.05, RIG.hipY + 0.1, pull), lean: mix(-0.1, 0.5, pull), head: 0,
        fnX: mix(0.02, 0.16, pull), fnY: mix(0.05, -0.28, pull), ffX: mix(-0.05, -0.08, pull), ffY: mix(0.02, -0.1, pull),
        gX: -0.16, gY: 0.32, sword: PI + 0.7, hands: 0, hX: mix(0.06, 0.18, pull), hY: mix(-0.44, -0.05, pull), knee: 1,
      };
    }
    case 'vault': {
      // Hand-plant on the obstacle and swing the legs over to the side, knees high.
      const over = Math.sin(PI * k);
      return {
        ...base, hipY: RIG.hipY - 0.02 * over, lean: 0.45 + 0.2 * over, head: -0.1,
        fnX: mix(0.0, 0.25, k), fnY: -0.08 - 0.22 * over, ffX: mix(-0.12, 0.15, k), ffY: -0.06 - 0.18 * over,
        gX: -0.16, gY: 0.28, sword: trail(-0.3, 0.1 + 0.25 * over), hands: 0, hX: 0.22, hY: 0.5 - 0.1 * over, knee: 1,
      };
    }
    case 'slide': {
      // Low slide: near leg shot forward, far leg folded under, leaning back, sword dragging behind.
      return {
        ...base, hipY: RIG.hipY + 0.24, lean: -0.55, head: 0.35, fnX: 0.36, fnY: -RIG.sole, ffX: 0.02, ffY: -RIG.sole,
        gX: -0.18, gY: 0.24, sword: trail(-0.16, 0), hands: 0, hX: -0.2, hY: 0.3, knee: 1, billow: 0.8,
      };
    }
    case 'grind': {
      return {
        ...base, hipY: RIG.hipY + 0.1, lean: 0.25, head: -0.15, fnX: 0.16, fnY: -RIG.sole, ffX: -0.16, ffY: -RIG.sole,
        gX: -0.2, gY: 0.2, sword: trail(-0.28, 0.15), hands: 0, hX: 0.26, hY: 0.0, knee: 1, billow: 0.8,
      };
    }
    case 'land': {
      // Squash: hips drop deep, knees wide, the sword tip slams down behind (sparks) — springs back over the move.
      const sq = 1 - easeOut(k);
      return {
        ...base, hipY: RIG.hipY + 0.18 * sq + 0.01, lean: 0.25 + 0.35 * sq, head: -0.1 - 0.15 * sq,
        fnX: 0.16, fnY: -RIG.sole, ffX: -0.14, ffY: -RIG.sole,
        gX: -0.12, gY: 0.3 + 0.06 * sq, sword: trail(-0.3 + 0.1 * sq, 0), hands: 0, hX: 0.18 + 0.06 * sq, hY: 0.36 + 0.06 * sq, knee: 1,
        billow: 0.5,
      };
    }
  }
  return base;
}

/** The locomotion pose for the current move. */
export function moveCycle(hero: HeroPose): Pose {
  const speed = Math.abs(hero.vx);
  if (hero.move === 'run' || hero.move === 'sprint' || hero.move === 'dash' || hero.move === 'wallrun') {
    let p = runPose(hero.move, Math.abs(hero.x) + (hero.move === 'wallrun' ? hero.moveS * 4 : 0), speed);
    // Nearly stopped (a heavy contact, a held beat): plant both feet in a wide stance under the carry.
    if (speed < 2 && hero.move !== 'wallrun') {
      const k = smooth(1 - speed / 2);
      p = blendPose(p, { ...p, hipX: 0, hipY: RIG.hipY + 0.035, lean: 0.14, head: -0.08, fnX: 0.13, fnY: -RIG.sole, ffX: -0.13, ffY: -RIG.sole }, k);
    }
    if (hero.move === 'dash') {
      p.lean = 0.75;
      p.hipY += 0.06;
      p.gX = 0.1;
      p.gY = 0.16;
      p.sword = 0.15;
      p.hands = 1;
    }
    if (hero.move === 'wallrun') p.lean -= 0.25;
    return p;
  }
  return airPose(hero);
}

// ---------- strikes ----------
// The body swings the sword (review iter 3, #5): every grounded strike is driven from the hips. In the wind-up the
// weight shifts onto the back foot, the hips and shoulders wind back (`hipTw`, `twist` -1) and the front knee lifts;
// late in the coil the front foot steps out and plants and the hips drive forward while the blade is still loaded
// (they lead), the shoulders unwind a beat later and the blade whips through last. The blade overshoots the contact
// in the follow-through while the body keeps turning and sinks into the lunge, then recovers. Light strikes are short
// flicks (less travel, half the body); heavy ones are the full body (Grok 53: the twisted wind-up, the planted lunge).
type Key = Partial<Pose> & { sword: number };
type Moveset = {
  /** Optional early wind-up for heavy swings: the tip drags along the ground first (blade channel only). */
  drag?: Key;
  /** The top of the wind-up: blade loaded, torso and hips wound back, weight on the back foot, front knee up. */
  coil: Key;
  /** Contact: front foot planted forward, hips through, shoulders unwinding, blade at the victim. */
  contact: Key;
  /** Follow-through: the blade overshoots, the body keeps turning and sinks into the lunge. */
  follow: Key;
  /** Smear shape: an arc around the grip, a flat ellipse (sweep/spin), or straight streaks (thrust). */
  smear: 'arc' | 'ellipse' | 'streak';
};
const S = RIG.sole;
const H = RIG.hipY;
const SETS: Record<StrikeKind, Moveset> = {
  cleave: {
    drag: { gX: -0.2, gY: 0.3, sword: PI - 0.12, hands: 1 },
    coil: { gX: -0.14, gY: -0.34, sword: -2.4, hands: 1, lean: -0.26, head: 0.12, twist: -1, hipX: -0.07, hipY: H + 0.08, hipTw: -0.7, fnX: 0.13, fnY: -0.13, ffX: -0.2, ffY: -S },
    contact: { gX: 0.27, gY: 0.06, sword: 0.6, hands: 1, lean: 0.55, head: 0.18, twist: 0.65, hipX: 0.08, hipY: H + 0.12, hipTw: 0.8, fnX: 0.34, fnY: -S, ffX: -0.2, ffY: -S },
    follow: { gX: 0.22, gY: 0.2, sword: 1.1, hands: 1, lean: 0.74, head: 0.28, twist: 1, hipX: 0.11, hipY: H + 0.14, hipTw: 1, fnX: 0.34, fnY: -S, ffX: -0.17, ffY: -S },
    smear: 'arc',
  },
  uppercut: {
    coil: { gX: -0.2, gY: 0.3, sword: PI - 0.1, hands: 1, lean: 0.45, head: -0.1, twist: -0.9, hipX: -0.05, hipY: H + 0.11, hipTw: -0.6, fnX: 0.2, fnY: -S, ffX: -0.18, ffY: -S },
    contact: { gX: 0.14, gY: -0.14, sword: -0.95, hands: 1, lean: -0.08, head: -0.15, twist: 0.7, hipX: 0.06, hipY: H + 0.03, hipTw: 0.8, fnX: 0.24, fnY: -S, ffX: -0.14, ffY: -S },
    follow: { gX: 0.02, gY: -0.36, sword: -2.05, hands: 1, lean: -0.28, head: -0.28, twist: 1, hipX: 0.08, hipY: H - 0.05, hipTw: 1, fnX: 0.22, fnY: -0.06, ffX: -0.1, ffY: -0.1 },
    smear: 'arc',
  },
  sweep: {
    coil: { gX: -0.24, gY: 0.12, sword: PI + 0.15, hands: 1, lean: 0.08, head: 0.08, twist: -1, hipX: -0.06, hipY: H + 0.08, hipTw: -0.7, fnX: 0.12, fnY: -0.1, ffX: -0.2, ffY: -S },
    contact: { gX: 0.28, gY: 0.1, sword: 0.12, hands: 1, lean: 0.38, head: 0.12, twist: 0.6, hipX: 0.07, hipY: H + 0.1, hipTw: 0.8, fnX: 0.33, fnY: -S, ffX: -0.19, ffY: -S },
    follow: { gX: 0.16, gY: 0.04, sword: -0.55, hands: 1, lean: 0.34, head: 0.08, twist: 1, hipX: 0.1, hipY: H + 0.1, hipTw: 1, fnX: 0.33, fnY: -S, ffX: -0.15, ffY: -S },
    smear: 'ellipse',
  },
  thrust: {
    coil: { gX: -0.3, gY: 0.16, sword: 0.03, hands: 1, lean: -0.15, head: 0.1, twist: -0.9, hipX: -0.09, hipY: H + 0.08, hipTw: -0.6, fnX: 0.1, fnY: -0.1, ffX: -0.22, ffY: -S },
    contact: { gX: 0.36, gY: 0.12, sword: 0.05, hands: 1, lean: 0.48, head: 0.12, twist: 0.5, hipX: 0.12, hipY: H + 0.13, hipTw: 0.7, fnX: 0.42, fnY: -S, ffX: -0.2, ffY: -S },
    follow: { gX: 0.35, gY: 0.14, sword: 0.12, hands: 1, lean: 0.55, head: 0.15, twist: 0.7, hipX: 0.15, hipY: H + 0.14, hipTw: 0.9, fnX: 0.42, fnY: -S, ffX: -0.16, ffY: -S },
    smear: 'streak',
  },
  spin: {
    coil: { gX: -0.22, gY: 0.1, sword: PI + 0.1, hands: 1, lean: 0.25, head: 0.05, twist: -1, hipX: -0.04, hipY: H + 0.08, hipTw: -0.6, fnX: 0.14, ffX: -0.18 },
    contact: { gX: 0.26, gY: 0.04, sword: 0.05, hands: 1, lean: 0.2, head: 0.05, twist: 0.3, hipY: H - 0.02, hipTw: 0.4, fnX: 0.1, fnY: -0.06, ffX: -0.1, ffY: -0.04 },
    // The blade stays out at arm's length: the body's turn (heroSkeleton) carries it round a flat ellipse.
    follow: { gX: 0.27, gY: 0.06, sword: 0.12, hands: 1, lean: 0.12, head: 0, twist: 0, hipY: H, hipTw: 0, fnX: 0.12, ffX: -0.14 },
    smear: 'ellipse',
  },
  plunge: {
    coil: { gX: 0.04, gY: -0.36, sword: PI / 2, hands: 1, lean: 0.05, head: 0.1, hipY: H - 0.06, fnX: 0.12, fnY: -0.3, ffX: -0.06, ffY: -0.26 },
    contact: { gX: 0.08, gY: 0.34, sword: PI / 2 - 0.04, hands: 1, lean: 0.25, head: 0.2, hipY: H + 0.12, fnX: 0.18, fnY: -S, ffX: -0.16, ffY: -S },
    follow: { gX: 0.08, gY: 0.38, sword: PI / 2 - 0.04, hands: 1, lean: 0.35, head: 0.25, hipY: H + 0.16, fnX: 0.2, fnY: -S, ffX: -0.18, ffY: -S },
    smear: 'streak',
  },
  aerial: {
    coil: { gX: -0.08, gY: -0.3, sword: -2.25, hands: 1, lean: -0.35, head: -0.15, twist: -1, hipTw: -0.6, fnX: 0.1, fnY: -0.26, ffX: -0.04, ffY: -0.2 },
    contact: { gX: 0.24, gY: 0.1, sword: 0.85, hands: 1, lean: 0.55, head: 0.2, spin: 0.3, twist: 0.7, hipTw: 0.8, fnX: 0.0, fnY: -0.12, ffX: -0.2, ffY: -0.06 },
    follow: { gX: 0.12, gY: 0.2, sword: 1.9, hands: 1, lean: 0.7, head: 0.25, spin: 0.7, twist: 1, hipTw: 1, fnX: -0.12, fnY: -0.06, ffX: -0.26, ffY: 0 },
    smear: 'arc',
  },
  execute: {
    drag: { gX: -0.2, gY: 0.3, sword: PI - 0.1, hands: 1 },
    coil: { gX: -0.04, gY: -0.42, sword: -PI / 2 - 0.3, hands: 1, lean: -0.32, head: 0.05, twist: -1, hipX: -0.08, hipY: H - 0.06, hipTw: -0.8, fnX: 0.1, fnY: -0.14, ffX: -0.14, ffY: -0.06 },
    contact: { gX: 0.28, gY: 0.12, sword: 0.75, hands: 1, lean: 0.75, head: 0.25, twist: 0.8, hipX: 0.1, hipY: H + 0.15, hipTw: 1, fnX: 0.36, fnY: -S, ffX: -0.2, ffY: -S },
    follow: { gX: 0.26, gY: 0.16, sword: 1.0, hands: 1, lean: 0.82, head: 0.3, twist: 1, hipX: 0.12, hipY: H + 0.17, hipTw: 1, fnX: 0.36, fnY: -S, ffX: -0.17, ffY: -S },
    smear: 'arc',
  },
};
/** A kick (fodder on the ground: a rat, a beetle, a doll): the near knee chambers up, then the boot punts out low
 *  past the coat while he sits back on a bent standing leg and leans away; the free arm swings back for balance. The
 *  blade channel is the carry (filled from the base). The hips drop so the leg can reach (thigh + shin ≈ 0.42 u). */
const KICK: { coil: Partial<Pose>; contact: Partial<Pose>; follow: Partial<Pose> } = {
  coil: { lean: -0.1, head: 0.1, twist: 0.4, hipX: -0.04, hipY: H + 0.04, hipTw: -0.6, fnX: 0.1, fnY: -0.26, ffX: -0.06, ffY: -S, knee: 1, hX: -0.12, hY: 0.2 },
  contact: { lean: -0.3, head: 0.25, twist: 0.8, hipX: 0.0, hipY: H + 0.09, hipTw: 1, fnX: 0.42, fnY: -0.17, ffX: -0.1, ffY: -S, knee: 1, hX: -0.2, hY: 0.12 },
  follow: { lean: -0.22, head: 0.18, twist: 0.6, hipX: 0.03, hipY: H + 0.08, hipTw: 0.7, fnX: 0.38, fnY: -0.2, ffX: -0.09, ffY: -S, knee: 1, hX: -0.16, hY: 0.16 },
};
/** Pose channels: the lower body leads, the torso follows, the arms and blade come last. */
const LOWER = ['hipX', 'hipY', 'hipTw', 'fnX', 'fnY', 'ffX', 'ffY', 'knee'] as const;
const TORSO = ['lean', 'head', 'twist', 'spin'] as const;
const BLADE = ['gX', 'gY', 'sword', 'hands', 'hX', 'hY'] as const;
type Chan = readonly (keyof Pose)[];
function chan(out: Pose, a: Pose, b: Pose, k: number, keys: Chan) {
  for (const f of keys) out[f] = a[f] + (b[f] - a[f]) * k;
}
/** Fraction of the wind-up spent coiling the blade; the rest is the strike itself (1–2 frames, covered by the smear). */
const COIL = [0, 0.7, 0.74, 0.8] as const;
/** The torso starts unwinding this share of the wind-up before the blade does (the shoulders lead the arms). */
const TORSO_LEAD = [0, 0.08, 0.14, 0.16] as const;
/** The lower body loads (weight back, knee up) over the first LOAD of the coil, then steps out and plants the front
 *  foot by `COIL + PLANT_EARLY` (before the blade comes down: the hips lead). */
const LOAD = 0.55;
const PLANT_EARLY = 0.04;
/** How high the stepping foot lifts on its way to the plant (u). */
const STEP_LIFT = 0.07;
/** Share of the keyed body motion (torso and lower channels) per weight: a light swing is a flick, a huge one more. */
const BODY = [0, 0.5, 1, 1.12] as const;
/** A light flick's blade travel (rad) into the contact; a fodder flick's, shorter still. */
const LIGHT_TRAVEL = 1.9;
const OVERHEAD = new Set<StrikeKind>(['cleave', 'execute', 'aerial']);
const FLICK_TRAVEL = 1.0;
/** Furthest a combo's wind-up can carry the blade (rad) per weight before the strike proper. */
const WIND_CAP = [0, 1.6, 2.4, 3.2] as const;
/** The same out of a blade buried in the floor: it has to be wrenched free first (review iter 1, #6: a light
 *  follow-up snapped 1.6 rad in 84 ms out of a buried chop). */
export const BITE_CAP = [0, 0.8, 1.2, 1.8] as const;
/** A grounded blade pointing forward and down at least this steeply (sin of its angle) is bitten into the floor (the
 *  deep lunge lays a chop's blade nearly flat along the stone). */
export const BITTEN_SIN = 0.1;
/** Share of the coil the buried blade stays stuck while the body tugs at it. */
export const BITE_HOLD = 0.25;
/** A planted foot stays put in the world while the hero drifts on (he still moves at Run's ×0.3 through a heavy
 *  contact): the body travels over it, up to this far (u), then the stance lets go. */
const PLANT_DRIFT = 0.45;

/** How the strike is performed: a blade swing (default), a fodder kick or a fodder flick (small, quick). */
export type StrikeForm = 'swing' | 'kick' | 'flick';
export type StrikeView = {
  strike: Strike;
  part: 'wind' | 'follow' | 'recover';
  k: number;
  /** Seconds into the strike's own clock (hitstop removed). */
  clock: number;
  /** Optional: kick or flick for fodder and breakables (from the planner's `form`), and the victim's size for the
   *  smear (0.3 fodder … 1 a heavy foe; defaults by weight). */
  form?: StrikeForm;
  size?: number;
};

export type Skeleton = {
  pose: Pose;
  hip: [number, number];
  neck: [number, number];
  /** Hood neck pivot and rotation (rad from its upright rest). */
  head: [number, number];
  headRot: number;
  torsoRot: number;
  shoulderN: [number, number];
  shoulderF: [number, number];
  elbowN: [number, number];
  elbowF: [number, number];
  handN: [number, number];
  handF: [number, number];
  hipN: [number, number];
  hipF: [number, number];
  kneeN: [number, number];
  kneeF: [number, number];
  ankleN: [number, number];
  ankleF: [number, number];
  /** The sword: grip pivot (front hand), angle, tip, and the angle a short moment ago (for the smear). */
  grip: [number, number];
  sword: number;
  tip: [number, number];
  /** Smear: the arc swept in the last ~45 ms of strike time (start/end sword angles), its style and the victim's
   *  size (0.3 fodder … 1 heavy: scales the crescent), or null. A kick's smear is the boot's arc. */
  smear: null | { from: number; to: number; style: Moveset['smear'] | 'kick'; weight: number; kind: StrikeKind; soul?: string; size: number };
  /** Anchors for the secondary sim. */
  capeRoot: [number, number];
  chainRoot: [number, number];
  haloAt: [number, number];
  /** 1 while both feet should be on the ground (sparks/dust), and whether the blade tip scrapes the ground. */
  scrape: boolean;
  /** Strike contact happening now (0..1 flash strength) and where. */
  impact: number;
  /** -1 when the body faces back during a spin. */
  face: 1 | -1;
  /** Body width through a spin turn: cos of the turn angle (1 = facing front, 0 = edge-on, −1 = back). */
  turn: number;
  /** 0..1 how planted the stance is (a heavy grounded strike from the front foot's plant to the recovery). */
  plant: number;
};

/** The victim's size for the smear when the planner gave none: a light swing on a light foe is mid-sized. */
const sizeOf = (v: StrikeView) => v.size ?? (v.form === 'kick' || v.form === 'flick' ? 0.3 : [0, 0.65, 0.9, 1][v.strike.weight]);

/** Strike-local pose: keyframes for its kind, blended over the locomotion pose channel by channel (hips lead). */
function strikePose(base: Pose, v: StrikeView, grounded: boolean, startSword?: number): { pose: Pose; w: number; smearFrom: number | null; baseSword: number; plant: number } {
  const s = v.strike;
  const form = v.form ?? 'swing';
  let set = SETS[s.kind];
  if (form === 'kick') {
    // The blade stays on the shoulder: the blade channel keys are the carry itself.
    const carry = { sword: base.sword, gX: base.gX, gY: base.gY, hands: base.hands };
    set = { coil: { ...KICK.coil, ...carry }, contact: { ...KICK.contact, ...carry }, follow: { ...KICK.follow, ...carry }, smear: 'arc' };
  } else {
    // A light chop from overhead is a shorter stroke; a fodder flick shorter still (the blade starts near its contact).
    const cap = form === 'flick' ? FLICK_TRAVEL : s.weight === 1 && OVERHEAD.has(s.kind) ? LIGHT_TRAVEL : Infinity;
    const dirS = Math.sign(set.contact.sword - set.coil.sword) || 1;
    if (Math.abs(set.contact.sword - set.coil.sword) > cap) set = { ...set, coil: { ...set.coil, sword: set.contact.sword - dirS * cap } };
  }
  // Wound out of a blade still bitten into the floor (a chop's follow-through), the blade sticks before it comes free.
  const bitten = form !== 'kick' && grounded && startSword !== undefined && v.part === 'wind' && Math.sin(startSword) > BITTEN_SIN && Math.cos(startSword) > -0.3;
  if (startSword !== undefined && form !== 'kick') {
    // Combos: if the blade already sits behind the contact in this swing's direction (a rising cut straight out of a
    // buried chop, a backhand out of a forehand), wind from there instead of hauling it all the way round to the
    // authored coil in a 0.1 s wind-up.
    const dirS = Math.sign(set.contact.sword - set.coil.sword) || 1;
    const authored = (set.contact.sword - set.coil.sword) * dirS;
    const rel = ((((set.contact.sword - startSword) * dirS) % TAU) + TAU) % TAU;
    if (rel >= 0.9 && rel < authored) set = { ...set, coil: { ...set.coil, sword: set.contact.sword - dirS * rel } };
    else {
      // Otherwise the blade can only travel so far in a short wind-up: a quick second chop rises halfway, not all the
      // way back over his shoulder.
      const cu = swingTo(startSword, set.coil.sword, grounded);
      const travel = cu - startSword;
      const cap = (bitten ? BITE_CAP : WIND_CAP)[s.weight];
      if (Math.abs(travel) > cap) set = { ...set, coil: { ...set.coil, sword: startSword + Math.sign(travel) * cap - (cu - set.coil.sword) } };
    }
    // The blade winds from where it was left, not from the carry the body is crossfading back to.
    if (v.part !== 'recover') base = { ...base, sword: startSword };
  }
  // Heavy swings from a dragged blade scrape it along the ground first; from the shoulder they just heave it higher.
  const dragged = form === 'swing' && !!set.drag && s.weight >= 2 && grounded && Math.sin(base.sword) > -0.35;
  // Unwrap the carry so the swing into the first key goes the short way (or up and over a grounded floor); the
  // keys themselves keep their authored turn order (a cleave coils behind and comes over the top).
  const first = (dragged ? set.drag! : set.coil).sword;
  base = { ...base, sword: base.sword - (swingTo(base.sword, first, grounded) - first) };
  const key = (k: Partial<Pose>): Pose => ({ ...base, ...k });
  const coilP = key(set.coil),
    contactP = key(set.contact),
    followP = key(set.follow);
  const ce = COIL[s.weight];
  const pose: Pose = { ...base };
  let w = 1;
  let smearFrom: number | null = null;
  let plant = 0;
  const a = s.contactAt - s.startAt;
  const land = Math.min(0.97, ce + PLANT_EARLY);
  if (v.part === 'wind') {
    const k = v.k;
    w = smooth(k / (ce * 0.45));
    // Blade and arms: coil (from a drag on heavy grounded swings), then the strike in the last frames.
    if (k < ce) {
      const c = k / ce;
      if (dragged) {
        const dragP = key(set.drag!);
        if (c < 0.45) chan(pose, base, dragP, smooth(c / 0.45), BLADE);
        else chan(pose, dragP, { ...coilP, sword: near(set.coil.sword, set.drag!.sword) }, smooth((c - 0.45) / 0.55), BLADE);
      } else chan(pose, base, coilP, smooth(c), BLADE);
      // Stuck in the floor: the body leans into the tug while the blade holds, then eases out of the bite.
      if (bitten && !dragged) pose.sword = mix(base.sword, set.coil.sword, smooth(clamp((c - BITE_HOLD) / (1 - BITE_HOLD))));
      // Heavy coils tremble with the strain at the top.
      if (s.weight >= 2 && c > 0.8 && form === 'swing') pose.sword += Math.sin(v.clock * 90) * 0.012 * s.weight;
    } else {
      const c = (k - ce) / (1 - ce);
      chan(pose, coilP, contactP, easeIn(c), BLADE);
      // The smear covers the travel of the last ~50 ms (on a light swing: the whole strike).
      const back = Math.max(0, c - 0.05 / Math.max(0.01, a * (1 - ce)));
      smearFrom = coilP.sword + (contactP.sword - coilP.sword) * easeIn(back);
    }
    // Torso: winds back with the coil, unwinds a beat before the blade comes through.
    const tc = ce - TORSO_LEAD[s.weight];
    if (k < tc) chan(pose, base, coilP, smooth(k / tc), TORSO);
    else chan(pose, coilP, contactP, smooth((k - tc) / (1 - tc)), TORSO);
    // Lower body: load onto the back foot, then step out and plant the front foot while the blade is still up.
    const lc = ce * LOAD;
    if (k < lc) chan(pose, base, coilP, smooth(k / lc), LOWER);
    else {
      const q = clamp((k - lc) / (land - lc));
      chan(pose, coilP, contactP, smooth(q), LOWER);
      if (contactP.fnY > -S - 1e-6) pose.fnY = mix(coilP.fnY, contactP.fnY, smooth(q)) - STEP_LIFT * Math.sin(PI * q) * (1 - q);
      plant = smooth((q - 0.85) / 0.15);
    }
  } else if (v.part === 'follow') {
    const k = v.k;
    // The blade and the shoulders overshoot and settle; the hips sink on into the lunge.
    chan(pose, contactP, followP, backOut(k), BLADE);
    chan(pose, contactP, followP, backOut(k), TORSO);
    chan(pose, contactP, followP, easeOut(k), LOWER);
    plant = 1;
    // The blade is still travelling early in the follow-through: a shrinking smear tail behind it.
    if (k < 0.4) smearFrom = pose.sword - (contactP.sword - coilP.sword) * 0.45 * (1 - k / 0.4);
  } else {
    const k = v.k;
    w = 1 - smooth(k);
    Object.assign(pose, followP);
    plant = 1 - smooth(k);
  }
  // A light swing moves half the body; a fodder flick barely any; a kick is all body.
  const body = form === 'kick' ? 1 : form === 'flick' ? 0.25 : BODY[s.weight];
  if (body !== 1)
    for (const f of [...TORSO, ...LOWER]) {
      if (f === 'knee') continue;
      pose[f] = base[f] + (pose[f] - base[f]) * body;
    }
  return { pose, w, smearFrom, baseSword: base.sword, plant };
}

/**
 * The full skeleton for one frame. `strike` is the hero's current strike phase (heroPhase in run/strikes.ts), `prev`
 * the pose blended from the previous move (transition), `prevK` its remaining weight. `drift` = how far (u, along his
 * facing) the hero has moved since the strike planted its front foot: the planted feet stay put in the world.
 */
export function heroSkeleton(hero: HeroPose, strike: StrikeView | null, prev: Pose | null = null, prevK = 0, startSword?: number, drift = 0): Skeleton {
  let pose = moveCycle(hero);
  // Anticipate the next move a beat early (a coil before a jump, a reach before a ledge).
  if (hero.next && hero.next.inS < 0.12 && hero.grounded) {
    const k = 1 - clamp(hero.next.inS / 0.12);
    if (hero.next.move === 'jump' || hero.next.move === 'double' || hero.next.move === 'vault') {
      pose = { ...pose, hipY: pose.hipY + 0.08 * k, lean: pose.lean + 0.15 * k, fnX: mix(pose.fnX, 0.08, k), fnY: mix(pose.fnY, -RIG.sole, k), ffX: mix(pose.ffX, -0.12, k), ffY: mix(pose.ffY, -RIG.sole, k) };
    }
  }
  if (prev && prevK > 0) pose = blendPose(pose, { ...prev, sword: swingTo(pose.sword, prev.sword, hero.grounded) }, smooth(prevK));
  // Option C's blunders pose the body under any swing; the hanged beat overrides everything (below).
  if (hero.slop && hero.slop.kind !== 'hanged') pose = slopPose(pose, hero.slop.kind, hero.slop.k, hero.moveS, hero.slop.dir);
  let smear: Skeleton['smear'] = null;
  let impact = 0;
  let turn = 1;
  let planted = 0;
  if (strike) {
    const { pose: sp, w, smearFrom, baseSword, plant: keyPlant } = strikePose(pose, strike, hero.grounded, startSword);
    const s = strike.strike;
    const form = strike.form ?? 'swing';
    // Upper body and stance follow the swing; on the run, the legs keep their cycle under a lowered body. A heavy
    // swing (or a kick) takes the legs: the front foot steps out and plants late in the coil and both feet hold
    // through the follow-through (Run slows him to ×0.3 there); the run cycle takes the legs back in the recovery.
    const plant = !hero.grounded || (s.weight < 2 && form !== 'kick') ? 0 : keyPlant;
    const legsBy = form === 'kick' ? 1 : s.weight >= 2 ? clamp(w * 1.6) : 0;
    const legs = hero.grounded ? Math.max(clamp(1 - Math.abs(hero.vx) / 4), legsBy) : s.kind === 'plunge' ? 1 : 0.6;
    // The locomotion carry swings into the strike pose the short way round.
    const bs = strike.part === 'recover' ? swingTo(sp.sword, pose.sword, hero.grounded) : baseSword;
    const blended = blendPose({ ...pose, sword: bs }, sp, w);
    for (const k of ['fnX', 'fnY', 'ffX', 'ffY'] as const) blended[k] = mix(pose[k], sp[k], w * legs);
    // Follow-through drags the body forward (the sword's momentum), recovery pulls it back under him.
    const lunge = (s.lunge ?? LUNGE[s.kind]) * (form === 'swing' ? 1 : 0.2) * (strike.part === 'follow' ? easeOut(strike.k) : strike.part === 'recover' ? 1 - smooth(strike.k) : 0);
    blended.hipX += lunge * 0.45;
    if (plant > 0) {
      // Planted feet stay put in the world while the hero drifts on: the body travels over the front foot and the
      // back foot holds until the leg runs out, then skids after him (never lifts off out of reach).
      // A kick plants only the standing foot: the near boot is the one in the air.
      const d = Math.min(PLANT_DRIFT, Math.max(0, drift)) * plant;
      const kick = form === 'kick';
      if (!kick) blended.fnX -= d;
      blended.ffX -= d;
      if (!kick) blended.fnY = mix(blended.fnY, -RIG.sole, plant * w);
      blended.ffY = mix(blended.ffY, -RIG.sole, plant * w);
      const lean = blended.lean + hero.lean * 0.6;
      const L = (RIG.thigh + RIG.shin) * 0.97;
      const hipAt = (dx: number) => {
        const x = blended.hipX + Math.cos(lean) * dx,
          dy = -RIG.sole - (blended.hipY + Math.sin(lean) * dx);
        return [x, Math.sqrt(Math.max(0, L * L - dy * dy))];
      };
      const [hfx, fspan] = hipAt(-0.02 - 0.045 * blended.hipTw);
      const [hnx, nspan] = hipAt(0.02 + 0.045 * blended.hipTw);
      blended.ffX = clamp(blended.ffX, hfx - fspan, hfx + fspan);
      if (!kick) blended.fnX = clamp(blended.fnX, hnx - nspan, hnx + nspan);
      planted = plant * w;
    }
    pose = blended;
    if (smearFrom !== null) smear = { from: smearFrom, to: sp.sword, style: form === 'kick' ? 'kick' : SETS[s.kind].smear, weight: s.weight, kind: s.kind, soul: s.soul, size: sizeOf(strike) };
    const since = strike.clock - (s.contactAt - s.startAt);
    if (strike.part !== 'wind' && since < 0.07) impact = 1 - since / 0.07;
    // A spin is a real turn on the spot after contact: the body narrows edge-on, shows its back (mirrored) while
    // the outstretched blade comes round behind, narrows again and faces front. Momentum: fast out of the hit,
    // settling into the recovery. The smear is the flat ellipse the tip traces (parameter = turn angle).
    if (s.kind === 'spin' && form === 'swing' && strike.part !== 'wind') {
      const k = clamp(since / spinTurnS(s.weight));
      if (k < 1) {
        const phi = TAU * (1 - (1 - k) ** 2);
        turn = Math.cos(phi);
        smear = phi > 0.05 ? { from: phi - Math.min(1.8, phi), to: phi, style: 'ellipse', weight: s.weight, kind: s.kind, soul: s.soul, size: sizeOf(strike) } : null;
      }
    }
  }
  if (hero.slop?.kind === 'hanged') {
    pose = slopPose(pose, 'hanged', hero.slop.k, hero.moveS);
    smear = null;
  }
  const sk = solve(hero, pose, smear, impact, turn < 0 ? -1 : 1);
  sk.turn = turn;
  sk.plant = planted;
  return sk;
}

/**
 * Option C's visible blunders (Run sets `HeroPose.slop`, `k` 0..1 how far off the cue), layered on the move's pose:
 * - stumble: a trip or a buckling landing: hips drop, the body pitches forward, the free arm flung out for balance,
 *   the blade's tip dragging behind him;
 * - scramble: a jump that fell short, hauling up a lip: the free hand clawing high, knees kicking, the blade hanging;
 * - flail: off balance in the air: the free arm windmilling, legs split, the blade waving, leaning back;
 * - clipped: a foe got through and threw him: head and chest thrown back, arms up, legs trailing;
 * - recoil: the blade turned on armour: arms jarred back, the tip bounced high, the head snapping back;
 * - hurt: a foe's blow landed: folded back, head snapped back, knees buckled, the blade flung low behind him;
 * - hanged: the death beat, yanked up by his own ripcord: limp, head slumped, arms and legs dangling, the blade
 *   hanging straight down from a slack hand.
 * Pure: `t` (seconds into the move) drives the windmill and the kicks.
 */
export function slopPose(p: Pose, kind: SlopKind, k: number, t: number, dir = -1): Pose {
  k = clamp(k);
  if (k <= 0) return p;
  const o: Pose = { ...p };
  const to = (key: keyof Pose, v: number, w = k) => (o[key] = mix(o[key], v, w));
  switch (kind) {
    case 'stumble':
      o.hipY += 0.09 * k;
      o.lean += 0.55 * k;
      o.head += 0.3 * k;
      to('hands', 0);
      to('hX', 0.24);
      to('hY', 0.12);
      to('sword', near(PI - 0.55, o.sword));
      to('knee', 1);
      o.billow = Math.max(o.billow, 0.5 * k);
      break;
    case 'scramble': {
      const kick = Math.sin(t * 22);
      o.lean += 0.35 * k;
      to('hands', 0);
      to('hX', 0.16);
      to('hY', -0.36);
      to('sword', near(PI / 2 + 0.45, o.sword));
      o.fnX += 0.05 * kick * k;
      o.fnY -= Math.max(0, kick) * 0.1 * k;
      o.ffY -= Math.max(0, -kick) * 0.1 * k;
      break;
    }
    case 'flail': {
      const w = t * 13;
      o.lean -= 0.3 * k;
      o.head -= 0.2 * k;
      to('hands', 0);
      to('hX', 0.05 + 0.2 * Math.cos(w));
      to('hY', -0.08 + 0.2 * Math.sin(w));
      o.sword += 0.55 * Math.sin(w * 0.8 + 1) * k;
      o.fnX += 0.12 * k;
      o.ffX -= 0.16 * k;
      o.billow = Math.max(o.billow, 0.8 * k);
      break;
    }
    case 'clipped':
      o.lean -= 0.65 * k;
      o.head -= 0.35 * k;
      to('hands', 0);
      to('hX', -0.05);
      to('hY', -0.34);
      to('gX', -0.06);
      to('gY', -0.12);
      to('sword', near(-PI / 2 - 0.9, o.sword));
      o.fnX -= 0.1 * k;
      o.ffX -= 0.18 * k;
      o.billow = Math.max(o.billow, k);
      break;
    case 'hurt':
      if (dir > 0) {
        // Struck from behind (v6): pitched forward off his feet, head down, the blade arm flung back, the free hand
        // thrown out to catch himself.
        o.lean += 0.55 * k;
        o.head += 0.3 * k;
        o.hipY += 0.05 * k;
        to('hands', 0);
        to('hX', 0.22);
        to('hY', 0.06);
        to('gX', -0.12);
        to('gY', -0.06);
        to('sword', near(PI + 0.5, o.sword));
        to('knee', 1);
        o.fnX += 0.08 * k;
        o.ffX -= 0.16 * k;
        o.billow = Math.max(o.billow, k);
        break;
      }
      // Struck (v6): the blow folds him back off his feet: chest caved, head snapped back, knees buckled, the free
      // hand clutching at the hit, the blade flung low behind him.
      o.lean -= 0.5 * k;
      o.head -= 0.45 * k;
      o.hipY += 0.06 * k;
      o.hipX -= 0.05 * k;
      to('hands', 0);
      to('hX', 0.1);
      to('hY', -0.13);
      to('gX', -0.1);
      to('gY', 0.06);
      to('sword', near(PI - 0.4, o.sword));
      to('knee', 1);
      o.fnX -= 0.06 * k;
      o.ffX -= 0.12 * k;
      o.billow = Math.max(o.billow, k);
      break;
    case 'recoil':
      o.lean -= 0.28 * k;
      o.head -= 0.22 * k;
      o.gX -= 0.14 * k;
      o.gY -= 0.06 * k;
      o.sword -= 0.85 * k;
      o.hipX -= 0.04 * k;
      break;
    case 'hanged':
      // From the ripcord at his back: limp, head slumped, everything hanging.
      to('lean', 0.12);
      to('head', 0.55);
      to('spin', 0);
      to('twist', 0);
      to('hipTw', 0);
      to('hands', 0);
      to('gX', 0.04);
      to('gY', RIG.upper + RIG.fore - 0.02);
      to('hX', -0.04);
      to('hY', RIG.upper + RIG.fore - 0.03);
      to('sword', near(PI / 2, o.sword));
      to('fnX', o.hipX + 0.03);
      to('fnY', o.hipY + RIG.thigh + RIG.shin - 0.01);
      to('ffX', o.hipX - 0.03);
      to('ffY', o.hipY + RIG.thigh + RIG.shin - 0.02);
      to('knee', 1);
      to('billow', 0);
      break;
  }
  return o;
}

/** Joint positions from a pose. */
export function solve(hero: HeroPose, pose: Pose, smear: Skeleton['smear'] = null, impact = 0, face: 1 | -1 = 1): Skeleton {
  const hip: [number, number] = [pose.hipX, pose.hipY];
  const lean = pose.lean + hero.lean * 0.6;
  const neck: [number, number] = [hip[0] + Math.sin(lean) * RIG.torso, hip[1] - Math.cos(lean) * RIG.torso];
  const headRot = lean + pose.head;
  const head: [number, number] = [neck[0] + Math.sin(headRot) * 0.02, neck[1] - Math.cos(headRot) * 0.02];
  // Shoulders sit just under the collar, the near one a touch forward; the twist swings the sword shoulder back
  // behind the neck in a wind-up and drives it forward through the swing (the far one the other way).
  const sh = (dx: number): [number, number] => [neck[0] + Math.cos(lean) * dx + Math.sin(lean) * 0.03, neck[1] + Math.sin(lean) * dx + Math.cos(lean) * 0.03];
  const shoulderN = sh(0.03 + 0.075 * pose.twist);
  const shoulderF = sh(-0.035 - 0.055 * pose.twist);
  // The grip: the front hand reaches its target (clamped to arm's length); the sword hangs from it.
  const reach = (RIG.upper + RIG.fore) * 0.98;
  let gx = neck[0] + pose.gX,
    gy = neck[1] + pose.gY;
  const dx = gx - shoulderN[0],
    dy = gy - shoulderN[1];
  const d = Math.hypot(dx, dy);
  if (d > reach) {
    gx = shoulderN[0] + (dx / d) * reach;
    gy = shoulderN[1] + (dy / d) * reach;
  }
  let sword = pose.sword;
  // A grounded blade never sinks through the floor: it bites into it (sparks) instead.
  let bite = false;
  // A near-vertical stab (plunge) goes in instead: the drawn blade is clipped at the floor line.
  if (hero.grounded && Math.sin(sword) < 0.94 && gy + Math.sin(sword) * RIG.blade > 0.005) {
    const s = clamp(-gy / RIG.blade, -1, 1);
    const fwd = Math.cos(sword) >= 0;
    const lim = fwd ? Math.asin(s) : PI - Math.asin(s);
    // Keep the unwrapped turn count of the authored angle.
    sword = lim + Math.round((sword - lim) / TAU) * TAU;
    bite = true;
  }
  const cs = Math.cos(sword),
    sn = Math.sin(sword);
  const [enx, eny] = ik(shoulderN[0], shoulderN[1], gx, gy, RIG.upper, RIG.fore, -1);
  // Far hand: on the pommel when two-handed, else its own target.
  const px = gx - cs * RIG.pommel,
    py = gy - sn * RIG.pommel;
  const hx = mix(neck[0] + pose.hX, px, pose.hands),
    hy = mix(neck[1] + pose.hY, py, pose.hands);
  const [efx, efy, hfx, hfy] = ik(shoulderF[0], shoulderF[1], hx, hy, RIG.upper, RIG.fore, -1);
  const hp = (dx: number): [number, number] => [hip[0] + Math.cos(lean) * dx, hip[1] + Math.sin(lean) * dx];
  const hipN = hp(0.02 + 0.045 * pose.hipTw),
    hipF = hp(-0.02 - 0.045 * pose.hipTw);
  const bend = pose.knee >= 0 ? 1 : -1;
  const [knx, kny, anx, any] = ik(hipN[0], hipN[1], pose.fnX, pose.fnY, RIG.thigh, RIG.shin, -bend);
  const [kfx, kfy, afx, afy] = ik(hipF[0], hipF[1], pose.ffX, pose.ffY, RIG.thigh, RIG.shin, -bend);
  const tip: [number, number] = [gx + cs * RIG.blade, gy + sn * RIG.blade];
  // The smear ends where the blade is actually drawn (after the floor bite).
  if (smear && bite) smear = { ...smear, to: sword, from: Math.abs(smear.from - sword) > Math.abs(smear.to - sword) ? smear.from : sword };
  const sk: Skeleton = {
    pose,
    hip,
    neck,
    head,
    headRot,
    torsoRot: lean,
    shoulderN,
    shoulderF,
    elbowN: [enx, eny],
    elbowF: [efx, efy],
    handN: [gx, gy],
    handF: [hfx, hfy],
    hipN,
    hipF,
    kneeN: [knx, kny],
    kneeF: [kfx, kfy],
    ankleN: [anx, any],
    ankleF: [afx, afy],
    grip: [gx, gy],
    sword,
    tip,
    smear,
    capeRoot: [neck[0] - Math.cos(lean) * 0.06 + Math.sin(lean) * 0.03, neck[1] - Math.sin(lean) * 0.06 + Math.cos(lean) * 0.03],
    chainRoot: [neck[0] - Math.cos(lean) * 0.05 + Math.sin(lean) * 0.09, neck[1] - Math.sin(lean) * 0.05 + Math.cos(lean) * 0.09],
    // The halo floats behind the upper hood: up the head's axis and back from it.
    haloAt: [head[0] + Math.sin(headRot) * 0.31 - Math.cos(headRot) * 0.12, head[1] - Math.cos(headRot) * 0.31 - Math.sin(headRot) * 0.12],
    scrape: bite || (hero.grounded && tip[1] > -0.03),
    impact,
    face,
    turn: face,
    plant: 0,
  };
  // Whole-body rotation (flips, rolls, aerial pitch) about the hips.
  const spin = hero.spin + pose.spin;
  if (spin) {
    rotateSkeleton(sk, spin, hip[0], hip[1] - 0.05);
    // A rotated body on the ground still can't push the blade through the floor.
    if (hero.grounded && Math.sin(sk.sword) < 0.94 && sk.tip[1] > 0.005) {
      const g = sk.grip;
      const sn = clamp(-g[1] / RIG.blade, -1, 1);
      const lim = Math.cos(sk.sword) >= 0 ? Math.asin(sn) : PI - Math.asin(sn);
      sk.sword = lim + Math.round((sk.sword - lim) / TAU) * TAU;
      sk.tip = [g[0] + Math.cos(sk.sword) * RIG.blade, g[1] + Math.sin(sk.sword) * RIG.blade];
      if (sk.smear) sk.smear = { ...sk.smear, to: sk.sword };
      sk.scrape = true;
    }
  }
  return sk;
}

/**
 * Frame-to-frame memory for the skeleton: crossfades from wherever the body last was when the move changes or a new
 * strike cuts into the previous one's follow-through (a combo), so nothing ever snaps back to the carry. Pure: feed
 * it the render clock.
 */
export class HeroAnimator {
  private move = '';
  private strikeId = -1;
  private last: Pose | null = null;
  private prev: Pose | null = null;
  private prevAt = -1;
  private prevS = 0.1;
  private lastT = -1;
  private lastSword: number | undefined;
  private startSword: number | undefined;
  /** The strike whose front foot planted, and the hero's x then (planted feet stay put in the world). */
  private plantId = -1;
  private plantX = 0;

  reset() {
    this.move = '';
    this.strikeId = -1;
    this.last = this.prev = null;
    this.prevAt = this.lastT = -1;
    this.lastSword = this.startSword = undefined;
    this.plantId = -1;
  }

  frame(hero: HeroPose, phase: StrikeView | null, t: number): Skeleton {
    if (t < this.lastT - 1e-6 || t - this.lastT > 1) this.reset();
    this.lastT = t;
    const from = (secs: number) => {
      if (!this.last) return;
      this.prev = this.last;
      this.prevAt = t;
      this.prevS = secs;
    };
    if (hero.move !== this.move) {
      if (this.move) from(0.1);
      this.move = hero.move;
    }
    const id = phase ? phase.strike.id : -1;
    if (id !== this.strikeId) {
      // A new swing starts from the body as it was (mid follow-through, mid recovery), not from the carry, and
      // winds from wherever the blade already is when that is on its way.
      if (id >= 0 && this.strikeId >= 0) {
        from(Math.max(0.05, (phase!.strike.contactAt - phase!.strike.startAt) * 0.5));
        this.startSword = this.lastSword;
      } else this.startSword = undefined;
      this.strikeId = id;
    }
    const prevK = this.prev ? 1 - (t - this.prevAt) / this.prevS : 0;
    if (prevK <= 0) this.prev = null;
    const drift = phase && this.plantId === phase.strike.id ? (hero.x - this.plantX) * (hero.vx < -1 ? -1 : 1) : 0;
    const sk = heroSkeleton(hero, phase, this.prev, prevK, this.startSword, drift);
    if (phase && this.plantId !== phase.strike.id && sk.plant >= 0.98) {
      this.plantId = phase.strike.id;
      this.plantX = hero.x;
    }
    this.last = sk.pose;
    this.lastSword = sk.sword;
    return sk;
  }
}

const POINTS = ['hip', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'grip', 'tip', 'capeRoot', 'chainRoot', 'haloAt'] as const;
function rotateSkeleton(sk: Skeleton, a: number, cx: number, cy: number) {
  const c = Math.cos(a),
    s = Math.sin(a);
  for (const k of POINTS) {
    const p = sk[k];
    const x = p[0] - cx,
      y = p[1] - cy;
    p[0] = cx + x * c - y * s;
    p[1] = cy + x * s + y * c;
  }
  sk.sword += a;
  sk.headRot += a;
  sk.torsoRot += a;
  if (sk.smear) {
    sk.smear = { ...sk.smear, from: sk.smear.from + a, to: sk.smear.to + a };
  }
  sk.scrape = false;
}

/** Seconds a spin's full body turn takes after contact (strike clock), inside its follow-through and recovery. */
export const spinTurnS = (w: number) => Math.min(0.3, FOLLOW[w] + RECOVER[w] * 0.8);

/** Seconds of strike clock that count as the "fast" part (exported for tests). */
export const strikeTiming = (s: Strike) => ({ coil: (s.contactAt - s.startAt) * COIL[s.weight], follow: FOLLOW[s.weight] });
export { TAU };
