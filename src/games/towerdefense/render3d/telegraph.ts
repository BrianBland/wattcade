// Boss tells drawn in the world (game-feel item 4), so a rider reads what the boss is about to do from the battlefield
// itself rather than from a 2D mark over it:
//  - Ram Tyrant charge: a streak of chevrons glows down its road ahead of it, pulsing while the charge is announced
//    ('warn') and burning steady, racing forward, while it charges ('on');
//  - sprint window opening (telegraph): a gold ring on the ground closes in on the boss as the window nears;
//  - Exposed: a hot gold glow pulses on the boss's body (it catches the bloom).
// The boss's own name card, HUD bar and objective text still say it in words.
import * as THREE from 'three';
import type { EnemyView, TdSnapshot } from '../sim/types';
import { K } from './env';
import { groundAt } from './terrain';
import type { Track } from './track';
import { streakLook } from './telegraphLook';

const SEG = 48;

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Telegraphs {
  private streak: THREE.Mesh; private streakMat: THREE.MeshBasicMaterial; private pos: Float32Array; private uv: Float32Array;
  private ring: THREE.Mesh; private ringMat: THREE.MeshBasicMaterial;
  private glow: THREE.Sprite; private glowMat: THREE.SpriteMaterial;
  private _p = { x: 0, z: 0, tx: 1, tz: 0 };

  constructor(scene: THREE.Scene) {
    // chevrons pointing along +v (the direction of travel), soft at the edges
    const chev = canvasTex(64, 128, (g) => {
      const gr = g.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.35)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 128);
      g.strokeStyle = '#fff'; g.lineWidth = 12; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const y of [40, 104]) { g.beginPath(); g.moveTo(10, y); g.lineTo(32, y - 26); g.lineTo(54, y); g.stroke(); }
    });
    chev.wrapS = chev.wrapT = THREE.RepeatWrapping;
    this.streakMat = new THREE.MeshBasicMaterial({ map: chev, color: new THREE.Color(3.2, 0.55, 0.3), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array((SEG + 1) * 2 * 3); this.uv = new Float32Array((SEG + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < SEG; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.streak = new THREE.Mesh(geo, this.streakMat); this.streak.frustumCulled = false; this.streak.renderOrder = 2; this.streak.visible = false;

    const soft = canvasTex(64, 64, (g) => {
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    });
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.1, 0.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64).rotateX(-Math.PI / 2), this.ringMat); this.ring.visible = false; this.ring.renderOrder = 2;
    this.glowMat = new THREE.SpriteMaterial({ map: soft, color: new THREE.Color(4, 2.8, 0.9), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
    this.glow = new THREE.Sprite(this.glowMat); this.glow.visible = false; this.glow.renderOrder = 3;
    for (const o of [this.streak, this.ring, this.glow]) { o.matrixAutoUpdate = true; scene.add(o); }
  }

  clear() { this.streak.visible = this.ring.visible = this.glow.visible = false; }

  /** follow the snapshot's boss: `track` gives the road it walks, `centre` its body in the world */
  update(s: TdSnapshot, t: number, track: (e: EnemyView) => Track | null, centre: (e: EnemyView) => THREE.Vector3) {
    const e = s.phase === 'run' ? s.enemies.find((q) => q.kind === 'boss') : undefined;
    if (!e) { this.clear(); return; }
    const charge = s.boss?.id === e.id ? s.boss.charge : null;
    // the charge streak, down the road ahead
    const look = streakLook(e.flying ? null : charge, t), tr = look.alpha > 0 ? track(e) : null;
    this.streak.visible = !!tr;
    if (tr) {
      const q0 = e.progress * tr.length * K + e.radius * K, len = look.len * K, half = Math.max(0.6, e.radius * 0.9) * K, p = this._p;
      for (let i = 0; i <= SEG; i++) {
        const k = i / SEG, q = q0 + len * k; tr.at(q, p);
        const nx = -p.tz, nz = p.tx, w = half * (1 - 0.55 * k), y0 = groundAt(p.x, p.z) + 0.05;
        this.pos.set([p.x + nx * w, y0, p.z + nz * w, p.x - nx * w, y0, p.z - nz * w], i * 6);
        this.uv.set([0, -q / (half * 2), 1, -q / (half * 2)], i * 4);
      }
      const g = this.streak.geometry; (g.attributes.position as THREE.BufferAttribute).needsUpdate = true; (g.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
      this.streakMat.opacity = look.alpha;
      this.streakMat.map!.offset.y = (t * look.speed) % 1;
    }
    // the sprint window closing in, then the Exposed glow on its body
    const c = centre(e), r = (e.radius + 1.5) * K;
    this.ring.visible = e.telegraph && !e.exposed;
    if (this.ring.visible) {
      const k = 1 + 0.6 * ((t * 1.2) % 1);
      this.ring.position.set(c.x, groundAt(c.x, c.z) + 0.06, c.z); this.ring.scale.setScalar(r * (2.2 - k));
      this.ringMat.opacity = 0.35 + 0.4 * (k - 1) / 0.6;
    }
    this.glow.visible = e.exposed;
    if (this.glow.visible) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 2.2);
      this.glow.position.copy(c); this.glow.scale.setScalar(r * (1.6 + 0.35 * pulse)); this.glowMat.opacity = 0.45 + 0.35 * pulse;
    }
  }
}
