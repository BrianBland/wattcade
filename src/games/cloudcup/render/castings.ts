import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Drop the index, so boxes, lathes and polyhedra can be merged. */
export function flat(geo: T.BufferGeometry) {
  const out = geo.index ? geo.toNonIndexed() : geo;
  if (out !== geo) geo.dispose();
  return out;
}
/** Give every vertex one colour. */
export function paint(geo: T.BufferGeometry, color: string) {
  const rgb = new T.Color(color),
    data = new Float32Array(geo.getAttribute('position').count * 3);
  for (let i = 0; i < data.length; i += 3) rgb.toArray(data, i);
  return geo.setAttribute('color', new T.BufferAttribute(data, 3));
}
/** Merge the parts into one geometry and free them. */
export function weld(parts: T.BufferGeometry[]) {
  const geo = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return geo;
}
/** Move a part built along +Y so that it runs from a to b. */
export function strut(geo: T.BufferGeometry, a: T.Vector3, b: T.Vector3) {
  const p = a.clone().lerp(b, 0.5);
  geo.applyQuaternion(
    new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
  );
  return geo.translate(p.x, p.y, p.z);
}
