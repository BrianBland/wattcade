import { FINALE_DELAY } from './run/finale';
import type { State } from '../sim/game';
import type { BuildView, Card, CourseWindow, Objective, OfferKind, Pace, Rune, SnapshotV3Extra, Soul } from '../sim/types';
import { RING, recipeAt, soulOfRune } from '../sim/souls';
import * as build from '../sim/build';
import { cathedralCourse } from '../sim/course';
import { offerDirections, REEL_ORDER, type Layout, type Rect } from './layout';
import type { CoachChip } from './coach';
import { v8Rects } from './layout';
import * as v8h from './v8Hud';
import * as v8v from './v8View';
import { artOf, dim, fontU, gridBand, inked, label, layerRes, mint, setFloor, skull, textW, unitsOf, type Band } from './hudKit';
import { drawBadge, modIcons } from './icons';
import { disc, ink, ivory, gold, red, line, poly } from './art';
import { colorOf, deviceScale, drawSigil } from './sigils';
import { colors } from './art';
import { DECK_SS, anySpinning, decidingOf, drawCabinet, gemOf, handPunch, reelLook, type SocketState, type Win } from './reels';
import { deckWash, disposeReelWorld, drawReelWorld, haloDrive, type HeroMark } from './reelWorld';
import { HAZARD, STEEL, DECK_PX, IRON, PixelLayer, dot, drawRune, mix, plate, px, releaseSprites, ring, rivet, well } from './reelsArt';

// RIPCORD's own HUD: two pixel-art bands and nothing over the world between them. The top bar holds
// the status slot (a banner, a coach chip or the stage and its clock), the ask and the objective,
// over an 8 u effort strip. The deck's hero is the reel cabinet (render/reels.ts), flanked by the
// reroll bank and the wild chip on the left and the hand and the Afterimage on the right. Bands are
// painted in art pixels at the world stage's pixel size and scaled up crisp; text stays sharp on top.
// The snapshot's wave-1 fields (SnapshotV3Extra) are read when present; today's fields fill in otherwise.

type G = CanvasRenderingContext2D;
type Extra = Partial<Omit<SnapshotV3Extra, 'stage' | 'capture'>>;
export type HudState = State & Extra;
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
    /** The hand's form that picked the shape; a compound rides `phases` (its parents' legs) in turn. */
    rune?: Rune;
    phases?: readonly unknown[];
    phase?: number;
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
  /maw|brood|spawn|mimic|wolf|fang|pack|moon|kennel|litter/i.test(name)
    ? 'Maw'
    : /blood|red|conductor/i.test(name)
      ? 'Blood'
      : /volt|storm|thunder|dynamo|copper|supercell/i.test(name)
        ? 'Volt'
        : /siren|amplifier|speaker|bell|choir|sanctuary/i.test(name)
          ? 'Siren'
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
  const teeth = { Maw: 0, Blood: 0, Volt: 0, Siren: 0 };
  for (const v of L.wheel ?? []) teeth[v]++;
  return { cards, teeth, tithes: 0, odds: L.wheel ? oddsFromWheel(s.slots.map(soulOfRune), L.wheel) : s.slots.map(() => 0) };
}

/** The objective card: the set piece's objective, else the War Temple's state. */
export function objectiveOf(s: HudState): Objective | null {
  if (s.objective) return s.objective;
  const L = s as unknown as Loose,
    cue = s.cue as unknown as LooseCue;
  // Elites meter their own armor (sim/boss.ts); combat's armor and wounds are the War Temple's.
  if (s.stage.boss && s.stage.boss !== 'archbishop' && L.boss?.id === s.stage.boss) {
    const a = Math.max(0, Math.min(1, L.boss.armor));
    return { piece: s.stage.piece, verb: a > 0 ? 'Break armor' : 'Finish him', progress: 1 - a, state: 'active' };
  }
  if (s.stage.boss !== 'archbishop' || L.dead) return null;
  // v6: on a ride with blinds the War Temple fight's meter is its heart toll (the blind row), never "Slay"
  if (stakesOf(s)?.temple?.max) return null;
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

/** v4 stakes (sim/stakes.ts), read structurally until the Stakes seam lands: absent = hidden UI. */
export type StakesView = {
  health: number;
  hurtAt: number;
  healAt: number;
  run: number;
  deaths: number;
  dying: { at: number; cause: 'health'; until: number } | null;
  blind: {
    district: number;
    name: string;
    toll: number;
    dealt: number;
    ward: { soul: Soul; rule: 'cancel' | 'double' } | null;
    endsAt: number;
    state: 'open' | 'cleared' | 'failed';
    /** v5b: the War Temple layer paying it strips. */
    layer?: string;
  } | null;
  /** v5b: the last blind resolved (paid: stripped; missed: the Temple keeps it) and the ride's ending. */
  last?: { district: number; layer: string; state: 'cleared' | 'failed'; at: number } | null;
  ending?: 'fallen' | 'crippled' | 'whole' | null;
  /** v6: when the ending was decided (its fate plays on the road from FINALE_DELAY after, run/finale.ts). */
  endedAt?: number | null;
  temple?: { layers: number; max: number; stripped: readonly string[] };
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
type RiteSnap = { rite?: { id: string; name: string; recipe: readonly Rune[] } | null; tomes?: readonly { id: string; name: string; kind: string; recipe?: readonly Rune[] }[] };
export function riteOf(s: Pick<HudState, 'slots'>): RiteHint | null {
  const r = s as RiteSnap;
  const chain = (start: number, n: number) => Array.from({ length: n }, (_, k) => RING[(RING.indexOf(start as 0) + k) % RING.length] as number);
  if (r.rite?.recipe?.length) {
    const at = recipeAt(s.slots, r.rite.recipe);
    if (at >= 0) return { ...r.rite, ready: true, sockets: chain(at, r.rite.recipe.length), lit: r.rite.recipe.map(() => true) };
  }
  let best: RiteHint | null = null,
    bestN = -1;
  for (const t of r.tomes ?? []) {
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

export const stakesOf = (s: Pick<HudState, 't'>): StakesView | null => (s as { stakes?: StakesView | null }).stakes ?? null;
/** The newest effect of `kind` that fired within the last `win` seconds. */
export function recentFx(s: Pick<HudState, 't' | 'fx'>, kind: string, win: number) {
  let best: HudState['fx'][number] | null = null;
  for (const f of s.fx) if ((f.kind as string) === kind && s.t >= f.at && s.t - f.at < win && (!best || f.at > best.at)) best = f;
  return best;
}
/** The blind's ward in words (≤ 18 chars): "Siren cancels", "Blood ×2". */
export const wardText = (w: NonNullable<StakesView['blind']>['ward']) => (w ? w.soul + (w.rule === 'cancel' ? ' cancels' : ' ×2') : '');

/** The stakes' banner, when one outranks everything else: the hanged beat, a new run, a blind paid or missed. */
function stakesBanner(s: HudState): Banner | null {
  const st = stakesOf(s);
  if (!st) return null;
  if (st.dying) return { text: 'Hanged · run ' + st.run + ' lost', color: red };
  if (recentFx(s, 'respawn', 3)) return { text: 'Run ' + st.run + ' · start again', color: ivory };
  if (recentFx(s, 'blind-cleared', 3)) return { text: st.last?.state === 'cleared' ? 'Stripped its ' + st.last.layer : 'Toll paid', color: mint };
  return null;
}

/** The one transient line under the header. Rules are taught by coach chips, not here. */
export function bannerOf(s: HudState): Banner | null {
  const top = stakesBanner(s);
  if (top) return top;
  const L = s as unknown as Loose,
    c = s.cue as unknown as LooseCue;
  const prize = L.surgeKind === 'seal' ? L.seal + ' relic' : 'Capture ' + L.prey;
  let text = L.banner ?? '',
    color = gold,
    fill: number | undefined;
  // (the cathedral's last word; a ride with blinds stages the War Temple's fate instead)
  if (!text && s.stage.index === s.stage.count - 1 && s.sec > 6 && s.sec < 14 && !stakesOf(s)?.temple?.max)
    text = L.dead ? 'War Temple slain' : 'War Temple escaped';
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
    if (L.dead && L.banner === 'War Temple slain') text = L.banner;
  } else if (trial && !trial.won) {
    const wait = trial.start - s.sec;
    const target =
      trial.soul === 'Blood' && !c.erg
        ? trial.watts + ' W'
        : trial.low + (trial.high ? '–' + trial.high : '+') + ' rpm';
    color = colorOf(trial.soul);
    // A compound's trial rides its parents' legs in turn: name the compound and the leg.
    const legs = trial.phases?.length ?? 1;
    const who = legs > 1 ? trial.rune + ' ' + ((trial.phase ?? 0) + 1) + '/' + legs : trial.soul;
    text =
      wait > 0
        ? who + ' bonus in ' + Math.ceil(wait) + ' · ' + target
        : who + ' · ' + target + ' · ' + Math.max(0, Math.ceil(trial.end - s.sec)) + 's';
    fill = trial.progress;
  }
  return text ? { text, color, fill } : null;
}

/* ------------------------------------------------------------------ drawing kit */

function panel(g: G, r: Rect, c = ink, cut = 10) {
  const { x, y, w, h } = r;
  poly(g, c, x + cut, y, x + w, y, x + w, y + h - cut, x + w - cut, y + h, x, y + h, x, y + cut);
}
function framed(g: G, r: Rect, fill: string, edge: string) {
  panel(g, r, edge);
  panel(g, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 }, fill, 9);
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
  g.font = '900 ' + fontU(size) + 'px system-ui, sans-serif';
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
/* ------------------------------------------------------------------ pixel bands */

// One layer per band. Art px per design unit is scale / DECK_PX (DECK_PX is the world stage's PX since v6), and each
// band's origin snaps to a whole art px of the stage's grid (CSS multiples of DECK_PX from the canvas corner), so the
// deck's pixels and the world's pixels are the same size and line up.
const topLayer = new PixelLayer(),
  deckLayer = new PixelLayer();
/** Release the HUD's pixel layers and rune sprites (renderer unmount). */
export function disposeHud() {
  topLayer.release();
  deckLayer.release();
  disposeReelWorld();
  releaseSprites();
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

const PACE: Record<Pace, string> = {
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

/** The effort strip in art px: pace blocks, surge flags, the trial marker and the now notch. */
function stripArt(p: G, s: HudState, l: Layout, b: Band) {
  const r = artOf(b, l.timeline);
  px(p, r.x, r.y, r.w, r.h, IRON[0]);
  for (const blk of timelineBlocks(timelineOf(s), s.t, l.timeline)) {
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
  const L = s as unknown as Loose;
  if (L.trial && !L.trial.won) {
    const at = s.stage.start + L.trial.start;
    if (at >= s.t && at <= s.t + AHEAD) {
      const x = Math.round((l.timeline.x + 16 + ((at - s.t) * (l.timeline.w - 32)) / AHEAD) * b.k);
      px(p, x, r.y - 2, 1, r.h + 2, colorOf(L.trial.soul));
      px(p, x + 1, r.y - 2, 2, 2, colorOf(L.trial.soul));
    }
  }
  const nx = Math.round((l.timeline.x + 16) * b.k);
  px(p, nx, r.y - 1, 1, r.h + 1, ivory);
  px(p, nx - 1, r.y - 2, 3, 1, ivory);
}

/* ------------------------------------------------------------------ stakes */

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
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
function healthArt(p: G, s: HudState, st: StakesView, r: Win, motion: number) {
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
/** The blind's ward badge (art px): a dark socket with the warded soul's sigil, a slash (cancels) or ×2 (counts double). */
function wardArt(p: G, blind: NonNullable<StakesView['blind']>, x: number, y: number, size: number) {
  const R = Math.floor(size / 2),
    cx = x + R,
    cy = y + R;
  dot(p, cx, cy, R, IRON[0]);
  dot(p, cx, cy, R - 1, IRON[2]);
  const w = blind.ward;
  if (!w) {
    // No ward: a hazard-striped gate.
    for (let k = -R; k < R; k += 3) px(p, cx + k, cy - 1, 2, 3, HAZARD);
    return;
  }
  ring(p, cx, cy, R, colorOf(w.soul));
  const sz = Math.max(6, size - 4);
  drawRune(p, w.soul, cx - Math.floor(sz / 2), cy - Math.floor(sz / 2), sz, { crop: 'screen' });
  if (w.rule === 'cancel') {
    for (let k = -R + 2; k <= R - 2; k++) {
      px(p, cx + k, cy - k + 1, 1, 1, IRON[0]);
      px(p, cx + k, cy - k, 1, 1, red);
    }
  } else {
    // ×2 in the corner, pixel glyphs (an x and a 2), hazard yellow on ink.
    const gx = x + size - 7,
      gy = y + size - 5;
    px(p, gx - 1, gy - 1, 9, 7, IRON[0]);
    for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2], [4, 0], [5, 0], [6, 0], [6, 1], [5, 2], [4, 3], [4, 4], [5, 4], [6, 4]]) px(p, gx + dx, gy + dy, 1, 1, HAZARD);
  }
}
/** The toll meter (art px): damage dealt to the gate against the blind's toll. Paid: mint; missed: dried blood. */
function tollArt(p: G, s: HudState, blind: NonNullable<StakesView['blind']>, r: Win, motion: number) {
  const k = clamp01(blind.dealt / Math.max(1, blind.toll));
  const fill = blind.state === 'cleared' || k >= 1 ? mint : blind.state === 'failed' ? '#5a1420' : HAZARD;
  px(p, r.x - 1, r.y - 1, r.w + 2, r.h + 2, IRON[0]);
  px(p, r.x, r.y, r.w, r.h, '#1e1a10');
  const w = Math.round(r.w * k);
  px(p, r.x, r.y, w, r.h, fill);
  px(p, r.x, r.y, w, 1, mix(fill, ivory, 0.5));
  // Hazard teeth on the unpaid part, so the empty bar still reads as a toll.
  for (let x = r.x + w + 1; x < r.x + r.w - 1; x += 4) px(p, x, r.y + r.h - 1, 2, 1, '#4a3a10');
  // The last few seconds: the frame ticks.
  const left = blind.endsAt - s.t;
  if (blind.state === 'open' && left < 10 && left > 0 && motion && Math.floor(left * 4) % 2 === 0) {
    px(p, r.x - 1, r.y - 1, r.w + 2, 1, red);
    px(p, r.x - 1, r.y + r.h, r.w + 2, 1, red);
  }
}

/** The ask's word and target, centred in the plaque. */
function drawAskText(g: G, l: Layout, ask: ReturnType<typeof askOf>, cy: number, color: string) {
  const ww = textW(g, ask.word, 26),
    tw = textW(g, ask.target, 20),
    total = ww + 14 + tw,
    room = l.ask.w - 24;
  const k = Math.min(1, room / total);
  const ax = l.ask.x + l.ask.w / 2 - (total * k) / 2;
  inked(g, ask.word, ax, cy, 26, color, ww * k, 'left');
  inked(g, ask.target, ax + (ww + 14) * k, cy + 1, 20, ivory, tw * k, 'left');
}

function topBar(g: G, s: HudState, l: Layout, chip: CoachChip | null, motion = 1) {
  const b = gridBand(l, 0, 0);
  const band = artOf(b, { x: 0, y: 0, w: l.W, h: l.world.top });
  // (the layer starts at the band's grid origin: a band that starts a fraction in still fits)
  band.w += band.x;
  band.h += band.y;
  const p = topLayer.ensure(band.w, band.h, layerRes(g, b, 1));
  const ask = askOf(s);
  const banner = bannerOf(s);
  const o = objectiveOf(s);
  const head = artOf(b, l.header);
  const st = artOf(b, l.status),
    ob = artOf(b, l.objective),
    ak = artOf(b, l.ask);
  const stakes = stakesOf(s);
  // v8: the race takes the toll's slot, the strain tag and the Demand's sigil the ask's ends (v8Hud.ts).
  const v = v8v.v8Of(s);
  const r8 = v ? v8Rects(l) : null;
  const race = v ? v8v.raceOf(v, stakes?.blind?.state ?? 'open', s.ready) : null;
  const tag = v ? v8v.strainTagOf(v) : null;
  const blind = v ? null : (stakes?.blind ?? null);
  // With a blind open the objective slot leads with the ward badge; the ring gives way (the count stays).
  const badge = blind ? ob.h - 2 : 0;
  const ringR = blind ? 0 : Math.max(4, Math.round(ob.h * 0.32));
  const ringC = { x: ob.x + ringR + 2, y: ob.y + Math.round(ob.h / 2) - 1 };
  const tollR = blind ? artOf(b, { x: l.toll.x + (badge + 3) / b.k, y: l.toll.y, w: l.toll.w - (badge + 3) / b.k, h: l.toll.h }) : null;
  if (p) {
    // Iron band with seams and rivets, a brass rule along its foot.
    px(p, 0, 0, band.w, head.h, IRON[1]);
    px(p, 0, 0, band.w, 1, IRON[2]);
    for (let x = 30; x < band.w - 4; x += 60) {
      px(p, x, 1, 1, head.h - 3, IRON[0]);
      px(p, x + 1, 1, 1, head.h - 3, IRON[2]);
      rivet(p, x - 3, 2);
      rivet(p, x - 3, head.h - 5);
    }
    if (l.portrait) px(p, 0, st.y, band.w, 1, IRON[0]);
    px(p, 0, head.h - 2, band.w, 1, STEEL[2]);
    px(p, 0, head.h - 1, band.w, 1, IRON[0]);
    // The ask: a plaque, mint-rimmed on cue, brass off it.
    plate(p, ak.x, ak.y + 1, ak.w, ak.h - 3, ask.on ? '#14262a' : '#1f1a10', ask.on ? '#5fbf98' : STEEL[3], ask.on ? '#2a5a4a' : STEEL[1], IRON[0]);
    // A banner's fill: a meter along the foot of the status slot (above the health bar when there is one).
    if (banner?.fill !== undefined) {
      const w = st.w - 4;
      const fy = stakes ? artOf(b, l.health).y - 3 : st.y + st.h - 5;
      px(p, st.x, fy, w, stakes ? 1 : 2, IRON[0]);
      px(p, st.x, fy, Math.round(w * Math.max(0, Math.min(1, banner.fill))), stakes ? 1 : 2, mint);
    }
    if (stakes) healthArt(p, s, stakes, artOf(b, l.health), motion);
    if (blind && tollR) {
      wardArt(p, blind, ob.x, ob.y + 1, badge);
      tollArt(p, s, blind, tollR, motion);
    }
    if (r8 && tag) v8h.strainArt(p, b, r8, tag, s.t, motion);
    if (r8 && race) {
      v8h.raceArt(p, b, r8, race, s.t, motion);
      if (!race.text) v8h.platesArt(p, b, r8, race);
    }
    if (o && !blind && !race) {
      const won = o.state === 'won',
        missed = o.state === 'missed';
      dot(p, ringC.x, ringC.y, ringR, IRON[0]);
      progressRing(p, ringC.x, ringC.y, ringR, won ? 1 : o.progress, won ? gold : missed ? dim : mint, IRON[3], 2);
    }
    stripArt(p, s, l, b);
    topLayer.blit(g, b.ox, b.oy, band.w / b.k, band.h / b.k);
  }
  // Text.
  const cy = l.ask.y + l.ask.h / 2 - 1;
  const color = ask.on ? mint : gold;
  if (v && r8) {
    const c = s.cue as unknown as LooseCue;
    v8h.drawAsk(g, s, v, r8, ask, c, c.kind === 'easy' || (s.seg?.pace ?? c.seg?.pace) === 'easy');
  } else drawAskText(g, l, ask, cy, color);
  const sy = stakes ? l.status.y + (l.health.y - l.status.y) / 2 : l.status.y + l.status.h / 2 - (banner?.fill !== undefined ? 3 : 1);
  if (banner) inked(g, banner.text, l.status.x + 2, sy, 20, banner.color, l.status.w - 6, 'left');
  else if (chip) {
    disc(g, l.status.x + 8, sy, 5, gold);
    inked(g, chip.text, l.status.x + 20, sy, 18, ivory, l.status.w - 24, 'left');
  } else {
    const name = (s.stage as { label?: string }).label ?? s.stage.name;
    // (v8: the clock counts to the Demand's next change, and that change's suits stand after it)
    const next = v ? v8v.nextSuits(v) : null;
    const clock = digits(next?.inS ?? s.stage.len - s.sec) + (next ? '' : ' · ' + (s.stage.index + 1) + '/' + s.stage.count);
    const cw = next?.suits.length ? textW(g, clock, 18) + 24 + 12 + next.suits.length * v8h.NEXT_W : 0;
    const nw = Math.min(textW(g, name, 20), next ? l.status.w - Math.max(cw, l.status.w * 0.2) : l.status.w * 0.62);
    inked(g, name, l.status.x + 2, sy, 20, ivory, nw, 'left');
    inked(g, clock, l.status.x + 2 + nw + 12, sy + 1, 18, gold, l.status.w - nw - 18, 'left');
    if (next) v8h.drawNext(g, next.suits, l.status.x + 2 + nw + 12 + textW(g, clock, 18) + 9, sy);
  }
  const cards = buildOf(s).cards;
  const n = Math.min(race ? 2 : 3, cards.length);
  const relicX = l.relics.x + l.relics.w - n * 32;
  const objEnd = l.objective.x + l.objective.w;
  // With a blind the objective's text (else the blind's name and toll) rides the row above the toll meter.
  const oy = blind ? l.objective.y + (l.toll.y - l.objective.y) / 2 : cy + (l.portrait ? l.objective.y + l.objective.h / 2 - cy - 1 : 0);
  const line1 = o ?? (blind ? ({ piece: s.stage.piece, verb: blind.state === 'open' ? (blind.layer ? 'Strip the ' + blind.layer : blind.name) : blind.state === 'cleared' ? 'Stripped' : 'Kept', progress: blind.dealt / Math.max(1, blind.toll), count: [Math.round(blind.dealt), Math.round(blind.toll)] as [number, number], state: blind.state === 'cleared' ? 'won' : blind.state === 'failed' ? 'missed' : 'active' } as Objective) : null);
  if (race && r8) v8h.drawRace(g, r8, race, line1 ? { text: line1.verb, count: line1.count ? line1.count[0] + '/' + line1.count[1] : line1.state === 'won' ? 'Done' : '' } : null);
  else if (line1) {
    const won = line1.state === 'won',
      missed = line1.state === 'missed';
    const c = unitsOf(b, ringC.x, ringC.y);
    if (won && !blind) line(g, gold, 3, c.x - 6, c.y, c.x - 1, c.y + 5, c.x + 7, c.y - 6);
    const count = line1.count ? line1.count[0] + '/' + line1.count[1] : won ? 'Done' : missed ? 'Missed' : Math.round(line1.progress * 100) + '%';
    const tx = blind ? l.objective.x + (badge + 4) / b.k : c.x + ringR / b.k + 10,
      max = objEnd - tx;
    const cw = textW(g, count, 18);
    const vw = Math.min(textW(g, line1.verb, 18), Math.max(20, max - cw - 10));
    inked(g, line1.verb, tx, oy, 18, missed ? dim : ivory, vw, 'left');
    inked(g, count, tx + vw + 10, oy, 18, won ? gold : missed ? dim : mint, Math.max(10, max - vw - 10), 'left');
  }
  const ry = l.relics.y + l.relics.h / 2;
  [...cards]
    .sort((a, c) => (a.kind === 'relic' || a.kind === 'legendary' ? -1 : 0) - (c.kind === 'relic' || c.kind === 'legendary' ? -1 : 0))
    .slice(0, n)
    .forEach((card, i) => drawBadge(g, card.icon, relicX + 16 + i * 32, ry, 13, { family: card.family, name: card.name, rarity: card.rarity }));
}

/* ------------------------------------------------------------------ deck */

const HAND_NAMES: Record<string, string> = { 'Two pair': 'Two pair', Rainbow: 'Rainbow', Pair: 'Pair', Triple: 'Triple', Quartet: 'Quartet' };

function deckBand(g: G, s: HudState, l: Layout, motion: number): Win[] {
  const b = gridBand(l, 0, l.deck.y);
  const band = artOf(b, l.deck);
  band.w += band.x;
  band.h += band.y;
  const p = deckLayer.ensure(band.w, band.h, layerRes(g, b, DECK_SS));
  const L = s as unknown as Loose;
  const jp = (s as { jackpot?: { at: number; fire: number; lead: Soul } | null }).jackpot;
  const v = v8v.v8Of(s);
  const seals = v ? v8v.sealsOf(v, s.hand.name) : null;
  const pedal = v ? v8v.pedalOf(v) : null;
  // (v8 banks captures as wilds: no chip to place by hand)
  const wild = v ? null : (L.capture ?? null);
  const odds = buildOf(s).odds;
  const sockets: SocketState[] = [0, 1, 2, 3].map((i) => {
    const spinning = reelLook(s, i).spinning;
    return {
      // Lit while a reroll is banked: the short gap after a press doesn't grey the whole cabinet.
      can: s.canRoll[i] || (!spinning && !jp && !s.offer && s.cue.moving && (s.reserves > 0 || !!L.placing)),
      odds: odds[i] ?? 0,
      placing: L.placing && L.capture ? L.capture : null,
      struck: s.active === i && s.pulse < 0.18 && !spinning,
      ...(seals ? { seal: seals[i] } : {}),
    };
  });
  const windows = l.windows.map((w) => artOf(b, w));
  const rr = artOf(b, l.reroll),
    sc = artOf(b, l.store),
    hd = artOf(b, l.hand),
    md = artOf(b, l.cast);
  const socketR = Math.max(6, Math.round(hd.h * 0.36));
  const sockC = { x: hd.x + socketR + 4, y: hd.y + Math.round(hd.h / 2) };
  const rolling = anySpinning(s);
  const h = s.hand;
  const rite = riteOf(s);
  let shakes = windows.map(() => ({ dx: 0, dy: 0 }));
  if (p) {
    // The deck: iron with seams and rivets under a brass lip.
    px(p, 0, 0, band.w, band.h, IRON[1]);
    px(p, 0, 0, band.w, 1, IRON[0]);
    px(p, 0, 1, band.w, 1, STEEL[2]);
    px(p, 0, 2, band.w, 1, STEEL[1]);
    px(p, 0, 3, band.w, 1, IRON[0]);
    for (let x = 20; x < band.w; x += 40) {
      px(p, x, 4, 1, band.h - 4, IRON[0]);
      px(p, x + 1, 4, 1, band.h - 4, IRON[2]);
      rivet(p, x - 3, 6);
      rivet(p, x - 3, band.h - 4);
    }
    // Reroll bank: a plate, three lamps that fill as rerolls bank.
    plate(p, rr.x, rr.y, rr.w, rr.h, IRON[2], IRON[4], IRON[0]);
    const lw = Math.floor((rr.w - 10) / 3);
    for (let n = 0; n < 3; n++) {
      const lx = rr.x + 4 + n * (lw + 1),
        ly = rr.y + rr.h - 5;
      px(p, lx, ly, lw, 3, IRON[0]);
      const k = n < s.reserves ? 1 : n === s.reserves ? s.fill : 0;
      if (k > 0) px(p, lx, ly, Math.max(1, Math.round(lw * k)), 2, n < s.reserves ? STEEL[3] : STEEL[2]);
    }
    if (v?.wilds && v.demand) v8h.wildArt(p, rr, v.demand);
    if (pedal) v8h.pedalArt(p, sc, pedal);
    // The wild chip.
    if (wild) {
      const c = colorOf(wild);
      if (L.placing && motion) {
        p.globalAlpha = 0.5 + 0.3 * Math.sin(s.t * 6);
        px(p, sc.x - 1, sc.y - 1, sc.w + 2, sc.h + 2, c);
        p.globalAlpha = 1;
      }
      plate(p, sc.x, sc.y, sc.w, sc.h, L.placing ? '#2a2410' : IRON[2], c, mix(c, IRON[0], 0.6));
      const size = Math.round(Math.min(sc.w - 6, sc.h * 0.5));
      drawRune(p, wild, Math.round(sc.x + (sc.w - size) / 2), sc.y + 3, size);
    }
    // The hand: a sunken plate with the lead soul in a brass socket.
    well(p, hd.x, hd.y, hd.w, hd.h, IRON[0], IRON[3], IRON[0]);
    dot(p, sockC.x, sockC.y, socketR, IRON[1]);
    ring(p, sockC.x, sockC.y, socketR, STEEL[2]);
    ring(p, sockC.x, sockC.y, socketR - 1, STEEL[1]);
    if (v?.heavy) v8h.heavyArt(p, hd, v.heavy.hp / v.heavy.max);
    const punch = handPunch(s, motion);
    if (rolling) {
      // No result while any reel turns: three dots chase in the socket.
      for (let d = 0; d < 3; d++) {
        const lit = motion ? Math.floor(s.t * 8) % 3 === d : d === 1;
        px(p, sockC.x - 5 + d * 4, sockC.y - 1, 2, 2, lit ? STEEL[3] : IRON[3]);
      }
    } else if (h.count > 0) {
      if (punch.flash > 0) {
        p.globalAlpha = punch.flash;
        dot(p, sockC.x, sockC.y, socketR + 1, colorOf(h.lead));
        p.globalAlpha = 1;
        dot(p, sockC.x, sockC.y, socketR - 2, IRON[1]);
      }
      // A lone lead carried by a compound shows the blade's form (hand.form: the fused sigil it swings).
      const form = (h as { form?: Rune | null }).form;
      const souls: Rune[] = h.name === 'Rainbow' ? s.slots.map(soulOfRune) : h.partner ? [h.lead, h.partner] : [form ?? h.lead];
      const size = Math.round(souls.length === 1 ? socketR * 1.25 : souls.length === 2 ? socketR * 0.95 : socketR * 0.8);
      const offs = souls.length === 1 ? [[0, 0]] : souls.length === 2 ? [[-0.42, 0], [0.42, 0]] : [[-0.38, -0.38], [0.38, -0.38], [-0.38, 0.38], [0.38, 0.38]];
      // The socket is its own bezel: the sigils' screens only, so the glyphs get the room.
      souls.forEach((soul, i) => drawRune(p, soul, Math.round(sockC.x + offs[i][0] * socketR * 1.1 - size / 2), Math.round(sockC.y + offs[i][1] * socketR * 1.1 - size / 2), size, { crop: 'screen' }));
    }
    // The Afterimage medallion: ten teeth light as it charges; ready, it glows and asks for the paddle.
    medallionArt(p, s, md, motion, jp, rite);
    if (v) v8h.riteSparks(p, md, v, s.t, motion);
    if (rite) riteArt(p, b, l, rite);
    shakes = drawCabinet(p, s, { box: artOf(b, l.cabinet), windows, order: REEL_ORDER }, sockets, motion);
    if (rite && !jp) riteFrames(p, rite, windows, shakes);
    deckLayer.blit(g, b.ox, b.oy, band.w / b.k, band.h / b.k);
  }
  // Crisp text over the plates.
  const unit = 1 / b.k;
  windows.forEach((w, k) => {
    const i = REEL_ORDER[k];
    const gem = gemOf({ x: w.x + shakes[k].dx, y: w.y + shakes[k].dy, w: w.w, h: w.h });
    const c = unitsOf(b, gem.x + 0.5, gem.y + 0.5);
    label(g, build.sockets[i].face, c.x, c.y + 1, 17, sockets[i].can ? ivory : '#b8a8bc', 22);
  });
  const rcx = l.reroll.x + l.reroll.w / 2;
  if (l.reroll.h < 70) {
    // A slim bank (portrait): the word and the count on one line over the lamps.
    const ry = l.reroll.y + l.reroll.h / 2 - 4;
    inked(g, 'Reroll', l.reroll.x + 8, ry, 17, ivory, l.reroll.w * 0.62, 'left');
    inked(g, String(s.reserves), l.reroll.x + l.reroll.w - 20, ry, 30, s.reserves ? gold : dim, 30);
  } else {
    inked(g, 'Reroll', rcx, l.reroll.y + 16, 17, ivory, l.reroll.w - 10);
    inked(g, String(s.reserves), rcx, l.reroll.y + l.reroll.h / 2 + 4, 34, s.reserves ? gold : dim, l.reroll.w - 10);
  }
  if (wild)
    inked(g, L.placing ? 'Place' : 'Wild', l.store.x + l.store.w / 2, l.store.y + l.store.h - 15, 17, L.placing ? gold : colorOf(wild), l.store.w - 8);
  if (pedal) v8h.pedalText(g, b, v8Rects(l), pedal);
  // The hand's name, only once every reel has landed; a hit punches it in.
  const tx = l.hand.x + (2 * socketR + 10) * unit,
    room = l.hand.x + l.hand.w - tx - 8,
    slim = l.hand.h < 70,
    hy = l.hand.y + l.hand.h * (v ? (slim ? 0.29 : 0.36) : 0.5);
  if (rolling) inked(g, '?', unitsOf(b, sockC.x, sockC.y).x, hy - 16, 22, dim, 30);
  else if (h.count > 0) {
    const punch = handPunch(s, motion);
    const name = HAND_NAMES[h.name] ?? h.name;
    const strong = h.count >= 3 || h.name === 'Two pair';
    const c = h.name === 'Rainbow' ? ivory : colorOf(h.lead);
    g.save();
    g.translate(tx, hy);
    g.scale(punch.scale, punch.scale);
    inked(g, name, 0, 0, v && slim ? 25 : strong ? 32 : 28, punch.flash > 0.5 ? ivory : c, room / punch.scale, 'left');
    g.restore();
  }
  if (v) {
    // v8, the hand's second line: what this hand is worth on the Demand, or what the heavy in the way still takes.
    v8h.drawHandLine(g, v8v.handLine(v, s.t), tx, l.hand.y + l.hand.h * (slim ? 0.7 : 0.75), room, slim ? 18 : 20);
  }
  const ready = s.ready,
    lead = s.hand.lead,
    t = l.castLabel,
    lx = t.x + t.w;
  if (rite) {
    // A held Rite: its name over its clockwise recipe; once the recipe sits in the sockets, R casts it.
    const tall = t.h >= 70;
    riteSigils(g, l, rite);
    inked(g, rite.name, lx, t.y + (tall ? 12 : 13), 20, rite.ready ? HAZARD : dim, t.w, 'right');
    if (ready && (tall || rite.ready)) {
      const say = rite.ready ? 'R casts it' : 'R · ' + build.finishers[lead];
      inked(g, say, lx, t.y + t.h - (tall ? 10 : 14), 18, rite.ready ? HAZARD : gold, t.w, 'right');
    }
  } else {
    inked(g, build.finishers[lead], lx, t.y + t.h / 2 - (ready ? 12 : 0), 20, ready ? colorOf(lead) : dim, t.w, 'right');
    if (ready) inked(g, 'R paddle', lx, t.y + t.h / 2 + 14, 18, gold, t.w, 'right');
  }
  return windows;
}

/**
 * The Rite's recipe chips in the cast label, in design units: right-aligned in the middle row
 * (landscape), or the bottom row (portrait, until the recipe sits: then the reel windows carry it
 * and the row says "R casts it").
 */
export function riteChips(l: Layout, rite: RiteHint): { rects: Rect[]; w: number } {
  const t = l.castLabel,
    tall = t.h >= 70;
  const cs = tall ? 28 : 24,
    gap = 10,
    n = rite.recipe.length;
  const w = n * cs + (n - 1) * gap;
  const cy = tall ? t.y + t.h / 2 + 1 : t.y + t.h - 14;
  const x0 = t.x + t.w - w;
  // Portrait has one row under the name: once the recipe sits, it gives way to "R casts it".
  if (!tall && rite.ready) return { rects: [], w: 0 };
  return { rects: rite.recipe.map((_, k) => ({ x: x0 + k * (cs + gap), y: cy - cs / 2, w: cs, h: cs })), w };
}

/** The recipe chips' plates (art pixels): dark wells rimmed when their sigil sits, chevrons reading clockwise. The sigils go on crisp (riteSigils). */
function riteArt(p: G, b: Band, l: Layout, rite: RiteHint) {
  const { rects } = riteChips(l, rite);
  rects.forEach((r, k) => {
    const a = artOf(b, r);
    const lit = rite.lit[k];
    const rim = lit ? (rite.ready ? HAZARD : STEEL[2]) : IRON[3];
    px(p, a.x - 1, a.y - 1, a.w + 2, a.h + 2, rim);
    px(p, a.x, a.y, a.w, a.h, IRON[0]);
    if (k < rects.length - 1) {
      const nx = artOf(b, rects[k + 1]).x;
      const cx = Math.round((a.x + a.w + nx) / 2) - 1,
        cy = Math.round(a.y + a.h / 2);
      const c = rite.ready ? HAZARD : STEEL[2];
      px(p, cx - 1, cy - 2, 1, 1, c);
      px(p, cx, cy - 1, 1, 1, c);
      px(p, cx + 1, cy, 1, 1, c);
      px(p, cx, cy + 1, 1, 1, c);
      px(p, cx - 1, cy + 2, 1, 1, c);
    }
  });
}

/** The recipe's sigils, crisp over the deck (2 CSS px per art pixel: a chip is too small for the deck's 3). */
function riteSigils(g: G, l: Layout, rite: RiteHint) {
  riteChips(l, rite).rects.forEach((r, k) => {
    g.globalAlpha = rite.lit[k] ? 1 : 0.4;
    drawSigil(g, rite.recipe[k], r.x + r.w / 2, r.y + r.h / 2, r.w - 2, { tier: 'bold', crop: 'screen' });
  });
  g.globalAlpha = 1;
}

/** A ready Rite rings its sockets on the cabinet: hazard frames round the windows it runs through, numbered clockwise by pips. */
function riteFrames(p: G, rite: RiteHint, windows: Win[], shakes: { dx: number; dy: number }[]) {
  if (!rite.ready) return;
  rite.sockets.forEach((socket, k) => {
    const w = REEL_ORDER.indexOf(socket as 0);
    if (w < 0) return;
    const r = windows[w],
      d = shakes[w];
    const x = Math.round(r.x + d.dx) - 3,
      y = Math.round(r.y + d.dy) - 3,
      ww = r.w + 6,
      hh = r.h + 6;
    px(p, x, y, ww, 1, HAZARD);
    px(p, x, y + hh - 1, ww, 1, HAZARD);
    px(p, x, y, 1, hh, HAZARD);
    px(p, x + ww - 1, y, 1, hh, HAZARD);
    for (let n = 0; n <= k; n++) px(p, x + 3 + n * 4, y + hh - 4, 2, 2, HAZARD);
  });
}

function medallionArt(p: G, s: HudState, md: Win, motion: number, jp: { at: number; fire: number } | null | undefined, rite: RiteHint | null = null) {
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
function focus(g: G, s: HudState, l: Layout) {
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
  g.rect(0, 0, l.W, l.world.top);
  g.rect(0, l.deck.y, l.W, l.deck.h);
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
  shop: 'Red market',
  tome: 'Choose a tome',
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

/** Card face: badge, the direction to press, the name and one line of what it does (two in portrait's taller card). */
function cardFace(g: G, r: Rect, card: OfferView['options'][number], dir: 'left' | 'up' | 'right', chosen: boolean, left: number, span: number, portrait: boolean) {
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
  const meta = { family: card.family, name: card.name, rarity: card.rarity };
  const dirText = ARROW[dir] + ' ' + dir;
  if (!portrait) {
    const bx = r.x + 44,
      by = r.y + r.h / 2;
    disc(g, bx, by, 32, IRON[0]);
    drawBadge(g, card.icon, bx, by, 28, meta);
    const x = r.x + 84,
      max = r.x + r.w - 12 - x;
    label(g, dirText, x, r.y + 22, 15, chosen ? HAZARD : STEEL[3], max - (timer ? 2 * tr + 8 : 0), 'left');
    inked(g, card.name, x, r.y + 48, 21, ivory, max, 'left');
    label(g, wrap(g, card.short, 1e6, 15)[0] ?? '', x, r.y + 73, 15, STEEL[3], max, 'left');
    return;
  }
  const bx = r.x + 34,
    by = r.y + 38;
  disc(g, bx, by, 26, IRON[0]);
  drawBadge(g, card.icon, bx, by, 23, meta);
  label(g, dirText, r.x + 66, r.y + 26, 15, chosen ? HAZARD : STEEL[3], r.w - 70 - (timer ? 2 * tr + 12 : 0), 'left');
  inked(g, card.name, r.x + r.w / 2, r.y + 80, 19, ivory, r.w - 16);
  label(g, wrap(g, card.short, 1e6, 14)[0] ?? '', r.x + r.w / 2, r.y + 106, 14, STEEL[3], r.w - 16);
}

/**
 * The card tray (v6): the offer deals out of the reel cabinet into compact cards docked at the top of the play band.
 * The world under and round them stays fully lit (no veil: the hero keeps fighting below). Only the tray's own rail is
 * shaded, so its title reads over a bright sky.
 */
function offerTray(g: G, s: HudState, o: OfferView, l: Layout, motion: number) {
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
  inked(g, OFFER_TITLE[o.kind] ?? 'Choose', l.offerTitle.x + 4, l.offerTitle.y + l.offerTitle.h / 2, 20, gold, l.offerTitle.w - 4, 'left');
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
      cardFace(g, r, card, dirs[i], i === o.preselect && dealt, left, span, l.portrait);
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
 * dies (the cause under it), then the new run's number for 1.6 s. Fades in and out in steps; no flash.
 */
export function deathTitle(g: G, s: HudState, l: Layout, motion: number) {
  const st = stakesOf(s);
  if (!st) return;
  const cx = l.W / 2,
    cy = l.world.top + (l.world.bottom - l.world.top) * 0.3;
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
  } else if (st.last && keep < KEEP_S) {
    // A missed toll: the gate holds a beat ("Temple keeps its bell"), then rolls up. A paid one: the layer comes off.
    const kept = st.last.state === 'failed';
    text = (kept ? 'Temple keeps its ' : 'Stripped its ') + st.last.layer;
    sub = kept ? 'The toll went unpaid' : st.temple && st.temple.layers ? st.temple.layers + ' of ' + st.temple.max + ' left on the War Temple' : 'The War Temple is bare';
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
  } else return;
  // Three steps in, hold, three steps out.
  const k = Math.min(1, Math.ceil(Math.min(age / 0.12, (life - age) / 0.25) * 3) / 3);
  if (k <= 0) return;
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

export function overlay(g: G, state: State, l: Layout, _power: number, motion: number, chip: CoachChip | null = null, world?: HudWorld) {
  const s = (world ? { ...state, t: hudTime(state, world.t) } : state) as HudState;
  setFloor(l.minFont);
  v8h.trackStrain(v8v.v8Of(s), s.t);
  const offer = offerOf(s);
  topBar(g, s, l, offer ? null : chip, motion);
  deckBand(g, s, l, motion);
  focus(g, s, l);
  deckWash(g, s, l, motion);
  drawReelWorld(g, s, l, motion, world?.hero ?? null);
  // The tray floats over the running world; the stakes' titles stay on top of it.
  if (offer) offerTray(g, s, offer, l, motion);
  deathTitle(g, s, l, motion);
}
