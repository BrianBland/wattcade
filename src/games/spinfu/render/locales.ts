// 9 lush Katamari-style 3D diorama locales for Spin-Fu!
// Features illustrated CanvasTexture arena floors (no bowling-alley black-zone bug!),
// textured outer terrain/carpet/ocean aprons, denser on-theme 3D perimeter landmarks,
// and real-time shadow receiving on the stage floor.
import * as THREE from 'three';
import type { LocaleId } from '../sim/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addToonOutlines, disposeObject, type MatFactory } from './models';
import { buildCrowd, type Crowd, type CrowdMood, type CrowdSeat } from './people';
import type { TexId } from './textures';

export interface LocaleRig {
  root: THREE.Group;
  turntable: THREE.Group;
  update(opts: {
    locale: LocaleId;
    isLinear?: boolean;
    turntableAngle: number;
    propPop: number;
    t: number;
    fever: boolean;
    lastSpurt: boolean;
    impactPulse?: number;
    midRushActive?: boolean;
    bonked?: boolean;
    /** Crowd reaction (people.ts); derived from fever/impacts/bonks when absent. */
    crowd?: CrowdMood;
    scene: THREE.Scene;
  }): void;
  dispose(): void;
}

/** Light rig per kind of venue. With no tone mapping (renderer.ts) a lit face should land near its albedo:
 *  three r186 divides light by π in the toon BRDF, so hemi + key ≈ π puts a top face at its albedo. Night venues drop the fill to a cool violet and lean on a warm key + a
 *  strong locale-coloured rim, so they read as lit rooms instead of noon under a dark sky. */
type LightMood = 'day' | 'interior' | 'night';
const LIGHT_RIGS: Record<LightMood, { sky: string; ground: string; hemi: number; key: string; keyI: number; rimI: number; zenith: number }> = {
  day: { sky: '#fff9ee', ground: '#c4b8e0', hemi: 1.6, key: '#fff0d8', keyI: 1.7, rimI: 0.6, zenith: 0.38 },
  interior: { sky: '#fff4e6', ground: '#cbb8d0', hemi: 1.75, key: '#ffe8c8', keyI: 1.4, rimI: 0.45, zenith: 0.1 },
  night: { sky: '#b4b0ff', ground: '#3a2a6a', hemi: 1.0, key: '#ffe2b8', keyI: 2.0, rimI: 1.6, zenith: 0.55 },
};
const LOCALE_MOOD: Record<LocaleId, LightMood> = {
  carnival: 'day', cityscape: 'day', courtyard: 'day', poolside: 'day', harbor: 'day', sawmill: 'day', swamp: 'day',
  range: 'day', tower: 'day', alpine: 'day', fair: 'day',
  kitchen: 'interior', living_room: 'interior', office: 'interior', laundry: 'interior',
  alley: 'night', gameshow: 'night', loading_screen: 'night', lounge: 'night', factory: 'night', bigtop: 'night',
};
/** Outdoor locales get drifting cloud puffs on the sky dome. */
const CLOUDY = new Set<LocaleId>(['carnival', 'cityscape', 'courtyard', 'poolside', 'harbor', 'sawmill', 'swamp', 'range', 'alpine', 'fair']);

const LOCALE_SKY: Record<
  LocaleId,
  { bg: string; fog: string; rim: string; ground: string; groundTex?: TexId; hideLinearFloor?: boolean; fogFar?: number }
> = {
  carnival: { bg: '#6ec6ff', fog: '#94dbff', rim: '#ff2e55', ground: '#59c964' },
  cityscape: { bg: '#7ac7f5', fog: '#a8dfff', rim: '#475066', ground: '#c4bfb4' },
  kitchen: { bg: '#ffe7c7', fog: '#fff1db', rim: '#e8684a', ground: '#f2d3a8' },
  courtyard: { bg: '#84d4ff', fog: '#bee8ff', rim: '#d9483b', ground: '#78c464' },
  poolside: { bg: '#45caff', fog: '#82e2ff', rim: '#ffffff', ground: '#ffffff', groundTex: 'oceanWaves' },
  alley: { bg: '#160d33', fog: '#22134d', rim: '#00e5ff', ground: '#ffffff', groundTex: 'alleyCarpet' },
  harbor: { bg: '#66c2ff', fog: '#9cdbff', rim: '#784b2a', ground: '#ffffff', groundTex: 'oceanWaves' },
  living_room: { bg: '#f5d7b0', fog: '#fae6ca', rim: '#8f5b34', ground: '#c48d56' },
  gameshow: { bg: '#260d4d', fog: '#3a1570', rim: '#ffd836', ground: '#1a0936' },
  sawmill: { bg: '#7ec8ff', fog: '#bce5ff', rim: '#8c4c1f', ground: '#ffffff', groundTex: 'sawmillYard' },
  office: { bg: '#d4e6fa', fog: '#e8f2fc', rim: '#3b4e73', ground: '#ffffff', groundTex: 'officeCarpet' },
  swamp: { bg: '#7ce2c8', fog: '#b5f5e2', rim: '#5e3c1e', ground: '#ffffff', groundTex: 'bayouWater' },
  loading_screen: { bg: '#0c1538', fog: '#162459', rim: '#00f0ff', ground: '#ffffff', groundTex: 'loadingGrid' },
  laundry: { bg: '#b8f2ff', fog: '#def8ff', rim: '#4de6ff', ground: '#ffffff', groundTex: 'laundryTile' },
  lounge: { bg: '#261438', fog: '#3b1e54', rim: '#ff4da6', ground: '#ffffff', groundTex: 'loungeWood' },
  factory: { bg: '#242c40', fog: '#343f5c', rim: '#ffd836', ground: '#ffffff', groundTex: 'factoryFloor' },
  bigtop: { bg: '#3b0d2e', fog: '#5c1444', rim: '#ffd836', ground: '#ffffff', groundTex: 'bigtopFloor' },
  range: { bg: '#72ccff', fog: '#a8e2ff', rim: '#ff3b5c', ground: '#ffffff', groundTex: 'rangeGrass' },
  tower: { bg: '#7ac7f5', fog: '#b5e3ff', rim: '#ffd836', ground: '#ffffff', groundTex: 'towerStreet', fogFar: 110 },
  // The cable car diorama (cablecar.ts) brings its own tilted mountainside instead of a flat floor.
  alpine: { bg: '#8fd3ff', fog: '#c8e9ff', rim: '#ffffff', ground: '#f4fbff', hideLinearFloor: true, fogFar: 150 },
  fair: { bg: '#7fd0ff', fog: '#b8e6ff', rim: '#c2410c', ground: '#72c95a', fogFar: 90 },
};

function makeFloorTexture(locale: LocaleId): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return null;
  const cx = size / 2;
  const cy = size / 2;

  switch (locale) {
    case 'carnival': {
      const rays = 16;
      for (let i = 0; i < rays; i++) {
        g.fillStyle = i % 2 === 0 ? '#fff6e0' : '#ff4d6d';
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, size * 0.54, (i * Math.PI * 2) / rays, ((i + 1) * Math.PI * 2) / rays);
        g.closePath();
        g.fill();
      }
      g.fillStyle = '#ffd670';
      g.beginPath();
      g.arc(cx, cy, 108, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#ff2a55';
      g.lineWidth = 8;
      g.stroke();
      break;
    }

    case 'cityscape': {
      g.fillStyle = '#484f63';
      g.fillRect(0, 0, size, size);
      g.fillStyle = '#d7d2c8';
      for (const [sx, sy] of [[0, 0], [size - 140, 0], [0, size - 140], [size - 140, size - 140]] as const) {
        g.fillRect(sx, sy, 140, 140);
        g.strokeStyle = '#9b968d';
        g.lineWidth = 6;
        g.strokeRect(sx, sy, 140, 140);
      }
      g.fillStyle = '#ffd23f';
      g.fillRect(cx - 8, 0, 5, 130);
      g.fillRect(cx + 3, 0, 5, 130);
      g.fillRect(cx - 8, size - 130, 5, 130);
      g.fillRect(cx + 3, size - 130, 5, 130);
      g.fillRect(0, cy - 8, 130, 5);
      g.fillRect(0, cy + 3, 130, 5);
      g.fillRect(size - 130, cy - 8, 130, 5);
      g.fillRect(size - 130, cy + 3, 130, 5);
      g.fillStyle = '#f5f7fa';
      for (let i = -3; i <= 3; i++) {
        g.fillRect(cx + i * 28 - 8, 136, 16, 42);
        g.fillRect(cx + i * 28 - 8, size - 178, 16, 42);
        g.fillRect(136, cy + i * 28 - 8, 42, 16);
        g.fillRect(size - 178, cy + i * 28 - 8, 42, 16);
      }
      g.strokeStyle = '#6c748c';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(cx, cy, 78, 0, Math.PI * 2);
      g.stroke();
      break;
    }

    case 'kitchen': {
      const tile = 44;
      for (let y = 0; y < size; y += tile) {
        for (let x = 0; x < size; x += tile) {
          const even = ((x / tile + y / tile) | 0) % 2 === 0;
          g.fillStyle = even ? '#fff9ed' : '#7ae3be';
          g.fillRect(x, y, tile, tile);
        }
      }
      g.fillStyle = '#e0a96d';
      g.beginPath();
      g.arc(cx, cy, 128, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#a86b32';
      g.lineWidth = 10;
      g.stroke();
      break;
    }

    case 'fair': {
      // Mowed fairground grass: soft alternating stripes with clover flecks (no sports-field lines).
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 === 0 ? '#74c95b' : '#66bb50';
        g.fillRect(0, (i * size) / 8, size, size / 8);
      }
      g.fillStyle = 'rgba(255, 255, 255, 0.35)';
      for (let i = 0; i < 40; i++) {
        const x = (i * 97) % size;
        const y = (i * 193) % size;
        g.beginPath();
        g.arc(x, y, 3, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }

    case 'courtyard': {
      g.fillStyle = '#e8dcc4';
      g.fillRect(0, 0, size, size);
      g.strokeStyle = '#c9b796';
      g.lineWidth = 4;
      for (let i = 0; i < size; i += 48) {
        g.beginPath(); g.moveTo(i, 0); g.lineTo(i, size); g.stroke();
        g.beginPath(); g.moveTo(0, i); g.lineTo(size, i); g.stroke();
      }
      g.fillStyle = '#a9cf72';
      g.beginPath();
      g.arc(cx, cy, 120, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#2d472c';
      g.lineWidth = 12;
      g.stroke();
      g.fillStyle = '#ff9ec4';
      for (let i = 0; i < 48; i++) {
        const a = i * 2.39996;
        const r = 70 + ((i * 37) % 165);
        g.beginPath();
        g.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 7, 4, a, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }

    case 'poolside': {
      const tile = 32;
      for (let y = 0; y < size; y += tile) {
        for (let x = 0; x < size; x += tile) {
          const shade = (x * 7 + y * 13) % 3;
          g.fillStyle = shade === 0 ? '#38d0f2' : shade === 1 ? '#22bbe6' : '#52dcf9';
          g.fillRect(x, y, tile - 2, tile - 2);
        }
      }
      // Sunlit turquoise caustic shimmer rings across the pool water!
      g.strokeStyle = 'rgba(220, 252, 255, 0.32)';
      g.lineWidth = 4;
      for (let i = 0; i < 10; i++) {
        const rx = cx + Math.cos(i * 1.9) * (50 + (i % 4) * 38);
        const ry = cy + Math.sin(i * 1.9) * (50 + (i % 4) * 38);
        g.beginPath();
        g.ellipse(rx, ry, 34 + (i % 3) * 14, 18 + (i % 2) * 10, i * 0.6, 0, Math.PI * 2);
        g.stroke();
      }
      // Crisp white pool coping rim + classic dark-blue swim-lane T-lines
      g.strokeStyle = '#ffffff';
      g.lineWidth = 28;
      g.beginPath();
      g.arc(cx, cy, 234, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = 'rgba(12, 92, 150, 0.72)';
      g.fillRect(cx - 8, 72, 16, 368);
      g.fillRect(cx - 42, 72, 84, 14);
      g.fillRect(cx - 42, 426, 84, 14);
      break;
    }

    case 'alley': {
      // FULL 360° polished honey-maple bowling alley lanes (ZERO unexplained black zone!)
      const plank = 20;
      for (let x = 0; x < size; x += plank) {
        const idx = (x / plank) | 0;
        g.fillStyle = idx % 3 === 0 ? '#ecc07c' : idx % 3 === 1 ? '#e2ae64' : '#d8a156';
        g.fillRect(x, 0, plank, size);
        g.fillStyle = 'rgba(105, 58, 16, 0.14)';
        g.fillRect(x, 0, 2, size);
      }
      // Crisp bowling foul-line ring & subtle dark lane-edge gutter circle around perimeter
      g.strokeStyle = '#ff2bd6';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(cx, cy, 98, 0, Math.PI * 2);
      g.stroke();

      g.strokeStyle = '#2c1959';
      g.lineWidth = 18;
      g.beginPath();
      g.arc(cx, cy, 244, 0, Math.PI * 2);
      g.stroke();

      // Approach dots + glowing cyan & magenta bowling lane chevrons radiating 360°!
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        g.save();
        g.translate(cx + Math.cos(a) * 150, cy + Math.sin(a) * 150);
        g.rotate(a + Math.PI / 2);
        g.fillStyle = i % 2 === 0 ? '#ff2bd6' : '#00e5ff';
        g.beginPath();
        g.moveTo(0, -18);
        g.lineTo(13, 12);
        g.lineTo(-13, 12);
        g.closePath();
        g.fill();
        g.restore();

        // Approach alignment dot
        g.fillStyle = '#331c0d';
        g.beginPath();
        g.arc(cx + Math.cos(a + Math.PI / 8) * 116, cy + Math.sin(a + Math.PI / 8) * 116, 5, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }

    case 'harbor': {
      // Rich weathered harbor boardwalk planks with staggered joints & iron bolt heads!
      const plank = 26;
      const tones = ['#b98752', '#a87744', '#c2905b', '#9e6e3d'];
      for (let y = 0, r = 0; y < size; y += plank, r++) {
        g.fillStyle = tones[r % tones.length]!;
        g.fillRect(0, y, size, plank);
        g.fillStyle = 'rgba(72, 38, 12, 0.14)';
        g.fillRect(0, y + 7, size, 3);
        g.fillStyle = '#543216';
        g.fillRect(0, y, size, 3);
        const jx = ((r * 137 + 80) % (size - 60)) + 30;
        g.fillRect(jx, y, 3, plank);
        g.fillStyle = '#2d211d';
        g.beginPath();
        g.arc(jx - 9, y + 10, 2.5, 0, Math.PI * 2);
        g.arc(jx + 11, y + 17, 2.5, 0, Math.PI * 2);
        g.fill();
      }
      // Subtle weathered nautical brass compass ring (low contrast so water channel & winch shine!)
      g.strokeStyle = 'rgba(255, 240, 200, 0.28)';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(cx, cy, 138, 0, Math.PI * 2);
      g.stroke();
      break;
    }

    case 'living_room': {
      const plank = 26;
      for (let x = 0; x < size; x += plank) {
        g.fillStyle = (x / plank) % 2 === 0 ? '#d9a468' : '#cc9458';
        g.fillRect(x, 0, plank, size);
        g.fillStyle = 'rgba(100, 56, 20, 0.2)';
        g.fillRect(x, 0, 2, size);
      }
      const rugBands = ['#e65c4f', '#ffd166', '#4ea8de', '#80ed99', '#fff3d6'];
      rugBands.forEach((col, i) => {
        g.fillStyle = col;
        g.beginPath();
        g.arc(cx, cy, 170 - i * 24, 0, Math.PI * 2);
        g.fill();
      });
      break;
    }

    case 'gameshow': {
      const rays = 18;
      for (let i = 0; i < rays; i++) {
        g.fillStyle = i % 2 === 0 ? '#ff4fa3' : '#ffd836';
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, size * 0.54, (i * Math.PI * 2) / rays, ((i + 1) * Math.PI * 2) / rays);
        g.closePath();
        g.fill();
      }
      g.fillStyle = '#fff5fb';
      g.beginPath();
      g.arc(cx, cy, 98, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#1b0d38';
      g.lineWidth = 8;
      g.stroke();
      break;
    }

    case 'sawmill': {
      // Rich sunlit timber-mill plank deck with wood grain, knot holes & golden sawdust scattering!
      const plank = 24;
      const tones = ['#d9a664', '#ca9452', '#e0b070', '#c28c4b'];
      for (let y = 0, r = 0; y < size; y += plank, r++) {
        g.fillStyle = tones[r % tones.length]!;
        g.fillRect(0, y, size, plank);
        g.fillStyle = 'rgba(92, 52, 18, 0.16)';
        g.fillRect(0, y + 6, size, 3);
        g.fillStyle = '#6e3f18';
        g.fillRect(0, y, size, 3);
        const jx = ((r * 113 + 50) % (size - 50)) + 25;
        g.fillRect(jx, y, 3, plank);
      }
      // Subtle painted safety bay border + golden sawdust flecks
      g.strokeStyle = 'rgba(255, 208, 42, 0.42)';
      g.lineWidth = 6;
      g.strokeRect(86, 150, size - 172, size - 300);
      g.fillStyle = 'rgba(255, 234, 165, 0.62)';
      for (let i = 0; i < 85; i++) {
        const a = i * 2.39996;
        const r = 24 + ((i * 29) % 150);
        g.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 7, 5);
      }
      break;
    }

    case 'office': {
      // Tactile retro corporate carpet tiles with woven directional grain & crisp tile seams!
      const tile = 48;
      for (let y = 0; y < size; y += tile) {
        for (let x = 0; x < size; x += tile) {
          const even = ((x / tile + y / tile) | 0) % 2 === 0;
          g.fillStyle = even ? '#c2d6ed' : '#b0c8e4';
          g.fillRect(x, y, tile, tile);
          // Subtle carpet rib lines alternating vertical/horizontal per tile
          g.fillStyle = 'rgba(65, 92, 132, 0.12)';
          if (even) {
            for (let k = 6; k < tile; k += 8) g.fillRect(x + k, y, 2, tile);
          } else {
            for (let k = 6; k < tile; k += 8) g.fillRect(x, y + k, tile, 2);
          }
          g.strokeStyle = 'rgba(62, 86, 122, 0.2)';
          g.lineWidth = 2;
          g.strokeRect(x, y, tile, tile);
        }
      }
      break;
    }

    case 'swamp': {
      // Sunlit turquoise bayou lagoon with layered organic ripple rings & painterly lily shadows!
      const bg = g.createRadialGradient(cx, cy, 40, cx, cy, size * 0.56);
      bg.addColorStop(0, '#22b8bf');
      bg.addColorStop(0.65, '#1593a3');
      bg.addColorStop(1, '#0e6f82');
      g.fillStyle = bg;
      g.fillRect(0, 0, size, size);
      g.strokeStyle = 'rgba(195, 255, 250, 0.34)';
      g.lineWidth = 4;
      for (let r = 60; r <= 230; r += 48) {
        g.beginPath();
        g.arc(cx, cy, r, 0, Math.PI * 2);
        g.stroke();
      }
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI * 2) / 16 + 0.15;
        const r = 132 + (i % 3) * 36;
        const lx = cx + Math.cos(a) * r;
        const ly = cy + Math.sin(a) * r;
        // Soft water shadow under pad
        g.fillStyle = 'rgba(6, 52, 64, 0.28)';
        g.beginPath();
        g.arc(lx + 4, ly + 5, 23, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = i % 2 === 0 ? '#3ad162' : '#2bb552';
        g.beginPath();
        g.moveTo(lx, ly);
        g.arc(lx, ly, 23, a + 0.25, a + Math.PI * 2 - 0.25);
        g.closePath();
        g.fill();
        // Radial leaf veins
        g.strokeStyle = '#1f8a3d';
        g.lineWidth = 2;
        for (let v = 0; v < 4; v++) {
          const va = a + 0.8 + v * 1.1;
          g.beginPath();
          g.moveTo(lx, ly);
          g.lineTo(lx + Math.cos(va) * 18, ly + Math.sin(va) * 18);
          g.stroke();
        }
      }
      break;
    }

    case 'loading_screen': {
      // Deep retro arcade console grid with glowing concentric ring & scanlines!
      g.fillStyle = '#0e173d';
      g.fillRect(0, 0, size, size);
      g.strokeStyle = 'rgba(0, 240, 255, 0.25)';
      g.lineWidth = 3;
      for (let p = 0; p <= size; p += 32) {
        g.beginPath();
        g.moveTo(p, 0);
        g.lineTo(p, size);
        g.stroke();
        g.beginPath();
        g.moveTo(0, p);
        g.lineTo(size, p);
        g.stroke();
      }
      g.strokeStyle = '#00f0ff';
      g.lineWidth = 8;
      g.beginPath();
      g.arc(cx, cy, 224, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = 'rgba(255, 216, 54, 0.5)';
      g.lineWidth = 4;
      g.setLineDash([18, 12]);
      g.beginPath();
      g.arc(cx, cy, 160, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      break;
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface DrifterVignette {
  obj: THREE.Object3D;
  radius: number;
  baseAngle: number;
  speed: number;
  bobPhase: number;
  sipArm?: THREE.Object3D;
  footL?: THREE.Object3D;
  footR?: THREE.Object3D;
}

/** Scale a geometry's UVs so a repeating texture (e.g. `cityWindows`) tiles `sx` × `sy` times across each face. */
function tileUV<G extends THREE.BufferGeometry>(geo: G, sx: number, sy: number): G {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  uv.needsUpdate = true;
  return geo;
}

/** A flat, unshadowed backdrop mesh (added after the ink pass, so it carries no outline hull). */
function backdropMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

/**
 * Interior walls tall enough that no zoom (portrait, a growing plate stack, minimal shell chrome) shows the sky colour
 * over them. Orbit rooms get a round wall (BackSide, so its near arc never hides the stage); linear stages get an upper
 * wall behind their existing back wall. Added after `addToonOutlines`: flat cel shading, no ink hulls.
 */
function addInteriorBackdrop(group: THREE.Group, locale: LocaleId, isLinear: boolean, mats: MatFactory): void {
  const back = new THREE.Group();
  back.name = 'backdrop';
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = backdropMesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    back.add(m);
    return m;
  };
  if (!isLinear && (locale === 'living_room' || locale === 'kitchen')) {
    const R = 25;
    const kitchen = locale === 'kitchen';
    const wallCol = kitchen ? '#fff1d6' : '#ffd9b8';
    const ring = (h: number, y: number, col: string, inset: number) =>
      add(new THREE.CylinderGeometry(R - inset, R - inset, h, 72, 1, true), mats.toon(col, { side: THREE.BackSide }), 0, y, 0);
    ring(26, 13, wallCol, 0);
    ring(1.1, 0.55, kitchen ? '#e8684a' : '#8f5b34', 0.05);
    ring(0.4, kitchen ? 6.2 : 3.6, kitchen ? '#e8684a' : '#fff5e6', 0.06);
    ring(0.7, 12.2, '#ffffff', 0.06);
    if (kitchen) ring(2.6, 4.7, '#cdeefa', 0.04); // tiled backsplash band
    // Things hung on the inner wall, facing the stage: angle a puts them at (sin a, cos a)·r (π = straight back).
    const onWall = (obj: THREE.Object3D, deg: number, y: number) => {
      const a = (deg * Math.PI) / 180;
      obj.position.set(Math.sin(a) * (R - 0.35), y, Math.cos(a) * (R - 0.35));
      obj.rotation.y = a + Math.PI;
      back.add(obj);
    };
    const windowAt = (deg: number, y: number, w: number, h: number) => {
      const g = new THREE.Group();
      g.add(backdropMesh(new THREE.BoxGeometry(w + 0.5, h + 0.5, 0.2), mats.toon('#ffffff')));
      const pane = backdropMesh(new THREE.PlaneGeometry(w, h), mats.toon('#9fdcff', { emissive: '#bfe9ff', emissiveIntensity: 0.35 }));
      pane.position.z = 0.12;
      g.add(pane);
      const cloud = backdropMesh(new THREE.CircleGeometry(w * 0.16, 12), mats.toon('#ffffff'));
      cloud.position.set(-w * 0.18, h * 0.18, 0.14);
      g.add(cloud);
      for (const [bw, bh] of [[0.18, h], [w, 0.18]] as const) {
        const bar = backdropMesh(new THREE.BoxGeometry(bw, bh, 0.1), mats.toon('#ffffff'));
        bar.position.z = 0.16;
        g.add(bar);
      }
      for (const sx of [-1, 1]) {
        const curtain = backdropMesh(new THREE.BoxGeometry(w * 0.26, h + 1.2, 0.16), mats.toon(kitchen ? '#ff6b6b' : '#ff7eb3'));
        curtain.position.set(sx * (w / 2 + 0.2), -0.2, 0.24);
        g.add(curtain);
      }
      onWall(g, deg, y);
    };
    if (kitchen) {
      windowAt(180, 8.6, 5.2, 3.6);
      for (const deg of [140, 156, 204, 220]) {
        const cab = new THREE.Group();
        cab.add(backdropMesh(new THREE.BoxGeometry(4.6, 2.8, 1.2), mats.toon('#7fd1b9')));
        for (const kx of [-1.1, 1.1]) {
          const door = backdropMesh(new THREE.BoxGeometry(2.0, 2.4, 0.1), mats.toon('#a6e3d0'));
          door.position.set(kx, 0, 0.62);
          cab.add(door);
          const knob = backdropMesh(new THREE.SphereGeometry(0.12, 8, 6), mats.toon('#ffd836'));
          knob.position.set(kx > 0 ? kx - 0.7 : kx + 0.7, -0.6, 0.72);
          cab.add(knob);
        }
        onWall(cab, deg, 9.2);
      }
      const clock = backdropMesh(new THREE.CylinderGeometry(1.1, 1.1, 0.2, 20), mats.toon('#ffffff', { tex: 'clockFace' }));
      clock.rotation.x = Math.PI / 2;
      const clockG = new THREE.Group();
      clockG.add(clock);
      onWall(clockG, 180, 12.0);
    } else {
      windowAt(162, 7.2, 4.4, 4.8);
      windowAt(198, 7.2, 4.4, 4.8);
      const frameCols = ['#4cc9f0', '#ffd166', '#ff4d6d', '#80ed99'];
      [[138, 6.4, 2.6, 3.2], [180, 8.0, 3.4, 2.4], [222, 6.4, 2.6, 3.2], [180, 5.2, 1.6, 1.6]].forEach(([deg, y, w, h], i) => {
        const g = new THREE.Group();
        g.add(backdropMesh(new THREE.BoxGeometry(w + 0.4, h + 0.4, 0.18), mats.toon('#d9a441')));
        const art = backdropMesh(new THREE.PlaneGeometry(w, h), mats.toon(frameCols[i % frameCols.length]!));
        art.position.z = 0.1;
        g.add(art);
        const blob = backdropMesh(new THREE.CircleGeometry(Math.min(w, h) * 0.28, 14), mats.toon('#fff5e6'));
        blob.position.set(w * 0.12, -h * 0.08, 0.12);
        g.add(blob);
        onWall(g, deg, y);
      });
    }
  } else if (isLinear) {
    // Upper wall behind the stage's own back wall, from the floor to well above any shot.
    const wall = (z: number, col: string) => add(new THREE.BoxGeometry(70, 30, 0.3), mats.toon(col), 0, 15, z);
    switch (locale) {
      case 'office': {
        wall(-8.25, '#b9c8dc');
        add(new THREE.BoxGeometry(70, 0.5, 0.5), mats.toon('#3b4e73'), 0, 5.6, -7.9);
        for (const wx of [-15, -7.5, 0, 7.5, 15]) {
          add(new THREE.BoxGeometry(6.0, 4.2, 0.2), mats.toon('#eef3fa'), wx, 9.0, -8.0);
          add(new THREE.PlaneGeometry(5.4, 3.6), mats.toon('#9fd8ff', { emissive: '#bfe9ff', emissiveIntensity: 0.3 }), wx, 9.0, -7.88);
          for (let b = 0; b < 4; b++) {
            const bh = 0.9 + ((b * 7 + Math.round(wx)) % 5) * 0.35;
            add(new THREE.BoxGeometry(1.1, bh, 0.05), mats.toon('#7aa0c8'), wx - 2.0 + b * 1.35, 7.2 + bh / 2, -7.84);
          }
          add(new THREE.BoxGeometry(0.16, 3.6, 0.08), mats.toon('#eef3fa'), wx, 9.0, -7.8);
        }
        add(new THREE.BoxGeometry(70, 0.6, 1.2), mats.toon('#e8eef6'), 0, 11.6, -7.6);
        break;
      }
      case 'kitchen': {
        wall(-7.65, '#ffe9c9');
        add(new THREE.BoxGeometry(70, 1.6, 0.4), mats.toon('#cdeefa'), 0, 6.2, -7.3);
        for (const cx of [-13.5, -9, -4.5, 4.5, 9, 13.5]) {
          add(new THREE.BoxGeometry(4.2, 2.6, 1.1), mats.toon('#7fd1b9'), cx, 8.6, -7.0);
          add(new THREE.SphereGeometry(0.12, 8, 6), mats.toon('#ffd836'), cx + 1.4, 7.8, -6.4);
        }
        add(new THREE.BoxGeometry(4.2, 3.2, 0.2), mats.toon('#ffffff'), 0, 8.6, -7.35);
        add(new THREE.PlaneGeometry(3.7, 2.7), mats.toon('#9fdcff', { emissive: '#bfe9ff', emissiveIntensity: 0.35 }), 0, 8.6, -7.22);
        break;
      }
      case 'laundry': {
        wall(-8.25, '#d6f6ff');
        add(new THREE.BoxGeometry(70, 0.5, 0.4), mats.toon('#66e0ff'), 0, 6.6, -7.9);
        for (const wx of [-12, -4, 4, 12]) {
          add(new THREE.BoxGeometry(5.0, 2.6, 0.2), mats.toon('#ffffff'), wx, 9.2, -8.0);
          add(new THREE.PlaneGeometry(4.5, 2.1), mats.toon('#fff7b8', { emissive: '#ffe680', emissiveIntensity: 0.35 }), wx, 9.2, -7.88);
        }
        break;
      }
      default:
        break;
    }
  }
  if (back.children.length) group.add(back);
}

/** Floor vignette: a fogless, unlit decal that darkens the floor away from the play area (an ellipse in world XZ),
 *  so the action reads as lit and the edges recede. Alpha = strength x smoothstep(inner, outer, ellipse distance). */
function floorVignetteMaterial(cx: number, cz: number, rx: number, rz: number, inner: number, outer: number, strength: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#2a1442') },
      uEll: { value: new THREE.Vector4(cx, cz, rx, rz) },
      uBand: { value: new THREE.Vector3(inner, outer, strength) },
    },
    vertexShader: `
      varying vec2 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec4 uEll;
      uniform vec3 uBand;
      varying vec2 vW;
      void main() {
        float d = length((vW - uEll.xy) / uEll.zw);
        gl_FragColor = vec4(uColor, uBand.z * smoothstep(uBand.x, uBand.y, d));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

/** Soft light beam for open cones whose apex is the lamp (uv.y = 1 at the apex): bright at the source, fading to
 *  nothing toward the far end and at the silhouette, so a beam meeting the floor or a crowd leaves no hard band.
 *  Cached per colour/strength; unlit and fogless. */
const beamCache = new Map<string, THREE.ShaderMaterial>();
function beamMaterial(color: string, strength = 0.35): THREE.ShaderMaterial {
  const key = `${color}|${strength}`;
  let m = beamCache.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
      vertexShader: `
        varying float vV;
        varying float vFacing;
        void main() {
          vV = uv.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 n = normalize(normalMatrix * normal);
          vFacing = abs(dot(n, normalize(-mv.xyz)));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uStrength;
        varying float vV;
        varying float vFacing;
        void main() {
          float a = uStrength * pow(clamp(vV, 0.0, 1.0), 1.4) * smoothstep(0.05, 0.7, vFacing);
          gl_FragColor = vec4(uColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    beamCache.set(key, m);
  }
  return m;
}

/** A soft round pool of light for the floor under a beam (radial alpha falloff on a CircleGeometry). */
const poolCache = new Map<string, THREE.ShaderMaterial>();
function lightPoolMaterial(color: string, strength = 0.4): THREE.ShaderMaterial {
  const key = `${color}|${strength}`;
  let m = poolCache.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          gl_FragColor = vec4(uColor, uStrength * (1.0 - smoothstep(0.15, 1.0, d)));
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    poolCache.set(key, m);
  }
  return m;
}
function lightPool(color: string, r: number, x: number, z: number, strength = 0.4): THREE.Mesh {
  const pool = new THREE.Mesh(new THREE.CircleGeometry(r, 32), lightPoolMaterial(color, strength));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(x, 0.03, z);
  pool.name = 'trail';
  pool.renderOrder = 2;
  return pool;
}

/** Crowd seats along an arc of a turntable stage (angle as in placeRing: x = cos a * r, z = sin a * r), facing the middle. */
function arcSeats(n: number, r: number, a0: number, a1: number, y: number, extra: Partial<CrowdSeat> = {}, jitter = 0): CrowdSeat[] {
  const out: CrowdSeat[] = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n + (jitter ? Math.sin(i * 12.9898) * jitter : 0);
    const rr = r + (jitter ? Math.cos(i * 7.233) * jitter * 4 : 0);
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    out.push({ x, y, z, yaw: Math.atan2(-x, -z), ...extra });
  }
  return out;
}

/** A curved riser (annular sector) for turntable bleachers, top at `top`. */
function arcRiser(r0: number, r1: number, a0: number, a1: number, top: number, mat: THREE.Material): THREE.Mesh {
  const shape = new THREE.Shape();
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const v = new THREE.Vector2(Math.cos(a) * r1, -Math.sin(a) * r1);
    if (i === 0) shape.moveTo(v.x, v.y);
    else shape.lineTo(v.x, v.y);
  }
  for (let i = steps; i >= 0; i--) {
    const a = a0 + ((a1 - a0) * i) / steps;
    shape.lineTo(Math.cos(a) * r0, -Math.sin(a) * r0);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, mat);
}

function buildLocaleScenery(
  locale: LocaleId,
  mats: MatFactory,
): {
  group: THREE.Group;
  spinParts: THREE.Object3D[];
  swayParts: Array<{ obj: THREE.Object3D; phase: number }>;
  hopParts: Array<{ obj: THREE.Object3D; baseY: number; phase: number }>;
  drifters: DrifterVignette[];
  caustics: THREE.Mesh[];
  alertMats: THREE.MeshToonMaterial[];
  crowds: Crowd[];
} {
  const group = new THREE.Group();
  const spinParts: THREE.Object3D[] = [];
  const swayParts: Array<{ obj: THREE.Object3D; phase: number }> = [];
  const hopParts: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  const drifters: DrifterVignette[] = [];
  const caustics: THREE.Mesh[] = [];
  const alertMats: THREE.MeshToonMaterial[] = [];
  /** Instanced crowds (people.ts) ink themselves, so they join after the ink pass. */
  const crowds: Crowd[] = [];

  const placeRing = (
    count: number,
    radius: number,
    builder: (i: number, angle: number) => THREE.Object3D,
    phaseOffset = 0.18,
  ) => {
    for (let i = 0; i < count; i++) {
      const a = (i * Math.PI * 2) / count + phaseOffset;
      const obj = builder(i, a);
      obj.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
      obj.rotation.y = -a - Math.PI / 2;
      group.add(obj);
    }
  };

  switch (locale) {
    case 'carnival': {
      // Striped big-top circus tents (with striped CanvasTexture!), stalls, pennant poles & Ferris Wheel!
      placeRing(12, 14.6, (i) => {
        const g = new THREE.Group();
        if (i % 3 === 0) {
          const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.9, 2.2, 14), mats.toon('#fff6e0'));
          wall.position.y = 1.1;
          g.add(wall);
          const roof = new THREE.Mesh(
            new THREE.ConeGeometry(2.25, 2.2, 14),
            mats.toon('#ffffff', { tex: 'carnivalTent' }),
          );
          roof.position.y = 3.25;
          g.add(roof);
          const flag = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.36, 0.08), mats.toon('#ffd836'));
          flag.position.set(0.35, 4.5, 0);
          g.add(flag);
        } else if (i % 3 === 1) {
          const stall = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.95, 1.6), mats.toon('#ff9500'));
          stall.position.y = 0.98;
          g.add(stall);
          const windowOpen = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 0.12), mats.toon('#2d1b4e'));
          windowOpen.position.set(0, 1.25, 0.8);
          g.add(windowOpen);
          const awning = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, 0.52, 1.95),
            mats.toon('#ffffff', { tex: 'carnivalTent' }),
          );
          awning.position.y = 2.2;
          g.add(awning);
        } else {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.8, 8), mats.toon('#ffffff'));
          pole.position.y = 1.9;
          g.add(pole);
          ['#ff3b6b', '#00d9ff', '#ffd836'].forEach((col, bi) => {
            const bl = new THREE.Mesh(new THREE.SphereGeometry(0.44, 10, 8), mats.toon(col));
            bl.position.set((bi - 1) * 0.48, 4.0 + (bi === 1 ? 0.35 : 0), 0);
            g.add(bl);
          });
          swayParts.push({ obj: g, phase: i });
        }
        return g;
      });

      const ferris = new THREE.Group();
      ferris.position.set(0, 0, -17.5);
      const legMat = mats.toon('#ffffff');
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 9.6, 8), legMat);
        leg.position.set(sx * 2.4, 4.4, 0);
        leg.rotation.z = sx * 0.25;
        ferris.add(leg);
      }
      const wheel = new THREE.Group();
      wheel.position.set(0, 8.2, 0.5);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.26, 8, 28), mats.toon('#ffd836'));
      wheel.add(rim);
      const gCols = ['#ff3b6b', '#00e5ff', '#b4ff39', '#ff9500', '#c75bff', '#ff49d1'];
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI * 2) / 12;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 11.2, 6), legMat);
        spoke.rotation.z = a;
        wheel.add(spoke);
        const car = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 1.0), mats.toon(gCols[i % gCols.length]!));
        car.position.set(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 0.35);
        wheel.add(car);
      }
      ferris.add(wheel);
      spinParts.push(wheel);
      group.add(ferris);
      break;
    }

    case 'cityscape': {
      // Dense pastel Katamari skyline with inward-facing lit windows, striped storefront awnings, traffic lights & trees!
      const bColors = ['#ff85a2', '#70d6ff', '#ffd670', '#a0e7a0', '#c8a2ff', '#ff9e6d'];
      placeRing(16, 14.8, (i) => {
        const g = new THREE.Group();
        if (i % 4 === 2) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 3.8, 8), mats.toon('#394257'));
          pole.position.y = 1.9;
          g.add(pole);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.5, 0.52), mats.toon('#232836'));
          box.position.y = 3.6;
          g.add(box);
          ['#ff2e44', '#ffd836', '#2de2a6'].forEach((col, li) => {
            const light = new THREE.Mesh(new THREE.SphereGeometry(0.17, 8, 8), mats.toon(col, { emissive: col, emissiveIntensity: 0.7 }));
            light.position.set(0, 4.02 - li * 0.42, 0.27);
            g.add(light);
          });
        } else if (i % 4 === 3) {
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 2.0, 8), mats.toon('#8c532b'));
          trunk.position.y = 1.0;
          g.add(trunk);
          const crown = new THREE.Mesh(new THREE.SphereGeometry(1.4, 12, 10), mats.toon('#35cc5c'));
          crown.position.y = 2.95;
          g.add(crown);
          swayParts.push({ obj: crown, phase: i * 0.8 });
        } else {
          const h = 4.0 + (i % 4) * 1.4;
          const w = 2.5 + (i % 2) * 0.7;
          const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, 2.4), mats.toon(bColors[i % bColors.length]!));
          bldg.position.y = h / 2;
          g.add(bldg);
          const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.22, 0.3, 2.6), mats.toon('#ffffff'));
          roof.position.y = h + 0.15;
          g.add(roof);
          // Storefront awning on ground floor!
          const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.35, 0.7), mats.toon(i % 2 === 0 ? '#ff3b5c' : '#2b9eff'));
          awning.position.set(0, 1.25, 1.4);
          g.add(awning);
          const rows = Math.floor((h - 1.2) / 1.1);
          for (let r = 0; r < rows; r++) {
            for (const wx of [-0.58, 0.58]) {
              const win = new THREE.Mesh(
                new THREE.BoxGeometry(0.56, 0.56, 0.08),
                mats.toon('#fff9c4', { emissive: '#ffdf6b', emissiveIntensity: 0.32 }),
              );
              win.position.set(wx, 2.0 + r * 1.1, 1.22);
              g.add(win);
            }
          }
          if (i % 3 === 0) {
            const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.92, 10), mats.toon('#c48c58'));
            tank.position.set(0.4, h + 0.86, 0);
            g.add(tank);
          }
        }
        return g;
      });

      // Elevated Skyline Monorail Train gliding smoothly around the pastel city perimeter!
      {
        const train = new THREE.Group();
        const coachCols = ['#00d9ff', '#ffffff', '#ff4da6'];
        for (let c = 0; c < 3; c++) {
          const car = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.92, 2.2), mats.toon(coachCols[c]!));
          car.position.set(0, 0, (c - 1) * 2.45);
          train.add(car);
          const win = new THREE.Mesh(
            new THREE.BoxGeometry(1.0, 0.36, 1.75),
            mats.toon('#fff599', { emissive: '#ffdf6b', emissiveIntensity: 0.6 }),
          );
          win.position.set(0, 0.14, (c - 1) * 2.45);
          train.add(win);
        }
        train.userData.baseY = 4.6;
        group.add(train);
        drifters.push({
          obj: train,
          radius: 13.4,
          baseAngle: -Math.PI * 0.4,
          speed: 0.24,
          bobPhase: 0.5,
        });
      }
      // Pedestrians on the sidewalk ring stopping to watch (a few kids, some looking up at the monorail).
      {
        const seats: CrowdSeat[] = [
          ...arcSeats(12, 12.5, -Math.PI + 0.2, -0.2, 0, {}, 0.07),
          ...arcSeats(5, 12.4, 0.35, 1.0, 0, {}, 0.06),
          ...arcSeats(5, 12.4, Math.PI - 1.0, Math.PI - 0.35, 0, {}, 0.06),
        ];
        seats.forEach((s, i) => {
          if (i % 5 === 2) s.lookUp = 0.5;
        });
        crowds.push(buildCrowd(mats, seats, 13));
      }
      break;
    }

    case 'kitchen': {
      placeRing(12, 14.3, (i) => {
        const g = new THREE.Group();
        if (i % 3 === 0) {
          const col = i % 2 === 0 ? '#ff6b8b' : '#4cc9f0';
          const mug = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.08, 2.35, 16), mats.toon(col));
          mug.position.y = 1.18;
          g.add(mug);
          const coffee = new THREE.Mesh(new THREE.CircleGeometry(1.06, 16), mats.toon('#4a2810'));
          coffee.rotation.x = -Math.PI / 2;
          coffee.position.y = 2.36;
          g.add(coffee);
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.19, 8, 14, Math.PI), mats.toon(col));
          handle.position.set(1.14, 1.22, 0);
          handle.rotation.z = -Math.PI / 2;
          g.add(handle);
        } else if (i % 3 === 1) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(1.65, 3.05, 1.65), mats.toon('#ffffff'));
          box.position.y = 1.52;
          g.add(box);
          const band = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.98, 1.7), mats.toon('#2b9eff'));
          band.position.y = 1.65;
          g.add(band);
          const gable = new THREE.Mesh(new THREE.ConeGeometry(1.18, 0.98, 4), mats.toon('#2b9eff'));
          gable.rotation.y = Math.PI / 4;
          gable.position.y = 3.5;
          g.add(gable);
        } else {
          const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 2.45, 14), mats.toon('#ffd166'));
          jar.position.y = 1.22;
          g.add(jar);
          const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.96, 0.96, 0.56, 14), mats.toon('#ff4a4a'));
          lid.position.y = 2.65;
          g.add(lid);
        }
        return g;
      });

      // ANIMATED HERO LANDMARKS: Bubbling Copper Soup Cauldron + Spinning Microwave Roast Chicken!
      {
        const cauldron = new THREE.Group();
        cauldron.position.set(-7.6, 0, -13.2);
        const pot = new THREE.Mesh(new THREE.SphereGeometry(1.75, 16, 12, 0, Math.PI * 2, Math.PI * 0.25, Math.PI * 0.75), mats.toon('#d96b27'));
        pot.position.y = 1.45;
        cauldron.add(pot);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.16, 8, 18), mats.toon('#ffd836'));
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 2.65;
        cauldron.add(rim);
        const soup = new THREE.Mesh(new THREE.CircleGeometry(1.36, 16), mats.toon('#ffbe1a', { emissive: '#ff8800', emissiveIntensity: 0.35 }));
        soup.rotation.x = -Math.PI / 2;
        soup.position.y = 2.62;
        cauldron.add(soup);
        for (let b = 0; b < 5; b++) {
          const ba = (b * Math.PI * 2) / 5;
          const bub = new THREE.Mesh(new THREE.SphereGeometry(0.24 + (b % 2) * 0.08, 10, 8), mats.toon('#fff599', { emissive: '#ffaa00', emissiveIntensity: 0.25 }));
          bub.position.set(Math.cos(ba) * 0.65, 2.72, Math.sin(ba) * 0.65);
          cauldron.add(bub);
          hopParts.push({ obj: bub, baseY: 2.72, phase: b * 1.3 });
        }
        group.add(cauldron);

        const mw = new THREE.Group();
        mw.position.set(7.6, 0, -13.2);
        mw.rotation.y = -0.45;
        const body = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.5, 2.2), mats.toon('#f5f7ff'));
        body.position.y = 1.25;
        mw.add(body);
        const doorWin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.75, 0.14), mats.toon('#ffe985', { emissive: '#ffaa00', emissiveIntensity: 0.45 }));
        doorWin.position.set(-0.4, 1.3, 1.08);
        mw.add(doorWin);
        const turnPivot = new THREE.Group();
        turnPivot.position.set(-0.4, 0.72, 1.35);
        turnPivot.userData.spinAxis = 'y';
        const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.1, 14), mats.toon('#c8ecff'));
        turnPivot.add(platter);
        const roast = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), mats.toon('#d97a2b'));
        roast.scale.set(1.25, 0.85, 0.9);
        roast.position.y = 0.36;
        turnPivot.add(roast);
        mw.add(turnPivot);
        spinParts.push(turnPivot);
        group.add(mw);
      }
      break;
    }

    case 'courtyard': {
      placeRing(12, 14.3, (i) => {
        const g = new THREE.Group();
        if (i % 3 === 0) {
          const red = mats.toon('#e82c3e');
          const dark = mats.toon('#1f222e');
          for (const sx of [-1.25, 1.25]) {
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.9, 10), red);
            p.position.set(sx, 1.95, 0);
            g.add(p);
          }
          const top = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.38, 0.52), dark);
          top.position.y = 4.0;
          g.add(top);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 0.36), red);
          bar.position.y = 3.25;
          g.add(bar);
        } else if (i % 3 === 1) {
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 2.5, 8), mats.toon('#6e4429'));
          trunk.position.y = 1.25;
          g.add(trunk);
          const pinkA = mats.toon('#ff9ec4');
          const pinkB = mats.toon('#ffc4dc');
          const canopy = new THREE.Group();
          canopy.position.y = 3.3;
          for (const [px, py, pz, r] of [[0, 0.25, 0, 1.5], [-1.1, -0.2, 0.4, 1.1], [1.1, -0.1, -0.3, 1.15]] as const) {
            const b = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), px === 0 ? pinkA : pinkB);
            b.position.set(px, py, pz);
            canopy.add(b);
          }
          g.add(canopy);
          swayParts.push({ obj: canopy, phase: i });
        } else {
          // Traditional stone garden lantern (Toro) + warm glowing window!
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 1.4, 6), mats.toon('#b0b5bf'));
          base.position.y = 0.7;
          g.add(base);
          const glow = new THREE.Mesh(
            new THREE.BoxGeometry(0.68, 0.68, 0.68),
            mats.toon('#ffe985', { emissive: '#ffaa00', emissiveIntensity: 0.6 }),
          );
          glow.position.y = 1.75;
          g.add(glow);
          const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.65, 6), mats.toon('#939aa8'));
          roof.position.y = 2.4;
          g.add(roof);
        }
        return g;
      });

      // Tranquil Zen Koi Pond with 2 bright orange/white Koi fish circling smoothly + waving Calico Cat!
      {
        const pond = new THREE.Group();
        pond.position.set(-10.4, 0.08, -10.8);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.34, 8, 18), mats.toon('#8c929e'));
        rim.rotation.x = Math.PI / 2;
        pond.add(rim);
        const water = new THREE.Mesh(
          new THREE.CircleGeometry(2.25, 18),
          mats.toon('#29c8e6', { emissive: '#0088aa', emissiveIntensity: 0.2 }),
        );
        water.rotation.x = -Math.PI / 2;
        water.position.y = 0.06;
        pond.add(water);
        const koiPivot = new THREE.Group();
        koiPivot.userData.spinAxis = 'y';
        for (const [ang, col] of [[0, '#ff6a1a'], [Math.PI, '#ffffff']] as const) {
          const koi = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.56, 6, 8), mats.toon(col));
          koi.rotation.x = Math.PI / 2;
          koi.position.set(Math.cos(ang) * 1.15, 0.14, Math.sin(ang) * 1.15);
          koi.rotation.y = -ang;
          koiPivot.add(koi);
        }
        pond.add(koiPivot);
        spinParts.push(koiPivot);

        // Cute Maneki-Neko Calico Cat perched beside the pond waving its paw!
        const cat = new THREE.Group();
        cat.position.set(2.55, 0.15, 0.9);
        const cBody = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), mats.toon('#fff5e6'));
        cBody.scale.set(0.95, 1.15, 0.95);
        cBody.position.y = 0.65;
        cat.add(cBody);
        const cHead = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), mats.toon('#fff5e6'));
        cHead.position.y = 1.48;
        cat.add(cHead);
        for (const sx of [-0.28, 0.28]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.36, 4), mats.toon(sx < 0 ? '#ff7b2b' : '#262028'));
          ear.position.set(sx, 1.96, 0);
          cat.add(ear);
        }
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.08, 6, 12), mats.toon('#ff2442'));
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 1.12;
        cat.add(collar);
        const paw = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.36, 6, 8), mats.toon('#ff7b2b'));
        paw.position.set(0.45, 1.38, 0.32);
        cat.add(paw);
        swayParts.push({ obj: paw, phase: 0.4 });
        pond.add(cat);
        group.add(pond);
      }
      // A five-storey pagoda on the skyline behind the garden, with bamboo groves between the ring props.
      {
        const pagoda = new THREE.Group();
        pagoda.position.set(3.5, 0, -20);
        const wall = mats.toon('#fff1dc');
        const roofMat = mats.toon('#2f3346');
        const trim = mats.toon('#e82c3e');
        for (let tier = 0; tier < 5; tier++) {
          const w = 3.4 - tier * 0.45;
          const y0 = tier * 1.75;
          const body = new THREE.Mesh(new THREE.BoxGeometry(w, 1.3, w), wall);
          body.position.y = y0 + 0.65;
          pagoda.add(body);
          const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.22, w + 0.08), trim);
          band.position.y = y0 + 1.2;
          pagoda.add(band);
          const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.95, 0.7, 4, 1), roofMat);
          roof.rotation.y = Math.PI / 4;
          roof.scale.set(1, 1, 1);
          roof.position.y = y0 + 1.6;
          pagoda.add(roof);
        }
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 1.6, 6), mats.toon('#ffd836'));
        spire.position.y = 5 * 1.75 + 0.6;
        pagoda.add(spire);
        group.add(pagoda);
        const stalks: THREE.BufferGeometry[] = [];
        const leaves: THREE.BufferGeometry[] = [];
        for (const a of [-2.55, -1.85, -1.3, -0.6, 0.15, 3.0]) {
          const cx = Math.cos(a) * 16.6;
          const cz = Math.sin(a) * 16.6;
          for (let k = 0; k < 6; k++) {
            const h = 3.6 + ((k * 37) % 5) * 0.45;
            const ox = cx + Math.cos(k * 2.4) * 0.6;
            const oz = cz + Math.sin(k * 2.4) * 0.6;
            const stalk = new THREE.CylinderGeometry(0.09, 0.11, h, 6);
            stalk.translate(ox, h / 2, oz);
            stalks.push(stalk);
            const tuft = new THREE.SphereGeometry(0.55, 7, 5);
            tuft.scale(1, 0.55, 1);
            tuft.translate(ox, h + 0.05, oz);
            leaves.push(tuft);
          }
        }
        group.add(new THREE.Mesh(mergeGeometries(stalks)!, mats.toon('#7fbf4d')));
        group.add(new THREE.Mesh(mergeGeometries(leaves)!, mats.toon('#3fa34d')));
      }
      // Garden visitors watching the duel, some in sun hats.
      {
        const seats: CrowdSeat[] = [...arcSeats(9, 12.3, -Math.PI + 0.35, -0.35, 0, {}, 0.08), ...arcSeats(3, 12.2, 0.4, 0.9, 0, {}, 0.05), ...arcSeats(3, 12.2, Math.PI - 0.9, Math.PI - 0.4, 0, {}, 0.05)];
        seats.forEach((s, i) => {
          if (i % 3 === 0) s.look = { hat: 'sun', hatColor: i % 2 ? '#f2d9a0' : '#ffffff' };
        });
        crowds.push(buildCrowd(mats, seats, 17));
      }
      break;
    }

    case 'poolside': {
      // Dynamic translucent water caustic rings shimmering lazily across the pool surface!
      for (let c = 0; c < 4; c++) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(2.6 + c * 2.1, 2.85 + c * 2.1, 32),
          new THREE.MeshBasicMaterial({
            color: '#dffbff',
            transparent: true,
            opacity: 0.28,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        ring.name = 'trail';
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.045 + c * 0.004;
        ring.userData.causticIdx = c;
        group.add(ring);
        caustics.push(ring);
      }

      // Floating red-and-white swim-lane divider buoys circling the outer pool water!
      for (let b = 0; b < 24; b++) {
        const a = (b * Math.PI * 2) / 24;
        const buoy = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.24, 0.65, 10),
          mats.toon(b % 2 === 0 ? '#ff3355' : '#ffffff'),
        );
        buoy.rotation.z = Math.PI / 2;
        buoy.rotation.y = -a;
        buoy.position.set(Math.cos(a) * 12.6, 0.14, Math.sin(a) * 12.6);
        group.add(buoy);
      }

      // Solid poolside deck structures (lifeguard tower, striped cabanas, diving board — NO jittery wiggling!)
      // Sand islands under the lifeguard chair, palms and parasols so nothing stands on open water.
      {
        const isles: THREE.BufferGeometry[] = [];
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI * 2) / 8 + 0.18;
          const isle = new THREE.CylinderGeometry(2.3, 2.6, 0.32, 18);
          isle.scale(1, 1, 0.8);
          isle.rotateY(-a);
          isle.translate(Math.cos(a) * 16.2, 0.1, Math.sin(a) * 16.2);
          isles.push(isle);
        }
        group.add(new THREE.Mesh(mergeGeometries(isles)!, mats.toon('#ffe0a3')));
      }
      placeRing(8, 16.2, (i) => {
        const g = new THREE.Group();
        if (i === 0) {
          // Classic Elevated Lifeguard Chair Tower + red rescue buoy!
          for (const [lx, lz] of [[-0.65, -0.65], [0.65, -0.65], [-0.65, 0.65], [0.65, 0.65]] as const) {
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 3.2, 8), mats.toon('#ffffff'));
            leg.position.set(lx, 1.6, lz);
            g.add(leg);
          }
          const deck = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.25, 2.1), mats.toon('#fff5e6'));
          deck.position.y = 3.1;
          g.add(deck);
          const chairBack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.25, 0.18), mats.toon('#ff2e44'));
          chairBack.position.set(0, 3.85, -0.75);
          g.add(chairBack);
          const lifeRing = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 8, 16), mats.toon('#ff2e44'));
          lifeRing.position.set(1.12, 2.5, 0);
          lifeRing.rotation.y = Math.PI / 2;
          g.add(lifeRing);
        } else if (i % 2 === 0) {
          // Crisp Striped Poolside Cabana Umbrella + Lounge Chair
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3.4, 8), mats.toon('#fff5d6'));
          pole.position.y = 1.7;
          g.add(pole);
          const top = new THREE.Mesh(
            new THREE.ConeGeometry(2.2, 0.95, 10),
            mats.toon(i % 4 === 0 ? '#ff3b6b' : '#ffd836'),
          );
          top.position.y = 3.4;
          g.add(top);
          const lounger = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 2.2), mats.toon('#ffffff'));
          lounger.position.set(1.1, 0.45, 0.4);
          g.add(lounger);
          const towel = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.06, 1.6), mats.toon('#2de2a6'));
          towel.position.set(1.1, 0.58, 0.45);
          g.add(towel);
        } else {
          // Tropical Palm Tree leaning over the pool deck!
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 4.2, 8), mats.toon('#a86832'));
          trunk.position.y = 2.0;
          trunk.rotation.z = 0.14;
          g.add(trunk);
          for (let f = 0; f < 6; f++) {
            const fa = (f * Math.PI * 2) / 6;
            const frond = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.3, 5), mats.toon('#2ed962'));
            frond.position.set(-0.28 + Math.cos(fa) * 1.05, 4.05, Math.sin(fa) * 1.05);
            frond.rotation.set(Math.sin(fa) * 1.15, 0, -Math.cos(fa) * 1.15);
            g.add(frond);
          }
        }
        return g;
      });

      // Swimmers bobbing waist-deep in the water around the deck, cheering the big hits.
      crowds.push(buildCrowd(mats, [...arcSeats(9, 13.4, -Math.PI + 0.3, -0.3, -0.85, {}, 0.09), ...arcSeats(3, 13.3, 0.5, 1.1, -0.85, {}, 0.06), ...arcSeats(3, 13.3, Math.PI - 1.1, Math.PI - 0.5, -0.85, {}, 0.06)], 43));

      // STAR BACKGROUND VIGNETTE: Cartoon Swimmer lounging in a giant pink-and-white striped donut floaty,
      // drifting lazily around the pool water, kicking feet, and periodically sipping a coconut tiki drink!
      {
        const loungerGrp = new THREE.Group();
        const skinMat = mats.toon('#ffc79e');
        const swimMat = mats.toon('#2b9eff');
        const floatPink = mats.toon('#ff49a8');
        const whiteMat = mats.toon('#ffffff');

        // Giant striped donut floaty ring
        const tube = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.46, 12, 24), floatPink);
        tube.rotation.x = Math.PI / 2;
        tube.position.y = 0.38;
        loungerGrp.add(tube);
        for (let s = 0; s < 4; s++) {
          const sa = (s * Math.PI) / 2;
          const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.075, 8, 12), whiteMat);
          stripe.position.set(Math.cos(sa) * 1.25, 0.38, Math.sin(sa) * 1.25);
          stripe.rotation.y = -sa;
          loungerGrp.add(stripe);
        }

        // Reclining swimmer torso & trunks nestled right in the floaty ring
        const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.62, 8, 12), skinMat);
        torso.rotation.x = -0.78;
        torso.position.set(0, 0.72, -0.18);
        loungerGrp.add(torso);
        const trunks = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 0.42, 12), swimMat);
        trunks.rotation.x = -0.88;
        trunks.position.set(0, 0.52, 0.22);
        loungerGrp.add(trunks);

        // Relaxed head resting back on the tube rim + dark sunglasses + sunhat/hair!
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), skinMat);
        head.position.set(0, 1.18, -0.62);
        loungerGrp.add(head);
        const hair = new THREE.Mesh(
          new THREE.SphereGeometry(0.38, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
          mats.toon('#3b2216'),
        );
        hair.position.set(0, 1.24, -0.68);
        loungerGrp.add(hair);
        const shades = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.14), mats.toon('#161624'));
        shades.position.set(0, 1.22, -0.32);
        loungerGrp.add(shades);

        // Relaxed left arm draped casually over the floaty rim
        const restArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.58, 6, 8), skinMat);
        restArm.rotation.z = 1.1;
        restArm.position.set(-0.78, 0.86, -0.25);
        loungerGrp.add(restArm);

        // Articulated RIGHT ARM holding a Coconut Tiki Drink (with straw & little yellow umbrella) that raises to SIP!
        const sipArm = new THREE.Group();
        sipArm.position.set(0.52, 0.88, -0.22);
        const upperSip = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.52, 6, 8), skinMat);
        upperSip.position.set(0.26, 0.08, 0.14);
        upperSip.rotation.z = -0.75;
        sipArm.add(upperSip);
        // Coconut Tiki Cup + striped straw + tiny cocktail umbrella!
        const coconut = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), mats.toon('#7a451c'));
        coconut.scale.set(1.0, 1.15, 1.0);
        coconut.position.set(0.42, 0.36, 0.22);
        sipArm.add(coconut);
        const tikiRim = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 10), mats.toon('#ffe066'));
        tikiRim.position.set(0.42, 0.56, 0.22);
        sipArm.add(tikiRim);
        const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), mats.toon('#ff3b7d'));
        straw.position.set(0.36, 0.72, 0.18);
        straw.rotation.z = 0.25;
        sipArm.add(straw);
        const umbStick = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), mats.toon('#fff0cc'));
        umbStick.position.set(0.5, 0.7, 0.24);
        umbStick.rotation.z = -0.28;
        sipArm.add(umbStick);
        const umbTop = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.12, 8), mats.toon('#ffd836'));
        umbTop.position.set(0.55, 0.86, 0.24);
        umbTop.rotation.z = -0.28;
        sipArm.add(umbTop);
        loungerGrp.add(sipArm);

        // Kicking legs dangling over the front rim of the donut floaty!
        const footL = new THREE.Group();
        footL.position.set(-0.24, 0.58, 0.75);
        const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.55, 6, 8), skinMat);
        legL.rotation.x = 0.72;
        legL.position.set(0, -0.05, 0.28);
        footL.add(legL);
        loungerGrp.add(footL);

        const footR = new THREE.Group();
        footR.position.set(0.24, 0.58, 0.75);
        const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.55, 6, 8), skinMat);
        legR.rotation.x = 0.72;
        legR.position.set(0, -0.05, 0.28);
        footR.add(legR);
        loungerGrp.add(footR);

        loungerGrp.scale.setScalar(1.22);
        group.add(loungerGrp);
        drifters.push({
          obj: loungerGrp,
          radius: 13.9,
          baseAngle: -Math.PI * 0.72,
          speed: 0.085,
          bobPhase: 0,
          sipArm,
          footL,
          footR,
        });
      }

      // Second drifting companion: Giant Pink Flamingo Pool Floaty drifting on the opposite side!
      {
        const flamGrp = new THREE.Group();
        const flamMat = mats.toon('#ff66b2');
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.36, 10, 20), flamMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.32;
        flamGrp.add(ring);
        const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 1.05, 6, 10), flamMat);
        neck.position.set(0, 1.05, 0.92);
        neck.rotation.x = 0.25;
        flamGrp.add(neck);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), flamMat);
        head.position.set(0, 1.65, 1.12);
        flamGrp.add(head);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.38, 6), mats.toon('#1a1a24'));
        beak.rotation.x = Math.PI * 0.72;
        beak.position.set(0, 1.56, 1.38);
        flamGrp.add(beak);
        for (const sx of [-1.05, 1.05]) {
          const wing = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), flamMat);
          wing.scale.set(0.35, 0.65, 1.1);
          wing.position.set(sx, 0.56, 0);
          flamGrp.add(wing);
        }
        group.add(flamGrp);
        drifters.push({
          obj: flamGrp,
          radius: 14.2,
          baseAngle: Math.PI * 0.24,
          speed: -0.065,
          bobPhase: 2.2,
        });
      }
      break;
    }

    case 'alley': {
      // Cosmic 1980s Bowling Alley concourse: neon arches, loaded ball-return racks & glowing CRT scoreboards!
      placeRing(12, 14.3, (i) => {
        const g = new THREE.Group();
        if (i % 3 === 0) {
          const col = i % 6 === 0 ? '#00f0ff' : '#ff2bd6';
          const arch = new THREE.Mesh(
            new THREE.TorusGeometry(2.0, 0.25, 8, 18, Math.PI),
            mats.toon(col, { emissive: col, emissiveIntensity: 0.72 }),
          );
          arch.position.y = 1.6;
          g.add(arch);
        } else if (i % 3 === 1) {
          // Bowling Ball Return Rack loaded with 4 colorful bowling balls!
          const rack = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.05, 1.0), mats.toon('#252a3f'));
          rack.position.y = 0.55;
          g.add(rack);
          const rackTop = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.14, 1.08), mats.toon('#00f0ff', { emissive: '#00b8ff', emissiveIntensity: 0.45 }));
          rackTop.position.y = 1.08;
          g.add(rackTop);
          const bCols = ['#ff2bd6', '#00f0ff', '#ffd836', '#39ff7a'];
          bCols.forEach((bc, bi) => {
            const b = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mats.toon(bc));
            b.position.set(-0.9 + bi * 0.6, 1.44, 0);
            g.add(b);
          });
        } else {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 2.8, 8), mats.toon('#35394f'));
          pole.position.y = 1.4;
          g.add(pole);
          const tv = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.45, 1.1), mats.toon('#232638'));
          tv.position.y = 3.1;
          g.add(tv);
          const screen = new THREE.Mesh(
            new THREE.BoxGeometry(1.82, 1.1, 0.08),
            mats.toon('#7df9ff', { emissive: '#00d9ff', emissiveIntensity: 0.65 }),
          );
          screen.position.set(0, 3.1, 0.57);
          g.add(screen);
        }
        return g;
      });

      // ANIMATED HERO LANDMARKS: Flashing Retro STRIKE! Marquee Arch + Rolling Neon Bowling Ball Return Rail!
      {
        const marquee = new THREE.Group();
        marquee.position.set(0, 0, -12.8);
        for (const sx of [-3.8, 3.8]) {
          const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 3.0, 10), mats.toon('#252a3f'));
          pillar.position.set(sx, 1.5, 0);
          marquee.add(pillar);
        }
        const signBoard = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.55, 0.52), mats.toon('#1b1140'));
        signBoard.position.y = 2.75;
        marquee.add(signBoard);
        const glowMat = new THREE.MeshToonMaterial({ color: '#ff2bd6', emissive: '#ff00cc', emissiveIntensity: 0.85 });
        alertMats.push(glowMat);
        const signTrim = new THREE.Mesh(new THREE.BoxGeometry(7.7, 1.12, 0.58), glowMat);
        signTrim.position.y = 2.75;
        marquee.add(signTrim);
        for (let b = 0; b < 7; b++) {
          const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.7 }));
          star.position.set(-3.15 + b * 1.05, 3.72, 0.25);
          marquee.add(star);
          spinParts.push(star);
        }
        group.add(marquee);

        // Elevated Neon Ball-Return Rail with a bowling ball bouncing smoothly along the track!
        const rail = new THREE.Group();
        rail.position.set(-9.5, 0, -10.5);
        rail.rotation.y = 0.62;
        const railBeam = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.26, 0.8), mats.toon('#252a3f'));
        railBeam.position.y = 1.6;
        rail.add(railBeam);
        const rollBall = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), mats.toon('#ffffff', { tex: 'bowlingBall' }));
        rollBall.userData.keepCustomMat = true;
        rollBall.position.set(0, 2.25, 0);
        rail.add(rollBall);
        spinParts.push(rollBall);
        hopParts.push({ obj: rollBall, baseY: 2.25, phase: 0.8 });
        group.add(rail);
      }
      break;
    }

    case 'harbor': {
      // Weathered pier pilings + brass caps + sagging mooring ropes circling the boardwalk rim!
      const pilingR = 12.15;
      const pilingCount = 18;
      for (let i = 0; i < pilingCount; i++) {
        const a = (i * Math.PI * 2) / pilingCount;
        const px = Math.cos(a) * pilingR;
        const pz = Math.sin(a) * pilingR;
        const post = new THREE.Group();
        post.position.set(px, 0, pz);
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 1.55, 10), mats.toon('#5e3b1e'));
        log.position.y = 0.6;
        post.add(log);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.14, 10), mats.toon('#ffd026'));
        cap.position.y = 1.38;
        post.add(cap);
        group.add(post);

        // Thick nautical mooring rope linking adjacent pilings
        const a2 = ((i + 1) * Math.PI * 2) / pilingCount;
        const p1 = new THREE.Vector3(px, 1.15, pz);
        const p2 = new THREE.Vector3(Math.cos(a2) * pilingR, 1.15, Math.sin(a2) * pilingR);
        const span = new THREE.Vector3().subVectors(p2, p1);
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, span.length(), 6), mats.toon('#e6c47a'));
        rope.position.copy(p1).addScaledVector(span, 0.5);
        rope.position.y -= 0.14;
        rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), span.clone().normalize());
        group.add(rope);
      }

      // HERO LANDMARK 1 (back-left horizon): Classic Striped Cartoon Lighthouse with rotating light beam!
      const lh = new THREE.Group();
      lh.position.set(-6.4, 0, -15.4);
      const rockBase = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 1), mats.toon('#6c7a8c'));
      rockBase.scale.set(1.2, 0.45, 1.1);
      rockBase.position.y = 0.3;
      lh.add(rockBase);
      for (let s = 0; s < 4; s++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.92 - s * 0.08, 1.0 - s * 0.08, 0.88, 16),
          mats.toon(s % 2 === 0 ? '#e82e41' : '#fff8ed'),
        );
        seg.position.y = 0.85 + s * 0.88;
        lh.add(seg);
      }
      const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 0.85, 0.22, 16), mats.toon('#252d42'));
      gallery.position.y = 4.02;
      lh.add(gallery);
      const lamp = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.78, 14),
        mats.toon('#fff599', { emissive: '#ffd836', emissiveIntensity: 0.95 }),
      );
      lamp.position.y = 4.52;
      lh.add(lamp);
      const dome = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.9, 14), mats.toon('#e82e41'));
      dome.position.y = 5.32;
      lh.add(dome);
      // Rotating lighthouse keeper beacon cone!
      const beamHub = new THREE.Group();
      beamHub.position.y = 4.52;
      beamHub.userData.spinAxis = 'y';
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(1.3, 6.2, 12, 1, true),
        mats.toon('#fff599', { emissive: '#ffe033', emissiveIntensity: 0.6, transparent: true, opacity: 0.25 }),
      );
      beam.name = 'trail';
      beam.rotation.z = -Math.PI / 2;
      beam.position.x = 3.2;
      beamHub.add(beam);
      lh.add(beamHub);
      spinParts.push(beamHub);
      group.add(lh);

      // HERO LANDMARK 2 (back-right horizon): Bobbing Cartoon Fishing Trawler Boat!
      const trawler = new THREE.Group();
      trawler.position.set(7.4, 0.25, -14.8);
      trawler.rotation.y = -0.35;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.15, 2.15), mats.toon('#1f3b6e'));
      hull.position.y = 0.65;
      trawler.add(hull);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(1.12, 1.65, 4), mats.toon('#1f3b6e'));
      bow.rotation.z = Math.PI / 2;
      bow.rotation.x = Math.PI / 4;
      bow.position.set(-2.9, 0.68, 0);
      trawler.add(bow);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(4.52, 0.26, 2.24), mats.toon('#ff3b5c'));
      trim.position.y = 1.05;
      trawler.add(trim);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.55, 1.65), mats.toon('#fff8ed'));
      cabin.position.set(0.65, 1.95, 0);
      trawler.add(cabin);
      const cabinRoof = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.22, 1.88), mats.toon('#2b9eff'));
      cabinRoof.position.set(0.65, 2.78, 0);
      trawler.add(cabinRoof);
      const windowGlass = new THREE.Mesh(
        new THREE.BoxGeometry(1.4, 0.55, 1.7),
        mats.toon('#7ceeff', { emissive: '#00c8ff', emissiveIntensity: 0.4 }),
      );
      windowGlass.position.set(0.65, 2.2, 0);
      trawler.add(windowGlass);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 1.25, 10), mats.toon('#ffd836'));
      stack.position.set(1.1, 3.4, 0);
      trawler.add(stack);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 3.6, 8), mats.toon('#8c532b'));
      mast.position.set(-1.1, 2.8, 0);
      trawler.add(mast);
      const lifeRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.1, 8, 14), mats.toon('#ff5522'));
      lifeRing.position.set(0.65, 1.55, 0.88);
      trawler.add(lifeRing);
      swayParts.push({ obj: trawler, phase: 0.7 });
      group.add(trawler);

      // HERO LANDMARK 3 (back-center): Striped Harbor Fish-Market Boathouse + Stacked Textured Cargo Crates!
      const stall = new THREE.Group();
      stall.position.set(0.2, 0, -15.4);
      const wall = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.3, 2.4), mats.toon('#fff5e0'));
      wall.position.y = 1.15;
      stall.add(wall);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.95, 0.75), mats.toon('#ffffff', { tex: 'pierWood' }));
      counter.position.set(0, 0.55, 1.4);
      stall.add(counter);
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(4.3, 0.52, 2.95),
        mats.toon('#ffffff', { tex: 'carnivalTent' }),
      );
      awning.position.set(0, 2.45, 0.35);
      awning.rotation.x = 0.16;
      stall.add(awning);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.9, 1.45, 4), mats.toon('#2b6cb0'));
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 3.35;
      stall.add(roof);
      group.add(stall);

      // Ring of detailed crateWood cargo stacks, bobbing bell buoys & sailboats around the rest of the harbor!
      const crateMat = mats.toon('#ffffff', { tex: 'crateWood' });
      placeRing(10, 15.2, (i) => {
        const g = new THREE.Group();
        if (i === 7 || i === 8) return g; // keep clear for hero Lighthouse/Market/Trawler back arc
        if (i % 2 === 0) {
          // Stacked stenciled harbor cargo crates + mooring barrel!
          const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.3, 1.65), crateMat);
          c1.position.set(-0.35, 0.65, 0);
          g.add(c1);
          const c2 = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.05, 1.25), crateMat);
          c2.position.set(-0.2, 1.82, 0);
          c2.rotation.y = 0.32;
          g.add(c2);
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.2, 12), mats.toon('#8c4f24'));
          barrel.position.set(1.0, 0.6, 0.45);
          g.add(barrel);
        } else {
          // Bobbing red-and-white nautical bell buoy!
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.1, 0.55, 12), mats.toon('#e82e41'));
          base.position.y = 0.3;
          g.add(base);
          const mid = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 1.15, 10), mats.toon('#ffffff'));
          mid.position.y = 1.1;
          g.add(mid);
          const bell = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.55, 10), mats.toon('#ffd836'));
          bell.position.y = 2.05;
          g.add(bell);
          const light = new THREE.Mesh(
            new THREE.SphereGeometry(0.2, 8, 8),
            mats.toon('#ffe033', { emissive: '#ffaa00', emissiveIntensity: 0.8 }),
          );
          light.position.y = 2.55;
          g.add(light);
          swayParts.push({ obj: g, phase: i * 1.4 });
        }
        return g;
      });
      break;
    }

    case 'living_room': {
      placeRing(10, 14.5, (i) => {
        const g = new THREE.Group();
        if (i % 3 === 0) {
          const seat = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.15, 1.65), mats.toon('#ff6b6b'));
          seat.position.y = 0.58;
          g.add(seat);
          const back = new THREE.Mesh(new THREE.BoxGeometry(3.3, 1.85, 0.58), mats.toon('#e65252'));
          back.position.set(0, 1.48, -0.55);
          g.add(back);
        } else if (i % 3 === 1) {
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.65, 1.25, 12), mats.toon('#d96b38'));
          pot.position.y = 0.62;
          g.add(pot);
          const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(1.3, 1), mats.toon('#2ec469'));
          bush.position.y = 2.15;
          g.add(bush);
          swayParts.push({ obj: bush, phase: i });
        } else {
          const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.3, 3.7, 1.15), mats.toon('#9e6434'));
          shelf.position.y = 1.85;
          g.add(shelf);
          const bookCols = ['#4cc9f0', '#ffd166', '#ff4d6d', '#80ed99'];
          for (let r = 0; r < 3; r++) {
            const row = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.58, 0.88), mats.toon(bookCols[(i + r) % bookCols.length]!));
            row.position.set(0, 0.9 + r * 1.0, 0.22);
            g.add(row);
          }
        }
        return g;
      });

      // Cozy Sleeping Orange Tabby Cat curled on a plush teal cushion with a lazily twitching tail!
      {
        const pet = new THREE.Group();
        pet.position.set(-5.8, 0.06, -12.6);
        const cushion = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.65, 0.42, 16), mats.toon('#2de2a6'));
        cushion.position.y = 0.21;
        pet.add(cushion);
        const catBody = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), mats.toon('#ff8c2b'));
        catBody.scale.set(1.15, 0.68, 0.92);
        catBody.position.set(0, 0.72, 0);
        pet.add(catBody);
        const catHead = new THREE.Mesh(new THREE.SphereGeometry(0.54, 12, 10), mats.toon('#ff8c2b'));
        catHead.position.set(0.76, 0.85, 0.28);
        pet.add(catHead);
        for (const sz of [-0.22, 0.22]) {
          const ear = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 4), mats.toon('#e86812'));
          ear.position.set(0.84, 1.38, 0.28 + sz);
          pet.add(ear);
        }
        const tailPivot = new THREE.Group();
        tailPivot.position.set(-0.92, 0.65, -0.1);
        const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.95, 6, 8), mats.toon('#e86812'));
        tail.rotation.z = Math.PI / 3;
        tail.position.set(-0.35, 0.25, 0);
        tailPivot.add(tail);
        swayParts.push({ obj: tailPivot, phase: 1.7 });
        pet.add(tailPivot);
        group.add(pet);
      }
      // The family on the sofas (the placeRing slots i % 3 === 0), watching the duel like it's the big game.
      {
        const seats: CrowdSeat[] = [];
        const v = new THREE.Vector3();
        for (const i of [0, 3, 6, 9]) {
          const a = (i * Math.PI * 2) / 10 + 0.18;
          const yaw = -a - Math.PI / 2;
          for (const lx of [-0.8, 0.8]) {
            v.set(lx, 0, -0.05).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
            seats.push({ x: Math.cos(a) * 14.5 + v.x, y: 1.15 - 0.66, z: Math.sin(a) * 14.5 + v.z, yaw, seated: true });
          }
        }
        crowds.push(buildCrowd(mats, seats, 41));
      }
      break;
    }

    case 'gameshow': {
      placeRing(12, 14.3, (i) => {
        const g = new THREE.Group();
        if (i % 2 === 0) {
          const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.65, 2.0, 8), mats.toon('#2b3042'));
          stand.position.y = 1.0;
          g.add(stand);
          const cam = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.88, 1.65), mats.toon('#1f2333'));
          cam.position.y = 2.3;
          g.add(cam);
          const lens = new THREE.Mesh(
            new THREE.CylinderGeometry(0.34, 0.28, 0.72, 12),
            mats.toon('#66e0ff', { emissive: '#00b4ff', emissiveIntensity: 0.45 }),
          );
          lens.rotation.x = Math.PI / 2;
          lens.position.set(0, 2.3, 1.02);
          g.add(lens);
          const tally = new THREE.Mesh(
            new THREE.SphereGeometry(0.17, 8, 8),
            mats.toon('#ff2442', { emissive: '#ff0022', emissiveIntensity: 0.9 }),
          );
          tally.position.set(0, 2.94, 0.42);
          g.add(tally);
        } else {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 2.85, 10), mats.toon('#ffd836'));
          col.position.y = 1.42;
          g.add(col);
          const star = new THREE.Mesh(
            new THREE.OctahedronGeometry(1.0, 0),
            mats.toon('#ff3b8d', { emissive: '#ff1a6b', emissiveIntensity: 0.35 }),
          );
          star.position.y = 3.48;
          g.add(star);
          spinParts.push(star);
        }
        return g;
      });

      // ANIMATED HERO LANDMARKS: Flashing APPLAUSE! Studio Sign + Twin Sweeping Stage Spotlights!
      {
        const sign = new THREE.Group();
        sign.position.set(0, 0, -12.6);
        const frame = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.85, 0.65), mats.toon('#2b1548'));
        frame.position.y = 2.65;
        sign.add(frame);
        const neonMat = new THREE.MeshToonMaterial({ color: '#ffd836', emissive: '#ffaa00', emissiveIntensity: 0.85 });
        alertMats.push(neonMat);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(7.1, 1.25, 0.72), neonMat);
        panel.position.y = 2.65;
        sign.add(panel);
        for (const sx of [-4.4, 4.4]) {
          const beamPivot = new THREE.Group();
          beamPivot.position.set(sx, 0.4, 0.4);
          const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.85, 10), mats.toon('#1f2333'));
          beamPivot.add(lamp);
          const cone = new THREE.Mesh(
            new THREE.ConeGeometry(1.9, 7.5, 14, 1, true),
            beamMaterial('#fff3a0', 0.42),
          );
          cone.position.y = 3.9;
          cone.rotation.x = Math.PI;
          cone.name = 'trail';
          beamPivot.add(cone);
          sign.add(beamPivot);
          swayParts.push({ obj: beamPivot, phase: sx < 0 ? 0 : Math.PI });
        }
        group.add(sign);
      }
      // Studio audience: three curved risers around the back of the set, every seat filled.
      {
        const a0 = -Math.PI + 0.25;
        const a1 = -0.25;
        const seats: CrowdSeat[] = [];
        const riserCols = ['#3a1f5c', '#2f1a4d', '#24143d'];
        for (let row = 0; row < 3; row++) {
          const r = 15.8 + row * 1.15;
          const top = 0.35 + row * 0.6;
          group.add(arcRiser(r - 0.6, r + 0.55, a0, a1, top, mats.toon(riserCols[row]!)));
          // Neon lip along each riser's front edge.
          group.add(arcRiser(r - 0.62, r - 0.5, a0, a1, top + 0.05, mats.toon('#ff3b8d', { emissive: '#ff1a6b', emissiveIntensity: 0.7 })));
          seats.push(...arcSeats(22 + row * 2, r, a0, a1, top - 0.66, { seated: true }));
        }
        crowds.push(buildCrowd(mats, seats, 11));
      }
      break;
    }

    case 'sawmill': {
      // Wooden split-rail ranch fence posts around the sawmill rim!
      const fenceR = 12.1;
      for (let i = 0; i < 18; i++) {
        const a = (i * Math.PI * 2) / 18;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.3, 7), mats.toon('#7a4824'));
        post.position.set(Math.cos(a) * fenceR, 0.58, Math.sin(a) * fenceR);
        group.add(post);
      }

      // HERO LANDMARK (back-center): Classic Red Alpine Timber Sawmill Barn with Spinning Wooden Waterwheel!
      const barn = new THREE.Group();
      barn.position.set(0.4, 0, -15.6);
      const barnBody = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.4, 3.2), mats.toon('#d92b3a'));
      barnBody.position.y = 1.7;
      barn.add(barnBody);
      // Gabled pitched roof with white eaves trim
      const roofGeo = new THREE.ConeGeometry(4.4, 2.3, 4);
      const roof = new THREE.Mesh(roofGeo, mats.toon('#59331c'));
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.15, 1, 0.78);
      roof.position.y = 4.45;
      barn.add(roof);
      // White X-braced barn doors + hayloft window
      const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 0.14), mats.toon('#fff5e6'));
      doorFrame.position.set(0, 1.1, 1.62);
      barn.add(doorFrame);
      const doorInner = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.95, 0.18), mats.toon('#8f1d28'));
      doorInner.position.set(0, 1.1, 1.63);
      barn.add(doorInner);
      for (const rot of [0.78, -0.78]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.3, 0.22), mats.toon('#fff5e6'));
        brace.position.set(0, 1.1, 1.65);
        brace.rotation.z = rot;
        barn.add(brace);
      }
      const loftWin = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.85, 0.16),
        mats.toon('#ffe985', { emissive: '#ffaa00', emissiveIntensity: 0.45 }),
      );
      loftWin.position.set(0, 2.85, 1.62);
      barn.add(loftWin);
      // Stone chimney
      const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.75, 2.4, 0.75), mats.toon('#8792a6'));
      chimney.position.set(-1.7, 4.8, -0.4);
      barn.add(chimney);
      // Spinning wooden waterwheel mounted on the barn's right wall!
      const wheel = new THREE.Group();
      wheel.position.set(3.05, 1.85, 0.3);
      wheel.rotation.y = Math.PI / 2;
      const wRim = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.16, 8, 18), mats.toon('#9e5f2c'));
      wheel.add(wRim);
      for (let s = 0; s < 8; s++) {
        const a = (s * Math.PI) / 4;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.1, 0.18), mats.toon('#c48040'));
        spoke.rotation.z = a;
        wheel.add(spoke);
      }
      barn.add(wheel);
      spinParts.push(wheel);
      group.add(barn);

      // Distant Snow-Capped Cartoon Alpine Mountain Peaks framing the sunlit horizon!
      const peaks = [
        [-13.5, -24, 6.2, 9.5],
        [-5.2, -26, 7.0, 11.2],
        [6.4, -25, 6.8, 10.6],
        [14.2, -23.5, 5.8, 8.8],
      ] as const;
      for (const [mx, mz, mr, mh] of peaks) {
        const mtn = new THREE.Group();
        mtn.position.set(mx, -0.2, mz);
        const body = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 6), mats.toon('#5e87a8'));
        body.position.y = mh / 2;
        mtn.add(body);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(mr * 0.38, mh * 0.36, 6), mats.toon('#f7fbff'));
        cap.position.y = mh * 0.83;
        mtn.add(cap);
        group.add(mtn);
      }

      // Richly varied evergreen forest + stacked timber pyramids + chopping stump with lumberjack axe!
      const bark = mats.toon('#ffffff', { tex: 'logBark' });
      const ring = mats.toon('#ffffff', { tex: 'woodRing' });
      placeRing(18, 14.9, (i) => {
        const g = new THREE.Group();
        if (i === 13 || i === 14) return g; // leave room for hero red barn!
        if (i % 5 === 1) {
          // Stacked timber pyramid + chopping stump with wedged red lumberjack axe!
          for (const [lx, ly] of [[-0.68, 0.44], [0.68, 0.44], [0, 1.24]] as const) {
            const log = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 2.3, 12), [bark, ring, ring]);
            log.rotation.x = Math.PI / 2;
            log.position.set(lx, ly, 0);
            g.add(log);
          }
          const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.56, 0.72, 10), [bark, ring, bark]);
          stump.position.set(1.55, 0.36, 0.85);
          g.add(stump);
          const axeHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6), mats.toon('#e6b873'));
          axeHandle.position.set(1.75, 1.08, 0.85);
          axeHandle.rotation.z = -0.45;
          g.add(axeHandle);
          const axeHead = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.28, 0.08), mats.toon('#e63946'));
          axeHead.position.set(1.55, 0.8, 0.85);
          axeHead.rotation.z = -0.35;
          g.add(axeHead);
        } else {
          // Tall varied 4-tier sculpted alpine pines!
          const scale = 0.88 + (i % 3) * 0.22;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 1.8, 8), mats.toon('#6e4020'));
          trunk.position.y = 0.9;
          g.add(trunk);
          const shades = ['#1f8f42', '#28a84e', '#32bd5c'];
          const pineMat = mats.toon(shades[i % shades.length]!);
          for (let tier = 0; tier < 4; tier++) {
            const cone = new THREE.Mesh(new THREE.ConeGeometry(1.72 - tier * 0.34, 1.65, 9), pineMat);
            cone.position.y = 1.95 + tier * 1.05;
            g.add(cone);
          }
          g.scale.setScalar(scale);
          swayParts.push({ obj: g, phase: i * 0.65 });
        }
        return g;
      }, 0.08);
      break;
    }

    case 'office': {
      // Dense retro corporate cubicle floor: L-shaped workstations, sticky-note pinboards, water cooler, photocopier, potted ficus & overflowing cabinets!
      const memoMat = mats.toon('#ffffff', { tex: 'officeMemo' });

      // HERO BACKDROP WALL: Retro Corporate Partition Wall + Giant Analog Office Clock + Water Cooler + Photocopier!
      const backWall = new THREE.Group();
      backWall.position.set(0, 0, -15.4);
      // Giant Office Wall Clock centerpiece
      const clockBoard = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.6, 0.45), mats.toon('#89a7cc'));
      clockBoard.position.set(0, 1.8, -0.4);
      backWall.add(clockBoard);
      const clockRim = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.24, 20), mats.toon('#252d42'));
      clockRim.rotation.x = Math.PI / 2;
      clockRim.position.set(0, 2.35, -0.05);
      backWall.add(clockRim);
      const clockDial = new THREE.Mesh(
        new THREE.CylinderGeometry(1.06, 1.06, 0.28, 20),
        mats.toon('#ffffff', { tex: 'clockFace' }),
      );
      clockDial.rotation.x = Math.PI / 2;
      clockDial.position.set(0, 2.35, -0.02);
      backWall.add(clockDial);
      // Office Water Cooler (white cabinet + glowing translucent cyan water jug + paper cup dispenser!)
      const cooler = new THREE.Group();
      cooler.position.set(-2.05, 0, 0.72);
      const cBase = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.9, 1.15), mats.toon('#f5f8fc'));
      cBase.position.y = 0.95;
      cooler.add(cBase);
      const cTap = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.2), mats.toon('#2b9eff'));
      cTap.position.set(0, 1.4, 0.6);
      cooler.add(cTap);
      const jug = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 1.25, 14),
        mats.toon('#66e8ff', { emissive: '#00c8ff', emissiveIntensity: 0.28, transparent: true, opacity: 0.85 }),
      );
      jug.position.y = 2.52;
      cooler.add(jug);
      backWall.add(cooler);
      // Chunky Office Photocopier with green flashing LED & stacked paper trays!
      const copier = new THREE.Group();
      copier.position.set(3.5, 0, 0.6);
      const copBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.85, 1.5), mats.toon('#e8eef5'));
      copBody.position.y = 0.92;
      copier.add(copBody);
      const copLid = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.22, 1.4), mats.toon('#5d7294'));
      copLid.position.set(0, 1.96, -0.05);
      copier.add(copLid);
      const officeAlertMat = new THREE.MeshToonMaterial({
        color: '#47ffa3',
        emissive: '#00d977',
        emissiveIntensity: 0.55,
      });
      alertMats.push(officeAlertMat);
      const copLed = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.18, 0.12),
        officeAlertMat,
      );
      copLed.position.set(0.55, 1.62, 0.78);
      copier.add(copLed);
      const copPaper = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.24, 0.75), memoMat);
      copPaper.position.set(-1.15, 1.35, 0);
      copier.add(copPaper);
      backWall.add(copier);
      group.add(backWall);

      // Ring of richly detailed L-shaped cubicles, overflowing filing cabinets & potted rubber ficus plants!
      placeRing(16, 14.3, (i) => {
        const g = new THREE.Group();
        if (i === 12) return g; // keep center-back clear for Clock/Cooler/Copier showcase
        if (i % 3 === 0) {
          // Tall Steel Filing Cabinet with open drawer overflowing with colorful manila folders!
          const cab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 3.2, 1.45), mats.toon('#96aec7'));
          cab.position.y = 1.6;
          g.add(cab);
          for (let d = 0; d < 3; d++) {
            const pullOut = d === 2 ? 0.55 : 0.04;
            const drawer = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.82, 0.9), mats.toon('#7d96b3'));
            drawer.position.set(0, 0.65 + d * 0.98, 0.32 + pullOut);
            g.add(drawer);
            const handle = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.13, 0.14), mats.toon('#ffd836'));
            handle.position.set(0, 0.68 + d * 0.98, 0.82 + pullOut);
            g.add(handle);
          }
          // Overflowing colorful manila folders sticking out of top drawer!
          ['#ffe033', '#ff5978', '#4de6ff'].forEach((fc, fi) => {
            const folder = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.62, 0.08), mats.toon(fc));
            folder.position.set(0, 3.12, 0.72 + fi * 0.16);
            folder.rotation.x = 0.22;
            g.add(folder);
          });
        } else if (i % 3 === 1) {
          // Rich L-shaped Cubicle Bay: fabric wall + colorful sticky notes + retro CRT monitor + keyboard + mug + chair!
          const wallBack = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.35, 0.26), mats.toon('#7898c2'));
          wallBack.position.y = 1.18;
          g.add(wallBack);
          const wallSide = new THREE.Mesh(new THREE.BoxGeometry(0.26, 2.35, 1.8), mats.toon('#6c8bb5'));
          wallSide.position.set(-1.55, 1.18, 0.82);
          g.add(wallSide);
          // Colorful sticky notes pinned across the fabric partition!
          const noteCols = ['#ffef3d', '#ff66a3', '#52f0ff', '#9dff52'];
          for (let n = 0; n < 4; n++) {
            const note = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.06), mats.toon(noteCols[(i + n) % 4]!));
            note.position.set(-0.95 + n * 0.52, 1.88 + (n % 2) * 0.22, 0.16);
            note.rotation.z = (n - 1.5) * 0.12;
            g.add(note);
          }
          const desk = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.18, 1.35), mats.toon('#e8c89b'));
          desk.position.set(0, 1.02, 0.72);
          g.add(desk);
          // Chunky retro beige CRT monitor with glowing spreadsheet screen (flashes RED during BOSS AUDIT!!)!
          const crt = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.88, 0.75), mats.toon('#ede6d3'));
          crt.position.set(-0.2, 1.55, 0.52);
          g.add(crt);
          const scr = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.64, 0.08), officeAlertMat);
          scr.position.set(-0.2, 1.56, 0.9);
          g.add(scr);
          // Red "URGENT" inbox tray + stacked printed memos
          const tray = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.85), mats.toon('#ff3b5c'));
          tray.position.set(0.85, 1.2, 0.68);
          g.add(tray);
          const stack = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.36, 0.72), memoMat);
          stack.position.set(0.85, 1.44, 0.68);
          g.add(stack);
          // Swivel chair tucked at desk!
          const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, 0.72), mats.toon('#2e3852'));
          seat.position.set(-0.15, 0.68, 1.55);
          g.add(seat);
          const back = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.82, 0.16), mats.toon('#2e3852'));
          back.position.set(-0.15, 1.15, 1.88);
          g.add(back);
        } else {
          // Lush Potted Office Ficus Plant in Terracotta Planter + Coffee Mug!
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.52, 1.05, 12), mats.toon('#d96b38'));
          pot.position.y = 0.52;
          g.add(pot);
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.5, 8), mats.toon('#6e4424'));
          stem.position.y = 1.45;
          g.add(stem);
          const leafMat = mats.toon('#2cc962');
          for (const [lx, ly, lz, r] of [[0, 2.35, 0, 0.85], [-0.55, 2.0, 0.3, 0.62], [0.55, 2.08, -0.25, 0.64]] as const) {
            const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), leafMat);
            puff.position.set(lx, ly, lz);
            g.add(puff);
          }
          swayParts.push({ obj: g, phase: i * 0.9 });
        }
        return g;
      });
      break;
    }

    case 'swamp': {
      // Sunlit Katamari Bayou: Rustic Stilt Boathouse + Lantern, Gnarled Spanish-Moss Cypresses, Multi-Petal Lotus Pads + Cute Bayou Frogs!
      // HERO LANDMARK (back-right horizon): Rustic Bayou Stilt Boathouse with Corrugated Tin Roof & Warm Lantern!
      const shack = new THREE.Group();
      shack.position.set(6.8, 0, -14.8);
      shack.rotation.y = -0.32;
      for (const sx of [-1.8, 1.8]) {
        for (const sz of [-1.2, 1.4]) {
          const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.8, 8), mats.toon('#593619'));
          stilt.position.set(sx, 0.7, sz);
          shack.add(stilt);
        }
      }
      const porch = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.26, 3.4), mats.toon('#ffffff', { tex: 'pierWood' }));
      porch.position.set(0, 1.5, 0.1);
      shack.add(porch);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.5, 2.3, 2.4), mats.toon('#a86c3b'));
      cabin.position.set(0, 2.75, -0.25);
      shack.add(cabin);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.28, 3.2), mats.toon('#5e7d8f'));
      roof.position.set(0, 4.15, -0.15);
      roof.rotation.x = 0.22;
      shack.add(roof);
      const winGlow = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.82, 0.12),
        mats.toon('#ffe985', { emissive: '#ffaa00', emissiveIntensity: 0.7 }),
      );
      winGlow.position.set(-0.75, 2.9, 0.98);
      shack.add(winGlow);
      // Warm hanging porch lantern!
      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.24, 0.45, 8),
        mats.toon('#fff285', { emissive: '#ffaa00', emissiveIntensity: 0.95 }),
      );
      lantern.position.set(1.25, 3.35, 1.35);
      shack.add(lantern);
      group.add(shack);

      // Dense Bayou Perimeter: Gnarled Buttress-Root Cypresses with Draping Spanish Moss, Multi-Petal Lotus Pads + Frogs, & Cattail Thickets!
      placeRing(16, 14.5, (i) => {
        const g = new THREE.Group();
        if (i === 13) return g; // keep clear for Bayou Boathouse!
        if (i % 3 === 0) {
          // Gnarled Bayou Cypress with flared buttress roots, multi-puff canopy & hanging Spanish moss curtains!
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 1.05, 2.7, 9), mats.toon('#633e22'));
          trunk.position.y = 1.35;
          g.add(trunk);
          const canopyMat = mats.toon(i % 6 === 0 ? '#2eb854' : '#39cc62');
          for (const [cx, cy, cz, r] of [[0, 3.45, 0, 1.6], [-1.1, 3.05, 0.35, 1.15], [1.1, 3.1, -0.25, 1.2]] as const) {
            const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), canopyMat);
            puff.scale.set(1.15, 0.78, 1.15);
            puff.position.set(cx, cy, cz);
            g.add(puff);
          }
          // Hanging pale-green Spanish moss drapes!
          const mossMat = mats.toon('#9be894');
          for (const [mx, mz, mh] of [[-1.3, 0.4, 1.45], [-0.4, 0.9, 1.25], [0.7, 0.8, 1.55], [1.35, -0.2, 1.3]] as const) {
            const drape = new THREE.Mesh(new THREE.ConeGeometry(0.22, mh, 6), mossMat);
            drape.rotation.x = Math.PI;
            drape.position.set(mx, 2.45 - mh * 0.3, mz);
            g.add(drape);
          }
          swayParts.push({ obj: g, phase: i * 0.7 });
        } else if (i % 3 === 1) {
          // Sculpted Notched Lily Pad + Multi-Petal Blooming Pink Lotus + Cute Green Bayou Frog!
          const pad = new THREE.Mesh(
            new THREE.CylinderGeometry(1.65, 1.65, 0.16, 18, 1, false, 0.32, Math.PI * 1.82),
            mats.toon('#2ec956'),
          );
          pad.position.y = 0.1;
          g.add(pad);
          // 6 sculpted blooming lotus petals!
          const petalMat = mats.toon(i % 2 === 0 ? '#ff6fb1' : '#ff99cc');
          for (let p = 0; p < 6; p++) {
            const pa = (p * Math.PI * 2) / 6;
            const petal = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.72, 6), petalMat);
            petal.position.set(Math.cos(pa) * 0.35, 0.42, Math.sin(pa) * 0.35);
            petal.rotation.z = -Math.cos(pa) * 0.72;
            petal.rotation.x = Math.sin(pa) * 0.72;
            g.add(petal);
          }
          const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), mats.toon('#ffe033'));
          core.position.y = 0.46;
          g.add(core);
          // Adorable glossy cartoon green frog sitting on alternate lily pads!
          if (i % 2 === 1) {
            const frog = new THREE.Group();
            frog.position.set(0.75, 0.25, 0.45);
            const fBody = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), mats.toon('#5ce63c'));
            fBody.scale.set(1.1, 0.78, 1.15);
            fBody.position.y = 0.26;
            frog.add(fBody);
            for (const sx of [-0.2, 0.2]) {
              const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), mats.toon('#ffffff'));
              eye.position.set(sx, 0.56, 0.22);
              frog.add(eye);
              const pup = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), mats.toon('#12121b'));
              pup.position.set(sx, 0.58, 0.32);
              frog.add(pup);
            }
            g.add(frog);
            hopParts.push({ obj: frog, baseY: 0.25, phase: i * 1.7 });
          }
        } else {
          // Lush Cattail Thicket + Mossy Bayou Rock!
          const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), mats.toon('#6c7f7d'));
          rock.scale.set(1.3, 0.65, 1.1);
          rock.position.set(-0.35, 0.32, -0.15);
          g.add(rock);
          for (const [cx, cz, h] of [[-0.55, 0.2, 2.5], [0.05, 0.35, 3.1], [0.48, -0.15, 2.3], [0.85, 0.25, 2.75]] as const) {
            const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.1, h, 7), mats.toon('#3bbf4a'));
            stem.position.set(cx, h / 2, cz);
            g.add(stem);
            const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.58, 5, 8), mats.toon('#703b1a'));
            head.position.set(cx, h - 0.32, cz);
            g.add(head);
          }
          swayParts.push({ obj: g, phase: i * 1.1 });
        }
        return g;
      });
      break;
    }

    case 'loading_screen': {
      // Cheeky retro arcade 4th-wall "LOADING MORE GAME..." floating pixel gears, cartridges & neon pillars!
      placeRing(10, 14.8, (i) => {
        const g = new THREE.Group();
        if (i % 2 === 0) {
          // Floating spinning retro gear / hourglass wheel!
          const gear = new THREE.Group();
          gear.position.y = 2.6 + (i % 3) * 0.6;
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(1.1, 0.24, 8, 16),
            mats.toon(i % 4 === 0 ? '#00f0ff' : '#ffd836', {
              emissive: i % 4 === 0 ? '#00b8ff' : '#ff9900',
              emissiveIntensity: 0.48,
            }),
          );
          gear.add(ring);
          for (let tIdx = 0; tIdx < 8; tIdx++) {
            const ta = (tIdx * Math.PI) / 4;
            const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.34), mats.toon('#ffffff'));
            tooth.position.set(Math.cos(ta) * 1.32, Math.sin(ta) * 1.32, 0);
            tooth.rotation.z = ta;
            gear.add(tooth);
          }
          g.add(gear);
          spinParts.push(gear);
        } else {
          // Retro Game Cartridge monolith with glowing label stripe!
          const cart = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.5, 0.42), mats.toon('#27325e'));
          cart.position.y = 1.65;
          g.add(cart);
          const label = new THREE.Mesh(
            new THREE.BoxGeometry(1.45, 1.35, 0.46),
            mats.toon(i % 3 === 0 ? '#ff3b7d' : '#39ff7a', {
              emissive: i % 3 === 0 ? '#ff1f5a' : '#00d964',
              emissiveIntensity: 0.42,
            }),
          );
          label.position.y = 1.85;
          g.add(label);
        }
        return g;
      });
      break;
    }
  }

  group.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name !== 'trail') {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  // Unify EVERY diorama prop with the exact same bold Katamari/arcade comic cel outline as the hero & enemies!
  addToonOutlines(group, mats, 0.044, '#1b162e');
  addInteriorBackdrop(group, locale, false, mats);

  for (const c of crowds) group.add(c.group);
  return { group, spinParts, swayParts, hopParts, drifters, caustics, alertMats, crowds };
}

/** Foreground strip for the indoor side-view stages: a portrait screen pulls the camera back to fit the belt's
 *  width, so its bottom third is bare floor around z 8-14. Each room gets something low across z ≈ 8.6: that
 *  fills portrait and sits under the camera (off-screen) in landscape, where the bottom edge is z ≈ 6-8.
 *  Merged per material to keep the draw calls flat. */
function addLinearForeground(group: THREE.Group, locale: LocaleId, mats: MatFactory): void {
  const parts = new Map<string, THREE.BufferGeometry[]>();
  const put = (col: string, geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
    geo.translate(x, y, z);
    const list = parts.get(col) ?? [];
    list.push(geo);
    parts.set(col, list);
  };
  const box = (col: string, w: number, h: number, d: number, x: number, y: number, z: number) => put(col, new THREE.BoxGeometry(w, h, d), x, y, z);
  const ball = (col: string, r: number, x: number, y: number, z: number, sy = 1) => {
    const g = new THREE.SphereGeometry(r, 10, 8);
    g.scale(1, sy, 1);
    put(col, g, x, y, z);
  };
  const cyl = (col: string, r0: number, r1: number, h: number, x: number, y: number, z: number) => put(col, new THREE.CylinderGeometry(r0, r1, h, 12), x, y, z);
  const Z = 0; // props are laid out around the strip's own origin; the group below places and scales it
  switch (locale) {
    case 'office': {
      // Peeking over the front cubicle wall: sticky notes, a plant, a mug and an in-tray on top.
      box('#7d94b5', 34, 1.05, 0.2, 0, 0.53, Z);
      box('#3b4e73', 34, 0.1, 0.3, 0, 1.08, Z);
      for (const [nx, ny, c] of [[-5.2, 0.7, '#fff27a'], [-4.7, 0.55, '#ff9ec4'], [1.6, 0.75, '#fff27a'], [5.8, 0.6, '#8cecff'], [6.3, 0.78, '#fff27a']] as const) box(c, 0.32, 0.32, 0.03, nx, ny, Z + 0.12);
      cyl('#c4683a', 0.26, 0.2, 0.42, -3.4, 1.34, Z);
      ball('#35cc5c', 0.42, -3.4, 1.78, Z);
      cyl('#ff3b7d', 0.12, 0.11, 0.26, 2.3, 1.26, Z);
      box('#e8e4d8', 0.8, 0.18, 0.55, 4.4, 1.22, Z);
      box('#ffffff', 0.62, 0.14, 0.42, 4.4, 1.37, Z);
      break;
    }
    case 'kitchen': {
      // A front prep counter with a chopping board of veg, a mixing bowl and a pepper mill.
      box('#d2dce8', 34, 0.95, 1.3, 0, 0.48, Z);
      box('#9aa8bd', 34, 0.08, 1.36, 0, 0.98, Z);
      box('#c98b4a', 1.6, 0.1, 0.9, -3.2, 1.07, Z);
      ball('#ff3b3b', 0.2, -3.6, 1.3, Z);
      ball('#ff3b3b', 0.18, -3.15, 1.28, Z + 0.2);
      ball('#39d98a', 0.22, -2.7, 1.3, Z - 0.1, 0.8);
      cyl('#e8f2ff', 0.55, 0.32, 0.45, 2.6, 1.25, Z);
      ball('#ffd836', 0.38, 2.6, 1.42, Z, 0.4);
      cyl('#343c4d', 0.1, 0.13, 0.55, 5.2, 1.3, Z);
      break;
    }
    case 'lounge': {
      // The back of a velvet booth across the front, with little lamp tables.
      box('#8b2f5e', 34, 0.9, 0.7, 0, 0.45, Z);
      box('#5e1d3f', 34, 0.18, 0.8, 0, 0.94, Z);
      for (const tx of [-6.5, -1.8, 3.2, 7.6]) {
        cyl('#ffd836', 0.42, 0.42, 0.08, tx, 1.06, Z + 0.55);
        cyl('#1c1b29', 0.05, 0.05, 1.0, tx, 0.55, Z + 0.55);
      }
      break;
    }
    case 'laundry': {
      // A folding table across the front: a basket of washing and stacks of folded towels.
      box('#fff6e5', 34, 0.12, 1.2, 0, 0.95, Z);
      for (const lx of [-16, -8, 0, 8, 16]) box('#b9c7d9', 0.12, 0.9, 1.0, lx, 0.45, Z);
      box('#ffffff', 1.3, 0.55, 0.85, -3.5, 1.3, Z);
      ball('#ff5ea8', 0.3, -3.8, 1.6, Z);
      ball('#4de6ff', 0.28, -3.3, 1.62, Z + 0.1);
      for (const [fx, c] of [[2.4, '#ffd836'], [3.3, '#78f08a'], [4.2, '#c75bff']] as const) {
        for (let k = 0; k < 3; k++) box(k % 2 ? '#ffffff' : c, 0.75, 0.14, 0.6, fx, 1.08 + k * 0.15, Z);
      }
      // Nearer the belt (z ≈ 4.4 world, visible in landscape too): a rolling laundry cart and a lost sock.
      box('#9aa8bd', 1.3, 0.08, 0.8, 6.4, 0.25, -3.1);
      box('#ffffff', 1.3, 0.55, 0.8, 6.4, 0.58, -3.1);
      ball('#ffd836', 0.24, 6.2, 0.9, -3.1);
      ball('#ff5ea8', 0.22, 6.6, 0.92, -3.0);
      box('#ff5ea8', 0.5, 0.06, 0.18, -5.2, 0.03, -3.0);
      break;
    }
    case 'factory': {
      // Yellow safety railing along the front, a couple of parts crates.
      for (let x = -16; x <= 16; x += 2.4) box('#ffd836', 0.14, 1.0, 0.14, x, 0.5, Z);
      box('#ffd836', 34, 0.12, 0.14, 0, 1.0, Z);
      box('#ffd836', 34, 0.1, 0.12, 0, 0.55, Z);
      box('#b07a45', 1.1, 0.9, 0.9, -5.4, 0.45, Z + 0.8);
      box('#b07a45', 0.9, 0.7, 0.8, -4.3, 0.35, Z + 0.9);
      box('#ff5c26', 1.0, 0.8, 0.8, 5.6, 0.4, Z + 0.8);
      // Nearer the belt (z ≈ 4.4 world, visible in landscape too): painted floor arrows and a pallet of boxes.
      for (const ax of [-4, 0, 4]) {
        box('#ffd836', 1.1, 0.02, 0.22, ax, 0.02, -3.1);
        const tip = new THREE.CylinderGeometry(0, 0.34, 0.02, 3);
        tip.rotateY(Math.PI / 2);
        put('#ffd836', tip, ax + 0.7, 0.02, -3.1);
      }
      box('#8a5a2e', 1.6, 0.14, 1.0, 6.6, 0.07, -3.2);
      box('#c98b4a', 0.7, 0.6, 0.7, 6.25, 0.44, -3.2);
      box('#c98b4a', 0.6, 0.5, 0.6, 6.95, 0.39, -3.15);
      break;
    }
    case 'sawmill': {
      // Stacked planks and a chopping stump with sawdust out front.
      for (let k = 0; k < 4; k++) box(k % 2 ? '#d9a066' : '#c98b4a', 2.6, 0.2, 1.0, -3.4, 0.1 + k * 0.21, Z);
      cyl('#8a5a2e', 0.6, 0.65, 0.7, 3.2, 0.35, Z);
      cyl('#e8c08a', 0.58, 0.58, 0.04, 3.2, 0.72, Z);
      box('#6e4429', 0.1, 0.75, 0.1, 3.4, 1.0, Z);
      box('#9aa8bd', 0.35, 0.22, 0.06, 3.55, 1.32, Z);
      for (const [lx, lz] of [[-9, 5.6], [8.6, 5.8]] as const) {
        const log = new THREE.CylinderGeometry(0.42, 0.42, 2.2, 12);
        log.rotateZ(Math.PI / 2);
        put('#8a5a2e', log, lx, 0.42, lz);
      }
      break;
    }
    default:
      return;
  }
  const strip = new THREE.Group();
  strip.position.z = 8.6;
  strip.scale.setScalar(1.35);
  for (const [col, geos] of parts) strip.add(new THREE.Mesh(mergeGeometries(geos)!, mats.toon(col)));
  group.add(strip);
}

/** Dedicated widescreen non-circular diorama staging for linear modes (Conveyor, Swamp Gator, Harbor Winch, Loading)! */
function buildLinearScenery(locale: LocaleId, mats: MatFactory) {
  const group = new THREE.Group();
  const spinParts: THREE.Object3D[] = [];
  const swayParts: Array<{ obj: THREE.Object3D; phase: number }> = [];
  const hopParts: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  const drifters: DrifterVignette[] = [];
  const caustics: THREE.Mesh[] = [];
  const alertMats: THREE.MeshToonMaterial[] = [];
  /** Distant props added after the ink pass (no outline hulls: they're small on screen and would double draw calls). */
  const uninked: THREE.Object3D[] = [];
  /** Instanced crowds (people.ts) ink themselves, so they join after the ink pass too. */
  const crowds: Crowd[] = [];

  switch (locale) {
    case 'swamp': {
      // Wide Bayou Riverbanks running horizontally across the back & front (NO circular turntable rim!)
      const bankMat = mats.toon('#4f7a38');
      const mudMat = mats.toon('#5e4124');
      for (const [bz, depth] of [[-8.4, 9.2], [9.4, 7.0]] as const) {
        const mud = new THREE.Mesh(new THREE.BoxGeometry(58, 0.55, depth + 0.6), mudMat);
        mud.position.set(0, 0.08, bz);
        group.add(mud);
        const grass = new THREE.Mesh(new THREE.BoxGeometry(58, 0.35, depth), bankMat);
        grass.position.set(0, 0.42, bz + (bz < 0 ? -0.35 : 0.35));
        group.add(grass);
      }
      // Wooden Stilt Swamp Shack perched along the north bank!
      const shack = new THREE.Group();
      shack.position.set(-7.2, 0.3, -7.8);
      for (const [sx, sz] of [[-1.6, -1.0], [1.6, -1.0], [-1.6, 1.0], [1.6, 1.0]] as const) {
        const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 2.2, 7), mats.toon('#5c381c'));
        stilt.position.set(sx, 1.0, sz);
        shack.add(stilt);
      }
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.4, 2.6), mats.toon('#8a5a32'));
      cabin.position.y = 3.1;
      shack.add(cabin);
      const porch = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.25, 3.6), mats.toon('#6e4422'));
      porch.position.set(0, 1.95, 0.45);
      shack.add(porch);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(3.1, 1.75, 4), mats.toon('#3d4e46'));
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.18, 1, 0.85);
      roof.position.y = 5.05;
      shack.add(roof);
      const win = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.9, 0.14),
        mats.toon('#ffe97a', { emissive: '#ffaa00', emissiveIntensity: 0.72 }),
      );
      win.position.set(0.85, 3.25, 1.32);
      shack.add(win);
      group.add(shack);

      // Cypress Trees with hanging Spanish moss along the north bank!
      for (const [tx, tz, sc] of [[-13.5, -7.2, 1.15], [-2.2, -7.4, 1.0], [5.8, -7.0, 1.2], [12.8, -7.5, 1.05]] as const) {
        const tree = new THREE.Group();
        tree.position.set(tx, 0.4, tz);
        tree.scale.setScalar(sc);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.05, 3.8, 9), mats.toon('#5e3b22'));
        trunk.position.y = 1.9;
        tree.add(trunk);
        const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(2.15, 1), mats.toon('#2fa857'));
        canopy.scale.set(1.3, 0.78, 1.1);
        canopy.position.y = 4.3;
        tree.add(canopy);
        for (const mx of [-1.2, 0, 1.2]) {
          const moss = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.45, 5), mats.toon('#9bd492'));
          moss.rotation.x = Math.PI;
          moss.position.set(mx, 3.05, 0.75);
          tree.add(moss);
        }
        group.add(tree);
      }

      // Cattail reed clusters along north & south riverbanks!
      for (const [rx, rz] of [[-10.2, -4.4], [-4.5, -4.2], [2.4, -4.3], [9.4, -4.5], [-8.8, 6.1], [6.5, 6.2]] as const) {
        const reeds = new THREE.Group();
        reeds.position.set(rx, 0.2, rz);
        for (const [cx, cz, h] of [[-0.4, 0.1, 2.2], [0.05, 0.2, 2.8], [0.45, -0.1, 2.1]] as const) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.09, h, 6), mats.toon('#3bbf4a'));
          stem.position.set(cx, h / 2, cz);
          reeds.add(stem);
          const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.52, 5, 8), mats.toon('#703b1a'));
          head.position.set(cx, h - 0.3, cz);
          reeds.add(head);
        }
        swayParts.push({ obj: reeds, phase: rx * 0.5 });
        group.add(reeds);
      }

      // Floating Lilypads + Reactive Leaping Bayou Frogs across the open river!
      for (const [px, pz, r, hasFrog] of [
        [-8.8, -1.8, 1.25, true],
        [-3.2, -2.5, 1.35, true],
        [3.6, -2.1, 1.2, false],
        [8.4, -1.9, 1.3, true],
        [-6.4, 4.4, 1.3, false],
        [1.4, 4.7, 1.15, false],
      ] as const) {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 14, 1, false, 0.22, Math.PI * 1.82), mats.toon('#47d147'));
        pad.position.set(px, 0.06, pz);
        pad.rotation.y = px;
        group.add(pad);
        if (hasFrog) {
          const frog = new THREE.Group();
          frog.position.set(px, 0.16, pz);
          const fBody = new THREE.Mesh(new THREE.SphereGeometry(0.46, 10, 8), mats.toon('#6ae632'));
          fBody.scale.set(1.15, 0.78, 1.0);
          fBody.position.y = 0.28;
          frog.add(fBody);
          for (const ex of [-0.22, 0.22]) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), mats.toon('#fffbe0'));
            eye.position.set(ex, 0.62, 0.24);
            frog.add(eye);
            const pup = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), mats.toon('#12121b'));
            pup.position.set(ex, 0.64, 0.36);
            frog.add(pup);
          }
          group.add(frog);
          hopParts.push({ obj: frog, baseY: 0.16, phase: px * 0.9 });
        }
      }
      break;
    }

    case 'harbor': {
      // Wide Open Ocean on the left & horizon + Solid Timber Harbor Pier on the right (NO circular boardwalk!)
      const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(22, 0.55, 14), mats.toon('#a87240'));
      pierDeck.position.set(12.2, -0.05, 1.5);
      group.add(pierDeck);
      // Horizontal plank seam rails + timber pilings along pier edge
      for (const pz of [-4.8, -2.0, 4.6, 7.2]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 2.2, 10), mats.toon('#5e3b1e'));
        piling.position.set(1.5, 0.65, pz);
        group.add(piling);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.18, 10), mats.toon('#ffd836'));
        cap.position.set(1.5, 1.75, pz);
        group.add(cap);
      }
      // Red-and-White Striped Lighthouse on a rocky headland on the far back-left!
      const lh = new THREE.Group();
      lh.position.set(-10.5, 0, -9.2);
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6, 1), mats.toon('#6c7785'));
      rock.scale.set(1.3, 0.45, 1.1);
      rock.position.y = 0.4;
      lh.add(rock);
      for (let s = 0; s < 5; s++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.95 - s * 0.08, 1.05 - s * 0.08, 1.15, 14),
          mats.toon(s % 2 === 0 ? '#e62e3d' : '#ffffff'),
        );
        seg.position.y = 1.2 + s * 1.12;
        lh.add(seg);
      }
      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.68, 0.68, 0.9, 12),
        mats.toon('#fff599', { emissive: '#ffcc00', emissiveIntensity: 0.95 }),
      );
      lantern.position.y = 6.9;
      lh.add(lantern);
      const lhRoof = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.95, 12), mats.toon('#e62e3d'));
      lhRoof.position.y = 7.75;
      lh.add(lhRoof);
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(1.8, 7.5, 10, 1, true),
        beamMaterial('#fff7aa', 0.5),
      );
      beam.name = 'trail';
      beam.rotation.z = Math.PI / 2;
      beam.position.set(4.1, 6.9, 0);
      const beamPivot = new THREE.Group();
      beamPivot.userData.spinAxis = 'y';
      beamPivot.add(beam);
      lh.add(beamPivot);
      spinParts.push(beamPivot);
      group.add(lh);

      // Bobbing Cartoon Red-and-White Fishing Trawler out in the open harbor!
      const boat = new THREE.Group();
      boat.position.set(-1.5, 0.35, -7.8);
      const hull = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 2.0), mats.toon('#1f4c8c'));
      hull.position.y = 0.4;
      boat.add(hull);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.28, 2.08), mats.toon('#ff334b'));
      stripe.position.y = 0.85;
      boat.add(stripe);
      const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.55, 1.55), mats.toon('#ffffff'));
      wheelhouse.position.set(0.55, 1.65, 0);
      boat.add(wheelhouse);
      const cabinWin = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.62, 1.2), mats.toon('#66e0ff', { emissive: '#00b4ff', emissiveIntensity: 0.45 }));
      cabinWin.position.set(0.55, 1.85, 0);
      boat.add(cabinWin);
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 1.2, 10), mats.toon('#ffd836'));
      funnel.position.set(-0.9, 1.55, 0);
      boat.add(funnel);
      swayParts.push({ obj: boat, phase: 0.8 });
      group.add(boat);

      // Harbor Fish Crates & Buoy Balls on the right pier!
      for (const [cx, cz] of [[7.8, -3.2], [9.4, -2.9], [8.5, 5.2]] as const) {
        const crate = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.25, 1.45), mats.toon('#c48440'));
        crate.position.set(cx, 0.85, cz);
        crate.rotation.y = cx * 0.3;
        group.add(crate);
      }

      // 3 Gliding White Seagulls circling gently over the harbor!
      for (let gIdx = 0; gIdx < 3; gIdx++) {
        const gull = new THREE.Group();
        const gb = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.45, 5, 8), mats.toon('#ffffff'));
        gb.rotation.z = Math.PI / 2;
        gull.add(gb);
        for (const sz of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.72), mats.toon('#f0f6ff'));
          wing.position.set(0, 0.08, sz * 0.36);
          wing.rotation.x = sz * -0.25;
          gull.add(wing);
        }
        gull.position.set(0, 5.8 + gIdx * 0.65, -4);
        gull.userData.baseY = 5.8 + gIdx * 0.65;
        group.add(gull);
        drifters.push({
          obj: gull,
          baseAngle: gIdx * 2.1,
          radius: 7.5 + gIdx * 1.6,
          speed: 0.28 + gIdx * 0.05,
          bobPhase: gIdx * 1.5,
        });
      }
      break;
    }

    case 'sawmill': {
      // Straight Horizontal Split-Rail Ranch Fence + Red Alpine Timber Sawmill Barn + Mountain Horizon (NO circular fence!)
      for (let x = -18; x <= 18; x += 3.0) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 1.45, 7), mats.toon('#7a4824'));
        post.position.set(x, 0.72, -5.6);
        group.add(post);
      }
      for (const ry of [0.55, 1.05]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(38, 0.14, 0.14), mats.toon('#9e5f2c'));
        rail.position.set(0, ry, -5.6);
        group.add(rail);
      }
      // Red Alpine Timber Sawmill Barn with Spinning Wooden Waterwheel!
      const barn = new THREE.Group();
      barn.position.set(-1.2, 0, -9.8);
      const barnBody = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.6, 3.4), mats.toon('#d92b3a'));
      barnBody.position.y = 1.8;
      barn.add(barnBody);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.4, 4), mats.toon('#59331c'));
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(1.18, 1, 0.78);
      roof.position.y = 4.65;
      barn.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.2, 0.16), mats.toon('#fff5e6'));
      door.position.set(0, 1.1, 1.72);
      barn.add(door);
      const loftWin = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 0.85, 0.16),
        mats.toon('#ffe985', { emissive: '#ffaa00', emissiveIntensity: 0.45 }),
      );
      loftWin.position.set(0, 2.95, 1.72);
      barn.add(loftWin);
      const wheel = new THREE.Group();
      wheel.position.set(3.35, 1.9, 0.35);
      wheel.rotation.y = Math.PI / 2;
      wheel.add(new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.16, 8, 18), mats.toon('#9e5f2c')));
      for (let s = 0; s < 8; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.2, 0.18), mats.toon('#c48040'));
        spoke.rotation.z = (s * Math.PI) / 4;
        wheel.add(spoke);
      }
      barn.add(wheel);
      spinParts.push(wheel);
      group.add(barn);

      // Stacked Cut Lumber Rack on the right + Alpine Pines!
      const stack = new THREE.Group();
      stack.position.set(8.6, 0, -4.1);
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 3; c++) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.32, 0.48), mats.toon(r % 2 === 0 ? '#e3b270' : '#c9904c'));
          plank.position.set(0, 0.22 + r * 0.36, (c - 1) * 0.56);
          stack.add(plank);
        }
      }
      group.add(stack);

      for (const [px, pz, sc] of [[-12.5, -8.5, 1.2], [-8.4, -7.8, 0.95], [6.4, -8.8, 1.15], [12.5, -8.0, 1.05]] as const) {
        const pine = new THREE.Group();
        pine.position.set(px, 0, pz);
        pine.scale.setScalar(sc);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 2.2, 8), mats.toon('#6b3f20'));
        trunk.position.y = 1.1;
        pine.add(trunk);
        for (let tier = 0; tier < 3; tier++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(1.75 - tier * 0.35, 2.1, 7), mats.toon('#238c4c'));
          cone.position.y = 2.4 + tier * 1.25;
          pine.add(cone);
        }
        group.add(pine);
      }

      // Distant Snow-Capped Alpine Peaks
      for (const [mx, mz, mr, mh] of [[-14, -22, 6.5, 9.8], [-5, -24, 7.2, 11.4], [6.5, -23, 6.8, 10.6], [15, -22, 6.0, 9.2]] as const) {
        const mtn = new THREE.Group();
        mtn.position.set(mx, -0.2, mz);
        const body = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 6), mats.toon('#5e87a8'));
        body.position.y = mh / 2;
        mtn.add(body);
        const snow = new THREE.Mesh(new THREE.ConeGeometry(mr * 0.36, mh * 0.36, 6), mats.toon('#ffffff'));
        snow.position.y = mh * 0.82;
        mtn.add(snow);
        group.add(mtn);
      }
      break;
    }

    case 'office': {
      // Widescreen Corporate Cubicle Bullpen Corridor with Reactive Red-Alert CRT Monitors!
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(42, 5.4, 0.6), mats.toon('#cbd7e6'));
      backWall.position.set(0, 2.7, -7.8);
      group.add(backWall);
      const baseboard = new THREE.Mesh(new THREE.BoxGeometry(42, 0.32, 0.72), mats.toon('#3b4e73'));
      baseboard.position.set(0, 0.16, -7.75);
      group.add(baseboard);
      // Overhead glowing fluorescent ceiling strips
      for (const fx of [-8, 0, 8]) {
        const light = new THREE.Mesh(
          new THREE.BoxGeometry(4.6, 0.16, 0.55),
          mats.toon('#ffffff', { emissive: '#d6f0ff', emissiveIntensity: 0.9 }),
        );
        light.position.set(fx, 5.2, -7.1);
        group.add(light);
      }
      // 4 Cubicle Workstations with reactive CRT Monitors (green spreadsheets -> flashing RED alert during BOSS AUDIT!!)
      for (const cx of [-9.2, -3.4, 2.4, 8.2]) {
        const cub = new THREE.Group();
        cub.position.set(cx, 0, -5.6);
        const div = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.25, 3.2), mats.toon('#7d94b5'));
        div.position.set(-2.6, 1.12, 0);
        cub.add(div);
        const desk = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 1.75), mats.toon('#d9c2a3'));
        desk.position.set(0, 0.52, -0.4);
        cub.add(desk);
        const crt = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.96, 0.92), mats.toon('#e8e4d8'));
        crt.position.set(0, 1.54, -0.5);
        cub.add(crt);
        const screenMat = new THREE.MeshToonMaterial({ color: '#47ffa3', emissive: '#00d977', emissiveIntensity: 0.55 });
        alertMats.push(screenMat);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.7), screenMat);
        screen.position.set(0, 1.54, -0.02);
        cub.add(screen);
        group.add(cub);
      }
      // Office Water Cooler & Tall Filing Cabinet!
      const cooler = new THREE.Group();
      cooler.position.set(-12.6, 0, -5.4);
      const cBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 0.95), mats.toon('#eef3fa'));
      cBase.position.y = 0.92;
      cooler.add(cBase);
      const jug = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.42, 1.05, 12),
        mats.toon('#7ae6ff', { emissive: '#38c8ff', emissiveIntensity: 0.3, transparent: true, opacity: 0.78 }),
      );
      jug.position.y = 2.35;
      cooler.add(jug);
      group.add(cooler);
      // Coworkers at their desks (backs to us, beside the CRT so the red-alert screens stay visible), on office chairs,
      // and two gossiping at the cooler.
      {
        const seats: CrowdSeat[] = [];
        const chairParts: THREE.BufferGeometry[] = [];
        for (const [k, cx] of [-9.2, -3.4, 2.4, 8.2].entries()) {
          const wx = cx + (k % 2 ? -0.95 : 0.95);
          seats.push({ x: wx, y: 0, z: -4.35, yaw: Math.PI, seated: true, look: { scale: 1 } });
          const seat = new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12);
          seat.translate(wx, 0.6, -4.35);
          const post = new THREE.CylinderGeometry(0.06, 0.06, 0.55, 6);
          post.translate(wx, 0.3, -4.35);
          const foot = new THREE.CylinderGeometry(0.32, 0.36, 0.06, 10);
          foot.translate(wx, 0.03, -4.35);
          chairParts.push(seat, post, foot);
        }
        group.add(new THREE.Mesh(mergeGeometries(chairParts)!, mats.toon('#2b3042')));
        seats.push({ x: -11.4, y: 0, z: -4.9, yaw: -1.2 }, { x: -12.5, y: 0, z: -3.9, yaw: 2.6 });
        crowds.push(buildCrowd(mats, seats, 19));
      }
      break;
    }

    case 'kitchen': {
      // Widescreen Restaurant Prep Kitchen Backsplash & Hanging Copper Pots (for grater_cheese)!
      const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 5.4, 0.55), mats.toon('#fff6e5'));
      wall.position.set(0, 2.7, -7.2);
      group.add(wall);
      const counter = new THREE.Mesh(new THREE.BoxGeometry(36, 1.5, 2.2), mats.toon('#d2dce8'));
      counter.position.set(0, 0.75, -5.9);
      group.add(counter);
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 22, 8), mats.toon('#525d73'));
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, 4.1, -6.65);
      group.add(rail);
      for (const px of [-7.2, -3.6, 0, 3.6, 7.2]) {
        const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 0.2, 16), mats.toon('#e88a3c'));
        pan.rotation.x = Math.PI / 2;
        pan.position.set(px, 3.15, -6.58);
        group.add(pan);
        const hdl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.85, 6), mats.toon('#343c4d'));
        hdl.position.set(px, 3.85, -6.58);
        group.add(hdl);
      }
      // Giant steaming restaurant pasta pot on the back-right!
      // Between the hanging pans and clear of the top-right counter.
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.96, 1.25, 18), mats.toon('#d8e4f2'));
      pot.position.set(5.4, 2.12, -5.8);
      group.add(pot);
      // Line cooks in chef hats behind the counter (it hides their legs), watching the grater.
      {
        const seats: CrowdSeat[] = [];
        for (const [x, yaw] of [[-9.5, 0.3], [-5.4, 0.15], [-1.6, 0], [3.4, -0.15], [6.2, -0.3]] as const) {
          seats.push({ x, y: 0.55, z: -6.55, yaw, look: { hat: 'chef', hatColor: '#ffffff', shirt: '#ffffff' } });
        }
        crowds.push(buildCrowd(mats, seats, 23));
      }
      break;
    }

    case 'laundry': {
      // Pastel Sunlit Laundromat: mint tiled back wall, row of stacked front-load washers, oversized detergent jugs & colorful clothesline!
      const wall = new THREE.Mesh(new THREE.BoxGeometry(42, 6.4, 0.55), mats.toon('#e8fbff'));
      wall.position.set(0, 3.2, -7.8);
      group.add(wall);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(42, 0.55, 0.62), mats.toon('#66e0ff'));
      stripe.position.set(0, 2.2, -7.75);
      group.add(stripe);
      for (const wx of [-9.6, -5.2, -0.8, 3.6, 8.0]) {
        const cab = new THREE.Group();
        cab.position.set(wx, 0, -6.2);
        const box = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.4, 2.1), mats.toon('#ffffff'));
        box.position.y = 1.7;
        cab.add(box);
        const top = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.52, 2.15), mats.toon('#8cecff'));
        top.position.y = 3.25;
        cab.add(top);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.14, 8, 18), mats.toon('#c8d9eb'));
        ring.position.set(0, 1.55, 1.06);
        cab.add(ring);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.82, 16), mats.toon('#44a8e8'));
        glass.position.set(0, 1.55, 1.04);
        cab.add(glass);
        // Giant colorful detergent jug perched on top of every other washer!
        if (Math.abs(wx) > 2) {
          const jug = new THREE.Mesh(
            new THREE.BoxGeometry(0.68, 0.95, 0.48),
            mats.toon(wx < 0 ? '#ff6b35' : '#39d98a'),
          );
          jug.position.set(0.65, 3.98, 0);
          cab.add(jug);
        }
        group.add(cab);
      }
      // Swaying overhead clothesline strung with pastel tees & socks!
      const line = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 26, 6), mats.toon('#ffffff'));
      line.rotation.z = Math.PI / 2;
      line.position.set(0, 5.5, -5.6);
      group.add(line);
      const shirtCols = ['#ff5ea8', '#ffd836', '#4de6ff', '#78f08a', '#c75bff'];
      for (let i = 0; i < 7; i++) {
        const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 0.14), mats.toon(shirtCols[i % shirtCols.length]!));
        cloth.position.set(-9 + i * 3.0, 4.82, -5.6);
        group.add(cloth);
        swayParts.push({ obj: cloth, phase: i * 0.9 });
      }
      break;
    }

    case 'lounge': {
      // Warm Retro Hi-Fi Vinyl Lounge: walnut paneling, glowing neon equalizer bars, vinyl shelves & groovy lava lamps!
      const wall = new THREE.Mesh(new THREE.BoxGeometry(42, 6.8, 0.55), mats.toon('#3d2247'));
      wall.position.set(0, 3.4, -7.8);
      group.add(wall);
      const wainscot = new THREE.Mesh(new THREE.BoxGeometry(42, 2.2, 0.65), mats.toon('#7d4623'));
      wainscot.position.set(0, 1.1, -7.75);
      group.add(wainscot);
      // Glowing Neon Equalizer Columns across the back wall!
      const eqCols = ['#ff3b8d', '#ff9436', '#ffd836', '#39ff7a', '#00f0ff', '#c75bff'];
      for (let i = 0; i < 9; i++) {
        const col = eqCols[i % eqCols.length]!;
        const barH = 1.6 + (i % 3) * 0.95;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, barH, 0.45),
          mats.toon(col, { emissive: col, emissiveIntensity: 0.68 }),
        );
        bar.position.set(-8 + i * 2.0, 2.4 + barH * 0.5, -7.2);
        group.add(bar);
        hopParts.push({ obj: bar, baseY: 2.4 + barH * 0.5, phase: i * 0.7 });
      }
      // Record Crates + Tall Retro Hi-Fi Speakers flanking left & right!
      for (const sx of [-11.4, 11.4]) {
        const spk = new THREE.Group();
        spk.position.set(sx, 0, -5.8);
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 4.6, 1.9), mats.toon('#63371c'));
        cab.position.y = 2.3;
        spk.add(cab);
        for (const [wy, wr] of [[1.45, 0.85], [3.25, 0.55]] as const) {
          const cone = new THREE.Mesh(new THREE.CylinderGeometry(wr, wr * 0.72, 0.18, 16), mats.toon('#1c1b29'));
          cone.rotation.x = Math.PI / 2;
          cone.position.set(0, wy, 0.96);
          spk.add(cone);
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(wr, 0.08, 8, 18),
            mats.toon('#ffd836', { emissive: '#ffaa00', emissiveIntensity: 0.45 }),
          );
          ring.position.set(0, wy, 1.02);
          spk.add(ring);
        }
        group.add(spk);
      }
      // A dance floor of regulars between the speakers, and a mirror ball over them.
      {
        const seats: CrowdSeat[] = [];
        for (let i = 0; i < 14; i++) {
          const x = -8.6 + i * 1.3 + Math.sin(i * 3.1) * 0.3;
          seats.push({ x, y: 0, z: -5.3 - (i % 3) * 0.75, yaw: Math.sin(i * 1.7) * 0.35 });
        }
        crowds.push(buildCrowd(mats, seats, 29));
        const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), mats.toon('#eef6ff', { emissive: '#ffffff', emissiveIntensity: 0.35 }));
        ball.position.set(0, 6.0, -5.2);
        ball.userData.spinAxis = 'y';
        group.add(ball);
        spinParts.push(ball);
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 4), mats.toon('#1c1b29'));
        cord.position.set(0, 7.2, -5.2);
        group.add(cord);
      }
      break;
    }

    case 'factory': {
      // Industrial Cartoon Toy Factory Floor: hazard-stripe back wall, giant overhead spinning gears, steam pipes & Rival spotlight!
      const wall = new THREE.Mesh(new THREE.BoxGeometry(44, 7.2, 0.6), mats.toon('#333d54'));
      wall.position.set(0, 3.6, -7.8);
      group.add(wall);
      const stripeBand = new THREE.Mesh(
        new THREE.BoxGeometry(44, 0.72, 0.68),
        mats.toon('#ffffff', { tex: 'hazardStripe' }),
      );
      stripeBand.position.set(0, 0.55, -7.74);
      group.add(stripeBand);
      // Giant Spinning Overhead Factory Gear Wheels along the back wall!
      for (const [gx, gy, gr, col] of [
        [-9.2, 4.6, 1.85, '#ffd836'],
        [-5.2, 3.6, 1.35, '#ff5c26'],
        [0.4, 4.8, 2.0, '#4de6ff'],
        [6.8, 4.2, 1.65, '#ff3b7d'],
      ] as const) {
        const gear = new THREE.Group();
        gear.position.set(gx, gy, -7.1);
        gear.add(new THREE.Mesh(new THREE.TorusGeometry(gr, 0.28, 8, 18), mats.toon(col)));
        gear.add(new THREE.Mesh(new THREE.CylinderGeometry(gr * 0.35, gr * 0.35, 0.38, 12), mats.toon('#252d42')));
        for (let tIdx = 0; tIdx < 8; tIdx++) {
          const ta = (tIdx * Math.PI) / 4;
          const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.36), mats.toon(col));
          tooth.position.set(Math.cos(ta) * (gr + 0.32), Math.sin(ta) * (gr + 0.32), 0);
          tooth.rotation.z = ta;
          gear.add(tooth);
        }
        group.add(gear);
        spinParts.push(gear);
      }
      // Overhead Industrial Steam Pipes + Glowing Overhead Spotlight over the Rival Arena on the right!
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 34, 12), mats.toon('#6c7a96'));
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, 6.3, -6.5);
      group.add(pipe);
      const spotCone = new THREE.Mesh(
        new THREE.ConeGeometry(2.7, 6.2, 16, 1, true),
        beamMaterial('#ff6688', 0.34),
      );
      spotCone.name = 'trail';
      spotCone.position.set(4.65, 3.6, 1.45);
      group.add(spotCone);
      group.add(lightPool('#ff4d6d', 2.9, 4.65, 1.45, 0.32));
      break;
    }

    case 'bigtop': {
      // Grand Crimson & Cream Circus Big-Top Tent interior: striped curtains, swaying pennants & warm center spotlights!
      // Tall enough that the tent never runs out above the shot (the plate stack grows the camera's framing).
      for (let i = 0; i < 15; i++) {
        const x = -21 + i * 3.0;
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(2.96, 28, 0.55),
          mats.toon(i % 2 === 0 ? '#d91e3b' : '#fff5e0'),
        );
        stripe.position.set(x, 14, -7.8);
        group.add(stripe);
      }
      // Gold scalloped valance where the old tent wall topped out, and a second one higher up the canvas.
      for (const vy of [9.3, 16.5]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(46, 0.55, 0.3), mats.toon('#ffd836'));
        band.position.set(0, vy, -7.4);
        group.add(band);
        for (let i = 0; i < 30; i++) {
          const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.24, 14, 1, false, Math.PI / 2, Math.PI), mats.toon(i % 2 ? '#ffd836' : '#ff3b7d'));
          sc.rotation.x = Math.PI / 2;
          sc.position.set(-22.5 + i * 1.55, vy - 0.28, -7.3);
          group.add(sc);
        }
      }
      // Two trapeze swings hanging high in the tent, swaying.
      for (const tx of [-7.5, 7.5]) {
        const swing = new THREE.Group();
        swing.position.set(tx, 15.6, -6.2);
        for (const sx of [-0.8, 0.8]) {
          const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 6), mats.toon('#fff5e0'));
          rope.position.set(sx, -1.7, 0);
          swing.add(rope);
        }
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 8), mats.toon('#ffd836'));
        bar.rotation.z = Math.PI / 2;
        bar.position.y = -3.4;
        swing.add(bar);
        group.add(swing);
        swayParts.push({ obj: swing, phase: tx * 0.3 });
      }
      // Festive glowing golden pennant bunting string arching overhead!
      const pennantCols = ['#ffd836', '#00f0ff', '#ff4da6', '#39ff7a'];
      for (let i = 0; i < 11; i++) {
        const px = -11 + i * 2.2;
        const py = 6.2 - Math.cos((i - 5) * 0.25) * 0.85;
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.05, 3), mats.toon(pennantCols[i % pennantCols.length]!));
        flag.rotation.z = Math.PI;
        flag.position.set(px, py, -5.6);
        group.add(flag);
        swayParts.push({ obj: flag, phase: i * 0.65 });
      }
      // Glowing warm Circus Spotlight Beam illuminating the Tightrope Waiter at center!
      const spot = new THREE.Mesh(
        new THREE.ConeGeometry(3.2, 8.6, 18, 1, true),
        beamMaterial('#fff3b0', 0.4),
      );
      spot.name = 'trail';
      spot.position.set(0, 4.6, 1.45);
      group.add(spot);
      group.add(lightPool('#fff2a8', 3.4, 0, 1.45, 0.38));
      // Circus bleachers either side of the spotlight, packed. The middle stays open so the plate stack reads
      // against the stripes.
      {
        const seats: CrowdSeat[] = [];
        const tiers: THREE.BufferGeometry[] = [];
        const lips: THREE.BufferGeometry[] = [];
        for (const side of [-1, 1]) {
          for (let row = 0; row < 4; row++) {
            const z = -3.6 - row * 1.05;
            const top = 0.45 + row * 0.62;
            const xIn = 3.0 + row * 0.35;
            const xOut = 13.5;
            const w = xOut - xIn;
            const cx = side * (xIn + w / 2);
            const tier = new THREE.BoxGeometry(w, top, 1.05);
            tier.translate(cx, top / 2, z);
            tiers.push(tier);
            const lip = new THREE.BoxGeometry(w, 0.1, 0.08);
            lip.translate(cx, top - 0.05, z + 0.53);
            lips.push(lip);
            const n = Math.floor(w / 0.85);
            for (let i = 0; i < n; i++) {
              if ((i * 5 + row * 3 + (side > 0 ? 1 : 0)) % 13 === 6) continue;
              seats.push({ x: side * (xIn + 0.45 + i * 0.85), y: top - 0.66, z: z + 0.05, seated: true, yaw: -side * 0.18 });
            }
          }
        }
        group.add(new THREE.Mesh(mergeGeometries(tiers)!, mats.toon('#7a1426')));
        group.add(new THREE.Mesh(mergeGeometries(lips)!, mats.toon('#ffd836')));
        crowds.push(buildCrowd(mats, seats, 31));
      }
      break;
    }

    case 'range': {
      // Sunlit Carnival Slingshot Shooting Range: striped fairground fence, spinning giant bullseyes & red-white tents!
      for (let i = 0; i < 10; i++) {
        const x = -13.5 + i * 3.0;
        const panel = new THREE.Mesh(
          new THREE.BoxGeometry(2.8, 2.2, 0.35),
          mats.toon(i % 2 === 0 ? '#ff3b5c' : '#fff6e0'),
        );
        panel.position.set(x, 1.1, -6.2);
        group.add(panel);
      }
      // 3 Giant Spinning Carnival Bullseye Targets along the back horizon!
      for (const [tx, ty] of [[-7.2, 4.4], [0.2, 4.8], [7.6, 4.4]] as const) {
        const tgt = new THREE.Group();
        tgt.position.set(tx, ty, -6.8);
        for (const [r, c, z] of [[1.6, '#ff2442', 0], [1.1, '#ffffff', 0.08], [0.55, '#ffd836', 0.16]] as const) {
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.16, 20), mats.toon(c));
          disc.rotation.x = Math.PI / 2;
          disc.position.z = z;
          tgt.add(disc);
        }
        group.add(tgt);
        spinParts.push(tgt);
        // A striped pole holding each target up (they used to float).
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, ty, 8), mats.toon('#fff6e0'));
        pole.position.set(tx, ty / 2, -7.05);
        group.add(pole);
      }
      // Classic Carnival Tent Pavilions on the far left & right!
      for (const sx of [-12.2, 12.2]) {
        const tent = new THREE.Group();
        tent.position.set(sx, 0, -8.5);
        const body = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.6, 3.2, 10), mats.toon('#fff5e0'));
        body.position.y = 1.6;
        tent.add(body);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(3.0, 2.4, 10), mats.toon('#ff2442'));
        roof.position.y = 4.3;
        tent.add(roof);
        group.add(tent);
      }
      // Fairgoers lined up along the fence, bunting along its top, and hay bales and flower tubs out front.
      {
        const seats: CrowdSeat[] = [];
        for (let i = 0; i < 18; i++) {
          if (i === 8 || i === 9) continue; // a gap behind the launcher so it reads against the fence
          const x = -12.4 + i * 1.45 + Math.sin(i * 2.3) * 0.25;
          seats.push({ x, y: 0, z: -5.35 + Math.cos(i * 1.9) * 0.25, yaw: -x * 0.025 });
        }
        crowds.push(buildCrowd(mats, seats, 37));
        const buntCols = ['#ff3b5c', '#ffd836', '#2d8bff', '#39d98a'];
        for (let i = 0; i < 26; i++) {
          const flag = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.5, 3), mats.toon(buntCols[i % buntCols.length]!));
          flag.rotation.z = Math.PI;
          flag.position.set(-14.4 + i * 1.15, 2.05 - Math.abs(Math.sin(i * 0.6)) * 0.2, -6.0);
          group.add(flag);
          swayParts.push({ obj: flag, phase: i * 0.6 });
        }
        const hay: THREE.BufferGeometry[] = [];
        for (const [hx, hz, hy] of [[-6.8, 4.6, 0], [-5.7, 4.9, 0], [-6.25, 4.75, 0.9], [6.4, 4.8, 0], [7.5, 4.6, 0]] as const) {
          const bale = new THREE.CylinderGeometry(0.55, 0.55, 1.1, 12);
          bale.rotateZ(Math.PI / 2);
          bale.translate(hx, 0.55 + hy, hz);
          hay.push(bale);
        }
        group.add(new THREE.Mesh(mergeGeometries(hay)!, mats.toon('#f2c94c')));
        for (const [fx, fz, col] of [[-3.2, 5.4, '#ff3b7d'], [3.4, 5.6, '#ffd836'], [-9.4, 4.2, '#c75bff'], [10.0, 4.4, '#ff8822']] as const) {
          const tub = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.4, 0.55, 10), mats.toon('#b07a45'));
          tub.position.set(fx, 0.28, fz);
          group.add(tub);
          const bloom = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), mats.toon(col));
          bloom.scale.set(1, 0.7, 1);
          bloom.position.set(fx, 0.75, fz);
          group.add(bloom);
        }
      }
      break;
    }

    case 'tower': {
      // The skyscraper itself is render/skyscraper.ts (it grows with the hoist); this is the block around it:
      // windowed neighbours with rooftops and shopfronts, a taller downtown behind, and a street with people in it.
      const winMat = (c: string) => mats.toon(c, { tex: 'cityWindows' });
      const building = (x: number, z: number, w: number, h: number, d: number, col: string, opts: { awning?: string; tank?: boolean; ac?: boolean; antenna?: boolean; far?: boolean } = {}) => {
        const b = new THREE.Group();
        b.position.set(x, 0, z);
        const body = new THREE.Mesh(tileUV(new THREE.BoxGeometry(w, h, d), Math.max(1, Math.round(w / 1.3)), Math.max(1, Math.round(h / 1.6))), winMat(col));
        body.position.y = h / 2;
        b.add(body);
        // Parapet slab (also covers the windows the UV tiling would put on the roof).
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.4, d + 0.3), mats.toon('#f4efe6'));
        roof.position.y = h + 0.2;
        b.add(roof);
        if (opts.awning) {
          // Striped shopfront: glass window + a slanted awning over it.
          const shop = new THREE.Mesh(new THREE.BoxGeometry(w * 0.8, 1.5, 0.12), mats.toon('#bfe9ff', { emissive: '#9fdcff', emissiveIntensity: 0.3 }));
          shop.position.set(0, 1.05, d / 2 + 0.07);
          b.add(shop);
          const aw = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.14, 1.1), mats.toon(opts.awning));
          aw.rotation.x = 0.38;
          aw.position.set(0, 2.15, d / 2 + 0.45);
          b.add(aw);
        }
        if (opts.tank) {
          const tank = new THREE.Group();
          tank.position.set(w * 0.22, h + 0.4, 0);
          for (const [lx, lz] of [[-0.35, -0.35], [0.35, -0.35], [-0.35, 0.35], [0.35, 0.35]] as const) {
            const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), mats.toon('#6b3f20'));
            leg.position.set(lx, 0.45, lz);
            tank.add(leg);
          }
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 12), mats.toon('#b9783f'));
          barrel.position.y = 1.5;
          tank.add(barrel);
          const cap = new THREE.Mesh(new THREE.ConeGeometry(0.7, 0.5, 12), mats.toon('#6b3f20'));
          cap.position.y = 2.35;
          tank.add(cap);
          b.add(tank);
        }
        if (opts.ac) {
          for (const ax of [-0.25, 0.2]) {
            const ac = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.6), mats.toon('#c9d3e3'));
            ac.position.set(w * ax, h + 0.65, -d * 0.15);
            b.add(ac);
          }
        }
        if (opts.antenna) {
          const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 3.2, 6), mats.toon('#c9d3e3'));
          mast.position.y = h + 2.0;
          b.add(mast);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), mats.toon('#ff2442', { emissive: '#ff0000', emissiveIntensity: 0.8 }));
          tip.position.y = h + 3.65;
          b.add(tip);
        }
        if (opts.far) uninked.push(b);
        else group.add(b);
      };
      // Neighbouring pastel shop-houses along the back sidewalk.
      const bgCols = ['#74b9ff', '#ff9ff3', '#ffeaa7', '#a29bfe', '#7ee0b8', '#ffb38a'];
      const awnings = ['#ff3b5c', '#2b9eff', '#2de2a6', '#ffd836'];
      for (let i = 0; i < 8; i++) {
        const bh = 4.8 + (i % 3) * 2.1;
        building(-14.6 + i * 4.6, -8.8, 3.8, bh, 2.8, bgCols[i % bgCols.length]!, {
          awning: awnings[i % awnings.length], tank: i % 3 === 1, ac: i % 3 !== 1,
        });
      }
      // Taller downtown further back, only seen once the hoist zooms out up the skyscraper.
      const farCols = ['#8fb3d9', '#b8a6e0', '#9fd1c4', '#d9b3c7'];
      for (let i = 0; i < 9; i++) {
        const bh = 14 + ((i * 7) % 5) * 5.5;
        const bw = 5 + (i % 3) * 1.5;
        building(-44 + i * 11, -30 - (i % 2) * 8, bw, bh, 5, farCols[i % farCols.length]!, { antenna: bh > 30, tank: i % 4 === 1, ac: i % 2 === 0, far: true });
      }
      // Street furniture on the back sidewalk: lamp posts and trees in planters.
      for (const lx of [-13.2, 3.6, 10.6, 17.4]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 4.4, 8), mats.toon('#394257'));
        pole.position.set(lx, 2.2, -6.5);
        group.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.12), mats.toon('#394257'));
        arm.position.set(lx + 0.4, 4.35, -6.5);
        group.add(arm);
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), mats.toon('#fff599', { emissive: '#ffdf6b', emissiveIntensity: 0.7 }));
        lamp.position.set(lx + 0.8, 4.2, -6.5);
        group.add(lamp);
      }
      for (const tx of [0.4, 7.1, 14.0]) {
        const planter = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 1.2), mats.toon('#b9783f'));
        planter.position.set(tx, 0.3, -6.4);
        group.add(planter);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.4, 8), mats.toon('#8c532b'));
        trunk.position.set(tx, 1.3, -6.4);
        group.add(trunk);
        const crown = new THREE.Mesh(new THREE.SphereGeometry(1.0, 12, 10), mats.toon('#35cc5c'));
        crown.position.set(tx, 2.5, -6.4);
        group.add(crown);
        swayParts.push({ obj: crown, phase: tx });
      }
      // Parked cars at the far curb (a yellow taxi among them).
      for (const [cx, col] of [[9.2, '#ffd026'], [14.8, '#ff6b8b'], [20.4, '#70d6ff']] as const) {
        const car = new THREE.Group();
        car.position.set(cx, 0, -4.4);
        const bodyC = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.8, 1.5), mats.toon(col));
        bodyC.position.y = 0.65;
        car.add(bodyC);
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.7, 1.36), mats.toon('#bfe9ff', { emissive: '#9fdcff', emissiveIntensity: 0.25 }));
        cabin.position.set(-0.15, 1.35, 0);
        car.add(cabin);
        if (col === '#ffd026') {
          const sign = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.25, 0.3), mats.toon('#ffffff'));
          sign.position.set(-0.15, 1.85, 0);
          car.add(sign);
        }
        for (const [wx, wz] of [[-0.95, 0.76], [0.95, 0.76], [-0.95, -0.76], [0.95, -0.76]] as const) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12), mats.toon('#1c1b29'));
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.34, wz);
          car.add(wheel);
        }
        group.add(car);
      }
      // A hot-dog cart with a striped umbrella.
      {
        const cart = new THREE.Group();
        cart.position.set(5.4, 0, -5.9);
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.0, 0.9), mats.toon('#e8f2ff'));
        box.position.y = 0.85;
        cart.add(box);
        for (const wx of [-0.6, 0.6]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 12), mats.toon('#1c1b29'));
          wheel.rotation.x = Math.PI / 2;
          wheel.position.set(wx, 0.3, 0.5);
          cart.add(wheel);
        }
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6), mats.toon('#c9d3e3'));
        pole.position.y = 2.1;
        cart.add(pole);
        const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.3, 0.6, 8), mats.toon('#ff3b5c'));
        umbrella.position.y = 3.0;
        cart.add(umbrella);
        group.add(cart);
      }
      // Onlookers on the sidewalk craning up at the piano (instanced: people.ts); they cheer each delivered floor.
      const onlookers: CrowdSeat[] = [];
      for (let i = 0; i < 9; i++) {
        onlookers.push({
          x: 1.5 + i * 0.85 + (i % 2) * 0.2,
          y: 0,
          z: -4.8 - (i % 3) * 0.5,
          yaw: -0.55 + (i % 3) * 0.12,
          lookUp: 0.55,
          leanBack: 0.12,
        });
      }
      crowds.push(buildCrowd(mats, onlookers, 7));
      // Classic red fire hydrant on the sidewalk right!
      const hydrant = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.95, 10), mats.toon('#ff2442'));
      hydrant.position.set(6.4, 0.48, -1.6);
      group.add(hydrant);
      break;
    }

    case 'alpine': {
      // Distant range behind the cable car's mountainside (the slope itself lives in cablecar.ts), built as
      // overlapping silhouette layers that each reach far below the one in front, so nothing floats: a forested
      // foothill ridge, a snow-streaked middle ridge, then the big peaks rising out of it. Fog pales each layer.
      const ridge = (z: number, baseY: number, topY: number, amp: number, seed: number, color: string, snowAbove?: number) => {
        const pts: THREE.Vector2[] = [new THREE.Vector2(-120, baseY)];
        for (let x = -120; x <= 120; x += 5) {
          const h = topY + amp * (0.55 * Math.sin(x * 0.07 + seed) + 0.3 * Math.sin(x * 0.19 + seed * 2.3) + 0.15 * Math.sin(x * 0.41 + seed * 5.1));
          pts.push(new THREE.Vector2(x, h));
        }
        pts.push(new THREE.Vector2(120, baseY));
        const geo = new THREE.ShapeGeometry(new THREE.Shape(pts));
        const m = new THREE.Mesh(geo, mats.toon(color));
        m.position.z = z;
        group.add(m);
        if (snowAbove !== undefined) {
          // Snow on every crest above `snowAbove`: a second silhouette clipped to the crests (offset slightly forward).
          for (let i = 1; i < pts.length - 2; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            const c = pts[i + 2];
            if (b.y > a.y && b.y > c.y && b.y > snowAbove) {
              const drop = Math.min(b.y - a.y, b.y - c.y, 3.2) * 0.75;
              const sa = new THREE.Vector2().lerpVectors(b, a, drop / Math.max(0.01, b.y - a.y));
              const sc = new THREE.Vector2().lerpVectors(b, c, drop / Math.max(0.01, b.y - c.y));
              const mid = new THREE.Vector2(b.x, b.y - drop * 0.55);
              const cap = new THREE.Mesh(
                new THREE.ShapeGeometry(new THREE.Shape([sa, new THREE.Vector2((sa.x + mid.x) / 2, mid.y - drop * 0.25), mid, new THREE.Vector2((sc.x + mid.x) / 2, mid.y + drop * 0.1), sc, b])),
                mats.toon('#ffffff'),
              );
              cap.position.z = z + 0.05;
              group.add(cap);
            }
          }
        }
      };
      ridge(-34, -40, -4.5, 3.2, 0.7, '#4d7f86');
      ridge(-56, -50, 3.5, 6.5, 2.1, '#7d9cc0', 5.5);
      // Big peaks: a main cone with two lower shoulders each, bases sunk deep behind the middle ridge.
      for (const [mx, mz, mr, top] of [
        [-46, -84, 19, 24], [-12, -94, 23, 30], [22, -88, 18, 22], [54, -82, 16, 18],
      ] as const) {
        const mtn = new THREE.Group();
        mtn.position.set(mx, top, mz);
        for (const [ox, oz, sr, sh] of [[0, 0, 1, 1], [-0.55, 0.15, 0.68, 0.62], [0.6, 0.1, 0.62, 0.55]] as const) {
          const r = mr * sr;
          const h = (top + 30) * sh;
          const body = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mats.toon('#8aa6cc'));
          body.position.set(ox * mr, -(top + 30) + h / 2 - (1 - sh) * 4, oz * mr);
          body.rotation.y = ox * 1.3;
          mtn.add(body);
          const snow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.34, h * 0.34, 6), mats.toon('#ffffff'));
          snow.position.set(body.position.x, body.position.y + h * 0.33 + 0.02, body.position.z);
          snow.rotation.y = body.rotation.y;
          mtn.add(snow);
        }
        group.add(mtn);
      }
      break;
    }

    case 'fair': {
      // County fair: red barn, hay bales, bleachers of cheering blobs, bunting and a distant Ferris wheel.
      const barn = new THREE.Group();
      // Far enough back that the whole roofline fits the landscape shot instead of a dark wedge in the corner.
      barn.position.set(-12.5, 0, -15);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 4), mats.toon('#c8322b'));
      walls.position.y = 2;
      barn.add(walls);
      // Gable end facing the camera (red triangle over the door) under two shingled roof slabs.
      const gableShape = new THREE.Shape([new THREE.Vector2(-3, 0), new THREE.Vector2(3, 0), new THREE.Vector2(0, 2.1)]);
      const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(gableShape, { depth: 4, bevelEnabled: false }), mats.toon('#c8322b'));
      gable.position.set(0, 4, -2);
      barn.add(gable);
      for (const side of [-1, 1]) {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.22, 4.5), mats.toon('#5b2a1e'));
        slab.rotation.z = -side * Math.atan2(2.1, 3);
        slab.position.set(side * 1.5, 5.15, 0);
        barn.add(slab);
      }
      const loft = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.1), mats.toon('#f7f2e6'));
      loft.position.set(0, 4.75, 2.03);
      barn.add(loft);
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 0.1), mats.toon('#f7f2e6'));
      door.position.set(0, 1.3, 2.02);
      barn.add(door);
      for (const r of [-1, 1]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.3, 0.12), mats.toon('#c8322b'));
        brace.position.set(0, 1.3, 2.08);
        brace.rotation.z = r * 0.7;
        barn.add(brace);
      }
      group.add(barn);
      // Hay bales stacked at the arena corners.
      const hay = mats.toon('#f2c94c');
      for (const [hx, hz, hy] of [[-7.6, -2.6, 0], [-6.4, -2.9, 0], [-7.0, -2.75, 0.9], [7.2, -2.6, 0], [8.4, -2.8, 0], [7.8, -2.7, 0.9]] as const) {
        const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.1, 12), hay);
        bale.rotation.z = Math.PI / 2;
        bale.position.set(hx, 0.55 + hy, hz);
        group.add(bale);
      }
      // Bleachers with a crowd of fans behind the pit (instanced: people.ts), plus a few standing at the rail.
      const seats: CrowdSeat[] = [];
      for (let row = 0; row < 3; row++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(14, 0.3, 1.1), mats.toon('#b07a45'));
        plank.position.set(0, 0.5 + row * 0.75, -5.4 - row * 1.1);
        group.add(plank);
        for (let i = 0; i < 12; i++) {
          if ((i * 7 + row * 3) % 11 === 4) continue; // a few empty seats read as a real crowd
          seats.push({ x: -6.2 + i * 1.12 + (row % 2) * 0.5, y: 0.65 + row * 0.75 - 0.66, z: -5.4 - row * 1.1 + 0.05, seated: true, yaw: (i - 6) * -0.03 });
        }
      }
      for (const [sx, sz, yaw] of [[-8.9, -3.9, 0.4], [-8.2, -4.4, 0.25], [8.6, -4.0, -0.4], [9.3, -4.5, -0.5]] as const) {
        seats.push({ x: sx, y: 0, z: sz, yaw });
      }
      crowds.push(buildCrowd(mats, seats, 3));
      // Bunting strung over the arena.
      const buntCols = ['#ff3b5c', '#ffd836', '#2d8bff', '#ffffff'];
      for (let i = 0; i < 22; i++) {
        const u = i / 21;
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 3), mats.toon(buntCols[i % buntCols.length]!));
        flag.rotation.x = Math.PI;
        flag.position.set(-10 + u * 20, 5.6 - Math.sin(u * Math.PI) * 0.9, -3.2);
        group.add(flag);
        swayParts.push({ obj: flag, phase: i * 0.5 });
      }
      for (const px of [-10.2, 10.2]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6, 8), mats.toon('#f7f2e6'));
        pole.position.set(px, 3, -3.2);
        group.add(pole);
      }
      // Distant Ferris wheel.
      const wheel = new THREE.Group();
      wheel.position.set(12, 8.5, -22);
      wheel.add(new THREE.Mesh(new THREE.TorusGeometry(6, 0.22, 8, 32), mats.toon('#ffffff')));
      for (let s = 0; s < 8; s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.14, 12, 0.14), mats.toon('#f7f2e6'));
        spoke.rotation.z = (s * Math.PI) / 8;
        wheel.add(spoke);
        const car = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.7), mats.toon(buntCols[s % 3]!));
        const a = (s * Math.PI) / 4;
        car.position.set(Math.cos(a) * 6, Math.sin(a) * 6, 0);
        wheel.add(car);
      }
      group.add(wheel);
      spinParts.push(wheel);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 9.5, 0.3), mats.toon('#f7f2e6'));
      legL.position.set(9.6, 4.2, -22);
      legL.rotation.z = -0.25;
      group.add(legL);
      const legR = legL.clone();
      legR.position.x = 14.4;
      legR.rotation.z = 0.25;
      group.add(legR);
      // Near-side white picket fence + sunflowers: fills the foreground grass a tall (portrait) shot shows under the pit.
      // Pickets and rails merge into one mesh so the run costs one draw call (two with its ink hull).
      const fenceParts: THREE.BufferGeometry[] = [];
      for (let i = 0; i <= 44; i++) {
        const x = -11 + i * 0.5;
        const picket = new THREE.BoxGeometry(0.22, 0.7, 0.08);
        picket.translate(x, 0.35, 7.2);
        fenceParts.push(picket);
        const tip = new THREE.ConeGeometry(0.16, 0.2, 4);
        tip.rotateY(Math.PI / 4);
        tip.translate(x, 0.8, 7.2);
        fenceParts.push(tip);
      }
      for (const ry of [0.22, 0.55]) {
        const rail = new THREE.BoxGeometry(22.4, 0.1, 0.06);
        rail.translate(0, ry, 7.14);
        fenceParts.push(rail);
      }
      const fence = new THREE.Mesh(mergeGeometries(fenceParts)!, mats.toon('#fbf7ee'));
      for (const g of fenceParts) g.dispose();
      group.add(fence);
      for (const [fx, fz, fh] of [[-8.2, 7.7, 1.1], [-7.6, 7.85, 0.85], [-2.4, 7.75, 0.95], [2.9, 7.8, 0.9], [7.4, 7.7, 1.15], [8.0, 7.9, 0.8]] as const) {
        const flower = new THREE.Group();
        flower.position.set(fx, 0, fz);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, fh, 6), mats.toon('#3f9a3a'));
        stem.position.y = fh / 2;
        flower.add(stem);
        const petals = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.06, 10), mats.toon('#ffd23f'));
        petals.rotation.x = Math.PI / 2 - 0.25;
        petals.position.y = fh;
        flower.add(petals);
        const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), mats.toon('#6b3d1f'));
        eye.rotation.x = Math.PI / 2 - 0.25;
        eye.position.set(0, fh, 0.03);
        flower.add(eye);
        group.add(flower);
        swayParts.push({ obj: flower, phase: fx * 0.7 });
      }
      break;
    }

    case 'loading_screen':
    default: {
      // Widescreen Infinite Retro Cyberspace Corridor (NO circular ring!)
      for (let i = 0; i < 6; i++) {
        const x = -12.5 + i * 5.0;
        const z = -6.8 - (i % 2) * 1.8;
        if (i % 2 === 0) {
          const gear = new THREE.Group();
          gear.position.set(x, 2.9 + (i % 3) * 0.5, z);
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(1.15, 0.24, 8, 16),
            mats.toon(i % 4 === 0 ? '#00f0ff' : '#ffd836', {
              emissive: i % 4 === 0 ? '#00b8ff' : '#ff9900',
              emissiveIntensity: 0.48,
            }),
          );
          gear.add(ring);
          for (let tIdx = 0; tIdx < 8; tIdx++) {
            const ta = (tIdx * Math.PI) / 4;
            const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.34), mats.toon('#ffffff'));
            tooth.position.set(Math.cos(ta) * 1.36, Math.sin(ta) * 1.36, 0);
            tooth.rotation.z = ta;
            gear.add(tooth);
          }
          group.add(gear);
          spinParts.push(gear);
        } else {
          const cart = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.6, 0.44), mats.toon('#27325e'));
          cart.position.set(x, 1.9, z);
          group.add(cart);
          const label = new THREE.Mesh(
            new THREE.BoxGeometry(1.5, 1.38, 0.48),
            mats.toon(i % 3 === 0 ? '#ff3b7d' : '#39ff7a', {
              emissive: i % 3 === 0 ? '#ff1f5a' : '#00d964',
              emissiveIntensity: 0.42,
            }),
          );
          label.position.set(x, 2.1, z);
          group.add(label);
        }
      }
      // A giant pixel mouse cursor, a spinning hourglass and data cubes drifting up through the void.
      {
        const cursorShape = new THREE.Shape([
          new THREE.Vector2(0, 0), new THREE.Vector2(0, -2.2), new THREE.Vector2(0.55, -1.7), new THREE.Vector2(0.95, -2.6),
          new THREE.Vector2(1.35, -2.42), new THREE.Vector2(0.95, -1.55), new THREE.Vector2(1.6, -1.55),
        ]);
        const cursor = new THREE.Mesh(new THREE.ExtrudeGeometry(cursorShape, { depth: 0.3, bevelEnabled: false }), mats.toon('#ffffff'));
        cursor.position.set(-10.2, 6.4, -6.2);
        cursor.rotation.z = 0.2;
        group.add(cursor);
        hopParts.push({ obj: cursor, baseY: 6.4, phase: 0.3 });
        const glass = new THREE.Group();
        glass.position.set(10.4, 4.8, -6.4);
        const frameMat = mats.toon('#ffd836', { emissive: '#ff9900', emissiveIntensity: 0.4 });
        for (const y of [-1.25, 1.25]) {
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.22, 12), frameMat);
          cap.position.y = y;
          glass.add(cap);
        }
        const sandMat = mats.toon('#ff3b7d', { emissive: '#ff1f5a', emissiveIntensity: 0.45 });
        for (const sy of [-1, 1]) {
          const bulb = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.15, 12), mats.toon('#7cf3ff', { emissive: '#00c8ff', emissiveIntensity: 0.3 }));
          bulb.rotation.x = sy > 0 ? Math.PI : 0;
          bulb.position.y = sy * 0.58;
          glass.add(bulb);
        }
        const sand = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.5, 12), sandMat);
        sand.position.y = -0.85;
        glass.add(sand);
        glass.userData.spinAxis = 'z';
        group.add(glass);
        spinParts.push(glass);
        const cubeCols = ['#00f0ff', '#ff3b7d', '#ffd836', '#39ff7a'];
        for (let i = 0; i < 10; i++) {
          const col = cubeCols[i % cubeCols.length]!;
          const cube = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), mats.toon(col, { emissive: col, emissiveIntensity: 0.5 }));
          const by = 3.6 + (i % 4) * 1.1;
          cube.position.set(-13 + i * 2.9, by, -5.2 - (i % 3) * 0.9);
          cube.rotation.set(0.6, i, 0.4);
          group.add(cube);
          hopParts.push({ obj: cube, baseY: by, phase: i * 0.8 });
        }
      }
      break;
    }
  }

  addLinearForeground(group, locale, mats);
  group.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh && m.name !== 'trail') {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  addToonOutlines(group, mats, 0.044, '#1b162e');
  for (const o of uninked) group.add(o);
  addInteriorBackdrop(group, locale, true, mats);

  for (const c of crowds) group.add(c.group);
  return { group, spinParts, swayParts, hopParts, drifters, caustics, alertMats, crowds };
}

export function buildLocaleStage(mats: MatFactory): LocaleRig {
  const root = new THREE.Group();
  const turntable = new THREE.Group();
  root.add(turntable);

  const floorMat = new THREE.MeshToonMaterial({ color: '#ffffff' });
  const floorDisk = new THREE.Mesh(new THREE.CylinderGeometry(11.4, 11.4, 0.55, 56), floorMat);
  floorDisk.position.y = -0.28;
  floorDisk.receiveShadow = true;
  turntable.add(floorDisk);

  const guideMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22 });
  const reachGuide = new THREE.Mesh(new THREE.RingGeometry(3.22, 3.36, 48), guideMat);
  reachGuide.rotation.x = -Math.PI / 2;
  reachGuide.position.y = 0.015;
  turntable.add(reachGuide);

  const rimMat = new THREE.MeshToonMaterial({ color: '#ff3b5c' });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(11.55, 0.42, 10, 56), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.02;
  rim.receiveShadow = true;
  root.add(rim);

  const outerGroundMat = new THREE.MeshToonMaterial({ color: '#59c964' });
  const outerGround = new THREE.Mesh(new THREE.RingGeometry(11.45, 42, 56), outerGroundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  outerGround.receiveShadow = true;
  root.add(outerGround);

  // Full widescreen edge-to-edge floor plane used by linear stages (NO circular turntable rim!)
  const linearFloorMat = new THREE.MeshToonMaterial({ color: '#59c964' });
  const linearFloor = new THREE.Mesh(new THREE.PlaneGeometry(76, 52), linearFloorMat);
  linearFloor.rotation.x = -Math.PI / 2;
  linearFloor.position.y = -0.04;
  linearFloor.receiveShadow = true;
  linearFloor.visible = false;
  root.add(linearFloor);

  // Floor vignettes (drawn first among transparents): the turntable fades toward its rim and the outer ground,
  // the linear floor fades away from the belt line, so the play area reads as the lit centre of the shot.
  const orbitVignetteMat = floorVignetteMaterial(0, 0, 1, 1, 6.8, 14, 0.24);
  const orbitVignette = new THREE.Mesh(new THREE.CircleGeometry(42, 64), orbitVignetteMat);
  orbitVignette.rotation.x = -Math.PI / 2;
  orbitVignette.position.y = 0.012;
  orbitVignette.renderOrder = -2;
  orbitVignette.name = 'trail';
  root.add(orbitVignette);
  const linearVignetteMat = floorVignetteMaterial(0, 0.6, 12, 6.5, 0.75, 1.6, 0.22);
  const linearVignette = new THREE.Mesh(new THREE.PlaneGeometry(76, 52), linearVignetteMat);
  linearVignette.rotation.x = -Math.PI / 2;
  linearVignette.position.y = -0.03;
  linearVignette.renderOrder = -2;
  linearVignette.name = 'trail';
  linearVignette.visible = false;
  root.add(linearVignette);

  const floorTexCache = new Map<LocaleId, THREE.CanvasTexture | null>();
  let activeStageKey: string | null = null;
  let sceneryGroup: THREE.Group | null = null;
  let spinParts: THREE.Object3D[] = [];
  let swayParts: Array<{ obj: THREE.Object3D; phase: number }> = [];
  let hopParts: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];
  let drifters: DrifterVignette[] = [];
  let caustics: THREE.Mesh[] = [];
  let alertMats: THREE.MeshToonMaterial[] = [];
  let crowds: Crowd[] = [];

  // Living 3D ambient diorama motes (drifting sakura petals, soap bubbles, sawdust glints, neon stars!)
  const ambientGroup = new THREE.Group();
  const ambientGeo = new THREE.OctahedronGeometry(0.16, 0);
  const ambientMat = new THREE.MeshBasicMaterial({ color: '#ffb7d5', transparent: true, opacity: 0.55 });
  const ambientMotes: Array<{ mesh: THREE.Mesh; baseAngle: number; radius: number; speed: number; yPhase: number }> = [];
  for (let i = 0; i < 12; i++) {
    const m = new THREE.Mesh(ambientGeo, ambientMat);
    m.scale.set(1.2, 0.35, 1.0);
    ambientGroup.add(m);
    ambientMotes.push({
      mesh: m,
      baseAngle: (i / 12) * Math.PI * 2 + (i % 3) * 0.25,
      radius: 4.5 + (i % 7) * 1.4,
      speed: 0.18 + (i % 5) * 0.06,
      yPhase: i * 1.37,
    });
  }
  root.add(ambientGroup);

  // Gradient sky dome (zenith -> horizon haze = fog colour) and a ring of merged cloud puffs: 2 draws, unlit.
  const domeGeo = new THREE.SphereGeometry(190, 24, 12);
  const domeCols = new Float32Array(domeGeo.attributes.position!.count * 3);
  domeGeo.setAttribute('color', new THREE.BufferAttribute(domeCols, 3));
  const domeMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  root.add(dome);
  const paintDome = (zenith: THREE.Color, horizon: THREE.Color) => {
    const pos = domeGeo.attributes.position!;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 190; // -1..1
      const k = Math.min(1, Math.max(0, (h - 0.02) / 0.55));
      c.copy(horizon).lerp(zenith, Math.pow(k, 0.8));
      domeCols[i * 3] = c.r;
      domeCols[i * 3 + 1] = c.g;
      domeCols[i * 3 + 2] = c.b;
    }
    domeGeo.attributes.color!.needsUpdate = true;
  };
  const cloudGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.4;
    const r = 150;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const cy = 26 + (i % 3) * 9;
    const sc = 7 + (i % 4) * 2.2;
    for (const [dx, dy, pr] of [[0, 0, 1], [1.1, -0.25, 0.75], [-1.05, -0.3, 0.7], [0.45, 0.45, 0.7], [-0.5, 0.35, 0.6]] as const) {
      const puff = new THREE.SphereGeometry(pr * sc, 9, 6);
      puff.scale(1.25, 0.8, 0.5);
      // Lay each puff along the ring's tangent so clouds face the middle.
      puff.translate(dx * sc * 1.2, dy * sc, 0);
      puff.rotateY(-a - Math.PI / 2);
      puff.translate(cx, cy, cz);
      cloudGeos.push(puff);
    }
  }
  const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.92, depthWrite: false });
  const cloudRing = new THREE.Mesh(mergeGeometries(cloudGeos)!, cloudMat);
  cloudRing.renderOrder = -9;
  cloudRing.frustumCulled = false;
  root.add(cloudRing);

  const NO_MOTES = new Set<LocaleId>(['kitchen', 'office', 'tower', 'living_room', 'laundry']);
  const AMBIENT_COLOR: Record<LocaleId, string> = {
    courtyard: '#ffa8cc',
    poolside: '#b8f4ff',
    living_room: '#fff2cc',
    carnival: '#ffe033',
    kitchen: '#ffffff',
    gameshow: '#ff4da6',
    cityscape: '#e8f4ff',
    alley: '#00e5ff',
    harbor: '#ccf2ff',
    sawmill: '#f5cc7a',
    office: '#d6eaff',
    swamp: '#e8ff7a',
    loading_screen: '#00f0ff',
    laundry: '#b8f7ff',
    lounge: '#ff66b2',
    factory: '#ffd836',
    bigtop: '#ffe066',
    range: '#fff599',
    tower: '#ffffff',
    alpine: '#ffffff',
    fair: '#fff3d6',
  };

  function switchLocale(locale: LocaleId, isLinear: boolean, scene: THREE.Scene): void {
    const key = `${locale}:${isLinear ? 'lin' : 'orb'}`;
    if (key === activeStageKey) return;
    activeStageKey = key;

    const palette = LOCALE_SKY[locale];
    scene.background = new THREE.Color(palette.bg);
    scene.fog = new THREE.Fog(palette.fog, palette.fogFar ? palette.fogFar * 0.4 : 28, palette.fogFar ?? 60);
    const rig = LIGHT_RIGS[LOCALE_MOOD[locale]];
    const hemiL = scene.getObjectByName('spinfu-hemi') as THREE.HemisphereLight | undefined;
    if (hemiL) {
      hemiL.color.set(rig.sky);
      hemiL.groundColor.set(rig.ground);
      hemiL.intensity = rig.hemi;
    }
    const keyL = scene.getObjectByName('spinfu-key') as THREE.DirectionalLight | undefined;
    if (keyL) {
      keyL.color.set(rig.key);
      keyL.intensity = rig.keyI;
    }
    const rimL = scene.getObjectByName('spinfu-rim') as THREE.DirectionalLight | undefined;
    if (rimL) {
      rimL.color.set(LOCALE_MOOD[locale] === 'night' ? palette.rim : '#ffd0ec');
      rimL.intensity = rig.rimI;
    }
    {
      const horizon = new THREE.Color(palette.fog);
      const zenith = new THREE.Color(palette.bg);
      if (LOCALE_MOOD[locale] === 'night') zenith.multiplyScalar(1 - rig.zenith);
      else zenith.lerp(new THREE.Color('#2f86e8'), rig.zenith);
      paintDome(zenith, horizon);
      cloudRing.visible = CLOUDY.has(locale);
    }
    rimMat.color.set(palette.rim);
    outerGroundMat.color.set(palette.ground);
    outerGroundMat.map = palette.groundTex ? mats.texBank.get(palette.groundTex) : null;
    outerGroundMat.needsUpdate = true;
    ambientMat.color.set(AMBIENT_COLOR[locale]);
    // Pale flecks indoors and in the street read as dust on the lens, not atmosphere.
    ambientGroup.visible = !NO_MOTES.has(locale);

    // Toggle circular turntable vs. full-width linear diorama floor!
    turntable.visible = !isLinear;
    rim.visible = !isLinear;
    outerGround.visible = !isLinear;
    linearFloor.visible = isLinear && !palette.hideLinearFloor;
    orbitVignette.visible = !isLinear;
    linearVignette.visible = linearFloor.visible;

    if (sceneryGroup) {
      root.remove(sceneryGroup);
      for (const c of crowds) c.dispose();
      disposeObject(sceneryGroup, false);
    }
    crowds = [];
    for (const am of alertMats) am.dispose();
    alertMats = [];

    let tex = floorTexCache.get(locale);
    if (tex === undefined) {
      tex = makeFloorTexture(locale);
      floorTexCache.set(locale, tex);
    }
    floorMat.map = tex;
    floorMat.needsUpdate = true;

    if (isLinear) {
      if (palette.groundTex) {
        linearFloorMat.color.set('#ffffff');
        linearFloorMat.map = mats.texBank.get(palette.groundTex);
      } else if (tex) {
        linearFloorMat.color.set('#ffffff');
        linearFloorMat.map = tex;
      } else {
        linearFloorMat.color.set(palette.ground);
        linearFloorMat.map = null;
      }
      linearFloorMat.needsUpdate = true;
    }

    const built = isLinear ? buildLinearScenery(locale, mats) : buildLocaleScenery(locale, mats);
    sceneryGroup = built.group;
    spinParts = built.spinParts;
    swayParts = built.swayParts;
    hopParts = built.hopParts;
    drifters = built.drifters;
    caustics = built.caustics;
    alertMats = built.alertMats;
    crowds = built.crowds;
    root.add(sceneryGroup);
  }

  return {
    root,
    turntable,
    update({
      locale,
      isLinear = false,
      turntableAngle,
      propPop,
      t,
      fever,
      lastSpurt,
      impactPulse = 0,
      midRushActive = false,
      bonked = false,
      crowd,
      scene,
    }) {
      switchLocale(locale, isLinear, scene);
      turntable.rotation.y = isLinear ? 0 : turntableAngle;

      if (sceneryGroup) {
        // Clean cartoon squash-and-stretch pop-in + restrained Fever/Slam groove (no awkward idle jitter!)
        const c1 = 2.1;
        const c3 = c1 + 1;
        const clamped = Math.max(0, Math.min(1, propPop));
        const eased = clamped >= 1 ? 1 : 1 + c3 * Math.pow(clamped - 1, 3) + c1 * Math.pow(clamped - 1, 2);
        const beatFreq = lastSpurt || midRushActive ? 11.2 : 7.2;
        const feverGroove =
          clamped >= 0.99 && (fever || lastSpurt || midRushActive)
            ? 1 + (Math.abs(Math.sin(t * beatFreq)) - 0.35) * (lastSpurt || midRushActive ? 0.055 : 0.035)
            : 1;
        const slamPop = clamped >= 0.99 ? 1 + Math.min(0.05, impactPulse * 0.035) : 1;
        const sy = Math.max(0.05, eased * feverGroove * slamPop);
        const xz = clamped < 1 ? 0.55 + 0.45 / Math.sqrt(Math.max(0.25, eased)) : 1 / Math.sqrt(feverGroove * slamPop);
        sceneryGroup.position.y = -(1 - clamped) * 3.4;
        sceneryGroup.scale.set(xz, sy, xz);
      }

      // Gently animate water & neon grid textures on dynamic outer/linear surfaces!
      const scrollMat = isLinear ? linearFloorMat : outerGroundMat;
      if (scrollMat.map && (locale === 'poolside' || locale === 'harbor' || locale === 'swamp' || locale === 'loading_screen')) {
        scrollMat.map.offset.x = (t * (locale === 'loading_screen' ? 0.14 : 0.045)) % 1;
        scrollMat.map.offset.y = Math.sin(t * 0.45) * 0.04;
      }

      // Animate shimmering pool water caustic rings!
      for (const ring of caustics) {
        const idx = (ring.userData.causticIdx as number) ?? 0;
        const wave = 1 + Math.sin(t * 1.9 + idx * 1.45) * 0.065;
        ring.scale.set(wave, wave, 1);
        const mat = ring.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.16 + Math.abs(Math.sin(t * 1.4 + idx * 1.1)) * 0.22;
      }

      // Animate purposeful drifting vignettes (poolside floaty swimmer + flamingo, harbor seagulls)!
      for (const dr of drifters) {
        const a = dr.baseAngle + t * dr.speed;
        const baseY = (dr.obj.userData.baseY as number | undefined) ?? 0;
        dr.obj.position.set(
          Math.cos(a) * dr.radius,
          baseY + Math.sin(t * 2.1 + dr.bobPhase) * (baseY > 1 ? 0.35 : 0.12),
          Math.sin(a) * dr.radius - (baseY > 1 ? 4.0 : 0),
        );
        dr.obj.rotation.y = -a + Math.PI * 0.5;
        dr.obj.rotation.z = Math.sin(t * 1.7 + dr.bobPhase) * 0.055;
        if (dr.footL && dr.footR) {
          dr.footL.rotation.x = Math.sin(t * 4.4) * 0.24;
          dr.footR.rotation.x = -Math.sin(t * 4.4) * 0.24;
        }
        if (dr.sipArm) {
          // Relaxed periodic sip cycle every ~5.5 seconds: raise tiki drink up to mouth, hold, then rest!
          const cycle = (t + dr.bobPhase) % 5.5;
          const sip =
            cycle < 0.7 ? cycle / 0.7 : cycle < 1.9 ? 1 : cycle < 2.6 ? (2.6 - cycle) / 0.7 : 0;
          const smoothSip = sip * sip * (3 - 2 * sip);
          dr.sipArm.rotation.z = smoothSip * 0.72;
          dr.sipArm.rotation.x = -smoothSip * 0.48;
        }
      }

      // Reactive Office Monitors / Copier LEDs: cheerful spreadsheet mint -> flashing RED alert during BOSS AUDIT!!
      for (const am of alertMats) {
        if (midRushActive || bonked) {
          const flash = 0.55 + Math.abs(Math.sin(t * 16)) * 0.55;
          am.color.set('#ff334d');
          am.emissive.set('#ff0022');
          am.emissiveIntensity = flash;
        } else {
          am.color.set('#47ffa3');
          am.emissive.set('#00d977');
          am.emissiveIntensity = 0.55;
        }
      }

      // Fever / Last-Spurt / Mid-Rush rim glow pulse
      rimMat.emissive.set(midRushActive ? '#ff5522' : fever ? '#ffd836' : lastSpurt ? '#ff2442' : '#000000');
      rimMat.emissiveIntensity =
        midRushActive
          ? 0.42 + Math.sin(t * 16) * 0.22
          : fever
            ? 0.35 + Math.sin(t * 10) * 0.18
            : lastSpurt
              ? 0.28 + Math.sin(t * 14) * 0.16
              : 0;

      // Animate floating ambient diorama particles
      const rising = locale === 'poolside' || locale === 'kitchen' || locale === 'gameshow' || locale === 'loading_screen';
      const moteBoost = fever || midRushActive ? 1.45 : 1;
      for (const p of ambientMotes) {
        const ang = p.baseAngle + t * p.speed * moteBoost;
        const cycle = (t * 0.38 * moteBoost + p.yPhase) % 1;
        const y = rising ? 0.8 + cycle * 6.5 : 7.0 - cycle * 6.2;
        p.mesh.position.set(
          Math.cos(ang) * p.radius + Math.sin(t * 2 + p.yPhase) * 0.45,
          y,
          Math.sin(ang) * p.radius + Math.cos(t * 1.7 + p.yPhase) * 0.45,
        );
        p.mesh.rotation.set(t * 2.1 + p.yPhase, t * 1.4, p.yPhase);
      }

      const spinRate = lastSpurt || midRushActive ? 2.1 : fever ? 1.45 : 0.48;
      for (const s of spinParts) {
        if (s.userData.spinAxis === 'y') s.rotation.y = t * spinRate * 1.5;
        else s.rotation.z = t * spinRate;
      }
      // Subtle gentle wind sway on foliage/banners (no exaggerated rubbery prop-wiggling!)
      for (const sw of swayParts) {
        const swayAmp = fever || lastSpurt || midRushActive ? 0.065 : 0.038;
        sw.obj.rotation.z = Math.sin(t * 2.2 + sw.phase) * swayAmp;
      }
      if (crowds.length) {
        const mood = crowd ?? { cheer: impactPulse > 0.85 ? 1 : fever || midRushActive ? 0.45 : 0, gasp: bonked ? 0.7 : 0 };
        for (const c of crowds) c.update(t, mood);
      }
      // Reactive Bayou Frogs: gentle breathing normally, excited volume-preserving LEAPS on Fever/Frenzy/Slams!
      for (const hp of hopParts) {
        const excited = fever || midRushActive || impactPulse > 0.18;
        if (excited) {
          const hop = Math.abs(Math.sin(t * 7.5 + hp.phase));
          hp.obj.position.y = hp.baseY + hop * (0.95 + impactPulse * 0.55);
          const fSy = hop < 0.2 ? 0.72 + (hop / 0.2) * 0.28 : 1 + Math.sin(((hop - 0.2) / 0.8) * Math.PI) * 0.32;
          const fXZ = 1 / Math.sqrt(fSy);
          hp.obj.scale.set(fXZ, fSy, fXZ);
        } else {
          hp.obj.position.y = hp.baseY;
          const breath = 1 + Math.sin(t * 4.5 + hp.phase) * 0.06;
          hp.obj.scale.set(1 / Math.sqrt(breath), breath, 1 / Math.sqrt(breath));
        }
      }
    },
    dispose() {
      if (sceneryGroup) {
        root.remove(sceneryGroup);
        for (const c of crowds) c.dispose();
        crowds = [];
        disposeObject(sceneryGroup, false);
        sceneryGroup = null;
      }
      for (const am of alertMats) am.dispose();
      alertMats = [];
      ambientGeo.dispose();
      ambientMat.dispose();
      for (const tex of floorTexCache.values()) tex?.dispose();
      floorTexCache.clear();
      floorDisk.geometry.dispose();
      floorMat.dispose();
      reachGuide.geometry.dispose();
      guideMat.dispose();
      rim.geometry.dispose();
      rimMat.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      cloudRing.geometry.dispose();
      cloudMat.dispose();
      outerGround.geometry.dispose();
      outerGroundMat.dispose();
      linearFloor.geometry.dispose();
      linearFloorMat.dispose();
      orbitVignette.geometry.dispose();
      orbitVignetteMat.dispose();
      linearVignette.geometry.dispose();
      linearVignetteMat.dispose();
    },
  };
}
