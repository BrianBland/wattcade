// Approved B1–B4: broad flat shapes, grouped landmarks and quiet animated life.
import { hash01 } from '../sim/terrain';
import { jaggedSkyRock } from './skyRock';
import { skyBackdrop, townBackdrop } from './worldPolish';
import { disc, rect, silhouette, wrap, type BiomeLook, type G } from './paint';


const autumn: BiomeLook = {
  sky: ['#6db5df', '#e4dfc6'], haze: '#bd9c91', ridge: '#bc8956', mid: '#8b9754', ground: '#7f8a49', groundDark: '#667541',
  road: '#555460', roadEdge: '#e0c782', roadKind: 'asphalt', stars: 0, actor: 'bird', particles: 'leaves', rider: 'road', outdoor: true,
  backdrop(g, w, y, u) { silhouette(g, '#bd9c91', w, y, u, 24, 90, 71); silhouette(g, '#bc896f', w, y + 10, u * 1.4, 20, 65, 72); },
  midProp() {},
  foreProp(g, h, x, y) { if (h < 0.16) { rect(g, '#c78735', x, y - 1, 2, 1); rect(g, '#dba34b', x + 3, y + 1, 1, 1); } },
  celestial(g, w) { disc(g, '#fff0af', w * 0.82, 24, 8); },
};

const marsh: BiomeLook = {
  sky: ['#a5d9ca', '#dce8cd'], haze: '#8ab8aa', ridge: '#81b9b5', mid: '#81b9b5', ground: '#77aead', groundDark: '#9ac7bd',
  road: '#d6bb8e', roadEdge: '#96785c', roadKind: 'planks', roadStructure: 'boardwalk', stars: 0, actor: 'gull', rider: 'road', outdoor: true,
  backdrop(g, w, y, u, t) {
    silhouette(g, '#8ab8aa', w, y - 3, u, 18, 70, 81); silhouette(g, '#689c87', w, y + 8, u * 1.4, 16, 38, 82);
    rect(g, '#81b9b5', 0, y + 12, w, 36);
    for (let i = 0; i < 12; i++) rect(g, '#9ccdc2', wrap(i * 41 - u * 0.3 + Math.sin(t + i), w), y + 18 + (i % 4) * 6, 7, 1);
  },
  midProp() {},
  foreProp(g, h, x, y) { if (h < 0.12) rect(g, '#9ccdc2', x, y, 6, 1); },
  celestial(g, w) { disc(g, '#f5e7aa', w * 0.82, 24, 8); },
};

const market: BiomeLook = {
  sky: ['#142e5b', '#3b5077'], haze: '#344366', ridge: '#354364', mid: '#403c56', ground: '#504454', groundDark: '#443b4c',
  road: '#53535e', roadEdge: '#b5a789', roadKind: 'asphalt', stars: 0.6, lights: 0.55, dusk: 0.15, actor: 'none', rider: 'road', outdoor: false,
  backdrop: townBackdrop,
  midProp() {},
  foreProp() {},
  celestial(g, w) { disc(g, '#e9d7a0', w * 0.82, 24, 7); },
};

const sky: BiomeLook = {
  sky: ['#9daef0', '#e1d9ed'], haze: '#b0a9d0', ridge: '#cac3de', mid: '#b3c783', ground: '#a8b875', groundDark: '#8ba16b',
  road: '#ece0b8', roadEdge: '#b6a28c', roadKind: 'stone', roadStructure: 'floating', openSky: true, stars: 0, actor: 'skywhale', rider: 'road', outdoor: false,
  backdrop: skyBackdrop,
  midProp() {},
  foreProp() {},
  celestial(g, w) { disc(g, '#f8edc9', w * 0.82, 24, 7); },
};

/** Continuous road deck with water supports or an airy island underside.
 * Called after road painting, before the rider, so contact/grade never changes. */
export function drawRoadStructure(g: G, kind: 'boardwalk' | 'floating', w: number, h: number, roadY: (x: number) => number, scroll: number, t: number) {
  if (kind === 'boardwalk') {
    // Long cross beams, substantial piers and diagonal braces follow grade.
    for (let x = 0; x < w; x++) rect(g, '#795a43', x, roadY(x) + 6, 1, 4);
    for (let k = Math.floor(scroll / 42) - 1; k < (scroll + w) / 42 + 1; k++) {
      const x = Math.round(k * 42 - scroll), y = roadY(x), nx = x + 42, ny = roadY(nx);
      g.strokeStyle = '#4e5147'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x + 3, y + 11); g.lineTo(nx, ny + 36);
      g.moveTo(x + 3, y + 36); g.lineTo(nx, ny + 11); g.stroke();
      rect(g, '#5c4e41', x, y + 5, 5, 40); rect(g, '#927453', x, y + 5, 2, 36);
      rect(g, '#b8d5c4', x - 4, y + 46, 13, 1);
      rect(g, '#8abbb3', x - 9, y + 49, 19, 1);
    }
    return;
  }
  // Cloud sea is visible below the broken cliff fragments and under the bridge.
  for (let x = 0; x < w; x++) {
    const y = Math.round(roadY(x));
    rect(g, '#ddd7ec', x, y + 6, 1, h - y);
  }
  for (let k = Math.floor(scroll * 0.12 / 90) - 1; k < (scroll * 0.12 + w) / 90 + 1; k++) {
    const x = k * 90 - scroll * 0.12, y = h - 14 + hash01(k * 5) * 8;
    rect(g, '#f1ebf1', x - 28, y, 56, 12); rect(g, '#f1ebf1', x - 18, y - 6, 36, 7); rect(g, '#f9f2ee', x - 7, y - 11, 15, 6);
  }
  for (let k = Math.floor(scroll / 280) - 1; k < (scroll + w) / 280 + 1; k++) {
    const left = k * 280 - 16 - scroll;
    jaggedSkyRock(g, left, 226, x => roadY(x) + 7, k, 44 + hash01(k * 17) * 24, true);
  }
  for (let x = 0; x < w; x++) {
    const world = x + scroll, phase = wrap(world, 280), y = Math.round(roadY(x));
    if (phase > 210 && phase < 264) {
      // Short shallow stone arch: thick at the abutments, open at the crown.
      const u = (phase - 210) / 54, depth = 6 + Math.pow(Math.abs(u * 2 - 1), 2) * 22;
      rect(g, '#b8aa9b', x, y + 6, 1, depth);
      rect(g, '#ded1b1', x, y + 6, 1, Math.max(3, depth - 4));
      if (Math.floor(world / 7) % 2 === 0) rect(g, '#978e8a', x, y + depth + 2, 1, 2);
      continue;
    }
    if (wrap(world, 31) < 8) rect(g, '#94a46b', x, y + 6, 1, 3 + hash01(Math.floor(world / 31)) * 6);
  }
  for (let k = Math.floor(scroll / 47) - 1; k < (scroll + w) / 47 + 1; k++) {
    const x = k * 47 - scroll, y = roadY(x), phase = wrap(k * 47, 280);
    if (phase > 210 && phase < 264) continue;
    const len = 15 + hash01(k * 13) * 16, sway = Math.sin(t * .6 + k) * .6;
    rect(g, '#6f8c5d', x + sway, y + 7, 1, len);
    for (let j = 4; j < len; j += 5) rect(g, '#9db278', x + sway + (j % 2 ? -2 : 0), y + 7 + j, 3, 2);
  }
  // A few nearer clouds pass in front of the lowest rocks, giving the cliff
  // fragments depth instead of displaying every island as a cutout diagram.
  for (let k = Math.floor(scroll * .18 / 150) - 1; k < (scroll * .18 + w) / 150 + 1; k++) {
    const x = k * 150 - scroll * .18 + 54, y = h - 5 + hash01(k * 29) * 4;
    rect(g, '#f1ebf1', x - 24, y, 48, 10);
    rect(g, '#f1ebf1', x - 16, y - 5, 32, 6);
    rect(g, '#f9f2ee', x - 5, y - 9, 13, 5);
  }
}

export const NEW_LOOKS = { autumn, marsh, market, sky };
