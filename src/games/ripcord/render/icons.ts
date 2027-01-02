import atlasUrl from './icons/icons.webp';
import atlas from './icons/icons.json';
import { COMPOUND_LIST } from '../sim/souls';
import type { IconId, Soul } from '../sim/types';
import { disc, gold, ivory, rune } from './art';
import { loadImage } from './paint/kit';
import { deviceScale, drawSigil } from './sigils';

// Card badges: one painted object on a dark disc with a rim for the rarity, told apart by its silhouette at 30 to 40
// CSS px from the saddle. One atlas holds every card, perk and patron (`tools/ripcord-art/icons.py`); a fusion's tome
// wears the fusion's own sigil. Until the atlas has loaded, and for an id it doesn't know, a badge shows the card's
// soul and its first letter.

type G = CanvasRenderingContext2D;
const dark = '#0c1016';
/** Rarity rims in bare steel tiers (soul colours belong to the souls), legendary in hazard gold. */
const rarityRim = ['#4a5668', '#9aa6b8', '#e6ecf4', gold] as const;

let img: HTMLImageElement | null = null;
if (typeof Image !== 'undefined') void loadImage(atlasUrl).then((im) => (img = im));
const sprites = new Map<string, HTMLCanvasElement>();

/** An icon as a round sprite `n` device px across (kept: a badge is drawn every frame at one size). */
function sprite(at: number, n: number): HTMLCanvasElement | null {
  if (!img) return null;
  const key = at + ':' + n,
    hit = sprites.get(key);
  if (hit) return hit;
  if (sprites.size > 160) releaseIcons();
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  if (!g) return null;
  const C = atlas.cell;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.beginPath();
  g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2);
  g.clip();
  g.drawImage(img, (at % atlas.cols) * C, Math.floor(at / atlas.cols) * C, C, C, 0, 0, n, n);
  sprites.set(key, c);
  return c;
}
export function releaseIcons() {
  for (const c of sprites.values()) c.width = c.height = 0;
  sprites.clear();
}

const fusionOf = (id: IconId) => COMPOUND_LIST.find((c) => id === 'tome-' + c.toLowerCase());
/** Whether an icon id has a picture of its own. */
export const hasIcon = (id: IconId) => !!fusionOf(id) || atlas.ids.includes(id);
/** Cards that come in all four souls wear the one they are about on their foot. */
const PER_SOUL = new Set<IconId>(['exorcise', 'consecrate', 'twin']);

/** A badge `r` units in radius centred on (x, y). `name` gives the fallback letter. */
export function drawBadge(g: G, icon: IconId, x: number, y: number, r: number, o: { family?: Soul; name?: string; rarity?: number } = {}) {
  g.save();
  g.translate(x, y);
  g.scale(r / 20, r / 20);
  disc(g, 0, 0, 20, dark);
  const fusion = fusionOf(icon),
    at = atlas.ids.indexOf(icon),
    spr = at >= 0 ? sprite(at, Math.max(16, Math.ceil((38 * deviceScale(g)) / 8) * 8)) : null;
  if (spr) {
    const smooth = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = true;
    g.drawImage(spr, -19, -19, 38, 38);
    g.imageSmoothingEnabled = smooth;
  } else if (!fusion || !drawSigil(g, fusion, 0, 0, 36)) {
    const soul = o.family;
    if (soul) {
      g.globalAlpha *= 0.55;
      if (!drawSigil(g, soul, 0, -1, 30)) rune(g, soul, 0, -1, 13);
      g.globalAlpha /= 0.55;
    }
    g.fillStyle = ivory;
    g.font = '900 22px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(((o.name || icon).trim()[0] ?? '?').toUpperCase(), 0, 1);
  }
  disc(g, 0, 0, 18.8, rarityRim[Math.max(0, Math.min(3, o.rarity ?? 0))], 2.2);
  if (o.family && PER_SOUL.has(icon)) {
    disc(g, 12, 12, 9, dark);
    if (!drawSigil(g, o.family, 12, 12, 17)) rune(g, o.family, 12, 12, 6);
  }
  g.restore();
}
