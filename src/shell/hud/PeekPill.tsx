import type { BikeState, GameHud } from '../../contracts';
import { ZONE_COLORS, cadenceRange, cadenceStatus } from './zoneMath';
import type { ZoneView } from './ZoneWidget';

/** The hidden bar's return (chrome.ts): just what the rider drifted off, in one row the height of a touch key. */
export function PeekPill({ bike, view, target, cadenceTarget }: {
  bike: Readonly<BikeState>; view: ZoneView; target?: GameHud['targetZone']; cadenceTarget?: GameHud['targetCadence'];
}) {
  const hr = view.source === 'hr', missing = hr && bike.hr5s == null;
  const reading = hr ? (bike.hr5s == null ? '--' : String(Math.round(bike.hr5s))) : String(Math.round(bike.power3s));
  const below = !!target && !missing && view.pos.zone < target.min, above = !!target && !missing && view.pos.zone > target.max;
  const range = target ? (target.min === target.max ? `Z${target.min}` : `Z${target.min}–${target.max}`) : '';
  const status = missing ? 'Waiting for HR' : below ? `↑ Up to ${range}` : above ? `↓ Down to ${range}` : target ? `✓ ${target.label ?? range}` : `Z${view.pos.zone}`;
  const cad = cadenceStatus(bike.cadence3s, cadenceTarget);
  return <>
    <div class="pp-read" aria-label={hr ? (missing ? 'Heart rate unavailable' : `${reading} beats per minute`) : `${reading} watts`}>
      <b>{reading}</b><span>{hr ? 'bpm' : 'W'}</span>
    </div>
    <div class={`pp-zone${below || above ? ' off-target' : ''}`}>
      <div class="zw-bar" role="img" aria-label={`${hr ? 'Heart rate' : 'Power'} zone ${view.pos.zone}${target ? `, target ${range}` : ''}`}>
        {ZONE_COLORS.map((c, i) => <i class={target && (i + 1 < target.min || i + 1 > target.max) ? 'outside' : ''} style={{ background: c }} />)}
        {target && <u class="zw-target" style={{ left: `${(target.min - 1) * 20}%`, width: `${(target.max - target.min + 1) * 20}%` }} />}
        {!missing && <s class="zw-marker" style={{ left: `${Math.min(.98, Math.max(.02, view.pos.pos)) * 100}%` }} />}
      </div>
      <span class="pp-status">{status}</span>
    </div>
    {cadenceTarget && <div class={`pp-read pp-cad${cad ? ` ${cad}` : ''}`} aria-label={`${Math.round(bike.cadence3s)} rpm, target ${cadenceRange(cadenceTarget)}`}>
      <b>{Math.round(bike.cadence3s)}</b><span>{cad === 'low' ? '↑ ' : cad === 'high' ? '↓ ' : ''}{cadenceRange(cadenceTarget)} rpm</span>
    </div>}
  </>;
}
