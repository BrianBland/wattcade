// Procedural illustrated CanvasTexture studio for Spin-Fu!
// Painting crisp stylized surface artwork onto sculpted 3D meshes elevates every weapon, enemy,
// and locale from bare primitives into handcrafted Katamari / arcade toybox art.
import * as THREE from 'three';

export type TexId =
  | 'chineseFan'
  | 'frozenSalmon'
  | 'bowlingBall'
  | 'malletCap'
  | 'vendingFront'
  | 'clockFace'
  | 'notebookPaper'
  | 'officeMemo'
  | 'watermelon'
  | 'fruitCuts'
  | 'carrot'
  | 'buttShorts'
  | 'alleyCarpet'
  | 'oceanWaves'
  | 'bayouWater'
  | 'carnivalTent'
  | 'conveyorBelt'
  | 'hazardStripe'
  | 'logBark'
  | 'woodRing'
  | 'pierWood'
  | 'crateWood'
  | 'gatorScales'
  | 'riverRapids'
  | 'dustFuzz'
  | 'fruitSlice'
  | 'pineappleSkin'
  | 'strawberrySkin'
  | 'loadingGrid'
  | 'laundryTile'
  | 'loungeWood'
  | 'factoryFloor'
  | 'bigtopFloor'
  | 'rangeGrass'
  | 'towerStreet'
  | 'officeCarpet'
  | 'sawmillYard'
  | 'cityWindows';

export interface TexBank {
  get(id: TexId): THREE.CanvasTexture | null;
  disposeAll(): void;
}

function makeCanvas(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildTexture(id: TexId): THREE.CanvasTexture | null {
  switch (id) {
    case 'chineseFan':
      // Illustrated folding fan artwork: ivory silk, crimson rising sun, ink blossom branch, gold waves & border!
      return makeCanvas(512, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#fff7e6');
        bg.addColorStop(0.55, '#ffe8c2');
        bg.addColorStop(1, '#f4b678');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        // Decorative vermilion sun disc
        g.fillStyle = '#e6293d';
        g.beginPath();
        g.arc(w * 0.5, h * 0.44, 62, 0, Math.PI * 2);
        g.fill();

        // Stylized golden seigaiha-inspired wave arcs along lower hem
        g.strokeStyle = '#d48b1c';
        g.lineWidth = 4;
        for (let r = 0; r < 2; r++) {
          for (let x = 0; x <= w + 48; x += 48) {
            for (const rad of [24, 15]) {
              g.beginPath();
              g.arc(x + r * 24, h - 14 + r * 18, rad, Math.PI, 0);
              g.stroke();
            }
          }
        }

        // Ink-painted twisting plum/cherry blossom branch across the fan!
        g.strokeStyle = '#331c1a';
        g.lineWidth = 7;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(40, h * 0.72);
        g.quadraticCurveTo(w * 0.34, h * 0.48, w * 0.56, h * 0.36);
        g.quadraticCurveTo(w * 0.76, h * 0.25, w * 0.9, h * 0.44);
        g.stroke();
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(w * 0.35, h * 0.52);
        g.quadraticCurveTo(w * 0.42, h * 0.26, w * 0.32, h * 0.16);
        g.stroke();

        // Delicate pink cherry blossoms with gold centers
        const blooms = [
          [115, 146], [176, 122], [218, 66], [268, 92],
          [328, 74], [385, 96], [428, 118], [165, 86],
        ] as const;
        for (const [bx, by] of blooms) {
          g.fillStyle = '#ff7ca8';
          for (let p = 0; p < 5; p++) {
            const a = (p * Math.PI * 2) / 5;
            g.beginPath();
            g.arc(bx + Math.cos(a) * 9, by + Math.sin(a) * 9, 7.5, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = '#ffe052';
          g.beginPath();
          g.arc(bx, by, 4.5, 0, Math.PI * 2);
          g.fill();
        }

        // Crisp crimson + gold decorative top trim band
        g.fillStyle = '#d91f3b';
        g.fillRect(0, 0, w, 18);
        g.fillStyle = '#ffd836';
        g.fillRect(0, 18, w, 7);

        // Subtle vertical pleat crease shadows matching the 3D accordion folds
        const folds = 14;
        for (let i = 0; i <= folds; i++) {
          const x = (i / folds) * w;
          g.fillStyle = i % 2 === 0 ? 'rgba(60, 20, 10, 0.16)' : 'rgba(255, 255, 255, 0.2)';
          g.fillRect(x - 3, 0, 6, h);
        }
      });

    case 'frozenSalmon':
      // Steelhead skin (Art Lab spinfu/salmon-weapon r2o4): steel-blue back on top (the body's UVs put the canvas top
      // on the dorsal side), warm salmon flank, pink lateral stripe, pale peach belly, scale arcs, dark back spots.
      return makeCanvas(512, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#1f4f78');
        bg.addColorStop(0.26, '#3d78a6');
        bg.addColorStop(0.44, '#f07650');
        bg.addColorStop(0.53, '#ff5578');
        bg.addColorStop(0.62, '#f07650');
        bg.addColorStop(0.8, '#ffe0d0');
        bg.addColorStop(1, '#ffe0d0');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        g.strokeStyle = 'rgba(230, 245, 255, 0.34)';
        g.lineWidth = 3;
        for (let row = 0; row < 7; row++) {
          for (let col = 0; col < 24; col++) {
            g.beginPath();
            g.arc(col * 22 + (row % 2) * 11, 16 + row * 22, 12, -Math.PI * 0.4, Math.PI * 0.4);
            g.stroke();
          }
        }

        g.fillStyle = '#10263e';
        for (let i = 0; i < 22; i++) {
          g.beginPath();
          g.ellipse(36 + ((i * 82) % 440), 12 + ((i * 34) % 60), 6, 4, 0.2, 0, Math.PI * 2);
          g.fill();
        }
      });

    case 'bowlingBall':
      // Cosmic violet-magenta-cyan marble swirl!
      return makeCanvas(256, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#3a0ca3');
        bg.addColorStop(0.5, '#7209b7');
        bg.addColorStop(1, '#4361ee');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        for (let i = 0; i < 10; i++) {
          g.strokeStyle = i % 2 === 0 ? 'rgba(0, 245, 255, 0.42)' : 'rgba(255, 75, 215, 0.45)';
          g.lineWidth = 10 + (i % 3) * 4;
          g.beginPath();
          const y0 = (i / 10) * h;
          g.moveTo(0, y0);
          g.bezierCurveTo(w * 0.3, y0 - 45, w * 0.7, y0 + 55, w, y0);
          g.stroke();
        }
        // Subtle sparkle flecks
        g.fillStyle = 'rgba(255,255,255,0.65)';
        for (let i = 0; i < 40; i++) {
          g.fillRect((i * 73) % w, (i * 131) % h, 3, 3);
        }
      });

    case 'malletCap':
      // Bold "100t" golden cartoon hammer emblem!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#ffd836';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#c45e00';
        g.lineWidth = 14;
        g.beginPath();
        g.arc(w / 2, h / 2, 112, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = '#ff2438';
        g.beginPath();
        g.arc(w / 2, h / 2, 86, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#fff9d6';
        g.font = 'italic 900 76px "SF Display", Impact, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 8;
        g.strokeStyle = '#180a24';
        g.strokeText('100t', w / 2, h / 2 + 4);
        g.fillText('100t', w / 2, h / 2 + 4);
      });

    case 'vendingFront':
      // Retro Japanese drink vending machine facade with glowing rows of colorful cans!
      return makeCanvas(256, 384, (g, w, h) => {
        g.fillStyle = '#e8243c';
        g.fillRect(0, 0, w, h);
        // Header marquee
        g.fillStyle = '#ffffff';
        g.fillRect(14, 14, w - 28, 38);
        g.fillStyle = '#141829';
        g.font = 'italic 900 28px "SF Display", Impact, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('POP! SODA', w / 2, 34);

        // Glowing chilled glass display window
        g.fillStyle = '#ccefff';
        g.fillRect(18, 64, 158, 178);
        g.strokeStyle = '#1c2438';
        g.lineWidth = 6;
        g.strokeRect(18, 64, 158, 178);

        // 3 shelves of colorful soda cans!
        const canColors = ['#ff2e55', '#2998ff', '#38d957', '#ff9500', '#c75bff'];
        for (let row = 0; row < 3; row++) {
          const sy = 114 + row * 56;
          g.fillStyle = '#53627a';
          g.fillRect(22, sy, 150, 8);
          for (let col = 0; col < 5; col++) {
            const cx = 29 + col * 29;
            g.fillStyle = canColors[(row * 3 + col) % canColors.length]!;
            g.fillRect(cx, sy - 34, 21, 34);
            g.fillStyle = '#ffffff';
            g.fillRect(cx + 3, sy - 24, 15, 7);
          }
        }

        // Coin slot & selection button panel on right
        g.fillStyle = '#252c40';
        g.fillRect(188, 64, 50, 178);
        g.fillStyle = '#33ff99';
        g.fillRect(195, 74, 36, 20);
        for (let b = 0; b < 4; b++) {
          g.fillStyle = b % 2 === 0 ? '#ffd836' : '#ff4d6d';
          g.fillRect(196, 108 + b * 24, 34, 15);
        }

        // Bottom dispense push-flap chute
        g.fillStyle = '#191e2e';
        g.fillRect(20, 266, w - 40, 82);
        g.strokeStyle = '#a0b2cc';
        g.lineWidth = 5;
        g.strokeRect(20, 266, w - 40, 82);
        g.fillStyle = '#3c4663';
        g.fillRect(32, 278, w - 64, 26);
      });

    case 'clockFace':
      // Vintage cream analog alarm clock face with 12 numerals & ticking hands!
      return makeCanvas(256, 256, (g, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        g.fillStyle = '#fffaf0';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#1a1c28';
        g.lineWidth = 10;
        g.beginPath();
        g.arc(cx, cy, 114, 0, Math.PI * 2);
        g.stroke();

        // 12 hour markers
        for (let i = 0; i < 12; i++) {
          const a = (i * Math.PI * 2) / 12 - Math.PI / 2;
          const r0 = i % 3 === 0 ? 80 : 90;
          g.strokeStyle = i % 3 === 0 ? '#d92638' : '#1a1c28';
          g.lineWidth = i % 3 === 0 ? 8 : 4;
          g.beginPath();
          g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
          g.lineTo(cx + Math.cos(a) * 104, cy + Math.sin(a) * 104);
          g.stroke();
        }
        // Bold hour & minute hands
        g.strokeStyle = '#141622';
        g.lineWidth = 10;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx - 46, cy - 34); g.stroke();
        g.lineWidth = 7;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 58, cy - 48); g.stroke();
        g.fillStyle = '#ff2442';
        g.beginPath(); g.arc(cx, cy, 11, 0, Math.PI * 2); g.fill();
      });

    case 'notebookPaper':
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#fffef8';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#92c5f7';
        g.lineWidth = 3;
        for (let y = 24; y < h; y += 22) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
        }
        g.strokeStyle = '#ff7b8a';
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(42, 0); g.lineTo(42, h); g.stroke();
      });

    case 'fruitCuts':
      // 3x2 atlas for fruit-specific slice debris (cells are 256px; see fruitCutGeo in models.ts):
      // row 0: melon flesh disk | melon rind stripes | pineapple skin; row 1: pineapple ring face | pineapple long face.
      return makeCanvas(768, 512, (g) => {
        const C = 256;
        // (0,0) watermelon cut face: green rind edge, pale pith, red flesh, black seeds.
        g.fillStyle = '#1b8a35';
        g.fillRect(0, 0, C, C);
        const disk = (cx: number, cy: number, r: number, col: string): void => {
          g.fillStyle = col;
          g.beginPath();
          g.arc(cx, cy, r, 0, Math.PI * 2);
          g.fill();
        };
        disk(128, 128, 120, '#5fd35a');
        disk(128, 128, 110, '#e9ffd8');
        disk(128, 128, 100, '#ff3355');
        disk(128, 128, 62, '#ff4a66');
        g.fillStyle = '#1a1210';
        for (const [rr, n, off] of [[72, 11, 0], [40, 6, 0.4]] as const) {
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + off;
            g.save();
            g.translate(128 + Math.cos(a) * rr, 128 + Math.sin(a) * rr);
            g.rotate(a);
            g.beginPath();
            g.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
        }
        // (1,0) watermelon rind stripes.
        g.fillStyle = '#2ec455';
        g.fillRect(C, 0, C, C);
        g.fillStyle = '#0f6626';
        for (let x = 0; x < C; x += 36) {
          g.beginPath();
          g.moveTo(C + x, 0);
          for (let y = 0; y <= C; y += 24) g.lineTo(C + x + 12 + Math.sin(y * 0.12) * 5, y);
          for (let y = C; y >= 0; y -= 24) g.lineTo(C + x + Math.cos(y * 0.12) * 4, y);
          g.closePath();
          g.fill();
        }
        // (2,0) pineapple skin: amber diamonds.
        g.fillStyle = '#ffbe1a';
        g.fillRect(2 * C, 0, C, C);
        g.save();
        g.beginPath();
        g.rect(2 * C, 0, C, C);
        g.clip();
        g.strokeStyle = '#c46f00';
        g.lineWidth = 6;
        for (let i = -C; i < 2 * C; i += 32) {
          g.beginPath(); g.moveTo(2 * C + i, 0); g.lineTo(2 * C + i + C, C); g.stroke();
          g.beginPath(); g.moveTo(2 * C + i, C); g.lineTo(2 * C + i + C, 0); g.stroke();
        }
        g.restore();
        // (0,1) pineapple ring face: rind, juicy rays, pale core.
        g.fillStyle = '#c46f00';
        g.fillRect(0, C, C, C);
        disk(128, C + 128, 116, '#ffd23a');
        g.strokeStyle = 'rgba(255, 246, 190, 0.8)';
        g.lineWidth = 5;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          g.beginPath();
          g.moveTo(128 + Math.cos(a) * 40, C + 128 + Math.sin(a) * 40);
          g.lineTo(128 + Math.cos(a) * 108, C + 128 + Math.sin(a) * 108);
          g.stroke();
        }
        disk(128, C + 128, 34, '#fff1a8');
        // (1,1) pineapple lengthwise face: flesh with a pale core stripe, rind on both edges.
        g.fillStyle = '#ffd23a';
        g.fillRect(C, C, C, C);
        g.fillStyle = '#fff1a8';
        g.fillRect(C + 100, C, 56, C);
        g.fillStyle = '#c46f00';
        g.fillRect(C, C, 14, C);
        g.fillRect(2 * C - 14, C, 14, C);
      });

    case 'watermelon':
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#2ec455';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#0f6626';
        for (let x = 0; x < w; x += 36) {
          g.beginPath();
          g.moveTo(x, 0);
          for (let y = 0; y <= h; y += 24) {
            g.lineTo(x + 12 + Math.sin(y * 0.12) * 5, y);
          }
          for (let y = h; y >= 0; y -= 24) {
            g.lineTo(x + Math.cos(y * 0.12) * 4, y);
          }
          g.closePath();
          g.fill();
        }
      });

    case 'carrot':
      return makeCanvas(128, 256, (g, w, h) => {
        g.fillStyle = '#ff7b1a';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#cc5200';
        for (let y = 16; y < h; y += 26) {
          g.fillRect(((y * 7) % 50), y, 42, 4);
        }
      });

    case 'buttShorts':
      return makeCanvas(256, 128, (g, w, h) => {
        g.fillStyle = '#ff3b6b';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff';
        for (let y = 16; y < h; y += 34) {
          for (let x = 16; x < w; x += 34) {
            g.beginPath();
            g.arc(x + ((y / 34) % 2) * 17, y, 9, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'alleyCarpet':
      // Retro 1980s cosmic bowling-alley patterned carpet!
      return makeCanvas(512, 512, (g, w, h) => {
        g.fillStyle = '#1b1140';
        g.fillRect(0, 0, w, h);
        const neon = ['#ff2bd6', '#00f0ff', '#ffe033', '#39ff7a'];
        for (let i = 0; i < 90; i++) {
          const x = (i * 137) % w;
          const y = (i * 211) % h;
          g.strokeStyle = neon[i % neon.length]!;
          g.fillStyle = neon[i % neon.length]!;
          g.lineWidth = 4;
          if (i % 3 === 0) {
            // Neon zigzag squiggle
            g.beginPath();
            g.moveTo(x, y);
            g.lineTo(x + 12, y - 10);
            g.lineTo(x + 24, y);
            g.lineTo(x + 36, y - 10);
            g.stroke();
          } else if (i % 3 === 1) {
            // Retro triangle
            g.beginPath();
            g.moveTo(x, y - 10);
            g.lineTo(x + 10, y + 8);
            g.lineTo(x - 10, y + 8);
            g.closePath();
            g.stroke();
          } else {
            g.beginPath();
            g.arc(x, y, 5, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'oceanWaves':
      return makeCanvas(512, 512, (g, w, h) => {
        g.fillStyle = '#1b8fd9';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(210, 245, 255, 0.55)';
        g.lineWidth = 5;
        for (let row = 0; row < 12; row++) {
          for (let col = 0; col < 8; col++) {
            const x = col * 68 + (row % 2) * 34;
            const y = row * 44;
            g.beginPath();
            g.arc(x, y, 22, Math.PI * 0.15, Math.PI * 0.85);
            g.stroke();
          }
        }
      });

    case 'carnivalTent':
      return makeCanvas(256, 256, (g, w, h) => {
        const stripes = 8;
        const sw = w / stripes;
        for (let i = 0; i < stripes; i++) {
          g.fillStyle = i % 2 === 0 ? '#ff2a4d' : '#fff8e6';
          g.fillRect(i * sw, 0, sw, h);
        }
        g.fillStyle = '#ffd836';
        g.fillRect(0, h - 22, w, 22);
      });

    case 'conveyorBelt':
      // Ribbed industrial dark-slate rubber conveyor belt with bright directional chevrons!
      return makeCanvas(256, 128, (g, w, h) => {
        g.fillStyle = '#2d3345';
        g.fillRect(0, 0, w, h);
        for (let x = 0; x < w; x += 32) {
          g.fillStyle = '#3d465e';
          g.fillRect(x, 0, 12, h);
          g.fillStyle = '#1b202e';
          g.fillRect(x + 12, 0, 4, h);
        }
        // Subtle yellow chevron arrows showing belt travel left -> right!
        g.strokeStyle = 'rgba(255, 216, 54, 0.55)';
        g.lineWidth = 6;
        for (let x = 24; x < w; x += 64) {
          g.beginPath();
          g.moveTo(x - 10, 26);
          g.lineTo(x + 12, h / 2);
          g.lineTo(x - 10, h - 26);
          g.stroke();
        }
      });

    case 'hazardStripe':
      return makeCanvas(256, 64, (g, w, h) => {
        g.fillStyle = '#ffd836';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#1c1e29';
        for (let x = -64; x < w + 64; x += 48) {
          g.beginPath();
          g.moveTo(x, 0);
          g.lineTo(x + 24, 0);
          g.lineTo(x + 48, h);
          g.lineTo(x + 24, h);
          g.closePath();
          g.fill();
        }
      });

    case 'officeMemo':
      // Crisp corporate paperwork with header bar, mini bar chart, text lines & bright red slanted "URGENT!!" stamp!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#fffef7';
        g.fillRect(0, 0, w, h);
        // Header stripe
        g.fillStyle = '#2d4c7a';
        g.fillRect(16, 16, w - 32, 22);
        g.fillStyle = '#ffffff';
        g.fillRect(24, 23, 84, 8);
        // Text rows
        g.fillStyle = '#9aa8bd';
        for (let y = 54; y < 168; y += 18) {
          g.fillRect(20, y, 125 + ((y * 19) % 70), 6);
        }
        // Mini corporate bar chart bottom-left
        const bars = [
          [26, 46, '#2b9eff'],
          [50, 68, '#ff5c33'],
          [74, 38, '#2de2a6'],
          [98, 76, '#ffd836'],
        ] as const;
        for (const [bx, bh, col] of bars) {
          g.fillStyle = col;
          g.fillRect(bx, h - 22 - bh, 18, bh);
        }
        // Bold slanted red "URGENT!!" rubber stamp!
        g.save();
        g.translate(w * 0.62, h * 0.64);
        g.rotate(-0.28);
        g.strokeStyle = '#e6223d';
        g.lineWidth = 6;
        g.strokeRect(-72, -24, 144, 48);
        g.fillStyle = '#e6223d';
        g.font = 'italic 900 30px "SF Display", Impact, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('URGENT!!', 0, 2);
        g.restore();
      });

    case 'bayouWater':
      // Rich sunlit turquoise-teal bayou water with layered organic cel-ripples!
      return makeCanvas(512, 512, (g, w, h) => {
        g.fillStyle = '#128599';
        g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(28, 178, 188, 0.45)';
        for (let i = 0; i < 16; i++) {
          g.beginPath();
          g.ellipse((i * 89) % w, (i * 137) % h, 56 + (i % 3) * 18, 22 + (i % 2) * 8, 0.2, 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = 'rgba(185, 250, 245, 0.48)';
        g.lineWidth = 4;
        g.lineCap = 'round';
        for (let row = 0; row < 10; row++) {
          for (let col = 0; col < 6; col++) {
            const x = col * 88 + (row % 2) * 44;
            const y = row * 52 + 18;
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo(x + 24, y - 9, x + 48, y);
            g.stroke();
          }
        }
      });

    case 'logBark':
      // Deeply grooved pine bark with warm sienna highlights, dark fissures & soft green moss flecks!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#7c4824';
        g.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 14) {
          g.fillStyle = y % 28 === 0 ? '#5e3316' : '#965c32';
          g.fillRect(0, y, w, 7);
          g.fillStyle = '#a86c3e';
          g.fillRect(0, y + 7, w, 2);
        }
        g.fillStyle = '#3d1f0c';
        for (let i = 0; i < 36; i++) {
          g.fillRect((i * 53) % w, (i * 29) % h, 34, 4);
        }
        // Playful cartoon moss patches on the bark
        g.fillStyle = 'rgba(72, 168, 76, 0.65)';
        for (let i = 0; i < 9; i++) {
          g.beginPath();
          g.ellipse((i * 71 + 22) % w, (i * 47 + 16) % h, 14, 7, 0.15, 0, Math.PI * 2);
          g.fill();
        }
      });

    case 'woodRing':
      return makeCanvas(128, 128, (g, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        g.fillStyle = '#f5d69d';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#bf8543';
        g.lineWidth = 4;
        for (const r of [12, 24, 36, 48, 57]) {
          g.beginPath();
          g.arc(cx, cy, r, 0, Math.PI * 2);
          g.stroke();
        }
        // Subtle radial wood split crack
        g.strokeStyle = '#8c5726';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + 42, cy - 22);
        g.stroke();
      });

    case 'pierWood':
      // Weathered nautical pier planks with wood grain, dark board gaps & iron nailheads!
      return makeCanvas(256, 256, (g, w, h) => {
        const tones = ['#b57941', '#a66b36', '#bd8249', '#9d6431'];
        const plankH = 32;
        for (let row = 0; row < h / plankH; row++) {
          const y = row * plankH;
          g.fillStyle = tones[row % tones.length]!;
          g.fillRect(0, y, w, plankH);
          // Subtle wood grain streaks
          g.fillStyle = 'rgba(75, 38, 12, 0.16)';
          g.fillRect(0, y + 8, w, 3);
          g.fillRect(0, y + 20, w, 2);
          // Sun-bleached top lip highlight
          g.fillStyle = 'rgba(255, 234, 196, 0.22)';
          g.fillRect(0, y + 2, w, 2);
          // Dark plank seam
          g.fillStyle = '#4a2910';
          g.fillRect(0, y + plankH - 3, w, 3);
          // Vertical board joint + iron nailheads
          const jointX = ((row * 97 + 44) % (w - 40)) + 20;
          g.fillRect(jointX, y, 3, plankH);
          g.fillStyle = '#2b2429';
          for (const nx of [jointX - 10, jointX + 12]) {
            g.beginPath();
            g.arc(nx, y + 9, 3, 0, Math.PI * 2);
            g.arc(nx, y + plankH - 10, 3, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'crateWood':
      // Harbor cargo shipping crate with framed border, diagonal timber brace & brass corner nails!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#c98e4d';
        g.fillRect(0, 0, w, h);
        // Horizontal slat grooves
        g.fillStyle = '#875524';
        for (let y = 32; y < h; y += 32) g.fillRect(0, y, w, 4);
        // Diagonal timber cross-brace
        g.strokeStyle = '#dfa764';
        g.lineWidth = 28;
        g.beginPath();
        g.moveTo(22, 22);
        g.lineTo(w - 22, h - 22);
        g.stroke();
        g.strokeStyle = '#6e4219';
        g.lineWidth = 4;
        g.strokeRect(20, 20, w - 40, h - 40);
        // Outer wooden frame
        g.strokeStyle = '#e6b270';
        g.lineWidth = 24;
        g.strokeRect(12, 12, w - 24, h - 24);
        g.strokeStyle = '#5c3512';
        g.lineWidth = 5;
        g.strokeRect(2, 2, w - 4, h - 4);
        // Corner rivets
        g.fillStyle = '#332924';
        for (const cx of [16, w - 16]) {
          for (const cy of [16, h - 16]) {
            g.beginPath();
            g.arc(cx, cy, 5, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'gatorScales':
      // Vibrant emerald-to-lime cartoon alligator scales with dark mottled dorsal stripes & glossy sheen!
      return makeCanvas(256, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#1fa644');
        bg.addColorStop(0.55, '#33cf5c');
        bg.addColorStop(1, '#58e06c');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);
        // Dark emerald dorsal bands
        g.fillStyle = 'rgba(14, 92, 36, 0.35)';
        for (let x = 0; x < w; x += 64) {
          g.fillRect(x, 0, 26, h * 0.65);
        }
        // Stylized hexagonal/rounded cartoon scale pattern
        g.strokeStyle = 'rgba(15, 78, 32, 0.45)';
        g.lineWidth = 3;
        for (let row = 0; row < 10; row++) {
          for (let col = 0; col < 10; col++) {
            const x = col * 28 + (row % 2) * 14;
            const y = row * 26 + 10;
            g.beginPath();
            g.arc(x, y, 11, 0, Math.PI);
            g.stroke();
            g.fillStyle = 'rgba(210, 255, 165, 0.24)';
            g.beginPath();
            g.arc(x - 3, y - 2, 3.5, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'riverRapids':
      // Wind-Waker / Mario Sunshine layered cel-water current: sweeping translucent turquoise & crisp foam ribbons!
      return makeCanvas(512, 256, (g, w, h) => {
        const bg = g.createLinearGradient(0, 0, 0, h);
        bg.addColorStop(0, '#0a7fa8');
        bg.addColorStop(0.18, '#14b5d9');
        bg.addColorStop(0.5, '#2ae0f2');
        bg.addColorStop(0.82, '#14b5d9');
        bg.addColorStop(1, '#0a7fa8');
        g.fillStyle = bg;
        g.fillRect(0, 0, w, h);

        // Soft undulating caustic ribbons running horizontally (+X flow)
        for (let band = 0; band < 5; band++) {
          const y0 = 26 + band * 50;
          g.strokeStyle = band % 2 === 0 ? 'rgba(190, 252, 255, 0.42)' : 'rgba(255, 255, 255, 0.28)';
          g.lineWidth = 10 + (band % 2) * 5;
          g.lineCap = 'round';
          g.beginPath();
          for (let x = 0; x <= w; x += 32) {
            const yy = y0 + Math.sin((x / w) * Math.PI * 4 + band * 1.4) * 10;
            if (x === 0) g.moveTo(x, yy);
            else g.lineTo(x, yy);
          }
          g.stroke();
        }

        // Crisp slender whitewater crest streaks & shoreline foam edges!
        g.fillStyle = 'rgba(255, 255, 255, 0.68)';
        for (let x = 0; x < w; x += 48) {
          g.beginPath();
          g.ellipse(x + 24, 12, 26, 7, 0, 0, Math.PI * 2);
          g.ellipse(x + 8, h - 12, 24, 7, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        g.lineWidth = 4;
        for (let i = 0; i < 14; i++) {
          const sx = (i * 73) % (w - 40);
          const sy = 36 + ((i * 59) % (h - 72));
          g.beginPath();
          g.moveTo(sx, sy);
          g.quadraticCurveTo(sx + 22, sy - 6, sx + 44, sy);
          g.stroke();
        }
      });

    case 'dustFuzz':
      // Mottled dusty taupe/charcoal lint texture with tangled cobweb fibers, dark lint flecks & pale dust motes!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#9a928a';
        g.fillRect(0, 0, w, h);
        // Layered dusty blotches for clumpy wool/lint depth
        const blotchColors = ['#7c746c', '#b5ada4', '#69625b', '#cbc3ba', '#8a827a'];
        for (let i = 0; i < 110; i++) {
          const x = (i * 67 + 19) % w;
          const y = (i * 113 + 37) % h;
          const r = 10 + ((i * 23) % 24);
          g.fillStyle = blotchColors[i % blotchColors.length]!;
          g.globalAlpha = 0.42;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
        // Tangled cobweb & stray lint fibers
        g.globalAlpha = 0.55;
        for (let i = 0; i < 85; i++) {
          const x1 = (i * 53) % w;
          const y1 = (i * 89) % h;
          const ang = (i * 1.73) % (Math.PI * 2);
          const len = 14 + (i % 26);
          g.strokeStyle = i % 3 === 0 ? '#dfd8ce' : i % 3 === 1 ? '#4d4742' : '#aba299';
          g.lineWidth = i % 4 === 0 ? 2.2 : 1.1;
          g.beginPath();
          g.moveTo(x1, y1);
          g.quadraticCurveTo(
            x1 + Math.cos(ang + 0.5) * len * 0.55,
            y1 + Math.sin(ang + 0.5) * len * 0.55,
            x1 + Math.cos(ang) * len,
            y1 + Math.sin(ang) * len,
          );
          g.stroke();
        }
        // Tiny trapped dust specks & crumbs
        g.globalAlpha = 0.78;
        for (let i = 0; i < 60; i++) {
          const x = (i * 97 + 11) % w;
          const y = (i * 41 + 23) % h;
          g.fillStyle = i % 7 === 0 ? '#e3b88c' : i % 5 === 0 ? '#f0ece4' : '#3d3834';
          g.fillRect(x, y, 2 + (i % 3), 2 + ((i + 1) % 3));
        }
        g.globalAlpha = 1;
      });

    case 'fruitSlice':
      // Juicy fruit cross-section: crisp outer rind, white pith ring, radial juicy segments, glossy highlight & seeds!
      return makeCanvas(256, 256, (g, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, w, h);
        // Subtle radial wet segment rays (multiplied by the material's juicy fruit color!)
        g.fillStyle = '#fff3f0';
        g.beginPath();
        g.arc(cx, cy, 120, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        g.lineWidth = 8;
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(cx + Math.cos(a) * 112, cy + Math.sin(a) * 112);
          g.stroke();
        }
        // Bright white pith rim
        g.strokeStyle = '#ffffff';
        g.lineWidth = 18;
        g.beginPath();
        g.arc(cx, cy, 114, 0, Math.PI * 2);
        g.stroke();
        // Dark glossy fruit seeds arranged cleanly in a ring
        g.fillStyle = '#221814';
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI * 2) / 10 + 0.18;
          g.save();
          g.translate(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66);
          g.rotate(a + Math.PI / 2);
          g.beginPath();
          g.ellipse(0, 0, 5.5, 10, 0, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
        // Juicy specular shine spot
        g.fillStyle = 'rgba(255, 255, 255, 0.45)';
        g.beginPath();
        g.ellipse(cx - 32, cy - 34, 24, 14, -0.45, 0, Math.PI * 2);
        g.fill();
      });

    case 'pineappleSkin':
      // Golden diamond-hatched pineapple rind with warm amber centers!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#ffbe1a';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#c46f00';
        g.lineWidth = 6;
        const step = 32;
        for (let i = -h; i < w + h; i += step) {
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i + h, h);
          g.stroke();
          g.beginPath();
          g.moveTo(i, h);
          g.lineTo(i + h, 0);
          g.stroke();
        }
        g.fillStyle = '#9e4c00';
        for (let y = 16; y < h; y += step) {
          for (let x = 16; x < w; x += step) {
            g.beginPath();
            g.arc(x, y, 3.5, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'strawberrySkin':
      // Glossy bright ruby strawberry with golden teardrop seeds!
      return makeCanvas(256, 256, (g, w, h) => {
        const grad = g.createLinearGradient(0, 0, 0, h);
        grad.addColorStop(0, '#ff3355');
        grad.addColorStop(1, '#d90f38');
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffe566';
        for (let row = 0; row < 8; row++) {
          const offset = (row % 2) * 16;
          for (let col = 0; col < 8; col++) {
            g.beginPath();
            g.ellipse(col * 32 + 12 + offset, row * 32 + 14, 3.2, 5.2, 0, 0, Math.PI * 2);
            g.fill();
          }
        }
      });

    case 'loadingGrid':
      // Retro neon cyan/indigo arcade grid for the 4th-wall "LOADING MORE GAME..." stage!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#0c1536';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = 'rgba(0, 240, 255, 0.34)';
        g.lineWidth = 3;
        for (let p = 0; p <= w; p += 32) {
          g.beginPath();
          g.moveTo(p, 0);
          g.lineTo(p, h);
          g.stroke();
          g.beginPath();
          g.moveTo(0, p);
          g.lineTo(w, p);
          g.stroke();
        }
        g.fillStyle = 'rgba(255, 216, 54, 0.5)';
        for (let y = 0; y < h; y += 64) {
          for (let x = 0; x < w; x += 64) {
            g.fillRect(x - 3, y - 3, 6, 6);
          }
        }
      });

    case 'laundryTile':
      // Crisp mint-and-cream laundromat checkerboard tiles with grout & chrome floor drains!
      return makeCanvas(256, 256, (g, w, h) => {
        const tile = 64;
        for (let y = 0; y < h; y += tile) {
          for (let x = 0; x < w; x += tile) {
            const even = ((x / tile + y / tile) | 0) % 2 === 0;
            g.fillStyle = even ? '#f4fffc' : '#a8ebd8';
            g.fillRect(x, y, tile, tile);
            g.strokeStyle = '#7ec7b4';
            g.lineWidth = 3;
            g.strokeRect(x + 1.5, y + 1.5, tile - 3, tile - 3);
          }
        }
        // Subtle glossy floor drain in center tile
        g.fillStyle = '#9db3bf';
        g.beginPath();
        g.arc(w / 2, h / 2, 16, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = '#4c6270';
        g.lineWidth = 3;
        g.stroke();
        for (let i = -9; i <= 9; i += 6) {
          g.fillStyle = '#334652';
          g.fillRect(w / 2 + i - 1.5, h / 2 - 10, 3, 20);
        }
      });

    case 'loungeWood':
      // Warm mid-century walnut herringbone/parquet planks with soft neon-magenta sheen!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#4f2c22';
        g.fillRect(0, 0, w, h);
        const plankW = 64;
        const plankH = 32;
        const shades = ['#63382b', '#562e23', '#704132', '#4a261c'];
        for (let row = 0; row < h / plankH; row++) {
          const offset = (row % 2) * (plankW / 2);
          for (let col = -1; col <= w / plankW; col++) {
            const x = col * plankW + offset;
            const y = row * plankH;
            g.fillStyle = shades[(row * 3 + col + 4) % shades.length]!;
            g.fillRect(x, y, plankW - 2, plankH - 2);
            // Warm grain streak
            g.fillStyle = 'rgba(255, 210, 170, 0.08)';
            g.fillRect(x + 4, y + 8, plankW - 12, 3);
            g.fillStyle = 'rgba(20, 8, 12, 0.35)';
            g.fillRect(x, y + plankH - 2, plankW, 2);
          }
        }
        // Subtle warm disco-lounge gold border inlay line
        g.strokeStyle = 'rgba(255, 212, 92, 0.22)';
        g.lineWidth = 3;
        g.strokeRect(4, 4, w - 8, h - 8);
      });

    case 'factoryFloor':
      // Industrial slate-concrete factory slabs with bolted seams & safety-yellow conveyor lane stripes!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#475166';
        g.fillRect(0, 0, w, h);
        // Concrete slab grid
        g.strokeStyle = '#2d3445';
        g.lineWidth = 4;
        g.strokeRect(2, 2, w - 4, h - 4);
        g.beginPath();
        g.moveTo(w / 2, 0); g.lineTo(w / 2, h);
        g.moveTo(0, h / 2); g.lineTo(w, h / 2);
        g.stroke();
        // Subtle concrete speckle & steel floor bolts
        g.fillStyle = 'rgba(255, 255, 255, 0.06)';
        for (let i = 0; i < 42; i++) {
          g.fillRect((i * 59) % w, (i * 97) % h, 5, 5);
        }
        g.fillStyle = '#222836';
        for (const bx of [14, w / 2 - 14, w / 2 + 14, w - 14]) {
          for (const by of [14, h / 2 - 14, h / 2 + 14, h - 14]) {
            g.beginPath();
            g.arc(bx, by, 3.5, 0, Math.PI * 2);
            g.fill();
          }
        }
        // Crisp painted safety-yellow lane strips!
        g.fillStyle = '#ffd836';
        g.fillRect(0, 22, w, 10);
        g.fillRect(0, h - 32, w, 10);
      });

    case 'bigtopFloor':
      // Circus crimson & golden-sawdust striped ring floor with bright star medallions!
      return makeCanvas(256, 256, (g, w, h) => {
        const stripe = 64;
        for (let x = 0; x < w; x += stripe) {
          g.fillStyle = (x / stripe) % 2 === 0 ? '#b82542' : '#d93855';
          g.fillRect(x, 0, stripe, h);
        }
        // Golden sawdust specks
        g.fillStyle = 'rgba(255, 224, 112, 0.35)';
        for (let i = 0; i < 65; i++) {
          g.fillRect((i * 71) % w, (i * 113) % h, 4, 4);
        }
        // Gold circus trim bands + star emblem
        g.fillStyle = '#ffd836';
        g.fillRect(0, 12, w, 8);
        g.fillRect(0, h - 20, w, 8);
        g.save();
        g.translate(w / 2, h / 2);
        g.fillStyle = 'rgba(255, 216, 54, 0.42)';
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? 32 : 14;
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        g.fill();
        g.restore();
      });

    case 'rangeGrass':
      // Sunlit mowed-stripe carnival fairground lawn dotted with daisies.
      return makeCanvas(256, 256, (g, w, h) => {
        const stripe = 64;
        for (let x = 0; x < w; x += stripe) {
          g.fillStyle = (x / stripe) % 2 === 0 ? '#5bc75e' : '#4cb852';
          g.fillRect(x, 0, stripe, h);
        }
        // Subtle clover/grass tufts
        g.fillStyle = 'rgba(32, 118, 42, 0.28)';
        for (let i = 0; i < 48; i++) {
          g.fillRect((i * 53) % w, (i * 89) % h, 4, 9);
        }
        // Daisies and buttercups dotted through the lawn (no chalk lines: they read as a football pitch).
        for (let i = 0; i < 22; i++) {
          const x = (i * 97 + 13) % w;
          const y = (i * 61 + 29) % h;
          const yellow = i % 4 === 0;
          g.fillStyle = yellow ? '#ffe14d' : '#ffffff';
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            g.beginPath();
            g.arc(x + Math.cos(a) * 3.2, y + Math.sin(a) * 3.2, 2.2, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = yellow ? '#ff9a1f' : '#ffd23a';
          g.beginPath();
          g.arc(x, y, 1.8, 0, Math.PI * 2);
          g.fill();
        }
      });

    case 'towerStreet':
      // City apartment sidewalk slabs + dark charcoal asphalt street + white crosswalk stripes!
      return makeCanvas(256, 256, (g, w, h) => {
        // Upper sidewalk slabs
        g.fillStyle = '#c8cfd9';
        g.fillRect(0, 0, w, 96);
        g.strokeStyle = '#9aa4b5';
        g.lineWidth = 4;
        for (let x = 0; x <= w; x += 64) {
          g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 96); g.stroke();
        }
        g.fillStyle = '#adb6c4';
        g.fillRect(0, 88, w, 10);
        // Asphalt road below
        g.fillStyle = '#474f63';
        g.fillRect(0, 98, w, h - 98);
        // Painted yellow double center line + crisp white crosswalk stripes
        g.fillStyle = '#ffd836';
        g.fillRect(0, 174, w, 5);
        g.fillRect(0, 183, w, 5);
        g.fillStyle = 'rgba(245, 248, 255, 0.85)';
        for (let y = 112; y < h - 14; y += 28) {
          g.fillRect(28, y, 52, 14);
        }
      });

    case 'cityWindows':
      // One window cell, tiled by geometry UVs (locales.ts tileUV) across building faces; the material colour tints it.
      return makeCanvas(64, 64, (g, w, h) => {
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#7f9fc8';
        g.fillRect(13, 10, 38, 40);
        g.fillStyle = '#c6def7';
        g.beginPath();
        g.moveTo(13, 10); g.lineTo(34, 10); g.lineTo(13, 34); g.closePath();
        g.fill();
        g.fillStyle = '#ffffff';
        g.fillRect(30, 10, 4, 40);
        g.fillStyle = '#d9d9d9';
        g.fillRect(10, 50, 44, 5);
      });

    case 'officeCarpet':
      // Corporate slate-blue modular carpet tiles with subtle woven flecks & crisp tile grid!
      return makeCanvas(256, 256, (g, w, h) => {
        const tile = 64;
        for (let y = 0; y < h; y += tile) {
          for (let x = 0; x < w; x += tile) {
            const even = ((x / tile + y / tile) | 0) % 2 === 0;
            g.fillStyle = even ? '#5b7399' : '#50678c';
            g.fillRect(x, y, tile, tile);
            g.strokeStyle = '#3d5173';
            g.lineWidth = 2;
            g.strokeRect(x + 1, y + 1, tile - 2, tile - 2);
          }
        }
        // Fine woven carpet flecks
        g.fillStyle = 'rgba(220, 236, 255, 0.14)';
        for (let i = 0; i < 80; i++) {
          g.fillRect((i * 47) % w, (i * 83) % h, 4, 2);
        }
      });

    case 'sawmillYard':
      // Sunlit timber-mill yard: warm mossy grass border, dirt/woodchip yard & golden sawdust scatter!
      return makeCanvas(256, 256, (g, w, h) => {
        g.fillStyle = '#6ab85c';
        g.fillRect(0, 0, w, h);
        // Packed woodchip dirt yard stripes
        g.fillStyle = '#b8844c';
        g.fillRect(0, 48, w, 160);
        g.fillStyle = '#a3703c';
        for (let x = 0; x < w; x += 64) {
          g.fillRect(x, 54, 34, 148);
        }
        // Scattered bright golden wood shavings & sawdust flecks
        const chips = ['#f5d27a', '#e8b654', '#7a4b24', '#ffe599'];
        for (let i = 0; i < 95; i++) {
          g.fillStyle = chips[i % chips.length]!;
          g.fillRect((i * 61) % w, 52 + ((i * 37) % 152), 6, 3);
        }
      });
  }
}

const FLOOR_REPEAT_TEX: ReadonlySet<TexId> = new Set([
  'alleyCarpet',
  'oceanWaves',
  'bayouWater',
  'loadingGrid',
  'laundryTile',
  'loungeWood',
  'factoryFloor',
  'bigtopFloor',
  'rangeGrass',
  'towerStreet',
  'officeCarpet',
  'sawmillYard',
]);

export function createTexBank(): TexBank {
  const cache = new Map<TexId, THREE.CanvasTexture | null>();
  return {
    get(id) {
      if (!cache.has(id)) {
        const tex = buildTexture(id);
        if (tex && FLOOR_REPEAT_TEX.has(id)) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(id === 'towerStreet' ? 5 : 6, id === 'towerStreet' ? 2 : 4);
        } else if (tex && (id === 'conveyorBelt' || id === 'hazardStripe' || id === 'riverRapids')) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(5, 1);
        } else if (tex && id === 'cityWindows') {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        } else if (tex && id === 'pierWood') {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(3, 1);
        }
        cache.set(id, tex);
      }
      return cache.get(id) ?? null;
    },
    disposeAll() {
      for (const tex of cache.values()) tex?.dispose();
      cache.clear();
    },
  };
}
