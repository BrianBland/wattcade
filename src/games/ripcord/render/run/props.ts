// The painted steel in his way (owner: Run): the heavy's shield, a boss room's door, a district's gate
// (tools/ripcord-art/props.py cuts them out of the paintings). Each file is the bare piece beside its paint; the paint
// is laid on in the colour of the suit it asks for, once per colour and size.
import { loadImage, makeCanvas, release, type Canvas } from '../paint/kit';
import meta from './art/props.json';
import { hash } from './physics';

export type PropName = keyof typeof meta;
type Meta = {
  w: number;
  h: number;
  /** The ring its sigil sits in: [cx, cy, r], px of the piece. */
  socket?: number[];
  /** The way through it, down to its feet: [left, top, right]. */
  open?: number[];
};
export const PROPS = meta as unknown as Record<PropName, Meta>;

const URLS = import.meta.glob('./art/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const images = new Map<PropName, HTMLImageElement>();
const baked = new Map<string, Canvas>();
let loading: Promise<void> | null = null;

/** Decode them once (the renderer's ready()). */
export function loadProps(): Promise<void> {
  return (loading ??= Promise.all(
    (Object.keys(PROPS) as PropName[]).map(async (name) => {
      const im = await loadImage(URLS[`./art/${name}.webp`]);
      if (im) images.set(name, im);
    }),
  ).then(() => undefined));
}

/** The piece at `w` × `h` px with its paint in `hue` (null until it has loaded). Shared: do not draw on it. */
export function prop(name: PropName, hue: string, w: number, h: number): Canvas | null {
  const im = images.get(name);
  if (!im || w < 1 || h < 1) return null;
  const key = `${name}|${hue}|${w}|${h}`;
  const hit = baked.get(key);
  if (hit) return hit;
  const m = PROPS[name];
  // halved until it is under twice the size it ends at, so a small one keeps its rivets without sparkling
  const half = (sx: number) => {
    let c = makeCanvas(m.w, m.h),
      W = m.w,
      H = m.h;
    const put = (src: CanvasImageSource, x: number, W0: number, H0: number, to: Canvas) => {
      const g = to.getContext('2d')!;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, x, 0, W0, H0, 0, 0, to.width, to.height);
    };
    put(im, sx, W, H, c);
    while (H > h * 2) {
      const n = makeCanvas(Math.ceil(W / 2), Math.ceil(H / 2));
      put(c, 0, W, H, n);
      release(c);
      c = n;
      W = n.width;
      H = n.height;
    }
    const out = makeCanvas(w, h);
    put(c, 0, W, H, out);
    release(c);
    return out;
  };
  const body = half(0),
    paint = half(m.w);
  const p = paint.getContext('2d')!;
  p.globalCompositeOperation = 'source-in';
  p.fillStyle = hue;
  p.fillRect(0, 0, w, h);
  body.getContext('2d')!.drawImage(paint, 0, 0);
  release(paint);
  if (baked.size > 11) releaseProps();
  baked.set(key, body);
  return body;
}

type Shard = { c: Canvas; /** Its middle, px of the piece. */ x: number; y: number };
/** A piece in pieces: a jittered grid of quads cut from it, for the moment it breaks. The caller keeps and releases them. */
export function shardsOf(from: Canvas, cols: number, rows: number): Shard[] {
  const { width: w, height: h } = from;
  const at = (i: number, j: number): [number, number] => [
    ((i + (i && i < cols ? (hash(i, j + 3) - 0.5) * 0.7 : 0)) / cols) * w,
    ((j + (j && j < rows ? (hash(i + 7, j) - 0.5) * 0.7 : 0)) / rows) * h,
  ];
  const out: Shard[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      const xs = q.map((v) => v[0]),
        ys = q.map((v) => v[1]);
      const x0 = Math.floor(Math.min(...xs)),
        y0 = Math.floor(Math.min(...ys));
      const c = makeCanvas(Math.max(1, Math.ceil(Math.max(...xs)) - x0), Math.max(1, Math.ceil(Math.max(...ys)) - y0));
      const g = c.getContext('2d')!;
      g.beginPath();
      for (const [x, y] of q) g.lineTo(x - x0, y - y0);
      g.clip();
      g.drawImage(from, -x0, -y0);
      out.push({ c, x: x0 + c.width / 2, y: y0 + c.height / 2 });
    }
  return out;
}

/** Drops the sized pieces; the decoded paintings stay. */
export function releaseProps() {
  for (const c of baked.values()) release(c);
  baked.clear();
}
