// Arcade card + picker preview for Cadenza (pure Canvas 2D; no renderer imports).
import type { MediaTimeline, Profile } from '../../contracts';
import { buildTrack, rateTrack, type Difficulty } from './sim/track';
import type { CadenzaSave } from './sim/sim';

export function progressLine(save: unknown): string | null {
  const s = save as CadenzaSave | undefined;
  if (!s?.plays) return null;
  return `${s.plays} ride${s.plays === 1 ? '' : 's'}${s.bestScore ? ` · best ${s.bestScore.toLocaleString()}` : ''}`;
}

/** Picker preview: the track's side profile (climbs/dives), block density, sprint markers, and an effort estimate. */
export function mediaPreview(g: CanvasRenderingContext2D, w: number, h: number, tl: MediaTimeline, profile: Readonly<Profile>): void {
  const save = profile.gameData.cadenza as CadenzaSave | undefined;
  const difficulty: Difficulty = save?.lastDifficulty ?? 'pro';
  const tr = buildTrack(tl, { difficulty, mode: 'mono', seed: 1 });
  const n = tr.height.length; let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) { lo = Math.min(lo, tr.height[i]); hi = Math.max(hi, tr.height[i]); }
  const top = 28, bot = h - 6, X = (p: number) => (p / tr.durationS) * w, Y = (v: number) => bot - ((v - lo) / (hi - lo || 1)) * (bot - top);
  for (const z of tr.zones) { g.fillStyle = `hsla(${z.hue},80%,50%,${z.kind === 'drop' ? 0.35 : 0.14})`; g.fillRect(X(z.t0), top, X(z.t1) - X(z.t0), bot - top); }
  // block density as a strip along the bottom
  const bins = Math.max(1, Math.floor(w / 3)), dens = new Array(bins).fill(0);
  for (const b of tr.blocks) dens[Math.min(bins - 1, Math.floor((b.t / tr.durationS) * bins))]++;
  const dmax = Math.max(1, ...dens);
  dens.forEach((c, i) => { g.fillStyle = `rgba(0,240,255,${0.15 + 0.85 * (c / dmax)})`; g.fillRect(i * 3, bot, 2, -4 - 10 * (c / dmax)); });
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
  for (let i = 0; i < n; i += 5) { const x = X(i / tr.hz), y = Y(tr.height[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
  g.fillStyle = '#ff2bd6'; g.font = 'bold 11px system-ui'; g.textAlign = 'center';
  for (const b of tr.rideBlocks) if (b.phase === 'sprint') g.fillText('⚡', X((b.t0 + b.t1) / 2), top + 11);
  const r = rateTrack(tr);
  g.textAlign = 'left'; g.fillStyle = '#e9e6ff'; g.font = 'bold 11px system-ui';
  g.fillText(`${difficulty.toUpperCase()} · ${r.blocksPerMin} blocks/min · ~${r.tss} TSS · ${r.minutesZ4} min Z4+ · ${'★'.repeat(r.stars)}`, 4, 13);
}
