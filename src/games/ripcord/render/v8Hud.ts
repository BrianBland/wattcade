import type { State } from '../sim/game';
import type { Soul } from '../sim/types';
import type { V8View } from '../sim/v8';
import { ivory, gold, red } from './art';
import { artOf, dim, inked, mint, skull, textW, unitAfter, unitsOf, type Band } from './hudKit';
import type { V8Rects } from './layout';
import type { Win } from './reels';
import { HAZARD, IRON, STEEL, drawRune, mix, plate, px } from './reelsArt';
import { colorOf, drawSigil } from './sigils';
import { createStrainWatch, strainTagOf, wattsOf, type Race, type Seal, type StrainTag, type handLine, type pedalOf } from './v8View';

// v8 (ripcord.v8): what the HUD adds for ride and roll, inside the same two bands. The Demand's sigil and one watt
// number with its strain tag in the ask; a seal on every reel (keystone: on suit, chevrons: hot, a dead quarter bar:
// cold); the race to the gate as a gap in seconds; the L plate that eases or arms the load. What each read says is
// decided in v8View.ts; this file only draws it.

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
export function strainArt(p: G, b: Band, r8: V8Rects, tag: StrainTag, t: number, motion: number) {
  const r = artOf(b, r8.strain);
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
export function raceArt(p: G, b: Band, r8: V8Rects, race: Race, t: number, motion: number) {
  const r = artOf(b, r8.race);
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
export function platesArt(p: G, b: Band, r8: V8Rects, race: Race) {
  const r = artOf(b, r8.gap);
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

/** The ask, v8: the Demand's sigil, the verb, one watt number, the cadence band while there is room, the strain tag. */
export function drawAsk(g: G, s: State, v: V8View, r8: V8Rects, ask: { word: string; on: boolean }, cue: { low: number; high: number | null; minW: number; maxW: number }, easy: boolean) {
  const tag = strainTagOf(v);
  const box = tag ? r8.askTagged : r8.askBare;
  const cy = box.y + box.h / 2 - 1;
  const d = r8.demand;
  if (v.demand) drawSigil(g, v.demand, d.x + d.w / 2, d.y + d.h / 2, d.w, { tier: 'bold' });
  const watts = wattsOf(v, cue, easy),
    rpm = cue.low + (cue.high ? '–' + cue.high : '+') + ' rpm';
  const parts: [string, number, string][] = [
    // (on the plan but letting the load go: the word asks for the watts, the plaque's rim stays mint)
    [ask.on && tag?.state === 'under' ? 'Push' : ask.word, 26, ask.on && tag?.state !== 'under' ? mint : gold],
    [watts, 24, tag && tag.fill > 0 ? (tag.state === 'under' ? red : tag.held > 0.85 ? mint : HEAT) : ivory],
    [rpm, 18, ivory],
  ];
  const gap = 12;
  const widths = parts.map(([text, size]) => textW(g, text, size));
  // The cadence band gives way before anything else is squeezed past reading.
  const wide = widths.reduce((n, w) => n + w, 0) + 2 * gap;
  if (wide * 0.66 > box.w) {
    parts.pop();
    widths.pop();
  }
  const total = widths.reduce((n, w) => n + w, 0) + (parts.length - 1) * gap;
  const k = Math.min(1, box.w / total);
  let x = box.x + (box.w - total * k) / 2;
  parts.forEach(([text, size, c], i) => {
    inked(g, text, x, cy + (i === 2 ? 1 : 0), size, c, widths[i] * k, 'left');
    x += (widths[i] + gap) * k;
  });
  if (tag) {
    const slipped = s.t - beat.slipAt < 0.9;
    const c = r8.strain;
    inked(g, slipped ? 'Slipped' : tag.text, c.x + c.w / 2, c.y + c.h / 2 - (tag.fill > 0 ? 1 : 0), 20, tag.state === 'slack' ? STEEL[3] : ivory, c.w - 8);
  }
}

/** The race's words: the gap in seconds, large, then what it is for. `verb` overrides the road's (a set piece's). */
export function drawRace(g: G, r8: V8Rects, race: Race, verb: { text: string; count: string } | null) {
  const c = race.good === null ? HAZARD : race.good ? mint : HAZARD;
  const { gap, verb: vr } = r8;
  if (race.text) {
    const uw = race.unit ? textW(g, race.unit, 18) + 2 : 0,
      nw = Math.min(textW(g, race.text, 28), gap.w - uw);
    const x = gap.x + (gap.w - nw - uw) / 2,
      cy = gap.y + gap.h / 2 - 1;
    inked(g, race.text, x, cy, 28, c, nw, 'left');
    if (race.unit) unitAfter(g, race.unit, x + nw + 2, cy + 3, 18, c);
  }
  const text = race.arena || !verb ? race.verb : verb.text,
    count = race.arena || !verb ? race.count : verb.count;
  const y = vr.y + vr.h / 2;
  const cw = count ? textW(g, count, 18) : 0,
    vw = Math.min(textW(g, text, 18), vr.w - (cw ? cw + 8 : 0));
  inked(g, text, vr.x, y, 18, ivory, vw, 'left');
  if (count) inked(g, count, vr.x + vr.w, y, 18, race.arena ? colorOf(race.suit) : mint, cw, 'right');
}

/** The hand's second line: its power on this Demand (and under its load), or the heavy with its armour left. */
export function drawHandLine(g: G, line: ReturnType<typeof handLine>, x: number, y: number, room: number, size = 20) {
  inked(g, line.text, x, y, size, line.heavy === null ? ivory : HAZARD, room, 'left');
  if (!line.full) return;
  const w = textW(g, line.text, size) + 8;
  g.fillStyle = HEAT;
  g.beginPath();
  g.moveTo(x + w, y - 6);
  g.lineTo(x + w + 8, y);
  g.lineTo(x + w, y + 6);
  g.fill();
  inked(g, line.full, x + w + 15, y, size, HEAT, room - w - 15, 'left');
}
/** A planted heavy's armour (art px): a bar along the foot of the hand plate that empties cut by cut. */
export function heavyArt(p: G, hd: Win, k: number) {
  px(p, hd.x + 2, hd.y + hd.h - 5, hd.w - 4, 3, '#2a2208');
  px(p, hd.x + 2, hd.y + hd.h - 5, Math.round((hd.w - 4) * k), 3, HAZARD);
}

/** After the stage's clock: the suits the Demand turns to next, small. Returns the width used (design units). */
export function drawNext(g: G, suits: readonly Soul[], x: number, y: number): number {
  if (!suits.length) return 0;
  g.fillStyle = dim;
  g.beginPath();
  g.moveTo(x, y - 6);
  g.lineTo(x + 7, y);
  g.lineTo(x, y + 6);
  g.fill();
  suits.forEach((suit, k) => {
    g.globalAlpha = k ? 0.6 : 1;
    drawSigil(g, suit, x + 12 + NEXT_W / 2 + k * NEXT_W - (k ? 0 : 0), y, k ? 18 : 22, { tier: 'bold', crop: 'screen' });
  });
  g.globalAlpha = 1;
  return 12 + suits.length * NEXT_W;
}
export const NEXT_W = 24;

/* ------------------------------------------------------------------ art: the deck */

/** The L plate (art px): heat-rimmed while there is a load to drop, steel while it re-arms, dark until the next bell. */
export function pedalArt(p: G, r: Win, pedal: NonNullable<ReturnType<typeof pedalOf>>) {
  const c = !pedal.lit ? IRON[4] : pedal.word === 'Arm' ? STEEL[3] : HEAT;
  plate(p, r.x, r.y, r.w, r.h, pedal.lit && pedal.word === 'Ease' ? '#2a1008' : IRON[2], c, mix(c, IRON[0], 0.6));
  const k = keyOf(r);
  px(p, k.x, k.y, k.w, k.h, IRON[0]);
  px(p, k.x + 1, k.y + 1, k.w - 2, k.h - 2, c);
  px(p, k.x + 1, k.y + 1, k.w - 2, 1, mix(c, ivory, 0.5));
}
/** The paddle's key cap: top centre on a tall plate, top left on a slim one. */
const keyOf = (r: Win): Win => (r.h >= 40 ? { x: r.x + Math.floor(r.w / 2) - 6, y: r.y + 4, w: 13, h: 12 } : { x: r.x + 3, y: r.y + 3, w: 11, h: 11 });
export function pedalText(g: G, b: Band, r8: V8Rects, pedal: NonNullable<ReturnType<typeof pedalOf>>) {
  const r = r8.pedal,
    key = keyOf(artOf(b, r));
  const c = unitsOf(b, key.x + key.w / 2, key.y + key.h / 2);
  inked(g, 'L', c.x, c.y + 1, 17, pedal.lit ? IRON[0] : '#b8a8bc', 20, 'center', 0);
  const lit = pedal.lit ? ivory : dim;
  if (r.h >= 70) {
    inked(g, pedal.word, r.x + r.w / 2, r.y + r.h * 0.56, 20, lit, r.w - 8);
    if (pedal.watts) inked(g, pedal.watts, r.x + r.w / 2, r.y + r.h * 0.82, 18, pedal.word === 'Ease' ? HEAT : mint, r.w - 8);
  } else {
    const kx = unitsOf(b, key.x + key.w + 2, 0).x;
    inked(g, pedal.word, kx, c.y + 1, 17, lit, r.x + r.w - 5 - kx, 'left');
    if (pedal.watts) inked(g, pedal.watts, r.x + r.w / 2, r.y + r.h * 0.72, 18, pedal.word === 'Ease' ? HEAT : mint, r.w - 8);
  }
}

/** The bank with a wild in it: the next off-suit press lands the Demand, so its sigil leads the count. */
export function wildArt(p: G, r: Win, suit: Soul) {
  const c = colorOf(suit);
  px(p, r.x, r.y, r.w, 1, c);
  px(p, r.x, r.y + r.h - 1, r.w, 1, c);
  px(p, r.x, r.y, 1, r.h, c);
  px(p, r.x + r.w - 1, r.y, 1, r.h, c);
  const size = Math.min(16, r.h - 8);
  drawRune(p, suit, r.x + 3, r.y + Math.floor((r.h - size) / 2), size, { crop: 'screen' });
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
