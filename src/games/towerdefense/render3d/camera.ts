// The 3D battlefield's camera: a narrow-lens perspective camera aimed by a director that picks what to frame.
//  - overview: the whole field in the 2D layout's field box (the HUD-clear box), as the old fixed camera did
//  - action (default in a run): the turret and the front of the alien column, up to ZOOM× closer and lower
//  - build: the build menu's pad and its range
//  - arrival: a glance at a boss leaving the hive or a new flight of Gliders
//  - last stand: low, behind the turret, looking up the road, while aliens are at the base
//  - free: the rider's own pan / pinch / twist / tilt (touch), easing back to the director after FREE_S
// Yaw stays at the 2D field's orientation (turret left in landscape, at the bottom in portrait) except in the last
// stand and free modes; the D-pad's pad steps are screen directions, so a D-pad press always returns to the overview,
// which restores it. The action view holds key angles (`Shot`s): each frames a stretch of road with its pads, turned to
// fit the screen; the camera glides to the next one as the wave's front moves on, instead of chasing the lead alien.
// Everything eases through two exponential stages (the goal, then the pose), with a fast zoom-out and a slow zoom-in. Pure: no DOM, unit-tested in test/world3d.test.ts.
import * as THREE from 'three';
import type { FieldView } from '../render/fieldView';
import { fieldRect } from '../render/fieldView';
import { FIELD_H, FIELD_W } from '../sim/road';
import { TOWERS } from '../sim/defs';
import type { TdSnapshot } from '../sim/types';

const D2R = Math.PI / 180;
/** vertical field of view across the canvas height */
export const LENS = 30 * D2R;
/** the overview's and the closest action view's elevation */
export const PITCH_FAR = 58 * D2R, PITCH_NEAR = 42 * D2R, PITCH_LAST = 30 * D2R;
/** how much closer than the overview the camera may get */
export const ZOOM = 3;
/** seconds: the overview after a D-pad step, the build view after the menu closes, an arrival glance, the last stand
 * after the road by the base clears, and the rider's own view after the last touch */
export const OVERVIEW_S = 3, BUILD_S = 1.5, ARRIVAL_S = 2.5, ARRIVAL_GAP_S = 10, LAST_S = 4, FREE_S = 8;
/** game units: an alien this close to the turret starts the last stand */
export const LAST_NEAR = 16;
/** game units: the aliens this close behind a road's lead are framed with it; the turret joins once a lead is this close */
export const ACTION_PACK = 22, ACTION_TURRET = 34;

export type Mode = 'overview' | 'action' | 'build' | 'arrival' | 'last' | 'free';
export interface Rect { x: number; y: number; w: number; h: number }
/** where the camera looks (a ground point), how far back it sits, its elevation and its yaw */
export interface Pose { x: number; y: number; z: number; dist: number; pitch: number; yaw: number }
type P3 = { x: number; y: number; z: number };

export const yawOf = (field: FieldView) => (field.turned ? 0 : -Math.PI / 2);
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
  for (let it = 0; it < 12; it++) {
    pose.pitch = pitch(pose.dist);
    let a = Infinity, bx = -Infinity, c = Infinity, d = -Infinity;
    for (const p of pts) { const o = offsetOf(pose, f, p); a = Math.min(a, o.x); bx = Math.max(bx, o.x); c = Math.min(c, o.y); d = Math.max(d, o.y); }
    const s = Math.max((bx - a) / (2 * hw * margin), (d - c) / (2 * hh * margin), 1e-3), cx = (a + bx) / 2, cy = (c + d) / 2;
    const depth = pose.dist, sp = Math.max(0.2, Math.sin(pose.pitch));
    pose.x += r.x * cx * depth / f - gf.x * cy * depth / (f * sp); pose.z += r.z * cx * depth / f - gf.z * cy * depth / (f * sp);
    pose.y = ground(pose.x, pose.z);
    // the last passes only grow, so the points end inside the box
    pose.dist *= it < 8 ? s : Math.max(1, s);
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
  /** a game point (h world units above the ground) in the world */
  at(x: number, y: number, h?: number): THREE.Vector3;
  ground(x: number, z: number): number;
  /** game units: the turret, the build pads, and a road point ~30 units up the road from the turret */
  turret: { x: number; y: number }; pads: Array<{ x: number; y: number }>; ahead: { x: number; y: number };
  /** lane 0's road centre line, from the hive to the turret (game units) */
  road: ReadonlyArray<{ x: number; y: number }>;
}
/** a key angle: the pose that frames lane 0's road from d0 to d1 (game units along it) with the pads beside it */
export interface Shot { d0: number; d1: number; pose: Pose }
/** game units of road one key angle frames, and how far the next one starts along (they overlap) */
export const SHOT_LEN = 46, SHOT_STEP = 23;
/** turns tried for a key angle either side of the field's own orientation (radians, each way) */
const SHOT_TURN = Math.PI / 12, SHOT_TURNS = 4;
/** the rider's own view (touch) */
export interface Manual { pose: Pose; at: number }

const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / Math.max(1e-3, tau));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Director {
  mode: Mode = 'overview';
  /** the eased pose the camera wears, and the goal it eases toward */
  pose: Pose | null = null; goal: Pose | null = null;
  /** the rider's own view while touching (set by the renderer's gestures) */
  manual: Manual | null = null;
  /** seconds the director has run */
  now = 0;
  private pinned = false; private cursor = -1; private overviewUntil = -1; private buildUntil = -1; private buildPad = -1;
  private lastUntil = -1; private arrivalUntil = -1; private arrivalAt = -99; private arrivalIds: number[] = [];
  private seen = new Set<number>(); private bossId = -1; private lastMode: Mode = 'overview';
  private ov: Pose | null = null; private ovKey = '';
  /** the level's key angles (built with the overview), the road's cumulative lengths, and the one in use */
  shots: Shot[] = []; private cum: number[] = []; private shot = -1;

  /** forget everything (a new level or run) */
  reset() { this.pose = this.goal = null; this.manual = null; this.seen.clear(); this.bossId = -1; this.cursor = -1; this.overviewUntil = this.buildUntil = this.lastUntil = this.arrivalUntil = -1; this.ovKey = ''; }
  /** a double tap: hold the overview until the next double tap (or a D-pad step), else back to the action */
  toggleOverview() { this.manual = null; this.pinned = !this.pinned; }
  /** the rider's own view from a gesture */
  setManual(pose: Pose) { this.manual = { pose, at: this.now }; this.pinned = false; }
  /** css px per world unit at the aim point */
  scale(H: number) { return this.pose ? focal(H) / this.pose.dist : 1; }

  /** the field box the views fit into */
  rect(st: Stage): Rect { return fieldRect(st.field); }
  /** the whole field in the field box */
  overview(st: Stage): Pose {
    const R = this.rect(st), key = `${st.W}x${st.H}:${R.x},${R.y},${R.w},${R.h}:${st.field.turned}:${st.turret.x},${st.turret.y}`;
    if (this.ov && key === this.ovKey) return this.ov;
    const pts: P3[] = [];
    for (const [x, y] of [[0, 0], [FIELD_W, 0], [0, FIELD_H], [FIELD_W, FIELD_H]]) pts.push(st.at(x, y, 0));
    for (const p of [...st.pads, st.turret]) pts.push(st.at(p.x, p.y, 0.6));
    this.ov = fit(pts, yawOf(st.field), () => PITCH_FAR, focal(st.H), R.w / 2, R.h / 2, st.ground, 1, 60); this.ovKey = key;
    this.buildShots(st, this.ov); this.shot = -1;
    return this.ov;
  }
  /** key angles along lane 0's road: each frames SHOT_LEN of road and the pads beside it, at the turn that frames it tightest */
  private buildShots(st: Stage, ov: Pose) {
    const road = st.road, cum = this.cum = [0];
    for (let i = 1; i < road.length; i++) cum.push(cum[i - 1] + Math.hypot(road[i].x - road[i - 1].x, road[i].y - road[i - 1].y));
    const total = cum[cum.length - 1], on = (p: { x: number; y: number }) => p.x >= 0 && p.x <= FIELD_W && p.y >= 0 && p.y <= FIELD_H;
    const first = cum[Math.max(0, road.findIndex(on))] ?? 0, base = yawOf(st.field);
    this.shots = [];
    for (let d0 = first; d0 < total - SHOT_STEP * 0.5 || !this.shots.length; d0 += SHOT_STEP) {
      const d1 = Math.min(total, d0 + SHOT_LEN), pts: P3[] = [], near: Array<{ x: number; y: number }> = [];
      road.forEach((p, i) => { if (cum[i] >= d0 && cum[i] <= d1 && on(p)) { pts.push(st.at(p.x, p.y, 0.4)); near.push(p); } });
      for (const p of st.pads) if (near.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 11)) pts.push(st.at(p.x, p.y, 0.8));
      if (d1 >= total - 4) pts.push(st.at(st.turret.x, st.turret.y, 0.8));
      if (!pts.length) continue;
      let best: Pose | null = null, score = Infinity;
      for (let k = -SHOT_TURNS; k <= SHOT_TURNS; k++) {
        const p = this.fitIn(st, pts, ov, 0.88, undefined, base + k * SHOT_TURN), sc = p.dist * (1 + 0.12 * Math.abs(k) / SHOT_TURNS);
        if (sc < score) { score = sc; best = p; }
      }
      this.shots.push({ d0, d1, pose: best! });
      if (d1 >= total) break;
    }
  }
  /** how far along lane 0's road a game point is (its nearest road sample) */
  roadD(x: number, y: number): number {
    const road = (this.stageRoad ?? []); let bd = Infinity, d = 0;
    for (let i = 0; i < road.length; i++) { const q = Math.hypot(road[i].x - x, road[i].y - y); if (q < bd) { bd = q; d = this.cum[i] ?? 0; } }
    return d;
  }
  private stageRoad: Stage['road'] | null = null;
  /** elevation for a distance: lower as the camera closes in */
  pitchFor(dist: number, ov: number) {
    const near = ov / ZOOM, k = Math.max(0, Math.min(1, Math.log(dist / near) / Math.log(ov / near)));
    return PITCH_NEAR + (PITCH_FAR - PITCH_NEAR) * k;
  }

  /** advance by dt seconds of the snapshot and return the pose to wear */
  update(s: TdSnapshot, st: Stage, dt: number): Pose {
    this.now += dt;
    const ov = this.overview(st), goal = this.choose(s, st, ov);
    // first stage: the goal glides toward what this frame wants (so a target that steps never jolts the view)
    if (!this.goal || this.mode === 'free') this.goal = { ...goal };
    else {
      const g = this.goal, k = ease(dt, 0.45);
      g.x += (goal.x - g.x) * k; g.y += (goal.y - g.y) * k; g.z += (goal.z - g.z) * k; g.pitch += (goal.pitch - g.pitch) * k; g.yaw += wrap(goal.yaw - g.yaw) * k;
      g.dist = Math.exp(Math.log(g.dist) + (Math.log(goal.dist) - Math.log(g.dist)) * (goal.dist > g.dist ? ease(dt, 0.15) : k));
    }
    this.lastMode = this.mode;
    const G = this.goal;
    if (!this.pose || dt <= 0 && !this.pose) this.pose = { ...G };
    const p = this.pose, free = this.mode === 'free';
    if (free) Object.assign(p, G);
    else {
      const kp = ease(dt, 0.6), kd = ease(dt, G.dist > p.dist ? 0.35 : 1.4), ka = ease(dt, 0.8), ky = ease(dt, 0.9);
      p.x += (G.x - p.x) * kp; p.z += (G.z - p.z) * kp; p.y += (G.y - p.y) * kp;
      p.dist = Math.exp(Math.log(p.dist) + (Math.log(G.dist) - Math.log(p.dist)) * kd);
      p.pitch += (G.pitch - p.pitch) * ka; p.yaw += wrap(G.yaw - p.yaw) * ky;
    }
    return p;
  }

  private choose(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    const now = this.now, run = s.phase === 'run' && !s.loading; this.stageRoad = st.road;
    // D-pad: the pad cursor stepped (not the first pick after a menu)
    if (s.padCursor >= 0 && this.cursor >= 0 && s.padCursor !== this.cursor) { this.overviewUntil = now + OVERVIEW_S; this.manual = null; this.pinned = false; }
    this.cursor = s.padCursor;
    if (s.workshop) { this.buildPad = s.workshop.pad; this.buildUntil = now + BUILD_S; this.overviewUntil = -1; }
    this.watchArrivals(s, now);
    const tur = st.turret;
    let near = false;
    for (const e of s.enemies) if (Math.hypot(e.x - tur.x, e.y - tur.y) < (s.baseHp < s.baseMaxHp * 0.25 ? LAST_NEAR * 2 : LAST_NEAR)) { near = true; break; }
    if (near) this.lastUntil = now + LAST_S;
    if (this.manual && now - this.manual.at < FREE_S && run) { this.mode = 'free'; return this.manual.pose; }
    this.manual = null;
    if (!run) { this.mode = 'overview'; return ov; }
    if (s.workshop || now < this.buildUntil) { this.mode = 'build'; return this.buildView(s, st, ov); }
    if (now < this.overviewUntil || this.pinned) { this.mode = 'overview'; return ov; }
    if (now < this.lastUntil) { this.mode = 'last'; return this.lastView(s, st, ov); }
    if (now < this.arrivalUntil) { const v = this.arrivalView(s, st, ov); if (v) { this.mode = 'arrival'; return v; } }
    const v = this.actionView(s, st, ov);
    this.mode = v === ov ? 'overview' : 'action';
    return v;
  }

  private watchArrivals(s: TdSnapshot, now: number) {
    const fresh: number[] = [];
    for (const e of s.enemies) if (!this.seen.has(e.id)) { this.seen.add(e.id); if (e.flying) fresh.push(e.id); }
    const boss = s.enemies.find((e) => e.kind === 'boss');
    if (boss && boss.id !== this.bossId) { this.bossId = boss.id; this.arrivalIds = [boss.id]; this.arrivalUntil = now + ARRIVAL_S; this.arrivalAt = now; return; }
    if (fresh.length && now - this.arrivalAt > ARRIVAL_GAP_S && !s.workshop) { this.arrivalIds = fresh; this.arrivalUntil = now + ARRIVAL_S; this.arrivalAt = now; }
    else if (fresh.length && now < this.arrivalUntil) this.arrivalIds.push(...fresh);
  }

  private fitIn(st: Stage, pts: P3[], ov: Pose, margin: number, pitch?: number, yaw = yawOf(st.field)): Pose {
    const R = this.rect(st), near = ov.dist / ZOOM;
    const p = fit(pts, yaw, (d) => pitch ?? this.pitchFor(Math.max(near, Math.min(ov.dist, d)), ov.dist), focal(st.H), R.w / 2, R.h / 2, st.ground, margin, ov.dist * 0.5);
    if (p.dist < near) { p.dist = near; p.pitch = pitch ?? this.pitchFor(near, ov.dist); }
    return p;
  }

  actionView(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    // the wave's front: the walker furthest along the road (any lane, measured on lane 0) holds a key angle; the
    // angle changes only once the front nears its far end (or falls behind its start)
    let front = -1, flyers: P3[] = [];
    for (const e of s.enemies) {
      if (e.flying) { flyers.push(st.at(e.x, e.y, 1.5)); continue; }
      front = Math.max(front, this.roadD(e.x, e.y));
    }
    if (front < 0) {
      if (!flyers.length) { this.shot = -1; return ov; }
      const v = this.fitIn(st, [...flyers, st.at(st.turret.x, st.turret.y, 0.8)], ov, 0.85);
      return v.dist >= ov.dist * 0.85 ? ov : v;
    }
    const shots = this.shots; if (!shots.length) return ov;
    const cur = shots[this.shot];
    if (!cur || front > cur.d1 - 6 || front < cur.d0 + 2) {
      // the angle whose stretch has the front about three quarters along it (the pack behind it in view)
      let bi = 0, bd = Infinity;
      shots.forEach((sh, i) => { const want = sh.d0 + (sh.d1 - sh.d0) * 0.72, q = Math.abs(front - want); if (front <= sh.d1 - 3 && q < bd) { bd = q; bi = i; } });
      if (bd === Infinity) bi = shots.length - 1;
      this.shot = bi;
    }
    const v = shots[this.shot].pose;
    return v.dist >= ov.dist * 0.85 ? ov : v;
  }
  buildView(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    const pad = this.buildPad >= 0 && this.buildPad < st.pads.length ? st.pads[this.buildPad] : st.turret;
    const tw = s.towers.find((t) => t.pad === this.buildPad), r = tw ? (TOWERS[tw.kind as keyof typeof TOWERS]?.range ?? 24) : 22;
    const pts: P3[] = [st.at(pad.x, pad.y, 1)];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push(st.at(pad.x + Math.cos(a) * r, pad.y + Math.sin(a) * r, 0)); }
    const v = this.fitIn(st, pts, ov, 0.9);
    return v.dist >= ov.dist * 0.9 ? ov : v;
  }
  lastView(s: TdSnapshot, st: Stage, ov: Pose): Pose {
    const tur = st.turret, ah = st.ahead, T = st.at(tur.x, tur.y), A = st.at(ah.x, ah.y);
    // behind the turret, facing up the road: the camera's back vector points from the road toward the turret
    const yaw = Math.atan2(T.x - A.x, T.z - A.z);
    const pts: P3[] = [st.at(tur.x, tur.y, 1), st.at(ah.x, ah.y, 0.5)];
    for (const e of s.enemies) if (Math.hypot(e.x - tur.x, e.y - tur.y) < 40) pts.push(st.at(e.x, e.y, 0.6));
    return this.fitIn(st, pts, ov, 0.9, PITCH_LAST, yaw);
  }
  arrivalView(s: TdSnapshot, st: Stage, ov: Pose): Pose | null {
    const pts: P3[] = [];
    for (const e of s.enemies) if (this.arrivalIds.includes(e.id)) pts.push(st.at(e.x, e.y, e.flying ? 1.5 : 1.2));
    if (!pts.length) return null;
    pts.push(st.at(st.turret.x, st.turret.y, 0.8));
    const v = this.fitIn(st, pts, ov, 0.85);
    return v.dist >= ov.dist * 0.85 ? ov : v;
  }
}
