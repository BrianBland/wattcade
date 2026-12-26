// World matrices of a model whose every motion is known (a tower, after merge.ts mergeLevels). three works out
// everything below an object that composes its matrix, every frame, moved or not; for a field of upgraded towers that
// is thousands of parts, most of them hidden since they were baked into a joined one. Here only what can move is
// composed, and what hangs on it follows only when it did move. The numbers are the same.
import * as THREE from 'three';

const walk = THREE.Object3D.prototype.updateMatrixWorld;
/** take over the world matrices of `root`: `moved` are the parts that can move, `keep` says what must stay shown (a
 *  level group). A still branch with nothing left to draw is hidden, so the renderer does not walk it either, and its
 *  own world matrices follow only when the whole model moves */
export function settle(root: THREE.Object3D, moved: Set<THREE.Object3D>, keep: (o: THREE.Object3D) => boolean): void {
  root.updateMatrixWorld(true);
  const husks = new Set<THREE.Object3D>();
  const husk = (o: THREE.Object3D): boolean => {
    const kids = o.children.map(husk), plain = o.type === 'Group' || o.type === 'Object3D';
    // (an empty group is left alone: a lightning bolt's stands for whether the bolt is lit)
    const bare = o !== root && !moved.has(o) && o.matrixAutoUpdate && (o.userData.merged === true || (plain && kids.length > 0 && !keep(o))) && kids.every(Boolean);
    if (bare) { husks.add(o); o.visible = false; }
    return bare;
  };
  husk(root);
  const list: THREE.Object3D[] = [], up: number[] = [], slot: number[] = []; let slots = 0;
  const add = (o: THREE.Object3D, parent: number) => {
    if (husks.has(o)) return;
    const i = list.push(o) - 1, still = o !== root && !moved.has(o) && o.matrixAutoUpdate; up.push(parent);
    if (still) { o.updateMatrix(); o.matrixAutoUpdate = false; slot.push(-1); } else slot.push(16 * slots++);
    for (const c of o.children) add(c, i);
  };
  add(root, -1);
  const last = new Float64Array(16 * slots).fill(NaN), went = new Uint8Array(list.length);
  /** is this object's own matrix another than when what hangs on it was last placed? */
  const compose = (o: THREE.Object3D, at: number) => {
    if (o.matrixAutoUpdate) o.updateMatrix();
    const e = o.matrix.elements; let k = 0; while (k < 16 && last[at + k] === e[k]) k++;
    if (k === 16) return false;
    last.set(e, at); return true;
  };
  root.updateMatrixWorld = () => {
    if (!root.visible) return; // (a spare: placed when it is taken)
    if (compose(root, 0)) { for (let i = 1; i < list.length; i++) if (slot[i] >= 0) compose(list[i], slot[i]); walk.call(root, true); return; }
    went[0] = 0;
    for (let i = 1; i < list.length; i++) {
      const o = list[i], own = slot[i] >= 0 && compose(o, slot[i]);
      if ((went[i] = own || went[up[i]] ? 1 : 0)) o.matrixWorld.multiplyMatrices(o.parent!.matrixWorld, o.matrix);
      o.matrixWorldNeedsUpdate = false;
    }
  };
}
