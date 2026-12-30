// The painted steel in his way (owner: Run): the heavy's shield, a boss room's door, a district's gate
// (tools/ripcord-art/props.py cuts them out of the paintings). Each file is the bare piece beside its paint; the paint
// is laid on in the colour of the suit it asks for, once per colour and size.
import { loadImage, makeCanvas, release, type Canvas } from '../paint/kit';
import meta from './art/props.json';

export type PropName = keyof typeof meta;
type Meta = { w: number; h: number; /** The ring its sigil sits in: [cx, cy, r], px of the piece. */ socket: number[] };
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

/** Drops the sized pieces; the decoded paintings stay. */
export function releaseProps() {
  for (const c of baked.values()) release(c);
  baked.clear();
}
