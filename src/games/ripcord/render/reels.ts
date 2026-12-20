import type { State } from '../sim/game';
import { brakeAt, passTimes, reelPos, reelSpeed, type Reel } from '../sim/reel';
import type { Soul } from '../sim/types';
import { soulOfRune } from '../sim/souls';
import { gold, ivory } from './art';
import { colorOf } from './sigils';
import { BRASS, BUTTON, IRON, bulb, mix, px, rivet, runeSprite, type RuneVariant } from './reelsArt';

// The socket reels (sim/reel.ts gives the strip and the timing; this only draws them). Each window
// is a drum seen through glass, painted in art pixels: the rune on the payline with the one above
// and the one below peeking round the curve, slats that tick past, runes that smear into colour
// bands in the blur and pass one by one in the crawl, then a clunk, a bounce and a flash. Nothing
// names a result while any reel still turns: a reel that can complete a set lights the sockets that
// hold it, and when it is the last one turning (the deciding reel) the rest of the HUD falls back,
// the reel pulses on every tick and its bulbs race. Once the last reel lands, a set beams across its
// windows and the hand's name punches in on the deck.

type G = CanvasRenderingContext2D;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Seconds a landing keeps flashing, and a completed set keeps its beam. */
export const STAMP_S = 0.36,
  WIN_S = 1.4,
  BOUNCE_S = 0.28;
/** Drum geometry: half the window spans `VIEW` of the drum's arc; runes sit `STEP` apart on it. */
const VIEW = (62 * Math.PI) / 180,
  STEP = (46 * Math.PI) / 180;

export type ReelLook = {
  reel: Reel | null;
  spinning: boolean;
  /** Strip position in runes, bounce included. */
  pos: number;
  /** Runes per second. */
  speed: number;
  /** Spin progress 0..1 (1 once landed). */
  u: number;
  /** Seconds since the reel landed (Infinity without a reel, -1 while spinning). */
  age: number;
};

/** What socket `i`'s reel shows at sim time `s.t`. Pure. */
export function reelLook(s: Pick<State, 't' | 'reels'>, i: number, motion = 1): ReelLook {
  const reel = s.reels?.[i] ?? null;
  if (!reel) return { reel, spinning: false, pos: 0, speed: 0, u: 1, age: Infinity };
  const t = s.t;
  if (t < reel.stop) {
    const u = clamp01((t - reel.start) / Math.max(1e-6, reel.stop - reel.start));
    return { reel, spinning: true, pos: reelPos(reel, t), speed: reelSpeed(reel, t), u, age: -1 };
  }
  const age = t - reel.stop;
  // Overshoot past the payline (the next rune peeks in from above), then settle back.
  const bounce = age < BOUNCE_S ? 0.22 * Math.exp(-age / 0.07) * Math.sin((age / 0.17) * Math.PI) * motion : 0;
  return { reel, spinning: false, pos: reel.land + bounce, speed: 0, u: 1, age };
}

/** True while any socket's reel turns. */
export const anySpinning = (s: Pick<State, 't' | 'reels'>) => (s.reels ?? []).some((r) => !!r && s.t < r.stop);

/** Any spinning reel's tease: the matching soul and how close the stop is (0..1). */
export function teaseOf(s: Pick<State, 't' | 'reels'>): { match: Soul; u: number; stake: number } | null {
  let best: { match: Soul; u: number; stake: number } | null = null;
  for (let i = 0; i < 4; i++) {
    const l = reelLook(s, i);
    const r = l.reel;
    if (!l.spinning || !r || !r.stake || !r.match) continue;
    if (!best || l.u > best.u) best = { match: r.match, u: l.u, stake: r.stake };
  }
  return best;
}

/**
 * The deciding reel: the last one still turning, with a set in play. `d` is the focus (0..1): it
 * rises as the reel brakes out of the blur (its whole crawl, about a second on a quartet) and lets go
 * fast after the landing (`landed`), so the payoff lands in full light, never in a dim-out.
 */
export function decidingOf(s: Pick<State, 't' | 'reels'>): { index: number; reel: Reel; d: number; landed: boolean } | null {
  let last: Reel | null = null;
  let turning = 0;
  for (const r of s.reels ?? []) {
    if (!r) continue;
    if (s.t < r.stop) turning++;
    if (!last || r.stop > last.stop) last = r;
  }
  if (!last || !last.stake || !last.match) return null;
  const t = s.t;
  if (t < last.stop) {
    if (turning > 1) return null;
    const from = Math.max(last.start + 0.1, brakeAt(last) - 0.08);
    const d = clamp01((t - from) / 0.15);
    return d > 0 ? { index: last.index, reel: last, d, landed: false } : null;
  }
  const d = 1 - clamp01((t - last.stop) / LET_GO_S);
  return d > 0 ? { index: last.index, reel: last, d, landed: true } : null;
}
/** Seconds the tease's focus takes to let go after the deciding reel lands. */
export const LET_GO_S = 0.16;

/**
 * The hand once the last reel has landed: the sets on the deck (sockets sharing a soul), the set the
 * landing lit (the newest reel completed it, or a jackpot made any set) and how long ago it landed.
 * Null while any reel turns or after WIN_S.
 */
export function winOf(s: Pick<State, 't' | 'reels' | 'slots'>): { sets: { soul: Soul; sockets: number[] }[]; hit: Soul | null; age: number; jackpot: boolean } | null {
  if (anySpinning(s)) return null;
  let newest: Reel | null = null;
  for (const r of s.reels ?? []) if (r && (!newest || r.stop > newest.stop)) newest = r;
  if (!newest) return null;
  const age = s.t - newest.stop;
  if (age > WIN_S) return null;
  const sets: { soul: Soul; sockets: number[] }[] = [];
  // Compounds draw as their first parent until the deck has compound sigils.
  const shown = s.slots.map(soulOfRune);
  for (const soul of new Set(shown)) {
    const sockets = shown.flatMap((v, i) => (v === soul ? [i] : []));
    if (sockets.length >= 2) sets.push({ soul, sockets });
  }
  sets.sort((a, b) => b.sockets.length - a.sockets.length);
  const jackpot = newest.kind === 'jackpot';
  const mine = shown[newest.index];
  const hit = mine === soulOfRune(newest.strip[newest.land]) && sets.some((x) => x.soul === mine) ? mine : jackpot && sets.length ? sets[0].soul : null;
  return { sets, hit, age, jackpot };
}

/** The hand name's punch after the last landing hits a set: a scale ≥ 1 and a flash 0..1. */
export function handPunch(s: Pick<State, 't' | 'reels' | 'slots'>, motion: number): { scale: number; flash: number } {
  const w = winOf(s);
  if (!w || !w.hit || w.age > 0.7) return { scale: 1, flash: 0 };
  const q = w.age;
  return {
    scale: 1 + (motion ? 0.6 * Math.exp(-q / 0.1) * Math.cos(q * 16) ** 2 : 0),
    flash: 1 - clamp01(q / 0.4),
  };
}

export type Landing = {
  reel: Reel;
  /** Seconds since the newest reel landed. */
  age: number;
  /** hit: the landing completed a set (any set for a jackpot); miss: a tease that missed; plain: neither. */
  kind: 'hit' | 'miss' | 'plain';
  soul: Soul | null;
  /** Sockets in the lit set (hit) and its size: 2 pair … 4 quartet; a jackpot adds 1 to the escalation. */
  sockets: number[];
  size: number;
  jackpot: boolean;
};
/**
 * The newest landing's verdict (once every reel has stopped, for `WIN_S`): what the deck, the world
 * and the audio pay off. A reel with a stake that lands off its match is a miss even if it pairs.
 */
export function landingOf(s: Pick<State, 't' | 'reels' | 'slots'>): Landing | null {
  const w = winOf(s);
  if (!w) return null;
  let newest: Reel | null = null;
  for (const r of s.reels ?? []) if (r && (!newest || r.stop > newest.stop)) newest = r;
  if (!newest) return null;
  const target = newest.strip[newest.land];
  const miss = !!newest.stake && !!newest.match && newest.match !== target && newest.kind !== 'jackpot';
  const set = w.hit ? w.sets.find((x) => x.soul === w.hit) : undefined;
  if (!miss && set) return { reel: newest, age: w.age, kind: 'hit', soul: set.soul, sockets: set.sockets, size: set.sockets.length, jackpot: w.jackpot };
  return { reel: newest, age: w.age, kind: miss ? 'miss' : 'plain', soul: null, sockets: [], size: 0, jackpot: w.jackpot };
}
/** How big the payoff is: 1 pair, 2 triple (or a jackpot pair), 3 quartet or a jackpot triple, 4 a jackpot quartet. */
export const payoffTier = (l: Landing) => (l.kind === 'hit' ? Math.min(4, l.size - 1 + (l.jackpot ? 1 : 0)) : 0);

/* ------------------------------------------------------------------ the drum */

const DRUM = ['#0d0818', '#171029', '#211735', '#2b1e42'] as const;

/** Art-px geometry of one window inside the deck layer. */
export type Win = { x: number; y: number; w: number; h: number };

/** Fine pixels per art pixel in the deck layer (`PixelLayer.ensure(…, DECK_SS)`): drum motion snaps to these. */
export const DECK_SS = 3;
const fine = (v: number) => Math.round(v * DECK_SS) / DECK_SS;
/** Ghost repeats behind a moving rune, nearest first. */
const GHOST_A = [0.5, 0.32, 0.18];

/**
 * Paint one drum into the deck layer (art px). Runes travel down: the one above arrives next. The
 * window is the drum's front arc: a rune `a` radians off the payline sits sin(a) down and is cos(a)
 * tall, and the curve falls into shadow toward the rims, so the payline rune reads first and its
 * neighbours only peek. Slats mark the gaps. Every rune is always its own sprite: at speed it drags
 * up to three ghost copies over the distance it covers in one 30 fps frame (a smeared rune, never a
 * colour bar), and as the drum brakes the ghosts close up onto it. Positions snap to the layer's
 * fine pixels, so the slowest crawl still moves every frame. `glow` backlights the drum in a set's
 * colour (0..1); `flash` floods it for the landing burst.
 */
export function drawDrum(
  g: G,
  win: Win,
  look: ReelLook,
  held: Soul,
  motion: number,
  glow: { c: string; k: number } | null = null,
  landing: 'hit' | 'miss' | 'plain' = 'plain',
) {
  const { x, y, w, h } = win;
  const R = h / 2 / Math.sin(VIEW);
  const mid = y + h / 2;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  // Drum: stepped bands, darkest at the rims; a completed set lights it from behind.
  const bands = glow ? DRUM.map((c, i) => mix(c, glow.c, glow.k * (0.18 + 0.12 * i))) : DRUM;
  for (let row = 0; row < h; row++) {
    const k = Math.abs(row + 0.5 - h / 2) / (h / 2);
    px(g, x, y + row, w, 1, bands[k < 0.38 ? 3 : k < 0.66 ? 2 : k < 0.86 ? 1 : 0]);
  }
  const r = look.reel;
  const strip = r?.strip ?? [held];
  const pos = r ? look.pos : 0;
  const speed = look.spinning ? Math.abs(look.speed) : 0;
  const size = Math.max(8, Math.round(Math.min(w - 8, h * 0.56)));
  // Slats between runes: the drum's teeth, always crisp, they carry its travel.
  for (let k = Math.floor(pos) - 2; k <= Math.floor(pos) + 3; k++) {
    const a = (pos - k + 0.5) * STEP;
    if (Math.abs(a) >= Math.PI / 2) continue;
    const sy = fine(mid + R * Math.sin(a));
    g.fillStyle = Math.cos(a) > 0.8 ? '#3d2c58' : '#2a1d3f';
    g.fillRect(x + 1, sy, w - 2, 1);
    g.fillStyle = '#0b0714';
    g.fillRect(x + 1, sy + 1, w - 2, 1);
  }
  const base = Math.round(pos);
  const dx = Math.round(x + (w - size) / 2);
  for (let k = base - 2; k <= base + 2; k++) {
    if (r && (k < 0 || k >= strip.length)) continue;
    const soul = (r ? strip[k] : held) as Soul;
    const a = (pos - k) * STEP;
    if (Math.abs(a) >= Math.PI / 2 - 0.05) continue;
    const sprite = runeSprite(soul, size);
    if (!sprite) continue;
    const ch = Math.cos(a);
    const sh = Math.max(1, fine(size * ch));
    const top = fine(mid + R * Math.sin(a) - sh / 2);
    // What the rune sweeps in one 30 fps frame, trailing above it (it moves down; the kick drags below).
    const sweep = motion && speed > 2 ? Math.min(1.2 * R * STEP, ((speed * STEP) / 30) * R * ch) : 0;
    const dir = look.speed < 0 ? -1 : 1;
    const n = sweep < 1.5 ? 0 : sweep < 4 ? 1 : sweep < 8 ? 2 : 3;
    if (sweep > 3) {
      g.globalAlpha = 0.16;
      g.drawImage(sprite, dx, dir > 0 ? top - fine(sweep) : top, size, sh + fine(sweep));
    }
    for (let j = n; j >= 1; j--) {
      g.globalAlpha = GHOST_A[j - 1];
      g.drawImage(sprite, dx, top - dir * fine((sweep * j) / n), size, sh);
    }
    g.globalAlpha = 1;
    g.drawImage(sprite, dx, top, size, sh);
  }
  // Curvature: rows fall into shadow toward the rims in four steps; a glint rides the glass.
  let prev = -1,
    from = 0;
  for (let row = 0; row <= h; row++) {
    const k = Math.abs(row + 0.5 - h / 2) / (h / 2);
    const step = row === h ? -2 : Math.round(clamp01((k - 0.4) / 0.5) * 4);
    if (step !== prev) {
      if (prev > 0) {
        g.fillStyle = 'rgba(6,3,12,' + (prev * 0.2).toFixed(2) + ')';
        g.fillRect(x, y + from, w, row - from);
      }
      prev = step;
      from = row;
    }
  }
  g.fillStyle = 'rgba(255,241,206,0.14)';
  g.fillRect(x + 2, y + Math.round(h * 0.24), w - 4, 1);
  g.fillStyle = 'rgba(255,241,206,0.06)';
  g.fillRect(x + 1, y + Math.round(h * 0.24) + 1, w - 2, 2);
  const age = look.age;
  if (age >= 0 && landing === 'hit' && age < 0.12 && glow) {
    // A set lands: the drum floods with its colour and the rune burns ivory for a few frames.
    // Up over the first frame, down over the next three (no single-frame step).
    g.globalAlpha = 0.4 * Math.min(1, age / 0.035, 1 - age / 0.12) * (motion ? 1 : 0.5);
    px(g, x, y, w, h, glow.c);
    g.globalAlpha = 1;
  }
  if (age >= 0 && age < (landing === 'hit' ? 0.12 : 0.07) && landing !== 'miss') {
    const sprite = runeSprite(held, size, 'flash' as RuneVariant);
    if (sprite) g.drawImage(sprite, dx, Math.round(mid - size / 2), size, size);
  } else if (age >= 0 && age < 0.3 && landing === 'miss') {
    // A tease misses: the drum goes dead for a beat (no flash), then lifts.
    g.globalAlpha = 0.45 * (1 - age / 0.3);
    px(g, x, y, w, h, IRON[0]);
    g.globalAlpha = 1;
  }
  g.restore();
}

/* ------------------------------------------------------------------ the cabinet */

export type CabinetGeo = {
  /** Cabinet box and the four windows, left to right, in deck-layer art px. */
  box: Win;
  windows: Win[];
  /** Socket index shown in each window (REEL_ORDER). */
  order: readonly number[];
};
export type SocketState = { can: boolean; odds: number; placing: Soul | null; struck: boolean };

/** Where the button gem sits in a window (art px): its bottom-left corner. */
export const gemOf = (w: Win) => ({ x: w.x + 5, y: w.y + w.h - 6, r: 4 });

/**
 * The cabinet: iron housing, brass bezels, the drums, marquee bulbs, payline pointers, button gems,
 * odds studs, tease glows, the deciding reel's pulse and the beam of a completed set. Returns each
 * window's shake offset (art px) so the caller can place the gem letters in step.
 */
export function drawCabinet(g: G, s: State, geo: CabinetGeo, sockets: SocketState[], motion: number): { dx: number; dy: number }[] {
  const { box, windows, order } = geo;
  const t = s.t;
  const jp = (s as { jackpot?: { at: number; fire: number } | null }).jackpot;
  const tease = teaseOf(s);
  const deciding = decidingOf(s);
  const win = winOf(s);
  const spinning = anySpinning(s);
  // Housing.
  px(g, box.x, box.y, box.w, box.h, IRON[0]);
  px(g, box.x + 1, box.y + 1, box.w - 2, box.h - 2, IRON[3]);
  px(g, box.x + 1, box.y + 1, box.w - 2, 1, IRON[4]);
  px(g, box.x + 1, box.y + box.h - 2, box.w - 2, 1, IRON[1]);
  // Brass rails top and bottom, a rivet on each pillar.
  px(g, box.x + 2, box.y + 2, box.w - 4, 1, BRASS[2]);
  px(g, box.x + 2, box.y + box.h - 3, box.w - 4, 1, BRASS[1]);
  for (let k = 0; k <= windows.length; k++) {
    const px0 = k === 0 ? box.x + 2 : k === windows.length ? windows[k - 1].x + windows[k - 1].w + 3 : windows[k - 1].x + windows[k - 1].w + 2;
    const pw = k === 0 ? windows[0].x - 3 - px0 : k === windows.length ? box.x + box.w - 2 - px0 : windows[k].x - 2 - px0;
    if (pw <= 0) continue;
    px(g, px0, windows[0].y - 1, pw, windows[0].h + 2, IRON[2]);
    px(g, px0, windows[0].y - 1, 1, windows[0].h + 2, IRON[4]);
    rivet(g, px0 + Math.floor(pw / 2) - 1, windows[0].y + 2);
    rivet(g, px0 + Math.floor(pw / 2) - 1, windows[0].y + windows[0].h - 4);
  }
  const landing = landingOf(s);
  const tier = landing ? payoffTier(landing) : 0;
  const hitSet = landing?.kind === 'hit' ? landing : null;
  // Marquee bulbs along the top rail: idle, a chase while reels turn, a race over the deciding reel,
  // all blinking in the jackpot, the set's colour against ivory after a hit (so Maw's gold never
  // reads as the brass).
  const bulbY = box.y + Math.max(1, Math.floor((windows[0].y - box.y - 2) / 2));
  const step = 5;
  const n = Math.floor((box.w - 6) / step);
  const x0 = box.x + Math.floor((box.w - (n - 1) * step - 2) / 2);
  for (let b = 0; b < n; b++) {
    const bx = x0 + b * step;
    let lit = false,
      c: string = BRASS[3];
    if (hitSet && hitSet.age < 0.5 + 0.2 * tier) {
      const ph = Math.floor(hitSet.age * (14 + 4 * tier) + b);
      lit = motion ? ph % 3 !== 2 : true;
      c = ph % 3 === 0 ? ivory : colorOf(hitSet.soul!);
    } else if (jp) {
      lit = motion ? (b + Math.floor(t * 18)) % 2 === 0 : true;
      c = b % 3 ? BRASS[3] : ivory;
    } else if (deciding && !deciding.landed) {
      const k = windows.findIndex((_, j) => order[j] === deciding.index);
      const over = bx >= windows[k].x - 2 && bx <= windows[k].x + windows[k].w;
      lit = over ? (motion ? (b + Math.floor(t * 30)) % 3 === 0 : true) : false;
      c = over ? colorOf(deciding.reel.match!) : c;
    } else if (landing?.kind === 'miss' && landing.age < 0.35) lit = false;
    else if (spinning) lit = motion ? (b + Math.floor(t * 14)) % 4 === 0 : b % 4 === 0;
    else lit = b % 6 === 0;
    bulb(g, bx, bulbY, lit, c);
  }
  // A miss lands with a dull clunk: every window drops a pixel and rattles once.
  const missJolt = landing?.kind === 'miss' && motion && landing.age < 0.22 ? Math.round(3 * motion * Math.sin(landing.age * 55) * Math.exp(-landing.age / 0.08)) : 0;
  const shakes: { dx: number; dy: number }[] = [];
  windows.forEach((w0, k) => {
    const i = order[k];
    const look = reelLook(s, i, motion);
    const held = s.slots[i] as Soul;
    const st = sockets[i];
    const myTease = look.spinning && !!look.reel?.stake;
    // In the lit set: every window of it pops in turn, left to right, and burns in the set's colour.
    const rank = hitSet ? windows.filter((_, j) => j < k && hitSet.sockets.includes(order[j])).length : 0;
    const inSet = !!hitSet && hitSet.sockets.includes(i);
    const setAge = inSet ? hitSet!.age - 0.05 * rank : -1;
    // Tease: the sockets holding the soul a turning reel needs glow its colour from behind, beating
    // faster toward the stop (a pulse, never the solid frame a win gets).
    const teased = !inSet && tease && !look.spinning && held === tease.match;
    const beat = teased && motion ? 0.5 + 0.5 * Math.sin(t * (8 + 18 * tease.u)) : 1;
    const glow = inSet
      ? { c: colorOf(hitSet!.soul!), k: winFade(hitSet!.age) * (setAge >= 0 && setAge < 0.2 ? 1 : 0.75) }
      : teased
        ? { c: colorOf(held), k: (0.3 + 0.35 * tease.u) * (0.45 + 0.55 * beat) }
        : null;
    const mine = landing && landing.reel.index === i;
    const missed = mine && landing!.kind === 'miss';
    let dx = 0,
      dy = 0;
    if (motion) {
      if (look.age >= 0 && look.age < 0.07) dy = landing?.kind === 'miss' && landing.reel.index === i ? 2 : 1;
      else if (deciding && !deciding.landed && deciding.index === i && deciding.d > 0.5) dx = Math.round(Math.sin(t * 70)) * (look.u > 0.85 ? 1 : 0);
      if (inSet && setAge >= 0 && setAge < 0.22) dy -= Math.round((2 + tier) * Math.sin((Math.PI * setAge) / 0.22));
      dx += missJolt;
    }
    shakes.push({ dx, dy });
    const w = { x: w0.x + dx, y: w0.y + dy, w: w0.w, h: w0.h };
    // Bezel: brass, ivory on a plain landing's flash, dead iron on a miss, gold-and-ivory ticking while
    // teasing, the socket's soul when it can take the capture. A set's frame is drawn after the drum.
    const flash = look.age >= 0 && look.age < 0.07 && !missed;
    let outer: string = BRASS[1],
      inner: string = BRASS[2],
      hi: string = BRASS[3];
    if (missed && landing!.age < 0.35) [outer, inner, hi] = [IRON[2], IRON[3], IRON[4]];
    else if (flash) [outer, inner, hi] = [ivory, ivory, ivory];
    else if (myTease || (look.spinning && look.reel?.kind === 'jackpot')) {
      const on = Math.floor(t * 12) % 2 === 0;
      [outer, inner, hi] = [BRASS[2], on ? BRASS[3] : BRASS[4], ivory];
    } else if (st.struck) [outer, inner, hi] = [mix(colorOf(held), IRON[0], 0.4), colorOf(held), ivory];
    px(g, w.x - 2, w.y - 2, w.w + 4, w.h + 4, IRON[0]);
    px(g, w.x - 1, w.y - 1, w.w + 2, w.h + 2, outer);
    px(g, w.x - 1, w.y - 1, w.w + 1, 1, hi);
    px(g, w.x - 1, w.y - 1, 1, w.h + 1, inner);
    const drumLook = inSet ? { ...look, age: setAge } : look;
    drawDrum(g, w, drumLook, held, motion, glow, missed ? 'miss' : inSet ? 'hit' : 'plain');
    // Payline pointers on both sides.
    const py = Math.round(w.y + w.h / 2);
    const pc = glow ? ivory : myTease ? gold : look.spinning ? ivory : BRASS[2];
    px(g, w.x - 2, py - 1, 2, 3, pc);
    px(g, w.x, py, 1, 1, pc);
    px(g, w.x + w.w, py - 1, 2, 3, pc);
    px(g, w.x + w.w - 1, py, 1, 1, pc);
    // Odds of a stronger hand from this socket: up to three studs on the top bezel.
    const studs = look.spinning ? 0 : st.odds >= 0.6 ? 3 : st.odds >= 0.3 ? 2 : st.odds > 0.05 ? 1 : 0;
    for (let p = 0; p < 3; p++) {
      const sx = w.x + w.w - 5 - p * 4;
      px(g, sx, w.y - 2, 3, 2, IRON[0]);
      px(g, sx, w.y - 2, 2, 1, p < studs ? BRASS[4] : IRON[3]);
    }
    // Button gem in the bottom-left corner (its letter is drawn crisp by the HUD).
    const gem = gemOf(w);
    const bc = st.can ? BUTTON[i] : look.spinning ? mix(BUTTON[i], IRON[2], 0.55) : mix(BUTTON[i], IRON[1], 0.72);
    for (let yy = -gem.r; yy <= gem.r; yy++)
      for (let xx = -gem.r; xx <= gem.r; xx++) {
        const d = xx * xx + yy * yy;
        if (d > (gem.r + 0.5) ** 2) continue;
        const edge = d > (gem.r - 0.5) ** 2;
        g.fillStyle = edge ? IRON[0] : xx + yy < -gem.r ? mix(bc, ivory, 0.35) : bc;
        g.fillRect(gem.x + xx, gem.y + yy, 1, 1);
      }
    // Placing a capture: the sockets that can take it glow its colour.
    if (st.placing && st.can && !look.spinning) {
      g.globalAlpha = motion ? 0.5 + 0.4 * Math.sin(t * 6) : 0.8;
      ring1(g, w, colorOf(st.placing), 3);
      g.globalAlpha = 1;
    }
    // Tease: a dashed ring that marches and beats (win frames are solid).
    if (teased) {
      g.globalAlpha = 0.4 + 0.6 * beat;
      dashRing(g, w, colorOf(held), 1, motion ? Math.floor(t * 16) : 0);
      g.globalAlpha = 1;
    }
    // The deciding reel: its match's colour marching round it, an ivory pulse on every rune that clicks past.
    if (deciding && deciding.index === i && !deciding.landed && look.reel) {
      const since = t - lastTickBefore(look.reel, t);
      const k2 = clamp01(1 - since / 0.12);
      g.globalAlpha = deciding.d;
      dashRing(g, w, colorOf(look.reel.match!), 1, motion ? Math.floor(t * 24) : 0);
      g.globalAlpha = deciding.d * (0.25 + 0.75 * k2);
      ring1(g, w, ivory, 2 + Math.round(k2 * 2));
      g.globalAlpha = 1;
    }
    // A set's frame: solid, ink outside and ivory inside, so a gold (Maw) set never melts into the
    // brass. On the pop a ring of its colour bursts out of the window.
    if (inSet && glow) {
      const c = colorOf(hitSet!.soul!);
      g.globalAlpha = glow.k > 0 ? Math.min(1, 0.4 + glow.k) : 0;
      ring1(g, w, ivory, 0);
      ring1(g, w, c, 1);
      ring1(g, w, c, 2);
      ring1(g, w, IRON[0], 3);
      if (motion && setAge >= 0 && setAge < 0.3) {
        const q = setAge / 0.3;
        g.globalAlpha = 1 - q;
        ring1(g, w, c, 4 + Math.round(q * (5 + 2 * tier)));
        ring1(g, w, ivory, 3 + Math.round(q * (5 + 2 * tier)));
      }
      g.globalAlpha = 1;
    }
  });
  // A completed set: a beam runs left to right along the payline, across the joints between its
  // windows and thin over any window between that isn't part of it.
  if (win && win.hit && landing?.kind === 'hit') {
    const draw = clamp01(win.age / 0.18);
    const fade = winFade(win.age);
    const py = Math.round(windows[0].y + windows[0].h / 2);
    for (const set of win.sets) {
      const ks = set.sockets.map((i) => order.indexOf(i)).sort((a, b) => a - b);
      const c = colorOf(set.soul);
      const ax = windows[ks[0]].x + windows[ks[0]].w,
        bx = windows[ks[ks.length - 1]].x;
      const ex = ax + (bx - ax) * draw;
      g.globalAlpha = fade;
      for (let k = ks[0]; k < ks[ks.length - 1]; k++) {
        const a0 = windows[k].x + windows[k].w,
          a1 = Math.min(windows[k + 1].x, ex);
        if (a1 > a0) {
          px(g, a0, py - 2, a1 - a0, 5, IRON[0]);
          px(g, a0, py - 1, a1 - a0, 3, c);
          px(g, a0, py, a1 - a0, 1, ivory);
        }
        const ww = windows[k + 1];
        if (!ks.includes(k + 1) && ex > ww.x) px(g, ww.x, py, Math.min(ww.w, ex - ww.x), 1, c);
      }
      g.globalAlpha = 1;
    }
  }
  return shakes;
}

/** A set's light: full on the landing, fading over the last 0.4 s of WIN_S. */
const winFade = (age: number) => 1 - clamp01((age - (WIN_S - 0.4)) / 0.4);
/** A rectangle outline `gap` px outside the window. */
function ring1(g: G, w: Win, c: string, gap: number) {
  const x = w.x - 2 - gap,
    y = w.y - 2 - gap,
    ww = w.w + 4 + 2 * gap,
    hh = w.h + 4 + 2 * gap;
  px(g, x, y, ww, 1, c);
  px(g, x, y + hh - 1, ww, 1, c);
  px(g, x, y, 1, hh, c);
  px(g, x + ww - 1, y, 1, hh, c);
}
/** A marching dashed outline `gap` px outside the window: two lit, two dark, shifted by `phase`. */
function dashRing(g: G, w: Win, c: string, gap: number, phase: number) {
  const x = w.x - 2 - gap,
    y = w.y - 2 - gap,
    ww = w.w + 4 + 2 * gap,
    hh = w.h + 4 + 2 * gap;
  g.fillStyle = c;
  let i = 0;
  const dot = (px0: number, py0: number) => {
    if (((i++ + phase) & 3) < 2) g.fillRect(px0, py0, 1, 1);
  };
  for (let k = 0; k < ww; k++) dot(x + k, y);
  for (let k = 1; k < hh; k++) dot(x + ww - 1, y + k);
  for (let k = ww - 2; k >= 0; k--) dot(x + k, y + hh - 1);
  for (let k = hh - 2; k > 0; k--) dot(x, y + k);
}
const ticksOf = new WeakMap<Reel, number[]>();
/** Sim time of the last rune that clicked past the payline at or before t. */
function lastTickBefore(r: Reel, t: number): number {
  let ticks = ticksOf.get(r);
  if (!ticks) ticksOf.set(r, (ticks = passTimes(r)));
  let best = r.start;
  for (const at of ticks) if (at <= t) best = at;
  return best;
}
