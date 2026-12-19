// Punchy WarioWare / Japanese arcade 2D canvas overlay for Spin-Fu!
// Features weapon-matched impact FX (balloon pop-rings, diagonal anime knife slashes,
// cartoon wind-gust curls, water splashes, pink glove slaps, and selective tasteful comic bangs),
// plus a Sprint Cut Counter during continuous Conveyor-Belt Sprint waves.
import { drawBackstage } from './backstage';
import type { CueFix, CueState, ImpactStyle, SpinFuSnapshot, WeightClass } from '../sim/types';
import { sfFont } from './fonts';
import { CUE_POWER_W, CUE_POWER_X, type SpinFuLayout } from './layout';

export interface ProjectedImpact {
  x: number;
  y: number;
  style: ImpactStyle;
  word?: string;
  color: string;
  accent: string;
  size: number;
  seed: number;
  u: number;
}

const WEIGHT_TAG: Record<WeightClass, { label: string; color: string }> = {
  feather: { label: 'LIGHT', color: '#2de2a6' },
  swarm: { label: 'FAST!', color: '#ffef3d' },
  cruise: { label: 'STEADY', color: '#4bc6ff' },
  heavy: { label: 'HEAVY!', color: '#ff5c33' },
  sprint: { label: 'SPRINT!', color: '#ff9500' },
  boss: { label: 'BOSS!!', color: '#ff1f5a' },
};

function comicText(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  px: number,
  fill: string | CanvasGradient,
  opts: { align?: CanvasTextAlign; ink?: number; shadow?: number; sticker?: boolean } = {},
): void {
  const align = opts.align ?? 'center';
  const ink = opts.ink ?? Math.max(5, Math.round(px * 0.14));
  const sh = opts.shadow ?? Math.max(4, Math.round(px * 0.1));

  g.save();
  g.font = sfFont(px);
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.miterLimit = 2;

  g.fillStyle = '#120821';
  g.strokeStyle = '#120821';
  g.lineWidth = ink + (opts.sticker ? 6 : 0);
  g.strokeText(text, x + sh, y + sh);
  g.fillText(text, x + sh, y + sh);

  if (opts.sticker) {
    g.strokeStyle = '#ffffff';
    g.lineWidth = ink + 6;
    g.strokeText(text, x, y);
  }

  g.strokeStyle = '#120821';
  g.lineWidth = ink;
  g.strokeText(text, x, y);

  g.fillStyle = fill;
  g.fillText(text, x, y);
  g.restore();
}

function drawStarburst(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  spikes: number,
  rot: number,
  valley = 0.64,
  seed = 0,
): void {
  g.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const a = rot + (i * Math.PI) / spikes;
    const jitter = i % 2 === 0 ? 0.88 + 0.24 * Math.sin(i * 3.7 + seed * 19) : valley;
    const px = cx + Math.cos(a) * rx * jitter;
    const py = cy + Math.sin(a) * ry * jitter;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
}

export function drawOverlay(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  lay: SpinFuLayout,
  snap: SpinFuSnapshot,
  projectedImpacts: readonly ProjectedImpact[],
  motion = 1,
): void {
  g.clearRect(0, 0, W, H);

  // Backstage before the show: the Studio Wall covers the whole surface (the stage isn't drawn underneath).
  if (snap.phase === 'lobby' && snap.lobby) {
    drawBackstage(g, W, H, lay.safe, snap.lobby, motion);
    return;
  }

  if (snap.studio.impactFrameS > 0.004) {
    drawImpactFrame(g, W, H, snap.studio.impactFrameS, snap.studio.impactFrameColor);
  }

  if (snap.studio.curtainClose > 0.01) {
    drawCurtains(g, W, H, snap.studio.curtainClose);
  }

  // Tailored weapon-matched hit FX (NO blanket cartoon bangs!)
  for (const im of projectedImpacts) {
    drawImpactFx(g, im, lay);
  }

  drawMinimalHud(g, lay, snap);

  // Conveyor Sprint live score counter OR Orbit Combo burst
  if (snap.conveyor.active && snap.phase === 'wave') {
    drawSprintCounter(g, lay, snap);
  } else if (snap.rider.combo >= 2) {
    drawComboBurst(g, lay, snap);
  }

  if (snap.banner.visible) {
    drawActionSplash(g, lay, snap, motion);
  }

  drawTimerTape(g, lay, snap);
  if (snap.cue?.active && snap.phase === 'wave') drawCueDial(g, lay, snap.cue, snap.t, motion);
}

const CUE_COL: Record<CueState['state'], string> = { on: '#39ff7a', grace: '#ffd23b', off: '#ff3b7d' };
const CUE_WORD: Record<CueFix, string> = {
  none: 'ON CUE!',
  spin_up: 'SPIN UP!',
  slow_down: 'SLOW SPIN!',
  grind: 'GRIND!',
  push: 'PUSH!',
  ease_off: 'EASE OFF!',
};
/** Dial travel in rpm (left end → right end of the half-dial). */
const DIAL_MIN = 45;
const DIAL_MAX = 130;

/** Sticker glyph so the state reads without colour: check when on cue, up / down arrow for the fix. */
function cueGlyph(g: CanvasRenderingContext2D, fix: CueFix, x: number, y: number, r: number): void {
  g.save();
  g.translate(x, y);
  g.beginPath();
  if (fix === 'none') {
    g.moveTo(-r * 0.8, 0);
    g.lineTo(-r * 0.2, r * 0.6);
    g.lineTo(r * 0.9, -r * 0.6);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = r * 0.7;
    g.strokeStyle = '#120821';
    g.stroke();
    g.lineWidth = r * 0.36;
    g.strokeStyle = '#ffffff';
    g.stroke();
  } else {
    const d = fix === 'spin_up' || fix === 'push' ? -1 : 1;
    g.moveTo(0, d * r);
    g.lineTo(r * 0.9, -d * r * 0.5);
    g.lineTo(r * 0.35, -d * r * 0.5);
    g.lineTo(r * 0.35, -d * r);
    g.lineTo(-r * 0.35, -d * r);
    g.lineTo(-r * 0.35, -d * r * 0.5);
    g.lineTo(-r * 0.9, -d * r * 0.5);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = Math.max(3, r * 0.36);
    g.strokeStyle = '#120821';
    g.stroke();
    g.fillStyle = '#ffffff';
    g.fill();
  }
  g.restore();
}

/** Live on-cue meter (Art Lab study spinfu/cue-gauge, r1b): a half-dial with a needle, the band as a green wedge,
 *  a state sticker that flips to SPIN UP! / PUSH! / GRIND! / SLOW SPIN! with an arrow, and the wave's running on-cue share. */
function drawCueDial(g: CanvasRenderingContext2D, lay: SpinFuLayout, cue: CueState, t: number, motion: number): void {
  const R = lay.cueR;
  const k = R / 112;
  const cx = lay.cue.x + 126 * k;
  const cy = lay.cue.y + (R + 14 * k) + 2;
  const col = CUE_COL[cue.state];
  // Each gauge judges its own half of the cue (the sim's `fix` names only the first one off), so both can go pink.
  const { rpmOff, powerOff } = cueHalves(cue);
  const offCol = cue.state === 'on' ? CUE_COL.on : col;
  const rpmCol = rpmOff ? offCol : CUE_COL.on;
  const u = (rpm: number) => Math.max(0, Math.min(1, (rpm - DIAL_MIN) / (DIAL_MAX - DIAL_MIN)));
  const ang = (rpm: number) => Math.PI + u(rpm) * Math.PI;
  g.save();
  // Backing plate: a translucent stage-purple card behind the whole cluster so the dial, sticker and
  // wave share read as one instrument over busy scenery (portrait puts props right behind it).
  {
    const pad = 10 * k;
    const bx = lay.cue.x - pad;
    const by = lay.cue.y - pad * 0.6;
    const bw = lay.cue.w + pad * 2;
    const bh = lay.cue.h + pad * 1.4;
    const grad = g.createLinearGradient(0, by, 0, by + bh);
    grad.addColorStop(0, 'rgba(42,20,66,0.34)');
    grad.addColorStop(1, 'rgba(42,20,66,0.62)');
    g.beginPath();
    g.roundRect(bx, by, bw, bh, 22 * k);
    g.fillStyle = grad;
    g.fill();
    g.lineWidth = Math.max(1.5, 2.5 * k);
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.stroke();
  }
  // Body: ink drop shadow, stage-purple face, state-coloured rim.
  g.beginPath();
  g.arc(cx + 6 * k, cy + 6 * k, R + 14 * k, Math.PI, 0);
  g.closePath();
  g.fillStyle = '#120821';
  g.fill();
  g.beginPath();
  g.arc(cx, cy, R + 14 * k, Math.PI, 0);
  g.closePath();
  g.fillStyle = '#1e1238';
  g.fill();
  // Each gauge's rim says whether ITS half of the cue is met, so the sticker's fix always points at the pink one.
  g.lineWidth = Math.max(3, 6 * k);
  g.strokeStyle = rpmCol;
  g.stroke();
  // Band wedge.
  const lo = cue.lo ?? DIAL_MIN;
  const hi = cue.hi ?? DIAL_MAX;
  g.beginPath();
  g.arc(cx, cy, R, ang(lo), ang(hi));
  g.lineWidth = 26 * k;
  g.strokeStyle = rpmOff ? 'rgba(57,255,122,0.55)' : '#39ff7a';
  g.stroke();
  // Ticks every 5 rpm, long every 20.
  for (let r = 50; r <= DIAL_MAX; r += 5) {
    const a = ang(r);
    const big = r % 20 === 0;
    const r0 = R - 20 * k;
    const r1 = R - (big ? 34 : 27) * k;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    g.lineWidth = big ? 4 * k : 2 * k;
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.stroke();
  }
  // Needle.
  const a = ang(cue.rpm);
  g.beginPath();
  g.moveTo(cx + Math.cos(a) * (R + 6 * k), cy + Math.sin(a) * (R + 6 * k));
  g.lineTo(cx + Math.cos(a + 1.5) * 12 * k, cy + Math.sin(a + 1.5) * 12 * k);
  g.lineTo(cx + Math.cos(a - 1.5) * 12 * k, cy + Math.sin(a - 1.5) * 12 * k);
  g.closePath();
  g.fillStyle = '#ffffff';
  g.fill();
  g.lineWidth = 3 * k;
  g.strokeStyle = '#120821';
  g.stroke();
  // Centre readout.
  comicText(g, `${Math.round(cue.rpm)}`, cx, cy - 34 * k, 52 * k, rpmCol, { ink: 7 * k, shadow: 4 * k });
  comicText(g, 'RPM', cx, cy - 2 * k, 18 * k, '#ffffff', { ink: 4 * k, shadow: 2 * k });
  // State sticker: flips to the fix (with an arrow) when you drift off cue.
  const fix: CueFix = cue.state === 'on' ? 'none' : cue.fix;
  g.save();
  g.translate(cx, cy + 38 * k);
  g.rotate(-0.05);
  const sc = cue.state === 'off' ? 1 + 0.08 * motion * (0.5 + 0.5 * Math.sin(t * Math.PI * 6)) : 1;
  g.scale(sc, sc);
  const sw = 220 * k;
  const sh = 46 * k;
  const skew = 10 * k;
  g.beginPath();
  g.moveTo(-sw / 2 + skew, -sh / 2);
  g.lineTo(sw / 2 + skew, -sh / 2);
  g.lineTo(sw / 2 - skew, sh / 2);
  g.lineTo(-sw / 2 - skew, sh / 2);
  g.closePath();
  g.fillStyle = col;
  g.fill();
  g.lineWidth = 4 * k;
  g.strokeStyle = '#120821';
  g.stroke();
  cueGlyph(g, fix, -82 * k, 0, 14 * k);
  // A judged call (HEAVE!, PUSH!!) replaces "ON CUE!": it moved the target. An optional SURGE! is a gold tick on the tube.
  comicText(g, fix === 'none' && cue.call && cue.callJudged !== false ? cue.call : CUE_WORD[fix], 14 * k, 0, 32 * k, '#ffffff', { ink: 6 * k, shadow: 3 * k });
  g.restore();
  comicText(g, `WAVE ON CUE ${Math.round(cue.pct * 100)}%`, cx, cy + 84 * k, 22 * k, '#fff599', { ink: 4 * k, shadow: 2 * k });
  drawCuePower(g, lay.cue.x + CUE_POWER_X * k, cy - (R + 14 * k), CUE_POWER_W * k, R + 14 * k, k, cue, powerOff ? offCol : null, t, motion);
  g.restore();
}

/** Which half of the cue is off right now (pure; mirrors the sim's judge in `cueFixFor`). */
export function cueHalves(cue: Pick<CueState, 'rpm' | 'lo' | 'hi' | 'ftp' | 'powerMin' | 'powerMax'>): { rpmOff: boolean; powerOff: boolean } {
  const rpmOff = (cue.lo !== undefined && cue.rpm < cue.lo) || (cue.hi !== undefined && cue.rpm > cue.hi);
  const f = cue.ftp;
  const powerOff = f !== undefined && ((cue.powerMin !== undefined && f < cue.powerMin) || (cue.powerMax !== undefined && f > cue.powerMax));
  return { rpmOff, powerOff };
}

/** Power thermometer beside the rpm dial: fill = live power, green zone = what the cue counts, white tick = the target.
 *  Its rim goes pink (and pulses) only when power is the half that's off, i.e. when the sticker says PUSH! / EASE OFF!. */
function drawCuePower(
  g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number, cue: CueState,
  offCol: string | null, t: number, motion: number,
): void {
  const judged = cue.powerMin !== undefined || cue.powerMax !== undefined;
  // Scale: the target sits at ~60 % of the tube so there's visible headroom to surge into.
  const ref = cue.powerMin ?? (cue.powerMax !== undefined ? cue.powerMax / 1.3 : Math.max(0.6, cue.ftp ?? 0.6));
  const surge = cue.call && cue.callJudged === false ? cue.callFtp : undefined;
  const top = Math.max(0.4, ref / 0.6, (surge ?? 0) * 1.12);
  const v = (f: number) => y + h - Math.max(0, Math.min(1, f / top)) * h;
  const r = w / 2;
  const tube = () => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  g.save();
  tube();
  g.fillStyle = '#1e1238';
  g.fill();
  g.save();
  tube();
  g.clip();
  if (judged) {
    // Zone the cue counts.
    const zTop = v(cue.powerMax ?? top * 2);
    const zBot = v(cue.powerMin ?? 0);
    g.fillStyle = offCol ? 'rgba(57,255,122,0.4)' : 'rgba(57,255,122,0.7)';
    g.fillRect(x, zTop, w, zBot - zTop);
  }
  const f = cue.ftp ?? 0;
  const fy = v(f);
  g.fillStyle = offCol ?? '#ffd23b';
  g.fillRect(x + w * 0.22, fy, w * 0.56, y + h - fy);
  g.restore();
  // Target tick (the edge of the zone that matters).
  if (judged) {
    const edge = cue.powerMin ?? cue.powerMax!;
    const ty = v(edge);
    g.beginPath();
    g.moveTo(x - 6 * k, ty);
    g.lineTo(x + w + 6 * k, ty);
    g.lineWidth = 5 * k;
    g.strokeStyle = '#120821';
    g.stroke();
    g.lineWidth = 2.5 * k;
    g.strokeStyle = '#ffffff';
    g.stroke();
  }
  if (surge !== undefined) {
    // Optional surge (a Golden Surge Runner is out): a gold tick to reach for, labelled above the tube.
    const sy = v(surge);
    g.beginPath();
    g.moveTo(x - 8 * k, sy);
    g.lineTo(x + w + 8 * k, sy);
    g.lineWidth = 7 * k;
    g.strokeStyle = '#120821';
    g.stroke();
    g.lineWidth = 4 * k;
    g.strokeStyle = '#ffd23b';
    g.stroke();
    const blink = 0.75 + 0.25 * Math.sin(t * Math.PI * 4) * motion;
    g.globalAlpha = blink;
    comicText(g, cue.call!, x + w / 2, y - 14 * k, 18 * k, '#ffd23b', { ink: 4 * k, shadow: 2 * k });
    g.globalAlpha = 1;
  }
  const pulse = offCol ? 1 + 0.5 * motion * (0.5 + 0.5 * Math.sin(t * Math.PI * 6)) : 1;
  tube();
  g.lineWidth = Math.max(3, 5 * k) * pulse;
  g.strokeStyle = offCol ?? (judged ? '#39ff7a' : '#ffffff');
  g.stroke();
  comicText(g, cue.watts !== undefined ? `${cue.watts}` : '—', x + w / 2, y + h + 22 * k, 28 * k, offCol ?? '#ffffff', { ink: 5 * k, shadow: 3 * k });
  comicText(g, 'WATTS', x + w / 2, y + h + 44 * k, 14 * k, '#ffffff', { ink: 3 * k, shadow: 2 * k });
  g.restore();
}

function drawCurtains(g: CanvasRenderingContext2D, W: number, H: number, close: number): void {
  // 0.515 per side ensures left & right velvet curtains meet and overlap cleanly at center when close === 1!
  const sideW = W * 0.515 * Math.min(1, close);
  const pleats = 6;
  g.save();
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? 0 : W - sideW;
    const grad = g.createLinearGradient(x0, 0, x0 + sideW, 0);
    grad.addColorStop(0, '#780823');
    grad.addColorStop(0.5, '#d41240');
    grad.addColorStop(1, '#61061c');
    g.fillStyle = grad;
    g.fillRect(x0, 0, sideW, H);

    g.fillStyle = 'rgba(255, 195, 130, 0.14)';
    for (let i = 0; i < pleats; i++) {
      g.fillRect(x0 + (i / pleats) * sideW, 0, sideW / (pleats * 2.5), H);
    }

    const trimX = side < 0 ? sideW - 10 : W - sideW;
    g.fillStyle = '#ffd836';
    g.fillRect(trimX, 0, 10, H);
    g.fillStyle = '#120821';
    g.fillRect(side < 0 ? sideW : W - sideW - 4, 0, 4, H);
  }
  g.restore();
}

/** Tailored per-weapon impact FX: balloon pop-rings, anime slashes, wind gusts, splashes, pink slaps, or selective comic bangs! */
function drawImpactFx(g: CanvasRenderingContext2D, im: ProjectedImpact, lay: SpinFuLayout): void {
  if (im.y > lay.safe.y + lay.safe.h - 20 || im.y < lay.safe.y + 14) return;

  const alpha = im.u > 0.58 ? Math.max(0, 1 - (im.u - 0.58) / 0.42) : 1;
  const rot = (im.seed - 0.5) * 1.1;

  g.save();
  g.globalAlpha = alpha;
  g.translate(im.x, im.y - (im.word ? im.u * 28 : im.u * 10));

  switch (im.style) {
    case 'pop_ring': {
      // Crisp balloon POP ring + snappy radial pop-ticks in the balloon's own color (NO heavy black bang!)
      const r = 14 + im.u * 38 * im.size;
      g.strokeStyle = '#ffffff';
      g.lineWidth = Math.max(1.5, 5 * (1 - im.u));
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();

      g.strokeStyle = im.color;
      g.lineWidth = Math.max(1.5, 3.5 * (1 - im.u));
      g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        const a = rot + (i * Math.PI) / 3;
        g.beginPath();
        g.moveTo(Math.cos(a) * (r * 0.85), Math.sin(a) * (r * 0.85));
        g.lineTo(Math.cos(a) * (r * 1.38), Math.sin(a) * (r * 1.38));
        g.stroke();
      }
      break;
    }

    case 'slash': {
      // Razor-sharp diagonal anime knife/buzzsaw slash streak + juicy radial splash droplets!
      const len = 54 * im.size * (0.62 + im.u * 0.72);
      const thick = Math.max(1.5, 10 * (1 - im.u));
      g.save();
      g.rotate(rot * 0.7 - 0.55);
      g.fillStyle = im.accent;
      g.beginPath();
      g.moveTo(-len, 0);
      g.quadraticCurveTo(0, -thick, len, 0);
      g.quadraticCurveTo(0, thick, -len, 0);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(-len * 0.78, 0);
      g.quadraticCurveTo(0, -thick * 0.45, len * 0.78, 0);
      g.quadraticCurveTo(0, thick * 0.45, -len * 0.78, 0);
      g.closePath();
      g.fill();
      g.restore();

      // Juicy splatter burst & droplets flying out from the cut!
      const splashR = 14 + im.u * 52 * im.size;
      for (let i = 0; i < 8; i++) {
        const a = rot * 2.1 + (i * Math.PI * 2) / 8 + (i % 2) * 0.22;
        const dist = splashR * (0.65 + (i % 3) * 0.24);
        const dropR = Math.max(2, (7.5 - (i % 3) * 1.5) * (1 - im.u * 0.72));
        const dx = Math.cos(a) * dist;
        const dy = Math.sin(a) * dist + im.u * im.u * 18;
        g.fillStyle = i % 3 === 0 ? im.accent : im.color;
        g.beginPath();
        g.ellipse(dx, dy, dropR * 1.35, dropR * 0.85, a, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(dx - dropR * 0.25, dy - dropR * 0.25, dropR * 0.28, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }

    case 'wind': {
      // Graceful curving cartoon wind-gust swirl ribbons!
      const r = 16 + im.u * 30 * im.size;
      g.rotate(rot + im.u * 1.6);
      g.lineCap = 'round';
      for (let i = 0; i < 2; i++) {
        g.strokeStyle = i === 0 ? '#ffffff' : '#8ce4ff';
        g.lineWidth = Math.max(2, (5 - i) * (1 - im.u * 0.7));
        g.beginPath();
        g.arc(i * 6 - 3, i * 4 - 2, r * (0.7 + i * 0.3), i * 1.4, i * 1.4 + Math.PI * 1.15);
        g.stroke();
      }
      break;
    }

    case 'splash': {
      // Bright watery / soapy ripple ring + flying splash droplets!
      const r = 12 + im.u * 34 * im.size;
      g.strokeStyle = im.accent;
      g.lineWidth = Math.max(1.5, 4 * (1 - im.u));
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 5; i++) {
        const a = rot + (i * Math.PI * 2) / 5;
        const d = r * 1.15;
        g.beginPath();
        g.arc(Math.cos(a) * d, Math.sin(a) * d, Math.max(2, 5 * (1 - im.u)), 0, Math.PI * 2);
        g.fill();
      }
      break;
    }

    case 'sparkle': {
      // Crisp twinkling 4-point comic diamond stars (clean for dusters, shredder, grater)!
      const s = 18 * im.size * (0.5 + Math.sin(im.u * Math.PI) * 0.8);
      for (let i = 0; i < 3; i++) {
        const ox = Math.cos(rot + i * 2.1) * (10 + im.u * 26);
        const oy = Math.sin(rot + i * 2.1) * (10 + im.u * 22);
        const sz = s * (i === 0 ? 1 : 0.65);
        g.fillStyle = i === 0 ? '#ffffff' : im.color;
        g.beginPath();
        g.moveTo(ox, oy - sz);
        g.quadraticCurveTo(ox, oy, ox + sz, oy);
        g.quadraticCurveTo(ox, oy, ox, oy + sz);
        g.quadraticCurveTo(ox, oy, ox - sz, oy);
        g.quadraticCurveTo(ox, oy, ox, oy - sz);
        g.closePath();
        g.fill();
      }
      break;
    }

    case 'slap': {
      // Cheeky, compact hot-pink & white slap-spark with crisp radial lines!
      const pop = im.u < 0.2 ? 0.4 + (im.u / 0.2) * 0.75 : 1.15 - ((im.u - 0.2) / 0.8) * 0.35;
      const r = 24 * im.size;
      g.scale(pop, pop);
      drawStarburst(g, 0, 0, r, r * 0.88, 8, rot, 0.42, im.seed);
      g.fillStyle = '#ff4da6';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
      drawStarburst(g, 0, 0, r * 0.5, r * 0.44, 6, rot + 0.3, 0.45, im.seed);
      g.fillStyle = '#fff5fa';
      g.fill();
      break;
    }

    case 'crash': {
      // Refined, selectively sized flat comic-book crash starburst (ONLY on heavy hits & Strike/Spare/Bosses!)
      const pop = im.u < 0.18 ? 0.42 + (im.u / 0.18) * 0.72 : 1.14 - ((im.u - 0.18) / 0.82) * 0.34;
      const r = 28 * im.size;
      g.scale(pop, pop);

      drawStarburst(g, 0, 0, r, r * 0.88, 9, rot, 0.56, im.seed);
      g.fillStyle = im.color;
      g.fill();
      g.lineWidth = 2.4;
      g.strokeStyle = '#ffffff';
      g.stroke();

      drawStarburst(g, 0, 0, r * 0.68, r * 0.58, 7, rot + 0.35, 0.52, im.seed + 1);
      g.fillStyle = im.accent;
      g.fill();

      drawStarburst(g, 0, 0, r * 0.36, r * 0.3, 6, rot - 0.25, 0.5, im.seed + 2);
      g.fillStyle = '#ffffff';
      g.fill();
      break;
    }
  }

  // Special comic callout word ONLY for Strike / Spare / K.O. / Break / Oof!
  if (im.word) {
    g.rotate(-0.08);
    comicText(g, im.word, 0, -4, Math.round(36 * Math.min(1.4, im.size)), '#fff566', {
      ink: 7,
      shadow: 5,
      sticker: true,
    });
  }

  g.restore();
}

function drawMinimalHud(g: CanvasRenderingContext2D, lay: SpinFuLayout, snap: SpinFuSnapshot): void {
  const { x, y, h } = lay.header;
  g.save();
  comicText(g, `WAVE ${snap.waveNumber}`, x + 6, y + h * 0.28, Math.max(20, h * 0.42), '#ffd836', {
    align: 'left',
    ink: 5,
    shadow: 3,
  });
  comicText(g, `${snap.rider.score.toLocaleString()}`, x + 6, y + h * 0.78, Math.max(28, h * 0.62), '#ffffff', {
    align: 'left',
    ink: 6,
    shadow: 4,
  });

  // Rhythm-Heaven 4-Beat Telegraph Ribbon ("SPEED UP! ● ● ○ ○") OR Active Twist Ribbon ("FEEDING FRENZY!!" / "BOSS AUDIT!!")
  if (snap.midRush.telegraph || snap.midRush.active) {
    const cx = lay.safe.x + lay.safe.w / 2;
    const cy = lay.header.y + lay.header.h * 0.48;
    const isTelegraph = snap.midRush.telegraph;
    const beatPulse = isTelegraph ? 1 + Math.abs(Math.sin(snap.t * Math.PI * 2)) * 0.09 : 1 + Math.sin(snap.t * 18) * 0.06;
    const sx = beatPulse;
    const sy = 1 / Math.sqrt(beatPulse);
    g.save();
    g.translate(cx, cy);
    g.rotate(-0.04);
    g.scale(sx, sy);
    const rw = isTelegraph ? 264 : 236;
    const rh = isTelegraph ? 42 : 34;
    const sk = 12;
    g.beginPath();
    g.moveTo(-rw / 2 + sk, -rh / 2);
    g.lineTo(rw / 2 + sk, -rh / 2);
    g.lineTo(rw / 2 - sk, rh / 2);
    g.lineTo(-rw / 2 - sk, rh / 2);
    g.closePath();
    g.fillStyle = isTelegraph ? '#ff8c00' : '#ff2442';
    g.fill();
    g.lineWidth = 4;
    g.strokeStyle = isTelegraph ? '#ffffff' : '#ffd836';
    g.stroke();

    if (isTelegraph) {
      const targetRpm = snap.weapon.rpmMin;
      comicText(g, `SPEED UP! ${targetRpm}+`, 0, -6, 20, '#ffffff', { ink: 4, shadow: 2 });
      // 4 glowing Rhythm-Heaven beat pips (1 - 2 - 3 - 4!)
      for (let b = 1; b <= 4; b++) {
        const px = (b - 2.5) * 24;
        const lit = b <= snap.midRush.beat;
        g.beginPath();
        g.arc(px, 11, lit ? 5.5 : 4, 0, Math.PI * 2);
        g.fillStyle = lit ? '#fff566' : 'rgba(18, 8, 33, 0.55)';
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#120821';
        g.stroke();
      }
    } else {
      comicText(g, snap.midRush.label, 0, 1, 24, '#fff566', { ink: 5, shadow: 3 });
    }
    g.restore();
  }
  g.restore();
}

function drawSprintCounter(g: CanvasRenderingContext2D, lay: SpinFuLayout, snap: SpinFuSnapshot): void {
  const { x, y, w, h } = lay.combo;
  const cx = x + w * 0.56;
  const cy = y + h * 0.42;
  const bounce = 1 + Math.sin(snap.t * 12) * 0.035;

  if (snap.conveyor.mode === 'loading') {
    const pctInt = Math.min(100, Math.round(snap.conveyor.loadingPct));
    const stalled = snap.conveyor.loadingStalled;
    const isLaundry = snap.pairingId === 'laundry_spin';
    const isVinyl = snap.pairingId === 'vinyl_dj';
    const isCable = snap.pairingId === 'sky_cablecar';
    const mainCol = isLaundry ? '#4de6ff' : isVinyl ? '#ff4da6' : isCable ? '#39d98a' : '#00f0ff';
    const badgeText = stalled ? 'STALLED!' : isLaundry ? 'CLEAN' : isVinyl ? 'GROOVY' : isCable ? 'SUMMIT' : 'LOADED';
    const headerTitle = isLaundry
      ? 'SPIN CYCLE...'
      : isVinyl
        ? 'VINYL GROOVE...'
        : isCable
          ? 'ALPINE CABLE CAR...'
          : 'LOADING MORE GAME...';
    g.save();
    g.translate(cx, cy);
    g.rotate(0.04);
    g.scale(bounce, bounce);
    comicText(g, `${pctInt}%`, 0, -8, Math.max(40, h * 0.84), stalled ? '#ff9500' : pctInt >= 100 ? '#39ff7a' : mainCol, {
      ink: 7,
      shadow: 5,
      sticker: true,
    });
    comicText(g, badgeText, 0, h * 0.42, Math.max(17, h * 0.34), '#ffffff', {
      ink: 5,
      shadow: 3,
    });
    g.restore();

    // Chill recovery marquee & rotating status ticker!
    const lx = lay.safe.x + lay.safe.w / 2;
    const ly = lay.header.y + lay.header.h + 18;
    const pulse = stalled ? 1 + Math.sin(snap.t * 20) * 0.05 : 1 + Math.sin(snap.t * 7) * 0.025;
    g.save();
    g.translate(lx, ly);
    g.scale(pulse, pulse);
    comicText(g, headerTitle, 0, -14, 26, mainCol, { ink: 6, shadow: 4, sticker: true });
    const statusText = stalled ? 'PEDAL TO KEEP SPINNING!!' : snap.conveyor.loadingStatus || 'SPINNING UP...';
    comicText(g, statusText, 0, 20, 18, stalled ? '#ff9500' : '#fff566', { ink: 4, shadow: 3 });
    g.restore();
    return;
  }

  g.save();
  g.translate(cx, cy);
  g.rotate(0.05);
  g.scale(bounce, bounce);
  comicText(g, `${snap.conveyor.cuts}`, 0, -8, Math.max(40, h * 0.86), '#fff566', {
    ink: 7,
    shadow: 5,
    sticker: true,
  });
  comicText(g, snap.conveyor.unitLabel, 0, h * 0.42, Math.max(18, h * 0.36), '#ffffff', {
    ink: 5,
    shadow: 3,
  });
  if (snap.bestWaveRecord > 0) {
    comicText(g, `BEST ${snap.bestWaveRecord}`, 0, h * 0.78, Math.max(13, h * 0.24), '#8ce4ff', {
      ink: 4,
      shadow: 2,
    });
  }
  g.restore();

  // Skewed Paper-Jam / Stall Danger Gauge when output drops while an item presses against the front wheel!
  if (snap.conveyor.mode === 'conveyor' && snap.conveyor.jamPct > 0.14) {
    const jx = lay.safe.x + lay.safe.w / 2;
    const jy = lay.header.y + lay.header.h + 26;
    const jw = 210;
    const jh = 26;
    const sk = 10;
    const pct = Math.min(1, snap.conveyor.jamPct);
    const pulse = 1 + Math.sin(snap.t * 28) * 0.06;
    g.save();
    g.translate(jx, jy);
    g.scale(pulse, pulse);
    g.beginPath();
    g.moveTo(-jw / 2 + sk, -jh / 2);
    g.lineTo(jw / 2 + sk, -jh / 2);
    g.lineTo(jw / 2 - sk, jh / 2);
    g.lineTo(-jw / 2 - sk, jh / 2);
    g.closePath();
    g.fillStyle = '#1b0a24';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = pct > 0.7 ? '#ff1f4b' : '#ff7b1c';
    g.fillRect(-jw / 2 - sk, -jh / 2, (jw + sk * 2) * pct, jh);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = '#ffd836';
    g.stroke();
    comicText(g, 'SPIN!! JAM!', 0, 1, 20, '#ffffff', { ink: 4, shadow: 2 });
    g.restore();
  }

  // Inverted Factory Siege: Stamping Press Charge Bar!
  if (snap.conveyor.mode === 'factory') {
    const fx = lay.safe.x + lay.safe.w / 2;
    const fy = lay.header.y + lay.header.h + 24;
    const fw = 236;
    const fh = 22;
    const sk = 10;
    const pct = Math.max(0, Math.min(1, snap.conveyor.factoryCharge ?? 0));
    const isBoss = snap.weightClass === 'boss';
    const isHeavy = snap.weightClass === 'heavy' || isBoss;
    const isLaneWar = snap.pairingId === 'duck_lanewar';
    const factoryLabel = isBoss
      ? 'EMPEROR SIEGE PRESS'
      : isLaneWar
        ? 'DUCK TUG-OF-WAR'
        : snap.pairingId === 'factory_butts'
        ? 'JOGGER FACTORY STAMP'
        : isHeavy
          ? 'MEGA PRESS CHARGE'
          : 'DUCK FACTORY STAMP';
    g.save();
    g.translate(fx, fy);
    comicText(g, factoryLabel, 0, -23, 19, '#ffd836', { ink: 4, shadow: 3 });
    g.beginPath();
    g.moveTo(-fw / 2 + sk, -fh / 2);
    g.lineTo(fw / 2 + sk, -fh / 2);
    g.lineTo(fw / 2 - sk, fh / 2);
    g.lineTo(-fw / 2 - sk, fh / 2);
    g.closePath();
    g.fillStyle = '#18102e';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = isHeavy ? '#ff5c26' : '#00f0ff';
    g.fillRect(-fw / 2 - sk, -fh / 2, (fw + sk * 2) * pct, fh);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = '#ffd836';
    g.stroke();

    // Rival guard (tug-of-war: tower HP) — what you're wearing down. Sits on the rival's side of the screen.
    const guard = Math.max(0, Math.min(1, snap.conveyor.rivalGuard ?? 1));
    const stunned = (snap.conveyor.rivalBonkedS ?? 0) > 0.02;
    const gw = 150;
    const gh = 14;
    const gx = Math.min(lay.safe.w / 2 - gw / 2 - 16, fw / 2 + gw / 2 + 36);
    comicText(g, stunned ? 'STUNNED!' : isLaneWar ? 'RIVAL TOWER' : 'RIVAL GUARD', gx, -21, 15, stunned ? '#ffd836' : '#ff6b8a', { ink: 3, shadow: 2 });
    g.beginPath();
    g.rect(gx - gw / 2, -gh / 2 + 2, gw, gh);
    g.fillStyle = '#18102e';
    g.fill();
    g.fillStyle = stunned ? '#ffd836' : guard < 0.35 ? '#ff7a3d' : '#ff3b5c';
    g.fillRect(gx - gw / 2, -gh / 2 + 2, gw * (stunned ? 1 : guard), gh);
    g.lineWidth = 3;
    g.strokeStyle = '#ffffff';
    g.stroke();
    g.restore();
  }

  // Waiter on a Bike Tightrope: Live Spirit-Level Balance Meter (centered green sweet-spot + wobbling golden needle!)
  if (snap.conveyor.mode === 'balance') {
    const bx = lay.safe.x + lay.safe.w / 2;
    const by = lay.header.y + lay.header.h + 24;
    const bw = 260;
    const bh = 22;
    const tilt = Math.max(-1, Math.min(1, snap.conveyor.balanceTilt ?? 0));
    const sweet = Math.max(0.1, Math.min(0.6, snap.conveyor.balanceSweet ?? 0.48));
    const inSweet = Math.abs(tilt) <= sweet;
    const encore = !!snap.conveyor.balanceEncore;
    g.save();
    g.translate(bx, by);
    if (encore) {
      const pulse = 1 + Math.sin(snap.t * 6) * 0.05;
      g.save();
      g.translate(0, 36);
      g.scale(pulse, pulse);
      comicText(g, `ENCORE! ${snap.conveyor.balanceStack ?? 0} PLATES UP`, 0, 0, 18, '#ffd836', { ink: 4, shadow: 3 });
      g.restore();
    }
    comicText(
      g,
      inSweet ? 'SWEET SPOT — HOLD STEADY!' : tilt < 0 ? 'SPEED UP! →' : '← EASE OFF!',
      0,
      -23,
      19,
      inSweet ? '#39ff7a' : '#ff9500',
      { ink: 4, shadow: 3 },
    );
    g.fillStyle = '#18102e';
    g.fillRect(-bw / 2, -bh / 2, bw, bh);
    // Glowing green center sweet-spot band (narrows as the act gets harder; needle spans ±0.46·bw)
    g.fillStyle = 'rgba(57, 255, 122, 0.36)';
    g.fillRect(-bw * 0.46 * sweet, -bh / 2, bw * 0.92 * sweet, bh);
    g.strokeStyle = inSweet ? '#39ff7a' : '#ffd836';
    g.lineWidth = 4;
    g.strokeRect(-bw / 2, -bh / 2, bw, bh);
    // Live sliding golden tray needle!
    const nx = tilt * (bw * 0.46);
    g.fillStyle = inSweet ? '#fff566' : '#ff3b5c';
    g.beginPath();
    g.arc(nx, 0, 11, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#120821';
    g.stroke();
    // Telegraphed Circus Crosswind Gust indicator!
    const windDir = snap.conveyor.windDir ?? 0;
    if (windDir !== 0) {
      const gustPulse = 1 + Math.sin(snap.t * 14) * 0.08;
      g.save();
      g.translate(windDir < 0 ? -bw / 2 - 74 : bw / 2 + 74, 0);
      g.scale(gustPulse, gustPulse);
      comicText(g, windDir < 0 ? '← WIND' : 'WIND →', 0, 2, 18, '#7ceeff', { ink: 4, shadow: 3 });
      g.restore();
    }
    g.restore();
  }

  // Bike-Powered Carnival Slingshot: Elastic Tension Charge Bar!
  if (snap.conveyor.mode === 'launcher') {
    const lx = lay.safe.x + lay.safe.w / 2;
    const ly = lay.header.y + lay.header.h + 24;
    const lw = 236;
    const lh = 22;
    const sk = 10;
    const flying = (snap.conveyor.launchFlight ?? 0) > 0;
    const pct = flying ? 1 : Math.max(0, Math.min(1, snap.conveyor.launchCharge ?? 0));
    g.save();
    g.translate(lx, ly);
    comicText(g, flying ? 'LAUNCHING!!' : 'SLINGSHOT TENSION', 0, -23, 19, flying ? '#39ff7a' : '#ffd836', {
      ink: 4,
      shadow: 3,
    });
    g.beginPath();
    g.moveTo(-lw / 2 + sk, -lh / 2);
    g.lineTo(lw / 2 + sk, -lh / 2);
    g.lineTo(lw / 2 - sk, lh / 2);
    g.lineTo(-lw / 2 - sk, lh / 2);
    g.closePath();
    g.fillStyle = '#18102e';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = flying ? '#39ff7a' : pct > 0.78 ? '#ff2442' : '#ffd836';
    g.fillRect(-lw / 2 - sk, -lh / 2, (lw + sk * 2) * pct, lh);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = '#ffd836';
    g.stroke();
    g.restore();
  }

  // Bike-Powered Piano Hoist Climb: Vertical Floor Hoist Gauge!
  if (snap.conveyor.mode === 'climb') {
    const cx2 = lay.safe.x + lay.safe.w / 2;
    const cy2 = lay.header.y + lay.header.h + 24;
    const cw = 236;
    const ch = 22;
    const sk = 10;
    const pct = Math.max(0, Math.min(1, snap.conveyor.climbHeight ?? 0));
    const slip = Boolean(snap.conveyor.climbSlipping);
    g.save();
    g.translate(cx2, cy2);
    comicText(
      g,
      slip
        ? 'SLIPPING! PEDAL HARD!'
        : snap.pairingId === 'espresso_press'
          ? `BREWING FLOOR ${snap.conveyor.cuts + 1}`
          : `HOISTING TO FLOOR ${snap.conveyor.cuts + 1}`,
      0,
      -23,
      19,
      slip ? '#ff5c26' : '#7ceeff',
      { ink: 4, shadow: 3 },
    );
    g.beginPath();
    g.moveTo(-cw / 2 + sk, -ch / 2);
    g.lineTo(cw / 2 + sk, -ch / 2);
    g.lineTo(cw / 2 - sk, ch / 2);
    g.lineTo(-cw / 2 - sk, ch / 2);
    g.closePath();
    g.fillStyle = '#18102e';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = slip ? '#ff3b5c' : '#ffd836';
    g.fillRect(-cw / 2 - sk, -ch / 2, (cw + sk * 2) * pct, ch);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = slip ? '#ff5c26' : '#ffd836';
    g.stroke();
    g.restore();
  }

  // Rope Tug-of-War: rope meter (left end = rival in the mud) + heave telegraph + round score.
  if (snap.conveyor.mode === 'tug') {
    const tx = lay.safe.x + lay.safe.w / 2;
    const ty = lay.header.y + lay.header.h + 24;
    const tw = 280;
    const th = 22;
    const pos = Math.max(-1, Math.min(1, snap.conveyor.tugPos ?? 0));
    const heave = snap.conveyor.tugHeave ?? 0;
    const splash = snap.conveyor.tugSplash ?? null;
    const gaining = (snap.conveyor.tugRiderForce ?? 0) > (snap.conveyor.tugRivalForce ?? 0) + 0.02;
    const label = splash === 'rival'
      ? 'SPLAT! INTO THE MUD THEY GO!'
      : splash === 'rider'
        ? 'MUD BATH... NEXT ROUND!'
        : heave === 1
          ? 'BRACE! HEAVE INCOMING!'
          : heave === 2
            ? 'HEAVE!! PULL HARDER!'
            : gaining
              ? 'GAINING! KEEP PULLING!'
              : 'PULL! DRAG THEM IN!';
    const labelCol = splash === 'rival' ? '#39ff7a' : splash === 'rider' || heave === 2 ? '#ff3b5c' : heave === 1 ? '#ff9500' : gaining ? '#39ff7a' : '#ffd836';
    g.save();
    g.translate(tx, ty);
    comicText(g, label, 0, -23, 19, labelCol, { ink: 4, shadow: 3 });
    g.fillStyle = '#18102e';
    g.fillRect(-tw / 2, -th / 2, tw, th);
    // Win zone (left, rival dragged in) and danger zone (right, you dragged in).
    g.fillStyle = 'rgba(57, 255, 122, 0.4)';
    g.fillRect(-tw / 2, -th / 2, tw * 0.12, th);
    g.fillStyle = 'rgba(255, 59, 92, 0.4)';
    g.fillRect(tw / 2 - tw * 0.12, -th / 2, tw * 0.12, th);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, -th / 2);
    g.lineTo(0, th / 2);
    g.stroke();
    g.strokeStyle = labelCol;
    g.lineWidth = 4;
    g.strokeRect(-tw / 2, -th / 2, tw, th);
    const nx = pos * (tw / 2 - 10);
    g.fillStyle = '#ff3b5c';
    g.beginPath();
    g.arc(nx, 0, 11, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#120821';
    g.stroke();
    comicText(g, 'YOU', -tw / 2 - 26, 2, 16, '#7ceeff', { ink: 3, shadow: 2 });
    comicText(g, 'THEM', tw / 2 + 30, 2, 16, '#ff8fa3', { ink: 3, shadow: 2 });
    comicText(g, `ROUNDS ${snap.conveyor.cuts} – ${snap.conveyor.tugLosses ?? 0}`, 0, 36, 16, '#ffffff', { ink: 3, shadow: 2 });
    g.restore();
  }

  // Harbor Winch Tug-of-War Catch Label + Progress Bar with Rarity-Tier Styling!
  if (snap.conveyor.mode === 'winch' && snap.conveyor.winchCatchLabel) {
    const wx = lay.safe.x + lay.safe.w / 2;
    const wy = lay.header.y + lay.header.h + 24;
    const ww = 248;
    const wh = 24;
    const sk = 10;
    const pct = Math.max(0, Math.min(1, snap.conveyor.winchProgress));
    const tier = snap.conveyor.winchCatchTier ?? 'common';
    const isRare = tier === 'rare';
    const isUncommon = tier === 'uncommon';
    const labelColor = isRare ? '#ff5cff' : isUncommon ? '#ffd836' : '#ffffff';
    const barColor = isRare
      ? '#ff3bff'
      : snap.conveyor.winchTension > 0.65 || isUncommon
        ? '#ffd836'
        : '#38e8ff';
    g.save();
    g.translate(wx, wy);
    if (isRare) {
      const pulse = 1 + Math.sin(snap.t * 14) * 0.06;
      g.scale(pulse, pulse);
      comicText(g, `★ RARE! ${snap.conveyor.winchCatchLabel} ★`, 0, -25, 22, labelColor, { ink: 5, shadow: 3, sticker: true });
    } else {
      comicText(g, snap.conveyor.winchCatchLabel, 0, -24, 22, labelColor, { ink: 5, shadow: 3 });
    }
    g.beginPath();
    g.moveTo(-ww / 2 + sk, -wh / 2);
    g.lineTo(ww / 2 + sk, -wh / 2);
    g.lineTo(ww / 2 - sk, wh / 2);
    g.lineTo(-ww / 2 - sk, wh / 2);
    g.closePath();
    g.fillStyle = '#18102e';
    g.fill();
    g.save();
    g.clip();
    g.fillStyle = barColor;
    g.fillRect(-ww / 2 - sk, -wh / 2, (ww + sk * 2) * pct, wh);
    g.restore();
    g.lineWidth = 4;
    g.strokeStyle = isRare ? '#ffd836' : isUncommon ? '#ffaa00' : '#120821';
    g.stroke();
    g.restore();
  }
}

function drawComboBurst(g: CanvasRenderingContext2D, lay: SpinFuLayout, snap: SpinFuSnapshot): void {
  const { x, y, w, h } = lay.combo;
  const cx = x + w * 0.62;
  const cy = y + h * 0.35;
  // Playful elastic squash-and-stretch heartbeat (sx and sy breathe out of phase!)
  const beat = Math.sin(snap.t * 14);
  const sx = 1 + beat * (snap.weapon.fever ? 0.095 : 0.06);
  const sy = 1 / Math.max(0.82, sx);

  g.save();
  g.translate(cx, cy);
  g.rotate(0.08 + beat * 0.03);
  g.scale(sx, sy);

  drawStarburst(g, 0, 0, w * 0.46, h * 0.56, 11, snap.t * 0.6, 0.72);
  g.fillStyle = snap.weapon.fever ? '#ff2442' : '#ff9500';
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#120821';
  g.stroke();

  comicText(g, `${snap.rider.combo}x`, 0, -2, Math.max(30, h * 0.68), '#fff566', {
    ink: 6,
    shadow: 4,
  });
  if (snap.weapon.fever) {
    comicText(g, 'FEVER!', 0, h * 0.42, Math.max(16, h * 0.32), '#ffffff', {
      ink: 4,
      shadow: 3,
    });
  }
  g.restore();
}

function drawActionSplash(
  g: CanvasRenderingContext2D,
  lay: SpinFuLayout,
  snap: SpinFuSnapshot,
  motion = 1,
): void {
  const { x, y, w, h } = lay.banner;
  const b = snap.banner;
  const cx = x + w / 2;
  // Keep intro/transition action callouts above center stage so the rider's dramatic drop & landing squash shine unobstructed!
  const cy = b.stamp ? y + h / 2 : lay.safe.y + Math.max(h * 0.4, lay.safe.h * 0.23);
  const scaleMod = b.stamp ? 1 : 0.82;

  const p = b.progress;
  // Classic WarioWare rubber-stamp squash-and-stretch slam:
  // plunges in tall & narrow -> slams WIDE & FLAT -> rebounds tall -> settles cleanly!
  let sx = 1;
  let sy = 1;
  if (p < 0.1) {
    const u = p / 0.1;
    sx = 0.72 + u * 0.64; // 0.72 -> 1.36 wide slam!
    sy = 1.65 - u * 0.92; // 1.65 -> 0.73 flat pancake!
  } else if (p < 0.24) {
    const u = (p - 0.1) / 0.14;
    const damp = Math.exp(-u * 3.5);
    const osc = Math.cos(u * Math.PI * 2.2) * damp;
    sx = 1 + osc * 0.32;
    sy = 1 - osc * 0.26;
  } else if (p > 0.84) {
    const u = (p - 0.84) / 0.16;
    sx = 1 + u * 0.35;
    sy = Math.max(0.2, 1 - u * 0.55);
  } else {
    const breathe = Math.sin(snap.t * 20) * 0.032;
    sx = 1 + breathe;
    sy = 1 - breathe;
  }
  // Reduced motion: no squash slam, just the settled stamp (fade only).
  if (motion < 0.5) {
    sx = 1;
    sy = 1;
  }
  const alpha = p > 0.84 ? Math.max(0, 1 - (p - 0.84) / 0.16) : 1;

  g.save();
  g.globalAlpha = alpha;
  g.translate(cx, cy);
  g.rotate(b.stamp ? -0.09 : -0.06);
  g.scale(sx * scaleMod, sy * scaleMod);

  const label = b.stamp ? b.stamp.label : b.callout;

  drawStarburst(g, 10, 10, w * 0.42, h * 0.58, 16, snap.t * 0.35, 0.72);
  g.fillStyle = '#120821';
  g.fill();

  drawStarburst(g, 0, 0, w * 0.42, h * 0.58, 16, snap.t * 0.35, 0.72);
  g.fillStyle = b.stamp
    ? b.stamp.rank === 'S'
      ? '#ff9500'
      : '#ff2f8e'
    : b.isBoss
      ? '#ff1f4b'
      : '#ffd836';
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#120821';
  g.stroke();

  drawStarburst(g, 0, 0, w * 0.34, h * 0.44, 16, snap.t * 0.35 + 0.1, 0.72);
  g.fillStyle = b.stamp ? '#ffe033' : b.isBoss ? '#ffd836' : '#ff3b7d';
  g.fill();

  const fontSize = Math.max(54, Math.round(h * 0.56));
  const grad = g.createLinearGradient(0, -fontSize * 0.5, 0, fontSize * 0.5);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.55, '#fff799');
  grad.addColorStop(1, '#ffcf24');
  const st = b.stamp;
  const lift = st?.isNewBest ? 12 : 0;
  comicText(g, label, 0, -lift, fontSize, grad, { ink: 10, shadow: 8, sticker: true });
  if (st?.isNewBest) {
    comicText(g, '★ NEW BEST! ★', 0, -lift + fontSize * 0.56, Math.max(22, Math.round(fontSize * 0.4)), '#38f2ff', {
      ink: 6,
      shadow: 4,
      sticker: true,
    });
  }

  g.restore();
  if (st) drawWhyRibbon(g, lay, st, p, alpha, cx, cy + h * 0.5 * scaleMod, motion);
}

/**
 * Art Lab `spinfu/rank-stamp` r1b: the "why" ribbon under the rank burst. It slides in flat (not squashed) after the
 * slam so the numbers stay crisp, explains the grade ("ON CUE 82%") and, when a boss bowed out, adds a sub-tag.
 * Stays above the shell HUD (`lay.safe` already excludes insets).
 */
function drawWhyRibbon(
  g: CanvasRenderingContext2D,
  lay: SpinFuLayout,
  st: NonNullable<SpinFuSnapshot['banner']['stamp']>,
  p: number,
  alpha: number,
  cx: number,
  burstBottom: number,
  motion: number,
): void {
  const cueLine = st.cuePct !== undefined ? `ON CUE ${Math.round(st.cuePct * 100)}%` : undefined;
  const bowed = st.bossBowed ? 'SEE YOU NEXT ACT!' : undefined;
  const main = cueLine ?? bowed;
  if (!main) return;
  const sub = cueLine ? bowed : undefined;
  const u = Math.min(1, Math.max(0, (p - 0.22) / 0.14));
  if (u <= 0) return;
  const e = u * u * (3 - 2 * u);
  const k = Math.min(1, (lay.safe.w * 0.86) / 470);
  const rw = 470 * k;
  const rh = 62 * k;
  const tagH = sub ? 34 * k : 0;
  const pad = 8;
  const bottomLimit = lay.safe.y + lay.safe.h - pad - (sub ? rh / 2 + 22 * k + tagH / 2 : rh / 2);
  const cy = Math.min(burstBottom + rh * 0.3, bottomLimit);
  const good = (st.cuePct ?? 0) >= 0.8;
  const slide = motion < 0.5 ? 0 : (1 - e) * -260 * k;
  const skew = 16 * k;
  const quad = (w: number, h: number, sk: number) => {
    g.beginPath();
    g.moveTo(-w / 2 + sk, -h / 2);
    g.lineTo(w / 2 + sk, -h / 2);
    g.lineTo(w / 2 - sk, h / 2);
    g.lineTo(-w / 2 - sk, h / 2);
    g.closePath();
  };

  g.save();
  g.globalAlpha = alpha * e;
  g.translate(cx + slide, cy);
  g.rotate(-0.04);
  g.save();
  g.translate(6, 6);
  quad(rw, rh, skew);
  g.fillStyle = '#120821';
  g.fill();
  g.restore();
  quad(rw, rh, skew);
  g.fillStyle = cueLine ? (good ? '#22c266' : '#ff2f8e') : '#ff9500';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#120821';
  g.stroke();
  const fs = Math.round((cueLine ? 40 : 34) * k);
  comicText(g, main, cueLine ? -rw / 2 + 36 * k : 0, 0, fs, '#ffffff', {
    align: cueLine ? 'left' : 'center',
    ink: 6,
    shadow: 3,
  });
  if (cueLine && good) comicText(g, '✔', rw / 2 - 52 * k, 0, fs, '#ffffff', { ink: 6, shadow: 3 });
  if (sub) {
    g.translate(rw / 2 - 120 * k, rh / 2 + 22 * k);
    g.rotate(0.04);
    quad(250 * k, tagH, 8 * k);
    g.fillStyle = '#120821';
    g.fill();
    g.font = sfFont(Math.round(20 * k));
    g.fillStyle = '#ffd836';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(sub, 0, 1);
  }
  g.restore();
}

function drawTimerTape(g: CanvasRenderingContext2D, lay: SpinFuLayout, snap: SpinFuSnapshot): void {
  const { x, y, w, h } = lay.waveBar;
  const tag = WEIGHT_TAG[snap.weightClass];
  const progress =
    snap.phase === 'wave'
      ? Math.min(1, snap.phaseT / Math.max(1, snap.phaseDuration))
      : snap.phase === 'grade'
        ? 1
        : 0;
  const skew = 12;

  const poly = (ox: number, oy: number, width: number) => {
    g.beginPath();
    g.moveTo(x + ox + skew, y + oy);
    g.lineTo(x + ox + width + skew, y + oy);
    g.lineTo(x + ox + width, y + oy + h);
    g.lineTo(x + ox, y + oy + h);
    g.closePath();
  };

  g.save();
  poly(5, 5, w);
  g.fillStyle = '#120821';
  g.fill();

  poly(0, 0, w);
  g.fillStyle = '#1e1238';
  g.fill();

  g.save();
  poly(0, 0, w);
  g.clip();
  g.fillStyle = snap.studio.lastSpurt ? '#ff2442' : tag.color;
  g.fillRect(x, y, Math.max(6, (w + skew) * progress), h);
  g.restore();

  // Diegetic exertion rim glow around the skewed tape!
  poly(0, 0, w);
  g.lineWidth = 4;
  g.strokeStyle =
    snap.rider.exertionState === 'fever'
      ? '#ffd836'
      : snap.rider.exertionState === 'sweet'
        ? '#2de2a6'
        : '#120821';
  g.stroke();

  const remS = snap.phase === 'wave' ? Math.max(0, Math.ceil(snap.phaseDuration - snap.phaseT)) : 0;
  // Color-blind-safe ink-outlined geometric exertion badge paired with rim glow (sharp across all browsers/OS!)
  const ex = snap.rider.exertionState;
  const exColor = ex === 'fever' ? '#ffd836' : ex === 'sweet' ? '#2de2a6' : '#8cc4ff';
  const bx = x + 28;
  const by = y + h / 2;
  const br = Math.max(7, h * 0.34);
  g.save();
  g.translate(bx, by);
  g.beginPath();
  if (ex === 'fever') {
    // Crisp vector comic lightning bolt!
    g.moveTo(br * 0.15, -br * 1.12);
    g.lineTo(-br * 0.72, br * 0.08);
    g.lineTo(-br * 0.06, br * 0.08);
    g.lineTo(-br * 0.25, br * 1.12);
    g.lineTo(br * 0.72, -br * 0.12);
    g.lineTo(br * 0.06, -br * 0.12);
  } else if (ex === 'sweet') {
    // Crisp 5-point comic star!
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 === 0 ? br * 1.05 : br * 0.48;
      if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
  } else {
    // Crisp upward chevron ("spin up!")
    g.moveTo(0, -br * 0.92);
    g.lineTo(br * 0.92, br * 0.72);
    g.lineTo(-br * 0.92, br * 0.72);
  }
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = '#120821';
  g.stroke();
  g.fillStyle = exColor;
  g.fill();
  g.restore();

  comicText(g, tag.label, x + 44, y + h / 2, Math.max(16, h * 0.72), exColor, {
    align: 'left',
    ink: 4,
    shadow: 2,
  });
  if (snap.phase === 'wave') {
    comicText(g, `${remS}s`, x + w - 12, y + h / 2, Math.max(18, h * 0.78), '#fff599', {
      align: 'right',
      ink: 4,
      shadow: 2,
    });
  }
  g.restore();
}

/** Crisp 1-2 frame anime/manga impact frame: radial high-contrast edge speed-lines + bright accent rim pop! */
function drawImpactFrame(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  remainingS: number,
  accentColor: string,
): void {
  const intensity = Math.min(1, remainingS / 0.065);
  const cx = W * 0.5;
  const cy = H * 0.5;
  const maxR = Math.hypot(cx, cy);
  const innerR = Math.min(W, H) * 0.34;

  g.save();
  // Translucent radial accent screen-edge glow (leaves center stage crisp!)
  const rad = g.createRadialGradient(cx, cy, innerR * 0.85, cx, cy, maxR);
  rad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  rad.addColorStop(0.68, 'rgba(255, 255, 255, 0.14)');
  rad.addColorStop(1, accentColor);
  g.globalAlpha = intensity * 0.42;
  g.fillStyle = rad;
  g.fillRect(0, 0, W, H);

  // High-contrast manga impact wedges shooting inward from screen edges!
  const spikes = 22;
  g.globalAlpha = intensity * 0.88;
  for (let i = 0; i < spikes; i++) {
    const a = (i * Math.PI * 2) / spikes;
    const tipR = innerR * (0.9 + (i % 3) * 0.12);
    const halfSpread = i % 2 === 0 ? 0.048 : 0.028;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * tipR, cy + Math.sin(a) * tipR);
    g.lineTo(cx + Math.cos(a - halfSpread) * maxR * 1.15, cy + Math.sin(a - halfSpread) * maxR * 1.15);
    g.lineTo(cx + Math.cos(a + halfSpread) * maxR * 1.15, cy + Math.sin(a + halfSpread) * maxR * 1.15);
    g.closePath();
    g.fillStyle = i % 2 === 0 ? '#ffffff' : '#120821';
    g.fill();
  }
  g.restore();
}
