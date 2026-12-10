// Art Lab 2D stage: one canvas, every visible variant fitted into its tile at the study's frame size, with the
// study's context layers behind/in front, a backdrop choice and nearest-neighbour scaling for pixel art.
import type { Env2D, Study2D, Variant2D } from './api';
import type { Pin } from './model';
import type { Tile } from './stage3d';

export interface Look2D {
  bg: string;
  pixelated: boolean;
}

export const BG2D: Record<string, string> = { backdrop: 'Study', checker: 'Checker', dark: 'Dark', light: 'Light', mid: 'Mid grey' };

export class Stage2D {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private images = new Map<string, HTMLImageElement>();
  private off = document.createElement('canvas');
  private layers: Record<string, boolean> = {};
  private look: Look2D = { bg: 'backdrop', pixelated: false };
  private checker?: CanvasPattern;
  dirty = true;

  constructor(private host: HTMLElement, private study: Study2D) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'al-gl';
    host.prepend(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  async load(): Promise<void> {
    await Promise.all(this.study.variants.filter((v) => v.src).map((v) => new Promise<void>((res) => {
      const img = new Image();
      img.onload = img.onerror = () => res();
      img.src = v.src!;
      this.images.set(v.id, img);
    })));
  }

  contextIds(): Array<{ id: string; label: string; layer: string }> {
    return (this.study.context ?? []).map((c) => ({ id: c.id, label: c.label, layer: c.layer }));
  }

  setLayers(on: Record<string, boolean>): void { this.layers = on; this.dirty = true; }
  setLook(look: Look2D): void { this.look = look; this.dirty = true; }
  tick(): void { this.dirty = true; }

  private fit(tile: Tile) {
    const { w, h } = this.study.frame, s = Math.min(tile.w / w, tile.h / h);
    return { s, ox: tile.x + (tile.w - w * s) / 2, oy: tile.y + (tile.h - h * s) / 2 };
  }

  render(tiles: Tile[], t: number): void {
    const dpr = Math.min(devicePixelRatio || 1, 3), W = this.host.clientWidth, H = this.host.clientHeight;
    if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
      this.canvas.width = Math.round(W * dpr); this.canvas.height = Math.round(H * dpr);
      this.canvas.style.width = `${W}px`; this.canvas.style.height = `${H}px`;
    }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#111317'; g.fillRect(0, 0, W, H);
    const { w, h } = this.study.frame, env: Env2D = { t, w, h };
    for (const tile of tiles) {
      const v = this.study.variants.find((x) => x.id === tile.variant);
      if (!v) continue;
      const { s, ox, oy } = this.fit(tile);
      g.save();
      const x0 = tile.x + (tile.clipX0 ?? 0), x1 = tile.x + (tile.clipX1 ?? tile.w);
      g.beginPath(); g.rect(Math.max(x0, ox), oy, Math.min(x1, ox + w * s) - Math.max(x0, ox), h * s); g.clip();
      if (this.look.pixelated) {
        if (this.off.width !== w || this.off.height !== h) { this.off.width = w; this.off.height = h; }
        const o = this.off.getContext('2d')!;
        o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, w, h);
        this.paint(o, v, env);
        g.imageSmoothingEnabled = false;
        g.drawImage(this.off, ox, oy, w * s, h * s);
      } else {
        g.translate(ox, oy); g.scale(s, s);
        this.paint(g, v, env);
      }
      g.restore();
    }
    this.dirty = false;
  }

  private paint(g: CanvasRenderingContext2D, v: Variant2D, env: Env2D) {
    const { w, h } = env, ctx = this.study.context ?? [];
    const on = (id: string) => this.layers[id] ?? (ctx.find((c) => c.id === id)?.on !== false);
    const bg = this.look.bg;
    if (bg === 'checker') { g.fillStyle = this.checkerPattern(g); g.fillRect(0, 0, w, h); }
    else { g.fillStyle = bg === 'dark' ? '#0d0f12' : bg === 'light' ? '#f3f1ea' : bg === 'mid' ? '#777' : this.study.backdrop ?? '#202329'; g.fillRect(0, 0, w, h); }
    const layer = (order: 'behind' | 'front') => {
      for (const c of ctx) if ((c.order ?? 'behind') === order && on(c.id)) { g.save(); c.draw(g, env); g.restore(); }
    };
    layer('behind');
    g.save();
    try {
      if (v.draw) v.draw(g, env);
      else {
        const img = this.images.get(v.id);
        if (img?.naturalWidth) {
          const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
          g.imageSmoothingEnabled = !this.look.pixelated;
          g.drawImage(img, (w - img.naturalWidth * s) / 2, (h - img.naturalHeight * s) / 2, img.naturalWidth * s, img.naturalHeight * s);
        }
      }
    } catch (e) {
      g.fillStyle = '#f0f'; g.fillRect(0, 0, w, h); console.error(`[art-lab] ${v.id} draw failed`, e);
    }
    g.restore();
    layer('front');
  }

  private checkerPattern(g: CanvasRenderingContext2D): CanvasPattern {
    if (!this.checker) {
      const c = document.createElement('canvas'); c.width = c.height = 16;
      const x = c.getContext('2d')!; x.fillStyle = '#bbb'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#888'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8);
      this.checker = g.createPattern(c, 'repeat')!;
    }
    return this.checker;
  }

  pick(tile: Tile, px: number, py: number): Pin {
    const { s, ox, oy } = this.fit(tile), { w, h } = this.study.frame;
    const x = (px - ox) / (w * s), y = (py - oy) / (h * s);
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) };
  }

  /** 0..1 in frame → 0..1 in tile (pins are stored in frame coords). */
  frameToTile(tile: Tile, p: { x: number; y: number }): { x: number; y: number } {
    const { s, ox, oy } = this.fit(tile), { w, h } = this.study.frame;
    return { x: (ox + p.x * w * s - tile.x) / tile.w, y: (oy + p.y * h * s - tile.y) / tile.h };
  }

  dispose(): void { this.canvas.remove(); }
}
