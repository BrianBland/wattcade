// The 3D battlefield's camera, framed on the 2D layout's field box (render/layout.ts): the same orientation as the
// 2D field (landscape: turret left, hive right; portrait: hive at the top, turret at the bottom), tilted 55° and
// scaled so the field's footprint fills that box. The box already keeps clear of the shell HUD (insets), so the
// field's pads, road and turret project inside it. Pure (no renderer): unit-tested in test/world3d.test.ts.
import * as THREE from 'three';
import { FIELD_H, FIELD_W } from '../sim/road';
import { fieldRect, type FieldView } from '../render/fieldView';
import { K } from './env';

/** the camera's elevation above the ground */
export const ELEV = THREE.MathUtils.degToRad(55);

/** frame `cam` (orthographic) on the field box for a W × H css-px canvas; returns css px per world unit */
export function frameField(cam: THREE.OrthographicCamera, W: number, H: number, field: FieldView): number {
  const R = fieldRect(field), across = (field.turned ? FIELD_H : FIELD_W) * K, deep = (field.turned ? FIELD_W : FIELD_H) * K * Math.sin(ELEV);
  const S = Math.min(R.w / across, R.h / deep), cx = R.x + R.w / 2, cy = R.y + R.h / 2;
  // an off-centre frustum puts the field's centre (the world origin) at the box's centre
  cam.left = -cx / S; cam.right = (W - cx) / S; cam.top = cy / S; cam.bottom = -(H - cy) / S;
  const yaw = field.turned ? 0 : -Math.PI / 2;
  cam.position.set(Math.sin(yaw) * Math.cos(ELEV), Math.sin(ELEV), Math.cos(yaw) * Math.cos(ELEV)).multiplyScalar(60);
  cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  return S;
}
/** a world point on screen (css px) */
export function toScreen3(cam: THREE.Camera, W: number, H: number, p: THREE.Vector3): { x: number; y: number } {
  const q = p.clone().project(cam); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H };
}
