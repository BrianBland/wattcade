// The pure half of the crowd (no three, no DOM): which 3D species each game alien wears, the pool's starting mix and
// the distance-sampled Track an alien walks.
import type { SpeciesId } from './species';

export type Species = 'warrior' | 'glider' | 'brood' | SpeciesId;
/** the game's alien kinds as 3D species; a boss wears its brood's Tyrant form */
export function speciesOf(kind: string, element: string): Species {
  switch (kind) {
    case 'mini': return 'skitter';
    case 'dart': return 'glider';
    case 'brute': return 'warrior';
    case 'charger': return 'ram';
    case 'armor': return 'bulwark';
    case 'carrier': return 'brood';
    case 'prism': return 'stalker';
    default: return element === 'red' ? 'molten' : element === 'blue' ? 'storm' : 'tyrant';
  }
}
/** how many of each the pool starts with (a late wave fields about this mix; a species that runs out grows by GROW) */
export const START: Array<[Species, number]> = [['warrior', 10], ['glider', 10], ['skitter', 12], ['ram', 6], ['bulwark', 5], ['stalker', 5], ['brood', 3], ['tyrant', 1], ['molten', 1], ['storm', 1]];

/** a path sampled by distance: world (x, z) at q = d * K for the level's distance d along a lane or flight */
export class Track {
  private xs: Float32Array; private zs: Float32Array; readonly n: number;
  constructor(readonly length: number, at: (d: number) => { x: number; z: number }, readonly k: number, readonly step = 0.25) {
    this.n = Math.max(2, Math.ceil(length / step) + 1); this.xs = new Float32Array(this.n); this.zs = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) { const p = at(Math.min(length, i * step)); this.xs[i] = p.x; this.zs[i] = p.z; }
  }
  /** point and unit tangent at world arc q (past either end it carries on straight) */
  at(q: number, out = { x: 0, z: 0, tx: 1, tz: 0 }) {
    const f = q / (this.k * this.step), n = this.n, i = Math.max(0, Math.min(n - 2, Math.floor(f))), u = f - i;
    const x0 = this.xs[i], z0 = this.zs[i], x1 = this.xs[i + 1], z1 = this.zs[i + 1];
    // the tangent over a few samples either side, so it turns smoothly
    const a = Math.max(0, i - 2), b = Math.min(n - 1, i + 3), dx = this.xs[b] - this.xs[a], dz = this.zs[b] - this.zs[a], L = Math.hypot(dx, dz) || 1;
    out.x = x0 + (x1 - x0) * u; out.z = z0 + (z1 - z0) * u; out.tx = dx / L; out.tz = dz / L;
    return out;
  }
}

