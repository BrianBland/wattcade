import type { UnitSystem } from '../contracts';
import { rideMetricLabel, rideMetricValue } from './format';

/** How one summary key reads on the post-ride screen. */
export interface SummaryKeyDisplay {
  /** Readable label; defaults to the prettified key. */
  label?: string;
  /** Hide from the summary screen (the key stays in `summary()` for achievements). */
  hidden?: boolean;
  /** `fraction`: 0..1 shown as a percent. `percent`: already 0..100. `seconds`: "75 s" / "1:15". `enum`: integer index into `names`. */
  format?: 'fraction' | 'percent' | 'seconds' | 'enum';
  names?: readonly string[];
}
/**
 * Optional per-game presentation of `GameSim.summary()` keys. A game module may carry it as an extra
 * `summaryDisplay` field (`GameModule & { summaryDisplay: SummaryDisplay }`); keys it omits keep the automatic label/value.
 */
export type SummaryDisplay = Readonly<Record<string, SummaryKeyDisplay>>;
export interface SummaryRow { key: string; label: string; value: string }

const secs = (s: number): string => (s >= 120 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)} s`);

function formatKey(spec: SummaryKeyDisplay, value: number | string | boolean): string | null {
  const n = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(n)) return null;
  switch (spec.format) {
    case 'fraction': return `${Math.round(n * 100)}%`;
    case 'percent': return `${Math.round(n)}%`;
    case 'seconds': return secs(n);
    case 'enum': { const names = spec.names ?? []; return names.length ? names[Math.max(0, Math.min(names.length - 1, Math.round(n)))]! : null; }
    default: return null;
  }
}

/** The rows the summary screen shows, in summary order: hidden keys dropped, labels/formats applied. */
export function summaryRows(summary: Record<string, number | string | boolean>, display: SummaryDisplay | undefined, units: UnitSystem): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const [key, v] of Object.entries(summary)) {
    const spec = display?.[key];
    if (spec?.hidden) continue;
    rows.push({ key, label: spec?.label ?? rideMetricLabel(key), value: (spec && formatKey(spec, v)) ?? rideMetricValue(key, v, units) });
  }
  return rows;
}
