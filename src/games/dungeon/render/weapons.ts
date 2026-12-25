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
  const full = hex.length === 4 ? '#' + [...hex.slice(1)].map(c => c + c).join('') : hex;
  const n = parseInt(full.slice(1), 16),
    rgb = [n >> 16 & 255, n >> 8 & 255, n & 255];
  const mix = (f: number) => '#' + rgb.map(c => Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f).toString(16).padStart(2, '0')).join('');
  const result = {
    base: hex,
    dark: mix(-0.5),
    light: mix(0.7)
  };
  rampCache.set(hex, result);
  return result;
}
