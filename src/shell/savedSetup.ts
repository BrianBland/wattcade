import type { RideSide } from '../devices/zwiftRide';
import type { DeviceKind } from './types';

export const SAVED_SETUP_KEY = 'wattcade.devices.v1';
type RideLabels = Partial<Record<RideSide, string>>;
type SavedSetup = Partial<Record<DeviceKind, string[]>> & { rideLabels?: RideLabels };
const KINDS: DeviceKind[] = ['trainer', 'controller', 'hr'];

/** Device preferences belong to this browser/origin, shared by all players. */
export function readSavedSetup(): SavedSetup {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SAVED_SETUP_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const saved: SavedSetup = {};
    for (const kind of KINDS) {
      const ids = (raw as SavedSetup)[kind];
      if (Array.isArray(ids)) {
        const valid = [...new Set(ids.filter((id): id is string => typeof id === 'string' && !!id))].slice(0, kind === 'hr' ? undefined : kind === 'controller' ? 2 : 1);
        if (valid.length) saved[kind] = valid;
      }
    }
    const labels = (raw as SavedSetup).rideLabels;
    for (const side of ['left', 'right'] as const) {
      const id = labels?.[side];
      if (id && saved.controller?.includes(id) && labels?.left !== labels?.right) {
        (saved.rideLabels ??= {})[side] = id;
      }
    }
    return saved;
  } catch { return {}; }
}

export function rememberDevices(kind: DeviceKind, ids: string[], labels?: RideLabels): void {
  try {
    const saved = readSavedSetup();
    if (labels) saved.rideLabels = labels;
    // HR is a shared pool of watches; most recently used goes first.
    const next = kind === 'hr' ? [...new Set([...ids, ...(saved.hr ?? [])])] : ids;
    localStorage.setItem(SAVED_SETUP_KEY, JSON.stringify({ ...saved, [kind]: next }));
  }
  catch { /* Storage can be unavailable; manual connection still works. */ }
}

/** Match permissions by ID, never by ambiguous advertised names. No picker. */
export function resolveSavedSetup(saved: SavedSetup, granted: BluetoothDevice[]): Partial<Record<DeviceKind, BluetoothDevice[]>> {
  const byId = new Map(granted.map((device) => [device.id, device]));
  const result: Partial<Record<DeviceKind, BluetoothDevice[]>> = {};
  for (const kind of KINDS) {
    if (saved[kind]?.length) result[kind] = saved[kind]!.flatMap((id) => byId.has(id) ? [byId.get(id)!] : []);
  }
  return result;
}

export type PaddleRange = { left: number; right: number };
const RANGE_KEY = 'wattcade.paddleRange.v1';
/** Reject noise-only captures and corrupt stored ranges. */
export function validRange({ left, right }: PaddleRange): boolean {
  return [left, right].every(n => Number.isInteger(n) && n >= 8 && n <= 100);
}
export function readPaddleRange(pair: string): PaddleRange | undefined {
  try {
    const range = JSON.parse(localStorage.getItem(RANGE_KEY) ?? 'null');
    if (range?.pair === pair && validRange(range)) return { left: range.left, right: range.right };
  } catch { /* Use the standard range. */ }
}
export function savePaddleRange(pair: string, range: PaddleRange): void {
  if (!validRange(range)) return;
  try { localStorage.setItem(RANGE_KEY, JSON.stringify({ pair, ...range })); }
  catch { /* Still useful for this ride. */ }
}
