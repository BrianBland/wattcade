// Under the Sea, Jungle, Desert Canyon, Volcano, Snowy Pass. Same rules as biomes.ts: primitives in the low-res buffer.
import { jungleBackdrop, snowBackdrop, volcanoBackdrop } from './worldPolish';
import { drawMesaRange, DESERT_MESA } from './mesa';
import { disc, noise1, rect, silhouette, tri, wrap, type BiomeLook, type G } from './paint';


function kelp(g: G, h: number, x: number, y: number, t: number) {
  const n = 3 + Math.floor(h * 10) % 3, tall = 18 + h * 16;
  g.strokeStyle = h > 0.1 ? '#2f8f5a' : '#3fae6a'; g.lineWidth = 1.6;
  for (let k = 0; k < n; k++) {
    const bx = x + (k - n / 2) * 2.5;
    g.beginPath(); g.moveTo(bx, y);
    for (let s = 1; s <= 6; s++) { const yy = y - (tall * s) / 6; g.lineTo(bx + Math.sin(t * 1.3 + s * 0.8 + k + h * 9) * (s * 0.6), yy); }
    g.stroke();
  }
}
const underwater: BiomeLook = {
  sky: ['#06304a', '#1b7a9a'], haze: '#0f4a66', ridge: '#16597a', mid: '#c9b27a', ground: '#d8c08a', groundDark: '#b89c66',
  road: '#8a8fa0', roadEdge: '#5a6070', roadKind: 'dust', stars: 0,
  actor: 'fish', particles: 'bubbles', rider: 'scuba', outdoor: false,
  backdrop(g, w, y, u) { silhouette(g, '#0c3d58', w, y, u, 30, 80, 21, 0.3); silhouette(g, '#11506e', w, y + 10, u * 1.5, 16, 50, 22); },
  midProp(g, h, x, y, t) { if (h < 0.18) kelp(g, h, x, y, t); },
  foreProp(g, h, x, y) {
    if (h < 0.15) { g.fillStyle = '#ff9f43'; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; g.fillRect(Math.round(x + Math.cos(a) * 2), Math.round(y - 2 + Math.sin(a) * 2), 1, 1); } rect(g, '#ff9f43', x, y - 2, 1, 1); }
    else if (h < 0.35) disc(g, '#f4e4c8', x, y - 1, 1.3);
    else if (h < 0.5) { g.strokeStyle = '#3fae6a'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y - 4); g.stroke(); }
  },
  celestial(g, w, h, t) {
    // the surface far above, and light shafts that sway
    g.fillStyle = '#7fd4ea40'; for (let x = 0; x < w; x += 6) g.fillRect(x, 2 + Math.sin(x / 9 + t * 1.5) * 1.5, 4, 1);
    for (let i = 0; i < 5; i++) {
      const x = wrap(i * 83 + Math.sin(t * 0.3 + i) * 10, w + 40) - 20;
      g.fillStyle = '#bff3ff14'; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 14, 0); g.lineTo(x + 40, h * 0.75); g.lineTo(x + 18, h * 0.75); g.closePath(); g.fill();
    }
  },
};

function bigTree(g: G, h: number, x: number, y: number, t: number) {
  rect(g, '#4a3220', x - 2, y - 26, 4, 26);
  disc(g, '#1f6b2a', x, y - 30, 10); disc(g, '#2a8a36', x - 6, y - 27, 7); disc(g, '#2a8a36', x + 6, y - 28, 7); disc(g, '#3aa046', x - 2, y - 33, 5);
  g.strokeStyle = '#2f7a2a'; g.lineWidth = 1;
  for (let i = 0; i < 2; i++) { const vx = x - 5 + i * 9; g.beginPath(); g.moveTo(vx, y - 24); g.quadraticCurveTo(vx + Math.sin(t + h * 9 + i) * 2, y - 14, vx + 1, y - 8 - i * 3); g.stroke(); }
}
const jungle: BiomeLook = {
  sky: ['#5fb3d9', '#d6f0c8'], haze: '#4a8a5a', ridge: '#3f8a46', mid: '#2f6e34', ground: '#3a5a22', groundDark: '#2a4418',
  road: '#7a5634', roadEdge: '#5a3e24', roadKind: 'dust', stars: 0,
  actor: 'parrot', particles: 'fireflies', rider: 'road', outdoor: true,
  backdrop: jungleBackdrop,
  midProp(g, h, x, y, t) { if (h < 0.18) bigTree(g, h, x, y, t); },
  foreProp(g, h, x, y) {
    if (h < 0.4) { g.fillStyle = '#4ab85a'; g.fillRect(x, y - 4, 1, 4); g.fillRect(x + 2, y - 5, 1, 5); }
    else if (h < 0.5) { rect(g, '#f1e4c8', x, y - 2, 1, 2); disc(g, '#e74c3c', x + 0.5, y - 3, 1.6); }
    else if (h < 0.56) disc(g, '#ff6bd6', x, y - 2, 1.3);
  },
  celestial(g, w) { disc(g, '#fff6c8', w * 0.7, 20, 8); },
};

export function saguaro(g: G, h: number, x: number, y: number) {
  const tall = 14 + h * 14;
  rect(g, '#3f8a46', x - 2, y - tall, 4, tall);
  rect(g, '#3f8a46', x - 7, y - tall * 0.7, 3, 7); rect(g, '#3f8a46', x - 7, y - tall * 0.7 + 4, 6, 3);
  rect(g, '#3f8a46', x + 4, y - tall * 0.55, 3, 6); rect(g, '#3f8a46', x + 1, y - tall * 0.55 + 3, 6, 3);
  rect(g, '#5aa85a', x - 1, y - tall, 1, tall);
}
const desert: BiomeLook = {
  sky: ['#5aa0e0', '#f6e2b8'], haze: '#d89a6a', ridge: '#d9a066', mid: '#e0b07a', ground: '#e8bf84', groundDark: '#cf9f62',
  road: '#6a6264', roadEdge: '#4a4446', roadKind: 'asphalt', stars: 0,
  actor: 'vulture', weeds: true, particles: 'dust', rider: 'road', outdoor: true,
  backdrop(g, w, y, u) { drawMesaRange(g, w, y, u, DESERT_MESA); },
  midProp(g, h, x, y) { if (h < 0.18) saguaro(g, h, x, y); },
  foreProp(g, h, x, y) {
    if (h < 0.3) rect(g, '#b8865a', x, y - 1, 2, 1);
    else if (h < 0.38) { rect(g, '#3f8a46', x, y - 4, 2, 4); rect(g, '#3f8a46', x - 2, y - 3, 1, 2); }
  },
  celestial(g, w) { disc(g, '#fff2b0', w * 0.25, 26, 11); disc(g, '#ffe680', w * 0.25, 26, 9); },
};

const volcano: BiomeLook = {
  sky: ['#2a0c1a', '#a8382a'], haze: '#3a1a1a', ridge: '#3a2626', mid: '#2e2222', ground: '#2a2020', groundDark: '#ff6a1a',
  road: '#4a3a38', roadEdge: '#ff7a2a', roadKind: 'dust', stars: 0.3,
  actor: 'ember', particles: 'ash', rider: 'road', outdoor: false,
  backdrop: volcanoBackdrop,
  midProp(g, h, x, y) { if (h < 0.18) { tri(g, '#151018', x - 5, y, x + 5, y, x + (h - 0.15) * 20, y - 9 - h * 12); rect(g, '#5a3a6a', x - 1, y - 5, 1, 2); } },
  foreProp(g, h, x, y) {
    if (h < 0.3) rect(g, '#1a1418', x, y - 2, 3, 2);
    else if (h < 0.4) rect(g, '#ff7a2a', x, y - 1, 2, 1);
  },
  celestial(g, w) { disc(g, '#ff9a6a55', w * 0.2, 30, 10); },
};

function pine(g: G, h: number, x: number, y: number) {
  const s = 0.8 + h * 0.8;
  rect(g, '#4a3220', x - 1, y - 4 * s, 2, 4 * s);
  for (let i = 0; i < 3; i++) {
    const yy = y - 4 * s - i * 5 * s, ww = (8 - i * 2) * s;
    tri(g, '#1f5a3a', x - ww, yy, x + ww, yy, x, yy - 8 * s);
    tri(g, '#f4f8ff', x - ww * 0.5, yy - 4 * s, x + ww * 0.5, yy - 4 * s, x, yy - 8 * s);
  }
}
const snow: BiomeLook = {
  sky: ['#6aa8e0', '#e8f2fc'], haze: '#c8d8ec', ridge: '#e4ecf6', mid: '#eef4fb', ground: '#f6f9fd', groundDark: '#c8d4e4',
  road: '#7a7e8a', roadEdge: '#5a5e6a', roadKind: 'asphalt', stars: 0,
  actor: 'bird', particles: 'snow', rider: 'road', outdoor: true,
  backdrop: snowBackdrop,
  midProp(g, h, x, y) { if (h < 0.18) pine(g, h, x, y); },
  foreProp(g, h, x, y) {
    if (h < 0.3) rect(g, '#dfe8f4', x, y - 1, 3, 1);
    else if (h < 0.36) { rect(g, '#a8d8ff', x, y - 2, 1, 2); rect(g, '#a8d8ff', x + 1, y - 3, 1, 1); }
  },
  celestial(g, w) { disc(g, '#fffbe8', w * 0.8, 22, 8); },
};

export const MORE_LOOKS = { underwater, jungle, desert, volcano, snow };
