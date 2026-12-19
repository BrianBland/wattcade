import type { State } from '../sim/game';
import type { BuildView, Card, CourseWindow, Objective, OfferKind, Pace, SnapshotV3Extra, Soul } from '../sim/types';
import * as build from '../sim/build';
import { cathedralCourse } from '../sim/course';
import { offerDirections, type Layout, type Rect } from './layout';
import type { CoachChip } from './coach';
import { drawBadge, modIcons } from './icons';
import { disc, rune, ink, ivory, gold, red, line, poly, colors } from './art';
import { drawJackpot, drawLinks, drawReel, handPunch, reelLook, setCaption } from './reels';

// RIPCORD's own HUD: a 56 u header (stage, ask, live watts), a 24 u effort strip with the next two
// minutes, and a slim deck (reroll bank, wild chip, socket diamond, hand, relics, Afterimage). The
// snapshot's wave-1 fields (SnapshotV3Extra) are read when present; today's fields fill in otherwise.

type G = CanvasRenderingContext2D;
type Extra = Partial<Omit<SnapshotV3Extra, 'stage' | 'capture'>>;
export type HudState = State & Extra;
const mint = '#87ffce',
  dim = '#8d7a93',
  night = '#100c1d',
  plum = '#24172f';
const AHEAD = 120;

/* ------------------------------------------------------------------ view model */

// Fields that wave-1 packages may rename or drop. Read through this loose shape so the HUD keeps
// compiling and drawing whichever side lands first.
type Loose = {
  draft?: { options: readonly string[]; until: number; rare: boolean } | null;
  mods?: readonly string[];
  wheel?: readonly Soul[];
  capture?: Soul | null;
  placing?: boolean;
  trial?: {
    soul: Soul;
    start: number;
    end: number;
    low: number;
    high: number | null;
    watts: number;
    progress: number;
    required: number;
    won: boolean;
  } | null;
  surgeKind?: string;
  prey?: Soul;
  seal?: Soul;
  qualified?: boolean;
  surge?: number;
  sealLeft?: number;
  warning?: string;
  countdown?: number;
  banner?: string;
  armor?: number;
  bossHp?: number;
  /** sim/boss.ts view: elites keep their own armor there. */
  boss?: { id: string; armor: number } | null;
  dead?: boolean;
  chain?: number;
  pending?: boolean;
};
type LooseCue = {
  kind: string;
  push?: boolean; // a surge segment (the cue's kind is the segment's pace)
  on: boolean;
  fix: string;
  rpm: number;
  low: number;
  high: number | null;
  minW: number;
  maxW: number;
  erg: boolean;
  nextRpm: number | null;
  seg?: { pace: Pace; label: string; surge?: string };
  road?: { left: number; next?: string };
};
export type OfferCard = Pick<Card, 'name' | 'short' | 'icon' | 'rarity'> & { family?: Soul };
export type OfferView = { kind: OfferKind; options: OfferCard[]; preselect: number; until: number; at?: number };
export type Banner = { text: string; color: string; fill?: number };

function strength(slots: readonly Soul[]) {
  const n = new Map<Soul, number>();
  for (const s of slots) n.set(s, (n.get(s) ?? 0) + 1);
  const c = [...n.values()].sort((a, b) => b - a);
  return c[0] === 4 ? 5 : c[0] === 3 ? 4 : c[0] === 1 ? 1 : c[1] === 2 ? 3 : 2;
}
/** Per socket: the chance one reroll (which never repeats the discard) makes a stronger hand. */
export function oddsFromWheel(slots: readonly Soul[], wheel: readonly Soul[]): number[] {
  const base = strength(slots);
  return slots.map((held, i) => {
    const pool = wheel.filter((v) => v !== held);
    if (!pool.length) return 0;
    let better = 0;
    for (const v of pool) {
      const next = slots.slice();
      next[i] = v;
      if (strength(next) > base) better++;
    }
    return better / pool.length;
  });
}
const mutationText = (mod: string) =>
  ((build as unknown as { mutations?: Record<string, string> }).mutations ?? {})[mod] ?? '';
const familyOf = (name: string): Soul | undefined =>
  /wolf|fang|pack|moon|kennel|litter/i.test(name)
    ? 'Wolf'
    : /blood|red|conductor/i.test(name)
      ? 'Blood'
      : /storm|thunder|dynamo|copper|supercell/i.test(name)
        ? 'Storm'
        : /bell|choir|sanctuary/i.test(name)
          ? 'Bell'
          : undefined;

/** The timeline the strip draws: the snapshot's own window, or today's fixed course. */
export const timelineOf = (s: Pick<HudState, 't' | 'timeline'>): CourseWindow =>
  s.timeline ?? cathedralCourse.window(s.t, AHEAD);

export function offerOf(s: HudState): OfferView | null {
  if (s.offer) return { ...s.offer, options: [...s.offer.options] };
  const d = (s as unknown as Loose).draft;
  if (!d) return null;
  return {
    kind: d.rare ? 'legendary' : 'mutation',
    options: d.options.map((name) => ({
      name,
      short: mutationText(name),
      icon: modIcons[name] ?? name,
      rarity: d.rare && name !== 'Black mass' ? 3 : 1,
      family: familyOf(name),
    })),
    preselect: d.rare ? 1 : 0,
    until: d.until,
  };
}

export function buildOf(s: HudState): BuildView {
  if (s.build) return s.build;
  const L = s as unknown as Loose;
  const cards = (L.mods ?? []).map((name) => ({
    id: name,
    name,
    short: mutationText(name),
    icon: modIcons[name] ?? name,
    rarity: 1 as const,
    family: familyOf(name),
    kind: 'mutation' as const,
  }));
  const teeth = { Wolf: 0, Blood: 0, Storm: 0, Bell: 0 };
  for (const v of L.wheel ?? []) teeth[v]++;
  return { cards, teeth, tithes: 0, odds: L.wheel ? oddsFromWheel(s.slots, L.wheel) : s.slots.map(() => 0) };
}

/** The objective card: the set piece's objective, else the Archbishop's state. */
export function objectiveOf(s: HudState): Objective | null {
  if (s.objective) return s.objective;
  const L = s as unknown as Loose,
    cue = s.cue as unknown as LooseCue;
  // Elites meter their own armor (sim/boss.ts); combat's armor and wounds are the Archbishop's.
  if (s.stage.boss && s.stage.boss !== 'archbishop' && L.boss?.id === s.stage.boss) {
    const a = Math.max(0, Math.min(1, L.boss.armor));
    return { piece: s.stage.piece, verb: a > 0 ? 'Break armor' : 'Finish him', progress: 1 - a, state: 'active' };
  }
  if (s.stage.boss !== 'archbishop' || L.dead) return null;
  const armor = L.armor ?? 0,
    hp = L.bossHp ?? 0;
  const verb =
    armor > 0
      ? 'Break armor'
      : hp > 0
        ? 'Wound him'
        : cue.push
          ? 'Slay · hold ' + (L.sealLeft ?? 0) + 's'
          : 'Slay in the push';
  const progress = armor > 0 ? 1 - armor : hp > 0 ? 1 - hp : (L.surge ?? 0);
  return { piece: s.stage.piece, verb, progress, state: 'active' };
}

const digits = (seconds: number) => {
  const v = Math.max(0, Math.ceil(seconds));
  return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0');
};
const isPush = (s: HudState) => {
  const cue = s.cue as unknown as LooseCue;
  if (cue.push) return true;
  const now = timelineOf(s).find((e) => e.start <= s.t + 1e-6 && s.t + 1e-6 < e.end);
  return !!now?.surge;
};

export function askOf(s: HudState) {
  const c = s.cue as unknown as LooseCue;
  const push = isPush(s),
    easy = c.kind === 'easy' || (s.seg?.pace ?? c.seg?.pace) === 'easy';
  const word = c.on ? (push ? 'Overdrive' : easy ? 'Recover' : 'Hold') : c.fix || 'Pedal';
  const watts = easy ? '≤' + c.maxW : c.minW + '+';
  return { word, target: watts + ' W · ' + c.low + (c.high ? '–' + c.high : '+') + ' rpm', on: c.on };
}

/** The one transient line under the header. Rules are taught by coach chips, not here. */
export function bannerOf(s: HudState): Banner | null {
  const L = s as unknown as Loose,
    c = s.cue as unknown as LooseCue;
  const prize = L.surgeKind === 'seal' ? L.seal + ' relic' : 'Capture ' + L.prey;
  let text = L.banner ?? '',
    color = gold,
    fill: number | undefined;
  if (!text && s.stage.index === s.stage.count - 1 && s.sec > 6 && s.sec < 14)
    text = L.dead ? 'Archbishop slain' : 'Archbishop escaped';
  if (L.pending) text = 'Rip ×' + (L.chain ?? 0);
  if (L.warning && L.warning !== 'trial') {
    const tl = timelineOf(s);
    const next = tl.find((e) => e.start > s.t + 0.5)?.label ?? c.road?.next ?? '';
    text =
      (L.warning === 'push' ? prize : next) +
      ' in ' +
      Math.ceil(L.countdown ?? 0) +
      (c.nextRpm ? ' · ' + c.nextRpm + ' rpm' : '');
  }
  const trial = L.trial;
  if (isPush(s)) {
    text = L.qualified ? 'Earned · ' + prize : 'Bonus · ' + prize;
    fill = L.surge;
    const left = s.seg?.left ?? c.road?.left ?? 99;
    if (L.qualified && left <= 3) text = 'Recovery in ' + Math.ceil(left);
    if (L.dead && L.banner === 'Archbishop slain') text = L.banner;
  } else if (trial && !trial.won) {
    const wait = trial.start - s.sec;
    const target =
      trial.soul === 'Blood' && !c.erg
        ? trial.watts + ' W'
        : trial.low + (trial.high ? '–' + trial.high : '+') + ' rpm';
    color = colors[trial.soul];
    text =
      wait > 0
        ? trial.soul + ' bonus in ' + Math.ceil(wait) + ' · ' + target
        : trial.soul + ' · ' + target + ' · ' + Math.max(0, Math.ceil(trial.end - s.sec)) + 's';
    fill = trial.progress;
  }
  return text ? { text, color, fill } : null;
}

/* ------------------------------------------------------------------ drawing kit */

let floorU = 0;
function label(
  g: G,
  text: string,
  x: number,
  y: number,
  size: number,
  c = ivory,
  max = 500,
  align: CanvasTextAlign = 'center',
) {
  g.fillStyle = c;
  g.font = '900 ' + Math.max(size, floorU).toFixed(1) + 'px system-ui, sans-serif';
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), x, y, max);
}
function panel(g: G, r: Rect, c = ink, cut = 10) {
  const { x, y, w, h } = r;
  poly(g, c, x + cut, y, x + w, y, x + w, y + h - cut, x + w - cut, y + h, x, y + h, x, y + cut);
}
function framed(g: G, r: Rect, fill: string, edge: string) {
  panel(g, r, edge);
  panel(g, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 }, fill, 9);
}
function meter(g: G, x: number, y: number, w: number, n: number, c: string, thick = 6) {
  line(g, '#54435b', thick, x, y, x + w, y);
  if (n > 0) line(g, c, thick, x, y, x + w * Math.min(1, n), y);
}
function arc(g: G, x: number, y: number, r: number, n: number, c: string, w: number) {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, n)));
  g.stroke();
  g.lineCap = 'butt';
}
function rhombus(g: G, x: number, y: number, a: number, b: number, c: string) {
  poly(g, c, x, y - b, x + a, y, x, y + b, x - a, y);
}
function wrap(g: G, text: string, max: number, size: number): string[] {
  g.font = '900 ' + Math.max(size, floorU).toFixed(1) + 'px system-ui, sans-serif';
  const words = text.toUpperCase().split(/\s+/),
    out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (cur && g.measureText(next).width > max) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/* ------------------------------------------------------------------ header + strip */

function header(g: G, s: HudState, l: Layout, power: number) {
  const { W } = l;
  g.fillStyle = night;
  g.fillRect(0, 0, W, l.header.h);
  const left = l.ask.x - 24;
  label(g, s.stage.name, 16, 19, 24, ivory, left, 'left');
  label(
    g,
    digits(s.stage.len - s.sec) + '   ' + (s.stage.index + 1) + '/' + s.stage.count,
    16,
    43,
    18,
    gold,
    left,
    'left',
  );
  const ask = askOf(s),
    color = ask.on ? mint : gold;
  framed(g, l.ask, '#2f1b38', ask.on ? '#3d5c52' : '#5c3d2a');
  label(g, ask.word, W / 2, l.ask.y + 15, 28, color, l.ask.w - 20);
  label(g, ask.target, W / 2, l.ask.y + 37, 18, ivory, l.ask.w - 20);
  const right = W - l.ask.x - l.ask.w - 24;
  label(g, Math.round(power) + ' W', W - 16, 19, 26, color, right, 'right');
  label(g, Math.round((s.cue as unknown as LooseCue).rpm) + ' rpm', W - 16, 43, 18, color, right, 'right');
}

const PACE: Record<Pace, [string, string]> = {
  easy: ['#2f7d6a', ivory],
  float: ['#2f7d6a', ivory],
  vo2off: ['#2f7d6a', ivory],
  warm: ['#6c9c4a', ink],
  tempo: ['#d7a93e', ink],
  ramp: ['#d7a93e', ink],
  under: ['#c88a35', ink],
  threshold: ['#e5742f', ink],
  over: ['#e5742f', ink],
  grind: ['#9c4a33', ivory],
  spin: ['#4cc3cf', ink],
  pyramid: ['#4cc3cf', ink],
  vo2on: ['#d9364f', ivory],
  sprint: ['#ff3054', ivory],
};
export type Block = CourseWindow[number] & { x0: number; x1: number; now: boolean };
/** One block per window entry, in order: x positions over the next `ahead` seconds. */
export function timelineBlocks(window: CourseWindow, t: number, r: Rect, ahead = AHEAD): Block[] {
  const a = r.x + 16,
    k = (r.w - 32) / ahead;
  return window.map((e) => ({
    ...e,
    x0: a + (Math.max(e.start, t) - t) * k,
    x1: a + (Math.min(e.end, t + ahead) - t) * k,
    now: e.start <= t + 1e-6 && t + 1e-6 < e.end, // the course clock's slack
  }));
}
function strip(g: G, s: HudState, l: Layout) {
  const r = l.timeline;
  g.fillStyle = '#0b0815';
  g.fillRect(r.x, r.y, r.w, r.h);
  const y = r.y + 2,
    h = r.h - 4;
  for (const b of timelineBlocks(timelineOf(s), s.t, r)) {
    const w = b.x1 - b.x0;
    if (w <= 0.5) continue;
    const [fill, text] = PACE[b.pace] ?? ['#6f5a78', ivory];
    g.globalAlpha = b.now ? 1 : 0.78;
    g.fillStyle = fill;
    g.fillRect(b.x0 + 1, y, w - 2, h);
    g.globalAlpha = 1;
    if (b.surge) {
      g.strokeStyle = gold;
      g.lineWidth = 3;
      g.strokeRect(b.x0 + 2.5, y + 1.5, w - 5, h - 3);
      poly(g, red, b.x0 + 3, y - 2, b.x0 + 15, y + 5, b.x0 + 3, y + 12);
    }
    if (w > 46) label(g, b.label, b.x0 + w / 2, r.y + r.h / 2 + 1, 17, text, w - 12);
  }
  const L = s as unknown as Loose;
  if (L.trial && !L.trial.won) {
    const at = s.stage.start + L.trial.start;
    const k = (r.w - 32) / AHEAD,
      x = r.x + 16 + (at - s.t) * k;
    if (at >= s.t && at <= s.t + AHEAD) {
      line(g, colors[L.trial.soul], 3, x, r.y, x, r.y + r.h);
      poly(g, colors[L.trial.soul], x, r.y, x + 13, r.y + 6, x, r.y + 12);
    }
  }
  // Now marker
  poly(g, ivory, r.x + 8, r.y, r.x + 24, r.y, r.x + 16, r.y + 9);
  line(g, ivory, 2, r.x + 16, r.y, r.x + 16, r.y + r.h);
}

/* ------------------------------------------------------------------ top cards */

function objectiveCard(g: G, o: Objective, l: Layout) {
  const r = l.objective;
  const won = o.state === 'won',
    missed = o.state === 'missed';
  framed(g, r, '#1d1230e6', won ? gold : missed ? '#54435b' : '#6a4a7a');
  const cx = r.x + 30,
    cy = r.y + r.h / 2;
  disc(g, cx, cy, 19, '#3a2a45', 6);
  arc(g, cx, cy, 19, won ? 1 : o.progress, won ? gold : missed ? dim : mint, 6);
  if (won) line(g, gold, 4, cx - 8, cy, cx - 2, cy + 7, cx + 9, cy - 7);
  const count = o.count
    ? o.count[0] + '/' + o.count[1]
    : won
      ? 'Done'
      : missed
        ? 'Missed'
        : Math.round(o.progress * 100) + '%';
  label(g, o.verb, r.x + 60, cy - 11, 20, missed ? dim : ivory, r.w - 72, 'left');
  label(g, count, r.x + 60, cy + 13, 17, won ? gold : missed ? dim : mint, r.w - 72, 'left');
}
function bannerCard(g: G, b: Banner, l: Layout) {
  const r = l.banner;
  panel(g, r, '#170f24ee');
  label(g, b.text, r.x + r.w / 2, r.y + (b.fill === undefined ? r.h / 2 : r.h / 2 - 3), 22, b.color, r.w - 24);
  if (b.fill !== undefined) meter(g, r.x + 12, r.y + r.h - 6, r.w - 24, b.fill, mint);
}
function coachChip(g: G, c: CoachChip, l: Layout) {
  const r = l.coach;
  framed(g, r, '#2a1838f0', gold);
  disc(g, r.x + 18, r.y + r.h / 2, 6, gold);
  label(g, c.text, r.x + 32, r.y + r.h / 2 + 1, 18, ivory, r.w - 42, 'left');
}

/* ------------------------------------------------------------------ deck */

function socket(g: G, s: HudState, l: Layout, i: number, odds: number, motion: number) {
  const { a, b } = l.dia;
  const centre = l.socketCentres[i];
  const soul = s.slots[i],
    c = colors[soul];
  const L = s as unknown as Loose;
  // Lit while a reroll is banked: the 0.44 s gap after a press doesn't grey the whole plate.
  const spinning = reelLook(s, i).spinning;
  const jp = (s as { jackpot?: unknown }).jackpot;
  const can = s.canRoll[i] || (!spinning && !jp && !s.offer && s.cue.moving && (s.reserves > 0 || !!L.placing));
  const struck = s.active === i && s.pulse < 0.18;
  const placing = L.placing && L.capture;
  const R = Math.min(26, b * 0.7);
  // The reel (render/reels.ts) draws the frame, the window, the landing and the tease.
  const { dx, dy, look } = drawReel(g, s, i, { x: centre.x, y: centre.y, a, b, R }, can, motion);
  const x = centre.x + dx,
    y = centre.y + dy;
  if (placing && can && !look.spinning) {
    g.save();
    g.globalAlpha = motion ? 0.55 + 0.35 * Math.sin(s.t * 6) : 0.8;
    rhombus(g, x, y, a - 1, b - 1, colors[L.capture!]);
    g.restore();
  }
  // Letter on the outer side, odds pips on the other.
  const side = i === 1 || i === 3 ? -1 : 1;
  const lx = x + side * (R + 13);
  disc(g, lx, y, 11, can ? c : look.spinning ? '#7a6283' : '#54435b');
  label(g, build.sockets[i].face, lx, y + 1, 17, can ? ink : ivory, 20);
  // Odds of a stronger hand from this socket: up to three gold studs on top of its ring.
  const pips = look.spinning ? 0 : odds >= 0.6 ? 3 : odds >= 0.3 ? 2 : odds > 0.05 ? 1 : 0;
  for (let p = 0; p < pips; p++) {
    const ang = -Math.PI / 2 + (p - (pips - 1) / 2) * 0.62;
    disc(g, x + Math.cos(ang) * R, y + Math.sin(ang) * R, 4.6, ink);
    disc(g, x + Math.cos(ang) * R, y + Math.sin(ang) * R, 3.4, gold);
  }
  if (struck) line(g, ivory, 3, x - 16, y + R + 3, x + 16, y + R + 3);
}

function diamondPlate(g: G, l: Layout) {
  const { x, y } = l.diamond,
    { a, b } = l.dia;
  rhombus(g, x, y, 2 * a + 8, 2 * b + 6, '#5e4630');
  rhombus(g, x, y, 2 * a + 5, 2 * b + 3.5, '#140d22');
}

function handBlock(g: G, s: HudState, l: Layout, motion: number) {
  const r = l.hand,
    h = s.hand;
  const ringR = l.portrait ? 24 : 30;
  const cx = r.x + ringR + 4,
    cy = r.y + r.h / 2;
  const c = colors[h.lead];
  const punch = handPunch(s, motion);
  const rolling = [0, 1, 2, 3].some((i) => reelLook(s, i).spinning);
  if (h.count === 0) {
    // Every reel spinning (the jackpot): the hand lies dormant until they land.
    disc(g, cx, cy, ringR, '#1a1128');
    disc(g, cx, cy, ringR - 2, gold, 4);
    label(g, '?', cx, cy + 1, 30, gold, ringR * 2);
    const tx = cx + ringR + 10;
    label(g, 'Fate', tx, l.portrait ? cy : cy - 12, l.portrait ? 30 : 34, gold, r.x + r.w - tx, 'left');
    if (!l.portrait) label(g, 'Rolling', tx, cy + 22, 18, ivory, r.x + r.w - tx, 'left');
    return;
  }
  if (punch.flash > 0) {
    g.save();
    g.globalAlpha = punch.flash * 0.7;
    disc(g, cx, cy, ringR + 6 * punch.flash, c);
    g.restore();
  }
  disc(g, cx, cy, ringR, '#1a1128');
  disc(g, cx, cy, ringR - 2, '#3a2a45', 4);
  arc(g, cx, cy, ringR - 2, s.pulse, c, 5);
  if (h.name === 'Rainbow')
    for (const [i, soul] of s.slots.entries()) rune(g, soul, cx + (i % 2 ? 8 : -8), cy + (i < 2 ? -8 : 8), 6.5);
  else if (h.partner) {
    rune(g, h.lead, cx - 8, cy, 9);
    rune(g, h.partner, cx + 9, cy, 9);
  } else rune(g, h.lead, cx, cy + 1, ringR * 0.56);
  const big = h.name === 'Rainbow' ? 'All' : h.partner ? '2+2' : '×' + h.count;
  const tx = cx + ringR + 10;
  // A completed set punches the hand in (scale ≥ 1, so text never drops under the floor).
  const k = punch.scale;
  const nameColor = punch.flash > 0.5 ? c : rolling ? dim : ivory;
  if (l.portrait) {
    label(g, big, tx, cy, 30 * k, c, 70 * k, 'left');
    const nx = tx + Math.min(70, g.measureText(big.toUpperCase()).width) + 14;
    label(g, h.name, nx, cy + 1, 18 * k, nameColor, r.x + r.w - nx, 'left');
  } else {
    label(g, big, tx, cy - 12, 34 * k, c, r.x + r.w - tx, 'left');
    label(g, h.name, tx, cy + 22, 18 * Math.sqrt(k), nameColor, r.x + r.w - tx, 'left');
  }
}

function relicRow(g: G, cards: BuildView['cards'], l: Layout) {
  const r = l.relics;
  const n = Math.min(5, Math.floor(r.w / 40));
  const list = [...cards]
    .sort(
      (a, b) =>
        (a.kind === 'relic' || a.kind === 'legendary' ? -1 : 0) -
        (b.kind === 'relic' || b.kind === 'legendary' ? -1 : 0),
    )
    .slice(0, n);
  list.forEach((card, i) =>
    drawBadge(g, card.icon, r.x + 20 + i * 40, r.y + r.h / 2, 18, {
      family: card.family,
      name: card.name,
      rarity: card.rarity,
    }),
  );
}

function medallion(g: G, s: HudState, l: Layout, motion: number, spin = 0) {
  const r = l.cast,
    cx = r.x + r.w / 2,
    cy = r.y + r.h / 2,
    R = 40;
  const lead = s.hand.lead,
    c = colors[lead],
    ready = s.ready,
    fill = ready ? 1 : Math.max(0, Math.min(1, s.shadow));
  if (ready) {
    const pulse = motion ? 0.75 + 0.25 * Math.sin(s.t * 5) : 0.9;
    const gr = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.25);
    gr.addColorStop(0, 'rgba(255,191,97,' + (0.55 * pulse).toFixed(3) + ')');
    gr.addColorStop(1, 'rgba(255,191,97,0)');
    g.fillStyle = gr;
    g.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
  }
  // Ten halo teeth light up as the Afterimage charges.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2 + spin,
      lit = ready || spin !== 0 || i < Math.floor(fill * 10);
    const ca = Math.cos(a),
      sa = Math.sin(a);
    poly(
      g,
      lit ? gold : '#4a3a52',
      ca * (R - 6) + cx - sa * 4,
      sa * (R - 6) + cy + ca * 4,
      ca * (R + 5) + cx,
      sa * (R + 5) + cy,
      ca * (R - 6) + cx + sa * 4,
      sa * (R - 6) + cy - ca * 4,
    );
  }
  disc(g, cx, cy, R - 6, ready ? '#3a1f2e' : '#170f24');
  disc(g, cx, cy, R - 6, ready ? gold : '#4a3a52', 3);
  arc(g, cx, cy, R - 12, fill, ready ? gold : c + '99', 4);
  g.save();
  if (!ready) g.globalAlpha = 0.5;
  rune(g, lead, cx, cy + 1, 15, ready ? c : '#c8b6cc');
  g.restore();
  const t = l.castLabel,
    lx = t.x + t.w;
  label(g, build.finishers[lead], lx, t.y + t.h / 2 - 12, 20, ready ? c : dim, t.w, 'right');
  label(g, ready ? 'R paddle' : 'Afterimage', lx, t.y + t.h / 2 + 14, 17, ready ? gold : '#6f5a78', t.w, 'right');
}

function rerollBox(g: G, s: HudState, l: Layout) {
  const r = l.reroll;
  framed(g, r, '#1a1128', '#5e4630');
  const cx = r.x + r.w / 2;
  label(g, 'Reroll', cx, r.y + 18, 17, ivory, r.w - 12);
  label(g, String(s.reserves), cx, r.y + r.h / 2 + 4, 36, s.reserves ? gold : dim, r.w - 12);
  const w = (r.w - 24 - 8) / 3;
  for (let n = 0; n < 3; n++)
    meter(g, r.x + 12 + n * (w + 4), r.y + r.h - 12, w, n < s.reserves ? 1 : n === s.reserves ? s.fill : 0, gold, 5);
}

function captureChip(g: G, s: HudState, l: Layout, motion: number) {
  const L = s as unknown as Loose,
    soul = L.capture;
  if (!soul) return;
  const r = l.store,
    cx = r.x + r.w / 2;
  const armed = !!L.placing;
  if (armed && motion) {
    g.globalAlpha = 0.5 + 0.3 * Math.sin(s.t * 6);
    panel(g, { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 }, colors[soul]);
    g.globalAlpha = 1;
  }
  framed(g, r, armed ? '#4d2e48' : '#1a1128', colors[soul]);
  disc(g, cx, r.y + 32, 20, '#100c1d');
  rune(g, soul, cx, r.y + 33, 15);
  label(g, armed ? 'Place' : 'Wild', cx, r.y + r.h - 18, 17, armed ? gold : colors[soul], r.w - 10);
}

function deck(g: G, s: HudState, l: Layout, motion: number) {
  const d = l.deck;
  g.fillStyle = night;
  g.fillRect(d.x, d.y, d.w, d.h);
  line(g, '#754358', 3, 0, d.y, d.w, d.y);
  line(g, '#3a2840', 2, 0, d.y + 5, d.w, d.y + 5);
  if (l.portrait) line(g, '#2a1e33', 2, 16, l.reroll.y - 12, d.w - 16, l.reroll.y - 12);
  rerollBox(g, s, l);
  captureChip(g, s, l, motion);
  diamondPlate(g, l);
  const spin = drawJackpot(g, s, l.diamond, 2 * l.dia.a + 14, 2 * l.dia.b + 10, motion);
  const odds = buildOf(s).odds;
  for (let i = 0; i < 4; i++) socket(g, s, l, i, odds[i] ?? 0, motion);
  drawLinks(g, s, l.socketCentres, l.diamond, motion);
  handBlock(g, s, l, motion);
  relicRow(g, buildOf(s).cards, l);
  medallion(g, s, l, motion, spin);
  const cap = setCaption(s, motion);
  if (cap) {
    // The set's name punches in over the plate's top tip.
    const y = l.diamond.y - 2 * l.dia.b - 22 - cap.lift;
    g.save();
    g.globalAlpha = cap.alpha;
    g.translate(l.diamond.x, y);
    g.scale(cap.scale, cap.scale);
    label(g, cap.text, 2, 2, 30, ink, 260);
    label(g, cap.text, 0, 0, 30, colors[cap.soul], 260);
    g.restore();
  }
}

/* ------------------------------------------------------------------ offers */

const OFFER_TITLE: Record<OfferKind, string> = {
  aspect: 'Choose an aspect',
  mutation: 'Choose a mutation',
  relic: 'Choose a relic',
  legendary: 'Legendary revealed',
  shop: 'Red market',
};
const ARROW = { left: '←', up: '↑', right: '→' } as const;

/** Seconds the deal takes: cards fly out of the deck face down, then flip in turn. */
export const DEAL_S = 0.95;
const easeOutBack = (k: number) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2;
/** One card's deal at `age` seconds after the offer opened: flight 0..1, flip 0..1. */
export function dealOf(age: number, i: number, motion: number) {
  if (!motion) return { fly: 1, flip: 1, alpha: Math.min(1, Math.max(0, age / 0.2)) };
  const fly = Math.min(1, Math.max(0, (age - 0.08 - i * 0.12) / 0.32));
  const flip = Math.min(1, Math.max(0, (age - 0.4 - i * 0.12) / 0.2));
  return { fly, flip, alpha: fly > 0 ? 1 : 0 };
}

function cardBack(g: G, r: Rect, family: Soul | undefined, rarity: number) {
  const rim = rarity >= 3 ? gold : family ? colors[family] : '#6a4a7a';
  framed(g, r, '#22142f', rim);
  const cx = r.x + r.w / 2,
    cy = r.y + r.h / 2;
  rhombus(g, cx, cy, r.w * 0.32, r.h * 0.3, '#3a2347');
  rhombus(g, cx, cy, r.w * 0.27, r.h * 0.25, '#170f24');
  disc(g, cx, cy, Math.min(r.w, r.h) * 0.14, rim, 3);
  for (let k = 0; k < 4; k++) disc(g, cx + (k % 2 ? 1 : -1) * r.w * 0.32, cy + (k < 2 ? -1 : 1) * r.h * 0.36, 4, rim);
}

function offerPanel(g: G, s: HudState, o: OfferView, l: Layout, motion: number) {
  const top = l.world.top,
    bottom = l.world.bottom;
  const age = o.at === undefined ? DEAL_S : Math.max(0, s.t - o.at);
  const dealt = age >= DEAL_S || !motion;
  g.save();
  g.globalAlpha = Math.min(1, age / 0.15);
  g.fillStyle = '#100718d0';
  g.fillRect(0, top, l.W, bottom - top);
  g.restore();
  const n = Math.min(3, o.options.length);
  const rects = l.choicesFor(n),
    dirs = offerDirections(n);
  label(g, OFFER_TITLE[o.kind] ?? 'Choose', l.W / 2, l.offerTitle.y + l.offerTitle.h / 2, 34, gold, l.offerTitle.w);
  const left = Math.max(0, Math.ceil(o.until - s.t));
  // The deal starts from the socket plate in the deck.
  const from = l.diamond;
  rects.forEach((r, i) => {
    const card = o.options[i],
      chosen = i === o.preselect;
    const d = dealOf(age, i, motion);
    if (d.alpha <= 0) return;
    const k = easeOutBack(d.fly);
    const cx = from.x + (r.x + r.w / 2 - from.x) * k,
      cy = from.y + (r.y + r.h / 2 - from.y) * k;
    const sc = 0.25 + 0.75 * Math.min(1, d.fly * 1.2);
    const spin = (1 - d.fly) * (i - (n - 1) / 2) * 0.6;
    const face = d.flip >= 0.5;
    const sx = Math.max(0.02, Math.abs(Math.cos(d.flip * Math.PI)));
    g.save();
    g.globalAlpha *= d.alpha;
    g.translate(cx, cy);
    g.rotate(spin);
    g.scale(sc * sx, sc);
    g.translate(-(r.x + r.w / 2), -(r.y + r.h / 2));
    if (!face) {
      cardBack(g, r, card.family, card.rarity);
      g.restore();
      return;
    }
    const rim = card.rarity >= 3 ? gold : card.family ? colors[card.family] : ivory;
    if (chosen && dealt) panel(g, { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 }, gold, 14);
    framed(g, r, chosen && dealt ? '#fff1ce' : '#e9d9b8', rim);
    label(g, ARROW[dirs[i]] + '  ' + dirs[i], r.x + 18, r.y + 24, 18, ink, r.w - 80, 'left');
    if (chosen && dealt) {
      const ax = r.x + r.w - 30,
        ay = r.y + 28;
      disc(g, ax, ay, 18, ink);
      arc(g, ax, ay, 15, left / 16, gold, 4);
      label(g, String(left), ax, ay + 1, 18, ivory, 30);
    }
    drawBadge(g, card.icon, r.x + r.w / 2, r.y + 92, 36, { family: card.family, name: card.name, rarity: card.rarity });
    label(g, card.name, r.x + r.w / 2, r.y + 150, 26, ink, r.w - 24);
    wrap(g, card.short, r.w - 28, 18)
      .slice(0, 3)
      .forEach((ln, k2) => label(g, ln, r.x + r.w / 2, r.y + 184 + k2 * 23, 18, '#4a2f4f', r.w - 24));
    // A flash as each card turns face up.
    if (d.flip < 1 && motion) {
      g.globalAlpha *= 1 - d.flip;
      panel(g, r, ivory);
    }
    g.restore();
  });
  label(
    g,
    n >= 3 ? 'Tap a card or press ← ↑ →' : 'Tap a card or press ← →',
    l.W / 2,
    l.offerHint.y + l.offerHint.h / 2,
    18,
    ivory,
    l.offerHint.w,
  );
}

/* ------------------------------------------------------------------ entry */

export function overlay(g: G, state: State, l: Layout, power: number, motion: number, chip: CoachChip | null = null) {
  const s = state as HudState;
  floorU = l.minFont;
  header(g, s, l, power);
  strip(g, s, l);
  deck(g, s, l, motion);
  const offer = offerOf(s);
  if (offer) {
    offerPanel(g, s, offer, l, motion);
    return;
  }
  const banner = bannerOf(s);
  if (banner) bannerCard(g, banner, l);
  const o = objectiveOf(s);
  if (o) objectiveCard(g, o, l);
  if (chip) coachChip(g, chip, l);
}
