// RIPCORD v6: the War Temple's fate, staged. There is one War Temple: its fight (the Temple district's boss stages)
// ends when the ride's ending is decided (sim/stakes.ts `ending`, `endedAt`; sim/boss.ts `fate`), and the same giant
// then plays that fate on the road in front of the hero while the sky takes its own light:
// - fallen: it splits and comes down (its death, gibs and the bursting heart), and the dawn breaks bright and warm;
// - crippled: it turns and limps off ahead on its cracked legs under a dim, grey dawn;
// - whole: it turns its back and strides off unbowed under a dark sky.
// Nothing here is a title card or a wipe: the light ramps in over seconds. The dawn holds for the rest of the ride; the
// dark of the other two thins over the cool-down, so the rider never spins down in the gloom.
// It also dresses the fight: the giant visibly carries the layers the ride failed to strip (its damage state follows
// the stakes' temple, not only combat's armour). Pure math is exported for tests; drawing is Canvas 2D only.
import { rgba } from '../paint/kit';
import { templeStateOf } from '../rig/temple';

type G = CanvasRenderingContext2D;
export type Ending = 'fallen' | 'crippled' | 'whole';
/** What the staging reads from the snapshot (`State` satisfies it structurally). */
type FinaleState = {
  t: number;
  stakes?: { ending?: Ending | null; endedAt?: number | null; temple?: { layers: number; max: number; stripped: readonly string[] } } | null;
  boss?: { id?: string; fate?: Ending } | null;
};

/** The fate plays this long after the ending is decided: the finale gate's own beat ("STRIPPED ITS HEART" / "TEMPLE
 *  KEEPS ITS HEART") reads first. */
export const FINALE_DELAY = 1.2;
/** Seconds each fate plays on the road: the fall (its death art runs 2.6 s, then dust), the limp and the stride off. */
export const FINALE_S: Record<Ending, number> = { fallen: 4.2, crippled: 8, whole: 7 };
/** Seconds the sky takes to come into its fate's light (a slow grade, never a flash). */
const FINALE_RAMP_S = 3.5;
/** How fast it leaves (world u/s on top of keeping pace with the hero): a limp, a stride. */
const FINALE_PACE: Record<Ending, number> = { fallen: 0, crippled: 1.3, whole: 3.2 };

/** The decided fate and seconds into its beat (negative while the finale gate's beat reads), or null. */
export function finaleOf(s: FinaleState, t = s.t): { ending: Ending; e: number } | null {
  const k = s.stakes;
  if (!k?.ending || k.endedAt == null) return null;
  return { ending: k.ending, e: t - k.endedAt - FINALE_DELAY };
}

/** The War Temple stays on the road after its fight while its fate plays (the sim keeps its view: `boss.fate`). */
export function finaleHolds(s: FinaleState, t = s.t): boolean {
  const f = finaleOf(s, t);
  return !!f && s.boss?.id === 'archbishop' && !!s.boss.fate && f.e < FINALE_S[f.ending];
}

/** World units it has pulled ahead of where it would stand, `e` seconds into its beat: it eases into the limp or the
 *  stride, so the walk-off starts from a standstill. */
export function finaleDrift(ending: Ending, e: number): number {
  if (e <= 0) return 0;
  const v = FINALE_PACE[ending],
    ease = 0.8;
  return e < ease ? (v * e * e) / (2 * ease) : v * (e - ease / 2);
}

/** The pose fields of the fate `e` seconds in (foeBoss's BossPose: `dying` and `fled` in seconds, -1 = not; `leave`
 *  picks the rig's limp or stride off). Before the beat it stands beaten and still, facing the hero; leaving, it turns
 *  its back on him. */
export function finalePose(
  ending: Ending,
  e: number,
): { dying: number; fled: number; facing: 1 | -1; leave: 'limp' | 'strideOff' | undefined; attack?: undefined } {
  if (e < 0) return { dying: -1, fled: -1, facing: -1, leave: undefined, attack: undefined };
  if (ending === 'fallen') return { dying: e, fled: -1, facing: -1, leave: undefined, attack: undefined };
  return { dying: -1, fled: e, facing: 1, leave: ending === 'crippled' ? 'limp' : 'strideOff', attack: undefined };
}

/** The damage look the War Temple fights in, from the stakes alone on a ride with blinds (combat's armour only adds
 *  plate cracks and its knees the kneel): at least what the stripped layers show (templeStateOf: whole 1, cracking 2–3,
 *  kneeling 4 once the crippled share is stripped, heart bared 5 with only the heart left), and its heart bares as
 *  the fight's own toll (the heart blind) fills. Returned as pose overrides for its templeState (armour,
 *  slump, heart): without this combat bares its heart in every chase, even on a Temple that kept every layer. */
export function templeLook(
  stakes: { temple?: { max: number; stripped: readonly string[] }; blind?: { layer?: string; dealt: number; toll: number } | null } | null | undefined,
  pose: { armor: number; slump: number; heart?: number },
) {
  const temple = stakes?.temple;
  if (!temple || temple.max <= 0) return pose;
  const st = templeStateOf(temple.stripped.length, temple.max);
  const want = st >= 5 ? { armor: 0.1, slump: 0.5, heart: 0.95 } : st === 4 ? { armor: 0.3, slump: 0.6, heart: 0 } : st === 3 ? { armor: 0.3, slump: 0, heart: 0 } : st === 2 ? { armor: 0.6, slump: 0, heart: 0 } : { armor: 1, slump: 0, heart: 0 };
  const b = stakes?.blind;
  const fight = b && b.layer === 'heart' && b.toll > 0 ? Math.min(1, b.dealt / b.toll) : 0;
  return { ...pose, armor: Math.min(pose.armor, want.armor), slump: Math.max(pose.slump, want.slump), heart: Math.max(want.heart, fight >= 0.9 ? 0.95 : fight * 0.5) };
}

/** The share of each fate's light left at the end, and the seconds over which it thins to that. */
const FINALE_LEFT: Record<Ending, number> = { fallen: 1, crippled: 0.25, whole: 0.35 };
const FINALE_THIN: readonly [number, number] = [14, 60];

/** 0..1: how far into its fate's light the world is: in over seconds, then a dark one thins out (FINALE_LEFT). */
export function finaleLight(ending: Ending | null | undefined, e: number): number {
  if (!ending || e <= 0) return 0;
  // reduced motion: the same light, eased in over the same seconds (a grade is not motion, but no step either)
  const ease = (x: number) => x * x * (3 - 2 * x);
  const out = ease(Math.min(1, Math.max(0, (e - FINALE_THIN[0]) / (FINALE_THIN[1] - FINALE_THIN[0]))));
  return ease(Math.min(1, e / FINALE_RAMP_S)) * (1 - (1 - FINALE_LEFT[ending]) * out);
}

/** Per fate: the sky's light (`under`: the full-res backdrop under the stage) and a lighter wash over the whole world.
 *  `screen` lifts toward a colour (dawn), `multiply` dims through one (dusk, the dark city). */
type Wash = { op: GlobalCompositeOperation; top: string; low: string; a: number };
const FINALE_SKY: Record<Ending, { sky: Wash[]; world: Wash[]; sun?: { c: string; a: number; r: number } }> = {
  // a bright, warm dawn: lavender above, rose and gold at the horizon, a sun swelling where it went down. Mostly a
  // light over the city's own colours (one heavy gold screen turned every sign and roof the same khaki)
  fallen: {
    sky: [
      { op: 'soft-light', top: '#9aa0f0', low: '#ffc478', a: 0.7 },
      { op: 'screen', top: '#2a2648', low: '#b85a48', a: 0.4 },
    ],
    world: [{ op: 'screen', top: '#000000', low: '#4a2a1a', a: 0.22 }],
    sun: { c: '255,206,130', a: 0.55, r: 0.34 },
  },
  // a dim dawn: grey, low, a thin warm line on the horizon
  crippled: {
    sky: [
      { op: 'multiply', top: '#6a6474', low: '#9a8a88', a: 0.85 },
      { op: 'screen', top: '#000000', low: '#7a4a30', a: 0.4 },
    ],
    world: [{ op: 'multiply', top: '#a8a2b4', low: '#c0b4ac', a: 0.45 }],
  },
  // the night holds: blue down to the roofs
  whole: {
    sky: [{ op: 'multiply', top: '#141428', low: '#2a2440', a: 0.92 }],
    world: [{ op: 'multiply', top: '#3a3a5c', low: '#5a4a64', a: 0.55 }],
  },
};

function wash(g: G, w: Wash, x: number, y: number, W: number, H: number, k: number, horizon?: number) {
  if (k * w.a <= 0.005) return;
  g.save();
  g.globalCompositeOperation = w.op;
  g.globalAlpha = Math.min(1, w.a * k);
  const gr = g.createLinearGradient(0, y, 0, y + H);
  gr.addColorStop(0, w.top);
  if (horizon !== undefined) gr.addColorStop(horizon, w.low);
  gr.addColorStop(1, horizon === undefined ? w.low : rgba(w.low, 0.6));
  g.fillStyle = gr;
  g.fillRect(x, y, W, H);
  g.restore();
}

/** The fate's sky over the backdrop (the painter's `under` layer, before the stage blits over it). `W`×`H` is the
 *  play area in that context's units, `horizon` the y the dawn sits on, `sunX` where the giant stood, `deep` how far
 *  down the light goes (the whole surface: the HUD floats over its foot). */
export function drawFinaleSky(g: G, ending: Ending, k: number, W: number, H: number, horizon: number, sunX = W * 0.72, deep = H) {
  if (k <= 0.005) return;
  const look = FINALE_SKY[ending];
  // one gradient down the whole backdrop: top colour to the horizon's, then the far city below it takes the same light
  // fading to 60 % (no step at the horizon)
  const h = Math.min(0.98, Math.max(0.02, horizon / Math.max(1, deep)));
  for (const w of look.sky) wash(g, w, 0, 0, W, deep, k, h);
  if (look.sun) {
    const r = Math.max(8, H * look.sun.r);
    g.save();
    g.globalCompositeOperation = 'screen';
    const gr = g.createRadialGradient(sunX, horizon, 0, sunX, horizon, r);
    gr.addColorStop(0, `rgba(${look.sun.c},${(look.sun.a * k).toFixed(3)})`);
    gr.addColorStop(1, `rgba(${look.sun.c},0)`);
    g.fillStyle = gr;
    g.fillRect(sunX - r, horizon - r, r * 2, r * 2);
    g.restore();
  }
}

/** A lighter wash of the fate's light over the whole world (level, actors), so the road shares the sky's light. */
export function drawFinaleWorld(g: G, ending: Ending, k: number, x: number, y: number, W: number, H: number) {
  for (const w of FINALE_SKY[ending].world) wash(g, w, x, y, W, H, k);
}
