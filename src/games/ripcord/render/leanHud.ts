import type { State } from '../sim/game';
import * as build from '../sim/build';
import type { Rune } from '../sim/types';
import type { CoachChip } from './coach';
import { gold, ivory, red } from './art';
import { artOf, dim, gridBand, inked, label, layerRes, mint, outlined, setFloor, textW, unitAfter, unitsOf } from './hudKit';
import { bannerOf, deathTitle, digits, focus, HAND_NAMES, healthArt, hudTime, medallionArt, offerOf, offerTray, riteFrames, riteOf, stakesOf, stripArt, type HudState, type HudWorld, type LooseCue, type RiteHint } from './hud';
import { REEL_ORDER, type LeanLayout, type Rect } from './layout';
import { DECK_SS, anySpinning, drawCabinet, gemOf, handPunch, reelLook, type SocketState } from './reels';
import { deckWash, drawReelWorld } from './reelWorld';
import { HAZARD, IRON, PixelLayer, STEEL, mix, px } from './reelsArt';
import { colorOf, drawSigil } from './sigils';
import { HEAT, keyArt, keyText, pedalArt, pedalText, platesArt, raceArt, riteSparks, strainArt, trackStrain } from './v8Hud';
import { askParts, nextSuits, pedalOf, powerOf, raceOf, sealsOf, strainTagOf, v8Of, type AskPart } from './v8View';

// RIPCORD's HUD under the v8 rules: no bands. The world runs to every edge and these parts float on it, each one only
// while it says something. Always up: the effort strip, the ask (the Demand's sigil, its clock and the suit after it,
// live watts and cadence against the target, the strain tag while a hand loads you), the ride's clock, the race and the
// four reels with their bank. Only when they matter: the health bar (after a hit, until it is whole again), one line of
// words under the ask (a warning, a lesson, where you are), the hand's name as it lands, L, and the Rite's recipe.
// layout.leanLayout places them, v8View.ts decides what they say.

type G = CanvasRenderingContext2D;
const topLayer = new PixelLayer(),
  footLayer = new PixelLayer();
export function disposeLean() {
  topLayer.release();
  footLayer.release();
}

/** Seconds the hand's caption stands after a landing, a place's name after arriving, the health bar after it is whole. */
const HAND_S = 3,
  SAY_S = 3.5,
  WHOLE_S = 4;

/* ------------------------------------------------------------------ the top */

const NUM = 27,
  SMALL = 18,
  ARROW_W = 16;
/** A solid arrow (which way to move a number), in design units. */
function arrow(g: G, x: number, y: number, dir: 1 | -1, c: string) {
  for (const [dy, col] of [[2, IRON[0]], [0, c]] as const) {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x, y + dy + 6 * dir);
    g.lineTo(x + 12, y + dy + 6 * dir);
    g.lineTo(x + 6, y + dy - 6 * dir);
    g.fill();
  }
}
/** "152/148 W": the live number large, then the target; off it, an arrow takes the slash's place. */
function part(g: G, a: AskPart, x: number, cy: number, slot: number, on: boolean, tail: string) {
  const c = a.move ? (on ? red : gold) : on || a.live === '' ? mint : ivory;
  inked(g, a.live, x + slot, cy, NUM, c, slot, 'right');
  const tx = x + slot + 2;
  if (a.move) arrow(g, tx + 2, cy, a.move, c);
  else if (tail.startsWith('/')) inked(g, '/', tx + 3, cy + 1, SMALL, ivory, ARROW_W, 'left');
  inked(g, tail.replace(/^\//, ''), tx + (tail.startsWith('/') || a.move ? ARROW_W : 4), cy + 1.5, SMALL, a.move ? c : ivory, 200, 'left');
}

/** What the top says once when it changes: the place on arriving, an arena's phase as it turns (renderer state). */
const said = { key: '', at: -9 };
function sayOf(s: HudState, verb: string): { text: string; sub: string } | null {
  const place = (s.stage as { label?: string }).label ?? s.stage.name;
  const key = s.stage.index + '|' + verb;
  if (key !== said.key || s.t < said.at) {
    said.key = key;
    said.at = s.t;
  }
  if (s.t - said.at >= SAY_S) return null;
  return verb ? { text: verb, sub: '' } : { text: place, sub: s.objective?.verb ?? '' };
}
const whole = { at: -9 };

function top(g: G, s: HudState, l: LeanLayout, power: number, chip: CoachChip | null, motion: number, quiet: boolean) {
  const v = v8Of(s)!;
  const b = gridBand(l, 0, 0);
  const h = Math.max(l.ask.y + l.ask.h, l.health.y + l.health.h, l.race.y + l.race.h) + 6;
  const band = artOf(b, { x: 0, y: 0, w: l.W, h });
  const p = topLayer.ensure(band.w + band.x, band.h + band.y, layerRes(g, b, 1));
  const cue = s.cue as unknown as LooseCue;
  const easy = cue.kind === 'easy' || (s.seg?.pace ?? cue.seg?.pace) === 'easy';
  const ask = askParts(v, cue, power, easy),
    tag = strainTagOf(v),
    next = nextSuits(v),
    stakes = stakesOf(s),
    race = raceOf(v, stakes?.blind?.state ?? 'open', s.ready);

  // The pill's parts, measured left to right. Its left end stays put: only the target of a number to move, the tag and
  // the next suit change its length.
  const y = l.ask.y + l.ask.h / 2;
  const clock = digits(next.inS ?? s.stage.len - s.sec),
    after = next.suits[0] ?? null;
  const wTail = (ask.watts.target.startsWith('≤') ? ' ' : '/') + ask.watts.target,
    rTail = ask.rpm.move ? '/' + ask.rpm.target : ' rpm';
  const wSlot = textW(g, '000', NUM),
    rSlot = textW(g, ask.rpm.live.length > 2 ? '000' : '00', NUM);
  const tailW = (t: string, move: number) => 2 + (t.startsWith('/') || move ? ARROW_W : 4) + textW(g, t.replace(/^\//, ''), SMALL);
  const sig = 30;
  let x = 7 + (v.demand ? sig + 7 : 5);
  const at = { clock: x, after: 0, watts: 0, tag: 0, rpm: 0 };
  x += Math.max(textW(g, '0:00', 20), textW(g, clock, 20)) + 4;
  at.after = x;
  x += (after ? 34 : 0) + 12;
  at.watts = x;
  x += wSlot + tailW(wTail, ask.watts.move) + 10;
  if (tag) {
    at.tag = x;
    x += 66 + 10;
  }
  at.rpm = x + 2;
  const still = at.rpm + rSlot + tailW(' rpm', 0) + 12;
  const full = at.rpm + rSlot + tailW(rTail, ask.rpm.move) + 12;
  const x0 = l.portrait ? l.ask.x : Math.max(l.ask.x, Math.min(l.W / 2 - still / 2, l.ask.x + l.ask.w - full));
  const pill: Rect = { x: x0, y: l.ask.y, w: Math.min(full, l.ask.w), h: l.ask.h };

  if (stakes && (stakes.dying || stakes.health < 0.995)) whole.at = s.t;
  else if (s.t < whole.at) whole.at = -9;
  const hurt = !!stakes && s.t - whole.at < WHOLE_S;
  if (p) {
    stripArt(p, s, l, b);
    const r = artOf(b, pill);
    const rim = ask.on ? '#5fbf98' : ask.watts.move && cue.on ? red : gold;
    p.globalAlpha = 0.78;
    px(p, r.x + 1, r.y, r.w - 2, r.h, IRON[0]);
    px(p, r.x, r.y + 1, r.w, r.h - 2, IRON[0]);
    p.globalAlpha = 1;
    px(p, r.x + 2, r.y + r.h - 1, r.w - 4, 1, rim);
    px(p, r.x + 1, r.y + r.h - 2, 1, 1, rim);
    px(p, r.x + r.w - 2, r.y + r.h - 2, 1, 1, rim);
    if (tag) strainArt(p, artOf(b, { x: x0 + at.tag, y: y - 13, w: 66, h: 26 }), tag, s.t, motion);
    if (hurt) healthArt(p, s, stakes!, artOf(b, l.health), motion);
    if (race) {
      raceArt(p, artOf(b, l.race), race, s.t, motion);
      if (race.arena && !race.text) platesArt(p, artOf(b, l.gap), race);
    }
    topLayer.blit(g, b.ox, b.oy, (band.w + band.x) / b.k, (band.h + band.y) / b.k);
  }
  if (v.demand) drawSigil(g, v.demand, x0 + 7 + sig / 2, y, sig, { tier: 'bold' });
  inked(g, clock, x0 + at.clock, y + 0.5, 20, gold, 70, 'left');
  if (after) {
    g.fillStyle = dim;
    g.beginPath();
    g.moveTo(x0 + at.after, y - 5);
    g.lineTo(x0 + at.after + 6, y);
    g.lineTo(x0 + at.after, y + 5);
    g.fill();
    drawSigil(g, after, x0 + at.after + 20, y, 22, { tier: 'bold', crop: 'screen' });
  }
  part(g, ask.watts, x0 + at.watts, y, wSlot, cue.on, wTail);
  part(g, ask.rpm, x0 + at.rpm, y, rSlot, cue.on, rTail);
  if (tag) inked(g, tag.text, x0 + at.tag + 33, y - (tag.fill > 0 ? 1 : 0), 19, tag.state === 'slack' ? STEEL[3] : ivory, 60);

  outlined(g, digits((s as unknown as { duration: number }).duration - s.t), l.clock.x, l.clock.y + l.clock.h / 2, 20, ivory, l.clock.w, 'left');
  if (race?.text) {
    const c = race.good === false || race.good === null ? HAZARD : mint;
    const uw = race.unit ? textW(g, race.unit, 18) + 2 : 0,
      nw = Math.min(textW(g, race.text, 26), l.gap.w - uw),
      gx = l.gap.x + l.gap.w - uw - nw,
      gy = l.gap.y + l.gap.h / 2;
    outlined(g, race.text, gx, gy, 26, c, nw, 'left');
    if (race.unit) unitAfter(g, race.unit, gx + nw + 2, gy + 3, 18, c);
  }

  // One line of words: a warning or a prize, else a lesson, else where he is and what is asked of him there.
  const say = sayOf(s, race?.arena ? race.verb : '');
  if (quiet) return;
  const banner = bannerOf(s),
    cx = l.status.x + l.status.w / 2,
    cy = l.status.y + l.status.h / 2;
  if (banner) {
    outlined(g, banner.text, cx, cy, 22, banner.color, l.status.w);
    if (banner.fill !== undefined) {
      g.fillStyle = IRON[0];
      g.fillRect(cx - 82, cy + 15, 164, 7);
      g.fillStyle = mint;
      g.fillRect(cx - 80, cy + 17, 160 * Math.max(0, Math.min(1, banner.fill)), 3);
    }
  } else if (chip) outlined(g, chip.text, cx, cy, 20, gold, l.status.w);
  else if (say) {
    const w1 = Math.min(textW(g, say.text, 22), l.status.w * 0.6),
      w2 = say.sub ? Math.min(textW(g, say.sub, 18), l.status.w * 0.38) : 0,
      sx = cx - (w1 + (w2 ? 14 + w2 : 0)) / 2;
    outlined(g, say.text, sx, cy, 22, ivory, w1, 'left');
    if (w2) outlined(g, say.sub, sx + w1 + 14, cy + 1, 18, gold, w2, 'left');
  }
}

/* ------------------------------------------------------------------ the foot */

/** A held Rite's recipe, clockwise, beside the medallion: lit where a sigil already sits. */
export function recipeChips(l: LeanLayout, rite: RiteHint): Rect[] {
  const size = 24,
    gap = 9,
    n = rite.recipe.length,
    w = n * size + (n - 1) * gap,
    t = l.castLabel;
  const x0 = l.portrait ? t.x + t.w - w : t.x,
    y = l.portrait ? t.y + (t.h - size) / 2 : t.y + t.h - size - 2;
  return rite.recipe.map((_, k) => ({ x: x0 + k * (size + gap), y, w: size, h: size }));
}

function foot(g: G, s: HudState, l: LeanLayout, motion: number) {
  const v = v8Of(s)!;
  // (room round the parts for the sets' rings and the medallion's teeth)
  const region: Rect = { x: l.foot.x - 14, y: l.foot.y - 34, w: l.foot.w + 28, h: l.H - l.foot.y + 34 };
  const b = gridBand(l, region.x, region.y);
  const band = artOf(b, region);
  const p = footLayer.ensure(band.w + band.x, band.h + band.y, layerRes(g, b, DECK_SS));
  const jp = (s as { jackpot?: { at: number; fire: number } | null }).jackpot;
  const seals = sealsOf(v, s.hand.name),
    pedal = pedalOf(v),
    rite = riteOf(s);
  const sockets: SocketState[] = [0, 1, 2, 3].map((i) => {
    const spinning = reelLook(s, i).spinning;
    return {
      can: s.canRoll[i] || (!spinning && !jp && !s.offer && s.cue.moving && s.reserves > 0),
      odds: 0,
      placing: null,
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
    // The bank: three lamps up the cabinet's side, rimmed in the Demand's colour while a wild waits in it.
    const wild = v.wilds > 0 && v.demand ? colorOf(v.demand) : null;
    const lh = Math.floor((rr.h - 2) / 3);
    for (let n = 0; n < 3; n++) {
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
    shakes = drawCabinet(p, s, { box: artOf(b, l.cabinet), windows, order: REEL_ORDER, slim: true }, sockets, motion);
    if (rite && !jp) riteFrames(p, rite, windows, shakes);
    footLayer.blit(g, b.ox, b.oy, (band.w + band.x) / b.k, (band.h + band.y) / b.k);
  }
  windows.forEach((w, k) => {
    const i = REEL_ORDER[k];
    const gem = gemOf({ x: w.x + shakes[k].dx, y: w.y + shakes[k].dy, w: w.w, h: w.h });
    const c = unitsOf(b, gem.x + 0.5, gem.y + 0.5);
    label(g, build.sockets[i].face, c.x, c.y + 1, 17, sockets[i].can ? ivory : '#b8a8bc', 22);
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

  // The hand: its name and what it is worth on this Demand, as it lands and while its load climbs.
  if (anySpinning(s) || s.offer || s.hand.count <= 0) return;
  const landed = Math.max(s.changedAt ?? -9, ...(s.reels ?? []).map((r) => r?.stop ?? -9));
  const tag = strainTagOf(v);
  if (s.t - landed > HAND_S && tag?.state !== 'ramp') return;
  const punch = handPunch(s, motion),
    pw = powerOf(v);
  const text = HAND_NAMES[s.hand.name] ?? s.hand.name;
  const c = s.hand.name === 'Rainbow' ? ivory : colorOf(s.hand.lead);
  const w1 = textW(g, text, 26),
    w2 = textW(g, pw.text, 20),
    w3 = pw.full ? textW(g, pw.full, 20) + 20 : 0,
    x0 = l.hand.x + l.hand.w / 2 - (w1 + 10 + w2 + w3) / 2,
    y = l.hand.y + l.hand.h / 2;
  g.save();
  g.translate(x0 + w1 / 2, y);
  g.scale(punch.scale, punch.scale);
  outlined(g, text, 0, 0, 26, punch.flash > 0.5 ? ivory : c, w1);
  g.restore();
  outlined(g, pw.text, x0 + w1 + 10, y + 1, 20, ivory, w2, 'left');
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
export function leanOverlay(g: G, state: State, l: LeanLayout, power: number, motion: number, chip: CoachChip | null = null, world?: HudWorld) {
  const s = (world ? { ...state, t: hudTime(state, world.t) } : state) as HudState;
  setFloor(l.minFont);
  trackStrain(v8Of(s), s.t);
  const offer = offerOf(s);
  // The reels' answer in the world goes under the parts: nothing dims or covers a number.
  drawReelWorld(g, s, l, motion, world?.hero ?? null);
  const titled = deathTitle(g, s, l, motion);
  top(g, s, l, power, chip, motion, titled || !!offer);
  foot(g, s, l, motion);
  focus(g, s, l);
  deckWash(g, s, l, motion);
  if (offer) offerTray(g, s, offer, l, motion);
}
