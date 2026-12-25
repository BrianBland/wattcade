import { mixHex } from '../../../core/color';
import type { Weapon } from '../sim/loot';
export type WeaponLook = Pick<Weapon, 'base'> & Partial<Pick<Weapon, 'element' | 'rarity' | 'variant' | 'unique' | 'plus'>>;
const rampCache = new Map<string, {
  base: string;
  dark: string;
  light: string;
}>();
export function colorRamp(hex: string) {
  const cached = rampCache.get(hex);
  if (cached) return cached;
  const result = {
    base: hex,
    dark: mixHex(hex, '#000000', 0.5),
    light: mixHex(hex, '#ffffff', 0.7)
  };
  rampCache.set(hex, result);
  return result;
}
