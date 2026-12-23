// Pure visual gameplay juice engine for Purgatour:
// - Quadratic camera trauma screen shake (comfort-capped for indoor cycling)
// - Elemental impact sparks, kill bursts, and victory confetti particles
// - Pure-visual enemy knockback recoil on damage
// - Screen-edge vignette flashes (hurt, Ward parry, Second Wind, Fired Up)
// - Active HUD buff pills (Fired Up, In Rhythm, Ward, Rally)
import { ELEMENT_COLORS } from '../sim/loot';
import type { DungeonSnapshot } from '../sim/types';

export interface JuiceParticle {
  x: number; y: number;   // world tile coords (or screen 0..1 when screen=true)
  vx: number; vy: number;
  life: number; maxLife: number;
  color: string;
  size: number;
  screen?: boolean;
}

export interface BuffPill {
  id: string;
  label: string;
  color: string;
  fill?: number; // 0..1 optional progress bar
}

export interface EdgeFlash {
  color: string;
  alpha: number;
}

const MAX_PARTICLES = 96;
const CONFETTI = ['#ffd84a', '#7fe7ff', '#ff7a9e', '#7dff9a', '#c77dff', '#ffffff'];
/** A vanished enemy pops only if we saw it take damage this recently (seconds). */
export const KILL_POP_WINDOW_S = 0.3;
/** Reduced motion keeps edge flashes as a quiet cue instead of a full pop. */
export const REDUCED_FLASH = 0.45;
interface EnemyTrack { hp: number; x: number; y: number; r: number; hitT: number; boss: boolean; gen: number; rdx: number; rdy: number; rlife: number }
const MAX_SHAKE_PX = 5.5; // crisp pixel punch without inducing bike-trainer motion sickness

/** Pure deterministic hash in [0, 1) for visual particle spray (never touches sim RNG). */
const vhash = (n: number): number => {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

/** Extract compact active HUD buff & diegetic status pills from a snapshot. Pure. */
export function activeBuffs(s: DungeonSnapshot): BuffPill[] {
  const out: BuffPill[] = [];
  for (const st of s.statuses ?? []) {
    out.push({
      id: `st_${st.kind}`,
      label: `${st.label} +${st.gradeAdd.toFixed(1).replace(/\.0$/, '')}%`,
      color: st.color,
      fill: Math.min(1, st.leftS / Math.max(0.5, st.totalS)),
    });
  }
  if (s.terrain?.bogged) {
    out.push({ id: 'bogged', label: 'DIG IN!', color: '#ff6e5a' });
  }
  if (s.player.firedUpLeft && s.player.firedUpLeft > 0) {
    out.push({ id: 'fired', label: `FIRED UP ${Math.ceil(s.player.firedUpLeft)}s`, color: '#ff8c2a', fill: Math.min(1, s.player.firedUpLeft / 60) });
  }
  if (s.player.bulletTime) {
    out.push({ id: 'bulletTime', label: 'PHOTO FINISH', color: '#ffd84a' });
  }
  if (s.player.mountainKing) {
    out.push({ id: 'mtnKing', label: 'MTN KING', color: '#ff66a8' });
  }
  if (s.player.warded) {
    out.push({ id: 'ward', label: 'WARD', color: '#7fe7ff' });
  }
  if (s.player.rallied) {
    out.push({ id: 'rally', label: 'RALLY', color: '#ffd84a' });
  }
  return out;
}

/** Hero opacity while invulnerable: a 6 Hz blink, or a steady ghost under reduced motion (no flicker). */
export function invulnAlpha(t: number, reduced: boolean): number {
  return reduced ? 0.6 : Math.floor(t * 12) % 2 ? 0.45 : 1;
}

export class JuiceEngine {
  trauma = 0;
  shakeX = 0;
  shakeY = 0;
  particles: JuiceParticle[] = [];
  edgeFlash: EdgeFlash | null = null;
  /** Reduced motion: no recoil shove, softer edge flashes (the renderer already drops the camera shake). */
  reduced = false;
  // One reused record per live enemy (hp, last position, recoil), swept by generation: nothing allocated per frame.
  private seen = new Map<number, EnemyTrack>();
  private gen = 0;
  private prevFloor = -1;
  private free: JuiceParticle[] = [];
  private oldest = 0;
  private readonly rec = { dx: 0, dy: 0 };
  private seenCue = -1;
  private prevBossCycle = '';
  private prevBossPhase = 0;
  private prevHurt = 99;
  private prevSwFlash = 0;
  private prevPhase = '';
  private seed = 1;

  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  private flash(color: string, alpha: number): void {
    const a = Math.min(0.6, alpha) * (this.reduced ? REDUCED_FLASH : 1);
    if (!this.edgeFlash || a >= this.edgeFlash.alpha) this.edgeFlash = { color, alpha: a };
  }

  /** A particle slot: recycled when one is free, the oldest live one overwritten at the cap. */
  private slot(): JuiceParticle {
    if (this.particles.length >= MAX_PARTICLES) { this.oldest = (this.oldest + 1) % MAX_PARTICLES; return this.particles[this.oldest]; }
    const p = this.free.pop() ?? { x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0, color: '', size: 0, screen: false };
    this.particles.push(p);
    return p;
  }

  private spawnBurst(x: number, y: number, color: string, count: number, speed: number, size = 2, life = 0.32): void {
    for (let i = 0; i < count; i++) {
      const s = this.seed++;
      const a = vhash(s * 3 + 1) * Math.PI * 2;
      const sp = speed * (0.45 + vhash(s * 3 + 2) * 0.85);
      const lf = life * (0.65 + vhash(s * 3 + 3) * 0.65);
      const p = this.slot();
      p.x = x; p.y = y; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.life = p.maxLife = lf; p.color = color; p.size = size; p.screen = false;
    }
  }

  /** Kill pop: an even ring of pale shards flies out from where the enemy stood, over a few element sparks. */
  private spawnPop(x: number, y: number, r: number, color: string): void {
    const n = r > 0.55 ? 10 : 7, sp = 5.2 + r * 3;
    const a0 = vhash(this.seed++) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * Math.PI * 2, p = this.slot();
      p.x = x + Math.cos(a) * r * 0.5; p.y = y + Math.sin(a) * r * 0.5;
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp;
      p.life = p.maxLife = 0.3; p.color = i & 1 ? color : '#fff4d8'; p.size = 2.5; p.screen = false;
    }
    this.spawnBurst(x, y, color, 4, 2.4, 1.5, 0.42);
  }

  private spawnConfetti(count: number): void {
    for (let i = 0; i < count; i++) {
      const s = this.seed++;
      const lf = 1.6 + vhash(s * 5 + 1) * 1.2;
      const p = this.slot();
      p.x = 0.1 + vhash(s * 5 + 2) * 0.8; p.y = -0.05 - vhash(s * 5 + 3) * 0.15;
      p.vx = (vhash(s * 5 + 4) - 0.5) * 0.22; p.vy = 0.22 + vhash(s * 5 + 5) * 0.28;
      p.life = p.maxLife = lf; p.color = CONFETTI[s % CONFETTI.length]; p.size = 3; p.screen = true;
    }
  }

  /** Visual recoil offset in tiles for an enemy id. Returns a shared scratch object: read it before the next call. */
  recoilOf(id: number): { dx: number; dy: number } {
    const r = this.seen.get(id), out = this.rec;
    if (!r || r.rlife <= 0 || this.reduced) { out.dx = 0; out.dy = 0; return out; }
    const k = r.rlife / 0.12;
    out.dx = r.rdx * k; out.dy = r.rdy * k;
    return out;
  }

  update(s: DungeonSnapshot, dt: number): void {
    const step = Math.max(0, Math.min(0.1, dt));
    const elColor = ELEMENT_COLORS[s.weapon.element] ?? '#ffe8a8';

    // 1. Cue-driven trauma & bursts
    if (this.seenCue < 0) this.seenCue = s.cues.length ? s.cues[s.cues.length - 1].id : 0;
    for (const c of s.cues) {
      if (c.id <= this.seenCue) continue;
      this.seenCue = c.id;
      if (c.name === 'explode') { this.addTrauma(0.45); this.spawnBurst(s.player.x, s.player.y, '#ffd84a', 14, 6.5, 2.5, 0.38); }
      else if (c.name === 'strike') { this.addTrauma(0.5); }
      else if (c.name === 'crit') { this.addTrauma(0.16); }
      else if (c.name === 'kill') { this.addTrauma(0.12); }
      else if (c.name === 'bossDie') { this.addTrauma(0.95); this.flash('#ffe08a', 0.48); this.spawnConfetti(28); }
      else if (c.name === 'bossStart') { this.addTrauma(0.42); this.flash('#ff4a5a', 0.25); }
      else if (c.name === 'curse') { this.addTrauma(0.28); this.flash('#b66bff', 0.24); }
      else if (c.name === 'unique') { this.addTrauma(0.22); this.flash('#ffd84a', 0.22); }
    }

    if (s.phase === 'run') {
      // 2. Enemy hit sparks & knockback recoil
      const gen = ++this.gen, sameFloor = s.floor === this.prevFloor;
      this.prevFloor = s.floor;
      for (const e of s.enemies) {
        let tr = this.seen.get(e.id);
        if (!tr) { tr = { hp: e.hp, x: 0, y: 0, r: 0, hitT: -9, boss: false, gen, rdx: 0, rdy: 0, rlife: 0 }; this.seen.set(e.id, tr); }
        else if (e.hp < tr.hp - 0.5) {
          const boss = e.kind === 'boss', heavy = tr.hp - e.hp > e.maxHp * 0.14 || boss;
          this.spawnBurst(e.x, e.y - e.r * 0.4, elColor, heavy ? 6 : 3, heavy ? 4.8 : 3.2, heavy ? 2 : 1.5, 0.26);
          const dx = e.x - s.player.x, dy = e.y - s.player.y, d = Math.hypot(dx, dy) || 1;
          const push = boss ? 0.09 : 0.22;
          tr.rdx = (dx / d) * push; tr.rdy = (dy / d) * push; tr.rlife = 0.12; tr.hitT = s.t;
        }
        tr.hp = e.hp; tr.x = e.x; tr.y = e.y; tr.r = e.r; tr.boss = e.kind === 'boss'; tr.gen = gen;
        if (tr.rlife > 0) tr.rlife -= step;
      }
      // Gone this frame: an enemy we hurt moments ago died (a floor change or despawn never pops).
      let pops = 0;
      for (const [id, tr] of this.seen) if (tr.gen !== gen) {
        if (sameFloor && !tr.boss && s.t - tr.hitT < KILL_POP_WINDOW_S && pops++ < 6) this.spawnPop(tr.x, tr.y - tr.r * 0.4, tr.r, elColor);
        this.seen.delete(id);
      }

      // 3. Hero hurt & Second Wind feedback
      if (s.player.hurt < 0.06 && this.prevHurt >= 0.06) {
        this.addTrauma(0.38);
        this.flash('#ff3b4a', 0.34);
        this.spawnBurst(s.player.x, s.player.y, '#ff5a6a', 8, 4.5, 2, 0.3);
      }
      this.prevHurt = s.player.hurt;

      if (s.player.secondWindFlash > 0.85 && this.prevSwFlash <= 0.85) {
        this.addTrauma(0.65);
        this.flash('#ffd84a', 0.45);
        this.spawnBurst(s.player.x, s.player.y, '#ffe08a', 20, 7.5, 2.5, 0.55);
      }
      this.prevSwFlash = s.player.secondWindFlash;

      // 4. Boss transitions (Exposed parry / phase stagger)
      const b = s.boss;
      if (b?.active) {
        if (b.cycle === 'exposed' && this.prevBossCycle !== 'exposed') {
          this.addTrauma(s.player.warded ? 0.5 : 0.3);
          this.flash(s.player.warded ? '#7fe7ff' : '#ffe08a', s.player.warded ? 0.34 : 0.2);
          const be = s.enemies.find((e) => e.kind === 'boss');
          if (be) this.spawnBurst(be.x, be.y, s.player.warded ? '#7fe7ff' : '#ffe08a', 16, 6, 2.5, 0.45);
        }
        if (b.phase > this.prevBossPhase && this.prevBossPhase > 0) {
          this.addTrauma(0.55);
          this.flash('#ff8c2a', 0.26);
        }
        this.prevBossCycle = b.cycle;
        this.prevBossPhase = b.phase;
      } else {
        this.prevBossCycle = '';
        this.prevBossPhase = 0;
      }
    } else {
      if (this.prevPhase === 'run' && s.camp?.lastRun?.won) {
        this.flash('#ffd84a', 0.4);
        this.spawnConfetti(42);
      }
      this.seen.clear();
      this.prevBossCycle = '';
      this.prevBossPhase = 0;
    }
    this.prevPhase = s.phase;

    // 5. Integrate trauma, screen shake, edge flash, recoil, and particles
    this.trauma = Math.max(0, this.trauma - step * 2.1);
    const mag = this.trauma * this.trauma * MAX_SHAKE_PX;
    if (mag > 0.08) {
      const k = Math.floor(s.t * 60);
      this.shakeX = Math.round((vhash(k * 7 + 1) * 2 - 1) * mag);
      this.shakeY = Math.round((vhash(k * 7 + 2) * 2 - 1) * mag);
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    if (this.edgeFlash) {
      this.edgeFlash.alpha -= step * 1.4;
      if (this.edgeFlash.alpha <= 0.01) this.edgeFlash = null;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= step;
      if (p.life <= 0) { // swap-remove and recycle: order is irrelevant for 1-3 px sparks
        const last = this.particles.pop()!;
        if (i < this.particles.length) this.particles[i] = last;
        this.free.push(p);
        continue;
      }
      p.x += p.vx * step;
      p.y += p.vy * step;
      if (p.screen) {
        p.vx *= 1 - step * 0.5;
        p.vy += step * 0.12;
      } else {
        p.vx *= Math.max(0, 1 - step * 5.5);
        p.vy *= Math.max(0, 1 - step * 5.5);
      }
    }
  }

  reset(): void {
    this.trauma = 0; this.shakeX = 0; this.shakeY = 0;
    this.particles.length = 0; this.free.length = 0; this.oldest = 0; this.edgeFlash = null;
    this.seen.clear(); this.prevFloor = -1;
    this.seenCue = -1; this.prevBossCycle = ''; this.prevBossPhase = 0;
    this.prevHurt = 99; this.prevSwFlash = 0; this.prevPhase = '';
  }
}
