// @vitest-environment jsdom
// Restart keeps the graphics context and its programs for the next ride, and nothing else. three's own renderer, on a
// stand-in context that counts what lives in it. Switched off (the last tests here), a game gets what it always got.
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disposeTree, endRenderer, releaseRenderer } from './dispose';
import { BEHIND, KEEP_MS, openRenderer, pace, quickRestart, takeDown } from './keptContext';
import { collect, contexts, fakeGl, FakeRef, type FakeGl } from './testGl';

const count = (gl: FakeGl) => Object.fromEntries(Object.entries(gl.alive).map(([k, v]) => [k, v.size]));

let hidden = false;
/** The app's address: with `?quickrestart` it is on. */
const switched = (on: boolean) => history.replaceState(null, '', on ? '/?quickrestart' : '/');
beforeEach(() => {
  switched(true);
  vi.useFakeTimers(); vi.stubGlobal('WeakRef', FakeRef); hidden = false; contexts.length = 0;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  const of = new WeakMap<HTMLCanvasElement, FakeGl>();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) { if (!of.has(this)) of.set(this, fakeGl(this)); return of.get(this)!; } as never;
});
afterEach(() => { collect(); takeDown(() => {}, false); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const OPTS = { antialias: true, powerPreference: 'high-performance' } as const;
const open = (game = 'a', opts: THREE.WebGLRendererParameters = OPTS) => openRenderer(game, opts, (o) => new THREE.WebGLRenderer(o));
/** A ride: a renderer, a scene drawn once. `colour` makes the shader its own; the sprite and the texture are never disposed. */
function ride(r = open(), shaders = ['red']) {
  document.body.appendChild(r.domElement); r.setSize(1180, 820, false);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(); camera.position.z = 5;
  for (const s of shaders) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ fragmentShader: `void main(){ /* ${s} */ }` })));
  const left = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.DataTexture(new Uint8Array(4), 1, 1) })); left.material.map!.needsUpdate = true; scene.add(left);
  const target = new THREE.WebGLRenderTarget(64, 64);
  const draw = () => { r.setRenderTarget(target); r.render(scene, camera); r.setRenderTarget(null); r.render(scene, camera); }; // a program for each: they put colours out differently
  draw();
  return { r, draw, gl: r.getContext() as unknown as FakeGl, scene, camera, end: (again: boolean, cleared = true) => { takeDown(() => { disposeTree(...scene.children.filter((o) => o !== left)); releaseRenderer(r); }, again); if (cleared) collect(); } };
}

describe('a Restart', () => {
  it('draws the new ride on the same context without building a program again', () => {
    const a = ride(), linked = a.gl.linked; a.end(true);
    expect(a.gl.lost).toBe(false); expect(a.r.domElement.isConnected).toBe(false);
    const b = ride();
    expect(b.gl === a.gl).toBe(true); expect(contexts).toHaveLength(1);
    expect(b.r).not.toBe(a.r);
    expect(linked).toBeGreaterThan(1); expect(b.gl.linked).toBe(linked);
    vi.advanceTimersByTime(10 * KEEP_MS);
    expect(b.gl.lost).toBe(false); // it is the new ride's now
  });

  it('holds as much after 24 of them as after one, also what the rides never let go of', () => {
    ride().end(true);
    let now = ride(); const first = count(now.gl);
    for (let i = 0; i < 24; i++) { now.end(true); now = ride(); }
    expect(count(now.gl)).toEqual(first);
    expect(first.Texture).toBeGreaterThan(0); expect(first.Program).toBeGreaterThan(1);
  });

  it('lets go of programs that a whole ride did not need', () => {
    const a = ride(undefined, ['red', 'green', 'blue']), before = a.gl.alive.Program!.size; a.end(true);
    const b = ride(undefined, ['red']); b.end(true);
    expect(ride(undefined, ['red']).gl.alive.Program!.size).toBe(before - 4);
  });

  it('gives two materials with the same shader a program each, as three expects', () => {
    const same = () => { const x = ride(undefined, []); for (let i = 0; i < 2; i++) { const m = new THREE.ShaderMaterial({ fragmentShader: 'void main(){}' }); m.customProgramCacheKey = () => String(i); x.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), m)); } x.draw(); return x; };
    const a = same(), n = a.gl.alive.Program!.size; a.end(true);
    const b = same(), used = new Set(b.r.info.programs!.map((p) => p.program));
    expect(b.gl.linked).toBe(a.gl.linked); expect(b.gl.alive.Program!.size).toBe(n); expect(used.size).toBe(n);
  });

  it('starts from a renderer and a canvas like new ones, whatever the last ride set', () => {
    const look = (r: THREE.WebGLRenderer) => {
      const c = r.domElement, v = () => new THREE.Vector4();
      return {
        clear: r.getClearColor(new THREE.Color()).getHex(), clearAlpha: r.getClearAlpha(), autoClear: [r.autoClear, r.autoClearColor, r.autoClearDepth, r.autoClearStencil],
        tone: [r.toneMapping, r.toneMappingExposure], space: r.outputColorSpace, shadow: [r.shadowMap.enabled, r.shadowMap.type, r.shadowMap.autoUpdate, r.shadowMap.needsUpdate],
        ratio: r.getPixelRatio(), size: r.getSize(new THREE.Vector2()).toArray(), scissor: r.getScissor(v()).toArray(), scissorTest: r.getScissorTest(), viewport: r.getViewport(v()).toArray(),
        sort: [r.sortObjects, r.localClippingEnabled, r.clippingPlanes.length], target: r.getRenderTarget(), info: [r.info.autoReset, r.info.programs?.length, r.info.memory.geometries, r.info.memory.textures], xr: r.xr.enabled, debug: { ...r.debug },
        canvas: [...c.attributes].map((a) => `${a.name}=${a.value}`).sort(), px: [c.width, c.height], onPage: c.isConnected,
      };
    };
    const a = open(), fresh = look(a);
    a.setClearColor(0xff0000, 0.3); a.autoClear = a.autoClearDepth = false; a.toneMapping = THREE.ACESFilmicToneMapping; a.toneMappingExposure = 3; a.outputColorSpace = THREE.LinearSRGBColorSpace;
    a.shadowMap.enabled = true; a.shadowMap.type = THREE.VSMShadowMap; a.shadowMap.autoUpdate = false; a.setPixelRatio(2); a.setSize(700, 500); a.setScissor(1, 2, 3, 4); a.setScissorTest(true); a.setViewport(5, 6, 7, 8);
    a.sortObjects = false; a.localClippingEnabled = true; a.clippingPlanes = [new THREE.Plane()]; a.info.autoReset = false; a.debug.checkShaderErrors = false; a.xr.enabled = true; a.setRenderTarget(new THREE.WebGLRenderTarget(8, 8) as THREE.WebGLRenderTarget<THREE.Texture>);
    a.domElement.style.cssText = 'position:absolute;filter:blur(3px)'; a.domElement.className = 'x'; document.body.append(a.domElement);
    expect(look(a)).not.toEqual(fresh);
    takeDown(() => releaseRenderer(a), true);
    const b = open();
    expect(b.domElement).toBe(contexts[0]!.canvas);
    expect(look(b)).toEqual(fresh);
  });

  it('lets loading hurry only when the programs are there already', () => {
    const a = open(); expect(pace(a)).toEqual({}); expect(pace(null)).toEqual({});
    takeDown(() => releaseRenderer(a), true);
    expect(pace(open()).budgetMs).toBeGreaterThan(8);
  });
});

describe('the ride that ended', () => {
  it('can no longer draw, resize, delete or free what the new ride has', () => {
    const a = ride(), late = a.scene.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh); a.end(true);
    const b = ride(), alive = count(b.gl);
    expect(a.r.domElement).not.toBe(b.r.domElement); expect(a.r.domElement.isConnected).toBe(false); // what a load still under way asks
    a.r.setSize(10, 10); a.r.render(a.scene, a.camera); a.r.setRenderTarget(null);
    for (const m of late) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    releaseRenderer(a.r); takeDown(() => releaseRenderer(a.r), true); // left twice
    expect(b.r.domElement.width).toBe(1180); expect(count(b.gl)).toEqual(alive); expect(b.gl.lost).toBe(false);
    expect(b.draw).not.toThrow();
  });
  it('really deletes a program it gives up while riding', () => {
    const a = ride(undefined, ['red', 'green']), n = a.gl.alive.Program!.size;
    ((a.scene.children[0] as THREE.Mesh).material as THREE.Material).dispose();
    expect(a.gl.alive.Program!.size).toBe(n - 2);
  });
});

describe('everything is given back at once', () => {
  it('when the rider leaves for anything else', () => {
    const a = ride(); a.end(false);
    expect(a.gl.lost).toBe(true); expect([a.r.domElement.width, a.r.domElement.isConnected]).toEqual([1, false]);
  });
  it('when the rider leaves before the new ride has a renderer', () => {
    const a = ride(); a.end(true); expect(a.gl.lost).toBe(false);
    takeDown(() => {}, false); expect(a.gl.lost).toBe(true);
  });
  it('while the browser is behind with clearing old rides away, until it has caught up', () => {
    let now = ride(); const first = now.gl;
    for (let i = 0; i < BEHIND; i++) { now.end(true, false); now = ride(); expect(now.gl === first).toBe(true); }
    for (let i = 0; i < 3; i++) { now.end(true, false); expect(now.gl.lost).toBe(true); now = ride(); } // as before: a new one each time
    collect(); const { gl } = now; now.end(true); expect(gl.lost).toBe(false); expect(ride().gl === gl).toBe(true);
  });
  it('when nobody comes for it in time', () => {
    const a = ride(); a.end(true);
    vi.advanceTimersByTime(KEEP_MS - 1); expect(a.gl.lost).toBe(false);
    vi.advanceTimersByTime(1); expect(a.gl.lost).toBe(true);
    expect(ride().gl === a.gl).toBe(false);
  });
  it('when the page goes to the background, where timers stand still', () => {
    const a = ride(); a.end(true); hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(a.gl.lost).toBe(true);
    const b = ride(); b.end(true); expect(b.gl.lost).toBe(true);
  });
  it.each([['another game', () => open('b')], ['the game with other options', () => open('a', { antialias: false })]])('for %s', (_, next) => {
    const a = ride(); a.end(true); const b = next();
    expect(b.getContext() === (a.gl as unknown)).toBe(false); expect(a.gl.lost).toBe(true);
  });
  it('for another version of the game: it brings a three of its own', async () => {
    const a = ride(); a.end(true);
    vi.resetModules(); const other = await import('./keptContext');
    const b = other.openRenderer('a', OPTS, (o) => new THREE.WebGLRenderer(o));
    expect(b.getContext() === (a.gl as unknown)).toBe(false); expect(a.gl.lost).toBe(true);
  });
  it('when it can not be cleaned up for the next ride, or the next renderer does not take it', () => {
    const a = ride(); a.r.resetState = () => { throw new Error('x'); }; a.end(true); expect(a.gl.lost).toBe(true);
    const b = ride(); b.end(true);
    const c = openRenderer('a', OPTS, (o) => { if (o.canvas) throw new Error('x'); return new THREE.WebGLRenderer(o); });
    expect(b.gl.lost).toBe(true); expect((c.getContext() as unknown as FakeGl).lost).toBe(false); expect(pace(c)).toEqual({});
  });
  it('when the unmount fails', () => {
    const a = ride(); a.end(true);
    expect(() => takeDown(() => { throw new Error('x'); }, false)).toThrow('x'); expect(a.gl.lost).toBe(true);
    const b = ride(); b.end(false); expect(b.gl.lost).toBe(true); // and the next one is not taken for a Restart
  });
  it.each([
    ['leaving', (x: ReturnType<typeof ride>) => x.end(false)], ['too many old rides', (x: ReturnType<typeof ride>) => { for (let i = 0; i < BEHIND; i++) { x.end(true, false); x = ride(); } x.end(true); }],
    ['nobody coming', (x: ReturnType<typeof ride>) => { x.end(true); vi.advanceTimersByTime(KEEP_MS); }], ['leaving while it waits', (x: ReturnType<typeof ride>) => { x.end(true); takeDown(() => {}, false); }],
    ['a hidden page', (x: ReturnType<typeof ride>) => { hidden = true; x.end(true); }], ['another game', (x: ReturnType<typeof ride>) => { x.end(true); open('b'); }],
  ])('with its programs deleted, which a loss leaves in memory: %s', (_, how) => {
    const first = ride(undefined, ['red', 'green']); first.end(true); // so some are spare, some in use
    const x = ride(undefined, ['red']); expect(x.gl === first.gl).toBe(true); expect(x.gl.alive.Program!.size).toBeGreaterThan(3);
    how(x); expect(x.gl.lost).toBe(true); expect(x.gl.alive.Program!.size).toBe(0);
  });
});

describe('a context the browser took', () => {
  const lose = (gl: FakeGl) => gl.getExtension('WEBGL_lose_context').loseContext();
  it('before the Restart is not kept', () => {
    const a = ride(); lose(a.gl); a.end(true);
    expect(ride().gl === a.gl).toBe(false);
  });
  it('while it waits is not used', () => {
    const a = ride(); a.end(true); lose(a.gl);
    const b = ride(); expect(b.gl === a.gl).toBe(false); expect(b.gl.linked).toBe(a.gl.linked);
  });
  it('during the new ride comes back with programs built anew', () => {
    ride().end(true); const b = ride(), n = b.gl.linked;
    lose(b.gl); for (const s of Object.values(b.gl.alive)) s.clear();
    b.gl.lost = false; b.r.domElement.dispatchEvent(new Event('webglcontextrestored'));
    b.draw();
    expect(b.gl.linked).toBeGreaterThan(n);
    b.end(true); const again = b.gl.linked; expect(ride().gl.linked).toBe(again);
  });
  it('leaves nothing made while it was gone to the next ride', () => {
    const a = ride(), extra = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ fragmentShader: 'void main(){ /* green */ }' }));
    lose(a.gl); for (const s of Object.values(a.gl.alive)) s.clear();
    const n = a.gl.linked; a.r.compile(extra, a.camera); expect(a.gl.linked).toBeGreaterThan(n); // a load goes on
    a.gl.lost = false; a.r.domElement.dispatchEvent(new Event('webglcontextrestored'));
    a.draw(); a.end(true);
    const b = ride(undefined, ['red', 'green']); // throws if it draws with a program that is gone
    expect(b.gl === a.gl).toBe(true);
  });
});

describe('switched off, as it is without ?quickrestart in the address', () => {
  /** All that is there to be asked for: weak references, and listeners on the canvas or the page. */
  const watch = () => {
    const refs: object[] = [], listening: string[] = [], add = EventTarget.prototype.addEventListener;
    vi.spyOn(EventTarget.prototype, 'addEventListener').mockImplementation(function (this: EventTarget, ...a: any[]) { listening.push(a[0]); add.apply(this, a as never); });
    vi.stubGlobal('WeakRef', class extends FakeRef { constructor(o: object) { super(o); refs.push(o); } }); // last: a spy makes one too
    return { refs, listening };
  };
  it('hands the game its context untouched', () => {
    const { refs, listening } = watch();
    const got = (r: THREE.WebGLRenderer) => ({ own: Object.getOwnPropertyNames(r.getContext()).sort(), listening: listening.splice(0) }), bare = got(new THREE.WebGLRenderer(OPTS)), on = got(open());
    expect(on.own).not.toEqual(bare.own); expect(on.listening).not.toEqual(bare.listening); // so this test can tell
    switched(false); const r = open();
    expect(got(r)).toEqual(bare); expect(pace(r)).toEqual({}); expect(refs).toHaveLength(0);
  });
  it('keeps nothing after a Restart, and asks for no timer, listener or weak reference', () => {
    switched(false); const page = vi.spyOn(document, 'addEventListener'), { refs } = watch(); delete (globalThis as { __wattcadeKept?: unknown }).__wattcadeKept;
    const a = ride(); a.end(true, false);
    expect(a.gl.lost).toBe(true); expect([a.r.domElement.width, a.r.domElement.isConnected]).toEqual([1, false]);
    const b = ride(); expect(b.gl === a.gl).toBe(false); expect(b.gl.linked).toBe(a.gl.linked); expect(pace(b.r)).toEqual({});
    b.end(false, false); expect(b.gl.lost).toBe(true);
    expect(refs).toHaveLength(0); expect(page).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    expect('__wattcadeKept' in globalThis).toBe(false);
  });
  it('ends the games that only disposed their renderer as before; on, gives their context back too', () => {
    for (const on of [false, true]) {
      switched(on); const { r, gl } = ride(), dispose = vi.spyOn(r, 'dispose');
      takeDown(() => endRenderer(r), false);
      expect(dispose).toHaveBeenCalledTimes(1); expect(r.domElement.isConnected).toBe(false); expect(gl.lost).toBe(on);
    }
    expect(() => endRenderer(null)).not.toThrow();
  });
  it('is one switch for every live version of a game on the page', async () => {
    vi.resetModules(); const other = await import('./keptContext');
    for (const on of [false, true]) { switched(on); expect([quickRestart(), other.quickRestart()]).toEqual([on, on]); }
  });
});
