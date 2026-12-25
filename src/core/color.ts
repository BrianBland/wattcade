// Hex colour maths for canvas art, in plain sRGB bytes. Reads '#rgb' and '#rrggbb'; an alpha suffix is ignored.
export type RGB = [number, number, number];
const isHex = (c: string) => /^#([0-9a-f]{3}|[0-9a-f]{6,8})$/i.test(c);
export function hexRgb(hex: string): RGB {
  const n = parseInt(hex.length < 7 ? hex.replace(/[^#]/g, '$&$&').slice(1) : hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const byte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
export const rgbHex = (r: number, g: number, b: number) => '#' + ((1 << 24) | (byte(r) << 16) | (byte(g) << 8) | byte(b)).toString(16).slice(1);
/** a to b as k goes 0 to 1 (outside that, each channel stops at 0 or 255). */
export function mixHex(a: string, b: string, k: number): string {
  const x = hexRgb(a), y = hexRgb(b);
  return rgbHex(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k);
}
/** f < 1 darker, f > 1 lighter. Anything but a hex colour (a rainbow bike's hsl()) comes back unchanged. */
export function shade(c: string, f: number): string {
  if (!isHex(c)) return c;
  const [r, g, b] = hexRgb(c).map((v) => (f <= 1 ? v * f : v + (255 - v) * (f - 1)));
  return rgbHex(r, g, b);
}
/** `rgba()` at alpha a; anything but a hex colour comes back unchanged. */
export const rgba = (c: string, a: number) => (isHex(c) ? `rgba(${hexRgb(c)},${a})` : c);
/** RGB bytes to hue 0..360, saturation and lightness 0..1. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function hslHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l), f = (m: number) => { const k = (m + h / 30) % 12; return (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255; };
  return rgbHex(f(0), f(8), f(4));
}
