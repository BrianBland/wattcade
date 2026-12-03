// Which battlefield the renderer draws: 3D (render3d/world.ts) unless the rider picked 2D (?render=2d, kept in
// localStorage as td.render) or the device has no WebGL2. The HUD, menus and world-space UI are the same either way.
const KEY = 'td.render';

/** the rider's choice ('2d' | '3d'), remembered; a ?render= in the URL sets it */
export function renderPref(): '2d' | '3d' {
  let v: string | null = null;
  try {
    const q = new URLSearchParams(globalThis.location?.search ?? '').get('render');
    if (q === '2d' || q === '3d') { v = q; globalThis.localStorage?.setItem(KEY, q); }
    else v = globalThis.localStorage?.getItem(KEY) ?? null;
  } catch { /* private mode: the default */ }
  return v === '2d' ? '2d' : '3d';
}
export function setRenderPref(v: '2d' | '3d') { try { globalThis.localStorage?.setItem(KEY, v); } catch { /* private mode */ } }
/** draw the 3D battlefield: the rider hasn't picked 2D and the device can */
export function want3d(): boolean {
  if (renderPref() === '2d' || typeof document === 'undefined') return false;
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}
