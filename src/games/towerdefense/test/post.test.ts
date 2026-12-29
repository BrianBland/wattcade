// @vitest-environment jsdom
// The composer saves over 100 MB by drawing every frame into one smoothed target and leaving its depth where it is.
// Both hold only while the output pass comes last and nothing reads the scene's depth, so this checks the passes the
// real World3D draws with, on a stand-in for the renderer that notes which target each draw goes to.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/** Answers any property or call with itself. */
const anything: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 1 : k === 'then' ? undefined : anything), apply: () => anything, set: () => true });
/** What was drawn (a scene, or a pass's full-screen quad) and into which target (null = the screen). */
const drawn = vi.hoisted(() => [] as { what: unknown; into: unknown }[]);
vi.mock('three', async (original) => {
  class WebGLRenderer {
    target: unknown = null;
    constructor() { return new Proxy(this, { get: (t, k) => (k in t ? Reflect.get(t, k) : anything) }); }
    getPixelRatio() { return 1; }
    getSize(v: THREE.Vector2) { return v.set(1180, 820); }
    getRenderTarget() { return this.target; }
    setRenderTarget(t: unknown) { this.target = t; }
    render(what: unknown) { drawn.push({ what, into: this.target }); }
  }
  return { ...(await original<object>()), WebGLRenderer };
});

describe('the 3D view\'s passes', () => {
  let world: { scene: THREE.Scene; composer: EffectComposer };
  beforeAll(async () => {
    HTMLCanvasElement.prototype.getContext = (() => anything) as never;
    world = new (await import('../render3d/world')).World3D() as unknown as typeof world;
  }, 60000);
  const frame = () => { drawn.length = 0; world.composer.render(1 / 60); return [...drawn]; };

  it('draw every frame into the same target', () => {
    const targets = [1, 2, 3, 4].map(() => frame().find((d) => d.what === world.scene)!.into);
    expect(targets[0]).toBeInstanceOf(THREE.WebGLRenderTarget);
    expect(new Set(targets).size, 'targets the scene is drawn into: a second one costs over 100 MB').toBe(1);
  });
  it('end with the output pass, the only draw to the screen', () => {
    // it does not hand its picture on (needsSwap = false), so a pass after it would work on the frame before it
    const last = world.composer.passes.at(-1)!;
    expect(last, 'the output pass must stay last: see needsSwap in render3d/post.ts').toBeInstanceOf(OutputPass);
    const draws = frame(), toScreen = draws.filter((d) => d.into === null);
    expect(toScreen).toHaveLength(1); expect(draws.at(-1)).toBe(toScreen[0]);
  });
  it('copy the scene\'s depth only if something reads it', () => {
    const target = frame().find((d) => d.what === world.scene)!.into as THREE.WebGLRenderTarget;
    expect(target.samples).toBe(4);
    expect(target.resolveDepthBuffer, 'an effect that reads the depth needs resolveDepthBuffer: true in render3d/post.ts').toBe(target.depthTexture !== null);
  });
});
