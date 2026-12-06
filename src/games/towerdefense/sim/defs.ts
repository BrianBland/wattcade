// Dynamo Defense catalogues and field geometry. Pure data + math; no DOM, no rng.
import { TURRET } from './road';
import { LEVEL_0, levelGeometry } from './level';
export type Element = 'blue' | 'red' | 'purple';
export type Weapon = 'gatling' | 'flame' | 'rail';
export type Kind = 'mini' | 'dart' | 'brute' | 'charger' | 'armor' | 'carrier' | 'prism' | 'boss';
export type TowerKind = 'tesla' | 'flamer' | 'lens' | 'mortar';

export const ELEMENTS: Element[] = ['blue', 'red', 'purple'];
export const WEAPONS: Weapon[] = ['gatling', 'flame', 'rail'];
export const WEAPON_ELEMENT: Record<Weapon, Element> = { gatling: 'blue', flame: 'red', rail: 'purple' };
export const ELEMENT_WEAPON: Record<Element, Weapon> = { blue: 'gatling', red: 'flame', purple: 'rail' };
/**
 * What the rider calls each brood. The ids are the old colour names; the colours now follow the Zwift Ride's face keys
 * (Y blue = Gatling, Z orange = Fireball, B magenta = Railgun), so 'red' is drawn orange and 'purple' magenta.
 */
export const ELEMENT_NAME: Record<Element, string> = { blue: 'blue', red: 'orange', purple: 'magenta' };
export type Matchup = Record<Weapon, Record<Element, number>>;
/** Crystal shatters under bullets, fuel bladders ignite, sealed plates need piercing. */
export const MATCHUP: Matchup = {
  gatling: { blue: 1.5, red: 1, purple: 0.5 },
  flame: { blue: 0.5, red: 1.5, purple: 1 },
  rail: { blue: 1, red: 0.5, purple: 1.5 },
};
/** Which weapon's matchup row a tower uses; `null` = neutral (x1 against every brood). */
export const TOWER_WEAPON: Record<TowerKind, Weapon | null> = { tesla: 'gatling', flamer: 'flame', lens: 'rail', mortar: null };
/** A tower's damage multiplier against an element under a matchup matrix. */
export function towerMatch(kind: TowerKind, el: Element, matrix: Matchup = MATCHUP): number {
  const w = TOWER_WEAPON[kind];
  return w ? matrix[w][el] : 1;
}

/** Cover the largest off-colour push with a strong tower; never suggest resistance to that push. */
export function suggestedTower(counts: Record<Element, number>, brood: Element, matrix: Matchup = MATCHUP): TowerKind {
  const off = ELEMENTS.filter((e) => e !== brood);
  const target = off.reduce((a, b) => counts[b] > counts[a] ? b : a);
  const safe = TOWER_KINDS.filter((k) => towerMatch(k, target, matrix) >= 1);
  return (safe.length ? safe : TOWER_KINDS).reduce((a, b) =>
    towerMatch(b, target, matrix) > towerMatch(a, target, matrix) ? b : a);
}
export const WEAPON_NAME: Record<Weapon, string> = { gatling: 'Gatling', flame: 'Fireball', rail: 'Railgun' };

/** color: fixed element, 'gold' = boss (announced phases), 'prism' = cycles on its own. */
export interface KindDef {
  name: string; hp: number; speed: number; dmg: number; color: Element | 'gold' | 'prism';
  radius: number; scrap: number; heavy: boolean;
}
// speed in field units / s (the road is ~245 units long; Gliders fly ~100 straight to the turret)
export const KINDS: Record<Kind, KindDef> = {
  mini:    { name: 'Skitter', hp: 10,  speed: 4.6, dmg: 1,  color: 'blue',   radius: 1.4, scrap: 1,  heavy: false },
  dart:    { name: 'Shriekwing',        hp: 7,   speed: 8.5, dmg: 1,  color: 'blue',   radius: 1.2, scrap: 1,  heavy: false },
  brute:   { name: 'Warrior',       hp: 70,  speed: 3.5, dmg: 5,  color: 'red',    radius: 2.7, scrap: 5,  heavy: true },
  charger: { name: 'Gorehorn',     hp: 55,  speed: 2.8, dmg: 6,  color: 'red',    radius: 2.4, scrap: 6,  heavy: true },
  armor:   { name: 'Slagback',     hp: 95,  speed: 2.3, dmg: 8,  color: 'purple', radius: 3.2, scrap: 8,  heavy: true },
  carrier: { name: 'Clutchbearer',     hp: 150, speed: 1.9, dmg: 10, color: 'purple', radius: 3.6, scrap: 12, heavy: true },
  prism:   { name: 'Reaper',       hp: 90,  speed: 3.0, dmg: 6,  color: 'prism',  radius: 2.6, scrap: 10, heavy: true },
  boss:    { name: 'Hive Boss',     hp: 260, speed: 1.6, dmg: 30, color: 'gold',   radius: 5.2, scrap: 60, heavy: true },
};
/** First wave each kind can appear in. */
export const KIND_FROM: Record<Kind, number> = { mini: 1, dart: 2, brute: 1, charger: 3, armor: 2, carrier: 4, prism: 6, boss: 4 };

/**
 * `element`: the brood colour the tower is strong against, or `null` for a neutral tower. `air`: can hit flying
 * Gliders. `cone`: half-angle of a continuous cone (flamer), hitting everything inside. `splash`: blast radius of a
 * lobbed shell (mortar), hitting every ground alien inside where it lands.
 */
export interface TowerDef { name: string; element: Element | null; cost: number; range: number; period: number; dmg: number; desc: string; air: boolean; cone?: number; splash?: number }
export const TOWERS: Record<TowerKind, TowerDef> = {
  tesla:  { name: 'Tesla Coil',  element: 'blue',   cost: 60,  range: 24, period: 0.8, dmg: 2.1,  desc: 'Chain lightning (3 targets)', air: true },
  flamer: { name: 'Flamethrower', element: 'red',    cost: 80,  range: 15, period: 0.25, dmg: 1.2, desc: 'Short fire cone · ground only', air: false, cone: 0.55 },
  lens:   { name: 'Prism Lens',  element: 'purple', cost: 100, range: 44, period: 3.2, dmg: 17, desc: 'Charged beam at the toughest', air: true },
  mortar: { name: 'Mortar',      element: null,     cost: 90,  range: 38, period: 2.6, dmg: 9,   desc: 'Splash shells · any colour · ground only', air: false, splash: 7 },
};
/** Workshop order: the radial puts these top, left, right, bottom. */
export const TOWER_KINDS: TowerKind[] = ['tesla', 'flamer', 'lens', 'mortar'];
export const TOWER_MAX_LEVEL = 5;
/** Damage / range multipliers per tower level (index = level - 1). */
export const LEVEL_DMG = [1, 1.8, 3, 4.6, 6.6];
export const LEVEL_RANGE = [1, 1.12, 1.25, 1.32, 1.4];
const LEVEL_COST = [1.4, 2.4, 4, 7];
/** Scrap to go from `level` to level + 1. */
export function towerUpgradeCost(kind: TowerKind, level: number, costMult = 1): number {
  return Math.round(TOWERS[kind].cost * LEVEL_COST[Math.min(LEVEL_COST.length - 1, level - 1)] * costMult);
}
export function towerBuildCost(kind: TowerKind, costMult = 1): number { return Math.round(TOWERS[kind].cost * costMult); }

// ----- field geometry: one road (sim/road.ts) from the hive to the turret; Gliders fly straight -----
export { FIELD_W, FIELD_H, TURRET } from './road';
export const BASE_X = TURRET.x;
export const BASE_Y = TURRET.y;
/** An alien this close to the end of the road (or its flight) has reached the turret. */
export const BASE_R = 8;

/**
 * Level 0's geometry under the old single-map names, for dev pages and tests that pin today's map. Sim and renderer
 * code reads a level's `TdGeometry` (`sim/level.ts`) instead.
 */
const G0 = levelGeometry(LEVEL_0);
export const ROAD_LENGTH = G0.roadLength;
export const roadAt = G0.roadAt;
export const roadDistanceOf = G0.roadDistanceOf;
export const roadPolyline = G0.roadPolyline;
export const flightLength = G0.flightLength;
export const flightAt = G0.flightAt;
/** Aim angle from the base to a point: 0 = straight up, negative = left. */
export const angleTo = (x: number, y: number): number => Math.atan2(x - BASE_X, BASE_Y - y);
export const distTo = (x: number, y: number): number => Math.hypot(x - BASE_X, y - BASE_Y);
export const AIM_LIMIT = 1.45;

export type { Pad } from './level';
export const PADS = G0.pads;
/** The workshop's pseudo-pad for the base (repair). */
export const BASE_PAD = G0.basePad;
export const padOrder = G0.padOrder;

/** Before/after stars for a tower upgrade from `level` (one star per level, out of TOWER_MAX_LEVEL), with the change in words. */
export function upgradeStats(level: number): Array<{ name: string; from: number; to: number; max: number; change: string }> {
  const i = Math.max(1, Math.min(TOWER_MAX_LEVEL - 1, level)) - 1;
  return [
    { name: 'Damage', from: i + 1, to: i + 2, max: TOWER_MAX_LEVEL, change: `x${(LEVEL_DMG[i + 1] / LEVEL_DMG[i]).toFixed(1)}` },
    { name: 'Range', from: i + 1, to: i + 2, max: TOWER_MAX_LEVEL, change: `+${Math.round((LEVEL_RANGE[i + 1] / LEVEL_RANGE[i] - 1) * 100)}%` },
  ];
}
