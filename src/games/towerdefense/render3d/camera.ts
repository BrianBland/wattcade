// The 3D battlefield's camera: a narrow-lens perspective camera aimed by a director that picks what to frame.
//  - view (the default): the whole map tilted, turned a little so the road comes toward the turret (the turret near
//    the lower left, the hive far off at the upper right), sized to fill the HUD-clear play box
//  - build: the build menu's pad and its range
//  - intro: a short close look at each kind of alien the first time it shows in a level, and at every boss
//  - free: the rider's own pan / pinch / twist / tilt (touch), easing back to the view after FREE_S (or Recenter)
// The map always lies turret-left, hive-right (as the 2D landscape field), whatever the screen's shape, so the renderer
// tells the sim to step pads that way. Everything eases through two exponential stages (the goal, then the pose), with
// a fast zoom-out and a slow zoom-in. Pure: no DOM, unit-tested in test/world3d.test.ts.
import * as THREE from 'three';
import type { FieldView } from '../render/fieldView';
import { fieldRect } from '../render/fieldView';
import { FIELD_H, FIELD_W } from '../sim/road';
import { TOWERS } from '../sim/defs';
import type { TdSnapshot } from '../sim/types';

const D2R = Math.PI / 180;
/** vertical field of view across the canvas height (32° telephoto diorama keeps far-side enemies and towers large) */
export let LENS = 32 * D2R;
/** the view's elevation (up to 12° steeper on a tall play box), and the closest intro's */
export let PITCH_VIEW = 33 * D2R, PITCH_NEAR = 25 * D2R;
/** try another lens and view elevation (degrees; dev: `?lens=&pitch=` on the game page) */
export function setLook(lensDeg?: number, pitchDeg?: number) {
  if (lensDeg) LENS = lensDeg * D2R;
  if (pitchDeg) { PITCH_VIEW = pitchDeg * D2R; PITCH_NEAR = (pitchDeg - 8) * D2R; }
}
/** the view's turn off the plain side-on map (radians; tried around this, see Director.view) */
export const TURN = 20 * D2R;
/** how much closer than the view an intro may get */
export const ZOOM = 3;
/** seconds: the build view after the menu closes, an intro, the least time between intros, the rider's own view */
export const BUILD_S = 1.5, INTRO_S = 3, INTRO_GAP_S = 6, FREE_S = 8;

export type Mode = 'view' | 'build' | 'intro' | 'free';
export interface Rect { x: number; y: number; w: number; h: number }
/** where the camera looks (a ground point), how far back it sits, its elevation and its yaw */
export interface Pose { x: number; y: number; z: number; dist: number; pitch: number; yaw: number }
type P3 = { x: number; y: number; z: number };

/** focal length in css px */
export const focal = (H: number) => H / 2 / Math.tan(LENS / 2);

/** the camera's axes for a yaw and pitch: back (toward the camera), right, up */
function axes(yaw: number, pitch: number) {
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const b = { x: sy * cp, y: sp, z: cy * cp }, r = { x: cy, y: 0, z: -sy };
  const u = { x: b.y * r.z - b.z * r.y, y: b.z * r.x - b.x * r.z, z: b.x * r.y - b.y * r.x };
  return { b, r, u };
}
/** a world point's offset (css px) from the view's principal point (the field box's centre), and its depth */
export function offsetOf(pose: Pose, f: number, p: P3) {
  const { b, r, u } = axes(pose.yaw, pose.pitch), dx = p.x - pose.x, dy = p.y - pose.y, dz = p.z - pose.z;
  const depth = Math.max(0.05, pose.dist - (dx * b.x + dy * b.y + dz * b.z));
  return { x: f * (dx * r.x + dy * r.y + dz * r.z) / depth, y: -f * (dx * u.x + dy * u.y + dz * u.z) / depth, depth };
}

/**
 * The pose that fits `pts` into a box of half-size hw × hh (css px, `margin` of it used) around the principal point,
 * at this yaw and with pitch(dist). `ground(x, z)` keeps the aim point on the terrain.
 */
export function fit(pts: P3[], yaw: number, pitch: (dist: number) => number, f: number, hw: number, hh: number, ground: (x: number, z: number) => number, margin = 1, dist0 = 40): Pose {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const pose: Pose = { x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, dist: dist0, pitch: pitch(dist0), yaw };
  pose.y = ground(pose.x, pose.z);
  const { r } = axes(yaw, 0), gf = { x: -Math.sin(yaw), z: -Math.cos(yaw) };
  // a point closer than the near plane (applyPose: dist × 0.2) or behind the camera has no sensible offset: back off
  const tooNear = () => { const { b } = axes(yaw, pose.pitch); return pts.some((p) => pose.dist - ((p.x - pose.x) * b.x + (p.y - pose.y) * b.y + (p.z - pose.z) * b.z) < pose.dist * 0.25); };
  for (let it = 0; it < 40; it++) {
    pose.pitch = pitch(pose.dist);
    if (tooNear()) { pose.dist *= 1.3; continue; }
    let a = Infinity, bx = -Infinity, c = Infinity, d = -Infinity;
    for (const p of pts) { const o = offsetOf(pose, f, p); a = Math.min(a, o.x); bx = Math.max(bx, o.x); c = Math.min(c, o.y); d = Math.max(d, o.y); }
    const s = Math.max((bx - a) / (2 * hw * margin), (d - c) / (2 * hh * margin), 1e-3), cx = (a + bx) / 2, cy = (c + d) / 2;
    // centre by half the linear estimate, at most a quarter of the distance a pass: the full step overshoots under
    // strong perspective and on uneven ground (the aim point rides the terrain), and swings ever wider (an intro once
    // aimed hundreds of units off the map)
    const depth = pose.dist, sp = Math.max(0.2, Math.sin(pose.pitch));
    let mx = r.x * cx * depth / f - gf.x * cy * depth / (f * sp), mz = r.z * cx * depth / f - gf.z * cy * depth / (f * sp);
    const m = Math.hypot(mx, mz), cap = depth * 0.25, k = 0.5 * (m * 0.5 > cap ? cap / (m * 0.5) : 1);
    mx *= k; mz *= k;
    pose.x += mx; pose.z += mz;
    pose.y = ground(pose.x, pose.z);
    // the last passes only grow, so the points end inside the box
    pose.dist *= it < 30 ? Math.max(0.75, Math.min(1.5, Math.pow(s, 0.7))) : Math.max(1, s);
  }
  // then back off until every point is inside its own side of the box (the centring can stop short under strong perspective)
  for (let it = 0; it < 40; it++) {
    pose.pitch = pitch(pose.dist);
    let o = tooNear() ? 1.25 : 0;
    for (const p of pts) { const q = offsetOf(pose, f, p); o = Math.max(o, Math.abs(q.x) / (hw * margin), Math.abs(q.y) / (hh * margin)); }
    if (o <= 1.0005) break;
    pose.dist *= Math.min(1.25, o);
  }
  pose.pitch = pitch(pose.dist);
  return pose;
}

/** aim a perspective camera at a pose, its principal point at the field box's centre */
export function applyPose(cam: THREE.PerspectiveCamera, pose: Pose, W: number, H: number, R: Rect) {
  const f = focal(H), cx = R.x + R.w / 2, cy = R.y + R.h / 2;
  const FW = 2 * Math.max(cx, W - cx), FH = 2 * Math.max(cy, H - cy);
  cam.fov = 2 * Math.atan(FH / 2 / f) / D2R; cam.aspect = FW / FH;
  cam.setViewOffset(FW, FH, FW / 2 - cx, FH / 2 - cy, W, H);
  const { b } = axes(pose.yaw, pose.pitch);
  cam.position.set(pose.x + b.x * pose.dist, pose.y + b.y * pose.dist, pose.z + b.z * pose.dist);
  cam.near = Math.max(0.3, pose.dist * 0.2); cam.far = pose.dist + 90;
  cam.up.set(0, 1, 0); cam.lookAt(pose.x, pose.y, pose.z); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
}
/** a world point on screen (css px) */
export function toScreen3(cam: THREE.Camera, W: number, H: number, p: THREE.Vector3): { x: number; y: number } {
  const q = p.clone().project(cam); return { x: (q.x + 1) / 2 * W, y: (1 - q.y) / 2 * H };
}

/** what the director needs from the level (world coordinates) */
export interface Stage {
  field: FieldView; W: number; H: number;
  /** the HUD-clear play box (css px) the view fills; the 2D field box when absent */
  box?: Rect;
  /** a game point (h world units above the ground) in the world */
  at(x: number, y: number, h?: number): THREE.Vector3;
  ground(x: number, z: number): number;
  /** game units: the turret and the build pads */
  turret: { x: number; y: number }; pads: Array<{ x: number; y: number }>;
  /** lane 0's road centre line, from the hive to the turret (game units) */
  road: ReadonlyArray<{ x: number; y: number }>;
}
/** the rider's own view (touch) */
export interface Manual { pose: Pose; at: number }

const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / Math.max(1e-3, tau));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const onField = (p: { x: number; y: number }) => p.x >= 0 && p.x <= FIELD_W && p.y >= 0 && p.y <= FIELD_H;
/** what an alien is introduced as: its kind, or itself for a boss (each boss gets its own) */
const introKey = (e: { id: number; kind: string }) => (e.kind === 'boss' ? `boss:${e.id}` : e.kind);

export class Director {
  mode: Mode = 'view';
  /** the eased pose the camera wears, and the goal it eases toward */
  pose: Pose | null = null; goal: Pose | null = null;
  /** the rider's own view while touching (set by the renderer's gestures) */
  manual: Manual | null = null;
  /** seconds the director has run */
  now = 0;
  private cursor = -1; private buildUntil = -1; private buildPad = -1;
  private introUntil = -1; private introAt = -99; private introIds: number[] = [];
  /** the kinds (and bosses) already introduced this level */
  private introduced = new Set<string>();
  /** dev: `?intros=0` on the game page keeps the view (screenshots) */
  intros = true;
  private ov: Pose | null = null; private ovKey = '';

  /** forget everything (a new level or run) */
  reset() { this.pose = this.goal = null; this.manual = null; this.introduced.clear(); this.introIds = []; this.cursor = -1; this.buildUntil = this.introUntil = -1; this.introAt = -99; this.ovKey = ''; }
  /** the alien the camera is introducing now (one of its kind on the field), else null */
  introduces(s: TdSnapshot): TdSnapshot['enemies'][number] | null {
    if (this.mode !== 'intro') return null;
    return s.enemies.find((e) => this.introIds.includes(e.id)) ?? null;
  }
  /** back to the view (Recenter, a double tap) */
  recenter() { this.manual = null; }
  /** the rider's own view from a gesture */
  setManual(pose: Pose) { this.manual = { pose, at: this.now }; }
  /** css px per world unit at the aim point */
  scale(H: number) { return this.pose ? focal(H) / this.pose.dist : 1; }

  /** the box the views fit into */
  rect(st: Stage): Rect { return st.box ?? fieldRect(st.field); }
  /**
   * The default view: the road (from where it enters the map), the pads and the turret, tilted to PITCH_VIEW and turned
   * so the hive end lies further off than the turret. The turn that fills the box best near TURN wins.
   */
  view(st: Stage): Pose {
    const R = this.rect(st), key = `${st.W}x${st.H}:${R.x},${R.y},${R.w},${R.h}:${st.turret.x},${st.turret.y}:${st.road.length}`;
    if (this.ov && key === this.ovKey) return this.ov;
    const pts: P3[] = [];
    // include the hive cave entrance (y >= -6) so the spawn mouth stays framed inside the HUD-clear play box
    for (const p of st.road) if (p.x >= 0 && p.x <= FIELD_W && p.y >= -6 && p.y <= FIELD_H) pts.push(st.at(p.x, p.y, 0), st.at(p.x, p.y, 0.7));
    for (const p of st.pads) pts.push(st.at(p.x, p.y, 0), st.at(p.x, p.y, 1.1));
    // the turret's whole deck (drawn larger than its sim radius, world.ts TURRET_S)
    for (const [dx, dy] of [[0, 0], [9, 0], [-9, 0], [0, 9], [0, -9]]) pts.push(st.at(st.turret.x + dx, st.turret.y + dy, 0), st.at(st.turret.x + dx, st.turret.y + dy, 1.2));
    const hive = st.road.find(onField) ?? { x: FIELD_W / 2, y: 0 }, H3 = st.at(hive.x, hive.y), T3 = st.at(st.turret.x, st.turret.y);
    const f = focal(st.H);
    let best: Pose | null = null, score = Infinity;
    // a wide box takes the plain turn; a squarer or taller one (a phone held upright) fills better turned further and
    // looking more steeply down
    for (const pitch of [0, 6, 12].map((d) => PITCH_VIEW + d * D2R)) for (const turn of [12, 16, 20, 24, 28, 32, 36, 40].map((d) => d * D2R)) for (const sign of [1, -1]) {
      const p = fit(pts, sign * turn, () => pitch, f, R.w / 2, R.h / 2, st.ground, 0.97, 60);
      // the hive end must lie further off than the turret (the road comes toward you)
      if (offsetOf(p, f, H3).depth <= offsetOf(p, f, T3).depth) continue;
      const sc = p.dist * (1 + 0.012 * Math.abs(turn - TURN) / D2R + 0.005 * (pitch - PITCH_VIEW) / D2R);
      if (sc < score) { score = sc; best = p; }
    }
    this.ov = best ?? fit(pts, 0, () => PITCH_VIEW, f, R.w / 2, R.h / 2, st.ground, 0.97, 60); this.ovKey = key;
    return this.ov;
  }
  /** elevation for a distance: lower as the camera closes in */
  pitchFor(dist: number, ov: number) {
    const near = ov / ZOOM, k = Math.max(0, Math.min(1, Math.log(dist / near) / Math.log(ov / near)));
    return PITCH_NEAR + (PITCH_VIEW - PITCH_NEAR) * k;
  }

  /** advance by dt seconds of the snapshot and return the pose to wear */
  update(s: TdSnapshot, st: Stage, dt: number): Pose {
    this.now += dt;
    const ov = this.view(st), goal = this.choose(s, st, ov);
    // first stage: the goal glides toward what this frame wants (so a target that steps never jolts the view)
    if (!this.goal || this.mode === 'free') this.goal = { ...goal };
    else {
      const g = this.goal, k = ease(dt, 0.45);
      g.x += (goal.x - g.x) * k; g.y += (goal.y - g.y) * k; g.z += (goal.z - g.z) * k; g.pitch += (goal.pitch - g.pitch) * k; g.yaw += wrap(goal.yaw - g.yaw) * k;
      g.dist = Math.exp(Math.log(g.dist) + (Math.log(goal.dist) - Math.log(g.dist)) * (goal.dist > g.dist ? ease(dt, 0.15) : k));
    }
    const G = this.goal;
    if (!this.pose) this.pose = { ...G };
    const p = this.pose;
    if (this.mode === 'free') Object.assign(p, G);
    else {
      const kp = ease(dt, 0.6), kd = ease(dt, G.dist > p.dist ? 0.35 : 1.4), ka = ease(dt, 0.8), ky = ease(dt, 0.9);
      p.x += (G.x - p.x) * kp; p.z += (G.z - p.z) * kp; p.y += (G.y - p.y) * kp;
      p.dist = Math.exp(Math.log(p.dist) + (Math.log(G.dist) - Math.log(p.dist)) * kd);
      p.pitch += (G.pitch - p.pitch) * ka; p.yaw += wrap(G.yaw - p.yaw) * ky;
    }
    return p;
  }

  private choose(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    const now = this.now, run = s.phase === 'run' && !s.loading;
    // D-pad: the pad cursor stepped (not the first pick after a menu): back to the view, so the steps read on screen
    if (s.padCursor >= 0 && this.cursor >= 0 && s.padCursor !== this.cursor) { this.manual = null; this.introUntil = -1; }
    this.cursor = s.padCursor;
    if (s.workshop) { this.buildPad = s.workshop.pad; this.buildUntil = now + BUILD_S; this.introUntil = -1; }
    if (run && this.intros) this.watchIntros(s, now);
    if (this.manual && now - this.manual.at < FREE_S && run) { this.mode = 'free'; return this.manual.pose; }
    this.manual = null;
    if (!run) { this.mode = 'view'; return ov; }
    if (s.workshop || now < this.buildUntil) { this.mode = 'build'; return this.buildView(s, st, ov); }
    if (now < this.introUntil) { const v = this.introView(s, st, ov); if (v) { this.mode = 'intro'; return v; } }
    this.mode = 'view';
    return ov;
  }

  /** start an intro for aliens of a kind not seen yet this level (a boss always), at most one per INTRO_GAP_S */
  private watchIntros(s: TdSnapshot, now: number) {
    if (s.workshop) return;
    // a new boss cuts in at once; other kinds wait for the last intro and a gap after it
    const boss = s.enemies.find((e) => e.kind === 'boss' && !this.introduced.has(introKey(e)));
    if (!boss && (now < this.introUntil || now - this.introAt < INTRO_GAP_S)) return;
    const kind = boss ? introKey(boss) : s.enemies.map(introKey).find((k) => !this.introduced.has(k));
    if (!kind) return;
    this.introduced.add(kind);
    this.introIds = s.enemies.filter((e) => introKey(e) === kind).map((e) => e.id);
    this.introUntil = now + INTRO_S; this.introAt = now;
  }

  private fitIn(st: Stage, pts: P3[], ov: Pose, margin: number): Pose {
    const R = this.rect(st), near = ov.dist / ZOOM;
    const p = fit(pts, ov.yaw, (d) => this.pitchFor(Math.max(near, Math.min(ov.dist, d)), ov.dist), focal(st.H), R.w / 2, R.h / 2, st.ground, margin, ov.dist * 0.5);
    if (p.dist < near) { p.dist = near; p.pitch = this.pitchFor(near, ov.dist); }
    return p;
  }
  buildView(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    const pad = this.buildPad >= 0 && this.buildPad < st.pads.length ? st.pads[this.buildPad] : st.turret;
    const tw = s.towers.find((t) => t.pad === this.buildPad), r = tw ? (TOWERS[tw.kind as keyof typeof TOWERS]?.range ?? 24) : 22;
    const pts: P3[] = [st.at(pad.x, pad.y, 1)];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push(st.at(pad.x + Math.cos(a) * r, pad.y + Math.sin(a) * r, 0)); }
    const v = this.fitIn(st, pts, ov, 0.9);
    return v.dist >= ov.dist * 0.9 ? ov : v;
  }
  /** close on the aliens being introduced (the first few of the kind on the field), as near as ZOOM allows */
  introView(s: TdSnapshot, st: Stage, ov: Pose): Pose | null {
    const pts: P3[] = [];
    for (const e of s.enemies) if (this.introIds.includes(e.id) && pts.length < 12) {
      const h = e.flying ? 1.5 : 0.8, r = e.kind === 'boss' ? 9 : 6;
      for (const [dx, dy] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) pts.push(st.at(e.x + dx, e.y + dy, h));
    }
    if (!pts.length) return null;
    return this.fitIn(st, pts, ov, 0.8);
  }
}
