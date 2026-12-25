// Off-screen canvases for cached sprites (renderers only).
export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}
/** Releases a canvas's backing store (iPad keeps VRAM until width hits 0). */
export function release(c: { width: number; height: number } | undefined | null) {
  if (c) {
    c.width = 0;
    c.height = 0;
  }
}

/** LRU of canvases keyed by string; evicted canvases are released. */
export class CanvasCache<C extends HTMLCanvasElement | OffscreenCanvas = HTMLCanvasElement> {
  private m = new Map<string, C>();
  constructor(private max: number) {}
  get(key: string): C | undefined {
    const c = this.m.get(key);
    if (c) {
      this.m.delete(key);
      this.m.set(key, c);
    }
    return c;
  }
  set(key: string, c: C) {
    const old = this.m.get(key);
    if (old && old !== c) release(old);
    this.m.delete(key);
    this.m.set(key, c);
    while (this.m.size > this.max) {
      const k = this.m.keys().next().value as string;
      release(this.m.get(k));
      this.m.delete(k);
    }
    return c;
  }
  has(key: string) {
    return this.m.has(key);
  }
  get size() {
    return this.m.size;
  }
  clear() {
    for (const c of this.m.values()) release(c);
    this.m.clear();
  }
}
