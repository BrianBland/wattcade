import type { State } from '../sim/game';
import type { Soul } from '../sim/types';
import type { V8View } from '../sim/v8';
import { ivory, gold, red } from './art';
import { artOf, inked, mint, skull, unitsOf, type Band } from './hudKit';
import type { Rect } from './layout';
import type { Win } from './reels';
import { HAZARD, IRON, STEEL, mix, plate, px } from './reelsArt';
import { colorOf } from './sigils';
import { createStrainWatch, type Race, type Seal, type StrainTag, type pedalOf } from './v8View';

// v8 (ripcord.v8): the pixel art of ride and roll. A seal on every reel (keystone: on suit, chevrons: hot, a dead
// quarter bar: cold), the strain tag, the race bar, an arena's plates, the L plate and the embers that charge the Rite.
// What each read says is decided in v8View.ts and leanHud.ts lays it out; this file only draws it.

type G = CanvasRenderingContext2D;
/** Strain's one colour, on the chevrons, the tag and the L plate: no soul, button or toll wears it. */
export const HEAT = '#ff6a1f';

const watch = createStrainWatch();
/** When the load last eased or slipped (renderer state, for the tag's flash). */
const beat = { easeAt: -9, slipAt: -9 };
export function trackStrain(v: V8View | null, t: number) {
  if (t < beat.easeAt || t < beat.slipAt) beat.easeAt = beat.slipAt = -9;
  const b = watch(v, t);
  if (b?.kind === 'ease') beat.easeAt = t;
  if (b?.kind === 'slip') beat.slipAt = t;
  return beat;
}

/* ------------------------------------------------------------------ art: the reel seals */

const CHEVRON = ['....#....', '...###...', '..#####..', '.###.###.', '###...###', '##.....##'];
function chevron(g: G, x: number, y: number, c: string) {
  CHEVRON.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === '#') px(g, x + i, y + j, 1, 1, c);
  });
}
/** A window's bezel under a seal: [outer, inner, highlight], or null to keep the brass. */
export function sealRim(s: Seal): [string, string, string] {
  if (s.kind === 'aligned') {
    const c = colorOf(s.suit);
    return [mix(c, IRON[0], 0.45), c, mix(c, ivory, 0.55)];
  }
  if (s.kind === 'hot') return s.live ? [mix(HEAT, IRON[0], 0.4), HEAT, '#ffc08a'] : [mix(HEAT, IRON[0], 0.75), mix(HEAT, IRON[0], 0.55), mix(HEAT, IRON[0], 0.4)];
  if (s.kind === 'cold') return [IRON[1], IRON[3], IRON[4]];
  return [STEEL[1], STEEL[3], ivory];
}
/** The seal's tab hanging from the top of a window (art px), and the investment pips in its bottom-right corner. */
export function drawSeal(g: G, w: Win, s: Seal, t: number, motion: number) {
  const cx = Math.round(w.x + w.w / 2);
  if (s.kind === 'aligned') {
    // A keystone in the Demand's colour: this reel carries the arch.
    const c = colorOf(s.suit);
    for (let j = 0; j < 9; j++) {
      const half = 9 - Math.floor(j / 2);
      px(g, cx - half - 1, w.y + j, 2 * half + 3, 1, IRON[0]);
      px(g, cx - half, w.y + j, 2 * half + 1, 1, j === 0 ? mix(c, ivory, 0.6) : j > 6 ? mix(c, IRON[0], 0.35) : c);
    }
    px(g, cx - 4, w.y + 9, 9, 1, IRON[0]);
    px(g, cx - 1, w.y + 2, 3, 4, mix(c, IRON[0], 0.55));
    px(g, cx, w.y + 2, 1, 4, IRON[0]);
  } else {
    const wide = 27,
      x = cx - 13;
    px(g, x - 1, w.y, wide + 2, 11, IRON[0]);
    px(g, x, w.y, wide, 10, s.kind === 'hot' ? (s.live ? '#3a1206' : '#1d0f0a') : IRON[1]);
    if (s.kind === 'hot') {
      // Chevrons are the load: each one is a notch. They burn while it is ridden, and only outline until it is on.
      const lit = s.live ? mix(HEAT, ivory, motion && s.held > 0.5 ? 0.25 + 0.2 * Math.sin(t * 7) : 0.1) : mix(HEAT, IRON[1], 0.45);
      if (s.n >= 2) {
        chevron(g, cx - 10, w.y + 2, lit);
        chevron(g, cx + 2, w.y + 2, lit);
      } else chevron(g, cx - 4, w.y + 2, lit);
    } else
      for (let k = 0; k < 4; k++) {
        // Cold: a dead bar, a quarter of the power per cell. A Rainbow fills it.
        const on = k < s.quarters;
        px(g, x + 2 + k * 6, w.y + 2, 5, 6, on ? (s.kind === 'even' ? ivory : STEEL[2]) : IRON[0]);
        if (on) px(g, x + 2 + k * 6, w.y + 2, 5, 1, s.kind === 'even' ? '#ffffff' : STEEL[3]);
      }
  }
  for (let k = 0; k < s.pips; k++) {
    const x = w.x + w.w - 6 - k * 5,
      y = w.y + w.h - 6;
    px(g, x - 1, y - 1, 5, 5, IRON[0]);
    px(g, x, y, 3, 3, gold);
    px(g, x, y, 2, 1, '#fff2b0');
  }
}

/* ------------------------------------------------------------------ art: the top bar */

/** The strain tag's plate: the ask fills it as the ramp climbs; its foot shows how much of the load is being ridden. */
export function strainArt(p: G, r: Win, tag: StrainTag, t: number, motion: number) {
  const eased = t - beat.easeAt < 0.45,
    slipped = t - beat.slipAt < 0.9;
  const blink = motion ? Math.floor(t * 6) % 2 === 0 : true;
  const rim = eased ? mint : slipped || (tag.state === 'under' && blink) ? red : tag.state === 'slack' ? STEEL[1] : HEAT;
  px(p, r.x - 1, r.y - 1, r.w + 2, r.h + 2, IRON[0]);
  px(p, r.x, r.y, r.w, r.h, rim);
  px(p, r.x + 1, r.y + 1, r.w - 2, r.h - 2, eased ? '#1d4a3a' : slipped ? '#4a0c18' : IRON[1]);
  if (tag.fill > 0) {
    const w = Math.round((r.w - 2) * tag.fill);
    px(p, r.x + 1, r.y + 1, w, r.h - 2, '#7a2c0a');
    px(p, r.x + 1, r.y + 1, w, 1, HEAT);
    if (tag.state === 'ramp') px(p, r.x + w, r.y + 1, 1, r.h - 2, '#ffb27a');
    // Ridden: mint along the foot. Letting it go: the foot drains red toward the slip.
    const foot = tag.state === 'under' ? 1 - tag.slip : tag.held;
    px(p, r.x + 1, r.y + r.h - 3, r.w - 2, 2, IRON[0]);
    px(p, r.x + 1, r.y + r.h - 3, Math.round((r.w - 2) * foot), 2, tag.state === 'under' ? red : mint);
  }
}

/** The race bar (art px). Road: distance filled to a skull, a notch for par, the gate at the end. Arena: the room. */
export function raceArt(p: G, r: Win, race: Race, t: number, motion: number) {
  px(p, r.x - 1, r.y - 1, r.w + 2, r.h + 2, IRON[0]);
  px(p, r.x, r.y, r.w, r.h, '#10151d');
  const mid = r.y + Math.floor((r.h - 4) / 2);
  if (!race.arena) {
    const c = race.good ? mint : HAZARD;
    const end = r.w - 3,
      w = Math.round(end * race.k),
      par = r.x + Math.round(end * race.par);
    px(p, r.x, r.y, w, r.h, mix(c, IRON[0], 0.35));
    px(p, r.x, r.y, w, 1, c);
    // Par: where an even pace would be. The skull ahead of it is time won.
    px(p, par - 1, r.y - 1, 3, r.h + 2, IRON[0]);
    px(p, par, r.y - 1, 1, r.h + 2, ivory);
    px(p, r.x + end, r.y - 1, 3, r.h + 2, race.k >= 1 ? mint : HAZARD);
    for (let y = 0; y < r.h; y += 3) px(p, r.x + end, r.y + y, 3, 1, IRON[0]);
    if (race.k < 1) skull(p, Math.max(r.x, Math.min(r.x + end - 5, r.x + w - 3)), mid, red);
    return;
  }
  // The room: both walls, the one he is driven at lit in the plate's suit, the hero's skull and the boss's horns.
  const c = colorOf(race.suit);
  const at = (k: number) => r.x + 3 + Math.round((r.w - 13) * Math.max(0, Math.min(1, k)));
  const hx = at(race.hero),
    bx = at(race.boss);
  px(p, Math.min(hx, bx) + 3, mid + 2, Math.abs(bx - hx), 1, mix(c, IRON[0], 0.4));
  px(p, r.x, r.y - 1, 2, r.h + 2, race.dir < 0 ? c : STEEL[1]);
  px(p, r.x + r.w - 2, r.y - 1, 2, r.h + 2, race.dir > 0 ? c : STEEL[1]);
  if (race.good !== null && motion && Math.floor(t * 4) % 2) px(p, race.dir < 0 ? r.x + 2 : r.x + r.w - 3, r.y, 1, r.h, c);
  px(p, bx, mid, 7, 4, c);
  px(p, bx, mid - 1, 2, 1, c);
  px(p, bx + 5, mid - 1, 2, 1, c);
  px(p, bx + 1, mid + 1, 2, 1, IRON[0]);
  px(p, bx + 4, mid + 1, 2, 1, IRON[0]);
  skull(p, hx, mid, red);
}
/** The plates of an arena as studs where the gap number sits when there is nothing to race. */
export function platesArt(p: G, r: Win, race: Race) {
  const n = race.plates.length,
    w = 7,
    gap = 1,
    x0 = r.x + Math.floor((r.w - (n * (w + gap) - gap)) / 2),
    y = r.y + Math.floor(r.h / 2) - 5;
  race.plates.forEach((pl, k) => {
    const x = x0 + k * (w + gap),
      c = colorOf(pl.suit);
    if (pl.state === 'broken') {
      // Snapped in two, the halves knocked apart.
      px(p, x, y, w - 1, 4, mix(c, IRON[1], 0.55));
      px(p, x + 1, y + 6, w - 1, 4, mix(c, IRON[1], 0.55));
      px(p, x, y, w - 1, 1, mint);
      return;
    }
    px(p, x, y, w, 10, pl.state === 'pending' ? mix(c, IRON[0], 0.5) : IRON[3]);
    px(p, x + 1, y + 1, w - 2, 8, pl.state === 'pending' ? c : IRON[1]);
    if (pl.state === 'missed') px(p, x, y + 4, w, 2, red);
  });
}

/* ------------------------------------------------------------------ art: the deck */

type Pedal = NonNullable<ReturnType<typeof pedalOf>>;
/** The L plate (art px): heat-rimmed while there is a load to drop, steel while it re-arms. */
export function pedalArt(p: G, r: Win, pedal: Pedal) {
  const c = pedal.word === 'Arm' ? STEEL[3] : HEAT;
  plate(p, r.x, r.y, r.w, r.h, pedal.word === 'Ease' ? '#2a1008' : IRON[2], c, mix(c, IRON[0], 0.6));
  keyArt(p, r.x + 3, r.y + 3, c);
}
/** A paddle's key cap, `KEY` art px square; its letter goes on crisp (keyText). */
const KEY = 11;
export function keyArt(p: G, x: number, y: number, c: string) {
  px(p, x, y, KEY, KEY, IRON[0]);
  px(p, x + 1, y + 1, KEY - 2, KEY - 2, c);
  px(p, x + 1, y + 1, KEY - 2, 1, mix(c, ivory, 0.5));
}
export function keyText(g: G, b: Band, x: number, y: number, letter: 'L' | 'R') {
  const c = unitsOf(b, x + KEY / 2, y + KEY / 2);
  inked(g, letter, c.x, c.y + 1, 17, IRON[0], 20, 'center', 0);
}
export function pedalText(g: G, b: Band, r: Rect, pedal: Pedal) {
  const a = artOf(b, r),
    at = unitsOf(b, a.x + 3 + KEY + 2, a.y + 3 + KEY / 2);
  keyText(g, b, a.x + 3, a.y + 3, 'L');
  inked(g, pedal.word, at.x, at.y + 1, 17, ivory, r.x + r.w - 5 - at.x, 'left');
  if (pedal.watts) inked(g, pedal.watts, r.x + r.w / 2, r.y + r.h * 0.72, 18, pedal.word === 'Ease' ? HEAT : mint, r.w - 8);
}

/** Work above the plan flows into the medallion: embers close on it, only while a load is being ridden. */
export function riteSparks(p: G, md: Win, v: V8View, t: number, motion: number) {
  const held = v.sockets.reduce((m, k) => Math.max(m, k.held), 0);
  if (!motion || held <= 0.05 || v.strain.applied <= 0 || v.rite >= 1) return;
  const cx = md.x + md.w / 2,
    cy = md.y + md.h / 2,
    R = Math.min(md.w, md.h) / 2;
  for (let k = 0; k < 7; k++) {
    const u = (t * 0.9 + k * 0.381) % 1,
      a = k * 2.4 + Math.floor(t * 0.9 + k * 0.381) * 1.7;
    const d = R * (1.05 - 0.6 * u);
    p.globalAlpha = held * Math.min(1, u * 4) * (1 - u * 0.3);
    px(p, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2, 2, u > 0.6 ? '#ffd0a0' : HEAT);
  }
  p.globalAlpha = 1;
}
