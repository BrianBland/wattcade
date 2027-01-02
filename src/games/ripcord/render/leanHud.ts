import type { State } from '../sim/game';
import * as build from '../sim/build';
import { ELITE_NAMES } from '../sim/course';
import type { Pace, Rune } from '../sim/types';
import type { CoachChip } from './coach';
import { gold, ivory, red } from './art';
import { buildSheet, buildStrip, cardColor, gainedOf } from './buildHud';
import { artOf, body, bodyW, gridBand, inked, label, layerRes, mint, outlined, setFloor, textW, unitsOf } from './hudKit';
import { drawBadge } from './icons';
import { PACE, bannerOf, deathTitle, digits, focus, healthArt, hudTime, medallionArt, offerOf, offerTray, riteFrames, riteOf, stripArt, type HudState, type HudWorld, type RiteHint } from './hud';
import { REEL_ORDER, type Layout, type Rect } from './layout';
import { DECK_SS, anySpinning, drawCabinet, gemOf, handPunch, reelLook, type SocketState } from './reels';
import { deckWash, drawReelWorld } from './reelWorld';
import { HAZARD, IRON, PixelLayer, STEEL, mix, px } from './reelsArt';
import { colorOf, drawSigil } from './sigils';
import { HEAT, SEAL_H, backing, fightArt, gaugeArt, keyArt, keyText, pedalArt, pedalText, riteSparks, sealInk } from './v8Hud';
import { askParts, blowOf, fightOf, gateOf, pedalOf, powerOf, sealWord, sealsOf, strainTagOf, zoneOf, type AskPart } from './v8View';

// RIPCORD's HUD. No bands: the world runs to every edge and these parts float on it. It answers four questions, each in
// one place: what do my legs do (the plate in the middle: power, the effort's clock, cadence, big enough to read from
// the saddle, and a word when a number has to move), which soul does this zone want (top left, and BOOST, HEAVY or WEAK
// on every reel), am I on time (top right: the ride's clock and the gate), and what do I hold (the build strip). Only
// when they matter: the health bar (after a hit, until it is whole again), a boss's bar, one line of words under the
// plate, the hand's name as it lands, L, and the Rite's recipe. layout.ts places them, v8View.ts decides what they say.

type G = CanvasRenderingContext2D;
const topLayer = new PixelLayer(),
  footLayer = new PixelLayer();
export function disposeOverlay() {
  topLayer.release();
  footLayer.release();
}

/** Seconds the hand's caption stands after a landing, a place's name after arriving, the health bar after it is whole. */
const HAND_S = 3,
  SAY_S = 3.5,
  WHOLE_S = 4;

/* ------------------------------------------------------------------ the top */

const NUM = 44,
  WORD = 19,
  GOAL = 22;
/** What the effort is called on the plate. */
const EFFORT: Record<Pace, string> = {
  easy: 'Easy',
  warm: 'Warm',
  tempo: 'Tempo',
  threshold: 'Hard',
  vo2on: 'Max',
  vo2off: 'Easy',
  sprint: 'Sprint',
  float: 'Easy',
  grind: 'Grind',
  spin: 'Spin',
  over: 'Hard',
  under: 'Tempo',
  ramp: 'Ramp',
  pyramid: 'Steps',
};
/** A solid arrow (which way to move a number), in design units. */
function arrow(g: G, x: number, y: number, dir: 1 | -1, c: string) {
  for (const [dy, col] of [[2, IRON[0]], [0, c]] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x, y + dy + 7 * dir);
    g.lineTo(x + 14, y + dy + 7 * dir);
    g.lineTo(x + 7, y + dy - 7 * dir);
    g.fill();
  }
}
/** A tithe, as the purse and the market draw it. */
function diamond(g: G, x: number, y: number, r: number) {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r * 0.8, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r * 0.8, y);
  g.fill();
}
/** What a number wears: right, to be moved, or still on its way to a new ask. */
const partColor = (a: AskPart, on: boolean) => (a.move && !a.calm ? (on ? red : gold) : on ? mint : ivory);
const gaugeRect = (r: Rect): Rect => ({ x: r.x + 12, y: r.y + r.h - 13, w: r.w - 24, h: 6 });
/** One number of the plate: live and large, beside it its unit (or the word that puts it right) over its target. */
function part(g: G, a: AskPart, r: Rect, unit: string, on: boolean) {
  const c = partColor(a, on),
    slot = textW(g, '000', NUM),
    x = r.x + 12 + slot + 10,
    max = r.x + r.w - 6 - x;
  inked(g, a.live, r.x + 12 + slot, r.y + 28, NUM, c, slot, 'right');
  inked(g, a.word || unit, x, r.y + 15, WORD, a.word ? c : STEEL[2], max, 'left');
  if (a.move) arrow(g, x, r.y + 38, a.move, c);
  inked(g, a.target, x + (a.move ? 19 : 0), r.y + 38, GOAL, a.move ? c : ivory, max - (a.move ? 19 : 0), 'left');
}

/** The place's name, said once on arriving (renderer state). */
const said = { stage: -1, at: -9 };
function sayOf(s: HudState): { text: string; sub: string } | null {
  if (s.stage.index !== said.stage || s.t < said.at) {
    said.stage = s.stage.index;
    said.at = s.t;
  }
  return s.t - said.at < SAY_S ? { text: s.stage.label, sub: s.objective?.verb ?? '' } : null;
}
const whole = { at: -9 };
/** Two runs of text on one line, centred together. */
function pair(g: G, r: Rect, a: string, b: string, ca: string, cb: string) {
  const w1 = Math.min(textW(g, a, 22), r.w * (b ? 0.55 : 1)),
    w2 = b ? Math.min(textW(g, b, 19), r.w - w1 - 14) : 0,
    x = r.x + r.w / 2 - (w1 + (w2 ? 14 + w2 : 0)) / 2,
    y = r.y + r.h / 2;
  outlined(g, a, x, y, 22, ca, w1, 'left');
  if (w2) outlined(g, b, x + w1 + 14, y + 1, 19, cb, w2, 'left');
}

function top(g: G, s: HudState, l: Layout, power: number, chip: CoachChip | null, motion: number, quiet: boolean) {
  const v = s.v8,
    cue = s.cue,
    stakes = s.stakes;
  const ask = askParts(v, cue, power, cue.kind === 'easy' || s.seg.pace === 'easy'),
    zone = zoneOf(v, s.stage.len - s.sec),
    gate = gateOf(v, stakes.blind?.state ?? 'open'),
    fight = fightOf(v, s.ready);
  const b = gridBand(l, 0, 0);
  const band = artOf(b, { x: 0, y: 0, w: l.W, h: Math.max(l.boss.y + l.boss.h, l.health.y + l.health.h) + 6 });
  const p = topLayer.ensure(band.w + band.x, band.h + band.y, layerRes(g, b, 1));

  // The zone's plate is as wide as its words.
  const sig = 42,
    zx = l.zone.x + sig + 12;
  const second = zone ? (zone.next ? { word: 'Next', suit: zone.next.suit, after: digits(zone.next.inS) } : { word: 'Avoid', suit: zone.avoid, after: '' }) : null;
  const secondW = second ? textW(g, second.word, 18) + 28 + (second.after ? textW(g, second.after, 18) + 4 : 0) : 0;
  const zoneW = zone ? Math.min(l.zone.w, sig + 22 + Math.max(textW(g, zone.word, 21), secondW)) : 0;

  if (stakes.dying || stakes.health < 0.995) whole.at = s.t;
  else if (s.t < whole.at) whole.at = -9;
  if (p) {
    stripArt(p, s, l, b);
    const calm = (ask.watts.move && ask.watts.calm) || (ask.rpm.move && ask.rpm.calm);
    const rim = ask.on ? '#5fbf98' : calm ? STEEL[2] : (ask.watts.move || ask.rpm.move) && cue.on ? red : gold;
    backing(p, artOf(b, l.ask), rim);
    for (const [a, r] of [[ask.watts, l.watts], [ask.rpm, l.rpm]] as const) {
      const c = partColor(a, cue.on);
      if (a.move && !a.calm) {
        // The cell to act on is tinted whole: it reads before the number does.
        const q = artOf(b, r);
        p.globalAlpha = 0.26;
        px(p, q.x, q.y + 1, q.w, q.h - 2, c);
        p.globalAlpha = 1;
      }
      gaugeArt(p, artOf(b, gaugeRect(r)), a, c);
    }
    if (zone) backing(p, artOf(b, { ...l.zone, w: zoneW }), colorOf(zone.suit));
    if (s.t - whole.at < WHOLE_S) healthArt(p, s, stakes, artOf(b, l.health), motion);
    if (gate) {
      const r = artOf(b, l.gateBar),
        c = gate.pips ? gold : gate.good ? mint : HAZARD;
      px(p, r.x - 1, r.y - 1, r.w + 2, r.h + 2, IRON[0]);
      px(p, r.x, r.y, Math.round(r.w * gate.k), r.h, c);
      px(p, r.x + r.w - 2, r.y - 1, 2, r.h + 2, ivory);
    }
    if (fight) fightArt(p, artOf(b, { x: l.boss.x, y: l.boss.y + 23, w: l.boss.w, h: 14 }), fight, s.t, motion);
    topLayer.blit(g, b.ox, b.oy, (band.w + band.x) / b.k, (band.h + band.y) / b.k);
  }

  part(g, ask.watts, l.watts, 'Watts', cue.on);
  part(g, ask.rpm, l.rpm, 'Rpm', cue.on);
  const mx = l.effort.x + l.effort.w / 2,
    pace = cue.push ? 'sprint' : s.seg.pace;
  inked(g, digits(s.seg.left), mx, l.effort.y + 23, 34, ivory, l.effort.w - 8);
  inked(g, EFFORT[pace], mx, l.effort.y + 49, WORD, mix(PACE[pace], ivory, 0.35), l.effort.w - 8);

  if (zone && second) {
    drawSigil(g, zone.suit, l.zone.x + 6 + sig / 2, l.zone.y + l.zone.h / 2 - 1, sig, { tier: 'bold' });
    inked(g, zone.word, zx, l.zone.y + 15, 21, colorOf(zone.suit), zoneW - sig - 18, 'left');
    const y = l.zone.y + 37,
      w1 = textW(g, second.word, 18);
    inked(g, second.word, zx, y, 18, second.after ? gold : STEEL[3], w1, 'left');
    drawSigil(g, second.suit, zx + w1 + 15, y - 1, 22, { tier: 'bold', crop: 'screen' });
    if (second.after) inked(g, second.after, zx + w1 + 30, y, 18, gold, 60, 'left');
  }

  // The purse: a coin and how many tithes he holds.
  const held = s.build.tithes,
    cy0 = l.purse.y + l.purse.h / 2;
  if (held > 0 && !quiet) {
    g.fillStyle = IRON[0];
    diamond(g, l.purse.x + 8, cy0, 10);
    g.fillStyle = gold;
    diamond(g, l.purse.x + 8, cy0, 7);
    outlined(g, String(held), l.purse.x + 21, cy0 + 1, 20, gold, l.purse.w - 22, 'left');
  }
  const right = l.clock.x + l.clock.w;
  outlined(g, digits(s.duration - s.t), right, l.clock.y + l.clock.h / 2, 20, ivory, l.clock.w, 'right');
  if (gate) {
    const c = gate.pips ? gold : gate.good ? mint : HAZARD,
      y = l.gate.y + l.gate.h / 2,
      w = textW(g, gate.text, 24),
      w2 = textW(g, gate.label, 18);
    outlined(g, gate.text, right, y, 24, c, l.gate.w * 0.6, 'right');
    outlined(g, gate.label, right - w - 8, y + 1, 18, ivory, l.gate.w - w - 8, 'right');
    // The gate and its two vaults, filled as they open.
    for (let i = 0; i < 3; i++) {
      const x = right - w - w2 - 8 - 14 - (2 - i) * 13;
      g.fillStyle = IRON[0];
      g.fillRect(x - 2, y - 6, 12, 12);
      g.fillStyle = i < gate.pips ? gold : IRON[3];
      g.fillRect(x, y - 4, 8, 8);
    }
  }
  if (fight) outlined(g, ELITE_NAMES[fight.boss], l.boss.x + l.boss.w / 2, l.boss.y + 10, 19, ivory, l.boss.w);

  // One line of words: a warning or a prize, else a blow of the boss's, a new upgrade, a lesson, the fight, or where he is.
  if (quiet) return;
  const at = fight ? l.bossStatus : l.status,
    // (a boss's name is on its bar already)
    said = bannerOf(s),
    banner = fight && said?.text === ELITE_NAMES[fight.boss] ? null : said,
    fresh = gainedOf(s),
    cx = at.x + at.w / 2,
    cy = at.y + at.h / 2;
  const say = sayOf(s),
    blow = fight && blowOf(s, ask);
  if (banner) {
    outlined(g, banner.text, cx, cy, 22, banner.color, at.w);
    if (banner.fill !== undefined) {
      const w = banner.marks ? 260 : 160,
        k = Math.max(0, Math.min(1, banner.fill));
      g.fillStyle = IRON[0];
      g.fillRect(cx - w / 2 - 2, cy + 15, w + 4, 9);
      g.fillStyle = banner.marks ? banner.color : mint;
      g.fillRect(cx - w / 2, cy + 17, w * k, 5);
      for (const m of banner.marks ?? []) {
        g.fillStyle = k >= m ? ivory : STEEL[2];
        g.fillRect(cx - w / 2 + w * m - 1.5, cy + 13, 3, 13);
      }
    }
  } else if (blow) pair(g, at, blow.say, blow.clock, blow.good ? ivory : HAZARD, blow.good ? mint : ivory);
  else if (fresh) {
    // A new upgrade: its badge (the one that now sits in the strip), its name and what it does.
    const c = fresh.card,
      w = Math.min(at.w - 60, Math.max(textW(g, c.name, 22), bodyW(g, c.short, 19))),
      x = cx - (w + 58) / 2;
    drawBadge(g, c.icon, x + 24, cy + 14, 24, { ...(c.family ? { family: c.family } : {}), name: c.name, rarity: c.rarity });
    outlined(g, c.name, x + 58, cy, 22, cardColor(c), w, 'left');
    body(g, c.short, x + 58, cy + 27, 19, ivory, at.w - 60, 'left', true);
  }
  else if (chip) outlined(g, chip.text, cx, cy, 20, gold, at.w);
  else if (fight) pair(g, at, fight.say, fight.clock, ivory, fight.good ? mint : HAZARD);
  else if (say) pair(g, at, say.text, say.sub, ivory, gold);
}

/* ------------------------------------------------------------------ the foot */

/** A held Rite's recipe, clockwise, beside the medallion: lit where a sigil already sits. */
export function recipeChips(l: Layout, rite: RiteHint): Rect[] {
  const size = 24,
    gap = 9,
    n = rite.recipe.length,
    w = n * size + (n - 1) * gap,
    t = l.castLabel;
  const x0 = l.portrait ? t.x + t.w - w : t.x,
    y = l.portrait ? t.y + (t.h - size) / 2 : t.y + t.h - size - 2;
  return rite.recipe.map((_, k) => ({ x: x0 + k * (size + gap), y, w: size, h: size }));
}

function foot(g: G, s: HudState, l: Layout, motion: number) {
  const v = s.v8;
  // (room round the parts for the sets' rings and the medallion's teeth)
  const region: Rect = { x: l.foot.x - 14, y: l.foot.y - 34, w: l.foot.w + 28, h: l.H - l.foot.y + 34 };
  const b = gridBand(l, region.x, region.y);
  const band = artOf(b, region);
  const p = footLayer.ensure(band.w + band.x, band.h + band.y, layerRes(g, b, DECK_SS));
  const jp = s.jackpot;
  const seals = sealsOf(v, s.hand.name),
    pedal = pedalOf(v),
    rite = riteOf(s);
  const sockets: SocketState[] = [0, 1, 2, 3].map((i) => {
    const spinning = reelLook(s, i).spinning;
    return {
      can: s.canRoll[i] || (!spinning && !jp && !s.offer && s.cue.moving && s.reserves > 0),
      struck: s.active === i && s.pulse < 0.18 && !spinning,
      seal: seals[i],
    };
  });
  const windows = l.windows.map((w) => artOf(b, w));
  const md = artOf(b, l.cast),
    rr = artOf(b, l.reroll);
  const key = { x: md.x + md.w - 11, y: md.y + md.h - 11 };
  let shakes = windows.map(() => ({ dx: 0, dy: 0 }));
  if (p) {
    // The bank: a lamp per reroll he can hold up the cabinet's side, rimmed in the Demand's colour while a wild waits in it.
    const wild = v.wilds > 0 && v.demand ? colorOf(v.demand) : null;
    const lh = Math.floor((rr.h - 2) / s.bank);
    for (let n = 0; n < s.bank; n++) {
      const y = rr.y + rr.h - (n + 1) * lh;
      const k = n < s.reserves ? 1 : n === s.reserves ? s.fill : 0;
      px(p, rr.x, y, rr.w, lh - 2, wild ?? IRON[0]);
      px(p, rr.x + 1, y + 1, rr.w - 2, lh - 4, IRON[1]);
      const fh = Math.round((lh - 4) * k);
      if (fh > 0) px(p, rr.x + 1, y + lh - 3 - fh, rr.w - 2, fh, n < s.reserves ? gold : mix(gold, IRON[1], 0.65));
      if (n < s.reserves) px(p, rr.x + 1, y + 1, rr.w - 2, 1, '#fff2b0');
    }
    if (pedal?.lit) pedalArt(p, artOf(b, l.store), pedal);
    medallionArt(p, s, md, motion, jp, rite);
    riteSparks(p, md, v, s.t, motion);
    if (s.ready) keyArt(p, key.x, key.y, rite?.ready ? HAZARD : STEEL[3]);
    shakes = drawCabinet(p, s, { box: artOf(b, l.cabinet), windows, order: REEL_ORDER }, sockets, motion);
    if (rite && !jp) riteFrames(p, rite, windows, shakes);
    footLayer.blit(g, b.ox, b.oy, (band.w + band.x) / b.k, (band.h + band.y) / b.k);
  }
  windows.forEach((w, k) => {
    const i = REEL_ORDER[k];
    const gem = gemOf({ x: w.x + shakes[k].dx, y: w.y + shakes[k].dy, w: w.w, h: w.h });
    const c = unitsOf(b, gem.x + 0.5, gem.y + 0.5);
    label(g, build.sockets[i].face, c.x, c.y + 1, 17, sockets[i].can ? ivory : '#b8a8bc', 22);
    const seal = seals[i];
    if (seal && !reelLook(s, i).spinning) {
      const q = unitsOf(b, w.x + shakes[k].dx + w.w / 2, w.y + shakes[k].dy + SEAL_H / 2);
      label(g, sealWord(seal), q.x, q.y + 1, 16, sealInk(seal)[1], l.windows[k].w - 4);
    }
  });
  if (pedal?.lit) pedalText(g, b, l.store, pedal);
  if (s.ready) keyText(g, b, key.x, key.y, 'R');

  // The Rite: what R casts once it can, and the recipe a held one still wants.
  const t = l.castLabel;
  const name = rite?.ready ? rite.name : build.finishers[s.hand.lead];
  const chips = rite && !rite.ready ? recipeChips(l, rite) : [];
  if (s.ready && !(l.portrait && chips.length))
    outlined(g, name, l.portrait ? t.x + t.w : t.x, l.portrait || !chips.length ? t.y + t.h / 2 : t.y + 14, 20, rite?.ready ? HAZARD : colorOf(s.hand.lead), t.w, l.portrait ? 'right' : 'left');
  chips.forEach((r, k) => {
    g.globalAlpha = rite!.lit[k] ? 1 : 0.55;
    g.fillStyle = rite!.lit[k] ? STEEL[3] : IRON[0];
    g.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    drawSigil(g, rite!.recipe[k] as Rune, r.x + r.w / 2, r.y + r.h / 2, r.w, { tier: 'bold', crop: 'screen' });
  });
  g.globalAlpha = 1;

  // The hand: what he hits for, always, and the hand's name as it lands and while its load climbs.
  if (anySpinning(s) || s.offer || s.hand.count <= 0) return;
  const landed = Math.max(s.changedAt ?? -9, ...(s.reels ?? []).map((r) => r?.stop ?? -9));
  const tag = strainTagOf(v);
  const named = s.t - landed <= HAND_S || tag?.state === 'ramp';
  const punch = handPunch(s, motion),
    pw = powerOf(v);
  const text = named ? s.hand.name : 'Power';
  const c = !named || s.hand.name === 'Rainbow' ? ivory : colorOf(s.hand.lead),
    size = named ? 26 : 19;
  const w1 = textW(g, text, size),
    w2 = textW(g, pw.text, 24),
    w3 = pw.full ? textW(g, pw.full, 20) + 20 : 0,
    x0 = l.hand.x + l.hand.w / 2 - (w1 + 10 + w2 + w3) / 2,
    y = l.hand.y + l.hand.h / 2;
  g.save();
  g.translate(x0 + w1 / 2, y);
  g.scale(punch.scale, punch.scale);
  outlined(g, text, 0, 0, size, punch.flash > 0.5 ? ivory : c, w1);
  g.restore();
  outlined(g, pw.text, x0 + w1 + 10, y + 1, 24, gold, w2, 'left');
  if (pw.full) {
    const ax = x0 + w1 + 10 + w2 + 6;
    g.fillStyle = HEAT;
    g.beginPath();
    g.moveTo(ax, y - 5);
    g.lineTo(ax + 8, y + 1);
    g.lineTo(ax, y + 7);
    g.fill();
    outlined(g, pw.full, ax + 13, y + 1, 20, HEAT, w3, 'left');
  }
}

/** The whole HUD over the presented world. `power` is the rider's own (3 s). */
export function overlay(g: G, state: State, l: Layout, power: number, motion: number, chip: CoachChip | null = null, world?: HudWorld) {
  const s = (world ? { ...state, t: hudTime(state, world.t) } : state) as HudState;
  setFloor(l.minFont);
  const offer = offerOf(s);
  // The reels' answer in the world goes under the parts: nothing dims or covers a number.
  drawReelWorld(g, s, l, motion, world?.hero ?? null);
  const titled = deathTitle(g, s, l, motion);
  top(g, s, l, power, chip, motion, titled || !!offer || s.sheet);
  foot(g, s, l, motion);
  buildStrip(g, s, l, motion);
  focus(g, s, l);
  deckWash(g, s, l, motion);
  if (offer) offerTray(g, s, offer, l, motion);
  else if (s.sheet) buildSheet(g, s, l);
}
