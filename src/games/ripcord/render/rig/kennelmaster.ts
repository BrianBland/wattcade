// RIPCORD Bestiary: the Kennelmaster, a beaked man on two long stilts with a whip as long as the room and a hound at his
// heel, hung together from his own limbs (limbs.ts; cut by tools/ripcord-art/limbs.py). The whip is one long line that
// always hangs from his fist: every stretch of it turns the way the fist sent it, the later the further out it is, so a
// blow runs down it to the barb; it lies on the floor where it falls and stops at the wall. A `whip` draws it up behind
// him and lays it along the floor to the wall; a `loose` cracks it over the hounds he sends. Beaten, he sinks onto his
// knees and one hand. Pure pose maths; foeBoss.ts draws it.
import { hound, type HoundLimb } from './hound';
import { clamp, ease, footfall, mix, playBeats, pointOf, type Beat, type Hang, type Keys, type P2, type Placed, type Rig } from './limbs';
import { apart, dart, doing, hangOn, idling, jolt, landing, reach, ticks, toward, type BodyIn, type Bones, type Doing, type Goes } from './puppet';

const REF = 224;
/** Back to front. */
const ORDER = [
  'capeF', 'foreB', 'sleeveB', 'capeR', 'tails', 'thighR', 'shinR', 'footR', 'thighF', 'shinF', 'footF', 'hips', 'tabard', 'torso', 'head',
  'upperA', 'pad', 'whip', 'whipTip', 'foreA', 'dogTail', 'dog', 'dogJaw', 'dogHead', 'dogPaw',
] as const; // prettier-ignore
type Limb = (typeof ORDER)[number];
export const KENNELMASTER: Rig<Limb> = { sheet: 'kennelmaster', ref: REF, order: ORDER };

const HANG: Partial<Record<Limb, Hang<Limb>>> = {
  torso: ['hips', 0, -2],
  tabard: ['hips', -12, -2],
  tails: ['hips', 6, 28],
  thighR: ['hips', -40, 34],
  thighF: ['hips', 46, 16],
  head: ['torso', -56, -120],
  capeF: ['torso', 6, -76],
  capeR: ['torso', -106, -90],
  sleeveB: ['torso', 10, -82],
  foreB: ['sleeveB', 58, 16],
  upperA: ['torso', -118, -110],
  pad: ['torso', -106, -106],
  foreA: ['upperA', -74, -30],
};
/** Hip to knee to ankle; his ankle's height over the floor; his fist off his elbow, where the whip hangs. */
const LEG: Record<'F' | 'R', Bones> = { F: [[80, 76], [80, 153]], R: [[-60, 76], [-75, 135]] },
  ANKLE = 10,
  FIST: P2 = [52, -62];
/** The cape: how long it is, and the way it hangs as painted. */
const CAPE = [290, 0.72] as const;
/** The barb: the way it points as painted. */
const BARB = 0.53;

/** `h`: his hips; `far`, `farF`: his open hand's arm; `sa`, `ea`: the whip arm, upper and lower (once round is the same
 *  place: a blow goes over the top and comes back from below); `cape`, `tab`: his cape and the plate he wears; `r`, `f`:
 *  his ankles; `up`: all of him off the floor. */
type C = 'hx' | 'hy' | 'up' | 'hips' | 'torso' | 'head' | 'sa' | 'ea' | 'far' | 'farF' | 'cape' | 'tab' | 'rx' | 'ry' | 'fx' | 'fy';
const ROUND = 2 * Math.PI;
const REST: Keys<C> = {
  hx: 0, hy: -258, up: 0, hips: 0.04, torso: 0.46, head: 0.12, sa: -1.62, ea: -4.36, far: 0.7, farF: 0.72, cape: 0.42, tab: 0.2,
  rx: -112, ry: 0, fx: 126, fy: 0,
}; // prettier-ignore
/** Leant back, the whip drawn up behind him. */
const DRAWN: Partial<Keys<C>> = {
  hx: -26, hy: -240, hips: -0.04, torso: 0.02, head: 0.04, sa: 0.06, ea: 0.04, far: -0.12, farF: -0.1, cape: -0.1, tab: 0.04, rx: -160, fx: 164,
}; // prettier-ignore
/** All his length behind the blow. */
const LAID: Partial<Keys<C>> = {
  hx: 62, hy: -196, hips: 0.2, torso: 1.22, head: 0.5, sa: 3.42, ea: 1.74, far: 2.5, farF: 2.9, cape: 1.95, tab: 0.7, rx: -164, fx: 196,
}; // prettier-ignore
/** Over the hounds he sends: up on his toes, pointing. */
const CALLED: Partial<Keys<C>> = { hx: 22, hy: -252, torso: 0.72, head: 0.06, sa: 2.5, ea: 0.5, far: -0.3, farF: -0.42, cape: 0.8, tab: 0.4, rx: -128, fx: 160 };
const FLUNG: Partial<Keys<C>> = { hy: -250, torso: 0.3, head: 0.1, sa: -0.3, ea: -0.5, far: -0.5, farF: -0.6, cape: -0.35, tab: -0.1, rx: -88, ry: -46, fx: 104, fy: -74 };
const BEATEN: Partial<Keys<C>> = { hx: -6, hy: -178, hips: 0.16, torso: 1.02, head: 0.62, sa: -2.3, ea: -4.1, far: 1.3, farF: 1.1, cape: 1.95, tab: 0.8, rx: -176, fx: 158 };
/** What hangs from him follows late (s). */
const LAG: Partial<Keys<C>> = { cape: 0.07, tab: 0.06, head: 0.02, ea: 0.025, farF: 0.03 };

/** The whip: which way it leaves his fist, how far it has turned by its end, how long it is. */
type L = 'way' | 'curl' | 'long';
const COILED: Keys<L> = { way: 1.72, curl: 1.45, long: 500 };
/** Seconds a blow takes to run down it, and its joints. */
const RUN = 0.1,
  PARTS = 40;

/** A blow `s` seconds in, of `wind` seconds' warning: his body, and the whip where the blow has reached it. */
function blow(kind: string, s: number, wind: number): Keys<C> {
  const back: Partial<Keys<C>> = { sa: REST.sa + ROUND, ea: REST.ea + ROUND },
    hit = wind - RUN + 0.03;
  const row: Beat<C>[] =
    kind === 'loose'
      ? [[wind * 0.45, { ...DRAWN, hy: -222, far: 0.3 }], [hit - 0.12, { ...DRAWN, hy: -214, torso: -0.06, far: 0.4 }], [hit, CALLED, 'snap'], [wind + 0.35, CALLED], [wind + 1, back]]
      : [[wind * 0.42, DRAWN], [hit - 0.14, { ...DRAWN, hx: -38, hy: -226, torso: -0.1, sa: -0.16, ea: -0.14, fy: -22 }], [hit, LAID, 'snap'], [wind + 0.45, LAID], [wind + 1.05, back]];
  return playBeats<C>(REST, row, s, LAG);
}
function lash(kind: string, s: number, wind: number, reach: number): Keys<L> {
  const hit = wind - RUN;
  const row: Beat<L>[] =
    kind === 'loose'
      ? [[wind * 0.45, { way: 3.2, curl: -2.6, long: 440 }], [hit - 0.12, { way: 3.6, curl: -0.3 }], [hit, { way: ROUND - 0.35, curl: 0.5, long: 520 }, 'snap'], [wind + 0.2, { way: ROUND + 0.7, curl: 0.2, long: 520 }], [wind + 1, { way: COILED.way + ROUND }]]
      : [[wind * 0.42, { way: 3.25, curl: -3.7, long: 620 }], [hit - 0.15, { way: 3.5, curl: -0.5, long: 640 }], [hit, { way: ROUND + 0.85, curl: -0.85, long: reach }, 'snap'], [wind + 0.4, { way: ROUND + 0.9, curl: -0.85, long: reach }], [wind + 1.1, { way: COILED.way + ROUND }]];
  return playBeats<L>(COILED, row, s, {});
}

/** The whip's line from his fist (px off his feet): along the floor where it falls, no further than its barb
 *  short of the wall. */
function whipFrom([x, y]: P2, p: BodyIn, is: Doing): { line: P2[]; way: number } {
  const floor = (p.rise ?? 0) * REF - 8,
    wall = (p.ahead ?? 3.4) * REF - 110,
    a = is.swing ? p.attack! : null,
    [t, m] = idling(p, is);
  const long = a ? lash(a.kind, a.s, a.wind, wall * 1.35).long : COILED.long,
    d = long / PARTS,
    line: P2[] = [[x, Math.min(y, floor)]];
  let way = 0;
  for (let i = 1; i <= PARTS; i++) {
    const q = i / PARTS;
    const { way: w, curl } = a ? lash(a.kind, a.s - RUN * q, a.wind, wall) : COILED;
    // (it is never still: a slow wave along it, and now and then he flicks it)
    way = w + curl * q + (0.2 * Math.sin(t * 1.9 - q * 5.5) * q - 0.9 * dart(t - 0.35 * q, 4.3, 1.2, 0.8) * (1 - q)) * m + 0.5 * is.trail * q * m - 0.8 * is.air * q;
    // (on the floor it runs along it, whichever way it was going)
    const c = Math.cos(way),
      on = y >= floor - 1 && Math.sin(way) > 0;
    x = Math.min(wall, x + (on ? (1.25 * c) / (Math.abs(c) + 0.25) : c) * d);
    y = Math.min(floor, y + Math.sin(way) * d);
    line.push([x, y]);
  }
  // (its barb lifts off the floor to turn over)
  const low = clamp(1 - (floor - y) / 185),
    down = Math.sin(way);
  return { line, way: Math.atan2(down > 0 ? down * (1 - 2 * low) : down, Math.cos(way)) };
}

/** What he does between blows: he sways on his stilts, looks about in quick jerks like a bird, works the fingers of his
 *  open hand, and shifts his feet. */
function idle(k: Keys<C>, t: number, m: number, second: boolean) {
  const w = (hz: number, at: number) => Math.sin(t * hz + at) * m;
  k.hx += 12 * w(1.1, 0);
  k.hy += 5 * w(2.2, 0.4);
  k.hips += 0.04 * w(1.1, 0.7);
  k.torso += 0.07 * w(1.1, -0.5) + 0.02 * w(2.2, 1);
  k.head += 0.44 * ticks(t, 0.85) * Math.max(0.4, m);
  const beckon = dart(t, 5.1, 3.2, 1.3) * m;
  k.far += 0.12 * w(1.4, 1) - 0.55 * beckon;
  k.farF += 0.2 * w(1.4, 0.2) - 1.1 * beckon + 0.16 * beckon * Math.sin(t * 13);
  k.sa += 0.09 * w(1.3, 2);
  k.ea += 0.16 * w(1.3, 1.3) - 0.5 * dart(t, 4.3, 1.2, 0.6) * m;
  k.cape += 0.12 * w(1.7, 0) + 0.05 * w(4.1, 1);
  k.tab += 0.07 * w(1.5, 2);
  const front = dart(t, 6.2, 2.4, 0.6) * m,
    rear = dart(t, 6.2, 5.4, 0.6) * m;
  k.fy -= 46 * front;
  k.ry -= 42 * rear;
  k.hx += 14 * (rear - front);
  if (second && Math.sin(t * 23) > 0.86) (k.torso += 0.03 * m), (k.head += 0.1 * m);
}

/** Every limb of him, off his feet (px of the art, y down, facing +x). */
export function kennelPose(p: BodyIn): Record<Limb, Placed> {
  const is = doing(p),
    { walks, go, trail } = is;
  const k = is.swing ? blow(p.attack!.kind, p.attack!.s, p.attack!.wind) : { ...REST };
  toward(toward(k, FLUNG, is.air), BEATEN, is.down);
  const { rx: r0, ry: r1, fx: f0, fy: f1 } = k;
  idle(k, ...idling(p, is), !!p.second);
  k.rx = mix(k.rx, r0, walks);
  k.ry = mix(k.ry, r1, walks);
  k.fx = mix(k.fx, f0, walks);
  k.fy = mix(k.fy, f1, walks);
  // ---- his walk: long stiff strides, high off the floor ----
  const step = 66,
    ph = ((p.walk?.d ?? 0) * REF) / (4 * step);
  if (go > 0) {
    const [rx, ry] = footfall(ph, step, 56),
      [fx, fy] = footfall(ph + 0.5, step, 56);
    k.rx += (rx + 24) * go;
    k.ry += ry * go;
    k.fx += (fx - 24) * go;
    k.fy += fy * go;
    const roll = Math.sin(ph * Math.PI * 2) * go,
      fall = Math.cos(ph * Math.PI * 4) * go;
    k.hy += 9 * fall;
    k.hips += 0.06 * roll;
    k.torso += 0.07 * roll + 0.03 * fall;
    k.head -= 0.06 * roll;
    k.sa += 0.24 * roll;
    k.ea += 0.2 * roll;
    k.far -= 0.3 * roll;
    k.farF -= 0.36 * roll;
    k.tab -= 0.16 * roll;
  }
  k.torso += 0.1 * trail;
  k.cape += 0.55 * trail;
  k.tab += 0.24 * trail;
  // ---- a blow on him: his head snaps back, then his chest, then his arms fly ----
  const hit = jolt(p);
  if (hit) {
    k.hx -= 20 * hit(0);
    k.hy += 12 * hit(0.03);
    k.torso -= 0.3 * hit(0);
    k.head -= 0.6 * hit(0.01);
    k.sa += 0.5 * hit(0.03);
    k.ea += 0.8 * hit(0.05);
    k.far -= 0.6 * hit(0.03);
    k.farF -= 0.9 * hit(0.05);
    k.cape -= 0.4 * hit(0.06);
    k.tab -= 0.4 * hit(0.05);
  }
  const q = landing(p);
  if (q) {
    k.hy += 60 * q;
    k.torso += 0.28 * q;
    k.head += 0.3 * q;
    k.cape -= 0.5 * q;
  }
  k.fy = Math.min(0, k.fy);
  k.ry = Math.min(0, k.ry);
  const out = hang(k);
  hound(out, p, is, { head: [102, -84], jaw: [106, -74], at: -236 }, (p.rise ?? 0) * REF);
  hangOn<Limb>(out, { dogTail: ['dog', -22, -16], dogPaw: ['dog', 58, -42] }, {
    dogTail: out.dog.a + 0.16 * Math.sin(p.t * 5) * is.m,
    dogPaw: out.dog.a + 0.12 * Math.sin(p.t * 2.7) * is.m + 0.5 * is.walks * Math.sin((p.walk?.d ?? 0) * 9.7) + 0.4 * ease(is.down),
  });
  out.whip = out.whipTip = { ...out.foreA };
  if (p.dying >= 0) apart(KENNELMASTER, out, GOES, p.dying);
  // (the whip hangs from his fist even as the arm falls)
  const fist = pointOf(out.foreA, ...FIST),
    { line, way } = whipFrom(fist, p, is),
    [x, y] = line[PARTS];
  out.whip = { x: line[0][0], y: line[0][1], a: 0, rope: line };
  out.whipTip = { x, y, a: way - BARB };
  return out;
}

/** Hang him together: hips, chest, head and cloth; his legs down to his feet; his arms. */
function hang(k: Keys<C>): Record<Limb, Placed> {
  const out = { hips: { x: k.hx, y: k.hy - k.up, a: k.hips } } as unknown as Record<Limb, Placed>;
  hangOn(out, HANG, {
    torso: k.torso, head: k.head, tabard: k.tab - 0.2, tails: k.hips + 0.6 * (k.tab - 0.2), capeF: k.cape, capeR: 0.4 * k.torso + 0.3 * k.cape - 0.2,
    sleeveB: k.far, foreB: k.farF, upperA: k.sa, foreA: k.ea, pad: k.torso + 0.12 * Math.sin(k.sa),
  }); // prettier-ignore
  // (his cape gathers up rather than go through the floor)
  const hem = Math.sin(CAPE[1] + out.capeF.a) * CAPE[0];
  out.capeF.long = [hem > 0 ? Math.min(1, Math.max(0.3, (-k.up - out.capeF.y) / hem)) : 1, CAPE[1]];
  for (const q of ['F', 'R'] as const) {
    const lift = q === 'F' ? k.fy : k.ry,
      ankle: P2 = [q === 'F' ? k.fx : k.rx, lift - k.up - ANKLE];
    const turned = reach(out, `thigh${q}`, `shin${q}`, ankle, LEG[q], q === 'F' ? 1 : -1);
    // (flat on the floor; it tips as he lifts it)
    out[`foot${q}`] = { x: ankle[0], y: ankle[1], a: turned * 0.4 * ease(-(lift - k.up) / 50) };
  }
  return out;
}

/** How he comes apart: his arms fly, his head drops, his stilts fall outward. */
const GOES: Goes<Limb> = {
  foreA: [0, -220, -420, -6], upperA: [0.12, -190, -220, -5], pad: [0.1, -150, -420, 7], whip: [9, 0, 0, 0], whipTip: [9, 0, 0, 0],
  foreB: [0.06, 280, -320, 7], sleeveB: [0.16, 240, -160, 3], head: [0.2, 40, -420, 6], capeF: [0.3, 200, -160, 1.4], capeR: [0.34, -170, -120, -1.6],
  torso: [0.46, 70, -120, 1.6, 0.4], tabard: [0.5, 90, -80, 1.2, 1.2], tails: [0.52, -50, -40, 0.8], hips: [0.6, -20, 0, -0.5],
  thighF: [0.68, 130, -40, 2], thighR: [0.68, -130, -40, -2], shinF: [0.72, 90, 0, 1.2, 0.9], shinR: [0.72, -90, 0, -1.2, -0.9], footF: [0.8, 20, 0, 0], footR: [0.8, -20, 0, 0],
  dog: [0.55, -150, -200, -1.4, -0.4], dogTail: [0.6, -170, -220, -4], dogHead: [0.6, -60, -320, -5], dogJaw: [0.6, 40, -260, 6], dogPaw: [0.6, 100, -240, 5],
}; // prettier-ignore

/** Points on him that others need, off his feet: the middle of his chest plate, his fist, and the whip's barb. */
export const kennelPoints = (at: Record<Limb, Placed>) => ({
  chest: pointOf(at.torso, -46, -70),
  fist: pointOf(at.foreA, ...FIST),
  barb: pointOf(at.whipTip, 60, 36),
});
