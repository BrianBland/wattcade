import { FINALE_DELAY } from './run/finale';
import type { State } from '../sim/game';
import type { RunView } from '../sim/lobby';
import type { StakesView } from '../sim/stakes';
import type { Card, CourseWindow, OfferKind, Pace, Rune, Soul } from '../sim/types';
import { RING, recipeAt } from '../sim/souls';
import { TIER_NAMES } from '../sim/overkill';
import { offerDirections, REEL_ORDER, type Layout, type Rect } from './layout';
import { artOf, body, drop, inked, label, mint, skull, textW, type Band } from './hudKit';
import { drawBadge } from './icons';
import { clamp01, colors, disc, ink, ivory, gold, red, poly } from './art';
import { colorOf, drawSigil } from './sigils';
import { decidingOf, reelLook, ring1, type Win } from './reels';
import { haloDrive, type HeroMark } from './reelWorld';
import { HAZARD, STEEL, IRON, dot, drawRune, mix, px, ring } from './reelsArt';

// The HUD's parts (leanHud.ts lays them out and draws the rest): the effort strip, the health bar, the Rite medallion,
// the reels' focus, the card tray and the stakes' titles. Painted in art pixels at the world stage's pixel size and
// scaled up crisp; text stays sharp on top.

type G = CanvasRenderingContext2D;
export type HudState = State & { coach?: string | null; run?: RunView };
const AHEAD = 120;

/* ------------------------------------------------------------------ view model */

type OfferCard = Pick<Card, 'name' | 'short' | 'icon' | 'rarity'> & { family?: Soul };
type OfferView = { kind: OfferKind; options: OfferCard[]; preselect: number; until: number; at?: number; prices?: readonly number[]; purse?: number };
export type Banner = { text: string; color: string; fill?: number; marks?: number[] };

export const offerOf = (s: HudState): OfferView | null => (s.offer ? { ...s.offer, options: [...s.offer.options] } : null);

export const digits = (seconds: number) => {
  const v = Math.max(0, Math.ceil(seconds));
  return Math.floor(v / 60) + ':' + String(v % 60).padStart(2, '0');
};
const isPush = (s: HudState) => {
  const cue = s.cue;
  if (cue.push) return true;
  const now = s.timeline.find((e) => e.start <= s.t + 1e-6 && s.t + 1e-6 < e.end);
  return !!now?.surge;
};

/** The Rite the deck shows: the one R would cast now, else the held Rite tome closest to sitting in the sockets. */
export type RiteHint = {
  id: string;
  name: string;
  recipe: readonly Rune[];
  /** True when the recipe sits clockwise in the landed sockets (snapshot.rite): R casts it. */
  ready: boolean;
  /** Sockets the recipe runs through, clockwise from its first; `lit[k]` when socket `sockets[k]` holds `recipe[k]`. */
  sockets: number[];
  lit: boolean[];
};
export function riteOf(s: Pick<State, 'slots' | 'rite' | 'tomes'>): RiteHint | null {
  const chain = (start: number, n: number) => Array.from({ length: n }, (_, k) => RING[(RING.indexOf(start as 0) + k) % RING.length] as number);
  if (s.rite?.recipe.length) {
    const at = recipeAt(s.slots, s.rite.recipe);
    if (at >= 0) return { ...s.rite, ready: true, sockets: chain(at, s.rite.recipe.length), lit: s.rite.recipe.map(() => true) };
  }
  let best: RiteHint | null = null,
    bestN = -1;
  for (const t of s.tomes) {
    if (t.kind !== 'rite' || !t.recipe?.length) continue;
    for (const start of RING) {
      const sockets = chain(start, t.recipe.length);
      const lit = sockets.map((i, k) => s.slots[i] === t.recipe![k]);
      const n = lit.filter(Boolean).length;
      if (n > bestN) [best, bestN] = [{ id: t.id, name: t.name, recipe: t.recipe, ready: false, sockets, lit }, n];
    }
  }
  return best;
}

/** The newest effect of `kind` that fired within the last `win` seconds. */
export function recentFx(s: Pick<HudState, 't' | 'fx'>, kind: string, win: number) {
  let best: HudState['fx'][number] | null = null;
  for (const f of s.fx) if ((f.kind as string) === kind && s.t >= f.at && s.t - f.at < win && (!best || f.at > best.at)) best = f;
  return best;
}

/** The stakes' banner, when one outranks everything else: the hanged beat, a new run, a blind paid or missed. */
function stakesBanner(s: HudState): Banner | null {
  const st = s.stakes;
  if (st.dying) return { text: 'Hanged · run ' + st.run + ' lost', color: red };
  if (recentFx(s, 'respawn', 3)) return { text: 'Run ' + st.run + ' · start again', color: ivory };
  if (recentFx(s, 'blind-cleared', 3)) return { text: st.last?.state === 'cleared' ? 'Stripped its ' + st.last.layer : 'Gate made', color: mint };
  return null;
}

/** The one transient line under the header. Rules are taught by coach chips, not here. */
export function bannerOf(s: HudState): Banner | null {
  const top = stakesBanner(s);
  if (top) return top;
  const c = s.cue;
  const prize = s.surgeKind === 'seal' ? s.seal + ' relic' : 'Capture ' + s.prey;
  let text = s.banner,
    color = gold,
    fill: number | undefined;
  if (s.pending) text = 'Rip ×' + s.chain;
  if (s.warning) {
    const tl = s.timeline;
    const next = tl.find((e) => e.start > s.t + 0.5)?.label ?? c.road.next ?? '';
    text =
      (s.warning === 'push' ? prize : next) +
      ' in ' +
      Math.ceil(s.countdown) +
      (c.nextRpm ? ' · ' + c.nextRpm + ' rpm' : '');
  }
  const o = s.overkill;
  if (o?.live) {
    // An effort to overdo: what he averages, and the mark that is next.
    const top = o.marks[2] + (o.marks[2] - o.marks[1]) * 0.5,
      from = o.marks[0] - (o.marks[1] - o.marks[0]) * 1.5,
      at = (n: number) => Math.max(0, (n - from) / Math.max(1, top - from));
    const text = o.tier < 3 ? TIER_NAMES[(o.tier + 1) as 1 | 2 | 3] + ' at ' + o.marks[o.tier as 0 | 1 | 2] + ' ' + o.unit : TIER_NAMES[3] + ' · hold it';
    return { text, color: [gold, '#ffb13d', '#ff7a2f', red][o.tier], fill: at(o.now), marks: o.marks.map(at) };
  }
  if (isPush(s)) {
    text = s.qualified ? 'Earned · ' + prize : 'Bonus · ' + prize;
    fill = s.surge;
  }
  // As every rest begins: a bounty he still owes himself.
  const due = text || s.seg.pace !== 'easy' || s.sec < 2 || s.sec > 7 ? [] : (s.run?.bounties ?? []).filter((b) => b.at < b.need);
  if (due.length) {
    const b = due[s.stage.index % due.length];
    return { text: 'Bounty · ' + b.text + ' · ' + Math.floor(b.at) + '/' + b.need, color: ivory, fill: b.at / b.need };
  }
  return text ? { text, color, fill } : null;
}

/* ------------------------------------------------------------------ drawing kit */

export function panel(g: G, r: Rect, c = ink, cut = 10) {
  const { x, y, w, h } = r;
  poly(g, c, x + cut, y, x + w, y, x + w, y + h - cut, x + w - cut, y + h, x, y + h, x, y + cut);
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
export function rhombus(g: G, x: number, y: number, a: number, b: number, c: string) {
  poly(g, c, x, y - b, x + a, y, x, y + b, x - a, y);
}
/** A ring of `r` art px lit clockwise from the top up to `n` (0..1). */
function progressRing(g: G, cx: number, cy: number, r: number, n: number, on: string, off: string, thick = 2) {
  const r2o = (r + 0.5) ** 2,
    r2i = (r - thick + 0.5) ** 2;
  for (let y = -r - 1; y <= r + 1; y++)
    for (let x = -r - 1; x <= r + 1; x++) {
      const d = x * x + y * y;
      if (d > r2o || d <= r2i) continue;
      const a = (Math.atan2(x, -y) / (Math.PI * 2) + 1) % 1;
      g.fillStyle = a < n ? on : off;
      g.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
    }
}

/* ------------------------------------------------------------------ top bar + strip */

export const PACE: Record<Pace, string> = {
  easy: '#2f7d6a',
  float: '#2f7d6a',
  vo2off: '#2f7d6a',
  warm: '#6c9c4a',
  tempo: '#d7a93e',
  ramp: '#d7a93e',
  under: '#c88a35',
  threshold: '#e5742f',
  over: '#e5742f',
  grind: '#9c4a33',
  spin: '#4cc3cf',
  pyramid: '#4cc3cf',
  vo2on: '#d9364f',
  sprint: '#ff3054',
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

/** The effort strip in art px: pace blocks, surge flags and the now notch. */
export function stripArt(p: G, s: HudState, l: Layout, b: Band) {
  const r = artOf(b, l.timeline);
  px(p, r.x, r.y, r.w, r.h, IRON[0]);
  for (const blk of timelineBlocks(s.timeline, s.t, l.timeline)) {
    const x0 = Math.round(blk.x0 * b.k),
      x1 = Math.round(blk.x1 * b.k);
    if (x1 - x0 < 1) continue;
    const fill = PACE[blk.pace] ?? '#6f5a78';
    px(p, x0, r.y, x1 - x0 - 1, r.h, blk.now ? fill : mix(fill, IRON[1], 0.3));
    px(p, x0, r.y, x1 - x0 - 1, 1, mix(fill, ivory, blk.now ? 0.4 : 0.15));
    if (blk.surge) {
      px(p, x0, r.y, x1 - x0 - 1, 1, gold);
      px(p, x0, r.y - 2, 1, r.h + 2, red);
      px(p, x0 + 1, r.y - 2, 2, 2, red);
    }
  }
  const nx = Math.round((l.timeline.x + 16) * b.k);
  px(p, nx, r.y - 1, 1, r.h + 1, ivory);
  px(p, nx - 1, r.y - 2, 3, 1, ivory);
}

/* ------------------------------------------------------------------ stakes */

/** The health bar's damage trail: holds where a hit left it for a beat, then drains to the health (renderer state). */
const trail = { hp: 1, t: -1 };
export function trailOf(t: number, hp: number, hurtAt: number): number {
  if (t < trail.t || t - trail.t > 1 || hp >= trail.hp) trail.hp = hp;
  else if (t - hurtAt > 0.35) trail.hp = Math.max(hp, trail.hp - (t - trail.t) * 0.9);
  trail.t = t;
  return trail.hp;
}
/**
 * The hero's health (art px): a segmented crimson bar behind a skull. A hit leaves an ivory chunk that holds, then
 * drains dark; a heal sparks amber at the bar's end (Maw's devour heals); low health beats; the hanged beat empties it.
 */
export function healthArt(p: G, s: HudState, st: StakesView, r: Win, motion: number) {
  const hp = st.dying ? 0 : clamp01(st.health);
  const tr = trailOf(s.t, hp, st.hurtAt);
  const hurt = st.hurtAt >= 0 && s.t >= st.hurtAt && s.t - st.hurtAt < 0.22;
  const low = hp > 0 && hp < 0.3;
  px(p, r.x - 1, r.y - 1, r.w + 2, r.h + 2, hurt ? red : IRON[0]);
  px(p, r.x, r.y, r.w, r.h, IRON[0]);
  let bx = r.x + 1;
  if (r.h >= 4) {
    const blink = st.dying ? (motion ? Math.floor(s.t * 6) % 2 === 0 : true) : low && motion ? Math.floor(s.t * 3) % 2 === 0 : true;
    skull(p, r.x + 1, r.y + Math.floor((r.h - 4) / 2), blink ? red : '#3a0c16');
    bx = r.x + 8;
  }
  const by = r.y + 1,
    bw = r.x + r.w - 1 - bx,
    bh = r.h - 2;
  px(p, bx, by, bw, bh, '#2a0a12');
  if (tr > hp) px(p, bx, by, Math.round(bw * tr), bh, s.t - st.hurtAt < 0.35 ? ivory : '#7a1424');
  const beat = low && motion ? 0.5 + 0.5 * Math.sin(s.t * 9) : 0;
  const w = Math.round(bw * hp);
  px(p, bx, by, w, bh, beat > 0.5 ? '#ff6078' : red);
  px(p, bx, by, w, 1, '#ff9aa8');
  if (bh > 2) px(p, bx, by + bh - 1, w, 1, '#a8102c');
  for (let k = 1; k < 10; k++) px(p, bx + Math.round((bw * k) / 10), by, 1, bh, IRON[0]);
  if (st.healAt >= 0 && s.t >= st.healAt && s.t - st.healAt < 0.5) {
    const q = (s.t - st.healAt) / 0.5;
    for (let k = 0; k < 4; k++) {
      const sx = bx + w - 1 - ((k * 3 + Math.floor(q * 6)) % 7);
      if (sx >= bx) px(p, sx, by - (k % 2), 1, 1, k % 2 ? colors.Maw : ivory);
    }
  }
}
/* ------------------------------------------------------------------ deck */

/** A ready Rite rings its sockets on the cabinet: hazard frames round the windows it runs through, numbered clockwise by pips. */
export function riteFrames(p: G, rite: RiteHint, windows: Win[], shakes: { dx: number; dy: number }[]) {
  if (!rite.ready) return;
  rite.sockets.forEach((socket, k) => {
    const w = REEL_ORDER.indexOf(socket as 0);
    if (w < 0) return;
    const r = { ...windows[w], x: windows[w].x + shakes[w].dx, y: windows[w].y + shakes[w].dy };
    ring1(p, r, HAZARD, 1);
    for (let n = 0; n <= k; n++) px(p, r.x + n * 4, r.y + r.h - 1, 2, 2, HAZARD);
  });
}

export function medallionArt(p: G, s: HudState, md: Win, motion: number, jp: { at: number; fire: number } | null | undefined, rite: RiteHint | null = null) {
  const cx = md.x + Math.floor(md.w / 2),
    cy = md.y + Math.floor(md.h / 2),
    R = Math.max(8, Math.floor(Math.min(md.w, md.h) / 2) - 2);
  const ready = s.ready,
    lead = s.hand.lead,
    fill = ready ? 1 : Math.max(0, Math.min(1, s.shadow));
  const shadowFx = s.fx.find((f) => f.kind === 'shadow' && s.t - f.at >= 0 && s.t - f.at < 0.35);
  const spin = jp ? ((s.t - jp.at) / Math.max(0.2, jp.fire - jp.at)) ** 2 * Math.PI * 3 : 0;
  if (ready && motion) {
    const on = Math.floor(s.t * 4) % 2 === 0;
    ring(p, cx, cy, R + 2, on ? STEEL[3] : STEEL[2]);
    p.globalAlpha = 0.5;
    ring(p, cx, cy, R + 3, STEEL[3]);
    p.globalAlpha = 1;
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2 + (motion ? spin : 0);
    const out = shadowFx ? 1 + ((s.t - shadowFx.at) / 0.35) * 0.6 * motion : 1;
    const tx = Math.round(cx + Math.cos(a) * R * out),
      ty = Math.round(cy + Math.sin(a) * R * out);
    const lit = ready || !!jp || i < Math.floor(fill * 10);
    px(p, tx - 1, ty - 1, 3, 3, IRON[0]);
    px(p, tx - 1, ty - 1, 2, 2, lit ? (rite?.ready ? HAZARD : STEEL[3]) : IRON[3]);
  }
  dot(p, cx, cy, R - 3, IRON[0]);
  dot(p, cx, cy, R - 4, ready ? '#2a0f14' : IRON[2]);
  progressRing(p, cx, cy, R - 4, fill, ready ? STEEL[3] : mix(colorOf(lead), IRON[2], 0.35), IRON[1], 1);
  const size = Math.round(R * 1.05);
  // A sitting Rite shows its heart (the recipe's middle rune): R casts that, not the finisher.
  p.globalAlpha = ready || jp ? 1 : 0.5;
  drawRune(p, rite?.ready ? rite.recipe[Math.floor(rite.recipe.length / 2)] : lead, Math.round(cx - size / 2), Math.round(cy - size / 2), size);
  p.globalAlpha = 1;
}

/* ------------------------------------------------------------------ focus */

/**
 * The deciding reel's crawl: the rest of the HUD drains and darkens round holes for the reel and the
 * sockets holding its match (the world's half is `reelWorld.ts`). It lets go over `LET_GO_S` after
 * the reel lands (never in one frame: a snap from dim to lit is a photosensitivity jump), so the
 * payoff plays in full light.
 */
export function focus(g: G, s: HudState, l: Layout) {
  const dec = decidingOf(s);
  if (!dec || dec.d <= 0) return;
  const d = dec.d;
  const pad = 6;
  const wins: Rect[] = [l.reels[dec.index]];
  const match = dec.reel.match;
  for (let i = 0; i < 4; i++) if (i !== dec.index && s.slots[i] === match && !reelLook(s, i).spinning) wins.push(l.reels[i]);
  const holes: Rect[] = [];
  for (const r of wins.map((w) => ({ x: w.x - pad, y: w.y - pad, w: w.w + 2 * pad, h: w.h + 2 * pad })).sort((a, b) => a.x - b.x)) {
    const last = holes[holes.length - 1];
    if (last && r.x <= last.x + last.w) last.w = Math.max(last.w, r.x + r.w - last.x);
    else holes.push(r);
  }
  g.save();
  g.beginPath();
  g.rect(l.deck.x, l.deck.y, l.deck.w, l.deck.h);
  for (const r of holes) g.rect(r.x, r.y, r.w, r.h);
  g.globalCompositeOperation = 'saturation';
  g.fillStyle = 'rgba(128,128,128,' + (0.9 * d).toFixed(3) + ')';
  g.fill('evenodd');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(6,3,12,' + (0.5 * d).toFixed(3) + ')';
  g.fill('evenodd');
  g.restore();
}

/* ------------------------------------------------------------------ offers */

const OFFER_TITLE: Record<OfferKind, string> = {
  aspect: 'Choose an aspect',
  mutation: 'Choose a mutation',
  relic: 'Choose a relic',
  legendary: 'Legendary revealed',
  shop: 'Black market',
  tome: 'Choose a tome',
  forge: 'The Forge',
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

const inset = (r: Rect, d: number): Rect => ({ x: r.x + d, y: r.y + d, w: r.w - 2 * d, h: r.h - 2 * d });
/**
 * A tray card's cyber-metal plate (v6, compact): ink edge, a rim in the card's colour, a lit steel bevel over a dark
 * one, a gunmetal face, hazard teeth in its top corner and two rivets.
 */
function metalPlate(g: G, r: Rect, rim: string, lit: boolean) {
  panel(g, r, IRON[0], 12);
  panel(g, inset(r, 2), rim, 11);
  panel(g, inset(r, 4), IRON[0], 10);
  panel(g, { x: r.x + 4, y: r.y + 4, w: r.w - 9, h: r.h - 9 }, IRON[5], 10);
  panel(g, inset(r, 6), lit ? '#1c2532' : IRON[2], 8);
  const hx = r.x + r.w - 54;
  for (let k = 0; k < 4; k++) poly(g, k % 2 ? IRON[0] : HAZARD, hx + k * 8, r.y + 6, hx + k * 8 + 8, r.y + 6, hx + k * 8, r.y + 13, hx + k * 8 - 8, r.y + 13);
  for (const [x, y] of [[r.x + 12, r.y + r.h - 12], [r.x + r.w - 12, r.y + r.h - 12]]) {
    disc(g, x, y, 3, IRON[0]);
    disc(g, x - 0.5, y - 0.5, 2, STEEL[2]);
  }
}

function cardBack(g: G, r: Rect, family: Soul | undefined, rarity: number) {
  const rim = rarity >= 3 ? gold : family ? colorOf(family) : STEEL[2];
  metalPlate(g, r, rim, false);
  const cx = r.x + r.w / 2,
    cy = r.y + r.h / 2,
    m = Math.min(r.w, r.h);
  // A hazard band across the back and the family's sigil in a socket (a draft card, face down).
  for (let x = r.x + 10; x < r.x + r.w - 18; x += 16) poly(g, HAZARD, x, cy + 8, x + 6, cy + 8, x + 12, cy - 8, x + 6, cy - 8);
  disc(g, cx, cy, m * 0.3, IRON[0]);
  disc(g, cx, cy, m * 0.3 - 3, IRON[3]);
  disc(g, cx, cy, m * 0.3 - 3, rim, 2);
  if (!family || !drawSigil(g, family, cx, cy, m * 0.5)) rhombus(g, cx, cy, m * 0.12, m * 0.12, rim);
}

/** Card face: badge, the direction to press, the name and what it does in a sentence (on two lines if it needs them). */
function cardFace(g: G, r: Rect, card: OfferView['options'][number], dir: 'left' | 'up' | 'right', chosen: boolean, left: number, span: number, portrait: boolean, price?: number, purse?: number) {
  const rim = card.rarity >= 3 ? gold : card.family ? colorOf(card.family) : STEEL[2];
  if (chosen) panel(g, { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 }, HAZARD, 14);
  metalPlate(g, r, rim, chosen);
  const timer = chosen && span > 0;
  const tr = 13,
    tx = r.x + r.w - 10 - tr,
    ty = r.y + 14 + tr;
  if (timer) {
    disc(g, tx, ty, tr + 3, IRON[0]);
    arc(g, tx, ty, tr, left / span, HAZARD, 3);
    label(g, String(Math.max(0, Math.ceil(left))), tx, ty + 1, 16, ivory, 2 * tr);
  }
  if (price !== undefined) {
    // The market: its price in tithes, on a gold tag.
    const text = String(price),
      w = textW(g, text, 20) + 36,
      x = r.x + r.w - w - 2;
    panel(g, { x: x - 3, y: r.y + 2, w: w + 3, h: 29 }, IRON[0], 8);
    panel(g, { x, y: r.y + 4, w: w - 2, h: 24 }, purse === undefined || purse >= price ? gold : STEEL[2], 7);
    label(g, text, r.x + r.w - 13, r.y + 17, 20, IRON[0], 60, 'right');
    if (purse === undefined) rhombus(g, x + 14, r.y + 16, 6, 8, IRON[0]);
    else drop(g, x + 14, r.y + 16, 6, '#8d0f22');
  }
  const meta = { family: card.family, name: card.name, rarity: card.rarity };
  const dirText = ARROW[dir] + ' ' + dir;
  if (!portrait) {
    const bx = r.x + 48,
      by = r.y + r.h / 2;
    disc(g, bx, by, 40, IRON[0]);
    drawBadge(g, card.icon, bx, by, 36, meta);
    const x = r.x + 94,
      max = r.x + r.w - 12 - x;
    label(g, dirText, x, r.y + 22, 16, chosen ? HAZARD : STEEL[3], max - (timer ? 2 * tr + 8 : 0), 'left');
    inked(g, card.name, x, r.y + 48, 21, ivory, max, 'left');
    body(g, card.short, x, r.y + 84, 18, STEEL[4], max, 'left');
    return;
  }
  const bx = r.x + 44,
    by = r.y + 46;
  disc(g, bx, by, 37, IRON[0]);
  drawBadge(g, card.icon, bx, by, 33, meta);
  label(g, dirText, r.x + 88, r.y + 26, 16, chosen ? HAZARD : STEEL[3], r.w - 92 - (timer ? 2 * tr + 12 : 0), 'left');
  inked(g, card.name, r.x + r.w / 2, r.y + 98, 20, ivory, r.w - 16);
  body(g, card.short, r.x + r.w / 2, r.y + 132, 18, STEEL[4], r.w - 20);
}

/**
 * The card tray (v6): the offer deals out of the reel cabinet into compact cards docked at the top of the play band.
 * The world under and round them stays fully lit (no veil: the hero keeps fighting below). Only the tray's own rail is
 * shaded, so its title reads over a bright sky.
 */
export function offerTray(g: G, s: HudState, o: OfferView, l: Layout, motion: number) {
  const age = o.at === undefined ? DEAL_S : Math.max(0, s.t - o.at);
  const dealt = age >= DEAL_S || !motion;
  const n = Math.min(3, o.options.length);
  const rects = l.choicesFor(n),
    dirs = offerDirections(n);
  const span = o.at === undefined ? 0 : o.until - o.at;
  const left = Math.max(0, o.until - s.t);
  // The rail: steps in over three frames (no fade from black), never wider than the tray.
  const k = motion ? Math.min(1, Math.ceil((age / 0.1) * 3) / 3) : 1;
  g.save();
  g.globalAlpha = k * 0.62;
  panel(g, l.tray, IRON[0], 12);
  g.globalAlpha = k;
  const title = OFFER_TITLE[o.kind] ?? 'Choose';
  if (o.prices) {
    // What he has to spend.
    const x = l.offerTitle.x + 4 + textW(g, title, 20) + 26,
      y = l.offerTitle.y + l.offerTitle.h / 2;
    if (o.purse === undefined) rhombus(g, x, y, 7, 9, gold);
    else drop(g, x, y, 7);
    inked(g, (o.purse ?? s.build.tithes) + ' to spend', x + 14, y, 18, ivory, 160, 'left');
  }
  inked(g, title, l.offerTitle.x + 4, l.offerTitle.y + l.offerTitle.h / 2, 20, gold, l.offerTitle.w - 4, 'left');
  label(g, n >= 3 ? 'Tap or ← ↑ →' : 'Tap or ← →', l.offerHint.x + l.offerHint.w - 4, l.offerHint.y + l.offerHint.h / 2, 15, ivory, l.offerHint.w - 4, 'right');
  g.restore();
  // The deal starts from the reel cabinet in the deck.
  const from = { x: l.cabinet.x + l.cabinet.w / 2, y: l.cabinet.y + l.cabinet.h / 2 };
  rects.forEach((r, i) => {
    const card = o.options[i];
    const d = dealOf(age, i, motion);
    if (d.alpha <= 0) return;
    const e = easeOutBack(d.fly);
    const cx = from.x + (r.x + r.w / 2 - from.x) * e,
      cy = from.y + (r.y + r.h / 2 - from.y) * e;
    const sc = 0.25 + 0.75 * Math.min(1, d.fly * 1.2);
    const spin = (1 - d.fly) * (i - (n - 1) / 2) * 0.6;
    const sx = Math.max(0.02, Math.abs(Math.cos(d.flip * Math.PI)));
    g.save();
    g.globalAlpha *= d.alpha;
    g.translate(cx, cy);
    g.rotate(spin);
    g.scale(sc * sx, sc);
    g.translate(-(r.x + r.w / 2), -(r.y + r.h / 2));
    if (d.flip < 0.5) cardBack(g, r, card.family, card.rarity);
    else {
      cardFace(g, r, card, dirs[i], i === o.preselect && dealt, left, span, l.portrait, o.prices?.[i], o.purse);
      // A glint as each card turns face up (steel, small: the card only).
      if (d.flip < 1 && motion) {
        g.globalAlpha *= 0.6 * (1 - d.flip);
        panel(g, r, STEEL[4], 12);
      }
    }
    g.restore();
  });
}

/* ------------------------------------------------------------------ the hanged beat */

/** A blind's outcome title holds this long (the gate's beat and its lift), and the ending's at daybreak. */
const KEEP_S = 1.8,
  ENDING_S = 4.5;
/** Seconds into its fate's beat the ending's caption waits for: the split, the turn. */
const CAPTION_AT: Record<'fallen' | 'crippled' | 'whole', number> = { fallen: 2.4, crippled: 1.6, whole: 1.6 };
const ENDING_TITLE: Record<'fallen' | 'crippled' | 'whole', [string, string, string]> = {
  fallen: ['The War Temple falls', 'Its heart is broken · daybreak', gold],
  crippled: ['The War Temple limps away', 'Its heart held · a dim dawn', ivory],
  whole: ['The War Temple walks away whole', 'The city stays dark', red],
};

/**
 * The stakes' title over the world, only for the beat itself (the world keeps moving under it): HANGED while the hero
 * dies (the cause under it), then the new run's number for 1.6 s. Fades in and out in steps; no flash. True while it shows.
 */
/** An overdone effort's name stands this long (s). */
const OVER_S = 1.9;
export function deathTitle(g: G, s: HudState, l: Layout, motion: number): boolean {
  const st = s.stakes;
  const cx = l.W / 2,
    cy = l.H * 0.3;
  let text = '',
    sub = '',
    c = red,
    age = 0,
    life = 1;
  const keep = st.last && s.t >= st.last.at ? s.t - st.last.at : Infinity;
  // (v6: from endedAt when the sim sends it: its fx expire long before the delayed caption)
  const end = st.ending ? (st.endedAt != null ? { at: st.endedAt } : recentFx(s, 'ending', ENDING_S + KEEP_S)) : null;
  // (the ending waits for a finale gate's beat that resolved with it)
  const gateEnd = end ? (st.last && Math.abs(st.last.at - end.at) < 0.5 ? st.last.at + KEEP_S : end.at) : Infinity;
  // v6: the caption follows its fate on the road (the fall, the turn to limp off, the turn to stride off), never first
  const endAt = end && st.ending && st.endedAt != null ? Math.max(gateEnd, st.endedAt + FINALE_DELAY + CAPTION_AT[st.ending]) : gateEnd;
  let size = l.portrait ? 54 : 64;
  if (st.dying) {
    text = 'Hanged';
    sub = 'Run ' + st.run + ' is lost';
    age = s.t - st.dying.at;
    life = Math.max(0.4, st.dying.until - st.dying.at);
  } else if (recentFx(s, 'respawn', 1.6)) {
    const f = recentFx(s, 'respawn', 1.6)!;
    text = 'Run ' + st.run;
    sub = st.deaths === 1 ? '1 death this ride' : st.deaths + ' deaths this ride';
    c = ivory;
    age = s.t - f.at;
    life = 1.6;
  } else if (recentFx(s, 'overkill', OVER_S)) {
    const f = recentFx(s, 'overkill', OVER_S)!;
    text = TIER_NAMES[Math.min(3, f.power) as 1 | 2 | 3];
    sub = s.banner.split(' • ').slice(1).join(' · ') || 'Past the ask';
    c = ['', '#ffb13d', '#ff7a2f', red][Math.min(3, f.power)];
    age = s.t - f.at;
    life = OVER_S;
    size = (l.portrait ? 44 : 52) + 9 * f.power;
  } else if (recentFx(s, 'vault', KEEP_S)) {
    const f = recentFx(s, 'vault', KEEP_S)!;
    text = f.power > 2 ? 'Last vault' : 'Vault open';
    sub = f.power > 2 ? 'Tithes and a relic' : 'Tithes, a wild, full rerolls';
    c = gold;
    age = s.t - f.at;
    life = KEEP_S;
    size = l.portrait ? 36 : 44;
  } else if (st.last && keep < KEEP_S) {
    // A missed gate holds a beat ("Temple keeps its bell"), then rolls up. One he made: the layer comes off.
    const kept = st.last.state === 'failed';
    text = (kept ? 'Temple keeps its ' : 'Stripped its ') + st.last.layer;
    sub = kept ? 'Too late to the gate' : st.temple && st.temple.layers ? st.temple.layers + ' of ' + st.temple.max + ' left on the War Temple' : 'The War Temple is bare';
    c = kept ? red : mint;
    age = keep;
    life = KEEP_S;
    size = l.portrait ? 36 : 44;
  } else if (st.ending && end && s.t >= endAt && s.t - endAt < ENDING_S) {
    // The War Temple's fate (after the finale gate's own beat and once the giant has shown it): it falls, it limps
    // off, or it walks away whole. A caption under the scene, not a card over it.
    [text, sub, c] = ENDING_TITLE[st.ending];
    age = s.t - endAt;
    life = ENDING_S;
    size = l.portrait ? 32 : 38;
  } else return false;
  // Three steps in, hold, three steps out.
  const k = Math.min(1, Math.ceil(Math.min(age / 0.12, (life - age) / 0.25) * 3) / 3);
  if (k <= 0) return false;
  const sc = motion ? 1 + 0.25 * Math.max(0, 1 - age / 0.12) : 1;
  g.save();
  g.globalAlpha = k;
  g.translate(cx, cy);
  g.scale(sc, sc);
  // A heavy ink rim, so a crimson title still reads over a crimson district.
  g.font = '900 ' + size + 'px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = 9;
  g.strokeStyle = IRON[0];
  g.strokeText(text.toUpperCase(), 0, 0, l.W * 0.8);
  inked(g, text, 0, 0, size, c, l.W * 0.8, 'center', 2);
  inked(g, sub, 0, l.portrait ? 44 : 50, 22, ivory, l.W * 0.8);
  g.restore();
  return true;
}

/* ------------------------------------------------------------------ entry */

/** What the renderer knows about the world this frame: the interpolated render time and the hero's hood. */
export type HudWorld = { t: number; hero: HeroMark | null };

/**
 * The HUD's clock: the render time between sim ticks (so a crawling drum moves every frame), held
 * just short of any reel's stop until the sim has landed it, so nothing shows a result the sim's
 * slots don't hold yet.
 */
export function hudTime(state: Pick<State, 't' | 'reels'>, t: number): number {
  let out = Math.max(state.t, t);
  for (const r of state.reels ?? []) if (r && state.t < r.stop) out = Math.min(out, r.stop - 1e-4);
  return Math.max(state.t, out);
}

/**
 * The reels' tease on the hero's halo (call before the world draws): the tint and the notch it
 * ratchets to, read at the HUD's clock so the halo never lands before the deck does.
 */
export function teaseHalo(
  opts: { haloTint: { c: readonly [number, number, number]; k: number } | null; haloTick: number },
  state: State,
  t: number,
  motion: number,
) {
  const d = haloDrive({ ...state, t: hudTime(state, t) }, motion);
  opts.haloTint = d.tint;
  if (d.tick !== null) opts.haloTick = d.tick;
}
