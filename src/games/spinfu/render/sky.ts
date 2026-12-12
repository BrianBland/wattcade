// Painted sky dome for Spin-Fu's dioramas.
//
// One camera-centred sphere with a hand-painted CanvasTexture per locale: the locale's own candy sky
// colour fills the low band the gameplay camera actually sees, rising to a deeper zenith, with only a thin
// fog-coloured strip right at the horizon (so floors melt into the sky with no seam), plus cel-shaded
// puffy clouds, a night star field, game-show glow pools or a dim interior ceiling. It is unlit, ignores
// fog and tone mapping, and draws after the opaque scene so only uncovered sky pixels are shaded.
import * as THREE from 'three';
import type { LocaleId } from '../sim/types';
import { LOCALE_LOOK, type LocaleLook } from './lookdev';

const W = 2048;
const H = 512;
const HORIZON = H / 2;
/** Gradient stops as a fraction of the way from zenith (0) to horizon (1); one row is ~0.35 degrees. */
export const SKY_REACHED = 0.94;
export const HAZE_START = 0.978;

export interface SkyDome {
  mesh: THREE.Mesh;
  /** `horizon` is the fog colour at the seam; `sky` is the locale's candy sky colour just above it. */
  setLocale(locale: LocaleId, horizon: string, sky: string): void;
  update(camera: THREE.Camera, t: number): void;
  dispose(): void;
}

/** Deterministic hash so each locale's clouds and stars are laid out the same way every visit. */
function rand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function seedOf(locale: string): number {
  let h = 2166136261;
  for (let i = 0; i < locale.length; i++) h = Math.imul(h ^ locale.charCodeAt(i), 16777619);
  return h >>> 0;
}

function mixHex(a: string, b: string, k: number): string {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  return `#${ca.lerp(cb, k).getHexString()}`;
}

/** Cel cloud: overlapping puffs, a flat lavender underside band, a soft ink edge that fades with distance. */
function drawCloud(g: CanvasRenderingContext2D, cx: number, cy: number, w: number, horizon: string, r: () => number): void {
  const puffs: Array<[number, number, number]> = [];
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const pr = w * (0.16 + r() * 0.1) * (1 - Math.abs(u - 0.5) * 0.7);
    puffs.push([cx + (u - 0.5) * w * 0.78, cy - pr * (0.35 + r() * 0.3), pr]);
  }
  const base = cy + w * 0.03;
  const path = () => {
    g.beginPath();
    for (const [px, py, pr] of puffs) {
      g.moveTo(px + pr, py);
      g.arc(px, py, pr, 0, Math.PI * 2);
    }
    g.rect(cx - w * 0.46, base - w * 0.08, w * 0.92, w * 0.08);
  };
  // Ink edge, hazed toward the sky so far clouds stay soft.
  g.save();
  g.lineJoin = 'round';
  g.strokeStyle = mixHex('#5a4a8a', horizon, 0.55);
  g.lineWidth = 5;
  path();
  g.stroke();
  g.fillStyle = '#ffffff';
  path();
  g.fill();
  // Flat shadow band on the underside (the cel look), clipped to the cloud shape.
  g.clip();
  g.fillStyle = mixHex('#c9c2ee', horizon, 0.25);
  g.fillRect(cx - w, base - w * 0.11, w * 2, w);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (const [px, py, pr] of puffs) {
    g.beginPath();
    g.arc(px - pr * 0.3, py - pr * 0.35, pr * 0.32, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawFar(g: CanvasRenderingContext2D, look: LocaleLook, horizon: string, r: () => number): void {
  if (look.far === 'none') return;
  // Light aerial haze only: the silhouettes keep their own hue instead of greying out against the sky.
  const near = mixHex(look.farColor, horizon, 0.22);
  const far = mixHex(look.farColor, horizon, 0.42);
  const layer = (color: string, maxH: number, step: number, kind: FarKind) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, HORIZON + 2);
    if (kind === 'hills') {
      const phase = r() * Math.PI * 2;
      for (let x = 0; x <= W; x += 16) {
        const y =
          HORIZON -
          maxH * (0.55 + 0.3 * Math.sin((x / W) * Math.PI * 6 + phase) + 0.15 * Math.sin((x / W) * Math.PI * 17 + phase * 2));
        g.lineTo(x, y);
      }
    } else if (kind === 'pines') {
      for (let x = 0; x <= W; x += step) {
        const h = maxH * (0.55 + r() * 0.45);
        g.lineTo(x, HORIZON - h * 0.25);
        g.lineTo(x + step * 0.5, HORIZON - h);
        g.lineTo(x + step, HORIZON - h * 0.25);
      }
    } else {
      for (let x = 0; x <= W; x += step) {
        const h = maxH * (0.35 + r() * 0.65);
        const bw = step * (0.6 + r() * 0.4);
        g.lineTo(x, HORIZON - h);
        g.lineTo(x + bw, HORIZON - h);
        g.lineTo(x + bw, HORIZON - h * 0.3);
        g.lineTo(x + step, HORIZON - h * 0.3);
      }
    }
    g.lineTo(W, HORIZON + 2);
    g.closePath();
    g.fill();
  };
  type FarKind = 'hills' | 'pines' | 'skyline';
  const kind: FarKind = look.far;
  layer(far, kind === 'skyline' ? 34 : 26, kind === 'skyline' ? 46 : 28, kind);
  layer(near, kind === 'skyline' ? 22 : 15, kind === 'skyline' ? 38 : 22, kind);
}

/** Paint the dome texture for one locale. Returns null where there is no DOM (tests, workers). */
export function paintSky(locale: LocaleId, horizon: string, sky: string = horizon): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) return null;
  const look = LOCALE_LOOK[locale];
  const r = rand(seedOf(locale));

  // Zenith -> candy sky -> fog. The gameplay camera only ever sees the first few degrees above the
  // horizon, so the locale's saturated sky colour is reached within ~5 degrees and the fog colour is
  // kept to a ~2 degree strip that hides the floor seam.
  const grad = g.createLinearGradient(0, 0, 0, HORIZON);
  grad.addColorStop(0, look.zenith);
  grad.addColorStop(SKY_REACHED * 0.6, mixHex(look.zenith, sky, 0.6));
  grad.addColorStop(SKY_REACHED, sky);
  grad.addColorStop(HAZE_START, mixHex(sky, horizon, 0.35));
  grad.addColorStop(1, horizon);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, HORIZON);
  g.fillStyle = horizon;
  g.fillRect(0, HORIZON, W, H - HORIZON);

  switch (look.art) {
    case 'clouds': {
      // Sun glow low in the sky, then two depths of drifting cel clouds.
      const sx = W * 0.62;
      const sun = g.createRadialGradient(sx, HORIZON - 120, 0, sx, HORIZON - 120, 220);
      sun.addColorStop(0, `${look.glow}cc`);
      sun.addColorStop(1, `${look.glow}00`);
      g.fillStyle = sun;
      g.fillRect(sx - 220, HORIZON - 340, 440, 440);
      // High clouds are skipped where the camera looks up a slope and would only catch their undersides.
      if (look.highClouds !== false) {
        for (let i = 0; i < 9; i++) {
          const cx = ((i + r() * 0.6) / 9) * W;
          drawCloud(g, cx, HORIZON - 70 - r() * 60, 150 + r() * 90, horizon, r);
        }
      }
      for (let i = 0; i < 7; i++) {
        const cx = ((i + r()) / 7) * W;
        drawCloud(g, cx, HORIZON - 18 - r() * 26, 90 + r() * 60, horizon, r);
      }
      break;
    }
    case 'stars': {
      for (let i = 0; i < 260; i++) {
        const x = r() * W;
        const y = Math.pow(r(), 1.4) * (HORIZON - 30);
        const s = r();
        g.fillStyle = s > 0.92 ? look.glow : s > 0.6 ? '#ffffff' : 'rgba(255,255,255,0.55)';
        g.fillRect(x, y, s > 0.85 ? 3 : 2, s > 0.85 ? 3 : 2);
      }
      // A few 4-point twinkles.
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const x = r() * W;
        const y = r() * (HORIZON - 80);
        const l = 6 + r() * 7;
        g.beginPath();
        g.moveTo(x - l, y);
        g.lineTo(x + l, y);
        g.moveTo(x, y - l);
        g.lineTo(x, y + l);
        g.stroke();
      }
      // Cartoon crescent moon.
      const mx = W * 0.3;
      const my = HORIZON - 150;
      const halo = g.createRadialGradient(mx, my, 0, mx, my, 120);
      halo.addColorStop(0, `${look.glow}55`);
      halo.addColorStop(1, `${look.glow}00`);
      g.fillStyle = halo;
      g.fillRect(mx - 120, my - 120, 240, 240);
      g.fillStyle = '#fff6d6';
      g.beginPath();
      g.arc(mx, my, 34, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = look.zenith;
      g.beginPath();
      g.arc(mx + 15, my - 9, 30, 0, Math.PI * 2);
      g.fill();
      // Low neon haze glowing up from the city below.
      const haze = g.createLinearGradient(0, HORIZON - 90, 0, HORIZON);
      haze.addColorStop(0, `${look.glow}00`);
      haze.addColorStop(1, `${look.glow}44`);
      g.fillStyle = haze;
      g.fillRect(0, HORIZON - 90, W, 90);
      break;
    }
    case 'studio': {
      // Game-show rig: coloured glow pools and fanned spotlight shafts above the set.
      for (let i = 0; i < 8; i++) {
        const x = ((i + 0.5) / 8) * W;
        const y = HORIZON - 120 - r() * 60;
        const pool = g.createRadialGradient(x, y, 0, x, y, 170);
        pool.addColorStop(0, `${i % 2 === 0 ? look.glow : look.rim.color}55`);
        pool.addColorStop(1, `${look.glow}00`);
        g.fillStyle = pool;
        g.fillRect(x - 170, y - 170, 340, 340);
      }
      g.fillStyle = 'rgba(255,255,255,0.07)';
      for (let i = 0; i < 10; i++) {
        const x = ((i + 0.5) / 10) * W;
        const lean = (r() - 0.5) * 160;
        g.beginPath();
        g.moveTo(x - 16, HORIZON);
        g.lineTo(x + 16, HORIZON);
        g.lineTo(x + lean + 60, 0);
        g.lineTo(x + lean - 60, 0);
        g.closePath();
        g.fill();
      }
      // Marquee bulbs strung across the rig.
      for (let x = 12; x < W; x += 26) {
        const y = HORIZON - 190 + Math.sin((x / W) * Math.PI * 8) * 14;
        g.fillStyle = (x / 26) % 2 < 1 ? '#fff2b0' : look.glow;
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case 'interior': {
      // A dim ceiling with soft lamp glows, so the space above the set reads as a room, not a void.
      const ceil = g.createLinearGradient(0, 0, 0, HORIZON * 0.5);
      ceil.addColorStop(0, `${look.zenith}`);
      ceil.addColorStop(1, `${look.zenith}00`);
      g.fillStyle = ceil;
      g.fillRect(0, 0, W, HORIZON * 0.5);
      for (let i = 0; i < 6; i++) {
        const x = ((i + 0.5) / 6) * W;
        const y = HORIZON - 150;
        const lamp = g.createRadialGradient(x, y, 0, x, y, 140);
        lamp.addColorStop(0, `${look.glow}88`);
        lamp.addColorStop(1, `${look.glow}00`);
        g.fillStyle = lamp;
        g.fillRect(x - 140, y - 140, 280, 280);
      }
      break;
    }
  }

  drawFar(g, look, horizon, r);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  // The painted half-panorama repeats once around the dome; the camera never turns far enough to notice.
  tex.repeat.set(2, 1);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function buildSkyDome(): SkyDome {
  const geo = new THREE.SphereGeometry(240, 48, 24);
  const mat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    side: THREE.BackSide,
    fog: false,
    toneMapped: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'skyDome';
  // Drawn after every opaque object (renderOrder sorts first), so covered sky pixels are never shaded.
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  let active = '';
  let tex: THREE.CanvasTexture | null = null;

  return {
    mesh,
    setLocale(locale, horizon, sky) {
      const key = `${locale}|${horizon}|${sky}`;
      if (key === active) return;
      active = key;
      tex?.dispose();
      tex = paintSky(locale, horizon, sky);
      mat.map = tex;
      // With no painted texture (no DOM) the dome is the plain horizon colour.
      mat.color.set(tex ? '#ffffff' : horizon);
      mat.needsUpdate = true;
    },
    update(camera, t) {
      mesh.position.copy(camera.position);
      // Clouds drift slowly across the sky.
      mesh.rotation.y = t * 0.0045;
    },
    dispose() {
      tex?.dispose();
      tex = null;
      geo.dispose();
      mat.dispose();
    },
  };
}
