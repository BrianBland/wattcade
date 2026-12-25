import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { disposeTree, releaseRenderer } from './dispose';

it('releases outgoing set resources once, including instance buffers, while preserving the shared view', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), root = new THREE.Group(), held = new THREE.Group();
  scene.add(root, camera); camera.add(held);
  const geometry = new THREE.BoxGeometry(), texture = new THREE.Texture();
  const material = new THREE.MeshBasicMaterial({ alphaMap: texture });
  const instances = new THREE.InstancedMesh(geometry, material, 2);
  root.add(instances); held.add(new THREE.Mesh(geometry, [material, material]));
  const retained = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  scene.add(retained);
  const spies = [geometry, texture, material, instances].map((o) => vi.spyOn(o, 'dispose'));
  const keep = vi.spyOn(retained.geometry, 'dispose');
  disposeTree(root, held);
  spies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  expect(keep).not.toHaveBeenCalled();
  expect(root.parent).toBeNull(); expect(held.parent).toBeNull();
  expect(camera.parent).toBe(scene); expect(retained.parent).toBe(scene);
});

/** Just enough of a renderer to see what happens to it, and in what order. */
function fakeRenderer(lost = false) {
  const log: string[] = [];
  const canvas = { remove: () => log.push('off the page'), set width(v: number) { log.push(`width ${v}`); }, set height(v: number) { log.push(`height ${v}`); } };
  const gl = { domElement: canvas, dispose: () => log.push('dispose'), getContext: () => ({ isContextLost: () => lost }), forceContextLoss: () => { lost = true; log.push('lose context'); } };
  return { gl: gl as unknown as THREE.WebGLRenderer, log };
}

it('releases a renderer in the one order that works: disposed, off the page, shrunk, then the context', () => {
  const { gl, log } = fakeRenderer();
  releaseRenderer(gl);
  expect(log).toEqual(['dispose', 'off the page', expect.stringMatching(/^(width|height) 1$/), expect.stringMatching(/^(width|height) 1$/), 'lose context']);
});

it('leaves a context alone that is already lost, and a renderer that was never made', () => {
  const { gl, log } = fakeRenderer(true);
  releaseRenderer(gl);
  expect(log).toContain('dispose'); expect(log).not.toContain('lose context');
  expect(() => { releaseRenderer(undefined); releaseRenderer(null); }).not.toThrow();
});
