// View-model the renderer reads from LighthouseSim.snapshot().
import type { Mode, RowKey, Ship, ShipCheck, StormPhase, Tab } from '../sim/sim';
import type { DecorId, GiftId, Season, Weather } from '../sim/extras';
import type { DistrictId } from '../sim/layout';
import type { BuildingType } from '../sim/town';

export interface ShipView extends Ship { etaS: number; since: number; check: ShipCheck }
export interface Snap {
  t: number; fog: number; chop: number; lamp: number; zone: number; requirement: number;
  inZone: boolean; above: boolean; below: boolean;
  limits: { fog: number; chop: number; lamp: number };
  day: number;
  ships: ShipView[]; nextShipS: number; sheltering: boolean; calmAfterS: number;
  whale: { at: number; x: number; z: number; age: number };
  buildings: Array<BuildingType | null>; levels: number[]; grow: number[]; meadow: number; lens: number;
  districts: Array<{ id: DistrictId; name: string; open: boolean }>;
  nextDistrict: { name: string; goals: Array<{ label: string; have: number; need: number }> } | null;
  streak: { s: number; mult: number; nextS: number };
  rescue: { ship: number; at: number; plot: number; age: number };
  mode: Mode; view: number; logOpen: boolean; tab: Tab;
  season: Season; ride: number;
  weather: { kind: Weather; prev: Weather; age: number };
  festival: { name: string; left: number } | null;
  festivalsHeld: number; nextFestival: { name: string; at: number } | null;
  decor: Record<DecorId, number>; gifts: GiftId[];
  decorOptions: Array<{ type: DecorId; icon: string; label: string; cost: number | null; effect: string; owned: number; max: number; selected: boolean; reason: string | null }>;
  cursor: { plot: number; row: RowKey; building: BuildingType | null; level: number; canBuild: boolean; links: number[]; bonus: string; confirming: boolean };
  /** Where the build menu would open (the Coach's build nudge glows it; -1 = the lighthouse), or null when nothing is affordable. */
  coachPlot?: number | null;
  options: Array<{ type: RowKey; icon: string; label: string; cost: { coin: number; timber: number } | null; refund: { coin: number; timber: number } | null; effect: string; owned: number; max: number; selected: boolean; reason: string | null }>;
  toasts: Array<{ id: number; text: string; color: string; age: number }>;
  cues: Array<{ name: string; id: number }>;
  coin: number; timber: number;
  storm: {
    phase: StormPhase; timeInPhase: number; warnS: number; duration: number; integrity: number; intensity: number;
    surge: boolean; surgeLeft?: number; surgeProgress?: number; surgeHit?: boolean; surgeTargetW?: number | null; surgeZone?: number;
    nextInS: number; lightningAge: number; failed: boolean; sinceEnd: number; lastWeathered: boolean;
  };
  bellAge: number;
  wind: { left: number; held: number; need: number; rpm: number } | null;
  totals: { shipsDockedTotal: number; stormsWeatheredTotal: number };
  stats: {
    shipsDocked: number; shipsLost: number; shipsRescued: number; buildingsBuilt: number; upgrades: number; stormsWeathered: number; stormsFailed: number;
    coinEarned: number; bestStreakS: number; bloomGained: number; whales: number; festivals: number; visitors: number;
  };
}
