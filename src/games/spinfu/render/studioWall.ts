// Studio Wall (PROMOTION.md §7 item 7): the long-goal tracker for Showstopper (S on every act on two different shows)
// and Full Aquarium (all 16 Harbor Winch catches). Pure Canvas 2D, drawn backstage before a show (render/backstage.ts)
// and on the post-ride Summary (`module.detail`, with what that ride added highlighted).
// Ported from Art Lab study spinfu/studio-wall r2a "Twin seals + pixel tank" (kept; the chasing bulbs were dropped as
// too busy): 6 rows by weight class with per-class n/total, gold face + pink S seals (two slots: S once / S twice),
// compact callout + locale posters, a tall 2×8 tank (phone 8×2) of 16×16 pixel-art catches with silhouettes for the
// missing ones. No title: the host brings the heading. Layout math lives in studioWallLayout.ts (unit-tested).
import type { WeightClass } from '../sim/types';
import { loadSpinFuFonts, sfFont } from './fonts';
import type { Box } from './layout';
import { rideHighlights, studioWallLayout, tankSand, wallState, type WallAct, type WallHighlight, type WallState } from './studioWallLayout';

export interface StudioWallOpts {
  t: number;
  reducedMotion: boolean;
  /** What a ride just added (posters with a new seal, first catches): a cyan NEW tag and frame. */
  highlight?: WallHighlight;
  /** Fill the box with the wall's backdrop (default true; backstage draws its own full-bleed backdrop). */
  bg?: boolean;
}
const NEW_COL = '#38e8ff';

const C = { pink: '#ff3b7d', gold: '#ffd23b', cyan: '#38e8ff', ink: '#120821' };
const WEIGHT_TAG: Record<WeightClass, { label: string; color: string }> = {
  feather: { label: 'LIGHT', color: '#2de2a6' },
  swarm: { label: 'FAST', color: '#ffef3d' },
  cruise: { label: 'STEADY', color: '#4bc6ff' },
  heavy: { label: 'HEAVY', color: '#ff5c33' },
  sprint: { label: 'SPRINT', color: '#ff9500' },
  boss: { label: 'BOSS', color: '#ff1f5a' },
};
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export function comicText(g: CanvasRenderingContext2D, text: string, x: number, y: number, px: number, fill: string, opts: { align?: CanvasTextAlign; ink?: number; shadow?: number } = {}): void {
  const ink = opts.ink ?? Math.max(5, Math.round(px * 0.14));
  const sh = opts.shadow ?? Math.max(4, Math.round(px * 0.1));
  g.save();
  g.font = sfFont(px); g.textAlign = opts.align ?? 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.miterLimit = 2;
  g.fillStyle = C.ink; g.strokeStyle = C.ink; g.lineWidth = ink;
  if (sh > 0) { g.strokeText(text, x + sh, y + sh); g.fillText(text, x + sh, y + sh); }
  g.strokeText(text, x, y);
  g.fillStyle = fill; g.fillText(text, x, y);
  g.restore();
}

// ---------------------------------------------------------------- pixel-art catches (16×16, ink outline)
const PAL: Record<string, string> = {
  k: '#120821', w: '#ffffff', W: '#e3ecf7', g: '#a9b3c7', G: '#5d6680', T: '#2e2a3f', y: '#ffd836', Y: '#e0a020',
  o: '#ff8a1c', r: '#ff4242', R: '#a81e32', p: '#ff7aa8', b: '#2f86e0', B: '#1b4f99', c: '#7fe8ff', C: '#c6f4ff',
  n: '#a8672e', N: '#6b3d1c', m: '#3fbf5f', M: '#22803d', l: '#7dff3a', e: '#f6e7c1', v: '#2b2540',
};
const SPRITES: Record<string, string[]> = {
  giant_boot: [
    '................', '...kkkkkkk......', '..kmmmnnnnk.....', '..kMmknnnnk.....', '...kMknnnnk.....', '....kmnwnnk.....',
    '....knnwnnk.....', '....knwnwnk.....', '....knnwnnkkk...', '....knnnnnnnnkk.', '...knnnnnnnnnnnk', '...knnnnnnnnnnnk',
    '...kNNNNNNNNNNNk', '...kkkkkkkkkkkkk', '................', '................'],
  bluefin_tuna: [
    '................', '................', '................', '........kkkk....', '......kkBBBBkk..', 'kk...kBBbbbbbbk.',
    'kBk.kBbbbbbbwkbk', 'kBBkbbbbbbbbbbbk', 'kBbbbbbbbbbbbbbk', 'kBBkwwwwwwwwwwwk', 'kBk.kwwwwwwwwwk.', 'kk...kkwwwwwkk..',
    '......kyk.kyk...', '.......k...k....', '................', '................'],
  king_crab: [
    '................', '.kkk........kkk.', 'krrrk......krrrk', 'kr.kk......kk.rk', 'krk..........krk', '.krk.kk..kk.krk.',
    '..kk.kw..wk.kk..', '...k.kkyykk.k...', '..kkkkyyyykkkk..', '.krrRRrrrrRRrrk.', 'krrwrrrrrrrrwrrk', 'krrrrrrrrrrrrrrk',
    '.kRRRRRRRRRRRRk.', 'k.kk.k.kk.k.kk.k', '..k..k....k..k..', '................'],
  ship_anchor: [
    '......kkkk......', '.....kgwwgk.....', '.....kgkkgk.....', '......kggk......', '...kkkkggkkkk...', '...kgggWgggggk..',
    '...kkkkggkkkk...', '......kggk......', '......kggk......', '......kWgk......', 'kk....kggk....kk', 'kgk...kggk...kgk',
    'kggk..kggk..kggk', '.kgWkkkggkkkggk.', '..kkgggggggggkk.', '....kkkkkkkkk...'],
  shopping_cart: [
    '................', 'kk..............', 'kpk.............', '.kpkkkkkkkkkkkkk', '..kWWgWWgmWgWWk.', '..kgggggggggggk.',
    '...kWgWWgWWgWk..', '...kgggggggggk..', '....kWgWWgWWk...', '....kkkkkkkkk...', '....k.......k...', '...kkkkkkkkkkk..',
    '....kGk...kGk...', '....kkk...kkk...', '................', '................'],
  barnacle_tire: [
    '................', '.....kkkkkk.....', '...kkTTTTTTkk...', '..kTToTTTTTeTk..', '.kTeTTkkkkTTTTk.', '.kTTTk....kTeTk.',
    'kTTTk......kTTTk', 'kTeTk......kTTTk', 'kTTTk......kTTek', 'kTTTk......kTTTk', '.kTTTk....kTTTk.', '.kTTeTkkkkTToTk.',
    '..kTTTTTTTeTTk..', '...kkTTTTTTkk...', '.....kkkkkk.....', '................'],
  treasure_chest: [
    '................', '...y..w...y.....', '..kkkkkkkkkkkk..', '.knnnnnnnnnnnnk.', 'knnnnynnnnynnnnk', 'kNNNNyNNNNyNNNNk',
    'kyyyyyyyyyyyyyyk', 'kkkkkkkyykkkkkkk', 'knnnnykYYkynnnnk', 'knnnnynkknynnnnk', 'knnnnynnnnynnnnk', 'knnnnynnnnynnnnk',
    'kNNNNyNNNNyNNNNk', 'kkkkkkkkkkkkkkkk', '................', '................'],
  grand_piano: [
    '................', '..kk............', '..kgk...........', '..kvgk..........', '..kvvgk.........', '..kvvvgkk.......',
    '..kvvvvvgkk.....', '..kkkkkkkkkkkkk.', '.kvvvvvvvvvvvvvk', '.kwkwkwwkwkwvgvk', '.kwwwwwwwwwwvvvk', '.kkkkkkkkkkkkkkk',
    '..kvk......kvk..', '..kvk......kvk..', '..kkk......kkk..', '................'],
  soggy_vending: [
    '...kkkkkkkkkk...', '...krrrrrrrrk...', '...krkkkkkkrk...', '...krkcccckrk...', '...krkpmyckrk...', '...krkcccckwk...',
    '...krkympckrk...', '...krkcccckrk...', '...krkkkkkkrk...', '...krrrrrrrrk...', '...krkkkkkkrk...', '...krkGGGGkrk...',
    '...krkkkkkkrk...', '...kRRRRRRRRk...', '...kkkkkkkkkk...', '................'],
  scuba_duck: [
    '................', '........kkkk.kk.', '.......kyyyykpk.', '......kkkkkkkpk.', '......kcwcccckk.', '......kccccwck..',
    '......kkkkkkkkk.', '.......kyyykoook', 'kk.....kyyyykkk.', 'kyk...kyyyyyk...', 'kyykkkyyyyyyyk..', 'kyyyyyyyyyyyyk..',
    '.kyyyyYYyyyyk...', '..kkkkkkkkkk....', '................', '................'],
  frozen_salmon: [
    '................', '.kkkkkkkkkkkkkk.', '.kwwCCCCCCCCCCk.', '.kwCCCCCCCCCCCk.', '.kCCCCkkkkkkCCk.', '.kCkkkpppppppkk.',
    '.kCkpppppppwkpk.', '.kCkkkeeeeeeekk.', '.kCCCCkkkkkkkCk.', '.kCCCCCCCCCCCCk.', '.kCCCCCCCCCCwCk.', '.kkkkkkkkkkkkkk.',
    '................', '................', '................', '................'],
  piranha_barrel: [
    '...kkkkkk.......', '..krrrrrrk......', '.krrwkrrrrk.....', '.krrkkrrrrk.....', '.kwkwkwkwkk.....', '..kkkkkkkkkkkk..',
    '.knnnnnnnnnnnnk.', '.kggggggggggggk.', 'knnnnnnnnnnnnnnk', 'knNnnnnnnnnnnNnk', 'knnnnnnnnnnnnnnk', '.kggggggggggggk.',
    '.knnnnnnnnnnnnk.', '..kkkkkkkkkkkk..', '................', '................'],
  sunken_clock: [
    '................', '.kkk......kkk...', 'kyyyk....kyyyk..', 'kyykkkkkkkkyyk..', '.kkyyyyyyyykk...', '.kyywwwwwwyyk...',
    'kyywwwkwwwwyyk..', 'kyywwwkwwwwyyk..', 'kyywwwkkkkwyyk..', 'kyywwwwwwwwyyk..', '.kyywwwwwwyyk...', '.kkyyyyyyyykk...',
    '..kkkkkkkkkk....', '.kk........kk...', '................', '................'],
  tax_cabinet: [
    '......kkkk......', '.....kwwwwk.....', '.....kwrrwk.....', '.....kwwwwk.....', '..kkkkkkkkkkkk..', '..keggggggggek..',
    '..kegggkkgggek..', '..keeeeeeeeeek..', '..keggggggggek..', '..kegggkkgggek..', '..keeeeeeeeeek..', '..keggggggggek..',
    '..kegggkkgggek..', '..keeeeeeeeeek..', '..kkkkkkkkkkkk..', '................',
  ],
  mystery_ufo: [
    '................', '................', '......kkkk......', '.....kclcck.....', '....kclllcck....', '..kkkkkkkkkkkk..',
    '.kggggggggggggk.', 'kgylgglgglgglygk', '.kGGGGGGGGGGGGk.', '..kkkkkkkkkkkk..', '.....l..l..l....', '....l..l..l..l..',
    '................', '................', '................', '................'],
  yellow_sub: [
    '................', '.......kk.......', '.......kyk......', '.......kykk.....', '.....kkkyykk....', '..kkkyyyyyyykk..',
    '.kyyyyyyyyyyyyk.', 'kyykwckwckwckyyk', 'kyykcckcckcckyyk', 'kpyyyyyyyyyyyyyk', '.kyyYYYYYYYYYyk.', '..kkkkkkkkkkkk..',
    '................', '................', '................', '................'],
};
/** Pre-rendered sprites (and silhouettes), trimmed to their content: at most 2 × 16 small canvases. */
const spriteCache = new Map<string, HTMLCanvasElement>();
function sprite(id: string, dark: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const key = `${id}:${dark}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const rows = SPRITES[id] ?? [];
  let x0 = 16; let x1 = -1; let y0 = 16; let y1 = -1;
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, x1 - x0 + 1); cv.height = Math.max(1, y1 - y0 + 1);
  const o = cv.getContext('2d');
  if (!o) return null;
  rows.forEach((r, y) => [...r].forEach((ch, x) => {
    if (ch === '.') return;
    o.fillStyle = dark ? (ch === 'k' ? '#081026' : '#0f1f45') : (PAL[ch] ?? '#f0f');
    o.fillRect(x - x0, y - y0, 1, 1);
  }));
  spriteCache.set(key, cv);
  return cv;
}
/** Pixel catch centred at (x,y), integer scale so it stays crisp. */
function drawPixelCatch(g: CanvasRenderingContext2D, id: string, x: number, y: number, box: number, dark: boolean): void {
  const s = sprite(id, dark);
  if (!s) return;
  const k = Math.max(1, Math.floor(box / 16));
  g.save();
  g.imageSmoothingEnabled = false;
  if (dark) g.globalAlpha = 0.82;
  g.drawImage(s, Math.round(x - (s.width * k) / 2), Math.round(y - (s.height * k) / 2), s.width * k, s.height * k);
  g.restore();
}

// ---------------------------------------------------------------- shared drawing
export function panelBg(g: CanvasRenderingContext2D, W: number, H: number): void {
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#351a54'); bg.addColorStop(1, '#170a28');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,255,255,.025)';
  for (let x = 0; x < W; x += 28) g.fillRect(x, 0, 14, H);
}

/** Callout fitted into a box: wraps on spaces into ≤ 2 lines, shrinks to fit. */
function fitCallout(g: CanvasRenderingContext2D, text: string, w: number, h: number, maxPx: number): { lines: string[]; px: number } {
  const words = text.split(' ');
  const options: string[][] = [[text]];
  g.font = sfFont(100);
  if (words.length > 1) {
    let best: string[] = [text]; let bestW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const lw = Math.max(...l.map((s) => g.measureText(s).width));
      if (lw < bestW) { bestW = lw; best = l; }
    }
    options.push(best);
  }
  let pick = { lines: [text], px: 0 };
  for (const lines of options) {
    const lw = Math.max(1, ...lines.map((s) => g.measureText(s).width)) / 100;
    const px = Math.min(maxPx, w / lw, h / lines.length);
    if (px > pick.px * 1.08) pick = { lines, px };
  }
  return pick;
}
function drawCallout(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, w: number, h: number, maxPx: number, fill: string): void {
  const { lines, px } = fitCallout(g, text, w, h, maxPx);
  g.save(); g.translate(cx, cy); g.rotate(-0.06);
  lines.forEach((l, i) => comicText(g, l, 0, (i - (lines.length - 1) / 2) * px * 0.92, px, fill, { ink: Math.max(2.5, px * 0.16), shadow: Math.max(1.5, px * 0.08) }));
  g.restore();
}
/** Pink S seal. */
function seal(g: CanvasRenderingContext2D, x: number, y: number, r: number, rot = 0.2): void {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath();
  for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; const q = i % 2 ? r * 0.86 : r; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  g.closePath(); g.fillStyle = '#ff2f8e'; g.fill(); g.lineWidth = Math.max(1.5, r * 0.16); g.strokeStyle = C.ink; g.stroke();
  comicText(g, 'S', 0, r * 0.06, r * 1.4, '#fff', { ink: Math.max(2, r * 0.25), shadow: 0 });
  g.restore();
}
function emptySeal(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.save(); g.setLineDash([Math.max(2, r * 0.3), Math.max(2, r * 0.25)]);
  g.beginPath(); g.arc(x, y, r * 0.9, 0, Math.PI * 2); g.fillStyle = 'rgba(18,8,33,.25)'; g.fill();
  g.lineWidth = Math.max(1.5, r * 0.14); g.strokeStyle = 'rgba(18,8,33,.55)'; g.stroke(); g.restore();
}
function goldFace(g: CanvasRenderingContext2D, b: Box): void {
  const f = g.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  f.addColorStop(0, '#fff3b0'); f.addColorStop(1, '#ffb52e');
  g.fillStyle = f; g.fillRect(b.x, b.y, b.w, b.h);
}

/** Cyan "NEW" sticker (what this ride added), tilted, anchored at its top-left corner. */
function newTag(g: CanvasRenderingContext2D, x: number, y: number, px: number, text: string): void {
  g.save();
  g.font = sfFont(px);
  const w = g.measureText(text).width + px * 0.7, h = px * 1.15;
  g.translate(x, y); g.rotate(-0.1);
  g.fillStyle = C.ink; g.fillRect(2, 2, w, h);
  g.fillStyle = NEW_COL; g.fillRect(0, 0, w, h);
  g.lineWidth = Math.max(1.5, px * 0.12); g.strokeStyle = C.ink; g.strokeRect(0, 0, w, h);
  g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + px * 0.04);
  g.restore();
}
/** Pulsing cyan frame around a highlighted box (a steady frame under reduced motion: t = 0). */
function newFrame(g: CanvasRenderingContext2D, b: Box, t: number, lw: number): void {
  g.save();
  const a = 0.75 + 0.25 * Math.sin(t * 4);
  g.shadowColor = NEW_COL; g.shadowBlur = lw * 3 * a;
  g.lineWidth = lw; g.strokeStyle = NEW_COL; g.globalAlpha = a;
  g.strokeRect(b.x - lw * 0.5, b.y - lw * 0.5, b.w + lw, b.h + lw);
  g.restore();
}

/** Counter chip: label (+ optional sub line) on the left, big value on the right. */
function chip(g: CanvasRenderingContext2D, b: Box, label: string, value: string, col: string, sub: string | undefined, icon: (x: number, y: number, r: number) => void): void {
  g.save();
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(b.x + 3, b.y + 3, b.w, b.h, 8); g.fill();
  g.fillStyle = '#1e1238'; g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 8); g.fill();
  g.lineWidth = 2.5; g.strokeStyle = col; g.stroke();
  const ix = b.h * 0.62;
  icon(b.x + b.h * 0.5, b.y + b.h / 2, b.h * 0.34);
  const vpx = b.h * 0.62;
  g.font = sfFont(vpx); const vw = g.measureText(value).width;
  comicText(g, value, b.x + b.w - 10, b.y + b.h / 2 + 1, vpx, col, { align: 'right', ink: Math.max(3, vpx * 0.14), shadow: 2 });
  const lpx = Math.min(b.h * 0.34, ((b.w - vw - 26 - ix) / Math.max(1, label.length)) * 2.1);
  const room = b.w - vw - 26 - ix;
  g.font = sfFont(lpx); g.fillStyle = '#fff'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(label, b.x + 10 + ix, b.y + b.h / 2 - (sub ? lpx * 0.5 : 0), room);
  if (sub) { g.font = sfFont(lpx * 0.82); g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText(sub, b.x + 10 + ix, b.y + b.h / 2 + lpx * 0.62, room); }
  g.restore();
}

// ---------------------------------------------------------------- the tank
function drawTank(g: CanvasRenderingContext2D, b: Box, cells: Box[], st: WallState, t: number, compact: boolean, fresh?: ReadonlySet<string>): void {
  g.save();
  // cabinet + water
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(b.x + 4, b.y + 4, b.w, b.h, 10); g.fill();
  g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 10); g.save(); g.clip();
  const water = g.createLinearGradient(0, b.y, 0, b.y + b.h);
  water.addColorStop(0, '#3fc4ee'); water.addColorStop(0.55, '#1576b8'); water.addColorStop(1, '#0b3b72');
  g.fillStyle = water; g.fillRect(b.x, b.y, b.w, b.h);
  // light rays
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const x = b.x + b.w * (0.15 + i * 0.25) + Math.sin(t * 0.6 + i) * b.w * 0.04;
    g.fillStyle = 'rgba(180,240,255,.07)';
    g.beginPath(); g.moveTo(x - b.w * 0.05, b.y); g.lineTo(x + b.w * 0.05, b.y); g.lineTo(x + b.w * 0.16, b.y + b.h); g.lineTo(x - b.w * 0.02, b.y + b.h); g.closePath(); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  // sand + pebbles + kelp
  const sandH = tankSand(b, compact);
  g.fillStyle = '#d9b77a'; g.beginPath(); g.moveTo(b.x, b.y + b.h);
  for (let i = 0; i <= 12; i++) g.lineTo(b.x + (i / 12) * b.w, b.y + b.h - sandH + Math.sin(i * 1.7) * sandH * 0.25);
  g.lineTo(b.x + b.w, b.y + b.h); g.closePath(); g.fill();
  for (let i = 0; i < 14; i++) { g.fillStyle = i % 3 ? '#b8935a' : '#f0d9a8'; g.beginPath(); g.ellipse(b.x + hash(i + 3) * b.w, b.y + b.h - sandH * (0.25 + hash(i) * 0.4), 2 + hash(i + 9) * 3, 1.5 + hash(i + 5) * 1.5, 0, 0, Math.PI * 2); g.fill(); }
  for (const [kx, kh, ph] of [[b.x + 8, compact ? b.h * 0.45 : b.h * 0.22, 0], [b.x + b.w - 10, compact ? b.h * 0.6 : b.h * 0.3, 1.3], [b.x + b.w * 0.5, compact ? b.h * 0.25 : b.h * 0.12, 2.1]] as const) {
    g.strokeStyle = '#2d8a4e'; g.lineWidth = compact ? 4 : 6; g.lineCap = 'round'; g.beginPath(); g.moveTo(kx, b.y + b.h - 4);
    for (let k = 1; k <= 6; k++) g.lineTo(kx + Math.sin(t * 1.3 + ph + k * 0.8) * (3 + k), b.y + b.h - 4 - (k / 6) * kh);
    g.stroke();
  }
  // bubbles (a still frame under reduced motion: t = 0)
  for (let i = 0; i < 10; i++) {
    const bx = b.x + 6 + hash(i) * (b.w - 12);
    const by = b.y + b.h - (((t * (22 + hash(i + 4) * 30)) + hash(i + 8) * b.h) % b.h);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 1.5; g.beginPath(); g.arc(bx, by, 2 + hash(i + 2) * 3, 0, Math.PI * 2); g.stroke();
  }
  // catches
  st.catches.forEach((c, i) => {
    const cell = cells[i];
    if (!cell) return;
    const cx = cell.x + cell.w / 2, cy = cell.y + cell.h / 2;
    const box = Math.min(cell.w * 0.78, cell.h * 0.86);
    const bob = c.caught ? Math.sin(t * 1.6 + i * 1.3) * Math.max(1.5, box * 0.04) : 0;
    if (c.rare) {
      // gold sparkle halo for caught rares, a gold dashed ring for missing ones
      if (c.caught) {
        g.save(); g.globalCompositeOperation = 'lighter';
        const gl = g.createRadialGradient(cx, cy, 2, cx, cy, box * 0.7);
        gl.addColorStop(0, 'rgba(255,220,90,.45)'); gl.addColorStop(1, 'rgba(255,220,90,0)');
        g.fillStyle = gl; g.beginPath(); g.arc(cx, cy, box * 0.7, 0, Math.PI * 2); g.fill(); g.restore();
      } else {
        g.save(); g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,214,59,.75)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, box * 0.58, 0, Math.PI * 2); g.stroke(); g.restore();
      }
    }
    if (c.caught) { g.fillStyle = 'rgba(4,20,50,.25)'; g.beginPath(); g.ellipse(cx, cy + box * 0.48, box * 0.34, box * 0.07, 0, 0, Math.PI * 2); g.fill(); }
    if (c.caught && fresh?.has(c.id)) {
      // first catch this ride: a cyan ring behind it
      g.save(); g.globalAlpha = 0.75 + 0.25 * Math.sin(t * 4 + i);
      g.lineWidth = Math.max(2, box * 0.06); g.strokeStyle = NEW_COL; g.fillStyle = 'rgba(56,232,255,.18)';
      g.beginPath(); g.arc(cx, cy, box * 0.56, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore();
    }
    drawPixelCatch(g, c.id, cx, cy + bob, box, !c.caught);
    if (c.caught && fresh?.has(c.id)) newTag(g, cx - box * 0.55, cy - box * 0.62, Math.max(9, box * 0.2), 'NEW');
    if (c.rare) {
      const sx = cx + box * 0.45, sy = cy - box * 0.42;
      const sr = Math.max(5, box * 0.13) * (c.caught ? 1 + 0.15 * Math.sin(t * 5 + i) : 1);
      g.beginPath(); for (let q = 0; q < 8; q++) { const a = -Math.PI / 2 + (q * Math.PI) / 4; const rq = q % 2 ? sr * 0.38 : sr; g.lineTo(sx + Math.cos(a) * rq, sy + Math.sin(a) * rq); }
      g.closePath(); g.fillStyle = c.caught ? C.gold : 'rgba(255,214,59,.55)'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = C.ink; g.stroke();
    }
  });
  g.restore();
  // glass: frame + glare
  g.fillStyle = 'rgba(255,255,255,.12)';
  g.beginPath(); g.moveTo(b.x + b.w * 0.08, b.y + 4); g.lineTo(b.x + b.w * 0.16, b.y + 4); g.lineTo(b.x + b.w * 0.04, b.y + b.h - 4); g.lineTo(b.x + 4, b.y + b.h - 4); g.closePath(); g.fill();
  g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 10); g.lineWidth = compact ? 4 : 6; g.strokeStyle = '#cfe9ff'; g.stroke();
  g.lineWidth = 2; g.strokeStyle = C.ink; g.beginPath(); g.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, 12); g.stroke();
  g.restore();
}

// ---------------------------------------------------------------- posters
function drawPoster(g: CanvasRenderingContext2D, a: WallAct, b: Box, compact: boolean, u: number, fresh: 0 | 1 | 2 = 0, t = 0): void {
  const tag = WEIGHT_TAG[a.wc];
  const { x, y, w, h } = b;
  g.save();
  g.fillStyle = C.ink; g.fillRect(x + 3, y + 3, w, h);
  if (a.state === 'unseen') {
    g.fillStyle = '#1d1030'; g.fillRect(x, y, w, h);
    g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1.5; g.strokeRect(x + 3, y + 3, w - 6, h - 6); g.setLineDash([]);
    comicText(g, '?', x + w / 2, y + h / 2, Math.min(w, h) * 0.5, 'rgba(255,255,255,.22)', { ink: 0, shadow: 0 });
    g.restore();
    return;
  }
  const done = a.state === 'S2';
  const lit = done || a.state === 'S1';
  // face: gold from the first S
  if (lit) goldFace(g, b);
  else { g.fillStyle = '#3b2259'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x + 4, y + 4, w - 8, h * 0.62); }
  // callout + locale
  const locH = compact ? 0 : Math.max(12, h * 0.16);
  drawCallout(g, a.callout, x + w / 2, y + (h - locH) * 0.52, w - (compact ? 6 : 12), (h - locH) * (compact ? 0.62 : 0.5), (compact ? 15 : 26) * Math.max(1, u), lit ? '#ffffff' : tag.color);
  if (!compact) {
    g.font = sfFont(Math.min(14 * Math.max(1, u), h * 0.14)); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = lit ? 'rgba(18,8,33,.72)' : 'rgba(255,255,255,.5)';
    g.fillText(a.locale, x + w / 2, y + h - locH * 0.62, w - 8);
  }
  // frame
  g.lineWidth = lit ? (compact ? 2.5 : 3.5) : 2; g.strokeStyle = lit ? '#fff6c0' : C.ink; g.strokeRect(x, y, w, h);
  // seals: two slots, the second fills on the second show
  if (compact) {
    // phone: two plain pips on the top edge, no overlap
    if (lit) for (let k = 0; k < 2; k++) {
      const px = x + w - 7 - k * 13, py = y + 1;
      g.beginPath(); g.arc(px, py, 5, 0, Math.PI * 2);
      if (done || k === 0) { g.fillStyle = '#ff2f8e'; g.fill(); g.lineWidth = 2; g.strokeStyle = C.ink; g.stroke(); }
      else { g.fillStyle = 'rgba(18,8,33,.55)'; g.fill(); g.setLineDash([2, 2]); g.lineWidth = 1.5; g.strokeStyle = '#ff2f8e'; g.stroke(); g.setLineDash([]); }
    }
  } else if (lit) {
    const sr = Math.min(13 * Math.max(1, u), w * 0.16);
    const sx = x + w - sr * 0.55, sy = y + sr * 0.5;
    if (done) { seal(g, sx - sr * 1.25, sy + 1, sr, -0.15); seal(g, sx, sy, sr); }
    else { emptySeal(g, sx - sr * 1.25, sy + 1, sr); seal(g, sx, sy, sr); }
  }
  // this ride's new seal: cyan frame + NEW / 2ND S tag on the top-left corner
  if (fresh && lit) {
    newFrame(g, b, t, compact ? 2.5 : 3.5);
    newTag(g, x - 3, y - (compact ? 5 : 7), compact ? 9 : Math.min(15 * Math.max(1, u), h * 0.15), fresh === 2 ? '2ND S!' : 'NEW S!');
  }
  g.restore();
}

// ---------------------------------------------------------------- the wall
/** Draw the whole wall into (0,0,w,h) for a Spin-Fu save (`profile.gameData.spinfu`, may be undefined). */
export function drawStudioWall(g: CanvasRenderingContext2D, w: number, h: number, save: unknown, opts: StudioWallOpts): void {
  const t = opts.reducedMotion ? 0 : opts.t;
  const st = wallState(save);
  const lay = studioWallLayout(w, h);
  const hi = opts.highlight;
  if (opts.bg !== false) panelBg(g, w, h);
  const sealIcon = (x: number, y: number, r: number) => seal(g, x, y, r, 0.15);
  const fishIcon = (x: number, y: number, r: number) => drawPixelCatch(g, 'bluefin_tuna', x, y, r * 2.2, false);
  chip(g, lay.showstopper, 'SHOWSTOPPER', `${st.s2}/${st.acts.length}`, C.gold, lay.portrait ? `+${st.s1} S ONCE` : `S ON TWO SHOWS · +${st.s1} S ONCE`, sealIcon);
  chip(g, lay.aquarium, 'AQUARIUM', `${st.caught}/${st.catches.length}`, C.cyan, lay.portrait ? undefined : '2 RARES', fishIcon);
  for (const row of lay.rows) {
    const acts = st.acts.filter((a) => a.wc === row.wc);
    const tag = WEIGHT_TAG[row.wc];
    const n = acts.filter((a) => a.state === 'S2').length;
    const L = row.label;
    if (lay.portrait) {
      const px = Math.min(15 * lay.u, L.h * 0.85);
      g.fillStyle = tag.color; g.fillRect(L.x, L.y + L.h * 0.1, 4, L.h * 0.7);
      comicText(g, tag.label, L.x + 10, L.y + L.h * 0.47, px, tag.color, { align: 'left', ink: 3.5, shadow: 1.5 });
      g.font = sfFont(px); const lw = g.measureText(tag.label).width;
      comicText(g, `${n}/${acts.length}`, L.x + 18 + lw, L.y + L.h * 0.47, px, n === acts.length ? C.gold : '#fff', { align: 'left', ink: 3.5, shadow: 1.5 });
    } else {
      const px = Math.min(27 * lay.u, L.h * 0.34, (L.w - 22) / 3.4);
      g.fillStyle = tag.color; g.fillRect(L.x, L.y + 8, 7 * lay.u, L.h - 16);
      comicText(g, tag.label, L.x + 18 * lay.u, L.y + L.h * 0.36, px, tag.color, { align: 'left', ink: Math.max(3, 5 * lay.u), shadow: 2 });
      comicText(g, `${n}/${acts.length}`, L.x + 18 * lay.u, L.y + L.h * 0.72, px, n === acts.length ? C.gold : '#fff', { align: 'left', ink: Math.max(3, 5 * lay.u), shadow: 2 });
    }
    acts.forEach((a, i) => { const b = row.posters[i]; if (b) drawPoster(g, a, b, lay.compact, lay.u, hi?.acts.get(a.id) ?? 0, t); });
  }
  drawTank(g, lay.tank, lay.cells, st, t, lay.portrait, hi?.catches);
}

/** The post-ride Summary's detail panel (src/shell/gameDetail.ts): the wall as the ride ended, its additions highlighted. */
export const studioWallPanel = {
  animated: true,
  ready: loadSpinFuFonts,
  draw(g: CanvasRenderingContext2D, w: number, h: number, save: unknown, opts: { t: number; reducedMotion: boolean; ride?: unknown }): void {
    drawStudioWall(g, w, h, save, { t: opts.t, reducedMotion: opts.reducedMotion, ...(opts.ride ? { highlight: rideHighlights(opts.ride) } : {}) });
  },
};
