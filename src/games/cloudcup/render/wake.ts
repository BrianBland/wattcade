import * as T from 'three';

// Two ion traces follow the actual exhaust ports through steering and jumps.
// Sample by simulation time so their length doesn't depend on frame rate.
export function buildWake(scene: T.Scene, color: T.ColorRepresentation) {
  const count = 12,
    step = 1 / 40;
  const positions = new T.Float32BufferAttribute(new Float32Array(count * 4 * 3), 3);
  positions.setUsage(T.DynamicDrawUsage);
  const colors: number[] = [],
    triangles: number[] = [],
    rgb = new T.Color(color);
  for (let i = 0; i < count; i++) {
    const alpha = (1 - i / (count - 1)) ** 1.7;
    for (let k = 0; k < 4; k++) colors.push(rgb.r, rgb.g, rgb.b, alpha);
    if (i < count - 1)
      for (const base of [i * 4, i * 4 + 2])
        triangles.push(base, base + 1, base + 4, base + 1, base + 5, base + 4);
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', positions);
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  geo.setIndex(triangles);
  const material = new T.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  });
  const mesh = new T.Mesh(geo, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const history = Array.from({ length: count }, () => new T.Vector3());
  const lateral = history.map(() => new T.Vector3());
  const centre = new T.Vector3(),
    axis = new T.Vector3(),
    previous = new T.Vector3(),
    previousAxis = new T.Vector3();
  let previousTime = -1,
    lastSample = 0,
    head = 0;
  return (bike: T.Group, time: number, thrust: number, visible: boolean) => {
    mesh.visible = visible;
    if (!visible) {
      previousTime = -1;
      return;
    }
    centre.set(0, 0.55, 1.25).applyQuaternion(bike.quaternion).add(bike.position);
    axis.set(1, 0, 0).applyQuaternion(bike.quaternion);
    if (previousTime < 0 || time - previousTime > 0.25 || previous.distanceToSquared(centre) > 36) {
      for (let i = 0; i < count; i++) {
        history[i].copy(centre);
        lateral[i].copy(axis);
      }
      lastSample = time;
    } else {
      while (lastSample + step <= time) {
        lastSample += step;
        const k = (lastSample - previousTime) / (time - previousTime);
        head = (head + 1) % count;
        history[head].lerpVectors(previous, centre, k);
        lateral[head].lerpVectors(previousAxis, axis, k);
      }
    }
    const fraction = (time - lastSample) / step;
    for (let i = 0; i < count; i++) {
      const j = (head - i + count + 1) % count,
        j0 = (j + count - 1) % count;
      for (let k = 0; k < 4; k++) {
        const side = (k < 2 ? -1 : 1) * 0.51 + (k % 2 ? 1 : -1) * (0.016 + 0.017 * thrust) * (1 - i / count);
        const a = i === 0 ? centre : history[j],
          b = i === 0 ? axis : lateral[j];
        const f = i === 0 ? 1 : fraction;
        positions.setXYZ(
          i * 4 + k,
          (history[j0].x + lateral[j0].x * side) * (1 - f) + (a.x + b.x * side) * f,
          (history[j0].y + lateral[j0].y * side) * (1 - f) + (a.y + b.y * side) * f,
          (history[j0].z + lateral[j0].z * side) * (1 - f) + (a.z + b.z * side) * f,
        );
      }
    }
    material.opacity = Math.min(0.52, 0.12 + 0.16 * thrust);
    previous.copy(centre);
    previousAxis.copy(axis);
    previousTime = time;
    positions.needsUpdate = true;
  };
}

// Twin streams of air converge on the fairing as the rider settles into a wake.
export function buildDraftFlow(bike: T.Group) {
  const material = new T.MeshBasicMaterial({
    color: '#c1fff4',
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const geometry = new T.BufferGeometry();
  const segments = 8,
    ribbons = 4;
  const positions = new T.Float32BufferAttribute(new Float32Array(ribbons * (segments + 1) * 6), 3);
  positions.setUsage(T.DynamicDrawUsage);
  const triangles = [];
  for (let r = 0; r < ribbons; r++)
    for (let i = 0; i < segments; i++) {
      const a = (r * (segments + 1) + i) * 2;
      triangles.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  geometry.setAttribute('position', positions);
  geometry.setIndex(triangles);
  const mesh = new T.Mesh(geometry, material);
  mesh.frustumCulled = false;
  bike.add(mesh);
  return (time: number, draft: number) => {
    mesh.visible = draft > 0.05;
    if (!mesh.visible) return;
    material.opacity = 0.8 * draft;
    for (let r = 0; r < ribbons; r++) {
      const side = r < 2 ? -1 : 1;
      const travel = (time * 1.2 + (r % 2) * 0.5) % 1;
      for (let i = 0; i <= segments; i++) {
        const u = i / segments,
          t = Math.min(1, Math.max(0, travel * 1.32 - 0.32 + u * 0.32));
        const width = 0.055 * Math.sin(Math.PI * u) * Math.sin(Math.PI * t);
        const x = side * (0.83 + 1.25 * (1 - t) ** 2);
        const y = 0.73 + 0.32 * (1 - t),
          z = -5.4 + 6.7 * t;
        const index = 2 * (r * (segments + 1) + i);
        positions.setXYZ(index, x - width, y, z);
        positions.setXYZ(index + 1, x + width, y, z);
      }
    }
    positions.needsUpdate = true;
  };
}
