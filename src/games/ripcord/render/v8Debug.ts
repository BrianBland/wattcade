// v8 plain-text debug overlay (ripcord.v8 on; the art pass replaces it): Demand, sockets, Edge, Strain, gate, heavy.
import type { V8View } from '../sim/v8';

const pct = (x: number) => (x >= 0 ? '+' : '') + Math.round(x * 100) + '%';
const MARK = { aligned: '=', neutral: '~', opposed: 'x' } as const;

/** The overlay's lines (pure, tested). */
export function v8Lines(v: V8View, t: number): string[] {
  const s = v.strain;
  const seq = v.sequence.map((x, i) => (i === v.seqAt ? '[' + x + ']' : x)).join(' ');
  const sockets = v.sockets.map((k) => (k.affinity ? MARK[k.affinity] : '-') + (k.pips ? k.pips : '') + (k.hot ? '*' : '')).join(' ');
  const hold = s.holdUntil > t ? ' hold ' + Math.ceil(s.holdUntil - t) + 's' : '';
  const lines = [
    'DEMAND ' + (v.demand ?? '—') + '   ' + seq,
    'SOCKETS ' + sockets + '   EDGE ' + v.edge.toFixed(2) + ' (rank ' + v.rank.toFixed(2) + ')',
    'STRAIN ' + pct(s.applied) + ' → ' + pct(s.target) + ' cap ' + pct(s.cap) + '  ' + Math.round(s.planW) + '→' + Math.round(s.targetW) + ' W' +
      (s.slack ? '  SLACK' : '') + (s.eligible ? '' : '  (not steady)') + hold + (s.under > 0.5 ? '  under ' + s.under.toFixed(1) + 's' : ''),
  ];
  if (v.gate) lines.push('GATE ' + v.gate.metres + ' / ' + v.gate.toll + ' m   par ' + v.gate.par + '   gap ' + (v.gate.gapS >= 0 ? '+' : '') + v.gate.gapS.toFixed(1) + ' s   flow ' + v.gate.flow.toFixed(2));
  const h = v.heavy;
  lines.push(
    (h ? 'HEAVY ' + (h.suit ?? '') + ' ' + Math.max(0, h.hp).toFixed(1) + '/' + h.max + '  ' + Math.max(0, h.until - t).toFixed(1) + 's' : v.marked >= 0 ? 'HEAVY marked ' + Math.max(0, v.marked - t).toFixed(1) + 's' : 'HEAVY —') +
      '   RITE ' + Math.round(v.rite * 100) + '%' + (v.wilds ? '   WILDS ' + v.wilds : ''),
  );
  return lines;
}

/** Draws the lines top-left (CSS px, above any HUD inset: the top edge never carries one). */
export function drawV8Debug(g: CanvasRenderingContext2D, v: V8View, t: number, w: number) {
  const lines = v8Lines(v, t);
  const size = Math.max(10, Math.min(14, w / 70));
  g.save();
  g.font = '600 ' + size + 'px ui-monospace, Menlo, monospace';
  g.textAlign = 'left';
  g.textBaseline = 'top';
  const lh = size * 1.3,
    x = 8,
    y = 56;
  g.fillStyle = 'rgba(0,0,0,0.6)';
  g.fillRect(x - 4, y - 4, Math.min(w - 8, Math.max(...lines.map((l) => g.measureText(l).width)) + 8), lines.length * lh + 6);
  g.fillStyle = '#e8f0ff';
  lines.forEach((l, i) => g.fillText(l, x, y + i * lh, w - 16));
  g.restore();
}
