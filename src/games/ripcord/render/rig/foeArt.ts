// RIPCORD v4 Bestiary: the shipped foe cutouts (tools/ripcord-art/bestiary.py keys the MJ cutouts and Grok sheets,
// bakes the faction colours and quantises them into art/foes/*.png at `ref` art px per unit). At runtime each is box-resampled to the stage's `u` with a hard alpha
// edge and a 1-px ink outline (pixel discipline at any stage scale), then cached by foeSprites.ts. Until
// `loadFoeArt()` resolves (or if it fails) the procedural rig draws instead.
import manifest from './art/foes/manifest.json';

type Entry = { w: number; h: number; ax: number; ay: number; ref: number };
export type ArtName = keyof typeof manifest.sprites;
export type Raw = { data: Uint8ClampedArray; w: number; h: number; ax: number; ay: number; ref: number; cx: number };

const ENTRIES = manifest.sprites as Record<string, Entry>;
const urls = import.meta.glob('./art/foes/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const raws = new Map<string, Raw>();
let loading: Promise<void> | null = null;

export const hasArt = (name: string) => raws.has(name);
/** The cutout to draw for a look: the enforcer's body once his holo shield is shattered (`-bare`). Every common is one
 *  cutout now; its attack is a puppet swing of its weapon part (foe.ts), so `img` only survives for fodder frames. */
export const bodyArt = (look: string, armor: boolean, img: 'idle' | 'attack' = 'idle') =>
  look === 'knight' && !armor && raws.has(`${look}-idle-bare`) ? `${look}-idle-bare` : raws.has(`${look}-${img}`) ? `${look}-${img}` : `${look}-idle`;
/**
 * Drawn size per kind (× its manifest scale): fodder was a speck under a 3-u blade (review iter 3, #7), so the small
 * fry stand 0.45–0.65 u tall and props a little larger, so every cut lands on a body worth the swing.
 */
export const SIZE: Record<string, number> = {
  rat: 1.4,
  beetle: 1.4,
  crow: 1.25,
  imp: 1.05,
  doll: 1.0,
  novice: 1.0,
  urn: 1.25,
  crate: 1.25,
  reliquary: 1.25,
  lantern: 1.25,
  skulls: 1.15,
  pew: 1.15,
  gargoyle: 1.15,
  candelabra: 1.0,
};
export const sizeOf = (name: string) => SIZE[name.split('-')[0]] ?? 1;
export const artEntry = (name: string): Entry | undefined => {
  const e = ENTRIES[name];
  return e && { ...e, ref: e.ref / sizeOf(name) };
};
export const rawArt = (name: string) => raws.get(name);

/** Decode every cutout once (the renderer's ready()). Resolves even if some fail (procedural fallback). */
export function loadFoeArt(): Promise<void> {
  if (loading) return loading;
  if (typeof document === 'undefined') return (loading = Promise.resolve());
  loading = Promise.all(
    Object.keys(ENTRIES).map(async (name) => {
      const url = urls[`./art/foes/${name}.png`];
      if (!url) return;
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        let sx = 0,
          n = 0;
        for (let i = 0; i < c.width * c.height; i++)
          if (data[i * 4 + 3] > 127) {
            sx += i % c.width;
            n++;
          }
        const e = ENTRIES[name];
        const raw = { data, w: c.width, h: c.height, ax: e.ax, ay: e.ay, ref: e.ref / sizeOf(name), cx: n ? sx / n : e.ax };
        raws.set(name, raw);
      } catch {
        /* procedural fallback */
      }
    }),
  ).then(() => undefined);
  return loading;
}

/** Test/dispose hook. */
export function releaseFoeArt() {
  raws.clear();
  loading = null;
}

const OUTLINE = [14, 8, 24];
/** The shared edge light (fodder, props): warm stage light from above and behind, neutral enough for every district. */
const RIM_TOP = [236, 218, 190];
const RIM_BACK = [210, 160, 120];

/**
 * One palette family per faction (review iter 3, #1/#6). The hero is charcoal with a crimson lining, gunmetal limbs,
 * gold trim and an ivory hood (the brightest value on stage), and the districts own teal, ember red, bell blue and
 * cathedral violet; so no foe wears lilac, violet, crimson, charcoal or ivory: monks ochre sackcloth under umber
 * hoods, acolytes ash grey with sickly green censer smoke, templars verdigris plate over cobalt, hounds cold iron with
 * red eyes, glass saints in teal and amber panes, brutes rust copper over olive rags. Each look gets its own rim.
 * Every plain colour is then capped below the hero's hood (`capValue`) and quantised to a few ramps (`quantise`).
 */
/** `f` recolours one pixel in place; fx/fy are its place in the sprite (0..1, facing +x, y down). */
type Tone = { top: readonly number[]; back: readonly number[]; f?: (c: number[], fx: number, fy: number) => void };
const luma = (c: readonly number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
/** RGB 0..255 → [hue 0..360, sat 0..1, value 0..1]. */
export function hsv(c: readonly number[]): [number, number, number] {
  const r = c[0] / 255,
    g = c[1] / 255,
    b = c[2] / 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx > 0 ? d / mx : 0, mx];
}
/** Repaint c with hue h, saturation s, value v (0..1, clamped). */
function paint(c: number[], h: number, s: number, v: number) {
  s = Math.max(0, Math.min(1, s));
  v = Math.max(0, Math.min(1, v));
  const k = (n: number) => (n + h / 60) % 6;
  const f = (n: number) => v - v * s * Math.max(0, Math.min(k(n), 4 - k(n), 1));
  c[0] = f(5) * 255;
  c[1] = f(3) * 255;
  c[2] = f(1) * 255;
}
const inHue = (h: number, a: number, b: number) => (a <= b ? h >= a && h < b : h >= a || h < b);
/** Siren's violet (the soul colour, #b45cff) stays off foes; magenta (cultist cables, phantom glitch) is a faction's. */
const isViolet = (h: number, s: number) => inHue(h, 250, 298) && s > 0.14;
const isRed = (h: number, s: number, v: number) => inHue(h, 335, 14) && s > 0.38 && v > 0.3;
const isWarm = (h: number) => inHue(h, 14, 75);
const clampN = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export const TONES: Record<string, Tone> = {
  // v4 commons: their colours are baked by bestiary.py; the runtime only gives each faction its rim light
  monk: { top: [236, 210, 226], back: [232, 92, 196] }, // cultist: bone, magenta cables
  knight: { top: [255, 232, 150], back: [96, 236, 214] }, // enforcer: hazard yellow, teal shield
  brute: { top: [255, 196, 150], back: [214, 120, 70] }, // hydraulic heavy: rust
  hound: { top: [190, 236, 255], back: [69, 220, 240] }, // cyber hound: gunmetal lit cyan
  wraith: { top: [170, 250, 255], back: [255, 110, 220] }, // glitch phantom: cyan over magenta
  acolyte: { top: [238, 222, 176], back: [214, 150, 90] }, // scavenger: khaki and rust
  // v4 elites (Grok, drawn in their colours): only the rim is theirs
  kennelmaster: { top: [255, 210, 160], back: [200, 130, 80] }, // rust leathers
  market: { top: [210, 255, 236], back: [230, 190, 90] }, // the Broker: teal coat, gold trim
  foundry: { top: [255, 214, 150], back: [255, 150, 60] }, // the Foreman: sodium furnace light
  ossuary: { top: [240, 220, 236], back: [230, 90, 200] }, // the Scrap Queen: bone and magenta
  temple: { top: [226, 214, 200], back: [255, 120, 90] }, // the War Temple: grey plate, its furnace behind
};
/** Fodder and props keep their own colours, minus any violet (it belongs to the cathedral and the old hero). */
const PLAIN: Tone = {
  top: RIM_TOP,
  back: RIM_BACK,
  f: (c) => {
    const [h, s, v] = hsv(c);
    if (isViolet(h, s)) paint(c, 204, s * 0.6, v);
  },
};
export const toneOf = (name: string): Tone | undefined => (name ? TONES[name.split('-')[0]] ?? PLAIN : undefined);

/** Highest plain luma a foe pixel may keep (the hero's ivory hood sits above it, ~225). */
export const VALUE_CAP = 196;
/** Compress highlights above a knee so no foe is brighter than the hero's hood (hue kept). */
export function capValue(c: number[]) {
  const L = luma(c);
  if (L <= 165) return;
  const k = (165 + (L - 165) * 0.35) / L;
  c[0] *= k;
  c[1] *= k;
  c[2] *= k;
}

/** Big foes flash a rim, never a full white body (review iter 3, #9: a white brute was the brightest thing on stage). */
const BIG = new Set(['knight', 'brute', 'wraith', 'kennelmaster', 'ossuary', 'foundry', 'market', 'temple', 'cage', 'mirror', 'masonry']);
export const isBig = (name: string) => BIG.has(name.split('-')[0]);
/** The hit frame for a cutout: small bodies go white, big ones get a lighter tint inside a white outline. */
export const flashMode = (name: string): ArtMode => (isBig(name) ? 'tint' : 'flash');
/** The rest of the hit hold: own colours (big bodies keep a pale outline). */
export const holdMode = (name: string): ArtMode => (isBig(name) ? 'edge' : 'plain');

/**
 * Snap opaque pixels to K colours (k-means in luma-weighted RGB, seeded along the value ramp), so a box-downsampled
 * cutout reads as crisp clusters of a few ramps instead of soft paint (review iter 3, #6). Deterministic.
 */
export function quantise(o: Uint8ClampedArray, K: number) {
  let n = 0;
  for (let i = 3; i < o.length; i += 4) if (o[i] === 255) n++;
  if (n <= K) return;
  const idx = new Int32Array(n),
    L = new Float32Array(n);
  for (let i = 0, j = 0; i < o.length; i += 4)
    if (o[i + 3] === 255) {
      idx[j] = i;
      L[j++] = o[i] * 0.3 + o[i + 1] * 0.59 + o[i + 2] * 0.11;
    }
  // seeds along the value ramp (quantiles of luma), plus (v6) a third of them on the most saturated distinct colours,
  // so small accents (a hound's cyan ribs, a lamp, an eye) keep their own cluster instead of melting into the greys
  const order = Array.from({ length: n }, (_, j) => j).sort((a, b) => L[a] - L[b]);
  const cen = new Float64Array(K * 3);
  const KA = K >= 8 ? Math.floor(K / 3) : 0,
    KL = K - KA;
  for (let k = 0; k < KL; k++) {
    const i = idx[order[Math.floor(((k + 0.5) / KL) * n)]];
    cen[k * 3] = o[i];
    cen[k * 3 + 1] = o[i + 1];
    cen[k * 3 + 2] = o[i + 2];
  }
  if (KA) {
    const chroma = (j: number) => {
      const i = idx[j];
      return Math.max(o[i], o[i + 1], o[i + 2]) - Math.min(o[i], o[i + 1], o[i + 2]);
    };
    const bySat = Array.from({ length: n }, (_, j) => j)
      .filter((j) => chroma(j) > 48)
      .sort((a, b) => chroma(b) - chroma(a));
    let k = KL;
    for (const j of bySat) {
      if (k >= K) break;
      const i = idx[j];
      let near = false;
      for (let c = 0; c < k && !near; c++) {
        const dr = o[i] - cen[c * 3],
          dg = o[i + 1] - cen[c * 3 + 1],
          db = o[i + 2] - cen[c * 3 + 2];
        near = dr * dr + dg * dg + db * db < 56 * 56;
      }
      if (near) continue;
      cen[k * 3] = o[i];
      cen[k * 3 + 1] = o[i + 1];
      cen[k * 3 + 2] = o[i + 2];
      k++;
    }
    // too few distinct accents: the rest go back on the value ramp's midpoints
    for (; k < K; k++) {
      const i = idx[order[Math.floor(((k - KL + 0.25) / Math.max(1, K - KL)) * n)]];
      cen[k * 3] = o[i] + 1;
      cen[k * 3 + 1] = o[i + 1];
      cen[k * 3 + 2] = o[i + 2];
    }
  }
  const asg = new Uint8Array(n);
  const acc = new Float64Array(K * 4);
  for (let it = 0; it < 7; it++) {
    acc.fill(0);
    for (let j = 0; j < n; j++) {
      const i = idx[j];
      const r = o[i],
        g = o[i + 1],
        b = o[i + 2];
      let best = 0,
        bd = Infinity;
      for (let k = 0; k < K; k++) {
        const dr = r - cen[k * 3],
          dg = g - cen[k * 3 + 1],
          db = b - cen[k * 3 + 2];
        const d = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      asg[j] = best;
      acc[best * 4] += r;
      acc[best * 4 + 1] += g;
      acc[best * 4 + 2] += b;
      acc[best * 4 + 3]++;
    }
    for (let k = 0; k < K; k++) {
      const c = acc[k * 4 + 3];
      if (!c) continue;
      cen[k * 3] = acc[k * 4] / c;
      cen[k * 3 + 1] = acc[k * 4 + 1] / c;
      cen[k * 3 + 2] = acc[k * 4 + 2] / c;
    }
  }
  for (let j = 0; j < n; j++) {
    const i = idx[j],
      k = asg[j] * 3;
    o[i] = cen[k];
    o[i + 1] = cen[k + 1];
    o[i + 2] = cen[k + 2];
  }
}
/** Colours per sprite by its pixel count: few ramps on small bodies, more on the big ones. On the fine sprite layer
 *  (v6, ~4x the pixels) a common carries 14–18 colours and the War Temple 22, so the MJ detail survives. */
export const rampsFor = (n: number, name: string) =>
  name.startsWith('temple') ? (n < 6000 ? 12 : 22) : n < 260 ? 5 : n < 800 ? 7 : n < 2400 ? 9 : n < 4500 ? 12 : n < 9000 ? 15 : 18;

/** Thralls (devoured foes risen to fight for the hero, Maw's family): a charred near-black body whose brightest
 *  features burn Maw amber (#ffa630), with an amber rim, so they never read as foes or as the hero's red. */
const THRALL = [
  [16, 10, 10],
  [36, 25, 22],
  [64, 42, 30],
  [150, 88, 28],
  [255, 166, 48],
];
const thrallStep = (L: number) => (L < 0.2 ? 0 : L < 0.38 ? 1 : L < 0.6 ? 2 : L < 0.8 ? 3 : 4);
const RIM_THRALL = [255, 176, 72];
const WHITE_EDGE = [255, 248, 236];
const PALE_EDGE = [255, 226, 210];

/**
 * plain · flash (small bodies' white hit frame) · tint (big bodies' hit frame: a lighter tint inside a white outline)
 * · edge (a big body's hold: own colours inside a pale outline) · ally (a thrall: charred, burning Maw amber).
 */
export type ArtMode = 'plain' | 'flash' | 'tint' | 'edge' | 'ally';

/** Output px per source px from which a cutout resamples by majority vote (the fine sprite layer: art at 112–128 px
 *  per unit drawn at ~74–92). The coarse PX-2 stage (~37 px per unit) keeps the blended, re-quantised path. */
export const FINE_SCALE = 0.45;

/** Hound eyes: where the red eye sits in a hound cutout's head (output px), painted 2 px wide with a hot core. */
const EYED = (name: string) => name.startsWith('hound');

/**
 * Resample a cutout to `scale` (target px per source px) with a box filter and a hard alpha edge, recolour it (faction
 * palette, value cap, quantised ramps; or the hit modes), light its rim and wrap it in a 1-px outline. Returns RGBA
 * plus the scaled anchor (1 px padding).
 */
export function resample(
  r: Raw,
  scale: number,
  mode: ArtMode = 'plain',
  outline = true,
  name = '',
): { data: Uint8ClampedArray; w: number; h: number; ax: number; ay: number } {
  const tone = toneOf(name);
  const own = mode === 'plain' || mode === 'tint' || mode === 'edge';
  const px = [0, 0, 0];
  const pad = outline ? 1 : 0;
  const ow = Math.max(1, Math.round(r.w * scale)),
    oh = Math.max(1, Math.round(r.h * scale));
  // v6 fine sprite layer (≥ FINE_SCALE output px per source px): each output pixel takes its box's most common source
  // colour, so the baked palette survives exactly (crisp MJ detail, no blends, no runtime k-means)
  const fine = scale >= FINE_SCALE;
  const votes = fine ? new Map<number, number>() : null;
  const W = ow + pad * 2,
    H = oh + pad * 2;
  const o = new Uint8ClampedArray(W * H * 4);
  const s = r.data;
  let eyeX = 0,
    eyeY = 0,
    eyeN = 0,
    n = 0;
  for (let oy = 0; oy < oh; oy++) {
    const ay = (oy / oh) * r.h,
      by = ((oy + 1) / oh) * r.h;
    for (let ox = 0; ox < ow; ox++) {
      const ax = (ox / ow) * r.w,
        bx = ((ox + 1) / ow) * r.w;
      let R = 0,
        G = 0,
        B = 0,
        A = 0,
        tot = 0,
        red = 0;
      const y0 = Math.floor(ay),
        y1 = Math.max(y0 + 1, Math.ceil(by)),
        x0 = Math.floor(ax),
        x1 = Math.max(x0 + 1, Math.ceil(bx));
      for (let y = y0; y < y1 && y < r.h; y++)
        for (let x = x0; x < x1 && x < r.w; x++) {
          const i = (y * r.w + x) * 4;
          tot++;
          if (s[i + 3] < 128) continue;
          A++;
          R += s[i];
          G += s[i + 1];
          B += s[i + 2];
          if (votes) {
            const c = (s[i] << 16) | (s[i + 1] << 8) | s[i + 2];
            votes.set(c, (votes.get(c) ?? 0) + 1);
          }
          if (s[i] > 150 && s[i + 1] < 90 && s[i + 2] < 100) red++;
        }
      if (!tot || A / tot < 0.42) {
        votes?.clear();
        continue;
      }
      n++;
      const k = ((oy + pad) * W + ox + pad) * 4;
      if (red && (EYED(name) || mode === 'ally') && ox > ow * 0.5 && oy < oh * 0.45) {
        eyeX += (ox + pad) * red;
        eyeY += (oy + pad) * red;
        eyeN += red;
      }
      R /= A;
      G /= A;
      B /= A;
      if (votes) {
        let best = -1,
          bn = 0,
          bd = Infinity;
        for (const [c, m] of votes) {
          const d = Math.abs(((c >> 16) & 255) - R) + Math.abs(((c >> 8) & 255) - G) + Math.abs((c & 255) - B);
          if (m > bn || (m === bn && d < bd)) {
            best = c;
            bn = m;
            bd = d;
          }
        }
        votes.clear();
        R = (best >> 16) & 255;
        G = (best >> 8) & 255;
        B = best & 255;
      }
      if (mode === 'flash') {
        // a small victim's own silhouette lit white for a frame, its darkest features kept pale so it reads as that
        // body, never a blob; the ink outline stays dark
        const L = R * 0.3 + G * 0.59 + B * 0.11;
        [R, G, B] = L < 58 ? [204, 196, 214] : [255, 251, 244];
      } else if (own) {
        // value separation: a touch more internal contrast, a little darker overall, so the rim and ink carry the
        // silhouette on every district
        // (the fine layer keeps the MJ values closer: a lighter push)
        const kc = fine ? 1.06 : 1.16;
        R = (fine ? 126 : 122) + (R - 128) * kc;
        G = (fine ? 125 : 120) + (G - 128) * kc;
        B = (fine ? 127 : 124) + (B - 128) * (fine ? 1.04 : 1.12);
        px[0] = Math.max(0, R);
        px[1] = Math.max(0, G);
        px[2] = Math.max(0, B);
        tone?.f?.(px, ox / ow, oy / oh);
        if (tone && tone !== PLAIN) PLAIN.f!(px, 0, 0); // whatever a faction leaves, no violet survives
        capValue(px);
        [R, G, B] = px;
      } else if (mode === 'ally') {
        const L = (R * 0.3 + G * 0.59 + B * 0.11) / 255;
        [R, G, B] = THRALL[thrallStep(L)];
      }
      o[k] = R;
      o[k + 1] = G;
      o[k + 2] = B;
      o[k + 3] = 255;
    }
  }
  if (mode === 'ally' || (own && !fine)) quantise(o, mode === 'ally' ? 5 : rampsFor(n, name));
  // rim light from above and behind (sprites face +x); the edges facing away (underside, front) sink into a shadow
  // line inside the ink, so the outline reads 2 px thick on the dark side
  if (mode !== 'flash')
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const k = (y * W + x) * 4;
        if (o[k + 3] !== 255) continue;
        const top = o[k - W * 4 + 3] === 0,
          back = o[k - 4 + 3] === 0;
        if (!top && !back) {
          if (own && (o[k + W * 4 + 3] === 0 || o[k + 4 + 3] === 0)) {
            o[k] *= 0.6;
            o[k + 1] *= 0.56;
            o[k + 2] *= 0.66;
          }
          continue;
        }
        const m = back ? 0.42 : 0.28;
        const C = mode === 'ally' ? RIM_THRALL : tone && own ? (back ? tone.back : tone.top) : back ? RIM_BACK : RIM_TOP;
        o[k] += (C[0] - o[k]) * m;
        o[k + 1] += (C[1] - o[k + 1]) * m;
        o[k + 2] += (C[2] - o[k + 2]) * m;
      }
  if (eyeN && (own || mode === 'ally')) {
    // the hound's eye: 2 px of red with a hot core and one pixel of glow ahead of it (review iter 3, #6)
    const ex = Math.round(eyeX / eyeN),
      ey = Math.round(eyeY / eyeN);
    const put = (x: number, y: number, c: readonly number[]) => {
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      const k = (y * W + x) * 4;
      if (o[k + 3] !== 255) return;
      o[k] = c[0];
      o[k + 1] = c[1];
      o[k + 2] = c[2];
    };
    // a thrall's eye burns amber (it fights for the hero now)
    const hot = mode === 'ally' ? [[255, 166, 48], [255, 236, 190], [220, 120, 30], [150, 80, 20]] : [[255, 36, 52], [255, 210, 190], [214, 30, 60], [150, 24, 48]];
    put(ex - 1, ey, hot[0]);
    put(ex, ey, hot[1]);
    put(ex + 1, ey, hot[2]);
    put(ex, ey - 1, hot[3]);
  }
  if (mode === 'tint') {
    // the big body's hit frame: one step lighter all through (still under the hood's value), detail kept
    for (let i = 0; i < o.length; i += 4) {
      if (o[i + 3] !== 255) continue;
      o[i] += (232 - o[i]) * 0.34;
      o[i + 1] += (222 - o[i + 1]) * 0.34;
      o[i + 2] += (214 - o[i + 2]) * 0.34;
    }
  }
  if (outline) {
    const ink = mode === 'tint' ? WHITE_EDGE : mode === 'edge' ? PALE_EDGE : OUTLINE;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const k = (y * W + x) * 4;
        if (o[k + 3]) continue;
        const hit =
          (x > 0 && o[k - 4 + 3] === 255) ||
          (x < W - 1 && o[k + 4 + 3] === 255) ||
          (y > 0 && o[k - W * 4 + 3] === 255) ||
          (y < H - 1 && o[k + W * 4 + 3] === 255);
        if (!hit) continue;
        o[k] = ink[0];
        o[k + 1] = ink[1];
        o[k + 2] = ink[2];
        o[k + 3] = 254; // outline marker (kept out of later edge tests)
      }
  }
  return { data: o, w: W, h: H, ax: Math.round(r.ax * scale) + pad, ay: Math.round(r.ay * scale) + pad };
}

/**
 * Keep one side of a straight cut through (cx, cy) with normal (nx, ny) (px, y down) and paint a gore band along the
 * cut (blood or oil, gold flecks). Returns the kept pixels' centroid (the half's spin pivot).
 */
export function splitRGBA(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  side: 1 | -1,
  oil = false,
): { data: Uint8ClampedArray; px: number; py: number } {
  const o = new Uint8ClampedArray(src.length);
  const face = oil ? [[28, 22, 40], [44, 36, 64], [16, 12, 26]] : [[255, 48, 84], [212, 26, 64], [138, 10, 42]];
  let sx = 0,
    sy = 0,
    n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (!src[k + 3]) continue;
      const d = ((x + 0.5 - cx) * nx + (y + 0.5 - cy) * ny) * side;
      if (d < 0) continue;
      if (d < 2.4 && src[k + 3] === 255) {
        const hsh = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        const c = hsh % 9 === 0 ? [255, 214, 106] : face[d < 1 ? 0 : d < 1.8 ? 1 : 2];
        o[k] = c[0];
        o[k + 1] = c[1];
        o[k + 2] = c[2];
      } else {
        o[k] = src[k];
        o[k + 1] = src[k + 1];
        o[k + 2] = src[k + 2];
      }
      o[k + 3] = 255;
      sx += x + 0.5;
      sy += y + 0.5;
      n++;
    }
  // re-outline the cut edge
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (o[k + 3]) continue;
      const kept = (x > 0 && o[k - 1] === 255) || (x < w - 1 && o[k + 7] === 255) || (y > 0 && o[k - w * 4 + 3] === 255) || (y < h - 1 && o[k + w * 4 + 3] === 255);
      if (!kept || !src[k + 3]) continue;
      o[k] = 60;
      o[k + 1] = 4;
      o[k + 2] = 20;
      o[k + 3] = 254;
    }
  return { data: o, px: n ? sx / n : cx, py: n ? sy / n : cy };
}
