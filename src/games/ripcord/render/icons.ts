import type { IconId, Soul } from '../sim/types';
import { colors, disc, gold, ink, ivory, line, poly, red, rune } from './art';
import { drawSigil } from './sigils';

// Card and relic badges (concept 20-relic-icons): one bold object on a dark circle, readable at
// 30–40 CSS px from the saddle. IconIds are matched by keyword, so the catalog can name them freely
// ('tithe-box', 'relic.tithe_box' and 'TitheBox' all draw the box). Unknown ids fall back to the
// card's family rune plus its first letter.

type G = CanvasRenderingContext2D;
/** Draws in a 40-unit badge space; `k` is CSS px per unit (pixel sprites pick their art size from it). */
type Draw = (g: G, k?: number) => void;
const bone = '#f2dcae',
  brass = '#d9a441',
  rust = '#9c4a26',
  steel = '#9aa6b8',
  dark = '#10151c';

/** Rarity rims in bare steel tiers (soul colours belong to the souls), legendary in hazard gold. */
const rarityRim = ['#4a5668', '#9aa6b8', '#e6ecf4', gold] as const;

function ring(g: G, r: number, c: string, w: number) {
  disc(g, 0, 0, r, c, w);
}
function spikes(g: G, r: number, n: number, len: number, c: string) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2,
      ca = Math.cos(a),
      sa = Math.sin(a),
      px = -sa * 2.6,
      py = ca * 2.6;
    poly(g, c, ca * r + px, sa * r + py, ca * (r + len), sa * (r + len), ca * r - px, sa * r - py);
  }
}

const drawers: Array<[RegExp, Draw]> = [
  [
    /rosary|bead/,
    (g) => {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2 - 1.2;
        disc(g, Math.cos(a) * 10, Math.sin(a) * 9 - 3, 2.6, i % 3 ? red : bone);
      }
      line(g, brass, 2.4, 4, 6, 6, 13);
      line(g, brass, 2.4, 3, 10, 9, 10);
    },
  ],
  [
    /hubcap|halo/,
    (g) => {
      ring(g, 9, brass, 3.2);
      spikes(g, 10, 8, 6, bone);
    },
  ],
  [
    /tithe|box|coffer/,
    (g) => {
      poly(g, brass, -11, -6, 11, -6, 11, 11, -11, 11);
      poly(g, '#f0c25e', -11, -6, -6, -11, 14, -11, 11, -6);
      poly(g, '#a8772c', 11, -6, 14, -11, 14, 6, 11, 11);
      line(g, ink, 2.4, -4, -8.5, 6, -8.5);
      disc(g, 0, 3, 2.2, rust);
    },
  ],
  [
    /shovel|spade|grave/,
    (g) => {
      line(g, '#8a5a32', 3, -9, 11, 8, -8);
      line(g, brass, 3, 5, -11, 11, -5);
      poly(g, steel, -15, 15, -12, 4, -4, 12);
      poly(g, red, -15, 15, -13, 10, -10, 13);
    },
  ],
  [
    /die|dice|crooked/,
    (g) => {
      poly(g, bone, 0, -13, 12, -6, 12, 7, 0, 14, -12, 7, -12, -6);
      poly(g, '#c9b088', 0, 1, 12, -6, 12, 7, 0, 14);
      for (const [x, y] of [
        [-6, -4],
        [-6, 6],
        [0, -7],
        [6, 1],
        [8, 7],
      ])
        disc(g, x, y, 1.8, ink);
    },
  ],
  [
    /nail|martyr/,
    (g) => {
      poly(g, red, -12, -9, -4, -15, -1, -11, -9, -5);
      poly(g, '#d93348', -6, -10, -3, -7, 11, 13, 8, 15);
    },
  ],
  [
    /reliquary|jar|glass|vial/,
    (g) => {
      poly(g, brass, -9, -14, 9, -14, 9, -10, -9, -10);
      poly(g, '#8fb3c9', -10, -10, 10, -10, 10, 12, -10, 12);
      poly(g, '#3b4d62', -10, 2, 10, 2, 10, 12, -10, 12);
      line(g, brass, 2.6, -10, -10, -10, 12, 10, 12, 10, -10);
    },
  ],
  [
    /dog|stray|hound|pup|litter/,
    (g) => {
      poly(g, bone, -12, -2, -6, -10, 5, -10, 10, -2, 8, 8, -2, 11, -10, 6);
      poly(g, '#c58a4a', 3, -11, 12, -8, 14, 6, 8, 2);
      disc(g, -13, 0, 3, ink);
      disc(g, -3, -4, 1.8, ink);
    },
  ],
  [
    /censer|thurible|mass/,
    (g) => {
      line(g, red, 2, 0, -15, 0, -7);
      poly(g, brass, -10, -4, 10, -4, 7, 9, -7, 9);
      poly(g, '#f0c25e', -7, -8, 7, -8, 10, -4, -10, -4);
      disc(g, 0, 2, 2.4, '#ff8a40');
      poly(g, brass, -4, 9, 4, 9, 6, 13, -6, 13);
    },
  ],
  [
    /vane|weather|rooster|conductor|rod/,
    (g) => {
      line(g, brass, 2.6, 0, -6, 0, 13);
      line(g, brass, 2.6, -13, 6, 13, 6);
      poly(g, brass, 13, 6, 8, 2, 8, 10);
      poly(g, '#f0c25e', -6, -6, -2, -15, 6, -12, 9, -5, 4, -4);
      poly(g, red, -2, -15, 1, -18, 3, -14);
    },
  ],
  [
    /lantern|ash|lamp/,
    (g) => {
      disc(g, 0, -13, 3, brass, 2);
      poly(g, brass, -8, -10, 8, -10, 10, -6, -10, -6);
      poly(g, '#ffcf6a', -7, -6, 7, -6, 7, 9, -7, 9);
      poly(g, '#ff8a3a', 0, -3, 4, 4, 0, 7, -4, 4);
      poly(g, brass, -10, 9, 10, 9, 8, 13, -8, 13);
    },
  ],
  [
    /ledger|debt|book|tally|tome|rite|splice|gut/,
    (g) => {
      poly(g, '#8e2434', -15, -9, 0, -6, 15, -9, 15, 11, 0, 13, -15, 11);
      poly(g, bone, -13, -8, -1, -5, -1, 11, -13, 9);
      poly(g, bone, 1, -5, 13, -8, 13, 9, 1, 11);
      for (const x of [-10, -7, -4, 4, 7]) line(g, red, 1.8, x, -4, x, 6);
    },
  ],
  [
    /collar|kennel|leash|ripcord/,
    (g) => {
      g.save();
      g.scale(1, 0.55);
      ring(g, 11, brass, 5);
      g.restore();
      for (const x of [-12, -4, 4, 12]) poly(g, bone, x - 2, -2, x, -8, x + 2, -2);
      disc(g, 0, 8, 3, steel);
    },
  ],
  [
    /wound|ninth|tide|bleed/,
    (g) => {
      g.save();
      g.scale(1, 0.45);
      disc(g, 0, -14, 12, red);
      disc(g, 0, -14, 7, '#5a0f22');
      g.restore();
      poly(g, red, -12, -6, 12, -6, 10, 4, 6, 12, 3, 3, -2, 9, -6, 2, -9, 8);
    },
  ],
  [
    /thunder|cloud|tempest|supercell|squall/,
    (g) => {
      disc(g, -6, -5, 7, '#5fd6e0');
      disc(g, 4, -7, 8, '#75f5fa');
      disc(g, 10, -2, 5, '#5fd6e0');
      poly(g, '#5fd6e0', -12, -2, 14, -2, 12, 2, -12, 2);
      poly(g, gold, 0, 0, 6, 0, 2, 6, 6, 6, -4, 16, -1, 8, -4, 8);
    },
  ],
];
const families: Array<[RegExp, Soul]> = [
  [/maw|brood|spawn|thrall|devour|gorge|mimic|wolf|fang|pack|moon|howl|fenrir|hunt|maul|herd|shepherd/, 'Maw'],
  [/blood|jaw|leech|red/, 'Blood'],
  [/volt|storm|dynamo|copper|fork|magnet|lightning/, 'Volt'],
  [/siren|bell|choir|sanctuary|amplifier|speaker|loop|echo|knell|requiem/, 'Siren'],
];

/** The drawer for an IconId, or null to use the fallback. Exported for tests. */
export function iconDrawer(id: IconId): Draw | null {
  const key = id.toLowerCase().replace(/[^a-z]+/g, ' ');
  for (const [re, draw] of drawers) if (re.test(key)) return draw;
  for (const [re, soul] of families)
    if (re.test(key))
      return (g, k = 1) => {
        // The soul's sigil at the deck's pixel size (3 CSS px per art px), else the vector rune.
        if (!drawSigil(g, soul, 0, 0, 30, 3 / k)) rune(g, soul, 0, 0, 14);
      };
  return null;
}

/** A badge: dark disc, rarity rim and the icon. `name` gives the fallback letter. */
export function drawBadge(
  g: G,
  icon: IconId,
  x: number,
  y: number,
  r: number,
  o: { family?: Soul; name?: string; rarity?: number; dim?: boolean } = {},
) {
  g.save();
  g.translate(x, y);
  g.scale(r / 20, r / 20);
  if (o.dim) g.globalAlpha *= 0.45;
  disc(g, 0, 0, 20, dark);
  ring(g, 18.6, rarityRim[Math.max(0, Math.min(3, o.rarity ?? 0))], 2.8);
  const draw = iconDrawer(icon);
  if (draw) draw(g, r / 20);
  else {
    const soul = o.family;
    if (soul) {
      g.globalAlpha *= 0.55;
      if (!drawSigil(g, soul, 0, -1, 28, (3 * 20) / r)) rune(g, soul, 0, -1, 13);
      g.globalAlpha /= 0.55;
    }
    g.fillStyle = soul ? ivory : colors.Maw;
    g.font = '900 22px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(((o.name || icon).trim()[0] ?? '?').toUpperCase(), 0, 1);
  }
  g.restore();
}

/** Today's mutations, until build cards carry their own icons. */
export const modIcons: Record<string, IconId> = {
  Kennel: 'collar',
  Copper: 'nail',
  Spawn: 'dog',
  Choir: 'siren',
  Fangs: 'maw',
  Conductor: 'weathervane',
  'Black mass': 'censer',
  Broodmother: 'maw',
  'Mimic jaw': 'maw',
  'Thunder god': 'thunderhead',
  Supercell: 'thunderhead',
  'Speaker stack': 'siren',
  Amplifier: 'siren',
  Dynamo: 'volt',
  'Red tide': 'wound',
};
