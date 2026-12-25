import * as T from 'three';
import type { Course } from '../sim/track';

/** Triangles from plain number lists, with smooth normals. */
export function surface(position: number[], uv: number[], index: number[], color?: number[]) {
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  if (color) geo.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
/** A strip laid along the course between two side offsets. `uvAt` gets the edge (0 or 1), its offset and the distance. */
export function ribbon(
  course: Course,
  start: number,
  end: number,
  left: (d: number) => number,
  right: (d: number) => number,
  lift: number,
  mat: T.Material,
  uvAt = (edge: number, _x: number, d: number) => [edge, d],
  visible?: (d: number) => boolean,
  step = 1.5,
) {
  const pts: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  const count = Math.ceil((end - start) / step);
  for (let i = 0; i <= count; i++) {
    const d = start + ((end - start) * i) / count;
    for (const [edge, x] of [left(d), right(d)].entries()) {
      const p = course.world(d, x, lift);
      pts.push(p.x, p.y, p.z);
      uv.push(...uvAt(edge, x, d));
    }
    if (i < count && (!visible || visible(d + (end - start) / (2 * count)))) {
      const n = i * 2;
      indices.push(n, n + 1, n + 3, n, n + 3, n + 2);
    }
  }
  const mesh = new T.Mesh(surface(pts, uv, indices), mat);
  mesh.receiveShadow = true;
  return mesh;
}
