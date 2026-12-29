import type * as THREE from 'three';
import type { Insets } from '../../../contracts';
import type { ShopId } from '../sim/economy';
import { STORY } from '../sim/story';
import type { SeasideSnapshot } from '../sim/types';
import { stillPierStand, stillShop } from '../stills/shopStill';
import type { Stage } from '../stills/stage';
import { disposeTree, releaseRenderer } from '../../kit/dispose';
import { finish, type Work } from '../../kit/sliced';

/** A shop is started this many planned seconds before its door: 10 s or more, as the story runs at most twice as fast
 *  as planned. The work takes about 150 frames. */
const LEAD_S = 20;
/** Work per frame while the rider is still on the way (ms). */
const SLICE_MS = 3;

/** The shop to have ready: the one the rider is in, else the next scene's when its door is near. */
export function shopNear(s: Pick<SeasideSnapshot, 'sceneId' | 'scene'>): ShopId | null {
  const i = STORY.findIndex((sc) => sc.id === s.sceneId), here = STORY[i], next = STORY[i + 1];
  if (here?.kind === 'shop') return here.id as ShopId;
  return here && next?.kind === 'shop' && (1 - s.scene.progress) * here.planS < LEAD_S ? next.id as ShopId : null;
}

/**
 * A locked diorama, rendered only on entry / resize. All interactive paper stays in the foreground canvas.
 * `tend` builds it a little per frame on the way to the shop; `show` builds whatever is still missing at once, so the
 * rider never sees a half-built one. Each shop has a canvas of its own, given back when the rider has moved on.
 */
export class ShopDiorama {
  private stage: Stage | null = null;
  private kind: ShopId | null = null;
  private size = '';
  /** What is left to build, then what is left to send to the graphics chip (null: nothing). */
  private build: Work | null = null;
  private send: Work | null = null;
  constructor(private canvas: HTMLCanvasElement) {
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:block;visibility:hidden';
  }

  /** Once a frame, with `shopNear`. */
  tend(kind: ShopId | null): void {
    const started = kind === this.kind;
    if (!started) this.dispose();
    if (!kind || (started && !this.stage)) return;
    try { if (started) this.step(); else this.begin(kind); } catch (e) { // no memory or no graphics context to be had
      console.warn('Seaside: a shop could not be built ahead', e);
      this.dispose(); this.kind = kind; // `show` starts over at the door
    }
  }
  private step(): void {
    const until = performance.now() + SLICE_MS;
    while (this.build) {
      if (this.build.next().done) this.build = null;
      if (performance.now() >= until) return;
    }
    if (this.send && !this.lost() && this.send.next().done) this.send = null;
  }

  show(kind: ShopId, W: number, H: number, inset: Insets): void {
    const w = Math.max(1, W - inset.left - inset.right), h = Math.max(1, H - inset.top - inset.bottom);
    if (this.kind !== kind) this.dispose();
    if (!this.stage) this.begin(kind);
    this.canvas.style.visibility = '';
    if (this.build) { finish(this.build); this.build = null; }
    const key = `${W}/${H}/${inset.top}/${inset.right}/${inset.bottom}/${inset.left}`;
    if (key !== this.size && !this.lost()) {
      const { renderer, camera, scene } = this.stage!;
      renderer.setSize(W, H, false);
      // Frame the counter in the usable area, extending the background behind the shell HUD.
      camera.setViewOffset(w, h, -inset.left, -inset.top, W, H); camera.updateProjectionMatrix();
      camera.lookAt(-0.05, w / h < 0.8 ? 1.04 : 1.42, -2.6);
      renderer.render(scene, camera); this.size = key; this.send = null;
    }
  }
  /** Never with `display: none`: WebKit's page crashes when a canvas hidden like that is drawn to, as `sendWork` does. */
  hide(): void { this.canvas.style.visibility = 'hidden'; }
  dispose(): void {
    const { stage } = this;
    this.stage = null; this.kind = null; this.size = ''; this.build = null; this.send = null;
    if (!stage) return;
    const next = this.canvas.cloneNode() as HTMLCanvasElement;
    this.canvas.replaceWith(next); this.canvas = next; this.hide();
    disposeTree(stage.scene); stage.sun.shadow.dispose(); releaseRenderer(stage.renderer);
  }
  /** The ride is over. */
  remove(): void { this.dispose(); this.canvas.remove(); }

  private begin(kind: ShopId): void {
    const { stage, work } = kind === 'shop1' ? stillShop(this.canvas) : stillPierStand(this.canvas);
    this.stage = stage; this.kind = kind; this.build = work; this.send = sendWork(stage);
    // A context that was lost comes back empty: send it all again, and draw again if the shop is open.
    this.canvas.addEventListener('webglcontextrestored', () => { if (this.stage === stage) { this.send = sendWork(stage); this.size = ''; } });
  }
  private lost(): boolean { return this.stage!.renderer.getContext().isContextLost(); }
}

/** Send a finished shop to the graphics chip in pieces, by drawing its meshes one by one to the hidden 1 × 1 canvas:
 *  the draw at the door then finds every shader and buffer there. */
function* sendWork({ renderer, scene, camera }: Stage): Work {
  const all: THREE.Object3D[] = [];
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) all.push(o); });
  const draw = (one?: THREE.Object3D) => {
    for (const o of all) o.visible = o === one;
    try { renderer.render(scene, camera); } finally { for (const o of all) o.visible = true; }
  };
  draw(); yield; // three settles its shadow type on the first draw: shaders asked for before that would be other ones
  let ready = false;
  void renderer.compileAsync(scene, camera).then(() => { ready = true; });
  while (!ready) yield;
  for (const o of all) { draw(o); yield; }
}
