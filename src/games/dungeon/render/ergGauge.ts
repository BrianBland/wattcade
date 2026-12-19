// ERG cadence-surge gauge: a small pixel bar under the hero's feet that fills while the rider
// holds the surge cadence (snapshot `player.ergSurge`, null in Grade mode, absent on older sims).
// Pure spec + a tiny allocation-free draw.

export interface ErgSurgeView { frac: number; cdLeft: number; armed: boolean }

export interface ErgGaugeSpec {
  /** 0..1 fill. */
  fill: number;
  /** Overall alpha (dim while resting or idle). */
  alpha: number;
  /** Fill colour. */
  color: string;
  /** Resting (cooldown / needs to drop cadence to re-arm). */
  resting: boolean;
}

const fin = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Reads the snapshot field defensively; returns null when there is nothing to draw. */
export function ergGaugeSpec(raw: unknown, t: number, reduced: boolean, out: ErgGaugeSpec): ErgGaugeSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const es = raw as Partial<ErgSurgeView>;
  const frac = Math.min(1, Math.max(0, fin(es.frac, 0)));
  const armed = es.armed !== false;
  out.resting = !armed;
  if (!armed) { out.fill = 0; out.alpha = 0.4; out.color = '#7d7690'; return out; }
  out.fill = frac;
  // Faint when idle so it reads as "available"; full while filling; a soft shimmer near the top
  // (steady under reduced motion).
  const shimmer = !reduced && frac > 0.8 ? 0.12 * (0.5 + 0.5 * Math.sin(t * 9)) : 0;
  out.alpha = frac > 0 ? Math.min(1, 0.85 + shimmer) : 0.45;
  out.color = frac >= 0.8 ? '#ffe27a' : '#ffb347';
  return out;
}

/** Bar geometry in world pixels, centred under the hero's feet. */
export const ERG_GAUGE_W = 18, ERG_GAUGE_H = 3;

export function drawErgGauge(g: CanvasRenderingContext2D, cx: number, footY: number, spec: ErgGaugeSpec): void {
  const x = Math.round(cx - ERG_GAUGE_W / 2), y = Math.round(footY + 3);
  const prev = g.globalAlpha;
  g.globalAlpha = prev * spec.alpha;
  g.fillStyle = '#120d1c';
  g.fillRect(x - 1, y - 1, ERG_GAUGE_W + 2, ERG_GAUGE_H + 2);
  g.fillStyle = spec.resting ? '#2a2536' : '#3a2a1a';
  g.fillRect(x, y, ERG_GAUGE_W, ERG_GAUGE_H);
  const fw = Math.round(ERG_GAUGE_W * spec.fill);
  if (fw > 0) {
    g.fillStyle = spec.color;
    g.fillRect(x, y, fw, ERG_GAUGE_H);
    g.fillStyle = '#fff6d0';
    g.fillRect(x, y, fw, 1);
  }
  if (spec.resting) { g.fillStyle = spec.color; g.fillRect(x, y + 1, ERG_GAUGE_W, 1); }
  g.globalAlpha = prev;
}
